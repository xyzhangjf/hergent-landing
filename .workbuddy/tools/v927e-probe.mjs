const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927e：点一个疑漏订三角，读弹出的说明文字（确认口径文案已跟着判据改） */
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

console.log('点击 ' + JSON.stringify(await page.eval(`(function(){
  const d=document.querySelector('.cell-soft-dot.soft-miss')
  if(!d) return {错误:'没有三角'}
  const td=d.closest('td'), tr=d.closest('tr')
  const ci=[...tr.children].indexOf(td)
  const th=[...document.querySelectorAll('.edit-grid-wrap thead th')][ci]
  const inp=th?th.querySelector('input.cell-cust'):null
  const title=d.title||''
  d.dispatchEvent(new MouseEvent('click',{bubbles:true}))
  return {客户列: inp?inp.value:'?', 行: td.dataset.r, title}
})()`)))
await sleep(900)
console.log('浮层 ' + JSON.stringify(await page.eval(`(function(){
  const cands=[...document.querySelectorAll('div')].filter(e=>{
    const t=(e.textContent||'')
    return t.indexOf('疑漏订：')>=0 && e.children.length<=4
  })
  cands.sort((a,b)=>(a.textContent||'').length-(b.textContent||'').length)
  return cands.length?{文字:(cands[0].textContent||'').trim().slice(0,160)}:{提示:'没抓到浮层'}
})()`)))

await page.screenshot('/tmp/v927-live.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v927-live.png')
await br.close?.()
