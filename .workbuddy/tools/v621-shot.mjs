/** v621 截图：1600 / 1512 两档的页头 + 表格工具行（判断折行后的观感） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v621'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 2500)
log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 2500)
await page.raw.send('Page.reload', {})
await sleep(12000)

for (const w of [1600, 1512]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  await page.eval(`(() => { const t = document.querySelector('.toolbar'); if (t) t.scrollIntoView({block:'start'}); return 1 })()`)
  await sleep(500)
  await page.screenshot(OUT + '/A-' + w + '-top.png')
  // 悬停视图切换，截浮层
  await page.eval(`(() => { const w = document.querySelector('.view-seg-wrap'); if (!w) return 'no'; const b = w.getBoundingClientRect();
    window.__HOVER__ = { x: b.left + b.width/2, y: b.top + b.height/2 }; return JSON.stringify(window.__HOVER__) })()`)
  const hv = JSON.parse(await page.eval('(() => JSON.stringify(window.__HOVER__))()'))
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hv.x, y: hv.y, button: 'none' })
  await sleep(700)
  await page.screenshot(OUT + '/B-' + w + '-hover.png')
  log('shot', w, 'hover at', JSON.stringify(hv))
}
