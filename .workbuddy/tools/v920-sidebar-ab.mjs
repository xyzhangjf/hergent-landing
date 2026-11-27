const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v920 侧边栏对照舟谱 A/B：字号 13→14、项高 39→48、图标 16→18。线上注入，不改源码。 */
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

const M = `(function(){
  const nav=document.querySelector('.sb-nav')
  const items=[...document.querySelectorAll('.sb-item')]
  const f=items[0]
  const r=f?f.getBoundingClientRect():null
  const sv=f?f.querySelector('svg'):null
  const cs=f?getComputedStyle(f):null
  const last=items[items.length-1]
  return {
    项数: items.length,
    字号: cs&&cs.fontSize,
    行高: cs&&cs.lineHeight,
    内边距: cs&&cs.padding,
    项高: items.map(x=>Math.round(x.getBoundingClientRect().height*10)/10),
    首项top: r&&Math.round(r.top),
    末项bottom: last&&Math.round(last.getBoundingClientRect().bottom),
    图标: sv?{w:sv.getAttribute('width'),h:sv.getAttribute('height'),实宽:Math.round(sv.getBoundingClientRect().width)}:null,
    导航视口: nav?{client:nav.clientHeight,scroll:nav.scrollHeight,溢出:nav.scrollHeight>nav.clientHeight+1}:null
  }
})()`
console.log('===== 改前 =====')
console.log(JSON.stringify(await page.eval(M), null, 1))
await page.screenshot('/tmp/v920-before.png')

await page.eval(`(function(){
  const s=document.createElement('style'); s.id='v920-sb';
  s.textContent=[
    '.sb-item{font-size:14px!important;padding:13px var(--sp-h10)!important;gap:var(--sp-h10)!important}',
    '.sb-item svg{width:18px!important;height:18px!important}'
  ].join('');
  document.head.appendChild(s); return 1})()`)
await sleep(700)
console.log('\n===== 改后 =====')
console.log(JSON.stringify(await page.eval(M), null, 1))
await page.screenshot('/tmp/v920-after.png')

// 悬停弹层是否仍正常（职能区）
const pop = await page.eval(`(function(){
  const a=document.querySelector('.sb-area'); if(!a) return 'no-area';
  a.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true}));
  return 'sent'})()`)
await sleep(600)
console.log('\n弹层:', pop, JSON.stringify(await page.eval(`(function(){const p=document.querySelector('.sb-pop');return p?{top:Math.round(p.getBoundingClientRect().top),h:Math.round(p.getBoundingClientRect().height)}:'none'})()`)))
await br.close?.()
process.exit(0)
