/**
 * v592e：验证「输入框纵向撑满单元格」的可行写法
 *   在真机上试 3 种写法，看 Chrome 把 input 高度解析成多少（单元格 31px）
 *   H1 height:100%
 *   H2 position:absolute;inset:0（配套 td 需要固定高度来源）
 *   H3 min-height:100%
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
  + 'localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'

const M = `(() => {
  const tbl = document.querySelector('table.edit-tbl')
  const tr = tbl ? [...tbl.querySelectorAll('tbody tr')].find(t => t.querySelector('td.qty-cell input')) : null
  if (!tr) return JSON.stringify({ ok: false })
  const td = tr.querySelector('td.qty-cell'), inp = td.querySelector('input')
  const t = td.getBoundingClientRect(), i = inp.getBoundingClientRect()
  return JSON.stringify({ ok: true, rowH: +tr.getBoundingClientRect().height.toFixed(1),
    cellH: +t.height.toFixed(1), inpH: +i.height.toFixed(1),
    dh: +(t.height - i.height).toFixed(1), dTop: +(i.top - t.top).toFixed(1) })
})()`

const TRY = (css) => `(() => {
  let s = document.getElementById('exp'); if (s) s.remove()
  s = document.createElement('style'); s.id = 'exp'; s.textContent = ${JSON.stringify(css)}
  document.head.appendChild(s); return 1
})()`

let browser
const log = (...a) => console.log(...a)
try {
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3500)
  await page.eval(JS_LOGIN(USER, PASS))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('改单')&&x.offsetParent);if(b)b.click();return 1 })()`)
  await sleep(900)
  await page.eval(`(() => { const m=document.querySelector('.imp-modal,.modal,[role="dialog"]');if(!m)return 0;
    const b=[...m.querySelectorAll('button')].find(x=>/仍要|确定|进入|确认/.test(x.textContent||''));if(b)b.click();return 1 })()`)
  await sleep(1500)

  log('基线        :', await page.eval(M))
  await page.eval(TRY('.edit-tbl td > .cell-input{height:100% !important}'))
  await sleep(300); log('H1 height:100%:', await page.eval(M))
  await page.eval(TRY('.edit-tbl td > .cell-input{min-height:100% !important}'))
  await sleep(300); log('H3 min-height :', await page.eval(M))
  await page.eval(TRY('.edit-tbl td > .cell-input{position:absolute;inset:0;height:auto !important}'))
  await sleep(300); log('H2 absolute   :', await page.eval(M))
} catch (e) {
  log('异常:', e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
