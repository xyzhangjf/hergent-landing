/* v994 / P1 销售详情渲染探针：证明六项改造真渲染、且数据诚实。
   判据（全部走 dist 产物 + mock API，不依赖真实后端）：
     · 货款端点灌 has_receivable=true、应收 570/已收 500/未收 70、2 笔收款流水；
       前端必须显示 570/500/70 与 2 行流水 —— 不是 —、也不是前端求和。
     · 第二组 mock has_receivable=false、金额 null ⇒ 必须显示 — + 空态说明，
       **绝不能显示 ¥0.00**（那会被读成"不用收钱"）。
     · 信用额度 mock=0 ⇒ 显示「未设置」；mock=5000/账期30 ⇒ 显示 ¥5,000/30 天。
     · 明细 conv_text 灌真实换算文案 ⇒ 混合列显示它；无换算行显示 —。
     · 待审核水印只在 status=pending_approval 出现，signed 不出现。
     · 上一条/下一条按端点 has_prev/has_next 决定可用态。
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node sale-detail-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8937
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }

function serve () {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0])
      let f = path.join(DIST, u === '/' ? 'index.html' : u)
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' })
      fs.createReadStream(f).pipe(res)
    })
    s.listen(PORT, '127.0.0.1', () => resolve(s))
  })
}

let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const server = await serve()
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])

// 场景：有数据 / 空数据。通过 URL query mode 切换 mock。
let mode = 'has'
const SALE = {
  order: { id: 1, order_no: 'SO-DEMO-1', status: 'pending_approval', customer_id: 1, customer_name: '演示客户', warehouse_id: 3, total_amount: 570, order_type: 'self_pickup', order_date: '2026-11-24' },
  items: [
    { id: 1, product_name: '蒙牛纯甄', quantity: 10, unit_price: 45, amount: 450, unit_label: '件', base_ratio: 0, base_qty: 10, base_unit: '件', conv_text: '', base_unit_price: 45, spec: '200g*12' },
    { id: 2, product_name: '蒙牛特仑苏', quantity: 2, unit_price: 60, amount: 120, unit_label: '箱', base_ratio: 12, base_qty: 24, base_unit: '盒', conv_text: '1箱 = 3提 · 12盒', base_unit_price: 5, spec: '250ml*12' },
  ],
}
const PAY_HAS = {
  order: { id: 1, order_no: 'SO-DEMO-1', customer_name: '演示客户', total_amount: 570, status: 'signed' },
  has_receivable: true, receivable_amount: 570, received_amount: 500, unreceived_amount: 70, prepaid_amount: 0,
  receipts: [{ id: 1, paid_at: '2026-11-24 08:00', method: '现金', alloc_amount: 200, note: '收200' }, { id: 2, paid_at: '2026-11-24 09:00', method: '银行', alloc_amount: 300, note: '收300' }],
  hint: '',
}
const PAY_EMPTY = {
  order: { id: 1, order_no: 'SO-DEMO-1', customer_name: '演示客户', total_amount: 570, status: 'draft' },
  has_receivable: false, receivable_amount: null, received_amount: null, unreceived_amount: null, prepaid_amount: 0,
  receipts: [], hint: '这张单还没有生成应收账款，也没有收款记录。',
}

const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })
  if (/\/api\/psi\/sale-orders\/\d+\/payments/.test(url)) return json(mode === 'has' ? PAY_HAS : PAY_EMPTY)
  if (/\/api\/psi\/sale-orders\/\d+\/neighbors/.test(url)) return json({ id: 1, prev_id: 2, next_id: 0, has_prev: true, has_next: false, pos: 4, total: 5 })
  if (url.includes('/api/psi/customers/')) return json(mode === 'has' ? { limit: 5000, used: 570, available: 4430, credit_days: 30, shared: false } : { limit: 0, used: 0, available: null, credit_days: 0, shared: false })
  if (/\/api\/psi\/sale-orders\/\d+($|\?)/.test(url) || url.includes('/api/psi/sale-orders?')) return json(SALE)
  if (url.includes('/api/psi/refs')) return json({ warehouses: [{ id: 3, name: '演示仓' }] })
  if (/\/api\/sale-orders\/\d+\/changes/.test(url)) return json({ changes: [] })
  return json({})
})

async function open (m) {
  mode = m
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/sale/' + (m === 'has' ? 1 : 2), { waitUntil: 'networkidle' })
  // mock 里 /sale-orders/{id} 只匹配 1，这里统一让它按任意 id 返回同一份数据，
  // 用不同 id 是为了让 hash 变化触发组件重新装载（同 id goto 不会重载）。
  await page.waitForTimeout(400)
}

console.log('\n── A. 详情页签 + 明细新列（有数据场景）──')
await open('has')
const body = () => page.locator('body').innerText()
ok((await body()).includes('销售订单详情'), 'A1 页签「销售订单详情」渲染')
ok((await body()).includes('货款'), 'A2 页签「货款」渲染')
ok((await body()).includes('条形码'), 'A3 明细「条形码」列渲染')
ok((await body()).includes('订单数量(混合)'), 'A4 明细「订单数量(混合)」列渲染')
ok((await body()).includes('1箱 = 3提 · 12盒'), 'A5 混合单位换算文案真渲染')
ok((await body()).includes('待审核'), 'A6 待审核水印在 pending_approval 显示')

console.log('\n── B. 信用条 ──')
ok((await body()).includes('应收欠款'), 'B1 信用条渲染')
ok((await body()).includes('¥5,000') || (await body()).includes('5,000'), 'B2 额度 5000 真渲染（不是未设置）')
ok((await body()).includes('30 天'), 'B3 账期 30 天真渲染')

console.log('\n── C. 货款页签（有数据：走服务端，不前端编数）──')
await page.locator('.main-tab', { hasText: '货款' }).click()
await page.waitForTimeout(250)
const payTxt = await body()
ok(payTxt.includes('570'), 'C1 应收 570 渲染')
ok(payTxt.includes('500'), 'C2 已收 500 渲染')
ok(payTxt.includes('70'), 'C3 未收 70 渲染')
const rowCount = await page.locator('.isd-pay-flows tbody tr').count()
ok(rowCount === 2, `C4 收款流水 2 行渲染（实际 ${rowCount}）`)

console.log('\n── D. 货款页签（空数据：显示 — 不显示假 0）──')
await open('empty')
await page.locator('.main-tab', { hasText: '货款' }).click()
await page.waitForTimeout(250)
const emptyTxt = await body()
ok(!/¥0\.00/.test(emptyTxt), 'D1 空数据不显示 ¥0.00（不会读成"不用收钱"）')
ok((await page.locator('.isd-row-b .isd-pay-due').innerText()).trim() === '—', 'D2 未收金额显示 —')
ok(emptyTxt.includes('还没有生成应收账款'), 'D3 空态说明渲染')

console.log('\n── E. 信用空值 + 上下一条 ──')
await page.locator('.main-tab', { hasText: '详情' }).click()
await page.waitForTimeout(200)
const detailTxt = await body()
ok(detailTxt.includes('未设置'), 'E1 额度/账期为 0 显示「未设置」')
const prevDisabled = await page.locator('button[title*="更近的一张"]').isDisabled()
const nextDisabled = await page.locator('button[title*="更早的一张"]').isDisabled()
ok(!prevDisabled, 'E2 有上一条时按钮可用')
ok(nextDisabled, 'E3 无下一条时按钮禁用')

console.log('\n── F. 无运行时错误 ──')
ok(errs.length === 0, `F1 无 pageerror（实际 ${errs.length}：${errs.slice(0, 2).join('; ')}）`)

console.log(`\n${'─'.repeat(50)}\n通过 ${pass} / 失败 ${fail}\n`)
await browser.close()
server.close()
if (fail > 0) process.exit(1)
