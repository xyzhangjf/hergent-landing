const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v922 实验：合计条 ↔ 横向滚动条 之间「缝隙」三方案对比（只注入，不改源码） */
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

const inject = css => page.eval(`(function(){let s=document.getElementById('v922x');if(!s){s=document.createElement('style');s.id='v922x';document.head.appendChild(s)}s.textContent=${JSON.stringify(css)};return s.textContent.length})()`)

const shot = async (name) => {
  await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return 1})()`)
  await sleep(700)
  await page.screenshot('/tmp/' + name + '.png')
  // 打印边界像素：合计条底 → 滚动条
  const px = await page.eval(`(function(){
    const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
    const r=x=>x.getBoundingClientRect()
    return {vp:[Math.round(r(vp).top),Math.round(r(vp).bottom)],bar:[Math.round(r(bar).top),Math.round(r(bar).bottom)],
            track:getComputedStyle(vp,'::-webkit-scrollbar-track').backgroundColor,
            shadow:getComputedStyle(bar).boxShadow}
  })()`).catch(()=>'n/a')
  console.log(name, JSON.stringify(px))
}

// A 现状
await inject('')
await shot('v922-A')

// B 轨道改与合计条同色
await inject('.cross-viewport::-webkit-scrollbar-track,.edit-grid-wrap::-webkit-scrollbar-track{background:var(--bg4)}')
await shot('v922-B')

// C B + 合计条向下补 1px（盖住那条 #e6e6e6 细线）
await inject(`.cross-viewport::-webkit-scrollbar-track,.edit-grid-wrap::-webkit-scrollbar-track{background:var(--bg4)}
.col-total-bar{box-shadow:0 1px 0 var(--bg4)}`)
await shot('v922-C')

await br.close?.()
process.exit(0)
