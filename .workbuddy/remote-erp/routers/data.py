"""
Data routes — Products, Contacts, Inventory, Global Search
"""

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ConfigDict, ValidationError
from typing import Any
import logging
import time
import re          # v804：条码格式校验（新增 / 编辑共用一份口径）

from core import _auth, _check_perm, pydantic_error_detail
import erp_db as db
# v980（阶段四）：客户敏感字段变更审批闸。同包 router 间 import 已有先例
#   （`routers/psi.py` → purchase/sales），对方不 import 本文件 ⇒ 无环。
from routers.contact_approval import split_sensitive
# v978：标签字典端点要直接读 `tag_definitions` + 统计真实使用数（两次查询同一连接）。
#   刻意**不经** `erp_db` 中转（同下方 v371/v316 的既有约定：erp_db.py 是并行会话在途文件）。
#   ⚠️ 绑成 `_get_db` 而不是 `get_db`：本文件里 `db` 是 `erp_db` 模块的别名，
#      若在函数内写 `with get_db() as db:` 会把这层遮蔽掉（自己把自己盖住）。
from db.connection import get_db as _get_db
from db.queries.products import get_unit_prices, set_unit_prices, per_case, \
    normalize_order_rule
# v617：按品牌批量设置到货周期（见 db/queries/products.py 同名段落）。
#   刻意**不经** `erp_db` 命名空间中转 —— `erp_db.py` 是并行会话的在途文件，本轮不碰它。
from db.queries.products import arrival_brand_stats as _arrival_brand_stats, \
    product_set_arrival_by_brand as _set_arrival_by_brand, \
    product_set_arrival_by_ids as _set_arrival_by_ids, \
    product_set_order_days_by_ids as _set_order_days_by_ids
# v371：`per_case` 是三级单位换算的**唯一权威**（转发到 `domain/unit_convert`）。
# 🔴 本文件**绝不**自己写 `×medium_ratio` 这类换算 —— 与 `per_case` 并存就是
#    「同一事实存两份必然漂移」（v264 已为此付过代价：products.py 里那份被删掉了）。
# v316：客户列表要同时给「本页行」与「共 N 条」⇒ 计数必须走 DB COUNT（见 contact_count 的说明）。
# 刻意**不经** `erp_db` 命名空间中转：`erp_db.py` 是并行会话的在途文件，本轮不碰它。
from db.queries.contacts import (
    contact_count as _contact_count,
    contact_options as _contact_options,
    normalize_ctype,
    # v976（2026-11-18）客户删除：体检 + 真删。**刻意不经 erp_db 中转** ——
    #   erp_db.py 是并行会话的在途文件，本轮不碰它（同上方 v371/v316 的既有约定）。
    contact_delete_plan as _contact_delete_plan,
    contact_delete as _contact_delete,
    # v977（2026-11-18）片区树 + 批量改（同样不经 erp_db 中转）。
    contact_region_tree as _contact_region_tree,
    contact_batch_update as _contact_batch_update,
    # v978（2026-11-18）客户标签 + 所属连锁（同样不经 erp_db 中转）。
    contact_children as _contact_children,
    contact_set_parent as _contact_set_parent,
)

router = APIRouter(prefix="/api", tags=["data"])

# v197（P2-2）：慢写告警阈值。
# 取 3 秒的理由：本接口修掉 v195 那处写事务自锁后**实测 0.17 秒**（28 行带品牌），
# 3 秒已是正常值的 ~18 倍 —— 一旦越过，说明又出现了「在事务里等锁 / 逐行另开连接」
# 这类**规模性问题**（行数一多就线性劣化），而不是偶发抖动，几乎不会误报。
SLOW_WRITE_SEC = 3.0
_log = logging.getLogger("hergent")

# v804：条码格式。同一份口径也在前端 `ProductArchive.vue`（BARCODE_RE）——
#   生产只读实测（2026-11-07，tenant_1.db）：非空条码最长 15 位，
#   仅 1 条测试档案含下划线（H4TESTBC_134513）⇒ 放行数字 / 字母 / - / _，最多 32 位。
#   空格、中文、全角符号一律拒 —— 文员从 Excel 复制粘贴最常见的错就是带空格或多一位。
_BARCODE_RE = re.compile(r"[0-9A-Za-z_-]{0,32}\Z")


def _clean_barcode(v, label="条码"):
    """归一化并校验条码；不合法直接 400（不能静默截断，否则用户以为改成功了）。
    v805：小 / 中 / 大三档条码共用；label 只用于让报错说清是「哪一栏」填错了。"""
    bc = str(v or "").strip()
    if not _BARCODE_RE.fullmatch(bc):
        raise HTTPException(400, "%s只能填数字、字母、- 或 _，最多 32 位，且不能带空格" % label)
    return bc

# 注：`contacts.type` 的归一化规则（`CTYPE_ALIASES` / `normalize_ctype`）**不在这里** ——
# v316 已下沉到 `db/queries/contacts.py`，因为导入管线也要用同一条规则。
# 抄两份的后果见那边的注释（类型填「员工」会造出列表看不见的伪客户）。

class _Base(BaseModel):
    model_config = ConfigDict(extra="allow")

async def _json_body(request):
    """v280（2026-09-26）：读请求体并保证是「JSON 对象」。

    原先本文件三处都写成 `d = await request.json(); _v(ValX, d)`，对畸形请求体会**直接崩 500 + 一大段堆栈**：
      · 请求体不是合法 JSON ⇒ `request.json()` 抛的异常**没人接** ⇒ 500；
      · 请求体是数组 / 字符串 / 数字 ⇒ `model(**d)` 抛 `TypeError`，而 `_v` 只 `except ValidationError`
        ⇒ 照样 500。
    这两种都是**调用方入参问题**，必须是 400 并给出可读原因（与下方 `unit_level` 校验同一范式）。
    """
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体必须是 JSON")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须是 JSON 对象")
    return d


def _v(model, d):
    try:
        model(**d)
    except ValidationError as e:
        raise HTTPException(422, detail=pydantic_error_detail(e))

class Val0(_Base):
    pass

class Val1(_Base):
    pass

class Val2(_Base):
    pass


# ---- Products ----
@router.get("/products")
def list_products(request: Request, keyword: str = "", brand:  str = "", category: str = "", include_inactive: int = 0, limit: int = 20, offset: int = 0, tag: str = ""):
    _auth(request)
    # include_inactive: 档案页「含停用」筛选；仅当显式传 1 时返回停用商品。
    # 先用大 limit 拉全量匹配集合（db 默认 200 会在分页前截断，导致翻页丢失），
    # 再由路由按前端分页参数切片并给出正确的 total。
    all_items = db.product_list(keyword, brand, category, include_inactive == 1, 100000, 0)
    # v983（S4）：按商品标签筛。
    #   🔴 为什么在这里过滤而不是加进 `product_list` 的 SQL：`products.tags` 是
    #      「逗号分隔的名字文本」（与 `contacts.tags` 同构，见 platform.py 标签改名那段），
    #      不是关联表。放进查询层要动 `db/queries/products.py`（并行会话在途文件），
    #      而这里拿到的已经是**全量**匹配集合（100000），内存过滤不会漏行，
    #      total 也照样对 —— 与「服务端分页」不冲突（切片在过滤之后做）。
    #   匹配口径与标签改名同步那条 `(',' || REPLACE(tags,' ','') || ',') LIKE '%,名,%'` 一致：
    #   两端补逗号 + 去空格，避免「外套」误命中「外套大码」。
    if tag:
        _needle = "," + str(tag).replace(" ", "") + ","
        all_items = [p for p in all_items
                     if _needle in ("," + str(p.get("tags") or "").replace(" ", "") + ",")]
    total = len(all_items)
    return {"items": all_items[offset : offset + limit], "total": total}


@router.get("/products/fuzzy-match")
def fuzzy_match_products(request: Request, q: str = "", limit: int = 5):
    """SKU 别名智能匹配：输入黑话（如 '纯甄'）返回匹配商品（Logistify 式）。"""
    _auth(request)
    if not q:
        return {"ok": True, "items": []}
    items = db.product_fuzzy_match(q, limit=limit)
    return {"ok": True, "items": items}


_IDX_READY = set()


def _ensure_search_indexes(conn):
    """为商品检索字段建索引（幂等，每进程每库只建一次）。"""
    try:
        key = str(conn.execute("PRAGMA database_list").fetchall()[0][2])
    except Exception:
        key = ""
    if key in _IDX_READY:
        return
    for sql in (
        "CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)",
        "CREATE INDEX IF NOT EXISTS idx_products_code ON products(product_code)",
        "CREATE INDEX IF NOT EXISTS idx_products_name ON products(name)",
    ):
        try:
            conn.execute(sql)
        except Exception:
            pass  # 列不存在 / 无写权限：忽略，退化为顺序扫描
    try:
        conn.commit()
    except Exception:
        pass
    _IDX_READY.add(key)


def _build_product_search(q, fields, cols, code_fields, alias="", name_expr=""):
    """构造商品检索的 WHERE 与相关度 ORDER BY。

    返回 (where_sql, where_args, order_by_sql, rank_args)，全部参数化绑定（防 SQL 注入）。

    v215（2026-09-20）新增两个**可选**参数，用于把同一份检索逻辑复用到「期次商品清单」
    这种需要 JOIN 的查询上（原先只能查 `products` 单表）：
      · alias      —— 列名前缀，如 "p."（默认空 = 原行为，Web 端调用点一字未改）
      · name_expr  —— name 判据的完整表达式覆盖。桶查询里商品可能已被删除
                      （`LEFT JOIN` 后 `p.name` 为 NULL），此时必须回退到登记表快照名
                      `r.product_name`，否则「导入过的商品搜不到」。
    🔴 这两个参数存在的意义是**避免第二份搜索实现** —— 若另写一段 LIKE 组合，
       两条路的匹配面（条码/规格/助记码/品牌）迟早分叉，小程序与 Web 端又会不一样。

    相关度规则（越小越靠前）：
      纯数字输入（判定为条码/编码）：
        0 完整条码/编码精确相等 > 1 条码前缀 > 2 条码任意片段(含后4位)
        > 3 名称前缀 > 4 名称片段 > 5 规格片段
      其它输入（判定为名称）：
        0 名称精确 > 1 名称前缀 > 2 名称片段 > 3 规格/助记码/品牌片段 > 4 条码片段
    """
    a = alias or ""
    nm = name_expr or (a + "name")

    def _expr(f):
        """列名 → 带前缀的表达式。name 可被 name_expr 覆盖（桶查询要回退登记表快照名）。"""
        return nm if f == "name" else (a + f)

    if not q or not fields:
        return "1=1", [], (a + "id"), []

    like = f"%{q}%"
    where = "(" + " OR ".join(f"{_expr(f)} LIKE ?" for f in fields) + ")"
    where_args = [like] * len(fields)

    clauses, rank_args = [], []

    def _rank(level, cond, args):
        clauses.append(f"WHEN {cond} THEN {level}")
        rank_args.extend(args)

    is_digit = q.isdigit()
    if is_digit:
        if code_fields:
            _rank(0, " OR ".join(f"{a}{f} = ?" for f in code_fields), [q] * len(code_fields))
            _rank(1, " OR ".join(f"{a}{f} LIKE ?" for f in code_fields), [f"{q}%"] * len(code_fields))
            _rank(2, " OR ".join(f"{a}{f} LIKE ?" for f in code_fields), [like] * len(code_fields))
        if "name" in cols:
            _rank(3, f"{nm} LIKE ?", [f"{q}%"])
            _rank(4, f"{nm} LIKE ?", [like])
        if "spec" in cols:
            _rank(5, f"{a}spec LIKE ?", [like])
    else:
        if "name" in cols:
            _rank(0, f"{nm} = ?", [q])
            _rank(1, f"{nm} LIKE ?", [f"{q}%"])
            _rank(2, f"{nm} LIKE ?", [like])
        text_sec = [f"{_expr(f)} LIKE ?" for f in ("spec", "mnemonic", "brand") if f in cols]
        if text_sec:
            _rank(3, " OR ".join(text_sec), [like] * len(text_sec))
        if code_fields:
            _rank(4, " OR ".join(f"{a}{f} LIKE ?" for f in code_fields), [like] * len(code_fields))

    order_by = ("CASE " + " ".join(clauses) + f" ELSE 99 END, {a}id") if clauses else (a + "id")
    return where, where_args, order_by, rank_args


# ===========================================================================
# v266（2026-09-27）：小程序报单「品牌筛选 + 我的常报」
#   两条都是**过滤（filter）**语义：只改变「显示哪些行」，不改顺序、不改数量、
#   不写入任何业务数据 ⇒ 可反复开关，且与「复制生成样单」（它写数量）零冲突。
#   用户 2026-09-27 拍板：① 常报做**过滤**、不做置顶（守住与 Web 端同序契约）；
#                        ② 统计锚**本门店**（store 维度，不是提交人维度）。
# ===========================================================================
import re as _re

FREQ_WINDOW = 6       # 常报统计窗口：最近 6 个期次
FREQ_MIN_TIMES = 3    # 命中阈值：其中至少出现 3 次


# v765：品牌归一化收敛到 `domain/brand_order_window.normalize_brand`（**唯一源**）。
#   判定内核（按品牌报单日管控）要用同一个函数；两份实现必然在括号备注上分叉。
#   判据原文保留在此，防止后人重新写第三份：
#   · 只做「去括号备注 + 压内部空白」。
#   🔴 绝不做「前缀合并」—— 生产 tenant_1 全库同时存在裸 `蒙牛`(2) 与
#      `蒙牛低温`(162) / `蒙牛鲜奶`(39) / `蒙牛常温`(14) / `蒙牛奶酪`(7) / `蒙牛乳饮`(2)，
#      这些是**独立事业部**（价格政策、返利口径完全不同）。任何「短的是长的前缀就并进
#      短的」规则都会把 241 个商品并成一个 chip ⇒ 用户点一下就把 5 个事业部当 1 个报单，
#      是不可逆的业务错误。写法不统一应在**商品档案**里改，不在筛选层猜。
#   · `新希望(南山)` 与 `新希望` 是同一品牌（括号是明确的备注位），去括号=安全的等价合并；
#     `新希望南山`（无括号）保持独立 —— 宁可多一个 chip，不可错并一个品牌。
from domain.brand_order_window import normalize_brand as _brand_label  # noqa: E402


def _brand_expr(col):
    """品牌列取值表达式：NULL / 纯空白统一成空串（展示端归入「未分类」）。"""
    return "COALESCE(NULLIF(TRIM(%s),''),'')" % col


