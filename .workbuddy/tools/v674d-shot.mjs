/* v674d：自查视觉（列 + 弹层排版）—— 截图只是为了自己看，不是交付物 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { writeFileSync } from 'node:fs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
async function shot(pg, path){
  const r = await pg.raw.send('Page.captureScreenshot', { format:'png', captureBeyondViewport:false })
  const d = (r && r.data) || (r && r.result && r.result.data)
  if (!d) throw new Error('截图无数据: ' + JSON.stringify(r).slice(0, 200))
  writeFileSync(path, Buffer.from(d, 'base64'))
}
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)
  // 搜一个已配规则的品，让列里有长文案可看
  await pg.eval(`(() => { const i=document.querySelector('.pa-kw'); i.value='友芝友益生菌红枣'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
  await sleep(2000)
  await shot(pg, '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tmp/v674-archive.png')
  // 打开弹层
  await pg.eval(`(() => { const sp=document.querySelector('td.pa-od-cell .pa-od-val, td.pa-od-cell .pa-od-none'); if(sp) sp.click(); return 'ok' })()`)
  await sleep(900)
  await shot(pg, '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tmp/v674-modal.png')
  // 切到「每月几号」看输入框态
  await pg.eval(`(() => { const r=Array.from(document.querySelectorAll('.pa-modal.pa-ord .ord-mode')).find(x=>x.textContent.trim()==='每月几号'); if(r) r.querySelector('input').click(); return 'ok' })()`)
  await sleep(700)
  await shot(pg, '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tmp/v674-modal-m.png')
  console.log('shots ok')
  await b.close?.()
}
main().catch(e=>{console.error(e);process.exit(1)})
