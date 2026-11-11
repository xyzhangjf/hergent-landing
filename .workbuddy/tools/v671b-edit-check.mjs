/* v671b：改单态是否也有这 12 个新商品（loadEditGrid 是另一条数据路径）
   ⚠️ 全程只读：只看行数与名称，不输入数量、不保存。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const p = (n, c, d = '') => console.log(c ? 'PASS' : 'FAIL', n, d)
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'
const JS_KEYS = `fetch('/api/forecast-submissions/summary?period_id=40',{headers:{'Authorization':'Bearer '+(localStorage.getItem('hergent_v2_token')||'')}}).then(r=>r.json()).then(d=>JSON.stringify({keys:Object.keys((d.imported_products||[])[0]||{})}))`
const JS_ENTER = `(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').includes('改单')&&x.offsetParent!==null);if(!b)return 'no-btn';b.click();return 'clicked'})()`
const JS_CONFIRM = `(()=>{const b=document.querySelector('.ui-cd-danger')||[...document.querySelectorAll('.ui-cd-box button,.modal button,[role="dialog"] button')].find(x=>/仍要|确定|确认|进入/.test(x.textContent||''));if(!b)return 'none';if(b.disabled)return 'disabled';b.click();return 'ok'})()`
/* 改单网格是虚拟滚动：首屏只渲染一部分。用「行号列最大数字」判总行数 */
/* 名称列位置不能写死：改单网格前置了勾选/图标列，必须按表头找 */
const JS_INAME = `(()=>{const w=document.querySelector('.edit-grid-wrap');if(!w)return '-1'
 const ths=[...w.querySelectorAll('thead th')].map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim())
 return String(ths.findIndex(x=>x.includes('商品名称')))})()`
const JS_GRID = `(()=>{const w=document.querySelector('.edit-grid-wrap');if(!w)return JSON.stringify({ok:false})
 const ths=[...w.querySelectorAll('thead th')].map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim())
 const ni=ths.findIndex(x=>x.includes('商品名称'))
 const trs=[...w.querySelectorAll('tbody tr')].filter(x=>x.getBoundingClientRect().height>0)
 const g=(tr,i)=>{if(i<0||!tr.children[i])return '';const cell=tr.children[i];const inp=cell.querySelector('input.cell-name,input.cell-input');return ((inp&&(inp.title||inp.value))||cell.textContent||'').replace(/\\s+/g,' ').trim()}
 const names=trs.slice(0,8).map(tr=>g(tr,ni).slice(0,26))
 const box=[...w.querySelectorAll('*')].find(e=>e.scrollHeight>e.clientHeight+50&&getComputedStyle(e).overflowY.match(/auto|scroll/))
 if(box){box.scrollTop=box.scrollHeight}
 return JSON.stringify({ok:true, first:names, scrolled:!!box})})()`
const JS_LAST = `(()=>{const w=document.querySelector('.edit-grid-wrap');const trs=[...w.querySelectorAll('tbody tr')].filter(x=>x.getBoundingClientRect().height>0)
 const ths=[...w.querySelectorAll('thead th')].map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim())
 const ni=ths.findIndex(x=>x.includes('商品名称'))
 const g=(tr,i)=>{if(i<0||!tr.children[i])return '';const cell=tr.children[i];const inp=cell.querySelector('input.cell-name,input.cell-input');return ((inp&&(inp.title||inp.value))||cell.textContent||'').replace(/\\s+/g,' ').trim()}
 const seqs=trs.map(tr=>g(tr,0)).filter(x=>/^\\d+$/.test(x)).map(Number)
 const names=trs.slice(-6).map(tr=>g(tr,ni).slice(0,28))
 return JSON.stringify({maxSeq:seqs.length?Math.max(...seqs):-1, tail:names})})()`
async function main() {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000); console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/forecast', 1800); await pg.raw.send('Page.reload', {}); await sleep(11000)
  console.log('接口键:', await pg.eval(JS_KEYS))
  console.log('进改单:', await pg.eval(JS_ENTER)); await sleep(1500)
  console.log('确认:', await pg.eval(JS_CONFIRM)); await sleep(8000)
  const g = JSON.parse(await pg.eval(JS_GRID))
  if (!g.ok) { console.log('未进改单态'); process.exit(1) }
  console.log('名称列:', await pg.eval(JS_INAME))
  console.log('首屏:', JSON.stringify(g.first))
  p('C1 改单首屏前 2 行 = 红桶两支', g.first[0].includes('红枣酸牛奶') && g.first[1].includes('福宝下单'), JSON.stringify(g.first.slice(0, 2)))
  await sleep(1500)
  const l = JSON.parse(await pg.eval(JS_LAST))
  console.log('滚到底:', JSON.stringify(l))
  p('C2 改单网格总行数 = 187', l.maxSeq === 187, '最大行号=' + l.maxSeq)
  p('C3 末行含新希望新品', l.tail.some(x => x.includes('条状初心') || x.includes('百利包')), JSON.stringify(l.tail))
  await pg.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v671/改单态-187行.png')
  await b.close?.()
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
