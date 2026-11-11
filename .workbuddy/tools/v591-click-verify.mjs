/**
 * v591 真机验证：只读列表数量格「单击 = 进编辑 + 全选」是否在**全新会话**里成立
 *   K0 构建号（document.documentElement.dataset.build）必须是 v591
 *   K1 单击第一格 ⇒ input 出现 + 全选
 *   K2 键入 7 ⇒ 值 7（不是 107）
 *   K3 单击第二格 ⇒ 新格全选、只有 1 个 input
 *   K4 单击第三格（空值格）⇒ 也能进编辑
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v591-click'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s,detail:d.detail||d.message||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||""})})'

const JS_AT = (idx) => `(() => {
  const tds = [...document.querySelectorAll('.data-row td.qty-cell')]
  const td = tds[${idx}]
  if (!td) return JSON.stringify({ ok: false, total: tds.length })
  const t = td.querySelector('.qty-num') || td.querySelector('input.cell-qty')
  t.scrollIntoView({ block: 'center' })
  const r = t.getBoundingClientRect()
  return JSON.stringify({ ok: true, txt: (t.innerText || t.value || '').trim(), x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
})()`

const JS_STATE = `(() => {
  const el = document.activeElement
  const inp = document.querySelector('td input.cell-qty')
  const len = inp ? String(inp.value).length : 0
  return JSON.stringify({
    build: document.documentElement.dataset.build || null,
    activeTag: el ? el.tagName : null,
    inputCount: document.querySelectorAll('td input.cell-qty').length,
    inputExists: !!inp, inputVal: inp ? inp.value : null,
    focusedInput: !!(inp && el === inp),
    start: inp ? inp.selectionStart : null, end: inp ? inp.selectionEnd : null,
    allSelected: !!(inp && len > 0 && inp.selectionStart === 0 && inp.selectionEnd === len)
  })
})()`

let browser
const log = (...a) => console.log(...a)
const res = {}
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  const down = (x, y, n) => page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: n })
  const up = (x, y, n) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: n })
  const click1 = async (x, y) => { await move(x, y); await down(x, y, 1); await up(x, y, 1); await sleep(450) }

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)
  let s = JSON.parse(await page.eval(JS_STATE))
  log('K0 构建号:', s.build, '| entry:', await page.eval(`(()=>{const e=[...document.querySelectorAll('script[src]')].pop();return e?e.src:''})()`))
  res.k0 = s.build === 'v591'

  const t1 = JSON.parse(await page.eval(JS_AT(0)))
  await click1(t1.x, t1.y)
  s = JSON.parse(await page.eval(JS_STATE))
  log('K1 单击:', JSON.stringify(s))
  res.k1 = s.focusedInput && s.allSelected
  await page.screenshot(OUT + '/K1-单击.png')

  await page.raw.send('Input.insertText', { text: '7' })
  await sleep(400)
  s = JSON.parse(await page.eval(JS_STATE))
  log('K2 键入 7:', JSON.stringify(s))
  res.k2 = String(s.inputVal) === '7'
  await page.screenshot(OUT + '/K2-键入.png')

  const t2 = JSON.parse(await page.eval(JS_AT(1)))
  await click1(t2.x, t2.y)
  s = JSON.parse(await page.eval(JS_STATE))
  log('K3 第二格:', JSON.stringify(s))
  res.k3 = s.inputCount === 1 && s.focusedInput && s.allSelected

  const t3 = JSON.parse(await page.eval(JS_AT(4)))
  await click1(t3.x, t3.y)
  s = JSON.parse(await page.eval(JS_STATE))
  log('K4 第五格:', JSON.stringify(s), 'target=', t3.txt)
  res.k4 = s.inputCount === 1 && s.focusedInput === true
  await page.screenshot(OUT + '/K4-第五格.png')

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-5)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
log('\n=== 结果 ===')
for (const k of ['k0', 'k1', 'k2', 'k3', 'k4']) log(k.toUpperCase(), res[k] ? 'PASS' : 'FAIL')
process.exit(0)
