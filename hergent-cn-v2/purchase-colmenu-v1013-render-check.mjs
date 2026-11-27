/* v1013 / 阶段 2-1 采购列表「列设置面板」迁入共享件 —— 渲染与交互探针。
   判据（全走 dist 产物 + mock API，不依赖真实后端）：
     A 面板骨架：五列齐全（勾选 / 排序 / 列名称 / 冻结列 / 调整顺序）
     B 自定义字段插槽：只有 `custom` 行出现「改名 / 删除」，普通行一个都没有
     C 说明文案：用本页定制那句（提到「自定义字段」「恢复默认」），不是共享件默认那句
     D #extra 区块：「自定义字段（即时生效）」+「新增字段」+「恢复默认（顺序与冻结列）」
     E 底栏只有三项（恢复默认勾选 / 关闭 / 保存）—— 没传 on-reset-layout 就该少一个按钮
     F 保存：取消勾选「备注」→ 保存 → 表头真的少一列，且向云端 POST 了新 cfg
     G 放弃：取消勾选「仓库」→ 点「关闭」→ 表头仍有「仓库」（草稿不得泄漏）
     H 恢复默认勾选：回到本页默认口径（备注=开、单据来源=关），不是"全勾上"
     I 拖拽换序：拖动后表头顺序跟着变
     J 冻结：点供应商的开关 → 该列表头带 psi-frz-4（第二冻结位）
     K 无 pageerror
   🔴 必须从 dist/ 起服务（源码根裸 import 'vue' 会假阴性）。
   用法：node purchase-colmenu-v1013-render-check.mjs
*/
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(ROOT, 'dist')
const PORT = 8953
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
  id: 901, order_no: 'PO20261127001', supplier_id: 3, supplier_name: '蒙牛华中乳业',
  supplier_category: '厂家', warehouse_name: '主仓', status: 'signed', source: 'manual',
  total_qty: 120, total_amount: 38400, received_amount: 0, paid_amount: 20000, unpaid_amount: 18400,
  audit_time: '2026-11-26 10:20:00', order_date: '2026-11-26', creator_name: '张俊峰',
  note: '月底冲量', print_count: 2, has_items: 1, extra: {},
}
const SUMMARY = { count: 1, order_amount: 38400, return_amount: 0, total_qty: 120 }
const COUNTS = { all: 1, draft: 0, pending: 0, signed: 1, cancelled: 0 }
/** 两个自定义字段 —— 用来验 `#name-extra` 只在 `custom` 行渲染。 */
const CUSTOM = { columns: { custom: [
  { key: 'p_cust001', label: '客户订单号', type: 'text' },
  { key: 'p_cust002', label: '运费', type: 'number' },
] } }

const posts = []
const server = await serve()
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1000 } })
await ctx.addCookies([{ name: 'hergent_auth', value: '1', domain: '127.0.0.1', path: '/' }])

const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))
await page.route('**/api/**', async (route) => {
  const url = route.request().url()
  const json = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(o) })
  if (/\/api\/ui\/col-prefs/.test(url)) {
    if (route.request().method() === 'POST') {
      try { posts.push(JSON.parse(route.request().postData() || '{}')) } catch (e) { posts.push({ bad: true }) }
    }
    return json({ pref: null })
  }
  if (/\/api\/psi\/purchase-custom-fields/.test(url)) return json(CUSTOM)
  if (/\/api\/psi\/refs/.test(url)) return json({ warehouses: [], suppliers: [], users: [], departments: [], products: [] })
  if (/\/api\/psi\/purchase-orders\/\d+$/.test(url)) return json({ order: {}, items: [], totals: {} })
  if (/\/api\/psi\/purchase-orders(\?|$)/.test(url)) {
    return json({ orders: [ROW], total: 1, counts: COUNTS, summary: SUMMARY })
  }
  return json({})
})

