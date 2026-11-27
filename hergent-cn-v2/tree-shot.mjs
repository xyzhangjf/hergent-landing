// v977 截图取证：片区树 / 批量条 / 批量弹窗 / 保存并新增
import { chromium } from 'playwright'

const TOKEN = process.argv[2]
const DIR = '/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-18-档案管理对齐舟谱/evidence'
if (!TOKEN) { console.error('用法：node tree-shot.mjs <token>'); process.exit(1) }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v977', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
])
const page = await ctx.newPage()
await page.goto('https://hergent.cn/?v=v977s1#/archive/customers', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.cas-tree-item', { timeout: 30000 })
await page.waitForTimeout(1200)
await page.screenshot({ path: DIR + '/v977-tree.png' })

// 点「未分配片区」
await page.locator('.cas-tree-item', { hasText: '未分配片区' }).click()
await page.waitForTimeout(1200)
await page.screenshot({ path: DIR + '/v977-blank-region.png' })

// 回到全部 + 展开更多筛选 + 今天
await page.locator('.cas-tree-item', { hasText: '全部客户' }).click()
await page.waitForTimeout(800)
await page.getByRole('button', { name: /更多筛选/ }).click()
await page.selectOption('select[aria-label="创建时间"]', 'today')
await page.waitForTimeout(1000)
await page.locator('th.cas-sel-th input').check()
await page.waitForTimeout(300)
await page.screenshot({ path: DIR + '/v977-batch-bar.png' })

// 批量弹窗
await page.locator('.cas-batch').getByRole('button', { name: '改片区', exact: true }).click()
await page.waitForTimeout(400)
await page.screenshot({ path: DIR + '/v977-batch-modal.png' })
await page.locator('[role="dialog"]').getByRole('button', { name: '取消' }).click()
await page.waitForTimeout(300)

// 保存并新增
await page.getByRole('button', { name: '+ 新增客户' }).click()
await page.waitForSelector('.cas-form', { timeout: 8000 })
await page.waitForTimeout(300)
await page.screenshot({ path: DIR + '/v977-save-and-new.png' })

// 元素是否在视口内（行内三颗按钮被推出视口的旧坑）
const box = await page.locator('.cas-tree').boundingBox()
console.log('tree box', JSON.stringify(box))
await browser.close()
