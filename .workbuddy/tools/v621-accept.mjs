/**
 * v621 验收（真机、只读）：
 *  O1 旧的整行视图切换（.view-seg-row）已不存在
 *  O2 「视图切换」在表格工具行**首位**，且紧挨其后就是「缩放」
 *  O3 「修改日志」紧贴在「改单」**左侧**、顶边对齐、间距=同行 gap
 *  T1 提示语浮层：默认不可见（opacity 0 / visibility hidden）
 *  T2 悬停胶囊后可见、在视口内、两行文案各含一条路径
 *  T3 移开鼠标后重新隐藏
 *  C1 点「逐单补录」仍能切视图（按钮 .on 跟随、草稿区可见），再切回「汇总表」
 *  P1 合计行的「另有 N 个在售商品未显示」胶囊可点（点完 showAllProducts 生效、胶囊消失）
 *  R 五档视口 toolbar / gridCtl 行高（判断有没有折行）、页面高度
 *  E 控制台零报错
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v621'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)
const fail = []
const chk = (n, ok, d = '') => { if (ok) log('PASS', n, d); else { fail.push(n); log('FAIL', n, d) } }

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

const JS_LAYOUT = `(() => {
  const R = el => { const b = el.getBoundingClientRect(); return { x:+b.left.toFixed(1), y:+b.top.toFixed(1), r:+b.right.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) } }
  const out = { build: window.__HG_BUILD__, vw: innerWidth, oldRow: !!document.querySelector('.view-seg-row') }
  const gcr = document.querySelector('.grid-area .grid-ctl-row')
  const wrap = document.querySelector('.view-seg-wrap')
  const seg = document.querySelector('.view-seg')
  const zoom = document.querySelector('.grid-area .grid-ctl-row .zoom-group')
  out.segFirst = !!(gcr && wrap && gcr.firstElementChild === wrap)
  if (wrap && zoom) out.segBeforeZoom = wrap.getBoundingClientRect().right <= zoom.getBoundingClientRect().left + 0.5
  out.seg = seg ? R(seg) : null
  out.zoom = zoom ? R(zoom) : null
  const lb = document.querySelector('.toolbar .log-btn')
  const eb = [...document.querySelectorAll('.toolbar .btn')].find(b => /^改单$/.test(b.innerText.trim()))
  if (lb && eb) {
    out.log = R(lb); out.edit = R(eb)
    out.logBefore = lb.getBoundingClientRect().right <= eb.getBoundingClientRect().left + 0.5
    out.gap = +(eb.getBoundingClientRect().left - lb.getBoundingClientRect().right).toFixed(1)
    out.topDelta = +Math.abs(lb.getBoundingClientRect().top - eb.getBoundingClientRect().top).toFixed(1)
    out.hDelta = +Math.abs(lb.getBoundingClientRect().height - eb.getBoundingClientRect().height).toFixed(1)
  }
  const tip = document.querySelector('.seg-tip')
  if (tip) { const cs = getComputedStyle(tip); out.tip = { op: cs.opacity, vis: cs.visibility, ...R(tip), text: tip.innerText.replace(/\\s+/g, ' ').trim() } }
  out.tbH = Math.round(document.querySelector('.toolbar').getBoundingClientRect().height)
  out.gcrH = gcr ? Math.round(gcr.getBoundingClientRect().height) : null
  out.pinH = Math.round((document.querySelector('.grid-area .pin') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height)
  const more = document.querySelector('.pin-more')
  out.pinMore = more ? { ...R(more), vis: getComputedStyle(more).display !== 'none', text: more.innerText.trim() } : null
  out.pageH = document.documentElement.scrollHeight
  // 工具行里那份（窄屏落点）：有元素但宽屏应被 CSS 隐藏
  const rm = gcr && gcr.querySelector('.row-more')
  out.rowMore = rm ? { vis: getComputedStyle(rm).display !== 'none' } : null
  return JSON.stringify(out)
})()`

const JS_HOVER = `(() => { const w = document.querySelector('.view-seg-wrap'); if (!w) return 'no';
  const b = w.getBoundingClientRect(); return JSON.stringify({ x: b.left + b.width / 2, y: b.top + b.height / 2 }) })()`

const JS_STATE = `(() => {
  const segOn = document.querySelector('.view-seg button.on')
  const draft = document.querySelector('.draft-section')
  const cb = [...document.querySelectorAll('.tb-toggle input')].map(i => ({ on: i.checked, txt: i.parentElement.innerText.trim() }))
  return JSON.stringify({ on: segOn ? segOn.innerText.trim() : null,
    draftVisible: draft ? getComputedStyle(draft).display !== 'none' : null,
    showAll: (cb.find(c => /显示全部商品/.test(c.txt)) || {}).on })
})()`

const JS_CLICK_SEG = (m) => `(m => { const b = [...document.querySelectorAll('.view-seg button')].find(x => x.textContent.trim() === m);
  if (!b) return 'no-btn'; b.click(); return 'ok' })('${m}')`

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 2500)
log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 2500)
await page.raw.send('Page.reload', {})
await sleep(12000)
await page.eval(JS_HOOK)

// ---------- 1600 精测 ----------
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 913, deviceScaleFactor: 1, mobile: false })
await sleep(1000)
let d = JSON.parse(await page.eval(JS_LAYOUT))
log('build', d.build, 'vw', d.vw)
chk('O1 旧视图切换行已删', d.oldRow === false)
chk('O2a 视图切换在工具行首位', d.segFirst === true)
chk('O2b 视图切换在「缩放」左侧', d.segBeforeZoom === true, 'seg右=' + (d.seg && d.seg.r) + ' zoom左=' + (d.zoom && d.zoom.x))
chk('O3a 修改日志在改单左侧', d.logBefore === true, 'gap=' + d.gap + 'px')
chk('O3b 与改单顶边/高度对齐', d.topDelta <= 0.5 && d.hDelta <= 0.5, 'topΔ=' + d.topDelta + ' hΔ=' + d.hDelta)
chk('P0 1600 下工具行那份角标被隐藏', d.rowMore && d.rowMore.vis === false, JSON.stringify(d.rowMore))
chk('P1 1600 下合计行出现「另有…」胶囊', !!d.pinMore && d.pinMore.vis, d.pinMore && d.pinMore.text)

// 悬停前
chk('T1 浮层默认不可见', d.tip && d.tip.op === '0' && d.tip.vis === 'hidden', d.tip && ('op=' + d.tip.op + ' vis=' + d.tip.vis))
const hv = JSON.parse(await page.eval(JS_HOVER))
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hv.x, y: hv.y, button: 'none' })
await sleep(600)
let t = JSON.parse(await page.eval(JS_LAYOUT)).tip
chk('T2a 悬停后可见', t && t.op === '1' && t.vis === 'visible', t && ('op=' + t.op + ' vis=' + t.vis))
chk('T2b 浮层在视口内', t && t.x >= 0 && t.y > 0 && t.r <= 1600 && t.y + t.h <= 913, t && ('x=' + t.x + ' y=' + t.y + ' r=' + t.r))
chk('T2c 两行各说一条路径', !!t && /汇总表/.test(t.text) && /逐单补录/.test(t.text) && /批量粘贴/.test(t.text) && /搜索加购/.test(t.text), t && t.text)
// 浮层区域截图（看对比度）
await page.screenshot(OUT + '/C-tip-zoom.png', { clip: { x: Math.max(0, t.x - 8), y: Math.max(0, t.y - 8), width: Math.min(420, 1600 - t.x), height: 110, scale: 2 } })
// 移开
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 700, button: 'none' })
await sleep(700)
let t2 = JSON.parse(await page.eval(JS_LAYOUT)).tip
chk('T3 移开后重新隐藏', t2 && t2.op === '0', t2 && ('op=' + t2.op))

// ---------- 点击切换 ----------
let st = JSON.parse(await page.eval(JS_STATE))
log('初始视图', JSON.stringify(st))
log('点逐单补录', await page.eval(JS_CLICK_SEG('逐单补录')))
await sleep(900)
st = JSON.parse(await page.eval(JS_STATE))
chk('C1 切到逐单补录', st.on === '逐单补录', JSON.stringify(st))
log('点汇总表', await page.eval(JS_CLICK_SEG('汇总表')))
await sleep(1200)
st = JSON.parse(await page.eval(JS_STATE))
chk('C2 切回汇总表', st.on === '汇总表', JSON.stringify(st))

// ---------- 合计行胶囊点击 ----------
const clicked = await page.eval(`(() => { const m = document.querySelector('.pin-more'); if (!m) return 'no'; m.click(); return 'ok' })()`)
await sleep(2500)
const after = JSON.parse(await page.eval(JS_STATE))
const d2 = JSON.parse(await page.eval(JS_LAYOUT))
chk('P2 点胶囊后 showAllProducts 生效', clicked === 'ok' && after.showAll === true, 'click=' + clicked + ' showAll=' + after.showAll)
chk('P3 胶囊随之消失', d2.pinMore === null)
// 复原
log('复原：取消显示全部商品', await page.eval(`(() => { const i = [...document.querySelectorAll('.tb-toggle input')].find(x => /显示全部商品/.test(x.parentElement.innerText)); if (!i) return 'no'; i.click(); return 'ok' })()`))
await sleep(2500)
const back = JSON.parse(await page.eval(JS_LAYOUT))
chk('P4 复原后胶囊回来', !!back.pinMore)

// ---------- 五档行数 ----------
// v621f：用户的验收标准是「省一行」。工具栏单行 = 62px，两行 = 100/102px。
// 直接把「≤70 视为单行」写成断言，别再靠肉眼看日志。
const HEIGHTS = {}
for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  const x = JSON.parse(await page.eval(JS_LAYOUT))
  HEIGHTS[w] = x.tbH
  log('vw=%s toolbarH=%s gridCtlH=%s pinH=%s | rowMore=%s pinMore=%s', w, x.tbH, x.gcrH, x.pinH,
    JSON.stringify(x.rowMore), JSON.stringify(x.pinMore && x.pinMore.vis))
  chk('R' + w + ' 工具栏单行', x.tbH <= 70, 'h=' + x.tbH)
}
// v621 之前的基线：工具行 1600/1512=34、1440/1366/1280=74（角标在工具行里）
log('工具栏高度汇总', JSON.stringify(HEIGHTS))
const errs = JSON.parse(await page.eval(`(() => JSON.stringify(window.__HG_ERRS__ || []))()`))
chk('E1 控制台零报错', errs.length === 0, JSON.stringify(errs).slice(0, 160))
log(fail.length ? '❌ 失败 ' + fail.length + ' 项：' + fail.join(', ') : '✅ 全部通过')
