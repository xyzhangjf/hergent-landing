/* ============================================================
   router.js — 蓝图副驾路由（hash 模式，无需服务端配置）
   全部页面懒加载（code-splitting）：首屏只加载登录/外壳必需代码，
   其余页面（含 1401 行的 Forecast、1239 行的 ConnectCenter）按需加载，
   显著降低首屏 JS 体积（P0 评审清单）。
   ============================================================ */
import { createRouter, createWebHashHistory } from 'vue-router'
/* v275（2026-09-25）：路由级角色守卫要用到 store 与角色判据。
   🔴 这里**静态** import store 是安全的（已核实）：store/index.js 不反向依赖 router
      （`api/client.js` 零 import 语句），且 main.js 是 `app.use(pinia).use(router)`，
      而 store/index.js 用的是 `useAppStore(pinia)`（显式传实例）⇒ 不依赖"当前 active pinia"，
      在 app 挂载前被求值也没问题。 */
import { store } from '../store'
// P0-4：登录态判据（原本读 localStorage 里的 token，现已移入 httpOnly cookie，JS 不可见）
import { auth } from '../api/client'
/* v291（2026-09-27）：「哪些角色能进哪些页」已收敛到 `constants/pages.js` 的**页面注册表**。
   本文件不再自己写判据 —— 侧栏 / 命令面板 / 守卫 / 页内跳转读的是同一份表。
   （旧写法是各页 `meta.roles` 自己带名单，只有 1 个页面填了。见文件末尾守卫处注释。） */
import { ruleFor, pageRoleAllowed, PLACEHOLDER_PAGES, REPORT_PAGES } from '../constants/pages'
/* 🔴 v855（W0/T16）：下线入口深链拦截的判据来自 §4 口径单一事实源
   （`empty_reports_offline`），本文件不另写一份名单，避免「改了配置、守卫没跟上」。 */
import { isOfflineReport, offlineReportName } from '../constants/bizCaliber'
/* v449：旧建单入口 → 新独立页面的路径解析。**纯数据模块、零副作用**（只导出常量与
   两个纯函数），静态 import 不影响首屏体积，也不会引入循环依赖。 */
import { legacySalePath, legacyPurchasePath, DOC_PATHS } from '../pages/inventory/new/docTypes.js'

const Login = () => import('../pages/Login.vue')
const Shell = () => import('../components/Shell.vue')
const Workbench = () => import('../pages/Workbench.vue')
const Forecast = () => import('../pages/Forecast.vue')
const Rebate = () => import('../pages/Rebate.vue')
const Dashboard = () => import('../pages/Dashboard.vue')
const ConnectCenter = () => import('../pages/ConnectCenter.vue')
const LossWorkflow = () => import('../pages/LossWorkflow.vue')
const LossAccounting = () => import('../pages/LossAccounting.vue')
const PayrollWorkflow = () => import('../pages/PayrollWorkflow.vue')
const PayrollModule = () => import('../pages/PayrollModule.vue')
const DataFill = () => import('../pages/DataFill.vue')
// v269 (2026-09-25)：舟谱单据导入（销售结算表 / 调拨订单表 → 提货单）
const ZhoupuImport = () => import('../pages/ZhoupuImport.vue')
const EmployeeArchive = () => import('../pages/EmployeeArchive.vue')
const CustomerArchive = () => import('../pages/CustomerArchive.vue')
const ArchiveShell = () => import('../pages/ArchiveShell.vue')
const Archive = () => import('../pages/Archive.vue')
const Settings = () => import('../pages/Settings.vue')
// v395（2026-10-08）：打印 —— 入口先立（老板点名「很重要」），本页为占位骨架。
const Print = () => import('../pages/Print.vue')
/* v465（2026-10-11）：四新区占位骨架 —— 99 页共用这一个组件，由下方 `PLACEHOLDER_PAGES`
   **数据驱动**批量挂载（可见性已逐页登记在 `pages.js::PAGE_RULES`，见那里 v465 段）。 */
const Placeholder = () => import('../pages/Placeholder.vue')
/* v507（2026-10-14 数据报表 P1-3 续）：均单分析 / 账龄汇总表 / 库存周转 三张落真身。
   - 均单分析：`POST /api/bi/pivot`（BI 引擎现成指标，零后端改动）
   - 账龄汇总表：`GET /api/reports/ar-aging`（= db.get_ar_aging，与坏账计提同源）
     复用既有占位 path `reports/ageing`，**必须先从 PLACEHOLDER_PAGES 移除**，否则被占位页遮蔽。
   - 库存周转：`GET /api/reports/inventory-turnover`（v507 新增端点） */
const ReportsAvgOrder = () => import('../pages/reports/AvgOrder.vue')
const ReportsArAging = () => import('../pages/reports/ArAging.vue')
const ReportsInventoryTurnover = () => import('../pages/reports/InventoryTurnover.vue')
/* v506（2026-10-14 数据报表 P1-3）：**毛利分析落真身** —— 独立真组件，不再进 PLACEHOLDER_PAGES。
   数据读 `GET /api/reports/profit-breakdown`（= db.get_profit_report），与首页三张毛利图同源；
   三处登记（本路由 + pages.js::PAGE_RULES + Shell.vue 侧栏）缺一不可。 */
const ReportsGrossProfit = () => import('../pages/reports/GrossProfit.vue')
/* v536（2026-10-17 数据报表 P2-1）：**促销ROI分析落真身** —— 独立真组件，不进 PLACEHOLDER_PAGES。
   数据读 `GET /api/promotion-impact`（后端并行开发中，契约已冻结）；老板业务现实是买赠为主，
   生产促销活动 0 条 ⇒ 活动区为诚实空态。三处登记（本路由 + pages.js::PAGE_RULES + Shell.vue 侧栏）
   缺一不可；路由条目必须排在下方 `PLACEHOLDER_PAGES.map` 之前（静态段先者胜）。 */
const ReportsPromoRoi = () => import('../pages/reports/PromoRoi.vue')
/* v634（2026-10-22 P2-1 经营报表分析）：6 张报表页落真身。独立真组件，不在 PLACEHOLDER_PAGES。
   数据分别读 /api/reports/sales、/api/reports/purchase-summary、/api/reports/transfer-summary、
   /api/reports/ar-summary、/api/reports/customer-profitability、/api/reports/sales-leaderboard。
   三处登记（本路由 + pages.js::PAGE_RULES + Shell.vue 侧栏 NAV）缺一不可；均排在 PLACEHOLDER_PAGES.map 之前。 */
const ReportsSalesOrder = () => import('../pages/reports/SalesOrderSummary.vue')
/* v1003：销售汇总表（多维矩阵，对齐舟谱「销售订单汇总表」的分析口径）。
   与上面那张 SalesOrderSummary **是两页两义**：那张是经营概览（KPI+趋势+回款结构），
   这张是 8 维度 × 单数/数量/退货/净额 的分析表。三处登记（路由 + pages.js::PAGE_RULES + Shell.vue）
   缺一不可，且必须排在 PLACEHOLDER_PAGES.map 之前。 */
const ReportsSalesDim = () => import('../pages/reports/SalesDimSummary.vue')
const ReportsPurchase = () => import('../pages/reports/PurchaseSummary.vue')
const ReportsTransfer = () => import('../pages/reports/TransferSummary.vue')
/* v640b：三张明细报表页（与汇总同源，drill 下钻目标）。三处登记缺一不可。 */
const ReportsSalesDetail = () => import('../pages/reports/SalesDetail.vue')
const ReportsPurchaseDetail = () => import('../pages/reports/PurchaseDetail.vue')
const ReportsTransferDetail = () => import('../pages/reports/TransferDetail.vue')
const ReportsArSummary = () => import('../pages/reports/ArSummary.vue')
const ReportsCustomerProfit = () => import('../pages/reports/CustomerProfit.vue')
const ReportsStaffProfit = () => import('../pages/reports/StaffProfit.vue')
/* v635（2026-10-22 P2-1 批次2）：5 张分析类报表页落真身。复用现有 BI 引擎（/api/bi/pivot、/api/bi/top），
   不新造后端端点；三处登记（本路由 + pages.js::PAGE_RULES + Shell.vue 侧栏）缺一不可。 */
const ReportsSummary = () => import('../pages/reports/SummaryReport.vue')
const ReportsGoodsSales = () => import('../pages/reports/GoodsSales.vue')
const ReportsCustomerRank = () => import('../pages/reports/CustomerRank.vue')
const ReportsCustomerProfitAnalysis = () => import('../pages/reports/CustomerProfitAnalysis.vue')
const ReportsCompanyProfit = () => import('../pages/reports/CompanyProfit.vue')
/* v636（2026-10-22 P2-1 批次4+3）：剩余 18 张报表页落真身。批次4 各自新增只读端点；
   批次3（预订货/物料/库存上报/个性化）为诚实空态组件，无后端端点。三处登记缺一不可。 */
