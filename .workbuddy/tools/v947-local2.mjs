const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v947 补充验证：多位数 + 点别处（change 早于 click 的老坑）+ 全角数字
   ① 空格子敲 "12" ⇒ "12"（不是 "012"/"120"）
   ② 敲完立刻点**别的格子**（模拟真实"打完就走"）⇒ 值必须留住
   ③ 敲全角 "６" ⇒ 归一成半角 "6"（toHalfNum 的既有契约）
   ⚠️ 不点保存。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'http://127.0.0.1:8801'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 6000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const t=(j&&j.data&&j.data.token)||(j&&j.token); if(t) localStorage.setItem('hg_token',t); return !!t
})()`)
await page.goto(`${BASE}/?t=z${Date.now()}#/forecast`, 8000)
await sleep(6500)
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()==='改单');if(b)b.click();return !!b})()`)
await sleep(7000)

const click = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  await sleep(400)
}
const rectOf = (idx, filter) => page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&(${filter}))
  const el=ins[${idx}]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'})
  const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),r:el.dataset.r,c:el.dataset.c,before:el.value}
})()`)
const valAt = (r, c) => page.eval(`(()=>{const el=document.querySelector('input.cell-qty[data-r="${r}"][data-c="${c}"]');return el?el.value:null})()`)

/* ① 空格子敲 "12" */
const a = await rectOf(0, `x.value===''`)
await click(a.x, a.y)
await page.raw.send('Input.insertText', { text: '12' })
await sleep(400)
const a1 = await page.eval(`document.activeElement.value`)
console.log('① 空格子敲 12:', JSON.stringify({ 聚焦时: '', 敲完: a1 }), a1 === '12' ? '✅' : '❌')

/* ② 敲完立刻点别的格子（不按 Tab） */
const b = await rectOf(1, `x.value===''`)
await click(b.x, b.y)
await page.raw.send('Input.insertText', { text: '8' })
await sleep(250)                       // 故意短于 150ms 防抖之外一点点，制造"最后一键还没落值"的紧张感
await click(a.x, a.y + 40)             // 立刻点走（同一列下一行）
await sleep(700)
const a2 = await valAt(a.r, a.c), b2 = await valAt(b.r, b.c)
console.log('② 打完就点走:', JSON.stringify({ 刚才那格: a2, 后填那格: b2 }), a2 === '12' && b2 === '8' ? '✅ 值都留住' : '❌')

/* ③ 全角数字 */
const c = await rectOf(2, `x.value===''`)
await click(c.x, c.y)
await page.raw.send('Input.insertText', { text: '６' })
await sleep(400)
const c1 = await page.eval(`document.activeElement.value`)
await click(b.x, b.y + 40)
await sleep(600)
const c2 = await valAt(c.r, c.c)
console.log('③ 全角 ６:', JSON.stringify({ 打字中: c1, 失焦后: c2 }), c1 === '6' && c2 === '6' ? '✅ 归一为半角' : '❌')

console.log('页面报错:', page.errors.length ? page.errors.slice(0, 5) : '无')
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v947_local2.png')
await br.close()
