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
await page.goto(`https://hergent.cn/?t=sel${Date.now()}#/forecast`, 9000)
await sleep(13000)
const SEL = '.cross-viewport .cross-tbl'
console.log('ROW HTML:', (await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)[1]
  return [...t.children].slice(0,3).map(td=>td.outerHTML.slice(0,500)).join('\\n---\\n')
})()`)).slice(0,1500))
console.log('TOKENS:', await page.eval(`(()=>{const s=getComputedStyle(document.documentElement);return ['--p','--p-bg','--bg2'].map(x=>x+'='+s.getPropertyValue(x).trim()).join(' ')})()`))
await br.close()
