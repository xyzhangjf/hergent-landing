#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatPercent, calcMarginPercent } from '../src/utils/percent.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const displayCases = [
  [-12.34, '-12.3%', '负毛利率不得被钳成零'],
  ['-0.06', '-0.1%', '字符串负数按同一规则四舍五入'],
  [0, '0.0%', '真实零值仍显示零'],
  [12.34, '12.3%', '正值格式不回归'],
  ['100', '100.0%', '数字字符串正常显示'],
  [null, '—', 'null 是缺数'],
  [undefined, '—', 'undefined 是缺数'],
  ['', '—', '空字符串是缺数'],
  ['not-a-number', '—', '非法值不得显示 NaN'],
  [Number.NaN, '—', 'NaN 不得进入界面'],
  [Number.POSITIVE_INFINITY, '—', 'Infinity 不得进入界面'],
]
for (const [input, expected, message] of displayCases) {
  assert.equal(formatPercent(input), expected, message)
}

assert.equal(calcMarginPercent(100, 112.34), -12.3, '成本高于收入时返回负毛利率')
assert.equal(calcMarginPercent(100, 0), 100, '零成本口径保持原计算结果')
assert.equal(calcMarginPercent(100, 40), 60, '正毛利率保持原计算结果')
assert.equal(calcMarginPercent(0, 0), null, '无销售额时毛利率不可计算')
assert.equal(calcMarginPercent(-100, 40), null, '负销售额不伪造可解释毛利率')
assert.equal(calcMarginPercent('bad', 40), null, '非法销售额返回缺数')

const marginPages = [
  'src/pages/reports/CompanyProfit.vue',
  'src/pages/reports/CustomerProfitAnalysis.vue',
  'src/pages/reports/SummaryReport.vue',
]
for (const rel of marginPages) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8')
  assert.match(src, /from '\.\.\/\.\.\/utils\/percent\.js'/, `${rel} 必须使用共享百分比函数`)
  assert.doesNotMatch(src, /n\s*>\s*0\s*\?\s*n\s*:\s*0/, `${rel} 不得恢复负数钳零`)
}
for (const rel of ['src/pages/reports/CompanyProfit.vue', 'src/pages/reports/SummaryReport.vue']) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8')
  assert.match(src, /calcMarginPercent\(rev,\s*cost\)/, `${rel} 汇总毛利率必须处理缺数`)
}

/* 坏样本自证：旧实现必须在关键场景失败。 */
function oldFmtPct(v) { const n = Number(v || 0); return (n > 0 ? n : 0).toFixed(1) + '%' }
assert.notEqual(oldFmtPct(-12.34), formatPercent(-12.34))
assert.notEqual(oldFmtPct(null), formatPercent(null))
assert.equal(oldFmtPct(12.34), formatPercent(12.34))

console.log(`PASS: ${displayCases.length} 组展示 + 6 组计算 + ${marginPages.length} 页接线；负值、零值、缺数与旧坏样本均已验证`)
