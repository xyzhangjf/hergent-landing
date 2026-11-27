const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927d：把编辑态表头结构与某个三角的祖先链原样打出来（不再靠猜 cellIndex） */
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

console.log('thead ' + JSON.stringify(await page.eval(`(function(){
  const thead=document.querySelector('.edit-grid-wrap thead')
  if(!thead) return 'no thead'
  const trs=[...thead.querySelectorAll('tr')]
  return trs.map((tr,i)=>({
    行:i, 单元格数:tr.children.length,
    样例:[...tr.children].slice(0,6).map(c=>({tag:c.tagName, cls:(c.className||'').toString().slice(0,40), c:c.dataset?c.dataset.c:undefined, txt:(c.textContent||'').trim().slice(0,10)}))
  }))
})()`)))

console.log('表头详情 ' + JSON.stringify(await page.eval(`(function(){
  const ths=[...document.querySelectorAll('.edit-grid-wrap thead th')]
  return ths.map((t,i)=>({i, cls:(t.className||'').toString().slice(0,30), title:t.title||'',
    txt:(t.textContent||'').trim().slice(0,12), html:(t.innerHTML||'').replace(/\s+/g,' ').slice(0,120)}))
})()`)))

console.log('三角链 ' + JSON.stringify(await page.eval(`(function(){
  const d=document.querySelector('.cell-soft-dot')
  if(!d) return 'no dot'
  const chain=[]
  let el=d
  for(let i=0;i<5&&el;i++){
    chain.push({tag:el.tagName, cls:(el.className||'').toString().slice(0,50),
                data:el.dataset?Object.keys(el.dataset).reduce((a,k)=>(a[k]=el.dataset[k],a),{}):null})
    el=el.parentElement
  }
  return chain
})()`)))

console.log('行属性 ' + JSON.stringify(await page.eval(`(function(){
  const trs=[...document.querySelectorAll('.edit-grid-wrap tbody tr')].slice(0,3)
  return trs.map(t=>({cls:(t.className||'').toString().slice(0,40),
    data:Object.keys(t.dataset).reduce((a,k)=>(a[k]=t.dataset[k],a),{}),
    子单元数:t.children.length}))
})()`)))

await br.close?.()
