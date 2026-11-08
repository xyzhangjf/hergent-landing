# Hergent 记忆索引

> 完整原文存档：`topics/memory-index-full-2026-11-06.md`。本文件为压缩索引；查细节先搜该存档，再按域指针进 `topics/*.md` / `memory/YYYY-MM-DD.md`。

## 阶段 1（进销存交易一致性）部署状态 ✅（已上线）
- **第 3/4/5 项已落地生产**（状态白名单 / 字段锁+乐观锁 / doc_versions 时间线，2026-11-07 11:08 上线）；**第 1 项「库存写入点收敛」部署跳过**（生产自建 `stock_ledger` 等价实现，`write_stock_movement` 死代码不部署）。
- 🔴 **生产已漂移 + `stock_ledger.py` 已从生产删除**：拉 `prod-src-latest` 比对发现生产比 11-06 快照多了预付款(`purchase_prepayment_create`)/预测召回(`forecast_recall_allowed`)/员工附件(`employee_attachment_*`)；且 `db/queries/stock_ledger.py` 已不在生产——现库存余额仅 `reserve.py` 维护 `inventory_balance.reserved_qty`，`actual_qty` **不再**由采购/销售确认滚动（潜在回归，待单独评估，非阶段1引入）。
- **上线候选 = `prod-merge`（= 当前生产 prod-src-latest + 仅阶段3/4/5 增量 hunk，经 `rebase-filtered.py` 过滤掉会删生产函数的 hunk）**：零生产函数丢失、零 `write_stock_movement`/非安全 `production_date` 泄漏、394 个 .py 全编译通过。
- **验收**：行为 harness 13/14 步通过；第 14 步 `stock_ledger` e2e 失败＝测试的是 dev-only 模块（`stock_ledger.py` 已从生产删除）且假设 11-06 架构，**非候选缺陷**；状态机/字段锁/doc_versions 与链路演练均全绿。**🟢 2026-11-07 11:08 已上线**：老张授权(A)后 scp 6 文件到 `/opt/hergent-erp/`(FLAT)+`chown`+清`__pycache__`+`systemctl restart`；双侧 md5 6/6 全等、`/api/health` 200、产线 417 py 编译通过、重启日志零报错、`doc_state.py` 产线干净导入；本次未跑 `rebuild_balances()`。回滚底牌：`/tmp/hergent-bak-20261107`(5 文件生产版)+本地全量快照 `prod-src-latest`。
- 部署增量 = 6 文件（5 改+1 新 `doc_state.py`）：`db/queries/{approvals,purchases,sales,doc_state}.py` + `erp_db.py` + `server.py`（生产 FLAT 布局 `/opt/hergent-erp/`）。
- 🔴🔴 **11-07 那次部署把生产回退了**（2026-11-08 查清）：`prod-src-latest` 的 md5 `7f0603c1`/时间戳 `Nov 5 13:47` **与 `/tmp/hergent-bak-20261107/erp_db.py` 完全相同** ⇒ 该目录**就是「11-07 部署前的生产」**，不是本地开发版（同名误导，别再当本地用）。它 23 800 行，而顶替它的 `prod-merge` 只有 23 718 行 ⇒ **少 82 行**，合并基线取的不是 11-07 前的生产。丢掉的是 `erp_db.py` 的 v670 永辉代码/v673 下单日/`apply_unit_order` 接线/`summary` 三字段 + `server.py` 的员工档案 `allowed` 8 键×2 与 `_clearable` 白名单（v706+v737，老板亲报的「岗位删空又变回来」bug 复活）。铁证：`backups/unit-order-20261031-003533/erp_db.py` 含该迁移、生产库 `products` 已有 `yonghui_code` 列且 77/187 行有真数据、`db/queries/products.py` 与 `routers/data.py` 配套仍在。**教训：整体覆盖 `erp_db.py`/`server.py` 前必须核「被替换版是功能超集」，看 diff 的正向（丢了什么）而非反向（加了什么）。**

