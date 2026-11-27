const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911c 只读量化实验：临时注入 CSS 隐藏工具栏图标（不落盘、不改代码），
   实测「现状 / 去图标」两态下工具栏宽度、是否折行，并出对比图。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v911'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(12000)
await page.eval(`(function(){
  const sel = document.querySelector('.sel-period'); if(!sel) return 'no-sel'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月16日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`)
await sleep(11000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

const MEASURE_ALL = `(function(){
  const q = s => document.querySelector(s)
  const tb = q('.card.toolbar')
  const gr = q('.grid-ctl-row')
  const btnW = e => { const r=e.getBoundingClientRect(); return Math.round(r.width) }
  const rowH = e => e ? Math.round(e.getBoundingClientRect().height) : 0
  // 主工具栏第一个 group 的按钮总宽
  const sum = host => host ? [...host.querySelectorAll('button.btn,button.grp-btn')].reduce((a,b)=>a+btnW(b),0) : 0
  return {
    toolbarH: rowH(tb),
    toolbarW: tb ? btnW(tb) : 0,
    toolbarBtnsW: sum(tb),
    ctlH: rowH(gr),
    ctlBtnsW: sum(gr),
    vw: innerWidth
  }
})()`

const CSS_HIDE = `.card.toolbar button.btn>svg.ico,
.grid-ctl-row button.btn>svg.ico,
.tb-edit-group button.btn>svg.ico { display:none !important; }
.card.toolbar button.btn, .grid-ctl-row button.btn, .tb-edit-group button.btn { gap:0 !important; }`

for (const vw of [1600, 1440, 1366]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: vw, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1200)
  const before = await page.eval(MEASURE_ALL)
  // 注入隐藏
  await page.eval(`(function(css){
    let s=document.getElementById('v911-hide'); if(!s){s=document.createElement('style');s.id='v911-hide';document.head.appendChild(s)}
    s.textContent=css; return 1
  })(${JSON.stringify(CSS_HIDE)})`)
  await sleep(800)
  const after = await page.eval(MEASURE_ALL)
  await page.eval(`(function(){const s=document.getElementById('v911-hide'); if(s) s.textContent=''; return 1})()`)
  await sleep(500)
  console.log(`\n=== 视口 ${vw} ===`)
  console.log('  现状:  toolbar 高', before.toolbarH, '| 按钮合计宽', before.toolbarBtnsW, '| ctl 行高', before.ctlH, '| ctl 按钮合计', before.ctlBtnsW)
  console.log('  去图标: toolbar 高', after.toolbarH, '| 按钮合计宽', after.toolbarBtnsW, '| ctl 行高', after.ctlH, '| ctl 按钮合计', after.ctlBtnsW)
  console.log(`  省宽: 主栏 ${before.toolbarBtnsW - after.toolbarBtnsW}px | 表体行 ${before.ctlBtnsW - after.ctlBtnsW}px`)
}

/* 出对比图（1600 与 1366 两档） */
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await sleep(1200)
const rect = await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
  if(!tb||!gr) return null
  const a=tb.getBoundingClientRect(), b=gr.getBoundingClientRect()
  return {x:0, y:Math.round(a.y-4), w:1600, h:Math.round(b.bottom-a.y+10)}
})()`)
if (rect) {
  await page.screenshot(OUT + '/7-compare-BEFORE.png', { clip: { x: 0, y: rect.y, width: rect.w, height: rect.h, scale: 2 } })
  await page.eval(`(function(css){
    let s=document.getElementById('v911-hide'); if(!s){s=document.createElement('style');s.id='v911-hide';document.head.appendChild(s)}
    s.textContent=css; return 1
  })(${JSON.stringify(CSS_HIDE)})`)
  await sleep(900)
  await page.screenshot(OUT + '/8-compare-AFTER.png', { clip: { x: 0, y: rect.y, width: rect.w, height: rect.h, scale: 2 } })
  await page.eval(`(function(){const s=document.getElementById('v911-hide'); if(s) s.remove(); return 1})()`)
  console.log('\n对比图: 7-compare-BEFORE.png / 8-compare-AFTER.png')
}

await br.close?.()
process.exit(0)
