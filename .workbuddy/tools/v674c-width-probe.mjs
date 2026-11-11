/* v674c：加第 16 列后量真实几何 —— 表格是否横向溢出、下单日列实际宽度、长文案是否被截 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:!!d.token})})'
const JS_GEO = `(() => {
  const wrap = document.querySelector('.table-wrap')
  const tbl = document.querySelector('table.tbl')
  const heads = Array.from(document.querySelectorAll('thead th'))
  const idx = heads.map(h => h.textContent.trim()).indexOf('下单日')
  const th = heads[idx]
  const cells = Array.from(document.querySelectorAll('tbody td.pa-od-cell'))
  const span = cells[0] ? cells[0].firstElementChild : null
  return JSON.stringify({
    wrapW: wrap ? wrap.clientWidth : null,
    wrapScrollW: wrap ? wrap.scrollWidth : null,
    tblW: tbl ? tbl.getBoundingClientRect().width : null,
    overflow: wrap ? wrap.scrollWidth - wrap.clientWidth : null,
    odThW: th ? Math.round(th.getBoundingClientRect().width) : null,
    firstCellW: cells[0] ? Math.round(cells[0].getBoundingClientRect().width) : null,
    spanW: span ? Math.round(span.getBoundingClientRect().width) : null,
    spanScrollW: span ? span.scrollWidth : null,
    clipped: span ? span.scrollWidth > span.clientWidth + 1 : null,
    rowH: cells[0] ? +cells[0].getBoundingClientRect().height.toFixed(1) : null,
    thCount: heads.length,
  })
})()`
async function main () {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '#/archive/products', 1500)
  await pg.raw.send('Page.reload', {}); await sleep(11000)
  console.log('1440 宽:', await pg.eval(JS_GEO))
  /* 定向：搜一个「每月清单」长文案的品，量是否被二次截断（文案本身带 …，不能再被 CSS 截） */
  await pg.eval(`(() => { const i = document.querySelector('.pa-kw'); if (!i) return 'x'
    i.value = '友芝友益生菌红枣'; i.dispatchEvent(new Event('input', { bubbles: true })); return 'ok' })()`)
  await sleep(2200)
  console.log('长文案行:', await pg.eval(`(() => {
    const heads = Array.from(document.querySelectorAll('thead th')).map(h => h.textContent.trim())
    const od = heads.indexOf('下单日'), cyc = heads.indexOf('到货周期')
    const tr = document.querySelector('tbody tr'); if (!tr) return 'no-row'
    const td = tr.children[od], sp = td.firstElementChild
    return JSON.stringify({
      text: td.textContent.trim(),
      spanW: Math.round(sp.getBoundingClientRect().width),
      spanScrollW: sp.scrollWidth,
      clipped: sp.scrollWidth > sp.clientWidth + 1,
      odColW: Math.round(td.getBoundingClientRect().width),
      cycColW: tr.children[cyc] ? Math.round(tr.children[cyc].getBoundingClientRect().width) : null,
      rowH: +tr.getBoundingClientRect().height.toFixed(1),
    })
  })()`))
  // 换窄屏再量（1280）
  await pg.raw.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  console.log('1280 宽:', await pg.eval(JS_GEO))
  await pg.raw.send('Emulation.clearDeviceMetricsOverride', {})
  await b.close?.()
}
main().catch(e => { console.error('异常:', e); process.exit(1) })
