// v979 拆分后交互回归 —— 只做「不改库」的动作：脏值跟踪、放弃确认、页签切换、
// 子表新增行输入框、下单日预览。任何写接口都不触发（不点添加/保存/确认放弃后不保存）。
import { chromium } from 'playwright'

const BASE = process.argv[2] || 'http://127.0.0.1:5173'
const TOKEN = process.argv[3]
const host = new URL(BASE).hostname
const out = []
let fails = 0
const A = (k, v, extra = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : '')); if (!v) fails++ }

const b = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: host, path: '/', httpOnly: true, secure: false, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v979', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
])
const page = await ctx.newPage()
const errs = []
const writes = []
page.on('pageerror', e => errs.push(String(e).split('\n')[0]))
page.on('request', r => { if (['PUT', 'POST', 'DELETE'].includes(r.method())) writes.push(r.method() + ' ' + new URL(r.url()).pathname) })

await page.goto(`${BASE}/#/archive/products`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await page.waitForTimeout(800)

const dlg = page.locator('.pa-modal.pa-edit')
await page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
await page.waitForTimeout(900)

/* 1. 脏值跟踪 + 保存按钮可用性 */
const saveBtn = dlg.locator('.pa-modal-ft button.btn-primary')
A('未改任何字段时「保存」是灰的', await saveBtn.isDisabled())
const nameInput = dlg.locator('label.pa-f', { hasText: '商品名称' }).locator('input').first()
const oldName = await nameInput.inputValue()
await nameInput.fill(oldName + 'X')
await page.waitForTimeout(400)
const ftText = (await dlg.locator('.pa-modal-ft').innerText()).replace(/\s+/g, ' ').trim()
A('改了 1 个字段后页脚提示「1 个字段已改」', /1 个字段已改/.test(ftText), ftText)
A('改了字段后「保存」变可用', !(await saveBtn.isDisabled()))

/* 2. 放弃确认链（不保存、不写库） */
await dlg.locator('.pa-modal-ft').getByText('取消', { exact: true }).click()
await page.waitForTimeout(300)
const ask = (await dlg.locator('.pa-modal-ft').innerText()).replace(/\s+/g, ' ').trim()
A('点「取消」先出内联放弃确认', /放弃未保存的改动/.test(ask) && /确认放弃/.test(ask), ask)
await dlg.locator('.pa-modal-ft').getByText('确认放弃', { exact: true }).click()
await page.waitForTimeout(600)
A('确认放弃后弹窗关闭', await dlg.count() === 0)
A('放弃后没有发出任何写请求', writes.length === 0, writes.join(', '))

/* 3. ESC 关闭（无改动 → 直接关） */
await page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
await page.waitForTimeout(700)
await page.keyboard.press('Escape')
await page.waitForTimeout(500)
A('无改动时 ESC 直接关闭', await dlg.count() === 0)

/* 4. 子表新增行输入框（只点进输入，不点「添加」） */
await page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
await page.waitForTimeout(800)
await dlg.locator('.main-tab', { hasText: '主数据子表' }).click()
await page.waitForTimeout(900)
const addInputs = dlg.locator('.pa-sub-add input')
A('4 张子表各有一个「新增行」区', await dlg.locator('.pa-sub-add').count() === 4, '实际 ' + await dlg.locator('.pa-sub-add').count())
A('新增行输入框总数 ≥ 4（补货点/换算各 2 格）', await addInputs.count() >= 4, '实际 ' + await addInputs.count())
const ph = await addInputs.first().getAttribute('placeholder')
A('条码新增行输入框有引导文案', !!ph && ph.length > 2, ph)
await addInputs.first().click()
await addInputs.first().type('6900000000001')
await page.waitForTimeout(200)
A('条码草稿能保留用户输入（不走系统值）', await addInputs.first().inputValue() === '6900000000001', await addInputs.first().inputValue())
A('子表「添加」按钮存在', await dlg.locator('.pa-sub-add button').count() >= 4)
await dlg.locator('.pa-modal-ft').getByText('取消', { exact: true }).click()
await page.waitForTimeout(300)
if (await dlg.locator('.pa-modal-ft').getByText('确认放弃').count()) await dlg.locator('.pa-modal-ft').getByText('确认放弃').click()
await page.waitForTimeout(500)

/* 5. 下单日弹层：切模式只改预览，不保存 */
await page.locator('.pa-od-cell .pa-od-val, .pa-od-cell .pa-od-none').first().click()
await page.waitForTimeout(600)
const modes = page.locator('.pa-modal.pa-ord .pa-ord-modes .ord-mode')
const mCnt = await modes.count()
A('下单日弹层有节奏选项', mCnt >= 4, mCnt + ' 个')
const prev = []
for (let i = 0; i < mCnt; i++) {
  await modes.nth(i).click()
  await page.waitForTimeout(220)
  prev.push((await page.locator('.pa-modal.pa-ord .pa-ord-preview').innerText()).replace(/\s+/g, ' ').trim())
}
A('切换节奏会同步更新「将要写入」预览', new Set(prev).size >= 3, prev.join(' | '))
await page.locator('.pa-ord-ov').click({ position: { x: 4, y: 4 } })
await page.waitForTimeout(400)
A('下单日弹层可关闭', await page.locator('.pa-modal.pa-ord').count() === 0)

/* 6. 全程无写请求、无报错 */
A('全程未发出写请求', writes.length === 0, writes.join(', '))
const realErrs = errs.filter(e => !/403/.test(e))
A('全程无 JS 报错', realErrs.length === 0, realErrs.slice(0, 3).join(' / '))

await b.close()
console.log(out.join('\n'))
console.log(fails === 0 ? `\n✅ 全部通过（${out.length} 项）` : `\n❌ 失败 ${fails} 项 / 共 ${out.length} 项`)
process.exit(fails === 0 ? 0 : 1)
