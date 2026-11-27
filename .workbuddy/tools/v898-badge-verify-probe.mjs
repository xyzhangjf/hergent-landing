const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v898 验证：改单态「加减单」格里的状态角标
   ① 真数据里那些「减4.02 组 / ⚠差0.02 组」是否已消失（整数化 + 与格子相等则不出）；
   ② 仍会出现的那几种（缺N / ⚠差N / 悬空）的**几何位置**：贴左 + 与数字同基线 + 不溢出。
   ②真数据此时已经不出了，所以往一个空格里**注入一个同 class 的角标**量位置 —— 只改 DOM、不写库。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = 'http://127.0.0.1:5173'
const OUT = '/tmp/v898'
const sleep = ms => new Promise(r => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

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
await sleep(10000)
const pickPeriod = (name) => page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'no-select'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf(${JSON.stringify(name)}) >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
console.log('期次:', await pickPeriod('11月14日'))
await sleep(9000)
console.log('改单:', await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) { b.click(); return 'clicked' } return b ? 'disabled' : 'no-btn'
})()`))
await sleep(9000)

/* ① 还有没有角标（含文本），以及加减单列有没有小数 */
const scan = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  if (!tbl) return { err: 'no-table' }
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const iE = ths.findIndex(h => h.indexOf('加减单') === 0)
  const iF = ths.findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  const badges = [], vals = []
  for (const tr of rows) {
    const td = tr.querySelectorAll('td')[iE]; if (!td) continue
    const b = td.querySelector('.pt-xm-b')
    const ip = td.querySelector('input')
    if (ip && ip.value) vals.push(ip.value)
    if (b && tx(b)) badges.push(tx(b))
  }
  const dec = vals.filter(v => /\\d\\.\\d/.test(v))
  return { rows: rows.length, badges, badgeN: badges.length,
           decN: dec.length, decSample: dec.slice(0, 6) }
})()`
console.log('① 真数据角标:', JSON.stringify(await page.eval(scan)))

/* ② 注入一个角标量位置（只改 DOM） */
const geo = await page.eval(`(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const iE = ths.findIndex(h => h.indexOf('加减单') === 0)
  const iF = ths.findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  const tr = rows.find(x => x.querySelectorAll('td')[iE] && x.querySelectorAll('td')[iE].querySelector('.pt-alloc-btn'))
  if (!tr) return { err: 'no-btn-row' }
  const td = tr.querySelectorAll('td')[iE]
  const old = td.querySelector('.pt-xm-b'); if (old) old.remove()
  const b = document.createElement('b')
  b.className = 'pt-xm-b pt-xm-abs has-short'
  b.textContent = '⚠差3'
  td.appendChild(b)
  const sx = window.scrollX, sy = window.scrollY
  const R = e => { const r = e.getBoundingClientRect(); return { x: +(r.x + sx).toFixed(1), y: +(r.y + sy).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) } }
  const inp = td.querySelector('input')
  const t = R(td), i = R(inp), bb = R(b)
  /* 数字的**实际墨迹**左边界：用同字体量一下输入值的宽度 */
  const cs = getComputedStyle(inp)
  const cv = document.createElement('canvas').getContext('2d')
  cv.font = cs.fontSize + ' ' + cs.fontFamily
  const tw = cv.measureText(inp.value || '-4').width
  const numLeft = +(t.x + t.w - parseFloat(cs.paddingRight) - tw).toFixed(1)
  return {
    tdW: t.w, tdMidY: +(t.y + t.h / 2).toFixed(1),
    badge: { x: bb.x, y: bb.y, w: bb.w, h: bb.h, midY: +(bb.y + bb.h / 2).toFixed(1),
             leftGap: +(bb.x - t.x).toFixed(1), rightRoom: +(t.x + t.w - (bb.x + bb.w)).toFixed(1) },
    numLeft, val: inp.value, 撞字: bb.x + bb.w > numLeft,
    基线差: +Math.abs((bb.y + bb.h / 2) - (t.y + t.h / 2)).toFixed(1),
    clip: { x: Math.max(0, t.x - 100), y: Math.max(0, t.y - 24), width: t.w + 230, height: t.h + 32 }
  }
})()`)
console.log('② 注入角标几何:', JSON.stringify(geo))
if (geo && geo.clip) await page.screenshot(OUT + '/badge-after.png', { clip: { ...geo.clip, scale: 4 } })
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
