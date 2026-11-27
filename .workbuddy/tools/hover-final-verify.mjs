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
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token)
  if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
await page.goto('https://hergent.cn/?v=final#/forecast', 9000)
await sleep(13000)

const geo = await page.eval(`(()=>{
  const rows=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(t=>t.offsetHeight>0).slice(0,3)
  return rows.map((t,i)=>{const b=t.getBoundingClientRect();return {i, y:Math.round(b.y+b.height/2), x:Math.round(b.x+500), h:Math.round(b.height)}})
})()`)
console.log('行几何:', JSON.stringify(geo))

const read = i => page.eval(`(()=>{
  const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[${i}]
  const g=e=>e?getComputedStyle(e).backgroundColor:'-'
  return {tr:g(t), rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), frozen:g(t.children[1]), cls:t.className}
})()`)

// ① 奇数行悬停
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1590, y: 20, button: 'none' }); await sleep(300)
const base = await read(0)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo[0].x, y: geo[0].y, button: 'none' }); await sleep(500)
const hov = await read(0)
console.log('\n① 奇数行（白底）  静止:', JSON.stringify(base))
console.log('   悬停后:', JSON.stringify(hov))

// ② 偶数行（斑马）悬停
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1590, y: 20, button: 'none' }); await sleep(300)
const base2 = await read(1)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo[1].x, y: geo[1].y, button: 'none' }); await sleep(500)
const hov2 = await read(1)
console.log('\n② 偶数行（斑马）  静止:', JSON.stringify(base2))
console.log('   悬停后:', JSON.stringify(hov2))

// ③ 选中行 + 悬停（模拟 selected 类，纯 CSS 验证）
await page.eval(`(()=>{const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[2];t.classList.add('selected');return true})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1590, y: 20, button: 'none' }); await sleep(400)
const selBase = await read(2)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo[2].x, y: geo[2].y, button: 'none' }); await sleep(500)
const selHov = await read(2)
console.log('\n③ 选中行          静止:', JSON.stringify(selBase))
console.log('   悬停后:', JSON.stringify(selHov))

// ④ 行高与列宽未变
const dims = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const th=document.querySelectorAll('.cross-viewport .cross-tbl thead tr > *')
  return {行高:Math.round(t.getBoundingClientRect().height), 列数:th.length, 表宽:Math.round(document.querySelector('.cross-viewport .cross-tbl').getBoundingClientRect().width), 工具行高:Math.round(document.querySelector('.tb-filters').getBoundingClientRect().height)}
})()`)
console.log('\n④ 布局:', JSON.stringify(dims))

await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/hover-final.png')
await br.close()
