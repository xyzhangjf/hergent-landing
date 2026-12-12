/* v1032 契约：**导出的表格文件里，报单数值 0 必须是空格（空串），不许写 0**。
 *
 * 用户原话：「主管在导出预报订单进行修改时，报单数据是 0 的请把它做成是空，不要显示 0。」
 *
 * 病因（不是"某处写错"，是**判据只覆盖了一半来源**）：
 *   v703 起「复制 / 导出 Excel / 打印」共用 `cellRaw()` 这一个取数口径，注释里写明
 *   「无报单 = 空串，不是 0」。但实现只写了 `v == null ? '' : v` —— 挡住的是
 *   **缺这个键**，挡不住**值本身就是 0**。而真实数据里大量是显式 0：
 *     · `addUnit()` 新增客户列时 `cross.rows.forEach(r => { r.qtyByUnit[v] = 0 })`；
 *     · 草稿恢复 / 复制行也显式写 `: 0`。
 *   ⇒ 屏幕上是空白（未报单不建键），导出文件里满屏 0。用户看到的正是这个。
 *
 * 本契约钉三件事，每件都要能**区分病态与修复**（只打印 ✅ 的护栏等于没有护栏）：
 *   ① 判据本身的行为（直接 import 真模块喂值）；
 *   ② 判据被**接到**了哪些分支（8 个数值分支一个不许漏），以及**没**接到哪些（主档/序号）；
 *   ③ 三种坏写法确实会产出与用户投诉一致的结果（负样本自证有牙）。
 *
 * 🔴 最容易写错的一处：负数。减单会让 `rowFinalQty` 变成负值，用 `if (!v) return ''`
 *   或 `v || ''` 会把负数一起吞掉 —— 主管看到的负数行凭空变空，比 0 更难发现。
 */
import fs from 'node:fs'
import path from 'node:path'
import { blankZero } from '../src/utils/forecast/cellValue.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src/pages/Forecast.vue')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

/* ── ① 判据本身的行为 ───────────────────────────────────────────── */
console.log('① blankZero(): 0 留空，负数原样')
ok(blankZero(0) === '', '数值 0 → 空串（本次要消灭的）')
ok(blankZero('0') === '', '字符串 "0" → 空串（粘贴进来的 0 也是 0）')
ok(blankZero(0.0) === '', '0.0 → 空串（浮点 0 同形）')
ok(blankZero(-0) === '' || Object.is(blankZero(-0), -0), '-0 → 空串（与 0 同值，-0 保留符号也不算错）')
ok(blankZero(-5) === -5, '🔴 负数 -5 → 原样 -5（减单/退单不能被吞）')
ok(blankZero(-0.5) === -0.5, '负数小数 -0.5 → 原样 -0.5')
ok(blankZero(3) === 3, '正数 3 → 原样 3')
ok(blankZero('12') === '12', '数字字符串 "12" → 原样 "12"')
ok(blankZero(null) === '', 'null → 空串（与 v703 既有口径一致）')
ok(blankZero(undefined) === '', 'undefined → 空串（缺键的情形）')
ok(blankZero('abc') === 'abc', '非数字文本原样返回（不做猜测性清洗）')
ok(blankZero('') === '', "空串 → 空串（Number('') 是 0，无害且本就该空）")

/* ── ② 接线：判据是否真的接到了 8 个数值分支 ────────────────────── */
console.log('\n② cellRaw() / copyReportMatrix() 的接线')

const src = fs.readFileSync(PAGE, 'utf8')

/** 剥注释：本文件的注释里就写着 `blankZero()` 与旧写法 `v == null ? '' : v`，
 *  不剥就是假阳性（"改了"和"注释里提到改过"分不开）。 */
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}
const code = stripComments(src)

/** 取函数体：从 `function name(` 的第一个 `{` 起，**按花括号配平**截到对应 `}`。
 *  🔴 不能用 `[\s\S]*?\n\}` 或贪婪匹配：`Forecast.vue` 函数里有嵌套块与箭头函数，
 *     贪婪会把后面的函数整段吃进来（那样"某分支没有 blankZero"的判据就恒假通过）。 */
function fnBody(name, text = code) {
  const m = new RegExp('function\\s+' + name + '\\s*\\(').exec(text)
  if (!m) return ''
  const open = text.indexOf('{', m.index)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return text.slice(open, i + 1)
    }
  }
  return ''
}

const raw = fnBody('cellRaw')
ok(raw.length > 0, '取到 cellRaw 函数体（花括号配平）', '(' + raw.length + ' 字符)')

