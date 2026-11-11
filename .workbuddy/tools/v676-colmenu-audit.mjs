/* v676：审计「本期预报」列设置面板 —— 查看态 / 改单态两份 UI 的结构与几何对比 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/'

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast')
await sleep(6000)

const GEO = `(() => { const m = document.querySelector('.col-menu'); if (!m) return null; const r = m.getBoundingClientRect();
  return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } })()`

// 1) 查看态
await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
await sleep(900)
const g1raw = await page.eval(GEO)
const g1 = typeof g1raw === 'string' ? JSON.parse(g1raw) : g1raw
console.log('view geo', JSON.stringify(g1))
if (g1) {
  await page.screenshot(OUT + '_v676_view_full.png')
  await page.screenshot(OUT + '_v676_view_menu.png', { clip: { x: g1.left - 12, y: g1.top - 12, width: g1.w + 24, height: g1.h + 24, scale: 2 } })
  console.log('shot view ok')
}

// 关掉
await page.eval(`(() => { const x = document.querySelector('.col-menu-x'); if (x) x.click(); return 1 })()`)
await sleep(400)

// 2) 找改单入口并进入
console.log('btn-scan:', await page.eval(`(() => {
  const bs = [...document.querySelectorAll('button')].map(b => (b.innerText||'').trim()).filter(Boolean)
  return JSON.stringify(bs.slice(0, 30))
})()`))

await page.close(); await b.close()
