/* v670b：改单态也有「永辉编码」列吗（loadEditGrid 是另一条数据路径，与查看态互不相干）
   ⚠️ 全程只读：进改单后只看表头与首屏，不保存、不提交。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', USER='mptestsp', PASS='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const JS_LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'
const JS_ENTER=`(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('改单')&&x.offsetParent!==null);if(!b)return 'no-btn';b.click();return 'clicked'})()`
const JS_CONFIRM=`(()=>{const b=document.querySelector('.ui-cd-danger')||[...document.querySelectorAll('.ui-cd-box button,.modal button,[role="dialog"] button')].find(x=>/仍要|确定|确认|进入/.test(x.textContent||''));if(!b)return 'none';if(b.disabled)return 'disabled';b.click();return 'ok'})()`
const JS_CHECK=`(()=>{const w=document.querySelector('.edit-grid-wrap');if(!w)return JSON.stringify({ok:false})
 const ths=[...w.querySelectorAll('thead th')].map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim())
 const iYh=ths.findIndex(x=>x.includes('永辉编码')), iPc=ths.findIndex(x=>x.includes('厂家编码'))
 const trs=[...w.querySelectorAll('tbody tr')].filter(x=>x.getBoundingClientRect().height>0)
 const vals=trs.slice(0,6).map(tr=>iYh<0?'?':(tr.children[iYh]?(tr.children[iYh].textContent||'').trim():'?'))
 return JSON.stringify({ok:true,iYh,iPc,vals,head:ths.slice(0,10)})})()`
const p=(n,c,d='')=>console.log(c?'PASS':'FAIL',n,d)
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); console.log('登录:',await pg.eval(JS_LOGIN(USER,PASS)))
  await pg.goto(BASE+'/#/forecast',1800); await pg.raw.send('Page.reload',{}); await sleep(11000)
  console.log('进改单:',await pg.eval(JS_ENTER)); await sleep(1500)
  console.log('确认:',await pg.eval(JS_CONFIRM)); await sleep(7000)
  const r=JSON.parse(await pg.eval(JS_CHECK))
  if(!r.ok){console.log('未进改单态');process.exit(1)}
  console.log('改单表头前 10:',JSON.stringify(r.head))
  p('E1 改单态有「永辉编码」列',r.iYh>=0,'列位='+r.iYh)
  p('E2 仍紧跟厂家编码',r.iYh>=0&&r.iYh===r.iPc+1,`厂家=${r.iPc} 永辉=${r.iYh}`)
  p('E3 首屏有值',r.vals.some(v=>/^\d{5,}$/.test(v||'')),JSON.stringify(r.vals))
  await b.close?.()
}
main().catch(e=>{console.error('异常:',e&&e.message);process.exit(1)})
