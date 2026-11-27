// v990 供应商/品牌/仓库全屏编辑页 —— 离线真机探针（全接口 mock）
import { chromium } from 'playwright'
const BASE = 'http://127.0.0.1:8913'
const out = []
let fails = 0
const ok = (k, v, e = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (e ? ' ｜ ' + e : '')); if (!v) fails++ }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])
const errs = []
async function mkPage () {
  const p = await ctx.newPage()
  p.on('pageerror', e => errs.push(String(e)))
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })
  await p.route('**/api/**', r => {
    const u = r.request().url()
    let body = {}
    if (u.includes('/api/auth/me')) body = { user: { role: 'boss', roles: ['data', 'crm', 'stock'] } }
    else if (u.includes('/api/auth/permissions')) body = { permissions: ['data', 'crm', 'stock', 'sales', 'hr', 'dashboard'], user: { role: 'boss' }, custom_roles: [] }
    else if (u.includes('/api/warehouses/full')) body = [{ id: 1, name: '测试仓', address: '', contact_name: '', contact_phone: '', is_default: 0 }]
    else if (u.includes('/api/brands')) body = { items: [{ id: 1, name: '蒙牛' }], total: 1 }
    else if (u.includes('limit=5000') || u.includes('/api/contacts?')) body = { items: [{ id: 1, name: '测试供应商', type: 'supplier' }], total: 1 }
    else if (u.includes('/api/custom-fields/values')) body = { items: [] }
    else body = { items: [], total: 0 }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  return p
}

const cases = [
  { path: '/archive/suppliers/1/edit', title: /编辑供应商/ },
  { path: '/archive/brands/1/edit', title: /编辑品牌/ },
  { path: '/archive/warehouses/1/edit', title: /编辑仓库/ },
]
for (const c of cases) {
  const pg = await mkPage()
  await pg.goto(`${BASE}/#${c.path}`, { waitUntil: 'domcontentloaded' })
  await pg.waitForTimeout(1200)
  const n = await pg.locator('.aes-page').count()
  ok(`${c.path} 全屏壳挂载`, n === 1)
  if (n) {
    const t = await pg.locator('.aes-title').textContent()
    ok(`${c.path} 标题正确`, c.title.test(t), t)
    ok(`${c.path} 固定底栏`, await pg.locator('.aes-ft').count() === 1)
    ok(`${c.path} 返回按钮`, await pg.locator('.aes-back').count() === 1)
  }
  await pg.close()
}
ok('无 JS 错误', errs.length === 0, errs.slice(0, 3).join(' | '))
console.log(out.join('\n'))
console.log(`\n结果：${out.length - fails} 通过 / ${fails} 失败`)
await browser.close()
process.exit(fails ? 1 : 0)
