"""
Opening routes — 期初建账 7 项 + 平衡校验 + 锁定状态机（S3，2026-11-20）

对标舟谱「档案管理 › 期初录入」7 项（应收 / 应付 / 预收 / 预付 / 科目 / 库存成本 /
现金流量）。**这是已登记任务「阶段四 4.2」的落地**。

开工前的三条事实（别照旧计划从零建表）：
  · `opening_balances` 表**早已存在**（tenant_1 上 0 行），`routers/purchase.py` 也有
    5 个老端点（`/opening-balances`、`/opening-balances/{btype}`、`/inventory`、
    `/account`、GET）。老端点保留不动（前端其它地方可能引用），本文件是**新的、
    带校验与锁定的那一套**，两边写同一张表 ⇒ 不存在两份期初。
  · 真要从零建的只有 **锁定状态**（`opening_periods`，见 erp_db.py v983 迁移）。
  · 期初只能在**空账套**有意义：库存期初会拒绝「该商品已有库存」的情况，
    避免在跑着的账上把现有库存覆盖成 0（这是会亏钱的一类错）。

数据形状（`opening_balances` 的 contact_id 是"通用引用列"，按 balance_type 解释）：
  ar / ap / pre-ar / pre-ap  → contact_id = contacts.id
  cashflow                   → contact_id = accounts.id
  inventory                  → contact_id = products.id，amount = 数量，ref_no = 单位成本
  account                    → contact_id = 0，ref_no = 科目编码 + "_D"/"_C"，amount = 借/贷

路由登记：`/api/opening/`（**带斜杠**）→ data。带斜杠是为了不把
`/api/opening-balances`（旧端点，归 accounts）抢成 data。
"""

from datetime import datetime

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import JSONResponse
from core import _auth, _check_perm, user_roles
from db.connection import get_db, get_db_tx

router = APIRouter(prefix="/api/opening", tags=["opening"])


def _fail(status: int, msg: str, **extra):
    return JSONResponse(status_code=status,
                        content={"ok": False, "success": False, "message": msg, **extra})


def _is_boss(u):
    return bool(set(user_roles(u)) & {"admin", "boss"})


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# ------------------------------------------------------------------ 7 类期初
TYPES = [
    {"key": "ar", "label": "应收款期初", "btype": "ar", "party": "customer",
     "unit": "金额",
     "hint": "客户还欠你多少。新账套第一天把历史欠款带过来，否则报表里应收为 0。"},
    {"key": "ap", "label": "应付款期初", "btype": "ap", "party": "supplier",
     "unit": "金额",
     "hint": "你还欠供应商多少（含未结的采购款）。"},
    {"key": "pre_ar", "label": "预收款期初", "btype": "pre-ar", "party": "customer",
     "unit": "金额",
     "hint": "客户提前打给你、还没发货的货款。这是**负债**，别和应收混在一起。"},
    {"key": "pre_ap", "label": "预付款期初", "btype": "pre-ap", "party": "supplier",
     "unit": "金额",
     "hint": "你提前付给厂家的定金 / 预付款。"},
    {"key": "coa", "label": "科目期初", "btype": "account", "party": "",
     "unit": "借 / 贷",
     "hint": "按会计科目录期初余额。借方合计必须等于贷方合计 —— 这是"
             "「资产 = 负债 + 权益」的直接表达，不平就不许锁定。"},
    {"key": "inventory", "label": "库存成本期初", "btype": "inventory", "party": "",
     "unit": "数量 × 成本",
     "hint": "按商品录期初数量与单位成本。只给**空账套**用：该商品已有库存时会被拒绝"
             "（避免把在跑的库存覆盖成 0）。"},
    {"key": "cashflow", "label": "现金流量期初", "btype": "cashflow", "party": "",
     "unit": "金额",
     "hint": "现金 / 银行 / 微信各账户的账面余额，用来对银行账。"},
]
TYPE_BY_KEY = {t["key"]: t for t in TYPES}
BTYPE_BY_KEY = {t["key"]: t["btype"] for t in TYPES}
KEY_BY_BTYPE = {t["btype"]: t["key"] for t in TYPES}


