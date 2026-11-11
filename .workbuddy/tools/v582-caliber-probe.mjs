// v582：合计行「? 口径说明」探针
//   ① 问号是否撑高合计行（必须仍 21px）
//   ② 省掉一行后 grid-area 总高度少多少（对比旧 toggle 行）
//   ③ 浮层是否落在 grid-area 内、会不会被 .cross-card 的 overflow:hidden 裁掉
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
// scopeId 必须从**目标选择器**里取（页面 chunk 混有子组件 scope）
const scopeId = (cssText.match(/\.cross-tbl\[data-v-([0-9a-f]{8})\]/) || [])[1]
if (!scopeId) throw new Error('scopeId 提取失败')
const V = `data-v-${scopeId}`

const ROWS = Number(process.argv[4] || 6)
const rowHtml = Array.from({ length: ROWS }, () => `
  <tr class="data-row"><td class="seq-cell" ${V}><span class="seq-num" ${V}>1</span></td>
  <td class="fc-name" ${V}><span class="exp-chev" ${V}>▸</span><span class="pname" ${V}>蒙牛特仑苏纯牛奶</span></td>
  <td class="num" ${V}>24</td><td class="num" ${V}>36</td></tr>`).join('')

const BTN = `<button type="button" class="caliber-q" ${V}><svg class="ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg></button>`

// A = 新版（? 按钮 + 浮层），B = 旧版（口径说明 toggle 占一行）
const build = (variant) => {
  const seqCell = variant === 'new' ? BTN : ''
  const tail = variant === 'new'
    ? `<div class="caliber-pop" ${V} id="pop"><div class="caliber-pop-hd" ${V}>口径说明（合计/单价换算口径）<span class="caliber-pop-x" ${V}>再点 ? 收起</span></div>报单金额 = 最终下单数量（箱）× 单价（进价/箱）。<b>单价(进价/箱)</b> 取商品档案进价，档案缺则按规格串解析。<br>合计(箱) = 逐行（小单位 ÷ 每箱数）之和。</div>`
    : `<div class="amt-note-toggle" style="display:inline-block;margin:8px 2px 0;font-size:12px;color:var(--p-dark)">口径说明（合计/单价换算口径） ▾</div>`
  return `<!doctype html><html><head><meta charset="utf-8">
<style>${cssText}
html,body{margin:0;height:100%;font-family:system-ui}
.host{height:100%}
.cross-card{padding:0 14px 14px;overflow:hidden;height:100%}
</style></head>
<body data-density="${mode}">
<div class="cross-card" ${V}>
<div class="grid-area ${fsMode ? 'is-fs' : ''}" ${V} id="ga">
  <div class="grid-ctl-row" ${V}><span style="font-size:12px">工具行</span></div>
  <div class="table-wrap cross-viewport" ${V} id="vp">
    <table class="tbl cross-tbl" ${V} role="grid">
      <colgroup><col style="width:44px"><col style="width:320px"><col style="width:90px"><col style="width:90px"></colgroup>
      <thead><tr><th class="th" ${V}>#</th><th class="th" ${V}>商品名称</th><th class="th" ${V}>合计(箱)</th><th class="th" ${V}>最终下单(箱)</th></tr></thead>
      <tbody>${rowHtml}</tbody>
    </table>
  </div>
  <div class="col-total-bar" ${V} id="bar">
    <div class="col-total-vp" ${V}>
    <table class="tbl cross-tbl" ${V}><colgroup><col style="width:44px"><col style="width:320px"><col style="width:90px"><col style="width:90px"></colgroup>
    <tbody><tr class="col-total" id="totalRow"><td class="seq-cell" ${V} id="seqTd">${seqCell}</td><td ${V}>合计</td><td class="num calc" ${V}>144</td><td class="num calc" ${V}>216</td></tr></tbody></table>
    </div>
    ${tail}
  </div>
</div>
</div>
</body></html>`
}

const browser = await chromium.launch({ channel: 'chrome' })
const measure = async (variant, shot) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.setContent(build(variant), { waitUntil: 'load' })
  await page.waitForTimeout(150)
  const out = await page.evaluate(() => {
    const q = (s) => document.querySelector(s)
    const h = (el) => el ? +el.getBoundingClientRect().height.toFixed(1) : null
    const ga = q('#ga'), bar = q('#bar'), pop = q('#pop'), btn = q('.caliber-q')
    const gar = ga.getBoundingClientRect(), brr = bar.getBoundingClientRect()
    const pr = pop ? pop.getBoundingClientRect() : null
    const card = q('.cross-card').getBoundingClientRect()
    return {
      gridAreaH: h(ga),
      totalRowH: h(q('#totalRow')),
      barH: h(bar),
      btnH: h(btn),
      viewportH: h(q('#vp')),
      popH: pr ? +pr.height.toFixed(1) : null,
      popTop: pr ? +pr.top.toFixed(1) : null,
      popBottom: pr ? +pr.bottom.toFixed(1) : null,
      gapToBar: pr ? +(brr.top - pr.bottom).toFixed(1) : null,
      popInsideGridArea: pr ? (pr.top >= gar.top - 0.5 && pr.bottom <= gar.bottom + 0.5) : null,
      popInsideCard: pr ? (pr.top >= card.top - 0.5 && pr.bottom <= card.bottom + 0.5) : null,
      popClippedTop: pr ? +Math.max(0, gar.top - pr.top).toFixed(1) : null,
      popScrollH: pop ? pop.scrollHeight : null,
      popClientH: pop ? pop.clientHeight : null,
      barBottom: +brr.bottom.toFixed(1),
      lastFlowBottom: +(q('.amt-note-toggle') ? q('.amt-note-toggle').getBoundingClientRect().bottom : brr.bottom).toFixed(1),
      popAnchoredToBar: pr ? +(brr.top - pr.bottom).toFixed(1) : null,
      popW: pr ? +pr.width.toFixed(1) : null,
    }
  })
  if (shot) await page.screenshot({ path: shot })
  await page.close()
  return out
}

const a = await measure('new', `_v582_${mode}_${fsMode ? 'fs' : 'normal'}_${ROWS}.png`)
const b = await measure('old', null)
console.log(`[${mode} / ${fsMode ? '全屏' : '非全屏'}]  indexCss=${indexCss} fcCss=${fcCss}  scope=${V}`)
console.log('新版（? 入口）:', JSON.stringify(a, null, 1))
console.log('旧版（口径说明占一行）:', JSON.stringify(b, null, 1))
console.log(`\n省下的流式高度: ${(b.lastFlowBottom - a.lastFlowBottom).toFixed(1)}px`)
console.log(`浮层底 ↔ 合计栏顶（应为 6）: ${a.popAnchoredToBar}px`)
await browser.close()
