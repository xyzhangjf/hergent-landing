/* 销售退货单详情（v995 / P1 剩余项）
   ────────────────────────────────────────────────────────────────────────
   对标舟谱退货单详情。本契约钉住：
     ① 后端单张详情端点存在、已 re-export、纯 SELECT 不写库；
     ② 详情投影带客户/仓库/原单名 + 明细混合单位派生（conv_text/base_qty）；
     ③ 相邻单据（上一条/下一条）派生存在；
     ④ 前端独立路由 sale-return/:id（退货 id 是另一套编号空间，不能串到销售单）；
     ⑤ 退货列表行点击**已改为跳详情**（原来是明确的死跳转）；
     ⑥ 空值诚实：原单号/单据类型空显示 —，不编数；rid 响应式不读死常量。

   🔴 剥注释按语言分开（py 只剥 #，js 剥块注释与行注释）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '..', '.workbuddy', 'remote-erp')
const read = (p) => fs.readFileSync(p, 'utf8')

const stripJs = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')

let pass = 0
let fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}

const salesPy = stripPy(read(path.join(BE, 'db/queries/sales.py')))
const psi = stripPy(read(path.join(BE, 'routers/psi.py')))
const erpdb = stripPy(read(path.join(BE, 'erp_db.py')))
const vue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvSaleReturnDetail.vue')))
const listVue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvSaleList.vue')))
const routerJs = stripJs(read(path.join(ROOT, 'src/router/index.js')))
const apiJs = stripJs(read(path.join(ROOT, 'src/api/psi.js')))
const labelsJs = stripJs(read(path.join(ROOT, 'src/constants/psiLabels.js')))

console.log('\n── A. 后端：单张退货单详情只读端点 ──')
ok(/def sale_return_get\(rid\)/.test(salesPy), 'A1 sale_return_get 派生函数存在')
ok(/@router\.get\("\/sale-return-orders\/\{rid\}"\)/.test(psi), 'A2 GET /sale-return-orders/{rid} 端点存在')
ok(/sale_return_get,/.test(erpdb), 'A3 函数已 re-export 到 erp_db（否则 AttributeError 500）')
const fnStart = salesPy.indexOf('def sale_return_get')
const fnEnd = salesPy.indexOf('\ndef ', fnStart + 5)
const fn = salesPy.slice(fnStart, fnEnd > 0 ? fnEnd : undefined)
ok(!/INSERT INTO|CREATE TABLE|ALTER TABLE|UPDATE /.test(fn), 'A4 详情函数纯 SELECT，不建表不写库')
ok(/SELECT \* FROM return_orders|ro\.\*/ .test(fn) || /ro\.id/.test(fn), 'A5 查真表 return_orders（不是 sale_orders.status=returned 空档）')

console.log('\n── B. 详情投影：关联名 + 明细换算派生 ──')
ok(/customer_name/.test(fn) && /warehouse_name/.test(fn) && /src_order_no/.test(fn),
  'B1 带出客户名/仓库名/原销售单名（LEFT JOIN，不 N+1）')
ok(/return_order_items ri LEFT JOIN products p/.test(fn), 'B2 明细查 return_order_items 并 JOIN 商品档案')
ok(/_it\["conv_text"\] = _conv_text\(_pd\)/.test(fn), 'B3 明细混合单位 conv_text 派生（与销售详情同源）')
ok(/_it\["base_qty"\] = _qty_to_base\(/.test(fn), 'B4 明细折小单位量 base_qty 派生')
ok(/PRAGMA table_info\(return_orders\)/.test(fn), 'B5 后补列按 table_info 判存在再投影（老库不崩）')

console.log('\n── C. 相邻单据（上一条/下一条） ──')
ok(/prev_id/.test(fn) && /next_id/.test(fn) && /has_prev/.test(fn) && /has_next/.test(fn),
  'C1 返回 prev/next id 与有无标志')
ok(/position/.test(fn) && /"total"/.test(fn), 'C2 返回位置读数（第 N / 共 M 张）')

console.log('\n── D. 前端：独立路由 + 列表跳转 ──')
ok(/'sale-return\/:id'/.test(routerJs) && /InvSaleReturnDetail/.test(routerJs),
  'D1 独立路由 sale-return/:id（退货 id 另一套编号，不串销售单）')
ok(/\/inventory\/sale-return\/' \+ r\.id/.test(listVue) && /_kindReturn\.value/.test(listVue),
  'D2 退货列表行点击跳详情（原「退货行没有详情页」死跳转已替换）')
ok(/getSaleReturn: \(id\) => api\(`\/api\/psi\/sale-return-orders\/\$\{id\}`\)/.test(apiJs),
  'D3 前端 API getSaleReturn 存在')
ok(/SR_STATUS/.test(labelsJs) && /export const SR_STATUS/.test(labelsJs),
  'D4 退货状态词表 SR_STATUS 存在（界面不出英文枚举）')

console.log('\n── E. 数据诚实 + 响应式 ──')
ok(/const rid = computed\(\(\) => Number\(route\.params\.id\)\)/.test(vue) && /watch\(rid/.test(vue),
  'E1 rid 响应式 + watch 重载（相邻单据换 params 不读死常量）')
ok(/o\.src_order_no \|\| '—'/.test(vue), 'E2 无原销售单号显示 —（不编单号）')
ok(/it\.conv_text \|\| '—'/.test(vue), 'E3 无换算规则明细显示 —（不编混合量）')
ok(/¥\{\{ fmtMoney\(o\.total_amount\) \}\}/.test(vue), 'E4 退货金额走 fmtMoney（不显示假 ¥0.00）')
ok(/isDraft/.test(vue) && /approveSaleReturn/.test(vue), 'E5 草稿态审核按钮走 approveSaleReturn（与后端 draft 守卫对齐）')
ok(/kind=return/.test(vue), 'E6 返回列表回退货入口 kind=return（不丢上下文）')

console.log(`\n结果：通过 ${pass} / 失败 ${fail}`)
process.exit(fail === 0 ? 0 : 1)
