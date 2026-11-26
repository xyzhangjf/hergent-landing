"""
PSI Router — 进销存（老板自研新能力，先自用后卖）

v380（2026-10-06）脚手架 → **v391 薄壳（计划批次 4）**

────────────────────────────────────────────────────────────────
门禁（不在本文件里判）
────────────────────────────────────────────────────────────────
`/api/psi` → 模块 `inventory`，由 `server.py::rbac_middleware` 按 `_PATH_MODULE_MAP`
在最外层统一裁决。`_DEFAULT_PERMS` 里只有 `boss`/`admin` 持有 `inventory`，
其余角色未登记 ⇒ 一律 403 `MODULE_DENIED`；未登录 ⇒ 401。

🔴 **为什么要走 `/api/psi` 而不是直接复用 `/api/purchase-orders` 等既有端点**（这是整个
   进销存闸门成立的前提）：`/api/purchase-orders` 归 `buying`、`/api/sale-orders` 归 `sales`、
   `/api/inventory` 归 `stock` —— 这三个模块业务员/会计/导购/司机都持有。直接复用等于
   **把 v380 的闸门当场作废**。

────────────────────────────────────────────────────────────────
薄壳三条纪律（计划文档 §六；每加一个端点都要过一遍）
────────────────────────────────────────────────────────────────
1. **不复制业务规则**。写路径一律**委派既有 handler**（`routers.purchase` / `routers.sales`
   里那些同名函数），而不是自己调 `db.*` 再抄一遍信用校验/审批阈值/促销/批次留痕。
   ⚠️ 为什么必须委派 handler 而不是 `db.*`：**信用额度校验根本不在 `db.sale_order_create` 里**
      （在 `routers/sales.py::create_sale` 体内，第 99-115 行）。薄壳若直连 `db.sale_order_create`
      就会**静默丢掉信用管控** —— 界面看着正常、余额随便超。同一份规则出现第二个实现即缺陷。
   · 只读投影（`/stock`、`/stock/summary`、`/stock/by-product`）是唯一例外：既有
     `inventory_query` 不支持跨仓聚合、也不支持按到期日排序、更不支持「按商品 id 集合聚合」。
     但**「可售批次」条件与效期档位阈值仍从 `db.queries.inventory` 导入常量**
     （`SALEABLE_BATCH_COND` / `EXPIRY_*_DAYS`），不重写一遍 —— 阈值改了必须一起变。
   🔴 **第二个例外（唯一一个「不能委派」的端点）**：`/purchase-orders/{oid}/receive`。
      既有 `routers/purchase.py::partial_receive_purchase` 本身**是坏的**（它调的
      `db.purchase_order_partial_receive` 在 `erp_db` 顶层不存在 ⇒ AttributeError 500）。
      委派它 = 把 500 原样搬进进销存；所以该端点改为**直连真函数**，其余语义与既有 handler 逐行对齐。
      ⚠️ 这是「委派」纪律的必要例外：**先验证被委派的对象真的可达，再委派**。
2. **不新增表、不改既有表结构**。
3. **失败必须显式** —— 区分「真没有」与「参数没传对」。恒空恒 0 且零报错 = 静默失效。

────────────────────────────────────────────────────────────────
端点清单（52 个路径 / 64 个方法；`grep -cE '^@router[.]'` 实测 **64**，随增删同步更新）
────────────────────────────────────────────────────────────────
读：`meta` · `refs` · `stock` · `stock/by-product` · `stock/summary` · `stock/expiring`
采购：`purchase-orders`(list) · `purchase-orders/batch`(批量操作) · `purchase-orders/{id}/print`(打印计数)
      · `purchase-orders`(create) · `purchase-orders/{id}`(get) · `.../confirm` · `.../receive`
      · `purchase-orders/{id}/payments`(GET 货款) · `purchase-orders/{id}/inbound`(GET 入库单)
      · `purchase-orders/{id}/payments`(POST 登记付款)   ← v404
      · `purchase-orders/{id}/logs`(GET 查看日志；`?product_id=` 行级) ← v408 / P1-6
      · `purchase-orders/{id}/neighbors`(GET 上一条/下一条) ← v408 P1-5
      · `purchase-orders/{id}/attachments`(GET 列表 / POST 上传) ← v408 P1-8
      · `purchase-orders/{id}/attachments/{aid}`(DELETE 删除) ← v408 P1-8
      · `purchase-orders/{id}/attachments/{aid}/download`(GET 下载) ← v408 P1-8
结算：`purchase-settlements`(GET 列表 / POST 新建) · `purchase-settlements/candidates`(GET 候选单据)
      · `purchase-settlements/{sid}`(GET 详情) · `.../items`(POST 加单据) · `.../items/{iid}`(DELETE)
      · `.../adjust`(POST 其它调整) · `.../confirm`(POST 确认) · `.../void`(POST 作废) ← v408 P1-9
销售：`sale-orders`(list) · `sale-orders`(create) · `sale-orders/{id}`(get)
      · `.../deliver` · `.../sign`
      · `sale-orders/batch`(POST 批量操作：发货/签收/取消/拒绝) ← v532
      · `sale-orders/{id}/return-preview`(GET 可退预览) ← v441
      · `sale-orders/{id}/return`(POST 落退货单，**挂原单**)  ← v441
退货：`sale-return-orders`(POST 落退货单，**不挂原单**)      ← v449
      · `purchase-return-orders`(POST 落退货单，**不挂原单**) ← v449
      · `purchase-return-orders/{id}/attachments`(GET 列表 / POST 上传) ← v450
      · `purchase-return-orders/{id}/attachments/{aid}`(DELETE 删除)     ← v450
      · `purchase-return-orders/{id}/attachments/{aid}/download`(GET 下载) ← v450
      · `purchase-return-orders`(GET 列表，含**草稿/独立退货**，status 过滤) ← v451
      · `purchase-return-orders/{rid}/approve`(POST 审核草稿 = 过账)         ← v451
调拨：`transfer-orders`(GET 列表 / POST 建单，**真双仓**) · `transfer-orders/{tid}/complete`(POST 过账) ← v449
      · `transfer-orders/batch`(POST 批量过账) ← v532

v403（2026-10-08，采购订单重塑）追加 2 个端点（批量操作 / 打印计数），并把列表端点扩展为
「筛选 + 聚合列 + 状态计数 + 底部合计」。同时给 `/api/purchase-orders`（委派源）开了同样的口子。
v404（2026-10-08，采购单**详情页三 tab**）再追加 3 个端点（货款 GET / 货款 POST / 入库单 GET）。
v408（2026-10-08，对标舟谱「查看日志」）追加 1 个端点（logs GET）。⚠️ 它同样是**派生视图**
（合并 `purchase_orders` 自身时间戳 + `batch_trace` + `cash_flow` + `purchase_returns`），
**不新增表** —— 与纪律 2 一致；`audit_logs` / `inventory_logs` 为何**不能**用，见
`db.queries.purchases.purchase_order_logs` 的 docstring（那里有一个「假命中」陷阱）。
v408（2026-10-08，P1-1 开单页库存列）追加 1 个端点（`stock/by-product`）。⚠️ 它是**只读投影**
的第三个成员（见纪律 1 的例外清单），**不新增表**；口径 = 「页面所选仓库」的**可用/实际**
库存，为什么它与舟谱的"可用"不是一回事，写在端点自己的 docstring 里。
v408（2026-10-08，P1-5 详情页上一条/下一条）再追加 1 个端点（`neighbors` GET）。
⚠️ 它是**只读投影**的第四个成员，**不新增表**；「相邻」的**口径只有一条 = 全库 `id DESC`**，
为什么**不**跟随列表筛选（以及界面为什么必须把口径写出来），见
`db.queries.purchases.purchase_order_neighbors` 的 docstring。
v408（2026-10-08，P1-6 明细行「历史」）**不新增端点** —— 给已有的 `.../logs` 加了查询参数
`?product_id=`（行级过滤）。⚠️ 与 P0-4 **同一个函数**（`product_ids` 字段 + 过滤），
没有第二份实现；「行级能挂哪些事件 / 为什么整单事件不出现」写在那个函数的 docstring 里。
v408（2026-10-08，P1-8 采购单附件）追加 4 个端点（列表 / 上传 / 删除 / 下载）。
⚠️ **不新增表、不新增落盘实现**：复用既有的 `attachments` 表与 `db.attachment_create` /
   `get_attachments` / `attachment_get_one` / `attachment_delete`；内容校验复用
   `upload_security.validate_attachment_upload`（**按文件头嗅探**，不信客户端给的扩展名）。
   🔴 与既有通用端点 `/api/attachments` 的区别**只有一个**：那套**只做 `_auth`、不校验归属**
      ⇒ 任意登录用户传别人的 `ref_id` 就能列/下/删别人的附件。采购单这里全部加
      `_doc_owner_ok`（与 `.../logs`、`.../neighbors` 同一条护栏）。
   ⚠️ 下载**不走** `/uploads/...` 静态 URL：nginx 根本没挂这个 location（`hergent-erp` 只
      挂了 `/static/`），那个 URL 是打不开的；这里按 aid 走鉴权端点返回文件。
v408（2026-10-08，P1-7 审核人）**不新增端点**，见 `db.queries.purchases.purchase_order_approve`。
v408（2026-10-09，P1-9 采购结算单）追加 9 个端点，并**新增两张表**
   （`purchase_settlements` / `purchase_settlement_items`）。
   ⚠️ 这是本文件**第一个真实体**（此前全是只读投影或复用既有表）—— 因为
      `ap_invoices`（发票）/ `receivables`（应付台账）/ `payment_batches`（付款批次）
      三个都不是「结算单」，语义边界写在 `db/queries/purchases.py` 的本段注释里。
   🔴 **结算单不碰钱**：只到「已确认」，付款仍走 `.../payments`（POST）。
   ⚠️ `/purchase-settlements/candidates` **必须**注册在 `/purchase-settlements/{sid}` **之前**：
      两者**同段数、同方法（GET）** —— 反序会被 `{sid}` 吃掉。
v441（2026-10-10，销售退货）追加 2 个端点（可退预览 GET / 落退货单 POST），
   镜像 v414 的采购退货那两条。⚠️ **不新增表**：复用既有 `return_orders` /
   `return_order_items` 与 `db.queries.sales.return_order_create`（纪律 2）。
   🔴 上限校验（`quantity ≤ 已发货 − 已退`）落在**端点层**、不进
      `return_order_create` —— 那条函数还被旧端点 `/api/return-orders` 与 RMA
      disposition 共用，改判据会波及它们。
v443（2026-10-10）**不新增端点** —— 给 `sale-orders`(list) 补一个 `?limit=` 透传。
   🔴 修的是**静默失效**：该端点原先不声明 `limit`，FastAPI 对未声明的 query 参数
      静默忽略 ⇒ `?limit=300` 被丢掉、恒回 `db.sale_order_list` 的默认 100 行。
      受害两处：前端退货页候选集 `RET_PICK_LIMIT = 300` 是死参数；
      `hergent-mobile` 「配送路线」页请求 `limit=10` 却拿到 100 条。
   ✅ 改在 `routers/sales.py::list_sale`（本端点是**委派**它的，B1 数据隔离就在那函数体内，
      绕开委派直连 db = 把规则抄成两份）。默认 100 = 原先实际行为 ⇒ 不传参逐字不变。
   ⚠️ 同一处把 `order_type` 由**位置传参**改为**关键字**（原先按第 8 位传，
      签名中间插一个参数就会静默错位）。
⚠️ 以上各条**一个既有端点的行为都没改**（`?product_id=` 缺省 0 = 与之前逐字相同）。
⚠️ **路由注册顺序**（v317 的教训：同路径**先注册者胜**）：
   · `/purchase-orders/batch` 与 `/purchase-orders/{oid}` **段数相同**，靠**方法**区分
     （POST vs GET）⇒ 本例不冲突；
   · 但两者都**注册在** `/purchase-orders/{oid}` **之前**，是刻意的双保险；
   · 以后若再加「与 `{oid}` 同段数、同方法」的字面量路径（例如 `POST /purchase-orders/export`），
     **必须**挪到 `{oid}` 之前，否则会被 `{oid}` 吃掉（`{oid}: int` 解析失败 ⇒ 422，
     表现为「新端点 404/422、老的照常」）。
"""
from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import FileResponse          # v408（P1-8）附件下载
from pydantic import BaseModel, ValidationError
import base64                                       # v408（P1-8）附件：校验后的字节回编 base64 交给数据层
import logging
import os

from core import _auth, pydantic_error_detail, _doc_owner_ok
import erp_db as db

# 🔴 v403：临时把库上下文切到**主库**读 `users`（创建人姓名）。`users` 属于
#    `_TENANT_COL_SYNC_SKIP`（主库专属，租户库里的同名表是历史克隆残留），
#    详见 `_creator_names` 的说明。`tenant_scope(None)` 退出时自动恢复原租户上下文。
#    ⚠️ `get_db` 是 **v408** 为「部门名解析」加的：`departments` 是**租户自己的**表
#    （与 `users` 相反），必须读**当前租户上下文**的那一份，不能切主库。
from db.connection import tenant_scope, get_db, get_tenant_context

# 🔴 委派既有 handler —— 见纪律 1。这两个模块只依赖 `core` / `erp_db`，与本文件无循环。
#    ⚠️ 注意 `partial_receive_purchase` **不在**下面这组里：它内部调的是
#       `db.purchase_order_partial_receive`，而那个名字在 `erp_db` 顶层**不存在**（AST 实测）
#       ⇒ 委派它 = 把既有 500 原样搬进来。本文件改成直连真函数（见 `/purchase-orders/{oid}/receive`）。
from routers.purchase import (
    create_purchase as _legacy_create_purchase,
    list_purchases as _legacy_list_purchases,
    get_purchase as _legacy_get_purchase,
    confirm_purchase as _legacy_confirm_purchase,
    PartialReceive as _PartialReceiveModel,
)
from routers.sales import (
    create_sale as _legacy_create_sale,
    list_sale as _legacy_list_sale,
    get_sale as _legacy_get_sale,
    deliver_sale as _legacy_deliver_sale,
    sign_sale as _legacy_sign_sale,
    customer_credit_status as _legacy_credit_status,
)

# 🔴 分批到货：`routers/purchase.py` 用的是坏路径，这里直接用**存在**的真函数
from db.queries.purchases import purchase_order_partial_receive as _db_partial_receive

# v403 批量操作原语（都是数据层单动作函数，薄壳只做**编排 + 逐单回报**，不重写业务判据）
from db.queries.purchases import (
    purchase_order_approve as _db_po_approve,
    purchase_order_unapprove as _db_po_unapprove,
    purchase_order_cancel as _db_po_cancel,
    purchase_order_mark as _db_po_mark,
    purchase_order_bump_print as _db_po_bump_print,
    purchase_order_append_note as _db_po_append_note,
    purchase_order_update as _db_po_update,        # P1-4 编辑已存采购单
    purchase_order_issue as _db_po_issue,          # v481（P2-②）审核并发单
)

# v532 销售单批量操作原语 —— 与上面采购那组同口径：**数据层单动作函数**。
#   ⚠️ 为什么这里委派 `db.queries.sales` 而不是 `routers.sales` 里的同名 handler：
#      · 那些 handler（`deliver_sale` / `sign_sale` / `cancel_sale` / `reject_sale`）是
#        **单张端点**，内部先做 `_doc_owner_ok` 归属校验再调数据层，命中就 `raise` 4xx；
#      · 批量端点要的是「一张失败不带塌整批」⇒ 必须能**接住**失败而不是让它变成异常，
#        所以直接调数据层、让「业务拒绝」以 `error` 键的形式回到端点手里（与采购批量一致）。
#      · 代价是归属校验不在数据层这一跳上 ⇒ **本端点必须自己补一次**（v532b 加的，
#        见 `psi_batch_sale_orders` 循环体里的 `_doc_owner_ok`）。
#        🔴 v532 这里原本写的是「`/api/psi` 前缀按 `inventory` 模块裁决，本来就只对老板/
#        管理员开放」—— **这个假设是错的**，实测出来的越权洞就在这：销售员的"开门"正是
#        老板在权限页勾 `inventory` 模块实现的 ⇒ 勾了模块的销售员能直接调批量端点，
#        传别人的单 id 就能批量取消/出库别人的单。列表只对本人可见 ≠ 接口拦得住。
from db.queries.sales import (
    sale_order_deliver as _db_so_deliver,
    sale_order_sign as _db_so_sign,
    sale_order_cancel as _db_so_cancel,
    sale_order_reject as _db_so_reject,
)

# v404：采购单详情页「货款 / 入库单」两个 tab。三个都是**新函数**，不重写任何既有逻辑：
#   · `purchase_order_payments` / `purchase_order_inbound` —— 只读派生视图
#   · `purchase_payment_create` —— 付款登记。🔴 **刻意不走 `finance.payment_create`**，
#     原因写在那个函数的 docstring 里（`ref_id` 语义是 `receivables.id` 不是单据号，
#     传采购单 id 会改到另一张应收行且零报错）。
from db.queries.purchases import (
    purchase_order_payments as _db_po_payments,
    purchase_payment_create as _db_po_payment_create,
    purchase_order_inbound as _db_po_inbound,
    purchase_order_logs as _db_po_logs,          # v408（P0-4）查看日志派生视图
    purchase_order_neighbors as _db_po_neighbors,  # v408（P1-5）上一条/下一条派生视图
    supplier_balance as _db_supplier_balance,       # P1-1 供应商应付/预付余额
)

# v409（P2-1）单位换算 —— **唯一实现**，端点层只调用不重算。
from db.queries.units import (
    unit_options as _unit_options,
    conversion_text as _conv_text,
)

# v408（P1-9）采购结算单 —— 全新实体（不是 `ap_invoices` 发票、不是 `receivables` 应付台账、
# 也不是 `payment_batches` 付款批次）。语义边界见 `db/queries/purchases.py` 的本段注释。
from db.queries.purchases import (
    purchase_settlement_create as _db_ps_create,
    purchase_settlement_list as _db_ps_list,
    purchase_settlement_get as _db_ps_get,
    purchase_settlement_add_items as _db_ps_add_items,
    purchase_settlement_remove_item as _db_ps_del_item,
    purchase_settlement_set_adjust as _db_ps_adjust,
    purchase_settlement_confirm as _db_ps_confirm,
    purchase_settlement_void as _db_ps_void,
    purchase_settlement_candidates as _db_ps_candidates,
    SETTLEMENT_STATUS as _SETTLEMENT_STATUS,
)

# 🔴 效期口径唯一源（阈值与「可售批次」条件），不在这里重写
from db.queries.inventory import (
    SALEABLE_BATCH_COND,
    EXPIRY_CRITICAL_DAYS,
    EXPIRY_WARNING_DAYS,
)

# v993（P1-D1）单据中心：跨五类单据的只读混合流水。新模块、不碰任何既有查询。
from db.queries.documents import document_center_list as _db_document_center_list
# v999（P1）：综合订单（只读派生，按客户+订单日期聚合销售与退货）。
from db.queries.composite import composite_order_list as _db_composite_order_list

router = APIRouter(prefix="/api/psi", tags=["psi"])


# ────────────────────────────────────────────────────────────
# 共用小工具
# ────────────────────────────────────────────────────────────
# v532c P2-7：`ids` 条数上限。前端每页最大 200（一次勾选不可能超过一页），
#   不给上限等于允许一个请求开 200+ 个事务逐单过账 —— 那是真金白银动库存的动作。
_BATCH_IDS_MAX = 200


def _err_reason(rr):
    """v532c P1-2：把数据层返回的 `error` + `detail` 拼成一句**能照着行动**的人话。

    🔴 为什么必须拼 `detail`：`sale_order_deliver` 缺货时返回的是
       `{'error': '库存不足', 'detail': '测试低温奶: 需要5件, 可售库存仅1件(过期批次须报损)'}`。
       只取 `error` ⇒ 界面上老板看到的就是「库存不足」四个字：不知道缺哪个货、缺多少，
       没法去补货也没法改单。明细是**现成的**，丢掉它等于把可执行信息降级成噪音。
       ⚠️ 没有 `detail` 的失败（`{'error': '状态错误：...'}` 之类）保持原样，不拼空尾巴。
    """
    msg = str(rr.get("error") or "")
    det = str(rr.get("detail") or "").strip()
    return f"{msg}：{det}" if det else msg


def _raise_if_exc(r):
    """把既有 handler 里 **`return HTTPException(...)`** 的写法归一成真正的 raise。

    🔴 既有代码里有这种写法（`routers/purchase.py::confirm_purchase` /
       `partial_receive_purchase`）：`return {...} if 'error' not in r else HTTPException(400, ...)`。
       `return` 一个 HTTPException **不会**被 FastAPI 当成错误 —— 它会被当返回值去序列化，
       结果是 500（`ResponseValidationError` / 不可 JSON 序列化），客户端拿不到那句 detail。
    薄壳只做一件事：把它重新 `raise` 出来，让客户端拿到正确的 4xx。
    **不改既有 handler**（老前端还在用它们，改动面不可控）。
    """
    if isinstance(r, HTTPException):
        raise r
    return r


_BATCH_DATE_FIELDS = ("expiry_date", "production_date")

# 单据级日期（表单头）。与批次日期同一套校验手法（`strptime` 而不是正则）——
# 正则放得过 `2026-13-45`，`strptime` 不会。**同一件事不写第二种实现**。
_DOC_DATE_FIELDS = ("order_date", "expected_date")


def _bad_doc_dates(body):
    """返回 `order_date` / `expected_date` 里**非空且不是合法 `YYYY-MM-DD`** 的字段名（去重）。

    🔴 为什么要在薄壳判：`order_date` 参与列表的按期间筛选（`date(po.order_date)>=?`）。
       一旦落进 `2026/10/7`、`10-07` 这类脏值，SQLite 的 `date()` **静默变 NULL**
       ⇒ 这张单在「按日期筛选」里永久消失，且零报错。宁可这里 400。
       ⚠️ 空串合法（= 用建单时的默认日期），不算脏值。
    """
    from datetime import datetime
    if not isinstance(body, dict):
        return []
    bad = []
    for k in _DOC_DATE_FIELDS:
        v = str(body.get(k) or "").strip()
        if not v or k in bad:
            continue
        try:
            datetime.strptime(v[:10], "%Y-%m-%d")
        except (ValueError, TypeError):
            bad.append(k)
    return bad


def _bad_batch_dates(items):
    """返回 items 里**格式不是 `YYYY-MM-DD`** 的批次日期（去重，形如 `['expiry_date']`）。

    v392：批次三列已能落库（见 `db.queries.purchases.purchase_order_create` 的 v392 段），
    这里只剩**输入卫生**：空值合法（= 不登记效期，进「无到期日」桶）；非空则必须是 ISO 日期。
    🔴 为什么要在薄壳判一次而不是只依赖前端：`expiry_date` 会进 `inventory.expiry_date`，
       一旦落进 `2026/10/7`、`10-07`、`20261007` 这类脏值，`date(inv.expiry_date)` 在 SQLite 里
       **静默变 NULL** ⇒ 排序（FEFO）与临期档位全错，且**零报错**。宁可这里 400。
    """
    from datetime import datetime
    bad = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        for k in _BATCH_DATE_FIELDS:
            v = str(it.get(k) or "").strip()
            if not v or k in bad:
                continue
            try:
                datetime.strptime(v[:10], "%Y-%m-%d")
            except (ValueError, TypeError):
                bad.append(k)
    return bad


