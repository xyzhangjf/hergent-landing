"""Product CRUD queries."""
import logging
from db.connection import get_db
from db.queries.sales import log_product_changes


# ============================ 报单单位（v233） ============================
# 物理列 `products.order_unit`：该商品**报单时使用的单位名**（人工指定；空 = 未指定 ⇒ 回退 unit）。
#
# 🔴 为什么必须把这一列单独拎出来（v217「模板填条、系统显示件」的**根因**）：
#    `products.unit` 的语义在真实数据里是**混的**。生产 tenant_1 实测（启用商品 285 个）：
#      · 224 个是真小单位名（瓶 91 / 杯 49 / 袋 34 / 组 26 / 盒 13 / 罐 6 / 桶 3 …）
#      · **61 个 `unit='件'`，且这 61 个的 `large_unit=''`、`large_ratio=0`**
#        —— 即舟谱档案里压根没录过它们的小单位，导入时落了默认值。而「件」在舟谱语义里是
#        **大单位**（整箱）。⇒ 同一列上并排着两种语义，`unit==large_unit` 的条数是 0
#        （不是「值撞车」，是「这批商品的档案信息从来没录全」）。
#    再叠加「主表读档案 / 舟谱模板读明细」两处不同源 ⇒ 同一商品在系统里显示「件」、
#    在舟谱模板里写「条」，**两者数量含义差 8 倍**（id=1539 `160红枣5连杯`，spec=8）。
#
# ⇒ 拆成两列、各管一件事（**不是**把 `unit` 改掉 —— 它有既有消费方，见下）：
#    · `products.unit`       = **档案单位**（舟谱「小单位」语义）—— 消费方：价格档位对齐
#                              （`prices.py::_tier_of_unit`）、档案完整性、舟谱档案导出。
#    · `products.order_unit` = **报单单位**（本列）—— 消费方：主表「单位」列、舟谱模板
#                              「*单位」列、箱数换算基准。**空 ⇒ 回退 `unit`（存量零变化）**。
#
# 取值优先级（**唯一实现 = 本组函数**）：
#    ① `products.order_unit`（人工在「商品档案」页指定 —— 一等公民）
#    ② `products.unit`（现状；未指定时逐字回到今天的行为）
#    （③ `forecast_barcode_units` 的存量人工层按条码生效 —— v233 已**回填**进本列，
#       该表降级为只读兼容，**不要**在运行时再叠一层，否则又是「同一语义两份来源」。）
#
# 🔴 别在别处再写一遍这个 COALESCE —— 第二份必然漂移（本项目已踩过多次）。
#    主表（按明细行联商品、商品可能不在档）请用 `order_unit_master_sql()`。
ORDER_UNIT_COALESCE = ("COALESCE(NULLIF(TRIM(COALESCE({a}.order_unit,'')),''), "
                       "NULLIF(TRIM(COALESCE({a}.unit,'')),''))")


def order_unit_sql(alias="products"):
    """报单单位的**整行版** SQL 片段：`{alias}.order_unit` 优先、空则回退 `{alias}.unit`。

    返回的片段可能为 NULL（两列都空）⇒ 调用方自行决定末位兜底。
    """
    return ORDER_UNIT_COALESCE.format(a=alias)


def order_unit_master_sql(item_alias="i"):
    """报单单位的**主表版** SQL 片段（商品档案优先 → **商品不在档时回退明细单位**）。

    为什么末位要回退 `{i}.unit`：`forecast_submission_items.product_id=0`（主档无此商品）
    是正常状态（v218 §10.6 实测存在），此时两个子查询都是 NULL —— 若不兜底，
    这一行的「单位」列会变成空白，而它此前一直显示明细单位。**存量零变化**是硬要求。
    """
    i = item_alias
    sub = ("(SELECT " + order_unit_sql("products")
           + " FROM products WHERE products.id=" + i + ".product_id)")
    return "COALESCE(NULLIF(" + sub + ",''), " + i + ".unit)"


# 单位名长度上界：只为挡住「把售价/数量填进这一格」这类误操作
# （实际单位名最长 1 字：件/箱/瓶/组/包/提/板/条/杯/袋/罐/桶）。
_ORDER_UNIT_MAX = 8


def normalize_order_unit(v):
    """`报单单位` → 归一化后的单位名。**无法识别返回 None**（调用方应视为「不修改」）。

    🔴 `''`（空串）是**合法值**、与 `None` 语义相反，别把两者混成一件事：
        · `None` = 这条请求**没带**这个字段（或值非法）⇒ 不动
        · `''`   = **清掉**人工指定 ⇒ 恢复「回退档案 `unit`」
       混了就没法取消人工指定（用户清空后仍显示旧值，且不报错）。
    """
    if v is None:
        return None
    try:
        s = str(v).strip()
    except Exception:
        return None
    if len(s) > _ORDER_UNIT_MAX:
        logging.getLogger("hergent").warning("[order_unit] 值过长已忽略（len=%d）：%r", len(s), s[:20])
        return None
    return s


# ============================ 到货周期（v184b） ============================
# 物理列 `products.arrival_lead_days`：该单品**下单后第几天到货**的提前天数（整数，0 = 未设置）。
#
# 🔴 与另外两个「天数」不是同一个量，改这里之前先分清：
#    · `products.lead_time_days`                     = 补货算法的提前期（默认 7），进安全库存/补货点公式
#    · `rebate_target_rules.order_cadence_days`      = 品牌级「每隔几天到货一次」的**频率**
#    · `products.arrival_lead_days`（本组）           = 面向报单用户「+几天到货」的提前天数
#
# 本常量必须与前端 `hergent-cn-v2/src/utils/arrival.js::ARRIVAL_MAX`、
# 路由层 `routers/data.py::update_product` 的校验**同值**。上界 365 只为挡住
# 「把售价/数量填到这一格」这类误操作（低温奶实际 1~7 天）。
_ATD_MAX = 365


def normalize_arrival_days(v):
    """`到货周期` → 整数天数；0 = 未设置。**无法识别返回 None**（调用方应视为「不修改」）。

    ⚠️ 只认数字（`3` / `'3'`；Python 的 int() 连全角 `'３'` 也收）。文本写法（`'+3天'` /
       `'+3到货'`）由**预报导入**那一侧解析（`import_router._re_rhythm`），因为那是自由文本列、
       必须连带识别「加号+天」以区分同表的「+1 加单」等语义 —— 两条规则不同**是有意的**，
       结果都落同一列、展示都走前端同一个 `arrivalCycleText`。
       本函数落在查询层而不是路由层，是为了让**所有**写路径（PUT / 批量 upsert / 新增）
       都拿到同一个防线：`arrival_lead_days` 是 INTEGER 列，若把 `'+3天'` 直接写进去，
       SQLite 的类型亲和不做转换 ⇒ 列里存成 TEXT，按数字比对的地方全部静默失配。
    """
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        n = int(v)
    else:
        s = str(v).strip()
        if not s.isdigit():
            return None
        n = int(s)
    return n if 0 <= n <= _ATD_MAX else None


def product_create(name, _user=None, **kw):
    # v234 (2026-09-21)：商品档案 P0/P1 新增字段（业务范围开关 / 排序号 / 移动端可见位掩码 / 默认单位）。
    # 统一归一成 int：空串/非法 → 0，can_* 限 0/1。避免写进 '' 或让 change-log 误报 0↔''。
    for _k in ('can_sale','can_return','can_purchase','order_seq','mobile_order_units'):
        if _k in kw:
            _v = kw[_k]
            if isinstance(_v, bool):
                _n = 1 if _v else 0
            else:
                try:
                    _n = int(float(_v))
                except Exception:
                    _n = 0
            if _k in ('can_sale','can_return','can_purchase'):
                _n = 1 if _n else 0
            kw[_k] = _n
    allowed = ['spec','unit','barcode','brand','category','purchase_price','sale_price','wholesale_price',
               'factory_price',
               'safety_stock','expiry_days','status','min_order_qty','weight_kg','volume_m3','description',
               'image_url','image_url2','image_url3','large_unit','unit_ratio','category_l2','category_l3','tax_code_id',
               # v277：同 product_update ——「新增商品」时填的换算比此前也无处可去（见那里的长注释）。
               'large_ratio',
               'intro_date','discontinue_date','seasonal_start','seasonal_end',
               'income_account','expense_account','alias','unit_type',
               'medium_unit','medium_barcode','medium_ratio','large_barcode',
               'min_sale_price','max_sale_price','storage_condition','product_type','tags','product_code',
               'dist_price','length_cm','width_cm','height_cm','source','source_id',
               # v184b：到货周期（本组，见文件头 normalize_arrival_days）。收进白名单是为了让
               #   「商品档案 → 新增」这条路也能带值建档；值本身另经归一化，写不进脏数据。
               'arrival_lead_days',
               # v233：报单单位（见文件头「报单单位」整段）。不放进白名单 = 前端填了也静默回旧值。
               'order_unit',
               # v234：业务范围/默认单位/移动端可见/排序号（商品档案 P0/P1）。不登记 = 前端填了也静默回旧值。
               #   can_*/order_seq/mobile_order_units 是 int（位掩码），default_* 是 TEXT（单位名，空=跟随档案单位）。
               'can_sale','can_return','can_purchase','order_seq',
               'default_purchase_unit','default_sale_unit','default_gift_unit','mobile_order_units',
               # 🔴 W0→W1 候补补丁（v855 / 2026-11-12）：下列 4 列在 tenant_1.db 的
               #   products 表里早已存在（81 列），但 product_create / product_update
               #   两处 allowed 白名单都不收 ⇒ 前端加了输入框会「填了保存、静默回旧值」
               #   （v277 large_ratio 同款坑，注释原文就写着这句）。
               #   尤其 tax_rate 是 §4-C3 含税口径的硬前置：不放行，含税价反算出的
               #   税额恒为 0 ⇒「字段加了、价税分离假上线」。
               #   ⚠️ 本补丁只放行写入：不回填历史、不设税率默认值、不重算历史成本；
               #      税率默认值与不开票客户税处理须先按 §4.4 由老板拍板。
               'tax_rate','lead_time_days','review_period_days','reorder_point']
    fields = {'name':name}
    for k in allowed:
        if k in kw:
            v = kw[k]
            if k == 'brand':
                from erp_db import normalize_brand
                v = normalize_brand(v)
            elif k == 'arrival_lead_days':
                v = normalize_arrival_days(v)
                if v is None:
                    continue   # 认不出 → 当作没给（宁可不写，不写脏）
            elif k == 'order_unit':
                v = normalize_order_unit(v)
                if v is None:
                    continue   # 没带该字段 / 值非法 → 不动。空串是**合法值**（= 清掉人工指定）
            elif k == 'large_ratio':
                # v277：同 product_update（见那里的长注释）。
                try:
                    v = max(0.0, float(v if v not in (None, '') else 0))
                except (TypeError, ValueError):
                    continue
            fields[k] = v
    with get_db() as db:
        cols = ','.join(fields.keys()); phs = ','.join('?'*len(fields))
        cur = db.execute(f"INSERT INTO products ({cols}) VALUES ({phs})",tuple(fields.values()))
        db.commit()
        pid = cur.lastrowid
    try:
        log_product_changes(pid, _user or '', [('name', '', name)], 'create')
    except Exception:
        pass  # 日志失败不影响主流程
    return pid

