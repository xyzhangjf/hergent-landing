/* v883 护栏：粘性表头 / 冻结列必须是「不透明遮挡面」
 * ---------------------------------------------------------------------------
 * 为什么需要它 —— 用户原话：「最终下单列的数字在向上滚动时错误渲染到表头之上」。
 * 真机取证结论：sticky 表头的 z-index 本来就是对的（elementFromPoint 命中 TH），
 * 错的是 `.calc-th.final{background:var(--p-bg)}` —— 10% 透明度的浅青底挡不住
 * 底下滚过去的数据行。把洋红探针行滚到表头正下方：修复前表头格透出 36 个数据像素，
 * 改成「不透明底 + background-image 浅青叠层」后 0 个。
 *
 * ⇒ 这类缺陷靠「看层级数值」查不出来，必须钉住结构约束：
 *   V1 所有 sticky 遮挡面规则：不得出现半透明 background / 整格 opacity；
 *   V2 自身不写底色的 3 条 sticky 规则：必须有同文件/全局的不透明底来源；
 *   V3 逐条钉住本次修复点 + 层级全序，防止哪次合并被整体回退。
 *
 * 判别力自证：HG_SRC_ROOT=/tmp/v883-old-src（旧值副本）跑出多项 FAIL / exit 1。
 * 绝不能写成「永远绿」的空护栏。
 */
import fs from 'node:fs'
import path from 'node:path'
import { productFiles } from './_product-src.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const read = (rel) => {
  const p = path.join(SRC, rel)
  if (!fs.existsSync(p)) return ''
  return fs.readFileSync(p, 'utf8')
}

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

/** 剥注释 —— 注释里写了大量 `background:var(--p-bg)` 的来龙去脉，扫进去全是假阳性 */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

/** Vue SFC 只取 <style> 段；用 lastIndexOf 防正文注释里出现字面量 `<style>` 切错（历史坑） */
export function cssOf(rel) {
  let s = stripComments(read(rel))
  if (rel.endsWith('.vue')) {
    const i = s.lastIndexOf('<style'), j = s.lastIndexOf('</style>')
    if (i < 0 || j < i) return ''
    s = s.slice(s.indexOf('>', i) + 1, j)
  }
  return s
}

/** 只要真带声明的规则；@media / @supports 外层头跳过 */
export function rules(css) {
  const out = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(css))) {
    const sel = m[1].trim().replace(/\s+/g, ' ')
    if (!sel || sel.startsWith('@')) continue
    out.push({ sel, body: m[2] })
  }
  return out
}

const decl = (body, prop) => {
  const m = body.match(new RegExp('(?:^|;)\\s*' + prop + '\\s*:\\s*([^;]+)', 'm'))
  return m ? m[1].trim() : ''
}
/** background / background-color 两种写法都算「上了底色」 */
const bgValues = (body) => body.split(';').map(x => x.trim())
  .filter(x => /^background(-color)?\s*:/.test(x))
  .map(x => x.replace(/^background(-color)?\s*:\s*/, ''))
