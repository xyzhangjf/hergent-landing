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
await page.goto(`https://hergent.cn/?t=rs${Date.now()}#/forecast`, 9000)
await sleep(13000)
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||'')); if(b) b.click(); return 1})()`)
await sleep(6500)
const SEL = '.cross-tbl.edit-tbl'
console.log('BUILD', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))
// 勾选编辑态第 3 行的行首复选框（真正"选中整行"的操作）
const g = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)[2]
  const cb=t.querySelector('input.row-pick'), b=cb.getBoundingClientRect()
  return {x:Math.round(b.x+b.width/2), y:Math.round(b.y+b.height/2), found:!!cb}
})()`)
console.log('checkbox', JSON.stringify(g))
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.x, y: g.y, button: 'left', clickCount: 1 })
await sleep(700)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(500)
const r = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const t=ts[2]
  const cells=[...t.children].map(td=>{const c=getComputedStyle(td); return c.backgroundImage==='none'?c.backgroundColor:'grad:'+c.backgroundImage.slice(0,40)})
  return {cls:t.className, checked:!!t.querySelector('input.row-pick').checked,
    uniq:[...new Set(cells)], n:cells.length,
    other:[...document.querySelectorAll('${SEL} tbody tr.row-sel')].length}
})()`)
console.log('勾选后移开:', JSON.stringify(r))
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await sleep(500)
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v939-rowsel.png')
await br.close()
