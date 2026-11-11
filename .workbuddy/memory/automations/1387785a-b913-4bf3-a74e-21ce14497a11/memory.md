# Hermes Agent 官方更新监控 — 执行记录

## 2026-09-06（首次执行）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub v2026.8.31 = v0.21.0「Pantheon」(2026-08-31)，晚于已评估的 v2026.8.27(v0.20.6)；PyPI 仍停 0.19.0（滞后，不作为依据）。
- 已浅克隆 v2026.8.31 到 /tmp/hermes-231-src 做 5 耦合点静态核查：
  - ① /v1/chat/completions：gateway/platforms/api_server.py 原生提供(端口8642/API_SERVER_KEY) + proxy /v1/{tail} 仍在 → 语义兼容、形态待核
  - ② /v1/skills：v0.21.0 在 gateway api_server 恢复(相对 v0.20.6 纯 /api/skills 是逆转)，返回 {object,data[]} 匹配 hergent → 新形态下兼容
  - ③ cron bridge：全仓零结果，**仍未回归** → 断裂依旧（升级=定时任务全挂）
  - ④ config：mcp_servers 顶层键仍读(兼容)；cors_origins/api_server 挪 extra/环境变量 → 需迁移
  - ⑤ ~/.hermes/SOUL.md 仍被引擎原样读取注入 → 兼容
- 关键事实：v0.21.0 引入全新 gateway/ 运行时（默认端口 8642、API_SERVER_KEY、进程监管），架构变化比 v0.20.6 更大；新能力 90% 桌面/多机器人向，对 hergent 增益≈0；唯一亮点 cron 记忆化被 cron 桥接断裂抵消。
- 环境备注：本机代理 127.0.0.1:63932 已失效，GitHub 直连可用（克隆前必须 unset 代理变量）。
- 报告：docs/hermes-update-monitor/2026-09-06.md（目录首次创建，仅 1 份，无过期清理动作）。
- 升级触发条件（写进报告）：官方出现 headless/server 正式发行说明、或修复 cron bridge/config 迁移/18765 兼容、或严重安全公告波及 v0.19.0 暴露面。

## 2026-09-06（第二次触发，实际为会话续接任务）
- 本次触发 user_query = 「继续基于摘要上下文完成对话」（非 Hermes 官方复检），实际执行的是 WorkBuddy 深挖第二期 7 项增量的最后一项 **P2-⑦ 技能/配方自进化 + 审计**。
- 完成：新增 `server/routers/recipe_evolution.py`（recipe_proposals 提案表 + 审批合并 + record_recipe_audit 主库审计），三处配方保存端点接入审计；生产 E2E（demo 租户）全链路通过；commit 78211f4，health 200。
- 详见项目日志 `.workbuddy/memory/2026-09-06.md` §7 与报告 `docs/Hermes引擎×WorkBuddy-深挖第二期-产品机制借鉴-2026-09-06.md` §5。Hermes 官方升级结论维持上一轮：**A 无需升级，v0.19.0**。

## 2026-09-07（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 仍止于 **v2026.8.31 = v0.21.0「Pantheon」(2026-08-31)**，一周内无新 tag，与 09-06 已评估版完全相同；PyPI 仍停 0.19.0。
- 复用 /tmp/hermes-231-src（v2026.8.31 仍存在）对 5 耦合点做了 grep 复核，与上次结果一致：①/v1/chat/completions 在 gateway 仍在（新运行时端口 8642/API_SERVER_KEY）；②/v1/skills 已恢复（api_server.py:2235）；③ cron bridge **仍未回归（零命中）→ 升级=定时任务全挂**；④ cors_origins 改读 extra/env(API_SERVER_CORS_ORIGINS)，mcp_servers 顶层仍读；⑤ SOUL.md 仍被 discovery+read 原样注入。
- 报告：docs/hermes-update-monitor/2026-09-07.md（目录共 2 份，无需清理）。
- 升级触发条件未变：headless/server 发行说明、cron bridge/config 迁移/18765 兼容修复、或波及 v0.19.0 的严重安全公告。

