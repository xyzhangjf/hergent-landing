const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v948 验证「到货周期 / 下单日」两列的原串缓冲（本地构建 + API 反代生产）
   这两列**默认被关掉**（vis=false，hideable），线上正常使用时看不到，
   所以临时把 vis 打开 → 验 → 再恢复原值（只动 localStorage，不推送云端）。
   ① 到货周期：敲 "+3天" → 别处触发重渲染 → 字还在 → 失焦收敛成 "3"
   ② 下单日：敲 "双号" → 别处触发重渲染 → 字还在 → 失焦后显示标准写法
   ③ 空格子：聚焦是空框，敲 6 得 6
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
await page.goto(`${BASE}/?t=b${Date.now()}#/forecast`, 8000)
await sleep(6500)

const backup = await page.eval(`localStorage.getItem('forecast_cols_v1')`)
const openCols = await page.eval(`(()=>{
  const raw=JSON.parse(localStorage.getItem('forecast_cols_v1')||'{}')
  raw.vis=raw.vis||{}; raw.vis.arrival_lead_days=true; raw.vis.order_days=true
  localStorage.setItem('forecast_cols_v1', JSON.stringify(raw))
  return raw.vis
})()`)
console.log('临时打开两列:', JSON.stringify({ lead: openCols.arrival_lead_days, order: openCols.order_days }))
/* 云端列配置**优先于本地**（syncFromCloud），所以要把这一次请求掐掉，
   否则刚改的 localStorage 会被云端那份（两列=false）盖回去。只拦这一个端点，别的照常。 */