def _brand_map(conn, src, base_cond, base_args, brand_col):
    """把当前数据源（期次清单 / 商品档案）的品牌聚合到**归一化 label**。

    返回 {label: {"count": n, "values": [原始值, ...]}}：values 供 IN 过滤、label 供展示。
    🔴 **唯一实现**：facets 端点与 fill-search 的品牌过滤共用它 —— 各写一份就会出现
       「chip 上标 73 项、点开只剩 70 项」这类同屏两口径（本项目已多次踩）。
    """
    try:
        rows = conn.execute(
            "SELECT %s AS b, COUNT(*) AS n FROM %s WHERE %s GROUP BY b"
            % (_brand_expr(brand_col), src, base_cond),
            tuple(base_args)).fetchall()
    except Exception as e:
        _log.warning("[fill-facets] 品牌聚合失败（忽略，品牌筛选不可用）: %s", e)
        return {}
    out = {}
    for b, n in rows:
        lab = _brand_label(b)
        d = out.setdefault(lab, {"count": 0, "values": []})
        d["count"] += n
        if b not in d["values"]:
            d["values"].append(b)
    return out


def _brand_filter_sql(col, values):
    """品牌等值条件（空串代表「未分类」= NULL / 空白品牌）。返回 (sql, args)。"""
    expr = _brand_expr(col)
    parts, args = [], []
    for v in values:
        if (v or "") == "":
            parts.append("%s = ''" % expr)
        else:
            parts.append("%s = ?" % expr)
            args.append(v)
    return "(" + " OR ".join(parts) + ")", args


def _allowed_store_ids(u):
    """当前用户**可报单**的门店 id 列表；返回 None 表示不限制（boss/admin 看全部）。

    🔴 **唯一实现**：`db.employee_stores_get` 与 `/stores` 端点、提交时的越权校验
       是**同一个函数**（forecast_submissions.py 内已有此纪律的明文注释）。
       三处各写一份必然分叉：一边允许报、一边查得到别的门店。
    取不到员工档案 ⇒ 返回 []（任何门店都不允许），与 `/stores` 对非 boss/admin 的
    回退行为保持一致。
    """
    try:
        emp_id = db.resolve_employee_id(u)
    except Exception:
        emp_id = 0
    if emp_id and emp_id > 0:
        try:
            return [s.get("id") for s in (db.employee_stores_get(emp_id) or [])]
        except Exception:
            _log.warning("[fill-facets] 取门店范围失败（按无权处理）")
            return []
    if (u or {}).get("role") in ("admin", "boss"):
        return None
    return []


def _disp_unit_conv(small, medium, m_ratio, l_ratio, l_unit, order_unit, spec):
    """v371：**显示单位 + 折算系数**（库存 / 日均与「报单」对齐）。

    老板 2026-10-03 原话：「库存/日均的单位要和报单对齐，**有中单位就显示中单位，
    没有中单位才显示小单位**」。

    返回 `(显示单位, 系数或 None)`；系数 `None` = **不折算**（数值原样）。

    🔴 折算一律走 `per_case`（三级单位换算唯一权威）**做比值**：
        系数 = per_case(显示单位) ÷ per_case(小单位)
      而不是写 `÷ medium_ratio` —— 后者是**第二份换算**，规则一改就漂移
      （`per_case` 对不同层级返回不同的「每大单位个数」，比值才与单位无关）。

    ⚠️ **只有档案换算齐全（`large_ratio>0`）才敢折**：`per_case` 在无档案时回退到
      「规格串解析」，而那条路径在单位没出现在规格串里时返回**与单位无关**的末位数字
      （`unit_convert._unit_in_spec` 的注释就是为此写的）⇒ 拿它做比值恒等于 1
      ⇒ 「换了单位却没换数量」，零报错。折不出就**老实显示小单位**。

    🔴 `order_unit`（人工指定的报单单位）**既不是小单位也不是中单位**时以它为准 ——
      老板第一句是「和**报单**对齐」，中单位优先只是在它与报单一致时的常见情形
      （生产实测：`order_unit ≠ unit` 的只有 1 个商品，而它恰好 `order_unit = medium_unit`）。
    """

    def _n(v):
        try:
            return float(v or 0)
        except (TypeError, ValueError):
            return 0.0

    small = (small or "").strip()
    medium = (medium or "").strip()
    ou = (order_unit or "").strip()
    large = (l_unit or "").strip()
    cand = small
    if medium and _n(m_ratio) > 0 and _n(l_ratio) > 0:
        cand = medium
    # 🔴 `order_unit` 兜底**只在它属于档案三级单位时才生效**。
    #   原因（影子测试实测抓到的真缺陷）：`per_case` 对**不在档案里**的单位一律返回
    #   `large_ratio`（等于「按小单位处理」）⇒ 拿它跟小单位做比值 **恒等于 1**
    #   ⇒ 「换了单位却没换数量」，零报错、界面看着正常。
    #   而报单单位若是第三种命名（既非小单位也非中/大单位），我们**没有任何换算依据**
    #   ⇒ 只能不折算、老实显示小单位 —— 那才是唯一诚实的答案。
    if ou and ou not in (small, medium, large):
        ou = ""
    if ou and ou != small and ou != medium:
        cand = ou
    if not cand or cand == small:
        return (cand or small), None
    arc = {"large_unit": (l_unit or "").strip(), "large_ratio": _n(l_ratio),
           "medium_unit": medium, "medium_ratio": _n(m_ratio)}
    pc_t = per_case(spec, cand, arc)
    pc_s = per_case(spec, small, arc)
    if pc_t > 0 and pc_s > 0:
        return cand, (pc_t / pc_s)
    return small, None          # 折不出来 ⇒ 回落小单位，**不猜**


def _store_or_zero(u, store_id):
    """把越权 / 不可见的 store_id 归 0（= 未指定）。

    🔴 「我的常报」按**门店**统计，而 store_id 由前端传入 ⇒ 不校验就存在
       「换一个门店号、看别店常报哪些商品」的越权读。归 0 后 `_frequent_product_ids`
       返回 ready=False，前端整条不渲染 —— 既不泄露，也不给假功能。
    """
    if not store_id:
        return 0
    allowed = _allowed_store_ids(u)
    if allowed is None:
        return store_id
    return store_id if store_id in allowed else 0


def _frequent_product_ids(conn, store_id, period_id,
                          window=FREQ_WINDOW, min_times=FREQ_MIN_TIMES):
    """「我的常报」= 本**门店**在最近 window 个期次里出现 >= min_times 次的商品。

    🔴 锚 `store_id`（门店）而非 `user_id`（提交人）—— 用户 2026-09-27 拍板「本门店」。
       理由：订货反映**门店需求**而非销售个人偏好；且新销售接手门店即可用
       （按提交人算的话新人前 3 期恒为空，功能等于不存在）。
    🔴 **排除当前期次**：否则「本期已报的内容」会立刻把自己变成「常报」，形成自指
       （报完一次就显示，但那不是跨期规律）。
    🔴 数据不足 ⇒ ready=False，由前端**整条不渲染**。绝不返回一个「点了 0 项」的按钮
       （R8：不拿空数据冒充功能）。

    返回 (ids, meta)。meta.have = 该门店在窗口内有报单记录的期次数（解释为何不显示）。
    """
    meta = {"ready": False, "reason": "", "window": window,
            "min_times": min_times, "have": 0, "count": 0}
    if not store_id:
        meta["reason"] = "no_store"
        return [], meta
    try:
        pids = [r[0] for r in conn.execute(
            "SELECT id FROM forecast_periods WHERE id<>? ORDER BY id DESC LIMIT ?",
            (period_id or 0, window)).fetchall()]
    except Exception as e:
        _log.warning("[fill-facets] 取期次窗口失败: %s", e)
        pids = []
    if not pids:
        meta["reason"] = "no_periods"
        return [], meta
    ph = ",".join("?" * len(pids))
    try:
        have = conn.execute(
            "SELECT COUNT(DISTINCT period_id) FROM forecast_submissions "
            "WHERE store_id=? AND status NOT IN ('recalled','rejected') "
            "AND period_id IN (%s)" % ph,
            tuple([store_id] + pids)).fetchone()[0] or 0
    except Exception as e:
        _log.warning("[fill-facets] 统计门店报单期次数失败: %s", e)
        have = 0
    meta["have"] = have
    if have < min_times:
        meta["reason"] = "insufficient_periods"
        return [], meta
    try:
        rows = conn.execute(
            "SELECT i.product_id AS pid, COUNT(DISTINCT s.period_id) AS seen "
            "FROM forecast_submissions s "
            "JOIN forecast_submission_items i ON i.submission_id=s.id "
            "WHERE s.store_id=? AND s.status NOT IN ('recalled','rejected') "
            "AND s.period_id IN (%s) AND i.product_id>0 "
            "GROUP BY i.product_id HAVING seen>=? ORDER BY seen DESC, pid" % ph,
            tuple([store_id] + pids + [min_times])).fetchall()
        ids = [r[0] for r in rows]
    except Exception as e:
        _log.warning("[fill-facets] 常报聚合失败: %s", e)
        ids = []
    meta["reason"] = "ok" if ids else "no_repeat_products"
    meta["ready"] = bool(ids)
    meta["count"] = len(ids)
    return ids, meta


