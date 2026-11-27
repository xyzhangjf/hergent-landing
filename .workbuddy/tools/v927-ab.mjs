const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927 对比图：疑漏订角标 改前 / 改后（同页面 · 同视图 · 同缩放）
   改前怎么还原：旧判据 = `本期 0` 就标（不看这列报没报单）。
   等价重建 = 把 rowCtx.reportedStores 里塞进**全部客户名** ⇒ 判据退化成旧口径，
   像素级等同改前的满屏三角。注完刷新即可复原，不改任何代码、不写任何数据。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(13000)
await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(8000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.setProperty('display','none','important'));return 1})()`)
await page.eval(`(function(){const vp=document.querySelector('.edit-grid-wrap'); if(vp) vp.scrollTop=0; return 1})()`)
await sleep(700)

const CLIP = { x: 290, y: 272, width: 1010, height: 430, scale: 2 }
const count = `(function(){
  const dots=[...document.querySelectorAll('.cell-soft-dot')]
  const headRows=[...document.querySelectorAll('.edit-grid-wrap thead th')]
  const byCol={}
  dots.forEach(d=>{
    const td=d.closest('td'), tr=d.closest('tr'); if(!td||!tr) return
    const ci=[...tr.children].indexOf(td)
    const inp=headRows[ci]?headRows[ci].querySelector('input.cell-cust'):null
    const n=inp?inp.value:'?'
    byCol[n]=(byCol[n]||0)+1
  })
  return {三角:dots.length, 按客户:byCol}
})()`

console.log('改后 ' + JSON.stringify(await page.eval(count)))
await page.screenshot('/tmp/v927-ab-after.png', { clip: CLIP })

console.log('注入 ' + JSON.stringify(await page.eval(`(function(){
  const el=document.querySelector('.edit-grid-wrap')
  let inst=el && el.__vueParentComponent
  let ctx=null
  while(inst && !ctx){
    const prov=inst.provides||{}
    for(const k of Reflect.ownKeys(prov)){
      const v=prov[k]
      if(v && typeof v==='object' && 'reportedStores' in v){ ctx=v; break }
    }
    inst=inst.parent
  }
  if(!ctx) return {错误:'没找到 rowCtx'}
  const names=[...document.querySelectorAll('.edit-grid-wrap thead input.cell-cust')].map(i=>i.value).filter(Boolean)
  names.forEach(n=>ctx.reportedStores.add(n))
  return {注入了:names.length, 现在大小:ctx.reportedStores.size}
})()`)))
await sleep(900)
console.log('改前(等价重建) ' + JSON.stringify(await page.eval(count)))
await page.screenshot('/tmp/v927-ab-before.png', { clip: CLIP })
console.log('OK')
await br.close?.()
