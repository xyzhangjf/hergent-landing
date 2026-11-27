const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v919-b 行高三档对照：18（现状）/ 20 / 21，各截一张 1600x1000。 */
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
await sleep(15000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(500)

const setCell = px => page.eval(`(function(){
  let s=document.getElementById('v919-ab');
  if(!s){s=document.createElement('style');s.id='v919-ab';document.head.appendChild(s)}
  s.textContent='.cross-tbl{--fc-cell:${px}px!important}[data-density="compact"] .cross-tbl{--fc-cell:${px}px!important}';
  return 1})()`)
const M = `(function(){
  const t=document.querySelector('.cross-tbl');
  const tr=t.querySelector('tbody tr.data-row')||t.querySelector('tbody tr');
  const vp=document.querySelector('.cross-viewport');
  const th=[...t.querySelectorAll('thead th')][0];
  return {fcCell:getComputedStyle(t).getPropertyValue('--fc-cell').trim(),
          行高:tr.getBoundingClientRect().height,
          表头高:th?th.getBoundingClientRect().height:0,
          视口高:vp?vp.clientHeight:0,
          能放行数: vp?Math.floor((vp.clientHeight-(th?th.getBoundingClientRect().height:0)-20)/(tr.getBoundingClientRect().height)):0}
})()`
for (const [tag, px] of [['a18', 18], ['b20', 20], ['c21', 21]]) {
  await setCell(px)
  await sleep(700)
  await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
  await sleep(200)
  console.log(tag, JSON.stringify(await page.eval(M)))
  await page.screenshot(`/tmp/v919-${tag}.png`)
}
await br.close?.()
process.exit(0)
