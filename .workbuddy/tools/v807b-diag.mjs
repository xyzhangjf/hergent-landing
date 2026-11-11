/**
 * v807b 直测：键盘聚焦 .btn-primary 按钮，截图肉眼确认光晕，并读出级联值。
 * 用法：node .workbuddy/tools/v807b-diag.mjs --demo
 */
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')
const argv = process.argv.slice(2)
const DEMO = argv.includes('--demo')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const CAES = [
  { tab: 'config',          selector: 'button.btn-primary', label: '新建配置',  pick: '新建配置' },
  { tab: 'config-template', selector: 'button.btn-primary', label: '保存',      pick: '保存' },
]
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 3 })
const page = await ctx.newPage()
await page.goto('https://hergent.cn/?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 })
await sleep(2200)
if (DEMO) { await page.evaluate(() => { const e = [...document.querySelectorAll('button,a')].find(x => /演示/.test(x.textContent || '')); if (e) e.click() }); await sleep(3200) }

for (const c of CAES) {
  await page.evaluate(h => { location.hash = '#' + h }, '/forecast?tab=' + c.tab)
  await sleep(3000)
  const idx = await page.evaluate((args) => {
    const els = [...document.querySelectorAll(args.selector)]
    let el = els.find(e => new RegExp(args.pick).test(e.textContent || '')) || els[0]
    if (!el) return -1
    el.scrollIntoView({ block: 'center' })
    return els.indexOf(el)
  }, { selector: c.selector, pick: c.pick })
  if (idx < 0) { console.log(c.label, '未找到'); continue }
  await sleep(300)
  await page.evaluate(() => document.body.focus())
  let landed = false
  for (let i = 0; i < 140; i++) {
    await page.keyboard.press('Tab')
    const m = await page.evaluate((args) => {
      const el = [...document.querySelectorAll(args.selector)][args.idx]
      if (!el) return { on: false }
      return {
        on: document.activeElement === el,
        fv: el.matches(':focus-visible'),
        os: getComputedStyle(el).outlineStyle,
        ow: getComputedStyle(el).outlineWidth,
        oc: getComputedStyle(el).outlineColor,
        off: getComputedStyle(el).outlineOffset,
        pd: getComputedStyle(el).getPropertyValue('--p-dark'),
        col: getComputedStyle(el).color,
      }
    }, { selector: c.selector, idx })
    if (m.on) {
      console.log(`\n=== ${c.label} 键盘聚焦 ===`)
      console.log('  focus-visible:', m.fv, '| outline:', m.os, m.ow, m.oc, '| offset:', m.off)
      console.log('  --p-dark:', m.pd, '| 文字色:', m.col)
      landed = true
      break
    }
  }
  if (!landed) console.log(c.label, '未通过键盘到达')
  const box = await page.locator(c.selector).nth(idx).boundingBox().catch(() => null)
  if (box) {
    const sx = Math.max(0, box.x - 30), sy = Math.max(0, box.y - 30)
    const sh = '/tmp/v807b-' + c.label + '.png'
    await page.screenshot({ path: sh, clip: { x: sx, y: sy, width: Math.min(360, box.width + 60), height: Math.min(140, box.height + 60) } })
    console.log('  截图:', sh, 'rect', Math.round(box.width), 'x', Math.round(box.height))
  }
}
await browser.close()
