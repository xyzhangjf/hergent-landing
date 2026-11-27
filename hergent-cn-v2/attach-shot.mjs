// 只做截图：客户「经营信息」页签里的附件区长什么样（验收证据）
// 用法：node attach-shot.mjs <boss_token>
import { chromium } from 'playwright'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TOKEN = process.argv[2]
const BASE = 'https://hergent.cn'
const STAMP = Date.now().toString(36)
const NAME = `【截图】附件-${STAMP}`

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DIR = mkdtempSync(join(tmpdir(), 'ct-shot-'))
const P1 = join(DIR, '食品经营许可证-2026换证.png')
const P2 = join(DIR, '门店门头照.png')
writeFileSync(P1, Buffer.from(PNG_B64, 'base64'))
writeFileSync(P2, Buffer.from(PNG_B64, 'base64'))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: 2 })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v975s', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
])
const page = await ctx.newPage()
await page.goto(`${BASE}/?v=v975s${STAMP}#/archive/customers`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })

await page.getByRole('button', { name: /新增客户/ }).click()
await page.waitForSelector('.cas-tabs', { timeout: 10000 })
await page.locator('.cas-f', { hasText: '客户名称' }).locator('input').fill(NAME)
await page.getByRole('button', { name: /^保存$/ }).click()
await page.waitForTimeout(2200)

// 填几个证照字段，让截图看起来是真实场景
await page.locator('.cas-tab', { hasText: '经营信息' }).click()
await page.waitForTimeout(200)
const fill = async (label, val) => {
  const f = page.locator('.cas-f', { hasText: label }).locator('input').first()
  if (await f.count()) await f.fill(val)
}
await fill('食品经营许可证号', 'JY14206030012345')
await fill('店铺面积', '150')
await fill('冰箱冰柜', '6')

// 一次一张（input 暂无 multiple：多选要等上传队列做完再支持，见报告后续项）
await page.locator('.ct-attach-file').setInputFiles(P1)
await page.waitForTimeout(2200)
await page.locator('.ct-attach-file').setInputFiles(P2)
await page.waitForTimeout(2200)

await page.screenshot({ path: 'v975-attach.png', fullPage: false })
console.log('已截图 v975-attach.png；测试客户：' + NAME)
await browser.close()
