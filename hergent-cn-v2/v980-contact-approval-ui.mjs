// v980 前端真机验证：客户档案 › 待审批面板 + 敏感字段提交后的提示与回退
// 用法：node v980-contact-approval-ui.mjs <BASE> <BOSS_TOKEN> <SALES_TOKEN>
import { chromium } from 'playwright'

const [BASE, BOSS, SALES] = process.argv.slice(2)
const host = new URL(BASE).hostname

let pass = 0, fail = 0
function A (label, cond, extra = '') {
  if (cond) { pass++; console.log('  ✅', label) }
  else { fail++; console.log('  ❌', label, extra) }
}

async function ctxWith (b, token) {
  const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } })
  await ctx.addCookies([
    { name: 'erp_token', value: token, domain: host, path: '/', httpOnly: true, secure: false, sameSite: 'Lax' },
    { name: 'hergent_auth', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
    { name: 'csrf_token', value: 'v980', domain: host, path: '/', secure: false, sameSite: 'Lax' },
    { name: 'hergent_tenant', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  ])
  return ctx
}


/* ── 0. 自愈式备数 ────────────────────────────────────────────────
   为什么脚本自己准备数据：待审队列是**有状态**的，上一次跑到一半退出、
   或者中途通过了一条，下一次的"应该有 2 条"就永远对不上。手工清库不是办法
   （谁跑都得先清），所以这里用 HTTP 把状态摆平：先把客户三个字段改回原值，
   再把残留的 pending 逐条驳回，最后用 sales 身份提交两条新的。 */
const H = (tok) => ({
  Cookie: `erp_token=${tok}; csrf_token=v980; hergent_tenant=1`,
  'X-CSRF-Token': 'v980',
  'Content-Type': 'application/json',
})
async function call (tok, path, method = 'GET', body) {
  const r = await fetch(BASE + path, {
    method, headers: H(tok), body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: r.status, data: await r.json().catch(() => ({})) }
}
const CID = 2214
await call(BOSS, `/api/contacts/${CID}`, 'PUT', { credit_limit: 0, credit_days: 0, settlement_method: '现结' })
const stale = await call(BOSS, '/api/contact-approvals?status=pending')
for (const it of (stale.data.items || [])) await call(BOSS, `/api/contact-approvals/${it.id}/reject`, 'POST', { note: '重置' })
const mk = await call(SALES, `/api/contacts/${CID}`, 'PUT', { credit_limit: 5000, credit_days: 30 })
const expN = ((mk.data && mk.data.pending) || []).length
console.log(`（备数完成：sales 提交 ${expN} 项待审）`)

const b = await chromium.launch({ channel: 'chrome', headless: true })

/* ── 一、boss 视角 ─────────────────────────────── */
console.log('\n一、boss 视角（待审批入口 + 面板）')
const c1 = await ctxWith(b, BOSS)
const p = await c1.newPage()
const errs = []
p.on('pageerror', e => errs.push(String(e).split('\n')[0]))
await p.goto(`${BASE}/#/archive/customers`, { waitUntil: 'domcontentloaded' })
await p.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await p.waitForTimeout(1500)

const apprBtn = p.locator('.cas-appr-btn')
A('工具条出现「待审批」按钮（boss 才看得到）', await apprBtn.count() === 1)
const btnTxt = (await apprBtn.innerText().catch(() => '')).replace(/\s+/g, '')
A(`按钮带数量角标 ${expN}`, btnTxt.includes(String(expN)), btnTxt)

await apprBtn.click()
await p.waitForTimeout(1200)
const dlg = p.locator('[role="dialog"]').filter({ hasText: '待审批变更' })
A('面板打开', await dlg.count() === 1)
const body = await dlg.innerText()
A('列出全部待审条', await dlg.locator('tbody tr').count() === expN,
  '实际 ' + await dlg.locator('tbody tr').count())
A('值带单位（元 / 天）', /0\s*元/.test(body) && /5000\s*元/.test(body) && /30\s*天/.test(body),
  body.replace(/\s+/g, ' ').slice(0, 200))
A('显示提出人', /刘小顶/.test(body))
A('两条项目名都在', /信用额度/.test(body) && /账期/.test(body))

/* 通过「信用额度」那一条 */
const rowCl = dlg.locator('tr', { hasText: '信用额度' })
await rowCl.getByRole('button', { name: '通过' }).click()
await p.waitForTimeout(1800)
// ⚠️ 不能拿整块文本判「信用额度没了」：面板顶部说明里就写着「信用额度 / 账期 / 结算方式」，
//    `/信用额度/` 恒为真 ⇒ 这条断言等于没写。必须按**表格行**数。
A('通过后该行消失（表格里不再有「信用额度」行）',
  await dlg.locator('tbody tr', { hasText: '信用额度' }).count() === 0)
A('剩下的是「账期」那一行', await dlg.locator('tbody tr', { hasText: '账期' }).count() === expN - 1)
const toasts = await p.locator('.toast, .toast-item, [class*="toast"]').allInnerTexts().catch(() => [])
A('有成功提示', toasts.join(' ').includes('信用额度') || toasts.length > 0, toasts.join(' | ').slice(0, 120))

// 页脚那颗「关闭」与右上角 X 的 aria-label 同名 ⇒ 必须作用域到页脚，否则 strict 报错
await dlg.locator('.ui-modal-ft').getByText('关闭', { exact: true }).click()
await p.waitForTimeout(600)
A('通过一条后角标减 1', (await apprBtn.innerText()).replace(/\s+/g, '').includes(String(expN - 1)),
  await apprBtn.innerText())
A('无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '))
await p.screenshot({ path: '/tmp/v980-approve-panel.png' })

/* ── 二、boss 自己改额度：不该出现审批提示 ────────── */
console.log('\n二、boss 改额度 ⇒ 直接生效、无审批提示')
await p.locator('.cas-kw').fill('众享供应链')
await p.waitForTimeout(1500)
A('搜索能定位到该客户', await p.locator('table.tbl tbody tr', { hasText: '众享供应链' }).count() >= 1)
await p.locator('table.tbl tbody tr', { hasText: '众享供应链' }).first()
  .getByRole('button', { name: '编辑' }).click()
await p.waitForSelector('[role="dialog"]', { timeout: 15000 })
await p.waitForTimeout(600)
const fdlg = p.locator('[role="dialog"]').filter({ hasText: '编辑客户' })
// 页签是 `.cas-tab`（v974 五组页签），不是 `.main-tab`；早先写成 .main-tab 且 `.catch(()=>{})`
// 把失败吞掉 ⇒ 一直停在「基本信息」，额度格当然找不到（断言红得莫名其妙）。
await fdlg.locator('.cas-tab', { hasText: '结算关系' }).click()
await p.waitForTimeout(600)
const creditInput = fdlg.locator('label.cas-f', { hasText: '信用额度' }).locator('input').first()
A('找到「信用额度」输入框', await creditInput.count() === 1)
await creditInput.fill('6666')
await p.waitForTimeout(200)
await fdlg.getByRole('button', { name: '保存' }).click()
await p.waitForTimeout(1800)
const t2 = await p.locator('[class*="toast"]').allInnerTexts().catch(() => [])
A('提示是「已保存 N 处改动」，不是「已提交审批」',
  t2.join(' ').includes('已保存') && !t2.join(' ').includes('审批'), t2.join(' | ').slice(0, 140))
await c1.close()

/* ── 三、sales 改额度：提示已提交 + 表单值退回 ──────── */
console.log('\n三、sales 改额度 ⇒ 提示已提交、表单退回旧值')
const c2 = await ctxWith(b, SALES)
const p2 = await c2.newPage()
const errs2 = []
p2.on('pageerror', e => errs2.push(String(e).split('\n')[0]))
await p2.goto(`${BASE}/#/archive/customers`, { waitUntil: 'domcontentloaded' })
await p2.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await p2.waitForTimeout(1500)
A('sales 也看到「待审批」按钮吗（应看不到：can_approve=false）',
  await p2.locator('.cas-appr-btn').count() === 0)
await p2.locator('.cas-kw').fill('众享供应链')
await p2.waitForTimeout(1500)
await p2.locator('table.tbl tbody tr', { hasText: '众享供应链' }).first()
  .getByRole('button', { name: '编辑' }).click()
await p2.waitForTimeout(1500)
const fd2 = p2.locator('[role="dialog"]').filter({ hasText: '编辑客户' })
await fd2.locator('.cas-tab', { hasText: '结算关系' }).click()
await p2.waitForTimeout(600)
const ci2 = fd2.locator('label.cas-f', { hasText: '信用额度' }).locator('input').first()
A('sales 能打开编辑弹窗并看到额度格', await ci2.count() === 1)
const before = await ci2.inputValue()
await ci2.fill('8888')
await p2.waitForTimeout(200)
await fd2.getByRole('button', { name: '保存' }).click()
await p2.waitForTimeout(2000)
const t3 = await p2.locator('[class*="toast"]').allInnerTexts().catch(() => [])
A('提示里带「已提交老板审批」', t3.join(' ').includes('审批'), t3.join(' | ').slice(0, 160))
A('提示里带「当前值未变」', t3.join(' ').includes('当前值'), t3.join(' | ').slice(0, 160))
const stillOpen = await p2.locator('[role="dialog"]').filter({ hasText: '编辑客户' }).count()
if (stillOpen) {
  const after = await fd2.locator('label.cas-f', { hasText: '信用额度' }).locator('input').first().inputValue()
  A(`🔴 表单里的额度退回旧值（${before} ⇒ ${after}，不应是 8888）`, after !== '8888', `before=${before} after=${after}`)
} else {
  A('保存后弹窗已关（无改动残留）', true, '（弹窗已关，跳过回退断言）')
}
A('无 JS 报错', errs2.length === 0, errs2.slice(0, 2).join(' | '))
await p2.screenshot({ path: '/tmp/v980-sales-pending.png' })

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await b.close()
process.exit(fail ? 1 : 0)
