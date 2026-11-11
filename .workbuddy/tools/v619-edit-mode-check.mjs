/**
 * v619 补测：**编辑态**（改单）下期次胶囊放宽后，工具栏是否折行。
 * 查看态已过；编辑态第一行多一个「工具箱」按钮，是最坏态。
 * 只读：进改单后不做任何写入，最后点取消退出。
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
  if (b.disabled) return JSON.stringify({ ok: false, why: 'disabled' })
  b.click(); return JSON.stringify({ ok: true }) })()`

const JS_EDIT_READY = `(() => JSON.stringify({ ok: !!document.querySelector('.edit-grid-wrap'),
  rows: document.querySelectorAll('.edit-grid-wrap tbody tr').length }))()`

const JS_TB = `(() => {
  const s = document.querySelector('.sel-period')
  const tbs = [...document.querySelectorAll('.card.toolbar')]
  if (!s || !tbs.length) return JSON.stringify({ ok: false })
  const tb = tbs[0]
  const r = tb.getBoundingClientRect()
  return JSON.stringify({ ok: true, vw: window.innerWidth,
    selW: +s.getBoundingClientRect().width.toFixed(1), maxW: getComputedStyle(s).maxWidth,
    tbH: +r.height.toFixed(1), wrapped: r.height > 72,
    tbClass: tb.className })
})()`

const JS_EXIT = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn')].find(x => /取消/.test(x.textContent || '') && x.offsetParent !== null)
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

console.log('进入改单:', await page.eval(JS_ENTER_EDIT))
await sleep(1400)
const c = JSON.parse(await page.eval(JS_CONFIRM_OK))
if (c.ok) { console.log('确认:', JSON.stringify(c)); await sleep(2600) }
let ed = { ok: false }
for (let i = 0; i < 20; i++) {
  ed = JSON.parse(await page.eval(JS_EDIT_READY))
  if (ed.ok && ed.rows > 0) break
  await sleep(700)
}
console.log('编辑态就绪:', JSON.stringify(ed))

const rows = []
for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
  let m = { ok: false }
  for (let i = 0; i < 12; i++) {
    m = JSON.parse(await page.eval(JS_TB))
    if (m.ok) break
    await sleep(400)
  }
  rows.push(m)
}
console.log('--- 编辑态工具栏（tbH 62=单行 / >72=折行）---')
rows.forEach(r => console.log(`vw=${r.vw} selW=${r.selW} maxW=${r.maxW} tbH=${r.tbH} wrapped=${r.wrapped}`))
console.log('退出编辑态:', await page.eval(JS_EXIT))
await sleep(1200)
process.exit(0)