const ReportsOtherInout = () => import('../pages/reports/OtherInout.vue')
const ReportsOtherReceivable = () => import('../pages/reports/OtherReceivable.vue')
const ReportsFeeSummary = () => import('../pages/reports/FeeSummary.vue')
const ReportsIncomeSummary = () => import('../pages/reports/IncomeSummary.vue')
const ReportsAccountFlow = () => import('../pages/reports/AccountFlow.vue')
const ReportsOnlineReceipt = () => import('../pages/reports/OnlineReceipt.vue')
const ReportsReceiptDetail = () => import('../pages/reports/ReceiptDetail.vue')
const ReportsPaymentDetail = () => import('../pages/reports/PaymentDetail.vue')
const ReportsPresaleGoods = () => import('../pages/reports/PresaleGoods.vue')
const ReportsPresaleOrders = () => import('../pages/reports/PresaleOrders.vue')
const ReportsFeeUsage = () => import('../pages/reports/FeeUsage.vue')
const ReportsMaterialData = () => import('../pages/reports/MaterialData.vue')
const ReportsMaterialUsage = () => import('../pages/reports/MaterialUsage.vue')
const ReportsAttendance = () => import('../pages/reports/Attendance.vue')
const ReportsVisitLog = () => import('../pages/reports/VisitLog.vue')
const ReportsVisitAchv = () => import('../pages/reports/VisitAchv.vue')
/* 🔴 v855（W0/T16，§4.5）：「库存上报分析」「个性化报表」已下线 —— 不再懒加载这两个组件。
   两个 .vue 文件保留在仓库里（历史留痕），但**没有任何路由或入口引用**；
   手敲深链由文件末尾的守卫按 `bizCaliber` 的名单拦回工作台。 */

/* v637（P2 数电票 / 开放API）：销项/进项发票台账 + 开票配置 + 开放API 控制台 */
const InvoiceSales = () => import('../pages/reports/InvoiceSales.vue')
const InvoicePurchase = () => import('../pages/reports/InvoicePurchase.vue')
const InvoiceConfig = () => import('../pages/reports/InvoiceConfig.vue')
const OpenApiConsole = () => import('../pages/reports/OpenApiConsole.vue')

/* v720（2026-10-28 阶段1/M5）：**数据健康自检落真身**。新建 path、不在 PLACEHOLDER_PAGES。
   数据读 GET /api/reports/data-health（`routers/data_health.py`，6 张只读卡）。
   三处登记（本路由 + pages.js::PAGE_RULES + Shell.vue 的 NAV）缺一不可。 */
const ReportsDataHealth = () => import('../pages/reports/DataHealth.vue')
/* v723（2026-10-28 阶段4/M3）：**配置驱动的通用报表页** —— 29 条 `/reports/*` 共用这一个组件。
   列定义/筛选项/合计列/口径说明全部来自后端 `report_definitions`，页面里不写任何一张
   报表的字段名。路由由下方 `REPORT_PAGES.map(...)` 批量生成，`meta.reportName` 是取数键。
   🔴 加一张新报表 = 在 `report_definitions` 插一行 + 在 `REPORT_PAGES` 插一行，
      **不改 Python、不改 Vue**。 */
const ReportsGeneric = () => import('../pages/reports/GenericReport.vue')
/* v725：报表设计器。不是一张报表，是改报表口径的工具 —— 不进 REPORT_PAGES
   （那里每条都会变成一页读数的报表），单独挂一条路由。 */
const ReportBuilder = () => import('../pages/reports/ReportBuilder.vue')
/* v537（2026-10-17 P2-1 二期）：**买赠活动管理落真身**。独立真组件，不在 PLACEHOLDER_PAGES。
   数据读 GET/POST/PUT/DELETE /api/promotions（后端 crm.py：读归 `sales` 模块门、写挂 `_admin`）。
   三处登记（本路由 + pages.js::PAGE_RULES + Shell.vue 侧栏）缺一不可。 */
const MktPromotions = () => import('../pages/mkt/Promotions.vue')
/* v638（P2 市场区收口）：订货模板 / 拜访计划 落真身 + 16 张诚实空态（含 supplier-rebate-calc，
   v499 撤入口留门禁）。3 个组件；真实列表页复用了 reports 区的只读端点（/api/reports/mkt-*），
   诚实空态页用通用 MktPlaceholder（读 route.meta.title 显示模块名，绝不编造）。 */
const MktOrderTemplate = () => import('../pages/reports/OrderTemplate.vue')
const MktVisitPlan = () => import('../pages/reports/VisitPlan.vue')
const MktPlaceholder = () => import('../pages/reports/MktPlaceholder.vue')
/* v465c（2026-10-11 仓配管理 P0）：库存查询三页**落真身** —— 从 `PLACEHOLDER_PAGES`
   移出、改为独立组件（对齐「落真身四步」，见 docs/仓配模块开发规范.md）。 */
const WhExpiryReport = () => import('../pages/wh/ExpiryReport.vue')
const WhVehicleStock = () => import('../pages/wh/VehicleStock.vue')
const WhStockAlert = () => import('../pages/wh/StockAlert.vue')
/* v465e（2026-10-11 仓配管理 P1）：**仓库作业 6 页落真身**（入库单 / 出库单 / 盘点单 /
   出入库策略 / 其它入库单 / 其它出库单）。同「落真身四步」，见 docs/仓配模块开发规范.md。
   🔴 两张「其它出入库」共用 `EntryList.vue` 内核（in/out 两个方向），差异由 `direction` prop
      注入；本文件按路由登记两个薄壳组件 —— 因为 router 需要**真实组件**、`pages.js` 按路径登记。 */
const WhInboundList = () => import('../pages/wh/InboundList.vue')
const WhOutboundList = () => import('../pages/wh/OutboundList.vue')
const WhStocktake = () => import('../pages/wh/Stocktake.vue')
const WhStrategy = () => import('../pages/wh/Strategy.vue')
const WhOtherIn = () => import('../pages/wh/OtherIn.vue')
const WhOtherOut = () => import('../pages/wh/OtherOut.vue')
/* v465h（2026-10-11 仓配管理 P2）：库存作业 6 页落真身。
   只有 **4 个组件** —— 静态盘点整仓/部分共用 `StaticFreeze`（`scope` prop 区分），
   组合单/拆分单共用 `KitOrder`（`type` prop 区分）。理由见各文件头注释：
   同构两页拆成两个文件必然漂移。 */
const WhStocktakeDiff = () => import('../pages/wh/StocktakeDiff.vue')
const WhStaticFreeze = () => import('../pages/wh/StaticFreeze.vue')
const WhKitOrder = () => import('../pages/wh/KitOrder.vue')
const WhWastage = () => import('../pages/wh/Wastage.vue')
/* v465k（2026-10-12 仓配管理 P3）：配送作业 3 页落真身（**各一个组件**，无同构复用）。 */
const WhDeliveryOrder = () => import('../pages/wh/DeliveryOrder.vue')
const WhDriverBoard = () => import('../pages/wh/DriverBoard.vue')
const WhRouteSetup = () => import('../pages/wh/RouteSetup.vue')
/* ④ 仓配闭环（2026-10-29）：W1 拣货波次 + W3 库位管理 落真身。 */
const WhPickWave = () => import('../pages/wh/PickWave.vue')
const WhLocation = () => import('../pages/wh/Location.vue')
const CronJobs = () => import('../pages/CronJobs.vue')
/* v633（2026-10-22 P1-4）：**告警规则** —— 系统级监控规则的管理页（新建/改/删/启停 + 告警历史）。
   与「定时任务」同属「系统 › 自动化」区。懒加载，与其余页面一致。 */
const AlertRules = () => import('../pages/AlertRules.vue')
const RoleManage = () => import('../pages/RoleManage.vue')
const BidRadar = () => import('../pages/BidRadar.vue')
const AiHub = () => import('../pages/AiHub.vue')
const PriceChannels = () => import('../pages/PriceChannels.vue')
/* T2（2026-11-22）价格方案 —— 独立页（不是 `/archive` 容器的页签）：
   它要同时管「方案列表 / 明细节奏表格 / 客户多选」，塞进 1036 行的渠道页当页签会更难用。 */
const PriceSchemes = () => import('../pages/PriceSchemes.vue')
/* v989：信用管控方案（三档额度模板 + 整套发给一批客户）。 */
const CreditSchemes = () => import('../pages/CreditSchemes.vue')
/* v392（2026-10-07）批次 5：进销存从「v380 单页脚手架」扩成 **1 容器 + 8 页**。
   🔴 拆开而不是塞进一个 8 段 v-if 的大页面：进销存是**一条链**
      （采购 → 入库 → 销售 → 出库 → 查库存），每段都有自己的列表/详情/表单，
      合在一起会变成第二个 Forecast.vue（1400 行）—— 改动面与回归面都失控。
   🔴 可见性**一点没变**：8 条子路由全部继承父级 `/inventory` 那一行
      （`constants/pages.js:359`，`module:'inventory'` + `ADMIN_ROLES` + `lock:true`）——
      `ruleFor()` 是「精确匹配 → 逐级去掉尾段再匹配」⇒ 只要父行不变，子页自动同门槛。
      **`pages.js` 一字不改**（这是本批的硬约束，见计划 §七 细节 3）。 */
const InventoryShell = () => import('../pages/inventory/InventoryShell.vue')
const InvWorkbench = () => import('../pages/inventory/InvWorkbench.vue')
const InvPurchaseList = () => import('../pages/inventory/InvPurchaseList.vue')
/* 🔴 v449：`InvPurchaseNew.vue` / `InvSaleNew.vue` 两条懒加载常量**已删除** ——
   拆分后没有任何路由指向它们（对照实验：产物 `dist-v449/assets/` 里已无
   `InvPurchaseNew-*.js` / `InvSaleNew-*.js`，证明它们本来就是死引用）。
   v788：两个源文件也已从磁盘删除（无路由、无 import），溯源改由 git 历史承担；
   但**不要**再把它们挂回路由 —— 那会让同一个业务出现两套建单页，差异会立刻漂移。
   `tests/product-pick.contract.mjs` 的 A2 段会判红「死页面重新出现」。 */
