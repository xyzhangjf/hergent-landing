/* 采购汇总 P2 两项的产物探针（v1001）
   ────────────────────────────────────────────────────────────────────────
   验证 dist 里真的打进了「展开组合汇总」与「展示方式切换」，
   而不是只改了源码、构建产物还是旧版（v999 踩过 emptyOutDir:false 累积旧 chunk 的坑）。

   用的锚点都是**中文字面量 / DOM class / 接口字段名**，不依赖被压缩的局部变量名。
*/
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)))
const DIST = path.join(ROOT, 'dist', 'assets')
const read = (p) => fs.readFileSync(p, 'utf8')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }

const indexHtml = read(path.join(ROOT, 'dist', 'index.html'))
const entry = (indexHtml.match(/index-[A-Za-z0-9_-]+\.js/) || [''])[0]
ok(!!entry, '1 产物入口存在', entry)

const entryJs = read(path.join(DIST, entry))
const psJsMatch = entryJs.match(/PurchaseSummary-([A-Za-z0-9_-]+)\.js/)
ok(!!psJsMatch, '2 入口引用了采购汇总 chunk', psJsMatch ? psJsMatch[0] : '未找到')
const psJs = psJsMatch ? read(path.join(DIST, psJsMatch[0])) : ''
const psCssMatch = entryJs.match(/PurchaseSummary-([A-Za-z0-9_-]+)\.css/)
const psCss = psCssMatch ? read(path.join(DIST, psCssMatch[0])) : ''

ok(psJs.includes('展开组合'), '3 展开组合入口在产物')
ok(psJs.includes('不展开'), '4 不展开是默认项')
ok(psJs.includes('原单位') && psJs.includes('小单位'), '5 原单位 / 小单位两种口径在产物')
ok(psJs.includes('数量(最小单位)') && psJs.includes('数量(原单位)'), '6 列名随口径切换的文案在产物')
ok(psJs.includes('└ '), '7 子行缩进前缀在产物')
ok(psJs.includes('ps-child-row'), '8 子行样式类名在产物')
ok(psCss.includes('ps-child-row'), '9 子行样式规则打进了 CSS')
ok(psJs.includes('qty_unconverted_lines'), '10 无法换算行数字段被前端使用')
ok(psJs.includes('qty_base') && psJs.includes('qty_native'), '11 两套数量字段都被前端读取')
ok(psJs.includes('dim=') && psJs.includes('sub='), '12 请求同时带主维度与子维度参数')
ok(psJs.includes('不能相加'), '13 原单位不可相加的提示在产物')
ok(psJs.includes('qty_unconverted_qty'), '14 无法换算的件数也展示（脚注）')

// 不掺入不支持的口径
ok(!/\bpp\b|\bQoQ\b|\bMoM\b/.test(psJs), '15 产物无英文缩写')
ok(!/weight_kg|volume_m3/.test(psJs), '16 未引入无数据的重量体积列')

/* JS 语法自检（产物能解析 = 不会白屏级语法错）。
   🔴 产物是 ESM（含 import/export），`new Function` 按 CJS 解析会必然报错 —— 是校验方式错、不是产物坏。
      写成 .mjs 再交给 node --check，才是对 ESM 的合法语法校验。 */
let parseOk = true
let parseErr = ''
try {
  const tmp = path.join(ROOT, '.tmp-syntax-check.mjs')
  fs.writeFileSync(tmp, psJs)
  execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' })
  fs.unlinkSync(tmp)
} catch (e) {
  parseOk = false
  parseErr = String((e && e.stderr) || (e && e.message) || e).slice(0, 160)
}
ok(parseOk, '17 采购汇总 chunk 语法可解析（ESM）', parseErr)

console.log('\nRESULT: ' + (fail ? `FAILED (${fail} failed)` : `PASSED (${pass} passed, 0 failed)`))
process.exit(fail ? 1 : 0)
