/* v675：验「分页条移出滚动容器」+「翻页回顶部」+ 单行态不再异常 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', U='mptestsp', P='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const LOGIN=(u,p)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(p)+'})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const results=[]
const check=(n,ok,extra='')=>{ results.push({n,ok}); console.log((ok?'PASS':'FAIL')+' | '+n+(extra?' | '+extra:'')) }

const STRUCT=`(() => {
  const pager = document.querySelector('.pa-pager')
  const wrap = document.querySelector('.table-wrap.freeze-list')
  const card = document.querySelector('.card.pa-panel')
  const r = pager ? pager.getBoundingClientRect() : null
  return JSON.stringify({
    hasPager: !!pager,
    pagerParentCls: pager ? (pager.parentElement.className || '') : null,
    pagerInWrap: !!(pager && wrap && wrap.contains(pager)),
    pagerTop: r ? Math.round(r.top) : null,
    pagerBottom: r ? Math.round(r.bottom) : null,
    vh: window.innerHeight,
    wrapH: wrap ? Math.round(wrap.getBoundingClientRect().height) : null,
    wrapBottom: wrap ? Math.round(wrap.getBoundingClientRect().bottom) : null,
    wrapScrollTop: wrap ? Math.round(wrap.scrollTop) : null,
    wrapScrollH: wrap ? wrap.scrollHeight : null,
    cardBottom: card ? Math.round(card.getBoundingClientRect().bottom) : null,
    pageInfo: document.querySelector('.pa-pageinfo') ? document.querySelector('.pa-pageinfo').textContent.trim() : null,
    rows: document.querySelectorAll('tbody tr').length,
  })
})()`

async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); await pg.eval(LOGIN(U,P))
  await pg.goto(BASE+'#/archive/products',1500); await pg.raw.send('Page.reload',{}); await sleep(11000)

  check('构建号 v675', (await pg.eval('document.documentElement.dataset.build')) === 'v675')

  const s0 = JSON.parse(await pg.eval(STRUCT))
  check('分页条存在（187 个商品 / 50 页）', s0.hasPager === true, JSON.stringify({pageInfo:s0.pageInfo, rows:s0.rows}))
  check('🔴 分页条在滚动容器之外（不在 .table-wrap 内）', s0.pagerInWrap === false, 'parent=' + s0.pagerParentCls)
  check('分页条在首屏可见（不需滚动）', s0.pagerBottom <= s0.vh, 'pagerBottom=' + s0.pagerBottom + ' vh=' + s0.vh)
  check('卡片不超一屏（无第二条整页滚动）', s0.cardBottom <= s0.vh, 'cardBottom=' + s0.cardBottom + ' vh=' + s0.vh)
  check('表格确实在内部滚动（scrollH > 可视高）', s0.wrapScrollH > s0.wrapH + 100, 'scrollH=' + s0.wrapScrollH + ' h=' + s0.wrapH)

  // 把表格滚到底，分页条位置必须不动（它已不在容器内）
  await pg.eval(`(() => { const w = document.querySelector('.table-wrap.freeze-list'); w.scrollTop = w.scrollHeight; return w.scrollTop })()`)
  await sleep(500)
  const s1 = JSON.parse(await pg.eval(STRUCT))
  check('表格滚到底后分页条位置不变', s1.pagerTop === s0.pagerTop, 'top ' + s0.pagerTop + ' → ' + s1.pagerTop)
  check('表格已滚到底', s1.wrapScrollTop > 100, 'scrollTop=' + s1.wrapScrollTop)

  // 点「下一页」→ 页码 +1 且回顶部
  await pg.eval(`(() => { const btns = Array.from(document.querySelectorAll('.pa-pager button')); const nx = btns.find(b => b.textContent.trim() === '下一页'); nx.click(); return 'ok' })()`)
  await sleep(2600)
  const s2 = JSON.parse(await pg.eval(STRUCT))
  check('「下一页」生效（第 2 页）', /第 2 \//.test(s2.pageInfo || ''), s2.pageInfo)
  check('🔴 翻页后表格自动回顶部', s2.wrapScrollTop === 0, 'scrollTop=' + s2.wrapScrollTop)

  // 每页 20 条：改完也回顶部 + 分页条仍可见
  await pg.eval(`(() => { const sel = document.querySelector('.pa-pager select'); sel.value = '20'; sel.dispatchEvent(new Event('change', { bubbles: true })); return 'ok' })()`)
  await sleep(2600)
  const s3 = JSON.parse(await pg.eval(STRUCT))
  check('改每页 20 条后回第 1 页', /第 1 \//.test(s3.pageInfo || ''), s3.pageInfo)
  check('改每页条数后也回顶部', s3.wrapScrollTop === 0, 'scrollTop=' + s3.wrapScrollTop)

  // 单行态：无分页条、卡片自适应、行高正常
  await pg.eval(`(() => { const i=document.querySelector('.pa-kw'); i.value='友芝友益生菌红枣'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
  await sleep(2400)
  const s4 = JSON.parse(await pg.eval(STRUCT))
  const oneH = await pg.eval(`(() => { const tr = document.querySelector('tbody tr'); return tr ? JSON.stringify({ h: +tr.getBoundingClientRect().height.toFixed(1), cells: Array.from(tr.children).map(td => Math.round(td.getBoundingClientRect().width)) }) : 'no-row' })()`)
  const oh = JSON.parse(oneH)
  check('单行态不显示分页条（总数 ≤ 每页）', s4.hasPager === false, 'rows=' + s4.rows)
  check('🔴 单行被撑高的问题已不存在（行高 < 120）', oh.h < 120, 'rowH=' + oh.h)
  check('单行态卡片自适应（不拉满一屏）', s4.cardBottom < s4.vh - 100, 'cardBottom=' + s4.cardBottom + ' vh=' + s4.vh)
  check('名称列仍保有 180px（未被压扁）', oh.cells[1] >= 175, 'nameW=' + oh.cells[1])

  // 回归：下单日列仍在
  const heads = await pg.eval(`(() => JSON.stringify(Array.from(document.querySelectorAll('thead th')).map(h => h.textContent.trim())))()`)
  check('回归：表头仍有「下单日」列', JSON.parse(heads).includes('下单日'), heads)

  // 无结果态文案仍显示（v-else 改成 v-if 后不能失效）
  await pg.eval(`(() => { const i=document.querySelector('.pa-kw'); i.value='zzz-绝对不存在'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok' })()`)
  await sleep(2400)
  const empty = await pg.eval(`(() => { const e = document.querySelector('.state-empty'); return e ? e.textContent.trim() : 'NONE' })()`)
  check('无结果态文案仍正常（v-if 改写没打断）', /没有匹配的商品/.test(empty), empty)

  const pass = results.filter(r => r.ok).length
  console.log('\n结果：' + pass + '/' + results.length)
  await b.close?.()
}
main().catch(e=>{console.error('异常:', e);process.exit(1)})
