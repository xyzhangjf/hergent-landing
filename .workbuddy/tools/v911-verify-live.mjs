const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v911 线上验收：图标清理后逐项核对（只读）
   检查：① 表体行 4 按钮已无前置图标 ② 工具箱 8 项文字左边缘对齐
        ③ 编辑态第二行 5 按钮宽度一致 ④ 1366 下折行消失 ⑤ 必留图标仍在 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/tmp/v911'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token)
  if(tk) localStorage.setItem('hg_token', tk); return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(12000)
await page.eval(`(function(){
  const sel=document.querySelector('.sel-period'); if(!sel) return 0
  const o=[...sel.options].find(x=>(x.textContent||'').indexOf('11月16日')>=0); if(!o) return 0
  const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel,o.value); sel.dispatchEvent(new Event('change',{bubbles:true})); return 1
})()`)
await sleep(11000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

console.log('版本核对:', await page.eval(`(function(){
  const s=[...document.querySelectorAll('script[src]')].map(x=>x.getAttribute('src'))
  return s.filter(x=>x.indexOf('index-')>=0).join(',')
})()`))

/* ① 表体工具行：每个 btn 是否有图标 */
const ctl = await page.eval(`(function(){
  const host=document.querySelector('.grid-ctl-row')
  if(!host) return {err:'no-row'}
  const out=[]
  for(const b of host.querySelectorAll('button.btn')){
    const r=b.getBoundingClientRect(); if(!r.width) continue
    const svgs=[...b.querySelectorAll('svg')].map(s=>{
      // 用首段 path 判断是不是 chevron
      const d=(s.querySelector('path')||{}).getAttribute? (s.querySelector('path').getAttribute('d')||'') : ''
      return d.indexOf('m6 9 6 6 6-6')===0||d.indexOf('M6 9l6 6 6-6')===0 ? 'chevron' : 'icon'
    })
    const clone=b.cloneNode(true); clone.querySelectorAll('svg').forEach(e=>e.remove())
    out.push({文字:(clone.textContent||'').replace(/\\s+/g,' ').trim().slice(0,12), 图标:svgs.filter(x=>x==='icon').length, 箭头:svgs.filter(x=>x==='chevron').length, 宽:Math.round(r.width)})
  }
  return {n:out.length, items:out, rowH:Math.round(host.getBoundingClientRect().height)}
})()`)
console.log('\n① 表体工具行（图标数应为 0）:')
console.log(JSON.stringify(ctl, null, 0))

/* ② 工具箱 8 项文字左边缘是否对齐 */
const adv = await page.eval(`(function(){
  const b=[...document.querySelectorAll('.tb-act button')].find(x=>(x.textContent||'').trim().indexOf('改单')===0)
  return b?'found':'no'
})()`)
const entered = await page.eval(`(function(){
  const btns=[...document.querySelectorAll('.card.toolbar button')]
  const b=btns.find(x=>(x.textContent||'').trim().indexOf('改单')===0)
  if(!b) return 'no-btn'; b.click(); return 'clicked'
})()`)
await sleep(9000)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

console.log('\n② 编辑态第二行 + 表体行:')
console.log(JSON.stringify(await page.eval(`(function(){
  const out={}
  const eg=document.querySelector('.tb-edit-group')
  out.editGroup = eg? [...eg.querySelectorAll('button')].map(b=>{
    const r=b.getBoundingClientRect(); const clone=b.cloneNode(true); clone.querySelectorAll('svg').forEach(e=>e.remove())
    return {文字:(clone.textContent||'').trim(), 宽:Math.round(r.width), 图标:b.querySelectorAll('svg').length}
  }) : null
  const gr=document.querySelector('.grid-ctl-row')
  out.ctlRowH = gr? Math.round(gr.getBoundingClientRect().height) : 0
  out.ctlIcons = gr? [...gr.querySelectorAll('button.btn')].filter(b=>{
    const svg=b.querySelector('svg'); if(!svg) return false
    const d=(svg.querySelector('path')||{}).getAttribute? (svg.querySelector('path').getAttribute('d')||'') : ''
    return d.indexOf('m6 9 6 6 6-6')<0 && d.indexOf('M6 9l6 6 6-6')<0
  }).map(b=>{const c=b.cloneNode(true);c.querySelectorAll('svg').forEach(e=>e.remove());return (c.textContent||'').trim().slice(0,10)}) : []
  return out
})()`), null, 0))

/* ③ 工具箱弹层文字左边缘 */
const advClicked = await page.eval(`(function(){
  const b=[...document.querySelectorAll('.tb-act button')].find(x=>(x.textContent||'').trim().indexOf('工具箱')>=0)
  if(!b) return 'no-btn'; b.click(); return 'clicked'
})()`)
await sleep(1200)
const panel = await page.eval(`(function(){
  const p=document.querySelector('.tb-pop-panel'); if(!p) return {err:'no-panel'}
  const items=[...p.querySelectorAll('button.grp-btn')]
  if(!items.length) return {err:'no-items'}
  // 文字左边缘 = 按钮左 + padding + 可能图标宽度 + gap
  const rows=items.map(b=>{
    const r=b.getBoundingClientRect()
    const svg=b.querySelector('svg')
    const sr=svg?svg.getBoundingClientRect():null
    const clone=b.cloneNode(true); clone.querySelectorAll('svg').forEach(e=>e.remove())
    const txt=(clone.textContent||'').trim()
    // 用 Range 量文字真实起点
    const tn=[...b.childNodes].find(n=>n.nodeType===3 && n.textContent.trim())
    let tx=null
    if(tn){const rg=document.createRange();rg.selectNodeContents(tn);tx=Math.round(rg.getBoundingClientRect().left)}
    return {文字:txt.slice(0,10), 有图标:!!svg, 文字左:tx}
  })
  return {n:rows.length, rows}
})()`)
console.log('\n③ 工具箱弹层（文字左边缘应完全一致）:')
console.log(JSON.stringify(panel, null, 0))

/* 截图 */
const r1 = await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'); const r=tb.getBoundingClientRect()
  return {y:Math.round(r.y-6), h:Math.min(Math.round(r.height+12),260)}
})()`)
await page.screenshot(OUT + '/10-live-edit-toolbar.png', { clip: { x:0, y:r1.y, width:1600, height:r1.h, scale:2 } })
const pp = await page.eval(`(function(){
  const e=document.querySelector('.tb-pop-panel'); if(!e) return null
  const r=e.getBoundingClientRect(); return {x:Math.max(0,Math.round(r.x-8)),y:Math.max(0,Math.round(r.y-8)),w:Math.round(r.width+16),h:Math.round(r.height+16)}
})()`)
if (pp) await page.screenshot(OUT + '/11-live-adv-panel.png', { clip: { x:pp.x, y:pp.y, width:pp.w, height:pp.h, scale:2 } })

/* 退出编辑态 */
await page.eval(`(function(){
  const b=[...document.querySelectorAll('.tb-edit-group button')].find(x=>(x.textContent||'').trim()==='取消')
  if(b) b.click(); return 1
})()`)
await sleep(4000)

/* ④ 1366 折行检查 */
for (const vw of [1600, 1440, 1366]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: vw, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(1500)
  const h = await page.eval(`(function(){
    const gr=document.querySelector('.grid-ctl-row'); const tb=document.querySelector('.card.toolbar')
    return {ctl: gr?Math.round(gr.getBoundingClientRect().height):0, tb: tb?Math.round(tb.getBoundingClientRect().height):0}
  })()`)
  console.log(`④ 视口 ${vw}: 表体行 ${h.ctl}px（改前 1366=114/其余=74）, 主栏 ${h.tb}px`)
}
const r2 = await page.eval(`(function(){
  const tb=document.querySelector('.card.toolbar'), gr=document.querySelector('.grid-ctl-row')
  const a=tb.getBoundingClientRect(), b=gr.getBoundingClientRect()
  return {y:Math.round(a.y-4), h:Math.round(b.bottom-a.y+10)}
})()`)
await page.screenshot(OUT + '/12-live-1366.png', { clip: { x:0, y:r2.y, width:1366, height:r2.h, scale:2 } })

console.log('\n截图: 10-live-edit-toolbar / 11-live-adv-panel / 12-live-1366')
await br.close?.()
process.exit(0)