@router.get("/products/fill-search")
def fill_search_products(request: Request, q: str = "", limit: int = 20, offset: int = 0,
                         period_id: int = 0, brand: str = "", frequent: int = 0,
                         store_id: int = 0):
    """小程序填报专用：返回商品 + 当前库存 + 近30天日均销量。

    v215（2026-09-20）**数据源换成「期次商品清单」**。用户拍板原话：
      「报单商品的判定基准不是商品档案，因为商品档案中的商品并非每一个都需要报单
        （例如很多赠品就不需要报单）。因此应该以每一期次内实际包含哪些商品作为报单的
        基准」+「Web 端某一期有多少个商品，小程序端就必须展示相同数量，且排列顺序也
        必须与 Web 端完全一致」。

    ⚠️ 改动前：数据源 = `products` 档案（`is_active` 过滤）⇒ 实测某期 Web 端 154 个、
       小程序 285 个。多出的 134 个里**只有 8 个有真实销售记录、116 个连价格都没录**
       （成批「新希望」空壳 + 测试商品 H4TESTPROD）—— 不是「更全」，是「没筛」。

    🔴 两处必须**严格同源、禁止各自重写**：
      · 期次归属条件 → `db.forecast_period_scope_sql("r")`（双口径：period_id 精确命中，
        period_id=0 的历史行回退日期窗口）。它与 summary / 看板 / accuracy 共用同一条，
        否则会出现「Web 端按 A 期算、小程序按 B 期算」的同屏两口径打架。
      · 排序键 → `CASE WHEN sort_no>0 THEN 0 ELSE 1 END, sort_no, r.id`
        （与 `erp_db.py::forecast_submission_summary` 的 imported_products 段一字不差）。

    ⚠️ 与「档案口径」的两个**有意**差异（都是「严格对齐 Web 端」的必然结果，不是漏筛）：
      ① **不再过滤 `is_active`** —— Web 端本期清单里本就含已停用/已删除的商品
         （登记表快照兜底，代码注释已明写"154 个导入商品里 3 个已停用"），
         小程序必须同样列出，否则两边数量又对不上。
      ② 商品可能已从档案删除 ⇒ name/spec/unit 一律 `COALESCE(NULLIF(p.x,''), r.x)`
         回退登记表快照（与 Web 端同款写法），否则「导入过的商品」在小程序里是空白行。

    ⚠️ `period_id` 缺省（=0）时**回退旧口径**（档案在售）—— 保证旧版小程序与直连接口
       不被这次改动打断。新版小程序一律带 period_id，实际走的是期次清单分支。

    2026-09-06 既有能力（本次全部保留）：offset 分页 + total、批量 IN 预取库存与
    近 SALES_WINDOW_DAYS 天日均销量（查询次数恒定，无 N+1）。
    """
    u = _auth(request)
    from .forecast_audit import _connect, SALES_WINDOW_DAYS, _sales_freshness
    from datetime import datetime, timedelta

    # ── v370（2026-10-03）：**本人仓**的库存 id 集合（老板选项 A：库存要显示「你所在仓」）──
    # 🔴 判据走 `db.report_subject_of` + `db.report_subject_stores`（v317 的唯一实现，
    #    与 `/stores` 下拉、写端门禁同源）—— **绝不另写一份**「employee → 仓库」映射：
    #    `hr_employees.warehouse_id` 那个列在生产上并不是报单配置的真身（真身是
    #    `report_mapping` 里 `counterparty_type='self_warehouse'` 那一行），两份必然漂移。
    # ⚠️ 外部客户（分销商）**没有「本人仓」这一维**（v317 明写）⇒ `_wh_ids` 为空；
    #    boss/admin 未绑员工同理。此时前端回退「全公司合计」并如实标注，不假装是本人仓。
    _wh_ids = []
    try:
        _kind, _sid = db.report_subject_of(u)
        if _kind == "employee" and int(_sid or 0) > 0:
            _wh_ids = [int(s["id"]) for s in (db.report_subject_stores(_kind, _sid) or [])
                       if (s or {}).get("kind") == "warehouse"
                       and int((s or {}).get("id") or 0) > 0]
    except Exception as e:
        logging.getLogger("hergent").warning(
            "[fill-search] 本人仓解析失败（回退全公司库存）: %s", e)
        _wh_ids = []

    # 防御：分页参数越界保护，避免 limit 过大打爆内存 / offset 负数
    try:
        limit = int(limit)
    except (TypeError, ValueError):
        limit = 20
    limit = max(1, min(limit, 200))
    try:
        offset = int(offset)
    except (TypeError, ValueError):
        offset = 0
    offset = max(0, offset)
    # v215：期次号防御性解析（非法值一律退化为 0 = 旧档案口径，不抛 500）
    try:
        period_id = int(period_id or 0)
    except (TypeError, ValueError):
        period_id = 0
    # v266：过滤参数的防御性解析（与上面 period_id 同一范式：非法值退化为「不过滤」，
    # 绝不因为一个脏参数把整页商品变成空 —— 那是最难查的一类静默失效）。
    try:
        frequent = int(frequent or 0)
    except (TypeError, ValueError):
        frequent = 0
    frequent = 1 if frequent else 0
    try:
        store_id = int(store_id or 0)
    except (TypeError, ValueError):
        store_id = 0
    brand = (brand or "").strip()
    # v266b：「未分类」哨兵 —— 本期清单里若存在空品牌商品，前端需要
    # 一个**非空** label 来表示它（空串在 query 里与"不过滤"无法区分，
    # 直接下发会让「未分类」chip 点了变成"显示全部"= 静默失效）。
    _brand_active = bool(brand)
    if brand == "__blank__":
        brand = ""
        _brand_active = True
    conn = _connect()
    # ---- 2026-09-06 搜索增强：条码/名称同框，自动识别 + 相关度排序 ----
    # 惰性建索引（每进程每库一次）：让等值/前缀匹配走索引，减少无谓全表扫描。
    # 注：LIKE '%q%'（含"后4位"这类后缀匹配）无法走 B-Tree 索引，仍为顺序扫描，
    #     当前商品量级（数百~数千）下 <20ms；若日后单库商品过万，改用 FTS5 虚拟表。
    try:
        _ensure_search_indexes(conn)
    except Exception:
        pass

    q = (q or "").strip()
    # 按库内实际存在的列动态取字段，兼容不同租户库 schema 差异（老库可能无多单位条码列）
    try:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(products)").fetchall()}
    except Exception:
        cols = set()
    # 编码类：商品条码 + 中/大单位条码 + 厂家编码
    code_fields = [f for f in ("barcode", "medium_barcode", "large_barcode", "product_code") if f in cols]
    # 文本类：名称 + 规格 + 助记码(拼音首字母) + 品牌（pinyin_first 全库为空，不参与）
    text_fields = [f for f in ("name", "spec", "mnemonic", "brand") if f in cols]
    fields = code_fields + text_fields

    # ---- v264c（2026-09-24）R2/陷阱B：报单单位与 Web 主表**同源** ----
    # 原先下发的是 `p.unit`（档案小单位），而 Web 汇总表「单位」列取的是
    # **`order_unit` 优先、空回退 `unit`** ⇒ 生产 id=1596（`unit='瓶'` / `order_unit='组'`）
    # 会出现「均单提示说 72 包、输入框却写着瓶」这类看不懂的界面（方案 §2.3 陷阱 B）。
    # 🔴 片段一律来自唯一实现 `db.queries.products::order_unit_sql`（erp_db 已转发），
    #    别在这里手抄那份 COALESCE —— 第二份必然漂移（本项目已踩过多次）。
    # ⚠️ 老租户库可能没有 `order_unit` 列（虽有启动期列对账兜底，但不能假设一定有）：
    #    列不存在时整条 SELECT 会抛错，而外层 `except Exception` 会**静默吞成空列表** ——
    #    表现是"小程序本期一个商品都没有"，最难查的一类。故按 `cols` 自适应。
    _has_ou = "order_unit" in cols

    def _unit_col(alias):
        """报单单位列表达式：`order_unit` 优先 → 空回退 `unit` → 末位 '件'。"""
        if _has_ou:
            return "COALESCE(" + db.order_unit_sql(alias) + ", '件')"
        return "COALESCE(NULLIF(" + alias + ".unit,''), '件')"

    def _ou_raw(alias):
        """人工指定的报单单位**原值**（空 = 跟随档案）。只增键，供排查与前端可选使用。"""
        return ("COALESCE(NULLIF(TRIM(" + alias + ".order_unit),''),'')"
                if _has_ou else "''")

    # ---- v760（2026-11-04）：商品条码（填报页展示 + 长按复制）----
    # 🔴 只走「档案 → 本期清单快照」**两级**，不回退中/大包装码：实测本期无主码的 3 个商品
    #    连中/大包装码也没有（零收益），而回退时必须标注是哪个包装，标错比不显示更糟
    #    （用户拿着中箱码去对他手里那一瓶，对不上反而以为报错商品）。
    # ⚠️ 两个库的列各自判：老租户库可能没 `barcode`（定制表状 / 快照表旧版）——
    #    硬写列名会让整条 SELECT 抛错，被外层 `except` 静默吞成空列表（表现为「本期一个商品都没有」）。
    _bc_p = "NULLIF(TRIM(p.barcode),'')" if "barcode" in cols else "NULL"
    _bc_a = "NULLIF(TRIM(barcode),'')" if "barcode" in cols else "NULL"
    try:
        _rcols = {x[1] for x in conn.execute("PRAGMA table_info(forecast_import_products)").fetchall()}
    except Exception:
        _rcols = set()
    _bc_r = "NULLIF(TRIM(r.barcode),'')" if "barcode" in _rcols else "NULL"
    # v765：品牌列，与 barcode 同一套「按 PRAGMA 判存在」纪律 ——
    #   🔴 硬写不存在的列会让整条 SELECT 抛错，被外层 `except: rows = []` 吞成空列表，
    #      表现是「搜索永远没结果」，排查时完全看不出是列的问题。
    #   取 p 优先、回退 r 快照（商品被删后期次清单里仍有 brand）。
    _bd_p = "NULLIF(TRIM(p.brand),'')" if "brand" in cols else "NULL"
    _bd_a = "NULLIF(TRIM(brand),'')" if "brand" in cols else "NULL"
    _bd_r = "NULLIF(TRIM(r.brand),'')" if "brand" in _rcols else "NULL"

    # ---- v215：数据源选择（期次清单 / 档案兜底）----
    in_scope = period_id > 0
    if in_scope:
        # 只给 period_id 不给窗口时**自行补全期次窗口** —— 与
        # `forecast_submission_summary` 同一范式（小程序只传 period_id，不传日期）。
        _p = db.forecast_period_get(period_id) or {}
        _ws = _p.get("order_start") or ""
        _we = _p.get("order_end") or ""
        if _ws and _we:
            scope_cond = db.forecast_period_scope_sql("r")
            scope_args = [period_id, _ws, _we]
        else:
            # 期次查不到窗口（记录缺失）：退化为单口径精确命中，绝不退化成"全表"——
            # 否则一次期次数据异常就会把 285 个档案商品灌回小程序，等于本改动失效。
            scope_cond, scope_args = "r.period_id=?", [period_id]

        src = "forecast_import_products r LEFT JOIN products p ON p.id=r.product_id"
        base_cond = f"({scope_cond}) AND r.product_id>0"
        base_args = list(scope_args)
        id_expr = "r.product_id"
        sel_rest = ("COALESCE(NULLIF(p.name,''), r.product_name) AS name,"
                    " COALESCE(p.spec,'') AS spec,"
                    " " + _unit_col("p") + " AS unit,"
                    # 只增不减：sale_price 原口径就返回，保留（旧版小程序可能在用）
                    " COALESCE(p.sale_price,0) AS sale_price,"
                    # v264c 只增两键（旧版小程序仍按 items/total 解析，既有键语义不变）
                    " " + _ou_raw("p") + " AS order_unit,"
                    " COALESCE(p.unit,'') AS unit_raw,"
                    # v371 只增 4 键（索引 7~10）：中单位折算所需的三级单位档案。
                    # 🔴 追加在**末尾**、不改前 7 个的顺序 —— 那是两分支与调用方的索引契约。
                    " COALESCE(p.large_ratio,0) AS large_ratio,"
                    " COALESCE(p.medium_unit,'') AS medium_unit,"
                    " COALESCE(p.medium_ratio,0) AS medium_ratio,"
                    " COALESCE(p.large_unit,'') AS large_unit,"
                    # v760 只增末尾第 11 列：前 11 个的位置是两分支与调用方的索引契约
                    " COALESCE(" + _bc_p + ", " + _bc_r + ") AS barcode,"
                    # v765 末尾第 12 列：品牌（判定「这一期这个品牌能不能报」要用）
                    " COALESCE(" + _bd_p + ", " + _bd_r + ") AS brand")
        # name 判据要回退登记表快照名（商品已删除时 p.name 为 NULL ⇒ LIKE 恒不匹配）
        where, where_args, _rank_order, rank_args = _build_product_search(
            q, fields, cols, code_fields,
            alias="p.", name_expr="COALESCE(NULLIF(p.name,''), r.product_name)")
        # 🔴 顺序 = **模板行序**，不是相关度。用户要求「与 Web 端顺序完全一致」⇒
        #    搜索只承担"过滤"，不承担"改序"（与 Excel 筛选的体验相同）。
        order_by = ("CASE WHEN COALESCE(r.sort_no,0)>0 THEN 0 ELSE 1 END, "
                    "COALESCE(r.sort_no,0), r.id")
        order_args = []
    else:
        src = "products"
        base_cond = "(is_active = 1 OR is_active IS NULL)"
        base_args = []
        id_expr = "id"
        # 顺序契约与期次分支**逐字同构**：name, spec, unit, sale_price, order_unit, unit_raw
        sel_rest = ("name, spec, " + _unit_col("products") + " AS unit,"
                    " COALESCE(sale_price,0) AS sale_price,"
                    " " + _ou_raw("products") + " AS order_unit,"
                    " COALESCE(unit,'') AS unit_raw,"
                    # v371：与期次分支**逐字同构**（顺序契约，缺一处就会串列）
                    " COALESCE(large_ratio,0) AS large_ratio,"
                    " COALESCE(medium_unit,'') AS medium_unit,"
                    " COALESCE(medium_ratio,0) AS medium_ratio,"
                    " COALESCE(large_unit,'') AS large_unit,"
                    " COALESCE(" + _bc_a + ", '') AS barcode,"
                    # v765 末尾第 12 列：与期次分支**逐字同构**（顺序契约，缺一处就串列）
                    " COALESCE(" + _bd_a + ", '') AS brand")
        where, where_args, order_by, rank_args = _build_product_search(q, fields, cols, code_fields)
        order_args = rank_args

    # ---- v266（2026-09-27）：品牌筛选 + 我的常报（**过滤**语义）----
    # 两者都只改「显示哪些行」，在期次 / 关键词条件之后做 AND 叠加。
    # ⚠️ `extra_args` 的追加顺序必须与 `conds` 中 `?` 的出现顺序严格一致，否则
    #    sqlite3 抛 Incorrect number of bindings（会被外层 except 静默吞成空列表）。
    brand_col = "p.brand" if in_scope else "brand"
    conds = [base_cond]
    extra_args = []
    if where and where != "1=1":
        conds.append(where)
        extra_args += list(where_args)

    if _brand_active:
        _bmap = _brand_map(conn, src, base_cond, base_args, brand_col)
        _vals = (_bmap.get(brand) or {}).get("values") or []
        if _vals:
            _bsql, _bargs = _brand_filter_sql(brand_col, _vals)
            conds.append(_bsql)
            extra_args += _bargs
        else:
            # 未知品牌 ⇒ **明确的空集**。绝不静默退化成「全部」（那会让用户以为
            # 筛选没生效，然后按全量报单）。
            conds.append("1=0")

    if frequent:
        store_id = _store_or_zero(u, store_id)
        _fids, _ = _frequent_product_ids(conn, store_id, period_id)
        if _fids:
            conds.append("%s IN (%s)" % (id_expr, ",".join("?" * len(_fids))))
            extra_args += list(_fids)
        else:
            # 常报数据不足 / 无跨期重复商品 ⇒ 空集（同上，绝不退化成全量）
            conds.append("1=0")

    full_where = " AND ".join(conds)
    full_args = base_args + extra_args

    try:
        total = conn.execute(
            f"SELECT COUNT(*) FROM {src} WHERE {full_where}",
            tuple(full_args),
        ).fetchone()[0]
    except Exception:
        total = 0

    try:
        rows = conn.execute(
            f"SELECT {id_expr} AS id, {sel_rest} FROM {src} "
            f"WHERE {full_where} ORDER BY {order_by} LIMIT ? OFFSET ?",
            # ⚠️ order_args 必须与 order_by 里的 `?` 数量严格对应：
            #   桶分支的 order_by 是纯列排序（无占位符）⇒ 传 []；
            #   档案分支的 order_by 含相关度 CASE（有占位符）⇒ 传 rank_args。
            #   传错会直接 `Incorrect number of bindings` 抛异常（被外层 except 吞成空列表）。
            tuple(full_args + order_args + [limit, offset]),
        ).fetchall()
    except Exception:
        rows = []

    out = []
    # v370：数据新鲜度（老板选项 B）—— 「日均」是**窗口锚在最后一笔单**算出来的，
    #   数据停更时那个数会静默漂移（v265 已把它做成读数，但**报单页一直没显示**）。
    #   一次聚合查询、每页恒定 ⇒ 无 N+1。前端据此提示「销量数据已 N 天未更新」。
    _fresh = None
    try:
        _fresh = _sales_freshness(conn)
    except Exception as e:
        logging.getLogger("hergent").warning(
            "[fill-search] 销量新鲜度读取失败（不显示该提示）: %s", e)
    if rows:
        ids = [r[0] for r in rows]
        ph = ",".join("?" * len(ids))
        # 批量库存（1 次查询替代 N 次）
        stock_map = {}
        try:
            stock_map = {x[0]: x[1] for x in conn.execute(
                f"SELECT product_id, COALESCE(SUM(quantity),0) FROM inventory "
                f"WHERE product_id IN ({ph}) GROUP BY product_id", ids).fetchall()}
        except Exception as e:
            logging.getLogger("hergent").warning(
                "[fill-search] 库存聚合失败（忽略，该列会显示 0）: %s", e)
            stock_map = {}
        # 批量日均销量（窗口=近 SALES_WINDOW_DAYS 天，基准=全局最新订单日）
        avg_map = {}
        try:
            max_date = conn.execute("SELECT MAX(order_date) FROM sale_orders").fetchone()[0]
            if max_date:
                base = datetime.strptime(str(max_date)[:10], "%Y-%m-%d").date()
                cutoff = (base - timedelta(days=SALES_WINDOW_DAYS)).isoformat()
                for x in conn.execute(
                    f"SELECT soi.product_id AS pid, COALESCE(SUM(soi.quantity),0) AS q "
                    f"FROM sale_order_items soi JOIN sale_orders so ON so.id=soi.order_id "
                    f"WHERE soi.product_id IN ({ph}) AND so.order_date >= ? "
                    f"GROUP BY soi.product_id",
                    # 🔴 v215 修复（2026-09-20）：这里原先**只传了 `(cutoff,)`**，
                    #    而 SQL 里的 `IN ({ph})` 是 `len(ids)` 个占位符 ⇒ 绑定数不足 ⇒
                    #    sqlite3 抛 ProgrammingError ⇒ 被下面那个 `except Exception`
                    #    **静默吞掉** ⇒ `avg_map` 恒为空 ⇒ 小程序上「日均」恒显示 0.0，
                    #    而且**永远不报错**（生产上就是这个状态，一直没人发现）。
                    #    正确参数顺序必须与 SQL 中 `?` 的出现顺序一致：先 IN 的商品 id，再日期。
                    tuple(list(ids) + [cutoff])).fetchall():
                    avg_map[x[0]] = x[1] / SALES_WINDOW_DAYS
        except Exception as e:
            # 保留兜底（「日均」是增益列，不该让整页失败），但**必须留痕** ——
            # 上面这处 bug 之所以能潜伏这么久，就是因为这里是裸吞。
            logging.getLogger("hergent").warning(
                "[fill-search] 日均销量聚合失败（忽略，该列会显示 0）: %s", e)
            avg_map = {}
        # ── v370：本人仓库存（老板选项 A）—— 一次聚合，查询数仍恒定 ──────────
        # 🔴 **只增键、不改 `current_stock`**：老版本小程序还在读它，改它的语义等于让
        #    「升级前后的库存数字变了」而无人解释。新增 `my_stock` 由前端优先采用。
        # ⚠️ **没有本人仓时（外部客户 / boss）根本不下发这个键** ——
        #    绝不能用 `my_stock=0` 冒充「你仓里没货」，那会把「不适用」说成「零库存」。
        my_stock_map = {}
        if _wh_ids:
            try:
                phw = ",".join("?" * len(_wh_ids))
                my_stock_map = {x[0]: x[1] for x in conn.execute(
                    f"SELECT product_id, COALESCE(SUM(quantity),0) FROM inventory "
                    f"WHERE product_id IN ({ph}) AND warehouse_id IN ({phw}) "
                    f"GROUP BY product_id", list(ids) + list(_wh_ids)).fetchall()}
            except Exception as e:
                logging.getLogger("hergent").warning(
                    "[fill-search] 本人仓库存聚合失败（回退全公司库存）: %s", e)
                my_stock_map = {}
        # ── v765：品牌报单日判定 —— **循环外算一次**，绝不在 for 里查库（N+1）──
        #   判据全在 `domain.brand_order_window`（唯一实现），这里只取结果。
        #   任何异常 ⇒ 空表 ⇒ 全部 orderable=True（fail-safe 方向是放行）。
        _bw = {}
        try:
            from domain.brand_order_window import period_brand_windows
            _bw = (period_brand_windows(period_id if in_scope else None, conn=conn)
                   or {}).get("brands") or {}
        except Exception as e:
            logging.getLogger("hergent").warning(
                "[fill-search] 品牌报单日判定失败（按全放行）: %s", e)
            _bw = {}

        for r in rows:
            pid = r[0]
            item = {
                # 索引顺序 = 上方两分支 `sel_rest` 的顺序契约，改动任一处必须两处同时改：
                #   0=id 1=name 2=spec 3=unit(报单单位) 4=sale_price 5=order_unit 6=unit_raw
                #   v371 追加：7=large_ratio 8=medium_unit 9=medium_ratio 10=large_unit
                "id": pid, "name": r[1], "spec": r[2], "unit": r[3],
                "sale_price": r[4],
                # v264c 只增两键（前端"只增键"消费，旧版不受影响）
                "order_unit": r[5], "unit_raw": r[6],
                # v760：条码 —— 索引 11 = 上方两分支 sel_rest 的末尾列。
                # ⚠️ 空串 = 真的没有条码，前端整节点不渲染（不用 0 冒充）。
                "barcode": (r[11] or "") if len(r) > 11 else "",
                # v765：品牌（索引 12 = 上方两分支 sel_rest 的末尾列）+ 本期可报判定。
                #   `brand_key` 已归一化（去括号备注），与 `/brand-window` 的键**同一套函数**；
                #   前端拿它查表，拿 `brand` 做展示 —— 两个都要，别只给一个。
                #   🔴 取不到 `brands` 项 ⇒ orderable=True：判定挂了不该让人报不了单。
                "brand": (r[12] or "") if len(r) > 12 else "",
                "current_stock": stock_map.get(pid, 0),
                "avg_daily_sales": round(avg_map.get(pid, 0.0), 2),
            }
            # ── v765：品牌可报判定（三键一起给，前端不做二次推导）──
            #   🔴 文案由后端给（`lock_tip`），前端不许自己拼「每周X、Y」——
            #      星期列表在前端拼必然与后端判据分叉（v759 同一教训）。
            _bk = _brand_label(item["brand"])
            _win = _bw.get(_bk) or {}
            item["brand_key"] = _bk
            item["orderable"] = bool(_win.get("orderable", True))
            item["lock_tip"] = "" if item["orderable"] else (_win.get("tip") or "")
            # 行内短标签（`周一、四`）：模板拼成「周一、四可报」。
            # 🔴 只下发**能报的星期**，不下发工具句 —— 行已经禁用了，
            #    再贴一句「本期不可提报」是重复信息，占的是本就紧张的右侧空间。
            item["lock_cn"] = "" if item["orderable"] else (_win.get("weekdays_label") or "")
            # ── v371：按「中单位优先」的显示口径折算（老板：「要和报单对齐」）─────
            # 🔴 索引 7~10 是 v371 在 `sel_rest` **末尾**追加的换算档案；
            #    只增不改前 7 个 ⇒ 既有列语义不动（`r[6]`=档案小单位、`r[5]`=报单单位）。
            _du, _conv = _disp_unit_conv(r[6], r[8], r[9], r[7], r[10], r[5], r[2])
            item["disp_unit"] = _du
            if _conv:
                # 有中单位（或报单单位是第三种）⇒ 库存与日均都折到该单位后下发。
                # ⚠️ **老字段 `current_stock` / `avg_daily_sales` 保持小单位原值**：
                #    改它们的语义等于让「升级前后的数字变了」而无人解释。
                item["stock_all_disp"] = round(float(stock_map.get(pid, 0) or 0) * _conv, 2)
                item["avg_disp"] = round(float(avg_map.get(pid, 0.0) or 0.0) * _conv, 2)
                if _wh_ids:
                    item["stock_disp"] = round(float(my_stock_map.get(pid, 0) or 0) * _conv, 2)
            else:
                # 无中单位 / 折不出来 ⇒ 显示单位就是原单位，**下发原值换个键名**，
                # 让前端只有一条取值路径（不必自己判断该不该折算）。
                item["stock_all_disp"] = stock_map.get(pid, 0)
                item["avg_disp"] = round(float(avg_map.get(pid, 0.0) or 0.0), 2)
                if _wh_ids:
                    item["stock_disp"] = my_stock_map.get(pid, 0)
            if _wh_ids:
                # v370：本人仓合计（小单位原值，未折算）。**0 在这里是有意义的真值**
                # （你的仓确实没这个货），与「不适用」严格分开。
                item["my_stock"] = my_stock_map.get(pid, 0)
            out.append(item)
    # `scope` 是**回执而非开关**：前端据此区分空态（"本期还没配置商品清单" vs
    # "搜索词没匹配到"）。只增键、不改既有键 —— 提审中的小程序版本仍在解析 items/total。
    return {"ok": True, "items": out, "total": total,
            "scope": "period" if in_scope else "catalog",
            "period_id": period_id if in_scope else 0,
            "brand": brand, "frequent": bool(frequent),
            # v370 只增两键：本人仓范围（前端据此说清「库存」是哪个仓的）+ 销量新鲜度
            "my_warehouses": _wh_ids,
            "sales_freshness": _fresh or {}}


