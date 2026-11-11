/* v709b：扫描「全选」文字的 line-height / 垂直垫片组合，找出与「清空」文字渲染中心完全重合的那组
   只做测量与临时 DOM 试验，不改生产文件 */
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

const res = await page.eval(`(() => {
  const lab = document.querySelector('.brand-pop .bp-selall');
  const sp  = document.querySelector('.brand-pop .bp-selall span');
  const cb  = document.querySelector('.brand-pop .bp-selall .sa-cb');
  const clr = document.querySelector('.brand-pop .bp-acts .link-btn');
  const textRect = node => { const rg = document.createRange(); rg.selectNodeContents(node);
    const rr = rg.getBoundingClientRect(); return { t: rr.top, b: rr.bottom, cy: (rr.top+rr.bottom)/2 }; };
  const base = { clr: textRect(clr), clrBox: clr.getBoundingClientRect(),
                 clrLH: getComputedStyle(clr).lineHeight, clrH: clr.getBoundingClientRect().height };

  const trials = [];
  const test = (name, apply) => {
    apply();
    // 强制重排
    void lab.offsetHeight; void clr.offsetHeight;
    const s = textRect(sp), l = lab.getBoundingClientRect(), c = clr.getBoundingClientRect(), k = cb.getBoundingClientRect();
    trials.push({
      name,
      textCy: +s.cy.toFixed(2), textT: +s.t.toFixed(2), textB: +s.b.toFixed(2),
      dCy: +(s.cy - base.clr.cy).toFixed(2), dT: +(s.t - base.clr.t).toFixed(2), dB: +(s.b - base.clr.b).toFixed(2),
      labH: +l.height.toFixed(2), labCy: +((l.top+l.bottom)/2).toFixed(2), clrCy: +((c.top+c.bottom)/2).toFixed(2),
      dBoxCy: +(((l.top+l.bottom)/2) - ((c.top+c.bottom)/2)).toFixed(2),
      cbCy: +((k.top+k.bottom)/2).toFixed(2), dCbCy: +(((k.top+k.bottom)/2) - ((c.top+c.bottom)/2)).toFixed(2),
    });
  };

  const orig = { lh: sp.style.lineHeight, pad: lab.style.padding, rel: sp.style.position, top: sp.style.top };

  test('原样（span line-height:12px / label padding 2px 5px）', () => {});
  for (const lh of ['normal', '14px', '14.4px', '15px', '16px', '17px', '18px', '19.2px']) {
    test('span lh=' + lh, () => { sp.style.lineHeight = lh; lab.style.padding = '2px 5px'; sp.style.position = ''; sp.style.top = ''; });
  }
  for (const pad of ['0px 5px', '1px 5px']) {
    test('label pad=' + pad + ' + span lh=normal', () => { sp.style.lineHeight = 'normal'; lab.style.padding = pad; });
  }
  test('span lh=normal + label pad=2px 5px + span relative top:-0.5px', () => {
    sp.style.lineHeight = 'normal'; lab.style.padding = '2px 5px';
    sp.style.position = 'relative'; sp.style.top = '-0.5px';
  });
  // 还原
  sp.style.lineHeight = orig.lh; lab.style.padding = orig.pad; sp.style.position = orig.rel; sp.style.top = orig.top;

  return { base, trials, clrTextH: +(base.clr.b - base.clr.t).toFixed(2) };
})()`)

console.log('清空：文字 t/b/cy =', res.base.clr.t.toFixed(2), res.base.clr.b.toFixed(2), res.base.clr.cy.toFixed(2),
  '| 盒高', res.base.clrH.toFixed(2), '| line-height', res.base.clrLH, '| 文字高', res.clrTextH)
console.log('\n方案'.padEnd(52), 'dCy', '  dT', '  dB', '  labH', ' dBoxCy', 'dCbCy')
for (const t of res.trials) {
  console.log(t.name.padEnd(52), String(t.dCy).padStart(5), String(t.dT).padStart(6), String(t.dB).padStart(6),
    String(t.labH).padStart(6), String(t.dBoxCy).padStart(7), String(t.dCbCy).padStart(6))
}
await b.close()
