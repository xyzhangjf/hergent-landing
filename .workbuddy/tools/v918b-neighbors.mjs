const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v918b：量工具行里「下拉型」控件的真实宽度与形态 —— 作为替代方案 A/C 的宽度基准。 */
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
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
const M = await page.eval(`(function(){
  const row=document.querySelector('.grid-ctl-row')
  const cs=[...row.querySelectorAll('button,label,.rd-seg,.tb-filters')]
  const out=[]
  for(const el of cs){
    const q=el.getBoundingClientRect()
    if(q.width<1) continue
    const s=getComputedStyle(el)
    out.push({文本:(el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,16), 类:el.className&&String(el.className).slice(0,28), 左:Math.round(q.left), 宽:Math.round(q.width), 高:Math.round(q.height), 字号:s.fontSize, 内距:s.paddingLeft+'/'+s.paddingRight})
  }
  return out
})()`)
console.log(JSON.stringify(M, null, 0).replace(/\},\{/g, '},\n{'))
await br.close?.()
process.exit(0)
