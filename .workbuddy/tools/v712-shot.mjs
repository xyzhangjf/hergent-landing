import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })

const shot = async (tag, w, h, clipSel) => {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: w < 600 })
  await page.goto(BASE + '/#/forecast?tab=config', 7000)
  await sleep(1600)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: w - 4, y: 4 }); await sleep(300)
  const g = await page.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(clipSel)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: Math.max(0, r.left - 6), y: Math.max(0, r.top - 6), width: Math.min(${w} - 2, r.width + 12), height: Math.min(760, r.height + 12) }
  })()`)
  if (!g) { console.log('❌ 找不到', clipSel, tag); return }
  const p = await page.screenshot(`/tmp/hgv712-${tag}.png`, { clip: { ...g, scale: 2 } })
  console.log(p ? '✅ ' + tag + ' -> ' + p : '❌ 截图返回空（检查 clip 的 scale）', JSON.stringify(g))
}

/* 默认态（工具栏 + 前几行） */
await shot('default', 1440, 900, '.card.table-wrap')
/* 展开态 */
const p = await page.eval(`(() => { const e = [...document.querySelectorAll('.toolbar .tb-toggle')].find(x => x.getBoundingClientRect().width > 20); const r = e.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1 })
await sleep(900)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1430, y: 4 }); await sleep(300)
const g2 = await page.eval(`(() => { const r = document.querySelector('.toolbar').getBoundingClientRect(); return { x: Math.max(0, r.left - 6), y: Math.max(0, r.top - 6), width: Math.min(1430, r.width + 12), height: 120 } })()`)
const s2 = await page.screenshot('/tmp/hgv712-toolbar-on.png', { clip: { ...g2, scale: 3 } })
console.log(s2 ? '✅ toolbar-on -> ' + s2 : '❌ 空')
/* 窄屏 375 */
await shot('narrow', 375, 812, '.toolbar')
await b.close()