@router.get("/products/fill-facets")
def fill_facets(request: Request, period_id: int = 0, store_id: int = 0):
    """小程序报单页的**筛选面**：本期清单内的品牌 chips + 「我的常报」就绪态。

    为什么单独一个端点、不塞进 fill-search：
      · 品牌是**整期聚合**，与分页无关 —— 塞进分页响应会让每翻一页都重算一遍；
      · 两者刷新时机不同：facets 跟「换期次 / 换门店」走，fill-search 跟「翻页 /
        搜索 / 换筛选」走。

    🔴 品牌**只从本期清单内取**：全库 471 个商品里有 `君乐宝`(37)、`蒙牛奶酪`(15)、
       `妙可蓝多`(6) 等本期根本不报的品牌，列出来点开是 0 项 —— 那是「看起来能用、
       其实没用」的假功能。
    🔴 数据不足时 `frequent.ready=False`，前端**整条不渲染**该 chip（R8）。
    """
    u = _auth(request)
    from .forecast_audit import _connect
    try:
        period_id = int(period_id or 0)
    except (TypeError, ValueError):
        period_id = 0
    try:
        store_id = int(store_id or 0)
    except (TypeError, ValueError):
        store_id = 0

    conn = _connect()
    in_scope = period_id > 0
    if in_scope:
        # 与 fill-search **逐字同一套**期次口径（含窗口回退），不另写一份
        _p = db.forecast_period_get(period_id) or {}
        _ws = _p.get("order_start") or ""
        _we = _p.get("order_end") or ""
        if _ws and _we:
            scope_cond = db.forecast_period_scope_sql("r")
            scope_args = [period_id, _ws, _we]
        else:
            scope_cond, scope_args = "r.period_id=?", [period_id]
        src = "forecast_import_products r LEFT JOIN products p ON p.id=r.product_id"
        base_cond = "(%s) AND r.product_id>0" % scope_cond
        base_args = list(scope_args)
        brand_col = "p.brand"
    else:
        src = "products"
        base_cond = "(is_active = 1 OR is_active IS NULL)"
        base_args = []
        brand_col = "brand"

    bmap = _brand_map(conn, src, base_cond, base_args, brand_col)
    # 🔴 空品牌(label='')下发为哨兵 `__blank__`：空串在 query 里和
    # "不过滤"无法区分，直接下发会让「未分类」chip 一点就变成显示全部。
    brands = [{"label": ("__blank__" if k == "" else k),
               "count": bmap[k]["count"], "values": bmap[k]["values"]}
              for k in sorted(bmap.keys(), key=lambda k: (-bmap[k]["count"], k))]
    try:
        total = conn.execute("SELECT COUNT(*) FROM %s WHERE %s" % (src, base_cond),
                             tuple(base_args)).fetchone()[0]
    except Exception:
        total = 0
    store_id = _store_or_zero(u, store_id)
    _ids, fmeta = _frequent_product_ids(conn, store_id, period_id)
    return {"ok": True, "scope": "period" if in_scope else "catalog",
            "period_id": period_id, "total": total,
            "brands": brands, "frequent": fmeta}


@router.put("/products/{pid}/alias")
async def set_product_alias(pid: int, request: Request):
    """设置商品别名（逗号分隔），如 '纯甄,蒙牛纯甄'。"""
    _auth(request)
    d = await request.json()
    r = db.product_set_alias(pid, (d or {}).get("alias", ""))
    if not r:
        raise HTTPException(404, "商品不存在")
    return {"ok": True, **r}


@router.post("/products")
async def create_product(request: Request):
    u = _auth(request)
    d = await _json_body(request); _v(Val0, d)
    # v280：`name` 是 product_create() 的**必填位置参数**，而请求体是原样 `**d` 展开的
    # ⇒ 少传 / 传空会抛 TypeError ⇒ 500。这是入参问题 ⇒ 400。
    if not str(d.get("name") or "").strip():
        raise HTTPException(400, "商品名称（name）不能为空")
    if "barcode" in d:
        d["barcode"] = _clean_barcode(d["barcode"])   # v804：建档也过同一份格式闸
    # v805：中 / 大单位条码输入框在「包装单位」页签，从 Excel 粘贴同样会带空格或多一位。
    #       生产只读实测：两列非空值共 119 条、最长 13 位、全部符合本格式 ⇒ 加闸不误伤存量。
    for _bk, _bl in (("medium_barcode", "中单位条码"), ("large_barcode", "大单位条码")):
        if _bk in d:
            d[_bk] = _clean_barcode(d[_bk], _bl)
    uname = u.get('display_name') or u.get('username', '')
    return {"success": True, "id": db.product_create(_user=uname, **d)}


