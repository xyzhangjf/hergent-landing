import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=scr${Date.now()}#/forecast`, 9000)
await sleep(13000)
const SEL = '.cross-viewport .cross-tbl'

const probe = () => page.eval(`(()=>{
  const v=document.querySelector('.cross-viewport')
  const el=document.elementFromPoint(900, 420)
  const tr=el&&el.closest&&el.closest('tr')
  const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const hovered=t.filter(x=>x.matches(':hover')).map(x=>t.indexOf(x))
  return {el:el?el.tagName:'', trCls:tr?tr.className:'(none)', trHover:tr?tr.matches(':hover'):null,
    trBg:tr?getComputedStyle(tr).backgroundColor:'', hoveredRows:hovered, scrollTop:v?v.scrollTop:-1,
    anyTrHover: document.querySelectorAll('${SEL} tbody tr:hover').length}
})()`)

// 先移到视口中央某行
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 420, button: 'none' })
await sleep(600)
console.log('A 悬停后 :', JSON.stringify(await probe()))

// 滚轮滚动（真实用户行为）
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 900, y: 420, deltaX: 0, deltaY: 120 })
await sleep(900)
console.log('B 滚轮120后:', JSON.stringify(await probe()))

await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 900, y: 420, deltaX: 0, deltaY: 120 })
await sleep(900)
console.log('C 再滚120后:', JSON.stringify(await probe()))

// 鼠标完全不动，等 2 秒
await sleep(2000)
console.log('D 静止2秒后:', JSON.stringify(await probe()))

// 轻微移动 1px
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 901, y: 420, button: 'none' })
await sleep(500)
console.log('E 移动1px后:', JSON.stringify(await probe()))
await br.close()
