/* ============================================================
   psi.js — 进销存（PSI）API 封装
   ------------------------------------------------------------
   后端：`server/routers/psi.py`（前缀 `/api/psi`，v391 薄壳 15 端点）。
   🔴 为什么**不**直接复用 `/api/purchase-orders`、`/api/sale-orders`、`/api/inventory`：
      那三个路径分别归后端模块 `buying` / `sales` / `stock`，而业务员 / 会计 / 导购 /
      司机都持有它们 ⇒ 直接复用等于**把「进销存只给老板」的闸门当场作废**。
      走 `/api/psi` 时后端按模块 `inventory` 裁决（`_DEFAULT_PERMS` 里只 boss/admin 有）。

   🔴 三条使用纪律（与后端薄壳一一对应）：
     1. **不要在前端重抄业务规则**。信用额度校验 / 审批阈值 / 促销 / 批次留痕都在后端
        （信用校验在 `routers/sales.py::create_sale` 体内，**不在 db 层**）⇒ 前端只管传参、
        显示后端返回的失败原因。前端再写一份 = 同一规则两个实现，必然漂移。
     2. **单位以商品档案为准**（`refs().products[].order_unit`）。进销存**永不落大单位**。
     3. **失败必须显式**：`api()` 会把后端 detail 抛成 `Error`，页面要显示它，
        不许 `catch {}` 吞掉（恒空恒 0 零报错 = 静默失效）。

   ⚠️ `api()` 契约（见 `api/client.js`）：成功返回 `data.data`（无该字段则返回整包）；
      失败抛 `Error`，并挂 `err.status` / `err.payload`。
   ============================================================ */
import { api, apiBlob } from './client.js'

/* 拼查询串：空串 / null / undefined / false / 0 一律**不发**（= 后端默认值 = 不限）。
   🔴 用 URLSearchParams 而不是手拼 —— `keyword` 里出现 `&`、`#`、中文时手拼必坏。 */
