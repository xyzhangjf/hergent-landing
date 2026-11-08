# CLAUDE.md — Hergent 微信小程序（forecast-order-miniprogram）

> AI 在改这个仓库前必读。**接新任务前先看「铁律」段，再看 MEMORY.md，再 grep 现有代码**。
> 配套：`laozhangai-product/.workbuddy/SOP/PRODUCT-DEVELOPMENT-SOP.md`（产品级 SOP）。

---

## 一句话定位

**企业内部订货工具**（销售/主管使用，不对外），替代现行手工 forecast-order 流程。
多租户多角色（sales / supervisor），绑 Hergent 后端生产环境，**与 Web 端共享 11 个接口**。

---

## 铁律（改前必读，违反 = 必然事故）

### 1. 必须绑 Hergent 后端生产环境
- 生产域：`https://hergent.cn/api/...`
- 配置：`utils/` 里的 baseURL（避免硬编码）
- 后端 11 个共享接口被 Web + 小程序共用 → 改动必须避免破坏性（后端 CLAUDE.md 详）

### 2. 类目选「商业服务→企业管理」免食品证（⚠️ 非「工具→效率」，该类目不存在）
- 主体公司（湖北省小赫智体数字科技）经营范围**无食品/乳制品**
- 首选 **商业服务 → 企业管理**（官方适用范围「企业办公工具/办公管理、门店信息管理、展示」，无额外资质）；备选 **工具 → 办公**
- ⚠️ 「工具 → 效率」是**抖音**小程序类目，微信没有，勿再引用
- 不能选电商 / 商家自营 → 触发食品证 + 商家自营审核
- 名称可带"AI"（经营范围含 AI 软件开发，可背书）

### 3. 微信小程序基础配置必查
| 配置项 | 值 | 影响 |
|---|---|---|
| appid | 真实账号 appid（✅ 已替换 `wxf8ce9b…5693be`，2026-09-06 用户文本确认） | 必须 |
| request 合法域名 | hergent.cn / *.hergent.cn | 必须配否则线上 wx.request 失败 |
| 隐私指引 | 后台《用户隐私保护指引》必勾：剪切板（复制汇总）、**摄像头 + 选中的照片或视频**（v761 扫码识别条码／从相册选图）。⛔ **别勾「相册（仅写入）权限」**——那只对应保存图片到手机相册，我们没有此功能，勾了会被判描述与接口不符 | 漏勾摄像头 → 真机 `wx.scanCode` 被隐私校验拦下（点了没反应）且提审驳回 |
| 类目 | 商业服务 → 企业管理（备选 工具 → 办公） | 免食品证 |

### 4. 角色与测试账号（提审用）
| 角色 | 测试账号 | 密码 | 绑定门店 |
|---|---|---|---|
| sales | `mptest` | `Mptest@1` | 永诺旗舰店 |
| supervisor | `mptestsp` | `Mpsup@1` | 永诺旗舰店 |

> 提审前必须确保这 2 个账号可用，且能在体验版登录 + 走通主流程。

### 5. tabBar 静态限制
- 微信原生 tabBar **无法按角色隐藏**
- 角色相关入口迁到 `mine` 页（个人中心门控）
- 汇总总表入口（supervisor 专属）走 `mine` 页 + 角色门控

### 6. 角色与权限（supervisor 默认无权限！）
- 后端 `_DEFAULT_PERMS` **没有 supervisor**（历史 bug）
- 已手工插库 + 导入期加载，但**老板在 Web 端改权限后必须重启才生效**
- 治本：写进 `_DEFAULT_PERMS` 并迁移全部租户库

