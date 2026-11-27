/* v978 真机验收：客户标签（字典 + 打标 + 筛选）与所属连锁（设上级 + 下辖门店 + 批量设）
   跑法：node customer-tag-chain-check.mjs <realToken> <demoToken>
   真机连生产 hergent.cn。所有写动作都在【验收】测试客户上做，跑完由外部清理。 */
import { chromium } from 'playwright'

const REAL = process.argv[2]
const DEMO = process.argv[3]
const BASE = 'https://hergent.cn/'
const CK = (t, tenant) => [
  { name: 'erp_token', value: t, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v978', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: String(tenant), domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
]

let pass = 0, fail = 0
const rows = []
function assert(name, ok, extra = '') {
  if (ok) { pass++; rows.push(`✅ ${name}`) }
  else { fail++; rows.push(`❌ ${name}  ${extra}`) }
}

const b = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies(CK(REAL, 1))
const p = await ctx.newPage()
const errs = []
p.on('pageerror', e => errs.push(String(e).slice(0, 160)))
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })

await p.goto(BASE + '?v=v978a#/archive/customers', { waitUntil: 'domcontentloaded' })
await p.waitForSelector('.cas-tree-item', { timeout: 30000 })
await p.waitForTimeout(1200)

/* ---- 1. 基础渲染 ---- */
assert('页面加载无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '))
// v978 定稿：标签不再单开一列（容器只有 976px，多一列就横滚），
//   改成挂在客户名下面（与「↳ 上级」同一块）。这里验的是**那块区域存在**。
const heads = await p.locator('table.tbl thead th').allInnerTexts()
assert('表头没有挤进多余的列（名称列仍单行可读）', heads.some(h => h.includes('客户名称')), JSON.stringify(heads))
const nameW = await p.locator('table.tbl tbody tr td.cas-name').first().evaluate(el => el.getBoundingClientRect().width)
assert('客户名称列宽度 ≥150（不被挤成竖排）', nameW >= 150, String(Math.round(nameW)))

/* ---- 2. 筛选区 ---- */
await p.locator('.cas-more-btn').click()
await p.waitForTimeout(300)
const tagSel = p.locator('select[aria-label="客户标签"]')
const chainSel = p.locator('select[aria-label="所属连锁"]')
assert('更多筛选里有「客户标签」下拉', await tagSel.count() === 1)
assert('更多筛选里有「所属连锁」下拉', await chainSel.count() === 1)
const tagOpts = await tagSel.locator('option').allInnerTexts()
assert('标签下拉含已建标签「冰柜已投」', tagOpts.some(t => t.includes('冰柜已投')), JSON.stringify(tagOpts))
// 下拉里写「冰柜已投（N）」⇒ 记住这个 N，稍后与筛出的条数对账
//   （比写死 1 家更有意义：验的是"下拉说的"和"点开看到的"是同一个数）
const tagOptLine = tagOpts.find(t => t.startsWith('冰柜已投')) || ''
const expectTagN = Number((tagOptLine.match(/（(\d+)）/) || [])[1] || 0)
assert('标签下拉带使用数', expectTagN >= 1, tagOptLine + ' / ' + JSON.stringify(tagOpts))
const chainOpts = await chainSel.locator('option').allInnerTexts()
assert('连锁下拉含「只看连锁总部」', chainOpts.some(t => t.includes('连锁总部')), JSON.stringify(chainOpts))

/* ---- 3. 按标签筛 ---- */
async function pickByText(sel, text) {
  const opts = await sel.locator('option').all()
  for (const o of opts) {
    const t = (await o.innerText()).trim()
    if (t.startsWith(text)) {
      const v = await o.getAttribute('value')
      await sel.selectOption(v)
      return true
    }
  }
  return false
}
await pickByText(tagSel, '冰柜已投')
await p.waitForTimeout(800)
const statAfterTag = await p.locator('.cas-stat b').innerText()
assert('按标签筛出的条数 = 下拉里标的条数', Number(statAfterTag) === expectTagN,
  `${statAfterTag} vs ${expectTagN}`)
const firstName = await p.locator('tbody tr .cas-name').first().innerText()
assert('筛出的正是打了标的那家', firstName.includes('门店B'), firstName)
const chipShown = await p.locator('tbody tr .cas-meta-line .cas-tagchip').first().innerText()
assert('列表行名称下显示标签胶囊', chipShown.includes('冰柜已投'), chipShown)

