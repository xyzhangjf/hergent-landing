/**
 * v628 验收：顶部冲刺卡撤除 + 表体上限补 119px。
 *
 * 用户诉求链：
 *   ①「冲刺面板横在工具栏和网格中间太占空间」
 *   ②「表体整体上移估计不太好看，表体高度上限能调吗」
 * ⇒ 落地方案：撤顶部卡（保留零布局数据宿主）+ `.cross-viewport` 上限 72vh → calc(72vh + 119px)
 *
 * 判据（全部真机量）：
 *   Z1 构建号 v628
 *   A1 冲刺卡**不占布局**：.sprint-card 存在但不可见、且高度 0
 *   A2 `.grid-area` 顶部上移 ≈119px（卡片走了）
 *   B1 表体高 = 基线 + 119（1366:672 / 1600:776）
 *   B2 表体**底边**与基线一致（1366:1014 / 1600:1078）—— 这就是「不位移」
 *   B3 页脚 top 与基线一致（1366:1048 / 1600:1112）
 *   C1 页脚冲刺胶囊**仍有数字**（summary 链路没断，这是撤卡最大的风险点）
 *   C2 悬停胶囊 → 浮层出现且有品牌行（浮层里的看板仍可用）
 *   D1 渲染行数 ≥ 基线（虚拟滚动跟上了高度变化，底部没有留白）
 *   E1 零页面报错
 *   F1 编辑态可进可退、零报错
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v628'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

/* 基线（v627 实测，见 v628-sprint-occupancy-measure / v628b 日志） */
const BASE_VP = { 1366: { top: 461, h: 553, bottom: 1014, pin: 1048, rows: 35 },
                  1600: { top: 421, h: 657, bottom: 1078, pin: 1112, rows: 39 } }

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

const JS_MEASURE = `(() => {
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect()
    return { top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1), h: +b.height.toFixed(1) } }
  const card = document.querySelector('.sprint-card')
  const src  = document.querySelector('.sprint-src')
  const vp   = document.querySelector('.cross-viewport')
  const pin  = document.querySelector('.grid-area > .pin')
  const area = document.querySelector('.grid-area')
  const chip = document.querySelector('.sprint-chip')
  const cs   = vp ? getComputedStyle(vp) : null
  return JSON.stringify({
    vw: window.innerWidth, vh: window.innerHeight,
    build: document.documentElement.dataset.build || window.__HG_BUILD__ || '?',
    cardExists: !!card,
    cardVisible: !!(card && card.offsetParent !== null && card.getBoundingClientRect().height > 0),
    cardH: card ? +card.getBoundingClientRect().height.toFixed(1) : null,
    srcExists: !!src, srcDisplay: src ? getComputedStyle(src).display : null,
    area: R(area), viewport: R(vp), pin: R(pin),
    vpMaxH: cs ? cs.maxHeight : null,
    vpClientH: vp ? vp.clientHeight : null,
    rows: vp ? vp.querySelectorAll('tbody tr').length : 0,
    chipText: chip ? chip.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) : null,
    chipVisible: !!(chip && chip.offsetParent !== null),
    popOpen: !!document.querySelector('.sprint-pop'),
    docScrolled: Math.round(window.scrollY),
  })
})()`

const JS_HOVER_CHIP = `(() => { const c = document.querySelector('.sprint-chip')
  if (!c) return JSON.stringify({ ok: false }); const b = c.getBoundingClientRect()
  ;['mouseover','mouseenter','mousemove'].forEach(t => c.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: b.left + 5, clientY: b.top + 5 })))
  return JSON.stringify({ ok: true }) })()`

const JS_POP_ROWS = `(() => { const p = document.querySelector('.sprint-pop')
  if (!p) return JSON.stringify({ ok: false })
  return JSON.stringify({ ok: true, rows: p.querySelectorAll('tbody tr').length,
    text: p.textContent.replace(/\\s+/g,' ').trim().slice(0, 80) }) })()`

const JS_CLICK_EDIT = `(()=>{ var s=document.querySelector('.tb-act'); if(!s) return JSON.stringify({ok:false,why:'no tb-act'})
  var hit=null; Array.from(s.querySelectorAll('button')).forEach(b=>{ if(!hit && /改单/.test(b.textContent)) hit=b })
  if(!hit) return JSON.stringify({ok:false,why:'no 改单'}); if(hit.disabled) return JSON.stringify({ok:false,why:'disabled'})
  hit.click(); return JSON.stringify({ok:true}) })()`

