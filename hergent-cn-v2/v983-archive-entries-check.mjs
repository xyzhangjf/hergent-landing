// v983 三个档案新入口 —— 生产真机验收（headless Chrome + cookie 注入）
// 用法：node v983-archive-entries-check.mjs <token> [tenant] [role]
//   token 必须是 boss / admin（普通角色看不到 archive 的资金相关与自定义组）
// 只做只读验证：页面能否打开、结构是否齐全、有无 console 报错。不做写操作。
import { chromium } from 'playwright'

const TOKEN = process.argv[2]
const TENANT = Number(process.argv[3] || 10)
if (!TOKEN) { console.error('用法：node v983-archive-entries-check.mjs <token> [tenant]'); process.exit(1) }

const BASE = 'https://hergent.cn'
const STAMP = Date.now()
const out = []
let fails = 0
function assert(k, v, extra = '') {
  out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : ''))
  if (!v) fails++
  return v
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v983', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: String(TENANT), domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
])
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push('pageerror: ' + String(e)))
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()) })

async function go(hash) {
  await page.goto(`${BASE}/?v=${STAMP}#${hash}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2500)
}

/* ---------- 1. 基础字典 ---------- */
await go('/archive/dicts')
const railText = await page.locator('.dict-rail, .da-rail, aside').first().innerText().catch(() => '')
const railCount = await page.locator('[class*="rail"] button, [class*="rail"] a').count().catch(() => 0)
assert('单据选项页可打开', page.url().includes('/archive/dicts'), page.url().split('#')[1] || '')
assert('左侧 8 类字典齐', railCount >= 8, railCount + ' 个')
const tableRows = await page.locator('table.tbl tbody tr').count().catch(() => 0)
assert('右侧表格有数据行（演示租户账户 4 行）', tableRows > 0, tableRows + ' 行')
const headTxt = (await page.locator('.dict-lead, .card p, .card div').first().innerText().catch(() => '')).slice(0, 60)
assert('说明文字为业务语言（无「接口/后端」）', !/接口|后端|API|缓存/.test(headTxt), headTxt || '（无）')

/* 切到会计科目（演示租户 0 行）→ 应出空态而不是白屏 */
const coaBtn = page.locator('button', { hasText: '会计科目' }).first()
if (await coaBtn.count()) {
  await coaBtn.click()
  await page.waitForTimeout(1200)
  const emptyTxt = await page.locator('[class*="empty"], .cf-empty').first().innerText().catch(() => '')
  assert('切「会计科目」不白屏（有表格或空态）', emptyTxt.length > 0 || (await page.locator('table.tbl').count()) > 0, emptyTxt.slice(0, 40))
}

/* ---------- 2. 期初建账 ---------- */
await go('/archive/opening')
const stepText = await page.locator('body').innerText()
const STEP_NAMES = ['应收款期初', '应付款期初', '预收款期初', '预付款期初', '科目期初', '库存成本期初', '现金流量期初']
const stepHit = STEP_NAMES.filter(w => stepText.includes(w))
assert('期初建账页可打开', page.url().includes('/archive/opening'), page.url().split('#')[1] || '')
assert('七类期初左栏齐', stepHit.length === 7, stepHit.length + '/7 ｜ ' + stepHit.join('、'))
assert('锁定/解锁按钮存在', /锁定/.test(stepText), /锁定/.test(stepText) ? '有' : '无')
assert('平衡校验区存在', /校验|平衡|差额/.test(stepText), '')

/* ---------- 3. 自定义字段 ---------- */
await go('/archive/fields')
const cfText = await page.locator('body').innerText()
assert('自定义字段页可打开', page.url().includes('/archive/fields'), page.url().split('#')[1] || '')
const tabs = ['客户', '商品', '供应商'].filter(w => cfText.includes(w))
assert('三类对象页签齐', tabs.length === 3, tabs.join('、'))
const cfRows = await page.locator('table.tbl tbody tr').allInnerTexts().catch(() => [])
const sysInRows = cfRows.filter(r => /商品名称|条码|标准售价|分销价|厂家编码/.test(r))
assert('系统字段不出现在定义表里', sysInRows.length === 0, sysInRows.length ? sysInRows[0].slice(0, 40) : cfRows.length + ' 行自定义字段，已过滤系统字段')

/* ---------- 4. 三个新页面无报错（工作台另有既有 403：演示租户无 AI 副驾，不计入） ---------- */
const realErrs = errs.filter(e => !/favicon|ResizeObserver|Vue Devtools/i.test(e))
assert('三个新页面无报错', realErrs.length === 0, realErrs.slice(0, 2).join(' ⏐ '))

/* ---------- 5. 侧栏入口 ---------- */
await go('/workbench')
const navText = await page.locator('nav, aside, [class*="shell"], [class*="sidebar"]').first().innerText().catch(() => '')
/* v984：原「基础字典」一个入口已摊成 8 个业务入口（侧栏 hover 才展开，见 v984-archive-nav-check.mjs） */
assert('侧栏出现「期初建账」', navText.includes('期初建账'))
assert('侧栏出现「自定义字段」', navText.includes('自定义字段'))

await browser.close()

console.log(out.join('\n'))
console.log(`\n结果：${out.length - fails}/${out.length} 通过${fails ? `（${fails} 项失败）` : ''}`)
process.exit(fails ? 1 : 0)