## 2026-09-08（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub **v2026.9.7 = v0.21.1**（2026-09-07 22:17 UTC，v0.21.0 后 632 PR 滚动汇总，无破坏性公告，完整说明待 v0.22.0）；PyPI 仍停 0.19.0。此为上一轮（09-07 早间执行）之后的新 tag，已按流程做全量核查。
- 下载方式变更：git 直连 GitHub 报 Empty reply、代理 63932 已死 → 改用 **curl codeload.github.com + --http1.1** 拉 tar.gz（66MB）解压至 /tmp/hermes-271-src（183M/5815 py，保留供复查）。
- 5 耦合点核查（v0.21.1）：① /v1/chat/completions 在 gateway 路由表+OpenAI handler（兼容）；② /v1/skills 恢复于 api_server.py:1510 返回 {object,list,data}（兼容）；③ **cron bridge 全仓零命中仍未回归 → 升级=定时任务全挂（断裂依旧）**；④ **config 有实质改善**：gateway/config_loader.py 会把 platforms.api_server 旧键 port/key/host/cors_origins/model_name 桥接进 extra，mcp_servers 顶层仍读（软化了 v0.21.0 评估的"必手改迁移"，仍须 staging 实测）；⑤ SOUL.md 仍被 prompt_builder 读取注入（兼容）。
- v0.21.1 新能力（模块化/启动性能/桌面会话/MCP 授权/cron 修复）90% 桌面向，hergent 增益≈0；新 tag 相对 v0.21.0 无 hergent 需要项 → 维持 A。
- 安全观察：PyPI 4 条未修复漏洞记录（≤0.12.0+飞书 webhook），v0.19.0 理论安全漂移，暴露面小未达触发标准，入观察。
- 报告：docs/hermes-update-monitor/2026-09-08.md（目录共 3 份，无需清理）。

## 2026-09-09（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 仍止于 **v2026.9.7 = v0.21.1**（2026-09-07），自 09-08 全量核查后无新 tag；PyPI 仍停 0.19.0（滞后，不作为依据）。
- 复用 /tmp/hermes-271-src（v2026.9.7 仍存在）做 5 耦合点 grep 复核，结果与 09-08 完全一致：①/v1/chat/completions gateway api_server.py:1522 + openai_routes（兼容）；②/v1/skills api_server.py:1510（兼容）；③ **cron bridge 全仓零命中仍未回归 → 升级=定时任务全挂（否决项）**；④ config_loader.py:157 桥接 port/key/host/cors_origins/model_name 进 extra（软迁移仍需 staging 实测）；⑤ SOUL.md 被 gateway/run_turn_runner.py:849 discovery 原样读取（兼容）。
- 无新增能力/修复/安全公告需要裁决 → 直接沿用 A，未做新克隆。
- 报告：docs/hermes-update-monitor/2026-09-09.md（目录共 4 份，无需清理）。
- 环境备注：GitHub Releases/PyPI WebFetch 均直连成功，无需本机代理。另：项目 MEMORY.md 超限 9389 字符已压缩至 ~3k。
- 升级触发条件未变：headless/server 发行说明、cron bridge/config 迁移/18765 兼容修复、或波及 v0.19.0 的严重安全公告。

## 2026-09-28（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 已推进至 **v2026.9.24 = v0.21.5**（2026-09-24）；自 09-09 全量核查后新增 4 tag：v2026.9.11(v0.21.2)/v2026.9.14(v0.21.3)/v2026.9.21(v0.21.4)/v2026.9.24(v0.21.5)。PyPI 仍停 0.19.0（滞后）。
- 浅克隆 v2026.9.24 到 /tmp/hermes-295-src（7059 py，72MB，保留）对 5 耦合点做 grep 核查，结果与 v0.21.1 一致：
  - ① /v1/chat/completions：proxy(server.py:180) + api_server.py:1615 仍在 → 兼容
  - ② /v1/skills：api_server.py:87/1603/2780 已恢复且返回 {object,list,data} → 兼容（比 v0.20.6 评估更宽松，ai_skills.py 无需改）
  - ③ **cron bridge 全仓零命中仍未回归 → 升级=定时任务全挂（否决项不变）**
  - ④ config：api_server.py:1179 读 extra.cors_origins/env；config_loader 桥接 platforms.api_server.{port,key,host,cors_origins,model_name}→extra；mcp_servers 顶层仍读 → 软迁移仍须 staging 实测
  - ⑤ SOUL.md：config.py:501(home/SOUL.md) + run_turn_runner:1001 discovery 仍原样注入 → 兼容
- 4 个新 patch tag 均为桌面/多 profile/state.db/网关会话修复，无 hergent 需要项 → 维持 A。安全触发未达阈值（PyPI 旧漏洞≤0.12.0+飞书 webhook 不波及单 profile 服务端）。
- 报告：docs/hermes-update-monitor/2026-09-28.md（目录现 7 份，无需清理）。
- 升级触发条件未变：headless/server 发行说明、cron bridge/config 迁移/18765 兼容修复、或波及 v0.19.0 的严重安全公告。

