/**
 * v586c：验证「小数量变化被取整吸收」—— 同一行分别报 1 / 5 / 10 / 11，看贡献是否只在跨箱时跳变。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', USER = 'mptestsp', PASS = 'Mpsup@1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json()).then(d=>{if(!d.token)return "0";localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "1"})'

const JS_ROW0 = `(() => {
  const inp = [...document.querySelectorAll('.edit-tbl input.cell-qty')].find(i => i.closest('td.qty-cell'))
  if (!inp) return JSON.stringify({ok:false})
  const tr = inp.closest('tr')
  const name = tr.querySelector('.cell-name') ? tr.querySelector('.cell-name').value : ''
  const fin = tr.querySelector('td.calc.final') ? tr.querySelector('td.calc.final').innerText.trim() : ''
  const amt = tr.querySelector('td.calc.amount') ? tr.querySelector('td.calc.amount').innerText.trim() : ''
  const price = tr.querySelector('input.cell-price') ? tr.querySelector('input.cell-price').placeholder : ''
  return JSON.stringify({ok:true, name, qty:inp.value, final:fin, amount:amt, pricePh:price})
})()`

const JS_FOCUS0 = `(() => { const inp=[...document.querySelectorAll('.edit-tbl input.cell-qty')].find(i=>i.closest('td.qty-cell'))
  if(!inp) return 'NO'; inp.focus(); inp.select(); return 'OK' })()`

const JS_CONTRIB = `(() => {
  const pop = document.querySelector('.sprint-pop')
  const card = (pop && pop.querySelector('.sprint-card.is-bare')) || document.querySelector('.sprint-card')
  if (!card) return 'NOPANEL'
  let t=null; for (const x of card.querySelectorAll('table')) { if ((x.innerText||'').includes('本期预报贡献')) { t=x; break } }
  if (!t) return 'NOTABLE'
  const rows=[...t.querySelectorAll('tbody tr')].map(tr=>[...tr.children].map(td=>td.innerText.trim()))
  const r=rows.find(x=>x[1]==='蒙牛低温')||rows[0]
  return r ? (r[1]+' 贡献='+r[5]+' 缺口='+r[6]) : 'NOROW'
})()`

const browser = await launch()
const page = await browser.newPage()
await page.enable()
const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
const log = (...a) => console.log(...a)
try {
  await page.goto(BASE, 3500)
  await page.eval(JS_LOGIN(USER, PASS))
  await page.goto(BASE + '/#/forecast', 7000); await sleep(3500)
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/^改单$/.test((x.innerText||'').trim())); if(b&&!b.disabled)b.click(); return 1 })()`)
  await sleep(2500)
  await page.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/^(仍要进入|确定|确认|继续)/.test((x.innerText||'').trim())); if(b)b.click(); return 1 })()`)
  await sleep(2500)
  const pos = JSON.parse(await page.eval(`(()=>{const c=document.querySelector('.sprint-chip');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()`))
  await sleep(600)
  log('目标行:', await page.eval(JS_ROW0))
  for (const v of ['1', '5', '10', '11', '20', '21']) {
    log('聚焦:', await page.eval(JS_FOCUS0))
    await page.raw.send('Input.insertText', { text: v })
    await sleep(800)
    await move(40, 300); await sleep(150)
    await move(pos.x, pos.y); await sleep(600)
    const row = await page.eval(JS_ROW0)
    const c = await page.eval(JS_CONTRIB)
    const o = JSON.parse(row)
    log(`报 ${v} ⇒ 最终下单=${o.final} 金额=${o.amount} | ${c}`)
  }
} catch (e) { log('异常', e.message) } finally { await browser.close() }
