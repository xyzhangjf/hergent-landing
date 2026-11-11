/**
 * v842 验收探针：期次胶囊在五档视口下是否**整句装得下**且工具栏不折行。
 *
 * 做法：不改线上构建，只往页面注入 v842 的等价 CSS（与 Forecast.vue 里 .sel-period / 两条 @media 逐字对应），
 * 再量真实布局。这样上线前就能拿到真实数字，而不是拿源码推算。
 *
 * 判据：
 *   F-<vw>  该档 selW ≥ textW + paddingLeft + paddingRight（自绘箭头已含在 padding 里，不再有箭头预留）
 *   H-<vw>  工具栏高度 ≤ 72（单行，不折）
 *   N-<vw>  窄档（≤1369）允许截断，但 selW 必须等于该档规则值 160（证明规则生效、没有被别处压掉）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v842'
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

const ARROW = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' "
  + "viewBox='0 0 24 24' fill='none' stroke='%238a8a92' stroke-width='2.2' stroke-linecap='round' "
  + "stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")"

// 与 Forecast.vue v842 改动逐字对应
const CSS = `
select.sel-period{
  max-width:212px!important;padding:0 20px 0 6px!important;
  -webkit-appearance:none!important;appearance:none!important;
  background-image:${ARROW}!important;
  background-repeat:no-repeat!important;background-position:right 4px center!important;
}
@media(max-width:1459px){ select.sel-period{max-width:212px!important} }
@media(max-width:1369px){ select.sel-period{max-width:160px!important} }
`
const JS_CSS = `(() => {
  let s = document.getElementById('__v842css')
  if (!s) { s = document.createElement('style'); s.id = '__v842css'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(CSS)}
  return 1
})()`

/* 自然宽 = max-width:none 时的实宽。必须用 setProperty(...,'important') ——
   v842 踩过：内联普通声明压不过样式表里的 !important（注入的媒体查询就带 !important），
   量出来的是「被裁后的宽度」，于是拿到一个「够装」的假绿。 */
const JS_NATURAL = `(() => {
  const s = document.querySelector('select.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const cs = getComputedStyle(s)
  s.style.setProperty('max-width', 'none', 'important')
  const w0 = +s.getBoundingClientRect().width.toFixed(1)
  s.style.removeProperty('max-width')
  // 同字体 span 实测文字宽：与 select 自然宽之差 = 浏览器给 select 的内部预留
  const cv = document.createElement('canvas').getContext('2d')
  cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
  let worst = 0, worstT = ''
  for (const o of s.options) { const w = cv.measureText(o.text).width; if (w > worst) { worst = w; worstT = o.text } }
  const sp = document.createElement('span')
  sp.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:nowrap;font:' + cs.font
  sp.textContent = worstT
  document.body.appendChild(sp)
  const spanW = +sp.getBoundingClientRect().width.toFixed(1)
  sp.remove()
  return JSON.stringify({ ok: true, w0, spanW, padL: parseFloat(cs.paddingLeft),
    padR: parseFloat(cs.paddingRight), maxW: cs.maxWidth })
})()`

const JS_MEASURE = `(() => {
  const s = document.querySelector('select.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const cs = getComputedStyle(s)
  const tb = document.querySelector('.card.toolbar')
  const cv = document.createElement('canvas').getContext('2d')
  cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
  let worst = 0, worstT = ''
  for (const o of s.options) { const w = cv.measureText(o.text).width; if (w > worst) { worst = w; worstT = o.text } }
  const padL = parseFloat(cs.paddingLeft) || 0
  const padR = parseFloat(cs.paddingRight) || 0
  const r = s.getBoundingClientRect()
  return JSON.stringify({
    ok: true, vw: window.innerWidth,
    selW: +r.width.toFixed(1), textW: +worst.toFixed(2), longest: worstT,
    padL, padR, maxW: cs.maxWidth,
    innerW: +(r.width - padL - padR).toFixed(2),
    tbH: +tb.getBoundingClientRect().height.toFixed(1),
    arrow: cs.backgroundImage.indexOf('svg') >= 0,
  })
})()`

const fail = []
const chk = (n, c, d = '') => { if (c) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  console.log('线上构建:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))

  await page.eval(JS_CSS)

  const rows = []
  for (const vw of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: vw, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(700)
    await page.eval(JS_CSS)                       // 媒体查询重算后重挂一次，确保没被清掉
    let m = { ok: false }
    for (let i = 0; i < 15 && !m.ok; i++) { await sleep(500); m = JSON.parse(await page.eval(JS_MEASURE)) }
    if (!m.ok) { console.log(`vw=${vw} 读不到 .sel-period`); continue }
    const nat = JSON.parse(await page.eval(JS_NATURAL))
    m.w0 = nat.w0; m.spanW = nat.spanW; m.natPad = nat.padL + '/' + nat.padR
    rows.push(m)
    chk('H-' + vw, m.tbH <= 72, `tbH=${m.tbH}`)
    chk('AR-' + vw, m.arrow, '')
    if (vw <= 1369) {
      chk('N-' + vw, Math.abs(m.selW - 160) < 1.5, `selW=${m.selW} 期望 160（窄档有意截断）`)
    } else {
      // 判据用**自然宽**：width:auto 时「完整显示所需宽度」就是 max-width:none 下的实宽。
      // 不能用 innerW>=textW —— 那只算了 padding，漏掉浏览器给 select 的内部预留（实测约 8-14px），
      // 会得出「够装」的假绿（v842 第一次就是这么误判的，截图一看末尾「货」还是没了）。
      chk('F-' + vw, m.w0 <= parseFloat(m.maxW), `完整需 ${m.w0}px / 上限 ${m.maxW} 余 ${(parseFloat(m.maxW) - m.w0).toFixed(1)}px`)
    }
    await page.screenshot(OUT + `/v842-${vw}.png`)
  }

  // 深色模式再看一眼箭头是否可辨（只取数据，不判定对比度）
  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(400)
  await page.raw.send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await sleep(600)
  const dark = await page.eval(`(() => {
    const s = document.querySelector('select.sel-period')
    if (!s) return '{"ok":false}'
    const cs = getComputedStyle(s)
    return JSON.stringify({ bg: cs.backgroundColor, bgImg: cs.backgroundImage.slice(0, 40), color: cs.color })
  })()`)
  console.log('深色模式:', dark)
  await page.screenshot(OUT + '/v842-dark.png')

  console.log('\n--- 汇总 ---')
  rows.forEach(r => console.log(`vw=${r.vw} selW=${r.selW} maxW=${r.maxW} 自然完整宽=${r.w0} `
    + `textW=${r.textW} ${r.w0 <= parseFloat(r.maxW) ? '✅ 整句' : '❌ 截 ' + (r.w0 - parseFloat(r.maxW)).toFixed(1) + 'px'} tbH=${r.tbH}`))
  console.log(fail.length ? 'FAILED: ' + fail.join(',') : 'ALL PASS')
  fs.writeFileSync(OUT + '/verify.json', JSON.stringify(rows, null, 2))
  process.exit(fail.length ? 1 : 0)
}
main()
