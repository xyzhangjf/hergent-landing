const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v925 线上复检：编辑态报单格 0 值不显示
   ① 进改单后统计 input.cell-qty 的 value 分布（改前 4000 个 "0"）
   ② 正在编辑的格子敲 0：必须仍显示 0（否则用户以为没输进去）
   ③ 失焦后：0 必须变空（这才是"这格没报单"）
   ④ 录入非 0 值：必须照常显示、合计列跟着变（证明录入链路没被动） */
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
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(7000)

console.log('环境 ' + JSON.stringify(await page.eval(`(function(){
  return {入口:[...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]}
})()`)))

const dist = `(function(){
  const all=[...document.querySelectorAll('.edit-grid-wrap input.cell-qty')]
  const s={总数:all.length, 文本0:0, 空:0, 其它:0, 样例:[]}
  all.forEach(el=>{
    const t=(el.value||'').trim()
    if(t==='0') s.文本0++
    else if(t==='') s.空++
    else { s.其它++; if(s.样例.length<8) s.样例.push(t) }
  })
  return s
})()`
console.log('① 改单态 value 分布 ' + JSON.stringify(await page.eval(dist)))

/* ② 找一个当前为空、且在视口内的报单格 */
const target = await page.eval(`(function(){
  const all=[...document.querySelectorAll('.edit-grid-wrap input.cell-qty')]
  for(const el of all){
    if((el.value||'').trim()!=='') continue
    const r=el.getBoundingClientRect()
    if(r.top<260||r.bottom>860||r.left<300||r.right>1400) continue
    return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2),
            r:el.dataset.r, c:el.dataset.c}
  }
  return null
})()`)
console.log('② 目标空格 ' + JSON.stringify(target))

if (target) {
  const read = `(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    if(!el) return 'gone'
    const tr=el.closest('tr')
    const sum=tr?[...tr.querySelectorAll('td')].map(td=>td.className).findIndex(x=>/sum/.test(x)):-1
    return {显示:el.value, 聚焦:document.activeElement===el,
            合计: sum>=0 ? (tr.querySelectorAll('td')[sum].textContent||'').trim() : null}
  })()`

  /* 聚焦 + 敲 0（走真实 input 事件链：onQtyCellInput → numInput → 防抖写 qtyByUnit） */
  await page.eval(`(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    el.focus(); el.value='0'; el.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`)
  await sleep(900)
  console.log('③ 聚焦中敲 0 ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 "0" + 聚焦 true）')

  /* 失焦：点表头空白 */
  /* 真实失焦：blur 当前格（触发 @blur → focusUi=-1）。
     ⚠️ 别用 `thead th.click()`：th 不可聚焦，点它 input 根本不会 blur（上一版据此误判）。 */
  await page.eval(`(function(){const a=document.activeElement; if(a&&a.blur) a.blur(); return 1})()`)
  await sleep(700)
  console.log('④ 失焦后    ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 显示 ""）')

  /* 录入非 0：照常显示 */
  await page.eval(`(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    el.focus(); el.value='7'; el.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`)
  await sleep(900)
  console.log('⑤ 敲 7      ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 "7"，合计列跟着变）')

  /* 复原：清空这一格，别留脏数据（不点保存就只在本机内存里） */
  await page.eval(`(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    el.focus(); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true})); el.blur(); return 1})()`)
  await sleep(700)
  console.log('⑥ 复原清空  ⇒ ' + JSON.stringify(await page.eval(read)))
}

await page.screenshot('/tmp/v925-live.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v925-live.png')
await br.close?.()