/* 🔴 hash 路由下 `page.goto` 同一 URL 不会重新挂载组件 ⇒ 先离开再回来（v1013 踩过）。 */
async function openPage () {
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/transfer', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(120)
  await page.goto('http://127.0.0.1:' + PORT + '/#/inventory/purchase', { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
}
const THS = () => page.$$eval('table.ipl-tbl thead tr th', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))
const openPanel = async () => {
  await page.locator('button.col-cfg.gear').click()
  await page.waitForSelector('.col-set-modal', { timeout: 4000 })
  await page.waitForTimeout(250)
}
const rowOf = (label) => page.locator('.col-set-tbl tbody tr').filter({ has: page.locator('.cs-name', { hasText: label }) }).first()

await openPage()

/* ══════════════ A. 面板骨架 ══════════════ */
console.log('\n── A. 面板骨架（共享件五列）──')
await openPanel()
const heads = await page.$$eval('.col-set-tbl thead th', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))
ok(heads.length === 5, `A1 表头 5 列：${JSON.stringify(heads)}`)
ok(heads[2] === '列名称', 'A2 第三列是「列名称」')
ok(heads[3].indexOf('冻结列') === 0, 'A3 第四列是「冻结列」（本页传了 on-Freeze）')
ok(heads[4] === '调整顺序', 'A4 第五列是「调整顺序」（本页传了 on-Reorder）')
ok(await page.locator('.col-set-overlay').count() === 1, 'A5 遮罩在（Teleport 到 body 后仍能找到）')
const nRows = await page.locator('.col-set-tbl tbody tr').count()
ok(nRows >= 15, `A6 列清单行数 ${nRows}（含固定列与自定义字段）`)
ok(await page.locator('.col-set-tbl tbody tr').first().locator('.cs-tag').innerText() === '固定', 'A7 首行是固定列（显示「固定」标签）')
ok(await page.locator('.col-set-tbl tbody tr').first().locator('input[type=checkbox]').isDisabled(), 'A8 固定列勾选框禁用')

/* ══════════════ B. 自定义字段插槽 ══════════════ */
console.log('\n── B. #name-extra 插槽（只有 custom 行有改名/删除）──')
const custRow = rowOf('客户订单号')
ok(await custRow.count() === 1, 'B1 自定义字段「客户订单号」在清单里')
ok((await custRow.locator('.ipl-cm-i').innerText()) === '改名', 'B2 自定义行有「改名」')
ok(await custRow.locator('.col-menu-del').count() === 1, 'B3 自定义行有删除按钮')
const normalRow = rowOf('供应商')
ok(await normalRow.locator('.ipl-cm-i').count() === 0, 'B4 普通行没有「改名」（插槽按 custom 判断，不是每行都画）')
ok(await normalRow.locator('.col-menu-del').count() === 0, 'B5 普通行没有删除按钮')

/* ══════════════ C. 说明文案 / D. extra 区块 ══════════════ */
console.log('\n── C/D. 说明文案与自定义字段区块 ──')
const note = await page.locator('.col-set-note').innerText()
ok(note.indexOf('自定义字段') >= 0 && note.indexOf('恢复默认') >= 0, 'C1 说明文案是本页定制那句（提到自定义字段与恢复默认）')
ok(await page.locator('.col-set-extra').count() === 1, 'D1 #extra 区块在')
const extraTxt = await page.locator('.col-set-extra').innerText()
ok(extraTxt.indexOf('自定义字段（即时生效）') >= 0, 'D2 有「自定义字段（即时生效）」标题')
ok(await page.locator('.col-set-extra button', { hasText: '新增字段' }).count() === 1, 'D3 有「新增字段」按钮')
ok(await page.locator('.col-set-extra button', { hasText: '恢复默认（顺序与冻结列）' }).count() === 1, 'D4 有「恢复默认（顺序与冻结列）」')
/* note 与 extra 的相对顺序：extra 在说明文案之前（否则说明会夹在字段表单中间） */
const yExtra = await page.locator('.col-set-extra').evaluate(el => el.getBoundingClientRect().top)
const yNote = await page.locator('.col-set-note').evaluate(el => el.getBoundingClientRect().top)
ok(yExtra < yNote, 'D5 extra 区块排在说明文案上方')