const isTranslucent = (v) => /var\(--p-bg\)|var\(--dan-bg\)|rgba\(|transparent/i.test(v)
const isSticky = r => /position\s*:\s*sticky/.test(r.body)
const isOccluder = (sel) => /thead|\bth\b|\btd\b|tfoot|frozen|frz|seq-cell|seq-th|-c-op|total-bar|imp-matrix|\.rb-list/i.test(sel)

const FILES = [
  'pages/Forecast.vue', 'pages/Settings.vue', 'pages/ProductTarget.vue',
  'pages/LossAccounting.vue', 'pages/ProductArchive.vue', 'pages/Rebate.vue',
  'pages/ReportMapping.vue', 'pages/reports/ReportBuilder.vue',
  'components/ImportMapping.vue', 'components/CopilotDrawer.vue',
  'components/forecast/ImportPanel.vue', 'components/forecast/PeriodOps.vue',
  'components/forecast/AllocPanel.vue',
  'pages/inventory/InvPurchaseDetail.vue',
  'pages/inventory/new/PurchaseOrderForm.vue', 'pages/inventory/new/SaleDocForm.vue',
  'pages/inventory/new/PurchaseReturnForm.vue', 'pages/inventory/new/TransferDocForm.vue',
  'styles/psi-list.css', 'styles/col-menu.css', 'styles/variables.css',
  'utils/printable.js'
]
/* v979：商品档案拆出 components/product/*.vue 后，**新的样式文件必须一起纳入扫描** ——
   否则「拆出去的那部分表头/sticky 规则」从今天起不再受本护栏保护（静默失效的典型形态：
   护栏还在跑、覆盖面少了一块，而没人会注意到 FILES 里少了一行）。
   ⇒ 用 productFiles() 动态追加，将来再拆子组件也不用回来改这里。 */
for (const f of productFiles()) {
  if (f.startsWith('components/product/') && !FILES.includes(f)) FILES.push(f)
}

console.log('\n== v883 粘性表头遮挡护栏 ==')
console.log('   SRC = ' + SRC)

// ── V1：任何 sticky 遮挡面都不得自带半透明底 / 整格 opacity ──────────────────
let v1bad = []
for (const f of FILES) {
  for (const r of rules(cssOf(f))) {
    if (!isSticky(r) || !isOccluder(r.sel)) continue
    for (const v of bgValues(r.body)) if (isTranslucent(v)) v1bad.push(`${f} | ${r.sel} | ${v}`)
    const op = decl(r.body, 'opacity')
    if (op && parseFloat(op) < 1) v1bad.push(`${f} | ${r.sel} | opacity:${op}`)
  }
}
ok(v1bad.length === 0, 'V1 · sticky 遮挡面无半透明底 / 无整格 opacity',
   v1bad.length ? `\n     ${v1bad.join('\n     ')}` : '')

// V1b：表头状态色常常**继承** sticky（本规则里没有 position:sticky，V1 抓不到），
// 所以再单独钉一次「选择器明确指向 thead th 的规则不许半透明」。
// ⚠️ 不能放宽到所有含 th 的规则：表体 `.calc.final` 数据格刻意半透明（见 V3-3）。
let v1bBad = []
for (const f of FILES) {
  for (const r of rules(cssOf(f))) {
    if (!/thead\s+th|thead th\./.test(r.sel)) continue
    for (const v of bgValues(r.body)) if (isTranslucent(v)) v1bBad.push(`${f} | ${r.sel} | ${v}`)
    const op = decl(r.body, 'opacity')
    if (op && parseFloat(op) < 1) v1bBad.push(`${f} | ${r.sel} | opacity:${op}`)
  }
}
ok(v1bBad.length === 0, 'V1b · 表头（含继承 sticky 的状态规则）无半透明底 / 无 opacity',
   v1bBad.length ? `\n     ${v1bBad.join('\n     ')}` : '')

// ── V2：自身不写底色的 3 条 sticky 规则，必须能找到不透明底来源 ──────────────
const forecastCss = cssOf('pages/Forecast.vue')
const psiCss = cssOf('styles/psi-list.css')
const globalCss = cssOf('styles/variables.css')
const hasRule = (css, selNeedle, bgNeedle) => rules(css).some(r =>
  r.sel.includes(selNeedle) && bgValues(r.body).some(v => !isTranslucent(v) && v.includes(bgNeedle)))

ok(hasRule(forecastCss, '.cross-tbl thead th', 'var(--bg3)'),
   'V2a · Forecast `thead th{z-index:7}` 的不透明底由基础规则提供（--bg3）')
ok(hasRule(psiCss, '.psi-tbl tbody td.psi-frz', 'var(--bg)') &&
   hasRule(psiCss, '.psi-tbl thead th', 'var(--bg2)') &&
   hasRule(psiCss, '.psi-tbl tfoot td', 'var(--bg2)'),
   'V2b · .psi-frz 表体/表头/表尾三段各有不透明底')
ok(hasRule(globalCss, '.card', 'var(--bg)'),
   'V2c · ReportBuilder 粘性侧栏 .rb-list 借 .card 拿到不透明底')

// ── V3：逐条钉住修复点（被回退即 FAIL） ────────────────────────────────────
const find = (css, needle) => rules(css).filter(r => r.sel.includes(needle))
const bodyHas = (r, ...needles) => r && needles.every(n => r.body.includes(n))
const OPAQUE_TINT = ['background:var(--bg3)', 'background-image:linear-gradient(var(--p-bg),var(--p-bg))']

const editFinal = find(forecastCss, '.calc-th.final').find(r => !r.sel.includes('.th-sub'))
ok(bodyHas(editFinal, ...OPAQUE_TINT),
   'V3-1 · 改单态「最终下单」表头 = 不透明底 + 浅青叠层')

const viewFinal = find(forecastCss, 'thead th.calc.final')
ok(viewFinal.length === 1 && bodyHas(viewFinal[0], ...OPAQUE_TINT),
   'V3-2 · 查看态「最终下单」表头带 thead 前缀（压得住 :deep(.calc.final)）且不透明')

const bodyFinal = find(forecastCss, '.calc.final').filter(r => !r.sel.includes('thead') && !r.sel.includes('col-total'))
ok(bodyFinal.some(r => r.body.includes('background:var(--p-bg)')),
   'V3-3 · 表体 .calc.final 数据格仍半透明（要透出 v738 行斑马纹，不能被误改）')

const selCol = find(forecastCss, 'th.sel-col').find(r => !r.sel.includes('td'))
ok(bodyHas(selCol, ...OPAQUE_TINT), 'V3-4 · 列选中表头不透明（浅青走叠层）')

const dragSrc = find(forecastCss, '.is-drag-src')[0]
ok(dragSrc && !decl(dragSrc.body, 'opacity') && bodyHas(dragSrc, ...OPAQUE_TINT),
   'V3-5 · 拖拽源表头去掉整格 opacity，改不透明底 + 浅青叠层')

/* v939 起整行选中（row-sel 拖行号 / pick-sel 勾选）的叠层由 10% --p-bg 提到 --row-selected
   （勾几行后肉眼分不清哪些真被勾上）；这里跟着换期望，V3-6/7 两种**格子**选中仍用 --p-bg。 */
for (const [needle, label, tint] of [
  ['td.cell-active', 'V3-6 · 当前格', 'var(--p-bg)'],
  ['td.selected', 'V3-7 · 选中格', 'var(--p-bg)'],
  ['row-sel > td', 'V3-8 · 整行选中', 'var(--row-selected)']
]) {
  const r = find(forecastCss, needle)[0]
  const expect = `background-image:linear-gradient(${tint},${tint})`
  ok(r && r.body.includes(expect) && !/background\s*:\s*var\(--p-bg\)/.test(r.body),
     label + ' 选中态走 background-image（不洗掉冻结列的不透明底）')
}

/* v942 推广清单 A：psi 勾选色由 10% --p-bg 换成与预报点格子同档的实色 --row-selected。
   叠层读 `var(--row-bg,var(--row-selected))`，与 tr.psi-on 下发的 --row-bg 同源；
   仍保留 background-color 长手 —— --row-selected 虽是实色，但写成 gradient 叠层可确保
   将来 token 调整成半透明时冻结格也不会透出身后内容（v883 老坑）。判据跟着钉新值，不放宽。 */
const PSI_ON_TINT = 'var(--row-bg,var(--row-selected))'
const psiOn = find(psiCss, 'tr.psi-on td.psi-frz')[0]
const psiOnFlat = psiOn ? psiOn.body.replace(/\s+/g, '') : ''
ok(psiOn && /background-color\s*:\s*var\(--bg\)/.test(psiOn.body) &&
   psiOnFlat.includes(`background-image:linear-gradient(${PSI_ON_TINT},${PSI_ON_TINT})`) &&
   !/background\s*:\s*var\(--p-bg\)/.test(psiOn.body),
   'V3-9 · psi 勾选行冻结格用 background-color 长手（保留不透明底）+ 叠层读 --row-selected')

for (const [needle, label] of [
  ['.psi-tbl thead th', 'V3-10 · psi 表头'],
  ['.table-wrap.freeze-list > table > thead th', 'V3-11 · freeze-list 表头']
]) {
  const r = find(psiCss, needle).find(x => isSticky(x))
  ok(r && bgValues(r.body).some(v => v.includes('var(--bg2)')) && decl(r.body, 'z-index').trim() === '8',
     label + ' 自带不透明底 + z-index:8')
}

const settingsCss = cssOf('pages/Settings.vue')
const zOf = (css, needle, requireSticky = true) => {
  // 默认必须挑 sticky 那条：`.cmp-table th,.cmp-table td{padding…}` 也会命中裸字符串。
  // 左上角交叉格只覆盖 z-index（sticky 继承自 `.cmp-table th`），故传 false。
  const r = requireSticky ? find(css, needle).find(x => isSticky(x)) : find(css, needle)[0]
  return r ? parseInt(decl(r.body, 'z-index'), 10) : NaN
}
ok(zOf(settingsCss, '.cmp-table th') === 3 &&
   zOf(settingsCss, '.cmp-table .cmp-first') === 2 &&
   zOf(settingsCss, '.cmp-table thead .cmp-first', false) === 4,
   'V3-12 · Settings 权限对比表层级全序 表头3 > 表体冻结列2，角部4 最高')

for (const [rel, needle, label] of [
  ['pages/Settings.vue', '.plog-table th', 'V3-13 · 操作日志表头自带不透明底'],
  ['components/ImportMapping.vue', '.im-tbl th', 'V3-14 · 导入映射表头自带不透明底'],
  ['components/CopilotDrawer.vue', '.md :deep(th)', 'V3-15 · 副驾 Markdown 表头自带不透明底'],
  ['components/forecast/ImportPanel.vue', '.imp-matrix thead th', 'V3-16 · 导入预览表头显式 z-index'],
  ['pages/Forecast.vue', '.imp-matrix thead th', 'V3-17 · 预报内导入预览表头同步 z-index']
]) {
  const r = find(cssOf(rel), needle).find(x => isSticky(x))
  ok(r && bgValues(r.body).some(v => !isTranslucent(v)) && decl(r.body, 'z-index').trim() !== '',
     label)
}

console.log(`\n  ${failed === 0 ? '✅ 全部通过' : '❌ 失败 ' + failed + ' 项'}\n`)
process.exit(failed ? 1 : 0)
