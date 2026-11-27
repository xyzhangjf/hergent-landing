const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v947 验证（本地构建产物 + API 反代生产）：编辑态报单格「点进去敲 6 就是 6」
   两组用例：
     A. 空格子（无报单数据）—— 聚焦后必须**是空框**（不是 "0"），敲 6 ⇒ "6"，失焦仍 "6"
     B. 有值格 —— 聚焦后单击全选、敲 9 整体替换 ⇒ "9"（原有编辑逻辑不许被改坏）
   另测：敲 "0" 时不会被抹成空框（v925 的诉求），失焦后才变回空（0 不显示）。
   ⚠️ 全程不点「保存」，不写生产。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'http://127.0.0.1:8801'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 6000)
const tk = await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const t=(j&&j.data&&j.data.token)||(j&&j.token); if(t) localStorage.setItem('hg_token',t); return !!t
})()`)
console.log('登录:', tk ? '✅' : '❌')
await page.goto(`${BASE}/?t=x${Date.now()}#/forecast`, 8000)
await sleep(6500)
console.log('入口:', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))

await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()==='改单');if(b)b.click();return !!b})()`)
await sleep(7000)

const clickCell = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  await sleep(450)
}
const tab = async () => {
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await sleep(650)
}
const valAt = (r, c) => page.eval(`(()=>{const el=document.querySelector('input.cell-qty[data-r="${r}"][data-c="${c}"]');return el?el.value:null})()`)

/* ── A：空格子 ── */
const a = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&x.value==='')
  const el=ins[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),r:el.dataset.r,c:el.dataset.c}
})()`)
if (!a.ok) { console.log('❌ 找不到空格子'); await br.close(); process.exit(1) }
await clickCell(a.x, a.y)
const f0 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value,caret:el.selectionStart,selEnd:el.selectionEnd}})()`)
await page.raw.send('Input.insertText', { text: '6' })
await sleep(400)
const f1 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value}})()`)
await tab()
const f2 = await valAt(a.r, a.c)
console.log('A 空格子:', JSON.stringify({ 聚焦: f0, 敲6: f1, 失焦: f2 }),
  f0.value === '' && f0.caret === 0 && f1.value === '6' && f2 === '6' ? '✅ 空框 + 敲6得6' : '❌')

/* ── B：有值格（用 A 刚写进去的那个 6 当"有值"更省事，但为独立性另找一个原始有值格） ── */
const b = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&x.value!==''&&x.value!=='0')
  const el=ins[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),r:el.dataset.r,c:el.dataset.c,before:el.value}
})()`)
if (b.ok) {
  await clickCell(b.x, b.y)
  const g0 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value,caret:el.selectionStart,selEnd:el.selectionEnd}})()`)
  await page.raw.send('Input.insertText', { text: '9' })
  await sleep(350)
  const g1 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value}})()`)
  await tab()
  const g2 = await valAt(b.r, b.c)
  console.log('B 有值格:', JSON.stringify({ 原值: b.before, 聚焦: g0, 敲9: g1, 失焦: g2 }),
    g0.selEnd === String(b.before).length && g1.value === '9' && g2 === '9' ? '✅ 全选替换' : '❌')
} else console.log('B 有值格: 跳过（本页无原始非零报单格）')

/* ── C：敲 0 不被抹空，失焦后变回空（v925 行为不许回退） ── */
const c = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&x.value==='')
  const el=ins[3]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),r:el.dataset.r,c:el.dataset.c}
})()`)
if (c.ok) {
  await clickCell(c.x, c.y)
  await page.raw.send('Input.insertText', { text: '0' })
  await sleep(500)      // 超过 150ms 防抖，看会不会被显示层抹掉
  const h1 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value}})()`)
  await tab()
  const h2 = await valAt(c.r, c.c)
  console.log('C 敲0:', JSON.stringify({ 打字中: h1, 失焦后: h2 }),
    h1.value === '0' && h2 === '' ? '✅ 打字保留 / 失焦转空' : '❌')
}

/* ── D：Esc 放弃本格修改（缓冲要一起作废，屏幕不能还挂着敲过的字） ── */
const d = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&x.value!=='')
  const el=ins[ins.length-1]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),r:el.dataset.r,c:el.dataset.c,before:el.value}
})()`)
if (d.ok) {
  await clickCell(d.x, d.y)
  await page.raw.send('Input.insertText', { text: '77' })
  await sleep(300)
  const i1 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value}})()`)
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(700)
  const i2 = await valAt(d.r, d.c)
  console.log('D Esc:', JSON.stringify({ 原值: d.before, 敲77: i1, Esc后: i2 }), i2 === d.before ? '✅ 回到原值' : '❌ 屏幕与模型脱节')
}

console.log('页面报错:', page.errors.length ? page.errors.slice(0, 5) : '无')
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v947_local.png')
await br.close()
