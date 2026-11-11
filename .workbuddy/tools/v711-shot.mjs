/* v711 外观回归：截 .panel-hd 标题行，确认 inline-flex 没破坏排版 */
import { launch } from './lib/cdp-lite.mjs'
const TOKEN = process.env.HG_TOKEN
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable(); await page.raw.send('Network.enable')
await page.goto(BASE + '/login', 3200)
for (const c of [{ name: 'erp_token', value: TOKEN, httpOnly: true }, { name: 'hergent_auth', value: '1' }, { name: 'csrf_token', value: 'x' }, { name: 'hergent_tenant', value: '1' }])
  await page.raw.send('Network.setCookie', { ...c, domain: 'hergent.cn', path: '/', secure: true, sameSite: 'Lax' })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

const shots = []
const grab = async (path, sel, file, label) => {
  await page.goto(BASE + path, 5600); await sleep(1100)
  const g = await page.eval(`(() => {
    const hs = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 4 })
    if (!hs.length) return null
    const r = hs[0].getBoundingClientRect()
    return { x: Math.max(0, r.left - 12), y: Math.max(0, r.top - 10), width: Math.min(620, r.width + 200), height: Math.max(28, r.height + 20) }
  })()`)
  if (!g) { console.log(`⚠️ ${label}: 未找到 ${sel}`); return }
  const out = await page.screenshot('/tmp/hgv711-' + file + '.png', { clip: { ...g, scale: 3 } })
  console.log(`${out ? '✅' : '❌'} ${label} -> ${out || '(空，截图失败)'}`)
  if (out) shots.push(out)
  // 顺带量标题行内各元素间距，确认没有被 gap 撑开
  const m = await page.eval(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.getBoundingClientRect().width > 40)
    if (!el) return null
    const svg = el.querySelector('svg.ico')
    const cs = getComputedStyle(el)
    const out = { disp: cs.display, gap: cs.gap, w: +el.getBoundingClientRect().width.toFixed(1), h: +el.getBoundingClientRect().height.toFixed(1) }
    if (svg) {
      const sr = svg.getBoundingClientRect()
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t, first = null
      while ((t = w.nextNode())) { const txt = (t.nodeValue||'').trim(); if (!txt) continue
        const g2 = document.createRange(); g2.selectNodeContents(t); const rs = g2.getClientRects(); if (!rs.length) continue
        first = { txt: txt.slice(0, 10), left: rs[0].left }; break }
      if (first) out.iconToText = +(first.left - sr.right).toFixed(2)
    }
    return out
  })()`)
  console.log('   量测:', JSON.stringify(m))
}
await grab('/#/workbench', '.panel-hd b', 'wb', '工作台 .panel-hd b')
// 带图标的标题：打开「修改日志」面板后截 .panel-hd
await page.goto(BASE + '/#/forecast', 5600); await sleep(1100)
const rb = await page.eval(`(() => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && /修改日志/.test(x.textContent)); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left+r.width/2, y: r.top+r.height/2 } })()`)
if (rb) {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(rb.x), y: Math.round(rb.y), button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(rb.x), y: Math.round(rb.y), button: 'left', clickCount: 1 })
  await sleep(1200)
  const g = await page.eval(`(() => {
    const el = [...document.querySelectorAll('.audit-log-panel .panel-hd')].find(e => e.getBoundingClientRect().width > 40)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: Math.max(0, r.left - 10), y: Math.max(0, r.top - 8), width: Math.min(560, r.width + 20), height: Math.max(26, r.height + 16) }
  })()`)
  if (g) {
    const out = await page.screenshot('/tmp/hgv711-hd.png', { clip: { ...g, scale: 4 } })
    console.log(`${out ? '✅' : '❌'} 修改日志面板标题（带图标）-> ${out || '(空)'}`)
    const m = await page.eval(`(() => {
      const el = [...document.querySelectorAll('.audit-log-panel .panel-hd b')].find(e => e.getBoundingClientRect().width > 20)
      if (!el) return null
      const svg = el.querySelector('svg.ico'); const cs = getComputedStyle(el)
      const o = { disp: cs.display, gap: cs.gap, h: +el.getBoundingClientRect().height.toFixed(1), w: +el.getBoundingClientRect().width.toFixed(1) }
      if (svg) { const sr = svg.getBoundingClientRect()
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t, first=null
        while ((t = w.nextNode())) { const txt=(t.nodeValue||'').trim(); if(!txt) continue
          const g2=document.createRange(); g2.selectNodeContents(t); const rs=g2.getClientRects(); if(!rs.length) continue
          first={ txt: txt.slice(0,10), left: rs[0].left }; break }
        if (first) o.iconToText = +(first.left - sr.right).toFixed(2) }
      return o
    })()`)
    console.log('   量测:', JSON.stringify(m))
  } else console.log('⚠️ 未找到 .audit-log-panel .panel-hd')
}
console.log('\n截图:', shots.join(' '))
await b.close()
