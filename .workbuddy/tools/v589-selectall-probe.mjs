/**
 * v589 真机诊断：编辑态「单击某格是否全选数字」
 *   D1 单击数量格 ⇒ 读 selectionStart/End/admin数（期望 === value.length，即全选）
 *   D2 再点同一格 ⇒ 应为"输入态"：光标落在点击处（不全选）
 *   D3 单击单价/其它数字列 ⇒ 同样应全选
 *   D4 单击一个**新**格（用键盘先跳到别处再点回来）⇒ 仍应全选
 * 只用真实鼠标 Input.dispatchMouseEvent。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v589-selectall'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s,detail:d.detail||d.message||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||"",tenant:d.tenant_id})})'

/* 返回：第一个有值的数量格的屏幕坐标 + 所有数字格的清单 */
const JS_QTY = `(() => {
  const list = [...document.querySelectorAll('input.cell-qty, input.cell-num')]
  const withVal = list.filter(el => String(el.value || '').trim() !== '')
  const pick = (withVal[0] || list[0])
  if (!pick) return JSON.stringify({ ok: false, total: list.length })
  pick.scrollIntoView({ block: 'center' })
  const r = pick.getBoundingClientRect()
  return JSON.stringify({
    ok: true,
    total: list.length, withVal: withVal.length,
    cls: pick.className, val: pick.value,
    x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1),
    w: +r.width.toFixed(1), h: +r.height.toFixed(1),
    r: pick.getAttribute('data-r'), c: pick.getAttribute('data-c')
  })
})()`

const JS_SEL = `(() => {
  const el = document.activeElement
  if (!el || el.tagName !== 'INPUT') return JSON.stringify({ focused: false, tag: el ? el.tagName : null, cls: el ? String(el.className).slice(0, 50) : null })
  return JSON.stringify({
    focused: true,
    cls: String(el.className).slice(0, 60),
    val: el.value,
    len: String(el.value || '').length,
    start: el.selectionStart, end: el.selectionEnd,
    allSelected: el.selectionStart === 0 && el.selectionEnd === String(el.value || '').length && String(el.value || '').length > 0,
    selText: String(el.value).slice(el.selectionStart, el.selectionEnd)
  })
})()`

const JS_EDIT = `(() => {
  const bs = [...document.querySelectorAll('button')]
  const b = bs.find(x => /^改单$/.test((x.innerText || '').trim()))
  if (!b) return 'NO_EDIT_BTN'
  if (b.disabled) return 'DISABLED'
  b.click(); return 'CLICKED'
})()`
const JS_CONFIRM = `(() => {
  const bs = [...document.querySelectorAll('button')]
  const b = bs.find(x => /^(仍要进入|确定|确认|继续)/.test((x.innerText || '').trim()))
  if (b) { b.click(); return 'CONFIRMED' } return 'NO_CONFIRM'
})()`
const JS_GRID = `(() => {
  const t = document.querySelector('.edit-tbl') || document.querySelector('.cross-tbl')
  if (t) t.scrollIntoView({ block: 'center' })
  return t ? 'OK' : 'NO_TBL'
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
  const down = (x, y, n = 1) => page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: n })
  const up = (x, y, n = 1) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: n })
  const clickAt = async (x, y) => { await move(x, y); await down(x, y); await sleep(60); await up(x, y); await sleep(320) }

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(3500)

  log('点改单:', await page.eval(JS_EDIT))
  await sleep(2500)
  log('确认框:', await page.eval(JS_CONFIRM))
  await sleep(2200)
  log('网格:', await page.eval(JS_GRID))
  await sleep(600)

  const q = JSON.parse(await page.eval(JS_QTY))
  log('D0 目标格:', JSON.stringify(q))
  if (!q.ok) throw new Error('没找到数字输入格')

  // ── D1 单击 ⇒ 应全选
  await clickAt(q.x, q.y)
  let s = JSON.parse(await page.eval(JS_SEL))
  log('D1 单击后:', JSON.stringify(s))
  res.d1 = s.focused === true && s.allSelected === true
  await page.screenshot(OUT + '/D1-单击后选区.png')

  // ── D2 再点同一格 ⇒ 输入态：光标落点击处，不全选
  await clickAt(q.x, q.y)
  s = JSON.parse(await page.eval(JS_SEL))
  log('D2 再点同一格:', JSON.stringify(s))
  res.d2 = s.focused === true && s.allSelected === false

  // ── D3 先点页面别处（离开输入态），再点回原格 ⇒ 应全选
  await clickAt(1200, 200)
  await sleep(300)
  const left = JSON.parse(await page.eval(JS_SEL))
  log('D3 点别处后:', JSON.stringify(left))
  await clickAt(q.x, q.y)
  s = JSON.parse(await page.eval(JS_SEL))
  log('D3 点回原格:', JSON.stringify(s))
  res.d3 = s.focused === true && s.allSelected === true
  await page.screenshot(OUT + '/D3-离开后点回.png')

  // ── D4 点另一行的数量格 ⇒ 应全选
  const q2 = JSON.parse(await page.eval(`(() => {
    const el = document.querySelector('input.cell-qty[data-r="3"]')
    if (!el) return JSON.stringify({ ok: false })
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return JSON.stringify({ ok: true, val: el.value, x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
  })()`))
  log('D4 目标:', JSON.stringify(q2))
  if (q2.ok) {
    await clickAt(q2.x, q2.y)
    s = JSON.parse(await page.eval(JS_SEL))
    log('D4 点另一行:', JSON.stringify(s))
    res.d4 = s.focused === true && s.allSelected === true
  } else res.d4 = false

  // ── D5 加单量输入框（C_EXTRA_INPUT）⇒ 应全选
  const q3 = JSON.parse(await page.eval(`(() => {
    const el = document.querySelector('.pt-xmtd input.cell-qty')
    if (!el) return JSON.stringify({ ok: false })
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return JSON.stringify({ ok: true, val: el.value, x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
  })()`))
  log('D5 目标(加单):', JSON.stringify(q3))
  if (q3.ok) {
    await clickAt(1200, 200)
    await sleep(250)
    await clickAt(q3.x, q3.y)
    s = JSON.parse(await page.eval(JS_SEL))
    log('D5 点加单量:', JSON.stringify(s))
    res.d5 = s.focused === true && s.allSelected === true
  } else res.d5 = false

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver|Failed to resolve directive/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-4)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}

log('\n=== 结果 ===')
for (const k of ['d1', 'd2', 'd3', 'd4', 'd5']) log(k.toUpperCase(), res[k] ? 'PASS' : 'FAIL')
process.exit([res.d1, res.d2, res.d3, res.d4, res.d5].every(Boolean) ? 0 : 1)
