/**
 * v617 验证：按品牌批量设置到货周期。
 *
 * 用户场景（原话）：「做「按品牌批量设置到货周期」」。
 * 起因是 v616 做完周期筛选后实测：本期清单 294 个商品里 238 个没设周期，筛 +3 是空表。
 *
 * 判据
 *   Z0 构建号 v617
 *   Z1 查看态就绪
 *   A1 「到货周期」面板底部有「按品牌批量设置周期」入口
 *   A2 点入口 → Modal 打开，标题正确，遮罩在视口内（未被全屏层压住）
 *   A3 列头 6 列（品牌/在售/停用/已设/当前周期分布/设为）；行数 == 品牌数
 *   A4 「蒙牛低温」= 在售 159 / 停用 4 / 已设 35；分布含 +3天×13 +4天×21 +6天×1 未设×128
 *   A5 填「蒙牛鲜奶」=3 → 预告「将修改 34 个商品（1 个品牌），其中 16 个原本已有别的周期」
 *      （蒙牛鲜奶 dist = +2×16 +3×5 未设×18 ⇒ 改 16+18=34，其中 16 个原本是 +2）
 *   A6 填非法值 → 提示不合法 + 「应用」disabled + 行内出现 ?
 *   A7 取消 → Modal 关闭，且服务端 stats 未被改动（蒙牛鲜奶 set 仍 21）
 *   C1 应用「新希望 = 3」→ toast「已更新 21 个商品」；服务端 stats 新希望 set=21
 *   C2 本地同步：不重载页面，周期面板「+3天」的档位数 +21（改之前是 18）
 *   C3 复原「新希望 = 0」→ 服务端 stats set 回到 0
 *   B1 编辑态周期面板**没有**该入口（改档案不在"改单中"做，两态刻意不同构）
 *   D1 全程零页面报错
 *
 * ⚠️ 写库范围：只动「新希望」21 个商品（原本全部未设 = 0），测完设回 0 即完全复原。
 *    「光明」（2 个）留给 curl 侧验证，本探针不动。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v617'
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

/* 查看态网格是否就绪（用「到货周期」按钮存在当判据，比数行更稳：虚拟滚动下 DOM 行数浮动） */
const JS_READY = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn')].find(x => (x.textContent||'').includes('到货周期'))
  const rows = document.querySelectorAll('table.tbl.cross-tbl:not(.edit-tbl) tbody tr.data-row').length
  return JSON.stringify({ ok: !!b, rows })
})()`

const JS_OPEN_CYC = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn')].find(x => (x.textContent || '').includes('到货周期'))
  if (!b) return 'no-btn'; b.click(); return 'clicked'
})()`

/* 周期面板：入口是否存在 + 逐档行数（档位数字来自 computed，不受虚拟滚动影响） */
const JS_CYC_PANEL = `(() => {
  const p = document.querySelector('.cycle-pop')
  if (!p) return JSON.stringify({ ok: false })
  const entry = p.querySelector('.cyc-set-entry')
  const items = [...p.querySelectorAll('.bp-item')].map(l => ({
    days: Number((l.querySelector('input') || {}).value),
    n: Number(((l.querySelector('.bp-n') || {}).textContent || '0').trim()),
  }))
  return JSON.stringify({ ok: true, entry: !!entry,
    entryText: entry ? (entry.textContent || '').replace(/\\s+/g, ' ').trim() : '',
    entryH: entry ? +entry.getBoundingClientRect().height.toFixed(1) : 0,
    items })
})()`

const JS_CLOSE_POPS = `(() => {
  const ov = document.querySelector('.pop-overlay')
  if (ov) { ov.click(); return 'overlay' }
  return 'none' })()`

const JS_CLICK_ENTRY = `(() => {
  const e = document.querySelector('.cyc-set-entry'); if (!e) return 'no-entry'
  e.click(); return 'clicked'
})()`

