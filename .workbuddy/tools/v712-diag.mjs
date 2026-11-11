/**
 * v712-diag.mjs —— 分辨上面 6 项失败的真伪
 *   ① 状态列到底在第几个 td（列可配置，写死索引必错）
 *   ② 工具栏各控件的真实几何（.btn / .btn-sm / .tb-toggle 谁 28 谁 32）
 *   ③ 「零网络请求」的基线：不操作时页面自己会不会发请求
 */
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
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/forecast?tab=config', 7000)
await sleep(1500)

/* ① 表头与首行逐列对照 */
const cols = await page.eval(`(() => {
  const th = [...document.querySelectorAll('.tbl thead th')].map(t => t.textContent.trim())
  const tr = [...document.querySelectorAll('.tbl tbody tr')].find(t => !t.querySelector('td.empty'))
  const td = [...tr.querySelectorAll('td')].map((t, i) => ({ i, text: t.textContent.trim().slice(0, 18), cls: t.className }))
  return { th, td }
})()`)
console.log('表头:', JSON.stringify(cols.th))
console.log('首行:', JSON.stringify(cols.td, null, 0))

/* ② 工具栏几何 */
const geo = await page.eval(`(() => {
  const out = []
  for (const el of document.querySelectorAll('.card > .toolbar > *')) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
    out.push({ tag: el.tagName, cls: el.className, text: el.textContent.trim().slice(0, 14),
      left: +r.left.toFixed(1), right: +r.right.toFixed(1), top: +r.top.toFixed(2), h: +r.height.toFixed(2), w: +r.width.toFixed(2),
      fs: cs.fontSize, lh: cs.lineHeight, ml: cs.marginLeft, pad: cs.padding, rad: cs.borderRadius })
  }
  const tb = document.querySelector('.toolbar').getBoundingClientRect()
  return { items: out, toolbar: { left: +tb.left.toFixed(1), right: +tb.right.toFixed(1), h: +tb.height.toFixed(2) } }
})()`)
console.log('工具栏:', JSON.stringify(geo, null, 1))

/* ③ 不操作时的网络基线（3 秒） */
let net = []
page.raw.onEvent(m => { if (m.method === 'Network.requestWillBeSent') net.push(m.params.request.url.replace(BASE, '')) })
await sleep(3000)
console.log('3 秒静置期间的请求:', JSON.stringify(net))
net = []
/* 再测：点开关期间的请求 */
const p = await page.eval(`(() => { const e = [...document.querySelectorAll('.toolbar .tb-toggle')].find(x => x.getBoundingClientRect().width > 20); const r = e.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1 })
await sleep(1500)
console.log('点开关期间的请求:', JSON.stringify(net))

await b.close()