def _expiry_status(expiry_date, today_iso):
    """与 `db.queries.inventory.inventory_query` **同一套档位与词表**（阈值从那里导入）。

    词表：expired / critical / warning / ok / none(无到期日) / unknown(脏日期)
    ⚠️ 放在薄壳里是因为这是**展示映射**，不是业务规则；判据（天数）来自公共常量。
    """
    s = str(expiry_date or "").strip()
    if not s:
        return None, "none"
    from datetime import date
    try:
        y, m, d = (int(x) for x in s[:10].split("-"))
        days = (date(y, m, d) - date(*[int(x) for x in today_iso.split("-")])).days
    except (ValueError, TypeError):
        return None, "unknown"
    if days < 0:
        return days, "expired"
    if days <= EXPIRY_CRITICAL_DAYS:
        return days, "critical"
    if days <= EXPIRY_WARNING_DAYS:
        return days, "warning"
    return days, "ok"


def _main_users(tenant_id=None):
    """主库 `users` 的 `[{id, name}]`。**唯一读取口**。

    v403：创建人姓名解析（`_creator_names`）与「创建人筛选下拉」（`/refs?kind=users`）
    都从这里取。**不能再各写一条 SELECT** —— 两份查询必然分叉（一处加了 `is_active` 过滤、
    另一处没加，下拉里就会出现一个筛不出任何单据的「幽灵创建人」）。

    读主库的理由见 `_creator_names`。读不到时返回 `None`（**区分「读失败」与「真的是空」**：
    返回 `[]` 会让调用方以为「系统里没有账号」）。

    🔴 v981 隔离修复：`tenant_id` 不为空时**只回该租户的成员**。
    ────────────────────────────────────────────────────────────────
    为什么要分两种（这是本题唯一的判断点，别合并）：
      · **下拉**（`/refs?kind=users`）问的是「这张单能算谁的」 —— 答案只能是**本租户成员**。
        修前这里裸查 `SELECT ... FROM users`，而 `users` 是**全局表**（无 tenant_id）
        ⇒ 演示租户的下拉里直接列出福宝商贸 20 多个员工的账号名。
        实测：`GET /api/psi/refs` 以 demo 会话调用，返回体含「柏万红」「郝洋」。
        员工姓名是 PII，跨租户下发不可接受；这正是 v970「硬编码真数快照」同族问题的又一例。
      · **姓名解析**（`_creator_names`）问的是「这张**历史**单当年是谁建的」 ——
        创建人可能**早已离开本租户**，若也按成员过滤，历史单据会一律显示「—」，
        那是把「查不到」伪装成「当时没填」（`_department_names` 同一条理由）。
        但它**不构成泄漏**：输出字典的 key 只来自**本租户自己的单据**，全量索引
        只用于把已知 id 翻成名字，不会把外租户的名单吐出去。
    ⇒ 所以：下拉传 `tenant_id`，姓名解析不传（`None` = 全量索引）。**这不是分叉，是两种需求。**
    """
    try:
        with tenant_scope(None):
            with db.get_db() as d:
                if tenant_id is None:
                    rows = d.execute("SELECT id, username, display_name FROM users").fetchall()
                else:
                    # 成员关系是权威（与 `check_user_tenant` 同源：STRICT user_tenants，
                    # 无角色旁路）。停用账号不进下拉（选了也建不了单）；
                    # 姓名解析那条路径仍保留停用账号，否则历史单的创建人会消失。
                    rows = d.execute(
                        "SELECT u.id, u.username, u.display_name FROM users u "
                        "JOIN user_tenants ut ON ut.user_id = u.id "
                        "WHERE ut.tenant_id = ? AND COALESCE(u.is_active,1) = 1 "
                        "ORDER BY u.id", (int(tenant_id),)).fetchall()
    except Exception as e:
        # 🔴 主库读不到 ≠「没有创建人」。这里必须留痕：静默返回空会让整列变成「—」，
        #    看起来像「这批单没人建」，而真实原因是解析失败了。
        logging.getLogger("hergent").warning(f"[psi] 主库 users 不可读: {e}")
        return None
    return [{"id": r["id"],
             "username": str(r["username"] or "").strip(),
             "name": str(r["display_name"] or "").strip() or str(r["username"] or "").strip()}
            for r in rows]


def _creator_names(keys):
    """把采购单的 `operator_id` 解析成「创建人姓名」。**读主库 `users`**。

    🔴 为什么不能用租户库的 `users`（这是本文件里最容易踩错的一处）：
    `users` 在 `erp_db._TENANT_COL_SYNC_SKIP` 里，那里的注释写得很明确 ——
    「主库专属表 ⇒ 绝不同步到租户库；**租户库里的同名表是历史克隆残留，语义不同**」。
    生产实测（2026-10-08）：`tenant_1.db` 的 `users` 只有 6 行种子
    （admin / boss / 王会计 / 李业务 / 赵仓管 / 张司机），而主库有 16 行真实账号
    （刘小顶 / 程欢欢 / 谢雯 / 仲嫚嫚…）。用租户库那份解析 = **创建人显示成同名错人**
    （id 对得上、名字是别人的），而且**零报错** —— 典型的静默错误。
    所以这里用 `tenant_scope(None)` 临时把上下文切到主库，退出自动恢复。

    ⚠️ `operator_id` 在库里**不是同一种东西**：界面建单存的是**用户 id 字符串**
    （`str(_auth(request)['id'])`），而舟谱导入存的是**人名**（舟谱的「经办人」）。
    因此按 id / username / display_name 三路各试一次；都匹配不上 → 返回空串，
    界面显示「—」。**不猜**（不硬套「未知用户」这种看起来有答案的假值）。

    返回 `{原始 key: 姓名或 ''}`。
    """
    uniq = []
    for x in keys or []:
        s = str(x or '').strip()
        if s and s not in uniq:
            uniq.append(s)
    if not uniq:
        return {}
    rows = _main_users()
    if rows is None:
        return {k: '' for k in uniq}
    idx = {}
    for r in rows:
        nm = str(r['name'] or '').strip()
        for k in (str(r['id']), r['username'], nm):
            if k and k not in idx:
                idx[k] = nm
    return {k: idx.get(k, '') for k in uniq}


def _department_names(ids):
    """部门 id → 名称。**读当前租户库的 `departments`，且不限 `is_active`**。

    🔴 为什么不复用 `db.get_departments()`：那个函数自带 `WHERE is_active=1`，
       拿来做「**可选**部门下拉」是对的；但**显示历史单据**时，单据当年引用的部门
       可能后来被停用了 —— 那时查不到名字会显示 `—`，用户会读成「这张单没填部门」，
       而其实是当年填了。两处是不同需求（下拉要"只能选在用的"、显示要"当时那个名字"），
       所以这里单独查一次，**不加** `is_active` 条件。

    ⚠️ 与 `_creator_names` 相反：`departments` 是**租户自己的**表（不是主库专属）
       ⇒ 走**当前租户上下文** `get_db()`，**不能** `tenant_scope(None)` 切主库。

    ⚠️ 查不到 → 空串（界面 `—`）。**不编**「未知部门」这类看着有答案的假值。
    返回 `{原始 key: 名称或 ''}`。
    """
    uniq = []
    for x in ids or []:
        s = str(x or "").strip()
        if s and s.isdigit() and s not in uniq:
            uniq.append(s)
    if not uniq:
        return {}
    m = {k: "" for k in uniq}
    try:
        with get_db() as _db:
            _q = ",".join("?" * len(uniq))
            for r in _db.execute(
                    "SELECT id, name FROM departments WHERE id IN (%s)" % _q,
                    [int(k) for k in uniq]).fetchall():
                _k = str(r["id"])
                if _k in m:
                    m[_k] = str(r["name"] or "")
    except Exception as e:
        logging.getLogger("hergent").warning(f"[psi] 部门名解析失败: {e}")
    return m


# ────────────────────────────────────────────────────────────
# 读：自检 / 基础资料
# ────────────────────────────────────────────────────────────
@router.get("/meta")
def psi_meta(request: Request):
    """能力自检：证明「进销存」已就位且门禁生效。boss → 200；非 boss 到不了这里（403）。"""
    user = _auth(request)
    return {
        "ok": True,
        "module": "inventory",
        "label": "进销存",
        "status": "薄壳就绪（v391 批次 4 → v403：17 个端点；v392 明细批次三列可落库；"
                  "v403 采购列表聚合列 + 批量操作 + 打印计数）",
        "user_id": user.get("id"),
        "role": user.get("role"),
    }


@router.get("/refs")
def psi_refs(request: Request, kind: str = "all", keyword: str = "", limit: int = 200):
    """建单下拉所需的基础资料。

    `kind`：`all`（默认）| `warehouses` | `suppliers` | `customers` | `products` | `users`
    | `departments`，可逗号组合。`keyword` 透传给既有查询函数（702 客户 / 363 商品，
    **别整表拉** —— 用关键词搜）。

    ⚠️ `products` 保留 `order_unit` / `large_ratio` / `medium_ratio`：这是「报单单位铁律」的
       唯一权威来源，前端填数量时必须按它判单位，不要另立一份。
    ⚠️ `users`（v403）只给「单据创建人」筛选下拉用，**读主库**（见 `_main_users`）；
       主库不可读时该键**不存在** —— 前端据此隐藏这一项，**不要**拿 `hr_employees` 顶替：
       两表是不同编号（users id=2=张俊峰 / hr_employees id=2=王老板），同一个 id 会显示成
       另一个人，**选出来的归属是错的却零报错**。
    """
    _auth(request)
    want = {k.strip() for k in str(kind or "all").split(",") if k.strip()} or {"all"}
    take_all = "all" in want

    out = {}
    if take_all or "warehouses" in want:
        out["warehouses"] = db.get_warehouses_full()

    if take_all or "suppliers" in want:
        rows = db.contact_list(keyword=keyword, contact_type="supplier", limit=limit)
        # v428：补投影 `code`（供应商编号）—— 前端「创建采购单」供应商组合框要按
        #   「名称 或 编号」模糊搜索并展示编号。`contact_list` 走 `SELECT c.*`，
        #   `code` 列必在结果里（见 contacts.py:198），这里只多投影一个字段，无破坏。
        out["suppliers"] = [{"id": r.get("id"), "name": r.get("name"),
                             "code": r.get("code") or "",
                             "credit_days": r.get("credit_days")} for r in rows]

    if take_all or "customers" in want:
        rows = db.contact_list(keyword=keyword, contact_type="customer", limit=limit)
        # 🔴 只投影进销存要用的字段：`contact_list` 会**解密 PII**（手机/身份证/银行），
        #    开单不需要，不往响应里放。
        out["customers"] = [{"id": r.get("id"), "name": r.get("name"),
                             "credit_limit": r.get("credit_limit") or 0,
                             "credit_days": r.get("credit_days") or 0,
                             "settlement_method": r.get("settlement_method") or ""} for r in rows]

    if take_all or "products" in want:
        rows = db.product_list(keyword=keyword, limit=limit)
        # v409（P2-1）三档单位：**后端算好下发**，前端只负责把 `unit_options` 渲染成下拉。
        #   🔴 为什么不让前端拿 `large_ratio/medium_ratio` 自己拼三档：这两列在库里是
        #      **混类型**（`medium_ratio` 有 191 行是空串），`'' > 0` 在 SQLite 为真、
        #      在 JS 为假 ⇒ 同一条规则两端结论相反（生产实测：SQL 裸比较 265 行、
        #      CAST 后 74 行，191 行假阳性）。判定只有一份，就在 `db/queries/units`。
        #   ⚠️ `dict(r)`：`product_list` 返回 `sqlite3.Row`，它没有 `.get()` ——
        #      直接传给 `unit_options` 会 `AttributeError`。
        out["products"] = [{"id": r.get("id"), "name": r.get("name"), "spec": r.get("spec"),
                            "unit": r.get("unit"), "order_unit": r.get("order_unit") or "",
                            "large_ratio": r.get("large_ratio") or 0,
                            "medium_ratio": r.get("medium_ratio") or 0,
                            "medium_unit": r.get("medium_unit") or "",   # v409：中单位名
                            "large_unit": r.get("large_unit") or "",     # v409：大单位名
                            "unit_options": _unit_options(dict(r)),
                            "conv_text": _conv_text(dict(r)),
                            "brand": r.get("brand"), "barcode": r.get("barcode"),
                            "purchase_price": r.get("purchase_price") or 0,
                            "sale_price": r.get("sale_price") or 0} for r in rows]

    if take_all or "users" in want:
        # v403：单据「创建人」筛选下拉。🔴 必须是**主库 users**（`_main_users` 唯一读取口）——
        #     `operator_id` 存的是用户 id 字符串，而 `hr_employees.id` 是**另一套编号**。
        #     生产实测（影子库）：users id=2 → 张俊峰，hr_employees id=2 → 王老板；
        #     hr_employees id=7 才是张俊峰。两表 id 都从 1 起 ⇒ 拿员工档案填这个下拉，
        #     **同一个 id 会显示成另一个人**（id 对得上、名字是错的），选出来的单据归属也是错的，
        #     而且**零报错**（比"筛不出来"更坏：它会安静地给你错的答案）。
        #     拉不到主库时**不返回这个键**（而不是返回 `[]`）：前端据此把这一项藏起来 ——
        #     「这一项不可用」比「一个空下拉」诚实。
        #     🔴 v981：下拉**只给本租户成员**（`users` 是全局表，裸查会把别家员工名发出去）。
        #     拿不到租户上下文时给 `None` = 前端隐藏这一项（fail-closed：
        #     宁可没有这个下拉，也不要"所有人"当候选）。
        _tid_now = get_tenant_context()
        _us = _main_users(_tid_now) if _tid_now else None
        if _us is not None:
            out["users"] = [{"id": u["id"], "name": u["name"]} for u in _us if u["name"]]

    if take_all or "departments" in want:
        # v408（P0-5）：采购单「部门」下拉的数据源。`get_departments()` 自带 `is_active=1`
        # ⇒ **停用的部门不会被选到**（这正是想要的）；历史单据上已存的停用部门，
        # 由详情端点单独解析名字（见 `_department_names`）—— 两处不要合并：
        # 下拉要"只能选还在用的"，显示要"当时用的那个名字"，是两个需求。
        # 🔴 只投影 id / name：`manager` / `cost_center` 与建单无关，不往响应里放。
        try:
            out["departments"] = [
                {"id": r.get("id"), "name": r.get("name")}
                for r in db.get_departments()
                if str(r.get("name") or "").strip()
            ]
        except Exception as e:
            logging.getLogger("hergent").warning(f"[psi] departments 读取失败: {e}")

    out["_meta"] = {
        "kind": sorted(want),
        "keyword": keyword,
        "limit": limit,
        # v409（P2-1）：原话术「`order_unit` 为空就无法判定报单单位」**已过时** —— 三档全给
        #   之后小单位（`products.unit`）恒为兜底档，`order_unit` 只决定**默认选哪一档**，
        #   不再决定「能不能下单」。留着旧话术会让前端继续把「没设报单单位」当错误提示。
        "note": "商品单位按 小/中/大 三档随商品下发（unit_options，后端按商品档案算好，前端不要自己算）；order_unit 为空时默认小档。",
    }
    return out


# ────────────────────────────────────────────────────────────
# 读：单号直查（v1009 / 阶段 0-3 顶栏「搜单号」直达详情）
# ────────────────────────────────────────────────────────────
def _doc_rank(order_no, q):
    """命中档次：0 = 完全相等 / 1 = 前缀 / 2 = 包含（越小越靠前）。"""
    n, qq = str(order_no or '').upper(), str(q or '').upper()
    if not qq:
        return 9
    if n == qq:
        return 0
    if n.startswith(qq):
        return 1
    return 2


@router.get("/doc-search")
def psi_doc_search(request: Request, q: str = "", limit: int = 8):
    """按**单号**搜单据 —— 顶栏搜索框用，命中后前端直接跳对应详情页。

    🔴 只查**有详情页可跳**的三张表（生产实测口径，2026-11-26）：
       · `purchase_orders`：采购单 —— 742 行，前缀 `CD`（舟谱导入 737）/ `PO`（自建 5）
       · `sale_orders`：销售单 `XSJS`（18,311）/ 销售退货 `THJS`（3,943，**金额为负**）
         / 舟谱调拨 `DB`（251，`order_type='transfer'`、金额全 0）/ 自建 `SO`（1）
       · `transfer_orders`：自建调拨单 `TF` —— 🔴 本表**没有 `order_date` 列**，只有 `created_at`
    刻意**不查** `return_orders` / `purchase_returns`：两者生产各 **0 行**，且系统里
    **没有它们的详情页**（销售退货的真身就是 `sale_orders` 的负数行）—— 查了只会
    返回「点不动」的结果，比不查更糟。

    🔴 只匹配**单号**，不搜客户 / 供应商名：那是列表页筛选的职责。这里放开会把
       「搜张三」变成「单号一条没中、却返回 20 张单」，比搜不到更误导。

    返回 `{success, q, rows, total, truncated}`。`rows` 已按「完全相等 → 前缀 → 包含」
    排序、同档按日期倒序；`status` 是**原始枚举值**，中文文案由前端
    `constants/psiLabels.js` 映射（词表只允许存在一份）。`amount` 对调拨单为 `None`
    （调拨单只有搬运费，没有金额概念）⇒ 前端显示 `—`，不得补 0。
    """
    _auth(request)
    _q = str(q or '').strip()
    # 🔴 `detail` 必须是**字符串**，不能传 dict —— 全局错误处理会把 dict 摊平成
    #    `"{'code': ..., 'message': ...}"` 一整串塞进 `message` 字段，前端 toast
    #    直接把这串原样念给用户（v1009 部署后打真接口实测踩到，铁律同族）。
    if len(_q) < 2:
        raise HTTPException(status_code=400, detail="单号至少输入 2 个字符")
    _lim = max(1, min(int(limit or 8), 20))
    # 🔴 LIKE 通配符转义：用户敲 `%` / `_` 时按**字面**匹配。
    #    不转义的话 `%` 会命中全表（20 万行级别的误结果）。
    _esc = _q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    _like = "%" + _esc + "%"
    _rows = []
    with db.get_db() as d:
        try:
            for r in d.execute(
                    "SELECT po.id AS id, po.order_no AS order_no, po.order_date AS order_date,"
                    "       po.status AS status, po.total_amount AS amount,"
                    "       c.name AS partner_name, 'purchase' AS doc_kind"
                    "  FROM purchase_orders po"
                    "  LEFT JOIN contacts c ON c.id = po.supplier_id"
                    " WHERE po.order_no LIKE ? ESCAPE '\\'"
                    " ORDER BY po.id DESC LIMIT ?", (_like, _lim)).fetchall():
                _rows.append(dict(r))
        except Exception as e:                                   # pragma: no cover
            logging.getLogger("hergent").warning(f"[psi] doc-search 采购段失败: {e}")
        try:
            for r in d.execute(
                    "SELECT so.id AS id, so.order_no AS order_no, so.order_date AS order_date,"
                    "       so.status AS status, so.total_amount AS amount,"
                    "       c.name AS partner_name,"
                    "       CASE WHEN so.order_no LIKE 'THJS%'"
                    "                  OR COALESCE(so.total_amount, 0) < 0 THEN 'sale_return'"
                    "            WHEN so.order_no LIKE 'DB%'"
                    "                  OR COALESCE(so.order_type, '') = 'transfer' THEN 'sale_transfer'"
                    "            ELSE 'sale' END AS doc_kind"
                    "  FROM sale_orders so"
                    "  LEFT JOIN contacts c ON c.id = so.customer_id"
                    " WHERE so.order_no LIKE ? ESCAPE '\\'"
                    " ORDER BY so.id DESC LIMIT ?", (_like, _lim)).fetchall():
                _rows.append(dict(r))
        except Exception as e:                                   # pragma: no cover
            logging.getLogger("hergent").warning(f"[psi] doc-search 销售段失败: {e}")
        try:
            for r in d.execute(
                    "SELECT t.id AS id, t.order_no AS order_no, t.created_at AS order_date,"
                    "       t.status AS status, NULL AS amount, '' AS partner_name,"
                    "       'transfer' AS doc_kind"
                    "  FROM transfer_orders t"
                    " WHERE t.order_no LIKE ? ESCAPE '\\'"
                    " ORDER BY t.id DESC LIMIT ?", (_like, _lim)).fetchall():
                _rows.append(dict(r))
        except Exception as e:                                   # pragma: no cover
            logging.getLogger("hergent").warning(f"[psi] doc-search 调拨段失败: {e}")

    _rows.sort(key=lambda x: (_doc_rank(x.get('order_no'), _q),
                              -int(x.get('id') or 0)))
    _total = len(_rows)
    return {
        "success": True,
        "q": _q,
        "rows": _rows[:_lim],
        "total": _total,
        "truncated": _total > _lim,
    }


