const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911b 只读：编辑态工具栏 + 工具箱弹层量测（不点保存、不写库） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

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
  const sel = document.querySelector('.sel-period'); if(!sel) return 'no-sel'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月16日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(11000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

const MEASURE = `(function(sel){
  const host = document.querySelector(sel)
  if (!host) return {err:'no-host ' + sel}
  const out = []
  for (const b of [...host.querySelectorAll('button,.btn,.grp-btn,.chip')]) {
    const r = b.getBoundingClientRect()
    if (!r.width || !r.height) continue
    if (getComputedStyle(b).visibility === 'hidden') continue
    const svg = b.querySelector('svg')
    const sr = svg ? svg.getBoundingClientRect() : null
    const clone = b.cloneNode(true); clone.querySelectorAll('svg').forEach(e => e.remove())
    const txt = (clone.textContent || '').replace(/\\s+/g, ' ').trim()
    out.push({文字:txt, 宽:Math.round(r.width), 图标:!!svg, 图标宽:sr?Math.round(sr.width):0})
  }
  return {n:out.length, items:out}
})`

/* 进入编辑态（只进入，不保存） */
const entered = await page.eval(`(function(){
  const btns=[...document.querySelectorAll('.tb-act button, .card.toolbar button')]
  const b=btns.find(x=>(x.textContent||'').trim().indexOf('改单')===0)
  if(!b) return 'no-btn'
  b.click(); return 'clicked'
})()`)
console.log('进入编辑态:', entered)
await sleep(9000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

console.log('\n===== 编辑态主工具栏 =====')
console.log(JSON.stringify(await page.eval(MEASURE + `('.card.toolbar')`), null, 0))
console.log('\n===== 编辑态第二行 .tb-edit-group =====')
console.log(JSON.stringify(await page.eval(MEASURE + `('.tb-edit-group')`), null, 0))
console.log('\n===== 编辑态表体工具行 =====')
console.log(JSON.stringify(await page.eval(MEASURE + `('.grid-ctl-row')`), null, 0))

const tb = await page.eval(`(function(){
  const e=document.querySelector('.card.toolbar'); if(!e) return null
  const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}
})()`)
if (tb) await page.screenshot(OUT + '/4-edit-toolbar.png', { clip: { x: 0, y: Math.max(0, tb.y - 6), width: Math.min(tb.w, 1600), height: Math.min(tb.h + 12, 300), scale: 2 } })

const gr = await page.eval(`(function(){
  const e=document.querySelector('.grid-ctl-row'); if(!e) return null
  const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}
})()`)
if (gr) await page.screenshot(OUT + '/5-edit-ctl-row.png', { clip: { x: 0, y: Math.max(0, gr.y - 4), width: 1600, height: Math.min(gr.h + 8, 300), scale: 2 } })

/* 工具箱弹层（编辑态） */
const adv = await page.eval(`(function(){
  const b=[...document.querySelectorAll('.tb-act button')].find(x=>(x.textContent||'').trim().indexOf('工具箱')>=0)
  if(!b) return 'no-btn'; b.click(); return 'clicked'
})()`)
console.log('\n工具箱:', adv)
await sleep(1200)
console.log('\n===== 工具箱弹层 =====')
console.log(JSON.stringify(await page.eval(MEASURE + `('.tb-pop-panel')`), null, 0))
const pp = await page.eval(`(function(){
  const e=document.querySelector('.tb-pop-panel'); if(!e) return null
  const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}
})()`)
if (pp) await page.screenshot(OUT + '/6-adv-panel.png', { clip: { x: Math.max(0, pp.x - 6), y: Math.max(0, pp.y - 6), width: Math.min(pp.w + 12, 700), height: Math.min(pp.h + 12, 600), scale: 2 } })

/* 退出编辑态：点「取消」（不保存） */
const out = await page.eval(`(function(){
  const b=[...document.querySelectorAll('.tb-edit-group button')].find(x=>(x.textContent||'').trim()==='取消')
  if(!b) return 'no-btn'; b.click(); return 'clicked-cancel'
})()`)
console.log('\n退出编辑态(取消):', out)
await br.close?.()
process.exit(0)