## 🟢 预报来源解耦 期 1 + P1（v817，2026-11-08 13:32 已上线）
- 生产 `erp_db.py` md5 **`208808b15c34e5b9fdafeff31bcac71b`**（23 812 行），与本地 `.workbuddy/stage2/v816-src/erp_db.py` 逐字节一致；🔴 **生产基线上移，已比 `prod-src-latest` 快照新 —— 下次改造重新拉生产，别拿旧快照当基线**。
- `forecast_submissions` 新增 `source TEXT DEFAULT ''`，回填 295 行（`导入`→web 260 / 真实角色→mini 35 / `主管调整`→0）；`role` 分布一字未变；期 1 **只写不读** ⇒ 业务口径零变化。
- 🔴 P1：`FORECAST_IMPORT_SCOPE_SQL` → `role IN ('导入','主管调整')`（原先「写入两个值、只清理一个值」⇒ 减单行逐次叠加且指纹看不见）。**该常量生产里曾定义两次**（19 994 被覆盖 / 21 945 生效），已删重复定义；静态守卫 **G2 只允许定义一次**（按唯一定义判定，禁取并集，否则假绿）。
- 指纹实测**未变**（新旧 `rev` 同期次同值）⇒ 本次上线用户零感知，无需提前打招呼。
- 期 2（11 读点 `role`→`source`）+ 11-07 回补 = **v819，2026-11-08 17:46 已上线**（见下节）。期 3 电脑代录行 `role` **留空**（已拍板，连带要审 `GROUP BY role`、`import_router`、小程序空 role 文案）。
- 方案/上线记录 `docs/预报来源字段解耦-立项与期1交付-2026-11-08.md`；脚本 `.workbuddy/tools/v816-forecast-source-{migrate,verify,func}.py`。回滚：`/tmp/hergent-bak-20261108/erp_db.py.prod` + `/opt/hergent-erp/tenant_1.db.bak-20261108133142`。

## 🟢 v819 已上线（2026-11-08 17:46）：期 2 读点切换 + 11-07 部署回补
- **生产基线再上移**：`erp_db.py` = **`d2069d934046f9597c8eb5575dfd6aa9`（23 925 行）**、`server.py` = **`49851cd8efc6d3af61a4f42ce2811fd4`（6 810 行）**。另 5 文件 md5 见 `docs/预报来源期2与11-07回补-v819-2026-11-08.md` §7.2。**下次改造重新拉生产**。
- 🔴🔴 **306 行的真相 = 11-07 部署把生产回退了**，不是"本地欠着没发"。`/tmp/hergent-bak-20261107/erp_db.py`（md5 `7f0603c1`、Nov 5 13:47）就是 11-07 前的生产真身，与 `.workbuddy/stage0/prod-src-latest/` **同一份** ⇒ **那个目录虽然叫 prod-src，实际是"11-07 前的生产快照"，不是本地开发版，以后别拿它当本地基线**。铁证：机房 `backups/unit-order-20261031-003533/` 含 v670 迁移，生产库 `products.yonghui_code` 已有 77/187 行真值。
- 回补内容：`v670 yonghui_code`(L1179) / `v673 order_days`(L1193) 迁移 + summary SQL 三字段（`22607 yonghui_code`、`22610 order_days`、`22580 import_name`）+ `server.py` 员工 `allowed` 8 键×2 与 `_clearable`（治「岗位删空又变回来」）。
- 期 2：`FORECAST_IMPORT_SCOPE_SQL = "source IN ('web','web_adjust') AND ..."`（**唯一定义 L22105**）。**AST 守卫扫生产 265 个 .py = 0 违规**；残留 8 处 `role='导入'` 全在注释/docstring，**不是漏改**。
- 验证：指纹 25/25 期逐字节不变（用户零感知）；期 2 冒烟 17/17；回补冒烟 24/24；server AST 13/13；补丁 dry-run + 应用后逐字节一致。
- 回滚：`/tmp/hergent-bak-20261108-v819/`（7 个 .py + `tenant_1.db` 在线备份 56MB）；**库无需回滚**（无 DDL、无写数据）。
- 🔴 **ERP 生产端口是 `8700`，不是 8000**（`[ERP] http://0.0.0.0:8700`）。探活前先 `journalctl -u hergent-erp | grep -e "Uvicorn running"` 或 `ss -lntp` 确认，别凭记忆打端口（这次打 8000 八次全 000，差点误判启动失败）。
- 部署纪律加固：整体覆盖 `erp_db.py`/`server.py` 前，必须确认被替换版本是**超集**，并用 `diff` 的**正向**（丢了什么）而非反向（加了什么）核一遍。

