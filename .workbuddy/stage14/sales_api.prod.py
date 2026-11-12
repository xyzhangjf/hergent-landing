"""
Sales routes — Sale orders, Quotations, Returns, Deliveries
"""

from fastapi import APIRouter, Request, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ConfigDict, ValidationError
from typing import List, Optional
from core import _auth, pydantic_error_detail, _doc_owner_ok
from db.connection import get_db
import erp_db as db
import os

router = APIRouter(prefix="/api", tags=["sales"])

# v107.74: 附件存储目录(与源码同级 uploads/, 由 FastAPI 直接 serve, 不走 nginx 静态)
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'uploads')
os.makedirs(UPLOAD_DIR, exist_ok=True)
_ALLOWED_EXT = {'.pdf','.png','.jpg','.jpeg','.doc','.docx','.xls','.xlsx','.txt','.zip','.csv','.gif','.webp'}


def _operator_for_role(u, client_operator_id=""):
    """B1: a sales rep cannot attribute data to another rep — the server-derived
    identity always wins. We use display_name to stay consistent with the existing
    operator_id convention (historical orders + RMA all store the display name).
    Supervisors keep the client-supplied value (e.g. boss creating on behalf of a rep)."""
    if u.get("role") == "sales":
        return u.get("display_name") or u.get("username") or str(u.get("id", ""))
    return client_operator_id


# ---- Pydantic 入参校验模型 (Phase M / O) ----
class OrderItem(BaseModel):
    model_config = ConfigDict(extra="allow")
    product_id: Optional[int] = None
    product_name: Optional[str] = None
    quantity: float = Field(gt=0)
    unit_price: float = Field(default=0, ge=0)
    batch: Optional[str] = None
    spec: Optional[str] = None


class SaleOrderCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    items: List[OrderItem]
    customer_id: int = 0
    warehouse_id: int = 1
    discount: float = 0
    note: str = ""
    driver_id: str = ""
    delivery_date: str = ""
    delivery_address: str = ""
    settlement_method: str = ""
    # v107.74: 访销订单真实化字段
    order_date: str = ""
    status: str = ""
    delivery_time: str = ""
    vehicle_id: int = 0
    attachments: str = ""
    # 🔴 v449（2026-10-11）：这两个**必须显式声明**，尽管 `extra="allow"` 技术上也能取到。
    #   理由与 `PurchaseOrderCreate` 里 `expected_date` / `handler` 那两段**逐字同源**：
    #   声明 = 契约。不声明时字段名打错 / 类型不符都**不报错**，只会安静地落个空值
    #   —— 也就是本项目反复付学费的「填了等于没填」。
    #   · `order_type` 取值 `self_pickup` / `vehicle_sale` / `transfer`：`sale_orders.order_type`
    #     列是 **v88 迁移就有**的（默认 `'self_pickup'`），但 `create_sale` **从来没透传过它**
    #     ⇒ 界面选的出货方式**恒不落库**，生产 `vehicle_sale` 一张都没有（详见 §5.1）。
    #   · `department` = 部门（TEXT，列同样 v88 就有）—— 舟谱建单头的 `*部门` 无处可落的根源。
    #   ⚠️ 默认空串 ⇒ 不传时行为与改动前**逐字一致**（老前端 / 小程序 / 舟谱导入零影响）。
    order_type: str = ""
    department: str = ""
    # v686（2026-10-25）：业务员。取值域与 `operator_id` **相同**（主库 users.id 的字符串），
    #   但语义相反 —— `operator_id` 是"谁建的"（服务端从登录身份写死），
    #   本字段是"归谁办"（建单人在下拉里选，可改）。
    #   ⚠️ 显式声明 = 契约：不声明时字段名打错也不报错，只会安静落空值（本仓反复付学费）。
    handler: str = ""


class ReturnItem(BaseModel):
    model_config = ConfigDict(extra="allow")
    product_id: Optional[int] = None
    product_name: Optional[str] = None
    quantity: float = Field(gt=0)
    unit_price: float = Field(default=0, ge=0)


class ReturnOrderCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    sale_order_id: int = 0
    items: List[ReturnItem]
    reason: str = ""
    operator_id: str = ""


class RmaRefund(BaseModel):
    model_config = ConfigDict(extra="allow")
    amount: float = Field(gt=0)
    method: str = "原路退回"


# ---- 客户信用额度（开单页展示，只读） ----

