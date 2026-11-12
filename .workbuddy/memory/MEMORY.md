# Hergent 记忆索引（压缩版）

> 详情见 `memory/YYYY-MM-DD.md`（按日）与 `topics/*.md`（按域）。本文件只留「下次开工必须知道」的硬判据。

## 当前进度（截至 2026-11-12 17:00）
- 计划唯一源：`docs/五模块ERPNext对标差异与补齐计划-2026-11-11.md`（§4 五条口径冻结、§6 交付记录）。
- 已完成：**T0** 口径配置源（`src/constants/bizCaliber.js` 8 项冻结）／**T16** 下线 2 入口（109→107）／**T1** 商品 A 类字段／**T2** 商品第 5 页签四子表／**T15** 证照到期预警 + 信用超限转审批（v856–v858）／**T5-a** 状态跃迁收口 + 退单接入审批（v859）。
- 待做：**T3** 含税价税分离（被 §4.4 两参数卡：税率默认值、不开票客户销项税）／**T4** 批次硬管控（被基础数据卡）／**T5-b** 状态机扩面（资金 11 类 + 仓配 8 类）／**T6** 调拨单多行化。
- 生产基线（v859 后，**每次改造重新拉生产**）：`erp_db.py` 24 022 行 md5 `0c974e6c…`、`server.py` md5 `e1b63976…`、`sales.py` `ff7b1b4d…`、`purchases.py` `bee82369…`、`approvals.py` `48ca8139…`；前端入口 `index-7LBqF6Pl.js`。

## 🔴 最高频硬判据
- **状态机唯一真源 `db/queries/doc_state.py`**（`DOC_SPECS` + `set_doc_status`＝校验跃迁＋乐观锁＋`record_doc_version` 一次做完），现覆盖 5 类：purchase_order／sale_order／transfer_order／purchase_return／return_order。v859 已把全仓 26 处写入收口，**守卫 `.workbuddy/tools/state-write-guard.py` 基线＝裸写 0／豁免 2／动态 0／非法 0**（新增写入点必须先过它）。
- 🔴 **审批两套别混**：`db/queries/approvals.py`（读 `approval_flows`、写业务表 `approval_node/approval_chain`，前端在用＝**真的**）vs `doc_submit_for_approval`/`document_states`（`approval_workflows` 0 行 ⇒ 永远 auto_approved＝死代码）。
- **字段锁与状态白名单同源**：`_phase`(full/submitted/terminal)+`editable_fields`+`assert_no_locked_fields`；乐观锁复用 `status` 令牌（`UPDATE … WHERE id=? AND status=?`），不新增列。
- **doc_versions 惰性建表**，`version` 按 `(doc_type,doc_id)` MAX+1，挂 `set_doc_status` 单一源。v859 前生产**零调用**、表不存在（管道空转）；首次跃迁才建表＝正常。
- **库存写入点＝13 个**（不是 6）；`stock_ledger.py` 已从生产删除，余额只由 `reserve.py` 维护 `reserved_qty`。
- 阶段 0 事实：生产 `inventory_logs` 281 条全是 10-29 opening 快照＝假绿；`status` 无 CHECK；只存草稿不写库存，确认/发货才长流水。
- 计划文档≠实据：`products.tax_code_id`/`tax_rate` 494 行**全 0**、`inventory.batch_no` 282 行**全空**、`fund_docs` 仅 15 列/11 种 doc_type。**开工前先只读 PRAGMA 验一遍。**
## 部署纪律（违反过，代价很大）
- 后端 FLAT `/opt/hergent-erp/`；备份 `_backup/*.pre-vNNN-*` → 具名 scp → `chown hergent:hergent` → 清 `__pycache__` → `systemctl restart hergent-erp` → **端口 8700**（不是 8000）/`/api/health` → 双侧 md5。**禁整目录 rsync --delete**。
- restart 后启动约 7–9 s，`health=000` 别急着判失败：先 `ss -lntp | grep 8700` + `journalctl`。
- **生产领先本地、严禁用 git 仓反向覆盖**；整体覆盖 `erp_db.py`/`server.py` 前必须核「被替换版是功能超集」，看 `diff` 正向（丢了什么）。11-07 就是这样把生产回退的。
- 前端 root `/opt/hergent-cn-v2`；`emptyOutDir:false` 每次 build 全 hash 变 ⇒ `deploy-frontend-closure.py --push`（强制三道守卫）→ 复检全 200 → **再单独换 `index.html`**（两步，否则白屏）。

## 本机坑
`grep "A\|B"` 静默失效 ⇒ 用 `grep -e`/`-E`｜`| head/tail` 会截掉决定性命中｜`git commit -m` 含 `{}`/反引号静默失败 ⇒ `-F`｜`patch` 必须 `--batch -f`+`stdin=DEVNULL`｜zsh `${PIPESTATUS[0]}` 恒空 ⇒ `> file; RC=$?`｜Mac 无 `cat -A`、`sed -i ''` 带换行失败 ⇒ 用 Edit｜**追加文件一律 `>>`/Edit，别用 `>` 覆盖**（11-12 日志曾被整段 HTML 盖掉 1 524 行）。

## 品牌色 v801/v802（已上线）
主色唯一 `#0F766E`（青绿 H175°，v800 试过深青蓝被老板否掉），十档 `--brand-1..10` 由 `apply-brand-v801.py` 可复现。语义按档：`--p`=7、`--p-solid/--p-dark/--chart-1`=8、`--p-solid-h`=9、`--p-ink`=10。深色段**反向取档**（`--p`=7、`--p-ink`=5），因深底照搬浅色暗档只有 3.11:1。小程序 tint／tabBar PNG 必须同批；`.svg` 一年 immutable ⇒ 换图标必改文件名 + 改全部引用。

## 脱敏红线
返利率、进货价、客户名、区域销量、厂家政策按角色隔离，不得出现在无权页面。
