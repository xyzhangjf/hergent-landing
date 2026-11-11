/* v709b：「全选」与「清空」对齐诊断 —— 只量不做结论，先看数据 */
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
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 })
await sleep(900)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1200, y: 60 })
await sleep(300)

const diag = await page.eval(`(() => {
  const lab = document.querySelector('.brand-pop .bp-selall');
  const sp  = document.querySelector('.brand-pop .bp-selall span');
  const cb  = document.querySelector('.brand-pop .bp-selall .sa-cb');
  const clr = document.querySelector('.brand-pop .bp-acts .link-btn');
  const acts = document.querySelector('.brand-pop .bp-acts');
  const R = e => { if (!e) return null; const r = e.getBoundingClientRect();
    return { l:+r.left.toFixed(2), t:+r.top.toFixed(2), w:+r.width.toFixed(2), h:+r.height.toFixed(2),
             b:+r.bottom.toFixed(2), cy:+((r.top+r.bottom)/2).toFixed(2) }; };
  // 文字实际渲染矩形（Range 取文本节点）
  const textRect = node => { if (!node) return null; const rg = document.createRange(); rg.selectNodeContents(node);
    const rr = rg.getBoundingClientRect();
    return { t:+rr.top.toFixed(2), b:+rr.bottom.toFixed(2), h:+rr.height.toFixed(2), cy:+((rr.top+rr.bottom)/2).toFixed(2) }; };
  const cs = e => e ? getComputedStyle(e) : null;
  const csl = cs(lab), css = cs(sp), csc = cs(clr), csa = cs(acts), ccb = cs(cb);
  return {
    acts: R(acts),
    label: R(lab), span: R(sp), cb: R(cb), clear: R(clr),
    textSel: textRect(sp), textClr: textRect(clr),
    css: {
      actsAlign: csa.alignItems, actsGap: csa.gap,
      labelPad: csl.padding, labelH: csl.height, labelALign: csl.alignItems, labelLH: csl.lineHeight,
      labelFont: csl.fontSize, labelDisplay: csl.display,
      spanLH: css.lineHeight, spanFont: css.fontSize, spanDisplay: css.display, spanVAlign: css.verticalAlign,
      clearLH: csc.lineHeight, clearFont: csc.fontSize, clearPad: csc.padding, clearDisplay: csc.display,
      clearVAlign: csc.verticalAlign, clearBorder: csc.borderBottom, clearTextDeco: csc.textDecorationLine,
      cbVAlign: ccb.verticalAlign, cbMT: ccb.marginTop,
    },
  };
})()`)
console.log(JSON.stringify(diag, null, 2))

// 5x 头部特写（含 2px 参考网格线不便画，先纯图）
const hd = await page.eval(`(() => { const h = document.querySelector('.brand-pop .bp-head'); const r = h.getBoundingClientRect();
  return { x: Math.round(r.right - 140), y: Math.round(r.top - 6), width: 148, height: Math.round(r.height + 12) } })()`)
console.log('shot =', await page.screenshot('/tmp/hgv709b-head5x.png', { clip: { ...hd, scale: 6 } }))

// 两处文字的垂直差（关键判据）
const d = diag
const cmp = (a, b) => (a == null || b == null) ? 'n/a' : (a - b).toFixed(2)
console.log('\n【差值】')
console.log(' 盒 top      : 全选', d.label.t, 'vs 清空', d.clear.t, '差', cmp(d.label.t, d.clear.t))
console.log(' 盒 center   : 全选', d.label.cy, 'vs 清空', d.clear.cy, '差', cmp(d.label.cy, d.clear.cy))
console.log(' 文字 top    : 全选', d.textSel.t, 'vs 清空', d.textClr.t, '差', cmp(d.textSel.t, d.textClr.t))
console.log(' 文字 bottom : 全选', d.textSel.b, 'vs 清空', d.textClr.b, '差', cmp(d.textSel.b, d.textClr.b))
console.log(' 文字 center : 全选', d.textSel.cy, 'vs 清空', d.textClr.cy, '差', cmp(d.textSel.cy, d.textClr.cy))
console.log(' 右边缘      : 清空', (d.clear.l + d.clear.w).toFixed(2), ' 面板右内缘见 acts')
await b.close()
