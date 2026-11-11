/**
 * v590 真机验证：只读列表数量格「单击即进编辑并全选」
 *   C1 单击 ⇒ input 出现 + 全选
 *   C2 键入 7 ⇒ 值变成 7（不是 107）
 *   C3 单击下一格 ⇒ 旧格提交、新格全选
 *   C4 单击非数量格（品名）⇒ 不进编辑，只选行
 *   C5 双击仍正常（不重建 input、不出错）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v590-click'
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

// 取第 n 个数量格（跨行）
const JS_QTYS = `(() => {
  const out = []
  document.querySelectorAll('.data-row td.qty-cell').forEach((td, i) => {
    const sp = td.querySelector('.qty-num')
    const inp = td.querySelector('input.cell-qty')
    const t = sp || inp
    if (!t) return
    out.push({ i: i, txt: (sp ? sp.innerText : inp.value || '').trim() })
  })
  return JSON.stringify(out.slice(0, 12))
})()`

const JS_AT = (idx) => `(() => {
  const tds = [...document.querySelectorAll('.data-row td.qty-cell')]
  const td = tds[${idx}]
  if (!td) return JSON.stringify({ ok: false })
  const t = td.querySelector('.qty-num') || td.querySelector('input.cell-qty')
  t.scrollIntoView({ block: 'center' })
  const r = t.getBoundingClientRect()
  return JSON.stringify({ ok: true, txt: (t.innerText || t.value || '').trim(), x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
})()`

const JS_NAME_AT = `(() => {
  const el = document.querySelector('.data-row td:first-child .pname') || document.querySelector('.data-row .pname')
  if (!el) return JSON.stringify({ ok: false })
  el.scrollIntoView({ block: 'center' })
  const r = el.getBoundingClientRect()
  return JSON.stringify({ ok: true, x: +(r.left + Math.min(40, r.width / 2)).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
})()`

const JS_STATE = `(() => {
  const el = document.activeElement
  const inp = document.querySelector('td input.cell-qty')
  const len = inp ? String(inp.value).length : 0
  const all = inp ? [...document.querySelectorAll('td input.cell-qty')] : []
  return JSON.stringify({
    activeTag: el ? el.tagName : null,
    inputCount: all.length,
    inputExists: !!inp,
    inputVal: inp ? inp.value : null,
    focusedInput: !!(inp && el === inp),
    start: inp ? inp.selectionStart : null,
    end: inp ? inp.selectionEnd : null,
    allSelected: !!(inp && len > 0 && inp.selectionStart === 0 && inp.selectionEnd === len),
    selRowPid: (() => { const s = document.querySelector('.data-row[aria-selected="true"]'); return s ? s.getAttribute('aria-label') : null })()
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
  const dbl = async (x, y) => {
    await move(x, y); await down(x, y, 1); await up(x, y, 1); await sleep(40)
    await down(x, y, 2); await up(x, y, 2); await sleep(600)
  }

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)
  log('数量格:', await page.eval(JS_QTYS))

  // ── C1 单击第二格（第一格可能被固定列遮）⇒ 进编辑 + 全选
  const t1 = JSON.parse(await page.eval(JS_AT(0)))
  log('C1 目标:', JSON.stringify(t1))
  if (!t1.ok) throw new Error('未找到数量格')
  await click1(t1.x, t1.y)
  let s = JSON.parse(await page.eval(JS_STATE))
  log('C1 单击后:', JSON.stringify(s))
  res.c1 = s.inputExists === true && s.focusedInput === true && s.allSelected === true
  await page.screenshot(OUT + '/C1-单击后.png')

  // ── C2 键入 7 ⇒ 值应为 7（不保存）
  await page.raw.send('Input.insertText', { text: '7' })
  await sleep(400)
  s = JSON.parse(await page.eval(JS_STATE))
  log('C2 键入 7 后:', JSON.stringify(s))
  res.c2 = String(s.inputVal) === '7'
  await page.screenshot(OUT + '/C2-键入后.png')

  // ── C3 单击下一格 ⇒ 旧格提交、新格全选
  const t2 = JSON.parse(await page.eval(JS_AT(1)))
  await click1(t2.x, t2.y)
  s = JSON.parse(await page.eval(JS_STATE))
  log('C3 点下一格:', JSON.stringify(s), 'target=', t2.txt)
  res.c3 = s.inputCount === 1 && s.allSelected === true
  await page.screenshot(OUT + '/C3-换格后.png')

  // ── C4 单击品名 ⇒ 不进编辑，只选行
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  const nm = JSON.parse(await page.eval(JS_NAME_AT))
  if (nm.ok) {
    await click1(nm.x, nm.y)
    s = JSON.parse(await page.eval(JS_STATE))
    log('C4 点品名:', JSON.stringify(s))
    res.c4 = s.inputCount === 0 && !!s.selRowPid
    await page.screenshot(OUT + '/C4-点品名.png')
  } else res.c4 = false

  // ── C5 双击仍正常
  const t3 = JSON.parse(await page.eval(JS_AT(2)))
  await dbl(t3.x, t3.y)
  s = JSON.parse(await page.eval(JS_STATE))
  log('C5 双击:', JSON.stringify(s))
  res.c5 = s.inputCount === 1 && s.allSelected === true && s.focusedInput === true
  await page.screenshot(OUT + '/C5-双击.png')

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-5)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
log('\n=== 结果 ===')
for (const k of ['c1', 'c2', 'c3', 'c4', 'c5']) log(k.toUpperCase(), res[k] ? 'PASS' : 'FAIL')
process.exit(0)
