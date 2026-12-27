/* 报表百分比展示：负数必须真实保留，缺数与非法值不得伪装成 0。 */
export function formatPercent(value) {
  if (value == null || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return n.toFixed(1) + '%'
}

/* 销售额加权毛利率：销售额必须为正数才有可解释的百分比。 */
export function calcMarginPercent(revenue, cost) {
  const rev = Number(revenue)
  const expense = Number(cost)
  if (!Number.isFinite(rev) || !Number.isFinite(expense) || rev <= 0) return null
  return Math.round(1000 * (rev - expense) / rev) / 10
}
