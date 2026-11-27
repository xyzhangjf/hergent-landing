/* v1013 / 阶段 2-1 调拨列表「外壳」渲染探针 —— 证明抽壳后四态与布局真的没破。
   判据（全走 dist 产物 + mock API，不依赖真实后端）：
     · 有数据：筛选卡 / 状态页签 / 表格 / 分页器 四段都在，页签计数还在；
     · 布局：`.inv-page` 仍是 flex 列（这是抽壳最容易塌的一处 —— scoped 样式只命中
       组件自己渲染的节点，壳的根元素拿不到宿主页 scoped 规则）；
     · 空态：`.card` + EmptyState（图标 + 文案 + 动作按钮），且不渲染表格；
     · 错误态：`.state-error` + 「重试」按钮，点它真的重新发请求；
     · 加载态：Skeleton 出现（延迟响应 800ms 截取）；
     · 无 pageerror。
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node psi-list-shell-v1013-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8951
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

const TIERS = { line_count: 1, large: { qty: 2, unit: '箱', unit_kinds: 1 }, medium: { qty: 0, unit: '', unit_kinds: 0 }, small: { qty: 0, unit: '', unit_kinds: 0 }, none_qty: 0, first_product_name: '蒙牛特仑苏纯牛奶 250ml' }
const ROWS = [
  { id: 5, order_no: 'TF20261124f6e7c3', status: 'draft', from_wh_name: '王老板仓', to_wh_name: '刘小顶仓', quantity: 0, product_name: '', product_name_text: '蒙牛特仑苏纯牛奶 250ml', line_count: 1, qty_tiers: TIERS, note: '', created_at: '2026-11-24 12:00:00', operator_id: '4', approval_chain: '[]' },
]
const SUMMARY = { count: 1, tiers: { large: { qty: 2 }, medium: { qty: 0 }, small: { qty: 0 } }, none_orders: 0, empty_orders: 0 }

/* mock 的三个档位：rows / empty / error —— 用变量切换后 reload。 */
let mode = 'rows'
let hits = 0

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
  const json = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(o) })
  if (/\/api\/psi\/transfer-orders\/\d+$/.test(url)) return json({ order: {}, items: [], totals: {}, neighbors: {} })
  if (/\/api\/psi\/transfer-orders(\?|$)/.test(url)) {
    hits++
    if (mode === 'error') return json({ error: '仓库服务暂时不可用，请稍后重试' }, 500)
    if (mode === 'empty') return json({ rows: [], total: 0, counts: { draft: 0, completed: 0, all: 0 }, summary: { count: 0 } })
    return json({ rows: ROWS, total: 1, counts: { draft: 1, completed: 0, all: 1 }, summary: SUMMARY })
  }
  return json({})
})

/* 🔴 必须**先离开再回来**：hash 路由下 `page.goto` 到同一个 `#/...` 不会重新加载页面，
   Vue 组件也不会重新请求 ⇒ 切了 mock 档位却拿到上一档的数据（第一版就栽在这里，
   C/D 两段全红，看着像"空态与错误态没实现"）。 */
const goto = async () => {
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/purchase', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(150)
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer', { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
}
const body = () => page.locator('body').innerText()

/* ══════════════ A. 有数据态：四段都在 ══════════════ */
console.log('\n── A. 有数据态：五段骨架齐全 ──')
await goto()
let txt = await body()
ok(await page.locator('.inv-page').count() === 1, 'A1 根元素 `.inv-page` 存在（由 PsiListShell 渲染）')
ok(await page.locator('.isl-filter').count() === 1, 'A2 筛选卡在')
ok(await page.locator('.psi-tabbar, .main-tabs').count() >= 1, 'A3 状态页签条在')
ok(await page.locator('table.psi-tbl').count() === 1, 'A4 表格在')
ok(await page.locator('.psi-pager').count() === 1, 'A5 分页器在')
ok(/草稿\s*1/.test(txt), 'A6 页签计数仍在（草稿 1）')
ok(await page.locator('.state-error').count() === 0, 'A7 有数据时不出现错误态')

