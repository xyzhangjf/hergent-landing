/* v673：品牌合并「新希望(南山)/新希望南山 → 新希望」真机复核
   1) 品牌筛选候选里不能再出现旧名
   2) 勾「新希望」后行数 = 37（本期 187 行里新希望 37 行）
   3) 汇总条「N 个商品」仍为 187 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const JS_LOGIN = (u, pw) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(pw) + '})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'

const JS_API = `fetch('/api/forecast-submissions/summary?period_id=40',{headers:{'Authorization':'Bearer '+(localStorage.getItem('hergent_v2_token')||'')}})
 .then(r=>r.json()).then(d=>{
  const ip=d.imported_products||[], rows=d.rows||[]
  const brands={}
  ip.forEach(x=>{const b=String(x.brand||''); brands[b]=(brands[b]||0)+1})
  return JSON.stringify({ok:true, imported:ip.length, rows:rows.length, brands})
 }).catch(e=>JSON.stringify({ok:false,err:String(e)}))`

const JS_BRANDS = `(() => {
  const pop = document.querySelector('.bp-pop, .brand-pop')
  const out = { popFound: !!pop }
  const labels = Array.from(document.querySelectorAll('.bp-item')).map(l => l.textContent.trim())
  out.labels = labels
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('品牌'))
  out.btnText = btn ? btn.textContent.replace(/\\s+/g,' ').trim() : null
  return JSON.stringify(out)
})()`

async function main () {
  const b = await launch({}); const pg = await b.newPage(); await pg.enable()
  await pg.goto(BASE, 3000)
  console.log('登录:', await pg.eval(JS_LOGIN(USER, PASS)))
  await pg.goto(BASE + '/#/forecast', 1800)
  await pg.raw.send('Page.reload', {}); await sleep(12000)
  console.log('构建号:', await pg.eval(`(() => document.documentElement.dataset.build||'?')()`))
  console.log('接口:', await pg.eval(JS_API))

  // 打开品牌筛选浮层
  const opened = await pg.eval(`(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('品牌'))
    if (!btn) return 'no-btn'
    btn.click(); return 'clicked'
  })()`)
  console.log('点品牌按钮:', opened)
  await sleep(600)
  console.log('候选:', await pg.eval(JS_BRANDS))

  // 勾选「新希望」并统计行
  const tick = await pg.eval(`(() => {
    const items = Array.from(document.querySelectorAll('.bp-item'))
    let hit = null
    items.forEach(l => { const t = l.textContent.trim(); if (t === '新希望') hit = l })
    if (!hit) return 'no-item'
    const cb = hit.querySelector('input[type=checkbox]')
    // 先清空再只勾新希望
    const clearBtn = Array.from(document.querySelectorAll('.bp-acts .link-btn')).find(x=>x.textContent.trim()==='清空')
    if (clearBtn) clearBtn.click()
    const cb2 = Array.from(document.querySelectorAll('.bp-item')).find(l=>l.textContent.trim()==='新希望')?.querySelector('input[type=checkbox]')
    if (cb2) cb2.click()
    return 'ticked'
  })()`)
  console.log('勾选:', tick)
  await sleep(1500)

  const after = await pg.eval(`(() => {
    const pin = document.querySelector('.pin')
    const txt = pin ? pin.textContent.replace(/\\s+/g,' ').trim() : ''
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('品牌'))
    return JSON.stringify({ pinText: txt.slice(0,200), brandBtn: btn?btn.textContent.replace(/\\s+/g,' ').trim():null })
  })()`)
  console.log('筛选后:', after)
  await b.close?.()
}
main().catch(e => { console.error('异常:', e && e.message); process.exit(1) })
