/**
 * v620 验证：底部冲刺胶囊「非编辑态 / 编辑态」位置对齐（用户诉求原文：
 *   「底部冲刺面板胶囊在非编辑态和编辑态的位置不一样，请对齐非编辑态所在的位置」）。
 *
 * 判据（全部真机量，不看截图猜）：
 *   Z0 构建号 v620
 *   R1 查看态：胶囊右边界到 `.pin` 内容右边界的距离 ≤ 2px（贴右）
 *   E1 编辑态：同上（`.edit-summary`）≤ 2px
 *   A1 两态该距离之差 ≤ 1px（**这就是用户说的「位置一样」**）
 *   A2 两态胶囊都垂直居中于各自页脚行的内容区（|中心偏移| ≤ 1.5px）
 *   B1 各档视口页脚行高不变（查看 41.8±1 / 编辑 24±4，没有被撑高）
 *   D1 零页面报错
 * 只读：只点「改单 → 取消」，不点保存、不写任何数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v620'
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

/** 量页脚：胶囊右边界到内容右边界、以及胶囊中心相对内容区中心 */
const JS_BOX = `(() => {
  const row = document.querySelector('.grid-area > .pin') || document.querySelector('.grid-area > .edit-summary')
  if (!row) return JSON.stringify({ ok: false, why: 'no footer row' })
  const state = row.classList.contains('pin') ? 'readonly' : 'edit'
  const chip = row.querySelector('.sprint-chip')
  const kbd  = row.querySelector('.kbd-chip')
  const rb = row.getBoundingClientRect()
  const rs = getComputedStyle(row)
  const bt = parseFloat(rs.borderTopWidth) || 0, bb = parseFloat(rs.borderBottomWidth) || 0
  const pt = parseFloat(rs.paddingTop) || 0,    pb = parseFloat(rs.paddingBottom) || 0
  const pl = parseFloat(rs.paddingLeft) || 0,   pr = parseFloat(rs.paddingRight) || 0
  const contentRight = rb.right - pr - (parseFloat(rs.borderRightWidth) || 0)
  const contentTop = rb.top + bt + pt
  const contentH = rb.height - bt - bb - pt - pb
  const R = el => { if (!el) return null; const b = el.getBoundingClientRect()
    return { x: +b.left.toFixed(1), right: +b.right.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1),
             cy: +(b.top + b.height / 2).toFixed(1) } }
  const cb = chip ? chip.getBoundingClientRect() : null
  return JSON.stringify({
    ok: true, state, vw: window.innerWidth,
    rowH: +rb.height.toFixed(1), rowTop: +rb.top.toFixed(1),
    contentRight: +contentRight.toFixed(1),
    contentCy: +(contentTop + contentH / 2).toFixed(1),
    chip: R(chip), kbd: R(kbd),
    chipGapRight: cb ? +(contentRight - cb.right).toFixed(1) : null,
    chipCenterDelta: cb ? +((cb.top + cb.height / 2) - (contentTop + contentH / 2)).toFixed(1) : null,
    chipText: chip ? chip.textContent.trim().slice(0, 20) : null,
  })
})()`

const JS_STATE = `(()=>JSON.stringify({ edit: !!document.querySelector('.grid-area > .edit-summary'),
  modal: !!document.querySelector('.ui-modal-card'), readonly: !!document.querySelector('.grid-area > .pin') }))()`

const JS_CLICK_EDIT = `(()=>{
  function tx(el){ return el ? String(el.textContent || '').trim() : '' }
  var scope = document.querySelector('.tb-act')
  if (!scope) return JSON.stringify({ ok: false, why: 'no .tb-act' })
  var hit = null
  Array.from(scope.querySelectorAll('button')).forEach(function(b){ if (!hit && /改单/.test(tx(b))) hit = b })
  if (!hit) return JSON.stringify({ ok: false, why: 'no 改单 btn' })
  if (hit.disabled) return JSON.stringify({ ok: false, why: 'disabled' })
  hit.click(); return JSON.stringify({ ok: true })
})()`

const JS_CONFIRM = `(()=>{
  var m = document.querySelector('.ui-modal-card')
  if (!m) return JSON.stringify({ ok: false, why: 'no modal' })
  var hit = null
  Array.from(m.querySelectorAll('button')).forEach(function(b){
    var t = b.textContent.trim()
    if (!hit && /^(确认|仍要进入|继续|确定)$/.test(t)) hit = b
  })
  if (!hit) return JSON.stringify({ ok: false, btns: Array.from(m.querySelectorAll('button')).map(b=>b.textContent.trim()) })
  hit.click(); return JSON.stringify({ ok: true, clicked: hit.textContent.trim() })
})()`

const JS_CLICK_CANCEL = `(()=>{
  function tx(el){ return el ? String(el.textContent || '').trim() : '' }
  var scope = document.querySelector('.tb-edit-group')
  if (!scope) return JSON.stringify({ ok: false, why: 'not in edit' })
  var hit = null
  Array.from(scope.querySelectorAll('button')).forEach(function(b){ if (!hit && tx(b) === '取消') hit = b })
  if (!hit) return JSON.stringify({ ok: false, why: 'no 取消' })
  hit.click(); return JSON.stringify({ ok: true })
})()`

