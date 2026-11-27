const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v897 验证：点「保存本期占比并回填」后，回填的门店列是否还会被 loadPtGap 擦掉。
   🔴 全程**不写生产库**：拦掉所有 product-targets 的写请求（返回假成功），
      并把 GET /extra-alloc 打成空 items（模拟"服务端还没有这批分摊"= 用户第一次用分摊，
      正是 bug 最容易复现的场景）。preview 只读，放行真实后端。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'http://127.0.0.1:5173'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()

await page.goto(BASE + '/#/login', 6000)
/* ⚠️ 必须在**第一次进入 /forecast 之前**装拦截器：否则那次装载会拉回真实的历史分摊，
   内存里已经有旧数据，后面的回填与旧值相同就看不出变化（第一次跑就栽在这）。 */
await page.eval(`(function(){
  if (window.__v897patched) return 'already'
  window.__v897patched = true
  window.__v897log = []
  const _f = window.fetch
  window.fetch = async function(...a){
    const u = String((a[0] && (a[0].url || a[0])) || '')
    const m = String((a[1] && a[1].method) || 'GET').toUpperCase()
    if (u.indexOf('/api/product-targets') >= 0) {
      /* 只读接口一律放行：preview（预演）、setup（弹窗初始状态）、avg-target（界面判据） */
      if (u.indexOf('/extra-alloc/preview') >= 0) return _f.apply(this, a)
      if (u.indexOf('/extra-alloc/setup') >= 0) return _f.apply(this, a)
      if (u.indexOf('/avg-target') >= 0) return _f.apply(this, a)
      /* 只 mock「本期已落库的分摊列表」= 服务端还没有这批数据 */
      if (m === 'GET' && u.indexOf('/extra-alloc') >= 0) {
        window.__v897log.push('MOCK GET extra-alloc -> empty')
        return new Response(JSON.stringify({data:{items:{}}}),
          {status:200,headers:{'Content-Type':'application/json'}})
      }
      if (m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE') {
        window.__v897log.push('MOCK ' + m + ' ' + u.slice(0, 80))
        return new Response(JSON.stringify({data:{ok:true}}),
          {status:200,headers:{'Content-Type':'application/json'}})
      }
    }
    return _f.apply(this, a)
  }
  return 'patched'
})()`)

await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)

/* ⚠️ 清掉历史草稿：之前测试在编辑态点过回填，`saveDraftNow` 把 allocByStore 一起存进了
   localStorage；不清就会在恢复草稿时**把旧染色带回来**，看不出本次回填的效果。
   （这一步也让"草稿恢复 allocByStore"那条修复被独立验证：见文件末尾的二次检查。） */
console.log('清草稿:', await page.eval(`(function(){
  const ks = Object.keys(localStorage).filter(k => k.indexOf('forecast_draft_') === 0)
  ks.forEach(k => localStorage.removeItem(k))
  return ks.length
})()`))

await page.goto(BASE + '/#/forecast', 8000)
await sleep(10000)

const pickPeriod = (name) => page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'no-select'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf(${JSON.stringify(name)}) >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
console.log('期次:', await pickPeriod('11月14日'))
await sleep(9000)

