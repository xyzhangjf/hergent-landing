/**
 * v618 验证：批量操作（常驻）→ 批量设置到货周期（按勾选的行）。
 *
 * 用户原话两段：
 *   ①「同一个品牌到货周期也可能不一样，我觉得可以把批量设置到货周期放在，批量操作里，
 *      跟批量上架/批量下架放一起，逻辑也一样……选中商品后点击批量操作，再点击批量设置到货周期」
 *   ②「另要把批量操作常驻按钮，在编辑态常驻显示」
 * ⇒ v617 的「按品牌」粒度被否（同品牌周期可以不同），主语改为勾选的行；按钮常驻。
 *
 * 判据
 *   Z0  构建号 v618
 *   Z1  查看态就绪
 *   Z2  进入编辑态（改单），行数 > 0
 *   B0  【常驻】未勾任何行时「批量操作」按钮就在（h≈32、无角标）
 *   B1  未勾选点开面板：头「未勾选商品」+ 三个动作全 disabled + 引导 tip
 *   B2  真鼠标点序号列复选框勾 1 行 → 按钮角标 1
 *   B3  面板里第三项「批量设置到货周期」计数 = 1（上架/撤下仍按各自候选算）
 *   C1  点它 → Modal 打开，标题「批量设置到货周期」，已勾选 1，品牌非空，当前周期含「未设置 × 1」
 *   C2  输入框自动聚焦（activeElement.id === rowCycInput）
 *   C3  空输入 → 「填一个到货天数」+ 应用 disabled（留空不能应用）
 *   C4  非法值 999 → 红字 + 应用 disabled + 框 bad
 *   C5  填 3 → 预告「将修改 1 个商品」（无"原本已有别的周期"，因为挑的是未设置行）
 *   C6  应用 → toast 含「已把 1 个商品的到货周期设为 +3天」→ Modal 关闭 → 该行周期列变「+3天」
 *   C7  【幂等】勾选仍在（角标仍 1）→ 再填 3 → 「已经是 +3天了」+ 应用 disabled
 *   C8  复原：填 0 → 应用 → toast 含「未设置」→ 该行周期列回到「—」
 *   E1  退出编辑态不报错（失败不计负，仅记录）
 *   D1  全程零页面报错
 *
 * ⚠️ 写库范围：只动探针挑中的那 1 个商品（原本 arrival_lead_days=0），测完设回 0 ⇒ 完全复原。
 *    挑行规则 = 第一个「可见 且 周期列显示 —」的行，不依赖商品名。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v618'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const res = {}; const fail = []
const log = (...a) => console.log(...a)
const chk = (name, cond, detail = '') => {
  res[name] = !!cond
  if (cond) log('PASS', name, detail)
  else { fail.push(name); log('FAIL', name, detail) }
}

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s,detail:d.detail||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,user:d.user&&d.user.username})})'

const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`

const JS_READY = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn')].find(x => (x.textContent||'').includes('到货周期'))
  const rows = document.querySelectorAll('table.tbl.cross-tbl:not(.edit-tbl) tbody tr.data-row').length
  return JSON.stringify({ ok: !!b, rows })
})()`

const JS_ENTER_EDIT = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('改单') && x.offsetParent !== null)
  if (!b) return JSON.stringify({ ok: false }); b.click(); return JSON.stringify({ ok: true }) })()`

const JS_CONFIRM_OK = `(() => {
  const b = document.querySelector('.ui-cd-danger')
    || [...document.querySelectorAll('.ui-cd-box button, .imp-modal button, .modal button, [role="dialog"] button')]
        .find(x => /仍要|确定|确认|进入|继续/.test(x.textContent || ''))
  if (!b) return JSON.stringify({ ok: false })
  if (b.disabled) return JSON.stringify({ ok: false, why: 'disabled' })
  b.click(); return JSON.stringify({ ok: true }) })()`

const JS_EDIT_READY = `(() => JSON.stringify({ ok: !!document.querySelector('.edit-grid-wrap'),
  rows: document.querySelectorAll('.edit-grid-wrap tbody tr').length }))()`

/* 编辑态列头（找「到货周期」列的下标；不假设列序，用列头文本认领） */
const JS_HEADS = `(() => {
  const ths = [...document.querySelectorAll('.edit-grid-wrap thead th')]
  const i = ths.findIndex(t => (t.textContent || '').includes('到货周期'))
  return JSON.stringify({ i, n: ths.length, heads: ths.slice(0, 8).map(t => (t.textContent || '').replace(/\\s+/g, '').trim()) })
})()`