@router.get("/customers/{cid}/credit-status")
def customer_credit_status(cid: int, request: Request):
    """客户信用额度快照：额度 / 已用 / 可用。

    开单页选完客户就调，让老板在**点保存之前**知道这张单会不会超限 —— 而不用等到
    保存后被告知「超限已转审批」才发现。只读、不拦截。
    🔴 金额口径与信用判定**同源**（`erp_db.credit_snapshot` 定义在
       `check_hierarchy_credit` 紧邻处），否则会出现「这里显示可用 ¥500，
       保存却提示超限」的自相矛盾，比不显示更糟。
    """
    _auth(request)
    try:
        from erp_db import credit_snapshot
        return credit_snapshot(cid)
    except Exception as e:
        logging.getLogger("hergent").warning(f"[credit] 额度快照失败 cid={cid}: {e}")
        # 读不到就明说（error 键），前端显示「额度未知」；绝不因此挡住开单
        return {"customer_id": cid, "limit": 0, "used": 0, "available": None,
                "credit_days": 0, "shared": False, "error": "额度读取失败"}


# ---- Sale Orders ----

def _persist_applied_promos(order_id, applied_promos):
    """v537：把下单时命中的促销活动归因落库到 sale_order_promos（订单级快照，活动删了也不丢）。
    归因失败绝不阻断建单——只告警。"""
    if not applied_promos:
        return
    try:
        with get_db() as db:
            for ap in applied_promos:
                db.execute(
                    "INSERT INTO sale_order_promos (order_id, promotion_id, promo_type, product_id, promo_name) VALUES (?,?,?,?,?)",
                    (order_id, ap.get('promotion_id'), ap.get('type'), ap.get('product_id'), ap.get('promo_name', ''))
                )
            db.commit()
    except Exception as e:
        logging.getLogger("hergent").warning(f"销售单 {order_id} 促销归因落库失败（不影响建单）: {e}")


