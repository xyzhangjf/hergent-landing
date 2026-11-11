/**
 * v671：核对期次 40 已是完整 187 行（12 个新档案已进清单），
 * 且行序 = 老板模板顺序、永辉编码 77 个、新建商品信息正确。
 * 全程只读：不点保存、不改数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const p = (n, c, d = '') => console.log(c ? 'PASS' : 'FAIL', n, d)

const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

/** 数据层直查：汇总接口的 imported_products 就是清单真身 */
const JS_API = `fetch('/api/forecast-submissions/summary?period_id=40',{headers:{'Authorization':'Bearer '+(localStorage.getItem('hergent_v2_token')||'')}})
  .then(r=>r.json()).then(d=>{
    const ip=d.imported_products||[]
    return JSON.stringify({ok:true, n:ip.length,
      yh:ip.filter(x=>String(x.yonghui_code||'').trim()).length,
      codesEmpty:ip.filter(x=>!String(x.product_code||'').trim()).length,
      head:ip.slice(0,8).map(x=>({c:String(x.product_code||''),n:String(x.product_name||x.name||'').slice(0,22),e:String(x.ordering_entity||'')})),
      tail:ip.slice(-3).map(x=>({c:String(x.product_code||''),n:String(x.product_name||x.name||'').slice(0,26)}))
    })}).catch(e=>JSON.stringify({ok:false,err:String(e)}))`

const JS_DOM = `(() => {
  const t = document.querySelector('table.tbl.cross-tbl:not(.edit-tbl)'); if (!t) return JSON.stringify({ok:false})
  const ths=[...t.querySelectorAll('thead th')].map(x=>(x.textContent||'').replace(/\\s+/g,' ').trim())
  const ci=f=>ths.findIndex(x=>x.includes(f))
  const trs=[...t.querySelectorAll('tbody tr.data-row')].filter(x=>x.getBoundingClientRect().height>0)
  const iPc=ci('厂家编码'), iYh=ci('永辉编码'), iName=ci('商品名称')
  const g=(tr,i)=>i<0?'?':(tr.children[i]?(tr.children[i].textContent||'').replace(/\\s+/g,' ').trim():'?')
  const rows=trs.slice(0,8).map(tr=>({code:g(tr,iPc),yh:g(tr,iYh),name:g(tr,iName).slice(0,26)}))
  const txt=((document.querySelector('.pin')||document.body).textContent||'')
  const m=txt.match(/(\\d+)\\s*个商品/)
  return JSON.stringify({ok:true, totalAll:m?Number(m[1]):-1, iYh, iPc, rows})
})()`

async function main() {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/forecast', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(11000)
  console.log('构建号:', await pg.eval(`(() => document.documentElement.dataset.build||'?')()`))

  const api = JSON.parse(await pg.eval(JS_API))
  if (!api.ok) { console.log('接口异常:', api.err); process.exit(1) }
  p('A1 清单 = 187 行', api.n === 187, 'imported=' + api.n)
  p('A2 永辉编码非空 = 77', api.yh === 77, '非空=' + api.yh)
  p('A3 厂家编码无空值', api.codesEmpty === 0, '空=' + api.codesEmpty)
  console.log('  头 8 行:', JSON.stringify(api.head, null, 0))
  console.log('  末 3 行:', JSON.stringify(api.tail, null, 0))
  const EXP = ['130200003023', '130200003023', '130200003009', '130200003009', '130200000762', '130200004407', '130200001491', '130200001483']
  p('A4 前 8 行编码 = 模板（含红桶/低脂高钙两支 + CD杯两支）', JSON.stringify(api.head.map(x => x.c)) === JSON.stringify(EXP),
    JSON.stringify(api.head.map(x => x.c)))
  /* ⚠️ summary 接口的 imported_products 不下发 ordering_entity（键里没有），
     户头只能在名称上验（名称里写着「（福宝下单）」）。DB 层已单独核对过，见 verify_v671.py */
  p('A5 红桶/低脂高钙各两支（名称含 恒滋/福宝下单）',
    api.head[0].n.includes('恒滋') === false && api.head[1].n.includes('福宝下单') && api.head[2].n.includes('恒滋下单') && api.head[3].n.includes('福宝下单'),
    api.head.slice(0, 4).map(x => x.n).join(' | '))
  p('A6 末 3 行是 9 个新希望里最后几个', api.tail.some(x => x.n.includes('条状初心')) || api.tail.some(x => x.n.includes('百利包')),
    JSON.stringify(api.tail.map(x => x.n)))

  const dom = JSON.parse(await pg.eval(JS_DOM))
  p('B1 页面汇总条 = 187 个商品', dom.ok && dom.totalAll === 187, '汇总条=' + (dom.totalAll))
  p('B2 表头有永辉编码且紧跟厂家编码', dom.ok && dom.iYh >= 0 && dom.iYh === dom.iPc + 1, `厂家=${dom.iPc} 永辉=${dom.iYh}`)
  p('B3 首屏前 3 行顺序 = 红桶恒滋 / 红桶福宝 / 低脂高钙恒滋',
    dom.ok && dom.rows[0].name.includes('红枣酸牛奶') && dom.rows[1].name.includes('福宝下单') && dom.rows[2].name.includes('低脂高钙'),
    JSON.stringify(dom.rows.map(x => x.name)))
  p('B4 首屏永辉编码有真实数字', dom.ok && dom.rows.filter(x => /^\d{5,}$/.test(x.yh)).length >= 3,
    JSON.stringify(dom.rows.map(x => x.yh)))

  await pg.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v671/汇总表-187行.png')
  await b.close?.()
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
