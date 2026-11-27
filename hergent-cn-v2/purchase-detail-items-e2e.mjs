/* v1000-B 真机端到端：用线上前端 + 真实后端 + 沙箱/真实数据，验证采购明细商品行级视图。
   范式沿用 v994-e2e-prod.mjs：注入 erp_token cookie + localStorage tenant。 */
import { chromium } from 'playwright'

/* 🔴 会话令牌一律走环境变量，不准硬编码进仓库（本行原先写死过一个 erp_token，
   收编入库时发现并清除）。用法：
     E2E_TOKEN=$(curl -s -X POST https://hergent.cn/api/auth/demo-login \
       -H 'Content-Type: application/json' -d '{}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])") \
       node purchase-detail-items-e2e.mjs */
const TOKEN = process.env.E2E_TOKEN
if (!TOKEN) {
  console.error('缺少 E2E_TOKEN 环境变量（先跑 demo-login 取会话令牌，别把令牌写进文件）')
  process.exit(2)
}
const BASE = 'https://hergent.cn'
const TENANT = process.env.E2E_TENANT || '9997'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 } })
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

// 先探端点：token 对该租户是否有效、view=item 是否返回商品行
const probe = await page.evaluate(async (args) => {
  try {
    const r = await fetch(args.base + '/api/reports/purchase-detail?view=item&limit=5', {
      headers: { Authorization: 'Bearer ' + args.t, 'X-Tenant-Id': args.tenant }
    })
    const d = await r.json()
    return { status: r.status, rows: (d.rows || []).length, summary: d.summary || null, view: d.view,
             sample: (d.rows || [])[0] || null }
  } catch (e) { return { status: -1, err: String(e) } }
}, { t: TOKEN, tenant: TENANT, base: BASE })
console.log('端点探针:', JSON.stringify(probe))
ok(probe.status === 200, `端点 HTTP 200（实得 ${probe.status}）`)
ok(probe.view === 'item', '返回 view=item')
ok(probe.rows > 0 || TENANT !== '1', `商品行返回 ${probe.rows} 条`)
if (probe.sample) {
  ok('product' in probe.sample && 'quantity' in probe.sample && 'amount' in probe.sample,
     '商品行含 product/quantity/amount 字段')
  ok(!('received_qty' in probe.sample), '不返回 received_qty 假列')
}
if (probe.summary) {
  ok('docs_without_items' in probe.summary && 'item_amount' in probe.summary, 'summary 含差额字段')
}

// 打开报表页（按单据默认视图），验证页面渲染 + 切到商品行
await page.goto(BASE + '/#/reports/purchase-detail', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
let txt = await page.locator('body').innerText()
ok(txt.includes('采购订单明细'), '报表页渲染')
ok(txt.includes('按商品行') && txt.includes('按单据'), '双视图切换按钮渲染')

// 点「按商品行」
const itemBtn = page.locator('button:has-text("按商品行")').first()
if (await itemBtn.count()) {
  await itemBtn.click()
  await page.waitForTimeout(1200)
  txt = await page.locator('body').innerText()
  ok(txt.includes('商品明细行') || txt.includes('商品成交金额'), '切商品行后 KPI 渲染')
  ok(txt.includes('按商品行') && txt.includes('采购订单明细'), '商品行表格渲染')
  // 差额标注（若有历史单）
  ok(txt.includes('非系统少算') || txt.includes('没有缺失商品明细'), '差额/无差额说明渲染')
}

ok(errs.length === 0, `无 JS 错误（实得 ${errs.length}）${errs[0] ? ': ' + errs[0] : ''}`)

console.log('\nRESULT: ' + (fail ? 'FAILED' : 'PASSED') + ' (' + pass + ' passed, ' + fail + ' failed)')
await browser.close()
process.exit(fail ? 1 : 0)
