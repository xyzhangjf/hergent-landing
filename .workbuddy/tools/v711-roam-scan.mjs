/**
 * v711-roam-scan.mjs —— 多页面「浮层自动漫游」对齐扫描
 *
 * 只点**白名单关键词**的按钮（编辑/详情/设置/筛选/导出/新增/更多/列/排序/查看/切换），
 * 绝不点 删除/清空/重置/提交/保存/推送/审批/关闭/退出 —— 生产环境，不做不可逆操作。
 * 每次点击后扫描，再 Esc 关闭；若发生 SPA 路由跳转则 back 回来。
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
    const rs = r.getClientRects(); if (!rs || !rs.length) continue
    const rect = rs[0]
    if (!rect.width || rect.width < 2 || rect.height < 4) continue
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
  function lcaDepth(a, b) { const A = []; let n = a, d = 0
    while (n && d < 12) { A.push(n); n = n.parentElement; d++ }
    let m = b, db = 0
    while (m && db < 12) { const i = A.indexOf(m); if (i >= 0) return { node: m, da: i, db }; m = m.parentElement; db++ }
    return null }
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
    if (L.node.getBoundingClientRect().width > 700) continue
    const d = Math.round(Math.abs(a.top - b.top) * 100) / 100
    if (d < 0.4) continue
    const key = a.path + '|' + b.path + '|' + d; if (seen.has(key)) continue; seen.add(key)
    misaligned.push({ d, a: a.t, b: b.t, pa: a.path, pb: b.path, lha: a.lh, lhb: b.lh })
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
      if (Math.abs(ca - cb) > 5) continue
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
      const rss = rr.getClientRects(); if (!rss.length) continue
      const r2 = rss[0]; if (r2.height < 4) continue
      if (Math.abs((r2.top + r2.bottom) / 2 - (sr.top + sr.bottom) / 2) < 8) { best = { txt: txt.slice(0, 16), r: r2 }; break }
    }
    if (!best) return
    const d = Math.abs((sr.top + sr.bottom) / 2 - (best.r.top + best.r.bottom) / 2)
    if (d <= 1) return
    iconMis.push({ d: Math.round(d * 100) / 100, txt: best.txt, h: Math.round(sr.height),
      p: par.className && typeof par.className === 'string' ? (par.className.split(/\\s+/)[0] || par.tagName) : par.tagName,
      pt: par.tagName.toLowerCase() })
  })
  const sig = misaligned.map(x => x.a + '>' + x.b + x.d).join(',') + '|' + iconMis.map(x => x.txt + x.d).join(',') + '|' + ctrlMis.map(x => x.a + x.b + x.hd).join(',')
  return { total: items.length, misaligned, ctrlMis, iconMis, sig }
})()`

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
const esc = async () => {
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(450)
}
const away = async () => { await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1420, y: 8 }); await sleep(220) }

const PAGES = [
  '/#/workbench', '/#/forecast', '/#/rebate', '/#/dashboard', '/#/connect', '/#/roles',
  '/#/archive/employees', '/#/archive/products', '/#/archive/customers', '/#/archive/brands',
  '/#/inventory/purchase', '/#/inventory/sale', '/#/inventory/stock', '/#/inventory/approvals',
  '/#/reports/gross-profit', '/#/reports/inventory-turnover', '/#/reports/avg-order',
  '/#/settings', '/#/ai-hub', '/#/cron', '/#/alerts', '/#/loss', '/#/loss-accounting', '/#/payroll',
]
const OK = /编辑|详情|设置|筛选|导出|新增|添加|更多|列|排序|查看|切换|展开|模板|日志|看板|建议|体检/
const NO = /删除|清空|重置|提交|保存|推送|审批|退出|注销|关闭|作废|撤销|确认删除/

const seenSig = new Set()
const findings = []
const meta = { total: 0, opened: 0, noPop: 0 }

for (const path of PAGES) {
  await page.goto(BASE + path, 6000)
  await sleep(1200)
  const base = await page.eval(SCAN_FN)
  console.log(`\n########## ${path}  基线问题 ${base.misaligned.length + base.ctrlMis.length + base.iconMis.length} ##########`)

  const btns = await page.eval(`(() => {
    const out = []
    document.querySelectorAll('button,[role=button],.col-cfg,.th-funnel,.row-more,[class*=gear]').forEach((e, i) => {
      if (e.offsetParent === null) return
      const r = e.getBoundingClientRect()
      if (r.width < 8 || r.height < 8 || r.top < 0 || r.top > innerHeight) return
      const t = ((e.textContent || '') + ' ' + (e.title || '')).trim().replace(/\\s+/g, ' ')
      out.push({ t, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width) })
    })
    return out
  })()`)

  const targets = btns.filter(o => OK.test(o.t) && !NO.test(o.t)).slice(0, 12)
  console.log(`  候选触发器 ${targets.length} 个：` + targets.map(o => o.t.slice(0, 10)).join(' / '))

  for (const tg of targets) {
    const before = await page.eval('location.hash')
    const popBefore = await page.eval(`document.querySelectorAll('[role=dialog],[class*=modal],[class*=overlay],[class*=pop-panel],[class*=drawer],[class*=panel]:not(.panel-hd)').length`)
    try {
      await clickAt(tg.x, tg.y)
      await sleep(950); await away()
      const popAfter = await page.eval(`document.querySelectorAll('[role=dialog],[class*=modal],[class*=overlay],[class*=pop-panel],[class*=drawer],[class*=panel]:not(.panel-hd)').length`)
      meta.total++
      if (popAfter <= popBefore) { meta.noPop++ }
      else meta.opened++
      const r = await page.eval(SCAN_FN)
      const now = await page.eval('location.hash')
      const n = r.misaligned.length + r.ctrlMis.length + r.iconMis.length
      if (n && popAfter > popBefore && !seenSig.has(r.sig)) {
        seenSig.add(r.sig)
        findings.push({ path, tg: tg.t.slice(0, 20), ...r })
        console.log(`\n  ⚠️ 点「${tg.t.slice(0, 14)}」后出现 ${n} 处：`)
        r.misaligned.slice(0, 6).forEach(x => console.log(`     [文字] Δ${x.d}px lh(${x.lha}/${x.lhb}) 「${x.a}」vs「${x.b}」  ${x.pa} ‖ ${x.pb}`))
        r.ctrlMis.slice(0, 6).forEach(x => console.log(`     [控件] Δ高${x.hd} Δ顶${x.td} 「${x.a}」${x.ha} vs 「${x.b}」${x.hb} @${x.p}`))
        r.iconMis.slice(0, 6).forEach(x => console.log(`     [图标] Δ${x.d}px 「${x.txt}」h${x.h} @${x.p}`))
      }
      if (now !== before) { await page.goto(BASE + path, 4000); await sleep(800) }
      else { await esc(); await esc() }
    } catch (e) { console.log('    （场景异常：' + e.message + '）'); await esc() }
  }
}

console.log('\n==================== 汇总 ====================')
console.log(`触发器 ${meta.total} 个：真正打开浮层 ${meta.opened} 个，未产生浮层 ${meta.noPop} 个`)
console.log('出现问题的场景数:', findings.length)
const iconClasses = {}
findings.forEach(f => f.iconMis.forEach(x => { const k = x.p + '|' + x.d; iconClasses[k] = (iconClasses[k] || 0) + 1 }))
console.log('\n图标偏移按类聚：')
Object.entries(iconClasses).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`  ${v}× ${k}`))
await b.close()
