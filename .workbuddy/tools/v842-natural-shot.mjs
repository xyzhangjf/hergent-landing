/**
 * v842 真相探针：期次胶囊到底是「够装」还是「仍被裁」。
 *
 * 前两次都判错了，原因不同，都记下来：
 *   ① innerW >= textW —— 只算 padding，漏掉浏览器给 select 的内部预留 ⇒ 假绿；
 *   ② max-width:none 量自然宽 —— 内联普通声明压不过样式表 !important ⇒ 量到的是被裁后的值 ⇒ 假绿。
 * 这次换**不依赖任何推导**的判据：
 *   A. `select.scrollWidth > select.clientWidth` ⇒ 内容溢出了（原生控件也会报）；
 *   B. 同一元素在「不设上限」与「设上限」两种状态下**逐像素截图对比** —— 像素不同就是被裁了。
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

const baseCss = (mw) => `
select.sel-period{
  max-width:${mw}!important;padding:0 20px 0 6px!important;
  -webkit-appearance:none!important;appearance:none!important;
  background-image:${ARROW}!important;background-repeat:no-repeat!important;
  background-position:right 4px center!important;
}`

const jsSet = (css) => `(() => {
  let s = document.getElementById('__v842css')
  if (!s) { s = document.createElement('style'); s.id = '__v842css'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(css)}
  return 1
})()`

const JS_INFO = `(() => {
  const s = document.querySelector('select.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const r = s.getBoundingClientRect()
  const cs = getComputedStyle(s)
  return JSON.stringify({
    ok: true, selW: +r.width.toFixed(1), clientW: s.clientWidth, scrollW: s.scrollWidth,
    padL: cs.paddingLeft, padR: cs.paddingRight, maxW: cs.maxWidth,
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
  })
})()`

async function shotOf(page, rect, file) {
  await page.screenshot(file, {
    clip: { x: rect.x - 6, y: rect.y - 6, width: rect.w + 16, height: rect.h + 12, scale: 2 },
  })
}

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
  await sleep(700)

  for (const mw of ['212px', 'none', '260px', '160px']) {
    await page.eval(jsSet(baseCss(mw)))
    await sleep(500)
    const info = JSON.parse(await page.eval(JS_INFO))
    console.log(`maxW=${mw}`, JSON.stringify(info))
    if (info.ok) await shotOf(page, info.rect, `${OUT}/v842-mw-${String(mw).replace('px', '')}.png`)
  }
  console.log('截图目录:', OUT)
  process.exit(0)
}
main()