## 2026-10-05（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 仍止于 **v2026.9.24 = v0.21.5**（2026-09-24），自 09-28 全量核查后**无新 tag**；PyPI 仍停 0.19.0（滞后）。
- 环境变化：/tmp/hermes-295-src 旧克隆内容被 /tmp 清理清空（仅空目录壳），本次重新 curl codeload 拉 tar.gz（72MB→210M/7059 py）还原，对 5 耦合点做真实复测（非沿用记忆）。
- 5 耦合点复测结果与 09-28 逐条一致：①/v1/chat/completions proxy server.py:180 + api_server.py:1615 兼容；②/v1/skills 已恢复 api_server.py:87/1603/2768 兼容；③ **cron bridge 全仓零命中仍未回归（否决项不变）**；④ cors_origins/api_server 旧键由 config_loader.py:146/313 自动桥接 extra（软迁移），mcp_servers 顶层仍读；⑤ SOUL.md 仍被 config.py:501 读取注入 兼容。
- v0.21.5 新能力 90% 桌面向，hergent 增益≈0；无新修复/安全公告需裁决 → 维持 A。
- 报告：docs/hermes-update-monitor/2026-10-05.md（目录共 8 份，无需清理）。
- 升级触发条件未变：headless/server 发行说明、cron bridge/config 迁移/18765 兼容修复、或波及 v0.19.0 的严重安全公告。

## 2026-10-19（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 已推进至 **v0.22.2（2026-10-15）**（v0.22.1 为错误构建已弃用）；自 10-05 全量核查后新增 5 tag：v0.21.6/v0.21.7/v0.22.0/v0.22.1(坏)/v0.22.2。PyPI 仍停 0.19.0。
- 浅克隆 v0.22.2 到 /tmp/hermes-222-src（8503 py）对 5 耦合点做 grep 核查，语义形态相对 v0.21.5 **完全未变**：
  - ① /v1/chat/completions 路由仍在（api_server.py:82/1746）✅语义兼容；但**新增硬约束**：api_server 强制需 API_SERVER_KEY(≥16字符)才能启动（含loopback，:4421-4450）→ 新迁移项
  - ② /v1/skills 已恢复（api_server.py:88/1734/2928）✅兼容
  - ③ **cron bridge 全仓零命中仍未回归（否决项不变）**；但 v0.22.2 已有替代 `/api/jobs` HTTP 接口（:1753-1760 + /api/cron/fire），改写 cron_tasks.py 可替代
  - ④ cors_origins 改读 extra（自动桥接），mcp_servers 顶层仍读（methods_profiles.py:369）⚠️软迁移 + API_SERVER_KEY 必填新增
  - ⑤ SOUL.md 仍逐轮从磁盘重读注入（run_turn_runner.py:1134-1136 load_soul_identity=True，skip_context_files 为可选退出）✅兼容，格式协议存活
- v0.22.x 对 hergent 潜在增益仅 2 项：①Linux重启网关自愈（针对新gateway运行时，对 v0.19.0 单进程不直接适用）；②httpx 安全升级 2.12.0（可就地 bump，无需升 Hermes）。其余 90% 桌面/多租户向，增益≈0。
- 升级触发条件补充：若官方发布针对 v0.19.0 既有单进程运行时的关键 CVE/重启自愈修复且无法就地 patch，则重新评估。
- 报告：docs/hermes-update-monitor/2026-10-19.md（目录现 9 份，无需清理）。

## 2026-10-26（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 已推进至 **v0.22.5（2026-10-23）**；自 10-19 全量核查后新增 3 tag：v0.22.3(10-21)/v0.22.4(10-21)/v0.22.5(10-23)。PyPI 仍停 0.19.0（滞后）。
- 克隆 v0.22.5 到 /tmp/hermes-225-src（10030 py，83MB tar）对 5 耦合点 grep 核查，结果与 v0.22.2 **完全一致**：
  - ① /v1/chat/completions 路由仍在（api_server.py:82/1674 + openai_routes:826）→ 语义兼容；形态待迁移（api_server 默认 8642 + 强制 API_SERVER_KEY）
  - ② /v1/skills 已恢复（api_server.py:89/1662/2876）返回 {object,list,data} → ai_skills.py 无需改，兼容
  - ③ **cron bridge 全仓零命中仍未回归（否决项不变）**；/api/jobs + /api/cron/fire HTTP 替代仍在（:1681-1693）
  - ④ cors_origins 改读 env API_SERVER_CORS_ORIGINS→extra（config_env.py:119，软迁移）；**API_SERVER_KEY 强制 ≥16 字符**（stage2-hook.sh:484/config.py:545/wake.py:243，v0.22.2 起持续新增项）；mcp_servers 顶层仍读（session_policy_refresh.py:103/cron/scheduler.py:1853）→ spreadsheet stdio 接入仍兼容
  - ⑤ SOUL.md 仍逐轮从磁盘重读注入（session_execution.py:183/cron/scheduler.py:2528/context_file_sources.py:54）→ 格式协议存活
