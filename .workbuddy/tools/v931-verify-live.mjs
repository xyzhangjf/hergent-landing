const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v931 线上复检：「本期须知」按钮 + 居中面板
   ① 入口按钮在表格工具行第一排、与「仅显示有报单」同一水平线（不许跑进主工具栏折行）
   ② 全量数据独立算一遍期望（品牌清单 / 商品数 / 不可报品牌 / 已报门店），与面板显示对账
   ③ 面板四段齐、表头四列顺序 = 品牌 / 下单日 / 到货日 / 本期状态
   ④ 三种关闭：Esc、点遮罩、顶栏 ×
   ⑤ 红点：有不可报品牌或还有门店没报时亮
*/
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
await sleep(15000)

console.log('入口 = ' + await page.eval(`(function(){return [...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]})()`))

/* ── ① 按钮落点 ─────────────────────────────────────────────────────── */
console.log('① 按钮 ' + JSON.stringify(await page.eval(`(function(){
  const b = document.querySelector('.notice-btn')
  if (!b) return { 存在: false }
  const r = b.getBoundingClientRect()
  const tog = [...document.querySelectorAll('.tb-toggle')].find(x => (x.textContent||'').includes('仅显示有报单'))
  const tr = tog ? tog.getBoundingClientRect() : null
  const row = b.closest('.grid-ctl-row')
  return {
    存在: true,
    文案: (b.textContent||'').trim(),
    有问号图标: !!b.querySelector('svg, .q'),
    有红点: !!b.querySelector('.n-dot'),
    宽高: [Math.round(r.width), Math.round(r.height)],
    x: Math.round(r.x), y: Math.round(r.y),
    与开关同一水平线: tr ? Math.abs(tr.top - r.top) < 2 : null,
    与开关同一排: tr ? (tr.top === r.top) : null,
    在表格工具行内: !!row,
    工具行高: row ? Math.round(row.getBoundingClientRect().height) : null,
    工具行折成几行: row ? Math.round(row.getBoundingClientRect().height / 34) : null
  }
})()`)))

/* ── ② 独立对账数据 ─────────────────────────────────────────────────── */
const data = await page.eval(`(async()=>{
  const H = { headers: { Authorization: 'Bearer ' + (localStorage.getItem('hg_token')||'') } }
  const P = await (await fetch('/api/forecast/periods', H)).json()
  const list = (P.periods || P.items || P || []).slice().sort((a,b)=>(a.order_start||'').localeCompare(b.order_start||''))
  const cur = list[list.length-1]
  const q = '/api/forecast-submissions/summary?start=' + (cur.order_start||'') + '&end=' + (cur.order_end||'') + '&period_id=' + (cur.id||0)
  const d = await (await fetch(q, H)).json()
  const g = await (await fetch('/api/products/grid', H)).json()
  const brandOf = {}
  ;(g.items||[]).forEach(p=>{ brandOf[Number(p.id)] = (p.brand||'').trim() })
  const cnt = {}
  const rep = new Set()
  ;(d.rows||[]).forEach(r=>{
    /* 🔴 品牌名要**先取行自带**，再退回商品档案 —— 与前端 rowBrand() 同序。
       只用 products/grid 会让 195 行里 113 行取不到品牌（对账口径漏了一半）。 */
    const b = (r.brand || brandOf[Number(r.product_id)] || '').trim()
    if (b) cnt[b] = (cnt[b]||0)+1
    ;(r.sources||[]).forEach(s=>{ const n = s.store || s.store_name || ''; if (n) rep.add(n) })
  })
  const units = d.all_units || []
  const bw = await (await fetch('/api/forecast/brand-window?period_id=' + (cur.id||0), H)).json()
  const bad = Object.keys(bw.brands||{}).filter(k => !(bw.brands[k]||{}).orderable)
  const norm = s => String(s||'').replace(/[(（][^()（）]*[)）]/g,'').replace(/\\s+/g,'').trim()
  return {
    期次: cur.name, 期次id: cur.id, 到货日: cur.arrival_date || '',
    品牌: cnt, 品牌数: Object.keys(cnt).length, 商品合计: Object.values(cnt).reduce((a,b)=>a+b,0),
    门店: units.length, 已报: units.filter(n=>rep.has(n)).length,
    不可报: bad, 不可报在清单里: bad.filter(x => Object.keys(cnt).some(b => norm(b) === norm(x))),
    横幅: bw.banner || '', 开关: !!bw.enabled,
    bw品牌: Object.keys(bw.brands||{}).map(k=>({ k, orderable: !!(bw.brands[k]||{}).orderable, days: (bw.brands[k]||{}).weekdays_label||'', next: (bw.brands[k]||{}).next_date||'' }))
  }
})()`)
console.log('\n【数据】' + JSON.stringify({ 期次: data.期次, 到货日: data.到货日, 品牌数: data.品牌数, 商品: data.商品合计, 门店: data.门店, 已报: data.已报, 不可报: data.不可报在清单里, 开关: data.开关 }))
console.log('【数据】品牌商品数 ' + JSON.stringify(data.品牌))
console.log('【数据】后端品牌判定 ' + JSON.stringify(data.bw品牌))

