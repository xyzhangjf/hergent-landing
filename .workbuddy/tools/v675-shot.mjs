import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { writeFileSync } from 'node:fs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
async function shot(pg, p){ const r=await pg.raw.send('Page.captureScreenshot',{format:'png'}); const d=r.data||(r.result&&r.result.data); writeFileSync(p, Buffer.from(d,'base64')) }
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)
  for (const [kw,name] of [['友芝友益生菌红枣','v675-one'],['每','v675-few']]) {
    await pg.eval(`(() => { const i=document.querySelector('.pa-kw'); i.value=${JSON.stringify(kw)}; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
    await sleep(2400)
    await shot(pg, '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tmp/'+name+'.png')
  }
  console.log('ok')
  await b.close?.()
}
main().catch(e=>{console.error(e);process.exit(1)})
