/* v993 / P1-D1 渲染探针：证明单据中心的「总计」来自后端 summary，退货记负、调拨不编数。
   判据：
     · mock 三行：销售 100.00 / 采购退货 -13.25 / 调拨 null，行金额合计约 86.75；
       summary.net_amount 故意给 1,234,567.89（与行金额无关的大数）。
     · 合计显示 1,234,567.89 ⇒ 走服务端；显示 86.75 ⇒ 还在前端求和（BUG）。
     · 退货行显示 -¥13.25；调拨行显示 —（不是 0 元）。
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node documents-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8933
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

let docCalls = 0
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })
  if (url.includes('/api/psi/documents')) {
    docCalls++
    return json({
      success: true,
      total: 3, count: 3,
      rows: [
        { doc_type: 'sale', doc_id: 1, doc_no: 'SO-TEST-1', party_name: '客户甲', party_kind: 'customer', doc_date: '2026-10-28 10:00:00', audit_time: '2026-10-28 11:00:00', created_at: '2026-10-28 09:00:00', amount: 100, status: 'signed', is_return: 0 },
        { doc_type: 'purchase_return', doc_id: 2, doc_no: 'CT-TEST-2', party_name: '供应商乙', party_kind: 'supplier', doc_date: '2026-10-28 12:00:00', audit_time: '', created_at: '2026-10-28 12:00:00', amount: -13.25, status: 'confirmed', is_return: 1 },
        { doc_type: 'transfer', doc_id: 3, doc_no: 'TF-TEST-3', party_name: '临期仓', party_kind: 'warehouse', doc_date: '2026-10-28 13:00:00', audit_time: '', created_at: '2026-10-28 13:00:00', amount: null, status: 'draft', is_return: 0 },
      ],
      summary: { net_amount: BIG, count: 3 },
    })
  }
  if (url.includes('/api/psi/refs')) return json({ customers: [], suppliers: [], warehouses: [], products: [], users: [] })
  if (url.includes('/api/psi/meta')) return json({ success: true, ok: true, module: 'inventory' })
  return json({ success: true, rows: [], orders: [], items: [], total: 0, count: 0, counts: {}, summary: {} })
})

const base = `http://127.0.0.1:${PORT}/`
await page.goto(base + '#/inventory/documents', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.doc-tbl tbody tr', { timeout: 15000 })
await page.waitForTimeout(400)

const foot = (await page.locator('table.doc-tbl tfoot').innerText()).replace(/\s+/g, ' ')
const rowsText = await page.locator('table.doc-tbl tbody').innerText()

ok(docCalls >= 1, '单据中心接口被调用')
ok(foot.includes('¥1,234,567.89'), '总计显示后端 summary 的横幅数 1,234,567.89（不是本页 86.75）')
ok(foot.includes('净额'), '合计行标注「净额」口径')
ok(rowsText.includes('-¥13.25'), '退货金额显示为负数 -¥13.25')
ok(rowsText.includes('—'), '调拨单无金额 ⇒ 显示破折号（不编 0 元）')
ok(rowsText.includes('销售单') && rowsText.includes('采购退货') && rowsText.includes('调拨单'),
   '五类单据类型的中文标签正常渲染')
ok(rowsText.includes('已签收') && rowsText.includes('已确认') && rowsText.includes('草稿'),
   '状态按 doc_type 选词表（销售/采购/调拨各自中文）')
ok(!/draft|signed|confirmed|purchase_return|sale_return/i.test(rowsText), '界面不出现英文枚举')
ok(!/新建|批量|创建/.test(await page.locator('.doc-tools').innerText()), '工具栏只读：无新建 / 无批量')
ok(errs.length === 0, '无运行时 JS 错误' + (errs.length ? '：' + errs.slice(0, 2).join(' | ') : ''))

const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
ok(overflow <= 2, `无横向溢出（差值 ${overflow}px）`)

console.log(`\nRESULT: ${fail === 0 ? 'PASSED' : 'FAILED'} (${pass} passed, ${fail} failed)`)
await browser.close()
server.close()
process.exit(fail === 0 ? 0 : 1)
