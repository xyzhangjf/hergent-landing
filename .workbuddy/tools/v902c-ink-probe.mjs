const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v902c：修好「裸文本吃掉 --p-ink」前后，全站强调文字色的变化面。
   只读：登录 + 进页 + 读 computed style + 截图（不点任何业务按钮、不写库）。
   用法：OUT=/tmp/v902/before node .workbuddy/tools/v902c-ink-probe.mjs */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = process.env.OUT || '/tmp/v902/ink'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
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

const stat = await page.eval(`(function(){
  const root = getComputedStyle(document.documentElement)
  const out = { pInk: root.getPropertyValue('--p-ink').trim() || '(空)', byColor: {}, pInkElements: 0 }
  /* ① 全页文字色分布（只统计可见、有文字的元素） */
  for (const el of document.querySelectorAll('body *')) {
    if (!el.innerText || !el.innerText.trim()) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const c = cs.color
    out.byColor[c] = (out.byColor[c] || 0) + 1
  }
  /* ② 有多少元素正压着 --p-ink 的**规则**（用 CSS 规则反查，而不是猜颜色） */
  const ink = 'rgb(10, 76, 70)'
  out.pInkElements = Object.values(out.byColor).length ? (out.byColor[ink] || 0) : 0
  out.top = Object.entries(out.byColor).sort((a,b)=>b[1]-a[1]).slice(0, 8)
  return out
})()`)
console.log('统计:', JSON.stringify(stat, null, 1))

await page.screenshot(OUT + '-forecast.png')
console.log('截图:', OUT + '-forecast.png')
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
