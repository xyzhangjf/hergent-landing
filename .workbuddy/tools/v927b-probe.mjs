const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927b：区分「确实没漏」与「判据把全部过滤掉了」
   ① 直接读前端组件状态里的 reportedStores（证明集合真的填进去了、不是空集）
   ② 期望值分两种口径：
      A 只按「已报单 + 上期>0 + 本期0」
      B 在 A 上再叠加前端快路径 `rowTotal > 0`（整行有量才进入判据）
      —— B 才是页面应该显示的个数；A 与 B 的差就是"整行都没人订"的那些格 */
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

/* ① 前端状态：reportedStores 到底是不是空的 */
console.log('前端集合 ' + JSON.stringify(await page.eval(`(function(){
  const el=document.querySelector('.edit-grid-wrap')
  if(!el) return {错误:'没有 .edit-grid-wrap'}
  let inst=el.__vueParentComponent
  const out=[]
  for(let i=0;i<4&&inst;i++){
    const st=inst.setupState||{}
    const rs=st.reportedStores
    if(rs!==undefined){
      const set = rs instanceof Set ? rs : (rs && rs.value instanceof Set ? rs.value : null)
      out.push({层:i, 类型:Object.prototype.toString.call(rs), 大小:set?set.size:'n/a', 名单:set?[...set].slice(0,10):null})
    }
    inst=inst.parent
  }
  return out.length?out:{提示:'setupState 里没找到 reportedStores（生产构建可能不暴露）'}
})()`)))

/* ② 两种口径的期望值 */
console.log('期望 ' + JSON.stringify(await page.eval(`(async()=>{
  const H = { headers: { Authorization: 'Bearer ' + (localStorage.getItem('hg_token')||'') } }
  const P = await (await fetch('/api/forecast/periods', H)).json()
  const list=(P.periods||P.items||P||[]).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  const cur=list[list.length-1]
  const idx=list.findIndex(x=>Number(x.id)===Number(cur.id))
  const prev=idx>0?list[idx-1]:null
  const sumQ=async p=>{
    const q='/api/forecast-submissions/summary?start='+(p.order_start||'')+'&end='+(p.order_end||'')+'&period_id='+(p.id||0)
    const d=await (await fetch(q,H)).json()
    const byPid={}, rep=new Set()
    ;(d.rows||[]).forEach(r=>{
      const pid=Number(r.product_id)||0
      const b=byPid[pid]||(byPid[pid]={})
      ;(r.sources||[]).forEach(s=>{
        const n=s.store||s.store_name||'未署名'
        b[n]=(b[n]||0)+(parseFloat(s.qty)||0)
        rep.add(n)
      })
    })
    return {byPid,rep}
  }
  const C=await sumQ(cur), V=prev?await sumQ(prev):{byPid:{}}
  let A=0,B=0
  const detail=[]
  Object.keys(V.byPid).forEach(pid=>{
    const pv=V.byPid[pid]||{}, cu=C.byPid[Number(pid)]||{}
    let rowTotal=0
    Object.keys(cu).forEach(n=>{ rowTotal+=cu[n]||0 })
    Object.keys(pv).forEach(store=>{
      if(!(pv[store]>0)) return
      if(!C.rep.has(store)) return
      if((cu[store]||0)!==0) return
      A++
      if(rowTotal>0){ B++; if(detail.length<12) detail.push({pid, store, 上期:pv[store], 本行合计:rowTotal}) }
    })
  })
  return {口径A_理论漏单:A, 口径B_页面应显示:B, 样例:detail}
})()`)))

await br.close?.()
