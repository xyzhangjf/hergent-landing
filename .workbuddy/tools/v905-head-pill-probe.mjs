/* v905：核实「编辑态报单人外面那层胶囊」到底是什么元素、从哪条样式来。
   采：① 改单态表头 qty-th 的内部结构（精简 outerHTML）
       ② 报单人名字元素的 computed（border / radius / background / padding / 尺寸）
       ③ 同屏对照「网格里的数据填报输入框」的 computed（用户要的参照物）
       ④ 表头区域截图
   纯只读。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = '/tmp/v905'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'Mpsup@1'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return 1
})()`)
await sleep(9000)
await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent||'').trim() === '改单')
  if (!btn || btn.disabled) return 'no-btn'
  btn.click(); await sleep(9000)
  return 'ok'
})()`)
/* 快捷键浮层会盖住网格（v904 踩过），先藏 */
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

const info = await page.eval(`(function(){
  const th = document.querySelector('th.qty-th')
  if (!th) return { err: 'no-qty-th' }
  const inp = th.querySelector('input')
  const cs = e => { const s = getComputedStyle(e); return {
    box: Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height),
    border: s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
    radius: s.borderRadius, bg: s.backgroundColor, pad: s.padding, font: s.fontSize + '/' + s.fontWeight
  } }
  /* 网格里的数据填报输入框（参照物）：改单态门店格的 input */
  const cell = document.querySelector('tbody input.cell-qty') || document.querySelector('tbody input.cell-input')
  return {
    表头结构: th.outerHTML.replace(/\\s+/g, ' ').slice(0, 420),
    表头th: cs(th),
    名字输入框: inp ? { 类: [...inp.classList].join('.'), ...cs(inp) } : null,
    表头内其它元素: [...th.querySelectorAll('*')].map(e => e.tagName.toLowerCase() + '.' + [...e.classList].join('.')),
    参照_数据格输入框: cell ? { 类: [...cell.classList].join('.'), ...cs(cell) } : null,
    表头背景: getComputedStyle(th).backgroundImage.slice(0, 80)
  }
})()`)
console.log(JSON.stringify(info, null, 1))

/* 表头带（含左侧主列 → 前 4 个客户列） */
const clip = await page.eval(`(function(){
  const th = document.querySelector('th.qty-th')
  th.scrollIntoView({ block: 'start', inline: 'start' })
  return new Promise(res => setTimeout(() => {
    const tb = document.querySelector('thead tr') || th.parentElement
    const r = tb.getBoundingClientRect()
    res({ x: Math.max(0, Math.round(r.left + window.scrollX)), y: Math.max(0, Math.round(r.top + window.scrollY) - 8),
          width: Math.min(1200, Math.round(r.width)), height: Math.round(r.height) + 16 })
  }, 700))
})()`)
console.log('clip:', JSON.stringify(clip))
await page.screenshot(OUT + '/head.png', { clip: { ...clip, scale: 2 } })
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
