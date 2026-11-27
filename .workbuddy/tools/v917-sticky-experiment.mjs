const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v917 实验：把合计行搬进滚动容器并 `sticky bottom` ⇒ 滚动条会不会真的落到合计行下方？
   两种方案各量一次 + 截图，供拍板：
     A. 合计行 sticky 吸底（进容器内）
     B. 现状（合计行在容器外）
   只操作 DOM 克隆体，不碰 Vue 真节点、不改仓库。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v917'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); if(vp) vp.scrollTop=0; return 1})()`)
await sleep(500)

/* 现状截图 */
await page.screenshot(`${OUT}-B-now.png`, { clip: { x: 285, y: 240, width: 1300, height: 700, scale: 1 } })
console.log('已截 B（现状）')

/* 方案 A：克隆合计行塞进容器，sticky 吸底；真合计行隐藏 */
const applyA = await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'); const pin=document.querySelector('.pin')
  if(!vp||!pin) return {err:'missing'}
  document.getElementById('pin-clone')?.remove()
  const c=pin.cloneNode(true); c.id='pin-clone'
  c.style.cssText='position:sticky;bottom:0;left:0;z-index:6;margin-top:0;padding-top:6px;'
    +'background:var(--bg,#fff);box-shadow:0 -1px 0 var(--bd,#e5e7eb);'
  vp.appendChild(c)
  pin.style.visibility='hidden'
  return {ok:true, 克隆宽: Math.round(c.getBoundingClientRect().width), 容器内容宽: vp.clientWidth}
})()`)
console.log('应用 A:', JSON.stringify(applyA))
await sleep(600)

const geomA = await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'); const c=document.getElementById('pin-clone')
  const r=vp.getBoundingClientRect(), cr=c.getBoundingClientRect()
  const sbH=vp.offsetHeight-vp.clientHeight
  const sbTop=Math.round(r.bottom-sbH)
  return {容器底:Math.round(r.bottom), 滚动条占:[sbTop, Math.round(r.bottom)], 滚动条高:sbH,
          合计行占:[Math.round(cr.top), Math.round(cr.bottom)], 合计行在滚动条下方: cr.top >= sbTop,
          合计行底与容器底之差: Math.round(r.bottom-cr.bottom)}
})()`)
console.log('A 几何:', JSON.stringify(geomA, null, 1))

/* 横向滚到中间，看合计行是否跟着跑（应粘住不动） */
const scrolled = await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'); vp.scrollLeft=700; vp.scrollTop=300
  const c=document.getElementById('pin-clone'); const cr=c.getBoundingClientRect()
  return {scrollLeft:vp.scrollLeft, scrollTop:vp.scrollTop, 合计行左:Math.round(cr.left), 容器左:Math.round(vp.getBoundingClientRect().left)}
})()`)
console.log('横滚+纵滚后:', JSON.stringify(scrolled))
await sleep(700)
await page.screenshot(`${OUT}-A-sticky.png`, { clip: { x: 285, y: 240, width: 1300, height: 700, scale: 1 } })
console.log('已截 A（吸底）')

/* 滚到最底，看合计行是否遮住最后一行 */
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); vp.scrollTop=99999; return vp.scrollTop})()`)
await sleep(700)
const atBottom = await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'); const c=document.getElementById('pin-clone')
  const rows=[...vp.querySelectorAll('tbody tr')]
  const last=rows[rows.length-1]; const lr=last?last.getBoundingClientRect():null; const cr=c.getBoundingClientRect()
  return {最后一行底:lr?Math.round(lr.bottom):null, 合计行顶:Math.round(cr.top),
          遮挡像素: lr?Math.round(lr.bottom-cr.top):null}
})()`)
console.log('滚到最底:', JSON.stringify(atBottom))
await page.screenshot(`${OUT}-A-bottom.png`, { clip: { x: 285, y: 240, width: 1300, height: 700, scale: 1 } })

await br.close?.()
process.exit(0)