def product_update(pid, _user=None, **kw):
    # v234 (2026-09-21)：商品档案 P0/P1 新增字段。统一归一成 int（空串/非法 → 0，can_* 限 0/1）。
    # 原地改 kw：既让下面的 SET 写干净值，也让 change-log 比较时不会把 0 与 '' 误判成一次变更。
    for _k in ('can_sale','can_return','can_purchase','order_seq','mobile_order_units'):
        if _k in kw:
            _v = kw[_k]
            if isinstance(_v, bool):
                _n = 1 if _v else 0
            else:
                try:
                    _n = int(float(_v))
                except Exception:
                    _n = 0
            if _k in ('can_sale','can_return','can_purchase'):
                _n = 1 if _n else 0
            kw[_k] = _n
    allowed = ['name','spec','unit','barcode','brand','category','purchase_price','sale_price',
               'factory_price',
               'wholesale_price','safety_stock','expiry_days','is_active','status','min_order_qty',
               'weight_kg','volume_m3','description','image_url','image_url2','image_url3','large_unit','unit_ratio',
               # 🔴 v277 补漏：`large_ratio` 此前**不在白名单里** ⇒「商品档案」页那个
               #   「换算比：1 大单位 = ? 个小单位」输入框填了也**静默不写**（前端把 diff 后的
               #   `large_ratio` 放进 PUT body，这里不认 ⇒ 直接丢，既不报错也不回滚输入框）。
               #   这正是生产 98 个商品长期 `large_ratio=0` 的一半原因（另一半是舟谱档案没带出）。
               #   同组的 `large_unit` / `medium_unit` / `medium_ratio` 三个都在白名单里，
               #   唯独漏了它 —— 典型「漏一个」，不是设计取舍。
               'large_ratio',
               'category_l2','category_l3','tax_code_id','intro_date','discontinue_date',
               'seasonal_start','seasonal_end','income_account','expense_account',
               'alias','unit_type','medium_unit','medium_barcode','medium_ratio','large_barcode',
               'min_sale_price','max_sale_price','storage_condition','product_type','tags','product_code',
               'dist_price','length_cm','width_cm','height_cm',
               # v184b：到货周期（见文件头 normalize_arrival_days）。「商品档案」页该列的行内编辑
               #   与新增表单都走本函数；不在这里放行 = 前端改完静默回旧值（不报错）。
               'arrival_lead_days',
               # v233：报单单位（见文件头「报单单位」整段）。
               'order_unit',
               # v234：业务范围/默认单位/移动端可见/排序号（商品档案 P0/P1）。不登记 = 前端填了也静默回旧值。
               'can_sale','can_return','can_purchase','order_seq',
               'default_purchase_unit','default_sale_unit','default_gift_unit','mobile_order_units',
               # 🔴 W0→W1 候补补丁（v855 / 2026-11-12）：下列 4 列在 tenant_1.db 的
               #   products 表里早已存在（81 列），但 product_create / product_update
               #   两处 allowed 白名单都不收 ⇒ 前端加了输入框会「填了保存、静默回旧值」
               #   （v277 large_ratio 同款坑，注释原文就写着这句）。
               #   尤其 tax_rate 是 §4-C3 含税口径的硬前置：不放行，含税价反算出的
               #   税额恒为 0 ⇒「字段加了、价税分离假上线」。
               #   ⚠️ 本补丁只放行写入：不回填历史、不设税率默认值、不重算历史成本；
               #      税率默认值与不开票客户税处理须先按 §4.4 由老板拍板。
               'tax_rate','lead_time_days','review_period_days','reorder_point']
    sets = []
    vals = []
    for k in allowed:
        if k in kw:
            v = kw[k]
            if k == 'brand':
                from erp_db import normalize_brand
                v = normalize_brand(v)
            elif k == 'arrival_lead_days':
                v = normalize_arrival_days(v)
                if v is None:
                    continue   # 认不出 → 当作没给（宁可不写，不写脏）
            elif k == 'order_unit':
                v = normalize_order_unit(v)
                if v is None:
                    continue   # 没带该字段 / 值非法 → 不动。空串是**合法值**（= 清掉人工指定）
            elif k == 'large_ratio':
                # v277：换算比归一成非负实数（REAL 列）。非法值**当作没给**，不写脏 ——
                # 与 arrival_lead_days / order_unit 同一取舍。空串按 0 处理（= 清掉换算）。
                try:
                    v = max(0.0, float(v if v not in (None, '') else 0))
                except (TypeError, ValueError):
                    continue
            sets.append(f"{k}=?")
            vals.append(v)
    if not sets: return
    old_row = None
    with get_db() as db:
        old_row = db.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
        db.execute(f"UPDATE products SET {','.join(sets)},updated_at=datetime('now','localtime') WHERE id=?",[*vals,pid])
        db.commit()
    # 字段级修改日志: 对比旧值, 记录每个真实变化的字段
    try:
        if old_row is not None:
            changes = []
            for k in allowed:
                if k in kw:
                    ov, nv = old_row[k], kw[k]
                    if k == 'brand':
                        from erp_db import normalize_brand
                        nv = normalize_brand(kw[k])
                    if isinstance(nv, bool):
                        nv = 1 if nv else 0  # 归一化 bool → 0/1, 避免 '1'→'False' 等脏值
                    ov_empty = ov in (None, '')
                    nv_empty = nv in (None, '')
                    if ov_empty and nv_empty:
                        continue  # 空→空 无意义变化
                    if ov != nv:
                        changes.append((k, ov, nv))
            if changes:
                log_product_changes(pid, _user or '', changes, 'update')
    except Exception:
        pass  # 日志失败不影响主流程