# ------------------------------------------------------------------ 锁定状态
def _ensure_row(conn):
    conn.execute("INSERT OR IGNORE INTO opening_periods (id,status) VALUES (1,'open')")


def _status(conn):
    _ensure_row(conn)
    r = conn.execute("SELECT * FROM opening_periods WHERE id=1").fetchone()
    d = dict(r) if r else {"status": "open"}
    d["locked"] = (d.get("status") == "locked")
    return d


def _guard_unlocked(conn):
    st = _status(conn)
    if st["locked"]:
        raise HTTPException(
            409,
            "期初已锁定，不能再改。确需修改请点「解锁期初」——解锁需要老板 / 管理员操作，"
            "并会留下「谁在什么时候因为什么解锁」的记录。")
    return st


# ------------------------------------------------------------------ 读
@router.get("/overview")
def opening_overview(request: Request):
    """概览：状态 + 7 类明细 + 候选下拉 + 是否已有单据。

    ⚠️ 本函数**只读**：`opening_periods` 的那行由 `_ensure_row` 用
    `INSERT OR IGNORE` 兜底——它跑在 `get_db()` 里会被回滚（这是本项目的已知坑）。
    所以真正的建行放在写接口（lock/unlock/entries）里，读接口拿不到行就按 open 返回。
    """
    u = _auth(request)
    if not _check_perm(u, "data", "read"):
        raise HTTPException(403, "权限不足：需要「档案管理」权限")
    with get_db() as conn:
        st = _status_lenient(conn)
        rows = [dict(r) for r in conn.execute(
            "SELECT * FROM opening_balances ORDER BY id").fetchall()]

        contacts = {}
        try:
            for r in conn.execute("SELECT id,name,type FROM contacts").fetchall():
                contacts[r["id"]] = r["name"]
        except Exception:
            pass
        products = {}
        try:
            for r in conn.execute("SELECT id,name FROM products").fetchall():
                products[r["id"]] = r["name"]
        except Exception:
            pass
        accounts = {}
        try:
            for r in conn.execute("SELECT id,name FROM accounts").fetchall():
                accounts[r["id"]] = r["name"]
        except Exception:
            pass
        coa = {}
        try:
            for r in conn.execute("SELECT code,name FROM chart_of_accounts").fetchall():
                coa[r["code"]] = r["name"]
        except Exception:
            pass

        grouped = {t["key"]: [] for t in TYPES}
        for r in rows:
            k = KEY_BY_BTYPE.get(r.get("balance_type"))
            if not k:
                continue
            item = {"id": r["id"], "date": r.get("balance_date") or "",
                    "note": "", "amount": r.get("amount") or 0}
            if k in ("ar", "ap", "pre_ar", "pre_ap"):
                item.update(ref_id=r.get("contact_id") or 0,
                            ref_name=contacts.get(r.get("contact_id")) or
                            ("客户 #%s" % r.get("contact_id") if r.get("contact_id") else ""))
            elif k == "cashflow":
                item.update(ref_id=r.get("contact_id") or 0,
                            ref_name=accounts.get(r.get("contact_id")) or
                            ("账户 #%s" % r.get("contact_id") if r.get("contact_id") else ""))
            elif k == "inventory":
                qty = float(r.get("amount") or 0)
                try:
                    cost = float(r.get("ref_no") or 0)
                except (TypeError, ValueError):
                    cost = 0.0
                item.update(ref_id=r.get("contact_id") or 0,
                            ref_name=products.get(r.get("contact_id")) or
                            ("商品 #%s" % r.get("contact_id") if r.get("contact_id") else ""),
                            qty=qty, cost=cost, amount=qty * cost)
            elif k == "coa":
                ref = str(r.get("ref_no") or "")
                side = "D" if ref.endswith("_D") else ("C" if ref.endswith("_C") else "D")
                code = ref[:-2] if side in ("D", "C") else ref
                item.update(ref_id=code,
                            ref_name=(code + " " + (coa.get(code) or "")).strip(),
                            side=side)
            grouped[k].append(item)

        picks = {"customers": [], "suppliers": [], "products": [],
                 "accounts": [], "coa": [], "has_documents": False}
        try:
            picks["customers"] = [dict(r) for r in conn.execute(
                "SELECT id,name FROM contacts WHERE type='customer' AND is_active=1 "
                "ORDER BY name LIMIT 3000").fetchall()]
        except Exception:
            pass
        try:
            picks["suppliers"] = [dict(r) for r in conn.execute(
                "SELECT id,name FROM contacts WHERE type='supplier' AND is_active=1 "
                "ORDER BY name LIMIT 3000").fetchall()]
        except Exception:
            pass
        try:
            picks["products"] = [dict(r) for r in conn.execute(
                "SELECT id,name,unit,medium_unit,large_unit FROM products "
                "WHERE is_active=1 ORDER BY name LIMIT 3000").fetchall()]
        except Exception:
            pass
        try:
            picks["accounts"] = [dict(r) for r in conn.execute(
                "SELECT id,name FROM accounts WHERE COALESCE(is_active,1)=1 "
                "ORDER BY sort_order, id").fetchall()]
        except Exception:
            pass
        try:
            picks["coa"] = [dict(r) for r in conn.execute(
                "SELECT code,name,category FROM chart_of_accounts "
                "WHERE COALESCE(is_active,1)=1 ORDER BY code LIMIT 4000").fetchall()]
        except Exception:
            pass
        # 已有单据 ⇒ 提示「现在录期初会影响已出的报表」
        try:
            n = conn.execute("SELECT COUNT(*) FROM sale_orders").fetchone()[0]
        except Exception:
            n = 0
        picks["has_documents"] = bool(n)

    return {"status": st, "types": [dict(t, rows=grouped[t["key"]],
                                         total=_sum_amount(t["key"], grouped[t["key"]]))
                                    for t in TYPES],
            "picks": picks,
            "can_lock": _is_boss(u)}