const InvPurchaseDetail = () => import('../pages/inventory/InvPurchaseDetail.vue')
const InvSaleList = () => import('../pages/inventory/InvSaleList.vue')
/* v449+：调拨单**列表页**（真双仓 `transfer_orders`）。此前「调拨单」侧栏入口指向
   `/inventory/sale?type=transfer`，那张出来的是 `sale_orders` 里 `order_type='transfer'`
   的**舟谱导入单**（单仓、与真实调拨不是同一批数据）—— 一个指向错误数据集的假入口。
   现在落到本组件，数据源 `GET /api/psi/transfer-orders`（与建单页同源，归 `inventory` 模块）。 */
const InvTransferList = () => import('../pages/inventory/InvTransferList.vue')
/* v993（P1-D1）单据中心：只读混合流水，对标舟谱「综合管理 › 单据中心」。 */
const InvDocuments = () => import('../pages/inventory/InvDocuments.vue')
/* v999（P1）：综合订单（按客户+订单日期聚合销售与退货，只读派生）。 */
const InvCompositeOrders = () => import('../pages/inventory/InvCompositeOrders.vue')
/* ---- v449（2026-10-11）：进销存建单页拆成**7 个独立页面** -------------------
   🔴 全部走 `new/` 目录下的薄页面 + 3 个配置化内核（见 `pages/inventory/new/docTypes.js`）。
      这里只登记路由；**差异（标题 / 字段 / 端点 / 列表落点）全在 `docTypes.js`**，
      不在本文件里写第二份。
   ⚠️ 拆分前的两个入口 `/inventory/sale/new` 与 `/inventory/purchase/new?kind=…`
      **保留**（`redirect` / `beforeEnter`）—— 书签、列表页按钮、工作台按钮都还指着它们，
      删掉就是一堆静默 404。 */
const PurchaseOrderNew = () => import('../pages/inventory/new/PurchaseOrderNew.vue')
const PurchaseReturnNew = () => import('../pages/inventory/new/PurchaseReturnNew.vue')
const SelfPickupOrderNew = () => import('../pages/inventory/new/SelfPickupOrderNew.vue')
const SelfPickupReturnNew = () => import('../pages/inventory/new/SelfPickupReturnNew.vue')
const VehicleSaleOrderNew = () => import('../pages/inventory/new/VehicleSaleOrderNew.vue')
const VehicleSaleReturnNew = () => import('../pages/inventory/new/VehicleSaleReturnNew.vue')
const TransferOrderNew = () => import('../pages/inventory/new/TransferOrderNew.vue')
const InvSaleDetail = () => import('../pages/inventory/InvSaleDetail.vue')
const InvSaleReturnDetail = () => import('../pages/inventory/InvSaleReturnDetail.vue')
/* v996（P2）：调拨单详情（只读派生 + 审批/过账动作，与列表行内同一套后端）。 */
const InvTransferDetail = () => import('../pages/inventory/InvTransferDetail.vue')
/* v525（P1-2 多级可配审批）：待我审核中心（所有 inventory 用户可见）+ 审批链配置（仅管理员）。
   两个路由都挂在 `/inventory` 下，继承父级 PSI_ROLES 可达；「审批链配置」的可见性再靠
   `pages.js` 的窄名单（`ADMIN_ROLES`）收紧，与后端 `_admin` 双保险。 */
const InvApprovalCenter = () => import('../pages/inventory/InvApprovalCenter.vue')
const InvFlowConfig = () => import('../pages/inventory/InvFlowConfig.vue')
const InvStock = () => import('../pages/inventory/InvStock.vue')
/* v529（P1-5 批次追溯）：批次全链路查询页。从库存查询页批次号下钻进来
   （URL 带 ?batch=xxx 即自动查一次）；可见性收窄在 pages.js 登记行
   （召回清单含客户电话 ⇒ ADMIN_ROLES），这里只负责路由可达。 */
const InvBatchTrace = () => import('../pages/inventory/InvBatchTrace.vue')
/* v465d（2026-10-11 资金管理）：7 张报表页 + 参数化单据引擎（覆盖 17 类资金单据）。
   🔴 单据引擎 FundsDoc 由 `meta.docType` 驱动（一处组件、28 页复用）；
      报表页由 `meta.partyType` / `meta.costMode` 驱动。差异全在路由 meta，不在本文件写第二份。
   🔴 可见性唯一真源在 `pages.js::PAGE_RULES`（窄名单 老板/管理员/会计），这里只负责路由可达。 */