@router.put("/products/{pid}")
async def update_product(pid: int, request: Request):
    u = _auth(request)
    body = await request.json()
    # ===================== v804：条码纠错（商品档案可改条码） =====================
    #   老板原话：「用户可能会输错条码，所以需要支持条码可修改」。
    #   🔴 三条生产实测事实（2026-11-07，tenant_1.db 只读探针）：
    #     ① `PRAGMA index_list(products)` 里 idx_products_barcode 的 unique=0 ⇒
    #        v89 唯一索引迁移当年被 _safe_migrate 静默跳过，**条码并非唯一约束**；
    #     ② 生产有 24 组重复条码（多规格共码 / 赠品占位码 / 两个户头），是**合法业务**；
    #     ③ 同名 + 同规格 + 同品牌 + 都在售的共码 = 0 组 ⇒ 只拦这种「真重复建档」不会误伤。
    #   ⇒ 不按「条码必须唯一」硬拦；只拦格式与真重复，合法共码放行但回执带提示。
    # v805：中 / 大单位条码与主条码共用格式闸（前端 v805 已把这两栏补进可编辑字段清单）。
    for _bk, _bl in (("medium_barcode", "中单位条码"), ("large_barcode", "大单位条码")):
        if _bk in body:
            body[_bk] = _clean_barcode(body[_bk], _bl)
    _bc_old, _bc_warn, _bc_name = "", "", ""
    if "barcode" in body:
        _bc = body["barcode"] = _clean_barcode(body.get("barcode"))
        with db.get_db() as _c:
            _bc_row = _c.execute("SELECT barcode, name, spec, brand FROM products WHERE id=?",
                                 (pid,)).fetchone()
            _others = _c.execute(
                "SELECT id, name, spec, brand FROM products WHERE barcode=? AND id<>? AND is_active=1",
                (_bc, pid)).fetchall() if _bc else []
        if _bc_row is None:
            raise HTTPException(404, "商品不存在")
        _bc_old = str(_bc_row["barcode"] or "").strip()
        _bc_name = str(_bc_row["name"] or "").strip()
        _cur_spec = str(_bc_row["spec"] or "").strip()
        _cur_brand = str(_bc_row["brand"] or "").strip()
        _true_dup = [r for r in _others
                     if str(r["name"] or "").strip() == _bc_name
                     and str(r["spec"] or "").strip() == _cur_spec
                     and str(r["brand"] or "").strip() == _cur_brand]
        if _true_dup:
            raise HTTPException(
                400,
                "条码「%s」已被同名同规格的商品「%s」使用 —— 这通常是重复建档；"
                "请先在商品档案里核对这两条，别把两个商品并成一个码" % (_bc, _bc_name))
        if _others:
            _bc_warn = ("已有 %d 个商品使用条码 %s（多规格共码属正常）；"
                        "保存后扫码 / 舟谱导入会按建档顺序匹配其中一条，请确认" % (len(_others), _bc))
    # v233：报单单位（「商品档案」页可改）—— **非法值在路由层拒掉并说清**，不靠查询层静默忽略
    #   （静默忽略 = 「改了没反应、也不报错」，本项目最难查的一类缺陷）。
    #   上界 8 必须与 `db/queries/products.py::_ORDER_UNIT_MAX` 同值。
    if "order_unit" in body:
        _ou = str(body.get("order_unit") or "").strip()
        if len(_ou) > 8:
            raise HTTPException(400, "报单单位请填单个单位名（如 件/箱/瓶/组/包），不能超过 8 个字符")
        body["order_unit"] = _ou
    # ===================== v683：三个「默认开单单位」的写入校验 =====================
    #   起因：`default_purchase_unit` / `default_sale_unit` / `default_gift_unit` 自 v234 起
    #   就有控件、能保存，但**全仓无任何读取点**（生产非空值 0 条）⇒ 配错也没有任何后果，
    #   所以从没人发现它们不生效。v683 起它们决定建单页预选哪一档（见
    #   `db/queries/product_pricing.py::default_unit_of`），配一个不存在的单位名会让
    #   下拉「看着像跟随档案、实际选不中任何一项」——必须在这里挡住。
    #   🔴 校验用「**将要生效**的档位名」：同一次 PUT 里可能同时把 `unit` / `medium_unit`
    #      改名，若只读库里的旧值，会出现"改名 + 设默认单位"这一组操作被误拒。
    _DU_FIELDS = (
        ("default_purchase_unit", "采购默认单位"),
        ("default_sale_unit", "销售默认单位"),
        ("default_gift_unit", "赠送默认单位"),
    )
    if any(_f in body for _f, _lab in _DU_FIELDS):
        _cur = db.product_get(pid) or {}
        _tier_keys = ("unit", "medium_unit", "large_unit")
        _tiers = []
        for _k in _tier_keys:
            _v = str((body[_k] if _k in body else _cur.get(_k)) or "").strip()
            if _v:
                _tiers.append(_v)
        for _f, _lab in _DU_FIELDS:
            if _f not in body:
                continue
            _val = str(body.get(_f) or "").strip()
            body[_f] = _val
            if _val and _val not in _tiers:
                raise HTTPException(
                    400,
                    "「%s」填的是「%s」，但这个商品的单位只有：%s —— 请从这些里选，"
                    "或留空表示「跟随档案单位」" % (
                        _lab, _val, " / ".join(_tiers) if _tiers else "（还没配任何单位）"))
    # v184b：到货周期（「商品档案」页该列的行内编辑走这里）——
    #   查询层 `normalize_arrival_days` 对认不出的值是**静默不写**（那是防线，不是交互）。
    #   但用户手输 999 天 / 带小数点 / 乱码时，静默不写 = 「改了没反应、也不报错」，
    #   这正是最难查的一类缺陷。故在路由层把非法值**显式拒掉**并说清正确范围。
    #   上界 365 必须与 `db/queries/products.py::_ATD_MAX`、前端 `utils/arrival.js::ARRIVAL_MAX` 同值。
    if "arrival_lead_days" in body:
        try:
            _adf = float(str(body["arrival_lead_days"]).strip())
        except (TypeError, ValueError):
            raise HTTPException(400, "到货周期必须是整数天数（如 3 表示 +3天）")
        if _adf != int(_adf):
            raise HTTPException(400, "到货周期必须是整天数（不能带小数）")
        _ad = int(_adf)
        if not (0 <= _ad <= 365):
            raise HTTPException(400, "到货周期请填 0~365 之间的天数（0 或留空 = 取消设置）")
        body["arrival_lead_days"] = _ad
    # v184c：拦「商品名称为空」—— 「商品档案」页的编辑弹窗可改名称，而 `products.name` 是
    #   NOT NULL，但**空串不是 NULL**，SQLite 会照收 ⇒ 库里出现无名商品，它在报单/小程序里
    #   就是一行空白，出问题都不知从哪查起。前端已拦一道，这里补第二道（API 也可被直连）。
    if "name" in body and not str(body.get("name") or "").strip():
        raise HTTPException(400, "商品名称不能为空")
    # v277：大单位换算 —— 「商品档案」页的「换算比：1 大单位 = ? 个小单位」。
    #   🔴 该字段此前**根本不在查询层白名单里** ⇒ 用户填了**静默不写、也不报错**
    #      （前端走 diff 把它放进 PUT body，`product_update` 不认就丢）。v277 补入白名单，
    #      补的同时必须配一层校验 —— 否则会写进**自相矛盾**的档案：
    #        · 有比值、没单位名 ⇒ `unit_display_map` 漏掉「大单位」这一档，
    #          用户永远看不到「X 箱」；目标页还会说该商品「缺大单位换算」。
    #        · 大单位名与档案 `unit` 同名 ⇒ `per_case` 走「按大单位报单 ⇒ 1 个 = 1 箱」分支，
    #          与用户刚填的比值**矛盾**（填 40，系统按 1 折）—— 正是本项目最怕的「填了没照做」。
    if "large_ratio" in body or "large_unit" in body:
        try:
            _lr = float(body.get("large_ratio") or 0)
        except (TypeError, ValueError):
            raise HTTPException(400, "换算比必须是数字（1 大单位 = ? 个小单位，如 40）")
        if _lr < 0:
            raise HTTPException(400, "换算比不能为负数（清空 = 填 0 或留空）")
        _lu = str(body.get("large_unit") or "").strip()
        if len(_lu) > 8:
            raise HTTPException(400, "大单位请填单个单位名（如 箱/件），不能超过 8 个字符")
        with db.get_db() as _c:
            _row = _c.execute("SELECT unit, medium_unit, large_unit FROM products WHERE id=?",
                              (pid,)).fetchone()
        _unit_now = str(_row["unit"] or "").strip() if _row else ""
        _mu_now = str(_row["medium_unit"] or "").strip() if _row else ""
        if "large_ratio" in body and _lr > 0 and not _lu:
            # 只改比值、没带单位名 ⇒ 档案里现存的单位名必须够用，否则补了也是废的
            if not (_row and str(_row["large_unit"] or "").strip()):
                raise HTTPException(400, "填了换算比就要同时填大单位名（如：大单位=箱，换算比=40）")
        if _lu:
            if _lu == _unit_now:
                raise HTTPException(400, "大单位不能与小单位「%s」同名 —— 请给它另取一个名（如 箱）" % _lu)
            if _lu and _lu == _mu_now:
                raise HTTPException(400, "大单位不能与中单位「%s」同名" % _lu)
    # 深挖第五期 ④：商品调价/档案更新审计（仅当含价格字段时记为调价）
    has_price = any(k in body for k in ("sale_price", "purchase_price", "dist_price", "cost"))
    if has_price:
        try:
            operator = u.get("display_name") or u.get("username") or str(u.get("id", ""))
            price_fields = {k: body[k] for k in ("sale_price", "purchase_price", "dist_price", "cost") if k in body}
            db.audit_log(operator, f"商品调价 #{pid} {price_fields}", "product_price",
                        str(pid), f"updated_fields={list(body.keys())}")
        except Exception:
            pass
    db.product_update(pid, _user=(u.get('display_name') or u.get('username', '')), **body)
    # v804：条码改了 ⇒ 把「条码→报单单位」人工映射一起搬过去。
    #   `forecast_barcode_units` 是唯一按**条码字符串**存业务配置的表（生产 115 行）；
    #   不搬 = 改正条码后报单单位回落默认档，旧码还残留一条永远用不上的配置。
    #   新码已有配置时不覆盖（尊重先到的人工设定），只删旧码；清空条码则保留旧映射（改回来还能用）。
    if "barcode" in body and body["barcode"] and _bc_old and _bc_old != body["barcode"]:
        try:
            with db.get_db() as _c2:
                _c2.execute(
                    "INSERT OR IGNORE INTO forecast_barcode_units(barcode, unit, product_name, updated_at) "
                    "SELECT ?, unit, ?, datetime('now','localtime') FROM forecast_barcode_units WHERE barcode=?",
                    (body["barcode"], _bc_name, _bc_old))
                _c2.execute("DELETE FROM forecast_barcode_units WHERE barcode=?", (_bc_old,))
                _c2.commit()      # get_db() 退出时是 rollback ⇒ 不显式 commit 会白做
        except Exception:
            pass                 # 老租户库可能还没建这张表；兼容读取层不能挡住主档保存
    _ret = {"success": True}
    if _bc_warn:
        _ret["barcode_warning"] = _bc_warn
    return _ret


# ==================== v617：按品牌批量设置到货周期 ====================
# 「本期预报」页发现到货周期大面积缺失时（生产实测 294 个清单商品里 238 个未设置），
# 逐个进「商品档案」点 238 次不现实 —— 周期本来就是按品牌成规则的，故给品牌级入口。
# 两个端点：① 读品牌覆盖统计（面板数据源）② 按品牌写（幂等）。
# ⚠️ 范围 = 该品牌**全部商品含停用**：本期清单 294 个里有 3 个 is_active=0 但照样在报单，
#    只动在售会让那 3 行"怎么设都不变"（见 db/queries/products.py 同段的实测说明）。

@router.get("/products/arrival-stats")
def product_arrival_stats(request: Request):
    """品牌 × 到货周期覆盖情况。面板靠它显示「在售 163 · 已设 35 · +3×30 / 未设×128」。"""
    _auth(request)
    return _arrival_brand_stats()


@router.post("/products/bulk-arrival")
async def product_bulk_arrival(request: Request):
    """按品牌批量设置到货周期。

    body: `{"items": [{"brand": "蒙牛低温", "days": 3}, ...]}`

    🔴 三条交互约定（与查询层注释同源，改这里先读那边）：
      · `days` **留空/缺省 = 跳过该品牌**（不动它）；要清除周期必须显式填 `0`。
        与「商品档案」页行内编辑（留空 = 取消设置）相反 —— 那边是点开某一格的定向动作，
        这边是成批动作，空格子多半只是"这个品牌我还没想好"。
      · 非法值一律 **400 显式拒掉**（带品牌名），不靠查询层静默忽略 ——
        「改了没反应也不报错」是本项目最难查的一类缺陷。
      · 返回值 `changed` = 真正变了的行数（重复设置同值 ⇒ 0），与前端「将修改 N 个」同源。
    """
    u = _auth(request)
    body = await request.json()
    items = body.get("items")
    if not isinstance(items, list) or not items:
        raise HTTPException(400, "请至少给一个品牌填到货天数")
    if len(items) > 60:
        raise HTTPException(400, "一次最多设置 60 个品牌（多余的请分两次）")
    cleaned = []
    for it in items:
        if not isinstance(it, dict):
            raise HTTPException(400, "参数格式不对：items 里每项应为 {brand, days}")
        brand = str(it.get("brand") or "").strip()
        label = brand or "未填品牌"
        raw = it.get("days")
        if raw is None or str(raw).strip() == "":
            continue                      # 留空 = 跳过（不是清空）
        try:
            f = float(str(raw).strip())
        except (TypeError, ValueError):
            raise HTTPException(400, "「%s」的到货天数必须是整数（如 3 表示 +3 天）" % label)
        if f != int(f):
            raise HTTPException(400, "「%s」的到货天数必须是整天数（不能带小数）" % label)
        d = int(f)
        if not (0 <= d <= 365):
            raise HTTPException(400, "「%s」的到货天数请填 0~365（0 = 清除设置）" % label)
        cleaned.append({"brand": brand, "days": d})
    if not cleaned:
        raise HTTPException(400, "没有填任何到货天数。留空 = 跳过该品牌；要清除周期请填 0")
    operator = u.get("display_name") or u.get("username") or str(u.get("id", ""))
    results, changed = [], 0
    for c in cleaned:
        r = _set_arrival_by_brand(c["brand"], c["days"], _user=operator)
        results.append(r)
        changed += int(r.get("changed") or 0)
    try:
        db.audit_log(operator,
                     "按品牌批量设置到货周期 " + str([(c["brand"], c["days"]) for c in cleaned]),
                     "product_arrival", "", "changed=%d" % changed)
    except Exception:
        pass
    return {"success": True, "changed": changed, "results": results}


