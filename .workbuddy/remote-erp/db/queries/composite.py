"""综合订单（只读派生）—— 按「客户 + 单据日期」把销售单与销售退货单合成一行，
直接给出 `销售金额 − 退货金额 = 净额`（对齐舟谱「综合管理 › 综合订单」）。

v999（P1）。纪律（与 `db.queries.documents` / `db.queries.sales` 同构）：

1. **不建表、不写库**。本模块把已有的 `sale_orders` / `return_orders` 两张真表
   聚合成一张视图。`get_db()` 的 finally 是 rollback，任何写操作都会静默丢失；
   本模块纯读。合单不是新建实体，是「同一客户同一天」的**派生视角**。

2. **聚合键 = 客户 + `date(订单日期)`**。
   🔴 不用 `delivery_date`：生产实证 `tenant_1` 22506 行**全部为空串**，
      拿它分组会把全公司的单合成一行（`''` 相同）。`order_date` 无一为空。
   ⚠️ 这也是与舟谱的已知差异：舟谱按「客户 + 配送日期」聚合，我方只能用订单日期；
      跨天补单会算作两组。界面上要如实说明，不能假装是配送趟次。

3. **净额口径**：`net = sale_amount − return_amount`。退货金额取 `return_orders.total_amount`
   的正数再在净额里减；单行 `return_amount` 展示为正数（老板看「退了多少」是正数），
   与单据中心「退货记负号」是两种视角，互不矛盾。

4. **列表与合计同一条 WHERE**。筛选下推到 CTE 之后的一个 `WHERE`，
   `rows` / `total` / `summary` 三条查询共用它 ⇒ 表底合计覆盖**全部筛选结果**，
   不是当前页。禁止前端对本页求和（v992 已因此修过三个列表）。

5. **已取消不进聚合**：`status='cancelled'` 的单既没真发货也没真退货，
   计入会让净额凭空缩水。

6. **金额为空诚实显示**：`sale_orders.total_amount` 为 NULL 按 0 计（历史行确实如此），
   但 `sale_count` / `return_count` 如实给出，用户能看出「这组有多少张单」。
"""

from db.connection import get_db


# 客户 + 日期的「组」集合：销售侧与退货侧 UNION，两侧都覆盖到。
# 🔴 用 date() 归一：`order_date` 可能是 `YYYY-MM-DD` 或 `YYYY-MM-DD HH:MM:SS`。
_GROUPS = """
WITH groups AS (
  SELECT customer_id AS party_id, date(order_date) AS doc_date FROM sale_orders
   WHERE COALESCE(status,'') <> 'cancelled' AND COALESCE(customer_id,0) > 0
  UNION
  SELECT contact_id AS party_id, date(order_date) AS doc_date FROM return_orders
   WHERE COALESCE(status,'') <> 'cancelled' AND COALESCE(contact_id,0) > 0
),
sales AS (
  SELECT customer_id AS party_id, date(order_date) AS doc_date,
         COUNT(*) AS sale_count, COALESCE(SUM(total_amount),0) AS sale_amount,
         group_concat(order_no, '、') AS sale_nos
    FROM sale_orders
   WHERE COALESCE(status,'') <> 'cancelled' AND COALESCE(customer_id,0) > 0
   GROUP BY customer_id, date(order_date)
),
returns AS (
  SELECT contact_id AS party_id, date(order_date) AS doc_date,
         COUNT(*) AS return_count, COALESCE(SUM(total_amount),0) AS return_amount,
         group_concat(order_no, '、') AS return_nos
    FROM return_orders
   WHERE COALESCE(status,'') <> 'cancelled' AND COALESCE(contact_id,0) > 0
   GROUP BY contact_id, date(order_date)
)
"""

_ROWS = (
    " g.party_id, c.name AS customer_name, g.doc_date, "
    " COALESCE(s.sale_count,0) AS sale_count, COALESCE(s.sale_amount,0) AS sale_amount, "
    " COALESCE(r.return_count,0) AS return_count, COALESCE(r.return_amount,0) AS return_amount, "
    " (COALESCE(s.sale_amount,0) - COALESCE(r.return_amount,0)) AS net_amount, "
    " COALESCE(s.sale_nos,'') AS sale_nos, COALESCE(r.return_nos,'') AS return_nos "
)


def composite_order_list(date_from: str = "", date_to: str = "",
                         customer_id: int = 0, keyword: str = "",
                         only_with_return: bool = False,
                         limit: int = 100, offset: int = 0):
    """综合订单列表。返回 `{rows, count, total, summary}`。

    `summary` 对**全部筛选结果**求和：`sale_amount` / `return_amount` / `net_amount`
    / `groups`（组数）。前端表底合计必须读这里，不能按当前页 rows 求和。
    """
    where, params = [], []
    if date_from:
        where.append("g.doc_date >= ?")
        params.append(str(date_from)[:10])
    if date_to:
        # date-ok: `g.doc_date` 在 CTE 里就是 `date(order_date)` 派生出来的 10 位日期
        #   （见文件头 `_SALES` 那几段 `date(order_date) AS doc_date`），比的是日期不是时间串。
        where.append("g.doc_date <= ?")
        params.append(str(date_to)[:10])
    if customer_id:
        where.append("g.party_id = ?")
        params.append(int(customer_id))
    if keyword:
        where.append("(IFNULL(c.name,'') LIKE ? OR IFNULL(s.sale_nos,'') LIKE ? "
                     "OR IFNULL(r.return_nos,'') LIKE ?)")
        kw = "%" + str(keyword) + "%"
        params.extend([kw, kw, kw])
    if only_with_return:
        where.append("COALESCE(r.return_count,0) > 0")

    wsql = (" WHERE " + " AND ".join(where)) if where else ""
    _from = (" FROM groups g LEFT JOIN sales s "
             "ON s.party_id=g.party_id AND s.doc_date=g.doc_date "
             "LEFT JOIN returns r ON r.party_id=g.party_id AND r.doc_date=g.doc_date "
             "LEFT JOIN contacts c ON c.id=g.party_id ")

    with get_db() as db:
        rows = [dict(x) for x in db.execute(
            _GROUPS + " SELECT " + _ROWS + _from + wsql +
            " ORDER BY g.doc_date DESC, g.party_id DESC LIMIT ? OFFSET ?",
            params + [int(limit), int(offset)]).fetchall()]
        a = db.execute(
            _GROUPS + " SELECT COUNT(*) AS n, "
            " COALESCE(SUM(COALESCE(s.sale_amount,0)),0) AS sa, "
            " COALESCE(SUM(COALESCE(r.return_amount,0)),0) AS ra " +
            _from + wsql, params).fetchone()

    total = int(a["n"] or 0)
    sa, ra = float(a["sa"] or 0), float(a["ra"] or 0)
    return {
        "rows": rows,
        "count": len(rows),          # 本页组数（兼容旧调用方）
        "total": total,              # 全部匹配组数（分页器用）
        "summary": {
            "groups": total,
            "sale_amount": sa,
            "return_amount": ra,
            "net_amount": round(sa - ra, 2),
        },
    }
