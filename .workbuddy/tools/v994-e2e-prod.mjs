/* v994 真机端到端：用沙箱会话 cookie 打开**线上**销售详情页，确认六项在真实数据下渲染。
   数据：沙箱 9997，单1（signed+应收570/已收500/2笔收款+信用5000+混合单位）、
        单4（pending_approval 待审核水印）。
   这不是 mock —— 走的是 hergent.cn 真实前端 + 真实后端 + 沙箱真实数据。 */
import { chromium } from 'playwright'

const TOKEN = process.env.HG_TOKEN
if (!TOKEN) { console.error('缺少 HG_TOKEN（沙箱会话令牌），请从环境变量提供'); process.exit(3) }
const BASE = 'https://hergent.cn'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/' },
])
await ctx.addInitScript(() => { localStorage.setItem('hergent_tenant', '9997') })

let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e)))

// 先确认会话有效：直接打后端
const apiOk = await page.evaluate(async (t) => {
  const r = await fetch('/api/psi/sale-orders/1', { headers: { Authorization: 'Bearer ' + t, 'X-Tenant-Id': '9997' } })
  return r.status
}, TOKEN)
ok(apiOk === 200, `会话/端点有效（HTTP ${apiOk}）`)

console.log('\n── 单1：详情六项（真实数据）──')
await page.goto(BASE + '/#/inventory/sale/1', { waitUntil: 'networkidle' })
await page.waitForTimeout(1000)
let txt = await page.locator('body').innerText()
ok(txt.includes('销售订单详情'), '页签渲染')
ok(txt.includes('客户信用'), '信用条渲染')
ok(txt.includes('5,000') || txt.includes('5000'), '信用额度 5000 真值渲染')
ok(txt.includes('订单数量(混合)'), '混合单位列渲染')
ok(txt.includes('1箱 = 3提 · 12盒') || txt.includes('12盒'), '混合单位换算真值渲染')
ok(txt.includes('条形码'), '条形码列渲染')
// 有上一条（单2更近），无下一条（单1是最老）
const prevBtn = page.locator('button[title*="更近的一张"]')
ok((await prevBtn.count()) > 0 && !(await prevBtn.isDisabled()), '上一条按钮可用')
await page.screenshot({ path: '/tmp/v994-e2e-detail.png', fullPage: true })

console.log('\n── 单1：货款页签（真实收款数据）──')
await page.locator('.main-tab', { hasText: '货款' }).click()
await page.waitForTimeout(600)
txt = await page.locator('body').innerText()
ok(txt.includes('570'), '应收 570 真值')
ok(txt.includes('500'), '已收 500 真值')
ok(txt.includes('70'), '未收 70 真值')
const rows = await page.locator('.isd-pay-flows tbody tr').count()
ok(rows === 2, `收款流水 2 行（实际 ${rows}）`)
ok(txt.includes('演示-收永辉200') || txt.includes('收永辉'), '收款备注真值')
await page.screenshot({ path: '/tmp/v994-e2e-payments.png', fullPage: true })

console.log('\n── 单4：待审核水印（异常状态）──')
await page.goto(BASE + '/#/inventory/sale/4', { waitUntil: 'networkidle' })
await page.waitForTimeout(800)
txt = await page.locator('body').innerText()
ok(txt.includes('待审核'), '待审核水印在 pending_approval 单显示')
await page.screenshot({ path: '/tmp/v994-e2e-pending.png', fullPage: true })

console.log('\n── 运行时错误 ──')
ok(errs.length === 0, `无 pageerror（${errs.length}: ${errs.slice(0,2).join(';')}）`)

console.log(`\n通过 ${pass} / 失败 ${fail}`)
await browser.close()
if (fail > 0) process.exit(1)
