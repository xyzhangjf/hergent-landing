/* v709：本期预报「品牌」筛选弹窗的全选控件真机验证（生产 hergent.cn）
   判据全走几何量 + **真实鼠标**（Input.dispatchMouseEvent），不用 el.click()
   —— v677 的教训：el.click() 缺 pre-click activation，勾选类探针会假 PASS。 */
import { launch } from './lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN || ''
const SHOT = '/tmp/hgv709'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const FAIL = []
const check = (l, c, e = '') => { console.log((c ? '  ✅ ' : '  ❌ ') + l + (e ? '  ' + e : '')); if (!c) FAIL.push(l) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3500)

const cookies = [
  { name: 'erp_token', value: TOKEN, httpOnly: true },
  { name: 'hergent_auth', value: '1' },
  { name: 'csrf_token', value: 'm' + Date.now() },
  { name: 'hergent_tenant', value: '1' },
]
for (const c of cookies) {
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
}
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/forecast', 6000)

async function rectOf(expr) {
  return await page.eval(`(() => { const e = ${expr}; if (!e) return null;
    const r = e.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2, l: r.left, t: r.top, w: r.width, h: r.height }; })()`)
}
async function realClick(expr) {
  const r = await rectOf(expr)
  if (!r) return null
  const args = { x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 }
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: args.x, y: args.y })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...args })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...args })
  return r
}

// ── ① 登录态自检 + 开品牌弹窗
const who = await page.eval(`(document.querySelector('.tb-user-name')||{}).textContent||''`).catch(() => '')
check('登录态有效（顶栏显示张俊峰）', String(who).trim() === '张俊峰', '实测 ' + JSON.stringify(who))

const brandBtn = `[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /^品牌/.test(e.textContent.trim()))`
const bb = await realClick(brandBtn)
check('找到并点开「品牌」按钮', !!bb)
await sleep(800)

const opened = await page.eval(`!!document.querySelector('.brand-pop')`)
check('品牌筛选弹窗已打开', opened)
if (!opened) {
  await page.screenshot(SHOT + '-nopop.png')
  console.log('页面报错：', (page.errors || []).slice(0, 5))
  await b.close(); process.exit(1)
}

// ── ② 外观量测
const look = await page.eval(`(() => {
  const q = s => document.querySelector(s);
  const lab = q('.brand-pop .bp-selall'), cb = q('.brand-pop .bp-selall .sa-cb'),
        clr = q('.brand-pop .bp-acts .link-btn'), txt = q('.brand-pop .bp-selall span'),
        panel = q('.brand-pop'), head = q('.brand-pop .bp-head');
  const R = e => e ? e.getBoundingClientRect() : null;
  const rl = R(lab), rc = R(cb), rr = R(clr), rt = R(txt), rp = R(panel), rh = R(head);
  const cs = lab ? getComputedStyle(lab) : null, cst = txt ? getComputedStyle(txt) : null;
  const brandBtn = [...document.querySelectorAll('button')].find(e => /^品牌/.test(e.textContent.trim()));
  const badge = brandBtn && brandBtn.querySelector('.btn-badge');
  return {
    hasLabel: !!lab, labelText: txt ? txt.textContent.trim() : '',
    labelW: rl ? Math.round(rl.width) : -1, labelH: rl ? Math.round(rl.height) : -1,
    cbW: rc ? Math.round(rc.width) : -1, cbH: rc ? Math.round(rc.height) : -1,
    textFontSize: cst ? cst.fontSize : '', clearFontSize: clr ? getComputedStyle(clr).fontSize : '',
    textColor: cst ? cst.color : '', cursor: cs ? cs.cursor : '',
    topDiff: rl && rr ? Math.round(Math.abs(rl.top - rr.top)) : -1,
    centerDiff: rl && rr ? Math.round(Math.abs((rl.top + rl.height/2) - (rr.top + rr.height/2))) : -1,
    panelW: rp ? Math.round(rp.width) : -1, panelH: rp ? Math.round(rp.height) : -1,
    panelLeft: rp ? Math.round(rp.left) : -1, panelRight: rp ? Math.round(rp.right) : -1,
    headH: rh ? Math.round(rh.height) : -1, viewportW: innerWidth,
    candidates: document.querySelectorAll('.brand-pop .bp-item').length,
    checked: document.querySelectorAll('.brand-pop .bp-item input:checked').length,
    badge: badge ? badge.textContent.trim() : '',
    isOff: lab ? lab.classList.contains('is-off') : null,
    ariaLabel: cb ? cb.getAttribute('aria-label') : '', title: cb ? cb.getAttribute('title') : '',
  };
})()`)
console.log('\n【外观】', JSON.stringify(look))
check('头部有带文字的 .bp-selall', look.hasLabel)
check('文字初始为「全选」', look.labelText === '全选', '实测 ' + look.labelText)
check('控件可见（宽 > 20 且 高 > 8）', look.labelW > 20 && look.labelH > 8, `${look.labelW}×${look.labelH}`)
check('复选框仍是全站统一 13×13', look.cbW === 13 && look.cbH === 13, `${look.cbW}×${look.cbH}`)
check('文字 12px 且与「清空」同字号', look.textFontSize === '12px' && look.clearFontSize === '12px', `label ${look.textFontSize} / 清空 ${look.clearFontSize}`)
check('与「清空」顶边对齐（差 ≤ 2）', look.topDiff >= 0 && look.topDiff <= 2, '差 ' + look.topDiff + 'px')
check('与「清空」垂直中心对齐（差 ≤ 2）', look.centerDiff >= 0 && look.centerDiff <= 2, '差 ' + look.centerDiff + 'px')
check('头部未被撑高（≤ 26px）', look.headH > 0 && look.headH <= 26, 'headH=' + look.headH)
check('弹窗未越出视口（左 ≥ 0，右 ≤ 视口宽）', look.panelLeft >= 0 && look.panelRight <= look.viewportW, `左 ${look.panelLeft} 右 ${look.panelRight} / 视口 ${look.viewportW}`)
/* 🔴 归因实验（v709）：面板宽 660 是**底部 .bp-tip 长文案**撑的（.brand-pop 只有 min-width、没有 max-width），
   与我这颗 52×17 的 label 无关。判据不能写死一个「合理宽度」拍数——要做减法：
   把 label 文字临时隐藏，若面板宽度不变 ⇒ 宽度不是它撑的（探针自己的 DOM 改动，只在探针浏览器里）。 */