const FundsDoc = () => import('../pages/funds/FundsDoc.vue')
const ReceiptEdit = () => import('../pages/funds/ReceiptEdit.vue')
const FundsStatement = () => import('../pages/funds/FundsStatement.vue')
const FundsBalance = () => import('../pages/funds/FundsBalance.vue')
const FundsFlow = () => import('../pages/funds/FundsFlow.vue')
const FundsBankReconcile = () => import('../pages/funds/FundsBankReconcile.vue')
const FundsReconcile = () => import('../pages/funds/FundsReconcile.vue')
const FundsStaffDebt = () => import('../pages/funds/FundsStaffDebt.vue')
const FundsCost = () => import('../pages/funds/FundsCost.vue')
const FundsPartyReconcile = () => import('../pages/funds/FundsPartyReconcile.vue')
// v265（2026-09-24）：ProductTarget 不再由路由懒加载 —— 它已收进 Forecast.vue 当第 4 个页签
// （静态 import，随 Forecast chunk 一起加载）。旧路由 /product-target 保留 redirect，见下。

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', component: Login },
    /* 舟谱客户档案页 UI 复刻（独立演示页，静态数据）：挂顶层、不经 Shell，
       自带舟谱式顶栏 + 左侧主导航，避免与 Hergent 外壳出现两套顶栏。
       不登记 pages.js ⇒ 不进侧栏 / 命令面板 / 角色门禁，仅要求登录。 */
    { path: '/demo/zhoupu-customer', component: () => import('../pages/ZhoupuCustomerArchive.vue'), meta: { title: '客户档案（舟谱复刻）' } },
    {
      path: '/',
      component: Shell,
      children: [
        { path: '', redirect: '/workbench' },
        { path: 'workbench', component: Workbench, meta: { title: '经营工作台' } },
        // 🔴 v390（2026-10-07）：`meta.title` 与 `pages.js::PAGE_RULES['/forecast'].title`、
        //    `Shell.vue::NAV` 显示名**必须逐字一致** —— 它就是路由守卫那句
        //    「你没有访问「xxx」的权限」的文案，不一致就等于「提示比界面早一代」。
        { path: 'forecast', component: Forecast, meta: { title: '预报订单管理' } },
        { path: 'rebate', component: Rebate, meta: { title: '目标与返利' } },
        // v265（2026-09-24）：商品目标已收进「预报订货管理」当第 4 个页签。
        // 🔴 旧路由**保留为 redirect，不能直接删**：书签 / 浏览器历史 / 命令面板里还留着
        //    `#/product-target`，删掉就是白屏。redirect 到 `?tab=target` 后落在 /forecast 上，
        //    侧栏「预报订货管理」也能正常高亮（router-link-active 按 matched 链匹配）。
        { path: 'product-target', redirect: { path: '/forecast', query: { tab: 'target' } } },
        { path: 'dashboard', component: Dashboard, meta: { title: '经营趋势' } },
        // v311（2026-09-28）：「能力中心」改名「AI 引擎」（第二次改名，见 pages.js 的 `/connect` 行）。
        //   理由：容器现在覆盖 接入(连接器) → 配置(专家/技能) → 运行(进化日志) → 产出(产出与用量)，
        //   「能力中心」只盖住第 3 段。`meta.title` 与 `pages.js` 的 `title` 必须同源同字，
        //   否则「设置›权限」里列模块名、命令面板显示名、页签容器名会三处不一致。
        { path: 'connect', component: ConnectCenter, meta: { title: 'AI 引擎' } },
        { path: 'roles', component: RoleManage, meta: { title: 'AI 团队' } },
        { path: 'loss', component: LossWorkflow, meta: { title: '货损计算工作流' } },
        // 货损核算（月度·期间流水口径）—— 与上面的 /loss（配方驱动的批次效期预测）
        // 是两个模块：前者算"这个月实际损了多少、率是多少"，后者算"我的货里有多少快坏了"。
        { path: 'loss-accounting', component: LossAccounting, meta: { title: '货损核算' } },
        { path: 'payroll', component: PayrollModule, meta: { title: '算工资' } },
        { path: 'data-fill', component: DataFill, meta: { title: '库存效期补录' } },
        /* v291（2026-09-27）：本页的角色白名单已从 `meta.roles` **迁进页面注册表**
           （`constants/pages.js` 的 `/zhoupu-import` 行，名单仍是 `ZHOUPU_IMPORT_ROLES`）。
           为什么迁：判据原本散在 router / Shell / ConnectCenter 三处，天然会漂移 ——
           侧栏藏了但 URL 还能进（假封锁），或卡片在但守卫拒（假入口）。
           现在侧栏 / 命令面板 / 守卫 / 页内跳转读同一份表 ⇒ 结构上不可能再漂移。
           ⚠️ 本页**已无 `meta.roles`**（字段废弃，全表见 pages.js）—— 别在别处又补一份。
           ⚠️ 白名单只给**后端整页级拒绝**的页面配：本页后端 `_guard()` 对非 admin/boss 一律 403
               （不是"某个操作 403"，是整页不可用）⇒ 拦在门口不会误伤任何合法用法。
           ❌ 不要顺手给 /forecast、/payroll 配 `roles`：那些页面的合法用户可以进
               （只是页内某块不可见；模块未授权时页面自己会渲染常驻说明），整页拦会**误伤**。 */
        { path: 'zhoupu-import', component: ZhoupuImport, meta: { title: '舟谱单据导入' } },
        // 档案管理：父级为薄壳容器，4 个 tab 作为子路由。
        // 这样侧栏 <router-link to="/archive"> 解析出的父级 record 会出现在任意
        // /archive/* 子页面的 matched 链里，router-link-active 自动命中（与其它模块一致）。
        {
          path: 'archive',
          component: ArchiveShell,
          redirect: '/archive/employees',
          children: [
            { path: 'employees', component: Archive, meta: { title: '档案管理' } },
            /* v990：员工全屏编辑页（对标舟谱「编辑=独立全屏标签页」）。
               与其余 5 个主档同构：渲染同一个 Archive 组件，EmployeeArchive 监听路由
               把主表单从居中 Modal 切换成 Modal 的 fullPage 态（保留 saveAll 三步保存）。
               🔴 权限：ruleFor 逐级回退命中 /archive/employees ⇒ 无需单独登记 pages.js。 */
            { path: 'employees/new', component: Archive, meta: { title: '新建员工' } },
            { path: 'employees/:id/edit', component: Archive, meta: { title: '编辑员工' } },
            { path: 'customers', component: Archive, meta: { title: '档案管理' } },
            /* v990：客户全屏编辑页（对标舟谱「编辑=独立全屏标签页」）。
               两条都渲染同一个 Archive 组件（不另建页面）—— CustomerArchive 监听路由
               自动 openEdit/openAdd 并把主表单从 Modal 切换成 ArchiveEditorShell 全屏态。
               🔴 权限：ruleFor 逐级回退会自动命中 /archive/customers ⇒ 无需单独登记 pages.js。
               🔴 meta.title 供标签栏命名（编辑/新增客户），必须与列表页区分，否则标签同名。 */
            { path: 'customers/new', component: Archive, meta: { title: '新增客户' } },
            { path: 'customers/:id/edit', component: Archive, meta: { title: '编辑客户' } },
            { path: 'suppliers/new', component: Archive, meta: { title: '新增供应商' } },
            { path: 'suppliers/:id/edit', component: Archive, meta: { title: '编辑供应商' } },
            { path: 'brands', component: Archive, meta: { title: '档案管理' } },
            { path: 'brands/new', component: Archive, meta: { title: '新建品牌' } },
            { path: 'brands/:id/edit', component: Archive, meta: { title: '编辑品牌' } },
            { path: 'products', component: Archive, meta: { title: '档案管理' } },
            { path: 'products/new', component: Archive, meta: { title: '新增商品' } },
            { path: 'products/:id/edit', component: Archive, meta: { title: '编辑商品' } },
            // S1.2（阶段四）：单位档案 —— 继承父级 /archive 可见性（module:data + BIZ_ROLES）。
            { path: 'units', component: Archive, meta: { title: '档案管理' } },
            // v294：仓库档案 —— 员工「个人仓」与报单模板「源仓/目标仓」的上游主档。
            // 继承父级 `/archive` 的可见性规则（module:null + BIZ_ROLES），无需单独登记。
            { path: 'warehouses', component: Archive, meta: { title: '档案管理' } },
            { path: 'warehouses/new', component: Archive, meta: { title: '新建仓库' } },
            { path: 'warehouses/:id/edit', component: Archive, meta: { title: '编辑仓库' } },
            // v387（2026-10-06）批次 1.2：供应商档案 = 第 7 个页签。
            //   与 warehouses 同构：**必须**在这里登记，否则刷新 `/archive/suppliers`
            //   会静默落回「员工档案」页签（URL 与内容对不上，见 Archive.vue::tabFromPath）。
            //   继承父级 `/archive` 的可见性规则（`module:'data'` + BIZ_ROLES）；
            //   `pages.js` 里另有一条同名精确登记行（那是 `canSee` 的**唯一真源**，
            //   这里只负责路由可达 —— 两处都写是刻意的，缺任一处就是"假入口"或"假封锁"）。
            { path: 'suppliers', component: Archive, meta: { title: '档案管理' } },
            // S2（2026-11-20）：单据选项（8 类参数化维护页）。与 suppliers 同构 ——
            //   必须在这里登记，否则刷新 `/archive/dicts` 会静默落回「员工档案」页签。
            { path: 'dicts', component: Archive, meta: { title: '档案管理' } },
            // S3（2026-11-20）：期初建账（7 步向导 + 锁定）。同样必须在这里登记。
            { path: 'opening', component: Archive, meta: { title: '档案管理' } },
            // S5（2026-11-20）：自定义字段定义页。
            { path: 'fields', component: Archive, meta: { title: '档案管理' } },
            // v311（2026-09-28）：渠道与价格并入本容器当第 6 个页签。
            // 🔴 它是**唯一一个不继承父级门槛**的子路由：`/archive` 是 BIZ_ROLES（含主管/业务员），
            //    而价格只给老板/管理员/会计 ⇒ 必须在 `pages.js` 里给 `/archive/prices` 单独登记
            //    窄名单（`ruleFor` 精确匹配优先）。页签本身也带 `canSee` 门禁，两道一起才不漏。
            { path: 'prices', component: PriceChannels, meta: { title: '渠道与价格' } },
            /* T2（2026-11-22）：价格方案。与 `prices` 同理 —— 独立组件直挂，不进容器页签；
               可见性在 `pages.js` 单独登记窄名单（否则会继承 `/archive` 的 BIZ_ROLES，业务员点进去 403）。 */
            { path: 'price-schemes', component: PriceSchemes, meta: { title: '价格方案' } },
            /* v989：信用方案与价格方案同构（模板 → 套用），但管的是额度/账期，归 data 模块。 */
            { path: 'credit-schemes', component: CreditSchemes, meta: { title: '信用方案' } }
          ]
        },
        { path: 'cron', component: CronJobs, meta: { title: '定时任务' } },
        /* v633（2026-10-22 P1-4）：**告警规则落真身** —— 与「定时任务」同属「系统 › 自动化」。
           数据读 `GET /api/alerts/rules`（+ `/api/alerts/metrics` 指标目录 + `/api/alerts/history` 历史）。
           🔴 后端 8 个端点**全部**挂 `_admin`（role∈admin/boss）⇒ 非管理岗拿不到数据。
           🔴 三处登记（本路由 + `pages.js::PAGE_RULES` + `Shell.vue` 侧栏）缺一不可，
              否则出现「入口在、点进去 403」或「深链能进、侧栏没入口」两类假象。 */
        { path: 'alerts', component: AlertRules, meta: { title: '告警规则' } },
        // v311（2026-09-28）：「AI 中心」并入「AI 引擎」当第 5 个页签（侧栏不再单列）。
        //   ⚠️ 路由**保留为活的**，不做 redirect —— 与本仓 `/roles`（AI 团队）同构：
        //      有路由、无侧栏项、靠容器页签进入。副驾 `CopilotDrawer` 有 `drillTo('#/ai-hub')`、
        //      命令面板也可直达 ⇒ 保留活路由，这些入口才不用改判据。
        //   🔴 改名同时把可见性收口为管理岗（见 `constants/pages.js` 的 `/ai-hub` 行）——
        //      它是物理嵌入的页签，用户得先能进「AI 引擎」（ADMIN_ROLES），两侧口径必须一致。
        { path: 'ai-hub', component: AiHub, meta: { title: '产出与用量' } },
        // v311：「渠道与价格」并入「档案管理」当第 6 个页签 ⇒ 本路径改为 redirect。
        //   🔴 与 v265「商品目标」同一处置：**旧路径不能直接删** —— 书签 / 浏览器历史 /
        //      群里的链接都还留着 `#/price-channels`，删掉就是白屏。
        { path: 'price-channels', redirect: { path: '/archive/prices' } },
        { path: 'settings', component: Settings, meta: { title: '设置' } },
        // v395：`/print?tab=templates|settings|logs` —— 三个入口共用本页（页签进 URL），
        //   与 `/forecast` 的页签同构 ⇒ 不为每个入口造页面。可见性见 `pages.js` 的 `/print` 行。
        { path: 'print', component: Print, meta: { title: '打印' } },
        { path: 'bid-radar', component: BidRadar, meta: { title: '招投标雷达' } },
        // v380（2026-10-06）：进销存 —— 角色门禁在 `constants/pages.js` 的 `/inventory` 行
        //   （ADMIN_ROLES + lock），这里只登记路由；深链由守卫按同一份表拦。
        // v392（2026-10-07）批次 5：扩成 1 容器 + 8 子路由（容器 = 页内二级导航）。
        //   🔴 `path: ''`（空串）的「工作台」是必需的：没有它，访问 `/inventory` 时
        //      父级匹配到了却**没有子记录可渲染** ⇒ 页签条在、内容空白。
        //   🔴 **不要**给父级加 `redirect: '/inventory'` —— 那是自指重定向（`/inventory` → `/inventory`），
        //      vue-router 会报重定向循环。空串子路由已经承担了「索引页」的角色。
        //   🔴 `purchase/new` 必须排在 `purchase/:id` **之前**：vue-router 按声明顺序匹配，
        //      反序会让「新建」被 `:id` 吃掉（`id='new'` ⇒ 详情页 404 文案）。
        {
          path: 'inventory',
          component: InventoryShell,
          children: [
            { path: '', component: InvWorkbench, meta: { title: '进销存' } },
            { path: 'purchase',      component: InvPurchaseList,   meta: { title: '采购单' } },
            /* v449：`purchase/new` **仍然是采购订单**的路径（不挪），但多了一层
               `beforeEnter` 把拆分前的 `?kind=return` 送到新的采购退货单页面。
               🔴 为什么用 `beforeEnter` 而不是 `redirect`：`redirect` 是**无条件**的，
                  用在这里会把「采购订单」本身也一起重定向走（页面直接打不开）。
                  `beforeEnter` 返回一个 location = 改道；返回 `undefined` = 照常进入。
                  这是**条件重定向**唯一干净的写法。 */
            {
              path: 'purchase/new',
              component: PurchaseOrderNew,
              meta: { title: '新建采购单' },
              beforeEnter: (to) => {
                const k = String((to.query && to.query.kind) || '')
                if (k && k !== 'order') {
                  /* 🔴 其余 query（尤其 `from_po`）**原样带走**：采购单详情页的
                     「转单为 → 采购退货」是 `/purchase/new?kind=return&from_po=12`，
                     丢了 `from_po` 那张单的可退预览就没了（退化成"自己填"）。
                     带上的 `kind` 要去掉 —— 新页面不再认它，留着会让 URL 撒谎。 */
                  const q = { ...(to.query || {}) }
                  delete q.kind
                  return { path: legacyPurchasePath(k), query: q }
                }
              },
            },
            { path: 'purchase/return/new', component: PurchaseReturnNew, meta: { title: '新建采购退货单' } },
            { path: 'purchase/:id',  component: InvPurchaseDetail, meta: { title: '采购单详情' } },
            { path: 'sale',          component: InvSaleList,       meta: { title: '销售单' } },
            /* v449：拆分前那条共用路径**只做重定向**，不再承载页面。
               🔴 它**必须**留：`InvSaleList.vue` 的「新建销售单」按钮、空态按钮、
                  进销存工作台按钮、以及用户书签都还指着 `/inventory/sale/new?...`。
                  `redirect` 无条件改道正合适（这条路径本来就没有自己的内容）。
               🔴 未知 `type` / 调拨退单的兜底在 `legacySalePath()` 里（那条函数
                  同时负责打警告）—— 不要在这里再写一遍分支。 */
            {
              path: 'sale/new',
              redirect: (to) => ({
                path: legacySalePath(to.query && to.query.type, to.query && to.query.kind),
                /* 🔴 `query: {}` **不能省**（v449 实测）：vue-router 4 在 redirect 返回的
                   location **未指定 `query`** 时会**继承原 query** ⇒ 改道后 URL 停在
                   `.../vehicle/return/new?type=vehicle_sale&kind=return` —— 目标页一个字都不读它，
                   纯粹是「URL 在撒谎」（且与上面 `purchase/new` 那条 `delete q.kind` 的口径不一致）。
                   两个销售内核都不用 query ⇒ 这里整体丢掉是安全的（无 `copy` / `edit` / `from_so`
                   这类需要透传的键；销售侧本来也没有「从原单转退货」的通道，见 docTypes.js 头注）。 */
                query: {},
              }),
            },
            /* 静态段必须排在 `sale/:id` **之前**：vue-router 4 虽然按
               「静态 > 参数」打分，但把静态段写在前面能让下面这四条一眼看清归属。 */
            { path: 'sale/self-pickup/new',        component: SelfPickupOrderNew,  meta: { title: '新建自提订单' } },
            { path: 'sale/self-pickup/return/new', component: SelfPickupReturnNew, meta: { title: '新建自提退单' } },
            { path: 'sale/vehicle/new',            component: VehicleSaleOrderNew, meta: { title: '新建车销订单' } },
            { path: 'sale/vehicle/return/new',     component: VehicleSaleReturnNew, meta: { title: '新建车销退单' } },
            /* v449+：调拨单**列表页**（真双仓 `transfer_orders`）。放在 `transfer/new` 之前；
               静态段顺序无关紧要（vue-router 4 按特异性排序），但同族放一起易读。
               🔴 不要把这条写成 `transfer/:id` —— 调拨没有详情页，写 `:id` 会让
                  `transfer/new` 被当成 `transfer/<id=new>` 吃掉（详情页 404 文案会冒出来）。 */
            { path: 'transfer',     component: InvTransferList,   meta: { title: '调拨单' } },
            /* v993：单据中心。静态段排在 `sale/:id` 之前，避免被当详情 id 吃掉。 */
            { path: 'documents',    component: InvDocuments,      meta: { title: '单据中心' } },
            /* v999（P1）：综合订单。静态段放 `sale/:id` 之前，避免被当详情 id 吃掉。 */
            { path: 'composite-orders', component: InvCompositeOrders, meta: { title: '综合订单' } },
            { path: 'transfer/new', component: TransferOrderNew,  meta: { title: '新建调拨单' } },
            /* v996（P2）：调拨单详情。🔴 用 `transfer/detail/:id` 而不是 `transfer/:id` ——
               同级已有 `transfer/new`，写 `:id` 会让新建页被当成 `transfer/<id=new>` 吃掉
               （上面 452–455 行原注释就是这条警告）。`detail` 是完整一段，绝不会与 `new` 撞。 */
            { path: 'transfer/detail/:id', component: InvTransferDetail, meta: { title: '调拨单详情' } },
            { path: 'sale/:id',      component: InvSaleDetail,     meta: { title: '销售单详情' } },
            /* v995：销售退货单详情。独立静态前缀 `sale-return`，与 `sale/:id` 是两套编号空间，
               不会互相吃掉（vue-router 4 按段匹配，sale-return 是完整一段）。 */
            { path: 'sale-return/:id', component: InvSaleReturnDetail, meta: { title: '销售退货单详情' } },
            { path: 'approvals',     component: InvApprovalCenter, meta: { title: '待我审核' } },
            { path: 'flow-config',   component: InvFlowConfig,     meta: { title: '审批链配置' } },
            { path: 'stock',         component: InvStock,          meta: { title: '库存查询' } },
            { path: 'batch-trace',   component: InvBatchTrace,     meta: { title: '批次追溯' } }
          ]
        },

        /* v465c（2026-10-11 仓配管理 P0）：**库存查询三页落真身**。
           🔴 必须排在下方 `PLACEHOLDER_PAGES.map(...)` **之前**（相对路径 + 静态段在前）——
              这三条已从 `PLACEHOLDER_PAGES` 移出，此处是它们唯一的真实路由；
              `pages.js::PAGE_RULES` 另有正式登记行（**两处都要写**：缺路由 = 假封锁，
              缺登记 = 假入口，见 docs/仓配模块开发规范.md 的「落真身四步」）。 */
        { path: 'wh/expiry-report', component: WhExpiryReport, meta: { title: '效期预警表' } },
        { path: 'wh/vehicle-stock', component: WhVehicleStock, meta: { title: '车辆库存查询' } },
        { path: 'wh/stock-alert',   component: WhStockAlert,   meta: { title: '库存预警' } },

        /* v506（2026-10-14）：毛利分析（数据报表 P1-3 首张核心报表）。本页**不在** PLACEHOLDER_PAGES，
           故此条是它唯一的真实路由；`pages.js::PAGE_RULES` 另有正式登记行（两处都要写）。 */
        { path: 'reports/gross-profit', component: ReportsGrossProfit, meta: { title: '毛利分析' } },
        /* v507：P1-3 剩余三张。均单分析 / 库存周转 为**新建** path；
           账龄汇总表复用原占位 path `ageing`（已同步从 PLACEHOLDER_PAGES 移除，避免占位页遮蔽真页）。 */
        { path: 'reports/avg-order', component: ReportsAvgOrder, meta: { title: '均单分析' } },
        { path: 'reports/ageing', component: ReportsArAging, meta: { title: '账龄汇总表' } },
        { path: 'reports/inventory-turnover', component: ReportsInventoryTurnover, meta: { title: '库存周转' } },
        /* v536（2026-10-17 数据报表 P2-1）：促销ROI分析。**新建** path、不在 PLACEHOLDER_PAGES，
           故此条是它唯一的真实路由；必须排在下方 `PLACEHOLDER_PAGES.map(...)` 之前。
           `meta.title` 与 pages.js 的 title、Shell.vue 的 name 逐字对应（同族纪律）。 */
        { path: 'reports/promo-roi', component: ReportsPromoRoi, meta: { title: '促销ROI分析' } },
        /* v634（2026-10-22 P2-1 经营报表分析）：6 张报表页。均**新建** path、不在 PLACEHOLDER_PAGES，
           故此 6 条是它们唯一的真实路由；必须排在下方 `PLACEHOLDER_PAGES.map(...)` 之前。
           `meta.title` 与 pages.js 的 title、Shell.vue 的 NAV name 逐字对应（同族纪律）。 */
        { path: 'reports/sales-order', component: ReportsSalesOrder, meta: { title: '销售订单汇总表' } },
        /* v1003：销售汇总表（多维）。静态段与 sales-order 不冲突（sales-dim ≠ sales-order）。 */
        { path: 'reports/sales-dim', component: ReportsSalesDim, meta: { title: '销售汇总表' } },
        { path: 'reports/purchase', component: ReportsPurchase, meta: { title: '采购汇总表' } },
        { path: 'reports/transfer', component: ReportsTransfer, meta: { title: '调拨汇总表' } },
        /* v640b：三张明细页路由（与汇总同源）。 */
        { path: 'reports/sales-detail', component: ReportsSalesDetail, meta: { title: '销售订单明细' } },
        { path: 'reports/purchase-detail', component: ReportsPurchaseDetail, meta: { title: '采购订单明细' } },
        { path: 'reports/transfer-detail', component: ReportsTransferDetail, meta: { title: '调拨订单明细' } },
        { path: 'reports/ar-summary', component: ReportsArSummary, meta: { title: '应收账款汇总表' } },
        { path: 'reports/customer-profit', component: ReportsCustomerProfit, meta: { title: '客户利润概览' } },
        { path: 'reports/staff-profit', component: ReportsStaffProfit, meta: { title: '员工利润分析' } },
        /* v635（2026-10-22 P2-1 批次2）：5 张分析类报表页真实路由，必须排在下方
           `PLACEHOLDER_PAGES.map(...)` 之前（已从占位表移除）。meta.title 与 pages.js 逐字对应。 */
        { path: 'reports/summary', component: ReportsSummary, meta: { title: '汇总报表' } },
        { path: 'reports/goods-sales', component: ReportsGoodsSales, meta: { title: '商品销售分析' } },
        { path: 'reports/customer-rank', component: ReportsCustomerRank, meta: { title: '客户销额排名' } },
        { path: 'reports/customer-profit-analysis', component: ReportsCustomerProfitAnalysis, meta: { title: '客户利润分析' } },
        { path: 'reports/company-profit', component: ReportsCompanyProfit, meta: { title: '企业经营利润' } },
        /* v636（2026-10-22 P2-1 批次4+3）：剩余 18 张报表页真实路由，必须排在下方
           `PLACEHOLDER_PAGES.map(...)` 之前（已从占位表移除）。meta.title 与 pages.js 逐字对应。 */
        { path: 'reports/other-inout', component: ReportsOtherInout, meta: { title: '其他出入库汇总表' } },
        { path: 'reports/other-receivable', component: ReportsOtherReceivable, meta: { title: '其他应收汇总表' } },
        { path: 'reports/fee-summary', component: ReportsFeeSummary, meta: { title: '费用单汇总表' } },
        { path: 'reports/income-summary', component: ReportsIncomeSummary, meta: { title: '收入汇总表' } },
        { path: 'reports/account-flow', component: ReportsAccountFlow, meta: { title: '账户收支明细' } },
        { path: 'reports/online-receipt', component: ReportsOnlineReceipt, meta: { title: '线上收款流水' } },
        { path: 'reports/receipt-detail', component: ReportsReceiptDetail, meta: { title: '收款明细表' } },
        { path: 'reports/payment-detail', component: ReportsPaymentDetail, meta: { title: '付款明细表' } },
        { path: 'reports/presale-goods', component: ReportsPresaleGoods, meta: { title: '预订货品汇总表' } },
        { path: 'reports/presale-orders', component: ReportsPresaleOrders, meta: { title: '预订货单明细表' } },
        { path: 'reports/fee-usage', component: ReportsFeeUsage, meta: { title: '费用使用记录' } },
        { path: 'reports/material-data', component: ReportsMaterialData, meta: { title: '物料数据汇总' } },
        { path: 'reports/material-usage', component: ReportsMaterialUsage, meta: { title: '物料使用汇总' } },
        { path: 'reports/attendance', component: ReportsAttendance, meta: { title: '考勤统计' } },
        { path: 'reports/visit-log', component: ReportsVisitLog, meta: { title: '拜访记录' } },
        { path: 'reports/visit-achv', component: ReportsVisitAchv, meta: { title: '拜访达成' } },
        /* 🔴 v855（W0/T16，§4.5）：两条显式路由已移除。不能只删 NAV 而留路由 ——
           那会变成「侧栏看不见、手敲地址还能进」的假下线。深链由文件末尾守卫拦截。 */
        { path: 'invoice/sales', component: InvoiceSales, meta: { title: '销项发票台账' } },
        { path: 'invoice/purchase', component: InvoicePurchase, meta: { title: '进项发票台账' } },
        { path: 'invoice/config', component: InvoiceConfig, meta: { title: '开票配置' } },
        { path: 'openapi/console', component: OpenApiConsole, meta: { title: '开放API 控制台' } },
        /* v720（2026-10-28 阶段1/M5）：数据健康自检。**新建** path、不在 PLACEHOLDER_PAGES，
           故此条是它唯一的真实路由；必须排在下方 `PLACEHOLDER_PAGES.map(...)` 之前
           （静态段先者胜）。`meta.title` 与 pages.js、Shell.vue 的 name 逐字一致
           —— 它就是路由守卫「你没有访问「xxx」的权限」的文案。 */
        { path: 'reports/data-health', component: ReportsDataHealth, meta: { title: '数据健康自检' } },
        /* v537（2026-10-17 P2-1 二期）：买赠活动管理。**新建** path、不在 PLACEHOLDER_PAGES，
           故此条是它唯一的真实路由；必须排在下方 `PLACEHOLDER_PAGES.map(...)` 之前。
           `meta.title` 与 pages.js 的 title、Shell.vue 的 name 逐字对应（同族纪律）。 */
        { path: 'mkt/promotions', component: MktPromotions, meta: { title: '买赠活动管理' } },

        /* v638（P2 市场区收口）：订货模板 / 拜访计划 落真身 + 其余 16 张诚实空态。
           🔴 必须排在下方 `PLACEHOLDER_PAGES.map(...)` 之前（已从占位表移除）。
           🔴 `/mkt/supplier-rebate-calc`：v499 已从侧栏撤入口、门禁（boss 锁）保留，
              故仍挂 MktPlaceholder 路由（深链不 404），只是侧栏不可见（"入口撤、门禁留"）。
           🔴 `meta.title` 与 `pages.js` 的 title、`Shell.vue` 的 NAV name 逐字对应。 */
        { path: 'mkt/order-template',   component: MktOrderTemplate, meta: { title: '订货模板' } },
        { path: 'mkt/visit-plan',       component: MktVisitPlan,     meta: { title: '拜访计划' } },
        { path: 'mkt/display',          component: MktPlaceholder,   meta: { title: '陈列巡查' } },
        { path: 'mkt/lend',             component: MktPlaceholder,   meta: { title: '借货单' } },
        { path: 'mkt/return-goods',     component: MktPlaceholder,   meta: { title: '还货单' } },
        { path: 'mkt/writeoff',         component: MktPlaceholder,   meta: { title: '市场核销' } },
        { path: 'mkt/inspection',       component: MktPlaceholder,   meta: { title: '市场检验' } },
        { path: 'mkt/presale-order',    component: MktPlaceholder,   meta: { title: '预订订货单' } },
        { path: 'mkt/rebate-template',  component: MktPlaceholder,   meta: { title: '返利模板' } },
        { path: 'mkt/fee-contract',     component: MktPlaceholder,   meta: { title: '费用合同' } },
        { path: 'mkt/prepay-contract',  component: MktPlaceholder,   meta: { title: '先付协议' } },
        { path: 'mkt/supplier-rebate-calc', component: MktPlaceholder, meta: { title: '供应商返利试算' } },
        { path: 'mkt/material',         component: MktPlaceholder,   meta: { title: '物料档案' } },
        { path: 'mkt/material-use',     component: MktPlaceholder,   meta: { title: '物料领用单' } },
        { path: 'mkt/material-scrap',   component: MktPlaceholder,   meta: { title: '物料报废单' } },
        { path: 'mkt/material-recycle', component: MktPlaceholder,   meta: { title: '物料回收单' } },
        { path: 'mkt/material-sale',    component: MktPlaceholder,   meta: { title: '物料销售单' } },
        { path: 'mkt/material-transfer',component: MktPlaceholder,   meta: { title: '物料调拨单' } },

        /* v465e（2026-10-11 仓配管理 P1）：**仓库作业 6 页落真身**。
           🔴 必须排在下方 `PLACEHOLDER_PAGES.map(...)` **之前**（相对路径 + 静态段在前）——
              这 6 条已从 `PLACEHOLDER_PAGES` 移出，此处是它们唯一的真实路由；
              `pages.js::PAGE_RULES` 另有正式登记行（**两处都要写**：缺路由 = 假封锁，
              缺登记 = 假入口）。`meta.title` 与 pages.js 的 title、Shell.vue 的 name
              必须逐字一致（它就是路由守卫「你没有访问「xxx」的权限」的文案）。 */
        { path: 'wh/inbound',     component: WhInboundList,  meta: { title: '入库单' } },
        { path: 'wh/outbound',    component: WhOutboundList, meta: { title: '出库单' } },
        { path: 'wh/stocktake',   component: WhStocktake,    meta: { title: '盘点单' } },
        { path: 'wh/strategy',    component: WhStrategy,     meta: { title: '出入库策略' } },
        { path: 'wh/other-in',    component: WhOtherIn,      meta: { title: '其它入库单' } },
        { path: 'wh/other-out',   component: WhOtherOut,     meta: { title: '其它出库单' } },

        /* v465h（2026-10-11 仓配管理 P2）：**库存作业 6 页落真身**。
           🔴 同样必须排在下方 `PLACEHOLDER_PAGES.map(...)` **之前**（相对路径 + 静态段在前）——
              这 6 条已从 `PLACEHOLDER_PAGES` 移出，此处是它们唯一的真实路由；
              `pages.js::PAGE_RULES` 另有正式登记行（**两处都要写**：缺路由 = 假封锁，
              缺登记 = 假入口，见 docs/仓配模块开发规范.md「落真身四步」）。
           🔴 4 个组件挂 6 条路由：`props` 用**对象模式**注入，组件内不读 `$route`
              （读 route 会让两个路由的组件实例行为耦合到 URL，写成 prop 后
               `StaticFreeze` / `KitOrder` 自身不知道有几个入口，也不必知道）。
           🔴 `meta.title` 与 `pages.js` 的 title、`Shell.vue` 的 name **必须逐字一致**
              （它就是路由守卫「你没有访问「xxx」的权限」的文案）。 */
        { path: 'wh/stocktake-diff', component: WhStocktakeDiff, meta: { title: '盘点差异单' } },
        { path: 'wh/stocktake-full', component: WhStaticFreeze,  props: { scope: 'full' },
          meta: { title: '静态盘点单（整仓）' } },
        { path: 'wh/stocktake-part', component: WhStaticFreeze,  props: { scope: 'partial' },
          meta: { title: '静态盘点单（部分）' } },
        { path: 'wh/pnl',            component: WhWastage,       meta: { title: '损益单' } },
        { path: 'wh/combo',          component: WhKitOrder,      props: { type: 'assemble' },
          meta: { title: '组合单' } },
        { path: 'wh/split',          component: WhKitOrder,      props: { type: 'disassemble' },
          meta: { title: '拆分单' } },

        /* v465k（2026-10-12 仓配管理 P3）：**配送作业 3 页落真身**（各组最后一页 ⇒ 仓配 20 项全数落真身）。
           🔴 同样必须排在下方 `PLACEHOLDER_PAGES.map(...)` **之前**；三处都要写
              （router / `pages.js::PAGE_RULES` / 从 `PLACEHOLDER_PAGES` 移出），缺一即假入口或假封锁。
           🔴 后端**零改动** —— 8 个端点全是既有的（见 `api/wh.js` P3 段注释）。
              ⚠️ 上一轮盘点说「P3 后端不存在、要按新建估工」是**错的**，根因写在规范 §8.K。 */
        { path: 'wh/delivery',     component: WhDeliveryOrder, meta: { title: '配送单' } },
        { path: 'wh/driver-board', component: WhDriverBoard,   meta: { title: '司机任务看板' } },
        { path: 'wh/route-setup',  component: WhRouteSetup,    meta: { title: '线路设置' } },
        /* ④ 仓配闭环（2026-10-29）：W1 拣货波次 + W3 库位管理（后端 /api/picking + /api/wh/locations） */
        { path: 'wh/pick-wave',    component: WhPickWave,     meta: { title: '拣货波次' } },
        { path: 'wh/location',     component: WhLocation,      meta: { title: '库位管理' } },

        /* v465d（2026-10-11 资金管理）：**全部 28 页落真身**。
           🔴 必须排在下方 `PLACEHOLDER_PAGES.map(...)` **之前**（相对路径 + 静态段在前）——
              这 28 条已从 `PLACEHOLDER_PAGES` 移出，此处是它们唯一的真实路由；
              `pages.js::PAGE_RULES` 另有正式登记行（**两处都要写**：缺路由 = 假封锁，
              缺登记 = 假入口，见 docs/资金管理模块开发规范.md 的「落真身四步」）。
           🔴 17 张单据页共用 `FundsDoc` 引擎，差异只由 `meta.docType` 注入；
              报表页由 `meta.partyType` / `meta.costMode` 区分。
           🔴 `meta.title` 与 `pages.js` 的 title、`Shell.vue` 的 name **必须逐字一致**
              （它就是路由守卫「你没有访问「xxx」的权限」的文案，不一致 = 提示比界面早一代）。 */
        { path: 'funds/receipt/new',        component: ReceiptEdit,    meta: { title: '新建收款单' } },
        { path: 'funds/receipt/:id/edit',   component: ReceiptEdit,    meta: { title: '编辑收款草稿' } },
        { path: 'funds/receipt',            component: FundsDoc,       meta: { title: '收款单',     docType: 'receipt' } },
        { path: 'funds/customer-fee',       component: FundsDoc,       meta: { title: '客户费用单', docType: 'customer-fee' } },
        { path: 'funds/advance-receipt',    component: FundsDoc,       meta: { title: '预收款单',   docType: 'advance-receipt' } },
        { path: 'funds/writeoff',           component: FundsDoc,       meta: { title: '核销单',     docType: 'writeoff' } },
        { path: 'funds/sales-settle',       component: FundsDoc,       meta: { title: '销货结算单', docType: 'sales-settle' } },
        { path: 'funds/return-settle',      component: FundsDoc,       meta: { title: '退货结算单', docType: 'return-settle' } },
        { path: 'funds/other-receivable',   component: FundsDoc,       meta: { title: '其他应收单', docType: 'other-receivable' } },
        { path: 'funds/payment',            component: FundsDoc,       meta: { title: '付款单',     docType: 'payment' } },
        { path: 'funds/supplier-fee',       component: FundsDoc,       meta: { title: '供应商费用单', docType: 'supplier-fee' } },
        { path: 'funds/advance-payment',    component: FundsDoc,       meta: { title: '预付款单',   docType: 'advance-payment' } },
        { path: 'funds/purchase-settle',    component: FundsDoc,       meta: { title: '采购结算单', docType: 'purchase-settle' } },
        { path: 'funds/internal-fee',       component: FundsDoc,       meta: { title: '内部费用单', docType: 'internal-fee' } },
        { path: 'funds/internal-income',    component: FundsDoc,       meta: { title: '内部收入单', docType: 'internal-income' } },
        { path: 'funds/transfer',           component: FundsDoc,       meta: { title: '资金调拨单', docType: 'transfer' } },
        { path: 'funds/in-cost',            component: FundsDoc,       meta: { title: '入库核算单', docType: 'in-cost' } },
        { path: 'funds/out-cost',           component: FundsDoc,       meta: { title: '出库核算单', docType: 'out-cost' } },
        { path: 'funds/cost-adjust',        component: FundsDoc,       meta: { title: '成本调价单', docType: 'cost-adjust' } },
        { path: 'funds/customer-statement', component: FundsStatement, meta: { title: '客户对账单',     partyType: 'customer' } },
        { path: 'funds/supplier-stmt',      component: FundsStatement, meta: { title: '供应商对账单',   partyType: 'supplier' } },
        { path: 'funds/supplier-stmt-detail', component: FundsStatement, meta: { title: '供应商对账明细', partyType: 'supplier' } },
        { path: 'funds/balance',            component: FundsBalance,   meta: { title: '资金余额表' } },
        { path: 'funds/flow',              component: FundsFlow,      meta: { title: '资金流水账' } },
        { path: 'funds/bank-reconcile',    component: FundsBankReconcile, meta: { title: '银行流水对账' } },
        { path: 'funds/reconcile',         component: FundsReconcile,  meta: { title: '对账工作台' } },
        { path: 'funds/staff-debt',        component: FundsStaffDebt, meta: { title: '员工欠款' } },
        { path: 'funds/cost-query',        component: FundsCost,      meta: { title: '库存成本查询', costMode: 'query' } },
        { path: 'funds/cost-summary',      component: FundsCost,      meta: { title: '库存成本汇总', costMode: 'summary' } },
        { path: 'funds/qty-cost',          component: FundsCost,      meta: { title: '数量成本价',   costMode: 'qty' } },
        { path: 'funds/cost-abnormal',     component: FundsCost,      meta: { title: '成本异常调整', costMode: 'abnormal' } },
        { path: 'funds/party-reconcile',   component: FundsPartyReconcile, meta: { title: '往来核销' } },

        /* v465（2026-10-11）：四新区（仓配管理 / 资金管理 / 数据报表 / 市场营销）的
           **占位页路由** —— 按 `pages.js::PLACEHOLDER_PAGES` 数据驱动批量挂载，
           全部指向共享骨架 `Placeholder.vue`（「开发中」卡，不写业务数据）。
           🔴 可见性的唯一真源在 `pages.js::PAGE_RULES`（**v472 起四区一律 `BOSS_ROLES + lock`**：
              开发期只给老板；此前是「`/funds/*` 窄名单、其余 BIZ_ROLES」），
              这里只负责路由可达 —— 两处都写是刻意的（与本仓 `/archive/*` 同一纪律：
              缺登记行 = 假入口，缺路由 = 假封锁）。
           🔴 某页落真身时：从 `PLACEHOLDER_PAGES` 移出 → 在 `PAGE_RULES` 写正式行 →
              这里换成真实组件（`pages.js` 合并循环会覆盖同键行，别两头都留）。
           ⚠️ `meta.area` 仅用于占位页副标题「XX · 规划能力」。 */
        /* v723（2026-10-28 阶段4/M3）：**29 条 /reports/* 改为配置驱动**。
           这一批原先全部指向占位骨架 `Placeholder.vue`（「开发中」卡），现已统一换成
           通用报表组件，由后端 `report_definitions` 里的 SQL 决定每页显示什么。

           🔴 `meta.reportName` 必须与 `report_definitions.name` 逐字一致（取数键）。
           🔴 未配定义的那几条会显示「这张报表还没有配数据口径」——**诚实的未配置态**，
              不是"加载失败"更不是"没数据"。这个区分是本轮的重点之一。
           ⚠️ 本批已从 `PLACEHOLDER_PAGES` 移出（否则会被占位页遮蔽：路由先者胜），
              `PAGE_RULES` 里的正式登记行由 `pages.js` 的 REPORT_PAGES 循环写入
              （module:'reports' + BOSS_ROLES + lock）。 */
        ...REPORT_PAGES.map(p => ({
          path: p.path.slice(1),                    // children 用相对路径：'/reports/x' → 'reports/x'
          component: ReportsGeneric,
          meta: { title: p.title, reportName: p.name }
        })),

        /* v725 报表设计器（只给老板；后端 _require_boss 是第二道） */
        {
          path: 'reports/builder',
          component: ReportBuilder,
          meta: { title: '报表设计器' }
        },

        ...PLACEHOLDER_PAGES.map(p => ({
          path: p.path.slice(1),                    // children 用相对路径：'/wh/inbound' → 'wh/inbound'
          component: Placeholder,
          meta: { title: p.title, area: p.area }
        }))
      ]
    }
  ]
})

