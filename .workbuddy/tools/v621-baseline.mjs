/**
 * v621 量测 + 模拟：把「修改日志」插进工具栏「改单」前、把「汇总表/逐单补录」插进表格工具行「缩放」前，
 * 会不会把这两条行挤成两行（DOM 克隆注入，不动源码，只读）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

/** 按内容顶边分组（容差 3px ⇒ 1px 的分隔条不会自成一行），算每行占宽与剩余 */
const JS_MEASURE = `(() => {
  const W = el => Math.round(el.getBoundingClientRect().width * 10) / 10
  function rows(el) {
    const cs = getComputedStyle(el)
    const b = el.getBoundingClientRect()
    const top = b.top + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0)
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    const gap = parseFloat(cs.columnGap) || 0
    const kids = [...el.children].filter(k => getComputedStyle(k).display !== 'none').map(k => ({
      cls: String(k.className || k.tagName).slice(0, 26), w: W(k),
      dy: Math.round(k.getBoundingClientRect().top - top),
    }))
    const groups = []
    kids.forEach(k => {
      let g = groups.find(g => Math.abs(g.dy - k.dy) <= 3)
      if (!g) { g = { dy: k.dy, items: [] }; groups.push(g) }
      g.items.push(k)
    })
    groups.sort((a, b2) => a.dy - b2.dy)
    return { h: Math.round(b.height * 10) / 10, avail: Math.round(avail), gap,
      groups: groups.map(g => ({ dy: g.dy, used: Math.round(g.items.reduce((s, x) => s + x.w, 0) + gap * Math.max(0, g.items.length - 1)),
        free: Math.round(avail - g.items.reduce((s, x) => s + x.w, 0) - gap * Math.max(0, g.items.length - 1)),
        kids: g.items.map(x => x.cls + ':' + x.w).join(' ') })) }
  }
  const out = { build: window.__HG_BUILD__ || '?', vw: innerWidth }
  const tb = document.querySelector('.toolbar'); if (tb) out.toolbar = rows(tb)
  const vsr = document.querySelector('.view-seg-row'); out.viewSegRow = vsr ? { h: Math.round(vsr.getBoundingClientRect().height) } : null
  const gcr = document.querySelector('.grid-area .grid-ctl-row'); if (gcr) out.gridCtl = rows(gcr)
  return JSON.stringify(out)
})()`

/** 模拟：克隆「修改日志」插到 .tb-act 的「改单」前；克隆「汇总表/逐单补录」插到 .grid-ctl-row 首位 */
const JS_SIMULATE = `(() => {
  const W = el => Math.round(el.getBoundingClientRect().width * 10) / 10
  const logBtn = document.querySelector('.view-seg-row .log-btn')
  const seg = document.querySelector('.view-seg')
  const act = document.querySelector('.tb-act')
  const gcr = document.querySelector('.grid-area .grid-ctl-row')
  const res = {}
  if (logBtn && act) {
    const c = logBtn.cloneNode(true); c.id = 'sim-log'
    const editBtn = [...act.querySelectorAll('button')].find(b => /^改单$/.test(b.innerText.trim()))
    act.insertBefore(c, editBtn || null)
    res.logBtnW = W(c)
    res.toolbarH = Math.round(document.querySelector('.toolbar').getBoundingClientRect().height * 10) / 10
  }
  if (seg && gcr) {
    const c = seg.cloneNode(true); c.id = 'sim-seg'
    c.style.marginBottom = '0'
    gcr.insertBefore(c, gcr.firstChild)
    res.segW = W(c); res.segH = Math.round(c.getBoundingClientRect().height * 10) / 10
    res.gridCtlH = Math.round(gcr.getBoundingClientRect().height * 10) / 10
  }
  return JSON.stringify(res)
})()`

const JS_RESET = `(() => { ['sim-log','sim-seg'].forEach(id => { const e = document.getElementById(id); if (e) e.remove() }); return 'reset' })()`

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 3000)
log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 1800)
await page.raw.send('Page.reload', {})
await sleep(9500)

for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.eval(JS_RESET)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(800)
  const d = JSON.parse(await page.eval(JS_MEASURE))
  log('===== vw', w, d.build, 'viewSegRow.h', d.viewSegRow && d.viewSegRow.h)
  log(' toolbar h=%s avail=%s', d.toolbar.h, d.toolbar.avail)
  d.toolbar.groups.forEach(g => log('   row dy=%s used=%s free=%s | %s', g.dy, g.used, g.free, g.kids))
  log(' gridCtl h=%s avail=%s', d.gridCtl.h, d.gridCtl.avail)
  d.gridCtl.groups.forEach(g => log('   row dy=%s used=%s free=%s | %s', g.dy, g.used, g.free, g.kids))
  const s = JSON.parse(await page.eval(JS_SIMULATE))
  log(' SIM: logBtnW=%s toolbarH=%s | segW=%s segH=%s gridCtlH=%s', s.logBtnW, s.toolbarH, s.segW, s.segH, s.gridCtlH)
}
await page.eval(JS_RESET)