def batch_set_factory_prices(items, _user=None):
    """批量补进价（存量商品）—— **只改 factory_price 一个字段**。

    为什么需要这个入口：`factory_price` 是 2026-09-13 新补的列（`v132`），存量 SKU
    全为 0；而**进价闸门开启**后（见 `factory_price_gate_enabled`），报单导入对
    「行内与档案都没录进价」的行是**拒收**的。没有批量入口，「进价必填」上线当天
    老商品会**全部导不进来**（400+ SKU 逐个手填不现实）。

    items: [{'id': int, 'factory_price': float}] 或 [{'barcode': str, 'factory_price': float}]
    返回 {'updated': int, 'skipped': [{'id','factory_price','reason'}], 'changes': [(pid, old, new)]}

    三条设计约束：
    - **只写 factory_price**，不碰任何其它列 —— 这是补价，不是改档案，多余字段一律忽略。
    - **非法值逐条跳过并回报原因**（非数字 / <=0 / 商品不存在 / 条码未匹配），绝不静默丢行 ——
      用户必须能一眼看出「哪几条没进去、为什么」，否则会以为都补好了。
    - **留痕在提交后做**：`log_product_changes` 会另开一条连接（同一线程的嵌套 get_db
      拿的是 throwaway 连接，看不到未提交数据，且在事务中写会争锁）→ 必须先 commit 再记。
      批量补价必须留旧值，否则用户改错价位无从追溯。

    ⭐ **两种定位方式**（"页内逐行填"给 id，"导出回填"给条码）：
    导出待补清单是 xlsx，用户填完再导回来时手上只有**条码**（导出列刻意不含内部 id）。
    故本函数接受 `barcode` 作为等价键，与报单导入的「条码=去重口径」保持同一把钥匙；
    id 优先、其次条码，两者都没有则跳过。
    """
    norm, skipped = [], []
    for it in (items or []):
        try:
            pid = int(it.get("id") or 0)
        except Exception:
            pid = 0
        raw = it.get("factory_price")
        try:
            fp = float(str(raw).replace(",", "").strip())
        except Exception:
            fp = -1.0
        bc = str(it.get("barcode") or "").strip()
        if pid <= 0 and bc:
            # 导出回填路径：以条码为准（复用唯一索引口径的精确查，不做 LIKE 兜底）
            _row = product_get_by_barcode(bc)
            pid = int(_row["id"]) if _row else 0
            if pid <= 0:
                skipped.append({"id": 0, "barcode": bc, "factory_price": raw,
                                "reason": "条码未匹配到商品"})
                continue
        if pid <= 0:
            skipped.append({"id": 0, "barcode": bc, "factory_price": raw, "reason": "商品ID无效"})
        elif fp <= 0:
            skipped.append({"id": pid, "barcode": bc, "factory_price": raw, "reason": "进价需大于 0"})
        else:
            norm.append((pid, round(fp, 4)))
    if not norm:
        return {"updated": 0, "skipped": skipped, "changes": []}

    updated = 0
    changes = []
    with get_db() as db:
        for pid, fp in norm:
            old = db.execute("SELECT factory_price FROM products WHERE id=?", (pid,)).fetchone()
            if old is None:
                skipped.append({"id": pid, "factory_price": fp, "reason": "商品不存在"})
                continue
            ov = old["factory_price"]
            cur = db.execute(
                "UPDATE products SET factory_price=?,updated_at=datetime('now','localtime') WHERE id=?",
                (fp, pid))
            if cur.rowcount:
                updated += 1
                if (ov or 0) != fp:
                    changes.append((pid, ov, fp))
        db.commit()

    if changes:
        try:
            for pid, ov, nv in changes:
                log_product_changes(pid, _user or '', [('factory_price', ov, nv)], 'batch')
        except Exception as e:
            logging.getLogger("hergent").debug(f"batch_set_factory_prices log failed: {e}")
    return {"updated": updated, "skipped": skipped, "changes": changes}


# === 进价闸门（v158）：报单/导入「进价条件必填」判据 —— **唯一定义处** ===
# 背景：模版填写说明与商品档案页长期写着「没录进价的商品导入时会被拒收」，但代码里
# **从未实现**（forecast_cross 分支 skipped 从不自增、无任何校验）→ 行被照收、静默记成 0 价。
# 2026-09-13 生产只读预检：真实租户在售 269 个商品 **100% 缺进价**、已录进价数 = 0，
# 近一月报单涉及 96 个商品里 95 个缺进价 → 直接开拒收会让报单域当天停摆。
# 故本闸门 **默认关闭**，用户用「导出待补清单 → 填 → 导回」补完进价后再开。
FACTORY_PRICE_GATE_KIND = "factory_price_gate"


# === 进价解析口径（v165）：**唯一实现处**，所有读「进价」的链一律走这里 ===
# 🔴 业务口径（用户 2026-09-14 定调原话「厂价就是进价」；v226 起界面统一叫「进价」）：
#    进价 ≡ 厂家跟经销商结算的价 —— 这是**同一个量**，不是三个量。
# 历史包袱：v132 为「本期需付款」另建了独立列 `products.factory_price`，与既有列
#    `products.purchase_price`（档案列头写「进价」）**同义**。生产实测（tenant_1）：
#    269 个启用商品 `factory_price` 填过 = **0**，而 56 个有进价 → 凡「只读 factory_price」
#    的链全部落进回退分支，且回退目标是 `sale_price`（售价，比进价大）→ 金额偏大。
# ⇒ 本口径：**factory_price 优先（兼容历史上已填的租户）→ 缺则取 purchase_price**。
#    回退目标是**进价**，不是售价；两者皆无才回退售价，且必须显式回报行数（不静默降级）。
def factory_price_sql(alias="p"):
    """进价解析 SQL 片段（唯一实现，供 SQL 侧复用，禁止各写一套）。

    `alias` 传表别名或表名（如 `products` 表用 `'p'`，无别名时传 `'products'`）。
    """
    return (f"COALESCE(NULLIF(COALESCE({alias}.factory_price,0),0),"
            f"COALESCE({alias}.purchase_price,0),0)")


def factory_price_gate_enabled():
    """进价必填闸门是否开启（per-tenant，存租户库 `forecast_config`）。

    fail-safe 原则：表不存在 / 无该键 / JSON 解析失败 / 值非法 —— **一律返回 False（放行）**。
    理由：这是「拦业务」的开关，配置侧任何异常都不该把用户的报单卡住（宁可漏拦，不可误拦）。
    """
    try:
        with get_db() as db:
            row = db.execute(
                "SELECT payload FROM forecast_config WHERE kind=?",
                (FACTORY_PRICE_GATE_KIND,),
            ).fetchone()
        if not row:
            return False
        import json as _json
        data = _json.loads(row[0] or "{}")
        return bool(data.get("enabled")) if isinstance(data, dict) else False
    except Exception as e:
        logging.getLogger("hergent").debug(f"factory_price_gate_enabled fallback(off): {e}")
        return False


def product_factory_price(pid):
    """读某商品档案的进价（**>0 才算「已录」**）。不存在 / 非法一律返回 0.0。

    v165：走 `factory_price_sql` —— **进价**，故 `factory_price` 为空时取
    `purchase_price`。改前只读 `factory_price` ⇒ 真实租户 269/269 全空 ⇒ 闸门/付款额全走错。
    """
    try:
        pid = int(pid or 0)
    except Exception:
        return 0.0
    if pid <= 0:
        return 0.0
    try:
        with get_db() as db:
            row = db.execute(
                f"SELECT {factory_price_sql('products')} FROM products WHERE id=?", (pid,)
            ).fetchone()
        if row is None:
            return 0.0
        v = float(row[0] or 0)
    except Exception:
        return 0.0
    return v if v > 0 else 0.0


def factory_price_verdict(row_factory_price, archive_factory_price):
    """进价判据**核心（纯函数、无 IO）** —— 口径唯一定义在这里。

    规则：**行内进价优先；行内没填则取档案进价**；**>0 才算「已录」**。
    返回 `(effective, source)`，`source ∈ 'row' / 'archive' / 'none'`。

    为什么拆成纯函数：Excel 导入是**逐行**取档案价（可接受每次一查），而小程序报单早已用
    `SELECT ... WHERE id IN (?)` 批量取回全部商品（含 factory_price）—— 若在那边再调
    `resolve_factory_price` 就是 N 次多余查询；若在那边自己写 `<=0` 判断，就是**第二份口径**。
    所以：本函数定义规则，调用方各自负责取数。
    """
    try:
        # 往**宽**解析：去空白与千分位。判据的失败方向是「误拒一行本来有价的报单」（拦业务），
        # 远重于「少拦一行」→ 解析必须容错，宁可认出来也不要判成没价。
        rf = float(str(row_factory_price).replace(",", "").strip())
    except Exception:
        rf = 0.0
    if rf > 0:
        return rf, "row"
    try:
        af = float(str(archive_factory_price).replace(",", "").strip())
    except Exception:
        af = 0.0
    if af > 0:
        return af, "archive"
    return 0.0, "none"


def resolve_factory_price(pid, row_factory_price=0.0):
    """进价判据（带取数） —— 走 `factory_price_verdict`，供**没有**批量取数的调用方用。

    返回 `(effective, source)`；`effective > 0` 才算「已录进价」，闸门开启时不足即拒收该商品行。
    """
    return factory_price_verdict(row_factory_price, product_factory_price(pid))


def missing_factory_products(keyword="", limit=0, brand="", category=""):
    """待补进价清单（**导出模版用**）：启用商品里**连进价都没有**的（v165：两列同义）。

    ⭐ **为什么清单必须带 `id`**（2026-09-13 实测修正）：
      1. **条码可以为空** —— 实测演示租户 11 个待补商品**全部无条码**，只认条码则这些行
         永远补不回去（导回时被跳过）。真实租户也有商品只填了名称。
      2. **条码在本域不唯一** —— 同一商品条码会被两个**下单主体（户头）**共用
         （同一个商品在两个户头下条码相同），这是既有业务事实
         （`barcode_conflicts` 一整套机制就是为它建的）。
         若以条码为唯一钥匙回写，进价会**写到错的商品上**（比补不上更危险）。
    ⇒ 导出带 `id`（表头写「商品编号（请勿修改）」，用户不必理解、只需别动它），
      导回时 **id 优先、条码兜底**（`batch_set_factory_prices` 本就支持两种键）。
    `is_active` 为 NULL 视为在售（与 `/products/fill-search` 口径一致）。
    """
    with get_db() as db:
        sql = ("SELECT id, COALESCE(barcode,'') AS barcode, COALESCE(name,'') AS name, "
               "COALESCE(spec,'') AS spec, COALESCE(unit,'') AS unit, "
               "COALESCE(dist_price,0) AS dist_price, COALESCE(sale_price,0) AS sale_price "
               "FROM products WHERE COALESCE(is_active,1)=1 AND "
               f"{factory_price_sql('products')}<=0")
        params = []
        if keyword:
            sql += " AND (name LIKE ? OR barcode LIKE ?)"
            params.extend([f"%{keyword}%", f"%{keyword}%"])
        if brand:
            sql += " AND brand=?"
            params.append(brand)
        if category:
            sql += " AND category=?"
            params.append(category)
        sql += " ORDER BY id"
        if limit:
            try:
                lim = int(limit)
                if lim > 0:
                    sql += " LIMIT ?"
                    params.append(lim)
            except Exception:
                pass
        return [dict(r) for r in db.execute(sql, params).fetchall()]


