const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v923：深色主题下「合计条 ↔ 横向滚动条」的那条缝到底在哪
   目的：用户说「没有修改」⇒ 先确认线上入口是否已换成 v922，再量深色下各层的
         实际颜色与几何，判断是颜色不对、还是位置不对（中间夹了内容）。 */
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
/* 切深色：变量表挂在 :root.dark 上 */
await page.eval(`(function(){document.documentElement.classList.add('dark');document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return document.documentElement.className})()`)
await sleep(1200)

console.log(JSON.stringify(await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
  const cs=getComputedStyle(vp), rs=getComputedStyle(document.documentElement)
  const vr=vp.getBoundingClientRect(), br_=bar.getBoundingClientRect()
  return {
    入口: [...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0],
    htmlClass: document.documentElement.className,
    vp_scrollbarColor: cs.scrollbarColor,
    变量_bg4: rs.getPropertyValue('--bg4').trim(),
    变量_thumb: rs.getPropertyValue('--scroll-thumb').trim(),
    变量_track: rs.getPropertyValue('--scroll-track').trim(),
    合计条底色: getComputedStyle(bar).backgroundColor,
    合计条: {top: Math.round(br_.top), bottom: Math.round(br_.bottom), h: Math.round(br_.height)},
    容器: {top: Math.round(vr.top), bottom: Math.round(vr.bottom), h: Math.round(vr.height)},
    滚动条占位: vp.offsetHeight - vp.clientHeight,
    竖向也占: vp.offsetWidth - vp.clientWidth,
    合计条borderTop: getComputedStyle(bar).borderTopColor + ' / ' + getComputedStyle(bar).borderTopWidth
  }
})()`), null, 1))

await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return vp.scrollTop})()`)
await sleep(900)
await page.screenshot('/tmp/v923-dark.png')
await br.close?.()
process.exit(0)
