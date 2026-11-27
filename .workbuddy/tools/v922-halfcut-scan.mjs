const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v922 扫描：滚动到不同位置时，合计条上沿是否会「切出半截商品名称」 */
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
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(400)

// 用 Canvas 采样不了跨元素，改用 getBoundingClientRect 判断「合计条上沿落在某行的什么位置」
const probe = `(function(){
  const vp=document.querySelector('.cross-viewport')
  const bar=document.querySelector('.col-total-bar').getBoundingClientRect()
  const rows=[...vp.querySelectorAll('tbody tr')].filter(t=>!t.classList.contains('vs-spacer')&&!t.closest('.col-total-bar'))
  let hit=null
  for(const tr of rows){
    const r=tr.getBoundingClientRect()
    if(r.top < bar.top && r.bottom > bar.top){ hit={top:r.top,bottom:r.bottom,h:r.height,切入:+(bar.top-r.top).toFixed(1),剩余:+(r.bottom-bar.top).toFixed(1)}; break }
  }
  return {barTop:Math.round(bar.top), barH:bar.height, 被切行:hit}
})()`

const out = []
for (const st of [0, 7, 13, 19, 26, 37, 58, 97, 151, 260, 401, 733, 1201, 1999, 2999, 3333, 3540]) {
  await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=${st};return 1})()`)
  await sleep(320)
  const r = await page.eval(probe)
  out.push({ scrollTop: st, ...r })
}
console.log(JSON.stringify(out, null, 0).replace(/},{/g, '},\n{'))
await br.close?.()
process.exit(0)
