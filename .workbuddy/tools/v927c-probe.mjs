const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927c：核对每个疑漏订三角**落在哪个客户列**
   验收标准：全部落在「已提交报单」的客户列（本期是 田顺达 / 刘善涛 / 东津），
   未报单的 18 个客户列一个都不许有。 */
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

console.log('三角归属 ' + JSON.stringify(await page.eval(`(function(){
  const dots=[...document.querySelectorAll('.cell-soft-dot')]
  const headRows=[...document.querySelectorAll('.edit-grid-wrap thead tr')]
  const lastRow=headRows[headRows.length-1]
  const ths=lastRow?[...lastRow.children]:[]
  const byCol={}, byRow={}, detail=[]
  dots.forEach(d=>{
    const td=d.closest('td'), tr=d.closest('tr')
    if(!td||!tr) return
    const ci=[...tr.children].indexOf(td)
    const th=ths[ci]
    const inp=th?th.querySelector('input.cell-cust'):null
    const name=inp?inp.value:((th&&(th.textContent||'').trim())||'?')
    byCol[name]=(byCol[name]||0)+1
    const rr=td.dataset.r; byRow[rr]=(byRow[rr]||0)+1
    if(detail.length<12) detail.push({行:td.dataset.r, 列:name, kind:(d.className||'').toString().includes('soft-miss')?'miss':'over'})
  })
  return {三角数:dots.length, 按客户列:byCol, 涉及行数:Object.keys(byRow).length, 样例:detail}
})()`)))

/* 已报单客户名单（同一时刻从后端取，避免手工记错） */
console.log('已报单 ' + JSON.stringify(await page.eval(`(async()=>{
  const H={headers:{Authorization:'Bearer '+(localStorage.getItem('hg_token')||'')}}
  const P=await (await fetch('/api/forecast/periods',H)).json()
  const list=(P.periods||P.items||P||[]).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  const cur=list[list.length-1]
  const q='/api/forecast-submissions/summary?start='+(cur.order_start||'')+'&end='+(cur.order_end||'')+'&period_id='+(cur.id||0)
  const d=await (await fetch(q,H)).json()
  const rep=new Set()
  ;(d.rows||[]).forEach(r=>(r.sources||[]).forEach(s=>rep.add(s.store||s.store_name||'未署名')))
  return [...rep]
})()`)))

await br.close?.()
