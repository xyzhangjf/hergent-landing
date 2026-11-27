import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const TAG = DARK ? 'dark' : 'light'
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${TAG}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=${TAG}#/forecast`, 9000)
await sleep(13000)
// 横滚到最右
const sc = await page.eval(`(()=>{const v=document.querySelector('.cross-viewport'); v.scrollLeft=v.scrollWidth; return {sl:v.scrollLeft, sw:v.scrollWidth, cw:v.clientWidth}})()`)
console.log('scroll', JSON.stringify(sc))
await sleep(600)
const geo = await page.eval(`(()=>{const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0];const b=t.getBoundingClientRect();return {hx:1200,hy:Math.round(b.y+b.height/2),y:Math.round(b.y)}})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.hx, y: geo.hy, button: 'none' })
await sleep(700)
const cells = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0]
  return [...t.children].map((td,i)=>{const b=td.getBoundingClientRect();const cs=getComputedStyle(td);
    return {i,cls:td.className,x:Math.round(b.x),w:Math.round(b.width),bg:cs.backgroundColor,bgi:(cs.backgroundImage||'none').slice(0,20)}}).filter(c=>c.x>-200&&c.x<1600)
})()`)
console.log('右侧可见列：')
cells.forEach(c=>console.log(`  td[${c.i}] x=${c.x} w=${c.w} bg=${c.bg} bgi=${c.bgi} cls=${c.cls}`))
await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/band-${TAG}-right.png`)
console.log('GEO', JSON.stringify(geo))
await br.close()
