const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v903：核实「网格里的悬停提示样式不一致」——
   ① 网格内所有 [title] 元素按类分组（= 走**浏览器原生** tooltip 的那些）
   ② 悬停加减单格，读 .tip-portal 的**实际计算样式**（= 走**自绘浮层**的那些）
   ③ 两边放在一起对比，回答「到底几套样式」
   纯只读：不点保存、不改任何输入框。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = process.env.OUT || '/tmp/v903'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 6000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)

/* 选一个有数据的历史期次 */
const picked = await page.eval(`(function(){
  const sel = document.querySelector('select')
  if (!sel) return 'no-select'
  const o = [...sel.options].find(x => (x.textContent || '').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', { bubbles: true }))
  return (o.textContent || '').trim().slice(0, 24)
})()`)
await sleep(9000)

/* ① 网格内走**原生 title** 的元素 */
const nativeTips = await page.eval(`(function(){
  const tx = e => ((e.getAttribute('title')) || '')
  const scope = document.querySelector('.cross-viewport tbody') || document.querySelector('tbody')
  if (!scope) return { err: 'no-tbody' }
  const groups = new Map()
  scope.querySelectorAll('[title]').forEach(el => {
    const t = tx(el)
    if (!t) return
    const cls = [...(el.classList || [])].slice(0, 2).join('.') || el.tagName.toLowerCase()
    const g = groups.get(cls) || { cls, n: 0, maxLen: 0, sample: '' }
    g.n++
    if (t.length > g.maxLen) { g.maxLen = t.length; g.sample = t }
    groups.set(cls, g)
  })
  return { total: [...groups.values()].reduce((a, b) => a + b.n, 0), groups: [...groups.values()].sort((a, b) => b.n - a.n) }
})()`)

/* ② 悬停加减单格，读自绘浮层的真实样式 */
const portal = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const vp = document.querySelector('.cross-viewport')
  if (vp) vp.scrollLeft = vp.scrollWidth
  await sleep(400)
  const cells = [...document.querySelectorAll('.cross-viewport tbody .pt-xm')]
  if (!cells.length) return { err: 'no-pt-xm' }
  for (const c of cells.slice(0, 25)) {
    c.dispatchEvent(new MouseEvent('mouseenter'))
    await sleep(160)
    const p = document.querySelector('.tip-portal')
    if (!p) continue
    const cs = getComputedStyle(p)
    const r = p.getBoundingClientRect()
    return {
      触发格: c.className.slice(0, 40),
      行数: p.querySelectorAll('i').length,
      加粗段: p.querySelectorAll('b').length,
      样式: { background: cs.backgroundColor, color: cs.color, border: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor,
              radius: cs.borderRadius, shadow: (cs.boxShadow || '').slice(0, 60), fontSize: cs.fontSize,
              lineHeight: cs.lineHeight, padding: cs.padding, maxWidth: cs.maxWidth, minWidth: cs.minWidth,
              position: cs.position, zIndex: cs.zIndex, whiteSpace: cs.whiteSpace },
      尺寸: { w: Math.round(r.width), h: Math.round(r.height) },
      文本: p.innerText.replace(/\s+/g, ' ').slice(0, 120),
      父节点: p.parentElement ? p.parentElement.tagName : '?'
    }
  }
  return { err: 'no-open' }
})()`)

/* ③ 截图（自绘浮层那一格） */
let shot = ''
try {
  const geo = await page.eval(`(function(){
    const p = document.querySelector('.tip-portal')
    if (!p) return null
    const r = p.getBoundingClientRect()
    const x = Math.max(0, Math.min(r.left, innerWidth - 620) - 40)
    const y = Math.max(0, r.top - 40)
    return { x, y, width: Math.min(innerWidth - x, 640), height: Math.min(innerHeight - y, r.height + 90) }
  })()`)
  if (geo) {
    shot = OUT + '/portal.png'
    await page.screenshot(shot, { clip: { ...geo, scale: 3 } })
  }
} catch (e) { shot = 'shot-fail: ' + e.message.slice(0, 60) }

console.log('期次:', picked)
console.log('\n=== ① 网格内走**浏览器原生 title** 的元素 ===')
console.log('总数:', nativeTips.total)
if (nativeTips.groups) {
  for (const g of nativeTips.groups) {
    console.log(`  ${String(g.n).padStart(4)} 个  ${g.cls.padEnd(26)} 最长 ${String(g.maxLen).padStart(3)} 字  「${g.sample.slice(0, 46)}」`)
  }
}
console.log('\n=== ② 加减单格：**自绘浮层** .tip-portal 的真实样式 ===')
console.log(JSON.stringify(portal, null, 1))
console.log('\n截图:', shot)
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))

await br.close()
