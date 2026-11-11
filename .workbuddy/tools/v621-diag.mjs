/** v621 诊断：工具栏 / 表格工具行每行的「已占 vs 可用」，精确到 px，用来决定要不要收窄 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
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

const JS = `(() => {
  const W = el => Math.round(el.getBoundingClientRect().width * 10) / 10
  function detail(sel, label) {
    const el = document.querySelector(sel); if (!el) return label + ': none'
    const cs = getComputedStyle(el)
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    const outline = []
    const tops = {}
    let sum = 0
    Array.from(el.children).filter(k => getComputedStyle(k).display !== 'none').forEach(k => {
      const w = W(k), top = Math.round(k.getBoundingClientRect().top)
      tops[top] = (tops[top] || 0) + w + (parseFloat(cs.columnGap) || 0)
      sum += w + (parseFloat(cs.columnGap) || 0)
      outline.push(String(k.className || k.tagName).slice(0, 22) + ':' + w + '@' + top)
    })
    const rows = Object.keys(tops).length
    return label + ' h=' + Math.round(el.getBoundingClientRect().height) + ' avail=' + Math.round(avail)
      + ' rows=' + rows + ' totalWithGaps=' + Math.round(sum) + ' overflow=' + Math.round(sum - avail)
      + '\\n    ' + outline.join(' | ')
  }
  return [detail('.toolbar', 'TOOLBAR'), detail('.grid-area .grid-ctl-row', 'GRIDCTL')].join('\\n  ')
})()`

const page = await (await launch({})).newPage()
await page.enable()
await page.goto(BASE, 2500)
log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
await page.goto(BASE + '/#/forecast', 2500)
await page.raw.send('Page.reload', {})
await sleep(12000)

for (const w of [1600, 1512, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(800)
  log('===== vw', w)
  log('  ' + await page.eval(JS))
}
