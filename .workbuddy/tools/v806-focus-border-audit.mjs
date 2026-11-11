/**
 * v806 聚焦边框渲染审计（只读诊断，不改动任何页面数据）
 *
 * 用法：
 *   node .workbuddy/tools/v806-focus-border-audit.mjs --url https://hergent.cn --page /archive/products
 *   node .workbuddy/tools/v806-focus-border-audit.mjs --demo --shot /tmp/v806-pa.png
 *
 * 产出：控制台打印「聚焦前 / 聚焦后」的 computed style、祖先 overflow 链、
 *       以及聚焦区域的放大截图（可选）。用来判定「边框显示不完整」到底是被裁切、
 *       被覆盖、还是 outline 与 border 不重合。
 */
import { createRequire } from 'node:module'
import path from 'node:path'
/* 脚本放在仓库根 .workbuddy/tools/，但 playwright 装在 hergent-cn-v2/node_modules 下；
   ESM 裸包名按脚本所在目录解析 ⇒ 显式 createRequire 指过去。 */
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const BASE = arg('url', 'https://hergent.cn')
const PAGE = arg('page', '/archive/products')
const DEMO = argv.includes('--demo')
const SHOT = arg('shot', '')
const VW = parseInt(arg('vw', '1440'), 10)
const DPR = parseInt(arg('dpr', '3'), 10)
const DARK = argv.includes('--dark')
const INJECT = arg('inject', '')
const SCROLLX = parseInt(arg('scrollx', '0'), 10)
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: VW, height: 900 }, deviceScaleFactor: DPR })
const page = await ctx.newPage()
if (DARK) await page.addInitScript(() => { try { localStorage.setItem('hergent_theme', 'dark') } catch (e) {} })
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 160)))

await page.goto(BASE + '/?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 })
await sleep(2500)

if (DEMO) {
  const clicked = await page.evaluate(() => {
    const el = [...document.querySelectorAll('button,a')].find(x => /演示/.test(x.textContent || ''))
    if (el) { el.click(); return true }
    return false
  })
  console.log('演示入口点击:', clicked)
  await sleep(3200)
}

await page.evaluate((hash) => { location.hash = '#' + hash }, PAGE)
await sleep(3200)
console.log('当前 URL:', page.url())
console.log('页面 h1:', await page.evaluate(() => (document.querySelector('h1') || {}).innerText || '(空)'))
if (INJECT) {
  await page.addStyleTag({ content: INJECT })
  console.log('已注入实验 CSS:', INJECT.slice(0, 120))
}

const probeExpr = (sel) => `(() => {
  const el = document.querySelector(${JSON.stringify(sel)})
  if (!el) return { err: '未找到 ' + ${JSON.stringify(sel)} }
  const c = getComputedStyle(el)
  const r = el.getBoundingClientRect()
  const chain = []
  let p = el.parentElement
  while (p && chain.length < 8) {
    const pc = getComputedStyle(p)
    const pr = p.getBoundingClientRect()
    chain.push({
      tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 46),
      ox: pc.overflowX, oy: pc.overflowY,
      top: Math.round(pr.top), left: Math.round(pr.left),
      w: Math.round(pr.width), h: Math.round(pr.height),
    })
    p = p.parentElement
  }
  const fil = document.querySelector('.pa-filters')
  const fm = fil ? {
    clientW: fil.clientWidth, scrollW: fil.scrollWidth,
    clientH: fil.clientHeight, scrollH: fil.scrollHeight,
    scrollLeft: fil.scrollLeft,
    scrollbarH: fil.offsetHeight - fil.clientHeight,
    scrollbarW: fil.offsetWidth - fil.clientWidth,
  } : null
  const elStyle = {
    tag: el.tagName.toLowerCase(), cls: (el.className || '').toString(),
    rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    border: c.borderTopStyle + ' ' + c.borderTopWidth + ' ' + c.borderTopColor,
    borderLeft: c.borderLeftWidth + ' ' + c.borderLeftColor,
    borderRight: c.borderRightWidth + ' ' + c.borderRightColor,
    borderTop: c.borderTopWidth + ' ' + c.borderTopColor,
    borderBottom: c.borderBottomWidth + ' ' + c.borderBottomColor,
    radius: c.borderTopLeftRadius + ' / ' + c.borderTopRightRadius + ' / ' + c.borderBottomRightRadius + ' / ' + c.borderBottomLeftRadius,
    outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor,
    outlineOffset: c.outlineOffset,
    boxShadow: c.boxShadow,
    zIndex: c.zIndex, position: c.position,
    focusVisible: el.matches(':focus-visible'), focused: document.activeElement === el,
    filters: fm,
  }
  return { el: elStyle, chain }
})()`

const SEL = '.pa-kw'
if (SCROLLX) {
  await page.evaluate((n) => { const f = document.querySelector('.pa-filters'); if (f) f.scrollLeft = n }, SCROLLX)
  await sleep(200)
}
const before = await page.evaluate(probeExpr(SEL))
if (before.err) { console.log('ERR', before.err); await browser.close(); process.exit(2) }

// 真实鼠标点击（不是 el.focus()，确保 :focus-visible 与用户操作一致）
const box = await page.locator(SEL).boundingBox()
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
await sleep(500)
const after = await page.evaluate(probeExpr(SEL))

console.log('\n=== 聚焦前 ===')
console.log(JSON.stringify(before.el, null, 2))
console.log('\n=== 聚焦后（真实鼠标点击） ===')
console.log(JSON.stringify(after.el, null, 2))
console.log('\n=== 祖先链（overflow 是裁切嫌疑） ===')
after.chain.forEach((x, i) => console.log(`  ${i}: ${x.tag}.${x.cls} overflow=${x.ox}/${x.oy} rect=${x.left},${x.top} ${x.w}x${x.h}`))

if (SHOT) {
  const r = after.el.rect
  const pad = 24
  await page.screenshot({
    path: SHOT,
    clip: { x: Math.max(0, r[0] - pad), y: Math.max(0, r[1] - pad), width: r[2] + pad * 2, height: r[3] + pad * 2 },
  })
  console.log('\n截图:', SHOT)
}

await browser.close()