# ────────────────────────────────────────────────────────────
# 读：库存（只读投影 —— 既有 inventory_query 不支持跨仓聚合 / 按到期日排序）
# ────────────────────────────────────────────────────────────
@router.get("/stock")
def psi_stock(
    request: Request,
    keyword: str = "",
    brand: str = "",
    warehouse_id: int = 0,
    expiring_within_days: int = 0,
    only_saleable: bool = False,
    limit: int = 200,
    offset: int = 0,
):
    """库存查询（**批次级**，默认按到期日升序 —— 低温奶要先出最早到期）。

    `warehouse_id=0` ⇒ 全部仓（🔴 生产实测默认仓**不唯一**：`临期仓` 与 `总仓` 都 `is_default=1`，
    所以这里**不硬编码 1**）。
    `expiring_within_days>0` ⇒ 只看到期在 N 天内的。
    `only_saleable=True` ⇒ 排除已过期批次（用公共条件 `SALEABLE_BATCH_COND`）。
    """
    _auth(request)
    with db.get_db() as d:
        where, params = ["inv.quantity > 0", "p.is_active = 1"], []
        if warehouse_id:
            where.append("inv.warehouse_id = ?"); params.append(warehouse_id)
        if keyword:
            where.append("(p.name LIKE ? OR p.barcode LIKE ? OR inv.batch_no LIKE ?)")
            k = f"%{keyword}%"; params.extend([k, k, k])
        if brand:
            where.append("p.brand = ?"); params.append(brand)
        if only_saleable:
            where.append(SALEABLE_BATCH_COND)
        if expiring_within_days > 0:
            where.append("inv.expiry_date <> '' AND date(inv.expiry_date) <= date('now','localtime',?)")
            params.append(f"+{int(expiring_within_days)} days")

        # ORDER BY：无到期日的排最后（与 fefo_deduct 同口径）；再按仓/商品/批次 id 保证翻页稳定
        sql = f"""
            SELECT inv.id, inv.product_id, p.name AS product_name, p.spec, p.unit, p.order_unit,
                   p.brand, inv.warehouse_id, COALESCE(w.name,'') AS warehouse_name,
                   inv.quantity, inv.cost_price, inv.stock_value, inv.batch_no, inv.expiry_date,
                   inv.production_date, inv.bin_location, inv.updated_at,
                   COALESCE(ib.reserved_qty,0) AS reserved_qty,
                   (SELECT COALESCE(SUM(i2.quantity),0) FROM inventory i2
                      WHERE i2.product_id = inv.product_id AND i2.warehouse_id = inv.warehouse_id)
                     AS product_actual
            FROM inventory inv
            JOIN products p ON p.id = inv.product_id
            LEFT JOIN warehouses w ON w.id = inv.warehouse_id
            LEFT JOIN inventory_balance ib
              ON ib.product_id = inv.product_id AND ib.warehouse_id = inv.warehouse_id
            WHERE {' AND '.join(where)}
            ORDER BY CASE WHEN inv.expiry_date = '' OR inv.expiry_date IS NULL THEN '9999-12-31'
                          ELSE inv.expiry_date END ASC,
                     inv.warehouse_id ASC, inv.product_id ASC, inv.id ASC
            LIMIT ? OFFSET ?
        """
        rows = [dict(r) for r in d.execute(sql, params + [limit, offset]).fetchall()]
        total = d.execute(
            f"SELECT COUNT(*) FROM inventory inv JOIN products p ON p.id = inv.product_id "
            f"WHERE {' AND '.join(where)}", params).fetchone()[0]
        # 同一条连接取「今天」：与 SALEABLE_BATCH_COND / ORDER BY 用的库内日期同源，
        # 不用 Python 的 datetime.now()（会在容器时区与 SQLite localtime 不一致时错一天）
        today = d.execute("SELECT date('now','localtime')").fetchone()[0]

    for r in rows:
        days, status = _expiry_status(r.get("expiry_date"), today)
        r["expiry_days_left"] = days
        r["expiry_status"] = status          # expired/critical/warning/ok/none/unknown
        r["saleable"] = status not in ("expired",)
        # W2 预留：reserved 是「商品-仓」级别（inventory_balance.reserved_qty）；
        # available = 商品-仓实际总量 − 预留（恒非负）。同一个商品-仓的所有批次行
        # 显示相同的 reserved / available（批次级没有独立的预留概念）。
        reserved = float(r.get("reserved_qty") or 0)
        product_actual = float(r.get("product_actual") or 0)
        r["reserved"] = round(reserved, 4)
        r["available"] = round(max(0.0, product_actual - reserved), 4)
        r.pop("reserved_qty", None)
        r.pop("product_actual", None)
    return {"rows": rows, "total": total, "limit": limit, "offset": offset,
            "order": "expiry_asc",
            "reserve_note": "reserved 与 available 为「商品-仓」级别口径（非批次级）"}


@router.get("/stock/by-product")
def psi_stock_by_product(request: Request, ids: str = "", warehouse_id: int = 0):
    """按**商品**聚合的库存（给「新建采购单」明细行的「可用库存 / 实际库存」两列用）。

    🔴 为什么要新开一个端点，而不是复用 `/stock`：
       `/stock` 是**批次级**（一行 = 一个批次）+ 带 `limit`（默认 200）。
       开单页要的是「这一行商品在这个仓一共有多少」—— 批次级数据既不能直接显示，
       再靠前端累加也会**因为 limit 截断而少算**（商品批次多时静默偏小，零报错）。
       `/stock/summary` 是全仓 KPI（不分商品）⇒ 同样不能用。

    ── 口径（用户已拍定，2026-10-08）────────────────────────────────
    **「用户在页面选的什么仓库，就显示那个仓库的库存」** ⇒ `warehouse_id` 由调用方传，
    本端点**原样按它过滤**，不掺别的仓。
    · `quantity`           **实际库存** = 该商品在该仓**全部批次**的数量合计（含已过期）。
    · `saleable_quantity`  **可用库存** = 只算**可售批次**（复用唯一源 `SALEABLE_BATCH_COND`）。
    · `expired_quantity`   = 两者之差 = 已过期、**须走报损**的那部分。
    · `no_expiry_quantity` = 没有到期日的量。**单独给出**（不并进"可用"里）——
      本仓把「无到期日」当一等数据缺口（见 `/stock/summary` 的 `missing_expiry_*`）；
      并进"可用"会让老板以为效期是齐的。
    🔴 我方口径与**舟谱不同**：舟谱的「可用库存」还扣掉被订单占用的量；本系统
      **没有占用/锁定概念**（销售单在 `deliver` 时才扣库存）⇒ 此处"可用"= **可销售**，
      唯一的不可售来源就是过期批次。界面必须把这个口径写出来，否则会和舟谱对不上号。

    🔴 W2 预留字段（2026-10-28 仓配闭环）：在「可销售」基础上再叠加一层
      **库存预留**（拣货波次/销售单确认时为某单锁定的量）。`reserved` 来自
      `inventory_balance.reserved_qty`（商品-仓级）、`available = quantity − reserved`。
      注意这与舟谱的"占用"语义不同：本系统 reserved 只由 W2 预留模块写，
      与 fefo 扣减完全解耦，界面应把"可销售"与"可用(扣预留)"分别标清。

    🔴 `ids` 必传且**有上限**：不传 = 返回空（**不是**全表）。开单页一次最多几十行，
      给个 300 的上限是为了杜绝「不带条件扫全表」这种调用方式。

    空结果不编数：没有任何库存行的商品**不出现在 rows 里** ⇒ 界面显示 `0`
    （查过了、确实是 0），而不是 `—`（没查到）。两者语义不同，不许混。
    """
    _auth(request)
    # 解析 ids：只认整数、去重、保序；非法片段直接丢弃（不报错也不猜）
    want, seen = [], set()
    for _t in str(ids or "").split(","):
        _t = _t.strip()
        if not _t:
            continue
        try:
            _v = int(_t)
        except (TypeError, ValueError):
            continue
        if _v > 0 and _v not in seen:
            seen.add(_v)
            want.append(_v)
    want = want[:300]
    if not want:
        return {"rows": [], "warehouse_id": warehouse_id, "warehouse_name": "",
                "requested": 0, "found": 0,
                "hint": "没有传入有效的商品 id（ids= 逗号分隔），未查询任何数据。"}

    marks = ",".join("?" * len(want))
    w_cond, w_params = "", []
    if warehouse_id:
        w_cond = " AND inv.warehouse_id = ?"
        w_params = [warehouse_id]

    with db.get_db() as d:
        rows = [dict(r) for r in d.execute(
            f"SELECT inv.product_id, "
            f"       COUNT(*) AS batch_rows, "
            f"       COALESCE(SUM(inv.quantity),0) AS quantity, "
            f"       COALESCE(SUM(CASE WHEN {SALEABLE_BATCH_COND} THEN inv.quantity ELSE 0 END),0) "
            f"                AS saleable_quantity, "
            f"       COALESCE(SUM(CASE WHEN COALESCE(inv.expiry_date,'')='' "
            f"                         THEN inv.quantity ELSE 0 END),0) AS no_expiry_quantity, "
            f"       COALESCE(MAX(ib.reserved_qty),0) AS reserved "
            f"  FROM inventory inv "
            f"  LEFT JOIN inventory_balance ib "
            f"    ON ib.product_id = inv.product_id AND ib.warehouse_id = inv.warehouse_id "
            f" WHERE inv.product_id IN ({marks}) AND inv.quantity > 0{w_cond} "
            f" GROUP BY inv.product_id", want + w_params).fetchall()]
        wname = ""
        if warehouse_id:
            _w = d.execute("SELECT name FROM warehouses WHERE id=?", (warehouse_id,)).fetchone()
            wname = (_w["name"] if _w else "") or ""

    for r in rows:
        r["product_id"] = int(r["product_id"])
        r["batch_rows"] = int(r["batch_rows"] or 0)
        r["quantity"] = round(float(r["quantity"] or 0), 4)
        r["saleable_quantity"] = round(float(r["saleable_quantity"] or 0), 4)
        r["no_expiry_quantity"] = round(float(r["no_expiry_quantity"] or 0), 4)
        # W2 预留：reserved 来自 inventory_balance（商品-仓级）；available = 实际 − 预留。
        r["reserved"] = round(float(r.get("reserved") or 0), 4)
        r["available"] = round(max(0.0, r["quantity"] - r["reserved"]), 4)
        # 差额即「已过期、须报损」。用减法而不是第二次 SUM：两个数必须**恒等相加**
        # （界面同时显示时若能对不上，就是第二个「同屏两个数对不上」的坑）。
        r["expired_quantity"] = round(r["quantity"] - r["saleable_quantity"], 4)

    hint = ""
    _missing = [x for x in want if x not in {r["product_id"] for r in rows}]
    if _missing and not warehouse_id:
        hint = ("这些商品在**任何仓**都没有库存：%s" % ",".join(str(x) for x in _missing[:10]))
    elif _missing:
        hint = ("这些商品在所选仓库没有库存：%s" % ",".join(str(x) for x in _missing[:10]))
    return {"rows": rows, "warehouse_id": warehouse_id, "warehouse_name": wname,
            "requested": len(want), "found": len(rows), "hint": hint}


@router.get("/stock/summary")
def psi_stock_summary(request: Request, warehouse_id: int = 0):
    """进销存工作台 4 个 KPI（批次 5 页面 1 的数据源）。

    🔴 特意把 **`missing_expiry`（无到期日的库存行/数量）当成一等指标**：
       生产实测 `inventory` 54 行的 `batch_no`/`expiry_date` **100% 为空** ⇒
       「临期预警 / FEFO / 报损」全部没有数据基础。这个数字不显示出来，
       老板会以为效期管理是好的。
    🔴 全 0 时给 `empty_hint`，让页面显示引导而不是一排 0（批次 5 验收要点）。
    """
    _auth(request)
    w_cond, params = "", []
    if warehouse_id:
        w_cond = " AND warehouse_id = ?"; params.append(warehouse_id)

    with db.get_db() as d:
        row = d.execute(
            "SELECT COUNT(*) rows_, COALESCE(SUM(quantity),0) qty, "
            "       COALESCE(SUM(quantity*cost_price),0) amount, "
            "       COUNT(DISTINCT product_id) skus, "
            "       COALESCE(SUM(CASE WHEN COALESCE(batch_no,'')='' THEN 1 ELSE 0 END),0) no_batch, "
            "       COALESCE(SUM(CASE WHEN COALESCE(expiry_date,'')='' THEN quantity ELSE 0 END),0) no_exp_qty, "
            "       COALESCE(SUM(CASE WHEN COALESCE(expiry_date,'')='' THEN 1 ELSE 0 END),0) no_exp_rows "
            f"FROM inventory WHERE quantity > 0{w_cond}", params).fetchone()
        by_wh = [dict(r) for r in d.execute(
            "SELECT inv.warehouse_id, COALESCE(w.name,'') warehouse_name, COUNT(*) rows_, "
            "       COALESCE(SUM(inv.quantity),0) qty, "
            "       COALESCE(SUM(inv.quantity*inv.cost_price),0) amount "
            "FROM inventory inv LEFT JOIN warehouses w ON w.id=inv.warehouse_id "
            "WHERE inv.quantity > 0 GROUP BY inv.warehouse_id ORDER BY qty DESC").fetchall()]
        buckets = {}
        for label, days in (("expired", -1), ("d7", 7), ("d15", 15), ("d30", 30),
                            ("d60", 60), ("d90", 90)):
            if days < 0:
                sql = ("SELECT COUNT(*) c, COALESCE(SUM(quantity),0) q "
                       "FROM inventory WHERE quantity>0 AND expiry_date<>'' "
                       "AND date(expiry_date) < date('now','localtime')")
                p = []
            else:
                sql = ("SELECT COUNT(*) c, COALESCE(SUM(quantity),0) q "
                       "FROM inventory WHERE quantity>0 AND expiry_date<>'' "
                       "AND date(expiry_date) >= date('now','localtime') "
                       "AND date(expiry_date) <= date('now','localtime',?)")
                p = [f"+{days} days"]
            r = d.execute(sql + w_cond, p + params).fetchone()
            buckets[label] = {"rows": r["c"], "quantity": r["q"]}

    qty = float(row["qty"] or 0)
    hint = ""
    if int(row["rows_"] or 0) == 0:
        hint = ("这个仓还没有任何库存。真实库存要靠「采购 → 到货入库」产生，"
                "或者用「库存效期补录」把现有存货补进去。")
    elif int(row["no_exp_rows"] or 0) > 0:
        hint = (f"有 {int(row['no_exp_rows'])} 行库存（共 {int(row['no_exp_qty'])} 件）"
                f"没有到期日 —— 临期预警和先进先出都靠它，建议先补录。")

    return {
        "total_quantity": qty,
        "total_amount": round(float(row["amount"] or 0), 2),
        "sku_count": int(row["skus"] or 0),
        "batch_rows": int(row["rows_"] or 0),
        "missing_expiry_rows": int(row["no_exp_rows"] or 0),
        "missing_expiry_quantity": float(row["no_exp_qty"] or 0),
        "missing_batch_no_rows": int(row["no_batch"] or 0),
        "expiring": buckets,
        "by_warehouse": by_wh,
        "filter_warehouse_id": warehouse_id,
        "empty_hint": hint,
        "thresholds": {"critical_days": EXPIRY_CRITICAL_DAYS, "warning_days": EXPIRY_WARNING_DAYS},
    }


@router.get("/stock/expiring")
def psi_stock_expiring(request: Request, days: int = 30):
    """临期清单（复用既有 `get_expiry_alerts`，未满 `days` 天到期）。"""
    _auth(request)
    rows = db.get_expiry_alerts(days)
    return {"rows": rows, "count": len(rows), "days": days}


# ────────────────────────────────────────────────────────────
# 采购（读取走委派；批量操作 = **编排既有单动作原语**，不重写业务判据）
# ────────────────────────────────────────────────────────────
@router.get("/purchase-orders")
def psi_list_purchase_orders(request: Request, status: str = "", supplier_id: int = 0,
                             date_from: str = "", date_to: str = "",
                             limit: int = 100, offset: int = 0,
                             keyword: str = "", warehouse_id: int = 0,
                             creator: str = "", only_marked: bool = False,
                             exclude_status: str = "", source: str = "",
                             print_state: str = "", product_keyword: str = "",
                             returnable: bool = False,
                             department_id: int = 0, handler: str = "", auditor: str = "", mark: str = "",
                             order_by: str = "", order_dir: str = ""):
    """采购单列表（v403 扩展：对齐舟谱列表页的筛选与列）。

    新增查询参数（全部默认空 = 不筛）：
      · `keyword`        单号 / 供应商 / 备注 模糊搜索
      · `warehouse_id`   仓库
      · `creator`        创建人（用户 id 或姓名，见 `_creator_names`）
      · `only_marked`    只看「已标记」
      · `exclude_status` 服务端排除的状态（逗号分隔）。
        🔴 侧栏「采购单 / 采购退货单」是**同一条 path + query** 区分，排除**必须**走这里 ——
        前端「先分页再 filter」会让每页少几行、`total` 对不上、翻页跳记录。
      · v408（P1-3）：`source`（来源，精确）/ `print_state`（`printed`|`unprinted`）/
        `product_keyword`（按明细商品名或条码找单）。
      · v470：`order_by` / `order_dir` —— **服务端排序**（前端表头点击）。默认空 = 不排 ⇒
        回落 `po.id DESC`（与旧行为逐字一致）。`order_by` 走 `_PO_ORDER_SQL` 白名单
        （非法键回落 `po.id`，防注入）；`order_dir` 只认 `asc`，其余按 `desc`。
        🔴 本列表**服务端分页**，排序必须在 SQL 里做 —— 前端对当前页 20 行重排，翻页即散架。
        🔴 **本函数必须逐个列出来**（不能靠 `**kwargs` 兜）：FastAPI 只把**签名里声明过**的
           查询参数交给函数，未声明的会被**静默丢弃** ⇒ 界面有筛选框、点了没反应、零报错。
        ⚠️ 本端点**没有**「审核人筛选」参数：v408（P1-7）起 `auditor_id` 已有值，技术上可做，
           但报告 P1-7 只要求**列**（显示），不要求筛 ⇒ 本轮不加，避免超范围。
           ⚠️ 下面「⚠️ 审核人筛选做不了（全系统没记过）」这类旧说法已作废 —— 见
           `purchase_order_approve` 的 v408 段。

    响应 = 既有 `{orders, total}` ＋
      · `counts`  —— 状态页签计数（**忽略 status 筛选**，保留其它筛选）
      · `summary` —— 底部合计行：订单金额 / 入库金额 / 已结款 / 未结款
      · 每行 ＋ `creator_name`（创建人姓名，主库解析）＋ `auditor_name`（v408 P1-7，审核人，主库解析）
        ＋ `has_items`（是否有明细行）
      · v410（P2-3）每行再 ＋ `last_op_name` / `last_print_name`（最后操作人 / 最后打印人，
        主库解析）。时间列 `last_op_at` / `last_print_at` 由 `po.*` 直接带出。

    🔴 「入库金额 / 订单数量」对 79 张历史舟谱导入单是**空**，这是事实：旧导入器
    （`import_zhoupu.py`）只写表头。`has_items=False` 就是给界面用来把它们显示成 `—`
    而不是 `¥0.00`（后者会被读成「入库了 0 元」，是把「不知道」伪装成「是 0」）。
    """
    u = _auth(request)
    # v526（P1-1 第二期）：行级隔离 —— 销售员只看自己建的单（与 `routers/sales.py::list_sale` 的 B1 同义）。
    #   `purchase_orders.operator_id` 存的是**用户 id 字符串**（建单处 `operator_id=str(_auth(request).get("id"))`），
    #   故用 `str(u["id"])` 精确匹配；其余角色（boss/会计/主管）放行，沿用传入的 `creator` 筛选。
    if u.get("role") == "sales":
        creator = str(u.get("id") or "")
    r = _legacy_list_purchases(status, supplier_id, date_from, date_to, limit, offset,
                               keyword=keyword, warehouse_id=warehouse_id,
                               creator=creator, only_marked=only_marked,
                               exclude_status=exclude_status, source=source,
                               print_state=print_state, product_keyword=product_keyword,
                               returnable=returnable,
                               department_id=department_id, handler=handler, auditor=auditor, mark=mark,
                               order_by=order_by, order_dir=order_dir)
    rows = r.get("orders") or []
    # v408（P1-7）：审核人走**同一套解析**（只存 id、显示名现解析），不另写一套。
    #   ⚠️ 合并成一次 `_creator_names` 调用而不是调两次：它读**主库**，每张列表翻页都会跑，
    #      两次调用 = 两倍查询。同一批 id 一次拿全即可。
    #   v410（P2-3）：「最后操作人 / 最后打印人」并入**同一批** —— 现在是 4 个来源列一次查完。
    #      ⚠️ 仍然只调 `_creator_names` **一次**：每加一类人若都各调一遍，列表查询会随列数
    #      线性放大（翻一页查 4 次主库），而这种放大在界面上完全看不出来、只会变慢。
    _ids = ([x.get("operator_id") for x in rows] + [x.get("auditor_id") for x in rows]
            + [x.get("last_op_by") for x in rows] + [x.get("last_print_by") for x in rows])
    names = _creator_names(_ids)
    for x in rows:
        x["creator_name"] = names.get(str(x.get("operator_id") or "").strip(), "")
        x["auditor_name"] = names.get(str(x.get("auditor_id") or "").strip(), "")
        # v410（P2-3）：只存 id、显示名现解析（与 `auditor_id` 同一套纪律）。
        #   ⚠️ **不**用 `x.get(...) or '未知用户'` 兜底：人没记就是没记，界面显示 `—`，
        #   编一个"看起来有答案"的假值正是本仓要消灭的做法（「没有」≠「是零」）。
        x["last_op_name"] = names.get(str(x.get("last_op_by") or "").strip(), "")
        x["last_print_name"] = names.get(str(x.get("last_print_by") or "").strip(), "")
        # 「有没有明细」是**一等事实**：界面靠它决定「订单数量 / 入库金额」显示数字还是 `—`。
        x["has_items"] = int(x.get("item_count") or 0) > 0
    return r


_BATCH_OPS = {
    "approve": "审核",
    "unapprove": "反审核",
    "cancel": "取消",
    "print": "打印",
    "mark": "标记",
    "unmark": "删标记",
    "note": "添加备注",
}

# v532：销售单 / 调拨单的批量操作白名单 —— 刻意**各自独立**的常量，不并进 `_BATCH_OPS`：
#   采购的 `print`/`mark` 等 op 在销售侧根本没有对应动作（销售单没有标记/备注批量入口），
#   合并成一个字典会让「这个 op 到底支持哪些单据」失去类型约束 ⇒ 传错单据种类也照收。
_SALE_BATCH_OPS = {
    "deliver": "发货",
    "sign": "签收",
    "cancel": "取消",
    # v532c：用词收敛到「驳回」—— 全系统状态列 / 详情页 / 调拨页 toast 一律说「驳回」
    #   （`psiLabels.js` 的 `SO_STATUS.rejected = '已驳回'`、`InvSaleDetail.vue`
    #    「这一张被驳回了」、调拨页「已驳回，退回草稿」），**没有任何一处说「拒绝」**。
    #   后端写「拒绝」是孤例 ⇒ 菜单「驳回」+ 状态列「已驳回」+ 结果条「拒绝：成功 3 张」
    #   仍是两个说法。只是显示串，不影响 `sale_order_reject` 的任何判据。
    "reject": "驳回",
}

_TRANSFER_BATCH_OPS = {
    "complete": "过账",
    # v997（P2）：追加备注（对齐舟谱「批量操作 › 追加备注」）。
    #   ⚠️ 它**不动**状态/库存/金额，只往 note 末尾追加一行「时间 + 操作人」。
    #      实现见 `db.transfer_order_append_note`（为什么是追加不是覆盖，写在那里）。
    "note": "追加备注",
    # v999（P2）：批量快捷标签（打标 / 删标）—— 只改 transfer_orders.mark 一列，
    #   不碰状态 / 库存 / 金额。标签取值白名单见 db._TRANSFER_MARKS。
    "mark": "加标记",
    "unmark": "删标记",
}