## 🟢 预报汇总表编辑态合计全空（2026-11-08 18:48 **已修复上线**）
- 根因：`f5286a2c`(10-31 22:42) 把 `import ForecastAgg` 整行替换成 `import ForecastHeadCell`，模板 15 个 `<ForecastAgg>` 一个没删；`<script setup>` 不自动注册 + Vite 无 `unplugin-vue-components` ⇒ 编译成 `resolveComponent("ForecastAgg")` ⇒ 空元素，**构建/页面都不报错**。
- **编辑态特有**的原因：展示态(`:494`)表尾 `:845` + 汇总条 `:873` 全走父模板直接插值；编辑态(`:911`)表尾 `:1279` + 汇总条 `:1611` 的 15 个槽位 100% 是 `<ForecastAgg>`。计算 `aggTotals`(:3645)、传递 `rowCtx`(:14389)、状态切换、列配置**全部正常，已排除**。
- 线上铁证：`hergent.cn/assets/Forecast-CpWkF0MA.js` 里 `bw("ForecastAgg")`；12 个 kind 的模板/chunk 计数相等（实现未进包）。`erp.hergent.cn` 的 `main-CWrK_ez4.js` 只是旧壳（`_v2Nav('forecast')`），不在此范围。
- 修复 = 补一行 import + `npm run build` + 重发前端静态资源；组件/`rowCtx`/后端/DB 都不动。**与 v819 无关**。
- 报告 `docs/预报汇总表编辑态合计不显示-排查报告-2026-11-08.md`（§9 上线记录 / §9.8 闸门接入）；守卫 `.workbuddy/tools/forecast-agg-import-guard.py`（G1/G2/G3，已双向自证）。🟢 **18:5x 已接入发版流程，不用再手工记着跑**：`package.json` 加 `postbuild` + `guard:forecast`（都带 `--strict`），`deploy-frontend-closure.py --push` 第一行强制过守卫、失败 `exit 3` 绝不进 rsync。**不挂 `prebuild`**（守卫读 dist，构建前是旧产物必误报）。守卫新增 `--strict`：默认模式「找不到入口/Forecast chunk」是跳过不算失败，作为闸门会假绿（构建中断/入口没引用预报页都放行），接入点强制严格。不带 `--push` 的纯体检行为不变；`HG_GUARD_ROOT` 可指定检查目录（沙箱自证用）。
- 🟢 **已上线**：`Forecast.vue:2890` 补 import（`git diff` 增量仅 1 行）→ `npm run build` 6.22s → 新入口 `index-bof82bun.js` / `Forecast-B-kUZ3Tq.js`（510 808 B）。闭包补传 **278 文件 / 3.49 MB**（线上缺 161，**无 `--delete`**），先补资源后换 `index.html`；双侧 md5 3/3 全等；线上产物喂守卫**全绿 exit 0**；首页 `no-cache, no-store` ⇒ 刷新即生效。回滚底牌 `/tmp/hergent-front-bak-20261108/index.html`（旧 chunk 全留）。
- 🔴 前端部署纪律：`root /opt/hergent-cn-v2`；**闭包补传**（`deploy-frontend-closure.py`，从 `dist/index.html` 递归算依赖，不是全目录也不止「改动那几个」）；`emptyOutDir:false` 故每次 build 全部 hash 变（162 新文件属正常），换 `index.html` 前必须复检闭包 278/278 全 200，否则整站白屏。nginx 对缺失 assets 返 404 ⇒ HEAD 体检可信。
- 🔴 同类坑第三次：`Forecast.vue:2910` 注释早已写过 v557/v603「漏 import 构建照过、运行时渲染空元素」。`<script setup>` 里所有 PascalCase 标签都要有显式 import。

## 🔴🔴 最高频硬判据（首句＋去哪查）
- **状态机三套只有业务表 `status` 真**：`approvals.py`/`document_states` 影子表是假。收口唯一源 `doc_state.py`；守卫两层；正则 `(?<![_A-Za-z])status`；白名单须装下现有业务（调拨 `draft→completed` 合法、销售 `signed→cancelled` 放行）。
- **字段锁与状态白名单同源**：`_phase`（full/submitted/terminal）/`editable_fields`/`assert_no_locked_fields`；草稿整单可改、提交后锁核心只留安全字段＋同仓、终态仅安全字段；乐观锁复用 `status` 令牌（`UPDATE … WHERE id=? AND status=?`，rowcount=0 报「刚被别人改过状态」），**不新增列**。
- **doc_versions 时间线不新增物理列**：惰性 `CREATE TABLE IF NOT EXISTS`；`version` 按 `(doc_type,doc_id)` `MAX+1`；状态跃迁留痕挂 `set_doc_status` 单一源。
- 前端粘贴/网格判据（writeCellVal/qtyCellTakeOver、粘贴＝绝对覆盖、严格 N 行、面板已删等）**见完整存档**，不在后端范围。
- 库存写入点＝13 个（非 6）等**见完整存档**。

## 🔴 阶段 0 线上核实（2026-11-06，仍有效）
生产 `inventory_logs` 281 条全 10-29 opening 快照＝假绿；生产非 git 仓且领先；`status` 全无 CHECK；只保存草稿不写库存⇒入库确认/发货才长流水。

## 部署纪律（全文 `topics/deploy-ops.md`）
ERP 后端 FLAT `/opt/hergent-erp/`；scp 具名文件→`chown hergent:hergent`→清 `__pycache__`→`systemctl restart hergent-erp`→`/api/health` 探活→双侧 md5。**禁用整目录 rsync `--delete`**（会删 `hermes-engine/` 等运行时目录）。**生产领先本地、严禁 git 仓反向覆盖**。

