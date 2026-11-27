const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v914：「显示空列」开关行为取证 —— 线上只读观察，不改任何数据。
   测三件事：
   ① 默认（不勾）时表头到底少哪几列、角标写什么；
   ② 勾上后多出哪几列（= 被判定为"整列全空"的主档列）；
   ③ 被收起的那几列在本期是不是真的全空（逐格扫 DOM）。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(500)

const HEAD = `(function(){
  const tbl=document.querySelector('.cross-tbl'); if(!tbl) return {err:'no-table'}
  const th=[...tbl.querySelectorAll('thead th')].map(e=>(e.textContent||'').trim()).filter(Boolean)
  const badge=[...document.querySelectorAll('.confirm-badge')].map(e=>({t:(e.textContent||'').trim(),v:e.getBoundingClientRect().width>0,title:e.getAttribute('title')})).filter(x=>x.t.indexOf('空列')>=0)
  const cb=[...document.querySelectorAll('.tb-toggle')].find(l=>(l.textContent||'').indexOf('显示空列')>=0)
  return {
    周期:(document.querySelector('.sel-period')||{}).selectedOptions ? document.querySelector('.sel-period').selectedOptions[0].textContent.trim() : null,
    表头列数:th.length, 表头:th,
    勾选: cb? cb.querySelector('input').checked : null,
    角标: badge,
    商品行数: tbl.querySelectorAll('tbody tr.vs-row, tbody tr').length
  }
})()`

const a = await page.eval(HEAD)
console.log('===== 默认（不勾「显示空列」）=====')
console.log(JSON.stringify(a, null, 1))

// 勾上
await page.eval(`(function(){
  const cb=[...document.querySelectorAll('.tb-toggle')].find(l=>(l.textContent||'').indexOf('显示空列')>=0)
  if(!cb) return 0
  const i=cb.querySelector('input'); const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'checked').set
  set.call(i,true); i.dispatchEvent(new Event('change',{bubbles:true})); i.dispatchEvent(new Event('input',{bubbles:true}))
  return 1
})()`)
await sleep(2500)
const b = await page.eval(HEAD)
console.log('\n===== 勾上「显示空列」后 =====')
console.log(JSON.stringify(b, null, 1))

// 新增的列名 = 被判定全空的列
const added = (b.表头 || []).filter(x => !(a.表头 || []).includes(x))
console.log('\n>>> 多出来的列（= 被判"整列全空"而收起的主档列）:', JSON.stringify(added))

// 逐格扫这几列是否真全空
const scan = await page.eval(`(function(cols){
  const tbl=document.querySelector('.cross-tbl'); if(!tbl) return {err:'no-table'}
  const ths=[...tbl.querySelectorAll('thead th')]
  const idx={}; ths.forEach((e,i)=>{const t=(e.textContent||'').trim(); if(cols.indexOf(t)>=0) idx[t]=i})
  const out={}
  for(const k in idx){
    const i=idx[k]; let nonEmpty=0, samples=[]
    tbl.querySelectorAll('tbody tr').forEach(tr=>{
      const tds=[...tr.children]; const td=tds[i]; if(!td) return
      const v=(td.textContent||'').trim()
      if(v && v!=='—' && v!=='0'){ nonEmpty++; if(samples.length<3) samples.push(v) }
    })
    out[k]={非空格数:nonEmpty, 样例:samples}
  }
  return out
})(${JSON.stringify(added)})`)
console.log('\n>>> 这几列在本期（当前筛选下）实际填充情况:')
console.log(JSON.stringify(scan, null, 1))

// 还原：再点掉
await page.eval(`(function(){
  const cb=[...document.querySelectorAll('.tb-toggle')].find(l=>(l.textContent||'').indexOf('显示空列')>=0)
  if(!cb) return 0
  const i=cb.querySelector('input'); const set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'checked').set
  set.call(i,false); i.dispatchEvent(new Event('change',{bubbles:true}))
  return 1
})()`)
await sleep(1200)
const c = await page.eval(HEAD)
console.log('\n===== 取消勾选后回到 =====')
console.log('表头列数=' + c.表头列数 + ' 勾选=' + c.勾选 + ' 角标=' + JSON.stringify(c.角标))

await br.close?.()
process.exit(0)
