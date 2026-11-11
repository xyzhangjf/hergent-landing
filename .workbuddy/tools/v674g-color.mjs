/* v674g：底部提示三种态的颜色语义 —— 引导/无变化=灰，将修改/填错=橙 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const NOTE=`(() => { const n=document.querySelector('.pa-modal.pa-ord .pa-ft-note'); if(!n) return 'no-note'
  return JSON.stringify({ t: n.textContent.trim(), c: getComputedStyle(n).color, calm: n.classList.contains('calm') }) })()`
const PICK=(t)=>`(() => { const r=Array.from(document.querySelectorAll('.pa-modal.pa-ord .ord-mode')).find(x=>x.textContent.trim()===${JSON.stringify(t)}); if(!r) return 'no'; r.querySelector('input').click(); return 'ok' })()`
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)
  await pg.eval(`(() => { const sp=document.querySelector('td.pa-od-cell .pa-od-none'); (sp||document.querySelector('td.pa-od-cell .pa-od-val')).click(); return 'ok' })()`)
  await sleep(800)
  console.log('① 未选规则（引导）:', await pg.eval(NOTE))
  await pg.eval(PICK('双号')); await sleep(500)
  console.log('② 将修改:', await pg.eval(NOTE))
  await pg.eval(PICK('每月几号')); await sleep(600)
  await pg.eval(`(() => { const i=document.querySelector('.pa-ord-month'); i.value='3、99'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
  await sleep(600)
  console.log('③ 填错(99):', await pg.eval(NOTE))
  await b.close?.()
}
main().catch(e=>{console.error(e);process.exit(1)})
