# 技术判据总册（从 MEMORY.md 拆出，2026-11-19）

> 本文件**不自动注入**。开工前按需读对应节；MEMORY.md 只留索引与最致命的 10 条。
> 判据原文一字未改（都是踩出来的），只重排了章节。

## 目录
1. 跨模块铁律（后端事务 / 错误返回 / 前端编辑格子 / 布局 / 表格 / 时间筛选）
2. 重构与拆分（v979 拆 ProductArchive 的全部教训）
2.5 后端路由与权限登记（v980 的 403 一族）· 2.6 审批闸（v980）· 2.7 多租户数据隔离（v981）
3. 工资 / 提成专项
4. 客户档案专项（v974–v979）
5. 地图视图专项（v979）
6. 其他模块 → 见 `MODULES-REF.md`
7. 部署纪律
8. 本机坑
9. 品牌色 / 脱敏

---

## 1. 跨模块铁律

- 🔴🔴 **比两个数前先确认「同阶段+同版本+同口径」**。漏一项就给老板报过三次假结论。动手前先画「阶段×版本×口径」核对表。
- 🔴🔴 **「率」绝不舍入**，落库/传输传原始分子分母（`rate_num`/`rate_den`），只在显示时格式化。凡「率 ×10/×100」的链路都查这一步。
- 🔴🔴 **`get_db()` finally 是 `rollback()`，`get_db_tx()` 才 commit** ⇒ 读接口里做的 ALTER/UPDATE/DDL 全回滚（`comm_source` 曾「接口能返回、磁盘没有」）。DDL/回填写独立迁移脚本；多表写用 `get_db_tx()`。
- 🔴🔴 **DDL 绝不放读接口**（v979 差点再踩）：`CREATE TABLE` 写在 `with get_db()` 里会被静默回滚 ⇒ 接口能返回、表不存在。且**「建过表」不能用一个进程级 `True`**（tenant_1 建完置位后 tenant_10 `no such table`，只在换租户时炸）。按 `PRAGMA database_list` 的库路径记集合。
- 🔴🔴 **硬编码真数快照必须按「本租户有这条数据」过滤**（v970 演示账号看到福宝员工 45,328.52）。判据＝用演示账号打开看有没有别人名字。
- 🔴🔴 **`return x or HTTPException(404)` 是假 404**（v976 修）：返回的是异常对象序列化结果（body `{"status_code":404}`），HTTP 状态却 **200** ⇒ 任何「删了没有」的校验被骗。必须 `raise`。
- 🔴 **`JSONResponse(400, {...})` 是错的**：第一位置参数是 content ⇒ dict 当 status_code 直接 500。必须 `status_code=, content=` 具名（v976 的 409 是对的，v978 抄成位置踩了）。
- 🔴🔴 **`raise HTTPException(4xx, detail={...})` 会把 dict 摊平成字符串** ⇒ 前端读不到 `blockers` 等结构。结构化错误用 `return JSONResponse(status, {'success': False, 'message', 'detail', ...})`——**带 `success` 键**，错误包装中间件才原样放行。
- 🔴🔴 **「编辑格子打字纪律」已犯四次**（v210/589/947/948）：病根＝用户想看自己敲的字、屏幕却是系统算的字。五铁律：① 派生/带默认值的格子必须行内缓冲 `{key,txt}`+`val/focus/input/commit`（`@change` 只是提交不是显示）；② 空格聚焦绝不塞 `"0"`；③ 缓冲用普通变量不用 `ref`；④ 先 `ctx.onXxx` 再作废缓冲；⑤ 清空⇒`null` 不是 0。⚠️ 父级防抖+`focusout` 落值时，`@change` 里写值会被 focusout 覆盖（Chrome 序 input→change→blur→focusout）⇒ 先 `_numFlush`。全站聚焦全选收口 `main.js` 的 `focusin`。
- 🔴🔴 **行内按钮会被推出视口**：表格可横滚时「DOM 有、截图没有」= 在视口外。**判据用 `box.x+box.width ≤ viewport.width`**（比截图/DOM 可靠）。修法＝多按钮改 Modal；横滚表首列 `sticky;left:0`+td 底色。
- 🔴 **列数到顶先加「名称下补充行」，别再加列**（v978 加标签列把表撑到 1023px / 容器 976 ⇒ `删除` 按钮出视口）；若必须钉右操作列，先保证 `scrollWidth-clientWidth===0`，否则它会盖住左边那列。
- 🔴🔴 **按时间筛必须 `date(col)` 比较**（v977）：`created_at` 是 `YYYY-MM-DD HH:MM:SS`，直接比 `YYYY-MM-DD` 会把当天整批排除⇒「今天」永远 0 条。预设（今/昨/近7/近30）在**后端**算，别用浏览器时区。
- 🔴🔴 **批量写必须逐条走既有 update 函数**（v977）：一条 `UPDATE ... WHERE id IN (...)` ⇒ 查不到「谁改的」＋绕过 PII 加密/拼音回填＝第二套写入口径。批量白名单只放分类属性，禁 `name`/`phone`。
- 🔴 **「未分配」类值先查真实分布**（v977）：`region` 未分配 = 空串 5 + 文本「未分配片区」134，只认空串漏 19% 客户。
- 🔴🔴 **多值文本（标签类）两侧都要收口**（v978）：写入 `contact_normalize_tags` 去全角逗号/空格/重复；查询用 `(','||col||',') LIKE '%,X,%'` 整串包含（裸 `LIKE '%X%'` 会命中「冰柜投放」里的「冰柜」）。改名要**连带改已打标行**（值存的是名字文本不是 id）。
- 🔴🔴 **`?tab=xxx` 直达时该 tab 数据全空**：`watch(tab)` 不因初值触发 ⇒ 框架在、数据全 0。**懒加载页必须在 onMounted/loadAll 末尾补 `if(mainTab===x) loadX()`。**
- 🔴🔴 **`rowCtx` 是 `reactive` ⇒ 自动解包 ref**：行组件里 `ctx.x.value` 恒 `undefined`，setup 内部仍要 `.value`——两处相反，别「统一」。
- 🔴 **`max-width`/`margin:0 auto`/左右 padding 禁写进页面容器**（`variables.css` 1232-1267；档位只有 `.page-reading` 900 / `.page-default` 1200 且须 UI-SPEC §3.1 登记）。已犯两次（v399、v961）。
- 🔴 **表格两套列宽规则**：台账/对账清单用金额列 `width:1%+nowrap`；逐人填数的**表单表**必须 `table-layout:fixed` 等宽，fixed 下须抵消 `th.num{width:1%}`（否则数字列压成 16px，两次踩过）。
- 🔴 **新页只挂侧栏弹窗 = 用户找不到**（v966 老板说「没看到变化」）。侧栏是「按职能分区」不是「本模块有哪些页」⇒ 新子页必须在页面内留入口。
- 🔴 **「配置页」的行不能只读配置表**（v973）：配置表是「改过的差异」不是「该配的人」。骨架取自业务表（谁在这个月），已存配置覆盖默认值，已不在本期的人也保留返回。
- 🔴 **前端兜底数据不要混进真数据数组**：内置 4 条岗位模板只喂下拉（`tplOptions`），混进 `templates` 会让自建一条后内置四条集体消失。
- 🔴 **接「加个字段到某流程」先查那流程是否存在**（v962：说"加进导入流程"，实际没有导入入口）。
- 🔴 **页面看得见 ≠ 数据存得住**：验收查落盘；加了条件渲染区块必须真机查节点存在（漏 computed ⇒ 新列能渲染、整块消失，build/guard/md5 全绿也发现不了）。
- 🔴 **Vue `{{}}` 里写 HTML 会显示成源码** ⇒ 用 `<template v-if>`；模板表达式搬进 `<script setup>` 后 `ref` 不再自动解包（`el` 变 ref ⇒ `getBoundingClientRect is not a function`）。定位抛异常面板照样显示（只是位置错），只读 `page.errors` 才发现。
- 🔴 **Playwright 同名按钮**：隐藏弹窗的「取消/保存」常驻 DOM ⇒ 全页 `getByRole` 命中 2 个报 strict 错。用 `[role="dialog"]` 作用域或 `.first()`。
- 🔴 **样式四个窄坑**：`.badge` 死高无 nowrap ⇒ 长文案被裁（已补，只放一行）；`.btn` 自带 `inline-flex;gap:6px` ⇒ 调间距须同时 `gap:0`（量 rect）；`--t2`/`--t3` 浅深同色 ⇒ 层次用字号+字重；`--strict` 判裸 `{{ r.mode }}` 为内部枚举 ⇒ 包 `ruleMode(r)`，`check-tokens` 禁硬编码色/裸 px/非令牌圆角行高，成功标签用 `.tag.ok`。

