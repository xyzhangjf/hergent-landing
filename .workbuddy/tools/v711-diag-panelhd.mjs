/* 诊断：修改日志面板 .panel-hd b 的实际结构与量测 */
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
const r = await page.eval(`(() => { const e = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && /修改日志/.test(x.textContent)); const q = e.getBoundingClientRect(); return { x: q.left+q.width/2, y: q.top+q.height/2 } })()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(r.x), y: Math.round(r.y), button: 'left', clickCount: 1 })
await sleep(1200)

const d = await page.eval(`(() => {
  const out = { panelExists: !!document.querySelector('.audit-log-panel'), allPanelHdB: [] }
  document.querySelectorAll('.panel-hd b').forEach((el, i) => {
    const rect = el.getBoundingClientRect()
    const svg = el.querySelector('svg.ico')
    const cs = getComputedStyle(el)
    let txtInfo = null
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let t
    while ((t = w.nextNode())) {
      const txt = (t.nodeValue || '').trim(); if (!txt) continue
      const g = document.createRange(); g.selectNodeContents(t); const rs = g.getClientRects()
      if (!rs.length) continue
      const r0 = rs[0]
      txtInfo = { txt: txt.slice(0, 14), t: +r0.top.toFixed(2), b: +r0.bottom.toFixed(2), cy: +((r0.top+r0.bottom)/2).toFixed(2) }
      break
    }
    out.allPanelHdB.push({
      i, cls: el.className, disp: cs.display, h: +rect.height.toFixed(1), top: +rect.top.toFixed(1),
      html: el.innerHTML.slice(0, 90),
      svg: svg ? ((q) => ({ t: +q.top.toFixed(2), b: +q.bottom.toFixed(2), cy: +((q.top+q.bottom)/2).toFixed(2), w: q.width, h: q.height }))(svg.getBoundingClientRect()) : null,
      txt: txtInfo,
    })
  })
  // 全站 svg.ico 与其父级文字差，取最差的 5 个
  const worst = []
  document.querySelectorAll('svg.ico').forEach(sv => {
    const sr = sv.getBoundingClientRect(); if (sr.width < 5 || sr.width > 44) return
    const ic = (sr.top + sr.bottom) / 2
    const par = sv.parentElement
    const w = document.createTreeWalker(par, NodeFilter.SHOW_TEXT); let t
    while ((t = w.nextNode())) {
      const txt = (t.nodeValue||'').trim(); if (!txt) continue
      const g = document.createRange(); g.selectNodeContents(t); const rs = g.getClientRects(); if (!rs.length) continue
      const r0 = rs[0]; const d2 = Math.abs((r0.top+r0.bottom)/2 - ic)
      if (d2 < 0.6) continue
      worst.push({ d: +d2.toFixed(2), txt: txt.slice(0, 14), pcls: (par.className||par.tagName).toString().slice(0, 34), pd: getComputedStyle(par).display })
      break
    }
  })
  out.worst = worst.sort((x, y) => y.d - x.d).slice(0, 8)
  return out
})()`)
console.log(JSON.stringify(d, null, 1))
await b.close()