/* ══════════════ E. 底栏三项 ══════════════ */
console.log('\n── E. 底栏按钮 ──')
const btns = await page.$$eval('.col-set-ft button', els => els.map(e => e.innerText.trim()))
ok(btns.length === 3, `E1 底栏 3 个按钮：${JSON.stringify(btns)}`)
ok(btns[0] === '恢复默认勾选' && btns[1] === '关闭' && btns[2] === '保存', 'E2 顺序与文案正确')
ok(btns.indexOf('恢复默认顺序') < 0, 'E3 没有「恢复默认顺序」（未传 on-reset-layout ⇒ 不出现第二个重置按钮）')
ok(await page.locator('.col-set-ft .cs-btn-primary').isDisabled(), 'E4 没改动时「保存」禁用')

/* ══════════════ F. 保存（取消勾选备注） ══════════════ */
console.log('\n── F. 保存：取消勾选「备注」──')
const beforeF = await THS()
ok(beforeF.some(t => t.indexOf('备注') === 0), 'F0 初始表头有「备注」')
await rowOf('备注').locator('input[type=checkbox]').click()
await page.waitForTimeout(120)
ok(!(await page.locator('.col-set-ft .cs-btn-primary').isDisabled()), 'F1 改了之后「保存」可点')
await page.locator('.col-set-ft .cs-btn-primary').click()
await page.waitForTimeout(500)
ok(await page.locator('.col-set-modal').count() === 0, 'F2 保存后面板关闭')
const afterF = await THS()
ok(!afterF.some(t => t.indexOf('备注') === 0), 'F3 表头「备注」列真的消失')
ok(afterF.length === beforeF.length - 1, `F4 表头少一列（${beforeF.length} → ${afterF.length}）`)
await page.waitForTimeout(900)   // 云端 push 有 debounce
const fPost = posts.filter(p => p && p.page === 'purchase').pop()
ok(!!fPost, 'F5 向云端提交了新配置（page=purchase）')
ok(fPost && fPost.cfg && fPost.cfg.vis && fPost.cfg.vis.note === false, 'F6 提交的 cfg.vis.note === false')
ok(fPost && Array.isArray(fPost.cfg.order) && typeof fPost.cfg.frozen === 'string', 'F7 cfg 三件套齐全（order/vis/frozen）')

/* ══════════════ G. 关闭即放弃 ══════════════ */
console.log('\n── G. 放弃：取消勾选「仓库」后点关闭 ──')
await openPanel()
await rowOf('仓库').locator('input[type=checkbox]').click()
await page.waitForTimeout(120)
await page.locator('.col-set-ft button', { hasText: '关闭' }).click()
await page.waitForTimeout(400)
const afterG = await THS()
ok(afterG.some(t => t.indexOf('仓库') === 0), 'G1 关闭后「仓库」列仍在（草稿被丢弃，没泄漏到真实列状态）')
ok(await page.locator('.col-set-ft .cs-btn-primary').count() === 0, 'G2 面板确实关了')

/* ══════════════ H. 恢复默认勾选（口径必须与本页一致） ══════════════ */
console.log('\n── H. 恢复默认勾选（默认口径 = on===true，不是全勾）──')
await openPanel()
const chk = async (label) => rowOf(label).locator('input[type=checkbox]').isChecked()
await rowOf('单据来源').locator('input[type=checkbox]').click()   // 先勾上一个默认收起的
await page.waitForTimeout(100)
ok(await chk('单据来源'), 'H1 「单据来源」已被手动勾上')
await page.locator('.col-set-ft button', { hasText: '恢复默认勾选' }).click()
await page.waitForTimeout(200)
ok(!(await chk('单据来源')), 'H2 「恢复默认勾选」把它退回**默认收起**（不是"全勾上"）')
ok(await chk('备注'), 'H3 默认显示的列（备注）回到勾上')
const allChk = await page.$$eval('.col-set-tbl tbody tr', trs => trs.filter(tr => tr.querySelector('td.cs-chk input').checked).length)
ok(allChk < 20, `H4 勾上的是默认 15 列那一档（实测 ${allChk} 列），不是全部 ${nRows} 列`)
await page.locator('.col-set-ft button', { hasText: '关闭' }).click()
await page.waitForTimeout(300)

