/* v1037 契约：粘贴时**稀疏填写的最后一列不得被当成幽灵列剥掉/清空**
 *
 * 用户报障（2026-12-18）：主管在 Excel 里加到「调整」列填加减单（少数行有负数），
 * 整表粘回来只粘到「美联保康」，系统提示「已忽略源表末尾 4 个空白列」「已把 6 个
 * 被 Tab 挤到右边的商品名移回本行」。真函数复现：那 6 个负数被 ghostDropped 丢弃。
 *
 * 根因：v868 幽灵列判据 `nonBlank>0 && nonBlank<=max(3,10%行数) && nonBlank<半数`，
 * 只看「尾列非空数少」，不认值是什么。稀疏的报单数字列（调整/加减单）正好落进去，
 * 被当成「商品名含 Tab 被挤到右边」搬走；本行左侧客户格都非空 ⇒ 无空位可放 ⇒ 丢弃。
 *
 * 修法：幽灵列必须**整列都符合幽灵特征**才剥——
 *   ① 每个非空值都不是纯数字（数字是真实报单，永不当幽灵）；
 *   ② 每个非空值所在行的左侧都存在空位（Tab 挤位必然留下洞）。
 * 只要有一个值不符合，整列 break 保留（宁可少剥，绝不静默丢用户数据）。
 * 全空尾列（v862）照旧剥，不受影响。
 *
 * 判据全部**抽取 Forecast.vue 真函数体**执行，不重写近似逻辑；
 * 另附坏样本自证：用旧判据跑同一场景必须丢数（证明本契约对病态实现会红）。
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

/* 抽取 pasteRegion 里 v862/v868 剥列段的真代码（从 ghostFixed 声明到 droppedCols 之前）。 */
function extractStripBody(source) {
  const a = source.indexOf('let ghostFixed = 0, ghostDropped = 0')
  const b = source.indexOf('const droppedCols = colsRaw - cols', a)
  if (a < 0 || b < 0) throw new Error('剥列段锚点未找到')
  return source.slice(a, b)
}
const pasteCellEmpty = (v) => v === '' || v == null || v === undefined

function strip(block, body) {
  const rows = block.length
  const colsRaw = block.reduce((m, r) => Math.max(m, r.length), 0)
  let cols = colsRaw
  const fn = new Function('block', 'cols', 'rows', 'colsRaw', 'pasteCellEmpty',
    body + '\nreturn { cols, droppedCols: colsRaw - cols, ghostFixed, ghostDropped, block }')
  return fn(block, cols, rows, colsRaw, pasteCellEmpty)
}

/* 用户场景：93 行，前 20 列有数据，末尾 4 列（多多/备货/成丽/调整）；
 * 调整列只有 6 行填负数。左侧客户格全非空 ⇒ 无空位可接。 */
function userBlock() {
  const rows = []
  for (let i = 0; i < 93; i++) {
    const r = []
    for (let j = 0; j < 20; j++) r.push(j === 0 ? '商品' + i : String(i % 3))
    r.push('', '', '', '')
    if (i < 6) r[23] = '-' + (i + 1)
    rows.push(r)
  }
  return rows
}

console.log('=== v1037 稀疏尾列不被剥（真函数体）===')
const body = extractStripBody(src)
{
  const r = strip(userBlock(), body)
  ok(r.cols === 24 && r.droppedCols === 0,
     '稀疏负数调整列整列保留，不剥', `cols=${r.cols} dropped=${r.droppedCols}`)
  const negs = r.block.slice(0, 6).map(row => row[23])
  ok(negs.join(',') === '-1,-2,-3,-4,-5,-6',
     '6 个负数原样留在调整列，未被搬走/清空', `值=${negs.join(',')}`)
}

/* v868 原场景不能被破坏：45 行商品名，其中 1 行以 Tab 开头 ⇒ 拆成 ['', '名称']，
 * 该行第 0 列空、尾列是商品名文本 ⇒ 应被搬回第 0 列并剥掉幽灵尾列。 */
console.log('=== v868 回归：真·商品名幽灵列仍被修正 ===')
{
  const rows = []
  for (let i = 0; i < 45; i++) {
    if (i === 30) rows.push(['', '新希望牛角包椰椰牛乳200G*16'])
    else rows.push(['商品' + i, ''])
  }
  const r = strip(rows, body)
  ok(r.cols === 1 && r.ghostFixed === 1,
     '前导 Tab 商品名仍被搬回并剥掉幽灵列',
     `cols=${r.cols} fixed=${r.ghostFixed}`)
  ok(r.block[30][0] === '新希望牛角包椰椰牛乳200G*16',
     '商品名回到第 0 列')
}

/* v862 回归：整列全空照旧剥。 */
console.log('=== v862 回归：全空尾列仍被剥 ===')
{
  const rows = []
  for (let i = 0; i < 20; i++) rows.push(['商品' + i, '', ''])
  const r = strip(rows, body)
  ok(r.cols === 1 && r.droppedCols === 2,
     '两列全空被剥掉', `cols=${r.cols} dropped=${r.droppedCols}`)
}

/* 稀疏正数也不能剥（同样逻辑，避免只保护负数）。 */
console.log('=== 稀疏正数调整列同样保留 ===')
{
  const rows = []
  for (let i = 0; i < 50; i++) {
    const r = []
    for (let j = 0; j < 10; j++) r.push(String(j))
    r.push('')
    if (i < 3) r[10] = String(100 + i)
    rows.push(r)
  }
  const r = strip(rows, body)
  ok(r.cols === 11 && r.droppedCols === 0, '稀疏正数尾列不剥', `cols=${r.cols}`)
}

/* 坏样本自证：把源码里的「数字/空位」守卫去掉（还原成旧判据），同一场景必须丢数。 */
console.log('=== 坏样本自证：旧判据必须重现丢数 ===')
{
  const brokenBody = body
    // ① 去掉整列体检与 canGhost 闸门 ⇒ 回到「稀疏即幽灵」
    .replace(/      \/\/ v1037：先整列体检[\s\S]*?      if \(!canGhost\) break\n/, '')
    // ② 恢复无条件清空（旧实现搬不动也清）
    .replace('if (at >= 0) { r[at] = v; ghostFixed++; r[cols - 1] = \'\' } else ghostDropped++',
             "if (at >= 0) { r[at] = v; ghostFixed++ } else ghostDropped++\n        r[cols - 1] = ''")
  const r = strip(userBlock(), brokenBody)
  const negs = r.block.slice(0, 6).map(row => row[23])
  const lost = negs.every(v => pasteCellEmpty(v))
  ok(r.droppedCols === 4 && lost,
     '旧判据下 4 列被剥、6 个负数被清空（证明判据有牙）',
     `dropped=${r.droppedCols} 负数清空=${lost}`)
}

console.log(`\nRESULT: ${failed === 0 ? 'PASS' : 'FAILED'} (${failed})`)
process.exit(failed ? 1 : 0)
