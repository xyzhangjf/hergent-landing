/* D-2 收款独立创建页与草稿写入契约；不访问生产，不写业务数据。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { centsToYuan, parseMoneyCents } from '../src/utils/moneyCents.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = p => fs.readFileSync(p, 'utf8')
const page = read(path.join(ROOT, 'src/pages/funds/ReceiptEdit.vue'))
const api = read(path.join(ROOT, 'src/api/funds.js'))
const router = read(path.join(ROOT, 'src/router/index.js'))
const beRoot = path.join(ROOT, '..', '..', 'hergent-erp', 'server')
const write = read(path.join(beRoot, 'receipts_write.py'))
const routes = read(path.join(beRoot, 'routers/funds.py'))
const legacy = read(path.join(beRoot, 'funds_db.py'))
let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) }
  else { fail++; console.log('  ❌ ' + msg) }
}

console.log('\n── A. 整数分与显式金额 ──')
ok(parseMoneyCents('1000.00') === 100000, '1000.00 转 100000 分')
ok(parseMoneyCents('.05') === 5 && centsToYuan(5) === '0.05', '最小分单位往返不丢精度')
ok(parseMoneyCents('0.1') + parseMoneyCents('0.2') === 30, '0.1 + 0.2 按分相加等于 30 分')
for (const value of ['', null, '-0.01', '1.001', 'abc']) {
  let rejected = false
  try { parseMoneyCents(value) } catch (_) { rejected = true }
  ok(rejected, `拒绝非法或空金额：${String(value)}`)
}

console.log('\n── B. 独立页面、五段表单与脏检查 ──')
ok(router.includes("path: 'funds/receipt/new'") && router.includes("path: 'funds/receipt/:id/edit'"), '新建与编辑路由已登记')
for (const text of ['1. 客户与单据', '2. 实收信息', '3. 手工欠款分配', '4. 预收抵扣来源', '5. 交款账户与备注']) {
  ok(page.includes(text), `表单包含 ${text}`)
}
ok(page.includes('<CustomerCombo') && page.includes('whApi.customers()'), '复用可搜索客户主档')
ok(page.includes('onBeforeRouteLeave') && page.includes("window.addEventListener('beforeunload'"), '路由离开和关闭页面均有未保存确认')
ok(!page.includes('submitReceipt') && !page.includes('/submit'), 'D-2 不提供提交审核假入口')
ok(page.includes('未核销欠款') && page.includes('不写资金流水'), '页面如实说明草稿无副作用')

console.log('\n── C. 专用 API 与静态路由顺序 ──')
for (const name of ['receiptCapabilities', 'availableReceivables', 'availablePrepayments', 'createReceipt', 'updateReceipt']) {
  ok(api.includes(`${name}:`), `fundsApi.${name} 已封装`)
}
const dynamic = routes.indexOf('@funds_router.get("/receipts/{receipt_id}")')
for (const staticPath of ['capabilities', 'available-receivables', 'available-prepayments']) {
  const at = routes.indexOf(`@funds_router.get("/receipts/${staticPath}")`)
  ok(at >= 0 && at < dynamic, `静态路由 ${staticPath} 位于动态详情之前`)
}
ok(routes.includes('@funds_router.post("/receipts")') && routes.includes('@funds_router.put("/receipts/{receipt_id}")'), 'POST/PUT 草稿接口已挂载')
ok(routes.includes('require_receipt_action(req, "create", tid)'), '创建和编辑使用独立业务动作鉴权并经过租户灰度闸')

console.log('\n── D. 服务端草稿边界与旧接口隔离 ──')
ok(write.includes('Decimal') && write.includes('_cents') && write.includes('BEGIN IMMEDIATE'), '整数分与单事务写入已实现')
ok(write.includes('RECEIPT_IDEMPOTENCY_CONFLICT') && write.includes('RECEIPT_VERSION_CONFLICT'), '幂等冲突和版本冲突均返回专门错误')
ok(write.includes("p.ref_type='fund_doc'") && write.includes("r.ref_type='opening'"), '只接受独立预收来源和期初应收')
const saveBody = write.slice(write.indexOf('def receipt_save'), write.indexOf('def reject_legacy_receipt_create'))
ok(!/UPDATE\s+receivables|UPDATE\s+prepayments|INSERT\s+INTO\s+fund_flow|current_balance\s*=/i.test(saveBody), '草稿保存不核应收、不占预收、不写流水或余额')
ok(legacy.includes('reject_legacy_receipt_create()'), '旧通用创建拒绝新收款')
ok((legacy.match(/guard_legacy_workflow_write\(db, tenant_id, doc_id\)/g) || []).length === 3, '旧编辑、过账、作废三处都拒绝新流程收款')

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail ? 1 : 0)
