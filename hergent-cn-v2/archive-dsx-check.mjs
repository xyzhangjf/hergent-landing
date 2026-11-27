// P4 D/S/X 页回归：确认共享件改动后这些页仍正常渲染、无 JS 错误
import { chromium } from 'playwright'
const BASE = 'http://127.0.0.1:8913'
const b = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 1500, height: 900 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])
const errs = []
const routes = ['dicts', 'opening', 'fields', 'prices', 'price-schemes', 'credit-schemes']
for (const key of routes) {
  const p = await ctx.newPage()
  p.on('pageerror', e => errs.push(key + ': ' + String(e).slice(0, 160)))
  await p.route('**/api/**', r => {
    const u = r.request().url()
    let body = {}
    if (u.includes('/api/auth/me')) body = { user: { role: 'boss', roles: ['data', 'crm', 'stock', 'hr'] } }
    else if (u.includes('/api/auth/permissions')) body = { permissions: ['data', 'crm', 'stock', 'sales', 'hr', 'dashboard'], user: { role: 'boss' }, custom_roles: [] }
    else if (u.includes('/api/dicts')) body = { items: [] }
    else body = { items: [], total: 0, success: true }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await p.goto(`${BASE}/#/archive/${key}`, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(1000)
  const txt = (await p.locator('body').innerText()).replace(/\s+/g, ' ')
  const url = p.url().split('#')[1]
  const landed = url === '/archive/' + key
  console.log(key.padEnd(16), '落地=' + (landed ? '✅' : '❌ ' + url), '| 正文长度=' + txt.length, '| 首80字=' + txt.slice(0, 80))
  await p.close()
}
console.log('JS错误:', errs.length ? errs.join(' | ') : '无')
await b.close()
process.exit(0)
