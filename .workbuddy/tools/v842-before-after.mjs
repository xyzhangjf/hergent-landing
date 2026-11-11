/**
 * v842 前后对比截图：线上现状（14px / 208 / 原生箭头）vs 改后（13px / 212 / 自绘箭头）。
 * 两态取自**同一页面同一次会话**，只有 .sel-period 的样式不同 —— 差异可归因。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v842/ba'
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
`
const jsOn = `(() => {
  let el = document.getElementById('__v842css')
  if (!el) { el = document.createElement('style'); el.id = '__v842css'; document.head.appendChild(el) }
  el.textContent = ${JSON.stringify(CSS)}
  return 1
})()`
const jsOff = `(() => { const el = document.getElementById('__v842css'); if (el) el.remove(); return 1 })()`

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
  await page.raw.send('Emulation.setDeviceMetricsOverride',
    { width: 1512, height: 900, deviceScaleFactor: 2, mobile: false })
  await sleep(700)

  for (const [tag, on] of [['before', false], ['after', true]]) {
    await page.eval(on ? jsOn : jsOff)
    await sleep(450)
    const info = JSON.parse(await page.eval(JS_INFO))
    console.log(tag, `w=${info.w} tbH=${info.tbH}`)
    if (!info.ok) continue
    await page.screenshot(`${OUT}/pill-${tag}.png`, {
      clip: { x: info.rect.x - 8, y: info.rect.y - 8, width: info.rect.w + 24, height: info.rect.h + 16, scale: 3 },
    })
    await page.screenshot(`${OUT}/bar-${tag}.png`, {
      clip: { x: info.rect.x - 8, y: info.rect.y - 8, width: 780, height: info.rect.h + 16, scale: 2 },
    })
  }
  console.log('输出:', OUT)
  process.exit(0)
}
main()