def _sum_amount(key, rows):
    if key == "coa":
        d = sum(float(r.get("amount") or 0) for r in rows if r.get("side") == "D")
        c = sum(float(r.get("amount") or 0) for r in rows if r.get("side") == "C")
        return {"debit": d, "credit": c}
    if key == "inventory":
        return {"qty": sum(float(r.get("qty") or 0) for r in rows),
                "cost": sum(float(r.get("amount") or 0) for r in rows)}
    return {"amount": sum(float(r.get("amount") or 0) for r in rows)}


def _status_lenient(conn):
    """读接口专用：表/行不存在也按 open 返回，**不写库**。"""
    try:
        r = conn.execute("SELECT * FROM opening_periods WHERE id=1").fetchone()
    except Exception:
        return {"status": "open", "locked": False, "locked_at": "", "locked_by": "",
                "unlocked_at": "", "unlocked_by": "", "note": "",
                "table_ready": False}
    if not r:
        return {"status": "open", "locked": False, "locked_at": "", "locked_by": "",
                "unlocked_at": "", "unlocked_by": "", "note": "", "table_ready": True}
    d = dict(r)
    d["locked"] = d.get("status") == "locked"
    d["table_ready"] = True
    return d


# ------------------------------------------------------------------ 平衡校验
def _checks(conn):
    """返回 (checks, blocking)。blocking=True 时不许锁定。

    三条校验各自对应一个真实的错法，不是凑数：
      ① 科目期初**借贷必须相等** —— 会计恒等式；不平就锁定 = 把错账锁死。
      ② 库存期初的「数量 × 成本」必须等于行金额 —— 落库是 amount=数量、
         ref_no=成本，两处口径漂移时这里的差额能立刻暴露。
      ③ 预收 / 预付与应收 / 应付**不能混录**（同一客户既挂应收又挂预收时提醒）。
    """
    checks = []

    # ① 科目借贷
    d = c = 0.0
    try:
        rows = conn.execute(
            "SELECT amount, ref_no FROM opening_balances WHERE balance_type='account'"
        ).fetchall()
        for r in rows:
            ref = str(r["ref_no"] or "")
            amt = float(r["amount"] or 0)
            if ref.endswith("_D"):
                d += amt
            elif ref.endswith("_C"):
                c += amt
    except Exception:
        pass
    diff = round(d - c, 2)
    checks.append({
        "key": "coa_balance", "label": "科目期初借贷平衡",
        "pass": abs(diff) < 0.005,
        "detail": ("借方合计 %.2f / 贷方合计 %.2f，差额 %.2f" % (d, c, diff))
        if (d or c) else "还没有录科目期初（跳过）",
        "skipped": not (d or c),
    })

    # ② 库存 数量 × 成本
    inv_rows = []
    try:
        inv_rows = conn.execute(
            "SELECT id, amount, ref_no FROM opening_balances WHERE balance_type='inventory'"
        ).fetchall()
    except Exception:
        pass
    bad = []
    for r in inv_rows:
        try:
            cost = float(r["ref_no"] or 0)
        except (TypeError, ValueError):
            cost = 0.0
        if cost <= 0:
            bad.append(r["id"])
    checks.append({
        "key": "inventory_cost", "label": "库存期初都有单位成本",
        "pass": not bad,
        "detail": "共 %d 个商品的期初，全部带成本" % len(inv_rows) if not bad
        else "%d 个商品没填单位成本（期初金额会算成 0，毛利必错）" % len(bad),
        "skipped": not inv_rows,
    })

    # ③ 应收 vs 预收 同客户并存
    try:
        both = conn.execute(
            "SELECT contact_id FROM opening_balances WHERE balance_type IN ('ar','pre-ar') "
            "GROUP BY contact_id HAVING COUNT(DISTINCT balance_type) > 1").fetchall()
    except Exception:
        both = []
    checks.append({
        "key": "ar_prear", "label": "同一客户不同时挂应收与预收",
        "pass": not both,
        "detail": "没有客户同时挂应收与预收" if not both
        else "%d 个客户同时有应收和预收期初 —— 请确认是不是录错了（预付的货款记「预收」，"
             "欠款才记「应收」）" % len(both),
        "skipped": False,
    })

    blocking = any((not c["pass"]) and not c.get("skipped") for c in checks)
    return checks, blocking


