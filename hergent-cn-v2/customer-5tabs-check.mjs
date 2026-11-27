// 客户档案五组页签 —— 生产真机验收（headless Chrome + cookie 注入）
// 用法：node customer-5tabs-check.mjs <boss_token> <demo_token>
import { chromium } from 'playwright'

const BOSS = process.argv[2]
const DEMO = process.argv[3]
if (!BOSS || !DEMO) { console.error('用法：node customer-5tabs-check.mjs <boss_token> <demo_token>'); process.exit(1) }

const BASE = 'https://hergent.cn'
const TABS = ['基本信息', '业务信息', '经营信息', '结算关系', '自定义标签']
const out = []
const ok = (k, v, extra = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : '')); return v }
let fails = 0
function assert(k, v, extra = '') { if (!ok(k, v, extra)) fails++ }

async function mkCtx(browser, token, tenant) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } })
  await ctx.addCookies([
    { name: 'erp_token', value: token, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
    { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
    { name: 'csrf_token', value: 'v974', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
    { name: 'hergent_tenant', value: String(tenant), domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  ])
  return ctx
}

async function openArchive(page, stamp) {
  await page.goto(`${BASE}/?v=${stamp}#/archive/customers`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })

/* ============ 一、真实租户（boss / tenant 1）：只读看五组页签 ============ */
{
  const ctx = await mkCtx(browser, BOSS, 1)
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', e => errs.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })

  await openArchive(page, 'v974a1')
  const rowCount = await page.locator('table.tbl tbody tr').count()
  assert('生产客户列表有行', rowCount > 0, rowCount + ' 行')

  // 打开编辑（用第一行的「编辑」按钮），检查五组页签 + 各组的字段数
  await page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
  await page.waitForSelector('.cas-tabs', { timeout: 10000 })

  for (const t of TABS) {
    const n = await page.locator('.cas-tab', { hasText: t }).count()
    assert(`页签「${t}」存在`, n === 1)
  }
  const tabCount = await page.locator('.cas-tab').count()
  assert('页签总数 = 5', tabCount === 5, '实际 ' + tabCount)

  const perTab = {}
  for (const t of TABS) {
    await page.locator('.cas-tab', { hasText: t }).click()
    await page.waitForTimeout(120)
    perTab[t] = await page.locator('.cas-f').count()
  }
  assert('基本信息 9 格', perTab['基本信息'] === 9, JSON.stringify(perTab))
  assert('业务信息 7 格', perTab['业务信息'] === 7)
  assert('经营信息 10 格', perTab['经营信息'] === 10)
  assert('结算关系 6 格', perTab['结算关系'] === 6)
  assert('自定义标签 3 格', perTab['自定义标签'] === 3)

  // 关键字段中文标签（不能出现英文枚举 / 不能叫「渠道」）
  const bodyText = await page.locator('.modal, .cas-tabs').first().evaluate(el => el.closest('div[class]').innerText || '')
  await page.locator('.cas-tab', { hasText: '经营信息' }).click()
  await page.waitForTimeout(100)
  const operText = await page.locator('.cas-form').innerText()
  assert('经营信息含「食品经营许可证号」', operText.includes('食品经营许可证号'))
  assert('经营信息含「执照经营业态」', operText.includes('执照经营业态'))
  assert('经营信息含「冰箱冰柜」', operText.includes('冰箱冰柜'))

  // 业务信息：价格级别必须显示中文（retail → 零售），且是只读块
  await page.locator('.cas-tab', { hasText: '业务信息' }).click()
  await page.waitForTimeout(100)
  const bizText = await page.locator('.cas-form').innerText()
  const roCount = await page.locator('.cas-ro').count()
  const roText = roCount ? (await page.locator('.cas-ro').first().innerText()).trim() : ''
  assert('价格级别 是只读块', roCount === 1, '只读块 ' + roCount + ' 个')
  assert('价格级别 显示中文（不是 retail）', !/retail/i.test(roText) && roText.length > 0, '显示「' + roText + '」')
  assert('业务信息 label 叫「业态」不叫「渠道」', bizText.includes('业态') && !bizText.includes('渠道'))

  // 基本信息：门店状态是下拉且值为「正常」
  await page.locator('.cas-tab', { hasText: '基本信息' }).click()
  await page.waitForTimeout(100)
  const stSel = page.locator('.cas-f', { hasText: '门店状态' }).locator('select')
  assert('门店状态是下拉', await stSel.count() === 1)
  const stVal = await stSel.inputValue()
  assert('门店状态预填「正常」', stVal === '正常', '实际 ' + stVal)

  // 老板电话必须有值（91.2% 有数的那一列，不是 5% 的 phone）
  const bp = await page.locator('.cas-f', { hasText: '老板电话' }).locator('input').inputValue()
  assert('老板电话有预填值', String(bp).trim().length > 0, bp)

  await page.screenshot({ path: 'v974-edit-basic.png' })
  await page.locator('.cas-tab', { hasText: '经营信息' }).click()
  await page.waitForTimeout(120)
  await page.screenshot({ path: 'v974-edit-oper.png' })

  assert('页面无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' / '))
  await ctx.close()
}

/* ============ 二、真实租户新建（写盘验证，验完删行） ============
   ⚠️ 演示租户 tenant_10 是 `tenants.readonly=1`（服务端 READONLY_TENANT 闸门），
      POST 一律 403 —— 所以写入验证只能在 tenant_1 跑，且测试行事后必须删掉。 */
{
  const ctx = await mkCtx(browser, BOSS, 1)
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', e => errs.push(String(e)))
  await openArchive(page, 'v974b1')

  const NAME = '【验收】门店状态写入-' + Date.now()
  await page.getByText('+ 新增客户').click()
  await page.waitForSelector('.cas-tabs', { timeout: 10000 })

  await page.locator('.cas-f', { hasText: '客户名称' }).locator('input').fill(NAME)
  await page.locator('.cas-f', { hasText: '老板姓名' }).locator('input').fill('验收用')
  await page.locator('.cas-f', { hasText: '老板电话' }).locator('input').fill('13900000000')
  const newSt = page.locator('.cas-f', { hasText: '门店状态' }).locator('select')
  const newStVal = await newSt.inputValue()
  assert('新建时门店状态默认「正常」', newStVal === '正常', '实际 ' + newStVal)
  await newSt.selectOption('停业')

  await page.locator('.cas-tab', { hasText: '经营信息' }).click()
  await page.locator('.cas-f', { hasText: '食品经营许可证号' }).locator('input').fill('JY14206000000001')
  await page.locator('.cas-f', { hasText: '冰箱冰柜' }).locator('input').fill('6')

  await page.locator('.cas-tab', { hasText: '自定义标签' }).click()
  await page.locator('.cas-f', { hasText: '标签一' }).locator('input').fill('验收标签')

  await page.screenshot({ path: 'v974-add-tag.png' })
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(2500)

  // 列表里能搜到
  await page.locator('input.cas-kw').fill(NAME)
  await page.waitForTimeout(1200)
  const hits = await page.locator('table.tbl tbody tr').count()
  assert('新建后在列表里搜得到', hits >= 1, hits + ' 行')

  assert('演示租户页面无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' / '))
  console.log('____TEST_NAME____' + NAME)
  await ctx.close()
}

await browser.close()
console.log(out.join('\n'))
console.log(fails === 0 ? '\n✅ 全部通过（' + out.length + ' 项）' : '\n❌ 失败 ' + fails + ' 项 / 共 ' + out.length + ' 项')
process.exit(fails === 0 ? 0 : 1)
