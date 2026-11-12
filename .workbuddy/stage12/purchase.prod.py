"""
Purchase routes — Bundles, Combo Rules, Opening Balances, Purchase Orders, Supplier Management, Product Variants, Brands, Tax Codes, Shipping Methods
"""

from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel, Field, ConfigDict, ValidationError
from core import _auth, pydantic_error_detail, _doc_owner_ok
import erp_db as db
import logging

router = APIRouter(prefix="/api", tags=["purchase"])

# ---- Pydantic validation models (H1a) ----
class _Base(BaseModel):
    model_config = ConfigDict(extra="allow")

class PurchaseItem(_Base):
    product_id: int = Field(..., gt=0)
    quantity: float = Field(..., gt=0)
    unit_price: float = Field(..., ge=0)
    # 🔴 v409（P2-1，三档单位）：`unit` 以前**不在模型里**，靠 `_Base` 的 `extra="allow"`
    #    "技术上能取到" —— 后果与上面 `note` 那段同源：字段名打错 / 类型不符**零报错**，
    #    只安静落个空单位；而 v409 起「单位」要决定**入库量纲**（按件订 1 还是按袋订 40），
    #    落空就等于静默退回老口径，界面上看不出任何异常。声明后类型不符会立刻 422。
    #    ⚠️ 默认 `""` ⇒ 不传时 `purchase_order_create` 走「空则不加列」⇒ 与改动前逐字一致。
    #    🔴 **不许**让前端传换算比（`base_ratio` / `base_qty`）—— 那是把库存量纲交给浏览器
    #       算术，后端按商品档案**现查现算**（`db/queries/units` 唯一实现）。这里只收单位名。
    unit: str = ""
    # 🔴 v408（P1-2，对标舟谱的行备注）：必须**显式声明**，理由同 `PurchaseOrderCreate`
    #    里 `handler` 那段 —— `_Base` 的 `extra="allow"` 会让它"技术上能取到"，但字段名打错 /
    #    类型不符全都**不报错**，只安静落空值。声明后 `note: 123` 会立刻 422。
    #    ⚠️ 默认 `""` ⇒ 不传时 `model_dump()` 多一个 `note:''`，而下游 `purchase_order_create`
    #       对明细是「**空则不加列**」写法（与批次三列同构）⇒ SQL 与不传时**逐字一致**。
    note: str = ""

class PurchaseOrderCreate(_Base):
    supplier_id: int = Field(..., gt=0)
    warehouse_id: int = Field(1, gt=0)
    items: list[PurchaseItem] = Field(default_factory=list, min_length=1)
    note: str = ""
    # 🔴 v403（2026-10-08）：这两个字段以前**不在模型里**，而 `create_purchase` 却用
    #    `getattr(body, 'expected_date', '')` 去取 ⇒ Pydantic 默认 `extra='ignore'`，
    #    前端传上来的「预计到货日期」被**静默丢弃**（不报错、也不落库）——
    #    这正是本项目反复付学费的「填了等于没填」。声明成字段后才能真的存进去。
    #    两者都默认空串 ⇒ 不传时行为与改动前逐字一致（老前端 / 小程序零影响）。
    expected_date: str = ""
    order_date: str = ""
    # 🔴 v408（P0-5）：这里**必须显式声明**，尽管 `_Base` 有 `extra="allow"`（技术上
    #    `getattr(body, 'handler', '')` 也能取到）。理由与上面 `expected_date` 那段同源：
    #    声明 = 契约。不声明时，字段名打错、大小写不符、类型不符都**不会报错**，
    #    只会安静地落个空值 —— 前端「填了等于没填」而界面上毫无提示。
    #    声明后类型不符会 422（例如 `department_id` 传字符串会立刻被拦下）。
    # ⚠️ 默认值 `""` / `0` ⇒ 不传时行为与改动前逐字一致（旧前端 / 小程序零影响）。
    # `handler` = 经办人，取值域同 `operator_id`（主库 users.id 的字符串）；
    # `department_id` = 部门，引用 `departments.id`，0 = 未选（不是"总部"）。
    handler: str = ""
    department_id: int = 0
    # 🔴 v415（2026-10-09，P2-7）：采购单的**自定义字段值** —— 同样**必须显式声明**，
    #    理由与上面 `expected_date` / `handler` 两段**逐字同源**：`_Base` 虽是
    #    `extra="allow"`，"未声明字段"仍会走 `extra='ignore'` 的静默路径
    #    （`expected_date` 就吃过这个亏：前端传了、Pydantic 丢掉、不报错也不落库）。
    #    声明 = 契约：字段名打错 / 类型不符（传数组）会当场 422，而不是安静地落个空。
    # ⚠️ 默认空 dict ⇒ 不传时行为与改动前**逐字一致**（老前端 / 小程序 / 舟谱导入零影响）。
    # ⚠️ 值本身在 db 层由 `forecast_columns.validate_extra` 校验（key 必须登记过、
    #    number 列必须真的是数字）—— 这里**不重写**一份校验，只负责把它送到 db 层。
    extra: dict = Field(default_factory=dict)
    # 🔴 v417（2026-10-09）：B 语义「保存并审核」= 自己保存自己审核（一步到 confirmed）。
    #    `status` 让前端直接指定建单终态（如 'confirmed'）；不传 ⇒ 走默认阈值判定（原行为）。
    #    `audit_time` 审核时间；不传且 status=='confirmed' 时由 `purchase_order_create`
    #    自动填 now，审核人 = 当前 operator（自己审自己）。
    # ⚠️ 默认空串 ⇒ 不传时行为与改动前**逐字一致**（旧前端 / 小程序 / 舟谱导入零影响）。
    status: str = ""
    audit_time: str = ""

