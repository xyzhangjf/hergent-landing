#!/usr/bin/env node
/**
 * 层级护栏 v882：**列设置模态必须压过所有页面级非模态浮层，且必须 Teleport 到 body**。
 *
 * 为什么需要它（真机 elementFromPoint 取证，2026-11-14）：
 *   v881 把列设置从「齿轮旁下拉」改成「居中模态」，却沿用了旧下拉的 1100/1101 档；
 *   而工具条触发按钮 `.tb-pop`（品牌 / 到货周期 / 复制报单）恰是 1101。结果：
 *     ① 遮罩 1100 < 按钮 1101 ⇒ 按钮穿透遮罩、在暗底上高亮；
 *     ② 模态 1101 = 按钮 1101 ⇒ 同档按 DOM 顺序，查看态按钮在模态之后 ⇒ 按钮盖住面板，
 *        改单态 DOM 顺序相反 ⇒ 同一面板两态表现不一致；
 *     ③ 工具弹层 1116 / 天气 1121 / 外壳 1122 全高于模态 ⇒ 一并盖住列设置；
 *     ④ 模态留在页面 DOM 里，全屏层 `.grid-area.is-fs{z-index:1000}` 会把它困在
 *        局部层叠上下文，数值再高也按 1000 与根层比较。
 *   这是 v705 修过的「触发按钮浮在面板上」的复发（那次修的是工具弹层），
 *   靠人眼看数字看不出来 ⇒ 用机器钉死。
 *
 * 判据（任一不满足即 FAIL）：
 *   A. 两个新令牌存在且为数字；
 *   B. 全序：页面遮罩 < 触发按钮 < 工具弹层 < 天气 < 外壳 < 列设置遮罩 < 列设置本体
 *      < 确认遮罩 < 确认本体；
 *   C. col-menu.css 的 `.col-set-overlay` / `.col-set-modal` 真的接线到新令牌
 *      （令牌定义对了但没用上 = 没修），且两条规则各命中恰好一次；
 *   D. 三处面板（ColMenuPanel / Forecast 两态）的 `class="col-set-modal"`
 *      都处在 `<Teleport to="body">` 之内；采购页 v1013 已迁共享件，
 *      不得再自带第四份面板（同时断言文件仍在、确实 import 共享件，避免空断言）；
 *   E. 全站排查出的低位弹窗不再写 900/980/990/1000/1001/1125/1130 字面量，
 *      一律用页面模态令牌（字形相同的值也不许再散点硬编码）。
 *
 * 用法：node tests/zorder-colset-above-page-floats.guard.mjs
 * 退出码：0 全 PASS / 1 有 FAIL
 * 自证判别力：HG_SRC_ROOT=<改动前的 src 副本> node ... 必须 FAIL。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = process.env.HG_SRC_ROOT ? path.resolve(process.env.HG_SRC_ROOT) : path.join(ROOT, 'src')
const read = (f) => { const p = path.join(SRC, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '' }

const R = []
const check = (name, ok, extra = '') => {
  R.push({ name, ok })
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' | ' + extra : ''))
}

const vars = read('styles/variables.css')
const css = read('styles/col-menu.css')
const wx = read('components/WeatherWidget.vue')

function token (n) {
  const m = vars.match(new RegExp('^\\s*--' + n + '\\s*:\\s*(\\d+)\\s*;', 'm'))
  return m ? Number(m[1]) : null
}
function ruleBody (text, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = text.match(new RegExp('(?:^|[},])\\s*' + esc + '\\s*\\{([^}]*)\\}', 'm'))
  return m ? m[1] : null
}

const co = token('z-colset-overlay')
const cm = token('z-colset-modal')
const overlay = token('z-page-overlay')
const trigger = token('z-page-trigger')
const pop = token('z-page-pop')
const shell = token('z-shell-pop')
const modalOverlay = token('z-page-modal-overlay')
const modal = token('z-page-modal')
const wxM = wx.match(/\.wx-pop\s*\{[^}]*z-index:\s*(\d+)/)
const wxZ = wxM ? Number(wxM[1]) : null

check('A1 令牌 --z-colset-overlay 存在且为数字', co !== null, String(co))
check('A2 令牌 --z-colset-modal 存在且为数字', cm !== null, String(cm))
check('A3 天气浮层 .wx-pop 档位可读（防护栏空转）', wxZ !== null, String(wxZ))

if ([co, cm, overlay, trigger, pop, shell, modalOverlay, modal, wxZ].some(v => v === null)) {
  console.log('\n⇒ 令牌缺失 = v881 回退的典型形态，先补齐 variables.css。')
  console.log('\n合计：PASS ' + R.filter(x => x.ok).length + ' / FAIL ' + R.filter(x => !x.ok).length)
  process.exit(1)
}

check('B1 遮罩 < 触发按钮（互斥切换仍可点）', overlay < trigger, `${overlay} < ${trigger}`)
check('B2 触发按钮 < 工具弹层（v705 既有约束）', trigger < pop, `${trigger} < ${pop}`)
check('B3 工具弹层 < 天气 < 外壳', pop < wxZ && wxZ < shell, `${pop} < ${wxZ} < ${shell}`)
check('B4 🔴 外壳浮层 < 列设置遮罩（核心：否则按钮/弹层盖住列设置）', shell < co, `${shell} < ${co}`)
check('B5 列设置遮罩 < 列设置本体', co < cm, `${co} < ${cm}`)
check('B6 列设置本体 < 确认遮罩 < 确认本体（确认框仍优先）', cm < modalOverlay && modalOverlay < modal,
  `${cm} < ${modalOverlay} < ${modal}`)

const ovBody = ruleBody(css, '.col-set-overlay')
const mdBody = ruleBody(css, '.col-set-modal')
check('C1 `.col-set-overlay` 规则命中（防护栏空转）', ovBody !== null)
check('C2 `.col-set-modal` 规则命中（防护栏空转）', mdBody !== null)
/* 允许 `var(--x, fallback)` 兜底写法 —— 只认令牌名本身，不要求右括号紧跟。 */
check('C3 遮罩接线 var(--z-colset-overlay)',
  !!ovBody && /z-index\s*:\s*var\(--z-colset-overlay\b/.test(ovBody),
  ovBody ? (ovBody.match(/z-index\s*:[^;]*/) || ['(无 z-index)'])[0].trim() : '规则未找到')
check('C4 模态接线 var(--z-colset-modal)',
  !!mdBody && /z-index\s*:\s*var\(--z-colset-modal\b/.test(mdBody),
  mdBody ? (mdBody.match(/z-index\s*:[^;]*/) || ['(无 z-index)'])[0].trim() : '规则未找到')

const panels = [
  ['components/ColMenuPanel.vue', 1],
  ['pages/Forecast.vue', 2],
  /* v1013：采购页改接共享件，本页不许再留第二份自带面板 */
  ['pages/inventory/InvPurchaseList.vue', 0],
]
const purchase = read('pages/inventory/InvPurchaseList.vue')
check('D0 采购页已迁共享件（文件在且 import ColMenuPanel）',
  !!purchase && /ColMenuPanel\.vue/.test(purchase))
for (const [f, want] of panels) {
  const s = read(f)
  const hits = [...s.matchAll(/class="col-set-modal"/g)].map(m => m.index)
  let ok = hits.length === want
  for (const i of hits) {
    const before = s.slice(0, i)
    const open = before.lastIndexOf('<Teleport to="body">')
    const close = before.lastIndexOf('</Teleport>')
    if (open < 0 || open < close) ok = false
  }
  check(want === 0
    ? `D ${f} 已无自带面板（迁共享件）`
    : `D ${f} 的 ${want} 处面板都在 <Teleport to="body"> 内`,
  ok, `命中 ${hits.length} 处`)
}

const lowFiles = [
  'pages/Rebate.vue', 'pages/Login.vue', 'pages/Settings.vue',
  'components/Shell.vue', 'components/CommandPalette.vue',
]
const lowRe = /z-index:\s*(?:900|980|990|1000|1001|1125|1130)(?!\d)/g
for (const f of lowFiles) {
  const hits = (read(f).match(lowRe) || []).length
  check(`E ${f} 无低位/硬编码模态层级`, hits === 0, `残留 ${hits} 处`)
}

const fail = R.filter(x => !x.ok).length
console.log('\n合计：PASS ' + R.filter(x => x.ok).length + ' / FAIL ' + fail)
process.exit(fail ? 1 : 0)