/* 挑第一个「可见 且 周期列 = —」的行并勾上 */
const JS_PICK = (ci) => `(() => {
  const rows = [...document.querySelectorAll('.edit-grid-wrap tbody tr')]
  let hit = null, name = ''
  for (const tr of rows) {
    if (tr.offsetParent === null) continue
    const c = tr.cells[${ci}]
    const txt = c ? (c.textContent || '').replace(/\\s+/g, '') : ''
    if (txt === '—' || txt === '') { hit = tr; name = (tr.cells[1] ? tr.cells[1].textContent : '').trim(); break }
  }
  if (!hit) return JSON.stringify({ ok: false, why: 'no-empty-row', total: rows.length })
  const pick = hit.querySelector('.row-pick')
  if (!pick) return JSON.stringify({ ok: false, why: 'no-pick' })
  const r = pick.getBoundingClientRect()
  pick.click()
  return JSON.stringify({ ok: true, name, picked: !!pick.checked, w: Math.round(r.width) })
})()`

/* 勾选后回读某行周期列文本（用商品名定位那一行，避免行序变了） */
const JS_ROW_CYCLE = (ci, name) => `(() => {
  const rows = [...document.querySelectorAll('.edit-grid-wrap tbody tr')]
  const tr = rows.find(t => ((t.cells[1] ? t.cells[1].textContent : '') || '').trim() === ${JSON.stringify(name)})
  if (!tr) return JSON.stringify({ ok: false })
  return JSON.stringify({ ok: true, txt: ((tr.cells[${ci}] || {}).textContent || '').replace(/\\s+/g, ''),
    sel: !!tr.querySelector('.row-pick:checked') })
})()`

const JS_BATCH_BTN = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('批量操作'))
  if (!b) return JSON.stringify({ ok: false })
  const r = b.getBoundingClientRect()
  return JSON.stringify({ ok: true, disabled: !!b.disabled, h: +r.height.toFixed(1), w: Math.round(r.width),
    badge: ((b.querySelector('.btn-badge') || {}).textContent || '').trim(), shown: r.width > 0 && r.height > 0 })
})()`

const JS_OPEN_BATCH = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('批量操作'))
  if (!b) return 'no-btn'; b.click(); return 'clicked' })()`

const JS_BATCH_PANEL = `(() => {
  const p = document.querySelector('.batch-pop'); if (!p) return JSON.stringify({ ok: false })
  const items = [...p.querySelectorAll('.batch-item')].map(b => ({
    t: (b.textContent || '').replace(/\\s+/g, ' ').trim(),
    n: Number(((b.querySelector('b') || {}).textContent || '0').trim()),
    dis: !!b.disabled,
  }))
  const r = p.getBoundingClientRect()
  return JSON.stringify({ ok: true,
    head: ((p.querySelector('.bp-head span') || {}).textContent || '').trim(),
    tips: [...p.querySelectorAll('.bp-tip')].map(x => (x.textContent || '').replace(/\\s+/g, ' ').trim()),
    items,
    rect: { t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
    inViewport: r.top >= -1 && r.bottom <= window.innerHeight + 1 })
})()`

const JS_CLICK_CYC_ITEM = `(() => {
  const p = document.querySelector('.batch-pop'); if (!p) return 'no-panel'
  const b = [...p.querySelectorAll('.batch-item')].find(x => (x.textContent || '').includes('批量设置到货周期'))
  if (!b) return 'no-item'
  if (b.disabled) return 'disabled'
  b.click(); return 'clicked' })()`

