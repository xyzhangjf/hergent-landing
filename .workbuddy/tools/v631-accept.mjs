/**
 * v631 验收：缩放条搬到行尾、紧挨「全屏」按钮，并去掉「缩放」二字。
 *
 * 用户：「把表体里的缩放工具条和它的重置100%图标放到全屏按钮前面；缩放高频，
 *        放全屏前面更合适；另外把『缩放』这两个字取消，看到图标就知道是什么意思。」
 *
 * 结构变化（这是本次最关键的判断依据）：
 *   旧 = .grid-fs-btn 是 position:absolute;top:8px;right:8px 的**浮空**元素，
 *        靠 .grid-ctl-row 的 padding-right 留洞避让（全屏态 46px），缩放条在**行首**。
 *   新 = 两者同住 .grid-tail（flex、gap 6、margin-left:auto 贴行尾），全屏按钮入流。
 *
 * 判据：
 *   Z1 构建号 v631
 *   A1 五档：.grid-tail 存在，且 tail 右缘贴行右缘（margin-left:auto 真的生效）
 *   A2 五档：全站 0 个 .zb-label，缩放组文本里没有「缩放」（文字真删了）
 *   A3 五档：缩放组在按钮**左侧**、间距 ≈ 6px（"放到全屏按钮前面"）
 *   A4 五档：行高不涨（不因新按钮 +26px 而折行）
 *   A5 五档：全屏按钮 26×26 可见、不再是 absolute
 *   B1/B2 功能未退化：＋ → 110%，重置 → 100%，表格 zoom 同步
 *   C1-C3 全屏态（五档）：tail 仍在行尾、与按钮相邻、行高不涨
 *   D1 编辑态模拟：tail 仍在、相邻（demo 租户无"进行中"期次，进不去真改单）
 *   F1 零报错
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
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`

/* 量：行几何 + tail 几何 + 缩放组与按钮的相对位置 + 文字是否还在 */
const JS_MEASURE = `(() => {
  const area = document.querySelector('.grid-area')
  if (!area) return JSON.stringify({ ok:false, why:'no grid-area' })
  const row = area.querySelector('.grid-ctl-row')
  const tail = row ? row.querySelector('.grid-tail') : null
  const zg = row ? row.querySelector('.zoom-group') : null
  const fsb = row ? row.querySelector('.grid-fs-btn') : null
  if (!row || !tail || !zg || !fsb) return JSON.stringify({ ok:false,
    why:'missing', row:!!row, tail:!!tail, zg:!!zg, fsb:!!fsb })
  const R = (el) => { const r = el.getBoundingClientRect(); return { l:+r.left.toFixed(1), r:+r.right.toFixed(1), t:+r.top.toFixed(1), b:+r.bottom.toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1) } }
  const rr = R(row), tr = R(tail), zr = R(zg), fr = R(fsb)
  const fsStyle = getComputedStyle(fsb)
  const zgText = (zg.textContent || '').replace(/\\s+/g, '')
  const tbl = area.querySelector('table.cross-tbl')
  return JSON.stringify({
    ok:true, vw: window.innerWidth,
    build: document.documentElement.dataset.build || window.__HG_BUILD__ || '?',
    row: rr, tail: tr, zoom: zr, fsb: fr,
    rowH: rr.h,
    tailAtRight: Math.abs(tr.r - rr.r) <= 1.5,
    gapZoomToBtn: +(fr.l - zr.r).toFixed(1),
    zoomLeftOfBtn: zr.r <= fr.l + 0.5,
    fsPosition: fsStyle.position,
    fsZ: fsStyle.zIndex,
    labelCount: document.querySelectorAll('.zb-label').length,
    zgTextHasZoomWord: zgText.indexOf('缩放') >= 0,
    zgText: zgText.slice(0, 40),
    tblZoom: tbl ? (tbl.style.zoom || '') : null,
    fsIsOn: area.classList.contains('is-fs'),
    // 折行检测：tail 顶与行顶差超过半个行高 ⇒ 它掉到第二行了
    tailNewLine: +(tr.t - rr.t).toFixed(1),
  })
})()`

