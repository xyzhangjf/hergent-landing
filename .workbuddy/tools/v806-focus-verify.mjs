/**
 * v806 修复候选验证（只读）：把待上线的两条规则注入**真实生产页面**，
 * 验证「输入控件四边等宽 / 裁切容器内按钮环保全 / 普通容器按钮风格不变」。
 *
 * 用法：node .workbuddy/tools/v806-focus-verify.mjs --demo
 */
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const BASE = arg('url', 'https://hergent.cn')
const DEMO = argv.includes('--demo')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/* 与 variables.css 待上线规则同源（这里加 !important 只为在未部署的生产页覆盖旧值） */
const CANDIDATE = `
:is(input,select,textarea):where(:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file])):not(.err):not(.err *):focus-visible:focus-visible{
  outline-offset:-2px!important;
}
:is(.sb-nav,.tb-strip,.table-wrap,.seg,.pa-filters) :where(button,a,input,select,textarea,summary,[tabindex]):focus-visible:focus-visible{
  outline-offset:-2px!important;
}
`

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3 })
const page = await ctx.newPage()
await page.goto(BASE + '/?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 })
await sleep(2500)
if (DEMO) {
  await page.evaluate(() => { const el = [...document.querySelectorAll('button,a')].find(x => /演示/.test(x.textContent || '')); if (el) el.click() })
  await sleep(3200)
}
await page.evaluate(() => { location.hash = '#/archive/products' })
await sleep(3000)
await page.addStyleTag({ content: CANDIDATE })

let failed = 0
const ok = (cond, label, extra = '') => {
  console.log(`  ${cond ? '✅' : '❌'} ${label}${extra ? ' ' + extra : ''}`)
  if (!cond) failed++
}

const styleOf = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s)
  if (!el) return null
  const c = getComputedStyle(el)
  return {
    cls: (el.className || '').toString().slice(0, 44),
    outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor,
    offset: c.outlineOffset,
    border: c.borderTopWidth + ' ' + c.borderTopColor,
    radius: c.borderTopLeftRadius,
    focusVisible: el.matches(':focus-visible'),
    focused: document.activeElement === el,
  }
}, sel)

console.log('── A) 商品档案搜索框（点击聚焦）──')
const box = await page.locator('.pa-kw').boundingBox()
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
await sleep(350)
const kw = await styleOf('.pa-kw')
console.log('   ', JSON.stringify(kw))
ok(kw.focused && kw.focusVisible, '真实点击触发 :focus-visible')
ok(kw.offset === '-2px', '文本控件焦点环完全内缩 -2px', kw.offset)
ok(/solid 2px/.test(kw.outline), '焦点环仍是 2px 实线', kw.outline)
ok(kw.radius === '12px', '圆角半径未变', kw.radius)
await page.screenshot({ path: '/tmp/v806-verify-pa.png', clip: { x: box.x - 24, y: box.y - 24, width: box.width + 48, height: box.height + 48 } })

console.log('\n── B) 裁切容器内的按钮（真 Tab 键聚焦）──')
/* 重置焦点到 body，再发真 Tab（程序化 .focus() 不触发 :focus-visible） */
await page.evaluate(() => { document.activeElement.blur(); document.body.setAttribute('tabindex', '-1'); document.body.focus() })
let sidebar = null
for (let i = 0; i < 24; i++) {
  await page.keyboard.press('Tab')
  await sleep(60)
  const cur = await page.evaluate(() => {
    const el = document.activeElement
    if (!el) return null
    const c = getComputedStyle(el)
    return { cls: (el.className || '').toString(), tag: el.tagName.toLowerCase(), offset: c.outlineOffset, outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor, fv: el.matches(':focus-visible') }
  })
  if (cur && /sb-item/.test(cur.cls)) { sidebar = cur; break }
}
/* 🔴 侧栏/顶栏有 `transition:all`，立刻采样会拿到 outline-offset 的动画中间态
   （实测 -1px / 中间色），必须等过渡落定再读（v716 同款坑） */
await sleep(320)
if (sidebar) {
  sidebar = await page.evaluate(() => {
    const el = document.activeElement
    const c = getComputedStyle(el)
    return { cls: (el.className || '').toString(), tag: el.tagName.toLowerCase(), offset: c.outlineOffset, outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor, fv: el.matches(':focus-visible') }
  })
}
console.log('   ', JSON.stringify(sidebar))
ok(!!sidebar, 'Tab 能到达侧栏按钮')
if (sidebar) {
  ok(sidebar.offset === '-2px', '侧栏按钮（.sb-nav 裁切容器）焦点环内缩 -2px', sidebar.offset)
  ok(/solid 2px/.test(sidebar.outline), '侧栏按钮焦点环仍是 2px 实线', sidebar.outline)
}

console.log('\n── C) 普通容器里的按钮：风格必须不变 ──')
/* 页面头部的「+ 新增」按钮不在裁切容器内，应保持全局外扩 2px */
let plain = null
for (let i = 0; i < 40; i++) {
  await page.keyboard.press('Tab')
  await sleep(50)
  const cur = await page.evaluate(() => {
    const el = document.activeElement
    if (!el) return null
    const c = getComputedStyle(el)
    const inClip = !!el.closest('.sb-nav,.tb-strip,.table-wrap,.seg,.pa-filters')
    return { cls: (el.className || '').toString(), tag: el.tagName.toLowerCase(), offset: c.outlineOffset, inClip, fv: el.matches(':focus-visible') }
  })
  if (cur && !cur.inClip && cur.tag === 'button' && /btn/.test(cur.cls) && cur.fv) { plain = cur; break }
}
/* 同 B：等 `transition:all` 落定，否则读到的是动画中间态（实测 1px） */
await sleep(320)
if (plain) {
  plain = await page.evaluate(() => {
    const el = document.activeElement
    const c = getComputedStyle(el)
    return { cls: (el.className || '').toString(), tag: el.tagName.toLowerCase(), offset: c.outlineOffset, inClip: false, fv: el.matches(':focus-visible') }
  })
}
console.log('   ', JSON.stringify(plain))
ok(!!plain, 'Tab 能到达普通容器按钮')
if (plain) ok(plain.offset === '2px', '普通容器按钮仍保持外扩 2px（无视觉回归）', plain.offset)

console.log('\n── D) 深色主题令牌仍生效 ──')
await page.evaluate(() => document.documentElement.classList.add('dark'))
await sleep(150)
const darkVal = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--p-dark').trim())
console.log('    dark --p-dark =', darkVal)
ok(darkVal.toLowerCase() === '#6fada8', '深色段 --p-dark 未被改动', darkVal)

console.log(`\n${failed === 0 ? '✅ ALL PASS' : '❌ FAILED ' + failed}`)
await browser.close()
process.exit(failed === 0 ? 0 : 1)
