# Hergent 记忆索引（只放「下次开工必须知道」）

> 本文件自动注入，**必须保持短**。详细判据在三个分册里，开工前按需读：
> - `memory/RULES-REF.md` —— **技术铁律**（后端事务/错误返回/前端格子/布局/表格/重构/**路由登记与审批闸**/工资/客户/地图/部署/本机坑）
> - `memory/MODULES-REF.md` —— **业务模块判据**（货损 F/J/K、预报快照与减单不分摊、状态机、库存、审批）
> - `memory/YYYY-MM-DD.md` —— 逐日过程、备份名、验证细节
> 改任何模块前，先读对应分册，别凭印象。

## 当前状态（2026-11-19）

- **架构**：FastAPI + SQLite 多租户（`erp.db` 管租户/会话 + `tenant_N.db` 业务），Vue3.5/Vite 前端，生产 `root@47.113.224.140` / `hergent.cn`。
- **工资/提成已上线**（P0–P4 全完成）：`PayrollModule.vue` 四 tab + `routers/payroll_module.py`。本质＝**导入已算好的工资表 + 展示 + 提成单据化 + 留痕**，不自动算新工资。老板三决策：一月一份 / 定稿本季做 / **舟谱只用于进销存 ⇒ 舟谱同步砍掉，改手工录入**。
- **档案对标舟谱：阶段一 + 二 + 三全部完成**
  - 1.0 重复列口径 / 1.1 五组页签 v974 / 1.3 附件 v975 / 1.4 停用删除 v976 / 1.5 导出 + 2.1 片区树 + 2.2 深筛 + 2.3 批量 + 2.4 保存并新增 v977
  - 3.1 拆 `ProductArchive` v979（2,715 → 1,418 行，6 组件 + `utils/productPack.js`；新旧版 75 项测量差异 0、11 张截图逐像素一致）
  - 3.2 所属连锁 + 3.3 标签字典化 v978
  - 3.4 客户地图 v979（已上线，真机 16 项全绿）—— **卡外部条件：等老板给腾讯位置服务 key**，配 `TMAP_KEY` 后可真打点，再做跑店路线规划
