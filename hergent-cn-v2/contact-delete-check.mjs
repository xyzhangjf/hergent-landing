// 客户档案「停用 / 删除」—— 生产真机验收（headless Chrome + cookie 注入）
// 用法：node contact-delete-check.mjs <boss_token>
//
// 覆盖三件事：
//   ① 按钮可见性：行内 3 颗按钮必须在**视口内**（不是只在 DOM 里 —— 表格横滚会把它们推出屏）；
//   ② 删除拦截：有销售单的客户点删除，必须列出「销售单 N 条」并给「改为停用」出口；
//   ③ 真删 + 停用找回：自己建一个测试客户全流程走完，验完删干净。
import { chromium } from 'playwright'

const BOSS = process.argv[2]
if (!BOSS) { console.error('用法：node contact-delete-check.mjs <boss_token>'); process.exit(1) }

const BASE = 'https://hergent.cn'
const out = []
let fails = 0
const ok = (k, v, extra = '') => { out.push((v ? '✅' : '❌') + ' ' + k + (extra ? ' ｜ ' + extra : '')); return v }
function assert(k, v, extra = '') { if (!ok(k, v, extra)) fails++ }
function note(k, v) { out.push('ℹ️ ' + k + '：' + v) }

const STAMP = 'v976' + Date.now().toString(36)

async function mkCtx(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } })
  await ctx.addCookies([
    { name: 'erp_token', value: BOSS, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
    { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
    { name: 'csrf_token', value: 'v976', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
    { name: 'hergent_tenant', value: '1', domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' },
  ])
  return ctx
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await mkCtx(browser)
const page = await ctx.newPage()
const errs = []
page.on('pageerror', e => errs.push('pageerror: ' + String(e)))
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()) })

// 该请求带 cookie + csrf 头，可直接打接口造/清测试数据
const api = page.request
const H = { 'X-CSRF-Token': 'v976' }

await page.goto(`${BASE}/?v=${STAMP}#/archive/customers`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })

/* ============ 一、行内 3 颗按钮：存在且在视口内 ============ */
{
  const row = page.locator('table.tbl tbody tr').first()
  const vw = page.viewportSize().width
  for (const label of ['编辑', '停用', '删除']) {
    const btn = row.getByRole('button', { name: label, exact: true })
    const n = await btn.count()
    assert(`第一行有「${label}」按钮`, n === 1, 'count=' + n)
    if (!n) continue
    const box = await btn.first().boundingBox()
    // 🔴 这一条是本次最关键的断言：表格能横滚，按钮可能被推到视口右边界之外
    //    （DOM 里有、截图上没有）。判据用 boundingBox 与视口宽比较，不看 CSS。
    const inView = !!box && box.x >= 0 && (box.x + box.width) <= vw + 1
    assert(`「${label}」在视口内（未被挤出屏）`, inView,
      box ? `x=${Math.round(box.x)} 右缘=${Math.round(box.x + box.width)} 视口=${vw}` : '无 boundingBox')
  }

  // 「显示已停用」开关
  const sw = page.locator('.cas-showoff')
  assert('有「显示已停用」开关', await sw.count() === 1)
  assert('开关默认未勾选', !(await page.locator('.cas-showoff input').isChecked()))
}

/* ============ 二、有销售单的客户 2214：删除必须被拦下 ============ */
{
  // 直接按关键词搜到它，避免翻页找不到
  await page.fill('.cas-kw', '众享供应链')
  await page.waitForTimeout(700)
  const cnt = await page.locator('table.tbl tbody tr').count()
  if (cnt === 0) {
    note('跳过第二节', '关键词「众享供应链」在列表里没搜到（可能已改名）')
  } else {
    await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '删除', exact: true }).click()
    await page.waitForSelector('.cas-del-lead, .cas-del-loading', { timeout: 15000 })
    await page.waitForFunction(() => !document.querySelector('.cas-del-loading'), null, { timeout: 15000 })

    const lead = (await page.locator('.cas-del-lead').first().textContent()) || ''
    assert('拦截弹窗说「不能删除」', lead.includes('不能删除'), lead.trim().slice(0, 40))
    const items = await page.locator('.cas-del-list li').allTextContents()
    assert('列出了阻断单据', items.length > 0, items.join(' / '))
    assert('阻断项是中文「销售单」', items.some(t => t.includes('销售单')), items.join(' / '))
    const hasDisable = await page.getByRole('button', { name: '改为停用', exact: true }).count()
    assert('给了「改为停用」出口', hasDisable === 1)
    const hasConfirmDel = await page.getByRole('button', { name: '确认删除', exact: true }).count()
    assert('被拦下时**没有**「确认删除」按钮', hasConfirmDel === 0)
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await page.waitForTimeout(300)
  }
  await page.fill('.cas-kw', '')
  await page.waitForTimeout(700)
}

