/**
 * v629 验收：工具栏「冲刺看板」按钮 + 点击居中向下展开看板浮层。
 *
 * 用户诉求：「在改单按钮前面做一个冲刺看板按钮，点击该按钮冲刺看板从上往下居中展开，
 *           用户就不用翻到页脚才能看到看板；页脚那份保留给全屏模式。」
 *
 * 判据（全部真机量，不读注释里的余量数字）：
 *   Z1 构建号 v629
 *   A1 按钮存在且在 .tb-act 内、位于「改单」之前
 *   B1 五档宽度下工具栏**不折行**（.toolbar 高仍 62）
 *   B2 文字可见性符合实测断点：1600/1366 显示、1440/1512/1280 收成图标
 *   C1 点击 → .sb-pop 出现、有品牌行
 *   C2 浮层**水平居中**（中心与视口中心差 <2）、top 在按钮下方约 6px
 *   C3 浮层不溢出视口底部
 *   D1 Esc 关闭；点页面别处关闭
 *   D2 页脚胶囊仍在（v628 成果未退化），悬停浮层仍能出
 *   E1 表体高/底边/页脚 top 与 v628 基线一致（新按钮没把表挤矮）
 *   F1 零页面报错
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v629'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

/* v628 上线后基线（真机实测） */
const BASE_VP = { 1366: { h: 672, bottom: 1014, pin: 1048 }, 1600: { h: 776.4, bottom: 1078.4, pin: 1112.4 } }
/* v629 容量探针实测：可用余量 1600→154 / 1366→150 / 1440→90 / 1512→66 / 1280→64；按钮全名宽 100 */
const TXT_SHOULD_SHOW = { 1600: true, 1512: false, 1440: false, 1366: true, 1280: false }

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

const JS_TOOLBAR = `(() => {
  const tb = document.querySelector('.toolbar')
  const act = document.querySelector('.tb-act')
  if (!tb || !act) return JSON.stringify({ ok:false, why:'no toolbar' })
  const kids = Array.from(act.children).filter(e => e.tagName === 'BUTTON' || e.tagName === 'DIV')
  const btn = document.querySelector('.sb-btn')
  const editBtn = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  const idxOf = (el) => { if (!el) return -1; let i = 0
    for (const k of act.children) { if (k === el) return i; i++ } return -1 }
  const txt = btn ? btn.querySelector('.tb-board-txt') : null
  const icon = btn ? btn.querySelector('.ico') : null
  return JSON.stringify({
    ok: true, vw: window.innerWidth,
    build: document.documentElement.dataset.build || window.__HG_BUILD__ || '?',
    tbH: +tb.getBoundingClientRect().height.toFixed(1),
    btnExists: !!btn, btnW: btn ? +btn.getBoundingClientRect().width.toFixed(1) : null,
    btnTop: btn ? +btn.getBoundingClientRect().top.toFixed(1) : null,
    btnBottom: btn ? +btn.getBoundingClientRect().bottom.toFixed(1) : null,
    btnH: btn ? +btn.getBoundingClientRect().height.toFixed(1) : null,
    txtShown: !!(txt && getComputedStyle(txt).display !== 'none'),
    iconExists: !!icon,
    idxBtn: idxOf(btn), idxEdit: idxOf(editBtn),
    editBtnH: editBtn ? +editBtn.getBoundingClientRect().height.toFixed(1) : null,
    editBtnTop: editBtn ? +editBtn.getBoundingClientRect().top.toFixed(1) : null,
  })
})()`

const JS_CLICK_BTN = `(() => { const b = document.querySelector('.sb-btn')
  if (!b) return JSON.stringify({ ok:false, why:'no btn' }); if (b.disabled) return JSON.stringify({ ok:false, why:'disabled' })
  b.click(); return JSON.stringify({ ok:true }) })()`

const JS_POP = `(() => {
  const p = document.querySelector('.sb-pop')
  if (!p) return JSON.stringify({ ok:false })
  const b = p.getBoundingClientRect()
  const btn = document.querySelector('.sb-btn')
  const bb = btn ? btn.getBoundingClientRect() : null
  const vw = window.innerWidth, vh = window.innerHeight
  return JSON.stringify({ ok:true,
    popExists: true,
    top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1), h: +b.height.toFixed(1),
    width: +b.width.toFixed(1),
    centerOffset: +(b.left + b.width/2 - vw/2).toFixed(1),
    gapFromBtn: bb ? +(b.top - bb.bottom).toFixed(1) : null,
    withinViewport: b.bottom <= vh + 1 && b.top >= -1,
    rows: p.querySelectorAll('tbody tr').length,
    z: getComputedStyle(p).zIndex,
    text: p.textContent.replace(/\\s+/g,' ').trim().slice(0, 70) })
})()`

const JS_ESC = `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true }))
  return JSON.stringify({ ok:true }) })()`