/* Modal 全量快照 */
const JS_MODAL = `(() => {
  const m = document.querySelector('.ui-modal-card'); if (!m) return JSON.stringify({ ok: false })
  const ov = document.querySelector('.ui-modal-overlay')
  const title = ((m.querySelector('.ui-modal-hd b') || {}).textContent || '').trim()
  const ths = [...m.querySelectorAll('.cb-table thead th')].map(x => (x.textContent || '').trim())
  const rows = [...m.querySelectorAll('.cb-table tbody tr')].map(t => {
    const g = s => { const e = t.querySelector(s); return e ? (e.textContent || '').trim() : '' }
    const inp = t.querySelector('.cb-input')
    return { name: g('.cb-bname'),
      nums: [...t.querySelectorAll('td.num')].map(x => (x.textContent || '').trim()),
      dist: [...t.querySelectorAll('.cb-chip')].map(x => (x.textContent || '').replace(/\\s+/g, '')).join(' '),
      val: inp ? inp.value : null, bad: !!(inp && inp.classList.contains('bad')),
      done: t.classList.contains('done') }
  })
  const sum = (m.querySelector('.cb-sum') || {}).textContent || ''
  const apply = [...m.querySelectorAll('.ui-modal-ft .btn')].find(b => /应用/.test(b.textContent || ''))
  const r = m.getBoundingClientRect()
  return JSON.stringify({ ok: true, title, ths, rows,
    sum: sum.replace(/\\s+/g, ' ').trim(),
    applyText: apply ? (apply.textContent || '').trim() : '',
    applyDisabled: apply ? !!apply.disabled : null,
    overlayZ: ov ? getComputedStyle(ov).zIndex : '',
    cardZ: getComputedStyle(m).zIndex,
    rect: { t: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) },
    inViewport: r.top >= -1 && r.bottom <= window.innerHeight + 1 })
})()`

const JS_FILL = (brand, val) => `(() => {
  const tr = [...document.querySelectorAll('.cb-table tbody tr')].find(t => {
    const c = t.querySelector('.cb-bname'); return c && (c.textContent || '').trim() === ${JSON.stringify(brand)}
  })
  if (!tr) return 'no-row'
  const el = tr.querySelector('.cb-input'); if (!el) return 'no-input'
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  el.focus(); setter.call(el, ${JSON.stringify(val)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return 'ok'
})()`

const JS_CLOSE_MODAL = `(() => {
  const b = [...document.querySelectorAll('.ui-modal-ft .btn')].find(x => /取消/.test(x.textContent || ''))
  if (!b) return 'no-cancel'; b.click(); return 'clicked'
})()`

const JS_APPLY = `(() => {
  const b = [...document.querySelectorAll('.ui-modal-ft .btn')].find(x => /应用/.test(x.textContent || ''))
  if (!b) return 'no-apply'; if (b.disabled) return 'disabled'; b.click(); return 'clicked'
})()`

/* toast 只活 3~4s ⇒ 一出现就收（轮询，别固定 sleep） */
const JS_TOAST = `(() => { const t = document.querySelector('.toast .toast-msg'); return t ? t.textContent.trim() : '' })()`

/* 服务端复核（stats 是后端现算的，比本地状态更可信） */
const JS_STATS = (brand) => `(() => {
  const t = localStorage.getItem('hergent_v2_token') || ''
  return fetch('/api/products/arrival-stats', { headers: { Authorization: 'Bearer ' + t } })
    .then(r => r.json()).then(d => {
      const b = (d.brands || []).find(x => x.brand === ${JSON.stringify(brand)})
      return JSON.stringify(b ? { brand: b.brand, total: b.total, active: b.active,
        inactive: b.inactive, set: b.set, dist: b.dist } : { brand: 'MISSING' })
    })})()`

