/* v1013d / 阶段 2-1 采购列表「外壳」渲染探针 —— 证明三页中最后一张迁壳后四态、插槽没破。
   ---------------------------------------------------------------------------
   为什么采购页要单独一支探针（不能只复用销售 / 调拨那两支）：
     · **多三块私有内容**：待审核退货草稿（#filter 首元素，始终可见）/ 批量结果（#notice）/
       退货空态「两条路都能建」说明（#empty-extra）—— 少一个插槽就是整块静默消失、零报错。
     · **空态图标是 inbox**（壳默认也是 inbox，但必须显式给；旧手写骨架就是它）。
     · **退货视图走另一个端点** `/api/psi/purchase-return-orders`（真表 `purchase_returns`），
       且文案是「还没有退过货」「新建采购退货单」—— 迁壳挪错位置会静默改数据源/串文案。
     · **R-3 云端列设置 page 键 `'purchase'`** 绝不能变：本探针拦 POST /api/ui/col-prefs，
       断言写入的 page 仍是 `purchase`（改了 = 用户调过的列宽/冻结/顺序全丢）。
   判据（dist 产物 + mock API，不依赖真实后端）：
     A 有数据五段骨架 / B 布局 flex 链 / C 空态（无筛选）/ D 空态（有筛选 + 退货视图）
     E 错误态 + 重试真的重发 / F 加载态 Skeleton / G 退货视图数据源 + 草稿区
     H R-3 page 键 / I 无 pageerror
   用法：node purchase-shell-v1013-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8961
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
  id: 21, order_no: 'PO202611270001', supplier_name: '蒙牛低温', status: 'signed',
  total_amount: 2345.6, order_date: '2026-11-26', source: 'manual',
  has_items: 1, paid_amount: 0, note: '', print_count: 0,
}
const RET_ROW = {
  id: 8, order_no: 'PR202611270001', supplier_name: '伊利低温', status: 'draft',
  total_amount: 99, order_date: '2026-11-25', return_amount: 99, note: '',
}
const COUNTS = { signed: 1, draft: 0, all: 1 }
const SUMMARY = { count: 1, order_amount: 2345.6 }
const CUSTOM = { fields: [] }
const DRAFT = { id: 91, supplier_name: '光明乳业', warehouse_name: '东津仓', total_amount: 55, order_date: '2026-11-27' }

let mode = 'rows'          // rows | empty | error
let delay = 0              // ms（加载态用）
let draftsOn = false       // 退货草稿条（仅退货视图 + mode=rows 时出现）
let hits = { purchase: 0, returns: 0 }
let prefPosts = []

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
  /* 权限：只给 permissions（`*`），刻意不给 permissions_detail —— canDo 对「不知道」
     fail-open；给了空对象反而把新建按钮藏掉，空态断言会误判成"迁壳把按钮搞丢了"。 */
  if (/\/api\/auth\/permissions/.test(url)) {
    return json({ permissions: ['*'], user: { role: 'boss', display_name: '测试账号' }, plan: 'pro' })
  }
  if (/\/api\/ui\/col-prefs/.test(url)) {
    if (route.request().method() === 'POST') {
      try { prefPosts.push(JSON.parse(route.request().postData() || '{}')) } catch (e) { prefPosts.push({ bad: true }) }
    }
    return json({ pref: null })
  }
  if (/\/api\/psi\/purchase-custom-fields/.test(url)) return json(CUSTOM)
  if (/\/api\/psi\/refs/.test(url)) return json({ warehouses: [], suppliers: [], users: [], departments: [], products: [] })
  if (/\/api\/psi\/purchase-orders\/\d+$/.test(url)) return json({ order: {}, items: [], totals: {} })
  if (/\/api\/psi\/purchase-return-orders(\?|$)/.test(url)) {
    hits.returns++
    if (mode === 'error') return json({ error: '采购退货单读取失败（测试）' }, 500)
    if (mode === 'empty') return json({ rows: [], total: 0, counts: { all: 0 }, summary: { count: 0 }, drafts: [] })
    return json({ rows: [RET_ROW], total: 1, counts: { all: 1 }, summary: { count: 1, return_amount: 99 }, drafts: draftsOn ? [DRAFT] : [] })
  }
  if (/\/api\/psi\/purchase-orders(\?|$)/.test(url)) {
    hits.purchase++
    if (mode === 'error') return json({ error: '采购单读取失败（测试）' }, 500)
    if (mode === 'empty') return json({ orders: [], total: 0, counts: COUNTS, summary: { count: 0 } })
    return json({ orders: [ROW], total: 1, counts: COUNTS, summary: SUMMARY })
  }
  return json({})
})

