/**
 * v711-align-scan.mjs —— 全站「文字/控件错位」扫描（生产真机）
 *
 * 判据（v710 教训）：只量文本渲染矩形，不量元素盒子。
 *
 * 两类精度修正（v711 首版误报太多，重新收紧）：
 *   ① Range 必须取 `getClientRects()[0]` —— `selectNodeContents` 对**换行文本**会返回
 *      覆盖所有行的合并矩形，导致表格里长商品名与邻格差出半行（假报 Δ10.39px）。
 *   ② 必须约束「同一视觉行 + 水平相邻」：只判 cy 差远远不够，侧栏菜单与内容区按钮
 *      的 cy 也常常相同（假报 249 对）。加 `水平间隙 ≤ 240px` 与「垂直有重叠」。
 *
 * 三类检出：
 *   A. 文字错位：同字号 + |cy差|≤2 + 水平间隙≤240 + top 差 > 0.5
 *   B. 同行控件不同构：**同一父元素的直接子元素**（兄弟才叫同行），高度差>1.2 或顶边差>1.2
 *   C. 图标偏移：同父内 svg 与其紧邻文字的垂直中心差 > 1
 */
import { launch } from './lib/cdp-lite.mjs'

const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
if (!TOKEN) { console.error('缺 HG_TOKEN'); process.exit(1) }

const PAGES = [
  ['经营工作台', '/#/workbench'],
  ['预报订单', '/#/forecast'],
  ['目标与返利', '/#/rebate'],
  ['经营趋势', '/#/dashboard'],
  ['员工档案', '/#/archive/employees'],
  ['商品档案', '/#/archive/products'],
  ['客户档案', '/#/archive/customers'],
  ['库存查询', '/#/inventory/stock'],
  ['采购单列表', '/#/inventory/purchase'],
  ['销售单列表', '/#/inventory/sale'],
  ['毛利分析', '/#/reports/gross-profit'],
  ['库存周转', '/#/reports/inventory-turnover'],
  ['设置', '/#/settings'],
  ['AI 团队', '/#/roles'],
  ['货损核算', '/#/loss-accounting'],
  ['AI 引擎', '/#/connect'],
]

