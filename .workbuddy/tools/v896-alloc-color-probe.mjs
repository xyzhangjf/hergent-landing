/* v896 染色探针（**零写库**）：用 fetch 拦截伪造 extra-alloc 响应，
   在真实页面上把分摊叠加层喂进去，验证：
   ① 门店格出现 alloc-up（绿）/ alloc-down（红）；
   ② 悬停 title = 「原报 X 组 ＋/－ 加减单 Y 组 ⇒ 定稿 Z 组」；
   ③ 叠加后的数字是**整数**（后端给的是箱级浮点，如 ±0.333）；
   ④ 查看态与改单态都要生效（v896 修了查看态不叠加的老 bug）。 */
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

  const pickPeriod = (name) => `(function(name){
    const sel = document.querySelector('select'); if (!sel) return 'no-select'
    const o = [...sel.options].find(x => (x.textContent||'').indexOf(name) >= 0)
    if (!o) return 'no-opt'
    const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
    set.call(sel, o.value); sel.dispatchEvent(new Event('change', { bubbles: true }))
    return o.textContent.trim()
  })(${JSON.stringify(name)})`
  console.log('① 切 47:', await page.eval(pickPeriod('11月14日')))
  await sleep(9000)

  /* 找一个有报量的商品（data-pid）与它的门店原值 */
  const target = await page.eval(`(function(){
    const ths = [...document.querySelectorAll('thead th')].map(th => (th.innerText||'').trim())
    const iA = ths.indexOf('唐成'), iB = ths.indexOf('黄家伟')
    const rows = [...document.querySelectorAll('tbody tr')]
    for (const tr of rows) {
      const tds = tr.querySelectorAll('td')
      const pid = tr.getAttribute('data-pid') || (tds[0] && tds[0].getAttribute('data-pid'))
      if (!pid) continue
      const a = tds[iA] ? (tds[iA].innerText||'').trim() : ''
      const b = tds[iB] ? (tds[iB].innerText||'').trim() : ''
      if (Number(a) > 0) return { pid, iA, iB, a, b, name: (tds[1]||{}).innerText ? tds[1].innerText.trim().slice(0,20) : '' }
    }
    return null
  })()`)
  console.log('② 目标商品:', JSON.stringify(target))
  if (!target) throw new Error('找不到有报量的行')

  /* patch fetch：给这个商品伪造两笔分摊 —— 唐成 +8 组（0.667 箱）、黄家伟 −4 组（−0.333 箱） */
  await page.eval(`(function(pid){
    if (window.__h896) return 'already'
    const _f = window.fetch
    window.__h896 = true
    window.fetch = async function(...a){
      const res = await _f.apply(this, a)
      try {
        const u = String((a[0] && (a[0].url || a[0])) || '')
        if (u.indexOf('/api/product-targets/extra-alloc') >= 0) {
          const j = await res.clone().json()
          const d = j.data || j
          if (d && d.items && typeof d.items === 'object') {
            d.items[String(pid)] = { rows: [
              { store_name: '唐成', employee_id: 0, alloc_box: 0.6666666666666, reported_box: 5, ratio: 66.7, final_box: 5.6666666666666 },
              { store_name: '黄家伟', employee_id: 0, alloc_box: -0.3333333333333, reported_box: 3, ratio: 33.3, final_box: 2.6666666666667 },
            ] }
          }
          return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
      } catch (e) {}
      return res
    }
    return 'patched'
  })(${JSON.stringify(target.pid)})`)

  /* 切走再切回 ⇒ 触发 loadPtGap 重新拉 extra-alloc（走 patch） */
  await page.eval(pickPeriod('11月12日'))
  await sleep(3500)
  await page.eval(pickPeriod('11月14日'))
  await sleep(9000)

  const VIEW = `(function(){
    const ths = [...document.querySelectorAll('thead th')].map(th => (th.innerText||'').trim())
    const iA = ths.indexOf('唐成'), iB = ths.indexOf('黄家伟')
    const ups = [...document.querySelectorAll('.qty-num.alloc-up')]
    const dns = [...document.querySelectorAll('.qty-num.alloc-down')]
    const g = el => el ? { text: (el.innerText||'').trim(), title: el.getAttribute('title')||'', color: getComputedStyle(el).color } : null
    return { up: ups.length, down: dns.length, a: g(ups[0] || null), b: g(dns[0] || null), iA, iB }
  })()`
  console.log('③ 查看态染色:', JSON.stringify(await page.eval(VIEW)))
  /* 滚到染色的那一格再截图（默认视口在左侧，门店列在右边看不见） */
  await page.eval(`(function(){
    const el = document.querySelector('.qty-num.alloc-up') || document.querySelector('.qty-num.alloc-down')
    if (el) el.scrollIntoView({ block: 'center', inline: 'center' })
    return !!el
  })()`)
  await sleep(1200)
  await page.screenshot(OUT + '/3-view-alloc.png')

  /* 进改单态看 editting 网格 */
  await page.eval(`(function(){
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
    if (b && !b.disabled) b.click(); return true })()`)
  await sleep(9000)
  const EDIT = `(function(){
    const ins = [...document.querySelectorAll('input.cell-input.cell-qty')]
    const ups = ins.filter(i => i.classList.contains('alloc-up'))
    const dns = ins.filter(i => i.classList.contains('alloc-down'))
    const g = el => el ? { v: el.value, title: el.title, color: getComputedStyle(el).color } : null
    return { n: ins.length, up: ups.length, down: dns.length, a: g(ups[0] || null), b: g(dns[0] || null) }
  })()`
  console.log('④ 改单态染色:', JSON.stringify(await page.eval(EDIT)))
  await page.screenshot(OUT + '/4-edit-alloc.png')

  console.log('⑤ page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 400))
} catch (e) {
  console.log('探针异常:', e && e.message)
} finally {
  await br.close()
}
