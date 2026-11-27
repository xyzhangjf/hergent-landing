/* v895 真机探针 v3（只读 + 进改单态；绝不点保存/推送/定稿）
   定位**含「加减单」列的那张表**后逐行读：合计(小单位)/合计(箱)/加减单/最终下单 + class。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'http://127.0.0.1:5173'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/tmp/v895'
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const DUMP = `(function(){
  const tx = e => (e && (e.textContent||'')).trim()
  let tbl = null
  for (const t of document.querySelectorAll('table')) {
    const hs = [...t.querySelectorAll('thead th')].map(tx)
    if (hs.some(h => h.indexOf('加减单') === 0)) { tbl = t; break }
  }
  if (!tbl) return { found: false }
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const ci = k => ths.findIndex(t => t.indexOf(k) === 0)
  const idx = { U: ci('合计(小单位)'), B: ci('合计(箱)'), E: ci('加减单'), F: ci('最终下单') }
  const out = { found: true, head: ths.filter(h => /合计|加减单|最终下单/.test(h)), idx, rows: [],
    st: { n: 0, nonZero: 0, neg: 0, auto: 0, allocBtn: 0 } }
  const trs = [...tbl.querySelectorAll('tbody tr')]
  out.st.n = trs.length
  trs.forEach(tr => {
    const tds = tr.querySelectorAll('td')
    if (tds.length <= idx.F) return
    const ec = tds[idx.E], fc = tds[idx.F]
    const inp = ec.querySelector('input')
    const v = inp ? inp.value : tx(ec.querySelector('.extra-num') || ec)
    const cls = (inp ? inp.className : (ec.querySelector('.extra-num')||ec).className) || ''
    if (Number(v)) out.st.nonZero++
    if (Number(v) < 0 || cls.indexOf('cell-minus') >= 0 || cls.indexOf('neg-num') >= 0) out.st.neg++
    if (cls.indexOf('extra-auto') >= 0) out.st.auto++
    if (ec.querySelector('.pt-alloc-btn')) out.st.allocBtn++
    if (out.rows.length < 10) out.rows.push({ u: tx(tds[idx.U]), b: tx(tds[idx.B]), e: v,
      f: tx(fc), cls: cls.slice(0,70), btns: ec.querySelectorAll('.pt-alloc-btn').length })
  })
  return out
})()`

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
try {
  await page.goto(BASE + '/#/login', 6000)
  console.log('登录:', await page.eval(`(async () => {
    const r = await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({username:${JSON.stringify(USER)},password:${JSON.stringify(PASS)}})})
    const j = await r.json().catch(()=>null)
    const tk = (j && j.data && j.data.token) || (j && j.token)
    if (tk) { localStorage.setItem('hg_token', tk); return 'ok' }
    return 'fail:' + r.status
  })()`))
  await page.goto(BASE + '/#/forecast', 8000)
  await sleep(9000)
  console.log('【查看态】', JSON.stringify(await page.eval(DUMP), null, 1).slice(0, 1800))
  await page.screenshot(OUT + '/1-view.png')

  console.log('点改单:', await page.eval(`(function(){
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
    if (b && !b.disabled) { b.click(); return true }
    return false })()`))
  await sleep(8000)
  console.log('【改单态】', JSON.stringify(await page.eval(DUMP), null, 1).slice(0, 2000))
  await page.screenshot(OUT + '/2-edit.png')

  console.log('点分摊:', await page.eval(`(function(){
    const b = [...document.querySelectorAll('.pt-alloc-btn')].find(x => !x.disabled)
    if (!b) return 'no-btn'; b.click(); return 'clicked' })()`))
  await sleep(5000)
  const p1 = await page.eval(`(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    const box = document.querySelector('.alloc-modal'); if (!box) return {open:false}
    return { total:(box.querySelector('.alloc-num')||{}).value, unit:tx(box.querySelector('.alloc-unit')),
      conv:tx(box.querySelector('.alloc-conv')),
      btns:[...box.querySelectorAll('button')].map(tx).filter(Boolean).slice(0,4) }
  })()`)
  console.log('【面板-带入】', JSON.stringify(p1))
  // 点「按整箱向上」看总量怎么变（验证需求③）
  const p2 = await page.eval(`(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    const box = document.querySelector('.alloc-modal')
    const b = [...box.querySelectorAll('button')].find(x => tx(x) === '按整箱向上')
    const before = (box.querySelector('.alloc-num')||{}).value
    if (b) b.click()
    return { before }
  })()`)
  await sleep(2600)
  const p3 = await page.eval(`(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    const box = document.querySelector('.alloc-modal')
    return { total:(box.querySelector('.alloc-num')||{}).value, conv:tx(box.querySelector('.alloc-conv')),
      sum:tx(box.querySelector('.alloc-sum')), head:[...box.querySelectorAll('thead th')].map(tx),
      row1:[...(box.querySelectorAll('tbody tr')[0]||{querySelectorAll:()=>[]}).querySelectorAll('td')].map(td=>{
        const i=td.querySelector('input'); return i?i.value:tx(td)}).slice(0,6),
      toast: tx(document.querySelector('.toast, .imp-toast, [class*=toast]')) }
  })()`)
  console.log('【面板-向上后】', JSON.stringify({ before: p2.before, after: p3 }, null, 1).slice(0, 1600))
  await page.screenshot(OUT + '/3-panel.png')
  console.log('errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 700))
} finally { await br.close() }