@router.post("/purchase-orders/batch")
async def psi_batch_purchase_orders(request: Request):
    """批量操作（对齐舟谱「批量操作 ▾」）。

    body: `{"op": "approve|unapprove|cancel|print|mark|unmark|note", "ids": [1,2,3],
            "mark": "要标记的内容（op=mark 时）", "note": "要追加的备注（op=note 时）"}`

    🔴 **逐单显式回报，绝不回一个笼统的 `success=true`**（薄壳纪律 3）：
    「批量审核 20 张，实际成了 12 张」如果只回 `true`，用户会以为 20 张都审了 ——
    这正是「零报错的静默失效」。所以返回：

      · `results`   逐单 `{id, ok, reason?}`（失败必须带**原因**，否则用户无法行动）
      · `ok_count` / `fail_count`
      · `counts`（op=print 时）逐单新的打印数，供前端就地更新而不重拉整页

    ⚠️ 业务判据**一条都没在这里重写**：审核/反审核/取消/打印/标记/备注的规则分别住在
    `db.queries.purchases.purchase_order_*` 里（它们是单动作函数），本端点只做
    「校验入参 → 循环调用 → 汇总结果」。同一条规则出现第二个实现即缺陷。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体必须是对象")

    op = str(body.get("op") or "").strip()
    if op not in _BATCH_OPS:
        raise HTTPException(400, f"不支持的批量操作：{op or '(空)'}；"
                                 f"可选 {'/'.join(_BATCH_OPS)}")
    raw_ids = body.get("ids") or []
    if not isinstance(raw_ids, list):
        raise HTTPException(400, "ids 必须是数组")
    ids = []
    for x in raw_ids:
        try:
            i = int(x)
        except (TypeError, ValueError):
            raise HTTPException(400, f"单据 id 不是整数：{x!r}")
        if i > 0 and i not in ids:
            ids.append(i)
    if not ids:
        raise HTTPException(400, "请先选择要操作的单据")

    results = []
    extra = {}

    if op in ("approve", "unapprove", "cancel"):
        fn = {"approve": _db_po_approve, "unapprove": _db_po_unapprove,
              "cancel": _db_po_cancel}[op]
        # 🔴 v408（P1-7）：审核必须把**当前登录人**传进去当 `auditor_id`。
        #    不传 ⇒ `purchase_order_approve` 拿不到人 ⇒ 库里 `auditor_id` 恒空 ⇒
        #    列表「审核人」列恒显示 `—`（正是「恒空恒 0 且零报错 = 静默失效」）。
        #    口径：函数内部「只在为空时写」⇒ 重复审核不会把首次审核人顶掉。
        #    ⚠️ 只有 approve 需要传人；unapprove 是**清**审核人、cancel 不涉及审核。
        #
        # 🔴 v410（P2-3）：**同一批操作还要再传一次人**，这次是 `operator_id`（末位参数），
        #    用来盖「最后操作」章。为什么不能把上面那个 `_auditor` 直接复用掉：
        #      · 上面只给 approve 传（unapprove / cancel 传空串）⇒ 照抄会让反审核 / 作废不盖章；
        #      · 两者更新规则相反：`auditor_id` 保留**首次**，`last_op_by` 刷成**本次**
        #        （详见 `purchase_order_approve` 的 v410 段）⇒ 必须各传各的。
        _auditor = str(u.get("id") or "") if op == "approve" else ""
        _oper = str(u.get("id") or "")
        # 🔴 v1007（阶段 0-1）：审批留痕（`approval_history`）要的是**姓名**，不是 id。
        #    与上面「`auditor_id` 只存 id、显示名现解析」并不矛盾：那边是**当前字段**（名字改了
        #    就该跟着改），这边是**历史快照**（谁在哪天批的，事后不该被改名改写）。
        #    取不到就空串 ⇒ 界面显示 `—`，**绝不**把 id 塞进姓名列冒充一个人。
        _who = str(u.get("display_name") or u.get("username") or "").strip()
        _cmt = str(body.get("comment") or "").strip()
        for i in ids:
            try:
                # ⚠️ 三个 op 的入参**各不相同**（cancel 没有留痕参数），不能共用一个调用形态：
                #    用 `**kwargs` 一把梭会让 cancel 抛 TypeError，而它恰好是"作废"——
                #    静默作废失败比报错更危险。
                if op == "approve":
                    rr = fn(i, _auditor, _oper, approver_name=_who, comment=_cmt) or {}
                elif op == "unapprove":
                    rr = fn(i, _oper, approver_name=_who, comment=_cmt) or {}
                else:                      # cancel
                    rr = fn(i, _oper) or {}
                results.append({"id": i, "ok": bool(rr.get("ok")),
                                "reason": rr.get("reason", ""),
                                "status": rr.get("status", ""),
                                # 留痕写没写进去如实回报：写失败时服务端只有一条 warning，
                                # 若界面不说明，用户会以为「日志里有记录」而其实没有。
                                "approval_logged": bool(rr.get("approval_logged"))})
            except Exception as e:
                # 单张失败不能带塌整批 —— 但必须**如实记下这一张失败**及其原因。
                results.append({"id": i, "ok": False, "reason": f"执行异常：{e}"})
    elif op == "print":
        # v410（P2-3）：打印要盖的是「**最后打印**」章 ⇒ 必须传人，否则 `last_print_by`
        #   恒空 ⇒ 列表「最后打印人」列永远显示 `—`（又一处「恒空且零报错」）。
        rr = _db_po_bump_print(ids, str(u.get("id") or ""))
        counts = rr.get("counts") or {}
        extra["counts"] = counts
        for i in ids:
            if i in counts:
                results.append({"id": i, "ok": True, "print_count": counts[i]})
            else:
                # 打印数没回来说明这单不存在（UPDATE 没命中）—— 不假装成功。
                results.append({"id": i, "ok": False, "reason": "单据不存在"})
    elif op in ("mark", "unmark"):
        m = str(body.get("mark") or "").strip() if op == "mark" else ""
        rr = _db_po_mark(ids, m, str(u.get("id") or ""))  # v410：盖「最后操作」章
        extra["mark"] = m
        # UPDATE ... IN (...) 是**批量一条语句**：无法逐单区分（要么都命中要么都不命中），
        # 所以这里如实说明「影响 N 张」，不逐个伪造 ok=True。
        n = int(rr.get("updated") or 0)
        results = [{"id": i, "ok": True} for i in ids[:n]] + \
                  [{"id": i, "ok": False, "reason": "单据不存在"} for i in ids[n:]]
    else:  # note
        t = str(body.get("note") or "").strip()
        if not t:
            raise HTTPException(400, "备注内容不能为空")
        rr = _db_po_append_note(ids, t, str(u.get("id") or ""))  # v410：盖「最后操作」章
        n = int(rr.get("changed") or 0)
        results = [{"id": i, "ok": True} for i in ids[:n]] + \
                  [{"id": i, "ok": False, "reason": "单据不存在"} for i in ids[n:]]

    ok_count = sum(1 for x in results if x.get("ok"))
    fail_count = len(results) - ok_count
    # 留痕：把**失败的那几张**写进 ref_id，便于事后回答「哪几张没成」。
    _failed_ids = ",".join(str(x["id"]) for x in results if not x.get("ok"))[:400]
    try:
        db.audit_log(u.get("display_name") or u.get("username") or "",
                     f"批量{_BATCH_OPS[op]}采购单 {len(ids)} 张"
                     f"（成功 {ok_count} / 失败 {fail_count}）",
                     "inventory", _failed_ids, f"op={op}")
    except Exception as e:
        # 审计写不进去**不影响业务结果**，但绝不能静默 —— 它是安全留痕。
        logging.getLogger("hergent").warning(f"[psi] 批量采购单审计留痕失败: {e}")

    return {"op": op, "op_label": _BATCH_OPS[op], "requested": len(ids),
            "ok_count": ok_count, "fail_count": fail_count,
            "results": results, **extra}


@router.post("/sale-orders/batch")
async def psi_batch_sale_orders(request: Request):
    """批量操作销售单（对齐舟谱「批量操作 ▾」）。

    body: `{"op": "deliver|sign|cancel|reject", "ids": [1,2,3]}`

    🔴 **逐单显式回报，绝不回一个笼统的 `success=true`**（薄壳纪律 3，与采购批量同口径）：
    批量发货 20 张实际成了 12 张，如果只回 `true`，用户会以为 20 张都发了 —— 库存和
    AR 却只动了 12 张。所以逐单回 `{id, ok, reason?, status?}`，失败必须带**原因**。

    ⚠️ 业务判据**一条都没在这里重写**：发货的闸门与 FEFO 批次扣减在 `sale_order_deliver`、
    签收的 AR 生成在 `sale_order_sign`、取消的状态白名单在 `sale_order_cancel`、
    拒绝的落库在 `sale_order_reject`。本端点只做「校验入参 → 循环调用 → 汇总结果」。

    🔴 操作人参数的口径（**照抄各委派函数的签名，不多传一个**）：
      · `sale_order_deliver(oid)` / `sale_order_sign(oid)` —— **只有一个参数**，
        多传一个位置参数 ⇒ 当场 `TypeError` ⇒ 整批变 500（一张单的调用错误毁掉整批）。
      · `sale_order_cancel(oid, operator_id)` / `sale_order_reject(oid, operator_id)`
        —— 这两条才传 `str(u.get("id") or "")`，落「最后操作人」。

    🔴 v532b 归属校验（越权洞，本轮补）：`role == 'sales'` 的用户逐单校验归属，
    不匹配的那一单记 `{"id": oid, "ok": False, "reason": "不是你创建的单据，无权操作"}`
    然后 `continue` —— **不 raise、不塌整批**，其余单照常执行。
    为什么必须在这里补：数据层那四个函数是**单动作**的，不含归属判据；而销售员的
    "开门"正是老板在权限页勾 `inventory` 模块实现的（`/api/psi` 前缀即 `inventory`）
    ⇒ 勾了模块的销售员能直接进来，**传别人的单 id 就能批量取消/出库别人的单**。
    判据复用 `_doc_owner_ok`（`core.py:489`）—— 它是全库唯一的归属判据，
    「同一条规则出现第二个实现即缺陷」，这里不新写一套。

    📌 v532b 修好了 `sale_order_reject`（见 `db/queries/sales.py` 该函数 docstring）：
    原先它 `SET ... updated_at=...` 而 `sale_orders.updated_at` **全仓无迁移建过**
    ⇒ 调用即 `OperationalError`；且没有 `return`。现已删掉该列赋值、闸门下沉、带 return。

    ⚠️ 老域 `POST /api/sale-orders/batch-sign`（`routers/sales.py`）—— **前端已无调用**，
       是孤儿端点，**勿复用**（本端点是它的正当继任者）。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体必须是对象")

    op = str(body.get("op") or "").strip()
    if op not in _SALE_BATCH_OPS:
        raise HTTPException(400, f"不支持的批量操作：{op or '(空)'}；"
                                 f"可选 {'/'.join(_SALE_BATCH_OPS)}")
    raw_ids = body.get("ids") or []
    if not isinstance(raw_ids, list):
        raise HTTPException(400, "ids 必须是数组")
    ids = []
    for x in raw_ids:
        try:
            i = int(x)
        except (TypeError, ValueError):
            raise HTTPException(400, f"单据 id 不是整数：{x!r}")
        if i > 0 and i not in ids:
            ids.append(i)
    if not ids:
        raise HTTPException(400, "请先选择要操作的单据")
    if len(ids) > _BATCH_IDS_MAX:
        raise HTTPException(400, f"一次最多操作 {_BATCH_IDS_MAX} 张单据，请分批操作")

    _oper = str(u.get("id") or "")
    results = []

    for i in ids:
        # 🔴 v532b 归属校验：销售员只能动自己创建的单（见本函数 docstring）。
        #    ⚠️ 取单**自己包 try/except**：批量端点绝不能因为"查一张单"抛异常就把整批打塌，
        #       也绝不能在这里 raise 4xx（那会让同批里本该成功的单全部丢失结果）。
        #    ⚠️ `_doc_owner_ok` 对非 `sales` 角色直接放行（boss/admin/supervisor/accountant
        #       不受限），对 sales 比对 `operator_id`/`operator` 与本人 id/姓名。
        #    🔴 v532c P2-3：**「不存在 / 读单抛异常 / 越权」三态分开报**。原来三态共用一句
        #       「不是你创建的单据，无权操作」，一旦 `sale_order_get` 抛异常（列缺了、
        #       表锁了、SQL 写歪了），整批每一单都报"无权" ⇒ 老板去查权限而查不到真因。
        #       fail-closed 的判据**不变**（三态一律拒绝该单），变的只是**说真话**。
        try:
            _o = db.sale_order_get(i)
        except Exception as e:
            results.append({"id": i, "ok": False,
                            "reason": f"读取单据失败：{type(e).__name__}: {e}"})
            continue
        if not _o:
            results.append({"id": i, "ok": False, "reason": "单据不存在"})
            continue
        if not _doc_owner_ok(_o.get("order"), u):
            results.append({"id": i, "ok": False,
                            "reason": "不是你创建的单据，无权操作"})
            continue
        try:
            # 🔴 只有 cancel / reject 收操作人；deliver / sign 只收 oid（见函数 docstring）。
            rr = (_db_so_deliver(i) if op == "deliver" else
                  _db_so_sign(i) if op == "sign" else
                  _db_so_cancel(i, _oper) if op == "cancel" else
                  _db_so_reject(i, _oper))
        except Exception as e:
            # 单张失败不能带塌整批 —— 但必须**如实记下这一张失败**及其原因。
            # ⚠️ reason 里带上异常类型名：这样「真 bug」和业务拒绝在逐单回报里能一眼分开，
            #    不会被当成"库存没动但也没报错"的静默失效糊过去。
            results.append({"id": i, "ok": False,
                            "reason": f"执行异常：{type(e).__name__}: {e}"})
            continue
        # 🔴 成败判据的唯一口径：**返回 dict 且带 `error` 键 = 失败**，其余 = 成功。
        #    ⚠️ 反过来写（`isinstance(rr, dict) and rr.get('ok')`）会把所有数据层函数
        #       **全部误判成失败** —— 它们成功时返回的是**业务结果 dict**（没有 `ok` 键）。
        #       （v532b 之前 `sale_order_reject` 甚至连 return 都没有、成功返回 `None`，
        #        现在已与 `sale_order_cancel` 同构；这个判据在两种情况下都成立。）
        if isinstance(rr, dict) and "error" in rr:
            results.append({"id": i, "ok": False,
                            "reason": _err_reason(rr),
                            "status": rr.get("status", "")})
        else:
            results.append({"id": i, "ok": True,
                            "status": (rr.get("status", "") if isinstance(rr, dict) else "")})

    ok_count = sum(1 for x in results if x.get("ok"))
    fail_count = len(results) - ok_count
    # 留痕：把**失败的那几张**写进 ref_id，便于事后回答「哪几张没成」。
    _failed_ids = ",".join(str(x["id"]) for x in results if not x.get("ok"))[:400]
    try:
        db.audit_log(u.get("display_name") or u.get("username") or "",
                     f"批量{_SALE_BATCH_OPS[op]}销售单 {len(ids)} 张"
                     f"（成功 {ok_count} / 失败 {fail_count}）",
                     "inventory", _failed_ids, f"op={op}")
    except Exception as e:
        # 审计写不进去**不影响业务结果**，但绝不能静默 —— 它是安全留痕。
        logging.getLogger("hergent").warning(f"[psi] 批量销售单审计留痕失败: {e}")

    return {"ok": True, "op": op, "op_label": _SALE_BATCH_OPS[op],
            "requested": len(ids), "ok_count": ok_count, "fail_count": fail_count,
            "results": results}


@router.post("/purchase-orders/{oid}/print")
def psi_print_purchase_order(oid: int, request: Request):
    """单张「打印」计数（`print_count += 1`）。

    🔴 这里**只记数、不生成任何文件**：真正的打印由浏览器 `window.print()` 完成。
    为什么仍旧落库：舟谱列表的「打印数」是老板判断「这张单到底打没打给供应商」的依据；
    只在前端打印而库里不记，刷新一下那个数字就回 0 —— 列是空的、功能是假的。

    v410（P2-3）：与批量端点同一口径 —— 把登录人传进去盖「最后打印」章。
    ⚠️ 原先这里 `_auth(request)` 的返回值是**丢弃**的（只做鉴权）⇒ 现在必须接住，
    否则单张打印这条路径的 `last_print_by` 恒空（批量打印却有值，两边不一致）。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o:
        raise HTTPException(404, "订单不存在")
    rr = _db_po_bump_print([oid], str(u.get("id") or ""))
    return {"success": True, "order_id": oid, **rr}


@router.post("/purchase-orders/{oid}/issue")
def psi_issue_purchase_order(oid: int, request: Request):
    """采购单「发单」—— 把已审核通过（confirmed）的采购单正式下发给供应商（v481 P2-②）。

    🔴 与 `psi_print_purchase_order` 同一薄壳范式：只做**鉴权 + 归属校验 + 逐单回报**，
    业务判据全部在 `purchase_order_issue`（数据层单动作函数）里。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o:
        raise HTTPException(404, "订单不存在")
    rr = _db_po_issue(oid, str(u.get("id") or ""))
    if not rr.get("ok"):
        raise HTTPException(400, rr.get("reason") or "发单失败")
    return {"success": True, "order_id": oid, **rr}


@router.post("/purchase-orders")
async def psi_create_purchase_order(request: Request):
    """建采购单 —— 委派 `routers.purchase.create_purchase`（校验/审批阈值全在那里）。

    明细可带 `batch_no` / `expiry_date` / `production_date`（v392 起**如实落库**，
    入库时由 `purchase_order_confirm` 逐行读走）。表单头可带 `order_date`（单据日期，
    留空 = 建单当天）/ `expected_date`（预计到货日期）—— v403 起这两个字段才真的**存得进去**
    （此前 Pydantic 模型里没有它们，前端传了被 `extra='ignore'` **静默丢弃**）。
    只校验日期格式，不合规 → 400（不静默）。
    """
    _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    bad = _bad_batch_dates(body.get("items") if isinstance(body, dict) else None)
    if bad:
        raise HTTPException(
            400,
            f"批次日期格式不正确：{'、'.join(bad)} 需要 YYYY-MM-DD（例如 2026-10-07）；"
            "不需要登记效期可留空。",
        )
    bad_doc = _bad_doc_dates(body)
    if bad_doc:
        raise HTTPException(
            400,
            f"日期格式不正确：{'、'.join(bad_doc)} 需要 YYYY-MM-DD（例如 2026-10-08）。",
        )
    # `request.json()` 在 Starlette 里是带缓存的 ⇒ 委派时再读一次不会丢 body
    return await _legacy_create_purchase(request)


@router.get("/purchase-orders/{oid}")
def psi_get_purchase_order(oid: int, request: Request):
    """单张采购单 + 明细。

    v404：给 `order` 补一个 `creator_name`（详情页要显示「创建人」姓名）。
    🔴 补它是因为 v403 只在**列表端点**解析了创建人 ⇒ 详情页当时拿到的只有内部
       `operator_id`，界面只能显示「—」—— 那等于**谎报「这张单没人建」**。
       这里仍走**同一个** `_creator_names`（id/username/display_name 三路 + 读主库），
       不另写一份解析。解析失败**留痕**并让该字段缺省，界面显示 `—`，不编名字。
    """
    r = _raise_if_exc(_legacy_get_purchase(oid, request))
    try:
        _o = r.get("order") if isinstance(r, dict) else None
        if _o is not None:
            _key = str(_o.get("operator_id") or "").strip()
            _o["creator_name"] = _creator_names([_key]).get(_key, "")
            # v408（P0-5）「经办人 / 部门」的**显示名**：与 `creator_name` 同一条纪律
            #   —— 内部 id 不流到界面。缺值一律空串 ⇒ 界面显示 `—`（不编）。
            #   ⚠️ `handler` 与 `operator_id` 同取值域（都是 users.id），所以复用
            #      `_creator_names`；但它**不是**创建人，是两个字段，别混。
            _hk = str(_o.get("handler") or "").strip()
            _o["handler_name"] = _creator_names([_hk]).get(_hk, "") if _hk else ""
            # v408（P1-7）审核人：**与创建人同一条纪律**（内部 id 不流到界面）。
            #   ⚠️ `auditor_id` 是 v408 才加的列 —— 老库/未迁移的库里**可能没有这一列**，
            #      `_o.get("auditor_id")` 取到 `None` ⇒ 空串 ⇒ 界面显示 `—`，**不会报错**
            #      （这正是「空则不加列」那一族写法的好处：缺列是可降级的，不是崩溃）。
            _ak = str(_o.get("auditor_id") or "").strip()
            _o["auditor_name"] = _creator_names([_ak]).get(_ak, "") if _ak else ""
            _dk = str(_o.get("department_id") or "").strip()
            _o["department_name"] = _department_names([_dk]).get(_dk, "") if _dk else ""
            # v525d：把审批链快照 + 当前节点透传给详情页（前端据此展示进度、门禁「通过/驳回」按钮）。
            #   采购单用 SELECT *，列本就在；这里显式兜底，避免 legacy getter 改了投影导致字段丢失。
            _o["approval_node"] = int(_o.get("approval_node") or 0)
            _o["approval_chain"] = _o.get("approval_chain") or ""
    except Exception as e:
        logging.getLogger("hergent").warning(f"[psi] 详情页 creator_name 解析失败: {e}")
    return r


@router.put("/purchase-orders/{oid}")
async def psi_update_purchase_order(oid: int, request: Request):
    """P1-4 编辑一张尚未入库的采购单（draft / pending_approval / cancelled）。

    🔴 闸门在**数据层**（`purchase_order_update`）：已 `confirmed` / `received` / `partial` /
    `returned` 的单直接返回 `ok=False`，这里转成 400 如实报出，不假装成功。
    明细可带批次三列（与建单同一套纪律）；日期格式本地校验，不合规 → 400（不静默）。
    """
    _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体必须是对象")
    bad = _bad_batch_dates(body.get("items"))
    if bad:
        raise HTTPException(
            400,
            f"批次日期格式不正确：{'、'.join(bad)} 需要 YYYY-MM-DD（例如 2026-10-07）；"
            "不需要登记效期可留空。",
        )
    bad_doc = _bad_doc_dates(body)
    if bad_doc:
        raise HTTPException(
            400,
            f"日期格式不正确：{'、'.join(bad_doc)} 需要 YYYY-MM-DD（例如 2026-10-08）。",
        )
    _op = str(_auth(request).get("id") or "")
    res = _db_po_update(
        oid, supplier_id=int(body.get("supplier_id") or 0),
        items=body.get("items") or [], warehouse_id=int(body.get("warehouse_id") or 1),
        note=str(body.get("note") or ""), operator_id=_op,
        expected_date=str(body.get("expected_date") or ""),
        order_date=str(body.get("order_date") or ""),
        handler=str(body.get("handler") or ""),
        department_id=int(body.get("department_id") or 0),
        mark=str(body.get("mark") or ""),
        extra=body.get("extra") if isinstance(body.get("extra"), dict) else None,
        source=str(body.get("source") or ""),
    )
    if not res.get("ok"):
        raise HTTPException(400, res.get("error") or "保存失败")
    return res


