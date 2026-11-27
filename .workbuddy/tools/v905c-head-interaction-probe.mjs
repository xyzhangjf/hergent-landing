const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v905c：核实表头客户名输入框的 **交互态**是否真的生效（focus 主色圈 / hover 浅底）。
   v905b 拍出的 5-focus-real.png 与扁平态字节数完全相同 ⇒ 怀疑 `:focus` 规则没命中，
   这里直接读 computed + matches(':focus')，并用 CDP 真实鼠标移动测 hover。纯只读。 */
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
/* 🔴 headless 窗口默认**没有系统焦点**（document.hasFocus()=false）⇒ 元素 `activeElement` 是它、
   但 `:focus` 不匹配。上一版探针就因此把 focus 判成"没生效"（matchesFocus:false / boxShadow:none）。
   打开焦点模拟后 `:focus` 才会真匹配。 */
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true })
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
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

/* ① 聚焦第 2 个客户名 → 读 computed */
const focusRes = await page.eval(`(function(){
  const ins = document.querySelectorAll('.edit-tbl thead .cell-cust')
  if (ins.length < 2) return { err: 'too-few', n: ins.length }
  const el = ins[1]
  el.focus()
  const s = getComputedStyle(el)
  return {
    值: el.value,
    active: document.activeElement === el,
    matchesFocus: el.matches(':focus'),
    boxShadow: s.boxShadow,
    background: s.backgroundColor,
    color: s.color,
    outline: s.outlineStyle + ' ' + s.outlineWidth,
    祖先scoped: (function(){ let p = el; while (p && !(p.dataset && Object.keys(p.dataset).some(k=>/^v/.test(k)||/^[0-9a-f]{8}$/.test(k)))) p = p.parentElement; return p ? p.tagName + ':' + JSON.stringify(p.dataset) : 'none' })()
  }
})()`)
console.log('① 聚焦:', JSON.stringify(focusRes, null, 1))

/* ①b 聚焦态截图（同一裁剪区，供视觉确认"正在改名"那圈主色） */
const clip = await page.eval(`(function(){
  const ths = [...document.querySelectorAll('.edit-tbl thead th')].slice(0, 7)
  if (!ths.length) return null
  const rs = ths.map(e => e.getBoundingClientRect())
  const left = Math.min(...rs.map(r => r.left)), right = Math.max(...rs.map(r => r.right))
  const top = Math.min(...rs.map(r => r.top)), h = Math.max(...rs.map(r => r.height))
  return { x: Math.max(0, Math.round(left + window.scrollX) - 4), y: Math.max(0, Math.round(top + window.scrollY) - 4),
           width: Math.round(right - left) + 8, height: Math.round(h) + 44 }
})()`)
if (clip) {
  await page.eval(`(function(){ const el = document.querySelectorAll('.edit-tbl thead .cell-cust')[1]; if (el) el.focus(); return 1 })()`)
  await sleep(400)
  await page.screenshot(OUT + '/6-focus-emulated.png', { clip: { ...clip, scale: 3 } })
}

/* ② 真实鼠标移到第 3 个客户名上 → 读 computed（hover 只认真实指针） */
const hoverBox = await page.eval(`(function(){
  const el = document.querySelectorAll('.edit-tbl thead .cell-cust')[2]
  if (!el) return null
  el.blur()
  const r = el.getBoundingClientRect()
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
})()`)
if (hoverBox) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverBox.x, y: hoverBox.y, button: 'none' })
  await sleep(400)
  const hoverRes = await page.eval(`(function(){
    const el = document.querySelectorAll('.edit-tbl thead .cell-cust')[2]
    const s = getComputedStyle(el)
    return { 值: el.value, matchesHover: el.matches(':hover'), background: s.backgroundColor, boxShadow: s.boxShadow }
  })()`)
  console.log('② 悬停:', JSON.stringify(hoverRes, null, 1))
}

/* ③ 聚焦一个数据格 → 该列表头是否给出"当前列"指示（v905 顺带修的那条） */
const curCol = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const cell = document.querySelector('.edit-tbl tbody input.cell-qty')
  if (!cell) return { err: 'no-cell' }
  cell.focus(); await sleep(300)
  const td = cell.closest('td')
  const th = document.querySelector('.edit-tbl thead th.cur-col-hd')
  const hdInput = th && th.querySelector('input')
  const hs = hdInput && getComputedStyle(hdInput)
  return {
    聚焦格列: td ? td.cellIndex : -1,
    当前列th: th ? th.className : '(无 cur-col-hd)',
    表头input文字色: hs ? hs.color : '-',
    表头input底: hs ? hs.backgroundColor : '-',
    表头th底图: th ? getComputedStyle(th).backgroundImage.slice(0, 60) : '-'
  }
})()`)
console.log('③ 当前列:', JSON.stringify(curCol, null, 1))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
