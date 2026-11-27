const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v902：悬停说明浮层（.tip-portal）被工具条触发按钮（品牌 / 到货周期 / 复制报单 / 导出…）盖住
   —— 复现 + **全量遮挡审计**（回答「其它还有没有同类问题」）。
   只读：仅 dispatch mouseenter，以及把浮层临时 pointer-events:auto 好让 elementsFromPoint 能看见它。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = '/tmp/v902'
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
const period = await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(9000)
console.log('期次:', period)

/* ① 拿到一个真实浮层（悬停第一个真有说明的加减单格） */
const got = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const cells = [...document.querySelectorAll('.cross-viewport tbody .pt-xm')]
  for (let i = 0; i < Math.min(cells.length, 60); i++) {
    cells[i].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await sleep(110)
    const p = document.querySelector('.tip-portal')
    if (p) return { i, n: cells.length, z: getComputedStyle(p).zIndex,
                    text: (p.innerText||'').slice(0, 60) }
  }
  return { err: 'no-tip', n: cells.length }
})()`)
console.log('浮层:', JSON.stringify(got))

/* ② 层级快照：所有「工具条触发按钮」+ 页面级浮层的真实 z-index */
const zs = await page.eval(`(function(){
  const z = el => getComputedStyle(el).zIndex
  const pops = [...document.querySelectorAll('.tb-pop')].map((d, i) => {
    const r = d.getBoundingClientRect()
    return { i, text: (d.innerText||'').replace(/\\s+/g,' ').trim().slice(0, 12),
             z: z(d), pos: getComputedStyle(d).position,
             rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } }
  })
  const tip = document.querySelector('.tip-portal')
  return { tipZ: tip ? z(tip) : null, pops }
})()`)
console.log('层级快照:', JSON.stringify(zs, null, 1))

/* ③ 遮挡审计：把浮层逐个挪到每个候选元素的矩形中心，用 elementsFromPoint 看真实栈序
   （浮层临时 pointer-events:auto 才会被 elementsFromPoint 看见；这是纯 DOM 操作）
   ⚠️ 判据必须用 classList.contains —— 早先按 name() 字符串前缀判断恒为假，把 bug 判成通过。 */
const audit = await page.eval(`(function(){
  const tip = document.querySelector('.tip-portal')
  if (!tip) return { err: 'no-tip' }
  tip.style.pointerEvents = 'auto'
  const zTip = Number(getComputedStyle(tip).zIndex) || 0
  const tag = el => el.tagName.toLowerCase() + (el.classList && el.classList.length ? '.' + [...el.classList].slice(0,2).join('.') : '')
  const isTip = el => !!(el.classList && el.classList.contains('tip-portal'))
  const out = []
  const put = (x, y) => {
    tip.style.left = Math.round(x - tip.offsetWidth / 2) + 'px'
    tip.style.top = Math.round(y - tip.offsetHeight / 2) + 'px'
  }
  const probes = []
  document.querySelectorAll('.tb-pop').forEach(d => {
    const r = d.getBoundingClientRect()
    probes.push({ kind: 'tb-pop', label: (d.innerText||'').replace(/\\s+/g,' ').trim().slice(0, 10),
                  z: Number(getComputedStyle(d).zIndex) || 0, x: r.x + r.width / 2, y: r.y + r.height / 2 })
  })
  /* 候选 2：**所有** fixed/sticky 且 z-index >= 1000 的可见元素 —— 回答「其它还有没有同类问题」 */
  const seen = new Set()
  document.querySelectorAll('body *').forEach(el => {
    const cs = getComputedStyle(el)
    if (cs.position !== 'fixed' && cs.position !== 'sticky') return
    if (cs.display === 'none' || cs.visibility === 'hidden') return
    const z = Number(cs.zIndex)
    if (!Number.isFinite(z) || z < 1000) return
    if (el.classList && el.classList.contains('tip-portal')) return
    const r = el.getBoundingClientRect()
    if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) return
    const cls = [...(el.classList||[])].slice(0,2).join('.')
    const key = el.tagName + '.' + cls + '#' + z
    if (seen.has(key)) return
    seen.add(key)
    probes.push({ kind: 'fixed', label: (cls || el.tagName.toLowerCase()).slice(0, 22),
                  z, x: r.x + Math.min(r.width/2, 40), y: r.y + Math.min(r.height/2, 16) })
  })
  for (const p of probes) {
    put(p.x, p.y)
    const stack = document.elementsFromPoint(p.x, p.y)
    const iTip = stack.findIndex(isTip)
    out.push({ kind: p.kind, label: p.label, z: p.z, tipIndex: iTip,
               被盖: iTip > 0, 栈顶: stack.slice(0, 3).map(tag).join(' | ') })
  }
  tip.style.pointerEvents = 'none'
  return { tipZ: zTip, bad: out.filter(x => x.被盖), all: out }
})()`)
console.log('遮挡审计（被盖 = 浮层不在栈顶）:')
console.log(JSON.stringify(audit, null, 1))

/* ④ 真实场景截图：把浮层贴到「品牌」按钮上，看谁在上 */
const shotGeo = await page.eval(`(function(){
  const tip = document.querySelector('.tip-portal')
  const btn = [...document.querySelectorAll('.tb-pop')].find(d => (d.innerText||'').indexOf('品牌') >= 0)
      || document.querySelector('.tb-pop')
  if (!tip || !btn) return null
  tip.style.pointerEvents = 'auto'
  const b = btn.getBoundingClientRect()
  tip.style.left = Math.round(b.x - 40) + 'px'
  tip.style.top = Math.round(b.y + b.height + 2) + 'px'
  const t = tip.getBoundingClientRect()
  return { x: Math.max(0, b.x - 60), y: Math.max(0, b.y - 20),
           width: Math.min(innerWidth - Math.max(0, b.x - 60), 640),
           height: Math.min(innerHeight - Math.max(0, b.y - 20), (t.bottom - b.y) + 40) }
})()`)
if (shotGeo) await page.screenshot(OUT + '/brand-vs-tip.png', { clip: { ...shotGeo, scale: 2 } })
console.log('shot:', JSON.stringify(shotGeo))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