## 2. 重构与拆分

- 🔴🔴 **拆大文件前先改护栏，否则否定断言假绿**（v979）：契约测试按单文件路径读源码时，文本搬走后 `/!X/`「某写法不许出现」**永远为真**（正向断言会红、否定断言不会）。顺序＝先建拼接读取器（按目录扫、不写死清单）+ 把测试改成跨文件读 + **跑基线确认结果数一条不差**，再动代码。边界：**「字段存在」用拼接；「写法不许出现」必须单文件读**。
- 🔴🔴 **组件内部的「关窗/收起」动作会被它自己的守卫挡住**（v979）：`tryClose(){ if(saving.value) return ... }` + 保存成功后在 `try` 里 `tryClose(true)` ⇒ 那一刻 `saving` 还是 true，**接口 200、toast「已保存」也弹了，弹窗纹丝不动**，用户只会说"保存没反应"。修法＝置 `closeAfterSave` 在 `finally` 里（saving 复位后）关。判据：**UI 看得见的成功 + 组件是否真的卸载，两样都要验**，只看 toast 会漏。
- 🔴 **保存成功后必须挪 `editBaseline`**（v979）：基线不动 ⇒ `dirtyCount` 仍 > 0 ⇒ 关窗误报「已放弃 N 处未保存的改动」（同一件事说两遍且说反）。
- 🔴 **scoped 样式的 `data-v` 只打在子组件根元素上**：壳内部节点（`.pa-modal-hd/-body/-ft`）拿不到父级样式 ⇒ 拆出去的组件必须自带一份壳 CSS。拆前先做「class 使用分析」（弹窗 vs 页面各用哪些），全局件（`.main-tabs`/`.tab-pane`/`.pm-*`/`.sub-*`）不许重复定义。
- 🔴 **验「纯重构」的可用方法**：同一份测量脚本跑两个 URL（线上旧版 / 新版），比**75 项数值**（表头逐列宽度、行数、各页签字段标签、弹层几何）+ 多张截图逐像素；有差异必须能解释到像素（天气温度、圆角抗锯齿属噪声）。写链路用 `page.route` 把写接口拦在浏览器里（记请求体、回假 200），能做到「验保存但不脏生产」。

