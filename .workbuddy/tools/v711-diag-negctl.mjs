/* 诊断：品牌弹窗「全选 vs 清空」在注入 line-height:1 前后的真实文字矩形差 */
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
await page.goto('https://hergent.cn/#/forecast', 6000)
const r = await page.eval(`(() => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && /品牌/.test(x.textContent)); const b = e.getBoundingClientRect(); return { x: b.left + b.width/2, y: b.top + b.height/2 } })()`)
const click = async (x, y) => { await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }); await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 }) }
await click(r.x, r.y); await sleep(1000)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 20 }); await sleep(300)

const M = `(() => {
  const sp = document.querySelector('.brand-pop .bp-selall span');
  const clr = document.querySelector('.brand-pop .bp-acts .link-btn');
  if (!sp || !clr) return { err: 'not found', hasPop: !!document.querySelector('.brand-pop') }
  const T = n => { const g = document.createRange(); g.selectNodeContents(n); const rs = g.getClientRects(); const r = rs[0];
    return { t: +r.top.toFixed(3), b: +r.bottom.toFixed(3), cy: +((r.top+r.bottom)/2).toFixed(3), rects: rs.length } }
  const a = T(sp), c = T(clr)
  return { a, c, dT: +(a.t - c.t).toFixed(3), dCy: +(a.cy - c.cy).toFixed(3),
    spLH: getComputedStyle(sp).lineHeight, clrLH: getComputedStyle(clr).lineHeight,
    spFs: getComputedStyle(sp).fontSize, clrFs: getComputedStyle(clr).fontSize,
    spText: sp.textContent, clrText: clr.textContent,
    lca: (() => { const lca = (x, y) => { const A = []; let n = x; while (n) { A.push(n); n = n.parentElement } let m = y; while (m) { if (A.includes(m)) return m; m = m.parentElement } return null }; const L = lca(sp, clr); return L ? { cls: L.className, w: +L.getBoundingClientRect().width.toFixed(1) } : null })() }
})()`

console.log('注入前:', JSON.stringify(await page.eval(M), null, 1))
await page.eval(`(() => { const s = document.createElement('style'); s.id='__ng'; s.textContent='.brand-pop .bp-selall span{line-height:1 !important}'; document.head.appendChild(s); return 1 })()`)
await sleep(500)
console.log('注入后:', JSON.stringify(await page.eval(M), null, 1))
await b.close()
