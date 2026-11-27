const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v916 线上复检：分摊面板与表格悬停的**文案**是否已跟上"减单不分摊"
   ① 期次 47（29 行减单）改单态：减单行不该有「分摊」按钮、不该有「悬空」角标；
   ② 减单格悬停必须出现"不分摊"的解释；
   ③ 给某行填 +24 打开面板：框名是「本期加单总量」、没有"负数减单"、没有"按整箱向下"；
   ④ 面板总量框填 −12 ⇒ 应出"减单不分摊"的拦截图。
   ⚠️ 只改本地草稿（localStorage），**绝不点保存**。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

// 选期次 47（11月14日）
const okSel = await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;
  const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月14日')>=0); if(!o) return 0;
  const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;
  set.call(sel,o.value); sel.dispatchEvent(new Event('change',{bubbles:true})); return 1})()`)
console.log('选中期次 47:', okSel)
await sleep(12000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');
  const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return 1})()`)
await sleep(5000)

/* ① 减单行 × 分摊按钮 / 悬空角标 */
const stat = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl'); if(!tbl) return {err:'no-table'}
  const trs=[...tbl.querySelectorAll('tbody tr')]
  const qty=tr=>{const i=[...tr.querySelectorAll('td.calc.extra input.cell-input')][0]; return i?String(i.value||'').trim():''}
  const neg=trs.filter(tr=>/^-/.test(qty(tr)))
  return {
    总行数: trs.length,
    减单行数: neg.length,
    减单行带分摊按钮: neg.filter(tr=>tr.querySelector('.pt-alloc-btn')).length,
    减单行带悬空角标: neg.filter(tr=>tr.querySelector('.pt-xm-b')&&/悬空/.test(tr.querySelector('.pt-xm-b').textContent||'')).length,
    全表悬空角标: trs.filter(tr=>tr.querySelector('.pt-xm-b')&&/悬空/.test(tr.querySelector('.pt-xm-b').textContent||'')).length,
    全表分摊按钮: document.querySelectorAll('.pt-alloc-btn').length
  }
})()`)
console.log('\n===== ① 期次47 · 改单态 · 减单行清点 =====')
console.log(JSON.stringify(stat, null, 1))

/* ② 减单格悬停浮层文本（改单态：input 自己挂 mouseenter → openPtTip） */
const tip = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl')
  const trs=[...tbl.querySelectorAll('tbody tr')]
  const inpOf=tr=>tr.querySelector('td.calc.extra input.cell-input')
  const tr=trs.find(t=>{const i=inpOf(t); return i && /^-/.test(String(i.value||'').trim())})
  if(!tr) return {err:'no-neg-row'}
  const inp=inpOf(tr)
  inp.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true, clientX:400, clientY:400}))
  return {加减单:inp.value, 触发:'mouseenter@input'}
})()`)
await sleep(900)
const tipText = await page.eval(`(function(){
  const p=document.querySelector('.tip-portal')
  return {有浮层:!!p, 文本:p?p.innerText.replace(/\\n+/g,' | ').slice(0,400):'', 含不分摊:p?/不分摊/.test(p.innerText):false}
})()`)
console.log('\n===== ② 减单格悬停 =====')
console.log('触发:', JSON.stringify(tip))
console.log('浮层:', JSON.stringify(tipText, null, 1))

/* ③ 填 +24 打开面板，读文案 */
const pick = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl')
  const trs=[...tbl.querySelectorAll('tbody tr')]
  let best=null,bn=0
  trs.forEach((tr,i)=>{
    const n=[...tr.querySelectorAll('td:not(.calc) .cell-input.cell-qty')].filter(x=>String(x.value||'').trim()!=='').length
    if(n>bn){bn=n;best=i}
  })
  if(best==null) return {err:'no-row'}
  const tr=trs[best]
  const inp=tr.querySelector('td.calc.extra input.cell-input')
  if(!inp) return {err:'no-extra-input',idx:best}
  const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
  set.call(inp,'+24'); inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true}))
  return {idx:best, 报单门店数:bn, 原值:inp.value}
})()`)
console.log('\n===== ③ 给一行填 +24 =====')
console.log(JSON.stringify(pick))
await sleep(3000)

const opened = await page.eval(`(function(){
  const trs=[...document.querySelectorAll('.cross-tbl tbody tr')]
  const tr=trs[${'${pick.idx}'}]
  const b=tr?tr.querySelector('.pt-alloc-btn'):null
  if(!b) return {err:'no-btn', 全表按钮:document.querySelectorAll('.pt-alloc-btn').length}
  b.click(); return {clicked:true, 按钮文案:(b.textContent||'').trim()}
})()`.replace("${pick.idx}", String(pick.idx)))
console.log('打开面板:', JSON.stringify(opened))
await sleep(3500)

const panel = await page.eval(`(function(){
  const m=document.querySelector('.alloc-modal'); if(!m) return {err:'no-modal'}
  const txt=m.innerText.replace(/\\n+/g,' | ')
  const topInp=m.querySelector('.alloc-num')
  return {
    有面板:true,
    总量框值: topInp?topInp.value:'(none)',
    含本期加单总量: /本期加单总量/.test(txt),
    含旧框名: /本期加减单总量/.test(txt),
    含负数减单说法: /正数加单、负数减单/.test(txt),
    含按整箱向下: /按整箱向下/.test(txt),
    含按整箱向上: /按整箱向上/.test(txt),
    含减单不分摊: /减单不分摊/.test(txt),
    文本: txt.slice(0,900)
  }
})()`)
console.log('\n===== ③ 面板文案 =====')
console.log(JSON.stringify(panel, null, 1))

/* ④ 面板里填 −12 ⇒ 拦截图 */
await page.eval(`(function(){
  const m=document.querySelector('.alloc-modal'); const i=m&&m.querySelector('.alloc-num'); if(!i) return 0
  const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
  set.call(i,'-12'); i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return 1})()`)
await sleep(1200)
const negToast = await page.eval(`(function(){const t=document.querySelector('.toast .toast-msg'); return t?t.textContent.trim():'(no-toast)'})()`)
const afterNeg = await page.eval(`(function(){const m=document.querySelector('.alloc-modal'); const i=m&&m.querySelector('.alloc-num'); return i?i.value:'(none)'})()`)
console.log('\n===== ④ 面板填 −12 =====')
console.log('toast:', negToast)
console.log('框内值（应被取回 0 或拒收）:', afterNeg)

await br.close?.()
process.exit(0)
