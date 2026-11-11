/* v676b：改单态列设置面板截图 + 两份结构对比 */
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

// 进改单态
console.log('enter edit:', await page.eval(`(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.innerText||'').trim() === '改单')
  if (!b) return 'no-btn'
  b.click(); return 'clicked'
})()`))
await sleep(3000)

console.log('gear count:', await page.eval(`document.querySelectorAll('.col-cfg.gear').length`))
console.log('open:', await page.eval(`(() => {
  const tbl = document.querySelector('.edit-tbl')
  const g = tbl ? tbl.querySelector('.col-cfg.gear') : null
  if (!g) return 'no-gear'
  g.click(); return 'ok'
})()`))
await sleep(900)

const GEO = `(() => { const m = document.querySelector('.col-menu'); if (!m) return null; const r = m.getBoundingClientRect();
  return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), cls: m.className } })()`
const g = await page.eval(GEO)
console.log('edit geo', JSON.stringify(g))
if (g) {
  await page.screenshot(OUT + '_v676_edit_menu.png', { clip: { x: g.left - 12, y: g.top - 12, width: g.w + 24, height: g.h + 24, scale: 2 } })
  console.log('shot edit ok')
  // 面板内部块与列表 flex 情况
  console.log(await page.eval(`(() => {
    const m = document.querySelector('.col-menu')
    const ul = m.querySelector('.col-menu-list')
    const cs = getComputedStyle(ul)
    return JSON.stringify({
      panelScrollH: m.scrollHeight, panelClientH: m.clientHeight,
      ulFlex: cs.flex, ulOverflow: cs.overflowY, ulH: Math.round(ul.getBoundingClientRect().height),
      ulScrollH: ul.scrollHeight,
      blocks: [...m.children].map(e => ({ cls: e.className, h: Math.round(e.getBoundingClientRect().height), pad: getComputedStyle(e).padding })),
    })
  })()`))
}

// 看列表项数 & 面板是否被裁
console.log('li count:', await page.eval(`document.querySelectorAll('.col-menu-list li').length`))

await b.close()
