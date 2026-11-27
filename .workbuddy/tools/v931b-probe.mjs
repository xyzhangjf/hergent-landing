import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto('https://hergent.cn/#/forecast', 9000); await sleep(9000)
console.log(JSON.stringify(await page.eval(`(async()=>{
  const H = { headers: { Authorization: 'Bearer ' + (localStorage.getItem('hg_token')||'') } }
  const g = await (await fetch('/api/products/grid', H)).json()
  const items = g.items || g.rows || (Array.isArray(g)?g:[])
  const k0 = items[0] ? Object.keys(items[0]) : []
  const withBrand = items.filter(x => (x.brand||'').trim()).length
  const P = await (await fetch('/api/forecast/periods', H)).json()
  const list = (P.periods || P.items || P || []).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  const cur = list[list.length-1]
  const d = await (await fetch('/api/forecast-submissions/summary?start='+(cur.order_start||'')+'&end='+(cur.order_end||'')+'&period_id='+(cur.id||0), H)).json()
  const rs = d.rows||[]
  const rowKeys = rs[0] ? Object.keys(rs[0]) : []
  const rowWithBrand = rs.filter(r => (r.brand||'').trim()).length
  return { grid条数: items.length, grid首条字段: k0.slice(0,14), grid有品牌: withBrand, summary行: rs.length, summary字段: rowKeys, summary行自带品牌: rowWithBrand }
})()`), null, 1))
await br.close()
