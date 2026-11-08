/* v823（2026-11-08）：预报来源「是否属于电脑端清理范围」的**前端唯一判据**。
 *
 * 背景（预报来源字段解耦 期 1/期 2 已上线，见 docs/预报来源期2与11-07回补-v819-2026-11-08.md）：
 *   · 后端 v819 起 `FORECAST_IMPORT_SCOPE_SQL = "source IN ('web','web_adjust') AND ..."`；
 *     `save_matrix` 保存汇总表时按这个范围幂等清理、再重写差额。
 *   · 汇总接口 `/summary` 的 `rows[].sources[]` 同时下发 `role` 与 `source`
 *     （`erp_db.py::forecast_submission_summary` 的 `by_product` 组装段）。
 *     `source` = 在哪儿录的（mini / web / web_adjust），`role` = 谁的身份。
 *   · 期 3 起**电脑代录行 `role` 留空**，哨兵值 `'导入'` / `'主管调整'` 停写。
 *
 * 为什么前端必须跟着切：v741「改数回退」修复的核心是
 *     保存时 差额 = 合计 − 非导入量；写回后 合计 = 差额 + 非导入量 = 用户填的值。
 *   「非导入量」的定义必须**等于后端清理范围之外**的来源。判据不同源 ⇒ 差额算错 ⇒
 *   「改完刷新又跳回原值 / 数量叠加」的 v741 事故复活。原先 `s.role && s.role !== '导入'`
 *   在期 3 之后会把 `source='web'、role=''` 的行误判，或把 `source='web'、role='某真实角色'`
 *   的行算成非导入，两条路都会算错。
 *
 * 🔴 兼容桥：`source` 为空时退回旧哨兵判据。覆盖两类真实场景 ——
 *    ① v817 之前的历史行（回填脚本只覆盖当时的 295 行，之后新租户/旧后端可能仍为空）；
 *    ② 前端已发版但后端尚未发版。这两类下行为与 v741 逐字一致，不白屏、不误算。
 *    `source` 非空但不在 WEB_SOURCES（如 `mini`）⇒ 视为清理范围之外，与后端 `IN` 判据同源。
 */

/** 与后端 `FORECAST_IMPORT_SCOPE_SQL` 的 `source IN (...)` 逐项对齐。改后端常量时必须同步改这里。 */
export const WEB_SOURCES = ['web', 'web_adjust']

/**
 * 这条来源是否落在后端 save_matrix 的清理范围内（= 电脑录入 / 主管调整）。
 * @param {object} s  `/summary` 下发的 `rows[].sources[]` 中的一条
 */
export function isWebSourceRow(s) {
  if (!s) return false
  const src = String(s.source == null ? '' : s.source).trim()
  if (src) return WEB_SOURCES.indexOf(src) >= 0
  // 兼容桥：无 source ⇒ 用 role 哨兵判；role 为空也归「清理范围内」，与旧 `s.role &&` 的过滤结果一致。
  const role = String(s.role == null ? '' : s.role).trim()
  return !role || role === '导入' || role === '主管调整'
}

/** 非导入量 = 后端清理范围之外的来源（小程序报单等）；保存差额要把它从合计里扣掉。 */
export function isNonImportSource(s) {
  return !!s && !isWebSourceRow(s)
}
