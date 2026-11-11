/* v674e：对照测量 —— 关掉「下单日」列后量 名称列/表格 宽度，证明加列对既有列的实际影响 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const GEO=`(() => {
  const heads = Array.from(document.querySelectorAll('thead th')).map(h => h.textContent.trim())
  const n = heads.indexOf('名称'), od = heads.indexOf('下单日')
  const tr = document.querySelector('tbody tr')
  const w = document.querySelector('.table-wrap'), t = document.querySelector('table.tbl')
  return JSON.stringify({
    cols: heads.length, hasOd: od >= 0,
    nameW: tr ? Math.round(tr.children[n].getBoundingClientRect().width) : null,
    odW: od >= 0 && tr ? Math.round(tr.children[od].getBoundingClientRect().width) : null,
    tblW: Math.round(t.getBoundingClientRect().width),
    overflow: w.scrollWidth - w.clientWidth,
    rowH: tr ? Math.round(tr.getBoundingClientRect().height) : null,
  })
})()`
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)
  await pg.eval(`(() => { const i=document.querySelector('.pa-kw'); i.value='友芝友益生菌红枣'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
  await sleep(2200)
  console.log('含下单日列 :', await pg.eval(GEO))
  // 打开列设置，取消「下单日」
  await pg.eval(`(() => { const g=document.querySelector('.col-cfg.gear'); if(g) g.click(); return 'ok' })()`)
  await sleep(700)
  const un = await pg.eval(`(() => {
    const items = Array.from(document.querySelectorAll('.colmenu label, .col-menu label, [class*=col] label'))
    const hit = items.find(x => x.textContent.trim() === '下单日')
    if (!hit) return 'not-found:' + items.map(x=>x.textContent.trim()).join('|').slice(0,160)
    const cb = hit.querySelector('input[type=checkbox]')
    if (cb) cb.click(); else hit.click()
    return 'clicked'
  })()`)
  console.log('取消勾选下单日:', un)
  await sleep(1200)
  console.log('不含下单日 :', await pg.eval(GEO))
  // 还原
  await pg.eval(`(() => {
    const items = Array.from(document.querySelectorAll('.colmenu label, .col-menu label, [class*=col] label'))
    const hit = items.find(x => x.textContent.trim() === '下单日')
    if (hit) { const cb = hit.querySelector('input[type=checkbox]'); if (cb) cb.click(); else hit.click() }
    return 'ok'
  })()`)
  await sleep(600)
  console.log('已还原   :', await pg.eval(GEO))
  await b.close?.()
}
main().catch(e=>{console.error(e);process.exit(1)})
