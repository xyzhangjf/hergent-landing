const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v926 线上复检：编辑态淡点占位 `·` 全部去掉
   ① 改单态全表扫 placeholder：`·` 必须 0 个（改前 cell-qty 4290 + cell-num + extra 全是 ·）
   ② 剩下的 placeholder 只能是有信息量的（列名提示 / 商品名 / 价格沿用）—— 列出来人工过一眼
   ③ 空格子「看起来是否真空」：value='' 且 placeholder=null ⇒ 屏幕上确实什么都没有
   ④ 录入链路没被碰：敲 7 显示 7、合计跟着变、失焦仍保留
   ⑤ v925 的 0 值口径不退化：聚焦敲 0 显示 0、失焦转空
   ⑥ 清空复原（不点保存，只在本机内存） */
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

/* ① 全表 placeholder 分布 */
console.log('① placeholder 分布 ' + JSON.stringify(await page.eval(`(function(){
  const all=[...document.querySelectorAll('.edit-grid-wrap input')]
  const s={输入框:all.length, 淡点占位:0, 其它占位:0, 占位样例:{}}
  all.forEach(el=>{
    const ph = el.getAttribute('placeholder')
    if(ph === null) return
    if((ph||'').trim() === '·' || (ph||'').trim() === '') s.淡点占位++
    else { s.其它占位++; s.占位样例[ph]=(s.占位样例[ph]||0)+1 }
  })
  return s
})()`)))

/* ② 空格的"真空"判据：value 为空 + 无 placeholder + 渲染宽度里没有内容 */
console.log('② 空格真空率 ' + JSON.stringify(await page.eval(`(function(){
  const all=[...document.querySelectorAll('.edit-grid-wrap input.cell-qty')]
  const empty=all.filter(el=>(el.value||'').trim()==='')
  const clean=empty.filter(el=>el.getAttribute('placeholder')===null)
  return {数量格:all.length, 空格:empty.length, 无占位:clean.length,
          说明:'空格 === 无占位 才算真干净（不等就是还有点点）'}
})()`)))

/* ③ 挑一个视口内的空格做录入实验 */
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
console.log('③ 目标空格 ' + JSON.stringify(target))

if (target) {
  const read = `(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    if(!el) return 'gone'
    const tr=el.closest('tr')
    const sum=tr?[...tr.querySelectorAll('td')].map(td=>td.className).findIndex(x=>/sum/.test(x)):-1
    return {显示:el.value, 占位:el.getAttribute('placeholder'), 聚焦:document.activeElement===el,
            合计: sum>=0 ? (tr.querySelectorAll('td')[sum].textContent||'').trim() : null}
  })()`

  console.log('④ 起始空态  ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 显示 "" + 占位 null）')

  await page.eval(`(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    el.focus(); el.value='7'; el.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`)
  await sleep(900)
  console.log('⑤ 敲 7 聚焦 ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 "7"，合计跟着变）')

  await page.eval(`(function(){const a=document.activeElement; if(a&&a.blur) a.blur(); return 1})()`)
  await sleep(700)
  console.log('⑥ 敲 7 失焦 ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 仍是 "7"，别被 v925 的 0 规则误伤）')

  await page.eval(`(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    el.focus(); el.value='0'; el.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`)
  await sleep(900)
  console.log('⑦ 敲 0 聚焦 ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 "0" + 聚焦 true）')

  await page.eval(`(function(){const a=document.activeElement; if(a&&a.blur) a.blur(); return 1})()`)
  await sleep(700)
  console.log('⑧ 敲 0 失焦 ⇒ ' + JSON.stringify(await page.eval(read)) + '  （要 显示 ""，v925 口径不退化）')

  await page.eval(`(function(){
    const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
    el.focus(); el.value=''; el.dispatchEvent(new Event('input',{bubbles:true})); el.blur(); return 1})()`)
  await sleep(700)
  console.log('⑨ 复原清空  ⇒ ' + JSON.stringify(await page.eval(read)))
}

await page.screenshot('/tmp/v926-live.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v926-live.png')
await br.close?.()
