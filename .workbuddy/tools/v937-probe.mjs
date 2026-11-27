import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const EDIT = process.argv.includes('--edit')
const THEME = process.argv.includes('--dark') ? 'dark' : 'light'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=hx${THEME}${Date.now()}#/forecast`, 9000)
await sleep(13000)
if (EDIT) {
  await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||'')); if(b) b.click(); return 1})()`)
  await sleep(6500)
}

// 线上产物标识
const build = await page.eval(`(()=>{
  const s=[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x))
  return {scripts:s, hasToken:getComputedStyle(document.documentElement).getPropertyValue('--row-hover').trim()}
})()`)
console.log('BUILD', JSON.stringify(build))

const sel = EDIT ? '.cross-tbl.edit-tbl' : '.cross-viewport .cross-tbl'
const rows = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)
  return ts.slice(0,6).map((t,i)=>{const b=t.getBoundingClientRect()
    return {i, y:Math.round(b.y), h:Math.round(b.height), cls:t.className, hx:Math.round(b.x+900), hy:Math.round(b.y+b.height/2)}})
})()`)

for (const row of rows) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: row.hx, y: row.hy, button: 'none' })
  await sleep(450)
  const r = await page.eval(`(()=>{
    const ts=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)
    const t=ts[${row.i}]
    const cs=getComputedStyle(t)
    const cells=[...t.children].map(td=>{const c=getComputedStyle(td);return c.backgroundColor})
    const uniq=[...new Set(cells)]
    return {cls:t.className, hov:t.matches(':hover'), trBg:cs.backgroundColor,
      rowBg:cs.getPropertyValue('--row-bg').trim(),
      uniq, mid:cells[Math.floor(cells.length/2)], seq:cells[0], frozen:cells[1]}
  })()`)
  console.log(`row${row.i} cls=${r.cls||'(none)'} hover=${r.hov} trBg=${r.trBg} --row-bg=${r.rowBg} 底色种类=${r.uniq.length} ${JSON.stringify(r.uniq.slice(0,4))}`)
}

// 移开鼠标再回来，测第二次
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 120, button: 'none' })
await sleep(600)
const after = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  return {trBg:getComputedStyle(t).backgroundColor, rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim()}
})()`)
console.log('移开后 row0:', JSON.stringify(after))

await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rows[0].hx, y: rows[0].hy, button: 'none' })
await sleep(600)
const again = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const cells=[...t.children].map(td=>getComputedStyle(td).backgroundColor)
  return {trBg:getComputedStyle(t).backgroundColor, rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), uniq:[...new Set(cells)]}
})()`)
console.log('再悬停 row0:', JSON.stringify(again))
await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v937-${THEME}.png`)
await br.close()