const nQty = (raw.match(/blankZero\s*\(/g) || []).length
ok(nQty >= 8, 'cellRaw 里 blankZero( 出现 ≥ 8 次（8 个数值分支）', '实测 ' + nQty + ' 次')

/* 逐分支点名：光看总数会被"9 次全堆在一处"骗过去。 */
const BRANCHES = [
  ["col.type === 'qty'", '各客户单位列'],
  ["col.key === 'qty'", '合计·小单位'],
  ["col.key === 'boxes'", '合计·箱'],
  ["col.key === 'ai'", '建议'],
  ["col.key === 'extra'", '加单·箱'],
  ["col.key === 'final'", '最终下单·箱'],
  ["col.key === 'price'", '单价·进价/箱'],
  ["col.key === 'amount'", '下单金额·进价'],
]
for (const [needle, label] of BRANCHES) {
  const at = raw.indexOf(needle)
  ok(at >= 0, 'cellRaw 含分支 ' + needle, label)
  // 该分支到下一个分支起点（或行尾）之间必须有 blankZero —— 防止"总数够但某一支漏了"
  const rest = raw.slice(at)
  const nexts = BRANCHES.map(([n]) => rest.indexOf(n, 1)).filter(i => i > 0)
  const seg = rest.slice(0, nexts.length ? Math.min(...nexts) : rest.length)
  ok(/blankZero\s*\(/.test(seg), '  └ 该分支走 blankZero', label)
}

/* 主档 / 序号：**故意不接**。主档的 0 是真实档案值（档案售价就是 0 元），
   留空会被读成"没录"；序号不是报单数据。这两条断言证明没被误伤。 */
function branchBlock(needle) {
  const at = raw.indexOf(needle)
  if (at < 0) return ''
  const eol = raw.indexOf('\n', at)
  const open = raw.indexOf('{', at)
  /* 单行分支（如 `if (col.type === 'seq') return ...`）在这一行里没有 `{`，
     必须退化成"取到行尾"；否则会一路找到下下个块的 `{`，把 qty 分支也算进来
     （本契约第一版就踩了这个坑，seq 判据假红）。 */
  if (open < 0 || (eol >= 0 && open > eol)) return raw.slice(at, eol < 0 ? raw.length : eol)
  let depth = 0
  for (let i = open; i < raw.length; i++) {
    if (raw[i] === '{') depth++
    else if (raw[i] === '}') { depth--; if (depth === 0) return raw.slice(at, i + 1) }
  }
  return ''
}
const masterBlk = branchBlock("col.type === 'master'")
ok(masterBlk.length > 0, "取到 col.type === 'master' 分支块", '(' + masterBlk.length + ' 字符)')
ok(!/blankZero/.test(masterBlk), '🔴 master 分支里不许出现 blankZero（真实档案值的 0 不许被留空）')

const seqBlk = branchBlock("col.type === 'seq'")
ok(seqBlk.length > 0, "取到 col.type === 'seq' 分支块")
ok(!/blankZero/.test(seqBlk), 'seq 分支里不许出现 blankZero（序号不是报单数据）')

/* 「一键复制整张报单数据」粘进 Excel 是同一个意图、同一批数据 —— 只改导出的话，
   主管换个按钮又是满屏 0。 */
const copyBody = fnBody('copyReportMatrix')
ok(copyBody.length > 0, '取到 copyReportMatrix 函数体')
ok(/blankZero\s*\(/.test(copyBody), 'copyReportMatrix 走 blankZero（粘贴到 Excel 也不许出现 0）')
/* 顺序：先判空、非空再过 clean。反了的话 clean 会把 0 当正常值带过去。 */
ok(/blankZero\s*\(\s*q\s*\)[\s\S]{0,80}clean\s*\(/.test(copyBody)
  || /const\s+b\s*=\s*blankZero\([\s\S]{0,80}clean\s*\(\s*b\s*\)/.test(copyBody),
  'blankZero 在 clean 之前（先判空再清洗）')

/* 屏幕渲染必须**没**被改：本次只动导出/复制。`cellText` 是给人读的屏幕文案。 */
const cellTextBody = fnBody('cellText')
ok(cellTextBody.length > 0, '取到 cellText 函数体')
ok(!/blankZero/.test(cellTextBody), '🔴 cellText（屏幕口径）不许出现 blankZero —— 屏幕上的 0 仍是 0')

/* ── ③ 坏样本自证：错写法必须会产出用户投诉的那个结果 ───────────── */
console.log('\n③ 坏样本自证')
{
  // 坏 A：本次之前的实现 —— 只挡缺键，挡不住显式 0
  const badA = v => (v == null ? '' : v)
  ok(badA(0) === 0, '坏样本 A（v == null ? \'\' : v）在 0 上产出 0 —— 这就是用户看到的现象')
  ok(blankZero(0) !== badA(0), '✅ 坏样本 A 已被判据区分（0 ≠ \'\'）')
}
{
  /* 坏 B：把「0 留空」顺手写成「非正数留空」。
     ⚠️ 注意 `v || ''` **不会**吞负数（-5 是真值），所以拿它当负样本是假的、
        判据根本区分不出来。真实会吞负数的错写法是 `Number(v) > 0 ? v : ''`
        —— 它把 0 处置对了，却在减单/退单把最终下单减成负数时凭空清空，
        主管看到的负数行消失比看到 0 更难发现。 */
  const badB = v => (Number(v) > 0 ? v : '')
  ok(badB(0) === '', '坏样本 B 在 0 上是对的（正是它容易骗过评审的原因）')
  ok(badB(-5) === '', '坏样本 B（Number(v) > 0 ? v : \'\'）把负数 -5 吞成空串')
  ok(blankZero(-5) !== badB(-5), '✅ 坏样本 B 已被判据区分（-5 ≠ \'\'）')
}
{
  // 坏 C：只判数值 0，漏了字符串 '0'（粘贴/草稿恢复里大量存在）
  const badC = v => (v === 0 ? '' : v)
  ok(badC('0') === '0', '坏样本 C（v === 0 ? \'\' : v）漏掉字符串 "0"')
  ok(blankZero('0') !== badC('0'), '✅ 坏样本 C 已被判据区分（\'\' ≠ \'0\'）')
}

/* ── 汇总 ──────────────────────────────────────────────────────── */
console.log('\n' + (failed === 0 ? 'RESULT: ALL PASS' : 'RESULT: FAILED (' + failed + ')'))
process.exit(failed === 0 ? 0 : 1)