/* 🔴 点"外部"必须真点到浮层外面。第一版探针用 `表体左上角 + 20/8` 去点，在 1366 下那个点
   正好落在宽 1080 的浮层里（浮层 left=143、top=170），而浮层本身 @click.stop ⇒ 当然是"不关闭"。
   那是**探针点错了地方**，不是产品的 bug（点浮层内部不关才是正确行为）。
   现在按"浮层矩形之外"挑点：浮层下方 40px、且明显偏左；仍不行就用视口左上角。 */
const JS_CLICK_OUTSIDE = `(() => {
  const p = document.querySelector('.sb-pop')
  const vw = window.innerWidth, vh = window.innerHeight
  const cands = []
  if (p) { const b = p.getBoundingClientRect()
    cands.push([Math.max(6, b.left - 30), Math.min(vh - 6, b.bottom + 40)])
    cands.push([Math.min(vw - 6, b.right + 30), Math.min(vh - 6, b.bottom + 40)]) }
  cands.push([6, 6])
  for (const [x, y] of cands) {
    if (x < 2 || y < 2 || x > vw - 2 || y > vh - 2) continue
    const t = document.elementFromPoint(x, y)
    if (!t) continue
    if (p && p.contains(t)) continue
    t.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }))
    return JSON.stringify({ ok: true, x, y, hit: (t.className || t.tagName || '').toString().slice(0, 40) })
  }
  return JSON.stringify({ ok: false, why: 'no outside point' })
})()`

/* A/B：把按钮临时 display:none，再量一次同一个几何 —— 新按钮是否真的"零占地"。
   比拿 v628 的老基线比更可靠（老基线之间的差异可能来自别的元素，比如 gate-bar 有没有出现）。 */
const JS_HIDE_BTN = `(() => { const b = document.querySelector('.sb-btn'); if (!b) return JSON.stringify({ ok:false })
  b.style.display = 'none'; return JSON.stringify({ ok:true }) })()`
const JS_SHOW_BTN = `(() => { const b = document.querySelector('.sb-btn'); if (!b) return JSON.stringify({ ok:false })
  b.style.display = ''; return JSON.stringify({ ok:true }) })()`

const JS_GRID = `(() => {
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect()
    return { top:+b.top.toFixed(1), bottom:+b.bottom.toFixed(1), h:+b.height.toFixed(1) } }
  const chip = document.querySelector('.sprint-chip')
  return JSON.stringify({ ok:true, vw: window.innerWidth,
    vp: R(document.querySelector('.cross-viewport')),
    pin: R(document.querySelector('.grid-area > .pin')),
    chipText: chip ? chip.textContent.replace(/\\s+/g,' ').trim().slice(0,50) : null,
    chipVisible: !!(chip && chip.offsetParent !== null),
    rows: document.querySelectorAll('.cross-viewport tbody tr').length })
})()`

const JS_HOVER_CHIP = `(() => { const c = document.querySelector('.sprint-chip')
  if (!c) return JSON.stringify({ ok:false }); const b = c.getBoundingClientRect()
  ;['mouseover','mouseenter','mousemove'].forEach(t => c.dispatchEvent(new MouseEvent(t, { bubbles:true, clientX:b.left+5, clientY:b.top+5 })))
  return JSON.stringify({ ok:true }) })()`
