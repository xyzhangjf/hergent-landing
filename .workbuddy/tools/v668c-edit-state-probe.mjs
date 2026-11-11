/* v668c：改单态也验一遍（同一个面板 / 同一个 cfRowVal，但行来自 loadEditGrid）
   ⚠️ 全程只读：进改单态后不保存、不提交，只点漏斗看值清单，最后离开页面。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u,p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'
const JS_ENTER = `(() => { const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('改单')&&x.offsetParent!==null); if(!b) return 'no-btn'; b.click(); return 'clicked' })()`
const JS_CONFIRM = `(() => { const b=document.querySelector('.ui-cd-danger')||[...document.querySelectorAll('.ui-cd-box button,.modal button,[role="dialog"] button')].find(x=>/仍要|确定|确认|进入/.test(x.textContent||'')); if(!b) return 'none'; if(b.disabled) return 'disabled'; b.click(); return 'ok' })()`
const JS_EDIT_READY = `(() => JSON.stringify({ ok: !!document.querySelector('.edit-grid-wrap'), rows: document.querySelectorAll('.edit-grid-wrap tbody tr').length }))()`
const JS_OPEN = `(() => { const th=[...document.querySelectorAll('.edit-grid-wrap thead th')].find(x=>(x.textContent||'').includes('厂家编码')); if(!th) return 'no-th'; const b=th.querySelector('.th-funnel'); if(!b) return 'no-funnel'; b.click(); return 'clicked' })()`
const JS_PANEL = `(() => { const p=document.querySelector('.ctx-menu.ctx-fx-menu'); if(!p) return JSON.stringify({ok:false}); const items=[...p.querySelectorAll('.ctx-fx-list .ctx-uniq-item')].map(l=>((l.querySelector('.ctx-uniq-val')||{}).textContent||'').trim()); return JSON.stringify({ok:true,n:items.length,first:items.slice(0,4),cnt:((p.querySelector('.ctx-fx-cnt')||{}).textContent||'').trim()}) })()`
const p = (n,c,d='') => console.log(c?'PASS':'FAIL', n, d)
async function main(){
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000); console.log('登录:', await pg.eval(JS_LOGIN(USER,PASS)))
  await pg.goto(BASE+'/#/forecast', 1800); await pg.raw.send('Page.reload',{}); await sleep(9000)
  console.log('构建号:', await pg.eval(`(() => document.documentElement.dataset.build||'?')()`))
  console.log('进改单:', await pg.eval(JS_ENTER)); await sleep(1500)
  console.log('确认:', await pg.eval(JS_CONFIRM)); await sleep(6000)
  const r = JSON.parse(await pg.eval(JS_EDIT_READY)); console.log('改单网格:', JSON.stringify(r))
  const op = await pg.eval(JS_OPEN); await sleep(700)
  const pn = JSON.parse(await pg.eval(JS_PANEL)); console.log('面板:', JSON.stringify(pn).slice(0,300))
  p('E1 改单态打开面板', op==='clicked', op)
  p('E2 值清单是真实编码（不是只剩（空白））', pn.ok && pn.n>1 && pn.first.every(v=>/^\d{6,}$/.test(v)), `n=${pn.n} cnt=${pn.cnt}`)
  await pg.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v668/E1-改单态面板.png')
  await b.close?.()
}
main().catch(e=>{console.error('异常:',e&&e.message);process.exit(1)})