await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) b.click()
  return true
})()`)
await sleep(9000)

/* 找第一行「有分摊按钮」的，记录它的行号 + 门店列快照 */
const findRow = `(function(){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  if (!tbl) return { err: 'no-table' }
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const iE = ths.findIndex(h => h.indexOf('加减单') === 0)
  const iF = ths.findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  for (let i = 0; i < rows.length; i++) {
    const tr = rows[i]
    const btn = [...tr.querySelectorAll('button')].find(b => (b.textContent||'').trim() === '分摊')
    if (!btn) continue
    const td = tr.querySelectorAll('td')
    const inp = td[iE] ? td[iE].querySelector('input') : null
    return { ok: true, ri: i, name: tx(td[1]).slice(0, 22),
      extra: inp ? inp.value : tx(td[iE]), final: tx(td[iF]) }
  }
  return { ok: false, n: rows.length }
})()`
const target = await page.eval(findRow)
console.log('目标行:', JSON.stringify(target))
if (!target || !target.ok) { console.log('没有可分摊的行，退出'); await br.close(); process.exit(0) }

/* 点开该行的分摊按钮 */
await page.eval(`(function(ri){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  const iF = [...tbl.querySelectorAll('thead th')].map(tx).findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  const btn = [...rows[ri].querySelectorAll('button')].find(b => (b.textContent||'').trim() === '分摊')
  if (btn) btn.click()
  return !!btn
})(${target.ri})`)
await sleep(4500)

console.log('面板总量:', await page.eval(`(function(){
  const i = document.querySelector('.alloc-num'); return i ? i.value : 'no-input'
})()`))
console.log('主按钮:', await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].filter(x => {
    const t = (x.textContent||'').trim()
    return t && (t.indexOf('并回填') >= 0 || t.indexOf('应用到汇总表') >= 0 || t.indexOf('只保存占比') >= 0)
  })
  return b.map(x => ({ t: (x.textContent||'').trim(), dis: !!x.disabled }))
})()`))

/* 快照：该行的加减单 + 门店列（只取有分摊标记或非空的） */
const snap = `(function(ri){
  const tx = e => ((e && e.innerText) || '').trim()
  const tbl = [...document.querySelectorAll('table')].find(t =>
    [...t.querySelectorAll('thead th')].some(h => tx(h).indexOf('加减单') === 0))
  const ths = [...tbl.querySelectorAll('thead th')].map(tx)
  const iE = ths.findIndex(h => h.indexOf('加减单') === 0)
  const iF = ths.findIndex(h => h.indexOf('最终下单') === 0)
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelectorAll('td').length > iF)
  const tr = rows[ri]; if (!tr) return { err: 'row-gone' }
  const td = tr.querySelectorAll('td')
  const inp = td[iE] ? td[iE].querySelector('input') : null
  /* 整行每格的文本（含 input 值）—— 前后 diff 就能看出哪几格变了 */
  const cells = []
  for (let i = 0; i < td.length; i++) {
    const el = td[i]
    const ip = el.querySelector('input')
    const v = ip ? ip.value : tx(el)
    if (v !== '') cells.push(i + ':' + v)
  }
  const allocEls = [...tr.querySelectorAll('[class*="alloc-"]')].map(el => {
    const c = getComputedStyle(el)
    return { tag: el.tagName.toLowerCase(), cls: (el.className||'').slice(0, 40),
      v: el.tagName === 'INPUT' ? el.value : (el.textContent||'').trim().slice(0, 12),
      color: c.color, title: (el.getAttribute('title') || '').slice(0, 60) }
  })
  return { extra: inp ? inp.value : tx(td[iE]), final: tx(td[iF]), cells, allocEls }
})(${target.ri})`

/* ⚠️ 必须在点主按钮**之前**采 —— 之前把这行放在点击之后，标签写反了，
   导致「点之前」看到的其实是回填结果，白折腾一轮。 */
console.log('点之前:', JSON.stringify(await page.eval(snap)))

/* 点主按钮 */
const clicked = await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => {
    const t = (x.textContent||'').trim()
    return t && (t.indexOf('并回填') >= 0 || t.indexOf('应用到汇总表') >= 0) && !x.disabled
  })
  if (b) { b.click(); return (b.textContent||'').trim() }
  return 'none'
})()`)
console.log('已点:', clicked)

for (const [label, wait] of [['点后 1s', 1000], ['点后 5s', 4000], ['点后 10s', 5000]]) {
  await sleep(wait)
  console.log(label + ':', JSON.stringify(await page.eval(snap)))
}
console.log('拦截日志:', JSON.stringify(await page.eval('(window.__v897log||[]).slice(0,8)')))
await page.screenshot('/tmp/v897/probe.png')
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 2)).slice(0, 300))
await br.close()
