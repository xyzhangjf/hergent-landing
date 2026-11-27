/**
 * P4 手工录入台 —— 真机渲染验收（无头 Playwright）。
 *
 * 为什么要有这个脚本：内置浏览器窗口不在前台时，`tab_screenshot` 会因为
 * 整页高度超 10MiB 直接拒拍、`dom_cua_get_visible_dom` 返回空串，等于验不了。
 * 但「构建通过 + 接口字段对」**证明不了条件渲染没坏**（本项目栽过：`hasAlt`
 * 漏定义导致整块条件区块静默消失，build/guard/md5 全绿）。
 * 所以在真实站点上用真 token 跑一遍，断言关键节点**存在且文案含关键数字**。
 *
 * 用法：node payroll-p4-visual-check.mjs <boss_token>
 * 纪律：脚本必须放在 hergent-cn-v2/ 目录下（否则 Vite/依赖解析不到）。
 */
import { chromium } from 'playwright'
import fs from 'node:fs'

const TOKEN = process.argv[2]
if (!TOKEN) { console.error('用法：node payroll-p4-visual-check.mjs <boss_token>'); process.exit(1) }

const OUT = 'p4-shots'
fs.mkdirSync(OUT, { recursive: true })

let fails = 0
function check(label, cond, extra = '') {
  console.log(`  ${cond ? '✅' : '❌'} ${label}${extra ? '  ' + extra : ''}`)
  if (!cond) fails++
}

// 复用本机已装的 Chrome：playwright 自带的 chromium 没下载（用户 Mac 上有 Chrome，
// 没必要为了一次验收再下一个 200MB 的浏览器）
const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })

// CSRF：后端只校验「cookie 与 X-CSRF-Token 头相等」（不绑 session），
// 前端从 cookie 读值自动塞头。注入一个固定值即可，不必真走登录拿。
const CSRF = 'p4check' + Date.now().toString(36)

// 会话凭证是 httpOnly cookie，JS 设不了，只能走 context.addCookies
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/', httpOnly: true, secure: true, sameSite: 'Lax' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/', httpOnly: false, secure: true, sameSite: 'Lax' },
  { name: 'csrf_token', value: CSRF, domain: 'hergent.cn', path: '/', httpOnly: false, secure: true, sameSite: 'Lax' },
])

const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

await page.goto('https://hergent.cn/#/payroll?tab=commission', { waitUntil: 'networkidle', timeout: 60000 })
await page.waitForTimeout(2500)

// 进「手工录入」页签
const entryTab = page.locator('.comm-sub', { hasText: '手工录入' })
check('「手工录入」页签存在', await entryTab.count() > 0)
await entryTab.click()
await page.waitForTimeout(1500)

// ① 面板与人数
const h2 = page.locator('.comm-panel h2', { hasText: '手工录入本月提成' })
check('面板标题存在', await h2.count() > 0)

const barText = await page.locator('.ep-bar').first().innerText().catch(() => '')
check('顶部条显示该录人数', /14 人/.test(barText), barText.replace(/\s+/g, ' ').slice(0, 80))

// ② 粘贴框
const ta = page.locator('.ep-ta')
check('粘贴框存在', await ta.count() === 1)

// ③ 粘 14 人（真数），点解析
const PASTE = [
  '刘善涛\t3871.71', '刘小顶\t324.66', '刘正宝\t1382.98', '周运潘\t2944.60',
  '毛辉\t1569.26', '王琴\t2221.13', '田顺达\t2431.57', '程欢欢\t4073.24',
  '柏万红\t906.57\t540.50', '马耀秀\t664.15\t317.40', '高海敏\t845.95\t200.57',
  '吴敏\t481.74\t56.68', '谢静\t445.23\t57.90', '赵艳\t524.43',
].join('\n')
await ta.fill(PASTE)
await page.locator('.ep-btns button', { hasText: '解析成表格' }).click()
await page.waitForTimeout(800)

const rows = page.locator('.ep-tbl tbody tr').filter({ hasNot: page.locator('.comm-empty') })
const rowCount = await rows.count()
// 14 行 + 1 行合计
check('解析出 14 人', rowCount === 15, `表格 ${rowCount} 行（含合计行）→ 数据 ${rowCount - 1} 人`)

const msg = await page.locator('.ep-msg').first().innerText().catch(() => '')
check('解析提示说识别出 14 人', /识别出 14 人/.test(msg), msg.slice(0, 60))

// ④ 保存
await page.locator('.ep-save button').click()
await page.waitForTimeout(2500)
const msg2 = await page.locator('.ep-msg').first().innerText().catch(() => '')
check('保存成功', /已保存 14 人/.test(msg2), msg2.replace(/\s+/g, ' ').slice(0, 90))

// ⑤ 对账必须平
await page.waitForTimeout(1200)
const recon = await page.locator('.ep-recon').first().innerText().catch(() => '')
check('对账显示差额 0', /差额 ¥0\.00/.test(recon) || /¥0\.00/.test(recon),
  recon.replace(/\s+/g, ' ').slice(0, 100))
check('录入合计 23,860.27', /23,860\.27/.test(recon), recon.replace(/\s+/g, ' ').slice(0, 100))

// ⑥ 对账表 14 行
const rcRows = page.locator('.ep-recon-tbl tbody tr')
check('对账表 14 行', await rcRows.count() === 14, `${await rcRows.count()} 行`)

// ⑦ 截图。⚠️ 不能用 window.scrollTo —— 这个站的滚动容器是内容区 div，不是 window，
//    真机踩过：scrollTo 之后截出来的两张图一模一样。用 scrollIntoViewIfNeeded 让目标自己滚进来。
const shot = async (name) => {
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: 0, width: 1440, height: 900 } })
}
await page.locator('.ep-paste').first().scrollIntoViewIfNeeded()
await shot('01-entry-paste')
await page.locator('.ep-tbl tbody tr').first().scrollIntoViewIfNeeded()
await shot('02-entry-table')
await page.locator('.ep-recon').first().scrollIntoViewIfNeeded()
await shot('03-entry-recon')

// ⑧ 末列「删」必须完整可见（曾因列宽总和 < min-width 被摊成一条绿缝）
const delBox = await page.locator('.ep-tbl tbody tr').first().locator('.act').first().boundingBox()
check('「删」完整可见', !!delBox && delBox.width >= 12 && delBox.height >= 12,
  delBox ? `w=${delBox.width} h=${delBox.height}` : '拿不到 boundingBox')

// ⑧ 页面无 JS 错误
check('无 JS 报错', errors.length === 0, errors.slice(0, 3).join(' | '))

// ⑨ 清空，避免污染真实数据
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(300)
page.once('dialog', d => d.accept())
await page.locator('.eb-acts button', { hasText: '清空本月录入' }).click()
await page.waitForTimeout(2000)
const msg3 = await page.locator('.ep-msg').first().innerText().catch(() => '')
check('清空成功', /已清空/.test(msg3), msg3.slice(0, 60))

await browser.close()
console.log(fails === 0 ? '\n✅ P4 真机渲染验收全绿' : `\n❌ ${fails} 项失败`)
process.exit(fails === 0 ? 0 : 1)
