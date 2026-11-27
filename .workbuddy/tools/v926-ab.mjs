const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v926 对比图：编辑态淡点占位 `·` 去掉前 / 去掉后（同页面 · 同视图 · 同缩放）
   改前怎么还原：当前 DOM 里 placeholder 已被删，但视觉是**同一套 CSS** 画的
   （`.cross-tbl .cell-input::placeholder{color:--t3;opacity:.4}`）。
   所以给空格补回 `placeholder="·"` 就与改前像素等价 —— 这是等价重建，不是画上去的假图。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(15000)

await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(7000)

/* 浮层是点「改单」后才挂上的（v926c 实测 .kbd-pop 860x524 @370,366 z1250）——
   必须在改单态里藏，否则命中 0、白遮住网格。 */
console.log('藏浮层 ' + JSON.stringify(await page.eval(`(function(){
  const els=[...document.querySelectorAll('.kbd-pop')]
  els.forEach(e=>{ e.style.setProperty('display','none','important') })
  return {命中:els.length}
})()`)))

/* 滚到第 1 行（有数字 + 大量空格混合的一段） */
await page.eval(`(function(){
  const vp=document.querySelector('.edit-grid-wrap'); if(vp) vp.scrollTop=0
  return 1})()`)
await sleep(800)

const CLIP = { x: 290, y: 272, width: 730, height: 430, scale: 2 }
console.log('裁剪 ' + JSON.stringify(CLIP))

/* ① 改后（真实状态） */
await page.screenshot('/tmp/v926-ab-after.png', { clip: { x: CLIP.x, y: CLIP.y, width: CLIP.width, height: CLIP.height, scale: CLIP.scale } })

/* ② 改前（等价重建：给空格补回 ·） */
console.log('补占位 ' + JSON.stringify(await page.eval(`(function(){
  let n=0
  document.querySelectorAll('.edit-grid-wrap input.cell-qty').forEach(el=>{
    if((el.value||'').trim()===''){ el.setAttribute('placeholder','·'); n++ }
  })
  return {补了:n}
})()`)))
await sleep(600)
await page.screenshot('/tmp/v926-ab-before.png', { clip: { x: CLIP.x, y: CLIP.y, width: CLIP.width, height: CLIP.height, scale: CLIP.scale } })

/* 复原（不留脏状态） */
await page.eval(`(function(){
  document.querySelectorAll('.edit-grid-wrap input.cell-qty').forEach(el=>el.removeAttribute('placeholder'))
  return 1})()`)

console.log('OK /tmp/v926-ab-before.png /tmp/v926-ab-after.png')
await br.close?.()
