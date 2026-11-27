const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v902b：悬停文案里的 `**强调**` 是否真被渲染（不许露字面星号）+ 加粗样式是否生效 + 层级复核。
   只读：仅 dispatch mouseenter，不点不填。 */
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
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return 1
})()`)
await sleep(9000)

const res = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const cells = [...document.querySelectorAll('.cross-viewport tbody .pt-xm')]
  for (let i = 0; i < Math.min(cells.length, 60); i++) {
    cells[i].dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await sleep(110)
    const p = document.querySelector('.tip-portal')
    if (!p) continue
    const txt = p.innerText || ''
    const bolds = [...p.querySelectorAll('b')]
    return {
      行: i,
      星号残留: txt.indexOf('**') >= 0,
      加粗段数: bolds.length,
      加粗内容: bolds.map(b => (b.innerText||'').slice(0, 16)),
      加粗颜色: bolds[0] ? getComputedStyle(bolds[0]).color : null,
      加粗字重: bolds[0] ? getComputedStyle(bolds[0]).fontWeight : null,
      z: getComputedStyle(p).zIndex,
      开头文本: txt.slice(0, 160)
    }
  }
  return { err: 'no-tip' }
})()`)
console.log('渲染检查:', JSON.stringify(res, null, 1))

/* 截图：浮层 + 它上方的工具条（品牌 / 到货周期）同框 */
const geo = await page.eval(`(function(){
  const p = document.querySelector('.tip-portal')
  if (!p) return null
  const r = p.getBoundingClientRect()
  const x = Math.max(0, r.left - 30)
  const y = Math.max(0, r.top - 130)
  return { x, y, width: Math.min(innerWidth - x, Math.max(640, r.width + 60)),
           height: Math.min(innerHeight - y, (r.bottom - y) + 30) }
})()`)
if (geo) await page.screenshot(OUT + '/tip-render.png', { clip: { ...geo, scale: 2 } })
console.log('shot:', JSON.stringify(geo))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