const widthAttr = await page.eval(`(() => {
  const panel = document.querySelector('.brand-pop');
  const before = Math.round(panel.getBoundingClientRect().width);
  const sp = document.querySelector('.brand-pop .bp-selall span');
  const old = sp ? sp.style.display : '';
  if (sp) sp.style.display = 'none';
  const after = Math.round(panel.getBoundingClientRect().width);
  if (sp) sp.style.display = old;
  const head = document.querySelector('.brand-pop .bp-head');
  const rl = document.querySelector('.brand-pop .bp-selall').getBoundingClientRect();
  const rh = head.getBoundingClientRect();
  const tip = document.querySelector('.brand-pop .bp-tip');
  return { before, after, headW: Math.round(rh.width),
           needW: Math.round(rl.right - rh.left), tipW: tip ? Math.round(tip.getBoundingClientRect().width) : -1 };
})()`)
console.log('【宽度归因】', JSON.stringify(widthAttr))
check('面板宽度不是被「全选」文字撑开的（隐藏文字后宽度不变）', widthAttr.before === widthAttr.after, `${widthAttr.before} → ${widthAttr.after}`)
check('头部内容宽度远小于面板宽度（头部不是撑宽源）', widthAttr.needW < widthAttr.before - 40, `头部需 ${widthAttr.needW} / 面板 ${widthAttr.before}`)
check('候选品牌 > 0（可点测）', look.candidates > 0, '候选 ' + look.candidates)
check('checkbox 有 aria-label / title（读屏与悬浮提示）', !!look.ariaLabel && !!look.title)

await page.screenshot(SHOT + '-open.png', { clip: { x: Math.max(0, look.panelLeft - 10), y: 0, width: Math.min(look.panelW + 20, look.viewportW), height: Math.min(520, look.panelH + look.panelH * 0 + 520) } })

// ── ③ 点文字（非方框）→ 全选
await realClick(`document.querySelector('.brand-pop .bp-selall span')`)
await sleep(600)
const a1 = await page.eval(`(() => {
  const brandBtn = [...document.querySelectorAll('button')].find(e => /^品牌/.test(e.textContent.trim()));
  const badge = brandBtn && brandBtn.querySelector('.btn-badge');
  const cb = document.querySelector('.brand-pop .bp-selall .sa-cb');
  return { checked: document.querySelectorAll('.brand-pop .bp-item input:checked').length,
           total: document.querySelectorAll('.brand-pop .bp-item').length,
           labelText: (document.querySelector('.brand-pop .bp-selall span')||{}).textContent||'',
           cbChecked: !!(cb && cb.checked), cbIndet: !!(cb && cb.indeterminate),
           badge: badge ? badge.textContent.trim() : '' };
})()`)
console.log('\n【点文字一次】', JSON.stringify(a1))
check('点文字后全部品牌被勾上', a1.checked === a1.total && a1.total > 0, `${a1.checked}/${a1.total}`)
check('全选框为已勾、非半选', a1.cbChecked === true && a1.cbIndet === false, `checked=${a1.cbChecked} indet=${a1.cbIndet}`)
check('文字切换为「取消全选」', a1.labelText === '取消全选', '实测 ' + a1.labelText)
check('品牌按钮角标 = 候选数', a1.badge === String(a1.total), `角标 ${a1.badge} / 候选 ${a1.total}`)
await page.screenshot(SHOT + '-all.png', { clip: { x: Math.max(0, look.panelLeft - 10), y: 0, width: Math.min(look.panelW + 20, look.viewportW), height: 520 } })

