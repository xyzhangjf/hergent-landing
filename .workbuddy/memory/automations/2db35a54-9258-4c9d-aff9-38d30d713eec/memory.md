# 自动化：代码审查（2db35a54-9258-4c9d-aff9-38d30d713eec）

---

## ⚠️ 非审查记录：同日会话顺延（2026-10-05 · v377 预报汇总表「行选中/列选中」三轴选择，**已上线 + 已提交**）

> 🔴 **2026-10-05 11:1x 状态更新：v377 已上线并已受控提交**（`7fccebc` 代码 + `d7c2cf1` 文档）。
> 生产入口 `index-CHznNFH-.js` → **`index-DytyxoHe.js`**；`Forecast-DmByzzXg.js` md5 `5f217175…`
> 双侧一致。**下轮审查不要把 `Forecast.vue` 的 v377 段（`selAxis` / `onRowDown` / `onHeadDown` /
> `commitPendingEdit` / `rowBaseShown`）报成新问题** —— 它已过真机 A/B（AFTER 60/60）＋
> 「对已部署产物字节复跑同一探针 60/60」＋ 生效集差集（③ 回退风险 = 0）。
> 另：该次提交**同时**把 `Forecast.vue` 里 v331–v376「已上线未提交」的改动一并追进 HEAD
> （有意为之，理由写在 commit message 里），故 `git log` 里 v377 那一笔会显得很大。
> 其余文件的「已上线未提交」状态**未变** ⇒ 工作区依旧脏，勿据此误判。

本自动化当日 **02:00 的只读审查已正常产出**（见下方 2026-10-05 段，落 `docs/code-review/2026-10-05.md`）；
之后**同一天的人工会话继续推进**。本节只为避免下轮把「刚做的功能/刚修好的缺陷」当成新问题，**不是审查输出**。
详情见 `memory/2026-10-05.md` 的 **v377** 段、`topics/frontend-ui.md §v377`、
交付文档 `docs/UI-预报汇总表-行选中与列选中交付与验收-2026-10-05.md`。

