const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v923b：复现「叠加式滚动条（macOS 滚动时才显示）」下合计条与滚动条的关系
   背景：v922 把轨道改成与合计条同色，但用户说「没有修改」，且截图里那条是
        **圆角悬浮细条 + 下方露出被截断的文字** —— 典型的 overlay scrollbar 特征。
   ⇒ 用 --enable-features=OverlayScrollbar 复现，看布局是否变了。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true, extraArgs: ['--enable-features=OverlayScrollbar'] })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(15000)
await page.eval(`(function(){document.documentElement.classList.add('dark');document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(1200)

console.log('[overlay] ' + JSON.stringify(await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
  const vr=vp.getBoundingClientRect(), b_=bar.getBoundingClientRect()
  return {
    滚动条占位: vp.offsetHeight - vp.clientHeight,
    横向占位: vp.offsetWidth - vp.clientWidth,
    合计条: {top: Math.round(b_.top), bottom: Math.round(b_.bottom)},
    容器: {top: Math.round(vr.top), bottom: Math.round(vr.bottom)},
    差: Math.round(vr.bottom - b_.bottom)
  }
})()`)))

await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return vp.scrollTop})()`)
await sleep(900)
/* 触发滚动条显示：叠加式滚动条只在滚动中绘制 ⇒ 用滚轮模拟 */
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 600, deltaX: 200, deltaY: 0 }).catch(() => {})
await sleep(300)
await page.screenshot('/tmp/v923-overlay.png')
await br.close?.()
process.exit(0)