@router.post("/sale-orders")
async def create_sale(request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    try:
        payload = SaleOrderCreate(**d)
    except ValidationError as e:
        raise HTTPException(422, detail=pydantic_error_detail(e))
    if not payload.items:
        raise HTTPException(400, "请选择商品")
    items = [it.model_dump(exclude_unset=True) for it in payload.items]
    idempotency_key = d.get("idempotency_key")
    # Credit limit check —— v858（T15²·超限**转审批**，不再硬拒绝）
    #   老板 2026-11-12 拍板：超限直接 400 在真实业务里等于「客户欠款超一分就开不出单」，
    #   老板只能改额度或绕道，反而让管控形同虚设。改为：**照常建单（草稿）→ 自动提交
    #   审批流 → 老板在销售单详情页点「通过」才放行**（放行后才能发货、才生成应收）。
    #   🔴 单必须是 draft/pending_approval：一旦落 signed 就会签收生成 AR，等于没拦。
    #   🔴 口径收敛到 `check_hierarchy_credit`（含集团/总部共享额度）：原实现自己
    #      `receivable_list` 全量拉 702 家客户再内存筛 + 用 `status!='paid'`，与 db 层
    #      `sale_order_create` 的口径不一致，且会把作废/红冲单算成欠款 ⇒ 误拦。
    #   🔴 只对**赊账**结算校验（`"赊" in settlement`）：现结客户不占额度，业务语义如此。
    cid = payload.customer_id
    credit_hold = ''
    if cid:
        cust = None
        try:
            cust = db.contact_get(cid)
        except Exception as e:
            logging.getLogger("hergent").warning(f"[credit] 取客户 {cid} 失败，放行: {e}")
        if cust:
            settlement = payload.settlement_method or cust.get("settlement_method", "现结")
            if "赊" in str(settlement):
                total_pre = sum(float(it.get('quantity', 0)) * float(it.get('unit_price', 0)) for it in items)
                try:
                    from erp_db import check_hierarchy_credit
                    _ok, _why = check_hierarchy_credit(cid, total_pre)
                    if not _ok:
                        credit_hold = _why
                except Exception as e:
                    # 与既有纪律一致：校验异常不挡下单（否则一次 DB 抖动就全线开不出单）
                    logging.getLogger("hergent").warning(f"[credit] 校验异常，放行: {e}")
    # Auto-apply active promotions
    items, applied_promos = db.check_active_promotions(items)

    # B1: record operator as display_name (consistent with the operator_id convention
    # used by historical orders and RMA), server-derived — never trusted from client.
    operator = u.get("display_name") or u.get("username") or str(u.get("id", ""))

    # 🔴 v449：由**位置传参**改为**关键字传参**，并补两个此前被静默丢掉的字段。
    #   为什么必须改关键字：原先 20 个参数全靠位置对齐，只要有人在 `sale_order_create`
    #   签名中间插一个参数，这里就会**静默错位**（把 note 传到 operator_id 上这种，
    #   不报错、数据全错）。v443 在 `list_sale` 上刚吃过同一类亏（那次的症状是
    #   「筛选条件不生效 + 只返回 100 行」）。改成关键字后签名增删都不再影响本行。
    #   · `order_type`：界面选的出货方式（自提 / 车销 / 调拨）。此前**完全没传**
    #     ⇒ 经本端点建的单 `order_type` 恒为表默认 `'self_pickup'`，
    #     清单页按出货方式筛永远筛不出车销（生产实测 `vehicle_sale` = 0 张）。
    #   · `department`：部门。此前同样没传 ⇒ 舟谱建单头的 `*部门` 在销售侧无处可落。
    #   ⚠️ 两者都默认空串 ⇒ 老前端 / 小程序 / 舟谱导入调用本端点时，db 层「空则不写列」
    #      ⇒ 建单 SQL 与改动前**逐字一致**。
    r = db.sale_order_create(
        customer_id=cid,
        items=items,
        warehouse_id=payload.warehouse_id,
        discount=payload.discount,
        note=payload.note,
        operator_id=operator,
        driver_id=payload.driver_id,
        delivery_date=payload.delivery_date,
        delivery_address=payload.delivery_address,
        idempotency_key=idempotency_key,
        order_date=payload.order_date,
        # v858：超限单强制落 `draft`（不论调用方传什么）。原因：`signed`/`delivered` 会
        #   直接进签收/发货链路并生成应收，超限管控就成了一句空话。空串沿用 db 层默认 draft。
        status=('draft' if credit_hold else payload.status),
        delivery_time=payload.delivery_time,
        vehicle_id=payload.vehicle_id,
        attachments=payload.attachments,
        # v107.146: 新增字段(引擎表单提交)
        customer_po_no=getattr(payload, 'customer_po_no', '') or '',
        promise_date=getattr(payload, 'promise_date', '') or '',
        tax_rate=getattr(payload, 'tax_rate', 0) or 0,
        tax_amount=getattr(payload, 'tax_amount', 0) or 0,
        # v858：上层已裁决过信用（超限不再拒绝而是转审批）⇒ 告诉 db 层别再判第二遍，
        #   否则同一张单在此处被拦回 error，转审批根本走不到。
        skip_credit_check=(bool(credit_hold) or (getattr(payload, 'skip_credit_check', False) or False)),
        # v449：出货方式 + 部门（见上）
        order_type=(getattr(payload, 'order_type', '') or '').strip(),
        department=(getattr(payload, 'department', '') or '').strip(),
        # v686：业务员（空串 ⇒ db 层「空则不写列」⇒ 建单 SQL 与改动前逐字一致）
        handler=(getattr(payload, 'handler', '') or '').strip(),
    )
    # v856/T15²: 业务拒绝必须回非 2xx。原实现无条件 `return {"success": True, **r}`，
    #   `r` 里带 error（如信用超限）时响应仍是 200 + success:true ⇒ 前端 toast「已保存」
    #   而单根本没建 = **假成功**。信用额度此前全 0 从未触发，故一直没暴露。
    if r.get('error'):
        raise HTTPException(400, r['error'])
    # v858/T15²：超限**转审批** —— 建单成功后立刻提交既有审批引擎
    #   （`db/queries/approvals.py`，与采购/调拨/退货同源，不另造一套）。
    #   `approval_flows` 里 sale 已配 `[{role:'boss'}]` ⇒ 老板单节点审批。
    #   `submit_for_approval` 要求当前是 `draft` ⇒ 上面已强制落 draft，正常路径必然成立；
    #   万一被并发改过状态，它返回 error，此时单仍是 draft（不生效），业务安全。
    if credit_hold and r.get('order_id') and not r.get('idempotent') and not r.get('existed'):
        _submitted = False
        try:
            from db.queries import approvals as _appr
            _sr = _appr.submit_for_approval('sale', r['order_id'], str(u.get('id', '')), operator)
            if 'error' not in _sr:
                _submitted = True
                r['status'] = 'pending_approval'
            else:
                logging.getLogger("hergent").warning(
                    f"[credit] 超限单 #{r['order_id']} 提交审批未生效: {_sr.get('error')}")
        except Exception as e:
            logging.getLogger("hergent").warning(f"[credit] 超限单 #{r.get('order_id')} 提交审批异常: {e}")
        # 🔴 一定要把标记回给前端：否则界面显示「已保存」，老板会以为是普通草稿，
        #   不知道这张单被压住了、要他去审批。
        r['credit_hold'] = True
        r['credit_reason'] = credit_hold
        r['credit_submitted'] = _submitted
    # v537：归因落库——仅当新建成功（非幂等重放、非按单号查重命中），避免重复写。
    if r.get('order_id') and not r.get('idempotent') and not r.get('existed'):
        _persist_applied_promos(r['order_id'], applied_promos)
    r["applied_promos"] = applied_promos
    # 深挖第五期 ④：销售开单审计
    try:
        total = sum(float(it.get('quantity', 0)) * float(it.get('unit_price', 0)) for it in items)
        oid = r.get('order_id') or r.get('id') or ''
        db.audit_log(operator, f"创建销售单 #{oid} 客户={cid} 金额=¥{total:.2f} 商品数={len(items)}",
                    "sale_order", str(oid), f"customer_id={cid};items={len(items)};total={total:.2f}")
    except Exception:
        pass
    # Trigger workflow if order total exceeds threshold
    try:
        total = sum(float(it.get('quantity', 0)) * float(it.get('unit_price', 0)) for it in items)
        if total >= 5000:
            db.doc_submit_for_approval("sale_order", r.get('order_id'), total)
    except Exception:
        pass
    return {"success": True, **r}


# ---- Attachments (v107.74: 访销订单附件真实上传) ----
@router.post("/upload")
async def upload_files(request: Request, files: List[UploadFile] = File(...)):
    """接收 multipart 文件, 存盘到 UPLOAD_DIR, 返回可访问 url; 创建订单时由前端随 attachments 字段回传关联"""
    _auth(request)
    import uuid
    saved = []
    for f in files:
        ext = os.path.splitext(f.filename or "")[1].lower()
        if ext not in _ALLOWED_EXT:
            raise HTTPException(400, f"不支持的文件类型: {ext or '未知'}")
        safe = uuid.uuid4().hex + ext
        data = await f.read()
        if not data:
            continue
        with open(os.path.join(UPLOAD_DIR, safe), 'wb') as w:
            w.write(data)
        saved.append({'name': f.filename, 'saved': safe, 'size': len(data), 'url': '/api/uploads/' + safe})
    return {"success": True, "files": saved}


@router.get("/uploads/{name}")
async def get_upload(name: str):
    """附件下载/预览 — 防目录穿越"""
    if not name or '/' in name or '\\' in name or '..' in name:
        raise HTTPException(400, "非法文件名")
    path = os.path.join(UPLOAD_DIR, name)
    if not os.path.isfile(path):
        raise HTTPException(404, "附件不存在")
    return FileResponse(path)


@router.get("/sale-orders")
def list_sale(
    request: Request,
    status: str = "",
    customer_id: int = 0,
    date_from: str = "",
    date_to: str = "",
    operator_id: str = "",
    driver_id: str = "",
    # v392（2026-10-07，进销存批次 5）：出货方式筛选（self_pickup/transfer/vehicle_sale）。
    # 空串 = 不过滤（原行为）。仅**追加**查询参数，既有调用方逐字不变。
    order_type: str = "",
    # v443（2026-10-10）：**把 `limit` 真正接出来**。
    #
    # 🔴 修的是什么：本端点**原来根本没有 `limit` 参数**，而 FastAPI 对未声明的
    #    query 参数是**静默忽略**的 —— 于是 `?limit=10` / `?limit=300` 一律被丢掉，
    #    `db.sale_order_list` 落到它的默认 `limit=100`，**永远只回 100 行**。
    #    症状（本机实测，tenant 1）：`?status=signed&limit=50` → 100 行；
    #    `limit=300` → 100 行；`offset=100` → 与 `offset=0` **同一批** id。
    #    受害方两处：① `hergent-mobile/www/index.html:752` 的「配送路线」页请求
    #    `limit=10`（它要的是**今天这 10 个点**）却拿到 100 条 ⇒ 路线列表刷出 100 站；
    #    ② 前端 `InvSaleNew.vue` 的退货「原销售单」候选集写 `RET_PICK_LIMIT = 300`
    #    ⇒ 该常量是**死参数**，用户实际只能从「最新 100 张」里挑。
    #
    # ✅ 为什么改在这里（而不在 `psi.py` 里直连 db）：`/api/psi/sale-orders` 是**委派**
    #    本函数的，而下面那三行 B1 数据隔离（销售员只能看自己的单）就在本函数体内
    #    —— 绕开委派去直连 db 等于**把这条规则抄成两份**，正是本仓明令禁止的
    #    「同一条规则抄多份 ⇒ 漏抄那份静默失效」。所以唯一源就是这里。
    #
    # ⚠️ 默认 100 = 原先的**实际**行为（原先不管传什么都得到 100）⇒ 不传参的调用方
    #    逐字不变。下面是**范围夹紧**，把两种自伤写法挡在外面：
    #      · `limit <= 0`：SQLite 的 `LIMIT -1` 是「**不限**」⇒ 会把 2 万多行一次吐出来
    #        （本机 tenant 1 已签收 22505 张）；`LIMIT 0` 则是空列表，看起来像"静默失效"。
    #        两种都不是本端点的用法 ⇒ **一律落回默认 100**（= 与改动前的行为逐字相同）。
    #      · `limit > 1000`：夹到 1000，防止有人在 URL 上写个天文数字把后端和网络打满。
    #    合起来：**只有 1..1000 这个区间的值会改变行为**，且那是调用方显式要求的。
    limit: int = 100,
    # ── v473（2026-10-12）：销售单列表「下一页」修复 + 服务端排序 + 订单入口排除退货行 ──
    #
    # 🔴 `offset` 是本轮**必须**补上的：本函数与 `psi.py` 的薄壳**都没有声明 `offset`**，
    #    而 FastAPI 对未声明的 query 参数是**静默忽略**的 ⇒ 前端 `InvSaleList.vue` 的
    #    `next()` / `prev()` 一直在改页码文案、**内容却不动**（tenant 1 有 22505 张单，
    #    用户只看得到最新 50 张）。上面 v443 注释里那句实测「`offset=100` → 与 `offset=0`
    #    同一批 id」就是本缺陷的取证 —— 当时修了 `limit`，`offset` 这一半漏了。
    offset: int = 0,
    # v473：服务端排序键 / 方向。白名单在 `db/queries/sales.py::_SO_ORDER_SQL`（25 键）。
    #   未登记的键由 db 层回落 `so.id DESC` ⇒ 用户可控字符串不进 SQL 结构。
    order_by: str = "",
    order_dir: str = "",
    # v473：排除某状态（前端「销售订单」入口传 `'returned'`）。原先这一步在**前端**对本页
    #   50 行做 filter ⇒ 每页显示不足 50 行而 `total` 不减。交给 SQL 才有唯一说法。
    exclude_status: str = "",
):
    if limit <= 0:
        limit = 100
    limit = min(limit, 1000)
    # v473：`offset` 同样夹紧。SQLite 的 `OFFSET -1` 不报错、等同 0（静默纠正），
    #   显式写出来才不必让后人去猜「负数会怎样」。
    offset = max(0, int(offset or 0))
    u = _auth(request)
    # B1: data-level isolation — a sales rep only ever sees their own orders.
    # operator_id uses display_name to match the existing convention. Supervisors
    # (admin/boss/accountant/etc.) keep the requested filter (or all).
    if u.get("role") == "sales":
        operator_id = u.get("display_name") or u.get("username") or str(u.get("id", ""))
    return db.sale_order_list(status, customer_id, date_from, date_to, operator_id,
                              driver_id, limit=limit, offset=offset,
                              order_type=order_type, order_by=order_by,
                              order_dir=order_dir, exclude_status=exclude_status)


@router.get("/sale-orders/pending")
def list_pending_approvals(request: Request, limit: int = 20):
    _auth(request)
    return db.sale_order_list("pending_approval", limit=limit)


@router.get("/sale-orders/{oid}")
def get_sale(oid: int, request: Request):
    u = _auth(request)
    r = db.sale_order_get(oid)
    if not r:
        raise HTTPException(404)
    # G7: sales 角色只能读自己的单据
    if not _doc_owner_ok(r.get("order"), u):
        raise HTTPException(404)
    return r

# v107.116: 审计追踪 — 查询订单操作日志
@router.get("/sale-orders/{oid}/changes")
def get_sale_changes(oid: int, request: Request):
    _auth(request)
    from db.queries.entity_logs import get_entity_changes
    return {"changes": get_entity_changes('sale_order', oid)}


@router.post("/sale-orders/{oid}/deliver")
def deliver_sale(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    r = db.sale_order_deliver(oid)
    # v532c P1-2：与批量端点同一口径 —— 缺货时 `r` 里还带着 `detail`
    #   （`'测试低温奶: 需要5件, 可售库存仅1件(过期批次须报损)'`），只报 `error` 的话
    #   界面上就剩「库存不足」四个字，老板不知道缺哪个货、缺多少 ⇒ 拼上。
    #   ⚠️ 这里**保持 `return HTTPException(...)` 不动**：老前端还在直连这个 handler，
    #      `/api/psi/sale-orders/{oid}/deliver` 由薄壳的 `_raise_if_exc` 归一成真 raise。
    if "error" in r:
        _det = str(r.get("detail") or "").strip()
        return HTTPException(400, f'{r["error"]}：{_det}' if _det else str(r["error"]))
    return {"success": True, **r}


@router.post("/sale-orders/{oid}/sign")
def sign_sale(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    r = db.sale_order_sign(oid)
    return {"success": True, **r} if "error" not in r else HTTPException(400, r["error"])


@router.post("/sale-orders/{oid}/cancel")
def cancel_sale(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    r = db.sale_order_cancel(oid, str(u.get("id", "")))
    # 深挖第五期 ④：销售取消审计
    try:
        operator = u.get("display_name") or u.get("username") or str(u.get("id", ""))
        db.audit_log(operator, f"取消销售单 #{oid}", "sale_order", str(oid),
                    f"customer_id={o.get('order',{}).get('customer_id','')}")
    except Exception:
        pass
    return {"success": True, **r} if "error" not in r else HTTPException(400, r["error"])


@router.post("/sale-orders/batch-deliver")
async def batch_deliver(request: Request):
    u = _auth(request)
    d = await request.json()
    ids = d.get("ids", [])
    if not ids:
        raise HTTPException(400, "请选择订单")
    results = []
    for oid in ids:
        o = db.sale_order_get(oid)
        if not o or not _doc_owner_ok(o.get("order"), u):
            results.append({"id": oid, "success": False, "error": "无权限或订单不存在"})
            continue
        r = db.sale_order_deliver(oid)
        results.append({"id": oid, "success": "error" not in r, "error": r.get("error", "")})
    return {"results": results}


@router.post("/sale-orders/{oid}/approve")
def approve_sale(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    db.sale_order_sign(oid)
    return {"success": True}


@router.post("/sale-orders/{oid}/reject")
def reject_sale(oid: int, request: Request):
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404)
    # 🔴 v532b：状态闸门**只住在 db 层**（`sale_order_reject`）—— 这里不再写第二套判据。
    #    原来这段 `status not in ('draft','pending_approval')` 住在路由层，而批量端点
    #    （`POST /api/psi/sale-orders/batch`）绕过本路由直接调 db ⇒ 那条路径上闸门形同虚设。
    #    对外契约不变：仍是 400 + 中文原因，变的只是判据住在哪里。
    # 🔴 操作人参数：**必须传用户 id，不能传人名**。`sale_orders.operator_id` 存的是用户 id
    #    字符串（v526 销售员行级隔离就是按 id 匹配 owner），原先传 `display_name` 会把归属
    #    写成「张俊峰」，owner 过滤从此对不上 —— 与 `cancel_sale` 同口径。
    r = db.sale_order_reject(oid, str(u.get("id") or ""))
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, "status": "rejected"}


@router.post("/sale-orders/batch-sign")
async def batch_sign(request: Request):
    u = _auth(request)
    d = await request.json()
    ids = d.get("ids", [])
    if not ids:
        raise HTTPException(400, "请选择订单")
    results = []
    for oid in ids:
        o = db.sale_order_get(oid)
        if not o or not _doc_owner_ok(o.get("order"), u):
            results.append({"id": oid, "success": False, "error": "无权限或订单不存在"})
            continue
        r = db.sale_order_sign(oid)
        results.append({"id": oid, "success": "error" not in r, "error": r.get("error", "")})
    return {"results": results}


# ---- Quotations ----
@router.post("/quotations")
async def create_quotation(request: Request):
    u = _auth(request)
    d = await request.json()
    op = _operator_for_role(u, d.get("operator_id", ""))
    qid = db.quotation_create(d.get("customer_id", 0), d.get("items", []), d.get("note", ""), op)
    return {"success": True, "id": qid}


@router.post("/quotations/{qid}/convert")
async def convert_quotation(qid: int, request: Request):
    u = _auth(request)
    d = await request.json()
    oid = db.quotation_convert_to_order(qid, _operator_for_role(u, d.get("operator_id", "")), d.get("idempotency_key"))
    return {"success": True, "sale_order_id": oid}


# ---- Return Orders ----
@router.get("/return-orders")
def list_returns(request: Request, status: str = "returned", page: int = 1, limit: int = 20):
    _auth(request)
    offset = max(0, (page - 1) * limit)
    items = db.return_order_list(status=status, limit=limit, offset=offset)
    return {"success": True, "data": items, "page": page, "limit": limit}


@router.post("/return-orders")
async def create_return(request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    try:
        payload = ReturnOrderCreate(**d)
    except ValidationError as e:
        raise HTTPException(422, detail=pydantic_error_detail(e))
    if not payload.items:
        raise HTTPException(400, "请选择退货商品")
    items = [it.model_dump(exclude_unset=True) for it in payload.items]
    rid = db.return_order_create(
        payload.sale_order_id, items, payload.reason, _operator_for_role(u, payload.operator_id),
        d.get("idempotency_key")
    )
    return {"success": True, "id": rid}


# ============================================================
# v87: RMA Depth — structured reason codes, authorization, disposition, refund
# ============================================================
@router.get("/return-reasons")
def list_return_reasons(request: Request):
    _auth(request)
    return db.return_reason_list()


@router.post("/rma/create")
async def rma_create_endpoint(request: Request):
    u = _auth(request)
    d = await request.json()
    result = db.rma_create(
        d.get("sale_order_id", 0), d.get("items", []),
        d.get("reason_code", ""), d.get("reason_note", ""),
        str(u.get("id", ""))
    )
    if isinstance(result, dict) and "error" in result:
        raise HTTPException(400, result["error"])
    db.audit_log(u.get("display_name") or u.get("username", ""),
        f"创建RMA: {result.get('rma_no','')} {result.get('reason_label','')}", "sales", str(result.get("rma_id","")))
    return result


@router.get("/rma/list")
def rma_list_endpoint(request: Request, limit: int = 100, status: str = ""):
    _auth(request)
    return db.rma_list(limit, status)


@router.post("/rma/{rma_id}/authorize")
async def rma_authorize_endpoint(rma_id: int, request: Request):
    u = _auth(request)
    d = await request.json()
    result = db.rma_authorize(rma_id, d.get("approved", True),
        u.get("display_name") or u.get("username", ""), d.get("auth_note", ""))
    if "error" in result: raise HTTPException(400, result["error"])
    db.audit_log(u.get("display_name") or u.get("username", ""),
        f"{'批准' if d.get('approved',True) else '拒绝'}RMA #{rma_id}", "sales", str(rma_id))
    return result


@router.post("/rma/{rma_id}/disposition")
async def rma_disposition_endpoint(rma_id: int, request: Request):
    u = _auth(request)
    d = await request.json()
    result = db.return_disposition_create(rma_id, d.get("items", []))
    db.audit_log(u.get("display_name") or u.get("username", ""),
        f"RMA #{rma_id} 处置: {len(result.get('details',[]))}项", "sales", str(rma_id))
    return result


@router.post("/rma/{rma_id}/refund")
async def rma_refund_endpoint(rma_id: int, request: Request):
    u = _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    try:
        payload = RmaRefund(**d)
    except ValidationError as e:
        raise HTTPException(422, detail=pydantic_error_detail(e))
    result = db.rma_refund_create(rma_id, payload.amount, payload.method, d.get("idempotency_key"))
    if "error" in result: raise HTTPException(400, result["error"])
    db.audit_log(u.get("display_name") or u.get("username", ""),
        f"RMA #{rma_id} 退款 ¥{result.get('amount',0):,.2f}", "sales", str(rma_id))
    return result