## 2.5 后端路由与权限登记（v980）

- 🔴🔴 **新增 API 路由必须同时做两件事**：① 登记 `server.py` 的 `_PATH_MODULE_MAP`（否则 RBAC fail-closed，**连 boss 都 403 `MODULE_NOT_CONFIGURED`**）；② 若要用租户库，还要落 `_TENANT_REQUIRED_PREFIXES` 那一族。**漏登记的形态是「入口看得见、取数 403」**，而前端 `try/catch` 吞掉异常后，界面显示的是「暂无数据」—— 和真的空数据一模一样。
- 🔴🔴 **这是同一颗雷第 5 次**：v465c `/api/expiry`、v465e `/api/inbound`+`/api/wh`、v848 `/api/approvals`、v980 `/api/warehouse-reorder-points` + `/api/commitments` + `/api/openapi` + `/api/monitor`。每次都只修当前那个 ⇒ **加完路由必须跑一次全量审计**：`python3 .workbuddy/tools/audit-unmapped-api-routes.py --dir /opt/hergent-erp`（在生产上跑，判生产事实不许用本地镜像）。修后 1,582 条挂载路由全部命中。
- 🔴 **登记前做正反两向 `startswith` 核验**：新键不能被更短前缀抢走（`path.startswith` 首个命中即停），也不能拦住别人。表里已有注释写过这条，照做。
- 🔴 **归属按业务域，不图省事归 `data`**：`openapi`（签发租户令牌）→ `hr`（admin-only）；`commitments`（业务员口头承诺）→ `sales`；仓库维度 → `stock`。归错模块比 403 更糟：403 只是用不了，归错是**越权**。
- 🔴 **审计脚本自己两个假相**：`if not path.startswith("/api/")` 是总闸不是豁免（当豁免算 ⇒ 全量假绿）；`/api/{full_path:path}` 是兜底 catch-all（算进去 ⇒ 假红）。