/* 缩放交互：点 ＋ 再点重置 */
const JS_ZOOM_INC = `(() => { const z = document.querySelector('.grid-area .zoom-group')
  if (!z) return JSON.stringify({ ok:false })
  const plus = z.querySelectorAll('.zb-btn')
  const b = plus[plus.length - 2]               // 顺序：－ / ＋ / 重置
  if (!b) return JSON.stringify({ ok:false, why:'no plus' })
  if (b.disabled) return JSON.stringify({ ok:false, why:'plus disabled' })
  b.click(); return JSON.stringify({ ok:true, label: b.textContent.trim() }) })()`
const JS_ZOOM_RESET = `(() => { const z = document.querySelector('.grid-area .zoom-group')
  if (!z) return JSON.stringify({ ok:false })
  const r = z.querySelector('.zb-reset')
  if (!r) return JSON.stringify({ ok:false, why:'no reset' })
  if (r.disabled) return JSON.stringify({ ok:false, why:'reset disabled' })
  r.click(); return JSON.stringify({ ok:true }) })()`
const JS_ZOOM_VAL = `(() => { const z = document.querySelector('.grid-area .zoom-group')
  const v = z ? z.querySelector('.zb-val') : null
  const t = document.querySelector('.grid-area table.cross-tbl')
  return JSON.stringify({ val: v ? v.textContent.trim() : null, tblZoom: t ? (t.style.zoom || '') : null }) })()`

const JS_FS_TOGGLE = `(() => { const b = document.querySelector('.grid-area .grid-fs-btn')
  if (!b) return JSON.stringify({ ok:false, why:'no btn' }); b.click(); return JSON.stringify({ ok:true }) })()`
const JS_ESC = `(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true })); return 1 })()`

/* 编辑态模拟：仅对**表体行**做（加不会显式出现的元素很危险，故只做"摘掉批量操作"这种减法）——
   编辑态行与查看态行的元素集合不同，真正能复现的是「元素更多」这一侧（更挤）。
   这里用保守模拟：把查看态行里的 ViewSeg 摘掉（编辑态没有它），
   再把行内塞一个 89px 的假「批量操作」按钮（编辑态常驻，v618）⇒ 近似编辑态宽度压力。 */
const JS_EDIT_ON = `(() => {
  const row = document.querySelector('.grid-ctl-row'); if (!row) return JSON.stringify({ ok:false })
  const vs = row.querySelector('.view-seg-wrap'); if (vs) vs.style.display = 'none'
  const old = document.getElementById('__probe_batch'); if (old) old.remove()
  const w = document.createElement('div'); w.className = 'tb-pop'; w.id = '__probe_batch'
  const b = document.createElement('button'); b.className = 'btn btn-sm btn-ghost'
  b.innerHTML = '<span>批量操作</span>'
  w.appendChild(b); row.insertBefore(w, row.querySelector('.grid-tail'))
  return JSON.stringify({ ok:true, w:+b.getBoundingClientRect().width.toFixed(1) })
})()`
const JS_EDIT_OFF = `(() => {
  const row = document.querySelector('.grid-ctl-row'); if (!row) return JSON.stringify({ ok:false })
  const vs = row.querySelector('.view-seg-wrap'); if (vs) vs.style.display = ''
  const b = document.getElementById('__probe_batch'); if (b) b.remove()
  return JSON.stringify({ ok:true })
})()`