class PartialReceiveItem(_Base):
    product_id: int = Field(..., gt=0)
    quantity: float = Field(..., gt=0)

class PartialReceive(_Base):
    items: list[PartialReceiveItem] = Field(default_factory=list, min_length=1)

class BatchOrder(_Base):
    supplier_id: int = Field(..., gt=0)
    items: list[PurchaseItem] = Field(default_factory=list, min_length=1)
    note: str = ""
    date: str = ""

class BatchCreatePO(_Base):
    orders: list[BatchOrder] = Field(default_factory=list, min_length=1)
    date: str = ""

class SimpleProduct(_Base):
    product_id: int = Field(..., gt=0)
    quantity: float = Field(1, gt=0)
    unit_price: float = Field(0, ge=0)
    note: str = ""

class BatchCreateSimple(_Base):
    supplier_id: int = Field(..., gt=0)
    date: str = ""
    products: list[SimpleProduct] = Field(default_factory=list, min_length=1)

# ---- Purchase Order Approval (wiring to workflow) ----
@router.post("/purchase-orders/{oid}/approve")
def approve_purchase_order(oid: int, request: Request):
    """Approve a purchase order (moves from pending_approval to draft)."""
    # 🔴 v408（P1-7）：`_auth` 的返回值**不能丢** —— 它就是「谁审的」这条留痕的唯一来源。
    #    原先写成裸 `_auth(request)` ⇒ 登录人信息被丢弃 ⇒ 审核人无处可记
    #    ⇒ 列表「审核人」列恒 `—`（静默失效）。与 psi.py 批量端点同一口径。
    # v410（P2-3）：末位 `operator_id` 盖「最后操作」章 —— 与 `auditor_id` 是**两件事**
    #   （首次审核人 vs 本次操作人，更新规则相反），两个都得传，不能省掉一个。
    u = _auth(request)
    r = db.purchase_order_approve(oid, str(u.get("id") or ""), str(u.get("id") or ""))
    return {"success":True, **r} if "error" not in r else HTTPException(400, r["error"])


# ---- Substitutes ----
@router.get("/substitutes/{product_id}")
def substitutes(product_id: int): return db.get_substitutes(product_id)

@router.post("/substitutes")
async def create_substitute(request: Request):
    d = await request.json()
    sid = db.save_substitute(d.get("product_id"),d.get("substitute_id"),d.get("reason",""))
    return {"success":True,"id":sid}

