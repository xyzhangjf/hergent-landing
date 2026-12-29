/* D-3 收款状态动作隔离浏览器验收；只允许 localhost，全部 API 本地模拟。 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.argv[2] || 'http://127.0.0.1:5173'
const OUT = path.resolve(process.argv[3] || 'test-results/receipt-workflow-d3')
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) throw new Error('只允许本地隔离地址')
fs.mkdirSync(OUT, { recursive: true })
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const launchOpts = { headless: true, args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'] }
if (fs.existsSync(CHROME)) launchOpts.executablePath = CHROME

const baseDoc = {
  id: 601, doc_no: 'SK-D3-001', doc_type: 'receipt', bill_date: '2026-12-29',
  received_date: '2026-12-29', transaction_no: 'TX-D3', party_id: 101, party_name: 'D3隔离客户',
  operator: 'D3隔离验收', amount: 1000, prepay_amount: 200, discount_amount: 100,
  allocated_amount: 1000, unapplied_amount: 300, status: 'draft', workflow_version: 1,
  version: 1, reversed_receipt_id: 0, handover_account_id: 1, handover_account: '隔离银行',
  handover_status: 'not_started', handover_completed_at: '', remark: 'D3隔离状态机',
}
const receipt = { ...baseDoc }
const voidCandidate = { ...baseDoc, id: 602, doc_no: 'SK-D3-002', remark: '草稿作废样本' }
let reversal = null
const allocs = [
  { id: 1, receivable_id: 201, cash_amount: 500, prepay_amount: 200, discount_amount: 100, allocated_amount: 800, outstanding_before: 800, outstanding_after: 0 },
  { id: 2, receivable_id: 202, cash_amount: 200, prepay_amount: 0, discount_amount: 0, allocated_amount: 200, outstanding_before: 500, outstanding_after: 300 },
]
const prepayUsages = [{ id: 1, alloc_id: 1, prepayment_id: 301, amount: 200 }]
const eventMap = { create: 'create', submit: 'submit', withdraw: 'withdraw', reject: 'reject', approve: 'approve', handover_start: 'handover_start', handover_complete: 'handover_complete', handover_cancel: 'handover_cancel', void: 'void', reverse: 'reverse' }
const docs = { 601: receipt, 602: voidCandidate }
const eventRows = { 601: [{ id: 1, action: 'create', actor_name: 'D3隔离验收', created_at: '2026-12-29 10:00:00' }], 602: [{ id: 1, action: 'create', actor_name: 'D3隔离验收', created_at: '2026-12-29 10:00:00' }] }
const writes = []
const advanceWrites = []
const advanceDocs = []
const result = { base: BASE, isolated: true, checks: [], writes, advanceWrites, dialogs: [], pageErrors: [], consoleErrors: [], screenshots: {} }
const check = (name, ok, evidence) => {
  result.checks.push({ name, ok: !!ok, evidence })
  if (!ok) throw new Error(name + '：' + JSON.stringify(evidence))
}
const transitions = {
  submit: ['draft', 'pending'], withdraw: ['pending', 'draft'], reject: ['pending', 'draft'],
  approve: ['pending', 'approved'], handover_start: ['approved', 'handing_over'],
  handover_complete: ['handing_over', 'completed'], handover_cancel: ['handing_over', 'approved'],
}
function actionPath(action) {
  return ({ submit: 'submit', withdraw: 'withdraw', reject: 'reject', approve: 'approve',
    handover_start: 'handover/start', handover_complete: 'handover/complete',
    handover_cancel: 'handover/cancel', void: 'void', reverse: 'reverse' })[action]
}
function applyAction(doc, action, body) {
  if (action === 'reverse') {
    const id = 603
    reversal = { ...doc, id, doc_no: 'SK-D3-001-R', amount: -doc.amount,
      prepay_amount: -doc.prepay_amount, discount_amount: -doc.discount_amount,
      allocated_amount: -doc.allocated_amount, unapplied_amount: -doc.unapplied_amount,
      status: 'void', version: 1, reversed_receipt_id: doc.id, handover_status: 'completed' }
    docs[id] = reversal
    eventRows[id] = [{ id: 1, action: 'reverse', actor_name: '管理员', created_at: '2026-12-29 12:00:00' }]
    doc.reversed_receipt_id = id
  } else if (action === 'void') {
    doc.status = 'void'
  } else {
    doc.status = transitions[action][1]
  }
  doc.version += 1
  if (action === 'handover_start') doc.handover_status = 'pending'
  if (action === 'handover_complete') { doc.handover_status = 'completed'; doc.handover_completed_at = '2026-12-29 11:00:00' }
  if (action === 'handover_cancel') doc.handover_status = 'cancelled'
  if (action === 'void') doc.handover_status = 'cancelled'
  const rows = eventRows[doc.id]
  rows.push({ id: rows.length + 1, action: eventMap[action], actor_name: 'D3隔离验收', created_at: '2026-12-29 11:00:00', detail_json: JSON.stringify({ reason: body.reason || '' }) })
  return { success: true, id: doc.id, doc_no: doc.doc_no, version: doc.version, status: doc.status,
    ...(action === 'reverse' ? { reversal_id: reversal.id, reversal_doc_no: reversal.doc_no } : {}) }
}

const browser = await chromium.launch(launchOpts)
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } })
await context.addCookies([{ name: 'hergent_auth', value: '1', url: BASE }, { name: 'hergent_tenant', value: '9997', url: BASE }])
const page = await context.newPage()
await page.addInitScript(() => {
  localStorage.setItem('hergent_v2_tenant', '9997')
  localStorage.setItem('hergent_v2_user', JSON.stringify({ username: 'd3-mock', display_name: 'D3隔离验收', role: 'boss' }))
})
page.on('pageerror', e => result.pageErrors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') result.consoleErrors.push(m.text()) })
page.on('dialog', async d => {
  result.dialogs.push({ type: d.type(), message: d.message() })
  if (d.type() === 'prompt') await d.accept(d.message().includes('红冲') ? '浏览器红冲原因' : '浏览器驳回原因')
  else await d.accept()
})
await page.route('**/api/**', async route => {
  const req = route.request()
  const u = new URL(req.url())
  const p = u.pathname
  if (!p.startsWith('/api/')) return route.continue()
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) })
  if (p === '/api/auth/permissions') return json({ success: true, permissions: ['*'], permissions_detail: { '*': ['*'] }, user: { username: 'd3-mock', display_name: 'D3隔离验收', role: 'boss', roles: ['boss'] }, plan: 'pro', capabilities: {}, perms_rev: 'd3', custom_roles: [] })
  if (p === '/api/auth/perms-rev') return json({ success: true, perms_rev: 'd3' })
  if (p === '/api/auth/me') return json({ success: true, user: { username: 'd3-mock', role: 'boss' } })
  if (p === '/api/funds/accounts') return json({ success: true, items: [{ id: 1, name: '隔离银行', type: '银行' }] })
  if (p === '/api/funds/receipts/capabilities') return json({ success: true, capabilities: { create: true, approve: true, handover: true, void: true } })
  if (p === '/api/contacts') return json({ items: [{ id: 101, name: 'D3隔离客户', code: 'D3-C101' }], total: 1 })
  if (p === '/api/funds/docs' && req.method() === 'POST') {
    const body = req.postDataJSON()
    advanceWrites.push({ path: p, body })
    const d = { id: 701, doc_no: 'YS-D3-001', status: 'draft', ...body }
    advanceDocs.push(d)
    return json({ success: true, id: d.id, doc_no: d.doc_no })
  }
  if (p === '/api/funds/docs' && req.method() === 'GET') {
    return json({ success: true, items: advanceDocs, total: advanceDocs.length, summary: {
      count: advanceDocs.length, amount: 0,
      by_status: { draft: { count: advanceDocs.length, amount: 0 } },
    } })
  }
  if (p === '/api/funds/receipts' && req.method() === 'GET') {
    const items = Object.values(docs)
    const sum = key => items.reduce((total, d) => total + Number(d[key] || 0), 0)
    return json({ success: true, items, total: items.length, summary: {
      count: items.length, amount: sum('amount'), prepay_amount: sum('prepay_amount'),
      discount_amount: sum('discount_amount'), allocated_amount: sum('allocated_amount'), unapplied_amount: sum('unapplied_amount'),
      status_counts: { all: { count: items.length } },
    } })
  }
  const detailMatch = p.match(/^\/api\/funds\/receipts\/(\d+)$/)
  if (detailMatch && req.method() === 'GET') {
    const id = Number(detailMatch[1])
    const d = docs[id]
    if (!d) return json({ success: false, error: '不存在' }, 404)
    return json({ success: true, ...d, allocs, prepay_usages: prepayUsages,
      events: eventRows[id] || [], handover: { account_id: 1, account_name: '隔离银行', status: d.handover_status } })
  }
  const actionMatch = p.match(/^\/api\/funds\/receipts\/(\d+)\/(.+)$/)
  if (actionMatch && req.method() === 'POST') {
    const id = Number(actionMatch[1])
    const action = Object.keys(eventMap).find(k => k !== 'create' && actionPath(k) === actionMatch[2])
    const body = req.postDataJSON()
    writes.push({ method: 'POST', path: p, action, body })
    return json(applyAction(docs[id], action, body))
  }
  if (p === '/api/ai/sessions') return json({ success: true, sessions: [] })
  if (p === '/api/ai/roles') return json({ success: true, roles: [] })
  return json({ success: true, items: [], sessions: [], roles: [] })
})

async function openDoc(id) {
  const doc = docs[id]
  const row = page.locator('.fd-receipt-tbl tbody tr').filter({ hasText: doc.doc_no })
  await row.getByRole('button', { name: '查看', exact: true }).click()
  await page.locator('[role="dialog"]').waitFor()
  await page.getByText(doc.party_name, { exact: true }).last().waitFor()
}
async function doAction(action, statusLabel, expectedVersion) {
  const before = writes.length
  const responsePromise = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes(`/api/funds/receipts/601/${actionPath(action)}`))
  await page.locator(`[data-receipt-action="${action}"]`).click()
  await responsePromise
  await page.locator('[role="dialog"]').getByText(statusLabel, { exact: true }).waitFor()
  const write = writes[writes.length - 1]
  check(`${action} 调用专用接口并携带版本`, writes.length === before + 1 && write.body.version === expectedVersion && !!write.body.client_request_id, write)
  check(`${action} 后显示 ${statusLabel}`, docs[601].status === receipt.status && receipt.version === expectedVersion + 1, { status: receipt.status, version: receipt.version })
}

try {
  await page.goto(BASE + '/#/funds/receipt', { waitUntil: 'networkidle' })
  await page.locator('.fd-receipt-tbl').waitFor()
  check('列表显示两张新流程草稿', await page.locator('.fd-receipt-tbl tbody tr').count() === 2, true)
  await openDoc(601)
  check('草稿显示提交与作废', await page.locator('[data-receipt-action="submit"]').count() === 1 && await page.locator('[data-receipt-action="void"]').count() === 1, true)
  await doAction('submit', '待审核', 1)
  check('待审核显示审核、驳回、撤回', await page.locator('[data-receipt-action="approve"]').count() === 1 && await page.locator('[data-receipt-action="reject"]').count() === 1 && await page.locator('[data-receipt-action="withdraw"]').count() === 1, true)
  await doAction('withdraw', '草稿', 2)
  await doAction('submit', '待审核', 3)
  await doAction('reject', '草稿', 4)
  check('驳回原因随请求留痕', writes.at(-1).body.reason === '浏览器驳回原因', writes.at(-1).body)
  await doAction('submit', '待审核', 5)
  await doAction('approve', '待交款', 6)
  check('审核提示明确尚未增加账户', result.dialogs.some(d => d.message.includes('不会增加账户余额')), result.dialogs)
  await doAction('handover_start', '交款中', 7)
  await doAction('handover_cancel', '待交款', 8)
  await doAction('handover_start', '交款中', 9)
  await doAction('handover_complete', '已完成', 10)
  check('完成提示明确写流水与账户', result.dialogs.some(d => d.message.includes('写入资金流水并增加交款账户余额')), result.dialogs)
  await doAction('reverse', '已红冲', 11)
  check('红冲原因随请求留痕', writes.at(-1).body.reason === '浏览器红冲原因', writes.at(-1).body)
  check('原单红冲后不再显示红冲按钮', await page.locator('[data-receipt-action="reverse"]').count() === 0, true)
  check('操作留痕随每次动作增加', (await page.locator('.fd-items').last().innerText()).includes('红冲'), await page.locator('.fd-items').last().innerText())
  result.screenshots.reversedDetail = path.join(OUT, 'receipt-reversed-detail.png')
  await page.screenshot({ path: result.screenshots.reversedDetail, fullPage: true })
  await page.locator('[role="dialog"]').getByRole('button', { name: '关闭', exact: true }).last().click()
  await page.locator('.fd-receipt-tbl').getByText('红冲单', { exact: true }).waitFor()
  check('列表出现独立红冲单且金额为负', (await page.locator('.fd-receipt-tbl').innerText()).includes('SK-D3-001-R') && (await page.locator('.fd-receipt-tbl').innerText()).includes('-1,000.00'), await page.locator('.fd-receipt-tbl').innerText())
  await openDoc(602)
  await page.locator('[data-receipt-action="void"]').click()
  await page.locator('[role="dialog"]').getByText('已作废', { exact: true }).waitFor()
  check('草稿作废只调用专用 void', writes.at(-1).action === 'void' && writes.at(-1).path === '/api/funds/receipts/602/void', writes.at(-1))
  check('九类动作均产生真实交互请求', new Set(writes.map(w => w.action)).size === 9, [...new Set(writes.map(w => w.action))])
  check('幂等键全程唯一', new Set(writes.map(w => w.body.client_request_id)).size === writes.length, writes.map(w => w.body.client_request_id))
  check('除九个状态动作外无其它写请求', writes.length === 12 && writes.every(w => w.method === 'POST'), writes.map(w => w.path))
  check('没有 Vue 运行时异常', result.pageErrors.length === 0, result.pageErrors)
  check('没有浏览器 console error', result.consoleErrors.length === 0, result.consoleErrors)
  result.screenshots.list = path.join(OUT, 'receipt-workflow-list.png')
  await page.screenshot({ path: result.screenshots.list, fullPage: true })

  await page.goto(BASE + '/#/funds/advance-receipt', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '新建', exact: true }).click()
  const advanceDialog = page.locator('[role="dialog"]')
  await advanceDialog.getByLabel('搜索客户').fill('D3-C101')
  await advanceDialog.locator('.ipn-cust-list li').filter({ hasText: 'D3隔离客户' }).click()
  check('预收款单选择客户后保留主档 ID', await advanceDialog.getByLabel('搜索客户').inputValue() === 'D3隔离客户', true)
  await advanceDialog.getByLabel('金额', { exact: true }).fill('250.00')
  const advanceResponse = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/funds/docs'))
  await advanceDialog.getByRole('button', { name: '保存', exact: true }).click()
  await advanceResponse
  await advanceDialog.waitFor({ state: 'hidden' })
  check('预收款单提交有效客户 ID、名称和金额', advanceWrites.length === 1 && advanceWrites[0].body.party_id === 101 && advanceWrites[0].body.party_name === 'D3隔离客户' && advanceWrites[0].body.amount === 250, advanceWrites)
  check('预收款单仍走既有通用单据入口', advanceWrites[0].body.doc_type === 'advance-receipt' && advanceWrites[0].body.account === '隔离银行', advanceWrites[0])
  check('保存后列表出现独立预收草稿', (await page.locator('.tbl').innerText()).includes('YS-D3-001') && (await page.locator('.tbl').innerText()).includes('D3隔离客户'), await page.locator('.tbl').innerText())
  check('预收客户交互没有 Vue 运行时异常', result.pageErrors.length === 0, result.pageErrors)
  check('预收客户交互没有浏览器 console error', result.consoleErrors.length === 0, result.consoleErrors)
  result.screenshots.advanceReceipt = path.join(OUT, 'advance-receipt-customer.png')
  await page.screenshot({ path: result.screenshots.advanceReceipt, fullPage: true })
  result.ok = true
} catch (e) {
  result.ok = false
  result.error = String(e && e.stack || e)
  try { await page.screenshot({ path: path.join(OUT, 'failure.png'), fullPage: true }) } catch {}
  process.exitCode = 1
} finally {
  fs.writeFileSync(path.join(OUT, 'receipt-workflow-d3.browser.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify({ ok: result.ok, checks: result.checks.length, passed: result.checks.filter(c => c.ok).length, writes: writes.length, pageErrors: result.pageErrors, consoleErrors: result.consoleErrors, error: result.error || null, evidence: path.join(OUT, 'receipt-workflow-d3.browser.json') }, null, 2))
  await browser.close()
}
