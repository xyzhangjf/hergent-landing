/**
 * v672：验证「筛选来源可见 + 一键清除」
 * 场景复现：用户在浏览器里残留了品牌筛选（持久化）⇒ 表格只显示部分行，
 *          而汇总条以前只说「筛选后 X / 共 187 行」，不说是谁筛的 ⇒ 看着像数据丢了。
 * 判据：① 有品牌筛选时汇总条必须写出「品牌 n/m 个」；② 有「清除」按钮；③ 点完回到 187 且不再筛。
 * 全程只读：不保存、不提交任何单据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE='https://hergent.cn', USER='mptestsp', PASS='Mpsup@1'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const p=(n,c,d='')=>console.log(c?'PASS':'FAIL',n,d)
const JS_LOGIN=(u,pw)=>'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:'+JSON.stringify(u)+',password:'+JSON.stringify(pw)+'})}).then(r=>r.json()).then(d=>{if(!d.token)return JSON.stringify({ok:false});localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return JSON.stringify({ok:true})})'
const JS_PIN = `(() => {
  const pin=document.querySelector('.pin'); if(!pin) return JSON.stringify({ok:false})
  const f=pin.querySelector('.pin-filtered')
  const clr=pin.querySelector('.pin-clr')
  const src=pin.querySelector('.pin-src')
  return JSON.stringify({ok:true,
    text:(pin.textContent||'').replace(/\\s+/g,' ').trim().slice(0,220),
    hasFiltered:!!f, filteredTxt:f?(f.textContent||'').replace(/\\s+/g,' ').trim():'',
    hasSrc:!!src, srcTxt:src?(src.textContent||'').replace(/\\s+/g,' ').trim():'',
    hasClr:!!clr, clrTitle:clr?(clr.getAttribute('title')||''):''})
})()`
const JS_SET_BRAND = (arr)=>`(()=>{localStorage.setItem('hergent.forecast.brandSel',JSON.stringify(${JSON.stringify(arr)}));return 'set'})()`
const JS_READ_BRAND = `(()=>localStorage.getItem('hergent.forecast.brandSel'))()`
const JS_CLICK_CLR = `(()=>{const b=document.querySelector('.pin .pin-clr');if(!b)return 'no-btn';b.click();return 'clicked'})()`
const JS_BRANDS = `fetch('/api/products/grid',{headers:{Authorization:'Bearer '+(localStorage.getItem('hergent_v2_token')||'')}})
 .then(r=>r.json()).then(g=>{const m={};(g.items||[]).forEach(x=>{const b=String(x.brand||'').trim();if(b)m[b]=(m[b]||0)+1});return JSON.stringify(m)})`

async function main(){
  const b=await launch({}); const pg=await b.newPage(); await pg.enable()
  await pg.goto(BASE,3000); console.log('登录:', await pg.eval(JS_LOGIN(USER,PASS)))
  await pg.goto(BASE+'/#/forecast',1800); await pg.raw.send('Page.reload',{}); await sleep(11000)
  console.log('构建号:', await pg.eval(`(()=>document.documentElement.dataset.build||'?')()`))
  console.log('品牌池:', await pg.eval(JS_BRANDS))

  const base=JSON.parse(await pg.eval(JS_PIN))
  console.log('基线汇总条:', base.text)
  p('A1 无筛选时显示「187 个商品 · N 个报单单元」', base.text.includes('187 个商品') && !base.hasFiltered, base.text.slice(0,60))

  // 制造「品牌筛选残留」——只勾「新希望」，不勾「新希望(南山)」⇒ 只显示一部分行
  await pg.eval(JS_SET_BRAND(['新希望']))
  await pg.raw.send('Page.reload',{}); await sleep(11000)
  const f1=JSON.parse(await pg.eval(JS_PIN))
  console.log('残留后汇总条:', f1.text)
  const m=f1.filteredTxt.match(/筛选后\s*(\d+)\s*\/\s*共\s*(\d+)\s*行/)
  p('B1 出现「筛选后 X / 共 187 行」', !!m && Number(m[2])===187, f1.filteredTxt)
  p('B2 写出筛选来源（品牌 n/m 个）', f1.hasSrc && /品牌\s*\d+\/\d+\s*个/.test(f1.srcTxt), f1.srcTxt)
  p('B3 有「清除」按钮', f1.hasClr, f1.clrTitle)
  p('B4 提示里说明了理由（悬停可看）', /筛选来源/.test((await pg.eval(`(()=>{const f=document.querySelector('.pin .pin-filtered');return f?f.getAttribute('title'):''})()`))||''), '')
  await pg.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v672/B-品牌筛选残留.png')

  // 点清除
  console.log('点清除:', await pg.eval(JS_CLICK_CLR)); await sleep(1500)
  const f2=JSON.parse(await pg.eval(JS_PIN))
  console.log('清除后汇总条:', f2.text)
  p('C1 清除后回到「187 个商品」', f2.text.includes('187 个商品') && !f2.hasFiltered, f2.text.slice(0,60))
  p('C2 本地存的品牌筛选也清空了', (await pg.eval(JS_READ_BRAND))==='[]', await pg.eval(JS_READ_BRAND))
  await pg.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v672/C-清除后.png')
  await b.close?.()
}
main().catch(e=>{console.error('异常:',e&&e.message);process.exit(1)})
