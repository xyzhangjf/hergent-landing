/**
 * v619 基线对比：编辑态工具栏高度 —— 现状（v619 放宽）vs 强制 150（v618 口径）。
 * 同一构建、同一时刻，只改内联 maxWidth ⇒ 唯一变量就是胶囊宽度。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_ENTER_EDIT = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('改单') && x.offsetParent !== null)
  if (!b) return JSON.stringify({ ok: false }); b.click(); return JSON.stringify({ ok: true }) })()`

const JS_CONFIRM_OK = `(() => {
  const b = document.querySelector('.ui-cd-danger')
    || [...document.querySelectorAll('.ui-cd-box button, .imp-modal button, .modal button, [role="dialog"] button')]
        .find(x => /仍要|确定|确认|进入|继续/.test(x.textContent || ''))
  if (!b) return JSON.stringify({ ok: false })
  if (b.disabled) return JSON.stringify({ ok: false })
  b.click(); return JSON.stringify({ ok: true }) })()`

const JS_EDIT_READY = `(() => JSON.stringify({ ok: !!document.querySelector('.edit-grid-wrap'),
  rows: document.querySelectorAll('.edit-grid-wrap tbody tr').length }))()`

/* 一次量三种：现状 / 强制 150 / 强制 126 */
const JS_TRIPLE = `(() => {
  const s = document.querySelector('.sel-period')
  const tb = document.querySelector('.card.toolbar')
  if (!s || !tb) return JSON.stringify({ ok: false })
  const read = () => +tb.getBoundingClientRect().height.toFixed(1)
  s.style.maxWidth = ''
  const now = read(), nowW = +s.getBoundingClientRect().width.toFixed(1)
  s.style.maxWidth = '150px'
  const w150 = read()
  s.style.maxWidth = '126px'
  const w126 = read()
  s.style.maxWidth = ''
  return JSON.stringify({ ok: true, vw: window.innerWidth, now, nowW, w150, w126 })
})()`

const JS_EXIT = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => /取消/.test(x.textContent || '') && x.offsetParent !== null)
  if (!b) return 'no-btn'; b.click(); return 'clicked' })()`

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 3000)
console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 1800)
await page.raw.send('Page.reload', {})
await sleep(9000)
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 913, deviceScaleFactor: 1, mobile: false })
await sleep(600)

await page.eval(JS_ENTER_EDIT)
await sleep(1400)
const c = JSON.parse(await page.eval(JS_CONFIRM_OK))
if (c.ok) await sleep(2600)
let ed = { ok: false }
for (let i = 0; i < 20; i++) {
  ed = JSON.parse(await page.eval(JS_EDIT_READY))
  if (ed.ok && ed.rows > 0) break
  await sleep(700)
}
console.log('编辑态就绪:', JSON.stringify(ed))

console.log('--- 编辑态 toolbar 高（now=v619实宽 / w150=v618口径 / w126=更早）---')
for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
  const r = JSON.parse(await page.eval(JS_TRIPLE))
  console.log(`vw=${String(r.vw).padEnd(5)} now=${r.now}(w${r.nowW})  w150=${r.w150}  w126=${r.w126}`)
}
console.log('退出:', await page.eval(JS_EXIT))
process.exit(0)
