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

const clickEdit = `(function(){
  const cands=[...document.querySelectorAll('button')].filter(b=>(b.textContent||'').trim().indexOf('改单')===0)
  if(!cands.length) return 'no-btn:'+[...document.querySelectorAll('.card.toolbar button')].map(x=>(x.textContent||'').trim()).join('|')
  const b=cands[0]
  b.click(); return 'clicked:'+b.className
})()`
console.log('点改单 →', await page.eval(clickEdit))
await sleep(12000)

console.log('是否编辑态:', await page.eval(`(function(){
  const has=[...document.querySelectorAll('button')].some(b=>(b.textContent||'').trim()==='取消')
  const eg=document.querySelectorAll('.tb-edit-group').length
  return {有取消按钮:has, editGroup数:eg}
})()`))

const REPORT = `(function(){
  const grs=[...document.querySelectorAll('.grid-ctl-row')].filter(g=>g.getBoundingClientRect().height>0)
  const gr=grs[0]; if(!gr) return {err:'无可见工具行'}
  const r=gr.getBoundingClientRect()
  const fl=gr.querySelector('.tb-filters')
  const kids=fl?[...fl.children].filter(c=>c.getBoundingClientRect().width>0):[]
  const rows={}
  kids.forEach(c=>{const rr=c.getBoundingClientRect();const k=Math.round(rr.top);
    (rows[k]=rows[k]||[]).push({t:(c.textContent||'').trim().slice(0,12),right:Math.round(rr.right),w:Math.round(rr.width)})})
  const keys=Object.keys(rows).map(Number).sort((a,b)=>a-b)
  const flR=fl.getBoundingClientRect()
  return {行数:keys.length, 行高:Math.round(r.height), 筛组可用:Math.round(flR.width),
    行:keys.map(k=>({控件数:rows[k].length, 富余:Math.round(flR.right-Math.max(...rows[k].map(x=>x.right))),
      项:rows[k].map(x=>x.t+'('+x.w+')')}))}
})()`

for (const w of [1600, 1440, 1366]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1400)
  console.log(`\n--- 编辑态 ${w} ---`)
  console.log(JSON.stringify(await page.eval(REPORT), null, 1))
}

await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1400)
const g = await page.eval(`(function(){const gs=[...document.querySelectorAll('.grid-ctl-row')].filter(x=>x.getBoundingClientRect().height>0);const r=gs[0].getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
await page.screenshot(OUT + '/live-edit-1600.png', { clip: { x: Math.max(0, g.x - 6), y: Math.max(0, g.y - 6), width: Math.min(g.w + 12, 1600), height: Math.min(g.h + 12, 300), scale: 2 } })
console.log('\n截图 → ' + OUT + '/live-edit-1600.png')

// 编辑态第二行（页头 .tb-edit-group 与表体那条）
console.log('\n编辑组按钮:', JSON.stringify(await page.eval(`(function(){
  return [...document.querySelectorAll('.tb-edit-group')].map(g=>{
    const r=g.getBoundingClientRect()
    return {可见:r.height>0, top:Math.round(r.top), 按钮:[...g.querySelectorAll('button')].map(b=>{
      const c=b.cloneNode(true);c.querySelectorAll('svg').forEach(e=>e.remove())
      const rr=b.getBoundingClientRect()
      return (c.textContent||'').trim()+'('+Math.round(rr.width)+')'})}
  })
})()`)))

await br.close?.()
process.exit(0)