const JS_SCROLL_FOOT = `(() => {
  const row = document.querySelector('.grid-area > .pin') || document.querySelector('.grid-area > .edit-summary')
  if (!row) return JSON.stringify({ ok: false })
  row.scrollIntoView({ block: 'center' })
  return JSON.stringify({ ok: true })
})()`

async function waitBox(page, wantState) {
  let last = { ok: false }
  for (let i = 0; i < 24; i++) {
    last = JSON.parse(await page.eval(JS_BOX))
    if (last.ok && (!wantState || last.state === wantState)) return last
    await sleep(400)
  }
  return last
}

/** 退出编辑态 → 等真正回到查看态（`.pin` 重新挂出来）。取消也可能弹「放弃本次编辑」，一并处理。 */
async function exitToReadonly(page) {
  for (let i = 0; i < 25; i++) {
    const st = JSON.parse(await page.eval(JS_STATE))
    if (st.modal) { await page.eval(JS_CONFIRM); await sleep(500); continue }
    if (!st.edit) return true
    const r = JSON.parse(await page.eval(JS_CLICK_CANCEL))
    if (!r.ok) log('  cancel 失败:', JSON.stringify(r))
    await sleep(700)
  }
  return false
}

/** 进编辑态：点改单 → 处理应用内确认弹窗 → 等 .edit-summary 出现（退出编辑后按钮重建有延迟，需轮询） */
async function enterEdit(page) {
  for (let round = 0; round < 12; round++) {
    const r = JSON.parse(await page.eval(JS_CLICK_EDIT))
    if (r.ok) {
      await sleep(600)
      await page.eval(JS_CONFIRM)
      for (let j = 0; j < 12; j++) {
        await sleep(400)
        const st = JSON.parse(await page.eval(JS_STATE))
        if (st.edit) return true
        if (st.modal) await page.eval(JS_CONFIRM)
      }
    }
    await sleep(600)
  }
  return false
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9500)

  const build = await page.eval(`(() => document.documentElement.dataset.build || window.__HG_BUILD__ || '?')()`)
  log('构建号:', build)
  chk('Z0', String(build).indexOf('v620') >= 0, 'build=' + build)
  await page.eval(JS_HOOK)

  const rows = []
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    const clean = await exitToReadonly(page)
    if (!clean) log('!! 退出编辑态失败，继续下一档')
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
    await sleep(900)

    await page.eval(JS_SCROLL_FOOT)
    await sleep(400)
    const ro = await waitBox(page, 'readonly')
    if (w === 1600) await page.screenshot(OUT + '/V1-1600-readonly.png')

    log('点改单:', await page.eval(JS_CLICK_EDIT))
    const okEdit = await enterEdit(page)
    if (!okEdit) { chk(`E1-${w}`, false, '未进编辑态'); continue }
    const ed = await waitBox(page, 'edit')
    if (!ed.ok || ed.state !== 'edit') {
      log('!! 未进编辑态:', JSON.stringify(ed))
      chk(`E1-${w}`, false, '未进编辑态')
      continue
    }
    await page.eval(JS_SCROLL_FOOT)
    await sleep(400)
    if (w === 1600) await page.screenshot(OUT + '/V2-1600-edit.png')

    const d = (ro.ok && ed.ok) ? +(ed.chipGapRight - ro.chipGapRight).toFixed(1) : null
    log(`[${w}] 查看 gapR=${ro.chipGapRight} cΔ=${ro.chipCenterDelta} rowH=${ro.rowH}`
      + ` | 编辑 gapR=${ed.chipGapRight} cΔ=${ed.chipCenterDelta} rowH=${ed.rowH} | 差=${d}`)

    chk(`R1-${w}`, ro.ok && Math.abs(ro.chipGapRight) <= 2, `查看态右侧留 ${ro.chipGapRight}px`)
    chk(`E1-${w}`, ed.ok && Math.abs(ed.chipGapRight) <= 2, `编辑态右侧留 ${ed.chipGapRight}px`)
    chk(`A1-${w}`, d != null && Math.abs(d) <= 1, `两态右边界差 ${d}px`)
    chk(`A2-${w}`, ro.ok && ed.ok && Math.abs(ro.chipCenterDelta) <= 1.5 && Math.abs(ed.chipCenterDelta) <= 1.5,
      `垂直居中：查看 ${ro.chipCenterDelta} / 编辑 ${ed.chipCenterDelta}`)
    chk(`B1-${w}`, ro.ok && ed.ok && ro.rowH <= 44 && ed.rowH <= 30, `行高：查看 ${ro.rowH} / 编辑 ${ed.rowH}`)

    rows.push({ w, ro, ed, d })
    log('退出编辑:', await page.eval(JS_CLICK_CANCEL))
    await exitToReadonly(page)
  }

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('D1', errs.length === 0, JSON.stringify(errs).slice(0, 300))

  log('--- 汇总 ---')
  rows.forEach(r => log(`vw=${r.w} 查看 chip.right=${r.ro.chip && r.ro.chip.right} (内容右 ${r.ro.contentRight})`
    + ` | 编辑 chip.right=${r.ed.chip && r.ed.chip.right} (内容右 ${r.ed.contentRight})`
    + ` | kbd=${r.ed.kbd ? r.ed.kbd.x + '~' + r.ed.kbd.right : '-'} | 差=${r.d}`))
  log(fail.length ? 'FAILED: ' + fail.join(',') : 'ALL PASS')
  process.exit(fail.length ? 1 : 0)
}
main()
