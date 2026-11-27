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
await page.goto(`https://hergent.cn/?t=s2${Date.now()}#/forecast`, 9000)
await sleep(13000)
const SEL = '.cross-viewport .cross-tbl'
const g = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const t=ts[2], td=t.children[4]; const b=t.getBoundingClientRect(), cb=td.getBoundingClientRect()
  return {hx:Math.round(b.x+900), hy:Math.round(b.y+b.height/2), cx:Math.round(cb.x+cb.width/2), cy:Math.round(cb.y+cb.height/2)}
})()`)
// 先点第 3 行的一个数字格，使它成为焦点行
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.cx, y: g.cy, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.cx, y: g.cy, button: 'left', clickCount: 1 })
await sleep(800)
const read = () => page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const t=ts[2], cs=getComputedStyle(t)
  const cells=[...t.children].map(td=>{const c=getComputedStyle(td); return c.backgroundColor+'|'+(c.backgroundImage==='none'?'none':'grad')})
  return {cls:t.className, hover:t.matches(':hover'), trBg:cs.backgroundColor, rowBg:cs.getPropertyValue('--row-bg').trim(),
    uniq:[...new Set(cells)], n:cells.length,
    others:[...document.querySelectorAll('${SEL} tbody tr.selected')].length}
})()`)
console.log('点击后（鼠标仍在行上）:', JSON.stringify(await read()))
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(700)
console.log('移开鼠标后        :', JSON.stringify(await read()))
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.hx, y: g.hy, button: 'none' })
await sleep(700)
console.log('再悬停该行        :', JSON.stringify(await read()))
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(700)
console.log('再次移开          :', JSON.stringify(await read()))
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v938-selected.png')
await br.close()
