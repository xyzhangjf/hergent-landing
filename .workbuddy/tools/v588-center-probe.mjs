/**
 * v588 真机验证：冲刺看板浮层「自动居中」
 *   P1 1600 宽：浮层水平中心 = 视口中心（±1.5px），左右边距近似相等
 *   P2 1280 窄屏：仍居中且不溢出（左右各 ≥12px）
 *   P3 全屏态：同样居中（全屏层是 fixed inset:0，浮层 z-index 1250 在其上）
 *   P4 垂直锚定没被破坏：向上弹时 popBottom 距胶囊 top ≈ 6px（不是飘到屏幕中间）
 * 只读量几何，不做任何写操作。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v588-center'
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

const JS_GEO = `(() => {
  const chip = document.querySelector('.sprint-chip')
  const pop = document.querySelector('.sprint-pop')
  if (!chip) return JSON.stringify({ chip: false, tail: (document.body.innerText || '').slice(-120) })
  const cr = chip.getBoundingClientRect()
  const out = {
    chip: true,
    vw: window.innerWidth, vh: window.innerHeight,
    cx: +(cr.left + cr.width / 2).toFixed(1), cy: +(cr.top + cr.height / 2).toFixed(1),
    chipTop: +cr.top.toFixed(1),
    pop: !!pop
  }
  if (pop) {
    const pr = pop.getBoundingClientRect()
    const cs = getComputedStyle(pop)
    out.popW = +pr.width.toFixed(1)
    out.popH = +pr.height.toFixed(1)
    out.popLeft = +pr.left.toFixed(1)
    out.popRight = +(window.innerWidth - pr.right).toFixed(1)
    out.popCx = +(pr.left + pr.width / 2).toFixed(1)
    out.dCenter = +(pr.left + pr.width / 2 - window.innerWidth / 2).toFixed(2)
    out.dMargin = +(pr.left - (window.innerWidth - pr.right)).toFixed(2)
    out.popBottom = +pr.bottom.toFixed(1)
    out.gapToChip = +(cr.top - pr.bottom).toFixed(1)
    out.left = cs.left; out.transform = cs.transform
    out.overflowX = pr.left < 12 || pr.right > window.innerWidth - 12
    out.inViewport = pr.top >= -1 && pr.bottom <= window.innerHeight + 1
  }
  return JSON.stringify(out)
})()`

const JS_SCROLL = `(()=>{var c=document.querySelector('.sprint-chip');if(!c)return 'NO_CHIP';c.scrollIntoView({block:'center'});return 'OK'})()`
const JS_AWAY = `(()=>{window.dispatchEvent(new Event('resize'));return 1})()`

let browser
const log = (...a) => console.log(...a)
const res = {}
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  const viewport = (w, h) => page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })

  await viewport(1600, 950)
  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(3500)

  await page.eval(JS_SCROLL)
  await sleep(700)
  await move(40, 260)
  await sleep(300)

  // ── P1 1600 宽
  let g = JSON.parse(await page.eval(JS_GEO))
  log('P1 1600:', JSON.stringify(g))
  res.p1 = g.chip === true && g.pop === true && Math.abs(g.dCenter) <= 1.5 && Math.abs(g.dMargin) <= 2
  if (g.chip) {
    await move(g.cx, g.cy)
    await sleep(600)
    g = JSON.parse(await page.eval(JS_GEO))
    log('P1 悬停后:', JSON.stringify(g))
    res.p1 = g.pop === true && Math.abs(g.dCenter) <= 1.5 && Math.abs(g.dMargin) <= 2
    await page.screenshot(OUT + '/真机-1600-浮层居中.png')
  }

  // ── P4 垂直锚定（向上弹，间隔 6px）
  const upAnchored = g.gapToChip !== undefined && Math.abs(g.gapToChip) <= 8
  log('P4 垂直锚定:', JSON.stringify({ gapToChip: g.gapToChip, popBottom: g.popBottom, chipTop: g.chipTop }))
  res.p4 = upAnchored

  // ── P2 1280 窄屏
  await move(40, 240)
  await sleep(700)
  await viewport(1280, 800)
  await sleep(600)
  await page.eval(JS_SCROLL)
  await sleep(500)
  await move(40, 240)
  await sleep(300)
  let n = JSON.parse(await page.eval(JS_GEO))
  log('P2 1280 初:', JSON.stringify({ chip: n.chip, cx: n.cx, cy: n.cy }))
  if (n.chip) {
    await move(n.cx, n.cy)
    await sleep(600)
    n = JSON.parse(await page.eval(JS_GEO))
    log('P2 1280 悬停:', JSON.stringify(n))
    res.p2 = n.pop === true && Math.abs(n.dCenter) <= 1.5 && n.overflowX === false
    await page.screenshot(OUT + '/真机-1280-浮层居中.png')
  } else res.p2 = false

  // ── P3 全屏态
  await move(40, 240)
  await sleep(600)
  const fsClicked = await page.eval(`(() => {
    const b = document.querySelector('.grid-fs-btn')
    if (!b) return 'NO_FS_BTN'
    b.click(); return 'CLICKED'
  })()`)
  log('点全屏:', fsClicked)
  await sleep(1500)
  await page.eval(JS_SCROLL)
  await sleep(700)
  await move(40, 240)
  await sleep(300)
  let f = JSON.parse(await page.eval(JS_GEO))
  log('P3 全屏初:', JSON.stringify({ chip: f.chip, cx: f.cx, cy: f.cy }))
  if (f.chip) {
    await move(f.cx, f.cy)
    await sleep(700)
    f = JSON.parse(await page.eval(JS_GEO))
    log('P3 全屏悬停:', JSON.stringify(f))
    res.p3 = f.pop === true && Math.abs(f.dCenter) <= 1.5 && f.overflowX === false
    await page.screenshot(OUT + '/真机-全屏-浮层居中.png')
  } else res.p3 = false

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-4)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}

log('\n=== 结果 ===')
for (const k of ['p1', 'p2', 'p3', 'p4']) log(k.toUpperCase(), res[k] ? 'PASS' : 'FAIL')
process.exit(Object.values(res).every(Boolean) ? 0 : 1)