def count_missing_factory_products():
    """未录进价的启用商品数（闸门 UI 显示「还有 N 个没补」用）。

    v165：两列同义 ⇒ 只要 `purchase_price` 有值就不算缺（口径同 `factory_price_sql`）。
    """
    try:
        with get_db() as db:
            row = db.execute(
                "SELECT COUNT(*) FROM products "
                "WHERE COALESCE(is_active,1)=1 AND " + factory_price_sql("products") + "<=0"
            ).fetchone()
        return int(row[0] or 0) if row else 0
    except Exception:
        return 0


def product_list(keyword='', brand='', category='', include_inactive=False, limit=200, offset=0):
    with get_db() as db:
        where = ["1=1"] if include_inactive else ["is_active=1"]
        params = []
        if keyword: where.append("(name LIKE ? OR barcode LIKE ? OR spec LIKE ? OR mnemonic LIKE ? OR product_code LIKE ? OR alias LIKE ?)"); k=f"%{keyword}%"; params.extend([k,k,k,k,k,k])
        if brand: where.append("brand=?"); params.append(brand)
        if category: where.append("category=?"); params.append(category)
        params.extend([limit, offset])
        return [dict(r) for r in db.execute(f"SELECT * FROM products WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT ? OFFSET ?",params).fetchall()]

# ============================ 编辑网格专用精简行（v653） ============================
# 🔴 为什么不能直接复用 product_list：products 表生产实测 **79 列**，
#    `SELECT *` + `dict(row)` × 1159 行要 **48.7ms**（2026-10-23 实测），
#    而 /api/products/grid 只输出 21 个字段 ⇒ 其余 58 列的 dict 构造纯属浪费
#    （占该端点后端耗时的约 3/4）。
# ⚠️ 这里刻意用 `SELECT *` + 按需取键，**不写固定列名列表** —— 租户库的真实 schema
#    与建表模板可能漂移（p14h 的教训），固定列名在缺列的库上会直接 500。
# ⚠️ 行集/排序必须与 `product_list("", "", "", limit=100000)` 一字不差，
#    否则编辑网格会少商品或乱序（用户会以为"商品丢了"）。
GRID_COLUMNS = (
    "id", "name", "barcode", "spec", "unit", "order_unit",
    "large_unit", "large_ratio", "medium_unit", "medium_ratio",
    "sale_price", "purchase_price", "factory_price", "safety_stock",
    "expiry_days", "product_code", "dist_price", "category", "brand",
    "arrival_lead_days", "extra_json", "yonghui_code", "order_days",
)


def product_grid_rows():
    """在售商品主档的精简行（仅供 /api/products/grid）。

    与 `product_list("", "", "", limit=100000)` **同一行集、同一排序**
    （is_active=1 + ORDER BY id DESC + LIMIT 100000），只是不做无关列的 dict 构造。
    """
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM products WHERE is_active=1 ORDER BY id DESC LIMIT ?",
            (100000,),
        ).fetchall()
        if not rows:
            return []
        have = set(rows[0].keys())
        keys = [k for k in GRID_COLUMNS if k in have]
        return [{k: r[k] for k in keys} for r in rows]


def product_fuzzy_match(query, limit=5):
    """SKU 别名智能匹配（Logistify 式）：
    按 name / alias / mnemonic / pinyin 匹配，别名（黑话）优先，返回打分排序列表。
    alias 格式：逗号分隔的别名串，如 '纯甄,蒙牛纯甄,纯甄200g'。
    """
    if not query:
        return []
    q = str(query).strip().lower()
    with get_db() as db:
        rows = [dict(r) for r in db.execute(
            "SELECT id,name,spec,unit,barcode,alias,mnemonic,pinyin,pinyin_first,sale_price,purchase_price "
            "FROM products WHERE is_active=1 AND "
            "(name LIKE ? OR alias LIKE ? OR mnemonic LIKE ? OR pinyin LIKE ? OR pinyin_first LIKE ? OR barcode LIKE ?)",
            (f"%{q}%",)*6
        ).fetchall()]
        def score(p):
            s = 0
            name = (p.get("name") or "").lower()
            alias = (p.get("alias") or "").lower()
            mnemonic = (p.get("mnemonic") or "").lower()
            pinyin = (p.get("pinyin") or "").lower()
            pinyin_f = (p.get("pinyin_first") or "").lower()
            barcode = (p.get("barcode") or "").lower()
            if name == q: s += 100
            elif name.startswith(q): s += 80
            elif q in name: s += 60
            if q == alias: s += 95
            elif alias.startswith(q): s += 75
            elif q in alias: s += 55
            if q in mnemonic: s += 50
            if q == pinyin or q == pinyin_f: s += 70
            elif (pinyin_f and q == pinyin_f): s += 65
            if barcode == q: s += 90
            elif q in barcode: s += 40
            return s
        scored = [(score(p), p) for p in rows]
        scored.sort(key=lambda x: -x[0])
        return [p for s, p in scored if s > 0][:limit]

def product_set_alias(pid, alias):
    """设置商品别名（逗号分隔），返回更新后别名。"""
    with get_db() as db:
        db.execute("UPDATE products SET alias=?, updated_at=datetime('now','localtime') WHERE id=?", (alias or '', pid))
        db.commit()
        r = db.execute("SELECT id,name,alias FROM products WHERE id=?", (pid,)).fetchone()
        return dict(r) if r else None

def product_get(pid):
    with get_db() as db:
        r = db.execute("SELECT * FROM products WHERE id=?",(pid,)).fetchone()
        return dict(r) if r else None


def product_get_by_barcode(barcode):
    """按条码**精确**匹配商品（barcode 上有部分唯一索引 `WHERE barcode!=''` → 最多 1 条）。

    为什么不能改用 product_list(keyword=...)：后者对 name/barcode/spec/mnemonic/alias/... 做
    `LIKE %keyword%`，传条码进去会把「名称里恰好含该数字串」的商品一并捞出 —— 报单导入曾
    因此张冠李戴（旧 `_match_product` 在精确未命中时仍 `return rows[0]["id"]`）。
    """
    bc = str(barcode or "").strip()
    if not bc:
        return None
    with get_db() as db:
        r = db.execute(
            "SELECT * FROM products WHERE barcode=? AND barcode!='' LIMIT 1", (bc,)
        ).fetchone()
        return dict(r) if r else None


def product_backfill_from_import(pid, spec="", unit="", brand="",
                                 factory_price=0, dist_price=0, _user=None):
    """把导入行里的档案字段补进指定商品 —— **只补库内为空的字段，绝不覆盖**。

    返回**实际写入**的字段 dict（空 dict = 无可补 / 商品不存在 / 写失败）。

    🔴 这是「导入顺带补档案」的**唯一实现**，两条路都必须走这里：
      ① `product_ensure_from_import`（条码在档 → 复用分支）；
      ② 报单导入执行体（`_match_product` 命中已有档案）。
    2026-09-13 的教训：这两个场景原先各自实现一遍「补空」规则，而路径 ② 干脆没实现
    ——「老商品档案里没进价、这次导入行带了进价」这个**最常见**的补价场景永远补不进去，
    用户看到的却是「复用 N 个」的成功回执（不报错、不提示）。与 `_CROSS_IDENTITY_FIELDS`
    是同一类病：**同一规则的第二份拷贝 = 静默漂移温床**。

    只动 spec/unit/brand/factory_price/dist_price 五个字段；**绝不碰 barcode**
    （条码是去重锚点，自动填会撞 `barcode!=''` 的部分唯一索引）。
    """
    try:
        pid = int(pid or 0)
    except Exception:
        return {}
    if pid <= 0:
        return {}
    with get_db() as db:
        cur = db.execute(
            "SELECT spec,unit,brand,factory_price,dist_price FROM products WHERE id=?", (pid,)
        ).fetchone()
        if cur is None:
            return {}
        patch = {}
        for k, v in (("spec", spec), ("unit", unit), ("brand", brand),
                     ("factory_price", factory_price), ("dist_price", dist_price)):
            if v in (None, "", 0, 0.0):
                continue          # 导入行没带 → 不动
            if cur[k] in (None, "", 0, 0.0):
                patch[k] = v      # 库内为空才补
    if not patch:
        return {}
    try:
        product_update(pid, _user=_user, **patch)
    except Exception as e:
        logging.getLogger("hergent").warning(f"[backfill-import] product {pid} failed: {e}")
        return {}
    return patch