@router.put("/purchase-orders/{oid}/header")
async def psi_update_purchase_header(oid: int, request: Request):
    """v452-followup（O10）／v453（R5）：行内编辑采购单头部的**安全字段**。

    与上方 `psi_update_purchase_order`（全量编辑，仅未入库单）**刻意分开**成子资源：
    这里只写描述性与归属类列，**不限制单据状态**（已确认 / 已入库单也能改备注、
    预计到货、经办人、部门、单据日期 —— 它们不影响账本 / 库存 / 应付）。
    全量编辑仍走上方端点（保留其「改已发生事实必须拦在未入库」的硬边界）。
    模块归属：路径命中 `/api/psi` ⇒ 中间件映射为 `inventory`（见 `_PATH_MODULE_MAP`），
    默认只有 boss / admin 持有；前端侧用 `canWrite`（= canDo('inventory','create')）收口入口。

    🔴 薄壳纪律（v453 逐字沿用）：路由**只做取参与转交**，一列都不自己拼 SQL ——
       允许写哪几列、每列的校验与闸门全在 `db.purchase_order_update_header` 里。
       ⚠️ 其中「已入库的单不许改**成另一个**仓库」是唯一的状态硬闸门，
       它也在 db 层（货已经进了某个仓，改单据仓库会造成库存与单据静默分叉）。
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
    # v453：允许的键**白名单式**取参 —— 调用方多传的键一律忽略（薄壳绝不代写）。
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



# ────────────────────────────────────────────────────────────
# v415（P2-7）采购单「自定义字段」——定义管理 4 条 + 值写入 1 条
#   全部走 `/api/psi` ⇒ 自动继承模块 `inventory` 的裁决
#   （`_PATH_MODULE_MAP["/api/psi"] = "inventory"`，默认只有 boss/admin 持有）。
#   🔴 定义层与校验层**零新增实现** —— 全部委派 `db/queries/forecast_columns.py`
#      （v161 为报单矩阵造的唯一实现；v415 只是把它扩到采购单作用域）。
#      本文件**不写**"字段存不存在 / 值是不是数字"的判据 —— 抄两份必然在边界上分岔。
#   三条纪律（与 `routers/forecast_config.py` 的 columns 那一组**逐字同构**）：
#     · 非法输入一律 **400 + ValueError 原文**，绝不静默改写 / 静默丢弃；
#     · 「删定义」与「清掉所有单据上的值」是**同一件事的两半**，由引擎同事务完成，
#       路由层只转发、**不拆开做**（拆开会留孤儿键 ⇒ 下次同名新字段继承旧值）；
#     · 值只能从这一条入口写，前端不许自己拼更新语句。
# ────────────────────────────────────────────────────────────

_CF_MODULE = db.MODULE_PURCHASE_ORDERS


@router.get("/purchase-custom-fields")
def psi_list_purchase_custom_fields(request: Request):
    """采购单自定义字段**定义**清单。返回 `{"columns": {"module","system","custom"}}`。

    ⚠️ `system` 对采购单作用域**恒为空数组**（该作用域不登记系统列 ——
       "哪些列不可删"的唯一源是前端 `PO_COLS`，在这里再登记一份就是第二份事实）。
    """
    _auth(request)
    try:
        return {"columns": db.list_columns(_CF_MODULE)}
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/purchase-custom-fields")
async def psi_add_purchase_custom_field(request: Request):
    """新增一个采购单自定义字段。body：`{label, type}`（`type` ∈ `text` / `number`）。

    ⚠️ 名字上限 12 字、整租户上限 30 个 —— 判据都由引擎定，这里只转发。
    """
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体格式不正确")
    try:
        return {"success": True,
                "column": db.add_column(_CF_MODULE, d.get("label"), d.get("type") or "text")}
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.put("/purchase-custom-fields/{key}")
async def psi_update_purchase_custom_field(key: str, request: Request):
    """改自定义字段（显示名 / 顺序）。系统字段只读（本作用域没有系统字段）。"""
    _auth(request)
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(d, dict):
        raise HTTPException(400, "请求体格式不正确")
    try:
        return {"success": True,
                "column": db.update_column(_CF_MODULE, key,
                                           label=d.get("label"),
                                           sort_order=d.get("sort_order"))}
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.delete("/purchase-custom-fields/{key}")
def psi_delete_purchase_custom_field(key: str, request: Request):
    """删自定义字段，并**同事务**清掉所有采购单上该字段的值。

    🔴 返回的 `purged_products`（**历史键名**，products 时代的叫法）语义 =
       **被清掉该键的采购单张数**。界面必须如实报出来 ——
       「删了字段、N 张单上的值也一起没了」是用户要知道的事，静默清掉就是数据损失而不告知。
    """
    _auth(request)
    try:
        return {"success": True, **db.delete_column(_CF_MODULE, key)}
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.post("/purchase-orders/{oid}/extra")
async def psi_set_purchase_extra(oid: int, request: Request):
    """写一张采购单的**自定义字段值**（详情页补填用；建单时填的走建单接口）。

    body：`{values: {字段key: 值}}`；值传空串 / 空白 = **清空该字段**（≠"没提交"）。

    🔴 为什么建单走建单接口、补填才走这里：
       建单时必须与单据**同事务**落库 —— 分两次写会出现「单建成了、自定义字段没了」的
       半截状态，而用户看到的是"保存成功"（静默半截）。建单之后再改才适合独立端点。
    🔴 校验（key 必须登记过、number 列必须是数字）唯一实现在引擎里；
       失败一律 **400 + 人话**，绝不静默丢弃 —— "填了没生效"是不可诊断的。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体格式不正确")
    vals = body.get("values")
    if not isinstance(vals, dict):
        raise HTTPException(400, "values 必须是对象")
    try:
        r = db.set_column_values(_CF_MODULE, [{"id": oid, "values": vals}])
    except ValueError as e:
        raise HTTPException(400, str(e))
    # 🔴 `skipped` 必须原样上报：引擎用它**显式回报**没写成功的行。
    #    单张单据落进 skipped（编号非法 / 单据不存在）说明这次**什么都没改** ——
    #    若照旧回 success，界面会说"已保存"而库里一个字没动（静默假成功）。
    if r.get("skipped"):
        raise HTTPException(400, r["skipped"][0].get("reason") or "自定义字段未写入")
    return {"success": True, "order_id": oid, "updated": r.get("updated", 0)}


# ────────────────────────────────────────────────────────────
# v414（P2-6）详情页「转单为 → 采购退货」
#   两条端点都是**纯新增**，不改动上面任何一条既有路径：
#     · GET  /return-preview —— 可退量预览（把「已入库 − 已退」算成**小单位**）
#     · POST /return         —— 落退货单（委派 `db.purchase_return_create`）
#   🔴 为什么**不**复用既有的 `POST /api/purchase-returns`（`server.py` v26 段）：
#      ① 它归 `buying` 模块（`_PATH_MODULE_MAP`）⇒ 业务员 / 会计 / 导购都持有，
#         用它等于把「进销存只给老板」的能力闸门**当场作废**；
#      ② 它的错误分支写成 `return {"success":True,...} if ... else HTTPException(400,...)`
#         —— `return` 一个 HTTPException **不会被 FastAPI 当错误**，会被拿去序列化
#         ⇒ 客户端拿到 500 而不是那句 detail（`_raise_if_exc` 的 docstring 记的就是这个坑）。
#      走 `/api/psi` 自动继承 `inventory` 模块裁决，且错误一律 `raise`。
# ────────────────────────────────────────────────────────────

@router.get("/purchase-orders/{oid}/return-preview")
def psi_purchase_return_preview(oid: int, request: Request):
    """采购退货**可退预览**（退货建单页 `?kind=return&from_po=` 进入时读它）。

    返回 `{order, can_return, reason, items, total_amount, note}`。
    🔴 四个数量字段（`base_qty` / `received_qty` / `returned_qty` / `returnable_qty`）
       **全是小单位**；`received_qty` 是「已入库」不是订单行上那个同名的**原单位**列。
     🔴 `can_return=false` 时 `reason` 一定有人话原因，界面照显，别让用户对着点不动的按钮猜。
    ⚠️ 归属校验（`_doc_owner_ok`）与 `/receive` 同一条纪律：不是"页面藏起来就算拦住了"。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    r = db.purchase_order_return_preview(oid)
    if not r:
        raise HTTPException(404, "订单不存在")
    return r


@router.post("/purchase-orders/{oid}/return")
async def psi_purchase_return(oid: int, request: Request):
    """落一张**采购退货单**（扣库存 + 冲应付 + 把源单标成「已退货」）。

    body：`{reason?: str, items: [{product_id, product_name, quantity, unit_price}]}`
      🔴 `quantity` 与 `unit_price` 必须**成对**是**小单位**口径（数量折小单位、单价折
         「元/小单位」）—— 只折数量不折价，退货金额会差 ratio 倍，而且**零报错**
         （与 v409 在 `purchase_order_confirm` 里那条纪律是同一件事）。

    🔴 **可退上限在这里强制**（`quantity ≤ 可退余量`，「可退」的唯一实现在
       `purchase_order_return_preview`）。前端也会拦，但前端拦不住直接打接口的人；
       而退货是**不可逆**的库存动作 —— 多退的货在账上凭空消失。
       ⚠️ 不把上限校验塞进 `purchase_return_create`：那条函数还被旧端点
       `/api/purchase-returns` 与导入器共用，改判据会波及它们（既有调用方零影响优先）。
    🔴 失败一律 `raise HTTPException(400, 人话原因)`，绝不 `return` 一个 HTTPException。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体格式不正确")
    raw = body.get("items")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(400, "请至少填一行退货数量")

    prev = db.purchase_order_return_preview(oid)
    if not prev:
        raise HTTPException(404, "订单不存在")
    if not prev.get("can_return"):
        raise HTTPException(400, prev.get("reason") or "这张单没有可退的货")
    # 可退余量按 `product_id` 聚合（同一个商品在原单里有几行时，余量相加）。
    limit_map = {}
    for x in (prev.get("items") or []):
        try:
            k = int(x.get("product_id") or 0)
        except (TypeError, ValueError):
            k = 0
        limit_map[k] = limit_map.get(k, 0.0) + float(x.get("returnable_qty") or 0)

    req = []
    for it in raw:
        if not isinstance(it, dict):
            raise HTTPException(400, "退货明细格式不正确")
        try:
            pid = int(it.get("product_id") or 0)
            q = float(it.get("quantity") or 0)
            price = float(it.get("unit_price") or 0)
        except (TypeError, ValueError):
            raise HTTPException(400, "退货明细里的数量 / 单价不是数字")
        name = str(it.get("product_name") or "").strip()
        tag = name or (f"商品 {pid}" if pid else "未指定商品")
        if q <= 0:
            raise HTTPException(400, f"「{tag}」的退货数量要大于 0")
        lim = limit_map.get(pid, 0.0)
        if q > lim + 1e-6:
            raise HTTPException(
                400, f"「{tag}」退货数量 {q} 超过可退数量 {lim}（可退 = 已入库 − 已退）。")
        req.append({"product_id": pid, "product_name": name,
                    "quantity": q, "unit_price": price})

    r = db.purchase_return_create(oid, req, str(body.get("reason") or "").strip(),
                                  str(u.get("id") or ""))
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **(r if isinstance(r, dict) else {})}


@router.post("/purchase-orders/{oid}/confirm")
def psi_confirm_purchase_order(oid: int, request: Request):
    """确认 → 到货入库（逐行 `batch_in`，含应付/凭证/加权成本）。"""
    return _raise_if_exc(_legacy_confirm_purchase(oid, request))


@router.post("/purchase-orders/{oid}/receive")
async def psi_receive_purchase_order(oid: int, request: Request):
    """分批到货（部分收货）。

    🔴 **本端点是 15 个里唯一「不能委派」的一个**，原因是既有链路是坏的：
       ① `routers/purchase.py::partial_receive_purchase` 调 `db.purchase_order_partial_receive`；
       ② 而 `erp_db.py` 的 `from db.queries.purchases import (...)` **没导入这个名字**（AST 实测
          顶层名字集合不含它，且文件内无 `import *` / globals 注入、无别处再导入）；
       ③ ⇒ 老前端那条 `/api/purchase-orders/{oid}/partial-receive` 运行时 **AttributeError → 500**。
       所以这里**直连真函数** `db.queries.purchases.purchase_order_partial_receive`（函数本身是好的，
       只是没被 re-export），其余（归属校验、pydantic 校验、错误语义）与既有 handler 逐行对齐。
       ⚠️ 未顺手修老前端那条：改动面在旧仓储域、不在本批范围（已上报）。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        body = _PartialReceiveModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    r = _db_partial_receive(oid, [it.model_dump() for it in body.items],
                            str(u.get("id") or ""))  # v410：盖「最后操作」章
    if "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


# ────────────────────────────────────────────────────────────
# v404：详情页「货款 / 入库单」两个 tab（纯新增，不改上面任何一条）
#   上游函数都在 `db/queries/purchases.py`；薄壳只做鉴权 + 归属校验 + 错误语义归一。
# ────────────────────────────────────────────────────────────
class _PaymentModel(BaseModel):
    """付款登记入参。

    🔴 为什么 `amount` 用 `float` 而不是 `Decimal`：库里全是 `REAL`（`purchase_orders.paid_amount`
       / `receivables.amount` / `cash_flow.amount`），转 Decimal 反而要在写入时再转回来，
       多一次舍入。金额的有效校验（`> 0`、`≤ 未结`）在数据层用 `1e-9` 容差判 ——
       浮点比较不能写 `==`。
    ⚠️ `account` 默认「现金」：`accounts` 表种子只有 现金/微信/支付宝/银行 四个；
       传表里没有的名字时余额更新是**空操作**（`UPDATE ... WHERE name=?` 命中 0 行），
       流水照记 —— 与 `finance.payment_create` 的行为一致，不额外造币种。
    """
    amount: float
    account: str = "现金"
    note: str = ""


@router.get("/suppliers/{sid}/balance")
def psi_get_supplier_balance(sid: int, request: Request):
    """P1-1：供应商维度应付余额 / 预付余额（跨该供应商全部单据）。

    新建采购单时选了供应商即展示，让老板在开单前就看到「这供应商我们还欠多少、预先付了多少」。
    与「某张单的货款 tab」用的是**同一个** `supplier_balance`（唯一实现，不抄第二份）。
    """
    _auth(request)
    return _db_supplier_balance(sid)


@router.get("/purchase-orders/{oid}/payments")
def psi_get_purchase_payments(oid: int, request: Request):
    """「货款」tab：订单信息 + 付款流水。只读。

    ⚠️ 段数（`purchase-orders/{oid}/payments`）与 `.../confirm`、`.../receive` 相同，
       都是 `GET` 才不冲突 —— `{oid}` 是 int 类型注解，FastAPI 会把非数字段直接判 404，
       不会误匹配到上面的 `POST /purchase-orders/batch`（那个在**方法**上就分开了）。

    🔴 `cash_flow.operator_id` 存的是**内部账号 id 字符串** ⇒ 必须在这里解析成姓名再返回。
       **复用 v403 的 `_creator_names`**（它已经把 id / username / display_name 三路试过一遍，
       还带着「租户库同名表是历史克隆残留、必须读主库」那条纪律）。
       界面绝不印内部 id —— 那与「状态列印出 `received`」是同一类泄漏。
       匹配不上返回空串，界面显示 `—`（**不猜**，不写「未知用户」这种看起来有答案的假值）。
    """
    _auth(request)
    d = _db_po_payments(oid)
    if not d:
        raise HTTPException(404, "订单不存在")
    names = _creator_names([p.get("operator_id") for p in d["payments"]])
    for p in d["payments"]:
        p["operator_name"] = names.get(str(p.get("operator_id") or "").strip(), "")
    return d


@router.post("/purchase-orders/{oid}/payments")
async def psi_create_purchase_payment(oid: int, request: Request):
    """登记一笔付款（货款 tab 的「付款」按钮）。

    审核/期间/超付三道理性判断都在数据层 `purchase_payment_create` 里，
    这里只负责：鉴权 → 归属校验 → JSON 解析 → 把 `{'error':...}` 归一成 400。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        body = _PaymentModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    r = _db_po_payment_create(oid, body.amount, account=body.account, note=body.note,
                              operator_id=str(u.get("id") or ""))
    if "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


@router.get("/purchase-orders/{oid}/inbound")
def psi_get_purchase_inbound(oid: int, request: Request):
    """「入库单」tab：由本单到货事实**派生**的入库凭证（不建表、不落库）。

    返回值里带 `derived: True` / `empty: True` 两个标记，界面据此显示
    「本页是这张单的到货记录」说明或空态理由 —— **不要**渲染一张全 0 的表当空态。

    ⚠️ `head.operator_id` 与货款 tab 同一条纪律：**解析成姓名再返回**（复用 `_creator_names`），
       不让内部账号 id 流到界面上。
    """
    _auth(request)
    d = _db_po_inbound(oid)
    if not d:
        raise HTTPException(404, "订单不存在")
    if not d.get("empty"):
        _h = d.get("head") or {}
        _n = _creator_names([_h.get("operator_id")])
        _h["operator_name"] = _n.get(str(_h.get("operator_id") or "").strip(), "")
    return d


@router.get("/purchase-orders/{oid}/logs")
def psi_get_purchase_order_logs(oid: int, request: Request, product_id: int = 0):
    """「查看日志」：由**已有痕迹**合成的操作日志。**只读派生视图，不建表。**

    🔴 「有哪几类事件 / 哪些取不到操作人 / 为什么不碰 `audit_logs` 和 `inventory_logs`」
       —— 逐条写在 `db.queries.purchases.purchase_order_logs` 的 docstring 里，
       本端点只做鉴权 + 归属校验 + 把 `operator_id` 解析成姓名。
       ⚠️ 界面**必须**照那张表显示：取不到操作人的事件（v408 起只剩「已入库」）显示 `—`，
          **不许**拿创建人顶替（那是另一个事实）。
          ✅「审核」从 v408（P1-7）起**有**操作人了（`auditor_id`）；历史单仍为空 ⇒ `—`。

    ⚠️ 路由段数 = 3，与 `.../confirm`、`.../receive`、`.../inbound` 相同，靠 **GET/POST 方法**
       与字面量段区分；段数比 `/purchase-orders/{oid}`（2）多，**不会被 `{oid}` 吃掉**
       （v317「同路径先注册者胜」的检查项：段数不同 ⇒ 不冲突）。

    ⚠️ v408（P1-6）`product_id`：传了 = **只看这一行商品**的痕迹（入库 / 退货）。
       🔴 必须像这样**显式声明**成形参 —— FastAPI 只把签名里出现过的查询参数交给函数，
          没声明就被**静默丢弃**（`?product_id=5` 会安静地返回整单日志，零报错）。
          这也是「行级历史」看着生效、其实没过滤的那类坑。
       ⚠️ 行级模式下**整单事件（建单/审核/付款）会被排除**，这是**事实**不是取舍，
          理由与界面文案写在 `db.queries.purchases.purchase_order_logs` 的 docstring 里。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    d = _db_po_logs(oid, product_id=int(product_id or 0))
    if d is None:
        raise HTTPException(404, "订单不存在")
    # 与「入库单」tab 同一条纪律：内部账号 id 不流到界面 ⇒ 解析成姓名
    _ids = [str(e.get("operator") or "").strip() for e in (d.get("entries") or [])]
    _ids = [x for x in _ids if x]
    _names = _creator_names(_ids) if _ids else {}
    for e in (d.get("entries") or []):
        _k = str(e.get("operator") or "").strip()
        e["operator_name"] = _names.get(_k, "") if _k else ""
    return d


@router.get("/purchase-orders/{oid}/neighbors")
def psi_purchase_order_neighbors(oid: int, request: Request):
    """详情页「上一条 / 下一条」+ 位置读数。**只读派生视图，不建表。**

    🔴 **口径只有一条：全库 `id DESC` 顺序**（= 列表页默认视图的顺序）。为什么**不**跟随
       列表筛选、以及为什么界面必须把这个口径写出来 —— 见
       `db.queries.purchases.purchase_order_neighbors` 的 docstring。
       界面拿到的 `pos` / `total` 是**全库**语义，**不许**说成"当前筛选里的第几条"。

    ⚠️ 与 `.../logs` 同一套护栏：先验单据存在 + 归属，再取数 —— 不能只凭 `oid` 就返回
       别人的单据在第几位（`pos`/`total` 会泄漏"库里有几张单"这一事实）。

    ⚠️ 路由段数 = 3，与 `.../confirm`、`.../receive`、`.../inbound`、`.../logs` 相同，
       靠 GET/POST 方法 + 字面量段区分；段数比 `/purchase-orders/{oid}`（2）多，
       **不会被 `{oid}` 吃掉**（v317「同路径先注册者胜」检查项：段数不同 ⇒ 不冲突）。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    d = _db_po_neighbors(oid)
    if d is None:
        raise HTTPException(404, "订单不存在")
    return d


# ────────────────────────────────────────────────────────────
# v408（P1-8）采购单附件 —— 复用既有的 `attachments` 表与 `db.attachment_*`
# ────────────────────────────────────────────────────────────
PO_ATTACH_REF = "purchase_order"
"""附件在 `attachments.ref_type` 里的取值。

⚠️ 必须与 `purchase_order_logs` 用 `batch_trace` 时的 `ref_type='purchase_order'` **同一个字符串**
（`db.queries.purchases` 里就是这么写的）⇒ 两处若不一致，附件和入库痕迹就对不上同一张单。
"""
PO_ATTACH_MAX_MB = 20
"""与 `upload_security._MAX_ATTACHMENT_BYTES`（20MB）对齐。**界面预检用**；服务端另有硬校验，
不靠前端这个值兜底（前端值只是为了让用户在上传前就看到限制，而不是等 400）。"""


class _AttachmentModel(BaseModel):
    """上传入参。🔴 两个字段都**必须**显式声明 —— Pydantic 不声明时传错字段名会安静地落空值。"""
    filename: str
    data_b64: str


def _po_attach_abs(att):
    """`file_path`（形如 `/uploads/xxx.pdf`）→ **磁盘绝对路径**，并防目录穿越。

    🔴 为什么必须自己算而不是信库里的字符串：`file_path` 是写库时拼出来的，
       若将来有人往里塞 `../../etc/passwd`，直接 join 就能读到库外文件。
       ⇒ 先 `realpath` 再比对根目录前缀，越界一律当作「不存在」。
    ⚠️ 根目录 = `server/static`：与 `erp_db.attachment_create` 的落盘目录**必须一致**
       （那边是 `os.path.dirname(erp_db.__file__)/static/uploads`，本文件在 `server/routers/`
       ⇒ `../static`）。两处错开 ⇒ 上传成功但下载 404。
    """
    fp = str((att or {}).get("file_path") or "").lstrip("/")
    if not fp:
        return ""
    root = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "static"))
    p = os.path.realpath(os.path.join(root, fp))
    return p if p.startswith(root + os.sep) else ""


def _po_attach_guard(oid, aid, u):
    """附件三端点共用的护栏：单据存在 + 归属 + 附件存在 + **附件真的属于这张单**。

    🔴 最后一条是本端点的**要害**：既有通用端点 `/api/attachments/{aid}/download` 只查
       `aid`，不校验它属于谁 ⇒ 知道（或猜到）任意 aid 就能下载别人的附件。
       这里额外判 `ref_type` 与 `ref_id` 必须与本单一致，不一致一律 404
       （**不**回 403：403 会泄漏「这个 id 存在，只是你没权限」这个事实）。
    """
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    att = db.attachment_get_one(aid)
    if not att:
        raise HTTPException(404, "附件不存在")
    if str(att.get("ref_type") or "") != PO_ATTACH_REF or int(att.get("ref_id") or 0) != int(oid):
        raise HTTPException(404, "附件不存在")
    return att


