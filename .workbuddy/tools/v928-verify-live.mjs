const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v928 线上复检：列级「仅显示有报单」
   ① 先按「当前可见行」独立算一遍期望的可见客户列（数据取 summary + products/grid，判据自己写）
   ② 查看态：勾上开关 ⇒ 隐藏的列必须**正好**是期望里没报单的那些；行数（合计条「筛选后 N 行」）不许变
   ③ 按品牌筛（#/forecast?brand=X）再来一遍 —— 这正是用户描述的用法
   ④ 改单态：表头可见格 / 行td可见 / 表尾td可见 三者相等，且主表宽 == 合计表宽（colgroup 同判据）
   ⑤ 取消勾选：列全部回来，行数不变（原有行级筛选未受影响）
   ⑥ 「仅员工报单」仍独立生效（两个开关各管各的） */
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

async function openForecast(hash) {
  await page.goto(BASE + (hash || '/#/forecast'), 9000)
  await sleep(14000)
  return page.eval(`(function(){return [...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]})()`)
}

/* ── 独立对账数据 ─────────────────────────────────────────────────────── */
const data = await page.eval(`(async()=>{
  const H = { headers: { Authorization: 'Bearer ' + (localStorage.getItem('hg_token')||'') } }
  const P = await (await fetch('/api/forecast/periods', H)).json()
  const list = (P.periods || P.items || P || []).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  const cur = list[list.length-1]
  const q = '/api/forecast-submissions/summary?start=' + (cur.order_start||'') + '&end=' + (cur.order_end||'') + '&period_id=' + (cur.id||0)
  const d = await (await fetch(q, H)).json()
  const g = await (await fetch('/api/products/grid', H)).json()
  const brandOf = {}
  ;(g.items||[]).forEach(p=>{ brandOf[Number(p.id)] = p.brand || '' })
  /* 行级：pid -> { store: qty }（口径与页面 qtyByUnit 同源：summary 的 sources） */
  const rows = (d.rows||[]).map(r=>{
    const m = {}
    ;(r.sources||[]).forEach(s=>{ const n = s.store || s.store_name || ''; if (n) m[n] = (m[n]||0) + (parseFloat(s.qty)||0) })
    return { pid: Number(r.product_id)||0, brand: brandOf[Number(r.product_id)] || '', name: r.product_name || '', q: m }
  })
  const brands = {}
  rows.forEach(r=>{ brands[r.brand||'（无品牌）'] = (brands[r.brand||'（无品牌）']||0)+1 })
  return { 期次: cur.name, 客户列: d.all_units||[], 行数: rows.length, 品牌分布: brands, rows }
})()`)

const units = data.客户列
const rows = data.rows
const reported = (rs) => {
  const hit = new Set()
  rs.forEach(r => { Object.keys(r.q).forEach(n => { if (Math.abs(r.q[n]) > 0) hit.add(n) }) })
  return hit
}
const allHit = reported(rows)
const expectHiddenAll = units.filter(n => !allHit.has(n))

console.log('\n【数据】' + JSON.stringify({ 期次: data.期次, 客户列: units.length, 商品行: data.行数, 已报单客户: allHit.size, 未报单客户: expectHiddenAll.length }))
console.log('【数据】已报单 ' + JSON.stringify([...allHit]))
console.log('【数据】品牌分布 ' + JSON.stringify(data.品牌分布))

/* ── 快照 ─────────────────────────────────────────────────────────────── */
const viewSnap = `(function(){
  const t = document.querySelectorAll('.cross-viewport table.cross-tbl')[0]
  if (!t) return {错误:'找不到查看态主表'}
  const ths = [...t.querySelectorAll('thead th')]
  const shown = e => getComputedStyle(e).display !== 'none'
  const cust = ths.filter(e=>/\\bcust-col\\b/.test(e.className||''))
  const hiddenCust = cust.filter(e=>!shown(e)).map(e=>(e.textContent||'').trim())
  const visCust = cust.filter(shown).map(e=>(e.textContent||'').trim())
  const pin = document.querySelector('.pin')
  const pinTxt = pin ? (pin.innerText||'').replace(/\\s+/g,' ').trim() : ''
  const m = pinTxt.match(/筛选后\\s*(\\d+)\\s*\\/\\s*共\\s*(\\d+)\\s*行/)
  return {
    表头总列: ths.length, 表头可见列: ths.filter(shown).length,
    客户列: cust.length, 客户列可见: visCust.length, 客户列隐藏: hiddenCust,
    合计条: m ? (m[1]+'/'+m[2]) : pinTxt.slice(0,60),
    表宽: t.style.width,
  }
})()`

const editSnap = `(function(){
  const tabs = [...document.querySelectorAll('.edit-grid-wrap table.cross-tbl')]
  if (tabs.length < 2) return {错误:'改单态表格数=' + tabs.length}
  const main = tabs[0], foot = tabs[1]
  const shown = e => getComputedStyle(e).display !== 'none'
  const ths = [...main.querySelectorAll('thead th')]
  const cust = ths.filter(e=>/\\bcust-col\\b/.test(e.className||''))
  const row = [...main.querySelectorAll('tbody tr')].find(t=>!t.className.includes('render-pending'))
  const tds = row ? [...row.querySelectorAll('td')] : []
  const ftds = [...foot.querySelectorAll('tbody tr td')]
  const cols = [...main.querySelectorAll('colgroup col')]
  return {
    表头总列: ths.length, 表头可见: ths.filter(shown).length,
    行格总: tds.length, 行格可见: tds.filter(shown).length,
    表尾总: ftds.length, 表尾可见: ftds.filter(shown).length,
    客户列: cust.length, 客户列隐藏: cust.filter(e=>!shown(e)).map(e=>(e.textContent||'').trim()),
    col隐藏: cols.filter(c=>c.style.display==='none').length,
    主表宽: main.style.width, 合计表宽: foot.style.width,
  }
})()`