### 7. 期次接口必查（业务节奏）
- 2 天到货、提前 4 天下单节奏
- 期次接口返回的 `status='open'` 必须**今天** ∈ `order_start ~ order_end`
- 新建期次**双写旧列** `order_start_date/order_end_date` **与新列** `order_start/order_end`
- 🔴 **期次列表有两个来源，按用途选，别「统一成同一个」**（v814）：
  · `GET /api/forecast-submissions/open-periods` —— 只含 `status='open'`，回答「**能不能报单**」（fill 页用）。归 `data` 模块。
  · `GET /api/forecast/periods` —— 全量（含已关闭）+ `current` 默认期次，回答「**看哪一期的历史**」（summary 页用）。归 `forecast` 模块。
  生产实测（2026-11-08 · tenant_1）：期次 39~44 **全部 closed** ⇒ 汇总页若改用 open-periods，老板**一个期次都选不到**。
  ⚠️ 报单落库的 `order_date` 是**期次的 `order_start`**（不是报单当天、也不是期次名里的日期）
  ⇒ 汇总页**不能**按用户点的日历日期筛：选「2026-11-08」（期次 44 的名字/order_end）时生产库里该日 **0 条**，
  31 条全在 11-07。筛汇总只认 `period_id`。

### 8. 门店/员工数据在租户库
- `employee_stores` 在**租户库**（非主库）
- 用 `get_db()` JOIN `contacts` 表（type IN 'customer'/'both' AND is_active=1）
- 绑门店时插入 `tenant_*.db`
- 没有 `employees` 表，`employee_id` 是自由号**非外键**

### 9. 租户上下文传递
- 头 `X-Tenant-Id`（首选）或 cookie `hergent_tenant`
- 后端中间件优先级：头 > cookie > token 推导（fail-closed）

### 10. 品牌色只有一个值：`var(--brand)` = `#0f766e`（v736 建立，v800 品牌统一撤销 v751 青瓷配色，与桌面 / 小程序 / PWA / Web 图标同色）
- 令牌在 **`app.wxss` 的 `page{}`**，值必须等于 **Web 端 `--p-solid`**（同一个品牌，两边同值）。
- **wxss 里一律写 `var(--brand)`，不许写字面量**。改色只改 `app.wxss` 那一行。
- 吃不到 CSS 变量的 5 处必须同批手改，漏一个就出现"文字改了、图标还是旧色"的裂痕：
  `app.json` navigationBarBackgroundColor / tabBar.selectedColor、`app.js` 与 `pages/fill/fill.js` 的 `confirmColor`、`privacy-settings.wxml` 的 `<switch color>`。
- **选中态图标是 PNG，颜色藏在图里**：`assets/tab-*-active.png` 必须与 `--brand` 同值，改了文字色就得同时重新着色这两张图。
- 提交前跑：`node laozhangai-product/.workbuddy/tools/check-miniprogram-brand.mjs`
  （它校验：字面量残留 / 令牌值 / 各底色对比度 ≥4.5 / 5 个原生载体 / 图标逐像素 / 令牌使用量下限）
- 背景：v393 曾把亮青 `#06b6d4` 当主色（实心底白字 **2.43:1**，远低于 AA），且
  `#06b6d4` / `#0891b2` / `#0f766e` 三档青并存 ⇒ 用户直接看出"和 Web 端品牌色不一样"。
  浅青底 `#ecfeff`、浅青描边 `#a5f3fc` 是 tint 家族（背景用），不与 `--brand` 混用。

---

## 项目结构

```
forecast-order-miniprogram-20260812T023419087Z/miniprogram/
├── app.js                    # 入口
├── app.json                  # 全局配置（tabBar/页面注册/隐私指引）
├── project.config.json       # 微信开发者工具配置
├── sitemap.json              # SEO（小程序意义不大）
├── pages/                    # 业务页面
│   ├── index/                # 首页（报单）
│   ├── orders/               # 订单列表
│   ├── product/              # 商品选择
│   └── mine/                 # 个人中心（角色门控入口）
└── utils/                    # 工具（API 封装、baseURL、token 管理）
```

---

## 与后端契约（速查）

