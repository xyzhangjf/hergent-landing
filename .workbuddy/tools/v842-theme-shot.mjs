/**
 * v842 深色模式目视检查：`appearance:none` 后自绘箭头在深色底上是否还看得见。
 * 只截图，不做断言 —— 颜色是否「够看」由人看图判断。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v842'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const ARROW = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' "
  + "viewBox='0 0 24 24' fill='none' stroke='%238a8a92' stroke-width='2.2' stroke-linecap='round' "
  + "stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")"
const CSS = `select.sel-period{max-width:212px!important;padding:0 20px 0 6px!important;
  -webkit-appearance:none!important;appearance:none!important;
  background-image:${ARROW}!important;background-repeat:no-repeat!important;
  background-position:right 4px center!important;}`

const JS_APPLY = (dark) => `(() => {
  let s = document.getElementById('__v842css')
  if (!s) { s = document.createElement('style'); s.id = '__v842css'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(CSS)}
  document.documentElement.classList.remove('light', 'dark')
  document.documentElement.classList.add(${JSON.stringify(dark ? 'dark' : 'light')})
  const el = document.querySelector('select.sel-period')
  const cs = getComputedStyle(el)
  return JSON.stringify({ theme: document.documentElement.className, bg: cs.backgroundColor,
    color: cs.color, selW: +el.getBoundingClientRect().width.toFixed(1) })
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  await page.eval(JS_LOGIN(USER, PASS))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
  await sleep(600)

  for (const dark of [false, true]) {
    console.log(dark ? '深色' : '浅色', await page.eval(JS_APPLY(dark)))
    await sleep(400)
    await page.screenshot(OUT + (dark ? '/v842-theme-dark.png' : '/v842-theme-light.png'))
  }
  console.log('截图:', OUT)
  process.exit(0)
}
main()