const JS_ENTER_EDIT = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('改单') && x.offsetParent !== null)
  if (!b) return JSON.stringify({ ok: false }); b.click(); return JSON.stringify({ ok: true }) })()`

const JS_CONFIRM_OK = `(() => {
  const b = document.querySelector('.ui-cd-danger')
    || [...document.querySelectorAll('.ui-cd-box button, .imp-modal button, .modal button, [role="dialog"] button')]
        .find(x => /仍要|确定|确认|进入/.test(x.textContent || ''))
  if (!b) return JSON.stringify({ ok: false })
  if (b.disabled) return JSON.stringify({ ok: false, why: 'disabled' })
  b.click(); return JSON.stringify({ ok: true }) })()`

const JS_EDIT_READY = `(() => JSON.stringify({ ok: !!document.querySelector('.edit-grid-wrap'),
  rows: document.querySelectorAll('.edit-grid-wrap tbody tr').length }))()`

const JS_EXIT_EDIT = `(() => {
  const b = [...document.querySelectorAll('.grid-ctl-row .btn, button')]
    .find(x => /取消|退出/.test(x.textContent || '') && x.offsetParent !== null && !/退出全屏/.test(x.textContent || ''))
  if (!b) return 'no-btn'; b.click(); return 'clicked:' + (b.textContent || '').trim()
})()`

async function toastOnce(page) {
  for (let i = 0; i < 26; i++) {
    const t = await page.eval(JS_TOAST)
    if (t) return t
    await sleep(150)
  }
  return ''
}

/* 🔴 toast 活 3~4s、同一句话连点两次会完全重样 ⇒ 直接 toastOnce 会抓到**上一条残留**，
   然后在写请求还没返回时就判 stats（v617 首轮 C3 就这么假失败：复原确实成功，
   探针却在 150ms 时读到旧值 21）。点「应用」前必须先等上一次 toast 自然消失。 */
async function waitToastClear(page, max = 32) {
  for (let i = 0; i < max; i++) {
    if (!(await page.eval(JS_TOAST))) return true
    await sleep(200)
  }
  return false
}

async function stats(page, brand) {
  try { return JSON.parse(await page.eval(JS_STATS(brand))) } catch (e) { return { brand: 'ERR' } }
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
  chk('Z0', String(build).indexOf('v617') >= 0, 'build=' + build)
  await page.eval(JS_HOOK)

  let ready = { ok: false, rows: 0 }
  for (let i = 0; i < 22; i++) {
    ready = JSON.parse(await page.eval(JS_READY))
    if (ready.ok && ready.rows > 0) break
    await sleep(600)
  }
  chk('Z1', ready.ok && ready.rows > 0, JSON.stringify(ready))

  /* ---- 基线：+3天 档位现有多少行（本地同步的对照） ---- */
  const xhBefore = await stats(page, '新希望')
  log('基线 新希望:', JSON.stringify(xhBefore))
  await page.eval(JS_OPEN_CYC)
  await sleep(700)
  const p0 = JSON.parse(await page.eval(JS_CYC_PANEL))
  const base3 = ((p0.items || []).find(i => i.days === 3) || {}).n
  log('基线周期面板:', JSON.stringify(p0).slice(0, 300))

  /* A1 入口 */
  chk('A1', p0.ok && p0.entry && /按品牌批量设置周期/.test(p0.entryText) && p0.entryH >= 20,
    `entry=${p0.entry} h=${p0.entryH} text=${p0.entryText}`)
  await page.screenshot(OUT + '/A1-周期面板入口.png')

  /* A2 打开 Modal */
  log('点入口:', await page.eval(JS_CLICK_ENTRY))
  await sleep(1200)
  const m1 = JSON.parse(await page.eval(JS_MODAL))
  chk('A2', m1.ok && /按品牌批量设置到货周期/.test(m1.title) && m1.inViewport && Number(m1.overlayZ) >= 1000,
    `title=${m1.title} rect=${JSON.stringify(m1.rect)} z=${m1.overlayZ}/${m1.cardZ}`)
  if (!m1.ok) throw new Error('Modal 未打开')
  await page.screenshot(OUT + '/A2-品牌批量设置面板.png')

  /* A3 列头 + 行数 */
  const mns = (m1.ths || []).join('/')
  chk('A3', mns === '品牌/在售/停用/已设/当前周期分布/设为' && (m1.rows || []).length >= 8,
    `ths=${mns} rows=${(m1.rows || []).length}`)

  /* A4 蒙牛低温 的三列数字 + 分布 */
  const mn = (m1.rows || []).find(r => r.name === '蒙牛低温')
  const okA4 = !!mn && mn.nums[0] === '159' && mn.nums[1] === '4' && mn.nums[2] === '35'
    && /\+3天×\s*13/.test(mn.dist.replace(/\s/g, '')) && /\+4天×\s*21/.test(mn.dist.replace(/\s/g, ''))
    && /\+6天×\s*1/.test(mn.dist.replace(/\s/g, '')) && /未设×\s*128/.test(mn.dist.replace(/\s/g, ''))
  chk('A4', okA4, mn ? `nums=${JSON.stringify(mn.nums)} dist=${mn.dist}` : 'no-row')

  /* A5 填蒙牛鲜奶=3 → 预告 34 / 其中 16 */
  log('填蒙牛鲜奶=3:', await page.eval(JS_FILL('蒙牛鲜奶', '3')))
  await sleep(500)
  const m2 = JSON.parse(await page.eval(JS_MODAL))
  chk('A5', /将修改\s*34\s*个商品（1\s*个品牌），其中\s*16\s*个原本已有别的周期/.test(m2.sum)
    && m2.applyDisabled === false, `sum=${m2.sum} disabled=${m2.applyDisabled}`)
  await page.screenshot(OUT + '/A5-预告将修改34个.png')

  /* A6 非法值 */
  await page.eval(JS_FILL('蒙牛鲜奶', 'abc'))
  await sleep(500)
  const m3 = JSON.parse(await page.eval(JS_MODAL))
  const badRow = (m3.rows || []).find(r => r.name === '蒙牛鲜奶')
  chk('A6', /不合法/.test(m3.sum) && m3.applyDisabled === true && !!badRow && badRow.bad,
    `sum=${m3.sum} disabled=${m3.applyDisabled} bad=${badRow && badRow.bad}`)
  await page.eval(JS_FILL('蒙牛鲜奶', ''))   // 清空，避免影响 A7/C 段
  await sleep(300)

  /* A7 取消 → 未写库 */
  log('取消:', await page.eval(JS_CLOSE_MODAL))
  await sleep(900)
  const m4 = JSON.parse(await page.eval(JS_MODAL))
  const mnAfterCancel = await stats(page, '蒙牛鲜奶')
  chk('A7', !m4.ok && mnAfterCancel.set === 21,
    `modalGone=${!m4.ok} 蒙牛鲜奶 set=${mnAfterCancel.set}(期望21)`)

  /* ---- C1 真应用：新希望 = 3 ---- */
  await page.eval(JS_OPEN_CYC)
  await sleep(600)
  await page.eval(JS_CLICK_ENTRY)
  await sleep(1200)
  log('填新希望=3:', await page.eval(JS_FILL('新希望', '3')))
  await sleep(500)
  const m5 = JSON.parse(await page.eval(JS_MODAL))
  log('应用前预告:', m5.sum)
  log('点应用:', await page.eval(JS_APPLY))
  const t1 = await toastOnce(page)
  const xh1 = await stats(page, '新希望')
  chk('C1', /已更新\s*21\s*个商品/.test(t1) && xh1.set === 21,
    `toast="${t1}" stats.set=${xh1.set} dist=${JSON.stringify(xh1.dist)}`)
  await page.screenshot(OUT + '/C1-应用后toast.png')

  /* ---- C2 本地同步：不重载页面，+3天 档位数应 = base3 + 21 ---- */
  await sleep(600)
  const modalGone2 = !JSON.parse(await page.eval(JS_MODAL)).ok
  await page.eval(JS_OPEN_CYC)
  await sleep(800)
  const p1 = JSON.parse(await page.eval(JS_CYC_PANEL))
  const now3 = ((p1.items || []).find(i => i.days === 3) || {}).n
  chk('C2', modalGone2 && now3 === (base3 + 21),
    `modalClosed=${modalGone2} +3天 ${base3} → ${now3}（期望 ${base3 + 21}）`)
  /* 🔴 C2 读完后周期面板**还开着**（JS_OPEN_CYC 是 toggle）⇒ 后面再点一次会把它关掉，
     Modal 自然打不开（v617 第二轮 C3 就栽在这里：拿到 no-row）。必须先收干净。 */
  log('收面板:', await page.eval(JS_CLOSE_POPS))
  await sleep(600)

  /* ---- C3 复原 新希望 = 0 ---- */
  await waitToastClear(page)             // 等 C1 的 toast 自然灭，否则会抓到残留并把 stats 读早
  await page.eval(JS_OPEN_CYC)
  await sleep(800)
  await page.eval(JS_CLICK_ENTRY)
  await sleep(1400)
  log('填新希望=0:', await page.eval(JS_FILL('新希望', '0')))
  await sleep(600)
  const m6 = JSON.parse(await page.eval(JS_MODAL))
  log('复原前预告:', m6.sum)
  log('点应用:', await page.eval(JS_APPLY))
  const t2 = await toastOnce(page)
  const xh2 = await stats(page, '新希望')
  chk('C3', /已更新\s*21\s*个商品/.test(t2) && xh2.set === 0 && xh2.total === 21,
    `toast="${t2}" set=${xh2.set} total=${xh2.total} dist=${JSON.stringify(xh2.dist)}`)

  /* ---- B1 编辑态模型：面板里没有该入口 ---- */
  const enter = JSON.parse(await page.eval(JS_ENTER_EDIT))
  if (enter.ok) {
    await sleep(900)
    await page.eval(JS_CONFIRM_OK)
    let er = { ok: false }
    for (let i = 0; i < 20; i++) {
      er = JSON.parse(await page.eval(JS_EDIT_READY))
      if (er.ok && er.rows > 0) break
      await sleep(600)
    }
    await page.eval(JS_OPEN_CYC)
    await sleep(700)
    const pe = JSON.parse(await page.eval(JS_CYC_PANEL))
    chk('B1', er.ok && pe.ok && pe.entry === false && (pe.items || []).length > 0,
      `editReady=${er.ok} rows=${er.rows} panel=${pe.ok} entry=${pe.entry} 档位=${(pe.items || []).length}`)
    log('退出编辑态:', await page.eval(JS_EXIT_EDIT))
    await sleep(700)
    log('退出确认:', await page.eval(JS_CONFIRM_OK))
    await sleep(700)
  } else {
    chk('B1', false, '未进入编辑态')
  }

  /* D1 零报错 */
  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('D1', errs.length === 0, JSON.stringify(errs).slice(0, 300))

  fs.writeFileSync(OUT + '/result.json', JSON.stringify({ build, res, fail, errs }, null, 2))
  log('\n==== 汇总 ====', JSON.stringify(res), '\n失败:', fail.length ? fail.join(',') : '无')
  await browser.close()
  process.exit(fail.length ? 1 : 0)
}

main().catch((e) => { console.error('PROBE ERROR', e); process.exit(2) })