@router.get("/purchase-orders/{oid}/attachments")
def psi_list_purchase_attachments(oid: int, request: Request):
    """采购单附件列表。

    🔴 与既有通用端点 `/api/attachments/{ref_type}/{ref_id}` 的区别：**这里校验归属**
    （`_doc_owner_ok`）。那套只有 `_auth` ⇒ 任意登录用户传别人的 `ref_id` 就能列出别人的附件。
    ⚠️ `operator_id` 是内部账号 id ⇒ 解析成姓名再返回（与列表端点 `creator_name` 同一条纪律）。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    items = db.get_attachments(PO_ATTACH_REF, oid) or []
    names = _creator_names([x.get("operator_id") for x in items])
    for x in items:
        x["operator_name"] = names.get(str(x.get("operator_id") or "").strip(), "")
    return {"items": items, "count": len(items), "max_mb": PO_ATTACH_MAX_MB}


@router.post("/purchase-orders/{oid}/attachments")
async def psi_upload_purchase_attachment(oid: int, request: Request):
    """上传一个附件到这张采购单。

    🔴 内容校验走 `upload_security.validate_attachment_upload`（**按文件头嗅探**，
       不信客户端给的扩展名）⇒ 把 `.exe` 改名成 `.pdf` 会被拒。与既有 `/api/attachments` 同源。
    🔴 **同名拒绝**：`attachment_create` 的磁盘名 = `{ref_type}_{ref_id}_{安全文件名}` ⇒
       同名文件第二次上传会**覆盖**第一次的文件，但库里留下**两行指向同一个文件**
       ⇒ 删其中一行会把另一行的文件也删掉（另一条变成打不开的幽灵）。
       根本修法在共享函数里，本轮不动它 ⇒ 在使用处堵住：**同名直接拒绝**并说清原因，
       让用户自己决定「删旧的」还是「改名再传」—— 不替用户静默改名，也不静默覆盖。
    """
    u = _auth(request)
    o = db.purchase_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        body = _AttachmentModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    fn = str(body.filename or "").strip()
    if not fn:
        raise HTTPException(400, "文件名不能为空")
    if any(str(x.get("filename") or "").strip() == fn
           for x in (db.get_attachments(PO_ATTACH_REF, oid) or [])):
        raise HTTPException(400, f"这张单已经有同名附件「{fn}」——"
                                 f"请先删除旧的，或改名后再传（同名会覆盖旧文件）")
    try:
        from upload_security import validate_attachment_upload
        data = validate_attachment_upload(fn, body.data_b64)
    except HTTPException:
        raise                                  # 它已经带了给用户看的原因（大小 / 类型）
    except Exception as e:
        raise HTTPException(400, f"附件校验失败：{e}")
    try:
        aid = db.attachment_create(
            ref_type=PO_ATTACH_REF, ref_id=oid, filename=fn,
            file_data_b64=base64.b64encode(data).decode(),
            operator_id=str(u.get("id") or ""))
    except ValueError as e:
        # `attachment_create` 自带的扩展名 / 大小校验抛 ValueError ⇒ 转成 400，别变 500
        raise HTTPException(400, str(e))
    return {"success": True, "id": aid,
            "items": db.get_attachments(PO_ATTACH_REF, oid) or []}


@router.delete("/purchase-orders/{oid}/attachments/{aid}")
def psi_delete_purchase_attachment(oid: int, aid: int, request: Request):
    """删除一个附件。

    ⚠️ 只删**这一行**；盘上文件由 `db.attachment_delete` 判断「还有没有别的行引用它」
       再决定删不删（防同名覆盖场景下误删别人的文件）。返回 `file_removed` 供界面留痕。
    """
    u = _auth(request)
    _po_attach_guard(oid, aid, u)
    return {"success": True, **db.attachment_delete(aid)}


@router.get("/purchase-orders/{oid}/attachments/{aid}/download")
def psi_download_purchase_attachment(oid: int, aid: int, request: Request):
    """下载 / 预览附件 —— **走鉴权端点，不走静态 URL**。

    🔴 为什么不能用库里那个 `/uploads/...`：nginx 只挂了 `/static/`（见 `hergent-erp` 站点
       配置），**没有** `/uploads` 这个 location ⇒ 那个 URL 压根打不开（存了也白存）。
       所以下载一律按 `aid` 走这里：先归属校验，再按 `file_path` 取盘上文件返回。
    ⚠️ 段数 = 5，与 `DELETE .../{aid}`（4）不同段 ⇒ 不冲突（v317 检查项）。
    """
    u = _auth(request)
    att = _po_attach_guard(oid, aid, u)
    p = _po_attach_abs(att)
    if not p or not os.path.isfile(p):
        # 🔴 文件没了要**如实说**，不要返回 200 + 空内容（那会被读成「下载成功、文件是空的」）
        raise HTTPException(404, "附件文件已不存在（可能已被清理）")
    return FileResponse(p, filename=str(att.get("filename") or "file"))


# ────────────────────────────────────────────────────────────
# v450 采购退单附件 —— 与 v408（P1-8）采购单附件**同源**
# ────────────────────────────────────────────────────────────
PR_ATTACH_REF = "purchase_return"
"""附件在 `attachments.ref_type` 里的取值（本段专用）。

🔴 为什么**不能**与采购单共用 `purchase_order`：附件表按 `(ref_type, ref_id)` 定位归属
   ⇒ 若共用同一个 ref_type，一张**采购单 #5** 与一张**退货单 #5** 的附件会互相串
   （列出来混在一起、删一个动到另一张单），而且是**零报错**的静默越界。
   ⇒ 退单必须有自己的命名空间 `purchase_return`。
⚠️ 这个字符串与 `inventory_logs.ref_type='purchase_return'`（`erp_db.purchase_return_create`
   扣库存时写入）**同名但不冲突**：两者是**完全不同的表**，各自独立命名空间；
   同名反而便于「同一张退货单在附件表与库存流水表里对得上」。
