/**
 * v631g 终验：缩放条并入行尾「缩放 + 全屏」组（v631b 修复"折行内容被表格压住"之后）。
 *
 * 核心判据（这次最贵的两条）：
 *   ① 全屏下 tail 必须**完整可见**：tail.bottom <= 表体容器 top（不然就是被表格盖住 —— v631 的 bug）
 *   ② 全屏按钮点得到：elementFromPoint(按钮中心) 命中按钮自身
 *   ③ 「缩放」二字不存在，缩放组在按钮左侧、间距 6
 *   ④ 缩放功能未退化：＋ → 110%，重置 → 100%，表格 zoom 同步
 *
 * ⚠️ 判"折行"不能用 `tail.top - row.top <= 1`：行内元素高度不同（26 vs 30），
 *    垂直居中会让 top 差 4px。用 `> rowH/2` 判第二行；而全屏下 rowH 本身可能被压，
 *    所以最终以「tail.bottom vs 表体 top」为准（可见性才是用户在意的）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v631'
const WIDTHS = [1600, 1512, 1440, 1366, 1280]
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

const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`

const JS_M = `(() => {
  const area = document.querySelector('.grid-area')
  if (!area) return JSON.stringify({ ok:false, why:'no area' })
  const row = area.querySelector('.grid-ctl-row')
  const tail = row && row.querySelector('.grid-tail')
  const zg = row && row.querySelector('.zoom-group')
  const fsb = row && row.querySelector('.grid-fs-btn')
  if (!row || !tail || !zg || !fsb) return JSON.stringify({ ok:false, why:'missing',
    row:!!row, tail:!!tail, zg:!!zg, fsb:!!fsb })
  const rr = row.getBoundingClientRect()
  const tr = tail.getBoundingClientRect()
  const zr = zg.getBoundingClientRect()
  const fr = fsb.getBoundingClientRect()
  // 表体容器（全屏时它是被压的那个兄弟元素，用它当"看得见的边界"）
  const wrap = area.querySelector('.cross-viewport') || area.querySelector('.edit-grid-wrap')
  const wr = wrap ? wrap.getBoundingClientRect() : null
  const hit = document.elementFromPoint(fr.left + fr.width / 2, fr.top + fr.height / 2)
  const tbl = area.querySelector('table.cross-tbl')
  return JSON.stringify({
    ok:true, vw: window.innerWidth,
    build: window.__HG_BUILD__ || '?',
    isFs: area.classList.contains('is-fs'),
    rowH:+rr.height.toFixed(1), rowRight: Math.round(rr.right),
    tailTop:+(tr.top-rr.top).toFixed(1), tailBottom:+tr.bottom.toFixed(1), tailRight: Math.round(tr.right),
    tailW:+tr.width.toFixed(1),
    gap:+(fr.left-zr.right).toFixed(1),
    zoomLeftOfBtn: zr.right <= fr.left + 0.5,
    fsW:+fr.width.toFixed(1), fsH:+fr.height.toFixed(1),
    fsPos: getComputedStyle(fsb).position,
    labelCount: document.querySelectorAll('.zb-label').length,
    zgText:(zg.textContent || '').replace(/\\s+/g,''),
    wrapTop: wr ? +wr.top.toFixed(1) : null,
    visible: wr ? (tr.bottom <= wr.top + 1) : null,
    hitBtn: !!(hit && hit.closest && hit.closest('.grid-fs-btn')),
    tblZoom: tbl ? (tbl.style.zoom || '') : null,
    folded: (tr.top - rr.top) > rr.height / 2,
  })
})()`

const JS_INC = `(() => { const z = document.querySelector('.grid-area .zoom-group')
  if (!z) return JSON.stringify({ ok:false })
  const bs = z.querySelectorAll('.zb-btn'); const b = bs[bs.length - 2]
  if (!b || b.disabled) return JSON.stringify({ ok:false })
  b.click(); return JSON.stringify({ ok:true }) })()`
const JS_RESET = `(() => { const z = document.querySelector('.grid-area .zoom-group')
  const r = z && z.querySelector('.zb-reset')
  if (!r || r.disabled) return JSON.stringify({ ok:false })
  r.click(); return JSON.stringify({ ok:true }) })()`
const JS_FS = `(() => { const b = document.querySelector('.grid-area .grid-fs-btn')
  if (!b) return JSON.stringify({ ok:false }); b.click(); return JSON.stringify({ ok:true }) })()`
const JS_ESC = `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true })); return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`

async function setW(page, w, h = 850) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)
  await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
  await sleep(400)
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

  console.log('\n===== 查看态 =====')
  for (const w of WIDTHS) {
    await setW(page, w)
    const m = JSON.parse(await page.eval(JS_M))
    if (!m.ok) { chk('A0-' + w, false, JSON.stringify(m)); continue }
    chk('Z-' + w, /v631b/.test(m.build), 'build=' + m.build)
    chk('A1-' + w, m.tailRight === m.rowRight, 'tail 右缘 ' + m.tailRight + ' / 行右缘 ' + m.rowRight + (m.folded ? '（该档折行，tail 在第二行右端）' : ''))
    chk('A2-' + w, m.labelCount === 0 && m.zgText.indexOf('缩放') < 0, 'zb-label=' + m.labelCount + ' 组内「' + m.zgText + '」')
    chk('A3-' + w, m.zoomLeftOfBtn && Math.abs(m.gap - 6) <= 1.5, '缩放↔全屏 间距 ' + m.gap)
    chk('A4-' + w, m.fsPos !== 'absolute' && m.fsW === 26, 'position=' + m.fsPos + ' ' + m.fsW + '×' + m.fsH)
    if (w === 1600 || w === 1440) await page.screenshot(OUT + '/fin-view-' + w + '.png',
      { clip: { x: 0, y: Math.max(0, m.tailBottom - m.rowH - 10), width: w, height: Math.round(m.rowH) + 14, scale: 1 } })
  }

  console.log('\n===== 缩放交互（1366）=====')
  await setW(page, 1366, 768)
  chk('B1-＋放大', JSON.parse(await page.eval(JS_INC)).ok); await sleep(400)
  let m = JSON.parse(await page.eval(JS_M))
  chk('B1a-变 110%', /110/.test(m.zgText) && /110/.test(m.tblZoom), '组内「' + m.zgText + '」表格 zoom=' + m.tblZoom)
  chk('B2-重置', JSON.parse(await page.eval(JS_RESET)).ok); await sleep(400)
  m = JSON.parse(await page.eval(JS_M))
  chk('B2a-回 100%', /100/.test(m.zgText) && /100/.test(m.tblZoom), '组内「' + m.zgText + '」表格 zoom=' + m.tblZoom)

  console.log('\n===== 全屏（核心：这一组必须看得见、点得到）=====')
  for (const w of WIDTHS) {
    await setW(page, w, w === 1366 ? 768 : 850)
    await page.eval(JS_FS); await sleep(1000)
    const f = JSON.parse(await page.eval(JS_M))
    chk('C1-' + w, f.isFs, '进全屏=' + f.isFs)
    chk('C2-' + w + '-可见', f.visible, 'tail 底 ' + f.tailBottom + ' vs 表体顶 ' + f.wrapTop +
      (f.folded ? '（折行 → 第二行）' : '（单行）'))
    chk('C3-' + w + '-可点', f.hitBtn, 'elementFromPoint 命中按钮=' + f.hitBtn)
    chk('C4-' + w, f.zoomLeftOfBtn && Math.abs(f.gap - 6) <= 1.5, '缩放↔全屏 间距 ' + f.gap)
    if (w === 1366) await page.screenshot(OUT + '/fin-fs-1366.png')
    await page.eval(JS_ESC); await sleep(700)
    const back = JSON.parse(await page.eval(JS_M))
    chk('D1-' + w + '-退出', back.ok && !back.isFs, 'is-fs=' + (back.ok ? back.isFs : 'ERR'))
  }

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('F1-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 200))
  console.log('\n===== ' + (fail.length ? 'FAIL ' + fail.length + ': ' + fail.join(', ') : '全部 PASS') + ' =====')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
