// v579-header-height-probe.mjs —— 实测「本期预报」表头行 vs 合计行的真实高度
//
// 为什么需要它：表头高度不只由 th padding 决定 —— 序号列表头里有一个 30×30 的
// 齿轮按钮（.col-cfg.gear，全局 col-menu.css），客户列表头里有 24px 输入框，
// 都会把整行撑高；合计行则由 tbody td 的 padding:0 + --fc-cell 决定。
// 必须用真实构建产物 + 真渲染量，不能靠读 CSS 推算（v571 踩过）。
//
// 用法：node v579-header-height-probe.mjs [cozy|compact]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('/Users/zhangjunfeng/.workbuddy/binaries/node/workspace/')
const puppeteer = require('puppeteer-core')

const DIST = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/dist/assets'
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const newest = (re) => fs.readdirSync(DIST).filter((f) => re.test(f))
  .map((f) => ({ f, t: fs.statSync(path.join(DIST, f)).mtimeMs }))
  .sort((a, b) => b.t - a.t)[0]?.f
const indexCss = newest(/^index-.*\.css$/)
const fcCss = newest(/^Forecast-.*\.css$/)
if (!indexCss || !fcCss) { console.error('缺构建产物：', indexCss, fcCss); process.exit(1) }

const fcCssText = fs.readFileSync(path.join(DIST, fcCss), 'utf8')
const m = fcCssText.match(/\.cross-tbl tbody td\[data-v-([0-9a-f]{8})\]/)
if (!m) { console.error('未找到 .cross-tbl tbody td 的 scopeId'); process.exit(1) }
const SCOPE = m[1]
const DENSITY = process.argv[2] === 'compact' ? 'compact' : 'cozy'
const V = `data-v-${SCOPE}`

const gearSvg = `<svg class="ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="3"/></svg>`
const arrow = `<svg class="ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 9l6 6 6-6"/></svg>`

const roTh = (label, cls) => `<th class="th ${cls || ''}" ${V}><div class="th-in" ${V}><span ${V}>${label}<span class="sort-ind" ${V}>${arrow}</span></span></div><span class="col-resizer" ${V}></span></th>`
const roSeqTh = `<th class="th seq-th" ${V}><button class="col-cfg gear" ${V}>${gearSvg}</button><span class="col-resizer" ${V}></span></th>`

const edTh = (label, cls) => `<th class="th ${cls || ''}" ${V}><div class="th-in" ${V}><span ${V}>${label}</span></div><span class="col-resizer" ${V}></span></th>`
const edCustTh = `<th class="th qty-th" ${V}><div class="cust-hd" ${V}><input class="cell-input cell-cust" ${V} value="程欢欢"><button class="col-del" ${V}>${arrow}</button></div><span class="col-resizer" ${V}></span></th>`

const roRow = `<tr class="data-row"><td class="fc-name frozen" ${V}><div class="pname" ${V}>蒙牛真果粒草莓 250g*12盒</div></td><td class="num" ${V}>128</td><td class="num" ${V}>64</td><td class="num" ${V}>¥1,920</td></tr>`
const footTd = `<td class="num" ${V}>1,234</td>`
const colTotal = `<tr class="col-total"><td class="td fc-name frozen" ${V}>合计</td>${footTd}${footTd}${footTd}</tr>`
const footRow = `<tr class="foot-row"><td class="seq-cell" ${V}></td><td class="td fc-name frozen" ${V}>合计</td><td class="num calc" ${V}>1,234</td><td class="num calc" ${V}>103</td><td class="num calc" ${V}>¥1,920</td></tr>`

