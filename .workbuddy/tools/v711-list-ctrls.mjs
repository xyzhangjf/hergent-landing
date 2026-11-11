/* 列出 target 页面所有可点控件的文本与类名，用于定位浮层触发器 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const sleep = ms => new Promise(r => setTimeout(r, ms))
const path = process.argv[2] || '/#/forecast'

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.raw.send('Network.enable')
await page.goto('https://hergent.cn/login', 3200)
for (const c of [
  { name: 'erp_token', value: TOKEN, httpOnly: true },
  { name: 'hergent_auth', value: '1' },
  { name: 'csrf_token', value: 'x' },
  { name: 'hergent_tenant', value: '1' },
]) await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn' + path, 6000)

const list = await page.eval(`(() => {
  const out = []
  document.querySelectorAll('button, [role=button], .tb-btn, .ico-btn, .link-btn, .sb-item').forEach(e => {
    if (e.offsetParent === null) return
    const r = e.getBoundingClientRect()
    if (r.width < 6 || r.height < 6) return
    if (r.top < 0 || r.top > innerHeight) return
    const t = (e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 20)
    const cls = (typeof e.className === 'string' ? e.className : '').split(/\\s+/).filter(Boolean).slice(0, 3).join('.')
    out.push({ t, cls, tag: e.tagName.toLowerCase(), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), title: (e.title || '').slice(0, 24) })
  })
  return out
})()`)
console.log('共', list.length, '个可见控件\n')
list.forEach(o => console.log(`${o.tag}.${o.cls}  [${o.x},${o.y}] ${o.w}x${o.h}  「${o.t}」${o.title ? ' title=' + o.title : ''}`))
await b.close()
