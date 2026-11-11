/**
 * v711-pop-scan.mjs —— 浮层（弹窗/下拉/面板）对齐扫描 + 扫描器阳性对照
 *
 * 为什么要扫浮层：用户看到的「没对齐」大量发生在弹窗头部（v709/v710 就是 `.bp-head`），
 * 而页面静态区的扫描是全 0。若只信静态扫描就是又一次假 PASS。
 *
 * 🔴 阳性对照（本脚本第一段）：人为把 `.bp-selall span` 的 line-height 改回 `1`
 *   （= v709 的原始 bug），扫描器**必须**报出 Δ0.5px。抓不到 ⇒ 扫描器无效，后面全不可信。
 */
import { launch } from './lib/cdp-lite.mjs'

const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const SCAN_FN = `(() => {
  const items = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let tn
  while ((tn = walker.nextNode())) {
    const t = (tn.nodeValue || '').trim(); if (!t) continue
    const el = tn.parentElement; if (!el) continue
    if (['SCRIPT','STYLE','NOSCRIPT','TITLE','OPTION'].includes(el.tagName)) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const op = parseFloat(cs.opacity); if (!isNaN(op) && op < 0.05) continue
    let r; try { r = document.createRange(); r.selectNodeContents(tn) } catch { continue }
    const rects = r.getClientRects(); if (!rects || !rects.length) continue
    const rect = rects[0]
    if (!rect || rect.width < 2 || rect.height < 4) continue
    if (rect.bottom < -4 || rect.top > innerHeight + 4 || rect.left > innerWidth + 4) continue
    items.push({ t: t.slice(0, 22), fs: Math.round(parseFloat(cs.fontSize) * 100) / 100, lh: cs.lineHeight,
      top: Math.round(rect.top * 100) / 100, bot: Math.round(rect.bottom * 100) / 100,
      cy: Math.round((rect.top + rect.bottom) / 2 * 100) / 100,
      left: Math.round(rect.left), right: Math.round(rect.right), el,
      path: (() => { const b = []; let n = el, d = 0
        while (n && n !== document.body && d < 4) { let s = n.tagName.toLowerCase()
          const c = (n.className && typeof n.className === 'string') ? n.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2) : []
          if (c.length) s += '.' + c.join('.'); b.unshift(s); n = n.parentElement; d++ } return b.join('>') })() })
  }
  function lcaDepth(a, b) {
    const A = []; let n = a, d = 0
    while (n && d < 12) { A.push(n); n = n.parentElement; d++ }
    let m = b, db = 0
    while (m && db < 12) { const i = A.indexOf(m); if (i >= 0) return { node: m, da: i, db }; m = m.parentElement; db++ }
    return null
  }
  const misaligned = []; const seen = new Set()
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j]
    if (a.fs !== b.fs) continue
    if (Math.abs(a.cy - b.cy) > 2) continue
    const ov = Math.min(a.bot, b.bot) - Math.max(a.top, b.top)
    if (ov < Math.min(a.bot - a.top, b.bot - b.top) * 0.6) continue
    const gap = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right))
    if (gap > 240) continue
    const L = lcaDepth(a.el, b.el); if (!L || L.da > 3 || L.db > 3) continue
    const lw = L.node.getBoundingClientRect().width; if (lw > 700) continue
    const d = Math.round(Math.abs(a.top - b.top) * 100) / 100
    if (d < 0.4) continue
    const key = a.path + '|' + b.path + '|' + d; if (seen.has(key)) continue; seen.add(key)
    misaligned.push({ d, a: a.t, b: b.t, pa: a.path, pb: b.path, fs: a.fs, lha: a.lh, lhb: b.lh, gap: Math.round(gap) })
  }
  const ctrlMis = []; const groups = new Map()
  document.querySelectorAll('button, [role=button], .btn, .btn-sm, .tb-toggle, .chip, .filter-chip, .tag, .pill').forEach(el => {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') return
    const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8) return
    if (r.bottom < 0 || r.top > innerHeight) return
    const p = el.parentElement; if (!p) return
    if (!groups.has(p)) groups.set(p, []); groups.get(p).push({ el, r })
  })
  for (const [p, list] of groups) {
    if (list.length < 2) continue
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const A = list[i].r, B = list[j].r
      const ca = (A.top + A.bottom) / 2, cb = (B.top + B.bottom) / 2
      if (Math.abs(ca - cb) > 5) continue                      /* 必须同一视觉行（竖向列表不算） */
      const hd = Math.abs(A.height - B.height), td = Math.abs(A.top - B.top)
      if (hd <= 1.2 && td <= 1.2) continue
      if (hd > 1.2 && Math.abs(td - hd / 2) <= 1.5) continue
      const lbl = e => ((e.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 12) || e.tagName.toLowerCase())
      ctrlMis.push({ hd: Math.round(hd * 100) / 100, td: Math.round(td * 100) / 100, a: lbl(list[i].el), b: lbl(list[j].el),
        ha: Math.round(A.height), hb: Math.round(B.height),
        p: p.className && typeof p.className === 'string' ? p.className.split(/\\s+/)[0] : p.tagName })
    }
  }
  const iconMis = []
  document.querySelectorAll('svg').forEach(sv => {
    if (getComputedStyle(sv).display === 'none') return
    const sr = sv.getBoundingClientRect()
    if (sr.width < 5 || sr.height < 5 || sr.width > 44 || sr.height > 44) return
    if (sr.bottom < 0 || sr.top > innerHeight) return
    const par = sv.parentElement; if (!par) return
    const w2 = document.createTreeWalker(par, NodeFilter.SHOW_TEXT)
    let t2, best = null
    while ((t2 = w2.nextNode())) {
      const txt = (t2.nodeValue || '').trim(); if (!txt) continue
      const rr = document.createRange(); rr.selectNodeContents(t2)
      const rs = rr.getClientRects(); if (!rs.length) continue
      const r2 = rs[0]; if (r2.height < 4) continue
      if (Math.abs((r2.top + r2.bottom) / 2 - (sr.top + sr.bottom) / 2) < 8) { best = { txt: txt.slice(0, 16), r: r2 }; break }
    }
    if (!best) return
    const d = Math.abs((sr.top + sr.bottom) / 2 - (best.r.top + best.r.bottom) / 2)
    if (d <= 1) return
    iconMis.push({ d: Math.round(d * 100) / 100, txt: best.txt, h: Math.round(sr.height),
      p: par.className && typeof par.className === 'string' ? par.className.slice(0, 36) : par.tagName })
  })
  return { total: items.length, misaligned, ctrlMis, iconMis }
})()`

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [
  { name: 'erp_token', value: TOKEN, httpOnly: true },
  { name: 'hergent_auth', value: '1' },
  { name: 'csrf_token', value: 'x' },
  { name: 'hergent_tenant', value: '1' },
]) await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