- v0.22.3/4/5 增量全桌面/插件/Cloud 向，hergent 增益≈0；唯一安全项（Pillow13+依赖补丁）是 Hermes 运行时自身依赖，hergent 自有 venv 不继承、且 httpx 安全升级可就地 bump，不构成升级触发。
- 报告：docs/hermes-update-monitor/2026-10-26.md（目录现 10 份，无需清理）。
- 升级触发条件不变：headless/server 发行说明、cron bridge/config/18765 兼容修复、或波及 v0.19.0 的严重安全公告。

## 2026-11-09（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：GitHub 已推进至 **v0.23.0「The Hearth Release」(2026-11-05)**；自 11-02 评估后新增 3 tag：v0.22.6(11-02)/v0.22.7(11-03)/v0.23.0(11-05)。PyPI 仍停 0.19.0（滞后）。
- 克隆 v0.23.0 到 /tmp/hermes-230-src（10746 py，codeload tarball 90MB）对 5 耦合点做 grep 核查，结果与 v0.22.5 **完全一致、无回归无新增 hergent 相关项**：
  - ① /v1/chat/completions 仍在（api_server.py:5/8642 + wake.py:267）→ 语义兼容；形态待迁（强制 API_SERVER_KEY）
  - ② /v1/skills 已恢复 api_server.py:71/1561/2381，返回 {object,list,data} → 兼容
  - ③ **cron bridge 全仓零命中仍未回归（否决项不变）**；/api/cron/fire(:1592)+/api/jobs(:3337) HTTP 替代仍在
  - ④ cors_origins 改读 extra/env（config_env.py:128 / api_server.py:1060，旧键自动桥接软迁移）；**API_SERVER_KEY 强制≥16字符启动**（:1415 无 key 拒绝）→ 新增约束；mcp_servers 顶层仍读（cron/scheduler.py:1833）→ spreadsheet stdio 兼容
  - ⑤ SOUL.md 仍逐轮 load_soul_identity 注入（session_execution.py:183 / session_tui_side.py:115）→ 格式协议存活，新增 refresh-prompts 自动重载
- v0.23.0 增量全桌面/多机/插件/Webapp 向，hergent 增益≈0；安全补丁针对新能力面、非 v0.19.0 CVE → 未达触发阈值 → 维持 A。
- 报告：docs/hermes-update-monitor/2026-11-09.md（目录现 12 份，无需清理）。升级触发条件不变。

## 2026-11-02（例行周检）
- 结论：**A 无需升级，维持生产 v0.19.0**。
- 官方最新：**仍止于 v0.22.5（2026-10-23）**，自 10-26 评估后 10 天内**无新 tag**（GitHub Releases 顶部 15 条全部 ≤2026-10-23）；PyPI 仍停 0.19.0（滞后）。
- 重新 curl codeload 拉 v0.22.5 tarball（83MB，解压 10030 py，与 10-26 克隆数量一致）做 5 耦合点**真实复测**（非沿用记忆），结果与 10-26 逐条一致：
  - ① /v1/chat/completions api_server.py:82 ✅语义兼容（形态待迁：8642+API_SERVER_KEY）
  - ② /v1/skills 恢复 api_server.py:89/1662/2875，返回 {object,list,data} ✅兼容
  - ③ **cron bridge 全仓零命中仍未回归（否决项不变）**；/api/jobs+/api/cron/fire HTTP 替代仍在（:1681-1693）
  - ④ cors_origins 改读 extra/env（config_env.py:119 / api_server.py:1125），软迁移；mcp_servers 顶层仍读 ✅；API_SERVER_KEY 强制≥16字符仍新增约束
  - ⑤ SOUL.md 仍被 context_file_sources.py:90 + session_execution.py:183 + cron/scheduler.py:2528 逐轮重读注入 ✅格式协议存活
- v0.22.3/4/5 增量全桌面/插件/Cloud 向，hergent 增益≈0 → 维持 A。
- 报告：docs/hermes-update-monitor/2026-11-02.md（目录现 11 份，无需清理）。升级触发条件不变。