def product_ensure_from_import(barcode, name="", spec="", unit="", brand="",
                               factory_price=0, dist_price=0, _user=None):
    """报单导入期的**幂等建档** —— 以条码为口径去重，让新用户不必先去档案管理录商品。

    返回 `(product_id | None, action, detail)`，action 取值：
      'reused'   条码已存在 → 复用；**仅回填库内为空的字段**（绝不覆盖用户已维护的值）
      'created'  条码不存在 → 用导入行信息新建（`source='forecast_import'` 可溯源）
      'conflict' 条码已存在但名称与库内不一致（典型：同一商品在两个下单主体下共码）→ **不新建不覆盖**，
                 复用库内那条并回报冲突，交「条码冲突」页人工裁决
      'skipped'  无法建档（无条码；或有条码但缺名称）→ product_id 为 None，调用方应报错该行
    """
    bc = str(barcode or "").strip()
    nm = str(name or "").strip()

    if not bc:
        # 无条码 = 无可去重口径 → 只按名称精确复用，**绝不新建**（否则每导入一次就多一个档案）
        if nm:
            with get_db() as db:
                r = db.execute("SELECT id FROM products WHERE name=? LIMIT 1", (nm,)).fetchone()
                if r:
                    return r["id"], "reused", "无条码，按名称复用"
        return None, "skipped", "无条码且名称未匹配到档案"

    existing = product_get_by_barcode(bc)
    if existing:
        pid = existing["id"]
        ex_name = (existing.get("name") or "").strip()
        ex_brand = (existing.get("brand") or "").strip()
        # 共码冲突：同条码不同名称（两边都有品牌且不同 → 判定为两个商品，只报不建）
        if nm and ex_name and nm != ex_name and ex_brand and brand and ex_brand != str(brand).strip():
            return pid, "conflict", (f"条码 {bc} 已是「{ex_name}」({ex_brand})，"
                                     f"与导入行「{nm}」({brand}) 冲突")
        # 回填空值（只补空，不覆盖）—— 走唯一实现，勿在此另写一份
        patch = product_backfill_from_import(
            pid, spec=spec, unit=unit, brand=brand,
            factory_price=factory_price, dist_price=dist_price, _user=_user,
        )
        return pid, "reused", ("回填 " + ",".join(patch) if patch else "")

    if not nm:
        return None, "skipped", f"条码 {bc} 是新商品但缺「商品名称」，无法建档"
    try:
        pid = product_create(nm, _user=_user, barcode=bc, spec=str(spec or ""),
                             unit=str(unit or "") or "件", brand=str(brand or ""),
                             factory_price=float(factory_price or 0),
                             dist_price=float(dist_price or 0),
                             source="forecast_import")
        return pid, "created", f"新建商品「{nm}」"
    except Exception as e:
        # 条码唯一索引冲突（并发/重复建档）→ 回读一次兜住，保证幂等
        again = product_get_by_barcode(bc)
        if again:
            return again["id"], "reused", "并发建档后复用"
        logging.getLogger("hergent").warning(f"[ensure-product] create {bc} failed: {e}")
        return None, "skipped", f"建档失败：{str(e)[:80]}"


# === H4.3: duplicate-barcode conflict detection & alerting ===
def barcode_conflicts_in_records(records):
    """Detect barcode conflicts for an import batch.

    records: list of {"row_idx": int (1-based Excel row), "barcode": str, "name": str}
    Returns a list of conflict dicts with keys: row, barcode, type, name,
    existing_name, existing_id, message.
      - type 'intra_batch_duplicate': same barcode appears 2+ times in the batch.
      - type 'existing_db_conflict': barcode already belongs to a *different* product.
    """
    conflicts = []
    batch = [r for r in records if r.get("barcode")]
    # Intra-batch duplicates (keep first occurrence, flag the rest)
    seen = {}
    for r in batch:
        bc = r["barcode"]
        if bc in seen:
            conflicts.append({
                "row": r["row_idx"], "barcode": bc, "type": "intra_batch_duplicate",
                "name": r.get("name", ""), "existing_name": seen[bc]["name"],
                "existing_id": seen[bc].get("id"),
                "message": f"批次内重复条码 {bc}：本行'{r.get('name','')}' 与第{seen[bc]['row_idx']}行'{seen[bc]['name']}' 条码相同",
            })
        else:
            seen[bc] = {"row_idx": r["row_idx"], "name": r.get("name", ""), "id": r.get("id")}
    # Existing-DB conflicts: barcode already on a different product
    unique_bcs = list(seen.keys())
    if unique_bcs:
        with get_db() as db:
            for bc in unique_bcs:
                rows = db.execute(
                    "SELECT id, name FROM products WHERE barcode=? AND barcode!=''",
                    (bc,),
                ).fetchall()
                if not rows:
                    continue
                incoming = seen[bc]
                for x in rows:
                    if x["name"] != incoming["name"]:
                        conflicts.append({
                            "row": incoming["row_idx"], "barcode": bc,
                            "type": "existing_db_conflict",
                            "name": incoming["name"],
                            "existing_name": x["name"], "existing_id": x["id"],
                            "message": f"条码 {bc} 已存在于商品'{x['name']}'，与待导入'{incoming['name']}'冲突",
                        })
                        break
    return conflicts


def find_duplicate_barcodes():
    """Scan the products table for non-empty barcodes shared by more than one product."""
    with get_db() as db:
        rows = db.execute(
            "SELECT barcode, id, name FROM products WHERE barcode IS NOT NULL AND barcode!='' ORDER BY barcode"
        ).fetchall()
        groups = {}
        for r in rows:
            groups.setdefault(r["barcode"], []).append({"id": r["id"], "name": r["name"]})
        conflicts = []
        for bc, items in groups.items():
            if len(items) > 1:
                conflicts.append({"barcode": bc, "products": items})
        return conflicts


def log_barcode_conflict(conflict):
    """Record a barcode conflict.

    Stores the full conflict detail in a dedicated `barcode_conflicts` table (so it
    can be listed, exported, and marked resolved) and mirrors a lightweight alert
    into `alert_history` (its real metric/threshold schema) for the alerts feed.
    """
    with get_db() as db:
        _ensure_barcode_conflicts_table(db)
        cur = db.execute(
            "INSERT INTO barcode_conflicts "
            "(barcode, conflict_type, imported_name, existing_name, existing_id, row_number, message, resolved, created_at) "
            "VALUES (?,?,?,?,?,?,?,0,datetime('now','localtime'))",
            (conflict.get("barcode", ""), conflict.get("type", ""), conflict.get("name", ""),
             conflict.get("existing_name", ""), conflict.get("existing_id") or 0,
             conflict.get("row", 0), conflict.get("message", "")),
        )
        cid = cur.lastrowid
        try:
            db.execute(
                "INSERT INTO alert_history "
                "(rule_id, metric, current_value, threshold, message, severity, acknowledged, resolved, created_at) "
                "VALUES (0, 'barcode_conflict', 1, 0, ?, 'warning', 0, 0, datetime('now','localtime'))",
                (conflict.get("message", ""),),
            )
        except Exception as e:
            logging.getLogger("hergent").debug(f"optional step failed: {e}")
        db.commit()
        return cid


def _ensure_barcode_conflicts_table(db):
    db.execute(
        "CREATE TABLE IF NOT EXISTS barcode_conflicts ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, barcode TEXT, conflict_type TEXT, "
        "imported_name TEXT DEFAULT '', existing_name TEXT DEFAULT '', existing_id INTEGER DEFAULT 0, "
        "row_number INTEGER DEFAULT 0, message TEXT DEFAULT '', resolved INTEGER DEFAULT 0, "
        "created_at TEXT DEFAULT (datetime('now','localtime')))"
    )


def list_barcode_conflicts(limit=200, only_unresolved=False):
    with get_db() as db:
        _ensure_barcode_conflicts_table(db)
        sql = "SELECT * FROM barcode_conflicts"
        if only_unresolved:
            sql += " WHERE resolved=0"
        sql += " ORDER BY id DESC LIMIT ?"
        return [dict(r) for r in db.execute(sql, (limit,)).fetchall()]


def resolve_barcode_conflict(cid):
    with get_db() as db:
        _ensure_barcode_conflicts_table(db)
        cur = db.execute("UPDATE barcode_conflicts SET resolved=1 WHERE id=?", (cid,))
        db.commit()
        return cur.rowcount


# ============================ 价格矩阵（v234，按单位档位） ============================
# 🔴 本轮（商品档案 P1）只落「存储 / 展示 / 录入」，**不切换**现有预报 / 返利读价链
#   （那些仍走 `db/queries/prices.py` 与 `factory_price`，本表是**平行的另一套**展示用价）。
#   单位档位对应：0=小单位(档案 `unit`) / 1=中单位(`medium_unit`) / 2=大单位(`large_unit`)。
#
# 表 `product_unit_prices` 在各库（主库与租户库）**首次访问即按需自建**（函数内
#   `CREATE TABLE IF NOT EXISTS`），不依赖迁移时序，避免"迁移漏跑 → 接口 500"。
#   这与 `_safe_migrate` 只落主库、靠启动期列对账下发的范式不同：本表是**独立明细表**，
#   列对账只补 `products` 的列、不会建新表，故必须自举建表。
PRODUCT_UNIT_PRICE_FIELDS = [
    'unit_level', 'unit_name', 'wholesale_price', 'retail_price', 'min_price',
    'purchase_price', 'allow_reprice', 'allow_view_cost',
]


