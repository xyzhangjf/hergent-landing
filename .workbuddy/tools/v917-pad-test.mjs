const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v917：验证「垫片是否多余」—— 注入 .foot-pad{display:none}，再滚到底量最后一行与合计条的间隙。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)

const M = `(function(){
  const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
  const rows=[...vp.querySelectorAll('tbody tr')].filter(t=>!t.closest('.col-total-bar'))
    .filter(t=>t.getBoundingClientRect().height>1 && !t.classList.contains('vs-spacer'))
  const last=rows[rows.length-1]
  const lr=last.getBoundingClientRect(), br=bar.getBoundingClientRect(), vr=vp.getBoundingClientRect()
  return {最后一行底:Math.round(lr.bottom), 合计条顶:Math.round(br.top), 合计条底:Math.round(br.bottom),
          容器底:Math.round(vr.bottom), 间隙:Math.round(br.top-lr.bottom),
          scrollTop:Math.round(vp.scrollTop), 可滚余:Math.round(vp.scrollHeight-vp.clientHeight)}
})()`

await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); vp.scrollTop=99999; return 1})()`)
await sleep(1200)
console.log('有垫片:', JSON.stringify(await page.eval(M)))

await page.eval(`(function(){const s=document.createElement('style'); s.id='nopad'; s.textContent='.foot-pad{display:none!important}'; document.head.appendChild(s); const vp=document.querySelector('.cross-viewport'); vp.scrollTop=99999; return 1})()`)
await sleep(1200)
console.log('无垫片:', JSON.stringify(await page.eval(M)))

await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); vp.scrollTop=0; return 1})()`)
await sleep(600)
console.log('无垫片·回到顶部:', JSON.stringify(await page.eval(M)))

await br.close?.()
process.exit(0)
