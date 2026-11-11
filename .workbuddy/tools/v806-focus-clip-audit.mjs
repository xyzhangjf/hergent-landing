/**
 * v806 全站「聚焦环 / 高亮边框被祖先 overflow 裁切」审计（只读）
 *
 * 判据：元素聚焦时的视觉反馈若画在 border box **外侧**，而某个祖先是
 *       overflow != visible 的裁切容器、且元素贴着该容器的 padding box 边缘，
 *       外侧那一圈就会被裁掉 ⇒ 上/左细、下/右粗，圆角出现缺口。
 *
 * 外扩量（修复前）：
 *   文本控件 outline 2px + offset -1px ⇒ 仍有 1px 在外
 *   按钮 / 链接 / chip  outline 2px + offset  2px ⇒ 4px 在外
 *   错误态输入框         box-shadow 0 0 0 3px     ⇒ 3px 在外
 *
 * 用法：node .workbuddy/tools/v806-focus-clip-audit.mjs --demo [--out /tmp/v806-clip.json]
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const BASE = arg('url', 'https://hergent.cn')
const OUT = arg('out', '/tmp/v806-clip.json')
const DEMO = argv.includes('--demo')
/* --fixed：按 v806 修复后的真实外扩量复核（文本控件 0px、已治理容器内按钮 0px）。
   不带参数则是修复前的诊断口径（文本 1px / 按钮 4px）。 */
const FIXED = argv.includes('--fixed')
const GOVERNED = ['.sb-nav', '.tb-strip', '.table-wrap', '.seg', '.pa-filters']
const PAGES = (arg('pages', '/archive/products,/forecast,/inventory/purchase/new,/settings,/workbench,/rebate,/dashboard,/reports/gross-profit')).split(',')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const AUDIT = `(() => {
  /* 注入浏览器上下文：page.evaluate 里的代码不能用 Node 作用域的变量 */
  const GOVERNED = ${JSON.stringify(GOVERNED)};
  const FIXED_MODE = ${JSON.stringify(FIXED)};
  const out = []
  const els = [...document.querySelectorAll('input,select,textarea,button,a,[tabindex]')]
  for (const el of els) {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) continue
    const c = getComputedStyle(el)
    if (c.visibility === 'hidden' || c.display === 'none') continue
    const isText = /^(input|select|textarea)$/.test(el.tagName.toLowerCase()) &&
                   !['checkbox','radio','range','color','file'].includes((el.type || '').toLowerCase())
    const isErr = el.classList.contains('err') || !!el.closest('.err')
    const overflowAncestors = []
    let p = el.parentElement
    while (p && p !== document.documentElement) {
      const pc = getComputedStyle(p)
      if (pc.overflowX !== 'visible' || pc.overflowY !== 'visible') {
        const pr = p.getBoundingClientRect()
        const pt = parseFloat(pc.paddingTop) || 0, pl = parseFloat(pc.paddingLeft) || 0
        const pbd = parseFloat(pc.paddingBottom) || 0, pbr = parseFloat(pc.paddingRight) || 0
        overflowAncestors.push({
          tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 52),
          ox: pc.overflowX, oy: pc.overflowY,
          gaps: [
            Math.round((r.top - (pr.top + pt)) * 10) / 10,
            Math.round(((pr.right - pbr) - r.right) * 10) / 10,
            Math.round(((pr.bottom - pbd) - r.bottom) * 10) / 10,
            Math.round((r.left - (pr.left + pl)) * 10) / 10,
          ],
        })
      }
      p = p.parentElement
    }
    if (!overflowAncestors.length) continue
    const nearest = overflowAncestors[0]
    const minGap = Math.min(...nearest.gaps)
    /* 外扩量：修复前 文本 1px（错误态 3px）/ 按钮 4px；
       修复后 文本 0px（全局 -2px）/ 已治理容器内按钮 0px（名单内 -2px）。 */
    /* className 不带点（sb-nav 而非 .sb-nav），必须逐个类名精确比。
       这里在模板字符串里，别写 /\s+/ —— 反斜杠会被吞成 /s+/ */
    const governed = overflowAncestors.some(a => GOVERNED.some(c => a.cls.split(' ').map(x => x.trim()).includes(c.slice(1))))
    const spread = isText
      ? (isErr ? 3 : (FIXED_MODE ? 0 : 1))
      : (FIXED_MODE && governed ? 0 : 4)
    if (spread > 0 && minGap < spread) {
      out.push({
        tag: el.tagName.toLowerCase(), cls: (el.className || '').toString().slice(0, 60),
        type: el.type || '', label: (el.getAttribute('aria-label') || el.getAttribute('placeholder') || (el.innerText || '').trim()).slice(0, 28),
        isText, isErr, spread,
        minGap, gaps: nearest.gaps,
        clip: nearest.tag + '.' + nearest.cls + ' [' + nearest.ox + '/' + nearest.oy + ']',
        radius: c.borderTopLeftRadius,
      })
    }
  }
  return out
})()`

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
await page.goto(BASE + '/?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 })
await sleep(2500)
if (DEMO) {
  await page.evaluate(() => { const el = [...document.querySelectorAll('button,a')].find(x => /演示/.test(x.textContent || '')); if (el) el.click() })
  await sleep(3200)
}

const result = {}
for (const p of PAGES) {
  await page.evaluate((hash) => { location.hash = '#' + hash }, p)
  await sleep(2600)
  const h1 = await page.evaluate(() => (document.querySelector('h1') || {}).innerText || '(空)')
  const rows = await page.evaluate(AUDIT)
  result[p] = { h1, count: rows.length, rows }
  console.log(`\n=== ${p} (${h1}) 裁切风险 ${rows.length} 处 ===`)
  rows.slice(0, 14).forEach(r => console.log(`  ${r.tag}.${r.cls.slice(0, 34)} "${r.label}" 外扩${r.spread}px 最小余量${r.minGap}px gaps=${JSON.stringify(r.gaps)} 容器=${r.clip}`))
  if (rows.length > 14) console.log(`  …另有 ${rows.length - 14} 处`)
}
fs.writeFileSync(OUT, JSON.stringify(result, null, 2))
console.log('\n完整结果:', OUT)
await browser.close()
