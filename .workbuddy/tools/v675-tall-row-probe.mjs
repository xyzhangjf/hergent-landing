/* v675：定位「搜索只剩几行时那行被撑高 / 表格留一大片空白」的真凶
   对比三态：全表 / 搜索到 1 行 —— 量 wrap / table / tbody / tr 的高度与关键 computed */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const GEO=`(() => {
  const wrap = document.querySelector('.table-wrap.freeze-list')
  const tbl = wrap ? wrap.querySelector('table.tbl') : null
  const tb = wrap ? wrap.querySelector('tbody') : null
  const tr = tb ? tb.querySelector('tr') : null
  const card = document.querySelector('.card.pa-panel')
  const csW = wrap ? getComputedStyle(wrap) : null
  const csT = tbl ? getComputedStyle(tbl) : null
  const csCard = card ? getComputedStyle(card) : null
  const tdH = tr ? Array.from(tr.children).map(td => ({ c: (td.className||'-').slice(0,14), w: Math.round(td.getBoundingClientRect().width), h: Math.round(td.getBoundingClientRect().height) })) : []
  return JSON.stringify({
    rows: tb ? tb.children.length : null,
    wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : null,
    wrapCssH: csW ? csW.height : null, wrapMinH: csW ? csW.minHeight : null, wrapMaxH: csW ? csW.maxHeight : null,
    tblH: tbl ? Math.round(tbl.getBoundingClientRect().height) : null,
    tblCssH: csT ? csT.height : null,
    tbodyH: tb ? Math.round(tb.getBoundingClientRect().height) : null,
    trH: tr ? +tr.getBoundingClientRect().height.toFixed(1) : null,
    cardH: card ? Math.round(card.getBoundingClientRect().height) : null,
    cardCssH: csCard ? csCard.height : null, cardMinH: csCard ? csCard.minHeight : null,
    pageH: document.querySelector('.page') ? Math.round(document.querySelector('.page').getBoundingClientRect().height) : null,
    cells: tdH,
  })
})()`
async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)
  console.log('全表 :', await pg.eval(GEO))
  for (const kw of ['友芝友益生菌红枣', 'zzz-不存在']) {
    await pg.eval(`(() => { const i=document.querySelector('.pa-kw'); i.value=${JSON.stringify(kw)}; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
    await sleep(2300)
    console.log('搜「'+kw+'」:', await pg.eval(GEO))
  }
  await b.close?.()
}
main().catch(e=>{console.error(e);process.exit(1)})
