/**
 * v633 验收：查看态与编辑态共用同一套「视口内可用高度」。
 *
 * 要证明的三件事：
 *   ① 查看态不再溢出 —— 合计栏与页脚（含冲刺胶囊）**在视口内**，不用滚页面（原实现 850/954/1080 分别溢出 193/154/129）
 *   ② 进出编辑态的表体高度差大幅缩小（原实测 251px）—— 用户说的"跳来跳去"
 *   ③ 没有副作用：表体没塌成一条（≥300）、全屏仍是 max-height:none 铺满、零 JS 报错
 *
 * 判据纪律：
 *   · 「溢出」必须以 `rect.bottom <= innerHeight` 为证，不能只看页面 scrollHeight
 *     （本页主体在 `.view-wrap` 里滚，document 的 scrollHeight 看不出这件事）
 *   · 折行/高度一律量真几何，且轮询到连续稳定（徽标接口晚到会让只量一次得假象）
 *   · 进编辑态用**可见文本**找按钮（「改单」），退出用 `.tb-edit-group` 里的「取消」——
 *     这两个都没有专属类名，靠类名找会静默命中不到
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v633'
const VIEWS = [
  { w: 1600, h: 1080 }, { w: 1512, h: 954 }, { w: 1440, h: 900 },
  { w: 1366, h: 768 }, { w: 1280, h: 768 },
]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_M = `(() => {
  const area = document.querySelector('.grid-area')
  if (!area) return JSON.stringify({ ok:false, why:'no area' })
  const edit = !!area.querySelector('.edit-grid-wrap')
  const wrap = area.querySelector('.cross-viewport') || area.querySelector('.edit-grid-wrap')
  const wr = wrap ? wrap.getBoundingClientRect() : null
  const cs = wrap ? getComputedStyle(wrap) : null
  const total = area.querySelector('.col-total-bar')
  const tor = total ? total.getBoundingClientRect() : null
  const pin = document.querySelector('.pin')
  const pr = pin ? pin.getBoundingClientRect() : null
  const row = area.querySelector('.grid-ctl-row')
  const badge = area.querySelector('.confirm-badge')
  return JSON.stringify({
    ok:true, vw:innerWidth, vh:innerHeight, edit,
    build: window.__HG_BUILD__ || '?',
    isFs: area.classList.contains('is-fs'),
    wrapH: wr ? +wr.height.toFixed(1) : null,
    wrapTop: wr ? Math.round(wr.top) : null,
    wrapBottom: wr ? Math.round(wr.bottom) : null,
    maxH: cs ? cs.maxHeight : null,
    inlineMax: wrap ? (wrap.style.maxHeight || '') : '',
    rowH: row ? +row.getBoundingClientRect().height.toFixed(1) : null,
    badgeW: badge ? +badge.getBoundingClientRect().width.toFixed(1) : null,
    totalBottom: tor ? Math.round(tor.bottom) : null,
    pinTop: pr ? Math.round(pr.top) : null,
    pinBottom: pr ? Math.round(pr.bottom) : null,
    pinIn: pr ? (pr.bottom <= innerHeight + 1 && pr.top >= 0) : null,
    totalIn: tor ? (tor.bottom <= innerHeight + 1) : null,
    // 表体自己能滚多少（用户要在表体内部滚是正常的；要在页面里滚才是问题）
    wrapScrollable: wrap ? (wrap.scrollHeight > wrap.clientHeight + 2) : null,
  })
})()`

const JS_EDIT = `(() => {
  const bs = [...document.querySelectorAll('button')].filter(b => {
    const t = (b.textContent || '').replace(/\\s+/g, '')
    return t === '改单' && b.offsetParent
  })
  if (!bs.length) return JSON.stringify({ ok:false, why:'no 改单' })
  if (bs[0].disabled) return JSON.stringify({ ok:false, why:'disabled' })
  bs[0].click(); return JSON.stringify({ ok:true })
})()`
const JS_CANCEL = `(() => {
  const g = document.querySelector('.tb-edit-group')
  if (!g) return JSON.stringify({ ok:false, why:'no group' })
  const b = [...g.querySelectorAll('button')].find(x => (x.textContent||'').replace(/\\s+/g,'') === '取消')
  if (!b) return JSON.stringify({ ok:false, why:'no 取消' })
  b.click(); return JSON.stringify({ ok:true })
})()`
const JS_FS = `(() => { const b = document.querySelector('.grid-area .grid-fs-btn')
  if (!b) return JSON.stringify({ ok:false }); b.click(); return JSON.stringify({ ok:true }) })()`
const JS_ESC = `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true })); return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`
const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`

async function setVp(page, w, h) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(1100)
  await page.eval('(() => { window.scrollTo(0,0); const vw=document.querySelector(".view-wrap"); if(vw) vw.scrollTop=0; return 1 })()')
  await sleep(500)
}
/** 连续 3 次签名一致才算稳定（徽标接口晚到会改布局） */
async function stable(page) {
  let prev = null, same = 0, last = null
  for (let i = 0; i < 14; i++) {
    last = JSON.parse(await page.eval(JS_M))
    const sig = JSON.stringify([last.wrapH, last.rowH, last.badgeW, last.pinBottom, last.edit])
    if (sig === prev) { if (++same >= 2) return last } else { same = 0; prev = sig }
    await sleep(350)
  }
  return last
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(13000)
  await page.eval(JS_HOOK)

  console.log('\n===== A 查看态：一屏看全（合计栏 + 页脚在视口内）=====')
  const viewH = {}
  for (const v of VIEWS) {
    await setVp(page, v.w, v.h)
    const m = await stable(page)
    if (!m.ok) { chk('A0-' + v.w, false, JSON.stringify(m)); continue }
    viewH[v.w] = m.wrapH
    chk('A0-' + v.w + '构建', /v633/.test(m.build), 'build=' + m.build)
    chk('A1-' + v.w + '不溢出', m.pinIn && m.totalIn,
      '表体 ' + m.wrapH + '（' + m.wrapTop + '→' + m.wrapBottom + '）合计底 ' + m.totalBottom +
      ' 页脚 ' + m.pinTop + '→' + m.pinBottom + ' / 视口 ' + m.vh + ' 内联max=' + (m.inlineMax || '无'))
    chk('A2-' + v.w + '表体不塌', m.wrapH >= 300, '高度 ' + m.wrapH)
    console.log('      行高', m.rowH, '| 徽标', m.badgeW, '| CSS max', m.maxH)
  }

  console.log('\n===== B 进出编辑态表体高度差（原实测 251px）=====')
  for (const v of VIEWS) {
    await setVp(page, v.w, v.h)
    const a = await stable(page)
    const r = JSON.parse(await page.eval(JS_EDIT))
    if (!r.ok) { chk('B0-' + v.w + '进编辑', false, JSON.stringify(r)); continue }
    await sleep(2600)
    const e = await stable(page)
    console.log('  W' + v.w + ' 查看 ' + a.wrapH + ' → 编辑 ' + e.wrapH + ' | 差 ' + Math.abs(e.wrapH - a.wrapH).toFixed(0))
    chk('B1-' + v.w + '已进编辑', e.edit, 'edit=' + e.edit)
    chk('B2-' + v.w + '跳变<80', Math.abs(e.wrapH - a.wrapH) < 80,
      '差 ' + Math.abs(e.wrapH - a.wrapH).toFixed(0) + 'px（原 251）')
    chk('B3-' + v.w + '编辑态不溢出', e.totalIn, '合计底 ' + e.totalBottom + ' / 视口 ' + e.vh)
    console.log('  取消:', await page.eval(JS_CANCEL))
    await sleep(2400)
    const back = await stable(page)
    chk('B4-' + v.w + '退出且高度复原', !back.edit && Math.abs((back.wrapH || 0) - a.wrapH) < 40,
      '回来 ' + back.wrapH + ' vs 原 ' + a.wrapH)
  }

  console.log('\n===== C 全屏未受影响 =====')
  await setVp(page, 1440, 900)
  await page.eval(JS_FS); await sleep(1200)
  let f = await stable(page)
  chk('C1-全屏', f.isFs, 'is-fs=' + f.isFs)
  chk('C2-全屏不写内联', !f.inlineMax, 'inlineMax="' + f.inlineMax + '" CSS=' + f.maxH)
  chk('C3-全屏铺满', f.wrapH > 500, '表体 ' + f.wrapH)
  await page.eval(JS_ESC); await sleep(900)
  f = await stable(page)
  chk('C4-退出全屏复原', !f.isFs && f.wrapH > 300 && !!f.inlineMax, '表体 ' + f.wrapH + ' inline=' + f.inlineMax)

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('F1-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 200))
  await page.screenshot(OUT + '/final-1440x900.png')
  console.log('\n===== ' + (fail.length ? 'FAIL ' + fail.length + ': ' + fail.join(', ') : '全部 PASS') + ' =====')
  console.log('查看态高度表:', JSON.stringify(viewH))
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
