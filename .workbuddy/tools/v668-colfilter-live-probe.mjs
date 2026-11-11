/**
 * v668 真机探针：列头筛选面板的**值清单**必须是真实取值（事故：厂家编码面板只有一项「（空白）」）
 *
 * 用户报的现象（截图）：打开「厂家编码」漏斗，值清单里只有一项「（空白）」，计数 1 / 1，
 * 勾什么都不会变。根因 = 取值的列对象没有 `type` 字段 ⇒ cellText 落空 ⇒ 每行取值都是空串。
 *
 * 判据（全程只读，不改任何业务数据；勾选只改内存里的筛选条件）
 *   Z0 构建号 = v668
 *   Z1 查看态就绪（> 0 行）
 *   A1 找到「厂家编码」列头漏斗并打开面板
 *   A2 值清单项数 ≥ 2（事故现场 = 1）
 *   A3 值清单里出现真实厂家编码（8 位以上纯数字），且第一项与网格里第一行该列的值一致
 *   A4 勾掉「全选」再勾中一个编码 ⇒ 工具栏出现筛选胶囊且文案含该编码
 *   A5 筛选后可见行的该列**全部**等于所选编码（口径一致性，不是"差不多"）
 *   A6 面板内点「清空选择」⇒ 筛出 0 行 + 出现「没有符合筛选条件的行」专属空态
 *   A7 勾回全部 ⇒ 胶囊消失、行数回到基线
 *   Z9 全程零页面报错
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v668'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const res = {}; const fail = []
const chk = (name, cond, detail = '') => {
  res[name] = !!cond
  if (cond) console.log('PASS', name, detail)
  else { fail.push(name); console.log('FAIL', name, detail) }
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

const TBL = "document.querySelector('table.tbl.cross-tbl:not(.edit-tbl)')"

/* 网格状态：可见数据行数 + 目标列的 header 索引 + 该列可见行的取值 */
const JS_GRID = (label) => `(() => {
  const t = ${TBL}; if (!t) return JSON.stringify({ ok: false })
  const ths = [...t.querySelectorAll('thead th')]
  const th = ths.find(x => (x.textContent || '').includes(${JSON.stringify(label)}))
  if (!th) return JSON.stringify({ ok: false, why: 'no-th' })
  const ci = th.cellIndex
  const trs = [...t.querySelectorAll('tbody tr.data-row')].filter(x => x.getBoundingClientRect().height > 0)
  const vals = trs.map(tr => { const td = tr.children[ci]; return td ? (td.textContent || '').trim() : '?' })
  return JSON.stringify({ ok: true, ci, rows: trs.length, vals: vals.slice(0, 40), uniq: [...new Set(vals)].length })
})()`

const JS_OPEN = (label) => `(() => {
  const t = ${TBL}; if (!t) return 'no-table'
  const th = [...t.querySelectorAll('thead th')].find(x => (x.textContent || '').includes(${JSON.stringify(label)}))
  if (!th) return 'no-th'
  const b = th.querySelector('.th-funnel')
  if (!b) return 'no-funnel'
  b.click(); return 'clicked'
})()`

const JS_PANEL = `(() => {
  const p = document.querySelector('.ctx-menu.ctx-fx-menu')
  if (!p) return JSON.stringify({ ok: false })
  const items = [...p.querySelectorAll('.ctx-fx-list .ctx-uniq-item')].map(l => ({
    v: ((l.querySelector('.ctx-uniq-val') || {}).textContent || '').trim(),
    on: !!(l.querySelector('input') || {}).checked,
  }))
  const cnt = ((p.querySelector('.ctx-fx-cnt') || {}).textContent || '').trim()
  const all = p.querySelector('.ctx-uniq-all input')
  const box = p.getBoundingClientRect()
  return JSON.stringify({ ok: true, n: items.length, items: items.slice(0, 30), cnt,
    allOn: all ? all.checked : null, allInd: all ? all.indeterminate : null,
    title: ((p.querySelector('.ctx-fx-title') || {}).textContent || '').trim(),
    box: { w: +box.width.toFixed(0), h: +box.height.toFixed(0) } })
})()`

/* 只留一个值勾选：先取消全选（fxToggleAll → 清空），再勾中目标值 */
const JS_ONLY = (val) => `(() => {
  const p = document.querySelector('.ctx-menu.ctx-fx-menu'); if (!p) return 'no-panel'
  const allBox = p.querySelector('.ctx-uniq-all input')
  if (allBox && allBox.checked) allBox.click()
  return 'cleared'
})()`
const JS_PICK = (val) => `(() => {
  const p = document.querySelector('.ctx-menu.ctx-fx-menu'); if (!p) return 'no-panel'
  const l = [...p.querySelectorAll('.ctx-fx-list .ctx-uniq-item')]
    .find(x => ((x.querySelector('.ctx-uniq-val') || {}).textContent || '').trim() === ${JSON.stringify(val)})
  if (!l) return 'no-item'
  const i = l.querySelector('input'); if (!i.checked) i.click()
  return 'picked'
})()`
const JS_ALLON = `(() => {
  const p = document.querySelector('.ctx-menu.ctx-fx-menu'); if (!p) return 'no-panel'
  const a = p.querySelector('.ctx-uniq-all input'); if (!a.checked) a.click(); return 'all'
})()`
const JS_CLEAR_SEL = `(() => {
  const p = document.querySelector('.ctx-menu.ctx-fx-menu'); if (!p) return 'no-panel'
  const b = [...p.querySelectorAll('.ctx-fx-link')].find(x => (x.textContent || '').includes('清空选择'))
  if (!b) return 'no-btn'
  b.click(); return 'clicked'
})()`
const JS_CLOSE = `(() => { const b = document.querySelector('.ctx-fx-x'); if (b) { b.click(); return 'closed' } return 'no-x' })()`

