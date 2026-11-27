import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const MODE = process.argv.includes('--dark') ? 'dark' : 'light'
const EDIT = process.argv.includes('--edit')
const TAG = MODE + (EDIT ? '-edit' : '')

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${MODE}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=${TAG}#/forecast`, 9000)
await sleep(13000)
if (EDIT) {
  await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||'')); if(b) b.click(); return 1})()`)
  await sleep(6500)
}
const sel = EDIT ? '.cross-tbl.edit-tbl' : '.cross-viewport .cross-tbl'
const geo = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const b=t.getBoundingClientRect()
  return {y:Math.round(b.y),h:Math.round(b.height),hx:Math.round(b.x+${process.argv.includes('--left') ? 120 : 900}),hy:Math.round(b.y+b.height/2)}
})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.hx, y: geo.hy, button: 'none' })
await sleep(800)
const r = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const cells=[...t.children].map(td=>{const c=getComputedStyle(td);return {bg:c.backgroundColor,bgi:c.backgroundImage}})
  const bgs=[...new Set(cells.map(c=>c.bg))]
  const bgis=[...new Set(cells.map(c=>c.bgi==='none'?'none':'grad'))]
  const hov=getComputedStyle(document.documentElement).getPropertyValue('--row-hover').trim()
  const H=t.offsetHeight
  // 非悬停行（第 3 行）列纹仍在？= 回归判据
  const t3=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[2]
  const striped=[...t3.children].filter(td=>getComputedStyle(td).backgroundImage!=='none').length
  return {hovered:t.matches(':hover'), hov, distinctBg:bgs, distinctBgi:bgis, n:cells.length, rowH:H,
    bgList:cells.map(c=>c.bg), stripedOnOther:striped, otherCols:t3.children.length}
})()`)
console.log(`[${TAG}] hovered=${r.hovered} --row-hover=${r.hov}`)
console.log(`  列数=${r.n} 行高=${r.rowH}  本行不同底色数=${r.distinctBg.length}  ${JSON.stringify(r.distinctBg)}`)
console.log(`  本行 background-image 种类=${JSON.stringify(r.distinctBgi)}`)
console.log(`  非悬停行（第3行）仍有列纹的格子数=${r.stripedOnOther}/${r.otherCols}`)
if (r.distinctBg.length !== 1) console.log('  ⚠️ 本行底色不唯一：', JSON.stringify(r.bgList))
await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v936-${TAG}.png`)
console.log('GEO', JSON.stringify(geo))
await br.close()
