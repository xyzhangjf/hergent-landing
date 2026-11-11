/**
 * v592b 诊断：编辑网格为什么每行 31px（qty 单元格 31 / 输入框 20）
 * 逐列量 td 高度与最高子元素，定位撑高来源。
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
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)
  // 只读表行高
  log('只读表行高:', await page.eval(`(() => {
    const tr = document.querySelector('table.cross-tbl:not(.edit-tbl) tbody tr.data-row')
    return tr ? tr.getBoundingClientRect().height.toFixed(1) : 'n/a'
  })()`))
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('改单')&&x.offsetParent);if(b)b.click();return 1 })()`)
  await sleep(900)
  await page.eval(`(() => { const m=document.querySelector('.imp-modal,.modal,[role="dialog"]');if(!m)return 0;
    const b=[...m.querySelectorAll('button')].find(x=>/仍要|确定|进入|确认/.test(x.textContent||''));if(b)b.click();return 1 })()`)
  await sleep(1500)
  log('逐列高度:', await page.eval(`(() => {
    const tbl = document.querySelector('table.edit-tbl')
    const tr = [...tbl.querySelectorAll('tbody tr')].find(t => t.querySelector('td.qty-cell input'))
    if (!tr) return 'no row'
    return JSON.stringify({
      rowH: +tr.getBoundingClientRect().height.toFixed(1),
      cols: [...tr.children].slice(0, 12).map((td, i) => {
        const kids = [...td.children].map(k => ({ tag: k.tagName, cls: String(k.className).slice(0, 24), h: +k.getBoundingClientRect().height.toFixed(1) }))
        return { i, cls: String(td.className).slice(0, 22), h: +td.getBoundingClientRect().height.toFixed(1), pad: getComputedStyle(td).padding, kids: kids.slice(0, 2) }
      })
    })
  })()`))
} catch (e) {
  log('异常:', e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
