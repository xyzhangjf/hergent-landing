// v979 客户地图视图 —— 真机验收（无 key 降级态 + 视图切换 + 筛选联动）
// 用法：node customer-map-check.mjs <base> <token>
// 只读：不点「批量定位」（那会写库并消耗腾讯配额），只验界面与接口联动。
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
const reqs = []
page.on('pageerror', e => errs.push(String(e).split('\n')[0]))
page.on('request', r => { if (/\/api\/contacts\/map\//.test(r.url())) reqs.push(r.method() + ' ' + new URL(r.url()).pathname + new URL(r.url()).search) })

await page.goto(`${BASE}/#/archive/customers`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('table.tbl tbody tr', { timeout: 40000 })
await page.waitForTimeout(900)

/* 1. 视图切换器存在且默认列表 */
const sw = page.locator('.cas-viewsw .cas-vs')
A('顶部有「列表 / 地图」切换', await sw.count() === 2, (await sw.allInnerTexts()).join(' / '))
A('默认是列表视图（表格可见）', await page.locator('table.tbl tbody tr').count() > 0)
A('默认列表时没有发地图请求', reqs.length === 0, reqs.join(' , '))

/* 2. 切到地图 */
await sw.nth(1).click()
await page.waitForTimeout(2000)
A('切到地图后表格消失', await page.locator('table.tbl tbody tr').count() === 0)
A('地图容器存在', await page.locator('.cmap').count() === 1)
const barText = (await page.locator('.cmap-bar').innerText()).replace(/\s+/g, ' ').trim()
A('计数条显示当前筛选/已定位/待定位/无地址', /当前筛选/.test(barText) && /待定位/.test(barText) && /无地址/.test(barText), barText)
A('计数条数字与库一致（702 / 0 / 295 / 407）', /702/.test(barText) && /295/.test(barText) && /407/.test(barText), barText)
A('未配 key 时给出申请指引（不是空白）', /腾讯位置服务/.test(await page.locator('.cmap-guide').innerText()))
A('指引里有「重新检查」按钮', await page.locator('.cmap-guide button').count() >= 1)
A('未配 key 时「批量定位」按钮不出现', await page.locator('.cmap-bar').getByText(/批量定位/).count() === 0)
A('地图初始化请求已发出（config）', reqs.some(r => /\/config/.test(r)), reqs.join(' , '))
await page.screenshot({ path: '/tmp/v979-map-nokey.png' })

/* 3. 筛选联动（片区树）：切到樊城，地图计数跟着变 */
await page.locator('.cas-tree-item', { hasText: '樊城' }).first().click()
await page.waitForTimeout(1800)
const bar2 = (await page.locator('.cmap-bar').innerText()).replace(/\s+/g, ' ').trim()
A('选片区后地图计数跟着变（樊城 243 / 待定位 126）', /243/.test(bar2) && /126/.test(bar2), bar2)
A('选片区后请求带上 region 参数', reqs.some(r => /region=/.test(r)), reqs.filter(r => /points/.test(r)).slice(-2).join(' , '))
await page.screenshot({ path: '/tmp/v979-map-region.png' })

/* 4. 切回列表：表格回来、片区筛选保留 */
await sw.nth(0).click()
await page.waitForTimeout(1200)
A('切回列表表格恢复', await page.locator('table.tbl tbody tr').count() > 0)
const totalTxt = (await page.locator('.cas-pageinfo').innerText().catch(() => '')).replace(/\s+/g, ' ')
A('列表保留片区筛选（共 243 条）', /243/.test(totalTxt) || /243/.test(await page.locator('.cas-stat').innerText()), totalTxt)

/* 5. 无 JS 报错 */
const realErrs = errs.filter(e => !/403|Failed to load resource/.test(e))
A('全程无 JS 报错', realErrs.length === 0, realErrs.slice(0, 3).join(' / '))

await b.close()
console.log(out.join('\n'))
console.log(fails === 0 ? `\n✅ 全部通过（${out.length} 项）` : `\n❌ 失败 ${fails} 项 / 共 ${out.length} 项`)
process.exit(fails === 0 ? 0 : 1)
