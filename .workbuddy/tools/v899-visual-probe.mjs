const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v899 视觉取证：把「加减单」列滚进视口，截「已分」绿按钮；再注入一枚「分摊」琥珀按钮量色。只读。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v899'
const sleep = ms => new Promise(r => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

const br = await launch({ headless: true, extraArgs: ['--window-size=2400,1100'] })
const page = await br.newPage()
await page.enable()
await page.goto(BASE + '/#/login', 6000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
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
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(9000)
await page.eval(`(function(){
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (b && !b.disabled) b.click(); return true
})()`)
await sleep(9000)

const geo = await page.eval(`(function(){
  const b = document.querySelector('.pt-alloc-btn'); if (!b) return { err: 'no-btn' }
  const td = b.closest('td'); if (!td) return { err: 'no-td' }
  td.scrollIntoView({ block: 'center', inline: 'center' })
  const R = e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }
  const t = R(td)
  return { clip: { x: Math.max(0, t.x - 150), y: Math.max(0, t.y - 28), width: t.w + 380, height: t.h + 40 } }
})()`)
if (geo && geo.clip) {
  await page.screenshot(OUT + '/edit-done.png', { clip: { ...geo.clip, scale: 4 } })
  console.log('已分截图 ok')
}

/* 注入一枚「分摊」琥珀按钮量色（真实数据本期已全部分摊，没有未分态可看） */
const injected = await page.eval(`(function(){
  const b = document.querySelector('.pt-alloc-btn'); if (!b) return { err: 'gone' }
  const clone = b.cloneNode(true)
  clone.textContent = '分摊'
  clone.className = 'pt-alloc-btn pt-alloc-todo'
  b.parentElement.appendChild(clone)
  const c = getComputedStyle(clone)
  const r = clone.getBoundingClientRect()
  const td = clone.closest('td').getBoundingClientRect()
  return { color: c.color, bg: c.backgroundColor, bd: c.borderColor,
           box: { w: +r.width.toFixed(1), h: +r.height.toFixed(1) },
           clip: { x: Math.max(0, td.x - 150), y: Math.max(0, td.y - 28), width: td.width + 380, height: td.height + 40 } }
})()`)
console.log('注入的分摊按钮:', JSON.stringify(injected))
if (injected && injected.clip) {
  await page.screenshot(OUT + '/edit-todo.png', { clip: { ...injected.clip, scale: 4 } })
  console.log('分摊截图 ok')
}
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