def ensure_unit_price_table(conn=None):
    """在主库或指定连接上按需自建 `product_unit_prices`（幂等）。"""
    sql = """CREATE TABLE IF NOT EXISTS product_unit_prices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        unit_level INTEGER NOT NULL DEFAULT 0,
        unit_name TEXT DEFAULT '',
        wholesale_price REAL DEFAULT 0,
        retail_price REAL DEFAULT 0,
        min_price REAL DEFAULT 0,
        purchase_price REAL DEFAULT 0,
        allow_reprice INTEGER DEFAULT 1,
        allow_view_cost INTEGER DEFAULT 1,
        UNIQUE(product_id, unit_level)
    )"""
    if conn is not None:
        conn.execute(sql)
    else:
        with get_db() as db:
            db.execute(sql)
            db.commit()


def get_unit_prices(product_id):
    """返回某商品的全部档位价（按 unit_level 升序）。无记录返回空列表。"""
    ensure_unit_price_table()
    with get_db() as db:
        rows = db.execute(
            "SELECT unit_level, unit_name, wholesale_price, retail_price, min_price, "
            "purchase_price, allow_reprice, allow_view_cost "
            "FROM product_unit_prices WHERE product_id=? ORDER BY unit_level",
            (product_id,)).fetchall()
    return [dict(r) for r in rows]


def set_unit_prices(product_id, rows, _user=None):
    """整体替换某商品的档位价（先删后插，幂等）。rows 为列表，每项含 PRODUCT_UNIT_PRICE_FIELDS 字段。"""
    ensure_unit_price_table()
    norm = []
    for r in (rows or []):
        try:
            lvl = int(r.get('unit_level', 0))
        except Exception:
            lvl = 0
        norm.append((
            product_id, lvl, str(r.get('unit_name', '') or ''),
            float(r.get('wholesale_price') or 0), float(r.get('retail_price') or 0),
            float(r.get('min_price') or 0), float(r.get('purchase_price') or 0),
            1 if r.get('allow_reprice', 1) else 0,
            1 if r.get('allow_view_cost', 1) else 0,
        ))
    with get_db() as db:
        db.execute("DELETE FROM product_unit_prices WHERE product_id=?", (product_id,))
        for n in norm:
            db.execute(
                "INSERT INTO product_unit_prices "
                "(product_id, unit_level, unit_name, wholesale_price, retail_price, min_price, "
                "purchase_price, allow_reprice, allow_view_cost) VALUES (?,?,?,?,?,?,?,?,?)", n)
        db.commit()
    return get_unit_prices(product_id)


# ==================== 三级单位换算（v264，2026-09-24 商品目标管理） ====================
# 🔴 **换算规则本身不在这里** —— 唯一权威 = `server/domain/unit_convert.py::per_case()`
#    （v233 落库，与前端 `Forecast.vue::perCase` 规则逐字相同，配同源校验脚本
#     `.workbuddy/tools/v233-percase-parity.py`）。本文件只提供**包装**与**SQL 片段**：
#      · `per_case()` / `boxes_of()` —— 转发给权威实现，供后端各处调用；
#      · `unit_display_map()`       —— 把「箱」摊成 `{"件":9,"包":72,"袋":360}`（展示层）；
#      · `ratio_gt0_sql()`          —— `xxx_ratio > 0` 的**唯一正确 SQL 写法**；
#      · `unit_levels_sql()`        —— 列表查询用的换算列片段。
#    ⚠️ 2026-09-24 纠正过一次：本文件曾**自己写了一整份** `per_case`（含两个分支），
#      那正是本项目反复付学费的「同一事实存两份必然漂移」。**规则改动请只改
#      `domain/unit_convert.py`**，别在这里复活第二份。
#
# 权威与判据（照抄前端 3132-3165 行注释，不要另立规则）：
#   · 权威 = `products.large_ratio / medium_ratio`（结构化、有来源，已被定价引擎消费）；
#     `unit_conversions` / `unit_archive` 生产上都是 **0 行空表**，**不得反向写入**。
#   · 判据是 `large_ratio > 0`，**不是** `has_multi_unit`（实测该标志位漏标 9 条）。
#   · 三级尺度以**档案**为准：报单单位 == 大单位 ⇒ 1；== 中单位 ⇒ lr/mr；其余 ⇒ lr。
#     规格串只是**回退**（档案无换算时才走），逐字保留 v189 规则，不做「先猜再看」。
#
# 🔴 折箱用哪一列单位 —— 前端 `rowBoxes` 的**事实**口径（v264 实测核对，勿凭注释推断）：
#    `Forecast.vue::rowBoxes(r) = boxesOf(r.total, r.spec, r.unit, r)`，而在售档案行经
#    `buildRowBase()` 的 `keep = allProds` 直接复用 `/api/products/grid` 原对象 ⇒
#    `r.spec/r.unit` = **`products.spec` / `products.unit`**。
#    后端汇总 `/api/forecast-submissions/summary` 的 `rows[].unit` 走的是 v233 报单单位
#    （`order_unit_master_sql`），**但前端对在售行不采用它**（只用于档案外行 `asProdRow`）。
#    ⇒ 要跟用户同屏的「合计(箱)」可比，折箱必须传**档案 unit**。
#    影响面实测（生产 tenant_1 / 449 商品）：`order_unit` 非空 30 个，其中与 `unit` **不同**的
#    仅 **1** 个 ⇒ 两口径差异面极小；但那一处是**既有缺陷**，已登记待议（不是本轮引入）。
#
# 🔴 SQL 侧判据铁律 —— 本文件是唯一收口处 `ratio_gt0_sql()`：
#    生产 tenant_1 实测 `medium_ratio` 有 **157 行是空字符串 ''**（不是 0），而 SQLite 里
#    **文本永远大于数字** ⇒ `WHERE medium_ratio > 0` 返回 **210** 行（真值仅 **53** 行）。
#    ⇒ 任何新 SQL 一律用 `CAST(COALESCE(col,0) AS REAL) > 0`，禁止裸写 `col > 0`。
#      （前端 `Number('') || 0` 天然得到 0，所以 JS 侧没这个问题。）

UNIT_LEVEL_KEYS = ("unit", "medium_unit", "medium_ratio", "large_unit", "large_ratio")


def _num(v):
    """→ float。空串 / None / 非数字一律 0（等于 JS 的 `Number('') || 0`）。"""
    if v is None:
        return 0.0
    if isinstance(v, str) and not v.strip():
        return 0.0
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _txt(v):
    return "" if v is None else str(v).strip()


def _arc_get(arc, key):
    """从行对象 / dict 取字段；缺失 ⇒ None（兼容 sqlite3.Row 与 dict）。"""
    if arc is None:
        return None
    try:
        return arc[key]
    except (KeyError, IndexError, TypeError):
        return None


def ratio_gt0_sql(col):
    """`xxx_ratio > 0` 的**唯一正确 SQL 写法**。别处禁止裸写 `col > 0`（见上方陷阱）。"""
    return "CAST(COALESCE(%s,0) AS REAL) > 0" % col


def unit_levels_sql(alias="p"):
    """列表查询用的换算列片段（拼在 SELECT 之后，产出 u_small/u_medium/u_mr/u_large/u_lr）。"""
    a = alias
    return (", TRIM(COALESCE(%s.unit,'')) AS u_small"
            ", TRIM(COALESCE(%s.medium_unit,'')) AS u_medium"
            ", CAST(COALESCE(%s.medium_ratio,0) AS REAL) AS u_mr"
            ", TRIM(COALESCE(%s.large_unit,'')) AS u_large"
            ", CAST(COALESCE(%s.large_ratio,0) AS REAL) AS u_lr" % (a, a, a, a, a))


def per_case(spec, unit, arc):
    """每【大单位】含几个 `unit`。**委托给唯一权威 `domain.unit_convert.per_case`。**

    🔴 2026-09-24（v264）纠正：本文件此前**自己写了一份** `per_case`（连同 `per_case_archive`
       / `per_case_spec` 两个分支）。那是**第二份实现** —— 而 v233 早已把权威实现落在
       `server/domain/unit_convert.py`（与前端 `Forecast.vue::perCase` 规则逐字相同，
       并有同源校验脚本 `.workbuddy/tools/v233-percase-parity.py`）。
       两份实现并存 = 本项目反复付过学费的「同一事实存两份必然漂移」，故此处**只留转发**，
       规则一行都不再复制。改规则请改 `domain/unit_convert.py`（并跑那份 parity 脚本）。

    返回 0 = 换算不出来（缺规格 / 单位认不出）—— 调用方**不得**当 1 用。
    """
    from domain.unit_convert import per_case as _pc
    return _pc(spec, unit, arc)