- **阶段四**：**4.1 客户敏感字段审批闸 ✅(v980)** —— 信用额度/账期/结算方式非 boss 改则入队待审；⚠️ 702 客户 100% 现结、额度全 0 ⇒ 这闸现在没流量，价值在「以后有赊销」和「卖给别人」。**4.3 多租户数据隔离验证 ✅(v981)** 见第 13 条。**4.2 期初录入 7 项已由 S3 完成 ✅(v983)**，见下方 S2–S5 条。
- **档案管理对标舟谱 S1 ✅(2026-11-19 已上线)**：S1.1 商品档案加上次售价/上次采购价两派生列+详情价格轨迹（后端 `POST /api/products/last-prices-batch`，采购价后端按 data 权限抹空，价格不舍入）；S1.2 单位档案 `/archive/units` 只读聚合（不建表，权威在 products 主档）；S1.3 客户档案「信用管控」只读查看弹窗（零写，ar_balance 如实标应收余额）；S1.4 价格方案核验=**毛利率档（crm.py 有 GET+POST、表 3 行）非"命名价盘方案"**，故暂不做（⚠️ 曾误记"无端点/孤儿表"，2026-11-19 已更正）。详见 `docs/design-review/2026-11-18-档案管理对齐舟谱/`（含§九逐项核对与6处核查偏差）与当日日志。生产真机 279/279 全 200、入口与 Archive chunk md5 双侧一致。
- **档案管理对标舟谱 S2–S5 ✅(2026-11-20 v983 已上线，四阶段全完)**：S2 通用字典 `/archive/dicts`（8 类一页驱动，`routers/dicts.py` `DICTS` 单一配置源）；S3 期初建账 `/archive/opening`（7 项 + 三条平衡校验 + `opening_periods` 锁定状态机，解锁必填原因走 `entity_change_logs`）；S4 商品标签（`data.py` 加 `tag` 筛选 + 商品档案标签列/筛选）；S5 自定义字段 `/archive/fields` + 三类档案弹窗面板（`fields.py`，`/api/fields/meta` 必须过滤 `is_system=1` 否则表单出现两个「商品名称」）。**真正新建只有 2 张表**（`opening_periods`、`custom_field_values`）。详见计划文档 §10。
- **v984 侧栏按舟谱业务分区重排 ✅(2026-11-20)**：原「基础字典」1 个入口 → **8 个业务入口**（账户管理/费用类别/收入类别/调账类型/结算期限/会计科目/业务类型/标签维护），同指 `/archive/dicts`、靠 `q:{type}` 区分（`entryMatches` 逐键比 ⇒ 各亮各的）。7 组顺序严格对齐舟谱，仓库档案并入「往来相关」。页面标题「单据选项」，支持 `?type=` 直达 + 裸地址自动补 type。**入口数 170→177；`npm test` 基线仍 15 项范围外失败。** 🔴 契约里的 `stripComments` 不剥 `/* */` 块注释 ⇒ 别在源码注释里写「禁用词」，否则文案断言假红。**v985 又去掉页内那排类型栏**（侧栏已分组，不重复两套入口）；8 入口同 path ⇒ `tabTitles.QUERY_SUB_TITLES` 必须登记 `/archive/dicts`，否则标签栏并排 8 条同名的「单据选项」。⚠️ `.archive-panel` 会隐藏子页 `.page-hd` 左侧块（v509）⇒ 页内 h1 改什么都不显示，说明文字要留在卡片头部。
- 🔴🔴 **给既有表配下拉选项，选项值必须 = 库里真实存值，别按字段名猜语义**（v983 踩过）：把 `accounts.acc_type` 写成 `cash/bank`、`chart_of_accounts.category` 写成 `asset/liability` —— 接口 200、页面正常、**完全看不出异常**，但生产存的是中文 ⇒ 343 行科目一个 option 都匹配不上，一保存就把中文写成英文，报表按 `category` 分组全落空。**先去 `SELECT DISTINCT col FROM tbl` 看一眼再写选项。**
- 🔴🔴 **S2/S3/S5 的「后端底座早已存在」，别照计划建表**（2026-11-19 生产实测）：8 张字典表全在且多有数据（`expense_categories` 59／`chart_of_accounts` 343／`accounts` 4／`business_types` 6／`product_categories` 27／`payment_terms` 0 但列已是结算期限形状）；`opening_balances` 表 + `purchase.py` 5 端点已在；`custom_fields` 表 5 行 + 采购单已接入。**缺的全是前端入口**，前端对这些端点几乎零调用（仅 tags/departments 有）。真新建项只剩 **期初锁定状态机/解锁留痕**。开工前先调 GET 验可用性，别重复建表。
- **v980 还修掉 4 处「路由未登记 ⇒ 含 boss 一律 403」**（补货点/厂家承诺/开放API/监控）—— 同一颗雷第 5 次，已做全量扫描归零，工具 `.workbuddy/tools/audit-unmapped-api-routes.py`。**加后端路由后必须跑它**。
- 设计文档：`docs/design-review/2026-11-18-档案管理对齐舟谱/`（报告 + 分阶段计划 + `evidence/` 截图）。

## 🔴 最致命的 14 条（全文见 `RULES-REF.md`）

