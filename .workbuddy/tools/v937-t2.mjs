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
await page.goto(`https://hergent.cn/?t=t2${Date.now()}#/forecast`, 9000)
await sleep(13000)
const SEL = '.cross-viewport .cross-tbl'
const g = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const t=ts[1]; const b=t.getBoundingClientRect()
  return {hx:Math.round(b.x+900), hy:Math.round(b.y+b.height/2)}
})()`)
const read = () => page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const pick=(t)=>{
    const tds=[...t.children]
    const out=[]
    for (const td of tds){
      for (const el of td.querySelectorAll('span,b,small,em,i')){
        const c=getComputedStyle(el).color
        if(c==='rgb(106, 106, 112)'||c==='rgb(29, 29, 31)'){ out.push({c, txt:(el.textContent||'').trim().slice(0,12)}); if(out.length>=3) return out }
      }
    }
    return out
  }
  return {row1:pick(ts[1]), row2:pick(ts[2])}
})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(500)
console.log('未悬停:', JSON.stringify(await read()))
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.hx, y: g.hy, button: 'none' })
await sleep(600)
console.log('悬停 row1:', JSON.stringify(await read()))
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v937-light.png')
await br.close()
