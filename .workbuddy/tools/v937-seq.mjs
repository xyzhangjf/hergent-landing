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
await page.goto(`https://hergent.cn/?t=seq${Date.now()}#/forecast`, 9000)
await sleep(13000)

const SEL = '.cross-viewport .cross-tbl'
const rowsGeo = () => page.eval(`(()=>{
  return [...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0).slice(0,5).map((t,i)=>{
    const b=t.getBoundingClientRect(); const tds=[...t.children]
    const c=tds[6]||tds[tds.length-1]
    const cb=c.getBoundingClientRect()
    return {i, cls:t.className, y:Math.round(b.y), h:Math.round(b.height), hx:Math.round(b.x+900), hy:Math.round(b.y+b.height/2),
      cellX:Math.round(cb.x+cb.width/2), cellY:Math.round(cb.y+cb.height/2)}
  })
})()`)

async function hoverRow(i, label) {
  const g = await rowsGeo()
  const row = g[i]
  if (!row) { console.log(`[${label}] 行不足`); return }
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: row.hx, y: row.hy, button: 'none' })
  await sleep(500)
  const r = await page.eval(`(()=>{
    const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
    const t=ts[${i}]; const cs=getComputedStyle(t)
    const cells=[...t.children].map(td=>getComputedStyle(td).backgroundColor)
    return {cls:t.className, hover:t.matches(':hover'), trBg:cs.backgroundColor,
      rowBg:cs.getPropertyValue('--row-bg').trim(), n:new Set(cells).size, uniq:[...new Set(cells)].slice(0,3)}
  })()`)
  console.log(`[${label}] row${i} cls="${r.cls}" hover=${r.hover} trBg=${r.trBg} --row-bg=${r.rowBg} 底色种数=${r.n} ${JSON.stringify(r.uniq)}`)
  return r
}

console.log('— 步骤1 初次悬停 —')
await hoverRow(1, 'A')

console.log('— 步骤2 点击某单元格（选中格）后悬停另一行 —')
const g0 = await rowsGeo()
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g0[2].cellX, y: g0[2].cellY, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g0[2].cellX, y: g0[2].cellY, button: 'left', clickCount: 1 })
await sleep(700)
await hoverRow(3, 'B')

console.log('— 步骤3 点行首（若选中整行）后悬停 —')
const g1 = await rowsGeo()
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g1[1].cellX, y: g1[1].cellY, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g1[1].cellX, y: g1[1].cellY, button: 'left', clickCount: 1 })
await sleep(700)
await hoverRow(4, 'C')

console.log('— 步骤4 纵向滚动 600px 后悬停 —')
await page.eval(`(()=>{const v=document.querySelector('.cross-viewport'); if(v) v.scrollTop=600; return v?v.scrollTop:-1})()`)
await sleep(1200)
await hoverRow(1, 'D')

console.log('— 步骤5 横向滚动后悬停 —')
await page.eval(`(()=>{const v=document.querySelector('.cross-viewport'); if(v) v.scrollLeft=500; return v?v.scrollLeft:-1})()`)
await sleep(900)
await hoverRow(2, 'E')

console.log('— 步骤6 移出视口（悬停空白处）后再回来 —')
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(700)
await hoverRow(1, 'F')

// 记录当前整个表格里 tr 的 class 与 --row-bg 情况
const dump = await page.eval(`(()=>{
  return [...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0).slice(0,8).map(t=>t.className||'(none)')
})()`)
console.log('行 class:', JSON.stringify(dump))
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v937-seq.png')
await br.close()