/* ── ③ 打开面板 ─────────────────────────────────────────────────────── */
await page.eval(`(function(){ const b=document.querySelector('.notice-btn'); if(b) b.click(); return 1 })()`)
await sleep(2500)

console.log('\n② 面板 ' + JSON.stringify(await page.eval(`(function(){
  const m = document.querySelector('.notice-modal')
  if (!m) return { 打开: false }
  const r = m.getBoundingClientRect()
  const ths = [...m.querySelectorAll('.pn-tbl thead th')].map(t=>(t.textContent||'').trim())
  const chips = [...m.querySelectorAll('.pn-chip')].map(c=>({
    t: (c.querySelector('.pn-chip-n')||{}).textContent,
    n: (c.querySelector('.pn-chip-c')||{}).textContent,
    off: c.classList.contains('is-off')
  }))
  const rows = [...m.querySelectorAll('.pn-tbl tbody tr')].map(tr=>[...tr.children].map(td=>(td.textContent||'').trim()))
  const dates = [...m.querySelectorAll('.pn-date')].map(d=>(d.textContent||'').replace(/\\s+/g,' ').trim())
  const secs = [...m.querySelectorAll('.pn-sec')].map(s=>{
    const h = s.querySelector('.pn-h, .pn-period-n')
    return h ? (h.textContent||'').trim().slice(0,20) : '(日期段)'
  })
  return {
    打开: true, 标题: (m.querySelector('.col-set-title')||{}).textContent,
    尺寸: [Math.round(r.width), Math.round(r.height)],
    居中偏差: [Math.round(r.x + r.width/2 - innerWidth/2), Math.round(r.y + r.height/2 - innerHeight/2)],
    段数: secs.length, 段: secs,
    日期段: dates,
    表头: ths, 表体行: rows,
    品牌chips: chips,
    进度: (m.querySelector('.pn-prog-t')||{}).textContent ? (m.querySelector('.pn-prog-t').textContent||'').replace(/\\s+/g,' ').trim() : null,
    有保存按钮: /保存/.test((m.querySelector('.col-set-ft')||{}).textContent||''),
    底栏: [...m.querySelectorAll('.cs-btn')].map(b=>(b.textContent||'').trim())
  }
})()`)))

await sleep(400)
console.log(await page.screenshot('/tmp/v931-panel.png'))

/* ── ④ Esc 关闭 ─────────────────────────────────────────────────────── */
await page.eval(`(function(){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return 1 })()`)
await sleep(600)
const afterEsc = await page.eval(`(function(){ return { 面板还在: !!document.querySelector('.notice-modal'), 遮罩还在: !!document.querySelector('.col-set-overlay') } })()`)

/* 再开 → 点遮罩关闭 */
await page.eval(`(function(){ const b=document.querySelector('.notice-btn'); if(b) b.click(); return 1 })()`)
await sleep(1200)
const reOpened = await page.eval(`(function(){ return !!document.querySelector('.notice-modal') })()`)
await page.eval(`(function(){ const o=document.querySelector('.col-set-overlay'); if(o) o.click(); return 1 })()`)
await sleep(600)
const afterMask = await page.eval(`(function(){ return !!document.querySelector('.notice-modal') })()`)

/* 再开 → 点 × 关闭 */
await page.eval(`(function(){ const b=document.querySelector('.notice-btn'); if(b) b.click(); return 1 })()`)
await sleep(1200)
await page.eval(`(function(){ const x=document.querySelector('.notice-modal .col-set-x'); if(x) x.click(); return 1 })()`)
await sleep(600)
const afterX = await page.eval(`(function(){ return !!document.querySelector('.notice-modal') })()`)

console.log('\n③ 关闭方式 ' + JSON.stringify({ Esc后还在: afterEsc.面板还在, 遮罩还在: afterEsc.遮罩还在, 再开成功: reOpened, 点遮罩后还在: afterMask, 点叉后还在: afterX }))

/* ── ⑤ 红点 ─────────────────────────────────────────────────────────── */
console.log('④ 红点 ' + JSON.stringify(await page.eval(`(function(){
  const b = document.querySelector('.notice-btn')
  return { 红点在: !!b.querySelector('.n-dot'), 颜色: b.querySelector('.n-dot') ? getComputedStyle(b.querySelector('.n-dot')).backgroundColor : '' }
})()`)))

await sleep(300)
console.log(await page.screenshot('/tmp/v931-page.png'))
await br.close()
