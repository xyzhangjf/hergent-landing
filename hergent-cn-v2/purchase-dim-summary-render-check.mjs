/* v1000-A 采购多维汇总：dist 渲染探针。按 index 实际引用的 hash 查（emptyOutDir:false 累积旧 chunk）。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist', 'assets')
const idx = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8')
const entry = (idx.match(/index-([\w-]+)\.js/) || [])[0]
let pass = 0, fail = 0
const ok = (c, n) => { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n) } }
const entrySrc = fs.readFileSync(path.join(DIST, entry), 'utf8')
const jsRef = (entrySrc.match(/PurchaseSummary-([\w-]+)\.js/) || [])[0]
console.log('entry=' + entry + ' js=' + jsRef)
ok(!!jsRef && fs.existsSync(path.join(DIST, jsRef)), '1 新 entry 引用汇总 chunk 存在')
const js = fs.readFileSync(path.join(DIST, jsRef), 'utf8')
ok(js.includes('按商品') && js.includes('按品牌') && js.includes('按类别'), '2 商品/品牌/类别维度按钮')
ok(js.includes('按供应商') && js.includes('按仓库') && js.includes('按经办人'), '3 供应商/仓库/经办人维度按钮')
ok(/purchaseDimSummary\(/.test(js), '4 新端点方法调用在产物')
ok(/purchaseSummary\(/.test(js), '5 按状态小表原端点调用保留')
ok(/\.summary&&\(/.test(js) || /\.summary\)/.test(js), '6 合计读服务端 summary')
ok(js.includes('item_amount') && js.includes('docs_without_items'), '7 差额字段在产物')
ok(js.includes('非系统少算'), '8 差额诚实标注在产物')
ok(!/\bpp\b|QoQ|MoM|\bavg\b/i.test(js), '9 无英文缩写')
console.log('\nRESULT: ' + (fail ? 'FAILED' : 'PASSED') + ' (' + pass + ' passed, ' + fail + ' failed)')
process.exit(fail ? 1 : 0)
