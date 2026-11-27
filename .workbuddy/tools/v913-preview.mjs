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
    (rows[k]=rows[k]||[]).push({t:(c.textContent||'').trim().slice(0,12),w:Math.round(r.width*10)/10,left:Math.round(r.left),right:Math.round(r.right)})})
  const keys=Object.keys(rows).map(Number).sort((a,b)=>a-b)
  const flR=fl.getBoundingClientRect(); const grR=gr.getBoundingClientRect()
  return {行数:keys.length, 行高:Math.round(grR.height),
    筛组可用:Math.round(flR.width), 内容最右:Math.max(...kids.map(c=>Math.round(c.getBoundingClientRect().right))),
    行:keys.map(k=>({top:k, 控件数:rows[k].length, 最右:Math.max(...rows[k].map(x=>x.right)),
      富余: Math.round(flR.right - Math.max(...rows[k].map(x=>x.right))),
      项:rows[k].map(x=>x.t+'('+x.w+')')}))}
})()`

for (const w of [1600, 1440, 1366]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  console.log(`\n===== ${w} 改前 =====`)
  console.log(JSON.stringify(await page.eval(REPORT), null, 1))
}

// ---- 注入 v913 新样式（模拟，不动线上文件）----
await page.eval(`(function(){
  const st=document.createElement('style'); st.id='v913-preview'
  st.textContent = [
    '.grid-ctl-row{gap:6px !important}',
    '.grid-ctl-row>.tb-filters{gap:6px !important}',
    '.grid-ctl-row>.tb-filters .btn-sm{padding-left:10px !important;padding-right:10px !important}',
    '.grid-ctl-row>.tb-filters .tb-toggle{padding-left:10px !important;padding-right:10px !important}'
  ].join('\\n')
  document.head.appendChild(st)
  // 文案：把「仅内部员工报单」换成「仅员工报单」
  let n=0
  document.querySelectorAll('.grid-ctl-row .tb-toggle').forEach(l=>{
    if((l.textContent||'').indexOf('仅内部员工报单')>=0){
      const tw=document.createTreeWalker(l, NodeFilter.SHOW_TEXT)
      let node; while(node=tw.nextNode()){ if(node.nodeValue.indexOf('仅内部员工报单')>=0){ node.nodeValue=node.nodeValue.replace('仅内部员工报单','仅员工报单'); n++ } }
    }
  })
  return n
})()`)
await sleep(800)

for (const w of [1600, 1440, 1366]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  console.log(`\n===== ${w} 改后（预演）=====`)
  console.log(JSON.stringify(await page.eval(REPORT), null, 1))
}

// 1600 截图
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1200)
const gr = await page.eval(`(function(){const g=document.querySelector('.grid-ctl-row');const r=g.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
await page.screenshot(OUT + '/preview-after-1600.png', { clip: { x: Math.max(0, gr.x - 6), y: Math.max(0, gr.y - 6), width: Math.min(gr.w + 12, 1600), height: Math.min(gr.h + 12, 300), scale: 2 } })
console.log('\n截图 → ' + OUT + '/preview-after-1600.png')

await br.close?.()
process.exit(0)
