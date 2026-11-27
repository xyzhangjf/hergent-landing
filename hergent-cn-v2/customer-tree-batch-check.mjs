// 客户档案 v977 —— 片区树 / 深筛 / 批量改 / 保存并新增 / 导出  生产真机验收
// 用法：node customer-tree-batch-check.mjs <boss_token> <demo_token>
// 前置：库里已有 3 条「【验收】批量A/B/C」（region=验收片区），由 deploy 前的接口测试创建。
import { chromium } from 'playwright'
import * as XLSX from 'xlsx'
import fs from 'fs'

const BOSS = process.argv[2]
const DEMO = process.argv[3]
if (!BOSS || !DEMO) { console.error('用法：node customer-tree-batch-check.mjs <boss_token> <demo_token>'); process.exit(1) }

const BASE = 'https://hergent.cn'
const out = []
let fails = 0
function assert (k, v, extra = '') {
  out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : ''))
  if (!v) fails++
  return v
}

async function mkCtx (browser, token, tenant) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, acceptDownloads: true })
  await ctx.addCookies([
    { name: 'erp_token', value: token, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
    { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
    { name: 'csrf_token', value: 'v977', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
    { name: 'hergent_tenant', value: String(tenant), domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  ])
  return ctx
}

const headTotal = page => page.locator('.cas-stat b').innerText().then(t => Number(t.replace(/[^\d]/g, '')))
const treeCount = (page, label) => page.locator('.cas-tree-item', { hasText: label }).first().locator('.cas-tree-n').innerText()
  .then(t => Number(t.replace(/[^\d]/g, '')))

const browser = await chromium.launch({ channel: 'chrome', headless: true })

/* ================= 一、真实租户 ================= */
{
  const ctx = await mkCtx(browser, BOSS, 1)
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', e => errs.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })

  await page.goto(`${BASE}/?v=v977a1#/archive/customers`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })
  await page.waitForSelector('.cas-tree-item', { timeout: 15000 })

  // ---- 1. 片区树 ----
  const treeItems = await page.locator('.cas-tree-item').count()
  const blankNodes = await page.locator('.cas-tree-item.is-blank').count()
  // 节点数 = 1（全部）+ 各片区 + 1（未分配）。片区数会随数据变（新建/改名就多一格），
  // 所以这里判「结构与不变量」而不是写死 10。
  assert('片区树渲染（全部 + 各片区 + 未分配 1 格）', treeItems >= 10 && blankNodes === 1,
    `节点 ${treeItems}，未分配 ${blankNodes}`)
  assert('树里「樊城」= 243', await treeCount(page, '樊城') === 243, String(await treeCount(page, '樊城')))
  assert('树里「未分配片区」= 139（空值 5 + 文本 134 已合并）', await treeCount(page, '未分配片区') === 139,
    String(await treeCount(page, '未分配片区')))
  const treeTotal = await treeCount(page, '全部客户')
  const listTotal = await headTotal(page)
  assert('树叶总条数 = 表头「N 个客户」', treeTotal === listTotal, `${treeTotal} vs ${listTotal}`)

  // ---- 2. 点树筛选 ----
  await page.locator('.cas-tree-item', { hasText: '樊城' }).click()
  await page.waitForTimeout(600)
  assert('点「樊城」→ 共 243', await headTotal(page) === 243, String(await headTotal(page)))
  assert('点「樊城」后该节点高亮', await page.locator('.cas-tree-item.on', { hasText: '樊城' }).count() === 1)
  const regionCells = await page.locator('table.tbl tbody tr td').nth(0).count() // 占位，避免空 locator 报错
  void regionCells

  await page.locator('.cas-tree-item', { hasText: '未分配片区' }).click()
  await page.waitForTimeout(600)
  assert('点「未分配片区」→ 共 139', await headTotal(page) === 139, String(await headTotal(page)))

  await page.locator('.cas-tree-item', { hasText: '全部客户' }).click()
  await page.waitForTimeout(600)
  assert('点「全部客户」回到全量', await headTotal(page) === listTotal, String(await headTotal(page)))

  // ---- 3. 创建时间快捷（3 条验收客户是今天建的）----
  await page.selectOption('select[aria-label="创建时间"]', 'today')
  await page.waitForTimeout(700)
  assert('「今天新建」= 3 条', await headTotal(page) === 3, String(await headTotal(page)))
  await page.selectOption('select[aria-label="创建时间"]', 'yesterday')
  await page.waitForTimeout(700)
  assert('「昨天新建」= 0 条', await headTotal(page) === 0, String(await headTotal(page)))
  await page.selectOption('select[aria-label="创建时间"]', 'd30')
  await page.waitForTimeout(700)
  assert('「近 30 天」= 3 条（库内建档集中在 6–9 月）', await headTotal(page) === 3, String(await headTotal(page)))
  await page.selectOption('select[aria-label="创建时间"]', '')

  // ---- 4. 更多筛选（业务员 / 等级）----
  await page.getByRole('button', { name: /更多筛选/ }).click()
  await page.waitForSelector('select[aria-label="客户等级"]', { timeout: 5000 })
  assert('「更多筛选」展开出等级下拉', await page.locator('select[aria-label="客户等级"]').count() === 1)
  const levelOpts = await page.locator('select[aria-label="客户等级"] option').allInnerTexts()
  assert('等级下拉含「A」（取自库里现值）', levelOpts.includes('A'), levelOpts.join('/'))

  await page.selectOption('select[aria-label="客户等级"]', 'A')
  await page.waitForTimeout(700)
  assert('等级 = A → 1 条', await headTotal(page) === 1, String(await headTotal(page)))
  await page.selectOption('select[aria-label="客户等级"]', '__none__')
  await page.waitForTimeout(700)
  assert('等级 = 未填 → 比全量少 1 条', await headTotal(page) === listTotal - 1, String(await headTotal(page)))
  await page.selectOption('select[aria-label="客户等级"]', '')

  // ---- 5. 批量：勾 3 条改片区 ----
  await page.selectOption('select[aria-label="创建时间"]', 'today')
  await page.waitForTimeout(700)
  assert('批量前置：今天 3 条', await headTotal(page) === 3, String(await headTotal(page)))
  await page.locator('th.cas-sel-th input').check()
  await page.waitForTimeout(200)
  const batchText = await page.locator('.cas-batch-n').innerText()
  assert('全选后出现批量条「已选 3」', /3/.test(batchText), batchText)
  await page.getByRole('button', { name: '改片区', exact: true }).click()
  await page.waitForSelector('.cas-batch-field input', { timeout: 5000 })
  await page.locator('.cas-batch-field input').fill('验收片区2')
  await page.getByRole('button', { name: '确认修改' }).click()
  await page.waitForTimeout(1500)
  const afterRegion = await page.locator('table.tbl tbody tr td', { hasText: '验收片区2' }).count()
  assert('批量改片区后列表出现「验收片区2」', afterRegion >= 1, afterRegion + ' 格')
  assert('批量完成后勾选被清空', await page.locator('.cas-batch').count() === 0)

  // ---- 6. 批量停用 / 启用（状态三态）----
  await page.locator('th.cas-sel-th input').check()
  await page.locator('.cas-batch').getByRole('button', { name: '停用', exact: true }).click()
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: '确认修改' }).click()
  await page.waitForTimeout(1500)
  assert('批量停用后「今天」列表清空', await headTotal(page) === 0, String(await headTotal(page)))
  await page.selectOption('select[aria-label="客户状态"]', 'inactive')
  await page.selectOption('select[aria-label="创建时间"]', 'today')
  await page.waitForTimeout(800)
  assert('状态=已停用 + 今天 → 3 条', await headTotal(page) === 3, String(await headTotal(page)))
  assert('停用行上有「已停用」标', await page.locator('.cas-off-tag').count() === 3,
    String(await page.locator('.cas-off-tag').count()))
  await page.locator('th.cas-sel-th input').check()
  await page.locator('.cas-batch').getByRole('button', { name: '启用', exact: true }).click()
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: '确认修改' }).click()
  await page.waitForTimeout(1500)
  assert('批量启用后该筛选清空', await headTotal(page) === 0, String(await headTotal(page)))
  await page.selectOption('select[aria-label="客户状态"]', '')
  await page.selectOption('select[aria-label="创建时间"]', 'today')
  await page.waitForTimeout(800)
  assert('切回「在用客户」→ 3 条回来了', await headTotal(page) === 3, String(await headTotal(page)))

  // ---- 7. 保存并新增 ----
  await page.getByRole('button', { name: '+ 新增客户' }).click()
  await page.waitForSelector('.cas-form', { timeout: 8000 })
  await page.locator('.cas-f', { hasText: '客户名称' }).locator('input').fill('【验收】连录一')
  // 选一个片区，验证「保存并新增」会把它保留给下一家
  await page.locator('.cas-tab', { hasText: '业务信息' }).click()
  await page.waitForTimeout(150)
  await page.locator('.cas-f', { hasText: '片区' }).locator('input').fill('验收片区2')
  const btnAndNew = page.getByRole('button', { name: '保存并新增' })
  assert('新建态有「保存并新增」', await btnAndNew.count() === 1)
  await btnAndNew.click()
  await page.waitForTimeout(1800)
  assert('点「保存并新增」后弹窗没关', await page.locator('.cas-form').count() === 1)
  const nameAfter = await page.locator('.cas-f', { hasText: '客户名称' }).locator('input').inputValue()
  assert('名称已清空', nameAfter === '', JSON.stringify(nameAfter))
  // 表单回到「基本信息」页签是刻意行为（下一家的第一个格子就是名称），
  //   所以要先点回「业务信息」才看得到片区
  await page.locator('.cas-tab', { hasText: '业务信息' }).click()
  await page.waitForTimeout(150)
  const regionAfter = await page.locator('.cas-f', { hasText: '片区' }).locator('input').inputValue()
  assert('片区被保留（同一批客户共用）', regionAfter === '验收片区2', regionAfter)
  await page.locator('.cas-tab', { hasText: '基本信息' }).click()
  await page.waitForTimeout(150)
  await page.locator('.cas-f', { hasText: '客户名称' }).locator('input').fill('【验收】连录二')
  await page.getByRole('button', { name: '保存并新增' }).click()
  await page.waitForTimeout(1800)
  await page.getByRole('button', { name: '取消' }).click()
  await page.waitForTimeout(1200)
  assert('连录两家后「今天」= 5 条', await headTotal(page) === 5, String(await headTotal(page)))

  // ---- 8. 导出（与当前筛选一致）----
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.getByRole('button', { name: '导出', exact: true }).click(),
  ])
  const fpath = '/tmp/v977-export.xlsx'
  await dl.saveAs(fpath)
  const wb = XLSX.read(fs.readFileSync(fpath), { type: 'buffer' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json(ws)
  const headers = XLSX.utils.sheet_to_json(ws, { header: 1 })[0] || []
  assert('导出文件名含日期', /客户档案_\d{4}-\d{2}-\d{2}\.xlsx/.test(dl.suggestedFilename()), dl.suggestedFilename())
  assert('导出行数 = 当前筛选 5 条', rows.length === 5, rows.length + ' 行')
  assert('列头是中文「客户名称」', headers.includes('客户名称'), headers.slice(0, 4).join('/'))
  assert('列头含「食品经营许可证号」', headers.includes('食品经营许可证号'))
  assert('列头含「应收余额」', headers.includes('应收余额'))
  assert('导出内容首行有连录客户', rows.some(r => String(r['客户名称']).includes('连录')))

  // ---- 9. 全量导出条数 = 表头总数（清掉筛选）----
  await page.selectOption('select[aria-label="创建时间"]', '')
  await page.waitForTimeout(900)
  const full = await headTotal(page)
  const [dl2] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByRole('button', { name: '导出', exact: true }).click(),
  ])
  await dl2.saveAs('/tmp/v977-export-full.xlsx')
  const wb2 = XLSX.read(fs.readFileSync('/tmp/v977-export-full.xlsx'), { type: 'buffer' })
  const rows2 = XLSX.utils.sheet_to_json(wb2.Sheets[wb2.SheetNames[0]])
  assert(`全量导出 ${full} 行 = 表头条数`, rows2.length === full, `${rows2.length} vs ${full}`)

  assert('无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '))
  await ctx.close()
}

/* ================= 二、演示租户（数据隔离复检）================= */
{
  const ctx = await mkCtx(browser, DEMO, 10)
  const page = await ctx.newPage()
  await page.goto(`${BASE}/?v=v977a2#/archive/customers`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2500)
  const bodyTxt = await page.locator('body').innerText()
  assert('演示租户看不到福宝客户名', !/福宝/.test(bodyTxt))
  assert('演示租户看不到「黄家伟」', !/黄家伟/.test(bodyTxt))
  await ctx.close()
}

await browser.close()
console.log(out.join('\n'))
console.log(`\n结果：${out.length - fails}/${out.length} 通过${fails ? `，${fails} 项失败` : ''}`)
process.exit(fails ? 1 : 0)