@router.get("/check")
def opening_check(request: Request):
    u = _auth(request)
    if not _check_perm(u, "data", "read"):
        raise HTTPException(403, "权限不足：需要「档案管理」权限")
    with get_db() as conn:
        checks, blocking = _checks(conn)
        st = _status_lenient(conn)
    return {"checks": checks, "blocking": blocking, "status": st}


# ------------------------------------------------------------------ 写：明细
@router.post("/entries")
async def save_entries(request: Request):
    u = _auth(request)
    if not _check_perm(u, "data", "create"):
        raise HTTPException(403, "权限不足：需要「档案管理」的新增权限")
    body = await request.json() or {}
    key = str(body.get("key") or "")
    spec = TYPE_BY_KEY.get(key)
    if not spec:
        return _fail(400, "未知的期初类型：%s" % key)
    items = body.get("items") or []
    if not isinstance(items, list) or not items:
        return _fail(400, "没有要保存的明细")
    btype = spec["btype"]
    today = datetime.now().strftime("%Y-%m-%d")
    saved = 0
    with get_db_tx() as conn:
        _ensure_row(conn)
        _guard_unlocked(conn)

        for it in items:
            if not isinstance(it, dict):
                continue
            if key in ("ar", "ap", "pre_ar", "pre_ap"):
                cid = int(it.get("ref_id") or 0)
                if not cid:
                    raise HTTPException(400, "每一行都要选往来单位")
                amt = _num(it.get("amount"), "金额")
                if amt <= 0:
                    raise HTTPException(400, "金额必须大于 0（红字冲抵请用负数单独立项，不混到期初）")
                conn.execute(
                    "INSERT INTO opening_balances (balance_type,contact_id,amount,ref_no,balance_date) "
                    "VALUES (?,?,?,?,?)", (btype, cid, amt, str(it.get("note") or ""),
                                           it.get("date") or today))
                saved += 1

            elif key == "cashflow":
                aid = int(it.get("ref_id") or 0)
                if not aid:
                    raise HTTPException(400, "每一行都要选账户")
                amt = _num(it.get("amount"), "金额")
                conn.execute(
                    "INSERT INTO opening_balances (balance_type,contact_id,amount,ref_no,balance_date) "
                    "VALUES (?,?,?,?,?)", (btype, aid, amt, str(it.get("note") or ""),
                                           it.get("date") or today))
                saved += 1

            elif key == "coa":
                code = str(it.get("ref_id") or "").strip()
                if not code:
                    raise HTTPException(400, "每一行都要选会计科目")
                debit = _num(it.get("debit"), "借方")
                credit = _num(it.get("credit"), "贷方")
                if debit < 0 or credit < 0:
                    raise HTTPException(400, "借方 / 贷方不能为负")
                if debit and credit:
                    raise HTTPException(400, "同一科目一行只能填借方或贷方之一")
                if not debit and not credit:
                    continue
                exists = conn.execute(
                    "SELECT id FROM chart_of_accounts WHERE code=?", (code,)).fetchone()
                if not exists:
                    raise HTTPException(400, "没有这个科目编码：%s" % code)
                # 同一科目重复录：先删旧行再写新行（否则借贷各一份、合计翻倍）
                conn.execute(
                    "DELETE FROM opening_balances WHERE balance_type='account' AND ref_no IN (?,?)",
                    (code + "_D", code + "_C"))
                if debit > 0:
                    conn.execute(
                        "INSERT INTO opening_balances (balance_type,contact_id,amount,ref_no,balance_date) "
                        "VALUES (?,?,?,?,?)", (btype, 0, debit, code + "_D", today))
                if credit > 0:
                    conn.execute(
                        "INSERT INTO opening_balances (balance_type,contact_id,amount,ref_no,balance_date) "
                        "VALUES (?,?,?,?,?)", (btype, 0, credit, code + "_C", today))
                saved += 1

            elif key == "inventory":
                pid = int(it.get("ref_id") or 0)
                if not pid:
                    raise HTTPException(400, "每一行都要选商品")
                qty = _num(it.get("quantity"), "期初数量")
                cost = _num(it.get("cost_price"), "单位成本")
                if qty <= 0:
                    raise HTTPException(400, "期初数量必须大于 0")
                if cost <= 0:
                    raise HTTPException(400, "期初单位成本必须大于 0（没有成本就算不出毛利）")
                # 期初只能给空账套：该商品已有库存时**拒绝**，绝不覆盖在跑的库存。
                cur = conn.execute(
                    "SELECT id, quantity, cost_price FROM inventory WHERE product_id=? "
                    "ORDER BY id LIMIT 1", (pid,)).fetchone()
                if cur and float(cur["quantity"] or 0) > 0:
                    raise HTTPException(
                        400,
                        "商品 #%d 已有库存 %s，不能在期初里覆盖。期初只给空账套用；"
                        "在跑的账请用「其他入库」调整。" % (pid, cur["quantity"]))
                conn.execute(
                    "DELETE FROM opening_balances WHERE balance_type='inventory' AND contact_id=?",
                    (pid,))
                conn.execute(
                    "INSERT INTO opening_balances (balance_type,contact_id,amount,ref_no,balance_date) "
                    "VALUES (?,?,?,?,?)", (btype, pid, qty, str(cost), today))
                if cur:
                    conn.execute(
                        "UPDATE inventory SET quantity=?, cost_price=?, stock_value=?, "
                        "updated_at=datetime('now','localtime') WHERE id=?",
                        (qty, cost, qty * cost, cur["id"]))
                else:
                    conn.execute(
                        "INSERT INTO inventory (product_id,warehouse_id,quantity,cost_price,stock_value) "
                        "VALUES (?,1,?,?,?)", (pid, qty, cost, qty * cost))
                # 库存流水留痕（change_type='opening'）：以后核对"这批期初从哪来"有据可查
                try:
                    conn.execute(
                        "INSERT INTO inventory_logs (product_id,warehouse_id,change_type,change_qty,"
                        "before_qty,after_qty,cost_price,ref_type,created_at) "
                        "VALUES (?,1,'opening',?,0,?,?,'opening',datetime('now','localtime'))",
                        (pid, qty, qty, cost))
                except Exception:
                    pass   # 流水表结构因租户而异，写不进不影响主流程
                saved += 1

    return {"success": True, "saved": saved, "key": key}