## 2.6 审批闸（v980 客户敏感字段）

- 🔴🔴 **待审期间库里的值必须是旧值**。先写库再标记 pending ⇒ 审批退化成"事后追认"：老板以为在决定"要不要给"，额度早给出去了。
- 🔴🔴 **通过必须走既有 update 函数**（`contact_update`），不许裸 `UPDATE` ⇒ 否则绕过 PII 加密、拼音回填、`entity_change_logs` 留痕。
- 🔴 **同一实体同一字段重复提交要把旧请求标 `superseded`**，否则审批台堆出「1 万 / 2 万 / 3 万」三条，老板不知道点哪个。
- 🔴 **通过前校验 `old_value` 是否已变**，变了回 `409 STALE_REQUEST`，不拿过期前提覆盖别人的新值。
- 🔴🔴 **前端处理 `pending` 时必须把挂起的格子退回旧值、并且不关窗**。只 toast 一句「已提交审批」而界面还显示用户敲的 8888，再打开却是 0 ⇒ 用户以为存丢了。基线**只挪真正落库的字段**。
- 🔴 **拦截放在路由层，不放在 queries 层**：判定要看 `user['role']`，queries 只拿到人名文本；塞进 queries 会连导入管线一起拦。

## 2.7 多租户数据隔离（v981，卖产品前的硬门槛）

**核心一句**：端点读的是**主库 / 全局单例**数据时，守卫必须是 `_platform_admin`（`platform_admins` 名单表，fail-closed），
**不是 `_auth`、也不是 `_admin`**。`_admin` 判 `role in ('admin','boss')`，而**每个自注册用户的角色就是 boss**
⇒ 每多一个客户，就多一个能通过这些端点的人。这类缺陷不会报错、页面照常，只能靠**扫描**发现。

- 🔴🔴 **验证方法是全量扫描，不是抽查**。抽查只证明"我想到的那些没漏"。可复用工具 `.workbuddy/tools/verify-tenant-isolation-v981.py`：
  从 `/openapi.json` 取全部 GET（无参 673 + 带参 180），用演示租户会话逐条打，搜**租户 1 独有指纹**；
  **指纹必须先自检「在对方库里零命中」**（首跑 `刘小顶` 命中，说明他是两边都有的名字，直接剔除）。
- 🔴🔴 **`users` 是主库全局表（无 tenant_id）**，裸查它做「创建人下拉 / 员工名册」必然把别家员工名发出去。
  下拉要 JOIN `user_tenants` + `is_active=1`；**但姓名解析不能过滤**（历史单据的创建人可能已离开租户，
  按成员过滤等于把「查不到」伪装成「当时没填」）—— 两者是不同需求，不是分叉。
