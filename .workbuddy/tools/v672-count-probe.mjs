/* v672：核对「清单 imported_products」与「页面行 rows」的差额在哪 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', USER='mptestsp', PASS='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const JS_LOGIN=(u,pw)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(pw)+'})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'
const JS_API = `fetch('/api/forecast-submissions/summary?period_id=40',{headers:{'Authorization':'Bearer '+(localStorage.getItem('hergent_v2_token')||'')}})
 .then(r=>r.json()).then(d=>{
  const ip=d.imported_products||[], rows=d.rows||[]
  const ids=new Set(rows.map(r=>r.product_id))
  const miss=ip.filter(x=>!ids.has(x.product_id)).map(x=>String(x.product_code||'')+' '+String(x.product_name||x.name||'').slice(0,26))
  return JSON.stringify({ok:true, imported:ip.length, rows:rows.length, uniqRows:new Set(rows.map(r=>r.product_id)).size,
    missCount:miss.length, miss:miss.slice(0,20),
    ipKeys:Object.keys(ip[0]||{}), rowKeys:Object.keys(rows[0]||{}),
    units:(d.unit_names||d.units||null)})
 }).catch(e=>JSON.stringify({ok:false,err:String(e)}))`
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); console.log('登录:',await pg.eval(JS_LOGIN(USER,PASS)))
  await pg.goto(BASE+'/#/forecast',1800); await pg.raw.send('Page.reload',{}); await sleep(11000)
  console.log('构建号:', await pg.eval(`(() => document.documentElement.dataset.build||'?')()`))
  const a=JSON.parse(await pg.eval(JS_API))
  console.log(JSON.stringify(a,null,1))
  await b.close?.()
}
main().catch(e=>{console.error('异常:',e&&e.message);process.exit(1)})
