const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v922 实验二：提高特异性覆盖 scoped 滚动条样式，看「合计条 ↔ 滚动条」接缝的三种效果 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(400)

const inject = css => page.eval(`(function(){let s=document.getElementById('v922x');if(!s){s=document.createElement('style');s.id='v922x';document.head.appendChild(s)}s.textContent=${JSON.stringify(css)};return 1})()`)

const shot = async (name) => {
  await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return 1})()`)
  await sleep(700)
  await page.screenshot('/tmp/' + name + '.png')
  const info = await page.eval(`(function(){
    const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
    const r=x=>x.getBoundingClientRect()
    return {barBottom:r(bar).bottom, vpBottom:r(vp).bottom,
            trackBg:getComputedStyle(document.querySelector('.cross-viewport'),'::-webkit-scrollbar-track').backgroundColor,
            barH:r(bar).height}
  })()`)
  console.log(name, JSON.stringify(info))
}

await inject('')
await shot('v922-D0')

// 方案1：滚动条轨道 = 合计条同色（不透明）
await inject(`.cross-viewport.cross-viewport::-webkit-scrollbar-track,
.edit-grid-wrap.edit-grid-wrap::-webkit-scrollbar-track{background:#f0f0f2}`)
await shot('v922-D1')

// 方案2：方案1 + 合计条向下补 1px 底边（与合计条同色，吞掉那条 #e6e6e6）
await inject(`.cross-viewport.cross-viewport::-webkit-scrollbar-track,
.edit-grid-wrap.edit-grid-wrap::-webkit-scrollbar-track{background:#f0f0f2}
.col-total-bar.col-total-bar{border-bottom:1px solid #f0f0f2}`)
await shot('v922-D2')

console.log('done')
await br.close?.()
process.exit(0)
