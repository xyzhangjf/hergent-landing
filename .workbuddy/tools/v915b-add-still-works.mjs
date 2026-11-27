const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v915 正向对照：加单仍然可以分摊（改单态填正数 → 该行出现「分摊」按钮）。
   ⚠️ 只改本地草稿（localStorage），**绝不点保存** —— headless 每次全新 profile，不留痕。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return 1})()`)
await sleep(5000)

// 找一个「有多个门店报了量」的行（分摊按钮要求 ≥2 人，否则恒等映射不出按钮）
const pick = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl'); if(!tbl) return {err:'no-table'}
  const trs=[...tbl.querySelectorAll('tbody tr')]
  let best=null, bn=0
  trs.forEach((tr,i)=>{
    const n=[...tr.querySelectorAll('td .cell-input.cell-qty')].filter(inp=>!inp.closest('td.calc')).filter(inp=>String(inp.value||'').trim()!=='').length
    if(n>bn){bn=n;best=i}
  })
  if(best==null) return {err:'no-row'}
  const tr=trs[best]
  const inp=tr.querySelector('td.calc.extra input.cell-input')
  return {idx:best, 报单门店数:bn, 加减单原值:(inp?inp.value:'?(no input)'), 行有按钮:!!tr.querySelector('.pt-alloc-btn')}
})()`)
console.log('挑中的行:', JSON.stringify(pick))

// 在该行加减单格里填 +24（本地草稿），触发 commit
const typed = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl')
  const trs=[...tbl.querySelectorAll('tbody tr')]
  const tr=trs[${'${pick.idx}'}]
  const inp=tr.querySelector('td.calc.extra input.cell-input')
  if(!inp) return 'no-input'
  const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
  set.call(inp,'+24')
  inp.dispatchEvent(new Event('input',{bubbles:true}))
  inp.dispatchEvent(new Event('change',{bubbles:true}))
  return 'typed'
})()`.replace("${pick.idx}", String(pick.idx)))
console.log('填 +24:', typed)
await sleep(3000)

const after = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl')
  const trs=[...tbl.querySelectorAll('tbody tr')]
  const tr=trs[${'${pick.idx}'}]
  const inp=tr.querySelector('td.calc.extra input.cell-input')
  const b=tr.querySelector('.pt-alloc-btn')
  const btnAll=[...document.querySelectorAll('.pt-alloc-btn')]
  return {加减单现值:(inp?inp.value:'?'), 本行按钮:(b?(b.textContent||'').trim():'(无)'), 全表按钮数:btnAll.length,
          红字:!!(inp&&inp.className.indexOf('cell-minus')>=0)}
})()`.replace("${pick.idx}", String(pick.idx)))
console.log('填完之后:', JSON.stringify(after, null, 1))

await br.close?.()
process.exit(0)
