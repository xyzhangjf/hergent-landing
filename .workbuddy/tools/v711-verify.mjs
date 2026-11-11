/**
 * v711-verify.mjs —— 修复点精确终验
 *
 * 逐处量「svg 中心 vs 文字视觉中心」，Δ ≤ 0.6px 才算对齐（v710 判据：只认文字渲染矩形）。
 * 同时做元验证：每次点击必须**真的**让 DOM 节点数增加，否则判「浮层未打开」而不是 PASS。
 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const FAIL = []
const check = (l, c, e = '') => { console.log((c ? '  ✅ ' : '  ❌ ') + l + (e ? '  ' + e : '')); if (!c) FAIL.push(l) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

const clickAt = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
}
const clickSel = async js => {
  const r = await page.eval(`(() => { const e = ${js}; if (!e) return null; const q = e.getBoundingClientRect(); return { x: q.left + q.width/2, y: q.top + q.height/2 } })()`)
  if (!r) return false
  await clickAt(r.x, r.y); await sleep(950)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1420, y: 6 }); await sleep(250)
  return true
}
const esc = async () => {
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(500)
}
const nodeCount = () => page.eval('document.getElementsByTagName("*").length')
const fresh = async () => { await page.raw.send('Page.reload', {}); await sleep(6500) }

/* 量某个容器内「第一个 svg」与「距离它最近的文字」的垂直中心差 */
const measureIn = (sel) => page.eval(`(() => {
  /* 🔴 必须跳过尺寸为 0 的隐藏实例：页面上同名容器有多份（v-if 未渲染分支），
     querySelector 取第一个，那可能正是 h=0 的幽灵 —— 量出来 svg 中心 0，永远「附近无文字」。 */
  const list = [...document.querySelectorAll(${JSON.stringify(sel)})]
  const el = list.find(e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 })
  if (!el) return { err: list.length ? '同名容器 ' + list.length + ' 个但全部不可见' : '容器不存在' }
  const svg = el.querySelector('svg.ico')
  if (!svg) return { err: '容器内无 svg.ico' }
  const sr = svg.getBoundingClientRect()
  const ic = (sr.top + sr.bottom) / 2
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let t, best = null
  while ((t = w.nextNode())) {
    const txt = (t.nodeValue || '').trim(); if (!txt) continue
    const g = document.createRange(); g.selectNodeContents(t)
    const rs = g.getClientRects(); if (!rs.length) continue
    const r = rs[0]
    if (Math.abs((r.top + r.bottom) / 2 - ic) > 14) continue
    best = { txt: txt.slice(0, 12), d: +(((r.top + r.bottom) / 2) - ic).toFixed(3) }
    break
  }
  if (!best) return { err: '附近无文字' }
  return { txt: best.txt, d: Math.abs(best.d), raw: best.d, iconH: +sr.width.toFixed(1),
    disp: getComputedStyle(el).display, svgVA: getComputedStyle(svg).verticalAlign }
})()`)

const build = await page.eval(`document.documentElement.dataset.build || ''`)
await page.goto(BASE + '/#/forecast', 6000)
check('线上已切到 v711', build === 'v711' || (await page.eval(`document.documentElement.dataset.build`)) === 'v711',
  '实测 ' + (await page.eval(`document.documentElement.dataset.build`)))