"""


def _pr_row_for_owner(oid, u):
    """取采购退单单据行 + 归属校验（v450）。越权 / 不存在一律 **404**。

    🔴 为什么这里自己查 SQL 而不调现成函数：`db` 层**没有** `purchase_return_get`
       （退货单只建不读整单 —— 列表走 `purchase_order_neighbors` 那种派生态）。
       所以按本文件 `_department_names` 的同款手法，用 `get_db()`（= 当前租户库上下文）
       直查 `purchase_returns` 一行。**不切主库**（`purchase_returns` 是租户自己的表）。
    🔴 归属判据与采购单附件**逐字同源**（`_doc_owner_ok`）：仅 `sales` 角色受限，
       其余角色放行；越权回 404（**不**回 403，403 会泄漏「这个 id 存在」）。
    """
    try:
        with get_db() as _db:
            row = _db.execute("SELECT * FROM purchase_returns WHERE id=?",
                              (int(oid),)).fetchone()
    except Exception:
        row = None
    if not row:
        raise HTTPException(404, "退货单不存在")
    o = dict(row)
    if not _doc_owner_ok(o, u):
        raise HTTPException(404, "退货单不存在")
    return o


def _pr_attach_guard(oid, aid, u):
    """退单附件三端点共用的护栏：单据存在 + 归属 + 附件存在 + **附件真属于这张退单**。

    🔴 最后一条是要害（与采购单 `_po_attach_guard` 同一条纪律）：既有通用端点
       `/api/attachments/{aid}/download` 只查 `aid`、不校验归属 ⇒ 猜到任意 aid 就能下别人的附件。
       这里额外判 `ref_type` 与 `ref_id` 必须与本退单一致，不一致一律 404。
    """
    _pr_row_for_owner(oid, u)
    att = db.attachment_get_one(aid)
    if not att:
        raise HTTPException(404, "附件不存在")
    if str(att.get("ref_type") or "") != PR_ATTACH_REF or int(att.get("ref_id") or 0) != int(oid):
        raise HTTPException(404, "附件不存在")
    return att


@router.get("/purchase-return-orders/{oid}/attachments")
def psi_list_purchase_return_attachments(oid: int, request: Request):
    """采购退单附件列表。返回 `{items, count, max_mb}`；`items[]` 带 `operator_name`。

    🔴 与既有通用端点 `/api/attachments/{ref_type}/{ref_id}` 的区别**只有一个**：这里校验归属
       （`_doc_owner_ok`）。那套只有 `_auth` ⇒ 任意登录用户传别人的 `ref_id` 就能列出别人的附件。
    ⚠️ `operator_id` 是内部账号 id ⇒ 解析成姓名再返回（与采购单附件列表同一条纪律）。
    """
    u = _auth(request)
    _pr_row_for_owner(oid, u)
    items = db.get_attachments(PR_ATTACH_REF, oid) or []
    names = _creator_names([x.get("operator_id") for x in items])
    for x in items:
        x["operator_name"] = names.get(str(x.get("operator_id") or "").strip(), "")
    return {"items": items, "count": len(items), "max_mb": PO_ATTACH_MAX_MB}


@router.post("/purchase-return-orders/{oid}/attachments")
async def psi_upload_purchase_return_attachment(oid: int, request: Request):
    """上传一个附件到这张采购退单。契约与采购单附件**逐字同源**。

    🔴 内容校验走 `upload_security.validate_attachment_upload`（**按文件头嗅探**，
       不信客户端给的扩展名）⇒ 把 `.exe` 改名成 `.pdf` 会被拒。
    🔴 **同名拒绝**（与采购单同因）：磁盘名 = `{ref_type}_{ref_id}_{安全文件名}` ⇒
       同名第二次上传会**覆盖**第一次的文件、库里却留两行指向同一文件 ⇒ 删一行会连带删另一行。
       根本修法在共享函数里，本轮不动 ⇒ 在使用处堵住：同名直接拒绝并说清原因。
    """
    u = _auth(request)
    _pr_row_for_owner(oid, u)
    try:
        body = _AttachmentModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    fn = str(body.filename or "").strip()
    if not fn:
        raise HTTPException(400, "文件名不能为空")
    if any(str(x.get("filename") or "").strip() == fn
           for x in (db.get_attachments(PR_ATTACH_REF, oid) or [])):
        raise HTTPException(400, f"这张单已经有同名附件「{fn}」——"
                                 f"请先删除旧的，或改名后再传（同名会覆盖旧文件）")
    try:
        from upload_security import validate_attachment_upload
        data = validate_attachment_upload(fn, body.data_b64)
    except HTTPException:
        raise                                  # 它已经带了给用户看的原因（大小 / 类型）
    except Exception as e:
        raise HTTPException(400, f"附件校验失败：{e}")
    try:
        aid = db.attachment_create(
            ref_type=PR_ATTACH_REF, ref_id=oid, filename=fn,
            file_data_b64=base64.b64encode(data).decode(),
            operator_id=str(u.get("id") or ""))
    except ValueError as e:
        # `attachment_create` 自带的扩展名 / 大小校验抛 ValueError ⇒ 转成 400，别变 500
        raise HTTPException(400, str(e))
    return {"success": True, "id": aid,
            "items": db.get_attachments(PR_ATTACH_REF, oid) or []}


@router.delete("/purchase-return-orders/{oid}/attachments/{aid}")
def psi_delete_purchase_return_attachment(oid: int, aid: int, request: Request):
    """删除一个附件。⚠️ 只删**这一行**；盘上文件由 `db.attachment_delete` 判断再决定删不删。"""
    u = _auth(request)
    _pr_attach_guard(oid, aid, u)
    return {"success": True, **db.attachment_delete(aid)}


@router.get("/purchase-return-orders/{oid}/attachments/{aid}/download")
def psi_download_purchase_return_attachment(oid: int, aid: int, request: Request):
    """下载 / 预览退单附件 —— **走鉴权端点，不走静态 URL**（与采购单附件同因）。

    🔴 nginx 只挂了 `/static/`，没有 `/uploads` 这个 location ⇒ 库里那个 `/uploads/...`
       URL 打不开；下载一律按 `aid` 走这里：先归属校验，再按 `file_path` 取盘上文件返回。
    ⚠️ 段数 = 5，与 `DELETE .../{aid}`（4）不同段 ⇒ 不冲突（v317 检查项）。
    """
    u = _auth(request)
    att = _pr_attach_guard(oid, aid, u)
    p = _po_attach_abs(att)          # 同一份「file_path → 绝对路径 + 防目录穿越」实现（勿另写）
    if not p or not os.path.isfile(p):
        # 🔴 文件没了要**如实说**，不返回 200 + 空内容（那会被读成「下载成功、文件是空的」）
        raise HTTPException(404, "附件文件已不存在（可能已被清理）")
    return FileResponse(p, filename=str(att.get("filename") or "file"))


# ────────────────────────────────────────────────────────────
# v408（P1-9）采购结算单
# ────────────────────────────────────────────────────────────
class _SettlementCreateModel(BaseModel):
    """新建结算单入参。🔴 字段**必须**显式声明 —— 不声明时传错字段名会安静地落空值，
    结果是「建了一张供应商为空的结算单」这种零报错的错账。"""
    supplier_id: int = 0
    period_from: str = ""
    period_to: str = ""
    note: str = ""


class _SettlementItemsModel(BaseModel):
    """加单据入参。`refs = [{'ref_type':'purchase'|'purchase_return','ref_id':n}]`。

    ⚠️ 用 `list` 而不是 `list[dict]`：pydantic v1/v2 在本仓混用，收紧成 `list[dict]`
       会让「元素不是 dict」变成 422 之外的解析错误；元素结构由数据层逐项校验并回原因。
    """
    refs: list = []


class _SettlementAdjustModel(BaseModel):
    """其它调整入参（`amount` 可正可负）。"""
    amount: float = 0
    note: str = ""


@router.get("/purchase-settlements")
def psi_list_purchase_settlements(request: Request, supplier_id: int = 0, status: str = "",
                                  limit: int = 50, offset: int = 0):
    """结算单列表。

    ⚠️ `status` 用**空串**表示「全部」，与采购单列表同一条纪律（不造 `'all'` 这种
       第三态 —— 多一个值就多一处「传了却没生效」）。
    """
    _auth(request)
    return _db_ps_list(supplier_id=supplier_id, status=status, limit=limit, offset=offset)


@router.post("/purchase-settlements")
async def psi_create_purchase_settlement(request: Request):
    """新建一张结算单（草稿），随后用 `.../{sid}/items` 往里加单据。

    🔴 为什么要「先建单、再加单据」两步而不是一次带明细建好：结算单在加单据的过程中
       会**逐张**被拒（已结算过 / 供应商不一致 / 单据不存在），一次建完就要在
       「建不建这张单」和「哪些单据进了」之间二选一 —— 那正是静默丢弃的温床。
       两步走 ⇒ 单据逐个回报原因，界面能原样显示。
    """
    u = _auth(request)
    try:
        body = _SettlementCreateModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if int(body.supplier_id or 0) <= 0:
        raise HTTPException(400, "请先选择供应商")
    r = _db_ps_create(int(body.supplier_id), body.period_from, body.period_to,
                      body.note, str(u.get("id") or ""))
    return {"success": True, **r}


@router.get("/purchase-settlements/candidates")
def psi_purchase_settlement_candidates(request: Request, supplier_id: int = 0,
                                       date_from: str = "", date_to: str = ""):
    """列出**还没结算过**的单据供勾选（已入库采购单 + 退货单）。

    🔴 本端点**必须**排在 `/purchase-settlements/{sid}` **之前**（v317 纪律）。
    `taken=True` 的行界面上要**标出来**（已经进过别的结算单了），不是隐藏 ——
    隐藏会让人以为「这段时间没有单据」，而实际上是没有**可结算**的单据。
    """
    _auth(request)
    if int(supplier_id or 0) <= 0:
        return {"items": [], "count": 0, "hint": "请先选择供应商"}
    items = _db_ps_candidates(int(supplier_id), date_from, date_to)
    return {"items": items, "count": len(items)}


@router.get("/purchase-settlements/{sid}")
def psi_get_purchase_settlement(sid: int, request: Request):
    """结算单详情（主行 + 明细行，金额是**快照**）。

    ⚠️ 明细里的 `amount` 是**加进来那一刻**的源单金额，不是源单当前金额 ——
       源单后来改了，这里不变（对账单是历史事实）。界面别用源单现价去「校正」它。
    """
    _auth(request)
    d = _db_ps_get(sid)
    if not d:
        raise HTTPException(404, "结算单不存在")
    st = d["settlement"]
    names = _creator_names([st.get("operator_id"), st.get("confirm_by")])
    st["operator_name"] = names.get(str(st.get("operator_id") or "").strip(), "")
    st["confirm_by_name"] = names.get(str(st.get("confirm_by") or "").strip(), "")
    return d


@router.post("/purchase-settlements/{sid}/items")
async def psi_add_purchase_settlement_items(sid: int, request: Request):
    """往草稿结算单里加单据。

    🔴 **部分成功要如实回**：`skipped` 里每一条都带具体原因（含占用它的那张结算单号），
       界面**必须**原样显示 —— 静默丢几张单会让对账金额平白少一截且无人察觉。
    """
    _auth(request)
    try:
        body = _SettlementItemsModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    r = _db_ps_add_items(sid, body.refs)
    if r.get("error"):
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


@router.delete("/purchase-settlements/{sid}/items/{iid}")
def psi_delete_purchase_settlement_item(sid: int, iid: int, request: Request):
    """从草稿结算单里删一条单据。"""
    _auth(request)
    r = _db_ps_del_item(sid, iid)
    if r.get("error"):
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


@router.post("/purchase-settlements/{sid}/adjust")
async def psi_set_purchase_settlement_adjust(sid: int, request: Request):
    """写「其它调整」（运费补差 / 返利抵扣 / 抹零，可正可负）。

    ⚠️ 负数**必须**能写：返利抵扣与抹零都是**减**，只许正数的话这类调整只能靠
       「把某张单的金额改小」来伪造 —— 那会让明细与源单对不上。
    """
    _auth(request)
    try:
        body = _SettlementAdjustModel(**(await request.json()))
    except ValidationError as e:
        raise HTTPException(422, pydantic_error_detail(e))
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    r = _db_ps_adjust(sid, body.amount, body.note)
    if r.get("error"):
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


@router.post("/purchase-settlements/{sid}/confirm")
def psi_confirm_purchase_settlement(sid: int, request: Request):
    """确认结算单（之后不可再加删单据）。谁确认的会记在 `confirm_by`。"""
    u = _auth(request)
    r = _db_ps_confirm(sid, str(u.get("id") or ""))
    if r.get("error"):
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


@router.post("/purchase-settlements/{sid}/void")
async def psi_void_purchase_settlement(sid: int, request: Request):
    """作废结算单 —— **占用随之释放**，单据可以重新进别的结算单。

    🔴 为什么必须存在：单据被错加进某张草稿单后，**永远**加不进正确的结算单，
       界面只会说「已经结算过了」⇒ 没有作废，用户就没有任何出路。
    """
    _auth(request)
    note = ""
    try:
        body = await request.json()
        if isinstance(body, dict):
            note = str(body.get("note") or "")
    except Exception:
        note = ""                       # 作废不强制带原因，没 body 就当空
    r = _db_ps_void(sid, note)
    if r.get("error"):
        raise HTTPException(400, r["error"])
    return {"success": True, **r}


# ────────────────────────────────────────────────────────────
# 销售（全部委派既有 handler —— 信用校验/促销/发货 FEFO 都在里面）
# ────────────────────────────────────────────────────────────
@router.get("/sale-orders")
def psi_list_sale_orders(request: Request, status: str = "", customer_id: int = 0,
                         date_from: str = "", date_to: str = "",
                         operator_id: str = "", driver_id: str = "",
                         order_type: str = "", limit: int = 100,
                         offset: int = 0, order_by: str = "", order_dir: str = "",
                         exclude_status: str = ""):
    """销售单列表。`order_type` = 出货方式（`self_pickup` 自提 / `transfer` 调拨 /
    `vehicle_sale` 车销），空串 = 全部。v392 加法式补参，既有调用方不受影响。

    v443：补 `limit` 透传（默认 100 = 原先**实际**行为，见下）。原委一句话：
    本端点原先**不声明** `limit`，而 FastAPI 对未声明的 query 参数是**静默忽略**的
    ⇒ 前端退货页「原销售单」候选集常量 `RET_PICK_LIMIT = 300` 是**死参数**，
    永远只拿到 `db.sale_order_list` 的默认 100 行。

    🔴 v443 起 `order_type` / `limit` **一律关键字传参**：原先 `order_type` 是按
    **第 8 个位置**传的，往后只要有人在 `list_sale` 签名中间插一个参数，这里就会
    **静默传错位**（`sale_order_list` 的 docstring 记着同一类事故：「筛选条件不生效
    + 只返回 100 行，最难查的一类」）。改成关键字后签名增删都不再影响本行。

    🔴 v473（2026-10-12）：补 `offset` —— v443 只补了 `limit` 这一半，`offset` 仍旧没有声明，
    于是「下一页」是**死的**（FastAPI 静默丢弃未声明参数 ⇒ 前端翻页只改文案不改内容）。
    同批补 `order_by` / `order_dir`（服务端排序，白名单 `db/queries/sales.py::_SO_ORDER_SQL`）
    与 `exclude_status`（「销售订单」入口排除退货行，原先在前端对本页做 filter ⇒ 每页显示
    不足 50 行而 `total` 不减）。四个参数**全部关键字透传**到下游，理由同上。
    """
    return _legacy_list_sale(request, status, customer_id, date_from, date_to,
                             operator_id, driver_id, order_type=order_type, limit=limit,
                             offset=offset, order_by=order_by, order_dir=order_dir,
                             exclude_status=exclude_status)


@router.get("/customers/{cid}/credit-status")
def psi_customer_credit_status(cid: int, request: Request):
    """客户信用额度快照（额度 / 已用 / 可用）—— 委派 `routers.sales.customer_credit_status`。

    开单页选完客户就调，页面在**保存前**就能提示「这张单会不会超限」。
    🔴 为什么委派而不是直连 `erp_db.credit_snapshot`：金额口径只允许存在一份实现。
       薄壳里再抄一遍，迟早与「超限判定」分岔 —— 界面显示可用 ¥500、保存却提示超限。
    """
    return _legacy_credit_status(cid, request)


@router.post("/sale-orders")
async def psi_create_sale_order(request: Request):
    """建销售单 —— 委派 `routers.sales.create_sale`。

    🔴 **必须委派而不是直连 `db.sale_order_create`**：信用额度校验写在
       `routers/sales.py::create_sale` 第 99-115 行（不在 db 层）。直连 = 静默丢掉信用管控。
       同理促销 `check_active_promotions`、开单审计也都在那里。
    """
    _auth(request)
    return await _legacy_create_sale(request)


@router.get("/sale-orders/{oid}")
def psi_get_sale_order(oid: int, request: Request):
    r = _raise_if_exc(_legacy_get_sale(oid, request))
    # v525d：同采购详情 —— 透传审批链快照 + 当前节点，供前端门禁「通过/驳回」按钮。
    try:
        _o = r.get("order") if isinstance(r, dict) else None
        if _o is not None:
            _o["approval_node"] = int(_o.get("approval_node") or 0)
            _o["approval_chain"] = _o.get("approval_chain") or ""
    except Exception as e:
        logging.getLogger("hergent").warning(f"[psi] 销售详情审批字段注入失败: {e}")
    return r


@router.post("/sale-orders/{oid}/deliver")
def psi_deliver_sale_order(oid: int, request: Request):
    """发货 —— 内含 `fefo_deduct` 按最早到期批次扣减 + 缺货校验。"""
    return _raise_if_exc(_legacy_deliver_sale(oid, request))


@router.post("/sale-orders/{oid}/sign")
def psi_sign_sale_order(oid: int, request: Request):
    """签收 —— 内含应收（AR）生成与账期计算。"""
    return _raise_if_exc(_legacy_sign_sale(oid, request))


# ────────────────────────────────────────────────────────────
# v441（2026-10-10）销售退货（自提退单 / 车销退单）
#   两条端点都是**纯新增**，不改动上面任何一条既有路径：
#     · GET  /sale-orders/{oid}/return-preview —— 可退量预览（已发货 − 已退）
#     · POST /sale-orders/{oid}/return         —— 落退货单（委派 `db.return_order_create`）
#   🔴 为什么**不**复用既有的 `POST /api/return-orders`（`routers/sales.py:359`）：
#      ① 它归 `sales` 模块（`_PATH_MODULE_MAP`）⇒ 业务员 / 会计 / 导购都持有，
#         用它等于把「进销存只给老板」的能力闸门**当场作废**；
#      ② 它**不做任何上限校验**（想退多少退多少）—— 退货是**不可逆**的库存动作，
#         多退的货在账上凭空消失。上限校验在这一层补，**不塞进**
#         `return_order_create`（那条函数还被旧端点与 RMA 共用，改判据会波及它们）。
#   走 `/api/psi` 自动继承 `inventory` 模块裁决，且错误一律 `raise`（不 `return` 异常对象）。
# ────────────────────────────────────────────────────────────

@router.get("/sale-orders/{oid}/payments")
def psi_get_sale_payments(oid: int, request: Request):
    """销售单「货款」页签（收款视角）—— **只读派生视图，不建表不写库**。

    🔴 生产实测（tenant_1）：本单应收 / 收款流水全 0 行 ⇒ 端点如实返回
       `has_receivable=False`、`receipts=[]`、三个金额为 `null`。前端据此显示
       `—` + 人话说明，**不许显示 ¥0.00**（那会被读成"这单不用收钱"）。
       新单走签收生成应收后这里有数据，前端无需再改。
    🔴 归属校验与 `/deliver`、`/return-preview` 同一条纪律：页面藏起来不算拦住。
    """
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    d = db.sale_order_payments(oid)
    if d is None:
        raise HTTPException(404, "订单不存在")
    return d


@router.get("/sale-orders/{oid}/neighbors")
def psi_sale_order_neighbors(oid: int, request: Request):
    """销售详情「上一条 / 下一条」+ 位置读数。**只读派生视图，不建表。**

    🔴 口径固定为全库 `id DESC`，不跟随列表筛选（见数据层 docstring）。
    🔴 先验存在 + 归属，再取数 —— 不凭 oid 就泄漏"库里几张单"。
    """
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    d = db.sale_order_neighbors(oid)
    if d is None:
        raise HTTPException(404, "订单不存在")
    return d


@router.get("/sale-orders/{oid}/return-preview")
def psi_sale_return_preview(oid: int, request: Request):
    """销售退货**可退预览**（退货建单页 `?kind=return&from_so=` 进入时读它）。

    返回 `{order, can_return, reason, items, total_amount, note}`。
    🔴 数量口径 = 原销售单的数量单位（销售明细表**没有**换算比快照列，
       详见 `db.queries.sales.sale_order_return_preview` 的 docstring）。
    🔴 `can_return=false` 时 `reason` 一定有人话原因，界面照显。
    ⚠️ 归属校验（`_doc_owner_ok`）与 `/deliver`、`/sign` 同一条纪律：
       不是"页面藏起来就算拦住了"。
    """
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    r = db.sale_order_return_preview(oid)
    if not r:
        raise HTTPException(404, "订单不存在")
    return r


@router.post("/sale-orders/{oid}/return")
async def psi_sale_return(oid: int, request: Request):
    """落一张**销售退货单**（回增库存 + 冲减客户应收 + 写 `return_orders` 主单明细）。

    body：`{reason?: str, idempotency_key?: str,
            items: [{product_id, product_name, quantity, unit_price}]}`
      🔴 `quantity` / `unit_price` 的口径 = 原销售单行（见预览的 `unit` 列）。
         销售这条路线**只有一个量纲**（没有换算比快照），所以不存在采购那边
         「只折数量不折价 ⇒ 差 ratio 倍」的坑。
      ⚠️ `idempotency_key` 传了就透传给 `return_order_create`（它自带查重：命中即返回
         原退货单，**不会**二次冲减应收）；不传 = 与既有调用方逐字相同的行为。

    🔴 **可退上限在这里强制**（`quantity ≤ 可退余量`，「可退」的唯一实现在
       `sale_order_return_preview`）。前端也会拦，但前端拦不住直接打接口的人；
       而退货是**不可逆**的库存动作 —— 多退的货在账上凭空消失。
       ⚠️ 不把上限校验塞进 `return_order_create`：那条函数还被旧端点
       `/api/return-orders` 与 RMA disposition 共用，改判据会波及它们
       （既有调用方零影响优先）。
    🔴 失败一律 `raise HTTPException(400, 人话原因)`，绝不 `return` 一个 HTTPException。
    🔴 **不回写源单状态**：`sale_orders.status` 参与 draft→confirmed→delivered→signed
       状态机，塞一个 `returned` 进去会让源单从状态机里掉出来（发货/签收都拒绝）。
       「有没有退过货」以预览的「已退 / 可退」两列为准。
    """
    u = _auth(request)
    o = db.sale_order_get(oid)
    if not o or not _doc_owner_ok(o.get("order"), u):
        raise HTTPException(404, "订单不存在")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体格式不正确")
    raw = body.get("items")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(400, "请至少填一行退货数量")

    prev = db.sale_order_return_preview(oid)
    if not prev:
        raise HTTPException(404, "订单不存在")
    if not prev.get("can_return"):
        raise HTTPException(400, prev.get("reason") or "这张单没有可退的货")
    # 可退余量按 `product_id` 聚合（同一个商品在原单里有几行时，余量相加）。
    limit_map = {}
    for x in (prev.get("items") or []):
        try:
            k = int(x.get("product_id") or 0)
        except (TypeError, ValueError):
            k = 0
        limit_map[k] = limit_map.get(k, 0.0) + float(x.get("returnable_qty") or 0)

    req = []
    for it in raw:
        if not isinstance(it, dict):
            raise HTTPException(400, "退货明细格式不正确")
        try:
            pid = int(it.get("product_id") or 0)
            q = float(it.get("quantity") or 0)
            price = float(it.get("unit_price") or 0)
        except (TypeError, ValueError):
            raise HTTPException(400, "退货明细里的数量 / 单价不是数字")
        name = str(it.get("product_name") or "").strip()
        tag = name or (f"商品 {pid}" if pid else "未指定商品")
        if not pid:
            raise HTTPException(400, f"「{tag}」缺少商品编号")
        if q <= 0:
            raise HTTPException(400, f"「{tag}」的退货数量要大于 0")
        lim = limit_map.get(pid, 0.0)
        if q > lim + 1e-6:
            raise HTTPException(
                400, f"「{tag}」退货数量 {q} 超过可退数量 {lim}（可退 = 已发货 − 已退）。")
        req.append({"product_id": pid, "product_name": name,
                    "quantity": q, "unit_price": price})

    r = db.return_order_create(oid, req, str(body.get("reason") or "").strip(),
                               str(u.get("id") or ""),
                               idempotency_key=(str(body.get("idempotency_key") or "").strip() or None))
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **(r if isinstance(r, dict) else {})}


# ════════════════════════════════════════════════════════════════════════════
# v449（2026-10-11）按单据类型拆分独立建单页 —— 五条新通道
# ════════════════════════════════════════════════════════════════════════════
# 老板口径（原话）：
#   · 「为每一种不同类型的单据分别建立独立的页面」——已定：**薄页面 + 配置化内核**，
#     每种类型有自己的 path / 标题 / 字段集 / 明细列（差异不再是运行期 `v-if` 分支）。
#   · 「退货单**不需要**选原采购单/销售单，**退货仓库要可以指定**」
#     ⇒ 退货必须有一条「客户/供应商 + 退货仓库 + 明细」直接落单的通道。
#       v441 / v414 那两条「挂原单的退货」**保持不动**（旧前端与深链仍在用），
#       两条并存：挂原单的走可退预览与上限校验；不挂原单的走下面这两条。
#   · 「调拨**不需要**调拨退单」⇒ 调拨只有建单一条路，不做退单页。
#
# 🔴 纪律复核（本文件头那三条，每加一个端点都要过一遍）：
#   1. **不复制业务规则** —— 两条退货端点直连 `db.*` 的**唯一实现**
#      （`return_order_create` / `purchase_return_create`），库存回增/扣减、
#      AR/AP 冲减、幂等键、事务边界全在那两个函数里，这里只整理入参与校验。
#      调拨三条委派 `db.transfer_order_create` / `_list` / `_complete`。
#      ⚠️ 与「委派 handler」的例外说明：退货/调拨在 `routers/sales.py` /
#      `routers/purchase.py` / `routers/inventory.py` 里**没有**对应的 handler 可委派
#      （调拨那条 `/api/inventory/transfer-orders` 归 `stock` 模块，**不能**复用 ——
#      复用等于把 v380 的进销存闸门当场作废，与 `/api/purchase-orders` 同一条理由）。
#      ⇒ 这三组是本文件继 `/purchase-orders/{oid}/receive` 之后**第二类**「直连真函数」的端点。
#   2. **不新增表**。7 个新列走 `erp_db.py` 的 `v449_*` 迁移（沿用既有两张退货主单表）。
#   3. **失败必须显式**。缺客户/供应商/仓库、数量 ≤ 0、调出=调入 一律 400 + 人话；
#      db 层返回的 `{'error': ...}` 一律转 400（绝不 `return` 一个 HTTPException）。


def _parse_doc_items(body, *, what):
    """把请求体里的 `items` 整理成数据层要的形状 —— **两条退货端点共用**。

    🔴 抽出来的理由只有一条：两处各写一份 ⇒ 改一处漏一处，而漏掉的那处
       会因为「字段名拼错」静默丢商品（本项目反复付学费的那类）。
    ⚠️ 与 v441/v414 那两条**挂原单**的端点不同：这里**不做**「可退上限」校验 ——
       没有原单就没有「可退」这个量（老板口径：退货不以某一张销售单为界）。
       这不是"漏了一道校验"，是**语义变了**：能退什么由用户自己填。
    """
    raw = (body or {}).get("items")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(400, "请至少填一行退货明细")
    out = []
    for it in raw:
        if not isinstance(it, dict):
            raise HTTPException(400, "退货明细格式不正确")
        try:
            pid = int(it.get("product_id") or 0)
            q = float(it.get("quantity") or 0)
            price = float(it.get("unit_price") or 0)
        except (TypeError, ValueError):
            raise HTTPException(400, "退货明细里的数量 / 单价不是数字")
        name = str(it.get("product_name") or "").strip()
        tag = name or (f"商品 {pid}" if pid else "未指定商品")
        if not pid:
            raise HTTPException(400, f"「{tag}」缺少商品编号，请从商品下拉里选一个")
        if q <= 0:
            raise HTTPException(400, f"「{tag}」的{what}数量要大于 0")
        if price < 0:
            raise HTTPException(400, f"「{tag}」的单价不能是负数")
        out.append({"product_id": pid, "product_name": name,
                    "quantity": q, "unit_price": price,
                    # v451（L3）：**档位单位名**（小/中/大之一，来自后端 `unit_options` 的下拉）。
                    #   给了它 ⇒ 数据层按该档折小单位后落库（`quantity`/`unit_price` 恒以小单位存）；
                    #   不给（老调用方 / 挂原单通道）⇒ 按小单位原样，行为与改动前逐字一致。
                    #   🔴 这里只做**字符串透传**，不在这里判档位合法性 —— 合法性的唯一判据是
                    #     商品档案的 `unit_options`，在数据层用 `db/queries/units` 判定
                    #     算不出比时**显式报错**（绝不静默当 1）。
                    "unit": str(it.get("unit") or "").strip()})
    return out


def _body_dict(body):
    return body if isinstance(body, dict) else {}


@router.get("/sale-return-orders")
def psi_list_sale_returns(request: Request, status: str = "", limit: int = 200, offset: int = 0,
                          order_type: str = "", date_from: str = "", date_to: str = "",
                          keyword: str = "", customer_id: int = 0):
    """v500：销售退货单列表 —— 查**真表 `return_orders`**（自提退单 / 车销退单两个入口的数据源）。

    🔴 为什么必须新开这条，而不是让前端继续筛 `sale_orders.status='returned'`：
       那个 `returned` **全系统无人写** —— `return_order_create` 把退货写进
       `return_orders`，`sale_orders.status` 里那档 `returned` 是历史遗留的空档
       （生产实测：`sale_orders` 22505 行里 0 行 returned）。所以「自提退单 /
       车销退单」两个入口**建完退货单就看不见**，恒空且零报错。
    🔴 为什么**不改**既有的 `db.return_order_list` 与 `routers/sales.py::GET /return-orders`：
       那两个是既有消费方（旧壳 / 小程序）的唯一实现，改签名/改默认值会顺带改掉它们
       看到的东西 ⇒ 本端点专用新函数（`erp_db.sale_return_list` 一组），既有不动。
    🔴 所有 query 参数**必须显式声明**：FastAPI 对未声明的参数是**静默忽略**的
       （v443 的教训：`?order_type=` 被丢掉 ⇒ 自提/车销两个入口查到同一份数据，零报错）。

    返回 `{success, rows, count, total, counts}`：
      · `counts` —— 状态页签计数（**忽略 status**、保留 order_type/日期/关键字/客户
        ⇒ 切页签时各档数字不动），键为 `draft` / `confirmed` / `all`。
    """
    _auth(request)
    rows = db.sale_return_list(status=str(status or ""), limit=int(limit or 200),
                               offset=int(offset or 0), order_type=str(order_type or ""),
                               date_from=str(date_from or ""), date_to=str(date_to or ""),
                               keyword=str(keyword or ""), customer_id=int(customer_id or 0))
    total = db.sale_return_count(status=str(status or ""), order_type=str(order_type or ""),
                                 date_from=str(date_from or ""), date_to=str(date_to or ""),
                                 keyword=str(keyword or ""), customer_id=int(customer_id or 0))
    # counts 故意**不传 status** —— 见 `erp_db.sale_return_counts`。
    counts = db.sale_return_counts(order_type=str(order_type or ""),
                                   date_from=str(date_from or ""), date_to=str(date_to or ""),
                                   keyword=str(keyword or ""), customer_id=int(customer_id or 0))
    # v992（P0-1）：合计行走后端（含 status）⇒ 与列表/总数/页签同口径。
    #   前端对当前页 20 行求和会得出"像总数其实只是首屏"的数，老板拿它当退货总额就是错的。
    summary = db.sale_return_summary(status=str(status or ""), order_type=str(order_type or ""),
                                     date_from=str(date_from or ""), date_to=str(date_to or ""),
                                     keyword=str(keyword or ""), customer_id=int(customer_id or 0))
    return {"success": True, "rows": rows, "count": len(rows), "total": total,
            "counts": counts, "summary": summary}


@router.get("/sale-return-orders/{rid}")
def psi_get_sale_return(rid: int, request: Request):
    """v995（P1 退单详情页）：单张销售退货单详情 —— **只读派生，不建表不写库**。

    🔴 查询天然走租户库（`get_db()` 按当前租户上下文）⇒ 跨租户按 id 探不到别人的退货单，
       与列表端点同一条隔离纪律。空 id 返回 404，**不泄漏"库里有几张退货单"**。
    🔴 走 `/api/psi` 前缀自动继承 `inventory` 模块裁决（列表/审核端点同款），
       无需新增 `_PATH_MODULE_MAP` 键。
    """
    _auth(request)
    d = db.sale_return_get(int(rid))
    if d is None:
        raise HTTPException(404, "退货单不存在")
    return d


@router.post("/sale-return-orders/{rid}/approve")
def psi_approve_sale_return(rid: int, request: Request):
    """v500：**审核 / 过账**一张草稿销售退货单 —— 库存回增 + AR 冲减，置「已确认」。

    🔴 与采购侧 `POST /purchase-return-orders/{rid}/approve` 是**同一套设计**：
       路由层**不重写**任何一条业务规则（效果唯一实现是
       `db.queries.sales._sr_apply_effects`，与"建单即过账"共用）。
    🔴 幂等靠数据层的条件 UPDATE 乐观锁：重复点「审核」不会把库存加两次，
       而是报「这张单已被审核，请刷新后再看」（转 400，人话）。
    """
    u = _auth(request)
    try:
        r = db.sale_return_post(int(rid), str(u.get("id") or ""))
    except ValueError as e:
        raise HTTPException(400, str(e))
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **(r if isinstance(r, dict) else {})}


@router.post("/sale-return-orders")
async def psi_create_sale_return(request: Request):
    """建**销售退货单**（v449：**不挂原销售单**）。

    🔴 与 v441 的 `/sale-orders/{oid}/return` 的区别（两条并存，别搞混）：
       · v441 那条 = 「对**某一张已发货的销售单**退货」，拿可退预览重算
         「可退 = 已发货 − 已退」上限 ⇒ 明细商品不可选、数量有上限。
       · 本端点 = 「退货登记」：客户 + 退货仓库 + 自己填的明细，**不挂原单**。
         老板口径：「退货单不需要选原销售单，退货仓库要可以指定」。
    🔴 库存**回增**与 AR 冲减的唯一实现仍在
       `db.queries.sales.return_order_create`（v449 起它支持 `sale_order_id=0`
       的独立退货，见那个函数的 docstring）——这里**不复制**任何一条业务规则。
    ⚠️ `order_type`（自提 / 车销）与 `driver_id`（车销的送货司机）是**选填**：
       门店自提退货用不到司机；填了就落 `return_orders` 的同名列。
       两列由 `erp_db.py` 的 `v449_return_orders_*` 迁移补上。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    body = _body_dict(body)
    try:
        cid = int(body.get("customer_id") or 0)
        wh = int(body.get("warehouse_id") or 0)
    except (TypeError, ValueError):
        raise HTTPException(400, "客户或退货仓库不是数字")
    if not cid:
        raise HTTPException(400, "请先选择退货客户")
    if not wh:
        raise HTTPException(400, "请选择退货仓库")
    req = _parse_doc_items(body, what="退货")
    r = db.return_order_create(
        0, req, str(body.get("reason") or "").strip(), str(u.get("id") or ""),
        idempotency_key=(str(body.get("idempotency_key") or "").strip() or None),
        customer_id=cid, warehouse_id=wh,
        order_type=str(body.get("order_type") or "").strip(),
        driver_id=str(body.get("driver_id") or "").strip(),
        note=str(body.get("note") or "").strip(),
        order_date=str(body.get("order_date") or "").strip(),
        # v500（与采购侧 v451 同款）：「保存草稿」= True ⇒ 只落单、不动库存与应收；
        #   「保存并审核」/ 老调用方 = False ⇒ 建单即过账（v449 行为零变化）。
        draft=bool(body.get("draft")),
    )
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **(r if isinstance(r, dict) else {})}


