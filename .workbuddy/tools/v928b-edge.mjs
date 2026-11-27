const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v928 边界：筛完 0 行时**不许**把客户列全藏掉（否则满屏列消失，看起来像数据丢了） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 9000)
await sleep(14000)

const snap = `(function(){
  const t = document.querySelectorAll('.cross-viewport table.cross-tbl')[0]
  const ths = [...t.querySelectorAll('thead th')]
  const shown = e => getComputedStyle(e).display !== 'none'
  const cust = ths.filter(e=>/\\bcust-col\\b/.test(e.className||''))
  return { 表头可见列: ths.filter(shown).length, 客户列可见: cust.filter(shown).length, 客户列总: cust.length,
           空态: (document.querySelector('.empty-row .er-t')||{}).textContent || '' }
})()`
const clickBox = (label) => page.eval(`(function(){
  const l = [...document.querySelectorAll('.tb-toggle')].find(x=>(x.textContent||'').indexOf(${JSON.stringify(label)})>=0)
  const i = l && l.querySelector('input[type=checkbox]'); if(!i) return 0; i.click(); return i.checked?2:1})()`)

console.log('基线   ' + JSON.stringify(await page.eval(snap)))
/* 先勾开关，再搜一个必然 0 结果的关键词 —— 顺序反了会被「清空搜索」逻辑干扰 */
await clickBox('仅显示有报单'); await sleep(1200)
console.log('勾开关 ' + JSON.stringify(await page.eval(snap)))

/* 搜索框：用 placeholder 定位（「搜索 商品名 / 条码 / 拼音」） */
console.log('搜索框 ' + JSON.stringify(await page.eval(`(function(){
  const i=[...document.querySelectorAll('input')].find(x=>/商品名/.test(x.placeholder||''))
  if(!i) return {错误:'找不到搜索框'}
  const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
  set.call(i,'zzzz不存在的商品')
  i.dispatchEvent(new Event('input',{bubbles:true}))
  return {ok:1}
})()`)))
await sleep(2000)
console.log('0 行态 ' + JSON.stringify(await page.eval(snap)))

/* 清掉搜索 → 恢复 */
await page.eval(`(function(){
  const i=[...document.querySelectorAll('input')].find(x=>/商品名/.test(x.placeholder||''))
  const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
  set.call(i,''); i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()`)
await sleep(2000)
console.log('清搜索 ' + JSON.stringify(await page.eval(snap)))
await br.close?.()
