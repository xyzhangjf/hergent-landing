/* v709 截图专用（品牌弹窗 + 全选后） */
import { launch } from './lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN || ''
const sleep = ms => new Promise(r => setTimeout(r, ms))

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3500)
for (const c of [
  { name: 'erp_token', value: TOKEN, httpOnly: true },
  { name: 'hergent_auth', value: '1' },
  { name: 'csrf_token', value: 'm' + Date.now() },
  { name: 'hergent_tenant', value: '1' },
]) await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/forecast', 6000)

const btn = `[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /^品牌/.test(e.textContent.trim()))`
const r = await page.eval(`(() => { const e = ${btn}; const b = e.getBoundingClientRect(); return { x: b.left + b.width/2, y: b.top + b.height/2 } })()`)
const hit = async () => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(r.x), y: Math.round(r.y) })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 })
}
await hit(); await sleep(900)
// 鼠标移出面板，避免截到 hover 态（hover 会把「全选」染成主色 pill）
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1200, y: 60 })
await sleep(300)

const geo = await page.eval(`(() => { const p = document.querySelector('.brand-pop'); const r = p.getBoundingClientRect();
  return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } })()`)
console.log('geo', JSON.stringify(geo))

const out1 = await page.screenshot('/tmp/hgv709-open.png', { clip: { x: geo.l - 12, y: geo.t - 12, width: geo.w + 24, height: geo.h + 24, scale: 2 } })
console.log('shot1 =', JSON.stringify(out1))

// 点「全选」文字
const t = await page.eval(`(() => { const s = document.querySelector('.brand-pop .bp-selall span'); const r = s.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(t.x), y: Math.round(t.y), button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(t.x), y: Math.round(t.y), button: 'left', clickCount: 1 })
await sleep(900)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1200, y: 60 })
await sleep(300)
const out2 = await page.screenshot('/tmp/hgv709-all.png', { clip: { x: geo.l - 12, y: geo.t - 12, width: geo.w + 24, height: geo.h + 24, scale: 2 } })
console.log('shot2 =', JSON.stringify(out2))

// 头部特写（2x 放大）
const hd = await page.eval(`(() => { const h = document.querySelector('.brand-pop .bp-head'); const r = h.getBoundingClientRect();
  return { x: Math.round(r.left - 4), y: Math.round(r.top - 4), width: Math.round(r.width + 8), height: Math.round(r.height + 8) } })()`)
const out3 = await page.screenshot('/tmp/hgv709-head.png', { clip: { ...hd, scale: 3 } })
console.log('shot3 =', JSON.stringify(out3))
await b.close()
