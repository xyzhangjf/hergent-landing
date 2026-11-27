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

const MEASURE = `(function(){
  const gr=document.querySelector('.grid-ctl-row'); if(!gr) return {err:'no-row'}
  const fl=gr.querySelector('.tb-filters')
  const tail=gr.querySelector('.grid-tail')
  const cs=getComputedStyle(gr)
  const csF=fl?getComputedStyle(fl):null
  const kids=fl?[...fl.children].filter(c=>c.getBoundingClientRect().width>0):[]
  const items=kids.map(c=>{
    const r=c.getBoundingClientRect()
    const st=getComputedStyle(c)
    return {t:(c.textContent||'').trim().slice(0,14), w:Math.round(r.width*10)/10, left:Math.round(r.left), right:Math.round(r.right),
            top:Math.round(r.top), gapL:st.marginLeft, pad:st.paddingLeft+'/'+st.paddingRight, fs:st.fontSize}
  })
  const grR=gr.getBoundingClientRect()
  const flR=fl?fl.getBoundingClientRect():null
  const tailR=tail?tail.getBoundingClientRect():null
  return {
    行gap:cs.gap, 行内padding:cs.paddingLeft+' '+cs.paddingRight,
    筛组gap:csF?csF.gap:null, 筛组pad:csF?csF.paddingLeft+' '+csF.paddingRight:null,
    行容器:[Math.round(grR.left),Math.round(grR.right),Math.round(grR.width),Math.round(grR.height)],
    筛组:[flR?Math.round(flR.left):0, flR?Math.round(flR.right):0, flR?Math.round(flR.width):0],
    尾组: tailR?[Math.round(tailR.left),Math.round(tailR.right),Math.round(tailR.width)]:null,
    控件: items
  }
})()`

for (const w of [1600, 1440, 1366]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  const m = await page.eval(MEASURE)
  console.log(`\n===== ${w} =====`)
  console.log('行容器', m.行容器, '行gap', m.行gap, '筛组gap', m.筛组gap)
  console.log('筛组', m.筛组, '尾组', m.尾组)
  const rows = {}
  for (const it of m.控件) (rows[it.top] = rows[it.top] || []).push(it)
  for (const k of Object.keys(rows).map(Number).sort((a, b) => a - b)) {
    const arr = rows[k]
    console.log(`  row top=${k}  最右=${Math.max(...arr.map(x => x.right))}  宽合计=${arr.reduce((s, x) => s + x.w, 0).toFixed(1)}`)
    for (const it of arr) console.log(`      ${String(it.w).padStart(6)}  [${it.left}..${it.right}]  ${it.t}`)
  }
}

// 回 1600 截图
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1200)
const gr = await page.eval(`(function(){const g=document.querySelector('.grid-ctl-row');const r=g.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
await page.screenshot(OUT + '/before-1600.png', { clip: { x: Math.max(0, gr.x - 4), y: Math.max(0, gr.y - 4), width: Math.min(gr.w + 8, 1600), height: Math.min(gr.h + 8, 300), scale: 2 } })
console.log('\n截图 → ' + OUT + '/before-1600.png')

await br.close?.()
process.exit(0)
