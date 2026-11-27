// v979 商品档案拆分回归探针 —— 同一份测量脚本跑「线上旧版」与「本地新版」，逐项比数字。
// 用法：node product-split-regress.mjs <base_url> <token> <label>
//   线上旧版：node product-split-regress.mjs https://hergent.cn <token> prod
//   本地新版：node product-split-regress.mjs http://127.0.0.1:5173 <token> local
// 只读：只开弹窗、不保存、不改任何格。
import { chromium } from 'playwright'

const BASE = process.argv[2]
const TOKEN = process.argv[3]
const LABEL = process.argv[4] || 'x'
if (!BASE || !TOKEN) { console.error('用法：node product-split-regress.mjs <base_url> <token> <label>'); process.exit(1) }

const host = new URL(BASE).hostname
const ctx = await (await chromium.launch({ channel: 'chrome', headless: true })).newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: host, path: '/', httpOnly: true, secure: false, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v979', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
])
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push(String(e).split('\n')[0]))
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })

const M = {}
const box = async (sel) => {
  const el = page.locator(sel).first()
  if (!await el.count()) return null
  const b = await el.boundingBox()
  return b ? { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y) } : null
}
const texts = async (sel) => page.locator(sel).evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()))

await page.goto(`${BASE}/?v=v979${Date.now()}#/archive/products`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await page.waitForTimeout(800)

/* ---------- 一、列表 ---------- */
M['1 列表'] = {
  表头: await page.locator('table.tbl thead th').evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim())),
  表头宽: await page.locator('table.tbl thead th').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().width))),
  行数: await page.locator('table.tbl tbody tr').count(),
  第一行: await page.locator('table.tbl tbody tr').first().evaluate(tr => tr.innerText.replace(/\s+/g, ' ').trim().slice(0, 160)),
  副标题: (await page.locator('.page-sub').first().innerText()).replace(/\s+/g, ' ').trim(),
  工具栏按钮: await texts('.pa-actions button'),
  筛选控件: await page.locator('.pa-filters input, .pa-filters select, .pa-filters button').count(),
  商品计数: (await page.locator('.pa-stat').first().innerText()).replace(/\s+/g, ' ').trim(),
  分页: await page.locator('.pager, .pa-pager, .pagination').count(),
}
M['1 列表'].表格盒 = await box('.table-wrap')
await page.screenshot({ path: `/tmp/pa-${LABEL}-list.png` })

/* ---------- 二、编辑弹窗（第一行） ---------- */
await page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
await page.waitForTimeout(900)
const dlg = page.locator('.pa-modal.pa-edit')
M['2 编辑弹窗'] = {
  标题: (await page.locator('#pa-edit-title').innerText()).replace(/\s+/g, ' ').trim(),
  盒子: await box('.pa-modal.pa-edit'),
  页签: await texts('.pa-modal.pa-edit .main-tab'),
  页签数: await page.locator('.pa-modal.pa-edit .main-tab').count(),
  提示: (await page.locator('.pa-modal.pa-edit .pa-tip').first().innerText()).replace(/\s+/g, ' ').trim(),
  页脚: (await page.locator('.pa-modal.pa-edit .pa-modal-ft').innerText()).replace(/\s+/g, ' ').trim(),
}
// 逐页签量字段数与标签
const TAB_NAMES = ['基本信息', '包装单位', '价格', '库存效期', '主数据子表']
M['2 编辑弹窗'].各页签 = {}
for (const [ti, t] of TAB_NAMES.entries()) {
  await dlg.locator('.main-tab', { hasText: new RegExp('^' + t + '$') }).click()
  await page.waitForTimeout(260)
  await page.screenshot({ path: `/tmp/pa-${LABEL}-tab${ti}.png` })
  const pane = page.locator('.pa-modal.pa-edit .tab-pane:visible').first()
  const labels = await pane.locator('label.pa-f > span').evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()))
  M['2 编辑弹窗'].各页签[t] = {
    字段数: labels.length,
    标签: labels,
    段落: await pane.locator('.pa-sec').evaluateAll(els => els.map(e => (e.innerText || '').trim())),
  }
}
// 价格矩阵细节
M['2 编辑弹窗'].价格矩阵 = {
  行数: await page.locator('.pa-modal.pa-edit .pm-wrap tbody tr').count(),
  表头: await page.locator('.pa-modal.pa-edit .pm-wrap thead th').evaluateAll(els => els.map(e => (e.innerText || '').trim())),
  提示: await page.locator('.pa-modal.pa-edit .pm-tip').count() ? (await page.locator('.pa-modal.pa-edit .pm-tip').first().innerText()).replace(/\s+/g, ' ').trim() : null,
}
// 子表细节
M['2 编辑弹窗'].子表 = {
  表数: await page.locator('.pa-modal.pa-edit .pa-sub-tbl').count(),
  小标题: await page.locator('.pa-modal.pa-edit .pa-sec').evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim())),
  各表行数: await page.locator('.pa-modal.pa-edit .pa-sub-tbl').evaluateAll(els => els.map(t => t.querySelectorAll('tbody tr').length)),
}
await page.screenshot({ path: `/tmp/pa-${LABEL}-edit-sub.png` })
// 基本信息页签正文留档（含关键输入值）
await dlg.locator('.main-tab', { hasText: /^基本信息$/ }).click()
await page.waitForTimeout(200)
M['2 编辑弹窗'].基本信息正文 = (await page.locator('.pa-modal.pa-edit .tab-pane:visible').first().innerText()).replace(/\s+/g, ' ').trim().slice(0, 600)
await page.screenshot({ path: `/tmp/pa-${LABEL}-edit-base.png` })
await page.locator('.pa-modal.pa-edit .pa-x').click()
await page.waitForTimeout(400)
M['2 编辑弹窗'].关闭后弹窗数 = await page.locator('.pa-modal.pa-edit').count()