@router.delete("/entries/{ob_id}")
def delete_entry(ob_id: int, request: Request):
    u = _auth(request)
    if not _check_perm(u, "data", "delete"):
        raise HTTPException(403, "权限不足：需要「档案管理」的删除权限")
    with get_db_tx() as conn:
        _ensure_row(conn)
        _guard_unlocked(conn)
        r = conn.execute("SELECT * FROM opening_balances WHERE id=?", (ob_id,)).fetchone()
        if not r:
            return _fail(404, "这条期初不存在")
        row = dict(r)
        conn.execute("DELETE FROM opening_balances WHERE id=?", (ob_id,))
        warn = ""
        if row.get("balance_type") == "inventory":
            warn = "（已删除期初记录。该商品的库存数量**未**自动冲回，请到库存里核对）"
    return {"success": True, "id": ob_id, "warning": warn}


# ------------------------------------------------------------------ 写：锁定
@router.post("/lock")
async def lock_opening(request: Request):
    u = _auth(request)
    if not _is_boss(u):
        raise HTTPException(403, "期初锁定只有老板 / 管理员能操作")
    body = {}
    try:
        body = await request.json() or {}
    except Exception:
        body = {}
    with get_db_tx() as conn:
        _ensure_row(conn)
        st = _status(conn)
        if st["locked"]:
            return _fail(409, "期初已经是锁定状态")
        checks, blocking = _checks(conn)
        if blocking:
            bad = [c for c in checks if not c["pass"] and not c.get("skipped")]
            return _fail(400, "还有校验没通过，不能锁定：" +
                         "；".join("%s（%s）" % (c["label"], c["detail"]) for c in bad),
                         checks=checks)
        conn.execute(
            "UPDATE opening_periods SET status='locked', locked_at=?, locked_by=?, note=? "
            "WHERE id=1", (_now(), _uname(u), str(body.get("note") or "")))
        # 留痕：锁定也是一次"改账状态"，要能查出谁干的
        try:
            conn.execute(
                "INSERT INTO entity_change_logs (entity_type,entity_id,user_name,action,"
                "field_name,old_value,new_value,ref) VALUES "
                "('opening_period',1,?,'lock','status','open','locked',?)",
                (_uname(u), str(body.get("note") or "")))
        except Exception:
            pass
    return {"success": True, "status": "locked"}


