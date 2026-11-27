import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const THEME = DARK ? 'dark' : 'light'
const HOVER = DARK ? 'rgb(63, 71, 70)' : 'rgb(211, 226, 223)'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
const visit = async (hash) => {
  await page.goto(`https://hergent.cn/?t=v943b${DARK?'d':'l'}${Date.now()}#${hash}`, 9000)
  await sleep(7000)
}
const hover = async (x, y) => { await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }); await sleep(550) }
const pos = (sel, nth = 1) => page.eval(`(()=>{const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[${nth}];if(!t)return null;t.scrollIntoView({block:'center'});const td=t.children[t.children.length-1];const b=td.getBoundingClientRect();const x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2);return{x,y,hit:(document.elementFromPoint(x,y)||{}).className||''}})()`)

console.log('=== ', THEME, '===')

// BidRadar
await visit('/bid-radar')
let g = await pos('.br-tbl')
if (g) {
  await hover(g.x, g.y)
  const r = await page.eval(`(()=>{const t=[...document.querySelectorAll('.br-tbl tbody tr')].filter(x=>x.offsetHeight>0)[1];return{bg:getComputedStyle(t).backgroundColor}})()`)
  console.log('招投标雷达', JSON.stringify(r), r.bg === HOVER ? '✅' : '❌')
} else console.log('招投标雷达 ⚠️ 无数据行')

// LossAccounting：主体表（带冻结列）
await visit('/loss-accounting')
for (const [sel, label] of [['.la-tbl', '货损主体表'], ['.la-ml-tbl', '货损明细表'], ['.la-mini', '货损小表']]) {
  g = await pos(sel)
  if (!g) { console.log(label, '⚠️ 无数据行'); continue }
  await hover(g.x, g.y)
  const r = await page.eval(`(()=>{${sel==='.la-ml-tbl'?
    `const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[1];return{bg:getComputedStyle(t.children[t.children.length-1]).backgroundColor,cls:t.className}`:
    `const t=[...document.querySelectorAll('${sel} tbody tr')].filter(x=>x.offsetHeight>0)[1];return{bg:getComputedStyle(t).backgroundColor,cls:t.className,frz:t.querySelector('td.la-subj')?getComputedStyle(t.querySelector('td.la-subj')).backgroundColor:null}`}})()`)
  console.log(label, JSON.stringify(r), r.bg === HOVER && (r.frz == null || r.frz === HOVER) ? '✅' : '❌')
}

// PriceChannels
await visit('/archive/prices')
g = await pos('.pc-tb')
if (g) {
  await hover(g.x, g.y)
  const r = await page.eval(`(()=>{const t=[...document.querySelectorAll('.pc-tb tbody tr')].filter(x=>x.offsetHeight>0)[1];return{bg:getComputedStyle(t).backgroundColor,cls:t.className}})()`)
  console.log('渠道与价格', JSON.stringify(r), r.bg === HOVER ? '✅' : (r.cls.includes('dirty') ? '⚠️ 该行是脏数据态，状态色优先' : '❌'))
} else console.log('渠道与价格 ⚠️ 无数据行')

// ProductTarget
await visit('/forecast?tab=target')
g = await pos('.pt-tbl')
if (g) {
  await hover(g.x, g.y)
  const r = await page.eval(`(()=>{const t=[...document.querySelectorAll('.pt-tbl tbody tr')].filter(x=>x.offsetHeight>0)[1];return{bg:getComputedStyle(t).backgroundColor,cls:t.className}})()`)
  console.log('商品目标', JSON.stringify(r), r.bg === HOVER ? '✅' : (r.cls.includes('pt-row-open') ? '⚠️ 该行是展开态，状态色优先' : '❌'))
} else console.log('商品目标 ⚠️ 无数据行')

await br.close()
