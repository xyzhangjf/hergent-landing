import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)
  await pg.eval(`(() => { const sp=document.querySelector('td.pa-od-cell .pa-od-val, td.pa-od-cell .pa-od-none'); if(sp) sp.click(); return 'ok' })()`)
  await sleep(900)
  console.log(await pg.eval(`(() => {
    const m = document.querySelector('.pa-modal.pa-ord')
    if (!m) return 'no-modal'
    const cs = getComputedStyle(m)
    const r = m.getBoundingClientRect()
    const ft = m.querySelector('.pa-modal-ft')
    const btns = Array.from(m.querySelectorAll('.pa-modal-ft .btn')).map(b => ({ t: b.textContent.trim(), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) }))
    const note = m.querySelector('.pa-ft-note')
    const o = { w: Math.round(r.width), h: Math.round(r.height), cssW: cs.width, z: cs.zIndex,
      ftH: ft ? Math.round(ft.getBoundingClientRect().height) : null, btns,
      noteW: note ? Math.round(note.getBoundingClientRect().width) : null,
      noteColor: note ? getComputedStyle(note).color : null,
      titleLines: (() => { const b2 = m.querySelector('.pa-modal-hd b'); return b2 ? Math.round(b2.getBoundingClientRect().height) : null })() }
    return JSON.stringify(o)
  })()`))
  await b.close?.()
}
main().catch(e=>{console.error(e);process.exit(1)})
