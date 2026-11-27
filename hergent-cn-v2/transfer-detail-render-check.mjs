/* v996 / P2 调拨单详情渲染探针：证明详情真渲染、状态机按钮对、且数据诚实。
   判据（全部走 dist 产物 + mock API，不依赖真实后端）：
     · 有数据：单号/双仓名/经办人/明细/换算文案/条码渲染；
     · **金额诚实**：单价与金额为 null ⇒ 显示「—」，绝不出现 ¥0.00；
     · 草稿态显示「提交审核」且提示库存没动；已审待执行态显示「过账」；
     · 审批中态显示审批进度（第 N / M 关）；
     · 无换算规则明细 ⇒ 换算列「—」、小单位量「—」、小单位合计「—」；
     · 上一条/下一条按 has_prev/has_next 决定可用态；
     · 无 pageerror。
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node transfer-detail-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8940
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
const ctx = await browser.newContext({ viewport: { width: 1700, height: 980 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])

const BASE = (status, extra = {}) => ({
  order: {
    id: 1, order_no: 'TF20261124DEMO1', status,
    from_warehouse_id: 3, from_wh_name: '总仓',
    to_warehouse_id: 7, to_wh_name: '刘小顶仓',
    quantity: 36, operator_id: '1', operator_name: '张俊峰',
    auditor_id: '', auditor_name: '', audit_time: '',
    department_id: 0, handling_fee: 0, note: '演示调拨',
    approval_node: 0,
    /* 🔴 首节点 role 给空串：探针不模拟登录（`/api/auth/permissions` 被 mock 成 `{}`，
       `store.user.role` 保持空串）。`canAct` 的判定是 `nd.role === role`，
       用空角色节点才能覆盖「有资格 ⇒ 显示通过/驳回」这条**渲染路径**。
       真实角色矩阵（manager 只能审自己那关、boss 恒可审）由源码契约 G1/G2
       与服务端 `_can_approve` 硬闸保证 —— 探针不假装验证它。 */
    approval_chain: JSON.stringify([{ name: '主管', role: '' }, { name: '老板', role: 'boss' }]),
    reject_reason: '', created_at: '2026-11-24 10:12:33',
    ...extra,
  },
  items: [
    {
      id: 1, product_id: 2, product_name: '蒙牛特仑苏', spec: '12',
      barcode: '6934665091117', unit_label: '盒', quantity: 24,
      unit_price: null, amount: null,
      base_ratio: 12, base_qty: 24, conv_text: '1箱 = 3提 · 12盒',
    },
    {
      id: 2, product_id: 6, product_name: '蒙牛每日鲜语',
      barcode: '', unit_label: '箱', quantity: 12,
      unit_price: null, amount: null,
      base_ratio: 0, base_qty: null, conv_text: '',
    },
  ],
  /* 有一行没换算 ⇒ 小单位合计必须是 null（不给假精确）；金额从不记 ⇒ null */
  totals: { lines: 2, quantity: 36, base_qty: null, amount: null },
  neighbors: { prev_id: 2, prev_no: 'TF-2', next_id: 0, next_no: '', has_prev: true, has_next: false, position: 1, total: 3 },
})

const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
let mockStatus = 'draft'
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) })
  if (/\/api\/psi\/transfer-orders\/\d+$/.test(url)) return json(BASE(mockStatus))
  return json({})
})

async function open (s) {
  mockStatus = s
  /* 🔴 用不同 id 才能保证组件重新挂载取到新 mock（同 hash 同 id 二次 goto 不会重载）。 */
  const id = { draft: 1, approved: 2, pending_approval: 3, completed: 4 }[s] || 9
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer/detail/' + id, { waitUntil: 'networkidle' })
  await page.waitForTimeout(450)
}
const body = () => page.locator('body').innerText()