# ---- Purchase Orders ----
@router.post("/purchase-orders/auto-generate")
def auto_generate(request: Request):
    u = _auth(request); r = db.auto_generate_po()
    db.audit_log(u.get('display_name') or u.get('username',''),f"自动生成了{r['created']}笔采购单","purchase")
    return {"success":True,**r}

# ---- Product Suppliers ----
@router.post("/product-suppliers")
async def add_prod_supplier(request: Request):
    d = await request.json()
    sid = db.add_product_supplier(d.get("product_id"),d.get("supplier_id"),d.get("supplier_sku",""),d.get("supplier_price",0))
    return {"success":True,"id":sid}

# ---- Unit Conversions ----
@router.get("/unit-conversions")
def unit_conversions(): return db.get_unit_conversions()

@router.post("/unit-conversions")
async def create_unit_conversion(request: Request):
    d = await request.json()
    uid = db.save_unit_conversion(d.get("product_id"),d.get("from_unit"),d.get("to_unit"),d.get("ratio",1))
    return {"success":True,"id":uid}

# ---- Tax Codes ----
@router.get("/tax-codes")
def tax_codes(): return db.get_tax_codes()

@router.post("/tax-codes")
async def create_tax_code(request: Request):
    d = await request.json()
    tid = db.save_tax_code(d.get("name"),d.get("rate",0),d.get("description",""))
    return {"success":True,"id":tid}

# ---- Shipping Methods ----
@router.get("/shipping-methods")
def shipping_methods(): return db.get_shipping_methods()

@router.post("/shipping-methods")
async def create_shipping(request: Request):
    d = await request.json()
    sid = db.save_shipping_method(d.get("name"),d.get("carrier",""),d.get("base_cost",0))
    return {"success":True,"id":sid}

# ---- Product Variants ----
@router.get("/product-variants/{product_id}")
def product_variants(product_id: int): return db.get_product_variants(product_id)

@router.post("/product-variants")
async def create_variant(request: Request):
    d = await request.json()
    vid = db.save_product_variant(d.get("product_id"),d.get("name"),d.get("sku",""),d.get("price_diff",0))
    return {"success":True,"id":vid}

# ---- Brands ----
@router.get("/brands")
def brands(include_inactive: bool = False): return db.get_brands(include_inactive)

@router.post("/brands")
async def create_brand(request: Request):
    d = await request.json()
    bid = db.save_brand(d.get("name"),d.get("manufacturer",""),d.get("logo_url",""),d.get("website",""),d.get("contact_info",""),d.get("tier",""),d.get("description",""),d.get("credit_code",""))
    return {"success":True,"id":bid}

@router.put("/brands/{bid}")
async def update_brand(bid: int, request: Request):
    d = await request.json()
    db.save_brand_edit(bid, d.get("name"), d.get("manufacturer",""), d.get("website",""), d.get("contact_info",""), d.get("tier",""), d.get("description",""), d.get("credit_code",""), d.get("logo_url",""))
    return {"success": True}


@router.post("/brands/{bid}/toggle")
async def toggle_brand(bid: int, request: Request):
    d = await request.json()
    db.toggle_brand(bid, d.get("is_active", True))
    return {"success": True}


# ---- Brand pending review queue (决策②：导入/连接器未匹配品牌入队待审) ----
@router.get("/brands/pending")
def brand_pending_list(): return db.list_brand_pending()

@router.post("/brands/pending")
async def brand_pending_add(request: Request):
    d = await request.json()
    pid = db.add_brand_pending(d.get("raw_name", ""), d.get("source", ""), int(d.get("ref_count", 1) or 1))
    return {"success": True, "id": pid}

@router.post("/brands/pending/{pid}/resolve")
async def brand_pending_resolve(pid: int, request: Request):
    d = await request.json()
    return db.resolve_brand_pending(pid, d.get("action", ""), d.get("target_name"))


# ---- Check Duplicate ----
@router.get("/check-duplicate")
def check_duplicate(name: str="", phone: str=""): return db.check_duplicate_contact(name, phone)

# ---- Supplier Scorecard ----
@router.get("/supplier-scorecard")
def supplier_scorecard(supplier_id: int=0): return db.get_supplier_scorecard(supplier_id)

