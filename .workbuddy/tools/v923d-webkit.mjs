const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v923d：验证「交回 webkit 伪元素控制」是否真的生效
   假设：`scrollbar-color` 一旦有值，Chrome 走 fluent 路径 —— 轨道是**内缩+圆角**的，
        因此轨道上沿 2~3px 是没被涂的，下层内容会透出来（用户截图里合计条下面那 3px 文字）。
        把 `scrollbar-color` 设回 `auto` ⇒ 回到 `::-webkit-scrollbar-*` 路径，
        轨道是一条**满铺**的实色矩形，且 v454 想要的 `height:18px` 也会真正生效。
   判据：① 占位从 17 → 18（说明伪元素 height 生效）；② 底部像素里不再有「文字透出」。 */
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
await sleep(15000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=Math.round((vp.scrollHeight-vp.clientHeight)*0.5);return 1})()`)
await sleep(700)

const M = `(function(){const vp=document.querySelector('.cross-viewport');
  return {占位: vp.offsetHeight-vp.clientHeight, scrollbarColor: getComputedStyle(vp).scrollbarColor}})()`
console.log('改前 ' + JSON.stringify(await page.eval(M)))
await page.screenshot('/tmp/v923d-0.png')

/* 注入：双 class 压过 scoped 的 [data-v] */
await page.eval(`(function(){const s=document.createElement('style');s.id='v923d';
  s.textContent='.cross-viewport.cross-viewport,.edit-grid-wrap.edit-grid-wrap{scrollbar-color:auto}';
  document.head.appendChild(s);return 1})()`)
await sleep(900)
console.log('改后 ' + JSON.stringify(await page.eval(M)))
await page.screenshot('/tmp/v923d-1.png')

await br.close?.()
process.exit(0)
