/* v710：「全选」与「清空」对齐终验（生产真机）
   判据 = **文字实际渲染矩形**（Range 取文本节点），不是盒子 —— v709 就是盒子差 0 而文字差 0.5px */
import { launch } from './lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN || ''
const sleep = ms => new Promise(r => setTimeout(r, ms))
const FAIL = []
const check = (l, c, e = '') => { console.log((c ? '  ✅ ' : '  ❌ ') + l + (e ? '  ' + e : '')); if (!c) FAIL.push(l) }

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

const build = await page.eval(`document.documentElement.dataset.build || ''`)
check('线上已切到 v710', build === 'v710', '实测 ' + build)

const btn = `[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /^品牌/.test(e.textContent.trim()))`
const rb = await page.eval(`(() => { const e = ${btn}; const r = e.getBoundingClientRect(); return { x: r.left+r.width/2, y: r.top+r.height/2 } })()`)
const click = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
}
await click(rb.x, rb.y)
await sleep(900)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1200, y: 60 })
await sleep(300)

const M = `(() => {
  const lab = document.querySelector('.brand-pop .bp-selall');
  const sp  = document.querySelector('.brand-pop .bp-selall span');
  const cb  = document.querySelector('.brand-pop .bp-selall .sa-cb');
  const clr = document.querySelector('.brand-pop .bp-acts .link-btn');
  const head = document.querySelector('.brand-pop .bp-head');
  const txt = n => { const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect();
    return { t:+r.top.toFixed(2), b:+r.bottom.toFixed(2), cy:+((r.top+r.bottom)/2).toFixed(2) }; };
  const bx = e => { const r = e.getBoundingClientRect(); return { t:+r.top.toFixed(2), b:+r.bottom.toFixed(2), h:+r.height.toFixed(2),
    cy:+((r.top+r.bottom)/2).toFixed(2), l:+r.left.toFixed(2), r:+r.right.toFixed(2) }; };
  const a = txt(sp), c = txt(clr);
  return { selText: a, clrText: c, dTextCy: +(a.cy-c.cy).toFixed(2), dTextT: +(a.t-c.t).toFixed(2), dTextB: +(a.b-c.b).toFixed(2),
    lab: bx(lab), clr: bx(clr), cb: bx(cb), head: bx(head),
    dBoxCy: +(bx(lab).cy - bx(clr).cy).toFixed(2), dCbCy: +(bx(cb).cy - bx(clr).cy).toFixed(2),
    spanLH: getComputedStyle(sp).lineHeight, clrLH: getComputedStyle(clr).lineHeight,
    spanFont: getComputedStyle(sp).fontSize, clrFont: getComputedStyle(clr).fontSize,
    panel: bx(document.querySelector('.brand-pop')), vw: innerWidth };
})()`
const m = await page.eval(M)
console.log('\n【量测】', JSON.stringify(m))
console.log('\n【对齐】')
check('「全选」文字与「清空」文字 垂直中心差 = 0（≤0.05px）', Math.abs(m.dTextCy) <= 0.05, '差 ' + m.dTextCy + 'px')
check('顶边差 = 0（≤0.05px）', Math.abs(m.dTextT) <= 0.05, '差 ' + m.dTextT + 'px')
check('底边差 = 0（≤0.05px）', Math.abs(m.dTextB) <= 0.05, '差 ' + m.dTextB + 'px')
check('两者 line-height 同源（都是 normal）', m.spanLH === m.clrLH && m.spanLH === 'normal', `全选 ${m.spanLH} / 清空 ${m.clrLH}`)
check('两者字号一致（12px）', m.spanFont === '12px' && m.clrFont === '12px', `${m.spanFont} / ${m.clrFont}`)
check('复选框与「清空」文字垂直居中差 = 0', Math.abs(m.dCbCy) <= 0.05, '差 ' + m.dCbCy + 'px')
check('头部高度未被撑高（≤ 26px）', m.head.h > 0 && m.head.h <= 26, 'headH=' + m.head.h)
check('弹窗未越出视口', m.panel.l >= 0 && m.panel.r <= m.vw, `左 ${m.panel.l} 右 ${m.panel.r} / ${m.vw}`)

// 6x 特写
const clip = { x: Math.round(m.panel.r - 150), y: Math.round(m.head.t - 8), width: 156, height: Math.round(m.head.h + 16), scale: 6 }
const shot = await page.screenshot('/tmp/hgv710-head6x.png', { clip })
check('特写截图已落盘（返回值非空）', !!shot, JSON.stringify(shot))

// 功能回归：点文字仍能全选 / 取消
const st = await page.eval(`(() => { const s = document.querySelector('.brand-pop .bp-selall span'); const r = s.getBoundingClientRect(); return { x: r.left+r.width/2, y: r.top+r.height/2 } })()`)
await click(st.x, st.y)
await sleep(600)
const g1 = await page.eval(`({ checked: document.querySelectorAll('.brand-pop .bp-item input:checked').length,
  total: document.querySelectorAll('.brand-pop .bp-item').length,
  text: (document.querySelector('.brand-pop .bp-selall span')||{}).textContent||'' })`)
check('点文字仍能全选（功能未回退）', g1.checked === g1.total && g1.total > 0, `${g1.checked}/${g1.total} · ${g1.text}`)
const m2 = await page.eval(M)
check('全选态下文字仍与「清空」垂直中心对齐（差 ≤0.05px）', Math.abs(m2.dTextCy) <= 0.05, '差 ' + m2.dTextCy + 'px · 文字「' + g1.text + '」')
await click(st.x, st.y)
await sleep(600)
const g2 = await page.eval(`({ checked: document.querySelectorAll('.brand-pop .bp-item input:checked').length })`)
check('再点恢复未选（复位成功）', g2.checked === 0)

console.log('\n页面报错：', (page.errors || []).length ? page.errors.slice(0, 3) : '无')
console.log('\n==================== RESULT ====================')
console.log(FAIL.length === 0 ? '✅ ALL PASS' : '❌ FAIL: ' + FAIL.join(' | '))
await b.close()
process.exit(FAIL.length === 0 ? 0 : 1)