# ---- Product Barcodes ----
@router.post("/product-barcodes")
async def add_barcode(request: Request):
    d = await request.json()
    bid = db.add_product_barcode(d.get("product_id"),d.get("barcode"),d.get("barcode_type","ean13"))
    return {"success":True,"id":bid}

@router.get("/product-barcodes/{product_id}")
def list_barcodes(product_id: int): return db.get_product_barcodes(product_id)

# ---- Unit Archive ----
@router.get("/unit-archive")
def unit_archive(): return db.get_unit_archive()

@router.post("/unit-archive")
async def create_unit(request: Request):
    d = await request.json()
    uid = db.save_unit(d.get("name"), d.get("description",""), d.get("unit_type","计数"), d.get("sort_order",0), d.get("conversion_ratio",0), d.get("base_unit",""))
    return {"success":True,"id":uid}

@router.put("/unit-archive/{uid}")
async def update_unit(uid: int, request: Request):
    d = await request.json()
    db.save_unit_edit(uid, d.get("name"), d.get("description",""), d.get("unit_type","计数"), d.get("sort_order",0), d.get("conversion_ratio",0), d.get("base_unit",""))
    return {"success": True}

@router.post("/unit-archive/{uid}/toggle")
async def toggle_unit_route(uid: int, request: Request):
    d = await request.json()
    db.toggle_unit(uid, d.get("is_active", True))
    return {"success": True}

# ---- W1（v855 / 2026-11-12）：商品档案主数据子表 CRUD 端点（纯新增） ----
@router.delete("/product-barcodes/{barcode_id}")
def delete_barcode(barcode_id: int):
    db.delete_product_barcode(barcode_id)
    return {"success": True}

@router.get("/product-suppliers/{product_id}")
def list_product_suppliers(product_id: int): return db.get_product_suppliers(product_id)

@router.post("/product-suppliers")
async def add_product_supplier_route(request: Request):
    d = await request.json()
    sid = db.add_product_supplier(d.get("product_id"), d.get("supplier_id"), d.get("supplier_sku",""), d.get("supplier_price",0))
    return {"success": True, "id": sid}

@router.delete("/product-suppliers/{rec_id}")
def delete_product_supplier_route(rec_id: int):
    db.delete_product_supplier(rec_id)
    return {"success": True}

@router.get("/unit-conversions")
def unit_conversions(): return {"success": True, "data": db.get_unit_conversions()}

@router.post("/unit-conversions")
async def add_unit_conversion_route(request: Request):
    d = await request.json()
    uid = db.save_unit_conversion(d.get("product_id"), d.get("from_unit",""), d.get("to_unit",""), d.get("ratio",1))
    return {"success": True, "id": uid}

@router.delete("/unit-conversions/{conv_id}")
def delete_unit_conversion_route(conv_id: int):
    db.delete_unit_conversion(conv_id)
    return {"success": True}

@router.get("/warehouse-reorder-points/{product_id}")
def list_reorder_points(product_id: int): return {"success": True, "data": db.get_warehouse_reorder_points(product_id)}

@router.post("/warehouse-reorder-points")
async def set_reorder_point_route(request: Request):
    d = await request.json()
    db.set_warehouse_reorder_point(d.get("product_id"), d.get("warehouse_id",1), d.get("reorder_point",0), d.get("safety_stock",0))
    return {"success": True}

# ---- Product Categories ----
@router.get("/product-categories")
def product_categories(request: Request): _auth(request); return db.get_category_with_counts()

@router.post("/product-categories")
async def create_category(request: Request):
    u = _auth(request)
    d = await request.json()
    cid = db.save_product_category(d.get("name"), d.get("parent_id", 0))
    return {"success": True, "id": cid}

@router.put("/product-categories/{cid}")
async def update_category(cid: int, request: Request):
    d = await request.json()
    db.save_category_edit(cid, d.get("name"), d.get("parent_id", 0))
    return {"success": True}

@router.post("/product-categories/{cid}/toggle")
async def toggle_category(cid: int, request: Request):
    d = await request.json()
    db.toggle_category(cid, d.get("is_active", True))
    return {"success": True}

@router.put("/product-categories/{cid}/rename")
async def rename_category(cid: int, request: Request):
    d = await request.json()
    return db.rename_category(cid, d.get("name", ""))