- 🔴🔴 **`/api/backup/download` 导出的是 `db.DB_PATH` = 主库**。修前只判 `_admin` ⇒ 任意租户 boss 能下到
  全平台 `users`（含密码哈希）/ `sessions`（含有效令牌）/ `user_tenants`。现按身份分流：平台管理员导主库，
  其他人导自己租户的库；`restore` 收归平台管理员（修前能一键覆盖主库）。
- 🔴🔴 **备份别用 `shutil.copy2` 拷在线库**：WAL + 边写边拷拿到的是**撕裂态**（页之间不是同一时刻），
  打开可能直接坏。用 SQLite 的 `Connection.backup()`（页级一致快照）。
- 🔴 **`/api/memory`（AI 记忆）是全局单例**，没有租户维度。四个端点（读/加/删/清空）必须平台管理员；
  **保留先 `_auth` 再判 403**，否则未登录用户会被告知"这是平台管理员功能"（泄露端点存在性）。
  真正卖掉产品时记忆必须按租户隔离，那是独立工程 —— 在那之前这道闸是唯一防线。
- 🔴 **平台级配置（`/api/config` → 主库 `system_config`）与租户级配置是两套**：`get_tenant_param`/`set_tenant_param`
  才是租户的。`/api/config` 全平台共用一份，写必须平台管理员；凭据类键（`wecom_webhook_url`）对非管理员**抹成空串**
  （不要删键 —— 缺键会让老设置页渲染 `undefined`，空串是既有的合法状态「未配置」）。注意前端新版 SPA **不用** `/api/config`，那是旧静态站用的。
- 🔴 **伪造租户上下文有三条向量**：`X-Tenant-Id` 头 / `hergent_tenant` cookie / `?tenant_id=`。
  查询串**只在既没头也没 cookie 时**才被读 —— 测它必须**不送 cookie**，否则测的是同一条 cookie 分支（假覆盖）。
- 🔴 **`READONLY_TENANT` 闸排在租户闸之前且只拦写**，且只读判定有**进程内缓存**（改 `tenants.readonly` 不重启不生效）
  ⇒ 拿只读演示租户验"写侧跨租户"永远只能看到 `READONLY_TENANT`。要确信租户闸对写也生效，依据是
  `tenant_middleware` **根本不读 `request.method`**（GET 侧验穿即覆盖）。
- 🔴 **`/api/backup`、`/api/webhook`、`/api/tenants`、`/api/internal`、`/api/system` 在 `_PUBLIC_PATHS` 里是前缀匹配
  ⇒ RBAC 整层放行**，鉴权 100% 依赖端点内的 `_auth`/`_admin`/`_platform_admin`。在 `/api/webhooks` 上写东西时别以为 RBAC 会兜住。
- 🔴 **`200` + body `{"status_code":404,...}` 是假 404**（`return x or HTTPException(404)`），
  实测还在 `/api/contacts/{cid}/detail`、`/api/pick-list/{oid}` 上；扫描时会被算成"200 有内容"。
- 🔴 **在生产运行中的服务上直连 `sqlite3` 写库（建测试会话等），WAL 下会让在线进程拿到 `disk I/O error` ⇒ 全站 401**
  （`_lookup_user_by_token` 的异常被 `except: r=None` 兜成"未认证"，看起来像登录失效）。
  排查顺序：`PRAGMA quick_check` 排除真损坏（三库 `ok`）→ 数据量未变 → `systemctl restart`。
  ⇒ **跑完这类脚本必须重启一次服务**并复核 health + 一次真实鉴权。

## 3. 工资 / 提成专项