const clickBox = (label) => page.eval(`(function(){
  const l = [...document.querySelectorAll('.tb-toggle')].find(x=>(x.textContent||'').indexOf(${JSON.stringify(label)})>=0)
  if (!l) return 0
  const i = l.querySelector('input[type=checkbox]'); if (!i) return 0
  i.click(); return i.checked ? 2 : 1
})()`)
const isOn = (label) => page.eval(`(function(){
  const l = [...document.querySelectorAll('.tb-toggle')].find(x=>(x.textContent||'').indexOf(${JSON.stringify(label)})>=0)
  const i = l && l.querySelector('input[type=checkbox]'); return !!(i && i.checked)
})()`)

/* ══ 第一轮：不按品牌，直接勾 ══════════════════════════════════════════ */
console.log('\n【入口】' + await openForecast('/#/forecast'))
console.log('① 查看态基线 ' + JSON.stringify(await page.eval(viewSnap)))
await clickBox('仅显示有报单'); await sleep(1500)
const s1 = await page.eval(viewSnap)
console.log('② 勾上后     ' + JSON.stringify(s1))
console.log('   期望隐藏 ' + JSON.stringify(expectHiddenAll))
console.log('   → ' + (JSON.stringify(s1.客户列隐藏.slice().sort()) === JSON.stringify(expectHiddenAll.slice().sort()) ? '✅ 隐藏集合与期望完全一致' : '❌ 隐藏集合与期望不一致'))
await clickBox('仅显示有报单'); await sleep(1200)
console.log('③ 取消勾选   ' + JSON.stringify(await page.eval(viewSnap)))

/* ══ 第二轮：先按品牌筛，再勾（用户描述的用法） ═══════════════════════ */
const brandPick = (() => {
  const ent = Object.entries(data.品牌分布).filter(([b]) => b && b !== '（无品牌）').sort((a, b) => b[1] - a[1])
  /* 挑一个「确实只报了部分客户」的品牌：该品牌行的已报单列数 明显小于全量 */
  for (const [b] of ent) {
    const hit = reported(rows.filter(r => r.brand === b))
    if (hit.size > 0 && hit.size < allHit.size) return b
  }
  return ent.length ? ent[0][0] : ''
})()
if (brandPick) {
  const bRows = rows.filter(r => r.brand === brandPick)
  const bHit = reported(bRows)
  const bExpect = units.filter(n => !bHit.has(n))
  console.log(`\n【按品牌】${brandPick} · 商品行 ${bRows.length} · 该品牌下已报单客户 ${bHit.size} → 期望隐藏 ${bExpect.length} 列`)
  console.log('【入口】' + await openForecast('/#/forecast?brand=' + encodeURIComponent(brandPick)))
  console.log('④ 品牌筛后基线 ' + JSON.stringify(await page.eval(viewSnap)))
  await clickBox('仅显示有报单'); await sleep(1500)
  const s2 = await page.eval(viewSnap)
  console.log('⑤ 再勾上       ' + JSON.stringify(s2))
  console.log('   期望隐藏 ' + JSON.stringify(bExpect))
  const okSet = JSON.stringify(s2.客户列隐藏.slice().sort()) === JSON.stringify(bExpect.slice().sort())
  console.log('   → ' + (okSet ? '✅ 按品牌判列，隐藏集合与期望完全一致' : '❌ 与期望不一致'))
} else {
  console.log('\n【按品牌】没有可用于对照的品牌，跳过第二轮')
}

/* ══ 第三轮：改单态几何 ═══════════════════════════════════════════════ */
await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(9000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.setProperty('display','none','important'));return 1})()`)
console.log('\n⑥ 改单态（开关仍开） ' + JSON.stringify(await page.eval(editSnap)))
await clickBox('仅显示有报单'); await sleep(1500)
console.log('⑦ 改单态（取消勾选） ' + JSON.stringify(await page.eval(editSnap)))

/* ══ 第四轮：仅员工报单仍独立 ═════════════════════════════════════════ */
await clickBox('仅员工报单'); await sleep(1500)
console.log('⑧ 只勾「仅员工报单」 ' + JSON.stringify(await page.eval(editSnap)))
await clickBox('仅员工报单'); await sleep(1200)
await clickBox('仅显示有报单'); await sleep(1500)
await clickBox('仅员工报单'); await sleep(1500)
console.log('⑨ 两个都勾         ' + JSON.stringify(await page.eval(editSnap)))
console.log('   开关状态 ' + JSON.stringify({ 仅显示有报单: await isOn('仅显示有报单'), 仅员工报单: await isOn('仅员工报单') }))

await page.screenshot('/tmp/v928-live.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('\n截图 /tmp/v928-live.png')
await br.close?.()