@router.post("/product-categories/merge")
async def merge_categories(request: Request):
    d = await request.json()
    return db.merge_categories(d.get("source_id", 0), d.get("target_id", 0))

@router.delete("/product-categories/{cid}")
async def delete_category(cid: int, request: Request):
    d = await request.json()
    return db.delete_category_safe(cid, d.get("reassign_to", 0))

# ---- Opening Balances ----
@router.post("/opening-balances")
async def save_opening(request: Request):
    d = await request.json(); db.save_opening_balance(d.get("balance_type"),d.get("contact_id",0),d.get("amount",0),d.get("ref_no",""),d.get("date",""))
    return {"success":True}

@router.post("/opening-balances/inventory")
async def save_inv_opening(request: Request):
    d = await request.json(); db.save_inventory_opening(d.get("product_id"),d.get("quantity",0),d.get("cost_price",0))
    return {"success":True}

@router.post("/opening-balances/account")
async def save_acct_opening(request: Request):
    d = await request.json(); db.save_account_opening(d.get("account_code"),d.get("debit",0),d.get("credit",0))
    return {"success":True}

@router.get("/opening-balances")
def list_openings(btype: str="", limit: int=100): return db.get_opening_balances(btype,limit)

# v107.28: 档案管理「期初录入」路径式提交 (/opening-balances/{btype}) — 前端 import-wizard
# showOpeningBalance 走 ar/ap/pre-ar/pre-ap/cashflow; inventory/account 有专门路由, 此处拦截防误入。
@router.post("/opening-balances/{btype}")
async def save_opening_by_type(btype: str, request: Request):
    if btype in ("inventory", "account"):
        raise HTTPException(404, "库存/科目期初请使用专用接口")
    if btype not in ("ar", "ap", "pre-ar", "pre-ap", "cashflow"):
        raise HTTPException(400, f"不支持的期初类型: {btype}")
    d = await request.json()
    db.save_opening_balance(btype, d.get("contact_id", 0), d.get("amount", 0), d.get("ref_no", "") or d.get("note", ""), d.get("date", ""))
    return {"success": True}

# ---- Combo Rules ----
@router.get("/combo-rules")
def combo_rules(): return db.get_combo_rules()

@router.post("/combo-rules")
async def create_combo(request: Request):
    d = await request.json()
    rid = db.save_combo_rule(d.get("name"),d.get("rule_type","bundle"),d.get("items",[]),d.get("gifts",[]),d.get("discount_pct",0),d.get("description",""))
    return {"success":True,"id":rid}

# ---- Bundles ----
@router.get("/bundles")
def list_bundles(): return db.get_bundles()

@router.post("/bundles")
async def create_bundle(request: Request):
    d = await request.json()
    bid = db.bundle_create(d.get("name"),d.get("product_ids",[]),d.get("quantities",[]),d.get("bundle_price",0))
    return {"success":True,"id":bid}

# ---- Supplier Prices ----
@router.get("/supplier-prices")
def supplier_prices(product_name: str=""): return db.get_supplier_prices(product_name)

# ---- Supplier Ratings ----
@router.post("/supplier-ratings")
async def rate_supplier(request: Request):
    d = await request.json()
    rid = db.rate_supplier(d.get("supplier_id"),d.get("price_rating",3),d.get("delivery_rating",3),d.get("quality_rating",3),d.get("note",""))
    return {"success":True,"id":rid}

@router.get("/supplier-ratings")
def list_ratings(supplier_id: int=0): return db.get_supplier_ratings(supplier_id)

# ---- Volume Discounts ----
@router.get("/volume-discounts")
def volume_discounts(product_id: int=0): return db.get_volume_discounts(product_id)

@router.post("/volume-discounts")
async def create_discount(request: Request):
    d = await request.json()
    did = db.save_volume_discount(d.get("product_id",0),d.get("min_qty"),d.get("discount_pct",0))
    return {"success":True,"id":did}

