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

const REPORT = `(function(){
  const gr=document.querySelector('.grid-ctl-row'); if(!gr) return {err:'no-row'}
  const fl=gr.querySelector('.tb-filters'); const tail=gr.querySelector('.grid-tail')
  const kids=fl?[...fl.children].filter(c=>c.getBoundingClientRect().width>0):[]
  const rows={}
  kids.forEach(c=>{const r=c.getBoundingClientRect();const k=Math.round(r.top);
    (rows[k]=rows[k]||[]).push({t:(c.textContent||'').trim().slice(0,12),w:Math.round(r.width*10)/10,right:Math.round(r.right)})})
  const keys=Object.keys(rows).map(Number).sort((a,b)=>a-b)
  const flR=fl.getBoundingClientRect(); const grR=gr.getBoundingClientRect()
  const toggles=[...gr.querySelectorAll('.tb-toggle')].map(l=>(l.textContent||'').trim())
  const csF=getComputedStyle(fl)
  const btn=gr.querySelector('.tb-filters .btn-sm')
  const tg=gr.querySelector('.tb-toggle')
  return {行数:keys.length, 行高:Math.round(grR.height), 筛组gap:csF.gap,
    按钮内边距:btn?getComputedStyle(btn).paddingLeft+'/'+getComputedStyle(btn).paddingRight:null,
    勾选框内边距:tg?getComputedStyle(tg).paddingLeft+'/'+getComputedStyle(tg).paddingRight:null,
    勾选框文案:toggles, 旧文案残留: toggles.some(t=>t.indexOf('仅内部员工')>=0),
    行:keys.map(k=>({top:k, 控件数:rows[k].length, 最右:Math.max(...rows[k].right||[0]),
      富余:Math.round(flR.right-Math.max(...rows[k].map(x=>x.right))),
      项:rows[k].map(x=>x.t)}))}
})()`

console.log('\n########## 查看态 ##########')
for (const w of [1600, 1440, 1366, 1280]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1300)
  const r = await page.eval(REPORT)
  console.log(`\n--- ${w} ---`)
  console.log(`行数=${r.行数} 行高=${r.行高} 筛组gap=${r.筛组gap} 按钮pad=${r.按钮内边距} 勾选pad=${r.勾选框内边距}`)
  console.log(`勾选框文案=${JSON.stringify(r.勾选框文案)} 旧文案残留=${r.旧文案残留}`)
  for (const row of r.行) console.log(`  row top=${row.top} 控件=${row.控件数} 最右=${row.最右} 富余=${row.富余} :: ${row.项.join(' | ')}`)
}

// 1600 截图
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1300)
let g = await page.eval(`(function(){const g=document.querySelector('.grid-ctl-row');const r=g.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
await page.screenshot(OUT + '/live-1600.png', { clip: { x: Math.max(0, g.x - 6), y: Math.max(0, g.y - 6), width: Math.min(g.w + 12, 1600), height: Math.min(g.h + 12, 300), scale: 2 } })

// 全屏态：检查本行控件是否仍可见、有没有被压下表格
console.log('\n########## 全屏态 ##########')
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');const b=document.querySelector('.grid-fs-btn');if(b)b.click();return 1})()`)
await sleep(2500)
console.log(JSON.stringify(await page.eval(`(function(){
  const gr=document.querySelector('.grid-ctl-row'); if(!gr) return {err:'no-row'}
  const r=gr.getBoundingClientRect(); const th=document.querySelector('.cross-tbl thead')
  const btn=gr.querySelector('.tb-filters .btn-sm')
  const tail=gr.querySelector('.grid-tail')
  return {行高:Math.round(r.height), 行底:Math.round(r.bottom),
    表头top: th?Math.round(th.getBoundingClientRect().top):null,
    按钮pad:btn?getComputedStyle(btn).paddingLeft:null,
    尾组可见: tail? (tail.getBoundingClientRect().height>0):null,
    尾组bottom: tail?Math.round(tail.getBoundingClientRect().bottom):null}
})()`), null, 1))
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false })
await sleep(1500)
console.log('全屏 1366:', JSON.stringify(await page.eval(`(function(){
  const gr=document.querySelector('.grid-ctl-row'); if(!gr) return {err:'no-row'}
  const r=gr.getBoundingClientRect(); const tail=gr.querySelector('.grid-tail')
  const th=document.querySelector('.cross-tbl thead')
  return {行高:Math.round(r.height), 行底:Math.round(r.bottom), 表头top: th?Math.round(th.getBoundingClientRect().top):null,
          尾组bottom: tail?Math.round(tail.getBoundingClientRect().bottom):null}
})()`)))
await page.screenshot(OUT + '/live-fs-1366.png', { clip: { x: 0, y: 0, width: 1366, height: 300, scale: 1 } })
await page.eval(`(function(){const b=document.querySelector('.grid-fs-btn');if(b)b.click();return 1})()`)
await sleep(1500)

await br.close?.()
process.exit(0)
