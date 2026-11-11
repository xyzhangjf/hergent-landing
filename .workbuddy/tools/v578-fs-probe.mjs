// v578-fs-probe.mjs —— 实测「本期预报」全屏态：视口高度 / 表格高度 / 最后一行与合计的间距
//
// 为什么需要它：不能登录真实页面（web 端账号需 X-Client:web，测试号是小程序号），
// 所以按模板 1:1 复制结构（.grid-area.is-fs > .grid-ctl-row + .cross-viewport > table + .pin），
// 加载真实构建产物 CSS，量几何。is-fs 是 position:fixed;inset:0 ⇒ 与页面其他内容无关，探针可信。
//
// 用法：node v578-fs-probe.mjs [行数] [视口高]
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
const fcCssText = fs.readFileSync(path.join(DIST, fcCss), 'utf8')
const m = fcCssText.match(/\.cross-tbl tbody td\[data-v-([0-9a-f]{8})\]/)
const SCOPE = m[1]
const V = `data-v-${SCOPE}`

const ROWS = Number(process.argv[2] || 30)
const VH = Number(process.argv[3] || 900)

const rows = Array.from({ length: ROWS }, (_, i) => `<tr class="data-row ${i % 2 ? 'zebra' : ''}">
  <td class="seq-cell" ${V}>${i + 1}</td>
  <td class="fc-name frozen" ${V}><span class="exp-chev" ${V}>›</span><div class="pname" ${V}>蒙牛真果粒草莓 250g*12盒 #${i + 1}</div></td>
  <td class="num" ${V}>128</td><td class="num" ${V}>64</td><td class="num" ${V}>¥1,920</td></tr>`).join('')

const html = `<!doctype html><html data-density="cozy"><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${DIST}/${indexCss}">
<link rel="stylesheet" href="file://${DIST}/${fcCss}">
<style>body{margin:0;background:#eee}</style></head><body>
<div class="grid-area is-fs" ${V}>
  <div class="grid-ctl-row" ${V}><span style="font-size:12px">控件行（缩放 / 筛选 / 徽标）</span></div>
  <div class="table-wrap cross-viewport" ${V}>
    <table class="tbl cross-tbl" ${V}>
      <colgroup><col style="width:46px"><col style="width:220px"><col><col><col></colgroup>
      <thead><tr><th class="seq-th" ${V}>#</th><th class="th frozen" ${V}>商品名称</th><th class="th num" ${V}>数量</th><th class="th num" ${V}>箱</th><th class="th num" ${V}>金额</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <div class="pin" ${V}><span class="big">合计(小单位) <b>3,840</b> · 合计(箱) <b>320</b></span><span class="mini">下单金额 <b>¥57,600</b></span></div>
</div></body></html>`

const tmp = path.join('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools', '_v578_probe.html')
fs.writeFileSync(tmp, html)

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: VH, deviceScaleFactor: 1 })
await page.goto('file://' + tmp, { waitUntil: 'load' })
await new Promise((r) => setTimeout(r, 300))

const out = await page.evaluate(() => {
  const q = (s) => document.querySelector(s)
  const r = (s) => { const e = q(s); return e ? e.getBoundingClientRect() : null }
  const vp = r('.cross-viewport')
  const tbl = r('.cross-viewport table')
  const pin = r('.pin')
  const row = r('tbody tr')
  const tb = r('tbody')
  const ga = q('.grid-area')
  const cs = vp ? getComputedStyle(q('.cross-viewport')) : null
  const gcs = ga ? getComputedStyle(ga) : null
  return {
    gridAreaH: ga && +ga.getBoundingClientRect().height.toFixed(1),
    gridAreaDisplay: gcs && gcs.display,
    gridAreaFlexDir: gcs && gcs.flexDirection,
    gridAreaPad: gcs && gcs.paddingTop + '/' + gcs.paddingBottom,
    ctlH: q('.grid-ctl-row') && +q('.grid-ctl-row').getBoundingClientRect().height.toFixed(1),
    vpFlex: cs && cs.flex,
    vpMaxH: cs && cs.maxHeight,
    viewportH: vp && +vp.height.toFixed(1),
    viewportTop: vp && +vp.top.toFixed(1),
    tableH: tbl && +tbl.height.toFixed(1),
    tbodyH: tb && +tb.height.toFixed(1),
    rowH: row && +row.height.toFixed(1),
    pinTop: pin && +pin.top.toFixed(1),
    pinH: pin && +pin.height.toFixed(1),
    gapTableToPin: (tbl && pin) ? +(pin.top - tbl.bottom).toFixed(1) : null,
    innerBlank: (vp && tbl) ? +(vp.bottom - tbl.bottom).toFixed(1) : null,
    vh: window.innerHeight,
  }
})

console.log(`\n=== 行数=${ROWS} 视口=${VH}  css=${fcCss} ===`)
console.log(JSON.stringify(out, null, 2))
await page.screenshot({ path: '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v578_probe.png', fullPage: false })
await browser.close()
fs.unlinkSync(tmp)
