const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v917 线上复检：合计条搬进滚动容器吸底
   ① 滚动条是否真的落到合计条**下方**；
   ② 横滚 0 / 700 / 最右，表头与合计格列位是否对齐（含冻结的序号/商品名两列）；
   ③ 滚到最底，最后一行是否被合计条压住（垫片是否够高）；
   ④ 改单态同结构；⑤ 全屏态；⑥ 缩放 130% 后仍对齐。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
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

const CORE = `(function(tag){
  const vp=document.querySelector('.cross-viewport')||document.querySelector('.edit-grid-wrap')
  const bar=document.querySelector('.col-total-bar')
  const pad=document.querySelector('.foot-pad')
  if(!vp||!bar) return {tag, err:'missing', vp:!!vp, bar:!!bar}
  const r=vp.getBoundingClientRect(), b=bar.getBoundingClientRect()
  const sbH=vp.offsetHeight-vp.clientHeight
  const sbTop=Math.round(r.bottom-sbH)
  return {
    tag,
    容器底: Math.round(r.bottom), 滚动条顶: sbTop, 滚动条高: sbH,
    合计条: [Math.round(b.top), Math.round(b.bottom)],
    滚动条在合计条下方: b.bottom <= sbTop + 1.5,
    合计条在容器内: vp.contains(bar),
    合计条宽: Math.round(b.width), 表体表宽: Math.round((vp.querySelector('table')||{getBoundingClientRect:()=>({width:0})}).getBoundingClientRect().width),
    垫片高: pad ? Math.round(pad.getBoundingClientRect().height) : null,
    footH变量: vp.style.getPropertyValue('--foot-h') || '(空)',
    barSticky: getComputedStyle(bar).position,
    barBottom: getComputedStyle(bar).bottom
  }
})`

const ALIGN = `(function(sl){
  const vp=document.querySelector('.cross-viewport')||document.querySelector('.edit-grid-wrap')
  vp.scrollLeft=sl
  const ths=[...vp.querySelectorAll('thead th')].filter(t=>t.getBoundingClientRect().width>1)
  const bar=document.querySelector('.col-total-bar')
  const tds=[...bar.querySelectorAll('tbody td')].filter(t=>t.getBoundingClientRect().width>1)
  const bad=[]
  const n=Math.min(ths.length,tds.length)
  for(let i=0;i<n;i++){
    const a=ths[i].getBoundingClientRect(), c=tds[i].getBoundingClientRect()
    const d=Math.round(c.left-a.left)
    if(Math.abs(d)>2) bad.push({i, 列:(ths[i].textContent||'').trim().slice(0,7), 差:d})
  }
  return {scrollLeft:Math.round(vp.scrollLeft), 比对数:n, 错位:bad.length, 样例:bad.slice(0,4)}
})`

console.log('===== ① 查看态结构 =====')
console.log(JSON.stringify(await page.eval(`${CORE}('view')`), null, 1))

for (const sl of [0, 700, 99999]) {
  console.log(`对齐 sl=${sl}:`, JSON.stringify(await page.eval(`${ALIGN}(${sl})`)))
  await sleep(400)
}

await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); vp.scrollLeft=0; vp.scrollTop=99999; return 1})()`)
await sleep(800)
const bottom = await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
  /* ⚠️ 合计条自己也在滚动容器内，它的 tr 会被一起选中 ⇒ 必须先排除 .col-total-bar 内的行 */
  const rows=[...vp.querySelectorAll('tbody tr')]
    .filter(t=>!t.closest('.col-total-bar'))
    .filter(t=>t.getBoundingClientRect().height>1 && !t.classList.contains('vs-spacer'))
  const last=rows[rows.length-1]
  const lr=last.getBoundingClientRect(), br=bar.getBoundingClientRect()
  const pad=document.querySelector('.foot-pad')
  return {最后一行底:Math.round(lr.bottom), 合计条顶:Math.round(br.top),
          遮挡像素:Math.round(lr.bottom-br.top), 垫片高:pad?Math.round(pad.getBoundingClientRect().height):null}
})()`)
console.log('\n③ 滚到最底:', JSON.stringify(bottom))

// ⓘ 口径说明浮层是否被容器裁掉
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); vp.scrollTop=99999; const q=document.querySelector('.col-total-bar .caliber-q'); if(q) q.click(); return !!q})()`)
await sleep(700)
const pop = await page.eval(`(function(){
  const p=document.querySelector('.caliber-pop'); const vp=document.querySelector('.cross-viewport')
  if(!p) return {有浮层:false}
  const pr=p.getBoundingClientRect(), vr=vp.getBoundingClientRect()
  return {有浮层:true, 浮层:[Math.round(pr.top),Math.round(pr.bottom)], 容器:[Math.round(vr.top),Math.round(vr.bottom)],
          完全在容器内: pr.top>=vr.top && pr.bottom<=vr.bottom}
})()`)
console.log('口径浮层:', JSON.stringify(pop))
await page.eval(`(function(){document.querySelectorAll('.caliber-pop').forEach(e=>e.remove()); return 1})()`)

// 缩放 130% 后再对齐
await page.eval(`(function(){
  const sel=document.querySelector('.grid-zoom select, select.zoom'); const b=[...document.querySelectorAll('button')].filter(x=>/130/.test(x.textContent||''))
  if(b.length){b[0].click(); return 'btn'}
  if(sel){const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set; set.call(sel,'130'); sel.dispatchEvent(new Event('change',{bubbles:true})); return 'select'}
  return 'none'})()`)
await sleep(2500)
console.log('\n⑥ 缩放后:', JSON.stringify(await page.eval(`${CORE}('zoom')`)))
console.log('缩放后对齐 sl=700:', JSON.stringify(await page.eval(`${ALIGN}(700)`)))
await page.eval(`(function(){const b=[...document.querySelectorAll('button')].filter(x=>/100%/.test(x.textContent||'')); if(b.length)b[0].click(); return 1})()`)
await sleep(1200)

// 改单态
await page.eval(`(function(){const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return !!b})()`)
await sleep(5000)
console.log('\n===== ④ 改单态 =====')
console.log(JSON.stringify(await page.eval(`${CORE}('edit')`), null, 1))
console.log('改单态对齐 sl=700:', JSON.stringify(await page.eval(`${ALIGN}(700)`)))
console.log('改单态对齐 sl=最右:', JSON.stringify(await page.eval(`${ALIGN}(99999)`)))

await br.close?.()
process.exit(0)
