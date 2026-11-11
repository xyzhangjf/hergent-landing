/* 诊断探针（v785）：复现「99 行含空白粘贴 → 76 行截断 + 第 98 行 0 未覆盖旧值 12」
 * 抽取 Forecast.vue 里真实的 parseTSV / pasteCellEmpty / pasteIsPureNumbers 实跑，
 * 再原样复刻 onPaste 的行预处理 + pasteRegion 的 writes/clears 循环，量化落点。
 * 只读诊断，不改任何源码。
 */
import fs from 'fs'
import path from 'path'
import vm from 'vm'

const vue = fs.readFileSync(path.resolve('src/pages/Forecast.vue'), 'utf-8')
const grab = (re) => (vue.match(re) || [''])[0]

const seg = [
  grab(/function parseTSV\(text\)\s*\{[\s\S]*?\n\}/),
  grab(/function pasteCellEmpty\(v\)\s*\{[^}]*\}/),
].join('\n')
const sb = {}
vm.createContext(sb)
vm.runInContext(seg + '\nthis.parseTSV = parseTSV; this.pasteCellEmpty = pasteCellEmpty;', sb)
const { parseTSV, pasteCellEmpty } = sb

/* 构造用户场景：99 行，其中 23 行是「整行空白」，第 98 行(索引97)是 0，
   系统里第 98 行(索引97)旧值 = 12。模拟粘贴「单列数字」。 */
const cells = []
for (let i = 0; i < 99; i++) {
  const r = i + 1
  if ([10, 11, 12, 20, 21, 30, 31, 32, 40, 50, 60, 61, 70, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86].includes(r)) cells.push('')  // 23 个空白行
  else if (r === 98) cells.push('0')   // 第 98 个商品 = 0
  else cells.push(String(r * 2))        // 其它有值
}
const text = cells.join('\n')

console.log('=== 源数据 ===')
console.log('总行数:', cells.length, ' 空白行数:', cells.filter(c => c === '').length, ' 第98行:', JSON.stringify(cells[97]))

/* --- 路径 A：onPaste 未选中单元格时的行预处理（6509 行原文） --- */
const linesA = text.replace(/\r/g, '').split('\n').filter(l => l.trim().length)
console.log('\n=== 路径 A：onPaste 的 .filter(l => l.trim().length) ===')
console.log('预处理后剩余行数:', linesA.length, '（源 99 行）')
console.log('→ 空白行被整体删除，后续行全部上移错位；第 98 行的 0 现在落在索引', linesA.indexOf('0'))

/* --- 路径 B：pasteRegion 用 parseTSV（10328 行真实函数） --- */
const block = parseTSV(text)
console.log('\n=== 路径 B：parseTSV（真实函数） ===')
console.log('parseTSV 返回行数:', block.length, '（源 99 行）')
const tailBlank = cells.slice(block.length).length
console.log('尾部被 pop 掉的空白行数:', tailBlank)

/* --- 路径 B2：pasteRegion 的 writes/clears/needRows 循环（原样复刻） --- */
const rows = block.length, useCols = block[0].length
const writes = [], clears = []
let maxWriteR = -1
for (let i = 0; i < rows; i++)
  for (let j = 0; j < useCols; j++) {
    const v = (block[i] || [])[j]
    const R = i, C = j
    if (pasteCellEmpty(v)) { clears.push({ r: R, c: C }); continue }
    writes.push({ r: R, c: C, v })
    if (R > maxWriteR) maxWriteR = R
  }
const needRows = maxWriteR + 1
// 模拟 cross.value.rows：假设系统里现成有 76 行（用户报障的截断数），索引 0..75
const EXISTING = 76
const modelRows = EXISTING
while (modelRows < needRows) { /* push blankRow 由下面统一算 */ break }
const finalRows = Math.max(EXISTING, needRows)
const written = [], cleared = []
for (const w of writes) {
  if (w.r < finalRows) written.push(w)           // writeCellVal 里 if(!rw) return false 的等价
}
for (const k of clears) {
  if (k.r < finalRows) cleared.push(k)           // 现有代码的 `if (k.r < cross.value.rows.length)`
}
console.log('\n=== 路径 B2：pasteRegion 写入循环（系统现有 76 行） ===')
console.log('writes:', writes.length, ' clears:', clears.length, ' maxWriteR:', maxWriteR, ' needRows:', needRows)
console.log('实际落库 writes:', written.length, ' 实际落库 clears:', cleared.length)
console.log('第 98 行(索引97) 是否在 writes:', written.some(w => w.r === 97 && w.v === '0'))
console.log('第 98 行(索引97) 是否在 clears:', cleared.some(k => k.r === 97))
console.log('→ 若 finalRows < 98，第 98 行根本没被触达，旧值 12 保留')

/* --- 路径 C：tryPasteCross 的空白行处理（按商品名匹配） --- */
console.log('\n=== 路径 C：tryPasteCross（按商品名匹配） ===')
// 带表头的交叉表：首行表头，其后 99 行数据，空白行无商品名
const crossBlock = [['名称', '易胜玲']]
for (let i = 0; i < 99; i++) {
  const r = i + 1
  const blank = cells[i] === ''
  crossBlock.push(blank ? ['', ''] : [`商品${r}`, cells[i]])
}
const dataRows = crossBlock.slice(1)
let skipped = 0, touched = 0
dataRows.forEach(cs => {
  const nm = String(cs[0] == null ? '' : cs[0]).trim()
  if (!nm) { skipped++; return }   // 6433 行原文
  touched++
})
console.log('dataRows:', dataRows.length, ' 被 skipped（无商品名）:', skipped, ' 实际触及行:', touched)
console.log('→ 空白行不占位、不覆盖；且按名匹配与源数据行序无绑定关系')

console.log('\n=== 结论 ===')
console.log('A: onPaste.filter 把 99 行压成', linesA.length, '行（空白行删除 + 后续行错位）')
console.log('B: parseTSV 剥尾部空白行；pasteRegion 的 needRows=maxWriteR+1 只按最后「非空行」撑行')
console.log('C: tryPasteCross 空白行 skipped 跳过；按名匹配不保证源数据行序对齐')
console.log('D: 三者共同 ⇒ 源数据行数/顺序与目标写入不严格一致，0 与空白无法可靠覆盖旧值')
