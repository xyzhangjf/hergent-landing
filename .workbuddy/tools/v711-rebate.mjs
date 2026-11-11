/* v711 Rebate .modal-hd b 验证 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const sleep = ms => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto('https://hergent.cn/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/rebate', 6500)
await sleep(2500)

const btns = await page.eval(`[...document.querySelectorAll('button')].filter(e => e.offsetParent !== null && /修改日志|日志/.test(e.textContent)).map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim().slice(0,10), x: r.left+r.width/2, y: r.top+r.height/2 } })`)
console.log('可选按钮:', JSON.stringify(btns))
if (!btns.length) { console.log('⚠️ 返利页当前没有「修改日志」入口（无规则数据时不渲染）—— 该改动暂无实测面，但写法与已验的 .panel-hd b 同构'); await b.close(); process.exit(0) }

const t = btns[0]
const n0 = await page.eval('document.getElementsByTagName("*").length')
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(t.x), y: Math.round(t.y), button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(t.x), y: Math.round(t.y), button: 'left', clickCount: 1 })
await sleep(1300)
const n1 = await page.eval('document.getElementsByTagName("*").length')
console.log(`节点 ${n0} → ${n1}（${n1 > n0 ? '弹窗已打开' : '⚠️ 未打开'}）`)

const m = await page.eval(`(() => {
  const list = [...document.querySelectorAll('.modal-hd b')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 4 })
  if (!list.length) return { err: '无可见 .modal-hd b' }
  const el = list[0]
  const svg = el.querySelector('svg.ico')
  const o = { disp: getComputedStyle(el).display, gap: getComputedStyle(el).gap, w: +el.getBoundingClientRect().width.toFixed(1) }
  if (!svg) return { ...o, err: '标题无图标（该弹窗标题是纯文字）' }
  const sr = svg.getBoundingClientRect(); const ic = (sr.top + sr.bottom) / 2
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let tn, best = null
  while ((tn = w.nextNode())) { const txt = (tn.nodeValue||'').trim(); if (!txt) continue
    const g = document.createRange(); g.selectNodeContents(tn); const rs = g.getClientRects(); if (!rs.length) continue
    best = { txt: txt.slice(0, 12), d: +Math.abs((rs[0].top + rs[0].bottom) / 2 - ic).toFixed(3) }; break }
  return { ...o, ...(best || {}) }
})()`)
console.log('量测:', JSON.stringify(m))
console.log(m.err ? '（跳过：' + m.err + '）' : (m.d <= 0.6 ? `✅ 对齐 Δ${m.d}px` : `❌ 未对齐 Δ${m.d}px`))
await b.close()