/* ============ 三、自建测试客户：停用 → 找回 → 启用 → 删除 ============ */
const TNAME = '【验收】停用删除-' + STAMP.slice(-5)
let cid = null
{
  const r = await api.post(`${BASE}/api/contacts`, {
    headers: H, data: { name: TNAME, type: 'customer', boss_name: '验收', channel: '便利店' },
  })
  const j = await r.json()
  cid = j && j.id
  assert('测试客户已创建', !!cid, 'cid=' + cid + ' status=' + r.status())

  // 刷新列表并搜到它
  await page.goto(`${BASE}/?v=${STAMP}b#/archive/customers`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('table.tbl tbody tr', { timeout: 30000 })
  await page.fill('.cas-kw', TNAME)
  await page.waitForTimeout(800)
  assert('新客户出现在默认列表', await page.locator('table.tbl tbody tr').count() === 1)

  /* --- 停用 --- */
  await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '停用', exact: true }).click()
  await page.waitForTimeout(1200)
  const afterStop = await page.locator('table.tbl tbody tr').count()
  assert('停用后该行从默认列表消失', afterStop === 0, '剩 ' + afterStop + ' 行')

  /* --- 勾「显示已停用」找回它 --- */
  await page.locator('.cas-showoff input').check()
  await page.waitForTimeout(1200)
  const back = await page.locator('table.tbl tbody tr').count()
  assert('勾选「显示已停用」后能看到它', back === 1, '行数 ' + back)
  const tagTxt = await page.locator('.cas-off-tag').first().textContent().catch(() => '')
  assert('该行带「已停用」标记', (tagTxt || '').includes('已停用'), tagTxt)
  const editTxt = await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '启用', exact: true }).count()
  assert('按钮变成「启用」', editTxt === 1)

  /* --- 再启用 --- */
  await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '启用', exact: true }).click()
  await page.waitForTimeout(1200)
  await page.locator('.cas-showoff input').uncheck()
  await page.waitForTimeout(1200)
  assert('启用后回到默认列表', await page.locator('table.tbl tbody tr').count() === 1)

  /* --- 删除（零引用，应放行）--- */
  await page.locator('table.tbl tbody tr').first().getByRole('button', { name: '删除', exact: true }).click()
  await page.waitForSelector('.cas-del-lead', { timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector('.cas-del-loading'), null, { timeout: 15000 })
  const lead2 = (await page.locator('.cas-del-lead').first().textContent()) || ''
  assert('可删时提示「删除后不可恢复」', lead2.includes('不可恢复'), lead2.trim().slice(0, 50))
  const cbtn = page.getByRole('button', { name: '确认删除', exact: true })
  assert('可删时有「确认删除」按钮', await cbtn.count() === 1)
  await cbtn.click()
  await page.waitForTimeout(2000)
  const gone = await page.locator('table.tbl tbody tr').count()
  assert('删除后列表里没有它了', gone === 0, '剩 ' + gone + ' 行')

  /* --- 接口侧复核：真的没了 --- */
  const chk = await api.get(`${BASE}/api/contacts/${cid}`)
  assert('接口查该客户 → 404（真删了，不是前端藏了）', chk.status() === 404, 'HTTP ' + chk.status())
}

/* ============ 四、无 JS 异常 ============ */
assert('无 JS 运行时异常', errs.length === 0, errs.slice(0, 3).join(' ｜ '))

console.log(out.join('\n'))
console.log('\n' + (fails === 0 ? '🎉 全部通过' : `❌ 失败 ${fails} 项`), `（共 ${out.length} 项）`)
console.log('测试客户 id =', cid, '（已通过 UI 删除）')
await browser.close()
process.exit(fails === 0 ? 0 : 1)
