const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911 只读：抓工具栏现状（主工具栏 / 表格工具行 / 编辑态两行 / 工具箱弹层），
   并量化每个按钮的「图标盒宽 / 文字宽 / 总宽 / 图标占比」，为「图标是否必要」提供实测依据。
   ⚠️ 只读：不点任何会写库的按钮（不进编辑态的保存），不修改页面数据。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v911'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(12000)
await page.eval(`(function(){
  const sel = document.querySelector('.sel-period')
  if (!sel) return 'no-sel'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月16日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(11000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

/* 通用量测：把一个容器内所有可见的 .btn / .grp-btn / .chip 量出来 */
const MEASURE = `(function(sel){
  const host = document.querySelector(sel)
  if (!host) return {err:'no-host ' + sel}
  const out = []
  const btns = [...host.querySelectorAll('button,.btn,.grp-btn,.chip')]
  for (const b of btns) {
    const r = b.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const cs = getComputedStyle(b)
    if (cs.visibility === 'hidden' || cs.display === 'none') continue
    const svg = b.querySelector('svg.ico, svg')
    const sr = svg ? svg.getBoundingClientRect() : null
    // 纯文字：剥掉所有标签与 svg
    const clone = b.cloneNode(true)
    clone.querySelectorAll('svg').forEach(e => e.remove())
    const txt = (clone.textContent || '').replace(/\\s+/g, ' ').trim()
    out.push({
      文字: txt,
      宽: Math.round(r.width),
      高: Math.round(r.height),
      图标宽: sr ? Math.round(sr.width) : 0,
      图标名: svg ? ((svg.querySelector('path')||{}).getAttribute ? (svg.querySelector('path').getAttribute('d')||'').slice(0,18) : '') : '',
      有图标: !!svg,
      padding: cs.paddingLeft + '/' + cs.paddingRight,
      gap: cs.gap,
      字号: cs.fontSize + ' ' + cs.fontWeight,
      class: (b.className || '').toString().slice(0, 40)
    })
  }
  return {n: out.length, items: out}
})`

const shots = []

/* ① 主工具栏 */
let m = await page.eval(MEASURE + `('.card.toolbar')`)
console.log('\n===== ① 主工具栏 .card.toolbar =====')
console.log(JSON.stringify(m, null, 1))
const tb = await page.eval(`(function(){
  const e=document.querySelector('.card.toolbar'); if(!e) return null
  const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}
})()`)
if (tb) {
  await page.screenshot(OUT + '/1-main-toolbar.png', { clip: { x: Math.max(0, tb.x), y: Math.max(0, tb.y), width: Math.min(tb.w, 1600), height: Math.min(tb.h + 4, 400), scale: 2 } })
  shots.push('1-main-toolbar.png')
}

/* ② 表格工具行 */
m = await page.eval(MEASURE + `('.grid-ctl-row')`)
console.log('\n===== ② 表格工具行 .grid-ctl-row =====')
console.log(JSON.stringify(m, null, 1))
const gr = await page.eval(`(function(){
  const e=document.querySelector('.grid-ctl-row'); if(!e) return null
  const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}
})()`)
if (gr) {
  await page.screenshot(OUT + '/2-grid-ctl-row.png', { clip: { x: Math.max(0, gr.x), y: Math.max(0, gr.y), width: Math.min(gr.w, 1600), height: Math.min(gr.h + 4, 400), scale: 2 } })
  shots.push('2-grid-ctl-row.png')
}

/* ③ 整页上半（看上下文密度） */
{
  await page.screenshot(OUT + '/3-page-top.png', { clip: { x: 0, y: 0, width: 1600, height: 620, scale: 1 } })
  shots.push('3-page-top.png')
}

console.log('\n截图:', shots.join(', '))
await br.close?.()
process.exit(0)
