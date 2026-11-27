// v990 客户全屏编辑页 —— 离线真机探针（全接口 mock，不碰生产）
// 用法：先 python3 -m http.server 8913 --directory dist，再 node editor-fullpage-check.mjs
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:8913'
const out = []
let fails = 0
const ok = (k, v, extra = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : '')); if (!v) fails++ }

const CUSTOMER = { id: 2852, name: '测试超市', type: 'customer', tags: '冰柜投放', region: '樊城', channel: '便利店',
  boss_name: '王老板', boss_phone: '13800000000', credit_limit: 0, credit_days: 0, price_level: 'retail' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })

// 全接口 mock
await page.route('**/api/**', async (route) => {
  const u = route.request().url()
  let body = {}
  if (u.includes('/api/contacts/region-tree')) body = { items: [] }
  else if (u.includes('/api/contacts/options')) body = { regions: [], channels: [], employees: [], routes: [] }
  else if (u.includes('/api/contacts/tag-options')) body = { items: [{ name: '冰柜投放' }] }
  else if (u.includes('/api/contacts?') && u.includes('chain_only')) body = { items: [] }
  else if (u.includes('/api/contacts?') && u.includes('limit=5000')) body = { items: [CUSTOMER], total: 1 }
  else if (u.includes('/api/contacts?')) body = { items: [CUSTOMER], total: 1 }
  else if (/\/api\/contacts\/\d+\/changes$/.test(u)) body = { rows: [] }
  else if (/\/api\/contacts\/\d+\/attachments/.test(u)) body = { items: [] }
  else if (u.includes('/api/contact-approvals/count')) body = { count: 0, can_approve: true }
  else if (u.includes('/api/custom-fields/values')) body = { items: [] }
  else if (u.includes('/api/datasources')) body = { connected: false }
  else if (u.includes('/api/auth/me')) body = { user: { role: 'boss', roles: ['data', 'crm', 'sales', 'stock', 'hr'] } }
  else if (u.includes('/api/auth/permissions')) body = { permissions: ['data', 'crm', 'sales', 'stock', 'hr', 'dashboard'], user: { role: 'boss', roles: ['data', 'crm', 'sales', 'stock', 'hr'] }, custom_roles: [], plan: 'pro', capabilities: {} }
  else if (u.includes('/api/perms')) body = { modules: ['data', 'crm', 'sales', 'stock', 'hr'], role: 'boss', custom_roles: [] }
  else body = {}
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
})

// 1. 列表页 -> 点编辑 -> 应跳到全屏路由
await page.goto(`${BASE}/#/archive/customers`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl', { timeout: 15000 })
await page.waitForTimeout(400)
const editBtn = page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true })
ok('列表页有编辑按钮', await editBtn.count() > 0)
if (await editBtn.count()) {
  await editBtn.click()
  await page.waitForTimeout(600)
  ok('点编辑跳到全屏路由', /\/archive\/customers\/\d+\/edit/.test(page.url()), page.url())
}

// 2. 全屏编辑页结构
const shell = page.locator('.aes-page')
ok('全屏编辑壳已挂载', await shell.count() === 1)
ok('5 组页签渲染', await page.locator('.aes-tab').count() === 5, '实际 ' + await page.locator('.aes-tab').count())
const tabTexts = await page.locator('.aes-tab').allTextContents()
ok('页签文案正确', tabTexts.join('|').includes('基本信息') && tabTexts.join('|').includes('结算关系'), tabTexts.join('|'))
ok('3 列网格', await page.locator('.cas-form-3').count() > 0)
ok('3 列网格 CSS 生效', await page.locator('.cas-form-3').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length === 3))
ok('底部固定栏存在', await page.locator('.aes-ft').count() === 1)
ok('返回列表按钮存在', await page.locator('.aes-back').count() === 1)
ok('字段格子渲染', await page.locator('.aes-page .cas-f').count() > 0, '实际 ' + await page.locator('.aes-page .cas-f').count())

// 3. 页签切换
await page.locator('.aes-tab', { hasText: '结算关系' }).click()
await page.waitForTimeout(200)
ok('切到结算关系页签', await page.locator('.aes-tab.on').textContent() === '结算关系')

// 4. 点返回 -> 回列表
await page.locator('.aes-back').click()
await page.waitForTimeout(500)
ok('返回列表路由', /#\/archive\/customers$/.test(page.url()), page.url())

// 5. 深链直达编辑页（模拟刷新/书签）
await page.goto(`${BASE}/#/archive/customers/2852/edit`, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(900)
ok('深链编辑页挂载', await page.locator('.aes-page').count() === 1)
ok('深链按 id 填了客户名', (await page.locator('.aes-page input').first().inputValue()) === '测试超市')

ok('无 JS 错误', errs.length === 0, errs.slice(0, 3).join(' | '))

console.log(out.join('\n'))
console.log(`\n结果：${out.length - fails} 通过 / ${fails} 失败`)
await browser.close()
process.exit(fails ? 1 : 0)