/* ══════════════ B. 布局：抽壳最容易塌的一处 ══════════════ */
console.log('\n── B. 布局（scoped 样式是否真的作用到壳的根元素）──')
const lay = await page.locator('.inv-page').evaluate((el) => {
  const s = getComputedStyle(el)
  return { display: s.display, dir: s.flexDirection, minH: s.minHeight, flexGrow: s.flexGrow }
})
ok(lay.display === 'flex', `B1 .inv-page display=flex（实际 ${lay.display}）`)
ok(lay.dir === 'column', `B2 flex-direction=column（实际 ${lay.dir}）`)
ok(lay.minH === '0px', `B3 min-height=0（实际 ${lay.minH}）`)
const cardGrow = await page.locator('.isl-card').evaluate((el) => getComputedStyle(el).flexGrow)
ok(cardGrow === '1', `B4 表格卡 flex-grow=1（撑满剩余高度，实际 ${cardGrow}）`)
const tblScrollable = await page.locator('.isl-card > .table-wrap').evaluate((el) => {
  const s = getComputedStyle(el)
  return { overflow: s.overflow, maxH: s.maxHeight }
})
ok(/auto|scroll/.test(tblScrollable.overflow), `B5 表体区 overflow=auto（表头/合计行才能冻结，实际 ${tblScrollable.overflow}）`)

/* ══════════════ C. 空态 ══════════════ */
console.log('\n── C. 空态 ──')
mode = 'empty'
await goto()
ok(await page.locator('.state-empty').count() === 1, 'C1 空态组件渲染（`.state-empty`）')
ok(await page.locator('table.psi-tbl').count() === 0, 'C2 空态下不渲染表格')
ok(await page.locator('.se-ic svg').count() >= 1, 'C3 空态图标真的画出来了（不是空 div）')
ok(/还没有调拨单/.test(await body()), 'C4 空态文案是「还没有调拨单。」')
const emptyBtn = page.locator('.es-action')
ok(await emptyBtn.count() === 1, 'C5 空态有新建按钮')
if (await emptyBtn.count()) {
  await emptyBtn.click()
  await page.waitForTimeout(400)
  ok(/#\/inventory\/transfer\/new/.test(page.url()), `C6 点空态按钮真的跳到新建页（实际 ${page.url()}）`)
}

/* ══════════════ D. 错误态 + 重试 ══════════════ */
console.log('\n── D. 错误态 ──')
mode = 'error'
await goto()
ok(await page.locator('.state-error').count() === 1, 'D1 错误态渲染（`.state-error`）')
ok((await body()).includes('重试'), 'D2 有「重试」按钮')
const before = hits
mode = 'rows'
await page.locator('.state-error button').click()
await page.waitForTimeout(700)
ok(hits > before, `D3 点重试真的重新发了请求（${before} → ${hits}）`)
ok(await page.locator('table.psi-tbl').count() === 1, 'D4 重试成功后表格回来了（不用刷新整页）')

/* ══════════════ E. 加载态 ══════════════ */
console.log('\n── E. 加载态 ──')
await page.route('**/api/psi/transfer-orders*', async (route) => {
  await new Promise((r) => setTimeout(r, 1200))
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: ROWS, total: 1, counts: { draft: 1, all: 1 }, summary: SUMMARY }) })
})
await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/purchase', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(200)
await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(450)
ok(await page.locator('.skeleton, .sk, [class*="skeleton"]').count() >= 1, 'E1 加载中显示骨架屏')
ok(await page.locator('.isl-filter').count() === 1, 'E2 加载中筛选区仍可见（不是整页白屏）')
await page.waitForTimeout(1400)

/* ══════════════ F. 无运行时异常 ══════════════ */
console.log('\n── F. 无运行时异常 ──')
ok(errs.length === 0, 'F1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))

console.log('\n────────────────────────────────────────')
console.log(`通过 ${pass} / 失败 ${fail}`)
await browser.close()
server.close()
if (fail) { console.log('🔴 有断言失败'); process.exit(1) }
console.log('✅ 全部通过')