- **主题（老板指令）**：给预报汇总表加「行选中 / 列选中」—— 点击非输入区选整行、竖向拖选多行、
  右键出行菜单；点表头选整列、横向拖选多列、表头/选中列右键出列菜单；并要求说明两轴**互斥/联动**、
  右键**触发区域与菜单项**、覆盖拖动起止/跨行跨列/**与单元格编辑输入态冲突**等边界。
  **只改 1 个文件**：`src/pages/Forecast.vue`（884,101 → 911,681 B）。
- **本轮闭环（下轮别再报为新问题）**：顺带修掉 4 个既有缺陷 —— ① `editColDescAt`/`colHeaderAt`
  **差一列**（右键「此列统计」报隔壁列、CSV/Markdown 表头整体错位）；② `ctxClear` 在加单/单价格
  **右键即崩**（`cross.units[ui]` 越界）+ 这两列复制/清空/粘贴静默无效；③ `selectedRows()` 在列轴下
  把整表当选中行（选一列 + 批量【应用】⇒ 静默改写整张表）；④ 表体右键落在选中列内仍走单元格菜单。
- **新增资产（下轮扫描时请归入「工具」而非「可疑脚本」）**：
  `.workbuddy/tools/v377-rowcol-axis-probe.mjs`（真机 A/B 17 相；AFTER **60/60**、BEFORE **59/59 +1 SKIP**）／
  `v377-ab-compare.mjs`（24 判别点全不同 + 4 护栏全同）。另有 `dist-v377/` 为本轮隔离构建产物。
- ⛔ **未上线**：前端一上线就带上本仓并行会话的在途改动（长期脏工作区）⇒ 须受控提交 +
  夹带判定（**比字节不比 chunk 名**）+ 零夹带核对。等老板一句「发」。
- **未做**：编辑网格**虚拟滚动**（3,234 个常驻 `<input>`）—— 与 v376 P0-2 同一根因，仍是「编辑网格卡」的真杠杆。
- 🔴 **本轮两条可复用教训（已固化进 `frontend-ui.md §v377`）**：
  ① **两个 dev server 并存会互踩 `node_modules/.vite`** ⇒ 同一依赖 3 个 hash ⇒ **双 Vue 运行时 ⇒ 页面整片空白、0 报错**，
  我一度误读成「旧构建没这功能」；判别证据 = `performance.getEntriesByType('resource')`；**A/B 一次只跑一个 server**。
  ② **进行/列轴前必须 `commitPendingEdit()`（先 commit 后 `preventDefault`）** ——
  否则原先聚焦的输入框不失焦、`change` 永不触发 ⇒ 刚改的那格**既不进撤销栈也不点亮「未保存」**（静默丢改动）。
- **号表**：v377 由本线实占 ⇒ **下轮从 v378 起**（`v374` 仍为空号，勿复用）。

---

## ⚠️ 非审查记录：同日会话顺延（2026-10-04 22:3x–23:0x · v376 预报汇总表整改，**10/11 已上线**）

本自动化当日 **02:00 的只读审查已正常产出**（见下方 2026-10-04 段，落 `docs/code-review/2026-10-04.md`）；
之后**同一天的人工会话继续推进**。本节只为避免下轮把「已修好 / 已上线」误报成新问题，**不是审查输出**。
详情见当日 `memory/2026-10-04.md` 的 **v376** 段、`topics/frontend-ui.md §v376`、`topics/version-history.md` 的 v376 行。

- **主题**：老板「按整改清单依次做吧」⇒ 落地 `docs/UI-预报汇总表-提升空间审核-2026-10-04.md` 的 **11 项**
  （P0-1 选中态对比度 3.49:1→**5.08:1**；P0-2 编辑网格渲染热路径 4 项；P1-1/2/3 可访问性；P2 删 10 条死 CSS）。
  只改 **2 个文件**：`src/pages/Forecast.vue` ＋ `src/styles/variables.css`（新增 `--p-ink` 令牌）。
- **本轮闭环（下轮别再报为新问题）**：P0-1 / P1-1 / P1-2 / P1-3 / P2 **以及 P0-2 的前 3 项** —— 共 10 项**已在生产**
  （随另一会话 2026-10-04 **22:45** 的整包批次上线，属**知情携带**）。
- ⛔ **唯一未上线**：P0-2 第 4 项（`rowSumArr`/`rowSumOf` 行合计缓存，Forecast 分块 **+214 B**）。
  **用户不可感知**；无人值守下默认**不发**，待老板一句「发」再走 `hergent-frontend-deploy-verify`。
- 🔴 **未达判据的诚实交代**：P0-2 只做到 **−27.6%/−30.0%**（判据 ≥60%）。栈采样证明 **92.1% 仍来自 `rowSum`**，
  根因是 **3,234 个 `<input>` 全量常驻、不虚拟滚动** ⇒ 真杠杆是**虚拟滚动 / 行级组件化**，
  **不是继续加缓存**。下轮若见「编辑网格卡」相关报障，先看这条，别重复做微观缓存。
- 🔴 **本轮最贵的一课（两条，已在 `frontend-ui.md §v376` 固化）**：
  ① **判「线上有没有某特征」必须先定位所属 chunk** —— 我拿入口 `index-*.js` 搜业务串恒 **0 命中**，
  据此写出「未上线」的**完全相反结论**（**与 v367 已记的 `cssCodeSplit` 坑同源，在 JS 侧复发**）；
  ② **判夹带比字节不比文件名** —— 两构建**文件名差 31 个、真实内容变化只有 1 个**（纯 hash 级联）。
- **号表**：v376 由本线实占；`v374` 已成**空号**（原为另一会话预留、其实际改用 v375）⇒ **下轮从 v377 起**。
- **新增《验证资产》（下轮扫描时请归入「工具」而非「可疑脚本」）**：
  `.workbuddy/tools/v376-grid-a11y-probe.mjs`（真机 A/B **32/32**）／`v376-grid-fingerprint.mjs`（网格指纹逐字节一致）／
  `v376-diff-test-gen.py` + `v376-diff-test.mjs`（差分单测 **12,803 断言 / 0 失败**）。另有 `dist-v376/` 为本轮隔离构建产物。

---

## ⚠️ 非审查记录：同日会话顺延（2026-10-02 16:4x–17:1x · v362 实施并上线）

本自动化当日 **02:00 的只读审查已正常产出**（见下方 2026-10-02 段，落 `docs/code-review/2026-10-02.md`）；
之后**同一天的人工会话继续推进**并**已部署上线**（v361 之后同一日第二次）。
本节只为避免下轮把「已修好/已上线」误报成新问题，**不是审查输出**。详情见当日 `memory/2026-10-02.md` 的 **v362** 段、
`topics/frontend-ui.md §v362` 与 `topics/version-history.md` 的 v362 行。

- **主题（老板报障，两条一次修）**：① 深色模式下通知条**背景仍为白色**、未跟随系统主题，并要求**全站排查**同类；
  ② 长文案通知条**自动关闭太快** ⇒ 改为**不自动关闭**、**点外部关闭**、**加关闭按钮**。
- **先定性（下轮别再当 Modal 找）**：老板说的「弹窗」是**全局通知条 toast**，链路 `_zhoupu_empty_reason` →
  `HTTPException(400)` → `modules.js` 抛 `Error(d.detail)` → `Forecast.vue::zhoupuGen` catch → `store.toast(msg,'err')` → `App.vue`。
  **6 个真 Modal 全无此病**（都已用 `background:var(--bg)`）。
- **根因两族（下轮别只修一族）**：
  - **(甲)** `App.vue` 渲染 `:class="store.ui.toast.type"`，全站实际传 `err/ok/warn`（217/154/150 次），
    CSS 只定义了 `.toast.error/.toast.success` ⇒ **语义色全不生效**；基类 `.toast{background:var(--t1);color:var(--bg)}`
    是**反色**写法 ⇒ **深色下 `--t1=#f5f5f7` ⇒ 整条变白块**（浅色下看不出问题，故长期潜伏）。`.upd-tip` 同族同病。
  - **(乙)** **28 个 CSS 自定义属性「被 var() 引用但全站从未定义」** ⇒ 有 fallback 的静默回落硬编码浅色、无 fallback 的整条声明被丢弃 ⇒ **零报错**。
- **本轮闭环（下轮别再报为新问题）**：`variables.css` 加 toast 令牌 ＋ **13 个兼容别名**补齐幽灵变量；
  `store/index.js` toast 改**栈式**（`ui.toasts[]` / `TOAST_MAX=3` / **`STICKY_LEN=60` ⇒ 长文案不自动关** / 新增 `dismissToast` / id 换序号）；
  `App.vue` 重写通知区（`.notif-dock` ＋ `TransitionGroup` ＋ 实色 `.toast` ＋ `.toast-x` ＋ **捕获阶段**外部点击关闭 ＋ Esc ＋ 两套类型命名都吃）。
  **全站共改 12 个文件**（最大户 `AiOps.vue` 11 处、`ZhoupuImport.vue` 整页脱令牌）。
- **新增《验证资产》（下轮扫描时请归入「工具」而非「可疑脚本」）**：
  `.workbuddy/tools/v362-toast-logic.mjs`（**17/17** 正例 ＋ **5/5** 反例，真跑 `src/store/index.js`）／
  `v362-theme-probe.mjs`（渲染正例 ✅ vs 旧包独测反例 🔴 亮度 245.7 白块）／
  `v362-toast-e2e-live.mjs`（**打生产真 store，11/11**）／ `v362-toast-shot.mjs`（改前改后截图）。
- **🔴 可复用技法**：`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('app')`
  ⇒ **不打桩、不登录**即可在生产真机驱动真实业务逻辑（Vue3 把 app 挂在 mount 容器上）。
- **🔴 本轮探针自身两个坑**：① 触发 `store.toast()` 后**必须等一拍**再读 DOM，否则读到空 DOM 会**假红**（我据此误判过一次）；
  ② 在**旧包上跑真交互**时 CDP `send()` 会等一个永不返回的回执 ⇒ **脚本静默挂死 3 分半**，反例应改走**确定性产物判据**。
- **已上线**：前端 `hergent.cn` 2026-10-02 16:55。入口 `index-DtmT2gg4.js` md5 **`4b3d8a97…`**、
  全局 CSS `index-Cmtpn6k_.css` md5 **`6dde75bf…`**、`index.html` md5 **`48dfa57f…`**（旧 `c960a540…`）；
  **三向一致**（本地 dist == 线上文件系统 == 公网 curl）；assets **56→56**、逻辑名集合逐项一致 ⇒ **零夹带**；
  `rsync` **不带 `--delete`**（线上顶层有 `backups/` ＋ 21 个 `index.html.bak-*`）；
  回滚锚点 `index.html.bak-v362-pre-20261002-165526` ＋ `/root/backup_v362_20261002/`。
  终态见 `topics/version-history.md` v362 行。**未提交**（按惯例）。**号表推进：下轮从 v363 起。**

---

## 最近执行：2026-10-13
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-11 02:00→10-13 02:00，覆盖 v445–v485 全量（约 40 提交）—— 资金域(funds 前后端)、仓配 wh 模块、进销存拆页(v449)、列表排序三连(v470/v473/v477/v478)、权限页(v472–v479)、副驾(v482/v483/v486)。
- 结果：高 0 / 中 0 新增 / 低 2 新增（L6 原生 confirm 随 wh 模块扩张约 18 处；funds_db LIMIT/OFFSET f-string 但被 int() 双击拦截非活漏洞）。
- 上一轮(10-11)报的 中-1(InvSaleList.vue:329 退单列表空)/中-2(sales.py:567-569 同商品多行少算) **均未修** → 转历史遗留·第2轮；低-1(L6) 反而扩大。本轮闭环 0 项。
- 资金域安全基线合格：每租户独立 .db + `_tid` fail-closed 403 + `/api/funds`→funds 能力闸门(全 3 层)；无裸 except/print。v473 offset/sort 已正确落地(sales.py:400 + 白名单 + 占位符)。RoleAvatar 保留兜底无空头像。
- 未提交：前端 3 src 文件(CopilotDrawer/useCardTrigger/md.js = v486 WIP，逐行复核无缺陷)；后端无 M 跟踪文件(仅未跟踪 tools/tests)。
- UI规范：inventory/new 零硬编码色；wh 仅 #fff 选中态(合法)；偏离= L6 扩张 + H3 v-html残留 + H4 内联svg。
- 报告落盘：docs/code-review/2026-10-13.md（目录 21 份 ≤30，无需清理）。

## 最近执行：2026-10-14
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-13 02:00→10-14 02:00。前端 hergent-cn-v2/src 33 文件 mtime 变动，全部已提交（v493 图表补齐/客户销额排行 + ChartHbar 名称列修复；v494 毛利空态两档；v496 进销存列表统一规范+经营工作台重组+侧栏去重+QuickRangeChips/useQuickRange 新共用件；v497 侧栏重复入口删除）。后端 hergent-erp/server：v495 internal_ai.py（副驾执行闭环，已部署）、v497 erp_db.py P0（get_profit_report status 过滤空转+收入改实际成交金额，已部署重启）、v498（sales.py/erp_db.py/psi.py 状态页签计数，未提交）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。v493–v497 这批代码文档化充分、逻辑自洽，逐项核对无空引用/裸吞错/注入面/新硬编码色/裸 v-html。
- 上一轮(10-13)报的 中-1(退货列表空)/中-2(同商品多行少算)/低-1(L6) **均未修** → 升第3轮（中-1 仍列注入 MEMORY「待修·未动」；v496 注释明言「业务逻辑零改动」故未触及退货逻辑）。本轮闭环 0 项。
- 历史遗留未修 9 项（中 2 / 低 7）：中-1、中-2、L6(本轮再 +3 处原生 confirm：InvPurchaseList.vue:940/1329、InvTransferList.vue:414)、H1/H2/H3/H4/L5/L7。L6 持续扩张。
- 未提交代码：后端 v498 三文件（sales.py/erp_db.py/psi.py），逻辑已逐行复核正确（计数忽略当前状态、保留其余筛选；白名单+参数化无注入），但「已写未提交」，上线前须受控提交。前端 src 全已提交；根目录 erp/ 脚本窗口内无改动。
- UI 规范：新增合规；WeatherWidget 硬编码趋势色属用户明确豁免，非新增偏离。
- 正向：v497 P0 毛利报表口径修复已部署（备份 backups/erp_db.py.before-v497-20261014-001812.py），收口 v493 暴露的「毛利在生产无数据基础」根因。
- 报告落盘：docs/code-review/2026-10-14.md（目录 22 份 ≤30，无需清理）。

## 最近执行：2026-10-17
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-16 02:00→10-17 02:00。前端 hergent-cn-v2/src 9 文件（v515–v524：侧栏去重/P1-1 岗位分权/v518 回读校验/副驾消息体验）；后端 hergent-erp/server 10 .py（v525–v532：P1-2 多级审批流引擎 + P1-1 第二期销售员行级隔离 + 对账工作台取数 + 批次追溯修复 + 销售/调拨批量操作 + sale_order_reject 三宗罪修复）。
- 结果：高 1 / 中 0 / 低 3（新增）。
  - **高-new**：审批流 schema（`approval_flows` 表 + 四表 `approval_node`/`approval_chain`/`reject_reason` 列）仅由一次性工具 `tools/v525-approval-schema.py` 落地，**未进 `init_db` 的 `_safe_migrate` 自修复路径**；且 `auditor_id`/`audit_time` 在 sale/transfer/return 三表全仓无迁移（工具 COLS 也漏）→ 现有/新建租户库审批流必 500。判据：`grep _safe_migrate|approval*` 零命中。修复=折叠进 `init_db` 的 `_safe_migrate`（建表+四表补 5 列+种默认链）。
  - 低-new-1：EmployeeArchive.vue:366-410 回读校验对用户「清空字段」误报「保存未生效」（后端 `d[k]!=''` 语义，memory 已记遗留）。
  - 低-new-2：CopilotDrawer.vue:46-49/231/239 新增内联 `<svg>` + token 兜底 hex（与文件既有内联 svg 同族）。
  - 低-new-3：routers/approvals.py 审批端点仅 `_auth` 未挂 `inventory` 能力闸门（与 /api/psi 守卫不同源）。
- 历史遗留未修 8 项（中 1 / 低 7）：中-2、L6、H1、H2、H3、H4、L5、L7。本轮闭环 0 项；但主动修 v530/v531/v532b 既有真实缺陷（非闭环统计项，已在报告第三节注明）。
- 未提交：前端/后端产品源码全已提交（后端本地领先 origin 17 未推送）；工作树无未提交 tracked 改动；未跟踪 53 项均为 tools/tests（排除）。
- UI 规范：新增件合规；仅 L-new-2 轻微偏离。
- 报告落盘：docs/code-review/2026-10-17.md（目录 25 份 ≤30，无需清理）。

## 最近执行：2026-10-18
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-17 02:00→10-18 02:00。前端 hergent-cn-v2/src 27 提交（v533–v559：Forecast 拆分 F0–F5 + 对话框收敛 v539/v540 + Skeleton/EmptyState/死文件/CSS变量/图标收敛 v541–v545 + 促销ROI新页 v536/v537）；后端 hergent-erp/server 9 提交（v532c–v537：BI口径修复 soi.amount + 库存周转端点补注册 + 促销ROI重建 + 预警外发 + 副驾指标）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。逐项静态复核：抽离子组件均 import Icon（v557 未复发）、AllocPanel 自带 scoped 样式且 emit 回写（v558/v559 未复发）、Forecast.vue 零孤儿样式；17 个「未定义 CSS 变量」全为 fallback/JS注入/注释，无真幽灵变量；死文件 InvPurchaseSettle 零悬空引用；promotion-impact/inventory-turnover 均参数化薄转发；PromoRoi.vue 有 try/catch、无 v-html；窗口 .vue 零新增硬编码 #hex。
- 本轮闭环 6 项：① 促销ROI恒500→v536重建 ② 库存周转恒404→v534补注册 ③ 对账 s.head.map 漏await→v533 ④ BI虚增1241.8%→v534 ⑤ 抽离漏import Icon→v557 ⑥ 样式作用域回归→v558。
- 历史遗留未修 12 项（1高/1中/10低）：审批schema未进 _safe_migrate(高·第2轮)、同商品多行重复扣减(中·多轮)、L6原生confirm扩张(H1/H2/H3/H4/L5/L7 多轮)、EmployeeArchive回读误报/CopilotDrawer内联svg/approvals未挂inventory闸门(低·第2轮)。本轮均未触动。
- 未提交：前端/后端产品源码 tracked 工作树均干净（窗口提交完整）；未跟踪仅 tools/tests/prompts（排除）。
- UI 规范：新增件合规，零新增硬编码色/内联svg/v-html 偏离；仅历史遗留 CopilotDrawer/BidRadar/WeatherWidget。
- 报告落盘：docs/code-review/2026-10-18.md（目录 26 份 ≤30，无需清理）。

## 最近执行：2026-10-19
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-18 02:00→10-19 02:00。前端 hergent-cn-v2/src 16 文件 +2749/−707（v560–v607：报单页抽离 KbdHelp/PeriodOps/SprintChip + 6 个 composable + Forecast.vue 大改 + 品牌筛选修复 v607 + Excel化/拖动填充/密度·分页·全屏 + main.js 注册 v-focus 指令与构建号）；后端窗口内仅 erp_db.py 被触碰但内容 == HEAD，无实质改动。
- 结果：高 0 / 中 0 / 低 1（新增）。低-新-1 = main.js:71 `window.__HG_BUILD__='v607'` 硬编码构建号（注释自承每次发版须手动改，漏改致版本核对失效；建议 Vite define/CI 注入）。全量 diff 风险扫描（v-html/内联svg/硬编码色/window.confirm/裸except/.catch吞错/JSON.parse无try/print）零命中；v607 品牌筛选修复正确（rowVisible+rowBaseShown 共用 brandSelSet）；新组件/ composable 均 try/catch+本地兜底；全部 CSS 变量/图标名/api 符号经核验存在。
- 本轮闭环 0 项（v560–v607 为功能批次，未修往期项）。历史遗留未修 12 项（1高/1中/10低），本轮均未触碰、轮次 +1（高·第3轮 / 中·多轮 / 3 个低·第3轮 / 其余低·多轮）。
- 未提交：前端 src 干净、后端 tracked 干净且本地领先 origin 已归零（10-17 时 17 未推送已同步）；仅未跟踪 tools/tests/prompts（排除）。
- UI 规范：新增件合规，零新增硬编码色/内联svg/v-html 偏离；forecast-modal.css 壳层类全局化且依赖 CSS 变量全部已定义。
- 报告落盘：docs/code-review/2026-10-19.md（目录 27 份 ≤30，无需清理）。

## 最近执行：2026-10-20
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-19 02:00→10-20 02:00。前端 hergent-cn-v2/src 9 文件（+1482/−331，v608–v628：副驾卡协议对齐 v622–v627 / 报单页批量操作 v615–v618 / 周期筛选 v616 / Modal z-index·SprintChip attrs·ViewSeg·侧栏备案号）；后端 hergent-erp/server 4 文件（+505/−4，v612–v627：本期清单同步 _sync_period_product_list / 品牌&勾选行批量设到货周期 / bulk-upsert 回 id）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。跨窗口全量风险扫描（window.confirm / 内联 svg / 硬编码 #hex / 裸 except / print / eval / SQL 注入 / 新 v-html / fire-and-forget .catch / 未定义符号）零命中；后端新增接口均参数化 + _auth + 显式 400；符号 normalize_arrival_days / log_product_changes / forecast_period_scope_sql / fr.normalize_qty / rowCycle / parseArrivalDays / getRoleMeta 接线全部核验存在。
- 本轮闭环 0 项（功能批次，未修往期项）。随功能批次修掉的潜在缺陷（非往期清单项，不计入闭环）：v616 rowFilterPass 统一筛选口径消除 v607 根因；v625/v626/v627 修首问丢卡/冒充角色/关键词硬补卡；v622 滚动还原；v624 :deep；Modal z-index token。
- 历史遗留未修 13 项（1 高 / 1 中 / 11 低）：高=审批 schema 未进 _safe_migrate(第4轮)；中=同商品多行重复扣减(sales.py:578-589)；低=L6/H1/H2/H3/H4/L5/L7/EmployeeArchive回读/CopilotDrawer内联svg/approvals未挂inventory闸门(各多轮) + main.js:71 构建号硬编码(第2轮)。本轮均未触动。
- 未提交产品源码：无（前后端 tracked 工作树均干净，改动已随 v608–v628 / v612–v627 全部提交）；仅未跟踪 tools/tests/docs/static（排除）。
- UI 规范：新增件合规（<Icon> 线性图标、主题令牌、v-html 仅走已转义 renderMd、无新增硬编码色/内联svg/原生confirm）。
- 报告落盘：docs/code-review/2026-10-20.md（目录 28 份 ≤30，无需清理）。

## 最近执行：2026-10-21
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-20 02:00→10-21 02:00。已提交 v629-v632+v623b（冲刺看板按钮/改单态渲染/缩放条并入行尾/主管改单误报/ICP备案footer）；未提交在途 4 文件（CopilotDrawer.vue+349 v634/v636/v637/v639、Forecast.vue v633、store/index.js v637、main.js v639 构建号）；后端 tracked 干净。
- 结果：高 1 / 中 0 / 低 1（新增）。高=v639「消息级搜索」前后端契约不匹配（前端 CopilotDrawer.vue:1554 读 `d.msgs`、后端 ai_assist.py:506-537 只回 `d.hits`，模板要的 idx/pre/hit/post/created_at/role 后端一律无 ⇒ 搜索恒空、无法跳气泡；同文件 onHistSearch:1505 正确读 `d.hits` 证明写错）。低=CopilotDrawer .cp-doc-chip 硬编码 rgba(255,255,255,*) + 本轮 +3 内联 svg（user 气泡内可接受 / 历史同族）。
- 本轮闭环 0 项；历史遗留未修 13 项（1高/1中/11低）轮次+1（高·第5轮、构建号·第3轮），均未触。
- 未提交：前端 4 文件在途（v633-v639）；后端 tracked 干净，仅未跟踪 tools/tests/docs。
- 报告落盘：docs/code-review/2026-10-21.md（目录 29 份 ≤30，无需清理）。

## 最近执行：2026-10-22
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-21 02:00→10-22 02:00。前端 hergent-cn-v2/src 13 文件（+568/−109，v633/v651/v652：消息搜索重写 + 撤权限横幅 + 视口高度 + 工作台/仓库微调），全部未提交；后端 hergent-erp/server 零改动（仅未跟踪 tools/tests）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描（v-html/window.confirm/JSON.parse/<svg/d.msgs/d.hits/rgba/#hex/.catch）命中均属历史项：d.msgs 仍在 CopilotDrawer.vue:1570（H-B 第6轮）、.cp-doc-chip rgba 本轮 diff 新增（L12 第2轮）。router.replace().catch 为 Vue 推荐守卫写法，不计。
- 历史遗留未修 15 项（2 高 / 1 中 / 12 低）：H-A 审批 schema 未进 _safe_migrate（第6轮，grep 复核 db/erp_db.py 零命中）、H-B 消息搜索 d.msgs↔d.hits（第6轮，10-21 v639 转历史）、M-A 同商品多行重复扣减、L1–L12（H1/H2/H3/H4/L5/L6/L7/L8/L9/L10/L11-build号 v652/L12-cp-doc-chip）。本轮闭环 0 项。
- 未提交：前端 13 src 全在途（仅比赛 BP 转 PDF 提交 6490a01 落地，非产品码）；后端 tracked 干净。
- UI 规范：新增件合规（<Icon>/主题令牌/无新 v-html/confirm），仅 L12 白底 rgba 回潮。
- 报告落盘：docs/code-review/2026-10-22.md（目录 30 份 = 上限，无需删除）。

## 最近执行：2026-10-23
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-22 02:00→10-23 02:00。前端 hergent-cn-v2/src 窗口内 **0 文件** mtime 变动；后端 hergent-erp/server 窗口内 **0 个 .py** 改动（git log 该窗口为空、tracked 干净）。属「无新增代码改动」日。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描命中全落历史清单，无新命中；13 个在途前端文件字节级与 10-22 持平。
- 历史遗留未修 15 项（2 高 / 1 中 / 12 低），轮次整体 +1：H-A 审批 schema 未进 _safe_migrate（第7轮，grep 复核 erp_db.py 仍零命中 approval_flows/approval_node/approval_chain/reject_reason）、H-B 消息搜索 d.msgs↔d.hits（第3轮，CopilotDrawer.vue:1570 仍读 d.msgs）、M-A 同商品多行重复扣减（sales.py:589-591 / purchases.py:1499-1500）。本轮闭环 0 项。
- 未提交：前端 13 src 全在途（与 10-22 同集，字节未变）；后端 tracked 干净、仅未跟踪 tools/tests。
- UI 规范：无新增代码故状态持平；仅历史偏离 L4/L9/L11/L12。
- 报告落盘：docs/code-review/2026-10-23.md（目录 30 份，已删最旧 2026-09-22.md）。

## 最近执行：2026-10-24
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份），未部署/重启，无 git 写操作（git status/log/find 仅读）。
- 范围：窗口 10-23 02:00→10-24 02:00。前端 hergent-cn-v2/src **0 文件** mtime 变动；后端 hergent-erp/server **0 个 .py** 改动（git log 窗口空、tracked 干净）；根目录 erp/ 与脚本无变动。属「无新增代码改动」日。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描命中全落历史清单，无新命中；13 个在途前端文件 mtime 全为 2026-10-21（字节级与 10-23 持平）。
- 关键复核：H-A 路径校正为 `server/erp_db.py`（非 `server/db/`），四审批表 grep 零命中 ⇒ 第8轮仍成立；H-B `CopilotDrawer.vue:1570` 仍读 `d.msgs`、`:1521` 读 `d.hits` ⇒ 第4轮仍成立；M-A `sales.py:589-591`/`purchases.py:1499-1500` 仍重复扣减 ⇒ 多轮仍成立。
- 历史遗留未修 15 项（2 高 / 1 中 / 12 低），轮次整体 +1（H-A 第8轮 / H-B 第4轮 / L8-L10 第8轮 / L11 第6轮 / L12 第4轮 / L1-L7·M-A 多轮）。本轮闭环 0 项。
- 未提交：前端 13 src 全在途（均 10-21 mtime）；后端 tracked 干净、仅未跟踪 tools/tests/prompts/static。
- UI 规范：无新增代码故状态持平；仅历史偏离 L4/L9/L11/L12。
- 报告落盘：docs/code-review/2026-10-24.md（目录 30 份，删最旧 2026-09-22-fix-result.md）。

## 最近执行：2026-10-26
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份：删 2026-09-24.md），未部署/重启，无 git 写操作（git status/log/show/diff 仅读）。
- 范围：窗口 10-25 02:00→10-26 02:00。前端 hergent-cn-v2/src **0 文件** mtime 改动（13 在途 src 文件 mtime 仍 2026-10-21）；后端 hergent-erp/server 4 提交（4079054 fix(prompt) reply_protocol.py 剔除被禁写法引用 / 6ab22a8 fix(ops) check_backup_alive.py 恢复 --test/--dry-run + hermes 兜底 / a2ac191 + 942b160 chore(sync) 回灌 45 工具 + 36 业务文件，+4148/−603）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描命中全落历史清单，无新命中；2 个实质修复逐行复核无新引入缺陷（check_backup_alive.py n_oss 已初始化；reply_protocol.py 纯注释搬迁）。
- 本轮闭环 1 项（已知运营缺口，非往期清单项）：check_backup_alive.py 在 10-21 重写时丢失的 --test/--dry-run + 告警兜底，于 6ab22a8 恢复（v666 工作记忆记录的缺口）。
- 关键复核：H-A server/erp_db.py grep 四审批表仍零命中（第10轮）；H-B CopilotDrawer.vue:1570 d.msgs / :1521 d.hits（第6轮）；M-A sales.py:589-591/purchases.py:1499-1500 仍重复扣减；L5 位置迁 routers/rebate_settlement.py:155-156（原 domain/，缺键3 仍存）；L10 approvals.py:25 仅 _auth；L11 main.js:69 v652。
- 历史遗留未修 15 项（2 高 / 1 中 / 12 低），轮次整体 +1。本轮闭环 0 项（往期清单项未触）。
- 未提交：前端 13 src 全在途（均 10-21 mtime）；后端 tracked 干净、仅未跟踪 tools/tests/docs/static。
- UI 规范：无新增代码故状态持平；仅历史偏离 L2/L3/L4/L12。
- 回灌入库属「生产已部署但 git 里没有」类别，已在 docs/prod-inspection/2026-10-25.md(07:53) 覆盖，本任务不重复展开。
- 报告落盘：docs/code-review/2026-10-26.md（目录 31→30，删最旧 2026-09-24.md）。

## 最近执行：2026-10-28
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份：删 2026-09-26-fix.md），未部署/重启，无 git 写操作（git status/log/find 仅读）。
- 范围：窗口 10-27 02:00→10-28 02:00。前端 hergent-cn-v2/src **0 文件** mtime 变动；后端 hergent-erp/server **0 个 .py** 改动（git log 窗口空、tracked 干净）；根目录 erp/ 与脚本 0 改动。属「无新增代码改动」日。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描命中全落历史清单，无新命中；13 个在途前端文件 mtime 全为 2026-10-21（字节级与 10-27 持平）。
- 关键复核（grep 确认仍存活）：H-A server/erp_db.py 四审批表仍 0 命中（第12轮）；H-B CopilotDrawer.vue:1570 d.msgs / :1521 d.hits（第8轮）；M-A db/queries/sales.py:589-591 / purchases.py:1498-1500 仍行级 delivered−商品级 returned 错配；L5 rebate_settlement.py:47/155 缺键3；L10 approvals.py:25 仅 _auth；L11 main.js:69 v652；L12 CopilotDrawer.vue:3899 cp-doc-chip rgba；H3:203 v-html；H4 BidRadar.vue:5/:66 内联 svg；L6/L7 同族。
- 历史遗留未修 11 项（2 高 / 1 中 / 8 低），轮次整体 +1。本轮闭环 0 项（无代码变更无从修起）。
- 未提交：前端 13 src 全在途（均 10-21 mtime）；后端 tracked 干净、仅未跟踪 tools/static/prompts（前端 HEAD 868b2bc 为 competitions PDF、非产品码）。
- UI 规范：无新增 UI 代码故状态持平；仅历史偏离 H4/L12（气泡内可接受）/H3。
- 报告落盘：docs/code-review/2026-10-28.md（目录 31→30，删最旧 2026-09-26-fix.md）。

## 最近执行：2026-10-29
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份：删 2026-09-26.md），未部署/重启，无 git 写操作（git status/diff/log/find 仅读）。
- 范围：窗口 10-28 02:00→10-29 02:00。大批次：报表平台化（v720 数据健康 / v723 报表执行器 / v725 设计器 / v726 图表化）+ 资金账户 CRUD 硬化（v721）；前端 11 src 窗口内 mtime 变动（含 3 个新报表页）+ 后端 3 跟踪 M（funds_db/funds/server）+ 一批未跟踪新文件（report_engine/data_health/migrations 0001-0010）+ 7 个回写提交（finance/sales/inventory/erp_db/voucher 同步 + v716/v717/v719）。
- 结果：高 0 / 中 0 / 低 1（新增，无害）。低-新-1 = GenericReport.vue:598-602 路由守卫 `if (route.meta.reportName !== name.value) return` 恒为假（name 是 computed 已反映新路由），「同报表不重载」意图从未生效，但实际每次路由变动都重载、符合预期、无功能影响。
- 关键复核：报表执行器六层防护齐备（只读连接/单语句/关键字黑名单/敏感表禁访/参数绑定/行数上限+超时），写接口再叠 _require_boss+试跑+审计；v721 资金账户重名/改名/删除引用闸均参数化 fail-closed；finance.py/sales.py 的 f-string SQL 的 `{w}`/`{group_by}` 均白名单/硬编码（group_by 由 trend_days 推导为三种固定表达式），无注入。DataHealth/GenericReport/ReportBuilder 全部边界（未配置≠没数据/截断须明示/合计来自后端）处理到位。
- 历史遗留未修 11 项（2 高 / 1 中 / 8 低），轮次整体 +1：H-A 审批 schema 未进 _safe_migrate（第13轮，db/queries/approvals.py 仍无 CREATE TABLE）、H-B CopilotDrawer.vue:1570 d.msgs/:1521 d.hits（第9轮）、M-A sales.py:729-731 同商品多行重复扣减（多轮）、H3/H4/L5/L6/L7/L10/L11/L12（L6 已大幅收窄至 Settings.vue 5 处原生 confirm 未 import 全局 wrapper；L11 构建号值已维护为 v663）。本轮闭环 0 项（窗口为功能批次，未修往期项）。
- 未提交：前端 22 src M（11 本窗口报表/资金/图表批次 + 约 11 更早会话遗留：Forecast/CopilotDrawer/AiHub/Dashboard/EmployeeArchive/Rebate/WarehouseArchive/Workbench/InvFlowConfig 等）；后端 3 跟踪 M（funds 三件）+ 未跟踪产品码（report_engine/data_health/migrations/patches/0001-0010/voucher_engine 等）须纳入版本控制；tools/docs/static 排除。
- UI 规范：本窗口新增件全合规（主题令牌/<Icon>/无新 v-html/confirm）；仅历史偏离 H4/L12/L11。
- 报告落盘：docs/code-review/2026-10-29.md（目录 31→30，删最旧 2026-09-26.md）。

## 最近执行：2026-10-30
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份：删 2026-09-27.md），未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-29 02:00→10-30 02:00。前端 9 文件 mtime+提交（4 提交：仓配闭环前端/往来核销页/数据健康卡/库存金额列）；后端 22 文件（8 提交：库存内核余额表/往来账本/数据健康 S3 卡/拣货波次写操作/部署修复）。核心新增：party_ledger.py/reserve.py/stock_ledger.py/data_health.py/locations.py + patches 0011-0014（inventory_balance/party_ledger/stock_reservations/wh_locations）。
- 结果：高 0 / 中 0 / 低 1（新增，无害）。低-新-1 = FundsPartyReconcile.vue:183/232/235/257/260 原生 `alert()` ×5（原生对话框 L6 同族，新文件孤岛；兄弟新页面零 alert；全仓 alert( 仅 9 处分布于 printable.js/ReportBuilder.vue/本文件）。
- 关键核验（避免误报）：party_ledger 在签收/入库/收款/核销/预收 5 路径**全部**带符号写入（finance.py:381/433/1028/1035 + sales.py:457 + purchases.py:825），运行余额闭环——初判「核销/收款未入账本」为误报已排除；data_health.py 用只读连接+硬编码 SQL 无注入；patches 0011-0014 经 runner glob 自动发现且幂等（不导入真实数据）；新 router 全 `_auth`、server.py 已 include 三新路由（1267/1300/1301）。
- 历史遗留未修 11 项（2 高 / 1 中 / 8 低），轮次整体 +1：H-A 审批 schema 未进 _safe_migrate（第14轮，approval_flows 在 erp_db.py 仍零命中）、H-B CopilotDrawer.vue:1570 d.msgs/:1521 d.hits（第10轮）、M-A sales.py:751 ret_map.get 商品级（多轮）、H3/H4/L5/L6/L7/L10/L11/L12（多轮）。本轮闭环 0 项（WMS/账本批次为增量，未触遗留点）。
- 未提交：前端 9 窗口文件已随 4 提交入库；工作树仍约 32 tracked M（更早会话在途：CopilotDrawer/Shell/Forecast/AiHub/Dashboard/Rebate/Workbench 等）；后端 3 tracked M（sales.py/funds_db.py/funds.py = 10-29 资金批次）+ 未跟踪 tools/tests/docs/patches。
- UI 规范：新增件合规（<Icon>/主题令牌/无新 v-html/confirm）；仅低-新-1 alert 偏离（L6 同族）。
- 报告落盘：docs/code-review/2026-10-30.md（目录 31→30，删最旧 2026-09-27.md）。

## 最近执行：2026-10-31
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份：删 2026-09-28.md），未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-30 02:00→10-31 02:00。前端 hergent-cn-v2/src 仅 2 文件 mtime 变动（main.js 22:07 构建号 v632→v670、Forecast.vue 22:06 重新保存）；后端 hergent-erp/server 窗内 0 个 .py/.js 改动（git log 窗口空、tracked 干净）；根目录 erp/ 0 改动。属轻量本地打磨日，无新提交/无新功能落库。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。窗内 diff 全量风险正则扫描（v-html 非 renderMd 路径 / window.confirm|alert( / JSON.parse 无 try / innerHTML / console / print / 硬编码 #hex / 内联 svg / 裸 except）零命中；Forecast.vue 新增列筛选(668-708)+表尾合计(483-503, 均 ||0 兜底)+COL_DEFAULTS(512)+footMissing(503) 全主题令牌、无新硬编码色/svg/吞错。
- 历史遗留未修 11 项（2 高 / 1 中 / 8 低），轮次整体 +1：H-A 审批 schema 未进 _safe_migrate（第15轮，erp_db.py 四审批表仍 0 命中）、H-B CopilotDrawer.vue:1570 d.msgs/:1521 d.hits（第11轮）、M-A sales.py:751 ret_map.get 商品级（多轮）、H3/H4/L5/L6/L7/L10/L11/L12（多轮；L7 文件已迁 src/components/rebate/ 但 :274 静默 catch 仍在、L11 值已手动维护为 v670）。本轮闭环 0 项（窗内仅构建号+重存，未触遗留点）。
- 未提交：前端 32 tracked M（含窗内 2 文件，均为更早会话累积在途）；后端 3 tracked M（sales.py/funds_db.py/funds.py = 10-29 资金批次）+ 未跟踪（report_engine/ migrations 0004-0010/ tools/）须纳入版本控制。
- UI 规范：窗内新增件合规（主题令牌/<Icon>/renderMd 转义）；仅历史偏离 H4/L12 持续。
- 报告落盘：docs/code-review/2026-10-31.md（目录 31→30，删最旧 2026-09-28.md）。

## 最近执行：2026-10-27
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份：删 2026-09-25.md），未部署/重启，无 git 写操作。
- 范围：窗口 10-26 02:00→10-27 02:00。前端 hergent-cn-v2/src 0 文件 mtime 变动（13 在途 src 仍 2026-10-21）；根目录 erp/ 与脚本 0 改动；后端 hergent-erp/server 唯一提交 2f5ccac（v692 真实 token 计量，已提交）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。v692 逐行复核无新引入缺陷（主库专属表已登记 _TENANT_TABLE_SYNC_SKIP、用量单次落行不累加、配额裸查改容错）。
- 关键复核（重新定位校正）：M-A 旧引用 routers/sales.py:589 / routers/purchases.py:1499 已随生产回灌重构搬迁至 db/queries/sales.py:589-591 与 db/queries/purchases.py:1498-1500，行级 delivered/received − 商品级 returned 错配仍在（多行同品可退量低估），漏洞未修。H-A erp_db.py grep 四审批表仍 0 命中（第11轮）；H-B CopilotDrawer.vue:1570 d.msgs / :1521 d.hits（第7轮）；L11 main.js:69 v652；L12 CopilotDrawer.vue:3899 cp-doc-chip rgba；H4 BidRadar.vue:5/:66 内联 svg；H3 :203 v-html；L5 rebate_settlement.py:47/155；L6/L7 同族。
- 历史遗留未修 11 项（2 高 / 1 中 / 8 低），轮次整体 +1。本轮闭环 0 项（v692 为新增功能批次，未修往期项）。
- 未提交：前端 13 src 全在途（均 10-21 mtime，窗口无新改动）；后端 tracked 干净、仅未跟踪 tools/docs/static。
- UI 规范：无新增 UI 代码故状态持平；仅历史偏离 L12/L11/H3/H4/L6/L7。
- 报告落盘：docs/code-review/2026-10-27.md（目录 30 份，删最旧 2026-09-25.md）。

## 最近执行：2026-10-25
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告留 30 份），未部署/重启，无 git 写操作（git status/log/show 仅读）。
- 范围：窗口 10-24 02:00→10-25 02:00。前端 hergent-cn-v2/src **0 文件** mtime 变动；后端 /Users/zhangjunfeng/Documents/hergent-erp/server **0 个 .py** 改动（git 无新提交、tracked 干净、仅未跟踪 tests/tools）；根目录 erp/ 与脚本无变动。本仓唯一新提交 `868b2bc` 仅改 competitions/ 商业计划 PDF（非产品码，不计入）。属「无新增代码改动」日，报告压缩。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描命中全落历史清单，无新命中；13 个在途前端文件 mtime 仍 2026-10-21、字节级与 10-24 持平。
- 关键复核：H-A `server/erp_db.py` grep 四审批表仍零命中（第9轮）；H-B `CopilotDrawer.vue:1570` 仍读 `d.msgs`、`:1521` 读 `d.hits`（第5轮）；M-A `sales.py:589-591`/`purchases.py:1499-1500` 仍重复扣减（多轮）。
- 历史遗留未修 15 项（2 高 / 1 中 / 12 低），轮次整体 +1（H-A 第9轮 / H-B 第5轮 / L8-L10 第9轮 / L11 第7轮 / L12 第5轮 / L1-L7·M-A 多轮）。本轮闭环 0 项（无代码变更无从修起）。
- 未提交：前端 13 src 全在途（均 10-21 mtime，无变化）；后端 tracked 干净、仅未跟踪 tests/tools。
- UI 规范：无新增代码故状态持平；仅历史偏离 L4/L9/L11/L12。
- 报告落盘：docs/code-review/2026-10-25.md（目录 30 份，删最旧 2026-09-23.md）。

## 最近执行：2026-10-16
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-15 02:00→10-16 02:00。前端 `hergent-cn-v2/src` 47 文件（38 .vue/8 .js/1 .css）变动，对应 **v509–v514** 大批次：v509 七列表页统一布局、v510 动作组抽离 `PsiListActions`、v511 表头冻结+紧凑密度+本页合计、v512 档案+资金 13 页冻结/合计行、v513 修进销存三列表页冻结失效、v514 全站 14 主列表「表头冻结+本页合计」全覆盖。后端 `hergent-erp/server` 0 .py 改动；根目录 `erp/` 0 改动。
- 结果：高 0 / 中 0 / 低 0（无独立新缺陷）。差异扫描：新增 `v-html`=0、新增内联 `<svg>`=0、新增 fire-and-forget `.catch`=0、新增问题 hex 仅 `color:#fff`（合法）。唯一新增反模式 = 1 例原生 `window.confirm`（`SaleDocForm.vue:550` 超卖预警）→ 归入历史 **L6 同族 +1 例**。
- 本页合计逻辑正确（InvSaleList.vue:311-317 / OutboundList.vue:388-395 / DeliveryOrder.vue:240 `dvoTotal` 均 `Number()+||0` 兜底，无字符串拼接/NaN）；冻结 CSS 自洽（psi-list.css:263/.table-wrap.freeze-list + :74 v513 flex 修复）。
- 本轮闭环 0 项（v509–v514 是纯 UI 布局批次，不触碰中-2/L6/H1–H4/L5/L7）。历史遗留未修 8 项（中 1 / 低 7）持续，L6 因本轮 +1 例。
- 未提交产品源码：1 文件 = `hergent-cn-v2/src/components/Shell.vue`（**v515** 未提交：删侧栏「库存」列，两条入口迁至仓配管理区且已核实目标存在 `Shell.vue:532-537`，路由/pages.js 未动，低风险在途）。后端仅未跟踪 tools/tests/prompts（排除）。本仓 `main` 较 origin 落后 3（文档/记忆类提交，非产品码）。
- 对比前一天：上轮=修旧账（退单接真表）小窗口；本轮=大步向前 UI 统一批次，零新增缺陷、零新规范偏离。N 高=0，M 历史遗留=8。
- 报告落盘：docs/code-review/2026-10-16.md（目录 24 份 ≤30，无需清理）。

## 最近执行：2026-10-15
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-14 02:04→10-15 02:00。前端 hergent-cn-v2/src 9 文件（v498 状态页签+counts / v499 侧栏去重 / v500 退单三入口接真表+销售退单草稿态+单据编号）；后端 hergent-erp/server 7 文件（v498 列表 counts、v499 备份保留 28→14 天+安全发版闸门、v500 退单接真表+草稿审核+order_no 迁移）。全部已提交。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。v498–v500 逐行复核无空引用/裸吞错/注入面/新硬编码色/新 v-html/新原生 confirm；counts 口径统一「忽略 status 保留其余筛选」；sale_return_post 乐观锁幂等。
- 上一轮(10-14)报的 中-1(退货列表空)/中-2(同品多行重复扣减)/低7(H1-H4/L5-L7) → **中-1 本轮闭环**（v500 改查真表 return_orders + 新端点 /api/psi/sale-return-orders + 草稿审核，git a2735c0/aa658a5）；中-2 + 低7 持续未修。
- 历史遗留未修 8 项（中 1 / 低 7）：中-2(sales.py:578-589)、L6(InvPurchaseList.vue:1024/1463、InvTransferList.vue:431 等全族)、H1(15处 .catch)、H2(import_router.py:966/1283/1303/1361+forecast_submissions.py:773/785/1291)、H3、H4(BidRadar.vue:5/66)、L5、L7(SettlementScheduleTab.vue:274)。
- 未提交代码：窗口内产品源码全已提交（上轮标记的未提交 v498 三文件已 commit，git e6bf718/aa658a5）；git status 两仓 src/server 路径干净。
- UI 规范：v500 新增 StatusTabs/SaleDocForm 双下拉/psi-list.css 零硬编码色、复用主题令牌、无 v-html、用 <Icon>，合规；仅 H4/L6 历史偏离。
- 报告落盘：docs/code-review/2026-10-15.md（目录 23 份 ≤30，无需清理）。

## 最近执行：2026-10-11
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-10 02:00→10-11 02:00。前端 hergent-cn-v2/src 34 文件（v432–v444 进销存建单页 + 列设置齿轮 + 列宽拖动）+ 后端 hergent-erp/server 6 源码（v441 销售退货、v443 列表 limit 透传、v427 应收修复等）。全部已提交。
- 结果：高 0 / 中 2 / 低 1（新增）。
  - 中-1：`InvSaleList.vue:163` 退单列表筛 `sale_orders.status='returned'`，全仓无代码写该状态（退货落 `return_orders`，见 sales.py:578 + psi_sale_return docstring）→ 退单列表恒空、已建退货单不可见。
  - 中-2：`sales.py:490-491`（v441 新）+ `purchases.py:1338-1339` 同款：`returned` 按商品总已退、`delivered` 按行，同单同商品多行时重复扣减 → 可退少算、端点 limit 同错。
  - 低-1（L6 增量）：`InvSaleNew.vue:608` / `InvPurchaseNew.vue:1512` 新增原生 `window.confirm`（违反全站统一确认弹窗约定，ProductArchive.vue:1428）。
- 本轮闭环 1 项：采购退货候选粗筛「把不可退单也列出」待修已闭合——前端传 `returnable:1`（InvPurchaseNew.vue:1450）+ 后端 `purchase_order_list` 实采纳（purchases.py:925/1018 `if returnable:`）。
- 历史遗留未修：H1 前端 fire-and-forget ~15 处 / H2 后端 print 7 处（import_router.py:966/1283/1303/1361 + forecast_submissions.py:773/785/1291）/ H3 CopilotDrawer.vue:131 v-html / H4 BidRadar.vue:5/:66 内联 svg / L5 rebate_settlement.py 缺键3 / L7 SettlementScheduleTab.vue:274 静默。均未触及。
- 未提交：窗口产品源码全已提交；未提交项为 miniprogram、outputs、.workbuddy（均排除范围）。
- 对比基准：最近一次落盘报告为 2026-10-08（10-09/10-10 两次 02:00 审查未落盘，疑似本机未在线，不补跑）。
- 报告落盘：docs/code-review/2026-10-11.md（目录 19 份 ≤30，无需清理）。

## 最近执行：2026-10-08
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-07 02:00→10-08 02:00。实质新增＝进销存（PSI）模块：前端 19 文件（18 个新 inventory 页＋api/psi.js/psiLabels.js/pages.js/permView.js/router/index.js 接线）＋ 后端 hergent-erp/server 10 个 .py（routers/psi.py / domain/batch_tracker.py / db/queries/purchases.py / db/queries/sales.py / routers/sales.py 等，属 v391/v392）。**全部已提交**（a96ad3d/1eeabcf/v393 系列），无未提交产品源码。
- 结果：高 0 / 中 0 / 低 3（新增，均为新建 PSI 详情页原生 `window.confirm`：InvPurchaseDetail.vue:205、InvSaleDetail.vue:162/:185，同族历史 L6）。
- 历史遗留 7 项（均低，连续多轮）：H1 前端 fire-and-forget 15 处（17→15，useCardTrigger.js 不再命中）/ H2 后端 print 7 处（import_router.py:966/1283/1303/1361 + forecast_submissions.py:773/785/1291）/ H3 v-html 已缓解残 4 处 / H4 BidRadar 内联 svg(:5/:66) / L5 rebate_settlement.py:47/156 缺键3 / L6 SettlementScheduleTab.vue:377 原生 confirm / L7 同文件:274 品牌加载静默。
- 本轮闭环：无（新增模块非修复）。正向：H1 计数 17→15。
- 工作进展：**进销存 PSI 八页全链正式落库提交**（工作台 KPI/批次级库存 FEFO 查询/采购销售 CRUD）；长期脏前端工作区经「让 git 追上生产」批次（a920119/57815ac/23000bf）闭合，hergent-cn-v2/src 当前无未提交产品源码。
- 未提交：窗口文件全已提交；剩余未跟踪＝outputs/ 交付文档、forecast-order-miniprogram/（已排除）、.workbuddy 工具、hergent-erp 的 tools/tests 与 static/dist-* 构建产物。
- UI 规范：PSI 八页**零硬编码颜色**（grep `#xxxxxx` 零命中）、复用唯一 `.main-tabs`、无 v-html；唯偏离＝3 处原生 confirm（同族 L6）。
- 安全核查：psi.py SQL 全白名单 where+参数化、每端点 `_auth`、request.json 包 except→400；batch_tracker FEFO 逻辑正确、无裸 except；psi.py `/receive` 显式绕过老链路 AttributeError→500 坏函数。零新增注入/鉴权/异常回归。
- 报告落盘：docs/code-review/2026-10-08.md（目录 19 份 ≤30，无需清理）。

## 最近执行：2026-10-07
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-06 02:00→10-07 02:00。落地改动＝前端 5 文件 M（pages.js / Shell.vue / Archive.vue / EmployeeArchive.vue / Rebate.vue，+104/−35）；后端 hergent-erp/server 10 个 .py 窗口内 mtime 但 git 干净（v380–v388 已提交），无未提交后端代码。
- 结果：高 0 / 中 0 / 低 1（新，仅 pages.js:245 父级 /archive 注释漏列 suppliers，三处路由已对齐、无功能影响）。
- 历史遗留 7 项（均低，连续多轮）：H1 前端 fire-and-forget grep 复核 17 处 / H2 后端 print 7 处（import_router.py:966/1283/1303/1361 + forecast_submissions.py:785/773/1291）/ H3 v-html 已缓解残 4 处 / H4 BidRadar 内联 svg(:5/:66) / L5 rebate_settlement.py:156 缺键3 / L6 SettlementScheduleTab.vue:377 原生 confirm / L7 同文件品牌加载静默。
- 本轮闭环：无（7 项遗留均未触及）。
- 工作进展：供应商档案（v387）三处（Archive.vue TABS:82 / pages.js:280 / router/index.js:109）已完全对齐；Rebate 新增「结算节奏」页签（SettlementScheduleTab 组件 v375 就位）；pages.js 把 /forecast、/loss-accounting、/archive、/bid-radar、/cron 门禁语义按 v341/v345/v347/v349 收口，逐行注释锁动机。
- 未提交：前端 5 文件 M（窗口内）＋ 整个 src 长期脏（v380–v388 在途）；后端 git 干净。「生产已部署但 git 里没有」见 04:00 巡检。
- UI 规范：新增代码合规（EmployeeArchive 硬编码色→主题令牌 var(--st-draft-bg/-txt) 已定义）；唯 H4 内联 svg 旧偏离；v-html 经 renderMd 转义。
- 报告落盘：docs/code-review/2026-10-07.md（目录 18 份，≤30，无需清理）。

## 最近执行：2026-10-06
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-05 02:00→10-06 02:00。仅 `hergent-cn-v2/src/pages/Forecast.vue` 有 mtime 改动（= v378 选中保真度 15:37 + v379 Excel 对标 P0 四项 20:50，均入 HEAD `0bff45b`）；`hergent-erp/server` 零源码改动（仅 __pycache__/*.pyc 与 *.db 运行件）。erp/、根目录 Python 无改动。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。v378/v379 逐行复核：`openPrintable` 签名与 `utils/printable.js:78` 导出完全匹配；`filteredRowsForExport`/`keepCellClear`/`gridHeaders`/`gridRowCells` 均存在；`followEdge` 的 `document.querySelector` 与既有 `focusCell:6151` 同模式（非新回归）。无未定义引用/逻辑错误/集成断裂。
- 历史遗留 7 项（均低，连续多轮）：H1 前端 fire-and-forget 15 处（grep 复核仍 15，行号随重构变动）/ H2 后端 print-except 5 处（import_router.py:966/1283/1303/1361 + forecast_submissions.py:785）/ H3 v-html 已缓解残 4 处 / H4 BidRadar.vue:5/66 内联 svg / 10-05 三项低升第2轮（rebate_settlement.py:156 缺键3、SettlementScheduleTab.vue:377 原生 confirm、:274 静默）。
- 本轮闭环：无（H1–H4 与 10-05 三项低均未触及）。
- 工作进展：v378+v379 提交（HEAD 0bff45b），按惯例未部署、待老板「发」走 hergent-frontend-deploy-verify 受控上线＋零夹带核对。
- 未提交：前端 src 约 24 文件 M（Forecast.vue 已提交不列）+ 后端 server.py M + 未跟踪 rebate_settlement.py 等。「生产已部署但 git 里没有」见 04:00 巡检，不在本任务展开。
- UI 规范：新增代码合规；唯 H4 内联 svg 旧偏离。
- 报告落盘：docs/code-review/2026-10-06.md（目录 17 份，≤30，无需清理）。

## 最近执行：2026-10-05
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：扫描 2026-10-04 02:00 → 10-05 02:00 的 mtime 改动。核心新增＝前端 5 文件（variables.css / SettlementScheduleTab.vue【新】/ modules.js / Rebate.vue / Forecast.vue）＋ 后端 2 文件（rebate_settlement.py【新】/ server.py）。
- 结果：高 0 / 中 0 / 低 2（新增）＋ 1 条系统性观察（非本轮引入）。
  - 低-新1：rebate_settlement.py:156 与 SettlementScheduleTab.vue:235/263 的 `OFFSET_LABELS`/`OFFSET_TEXT` 缺键 3（submit_offset=2+post_offset=1 组合标签错显「上月」），仅标签错误、日期正确。
  - 低-新2：SettlementScheduleTab.vue:377 删除用原生 `window.confirm`（UI规范偏离，同族历史 LOW）。
  - 低-新3：SettlementScheduleTab.vue:274 品牌加载失败静默无日志（设计性降级但不可见）。
  - 系统性观察：rebate_settlement.py 写接口仅 `_auth`（模块级经路径映射给 sales），未服务端强制 create/update/delete 动作权限（与全仓 99/101 路由一致，前端 canDo 守门）；`:313/:322` `request.json()` 无 try（与既有写法一致）。
- 历史遗留未修 4 项（均低，连续多轮）：H1 前端 fire-and-forget 15 处（9 文件，grep 复核仍 15 处）/ H2 后端 print 吞错 import_router.py:966/1283/1303/1361 + forecast_submissions.py:785（行号未变）/ H3 v-html 已缓解残 / H4 BidRadar.vue:5/66 内联 svg。
- 本轮闭环：无（v375/v376 改动未触及 H1–H4 位置）。
- 工作进展：v375 结算节奏配置页（前端新组件 + 后端 rebate_settlement.py + server.py 注册）与 v376 预报汇总表整改（Forecast.vue + variables.css，随 10-04 22:45 批次上线）纳入首审；逐行复核内部自洽、无未定义引用、无破坏性行为；后端依赖字段 open_stale/auto_reap_on/arrival_month 在生产后端均存在，无集成断裂；P2 删 10 条死 CSS 经模板 0 引用核实无活回归。
- 未提交：前端 5 文件（M/??）＋ 更早约 23 个 src 在途；后端 rebate_settlement.py(??) + server.py(M) ＋ 更早 4 源文件在途。「生产已部署但 git 里没有」见 04:00 巡检，不在本任务展开。
- UI 规范：新增代码整体合规（<Icon> 线性 SVG、Δ→差异、scope=col/aria-current/role=grid、--p-ink 选中态 5.08:1）；偏离仅 3 处低危（模态 z-index 写死 900/901、原生 confirm、BidRadar 内联 svg）。
- 报告落盘：docs/code-review/2026-10-05.md（目录 16 份，≤30，无需清理）。

## 最近执行：2026-10-04
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：前端 hergent-cn-v2/src 自 10-03 02:00 起**零 mtime 改动**；后端 hergent-erp/server 4 源文件（erp_db.py / routers/data.py / routers/forecast_submissions.py / routers/product_targets.py）有 v369~v372 共 7 commit（+347/−17，HEAD 8f29593）落地且全部提交。其余 mtime 命中均为 docs/.workbuddy/.git，按范围剔除。
- 结果：高 0 / 中 0 / 低 0（缺陷级新增）。1 处非缺陷级 LOW：v369 在 forecast_submissions.py:785 新增 `print()` 兜底诊断（与 H2 同源，无功能影响）。
- 历史遗留未修 4 项（均低，连续未修）：H1 前端 fire-and-forget 15 处（Shell:304/CopilotDrawer:2007/IdleTimeout:82/ProductTarget:489/Rebate:2537/EmployeeArchive:1178/Forecast:4545/4552/5692/7795/11245/store:384/518/531/router:201）、H2 import_router.py:966/1283/1303/1361 + forecast_submissions.py:785、H3 v-html 已缓解（CopilotDrawer:131/Workbench:161/200/260）、H4 BidRadar 内联 svg(:5/:66)。
- 本轮闭环：无（上一轮 4 项均未修）。
- 工作进展：v369 均单个人口径 + v369b 向上取整 + v370 本人仓库存/销量新鲜度 + v371 单位对齐(per_case) + v372 汇总表空参兜底默认期次，均提交；逐行复核无新缺陷；导入符号 forecast_period_default/_sales_freshness/per_case 均存在（无导入级缺陷）。
- 未提交：前端 src ≥23 文件 M（v362~v368 在途，按惯例未提交，10-03 02:00 后无新改动）；后端 4 源文件已提交，未跟踪为 tools/tests 验证脚本。
- UI 规范：前端零改动，沿用 10-03 结论合规（除 H4 内联 svg）；v-html 经 renderMd 转义。
- 报告落盘：docs/code-review/2026-10-04.md（目录 15 份，≤30，无需清理）。

## 最近执行：2026-10-03
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作（git status/diff 仅读）。
- 范围：本机自 10-02 02:00 起改动 hergent-cn-v2/src 23 文件 + hergent-erp/server 4 未提交文件（erp_db/forecast/product_targets/scheduler）；arrival_schedule/credits/rebate_rules 仅 mtime 更新、git 已干净不计入。排除 backup/desktop-app/engines/node_modules/dist/assets/hergent_mobile/小程序/docs/.workbuddy 等。
- 结果：高 0 / 中 0 / 低 0（新增）。历史遗留未修 4 项（均低，第2轮）：H1 前端 fire-and-forget（router/index.js:201、store:384/518/531、Forecast.vue:4545/4552/5692/7795/11245、CopilotDrawer:2007、Shell:304、EmployeeArchive:1178、Rebate:2537、ProductTarget:489）、H2 import_router.py:966/1283/1303/1361 print-except、H3 v-html 已缓解（CopilotDrawer:131、Workbench:161/200/260）、BidRadar 内联 svg（:5/:66）。
- 本轮闭环：无（上一轮 BidRadar 内联 svg 未修，且 v357 又增 1 处）。
- 工作进展：24h 内 v362–v368 全部落地（toast/深色适配、到货周期按月停单、停单排除升级、开放通知守开关、UI 规范整改、一键作废），均过 90+ 验收读数 + 真实数据 A/B 取证，逐行复核无新缺陷。v365(2d0d3d2)、v368(89e5493/b59e7d6) 已提交，其余在途未提交。
- 未提交：前端 src 约 40 M + .workbuddy + outputs（共 394 项）；后端 4 M + 未跟踪 tools/tests（共 33 项）。并行会话使在途/已上线同处工作区，须受控提交。
- UI 规范：<Icon> 合规（除 BidRadar 历史遗留 2 处内联 svg）；v-html 经 renderMd 转义；中文文案无英文缩写回潮；v367 已补 z-index 令牌/Δ→差异/aria-live。
- 报告落盘：docs/code-review/2026-10-03.md（目录 13 份，≤30，无需清理）。

## 最近执行：2026-10-02
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作。
- 范围：本机自 10-01 02:00 起新增改动集中在 hergent-cn-v2/src（11 文件 mtime 更新；5 个 M + 1 新增未跟踪 permView.js 有实质新代码，另 5 个 mtime 更新但内容相对 HEAD 无变化）。后端 hergent-erp/server 自 10-01 02:00 起 **0 个 mtime 更新**（3 个 M 为更早改动）；根目录 erp/ 与脚本无改动。
- 结果：高 0 / 中 0 / 低 1（新）：BidRadar.vue:5/:66 内联手写 `<svg>` 图标，未复用本仓 `<Icon>` 组件（UI 规范一致性偏差，低）。
- 历史遗留未修 3 项（均低，**第4轮**）：H1 前端 fire-and-forget(.catch)（grep 现行行号见报告 §四）、H2 后端 import_router.py:966/1283/1303/1361 print-except、H3 v-html 已缓解残（CopilotDrawer.vue:131、Workbench.vue:161/200/260）。
- 本轮闭环：无（延续 10-01 的 0 新增）。正向复核：三处安全修复（Settings Hermes Key / import_zhoupu 口令 / copilot_proxy 密钥）grep 复核仍保持已修复、无回退。
- 工作进展：24h 内为功能硬化——v355 过期未关横幅 + v347 模块拒绝横幅、v357 区域记忆、v349/v350/v351 权限页重写 + permView.js 单一源 + Promise.all 解耦；逐行扫描无新缺陷。
- 未提交：前端 src 15 M + 新增 permView.js(??) + .workbuddy/tools/* 未跟踪；后端 server 3 M（erp_db/forecast/scheduler）+ 大量未跟踪 tests/tools/scripts/prompts。
- UI 规范：总体合规，仅 BidRadar 内联 svg 1 处偏差（低）；v-html 经 renderMd 转义；中文文案无英文缩写回潮。
- 报告落盘：docs/code-review/2026-10-02.md（目录 13 份，≤30，无需清理）。

---

## ⚠️ 非审查记录：同日会话顺延（2026-10-02 12:2x–12:3x · v361 实施并上线）

本自动化当日 **02:00 的只读审查已正常产出**（见上方 2026-10-02 段，落 `docs/code-review/2026-10-02.md`）；
之后**同一天的人工会话继续推进**并**已部署上线**。本节只为避免下轮把「已修好/已上线」误报成新问题，
**不是审查输出**。详情见当日 `memory/2026-10-02.md` 的 v361 段与 `topics/version-history.md` 的 v361 行。

- **主题（老板报障）**：本期预报导出舟谱自提订单模板时，**没有「导出配置」的报单对象「备货」也出现在模板里**。
- **根因**：`routers/forecast.py::_build_zhoupu_data` 分组旧分支 `if g["cfg"] and ...: db_groups else: zt_groups`
  ⇒ `cfg` 为空（简称没在「报单配置」登记 / 配置已停用）**也默认塞进自提**，客户名回落成列头。
  （同族第 3 次：v294「配了等于没配」、v343「停用照样算」。）
- **本轮闭环（下轮别再报为新问题）**：
  - 分组处新增 `if not g["cfg"]: unmapped_aliases.append(...); continue` ⇒ **自提/调拨都不进** ＋ warnings 点名 + 给正门；
  - `_zhoupu_empty_reason` 增补「被拦住的报单对象」一段（模板因拦住而变空时数出名字）；
  - **v361b**：点名**限量前 5 个 + 「等，共 N 个」**（告警走 `X-Template-Warnings` 响应头，中文 `quote()` 后每字 9 字符，
    逐个点名 30 个 = 2215 字节 ⇒ 会**自己顶穿 1500 字节预算被截断**，而句尾指引最先被切掉）。
- **新增《验证资产》（下轮扫描时请归入「工具」而非「可疑脚本」）**：
  - `hergent-erp/server/tools/v361-unmapped-export-block-harness.py`（可复现护栏，**36/36**）；
  - `hergent-erp/server/tools/v361-realdata-ab-proof.py`（真实数据 A/B 取证，**27/27**；依赖 `tenant_1.db` 一致性快照，已随用随删）。
- **🔴 值得下轮复用的事实（非缺陷）**：报单汇总表为「本期无正数量的列」写一条 `__列占位__`（qty=0/无条码）
  以保住列（写入点 `routers/forecast_submissions.py:1092-1095`）⇒ `_build_zhoupu_data` 在 `qty<=0` 处丢掉
  ⇒ **只有「真的下了量」的报单对象才可能进模板**。「未登记」本身不是泄漏条件，「未登记 **且** 有量」才是。
  真实数据实证：tenant_1 窗口 2026-09-28~09-29 的 20 张导入单里，18 张只有占位行，真有量的只有「唐成」（已登记）与「备货」（未登记）。
- **已上线**：生产 `/opt/hergent-erp/routers/forecast.py` md5 **`dc89ec9c7af67c9c3200098d6cde9039`**（本地一致）；
  备份 `/root/backup_v361c_20261002/`（上一版 `f2b5522b…`）与 `/root/backup_v361b_20261002/`（`da6a2c73…`）；
  `active` + `/api/health` 200 + 0 traceback。**前端无需改**（`Forecast.vue:6422` 已有 toast 显示该响应头）。
  终态见 `topics/version-history.md` v361 行。**真实数据 A/B 27/27**（对部署态 md5 取证，用后快照两侧已删）。
- **🆕 新增技能**：`hergent-realdata-ab-proof`（真源码 × 真租户库快照的行为 A/B 取证；已登记进 `topics/skill-routing.md §数据与库`）。
- **⚠️ 下轮注意**：该行里原先写的「未上线原因 = 怕夹带 v355」**已作废** —— 实测生产本就是 v355，
  `diff 生产 vs 本地` 只显示 v361 的 hunk，无夹带。别再据此判断该文件「有在途改动」。

---

## 最近执行：2026-10-01
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作。
- 范围：hergent-cn-v2/src 35 改动前端文件 + hergent-erp/server 22 改动后端文件（自 09-30 02:00 起）。关键路径（SQL 构造/鉴权/JSON.parse/except 吞错/v-html）逐行扫描。
- 结果：高 0 / 中 0 / 低 0（新增）。历史遗留未修 3 项（均低，第3轮）：H1 前端 fire-and-forget(.catch)（Forecast.vue:4527/11161、Rebate.vue:2528、CopilotDrawer.vue:2007 等）、H2 后端 print-except（import_router.py:965-966/1282-1283/1302-1303/1360-1361）、H3 v-html 已缓解残（CopilotDrawer.vue:131、Workbench.vue:161/200/260）。
- 本轮闭环：无（上一轮新增为 0；Settings.vue:443 明文 Key、import_zhoupu.py:428 口令、copilot_proxy.py:36 密钥三项旧高危保持已修复，grep 复核）。
- 未提交：前端 src 19 M + .workbuddy/tools/* 大量未跟踪；后端 server/core.py、server.py M + 未跟踪 tests/tools/scripts/prompts。上线前须受控提交。
- UI 规范抽查：<Icon> 线性图标合规、v-html 经 renderMd 转义、中文文案无英文缩写回潮，通过。
- 报告落盘：docs/code-review/2026-10-01.md（目录 12 份，≤30，无需清理）。

## ⚠️ 非审查记录：同日会话顺延（2026-09-29 13:1x–13:4x · v318 实施并上线）

本自动化当日 **02:00 的只读审查已正常产出**（见下方 2026-09-29 段，落 `docs/code-review/2026-09-29.md`）；
之后**同一天的人工会话继续推进**并**已部署上线**。本节只为避免下轮把「已修好/已上线」误报成新问题，
**不是审查输出**。详情见当日 `memory/2026-09-29.md` 的 v318 段与 `topics/version-history.md` 的 v318 行。

- **主题**：加单/减单「一键分摊」＋ 通知出口唯一化到「关闭期次」＋ 小程序消息页。三端共 14 文件（后端 4 / 前端 2 / 小程序 8）。
- **本轮闭环（下轮别再报为新问题）**：
  - `forecast_submissions.py::_notify_extra_allocs` 的 **收件人键错位**（把 `employee_id` 当 `users.id` 用 ⇒ 静默错投）→ **函数已删除**，新出口经 `db.employee_account_map()` 解析，取不到账号不投递。
  - 通知**首报 `forecast_submissions.py` 用 `print` 落 stdout** 那类低危项在**本轮改动的文件里已无新增**（新增代码统一走 `logging` / 结构化回执）。
- **本轮新增未提交代码（下轮扫描时请归入「新功能」而非缺陷）**：`routers/product_targets.py` +355 行（`/extra-alloc/setup`、`/extra-alloc/preview`、`notify_extra_allocs_finalized`）、`erp_db.py::forecast_period_close` 返回布尔、前端 `Forecast.vue` 两处弹窗、小程序 `pages/messages/*`。
- **已上线**：前端入口 `index-BBFLXp_t.js`；后端 4 文件双侧 md5 一致、重启 PID 2809927。终态见 `topics/version-history.md` v318 行。

---

## 最近执行：2026-09-30
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作。
- 范围：两仓自 09-29 02:00 起全部改动（前端 35 文件 +3,508 行；后端 50 文件 +7,832 行，含新路由 commitments/collections/reconciliation、角色能力 L2 服务端裁决）。优先审查新路由 SQL 构造/鉴权、角色能力默认语义、动态 SQL 路由、前端 JSON.parse 包裹；erp_db.py(+892 DDL) 与档案页(+500×2) 仅 spot-check。
- 结果：高 0 / 中 0 / 低 0（新增）。历史遗留未修 3 项（均低）：H1 前端 fire-and-forget(.catch) 第2轮、H2 后端 print-except 第2轮、H3 v-html 已缓解残。
- 本轮闭环：无（上一轮问题全部延续）。
- 正向复核：上一轮已闭环三处安全项（copilot_proxy 密钥 / import_zhoupu 口令 / Settings Hermes Key）grep 复核仍保持修复，不重复计。
- 设计权衡（非缺陷）：ai_roles.py:28 角色能力 L2 对空值刻意 fail-open（保存量租户零变化），有注释锁定，不建议改。
- 未提交：前端 src 35 + index.html + .gitignore 未提交（另有 3 提交 bedaacc/deb16cd/2769f2b）；后端 50 条目（含 22 未跟踪 tools/tests + 3 提交 a88dfc3/85faff4/8946b76）。
- UI 规范抽查：动作按钮统一 <Icon> 线性 SVG，emoji 仅作角色头像用户内容（RoleAvatar 唯一渲染口），符合规范。
- 报告落盘：docs/code-review/2026-09-30.md（目录 11 份，≤30，无需清理）。

## 最近执行：2026-09-29
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作。
- 范围：前端 hergent-cn-v2/src 自 09-28 02:00 起 32 文件 + 后端 hergent-erp/server 同窗 29 源码文件（含新路由 commitments.py、对账引擎、auth 登录范围）。
- 结果：高 0 / 中 0 / 低 2（新）。
  - 低-新1：前端 fire-and-forget 静默吞错 4 处（Rebate.vue:2498、Forecast.vue:4201/7451、CopilotDrawer.vue:1833）。
  - 低-新2：后端 except 用 print 落 stdout 而非日志（forecast.py:767/797/843/1019/1111/1123/1235/1295/1329/1453/1607、import_router.py:583/892、forecast_submissions.py:718/1215）。
- 本轮闭环（1 项实质修复）：experience_loop.py 跨租户红线子串黑名单（中危，首报 09-25 第5轮）→ 新增正向白名单 CALIBER_SHAREABLE + is_caliber_shareable（fail-closed，门禁在 335/598/646/823），子串黑名单降为冗余次级。中危历史遗留归零。
- 历史遗留未修：2 项均低——Forecast.vue:4208/10039 loadPtGap().catch（第2轮，09-28 报仍在）、CopilotDrawer.vue:103 v-html（已缓解残）。
- 新增功能（均未提交）：v303 厂家承诺台账（commitments.py，动态 SQL 列名来自硬编码字典、值全参数化，无注入）、v313 舟谱财务导入、auth 登录范围 v310/v312、对账引擎扩展、前端 M1-M4 副驾 / Forecast 列级权限。
- 未提交：前端 ~32 src 文件 M + 小程序 fill/* M + .workbuddy/tools/* 未跟踪；后端 29 server 源码 M + 未跟踪（commitments.py 新路由、测试、运维脚本、docs）。
- UI 规范抽查：v-html 均经 renderMd 转义、Icon.vue 线性图标合规，通过。
- 报告落盘：docs/code-review/2026-09-29.md（目录 10 份，≤30，无需清理）。

## 最近执行：2026-09-28
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作。
- 范围：09-27 02:00 之后两仓全部改动（前端 +2,419/−429 跨 23 文件；后端 +1,409/−143 跨 18 文件），重点 v294–v300 收尾。
- 结果：高 0 / 中 0 / 低 1（新：Forecast.vue:4177/9982 `loadPtGap().catch(()=>{})` 静默吞错）。
- 历史遗留未修：1 项中危（experience_loop.py:35-46 跨租户黑名单，首报 09-25，第 3 轮）+ 1 项低残（CopilotDrawer.vue:103 v-html，已缓解）。
- 本轮闭环：上一轮（09-27）清单无新增闭幕项；v294 实质落地项（report_mapping_list 参数化、server.py round(os.popen)→subprocess、warehouse_id 白名单）已复核确认。
- 新增功能（v294–v300，全部未提交）：报单对象类型轴、alias-pool 名册接口（已 _auth）、角色动态值域、v299 定时任务页修复、v300 存量租户权限补漏。
- 未提交：前端 ~24 M + 5 新未跟踪；后端 18 M + 7 新未跟踪（含运维脚本）。
- UI 规范抽查：Workbench 3 处 v-html 均经 renderMd 转义，符合规范。
- 报告落盘：docs/code-review/2026-09-28.md（目录 9 份，≤30，无需清理）。

## 最近执行：2026-09-27
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启，无 git 写操作。
- 范围：前端 hergent-cn-v2/src 自 09-26 02:00 改动（client.js / CopilotDrawer.vue / TargetFormModal.vue / Forecast.vue / Settings.vue）+ 后端 hergent-erp/server 14 M + 2 新增未跟踪（SOUL.im.md、test_rhythm_only_rule_v282.py）。
- 关键发现：09-26 当天后端有 2 次提交——`743dfc4`(v280 入参校验)、`4e4d2b2`("git 追上生产"同步 27 文件含 v281 安全修复)。**v281 安全修复已正式入库**。
- 结果：高 0 / 中 0 / 低 0（新增代码零新缺陷）。历史遗留未修：1 项中危（experience_loop.py:35-46 跨租户红线子串黑名单，首报 09-25）。
- 本轮闭环（7 项全修，前 3 轮累积的高/中危安全问题归零）：import_zhoupu.py:428 写死口令 hergent2026 → 改 env/随机口令；copilot_proxy.py:36 硬编码网关密钥 → 改 env 空串 fail-loud；Settings.vue:443 Hermes Key 明文 localStorage → 改走后端代理；server.py:4941 os.popen → subprocess.check_output；server/var/ → 已 gitignore；Forecast.vue saveSnap JSON.parse → 加 try；product_targets.py 双重否定 → 已为正向判断。
- 新增功能（v282，未提交）：报单"沿用得 0 商品"告警（前端黄条+站内通知+企微推送）、返利"只配节奏不设目标"规则放行、SOUL.md 按 web/im 渠道渲染+SOUL.im.md、前端副驾改走后端代理。
- 未提交：前端 ~21 M + ProgressSteps.vue(D) 全未提交（09-26 当天 0 提交）；后端 v282（14 M + 2 未跟踪）未提交。
- UI 规范抽查：CopilotDrawer 用 `<Icon>` 8 处、无 emoji 当图标、v-html 经 renderMd 转义，符合规范。
- 报告落盘：docs/code-review/2026-09-27.md（目录 8 份，≤30，无删除）。

## 最近执行：2026-09-26
- 模式：严格只读，未改/删/重命名任何项目代码配置，未部署/重启。
- 范围：前端 hergent-cn-v2/src 最近改动（CopilotDrawer/Forecast/ProductTarget/modules/router/Shell/roles/ConnectCenter/client/ZhoupuImport）+ 后端 hergent-erp/server 近7天（截至 2026-09-26 00:13：forecast_submissions/product_targets/erp_db/db/indexes/copilot_proxy/data/products/auth/server/core/soul_sync/ai_assist/zhoupu_documents/scheduler/forecast/hermes_tenants 等）+ 根目录 import_zhoupu.py。
- 结果：高 1 / 中 2 / 低 4。
  - 高：import_zhoupu.py:428 舟谱导入仍为全员写死默认口令 `hergent2026`（前轮已报、本轮确认仍在；该文件是 CLI 脚本非死代码）。
  - 中：copilot_proxy.py:36 硬编码兜底网关密钥 `hergent-prod-gateway-key-2026`（前轮已报）；Settings.vue:443 Hermes Key 明文 localStorage（前轮已报）。
  - 低 4：Forecast.vue:7773 saveSnap 未包裹 try 的 JSON.parse；product_targets.py:492 双重否定 `not...>0`（当前正确但脆弱）；server/var/ 未 gitignore；server.py:4941 os.popen 拼接（值仅整数、安全但风格）。
- 正向复核：md.js 渲染前转义（v-html 安全）；动态 SQL 列名走白名单仅值参数化（安全）；最新后端文件无新增裸 except；soul_sync/copilot_proxy 容错良好。
- 未提交：前端 src 19 M + 4 新增未跟踪（ConfigCard/ReminderConfig/ProductTarget/ZhoupuImport）+ ProgressSteps.vue 已删；后端 server 21 M + 8 新增未跟踪（含 var/ 需 gitignore）。
- 工作对比：09-26 仅 00:11–00:13 尾段收尾 v279（forecast_extra_alloc 归属键 window→period_id + 索引 DROP/CREATE 覆盖各租户库），无新功能；活跃度集中在 09-25 深夜。
- 待下轮复核：experience_loop.py 跨租户红线（子串黑名单，前轮 MEDIUM，本轮未重读）。
- 报告落盘：docs/code-review/2026-09-26.md（目录 6 份，未超 30，无删除）。

## 最近执行：2026-09-25
- 模式：严格只读，未改/删/重命名任何项目代码配置，未部署/重启。
- 范围：前端 hergent-cn-v2/src 近期改动（CommandPalette/ProductTarget/Workbench/AiHub/useCardTrigger/EmployeeArchive/ResultCard/router/ConnectCenter/Icon/roles/CopilotDrawer/Settings/Forecast/Shell/modules/client/store/AutoPeriodBlock/variables/ReportMapping）+ hergent-erp/server 近7天（含 6 个全新未提交 router/domain：ai_judgement/ai_pager/copilot_proxy/experience_loop/product_targets + domain/product_targets）。
- 结果：高 1 / 中 3 / 低 8。
  - 高：import_zhoupu.py:428 舟谱导入全员账号写死默认口令 `hergent2026`（前轮已报仍存）。
  - 中：copilot_proxy.py:36 硬编码默认网关密钥 `hergent-prod-gateway-key-2026`（新）；Settings.vue:443 Hermes Key 明文 localStorage（前轮已报仍存）；experience_loop.py:35-46 跨租户"红线"仅靠子串黑名单（脆弱）。
  - 低 8 项：experience_loop.py:144 三元+or 优先级、:254 死守卫、:270-278 默认归 loss；Workbench.vue:311-324 冗余分支；ai_judgement.py:48 空 choices IndexError（已兜底）；product_targets.py:365 `not...>0` 误读；CommandPalette/CopilotDrawer `<kbd>` 方向符号；ProductTarget.vue:408 提示误用错误态。
- 已核对正向项：server 无裸 except 残留（de5b08e 生效）；useCardTrigger.js 全部 JSON.parse 在 try 内；md.js 渲染前转义（v-html 安全）。
- 未提交：laozhangai-product src 19 文件 M 未提交；hergent-erp 18 M + 10 新增未跟踪（含 server/var/ 建议确认是否加 .gitignore）。
- 未纳入：hergent-admin 子站（root 独立前端，本轮未扫描，建议下轮专项）。
- 报告落盘：docs/code-review/2026-09-25.md（目录仅 5 份，未超 30，无删除）。

## 最近执行：2026-09-24

## 最近执行：2026-09-23
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启。
- 范围：hergent-cn-v2/src 最近前端（Forecast/ReportMapping/AutoPeriodBlock/Rebate 系列 + api/client.js、modules.js）+ hergent-erp/server 近7天改动（含 v247/v248/v252 未提交）。
- 结果：高 0 / 中 2 / 低 4。
  - 中：hermes_core.py:808 裸 except 吞 items 解析错；Forecast.vue:7209 未捕获 JSON.parse。
  - 低：全仓遗留裸 except 约30处；modules.js:212 reconciliationApi 废弃接口；forecast_submissions.py:154 冗余赋值；Forecast.vue:7524 Math.max.apply 隐患。
- 未提交：laozhangai-product 的 src 已全部提交；hergent-erp 有 11 改 + 1 新文件(report_column.py) 未提交，建议评审后提交。
- 报告落盘：docs/code-review/2026-09-23.md

## 修复执行（2026-09-23，用户指令「修复报告中的核心问题」）
- 已修复并上线 5 处：hermes_core.py:808 / Forecast.vue:7209 / Forecast.vue:7524 / modules.js:206 / forecast_submissions.py:154。
- 前端双侧 md5 一致已上线；后端精准 rsync 两文件 + 重启 hergent-erp，服务 active、`/openapi.json` 200。
- 未处理：全仓约 30 处遗留裸 except 仅修点名的一处，其余留系统性专项；其余 9 个今日未提交后端文件未整批上线。
- 详见报告 §八「修复实施记录」。

## 最近执行：2026-09-24
- 模式：严格只读，未改/删/重命名任何代码配置，未部署/重启。
- 范围：hergent-cn-v2/src 近期前端（Forecast/store/CopilotDrawer/ConfigCard/ReportMapping/ReminderConfig/AutoPeriodBlock/Settings/Shell/modules.js/client.js）+ hergent-erp/server 近7天改动（platform/import_router/server/core/erp_db/hermes_tenants/scheduler/hermes_core/ai_engine/einvoice_engine/import_zhoupu/tenant_audit/metrics/ai_insights/ai_credit/ai_pricing/routers/*/scripts/*/db/queries/report_column.py）。
- 结果：高 1 / 中 12 / 低 28。
  - 高：import_zhoupu.py:428 舟谱导入全员账号写死默认口令 `hergent2026`。
  - 中（节选）：einvoice_engine.py 税务 api_key/secret 明文落库(:29-32/91-96)、发票号非原子(:243-251)、事务内30s网络调用(:322-333)；import_zhoupu.py 整表清空无租户守卫(:76-86)；platform.py:385 新建账号 role 未 normalize；Settings.vue:443 Hermes Key 明文 localStorage；CopilotDrawer.vue:90 v-html AI 回复；ReportMapping.vue:334/72-88 failures 与 health 子数组空值守卫；Forecast.vue:7621 saveSnap JSON.parse 无 try；tenant_audit.py:113-126 连接泄漏；metrics.py:42-89 /metrics 无鉴权。
  - 低：28 项（含多处 JSON.parse 无 try、int 无校验、死代码、.xls 正则不一致、emoji/方向符号图标违规、原生 confirm 等）。
- 未提交：laozhangai-product 的 src 多文件 M 未提交；hergent-erp 12 文件 M + 新增 scripts/backup.py、scripts/rollback.sh、db/queries/report_column.py、server/var/（server/var 需确认是否加 .gitignore）。
- 报告落盘：docs/code-review/2026-09-24.md（H1/M1-M3/M9 已逐行复核原始代码）。

---

## ⚙️ 提示词变更（2026-09-26 19:20 · 非执行记录，供下轮识别）

本自动化的**提示词已被重构**（审查维度与扫描边界一条没删，只重排 + 补空 + 加降噪规则）。下轮看到的版本与 09-24~09-26 不同，属正常。
- 新骨架：`一 目标与预期结果 / 二 触发时间 / 三 依赖关系 / 四 红线 / 五 扫描范围 / 六 审查维度 / 七 降噪与去重 / 八 输出要求`。
- **触发时刻未变**（仍 02:00）。
- 新提示词多出三条硬要求：
  1. **降噪**：同一问题连续多轮未修的，汇总表里标「**历史遗留 · 第 N 轮**」只占一行、正文不再重复展开；
  2. **本轮闭环**：上一轮报过、本轮已修好的要写出来（只报新增会造成"问题只增不减"的错觉）；
  3. **去重**：「生产已部署但 git 里没有」那一类**不在本任务展开**，只写「见当日 `docs/prod-inspection/` 报告」——那是 04:00 巡检自动化的范围。
- ⚠️ 已知会撞上的既有历史遗留（下轮应能正确归入「历史遗留」而非当新问题）：`import_zhoupu.py:428` 写死默认口令 `hergent2026`、`copilot_proxy.py:36` 硬编码兜底网关密钥、`Settings.vue:443` Hermes Key 明文 localStorage。
- 改动前提示词逐字存档：`backups/automation-prompts-20260926/A-代码审查-02点-提示词-旧版.md`（1022 字符，md5 `db90d5b4c2d93b9fb33cade3004faf4c`）。
- **下轮必做**：验证新版提示词下「历史遗留轮次」与「本轮闭环」两节是否真的产出。

---

## ⚠️ 非审查记录：同日会话顺延（2026-09-27 傍晚 · v294 实施）

本自动化当日 **02:00 的只读审查已正常产出**；之后**同一天的人工会话继续推进**，把审查发现的问题**改掉了**。
本节只为避免下轮把「已修好」误报成新问题，**不是审查输出**。详见当日 `2026-09-27.md` 与 `topics/version-history.md` 的 v294 段。

- **主题**：报单对象类型轴（一人可报多门店 + 自己仓）。15 文件：后端 7 / 前端 5 / 小程序 3。**未部署**（三端需同步，见下）。
- **本轮闭环（下轮别再报为新问题）**：
  - 🔴 `erp_db.py::report_mapping_list` 的 **SQL 注入**（`counterparty_type` 直插）→ **已参数化**，带判别力验证。
  - `server.py` 里 `round(os.popen(...))` 的**潜伏 TypeError**（os.popen 分支从未工作过）→ 已改 `subprocess.check_output` + `int`。
  - 员工 `warehouse_id` **三处写白名单缺失** → 已补齐；前端新增「报单身份」区块。
- **本轮新发现的历史遗留（下轮可归入「历史遗留」）**：`onboarding` 类文档口径、`update_warehouse` 的 COALESCE 清空问题（已修）等，均记录在当日日志。
- **未部署的硬约束（下轮若见到"改了但线上没变"，先看这条）**：
  本仓有 ~18 个并行会话的未上线在途改动 ⇒ 前端构建产物 53 个中 **29 个**与线上不同、其中仅约 7 个是本轮的
  ⇒ **前端一上线就夹带别人的半成品**。判据：按「逻辑名前缀 + 精确文件名（含内容哈希）」比，**不要用 chunk 名**。
  另：老版小程序不带 `kind`，后端先上线会让 403 出现在新出现的「本人仓」入口上 ⇒ 后端与小程序必须同发。
- **待老板拍板**：A 只发后端 / B 后端 + 小程序（推荐）/ C 等并行会话落定三端齐发。

## 最近执行：2026-11-01
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告 2026-09-29.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 10-31 02:00→11-01 02:00。前端 hergent-cn-v2/src 38 文件 +5792/−958（**v705 两线合并 A v633-v678 + B v704 + v706 员工档案页重构**），全部已提交 HEAD `570b97e`；后端 hergent-erp/server 窗口内 0 改动（HEAD `0ff0be5` @ 10-29）；根 erp/ 0 改动。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。合并雷区扫描：冲突标记 0、同文件重复顶层 export 0、新增 v-html 0、新增硬编码 #hex 0、新增裸 JSON.parse 0、新增 alert/confirm 0（仅 L6 既有集合延续）。orderDays.js（下单日唯一实现）逻辑自洽。
- 本轮闭环 2 项：① **H-B 消息搜索 d.msgs↔d.hits 契约修复**——后端 ai_assist.py::search_chat(:581-662) 现同时回 hits+msgs（msgs 含 idx/pre/hit/post/created_at/role @:639-647），前端 CopilotDrawer.vue:1639 读 d.msgs / :1590 读 d.hits 双向对齐（行号由 :1570→:1639 位移）；② **L11 构建号已维护为 v706**（main.js:71）。
- 历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次 +1：H-A(第16轮)、M-A(sales.py:751 ret_map 商品级)、H3/H4/L5/L6/L7/L10/L12。
- **H-A 本轮证据更清晰**：db/queries/approvals.py 查 `approval_flows`(:45/:70)/`approval_chain`(:87/:114/:129/:162/:188/:194)，但 erp_db.py::_migrate_v68(:14914-14917) 建的是孤儿表 `approval_workflows`/`approval_steps`/`approval_history`/`document_states`（grep erp_db.py 对 approval_flows|approval_chain 零命中）；查询层依赖的表不在自修复路径 → 新租户库审批端点必 500，且 _migrate_v68 那套死表无人引用。建议下次审批改动时一并收口（建表改名对齐查询层 或 删孤儿表二选一）。
- 未提交：前端 src 已干净；后端 3 tracked-M（sales.py/funds_db.py/funds.py = 10-29 窗口）仍遗留 + 未跟踪 patches/docs；根仓库历史报告删除未提交（报告产物，非产品码）。
- UI 规范：新增/合并件合规（零新增硬编码色/v-html/内联svg/原生confirm）；仅历史偏离 H4/L12/L6。
- 建议：上线前重跑 `hergent-cn-v2` `npm test`（21 契约+207 .vue 符号扫描）+ `npm run build` 以最终确认「悬空模板引用」类假象（仅 SFC 符号扫描可抓），因本审查严格只读未重跑构建。
- 报告落盘：docs/code-review/2026-11-01.md（目录 31→30，删最旧 2026-09-29.md）。

## 最近执行：2026-11-02
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告 2026-09-30.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log/show 仅读）。
- 范围：窗口 11-01 02:00→11-02 02:00。前端 hergent-cn-v2/src 在 11-01 白天至深夜落地 **v707–v720 共 34 提交**（员工档案附件/品牌全选控件/对齐与图标居中/报单配置默认收起/已停用公共件 useInactiveFilter+InactiveToggle/顶栏窄屏/全站对比度达标/焦点环令牌护栏/前端硬编码色清零 166→0 收尾/全站视觉一致性+无障碍 + 企微三点动画原生化），全部已提交 HEAD `574d0702`（129 文件 +2446/−1271）；后端 hergent-erp 窗口内 0 改动（HEAD 仍为 10-29 的 `0ff0be5`）；根 erp/ 0 改动。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描对 `git diff 570b97e..HEAD` 新增行零命中 v-html(非 renderMd)/window.confirm/alert(/JSON.parse/innerHTML/裸 #hex（仅 color:#fff 白字于主题色底合法）；`GenericReport.vue` 反向移除 `var(--line,#dcdfe6)`/`var(--bg1,#fff)` 兜底=正向清理。逻辑件 useInactiveFilter/EmployeeArchive 附件/ReportMapping 过滤/StatusBadge/InactiveToggle 逐行复核无缺陷（useInactiveFilter 正确实现 `===0||===false` 缺失当启用；附件走归属校验端点）。
- 本轮新发现但非本轮引入的 UI 规范偏离 1 项（LOW）：`FundsPartyReconcile.vue:277/285/286` 硬编码 `background:#fff`/`#eef3ff`（深色破窗），为 10-30 批次遗留、v719 清零漏网，首次指出、不计入新增缺陷。
- 历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次整体 +1：H-A(erp_db.py 四审批表 0 命中，第17轮)、M-A(sales.py:729/751/752 商品级 ret_map)、H3(CopilotDrawer:206 v-html)/H4(BidRadar:5/66 内联svg)/L5(rebate_settlement:47/155 缺键3)/L6(原生 confirm 17处)/L7(SettlementScheduleTab:265 静默catch)/L10(approvals.py:25 仅_auth)/L12(CopilotDrawer:4176 cp-doc-chip rgba)。本轮闭环 0 项（UI 批次未触遗留点）；L11 构建号 main.js:71='v720' 复核确认仍维护（上轮已闭环）。
- 未提交：前端 src 工作树干净（v707–v720 全入库）；后端 3 carry-over tracked-M（sales.py/funds_db.py/funds.py = 10-29）+ 未跟踪 report_engine/patches/0004–0010/prompts/tools 仍遗留，窗口内无新增。
- UI 规范：新增/合并件合规（零新增硬编码色/v-html/内联svg/原生confirm）；偏离=H4/L12 + 本轮指出的 FundsPartyReconcile 白底。
- 报告落盘：docs/code-review/2026-11-02.md（目录 31→30，删最旧 2026-09-30.md）。

## 最近执行：2026-11-03
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告 2026-10-01.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 11-02 02:00→11-03 02:00。前端 hergent-cn-v2/src 34 提交（v721–v735，158 文件 +5059/−4442，设计系统硬化 + v733移动端竖排/v725加载态/v721表头冻结/v723深色/v722单滚动区 等修复），全部已提交 HEAD `21469660`；后端 hergent-erp/server 窗口内 0 改动（HEAD 仍为 10-29 `0ff0be5`）；根 erp/ 0 改动。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描对 `git diff 574d0702..HEAD` 新增行零命中 v-html(非renderMd)/window.confirm/alert(/JSON.parse/innerHTML/console/内联svg/.catch吞错/新增硬编码#hex（仅 #fff 落 -solid 实心底合法）；v733 竖排修复经核算正确（.task-row flex-wrap:wrap @Workbench.vue:857，根因固定项277.8>277）。
- 本轮闭环 0 项（v721–v735 未触历史遗留）；FundsPartyReconcile 白底偏差经复核系上轮路径误记（真实路径 pages/funds/，当前零命中），非本窗口修复。
- 历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次 +1：H-A(erp_db.py 四审批表 0 命中，第18轮，建表仅 tools/v525-approval-schema.py:46)、M-A(sales.py:729-751 商品级ret_map)、H3(CopilotDrawer:213 v-html)/H4(BidRadar:5/66 内联svg)/L5(rebate_settlement:47/155 缺键3)/L6(原生confirm 17处)/L7(SettlementScheduleTab 静默catch)/L10(approvals.py:25 仅_auth)/L12(CopilotDrawer:4183 cp-doc-chip rgba)。L11 构建号 main.js:71='v735' 已正确维护，不再计缺陷。
- 未提交：前端 src 工作树干净；后端 3 carry-over tracked-M（sales.py/funds_db.py/funds.py=10-29）+ 未跟踪 patches/0004-0010/report_engine/prompts/tools（窗口内无新增，均历史遗留）。
- UI 规范：新增/整改件合规（零新增硬编码色/v-html/内联svg/原生confirm）；偏离=H4/L12/L6 历史项。
- 报告落盘：docs/code-review/2026-11-03.md（目录 31→30，删最旧 2026-10-01.md）。

## 最近执行：2026-11-04
- 模式：严格只读，未改/删/重命名任何代码与配置文件（仅依任务授权删最旧报告 2026-10-02.md 留 30 份），未部署/重启，无 git 写操作（git log/diff/status 仅读）。
- 范围：窗口 11-03 02:00→11-04 02:00。前端 hergent-cn-v2/src 15 提交（v736–v751：品牌主色焕新 v751 / 焦点环 v749+v750 / 预报改数回跳·列拖拽·删列·缩放留白 v737–v746 / 侧栏图标撞车 v747 / 小程序置顶按钮 v748），全部已提交 HEAD `dd9b9099`（+4646/−142，68 文件）；后端 hergent-erp/server 窗口内 0 提交（HEAD 仍为 10-29 `0ff0be5`），但近 7 天 53 个 .py 有 mtime 变动（生产同步/部署产物，非本仓跟踪改动）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。深度逐项核验 v737(`EmployeeArchive.vue:762-783,1266-1312` CLEARABLE_FIELDS+numOrZero+尾部兜底) / v738(`Forecast.vue:14186,14276-14280,14594` --row-bg 统一) / v739-v742(`useColMenu.js:73-82` 面板内滚动不收起) / v741-v743(`Forecast.vue:4965-4969` nonImportByPid 排除主管调整) / v745(`4141-4164` scrollTop/z 换算) / v746(`3429,3486,3489` needFloor 先于击键让路) / v747(`Shell.vue:753,781-788` bar-chart/file-text) / v749-v750(`variables.css:821-825,780-782` 组框接管+内缩) / v751(`variables.css:37,42,48` 令牌) 全部正确落地。风险正则扫描（v-html 非 renderMd / window.confirm / alert( / JSON.parse 裸 / except: / print( / 活动硬编码旧品牌 hex）零命中；旧品牌色 `#06b6d4/#0e7490/#0891b2/#0a5a6d` 在 src 仅存于注释。
- **正向（护栏防孤儿契约）**：本批 11 个 `*.contract.mjs` 全部显式注册进 `tests/run-all.mjs`（401–549 行），且 504 行有自校验（扫描目录比对注册、只认带引号实参）—— 杜绝「加了契约却从不执行」的历史陷阱。
- 本轮闭环 0 项（窗口为功能/视觉批次，未触遗留点）。历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次 +1：H-A(erp_db.py 四审批表 0 命中、仅 tools/v525:46 建表，第19轮)、M-A(sales.py:719/729/751 商品级 ret_map)、H3(CopilotDrawer:213 v-html)/H4(pages/BidRadar.vue:5/66 内联svg)/L5(rebate_settlement.py:47/155 缺键3)/L6(原生confirm 17处)/L7(SettlementScheduleTab:265 静默catch)/L10(approvals.py:25 仅_auth)/L12(CopilotDrawer:4183 cp-doc-chip rgba)。
- 未提交：前端 src 工作树干净；后端 hergent-erp/server 为非 git 工作副本、53 文件近 7 天变动属部署同步；本仓 git status 398 项均为 .workbuddy 工具/记忆文档 + 旧报告索引残留删除标记，**无产品源码未提交**。
- UI 规范：新增/整改件合规（零新增硬编码色/v-html/内联svg/原生confirm）；偏离=H4/L6/L12 历史项。
- ⚠️ 部署提示（非代码缺陷，仅备忘）：v751 上线须 `deploy-frontend-closure.py --push` 补传 assets 后**再 rsync dist/index.html**（脚本不传入口，只跑 --push=假部署）。
- 报告落盘：docs/code-review/2026-11-04.md（目录 31→30，删最旧 2026-10-02.md）。

## 最近执行：2026-11-05
- 模式：严格只读，未改/删/重命名任何代码与配置文件（仅依任务授权删最旧报告 2026-10-03.md 留 30 份），未部署/重启，无 git 写操作（git log/diff/status 仅读）。
- 范围：窗口 11-04 02:00→11-05 02:00。前端 hergent-cn-v2/src 34 提交（v752–v768：报单日配置+死文案改可点入口+跳转收敛 v765–v768 / 品牌报单日横幅与拦截 v765a–e / 撤回后继续修改 v758 / 本期已有单横幅 v759 / 已关闭期次可保存+粘贴落点可视化 v756 / 扫码三件 v761–v762 / 小程序扫一扫入口 v760 / 工具行右键菜单 v753–v755），全部已提交 HEAD `6fba532c`（41 文件 +1144/−205）；后端 hergent-erp/server 窗口内 0 提交（HEAD 仍 10-29 `7d885031`），仅 3 个 tracked-M 为 10-28/10-29 遗留（sales.py/funds_db.py/funds.py，mtime 早于窗口）；根 erp/ 0 改动。
- 结果：高 0 / 中 0 / 低 1（新增，范围外但同源陷阱）。低-新-1 = 后端 mirror `routers/forecast.py:2499` `brand_window_preview` 仍用 `COALESCE(NULLIF(TRIM(order_end),''), order_end_date)` 硬引用缺列 → 对无该列的租户库（tenant_10 仅 12 列）抛 `no such column` 被 except 吞成 `periods=[]`、预览矩阵静默为空；与同窗口已修好的强制路径 `period_brand_windows`（domain/brand_order_window.py:433-445 改 `SELECT *`+按列名 .get）同陷阱类，但仅影响管理端预览、非强制路径，故判低。窗口 diff 风险正则扫描（v-html 非 renderMd / window.confirm / alert( / JSON.parse / 活动 #hex / 裸 except / innerHTML / 内联 svg）零命中。
- 本轮正向核验（所触及历史陷阱均正确落地）：v756 已关闭期次三处闸门对齐（Forecast.vue:4874 periodLocked / :4920 enterEdit / :5969 saveDisabled / :5981 saveEdits 共用 canEditClosedPeriod）；v765c 强制路径按列名取值+全 fail-open（get_config/load_rules/has_unrestricted_brand/period_brand_windows 外层 except 全返放行，has_unrestricted_brand 缺列 fail→True）；v768 GoLink.vue+useGoPage.js 用 goNav 避开与分页函数 goPage 冲突、页名 pageTitle 反查；api() 第二参用 options 对象（Forecast.vue:343 附防御注释），无 `api(url,'METHOD',{})` 形态；v765d 横幅四态常量同源下发。
- 本轮闭环 0 项（v752–v768 功能批次，未触任一遗留点）。历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次 +1：H-A(erp_db.py 四审批表 0 命中、approvals.py:45/70 查孤儿 approval_flows，第20轮)、M-A(sales.py:751 商品级 ret_map)、H3(CopilotDrawer:213 v-html)/H4(pages/BidRadar.vue:5/66 内联svg)/L5(rebate_settlement.py:47 缺键3)/L6(原生 confirm 6处)/L7(SettlementScheduleTab:265 静默catch)/L10(approvals.py:25 仅_auth)/L12(CopilotDrawer:225 cp-doc-chip rgba)。
- 未提交：前端 src 工作树干净（0）；后端 3 个 tracked-M 为 10-29 遗留、非窗口新增；未跟踪为 tools/docs/patches（排除）；本仓 git status 的删除项是历史报告留存清理（非产品码）。
- UI 规范：新增件合规（GoLink.vue 复用 .lnk-btn、useGoPage.js 无渲染层、BrandWindowCard.vue 走 ConfigCard+主题令牌；零新增硬编码色/v-html/内联svg/原生confirm）；仅历史偏离 H4/L6/L12。
- 报告落盘：docs/code-review/2026-11-05.md（目录 31→30，删最旧 2026-10-03.md）。

## 最近执行：2026-11-06
- 模式：严格只读，未改/删/重命名任何代码与配置（仅依任务授权删最旧报告 2026-10-04.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 11-05 02:00→11-06 02:00。前端 hergent-cn-v2/src 18 提交（v769–v784：返利率留空 / 中文短文案竖排修复 / 到货日期·横幅口径 / 通知受众收敛 / 小程序文案 / 纯数字列粘贴防误新增 / 反转 v379 空白覆盖清空 / 粘贴自动取消品牌筛选），全部已提交 HEAD `0a0ef087`（9 文件，+175/−69）；后端 hergent-erp/server 窗口内 0 提交（HEAD `7d885031`）；根 erp/ 0 改动。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描（v-html 非 renderMd / window.confirm / alert( / JSON.parse 裸 / 活动 #hex / 裸 except / innerHTML / 内联 svg）零命中；v783 空白覆盖/v784 筛选松弛/v781 纯数字拦截三处边界均按注释锁死；v769 ret_map 留空显式落0 消除「向前继承费率」真金白银错；v770 `.tag` 全局 nowrap 修复中文竖排（实测 +12px、滚动尺寸不变）。
- 历史遗留未修 10 项（1 高 / 1 中 / 8 低），轮次 +1：H-A(erp_db.py 四审批表 0 命中、approvals.py:45/70 查孤儿 approval_flows，第21轮)、M-A(sales.py:751 商品级 ret_map)、H3(CopilotDrawer:213 v-html)/H4(pages/BidRadar.vue:5/66 内联svg)/L5(rebate_settlement.py:46-48 缺键3)/L6(原生confirm 6处)/L7(SettlementScheduleTab:265 静默catch)/L10(approvals.py:25 仅_auth)/L12(CopilotDrawer:4183 cp-doc-chip rgba)/L13(routers/forecast.py:2499 缺列硬引用·第2轮，自11-05转来)。本轮闭环 0 项。
- 未提交：前端 src 工作树干净（0）；后端 3 carry-over tracked-M（sales.py/funds_db.py/funds.py=10-29）+ 未跟踪 tools/docs/patches（排除）；本仓 git status 423 项多为旧报告 staged 删除+记忆文件，无产品源码未提交。
- UI 规范：新增件合规（零新增硬编码色/v-html/内联svg/原生confirm）；v770 修复中文竖排历史偏离；仅历史偏离 H4/L6/L12。
- 报告落盘：docs/code-review/2026-11-06.md（目录 31→30，删最旧 2026-10-04.md）。

## 最近执行：2026-11-07
- 模式：严格只读，未改/删/重命名任何代码与配置（仅依任务授权删最旧报告 2026-10-05.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log/show/grep 仅读）。
- 范围：窗口 11-06 02:00→11-07 02:00。前端 hergent-cn-v2/src 8 提交（v785 粘贴严格N行全覆盖 / v786→v790 粘贴结果面板三段反转至整块删除 / v791 负数诊断带当前值+一键清0 / v792 粘贴=绝对覆盖接管分摊 / v788 构建号构建时注入+清理两死页面+焦点环收敛 / v789 演示沙箱+生产日期可选），全部已提交 HEAD `7eeb320f`（016c90fb 已为祖先）；后端 hergent-erp/server 窗口内 0 提交（HEAD 仍 `7d885031`）。
- 结果：高 0 / 中 0 / 低 1（新增，潜在）。低-新-1 = v789 生产日期提交门控 `PurchaseOrderForm.vue:1392` `production_date: isExtra('recordProdDate',false)?(r.production_date||''):''`，在「旧单已录生产日期+租户未开开关」场景静默清历史值（:1196 确会载入旧值，可达）；非强制路径、属条件性数据完整性边界，建议老板定语义。风险正则扫描全窗口新增行零命中（仅 main.js 一处合法启动版本播报 console.info）。
- 本轮闭环 1 项（纠正上轮误带）：L13 = `brand_window_preview` 硬引用缺列 `order_end_date`，经全仓 grep（含 `git log -S`）复核**在 hergent-erp 产品源码中从未存在**（forecast.py 仅 1 处 COALESCE 作用于 forecast_template_exports），11-06 报告的「第2轮」为误带（疑似更早由 production 镜像快照 grep 得来后未本仓复核即向下复制）⇒ 判已消解、移出清单。另 v788 主动撤掉 main.js 手工构建号硬编码（历史 L11 同族），非清单项不计入闭环。
- 历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次 +1（H-A 第22轮 / M-A·H3·H4·L5·L6·L7·L10·L12 多轮）；L13 消解移出。L6 本轮重数=11 处原生 alert（window.confirm 已全部迁 store.confirm）。
- 未提交：前端 src 工作树干净（0）；后端 3 carry-over tracked-M（sales.py/funds_db.py/funds.py=10-29）+ 未跟踪 patches/tools/prompts（排除）；本仓 git status 10 tracked-M 均为 .workbuddy 记忆/镜像 + docs，无产品源码未提交；阶段1「库存写入点收敛」补丁仅沙箱验证 61 判据、未落地后端仓、未部署。
- UI 规范：新增件合规（variables.css 令牌化焦点环、PurchaseOrderForm 全主题令牌、无新硬编码色/v-html/内联svg/原生confirm）；仅历史偏离 H4/L12。
- 报告落盘：docs/code-review/2026-11-07.md（目录 31→30，删最旧 2026-10-05.md）。

## 最近执行：2026-11-08
- 模式：严格只读，未改/删/重命名任何代码配置（仅依任务授权删最旧报告 2026-10-06.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log/show/grep 仅读）。
- 范围：窗口 11-07 02:00→11-08 02:00。前端 hergent-cn-v2/src **0 提交但 15 文件未提交**（v801/v802 品牌色 + v803 期次名派生 + v804/v805 条码放开编辑，+375/−185）；根/public 4 tracked-M（index.html 切 favicon-v3 + legal 两页）+ 2 untracked favicon（v2/v3）；后端 hergent-erp/server 窗口内 0 提交（HEAD 仍 `7d885031` @10-29），3 carry-over tracked-M（sales.py/funds_db.py/funds.py）未变。
- 结果：高 0 / 中 0 / 低 2（新增，均非功能故障）。低-新-1 = 品牌色 33 处 `rgba(15,118,110,…)` 字面量绕过 `--p-rgb` 令牌（仅 1 处走令牌）+ `ProductArchive.vue:2098` 兜底值过期 `111,173,168`；低-新-2 = favicon.svg（tracked-M 改过）与 favicon-v2.svg（untracked）孤儿化，index.html 已切 v3。风险正则扫描（alert/v-html/内联svg/JSON.parse/except）对 src diff 新增行全 0 命中。v804/v805 已读 `res.barcode_warning` 确认前后端条码契约接通；buildPeriodName 已接入 Forecast.vue（非死代码）。
- 本轮闭环 0 项（品牌/条码/期次名批次未触任一遗留点）；L6 因 printable.js 在改动集内重新计数仍 11 处、坐标不变；H3(:213)/L12(:4183) 在改动文件内但未被改动、复核仍在。
- 历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次 +1：H-A(erp_db.py 四审批表 0 命中，第23轮)、M-A(sales.py:751 商品级 ret_map)、H3(CopilotDrawer:213 v-html)/H4(BidRadar:5/66 内联svg)/L5(rebate_settlement:47 缺键3)/L6(原生alert 11处)/L7(SettlementScheduleTab:265 静默catch)/L10(approvals.py:25 仅_auth)/L12(CopilotDrawer:4183 cp-doc-chip rgba)。
- 未提交（本轮重点风险）：前端 src 15 + 根/public 4 + favicon 2 全部未提交，而 v801/v802 品牌色按工作记忆已上线 hergent.cn ⇒ 生产已跑代码与 git 源码漂移；建议尽快提交。后端条码护栏（_clean_barcode/update_product/forecast_barcode_units）未在被扫后端工作树，是否进 hergent-erp git 属「生产已部署但 git 没有」→ 转 prod-inspection。
- UI 规范：新增件合规（主色 #0f766e 十档同源、深色反向取档、零调色板外色/v-html/内联svg/alert）；唯一偏离=低-新-1 令牌绕过（工程纪律类，非视觉）。
- 报告落盘：docs/code-review/2026-11-08.md（目录 31→30，删最旧 2026-10-06.md）。

## 最近执行：2026-11-09
- 模式：严格只读，未改/删/重命名任何代码与配置（仅依任务授权删最旧报告 2026-10-07.md 留 30 份），未部署/重启，无 git 写操作（git status/diff/log 仅读）。
- 范围：窗口 11-08 02:00→11-09 02:00。前端 hergent-cn-v2/src 1 提交（v820–v823 预报来源契约统一 + 小程序三页改版快照，HEAD `78f7b68`@11-08 22:44）+ **26 未提交修改文件 + updateAssets.js 未跟踪**；后端 hergent-erp/server 窗口内 0 提交（HEAD 仍 `7d885031`@11-03，仅 3 carry-over tracked-M）；根 erp/ 无变动。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描（v-html 非 renderMd/window.confirm/alert(/JSON.parse/except:/innerHTML/活动旧品牌#hex）对 `78f7b68^..HEAD -- src` 与未提交 `git diff -- src` 全部新增行零命中。核心新逻辑逐行复核无缺陷：sourceScope.js（isWebSourceRow 与 v741 旧判据逐字等价）、date.js（buildPeriodName/periodNameHasBothDates 正则正确）、useAppUpdate.js+updateAssets.js（isStale 双入口比+误报防护）、ProductArchive.vue 条码放开（BARCODE_RE 同源/FIELD_CN:1021/errors 赋值:1649:1806/EDIT_FIELDS 补齐 v277 同类漏项）、Forecast.vue v823（curNI 改 isNonImportSource:179 与后端同源）。
- 本轮闭环 0 项（窗口内无历史遗留被修复）。
- 历史遗留未修 10 项（1 高 / 1 中 / 8 低），轮次整体 +1：H-A(erp_db.py 四审批表 0 命中、approvals.py:45/70 查孤儿 approval_flows，第24轮)/M-A(sales.py:751 商品级 ret_map)/H3(CopilotDrawer:213 v-html)/H4(BidRadar:5/66 内联svg)/L5(routers/rebate_settlement.py:47 OFFSET_LABELS 缺键3)/L6(原生alert 11处)/L7(SettlementScheduleTab:265 静默catch)/L10(approvals.py 原:25 仅_auth——本轮复核锚点漂移：当前 :25=DEFAULT_FLOW、全文件无 _auth 函数，⚠️待确认是否仍成立)/L12(CopilotDrawer:4183 cp-doc-chip rgba)/L-品牌(src 33 处 rgba(15,118,110) 绕过 --p-rgb，第2轮·自 11-08 转来)。
- 未提交：前端 src 26 M + updateAssets.js untracked（v801/v802 品牌色+v803 期次名+v804/v805 条码放开+v808 部署自检双入口+v820–v823 预报来源契约，全部未进 git）；根/public 4 tracked-M + favicon 2 untracked 延续 11-08；后端 3 carry-over tracked-M 未变。v801/v802 按记忆已上线 hergent.cn ⇒ 生产代码与 git 漂移加剧（转 prod-inspection）。
- UI 规范：新增/整改件合规（零新增 v-html/alert/内联svg/裸except/活动旧品牌hex；CopilotDrawer 11 处 #06b6d4→#0f766e 迁移；MonthlyAchvChart 语义色 #f59e0b/#16a34a/#dc2626 非品牌色）；唯一偏离=品牌令牌绕过(33处)+历史 H4/L12。variables.css:581 `--p-rgb:111,173,168` 与 ProductArchive.vue:2098 兜底现已一致（11-08「兜底过期」子项消解）。
- 报告落盘：docs/code-review/2026-11-09.md（目录 31→30，删最旧 2026-10-07.md）。

## 最近执行：2026-11-10
- 模式：严格只读，未改/删/重命名任何代码与配置文件（仅依任务授权删最旧报告 2026-10-08.md 留 30 份），未部署/重启，无 git 写操作（git log/diff/status/grep 仅读）。
- 范围：窗口 11-09 02:00→11-10 02:00。前端 hergent-cn-v2/src 提交 v826–v833（全站冗余文案清理 A~F 六组 + 报单小程序 C 组 + 文案审计器接构建/发版闸门，HEAD `85635741` @11-09 15:50，全部已提交，43 文件 +79/−93）；后端 hergent-erp/server 窗口内 0 提交、近 7 天 0 .py 改动（出扫描范围）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则扫描（v-html 非 renderMd/window.confirm/alert(/JSON.parse/except:/console./innerHTML/内联svg/活动旧品牌#hex）对 `78f7b68..HEAD -- src` 与未提交 `git diff -- src` 全部新增行零命中（仅命中文件名头 OpenApiConsole.vue 与品牌色历史注释/十档令牌定义）；v826–v833 逐文件复核为纯文案删改（删冗余副文案/🔴标记/重复说明），无 `<script>` 逻辑、无结构破坏；窗口内两处未提交改动态为 v809「光晕」CSS 修复（InboundList.vue:445 / BrandWindowCard.vue:241 `border-color:transparent`），属改进非缺陷。
- 本轮闭环 0 项（文案清理批次未触遗留点）。L10 经复核消解移出：直读 approvals.py 现为 DOC_TABLES(:21)+DEFAULT_FLOW(:28) 结构、全文件无 `_auth` 函数 ⇒ 原判定所依代码已随重构消失，属历史误带（非本轮修复、不计入闭环）。
- 历史遗留未修 9 项（1 高 / 1 中 / 7 低），轮次整体 +1：H-A(approvals.py:45/70 查孤儿 approval_flows、erp_db.py:14914-14917 建异名孤儿表、approval_flows 无 CREATE，第25轮——已用绝对路径 /Users/zhangjunfeng/Documents/hergent-erp 复核确认，早前相对路径误判「零命中」已纠正)/M-A(sales.py:751 商品级 ret_map)/H3(CopilotDrawer:213 v-html)/H4(BidRadar:5/66 内联svg)/L5(routers/rebate_settlement.py:47 OFFSET_LABELS 缺键3)/L6(原生alert 11处：printable.js:81/FundsPartyReconcile.vue 5/OpenApiConsole.vue 2/ReportBuilder.vue 3)/L7(SettlementScheduleTab:265 静默catch)/L12(CopilotDrawer:4183 cp-doc-chip rgba)/L-品牌(src 33 处 rgba(15,118,110) 绕过 --p-rgb，第2轮·自 11-08 转来)。
- 未提交：前端 src 27 M + updateAssets.js untracked（v801/v802 品牌色+v803 期次名+v804/v805 条码放开+v808 部署自检双入口+v820–v823 预报来源契约+v809 光晕）；根/public 4 tracked-M + favicon 2 untracked 延续 11-08；后端 3 carry-over tracked-M（sales.py/funds_db.py/funds.py=10-29）未变。v801/v802 按记忆已上线 hergent.cn ⇒ 生产代码与 git 漂移加剧（转 prod-inspection）。
- UI 规范：新增/整改件合规（零新增 v-html/alert/内联svg/裸except/活动旧品牌hex；删 🔴 emoji 反更贴合非技术读者）；唯一偏离=品牌令牌绕过(33处)+历史 H4/L12。
- 报告落盘：docs/code-review/2026-11-10.md（目录 31→30，删最旧 2026-10-08.md）。

---
## 2026-11-11 02:00 执行（第 27 轮）
- 模式：严格只读。未改/删/重命名任何代码与配置文件（仅依任务授权删最旧报告留 30 份）；未部署/重启；无 git 写操作（git log/diff/status/grep 仅读）。
- 范围：窗口 11-10 02:00→11-11 02:00。**本窗口零新增代码改动**：`git log` 该区间无提交（HEAD 仍 `85635741` @11-09 15:50）；`find -mtime -2` 扫描范围内仅命中 `dist/`（排除）；全部未提交源码 mtime 早于 11-09（carry-over）。后端 `hergent-erp/server` 近 7 天 0 .py 改动（出范围）。
- 结果：高 0 / 中 0 / 低 0（新增缺陷）。风险正则对未提交 `git diff -- hergent-cn-v2/src` 全部新增行零命中（v-html 非 renderMd / window.confirm / alert( / 裸 JSON.parse / 裸 except: / console. / innerHTML / 内联<svg / 活动旧品牌#hex 均无）；仅命中 renderMd 主路径 v-html（已在 H3 历史项登记）。
- 本轮闭环 0 项（窗口无改动）；9 项历史遗留经直读复核全部仍存在、无一消解。H-A(approvals.py:45/70 查孤儿 approval_flows、erp_db.py:14914-14917 建异名孤儿表、approval_flows 无 CREATE，第26轮——用绝对路径 /Users/zhangjunfeng/Documents/hergent-erp 复核确认仍成立)/M-A(sales.py:751 ret_map.get(pid,0.0))/L5(rebate_settlement.py:47 OFFSET_LABELS 缺键3)/H3(CopilotDrawer:213 v-html)/H4(BidRadar:5/66 内联svg)/L6(原生alert 11处)/L7(SettlementScheduleTab:265 静默catch)/L12(CopilotDrawer:4183 rgba)/L-品牌(src 33 处 rgba(15,118,110) 绕过 --p-rgb，第2轮)。
- 未提交：前端 src 26 M + updateAssets.js 未跟踪（v801/v802 品牌色+v803 期次名+v804/v805 条码+v808 自检+v820–v823 预报契约+v809 光晕，全 ≤11-09 carry-over）；hergent-cn-v2/public 2 未跟踪 favicon-v2/v3；后端 3 carry-over tracked-M（sales.py/funds_db.py/funds.py=10-29）未变。另有本仓旧 code-review/prod-inspection 旧报告磁盘已删、git 仍标 D（自动化清理未提交，非代码）。v801/v802 按记忆已上线 hergent.cn ⇒ 生产代码与 git 持续漂移（转 prod-inspection）。
- UI 规范：未提交/已提交件合规（零新增 v-html/alert/内联svg/裸except/活动旧品牌hex）；现存偏离均为历史遗留（L-品牌+H4+L12）。
- 报告落盘：docs/code-review/2026-11-11.md（目录 31→30，删最旧 2026-10-11.md；注 2026-10-12.md 已于更早轮次缺失）。