## 路由 / 主体 / 本机坑
- 后端 `topics/backend-invariants.md`（`execute_tool` 返回键 `success`、改角色权限走 `POST /api/role-permissions`）｜主体 `hergent-cn-v2`+`hergent-erp`(FastAPI+SQLite)；脱敏红线：返利率/进货价/客户名/区域销量/厂家政策。
- 本机坑：`grep "A\|B"` 静默失效⇒一律 `grep -E`｜`| head/tail` 截掉决定性命中｜`git commit -m` 含 `{}`/反引号静默失败⇒`-F`｜`patch` 不加 `--batch -f`+`stdin=DEVNULL` ⇒ SIGTERM(exit137)｜zsh `${PIPESTATUS[0]}` 恒空⇒用 `> file; RC=$?`。

## 🔴 品牌色 v801 单一事实源（2026-11-07，已上线 hergent.cn）
- **唯一主色 `#0F766E`（沉稳青绿 H175°）**。v800 曾改深青蓝 `#0e7490`，用户实看整套界面后判定「还没有青绿好看」，v801 改回青绿；**保留 v800 建立的十档色阶结构**，不是回退到 v751 零散令牌。桌面/小程序/PWA/Web 图标与界面主色同色。WorkBuddy 品牌色实测 `#00C29A` 不采用（白字 2.29:1 不过 AA）。
- Web `--brand-1..10`（结构沿用 v800，基准重算）：`#f5faf9 #ecf4f3 #dbeae9 #c3dddb #9fc8c5 #6fada8 #3f918b #0f766e #0c615a #0a4c46`。语义**全部按档位**：`--p`=7、`--p-dark/--p-solid/--chart-1`=8、`--p-solid-h`=9、`--p-ink`/小程序 `--brand-ink`=10 `#0a4c46`、`--p-bg`=`rgba(15,118,110,.10)`、`--p-rgb`=`15,118,110`。
- 🔴 **v802 深色段 `:root.dark` 反向取档**（2026-11-07 已上线）：`--p`=7 `#3f918b`、`--p-dark`=6 `#6fada8`、`--p-ink`=5 `#9fc8c5`、`--p-rgb`/`--p-border`/`--chart-1`=6；`--p-solid`=8、`--p-solid-h`=9、`--p-bg` 不反转。深底不能照搬浅色暗档（brand-8 对 `#1c1c1e` 仅 3.11:1）。改前深色段是 v735 亮青系 `#22d3ee`/`#06b6d4`(H189°)，与青绿实心底跨色系 ⇒ 进销存「全部」按钮出现异色光圈。`.chip.on` 边框已收成 `var(--p-solid)`、键盘焦点环保留；深色读数 `--p-ink` 压 `--p-bg` 8.62、`--p-dark` 对 bg 6.66。脚本 `.workbuddy/tools/apply-chip-dark-v802.py`。
- 小程序四档 tint：`--brand-bg #ecf4f3` / `--brand-border #b7d6d4` / `--brand-ink #0a4c46` / `--brand-mute #9fc8c5`；原生载体 5 处 + 两张 tabBar PNG 必须同批。
- 对比度：brand-8 白字 5.47、brand-9 白字 7.31、`--p-ink` 压 `--p-bg` 8.54（闸 ≥7）、小程序横幅正文 8.81、brand-7 压白 3.73（UI 闸 ≥3）。
- 换色必同步：Web 令牌(**浅深两套，深色段 5 个语义令牌 + --chart-1 + LossDashboard 组件级深色图表色 + --p-rgb fallback**)+硬编码+legal 两页、小程序 tint/原生载体/PNG/`CLAUDE.md`/`@keyframes` 字面量、两套守卫（`check-tokens.mjs` ≥7:1、`check-miniprogram-brand.mjs` 的 BRAND/STALE/STALE_TINT/TINTS/BASES/tb/inkOnTint）、契约测试 tint 锚点。改造脚本 `.workbuddy/tools/apply-brand-v801.py`（可复现），对照板 `.workbuddy/artifacts/brand-scale-v801.html`。
- Web 的 `.svg` 带 `immutable` 一年强缓存 ⇒ 换图标必须**改文件名 + 改全部 4 处引用**（v1→v2→v3）。小程序改源码后必须重新上传代码包发布（换头像无效）。Flutter PWA 资产就绪但从未构建部署。
- 设计判据沉淀：色卡/小面积图标上的「高级」≠ 整套界面观感；深青蓝铺满按钮/图表易冷闷，青绿暖且耐看。「主色离状态色 14°」不足以推翻审美偏好，状态色可另拉开。
