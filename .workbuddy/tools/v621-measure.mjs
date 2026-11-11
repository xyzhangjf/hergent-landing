/**
 * v621 验证：视图切换并入表格工具行首位、修改日志并入主工具栏「改单」左侧、提示语改悬停浮层。
 * 判据全部真机量：行数（折没折行）、高度、浮层默认不可见 / 悬停可见、点击仍能切换视图。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'http://localhost:5173'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const fail = []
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

const JS_MEASURE = `(() => {
  const W = el => Math.round(el.getBoundingClientRect().width * 10) / 10
  const H = el => Math.round(el.getBoundingClientRect().height * 10) / 10
  function rows(el) {
    if (!el) return null
    const cs = getComputedStyle(el)
    const b = el.getBoundingClientRect()
    const top = b.top + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0)
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    const gap = parseFloat(cs.columnGap) || 0
    const kids = [...el.children].filter(k => getComputedStyle(k).display !== 'none')
      .map(k => ({ cls: String(k.className || k.tagName).slice(0, 24), w: W(k), dy: Math.round(k.getBoundingClientRect().top - top) }))
    const groups = []
    kids.forEach(k => {
      let g = groups.find(g => Math.abs(g.dy - k.dy) <= 3)
      if (!g) { g = { dy: k.dy, items: [] }; groups.push(g) }
      g.items.push(k)
    })
    groups.sort((a, b2) => a.dy - b2.dy)
    return { h: +H(el), avail: Math.round(avail), nRows: groups.length,
      rows: groups.map(g => ({ used: Math.round(g.items.reduce((s, x) => s + x.w, 0) + gap * Math.max(0, g.items.length - 1)),
        free: Math.round(avail - g.items.reduce((s, x) => s + x.w, 0) - gap * Math.max(0, g.items.length - 1)),
        kids: g.items.map(x => x.cls + ':' + x.w).join(' ') })) }
  }
  const out = { build: window.__HG_BUILD__, vw: innerWidth }
  out.oldSegRow = !!document.querySelector('.view-seg-row')
  const wrap = document.querySelector('.view-seg-wrap')
  const seg = document.querySelector('.view-seg')
  const tip = document.querySelector('.seg-tip')
  if (seg) out.seg = { w: +W(seg), h: +H(seg) }
  if (wrap) out.wrapTop = +wrap.getBoundingClientRect().top.toFixed(1)
  if (tip) {
    const cs = getComputedStyle(tip)
    const b = tip.getBoundingClientRect()
    out.tip = { opacity: cs.opacity, vis: cs.visibility, w: +W(tip), h: +H(tip),
      left: +b.left.toFixed(1), top: +b.top.toFixed(1), right: +b.right.toFixed(1),
      inViewport: b.top > 0 && b.bottom < innerHeight && b.left >= 0 && b.right <= innerWidth }
  }
  const gcr = document.querySelector('.grid-area .grid-ctl-row'); out.gridCtl = rows(gcr)
  const tb = document.querySelector('.toolbar'); out.toolbar = rows(tb)
  const lb = document.querySelector('.toolbar .log-btn')
  out.logBtn = lb ? { w: +W(lb), h: +H(lb), txt: lb.innerText.trim() } : null
  // 修改日志 与 改单 的相邻关系（横向顺序 + 顶边差）
  const eb = [...document.querySelectorAll('.toolbar .btn')].find(b => /^改单$/.test(b.innerText.trim()))
  out.editBtn = eb ? { w: +W(eb), left: +eb.getBoundingClientRect().left.toFixed(1), top: +eb.getBoundingClientRect().top.toFixed(1) } : null
  if (lb && eb) {
    out.logOrder = lb.getBoundingClientRect().right <= eb.getBoundingClientRect().left + 0.5 ? 'before' : 'after'
    out.logGapToEdit = +((eb.getBoundingClientRect().left - lb.getBoundingClientRect().right)).toFixed(1)
    out.logTopDelta = +Math.abs(lb.getBoundingClientRect().top - eb.getBoundingClientRect().top).toFixed(1)
  }
  // 页面主内容高度（衡量"省了一行"）
  out.pageH = document.documentElement.scrollHeight
  return JSON.stringify(out)
})()`

const JS_TOGGLE_VIEW = `(m => { const b = [...document.querySelectorAll('.view-seg button')].find(x => x.textContent.trim() === m); if (!b) return 'no-btn'; b.click(); return 'ok:' + document.querySelector('.view-seg button.on').textContent.trim() })`

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 2500)
log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 2500)
await page.raw.send('Page.reload', {})
await sleep(12000)

for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  const d = JSON.parse(await page.eval(JS_MEASURE))
  log('===== vw', w, d.build, 'pageH', d.pageH, 'oldSegRow', d.oldSegRow)
  log(' toolbar h=%s nRows=%s', d.toolbar.h, d.toolbar.nRows)
  log(' gridCtl h=%s nRows=%s avail=%s seg=%s', d.gridCtl.h, d.gridCtl.nRows, d.gridCtl.avail, JSON.stringify(d.seg))
  d.gridCtl.rows.forEach(g => log('   row used=%s free=%s | %s', g.used, g.free, g.kids))
  log(' logBtn', JSON.stringify(d.logBtn), 'order', d.logOrder, 'gap', d.logGapToEdit, 'topΔ', d.logTopDelta)
  log(' tip', JSON.stringify(d.tip))
}
