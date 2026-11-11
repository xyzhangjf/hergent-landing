/* 探针：验证 pasteRegion 对 0 与空白单元格的处理（用户 2026-11-06 报障）
 * 抽取 Forecast.vue 里的真实纯函数 parseTSV / pasteCellEmpty，模拟「选中落点格后粘贴一列」。 */
import fs from 'fs'
import path from 'path'
import vm from 'vm'

const vue = fs.readFileSync(path.resolve('src/pages/Forecast.vue'), 'utf-8')
const sandbox = {}
vm.createContext(sandbox)
vm.runInContext(vue.match(/function parseTSV\(text\)\s*\{[\s\S]*?\n\}/)[0] + '\nthis.parseTSV = parseTSV;', sandbox)
vm.runInContext(vue.match(/function pasteCellEmpty\(v\)\s*\{[^}]*\}/)[0] + '\nthis.pasteCellEmpty = pasteCellEmpty;', sandbox)
const { parseTSV, pasteCellEmpty } = sandbox

// 模拟 pasteRegion 的「算清哪些格真要写」循环（Forecast.vue 10451-10459 同款逻辑）
function simulatePaste(blockText) {
  const block = parseTSV(blockText)
  const writes = [], skipped = []
  for (let i = 0; i < block.length; i++)
    for (let j = 0; j < block[i].length; j++) {
      const v = block[i][j]
      if (pasteCellEmpty(v)) skipped.push({ i, j, raw: JSON.stringify(v) })
      else writes.push({ i, j, v })
    }
  return { writes, skipped }
}

console.log('=== 场景：从 Excel 复制一列报单数量，其中两个商品被改成 0 / 空白 ===')
// 列内容（\t 单列，\n 分行）；系统里这几行当前分别是 30 / 12 / 25 / 8 / 10
const col = ['30', '0', '25', '', '10'].join('\n')
const r = simulatePaste(col)
console.log('会写入的格:', JSON.stringify(r.writes))
console.log('被跳过的格(原值保留):', JSON.stringify(r.skipped))
console.log()
console.log('结论：')
console.log('  · "0" 这一格 →', r.writes.some(w => w.v === '0') ? '✅ 会被写入(设为0)' : '❌ 不会写入')
console.log('  · 空白这一格 →', r.skipped.length ? '⚠️ 被跳过(原值30/12等保留，不会清空)' : '✅ 被写入')
console.log()
console.log('=== 对照：用户若没先点选单元格就粘贴这列（走 v781 拦截路径）===')
const lines = col.replace(/\r/g, '').split('\n').filter(l => l.trim().length)
console.log('  过滤空行后剩余行:', JSON.stringify(lines))
const numRe = /^[+-]?(\d+\.?\d*|\.\d+)$/
const pure = lines.every(l => { const s = l.trim().normalize('NFKC').replace(/,/g, '').trim(); return numRe.test(s) })
console.log('  是否为纯数字列(会触发 v781 拦截):', pure, '→ 整列被拦掉、一个都不进')
