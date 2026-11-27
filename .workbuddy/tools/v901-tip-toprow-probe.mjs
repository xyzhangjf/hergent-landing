const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v901 追证：**最靠近表头的那一行**（滚到顶）悬停时，浮层是否完整、是否压过表头。
   只读：仅 dispatch mouseenter。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = '/tmp/v901'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 6000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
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
  return o.textContent.trim()
})()`)
await sleep(9000)
await page.eval(`(function(){ const vp=document.querySelector('.cross-viewport');
  if(vp){ vp.scrollTop=0; vp.scrollLeft=vp.scrollWidth } return 1 })()`)
await sleep(500)

/* 从第一行开始往下找**第一个真有说明内容**的加减单格（有的行没缺口/没分摊 ⇒ 没有内容） */
const found = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const cells = [...document.querySelectorAll('.cross-viewport tbody .pt-xm')]
  for (let i = 0; i < Math.min(cells.length, 40); i++) {
    cells[i].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await sleep(120)
    const p = document.querySelector('.tip-portal')
    if (p) {
      const r = p.getBoundingClientRect(), a = cells[i].getBoundingClientRect()
      return { i, cell: { top: Math.round(a.top), bottom: Math.round(a.bottom), left: Math.round(a.left), w: Math.round(a.width) },
               tip: { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right) },
               text: (p.innerText || '').slice(0, 80) }
    }
  }
  return { err: 'no-cell-with-tip', n: cells.length }
})()`)
console.log('最靠近表头且有内容的格:', JSON.stringify(found, null, 1))

const check = await page.eval(`(function(){
  const p = document.querySelector('.tip-portal')
  const vp = document.querySelector('.cross-viewport')
  const th = document.querySelector('.cross-tbl thead th')
  if (!p) return { open: false }
  const r = p.getBoundingClientRect(), vr = vp.getBoundingClientRect(), hr = th.getBoundingClientRect()
  return {
    完整在视口内: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    top: Math.round(r.top), bottom: Math.round(r.bottom),
    视口顶: 0, 容器顶: Math.round(vr.top), 表头底: Math.round(hr.bottom),
    越过容器上沿多少: Math.round(vr.top - r.top),
    与表头重叠: r.top < hr.bottom,
    父节点: p.parentElement.tagName, z: getComputedStyle(p).zIndex
  }
})()`)
console.log('几何:', JSON.stringify(check, null, 1))

/* 截图：表头 + 第一行 + 浮层同框（若浮层压过表头，图里应看到浮层完整、不被切） */
const geo = await page.eval(`(function(){
  const p = document.querySelector('.tip-portal').getBoundingClientRect()
  const vp = document.querySelector('.cross-viewport').getBoundingClientRect()
  const x = Math.max(0, Math.min(p.left, vp.right - 620) - 24)
  const y = Math.max(0, Math.min(p.top, vp.top) - 14)
  return { x, y, width: Math.min(innerWidth - x, 700), height: Math.min(innerHeight - y, (p.bottom - y) + 110) }
})()`)
await page.screenshot(OUT + '/top-row-tip.png', { clip: { ...geo, scale: 2 } })
console.log('shot:', JSON.stringify(geo))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
