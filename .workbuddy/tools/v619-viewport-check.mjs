/**
 * v619 只读测量：期次胶囊在多个视口宽度下的实际宽与工具栏是否折行。
 * 判据：selW 是否够装当前期次名；toolbar 高度是否仍单行（~62px）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_M = `(() => {
  const s = document.querySelector('.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const cs = getComputedStyle(s)
  const tb = document.querySelector('.card.toolbar')
  const cv = document.createElement('canvas').getContext('2d')
  cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
  const cur = s.options[s.selectedIndex]
  return JSON.stringify({
    ok: true, vw: window.innerWidth,
    selW: +s.getBoundingClientRect().width.toFixed(1),
    maxW: cs.maxWidth,
    cur: cur ? cur.text : null,
    textW: cur ? +cv.measureText(cur.text).width.toFixed(1) : 0,
    tbH: +tb.getBoundingClientRect().height.toFixed(1),
    // 工具栏是否折行：单行 62，折行会明显变高
    wrapped: tb.getBoundingClientRect().height > 72,
  })
})()`

const browser = await launch({})
const page = await browser.newPage()
await page.enable()
await page.goto(BASE, 3000)
console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 1800)
await page.raw.send('Page.reload', {})
await sleep(9000)

const rows = []
for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(500)
  for (let i = 0; i < 12; i++) {
    const m = JSON.parse(await page.eval(JS_M))
    if (m.ok) { rows.push(m); break }
    await sleep(400)
  }
}
console.log('--- 各视口（selW=胶囊实宽, textW=期次名文字宽, tbH=工具栏高）---')
for (const r of rows) {
  if (!r.ok) { console.log('  (no select)'); continue }
  console.log(`vw=${String(r.vw).padEnd(5)} selW=${String(r.selW).padEnd(6)} maxW=${String(r.maxW).padEnd(7)}`
    + ` textW=${String(r.textW).padEnd(6)} tbH=${String(r.tbH).padEnd(5)} wrapped=${r.wrapped}  「${r.cur}」`)
}
process.exit(0)