const JS_CONFIRM = `(()=>{ var m=document.querySelector('.ui-modal-card'); if(!m) return JSON.stringify({ok:false})
  var hit=null; Array.from(m.querySelectorAll('button')).forEach(b=>{ var t=b.textContent.trim(); if(!hit&&/^(确认|仍要进入|继续|确定)$/.test(t)) hit=b })
  if(!hit) return JSON.stringify({ok:false}); hit.click(); return JSON.stringify({ok:true}) })()`

const JS_STATE = `(()=>JSON.stringify({ edit: !!document.querySelector('.grid-area > .edit-summary'),
  modal: !!document.querySelector('.ui-modal-card'), readonly: !!document.querySelector('.grid-area > .pin') }))()`

const JS_CANCEL = `(()=>{ var s=document.querySelector('.tb-edit-group'); if(!s) return JSON.stringify({ok:false})
  var hit=null; Array.from(s.querySelectorAll('button')).forEach(b=>{ if(!hit&&b.textContent.trim()==='取消') hit=b })
  if(!hit) return JSON.stringify({ok:false}); hit.click(); return JSON.stringify({ok:true}) })()`

async function measure(page) { await sleep(500); return JSON.parse(await page.eval(JS_MEASURE)) }

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(10000)
  await page.eval(JS_HOOK)

  for (const [w, h] of [[1366, 768], [1600, 913]]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await sleep(1200)
    await page.eval(`(() => { window.scrollTo(0, 0); return 1 })()`)
    const m = await measure(page)
    const b = BASE_VP[w]
    console.log(`\n===== ${w}×${h} =====`)
    console.log(JSON.stringify(m, null, 1))

    chk(`Z1-${w}`, String(m.build).indexOf('v628') >= 0, 'build=' + m.build)
    chk(`A1-${w}`, m.cardExists && !m.cardVisible && !(m.cardH > 0),
      `卡存在=${m.cardExists} 可见=${m.cardVisible} 高=${m.cardH}`)
    chk(`A1b-${w}`, m.srcExists && m.srcDisplay === 'none', `宿主 display=${m.srcDisplay}`)

    chk(`B1-${w}`, Math.abs(m.viewport.h - (b.h + 119)) <= 2,
      `表体高 ${m.viewport.h}（期望 ${b.h + 119}）`)
    chk(`B2-${w}`, Math.abs(m.viewport.bottom - b.bottom) <= 2,
      `表体底边 ${m.viewport.bottom}（基线 ${b.bottom}）`)
    chk(`B3-${w}`, Math.abs(m.pin.top - b.pin) <= 2, `页脚 top ${m.pin.top}（基线 ${b.pin}）`)

    chk(`C1-${w}`, m.chipVisible && !!m.chipText && /冲刺/.test(m.chipText) && /\d/.test(m.chipText),
      `胶囊「${m.chipText}」`)
    chk(`D1-${w}`, m.rows >= b.rows, `渲染 ${m.rows} 行（基线 ${b.rows}）`)

    /* 悬停出浮层：验证浮层里的看板仍可用 */
    await page.eval(JS_HOVER_CHIP)
    await sleep(1200)
    const pop = JSON.parse(await page.eval(JS_POP_ROWS))
    chk(`C2-${w}`, pop.ok && pop.rows > 0, pop.ok ? `浮层 ${pop.rows} 行` : '浮层未出现')
    await page.screenshot(`${OUT}/V628-${w}.png`)
    /* 关掉浮层 */
    await page.eval(`(() => { document.body.click(); return 1 })()`)
    await sleep(400)
  }

  /* F1 编辑态可进可退 */
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
  console.log('\n--- 编辑态 ---')
  console.log('点改单:', await page.eval(JS_CLICK_EDIT))
  await sleep(700)
  await page.eval(JS_CONFIRM)
  let st = { edit: false }
  for (let i = 0; i < 12; i++) { await sleep(400); st = JSON.parse(await page.eval(JS_STATE)); if (st.edit) break; if (st.modal) await page.eval(JS_CONFIRM) }
  chk('F1-进编辑态', st.edit, JSON.stringify(st))
  if (st.edit) {
    const em = await measure(page)
    console.log('  编辑态表体:', JSON.stringify(em.viewport), '页脚:', JSON.stringify(em.pin))
    console.log('  取消:', await page.eval(JS_CANCEL))
    for (let i = 0; i < 12; i++) { await sleep(400); const s2 = JSON.parse(await page.eval(JS_STATE)); if (s2.modal) await page.eval(JS_CONFIRM); if (!s2.edit) break }
    const back = JSON.parse(await page.eval(JS_STATE))
    chk('F1-退出编辑态', !back.edit, JSON.stringify(back))
  }

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('E1', errs.length === 0, JSON.stringify(errs).slice(0, 300))

  console.log(fail.length ? '\nFAILED: ' + fail.join(',') : '\nALL PASS')
  process.exit(fail.length ? 1 : 0)
}
main()
