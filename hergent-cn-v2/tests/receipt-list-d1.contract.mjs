/* D-1 收款列表升级契约
   钉住：专用只读接口、新旧状态隔离、服务端页签计数与合计、真实金额空值、
   历史只读、详情从表、显式迁移及既有 funds 权限前缀。
   本文件不访问生产，不写任何业务数据。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  receiptStatusText,
  receiptStatusTag,
} from '../src/constants/fundLabels.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(p, 'utf8')
const readIf = (p) => fs.existsSync(p) ? read(p) : ''
const stripComments = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*(?:\/\/|#).*$/gm, '')

let pass = 0
let fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) }
  else { fail++; console.log('  ❌ ' + msg) }
}

const page = read(path.join(ROOT, 'src/pages/funds/FundsDoc.vue'))
const src = stripComments(page)
const api = read(path.join(ROOT, 'src/api/funds.js'))
const beRoot = path.join(ROOT, '..', '..', 'hergent-erp', 'server')
const be = readIf(path.join(beRoot, 'receipts_db.py'))
const routes = readIf(path.join(beRoot, 'routers', 'funds.py'))
const server = readIf(path.join(beRoot, 'server.py'))

console.log('\n── A. 收款专用接口与路由 ──')
ok(api.includes("receipts: (params) => api(`/api/funds/receipts${qs(params)}`)"), 'fundsApi.receipts 使用专用列表接口')
ok(api.includes("receipt: (id) => api(`/api/funds/receipts/${id}`)"), 'fundsApi.receipt 使用专用详情接口')
const dedicatedCall = (s) => /isReceipt\.value\s*\?\s*fundsApi\.receipts\(params\)\s*:\s*fundsApi\.docs/.test(s)
ok(dedicatedCall(src), '仅收款页切换专用列表，其它类型保留通用接口')
ok(/isReceipt\.value\s*\?\s*await fundsApi\.receipt\(d\.id\)\s*:\s*await fundsApi\.doc\(d\.id\)/.test(src), '详情同样按单据类型分流')
ok(!dedicatedCall(src.replace('fundsApi.receipts(params)', 'fundsApi.docs(params)')), '坏样本自证：撤掉专用列表接口会被判据捕获')

console.log('\n── B. 状态页签与新旧隔离 ──')
ok(/import StatusTabs/.test(src) && /<StatusTabs v-if="isReceipt"/.test(src), '收款页接入共享 StatusTabs')
for (const k of ['all', 'draft', 'pending', 'approved', 'handing_over', 'completed', 'legacy_draft', 'legacy_posted', 'void']) {
  ok(new RegExp(`value: '${k}'`).test(src), `状态页签包含 ${k}`)
}
ok(/summary\.value\.status_counts/.test(src), '页签计数来自服务端 status_counts')
ok(/function pickReceiptTab[\s\S]*?f\.status = v[\s\S]*?load\(\)/.test(src), '切页签会更新筛选并重新请求')
ok(receiptStatusText({ workflow_version: 0, status: '已审核' }) === '历史已入账', '历史已审核显示历史已入账')
ok(receiptStatusText({ workflow_version: 0, status: 'draft' }) === '历史草稿', '历史草稿不混入新草稿文案')
ok(receiptStatusText({ workflow_version: 0, status: '已作废' }) === '已作废', '历史作废仍显示已作废')
ok(receiptStatusText({ workflow_version: 1, status: 'pending' }) === '待审核', '新流程待审核文案正确')
ok(receiptStatusText({ workflow_version: 1, status: 'approved' }) === '待交款', '新流程已审核显示待交款')
ok(receiptStatusText({ workflow_version: 1, status: 'completed', reversed_receipt_id: 88 }) === '已红冲', '完成后红冲保留原单并显示已红冲')
ok(receiptStatusTag({ workflow_version: 1, status: 'completed' }) === 'ok', '新流程完成态使用成功标识')

console.log('\n── C. 金额列、服务端合计与分页 ──')
for (const label of ['实收', '预收抵扣', '折让', '本次结款', '未分摊', '交款账户']) {
  ok(src.includes(`<th class="num">${label}</th>`) || src.includes(`<th>${label}</th>`), `收款列表含真实列：${label}`)
}
ok(/function moneyOrDash[\s\S]*?v === undefined[\s\S]*?v === null[\s\S]*?v === ''/.test(src), '金额空值统一显示 —，不冒充 0')
for (const key of ['amount', 'prepay_amount', 'discount_amount', 'allocated_amount', 'unapplied_amount']) {
  ok(src.includes(`moneyOrDash(summary.${key})`), `表尾读取服务端 ${key}`)
}
ok(/<PsiPager[\s\S]*?:total="total"/.test(src), '保留服务端分页器')
ok(/total\.value = Number\(dl\.total/.test(src), '分页总数来自服务端 total')

console.log('\n── D. 只读边界与详情 ──')
const receiptTable = src.slice(src.indexOf('v-else-if="isReceipt"'), src.indexOf('<div v-else class="table-wrap freeze-list">'))
ok(receiptTable.includes('查看'), '收款列表保留查看')
ok(!/doPost|doVoid|openCreate/.test(receiptTable), '收款列表不调用旧过账、作废或新建')
ok(/<button v-if="!isReceipt \|\| receiptCapabilities.create"[\s\S]*?@click="openCreate"/.test(src), 'D-2 后新建按钮按服务端能力显示')
ok(/function openCreate\(\) \{\s*if \(isReceipt\.value\) \{\s*if \(receiptCapabilities\.value\.create\) router\.push\('\/funds\/receipt\/new'\)/.test(src), '收款新建只进入独立创建页，不调用旧接口')
// D-2 收尾复扫：草稿状态必须复用 isDraft() 归一化，不能退回直接比较英文 key。
ok(/function canEditReceipt[\s\S]*?workflow_version[\s\S]*?isDraft\(d\)[\s\S]*?receiptCapabilities\.value\.create/.test(src), '仅新流程草稿且有能力时显示编辑')
ok(/async function doPost\(d\) \{\s*if \(isReceipt\.value\) return/.test(src), '旧过账函数拒绝收款调用')
ok(/async function doVoid\(d\) \{\s*if \(isReceipt\.value\) return/.test(src), '旧作废函数拒绝收款调用')
for (const key of ['detail.allocs', 'detail.prepay_usages', 'detail.events', 'detail.handover_completed_at']) {
  ok(src.includes(key), `详情展示 ${key}`)
}
ok(/v-if="!isReceipt && isDraft\(detail\)"[^>]*@click="doPost\(detail\); showDetail = false"/.test(src), '详情弹窗不向收款单提供旧过账动作')

console.log('\n── E. 后端事实（本地后端存在时才校验）──')
if (be && routes && server) {
  const py = be.replace(/^\s*#.*$/gm, '')
  const rt = stripComments(routes)
  ok(/def receipt_list/.test(py) && /def receipt_summary/.test(py), '后端有专用列表与合计')
  ok(/def _where[\s\S]*?def receipt_list/.test(py), '列表与合计共享 _where 构造')
  ok(/date\(d\.bill_date\)>=date\(\?\)/.test(py) && /date\(d\.bill_date\)<=date\(\?\)/.test(py), '日期筛选使用 date()')
  ok(/CREATE UNIQUE INDEX IF NOT EXISTS idx_receipt_handovers_doc/.test(py), '交款记录一单一条，防止合计翻倍')
  const getBody = py.slice(py.indexOf('def receipt_get'), py.length)
  ok(/_type_clause\('d\.doc_type', 'receipt'\)/.test(getBody), '详情接口限制只能读收款单')
  ok(rt.includes('@funds_router.get("/receipts")') && rt.includes('receipt_db.receipt_page'), '只读列表路由已挂载')
  ok(rt.includes('@funds_router.get("/receipts/{receipt_id}")') && rt.includes('receipt_db.receipt_get'), '只读详情路由已挂载')
  ok(!/receipt_db\.init_receipt_db/.test(rt), '只读路由不隐式执行收款 DDL')
  ok(server.includes('"/api/funds": "funds"'), '新接口由既有 /api/funds → funds 权限映射覆盖')
} else {
  console.log('  ⚠️ 本地后端源码不可用，E 组未执行（不冒充通过）')
}

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail === 0 ? 0 : 1)
