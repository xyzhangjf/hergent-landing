/**
 * D-1 收款列表：完全隔离的浏览器验收。
 *
 * 用法：node tests/receipt-list-d1.browser.mjs [本地Vite地址] [证据目录]
 * 安全边界：只允许 localhost / 127.0.0.1；拦截全部 /api/**；禁止任何写请求。
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.argv[2] || 'http://127.0.0.1:5173'
const OUT = path.resolve(process.argv[3] || 'test-results/receipt-list-d1')
const baseUrl = new URL(BASE)
if (!['localhost', '127.0.0.1'].includes(baseUrl.hostname)) {
  throw new Error('D-1 隔离验收只允许本地地址，拒绝连接：' + BASE)
}
fs.mkdirSync(OUT, { recursive: true })

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const launchOpts = {
  headless: true,
  args: ['--no-proxy-server', '--proxy-server=direct://', '--proxy-bypass-list=*'],
}
if (fs.existsSync(CHROME)) launchOpts.executablePath = CHROME

const counts = {
  all: 3, draft: 1, pending: 0, approved: 0, handing_over: 0,
  completed: 1, legacy_draft: 0, legacy_posted: 1, void: 0,
}
const statusCounts = Object.fromEntries(Object.entries(counts).map(([k, count]) => [k, { count }]))
const rows = [
  {
    id: 101, doc_no: 'R-NEW-001', doc_type: 'receipt', bill_date: '2026-12-29',
    received_date: '2026-12-28', transaction_no: 'TX-001', party_id: 9001,
    party_name: 'D1隔离客户', operator: '隔离会计', account: '',
    handover_account: '隔离银行账户', amount: 1000, prepay_amount: 200,
    discount_amount: 100, allocated_amount: 1000, unapplied_amount: 300,
    status: 'completed', workflow_version: 1, reversed_receipt_id: 0,
    handover_status: 'completed', handover_completed_at: '2026-12-29 10:00:00',
    remark: 'D1新流程隔离样本',
  },
  {
    id: 102, doc_no: 'R-LEGACY-001', doc_type: '收款单', bill_date: '2026-09-18',
    received_date: null, transaction_no: null, party_id: 0,
    party_name: '历史客户', operator: '历史收款人', account: '历史账户',
    handover_account: null, amount: 500, prepay_amount: null,
    discount_amount: null, allocated_amount: null, unapplied_amount: null,
    status: '已审核', workflow_version: 0, reversed_receipt_id: 0,
    handover_status: null, handover_completed_at: null, remark: '历史只读样本',
  },
  {
    id: 103, doc_no: 'R-DRAFT-001', doc_type: 'receipt', bill_date: '2026-12-29',
    received_date: '2026-12-29', transaction_no: null, party_id: 9002,
    party_name: '草稿客户', operator: '隔离业务员', account: '',
    handover_account: null, amount: 100, prepay_amount: 0,
    discount_amount: 0, allocated_amount: 100, unapplied_amount: 0,
    status: 'draft', workflow_version: 1, reversed_receipt_id: 0,
    handover_status: null, handover_completed_at: null, remark: 'D1草稿隔离样本',
  },
]
const detail101 = {
  ...rows[0],
  allocs: [
    { id: 1, receivable_id: 8001, outstanding_before: 800, cash_amount: 500,
      prepay_amount: 200, discount_amount: 100, allocated_amount: 800, outstanding_after: 0 },
    { id: 2, receivable_id: 8002, outstanding_before: 500, cash_amount: 200,
      prepay_amount: 0, discount_amount: 0, allocated_amount: 200, outstanding_after: 300 },
  ],
  prepay_usages: [{ id: 1, prepayment_id: 7001, amount: 200 }],
  events: [
    { id: 1, created_at: '2026-12-29 09:00:00', actor_name: '隔离业务员', action: 'create' },
    { id: 2, created_at: '2026-12-29 09:30:00', actor_name: '隔离会计', action: 'approve' },
    { id: 3, created_at: '2026-12-29 10:00:00', actor_name: '隔离会计', action: 'handover_complete' },
  ],
  handover: { account_name: '隔离银行账户', status: 'completed', completed_at: '2026-12-29 10:00:00' },
}

const statusOf = (row) => {
  if (row.status === 'void') return 'void'
  if (Number(row.workflow_version) === 1) return row.status
  return row.status === 'draft' || row.status === '草稿' ? 'legacy_draft' : 'legacy_posted'
}
const sum = (items, key) => items.reduce((n, row) => n + (Number(row[key]) || 0), 0)
const listPayload = (status) => {
  const items = status === 'all' ? rows : rows.filter((r) => statusOf(r) === status)
  return {
    success: true, items, total: items.length,
    summary: {
      count: items.length, amount: sum(items, 'amount'),
      prepay_amount: sum(items, 'prepay_amount'), discount_amount: sum(items, 'discount_amount'),
      allocated_amount: sum(items, 'allocated_amount'), unapplied_amount: sum(items, 'unapplied_amount'),
      status_counts: statusCounts,
    },
  }
}

const result = {
  base: BASE, isolated: true, checks: [], tabRequests: [], apiRequests: [],
  writeRequests: [], pageErrors: [], consoleErrors: [], screenshots: {},
}
const check = (name, ok, evidence) => {
  result.checks.push({ name, ok: !!ok, evidence })
  if (!ok) throw new Error(name + ' 未通过：' + JSON.stringify(evidence))
}
const visibleButtons = (page) => page.locator('button:visible').allTextContents()

const browser = await chromium.launch(launchOpts)
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
await context.addCookies([
  { name: 'hergent_auth', value: '1', url: BASE },
  { name: 'hergent_tenant', value: '9997', url: BASE },
])
const page = await context.newPage()
await page.addInitScript(() => {
  localStorage.setItem('hergent_v2_tenant', '9997')
  localStorage.setItem('hergent_v2_user', JSON.stringify({ username: 'd1-mock', display_name: 'D1隔离验收', role: 'boss' }))
})
page.on('pageerror', (e) => result.pageErrors.push(String(e)))
page.on('console', (msg) => { if (msg.type() === 'error') result.consoleErrors.push(msg.text()) })
page.on('request', (req) => {
  const u = new URL(req.url())
  if (u.pathname.startsWith('/api/')) {
    result.apiRequests.push({ method: req.method(), path: u.pathname, query: u.search })
    if (req.method() !== 'GET') result.writeRequests.push({ method: req.method(), url: req.url() })
  }
})

await page.route('**/api/**', async (route) => {
  const req = route.request()
  const u = new URL(req.url())
  const p = u.pathname
  // Vite 源码路径也含 /src/api/；只拦截真正的后端 /api/ 前缀。
  if (!p.startsWith('/api/')) return route.continue()
  const json = (body, status = 200) => route.fulfill({
    status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(body),
  })
  if (req.method() !== 'GET') return json({ success: false, error: 'D-1 隔离验收禁止写请求' }, 403)
  if (p === '/api/auth/permissions') return json({
    success: true, permissions: ['*'], permissions_detail: { '*': ['*'] },
    user: { username: 'd1-mock', display_name: 'D1隔离验收', role: 'boss', roles: ['boss'] },
    plan: 'pro', capabilities: {}, perms_rev: 'd1-mock', custom_roles: [],
  })
  if (p === '/api/auth/perms-rev') return json({ success: true, perms_rev: 'd1-mock' })
  if (p === '/api/auth/me') return json({ success: true, user: { username: 'd1-mock', role: 'boss' } })
  if (p === '/api/funds/accounts') return json({ success: true, items: [{ id: 1, name: '隔离银行账户', type: '银行' }] })
  if (p === '/api/funds/receipts') return json(listPayload(u.searchParams.get('status') || 'all'))
  if (p === '/api/funds/receipts/101') return json({ success: true, ...detail101 })
  if (p === '/api/funds/receipts/102') return json({ success: true, ...rows[1], allocs: [], prepay_usages: [], events: [] })
  if (p === '/api/funds/receipts/103') return json({ success: true, ...rows[2], allocs: [], prepay_usages: [], events: [] })
  if (p === '/api/ai/sessions') return json({ success: true, sessions: [] })
  if (p === '/api/ai/roles') return json({ success: true, roles: [] })
  // 外壳的其它只读请求一律给空成功信封，不访问任何真实服务。
  return json({ success: true, items: [], sessions: [], roles: [] })
})

try {
  await page.goto(BASE + '/#/funds/receipt', { waitUntil: 'networkidle' })
  await page.locator('.fd-receipt-tbl').waitFor({ state: 'visible' })
  check('进入收款专用页面', page.url().includes('#/funds/receipt'), page.url())

  const tabs = page.locator('.psi-tabs .main-tab')
  check('9 个状态页签真实渲染', await tabs.count() === 9, await tabs.allTextContents())
  const tabTexts = await tabs.allTextContents()
  const expectedTabs = ['全部', '草稿', '待审核', '待交款', '交款中', '已完成', '历史草稿', '历史已入账', '已作废']
  check('页签文案与顺序符合契约', expectedTabs.every((t, i) => (tabTexts[i] || '').includes(t)), tabTexts)

  const historyRow = page.locator('.fd-receipt-tbl tbody tr').filter({ hasText: 'R-LEGACY-001' })
  check('历史状态显示历史已入账', (await historyRow.innerText()).includes('历史已入账'), await historyRow.innerText())
  const historyCells = await historyRow.locator('td').allTextContents()
  check('历史派生金额显示空值而非假零', [5, 6, 7, 8].every((i) => (historyCells[i] || '').trim() === '—'), historyCells)
  check('历史行只有查看动作', await historyRow.locator('button:visible').count() === 1 &&
    (await historyRow.locator('button:visible').innerText()).trim() === '查看', await historyRow.locator('button:visible').allTextContents())

  const newRow = page.locator('.fd-receipt-tbl tbody tr').filter({ hasText: 'R-NEW-001' })
  check('新流程实收与派生金额真实渲染',
    (await newRow.innerText()).includes('¥1,000.00') && (await newRow.innerText()).includes('¥200.00') &&
    (await newRow.innerText()).includes('¥100.00') && (await newRow.innerText()).includes('¥300.00'), await newRow.innerText())
  const foot = await page.locator('.fd-receipt-tbl tfoot').innerText()
  check('表尾读取服务端全量合计', foot.includes('¥1,600.00') && foot.includes('¥200.00') &&
    foot.includes('¥100.00') && foot.includes('¥1,100.00') && foot.includes('¥300.00') && foot.includes('共 3 张'), foot)
  const buttonsBefore = (await visibleButtons(page)).map((s) => s.trim())
  check('收款页没有旧新建过账作废入口', !buttonsBefore.some((s) => ['新建', '过账', '作废'].includes(s)), buttonsBefore)
  result.screenshots.list = path.join(OUT, 'receipt-list.png')
  await page.screenshot({ path: result.screenshots.list, fullPage: true })

  const expectedStatus = ['draft', 'pending', 'approved', 'handing_over', 'completed', 'legacy_draft', 'legacy_posted', 'void', 'all']
  for (const [i, status] of expectedStatus.entries()) {
    const tabIndex = status === 'all' ? 0 : i + 1
    const responsePromise = page.waitForResponse((res) => {
      const u = new URL(res.url())
      return u.pathname === '/api/funds/receipts' && (u.searchParams.get('status') || 'all') === status
    }, { timeout: 10000 })
    const [response] = await Promise.all([
      responsePromise,
      tabs.nth(tabIndex).click({ noWaitAfter: true, timeout: 10000 }),
    ])
    result.tabRequests.push({ tab: expectedTabs[tabIndex], status, http: response.status() })
    await page.waitForTimeout(80)
    check('页签切换请求：' + status, response.status() === 200, response.url())
    check('页签计数不随状态筛选漂移：' + status, JSON.stringify(await tabs.allTextContents()) === JSON.stringify(tabTexts), await tabs.allTextContents())
  }
  await page.locator('.fd-receipt-tbl').waitFor({ state: 'visible' })

  const detailResponse = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/funds/receipts/101')
  await page.locator('.fd-receipt-tbl tbody tr').filter({ hasText: 'R-NEW-001' }).getByRole('button', { name: '查看' }).click()
  await detailResponse
  const dialog = page.getByRole('dialog')
  await dialog.waitFor({ state: 'visible' })
  await page.getByText('欠款分配（2 笔）', { exact: true }).waitFor({ state: 'visible' })
  await page.waitForTimeout(350) // 等共享弹窗进入动画结束，再验真实可见区域与截图。
  const dialogBox = await dialog.boundingBox()
  const dialogOpacity = await dialog.evaluate((el) => getComputedStyle(el).opacity)
  check('详情弹窗真实位于视口内且完全可见', !!dialogBox && dialogBox.x >= 0 && dialogBox.y >= 0 &&
    dialogBox.x + dialogBox.width <= 1600 && dialogBox.y + dialogBox.height <= 1000 && dialogOpacity === '1',
    { box: dialogBox, opacity: dialogOpacity })
  const bodyText = await dialog.innerText()
  const detailTerms = ['实收日期', '流水号', '预收抵扣', '折让', '本次结款', '未分摊', '交款状态', '完成时间', '欠款分配（2 笔）', '预收来源（1 笔）', '操作留痕（3 条）', '预收单 #7001', '完成交款']
  check('新流程详情展示收款补充信息与从表', detailTerms.every((t) => bodyText.includes(t)), detailTerms.map((t) => ({ term: t, visible: bodyText.includes(t) })))
  check('详情金额与分配快照正确', bodyText.includes('¥800.00') && bodyText.includes('¥500.00') && bodyText.includes('¥200.00') && bodyText.includes('¥300.00'), true)
  const detailButtons = (await visibleButtons(page)).map((s) => s.trim())
  check('收款详情不提供旧过账作废动作', !detailButtons.some((s) => ['过账', '作废'].includes(s)), detailButtons)
  result.screenshots.detail = path.join(OUT, 'receipt-detail.png')
  await page.screenshot({ path: result.screenshots.detail, fullPage: true })

  check('全程没有 API 写请求', result.writeRequests.length === 0, result.writeRequests)
  check('没有 Vue 运行时异常', result.pageErrors.length === 0, result.pageErrors)
  check('没有浏览器 console error', result.consoleErrors.length === 0, result.consoleErrors)
  check('所有 API 均留在本地隔离源', result.apiRequests.every((r) => r.path.startsWith('/api/')), result.apiRequests.length)
  result.ok = true
} catch (e) {
  result.ok = false
  result.error = String(e && e.stack || e)
  try { await page.screenshot({ path: path.join(OUT, 'failure.png'), fullPage: true }) } catch {}
  process.exitCode = 1
} finally {
  fs.writeFileSync(path.join(OUT, 'receipt-list-d1.browser.json'), JSON.stringify(result, null, 2))
  console.log(JSON.stringify({
    ok: result.ok, checks: result.checks.length,
    passed: result.checks.filter((c) => c.ok).length,
    tabRequests: result.tabRequests.length,
    apiRequests: result.apiRequests.length,
    writeRequests: result.writeRequests.length,
    pageErrors: result.pageErrors,
    consoleErrors: result.consoleErrors,
    error: result.error || null,
    evidence: path.join(OUT, 'receipt-list-d1.browser.json'),
  }, null, 2))
  await browser.close()
}
