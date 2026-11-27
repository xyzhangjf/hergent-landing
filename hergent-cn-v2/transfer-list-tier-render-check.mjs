/* v997 / P2+P3 调拨列表渲染探针：证明「分档数量 / 商品名回退 / 备注小标 / 分档合计 /
   未计入警示 / 勾选浮条」在 **dist 产物**里真的渲染出来（不是源码里有字就算）。
   判据（全部走 dist + mock API，不依赖真实后端）：
     · 数量列渲染成「2箱 24盒」（单位名唯一时用真实单位，不用 大/中/小）；
     · 单位为空的**历史单**渲染「12（未记单位）」，不混进三档；
     · 商品列在单头为空时回退明细首行名，多行补「等 N 种」；
     · 单号旁有「备注」小标（备注列被隐藏也能看见）；
     · 合计行渲染「2大 24小」+ 未计入警示行；
     · 勾选后浮条出现并报出条数；
     · 「商品」「数量」两列表头**不再有排序指示器**（假排序已下架）；
     · 无 pageerror。
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node transfer-list-tier-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8942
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

const TIERS_MIXED = {
  line_count: 2,
  large:  { qty: 2,  unit: '箱', unit_kinds: 1 },
  medium: { qty: 0,  unit: '',   unit_kinds: 0 },
  small:  { qty: 24, unit: '盒', unit_kinds: 1 },
  none_qty: 0,
  first_product_name: '蒙牛特仑苏纯牛奶 250ml',
}
const TIERS_HISTORIC = {
  line_count: 1,
  large:  { qty: 0, unit: '', unit_kinds: 0 },
  medium: { qty: 0, unit: '', unit_kinds: 0 },
  small:  { qty: 0, unit: '', unit_kinds: 0 },
  none_qty: 12,
  first_product_name: 'CD杯8杯',
}
const ROWS = [
  {
    id: 5, order_no: 'TF20261124f6e7c3', status: 'draft',
    from_wh_name: '王老板仓', to_wh_name: '刘小顶仓',
    quantity: 0, product_name: '',
    product_name_text: '蒙牛特仑苏纯牛奶 250ml',
    line_count: 2, qty_tiers: TIERS_MIXED,
    note: '客户临时改地址', created_at: '2026-11-24 12:00:00',
    operator_id: '4', approval_chain: '[]',
  },
  {
    id: 1, order_no: 'TF202610128eb657', status: 'completed',
    from_wh_name: '王老板仓', to_wh_name: '刘小顶仓',
    quantity: 0, product_name: '',
    product_name_text: 'CD杯8杯',
    line_count: 1, qty_tiers: TIERS_HISTORIC,
    note: '', created_at: '2026-10-12 18:57:21',
    operator_id: '4', approval_chain: '[]',
  },
]
const SUMMARY = {
  count: 2,
  tiers: { large: { qty: 2 }, medium: { qty: 0 }, small: { qty: 24 } },
  none_orders: 1,
  empty_orders: 0,
}

const server = await serve()
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1700, height: 980 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])

const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })
  /* 列表端点带 query；详情端点是 /transfer-orders/<数字>。顺序不能反，否则详情正则先吃掉。 */
  if (/\/api\/psi\/transfer-orders\/\d+$/.test(url)) return json({ order: {}, items: [], totals: {}, neighbors: {} })
  if (/\/api\/psi\/transfer-orders(\?|$)/.test(url)) {
    return json({ rows: ROWS, total: 2, counts: { draft: 1, completed: 1, all: 2 }, summary: SUMMARY })
  }
  return json({})
})

await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer', { waitUntil: 'networkidle' })
await page.waitForTimeout(600)

const body = () => page.locator('body').innerText()
const rowText = (i) => page.locator('tbody tr').nth(i).innerText()

console.log('\n── A. 数量分档 ──')
let txt = await body()
ok(txt.includes('2箱 24盒'), 'A1 数量列渲染「2箱 24盒」（单位名唯一 ⇒ 用真实单位）')
/* 🔴 合计跨单据、单位名必然混杂 ⇒ 只能用 大/中/小，**不能**沿用行内的「2箱」。
   这条断言就是盯这个：合计里出现「箱」说明「把第一张单的单位冒充全体」的 bug 回来了。 */
{
  const ft = await page.locator('tfoot').innerText()
  ok(ft.includes('2大') && ft.includes('24小') && !ft.includes('2箱'),
     'A2 合计用 大/小 而不是行内单位名')
}
ok(txt.includes('12（未记单位）'), 'A3 历史单渲染「12（未记单位）」，不混进三档')
ok(/2箱 24盒/.test(await rowText(0)), 'A4 首行就是分档文本（不是 0）')

console.log('\n── B. 商品名回退与备注小标 ──')
ok((await rowText(0)).includes('等 2 种'), 'B1 多行商品补「等 2 种」')
ok((await rowText(1)).includes('CD杯8杯'), 'B2 单行商品直接显示明细首行名')
ok((await rowText(0)).includes('备注'), 'B3 有备注的行显示「备注」小标')
ok(!(await rowText(1)).includes('备注'), 'B4 无备注的行不显示小标（不是每行都挂）')

console.log('\n── C. 合计与未计入警示 ──')
const foot = await page.locator('tfoot').innerText()
ok(foot.includes('2大'), 'C1 合计大档 = 2大')
ok(foot.includes('24小'), 'C2 合计小档 = 24小')
ok(foot.includes('未计入'), 'C3 有未计入单据时显示警示行')
ok(/另有\s*1\s*张单据/.test(foot), 'C4 警示行说清是 1 张')

console.log('\n── D. 假排序已下架 ──')
ok(await page.locator('th', { hasText: '数量' }).locator('.isl-sort-ind').count() === 0,
   'D1 数量列表头无排序指示器')
ok(await page.locator('th', { hasText: '商品' }).locator('.isl-sort-ind').count() === 0,
   'D2 商品列表头无排序指示器')
ok(await page.locator('th', { hasText: '单号' }).locator('.isl-sort-ind').count() === 1,
   'D3 单号列仍可排序（不是把排序全砍了）')

console.log('\n── E. 勾选浮条 ──')
ok(await page.locator('.isl-selbar').count() === 0, 'E1 未勾选时不显示浮条')
await page.locator('tbody tr input[type=checkbox]').first().check()
await page.waitForTimeout(250)
ok(await page.locator('.isl-selbar').count() === 1, 'E2 勾选后浮条出现')
const bar = await page.locator('.isl-selbar').innerText()
ok(/已选择\s*1\s*条记录/.test(bar), 'E3 浮条报出已选条数')
ok(bar.includes('批量过账') && bar.includes('追加备注'), 'E4 浮条带两个批量动作')
ok(bar.includes('取消选择'), 'E5 浮条有取消选择出口')
await page.locator('.isl-selbar button', { hasText: '取消选择' }).click()
await page.waitForTimeout(250)
ok(await page.locator('.isl-selbar').count() === 0, 'E6 取消选择后浮条消失')

console.log('\n── F. 无运行时异常 ──')
ok(errs.length === 0, 'F1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))

console.log('\n────────────────────────────────────────')
console.log(`通过 ${pass} / 失败 ${fail}`)
await browser.close()
server.close()
if (fail) { console.log('🔴 有断言失败'); process.exit(1) }
console.log('✅ 全部通过')