# ---- Purchase Orders (CRUD) ----
@router.post("/purchase-orders")
async def create_purchase(request: Request):
    _auth(request)
    try:
        d = await request.json()
        body = PurchaseOrderCreate(**d)
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    items = [it.model_dump() for it in body.items]
    if not items: raise HTTPException(400, "请选择商品")
    # v403：落 `source='manual'`（界面手动建单）。进销存 `/api/psi/purchase-orders` 委派的正是
    # 本函数 ⇒ 新前端建的每一张单都会带来源；舟谱导入走 `zhoupu_documents.py`（`source='zhoupu'`）。
    # 为什么要区分：生产 79 张舟谱导入单**只有表头没有明细**，界面要靠来源如实解释
    # 「这单为什么没有订单数量」，而不是让用户以为系统丢了数据。
    # v415（P2-7）自定义字段：**必须显式透传** —— 不透传 = 薄壳静默丢弃 = 前端"填了没生效"。
    #   🔴 校验的唯一实现在 db 层（`forecast_columns.validate_extra`），这里不重写一份。
    #   ⚠️ 但 db 层抛的是 `ValueError`，**不接住就变成 500「服务器错误」** ——
    #      而它其实是「字段没登记 / 该填数字」这类**用户自己能改**的输入问题
    #      ⇒ 必须回 400 + 人话。顺带把既有的 `商品不存在`（原先也是 500）一并修正。
    #      （v414 记的是同一个坑的另一面：`return` 一个 HTTPException 不会被当错误。）
    try:
        r = db.purchase_order_create(body.supplier_id, items, body.warehouse_id, body.note, str(_auth(request).get("id","")), getattr(body, 'expected_date', '') or '', order_date=getattr(body, 'order_date', '') or '', source='manual',
                                     handler=getattr(body, 'handler', '') or '',
                                     department_id=getattr(body, 'department_id', 0) or 0,
                                     extra=getattr(body, 'extra', None) or None,
                                     # v417：B 语义「保存并审核」—— 前端传 `status='confirmed'` 即一步建为已审核，
                                     # `audit_time` 不传时由 db 层在 confirmed 时自动填 now（审核人=operator）。
                                     status=getattr(body, 'status', '') or '',
                                     audit_time=getattr(body, 'audit_time', '') or '')
    except ValueError as e:
        raise HTTPException(400, str(e))
    # Trigger workflow if total exceeds threshold
    try:
        total = sum(float(it.get('quantity',0)) * float(it.get('unit_price',0)) for it in items)
        if total >= 5000:
            db.doc_submit_for_approval("purchase_order", r.get('order_id'), total)
    except Exception as e:
        logging.getLogger("hergent").debug(f"optional step failed: {e}")
    return {"success":True, **r}


def create_from_forecast_advice(payload: dict, user: dict) -> dict:
    """A2 L1: 审核中心批准 forecast_purchase 后回调.

    payload 期望字段:
      supplier_id, warehouse_id, items: [{product_id, quantity, unit_price}],
      note (可选), ref_advice_id (forecast 的预测 id, 可选)
    """
    supplier_id = int(payload.get("supplier_id", 0))
    warehouse_id = int(payload.get("warehouse_id", 0))
    items = payload.get("items") or []
    if not supplier_id:
        raise ValueError("缺少 supplier_id")
    if not items:
        raise ValueError("缺少 items")
    note = payload.get("note", "") + (f"\n[来源] AI 预测建议 #{payload.get('ref_advice_id','')}" if payload.get("ref_advice_id") else "")
    operator = str(user.get("id") or user.get("username") or "")
    r = db.purchase_order_create(supplier_id, items, warehouse_id, note, operator)
    return {"id": r.get("order_id") or r.get("id") or 0, "raw": r}

