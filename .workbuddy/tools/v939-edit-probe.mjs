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
await page.goto(`https://hergent.cn/?t=ed${Date.now()}#/forecast`, 9000)
await sleep(13000)
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||'')); if(b) b.click(); return 1})()`)
await sleep(6500)
const SEL = '.cross-tbl.edit-tbl'
console.log('ROW TDs:', await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)[2]
  return [...t.children].slice(0,10).map((td,i)=>({i,cls:td.className,txt:(td.textContent||'').trim().slice(0,14),
    hasInput:!!td.querySelector('input'), w:Math.round(td.getBoundingClientRect().width)}))
})()`))
for (const ci of [1,2,3,4,5,6]) {
  const g = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)[2]
    const td=t.children[${ci}], b=td.getBoundingClientRect()
    return {x:Math.round(b.x+b.width/2), y:Math.round(b.y+b.height/2)}
  })()`)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.x, y: g.y, button: 'left', clickCount: 1 })
  await sleep(350)
  const r = await page.eval(`(()=>{
    const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
    return {cls:ts[2].className, bg:getComputedStyle(ts[2]).backgroundColor,
      tdCls:ts[2].children[${ci}].className, active:document.querySelectorAll('${SEL} td.cell-active').length,
      curRows:document.querySelectorAll('${SEL} tr.cur-row-hd').length}
  })()`)
  console.log('click td'+ci, JSON.stringify(r))
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
  await sleep(200)
}
await br.close()