def boxes_of(total, spec, unit, arc):
    """合计(箱) = 数量 ÷ per_case。保留 3 位小数（同前端 `boxesOf`，便于与用户 Excel 逐行对账）。

    ⚠️ 口径 = **与前端 `Forecast.vue::rowBoxes` 逐字一致**，即 `boxesOf(total, r.spec, r.unit, r)`：
       前端汇总表在售档案行的 `r.spec/r.unit` 直接取自 `/api/products/grid`
       （= `products.spec` / `products.unit`），**不是** `products.order_unit`。
       本函数的调用方若要与用户同屏的「合计(箱)」可比，`unit` 就必须传**档案 unit**。
    """
    pc = per_case(spec, unit, arc)
    t = _num(total)
    if not (pc > 0) or not t:
        return 0.0
    return round(t / pc, 3)


def unit_display_map(box_qty, arc):
    """把「箱」值摊成各单位显示值：`{"件": 9, "包": 72, "袋": 360}`。

    🔴 只列**档案里真实存在**的单位（大/中/小各一），不猜；档案无换算 ⇒ 返回 `{}`，
    调用方据此显示「缺单位换算」而**不是 0**。
    这是需求 2「以填报单位显示均单目标」的数据面 —— 唯一实现，前后端共用它的产出。
    """
    out = {}
    lr = _num(_arc_get(arc, "large_ratio"))
    if not (lr > 0):
        return out
    lu = _txt(_arc_get(arc, "large_unit"))
    mu = _txt(_arc_get(arc, "medium_unit"))
    mr = _num(_arc_get(arc, "medium_ratio"))
    sm = _txt(_arc_get(arc, "unit"))
    b = _num(box_qty)
    if lu:
        out[lu] = round(b, 3)
    if mu and mr > 0 and mu not in out:
        out[mu] = round(b * lr / mr, 3)
    if sm and sm not in out:
        out[sm] = round(b * lr, 3)
    return out


def unit_value(box_qty, unit, spec, arc):
    """`box_qty` **箱** 折算成 `unit` 的数量（= 箱 × per_case(unit)）。换算不出 ⇒ **None**。

    与 `unit_display_map` 的分工：那张表只列**档案里真实存在**的单位名（大/中/小各一）；
    本函数用于「单位名不在那三个里」（如报单单位与档案单位不同源时的小程序填报单位）
    —— 不猜、不硬凑，折不出来就返回 None，调用方应显示「无法提示」而不是 0。
    """
    pc = per_case(spec, unit, arc)
    if not (pc > 0):
        return None
    return round(_num(box_qty) * pc, 3)


def product_unit_levels(pid):
    """读某商品的换算档案（字段名与前端 `arc` 对齐）。商品不存在 ⇒ None。"""
    with get_db() as db:
        row = db.execute(
            "SELECT TRIM(COALESCE(unit,'')) AS unit, "
            "TRIM(COALESCE(medium_unit,'')) AS medium_unit, "
            "CAST(COALESCE(medium_ratio,0) AS REAL) AS medium_ratio, "
            "TRIM(COALESCE(large_unit,'')) AS large_unit, "
            "CAST(COALESCE(large_ratio,0) AS REAL) AS large_ratio, "
            "COALESCE(spec,'') AS spec "
            "FROM products WHERE id=?", (pid,)).fetchone()
    return dict(row) if row else None


# ==================== v617：按品牌批量设置到货周期 ====================
# 业务背景（生产 tenant_1 实测，2026-10-19）：
#   本期预报清单 294 个商品里 **238 个** `arrival_lead_days=0`（未设置），且含刚报过单的 3 个。
#   到货周期是**按品牌成规则**的（蒙牛低温 +3、蒙牛鲜奶 +2…），逐个进「商品档案」点根本不现实
#   （238 次行内编辑）。故提供「品牌 → 天数」一次落全部商品的口子。
#
# 🔴 范围口径 = **该品牌全部商品，含停用**（不是只管在售）—— 这条是实测推翻的：
#   本期清单 294 个商品里有 **3 个是 `is_active=0`**（友芝友那 3 个「小圆子/圆周杯」），
#   它们照样在报单表里、照样能下单。若批量设置排除停用，用户给友芝友设完 +4 回头看
#   那 3 行还是「—」⇒ 正宗的「改了没反应」，而且零报错、查不出原因。
#   停用数单独报出来（`inactive`），让用户知道这次也动了它们，而不是静默扩大范围。
#
# 🔴 另外两条：
#   ① **幂等**：UPDATE 带 `COALESCE(arrival_lead_days,0)!=?` 守卫 ⇒ 重复点同一个值第二次
#      `changed=0`，不会刷出一堆「3 → 3」的无意义修改记录。
#   ② **留空 ≠ 清空**：面板里留空 = 跳过该品牌（不动它）；要清除周期必须显式填 0。
#      这与「商品档案」页行内编辑（留空 = 取消设置）**相反且有意** —— 那边是点开某一格的
#      定向动作，这边是成批动作（空格子多半只是"这个品牌我还没想好"）。

def arrival_brand_stats():
    """按品牌汇总到货周期覆盖情况（品牌批量设置面板的数据源）。

    返回：
        {"brands": [{"brand": "蒙牛低温", "active": 156, "inactive": 3, "total": 159,
                     "set": 35, "dist": [{"days": 3, "n": 30}, {"days": 0, "n": 128}]}, ...],
         "total_active": 428, "total_set": 87}

    `active + inactive == total`，`set` 是 total 里已设（days>0）的数量 ——
    面板上「在售 / 停用 / 已设」三列相加要能对上账，否则用户会怀疑统计漏了行。
    `brand` 是 TRIM 后的值，同时是 `product_set_arrival_by_brand` 的**匹配键**
    （两边都用 `TRIM(COALESCE(brand,''))`，否则库里带空格的品牌会「显示能改、实际命中 0 行」）。
    空品牌归到 `''`：前端显示「未填品牌」，但依然允许批量设置（这些商品也该有周期）。
    """
    with get_db() as db:
        rows = db.execute(
            "SELECT TRIM(COALESCE(brand,'')) AS brand, "
            "       COALESCE(arrival_lead_days,0) AS days, "
            "       CASE WHEN COALESCE(is_active,1)=1 THEN 1 ELSE 0 END AS act, "
            "       COUNT(*) AS n "
            "FROM products "
            "GROUP BY brand, days, act"
        ).fetchall()
    by = {}
    total_active = total_set = 0
    for r in rows:
        b = r["brand"] or ''
        d = int(r["days"] or 0)
        n = int(r["n"] or 0)
        act = int(r["act"] or 0)
        e = by.setdefault(b, {"brand": b, "active": 0, "inactive": 0, "total": 0,
                              "set": 0, "dist": []})
        if act:
            e["active"] += n
            total_active += n
        else:
            e["inactive"] += n
        e["total"] += n
        if d > 0:
            e["set"] += n
            total_set += n
        # 同一品牌同一档可能横跨在售/停用两行（GROUP BY 带 act），合并成一个档
        for x in e["dist"]:
            if x["days"] == d:
                x["n"] += n
                break
        else:
            e["dist"].append({"days": d, "n": n})
    out = list(by.values())
    for e in out:
        # 未设置排最后：它是「没归类」的桶，不该混在真实天数中间（与前端 cycleCandidates 同序）
        e["dist"].sort(key=lambda x: (x["days"] == 0, x["days"]))
    # 商品数最多的品牌在前：面板是按「该先修哪个」来读的
    out.sort(key=lambda e: (-e["total"], e["brand"]))
    return {"brands": out, "total_active": total_active, "total_set": total_set}


def product_set_arrival_by_brand(brand, days, _user=None):
    """把某品牌**全部商品**（含停用，口径见文件本段开头）的到货周期设成 `days`
    （0 = 清除设置）。

    返回 `{"brand", "days", "total", "changed", "inactive"}`：
      · `total`    = 该品牌商品总数（面板上「在售 + 停用」）
      · `changed`  = 本次**值真的变了**的行数（幂等：重复设置同值 ⇒ 0）
      · `inactive` = 其中停用的有几个（应用后 toast / 面板要能说清"这次也动了几个停用的"）
    `changed` 与「total − 原本已是该值」严格相等 —— 前端「将修改 N 个」的预告与这里同源，
    不会出现「预告 146、实际改了 143」这种对不上账的情况。
    """
    from erp_db import normalize_brand
    b = normalize_brand(brand)
    d = normalize_arrival_days(days)
    if d is None:      # 认不出 ⇒ 一个都不写（宁可不写，不写脏）
        return {"brand": b, "days": None, "total": 0, "changed": 0, "inactive": 0}
    with get_db() as db:
        tot = db.execute(
            "SELECT COUNT(*) AS n FROM products WHERE TRIM(COALESCE(brand,''))=?",
            (b,)).fetchone()
        total = int((tot["n"] if tot else 0) or 0)
        rows = db.execute(
            "SELECT id, COALESCE(arrival_lead_days,0) AS old, "
            "       CASE WHEN COALESCE(is_active,1)=1 THEN 1 ELSE 0 END AS act "
            "FROM products "
            "WHERE TRIM(COALESCE(brand,''))=? AND COALESCE(arrival_lead_days,0)!=?",
            (b, d)).fetchall()
        if not rows:
            return {"brand": b, "days": d, "total": total, "changed": 0, "inactive": 0}
        ids = [int(r["id"]) for r in rows]
        n_inact = sum(1 for r in rows if not int(r["act"] or 0))
        ph = ",".join("?" * len(ids))
        db.execute(
            "UPDATE products SET arrival_lead_days=?,"
            " updated_at=datetime('now','localtime') WHERE id IN (%s)" % ph,
            [d] + ids)
        db.commit()
    # 逐条落「修改记录」（商品档案 → 修改记录弹窗的数据源，按 product_id 查）。
    # action='batch' 与单条编辑的 'update' 区分开，用户能看出这是一次批量动作。
    # 失败不影响主流程 —— 档案值已经改对了，日志缺口不该让用户以为没保存。
    try:
        for r in rows:
            log_product_changes(int(r["id"]), _user or '',
                                [('arrival_lead_days', int(r["old"]), d)], 'batch')
    except Exception:
        pass
    return {"brand": b, "days": d, "total": total, "changed": len(ids), "inactive": n_inact}


