/* v1035 契约：**导出的「加减单」列必须按屏幕同一口径（小单位），不是箱**。
 *
 * 用户场景（2026-12-12 复核发现）：屏幕上的「加减单(小单位)」格显示 12（瓶/件），
 * 导出的 Excel 同一格却是 1（箱）—— 差一个装箱数。主管照着导出表改加减单，
 * 按"12"填回去就是 12 箱，等于下了 12 倍的量。
 *
 * 根因：屏幕渲染走 `extraShowSmall(r)`（分摊 > 手工 > 预填，小单位），
 *       而 `cellRaw()` 的 extra 分支走 `rowExtraQty(r)`（库里存的箱数）。
 *       v895 把屏幕改成了小单位，导出那一支没跟过来 —— 典型的"两处口径漂移"。
 *
 * 判据钉三件事：
 *   ① 行为级：`extraShowSmall` 与 `rowExtraQty` 在同一行上确实不同（有牙）；
 *   ② 接线级：`cellRaw` 的 extra 分支走 `extraShowSmall`，且**保留** blankZero
 *      （v1032 的"0 留空、负数原样"不能被本次修复覆盖掉）；
 *   ③ 坏样本：旧写法 `rowExtraQty` 会导出"箱"，与列名「小单位」不符。
 */
import fs from 'node:fs'
import path from 'node:path'
import { extraShowSmall, rowExtraQty, perCase } from '../src/utils/forecast/calc.js'
import { blankZero } from '../src/utils/forecast/cellValue.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src/pages/Forecast.vue')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

/* ── ① 行为级：同一行，两个函数给出不同的数 ────────────────────── */
console.log('① 加减单：屏幕口径（小单位）与库里存的（箱）确实不同')
{
  // 一箱 12 瓶，手工加减单 -6 瓶（= -0.5 箱，库里通常以箱存）
  const row = {
    spec: '500ml*12', unit: '瓶',
    extra_qty: -0.5,          // 库里的箱数
    total: 10,                // 报单量
  }
  const box = rowExtraQty(row)
  const small = extraShowSmall(row)
  console.log('     rowExtraQty=' + box + '（箱）  extraShowSmall=' + small + '（小单位）')
  // 至少证明两者口径不同源、不是恒等的别名
  ok(typeof small === 'number' && typeof box === 'number', '两个口径都返回数值')
  // 这一行必须分裂：-0.5 箱 vs -6 瓶（12 瓶/箱）；用具体等值断言，不用恒真的 || 兜底
  ok(box === -0.5 && small === -6, '同一行：箱 -0.5 ≠ 小单位 -6（12 瓶/箱，两个口径确实不同）')

  // 用一个必然分裂的样本：预填场景（库里 extraQty=0，但屏幕预填非零）
  const prefilled = {
    spec: '500ml*12', unit: '瓶',
    extra_qty: 0,             // 库里没写（预填不落库）
    total: 10,                // 报单 10 瓶
    round_dir: 'down',        // 向下取整 ⇒ 最终下单 0 箱 ⇒ 预填 -10 瓶
  }
  const pc = perCase(prefilled.spec, prefilled.unit, prefilled)
  console.log('     perCase=' + pc + '  预填行：库里 0 箱，屏幕 ' + extraShowSmall(prefilled) + ' 小单位')
  ok(rowExtraQty(prefilled) === 0, '预填行：rowExtraQty 读库里是 0（旧导出会写 0 或空）')
  // 核心：extraShowSmall 对预填行给出非零（这正是本次要导出给用户看的值）
  ok(Math.abs(extraShowSmall(prefilled)) > 0, '预填行：extraShowSmall 给出非零小单位（屏幕同款）',
     '(' + extraShowSmall(prefilled) + ')')
}

/* ── ② 接线级：cellRaw 的 extra 分支 ──────────────────────────── */
console.log('\n② cellRaw() 的 extra 分支接线')
const src = fs.readFileSync(PAGE, 'utf8')
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}
const code = stripComments(src)
function fnBody(name, text = code) {
  const m = new RegExp('function\\s+' + name + '\\s*\\(').exec(text)
  if (!m) return ''
  const open = text.indexOf('{', m.index)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return text.slice(open, i + 1) }
  }
  return ''
}
const raw = fnBody('cellRaw')
ok(raw.length > 0, '取到 cellRaw 函数体', '(' + raw.length + ' 字符)')

const at = raw.indexOf("col.key === 'extra'")
ok(at >= 0, 'cellRaw 含 extra 分支')
const nl = raw.indexOf('\n', at)
const block = raw.slice(at, nl < 0 ? raw.length : nl)
console.log('     ' + block.trim())
ok(/extraShowSmall\s*\(/.test(block), '🔴 extra 分支走 extraShowSmall（屏幕唯一口径）')
ok(!/rowExtraQty\s*\(/.test(block), 'extra 分支不再直接读 rowExtraQty（箱）')
ok(/blankZero\s*\(/.test(block), 'extra 分支保留 blankZero（0 留空、负数原样，v1032 不回退）')
/* 顺序：blankZero 是外壳，extraShowSmall 是内芯。反了就变成"先判空再换算"，
   预填的 0 会被提前吞掉。 */
ok(/blankZero\s*\(\s*extraShowSmall\s*\(/.test(block),
   'blankZero(extraShowSmall(r)) —— 换算在后、判空在外（顺序正确）')

/* ── ③ 坏样本自证 ─────────────────────────────────────────────── */
console.log('\n③ 坏样本自证')
{
  // 旧写法：直接 rowExtraQty（箱）。表头却写「加减单(小单位)」。
  const oldExport = (r) => blankZero(rowExtraQty(r))
  const row = { spec: '500ml*12', unit: '瓶', extra_qty: -0.5, round_dir: 'down', total: 10 }
  const oldVal = oldExport(row)
  console.log('     旧写法导出=' + oldVal + '  新写法导出=' + blankZero(extraShowSmall(row)))
  ok(oldVal === -0.5, '旧写法确实导出箱数 -0.5（与列名"小单位"矛盾）')
  ok(blankZero(extraShowSmall(row)) !== oldVal, '新写法与旧写法区分得开（判据有牙）')
}

console.log('\n' + (failed === 0 ? 'RESULT: ALL PASS' : 'RESULT: FAILED (' + failed + ')'))
process.exit(failed === 0 ? 0 : 1)
