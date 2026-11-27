/* v904：核实「加减单定稿后那个单元格有个红框」到底来自哪条样式、覆盖多少格。
   同时采两态（查看态 / 改单态）的加减单格：
     · 查看态：`.pt-xm .extra-num`（span）+ 外层 `.tip-wrap.pt-xm` 的 border/box-shadow
     · 改单态：`.pt-xmtd input.cell-input` 的 classList / box-shadow / color / 值
   纯只读：不点保存、不改任何输入框。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'Mpsup@1'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return 1
})()`)
await sleep(9000)

/* ── 查看态 ── */
const viewRes = await page.eval(`(function(){
  const rows = []
  document.querySelectorAll('.cross-viewport tbody .tip-wrap.pt-xm').forEach((w, i) => {
    const s = w.querySelector('.extra-num')
    if (!s) return
    const cs = getComputedStyle(s)
    const ws = getComputedStyle(w)
    const txt = (s.textContent || '').trim()
    if (!txt || txt === '0' || txt === '-0') return
    rows.push({
      序: i,
      文本: txt,
      类: [...s.classList].join('.') || '-',
      字色: cs.color,
      字重: cs.fontWeight,
      字斜: cs.fontStyle,
      span阴影: cs.boxShadow === 'none' ? 'none' : cs.boxShadow,
      span描边: cs.outlineStyle === 'none' ? 'none' : cs.outlineWidth + ' ' + cs.outlineColor,
      外层下边框: ws.borderBottomWidth + ' ' + ws.borderBottomStyle + ' ' + ws.borderBottomColor,
      外层阴影: ws.boxShadow === 'none' ? 'none' : ws.boxShadow,
      外层背景图: ws.backgroundImage === 'none' ? 'none' : ws.backgroundImage.slice(0, 60),
      格td类: (w.closest('td') && w.closest('td').className) || '-',
      格td阴影: w.closest('td') ? getComputedStyle(w.closest('td')).boxShadow : '-'
    })
  })
  const byCls = new Map()
  rows.forEach(r => byCls.set(r.类, (byCls.get(r.类) || 0) + 1))
  return {
    有值格数: rows.length,
    按类分布: [...byCls.entries()].sort((a,b)=>b[1]-a[1]),
    样本: rows.slice(0, 6),
    带框格数: rows.filter(r => r.span阴影 !== 'none' || r.外层阴影 !== 'none' || r.span描边 !== 'none').length,
    红下划线格数: rows.filter(r => /rgb\\(2[0-9]{2},\\s*[0-9]{1,2},|danger/.test(r.外层下边框) && r.外层下边框.indexOf('0px') !== 0).length
  }
})()`)
console.log('【查看态】', JSON.stringify(viewRes, null, 1))

/* ── 改单态 ── */
const entered = await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent||'').trim() === '改单')
  if (!btn) return 'no-btn'
  if (btn.disabled) return 'disabled'
  btn.click(); await sleep(9000)
  return 'ok/' + document.querySelectorAll('.pt-xmtd').length
})()`)
console.log('进入改单态:', entered)

const editRes = await page.eval(`(function(){
  const rows = []
  document.querySelectorAll('.pt-xmtd input.cell-input').forEach((el, i) => {
    const v = (el.value || '').trim()
    if (!v || v === '0' || v === '-0') return
    const cs = getComputedStyle(el)
    const td = el.closest('td')
    rows.push({
      序: i, 值: v,
      类: [...el.classList].join('.') || '-',
      字色: cs.color, 字重: cs.fontWeight, 字斜: cs.fontStyle,
      阴影: cs.boxShadow === 'none' ? 'none' : cs.boxShadow,
      描边: cs.outlineStyle === 'none' ? 'none' : cs.outlineWidth + ' ' + cs.outlineColor,
      td类: td ? td.className : '-',
      td左竖条: td ? getComputedStyle(td).boxShadow : '-'
    })
  })
  const byCls = new Map(), byShadow = new Map()
  rows.forEach(r => {
    byCls.set(r.类, (byCls.get(r.类) || 0) + 1)
    const k = r.阴影 === 'none' ? 'none' : '有框'
    byShadow.set(k, (byShadow.get(k) || 0) + 1)
  })
  return {
    有值格数: rows.length,
    按类分布: [...byCls.entries()].sort((a,b)=>b[1]-a[1]),
    按有无框: [...byShadow.entries()],
    带框样本: rows.filter(r => r.阴影 !== 'none').slice(0, 5),
    无框样本: rows.filter(r => r.阴影 === 'none').slice(0, 3)
  }
})()`)
console.log('【改单态】', JSON.stringify(editRes, null, 1))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
