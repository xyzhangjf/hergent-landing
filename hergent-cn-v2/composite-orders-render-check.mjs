/* v999 / P1 综合订单渲染探针：证明页面在 **dist 产物**里真的渲染出来。
   判据：
     · 表格 8 列按「客户 / 日期 / 销售 / 退货 / 净额 / 子单号」渲染；
     · 退货笔数 >0 的单元有醒目样式；
     · 合计读 mock 的 summary（横幅数），不按本页 3 行求和；
     · 子单号渲染「销 … ｜ 退 …」；
     · 表头有「按客户 + 订单日期分组」口径说明；
     · 页面只读：无新建 / 批量按钮；
     · 无 JS 错误、无横向溢出。
   用法：node composite-orders-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8947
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
const server = await serve()
let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const BIG_NET = 1234567.89
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

let apiCalls = 0
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })
  if (url.includes('/api/psi/composite-orders')) {
    apiCalls++
    return json({
      success: true, total: 3, count: 3,
      rows: [
        { party_id: 1, customer_name: '永辉超市', doc_date: '2026-11-24', sale_count: 1, sale_amount: 570, return_count: 1, return_amount: 1392, net_amount: -822, sale_nos: 'SO-A1', return_nos: 'SR-B1' },
        { party_id: 2, customer_name: '万华超市', doc_date: '2026-11-24', sale_count: 1, sale_amount: 426, return_count: 0, return_amount: 0, net_amount: 426, sale_nos: 'SO-A2', return_nos: '' },
        { party_id: 3, customer_name: '鑫源便利店', doc_date: '2026-11-23', sale_count: 2, sale_amount: 852, return_count: 1, return_amount: 100, net_amount: 752, sale_nos: 'SO-A3、SO-A4', return_nos: 'SR-B3' },
      ],
      summary: { groups: 3, sale_amount: 1848, return_amount: 1492, net_amount: BIG_NET },
    })
  }
  if (url.includes('/api/psi/refs')) return json({ customers: [], suppliers: [], warehouses: [], products: [], users: [] })
  if (url.includes('/api/psi/meta')) return json({ success: true, ok: true, module: 'inventory' })
  return json({ success: true, rows: [], orders: [], items: [], total: 0, count: 0, counts: {}, summary: {} })
})

const base = `http://127.0.0.1:${PORT}/`
await page.goto(base + '#/inventory/composite-orders', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.cmp-tbl tbody tr', { timeout: 15000 })
await page.waitForTimeout(350)

const foot = (await page.locator('table.cmp-tbl tfoot').innerText()).replace(/\s+/g, ' ')
const rowsText = await page.locator('table.cmp-tbl tbody').innerText()
const toolsText = await page.locator('.cmp-tools').innerText()

ok(apiCalls >= 1, '综合订单接口被调用')
ok(foot.includes('1,234,567.89'), '合计显示后端 summary 的横幅数（不是本页 1848−1492）')
ok(foot.includes('净额'), '合计行标注净额口径')
ok(rowsText.includes('永辉超市') && rowsText.includes('鑫源便利店'), '客户名正常渲染')
ok(rowsText.includes('销 SO-A1 ｜ 退 SR-B1'), '子单号渲染「销 … ｜ 退 …」')
ok(rowsText.includes('¥-822.00') || rowsText.includes('¥-822'), '净额为负如实显示负号（不编 0）')
ok(toolsText.includes('按客户 + 订单日期分组'), '界面明示聚合键是订单日期（不是配送日期）')
ok(!/新建|批量|创建/.test(toolsText), '页面只读：无新建 / 批量')
const retCells = await page.locator('table.cmp-tbl tbody .cmp-has-return').count()
ok(retCells === 2, `退货笔数 >0 的单元有醒目样式（实际 ${retCells}）`)
ok(errs.length === 0, '无运行时 JS 错误' + (errs.length ? '：' + errs.slice(0, 2).join(' | ') : ''))
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
ok(overflow <= 2, `无横向溢出（差值 ${overflow}px）`)

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
await browser.close()
server.close()
process.exit(fail === 0 ? 0 : 1)