const clickAt = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
}
const rectOf = js => page.eval(`(() => { const e = ${js}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
const byText = re => `[...document.querySelectorAll('button,a,[role=button]')].find(e => e.offsetParent !== null && ${re}.test((e.textContent||'').trim()))`
const esc = async () => { await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(500) }
const mouseAway = async () => { await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 20 }); await sleep(250) }

const FAIL = []
const check = (l, c, e = '') => { console.log((c ? '  ✅ ' : '  ❌ ') + l + (e ? '  ' + e : '')); if (!c) FAIL.push(l) }
const dump = (r, indent = '    ') => {
  r.misaligned.slice(0, 10).forEach(x => console.log(`${indent}[文字] Δ${x.d}px fs${x.fs} lh(${x.lha}/${x.lhb}) gap${x.gap} 「${x.a}」vs「${x.b}」\n${indent}        ${x.pa}\n${indent}        ${x.pb}`))
  r.ctrlMis.slice(0, 10).forEach(x => console.log(`${indent}[控件] Δ高${x.hd} Δ顶${x.td} 「${x.a}」${x.ha} vs 「${x.b}」${x.hb} @${x.p}`))
  r.iconMis.slice(0, 10).forEach(x => console.log(`${indent}[图标] Δ${x.d}px 「${x.txt}」h${x.h} @${x.p}`))
}

/* ================= 阶段 0：阳性对照 ================= */
console.log('\n########## 阳性对照：复现 v709 的 line-height:1 ##########')
await page.goto(BASE + '/#/forecast', 6000)
let r0 = await rectOf(byText('/品牌/'))
await clickAt(r0.x, r0.y); await sleep(900); await mouseAway()

const before = await page.eval(SCAN_FN)
const hitBefore = before.misaligned.filter(x => /全选|取消全选/.test(x.a + x.b) && /清空/.test(x.a + x.b))
console.log(`  注入前：文字错位 ${before.misaligned.length} 对，其中「全选 vs 清空」${hitBefore.length} 对`)
check('注入前「全选 / 清空」对齐（无 Δ>0.5 的对）', hitBefore.length === 0, JSON.stringify(hitBefore.slice(0, 2)))

await page.eval(`(() => { const s = document.createElement('style'); s.id = '__negctl'; s.textContent = '.brand-pop .bp-selall span{line-height:1 !important}'; document.head.appendChild(s); return 1 })()`)
await sleep(400)
const after = await page.eval(SCAN_FN)
const hitAfter = after.misaligned.filter(x => /全选|取消全选/.test(x.a + x.b) && /清空/.test(x.a + x.b))
console.log(`  注入后：文字错位 ${after.misaligned.length} 对，其中「全选 vs 清空」${hitAfter.length} 对`)
dump({ misaligned: hitAfter, ctrlMis: [], iconMis: [] })
check('🔴 阳性对照：注入 line-height:1 后扫描器能抓到「全选 vs 清空」错位', hitAfter.length > 0 && hitAfter.some(x => Math.abs(x.d - 0.5) < 0.3),
  hitAfter.length ? 'Δ=' + hitAfter.map(x => x.d).join(',') : '没抓到 ⇒ 扫描器无效')
await page.eval(`(() => { const s = document.getElementById('__negctl'); if (s) s.remove(); return 1 })()`)
await sleep(300)
await esc(); await sleep(600)

/* ================= 阶段 1：各浮层 ================= */
const SCENARIOS = [
  ['品牌筛选弹窗', async () => clickAt(...Object.values(await rectOf(byText('/品牌/'))))],
  ['到货周期弹窗', async () => clickAt(...Object.values(await rectOf(byText('/到货周期/'))))],
  ['导出下拉', async () => clickAt(...Object.values(await rectOf(byText('/^导出/'))))],
  ['列设置面板', async () => clickAt(...Object.values(await rectOf(`document.querySelector('.col-cfg.gear')`)))],
  ['表头列筛选', async () => clickAt(...Object.values(await rectOf(`document.querySelector('.th-funnel')`)))],
]

for (const [name, open] of SCENARIOS) {
  console.log(`\n########## ${name} ##########`)
  try {
    await open(); await sleep(1000); await mouseAway()
    const vis = await page.eval(`document.querySelectorAll('[class*=pop],[class*=panel],[class*=menu],[class*=drawer]').length`)
    const r = await page.eval(SCAN_FN)
    const n = r.misaligned.length + r.ctrlMis.length + r.iconMis.length
    console.log(`  浮层节点 ${vis} · 文字错位 ${r.misaligned.length} · 控件不齐 ${r.ctrlMis.length} · 图标偏移 ${r.iconMis.length}`)
    if (n) dump(r); else console.log('  ✅ 无问题')
  } catch (e) { console.log('  ⚠️ 场景失败：' + e.message) }
  await esc(); await sleep(700)
}

console.log('\n==================== RESULT ====================')
console.log(FAIL.length === 0 ? '✅ 阳性对照通过' : '❌ ' + FAIL.join(' | '))
await b.close()
