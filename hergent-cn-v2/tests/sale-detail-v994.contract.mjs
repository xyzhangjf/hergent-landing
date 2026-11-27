/* ㊿·n+1　销售详情六项改造（v994 / P1）
   ────────────────────────────────────────────────────────────────────────
   对标舟谱「车销订单详情」：两页签 + 信用提示 + 混合单位 + 货款视角 + 水印。
   本契约钉住：
     ① 两个只读派生端点存在且**不建表不写库**（get_db finally rollback）；
     ② 货款端点空数据时 has_receivable=false / 金额 null / receipts=[]，
        前端严格显示 — 不显示假 ¥0.00；
     ③ 收款流水读 `cash_flow`（真实收款表）而**不是**空的 payment_receipts；
     ④ 前端六项功能全在：页签/信用条/混合列/水印/货款/上下一条；
     ⑤ 混合单位与信用条空值显示 — 或「未设置」，不编数；
     ⑥ oid 响应式（相邻单据同路由换 params 会重载），不读死常量。

   🔴 剥注释按语言分开（py 只剥 #，js 剥块注释与行注释）：v992 踩过 py 误用 js
      块注释正则从字符串吞掉大段代码的假红。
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
const vue = stripJs(read(path.join(ROOT, 'src/pages/inventory/InvSaleDetail.vue')))
const apiJs = stripJs(read(path.join(ROOT, 'src/api/psi.js')))

console.log('\n── A. 后端：两个只读派生端点 ──')
ok(/def sale_order_payments\(oid\)/.test(salesPy), 'A1 sale_order_payments 派生函数存在')
ok(/def sale_order_neighbors\(oid\)/.test(salesPy), 'A2 sale_order_neighbors 派生函数存在')
ok(/@router\.get\("\/sale-orders\/\{oid\}\/payments"\)/.test(psi), 'A3 GET /payments 端点存在')
ok(/@router\.get\("\/sale-orders\/\{oid\}\/neighbors"\)/.test(psi), 'A4 GET /neighbors 端点存在')
ok(/sale_order_payments, sale_order_neighbors/.test(erpdb), 'A5 两函数已 re-export 到 erp_db（否则 AttributeError 500）')
ok(!/INSERT INTO|CREATE TABLE|ALTER TABLE/.test(
  salesPy.slice(salesPy.indexOf('def sale_order_payments'), salesPy.indexOf('def sale_order_neighbors') + 600)),
  'A6 两端点纯 SELECT，不建表不写库')

console.log('\n── B. 货款端点：真实收款表 + 数据诚实 ──')
const payFn = salesPy.slice(salesPy.indexOf('def sale_order_payments'), salesPy.indexOf('def sale_order_neighbors'))
ok(/FROM cash_flow cf/.test(payFn), 'B1 收款流水读 cash_flow（真实收款表）')
const paySqlOnly = payFn.split('\n').filter(l => /FROM |JOIN |INSERT |SELECT /.test(l)).join('\n')
ok(!/FROM payment_receipts|JOIN payment_receipts|FROM payment_receipt_allocs/.test(paySqlOnly),
  'B2 不读空的 payment_receipts/allocs 表（只看可执行 SQL 行）')
ok(/has_ar = len\(ar\) > 0/.test(payFn), 'B3 has_receivable 由真实应收行有无决定')
ok(/receivable = round\(sum\(...\) if has_ar else None/s.test(payFn) || /if has_ar else None/.test(payFn),
  'B4 无应收时三个金额为 None（不是 0）')
ok(/receipts": receipts/.test(payFn), 'B5 receipts 数组如实返回（空即 []）')
ok(/ref_type IN \('receivable','ar'\)/.test(payFn) && /cf\.ref_type='sale_order'/.test(payFn),
  'B6 收款只认精确挂本单（应收 id 或销售单 id），不按 contact_id 笼统串单')
ok(/确认签收后才会生成应收/.test(payFn), 'B7 空态 hint 说明为何没有应收')

console.log('\n── C. 前端六项功能齐全 ──')
ok(/const TABS = \[.*detail.*payments/m.test(vue), 'C1 两页签 detail/payments')
ok(/class="main-tabs/.test(vue) && /tab === 'detail'/.test(vue), 'C2 主页面用全局 main-tabs 切换')
ok(/客户信用/.test(vue) && /creditLimitText/.test(vue) && /未设置/.test(vue), 'C3 表头信用提示条 + 空值显示未设置')
ok(/订单数量\(混合\)/.test(vue) && /isVisible\('mixed'\)/.test(vue), 'C4 明细「订单数量(混合)」列')
ok(/条形码/.test(vue) && /isVisible\('barcode'\)/.test(vue), 'C5 明细「条形码」列')
ok(/isd-watermark/.test(vue) && /isPendingAudit/.test(vue), 'C6 待审核水印（仅 pending_approval 显示）')
ok(/has_receivable/.test(vue) && /unreceivedText/.test(vue), 'C7 货款页签读端点数据')
ok(/goNeighbor\('prev'\)/.test(vue) && /goNeighbor\('next'\)/.test(vue), 'C8 上一条/下一条按钮')
ok(/const oid = computed\(\(\) => Number\(route\.params\.id\)\)/.test(vue), 'C9 oid 响应式（相邻单据换 params 重载）')
ok(/watch\(oid/.test(vue), 'C10 监听 oid 变化重新 load')

console.log('\n── D. 前端数据诚实：空值不编数 ──')
ok(/hasReceivable \? .*fmtMoney\(pay\.value\.unreceived_amount\). : '—'/.test(vue) || /unreceivedText = computed/.test(vue),
  'D1 未收金额按 has_receivable 决定，无应收显示 —')
ok(/hasReceivable \? \('¥' \+ fmtMoney/.test(vue), 'D2 应收/已收金额无数据时显示 —')
ok(/hasPrepaid \? .*fmtMoney/.test(vue), 'D3 预收为 0 时显示 —')
ok(/未设置/.test(vue) && /creditLimitText = computed/.test(vue), 'D4 信用额度/账期为 0 显示「未设置」而非 ¥0')
ok(/it\.conv_text \|\| .*'—'/.test(vue), 'D5 混合单位无换算规则显示 —')

console.log('\n── E. API 封装 + 状态标签 ──')
ok(/getSalePayments: \(id\)/.test(apiJs), 'E1 psiApi.getSalePayments 存在')
ok(/getSaleNeighbors: \(id\)/.test(apiJs), 'E2 psiApi.getSaleNeighbors 存在')
const labels = stripJs(read(path.join(ROOT, 'src/constants/psiLabels.js')))
const soStatus = labels.slice(labels.indexOf('export const SO_STATUS'), labels.indexOf('export const TRANSFER_STATUS'))
ok(/pending_approval/.test(soStatus), 'E3 SO_STATUS 含 pending_approval（否则待审批单显示「未知」）')

console.log(`\n${'─'.repeat(50)}\n通过 ${pass} / 失败 ${fail}\n`)
if (fail > 0) process.exit(1)
