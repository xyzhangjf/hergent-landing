#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v819：把「本地已开发、生产缺失」的功能增量叠加到 v818 期2 版本上。

来源：`.workbuddy/stage1/dev-src/erp_db.py`（11-07）相对生产基线
      （`.workbuddy/stage2/v816-src/erp_db.prod-baseline.py`，md5 5157d6a9）的 28 个 hunk。

只取「生产缺 + 前端已在用」的增量，**明确排除**三类：
  ✗ 库存写入点收敛（write_stock_movement，4 块）—— 生产不部署该模块（记忆：生产自建 stock_ledger 等价实现）
  ✗ v803 `period_name` 的删除 —— 生产已有该字段，本地分支落后，删了是倒退
  ✗ 阶段 1 状态守卫 / FORECAST_IMPORT_SCOPE_SQL —— 生产已完成（v817 / 11-07 上线）

用法：
    python3 v819-apply-backlog.py            # dry-run（默认），只报告每项命中数
    python3 v819-apply-backlog.py --apply    # 真正写入
"""
import sys
import os

SRC = os.path.join(os.path.dirname(__file__), "..", "stage4", "v819-src", "erp_db.py")

# (标签, old, new)
ITEMS = []


def add(label, old, new):
    ITEMS.append((label, old, new))


# ── 1. 客户列顺序：import ────────────────────────────────────────────
add(
    "1 import apply_unit_order",
    "from db.queries.ui_prefs import (COL_PREF_PAGES, col_pref_get, col_pref_save, col_pref_pages)\n"
    "from db.queries.entity_logs import",
    "from db.queries.ui_prefs import (COL_PREF_PAGES, col_pref_get, col_pref_save, col_pref_pages)\n"
    "# v7xx（2026-10-30）报单汇总表「客户列顺序」：老板指定顺序的唯一实现（见该模块 docstring）\n"
    "from db.queries.forecast_unit_order import apply_unit_order\n"
    "from db.queries.entity_logs import",
)

# ── 2. hr_employees 主建表 DDL 加 8 列 ───────────────────────────────
add(
    "2 hr DDL (v131) 8 列",
    "    warehouse_id INTEGER DEFAULT 0);\"\"\")\n"
    "\n"
    "# 🔴 v167 (2026-09-15)：**不要**再给 `hr_employees` 加「登录账号」列。",
    "    warehouse_id INTEGER DEFAULT 0,\n"
    "    -- v706（2026-11-01）：合同 / 绩效 8 列。建表 DDL 与 `v706_hr_*` 那 8 条 ALTER\n"
    "    --   **必须同时存在**：ALTER 只在库已存在时生效，而新建库走的是这里的 DDL ⇒\n"
    "    --   只改 ALTER 会让新租户库缺列（v89 那轮已踩过同类：迁移早于建表直接跳过）。\n"
    "    contract_no TEXT DEFAULT '', contract_type TEXT DEFAULT '', contract_sign_date TEXT DEFAULT '',\n"
    "    contract_start TEXT DEFAULT '', contract_end TEXT DEFAULT '',\n"
    "    perf_period TEXT DEFAULT '', perf_level TEXT DEFAULT '', perf_score REAL DEFAULT 0);\"\"\")\n"
    "\n"
    "# 🔴 v167 (2026-09-15)：**不要**再给 `hr_employees` 加「登录账号」列。",
)

# ── 3. products 加 yonghui_code / order_days 迁移 ────────────────────
add(
    "3 products 迁移 yonghui_code + order_days",
    "    _safe_migrate('v234_products_mobile_order_units', \"ALTER TABLE products ADD COLUMN mobile_order_units INTEGER DEFAULT 7\")\n",
    "    _safe_migrate('v234_products_mobile_order_units', \"ALTER TABLE products ADD COLUMN mobile_order_units INTEGER DEFAULT 7\")\n"
    "    # v670 (2026-10-30)：商品「永辉代码」（永辉门店系统的商品编码）。\n"
    "    #   来源 = 厂家下单模板的「永辉代码」列（老板手工维护，**非全量**：模板 187 行里 77 行有值）。\n"
    "    #   🔴 与 product_code（厂家编码）是**两套编码体系**，不可互相替代：\n"
    "    #     厂家系统认 product_code，永辉门店系统认 yonghui_code。\n"
    "    #   租户库由启动期列对账（v131e）自动补列，重启后可见 [schema-sync] 补列。\n"
    "    _safe_migrate('v670_products_yonghui_code',\n"
    "                  \"ALTER TABLE products ADD COLUMN yonghui_code TEXT DEFAULT ''\")\n"
    "    # v673 (2026-10-31)：商品「下单日」节奏 —— 解决「今天该下哪些单品还要自己算」。\n"
    "    #   与 `arrival_lead_days`（下单后第 N 天到货）是**两个正交维度**：\n"
    "    #     到货周期 = 下了单几天到（lag）；下单日 = 哪天该下单（cadence）。同品牌两者都可能不同。\n"
    "    #   存储格式（紧凑串，空串 = 未设置 = 按「每天」处理，不让用户一上来被筛空）：\n"
    "    #     'd'                    每天\n"
    "    #     'w:1,3,5'              每周几（1=周一 … 7=周日）\n"
    "    #     'p:odd' / 'p:even'     单号 / 双号（按日期日号奇偶）\n"
    "    #     'm:3,7,11,15,19,23,27' 每月几号\n"
    "    #     多条用 '|' 连接 = **任一命中即算**（如 'w:2|p:even'）\n"
    "    #   🔴 判定的唯一实现在前端 `src/utils/orderDays.js`（`orderRuleHit`），后端只存取原文，\n"
    "    #     不做语义解析 —— 免得出现「后端说是、前端说不是」两套口径。\n"
    "    #   租户库由启动期列对账（v131e）自动补列，重启后可见 [schema-sync] 补列。\n"
    "    _safe_migrate('v673_products_order_days',\n"
    "                  \"ALTER TABLE products ADD COLUMN order_days TEXT DEFAULT ''\")\n",
)

# ── 4. 租户库手工补列 tuple 加 hr 8 列 ──────────────────────────────
add(
    "4 租户库补列 hr 8 列",
    "                    (\"purchase_returns.handler\", \"ALTER TABLE purchase_returns ADD COLUMN handler TEXT DEFAULT ''\"),\n",
    "                    (\"purchase_returns.handler\", \"ALTER TABLE purchase_returns ADD COLUMN handler TEXT DEFAULT ''\"),\n"
    "                    # v706（2026-11-01）：员工档案「合同 / 绩效」8 列 —— 与主库 `v706_hr_*`\n"
    "                    #   **成对**。口径同 v403 / v449 / v686 那几段：这里是「**当次启动就生效**」的\n"
    "                    #   那一路；只靠启动期列对账（`_sync_tenant_columns_on`）会留一个\n"
    "                    #   「租户库还没有这列」的窗口，窗口内编辑员工档案会 `no such column` ⇒ 500。\n"
    "                    #   🔴 列名与主库**逐字相同** —— 拼错一个字符就变成\"主库有、租户库没有\"的\n"
    "                    #      偏科状态，且只在非默认租户上才暴露。\n"
    "                    #   ⚠️ 日期一律 TEXT（与 hire_date 同口径，存 'YYYY-MM-DD' 字符串），\n"
    "                    #      不引入 DATETIME —— 本表历史列全是 TEXT，混类型会让 SQLite 比较走\n"
    "                    #      字符串序，前端 `contract_end` 与今天比大小时会得到反直觉结果。\n"
    "                    (\"hr_employees.contract_no\", \"ALTER TABLE hr_employees ADD COLUMN contract_no TEXT DEFAULT ''\"),\n"
    "                    (\"hr_employees.contract_type\", \"ALTER TABLE hr_employees ADD COLUMN contract_type TEXT DEFAULT ''\"),\n"
    "                    (\"hr_employees.contract_sign_date\", \"ALTER TABLE hr_employees ADD COLUMN contract_sign_date TEXT DEFAULT ''\"),\n"
    "                    (\"hr_employees.contract_start\", \"ALTER TABLE hr_employees ADD COLUMN contract_start TEXT DEFAULT ''\"),\n"
    "                    (\"hr_employees.contract_end\", \"ALTER TABLE hr_employees ADD COLUMN contract_end TEXT DEFAULT ''\"),\n"
    "                    (\"hr_employees.perf_period\", \"ALTER TABLE hr_employees ADD COLUMN perf_period TEXT DEFAULT ''\"),\n"
    "                    (\"hr_employees.perf_level\", \"ALTER TABLE hr_employees ADD COLUMN perf_level TEXT DEFAULT ''\"),\n"
    "                    # 绩效得分用 REAL 而非 TEXT：若存字符串，前端 `perf_score > 80` 这类比较\n"
    "                    # 会走文本序（'9' > '80'），与「分数」语义相反。默认 0 表示\"未打分\"，\n"
    "                    # 前端必须靠 `perf_level` 是否为空区分「0 分」与「未评」，不能只看 0。\n"
    "                    (\"hr_employees.perf_score\", \"ALTER TABLE hr_employees ADD COLUMN perf_score REAL DEFAULT 0\"),\n",
)

# ── 5. 主库 v706_hr_* 8 条 _safe_migrate ────────────────────────────
add(
    "5 主库 v706_hr_* 8 条",
    "        _safe_migrate('v89_stock_locks_released_by', \"ALTER TABLE stock_locks ADD COLUMN released_by TEXT DEFAULT ''\")\n",
    "        _safe_migrate('v89_stock_locks_released_by', \"ALTER TABLE stock_locks ADD COLUMN released_by TEXT DEFAULT ''\")\n"
    "\n"
    "        # v706（2026-11-01）：员工档案「合同 / 绩效」8 列。\n"
    "        #   为什么现在加：老板要求员工档案「按业务逻辑分区」，其中「合同与薪资」「绩效与附件」\n"
    "        #   两区此前**一个字段都没有** —— 档案里只能看到底薪和社保基数，合同到期时间、\n"
    "        #   绩效考核结果没有任何落点，于是「谁该续签」只能靠 Excel 另记一份。\n"
    "        #   🔴 与租户库那段清单（`_sync_tenant_columns_on` 之前的手工补列 tuple）**成对**，\n"
    "        #      两路都写才算完；只写一路 = 主库有列、租户库没有（或反之），且只在非默认租户暴露。\n"
    "        #   🔴 读端不用改：`employee_list` 是 `SELECT *`，新列自动下发；\n"
    "        #      写端要在 `server.py` 的 POST/PUT `allowed` 白名单里补这 8 个键，否则静默丢弃。\n"
    "        _safe_migrate('v706_hr_contract_no', \"ALTER TABLE hr_employees ADD COLUMN contract_no TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_contract_type', \"ALTER TABLE hr_employees ADD COLUMN contract_type TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_contract_sign_date', \"ALTER TABLE hr_employees ADD COLUMN contract_sign_date TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_contract_start', \"ALTER TABLE hr_employees ADD COLUMN contract_start TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_contract_end', \"ALTER TABLE hr_employees ADD COLUMN contract_end TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_perf_period', \"ALTER TABLE hr_employees ADD COLUMN perf_period TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_perf_level', \"ALTER TABLE hr_employees ADD COLUMN perf_level TEXT DEFAULT ''\")\n"
    "        _safe_migrate('v706_hr_perf_score', \"ALTER TABLE hr_employees ADD COLUMN perf_score REAL DEFAULT 0\")\n",
)

# ── 6. attachment_create：ref_type 白名单（防路径穿越）──────────────
add(
    "6 attachment ref_type 白名单",
    "def attachment_create(ref_type, ref_id, filename, file_data_b64, operator_id=''):\n"
    "    import base64, os, re\n",
    "def attachment_create(ref_type, ref_id, filename, file_data_b64, operator_id=''):\n"
    "    import base64, os, re, uuid\n"
    "    # v706（2026-11-01）：`ref_type` 此前**不做任何过滤**就拼进文件名 ——\n"
    "    #   `fname = f\"{ref_type}_{ref_id}_{safe_name}\"` ⇒ ref_type 传 \"../../x\" 就能把文件\n"
    "    #   写到上传目录之外（路径穿越，写任意可写路径）；它还会被原样写进\n"
    "    #   `attachments.ref_type`，让按 ref_type 查的读端把不同业务的数据混在一起。\n"
    "    #   收紧为「小写标识符」白名单：现有/规划中的调用方（employee / sale_order /\n"
    "    #   commission_asset …）全部符合，既堵穿越又不破坏既有用法。\n"
    "    #   🔴 校验必须在拼路径**之前**；`filename` 那边已有 `safe_name` 正则，两侧都要。\n"
    "    if not re.fullmatch(r'[a-z][a-z0-9_]{0,31}', str(ref_type or '')):\n"
    "        raise ValueError(f\"非法的 ref_type: {ref_type!r}\")\n",
)

# ── 7. attachment_create：落盘文件名唯一 ────────────────────────────
add(
    "7 attachment 唯一文件名",
    "    fname = f\"{ref_type}_{ref_id}_{safe_name}\"\n",
    "    # v706（2026-11-01）：落盘文件名必须**唯一** —— 原规则\n"
    "    #   `{ref_type}_{ref_id}_{safe_name}` 是确定性的，同一个员工传两次同名文件，\n"
    "    #   第二次会覆盖盘上第一份，而库里两条记录指向同一个 file_path\n"
    "    #   ⇒ 删掉任一条，另一条的下载立刻 404（静默数据丢失，界面上两条都在）。\n"
    "    #   加 8 位随机后缀：`employee_7_a1b2c3d4_劳动合同.pdf`。\n"
    "    #   `filename` 列仍存**原名**，下载走 FileResponse(filename=原名) ⇒ 用户看到的名字不变。\n"
    "    fname = f\"{ref_type}_{ref_id}_{uuid.uuid4().hex[:8]}_{safe_name}\"\n",
)

# ── 8. attachment_delete docstring 同步 ─────────────────────────────
add(
    "8 attachment_delete docstring 前半",
    "    🔴 **为什么不能「删行即删文件」**：`attachment_create` 的磁盘名是\n",
    "    🔴 **为什么不能「删行即删文件」**：磁盘名历史上是\n",
)

add(
    "9 attachment_delete docstring 后半",
    "    ⚠️ 同名覆盖的根本修法在 `attachment_create`（磁盘名要唯一），但那是**共享函数**、\n"
    "       被既有 `/api/attachments` 用着 ⇒ 不在本轮改（避免动到别的 ref_type）。\n"
    "       本轮在**调用方**（psi 采购单附件端点）做「同名拒绝」，把这个坑堵在使用处。\n",
    "    ✅ v706（2026-11-01）：同名覆盖已**在 `attachment_create` 里根治** —— 磁盘名改成\n"
    "       `{ref_type}_{ref_id}_{8位随机}_{安全文件名}`，新写入的附件不再共享文件名。\n"
    "       本函数这段「还有别的行引用就不删」的判定**保留**（它是旧记录的护栏：历史行仍可能\n"
    "       同路径；且它是幂等安全的，新规则下 `still` 恒为 0）。\n"
    "       ⚠️ 不要把这里的判定当成\"文件名可预测\"的依据 —— 那是旧行为，已废弃。\n",
)

# ── 10. hr_employees 第二处建表 DDL（tab 缩进）─────────────────────
_HR_DDL_OLD = (
    "\t\t\t\tCREATE TABLE IF NOT EXISTS hr_employees (id INTEGER PRIMARY KEY AUTOINCREMENT,"
    "employee_no TEXT DEFAULT '',name TEXT NOT NULL,department_id INTEGER DEFAULT 0,"
    "position TEXT DEFAULT '',hire_date TEXT DEFAULT '',id_card TEXT DEFAULT '',"
    "bank_name TEXT DEFAULT '',bank_account TEXT DEFAULT '',social_insurance_city TEXT DEFAULT '',"
    "social_insurance_base REAL DEFAULT 0,housing_fund_base REAL DEFAULT 0,"
    "salary_structure TEXT DEFAULT '{}',warehouse_id INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,"
    "created_at TEXT DEFAULT (datetime('now','localtime')));\n"
)
_HR_DDL_NEW = (
    "\t\t\t\tCREATE TABLE IF NOT EXISTS hr_employees (id INTEGER PRIMARY KEY AUTOINCREMENT,"
    "employee_no TEXT DEFAULT '',name TEXT NOT NULL,department_id INTEGER DEFAULT 0,"
    "position TEXT DEFAULT '',hire_date TEXT DEFAULT '',id_card TEXT DEFAULT '',"
    "bank_name TEXT DEFAULT '',bank_account TEXT DEFAULT '',social_insurance_city TEXT DEFAULT '',"
    "social_insurance_base REAL DEFAULT 0,housing_fund_base REAL DEFAULT 0,"
    "salary_structure TEXT DEFAULT '{}',warehouse_id INTEGER DEFAULT 0,is_active INTEGER DEFAULT 1,"
    "created_at TEXT DEFAULT (datetime('now','localtime')),contract_no TEXT DEFAULT '',"
    "contract_type TEXT DEFAULT '',contract_sign_date TEXT DEFAULT '',contract_start TEXT DEFAULT '',"
    "contract_end TEXT DEFAULT '',perf_period TEXT DEFAULT '',perf_level TEXT DEFAULT '',"
    "perf_score REAL DEFAULT 0);\n"
)
add("10 hr DDL (第二处/tab) 8 列", _HR_DDL_OLD, _HR_DDL_NEW)

# ── 11. employee_create allowed 白名单加 8 键（tab 缩进）───────────
add(
    "11 employee allowed 8 键",
    "\tallowed = ['employee_no','department_id','position','hire_date','id_card','bank_name',"
    "'bank_account','social_insurance_city','social_insurance_base','housing_fund_base',"
    "'salary_structure','warehouse_id']\n",
    "\tallowed = ['employee_no','department_id','position','hire_date','id_card','bank_name',"
    "'bank_account','social_insurance_city','social_insurance_base','housing_fund_base',"
    "'salary_structure','warehouse_id','contract_no','contract_type','contract_sign_date',"
    "'contract_start','contract_end','perf_period','perf_level','perf_score']\n",
)

# ── 12. summary 客户列顺序接线 ──────────────────────────────────────
add(
    "12 apply_unit_order 接线",
    "            \"GROUP BY s.store_name ORDER BY mn\",\n"
    "        ).fetchall()]\n"
    "        # 租户库无 users 表（在主库）——人名在 controller 层补，这里先用 user_id\n",
    "            \"GROUP BY s.store_name ORDER BY mn\",\n"
    "        ).fetchall()]\n"
    "        # 🔴 v7xx（2026-10-30）列顺序 = 老板指定的事业顺序，不再是「谁先报过谁在前」。\n"
    "        # 老板原话：「我需要按这个顺序，你调整一下」「从现在开始每期顺序不要变」。\n"
    "        # 排序只换位置：成员仍由上面这条 SQL（含 hidden 过滤）决定 —— 本步不增不减任何列，\n"
    "        # 未列入顺序的新客户排在其后（保持原相对顺序），见 db/queries/forecast_unit_order.py。\n"
    "        # fail-safe：取不到配置 / 读库失败 ⇒ 原样返回（排序坏掉不该让汇总表打不开）。\n"
    "        all_units = apply_unit_order(all_units)\n"
    "        # 租户库无 users 表（在主库）——人名在 controller 层补，这里先用 user_id\n",
)

# ── 13. summary 下发 import_name ────────────────────────────────────
add(
    "13 summary import_name",
    "                    \" COALESCE(NULLIF(p.name,''), r.product_name) AS name,\"\n",
    "                    \" COALESCE(NULLIF(p.name,''), r.product_name) AS name,\"\n"
    "                    # v673：**报单快照名**单独下发（与上面的展示名并存，不是替代）。\n"
    "                    #   由来：本期 187 行里有 20 行的品名写着下单节奏（「单号下单」「（3.7.11…）」），\n"
    "                    #   而那行字只在**导入模板的快照名**里，商品档案名早被改成了规范品名\n"
    "                    #   （实测 187 行里 91 行这两个名字不一致）⇒ 「批量设置下单日 → 从品名识别」\n"
    "                    #   若只看展示名会漏掉这 20 个。前端只把它当识别的第二依据，不展示。\n"
    "                    \" COALESCE(r.product_name,'') AS import_name,\"\n",
)

# ── 14. summary 下发 yonghui_code / order_days ──────────────────────
add(
    "14 summary yonghui_code + order_days",
    "                    \" COALESCE(p.arrival_lead_days,0) AS arrival_lead_days,\"\n",
    "                    \" COALESCE(p.arrival_lead_days,0) AS arrival_lead_days,\"\n"
    "                    # v670：永辉代码。汇总表新增的「永辉编码」列靠它 —— 这条 SQL 是\n"
    "                    #   summary 主档行的**唯一来源**，漏了它前端该列恒空（与 v184 到货周期同一个坑）。\n"
    "                    \" COALESCE(p.yonghui_code,'') AS yonghui_code,\"\n"
    "                    # v673：下单日节奏。同样必须随行下发 —— 「今日下单」筛选与「下单日」列\n"
    "                    #   都要按行判定，off-archive 行不经过 products/grid（v184 到货周期同一个坑）。\n"
    "                    \" COALESCE(p.order_days,'') AS order_days,\"\n",
)

# ── 15. 租户库 products 补 yonghui_code / order_days ────────────────
add(
    "15 租户库 products 补 2 列",
    "            for _cn, _ct in ((\"ordering_entity\", \"TEXT DEFAULT ''\"), "
    "(\"arrival_lead_days\", \"INTEGER DEFAULT 0\"), (\"dist_price\", \"REAL DEFAULT 0\")):\n",
    "            for _cn, _ct in ((\"ordering_entity\", \"TEXT DEFAULT ''\"), "
    "(\"arrival_lead_days\", \"INTEGER DEFAULT 0\"), (\"dist_price\", \"REAL DEFAULT 0\"), "
    "(\"yonghui_code\", \"TEXT DEFAULT ''\"), (\"order_days\", \"TEXT DEFAULT ''\")):\n",
)

# ── 16~18. 撤回判据（can_recall / store_scopes）—— 默认**不发**，见 RECALL_ITEMS
RECALL_ITEMS = []


def add_recall(label, old, new):
    RECALL_ITEMS.append((label, old, new))


add_recall(
    "16 can_recall 逐条下发",
    "            d[\"can_delete\"] = bool(_owner and _writable)\n",
    "            d[\"can_delete\"] = bool(_owner and _writable)\n"
    "            # v755：逐条补 `can_recall` —— 撤回按钮的归属闸门，与 `forecast_submission_recall`\n"
    "            #   判据**逐条同源**：pending 且（本人 或 管理员/老板/督导）且 期次仍可写。\n"
    "            #   为什么必须由服务端给（2026-11-04 员工报障）：\n"
    "            #     本列表范围含「我负责门店报过的」单（v224）⇒ 员工会看到**老板/督导导入或代改**\n"
    "            #     的 pending 单。小程序此前只按 `status==='pending'` 亮撤回按钮 ⇒ 员工点了列表里\n"
    "            #     别人的单，被后端「仅本人或管理员可撤回」挡回，而他坚信点的是自己的单。\n"
    "            #   ⇒ 与 `can_delete` 同族：入口是否出现由服务端算，前端不许自己判。\n"
    "            #   ⚠️ 期次可写这道闸不能省：撤回路由层另有 forecast_period_writable 硬锁，\n"
    "            #      不带就会在「期次已截止」时再造一个「点了就报错」的假入口。\n"
    "            # v757：判据收敛到 `forecast_recall_allowed`（与写入口同一函数）。\n"
    "            #   较 v755 多一条通路：「该单的 (store_id, store_kind) ∈ 我的报单范围」。\n"
    "            #   为什么（2026-11-04 导购马耀秀报障）：她报进的是主管的导入行，\n"
    "            #   `user_id` 恒为老板 ⇒ 「本人」永不成立 ⇒ 按钮永远不出现。详见该函数 docstring。\n"
    "            d[\"can_recall\"] = bool(\n"
    "                _writable and d.get(\"status\") == \"pending\"\n"
    "                and forecast_recall_allowed(d, user_id=user_id, role=role, store_scopes=pairs)\n"
    "            )\n",
)

# ── 17. 撤回写侧：签名加 store_scopes ───────────────────────────────
add_recall(
    "17 recall 签名 + docstring",
    "def forecast_submission_recall(submission_id, user_id=0, role=\"\"):\n"
    "    \"\"\"员工撤回本人待审批预报单（仅 pending 可撤回）。管理员/老板/督导可撤回任意 pending。\"\"\"\n",
    "def forecast_submission_recall(submission_id, user_id=0, role=\"\", store_scopes=None):\n"
    "    \"\"\"员工撤回待审批预报单（仅 pending 可撤回）。\n"
    "\n"
    "    许可判据 = `forecast_recall_allowed()`（唯一实现，与列表 `can_recall` 同源）：\n"
    "      本人 ／ 管理员元组 ／ **该单在我的报单范围**（v757 新增）。\n"
    "    `store_scopes` 由路由层用 `report_subject_stores` 解析后传入 —— 与提交越权\n"
    "    校验**同一个函数**，两处同源。传 None 时退化为旧的「本人 / 管理员」判据（向后兼容）。\n"
    "    \"\"\"\n",
)

# ── 18. 撤回写侧：判据收敛 ──────────────────────────────────────────
add_recall(
    "18 recall 判据收敛",
    "        if int(row[\"user_id\"]) != int(user_id) and role not in (\"admin\", \"boss\", \"supervisor\"):\n",
    "        if not forecast_recall_allowed(row, user_id=user_id, role=role, store_scopes=store_scopes):\n",
)


def main():
    apply = "--apply" in sys.argv
    with_recall = "--with-recall" in sys.argv
    todo = list(ITEMS) + (list(RECALL_ITEMS) if with_recall else [])
    path = os.path.abspath(SRC)
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    before = len(text)

    print("目标：%s" % path)
    print("模式：%s｜撤回判据(16~18)：%s"
          % ("APPLY" if apply else "DRY-RUN",
             "含" if with_recall else "跳过（无消费端，留小程序发版批次）"))
    print("-" * 70)

    bad = []
    for label, old, new in todo:
        cnt = text.count(old)
        if cnt != 1:
            bad.append((label, cnt))
            print("  ✗ %-34s 命中 %d 次（要求 1）" % (label, cnt))
            continue
        text = text.replace(old, new, 1)
        print("  ✓ %-34s +%d 行" % (label, new.count("\n") - old.count("\n")))

    print("-" * 70)
    if bad:
        print("❌ %d 项锚点异常，未写入。" % len(bad))
        return 1

    if apply:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print("✅ 已写入。字符 %d → %d，行数 %d → %d"
              % (before, len(text), text.count("\n"), text.count("\n")))
    else:
        print("ℹ️  dry-run：%d/%d 锚点唯一命中，未写入（加 --apply 生效）。"
              % (len(todo), len(todo)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