const JS_CHIP_POP = `(() => { const p = document.querySelector('.sprint-pop')
  return JSON.stringify({ ok: !!p, rows: p ? p.querySelectorAll('tbody tr').length : 0 }) })()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(11000)
  await page.eval(JS_HOOK)

  /* ---------- 1. 五档宽度：不折行 + 文字显示是否符合断点 ---------- */
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 850, deviceScaleFactor: 1, mobile: false })
    await sleep(900)
    const t = JSON.parse(await page.eval(JS_TOOLBAR))
    chk(`Z1-${w}`, String(t.build).indexOf('v629') >= 0, 'build=' + t.build)
    chk(`A1-${w}`, t.btnExists && t.idxBtn >= 0 && (t.idxEdit < 0 || t.idxBtn < t.idxEdit),
      `按钮 idx=${t.idxBtn} 改单 idx=${t.idxEdit}`)
    chk(`B1-${w}`, Math.abs(t.tbH - 62) <= 1, `工具栏高 ${t.tbH}（期望 62，不折行）`)
    chk(`B2-${w}`, t.txtShown === TXT_SHOULD_SHOW[w],
      `文字${t.txtShown ? '显示' : '收起'}（期望${TXT_SHOULD_SHOW[w] ? '显示' : '收起'}）· 按钮宽 ${t.btnW}`)
    chk(`B3-${w}`, t.iconExists, '图标始终存在')
    /* 同构：与「改单」同高、同顶边 */
    if (t.editBtnH) chk(`B4-${w}`, Math.abs(t.btnH - t.editBtnH) < 0.6 && Math.abs(t.btnTop - t.editBtnTop) < 0.6,
      `按钮 h=${t.btnH}/top=${t.btnTop} vs 改单 h=${t.editBtnH}/top=${t.editBtnTop}`)
  }

  /* ---------- 2. 1366：点击展开、几何、关闭 ---------- */
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)

  console.log('\n===== 1366×768 交互 =====')
  console.log('点击前:', await page.eval(JS_POP))
  console.log('点击按钮:', await page.eval(JS_CLICK_BTN))
  await sleep(1500)
  const pop = JSON.parse(await page.eval(JS_POP))
  console.log(JSON.stringify(pop, null, 1))
  chk('C1-浮层出现', pop.ok && pop.popExists)
  chk('C2-水平居中', Math.abs(pop.centerOffset) <= 2, `中心偏移 ${pop.centerOffset}px`)
  chk('C2b-贴在按钮下方', Math.abs(pop.gapFromBtn - 6) <= 1, `间距 ${pop.gapFromBtn}px`)
  chk('C3-不溢出视口底部', pop.withinViewport, `bottom=${pop.bottom} 视口高 768`)
  chk('C1b-浮层有品牌行', pop.rows > 0, `行数 ${pop.rows}｜文案「${pop.text}」`)

  await page.screenshot(OUT + '/V629-open-1366.png')

  console.log('Esc:', await page.eval(JS_ESC))
  await sleep(500)
  chk('D1-Esc 关闭', !(JSON.parse(await page.eval(JS_POP)).popExists))

  console.log('再次点击:', await page.eval(JS_CLICK_BTN))
  await sleep(900)
  chk('D1b-可再次打开', JSON.parse(await page.eval(JS_POP)).popExists)
  console.log('点别处:', await page.eval(JS_CLICK_OUTSIDE))
  await sleep(500)
  chk('D1c-点外部关闭', !(JSON.parse(await page.eval(JS_POP)).popExists))

  /* 同齿轮精确比较：只差一个按钮的可见性，任何像素差都是按钮的占地成本 */
  const gBtn = await (async () => { const m = JSON.parse(await page.eval(JS_GRID)); return m })()
  await page.eval(JS_HIDE_BTN)
  await sleep(400)
  const gNoBtn = JSON.parse(await page.eval(JS_GRID))
  await page.eval(JS_SHOW_BTN)
  await sleep(400)
  console.log('\n===== A/B 零占地（有按钮 vs 按钮隐藏）=====')
  console.log('有按钮:', JSON.stringify({ vp: gBtn.vp, pin: gBtn.pin }))
  console.log('按钮隐藏:', JSON.stringify({ vp: gNoBtn.vp, pin: gNoBtn.pin }))
  chk('E0-新按钮零占地', Math.abs(gBtn.vp.h - gNoBtn.vp.h) < 0.6
    && Math.abs(gBtn.vp.bottom - gNoBtn.vp.bottom) < 0.6
    && Math.abs(gBtn.pin.top - gNoBtn.pin.top) < 0.6,
    `表体高 ${gBtn.vp.h} vs ${gNoBtn.vp.h}｜底边 ${gBtn.vp.bottom} vs ${gNoBtn.vp.bottom}｜页脚 ${gBtn.pin.top} vs ${gNoBtn.pin.top}`)

  /* ---------- 3. 页脚胶囊未退化 ---------- */
  const g = gBtn
  console.log(JSON.stringify(g, null, 1))
  const b1366 = BASE_VP[1366]
  chk('D2-页脚胶囊仍在', g.chipVisible && !!g.chipText, `「${g.chipText}」`)
  console.log('参考（非判据）：v628 基线表体 h/bottom/pin =', JSON.stringify(b1366),
    '｜本次 =', JSON.stringify({ h: g.vp.h, bottom: g.vp.bottom, pin: g.pin.top }))

  await page.eval(JS_HOVER_CHIP)
  await sleep(1400)
  const cp = JSON.parse(await page.eval(JS_CHIP_POP))
  chk('D2b-悬停浮层仍可用', cp.ok && cp.rows > 0, `行数 ${cp.rows}`)

  /* ---------- 4. 1600 复查 ---------- */
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(900)
  const g16 = JSON.parse(await page.eval(JS_GRID))
  chk('E2-1600 表体高', Math.abs(g16.vp.h - BASE_VP[1600].h) <= 2, `${g16.vp.h}（基线 ${BASE_VP[1600].h}）`)
  await page.eval(JS_CLICK_BTN)
  await sleep(1500)
  const pop16 = JSON.parse(await page.eval(JS_POP))
  chk('C4-1600 浮层居中', pop16.ok && Math.abs(pop16.centerOffset) <= 2, `偏移 ${pop16.centerOffset}`)
  chk('C4b-1600 不溢出', pop16.ok && pop16.withinViewport, `bottom=${pop16.bottom} / 视口 913`)
  chk('C4c-1600 有品牌行', pop16.ok && pop16.rows > 0, `行数 ${pop16.rows}`)
  await page.screenshot(OUT + '/V629-open-1600.png')

  /* ---------- 5. 报错 ---------- */
  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('F1-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 200))

  console.log('\n===== ' + (fail.length ? 'FAIL ' + fail.length + ' 项: ' + fail.join(', ') : '全部 PASS') + ' =====')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
