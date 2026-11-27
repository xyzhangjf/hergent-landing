import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const TAG = DARK ? 'dark' : 'light'
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${TAG}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=${TAG}#/forecast`, 9000)
await sleep(13000)
const geo = await page.eval(`(()=>{const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[0];const b=t.getBoundingClientRect();return {hx:Math.round(b.x+120),hy:Math.round(b.y+b.height/2),y:Math.round(b.y)}})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.hx, y: geo.hy, button: 'none' })
await sleep(700)
const res = await page.eval(`(()=>{
  const pts=[[300,${geo.y}+6],[400,${geo.y}+6],[700,${geo.y}+6],[850,${geo.y}+6],[1000,${geo.y}+6],[1300,${geo.y}+6]]
  const out=[]
  for(const [x,y] of pts){
    const els=document.elementsFromPoint(x,y).slice(0,7).map(e=>{
      const cs=getComputedStyle(e)
      const pe=k=>{const s=getComputedStyle(e,k);return s.backgroundColor+'/'+(s.backgroundImage||'none').slice(0,40)}
      return {tag:e.tagName, cls:(typeof e.className==='string'?e.className:'svg').slice(0,38),
        bg:cs.backgroundColor, bgi:(cs.backgroundImage||'none').slice(0,50),
        tf:cs.transform, wc:cs.willChange, cn:cs.contain, iso:cs.isolation, zo:cs.zoom, op:cs.opacity, mix:cs.mixBlendMode,
        before:pe('::before'), after:pe('::after'), z:cs.zIndex, pos:cs.position}
    })
    out.push({x,els})
  }
  return out
})()`)
for (const p of res) {
  console.log(`\n=== x=${p.x}`)
  p.els.forEach(e => console.log(`  ${e.tag}.${e.cls} bg=${e.bg} bgi=${e.bgi} tf=${e.tf} wc=${e.wc} cn=${e.cn} iso=${e.iso} op=${e.op} mix=${e.mix} pos=${e.pos} z=${e.z} ::before=${e.before} ::after=${e.after}`))
}
await br.close()
