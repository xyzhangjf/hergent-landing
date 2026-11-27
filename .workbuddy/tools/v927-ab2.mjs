const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927 改前重建：按**旧判据**（本期 0 就标，不看该列报没报单）把三角画回未报单的客户列
   说明：真实改前数字来自旧版线上实测（212 个，落在 18 个未报列上）。
        本图只是把那个视觉结果在同一视图下复原，用于对比；不改代码、不写数据、刷新即消失。 */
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

/* 已报单客户（后端事实） */
const rep = await page.eval(`(async()=>{
  const H={headers:{Authorization:'Bearer '+(localStorage.getItem('hg_token')||'')}}
  const P=await (await fetch('/api/forecast/periods',H)).json()
  const list=(P.periods||P.items||P||[]).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  const cur=list[list.length-1]
  const q='/api/forecast-submissions/summary?start='+(cur.order_start||'')+'&end='+(cur.order_end||'')+'&period_id='+(cur.id||0)
  const d=await (await fetch(q,H)).json()
  const s=new Set()
  ;(d.rows||[]).forEach(r=>(r.sources||[]).forEach(x=>s.add(x.store||x.store_name||'未署名')))
  return [...s]
})()`)
console.log('已报单 ' + JSON.stringify(rep))

const CLIP = { x: 290, y: 272, width: 1010, height: 430, scale: 2 }

/* 先拍改后（干净态） */
console.log('改后 ' + JSON.stringify(await page.eval(`(function(){return {三角:document.querySelectorAll('.cell-soft-dot').length}})()`)))
await page.screenshot('/tmp/v927-ab-after.png', { clip: CLIP })

/* 再按旧判据补三角 */
console.log('重建 ' + JSON.stringify(await page.eval(`(function(){
  const rep=new Set(${JSON.stringify(rep)})
  const ths=[...document.querySelectorAll('.edit-grid-wrap thead th')]
  const names=ths.map(t=>{const i=t.querySelector('input.cell-cust'); return i?i.value:''})
  let added=0
  ;[...document.querySelectorAll('.edit-grid-wrap tbody tr')].forEach(tr=>{
    ;[...tr.children].forEach((td,ci)=>{
      const n=names[ci]
      if(!n || rep.has(n)) return
      if(!td.classList.contains('qty-cell')) return
      const inp=td.querySelector('input.cell-qty'); if(!inp) return
      if(td.querySelector('.cell-soft-dot')) return
      const v=(inp.value||'').trim()
      if(v!=='' && Number(v)!==0) return
      const s=document.createElement('span')
      s.className='cell-soft-dot soft-miss'
      s.title='疑漏订（旧判据）：上期有量、本期 0'
      td.appendChild(s)
      td.classList.add('cell-soft-miss')
      added++
    })
  })
  return {补了:added, 现在总数:document.querySelectorAll('.cell-soft-dot').length}
})()`)))
await sleep(800)
await page.screenshot('/tmp/v927-ab-before.png', { clip: CLIP })
console.log('OK')
await br.close?.()
