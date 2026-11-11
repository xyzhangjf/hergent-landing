// v580：量「表体 ↔ 合计栏」之间的空隙构成（全屏 / 非全屏、cozy / compact）
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/')
const { chromium } = require('playwright')

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2'
const DIST = path.join(ROOT, 'dist/assets')
const mode = process.argv[2] || 'cozy'
const fsMode = process.argv[3] !== 'no'

const byMtime = (re) => fs.readdirSync(DIST).filter((f) => re.test(f))
  .map((f) => ({ f, t: fs.statSync(path.join(DIST, f)).mtimeMs }))
  .sort((a, b) => b.t - a.t)[0].f
const indexCss = byMtime(/^index-.*\.css$/)
const fcCss = byMtime(/^Forecast-.*\.css$/)

const cssText = [indexCss, fcCss].map((f) => fs.readFileSync(path.join(DIST, f), 'utf8')).join('\n')
const scopeId = (cssText.match(/\.cross-tbl\[data-v-([0-9a-f]{8})\]/) || [])[1]
if (!scopeId) throw new Error('scopeId 提取失败')
const V = `data-v-${scopeId}`

const ROWS = 6
const rowHtml = Array.from({ length: ROWS }, () => `
  <tr class="data-row"><td class="seq-cell" ${V}><span class="seq-num" ${V}>1</span></td>
  <td class="fc-name" ${V}><span class="exp-chev" ${V}>▸</span><span class="pname" ${V}>蒙牛特仑苏纯牛奶</span></td>
  <td class="num" ${V}>24</td><td class="num" ${V}>36</td></tr>`).join('')

const html = `<!doctype html><html><head><meta charset="utf-8">
<style>${cssText}
html,body{margin:0;height:100%;font-family:system-ui}
.dbg{position:fixed;top:0;left:0;z-index:9999;background:#000;color:#0f0;font:11px/1.4 monospace;padding:6px 8px;white-space:pre}</style></head>
<body data-density="${mode}">
<div class="grid-area ${fsMode ? 'is-fs' : ''}" ${V}>
  <div class="grid-ctl-row" ${V}><span style="font-size:12px">工具行</span></div>
  <div class="table-wrap cross-viewport" ${V}>
    <table class="tbl cross-tbl" ${V} role="grid">
      <colgroup><col style="width:44px"><col style="width:320px"><col style="width:90px"><col style="width:90px"></colgroup>
      <thead><tr><th class="th" ${V}>#</th><th class="th" ${V}>商品名称</th><th class="th" ${V}>合计(箱)</th><th class="th" ${V}>最终下单(箱)</th></tr></thead>
      <tbody>${rowHtml}</tbody>
    </table>
  </div>
  <div class="col-total-bar" ${V}>
    <table class="tbl cross-tbl" ${V}><colgroup><col style="width:44px"><col style="width:320px"><col style="width:90px"><col style="width:90px"></colgroup>
    <tbody><tr class="col-total"><td class="seq-cell" ${V}></td><td ${V}>合计</td><td class="num calc" ${V}>144</td><td class="num calc" ${V}>216</td></tr></tbody></table>
  </div>
  <div class="amt-note-toggle" ${V}>口径说明 ▾</div>
  <div class="dbg" id="dbg"></div>
</div>
<script>
const q = (s) => document.querySelector(s)
const ga = q('.grid-area'), vp = q('.cross-viewport'), bar = q('.col-total-bar')
const r = (el) => el ? el.getBoundingClientRect() : null
const vr = r(vp), br = r(bar)
const barCs = getComputedStyle(bar), gaCs = getComputedStyle(ga)
const tdTotal = q('.col-total td:nth-child(2)')
const tdCs = tdTotal ? getComputedStyle(tdTotal) : null
const out = {
  gap: gaCs.gap || gaCs.rowGap,
  viewportBottom: +vr.bottom.toFixed(1),
  barTop: +br.top.toFixed(1),
  visualGap: +(br.top - vr.bottom).toFixed(1),
  barBorderTop: barCs.borderTopWidth + ' ' + barCs.borderTopColor,
  barShadow: barCs.boxShadow,
  totalTdBorderTop: tdCs ? tdCs.borderTopWidth : null,
  vpScrollbar: +(vp.offsetHeight - vp.clientHeight).toFixed(1),
  vpRectH: +vr.height.toFixed(1),
  barH: +br.height.toFixed(1),
}
q('#dbg').textContent = JSON.stringify(out, null, 1)
window.__out = out
</script></body></html>`

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.setContent(html, { waitUntil: 'load' })
await page.waitForTimeout(180)
const out = await page.evaluate(() => window.__out)
console.log(`[${mode} / ${fsMode ? '全屏' : '非全屏'}]  indexCss=${indexCss} fcCss=${fcCss}`)
console.log(JSON.stringify(out, null, 1))
await page.screenshot({ path: `_v580_gap_${mode}_${fsMode ? 'fs' : 'normal'}.png` })
await browser.close()
