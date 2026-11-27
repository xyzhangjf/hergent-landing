/* v906 护栏：「单价(进价/箱)」的手工录入价必须扁平，且焦点指示不许丢
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-15）：「按同一套改法」—— 承接 v905 表头胶囊那套（常态扁平、交互态才显形）。
 *
 * 病根是 v592 那条 `.cell-input.cell-price.manual-price{box-shadow:inset 0 0 0 1px var(--p);
 *   background:var(--p-bg);font-weight:600}`：104×18 的格子逐行画一个主色框 + 淡底。
 *   实测（`.workbuddy/tools/v906-manual-price-probe.mjs`，期次 11-12 报单）：
 *     · 本列**自动价是灰字占位**（`pricePh` 把生效价挂 placeholder，含"沿用上一期"），
 *       手工录入才是实色值 ⇒ 来源本来就能自证（灰字 500 vs 实色 600），框+底是同一件事说三遍；
 *     · 框与网格线成"框里套框"，和 v905 表头胶囊是同一个毛病。
 *
 * 🔴 同时必须守住的反向风险：单价格是全表**唯一不参与 `td.selected`** 的录入格
 *   （ForecastRow 里 price 的 td 没有 @mousedown）⇒ 一旦只删内描边、不补 `:focus`，
 *   点进去会完全没有"正在编辑这一格"的指示。所以这里一端盯"别再有底/框"，一端盯"焦点得有"。
 *
 * 判别力自证：`HG_SRC_ROOT=<v905 旧源码副本>` 必 FAIL（旧版是主色淡底 + 1px 内描边、无 :focus）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const R = path.join(SRC, 'components/forecast/ForecastRow.vue')
for (const f of [F, R]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const row = strip(fs.readFileSync(R, 'utf8'))

let failed = 0
const ok = (cond, label) => {
  if (cond) console.log('  ✅ ' + label)
  else { console.log('  ❌ ' + label); failed++ }
}
const slice = (text, startRe, endRe) => {
  const i = text.search(startRe)
  if (i < 0) return ''
  const rest = text.slice(i)
  const j = endRe ? rest.search(endRe) : -1
  return j > 0 ? rest.slice(0, j) : rest
}

console.log('v906 · 手工单价 = 扁平（照 v905 表头那套），焦点不许丢')

/* 手工价规则体（去掉注释后只剩声明） */
const manRule = slice(src, /\.cell-input\.cell-price\.manual-price\)\{/, /\}/)
ok(!!manRule, 'P1 手工价规则存在')
ok(manRule && !/box-shadow/.test(manRule),
  'P2 🔴 手工价不许再有 1px 内描边（v592 的 `inset 0 0 0 1px var(--p)` 就是用户说的"框"，回归即红）')
ok(manRule && !/background/.test(manRule),
  'P3 🔴 手工价不许再有主色淡底（与网格线叠成"框里套框"；来源靠灰字占位已能自证）')
ok(manRule && /font-weight:\s*600/.test(manRule),
  'P4 600 字重必须留 —— 去掉框之后它是"我填的"唯一剩下的静态标记')
ok(manRule && !/color:\s*var\(--p\)/.test(manRule),
  'P5 不许改用"主色字"当标记（列里已有灰色占位 + 主色选中描边，再加一种主色数字反而抢通道）')

/* 焦点态：单价格不参与 td.selected，必须自带 */
ok(/\.cross-tbl :deep\(\.cell-input\.cell-price:focus\)\{[^}]*box-shadow:inset 0 0 0 1px var\(--p\)/.test(src),
  'P6 🔴 单价格聚焦要有 1px 主色内描边（price 的 td 没有 @mousedown ⇒ 不参与 td.selected，没这条就没有焦点指示）')
ok(/\.cross-tbl :deep\(\.cell-input\.cell-price:focus\)\{[^}]*background:var\(--bg\)/.test(src),
  'P7 聚焦时底色回到实底（--bg），否则焦点只在深色行上看不清')

/* 判据仍在：手工价 = 本期手工录入（casePrice > 0），不是"有价就算" */
ok(/class="cell-input cell-price"[^>]*\{ 'manual-price': Number\(row\.casePrice\) > 0 \}/.test(row.replace(/\s+/g, ' ')),
  'P8 manual-price 判据仍是 `casePrice > 0`（沿用上一期/档案价都只进灰字占位，不算手工价）')

/* 别处不许再给 .manual-price 挂底/框（防止第二个入口偷偷加回来） */
const otherFiles = []
const walk = d => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(vue|css|scss)$/.test(e.name)) otherFiles.push(p)
  }
}
walk(SRC)
const dirty = otherFiles.filter(p => {
  const t = strip(fs.readFileSync(p, 'utf8'))
  return /manual-price[^,{]*\{[^}]*(box-shadow|background)/.test(t)
})
ok(dirty.length === 0, 'P9 全仓只有 Forecast.vue 一处定义 manual-price，且不许别处再挂底/框'
  + (dirty.length ? ' → ' + dirty.map(p => path.relative(SRC, p)).join(', ') : ''))

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 9 项通过')
process.exit(failed ? 1 : 0)
