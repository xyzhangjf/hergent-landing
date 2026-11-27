const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927 线上复检：疑漏订角标只对「已提交报单」的门店判断
   ① 取当前期次 + 上一期次，算出「已报单客户」集合
   ② 用原始数据**独立算一遍**期望的疑漏订个数（只算已报单客户）—— 作为对账基准
   ③ 页面编辑态实际三角数，并逐个核对「三角所在客户 ∈ 已报单集合」
   ④ 顺手确认：未报单客户的列里**一个三角都没有**
   ⑤ 疑超放量不受影响（口径没动） */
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

console.log('环境入口 ' + JSON.stringify(await page.eval(`(function(){
  return [...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]
})()`)))

/* ① 数据对账（独立算，不读前端状态） */
console.log('对账 ' + JSON.stringify(await page.eval(`(async()=>{
  const H = { headers: { Authorization: 'Bearer ' + (localStorage.getItem('hg_token')||'') } }
  const P = await (await fetch('/api/forecast/periods', H)).json()
  const list = (P.periods || P.items || P || []).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  if (!list.length) return {错误:'没有期次'}
  const cur = list[list.length-1]
  const idx = list.findIndex(x=>Number(x.id)===Number(cur.id))
  const prev = idx > 0 ? list[idx-1] : null
  const sumQ = async (p) => {
    const q = '/api/forecast-submissions/summary?start=' + (p.order_start||'') + '&end=' + (p.order_end||'') + '&period_id=' + (p.id||0)
    const d = await (await fetch(q, H)).json()
    const byPid = {}       // pid -> { store: qty }
    ;(d.rows||[]).forEach(r=>{
      const pid = Number(r.product_id)||0
      const b = byPid[pid] || (byPid[pid]={})
      ;(r.sources||[]).forEach(s=>{
        const n = s.store || s.store_name || '未署名'
        b[n] = (b[n]||0) + (parseFloat(s.qty)||0)
      })
    })
    const rep = new Set()
    ;(d.rows||[]).forEach(r=>(r.sources||[]).forEach(s=>rep.add(s.store||s.store_name||'未署名')))
    return { byPid, rep, allUnits: d.all_units||[], rows: d.rows||[] }
  }
  const C = await sumQ(cur)
  const V = prev ? await sumQ(prev) : { byPid:{} }
  /* 期望的疑漏订：该客户本期已报单 + 本期该品 0 + 上期该品 >0 */
  let expectMiss = 0
  const expectByStore = {}
  const rowsByPid = {}
  ;(C.rows||[]).forEach(r=>{ rowsByPid[Number(r.product_id)||0] = r })
  Object.keys(V.byPid).forEach(pid=>{
    const prevB = V.byPid[pid] || {}
    const curB = C.byPid[Number(pid)] || {}
    Object.keys(prevB).forEach(store=>{
      if (!(prevB[store] > 0)) return
      if (!C.rep.has(store)) return                 // v927：没报单的客户不算漏
      const curQty = curB[store] || 0
      if (curQty !== 0) return
      expectMiss++
      expectByStore[store] = (expectByStore[store]||0)+1
    })
  })
  return {
    期次: cur.name, 上一期: prev ? prev.name : '(无)',
    客户列: C.allUnits.length,
    已报单客户: C.rep.size,
    已报单名单: [...C.rep],
    未报单客户: C.allUnits.filter(n=>!C.rep.has(n)).length,
    期望疑漏订: expectMiss,
    期望按客户: expectByStore,
  }
})()`)))

/* ② 进改单态，数三角 */
await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(8000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.setProperty('display','none','important'));return 1})()`)

const scan = `(function(){
  const dots=[...document.querySelectorAll('.cell-soft-dot')]
  const miss=dots.filter(e=>/soft-miss/.test(e.className||''))
  const over=dots.filter(e=>/soft-over/.test(e.className||''))
  /* 三角所在 td 的 data-r/data-c，再反查列头文字（客户名） */
  const ths=[...document.querySelectorAll('.edit-grid-wrap thead th')]
  const colName=c=>{ const th=ths.find(t=>Number(t.dataset.c)===Number(c)); return th?(th.textContent||'').trim():'?' }
  const missCols={}
  miss.forEach(e=>{
    const td=e.closest('td'); if(!td) return
    const n=colName(td.dataset.c)
    missCols[n]=(missCols[n]||0)+1
  })
  return {三角总数:dots.length, 疑漏订:miss.length, 疑超放量:over.length,
          疑漏订按客户:missCols,
          行数:document.querySelectorAll('.edit-grid-wrap tbody tr').length,
          可见行区间:(function(){const trs=[...document.querySelectorAll('.edit-grid-wrap tbody tr')]; if(!trs.length) return null; const vp=document.querySelector('.edit-grid-wrap').getBoundingClientRect(); const vis=trs.filter(t=>{const r=t.getBoundingClientRect(); return r.bottom>vp.top&&r.top<vp.bottom}); return {首:vis.length?vis[0].dataset.ri:null, 末:vis.length?vis[vis.length-1].dataset.ri:null, 条:vis.length}})()}
})()`
console.log('改单态 ' + JSON.stringify(await page.eval(scan)))

/* ③ 滚到表格中段再数一遍（虚拟滚动，检验别的位置也没有未报列三角） */
await page.eval(`(function(){const vp=document.querySelector('.edit-grid-wrap'); if(vp) vp.scrollTop=Math.round(vp.scrollHeight*0.5); return 1})()`)
await sleep(1200)
console.log('中段   ' + JSON.stringify(await page.eval(scan)))

await page.eval(`(function(){const vp=document.querySelector('.edit-grid-wrap'); if(vp) vp.scrollTop=Math.round(vp.scrollHeight*0.95); return 1})()`)
await sleep(1200)
console.log('尾段   ' + JSON.stringify(await page.eval(scan)))

await page.screenshot('/tmp/v927-live.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v927-live.png')
await br.close?.()
