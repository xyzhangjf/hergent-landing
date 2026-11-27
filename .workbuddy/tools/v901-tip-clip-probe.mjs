const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v901 真机取证：加减单格的悬停说明是否还被表头 / 滚动容器裁掉。
   只读：只 dispatch mouseenter，不点任何写按钮。
   判据（缺一不可）：
     ① 浮层在 **body** 上（closest('.cross-viewport') === null）⇒ 已脱离两道 overflow；
     ② 矩形完整落在视口内（top ≥ 0 且 bottom ≤ innerHeight，左右同理）；
     ③ 第一行（最靠近表头）与中间行**都能**完整显示；
     ④ 滚动后跟着锚点走（或锚点出视口时收掉），不会留在原地指错行。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'http://127.0.0.1:5173'
const OUT = process.env.OUT || '/tmp/v901'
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

/* 把表格滚到最顶 —— 用户报的正是"靠近表头的那几行" */
await page.eval(`(function(){
  const vp = document.querySelector('.cross-viewport'); if (vp) vp.scrollTop = 0
  return vp ? vp.scrollTop : 'no-vp'
})()`)
await sleep(600)

const probe = (idx) => `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const vp = document.querySelector('.cross-viewport')
  const tbl = vp && vp.querySelector('table.cross-tbl')
  if (!tbl) return { err: 'no-table' }
  const cells = [...tbl.querySelectorAll('tbody .pt-xm')]
  const cell = cells[${idx}]
  if (!cell) return { err: 'no-cell', n: cells.length }
  cell.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
  return { n: cells.length }
})()`

const readPortal = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const p = document.querySelector('.tip-portal')
  const vp = document.querySelector('.cross-viewport')
  const th = document.querySelector('.cross-tbl thead th')
  if (!p) return { open: false }
  const r = p.getBoundingClientRect()
  const vr = vp ? vp.getBoundingClientRect() : null
  const hr = th ? th.getBoundingClientRect() : null
  const cs = getComputedStyle(p)
  return {
    open: true,
    行数: (tx(p).match(/·/g) || []).length + 1,
    高: Math.round(r.height), 宽: Math.round(r.width),
    top: Math.round(r.top), bottom: Math.round(r.bottom),
    左: Math.round(r.left), 右: Math.round(r.right),
    视口高: innerHeight, 视口宽: innerWidth,
    完整在视口内: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    父节点: p.parentElement ? p.parentElement.tagName : 'none',
    还在滚动容器里: !!p.closest('.cross-viewport'),
    还在卡片里: !!p.closest('.cross-card'),
    位置: cs.position, zIndex: cs.zIndex, pointerEvents: cs.pointerEvents,
    表头: hr ? { top: Math.round(hr.top), bottom: Math.round(hr.bottom) } : null,
    滚动容器: vr ? { top: Math.round(vr.top), bottom: Math.round(vr.bottom) } : null,
    与表头重叠: !!(hr && r.top < hr.bottom && r.bottom > hr.top)
  }
})()`

for (const idx of [0, 6]) {
  await page.eval(probe(idx))
  await sleep(500)
  const d = await page.eval(readPortal)
  console.log(`\n【查看态 · 第 ${idx} 个加减单格】`)
  console.log(JSON.stringify(d, null, 1))
}

/* 截图：滚到顶时第一行 + 表头同框 */
const geo = await page.eval(`(function(){
  const vp = document.querySelector('.cross-viewport')
  const r = vp.getBoundingClientRect()
  return { x: Math.max(0, r.left), y: Math.max(0, r.top - 6), width: Math.min(1200, r.width), height: Math.min(520, innerHeight - r.top + 6) }
})()`)
await page.eval(probe(0))
await sleep(500)
await page.screenshot(OUT + '/view-top.png', { clip: { ...geo, scale: 2 } })

/* 滚动 300px 后仍在悬停 ⇒ 必须跟着锚点走，不许留在原地 */
const before = await page.eval(readPortal)
const after = await page.eval(`(function(){
  const vp = document.querySelector('.cross-viewport')
  vp.scrollTop = 300
  return vp.scrollTop
})()`)
await sleep(500)
const moved = await page.eval(readPortal)
console.log('\n【滚动 300px 后】')
console.log('滚动前 top =', before.top, ' 滚动后 top =', moved.open ? moved.top : '(已收掉)',
            ' 仍完整可见 =', moved.open ? moved.完整在视口内 : 'n/a')

/* 改单态同样验一遍 */
await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) b.click(); return true
})()`)
await sleep(9000)
await page.eval(`(function(){
  const w = document.querySelector('.edit-grid-wrap'); if (w) w.scrollTop = 0
  const tds = [...document.querySelectorAll('td.pt-xmtd')]
  const td = tds[0]; if (!td) return 'no-td'
  td.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
  return tds.length
})()`)
await sleep(600)
console.log('\n【改单态 · 第一行加减单格】')
console.log(JSON.stringify(await page.eval(readPortal), null, 1))
const geo2 = await page.eval(`(function(){
  const w = document.querySelector('.edit-grid-wrap')
  const r = w.getBoundingClientRect()
  return { x: Math.max(0, r.left), y: Math.max(0, r.top - 6), width: Math.min(1200, r.width), height: Math.min(460, innerHeight - r.top + 6) }
})()`)
await page.screenshot(OUT + '/edit-top.png', { clip: { ...geo2, scale: 2 } })

console.log('\npage errors:', JSON.stringify((page.errors || []).slice(0, 4)).slice(0, 400))
await br.close()
