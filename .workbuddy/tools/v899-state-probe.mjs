const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v899 线上复检：编辑态「分摊 / 已分」按钮两态 + 查看态绿勾。只读，不点任何写按钮。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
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

/* ① 查看态：角标文本分布（应有 ✓，不再有重复数字） */
const viewScan = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  if (!tbl) return { err: 'no-table' }
  const bs = [...tbl.querySelectorAll('tbody .pt-xm-b')].map(b => ({
    t: tx(b), cls: b.className.replace('pt-xm-b','').trim(),
    color: getComputedStyle(b).color }))
  const hist = {}; bs.forEach(x => { hist[x.t] = (hist[x.t]||0)+1 })
  return { n: bs.length, hist, sample: bs.slice(0, 5) }
})()`
console.log('① 查看态角标:', JSON.stringify(await page.eval(viewScan)))

/* ② 编辑态：按钮两态分布 + 实际颜色 */
await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) b.click(); return true
})()`)
await sleep(9000)

const editScan = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  const btns = [...tbl.querySelectorAll('.pt-alloc-btn')].map(b => {
    const c = getComputedStyle(b)
    const r = b.getBoundingClientRect()
    return { t: tx(b), cls: b.className, color: c.color, bg: c.backgroundColor,
             bd: c.borderColor, w: +r.width.toFixed(1), h: +r.height.toFixed(1),
             title: (b.getAttribute('title')||'').slice(0, 46) }
  })
  const hist = {}; btns.forEach(x => { hist[x.t] = (hist[x.t]||0)+1 })
  const badges = [...tbl.querySelectorAll('tbody .pt-xm-b')].map(b => tx(b)).filter(Boolean)
  /* 数字有没有被染色（只许 cell-minus 那条负量规则生效，不许出现绿字） */
  const inp = [...tbl.querySelectorAll('td.pt-xmtd input')].map(i => getComputedStyle(i).color)
  const green = inp.filter(c => /rgb\\(15, 110, 86\\)|rgb\\(127, 214, 173\\)/.test(c))
  return { btnN: btns.length, hist, sample: btns.slice(0, 3), badgesInEdit: badges, 绿字数字: green.length }
})()`
console.log('② 编辑态按钮:', JSON.stringify(await page.eval(editScan)))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
