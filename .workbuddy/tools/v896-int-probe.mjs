/* v896 探针 v3（**绝不点保存**）：
   切到期次 47（有真实报单）→ 改单 → 在一行填 +1 组触发分摊按钮 → 开面板 →
   ① 检查两颗「按整箱」按钮的高亮是否跟着点击走；
   ② 检查面板表格数字是否全为整数（小单位不可拆瓶）；
   ③ 检查网格门店列着色类 / 悬停文案（若该期无已存分摊，则如实报告 0）；
   ④ page errors 必须为 0。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'http://127.0.0.1:5173'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/tmp/v896'
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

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

  /* 切到期次「11月14日报单」 */
  const picked = await page.eval(`(function(){
    const sel = document.querySelector('select')
    if (!sel) return 'no-select'
    const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
    if (!o) return 'no-opt:' + [...sel.options].map(x=>x.textContent.trim()).slice(0,4).join('|')
    const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
    set.call(sel, o.value)
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    return o.textContent.trim()
  })()`)
  console.log('① 切期次:', picked)
  await sleep(9000)

  await page.eval(`(function(){
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
    if (b && !b.disabled) b.click(); return true })()`)
  await sleep(9000)

  const G = `(function(){
    const tx = e => (e && (e.textContent||'')).trim()
    let tbl = null
    for (const t of document.querySelectorAll('table')) {
      if ([...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0)) { tbl = t; break }
    }
    if (!tbl) return null
    const ths = [...tbl.querySelectorAll('thead th')].map(tx)
    const ci = k => ths.findIndex(t => t.indexOf(k) === 0)
    return { tbl, ths, iU: ci('合计(小单位)'), iB: ci('合计(箱)'), iE: ci('加减单'), iF: ci('最终下单') }
  })()`

  /* 找第一行「合计(小单位) > 0」的行号 */
  const ri = await page.eval(`(function(){
    const g = ${G}; if (!g) return -1
    const trs = [...g.tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > g.iF)
    for (let i = 0; i < trs.length; i++) {
      const td = trs[i].querySelectorAll('td')
      const u = Number((td[g.iU].textContent||'').trim()) || 0
      if (u > 0) return i
    }
    return -1
  })()`)
  console.log('② 首个有报量的行号:', ri)

  if (ri < 0) { console.log('该期没有报量行 —— 探针中止'); }
  else {
    /* 往该行加减单格填 +1（内存草稿，不保存） */
    const typed = await page.eval(`(function(){
      const g = ${G}; if (!g) return 'no-grammar'
      const trs = [...g.tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > g.iF)
      const td = trs[${ri}].querySelectorAll('td')
      const inp = td[g.iE].querySelector('input')
      if (!inp) return 'no-input'
      const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set
      inp.focus(); set.call(inp, '+1')
      inp.dispatchEvent(new Event('input', { bubbles: true }))
      inp.dispatchEvent(new Event('change', { bubbles: true }))
      return 'ok'
    })()`)
    await sleep(1800)
    const after = await page.eval(`(function(){
      const g = ${G}; if (!g) return null
      const trs = [...g.tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > g.iF)
      const td = trs[${ri}].querySelectorAll('td')
      const inp = td[g.iE].querySelector('input')
      return { e: inp ? inp.value : '', f: (td[g.iF].textContent||'').trim(), b: (td[g.iB].textContent||'').trim() }
    })()`)
    console.log('③ 填 +1 后（应被对齐为预填值）:', typed, JSON.stringify(after))

    /* 点该格/该行的「分摊」按钮 */
    const opened = await page.eval(`(function(){
      const g = ${G}; if (!g) return 'no-grammar'
      const trs = [...g.tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > g.iF)
      const tr = trs[${ri}]
      const b = [...tr.querySelectorAll('button')].find(x => (x.textContent||'').trim().indexOf('分摊') >= 0)
      if (!b) {
        const all = [...document.querySelectorAll('button')].filter(x => (x.textContent||'').trim().indexOf('分摊') >= 0)
        if (all.length) { all[0].click(); return 'fallback:' + all.length }
        return 'no-btn'
      }
      b.click(); return 'clicked'
    })()`)
    console.log('④ 分摊按钮:', opened)
    await sleep(4000)

    const READBTN = `(function(){
      const tx = e => (e && (e.textContent||'')).trim()
      const bs = [...document.querySelectorAll('button')].filter(x => tx(x).indexOf('按整箱') === 0)
      return bs.map(b => ({ t: tx(b), on: b.classList.contains('alloc-round-on'),
        bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color }))
    })()`
    console.log('⑤ 面板按钮初态:', JSON.stringify(await page.eval(READBTN)))

    await page.eval(`(function(){
      const tx = e => (e && (e.textContent||'')).trim()
      const b = [...document.querySelectorAll('button')].find(x => tx(x) === '按整箱向上')
      if (b) b.click(); return !!b })()`)
    await sleep(3200)
    console.log('⑥ 点「向上」后:', JSON.stringify(await page.eval(READBTN)))

    /* 面板表格数字 */
    const PT = await page.eval(`(function(){
      const tx = e => (e && (e.textContent||'')).trim()
      let tbl = null
      for (const t of document.querySelectorAll('table')) {
        const hs = [...t.querySelectorAll('thead th')].map(tx)
        if (hs.some(h => h.indexOf('定稿') >= 0)) { tbl = t; break }
      }
      if (!tbl) return { found: false }
      const ths = [...tbl.querySelectorAll('thead th')].map(tx)
      /* 只看「本期报量 / 加单 / 定稿」三列 —— 占比列本来就带小数，算进去是假阳性 */
      const iR = ths.findIndex(h => h.indexOf('报量') >= 0)
      const iA = ths.findIndex(h => h.indexOf('加单') >= 0)
      const iF = ths.findIndex(h => h.indexOf('定稿') >= 0)
      let dec = 0, neg = 0
      const nums = []
      tbl.querySelectorAll('tbody tr').forEach(tr => {
        const tds = tr.querySelectorAll('td')
        ;[iR, iA, iF].forEach(i => {
          if (i < 0 || !tds[i]) return
          const inp = tds[i].querySelector('input')
          const v = inp ? inp.value : tx(tds[i])
          if (!v || !/^-?\\d/.test(v)) return
          const n = Number(v)
          if (!isFinite(n)) return
          if (Math.abs(n - Math.round(n)) > 1e-6) dec++
          if (n < 0) neg++
          if (nums.length < 14) nums.push(v)
        })
      })
      const total = document.querySelector('.alloc-num')
      const sum = [...document.querySelectorAll('.alloc-sum span')].map(tx)
      return { found: true, ths, iR, iA, iF, dec, neg, nums, total: total ? total.value : '',
        conv: (function(){ const c = document.querySelector('.alloc-conv'); return c ? tx(c) : '' })(), sum }
    })()`)
    console.log('⑦ 面板表格:', JSON.stringify(PT).slice(0, 1400))
    await page.screenshot(OUT + '/1-panel.png')

    /* 关窗 */
    await page.eval(`(function(){
      const tx = e => (e && (e.textContent||'')).trim()
      const b = [...document.querySelectorAll('button')].find(x => tx(x).indexOf('关闭') === 0 || tx(x) === '取消')
      if (b) b.click(); return !!b })()`)
    await sleep(1500)

    /* 网格门店列着色 / 悬停 */
    const cell = await page.eval(`(function(){
      const ins = [...document.querySelectorAll('input.cell-input.cell-qty')]
      const up = ins.filter(i => i.classList.contains('alloc-up'))
      const dn = ins.filter(i => i.classList.contains('alloc-down'))
      const one = up[0] || dn[0] || null
      return { n: ins.length, up: up.length, down: dn.length,
        sample: one ? { v: one.value, cls: one.className, title: one.title, color: getComputedStyle(one).color } : null }
    })()`)
    console.log('⑧ 网格门店列:', JSON.stringify(cell))
    await page.screenshot(OUT + '/2-grid.png')
  }

  console.log('⑨ page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 500))
} catch (e) {
  console.log('探针异常:', e && e.message)
} finally {
  await br.close()
}
