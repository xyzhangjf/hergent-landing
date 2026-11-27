import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const THEME = process.argv.includes('--dark') ? 'dark' : 'light'
const EDIT = process.argv.includes('--edit')
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=v939${THEME}${EDIT}${Date.now()}#/forecast`, 9000)
await sleep(13000)
if (EDIT) {
  await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||'')); if(b) b.click(); return 1})()`)
  await sleep(6500)
}
const SEL = EDIT ? '.cross-tbl.edit-tbl' : '.cross-viewport .cross-tbl'

async function clickRow (idx) {
  const g = await page.eval(`(()=>{
    const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
    const td=ts[${idx}].children[4]; const b=td.getBoundingClientRect()
    return {x:Math.round(b.x+b.width/2), y:Math.round(b.y+b.height/2)}
  })()`)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.x, y: g.y, button: 'left', clickCount: 1 })
  await sleep(600)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
  await sleep(600)
}
const read = (idx) => page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const t=ts[${idx}], cs=getComputedStyle(t)
  const cells=[...t.children].map(td=>{const c=getComputedStyle(td); return c.backgroundColor+'|'+(c.backgroundImage==='none'?'none':'grad')})
  return {cls:t.className, hover:t.matches(':hover'), trBg:cs.backgroundColor, rowBg:cs.getPropertyValue('--row-bg').trim(),
    uniq:[...new Set(cells)], n:cells.length}
})()`)

console.log('BUILD', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))
// 查看态：斑马行（第2行，index 1）与白行（第3行，index 2）各点一次
if (!EDIT) {
  await clickRow(1); console.log('斑马行点完移开:', JSON.stringify(await read(1)))
  await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v939-zebra-view.png')
  await clickRow(2); console.log('白行  点完移开:', JSON.stringify(await read(2)))
} else {
  await clickRow(2); console.log('编辑焦点行移开:', JSON.stringify(await read(2)))
  console.log('邻行(未选中)    :', JSON.stringify(await read(1)))
}
await br.close()
