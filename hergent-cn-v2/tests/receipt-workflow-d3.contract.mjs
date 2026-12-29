/* D-3 收款状态机、审核交款、回滚与旧入口关闭契约；不访问生产。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = p => fs.readFileSync(p, 'utf8')
const page = read(path.join(ROOT, 'src/pages/funds/FundsDoc.vue'))
const editor = read(path.join(ROOT, 'src/pages/funds/ReceiptEdit.vue'))
const collection = read(path.join(ROOT, 'src/components/CollectionsCard.vue'))
const api = read(path.join(ROOT, 'src/api/funds.js'))
const modules = read(path.join(ROOT, 'src/api/modules.js'))
const labels = read(path.join(ROOT, 'src/constants/fundLabels.js'))
const be = path.join(ROOT, '..', '..', 'hergent-erp', 'server')
const workflow = read(path.join(be, 'receipts_workflow.py'))
const fundsDb = read(path.join(be, 'funds_db.py'))
const permissions = read(path.join(be, 'receipt_permissions.py'))
const routes = read(path.join(be, 'routers/funds.py'))
const collectionsRoute = read(path.join(be, 'routers/collections.py'))
let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) }
  else { fail++; console.log('  ❌ ' + msg) }
}

console.log('\n── A. 九类状态动作与权限 ──')
for (const [action, route] of Object.entries({
  submit: 'submit', withdraw: 'withdraw', reject: 'reject', approve: 'approve',
  handover_start: 'handover/start', handover_complete: 'handover/complete',
  handover_cancel: 'handover/cancel', void: 'void', reverse: 'reverse',
})) {
  ok(api.includes(`${action}: '${route}'`), `前端动作映射 ${action}`)
  ok(routes.includes(`/receipts/{receipt_id}/${route}`), `后端路由 ${route}`)
}
for (const [action, permission] of Object.entries({
  submit: 'create', withdraw: 'create', reject: 'approve', approve: 'approve',
  handover_start: 'handover', handover_complete: 'handover', handover_cancel: 'handover',
  void: 'void', reverse: 'void',
})) {
  ok(routes.includes(`"${action}", "${permission}"`), `${action} 使用 ${permission} 能力`)
}
ok(page.includes('receiptCapabilities.value') && !/role\s*===\s*['"](boss|admin|accountant|sales)/.test(page), '按钮只读服务端能力，不复制角色名单')
ok(page.includes('client_request_id: newReceiptRequestId()') && page.includes('version: Number(d.version)'), '每次状态动作携带新幂等键与当前版本')
ok(permissions.includes('RECEIPT_WRITE_TENANTS') && permissions.includes('RECEIPT_WORKFLOW_NOT_ENABLED'), '写流程具备默认关闭的租户灰度闸')
ok(routes.includes('receipt_capabilities(user, tid)'), '能力接口同时按角色与当前租户灰度判定')
ok((routes.match(/require_receipt_action\(req, (?:"create"|permission), tid\)/g) || []).length === 3, '创建、编辑和状态动作全部经过租户灰度闸')
ok(editor.includes('workflow_enabled === false') && editor.includes('当前租户尚未开放收款写流程'), '深链明确提示未开放，不冒充角色无权限')

console.log('\n── B. 状态机与事务边界 ──')
for (const text of ['"submit": ("draft", "pending")', '"withdraw": ("pending", "draft")',
  '"reject": ("pending", "draft")', '"approve": ("pending", "approved")',
  '"handover_start": ("approved", "handing_over")',
  '"handover_complete": ("handing_over", "completed")',
  '"handover_cancel": ("handing_over", "approved")']) {
  ok(workflow.includes(text), `状态转换 ${text}`)
}
ok(workflow.includes('conn.execute("BEGIN IMMEDIATE")'), '所有状态动作使用写事务')
const actionBody = workflow.slice(workflow.indexOf('def receipt_action'))
ok(actionBody.indexOf('_idempotent_replay') < actionBody.indexOf('_load(conn, tenant_id, receipt_id)'), '幂等重放先于状态和版本判断')
ok(workflow.includes('RECEIPT_VERSION_CONFLICT') && actionBody.includes('rw._idempotent_replay'), '版本冲突与共享幂等冲突检查均已接入')
ok(workflow.includes('_assert_creator') && workflow.includes('RECEIPT_NOT_CREATOR'), '撤回仅限本单创建人')
ok(workflow.includes('RECEIPT_REASON_REQUIRED'), '驳回与红冲必须留原因')

console.log('\n── C. 审核、交款、作废与红冲的副作用分离 ──')
const apply = workflow.slice(workflow.indexOf('def _apply_ledgers'), workflow.indexOf('def _restore_ledgers'))
ok(apply.includes('UPDATE receivables') && apply.includes('UPDATE prepayments'), '审核写应收与预收')
ok(!/fund_flow|current_balance|_write_flow/.test(apply), '审核不写资金流水或账户余额')
ok(apply.includes('RECEIPT_RECEIVABLE_CHANGED') && apply.includes('current_outstanding'), '应收结前快照变化时拒绝审核')
ok(apply.includes('RECEIPT_PREPAYMENT_CHANGED') && apply.includes('current_available'), '预收实时余额不足时拒绝审核')
const completeStart = workflow.indexOf('elif action == "handover_complete"')
const complete = workflow.slice(completeStart, workflow.indexOf('_set_status(conn, tenant_id, doc, to_status', completeStart))
ok(complete.includes('_write_flow') && complete.includes("status='completed'"), '完成交款写流水并完成交款记录')
ok(!/UPDATE receivables|UPDATE prepayments|_apply_ledgers/.test(complete), '完成交款不重复核销应收或占用预收')
ok(complete.includes('RECEIPT_FLOW_EXISTS'), '已有流水时拒绝重复入账')
const restore = workflow.slice(workflow.indexOf('def _restore_ledgers'), workflow.indexOf('def _event'))
ok(restore.includes('paid - allocated') && restore.includes('old_used - used'), '作废与红冲按原分配反向恢复')
ok(!/DELETE\s+FROM\s+(fund_flow|receipt_|fund_docs)/i.test(workflow), '全流程不物理删除流水、主档或留痕')
ok(workflow.includes('-_stored_cents(original["amount"]') && workflow.includes('reversal_id'), '红冲生成关联负向单据和负向流水')
ok(workflow.includes('UPDATE receipt_details SET reversed_receipt_id=?') && workflow.includes('"completed", "completed"'), '原单保持完成并记录已红冲关联')
ok(labels.includes("return '已红冲'") && labels.includes("return '红冲单'"), '原单与红冲单在列表中明确区分')

console.log('\n── D. 详情页动作与真实提示 ──')
for (const text of ['提交审核', '撤回', '驳回', '审核通过', '开始交款', '完成交款', '取消交款', '作废', '红冲']) {
  ok(page.includes(text), `详情提供或处理 ${text}`)
}
ok(page.includes('审核将核销应收并占用预收，但不会增加账户余额'), '审核提示不冒充账户入账')
ok(page.includes('写入资金流水并增加交款账户余额'), '完成交款提示说明真实副作用')
ok(page.includes('保留原单和原流水，另建负向红冲单'), '红冲提示说明留痕方式')
ok(page.includes('data-receipt-action') && page.includes('actionErr'), '动作可定位且错误留在详情中')

console.log('\n── E. 旧催收回款只读与客户预填 ──')
ok(collection.includes("path: '/funds/receipt/new'") && collection.includes('goReceipt'), '旧卡片统一跳新收款页')
ok(!collection.includes('formOpen') && !collection.includes('确定登记') && !collection.includes('undoOne'), '旧内联写表单与撤回按钮已移除')
ok(!modules.includes('pay: (body)') && !modules.includes('undo: (rid)'), '前端不再封装旧回款写 API')
ok(collectionsRoute.includes('JSONResponse(status_code=409') && collectionsRoute.includes('LEGACY_RECEIPT_WRITE_DISABLED'), '旧写接口返回结构化 409')
ok(editor.includes('route.query.customer_id') && editor.includes('await selectCustomer(requestedCustomer)'), '从催收页进入时预填有效客户')

console.log('\n── F. 独立预收来源与作废保护 ──')
ok(page.includes('isAdvanceReceipt') && page.includes('CustomerCombo') && page.includes('selectAdvanceCustomer'), '预收款单通过客户主档选择，不再只填客户名称')
ok(page.includes('party_id: isAdvanceReceipt.value') && page.includes("partyLedgerApi.contacts('customer')"), '预收款单保存有效客户 ID 并读取同租户客户')
const advanceSource = fundsDb.slice(fundsDb.indexOf('def _create_advance_prepayment'), fundsDb.indexOf('def doc_post'))
ok(advanceSource.includes("ref_type='fund_doc'") && advanceSource.includes('INSERT INTO prepayments'), '预收款单过账生成可追溯的独立预收来源')
ok(advanceSource.includes('rw._customer') && advanceSource.includes('PREPAYMENT_ACCOUNT_INVALID'), '预收来源强制校验有效客户与真实账户')
ok(!advanceSource.includes('prepayment_create(') && !advanceSource.includes('cash_flow'), '预收过账不调用旧双重入账路径')
const advanceVoid = fundsDb.slice(fundsDb.indexOf('def doc_void'))
ok(advanceVoid.includes('PREPAYMENT_IN_USE') && advanceVoid.includes('SUM(used_amount)'), '已使用预收禁止直接作废来源单')

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail ? 1 : 0)