// ── ④ 再点一次 → 取消全选（回到不过滤）
await realClick(`document.querySelector('.brand-pop .bp-selall span')`)
await sleep(600)
const a2 = await page.eval(`(() => {
  const brandBtn = [...document.querySelectorAll('button')].find(e => /^品牌/.test(e.textContent.trim()));
  const badge = brandBtn && brandBtn.querySelector('.btn-badge');
  return { checked: document.querySelectorAll('.brand-pop .bp-item input:checked').length,
           total: document.querySelectorAll('.brand-pop .bp-item').length,
           labelText: (document.querySelector('.brand-pop .bp-selall span')||{}).textContent||'',
           badge: badge ? badge.textContent.trim() : '' };
})()`)
console.log('\n【再点一次】', JSON.stringify(a2))
check('再点一次后已勾归零', a2.checked === 0, `已勾 ${a2.checked}/${a2.total}`)
check('文字回到「全选」', a2.labelText === '全选', '实测 ' + a2.labelText)
check('品牌按钮角标消失', a2.badge === '', '角标 ' + JSON.stringify(a2.badge))

// ── ⑤ 点 13px 方框本身（真实鼠标）
await realClick(`document.querySelector('.brand-pop .bp-selall .sa-cb')`)
await sleep(600)
const a3 = await page.eval(`({ checked: document.querySelectorAll('.brand-pop .bp-item input:checked').length,
  total: document.querySelectorAll('.brand-pop .bp-item').length,
  labelText: (document.querySelector('.brand-pop .bp-selall span')||{}).textContent||'' })`)
console.log('\n【点方框】', JSON.stringify(a3))
check('点方框本身也能全选', a3.checked === a3.total && a3.total > 0, `${a3.checked}/${a3.total}`)
// 复位
await realClick(`document.querySelector('.brand-pop .bp-selall .sa-cb')`)
await sleep(500)

// ── ⑥ 到货周期弹窗口同构
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 4, y: 4, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 4, y: 4, button: 'left', clickCount: 1 })
await sleep(500)
const cycBtn = `[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /^到货周期/.test(e.textContent.trim()))`
const hasCyc = await page.eval(`!!${cycBtn}`)
if (hasCyc) {
  await realClick(cycBtn)
  await sleep(900)
  const cyc = await page.eval(`(() => {
    const lab = document.querySelector('.cycle-pop .bp-selall'), txt = lab && lab.querySelector('span');
    const clr = document.querySelector('.cycle-pop .bp-acts .link-btn');
    const R = e => e ? e.getBoundingClientRect() : null;
    const rl = R(lab), rr = R(clr);
    const panel = document.querySelector('.cycle-pop'); const rp = R(panel);
    return { has: !!lab, text: txt ? txt.textContent.trim() : '',
             items: document.querySelectorAll('.cycle-pop .bp-item').length,
             topDiff: rl && rr ? Math.round(Math.abs(rl.top - rr.top)) : -1,
             panelRight: rp ? Math.round(rp.right) : -1, viewportW: innerWidth };
  })()`)
  console.log('\n【到货周期弹窗】', JSON.stringify(cyc))
  check('到货周期弹窗同样有带文字的「全选」', cyc.has && cyc.text === '全选')
  check('周期弹窗内文字与「清空」顶边对齐', cyc.topDiff >= 0 && cyc.topDiff <= 2, '差 ' + cyc.topDiff)
  check('周期弹窗未越出视口', cyc.panelRight <= cyc.viewportW, `右 ${cyc.panelRight} / ${cyc.viewportW}`)
} else {
  console.log('\n（未找到「到货周期」按钮，跳过同构检查）')
}

console.log('\n页面 console 报错：', (page.errors || []).length ? page.errors.slice(0, 5) : '无')
console.log('\n==================== RESULT ====================')
console.log(FAIL.length === 0 ? '✅ ALL PASS' : '❌ FAIL: ' + FAIL.join(' | '))
await b.close()
process.exit(FAIL.length === 0 ? 0 : 1)
