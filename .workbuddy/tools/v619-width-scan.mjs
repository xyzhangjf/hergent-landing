/**
 * v619 调参（只读）：在各视口下二分/扫描，找「工具栏不折行」时期次胶囊能取的最大宽度。
 * 不写库、不改文件，只临时改元素内联 maxWidth。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_SET = (w) => `(() => {
  const s = document.querySelector('.sel-period'); if (!s) return 'no-select'
  s.style.maxWidth = ${JSON.stringify(w + 'px')}
  const tb = document.querySelector('.card.toolbar').getBoundingClientRect()
  return JSON.stringify({ selW: +s.getBoundingClientRect().width.toFixed(1), tbH: +tb.height.toFixed(1) })
})()`

const JS_RESET = `(() => { const s = document.querySelector('.sel-period'); if (s) s.style.maxWidth = ''; return 1 })()`

const browser = await launch({})
const page = await browser.newPage()
await page.enable()
await page.goto(BASE, 3000)
console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 1800)
await page.raw.send('Page.reload', {})
await sleep(9000)

for (const w of [1440, 1366, 1512, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: w, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
  await page.eval(JS_RESET)
  await sleep(200)
  const out = []
  for (const mw of [208, 200, 192, 186, 180, 176, 168, 160, 150, 126]) {
    const r = JSON.parse(await page.eval(JS_SET(mw)))
    out.push(`${mw}:${r.tbH > 72 ? '折行' : '单行'}(sel${r.selW})`)
    if (r.tbH <= 72 && mw <= 176) break
  }
  console.log(`vw=${w}  ` + out.join('  '))
  await page.eval(JS_RESET)
}
process.exit(0)
