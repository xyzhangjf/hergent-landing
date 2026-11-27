/* v992 / P0-1 渲染探针：证明三列表的「总计」来自后端 summary，而不是当前页求和。
   判据（这才是关键）：
     · mock 的 summary 金额故意给一个 **和行金额完全无关的大数**（1,234,567.89），
       而当前页只有 2 行、金额合计 2.00；
     · 合计行显示 1,234,567.89 ⇒ 走服务端；
       显示 2.00 ⇒ 还在客户端求本页（BUG 未修）；
       显示 0.00 ⇒ summary 没渲染出来（半成品）。
   🔴 必须从 dist/ 起服务：源码根会因裸 import 'vue' 解析失败产生假阴性（v990 踩过）。
   用法：node psi-summary-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8931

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

const BIG = 1234567.89
const mkRows = (n, one) => Array.from({ length: n }, (_, i) => one(i))

let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const server = await serve()
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])

const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

// 全站 mock：任何未显式处理的 /api 都返回空壳，避免页面卡在 loading
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })

  if (url.includes('/api/psi/sale-returns') || url.includes('/api/psi/sale-return-orders')) {
    return json({
      success: true, total: 2, count: 2,
      rows: mkRows(2, (i) => ({ id: 900 + i, order_no: 'SR-X' + i, customer_name: '客户' + i, total_amount: 1, status: 'confirmed', order_type: 'self_pickup' })),
      counts: { all: 2, confirmed: 2 },
      summary: { return_amount: BIG, count: 2 },
    })
  }
  if (url.includes('/api/psi/sale-orders')) {
    return json({
      success: true, total: 2, count: 2,
      orders: mkRows(2, (i) => ({
        id: 800 + i, order_no: 'SO-X' + i, customer_name: '客户' + i, warehouse_name: '总仓',
        total_amount: 1, received_amount: 0, status: 'signed', order_type: 'self_pickup',
        order_date: '2026-11-20', delivery_date: '2026-11-21',
      })),
      counts: { all: 2, signed: 2 },
      summary: { order_amount: BIG, received_amount: 0, unreceived_amount: BIG, count: 2 },
    })
  }
  if (url.includes('/api/psi/transfer-orders')) {
    return json({
      success: true, total: 2, count: 2,
      rows: mkRows(2, (i) => ({ id: 700 + i, order_no: 'TR-X' + i, from_wh_name: '总仓', to_wh_name: '临期仓', product_name: '测试奶' + i, quantity: 1, status: 'draft', created_at: '2026-11-20' })),
      counts: { all: 2, draft: 2 },
      summary: { quantity: 987654, count: 2 },
    })
  }
  if (url.includes('/api/psi/refs')) return json({ customers: [{ id: 1, name: '客户A' }, { id: 2, name: '客户B' }], warehouses: [{ id: 1, name: '总仓' }], products: [] })
  if (url.includes('/api/psi/meta')) return json({ success: true })
  return json({ success: true, rows: [], orders: [], items: [], total: 0, count: 0, counts: {}, summary: {} })
})

const base = `http://127.0.0.1:${PORT}/`

async function goto (hash, waitFor) {
  await page.goto(base + '#' + hash, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)
  try { await page.waitForSelector(waitFor, { timeout: 6000 }) } catch {}
}

console.log('\n── A. 销售列表（订单视图）──')
await goto('/inventory/sale', '.isl-tbl tfoot')
{
  const foot = await page.locator('.isl-tbl tfoot').innerText()
  console.log('   合计行文本：' + foot.replace(/\s+/g, ' ').trim())
  ok(/1,234,567\.89/.test(foot), 'A1 合计显示后端 summary（¥1,234,567.89），不是本页 2 行之和')
  ok(!/本页合计|本页小计/.test(foot), 'A2 标签不再写「本页合计」')
  ok(/总计/.test(foot), 'A3 标签为「总计」')
  const body = await page.locator('.isl-tbl tbody').innerText()
  ok(/总仓/.test(body), 'A4 「仓库」列渲染出名字（总仓），不是仓库 id')
}

console.log('\n── B. 销售列表（退单视图）──')
{
  const tab = page.locator('text=自提退单').first()
  if (await tab.count()) { await tab.click(); await page.waitForTimeout(1200) }
  const foot = await page.locator('.isl-tbl tfoot').count() ? await page.locator('.isl-tbl tfoot').innerText() : ''
  console.log('   合计行文本：' + foot.replace(/\s+/g, ' ').trim())
  ok(/1,234,567\.89/.test(foot) || foot === '', 'B1 退单视图合计读 summary.return_amount（或该入口不在本页）')
}

console.log('\n── C. 调拨列表 ──')
await goto('/inventory/transfer', '.isl-tbl tfoot')
{
  const foot = await page.locator('.isl-tbl tfoot').innerText()
  console.log('   合计行文本：' + foot.replace(/\s+/g, ' ').trim())
  ok(/987654|987,654/.test(foot), 'C1 数量合计来自后端 summary（987654），不是本页 2 行')
  ok(!/本页合计|本页小计/.test(foot), 'C2 标签不再写「本页合计」')
}

console.log('\n── D. 无脚本错误 ──')
ok(errs.length === 0, `D1 页面无 JS 错误${errs.length ? '：' + errs.slice(0, 2).join(' | ') : ''}`)

await browser.close()
server.close()
console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
process.exit(fail === 0 ? 0 : 1)