const html = `<!doctype html><html data-density="${DENSITY}"><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${DIST}/${indexCss}">
<link rel="stylesheet" href="file://${DIST}/${fcCss}">
<style>body{margin:0;background:var(--bg);font-family:-apple-system,system-ui,sans-serif}
.wrap{width:1200px;padding:8px}</style></head><body><div class="wrap">
<div class="cross-card" ${V}>
<table class="tbl cross-tbl" ${V}><colgroup><col style="width:46px"><col style="width:200px"><col><col><col></colgroup>
<thead><tr>${roSeqTh}${roTh('商品名称', 'frozen')}${roTh('预报(小单位)', 'num')}${roTh('预报(箱)', 'num calc-th sum')}${roTh('下单金额', 'num calc-th amount')}</tr></thead>
<tbody>${roRow}${roRow}</tbody>
</table>
<div class="col-total-bar" ${V}><table class="tbl cross-tbl" ${V}><colgroup><col style="width:46px"><col style="width:200px"><col><col><col></colgroup>
<tbody>${colTotal}</tbody></table></div>
<div class="pin" ${V}>
  <span class="big" ${V}>合计(小单位) <b ${V}>1,234</b> · 合计(箱) <b ${V}>103</b></span>
  <span class="mini" ${V}>下单金额 <b ${V}>¥1,920</b></span>
</div>
</div>
<div style="height:16px"></div>
<div class="grid-area" ${V}>
<table class="tbl cross-tbl edit-tbl" ${V}><colgroup><col style="width:46px"><col style="width:200px"><col><col><col></colgroup>
<thead><tr>${roSeqTh}${edTh('商品名称', 'frozen')}${edCustTh}${edTh('预报(小单位)', 'num')}${edTh('合计(箱)', 'num calc-th sum')}</tr></thead>
<tbody>${roRow.replace(/class="pname"[^>]*>[^<]*/, 'class="pname" ' + V + '><input class="cell-input cell-name" ' + V + ' value="蒙牛真果粒草莓">')}</tbody>
</table>
<div class="col-total-bar" ${V}><table class="tbl cross-tbl edit-tbl" ${V}><colgroup><col style="width:46px"><col style="width:200px"><col><col><col></colgroup>
<tbody>${footRow}</tbody></table></div>
</div>
</div></body></html>`

const tmp = path.join('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools', '_v579_probe.html')
fs.writeFileSync(tmp, html)

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1200, height: 700, deviceScaleFactor: 2 })
await page.goto('file://' + tmp, { waitUntil: 'load' })
await new Promise((r) => setTimeout(r, 250))

const out = await page.evaluate(() => {
  const box = (el) => el && +el.getBoundingClientRect().height.toFixed(1)
  const rows = []
  const scan = (label, sel) => {
    document.querySelectorAll(sel).forEach((tr) => {
      const cells = [...tr.children]
      rows.push({
        label,
        trH: box(tr),
        cells: cells.map((c) => {
          const cs = getComputedStyle(c)
          const kids = [...c.children].map((k) => `${k.tagName.toLowerCase()}.${(k.className || '').split(' ')[0]}:${box(k)}`)
          return `${c.tagName.toLowerCase()} h=${box(c)} pad=${cs.paddingTop}/${cs.paddingBottom} lh=${cs.lineHeight} kids[${kids.join(' ')}]`
        }),
      })
    })
  }
  scan('只读表头', '.cross-card > table > thead > tr')
  scan('只读表尾合计', '.cross-card .col-total-bar tr.col-total')
  scan('编辑表头', '.grid-area > table > thead > tr')
  scan('编辑表尾合计', '.grid-area .col-total-bar tr.foot-row')
  const th0 = document.querySelector('.cross-card thead th:nth-child(2)')
  const diag = th0 ? {
    offset: th0.offsetHeight, client: th0.clientHeight, scroll: th0.scrollHeight,
    disp: getComputedStyle(th0).display, va: getComputedStyle(th0).verticalAlign,
    fs: getComputedStyle(th0).fontSize, lh: getComputedStyle(th0).lineHeight,
    nodes: [...th0.childNodes].map((n) => n.nodeType === 3 ? `#text(${JSON.stringify(n.nodeValue).slice(0,20)})` : `${n.tagName}.${n.className}`),
    rect: th0.getBoundingClientRect().height,
    minH: getComputedStyle(th0).minHeight, h: getComputedStyle(th0).height, boxSizing: getComputedStyle(th0).boxSizing,
    thInMargin: getComputedStyle(th0.querySelector('.th-in')).margin,
    thInDisp: getComputedStyle(th0.querySelector('.th-in')).display,
    resizerPos: getComputedStyle(th0.querySelector('.col-resizer')).position,
  } : null
  const pin = document.querySelector('.pin')
  return { rows, diag, pin: pin ? { h: box(pin), kids: [...pin.children].map((k) => `${k.className}:${box(k)}`) } : null }
})

console.log(`\n=== density=${DENSITY}  scopeId=${SCOPE}  css=${fcCss} / ${indexCss} ===`)
for (const r of out.rows) {
  console.log(`\n[${r.label}] tr = ${r.trH}px`)
  r.cells.forEach((c, i) => console.log(`   ${i}: ${c}`))
}
console.log('\n[th diag]', JSON.stringify(out.diag, null, 1))
console.log('\n[.pin]', out.pin && `h=${out.pin.h}  ${out.pin.kids.join(' ')}`)

await page.screenshot({ path: '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v579_probe.png', fullPage: true })
await browser.close()
fs.unlinkSync(tmp)
