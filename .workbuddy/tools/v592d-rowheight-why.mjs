/**
 * v592d 诊断：验证「31px 行高」是否与 v592 的样式改动有关
 *   T1 现状行高
 *   T2 运行时还原 v591 旧样式（1px 边框 + 白底 + 无负 margin）⇒ 行高是否仍 31
 *   T3 把所有 td 的 line-height 归零 ⇒ 行高是否掉到 20（判定是否为行盒撑高）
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

const ROW = `(() => {
  const tbl = document.querySelector('table.edit-tbl')
  const tr = tbl ? [...tbl.querySelectorAll('tbody tr')].find(t => t.querySelector('td.qty-cell input')) : null
  if (!tr) return JSON.stringify({ ok: false })
  const td = tr.querySelector('td.qty-cell'), inp = td.querySelector('input')
  return JSON.stringify({
    ok: true, rowH: +tr.getBoundingClientRect().height.toFixed(1),
    tdBorder: getComputedStyle(td).borderTopWidth,
    inpBorder: getComputedStyle(inp).borderTopWidth,
    inpDisplay: getComputedStyle(inp).display,
    tdLineHeight: getComputedStyle(td).lineHeight,
    inpRectH: +inp.getBoundingClientRect().height.toFixed(1)
  })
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

  log('T1 现状:', await page.eval(ROW))

  // T2 还原 v591 旧样式
  await page.eval(`(() => {
    const s = document.createElement('style'); s.id = 'old-cell'
    s.textContent = '.cross-tbl .cell-input{height:20px;padding:0 6px;margin:0;width:100%!important;'
      + 'border:1px solid var(--bd)!important;border-radius:4px!important;background:#fff!important;display:block}'
    document.head.appendChild(s); return 1
  })()`)
  await sleep(300)
  log('T2 还原旧样式:', await page.eval(ROW))

  // T3 归零行高
  await page.eval(`(() => {
    document.getElementById('old-cell') && document.getElementById('old-cell').remove()
    const s = document.createElement('style'); s.id = 'lh0'
    s.textContent = '.edit-tbl tbody td{line-height:0!important}'
    document.head.appendChild(s); return 1
  })()`)
  await sleep(300)
  log('T3 td 行高归零:', await page.eval(ROW))
} catch (e) {
  log('异常:', e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
