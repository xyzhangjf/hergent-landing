const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v922 实验四：`scrollbar-color` 会屏蔽全部 ::-webkit-scrollbar-* —— 改它才真正生效 */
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

console.log('当前 scrollbar-color =', await page.eval(`(function(){return getComputedStyle(document.querySelector('.cross-viewport')).scrollbarColor})()`))

const inject = css => page.eval(`(function(){let s=document.getElementById('v922x');if(!s){s=document.createElement('style');s.id='v922x';document.head.appendChild(s)}s.textContent=${JSON.stringify(css)};return 1})()`)
const shot = async n => { await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return 1})()`); await sleep(600); await page.screenshot('/tmp/'+n+'.png') }

await inject('')
await shot('v922-F0')
await inject(`.cross-viewport,.edit-grid-wrap{scrollbar-color:#c2c2c9 #f0f0f2}`)
console.log('注入后 =', await page.eval(`(function(){return getComputedStyle(document.querySelector('.cross-viewport')).scrollbarColor})()`))
await shot('v922-F1')
await br.close?.()
process.exit(0)
