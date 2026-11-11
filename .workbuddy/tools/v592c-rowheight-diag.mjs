/**
 * v592c 诊断（续）：编辑网格行高 31 的真实来源
 *   逐 td 全量扫（不止前 12 列），并打印 tr 的计算样式与所有 h>20 的后代。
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
  log(await page.eval(`(() => {
    const tbl = document.querySelector('table.edit-tbl')
    const tr = [...tbl.querySelectorAll('tbody tr')].find(t => t.querySelector('td.qty-cell input'))
    if (!tr) return 'no row'
    const out = { rowH: +tr.getBoundingClientRect().height.toFixed(1), trStyle: (() => { const s = getComputedStyle(tr); return { height: s.height, lineHeight: s.lineHeight } })(), tds: [] }
    ;[...tr.children].forEach((td, i) => out.tds.push({ i, cls: String(td.className).slice(0, 20), h: +td.getBoundingClientRect().height.toFixed(1), childCount: td.childElementCount }))
    // 找出任何高度 > 20 的后代
    const tall = []
    tr.querySelectorAll('*').forEach(el => {
      const h = el.getBoundingClientRect().height
      if (h > 20.5) tall.push({ tag: el.tagName, cls: String(el.className).slice(0, 26), h: +h.toFixed(1) })
    })
    out.tall = tall.slice(0, 8)
    return JSON.stringify(out)
  })()`))
  log('表格样式:', await page.eval(`(() => {
    const t = document.querySelector('table.edit-tbl')
    const s = getComputedStyle(t)
    return JSON.stringify({ borderCollapse: s.borderCollapse, tableLayout: s.tableLayout })
  })()`))
} catch (e) {
  log('异常:', e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