- 🔴 **导购 = 门店净销售额 × 2%（扣退货）；代管 = 门店销量 × 5%（不扣退货）**，**两个基数不同、禁互相换算**。代管门店名只在姓名括号里（`赵艳（代管·佰品优神农店）`），`_store_from_name()` 摘取；姓名匹配走 `_name_key()`。
- 🔴🔴 **对账必须拆两列比**：`diff = (amount − 主提成) + (item_amount − 单品提成)`。合计比合计会让导购永远差一个单品提成。业务员 `amount_item=0` 是口径事实（舟谱把单品并进 `sale_comm`），不造假。
- 🔴🔴 **`commission_rules` 是 CRM 在用表**（`routers/crm.py:539`→`db/queries/finance.py:1244`），别和工资侧收敛。工资侧独立 `payroll_comm_rules`（`effective_month`/`kind`/`rate`/`tiers_json`/`unit_price`+`_log`）。**改规则＝新增版本，旧版永不改**；`GET /comm/rules?month=` 取「≤本月的最大版本」。
- 🔴 **F/J/K 只有一源 = `loss_accounting`**：`comm/coef` 内联同款公式（`_PREMIUM_TARGET=.08/_OTHER_TARGET=.02/CAP=1/FLOOR=.5`）。跨模块 import 触发 `ERP_SECRET` 缺失 ⇒ **只能内联，改公式两处同步**。
- 🔴 `_f()` **只用于金额**；rate/price/threshold 一律 `_raw()`（费率 0.025 被 `_f()` 存成 0.03，同日踩三次）。
- 🔴 `_auth(request)` 返回 dict 不是字符串 → 取人名用 `_who(u)`，别直接塞 SQL。

## 4. 客户档案专项

- 🔴🔴 **重复列：正式列只有** `region`/`boss_name`/`boss_phone`/`channel`/`assigned_salesperson`/`note`。`price_level` 是**价格级别**（100% `retail`）**不是等级**；`level` 才是等级（仅 1 行）。`status`=记录状态、`is_active`=启停、`store_status`=门店营业状态，**三列 100% 但指三件事**。`assigned_salesperson` 存**人名文本**不是 id ⇒ **改名断链根源**，只能选不能随手填。
- 🔴 **`contact_create` 与 `contact_update` 两个 allowed 必须同时改**（`store_status` 曾只在 update ⇒ 新建填了存不进，v316/v387 第三次）。JS 侧三处对齐 `FIELD_META`+`FORM_TABS`+两个 allowed；只读字段进 `RO_FIELDS` 排除提交。
- 🔴 **`channel` 占用「业态」**，`business_format` 只能叫「执照经营业态」。
- 🔴 **`is_active` 必须归一化 0/1 并回写 `kw`**：不归一 ⇒ `'1'` 存成 TEXT，列表 `c.is_active=1` 匹配不到 ⇒ 停用后看起来没停用；不回写 `kw` ⇒ 日志比 `1 != True` = False ⇒ **停用无留痕**。
- 🔴🔴 **`contacts.parent_id` 一表管多主体层级**（2931-2934 部门 / 2935-2944 员工 / 客户挂连锁）⇒ 设客户上级必须校验 parent `type IN ('customer','both')` ＋沿链上溯防环，否则客户从列表**静默消失**（既非 root 也不在客户树）。原实现是裸 UPDATE、零校验。
- 🔴🔴 **停用 ≠ 删除，不可合并**：702 客户里 **500 个有真实交易**，硬删是错误动作。「停用」走 `PUT`（自动留痕、可逆）；「删除」新开 `DELETE /api/contacts/{cid}` + 删前体检。
- 🔴🔴 **删除体检用「白名单取反」，不用既有 `can-delete`**：后者只查 3 张表，而 `customer_prices` 8024 行、`expense_orders` 1529 行、`receivables` 182 行都指向客户 ⇒ 会把「有 15 张费用单的客户」判成可删。现口径：16 张附属表（价格/跟进/预测/地址/令牌/评分…）级联删，其余一律阻断（新增表默认「宁可不删」）。实测 202/702（28.8%）零引用可删。
- 🔴 **`_contact_ref_tables()` 现扫 `sqlite_master` 取含 `contact_id`/`customer_id`/`supplier_id` 的表**；**不用 `ref_id`**（它在 `inventory_logs`/`attachments`/`audit_logs` 指不同东西）。租户间结构会漂 ⇒ 不写死清单。
- 🔴🔴 **删业务实体必须级联删附件**：直接 `delete from contacts` 不动 `attachments`、不删盘上文件（v975 残留 `contact_2985_*`）。必须逐条走 `erp_db.attachment_delete`（只在无别的行引用同一 `file_path` 时才删文件）；附件没清干净就**中止删除**。
- 🔴🔴 **附件端点按实体各开一套，别用通用 `/api/attachments`**：通用那套只校验登录、不校验归属 ⇒ 知道 `ref_id` 就能读别家证照。已有带归属两套：`/api/employees/{eid}/attachments`(v706)、`/api/contacts/{cid}/attachments`(v975)，不匹配一律 **404 不是 403**。另 `/api/attachments/{aid}/download` 实测 **422**（被 `{ref_type}/{ref_id}` 抢先匹配），通用下载等于死链。
- 🔴 **附件嵌在表单里、紧跟证照字段**（对齐舟谱），不做独立模块。新建保存后**就地转编辑态**（主按钮「保存」→「完成」），否则老板填完证照号得关弹窗→702 条里找到→再点编辑才见上传框。
- 🔴 **`include_inactive` 是「停用」的配套必需品**：`_contact_where` 恒带 `c.is_active=1`，不开口子 ⇒ 停用客户从 702 条凭空消失。total 与 items 必须同一参数（否则「只翻到 12 行却显示共 702 条」）。
- 🔴 **`DELETE` 的权限动作由中间件按方法推导**（`/api/contacts`→`data`，`action_map['DELETE']='delete'`）⇒ 前端 `canDo('data','delete')` 与后端同判据。
- 🔴 **演示租户 `tenant_10` 是 `tenants.readonly=1`** ⇒ POST 一律 403 `READONLY_TENANT`。写入验证只能在 `tenant_1`，测试行验完必须删。