console.log('\n── A. 有数据：详情渲染 ──')
await open('draft')
let txt = await body()
ok(txt.includes('调拨单详情'), 'A1 页标题渲染')
ok(txt.includes('TF20261124DEMO1'), 'A2 调拨单号渲染')
ok(txt.includes('总仓') && txt.includes('刘小顶仓'), 'A3 双仓（调出/调入）都渲染')
ok(txt.includes('调出仓') && txt.includes('调入仓'), 'A4 双仓标签渲染')
ok(txt.includes('张俊峰'), 'A5 经办人解析成人名渲染')
ok(txt.includes('调拨商品明细'), 'A6 明细区渲染')
ok(txt.includes('蒙牛特仑苏'), 'A7 明细商品名渲染')
ok(txt.includes('1箱 = 3提 · 12盒'), 'A8 混合单位换算文案真渲染')
ok(txt.includes('6934665091117'), 'A9 条码渲染')
ok(txt.includes('演示调拨'), 'A10 备注渲染')
ok(txt.includes('第 1 / 3 张'), 'A11 位置读数渲染')

console.log('\n── B. 金额诚实（null ⇒ —，不是 ¥0.00）──')
ok(!txt.includes('¥0.00'), 'B1 全页不出现 ¥0.00（不把"没记价"渲染成零金额）')
const amtCells = await page.locator('tbody td.num').allInnerTexts()
ok(amtCells.some(x => x.trim() === '—'), 'B2 明细金额列显示 —（实际单元格里有 —）')
const foot = await page.locator('tfoot').innerText()
ok(foot.includes('—'), 'B3 合计行金额/小单位显示 —')

console.log('\n── C. 草稿态：动作 + 提示 ──')
ok(txt.includes('草稿'), 'C1 草稿状态渲染')
const submitBtn = await page.locator('button', { hasText: '提交审核' }).count()
ok(submitBtn > 0, `C2 草稿态显示「提交审核」（实际 ${submitBtn}）`)
ok(txt.includes('库存还没动'), 'C3 草稿态提示：库存还没动')
ok(!(await page.locator('button', { hasText: '过账' }).count()), 'C4 草稿态不显示「过账」')

console.log('\n── D. 已审待执行：过账按钮 ──')
await open('approved')
txt = await body()
ok(txt.includes('已审待执行'), 'D1 已审待执行状态渲染')
ok((await page.locator('button', { hasText: '过账' }).count()) > 0, 'D2 显示「过账」按钮')
ok(!(await page.locator('button', { hasText: '提交审核' }).count()), 'D3 不显示「提交审核」')

console.log('\n── E. 审批中：进度 + 审批按钮 ──')
await open('pending_approval')
txt = await body()
ok(txt.includes('待审批'), 'E1 待审批状态渲染（不是「未知」）')
ok(txt.includes('第 1 / 2 关'), 'E2 审批进度「第 1 / 2 关」渲染')
ok(txt.includes('主管'), 'E3 当前审批节点的人名渲染')
const approveBtn = await page.locator('button', { hasText: '通过' }).count()
const rejectBtn = await page.locator('button', { hasText: '驳回' }).count()
ok(approveBtn > 0 && rejectBtn > 0, `E4 有审批资格时显示 通过/驳回（实际 ${approveBtn}/${rejectBtn}）`)

console.log('\n── F. 已过账：只读 ──')
await open('completed')
txt = await body()
ok(txt.includes('已过账'), 'F1 已过账状态渲染')
ok(!(await page.locator('button', { hasText: '提交审核' }).count()), 'F2 无提交审核')
ok(!(await page.locator('button', { hasText: '过账' }).count()), 'F3 无过账按钮（已过账不可重复过账）')
ok(txt.includes('不可撤销'), 'F4 已过账提示：不可撤销')

console.log('\n── G. 上下一条 ──')
const prevDisabled = await page.locator('button[title*="更近的一张"]').isDisabled()
const nextDisabled = await page.locator('button[title*="更早的一张"]').isDisabled()
ok(!prevDisabled, 'G1 有上一条时可用')
ok(nextDisabled, 'G2 无下一条时禁用')

console.log('\n── H. 无运行时错误 ──')
ok(errs.length === 0, `H1 无 pageerror（实际 ${errs.length}：${errs.slice(0, 2).join('; ')}）`)

console.log(`\n${'─'.repeat(50)}\n通过 ${pass} / 失败 ${fail}\n`)
await browser.close()
server.close()
if (fail > 0) process.exit(1)