@router.get("/purchase-orders")
def list_purchases(status: str="", supplier_id: int=0, date_from: str="", date_to: str="", limit: int=100, offset: int=0,
                   keyword: str="", warehouse_id: int=0, creator: str="", only_marked: bool=False,
                   exclude_status: str="", source: str="", print_state: str="",
                   product_keyword: str="", returnable: bool=False,
                   department_id: int=0, handler: str="", auditor: str="", mark: str="",
                   order_by: str="", order_dir: str=""):
    """采购单列表。v403 追加 5 个**可选**筛选（`keyword/warehouse_id/creator/only_marked/
    exclude_status`），全部默认空 = 不筛 ⇒ 老前端与既有调用方零影响。
    v408（P1-3）再追加 3 个（`source` / `print_state` / `product_keyword`），同样默认空。
    v414（P2-6）再追加 `returnable`（默认 `False` = 不筛）：只看**进过货**的单
    （`status IN ('received','partial','returned')`），供退货建单页选原单用。

    v470 追加 `order_by` / `order_dir`（默认空 = 不排 ⇒ 回落 `po.id DESC`，与旧行为一致）：
    **服务端排序**，键走 `purchases._PO_ORDER_SQL` 白名单（非法键回落 `po.id`，防注入）。
    🔴 本列表是服务端分页（`LIMIT/OFFSET`），排序**只能**在 SQL 里做 —— 前端对当前页重排
       只会把 20 行内部换个次序，翻页即散架。

    响应同时在 `{orders,total}` 之上追加 `counts`（状态页签计数）与 `summary`（底部合计行）。
    ⚠️ 新增参数必须在这里**显式接收并透传**：进销存 `/api/psi/purchase-orders` 是委派本函数的
    （薄壳纪律 1），不在这里开口子，薄壳那侧的筛选参数会被 FastAPI 当成「多余的查询参数」
    **静默丢弃** —— 界面看着有筛选框、点了没反应。
    """
    return db.purchase_order_list(status, supplier_id, date_from, date_to, limit, offset,
                                  keyword=keyword, warehouse_id=warehouse_id, creator=creator,
                                  only_marked=only_marked, exclude_status=exclude_status,
                                  source=source, print_state=print_state,
                                  product_keyword=product_keyword, returnable=returnable,
                                  department_id=department_id, handler=handler, auditor=auditor, mark=mark,
                                  order_by=order_by, order_dir=order_dir)

@router.get("/purchase-orders/{oid}")
def get_purchase(oid: int, request: Request):
    u = _auth(request)
    r = db.purchase_order_get(oid)
    if not r: raise HTTPException(404, "订单不存在")
    # G7: sales 角色只能读自己创建的采购单（operator_id 存的是创建人 id）
    if not _doc_owner_ok(r.get("order"), u):
        raise HTTPException(404, "订单不存在")
    return r