## 5. 地图视图专项（v979）

- 🔴 **派生数据单独开表，别往主档加列**：判断标准＝① 可重算 ② 会过期 ③ 丢了不影响单据。`contacts` 加 lng/lat 要同步两个 allowed 白名单 + PII 加密 + 拼音回填（v316/v387 三次代价）。⇒ 坐标走 `contact_geo`（`contact_id` 主键 + `addr_hash` 判过期 + `reliability` 可信度）。
- 🔴 **地图合规**：底图只许腾讯/高德/百度/天地图（选腾讯，GCJ-02）。key 三级来源 `TMAP_KEY`→`system_config.tmap_key`→空，**禁写进前端源码**；为空要返回 `key_missing` + 界面给申请指引，不许白屏。对外卖之前改腾讯 key 代理（`_TMapSecurityConfig`）。
- 🔴 **新视图与列表必须同一批数据**：`/api/contacts/map/points` 复用 `_contact_where`，不写第二份 WHERE —— 否则「列表 3 行、地图 200 点」，无报错。
- 数据底数（2026-11-19）：702 客户里 **295 家有地址文本（42%）**，407 家连地址都没有 ⇒ 打不了点，得先补地址。
- 待办：老板去 lbs.qq.com 申请 key（勾 WebServiceAPI + JavaScript API GL）→ 配 `TMAP_KEY` → 复核 295 家定位质量 → 做跑店路线规划。

## 6. 其他模块

→ `MODULES-REF.md`（货损 F/J/K、预报快照与减单不分摊、状态机 `doc_state.py`、库存 13 写入点、审批两套、`auditApi` 七个只删五个）

