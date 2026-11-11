/**
 * v630 验收：「冲刺看板」按钮在**编辑态（改单）也渲染**，且五档宽度都不把工具栏顶折。
 *
 * 背景：v629 只给查看态（怕编辑态折行），用户明确要求改单时也要能点开看板。
 * 容量由 v630b 实测（模拟编辑态：加 .tb-dense + 摘掉改单 + 补上工具箱）：
 *   编辑态第一行可用 1600→155 / 1366→160 / 1440→77 / 1280→74 / 1512→67
 *   ⇒ 全名 106px 仅 1600、1366 放得下，其余收成图标 48px；复用查看态同一套断点。
 *
 * 判据：
 *   Z1 构建号 v630
 *   A1 查看态五档：按钮存在、工具栏 62、文字显隐符合断点
 *   B1 模拟编辑态五档：工具栏**仍 62**（第一行不折行），按钮仍在
 *   C1 点击展开：浮层居中、有品牌行、Esc 可关
 *   D1 页脚胶囊仍在；F1 零报错
 *
 * ⚠️ 编辑态用 DOM 模拟而非真点「改单」：demo 租户无"进行中"期次，点改单会弹「请先新建期次」。
 *   模拟依据是模板事实 —— .tb-ctx / .tb-data 两段没有任何 editMode 分支，
 *   第一行差异只有 .tb-dense / 改单→工具箱 这两处，可精确复现。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v630'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }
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

const JS_TB = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  if (!tb || !act) return JSON.stringify({ ok:false })
  const btn = document.querySelector('.sb-btn')
  const txt = btn ? btn.querySelector('.tb-board-txt') : null
  const editBtn = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  const idxOf = (el) => { if (!el) return -1; let i = 0; for (const k of act.children) { if (k === el) return i; i++ } return -1 }
  return JSON.stringify({ ok:true, vw: window.innerWidth,
    build: document.documentElement.dataset.build || window.__HG_BUILD__ || '?',
    tbH: +tb.getBoundingClientRect().height.toFixed(1),
    btnExists: !!btn, btnW: btn ? +btn.getBoundingClientRect().width.toFixed(1) : null,
    btnH: btn ? +btn.getBoundingClientRect().height.toFixed(1) : null,
    btnTop: btn ? +btn.getBoundingClientRect().top.toFixed(1) : null,
    txtShown: !!(txt && getComputedStyle(txt).display !== 'none'),
    iconExists: !!(btn && btn.querySelector('.ico')),
    idxBtn: idxOf(btn), idxEdit: idxOf(editBtn),
    editVisible: !!(editBtn && getComputedStyle(editBtn).display !== 'none'),
    advExists: !!document.querySelector('#__probe_adv'),
    selPeriod: (() => { const s = document.querySelector('.sel-period'); return s ? +s.getBoundingClientRect().width.toFixed(1) : null })(),
  })
})()`

const JS_EDIT_ON = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  tb.classList.add('tb-dense')
  const edit = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  if (edit) edit.style.display = 'none'
  const old = document.getElementById('__probe_adv'); if (old) old.remove()
  const wrap = document.createElement('div'); wrap.className = 'tb-pop'; wrap.id = '__probe_adv'
  const adv = document.createElement('button')
  adv.className = 'btn btn-sm btn-ghost'
  adv.innerHTML = '<span>工具箱</span> <svg class="ico" width="16" height="16" style="width:16px;height:16px"></svg>'
  wrap.appendChild(adv); act.appendChild(wrap)
  return JSON.stringify({ ok:true, advW: +adv.getBoundingClientRect().width.toFixed(1) })
})()`
const JS_EDIT_OFF = `(() => {
  const tb = document.querySelector('.toolbar'); const act = document.querySelector('.tb-act')
  tb.classList.remove('tb-dense')
  const edit = Array.from(act.querySelectorAll('button')).filter(b => /改单/.test(b.textContent))[0]
  if (edit) edit.style.display = ''
  const a = document.getElementById('__probe_adv'); if (a) a.remove()
  return JSON.stringify({ ok:true })
})()`

const JS_CLICK_BTN = `(() => { const b = document.querySelector('.sb-btn')
  if (!b) return JSON.stringify({ ok:false, why:'no btn' }); if (b.disabled) return JSON.stringify({ ok:false, why:'disabled' })
  b.click(); return JSON.stringify({ ok:true }) })()`
const JS_POP = `(() => { const p = document.querySelector('.sb-pop'); if (!p) return JSON.stringify({ ok:false })
  const b = p.getBoundingClientRect(); const bb = document.querySelector('.sb-btn').getBoundingClientRect()
  return JSON.stringify({ ok:true, top:+b.top.toFixed(1), bottom:+b.bottom.toFixed(1), width:+b.width.toFixed(1),
    centerOffset:+(b.left + b.width/2 - window.innerWidth/2).toFixed(1),
    gapFromBtn:+(b.top - bb.bottom).toFixed(1),
    within: b.bottom <= window.innerHeight + 1,
    rows: p.querySelectorAll('tbody tr').length }) })()`
const JS_ESC = `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true })); return 1 })()`
const JS_CHIP = `(() => { const c = document.querySelector('.sprint-chip')
  return JSON.stringify({ ok: !!c, visible: !!(c && c.offsetParent !== null),
    text: c ? c.textContent.replace(/\\s+/g,' ').trim().slice(0,46) : null }) })()`

async function setW(page, w, h = 850) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(800)
  await page.eval(`(() => { window.scrollTo(0,0); return 1 })()`)
}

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

  console.log('\n===== 查看态 =====')
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await setW(page, w)
    const t = JSON.parse(await page.eval(JS_TB))
    chk(`Z1-${w}`, String(t.build).indexOf('v630') >= 0, 'build=' + t.build)
    chk(`A1-${w}`, t.btnExists && t.tbH === 62, `按钮在=${t.btnExists} 工具栏=${t.tbH}`)
    chk(`A2-${w}`, t.txtShown === TXT_SHOULD_SHOW[w], `文字${t.txtShown ? '显示' : '收起'}（期望${TXT_SHOULD_SHOW[w] ? '显示' : '收起'}）宽 ${t.btnW}`)
  }

  console.log('\n===== 模拟编辑态（.tb-dense + 摘改单 + 补工具箱）=====')
  for (const w of [1600, 1512, 1440, 1366, 1280]) {
    await setW(page, w)
    await page.eval(JS_EDIT_ON); await sleep(200)
    const t = JSON.parse(await page.eval(JS_TB))
    chk(`B1-${w}`, t.tbH === 62, `编辑态第一行工具栏 ${t.tbH}（期望 62，不折行）`)
    chk(`B2-${w}`, t.btnExists && !t.editVisible && t.advExists,
      `按钮在=${t.btnExists} 改单已摘=${!t.editVisible} 工具箱已补=${t.advExists}｜期次选择器 ${t.selPeriod}`)
    await page.screenshot(OUT + '/V630-edit-' + w + '.png')
    await page.eval(JS_EDIT_OFF); await sleep(200)
  }

  console.log('\n===== 交互复查（1366）=====')
  await setW(page, 1366, 768)
  await page.eval(JS_CLICK_BTN); await sleep(1600)
  const pop = JSON.parse(await page.eval(JS_POP))
  console.log(JSON.stringify(pop))
  chk('C1-展开', pop.ok)
  chk('C2-居中', Math.abs(pop.centerOffset) <= 2, `偏移 ${pop.centerOffset}`)
  chk('C3-贴按钮下', Math.abs(pop.gapFromBtn - 6) <= 1, `间距 ${pop.gapFromBtn}`)
  chk('C4-不溢出', pop.within, `bottom=${pop.bottom}/768`)
  chk('C5-有品牌行', pop.rows > 0, `行数 ${pop.rows}`)
  await page.screenshot(OUT + '/V630-open-1366.png')
  await page.eval(JS_ESC); await sleep(500)
  chk('C6-Esc 关闭', !(JSON.parse(await page.eval(JS_POP)).ok))

  const chip = JSON.parse(await page.eval(JS_CHIP))
  chk('D1-页脚胶囊仍在', chip.visible && !!chip.text, `「${chip.text}」`)
  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('F1-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 160))

  console.log('\n===== ' + (fail.length ? 'FAIL ' + fail.length + ': ' + fail.join(', ') : '全部 PASS') + ' =====')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
