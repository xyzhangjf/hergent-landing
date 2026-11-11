/**
 * v711-icon-vscan.mjs —— 图标垂直对齐的「参数扫描」
 *
 * 目的：不要拍数。逐个注入 vertical-align 候选值，实测「svg 中心 vs 文字视觉中心」的差，
 *       取差值最接近 0 的那个。
 * 量测点：① 导出下拉 .grp-btn（12px 字 + 16px 图标）② 弹窗标题 .panel-hd b（13px 字）
 *       ③ 侧栏 sb-item（13px 字）④ 一个纯图标按钮（验证 flex 场景不受影响）
 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const sleep = ms => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto('https://hergent.cn/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/forecast', 6000)

const clickAt = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
}
// 打开导出下拉
const r = await page.eval(`(() => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && /^导出/.test(x.textContent.trim())); const q = e.getBoundingClientRect(); return { x: q.left + q.width/2, y: q.top + q.height/2 } })()`)
await clickAt(r.x, r.y); await sleep(900)
// 打开修改日志（弹窗标题 .panel-hd b）
const r2 = await page.eval(`(() => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && /修改日志/.test(x.textContent)); const q = e.getBoundingClientRect(); return { x: q.left + q.width/2, y: q.top + q.height/2 } })()`)
await clickAt(r2.x, r2.y); await sleep(900)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1420, y: 8 }); await sleep(300)

const MEASURE = `(() => {
  const out = { samples: [] }
  const cx = n => { const g = document.createRange(); g.selectNodeContents(n); const rs = g.getClientRects(); if (!rs.length) return null
    const r = rs[0]; return +((r.top + r.bottom) / 2).toFixed(3) }
  const icon = el => { const s = el.querySelector('svg.ico'); if (!s) return null
    const q = s.getBoundingClientRect(); return { c: +((q.top + q.bottom) / 2).toFixed(3), h: +q.width.toFixed(1) } }
  const pick = (sel, name) => {
    const el = document.querySelector(sel); if (!el) return
    const ic = icon(el); if (!ic) return
    // 找 el 下第一个含文字且在该图标附近的节点
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t
    let best = null
    while ((t = w.nextNode())) {
      const txt = (t.nodeValue || '').trim(); if (!txt) continue
      const c = cx(t); if (c === null) continue
      if (Math.abs(c - ic.c) < 12) { best = { txt: txt.slice(0, 10), c }; break }
    }
    if (!best) return
    out.samples.push({ name, txt: best.txt, d: +(ic.c - best.c).toFixed(3), iconH: ic.h })
  }
  pick('.grp-btn', '导出下拉 .grp-btn')
  pick('.panel-hd b', '弹窗标题 .panel-hd b')
  pick('nav.sb-nav .sb-item', '侧栏 .sb-item')
  // 纯图标按钮（flex 场景）：比较 svg 中心与按钮中心
  const pure = document.querySelector('.imp-x, .tb-btn')
  if (pure) { const s = pure.querySelector('svg.ico'); if (s) {
    const a = s.getBoundingClientRect(), q = pure.getBoundingClientRect()
    out.pureIco = { d: +(((a.top + a.bottom) / 2) - ((q.top + q.bottom) / 2)).toFixed(3), h: +a.width.toFixed(1) }
  } }
  out.icoVA = (() => { const s = document.querySelector('svg.ico'); return s ? getComputedStyle(s).verticalAlign : null })()
  return out
})()`

const CANDIDATES = [
  ['基线（当前 middle）', null],
  ['-0.08em', '-0.08em'],
  ['-0.12em', '-0.12em'],
  ['-0.15em', '-0.15em'],
  ['-0.18em', '-0.18em'],
  ['calc(0.38em - 8px)', 'calc(0.38em - 8px)'],
]

for (const [label, val] of CANDIDATES) {
  await page.eval(`(() => { const o = document.getElementById('__va'); if (o) o.remove()
    if (${JSON.stringify(val)} === null) return 1
    const s = document.createElement('style'); s.id='__va'; s.textContent = 'svg.ico{vertical-align:${val} !important}'; document.head.appendChild(s); return 1 })()`)
  await sleep(350)
  const m = await page.eval(MEASURE)
  console.log(`\n【${label}】  computed=${m.icoVA}`)
  m.samples.forEach(s => console.log(`   ${s.name.padEnd(22)} 「${s.txt}」 Δ${s.d}px  (icon ${s.iconH})`))
  if (m.pureIco) console.log(`   纯图标按钮（flex 参考）     svg vs 按钮中心 Δ${m.pureIco.d}px`)
}
await b.close()
