import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const EDIT = process.argv.includes('--edit')
const TAG = (DARK ? 'dark' : 'light') + (EDIT ? '-edit' : '')

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${DARK ? 'dark' : 'light'}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token)
  if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
await page.goto(`https://hergent.cn/?t=${TAG}#/forecast`, 9000)
await sleep(13000)

if (EDIT) {
  // 进改单态
  const ok = await page.eval(`(()=>{
    const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||''))
    if(b){b.click();return b.textContent.trim()} return null
  })()`)
  console.log('改单按钮:', ok)
  await sleep(6000)
}

const sel = EDIT ? '.cross-tbl.edit-tbl' : '.cross-viewport .cross-tbl'
const geo = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const b=t.getBoundingClientRect()
  const td=[...t.children].find(c=>c.offsetWidth>60)
  const cb=td.getBoundingClientRect()
  return {trY:Math.round(b.y),trH:Math.round(b.height), hx:Math.round(cb.x+cb.width/2), hy:Math.round(b.y+b.height/2), n:[...t.children].length}
})()`)
console.log('行:', JSON.stringify(geo))

await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.hx, y: geo.hy, button: 'none' })
await sleep(700)

// 逐格读背景色 + 逐格量"被高亮覆盖的像素高度"用 getClientRects
const dump = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const hov=getComputedStyle(document.documentElement).getPropertyValue('--row-hover').trim()
  const out=[]
  ;[...t.children].forEach((td,i)=>{
    const cs=getComputedStyle(td)
    const b=td.getBoundingClientRect()
    // 内部自带背景的子元素
    const kids=[...td.querySelectorAll('*')].map(k=>{const c=getComputedStyle(k);return (c.backgroundColor!=='rgba(0, 0, 0, 0)'&&c.backgroundColor!=='transparent')?k.className||k.tagName:null}).filter(Boolean)
    out.push({i, cls:(td.className||'').slice(0,40), bg:cs.backgroundColor, h:Math.round(b.height), ow:Math.round(b.width), bb:cs.borderBottomWidth+' '+cs.borderBottomColor, kids:kids.slice(0,3)})
  })
  return {hover:hov, cells:out}
})()`)
console.log('--row-hover =', dump.hover)
dump.cells.forEach(c => console.log(`  td[${c.i}] h=${c.h} w=${c.ow} bg=${c.bg} bb=${c.bb} kids=${JSON.stringify(c.kids)} cls=${c.cls}`))

// 视觉：把该行放大裁出来
const shot = await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/band-${TAG}.png`)
console.log('shot bytes', shot && shot.length)
console.log(JSON.stringify(geo))
await br.close()
