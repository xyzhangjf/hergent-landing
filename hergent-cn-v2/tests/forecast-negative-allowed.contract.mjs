/* v1036 契约：**整表报单格支持负数**（用户 2026-12-18 拍板）
 *
 * 用户原话：「把整个表都做成支持负数吧，未来会增加或减少报单对象，列的位置就会有变化，
 * 避免我们需要重新再做一遍」。场景：主管在 Excel 里加一列「调整」填负数（减单），
 * 整表复制粘贴回本期预报页，系统报「不能为负数」存不进去。
 *
 * 病因：后端 v843 起 `normalize_qty(allow_negative=True)` 已支持负差额
 * （落成独立的「主管调整」单据，门店原始报单不动），前端 payload 注释也明写
 * 「允许为负」—— 全链路只有 `cellErrMsg` 第 12928 行这一道格子校验还在拦。
 *
 * 设计要点：用户明确"不靠列位置"（报单对象会增减）⇒ 不放开某一列，
 * 而是**整表所有数量格**统一放行负数；不依赖「调整」这个具体列名。
 *
 * 本契约钉三件事，且每件都要能区分病态与修复：
 *   ① 行为级：抽取 cellErrMsg **真函数体**执行（不是重写近似逻辑），喂负数必须放行；
 *      但整数 / 上限 / 格式三种校验一个不许松（否则负数放行变成"校验全拆"）。
 *   ② 接线级：源码里 n<0→neg 那一行必须消失；整数/上限/格式校验必须还在。
 *   ③ 坏样本自证：把旧写法（含 n<0 拦截）的函数体拿来跑，负数必须被拦，
 *      证明本契约对"病态实现"确实会红（不是只会打印 ✅ 的空护栏）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src/pages/Forecast.vue')
const src = fs.readFileSync(PAGE, 'utf8')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

/* 从源码抽取 cellErrMsg 的真函数体（括号配平），拒绝重写近似逻辑。 */
function extractFn(name) {
  const sig = 'function ' + name + '('
  const start = src.indexOf(sig)
  if (start < 0) throw new Error('找不到函数 ' + name)
  const open = src.indexOf('{', start)
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1) }
  }
  throw new Error('函数 ' + name + ' 括号不闭合')
}

const NUM_RE = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/

function buildCellErrMsg(fnBody, { rows, cols, units, qtyMax = 999999 }) {
  const ctx = {
    cross: { value: { rows, units } },
    visibleCols: { value: cols },
    qtyMax: { value: qtyMax },
    specText: k => k,
    NUM_RE,
    unitCount: () => units.length,
    rowSum: () => 0,
  }
  const keys = Object.keys(ctx)
  return new Function(...keys, fnBody + '\nreturn cellErrMsg')(...keys.map(k => ctx[k]))
}

const cols = [
  { key: 'name', label: '商品名称', edit: 'text' },
  { key: 'sale_price', label: '售价', edit: 'num', num: 'int' },
]
const units = [{ name: '张记乳品' }, { name: '调整' }]
const mkRows = () => [{ name: '测试商品', qtyByUnit: {}, sale_price: 0 }]
const C_CUST0 = cols.length          // 张记乳品
const C_ADJUST = cols.length + 1     // 调整（主管新增的报单对象列）

/* ── ① 行为级：真函数体，负数放行、其他校验不松 ─────────────────── */
console.log('① cellErrMsg() 行为级（抽取真函数体）')
{
  const rows = mkRows()
  const fn = buildCellErrMsg(extractFn('cellErrMsg'), { rows, cols, units })
  rows[0].qtyByUnit['调整'] = -5
  ok(fn(0, C_ADJUST) === '', '🔴 报单格 -5 → 放行（本次修复的核心）')
  rows[0].qtyByUnit['张记乳品'] = -12
  ok(fn(0, C_CUST0) === '', '普通客户格 -12 → 放行（整表，不挑列）')
  rows[0].qtyByUnit['调整'] = -0.5
  ok(fn(0, C_ADJUST) === 'int', '负数小数 -0.5 → 仍报非整数（整数校验没松）')
  rows[0].qtyByUnit['调整'] = 'abc'
  ok(fn(0, C_ADJUST) === 'num', '非数字 abc → 仍报非数字（格式校验没松）')
  rows[0].qtyByUnit['调整'] = 1000000
  ok(fn(0, C_ADJUST) === 'over', '超大 1000000 → 仍报超限（上限校验没松）')
  rows[0].qtyByUnit['调整'] = 8
  ok(fn(0, C_ADJUST) === '', '正数 8 → 正常放行（不误伤）')
  rows[0].sale_price = -3
  ok(fn(0, 1) === '', 'num 主档列 -3 → 放行（"整个表"含主档数字列）')
}

/* ── ② 接线级：源码确实改了，且其他护栏仍在 ─────────────────────── */
console.log('\n② 源码接线：n<0 拦截消失，其余校验仍在')
{
  const body = extractFn('cellErrMsg')
  ok(!/n\s*<\s*0\s*\)\s*return\s+specText\(\s*['"]neg['"]\s*\)/.test(body),
     '🔴 cellErrMsg 里已无 n<0→neg 拦截（病态写法必须被判红）')
  ok(/Number\.isInteger\(n\)/.test(body), '整数校验仍在')
  ok(/n\s*>\s*qtyMax\.value/.test(body), '上限校验仍在')
  ok(/NUM_RE\.test\(s\)/.test(body), '格式校验仍在')
}

/* ── ③ 坏样本自证：旧写法喂负数必须被拦 ─────────────────────────── */
console.log('\n③ 坏样本自证（证明契约有牙）')
{
  const rows = mkRows()
  const oldBody = extractFn('cellErrMsg').replace(
    "  if (!Number.isFinite(n)) return specText('num')",
    "  if (!Number.isFinite(n)) return specText('num')\n  if (n < 0) return specText('neg')"
  )
  ok(oldBody.includes("if (n < 0) return specText('neg')"), '旧写法已成功注入拦截')
  const oldFn = buildCellErrMsg(oldBody, { rows, cols, units })
  rows[0].qtyByUnit['调整'] = -5
  ok(oldFn(0, C_ADJUST) === 'neg', '🔴 旧写法把 -5 拦成 neg（说明契约对病态实现会红）')
  const newFn = buildCellErrMsg(extractFn('cellErrMsg'), { rows, cols, units })
  ok(newFn(0, C_ADJUST) === '', '现写法放行 -5（同一输入，两实现结果不同）')
}

const RESULT = failed === 0 ? '0' : String(failed)
console.log('\nRESULT: FAILED (' + RESULT + ')')
process.exit(failed ? 1 : 0)