async function setW(page, w, h = 850) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(700)
  await page.eval('(() => { window.scrollTo(0,0); return 1 })()')
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(11000)
  await page.eval(JS_HOOK)

  console.log('\n===== 查看态五档 =====')
  for (const w of WIDTHS) {
    await setW(page, w)
    const m = JSON.parse(await page.eval(JS_MEASURE))
    if (!m.ok) { chk('A0-' + w, false, JSON.stringify(m)); continue }
    chk('Z1-' + w, String(m.build).indexOf('v631') >= 0, 'build=' + m.build)
    chk('A1-' + w, m.tailAtRight, 'tail 右缘 ' + m.tail.r + ' / 行右缘 ' + m.row.r)
    chk('A2-' + w, m.labelCount === 0 && !m.zgTextHasZoomWord, 'zb-label=' + m.labelCount + ' 组内文本「' + m.zgText + '」')
    chk('A3-' + w, m.zoomLeftOfBtn && Math.abs(m.gapZoomToBtn - 6) <= 1.5, '缩放组右 ' + m.zoom.r + ' → 按钮左 ' + m.fsb.l + '（间距 ' + m.gapZoomToBtn + '）')
    chk('A4-' + w, m.rowH <= 40 && Math.abs(m.tailNewLine) <= 1.5, '行高 ' + m.rowH + '，tail 相对行顶 ' + m.tailNewLine)
    chk('A5-' + w, m.fsPosition !== 'absolute' && m.fsb.w >= 24 && m.fsb.w <= 30, 'position=' + m.fsPosition + ' 尺寸 ' + m.fsb.w + '×' + m.fsb.h)
    if (w === 1600 || w === 1366) await page.screenshot(OUT + '/V631-' + w + '.png')
  }

  console.log('\n===== 缩放交互（1366）=====')
  await setW(page, 1366, 768)
  const before = JSON.parse(await page.eval(JS_ZOOM_VAL))
  chk('B0-初始 100%', String(before.val).indexOf('100') >= 0, JSON.stringify(before))
  const inc = JSON.parse(await page.eval(JS_ZOOM_INC)); await sleep(400)
  const afterInc = JSON.parse(await page.eval(JS_ZOOM_VAL))
  chk('B1-点＋放大', inc.ok && /110/.test(String(afterInc.val)) && /110/.test(String(afterInc.tblZoom)),
    JSON.stringify(inc) + ' → ' + JSON.stringify(afterInc))
  const rst = JSON.parse(await page.eval(JS_ZOOM_RESET)); await sleep(400)
  const afterRst = JSON.parse(await page.eval(JS_ZOOM_VAL))
  chk('B2-重置回 100%', rst.ok && /100/.test(String(afterRst.val)) && /100/.test(String(afterRst.tblZoom)),
    JSON.stringify(rst) + ' → ' + JSON.stringify(afterRst))

  console.log('\n===== 全屏态五档（tail 是否仍贴行尾、不折行）=====')
  for (const w of WIDTHS) {
    await setW(page, w, w === 1366 ? 768 : 850)
    await page.eval(JS_FS_TOGGLE); await sleep(900)
    const m = JSON.parse(await page.eval(JS_MEASURE))
    chk('C1-' + w, m.ok && m.fsIsOn, '已进全屏=' + (m.ok ? m.fsIsOn : 'ERR'))
    chk('C2-' + w, m.ok && m.tailAtRight && m.zoomLeftOfBtn && Math.abs(m.gapZoomToBtn - 6) <= 1.5,
      'tail 右缘 ' + (m.ok ? m.tail.r + '/' + m.row.r + '，间距 ' + m.gapZoomToBtn : 'ERR'))
    chk('C3-' + w, m.ok && Math.abs(m.tailNewLine) <= 1.5, 'tail 相对行顶 ' + (m.ok ? m.tailNewLine : 'ERR') + '（>1.5 即掉第二行）')
    if (w === 1366) await page.screenshot(OUT + '/V631-fs-1366.png')
    await page.eval(JS_ESC); await sleep(700)
    const back = JSON.parse(await page.eval(JS_MEASURE))
    chk('D1-' + w + '-退出全屏', back.ok && !back.fsIsOn, 'is-fs=' + (back.ok ? back.fsIsOn : 'ERR'))
  }

  console.log('\n===== 编辑态模拟（摘 ViewSeg + 补批量操作 89px）=====')
  for (const w of [1366, 1440, 1280]) {
    await setW(page, w)
    const on = JSON.parse(await page.eval(JS_EDIT_ON)); await sleep(300)
    const m = JSON.parse(await page.eval(JS_MEASURE))
    chk('E1-' + w, m.ok && m.tailAtRight && m.zoomLeftOfBtn && Math.abs(m.gapZoomToBtn - 6) <= 1.5,
      '批量操作宽 ' + on.w + '｜tail 右缘 ' + (m.ok ? m.tail.r + '/' + m.row.r : 'ERR') + '，间距 ' + (m.ok ? m.gapZoomToBtn : 'ERR'))
    console.log('     编辑模拟行高 ' + (m.ok ? m.rowH : 'ERR') + '，tail 相对行顶 ' + (m.ok ? m.tailNewLine : 'ERR'))
    if (w === 1366) await page.screenshot(OUT + '/V631-edit-1366.png')
    await page.eval(JS_EDIT_OFF); await sleep(200)
  }

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('F1-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 200))

  console.log('\n===== ' + (fail.length ? 'FAIL ' + fail.length + ': ' + fail.join(', ') : '全部 PASS') + ' =====')
}

main().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
