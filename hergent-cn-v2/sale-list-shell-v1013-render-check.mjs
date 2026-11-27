/* v1013 / 阶段 2-1 销售列表「外壳」渲染探针 —— 证明迁壳后四态、插槽与布局真的没破。
   ---------------------------------------------------------------------------
   为什么销售页要单独一支探针（不能只靠调拨那支）：
     · **空态图标不同**：本页是 `receipt`（销售单），调拨是 `refresh`。
       壳不猜图标，漏传/传错**零报错**，只会静默兜底成齿轮 —— 只能靠断言钉住。
     · **空态文案有四种组合**：`hasFilter` × `销售单 / 退货单`。少一档就会在
       「筛空了」时说「还没有销售单」、在退货视图下说成销售单。
     · **退货视图走另一个端点**（`/api/psi/sale-return-orders`，真表 `return_orders`）。
       迁壳时若把 `_kindReturn` 的判断挪错位置，会静默改数据源。
   判据（dist 产物 + mock API，不依赖真实后端）：
     A 有数据五段骨架 / B 布局 flex 链 / C 空态（无筛选档）/ D 空态（有筛选档 + 退货视图）
     E 错误态 + 重试真的重发 / F 加载态 Skeleton / G 退货视图数据源 / H 无 pageerror
   用法：node sale-list-shell-v1013-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8958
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

const ROW = {
  id: 11, order_no: 'SO202611270001', customer_name: '东津店', status: 'signed',
  total_amount: 1234.5, order_type: 'self', created_at: '2026-11-26 10:00:00',
  operator_name: '程欢欢', has_items: 1, paid_amount: 0, note: '',
}
const RET_ROW = {
  id: 7, order_no: 'SR202611270001', customer_name: '吾悦店', status: 'draft',
  total_amount: 88, order_type: 'self', created_at: '2026-11-25 09:00:00',
  return_amount: 88, note: '',
}
const SUMMARY = { count: 1, order_amount: 1234.5 }

let mode = 'rows'          // rows | empty | error
let delay = 0              // ms（加载态用）
let hits = { sales: 0, returns: 0 }
let lastSalesQuery = ''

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
  if (delay) await new Promise(r => setTimeout(r, delay))
  /* 权限：只给 permissions 列表（`*`），**刻意不给 `permissions_detail`** ——
     `canDo()` 对「不知道」是 fail-open；给了空/缺项的对象反而会把「新建」按钮藏掉，
     那时空态断言会误判成"迁壳把按钮搞丢了"。 */
  if (/\/api\/auth\/permissions/.test(url)) {
    return json({ permissions: ['*'], user: { role: 'boss', display_name: '测试账号' }, plan: 'pro' })
  }
  if (/\/api\/psi\/refs\/customers/.test(url)) return json({ customers: [{ id: 1, name: '东津店' }, { id: 2, name: '吾悦店' }] })
  if (/col-prefs/.test(url)) return json({ pref: null })
  if (/\/api\/psi\/sale-return-orders(\?|$)/.test(url)) {
    hits.returns++
    if (mode === 'error') return json({ error: '退货单读取失败（测试）' }, 500)
    if (mode === 'empty') return json({ rows: [], total: 0, counts: { draft: 0, all: 0 }, summary: { count: 0 } })
    return json({ rows: [RET_ROW], total: 1, counts: { draft: 1, all: 1 }, summary: { count: 1, return_amount: 88 } })
  }
  if (/\/api\/psi\/sale-orders(\?|$)/.test(url)) {
    hits.sales++
    lastSalesQuery = url
    if (mode === 'error') return json({ error: '销售单读取失败（测试）' }, 500)
    if (mode === 'empty') return json({ orders: [], total: 0, counts: { signed: 0, draft: 0, all: 0 }, summary: { count: 0 } })
    return json({ orders: [ROW], total: 1, counts: { signed: 1, draft: 0, all: 1 }, summary: SUMMARY })
  }
  return json({})
})

/* 🔴 hash 路由下 `page.goto` 到同一个 `#/...` 不会重新加载页面 ⇒ 切了 mock 档位
   却拿到上一档的数据。必须先跳到**别的**路由再回来。 */