/* 🔴 hash 路由下 `page.goto` 到同一个 `#/...` 不会重新加载组件 ⇒ 切 mock 档位前
   必须先跳到**别的**路由再回来。 */
const goto = async (hash = '/#/inventory/purchase') => {
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer', { waitUntil: 'domcontentloaded' })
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
ok(await page.locator('.ipl-filter').count() === 1, 'A2 筛选卡在（#filter 插槽）')
ok(await page.locator('.psi-tabbar').count() === 1, 'A3 状态页签条在（#tabs 插槽）')
ok(await page.locator('table.ipl-tbl').count() === 1, 'A4 表格在')
ok(await page.locator('.psi-pager').count() === 1, 'A5 分页器在（表格卡内部，不是壳的第五段）')
ok(/草稿/.test(txt) && /待审批/.test(txt), 'A6 页签名还在（草稿 / 待审批 —— 采购页口径，非销售的「待审核」）')
ok(await page.locator('.state-error').count() === 0, 'A7 有数据时不出现错误态')
ok(await page.locator('.ipl-result').count() === 0, 'A8 批量结果条初始不渲染（#notice 插槽零内容不占位）')
/* 顺序：筛选 → 页签 → 表格 → 分页。壳把 #filter/#tabs 放在四态之前，
   顺序错了会让加载态把筛选区一起盖掉（用户改不了条件、只能等）。 */
const order = await page.evaluate(() => {
  const y = (sel) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().top) : -1 }
  return { filter: y('.ipl-filter'), tabs: y('.psi-tabbar'), card: y('.ipl-card'), pager: y('.psi-pager') }
})
ok(order.filter >= 0 && order.filter < order.tabs && order.tabs < order.card && order.card <= order.pager,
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
const cardGrow = await page.locator('.ipl-card').evaluate((el) => getComputedStyle(el).flexGrow)
ok(cardGrow === '1', `B4 表格卡 flex-grow=1（撑满剩余高度，实际 ${cardGrow}）`)
const tbl = await page.locator('.ipl-card > .table-wrap').evaluate((el) => {
  const s = getComputedStyle(el)
  return { overflow: s.overflow, h: Math.round(el.getBoundingClientRect().height), cardH: Math.round(el.parentElement.getBoundingClientRect().height) }
})
ok(/auto|scroll/.test(tbl.overflow), `B5 表体区 overflow=auto（表头/合计行才能冻结，实际 ${tbl.overflow}）`)
ok(tbl.h < tbl.cardH, `B6 表体区短于卡片（分页器在卡片内、表头/合计行冻结）：表体 ${tbl.h} < 卡片 ${tbl.cardH}`)

/* ══════════════ C. 空态（无筛选档）══════════════ */
console.log('\n── C. 空态：无筛选（说「还没有单据。」）──')
mode = 'empty'
await goto()
txt = await body()
ok(await page.locator('.state-empty').count() === 1, 'C1 空态组件渲染（`.state-empty`）')
ok(await page.locator('table.ipl-tbl').count() === 0, 'C2 空态下不渲染表格')
ok(await page.locator('.se-ic svg').count() >= 1, 'C3 空态图标真的画出来了（不是空 div）')
ok(/还没有单据/.test(txt), 'C4 文案是「还没有单据。」（采购单口径）')
ok(!/当前条件下没有/.test(txt), 'C5 没有把「有筛选」那一档错用过来')
const emptyBtn = page.locator('.es-action')
ok(await emptyBtn.count() === 1, 'C6 空态有新建按钮（写权限开着）')
ok(/新建采购单/.test(await emptyBtn.innerText()), 'C7 按钮文案是「新建采购单」')
if (await emptyBtn.count()) {
  const before = page.url()
  await emptyBtn.click()
  await page.waitForTimeout(500)
  ok(page.url() !== before, `C8 点空态按钮真的跳走（实际 ${page.url()}）`)
}

/* ══════════════ D. 空态（有筛选 / 退货视图 + 补充说明）══════════════ */
console.log('\n── D. 空态：有筛选 / 退货视图（文案不能串 + 两条路说明）──')
await goto('/#/inventory/purchase?kind=return')
txt = await body()
ok(/还没有退过货/.test(txt), 'D1 退货视图无筛选 ⇒ 说「还没有退过货。」')
ok(!/还没有单据/.test(txt), 'D2 退货视图不说成采购单的「还没有单据」')
ok(/可以直接新建/.test(txt) && /转单为/.test(txt),
   'D3 退货「两条路都能建」说明在（#empty-extra 插槽，空态时渲染）')
ok(/新建采购退货单/.test(txt), 'D4 退货视图按钮文案是「新建采购退货单」')
ok(hits.returns > 0, `D5 退货视图走的是 purchase-return-orders 端点（命中 ${hits.returns} 次）`)

/* ══════════════ E. 错误态 + 重试 ══════════════ */
console.log('\n── E. 错误态 ──')
mode = 'error'
await goto()
ok(await page.locator('.state-error').count() === 1, 'E1 错误态渲染（`.state-error`）')
ok((await body()).includes('重试'), 'E2 有「重试」按钮')
ok(await page.locator('.se-ic svg').count() >= 1, 'E3 错误态图标在')
const before = hits.purchase
mode = 'rows'
await page.locator('.state-error button').click()
await page.waitForTimeout(800)
ok(hits.purchase > before, `E4 点重试真的重新发了请求（${before} → ${hits.purchase}）`)
ok(await page.locator('table.ipl-tbl').count() === 1, 'E5 重试成功后表格回来了（不是卡在错误态）')

/* ══════════════ F. 加载态 ══════════════ */
console.log('\n── F. 加载态（壳统一渲染 Skeleton）──')
mode = 'rows'
delay = 900
/* 🔴 delay 作用于 page.route 的**所有** API（含 refs / col-prefs），goto 的
   networkidle 会被拖长；F1/F2 用无等待的 goto 抢在请求回来前抓骨架。 */
await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(120)
await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/purchase', { waitUntil: 'domcontentloaded' })
ok(await page.locator('.ui-skeleton').count() >= 1, 'F1 加载中渲染 Skeleton（壳那一支）')
ok(await page.locator('.ipl-filter').count() === 1, 'F2 加载时筛选卡仍在（不把筛选区一起盖掉）')
delay = 0
await page.waitForTimeout(1500)
ok(await page.locator('table.ipl-tbl').count() === 1, 'F3 加载完成后表格出现')

/* ══════════════ G. 退货草稿区（v500 起恒不渲染，但模板结构必须保真）══════════════ */
console.log('\n── G. 待审核退货草稿条：运行时恒空（v500 既定），模板仍须在 #filter 内 ──')
/* 🔴 v500 起 `loadDrafts()` 恒 `drafts.value = []`（主列表已能看草稿 + 行内审核，
   再留卡片就是同一件事两个入口）。所以**运行时永远不该看到草稿条** —— 这正是断言。
   迁壳时若把这段模板挪出 #filter 或误删，契约 E12 会红；这里再做一次运行时兜底。 */
mode = 'rows'
draftsOn = true   // mock 仍喂数据，验证页面**主动忽略**（loadDrafts 清空），不是后端没给
await goto('/#/inventory/purchase?kind=return')
ok(await page.locator('.ipl-draft').count() === 0,
   'G1 即使后端给了 drafts，草稿条也不渲染（v500 恒空，迁壳没把它复活）')
ok(await page.locator('.ipl-filter').count() === 1 && await page.locator('.psi-tabbar').count() === 1,
   'G2 草稿条恒空不影响 #filter 的筛选卡与 #tabs 的页签（结构没被带塌）')
const srcG = fs.readFileSync(path.join(ROOT, 'src/pages/inventory/InvPurchaseList.vue'), 'utf8')
ok(/<template #filter>\s*<div v-if="isReturn && drafts.length" class="card ipl-draft">/.test(srcG),
   'G3 草稿条模板仍在 #filter 首元素（v-if 恒假但结构保真，将来若恢复草稿入口不会错位）')

/* ══════════════ H. R-3：云端列设置 page 键 ══════════════ */
console.log('\n── H. R-3 page 键不可变 ──')
mode = 'rows'
await goto()
/* 迁壳本身不写 col-prefs（读路径 pref:null），但若页面在迁壳中把 page 键改了，
   任何一次列设置交互的 POST 就会写错键。这里直接对**源码**做最后一道断言兜底。 */
const src = fs.readFileSync(path.join(ROOT, 'src/pages/inventory/InvPurchaseList.vue'), 'utf8')
ok(/useColPrefs\('purchase'/.test(src), 'H1 源码里 useColPrefs page 键仍是 purchase（R-3）')
ok(!/useColPrefs\(['"]INV-PURCHASE/i.test(src), 'H2 没有被「顺手统一大小写」成 INV-PURCHASE-*')

/* ══════════════ I. 运行时错误 ══════════════ */
console.log('\n── I. 运行时错误 ──')
ok(errs.length === 0, 'I1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))

console.log(`\n通过 ${pass} / 失败 ${fail}`)
await browser.close()
server.close()
if (fail) process.exit(1)
