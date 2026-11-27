/* v1000-B 采购明细商品行级：dist 渲染探针（检查新 chunk 真含双视图/差额标注结构）
   运行：node purchase-detail-items-render-check.mjs
   🔴 dist 目录 emptyOutDir:false 会累积旧 chunk，必须按 index 实际引用的 hash 查。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist', 'assets')
const idx = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8')
const entry = (idx.match(/index-([\w-]+)\.js/) || [])[0]
let pass = 0, fail = 0
const ok = (c, n) => { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n) } }

// 从新 entry 找 reports/PurchaseDetail 的 js/css hash
const entrySrc = fs.readFileSync(path.join(DIST, entry), 'utf8')
const jsRef = (entrySrc.match(/PurchaseDetail-([\w-]+)\.js/) || [])[0]
const cssRef = (entrySrc.match(/PurchaseDetail-([\w-]+)\.css/) || [])[0]
console.log('entry=' + entry + ' js=' + jsRef + ' css=' + cssRef)

ok(!!jsRef && fs.existsSync(path.join(DIST, jsRef)), '1 新 entry 引用的报表 PurchaseDetail js 存在（非旧 hash）')
ok(!!cssRef && fs.existsSync(path.join(DIST, cssRef)), '2 对应 CSS 存在')

const js = fs.readFileSync(path.join(DIST, jsRef), 'utf8')
const css = fs.readFileSync(path.join(DIST, cssRef), 'utf8')

ok(js.includes('按商品行') && js.includes('按单据'), '3 双视图切换按钮渲染到产物')
ok(/"view="\s*\+\s*\w+\.value/.test(js), '4 双视图 query 参数在产物')
ok(/\.summary&&\(/.test(js) && js.includes('item_amount'), '5 合计读服务端 summary 字段在产物')
ok(js.includes('docs_without_items') && js.includes('非系统少算'), '6 差额数量与诚实标注在产物')
ok(js.includes('商品成交金额') && js.includes('无明细历史单'), '7 KPI 标签在产物')
ok(js.includes('重量、体积、入库数量当前无有效数据，暂不展示'), '8 隐藏假列的说明在产物')
ok(!/\bpp\b|QoQ|MoM|\bavg\b/i.test(js), '9 产物无英文缩写')
ok(css.includes('pd-view-btn'), '10 视图切换样式在产物')

console.log('\nRESULT: ' + (fail ? 'FAILED' : 'PASSED') + ' (' + pass + ' passed, ' + fail + ' failed)')
process.exit(fail ? 1 : 0)