const goto = async (hash = '/#/inventory/sale') => {
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/purchase', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(150)
  await page.goto('http://127.0.0.1:' + PORT + hash, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
}
const body = () => page.locator('body').innerText()

/* ══════════════ A. 有数据态：五段骨架 ══════════════ */
console.log('\n── A. 有数据态：五段骨架齐全 ──')
await goto()
let txt = await body()
ok(await page.locator('.inv-page').count() === 1, 'A1 根元素 `.inv-page` 存在（由 PsiListShell 渲染）')
ok(await page.locator('.isl-filter').count() === 1, 'A2 筛选卡在（#filter 插槽）')
ok(await page.locator('.psi-tabbar').count() === 1, 'A3 状态页签条在（#tabs 插槽）')
ok(await page.locator('table.psi-tbl').count() === 1, 'A4 表格在')
ok(await page.locator('.psi-pager').count() === 1, 'A5 分页器在（表格卡内部，不是壳的第五段）')
ok(/已签收\s*1/.test(txt) || /已签收/.test(txt), 'A6 页签名还在（已签收）')
ok(await page.locator('.state-error').count() === 0, 'A7 有数据时不出现错误态')
ok(await page.locator('.psi-bres').count() === 0, 'A8 批量结果条初始不渲染（#notice 插槽零内容不占位）')
/* 顺序：筛选 → 页签 → 表格 → 分页。壳把 #filter/#tabs 放在四态之前，顺序错了会让
   加载态把筛选区一起盖掉（用户改不了条件、只能等）。 */
const order = await page.evaluate(() => {
  const y = (sel) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().top) : -1 }
  return { filter: y('.isl-filter'), tabs: y('.psi-tabbar'), card: y('.isl-card'), pager: y('.psi-pager') }
})
ok(order.filter >= 0 && order.filter < order.tabs && order.tabs < order.card && order.card < order.pager,
  `A9 纵向顺序 筛选→页签→表格→分页：${JSON.stringify(order)}`)

/* ══════════════ B. 布局：抽壳最容易塌的一处 ══════════════ */
console.log('\n── B. 布局（scoped 样式是否真的作用到壳的根元素）──')
const lay = await page.locator('.inv-page').evaluate((el) => {
  const s = getComputedStyle(el)
  return { display: s.display, dir: s.flexDirection, minH: s.minHeight }
})
ok(lay.display === 'flex', `B1 .inv-page display=flex（实际 ${lay.display}）`)
ok(lay.dir === 'column', `B2 flex-direction=column（实际 ${lay.dir}）`)
ok(lay.minH === '0px', `B3 min-height=0（实际 ${lay.minH}）`)
const cardGrow = await page.locator('.isl-card').evaluate((el) => getComputedStyle(el).flexGrow)
ok(cardGrow === '1', `B4 表格卡 flex-grow=1（撑满剩余高度，实际 ${cardGrow}）`)
const tbl = await page.locator('.isl-card > .table-wrap').evaluate((el) => {
  const s = getComputedStyle(el)
  return { overflow: s.overflow, h: Math.round(el.getBoundingClientRect().height), cardH: Math.round(el.parentElement.getBoundingClientRect().height) }
})
ok(/auto|scroll/.test(tbl.overflow), `B5 表体区 overflow=auto（表头/合计行才能冻结，实际 ${tbl.overflow}）`)
ok(tbl.h < tbl.cardH, `B6 表体区短于卡片（分页器在卡片内、表头/合计行冻结）：表体 ${tbl.h} < 卡片 ${tbl.cardH}`)