function qs(params) {
  const p = new URLSearchParams()
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '' || v === false || v === 0) return
    p.append(k, String(v))
  })
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const psiApi = {
  /* ---- 自检 ---- */
  /** 能力自检：返回 `{ok,module,label,status,user_id,role}`。用于页面顶部闸门状态条。 */
  meta: () => api('/api/psi/meta'),

  /* ---- 基础资料（建单下拉） ---- */
  /**
   * 基础资料。`kind` = `all` | `warehouses` | `suppliers` | `customers` | `products` | `users`
   * （可逗号组合）。
   * 🔴 702 客户 / 473 商品，**必须带 keyword 搜**，别整表拉。
   * 🔴 `products[].order_unit` 是「报单单位」唯一权威来源，填数量前先判它。
   * 🔴 `users`（v403）= 单据「创建人」筛选下拉的选项，读**主库账号**。
   *    后端主库不可读时**不返回这个键** ⇒ 调用方要 `Array.isArray(d.users)` 判存在，
   *    不存在就把这一项藏起来。**不要**改用员工档案顶替：`hr_employees` 与 `users`
   *    是两套编号（实测 users id=2=张俊峰 / hr_employees id=2=王老板，id=7 才是张俊峰），
   *    同一个 id 会显示成另一个人 —— 选出来的单据归属是错的，而且不报错。
   */
  refs: (kind = 'all', keyword = '', limit = 200) =>
    api(`/api/psi/refs${qs({ kind, keyword, limit })}`),

  /**
   * 建单页「单位 × 价格」联动（v683）—— 可用档位 / 预选档 / 每档该填的单价及来源。
   *
   * @param {number} productId 商品 id
   * @param {string} kind `purchase` | `purchase_return` | `sale` | `sale_return` | `gift` | `transfer`
   * @param {object} extra  `{customer_id}`（销售侧）或 `{supplier_id}`（采购侧）—— 给了就
   *                        **优先**带出该客户/该供应商的上次成交价
   * @returns `{product_id,kind,base_unit,conv_text,archive_price,default_unit,
   *            unit_options:[{key,name,ratio,price,price_source,archive_price}],last_scoped}`
   *
   * 🔴 这是单位与价格的**唯一来源**。前端不许把 `archive_price` / `purchase_price`
   *    自己乘 ratio —— 档案价是「元/小单位」，乘错一个量级就是真实的错价
   *    （v680 之前采购页把 7.22 元/板 算成 0.72 元/板，生产 330 个商品受影响）。
   */
  productPricing: (productId, kind = 'sale', extra = {}) =>
    api(`/api/psi/product-pricing${qs({ product_id: productId, kind, ...(extra || {}) })}`),

  /**
   * 自由退货的**提醒**（v684）：这批商品在该供应商/该客户的历史单据里出现过吗？
   *
   * @param {string} kind `purchase`（采购退货）| `sale`（自提退单 / 车销退单）
   * @param {number} partnerId 供应商 id / 客户 id。0 = 还没选人 ⇒ 后端 `skipped=true`
   * @param {number[]} productIds 商品 id 列表
   * @returns `{kind, partner_id, checked, matched, missing, skipped}`
   *
   * 🔴 只用于**行内提醒**，**绝不拦提交**：老板口径是「选到没有历史记录的商品也允许退，
   *    只是让人知道一下」。判定口径（哪些单据状态算数）只在后端
   *    `db/queries/partner_history.py`，前端不许自己拼 SQL 或猜。
   */
  partnerProductHistory: (kind = 'purchase', partnerId = 0, productIds = []) =>
    api(`/api/psi/partner-product-history${qs({
      kind, partner_id: partnerId, product_ids: (productIds || []).join(','),
    })}`),

  /* ---- 库存（只读投影） ---- */
  /**
   * 批次级库存，**默认按到期日升序**（低温奶先出最早到期；无到期日排最后）。
   * @param {object} p `{keyword, brand, warehouse_id, expiring_within_days, only_saleable, limit, offset}`
   * @returns `{rows,total,limit,offset,order}`；每行带 `expiry_days_left` / `expiry_status` / `saleable`
   */
  stock: (p = {}) => api(`/api/psi/stock${qs(p)}`),

  /** 工作台 4 个 KPI。返回含 `empty_hint`（全 0 时的引导文案）与 `thresholds`。 */
  stockSummary: (warehouseId = 0) =>
    api(`/api/psi/stock/summary${qs({ warehouse_id: warehouseId })}`),

  /** 临期清单（未满 days 天到期）。 */
  stockExpiring: (days = 30) => api(`/api/psi/stock/expiring${qs({ days })}`),

  /* ── v1010（P1-3）库存查询页 7 页签里另外 4 个视图的数据源 ──────────────
     全部只读。每个端点都会带回「为什么是空的」的说明字段
     （`hint` / `empty_reason`），界面必须显示它，不要自己编一句「暂无数据」——
     编出来的那句分不清「没有」和「没做」。 */
  /** 库存流水。返回 `type_options`（类型筛选下拉）/ `summary` / `only_opening` / `hint`。 */
  stockLogs: (p = {}) => api(`/api/psi/stock/logs${qs(p)}`),
  /** 实时占用（商品 × 仓）。返回 `empty_reason`。 */
  stockOccupancy: (p = {}) => api(`/api/psi/stock/occupancy${qs(p)}`),
  /** 出入库在途 = 已确认未入库的采购单 + 未过账的调拨单。返回 `hint`。 */
  stockInTransit: (p = {}) => api(`/api/psi/stock/in-transit${qs(p)}`),
  /** 进销存报表（期初 + 入库 − 出库 = 期末，按商品 × 仓）。返回自带 `matches` 交叉校验。 */
  stockLedger: (p = {}) => api(`/api/psi/stock/ledger${qs(p)}`),

  /**
   * **按商品聚合**的库存（v408 P1-1：新建采购单明细行的「可用库存 / 实际库存」两列）。
   *
   * @param {number[]} ids 商品 id。**必传且 ≤300**；不传 ⇒ 后端返回空（不是全表）。
   * @param {number} warehouseId 页面**当前所选**的仓库（口径已拍定：选哪个仓就看哪个仓）。
   *        传 0 = 全部仓（此时 `warehouse_name` 为空，界面要标成「全部仓」而不是留空）。
   *        ⚠️ `qs()` 会把 `0` 当空值**不发**这个参数 —— 后端 `warehouse_id` 默认值也是 0，
   *           两者语义**恰好一致**（不算 bug，但属于隐含耦合，改 `qs` 的空值规则时要一起看）。
   * @returns `{rows,warehouse_id,warehouse_name,requested,found,hint}`
   *   `rows[].{product_id, batch_rows, quantity, saleable_quantity, expired_quantity,
   *            no_expiry_quantity, occupied_quantity, available_quantity}`
   *
   * 🔴 口径（界面必须照着显示，否则会和舟谱对不上号）：
   *    · `quantity`           = **实际库存**（全部批次，含已过期）
   *    · `saleable_quantity`  = **可销售库存**（只算可售批次，唯一源 = 后端 `SALEABLE_BATCH_COND`）
   *    · 差额 `expired_quantity` = 已过期、**须走报损**那部分
   *    · `occupied_quantity`  = **已订未发占用**（状态=`confirmed` 的销售单行合计，P0-5 新增）
   *    · `available_quantity` = **可用可售** = `saleable_quantity − occupied_quantity`（可为负=超卖预警，P0-5 新增）
   *    舟谱的「可用」= 可销售 − 订单占用；本系统现已实现占用（`deliver` 时才真正扣库存，
   *    故占用只影响「可用可售」的计算与展示，不改 `draft` 不落账的既有契约）。
   *
   * 🔴 **"没查到" 与 "是 0" 是两件事**：`rows` 里**没有**某个 id ⇒ 查过了、该商品
   *    在该仓真的是 0；只有**请求失败**（抛异常）才该显示 `—`。用失败去显示 0 就是编数。
   */
  stockByProduct: (ids = [], warehouseId = 0) =>
    api(`/api/psi/stock/by-product${qs({
      ids: (Array.isArray(ids) ? ids : []).filter(x => Number(x) > 0).join(','),
      warehouse_id: warehouseId,
    })}`),

  /* ---- 采购 ---- */
  /**
   * 采购单列表。
   * @param {object} p `{status, supplier_id, date_from, date_to, keyword, warehouse_id,
   *                     creator, only_marked, exclude_status, limit, offset}`
   *   · `keyword`        单号 / 供应商名 / 备注 模糊匹配
   *   · `creator`        创建人（用户 id）
   *   · `only_marked`    只看「已标记」
   *   · `exclude_status` 服务端排除的状态（逗号分隔）。
   *     🔴 侧栏「采购单 / 采购退货单」是**同一条 path + 不同 query**：排除必须在 SQL 里做。
   *        前端「先分页、再从当页过滤」会让每页少几行、`total` 对不上、翻页静默跳记录。
   * @returns `{orders, total, counts, summary, limit, offset}`
   *   · `counts`  按状态计数（**忽略 `status` 筛选、保留其它筛选**）⇒ 状态页签上的数字。
   *     键 = 各状态值 + `all`；某状态为 0 时**不会出现该键**，取值一律用 `counts[k] || 0`。
   *   · `summary` `{order_amount, received_amount, paid_amount, unpaid_amount, count}` —— 底部合计行。
   *   · 每行额外带 `creator_name`（创建人姓名，后端读主库解析，**可能为空串**）
   *     ＋ `has_items`（是否有明细行）。
   *     🔴 `has_items=false` 的行（历史导入单只落了表头）其「订单数量 / 入库金额」是
   *        **真没有**，界面必须显示 `—` 而不是 `0` —— 后者会被读成「入库了 0 元」。
   *
   * v408（P1-3）追加 3 个筛选参数（同样默认空 = 不筛）：
   *   · `source`           单据来源，**精确**匹配（取值 = `PO_SOURCE` 的键：`manual` / `zhoupu` / `ai`）。
   *     ⚠️ 后端是**等值**匹配不是 LIKE —— 传 `man` 不会命中 `manual`。
   *   · `print_state`      `'printed'`(打印数>0) / `'unprinted'`(=0)；其它值后端**不筛**。
   *   · `product_keyword`  按**明细商品名 / 条码**找单（后端 EXISTS 子查询 ⇒ 一行不会重复出现）。
   *   v414（P2-6）再追加 1 个：
   *   · `returnable`   传 `1` = 只看**进过货**的单（`received` / `partial` / `returned`）。
   *     退货建单页选「原采购单」时用它 —— 没入库的单没有货可退。
   *     ⚠️ 它只是**粗筛**：「这张单还能不能退、还能退多少」由 `returnPreview()` 逐行算余量，
   *        别在前端再判一次（那是第二份实现）。`returned`（部分退货后源单的状态）**在**列表里
   *        —— 只放 `received/partial` 会让「退第二批」时搜不到那张单（静默假否定）。
   *   🔴 没有 `approver`（审核人）参数：全系统从不记录采购单审核人 ——
   *      `purchase_order_approve(oid)` 连操作人入参都没有，`audit_time` 只存时间，
   *      `approval_history.approver_name` 那列采购单从不写（生产/本地均 0 行）。
   *      要支持它必须先做**留痕**（加列 + 两个 approve 调用方传操作人），不是加个 where。
   */
  listPurchases: (p = {}) => api(`/api/psi/purchase-orders${qs(p)}`),

  /**
   * 批量操作（对齐舟谱「批量操作 ▾」）。
   * @param {'approve'|'unapprove'|'cancel'|'print'|'mark'|'unmark'|'note'} op
   * @param {number[]} ids 单据 id
   * @param {object} [extra] `{mark}`（op=mark）/ `{note}`（op=note）
   * @returns `{op, op_label, requested, ok_count, fail_count, results[], counts?, mark?}`
   *   🔴 后端**逐单回报** `results[].{id, ok, reason?}`，从不回一个笼统的 success。
   *      「批量审核 20 张、实际成了 12 张」必须让用户看见 —— 所以这里**不能**只看 `ok_count`
   *      就弹"操作成功"，要把失败的那几张连同 `reason` 一并说出来。
   */
  batchPurchases: (op, ids, extra = {}) =>
    api('/api/psi/purchase-orders/batch', { method: 'POST', body: { op, ids, ...extra } }),

  /**
   * v532：销售单批量操作（后端 v532 已交付并部署，erp 仓 dc7e6a0 + 2eecc2e）。
   * @param {'deliver'|'sign'|'cancel'|'reject'} op
   * @param {number[]} ids 销售单 id（**仅限 `sale_orders`** —— 退单视图的行来自
   *   `return_orders`，是另一套编号空间，传过去会打到不相干的单上）
   * @param {object} [extra] 预留扩展字段
   * @returns `{ok, op, op_label, requested, ok_count, fail_count, results:[{id, ok, reason?, status?}]}`
   *   🔴 与 `batchPurchases` 同口径：后端**逐单回报**，绝不回一个笼统的 success。
   *      真实失败原因示例（界面必须原样展示，用户据此行动）：
   *        · 「状态错误：只有草稿或已确认状态的订单才能发货」
   *        · 「不是你创建的单据，无权操作」
   */
  batchSales: (op, ids, extra = {}) =>
    api('/api/psi/sale-orders/batch', { method: 'POST', body: { op, ids, ...extra } }),

  /**
   * v532：调拨单批量操作（端点 `POST /api/psi/transfer-orders/batch`）。
   * @param {'complete'} op 目前后端只支持「完成」（= 过账，真正移库）
   * @param {number[]} ids 调拨单 id
   * @param {object} [extra] 预留扩展字段
   * @returns 同 `batchSales`（逐单回报，失败带原因）
   */
  batchTransfers: (op, ids, extra = {}) =>
    api('/api/psi/transfer-orders/batch', { method: 'POST', body: { op, ids, ...extra } }),

  /**
   * 单张「打印」计数（+1）。
   * 🔴 只记数、不生成文件 —— 真正的打印是浏览器 `window.print()`。落库是必须的：
   *    「打印数」是判断「这张单到底打没打给供应商」的依据，只在前端打印的话刷新即归 0。
   */
  printPurchase: (id) => api(`/api/psi/purchase-orders/${id}/print`, { method: 'POST' }),

  /**
   * 建采购单。
   * body: `{supplier_id, warehouse_id, note?, order_date?, expected_date?,
   *         items:[{product_id, quantity, unit_price, unit?, batch_no?, expiry_date?, production_date?}]}`
   *   · `order_date` 单据日期（`YYYY-MM-DD`，留空 = 建单当天）—— 用来补录昨天的到货单。
   *     ⚠️ v403 之前这个字段**不在后端模型里**，传了会被静默丢弃；现在真的落库。
   *   · `expected_date` 预计到货日期（同一批修复，此前也是被丢掉的）。
   * 🔴 `batch_no` / `expiry_date` 是低温奶效期的**唯一登记时机**（v392 起真的会落库）：
   *    入库时 `purchase_order_confirm` 逐行读这两列交给 `batch_in`。
   *    `expiry_date` 必须是 `YYYY-MM-DD`，否则后端 400（原因：脏日期会让 SQLite 的
   *    `date()` 静默变 NULL ⇒ 排序与临期档位全错且零报错）。
   */
  createPurchase: (body) => api('/api/psi/purchase-orders', { method: 'POST', body }),

  /**
   * P1-4 编辑一张尚未入库的采购单（draft / pending_approval / cancelled）。
   * 后端 `purchase_order_update` 会整单重写（表头 + 删旧明细重插），已入库的单返回 400 拒绝。
   */
  updatePurchase: (id, body) =>
    api(`/api/psi/purchase-orders/${id}`, { method: 'PUT', body }),

  /** 采购单「发单」：把已审核通过（confirmed）的采购单正式下发给供应商（v481 P2-②）。 */
  issuePurchase: (id) => api(`/api/psi/purchase-orders/${id}/issue`, { method: 'POST' }),

  /**
   * P1-1 供应商维度应付余额 / 预付余额（跨该供应商全部单据）。
   * 新建采购单选了供应商即调，让老板开单前就看到「这供应商我们还欠多少、预先付了多少」。
   */
  supplierBalance: (sid) => api(`/api/psi/suppliers/${sid}/balance`),

  getPurchase: (id) => api(`/api/psi/purchase-orders/${id}`),

  /** v452-followup（O10）：行内编辑采购单表头的「备注 + 预计到货」两个安全字段。
   *  只改这两个、不限制单据状态（已确认/已入库单也能改，因为它们不影响账本/库存/应付）。
   *  body: `{ note?, expected_date? }` —— 只传要改的键。 */
  updatePurchaseHeader: (id, body) =>
    api(`/api/psi/purchase-orders/${id}/header`, { method: 'PUT', body }),

  /** 确认 → **到货入库**：逐行 `batch_in`（记批次/效期）+ 应付 + 凭证 + 加权成本。 */
  confirmPurchase: (id) => api(`/api/psi/purchase-orders/${id}/confirm`, { method: 'POST' }),

  /** 分批到货（部分收货）。body: `{items:[{product_id, quantity}]}`；只调整总量、不落批次。 */
  receivePurchase: (id, body) =>
    api(`/api/psi/purchase-orders/${id}/receive`, { method: 'POST', body }),

  /* ---- 采购退货（v414 P2-6，详情页「转单为 → 采购退货」）------------------
     🔴 走 `/api/psi/...` 而**不是**既有的 `POST /api/purchase-returns`：
        那条归 `buying` 模块（业务员 / 会计 / 导购都持有）⇒ 用它等于把「进销存只给
        老板」的能力闸门当场作废；且它的错误分支写成 `return HTTPException(...)`，
        `return` 一个 HTTPException **不会被 FastAPI 当错误** ⇒ 客户端拿到 500
        而不是那句 detail（失败原因看不到）。
     ------------------------------------------------------------------- */

  /**
   * 可退预览：这张采购单每行还能退多少。
   * @returns `{order, can_return, reason, items, total_amount, note}`
   *   · `items[].{product_id, product_name, unit, base_unit, quantity, base_qty,
   *               received_qty, returned_qty, returnable_qty, unit_price,
   *               base_unit_price, amount}`
   *   🔴 四个数量字段（`base_qty` / `received_qty` / `returned_qty` / `returnable_qty`）
   *      **全是小单位** —— 其中 `received_qty` 是「已入库」，**不是**订单行上那个同名的
   *      原单位列（两者量纲不同，别串用）。
   *   🔴 `can_return=false` 时 `reason` **一定**有人话原因（如「这张单还没入库」），
   *      界面照显 —— 不许让用户对着一个点不动的按钮猜为什么。
   *   🔴 可退量在**后端**算（`received_qty × ratio` 那类折算不许在前端重写一遍：
   *      ratio 的来源列是混类型（空串），两端判定会相反 ⇒ 必然分岔）。
   *   ⚠️ `total_amount` 是**可退金额**；**没有**「可退总数量」这种字段 ——
   *      不同商品的小单位不同（袋 / 瓶 / 盒），跨商品求和是没有意义的伪指标。
   */
  returnPreview: (id) => api(`/api/psi/purchase-orders/${id}/return-preview`),

  /**
   * 落一张采购退货单（扣库存 + 冲应付 + 把源单标成「已退货」）。
   * @param {number} id 原采购单 id
   * @param {object} body `{reason?: string, items:[{product_id, product_name, quantity, unit_price}]}`
   *   🔴 `quantity` 与 `unit_price` 必须**成对**是小单位口径（数量折小单位、
   *      单价折「元 / 小单位」）—— 只折数量不折价，退货金额会差 ratio 倍，**且零报错**。
   *      `returnPreview()` 给的就是这一对口径的默认值，**不要**再乘 / 除一次。
   *   🔴 前端也会拦「数量 > 可退量」，但**唯一强制**在后端 —— 前端拦不住直接打接口的人，
   *      而退货是不可逆的库存动作。后端 400 的原样显示即可。
   */
  returnPurchase: (id, body) =>
    api(`/api/psi/purchase-orders/${id}/return`, { method: 'POST', body }),

  /* ---- 详情页「货款 / 入库单」两个 tab（v404）---- */

  /**
   * 「货款」：订单信息 + 付款流水。
   * 返回 `{order: {...}, payments: [...]}`。
   *   · `order.ap_amount` / `ap_unpaid_amount` **可能是 `null`** —— 含义是「这张单没有应付记录」
   *     （舟谱导入的历史单没走过入库确认），界面必须显示 `—`，**不要当 0**。
   *   · `order.unpaid_amount`（未结）才是唯一口径：`max(0, received_amount − paid_amount)`。
   *   · `payments[].operator_name` 由后端解析（**界面不许印内部账号 id**）。
   */
  getPurchasePayments: (id) => api(`/api/psi/purchase-orders/${id}/payments`),

  /**
   * 登记一笔付款。body: `{amount, account?, note?}`。
   * 🔴 后端会拒的四种情况（都会返回 400 + 中文原因）：金额 ≤ 0、超过未结金额、
   *    会计期间已关闭、这张单没有应付记录。**不要在界面上替它判断后就静默不发** ——
   *    那道判据的唯一实现就在后端，前端再写一份必然漂移。
   */
  createPurchasePayment: (id, body) =>
    api(`/api/psi/purchase-orders/${id}/payments`, { method: 'POST', body }),

  /**
   * v697「预付款」：货还没到，先付给供应商。
   *
   * 🔴 与 `createPurchasePayment` **是两个端点、两套前置条件**，不要合并：
   *    · 本方法 = 货未到（`status='approved'`），后端**不碰应付行**（那时还没有）；
   *    · `createPurchasePayment` = 货已到，后端要求有应付行且金额 ≤ 未结。
   *    合并成一个端点后「用哪套安全闸」就取决于客户端传的参数 —— 钱的操作不这样设计。
   */
  createPurchasePrepayment: (id, body) =>
    api(`/api/psi/purchase-orders/${id}/prepayments`, { method: 'POST', body }),

  /**
   * 「入库单」：这张单的到货入库明细。
   * 返回 `{empty, reason?, derived, head, items, summary}`。
   *   · `empty=true` ⇒ 只有一个 `reason`（人话，如「这张单还是草稿，没有入库单。」），
   *     **没有 `items`** ⇒ 界面走空态，不要渲染一张全 0 的表。
   *   · `head.inbound_no` 由源单号生成（`CD…` → `RK…`），是**展示用编号**。
   */
  getPurchaseInbound: (id) => api(`/api/psi/purchase-orders/${id}/inbound`),

  /**
   * 「查看日志」：这张单的操作日志（**只读派生视图**，不建表）。
   * 返回 `{order_no, status, entries, count, hint}`；
   * `entries[].{at, event, detail, operator, operator_name, source}`，按时间**倒序**（最新在上）。
   *
   * 🔴 只有 5 类动作**真的留了痕**：建单 / 审核 / 已入库 / 登记付款 / 采购退货。
   *    「订单修改」等动作没有任何痕迹 —— **不会出现**，界面要照 `hint` 说明，
   *    否则用户会把「没有修改记录」读成「这张单没人改过」。
   * 🔴 `operator_name` 在「审核」「已入库」上**恒为空串**（源头没记是谁做的：
   *    `audit_time` 只有时间、`batch_trace` 没有操作人列）⇒ 界面必须显示 `—`，
   *    **不许**用「创建人」顶替 —— 那是另一个事实。
   * 🔴 数据源**不是** `audit_logs`：那张表的 `module` 只有 `'auth'`（登录日志），
   *    按 `ref_id` 关联会把别人的**登录记录**印成采购单日志。
   *
   * v408（P1-6）`productId`：传了 = **只看这一行商品**的痕迹（入库 / 退货）。
   *   🔴 行级模式下**整单事件（建单 / 审核 / 付款）会被排除** —— 它们本来就没有
   *      "哪一行"这个维度。所以"空结果"是**正确结果**，界面要照 `hint` 换文案，
   *      否则用户把「这一行没有痕迹」读成「这张单没人动过」。
   *   ⚠️ `productId` 为 0 / 不传 = 整单日志（与 v408 之前**逐字相同**）。
   */
  getPurchaseLogs: (id, productId = 0) => api(
    `/api/psi/purchase-orders/${id}/logs` + (Number(productId) ? `?product_id=${Number(productId)}` : '')),

  /**
   * 详情页「上一条 / 下一条」+ 位置读数。
   *
   * 返回 `{id, prev_id, next_id, has_prev, has_next, pos, total}`。
   *
   * 🔴 **口径只有一条：全库 `id DESC` 顺序**（= 列表页默认视图的顺序）。
   *    它**不跟随**列表筛选 —— 所以界面必须把口径写出来（「按采购单顺序，不受列表筛选
   *    影响」）。把 `pos` 说成「当前筛选里的第几条」是**另一个事实**，不许混。
   * 🔴 `prev_id` / `next_id` 为 `0` 表示**到头了**（不是"第 0 条"）；
   *    判据用 `has_prev` / `has_next`，别用 id 非零来推。
   */
  getPurchaseNeighbors: (id) => api(`/api/psi/purchase-orders/${id}/neighbors`),

  /* ---- 采购单自定义字段（v415 P2-7）-------------------------------------
     🔴 「字段的定义」与「字段的值」是**两件事**，两条路不能混：
        · 定义（有哪些字段、叫什么、文本还是数字）= `/purchase-custom-fields` 四条；
        · 值（某张单上这个字段填了什么）= 建单时随单落库（`createPurchase` 的 `extra`）
          ＋ 事后补填走 `/purchase-orders/{id}/extra`。
        为什么值要有**两条路**：建单时必须与单据**同事务** —— 分两次写会出现「单建成了、
        自定义字段没了」的半截状态，而用户看到的是"保存成功"（静默半截）。
        建单之后再改才适合独立端点。
     🔴 全部走 `/api/psi` ⇒ 自动继承模块 `inventory` 的裁决（默认只有 boss/admin 持有）。
     🔴 **唯一实现不在本文件，也不在页面里** —— 定义层与校验层全在
        `server/db/queries/forecast_columns.py`（v161 为报单矩阵造的那个引擎，v415 扩到采购单域）。
        页面**不许**自己判「字段存不存在 / 是不是数字 / 名字有没有重复」——
        抄一份必然在边界上分岔（本仓反复出现的「同一规则抄多份」）。
     ⚠️ 所有失败都是 **400 + 人话**（`ValueError` 原文），`api()` 会抛成 `Error`
        ⇒ 页面**原样显示** `e.message`，不许 `catch {}` 吞掉。
     ------------------------------------------------------------------- */

  /**
   * 自定义字段**定义**清单。
   * @returns `{columns: {module, system, custom}}`
   *   · `custom[]` = `{key, label, type, sort_order, protected:false}`（`type` ∈ `text` / `number`）
   *   · `system`  对采购单作用域**恒为空数组** —— "哪些列不可删"的唯一源是前端 `PO_COLS`，
   *     在这里再登记一份就是同一个事实的第二份拷贝（见后端该模块 docstring ⑦）。
   *     ⚠️ 别把 `system` 当"采购单的系统列清单"用 —— 它是空的，不是"没有系统列"的反证。
   *   🔴 `key` 形如 `p_ab12cd34`（前缀 `p_`），**恒不由前端生成**：本地造 key 只活在这台
   *      浏览器，服务端引用不到，换设备后这一列连同它上面的数据一起消失。
   */
  listPurchaseCustomFields: () => api('/api/psi/purchase-custom-fields'),

  /**
   * 新增一个自定义字段。`type` 只支持 `text` / `number`（缺省 `text`）。
   * @returns `{success, column: {key,label,type,sort_order,protected}}`
   * ⚠️ 名字上限 12 字、整个租户上限 30 个字段 —— 判据全在后端，超限返回 400 原文。
   */
  addPurchaseCustomField: (label, type = 'text') =>
    api('/api/psi/purchase-custom-fields', { method: 'POST', body: { label, type } }),

  /** 改字段的显示名 / 顺序。系统字段只读（采购单作用域没有系统字段）。 */
  updatePurchaseCustomField: (key, body = {}) =>
    api(`/api/psi/purchase-custom-fields/${encodeURIComponent(key)}`, { method: 'PUT', body }),

  /**
   * 删除一个自定义字段，并**同事务**清掉所有采购单上该字段的值。
   * @returns `{success, key, label, purged_products}`
   *   🔴 `purged_products` 是 **products 时代的历史键名**，语义 = **被清掉该键的采购单张数**。
   *      界面必须把这个数字**如实报出来** —— 「删了字段、N 张单上的值也一起没了」是用户
   *      要知道的事；静默清掉就是数据损失而不告知。别按字面读成"被清理的商品数"。
   */
  deletePurchaseCustomField: (key) =>
    api(`/api/psi/purchase-custom-fields/${encodeURIComponent(key)}`, { method: 'DELETE' }),

  /**
   * 写**一张**采购单的自定义字段值（详情页补填用）。
   * @param {number} id 采购单 id
   * @param {object} values `{字段key: 值}`；值传 `''` / 空白 = **清空该字段**
   *        （≠「没提交这个键」—— 前者会从 `extra_json` 里删掉该键，后者保持原值不动）。
   * @returns `{success, order_id, updated}`
   * ⚠️ 后端只回 `updated`（写入行数，单张单只能是 0 或 1），**不回新值** ——
   *    调用方想知道最新值要自己重拉详情（`getPurchase`）。
   * 🔴 后端把「编号非法 / 单据不存在」也做成 **400**（而不是静默 success），因为
   *    那种情况下这次调用**什么都没改**，回 success 就是"静默假成功"。
   */
  setPurchaseExtra: (id, values) =>
    api(`/api/psi/purchase-orders/${id}/extra`, { method: 'POST', body: { values } }),

  /* ---- 附件（v408 P1-8）-----------------------------------------------
     🔴 走 `/api/psi/...` 而**不是**既有的通用端点 `/api/attachments`：那套只做登录校验、
        不校验这张单归谁 ⇒ 任意登录用户传别人的 `ref_id` 就能列/下/删别人的附件。
        这里四个端点后端都带归属校验（`_doc_owner_ok`）。
     ⚠️ 上传是 **JSON + base64**（不是 multipart）：后端沿用既有 `/api/attachments` 的
        契约，且 `upload_security` 要拿到完整字节做文件头嗅探。
        base64 比原文件大约 1/3 ⇒ 20MB 上限的附件请求体约 27MB，前端要先按 `max_mb` 预检，
        别让用户等半天才收到 400。
     ------------------------------------------------------------------- */
  /** 附件列表。返回 `{items, count, max_mb}`；`items[]` 带 `operator_name`（上传人姓名）。 */
  getPurchaseAttachments: (id) => api(`/api/psi/purchase-orders/${id}/attachments`),

  /**
   * 上传一个附件。
   * @param {number} id 采购单 id
   * @param {string} filename 原始文件名（**同名会被后端拒绝** —— 磁盘名按名字拼，同名会覆盖旧文件）
   * @param {string} dataB64 文件内容的 base64（**不含** `data:...;base64,` 前缀）
   */
  uploadPurchaseAttachment: (id, filename, dataB64) => api(
    `/api/psi/purchase-orders/${id}/attachments`,
    { method: 'POST', body: { filename, data_b64: dataB64 }, timeout: 120000 }),

  /** 删除一个附件（后端会判断是否还有别的行引用同一文件，再决定删不删盘上文件）。 */
  deletePurchaseAttachment: (id, aid) => api(
    `/api/psi/purchase-orders/${id}/attachments/${aid}`, { method: 'DELETE' }),

  /**
   * 下载附件 —— 走 `apiBlob`（**带 Bearer**），不能 `<a href>`。
   * @returns {Promise<Blob>}
   */
  downloadPurchaseAttachment: (id, aid) => apiBlob(
    `/api/psi/purchase-orders/${id}/attachments/${aid}/download`),

  /* ---- 采购结算单（v408 P1-9）-------------------------------------------
     🔴 它与三样既有东西都**不是一回事**，别串用：
       · `receivables(type='ap',ref_type='purchase')` = 每张采购单一行**应付台账**；
       · `ap_invoices`                                = 供应商**发票**（票）；
       · `payment_batches`                            = **付款批次**（付钱）。
     结算单 = 一个供应商 + 一段时间，把若干已入库采购单（应付）＋退货单（冲减）
     汇总成一张**对账单**。🔴 **它不碰钱**：只到「已确认」，付款仍走 `recordPurchasePayment`。 */
  /** 结算单列表。`{supplier_id, status, limit, offset}`；`status` 空串 = 全部。 */
  listSettlements: (p = {}) => api(`/api/psi/purchase-settlements${qs(p)}`),

  /** 新建结算单（草稿）。`{supplier_id, period_from, period_to, note}`。 */
  createSettlement: (body) => api('/api/psi/purchase-settlements', { method: 'POST', body }),

  /**
   * 候选单据（还没结算过的已入库采购单 + 退货单）。
   * ⚠️ `taken=true` 的行**要显示出来**（已经进过别的结算单），不是隐藏 ——
   *    隐藏会让人以为「这段时间没有单据」。
   */
  settlementCandidates: (p = {}) => api(`/api/psi/purchase-settlements/candidates${qs(p)}`),

  getSettlement: (id) => api(`/api/psi/purchase-settlements/${id}`),

  /** 往草稿结算单里加单据。返回带 `skipped[]`（每条带具体原因）⇒ 界面必须原样显示。 */
  addSettlementItems: (id, refs) => api(
    `/api/psi/purchase-settlements/${id}/items`, { method: 'POST', body: { refs } }),

  deleteSettlementItem: (id, iid) => api(
    `/api/psi/purchase-settlements/${id}/items/${iid}`, { method: 'DELETE' }),

  /** 其它调整（可正可负：运费补差 / 返利抵扣 / 抹零）。 */
  setSettlementAdjust: (id, amount, note = '') => api(
    `/api/psi/purchase-settlements/${id}/adjust`, { method: 'POST', body: { amount, note } }),

  confirmSettlement: (id) => api(`/api/psi/purchase-settlements/${id}/confirm`, { method: 'POST' }),

  /** 作废 —— 占用随之释放，单据可重新进别的结算单。 */
  voidSettlement: (id, note = '') => api(
    `/api/psi/purchase-settlements/${id}/void`, { method: 'POST', body: { note } }),

  /* ---- 销售 ---- */
  /**
   * @param {object} p `{status, customer_id, date_from, date_to, operator_id, driver_id, order_type}`
   *   `order_type` = 出货方式：`self_pickup` 自提 / `transfer` 调拨 / `vehicle_sale` 车销（空 = 全部）
   */
  listSales: (p = {}) => api(`/api/psi/sale-orders${qs(p)}`),

  /**
   * 建销售单。**信用额度校验交后端**（在 `routers/sales.py::create_sale` 体内），
   * 前端不重复实现；后端返回 `error` 时 `api()` 会抛错，页面照显其 detail。
   */
  createSale: (body) => api('/api/psi/sale-orders', { method: 'POST', body }),

  /**
   * v858（T15²）：客户信用额度快照 —— `{limit, used, available, credit_days, shared, parent?}`。
   *
   * 开单页选完客户就调，让老板在**保存前**看到「还能赊多少」。
   * 🔴 只读、不拦截；金额口径与后端超限判定同源（`erp_db.credit_snapshot`），
   *    前端**不要**自己算已用 —— 那会与判定的应收口径分岔（作废/红冲算不算）。
   * 🔴 `available === null` 表示「不限制」（额度 0），不是「可用 0」。
   */
  customerCredit: (id) => api(`/api/psi/customers/${id}/credit-status`),

  getSale: (id) => api(`/api/psi/sale-orders/${id}`),

  /**
   * v994：销售详情「货款」页签（收款视角，**只读派生**）。
   * @returns `{order, has_receivable, receivable_amount, received_amount,
   *            unreceived_amount, prepaid_amount, receipts, hint}`
   *   🔴 生产历史单 `has_receivable=false`、三个金额为 `null`、`receipts=[]`
   *      ⇒ 界面显示 `—` + `hint`，**不许显示 ¥0.00**（会被读成"不用收钱"）。
   *      新单签收生成应收后自动有数据。
   */
  getSalePayments: (id) => api(`/api/psi/sale-orders/${id}/payments`),

  /**
   * v994：销售详情「上一条 / 下一条」+ 位置读数。
   * @returns `{id, prev_id, next_id, prev_no, next_no, has_prev, has_next, pos, total}`
   *   🔴 口径固定全库 `id DESC`，不跟随列表筛选；`pos`/`total` 是全库语义。
   */
  getSaleNeighbors: (id) => api(`/api/psi/sale-orders/${id}/neighbors`),

  /** 发货 —— 后端按 **FEFO**（最早到期先出）扣减，缺货则报错。 */
  deliverSale: (id) => api(`/api/psi/sale-orders/${id}/deliver`, { method: 'POST' }),

  /** 签收 —— 后端生成应收（AR）并按账期算到期日。 */
  signSale: (id) => api(`/api/psi/sale-orders/${id}/sign`, { method: 'POST' }),

  /* ---- 销售退货（v441，自提退单 / 车销退单建单页）-----------------------
     🔴 走 `/api/psi/...` 而**不是**既有的 `POST /api/return-orders`：那条归 `sales`
        模块（业务员 / 会计 / 导购都持有）⇒ 用它等于把「进销存只给老板」的能力闸门
        当场作废；且它**不做任何上限校验**（想退多少退多少）。`/api/psi` 前缀由后端
        `_PATH_MODULE_MAP` 裁决为 `inventory`（默认只有 boss/admin 持有）。
     🔴 **销售数量只有一个量纲**：`sale_order_items` 的 DDL 里**没有**换算比列
        （不像 `purchase_order_items` 有 v409 加的 `base_qty` / `base_ratio` 快照）
        —— 所以这里**没有** `base_*` 系列字段，`quantity` 就是原销售单行「单位」那一列
        的口径。前端**不许**再乘 / 除一次（那是第二份换算实现，必然与建单路径分岔）。
     ------------------------------------------------------------------- */

  /**
   * 销售退货**可退预览**：这张销售单每行还能退多少。
   * @returns `{order, can_return, reason, items, total_amount, note}`
   *   · `items[].{product_id, product_name, unit, quantity, delivered_qty,
   *               returned_qty, returnable_qty, unit_price, amount}`
   *   · `order.{id, order_no, customer_id, customer_name, warehouse_id, warehouse_name,
   *            order_type, status, order_date, delivery_date, total_amount}`
   *   🔴 「已发货」的判据是**状态**（`delivered` / `signed`），**不是** `delivery_status`
   *      列 —— 该列在本仓**没有任何代码路径写过**（实测租户库恒为空），拿它判会恒判
   *      「没发货」⇒ 可退量恒 0，界面看着像「退完了」，其实还能退（静默假否定）。
   *   🔴 `can_return=false` 时 `reason` **一定**有人话原因（「这张单还没发货，没有货可退。」
   *      /「这张单的货已经全部退完了。」/「这张单没有明细行，没有可退的货。」/
   *      已退量读取失败），界面照显 —— 不许让用户对着一个点不动的按钮猜为什么。
   *   ⚠️ `total_amount` 是**可退金额**；**没有**「可退总数量」这种字段 —— 不同行的单位
   *      不同（袋 / 瓶 / 盒），跨商品求数量和一个没有意义的伪指标。
   *   ⚠️ `note` 是给用户看的口径说明（含「源销售单状态不回写」）—— 原样显示，
   *      页面不要自己另写一套口径文案。
   */
  returnSalePreview: (id) => api(`/api/psi/sale-orders/${id}/return-preview`),

  /**
   * 落一张**销售退货单**（回增库存 + 冲减客户应收）。
   * @param {number} id 原销售单 id
   * @param {object} body
   *        `{reason?: string, idempotency_key?: string,
   *          items: [{product_id, product_name, quantity, unit_price}]}`
   *   🔴 `quantity` / `unit_price` 的口径**就是** `returnSalePreview()` 给的那一对
   *      （原销售单行口径），**不要再乘 / 除**。
   *   🔴 可退上限（`quantity ≤ 可退余量`）**唯一强制在后端** —— 前端也拦一次只是为了
   *      少一次往返，不代表可以省掉：前端拦不住直接打接口的人，而退货是**不可逆**的
   *      库存动作，多退的货在账上凭空消失。后端 400 的中文原因**原样显示**即可。
   *   🔴 `idempotency_key`：同一次提交的重复点击 / 网络重试必须传**同一个 key**
   *      （页面用 `newIdemKey()` 在进入退货模式时生成一次、提交时复用）—— 后端据此
   *      查重，命中即返回原退货单，**不会**二次冲减应收；不传则可能落下两张退货单。
   *   ⚠️ 后端**不回写源销售单状态**（`sale_orders.status` 参与
   *      draft→confirmed→delivered→signed 状态机，塞个 `returned` 进去会让源单从状态机
   *      掉出来）⇒ 退完后列表上那张单还是「已发货」。**别在前端自己改状态假装回写了**，
   *      「有没有退过货」一律以预览的「已退 / 可退」两列为准。
   */
  returnSale: (id, body) =>
    api(`/api/psi/sale-orders/${id}/return`, { method: 'POST', body }),

  /* ---- v449：**不挂原单**的退货（建单页拆成独立页面时新增）-------------------
     🔴 上面那两条（`returnPurchase` / `returnSale`）与下面这两条是**两条并存的路**，
        语义不同，别互相替代：
          · 上面 = 「对**某一张**已入库 / 已发货的单退货」：明细商品不可选、
                   数量有「可退上限」（后端按 `已入库−已退` / `已发货−已退` 现算）。
          · 下面 = 「退货登记」：**不挂原单**，自己选伙伴 + 退货仓库 + 自己填明细，
                   **没有可退上限**。老板 2026-10-11 口径：「退货单不需要选原采购单 /
                   销售单，退货仓库要可以指定」。
        ⇒ 该走哪条由**入口**决定（建单页走下面；详情页「转单为退货」走上面），
          不是由用户在页面上选 —— 那是两个不同的业务动作。
     🔴 唯一实现在后端（`db.queries.sales.return_order_create` /
        `db.purchase_return_create`），本条只负责发请求。
     ------------------------------------------------------------------- */

  /**
   * 落一张**不挂原销售单**的退货单（回增库存 + 冲减客户应收）。
   * @param {object} body
   *   `{customer_id, warehouse_id, items:[{product_id, product_name, quantity, unit_price}],
   *     reason?, order_type?, driver_id?, order_date?, note?, idempotency_key?}`
   *   🔴 `customer_id` 与 `warehouse_id` **都必填**（后端 400「请先选择退货客户」/
   *      「请选择退货仓库」）—— 拆分前的退货仓库是从原单读的只读值，现在是必选项。
   *   ⚠️ 后端**没有** `department` 入参（`return_orders` 表没有这一列）⇒ 传了也白传。
   *   ⚠️ 不会回写任何销售单状态（没有原单可回写；`sale_orders.status` 里那个
   *      `returned` 全系统无人写、也不是本端点的事）。
   */
  createSaleReturn: (body) =>
    api('/api/psi/sale-return-orders', { method: 'POST', body }),

  /**
   * 落一张**不挂原采购单**的退货单（扣减库存 + 冲减供应商应付）。
   * @param {object} body
   *   `{supplier_id, warehouse_id, department_id?, draft?, order_date?, note?, reason?,
   *     items:[{product_id, product_name, quantity, unit_price, unit?}]}`
   *   🔴 与上面那条镜像：`supplier_id` / `warehouse_id` 都必填。
   *   ⚠️ 因为是独立退货单，**不会**把任何采购单标成「已退货」
   *      （那条回写只在 `purchase_order_id` 非 0 时执行）。
   *
   *   ── v451（L3）新增三个字段 ──────────────────────────────────────────────
   *   · `department_id` —— 舟谱退货单头的 `*部门`；`0` = 不指定（后端只在 >0 时落库）。
   *   · `draft` —— **true = 只落草稿**（`status='draft'`，**不扣库存、不冲应付、不改源单**）；
   *     false/缺省 = 建单即过账（v449 行为）。草稿之后走 `approvePurchaseReturn(id)` 过账。
   *   · `items[].unit` —— 所选**档位单位名**（小/中/大之一，取自 `refs().products[].unit_options`）。
   *     给了它 ⇒ `quantity`/`unit_price` 按该档理解，后端用 `db/queries/units` 折小单位后落库；
   *     不给 ⇒ 按小单位（老调用方口径，逐字不变）。
   *     🔴 前端**绝不自己换算**：混类型列 `medium_ratio` 空串在 SQL/JS 两端结论相反（生产实测坑），
   *        判定只有一份，在后端 `db/queries/units`.
   */
  createPurchaseReturn: (body) =>
    api('/api/psi/purchase-return-orders', { method: 'POST', body }),

  /**
   * **审核 / 过账**一张草稿采购退货单（v451）：扣库存 + 冲应付 + 回写源单状态。
   * 🔴 幂等：重复点不会把库存扣两次 —— 后端用条件 UPDATE 乐观锁，第二次数 400
   *    「这张单已被审核，请刷新后再看」。
   */
  approvePurchaseReturn: (id) =>
    api(`/api/psi/purchase-return-orders/${id}/approve`, { method: 'POST' }),

  /**
   * 采购退货单列表（v451；v500 起它是「采购退货单」入口的**数据源**）。
   * @param {object} p `{status, date_from, date_to, keyword, limit, offset}`
   *   `status` 空串 = 全部，`'draft'` = 只看待审核草稿，其它值 = 已过账（后端黑名单语义）。
   *   v500 新增 `date_from` / `date_to` / `keyword`（后端区间筛 + 关键字：供应商 / 原因 / 单号）。
   * @returns `{success, rows, count, total, counts}`
   *   🔴 `total` = 筛选后真实总数（分页用）；`counts` = 状态页签计数
   *      （**忽略 status、保留其余筛选** ⇒ 切页签各档数字不动）。
   * 🔴 这是**独立退货单与草稿**唯一的列表出口 —— 挂原单的退货靠采购单列表间接可见，
   *    独立退货单不快照任何采购单状态，此前任何列表里都找不到。
   */
  listPurchaseReturns: (p = {}) => api(`/api/psi/purchase-return-orders${qs(p)}`),

  /* ---- v500：销售退货（真表 `return_orders`，自提退单 / 车销退单的数据源）--------
     🔴 为什么必须新开这一组而不是继续筛 `sale_orders.status='returned'`：
        那个 `returned` **全系统无人写**（后端注释实证 + 生产实测：22505 行销售单里
        0 行 returned）⇒ 「自提退单 / 车销退单」两个入口建完退货单就**看不见**，恒空零报错。
     🔴 与 `listSales` 的关系：订单入口继续走 `/api/psi/sale-orders`；**只有退单入口**
        改走本组。两条路各查自己的表，不要混。
     -------------------------------------------------------------------------- */
  /**
   * 销售退货单列表。
   * @param {object} p `{status, order_type, customer_id, date_from, date_to, keyword, limit, offset}`
   *   🔴 `order_type` 是**区分自提退单 / 车销退单的唯一键**（`'self_pickup'` / `'vehicle_sale'`）。
   *      不传 ⇒ 两种一起看（通用视图）；两个入口**必须传**，否则两个页面看到同一份数据。
   *   `status`：空 = 全部，`'draft'` = 草稿，其它 = 已确认。
   * @returns `{success, rows, count, total, counts}`；每行带 `order_no` / `customer_name` /
   *   `warehouse_name` / `src_order_no`（原销售单号，独立退货单为空串）/ `order_type`。
   */
  listSaleReturns: (p = {}) => api(`/api/psi/sale-return-orders${qs(p)}`),

  /**
   * v995：单张销售退货单详情（只读）—— `{order, items, neighbors}`。
   * 明细带混合单位派生（conv_text / base_qty / base_unit_price），空值诚实为 null/空串。
   */
  getSaleReturn: (id) => api(`/api/psi/sale-return-orders/${id}`),

  /**
   * **审核 / 过账**一张草稿销售退货单（v500）：回增库存 + 冲减应收，置「已确认」。
   * 🔴 幂等（与采购侧 `approvePurchaseReturn` 同款）：重复点不会把库存加两次 ——
   *    后端用条件 UPDATE 乐观锁，第二次返回 400「这张单已被审核，请刷新后再看」。
   */
  approveSaleReturn: (id) => api(`/api/psi/sale-return-orders/${id}/approve`, { method: 'POST' }),

  /* ---- v450：采购退单附件（建单页「保存后随单上传」的落点）-------------------
     🔴 与采购单附件（上方 v408 P1-8）**同源但独立命名空间**：退单走
        `/api/psi/purchase-return-orders/{id}/attachments`，后端 `ref_type='purchase_return'`。
        不能复用采购单那几个端点 —— 附件按 `(ref_type, ref_id)` 定位归属，
        共用会让「采购单 #5」与「退货单 #5」的附件互串（零报错的越界）。
     ⚠️ 上传同为 JSON + base64；20MB 上限，前端先按 `max_mb` 预检。
     ------------------------------------------------------------------- */
  /** 退单附件列表。返回 `{items, count, max_mb}`；`items[]` 带 `operator_name`（上传人姓名）。 */
  getReturnAttachments: (id) => api(`/api/psi/purchase-return-orders/${id}/attachments`),

  /** 上传一个附件到退货单（同名会被后端拒绝 —— 磁盘名按名字拼，同名会覆盖旧文件）。 */
  uploadReturnAttachment: (id, filename, dataB64) => api(
    `/api/psi/purchase-return-orders/${id}/attachments`,
    { method: 'POST', body: { filename, data_b64: dataB64 }, timeout: 120000 }),

  /** 删除退货单的一个附件（后端判断是否还有别的行引用同一文件，再决定删不删盘上文件）。 */
  deleteReturnAttachment: (id, aid) => api(
    `/api/psi/purchase-return-orders/${id}/attachments/${aid}`, { method: 'DELETE' }),

  /** 下载退货单附件 —— 走 `apiBlob`（**带 Bearer**），不能 `<a href>`。@returns {Promise<Blob>} */
  downloadReturnAttachment: (id, aid) => apiBlob(
    `/api/psi/purchase-return-orders/${id}/attachments/${aid}/download`),

  /* ---- v449：调拨（真双仓，`transfer_orders` 表）---------------------------- */
  /**
   * 调拨单列表（**只读投影**）。
   * @param {object} p `{status, date_from, date_to, keyword, order_by, order_dir, limit, offset}`；
   *   `status` 空串 = 全部；`date_from`/`date_to` = 创建日期 YYYY-MM-DD（后端区间筛）；
   *   `keyword` = 商品名模糊；`order_by`/`order_dir` = 服务端排序（白名单见后端 `_TRANSFER_ORDER_SQL`）
   * @returns `{success, rows, count, total}`；`total` = 过滤后真实总数；每行带 `from_wh_name` / `to_wh_name`
   * 🔴 `limit` / `offset` 后端**显式声明**过（v443 的教训：未声明的 query 参数会被
   *    FastAPI **静默忽略**，`?limit=` 被丢掉、恒回默认值）。
   * ⚠️ 这张表与 `sale_orders` 里那些 `order_type='transfer'` 的**舟谱导入单**
   *    **不是同一批数据**（后者是 `sale_orders` 的行）。同屏对比时别把它们当一回事。
   */
  listTransfers: (p = {}) => api(`/api/psi/transfer-orders${qs(p)}`),

  /**
   * v1009（阶段 0-3）按**单号**搜单据 —— 顶栏搜索框用，命中后直接跳详情页。
   *
   * 🔴 为什么需要这个端点：采购/销售/调拨三个列表接口里**只有采购**有 `keyword` 参数，
   *    销售与调拨都没有（生产核验）。想「输单号直达」只能要么翻列表、要么新增一个只按
   *    单号查的端点。后者更窄也更安全：它不碰任何列表语义，也不会让人误以为在搜客户名。
   *
   * @param {string} q 单号片段，至少 2 个字符（后端 <2 直接 400）
   * @param {number} [limit=8] 上限 20
   * @returns `{success, q, rows, total, truncated}`
   *   `rows[]`：`{id, order_no, order_date, status, amount, partner_name, doc_kind}`
   *   · `doc_kind` ∈ `purchase` 采购 / `sale` 销售 / `sale_return` 销售退货
   *     （🔴 真身是 `sale_orders` 的**负数行**）/ `sale_transfer` 舟谱导入调拨
   *     （也在 `sale_orders`）/ `transfer` 自建调拨单
   *   · `amount` 对 `transfer` 为 **null**（调拨单没有金额概念，只有搬运费）⇒ 显示 `—`
   */
  docSearch: (q, limit = 8) => api(`/api/psi/doc-search${qs({ q, limit })}`),

  /**
   * v996（P2）单张调拨单详情 —— 只读派生（不建表不写库）。
   * @returns `{order, items, totals, neighbors}`
   *   · `order` 含 `from_wh_name` / `to_wh_name` / `operator_name` / `auditor_name` /
   *     `approval_chain`（JSON 文本原样透传）等
   *   · `items[]` 含 `unit_label` / `conv_text`（换算文案）/ `barcode` /
   *     `base_qty`（**换算是 null 表示没有换算可报**）
   *   · 🔴 `unit_price` / `amount` 在调拨侧**从不写入**（实测全 0）⇒ 服务端返回 **null**，
   *     页面必须显示 `—`，**不能** `fmtMoney(null)` 变成 `¥0.00`。
   *   · `totals = {lines, quantity, base_qty|null, amount|null}`
   *   · `neighbors = {prev_id, next_id, has_prev, has_next, position, total}`
   */
  getTransfer: (tid) => api(`/api/psi/transfer-orders/${tid}`),

  /**
   * v993（P1-D1）单据中心：跨采购/采购退货/销售/销售退货/调拨的**只读**混合流水。
   * @param {object} p `{doc_type?, status?, date_from?, date_to?, customer_id?,
   *                     supplier_id?, keyword?, limit?, offset?}`
   *   `doc_type` = purchase / purchase_return / sale / sale_return / transfer。
   * @returns `{success, rows, count, total, summary:{net_amount, count}}`
   *   🔴 `summary.net_amount` = **全部筛选结果**的净额（退货已按负数抵减），
   *      前端 tfoot 必须读它，**绝不对当前页 rows 求和**（v992 铁律）。
   *   🔴 调拨行 `amount=null`（该表无金额列），显示 `—`，SUM 自动跳过。
   */
  listDocuments: (p = {}) => api(`/api/psi/documents${qs(p)}`),

  /**
   * 综合订单（v999）：按「客户 + 订单日期」聚合销售与退货，只读派生。
   * 🔴 `summary.net_amount` = 全部筛选结果的净额（销售 − 退货），
   *    表底合计必须读它，**不对本页 rows 求和**（v992 铁律）。
   * 🔴 聚合键用订单日期，不是配送日期（生产 delivery_date 全空）。
   */
  listCompositeOrders: (p = {}) => api(`/api/psi/composite-orders${qs(p)}`),

  /**
   * 建调拨单（**双仓**）。建出来是 `status='draft'`，**库存一动没动**。
   * @param {object} body
   *   `{from_warehouse_id, to_warehouse_id, note?, items:[{product_id, product_name, quantity}]}`
   *   · 两仓都必填，且**不能相同**（后端 400）；至少一行明细，数量 > 0。
   * @returns `{success, order_no, id}` —— `order_no` 形如 `TF…`
   * 🔴 **没有幂等键**：重复提交就会落下两张草稿。防重只能靠调用方（页面在
   *    首次成功后立刻停用保存按钮）。这是本接口与其它建单接口的一个真实差别。
   */
  createTransfer: (body) => api('/api/psi/transfer-orders', { method: 'POST', body }),

  /**
   * 调拨**过账** —— 这一步才真的移库（调出仓减、调入仓加，**同一笔事务**）。
   * @returns `{success: true}`
   * 🔴 只有 `draft` 能过账；重复过账返回 400（不是静默成功 —— 静默成功会让
   *    操作员以为库存动过了）。
   * 🔴 失败是 **400 + 人话**（如「调出仓库存不足」），且**整体回滚**
   *    （v449 修掉的既有缺陷：原先过账失败会 `return` 一个 error，而 `get_db_tx`
   *    正常退出即 commit ⇒ 调出仓扣了、调入仓没加，**货凭空消失**而接口只回了失败）。
   *    页面照显 `e.message` 即可，**不要**在前端自己判库存 —— 负库存守卫的唯一实现
   *    在 `db.queries.inventory.inventory_adjust`。
   */
  completeTransfer: (tid) =>
    api(`/api/psi/transfer-orders/${tid}/complete`, { method: 'POST' }),
}

export default psiApi
