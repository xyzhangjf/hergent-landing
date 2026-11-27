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
  const ok = await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||''));if(b){b.click();return b.textContent.trim()}return null})()`)
  console.log('改单按钮:', ok); await sleep(6000)
}
const sel = EDIT ? '.cross-tbl.edit-tbl' : '.cross-viewport .cross-tbl'

const geo = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const b=t.getBoundingClientRect()
  return {y:Math.round(b.y),h:Math.round(b.height),hx:Math.round(b.x+120),hy:Math.round(b.y+b.height/2)}
})()`)
// 悬停 + 隐藏文字（只留底色，便于像素测量）
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: geo.hx, y: geo.hy, button: 'none' })
await sleep(700)
const info = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[0]
  const r=t.getBoundingClientRect()
  const cells=[...t.children].map((td,i)=>{
    const b=td.getBoundingClientRect(); const cs=getComputedStyle(td)
    const kids=[...td.querySelectorAll('*')].map(k=>{const c=getComputedStyle(k);const kb=k.getBoundingClientRect();
      return {cls:(k.className&&k.className.baseVal!==undefined?k.className.baseVal:k.className||k.tagName)+'', bg:c.backgroundColor, pos:c.position, op:c.opacity, fil:c.filter, bf:c.backdropFilter||c.webkitBackdropFilter, mix:c.mixBlendMode, x:Math.round(kb.x),w:Math.round(kb.width),h:Math.round(kb.height)}})
    return {i, cls:(td.className||''), x:Math.round(b.x), w:Math.round(b.width), bg:cs.backgroundColor, op:cs.opacity, mix:cs.mixBlendMode, fil:cs.filter, kids}
  })
  const bgGap=getComputedStyle(document.querySelector('${sel}')).backgroundColor
  return {tblBg:bgGap, rowX:Math.round(r.x), rowW:Math.round(r.width), y:Math.round(r.y), h:Math.round(r.height), cells}
})()`)
console.log('表底色', info.tblBg, '行 x/w', info.rowX, info.rowW, 'y/h', info.y, info.h)
info.cells.forEach(c=>{
  const extra = c.op!=='1'||c.mix!=='normal'||c.fil!=='none' ? ` OP=${c.op} MIX=${c.mix} FIL=${c.fil}` : ''
  console.log(`  td[${c.i}] x=${c.x} w=${c.w} bg=${c.bg}${extra} cls=${c.cls}`)
  c.kids.forEach(k=>console.log(`      kid ${k.cls} bg=${k.bg} pos=${k.pos} op=${k.op} mix=${k.mix} fil=${k.fil} bf=${k.bf} box=${k.x},${k.w}x${k.h}`))
})
await page.eval(`(()=>{const s=document.createElement('style');s.id='hideText';s.textContent='*{color:transparent!important;text-shadow:none!important;-webkit-text-fill-color:transparent!important}';document.head.appendChild(s);return 1})()`)
await sleep(300)
await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/band-${TAG}-t.png`)
console.log('GEO', JSON.stringify(geo))
await br.close()