巡检固定发现（长期项，别当新问题）：`doc_state.py`/`domain/brand_order_window.py` 只在生产未入库；第 8 项基线 0 但长期 80~90 文件；仓库 HEAD 停 `7d88503`；迁移 0004/0005 在 `erp.db`(434)/`tenant_1.db`(435) 未应用而 `tenant_10.db`(239) 已应用（`_migrations` 无 version 列）；`backup_config_get` 无定义（`server.py:5615/5646`）；越权第 4 探针恒被 `READONLY_TENANT` 拦下⇒判据失效；`/api/forecast/brand-window` 小程序角色 403；`npm test` 基线仍有 16 项红（ColMenuPanel/Forecast/InvPurchaseList/侧栏 item 行高/下线入口/证照预警）。

## 7. 部署纪律（违反过，代价很大）

- 后端 FLAT `/opt/hergent-erp/`：备份→具名 scp→`chown hergent:hergent`→清 `__pycache__`→`systemctl restart hergent-erp`→**端口 8700**/`/api/health`→双侧 md5。**禁整目录 rsync --delete**。restart 后 7–9s；`health=000` 先查 `ss -lntp|grep 8700`+`journalctl`。**生产领先本地，严禁 git 反向覆盖**。
- 前端 root `/opt/hergent-cn-v2`；`emptyOutDir:false` ⇒ `deploy-frontend-closure.py --push` → 复检全 200 → **再单独换 `index.html`**（两步，否则白屏）。
- 🔴 **WAL ⇒ 备份严禁 `cp tenant_1.db`**（丢 -wal），用 `sqlite3.connect(src).backup(...)`；判生产事实一律同机 `file:...?mode=ro`（本地 curl 是假阴性）。
- 生产 `root@47.113.224.140`／`hergent.cn`／`tenant_1.db`（真实）/`tenant_10.db`（演示）。备份：本地 02:00 scheduler；异地 02:30 `offsite_oss_sync.py`；03:20 `check_backup_alive.py`。

## 8. 本机坑

`grep "A\|B"` 静默失效 ⇒ 用 `-e`/`-E`｜`| head/tail` 会截掉决定性命中｜`grep -rl X *.py` 只搜顶层｜**`grep -rl X dist/assets/*.js` 在 5 万文件目录上超 ARG_MAX 静默返空**（v983 差点据此误判「新页面没打进包」）⇒ 一律 `grep -r --include="*.js" X dist/assets/` 或 python 遍历｜「搜不到」先排除搜错范围/被截断/参数超长，再当事实｜zsh 不分词 ⇒ `git diff -- ${=FILES}`｜`git commit -m` 含 `{}`/反引号静默失败 ⇒ `-F`｜macOS 无 `cat -A`、`sed -i ''` 带换行失败 ⇒ 用 Edit｜**追加文件一律 `>>`/Edit**。**界面文案不许英文缩写**（`pp`→个百分点），按「给不懂英文的业务人看」写。`.workbuddy` 是项目数据，绝不删。

- **curl 验收**：写请求要 `-H "Cookie: erp_token=…; csrf_token=X" -H "X-CSRF-Token: X"`（两值一致即可）；**URL 带中文必须 `--data-urlencode -G`**，否则 400/空响应。
- **playwright**：脚本必须放 `hergent-cn-v2/` 下才解析得到模块；headless `channel:'chrome'` + `ctx.addCookies`（`erp_token` httpOnly、`hergent_auth='1'`、`csrf_token` 任意、`hergent_tenant`）。

## 9. 品牌色 / 脱敏

主色唯一 `#0F766E`（青绿 H175°），十档 `--brand-1..10` 由 `apply-brand-v801.py` 可复现；语义档 `--p`=7、`--p-solid/--p-dark/--chart-1`=8、`--p-ink`=10，深色段反向取。`.svg` 一年 immutable ⇒ 换图标必改文件名+引用。返利率、进货价、客户名、区域销量、厂家政策按角色隔离。
