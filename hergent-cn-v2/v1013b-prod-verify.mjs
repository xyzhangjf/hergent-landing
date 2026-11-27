/* v1013（阶段 2-1 第二段）生产真机验证 —— 只读，不改任何列设置。
   采购页在演示租户里是 0 条单据（= 空态，无表头齿轮），故采购面板的完整交互由
   `purchase-colmenu-v1013-render-check.mjs`（dist + mock，46 条）覆盖；这里验三件事：
     ① 线上确实跑的是本版产物，采购页加载无 pageerror、空态正常（共享件挂载没炸）；
     ② 调拨页（有数据）面板仍正常，且底栏**仍有**「恢复默认顺序」（C5 改判据后的回归点）；
     ③ 调拨 / 销售两页没有因为新增插槽多出任何东西（`.col-set-extra` 应为 0）。 */
import { chromium } from 'playwright'
const TOKEN = process.env.E2E_TOKEN
const BASE = 'https://hergent.cn'
let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1000 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/' },
])
await ctx.addInitScript(() => { localStorage.setItem('hergent_tenant', '10') })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e)))

console.log('\n── A. 线上产物与采购页加载 ──')
await page.goto(BASE + '/#/inventory/purchase', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
const entry = await page.evaluate(() => (document.querySelector('script[src]') || {}).src || '')
console.log('   入口 chunk:', entry)
ok(/index-CuFy1pGM\.js/.test(entry), 'A1 线上跑的是本轮产物（index-CuFy1pGM.js）')
const body = await page.locator('body').innerText()
ok(body.indexOf('采购订单') >= 0, 'A2 采购页渲染出内容（不是白屏）')
ok(body.indexOf('还没有单据') >= 0, 'A3 演示租户 0 条单据 ⇒ 空态正常显示（共享件挂载无异常）')
ok(await page.locator('.col-set-modal').count() === 0, 'A4 初始不出现面板')

console.log('\n── B. 调拨页面板（C5 改判据的回归点）──')
await page.goto(BASE + '/#/inventory/transfer', { waitUntil: 'networkidle' })
await page.waitForTimeout(1400)
await page.locator('button.col-cfg.gear').first().click()
await page.waitForSelector('.col-set-modal', { timeout: 5000 })
await page.waitForTimeout(300)
const heads = await page.$$eval('.col-set-tbl thead th', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))
ok(heads.length === 5, `B1 五列齐全：${JSON.stringify(heads)}`)
const ft = await page.$$eval('.col-set-ft button', els => els.map(e => e.innerText.trim()))
ok(ft.length === 4 && ft.indexOf('恢复默认顺序') >= 0, `B2 底栏仍有「恢复默认顺序」（调拨传了 onResetLayout）：${JSON.stringify(ft)}`)
ok(await page.locator('.col-set-extra').count() === 0, 'B3 调拨页没有 #extra 内容（新插槽零渲染，不传就不画）')
ok(await page.locator('.ipl-cm-i').count() === 0, 'B4 调拨页没有「改名」按钮（#name-extra 零渲染）')
const note = await page.locator('.col-set-note').innerText()
ok(note.indexOf('拖拽顺序与冻结列即时生效') >= 0 && note.indexOf('自定义字段') < 0,
  'B5 调拨页仍用默认说明文案（没被采购页的 note 串过去）')
await page.locator('.col-set-x').click()
await page.waitForTimeout(300)
ok(await page.locator('.col-set-modal').count() === 0, 'B6 关闭正常')

console.log('\n── C. 销售页（同样没传新 prop）──')
await page.goto(BASE + '/#/inventory/sale', { waitUntil: 'networkidle' })
await page.waitForTimeout(1400)
const gearCnt = await page.locator('button.col-cfg.gear').count()
if (gearCnt === 0) {
  console.log('   ⚠️ 销售页没有表头齿轮（可能 0 条单据），跳过面板断言')
} else {
  await page.locator('button.col-cfg.gear').first().click()
  await page.waitForSelector('.col-set-modal', { timeout: 5000 })
  await page.waitForTimeout(250)
  const ft2 = await page.$$eval('.col-set-ft button', els => els.map(e => e.innerText.trim()))
  ok(ft2.indexOf('恢复默认顺序') >= 0, `C1 销售页底栏仍有「恢复默认顺序」：${JSON.stringify(ft2)}`)
  ok(await page.locator('.col-set-extra').count() === 0, 'C2 销售页没有 #extra 内容')
  await page.locator('.col-set-x').click()
  await page.waitForTimeout(250)
}

console.log('\n── D. 运行时错误 ──')
ok(errs.length === 0, 'D1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))

console.log(`\n通过 ${pass} / 失败 ${fail}`)
await browser.close()
if (fail) process.exit(1)