/* ---------------------------------------------------------------------------
   v275（2026-09-25）路由级角色守卫
   ---------------------------------------------------------------------------
   起因：入口可以靠 `v-if` 藏起来，但**深链藏不住** —— 书签 / 浏览器历史 / 手敲 URL /
        别处贴过来的链接都能直接落在页面上。此前 `/zhoupu-import` 正是如此：主管看不到入口，
        手敲 `#/zhoupu-import` 却能把页面打开（点到"读取"才 403）。
        表现是"看起来权限做过了，其实没有" —— 属**假封锁**，比假入口更难发现。

   🔴 为什么要 async + `ensureRoleLoaded()`（这是本段唯一的技术难点）：
      `roleIn('')` 对**空串**是 fail-open（返回 true）—— 启动瞬间 `store.user.role` 就是空串，
      此刻若判 false 会把老板弹走（见 roles.js 注释）。所以守卫**不能**直接拿
      `store.user.role` 判，必须先"把未知消掉"：等一次 `loadPerms()`
      （幂等：同一租户只真发一次请求；Shell.onMounted 也调它，命中缓存不重发）。
      代价 = 深链首次进入多等一次权限往返；换来 = 空串不再自动等于"放行"。
      ⚠️ v296：这句话的适用面**收窄**了 —— `roleIn()` 现在只对"空串 = 未加载"放行，
      对**真未知角色**（非空、但不在 `ROLE_NAMES` 里，如租户自定义的 `库管`）改为**收紧**。
      于是本段多兜住一件事：自定义角色在它本该被拒的页上**真被拒**（此前借 fail-open 穿过
      所有 `roles` 门槛，既越权又造假入口）。

   🔴 `loadPerms()` 失败（网络抖动 / 401）⇒ **放行**。取舍明确：让一个终将被后端 403 的人
      多看一眼页面，远比把管理员挡在自己系统门外轻。本仓一贯纪律「拉不到 ≠ 没权限」，这里不破例。

   ❌ 这里**故意不拦模块级权限**（`store.canModule`）：那是面向菜单的优化，边界已在后端，
      未授权时页面自己会渲染常驻的无权限说明。按模块拦会把"接口抖一下"放大成"进不去页面"，
      收益不抵风险。因此守卫只拦 `roles` 白名单（v291 起由 `constants/pages.js` 统一提供）。

   v291（2026-09-27）变更：判据从"各页 `meta.roles`（当时只有 1 页填了）"换成
      **页面注册表全表**。故现在是**所有登记了 roles 的页面**都受保护，不再是一页。
      受影响页面清单见 `constants/pages.js::PAGE_RULES`（含 `/cron` `/connect` `/settings`
      `/archive` `/rebate` `/loss-accounting` 等 11 页）—— 老板原话：「不同角色登录进去后
      只能看到自己有权限的页面」。注意这只加了**入口与深链**的门禁，**没有收窄任何后端权限**：
      被拦的角色即使手改前端缓存，接口仍会按后端权限返回 403。

   v296（2026-09-27）两处变更：
     ① 守卫改调 `pageRoleAllowed(path, role, customRoles)` —— 多传一个"哪些角色被本租户
        真实改过权限"。**「让位」这件事只在 `pages.js::roleGateOpen` 里实现一次**，
        入口与守卫共用一个实现；否则会出现"侧栏按新规则放开了、守卫还按旧名单拦"
        = 把 v275 修好的**假封锁**重新造出来。
     ② 每次导航顺带发一个**不 await** 的权限版本比对（见下方注释），用于发现
        "权限被别的会话改过"。
--------------------------------------------------------------------------- */
async function ensureRoleLoaded() {
  if (store.user.role) return store.user.role
  try { await store.loadPerms() } catch (_) { /* 拉不到 ⇒ 维持空串，由 roleIn 按"未加载"放行 */ }
  return store.user.role
}

