/* v995 / P1 销售退货单详情渲染探针：证明详情真渲染、且数据诚实。
   判据（全部走 dist 产物 + mock API，不依赖真实后端）：
     · 有数据：单号/客户/仓库/退货金额/混合单位/明细/草稿状态渲染；
     · 无原单号(空串) ⇒ 显示「—」而不是编一个单号；
     · 无换算规则明细 conv_text='' ⇒ 显示「—」；
     · 草稿态才有「审核」按钮，已确认态没有；
     · 上一条/下一条按 has_prev/has_next 决定可用态；
     · 无 pageerror。
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node sale-return-detail-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8939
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

let mode = 'has'
const RET_HAS = {
  order: {
    id: 1, order_no: 'SR20261124DEMO1', status: 'draft', customer_id: 1,
    customer_name: '永辉超市', warehouse_id: 3, warehouse_name: '王老板仓',
    total_amount: 1392, reason: '外包装破损', note: '演示', order_type: 'self_pickup',
    order_date: '2026-11-24', src_order_no: '', operator_id: '1', quality_status: '',
  },
  items: [
    { id: 1, product_name: '蒙牛纯甄', quantity: 10, unit_price: 45, amount: 450, unit_label: '件', base_ratio: 0, base_qty: 10, conv_text: '' },
    { id: 2, product_name: '蒙牛特仑苏', quantity: 24, unit_price: 58, amount: 1392, unit_label: '盒', base_ratio: 12, base_qty: 24, conv_text: '1箱 = 3提 · 12盒', base_unit_price: 4.83, base_unit: '盒' },
  ],
  neighbors: { prev_id: 2, prev_no: 'SR-2', next_id: 0, next_no: '', has_prev: true, has_next: false, position: 1, total: 3 },
}
const RET_EMPTY = {
  order: {
    id: 2, order_no: 'SR20261124DEMO2', status: 'confirmed', customer_id: 2,
    customer_name: '万华超市', warehouse_id: 2, warehouse_name: '刘小顶仓',
    total_amount: 753, reason: '临近效期', order_type: '', order_date: '2026-11-23',
    src_order_no: '', operator_id: '', quality_status: '',
  },
  items: [{ id: 1, product_name: '蒙牛每日鲜语', quantity: 6, unit_price: 88, amount: 528, unit_label: '箱', base_ratio: 6, base_qty: 36, conv_text: '' }],
  neighbors: { prev_id: 0, next_id: 1, has_prev: false, has_next: true, position: 2, total: 3 },
}

const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })
  if (/\/api\/psi\/sale-return-orders\/\d+/.test(url)) return json(mode === 'has' ? RET_HAS : RET_EMPTY)
  return json({})
})

async function open (m) {
  mode = m
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/sale-return/' + (m === 'has' ? 1 : 2), { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
}

console.log('\n── A. 有数据：详情渲染 ──')
await open('has')
const body = () => page.locator('body').innerText()
ok((await body()).includes('销售退货单详情'), 'A1 页标题渲染')
ok((await body()).includes('SR20261124DEMO1'), 'A2 退货单号渲染')
ok((await body()).includes('永辉超市'), 'A3 客户名渲染')
ok((await body()).includes('王老板仓'), 'A4 仓库名渲染')
ok((await body()).includes('1,392'), 'A5 退货金额 1392 渲染（走 fmtMoney）')
ok((await body()).includes('退货商品明细'), 'A6 明细区渲染')
ok((await body()).includes('蒙牛特仑苏'), 'A7 明细商品名渲染')
ok((await body()).includes('1箱 = 3提 · 12盒'), 'A8 混合单位换算文案真渲染')

console.log('\n── B. 草稿态 + 空原单号 ──')
ok((await body()).includes('草稿'), 'B1 草稿状态渲染')
const auditBtn = await page.locator('button', { hasText: '审核' }).count()
ok(auditBtn > 0, `B2 草稿态显示「审核」按钮（实际 ${auditBtn}）`)
ok((await body()).includes('还没有回增库存'), 'B3 草稿态提示条渲染')
const origCell = await page.locator('.ird-hd').innerText()
ok(origCell.includes('—'), 'B4 无原销售单号显示 —（不编单号）')

console.log('\n── C. 已确认态 + 空换算 ──')
await open('empty')
const txt2 = await body()
ok(txt2.includes('已确认'), 'C1 已确认状态渲染')
ok(!(await page.locator('button', { hasText: '审核' }).count()), 'C2 已确认态无「审核」按钮')
const mixed = await page.locator('.ird-mixed').allInnerTexts()
ok(mixed.length > 0 && mixed.every(x => x.trim() === '—'), 'C3 无换算规则明细显示 —（不编混合量）')

console.log('\n── D. 上下一条 ──')
const prevDisabled = await page.locator('button[title*="更近的一张"]').isDisabled()
const nextDisabled = await page.locator('button[title*="更早的一张"]').isDisabled()
ok(prevDisabled, 'D1 无上一条时按钮禁用')
ok(!nextDisabled, 'D2 有下一条时按钮可用')

console.log('\n── E. 无运行时错误 ──')
ok(errs.length === 0, `E1 无 pageerror（实际 ${errs.length}：${errs.slice(0, 2).join('; ')}）`)

console.log(`\n${'─'.repeat(50)}\n通过 ${pass} / 失败 ${fail}\n`)
await browser.close()
server.close()
if (fail > 0) process.exit(1)