| 接口 | 用途 | 必填字段 |
|---|---|---|
| `/api/auth/login` | 登录 | username, password |
| `/api/auth/me` | 当前用户 | Bearer |
| `/api/forecast/periods?status=open` | 当前期次 | Bearer |
| `/api/forecast/products` | 商品列表 | Bearer |
| `/api/forecast/submissions` | 报单提交 | Bearer + body |
| `/api/forecast/submissions/list` | 报单列表 | Bearer |
| `/api/orders/customer-stores` | 当前员工门店 | Bearer |
| `/api/inventory/stock` | 库存查询 | Bearer |
| `/api/products/search` | 商品搜索 | Bearer + q |
| `/api/import/template/<tid>` | 导入模板下载 | Bearer |
| `/api/rebate/achievements` | 返利达成 | Bearer |

---

## ❌ 禁止

1. ❌ 不绑生产 Hergent 后端（不能用 mock 或 staging 跑线上）
2. ❌ 选电商/商家自营类目（触发食品证审核）
3. ❌ 用 touristappid 上体验版（被微信拒）  ← 已修，当前 `project.config.json:47 = "wxf8ce9b…5693be"`（18 位，**2026-09-06 用户文本确认的权威值**；此前 `wxf78ce…5693be` 系误读，20 位非法，已废）
4. ❌ 不配合法域名（线上 wx.request 直接 fail）
5. ❌ 隐私指引漏勾剪切板（复制失效）、漏勾摄像头 / 选中的照片或视频（v761 起扫码被拦、扫码无反应），或误勾「相册（仅写入）权限」（描述与接口不符被驳回）
6. ❌ tabBar 直接挂角色专属入口（静态无法隐藏）
7. ❌ 改 Web 端权限后未重启就上线（supervisor 默认无权限）
8. ❌ 直接 JOIN 主库 contacts（跨租户隔离破坏）
9. ❌ 在 wxss 里写品牌色字面量（必须 `var(--brand)`，否则又会长出第二个青）

---

## 🔗 关联文档

- `laozhangai-product/HANDOFF.md` —— 全产品现状
- `laozhangai-product/forecast-miniprogram-input-contract.md` —— 小程序入参契约
- `laozhangai-product/forecast-miniprogram-approval-contract.md` —— ~~审批流契约~~ **已作废（2026-09-07）**：小程序审批模块下线，理由见下方「审批模块已下线」
- `laozhangai-product/.workbuddy/memory/MEMORY.md` —— 跨仓库长期记忆
- `hergent-erp/CLAUDE.md` —— 后端铁律（共享 11 接口定义在那边）

---

## ⛔ 审批模块已下线（2026-09-07，勿再恢复原样）

**业务事实**：用户是经销商，**采购以「经销商」为单位向厂家下单**。不存在"一个门店一张采购单"，
要采购也是**本期预报里的所有门店汇总后一起采购**。

**原设计错在哪**：`pages/approval/` 逐店审批，点一次「通过并生成采购申请」= 按门店生成一张
`purchase_requisitions`（后端 reason 写死"门店：X"）。与真实业务不符。

**已删除**：
- 小程序 `pages/approval/`（4 文件）、`app.json` 页面注册、`mine` 页审批入口与 `goApproval`
- 后端 `GET /api/forecast-submissions/pending`、`POST /{sid}/approve`、`POST /{sid}/reject`
  及 `erp_db.forecast_submission_pending/_approve/_reject`

**保留**：`POST /{sid}/recall`（撤回本人预报，业务成立）；汇总总表入口（只读）。

**正确的定稿/采购链路在 Web 端**：`/api/forecast-audit/audit-period`（**期次维度**，
取该报单窗口全部门店汇总 → 批量算建议量 → 缺货/积压判定 → `/adopt` 人工定稿）。

**口径**：报单提交后 status=`pending`，**直接计入订单汇总表**，无需任何审批
（`summary` 仅排除 `rejected`/`recalled`）。pending 在 UI 文案中显示「已提交」，不叫「待审批」。

---

> **改前 grep** MEMORY.md + CLAUDE.md + 现存代码 → **改中真机跑** → **改后体验版验证 + commit + memory**