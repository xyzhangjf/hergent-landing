/**
 * v842 组合实验：找出「期次名能整句显示」且视觉不降级的组合。
 *
 * 已知事实（实测，别再推一遍）：
 *   · 期次名「11月12日报单 · 11月16日到货」14px 下文字宽 179.17px；
 *   · `appearance:none` **不能**把 Chrome 给 select 的内部预留（约 15-17px）真正还回来 ——
 *     max-width 设到 260 甚至 none，框宽仍是 208，且末尾「货」照样被裁；
 *   · 1512 档工具栏「不折行上限」实测 212px（216 折），所以纯加宽走不通。
 * 本脚本按组合逐个截图，供人眼比对；不做自动判定。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v842/exp'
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

const combos = [
  { id: 'a-14px-pad20-6-mw212', fs: '14px', pad: '0 20px 0 6px', mw: '212px' },
  { id: 'b-13px-pad20-6-mw212', fs: '13px', pad: '0 20px 0 6px', mw: '212px' },
  { id: 'c-14px-pad14-4-mw212', fs: '14px', pad: '0 14px 0 4px', mw: '212px' },
  { id: 'd-13px-pad14-4-mw208', fs: '13px', pad: '0 14px 0 4px', mw: '208px' },
  { id: 'e-13px-pad18-4-mw208', fs: '13px', pad: '0 18px 0 4px', mw: '208px' },
]

const css = (c) => `
select.sel-period{
  max-width:${c.mw}!important;padding:${c.pad}!important;font-size:${c.fs}!important;
  -webkit-appearance:none!important;appearance:none!important;
  background-image:${ARROW}!important;background-repeat:no-repeat!important;
  background-position:right 3px center!important;
}`

const jsSet = (s) => `(() => {
  let el = document.getElementById('__v842css')
  if (!el) { el = document.createElement('style'); el.id = '__v842css'; document.head.appendChild(el) }
  el.textContent = ${JSON.stringify(s)}
  return 1
})()`

const JS_INFO = `(() => {
  const s = document.querySelector('select.sel-period')
  if (!s) return JSON.stringify({ ok: false })
  const r = s.getBoundingClientRect()
  return JSON.stringify({ ok: true, w: +r.width.toFixed(1),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    tbH: +document.querySelector('.card.toolbar').getBoundingClientRect().height.toFixed(1) })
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

  for (const c of combos) {
    await page.eval(jsSet(css(c)))
    await sleep(450)
    const info = JSON.parse(await page.eval(JS_INFO))
    console.log(c.id, `w=${info.w} tbH=${info.tbH}`)
    if (info.ok) {
      await page.screenshot(`${OUT}/${c.id}.png`, {
        clip: { x: info.rect.x - 6, y: info.rect.y - 6, width: info.rect.w + 16, height: info.rect.h + 12, scale: 2 },
      })
    }
  }
  console.log('输出:', OUT)
  process.exit(0)
}
main()