# ==================== v618：按「勾选的行」批量设置到货周期 ====================
# v617 的「按品牌」粒度被用户当场否掉，原话：「同一个品牌到货周期也可能不一样」。
# 生产数据印证了这句话：「蒙牛低温」内部本来就并存 +3(13) 与 +4(21) —— 按品牌设
# 等于把不同商品强行拉平成同一个值。用户真正要的是「我把这几个勾出来，统一设成 +3」。
# ⇒ 主语改为**用户勾选的行**，入口并进「批量操作」面板（与批量上架/撤下同一套交互）。

def product_set_arrival_by_ids(ids, days, _user=None):
    """把 `ids` 指定商品的到货周期设成 `days`（0 = 清除设置）。

    与 `product_set_arrival_by_brand` 的三处**有意不同**（改这里先读那段再读这段）：
      ① 主语是行、不是品牌 —— 同品牌内部各商品可以各是各的周期（用户原话）。
      ② **不按 is_active 过滤**：用户是在表格里逐行勾的，勾中一个停用商品＝他此刻就是要改
         这个商品。品牌级入口才需要按在售兜底（它看不见行，只能扩大范围）；按行还过滤
         就会变成「勾了却没变」，正是本项目最难查的那种缺陷（零报错）。
      ③ **没有「留空 = 跳过」**：这是为「设置」而打开的弹窗，留空无意义 ⇒ 路由层直接 400。

    返回 `{"days", "requested", "found", "changed"}`：
      · `requested` = 去重后送来的 id 数
      · `found`     = 库里真存在的（其余已被删除 ⇒ 跳过，不编造进 changed）
      · `changed`   = 值**真的变了**的行数（幂等：重复设同值 ⇒ 0）
    前端「将修改 N 个」直接取 changed 的同源算路，不会出现「预告 8、实际改了 6」。
    """
    d = normalize_arrival_days(days)
    if d is None:                      # 认不出 ⇒ 一个都不写（宁可不写，不写脏）
        return {"days": None, "requested": 0, "found": 0, "changed": 0}
    pid_list, seen = [], set()
    for x in (ids or []):
        if isinstance(x, bool):        # bool 是 int 的子类，True 会变成 id=1 —— 显式排除
            continue
        try:
            pid = int(x)
        except (TypeError, ValueError):
            continue
        if pid <= 0 or pid in seen:
            continue
        seen.add(pid)
        pid_list.append(pid)
    if not pid_list:
        return {"days": d, "requested": 0, "found": 0, "changed": 0}

    # 分块：SQLite 的变量数有上限（旧版 999），一次 IN 几百个 id 最稳。
    CHUNK = 400
    rows = []
    with get_db() as db:
        for i in range(0, len(pid_list), CHUNK):
            part = pid_list[i:i + CHUNK]
            ph = ",".join("?" * len(part))
            rows.extend(db.execute(
                "SELECT id, COALESCE(arrival_lead_days,0) AS old FROM products "
                "WHERE id IN (%s)" % ph, part).fetchall())
        dirty = [r for r in rows if int(r["old"] or 0) != d]
        if dirty:
            dids = [int(r["id"]) for r in dirty]
            for i in range(0, len(dids), CHUNK):
                part = dids[i:i + CHUNK]
                ph = ",".join("?" * len(part))
                db.execute(
                    "UPDATE products SET arrival_lead_days=?,"
                    " updated_at=datetime('now','localtime') WHERE id IN (%s)" % ph,
                    [d] + part)
            db.commit()

    # 逐条落「商品档案 → 修改记录」。action='batch' 与单条编辑的 'update' 区分开。
    # 失败不影响主流程 —— 值已经写对了，日志缺口不该让用户以为没保存。
    try:
        for r in dirty:
            log_product_changes(int(r["id"]), _user or '',
                                [('arrival_lead_days', int(r["old"] or 0), d)], 'batch')
    except Exception:
        pass
    return {"days": d, "requested": len(pid_list), "found": len(rows),
            "changed": len(dirty)}


# 下单日规则的合法形态（**只做结构校验，不做语义解析** —— 语义唯一实现在前端
#   `src/utils/orderDays.js::orderRuleHit`）。返回 None = 认不出 ⇒ 一个都不写。
_ORDER_RULE_MAX = 240


def normalize_order_rule(rule):
    """把前端送来的下单日规则串规范化；认不出返回 None。

    合法片段：`d` | `w:1,3,5` | `p:odd` / `p:even` | `m:3,7,11`；多片段用 `|` 连接。
    空串 = **未设置**（= 前端按「每天」处理），这里也接受并归一化为 ''。
    """
    if rule is None:
        return None
    s = str(rule).strip()
    if s == '':
        return ''
    if len(s) > _ORDER_RULE_MAX:
        return None
    parts = []
    for seg in s.split('|'):
        seg = seg.strip()
        if not seg:
            continue
        if seg == 'd':
            parts.append('d')
            continue
        if ':' not in seg:
            return None
        head, tail = seg.split(':', 1)
        head = head.strip().lower()
        tail = tail.strip().lower()
        if head == 'w':
            nums = []
            for x in tail.split(','):
                x = x.strip()
                if not x.isdigit():
                    return None
                n = int(x)
                if not (1 <= n <= 7):
                    return None
                if n not in nums:
                    nums.append(n)
            if not nums:
                return None
            parts.append('w:' + ','.join(str(n) for n in sorted(nums)))
        elif head == 'm':
            nums = []
            for x in tail.split(','):
                x = x.strip()
                if not x.isdigit():
                    return None
                n = int(x)
                if not (1 <= n <= 31):
                    return None
                if n not in nums:
                    nums.append(n)
            if not nums:
                return None
            parts.append('m:' + ','.join(str(n) for n in sorted(nums)))
        elif head == 'p':
            if tail not in ('odd', 'even'):
                return None
            parts.append('p:' + tail)
        else:
            return None
    if not parts:
        return None
    # 去重保序；`d` 与其他片段并存时 `d` 恒真 ⇒ 收敛成单独 'd'
    out = []
    for p in parts:
        if p not in out:
            out.append(p)
    if 'd' in out:
        return 'd'
    return '|'.join(out)


def product_set_order_days_by_ids(ids, rule, _user=None):
    """把 `ids` 指定商品的**下单日**设成 `rule`（'' = 清除设置 ⇒ 按「每天」算）。

    与 `product_set_arrival_by_ids` 同构（主语是行、不按 is_active 过滤、无「留空=跳过」），
    差别只在字段与值域：这里写 `order_days`，`rule` 走 `normalize_order_rule` 校验。

    返回 `{"rule", "requested", "found", "changed"}`；changed 幂等（重复设同值 ⇒ 0）。
    """
    r = normalize_order_rule(rule)
    if r is None:                      # 认不出 ⇒ 一个都不写（宁可不写，不写脏）
        return {"rule": None, "requested": 0, "found": 0, "changed": 0}
    pid_list, seen = [], set()
    for x in (ids or []):
        if isinstance(x, bool):
            continue
        try:
            pid = int(x)
        except (TypeError, ValueError):
            continue
        if pid <= 0 or pid in seen:
            continue
        seen.add(pid)
        pid_list.append(pid)
    if not pid_list:
        return {"rule": r, "requested": 0, "found": 0, "changed": 0}

    CHUNK = 400
    rows = []
    with get_db() as db:
        for i in range(0, len(pid_list), CHUNK):
            part = pid_list[i:i + CHUNK]
            ph = ",".join("?" * len(part))
            rows.extend(db.execute(
                "SELECT id, COALESCE(order_days,'') AS old FROM products "
                "WHERE id IN (%s)" % ph, part).fetchall())
        dirty = [x for x in rows if str(x["old"] or '') != r]
        if dirty:
            dids = [int(x["id"]) for x in dirty]
            for i in range(0, len(dids), CHUNK):
                part = dids[i:i + CHUNK]
                ph = ",".join("?" * len(part))
                db.execute(
                    "UPDATE products SET order_days=?,"
                    " updated_at=datetime('now','localtime') WHERE id IN (%s)" % ph,
                    [r] + part)
            db.commit()

    try:
        for x in dirty:
            log_product_changes(int(x["id"]), _user or '',
                                [('order_days', str(x["old"] or ''), r)], 'batch')
    except Exception:
        pass
    return {"rule": r, "requested": len(pid_list), "found": len(rows),
            "changed": len(dirty)}
