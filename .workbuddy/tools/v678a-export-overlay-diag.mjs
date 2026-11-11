/* v678a：诊断「导出下拉被『品牌 / 到货周期』按钮盖住」。
   只取证、不改任何东西。判据：面板矩形内 3×3 九点 elementFromPoint 应**全归面板**；
   任何一点命中 .tb-pop 触发按钮 ⇒ 面板被盖住并且点击会被劫走（这是 v704 的原始判据）。
   同时把相关元素的 computed z-index 全部打出来，看清是谁比谁高。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const U = process.env.HG_USER || 'mptestsp'
const P = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast')
await sleep(11000)
console.log('BUILD:', await page.eval('window.__HG_BUILD__ + " / " + document.documentElement.getAttribute("data-build")'))
console.log('VIEWPORT:', await page.eval('innerWidth + "x" + innerHeight'))

async function mouseClick (x, y) {
  const s = page.raw
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

/* 找「导出」触发按钮 */
const ex = await page.eval(`(() => {
  const bs = [...document.querySelectorAll('button')].filter(b => /导出/.test(b.textContent||''))
  const b = bs[0]
  if (!b) return null
  const r = b.getBoundingClientRect()
  return { text: (b.textContent||'').trim(), x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2),
           rect: {l:Math.round(r.left),t:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)},
           z: getComputedStyle(b.parentElement).zIndex, cls: b.parentElement.className }
})()`)
console.log('导出按钮:', JSON.stringify(ex))
if (!ex) { await b.close(); process.exit(1) }

await mouseClick(ex.x, ex.y)
await sleep(900)

/* 面板矩形 + 九点命中原样返回 */
const diag = await page.eval(`(() => {
  const panels = [...document.querySelectorAll('.tb-pop-panel')]
  if (!panels.length) return { err: 'no-panel-open' }
  const p = panels[0]
  const r = p.getBoundingClientRect()
  const pr = { l: r.left, t: r.top, w: r.width, h: r.height }
  const pts = []
  for (const fy of [0.12, 0.5, 0.88]) {
    for (const fx of [0.1, 0.5, 0.9]) {
      const x = Math.round(pr.l + pr.w * fx), y = Math.round(pr.t + pr.h * fy)
      const el = document.elementFromPoint(x, y)
      const own = el ? (p.contains(el) ? 'PANEL' : (el.closest('.tb-pop') ? 'TRIGGER:' + (el.textContent||'').trim().slice(0,10) : (el.className || el.tagName))) : 'null'
      pts.push({ x, y, own })
    }
  }
  /* 同屏还能看到的 .tb-pop 触发按钮（含品牌/到货周期） */
  const trig = [...document.querySelectorAll('.tb-pop')].map(t => {
    const rr = t.getBoundingClientRect()
    const btn = t.querySelector('button')
    const cs = getComputedStyle(t)
    return { txt: btn ? (btn.textContent||'').trim().slice(0,10) : '', z: cs.zIndex,
             rect: {l:Math.round(rr.left),t:Math.round(rr.top),w:Math.round(rr.width),h:Math.round(rr.height)},
             overlaps: !(rr.right < pr.l || rr.left > pr.l + pr.w || rr.bottom < pr.t || rr.top > pr.t + pr.h) }
  })
  const pcs = getComputedStyle(p)
  return {
    panel: { rect: {l:Math.round(pr.l),t:Math.round(pr.t),w:Math.round(pr.w),h:Math.round(pr.h)}, z: pcs.zIndex, pos: pcs.position },
    pts,
    hijack: pts.filter(x => x.own !== 'PANEL').length,
    trig: trig.filter(x => x.txt && x.overlaps),
  }
})()`)
console.log('=== 面板 ===')
console.log('  rect/z:', JSON.stringify(diag.panel))
console.log('=== 九点采样 ===')
;(diag.pts || []).forEach((v, i) => console.log('  #' + (i + 1), v.x, v.y, '→', v.own))
console.log('HIJACK 计数:', diag.hijack)
console.log('=== 与面板矩形相交的 .tb-pop 触发按钮 ===')
;(diag.trig || []).forEach(t => console.log('  z=' + t.z, t.txt, JSON.stringify(t.rect)))

await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v678_export_overlay.png', {
  clip: { x: Math.max(0, diag.panel.rect.l - 30), y: Math.max(0, diag.panel.rect.t - 40), width: diag.panel.rect.w + 60, height: Math.min(900 - Math.max(0, diag.panel.rect.t - 40), diag.panel.rect.h + 80), scale: 2 }
})
console.log('SHOT: _v678_export_overlay.png')
await b.close()
