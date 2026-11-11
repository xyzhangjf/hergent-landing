/**
 * v807 按钮光晕审计（只读诊断）：确认「按钮聚焦时外侧出现一圈光晕」是否真实存在，
 * 以及它在鼠标点击 / 键盘聚焦两种路径下的表现。
 * 用法：node .workbuddy/tools/v807-button-halo-audit.mjs --demo --out /tmp/v807.json
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
const require = createRequire(path.resolve(import.meta.dirname, '../../hergent-cn-v2/package.json'))
const { chromium } = require('playwright')

const argv = process.argv.slice(2)
const BASE = 'https://hergent.cn'
const DEMO = argv.includes('--demo')
const OUT = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : ''
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const TARGETS = [
  { tab: 'config',          sel: 'button.btn-primary',                       label: '新建配置(报单对象)', page: '/forecast' },
  { tab: 'config-auto',     sel: '.bw-btn',                                  label: '关闭拦截(报单自动化)', page: '/forecast' },
  { tab: 'config-template', sel: "button.btn-primary:has(.icon-save), button.btn-primary", label: '保存(模板参数)', page: '/forecast' },
]

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 160)))

await page.goto(BASE + '/?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 })
await sleep(2200)
if (DEMO) {
  const ok = await page.evaluate(() => { const el=[...document.querySelectorAll('button,a')].find(x=>/演示/.test(x.textContent||'')); if(el){el.click();return true} return false })
  console.log('演示入口:', ok)
  await sleep(3200)
}

const results = []
for (const t of TARGETS) {
  await page.evaluate((hash) => { location.hash = '#' + hash }, t.page + '?tab=' + t.tab)
  await sleep(3000)
  // 找到目标按钮（模版参数页可能有多个 btn-primary，取含「保存」文案的）
  const found = await page.evaluate(({ sel, label }) => {
    const els = [...document.querySelectorAll(sel)]
    if (!els.length) return { err: '未找到 ' + sel }
    let el
    if (label.includes('保存')) el = els.find(e => /保存/.test(e.textContent || '')) || els[0]
    else el = els[0]
    el.scrollIntoView({ block: 'center' })
    return { idx: els.indexOf(el), cls: (el.className||'').toString(), txt: (el.textContent||'').trim().slice(0,20) }
  }, { sel: t.sel, label: t.label })
  if (found.err) { console.log(t.label, '->', found.err); results.push({ ...t, err: found.err }); continue }
  await sleep(400)
  const probe = `(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(t.sel)})][${found.idx}]
    if(!el) return {err:'gone'}
    const c = getComputedStyle(el)
    const bg = c.backgroundColor, bd = c.borderTopColor + ' ' + c.borderTopWidth
    const r = el.getBoundingClientRect()
    return {
      cls:(el.className||'').toString(), text:(el.textContent||'').trim().slice(0,20),
      bg, border:bd, radius:c.borderTopLeftRadius,
      outline:c.outlineStyle, ow:c.outlineWidth, oc:c.outlineColor, off:c.outlineOffset,
      boxShadow:c.boxShadow,
      focusVisible: el.matches(':focus-visible'), focused: document.activeElement===el,
      rect:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
    }
  })()`
  // ① 鼠标点击
  const box = await page.locator(t.sel).nth(found.idx).boundingBox().catch(()=>null)
  let mouse = {}
  if (box) { await page.mouse.click(box.x+box.width/2, box.y+box.height/2); await sleep(400); mouse = await page.evaluate(probe) }
  // ② 键盘 Tab 到该按钮
  await page.evaluate(() => document.body.focus())
  await page.keyboard.press('Escape')
  let kb = {}, reached=false
  for (let i=0;i<120;i++){ await page.keyboard.press('Tab'); const m = await page.evaluate(probe); if(m.focused){kb=m;reached=true;break} }
  const shot = '/tmp/v807-' + t.label.replace(/[()]/g,'').replace(/[^\w一-龥]/g,'_') + '.png'
  await page.screenshot({ path: shot, clip: { x: Math.max(0,mouse.rect?mouse.rect[0]-40:0), y: Math.max(0,(kb.rect?kb.rect[1]:0)-40), width: 240, height: 120 } }).catch(()=>{})
  console.log(`\n=== ${t.label} ===`)
  console.log(' 类:', found.cls, '| 文案:', found.txt)
  console.log(' 鼠标点击 → focus-visible:', mouse.focusVisible, '| outline:', mouse.outline, mouse.ow, mouse.oc, '| offset:', mouse.off, '| boxShadow:', (mouse.boxShadow||'').slice(0,60))
  console.log(' 键盘聚焦 → focus-visible:', kb.focusVisible, '| outline:', kb.outline, kb.ow, kb.oc, '| offset:', kb.off, '| reached:', reached)
  results.push({ ...t, cls: found.cls, mouse, kb, reached, shot })
}
fs.writeFileSync(OUT || '/tmp/v807.json', JSON.stringify(results, null, 2))
console.log('\n输出:', OUT || '/tmp/v807.json')
await browser.close()