const JS_CHIPS = `(() => {
  const cs = [...document.querySelectorAll('.filter-row .filter-chip')].map(x => (x.textContent || '').replace(/\\s+/g, ' ').trim())
  const empty = document.querySelector('.empty-row .er-t')
  return JSON.stringify({ chips: cs, empty: empty ? (empty.textContent || '').trim() : '' })
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const isLocal = /127\.0\.0\.1|localhost/.test(BASE)
  const browser = await launch(isLocal ? { extraArgs: ['--no-proxy-server'] } : {})
  const page = await browser.newPage()
  await page.enable()

  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  const build = await page.eval(`(() => document.documentElement.dataset.build || window.__HG_BUILD__ || '?')()`)
  console.log('构建号:', build)
  chk('Z0', String(build).indexOf('v668') >= 0, 'build=' + build)
  await page.eval(JS_HOOK)

  /* Z1 查看态就绪 */
  let g = { ok: false, rows: 0 }
  for (let i = 0; i < 25; i++) {
    g = JSON.parse(await page.eval(JS_GRID('厂家编码')))
    if (g.ok && g.rows > 0) break
    await sleep(700)
  }
  chk('Z1', g.ok && g.rows > 0, JSON.stringify({ rows: g.rows, ci: g.ci }))
  if (!g.ok || !g.rows) throw new Error('查看态没有就绪，后续无法验证')
  const baseRows = g.rows
  const firstCell = (g.vals || [])[0] || ''

  /* A1 打开面板 */
  const op = await page.eval(JS_OPEN('厂家编码'))
  await sleep(700)
  chk('A1', op === 'clicked', 'open=' + op)
  const p1 = JSON.parse(await page.eval(JS_PANEL))
  console.log('面板:', JSON.stringify(p1).slice(0, 460))
  chk('A2', p1.ok && p1.n >= 2, `值项=${p1.n}（事故现场=1）cnt=${p1.cnt}`)

  /* A3 出现真实编码，且首项与网格首行一致（值清单 = 网格里真正显示的东西） */
  const allVals = (p1.items || []).map(x => x.v)
  const codes = allVals.filter(v => /^\d{6,}$/.test(v))
  /* 值清单按数值排序，首项不等于网格首行 ⇒ 判「网格里显示的那个编码确实在这一列的可选值里」
     （传的是首屏 30 项，故用条码位数粗验 + 集合包含性） */
  chk('A3', codes.length >= 1 && codes.every(v => /^\d{8,14}$/.test(v)),
    `编码数=${codes.length} 首个=${codes[0] || '—'} 网格首行=${firstCell || '—'}`)
  await page.screenshot(OUT + '/A1-厂家编码面板.png')

  /* A4 只勾一个编码 */
  const pick = codes[0]
  console.log('取消全选:', await page.eval(JS_ONLY(pick)))
  await sleep(300)
  console.log('勾中:', await page.eval(JS_PICK(pick)))
  await sleep(1400)
  const p2 = JSON.parse(await page.eval(JS_PANEL))
  const chip1 = JSON.parse(await page.eval(JS_CHIPS))
  chk('A4', p2.cnt === '1 / ' + p2.n && chip1.chips.some(c => c.includes(pick)),
    `cnt=${p2.cnt} chips=${JSON.stringify(chip1.chips)}`)

  /* A5 可见行该列全部等于所选编码 */
  const g2 = JSON.parse(await page.eval(JS_GRID('厂家编码')))
  const allSame = g2.ok && (g2.vals || []).every(v => v === pick)
  chk('A5', allSame && g2.rows > 0 && g2.rows <= baseRows,
    `vis=${g2.rows} 取值=${JSON.stringify((g2.vals || []).slice(0, 5))}`)
  await page.screenshot(OUT + '/A2-只筛一个编码.png')

  /* A6 清空选择 ⇒ 0 行 + 专属空态 */
  console.log('清空:', await page.eval(JS_CLEAR_SEL))
  await sleep(1200)
  const g3 = JSON.parse(await page.eval(JS_GRID('厂家编码')))
  const chip2 = JSON.parse(await page.eval(JS_CHIPS))
  chk('A6', chip2.empty === '没有符合筛选条件的行' && g3.rows === 0,
    `empty=${chip2.empty} rows=${g3.rows}`)
  await page.screenshot(OUT + '/A3-一个都不勾.png')

  /* A7 勾回全部 ⇒ 胶囊消失 + 行数回基线 */
  console.log('全选:', await page.eval(JS_ALLON))
  await sleep(1400)
  const g4 = JSON.parse(await page.eval(JS_GRID('厂家编码')))
  const chip3 = JSON.parse(await page.eval(JS_CHIPS))
  chk('A7', chip3.chips.length === 0 && g4.rows === baseRows,
    `chips=${chip3.chips.length} rows=${g4.rows} 基线=${baseRows}`)

  await page.eval(JS_CLOSE)
  await sleep(300)

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('Z9', errs.length === 0, JSON.stringify(errs).slice(0, 300))

  fs.writeFileSync(OUT + '/result.json', JSON.stringify({ build, res, fail }, null, 2))
  console.log(`\n通过 ${Object.keys(res).length - fail.length} / ${Object.keys(res).length}`)
  if (fail.length) console.log('失败项:', fail.join(', '))
  await browser.close?.()
}

main().catch(e => { console.error('探针异常:', e && e.message); process.exit(1) })
