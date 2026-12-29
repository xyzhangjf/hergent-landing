/* D-2 收款创建/编辑隔离浏览器验收；只允许 localhost，全部 API 本地模拟。 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.argv[2] || 'http://127.0.0.1:5173'
const OUT = path.resolve(process.argv[3] || 'test-results/receipt-edit-d2')
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) throw new Error('只允许本地隔离地址')
fs.mkdirSync(OUT, { recursive: true })
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const launchOpts = { headless: true, args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'] }
if (fs.existsSync(CHROME)) launchOpts.executablePath = CHROME

const receipt = {
  id: 501, doc_no: 'SK-20261229-001', doc_type: 'receipt', bill_date: '2026-12-29',
  received_date: '2026-12-29', transaction_no: 'TX-D2', party_id: 101, party_name: 'D2隔离客户',
  operator: 'D2隔离验收', amount: 1000, prepay_amount: 200, discount_amount: 100,
  allocated_amount: 1000, unapplied_amount: 300, status: 'draft', workflow_version: 1,
  version: 1, reversed_receipt_id: 0, handover_account_id: 1, handover_account: '隔离银行',
  handover_status: 'not_started', handover_completed_at: null, remark: '浏览器创建',
}
const allocs = [
  { id: 1, receivable_id: 201, cash_amount: 500, prepay_amount: 200, discount_amount: 100, allocated_amount: 800, outstanding_before: 800, outstanding_after: 0 },
  { id: 2, receivable_id: 202, cash_amount: 200, prepay_amount: 0, discount_amount: 0, allocated_amount: 200, outstanding_before: 500, outstanding_after: 300 },
]
const prepayUsages = [{ id: 1, alloc_id: 1, prepayment_id: 301, amount: 200 }]
const writes = []
const result = { base: BASE, isolated: true, checks: [], writes, dialogs: [], pageErrors: [], consoleErrors: [], screenshots: {} }
const check = (name, ok, evidence) => {
  result.checks.push({ name, ok: !!ok, evidence })
  if (!ok) throw new Error(name + '：' + JSON.stringify(evidence))
}
const browser = await chromium.launch(launchOpts)
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } })
await context.addCookies([{ name: 'hergent_auth', value: '1', url: BASE }, { name: 'hergent_tenant', value: '9997', url: BASE }])
const page = await context.newPage()
await page.addInitScript(() => {
  localStorage.setItem('hergent_v2_tenant', '9997')
  localStorage.setItem('hergent_v2_user', JSON.stringify({ username: 'd2-mock', display_name: 'D2隔离验收', role: 'boss' }))
})
page.on('pageerror', e => result.pageErrors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') result.consoleErrors.push(m.text()) })
await page.route('**/api/**', async route => {
  const req = route.request()
  const u = new URL(req.url())
  const p = u.pathname
  if (!p.startsWith('/api/')) return route.continue()
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body) })
  if (p === '/api/auth/permissions') return json({ success: true, permissions: ['*'], permissions_detail: { '*': ['*'] }, user: { username: 'd2-mock', display_name: 'D2隔离验收', role: 'boss', roles: ['boss'] }, plan: 'pro', capabilities: {}, perms_rev: 'd2', custom_roles: [] })
  if (p === '/api/auth/perms-rev') return json({ success: true, perms_rev: 'd2' })
  if (p === '/api/auth/me') return json({ success: true, user: { username: 'd2-mock', role: 'boss' } })
  if (p === '/api/contacts') return json({ success: true, items: [{ id: 101, name: 'D2隔离客户', code: 'D2-101', type: 'customer', is_active: 1 }] })
  if (p === '/api/funds/accounts') return json({ success: true, items: [{ id: 1, name: '隔离银行', type: '银行' }] })
  if (p === '/api/funds/receipts/capabilities') return json({ success: true, capabilities: { create: true, approve: true, handover: true, void: true } })
  if (p === '/api/funds/receipts/available-receivables') return json({ success: true, items: [
    { receivable_id: 201, amount: 800, paid_amount: 0, outstanding: 800, due_date: '2026-12-30' },
    { receivable_id: 202, amount: 500, paid_amount: 0, outstanding: 500, due_date: '2026-12-31' },
  ] })
  if (p === '/api/funds/receipts/available-prepayments') return json({ success: true, items: [
    { prepayment_id: 301, amount: 300, used_amount: 0, available: 300, doc_no: 'YS-D2-001' },
  ] })
  if (p === '/api/funds/receipts' && req.method() === 'GET') return json({
    success: true, items: [receipt], total: 1,
    summary: { count: 1, amount: receipt.amount, prepay_amount: receipt.prepay_amount, discount_amount: receipt.discount_amount, allocated_amount: receipt.allocated_amount, unapplied_amount: receipt.unapplied_amount, status_counts: { all: { count: 1 }, draft: { count: 1 } } },
  })
  if (p === '/api/funds/receipts' && req.method() === 'POST') {
    const body = req.postDataJSON()
    writes.push({ method: 'POST', path: p, body })
    Object.assign(receipt, { amount: Number(body.amount), remark: body.remark, transaction_no: body.transaction_no })
    return json({ success: true, id: 501, doc_no: receipt.doc_no, version: 1 })
  }
  if (p === '/api/funds/receipts/501' && req.method() === 'GET') return json({ success: true, ...receipt, allocs, prepay_usages: prepayUsages, events: [{ id: 1, action: 'create', actor_name: 'D2隔离验收', created_at: '2026-12-29 10:00:00' }], handover: { account_id: 1, account_name: '隔离银行', status: 'not_started' } })
  if (p === '/api/funds/receipts/501' && req.method() === 'PUT') {
    const body = req.postDataJSON()
    writes.push({ method: 'PUT', path: p, body })
    Object.assign(receipt, { amount: Number(body.amount), remark: body.remark, version: 2 })
    return json({ success: true, id: 501, doc_no: receipt.doc_no, version: 2 })
  }
  if (p === '/api/ai/sessions') return json({ success: true, sessions: [] })
  if (p === '/api/ai/roles') return json({ success: true, roles: [] })
  return json({ success: true, items: [], sessions: [], roles: [] })
})

try {
  await page.goto(BASE + '/#/funds/receipt/new', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '新建收款单', exact: true }).waitFor()
  check('五段表单真实渲染', await page.locator('.re-section').count() === 5, await page.locator('.re-section-hd b').allTextContents())
  check('没有提交审核假入口', !(await page.locator('button:visible').allTextContents()).some(t => t.includes('提交审核')), true)
  await page.locator('.ipn-cust-input').fill('D2')
  await page.locator('.ipn-cust-list li').first().click()
  await page.getByRole('button', { name: /期初应收 #201/ }).waitFor()
  await page.locator('.re-money input').fill('1.001')
  await page.locator('.re-actions').getByRole('button', { name: '保存草稿' }).click()
  check('三位小数在前端明确拦截', (await page.locator('.re-error').innerText()).includes('最多两位小数'), await page.locator('.re-error').innerText())
  check('前端校验失败没有发写请求', writes.length === 0, writes)
  check('客户带出两笔期初应收和独立预收', await page.getByRole('button', { name: /期初应收 #/ }).count() === 2 && (await page.locator('.re-section').nth(2).innerText()).includes('期初应收'), true)
  await page.getByRole('button', { name: /期初应收 #201/ }).click()
  await page.getByRole('button', { name: /期初应收 #202/ }).click()
  const rows = page.locator('.re-alloc')
  await page.locator('.re-money input').fill('1000.00')
  const inputs0 = rows.nth(0).locator('.re-tbl tbody input')
  await inputs0.nth(0).fill('500.00'); await inputs0.nth(1).fill('200.00'); await inputs0.nth(2).fill('100.00')
  const inputs1 = rows.nth(1).locator('.re-tbl tbody input')
  await inputs1.nth(0).fill('200.00'); await inputs1.nth(1).fill('0'); await inputs1.nth(2).fill('0')
  await rows.nth(0).locator('.re-add-source select').selectOption('301')
  await rows.nth(0).getByRole('button', { name: '添加来源' }).click()
  await rows.nth(0).locator('.re-usage-row input').fill('200.00')
  await page.locator('input[placeholder="选填"]').fill('TX-D2')
  const totalText = await page.locator('.re-total').innerText()
  check('签收公式在页面实时计算', ['¥1,000.00', '¥200.00', '¥100.00', '¥300.00'].every(t => totalText.includes(t)), totalText)
  result.screenshots.create = path.join(OUT, 'receipt-create.png')
  await page.screenshot({ path: result.screenshots.create, fullPage: true })
  await page.locator('.re-actions').getByRole('button', { name: '保存草稿' }).click()
  await page.waitForURL(u => u.hash === '#/funds/receipt')
  check('创建只调用专用 POST', writes.length === 1 && writes[0].method === 'POST' && writes[0].path === '/api/funds/receipts', writes)
  const created = writes[0].body
  check('创建载荷带幂等键和有效客户账户', !!created.client_request_id && created.customer_id === 101 && created.account_id === 1, created)
  check('创建载荷完全匹配签收示例', created.amount === '1000.00' && created.allocs[0].cash_amount === '500.00' && created.allocs[0].prepay_amount === '200.00' && created.allocs[0].discount_amount === '100.00' && created.allocs[1].cash_amount === '200.00', created.allocs)
  check('预收来源逐笔进入载荷', created.allocs[0].prepay_usages.length === 1 && created.allocs[0].prepay_usages[0].prepayment_id === 301 && created.allocs[0].prepay_usages[0].amount === '200.00', created.allocs[0].prepay_usages)
  await page.locator('.fd-receipt-tbl').waitFor()
  check('新流程草稿显示编辑入口', await page.locator('.fd-receipt-tbl').getByRole('button', { name: '编辑' }).count() === 1, true)
  await page.locator('.fd-receipt-tbl').getByRole('button', { name: '编辑' }).click()
  await page.getByRole('heading', { name: '编辑收款草稿', exact: true }).waitFor()
  await page.locator('.re-alloc').first().waitFor()
  check('编辑回填实收和两条分配', await page.locator('.re-money input').inputValue() === '1000.00' && await page.locator('.re-alloc').count() === 2, true)
  check('编辑回填预收来源', await page.locator('.re-usage-row input').inputValue() === '200.00', true)
  result.screenshots.edit = path.join(OUT, 'receipt-edit.png')
  await page.screenshot({ path: result.screenshots.edit, fullPage: true })
  await page.locator('.re-money input').fill('900.00')
  await page.locator('textarea').fill('浏览器编辑')
  await page.locator('.re-actions').getByRole('button', { name: '保存草稿' }).click()
  await page.waitForURL(u => u.hash === '#/funds/receipt')
  check('编辑只调用专用 PUT', writes.length === 2 && writes[1].method === 'PUT' && writes[1].path === '/api/funds/receipts/501', writes)
  check('编辑载荷带乐观锁版本和独立幂等键', writes[1].body.version === 1 && writes[1].body.amount === '900.00' && !!writes[1].body.client_request_id && writes[1].body.client_request_id !== created.client_request_id, writes[1].body)

  await page.goto(BASE + '/#/funds/receipt/new', { waitUntil: 'networkidle' })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '新建收款单', exact: true }).waitFor()
  await page.locator('.re-money input').fill('1')
  result.typedAmount = await page.locator('.re-money input').inputValue()
  await page.waitForTimeout(300)
  result.dirtyAfterEdit = await page.locator('.re-page').getAttribute('data-dirty')
  result.amountAfterEdit = await page.locator('.re-money input').inputValue()
  check('修改后页面进入未保存状态', result.dirtyAfterEdit === '1', { typed: result.typedAmount, amount: result.amountAfterEdit, dirty: result.dirtyAfterEdit })
  page.once('dialog', async d => { result.dialogs.push({ type: d.type(), message: d.message(), action: 'dismiss' }); await d.dismiss() })
  await page.getByRole('button', { name: '返回列表' }).click()
  await page.waitForTimeout(600)
  check('取消离开时留在未保存页面', page.url().includes('#/funds/receipt/new'), { url: page.url(), dialogs: result.dialogs })
  page.once('dialog', async d => { result.dialogs.push({ type: d.type(), message: d.message(), action: 'accept' }); await d.accept() })
  await page.getByRole('button', { name: '返回列表' }).click()
  await page.waitForURL(u => u.hash === '#/funds/receipt')
  check('确认后可以离开未保存页面', page.url().includes('#/funds/receipt'), page.url())
  check('全程仅有创建和编辑两次写请求', writes.length === 2, writes)
  check('没有 Vue 运行时异常', result.pageErrors.length === 0, result.pageErrors)
  check('没有浏览器 console error', result.consoleErrors.length === 0, result.consoleErrors)
  result.ok = true
} catch (e) {
  result.ok = false
  result.error = String(e && e.stack || e)
  try { await page.screenshot({ path: path.join(OUT, 'failure.png'), fullPage: true }) } catch {}
  process.exitCode = 1
} finally {
  fs.writeFileSync(path.join(OUT, 'receipt-edit-d2.browser.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify({ ok: result.ok, checks: result.checks.length, passed: result.checks.filter(c => c.ok).length, writes: writes.length, pageErrors: result.pageErrors, consoleErrors: result.consoleErrors, error: result.error || null, evidence: path.join(OUT, 'receipt-edit-d2.browser.json') }, null, 2))
  await browser.close()
}