/* ══════════════ C. 空态（无筛选档）══════════════ */
console.log('\n── C. 空态：无筛选（说「还没有销售单」）──')
mode = 'empty'
await goto()
txt = await body()
ok(await page.locator('.state-empty').count() === 1, 'C1 空态组件渲染（`.state-empty`）')
ok(await page.locator('table.psi-tbl').count() === 0, 'C2 空态下不渲染表格')
ok(await page.locator('.se-ic svg').count() >= 1, 'C3 空态图标真的画出来了（不是空 div）')
ok(/还没有销售单/.test(txt), 'C4 文案是「还没有销售单。」（不是采购/调拨那句）')
ok(!/当前条件下没有/.test(txt), 'C5 没有把「有筛选」那一档错用过来')
const emptyBtn = page.locator('.es-action')
ok(await emptyBtn.count() === 1, 'C6 空态有新建按钮（写权限开着）')
ok(/新建销售单/.test(await emptyBtn.innerText()), 'C7 按钮文案跟着入口标题（新建销售单）')
if (await emptyBtn.count()) {
  const before = page.url()
  await emptyBtn.click()
  await page.waitForTimeout(500)
  ok(page.url() !== before && /\/inventory\/sale\//.test(page.url()), `C8 点空态按钮真的跳到建单页（实际 ${page.url()}）`)
}

/* ══════════════ D. 空态（有筛选档 + 退货视图）══════════════ */
console.log('\n── D. 空态：有筛选 / 退货视图（文案不能串）──')
await goto('/#/inventory/sale?type=self_pickup')
txt = await body()
ok(/当前条件下没有销售单/.test(txt), 'D1 带 `type` 入口 ⇒ 说「当前条件下没有销售单。」（hasFilter 档生效）')
ok(!/还没有销售单/.test(txt), 'D2 没有错说成「还没有销售单」')

await goto('/#/inventory/sale?type=self_pickup&kind=return')
txt = await body()
ok(/当前条件下没有退货单/.test(txt), 'D3 退货视图 + 有筛选 ⇒ 说「当前条件下没有退货单。」')
ok(!/销售单。/.test(txt), 'D4 退货视图不说成「销售单」')
ok(hits.returns > 0, `D5 退货视图走的是 return-orders 端点（命中 ${hits.returns} 次）`)

/* ══════════════ E. 错误态 + 重试 ══════════════ */
console.log('\n── E. 错误态 ──')
mode = 'error'
await goto()
ok(await page.locator('.state-error').count() === 1, 'E1 错误态渲染（`.state-error`）')
ok((await body()).includes('重试'), 'E2 有「重试」按钮')
ok(await page.locator('.se-ic svg').count() >= 1, 'E3 错误态图标在')
const before = hits.sales
mode = 'rows'
await page.locator('.state-error button').click()
await page.waitForTimeout(800)
ok(hits.sales > before, `E4 点重试真的重新发了请求（${before} → ${hits.sales}）`)
ok(await page.locator('table.psi-tbl').count() === 1, 'E5 重试成功后表格回来了（不是卡在错误态）')

/* ══════════════ F. 加载态 ══════════════ */
console.log('\n── F. 加载态（壳统一渲染 Skeleton）──')
mode = 'rows'
delay = 900
/* 🔴 同样要先离开再回来：同 hash 的 goto 不重新加载组件 ⇒ 不会发请求 ⇒ 永远看不到 Skeleton。 */
await goto()
ok(await page.locator('.ui-skeleton').count() >= 1, 'F1 加载中渲染 Skeleton（壳那一支）')
ok(await page.locator('.isl-filter').count() === 1, 'F2 加载时筛选卡仍在（不把筛选区一起盖掉）')
await page.waitForTimeout(1200)
delay = 0
ok(await page.locator('table.psi-tbl').count() === 1, 'F3 加载完成后表格出现')

/* ══════════════ G. 退货视图数据源 ══════════════ */
console.log('\n── G. 退货视图（走真退货表，单号不给链接）──')
await goto('/#/inventory/sale?type=self_pickup&kind=return')
ok(await page.locator('table.psi-tbl').count() === 1, 'G1 退货视图表格渲染')
ok(/SR202611270001/.test(await body()), 'G2 显示的是 return-orders 的数据')
ok(await page.locator('a.isl-no').count() === 0, 'G3 退货单号**不是**链接（id 属另一张表，链过去会打开不相干的销售单）')

/* ══════════════ H. 运行时错误 ══════════════ */
console.log('\n── H. 运行时错误 ──')
ok(errs.length === 0, 'H1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))

console.log(`\n通过 ${pass} / 失败 ${fail}`)
await browser.close()
server.close()
if (fail) process.exit(1)
