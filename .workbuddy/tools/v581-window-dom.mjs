// v581-window-dom.mjs —— 真实 DOM 集成验证：按 vsWindow 公式插 spacer，量滚动总高与首屏填充
//
// 目的：证明「ROW_H 常量 = 真实行高」时，spacer 撑出的滚动总高 == 真实总高，
//       且首屏渲染的行能填满可视区（最后一行与合计之间无空白）。
// 对照：旧常量 34 会让滚动总高虚高约 56%，首屏只填 87%。
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('/Users/zhangjunfeng/.workbuddy/binaries/node/workspace/')
const puppeteer = require('puppeteer-core')

const DIST = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/dist/assets'
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const TOOLS = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools'

const newest = (re) => fs.readdirSync(DIST).filter((f) => re.test(f))
  .map((f) => ({ f, t: fs.statSync(path.join(DIST, f)).mtimeMs }))
  .sort((a, b) => b.t - a.t)[0]?.f
const indexCss = newest(/^index-.*\.css$/)
const fcCss = newest(/^Forecast-.*\.css$/)
const fcCssText = fs.readFileSync(path.join(DIST, fcCss), 'utf8')
const SCOPE = fcCssText.match(/\.cross-tbl tbody td\[data-v-([0-9a-f]{8})\]/)[1]
const V = `data-v-${SCOPE}`

const DENSITY = process.argv[2] === 'compact' ? 'compact' : 'cozy'
const TOTAL = 300

const chev = `<span class="exp-chev" ${V}><svg class="ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M9 18l6-6-6-6"/></svg></span>`
const rowHtml = (i, sub) => `<tr class="data-row" ${V}>${`<td class="td fc-name frozen" ${V}>${chev}<div class="pname" ${V}>蒙牛真果粒草莓 250g*12盒 第${i}行</div>${sub ? `<div class="pspec" ${V}>250g · 箱</div>` : ''}</td>`}<td class="td" ${V}>${100 + i}</td><td class="td" ${V}>45.60 /箱</td><td class="td" ${V}>5,472.00</td></tr>`

// 与 src/pages/Forecast.vue 的 vsWindow 完全同构
function simWindow ({ total, viewport, over, hOf }) {
  const hs = Array.from({ length: total }, (_, i) => hOf(i))
  let end = 0
  let acc = 0
  while (end < total && acc < viewport + over * hs[end]) { acc += hs[end]; end++ }
  return { end, top: 0, bottom: hs.slice(end).reduce((a, b) => a + b, 0), totalH: hs.reduce((a, b) => a + b, 0) }
}

const VIEWPORT = 700
const OVER = 8
// 每 5 行有 1 行带副行（≈20%，模拟只有少数商品出现规格副行/系统建议）
const hasSub = (i) => i % 5 === 0

const cases = [
  { tag: '旧常量 34（恒定）', est: 34, perRow: false },
  { tag: '新常量 21（逐行 21/34）', est: 21, perRow: true },
]

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const results = []

for (const c of cases) {
  const hOf = (i) => (c.perRow ? (hasSub(i) ? 34 : 21) : c.est)
  const w = simWindow({ total: TOTAL, viewport: VIEWPORT, over: OVER, hOf })
  // 真实行高由浏览器决定，这里让 DOM 自己说 —— 只插前 w.end 行 + bottom spacer
  const body = Array.from({ length: w.end }, (_, i) => rowHtml(i + 1, hasSub(i))).join('')
  const html = `<!doctype html><html data-density="${DENSITY}"><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${DIST}/${indexCss}">
<link rel="stylesheet" href="file://${DIST}/${fcCss}">
<style>body{margin:0}.grid-area{position:fixed;inset:0;padding:12px;display:flex;flex-direction:column;gap:10px}
.cross-viewport{height:${VIEWPORT}px;overflow:auto}</style></head>
<body><div class="grid-area" ${V}>
<div class="table-wrap cross-viewport" id="vp" ${V}>
<table class="tbl cross-tbl" ${V}><colgroup><col style="width:320px"><col style="width:90px"><col style="width:110px"><col style="width:120px"></colgroup>
<tbody>
<tr class="vs-spacer" ${V} style="height:${w.top}px"><td ${V} colspan="4"></td></tr>
${body}
<tr class="vs-spacer" ${V} style="height:${w.bottom}px"><td ${V} colspan="4"></td></tr>
</tbody></table></div>
<div class="col-total-bar" ${V} style="height:22px;background:var(--bg3)" ${V}>合计</div>
</div></body></html>`

  const tmp = path.join(TOOLS, `_v581_${c.est}.html`)
  fs.writeFileSync(tmp, html)
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 900 })
  await page.goto('file://' + tmp, { waitUntil: 'load' })
  await new Promise((r) => setTimeout(r, 250))

  const got = await page.evaluate((vp) => {
    const el = document.getElementById('vp')
    const rows = [...el.querySelectorAll('tr.data-row')]
    const last = rows[rows.length - 1]
    const first = rows[0]
    const vr = el.getBoundingClientRect()
    return {
      rows: rows.length,
      rowH: +first.getBoundingClientRect().height.toFixed(1),
      scrollH: el.scrollHeight,
      clientH: el.clientHeight,
      lastBottomVsViewportBottom: +(last.getBoundingClientRect().bottom - vr.bottom).toFixed(1),
    }
  }, VIEWPORT)

  results.push({ 方案: c.tag, 估算行高: c.est, '渲染行数': got.rows, '实测首行高': got.rowH, '滚动总高': got.scrollH, '真实总高': w.totalH, '总高误差': got.scrollH - w.totalH, '末行距视口底': got.lastBottomVsViewportBottom })
  await page.close()
  fs.unlinkSync(tmp)
}
await browser.close()

console.log(`\n密度 ${DENSITY}｜${TOTAL} 行（每 5 行 1 行带副行）｜可视高 ${VIEWPORT}px`)
console.table(results)
console.log('\n判据：')
console.log('  「总高误差」≈0 → spacer 与真实高度一致，滚动条长度正确、滚到底能见最后一行')
console.log('  「末行距视口底」≥0 → 首屏填满，末行与合计之间无空白')
