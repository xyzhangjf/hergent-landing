/**
 * v619 验证：期次胶囊宽度（用户报「期次名称没有全部显示」）。
 * 判据
 *   Z0 构建号 v619
 *   A1 默认档（1600）胶囊宽度 ≥ 装下当前期次名所需，工具栏单行
 *   B1 五档视口（1600/1512/1440/1366/1280）工具栏均单行（tbH ≈ 62）
 *   B2 各档胶囊实宽落在该档规则区间内
 *   D1 零页面报错
 * 只读：不改任何数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v619'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = []
const log = (...a) => console.log(...a)
const chk = (name, cond, detail = '') => {
  if (cond) log('PASS', name, detail)
  else { fail.push(name); log('FAIL', name, detail) }
}

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`

const JS_M = `(() => {
  const s = document.querySelector('.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const cs = getComputedStyle(s)
  const tb = document.querySelector('.card.toolbar')
  const cv = document.createElement('canvas').getContext('2d')
  cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
  const cur = s.options[s.selectedIndex]
  const textW = cur ? +cv.measureText(cur.text).width.toFixed(1) : 0
  const padL = parseFloat(cs.paddingLeft) || 0
  const padR = parseFloat(cs.paddingRight) || 0
  const rect = s.getBoundingClientRect()
  return JSON.stringify({
    ok: true, vw: window.innerWidth,
    selW: +rect.width.toFixed(1), maxW: cs.maxWidth,
    cur: cur ? cur.text : null, textW,
    needW: +(textW + padL + padR + 24).toFixed(1),
    tbH: +tb.getBoundingClientRect().height.toFixed(1),
    tbWrapped: tb.getBoundingClientRect().height > 72,
    x: Math.round(rect.left), y: Math.round(rect.top),
    w: Math.round(rect.width),
  })
})()`

const JS_LONGEST = `(() => {
  const s = document.querySelector('.sel-period')
  const cv = document.createElement('canvas').getContext('2d')
  const cs = getComputedStyle(s)
  cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
  return JSON.stringify([...s.options].map(o => ({ t: o.text, w: +cv.measureText(o.text).width.toFixed(1) }))
    .sort((a, b) => b.w - a.w).slice(0, 3))
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)

  const build = await page.eval(`(() => document.documentElement.dataset.build || window.__HG_BUILD__ || '?')()`)
  log('构建号:', build)
  chk('Z0', String(build).indexOf('v619') >= 0, 'build=' + build)
  await page.eval(JS_HOOK)

  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: 1600, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(800)

  let m = { ok: false }
  for (let i = 0; i < 20; i++) {
    m = JSON.parse(await page.eval(JS_M))
    if (m.ok) break
    await sleep(600)
  }
  chk('A1', m.ok && m.selW >= m.needW && !m.tbWrapped,
    `selW=${m.selW} needW≈${m.needW} textW=${m.textW} tbH=${m.tbH}`)
  log('最长的 3 个期次名:', await page.eval(JS_LONGEST))
  await page.screenshot(OUT + '/A2-期次胶囊完整显示.png')
  log('截图:', OUT + '/A2-期次胶囊完整显示.png')

  const band = { 1600: [196, 210], 1512: [196, 210], 1440: [184, 194], 1366: [184, 194], 1280: [140, 154] }
  const rows = []
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(600)
    let r = { ok: false }
    for (let i = 0; i < 12; i++) {
      r = JSON.parse(await page.eval(JS_M))
      if (r.ok) break
      await sleep(400)
    }
    rows.push(r)
    const [lo, hi] = band[w]
    chk('B1-' + w, r.ok && !r.tbWrapped && r.tbH <= 72,
      `tbH=${r.tbH} wrapped=${r.tbWrapped}`)
    chk('B2-' + w, r.ok && r.selW >= lo && r.selW <= hi,
      `selW=${r.selW} 期望 ${lo}-${hi} textW=${r.textW} needW≈${r.needW}`)
  }

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('D1', errs.length === 0, JSON.stringify(errs).slice(0, 300))

  log('--- 汇总 ---')
  rows.forEach(r => log(`vw=${r.vw} selW=${r.selW} maxW=${r.maxW} textW=${r.textW} needW≈${r.needW} tbH=${r.tbH}`))
  log(fail.length ? 'FAILED: ' + fail.join(',') : 'ALL PASS')
  process.exit(fail.length ? 1 : 0)
}
main()
