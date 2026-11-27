const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v927 诊断：疑漏订角标的噪音来源
   假设：`softOfRow` 的 miss 判据只要求「本行有任一客户报了量」(rowTotal>0)，
        再加上「上一期该客户该单位有量 + 本期 0」⇒ 一个客户报单，其余没报的客户列**全部亮三角**。
   本探针只用只读数据核实：本期客户列总数 vs 真正提交过报单的客户数。 */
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

console.log('数据 ' + JSON.stringify(await page.eval(`(async()=>{
  const r = await fetch('/api/forecast-submissions/summary', { headers: { Authorization: 'Bearer ' + (localStorage.getItem('hg_token')||'') } })
  const d = await r.json()
  const all = d.all_units || []
  const rep = new Set()
  let srcRows = 0, srcZero = 0
  ;(d.rows || []).forEach(x => (x.sources || []).forEach(s => {
    srcRows++
    if (!(Number(s.qty) > 0)) srcZero++
    rep.add(s.store || s.store_name || '未署名')
  }))
  const missing = all.filter(n => !rep.has(n))
  return {
    状态: r.status,
    客户列: all.length,
    提交过报单的客户: rep.size,
    未报单的客户: missing.length,
    未报名单: missing.slice(0, 30),
    来源明细行: srcRows,
    来源里数量非正: srcZero,
    商品行: (d.rows || []).length,
  }
})()`)))

/* 当前视口里已经亮着的疑点三角（同一滚动位置，改前基线） */
console.log('视口角标 ' + JSON.stringify(await page.eval(`(function(){
  const all=[...document.querySelectorAll('.cell-soft-dot')]
  const kind={}
  all.forEach(e=>{ const k=(e.className||'').toString().replace('cell-soft-dot','').trim()||'?'; kind[k]=(kind[k]||0)+1 })
  return {总数:all.length, 分类:kind}
})()`)))

/* 编辑态同样数一遍 */
await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(7000)
console.log('编辑态角标 ' + JSON.stringify(await page.eval(`(function(){
  const all=[...document.querySelectorAll('.cell-soft-dot')]
  const kind={}
  all.forEach(e=>{ const k=(e.className||'').toString().replace('cell-soft-dot','').trim()||'?'; kind[k]=(kind[k]||0)+1 })
  return {总数:all.length, 分类:kind}
})()`)))

await br.close?.()