const stub = await page.addInitScript(`
  (() => {
    const of = window.fetch
    window.fetch = function (u, o) {
      try {
        const s = typeof u === 'string' ? u : (u && u.url) || ''
        if (s.indexOf('col-prefs') >= 0) return Promise.reject(new Error('probe: cloud col-prefs stubbed'))
      } catch (e) {}
      return of.apply(this, arguments)
    }
  })()
`)
await page.goto(`${BASE}/?t=b2${Date.now()}#/forecast`, 8000)
await sleep(6500)
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()==='改单');if(b)b.click();return !!b})()`)
await sleep(7500)
const counts = await page.eval(`(()=>({cellNum:document.querySelectorAll('input.cell-num').length, cellWide:document.querySelectorAll('input.cell-wide').length}))()`)
console.log('列已出现:', JSON.stringify(counts))

const click = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  await sleep(420)
}
const tab = async () => {
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await sleep(700)
}
/* 在数量格里**不移动焦点**地制造一次重渲染：程序性派发 input ⇒ numInput 防抖 150ms 后落值
   ⇒ 行/父组件重渲染。这正是"编辑中字被抹"的触发条件，而且不会让被测格失焦（失焦=提交，那是另一回事）。 */
const pokeQtyNoFocus = async (idx) => {
  const ok = await page.eval(`(()=>{
    const ins=[...document.querySelectorAll('input.cell-qty')].filter(x=>x.offsetHeight>0)
    const el=ins[${idx}]; if(!el) return false
    el.value=(Number(el.value)||0)+4
    el.dispatchEvent(new Event('input',{bubbles:true}))
    return true
  })()`)
  await sleep(900)
  return ok
}

/* ① 到货周期 */
const d = await page.eval(`(()=>{
  const el=[...document.querySelectorAll('input.cell-num')].filter(x=>x.offsetHeight>0)[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect()
  return {ok:true,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),old:el.value,c:el.dataset.c}
})()`)
if (d.ok) {
  await click(d.x, d.y)
  const f0 = await page.eval(`document.activeElement.value`)
  await page.raw.send('Input.insertText', { text: '+3天' })
  await sleep(300)
  const v1 = await page.eval(`document.activeElement.value`)
  await pokeQtyNoFocus(3)
  /* 不失焦 ⇒ 还在编辑中；此刻读到的必须是用户敲的原串 */
  const v2 = await page.eval(`(()=>{const el=document.querySelector('input.cell-num[data-c="${d.c}"]');return el?el.value:null})()`)
  const stillFocused = await page.eval(`document.activeElement && document.activeElement.dataset && document.activeElement.dataset.c === "${d.c}"`)
  await tab()   /* 失焦 ⇒ 提交 */
  const v3 = await page.eval(`(()=>{const el=document.querySelector('input.cell-num[data-c="${d.c}"]');return el?el.value:null})()`)
  console.log('① 到货周期:', JSON.stringify({ 原值: d.old, 聚焦: f0, 敲后: v1, 重渲染后: v2, 仍聚焦: stillFocused, 提交后: v3 }),
    v2 === '+3天' && v3 === '3' ? '✅ 编辑中字保住 + 提交收敛成 3' : '❌')
} else console.log('① 找不到到货周期格')

/* ② 下单日 */
const r = await page.eval(`(()=>{
  const el=[...document.querySelectorAll('input.cell-wide')].filter(x=>x.offsetHeight>0)[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'}); const rr=el.getBoundingClientRect()
  return {ok:true,x:Math.round(rr.left+rr.width/2),y:Math.round(rr.top+rr.height/2),old:el.value,c:el.dataset.c}
})()`)
if (r.ok) {
  await click(r.x, r.y)
  /* 先全选再打，模拟"重打整个规则"（单击全选在网格里由 onFocusCell 负责；这里显式 select 一次，
     免得探针自己的插入位置把判据搅乱 —— 判据只看"重渲染后字还在不在"） */
  await page.eval(`(()=>{const el=document.activeElement; if(el&&el.select) el.select(); return 1})()`)
  await page.raw.send('Input.insertText', { text: '双号' })
  await sleep(300)
  const u1 = await page.eval(`document.activeElement.value`)
  await pokeQtyNoFocus(5)
  const u2 = await page.eval(`(()=>{const el=document.querySelector('input.cell-wide[data-c="${r.c}"]');return el?el.value:null})()`)
  await tab()
  const u3 = await page.eval(`(()=>{const el=document.querySelector('input.cell-wide[data-c="${r.c}"]');return el?el.value:null})()`)
  console.log('② 下单日:', JSON.stringify({ 原值: r.old, 敲后: u1, 重渲染后: u2, 提交后: u3 }),
    u2 === '双号' && u3 === '双号' ? '✅ 编辑中字保住 + 提交成标准写法' : '❌')
} else console.log('② 找不到下单日格')

/* ③ 空格 */
const e = await page.eval(`(()=>{
  const el=[...document.querySelectorAll('input.cell-num')].filter(x=>x.offsetHeight>0&&x.value==='')[0]; if(!el) return {ok:false}
  el.scrollIntoView({block:'center'}); const rr=el.getBoundingClientRect()
  return {ok:true,x:Math.round(rr.left+rr.width/2),y:Math.round(rr.top+rr.height/2)}
})()`)
if (e.ok) {
  await click(e.x, e.y)
  const g0 = await page.eval(`document.activeElement.value`)
  await page.raw.send('Input.insertText', { text: '6' })
  await sleep(300)
  const g1 = await page.eval(`document.activeElement.value`)
  console.log('③ 空格子:', JSON.stringify({ 聚焦: g0, 敲6: g1 }), g0 === '' && g1 === '6' ? '✅ 空框 + 敲6得6' : '❌')
}

/* 恢复列配置（用户原本是关掉的） */
await page.eval(`localStorage.setItem('forecast_cols_v1', ${JSON.stringify(backup)})`)
console.log('列配置已恢复:', (await page.eval(`localStorage.getItem('forecast_cols_v1')`)) === backup ? '✅' : '❌')
console.log('页面报错:', page.errors.length ? page.errors.slice(0, 5) : '无')
await br.close()