/* ---------- 1. 导出下拉 .grp-btn ---------- */
console.log('\n【1】导出下拉菜单 .grp-btn（原 Δ1.34px ×7）')
let n0 = await nodeCount()
await clickSel(`[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /^导出/.test(e.textContent.trim()))`)
let n1 = await nodeCount()
check('导出菜单真的打开了', n1 > n0, `${n0} → ${n1} 节点`)
let m = await measureIn('.grp-btn')
console.log('   量测:', JSON.stringify(m))
check('图标与文字垂直中心对齐（Δ ≤ 0.6px）', !m.err && m.d <= 0.6, m.err || `Δ${m.d}px 「${m.txt}」 display=${m.disp}`)
check('.grp-btn 已是 flex 居中', !m.err && /flex/.test(m.disp), m.disp)
// 逐项复核
const allGrp = await page.eval(`(() => {
  const out = []
  document.querySelectorAll('.grp-btn').forEach(el => {
    const svg = el.querySelector('svg.ico'); if (!svg) return
    const sr = svg.getBoundingClientRect(); const ic = (sr.top + sr.bottom) / 2
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t, best = null
    while ((t = w.nextNode())) { const txt = (t.nodeValue || '').trim(); if (!txt) continue
      const g = document.createRange(); g.selectNodeContents(t); const rs = g.getClientRects(); if (!rs.length) continue
      const r = rs[0]; if (Math.abs((r.top+r.bottom)/2 - ic) > 14) continue
      best = { txt: txt.slice(0, 16), d: +Math.abs((r.top+r.bottom)/2 - ic).toFixed(2) }; break }
    if (best) out.push(best)
  })
  return out
})()`)
allGrp.forEach(x => console.log(`   · 「${x.txt}」 Δ${x.d}px`))
check('7 个菜单项全部对齐（每项 Δ ≤ 0.6px）', allGrp.length > 0 && allGrp.every(x => x.d <= 0.6), `${allGrp.length} 项，最大 ${Math.max(...allGrp.map(x => x.d))}px`)
await esc()

/* ---------- 2. 修改日志 .panel-hd b ---------- */
console.log('\n【2】修改日志弹窗标题 .panel-hd b（原 Δ2px）')
await fresh()
n0 = await nodeCount()
await clickSel(`[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /修改日志/.test(e.textContent))`)
n1 = await nodeCount()
if (n1 <= n0) { await sleep(600); await clickSel(`[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /修改日志/.test(e.textContent))`); n1 = await nodeCount() }
check('修改日志面板真的打开了', n1 > n0, `${n0} → ${n1} 节点`)
m = await measureIn('.panel-hd b')
console.log('   量测:', JSON.stringify(m))
check('标题图标与文字对齐（Δ ≤ 0.6px）', !m.err && m.d <= 0.6, m.err || `Δ${m.d}px 「${m.txt}」`)
check('.panel-hd b 已是 flex 居中', !m.err && /flex/.test(m.disp), m.disp)
await esc()

/* ---------- 3. 冲刺看板 ---------- */
console.log('\n【3】返利冲刺看板标题 .panel-hd b（原 Δ2px）')
await fresh()
n0 = await nodeCount()
await clickSel(`[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /冲刺看板/.test(e.textContent))`)
n1 = await nodeCount()
if (n1 <= n0) { await sleep(600); await clickSel(`[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /冲刺看板/.test(e.textContent))`); n1 = await nodeCount() }
check('冲刺看板真的打开了', n1 > n0, `${n0} → ${n1} 节点`)
m = await page.eval(`(() => {
  const card = document.querySelector('.sprint-card') || document.body
  const el = card.querySelector('.panel-hd b')
  if (!el) return { err: '未找到 .sprint-card .panel-hd b' }
  const svg = el.querySelector('svg.ico')
  if (!svg) return { err: '标题内无 svg' }
  const sr = svg.getBoundingClientRect(); const ic = (sr.top + sr.bottom) / 2
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t, best = null
  while ((t = w.nextNode())) { const txt = (t.nodeValue || '').trim(); if (!txt) continue
    const g = document.createRange(); g.selectNodeContents(t); const rs = g.getClientRects(); if (!rs.length) continue
    const r = rs[0]
    best = { txt: txt.slice(0, 14), d: +Math.abs((r.top + r.bottom) / 2 - ic).toFixed(3) }; break }
  return best ? { ...best, disp: getComputedStyle(el).display } : { err: '无文字' }
})()`)
if (m.err) { const fb = await measureIn('.panel-hd b'); m = { ...fb, note: 'sprint 选择器失配，回退到首个 .panel-hd b' } }
console.log('   量测:', JSON.stringify(m))
check('看板标题图标与文字对齐（Δ ≤ 0.6px）', !m.err && m.d <= 0.6, m.err || `Δ${m.d}px 「${m.txt}」`)

