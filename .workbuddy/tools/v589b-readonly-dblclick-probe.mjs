/**
 * v589b 真机诊断：只读表格「双击数量格进入编辑」后是否自动聚焦 + 全选
 *   只读列表里数量列是 <span class="qty-num">，双击后替换为 input（v-focus）。
 *   D6：双击 ⇒ activeElement 是否为该 input 且全选；D7：输入数字能落进该格（不保存）。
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
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||""})})'

const JS_TARGET = `(() => {
  const sp = document.querySelector('.qty-num')
  if (!sp) return JSON.stringify({ ok: false, rows: document.querySelectorAll('.data-row').length })
  sp.scrollIntoView({ block: 'center' })
  const r = sp.getBoundingClientRect()
  return JSON.stringify({ ok: true, txt: (sp.innerText || '').trim(), x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
})()`

const JS_STATE = `(() => {
  const el = document.activeElement
  const inp = document.querySelector('td input.cell-qty')
  return JSON.stringify({
    activeTag: el ? el.tagName : null,
    activeCls: el ? String(el.className || '').slice(0, 50) : null,
    inputExists: !!inp,
    inputVal: inp ? inp.value : null,
    focusedInput: !!(inp && el === inp),
    start: inp ? inp.selectionStart : null,
    end: inp ? inp.selectionEnd : null,
    allSelected: !!(inp && inp.value && inp.selectionStart === 0 && inp.selectionEnd === String(inp.value).length),
    selText: inp ? String(inp.value).slice(inp.selectionStart, inp.selectionEnd) : null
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
  const dbl = async (x, y) => {
    await move(x, y); await down(x, y, 1); await up(x, y, 1); await sleep(40)
    await down(x, y, 2); await up(x, y, 2); await sleep(400)
  }

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)

  const t = JSON.parse(await page.eval(JS_TARGET))
  log('D6 目标格:', JSON.stringify(t))
  if (!t.ok) throw new Error('只读表未渲染 .qty-num')
  await dbl(t.x, t.y)
  let s = JSON.parse(await page.eval(JS_STATE))
  log('D6 双击后:', JSON.stringify(s))
  res.d6 = s.focusedInput === true && s.allSelected === true
  await page.screenshot(OUT + '/D6-双击后.png')

  // ── D8 手动 select() 看是否被立刻折叠（区分"没人调 select" vs "调了又被压回去"）
  const d8a = await page.eval(`(() => {
    const el = document.querySelector('td input.cell-qty')
    if (!el) return JSON.stringify({ ok: false })
    el.focus(); el.select()
    return JSON.stringify({ ok: true, start: el.selectionStart, end: el.selectionEnd, len: String(el.value).length })
  })()`)
  log('D8 手动 select 后(即时):', d8a)
  await sleep(200)
  const d8b = await page.eval(`(() => {
    const el = document.querySelector('td input.cell-qty')
    if (!el) return JSON.stringify({ ok: false })
    return JSON.stringify({ start: el.selectionStart, end: el.selectionEnd, len: String(el.value).length, active: document.activeElement === el })
  })()`)
  log('D8 200ms 后:', d8b)

  if (s.inputExists) {
    await page.raw.send('Input.insertText', { text: '7' })
    await sleep(500)
    const s2 = JSON.parse(await page.eval(JS_STATE))
    log('D7 键入 7 后:', JSON.stringify(s2))
    res.d7 = String(s2.inputVal) === '7'
    await page.screenshot(OUT + '/D7-键入后.png')
  } else res.d7 = false

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-5)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
log('\n=== 结果 ===')
for (const k of ['d6', 'd7']) log(k.toUpperCase(), res[k] ? 'PASS' : 'FAIL')
process.exit([res.d6, res.d7].every(Boolean) ? 0 : 1)