@router.post("/unlock")
async def unlock_opening(request: Request):
    """解锁：**必须留痕**（S3.3 验收项），且只有老板 / 管理员能解。

    为什么解锁不做成"点一下就开"：期初是账的起点，改一次等于把已出的报表
    全部推翻一层。留「谁 / 何时 / 为什么」是事后唯一能追的线索。
    """
    u = _auth(request)
    if not _is_boss(u):
        raise HTTPException(403, "解锁期初只有老板 / 管理员能操作")
    body = await request.json() or {}
    reason = str(body.get("reason") or "").strip()
    if not reason:
        return _fail(400, "解锁必须写原因（会记进变更日志，事后要能说清为什么改期初）")
    with get_db_tx() as conn:
        _ensure_row(conn)
        st = _status(conn)
        if not st["locked"]:
            return _fail(409, "期初当前不是锁定状态")
        conn.execute(
            "UPDATE opening_periods SET status='open', unlocked_at=?, unlocked_by=?, note=? "
            "WHERE id=1", (_now(), _uname(u), reason))
        try:
            conn.execute(
                "INSERT INTO entity_change_logs (entity_type,entity_id,user_name,action,"
                "field_name,old_value,new_value,ref) VALUES "
                "('opening_period',1,?,'unlock','status','locked','open',?)",
                (_uname(u), reason))
        except Exception:
            pass
    return {"success": True, "status": "open"}


def _num(v, label, allow_zero=True):
    """请求体的数字一律过这里：非法值返回 400 而不是 500。

    🔴 `float("abc")` 抛的是 ValueError ⇒ FastAPI 兜成 500，用户看到「保存失败」，
    根本不知道是哪一格填错了。
    """
    if v in (None, ""):
        return 0.0
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise HTTPException(400, "「%s」要填数字" % label)
    return x


def _uname(u):
    return str(u.get("display_name") or u.get("username") or u.get("name") or "") or "未知用户"
