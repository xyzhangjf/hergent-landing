/* v895 交互探针（只读 + 改单态；**绝不点保存**）
   验证三条最易错的交互：
   ① 手填「+10 组」⇒ 按意图就近对齐整箱、输入框被改写成对齐值、最终下单随之变；
   ② 清空 ⇒ 回到系统预填（不是 0）；
   ③ 整期开关切「向上」⇒ 整表加减单由负转正、最终下单同步。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'http://127.0.0.1:5173'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/tmp/v895'
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const FIND = `(function(){
  const tx = e => (e && (e.textContent||'')).trim()
  let tbl = null
  for (const t of document.querySelectorAll('table')) {
    if ([...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0)) { tbl = t; break }
  }
  if (!tbl) return null
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const ci = k => ths.findIndex(t => t.indexOf(k) === 0)
  return { tbl, iE: ci('加减单'), iF: ci('最终下单'), iB: ci('合计(箱)'), iU: ci('合计(小单位)') }
})()`

const READROW = `(function(){
  const tx = e => (e && (e.textContent||'')).trim()
  let tbl = null
  for (const t of document.querySelectorAll('table')) {
    if ([...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0)) { tbl = t; break }
  }
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const ci = k => ths.findIndex(t => t.indexOf(k) === 0)
  const iE = ci('加减单'), iF = ci('最终下单'), iB = ci('合计(箱)'), iU = ci('合计(小单位)')
  // 找第一个「合计(箱)」带小数的行（必然有预填），记它的行号
  const trs = [...tbl.querySelectorAll('tbody tr')]
  for (let i = 0; i < trs.length; i++) {
    const tds = trs[i].querySelectorAll('td')
    if (tds.length <= iF) continue
    const b = tx(tds[iB])
    if (b && Math.abs(Number(b) - Math.round(Number(b))) > 1e-6) {
      const inp = tds[iE].querySelector('input')
      return { ri: i, u: tx(tds[iU]), b, e: inp ? inp.value : tx(tds[iE]), f: tx(tds[iF]),
        cls: inp ? inp.className : '' }
    }
  }
  return null
})()`

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
try {
  await page.goto(BASE + '/#/login', 6000)
  await page.eval(`(async () => {
    const r = await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({username:${JSON.stringify(USER)},password:${JSON.stringify(PASS)}})})
    const j = await r.json().catch(()=>null)
    const tk = (j && j.data && j.data.token) || (j && j.token)
    if (tk) localStorage.setItem('hg_token', tk)
    return !!tk
  })()`)
  await page.goto(BASE + '/#/forecast', 8000)
  await sleep(9000)
  await page.eval(`(function(){
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
    if (b && !b.disabled) b.click(); return true })()`)
  await sleep(8000)

  const r0 = await page.eval(READROW)
  console.log('① 基线行:', JSON.stringify(r0))

  const r1 = await page.eval(`(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    let tbl = null
    for (const t of document.querySelectorAll('table')) {
      if ([...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0)) { tbl = t; break }
    }
    const trs = [...tbl.querySelectorAll('tbody tr')]
    const ths = [...tbl.querySelectorAll('thead th')].map(tx)
    const iE = ths.findIndex(t => t.indexOf('加减单') === 0)
    const inp = trs[${'${0}'}]
    return null
  })()`.replace('${0}', String(r0 && r0.ri)).replace('trs[${0}]', 'trs[' + (r0 ? r0.ri : 0) + ']')).catch(e => 'skip')
  // ↑ 上面偷懒了，直接用行号取格
  const typed = await page.eval(`(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    let tbl = null
    for (const t of document.querySelectorAll('table')) {
      if ([...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0)) { tbl = t; break }
    }
    const ths = [...tbl.querySelectorAll('thead th')].map(tx)
    const iE = ths.findIndex(t => t.indexOf('加减单') === 0)
    const tr = tbl.querySelectorAll('tbody tr')[${r0 ? r0.ri : 0}]
    const inp = tr.querySelectorAll('td')[iE].querySelector('input')
    if (!inp) return 'no-input'
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    inp.focus(); set.call(inp, '+10'); inp.dispatchEvent(new Event('input', { bubbles: true }))
    inp.dispatchEvent(new Event('change', { bubbles: true }))
    return 'typed'
  })()`)
  await sleep(1500)
  console.log('② 手填 +10 后:', typed, JSON.stringify(await page.eval(READROW)))
  await page.screenshot(OUT + '/4-typed.png')

  // ③ 清空
  await page.eval(`(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    let tbl = null
    for (const t of document.querySelectorAll('table')) {
      if ([...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0)) { tbl = t; break }
    }
    const ths = [...tbl.querySelectorAll('thead th')].map(tx)
    const iE = ths.findIndex(t => t.indexOf('加减单') === 0)
    const tr = tbl.querySelectorAll('tbody tr')[${r0 ? r0.ri : 0}]
    const inp = tr.querySelectorAll('td')[iE].querySelector('input')
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    inp.focus(); set.call(inp, ''); inp.dispatchEvent(new Event('input', { bubbles: true }))
    inp.dispatchEvent(new Event('change', { bubbles: true }))
    return true })()`)
  await sleep(1500)
  console.log('③ 清空后:', JSON.stringify(await page.eval(READROW)))

  // ④ 整期切「向上」
  await page.eval(`(function(){
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '向上')
    if (b) b.click(); return !!b })()`)
  await sleep(3500)
  console.log('④ 切向上后:', JSON.stringify(await page.eval(READROW)))
  await page.screenshot(OUT + '/5-up.png')
  console.log('errors:', JSON.stringify((page.errors || []).slice(0, 2)).slice(0, 600))
} finally { await br.close() }
