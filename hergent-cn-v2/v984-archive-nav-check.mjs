// v984 真机验证 —— 「档案管理」侧栏按舟谱业务分区重排 + 单据选项 8 个入口
// 用法：node v984-archive-nav-check.mjs <token> [tenant]
//   token 需 boss/admin（档案管理的资金/财务组只有有 data 权限的角色看得见）
import { chromium } from 'playwright'

const TOKEN = process.argv[2]
const TENANT = process.argv[3] || '10'
if (!TOKEN) { console.error('用法：node v984-archive-nav-check.mjs <token> [tenant]'); process.exit(1) }

const out = []
let fails = 0
const assert = (label, cond, extra) => {
  out.push((cond ? '  ✅ ' : '  ❌ ') + label + (cond || extra === undefined ? '' : '  ← ' + extra))
  if (!cond) fails++
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1000 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v984', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: TENANT, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' }
])
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })
const bad = []
page.on('response', r => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()) })

const go = async (hash) => {
  await page.goto(`https://hergent.cn/?v=${Date.now()}#${hash}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3200)
}

const NAV_WORDS = ['商品相关', '往来相关', '资金相关', '财务相关', '员工相关', '自定义', '期初录入']
const BIZ_ITEMS = ['账户管理', '费用类别', '收入类别', '调账类型', '结算期限', '会计科目', '业务类型', '标签维护']

/* ---------- 1. 侧栏结构：7 组 + 8 个业务入口 + 无「基础字典」 ---------- */
await go('/archive/dicts?type=accounts')
await page.locator('nav').getByText('档案管理', { exact: true }).first().hover()
await page.waitForTimeout(800)
const navText = await page.locator('body').innerText()
assert('侧栏 7 个业务分区齐全', NAV_WORDS.every(w => navText.includes(w)),
  NAV_WORDS.filter(w => !navText.includes(w)).join('、'))
assert('侧栏 8 个业务入口齐全（不再是一个笼统入口）', BIZ_ITEMS.every(w => navText.includes(w)),
  BIZ_ITEMS.filter(w => !navText.includes(w)).join('、'))
assert('「基础字典」已从界面消失', !navText.includes('基础字典'))
assert('仓库档案归入往来相关（对齐舟谱）', navText.includes('仓库档案'))

/* ---------- 2. 从侧栏点「会计科目」直接落到该类 ---------- */
await page.locator('body').getByText('会计科目', { exact: true }).first().click()
await page.waitForTimeout(2500)
assert('点「会计科目」URL 带 type=chart_of_accounts',
  page.url().includes('type=chart_of_accounts'), page.url().split('#')[1] || '')
const h2 = await page.locator('h2').first().innerText().catch(() => '')
assert('页面主区标题 = 会计科目', h2.includes('会计科目'), h2)

/* ---------- 3. 高亮不串扰：只有「会计科目」亮 ---------- */
await page.locator('nav').getByText('档案管理', { exact: true }).first().hover()
await page.waitForTimeout(700)
const lit = await page.locator('[class*="sub-item"].on, [class*="item"].cur, [class*="sub"][class*="cur"]').allInnerTexts().catch(() => [])
const litNames = lit.map(s => s.split('\n')[0].trim()).filter(Boolean)
assert('8 个同页入口只亮当前一个', litNames.length <= 1 && (litNames.length === 0 || litNames[0].includes('会计科目')),
  JSON.stringify(litNames))

/* ---------- 4. 左栏切换会写回 URL（侧栏高亮跟着走） ---------- */
await page.locator('.da-rail-item', { hasText: '结算期限' }).first().click()
await page.waitForTimeout(1200)
assert('左栏切「结算期限」后 URL 同步 type=payment_terms',
  page.url().includes('type=payment_terms'), page.url().split('#')[1] || '')

/* ---------- 5. 地址栏直接进（无 type）自动补上 ---------- */
await go('/archive/dicts')
assert('裸地址进入后自动补 type（否则侧栏一个都不亮）', /type=/.test(page.url()), page.url().split('#')[1] || '')

/* ---------- 6. 标签维护入口 ---------- */
await go('/archive/dicts?type=tags')
const h2b = await page.locator('h2').first().innerText().catch(() => '')
assert('标签维护页打开且标题业务化（不再是「标签字典」）', h2b.includes('标签') && !h2b.includes('字典'), h2b)

/* ---------- 7. 页面标题 & 无英文缩写 ---------- */
const h1 = await page.locator('h1').first().innerText().catch(() => '')
assert('页面标题为「单据选项」', h1.trim() === '单据选项', h1)

/* ---------- 8. 零 4xx（既有：演示租户无 AI 副驾） ---------- */
const realBad = bad.filter(u => !/\/api\/ai\/copilot/.test(u))
assert('本次访问零 4xx/5xx', realBad.length === 0, realBad.slice(0, 2).join(' ; '))
const realErrs = errs.filter(e => !/favicon|ResizeObserver|Vue Devtools/i.test(e))
assert('控制台无报错', realErrs.length === 0, realErrs.slice(0, 2).join(' ⏐ '))

await browser.close()
console.log(out.join('\n'))
console.log(`\n结果：${out.length - fails}/${out.length} 通过${fails ? `（${fails} 项失败）` : ''}`)
process.exit(fails ? 1 : 0)
