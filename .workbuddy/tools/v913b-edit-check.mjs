import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v913'
mkdirSync(OUT, { recursive: true })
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
await sleep(12000)
await page.eval(`(function(){const sel=document.querySelector('.sel-period');if(!sel)return 0;const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0);if(!o)return 0;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(sel,o.value);sel.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`)
await sleep(11000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(600)

// ① 「复制报单」下拉仍可打开（位置变了，确认弹层定位正常）
console.log('① 复制报单下拉:', JSON.stringify(await page.eval(`(function(){
  const b=[...document.querySelectorAll('.grid-ctl-row .btn')].find(x=>(x.textContent||'').trim().indexOf('复制报单')===0)
  if(!b) return 'no-btn'
  b.click(); return 'clicked'
})()`)))
await sleep(1200)
console.log('   面板:', JSON.stringify(await page.eval(`(function(){
  const p=document.querySelector('.tb-pop-panel.copy-pop')
  if(!p) return '无面板'
  const r=p.getBoundingClientRect()
  return {可见:r.width>0, 位置:[Math.round(r.left),Math.round(r.top)], 视口内: r.left>=0 && r.right<=innerWidth && r.top>=0}
})()`)))
console.log('   关闭:', await page.eval(`(function(){document.body.click();return 1})()`))
await sleep(700)
await page.eval(`(function(){document.querySelectorAll('.pop-overlay').forEach(e=>e.click());document.querySelectorAll('.tb-pop-panel').forEach(e=>e.remove());return 1})()`)
await sleep(500)

// ② 进编辑态
console.log('\n② 进编辑态:', JSON.stringify(await page.eval(`(function(){
  const b=[...document.querySelectorAll('.card.toolbar button')].find(x=>(x.textContent||'').indexOf('改单')>=0)
  if(!b) return 'no-btn'
  b.click(); return 'clicked'
})()`)))
await sleep(9000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop,.pop-overlay').forEach(e=>{try{e.remove()}catch(_){}});return 1})()`)
await sleep(800)

console.log('   编辑态工具行:', JSON.stringify(await page.eval(`(function(){
  const gr=[...document.querySelectorAll('.grid-ctl-row')].find(g=>g.getBoundingClientRect().height>0)
  if(!gr) return '无'
  const r=gr.getBoundingClientRect()
  const fl=gr.querySelector('.tb-filters')
  const kids=fl?[...fl.children].filter(c=>c.getBoundingClientRect().width>0):[]
  const rows={}
  kids.forEach(c=>{const rr=c.getBoundingClientRect();const k=Math.round(rr.top);
    (rows[k]=rows[k]||[]).push({t:(c.textContent||'').trim().slice(0,12),right:Math.round(rr.right)})})
  const keys=Object.keys(rows).map(Number).sort((a,b)=>a-b)
  const flR=fl.getBoundingClientRect()
  return {行数:keys.length, 行高:Math.round(r.height),
    行:keys.map(k=>({控件数:rows[k].length, 富余:Math.round(flR.right-Math.max(...rows[k].map(x=>x.right))), 项:rows[k].map(x=>x.t)}))}
})()`), null, 1))

// 编辑态第二行宽度
console.log('   编辑态第二行:', JSON.stringify(await page.eval(`(function(){
  const g=document.querySelector('.tb-edit-group')
  if(!g) return '无'
  return [...g.querySelectorAll('button')].map(b=>{const c=b.cloneNode(true);c.querySelectorAll('svg').forEach(e=>e.remove());
    const r=b.getBoundingClientRect();return {文字:(c.textContent||'').trim(), 宽:Math.round(r.width), 高:Math.round(r.height), 禁用:!!b.disabled}})
})()`)))

let g = await page.eval(`(function(){const g=document.querySelector('.grid-ctl-row');const r=g.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
await page.screenshot(OUT + '/live-edit-1600.png', { clip: { x: Math.max(0, g.x - 6), y: Math.max(0, g.y - 6), width: Math.min(g.w + 12, 1600), height: Math.min(g.h + 90, 320), scale: 2 } })

// 退出编辑态（丢弃）
await page.eval(`(function(){const b=[...document.querySelectorAll('.tb-edit-group button')].find(x=>(x.textContent||'').trim().indexOf('取消')===0);if(b)b.click();return 1})()`)
await sleep(1200)
await page.eval(`(function(){const b=[...document.querySelectorAll('.modal button,.dialog button')].find(x=>(x.textContent||'').trim().indexOf('放弃')>=0);if(b)b.click();return 1})()`)

await br.close?.()
process.exit(0)
