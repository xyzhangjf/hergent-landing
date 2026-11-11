/* v810 契约：**客户列（报单人）顺序必须在「查看态」与「改单态」完全一致**。
 *
 * 用户报障（2026-11-08）：「11月8日期次，报单人在本期预报里的顺序，
 *   点『改单』前后不一致」。
 *
 * 根因（生产数据实证）：
 *   · 查看态 `loadCross()` 对 units 调 `orderedUnits()` —— 按客户列拖拽偏好
 *     `custOrder`（存在列配置 `cfg.cust`）排序；
 *   · 改单态 `loadEditGrid()` 从未调用它 —— 直接用服务端 `all_units` 的
 *     `ORDER BY MIN(s.id)`（＝首次报单先后）。
 *   ⇒ 两态各用一个源，列序必然跳。
 *   tenant_1 实况：cust = 唐成…美联保康 + 成丽/备货/易胜玲（23 列），
 *   all_units 尾部三人的相对次序与 cust 不同 ⇒ 进改单就看见列跑了。
 *
 * 本契约挡的回归：任何一条加载路径**只排序一半**。
 *   ① `orderedUnits` 必须仍是「稳定排序 + 未列入者排末尾」（丢一个新客户列比顺序丑严重）
 *   ② 查看态 / 改单态的函数体里都必须出现 `orderedUnits(`
 *   ③ 每一处 `colTotals` 计算之前必须已经排过序（colTotals 与 units 同下标）
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src', 'pages', 'Forecast.vue')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

const raw = fs.readFileSync(PAGE, 'utf8')
/* 注释里大量出现 `orderedUnits()` / `colTotals`（本页注释极密），
   不剥掉会把"只写在注释里"误判成"已实现"。 */
const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** 从 `function name(` / `async function name(` 起，按花括号配平取出函数体 */
function bodyOf (name) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{')
  const m = re.exec(src)
  if (!m) return null
  let i = src.indexOf('{', m.index + m[0].length - 1)
  let depth = 0
  for (let j = i; j < src.length; j++) {
    const c = src[j]
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return src.slice(i, j + 1) }
  }
  return null
}

const sortFn = bodyOf('orderedUnits')
const crossFn = bodyOf('loadCross')
const editFn = bodyOf('loadEditGrid')

console.log('── A. 排序函数本体（唯一实现）──')
if (!sortFn) {
  ok(false, '存在 orderedUnits() 函数')
} else {
  ok(true, '存在 orderedUnits() 函数')
  ok(/\.slice\(\)\.sort\(/.test(sortFn) || /\.sort\(/.test(sortFn),
    '按偏好重排用的是 sort（不原地改入参）')
  ok(/MAX_SAFE_INTEGER/.test(sortFn),
    '未列入偏好的客户（新客户）排末尾 —— 不能因此丢列')
  ok(/idx\.has\(u\.name\)\s*\?\s*idx\.get\(u\.name\)\s*:\s*Number\.MAX_SAFE_INTEGER/.test(sortFn.replace(/\s+/g, ' ')),
    'rank 判定 = 偏好内取下标 / 偏好外取 MAX（稳定排序 ⇒ 新客户相对次序不变）')
}

console.log('\n── B. 查看态 loadCross ──')
if (!crossFn) {
  ok(false, '能定位 loadCross()')
} else {
  const iSort = crossFn.indexOf('orderedUnits(')
  const iTotals = crossFn.search(/colTotals\s*=\s*units\.map/)
  ok(iSort >= 0, '查看态应用了 orderedUnits()')
  ok(iSort >= 0 && iTotals >= 0 && iSort < iTotals,
    '应用顺序在 colTotals 计算之前（合计与列同下标）',
    `sort@${iSort} < totals@${iTotals}`)
}

console.log('\n── C. 改单态 loadEditGrid（本次修复的落点）──')
if (!editFn) {
  ok(false, '能定位 loadEditGrid()')
} else {
  const hits = [...editFn.matchAll(/orderedUnits\s*\(/g)].map(m => m.index)
  ok(hits.length >= 1, '改单态应用了 orderedUnits()', `命中 ${hits.length} 处`)

  /* 每一次 colTotals 计算，前面都必须有排序（草稿分支会 push 新列 ⇒ 要再排一次） */
  const totalsAt = [...editFn.matchAll(/colTotals\s*=\s*units\.map/g)].map(m => m.index)
  ok(totalsAt.length >= 1, '改单态存在 colTotals 计算', `${totalsAt.length} 处`)
  let allCovered = totalsAt.length > 0
  for (const t of totalsAt) {
    if (!hits.some(h => h < t)) allCovered = false
  }
  ok(allCovered, '每一处 colTotals 之前都已排过序（否则表尾合计与列错位）')

  /* units 必须是 let：否则只能就地 splice，容易只改分支 A、漏掉草稿分支 */
  ok(/let\s+units\s*=\s*\[\s*\]/.test(editFn), 'units 声明为 let（可整体重排）')

  /* 反向：不允许「unit 建好 → 直接进 cross.value」之间没有排序 */
  const iAssign = editFn.search(/cross\.value\s*=\s*\{[\s\S]{0,200}?units\s*,/)
  ok(iAssign < 0 || hits.some(h => h < iAssign),
    'cross.value 赋值前已经排过序（不存在"先赋值后排序"的假修复）')
}

console.log('\n── D. 两态必须同源 ──')
ok(!!(crossFn && editFn && crossFn.includes('orderedUnits(') && editFn.includes('orderedUnits(')),
  '查看态与改单态都调用同一个 orderedUnits（不是各写一套排序）')

/* 反向护栏：改单态不许再出现「自带一套列序」——例如按 name/role 二次 sort */
if (editFn) {
  const localSortOfUnits = /units\s*\.\s*sort\s*\(/.test(editFn)
  ok(!localSortOfUnits, '改单态没有自己另写一套 units.sort（同源唯一实现）')
}

console.log('')
if (failed) { console.log(`❌ ${failed} 项失败`); process.exit(1) }
console.log('✅ ALL PASS')
