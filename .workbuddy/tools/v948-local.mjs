const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v948 验证（本地构建产物 + API 反代生产）：
   ① td 内数字框：**真实点击**后全选（合成 DOM；程序性 focus() 在 CDP 下不派发 focus 事件，
      所以必须走鼠标点击 —— 这一点已在 v948-evt2 里取证）
   ② 排除生效：.cross-tbl 内的数字框不被全局规则强制全选
   ③ 弹窗/搜索框不受影响：td 之外的数字框不全选
   ④ 预报网格回归：空格敲 6 仍是 6（v947 不许回退）
   ⑤ 客户列改名：点得进去 + 敲字后在表体重渲染时不被抹
   ⑥ 下单日规则列：编辑中触发表体重渲染，敲的字不被抹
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
await page.goto(`${BASE}/?t=v${Date.now()}#/forecast`, 8000)
await sleep(6500)
console.log('入口:', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))

const click = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  await sleep(420)
}

/* ── ①②③ 合成 DOM，用真实点击 ── */
await page.eval(`(()=>{
  const mk=(cls,id)=>{const h=document.createElement('div');if(cls)h.className=cls
    h.style.cssText='position:fixed;left:20px;top:20px;z-index:99999;background:#fff;padding:8px;border:1px solid #ccc'
    h.innerHTML='<table><tbody><tr><td><input id="'+id+'" inputmode="numeric" value="12" style="width:120px;height:26px"></td></tr></tbody></table>'
    document.body.appendChild(h);return h}
  const a=mk('','syn-plain'); a.style.top='20px'
  const b=mk('cross-tbl','syn-cross'); b.style.top='90px'
  const d=document.createElement('div')
  d.style.cssText='position:fixed;left:20px;top:160px;z-index:99999;background:#fff;padding:8px'
  d.innerHTML='<input id="syn-out" inputmode="numeric" value="34" style="width:120px;height:26px">'
  document.body.appendChild(d)
  return 1
})()`)
const boxOf = id => page.eval(`(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`)
const selOf = id => page.eval(`(()=>{const el=document.getElementById('${id}');return {value:el.value,s:el.selectionStart,e:el.selectionEnd,len:String(el.value).length,active:document.activeElement.id}})()`)

for (const [id, label, wantFull] of [['syn-plain', '① td 数字框', true], ['syn-cross', '② .cross-tbl 内', false], ['syn-out', '③ td 之外', false]]) {
  const b = await boxOf(id)
  await click(b.x, b.y)
  const s = await selOf(id)
  const full = s.s === 0 && s.e === s.len && s.len > 0
  const pass = wantFull ? full : !full
  console.log(`${label}: ${JSON.stringify(s)} ${pass ? (wantFull ? '✅ 全选' : '✅ 未全选（符合预期）') : '❌'}`)
}
await page.eval(`document.querySelectorAll('[id^=syn-]').forEach(x=>{const w=x.closest('div');if(w)w.remove()})`)

/* ── 进入改单态 ── */
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()==='改单');if(b)b.click();return !!b})()`)
await sleep(7000)

/* ── ④ 预报网格回归 ── */
const a = await page.eval(`(()=>{
  const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0&&x.value==='')
  const el=ins[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),r:el.dataset.r,c:el.dataset.c}
})()`)
await click(a.x, a.y)
const f0 = await page.eval(`(()=>{const el=document.activeElement;return {value:el.value,s:el.selectionStart}})()`)
await page.raw.send('Input.insertText', { text: '6' })
await sleep(350)
const f1 = await page.eval(`document.activeElement.value`)
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
await sleep(600)
const f2 = await page.eval(`(()=>{const el=document.querySelector('input.cell-qty[data-r="${a.r}"][data-c="${a.c}"]');return el?el.value:null})()`)
console.log('④ 预报空格敲6:', JSON.stringify({ 聚焦: f0, 敲6: f1, 失焦: f2 }), f0.value === '' && f1 === '6' && f2 === '6' ? '✅ 未回退' : '❌')

/* ── ⑤ 客户列改名：点得进去 + 重渲染不抹字 ── */
const ci = await page.eval(`(()=>{
  const el=document.querySelector('th .cell-cust'); if(!el) return {ok:false}
  el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),old:el.value}
})()`)
if (!ci.ok) console.log('⑤ 找不到客户列改名框')
else {
  await click(ci.x, ci.y)
  const act = await page.eval(`({tag:document.activeElement.tagName, cls:document.activeElement.className||''})`)
  await page.raw.send('Input.insertText', { text: '测' })
  await sleep(250)
  const t1 = await page.eval(`document.querySelector('th .cell-cust').value`)
  /* 在数字格里敲一下 —— 150ms 防抖落值会触发重渲染（正是"编辑中被抹"的触发条件） */
  const o = await page.eval(`(()=>{
    const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0)
    const el=ins[1]; if(!el) return {ok:false}
    const r=el.getBoundingClientRect(); return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
  })()`)
  if (o.ok) { await click(o.x, o.y); await page.raw.send('Input.insertText', { text: '3' }) }
  await sleep(700)
  const t2 = await page.eval(`document.querySelector('th .cell-cust').value`)
  const canFocus = act.tag === 'INPUT' && String(act.cls).includes('cell-cust')
  console.log('⑤ 改名框:', JSON.stringify({ 点进去: canFocus, 原名: ci.old, 敲后: t1, 重渲染后: t2 }),
    canFocus && t2 === t1 && t1 !== ci.old ? '✅ 可聚焦 + 字还在' : (canFocus ? '❌ 字被抹' : '❌ 点不进（焦点被抢）'))
  /* 还原：Esc 语义（不改名）—— 直接把 DOM 恢复并失焦，buffer 随之作废 */
  await page.eval(`(()=>{const el=document.querySelector('th .cell-cust'); if(el){el.value=${JSON.stringify(ci.old)}; el.dispatchEvent(new Event('blur'));} return 1})()`)
}

/* ── ⑥ 下单日规则列：编辑中触发重渲染不抹字 ── */
const rt = await page.eval(`(()=>{
  const el=document.querySelector('input.cell-wide[data-c]'); if(!el) return {ok:false}
  el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),old:el.value, c:el.dataset.c}
})()`)
if (!rt.ok) console.log('⑥ 找不到规则列输入框')
else {
  await click(rt.x, rt.y)
  await page.raw.send('Input.insertText', { text: '双号' })
  await sleep(250)
  const r1 = await page.eval(`document.activeElement.value`)
  const o2 = await page.eval(`(()=>{
    const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0)
    const el=ins[2]; if(!el) return {ok:false}
    const r=el.getBoundingClientRect(); return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
  })()`)
  if (o2.ok) { await click(o2.x, o2.y); await page.raw.send('Input.insertText', { text: '5' }) }
  await sleep(700)
  const r2 = await page.eval(`document.querySelector('input.cell-wide[data-c="${rt.c}"]').value`)
  console.log('⑥ 规则列:', JSON.stringify({ 原值: rt.old, 敲后: r1, 重渲染后: r2 }),
    r2 === r1 && r1 !== rt.old ? '✅ 字还在' : '❌ 被抹回旧值')
}

console.log('页面报错:', page.errors.length ? page.errors.slice(0, 5) : '无')
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v948_local.png')
await br.close()
