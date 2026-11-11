// v575-rowheight-probe.mjs —— 实测「本期预报」网格行高（只读态 vs 编辑态）
//
// 为什么需要它：行高是几何问题，靠读 CSS 推算会错（v571 就因样本漏了 .exp-chev，
// 量出 37.3px 而线上实际 58.5px，误报已修好）。必须用真实构建产物 + 真渲染。
//
// 用法：node v575-rowheight-probe.mjs
// 依赖：编译好的 dist/（assets 里 index-*.css + Forecast-*.css），系统 Chrome。
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('/Users/zhangjunfeng/.workbuddy/binaries/node/workspace/')
const puppeteer = require('puppeteer-core')

const DIST = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/dist/assets'
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// 🔴 必须按 mtime 取最新 —— 按文件名字典序取会在 dist 累积旧产物时静默拿到上一版
//    （实测踩过：改完 CSS 重跑探针，数字一个都没变，因为加载的是旧 hash 文件）。
const newest = (re) => fs.readdirSync(DIST).filter((f) => re.test(f))
  .map((f) => ({ f, t: fs.statSync(path.join(DIST, f)).mtimeMs }))
  .sort((a, b) => b.t - a.t)[0]?.f
const indexCss = newest(/^index-.*\.css$/)
const fcCss = newest(/^Forecast-.*\.css$/)
if (!indexCss || !fcCss) { console.error('缺构建产物：', indexCss, fcCss); process.exit(1) }

// scopeId 必须从**目标选择器**（.cross-tbl tbody td）上提取，不能取文件里第一个 data-v-
const fcCssText = fs.readFileSync(path.join(DIST, fcCss), 'utf8')
const m = fcCssText.match(/\.cross-tbl tbody td\[data-v-([0-9a-f]{8})\]/)
if (!m) { console.error('未找到 .cross-tbl tbody td 的 scopeId'); process.exit(1) }
const SCOPE = m[1]

const DENSITY = process.argv[2] === 'cozy' ? 'cozy' : 'compact'
const V = `data-v-${SCOPE}`

const row = (label, cells) => `<tr class="data-row" data-lbl="${label}">${cells}</tr>`
const td = (cls, html) => `<td class="${cls}" ${V}>${html}</td>`

const chev = `<span class="exp-chev" ${V}><svg class="ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M9 18l6-6-6-6"/></svg></span>`
const nameCell = (extra) => td('fc-name frozen', `${chev}<div class="pname" ${V}>蒙牛真果粒草莓 250g*12盒${extra || ''}</div>`)
const specLine = `<div class="pspec" ${V}>250g · 箱</div>`
const aiLine = `<div class="ai-hint" ${V}>系统建议 120箱<span class="hint" ${V}>（近12期均值）</span></div>`
const badge = `<span class="store-badge" ${V}>3 店报</span>`

const html = `<!doctype html><html data-density="${DENSITY}"><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${DIST}/${indexCss}">
<link rel="stylesheet" href="file://${DIST}/${fcCss}">
<style>body{margin:0;background:var(--bg);font-family:-apple-system,system-ui,sans-serif}
.wrap{width:1400px;padding:8px}
table{width:100%}</style></head><body><div class="wrap">
<table class="tbl cross-tbl" ${V}><colgroup><col style="width:200px"><col><col><col></colgroup>
<tbody>
${row('只读·纯品名', nameCell() + td('num', '128') + td('num', '64') + td('num', '¥1,920'))}
${row('只读·品名+店报角标', nameCell(badge) + td('num', '128') + td('num', '64') + td('num', '¥1,920'))}
${row('只读·品名+规格行', nameCell(badge + specLine) + td('num', '128') + td('num', '64') + td('num', '¥1,920'))}
${row('只读·品名+AI建议行', nameCell(badge + aiLine) + td('num', '128') + td('num', '64') + td('num', '¥1,920'))}
</tbody></table>
<div style="height:12px"></div>
<table class="tbl cross-tbl edit-tbl" ${V}><colgroup><col style="width:200px"><col><col><col></colgroup>
<tbody>
${row('编辑·品名框+数量框', td('fc-name frozen', `<input class="cell-input cell-name" ${V} value="蒙牛真果粒草莓 250g*12盒">`) + td('num', `<input class="cell-input cell-qty" ${V} value="128">`) + td('num', `<input class="cell-input cell-qty" ${V} value="64">`) + td('num calc price', `<input class="cell-input cell-price" ${V} value="15">`))}
${row('编辑·品名框+数量框2', td('fc-name frozen', `<input class="cell-input cell-name" ${V} value="蒙牛真果粒草莓 250g*12盒">`) + td('num', `<input class="cell-input cell-qty" ${V} value="128">`) + td('num', `<input class="cell-input cell-qty" ${V} value="64">`) + td('num calc price', `<input class="cell-input cell-price" ${V} value="15">`))}
</tbody></table>
</div></body></html>`

const tmp = path.join('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools', '_v575_probe.html')
fs.writeFileSync(tmp, html)

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 2 })
await page.goto('file://' + tmp, { waitUntil: 'load' })
await new Promise((r) => setTimeout(r, 300))

const out = await page.evaluate(() => {
  const res = []
  document.querySelectorAll('tr.data-row').forEach((tr) => {
    const tds = [...tr.children]
    const r = { label: tr.dataset.lbl, trH: +tr.getBoundingClientRect().height.toFixed(1) }
    r.cells = tds.map((tdc) => {
      const cs = getComputedStyle(tdc)
      const inner = [...tdc.children].map((c) => `${c.tagName.toLowerCase()}.${c.className.split(' ')[0]}:${c.getBoundingClientRect().height.toFixed(1)}`)
      return {
        h: +tdc.getBoundingClientRect().height.toFixed(1),
        pad: `${cs.paddingTop}/${cs.paddingBottom}`,
        lh: cs.lineHeight,
        inner,
      }
    })
    res.push(r)
  })
  return res
})

console.log(`\n=== density=${DENSITY}  scopeId=${SCOPE}  css=${fcCss} ===`)
for (const r of out) {
  console.log(`\n[${r.label}]  tr = ${r.trH}px`)
  r.cells.forEach((c, i) => console.log(`   td${i}: h=${c.h} pad=${c.pad} line-height=${c.lh}  ${c.inner.join(' ')}`))
}
await page.screenshot({ path: '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v575_probe.png', fullPage: true })
await browser.close()
fs.unlinkSync(tmp)
