const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v898 补拍：把「加减单」列滚进视口后再注入角标截图（clip 只认视口内的坐标，
   上一版用 page 坐标 ⇒ 元素在横向滚动容器外面，截出来一片白）。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = 'http://127.0.0.1:5173'
const OUT = '/tmp/v898'
const sleep = ms => new Promise(r => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

const br = await launch({ headless: true, extraArgs: ['--window-size=2400,1100'] })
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
await sleep(10000)
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(9000)
await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) b.click(); return true
})()`)
await sleep(9000)

await page.eval(`(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  if (!tbl) return 'no-table'
  const iE = [...tbl.querySelectorAll('thead th')].map(tx).findIndex(h => h.indexOf('加减单') === 0)
  const iF = [...tbl.querySelectorAll('thead th')].map(tx).findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  const tr = rows.find(x => { const td = x.querySelectorAll('td')[iE]; return td && td.querySelector('.pt-alloc-btn') })
  if (!tr) return 'no-row'
  const td = tr.querySelectorAll('td')[iE]
  td.scrollIntoView({ block: 'center', inline: 'center' })
  return 'scrolled'
})()`)
await sleep(1200)

const geo = await page.eval(`(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  const iE = [...tbl.querySelectorAll('thead th')].map(tx).findIndex(h => h.indexOf('加减单') === 0)
  const cells = [...document.querySelectorAll('tbody td.pt-xmtd')]
  const td = cells[0]; if (!td) return { err: 'no-cell' }
  const old = td.querySelector('.pt-xm-b'); if (old) old.remove()
  const b = document.createElement('b')
  b.className = 'pt-xm-b pt-xm-abs has-short'
  b.textContent = '⚠差3'
  td.appendChild(b)
  const R = e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }
  const t = R(td), bb = R(b)
  return { td: t, badge: bb, clip: { x: Math.max(0, t.x - 130), y: Math.max(0, t.y - 26), width: t.w + 330, height: t.h + 34 } }
})()`)
console.log('geo:', JSON.stringify(geo))
if (geo && geo.clip) {
  await page.screenshot(OUT + '/badge-after.png', { clip: { ...geo.clip, scale: 4 } })
  console.log('shot ok')
}
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