1. 🔴🔴 **比两个数前先确认「同阶段 + 同版本 + 同口径」**——漏一项就给老板报过三次假结论。
2. 🔴🔴 **`get_db()` finally 是 `rollback()`，`get_db_tx()` 才 commit** ⇒ 读接口里写的 ALTER/UPDATE/**DDL 全被静默回滚**（表现为「接口能返回、磁盘没有」）。
3. 🔴🔴 **DDL 不进读接口；「建过表」不能用一个进程级 `True`**（要按 `PRAGMA database_list` 的库路径记，否则 tenant_10 `no such table`）。
4. 🔴🔴 **`return x or HTTPException(404)` 是假 404**（HTTP 仍 200，只是 body 里有个 status_code）；**`raise HTTPException(4xx, detail={})` 会把 dict 摊平成字符串**。结构化错误用带 `success` 键的 `JSONResponse`。
5. 🔴🔴 **「率」绝不舍入**，落库/传输传原始分子分母，只在显示时格式化。`_f()` 只用于金额，费率/单价用 `_raw()`。
6. 🔴🔴 **「编辑格子打字纪律」已犯四次**：派生/带默认值的格子必须行内缓冲，`@change` 只是提交不是显示；空格聚焦不塞 `"0"`；清空⇒`null`。全站聚焦全选在 `main.js` 的 `focusin`。
7. 🔴🔴 **拆大文件前先改护栏**：契约测试按单文件读源码时，文本搬走后 `!/X/` 否定断言**永远为真**（假绿）。先建拼接读取器 → 跑基线确认结果数一条不差 → 再动代码。
8. 🔴🔴 **组件内部的「关窗」会被它自己的 `if (saving) return` 挡住**：接口 200、toast 也弹了、弹窗不动。判据＝**UI 成功 + 组件是否真的卸载，两样都验**。
9. 🔴🔴 **停用 ≠ 删除**（702 客户里 500 个有真实交易）；删除体检用「白名单取反」，级联删附件失败就中止。
10. 🔴🔴 **批量写逐条走既有 update 函数**（一条 `UPDATE ... WHERE id IN` ⇒ 查不到谁改的、绕过 PII 加密）；**按时间筛必须 `date(col)`**。
11. 🔴🔴 **新视图与列表必须同一批数据**：任何「换个视角看同一批实体」的接口都复用既有 WHERE 构造函数（否则列表 3 行、地图 200 点，且不报错）。
11b. 🔴🔴 **新增后端路由必须登记 `_PATH_MODULE_MAP`**，否则连 boss 都 403，而前端 `catch` 会把它吞成「暂无数据」（同一颗雷已 5 次）。加完跑 `audit-unmapped-api-routes.py`。**按前缀匹配 ⇒ `/api/opening/` 必须带末尾斜杠**，否则把 `/api/opening-balances`（归 accounts）吞成 data。v983 新增 4 键：`/api/dicts`、`/api/opening/`、`/api/custom-field-values`、`/api/fields`。
12. 🔴 **界面文案不许英文缩写**（`pp`→个百分点），按「给不懂英文的经销商看」写；数据可见性按角色隔离（金额/工资/客户/进货价/返利）。
13. 🔴🔴 **读主库/全局数据的端点，守卫必须是 `_platform_admin`，不是 `_auth`/`_admin`**。`_admin` 判 `role in ('admin','boss')`，而**每个自注册用户的角色就是 boss** ⇒ 每多一个客户就多一个能过闸的人。v981 实测三条真泄漏：`/api/psi/refs?kind=users` 下发全平台员工名；`/api/backup/download` 让任意租户 boss 下载**全平台主库**（含密码哈希/有效令牌）；`/api/memory` 任意登录用户可读可 `reset`（全局单例）。**`users` 是主库全局表，裸查它做下拉必然串租户**（要 JOIN `user_tenants`）。加平台级端点后跑 `tests/tenant-isolation.contract.mjs`。
14. 🔴🔴 **在生产运行中的服务上直连 `sqlite3` 写库（建会话等），WAL 下会让在线进程 `disk I/O error` ⇒ 全站 401**（会话查不出、异常被兜成 `None`）。跑完**必须重启一次服务**并复核 health + 一次真实鉴权；排查先用 `PRAGMA quick_check` 排除真损坏。

## 部署两句（违反过，代价很大）

- **后端**：备份 → 具名 scp → `chown hergent:hergent` → 清 `__pycache__` → `systemctl restart hergent-erp` → 端口 8700 `/api/health` → 双侧 md5。禁整目录 rsync --delete。生产领先本地，严禁 git 反向覆盖。
- **前端**：`deploy-frontend-closure.py --push` → 复检全 200 → **再单独换 `index.html`**（两步，否则白屏）。
