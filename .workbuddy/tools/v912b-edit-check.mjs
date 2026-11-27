const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v912b：编辑态验收 + 表体工具行布局量化 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'
const BASE = 'https://hergent.cn'
const OUT = '/tmp/v912'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(13000)
await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0);if(!o)return 0;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(12000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

console.log('查看态布局:', await page.eval(`(function(){
  const gr=document.querySelector('.grid-ctl-row'); if(!gr) return '无'
  const fl=gr.querySelector('.tb-filters'); const tail=gr.querySelector('.grid-tail')
  const kids=fl?[...fl.children].filter(c=>c.getBoundingClientRect().width>0):[]
  const rows={}
  kids.forEach(c=>{const r=c.getBoundingClientRect(); const k=Math.round(r.top);
    (rows[k]=rows[k]||[]).push({t:(c.textContent||'').trim().slice(0,10), l:Math.round(r.left), r:Math.round(r.right)})})
  const keys=Object.keys(rows).map(Number).sort((a,b)=>a-b)
  const out=keys.map(k=>{const arr=rows[k]; return {top:k, n:arr.length, right:Math.max(...arr.map(x=>x.r)), items:arr.map(x=>x.t)}})
  const g=gr.getBoundingClientRect()
  return {lines:out, rowBox:[Math.round(g.left),Math.round(g.right)], tail:tail?[Math.round(tail.getBoundingClientRect().left),Math.round(tail.getBoundingClientRect().right)]:null}
})()`).then(JSON.stringify))

console.log('主栏按钮:', await page.eval(`(function(){
  return [...document.querySelectorAll('.card.toolbar button')].map(b=>(b.textContent||'').trim()+'|'+Math.round(b.getBoundingClientRect().width)+'|'+(b.disabled?'disabled':''))
})()`).then(s => s.join('  ')))

const enter = await page.eval(`(function(){
  const bs=[...document.querySelectorAll('.card.toolbar button')]
  const b=bs.find(x=>{const t=(x.textContent||'').replace(/\\s/g,'');return t.indexOf('改单')>=0})
  if(!b) return 'no-btn'
  b.click(); return 'clicked'
})()`)
await sleep(9000)
console.log('进编辑态:', enter)
console.log('编辑态:', await page.eval(`(function(){
  const t=(s)=>document.querySelectorAll(s).length
  const grp=document.querySelector('.tb-edit-group')
  const btns=grp?[...grp.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().width>0).map(b=>{
    const c=b.cloneNode(true);c.querySelectorAll('svg').forEach(e=>e.remove());return (c.textContent||'').trim()||'(纯图标)'}) : []
  return {编辑组:!!grp, 编辑按钮:btns, 残留切换器:t('.view-seg-wrap'), 残留草稿面板:t('.draft-section'), 网格行:t('.tbl.cross-tbl tbody tr')}
})()`).then(JSON.stringify))

await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
const r = await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
  const a=tb.getBoundingClientRect(), b=gr.getBoundingClientRect()
  return {y:Math.round(a.y-6), h:Math.round(b.bottom-a.y+10)}
})()`)
await page.screenshot(OUT + '/4-edit-1600.png', { clip: { x: 0, y: r.y, width: 1600, height: r.h, scale: 2 } })
console.log('截图: /tmp/v912/4-edit-1600.png')
await br.close?.()
process.exit(0)
