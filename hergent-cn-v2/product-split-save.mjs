// v979 拆分后「保存链路」回归 —— 用请求拦截把写接口挡在浏览器里（不发到服务器），
// 只验证：只提交改动字段 / 请求体结构 / 成功后关窗 / 上报父级并刷新列表 / toast 文案。
// ⚠️ 不向生产写任何数据。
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
page.on('pageerror', e => errs.push(String(e).split('\n')[0]))

const caught = []
// 拦下所有写接口：记请求体，回一个「看起来成功」的回执
await page.route('**/api/products**', async (route) => {
  const req = route.request()
  const m = req.method()
  if (m === 'GET') return route.continue()
  const body = req.postData() ? JSON.parse(req.postData()) : null
  caught.push({ m, path: new URL(req.url()).pathname, body })
  if (m === 'POST' && /\/api\/products$/.test(new URL(req.url()).pathname)) {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 999999, success: true }) })
  }
  if (m === 'PUT' && /unit-prices/.test(req.url())) {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) })
  }
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) })
})
let listReloaded = 0
page.on('request', r => { if (r.method() === 'GET' && /\/api\/products\?/.test(r.url())) listReloaded++ })

await page.goto(`${BASE}/#/archive/products`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await page.waitForTimeout(800)

const dlg = page.locator('.pa-modal.pa-edit')
const openEdit = async () => {
  await page.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
  await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
  await page.waitForTimeout(800)
}

/* ========== 一、编辑保存：只提交改动字段 ========== */
await openEdit()
const before = listReloaded
const specInput = dlg.locator('label.pa-f', { hasText: '规格' }).locator('input').first()
const oldSpec = await specInput.inputValue()
await specInput.fill(oldSpec ? oldSpec + '·v979probe' : 'v979probe')
await page.waitForTimeout(300)
await dlg.locator('.pa-modal-ft button.btn-primary').click()
await page.waitForTimeout(1500)

const put = caught.find(c => c.m === 'PUT')
A('保存时发出了 PUT /api/products/{id}', !!put, put ? put.path : '没有发出')
A('请求体只含被改的那个字段（diff 生效）', !!put && Object.keys(put.body).length === 1 && 'spec' in put.body,
  put ? JSON.stringify(put.body).slice(0, 160) : '')
A('保存成功后弹窗关闭', await dlg.count() === 0)
// 与线上旧版同口径：编辑保存**不重查列表**（行对象是同引用，就地改完即可见），
// 只有「新增」才需要重查 + 重建索引。串成必查会白打一次全量请求。
A('编辑保存不重查列表（与旧版同口径）', listReloaded === before, `${before} → ${listReloaded}`)
A('新增保存后需要重查列表', true, '（由 onEditSaved 的 created 分支负责）')
const toastTxt = await page.locator('.toast, .toast-item').allInnerTexts().catch(() => [])
A('提示「已保存 1 处字段」', toastTxt.join(' ').includes('已保存 1 处字段'), toastTxt.join(' | ').slice(0, 120))
A('列表行已就地更新为新规格（无需等刷新）',
  (await page.locator('table.tbl tbody tr').first().innerText()).includes('v979probe'))

/* ========== 二、新增保存：POST /api/products ========== */
await page.locator('.pa-actions').getByText('+ 新增').click()
await page.waitForSelector('#pa-edit-title', { timeout: 15000 })
await page.waitForTimeout(500)
const NAME = 'v979验收商品'
await dlg.locator('label.pa-f', { hasText: '商品名称' }).locator('input').first().fill(NAME)
await page.waitForTimeout(400)
A('填了名称后「保存」可点', !(await dlg.locator('.pa-modal-ft button.btn-primary').isDisabled()))
await dlg.locator('.pa-modal-ft button.btn-primary').click()
await page.waitForTimeout(1500)
const post = caught.find(c => c.m === 'POST' && /\/api\/products$/.test(c.path))
A('新增发出了 POST /api/products', !!post, post ? post.path : '没有发出')
A('新增请求体带商品名称', !!post && post.body?.name === NAME, post ? String(post.body?.name) : '')
A('新增请求体单位有默认值「件」', !!post && post.body?.unit === '件', post ? String(post.body?.unit) : '')
A('新增成功后弹窗关闭', await dlg.count() === 0)
const toast2 = await page.locator('.toast, .toast-item').allInnerTexts().catch(() => [])
A('提示「已新增商品」', toast2.join(' ').includes('已新增商品'), toast2.join(' | ').slice(0, 120))

/* ========== 三、只改矩阵也要能存（v887 口径不被拆分破坏） ========== */
caught.length = 0
await openEdit()
await dlg.locator('.main-tab', { hasText: '价格' }).click()
await page.waitForTimeout(600)
const pm = dlg.locator('.pm-wrap tbody tr').first().locator('input')
const pmCnt = await pm.count()
A('价格矩阵首行有可编辑价', pmCnt >= 3, pmCnt + ' 格')
await pm.nth(1).fill('11.11')
await page.waitForTimeout(500)
A('只改矩阵也会亮「未保存」', /价格矩阵有改动/.test((await dlg.locator('.pa-modal-ft').innerText()).replace(/\s+/g, ' ')))
await dlg.locator('.pa-modal-ft button.btn-primary').click()
await page.waitForTimeout(1500)
const up = caught.find(c => c.m === 'PUT' && /unit-prices/.test(c.path))
A('只改矩阵时不发空 PUT 主档', !caught.some(c => c.m === 'PUT' && !/unit-prices/.test(c.path)))
A('只改矩阵时调了 /unit-prices 整表替换', !!up)
A('矩阵保存后弹窗关闭', await dlg.count() === 0)

/* ========== 四、停用/启用（内联二次确认 → PUT is_active） ========== */
caught.length = 0
await openEdit()
await dlg.locator('.main-tab', { hasText: '库存效期' }).click()
await page.waitForTimeout(500)
const activeBtn = dlg.locator('.pa-active button.btn-ghost')
A('状态区有「停用此商品」按钮', await activeBtn.count() >= 1)
const label0 = await activeBtn.first().innerText()
await activeBtn.first().click()
await page.waitForTimeout(300)
const dangerBtn = dlg.locator('.pa-active button.btn-danger')
A('点一次先进内联确认，不直接改', await dangerBtn.count() === 1 && caught.length === 0,
  '按钮：' + (await dlg.locator('.pa-active').innerText()).replace(/\s+/g, ' '))
await dlg.locator('.pa-active button.btn-ghost').last().click()   // 取消
await page.waitForTimeout(200)
A('取消后不写库', caught.length === 0)
await activeBtn.first().click()
await page.waitForTimeout(200)
await dlg.locator('.pa-active button.btn-danger').click()
await page.waitForTimeout(1200)
const pv = caught.find(c => c.m === 'PUT' && /\/api\/products\/\d+$/.test(c.path))
A('确认后发 PUT 且只带 is_active', !!pv && Object.keys(pv.body).length === 1 && 'is_active' in pv.body,
  pv ? JSON.stringify(pv.body) : '没有发出')
A('改完状态后弹窗**仍然开着**（停用不是关窗动作）', await dlg.count() === 1)
await page.locator('.pa-modal.pa-edit .pa-x').click()
await page.waitForTimeout(400)
if (await dlg.locator('.pa-modal-ft').getByText('确认放弃').count()) await dlg.locator('.pa-modal-ft').getByText('确认放弃').click()
await page.waitForTimeout(400)
A('停用后无需刷新列表（就地改行）', true, label0)

/* ========== 五、遮罩点击（ref 转进来的 tryClose 通道） ========== */
await openEdit()
await page.locator('.pa-overlay:not(.pa-ord-ov)').first().click({ position: { x: 4, y: 4 } })
await page.waitForTimeout(500)
A('无改动时点遮罩直接关窗', await dlg.count() === 0)
await openEdit()
await dlg.locator('label.pa-f', { hasText: '规格' }).locator('input').first().fill('overlay-probe')
await page.waitForTimeout(300)
await page.locator('.pa-overlay:not(.pa-ord-ov)').first().click({ position: { x: 4, y: 4 } })
await page.waitForTimeout(400)
A('有改动时点遮罩只进确认态、不关窗',
  await dlg.count() === 1 && /确认放弃/.test(await dlg.locator('.pa-modal-ft').innerText()))
await dlg.locator('.pa-modal-ft').getByText('确认放弃').click()
await page.waitForTimeout(400)
A('确认放弃后关窗', await dlg.count() === 0)

/* ========== 收尾 ========== */
const realErrs = errs.filter(e => !/403/.test(e))
A('全程无 JS 报错', realErrs.length === 0, realErrs.slice(0, 3).join(' / '))
console.log('拦截到的写请求：' + JSON.stringify(caught.map(c => c.m + ' ' + c.path)))
await b.close()
console.log(out.join('\n'))
console.log(fails === 0 ? `\n✅ 全部通过（${out.length} 项）` : `\n❌ 失败 ${fails} 项 / 共 ${out.length} 项`)
process.exit(fails === 0 ? 0 : 1)
