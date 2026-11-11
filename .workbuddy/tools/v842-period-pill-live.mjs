/**
 * v842 上线后实测：**不注入任何 CSS**，直接量 hergent.cn 线上真实生效的期次胶囊。
 *
 * 与 v842-period-pill-verify.mjs 的区别：那个是上线前「注入等价 CSS 看效果」，
 * 这个只读线上构建 —— 证明的是「修复真的在线上跑起来了」，而不是「修复写法理论上对」。
 *
 * 判据（≥1370 档，要求整句装下）：
 *   F-<vw>   自然完整宽 w0 ≤ 该档 max-width（width:auto 时 w0 就是「整句所需宽度」）
 *   AR-<vw>  自绘箭头 background-image 含 svg
 *   H-<vw>   工具栏高 ≤ 72（单行不折）
 *   N-<vw>   ≤1369 档允许截断，但 selW 必须等于该档规则值（证明规则生效）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/tmp/v842-live'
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
    padL, padR, maxW: cs.maxWidth, fontSize: cs.fontSize,
    tbH: tb ? +tb.getBoundingClientRect().height.toFixed(1) : -1,
    arrow: cs.backgroundImage.indexOf('svg') >= 0,
    native: cs.appearance + '/' + cs.webkitAppearance,
  })
})()`

const JS_NATURAL = `(() => {
  const s = document.querySelector('select.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  s.style.setProperty('max-width', 'none', 'important')
  const w0 = +s.getBoundingClientRect().width.toFixed(1)
  s.style.removeProperty('max-width')
  return JSON.stringify({ ok: true, w0 })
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

  const rows = []
  for (const vw of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: vw, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(800)
    let m = { ok: false }
    for (let i = 0; i < 15 && !m.ok; i++) { await sleep(500); m = JSON.parse(await page.eval(JS_MEASURE)) }
    if (!m.ok) { console.log(`vw=${vw} 读不到 .sel-period`); continue }
    m.w0 = JSON.parse(await page.eval(JS_NATURAL)).w0
    rows.push(m)
    chk('H-' + vw, m.tbH > 0 && m.tbH <= 72, `tbH=${m.tbH}`)
    chk('AR-' + vw, m.arrow, '')
    if (vw <= 1369) {
      chk('N-' + vw, m.selW < parseFloat(m.maxW) + 1, `selW=${m.selW} maxW=${m.maxW}（窄档有意截断，证明规则生效）`)
    } else {
      chk('F-' + vw, m.w0 <= parseFloat(m.maxW), `整句需 ${m.w0}px / 上限 ${m.maxW} 余 ${(parseFloat(m.maxW) - m.w0).toFixed(1)}px`)
    }
    await page.screenshot(OUT + `/live-${vw}.png`)
  }

  console.log('\n--- 汇总 ---')
  rows.forEach(r => console.log(`vw=${r.vw} selW=${r.selW} maxW=${r.maxW} 整句宽=${r.w0} `
    + `font=${r.fontSize} ${parseFloat(r.maxW) >= r.w0 ? '✅ 整句' : '❌ 截 ' + (r.w0 - parseFloat(r.maxW)).toFixed(1) + 'px'} tbH=${r.tbH}`))
  console.log(fail.length ? 'FAILED: ' + fail.join(',') : 'ALL PASS')
  fs.writeFileSync(OUT + '/live.json', JSON.stringify(rows, null, 2))
  process.exit(fail.length ? 1 : 0)
}
main()
