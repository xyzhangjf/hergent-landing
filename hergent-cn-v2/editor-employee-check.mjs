// v990 员工全屏编辑页 —— 离线真机探针（全接口 mock）
import { chromium } from 'playwright'
const BASE = 'http://127.0.0.1:8913'
const out = []
let fails = 0
const ok = (k, v, e = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (e ? ' ｜ ' + e : '')); if (!v) fails++ }
const mark = (s) => process.stderr.write('[step] ' + s + '\n')
// 看门狗：任何 await 卡死都能在 40s 内拿到已跑到的结果，不留挂起进程
const wd = setTimeout(() => {
  console.log(out.join('\n'))
  console.log('\n结果：' + (out.length - fails) + ' 通过 / ' + fails + ' 失败（看门狗超时）')
  process.exit(fails ? 1 : 0)
}, 40000)
wd.unref()

const EMP = {
  id: 7, name: '张三', employee_no: 'E007', position: '销售', hire_date: '2026-01-01',
  id_card: '', bank_name: '', bank_account: '', has_account: 0, account_user_id: 0,
  is_active: 1, base_salary: 0,
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errs = []
async function mkPage () {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } })
  await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])
  const p = await ctx.newPage()
  p.on('pageerror', e => errs.push(String(e)))
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })
  await p.route('**/api/**', r => {
    const u = r.request().url()
    let body = {}
    if (u.includes('/api/auth/me')) body = { user: { role: 'boss', roles: ['data', 'crm', 'stock', 'hr'] } }
    else if (u.includes('/api/auth/permissions')) body = { permissions: ['data', 'crm', 'stock', 'sales', 'hr', 'dashboard'], user: { role: 'boss' }, custom_roles: [] }
    else if (u.includes('/api/employees?') || u.includes('/api/employees/active')) body = [EMP]
    else if (u.includes('/api/roles') || u.includes('/api/custom-roles')) body = { items: [], roles: [] }
    else if (u.includes('/api/external-users') || u.includes('/api/ext-accounts')) body = { items: [] }
    else if (u.includes('/api/handler-depts') || u.includes('/api/users/departments')) body = { items: [] }
    else body = { items: [], total: 0 }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  return p
}

// A. 深链编辑 /archive/employees/:id/edit
mark('A start')
{
  const pg = await mkPage()
  mark('A page ready')
  await pg.goto(`${BASE}/#/archive/employees/7/edit`, { waitUntil: 'domcontentloaded' })
  await pg.waitForTimeout(1400)
  ok('编辑深链：全屏 Modal 挂载', await pg.locator('.ui-modal-card.ui-modal-full').count() === 1)
  ok('编辑深链：无遮罩', await pg.locator('.ui-modal-overlay').count() === 0)
  ok('编辑深链：标题=编辑员工', /编辑员工/.test(await pg.locator('.ui-modal-hd b').first().textContent().catch(() => '')))
  ok('编辑深链：返回箭头 aria-label', await pg.locator('.ui-modal-close[aria-label="返回列表"]').count() === 1)
  ok('编辑深链：姓名回填', await pg.locator('.df-edit-body input').first().inputValue().catch(() => '') === '张三')
  ok('编辑深链：底部保存按钮', await pg.locator('.ui-modal-ft .btn-primary').count() === 1)
  await pg.close()
}

// B. 深链新建 /archive/employees/new
mark('B start')
{
  const pg = await mkPage()
  await pg.goto(`${BASE}/#/archive/employees/new`, { waitUntil: 'domcontentloaded' })
  await pg.waitForTimeout(1400)
  ok('新建深链：全屏 Modal 挂载', await pg.locator('.ui-modal-card.ui-modal-full').count() === 1)
  ok('新建深链：标题=新建员工', /新建员工/.test(await pg.locator('.ui-modal-hd b').first().textContent().catch(() => '')))
  ok('新建深链：姓名空', (await pg.locator('.df-edit-body input').first().inputValue().catch(() => '')) === '')
  await pg.close()
}

// C. 列表点击「编辑」→ URL 跳到全屏路由
mark('C start')
{
  const pg = await mkPage()
  await pg.goto(`${BASE}/#/archive/employees`, { waitUntil: 'domcontentloaded' })
  await pg.waitForTimeout(1200)
  const editBtn = pg.locator('button:has-text("编辑")').first()
  if (await editBtn.count()) {
    await editBtn.click()
    await pg.waitForTimeout(900)
    ok('列表点编辑：URL 进入 /edit', /\/archive\/employees\/\d+\/edit/.test(pg.url()), pg.url().split('#')[1])
    ok('列表点编辑：全屏 Modal 挂载', await pg.locator('.ui-modal-card.ui-modal-full').count() === 1)
  } else {
    ok('列表点编辑：找到编辑按钮', false, '未渲染编辑按钮（mock 权限/数据问题？）')
  }
  await pg.close()
}

ok('无 JS 错误', errs.length === 0, errs.slice(0, 3).join(' | '))
console.log(out.join('\n'))
console.log(`\n结果：${out.length - fails} 通过 / ${fails} 失败`)
await browser.close()
process.exit(fails ? 1 : 0)
