// 停用 / 删除 —— 证据截图
import { chromium } from 'playwright'

const TOK = process.argv[2]
if (!TOK) { console.error('用法：node contact-del-shot.mjs <token>'); process.exit(1) }
const BASE = 'https://hergent.cn'
const STAMP = 'v976s' + Date.now().toString(36)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 2 })
await ctx.addCookies([
  { name: 'erp_token', value: TOK, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v976', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
])
const page = await ctx.newPage()
const H = { 'X-CSRF-Token': 'v976' }

// 造一个测试客户，最后删掉
const TNAME = '【截图】停用状态-' + STAMP.slice(-4)
const cr = await page.request.post(`${BASE}/api/contacts`, {
  headers: H, data: { name: TNAME, type: 'customer', boss_name: '王老板', channel: '便利店', region: '樊城' },
})
const CID = (await cr.json()).id
console.log('测试客户 cid =', CID)

await page.goto(`${BASE}/?v=${STAMP}a#/archive/customers`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })
await page.waitForTimeout(800)
await page.screenshot({ path: 'v976-list-ops.png' })
console.log('✅ v976-list-ops.png（行内三颗按钮 + 显示已停用开关）')

/* 被拦下的删除弹窗 */
await page.fill('.cas-kw', '众享供应链')
await page.waitForTimeout(900)
const has = await page.locator('table.tbl tbody tr').count()
if (has) {
  await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '删除', exact: true }).click()
  await page.waitForSelector('.cas-del-lead', { timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector('.cas-del-loading'), null, { timeout: 15000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'v976-del-blocked.png' })
  console.log('✅ v976-del-blocked.png（有单据 → 拦下并引导停用）')
  await page.getByRole('button', { name: '取消', exact: true }).click()
}

/* 停用状态：把测试客户停用后，勾「显示已停用」截图 */
await page.fill('.cas-kw', TNAME)
await page.waitForTimeout(900)
await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '停用', exact: true }).click()
await page.waitForTimeout(1200)
await page.locator('.cas-showoff input').check()
await page.waitForTimeout(1300)
await page.screenshot({ path: 'v976-inactive-row.png' })
console.log('✅ v976-inactive-row.png（停用行 + 已停用标记）')

/* 清理测试客户 */
const del = await page.request.delete(`${BASE}/api/contacts/${CID}`, { headers: H })
console.log('清理测试客户:', del.status(), await del.text())
await browser.close()
