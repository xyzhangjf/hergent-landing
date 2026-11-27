// v980 验证：三处「未登记前缀 ⇒ 403」修好后，界面是否真的能取到数
// 用法：node v980-unmapped-fix-check.mjs <BASE> <TOKEN>
import { chromium } from 'playwright'

const [BASE, TOKEN] = process.argv.slice(2)
const host = new URL(BASE).hostname
const b = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: host, path: '/', httpOnly: true, secure: false, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  { name: 'csrf_token', value: 'v980', domain: host, path: '/', secure: false, sameSite: 'Lax' },
  { name: 'hergent_tenant', value: '1', domain: host, path: '/', secure: false, sameSite: 'Lax' },
])

const p = await ctx.newPage()
const errs = []
const reqs = []
p.on('pageerror', e => errs.push(String(e).split('\n')[0]))
p.on('response', r => {
  const u = r.url()
  if (/\/api\/(commitments|openapi|monitor|warehouse-reorder-points)/.test(u)) {
    reqs.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), status: r.status() })
  }
})

let pass = 0, fail = 0
function A (label, cond, extra = '') {
  if (cond) { pass++; console.log('  ✅', label) }
  else { fail++; console.log('  ❌', label, extra) }
}

/* ── 一、商品档案 › 按仓补货点 ───────────────────────────── */
console.log('\n一、商品档案 › 主数据子表 › 按仓补货点')
await p.goto(`${BASE}/#/archive/products`, { waitUntil: 'domcontentloaded' })
await p.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await p.waitForTimeout(800)
// 用「有补货点数据」的那条商品作样本（验证脚本运行前已给列表首行 id=2472
// 「新希望塑杯燕麦谷粒风味发酵乳150g」临时写入 临期仓 24/8，验完删除）：
// 拿一个没配过的商品验不出「渲染了数据」——它的空态和「接口 403」长得一模一样。
await p.locator('table.tbl tbody tr').first().waitFor({ timeout: 15000 })
await p.locator('table.tbl tbody tr').first().getByText('编辑', { exact: true }).click()
await p.waitForSelector('#pa-edit-title', { timeout: 15000 })
await p.waitForTimeout(600)
// 第一行商品是 id=1160 吗？不确定 ⇒ 用接口实测的那条记录的 pid 反查标题
const title = await p.locator('#pa-edit-title').innerText()
await p.locator('.pa-modal.pa-edit .main-tab', { hasText: '主数据子表' }).click()
await p.waitForTimeout(1200)

const rpReq = reqs.filter(r => r.url.includes('warehouse-reorder-points'))
A('补货点接口不再是 403', rpReq.length > 0 && rpReq.every(r => r.status === 200),
  JSON.stringify(rpReq))
const rpBox = p.locator('.pa-modal.pa-edit').getByText('按仓补货点')
A('页面上有「按仓补货点」区块', await rpBox.count() >= 1)
const rpTable = await p.locator('.pa-modal.pa-edit table').allInnerTexts()
const rpText = rpTable.join(' | ')
A('子表渲染出表头（仓库/补货点/安全库存）',
  /仓库/.test(rpText) && /补货点/.test(rpText) && /安全库存/.test(rpText), rpText.slice(0, 160))
// 🔴 数字读不出来不是 bug：补货点/安全库存那两列是**就地可改的输入框**
//    （`.pa-sub-num`），值是 input.value 而不是文本节点里的字。
const rpRow = await p.locator('.pa-modal.pa-edit tr', { hasText: '临期仓' }).locator('input')
  .evaluateAll(els => els.map(e => e.value))
A('子表里真的渲染出那行数据（临期仓 24 / 8）',
  rpRow.includes('24') && rpRow.includes('8'), JSON.stringify(rpRow))
A('没有落在「暂无按仓补货点」空态', !/暂无按仓补货点/.test(rpText))
console.log('     弹窗标题:', title.replace(/\s+/g, ' ').slice(0, 40))
console.log('     子表文本:', rpText.replace(/\s+/g, ' ').slice(0, 200))

await p.locator('.pa-modal.pa-edit .pa-x').click()
await p.waitForTimeout(400)
if (await p.locator('.pa-modal-ft').getByText('确认放弃').count()) {
  await p.locator('.pa-modal-ft').getByText('确认放弃').click()
  await p.waitForTimeout(300)
}

/* ── 二、目标与返利 › 厂家承诺台账 ───────────────────────── */
// 换新 page 而不是同一 page 改 hash：hash 变化不触发 domcontentloaded，
// 而 SPA 内切换到重页面时路由组件挂载有延迟 ⇒ 用固定 sleep 验会得到假阴性。
console.log('\n二、目标与返利 › 厂家承诺')
reqs.length = 0
const p2 = await ctx.newPage()
p2.on('response', r => {
  const u = r.url()
  if (/\/api\/(commitments|openapi)/.test(u)) reqs.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), status: r.status() })
})
// v396 起页内不再有页签条，六个页签各自是独立路由 + `?tab=`，故直达而不是点页签
await p2.goto(`${BASE}/#/rebate?tab=promises`, { waitUntil: 'domcontentloaded' })
await p2.waitForSelector('h1', { timeout: 25000 })
await p2.waitForTimeout(2200)
const cReq = reqs.filter(r => r.url.includes('/api/commitments'))
A('承诺接口 200（不再 403）', cReq.length > 0 && cReq.every(r => r.status === 200),
  JSON.stringify(cReq))
const body = await p2.locator('.page').first().innerText()
A('没有出现「路径未配置访问模块」',
  !/路径未配置访问模块/.test(body),
  (body.match(/.{0,40}路径未配置访问模块.{0,40}/) || [''])[0])
A('承诺区块渲染出内容（表头/空态二选一，不是报错）',
  /承诺|兑现|品牌|业务员/.test(body), body.replace(/\s+/g, ' ').slice(0, 140))

/* ── 三、开放 API 控制台 ─────────────────────────────────── */
console.log('\n三、开放 API 控制台')
reqs.length = 0
errs.length = 0
const p3 = await ctx.newPage()
p3.on('response', r => {
  const u = r.url()
  if (/\/api\/(commitments|openapi)/.test(u)) reqs.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), status: r.status() })
})
await p3.goto(`${BASE}/#/openapi/console`, { waitUntil: 'domcontentloaded' })
await p3.waitForSelector('h1', { timeout: 25000 })
await p3.waitForTimeout(2000)
const oReq = reqs.filter(r => r.url.includes('/api/openapi'))
A('openapi 接口 200（不再 403）', oReq.length > 0 && oReq.every(r => r.status === 200), JSON.stringify(oReq))
const obody = await p3.locator('.page').first().innerText()
A('页面没有「路径未配置访问模块」', !/路径未配置访问模块/.test(obody))
A('页面渲染出控制台内容（服务地址 + 令牌 + 鉴权方式）',
  /服务地址/.test(obody) && /令牌/.test(obody) && /鉴权方式/.test(obody),
  obody.replace(/\s+/g, ' ').slice(0, 160))
A('无 JS 报错', errs.length === 0, errs.slice(0, 2).join(' | '))

await p3.screenshot({ path: '/tmp/v980-openapi.png' })
await p2.screenshot({ path: '/tmp/v980-commitments.png' })
await p.screenshot({ path: '/tmp/v980-commitments.png' })

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await b.close()
process.exit(fail ? 1 : 0)
