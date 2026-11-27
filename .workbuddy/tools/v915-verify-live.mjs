const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v915 线上复检：减单不分摊
   ① 期次 47（有 146 行负数分摊）里，商品 1484「刘善涛」那格应从 42 变回 48（报单原值）；
   ② 该行是减单 ⇒ 改单态不该再出现「分摊」按钮；
   ③ 期次 48（无分摊数据）不受影响。
   预期值来自生产库只读核算：p47 商品 1484 刘善涛 报 48 组（=4 箱，pc=12），旧分摊 −0.5 箱。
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

// 选期次 47
const okSel = await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;
  const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月14日')>=0); if(!o) return 0;
  const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;
  set.call(sel,o.value); sel.dispatchEvent(new Event('change',{bubbles:true})); return 1})()`)
console.log('选中期次 47:', okSel)
await sleep(12000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

// 用搜索框把目标行筛出来
const typed = await page.eval(`(function(){
  const ins=[...document.querySelectorAll('input')].filter(i=>/搜索|查找/.test(i.placeholder||''))
  const i=ins[0]; if(!i) return 'no-input:' + [...document.querySelectorAll('input')].map(x=>x.placeholder).filter(Boolean).slice(0,8).join('|')
  const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
  set.call(i,'零蔗糖风味板酸牛奶100g')
  i.dispatchEvent(new Event('input',{bubbles:true}))
  return 'ok'})()`)
console.log('搜索框:', typed)
await sleep(2500)

const cell = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl'); if(!tbl) return {err:'no-table'}
  const ths=[...tbl.querySelectorAll('thead th')]
  const ci=ths.findIndex(t=>(t.textContent||'').trim()==='刘善涛')
  const rows=[...tbl.querySelectorAll('tbody tr')].filter(tr=>/零蔗糖风味板酸牛奶100g\\*8杯\\*12组/.test(tr.textContent||''))
  if(!rows.length) return {err:'no-row', 头部:ths.slice(0,4).map(t=>t.textContent.trim())}
  const tr=rows[0]
  const td=tr.children[ci]
  return {列序:ci, 商品格:(tr.children[1]||{}).textContent.trim().slice(0,40), 刘善涛格:(td?td.textContent.trim():'?(no td)'),
          单元格高亮:(td?td.className:'')}
})()`)
console.log('\n===== 期次47 · 商品1484 =====')
console.log(JSON.stringify(cell, null, 1))

// 改单态：全表扫「分摊」按钮 —— 减单行一个都不该有
await page.eval(`(function(){const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return !!b})()`)
await sleep(4500)
const btn = await page.eval(`(function(){
  const tbl=document.querySelector('.cross-tbl'); if(!tbl) return {err:'no-table'}
  const trs=[...tbl.querySelectorAll('tbody tr')]
  const withBtn=trs.filter(tr=>tr.querySelector('.pt-alloc-btn'))
  const sample=withBtn.slice(0,6).map(tr=>{
    const tds=[...tr.querySelectorAll('td')]
    const inp=trs[0] ? null : null
    const q=tds.map(td=>td.querySelector('.cell-input.cell-qty')).find(Boolean)
    return {加减单:(q? q.value : '?(no input)'), 按钮:(tr.querySelector('.pt-alloc-btn').textContent||'').trim()}
  })
  // 另取几行减单（有值且负数）看有没有按钮
  const negRows=trs.filter(tr=>{const q=[...tr.querySelectorAll('td')].map(td=>td.querySelector('.cell-input.cell-qty')).find(Boolean); return q && String(q.value||'').trim().startsWith('-')})
  const negWithBtn=negRows.filter(tr=>tr.querySelector('.pt-alloc-btn'))
  return {总行数:trs.length, 有分摊按钮的行:withBtn.length, 减单行数:negRows.length, 减单行里带按钮:negWithBtn.length,
          带按钮样例:sample}
})()`)
console.log('\n===== 期次47 · 改单态 · 分摊按钮统计 =====')
console.log(JSON.stringify(btn, null, 1))

await br.close?.()
process.exit(0)
