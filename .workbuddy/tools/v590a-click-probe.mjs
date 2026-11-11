/**
 * v590a 真机诊断：只读列表数量格「单击 / 双击」各自的真实行为
 *   S1 单击 ⇒ 是否进编辑？是否全选？
 *   S2 双击 ⇒ 是否进编辑？是否全选？
 *   S3 手动 select() 200ms 后是否被折叠（排除"被压回去"）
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
  const len = inp ? String(inp.value).length : 0
  return JSON.stringify({
    activeTag: el ? el.tagName : null,
    activeCls: el ? String(el.className || '').slice(0, 40) : null,
    inputExists: !!inp,
    inputVal: inp ? inp.value : null,
    focusedInput: !!(inp && el === inp),
    start: inp ? inp.selectionStart : null,
    end: inp ? inp.selectionEnd : null,
    allSelected: !!(inp && len > 0 && inp.selectionStart === 0 && inp.selectionEnd === len),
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
  const click1 = async (x, y) => { await move(x, y); await down(x, y, 1); await up(x, y, 1); await sleep(500) }
  const dbl = async (x, y) => {
    await move(x, y); await down(x, y, 1); await up(x, y, 1); await sleep(40)
    await down(x, y, 2); await up(x, y, 2); await sleep(600)
  }
  const blurAll = () => page.eval(`(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); return 'ok' })()`)

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)
  log('入口 chunk:', await page.eval(`(() => { const s=[...document.querySelectorAll('script[src]')].map(x=>x.src).join(','); return s.slice(0,200) })()`))

  const t = JSON.parse(await page.eval(JS_TARGET))
  log('目标格:', JSON.stringify(t))
  if (!t.ok) throw new Error('只读表未渲染 .qty-num')

  // ── S1 单击
  await click1(t.x, t.y)
  let s = JSON.parse(await page.eval(JS_STATE))
  log('S1 单击:', JSON.stringify(s))
  res.s1_input = s.inputExists === true
  res.s1_all = s.allSelected === true
  await page.screenshot(OUT + '/S1-单击后.png')

  // ── S2 双击（先点别处，清掉 S1 状态）
  await blurAll()
  await page.eval(`(() => { const b=document.querySelector('.page-head h1, header'); if(b) b.click(); return 'ok' })()`)
  await sleep(400)
  const t2 = JSON.parse(await page.eval(JS_TARGET))
  await dbl(t2.x, t2.y)
  s = JSON.parse(await page.eval(JS_STATE))
  log('S2 双击:', JSON.stringify(s))
  res.s2_input = s.inputExists === true
  res.s2_all = s.allSelected === true
  await page.screenshot(OUT + '/S2-双击后.png')

  // ── S3 手动 select 后是否被折叠
  const a = await page.eval(`(() => { const el=document.querySelector('td input.cell-qty'); if(!el) return '{"ok":false}';
    el.focus(); el.select(); return JSON.stringify({ok:true,start:el.selectionStart,end:el.selectionEnd,len:String(el.value).length}) })()`)
  log('S3 手动 select:', a)
  await sleep(300)
  const b = await page.eval(`(() => { const el=document.querySelector('td input.cell-qty'); if(!el) return '{"ok":false}';
    return JSON.stringify({start:el.selectionStart,end:el.selectionEnd,len:String(el.value).length,active:document.activeElement===el}) })()`)
  log('S3 300ms 后:', b)
  const s3 = JSON.parse(b)
  res.s3 = s3.active === true && s3.start === 0 && s3.end === s3.len

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-5)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
log('\n=== 结果 ===')
for (const k of ['s1_input', 's1_all', 's2_input', 's2_all', 's3']) log(k, res[k] ? 'PASS' : 'FAIL')
process.exit(0)