/* ---------- 4. 员工档案编辑弹窗（覆盖缺口检查） ---------- */
console.log('\n【4】员工档案「编辑」弹窗（验证覆盖是否真的到得了）')
await page.goto(BASE + '/#/archive/employees', 5500)
await sleep(1200)
n0 = await nodeCount()
const opened = await clickSel(`[...document.querySelectorAll('button')].find(e => e.offsetParent !== null && /^编辑$/.test(e.textContent.trim()))`)
n1 = await nodeCount()
check('员工档案「编辑」按钮存在且可点', opened)
check('编辑弹窗真的打开了', n1 - n0 > 30, `${n0} → ${n1} 节点（差 ${n1-n0}）`)
const modalSel = await page.eval(`(() => {
  const cands = ['.modal-card','.modal-overlay','[role=dialog]','.df-edit','.drawer']
  const hit = cands.find(s => document.querySelector(s))
  return hit || null
})()`)
console.log('   命中的浮层容器:', modalSel)
check('能定位到弹窗容器（用于后续扫描）', !!modalSel)

/* ---------- 5. 弹窗内全量扫描 ---------- */
if (modalSel) {
  const SCAN = `(() => {
    const root = document.querySelector(${JSON.stringify(modalSel)})
    const items = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let tn
    while ((tn = walker.nextNode())) {
      const t = (tn.nodeValue || '').trim(); if (!t) continue
      const el = tn.parentElement; if (!el) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') continue
      let r; try { r = document.createRange(); r.selectNodeContents(tn) } catch { continue }
      const rs = r.getClientRects(); if (!rs.length) continue
      const rect = rs[0]; if (rect.width < 2 || rect.height < 4) continue
      items.push({ t: t.slice(0, 20), fs: Math.round(parseFloat(cs.fontSize)*100)/100, top: +rect.top.toFixed(2),
        bot: +rect.bottom.toFixed(2), cy: +((rect.top+rect.bottom)/2).toFixed(2), left: Math.round(rect.left), right: Math.round(rect.right), el })
    }
    const mis = []
    for (let i = 0; i < items.length; i++) for (let j = i+1; j < items.length; j++) {
      const a = items[i], b = items[j]
      if (a.fs !== b.fs) continue
      if (Math.abs(a.cy - b.cy) > 2) continue
      const ov = Math.min(a.bot,b.bot) - Math.max(a.top,b.top)
      if (ov < Math.min(a.bot-a.top, b.bot-b.top)*0.6) continue
      const gap = Math.max(0, Math.max(a.left,b.left) - Math.min(a.right,b.right))
      if (gap > 240) continue
      const d = +Math.abs(a.top-b.top).toFixed(2)
      if (d < 0.4) continue
      mis.push({ d, a: a.t, b: b.t })
    }
    const icons = []
    root.querySelectorAll('svg.ico').forEach(sv => {
      const sr = sv.getBoundingClientRect(); if (sr.width > 44 || sr.height > 44 || sr.width < 5) return
      const ic = (sr.top+sr.bottom)/2
      const w = document.createTreeWalker(sv.parentElement, NodeFilter.SHOW_TEXT); let t, best=null
      while ((t = w.nextNode())) { const txt=(t.nodeValue||'').trim(); if(!txt) continue
        const g=document.createRange(); g.selectNodeContents(t); const rs=g.getClientRects(); if(!rs.length) continue
        const r=rs[0]; if (Math.abs((r.top+r.bottom)/2 - ic) > 8) continue
        best = { txt: txt.slice(0,12), d: +Math.abs((r.top+r.bottom)/2 - ic).toFixed(2) }; break }
      if (best && best.d > 1) icons.push(best)
    })
    return { total: items.length, mis, icons }
  })()`
  const r = await page.eval(SCAN)
  console.log(`   弹窗内文本节点 ${r.total}，文字错位 ${r.mis.length}，图标偏移 ${r.icons.length}`)
  r.mis.slice(0, 8).forEach(x => console.log(`     [文字] Δ${x.d}px 「${x.a}」vs「${x.b}」`))
  r.icons.slice(0, 8).forEach(x => console.log(`     [图标] Δ${x.d}px 「${x.txt}」`))
  check('员工档案编辑弹窗内无对齐问题', r.mis.length === 0 && r.icons.length === 0)
}

console.log('\n页面报错:', (page.errors || []).length ? page.errors.slice(0, 3) : '无')
console.log('\n==================== RESULT ====================')
console.log(FAIL.length === 0 ? '✅ ALL PASS' : '❌ FAIL: ' + FAIL.join(' | '))
await b.close()
process.exit(FAIL.length === 0 ? 0 : 1)
