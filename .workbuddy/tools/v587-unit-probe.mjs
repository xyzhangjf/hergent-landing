/**
 * v587 真机验证：冲刺面板单位随规则口径走（金额型 ¥ / 数量型 件 / 混用不给合计）
 *
 *   P1 金额型回归（生产现状全是金额型）：明细表「目标 / 已达成 / 本期贡献 / 距差 / 均单」
 *      必须仍按 ¥ 显示，一个「件」都不许冒出来 —— 本次改的是分支，不能把已正确的改坏。
 *   P2 胶囊文案：含「缺口 ¥」，同样无「件」。
 *   P3 数量型分支（浏览器内存内临时把第一条规则改成 quantity，**不写库**）：
 *      该行目标/贡献/均单变「N 件」；摘要行变成「口径不一致…不做合并汇总」；
 *      胶囊变成「目标口径混用」。随后还原。
 *
 * 判定原则：P1/P2 是硬性回归；P3 若拿不到组件实例则记 SKIP（不伪造通过）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v587-sprint-unit'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json())'
  + '.then(d=>{if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

// 明细表逐行取 5 个数字列 + 摘要行 + 胶囊
const JS_READ = `(() => {
  const pop = document.querySelector('.sprint-pop')
  const bare = document.querySelector('.sprint-card.is-bare')
  const banner = document.querySelector('.sprint-banner')
  const rows = bare ? [...bare.querySelectorAll('.tbl tbody tr')].map(tr => {
    const td = [...tr.querySelectorAll('td')].map(x => (x.innerText || '').replace(/\\s+/g, ' ').trim())
    return { name: td[1] || '', target: td[3], reported: td[4], contrib: td[5], gap: td[6], perOrder: td[7] }
  }) : []
  const chip = document.querySelector('.sprint-chip')
  return JSON.stringify({
    popOpen: !!pop,
    bare: !!bare,
    rowCount: rows.length,
    rows: rows.slice(0, 6),
    banner: banner ? (banner.innerText || '').replace(/\\s+/g, ' ').trim() : '',
    chip: chip ? (chip.innerText || '').replace(/\\s+/g, ' ').trim() : '',
    head: bare ? [...bare.querySelectorAll('.tbl thead th')].map(x => (x.innerText || '').trim()) : []
  })
})()`

// 浏览器内存内把第一条启用规则改为数量型（不写库、不调接口）
const JS_FORCE_QTY = `(() => {
  for (const sel of ['.sprint-card', '.grid-area']) {
    const el = document.querySelector(sel)
    let inst = el && el.__vueParentComponent
    let hops = 0
    while (inst && hops < 12) {
      const st = inst.setupState
      if (st && st.rebateRules) {
        const arr = st.rebateRules
        const list = Array.isArray(arr) ? arr : (arr.value || [])
        const r = list.find(x => x && x.is_active !== 0)
        if (r) { r.target_type = 'quantity'; return JSON.stringify({ ok: true, name: r.scope_name || r.scope_key, src: sel }) }
        return JSON.stringify({ ok: false, why: 'no active rule', n: list.length })
      }
      inst = inst.parent
      hops++
    }
  }
  return JSON.stringify({ ok: false, why: 'no setupState' })
})()`

const JS_RESTORE = `(() => {
  for (const sel of ['.sprint-card', '.grid-area']) {
    const el = document.querySelector(sel)
    let inst = el && el.__vueParentComponent
    let hops = 0
    while (inst && hops < 12) {
      const st = inst.setupState
      if (st && st.rebateRules) {
        const arr = st.rebateRules
        const list = Array.isArray(arr) ? arr : (arr.value || [])
        for (const r of list) if (r) r.target_type = 'amount'
        return JSON.stringify({ ok: true, n: list.length })
      }
      inst = inst.parent
      hops++
    }
  }
  return JSON.stringify({ ok: false })
})()`

const errors = []
const results = {}
const log = (...a) => console.log(...a)

const browser = await launch()
const page = await browser.newPage()
await page.enable()
page.on?.('Runtime.exceptionThrown', (e) => errors.push(e?.exceptionDetails?.text || 'exception'))

await page.goto(BASE, 3500)
await page.eval(JS_LOGIN(USER, PASS))
await page.goto(BASE + '/#/forecast', 7000)
await sleep(4000)

const exit = JSON.parse(await page.eval(`JSON.stringify({url:location.href, hasGrid:!!document.querySelector('.grid-area'), hasChip:!!document.querySelector('.sprint-chip')})`))
log('进入页面:', JSON.stringify(exit))
if (!exit.hasChip) { log('!! 胶囊未渲染，后续判定无意义'); }

// 打开看板：真实鼠标悬停
const pos = JSON.parse(await page.eval(`(() => {
  const c = document.querySelector('.sprint-chip')
  if (!c) return JSON.stringify({})
  c.scrollIntoView({ block: 'center' })
  const r = c.getBoundingClientRect()
  return JSON.stringify({ x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1) })
})()`))
await sleep(500)
if (pos.x) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y, button: 'none', clickCount: 0 })
  await sleep(900)
}

const base = JSON.parse(await page.eval(JS_READ))
log('P1 金额型（生产现状）明细:', JSON.stringify(base.rows.slice(0, 3)))
log('P1 表头:', JSON.stringify(base.head))
log('P1 摘要:', base.banner)
log('P2 胶囊:', base.chip)

const hasRow = base.rowCount > 0
const moneyRe = /^¥[\d,]+(\.\d+)?$|^—$/
const amountOk = hasRow && base.rows.every(r =>
  moneyRe.test(r.contrib || '') && (!r.target || moneyRe.test(r.target)) && !/件/.test((r.target || '') + (r.contrib || '') + (r.perOrder || '')))
results.p1 = amountOk
log('P1 金额型无「件」且格式为 ¥:', amountOk ? 'PASS' : 'FAIL')
if (hasRow) {
  const bad = base.rows.filter(r => /件/.test((r.target || '') + (r.reported || '') + (r.contrib || '') + (r.perOrder || '')))
  if (bad.length) log('   异常行:', JSON.stringify(bad))
}

results.p2 = /缺口 ¥/.test(base.chip) && !/件/.test(base.chip)
log('P2 胶囊为 ¥ 且无「件」:', results.p2 ? 'PASS' : 'FAIL')

await page.screenshot(OUT + '/真机-金额型-单位正常.png')

// ── P3 数量型分支（仅内存）
let p3 = 'SKIP'
const forced = JSON.parse(await page.eval(JS_FORCE_QTY))
log('P3 强制数量型:', JSON.stringify(forced))
if (forced.ok) {
  await sleep(700)
  const q = JSON.parse(await page.eval(JS_READ))
  log('P3 改后明细(前2):', JSON.stringify(q.rows.slice(0, 2)))
  log('P3 改后摘要:', q.banner)
  log('P3 改后胶囊:', q.chip)
  const qtyRowOk = q.rows.some(r => /件/.test((r.target || '') + (r.contrib || '') + (r.perOrder || '')))
  const bannerMixed = /口径不一致|不合并汇总/.test(q.banner)
  const chipMixed = /目标口径混用/.test(q.chip)
  p3 = qtyRowOk && bannerMixed && chipMixed
  log('P3 判定 件单位/摘要混用/胶囊混用:', JSON.stringify({ qtyRowOk, bannerMixed, chipMixed }))
  await page.screenshot(OUT + '/真机-数量型-单位与混用提示.png')
  const restored = JSON.parse(await page.eval(JS_RESTORE))
  await sleep(600)
  const back = JSON.parse(await page.eval(JS_READ))
  log('P3 还原:', JSON.stringify(restored), '| 摘要回到:', back.banner.slice(0, 60))
  log('P3 还原后胶囊:', back.chip)
}
results.p3 = p3

log('---')
log('P1 金额型回归 =', results.p1 ? 'PASS' : 'FAIL')
log('P2 胶囊单位    =', results.p2 ? 'PASS' : 'FAIL')
log('P3 数量型分支  =', results.p3 === 'SKIP' ? 'SKIP（未取到组件实例）' : (results.p3 ? 'PASS' : 'FAIL'))
log('页面错误:', JSON.stringify(errors.slice(-3)))
await browser.close()