@router.post("/products/batch-arrival")
async def product_batch_arrival(request: Request):
    """按**勾选的商品**批量设置到货周期（v618，预报页「批量操作 → 批量设置到货周期」）。

    body: `{"product_ids": [123, 456], "days": 3}`

    为什么不是上面那个按品牌端点：用户当场指出「同一个品牌到货周期也可能不一样」，
    生产数据也印证——「蒙牛低温」内部本就并存 +3(13) 与 +4(21)。按品牌设＝强行拉平。

    🔴 三条与品牌端点的差异（改这里先读 `db/queries/products.py::product_set_arrival_by_ids`）：
      · 只写**送来的这些 id**，范围完全由用户在表格里勾出来（可先品牌/周期/搜索筛）。
      · **不按 is_active 过滤** —— 勾中停用商品＝用户此刻就是要改它（本期清单里就混着 3 个）。
      · `days` 必填（0 = 清除设置）：这是"设置"弹窗，留空没有"跳过"的语义 ⇒ 400 显式拒。
    """
    u = _auth(request)
    body = await request.json()
    raw_ids = body.get("product_ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        raise HTTPException(400, "请先勾选商品，再设置到货周期")
    if len(raw_ids) > 3000:
        raise HTTPException(400, "一次最多设置 3000 个商品（超出的请分两次）")
    raw = body.get("days")
    if raw is None or str(raw).strip() == "":
        raise HTTPException(400, "请填到货天数（如 3 表示 +3 天；填 0 = 清除设置）")
    try:
        f = float(str(raw).strip())
    except (TypeError, ValueError):
        raise HTTPException(400, "到货天数必须是整数（如 3 表示 +3 天）")
    if f != int(f):
        raise HTTPException(400, "到货天数必须是整天数（不能带小数）")
    d = int(f)
    if not (0 <= d <= 365):
        raise HTTPException(400, "到货天数请填 0~365（0 = 清除设置）")

    operator = u.get("display_name") or u.get("username") or str(u.get("id", ""))
    r = _set_arrival_by_ids(raw_ids, d, _user=operator)
    try:
        db.audit_log(operator,
                     "按选中商品批量设置到货周期 days=%d ids=%d" % (d, len(raw_ids)),
                     "product_arrival", "", "found=%d changed=%d" % (
                         int(r.get("found") or 0), int(r.get("changed") or 0)))
    except Exception:
        pass
    return {"success": True, **r}


@router.post("/products/batch-order-days")
async def product_batch_order_days(request: Request):
    """按**勾选的商品**批量设置「下单日」节奏（v673，预报页「批量操作 → 批量设置下单日」）。

    body: `{"product_ids": [123, 456], "rule": "p:odd"}`

    由来（用户原话）：「已经能给每个商品配到货周期，但下单的时候还是得自己算今天该下哪些单品」。
    `arrival_lead_days` 只回答「下单后几天到货」，不回答「哪天该下单」——
    本字段补的就是后者，两者正交、可同品牌不同值。

    🔴 三条与 batch-arrival 逐条同构的纪律（改这里先读 `product_batch_arrival`）：
      · 只写**送来的这些 id**，范围由用户在表格里勾出来。
      · **不按 is_active 过滤** —— 勾中停用商品＝用户此刻就是要改它。
      · `rule` 必填但**允许空串**（= 清除设置、按「每天」算）：设置弹窗里"清空"是明确动作，
        不作为"跳过"。认不出的串 ⇒ 400，绝不猜。
    """
    u = _auth(request)
    body = await request.json()
    raw_ids = body.get("product_ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        raise HTTPException(400, "请先勾选商品，再设置下单日")
    if len(raw_ids) > 3000:
        raise HTTPException(400, "一次最多设置 3000 个商品（超出的请分两次）")
    if "rule" not in body:
        raise HTTPException(400, "请选择下单日（每天 / 单号 / 双号 / 每周几 / 每月几号）")
    rule = body.get("rule")
    if rule is not None and not isinstance(rule, str):
        raise HTTPException(400, "下单日格式不对，请重新选择")

    operator = u.get("display_name") or u.get("username") or str(u.get("id", ""))
    r = _set_order_days_by_ids(raw_ids, rule, _user=operator)
    if r.get("rule") is None:
        raise HTTPException(400, "下单日格式认不出（支持 每天 / 单号 / 双号 / 每周几 / 每月几号）")
    try:
        db.audit_log(operator,
                     "按选中商品批量设置下单日 rule=%r ids=%d" % (r.get("rule"), len(raw_ids)),
                     "product_order_days", "", "found=%d changed=%d" % (
                         int(r.get("found") or 0), int(r.get("changed") or 0)))
    except Exception:
        pass
    return {"success": True, **r}


@router.post("/products/bulk-upsert")
async def bulk_upsert_products(request: Request):
    """Web 预报模块「商品清单」网格批量写入：按条码→名称 upsert 商品主档。
    body: {rows:[{name,barcode,spec,unit,sale_price,purchase_price,safety_stock,expiry_days,product_code,dist_price}]}
    用于网格直编 + 从 Excel 粘贴；source='web_grid' 标记手动录入，避免连接器同步静默覆盖。
    product_code=厂家编码（舟谱里的厂家商品编码），dist_price=分销价（≠标准售价 sale_price）。

    ⚠️ 可选键 `factory_price` / `arrival_lead_days` / `order_unit` 走**「显式提供才写」**守卫
    （见函数内注释）：本函数的其余字段是**无条件覆盖**（缺省写 0），而调用方（ Forecast 商品清单
    网格）并不带这三个键 —— 若放进上面的 fields 字面量，每次网格保存都会把用户补好的值清零。"""
    u = _auth(request)
    # v197（P2-2）：慢写监控起点。放在鉴权**之后**、请求体解析**之前** ——
    # 连"读 body 慢"也纳入统计，因为大网格（数百行）的 body 解析本身就不便宜。
    _t0 = time.perf_counter()
    try:
        b = await request.json()
    except Exception:
        b = {}
    rows = b.get("rows") if isinstance(b, dict) else None
    if not isinstance(rows, list):
        raise HTTPException(400, "rows 必须是数组")
    uname = u.get("display_name") or u.get("username", "")
    inserted = updated = skipped = 0
    # v612（2026-10-19）：**逐行回执档案号**，与入参 `rows` **按索引一一对应**（跳过行为 0）。
    # 为什么必须回：前端「改单」里补录的商品行，保存时先调本接口落商品档案、再调
    # `save-matrix` 落数量 —— 而 save-matrix 载荷里的 `product_id` 取自**行对象**。
    # 本接口此前只回 `inserted/updated` 两个计数、不回 id ⇒ 新增行保存后 `product_id`
    # 仍是 0，后果有两层：
    #   ① 每次保存都把它当"新商品"重发一遍（写放大，且会不断覆盖同一行档案）；
    #   ② 本期商品清单（`forecast_import_products`）的唯一键是 (period_id, product_id)
    #      ⇒ 拿不到 id 就无法把新商品登进清单，小程序报单页永远看不到它。
    # ⚠️ 用**索引对齐**而不是按条码/名称回查：名称可以被用户改、条码可以为空，
    #    只有入参位置是确定的。前端 `prodRows[i] ↔ ids[i]` 直接按位取。
    _ids = [0] * len(rows)

    def _f(v):
        try:
            return float(v or 0)
        except (TypeError, ValueError):
            return 0.0

    def _i(v):
        try:
            return int(v or 0)
        except (TypeError, ValueError):
            return 0

    # v195（2026-09-19 止血）：待审品牌登记收集器。
    # 🔴 为什么不能在下面的写事务里直接调 track_brand()：
    #   track_brand() 内部用 `with get_db()` **另开一条连接**去写 brand_pending
    #   （erp_db.py:8417 → add_brand_pending:8358），而 connection._sqlite_connect 的重入分支
    #   会为它拿一条**新连接**（源码注释自述 "get a fresh throwaway connection to preserve
    #   transaction isolation"）⇒ 必然撞上本事务**尚未提交**的写锁 ⇒ 每行白等
    #   PRAGMA busy_timeout=5000（connection.py:228）才抛 `database is locked`。
    #   实测（2026-09-18 生产 tenant_1）：28 行带品牌 ⇒ 28×5 ≈ 140 秒
    #   ⇒ 前端 20 秒超时中止（client.js:184）⇒ nginx 499 ⇒ 用户看到「保存失败」而服务端还在跑。
    #   ⇒ 循环内只做纯字符串 normalize_brand()（返回值与 track_brand **完全相同**，
    #     故写库内容一字不变）；登记统一挪到事务提交之后，那时不会撞自己的锁。
    brand_seen = []
    _tx0 = time.perf_counter()   # v197（P2-2）：只量**持写锁的那一段**（瓶颈判据，见函数末慢写日志）
    with db.get_db_tx() as conn:
        for _idx, r in enumerate(rows):
            if not isinstance(r, dict):
                skipped += 1
                continue
            name = str(r.get("name") or "").strip()
            barcode = str(r.get("barcode") or "").strip()
            if not name and not barcode:
                skipped += 1
                continue
            pid_ = None
            if barcode:
                row = conn.execute("SELECT id FROM products WHERE barcode=? AND is_active=1 LIMIT 1", (barcode,)).fetchone()
                if row:
                    pid_ = row["id"]
            # v864（2026-11-13）：补「厂家编码」这一路认回。
            #   🔴 为什么必须有：厂家下单表（新希望等）导出的 8 位 `product_code` 才是同一商品的
            #      稳定身份，而表里的 13 位条码常与档案差末位（换包装）⇒ 只按 barcode→name 认，
            #      整个商品会被**再建一条**。实测生产 tenant_1：45 行粘出 8 条重复档，
            #      新档没数量 ⇒ 不进本期清单 ⇒ 用户看到「45 个品保存后只剩 41 个」。
            #   ⚠️ 顺序仍是 barcode 优先：barcode 是扫码/发货的身份字段，命中即认定；
            #      product_code 只在前两路都空时才兜底，不改变既有行的归宿。
            _product_code = str(r.get("product_code") or "").strip()
            if pid_ is None and _product_code:
                row = conn.execute(
                    "SELECT id FROM products WHERE product_code=? AND is_active=1 LIMIT 1",
                    (_product_code,),
                ).fetchone()
                if row:
                    pid_ = row["id"]
            if pid_ is None and name:
                row = conn.execute("SELECT id FROM products WHERE name=? AND is_active=1 LIMIT 1", (name,)).fetchone()
                if row:
                    pid_ = row["id"]
            fields = {
                "name": name or (f"商品#{barcode}" if barcode else "未命名"),
                "barcode": barcode,
                "spec": str(r.get("spec") or ""),
                "unit": str(r.get("unit") or "件"),
                "sale_price": _f(r.get("sale_price")),
                "purchase_price": _f(r.get("purchase_price")),
                "safety_stock": _i(r.get("safety_stock")),
                "expiry_days": _i(r.get("expiry_days")),
                "product_code": str(r.get("product_code") or ""),
                "dist_price": _f(r.get("dist_price")),
                "source": "web_grid",
                "source_id": uname,
            }
            brand_raw = str(r.get("brand") or "").strip()
            # 仅在显式提供 category 键时才写分类，避免 Forecast 网格不传 category 时清空已有商品分类
            if r.get("category") is not None:
                fields["category"] = str(r.get("category") or "")
            # v157 同上：进价**必须**走「显式提供才写」的守卫。
            # 本函数的销量价字段是**无条件覆盖**（缺省写 0），而 Forecast 的「商品清单」网格
            # 调本接口时并不带进价 —— 若把 factory_price 放进上面的 fields 字面量，
            # 每次网格保存都会把用户刚补的进价清零。
            if r.get("factory_price") is not None:
                fields["factory_price"] = _f(r.get("factory_price"))
            # v184b：到货周期**同理必须走「显式提供才写」** —— 本接口被 Forecast 的「商品清单」
            #   网格与「商品档案 → 新增」共用；网格保存时不带该键，无条件覆盖会把导入来的
            #   +3天 清零（与进价同一类坑，那边已经踩过一次）。
            #   ⚠️ 判据用 `is not None` 而**不是**真值判断：0 是**合法值**（= 取消设置），
            #      用 `if r.get(...)` 会把「显式取消」静默忽略掉。
            #   归一化复用查询层同一份规则（`db.normalize_arrival_days`）—— 认不出就整列不写
            #   （宁可不写，不写脏）；三条写路径（PUT / 本接口 / 新建）因此共享同一个防线。
            if r.get("arrival_lead_days") is not None:
                _ad = db.normalize_arrival_days(r.get("arrival_lead_days"))
                if _ad is not None:
                    fields["arrival_lead_days"] = _ad
            # v233：报单单位**同理必须走「显式提供才写」** —— 本接口被 Forecast 的「商品清单」
            #   网格与「商品档案 → 新增」共用；网格保存时不带该键，无条件覆盖会把用户
            #   在档案里特意指定的报单单位清空（进价 / 到货周期两列都踩过同一个坑）。
            #   ⚠️ 判据用 `is not None` 而**不是**真值判断：空串是**合法值**
            #      （= 清掉人工指定 ⇒ 回退跟随 `products.unit`），用 `if r.get(...)` 会把
            #      「显式取消指定」静默忽略掉 —— 用户点了清除却怎么也清不掉。
            #   归一化复用查询层同一份规则（`db.normalize_order_unit`）—— 值过长就整列不写
            #   （宁可不写，不写脏）；三条写路径（PUT / 本接口 / 新建）因此共享同一个防线。
            if r.get("order_unit") is not None:
                _ou = db.normalize_order_unit(r.get("order_unit"))
                if _ou is not None:
                    fields["order_unit"] = _ou
            # v860（2026-11-13）：永辉编码 / 下单日 两列从「只读」放开为**可粘贴回写**，
            #   与 arrival_lead_days 走同一条「显式提供才写」纪律（见上）。
            #   ⚠️ `yonghui_code` 与 `product_code` 是**两套编码**（v670）：前者是永辉门店/分销
            #      系统认的，后者是厂家下单系统认的。写错字段 = 两种编码在同一列互相覆盖，
            #      下游对账全乱 —— 这也是前端 HEADER_KEYS 里「永辉代码」原来映射错的那处。
            if r.get("yonghui_code") is not None:
                fields["yonghui_code"] = str(r.get("yonghui_code") or "").strip()[:64]
            #   下单日存的是**紧凑串**（`d` / `w:1,3,5` / `p:odd` / `m:3,7`），语义见
            #   `db/queries/products.py::normalize_order_rule`。前端（orderDays.orderRuleFromText）
            #   已把「单号 / 周一三五 / 每月3、7、11号」翻成紧凑串，这里只做**结构校验**；
            #   认不出就整列不写（宁可不写，不写脏）。
            if r.get("order_days") is not None:
                _od = normalize_order_rule(r.get("order_days"))
                if _od is not None:
                    fields["order_days"] = _od
            # v864b：认回的行若带的是「截断简称」（档案名以它开头，如 `…100g*3` vs
            #   `…100g*3杯*12组`），**不回写 name** —— 否则档案里能看出包装规格的完整名
            #   会被一次粘贴永久截短。手改名（不是前缀关系）仍然照写。
            if pid_ and name:
                _cur = conn.execute("SELECT name FROM products WHERE id=?", (pid_,)).fetchone()
                _cn = (_cur["name"] if _cur else "") or ""
                if _cn and _cn != name and _cn.startswith(name):
                    fields.pop("name", None)
            if pid_:
                sets = ", ".join(f"{k}=?" for k in fields)
                conn.execute(f"UPDATE products SET {sets} WHERE id=?", list(fields.values()) + [pid_])
                updated += 1
                _ids[_idx] = int(pid_)          # v612：命中已有档案 ⇒ 回它的 id
                if brand_raw:
                    nb = db.normalize_brand(brand_raw)          # 纯字符串，不碰库
                    if nb:
                        brand_seen.append(nb)
                    conn.execute("UPDATE products SET brand=? WHERE id=?", (nb, pid_))
            else:
                ins = dict(fields)
                ins["is_active"] = 1
                if brand_raw:
                    nb = db.normalize_brand(brand_raw)          # 纯字符串，不碰库
                    if nb:
                        brand_seen.append(nb)
                    ins["brand"] = nb
                cols = ", ".join(ins.keys())
                q = ", ".join("?" for _ in ins)
                _cur = conn.execute(f"INSERT INTO products ({cols}) VALUES ({q})", list(ins.values()))
                # v612：把新建档案的自增 id 回给调用方（见函数上方 `_ids` 注释）。
                try:
                    _ids[_idx] = int(_cur.lastrowid or 0)
                except (TypeError, ValueError):
                    _ids[_idx] = 0
                inserted += 1
    _tx_s = time.perf_counter() - _tx0     # v197（P2-2）：持写锁时长 —— 真正的瓶颈指标
    # 事务已提交、写锁已释放 —— 此刻登记才不会撞自己的锁（这行以前在事务内，是本次事故根因）。
    # 逐行调用、不跨行去重 ⇒ ref_count 累加语义与改动前逐字一致。
    #
    # v197（P2-1）：**登记失败不再让整个请求失败**。
    #   执行到这里时事务已经提交。此刻抛异常，客户端收到的是 500「保存失败」，
    #   而数据其实已经落库 ⇒ 用户刷新发现改动都在。「报了失败但其实成功」比
    #   「报了成功但其实失败」更难排查：用户会反复重存，甚至以为要重录一遍。
    #   ⇒ 逐个 try/except 吞住失败并计数，把结果作为**回执字段**带回前端
    #     （前端据此提示「商品已保存，但 N 个品牌未能登记待审」—— 两件事分开说清楚）。
    _brand0 = time.perf_counter()
    brand_fail = 0
    for nb in brand_seen:
        try:
            db.track_brand(nb, "web_grid")
        except Exception as e:
            brand_fail += 1
            # 登记失败不影响本次保存结果，但必须留下**可达**的痕迹：
            # 静默吞掉的话，品牌候选下拉会永久缺这几个品牌，而没人查得到原因。
            # v197：日志前缀里的 [request_id] 由 server.py 的 logging filter 自动注入
            # （_request_id_var @19 + request_id_middleware @214），无需手动透传。
            _log.warning("[bulk_upsert] 品牌登记失败 brand=%s: %s", nb, e)
    _brand_s = time.perf_counter() - _brand0
    # v197（P2-2）：慢写告警。**拆成「事务 / 品牌登记 / 总计」三段**打印的原因：
    #   v195 那次事故的病征恰好是「总计 140 秒、事务 0.2 秒、其余全耗在事务之外的品牌登记」——
    #   只看总耗时会把这类问题误判成「数据库慢」，从而往错的方向查。
    _total_s = time.perf_counter() - _t0
    if _total_s > SLOW_WRITE_SEC:
        _log.warning(
            "[bulk_upsert] 慢写 %.2fs（事务 %.2fs / 品牌登记 %.2fs）rows=%d inserted=%d updated=%d skipped=%d brands=%d failed=%d",
            _total_s, _tx_s, _brand_s, len(rows), inserted, updated, skipped, len(brand_seen), brand_fail,
        )
    return {"success": True, "inserted": inserted, "updated": updated, "skipped": skipped,
            # v612：与入参 `rows` 同序的档案号（0 = 该行被跳过 / 未落库）
            "ids": _ids,
            "brands_seen": len(brand_seen), "brands_failed": brand_fail}


@router.get("/products/grid")
def products_grid(request: Request):
    """Web 预报模块编辑网格用的精简商品主档：返回全部在售商品的录入字段。"""
    _auth(request)
    # v130: 必须显式传大 limit —— 默认 limit=200，在售商品超过 200 时会被静默截断，
    # 导致报单网格缺商品、品牌筛选下拉候选被砍（与 /api/products 保持一致取全量）。
    # v653：改用 product_grid_rows() —— 与 product_list 同一行集/排序，但只构造本端点
    #   真正输出的 21 列（products 表实测 79 列，全量 dict 转换占该端点后端耗时约 3/4）。
    items = db.product_grid_rows()
    out = []
    for p in items:
        out.append({
            "id": p.get("id"),
            "name": p.get("name") or "",
            "barcode": p.get("barcode") or "",
            "spec": p.get("spec") or "",
            "unit": p.get("unit") or "件",
            # v233：报单单位（人工在「商品档案」页指定；空 = 未指定 ⇒ 全链路回退档案 `unit`）。
            #   ⚠️ 这里下发的是**原始人工值**，**不**在本层做「order_unit ?: unit」的合并 ——
            #   合并的唯一实现在后端 SQL（`db.queries.products::order_unit_sql`），
            #   而档案页需要能分辨「有没有人工指定过」（合并后这个信息就没了）。
            "order_unit": p.get("order_unit") or "",
            # v222：三级单位换算必须随主档下发 —— 前端 `Forecast.vue::perCase` 已改为
            #   「档案换算优先 → 规格解析回退」，**拿不到这几个字段就等于全部回退**（白改）。
            # 🔴 权威唯一性：这是「1 件 = 24 瓶」在本系统的**唯一权威**，来源是舟谱档案导入
            #   （import_zhoupu.py 读「大单位换算」），已有消费方 domain/pricing_engine.py。
            #   `unit_conversions` / `unit_archive` 是 0 行的空表，**不得反向写入**（第二份拷贝必然漂移）。
            # ⚠️ 判据是 `large_ratio>0`，**不是** `has_multi_unit` —— 实测该标志位漏标 9 条
            #   （有换算但标志位=0），拿标志位当判据会静默漏掉这 9 个商品。
            # 取值口径：大单位 = 件/箱（用户拍板保留两个名字，客户习惯不同），中单位选填。
            "large_unit": p.get("large_unit") or "",
            "large_ratio": p.get("large_ratio") or 0,
            "medium_unit": p.get("medium_unit") or "",
            "medium_ratio": p.get("medium_ratio") or 0,
            "sale_price": p.get("sale_price") or 0,
            "purchase_price": p.get("purchase_price") or 0,
            # v190：补发 `factory_price` —— 此前**漏发**，前端 `factoryPrice()` 只能回退 purchase_price，
            #   与后端口径（`db.factory_price_sql`：factory_price 优先、缺则取 purchase_price）不是同一个数：
            #   凡档案里两列不相等的商品，预报页的「单价(进价/箱)」与报单金额都与后端算的对不上。
            #   另一个直接后果：用户在预报页手工录入进价、回写档案后，**页面自己读不回来**
            #   （grid 不下发 ⇒ 行映射拿不到 ⇒ 又回退 purchase_price）⇒ 表现为「填了没生效」。
            #   前端唯一解析处 Forecast.vue::factoryPrice(r)（与 ProductArchive.vue::fpEff 同规则）。
            "factory_price": p.get("factory_price") or 0,
            "safety_stock": p.get("safety_stock") or 0,
            "expiry_days": p.get("expiry_days") or 0,
            "product_code": p.get("product_code") or "",
            "dist_price": p.get("dist_price") or 0,
            "category": p.get("category") or "",
            "brand": p.get("brand") or "",
            # v184b：到货周期（= 该单品下单后第几天到货的**提前天数**，如 3 = 「+3天」）。
            #   物理列 products.arrival_lead_days（v109 迁移，DEFAULT 0）。
            #   🔴 写入口有**两个**（都落同一列，展示都走前端 utils/arrival.js::arrivalCycleText）：
            #      ① 预报导入的「到货周期」列 —— 文本「+N天」/「+N到货」→ 整数，
            #         见 import_router._re_rhythm，落库在该文件的第二遍 UPDATE；
            #      ② 「商品档案」页该列的行内编辑 / 新增表单 → `PUT /api/products/{id}`
            #         （`update_product`，白名单在 db/queries/products.py）。
            #   而**主表网格**里本列是**只读**（Forecast.vue 的 edit:'ro'）⇒ 网格既不能改、
            #   也不该改；故这里只读下发。`bulk_upsert` 里对它的写入走「显式提供才写」守卫
            #   （见该函数），网格保存不带该键 ⇒ 不会把导入来的值覆盖成空。
            #   ⚠️ 与 products.lead_time_days（补货算法用的提前期，默认 7）不是同一个量：
            #      那个进安全库存/补货点公式，不面向报单用户。别把两者混用。
            "arrival_lead_days": p.get("arrival_lead_days") or 0,
            # v670：永辉代码（永辉门店系统编码）。汇总表「永辉编码」列的数据源之一；
            #   本端点只下发、**不接受回写**（该列在汇总表里只读，维护入口在商品档案）。
            "yonghui_code": p.get("yonghui_code") or "",
            # v673：下单日节奏（哪天该下单）。紧凑串，语义见 db/queries/products.py::normalize_order_rule
            #   与前端 utils/orderDays.js。空串 = 未设置（前端按「每天」处理）。
            #   本端点只读下发；写入口 = 预报页「批量操作 → 批量设置下单日」。
            "order_days": p.get("order_days") or "",
            # v161: 自定义列的值（JSON 扩展列，键 = 列注册表里的 field_name）。
            # 与列注册表（GET /api/forecast/columns）配对使用：那边给"有哪些列"，这边给"每行的值"。
            "extra": db.load_extra(p.get("extra_json")),
        })
    return {"items": out}


@router.post("/products/extra-values")
async def products_extra_values(request: Request):
    """批量写自定义列的值（报单矩阵「主档列」）。

    body: {"items": [{"id": <product_id>, "values": {<列key>: <值>}}]}
    语义：**合并写**（只覆盖传进来的键；值为空 = 删除该键）。
    ⚠️ 未知列 / 系统列 key 一律 400 —— 绝不静默丢弃（静默丢弃 = 用户"填了没生效"且无从诊断）。
    """
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须为对象")
    try:
        res = db.set_column_values(db.MODULE_PRODUCTS, d.get("items"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, **res}


@router.post("/products/last-prices-batch")
async def products_last_prices_batch(request: Request):
    """S1.1：商品档案列表「上次售价 / 上次采购价」两列的批量数据源。

    🔴 口径与 `db.queries.sales::get_last_prices`（单品接口 `/api/last-prices/{id}`）
       **逐字同构**：按 `sale_orders.id / purchase_orders.id` 倒序取最近一笔的
       `order_items.unit_price` + 单据日期。逐商品查询而不是自造聚合 SQL，就是为了
       不产生「列表显示的上次价 ≠ 点进去看到的上次价」两套口径。

    🔴 价格不舍入（memory 铁律）：返回原始 unit_price，格式化只在前端 money() 做。

    🔴 采购价隔离（进货价属商业秘密）：无 `data` 模块权限的角色（如司机 driver、
       外部客户）只拿售价，采购价与日期抹空 —— 后端抹，不只靠前端藏列。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体格式错误")
    ids_raw = (body or {}).get("ids") or []
    if not isinstance(ids_raw, list):
        raise HTTPException(400, "ids 必须是商品 id 数组")
    ids = []
    for x in ids_raw[:500]:                      # 上限防滥用；档案页一页远小于此
        try:
            iv = int(x)
        except (TypeError, ValueError):
            continue
        if iv > 0:
            ids.append(iv)
    can_see_purchase = _check_perm(u, "data", "read")
    out = {}
    if not ids:
        return {"items": out}
    with _get_db() as conn:
        for pid in ids:
            try:
                sale = conn.execute(
                    "SELECT soi.unit_price,so.order_date FROM sale_order_items soi "
                    "JOIN sale_orders so ON soi.order_id=so.id "
                    "WHERE soi.product_id=? ORDER BY so.id DESC LIMIT 1", (pid,)).fetchone()
                purchase = conn.execute(
                    "SELECT poi.unit_price,po.order_date FROM purchase_order_items poi "
                    "JOIN purchase_orders po ON poi.order_id=po.id "
                    "WHERE poi.product_id=? ORDER BY po.id DESC LIMIT 1", (pid,)).fetchone()
            except Exception:
                # 老库可能缺某张单据表：该商品返回空，不让整批 500
                sale = purchase = None
            out[str(pid)] = {
                "last_sale_price": sale[0] if sale else 0,
                "last_sale_date": sale[1] if sale else "",
                "last_purchase_price": (purchase[0] if purchase else 0) if can_see_purchase else 0,
                "last_purchase_date": (purchase[1] if purchase else "") if can_see_purchase else "",
                "can_see_purchase": 1 if can_see_purchase else 0,
            }
    return {"items": out}


@router.get("/products/{pid}/changes")
def product_changes(pid: int, request: Request):
    _auth(request)
    return db.get_product_changes(pid)


@router.get("/products/{pid}/detail")
def product_detail(pid: int, request: Request):
    _auth(request)
    p = db.product_get(pid) or HTTPException(404)
    return p


@router.get("/products/{pid}/unit-prices")
def product_unit_prices(pid: int, request: Request):
    """价格矩阵（按单位档位）：0=小单位 / 1=中单位 / 2=大单位。v234 仅展示用，不切换预报/返利读价链。"""
    _auth(request)
    return {"items": get_unit_prices(pid)}


@router.put("/products/{pid}/unit-prices")
async def put_product_unit_prices(pid: int, request: Request):
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体必须是 JSON")
    rows = body.get("items") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        raise HTTPException(400, "items 必须是数组（每个元素一个单位档位的价）")
    for i, r in enumerate(rows):
        lvl = r.get("unit_level")
        if lvl not in (0, 1, 2):
            raise HTTPException(400, f"第 {i+1} 行的 unit_level 必须是 0/1/2")
    items = set_unit_prices(pid, rows, _user=(u.get('display_name') or u.get('username', '')))
    return {"items": items}


# ---- Contacts ----
@router.get("/contacts")
def list_contacts(request: Request, keyword: str = "", type: str = "", channel: str = "",
                  include_inactive: bool = False, limit: int = 20, offset: int = 0,
                  region: str = "", region_blank: bool = False,
                  level: str = "", level_blank: bool = False,
                  assigned_salesperson: str = "", created: str = "", status: str = "",
                  tag: str = "", parent_id: str = "", chain_only: bool = False):
    _auth(request)
    # v316：修两处「静默只给 200 条」的缺陷。
    #   旧实现 `items = db.contact_list(keyword, type)` 把 limit/offset **丢掉了**
    #   （`contact_list` 默认 limit=200），然后 `total = len(items)` ⇒
    #   ① 前端看得到的永远只有前 200 条；② 「共 N 条」显示成 200（生产客户 758 条）。
    #   两个数字一起错、还互相自洽 ⇒ 页面看起来完全正常，只有翻页到头才发现。
    #   现在：行走真分页、总数走 DB COUNT。兼容性：旧调用方（`/contacts?limit=200`）
    #   拿到的行数与改动前一致，只有「原本取不到的第 201 行起」变得可取 → 只会更全。
    #   `channel`（v316 新增，默认空 = 不筛）也是可选参数 ⇒ 旧调用方零影响。
    # v976（2026-11-18）：`include_inactive` —— 停用后的客户要**看得回来**。
    #   🔴 这参数不是可选的"锦上添花"：`_contact_where` 默认就带 `c.is_active=1`，
    #      不开口子的话「停用」= **客户从 702 条里凭空消失**，老板第一反应是数据丢了。
    #      前端列表页给一个「显示已停用」开关，勾上时传 `include_inactive=1`。
    #   ⚠️ total 与 items 必须**用同一个 include_inactive**：两处不一致就会变成
    #      「只翻到 12 行、却显示共 702 条」那种自相矛盾的界面（v316 已为同类问题付过代价）。
    # v977（2026-11-18）：片区树 + 深筛。新增 7 个维度**打包成一个 dict** 传给
    #   count / list 两处（同一份），杜绝"加了筛选忘了计数"：
    #   region / region_blank（片区树的「未分配」节点）/ level / level_blank /
    #   assigned_salesperson / created（today|yesterday|d7|d30）/ status（active|inactive|all）。
    flt = dict(region=region, region_blank=bool(region_blank),
               level=level, level_blank=bool(level_blank),
               assigned_salesperson=assigned_salesperson,
               created=created, status=status,
               # v978：标签（整串精确匹配）与所属连锁（parent_id 用 str 接，
               #   因为「0」是有意义的值=只看总部/独立店，用 int 默认值 0 就分不清"没传"）
               tag=tag, parent_id=parent_id, chain_only=bool(chain_only))
    total = _contact_count(keyword, type, include_inactive=include_inactive,
                           channel=channel, **flt)
    items = db.contact_list(keyword, type, include_inactive=include_inactive,
                            limit=limit, offset=offset, channel=channel, **flt)
    return {"items": items, "total": total}


@router.get("/contacts/region-tree")
def contact_region_tree(request: Request, type: str = "customer", status: str = ""):
    """片区树（v977）：左侧「全部 / 各片区 / 未分配片区」+ 每格客户数。

    🔴 注册位置必须在 `GET /contacts/{cid}` **之前**（同 `contact_options` 的注释）：
       FastAPI 按注册顺序匹配路径，排在后面会被 `/contacts/{cid}` 先捕获 →
       cid:int 解析 "region-tree" 失败 → **422**（看起来像"参数错"的假报错）。
    """
    _auth(request)
    return _contact_region_tree(type or 'customer', status=status)


@router.get("/contacts/tag-options")
def contact_tag_options(request: Request, type: str = "customer"):
    """客户标签字典 + 每个标签的真实使用数（v978）。

    为什么把「字典」和「用了几家」放一起返回：老板在标签管理里最想知道的
    不是"我定义过哪些标签"，而是**"哪些标签其实一个客户都没打"** ——
    那些是他当初建了没用上的，删掉不影响任何人。

    🔴 计数按**整串精确包含**算（`','||tags||',' LIKE '%,X,%'`），
       不用 `LIKE '%X%'`：否则「冰柜」这个标签会把打了「冰柜维修」的客户也算进去，
       界面上显示"冰柜 3 家"，点进去只筛出 1 家。
    """
    _auth(request)
    ct = normalize_ctype(type or 'customer') or 'customer'
    with _get_db() as conn:
        defs = [dict(r) for r in conn.execute(
            "SELECT id, name, color, sort_order FROM tag_definitions "
            "WHERE tag_type='contact' AND is_active=1 ORDER BY sort_order, name").fetchall()]
        for t in defs:
            t['count'] = conn.execute(
                "SELECT COUNT(*) FROM contacts c WHERE c.type IN (?,'both') AND c.is_active=1 "
                "AND (',' || REPLACE(COALESCE(c.tags,''),' ','') || ',') LIKE ?",
                (ct, '%,' + str(t['name']).replace(' ', '') + ',%')).fetchone()[0]
        # 库里已用、但字典里没有的标签（Excel 导入带入的历史值）。
        # 🔴 必须返回：只回字典的话，这些"野标签"在筛选下拉里看不见，
        #   而按它们筛是有结果的 —— 老板会以为筛选坏了。
        known = {str(t['name']).replace(' ', '') for t in defs}
        used = {}
        for r in conn.execute(
                "SELECT tags FROM contacts WHERE type IN (?,'both') AND is_active=1 "
                "AND TRIM(COALESCE(tags,''))<>''", (ct,)).fetchall():
            for x in str(r['tags'] or '').split(','):
                k = x.strip().replace(' ', '')
                if k:
                    used[k] = used.get(k, 0) + 1
        loose = [{'id': 0, 'name': k, 'color': '', 'count': v, 'loose': True}
                 for k, v in sorted(used.items(), key=lambda x: -x[1]) if k not in known]
    return {'items': defs, 'loose': loose,
            'total': sum(t['count'] for t in defs) + sum(x['count'] for x in loose)}


@router.post("/contacts/batch-update")
async def contacts_batch_update(request: Request):
    """批量改片区 / 业务员 / 线路 / 等级 / 启停（v977）。

    body: {"ids": [1,2,3], "patch": {"region": "樊城"}}
    逐条走 `contact_update` ⇒ **每个客户各写一行修改记录**（不是一条批量 UPDATE）。
    v978：`patch` 里带 `parent_id` 时**不走** `contact_update`，改走
      `contact_set_parent`（要校验成环）。见 `contacts.contact_batch_update`。
    """
    u = _auth(request)
    d = await _json_body(request)
    ids = d.get("ids")
    patch = d.get("patch")
    if not isinstance(ids, list):
        raise HTTPException(400, "ids 必须是数组")
    if not isinstance(patch, dict) or not patch:
        raise HTTPException(400, "patch 不能为空")
    uname = u.get('display_name') or u.get('username', '')
    r = _contact_batch_update(ids, patch, _user=uname)
    if not r.get("success") and not r.get("updated"):
        # 🔴 把**第一条失败原因**带上：`contact_batch_update` 的失败是逐条的
        #   （「客户不存在」/「不能挂到自己的下级门店下面」…），只回一句
        #   「批量修改失败」等于让老板对着屏幕猜。前端 toast 读的就是这个 message。
        first = ''
        for f in (r.get("failed") or []):
            first = str(f.get("error") or '').strip()
            if first:
                break
        raise HTTPException(400, first or r.get("message") or "批量修改失败")
    return r


@router.get("/contacts/{cid}/children")
def contact_children_endpoint(cid: int, request: Request):
    """某客户的下级门店（v978）。

    ⚠️ 与 `server.py` 里同路径的旧端点**并存**。本文件的路由经 `include_router`
       先注册，FastAPI 按注册顺序匹配 ⇒ **这一个先生效**，旧的那个不再被命中。
       刻意不删旧的：server.py 是并行会话的在途文件，删一行可能撞车。
    """
    _auth(request)
    return {"items": _contact_children(cid)}


@router.put("/contacts/{cid}/parent")
async def contact_set_parent_endpoint(cid: int, request: Request):
    """设置「所属连锁 / 上级客户」（v978）。body: {"parent_id": 2995}，0 = 解除。

    校验全在 `contacts.contact_set_parent` 里（防成环 / 防挂到非客户 / 留痕）。
    这里只负责把 dict 结果翻成 HTTP：校验不过 = 400 + 一句人话。
    """
    u = _auth(request)
    d = await _json_body(request)
    if "parent_id" not in d:
        raise HTTPException(400, "缺少 parent_id（解除传 0）")
    uname = u.get('display_name') or u.get('username', '')
    r = _contact_set_parent(cid, d.get("parent_id") or 0, _user=uname)
    if not r.get("success"):
        # 用 JSONResponse 而不是 HTTPException：后者会把 detail 摊平成字符串，
        #   前端就读不到 `success` 字段（v976 已为这个形态付过代价）。
        # 🔴 必须写 `status_code=..., content=...` 具名参数：
        #   `JSONResponse(400, {...})` 的第一个位置参数是 **content**，
        #   把 400 当 content、把 dict 当 status_code ⇒ 直接抛异常 → 500。
        #   （v976 的删除 409 用的是具名写法，这里是照抄时抄成了位置）
        return JSONResponse(status_code=400, content={
            'success': False, 'message': r.get("message") or "设置失败"})
    return r


@router.post("/contacts")
async def create_contact(request: Request):
    u = _auth(request)
    d = await _json_body(request); _v(Val2, d)
    # v280：`name` 是 contact_create() 的**必填位置参数**，而请求体是原样 `**d` 展开的
    # ⇒ 少传 / 传空会抛 `TypeError: contact_create() missing 1 required positional argument: 'name'`
    # ⇒ 500 + 一大段堆栈（2026-09-25 22:07:50 实测命中一次）。这是入参问题 ⇒ 400。
    if not str(d.get("name") or "").strip():
        raise HTTPException(400, "客户/供应商名称（name）不能为空")
    # v316：类型收口（理由见 `db/queries/contacts.py::CTYPE_ALIASES`）。
    #   `default=None` = 无法识别的值**不许兜底**，一律 400；不猜一个值写进库。
    _ct = normalize_ctype(d.get("type"), default=None)
    if _ct is None:
        raise HTTPException(400, "类型（type）只能是「客户 / 供应商 / 客户+供应商」")
    # v387（2026-10-06）🔴 **P0：本端点此前根本建不出「供应商」。**
    #   旧实现：`return {"success": True, "id": db.contact_create(_user=uname, **d)}`
    #   —— 请求体是**原样 `**d` 展开**的，`d` 里的键叫 `type`；而 `contact_create` 的形参叫
    #      `contact_type`（`def contact_create(name, contact_type='customer', _user=None, **kw)`）。
    #      ⇒ `type` 落进 `**kw`，而 `'type'` **不在** `contact_create` 的 allowed 白名单里 ⇒ 被丢掉；
    #        函数体内 `fields['type'] = normalize_ctype(contact_type)` 用的是**默认值 'customer'**。
    #   ⇒ 后果：`POST /api/contacts {"name":"XX","type":"supplier"}` 返回 `success:true`、
    #      拿到一个 id，**库里写的却是 `customer`**（HTTP 200、零报错、界面看不出）。
    #      这不是理论推演 —— 全仓只有本行这么调：另外 3 个调用方
    #      （`hermes_core.py` / `routers/datasources.py` / `routers/import_router.py`）
    #      都老老实实传 `contact_type=`，所以生产 tenant_1 的 38 个供应商全部来自
    #      `import_zhoupu.py` 的直插与 `import_router.py` 的按位传参，**没有一个来自本端点**。
    #   修法 = 在**唯一**持有"用户给的类型"的地方做映射：`type` 从请求体摘掉、显式传 `contact_type`。
    #      刻意**不**在 `contact_create` 里再兜一层 `kw.pop('type')` —— 那就是"同一规则两处实现"，
    #      本项目为这个病付过多次代价（见 `db/queries/contacts.py::CTYPE_ALIASES` 那段注释）。
    #   兼容性：客户档案前端传的是 `type:'customer'`，修前修后都落 `customer` ⇒ 零行为变化；
    #      唯一变化 = 「传 supplier 真的能落 supplier」。
    d.pop("type", None)
    uname = u.get('display_name') or u.get('username', '')
    return {"success": True, "id": db.contact_create(_user=uname, contact_type=_ct, **d)}


@router.get("/contacts/options")
def contact_options(request: Request, type: str = "customer"):
    """客户表单的「已有值补全」清单（v316）：区域 / 业态 / 业务员 / 结算方式。

    🔴 **注册位置是功能的一部分**：本路由必须排在 `GET /contacts/{cid}` **之前**。
       FastAPI 按注册顺序匹配路径 —— 排在后面的话 `/api/contacts/options` 会先被
       `/contacts/{cid}` 捕获，`cid: int` 解析 "options" 失败 ⇒ 422（而不是 404），
       前端拿到的是一个看起来"参数错"的报错，排查方向会被带偏。
       同类的历史坑：任何 `/xxx/{id}` 与 `/xxx/literal` 同段共存时都要这么排。
    """
    _auth(request)
    return {"options": _contact_options(type)}


@router.get("/contacts/license-expiring")
def contacts_license_expiring(request: Request, days: int = 30, type: str = ""):
    """v856（2026-11-12）T15 证照到期预警：已过期 / N 天内到期清单。

    🔴 注册位置必须在 `GET /contacts/{cid}` **之前**（同 contact_options 的注释）：
       FastAPI 按注册顺序匹配，排在后面会被 `/contacts/{cid}` 先捕获 →
       cid:int 解析 "license-expiring" 失败 → 422（看起来像"参数错"的假报错）。
    `days` 默认 30；`type` 留空 = 客户+供应商都查。
    """
    _auth(request)
    return {"items": db.license_expiring(days=days, contact_type=type)}


@router.put("/contacts/{cid}")
async def update_contact(cid: int, request: Request):
    """改客户档案。

    v980（阶段四）**敏感字段审批闸**：`credit_limit`（信用额度）/ `credit_days`（账期）/
    `settlement_method`（结算方式）三列，非 boss/admin 改了**不直接生效**，而是落一条
    待审请求，由老板在「客户档案 › 待审批」里通过/驳回。

    🔴 为什么拦在**路由层**而不是 `contact_update` 里：判定要看 `user['role']`，
       而 `contact_update` 只拿到人名文本（`_user`）。把 role 传进去要在 40 处调用点
       都改一遍，且导入管线/批量更新也会被误拦（那些走的不是这个端点）。
    🔴 边界（已知且刻意）：**新建客户（`contact_create`）不拦**。新建时客户还没建出来，
       拦下来要做"先批额度再建客户"的反向流程，比风险更麻烦。销售仍可在新建时设额度 ——
       这条写进文档，别假装它不存在。
    """
    u = _auth(request)
    d = await _json_body(request); _v(Val2, d)
    who = (u.get('display_name') or u.get('username', ''))
    if u.get('role') not in ('admin', 'boss'):
        d, pending = split_sensitive(cid, d, u)
        if d:
            db.contact_update(cid, _user=who, **d)
        if pending:
            labels = '、'.join(x['label'] for x in pending)
            return {
                "success": True, "pending": pending,
                "message": f"其余内容已保存。{labels} 的变更已提交老板审批，**当前值保持不变**。",
            }
        return {"success": True}
    db.contact_update(cid, _user=who, **d)
    return {"success": True}


@router.get("/contacts/{cid}/changes")
def contact_changes(cid: int, request: Request):
    _auth(request)
    return db.get_entity_changes('contact', cid)


@router.get("/contacts/{cid}/summary")
def contact_summary(cid: int):
    # v976：`return x or HTTPException(404)` 是**假 404** —— 查不到时返回的是
    #   **异常对象的序列化结果**（body `{"status_code":404,...}`）而 HTTP 状态仍是 200
    #   ⇒ 前端拿 `res.ok` 判"存在"，任何"删了没有 / 还在不在"的校验都会被骗过去。
    #   必须 `raise`。本处与下面 `get_contact` 同一形态，一并修。
    r = db.get_customer_summary(cid)
    if not r:
        raise HTTPException(404)
    return r


@router.get("/contacts/{cid}")
def get_contact(cid: int, request: Request):
    _auth(request)
    c = db.contact_get(cid)
    if not c:
        raise HTTPException(404)
    return c


@router.get("/contacts/{cid}/full")
def contact_full(cid: int, request: Request):
    """Customer 360: comprehensive single-call view."""
    _auth(request)
    r = db.get_customer_360(cid)
    if not r:
        raise HTTPException(404)
    return r


# ---- 客户删除 / 停用（v976，2026-11-18） -------------------------------------
# 路径选择说明：放在 `/contacts/{cid}` 一族里，module 映射 = `data`、动作按方法推导
#   （GET ⇒ read、DELETE ⇒ delete），与前端 `canDo('data','delete')` 同一套判据。
#
# 🔴 为什么不复用既有的 `GET /api/contacts/{cid}/can-delete`
#   （`erp_db.check_can_delete_contact`）：那个只查 3 张表（sale_orders /
#   purchase_orders / cash_flow）。生产实测有 `customer_prices` 8024 行、
#   `expense_orders` 1529 行、`receivables` 182 行同样指向客户 ——
#   只按那 3 张表判，**会把"有 15 张费用单的客户"判成可删**，
#   删完这些单据就变成孤儿（金额对不上、查不出是谁的）。
#   新体检走「白名单取反」（除附属数据外一律阻断），见 `contact_delete_plan`。
@router.get("/contacts/{cid}/delete-check")
def contact_delete_check(cid: int, request: Request):
    """删前体检：能不能删、被什么挡住、会连带清掉什么。"""
    _auth(request)
    plan = _contact_delete_plan(cid)
    if not plan.get('ok'):
        raise HTTPException(404, plan.get('reason') or '客户不存在')
    return plan


@router.delete("/contacts/{cid}")
def delete_contact(cid: int, request: Request):
    """真删一个**零业务引用**的客户。

    有单据时返回 **409**（不是 400/500）并带 `blockers`：
    前端据此显示「该客户还有 3 张销售单、1 条应收，不能删除，建议改用停用」。
    """
    u = _auth(request)
    r = _contact_delete(cid, _user=(u.get('display_name') or u.get('username', '')))
    if not r.get('ok'):
        if r.get('reason') == '客户不存在':
            raise HTTPException(404, '客户不存在')
        # 🔴 必须返回 JSONResponse、**不能** `raise HTTPException(409, detail={...})`：
        #   HTTPException 的 handler 会把 `detail` 用 `str()` 摊平
        #   ⇒ 前端拿到的是 `"{'message': ..., 'blockers': [...]}"` 这个**字符串**，
        #   而不是能读 `blockers` 的结构（实测已踩一次）。
        #   带 `success` 键可让错误包装中间件原样放行（它只重写没有 success 的体）。
        return JSONResponse(status_code=409, content={
            'ok': False, 'success': False,
            'message': r.get('reason') or '不能删除',
            'detail': r.get('reason') or '不能删除',
            'blockers': r.get('blockers') or [],
            'code': 409, 'error_code': 'CONTACT_HAS_DOCS',
        })
    db.audit_log(u.get('display_name') or u.get('username', ''),
                 '删除客户「%s」' % (r.get('name') or cid), 'contacts')
    return r


# ---- Inventory ----
@router.get("/inventory")
def query_inventory(request: Request, keyword: str = "", brand: str = "", low_stock: bool = False, limit: int = 20, offset: int = 0):
    _auth(request)
    items = db.inventory_query(keyword, brand, 1, low_stock)
    total = len(items)
    return {"items": items[offset : offset + limit], "total": total}


# ---- Pinyin Search ----
# NOTE: the canonical global search endpoint is GET /api/search, served by
# routers/search.py (tenant-scoped, returns products/contacts/sale_orders/
# purchase_orders/invoices). A legacy duplicate of /api/search previously lived
# here and shadowed the dedicated router; it has been removed to avoid the
# route collision. /api/search/pinyin is retained for any pinyin-aware client.
@router.get("/search/pinyin")
def search_pinyin(request: Request, q: str = ""):
    _auth(request)
    return db.fts_search(q.strip(), limit=10)
