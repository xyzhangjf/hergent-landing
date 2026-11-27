const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v903 验收：网格里的悬停提示是不是只剩一套。
   判据不是"浮层能弹出来"，而是**同一格上不再有原生 title** ——
   原生 title 与浮层并存时，用户会先看到系统灰框（不吃 \n、几百字一坨），
   那正是「样式好像不一样」的现场。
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
await page.eval(`(function(){const sel=document.querySelector('select');const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月14日')>=0);const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(9000)

/* ① 查看态：原生 title 还剩多少（重点是 qty-num / extra-num 必须归零） */
const view = await page.eval(`(function(){
  const scope = document.querySelector('.cross-viewport tbody')
  const cnt = sel => [...scope.querySelectorAll(sel)].filter(e => (e.getAttribute('title') || '').trim()).length
  const all = [...scope.querySelectorAll('[title]')].filter(e => (e.getAttribute('title') || '').trim())
  const groups = new Map()
  all.forEach(el => {
    const k = [...(el.classList || [])].slice(0, 2).join('.') || el.tagName.toLowerCase()
    groups.set(k, (groups.get(k) || 0) + 1)
  })
  return {
    原生title总数: all.length,
    门店报单格带title: cnt('.qty-num'),
    预填格带title: cnt('.extra-num'),
    最终下单格带title: cnt('.final-neg'),
    分组: [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => k + '×' + n)
  }
})()`)

/* ② 查看态：悬停门店报单格（红/绿染色那些）—— 应出浮层、3 行、无原生 title */
const qtyTip = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const cells = [...document.querySelectorAll('.cross-viewport tbody .tip-wrap.qty-num')]
  if (!cells.length) return { err: 'no-tipwrap-qty' }
  for (const c of cells.slice(0, 8)) {
    c.dispatchEvent(new MouseEvent('mouseenter'))
    await sleep(180)
    const p = document.querySelector('.tip-portal')
    if (!p) { c.dispatchEvent(new MouseEvent('mouseleave')); continue }
    const r = p.getBoundingClientRect()
    const res = {
      格内title: c.getAttribute('title') || '(无)',
      浮层行数: p.querySelectorAll('i').length,
      浮层宽高: Math.round(r.width) + '×' + Math.round(r.height),
      浮层文本: p.innerText.replace(/\\s+/g, ' ').trim().slice(0, 90),
      父节点: p.parentElement.tagName
    }
    c.dispatchEvent(new MouseEvent('mouseleave'))
    return res
  }
  return { err: 'no-open' }
})()`)

/* ③ 改单态：进「改单」，验证加减单 input / 门店 input / 分摊按钮都不再有原生 title */
const edit = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '改单')
  if (!btn || btn.disabled) return { err: 'no-edit-btn' }
  btn.click()
  await sleep(9000)
  const ex = [...document.querySelectorAll('.pt-xmtd input.cell-input')]
  const qty = [...document.querySelectorAll('input.cell-qty')]
  const alloc = [...document.querySelectorAll('.pt-alloc-btn')]
  const t = e => (e.getAttribute('title') || '').trim()
  const res = {
    加减单输入框: ex.length, 还挂原生title: ex.filter(e => t(e)).length,
    门店格: qty.length, 还挂原生title: qty.filter(e => t(e)).length,
    分摊按钮: alloc.length, 还挂原生title: alloc.filter(e => t(e)).length
  }
  /* 悬停第一个加减单输入框：应出浮层，且行数 ≥2 */
  if (ex.length) {
    ex[0].dispatchEvent(new MouseEvent('mouseenter'))
    await sleep(220)
    const p = document.querySelector('.tip-portal')
    res.加减单浮层 = p ? { 行数: p.querySelectorAll('i').length,
                          前两行: p.innerText.replace(/\\s+/g, ' ').trim().slice(0, 110) } : '(没出)'
    ex[0].dispatchEvent(new MouseEvent('mouseleave'))
  }
  /* 悬停第一个门店格：有分摊语义的应出 3 行 */
  const q = qty.find(e => !t(e)) || qty[0]
  if (q) {
    q.dispatchEvent(new MouseEvent('mouseenter'))
    await sleep(220)
    const p = document.querySelector('.tip-portal')
    res.门店格浮层 = p ? { 行数: p.querySelectorAll('i').length,
                          文本: p.innerText.replace(/\\s+/g, ' ').trim().slice(0, 90) } : '(没出)'
    q.dispatchEvent(new MouseEvent('mouseleave'))
  }
  /* 悬停分摊按钮 */
  if (alloc.length) {
    alloc[0].dispatchEvent(new MouseEvent('mouseenter'))
    await sleep(220)
    const p = document.querySelector('.tip-portal')
    res.分摊按钮浮层 = p ? { 行数: p.querySelectorAll('i').length,
                            文本: p.innerText.replace(/\\s+/g, ' ').trim().slice(0, 90) } : '(没出)'
  }
  return res
})()`)

await sleep(300)
try { await page.screenshot(OUT + '/after.png', { clip: { x: 0, y: 0, width: 1500, height: 700, scale: 2 } }) } catch (e) {}

console.log('=== ① 查看态：原生 title 清点 ===')
console.log(JSON.stringify(view, null, 1))
console.log('\n=== ② 查看态悬停门店报单格 ===')
console.log(JSON.stringify(qtyTip, null, 1))
console.log('\n=== ③ 改单态 ===')
console.log(JSON.stringify(edit, null, 1))
console.log('\npage errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))

await br.close()