/* ---------- 三、新增弹窗 ---------- */
await page.locator('.pa-actions').getByText('+ 新增').click()
await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
await page.waitForTimeout(500)
M['3 新增弹窗'] = {
  标题: (await page.locator('#pa-edit-title').innerText()).replace(/\s+/g, ' ').trim(),
  提示: (await page.locator('.pa-modal.pa-edit .pa-tip').first().innerText()).replace(/\s+/g, ' ').trim(),
  页签: await texts('.pa-modal.pa-edit .main-tab'),
  页脚: (await page.locator('.pa-modal.pa-edit .pa-modal-ft').innerText()).replace(/\s+/g, ' ').trim(),
  基本信息字段: await page.locator('.pa-modal.pa-edit .tab-pane:visible label.pa-f > span').evaluateAll(els => els.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim())),
  保存按钮禁用: await page.locator('.pa-modal.pa-edit .pa-modal-ft button.btn-primary').isDisabled(),
}
await page.locator('.pa-modal.pa-edit .pa-x').click()
await page.waitForTimeout(400)

/* ---------- 四、下单日弹层 ---------- */
const od = page.locator('.pa-od-cell .pa-od-val, .pa-od-cell .pa-od-none').first()
M['4 下单日'] = { 格子数: await page.locator('.pa-od-cell .pa-od-val, .pa-od-cell .pa-od-none').count() }
if (await od.count()) {
  await od.click()
  await page.waitForTimeout(600)
  M['4 下单日'].弹层 = await page.locator('.pa-modal.pa-ord').count()
  if (M['4 下单日'].弹层) {
    M['4 下单日'].盒子 = await box('.pa-modal.pa-ord')
    M['4 下单日'].正文 = (await page.locator('.pa-modal.pa-ord').innerText()).replace(/\s+/g, ' ').trim().slice(0, 500)
    M['4 下单日'].模式按钮 = await texts('.pa-modal.pa-ord .pa-ord-modes button')
    await page.screenshot({ path: `/tmp/pa-${LABEL}-orderdays.png` })
    await page.locator('.pa-ord-ov').click({ position: { x: 4, y: 4 } })
    await page.waitForTimeout(300)
  }
}

/* ---------- 五、批量补进价 ---------- */
M['5 补进价'] = { 入口: await page.locator('.pa-fp-btn').count() }
if (M['5 补进价'].入口) {
  await page.locator('.pa-fp-btn').click()
  await page.waitForTimeout(1200)
  M['5 补进价'].标题 = await page.locator('.pa-modal.pa-wide .pa-modal-hd b').count()
    ? (await page.locator('.pa-modal.pa-wide .pa-modal-hd b').first().innerText()).replace(/\s+/g, ' ').trim() : null
  M['5 补进价'].盒子 = await box('.pa-modal.pa-wide')
  M['5 补进价'].表头 = await page.locator('.pa-modal.pa-wide table thead th').evaluateAll(els => els.map(e => (e.innerText || '').trim()))
  M['5 补进价'].行数 = await page.locator('.pa-modal.pa-wide table tbody tr').count()
  await page.screenshot({ path: `/tmp/pa-${LABEL}-batchfp.png` })
  await page.locator('.pa-modal.pa-wide .pa-x').click()
  await page.waitForTimeout(300)
}

/* ---------- 六、导入弹窗 ---------- */
await page.locator('.pa-actions').getByText('导入').click()
await page.waitForSelector('.pa-modal-hd b', { timeout: 10000 })
await page.waitForTimeout(400)
const imp = page.locator('.pa-modal').filter({ hasText: '导入商品（Excel）' }).first()
M['6 导入'] = {
  标题: (await imp.locator('.pa-modal-hd b').innerText()).replace(/\s+/g, ' ').trim(),
  盒子: await box('.pa-modal:has-text("导入商品（Excel）")'),
  正文: (await imp.innerText()).replace(/\s+/g, ' ').trim().slice(0, 300),
}
await page.screenshot({ path: `/tmp/pa-${LABEL}-import.png` })
await imp.locator('.pa-x').click()
await page.waitForTimeout(300)

/* ---------- 七、进价行内编辑 ---------- */
const fpCell = page.locator('table.tbl tbody tr').first().locator('td.num').last()
M['7 进价格'] = { 文本: (await fpCell.innerText()).replace(/\s+/g, ' ').trim() }

/* ---------- 八、报错 ---------- */
M['8 报错'] = errs.slice(0, 6)

console.log('____JSON_START____')
console.log(JSON.stringify(M, null, 1))
console.log('____JSON_END____')
await ctx.close()
process.exit(0)
