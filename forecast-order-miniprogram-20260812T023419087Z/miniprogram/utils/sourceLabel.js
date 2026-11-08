/* 预报来源明细「来源」列的显示译名 —— 唯一事实源（v821，2026-11-08）。
 *
 * 🔴 为什么单独抽出来：这一列历史上读 `forecast_submissions.role`，而 `role` 是
 *   「一列两义」：既存真实账号角色（sales/guide/boss/distributor…），又存两个中文
 *   哨兵（'导入' / '主管调整'）冒充录入渠道。后端 v816~v819 已把渠道拆到独立的
 *   `source` 字段（mini / web / web_adjust），汇总接口的 `sources[]` 同时下发两者。
 *   🔴 期 3 起电脑代录行的 `role` 会**留空**，若仍按 role 判渠道，该行必然显示「未署名」。
 *
 * 判据顺序（不要调换）：
 *   ① source 有合法渠道值 → 说渠道：web=电脑录入、web_adjust=主管调整；
 *      mini=手机报单 → 显示**真实身份**（复用 utils/roles.js 的译名，与「我的」页同源）。
 *   ② source 缺失 / 空 / 后端将来新增的未知值 → 兼容桥，沿用 v814 旧判据，
 *      保证历史数据、过渡期与旧后端下界面文案逐字不变，不静默吞掉新渠道。
 *
 * ⚠️ 有意不把未知 source 直接吐成英文：与 utils/roles.js「未知角色显式标记」同族约定，
 *    未知值走兼容桥后仍由 role 决定；role 也异常时由 roleText 显式暴露。
 */
const { roleText } = require('./roles')

// 后端 `SUB_SOURCE_VALUES = ("mini","web","web_adjust")` 的中文译名，与 v814 哨兵译名保持一致
const CHANNEL_TEXT = {
  web: '电脑录入',
  web_adjust: '主管调整'
}

// 过渡期 role 里仍可能出现的中文哨兵；期 3 停写后仅用于兼容历史行与脏数据
const SENTINEL_TEXT = {
  '导入': '电脑录入',
  '主管调整': '主管调整'
}

/**
 * @param {string} source 后端 sources[].source（mini / web / web_adjust / ''）
 * @param {string} role   后端 sources[].role（真实角色 / 中文哨兵 / 期 3 起可能为空）
 * @returns {string} 界面与「一键复制表格」共用的中文显示名，永不为空
 */
function sourceLabel(source, role) {
  const s = String(source || '').trim().toLowerCase()
  const r = String(role || '').trim()
  if (CHANNEL_TEXT[s]) return CHANNEL_TEXT[s]
  if (s === 'mini') {
    if (!r) return '手机报单'
    return SENTINEL_TEXT[r] || roleText(r)
  }
  // 兼容桥：source 缺失/未知 ⇒ 沿用 v814 旧判据（role 哨兵 → 渠道文案；角色 → 身份译名）
  if (!r) return '未署名'
  return SENTINEL_TEXT[r] || roleText(r)
}

module.exports = { CHANNEL_TEXT, SENTINEL_TEXT, sourceLabel }
