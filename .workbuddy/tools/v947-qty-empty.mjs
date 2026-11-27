const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v947 取证：编辑态「空格子点进去敲 6」到底变成了什么
   背景（用户 2026-11-16 报障）：本期预报网格编辑态，没有报单数据的格子点进去，
   敲 6 会变成 60。怀疑 v925 的 `qtyCellDisplay(..., focused)` 在聚焦瞬间把 '' 改成 "0"，
   Vue 回写 DOM 值时把光标挤到 0 位 / 末尾 ⇒ 键入被拼在 0 前后。
   本探针只读 + 模拟真实鼠标点击与按键，不保存任何东西（不点「保存」）。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
await page.goto(`https://hergent.cn/?t=x${Date.now()}#/forecast`, 9000)
await sleep(7000)

// 进入改单态
const enter = await page.eval(`(()=>{
  const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()==='改单')
  if(!b)return false; b.click(); return true
})()`)
console.log('进入改单:', enter ? '✅' : '❌')
await sleep(6000)

// 找一个空格子（value === ''），取它的坐标
const target = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0)
  const empty=ins.filter(x=>x.value==='')
  const el=empty[0]
  if(!el) return {ok:false,total:ins.length,empty:0}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true,total:ins.length,empty:empty.length,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),
          r:el.dataset.r,c:el.dataset.c}
})()`)
console.log('空格子统计:', JSON.stringify(target))
if (!target.ok) { console.log('没有空格子，改用有值的格子做对照'); }

const px = target.x, py = target.y
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 })
await sleep(500)
console.log('聚焦后（还没打字）:', JSON.stringify(await page.eval(`(()=>{
  const el=document.activeElement
  return {tag:el.tagName, cls:el.className, value:el.value, caret:el.selectionStart, selEnd:el.selectionEnd}
})()`)))

// 敲一个 6（只用 insertText 一次：keyDown(text)+char 会插两遍，上一版因此看到 660）
await page.raw.send('Input.insertText', { text: '6' })
await sleep(400)
console.log('敲 6 之后:', JSON.stringify(await page.eval(`(()=>{const el=document.activeElement;return {value:el.value,caret:el.selectionStart}})()`)))

// 失焦（按 Tab 等价于 change + blur）
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
await sleep(700)
console.log('失焦后该格:', JSON.stringify(await page.eval(`(()=>{
  const el=document.querySelector('input.cell-qty[data-r="${target.r}"][data-c="${target.c}"]')
  return el?{value:el.value}:null
})()`)))

// ── 对照：本来就有报单数字的格子，点进去敲 9 应当整体替换（导航态单击全选）──
const filled = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&x.value!==''&&x.value!=='0')
  const el=ins[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true, before:el.value, x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), r:el.dataset.r, c:el.dataset.c}
})()`)
if (filled.ok) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: filled.x, y: filled.y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: filled.x, y: filled.y, button: 'left', clickCount: 1 })
  await sleep(400)
  const f1 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value,caret:el.selectionStart,selEnd:el.selectionEnd}})()`)
  await page.raw.send('Input.insertText', { text: '9' })
  await sleep(300)
  const f2 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value}})()`)
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await sleep(600)
  const f3 = await page.eval(`(()=>{const el=document.querySelector('input.cell-qty[data-r="${filled.r}"][data-c="${filled.c}"]');return el?el.value:null})()`)
  console.log('有值格对照:', JSON.stringify({ before: filled.before, focus: f1, typed9: f2, afterBlur: f3 }))
} else console.log('有值格对照: 本页没有非零报单格，跳过')

console.log('页面报错:', page.errors.length ? page.errors.slice(0, 4) : '无')
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v947_qty.png')
await br.close()
