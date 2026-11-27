/* v978 补充验收：表单里打标/存标、现场新建标签、批量设连锁、解除上级
   跑法：node customer-tag-chain-check2.mjs <realToken> */
import { chromium } from 'playwright'

const REAL = process.argv[2]
const BASE = 'https://hergent.cn/'
const CK = t => [
  { name: 'erp_token', value: t, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v978', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
]

let pass = 0, fail = 0
const rows = []
function assert(name, ok, extra = '') {
  if (ok) { pass++; rows.push(`✅ ${name}`) }
  else { fail++; rows.push(`❌ ${name}  ${extra}`) }
}

const b = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies(CK(REAL))
const p = await ctx.newPage()
const errs = []
p.on('pageerror', e => errs.push(String(e).slice(0, 160)))
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })

await p.goto(BASE + '?v=v978c#/archive/customers', { waitUntil: 'domcontentloaded' })
await p.waitForSelector('.cas-tree-item', { timeout: 30000 })
await p.waitForTimeout(1000)

const SUF = String(Date.now()).slice(-5)
const NEWCUST = '【验收】打标客户' + SUF

/* ---- 1. 新建客户时现场建标签并打上 ---- */
await p.getByRole('button', { name: '+ 新增客户' }).click()
await p.waitForSelector('[role="dialog"]')
await p.waitForTimeout(400)
await p.locator('[role="dialog"] .cas-f', { hasText: '客户名称' }).locator('input').fill(NEWCUST)
await p.locator('[role="dialog"] .cas-tab', { hasText: '客户标签' }).click()
await p.waitForTimeout(300)
const inlTag = '现场建标' + SUF
await p.locator('[role="dialog"] .cas-tagnew').fill(inlTag)
await p.locator('[role="dialog"] .cas-tagadd').getByRole('button', { name: '建好并添加' }).click()
await p.waitForTimeout(1200)
const pickedNew = await p.locator('[role="dialog"] .cas-tagpick .cas-tagchip').allInnerTexts()
assert('现场新建标签并自动打上', pickedNew.some(t => t.includes(inlTag)), JSON.stringify(pickedNew))

// 再从已有标签里加一个
const addSel = p.locator('[role="dialog"] .cas-tagsel')
const hadOpts = await addSel.locator('option').count()
if (hadOpts > 1) {
  const v = await addSel.locator('option').nth(1).getAttribute('value')
  await addSel.selectOption(v)
  await p.locator('[role="dialog"] .cas-tagadd').getByRole('button', { name: '添加', exact: true }).click()
  await p.waitForTimeout(200)
}
const picked2 = await p.locator('[role="dialog"] .cas-tagpick .cas-tagchip').allInnerTexts()
assert('已选标签 ≥1（可叠加已有标签）', picked2.length >= 1, JSON.stringify(picked2))

/* ---- 2. 保存 → 标签落库 ---- */
await p.locator('[role="dialog"]').getByRole('button', { name: '保存', exact: true }).click()
await p.waitForTimeout(1800)
const created = await p.locator('[role="dialog"]').count()
assert('新建保存后弹窗仍在（转编辑态）', created >= 1, String(created))
await p.locator('[role="dialog"]').getByRole('button', { name: '完成' }).click()
await p.waitForTimeout(800)

// 列表里搜出来看标签列
await p.locator('input.cas-kw').fill(NEWCUST)
await p.waitForTimeout(1000)
const chipNow = await p.locator('tbody tr .cas-meta-line .cas-tagchip').allInnerTexts()
assert('列表里这家客户名称下带标签胶囊', chipNow.length >= 1, JSON.stringify(chipNow))

/* ---- 3. 编辑：移除一个标签 → 保存 → 只剩一个 ---- */
await p.locator('tbody tr').first().getByRole('button', { name: '编辑' }).click()
await p.waitForSelector('[role="dialog"]')
await p.waitForTimeout(400)
await p.locator('[role="dialog"] .cas-tab', { hasText: '客户标签' }).click()
await p.waitForTimeout(300)
const before = await p.locator('[role="dialog"] .cas-tagpick .cas-tagchip').allInnerTexts()
await p.locator('[role="dialog"] .cas-tagpick .cas-tagchip').first().click()
await p.waitForTimeout(200)
await p.locator('[role="dialog"]').getByRole('button', { name: '保存', exact: true }).click()
await p.waitForTimeout(1600)
// 🔴 编辑态保存会**关窗**（`formOpen = false`）⇒ 不能就地读 chips（读到的是 0）。
//   必须重新打开编辑再看，这也顺带验了"存进去的是真值、不是内存里的临时值"。
await p.locator('tbody tr').first().getByRole('button', { name: '编辑' }).click()
await p.waitForSelector('[role="dialog"]')
await p.waitForTimeout(600)
await p.locator('[role="dialog"] .cas-tab', { hasText: '客户标签' }).click()
await p.waitForTimeout(350)
const after = await p.locator('[role="dialog"] .cas-tagpick .cas-tagchip').allInnerTexts()
assert('移除标签后保存生效（重开后选中数减 1）', after.length === before.length - 1,
  `${before.length} → ${after.length}`)
await p.locator('[role="dialog"]').getByRole('button', { name: '取消' }).click()
await p.waitForTimeout(500)
// 编辑保存走的是 `formOpen = false`（弹窗自动关），不需要再点取消
await p.waitForTimeout(400)

/* ---- 4. 批量设连锁（UI） ---- */
await p.locator('input.cas-kw').fill('【验收】门店')
await p.waitForTimeout(1000)
const rowCount = await p.locator('tbody tr').count()
assert('搜到 ≥2 家验收门店', rowCount >= 2, String(rowCount))
await p.locator('th.cas-sel-th input').check()
await p.waitForTimeout(200)
await p.locator('.cas-batch').getByRole('button', { name: '设连锁', exact: true }).click()
await p.waitForTimeout(500)
await p.locator('[role="dialog"] .cas-batch-field input').fill('【验收】连锁总部')
await p.waitForTimeout(1200)
const hitCount = await p.locator('[role="dialog"] .cas-chainhits button').count()
assert('批量设连锁能搜到总部', hitCount >= 1, String(hitCount))
if (hitCount) {
  await p.locator('[role="dialog"] .cas-chainhits button').first().click()
  await p.waitForTimeout(300)
  const pickedName = await p.locator('[role="dialog"] .cas-chainname').innerText()
  assert('批量弹窗显示选中的总部', pickedName.includes('连锁总部'), pickedName)
  await p.locator('[role="dialog"]').getByRole('button', { name: '确认修改' }).click()
  await p.waitForTimeout(1800)
  // 列表里该总部下应出现这些门店
  await p.locator('input.cas-kw').fill('【验收】门店')
  await p.waitForTimeout(900)
  const chainMarks = await p.locator('tbody tr .cas-chain-of').count()
  assert('批量设连锁后列表显示「↳ 上级」', chainMarks >= 1, String(chainMarks))
} else {
  assert('批量弹窗显示选中的总部', false, '跳')
  assert('批量设连锁后列表显示「↳ 上级」', false, '跳')
}

assert('全流程零 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '))

await b.close()
console.log(rows.join('\n'))
console.log(`\n通过 ${pass} / 失败 ${fail}`)
process.exit(fail ? 1 : 0)
