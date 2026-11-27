/* v905 护栏：编辑态表头「客户名列」必须与数据填报格**同一模式**（扁平 / 无胶囊）
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-15）：「网格在编辑态的时候报单人被一层胶囊包裹着，请分析这层胶囊是否必要，
 *   能否改成跟网格里数据填报输入框一样的模式」。
 *
 * 病根是 v592 那条 `:deep(.cross-tbl thead .cell-input){…border:1px solid var(--bd);
 *   border-radius:var(--radius-sm);background:var(--bg)}`。v592 的理由是「表头底色就是 --bg3，
 *   若做成无框，用户看不出这列名字能改」—— 但实测代价不划算
 *   （`.workbuddy/tools/v905-head-pill-probe.mjs`）：76×18 的格子上套 8px 圆角 = 一颗药丸，
 *   20 个客户列并排就是一排"表单输入框"，与下方网格线打架；更糟的是**不透明白底把
 *   `th.cur-col-hd` 的当前列浅青叠层整个盖住**，编辑态点进某列时表头毫无指示。
 *
 * ⇒ 常态扁平，可修改性改走交互态（hover 浅底 / focus 主色内描边），且文字色必须 inherit
 *   （否则 `th.cur-col-hd` 的 --p-ink 透不到 input 上，当前列只剩一层被盖住的底色）。
 *
 * 判别力自证：`HG_SRC_ROOT=<v904 旧源码副本>` 必 FAIL（旧版 border:1px + radius + 白底）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const H = path.join(SRC, 'components/forecast/ForecastHeadCell.vue')
for (const f of [F, H]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const head = strip(fs.readFileSync(H, 'utf8'))

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}
const slice = (text, startRe, endRe) => {
  const i = text.search(startRe)
  if (i < 0) return ''
  const rest = text.slice(i)
  const j = endRe ? rest.search(endRe) : -1
  return j > 0 ? rest.slice(0, j) : rest
}

console.log('v905 · 编辑态表头客户名 = 扁平（与数据格同一模式）')

/* 表头客户名的**常态**规则体 */
const baseRule = slice(src, /:deep\(\.cross-tbl thead \.cell-input\)\{/, /\}/)
ok(!!baseRule, 'H1 表头客户名的常态规则存在')
/* ⚠️ 判据必须是「显式归零」而不是「不出现 border 字样」：扁平档写的是 `border:0;border-radius:0`，
   用 `!/border/` 会把正确的写法判死（v905 首版就踩了，H2 假红）。 */
ok(baseRule && /border:\s*0/.test(baseRule) && /border-radius:\s*0/.test(baseRule) &&
   !/border:\s*[1-9]/.test(baseRule) && !/border-radius:\s*[1-9]/.test(baseRule),
  'H2 🔴 描边与圆角必须显式归零（76×18 的格子套 8px 圆角就是那颗"胶囊"，任何非零值即回归）')
ok(baseRule && !/background:\s*var\(--bg\)\s*(;|\})/.test(baseRule) && /background:\s*transparent/.test(baseRule),
  'H3 🔴 常态底色必须透明（不透明白底会盖住 th.cur-col-hd 当前列的浅青叠层 ⇒ 编辑态无"当前列"指示）')
ok(baseRule && /color:\s*inherit/.test(baseRule),
  'H4 文字色 inherit（否则 th.cur-col-hd 的 --p-ink 透不进来，当前列只剩被盖住的底色）')

/* 交互态：可修改性的替代通道，不许一并丢掉 */
ok(/:deep\(\.cross-tbl thead \.cell-input:hover\)\{background:color-mix\(in srgb,var\(--t1\) 6%,transparent\)\}/.test(src),
  'H5 悬停有浅底（半透明叠色，不用不透明底色 —— 否则会盖掉"选中整列"的青底）')
ok(/:deep\(\.cross-tbl thead \.cell-input:focus\)\{[^}]*box-shadow:inset 0 0 0 1px var\(--p\)/.test(src),
  'H6 聚焦有一圈 1px 主色内描边（box-shadow 不占布局；v906 起单价格 .cell-price:focus 同款）')

/* 客户列表头本身 */
ok(/class="cell-input cell-cust"/.test(head),
  'H7 表头客户名仍走 .cell-input 基类（与数据格同一套盒模型，别再自造一套）')
ok(!/\.cell-cust\{\s*\}/.test(src) && !/\.cell-cust\{\s*\}/.test(head),
  'H8 `.cell-cust{}` 空规则已删（留着会让人以为"这里还有一档样式没写完"）')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 8 项通过')
process.exit(failed ? 1 : 0)
