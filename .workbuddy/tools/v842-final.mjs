/**
 * v842 最终验收：把**构建产物里真实的 CSS 值**注入线上页面，五档逐张截图。
 *
 * 为什么注入而不是直接部署：上线要老板点头。注入用的规则与 dist 里 Forecast-*.css
 * 的 .sel-period 逐字一致（build 后核对过），所以线上所见 = 上线后所见。
 *
 * 判据只有一条，且只能靠人眼：截图里期次名是否以「到货」结尾。数值推导 v842 已经翻车两次，
 * 不再作为判据（见 Forecast.vue 里 .sel-period 的注释）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v842/final'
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

const CSS = `
select.sel-period{max-width:212px!important;font-size:13px!important;
  padding:0 20px 0 6px!important;-webkit-appearance:none!important;appearance:none!important;
  background-image:${ARROW}!important;background-repeat:no-repeat!important;
  background-position:right 4px center!important}
@media(max-width:1459px){select.sel-period{max-width:212px!important}}
@media(max-width:1369px){select.sel-period{max-width:160px!important}}
`
const jsSet = `(() => {
  let el = document.getElementById('__v842css')
  if (!el) { el = document.createElement('style'); el.id = '__v842css'; document.head.appendChild(el) }
  el.textContent = ${JSON.stringify(CSS)}
  return 1
})()`

const JS_INFO = `(() => {
  const s = document.querySelector('select.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const r = s.getBoundingClientRect()
  const tb = document.querySelector('.card.toolbar').getBoundingClientRect()
  return JSON.stringify({ ok: true, w: +r.width.toFixed(1), tbH: +tb.height.toFixed(1),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } })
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

  for (const vw of [1600, 1512, 1440, 1366, 1280]) {
    await page.raw.send('Emulation.setDeviceMetricsOverride',
      { width: vw, height: 900, deviceScaleFactor: 2, mobile: false })
    await sleep(700)
    await page.eval(jsSet)
    await sleep(350)
    const info = JSON.parse(await page.eval(JS_INFO))
    console.log(`vw=${vw} selW=${info.w} tbH=${info.tbH}`)
    if (!info.ok) continue
    await page.screenshot(`${OUT}/pill-${vw}.png`, {
      clip: { x: info.rect.x - 8, y: info.rect.y - 8, width: info.rect.w + 24, height: info.rect.h + 16, scale: 2 },
    })
    // 工具栏整条也留一张，用来确认没折行、没挤掉别的控件
    await page.screenshot(`${OUT}/toolbar-${vw}.png`, {
      clip: { x: 0, y: Math.max(0, info.rect.y - 40), width: vw, height: 120, scale: 1 },
    })
  }

  // 深色
  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
  await sleep(400)
  await page.eval(jsSet)
  await page.eval(`(() => { document.documentElement.classList.remove('light'); document.documentElement.classList.add('dark'); return 1 })()`)
  await sleep(400)
  const d = JSON.parse(await page.eval(JS_INFO))
  if (d.ok) {
    await page.screenshot(`${OUT}/pill-dark.png`, {
      clip: { x: d.rect.x - 8, y: d.rect.y - 8, width: d.rect.w + 24, height: d.rect.h + 16, scale: 2 },
    })
  }
  console.log('输出:', OUT)
  process.exit(0)
}
main()
