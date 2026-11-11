/* v678b：遮挡带逐格扫描。九点采样会跳过 32px 高的一条带（v678a 就是这么漏的）。
   这里对面板矩形做**逐 10px 纵向扫描**，把每个 y 上的命中分布打出来，
   并对每个与面板相交的 .tb-pop 触发按钮做「按钮中心点 elementFromPoint」判定。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = process.env.HG_BASE || 'https://hergent.cn'
const U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/'); await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast'); await sleep(11000)
console.log('BUILD:', await page.eval('window.__HG_BUILD__'))

async function mouseClick (x, y) {
  const s = page.raw
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

const ex = await page.eval(`(() => { const b=[...document.querySelectorAll('button')].filter(x=>/导出/.test(x.textContent||''))[0]; if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)} })()`)
await mouseClick(ex.x, ex.y)
await sleep(900)

const out = await page.eval(`(() => {
  const p = document.querySelector('.tb-pop-panel'); if (!p) return { err:'no-panel' }
  const r = p.getBoundingClientRect()
  const name = (el) => { if (!el) return 'null'; if (p.contains(el)) return 'PANEL';
    const t = el.closest && el.closest('.tb-pop'); if (t) return 'TRIGGER:' + ((t.querySelector('button')||{}).textContent||'').trim().slice(0,8);
    return (el.className||el.tagName||'').toString().split(' ')[0] }
  /* 逐 10px 扫描 x=面板中线 */
  const cx = Math.round(r.left + r.width * 0.5)
  const rows = []
  for (let y = Math.round(r.top) + 4; y < Math.round(r.bottom); y += 10) rows.push({ y, hit: name(document.elementFromPoint(cx, y)) })
  /* 相交的触发按钮中心点 */
  const trig = [...document.querySelectorAll('.tb-pop')].map(t => {
    const rr = t.getBoundingClientRect()
    const btn = t.querySelector('button')
    const inter = !(rr.right < r.left || rr.left > r.right || rr.bottom < r.top || rr.top > r.bottom)
    if (!inter) return null
    const mx = Math.round(rr.left + rr.width/2), my = Math.round(rr.top + rr.height/2)
    return { txt: (btn.textContent||'').trim().slice(0,10), z: getComputedStyle(t).zIndex,
             center: {x:mx,y:my}, centerHit: name(document.elementFromPoint(mx, my)),
             band: [Math.round(rr.top), Math.round(rr.bottom)] }
  }).filter(Boolean)
  return { panel: {l:Math.round(r.left),t:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),z:getComputedStyle(p).zIndex}, rows, trig }
})()`)
console.log('panel:', JSON.stringify(out.panel))
const bad = out.rows.filter(x => x.hit !== 'PANEL')
console.log('扫描行数:', out.rows.length, '/ 非面板命中:', bad.length)
if (bad.length) {
  /* 压缩成区间 */
  let s = bad[0].y, prev = bad[0].y, hit0 = bad[0].hit
  const segs = []
  for (const r of bad.slice(1)) { if (r.y - prev > 10 || r.hit !== hit0) { segs.push([s, prev, hit0]); s = r.y; hit0 = r.hit } prev = r.y }
  segs.push([s, prev, hit0])
  segs.forEach(s => console.log('  遮挡带 y ' + s[0] + '–' + s[1] + ' → ' + s[2]))
}
console.log('=== 与面板相交的触发按钮 ===')
out.trig.forEach(t => console.log('  z=' + t.z, t.txt.padEnd(6), 'band y' + t.band[0] + '–' + t.band[1], '中心命中:', t.centerHit))
await b.close()
