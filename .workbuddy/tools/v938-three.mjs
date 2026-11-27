import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const THEME = process.argv.includes('--dark') ? 'dark' : 'light'
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=three${THEME}${Date.now()}#/forecast`, 9000)
await sleep(13000)
const SEL = '.cross-viewport .cross-tbl'
const g = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const a=ts[2], b=ts[5]
  const c=a.children[4].getBoundingClientRect(), h=b.getBoundingClientRect()
  return {cx:Math.round(c.x+c.width/2), cy:Math.round(c.y+c.height/2), hx:Math.round(h.x+900), hy:Math.round(h.y+h.height/2)}
})()`)
// 第 3 行设为选中（鼠标点一格后移到别处）
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.cx, y: g.cy, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.cx, y: g.cy, button: 'left', clickCount: 1 })
await sleep(600)
// 鼠标停到第 6 行 → 悬浮
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.hx, y: g.hy, button: 'none' })
await sleep(700)
const r = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  return [1,2,3,4,5,6].map(i=>({i:i-1, cls:ts[i].className, hover:ts[i].matches(':hover'), bg:getComputedStyle(ts[i]).backgroundColor,
    rowBg:getComputedStyle(ts[i]).getPropertyValue('--row-bg').trim()}))
})()`)
console.log(JSON.stringify(r))
await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v938-three-${THEME}.png`)
await br.close()
