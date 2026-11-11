// v581：复刻 vsWindow 数学，验证「估算行高 vs 实际行高」对渲染行数与底部空白的影响
// 公式与 Forecast.vue 的 vsWindow 完全一致（scrollTop=0 首屏场景）
const OVER = 8
const ACTUAL = 21   // 实测真实行高（v575/v579 探针，cozy 档）

function sim ({ total, est, viewportH, actual = ACTUAL }) {
  let end = 0
  let acc = 0
  while (end < total && acc < viewportH + OVER * est) { acc += est; end++ }
  end = Math.min(end, total)
  const rendered = end * actual
  const blank = Math.max(0, viewportH - rendered)
  const spacerBottom = Math.max(0, (total - end) * est)
  return { end, rendered, blank, spacerBottom, total: total * actual }
}

const rows = []
for (const vh of [660, 700, 780, 900]) {
  for (const est of [34, ACTUAL]) {
    const r = sim({ total: 300, est, viewportH: vh })
    rows.push({
      视口高度: vh,
      估算行高: est,
      渲染行数: r.end,
      渲染内容高: r.rendered,
      底部空白: r.blank,
      '底部spacer': r.spacerBottom,
      '真实总高(300行)': r.total,
    })
  }
}
console.table(rows)

console.log('\n对照用户现象（视口 700）')
const oldOne = sim({ total: 300, est: 34, viewportH: 700 })
const newOne = sim({ total: 300, est: ACTUAL, viewportH: 700 })
console.log(`  旧 ROW_H=34 → 只渲染 ${oldOne.end} 行（用户看到「29 个商品」），实际仅占 ${oldOne.rendered}px ⇒ 空白 ${oldOne.blank}px`)
console.log(`  新 ROW_H=21 → 渲染 ${newOne.end} 行，占 ${newOne.rendered}px ≥ 视口 700 ⇒ 空白 ${newOne.blank}px`)

// 混合行高：200 行中 60 行带副行（34px）
function simMixed ({ total, subCount, viewportH, estBase, perRow }) {
  const hs = Array.from({ length: total }, (_, i) => (perRow ? (i < subCount ? 34 : 21) : estBase))
  let end = 0
  let acc = 0
  while (end < total && acc < viewportH + OVER * estBase) { acc += hs[end]; end++ }
  const rendered = hs.slice(0, end).reduce((a, b) => a + b, 0)
  return { end, rendered, blank: Math.max(0, viewportH - rendered) }
}
console.log('\n混合行高（200 行，其中 60 行带副行 34px，视口 700）')
const mixOld = simMixed({ total: 200, subCount: 60, viewportH: 700, estBase: 34, perRow: false })
const mixNew = simMixed({ total: 200, subCount: 60, viewportH: 700, estBase: 21, perRow: true })
console.log(`  旧（恒定 34）：渲染 ${mixOld.end} 行，占 ${mixOld.rendered}px ⇒ 空白 ${mixOld.blank}px`)
console.log(`  新（逐行 21/34）：渲染 ${mixNew.end} 行，占 ${mixNew.rendered}px ⇒ 空白 ${mixNew.blank}px`)
