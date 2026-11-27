const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v899 摸底：改单态里「分摊按钮」到底有多少行会出现、已分摊/未分摊各几行、
   加减单数字的正负分布 —— 用户提「未分摊=红、已分=绿」，先看红色会铺多大面积。只读。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'http://127.0.0.1:5173'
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
await sleep(10000)
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent
})()`)
await sleep(9000)
await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) b.click(); return true
})()`)
await sleep(9000)

const stat = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const iE = ths.findIndex(h => h.indexOf('加减单') === 0)
  const iF = ths.findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  let withVal = 0, neg = 0, pos = 0, btn = 0, badge = 0, allocColored = 0
  for (const tr of rows) {
    const td = tr.querySelectorAll('td')[iE]; if (!td) continue
    const ip = td.querySelector('input')
    const v = Number(ip && ip.value)
    if (ip && ip.value !== '' && v !== 0) { withVal++; if (v < 0) neg++; else pos++ }
    if (td.querySelector('.pt-alloc-btn')) btn++
    if (tx(td.querySelector('.pt-xm-b'))) badge++
    if (tr.querySelector('[class*="alloc-"]')) allocColored++
  }
  /* 按钮尺寸 */
  const b0 = document.querySelector('.pt-alloc-btn')
  const R = e => { const r = e.getBoundingClientRect(); return { w: +r.width.toFixed(1), h: +r.height.toFixed(1) } }
  return { rows: rows.length, withVal, neg, pos, btn, badge, allocColored,
           btnSize: b0 ? R(b0) : null }
})()`
console.log('摸底:', JSON.stringify(await page.eval(stat)))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 2)).slice(0, 200))
await br.close()
