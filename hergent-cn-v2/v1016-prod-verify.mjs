/* v1016 生产真机验收：只读验证「侧栏底部三区弹窗向上展开」已上线。
   token 由 demo-login 现场取（httpOnly cookie 自动注入），不写库、不硬编码。
   判据：入口已切新包 / 三区弹窗 bottom-only + 完整在视口 + 底边贴触发行 + 向上展开 /
         进销存仍向下 / 无 pageerror / 页面未新增纵向滚动条。
   用法：E2E_TOKEN=$(curl -s -X POST https://hergent.cn/api/auth/demo-login \
         -H 'Content-Type: application/json' -d '{}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])") \
         E2E_TOKEN=... node v1016-prod-verify.mjs
*/
import { chromium } from 'playwright'

const TOKEN = process.env.E2E_TOKEN || ''
if (!TOKEN) { console.error('缺少 E2E_TOKEN'); process.exit(2) }
const BASE = 'https://hergent.cn'
const ENTRY = 'index-sN9lM9Yd.js'

let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1700, height: 900 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/' },
])
await ctx.addInitScript(() => { localStorage.setItem('hergent_tenant', '10') })
const errs = []
const page = await ctx.newPage()
page.on('pageerror', (e) => errs.push(String(e)))

const goto = async () => {
  await page.goto(BASE + '/#/reports/sales-order', { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
}

console.log('\n── A. 入口 ──')
await goto()
const scripts = await page.evaluate(() => [...document.querySelectorAll('script[src]')].map((s) => s.src))
ok(scripts.some((s) => s.includes(ENTRY)),
  `A1 新入口已生效（含 ${ENTRY}）：${scripts.map((s) => s.split('/').pop()).join(', ').slice(0, 120)}`)

const areaNames = await page.locator('.sb-area-btn').allInnerTexts()
ok(areaNames.length >= 8, `A2 侧栏职能区渲染（${areaNames.length} 个）`)
ok(areaNames.some((n) => n.includes('数据报表')) && areaNames.some((n) => n.includes('系统')),
  'A3 数据报表 / 系统两区可见（demo boss）')

const openArea = async (label) => {
  const r = await page.evaluate((lbl) => {
    const btns = [...document.querySelectorAll('.sb-area-btn')]
    const btn = btns.find((x) => (x.textContent || '').trim().indexOf(lbl) >= 0)
    if (!btn) return JSON.stringify({ ok: false, names: btns.map((x) => (x.textContent || '').trim()) })
    const opened = btns.find((x) => x.getAttribute('aria-expanded') === 'true')
    if (opened && opened !== btn) opened.click()
    if (btn.getAttribute('aria-expanded') !== 'true') btn.click()
    return JSON.stringify({ ok: true })
  }, label)
  await page.waitForTimeout(160)
  return JSON.parse(r)
}
const measure = async (label) => page.evaluate((lbl) => {
  const btns = [...document.querySelectorAll('.sb-area-btn')]
  const btn = btns.find((x) => (x.textContent || '').trim().indexOf(lbl) >= 0)
  const pop = document.querySelector('.sb-pop')
  if (!btn || !pop) return JSON.stringify({ ok: false })
  const pr = pop.getBoundingClientRect(), tr = btn.getBoundingClientRect()
  const st = pop.getAttribute('style') || ''
  return JSON.stringify({
    ok: true, hasTop: /\btop\s*:/.test(st), hasBottom: /\bbottom\s*:/.test(st),
    top: Math.round(pr.top), bottom: Math.round(pr.bottom),
    tTop: Math.round(tr.top), tBottom: Math.round(tr.bottom), vh: window.innerHeight,
  })
}, label)

await page.setViewportSize({ width: 1700, height: 900 })
await goto()
const baseScroll = await page.evaluate(() => document.documentElement.scrollHeight)

console.log('\n── B. 三区向上展开（生产真机）──')
for (const [label] of [['数据报表'], ['档案管理'], ['系统']]) {
  await openArea(label)
  const m = JSON.parse(await measure(label))
  if (!m.ok) { ok(false, `${label} 弹窗未打开`); continue }
  ok(m.hasBottom && !m.hasTop, `${label} 只写 bottom：bottom=${m.hasBottom} top=${m.hasTop}`)
  ok(m.top >= 7 && m.bottom <= m.vh - 7, `${label} 完整在视口内：${m.top}~${m.bottom} / ${m.vh}`)
  ok(Math.abs(m.bottom - m.tBottom) <= 14, `${label} 底边贴触发行：${m.bottom} vs ${m.tBottom}`)
  ok(m.top < m.tTop, `${label} 向上展开：popup.top=${m.top} < trigger.top=${m.tTop}`)
}

console.log('\n── C. 对照 + 无外溢 ──')
await openArea('进销存')
const psi = JSON.parse(await measure('进销存'))
ok(psi.ok && psi.hasTop && !psi.hasBottom,
  `C1 进销存仍向下（top-only）：top=${psi.hasTop} bottom=${psi.hasBottom}`)
const afterScroll = await page.evaluate(() => document.documentElement.scrollHeight)
ok(afterScroll <= baseScroll + 1, `C2 未新增页面纵向滚动条：${afterScroll} ≤ ${baseScroll}`)
ok(errs.length === 0, `C3 无 pageerror${errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''}`)

await browser.close()
console.log(`\n══ RESULT: ${pass} 通过 / ${fail} 失败 ══`)
process.exit(fail === 0 ? 0 : 1)