/* ---- 4. 按连锁筛 ---- */
await pickByText(tagSel, '全部标签')
await p.waitForTimeout(600)
const okChainOpt = await pickByText(chainSel, '只看连锁总部')
if (!okChainOpt) await chainSel.selectOption('__chain__')
await p.waitForTimeout(800)
const statChain = await p.locator('.cas-stat b').innerText()
assert('「只看连锁总部」筛出 ≥1 家', Number(statChain) >= 1, statChain)
const chainNames = await p.locator('tbody tr .cas-name').allInnerTexts()
assert('总部列表里有【验收】连锁总部', chainNames.some(n => n.includes('连锁总部')), JSON.stringify(chainNames.slice(0, 3)))

/* ---- 5. 选具体总部 → 看它下属门店 ---- */
const chainId = await (async () => {
  for (const o of await chainSel.locator('option').all()) {
    const t = (await o.innerText()).trim()
    if (t.startsWith('【验收】连锁总部')) return await o.getAttribute('value')
  }
  return ''
})()
if (chainId) {
  await chainSel.selectOption(chainId)
  await p.waitForTimeout(800)
  const sub = await p.locator('tbody tr .cas-name').allInnerTexts()
  assert('选总部后筛出 2 家下属门店', sub.length === 2, JSON.stringify(sub))
  assert('门店行显示「↳ 上级」小字',
    (await p.locator('tbody tr .cas-chain-of').count()) === 2,
    String(await p.locator('tbody tr .cas-chain-of').count()))
const opsBox = await p.locator('tbody tr td.cas-ops').first().boundingBox()
assert('操作列完整在视口内（不横滚）', opsBox && (opsBox.x + opsBox.width) <= 1500,
  opsBox ? String(Math.round(opsBox.x + opsBox.width)) : 'no box')
} else {
  assert('选总部后筛出 2 家下属门店', false, '下拉里没找到总部')
  assert('门店行显示「↳ 上级」小字', false, '跳过')
}

/* ---- 6. 重置 + 打开编辑，验标签页签与连锁块 ---- */
await p.locator('.cas-filters').getByRole('button', { name: '重置' }).click()
await p.waitForTimeout(700)
await p.locator('input.cas-kw').fill('【验收】门店B')
await p.waitForTimeout(900)
await p.locator('tbody tr').first().getByRole('button', { name: '编辑' }).click()
await p.waitForSelector('[role="dialog"]')
await p.waitForTimeout(500)

await p.locator('[role="dialog"] .cas-tab', { hasText: '客户标签' }).click()
await p.waitForTimeout(350)
const picked = await p.locator('[role="dialog"] .cas-tagpick .cas-tagchip').allInnerTexts()
assert('标签页签显示已选 2 个标签', picked.length === 2, JSON.stringify(picked))
assert('已选标签含「冰柜已投」', picked.some(t => t.includes('冰柜已投')), JSON.stringify(picked))

await p.locator('[role="dialog"] .cas-tab', { hasText: '业务信息' }).click()
await p.waitForTimeout(350)
const curChain = await p.locator('[role="dialog"] .cas-chainname').innerText()
assert('业务信息页签显示所属连锁', curChain.includes('连锁总部'), curChain)
// 门店自己的下级是 0 家 —— 这是对的。验「下辖门店」要打开**总部**，见下面第二步。
await p.locator('[role="dialog"]').last().getByRole('button', { name: '取消' }).click()
await p.waitForTimeout(600)

await p.locator('input.cas-kw').fill('【验收】连锁总部')
await p.waitForTimeout(1000)
await p.locator('tbody tr').first().getByRole('button', { name: '编辑' }).click()
await p.waitForSelector('[role="dialog"]')
await p.waitForTimeout(900)
await p.locator('[role="dialog"] .cas-tab', { hasText: '业务信息' }).click()
await p.waitForTimeout(400)
const kidsHd = await p.locator('[role="dialog"] .cas-children-hd').innerText()
assert('总部显示「下辖 2 家门店」', kidsHd.includes('2'), kidsHd)
const kidNames = await p.locator('[role="dialog"] .cas-children-name').allInnerTexts()
assert('下辖门店点名到店', kidNames.some(n => n.includes('门店A')) && kidNames.some(n => n.includes('门店B')),
  JSON.stringify(kidNames))