/* ══════════════ I. 拖拽换序 ══════════════ */
console.log('\n── I. 拖拽换序 ──')
await openPanel()
const orderBefore = await page.$$eval('.col-set-tbl tbody tr .cs-name', els => els.map(e => e.innerText.split('\n')[0].replace('固定', '').trim()))
const iFrom = orderBefore.indexOf('状态')
const iTo = orderBefore.indexOf('订单数量')
ok(iFrom > 0 && iTo > 0, `I0 找到「状态」(${iFrom}) 与「订单数量」(${iTo})`)
await page.evaluate(({ from, to }) => {
  const trs = [...document.querySelectorAll('.col-set-tbl tbody tr')]
  const dt = new DataTransfer()
  trs[from].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
  trs[to].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
  trs[to].dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }))
}, { from: iFrom, to: iTo })
await page.waitForTimeout(400)
const orderAfter = await page.$$eval('.col-set-tbl tbody tr .cs-name', els => els.map(e => e.innerText.split('\n')[0].replace('固定', '').trim()))
ok(orderAfter.indexOf('状态') !== iFrom, `I1 面板里的顺序变了（状态 ${iFrom} → ${orderAfter.indexOf('状态')}）`)
await page.locator('.col-set-ft button', { hasText: '关闭' }).click()
await page.waitForTimeout(500)
const thsAfterDrag = await THS()
const iThQty = thsAfterDrag.findIndex(t => t.indexOf('订单数量') === 0)
const iThStatus = thsAfterDrag.findIndex(t => t.indexOf('状态') === 0)
ok(iThStatus === iThQty - 1, `I2 表头「状态」已移到「订单数量」之前（拖拽即时生效，无需保存）：订单数量@${iThQty} 状态@${iThStatus}`)

/* ══════════════ J. 冻结列 ══════════════ */
console.log('\n── J. 冻结列（第二冻结位）──')
await openPanel()
const fzRow = rowOf('供应商')
await fzRow.locator('.cs-sw').click()
await page.waitForTimeout(300)
ok(await fzRow.locator('.cs-sw').getAttribute('aria-checked') === 'true', 'J1 供应商开关变为开')
ok(await page.locator('.col-set-tbl tbody tr').first().locator('.cs-sw').getAttribute('aria-checked') === 'true', 'J2 恒冻结列（单据编号）恒显示为开')
ok(await page.locator('.col-set-tbl tbody tr').first().locator('.cs-sw').isDisabled(), 'J3 恒冻结列开关不可点')
await page.locator('.col-set-ft button', { hasText: '关闭' }).click()
await page.waitForTimeout(600)
const fzCls = await page.$$eval('table.ipl-tbl thead tr th', els => els.map(e => ({ t: e.innerText.trim(), c: e.className })))
ok(fzCls.some(x => x.t.indexOf('供应商') === 0 && x.c.indexOf('psi-frz-4') >= 0), 'J4 表头「供应商」带 psi-frz-4（落在第二冻结位）')
ok(await page.locator('.col-set-modal').count() === 0, 'J5 面板已关')

/* ══════════════ K. 无 pageerror ══════════════ */
console.log('\n── K. 运行时错误 ──')
ok(errs.length === 0, 'K1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))
await page.screenshot({ path: '/tmp/purchase-colmenu-v1013.png' })

console.log(`\n通过 ${pass} / 失败 ${fail}`)
await browser.close()
server.close()
if (fail) process.exit(1)