@router.put("/purchase-orders/{oid}/header")
async def update_purchase_header(oid: int, request: Request):
    """v452-followup（O10）／v453（R5）：行内编辑采购单头部的**安全字段**。

    闸门（与 confirm 同族，但更宽）：仅 `_auth` + `_doc_owner_ok`，**不限制单据状态** ——
    因为只改描述性与归属类列（note / expected_date / handler / department_id /
    order_date），不影响账本 / 库存 / 应付，已确认 / 已入库单也能改
    （这正是 O10「详情页行内编辑」能在 confirmed 单上生效的后端依据）。
    模块归属：路径命中 `/api/purchase-orders` ⇒ 中间件映射为 `buying`
    （见 server.py `_PATH_MODULE_MAP`），故持有 `buying` 的角色均可调用；
    前端侧用 `canWrite`（= canDo('inventory','create')）收口按钮可见性，只让老板 / 管理员 / 会计看到入口。
    🔴 薄壳纪律：允许写哪几列、每列校验与闸门全在 `db.purchase_order_update_header`
       （含「已入库单不许改成另一个仓库」这条状态硬闸门）；这里只做白名单式取参与转交，
       任何想顺带改行项目 / 金额 / 供应商的请求都会被忽略。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体必须是对象")
    _keys = ("note", "expected_date", "handler", "department_id", "warehouse_id", "order_date")
    _got = {k: d.get(k) for k in _keys if d.get(k) is not None}
    if not _got:
        raise HTTPException(
            400, "至少要传以下之一：note / expected_date / handler / department_id / "
                 "warehouse_id / order_date")
    r = db.purchase_order_update_header(oid, **_got)
    if "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **r}

@router.post("/purchase-orders/{oid}/confirm")
def confirm_purchase(oid: int, request: Request):
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    r = db.purchase_order_confirm(oid, str(u.get("id") or ""))  # v410：盖「最后操作」章
    return {"success":True, **r} if "error" not in r else HTTPException(400, r["error"])

@router.post("/purchase-orders/{oid}/partial-receive")
async def partial_receive_purchase(oid: int, request: Request):
    """Partially receive items. Body: {items: [{product_id, quantity}, ...]}"""
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        d = await request.json()
        body = PartialReceive(**d)
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    r = db.purchase_order_partial_receive(oid, [it.model_dump() for it in body.items],
                                          str(u.get("id") or ""))  # v410：盖「最后操作」章
    return {"success": True, **r} if "error" not in r else HTTPException(400, r["error"])

@router.get("/supplier-price-comparison")
def supplier_price_comparison(q: str = ""):
    """Get supplier prices for products matching query, for purchase form display"""
    return db.get_supplier_price_comparison(q)

@router.post("/purchase-orders/batch-create")
async def batch_create_purchase_orders(request: Request):
    """Batch create purchase orders for trade fair / bulk ordering. Body: {orders: [{supplier_id, items: [{product_id, quantity, unit_price}], note}]}"""
    _auth(request)
    try:
        d = await request.json()
        body = BatchCreatePO(**d)
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    orders = [o.model_dump() for o in body.orders]
    if not orders: return {"success": False, "error": "请至少添加一个订单"}
    created = []
    for order in orders:
        items = order.get("items", [])
        if not items: continue
        total = sum(it.get("quantity", 0) * it.get("unit_price", 0) for it in items)
        with db.get_db() as conn:
            no = db._gen_no("PO") if hasattr(db, '_gen_no') else "PO" + __import__('datetime').datetime.now().strftime("%Y%m%d%H%M%S")
            conn.execute("INSERT INTO purchase_orders (order_no,supplier_id,total_amount,status,order_date,note) VALUES (?,?,?,?,?,?)",
                (no, order.get("supplier_id", 0), total, "draft", body.date, order.get("note", "")))
            oid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            for it in items:
                p = conn.execute("SELECT id,name,purchase_price FROM products WHERE id=?", (it["product_id"],)).fetchone()
                conn.execute("INSERT INTO purchase_order_items (order_id,product_id,product_name,quantity,unit_price,amount) VALUES (?,?,?,?,?,?)",
                    (oid, it["product_id"], p[1] if p else "", it["quantity"], it["unit_price"], it["quantity"] * it["unit_price"]))
            conn.commit()
            created.append({"order_id": oid, "order_no": no, "total": total})
    return {"success": True, "created": len(created), "orders": created}

@router.post("/purchase-orders/batch-create-simple")
async def batch_create_simple(request: Request):
    """Super simple batch: one supplier + multiple products. Body: {supplier_id, date, products: [{product_id, quantity, note?}]}"""
    _auth(request)
    try:
        d = await request.json()
        body = BatchCreateSimple(**d)
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    items = [it.model_dump() for it in body.products]
    if not items: return {"success": False, "error": "请添加商品"}
    created = []
    supplier_id = body.supplier_id
    date_str = body.date
    for item in items:
        pid = item["product_id"]
        qty = item.get("quantity", 1)
        p = None
        with db.get_db() as conn:
            p = conn.execute("SELECT name,purchase_price FROM products WHERE id=?", (pid,)).fetchone()
        if not p: continue
        price = item.get("unit_price") or p[1] or 0
        with db.get_db() as conn:
            no = db._gen_no("PO") if hasattr(db, '_gen_no') else "PO" + __import__('datetime').datetime.now().strftime("%Y%m%d%H%M%S") + "_" + str(pid)
            conn.execute("INSERT INTO purchase_orders (order_no,supplier_id,total_amount,status,order_date,note) VALUES (?,?,?,?,?,?)",
                (no, supplier_id, qty * price, "draft", date_str, item.get("note", "")))
            oid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute("INSERT INTO purchase_order_items (order_id,product_id,product_name,quantity,unit_price,amount) VALUES (?,?,?,?,?,?)",
                (oid, pid, p[0], qty, price, qty * price))
            conn.commit()
            created.append({"order_id": oid, "order_no": no, "product": p[0], "qty": qty})
    return {"success": True, "created": len(created), "orders": created}
