const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v898 取证：改单态「加减单」格里 `pt-xm-b` 角标（如「减4组」）与 input 数字的**几何关系**。
   目标：确认用户说的「减4组 -4组」是不是「角标压在格的左上角、数字右对齐居中」造成的错位，
   并把该格放大截图（3x）留存。全程只读，不点任何写按钮。 */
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

const enterEdit = `(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) { b.click(); return 'clicked' }
  return b ? 'disabled' : 'no-btn'
})()`
console.log('改单:', await page.eval(enterEdit))
await sleep(9000)

/* 列出所有带角标的加减单格：文本 / kind / 角标与 input 的 rect / 是否被按钮挤到左侧 */
const dump = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  if (!tbl) return { err: 'no-table' }
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const iE = ths.findIndex(h => h.indexOf('加减单') === 0)
  const iF = ths.findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  const sx = window.scrollX, sy = window.scrollY
  const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: +(r.x + sx).toFixed(1), y: +(r.y + sy).toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), vx: +r.x.toFixed(1), vy: +r.y.toFixed(1) } }
  const out = []
  for (let i = 0; i < rows.length && out.length < 8; i++) {
    const td = rows[i].querySelectorAll('td')[iE]
    if (!td) continue
    const b = td.querySelector('.pt-xm-b')
    if (!b) continue
    const inp = td.querySelector('input')
    const cs = inp ? getComputedStyle(inp) : null
    out.push({
      ri: i, name: tx(rows[i].querySelectorAll('td')[1]).slice(0, 20),
      badge: tx(b), badgeCls: b.className, badgeHasBtn: !!td.querySelector('.pt-alloc-btn'),
      val: inp ? inp.value : null,
      td: R(td), inp: R(inp), bd: R(b),
      align: cs && cs.textAlign, pr: cs && cs.paddingRight, pl: cs && cs.paddingLeft,
      bh: cs && cs.height, bs: cs && cs.fontSize, blh: cs && cs.lineHeight,
      bTopCss: getComputedStyle(b).top, bLeftCss: getComputedStyle(b).left
    })
  }
  return { ok: true, iE, iF, n: rows.length, badges: out }
})()`
const d = await page.eval(dump)
if (d && d.badges) { for (const x of d.badges) console.log(`${x.ri}\t${x.name}\tval=${x.val}\tbadge="${x.badge}"\tcls=${x.badgeCls}\tbtn=${x.badgeHasBtn}\ttd[w=${x.td.w}]\tbd[x=${(x.bd.x-x.td.x).toFixed(1)} w=${x.bd.w}]\t右溢=${((x.bd.x+x.bd.w)-(x.td.x+x.td.w)).toFixed(1)}`) }
console.log('几何:', JSON.stringify(d).slice(0, 1200))

if (d && d.ok && d.badges.length) {
  const pick = d.badges.find(x => x.badge.indexOf('减') === 0) || d.badges[0]
  console.log('取格:', pick.ri, pick.badge, pick.val)
  // 截该格 + 上面表头一点，3 倍放大看清楚
  const clip = { x: Math.max(0, pick.td.x - 120), y: Math.max(0, pick.td.y - 26), width: pick.td.w + 260, height: pick.td.h + 34, scale: 4 }
  await page.screenshot(OUT + '/badge-cell.png', { clip })
  // 整行也来一张（看上下文对齐）
  await page.screenshot(OUT + '/row.png', { clip: { x: Math.max(0, pick.td.x - 900), y: Math.max(0, pick.td.y - 26), width: 1100, height: pick.td.h + 32, scale: 2 } })
}
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 400))
await br.close()
