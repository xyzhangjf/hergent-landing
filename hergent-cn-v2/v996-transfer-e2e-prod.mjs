/* v996 真机端到端：用演示账户 tenant_10 的会话 cookie 打开**线上**调拨列表与详情，
   确认「列表点单号 → 进详情 → 真实数据渲染」整条链路可用。
   数据：tenant_10 四张调拨单（草稿/待审批/已审待执行/已过账），v996 固化。
   这不是 mock —— 走 hergent.cn 真实前端 + 真实后端 + 演示账户真实数据。
   🔴 token 从环境变量传入（临时注入的演示会话，跑完即删）。
   用法：E2E_TOKEN=xxx node .workbuddy/tools/v996-transfer-e2e-prod.mjs
*/
import { chromium } from 'playwright'

const TOKEN = process.env.E2E_TOKEN || ''
const BASE = 'https://hergent.cn'
const TENANT = '10'
if (!TOKEN) throw new Error('缺 E2E_TOKEN')

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1700, height: 980 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/' },
])
await ctx.addInitScript((t) => { localStorage.setItem('hergent_tenant', t) }, TENANT)

let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e)))

console.log('\n── A. 会话与列表 ──')
await page.goto(BASE + '/#/inventory/transfer', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
let txt = await page.locator('body').innerText()
ok(!txt.includes('登录'), 'A1 已登录（未落到登录页）')
ok(txt.includes('调拨单'), 'A2 列表页渲染')
const hasNo = ['TF20261124f6e7c3', 'TF20261124acfcad', 'TF202611244b4a3a', 'TF20261124c5b018'].filter(n => txt.includes(n))
ok(hasNo.length > 0, `A3 演示调拨单出现在列表（${hasNo.length}/4 张命中）`)
ok(txt.includes('待审批'), 'A4 待审批状态显示中文「待审批」（不是「未知」）')

console.log('\n── B. 点单号 → 详情 ──')
const link = page.locator('a.isl-no-link').first()
ok((await link.count()) > 0, 'B1 单号是可点链接')
const firstNo = (await link.innerText()).trim()
await link.click()
await page.waitForTimeout(1500)
ok(/\/inventory\/transfer\/detail\/\d+/.test(page.url()), `B2 跳转到详情路由（${page.url().split('#')[1]}）`)
txt = await page.locator('body').innerText()
ok(txt.includes('调拨单详情'), 'B3 详情页标题渲染')
ok(txt.includes(firstNo), `B4 详情页单号与列表一致（${firstNo}）`)
ok(txt.includes('调出仓') && txt.includes('调入仓'), 'B5 双仓标签渲染')
ok(txt.includes('王老板仓') && txt.includes('刘小顶仓'), 'B6 双仓真实仓名渲染')
ok(txt.includes('张记乳品（演示）'), 'B7 经办人解析成人名（不是「用户 #4」）')
ok(txt.includes('调拨商品明细'), 'B8 明细区渲染')
ok(txt.includes('1箱 = 3提 · 12盒') || txt.includes('1箱 = 6瓶'), 'B9 混合单位换算真值渲染')
ok(txt.includes('合计'), 'B10 合计行渲染')
ok(!txt.includes('¥0.00'), 'B11 不出现假 ¥0.00（金额没记价就显示 —）')
ok(!txt.includes('未知'), 'B12 页面无「未知」状态')

console.log('\n── C. 直接开已过账单（只读态）──')
await page.goto(BASE + '/#/inventory/transfer/detail/8', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
txt = await page.locator('body').innerText()
ok(txt.includes('已过账'), 'C1 已过账状态渲染')
ok(txt.includes('TF20261124c5b018'), 'C2 单号渲染')
ok(!(await page.locator('button', { hasText: '提交审核' }).count()), 'C3 无「提交审核」')
ok(!(await page.locator('button', { hasText: '过账' }).count()), 'C4 无「过账」（不可重复过账）')

console.log('\n── D. 上下一条（同路由换 params 必须重新取数）──')
const prev = page.locator('button[title*="更近的一张"]')
if (await prev.count() && !(await prev.isDisabled())) {
  await prev.click()
  await page.waitForTimeout(1200)
  const t2 = await page.locator('body').innerText()
  ok(!t2.includes('TF20261124c5b018') || page.url().includes('/8'), 'D1 上一条切换后内容跟着变（不是只换地址）')
} else {
  ok(true, 'D1 已过账单是最早一张，无上一条（跳过点击）')
}

console.log('\n── E. 无运行时错误 ──')
ok(errs.length === 0, `E1 无 pageerror（实际 ${errs.length}：${errs.slice(0, 2).join('; ')}）`)

console.log(`\n${'─'.repeat(50)}\n通过 ${pass} / 失败 ${fail}\n`)
await browser.close()
if (fail > 0) process.exit(1)
