const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v919-a 行高 A/B 实验：线上注入 --fc-cell，量真实行高 + 截改前/改后两图。
   不改任何源码，纯实验。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const OUT = '/tmp/v919'
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(15000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(500)

const M = `(function(){
  const t=document.querySelector('.cross-tbl')
  if(!t) return {err:'no table'}
  const cs=getComputedStyle(t)
  const td=t.querySelector('tbody td')
  const tr=t.querySelector('tbody tr.data-row')||t.querySelector('tbody tr')
  const th=t.querySelector('thead th')
  const pn=t.querySelector('.pname')
  const rows=[...t.querySelectorAll('tbody tr')]
  const grey=[...t.querySelectorAll('tbody td *')].map(e=>({c:getComputedStyle(e).color,t:(e.textContent||'').trim().slice(0,18)})).filter(x=>x.t)
  const uniq=[...new Map(grey.map(x=>[x.c,x])).values()]
  return {
    表字号: cs.fontSize, fcCell: cs.getPropertyValue('--fc-cell').trim(),
    行高实测: tr?Math.round(tr.getBoundingClientRect().height*10)/10:null,
    行数: rows.length,
    内容视口高: (document.querySelector('.cross-viewport')||{clientHeight:0}).clientHeight,
    td: td?{fs:getComputedStyle(td).fontSize, lh:getComputedStyle(td).lineHeight, color:getComputedStyle(td).color}:null,
    th: th?{fs:getComputedStyle(th).fontSize, color:getComputedStyle(th).color}:null,
    pname: pn?{fs:getComputedStyle(pn).fontSize, color:getComputedStyle(pn).color, fw:getComputedStyle(pn).fontWeight}:null,
    变体色: uniq.slice(0,8),
    zoom: (t.style.zoom||'1')
  }
})()`
console.log('===== 改前度量 =====')
console.log(JSON.stringify(await page.eval(M), null, 1))

await page.screenshot(OUT + '-before.png')

// 注入：行高 18 -> 21（唯一源，表头/表体/编辑框/pname 自动跟随）
await page.eval(`(function(){
  const s=document.createElement('style'); s.id='v919-ab';
  s.textContent='.cross-tbl{--fc-cell:21px!important}'+
    '[data-density=\"compact\"] .cross-tbl{--fc-cell:21px!important}';
  document.head.appendChild(s);
  return getComputedStyle(document.querySelector('.cross-tbl')).getPropertyValue('--fc-cell').trim()
})()`)
await sleep(900)

console.log('\n===== 改后度量 =====')
console.log(JSON.stringify(await page.eval(M), null, 1))
await page.screenshot(OUT + '-after.png')

// 缩放 110% 作为第三档参考
await page.eval(`(function(){document.getElementById('v919-ab').remove();return 1})()`)
await sleep(300)
console.log('\n图片：', OUT + '-before.png / ' + OUT + '-after.png')
await br.close?.()
process.exit(0)