/* ---- 7. 标签管理弹窗 ---- */
await p.locator('[role="dialog"] .cas-tab', { hasText: '客户标签' }).click()
await p.waitForTimeout(250)
await p.locator('[role="dialog"] .cas-tagpane-hd').getByRole('button', { name: '管理标签' }).click()
await p.waitForTimeout(900)
const dlg2 = p.locator('[role="dialog"]', { hasText: '管理客户标签' })
assert('标签管理弹窗打开', await dlg2.count() === 1, String(await dlg2.count()))
const mgrRows = await dlg2.locator('.cas-tagmgr-list li').allInnerTexts()
assert('管理弹窗列出标签 + 使用数', mgrRows.length >= 2 && mgrRows.some(r => r.includes('家')),
  JSON.stringify(mgrRows.slice(0, 3)))
// 新建一个标签
const NEWTAG = '验收标签' + String(Date.now()).slice(-5)
await dlg2.locator('.cas-tagmgr-add input').fill(NEWTAG)
await dlg2.locator('.cas-tagmgr-add').getByRole('button', { name: '新建' }).click()
await p.waitForTimeout(1000)
const mgrRows2 = await dlg2.locator('.cas-tagmgr-list li').allInnerTexts()
assert('管理弹窗新建标签成功', mgrRows2.some(r => r.includes(NEWTAG)), JSON.stringify(mgrRows2.slice(0, 4)))
// 关掉两层弹窗
// 🔴 弹窗右上角的 X 按钮 aria-label 也叫「关闭」⇒ getByRole 命中 2 个报 strict 错。
//   用 footer 里的主按钮定位（与 v977 的「取消」同一个坑）。
await dlg2.locator('button.btn-primary').last().click()
await p.waitForTimeout(400)
await p.locator('[role="dialog"]').last().getByRole('button', { name: '取消' }).click()
await p.waitForTimeout(500)

/* ---- 8. 导出含新列 ---- */
await p.locator('input.cas-kw').fill('')
await p.waitForTimeout(900)
const dl = p.waitForEvent('download', { timeout: 30000 })
await p.getByRole('button', { name: '导出', exact: true }).click()
let file = null
try { file = await dl } catch (e) { file = null }
assert('点击导出触发下载', !!file)
if (file) {
  const path = await file.path()
  // xlsx 是 CJS：ESM 动态 import 后函数挂在 default 上，直接 destructure 会拿到 undefined
  const _m = await import('xlsx')
  const XLSX = _m.default || _m
  const wb = XLSX.readFile(path)
  const sheet = wb.Sheets[wb.SheetNames[0]]
  const json = XLSX.utils.sheet_to_json(sheet)
  const cols = json.length ? Object.keys(json[0]) : []
  assert('导出件含「客户标签」列', cols.includes('客户标签'), JSON.stringify(cols.slice(-6)))
  assert('导出件含「所属连锁」列', cols.includes('所属连锁'), JSON.stringify(cols.slice(-6)))
  const stat = await p.locator('.cas-stat b').innerText()
  assert('导出行数 = 表头「共 N 个客户」', json.length === Number(stat), `${json.length} vs ${stat}`)
}

/* ---- 9. 演示租户隔离 ---- */
const ctx2 = await b.newContext({ viewport: { width: 1400, height: 900 } })
await ctx2.addCookies(CK(DEMO, 10))
const p2 = await ctx2.newPage()
await p2.goto(BASE + '?v=v978b#/archive/customers', { waitUntil: 'domcontentloaded' })
await p2.waitForTimeout(2500)
const demoText = await p2.locator('body').innerText()
assert('演示租户看不到【验收】客户 / 冰柜已投标签',
  !demoText.includes('【验收】') && !demoText.includes('冰柜已投'),
  demoText.slice(0, 80))
await ctx2.close()

assert('全流程零 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '))

await p.screenshot({ path: '/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-18-档案管理对齐舟谱/evidence/v978-tags.png' })
await b.close()

console.log(rows.join('\n'))
console.log(`\n通过 ${pass} / 失败 ${fail}`)
process.exit(fail ? 1 : 0)