/* Modal 全量快照 */
const JS_MODAL = `(() => {
  const m = document.querySelector('.ui-modal-card'); if (!m) return JSON.stringify({ ok: false })
  const ov = document.querySelector('.ui-modal-overlay')
  const title = ((m.querySelector('.ui-modal-hd b') || {}).textContent || '').trim()
  const lines = [...m.querySelectorAll('.rc-line')].map(l => ({
    k: ((l.querySelector('.rc-k') || {}).textContent || '').trim(),
    v: ((l.querySelector('.rc-v') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
  }))
  const inp = m.querySelector('#rowCycInput')
  const apply = [...m.querySelectorAll('.ui-modal-ft .btn')].find(b => /应用/.test(b.textContent || ''))
  const r = m.getBoundingClientRect()
  return JSON.stringify({ ok: true, title, lines,
    chips: [...m.querySelectorAll('.cb-chip')].map(x => (x.textContent || '').replace(/\\s+/g, ' ').trim()),
    val: inp ? inp.value : null, bad: !!(inp && inp.classList.contains('bad')),
    focus: (document.activeElement && document.activeElement.id) || '',
    sum: ((m.querySelector('.cb-sum') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
    note: ((m.querySelector('.cb-note') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
    applyDisabled: apply ? !!apply.disabled : null,
    z: (ov ? getComputedStyle(ov).zIndex : '') + '/' + getComputedStyle(m).zIndex,
    rect: { t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    inViewport: r.top >= -1 && r.bottom <= window.innerHeight + 1 })
})()`

const JS_FILL = (val) => `(() => {
  const el = document.querySelector('#rowCycInput'); if (!el) return 'no-input'
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  el.focus(); setter.call(el, ${JSON.stringify(val)})
  el.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'
})()`

const JS_APPLY = `(() => {
  const b = [...document.querySelectorAll('.ui-modal-ft .btn')].find(x => /应用/.test(x.textContent || ''))
  if (!b) return 'no-apply'; if (b.disabled) return 'disabled'; b.click(); return 'clicked' })()`

const JS_CLOSE_MODAL = `(() => {
  const b = [...document.querySelectorAll('.ui-modal-ft .btn')].find(x => /取消/.test(x.textContent || ''))
  if (!b) return 'no-cancel'; b.click(); return 'clicked' })()`

const JS_TOAST = `(() => { const t = document.querySelector('.toast .toast-msg'); return t ? t.textContent.trim() : '' })()`

const JS_CLOSE_POPS = `(() => { const ov = document.querySelector('.pop-overlay'); if (ov) { ov.click(); return 'overlay' } return 'none' })()`