@router.post("/purchase-return-orders")
async def psi_create_purchase_return(request: Request):
    """建**采购退货单**（v449：**不挂原采购单**）。与上面那条镜像。

    🔴 与 v414 的 `/purchase-orders/{oid}/return` 的区别同上：
       那条挂原单（可退 = 已入库 − 已退，明细商品不可选）；本端点不挂原单。
    🔴 库存**扣减**与 AP 冲减的唯一实现在 `db.purchase_return_create`（erp_db.py）。
       ⚠️ 不挂原单 ⇒ **不会**回写任何采购单状态为 `'returned'`
       （没有原单可回写；那条回写只在 `purchase_order_id` 非 0 时执行）。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    body = _body_dict(body)
    try:
        sid = int(body.get("supplier_id") or 0)
        wh = int(body.get("warehouse_id") or 0)
    except (TypeError, ValueError):
        raise HTTPException(400, "供应商或退货仓库不是数字")
    if not sid:
        raise HTTPException(400, "请先选择退货供应商")
    if not wh:
        raise HTTPException(400, "请选择退货仓库")
    req = _parse_doc_items(body, what="退货")
    try:
        dept = int(body.get("department_id") or 0)
    except (TypeError, ValueError):
        raise HTTPException(400, "部门不是数字")
    # v451（L3）：「保存」(draft=True) 只落草稿、**不动库存 / 应付 / 源单状态**；
    #   「保存并审核」与非草稿调用方一律 `draft=False` ⇒ 建单即过账（v449 行为）。
    draft = bool(body.get("draft"))
    r = db.purchase_return_create(
        0, req, str(body.get("reason") or "").strip(), str(u.get("id") or ""),
        supplier_id=sid, warehouse_id=wh,
        order_date=str(body.get("order_date") or "").strip(),
        note=str(body.get("note") or "").strip(),
        department_id=dept, draft=draft,
    )
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **(r if isinstance(r, dict) else {})}


@router.get("/purchase-return-orders")
def psi_list_purchase_returns(request: Request, status: str = "", limit: int = 200, offset: int = 0,
                              date_from: str = "", date_to: str = "", keyword: str = "",
                              supplier_id: int = 0, warehouse_id: int = 0):
    """采购退货单列表（v451）—— **独立退货单（不挂原单）+ 草稿态**能被看见的唯一落点。

    🔴 为什么需要它：`purchase_returns` 此前**没有任何列表出口**。挂原单的退货靠
       `purchase_orders`（回写成 `status='returned'`）在「采购退货单」页签里间接可见；
       而 v449 的**独立退货单**（`purchase_order_id=0`）**哪张单都不回写** ⇒ 建完就
       "消失"（任何列表里都找不到）。v451 的**草稿**更需要它（草稿本来就不该改任何状态）。
    🔴 `status` 过滤**必须显式声明**：FastAPI 对未声明的 query 参数是**静默忽略**的
       （`?status=` 被丢掉、恒回默认值）—— v443 的教训。

    ── v500（2026-10-15）：`total` / `counts` / 日期区间 / 关键字 ─────────────────
    「采购退货单」入口此前查的是 `purchase_orders.status='returned'` —— 而那个
    `returned` **全系统无人写**（生产实测：采购单 83 行里 0 行 returned）⇒ 该入口恒空。
    v500 让前端改查本端点（真表），本端点因此必须补齐 v494 列表页规范要求的四件套：
      · `total`  —— 服务端分页总数（分页器页数）；
      · `counts` —— 状态页签计数（**忽略 status 筛选**，保留日期/关键字 ⇒ 切页签不漂移）；
      · `date_from` / `date_to` / `keyword` —— 快捷日期 + 关键字，**全部默认空 = 不筛**。
    🔴 全部**追加键**、新参数全部带默认值 ⇒ 既有消费方（草稿卡片条、v451 harness）
       拿到的 `success` / `rows` / `count` **逐字不变**。
    """
    _auth(request)
    rows = db.purchase_return_list(status=str(status or ""),
                                   limit=int(limit or 200), offset=int(offset or 0),
                                   date_from=str(date_from or ""), date_to=str(date_to or ""),
                                   keyword=str(keyword or ""),
                                   supplier_id=int(supplier_id or 0),
                                   warehouse_id=int(warehouse_id or 0))
    total = db.purchase_return_count(status=str(status or ""),
                                     date_from=str(date_from or ""), date_to=str(date_to or ""),
                                     keyword=str(keyword or ""),
                                     supplier_id=int(supplier_id or 0),
                                     warehouse_id=int(warehouse_id or 0))
    # counts 故意**不传 status** —— 见 `erp_db.purchase_return_counts` 的长注释。
    counts = db.purchase_return_counts(date_from=str(date_from or ""), date_to=str(date_to or ""),
                                       keyword=str(keyword or ""),
                                       supplier_id=int(supplier_id or 0),
                                       warehouse_id=int(warehouse_id or 0))
    # 合计行走**后端**（含 status）⇒ 与列表/总数/页签计数同口径；前端拿当前页
    # 20 行求和会得出一个"像总数但其实只是首屏"的数（老板拿它对账就是错的）。
    summary = db.purchase_return_summary(status=str(status or ""),
                                         date_from=str(date_from or ""), date_to=str(date_to or ""),
                                         keyword=str(keyword or ""),
                                         supplier_id=int(supplier_id or 0),
                                         warehouse_id=int(warehouse_id or 0))
    return {"success": True, "rows": rows, "count": len(rows), "total": total,
            "counts": counts, "summary": summary}


@router.post("/purchase-return-orders/{rid}/approve")
async def psi_approve_purchase_return(rid: int, request: Request):
    """**审核 / 过账**一张草稿采购退货单（v451）—— 扣库存 + 冲应付 + 回写源单状态。

    🔴 「保存并审核」与「保存草稿 → 之后再审核」走**同一条**函数
       （`db.purchase_return_post`），而它与"建单即过账"共用同一个效果实现
       （`_pr_apply_effects`）—— 本文件**不重写**任何一条业务规则（扣库存 / 冲应付 /
       源单状态回写全在数据层，唯一实现）。
    🔴 幂等靠数据层的条件 UPDATE 乐观锁：重复点「审核」不会把库存扣两次，
       而是报「这张单已被审核，请刷新后再看」。
    """
    u = _auth(request)
    if not db.purchase_return_get(int(rid)):
        raise HTTPException(404, "退货单不存在")
    r = db.purchase_return_post(int(rid), str(u.get("id") or ""), str(u.get("id") or ""))
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {"success": True, **(r if isinstance(r, dict) else {})}


@router.get("/transfer-orders")
def psi_list_transfer_orders(request: Request, status: str = "", date_from: str = "", date_to: str = "",
                             keyword: str = "", limit: int = 200, offset: int = 0,
                             order_by: str = "", order_dir: str = "",
                             operator_id: str = ""):
    """调拨单列表（只读投影，委派 `db.transfer_order_list`）。

    🔴 v443 的教训在这里先防一手：`limit` / `offset` / `order_by` / `order_dir` **必须显式声明** ——
       FastAPI 对未声明的 query 参数是**静默忽略**的（`?limit=` 被丢掉恒回默认值；
       `?order_by=` 被丢掉则排序永远不生效、零报错）。
    🔴 v478：+ `date_from` / `date_to` / `keyword`（日期区间 + 商品关键字，均后端过滤）/
       `order_by` / `order_dir`（服务端排序，白名单 `_TRANSFER_ORDER_SQL`）。全部默认空 = 不筛/不排
       ⇒ 老前端零影响。四个新参**全部关键字透传**到下游，理由同上（FastAPI 不认未声明参数）。
    """
    u = _auth(request)
    # v526（P1-1 第二期）：行级隔离 —— 销售员只看自己建的调拨单（与采购列表同义）。
    #   `transfer_orders.operator_id` 存的是**用户 id 字符串**（建单处 `str(u.get("id"))`），故用 id 匹配。
    if u.get("role") == "sales":
        operator_id = str(u.get("id") or "")
    rows = db.transfer_order_list(
        status=status or "", limit=int(limit or 200), offset=int(offset or 0),
        date_from=date_from or "", date_to=date_to or "", keyword=keyword or "",
        order_by=order_by or "", order_dir=order_dir or "", operator_id=operator_id or "")
    total = db.transfer_order_count(
        status=status or "", date_from=date_from or "", date_to=date_to or "", keyword=keyword or "",
        operator_id=operator_id or "")
    # v498：状态页签计数（`erp_db.py::transfer_order_counts`）—— 忽略 status、保留日期/关键字。
    #   **追加键**，不动 rows/count/total ⇒ 老前端（`inventory.py` 侧另有一个调用方，
    #   走的是它自己的响应结构）与本函数的既有消费方零影响。
    #   v526：计数同样纳入 `operator_id`，保证销售员看到的页签数字只算自己的单。
    counts = db.transfer_order_counts(
        date_from=date_from or "", date_to=date_to or "", keyword=keyword or "",
        operator_id=operator_id or "")
    # v992（P0-1）：合计行同样走后端（含 status、含 operator_id 行级隔离）。
    #   🔴 `operator_id` **必须传**：销售员只看自己建的单，合计也要只算他自己的 ——
    #      否则合计行比列表大，等于把他的调拨量报给了全公司。
    summary = db.transfer_order_summary(
        status=status or "", date_from=date_from or "", date_to=date_to or "",
        keyword=keyword or "", operator_id=operator_id or "")
    return {"success": True, "rows": rows, "count": len(rows), "total": total,
            "counts": counts, "summary": summary}


@router.get("/transfer-orders/{tid}")
def psi_get_transfer_order(tid: int, request: Request):
    """调拨单详情（v996 · P2）—— 只读派生，委派 `db.transfer_order_detail`。

    🔴 只读：本端点**不建表、不写库**，全部 SELECT（`get_db()` 的 finally 是 rollback，
       任何误加的 UPDATE 都会被静默丢弃 —— 故不许在这里写状态）。
    🔴 行级隔离与列表**同一口径**：`role == 'sales'` 只能看自己建的调拨单。
       列表侧是靠 `operator_id=` 过滤，详情侧没有"列表"可过滤 ⇒ 必须在服务端显式比对，
       否则销售员改 URL 里的 id 就能看到别人的调拨单（列表藏、详情露）。
    🔴 403 用**字符串 detail**：`HTTPException(4xx, detail={...})` 会把 dict 摊平
       （见铁律：要带结构就用 `JSONResponse`）。本端点前端只需一句中文原因。
    """
    u = _auth(request)
    d = db.transfer_order_detail(int(tid))
    if d is None:
        raise HTTPException(404, "调拨单不存在")
    if u.get("role") == "sales":
        _op = str((d.get("order") or {}).get("operator_id") or "")
        if _op != str(u.get("id") or ""):
            raise HTTPException(403, "无权查看他人创建的调拨单")
    return d


@router.post("/transfer-orders")
async def psi_create_transfer_order(request: Request):
    """建**调拨单**（v449：真正的**双仓**通道 调出仓 → 调入仓）。

    🔴 为什么不复用 `/api/inventory/transfer-orders`：那条归 `stock` 模块
       （业务员 / 会计 / 导购 / 司机都持有）⇒ 复用等于**把 v380 的进销存闸门
       当场作废**（与 `/api/purchase-orders` 归 `buying` 是同一条理由）。
       本端点委派 `db.transfer_order_create` —— 那条端点的实现就是它，一行不重写。
    🔴 为什么调拨**不能**放在 `sale_orders` 里：`sale_orders` 只有**一个**
       `warehouse_id`，「调出 → 调入」表达不了。系统里 `transfer_orders` 表
       （`from_warehouse_id` / `to_warehouse_id` 两列）才是它的真身。
    ⚠️ 建出来是 `status='draft'`；**过账**（真正移动库存）走
       `POST /transfer-orders/{tid}/complete` —— 与既有 `db.transfer_order_complete`
       逐字同款（FEFO / 负库存守卫都在 `inventory_adjust` 里，本文件不重写）。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    body = _body_dict(body)
    try:
        fw = int(body.get("from_warehouse_id") or 0)
        tw = int(body.get("to_warehouse_id") or 0)
    except (TypeError, ValueError):
        raise HTTPException(400, "调出仓 / 调入仓不是数字")
    if not fw:
        raise HTTPException(400, "请选择调出仓库")
    if not tw:
        raise HTTPException(400, "请选择调入仓库")
    if fw == tw:
        raise HTTPException(400, "调出仓库与调入仓库不能是同一个")
    raw = body.get("items")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(400, "请至少填一行调拨明细")
    items = []
    for it in raw:
        if not isinstance(it, dict):
            raise HTTPException(400, "调拨明细格式不正确")
        try:
            pid = int(it.get("product_id") or 0)
            q = float(it.get("quantity") or 0)
        except (TypeError, ValueError):
            raise HTTPException(400, "调拨明细里的数量不是数字")
        name = str(it.get("product_name") or "").strip()
        tag = name or (f"商品 {pid}" if pid else "未指定商品")
        if not pid:
            raise HTTPException(400, f"「{tag}」缺少商品编号，请从商品下拉里选一个")
        if q <= 0:
            raise HTTPException(400, f"「{tag}」的调拨数量要大于 0")
        items.append({"product_id": pid, "product_name": name, "quantity": q,
                      # 🔴 v996 修**真实记账缺陷**：原先这里只透传 4 个字段，把 `unit` 丢了。
                      #   下游 `db.transfer_order_create` 的 v683 逻辑正是靠 `it['unit']` 快照
                      #   `base_ratio` / `base_qty`，而过账（`transfer_order_complete::_qty_of_row`）
                      #   按 **base_qty** 搬货。丢了 unit ⇒ base_qty 恒 0 ⇒ 回退 quantity，
                      #   于是「用户填 2 箱，库存只搬 2 瓶」（前端 `TransferDocForm.buildBody`
                      #   的注释早已写明这条路径，但后端这一端没接上）。
                      #   空串时下游 `if _u:` 判空 ⇒ 与改动前逐字一致（老调用方零影响）。
                      "unit": str(it.get("unit") or "").strip(),
                      "unit_price": float(it.get("unit_price") or 0)})
    r = db.transfer_order_create(0, "", fw, tw, 0, str(u.get("id") or ""),
                                 str(body.get("note") or "").strip(), items=items)
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {**(r if isinstance(r, dict) else {})}


@router.post("/transfer-orders/{tid}/complete")
def psi_complete_transfer_order(tid: int, request: Request):
    """调拨**过账** —— 逐行 `inventory_adjust`（调出仓减、调入仓加），同一事务。

    🔴 委派 `db.transfer_order_complete`，不重写：它已在 `get_db_tx()` 里做
       「调出减 → 调入加」，任一失败即返回 error（负库存守卫在 `inventory_adjust`）。
    ⚠️ 只有 `draft` 能过账；重复过账返回 400（不是静默成功 —— 静默成功会让
       操作员以为库存动过了）。
    """
    u = _auth(request)
    try:
        r = db.transfer_order_complete(tid, str(u.get("id") or ""))
    except Exception as e:
        # 🔴 不能一律 `raise` 成 500：`db.transfer_order_complete` 在**过账失败**时
        #    抛 `_TransferPostingError`（v449 起改为抛异常 —— 原先 `return` 一个 error
        #    会让 `get_db_tx()` **正常提交**，留下"调出仓扣了、调入仓没加"的半截调拨）。
        #    那种情况是**用户能自己改**的输入问题（例如调出仓库存不足）⇒ 必须 400 + 人话。
        #    ⚠️ 只认这一个异常类型，其余异常原样抛出（不把真 bug 伪装成 400）。
        _perr = getattr(db, "_TransferPostingError", None)
        if _perr is not None and isinstance(e, _perr):
            raise HTTPException(400, str(e))
        raise
    if isinstance(r, dict) and "error" in r:
        raise HTTPException(400, r["error"])
    return {**(r if isinstance(r, dict) else {})}


@router.post("/transfer-orders/batch")
async def psi_batch_transfer_orders(request: Request):
    """批量过账调拨单（`POST /api/psi/transfer-orders/batch`）。

    body: `{"op": "complete", "ids": [1,2,3]}`
          `{"op": "note", "ids": [1,2,3], "note": "客户临时改地址"}`   ← v997 追加备注

    🔴 **逐单显式回报**（薄壳纪律 3）：过账会同时动两个仓的库存，一批 8 张里成了 5 张
    如果只回 `true`，老板看到的库存就是错的 8 张的量。所以逐单回 `{id, ok, reason?}`。

    ⚠️ 业务判据**一条都没在这里重写**：过账的「调出仓减 → 调入仓加」、负库存守卫、
    `draft` 闸门全在 `db.transfer_order_complete` 里（同一事务）。本端点只做
    「校验入参 → 循环调用 → 汇总结果」。

    🔴 成败判据与单张的 `psi_complete_transfer_order` **同一口径**（照抄，不另写一套）：
      · `db.transfer_order_complete` 过账失败时**抛** `_TransferPostingError`（v449 起改为抛
        —— 原先 `return` 一个 error 会被 `get_db_tx()` 当成正常退出而 commit，
        留下「调出仓扣了、调入仓没加」的半截调拨）⇒ 单张端点把它转 400 + 人话。
      · 批量端点不能照搬成 `raise`：**一单库存不足会让同批 N-1 张已经过账成功的结果全丢**
        （那些库存是真的动了）。所以这里转成**这一张**的失败 + 人话 reason，整批照常回报。
      · ⚠️ 仍然**只认** `_TransferPostingError` 这一种异常当作「用户能自己改的输入问题」；
        其余异常也逐单记下（带类型名，便于与业务原因区分）而不是原样抛出 —— 抛出会让
        「成功那几张到底成没成」变成无解问题。逐单记 ≠ 静默：它出现在 `results` 与审计留痕里。

    🔴 v532b 归属校验（越权洞，与 `/sale-orders/batch` 同一条纪律）：`role == 'sales'`
    的用户逐单校验归属，不匹配 ⇒ 该单记 `{"id": tid, "ok": False,
    "reason": "不是你创建的单据，无权操作"}` 并 `continue`，**不 raise、不塌整批**。
    判据复用 `_doc_owner_ok`（`core.py:489`），不新写第二套。
    ⚠️ `transfer_orders.operator_id` 同样是**用户 id 字符串**（不是人名）——
       与销售单同口径，见 `db.transfer_order_get` 的返回列。

    ⚠️ 老域 `POST /api/sale-orders/batch-sign`（`routers/sales.py`）—— **前端已无调用**，
       是孤儿端点，**勿复用**（调拨批量没有老域对应物，别照着它的写法做）。
    """
    u = _auth(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "请求体不是合法 JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "请求体必须是对象")

    op = str(body.get("op") or "").strip()
    if op not in _TRANSFER_BATCH_OPS:
        raise HTTPException(400, f"不支持的批量操作：{op or '(空)'}；"
                                 f"可选 {'/'.join(_TRANSFER_BATCH_OPS)}")
    raw_ids = body.get("ids") or []
    if not isinstance(raw_ids, list):
        raise HTTPException(400, "ids 必须是数组")
    ids = []
    for x in raw_ids:
        try:
            i = int(x)
        except (TypeError, ValueError):
            raise HTTPException(400, f"单据 id 不是整数：{x!r}")
        if i > 0 and i not in ids:
            ids.append(i)
    if not ids:
        raise HTTPException(400, "请先选择要操作的单据")
    if len(ids) > _BATCH_IDS_MAX:
        raise HTTPException(400, f"一次最多操作 {_BATCH_IDS_MAX} 张单据，请分批操作")

    _oper = str(u.get("id") or "")
    # v997：`note` 是唯一需要额外入参的批量操作 —— 在循环**之前**校验一次，
    #   否则 N 张单会各报一次「备注不能为空」，用户看到 N 条一模一样的错。
    _note_text = ""
    if op == "note":
        _note_text = str(body.get("note") or "").strip()
        if not _note_text:
            raise HTTPException(400, "请填写要追加的备注内容")
    # v999：标记在循环前校验一次（白名单校验在 db 层也有，这里提前拦下是为了
    #   N 张单不会各报一次「不支持的标记」；删标记 unmark 不需要入参）。
    _mark_text = ""
    if op == "mark":
        _mark_text = str(body.get("mark") or "").strip()
        if not _mark_text:
            raise HTTPException(400, "请先选择要打的标记")
    results = []

    for i in ids:
        # 🔴 v532b 归属校验（与 `/sale-orders/batch` 同源，见本函数 docstring）。
        #    ⚠️ `db.transfer_order_get` 返回的是**单头平铺 dict**（不是 `{"order": ...}`），
        #       不存在时返回 `None` 且**不抛**（v449 harness 用例已实证）。
        #    ⚠️ 仍然自己包 try/except + `continue`：一张单查不动不能带塌整批。
        #    🔴 v532c P2-3：与销售批量同口径 —— 三态分开报（见 `_err_reason` 旁的同族注释）。
        try:
            _t = db.transfer_order_get(i)
        except Exception as e:
            results.append({"id": i, "ok": False,
                            "reason": f"读取单据失败：{type(e).__name__}: {e}"})
            continue
        if not _t:
            results.append({"id": i, "ok": False, "reason": "单据不存在"})
            continue
        if not _doc_owner_ok(_t, u):
            results.append({"id": i, "ok": False,
                            "reason": "不是你创建的单据，无权操作"})
            continue
        try:
            # v997：按 op 分派。`note` 只追加备注、**不碰状态** —— 若误走 complete
            # 分支，点一下「追加备注」就会把库存真移走，这是不可逆的记账事故。
            if op == "note":
                rr = db.transfer_order_append_note(i, _note_text, _oper)
            elif op in ("mark", "unmark"):
                # v999：标记只改 mark 一列（db 层逐条 UPDATE + get_db_tx），
                #   绝不能落到 complete 分支 —— 那会把库存真搬走。
                _mr = db.transfer_order_mark([i], "" if op == "unmark" else _mark_text, _oper)
                # 单张批量里 missing 非空 = 这张单不存在，如实报失败（别记成成功）。
                rr = ({"error": "单据不存在"} if _mr.get("missing") else _mr)
            else:
                rr = db.transfer_order_complete(i, _oper)
        except Exception as e:
            # 🔴 与 `psi_complete_transfer_order` 同口径：**只认** `_TransferPostingError`
            #    ⇒ 那是用户能自己改的输入问题（例如调出仓库存不足）⇒ 落成逐单人话失败，
            #    绝不让一张单把整批打成 500（那 N-1 张的库存是真动过的，结果不能丢）。
            _perr = getattr(db, "_TransferPostingError", None)
            if _perr is not None and isinstance(e, _perr):
                results.append({"id": i, "ok": False, "reason": str(e)})
            else:
                results.append({"id": i, "ok": False,
                                "reason": f"执行异常：{type(e).__name__}: {e}"})
            continue
        # 正常返回时：与单张端点同口径 —— 带 `error` 键即失败，其余为成功。
        if isinstance(rr, dict) and "error" in rr:
            results.append({"id": i, "ok": False,
                            "reason": _err_reason(rr),
                            "status": rr.get("status", "")})
        else:
            results.append({"id": i, "ok": True,
                            "status": (rr.get("status", "") if isinstance(rr, dict) else "")})

    ok_count = sum(1 for x in results if x.get("ok"))
    fail_count = len(results) - ok_count
    # 留痕：把**失败的那几张**写进 ref_id，便于事后回答「哪几张没过账」。
    _failed_ids = ",".join(str(x["id"]) for x in results if not x.get("ok"))[:400]
    try:
        db.audit_log(u.get("display_name") or u.get("username") or "",
                     f"批量{_TRANSFER_BATCH_OPS[op]}调拨单 {len(ids)} 张"
                     f"（成功 {ok_count} / 失败 {fail_count}）",
                     "inventory", _failed_ids, f"op={op}")
    except Exception as e:
        logging.getLogger("hergent").warning(f"[psi] 批量调拨单审计留痕失败: {e}")

    return {"ok": True, "op": op, "op_label": _TRANSFER_BATCH_OPS[op],
            "requested": len(ids), "ok_count": ok_count, "fail_count": fail_count,
            "results": results}


# ────────────────────────────────────────────────────────────
# v993（P1-D1）单据中心 —— 跨采购/采购退货/销售/销售退货/调拨的混合流水（只读）
# ────────────────────────────────────────────────────────────
@router.get("/documents")
def psi_list_documents(request: Request, doc_type: str = "", status: str = "",
                       date_from: str = "", date_to: str = "",
                       customer_id: int = 0, supplier_id: int = 0,
                       keyword: str = "", limit: int = 100, offset: int = 0):
    """单据中心（对标舟谱「综合管理 › 单据中心」）。

    🔴 **只读视图**：无创建、无批量、无行操作 —— 查"某天到底发生了什么"用。
    🔴 **净额口径**：退货金额为负（已抵减）；`summary.net_amount` 走服务端，
       对**全部筛选结果**求和，不是当前页。前端表头必须注明"净额（退货已抵减）"。
    🔴 调拨单没有金额列 ⇒ 该行 `amount=null`，前端显示 `—`，SUM 自动跳过。

    `doc_type` 取值：`purchase` / `purchase_return` / `sale` / `sale_return` / `transfer`；
    空串 = 全部。`status` 是各单据表原始枚举值，前端按 `doc_type` 选对应中文词表。
    """
    d = _db_document_center_list(
        doc_type=str(doc_type or ""), status=str(status or ""),
        date_from=str(date_from or ""), date_to=str(date_to or ""),
        customer_id=int(customer_id or 0), supplier_id=int(supplier_id or 0),
        keyword=str(keyword or ""), limit=int(limit), offset=int(offset))
    d["success"] = True
    return d


@router.get("/composite-orders")
def psi_list_composite_orders(request: Request, date_from: str = "", date_to: str = "",
                              customer_id: int = 0, keyword: str = "",
                              only_with_return: bool = False,
                              limit: int = 100, offset: int = 0):
    """综合订单（对标舟谱「综合管理 › 综合订单」）。

    🔴 **只读派生视图**：按「客户 + 订单日期」把销售单与销售退货单合成一行，
       给 `销售 − 退货 = 净额`，不建表、不写库、无创建/批量/行操作。
    🔴 聚合键用 `order_date` 而非 `delivery_date`（后者生产全空，分组会把全公司合成一组）。
    🔴 `summary.net_amount` 对**全部筛选结果**求和，前端表底合计读它，不按本页求和。
    🔴 与单据中心的净额可对账：同一批单据，单据中心退货记负、这里退货记正并在净额里减。
    """
    d = _db_composite_order_list(
        date_from=str(date_from or ""), date_to=str(date_to or ""),
        customer_id=int(customer_id or 0), keyword=str(keyword or ""),
        only_with_return=bool(only_with_return),
        limit=int(limit), offset=int(offset))
    d["success"] = True
    return d