const SCAN_FN = `(() => {
  const items = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let tn
  while ((tn = walker.nextNode())) {
    const t = (tn.nodeValue || '').trim()
    if (!t) continue
    const el = tn.parentElement
    if (!el) continue
    if (['SCRIPT','STYLE','NOSCRIPT','TITLE','OPTION'].includes(el.tagName)) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const op = parseFloat(cs.opacity); if (!isNaN(op) && op < 0.05) continue
    let r
    try { r = document.createRange(); r.selectNodeContents(tn) } catch { continue }
    const rects = r.getClientRects()
    if (!rects || !rects.length) continue
    const rect = rects[0]                                   /* ① 只取首行 */
    if (!rect || rect.width < 2 || rect.height < 4) continue
    if (rect.bottom < -4 || rect.top > innerHeight + 4 || rect.left > innerWidth + 4) continue
    items.push({
      t: t.slice(0, 22),
      fs: Math.round(parseFloat(cs.fontSize) * 100) / 100,
      lh: cs.lineHeight,
      top: Math.round(rect.top * 100) / 100,
      bot: Math.round(rect.bottom * 100) / 100,
      cy: Math.round((rect.top + rect.bottom) / 2 * 100) / 100,
      left: Math.round(rect.left), right: Math.round(rect.right),
      el,
      path: (() => {
        const bits = []; let n = el, d = 0
        while (n && n !== document.body && d < 4) {
          let s = n.tagName.toLowerCase()
          const cls = (n.className && typeof n.className === 'string') ? n.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2) : []
          if (cls.length) s += '.' + cls.join('.')
          bits.unshift(s); n = n.parentElement; d++
        }
        return bits.join('>')
      })(),
    })
  }

  /* ③ 必须真的在同一个「组件级容器」里 —— 侧栏菜单与内容区按钮的 cy 也常常相同、
        水平间隙也能落在 200px 内（假报）。判据：LCA 宽度 < 700 且双方到 LCA ≤ 3 层。 */
  function lcaDepth(a, b) {
    const A = []; let n = a, d = 0
    while (n && d < 12) { A.push(n); n = n.parentElement; d++ }
    let m = b, db = 0
    while (m && db < 12) {
      const i = A.indexOf(m)
      if (i >= 0) return { node: m, da: i, db }
      m = m.parentElement; db++
    }
    return null
  }

  /* ---- A. 文字错位 ---- */
  const misaligned = []
  const seen = new Set()
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j]
      if (a.fs !== b.fs) continue
      if (Math.abs(a.cy - b.cy) > 2) continue                        /* ② 同一视觉行 */
      const vOverlap = Math.min(a.bot, b.bot) - Math.max(a.top, b.top)
      if (vOverlap < Math.min(a.bot - a.top, b.bot - b.top) * 0.6) continue  /* 垂直真重叠 */
      const hGap = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right))
      if (hGap > 240) continue
      const L = lcaDepth(a.el, b.el)
      if (!L || L.da > 3 || L.db > 3) continue
      const lw = L.node.getBoundingClientRect().width
      if (lw > 700) continue                                          /* ③ 跨大区域 */
      const d = Math.round(Math.abs(a.top - b.top) * 100) / 100
      if (d < 0.4) continue
      const key = a.path + '|' + b.path + '|' + d
      if (seen.has(key)) continue
      seen.add(key)
      misaligned.push({ d, a: a.t, b: b.t, pa: a.path, pb: b.path, fs: a.fs, lha: a.lh, lhb: b.lh, gap: Math.round(hGap), lw: Math.round(lw) })
    }
  }

  /* ---- B. 同行控件不同构（只比兄弟） ---- */
  const ctrlMis = []
  const groups = new Map()
  document.querySelectorAll('button, [role=button], .btn, .btn-sm, .tb-toggle, .chip, .filter-chip, .tag, .pill').forEach(el => {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') return
    const r = el.getBoundingClientRect()
    if (r.width < 8 || r.height < 8) return
    if (r.bottom < 0 || r.top > innerHeight) return
    const p = el.parentElement; if (!p) return
    if (!groups.has(p)) groups.set(p, [])
    groups.get(p).push({ el, r })
  })
  for (const [p, list] of groups) {
    if (list.length < 2) continue
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const A = list[i].r, B = list[j].r
        const ca = (A.top + A.bottom) / 2, cb = (B.top + B.bottom) / 2
        if (Math.abs(ca - cb) > 5) continue
        const hd = Math.abs(A.height - B.height), td = Math.abs(A.top - B.top)
        if (hd <= 1.2 && td <= 1.2) continue
        if (hd > 1.2 && Math.abs(td - hd / 2) <= 1.5) continue   /* 高度不同但已垂直居中 ⇒ 不同构≠错位 */
        const lbl = (e) => ((e.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 12) || e.tagName.toLowerCase())
        ctrlMis.push({
          hd: Math.round(hd * 100) / 100, td: Math.round(td * 100) / 100,
          a: lbl(list[i].el), b: lbl(list[j].el),
          ha: Math.round(A.height), hb: Math.round(B.height),
          p: p.className && typeof p.className === 'string' ? p.className.split(/\\s+/)[0] : p.tagName,
        })
      }
    }
  }

  /* ---- C. 图标偏移（同父） ---- */
  const iconMis = []
  document.querySelectorAll('svg').forEach(sv => {
    if (getComputedStyle(sv).display === 'none') return
    const sr = sv.getBoundingClientRect()
    if (sr.width < 5 || sr.height < 5) return
    if (sr.width > 44 || sr.height > 44) return   /* 图表画布/大插画不是图标 */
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
      p: par.className && typeof par.className === 'string' ? par.className.slice(0, 36) : par.tagName,
      path: (() => { let n = par, s = []; let d2 = 0; while (n && n !== document.body && d2 < 3) { let x = n.tagName.toLowerCase(); const c = (n.className && typeof n.className === 'string') ? n.className.trim().split(/\\s+/)[0] : ''; if (c) x += '.' + c; s.unshift(x); n = n.parentElement; d2++ } return s.join('>') })() })
  })

  return { total: items.length, misaligned, ctrlMis, iconMis }
})()`

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const browser = await launch({ headless: true })
const page = await browser.newPage()
await page.enable()
await page.raw.send('Network.enable', {})
const ck = (name, value, httpOnly) => page.raw.send('Network.setCookie', { name, value, domain: 'hergent.cn', path: '/', httpOnly: !!httpOnly, secure: true })
await ck('erp_token', TOKEN, true)
await ck('hergent_auth', '1')
await ck('csrf_token', 'x')
await ck('hergent_tenant', '1')

const all = []
for (const [name, path] of PAGES) {
  await page.goto(BASE + path, 4600)
  await sleep(1400)
  let r
  try { r = await page.eval(SCAN_FN) } catch (e) { console.log(`\n### ${name} 扫描异常: ${e.message}`); continue }
  if (!r) { console.log(`\n### ${name} 无结果`); continue }
  const n = r.misaligned.length + r.ctrlMis.length + r.iconMis.length
  console.log(`\n### ${name}  文本${r.total}  问题${n}`)
  r.misaligned.slice(0, 8).forEach(x => console.log(`  [文字] Δ${x.d}px fs${x.fs} lh(${x.lha}/${x.lhb}) gap${x.gap}  「${x.a}」vs「${x.b}」\n           ${x.pa}\n           ${x.pb}`))
  r.ctrlMis.slice(0, 8).forEach(x => console.log(`  [控件] Δ高${x.hd} Δ顶${x.td}  「${x.a}」${x.ha} vs 「${x.b}」${x.hb}  @${x.p}`))
  r.iconMis.slice(0, 8).forEach(x => console.log(`  [图标] Δ${x.d}px 「${x.txt}」h${x.h} @${x.path}`))
  if (!n) console.log('  ✅ 无问题')
  all.push({ name, ...r })
}

await browser.close()
console.log('\n=== 汇总 ===')
console.log('文字错位:', all.reduce((s, x) => s + x.misaligned.length, 0))
console.log('控件不齐:', all.reduce((s, x) => s + x.ctrlMis.length, 0))
console.log('图标偏移:', all.reduce((s, x) => s + x.iconMis.length, 0))
