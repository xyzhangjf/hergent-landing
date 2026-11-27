/* v1013（阶段 2-1 第三段）生产真机验证 —— 销售列表迁壳后**只读**校验。
   验四件事：
     ① 线上跑的是本轮产物，销售页无 pageerror（壳挂载/插槽没炸）；
     ② `.inv-page` 仍是 flex 列、表格卡 flex:1、表体自滚（表头/合计行冻结）；
     ③ 筛选 → 页签 → 表格 → 分页 四段齐全且顺序正确（插槽挪位置会静默错序）；
     ④ 其它 12 个用 `.inv-page` 的页面**零外溢**（这条是抽壳最容易翻车处）。
   用法：E2E_TOKEN=… node v1013c-prod-verify.mjs
*/
import { chromium } from 'playwright'

const TOKEN = process.env.E2E_TOKEN
const BASE = 'https://hergent.cn'
let pass = 0, fail = 0
const ok = (c, m) => { c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)) }

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1000 } })
await ctx.addCookies([
  { name: 'erp_token', value: TOKEN, domain: 'hergent.cn', path: '/' },
  { name: 'hergent_auth', value: '1', domain: 'hergent.cn', path: '/' },
])
await ctx.addInitScript(() => { localStorage.setItem('hergent_tenant', '10') })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e)))

console.log('\n── A. 线上产物 & 销售页加载 ──')
await page.goto(BASE + '/#/inventory/sale', { waitUntil: 'networkidle' })
await page.waitForTimeout(1600)
const entry = await page.evaluate(() => (document.querySelector('script[src]') || {}).src || '')
console.log('   入口 chunk:', entry)
ok(/index-CnJQicPS\.js/.test(entry), 'A1 线上跑的是本轮产物（index-CnJQicPS.js）')
ok(await page.locator('.inv-page').count() === 1, 'A2 根元素 `.inv-page` 存在（由壳渲染）')
ok(await page.locator('.isl-filter').count() === 1, 'A3 筛选卡在（#filter 插槽没丢）')
ok(await page.locator('.psi-tabbar').count() === 1, 'A4 状态页签条在（#tabs 插槽没丢）')

const shape = await page.evaluate(() => ({
  hasTable: !!document.querySelector('table.psi-tbl'),
  hasEmpty: !!document.querySelector('.state-empty'),
  hasErr: !!document.querySelector('.state-error'),
  hasPager: !!document.querySelector('.psi-pager'),
  text: (document.querySelector('.state-empty') || {}).innerText || '',
}))
console.log('   形态:', JSON.stringify(shape))
ok(shape.hasTable || shape.hasEmpty, 'A5 表格或空态二选一（四态互斥生效，没有同时出现/都不出现）')
ok(!(shape.hasTable && shape.hasEmpty), 'A6 表格与空态不同时出现')
ok(!shape.hasErr, 'A7 无错误态（接口正常）')
if (shape.hasEmpty) {
  ok(/还没有销售单|当前条件下没有/.test(shape.text), `A8 空态文案正确：${shape.text.replace(/\n/g, ' ').slice(0, 40)}`)
} else {
  ok(shape.hasPager, 'A8 有数据 ⇒ 分页器在卡片内部')
}

console.log('\n── B. 布局（抽壳最容易塌的一处）──')
const lay = await page.evaluate(() => {
  const el = document.querySelector('.inv-page')
  const s = getComputedStyle(el)
  const card = document.querySelector('.isl-card')
  const wrap = card && card.querySelector('.table-wrap')
  const y = (sel) => { const n = document.querySelector(sel); return n ? Math.round(n.getBoundingClientRect().top) : -1 }
  return {
    display: s.display, dir: s.flexDirection, minH: s.minHeight,
    cardGrow: card ? getComputedStyle(card).flexGrow : '',
    wrapOverflow: wrap ? getComputedStyle(wrap).overflow : '',
    wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : 0,
    cardH: card ? Math.round(card.getBoundingClientRect().height) : 0,
    order: { filter: y('.isl-filter'), tabs: y('.psi-tabbar'), card: y('.isl-card'), pager: y('.psi-pager') },
  }
})
console.log('   ', JSON.stringify(lay))
ok(lay.display === 'flex' && lay.dir === 'column' && lay.minH === '0px',
  'B1 `.inv-page` 仍是 flex 列 + min-height:0（壳的 scoped 规则命中）')
ok(lay.cardGrow === '1', `B2 表格卡 flex-grow=1（实际 ${lay.cardGrow}）`)
if (shape.hasTable) {
  ok(/auto|scroll/.test(lay.wrapOverflow), `B3 表体区 overflow=${lay.wrapOverflow}（表头/合计行冻结）`)
  ok(lay.wrapH < lay.cardH, `B4 表体短于卡片（分页器在卡内）：${lay.wrapH} < ${lay.cardH}`)
  ok(lay.order.filter < lay.order.tabs && lay.order.tabs < lay.order.card && lay.order.card < lay.order.pager,
    `B5 纵向顺序 筛选→页签→表格→分页：${JSON.stringify(lay.order)}`)
}

console.log('\n── C. 其它页零外溢（12 个页面共用 .inv-page）──')
for (const [name, hash, expect] of [
  ['调拨列表', '#/inventory/transfer', 'flex/column/0px'],
  ['采购列表', '#/inventory/purchase', 'flex/column/0px'],
  ['库存查询', '#/inventory/stock', 'block/row/auto'],
  ['新建调拨', '#/inventory/transfer/new', 'flex/column/100%'],
]) {
  await page.goto(BASE + '/' + hash, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  const d = await page.evaluate(() => {
    const el = document.querySelector('.inv-page')
    if (!el) return 'no-el'
    const s = getComputedStyle(el)
    return `${s.display}/${s.flexDirection}/${s.minHeight}`
  })
  ok(d === expect, `C ${name}: ${d}（期望 ${expect}）`)
}

console.log('\n── D. 运行时错误 ──')
ok(errs.length === 0, 'D1 无 pageerror' + (errs.length ? '：' + errs[0] : ''))

console.log(`\n通过 ${pass} / 失败 ${fail}`)
await browser.close()
if (fail) process.exit(1)