/** v291：本页是否受角色门禁保护（= 注册表里登记了非空 roles）。 */
function roleGuarded(path) {
  const r = ruleFor(path)
  return !!(r && Array.isArray(r.roles) && r.roles.length)
}

router.beforeEach(async (to) => {
  // P0-4：凭证已迁到 httpOnly cookie（erp_token），JS 读不到 ⇒ 改读后端同步下发的
  // 非 httpOnly 标记 cookie（hergent_auth）。它只表达"浏览器里有会话"，无鉴权价值，
  // 真正能不能进某页仍由后端 _auth + 本文件下方的角色门禁裁决。
  const token = auth.hasSession
  if (!token && to.path !== '/login') return '/login'
  if (token && to.path === '/login') return '/'

  /* 🔴 v855（W0/T16，§4.5）：**深链拦截**。只删 NAV 与路由会留下「侧栏看不见、
     手敲地址还能进」的假下线（§4.3 明令禁止）。判据读口径配置源，不另写名单；
     回落到 /workbench 并带 denied，Shell.vue 会弹中文说明并清掉 query。 */
  if (isOfflineReport(to.path)) {
    return { path: '/workbench', query: { denied: offlineReportName(to.path) + '（已下线）' } }
  }

  /* v291：判据来自页面注册表。**只有受保护的页面**才走这段并可能发权限请求
     （`ensureRoleLoaded` 幂等，同一租户只真发一次）—— 未登记的页面不进这里，
     所以"进站首次多等一次往返"只发生在受保护页面上，不影响登录后落工作台的速度。 */
  if (token) {
    /* v291：本次会话还没拉过权限（登录后 / F5 刷新后）⇒ **先等它回来再渲染**。
       不这样的话，Shell 的 24 处菜单会因为「角色未知 = fail-open」先**全显**、
       权限回来后**再收窄**（员工会看到「定时任务 / 设置」一闪而过，观感等同权限没做）。
       代价只有一次本来就要发的请求（`perms` 非空时这里直接跳过，页面内跳转零开销）。 */
    if (!store.perms) await ensureRoleLoaded()

    /* v296：「权限被别处改过」在这里被发现 —— **故意不 await**。
       它只是一个几十字节的版本号比对；一旦 await，每次点导航（含页面内跳转）都要多等
       一次往返，把"权限联动"变成手感税。不 await 的代价 = 变更从**下一次**导航起生效，
       而"下一次"通常就在几秒内（加上 Shell 的 60 秒轮询与切回标签页检查兜底）。
       `refreshPermsIfChanged` 内部有 20 秒节流 + 全静默（见 store/index.js），
       所以这里连错误分支都不用写。 */
    store.refreshPermsIfChanged().catch(() => {})

    if (roleGuarded(to.path) && !pageRoleAllowed(to.path, store.user.role, store.customRoles)) {
      /* 🔴 拒绝必须**看得见**：`return false` 会原地停住、页面一片空白（"死按钮"的变体，
         用户会以为自己点坏了）。带 `denied` 回到工作台，由 Shell.vue 弹说明并清掉 query
         （清掉是为了刷新 / 回退时不重复弹）。
         ⚠️ 回落到 `/workbench` 是安全的：它在注册表里是 core（roles:null）⇒ 不会再被拦，
            不存在"被拦后又落到另一个被拦页面"的循环。 */
      return { path: '/workbench',
               query: { denied: String((ruleFor(to.path) || {}).title || to.path) } }
    }
  }
  return true
})