const JS_EXIT_EDIT = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn')].find(x => /取消/.test(x.textContent || '') && x.offsetParent !== null)
  if (!b) return 'no-btn'; b.click(); return 'clicked:' + (b.textContent || '').trim() })()`

async function toastOnce(page) {
  for (let i = 0; i < 26; i++) {
    const t = await page.eval(JS_TOAST)
    if (t) return t
    await sleep(150)
  }
  return ''
}
/* toast 活 3~4s、同一句话连点两次完全重样 ⇒ 点「应用」前先等上一条自然灭（v617 教训） */
async function waitToastClear(page, max = 32) {
  for (let i = 0; i < max; i++) {
    if (!(await page.eval(JS_TOAST))) return true
    await sleep(200)
  }
  return false
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const isLocal = /127\.0\.0\.1|localhost/.test(BASE)
  const browser = await launch(isLocal ? { extraArgs: ['--no-proxy-server'] } : {})
  const page = await browser.newPage()
  await page.enable()

  await page.goto(BASE, 3000)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  const build = await page.eval(`(() => document.documentElement.dataset.build || window.__HG_BUILD__ || '?')()`)
  log('构建号:', build)
  chk('Z0', String(build).indexOf('v618') >= 0, 'build=' + build)
  await page.eval(JS_HOOK)

  let ready = { ok: false, rows: 0 }
  for (let i = 0; i < 22; i++) {
    ready = JSON.parse(await page.eval(JS_READY))
    if (ready.ok && ready.rows > 0) break
    await sleep(600)
  }
  chk('Z1', ready.ok && ready.rows > 0, JSON.stringify(ready))

  /* 进入编辑态（改单） */
  log('点改单:', await page.eval(JS_ENTER_EDIT))
  await sleep(1200)
  const c1 = JSON.parse(await page.eval(JS_CONFIRM_OK))
  if (c1.ok) { log('确认进入:', JSON.stringify(c1)); await sleep(2500) }
  let ed = { ok: false, rows: 0 }
  for (let i = 0; i < 20; i++) {
    ed = JSON.parse(await page.eval(JS_EDIT_READY))
    if (ed.ok && ed.rows > 0) break
    await sleep(700)
  }
  chk('Z2', ed.ok && ed.rows > 0, JSON.stringify(ed))
  await page.screenshot(OUT + '/B0-编辑态工具栏.png')

  /* ---- B0 常驻：没勾任何行时按钮就在 ---- */
  const b0 = JSON.parse(await page.eval(JS_BATCH_BTN))
  chk('B0', b0.ok && b0.shown && b0.h >= 28 && b0.badge === '',
    `shown=${b0.shown} h=${b0.h} w=${b0.w} badge="${b0.badge}"`)

  /* ---- B1 未勾选点开：三动作全 disabled + 引导 ---- */
  log('开面板:', await page.eval(JS_OPEN_BATCH))
  await sleep(600)
  const p1 = JSON.parse(await page.eval(JS_BATCH_PANEL))
  const allDis = (p1.items || []).length === 3 && p1.items.every(x => x.dis)
  chk('B1', p1.ok && /未勾选商品/.test(p1.head) && allDis
    && (p1.tips || []).some(t => /先在序号列勾选商品/.test(t)) && p1.inViewport,
    `head=${p1.head} items=${JSON.stringify((p1.items || []).map(i => [i.n, i.dis]))} rect=${JSON.stringify(p1.rect)}`)
  await page.screenshot(OUT + '/B1-未勾选时的批量操作.png')
  await page.eval(JS_CLOSE_POPS)
  await sleep(300)

  /* ---- B2 勾 1 行（真点击复选框） ---- */
  const heads = JSON.parse(await page.eval(JS_HEADS))
  log('列头:', JSON.stringify(heads))
  if (heads.i < 0) throw new Error('找不到「到货周期」列')
  const pick = JSON.parse(await page.eval(JS_PICK(heads.i)))
  log('挑行:', JSON.stringify(pick))
  chk('B2', pick.ok && pick.picked, JSON.stringify(pick))
  await sleep(500)
  const b2 = JSON.parse(await page.eval(JS_BATCH_BTN))
  chk('B2b', b2.ok && b2.badge === '1', `badge="${b2.badge}"`)
  const cyc0 = JSON.parse(await page.eval(JS_ROW_CYCLE(heads.i, pick.name)))
  log('勾中行原周期:', JSON.stringify(cyc0))
  await page.screenshot(OUT + '/B2-勾选1行后.png')

  /* ---- B3 面板第三项计数 = 1 ---- */
  log('开面板:', await page.eval(JS_OPEN_BATCH))
  await sleep(600)
  const p2 = JSON.parse(await page.eval(JS_BATCH_PANEL))
  const cycItem = (p2.items || []).find(i => /批量设置到货周期/.test(i.t))
  chk('B3', !!cycItem && cycItem.n === 1 && !cycItem.dis && /已选 1 个商品/.test(p2.head),
    `head=${p2.head} items=${JSON.stringify((p2.items || []).map(i => [i.n, i.dis]))}`)
  await page.screenshot(OUT + '/B3-批量操作三项.png')

  /* ---- C1 打开 Modal ---- */
  log('点设置周期:', await page.eval(JS_CLICK_CYC_ITEM))
  await sleep(1200)
  const m1 = JSON.parse(await page.eval(JS_MODAL))
  chk('C1', m1.ok && m1.title === '批量设置到货周期' && m1.inViewport
    && (m1.lines || []).some(l => l.k === '已勾选' && /1\s*个商品/.test(l.v))
    && (m1.lines || []).some(l => l.k === '涉及品牌' && l.v && l.v !== '—')
    && (m1.chips || []).some(c => /未设置\s*×\s*1/.test(c)),
    `title=${m1.title} lines=${JSON.stringify(m1.lines)} chips=${JSON.stringify(m1.chips)} rect=${JSON.stringify(m1.rect)} z=${m1.z}`)
  if (!m1.ok) throw new Error('Modal 未打开')
  await page.screenshot(OUT + '/C1-按行设置弹窗.png')

  /* ---- C2 自动聚焦 + C3 空输入 ---- */
  chk('C2', m1.focus === 'rowCycInput', 'activeElement=' + m1.focus)
  chk('C3', /填一个到货天数/.test(m1.sum) && m1.applyDisabled === true,
    `sum=${m1.sum} disabled=${m1.applyDisabled}`)

  /* ---- C4 非法值 ---- */
  await page.eval(JS_FILL('999'))
  await sleep(500)
  const m2 = JSON.parse(await page.eval(JS_MODAL))
  chk('C4', /0~365/.test(m2.sum) && m2.applyDisabled === true && m2.bad === true,
    `sum=${m2.sum} disabled=${m2.applyDisabled} bad=${m2.bad}`)

  /* ---- C5 预告 ---- */
  await page.eval(JS_FILL('3'))
  await sleep(500)
  const m3 = JSON.parse(await page.eval(JS_MODAL))
  chk('C5', /将修改\s*1\s*个商品/.test(m3.sum) && !/原本已有别的周期/.test(m3.sum) && m3.applyDisabled === false,
    `sum=${m3.sum} disabled=${m3.applyDisabled}`)
  await page.screenshot(OUT + '/C5-预告将修改1个.png')

  /* ---- C6 真应用 ---- */
  log('点应用:', await page.eval(JS_APPLY))
  const t1 = await toastOnce(page)
  await sleep(900)
  const m4 = JSON.parse(await page.eval(JS_MODAL))
  const cyc3 = JSON.parse(await page.eval(JS_ROW_CYCLE(heads.i, pick.name)))
  chk('C6', /已把\s*1\s*个商品的到货周期设为\s*\+3天/.test(t1) && !m4.ok
    && cyc3.ok && cyc3.txt === '+3天',
    `toast="${t1}" modalGone=${!m4.ok} row=${cyc3.txt}`)
  await page.screenshot(OUT + '/C6-应用后.png')

  /* ---- C7 幂等：再设同值 ---- */
  await waitToastClear(page)
  const b3 = JSON.parse(await page.eval(JS_BATCH_BTN))
  await page.eval(JS_OPEN_BATCH)
  await sleep(500)
  await page.eval(JS_CLICK_CYC_ITEM)
  await sleep(1000)
  await page.eval(JS_FILL('3'))
  await sleep(500)
  const m5 = JSON.parse(await page.eval(JS_MODAL))
  chk('C7', b3.badge === '1' && /已经是\s*\+3\s*天了，无需修改/.test(m5.sum) && m5.applyDisabled === true,
    `badge=${b3.badge} sum=${m5.sum} disabled=${m5.applyDisabled}`)
  await page.screenshot(OUT + '/C7-幂等提示.png')

  /* ---- C8 复原 = 0 ---- */
  await page.eval(JS_FILL('0'))
  await sleep(400)
  log('点应用(复原):', await page.eval(JS_APPLY))
  const t2 = await toastOnce(page)
  await sleep(900)
  const cyc0b = JSON.parse(await page.eval(JS_ROW_CYCLE(heads.i, pick.name)))
  chk('C8', /设为\s*未设置/.test(t2) && cyc0b.ok && cyc0b.txt === '—',
    `toast="${t2}" row=${cyc0b.txt}`)

  /* ---- E1 退出编辑态（不计负） ---- */
  log('退出编辑态:', await page.eval(JS_EXIT_EDIT))
  await sleep(1500)
  await page.eval(JS_CONFIRM_OK)
  await sleep(1000)
  const stillEdit = JSON.parse(await page.eval(JS_EDIT_READY))
  log('E1 退出后 editGrid=', stillEdit.ok)

  /* ---- D1 零报错 ---- */
  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('D1', (errs || []).length === 0, JSON.stringify(errs))

  log('\n=== 结果 ' + Object.keys(res).filter(k => res[k]).length + '/' + Object.keys(res).length + ' ===')
  if (fail.length) log('FAILED:', fail.join(', '))
  fs.writeFileSync(OUT + '/result.json', JSON.stringify({ res, fail, pick }, null, 2))
  await browser.close()
}

main().catch(async (e) => { console.error('FATAL', e && e.message); process.exit(1) })
