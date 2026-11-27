import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto('https://hergent.cn/?t=light#/forecast', 9000)
await sleep(13000)
// 选中一行：点序号列（选行）
const g = await page.eval(`(()=>{const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0]
 const b=t.getBoundingClientRect(); const seq=t.children[0].getBoundingClientRect()
 return {y:Math.round(b.y+b.height/2), sx:Math.round(seq.x+seq.width/2), hx:Math.round(b.x+900)}})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.sx, y: g.y, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.sx, y: g.y, button: 'left', clickCount: 1 })
await sleep(900)
// 移开再悬停
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1590, y: 20, button: 'none' })
await sleep(400)
const base = await page.eval(`(()=>{const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0]
 return {cls:t.className, rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), bgs:[...new Set([...t.children].map(td=>getComputedStyle(td).backgroundColor))]}})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.hx, y: g.y, button: 'none' })
await sleep(700)
const hov = await page.eval(`(()=>{const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0]
 return {cls:t.className, hovered:t.matches(':hover'), rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), bgs:[...new Set([...t.children].map(td=>getComputedStyle(td).backgroundColor))]}})()`)
console.log('选中行·静止:', JSON.stringify(base))
console.log('选中行·悬停:', JSON.stringify(hov))
await br.close()
