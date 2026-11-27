const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v928 改前/改后对照图
   「改后」= 真实新版（勾上开关：行筛到 17，客户列只留 5）
   「改前」= 等价重建（同一屏、同一批行，把 16 个列按**真实列宽**放回去 + 单元格取消 display:none）
   —— 旧版的行为就是"只筛行、不筛列"，重建后像素等价，不靠手绘。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast?brand=' + encodeURIComponent('新希望'), 9000)
await sleep(14000)

const clickBox = (label) => page.eval(`(function(){
  const l = [...document.querySelectorAll('.tb-toggle')].find(x=>(x.textContent||'').indexOf(${JSON.stringify(label)})>=0)
  const i = l && l.querySelector('input[type=checkbox]'); if(!i) return 0; i.click(); return i.checked?2:1})()`)

/* ① 先量一遍「未隐藏时」每一列的真实宽度（等价重建要用它） */
const widths = await page.eval(`(function(){
  const t=document.querySelectorAll('.cross-viewport table.cross-tbl')[0]
  return [...t.querySelectorAll('colgroup col')].map(c=>c.style.width||'')
})()`)
console.log('列宽 ' + JSON.stringify(widths))

/* ② 勾上开关 → 这就是真实新版的样子 */
await clickBox('仅显示有报单'); await sleep(1800)
console.log('改后状态 ' + JSON.stringify(await page.eval(`(function(){
  const t=document.querySelectorAll('.cross-viewport table.cross-tbl')[0]
  const ths=[...t.querySelectorAll('thead th')]
  const cust=ths.filter(e=>/\\bcust-col\\b/.test(e.className||''))
  return { 可见列: ths.filter(e=>getComputedStyle(e).display!=='none').length,
           客户列可见: cust.filter(e=>getComputedStyle(e).display!=='none').length, 表宽: t.style.width }
})()`)))

const CLIP = { x: 196, y: 150, width: 1150, height: 330, scale: 2 }
await page.screenshot('/tmp/v928-ab-after.png', { clip: CLIP })

/* ③ 等价重建「改前」：同一屏同一批行，把被收起的列按真实列宽放回去 */
await page.eval(`(function(){
  const W = ${JSON.stringify(widths)}
  const tabs=[...document.querySelectorAll('.cross-viewport table.cross-tbl')]
  tabs.forEach(t=>{
    const cols=[...t.querySelectorAll('colgroup col')]
    cols.forEach((c,i)=>{ if(getComputedStyle(c).display==='none'||c.style.display==='none'){ c.style.display=''; if(W[i]) c.style.width=W[i] } })
    t.querySelectorAll('thead th, tbody td').forEach(e=>{ if(e.style.display==='none') e.style.display='' })
    const tot = cols.reduce((s,c)=>s+(parseFloat(c.style.width)||0),0)
    ;['width','minWidth','maxWidth'].forEach(k=>t.style[k]=tot+'px')
  })
  return tabs.length
})()`)
await sleep(900)
console.log('改前(重建) ' + JSON.stringify(await page.eval(`(function(){
  const t=document.querySelectorAll('.cross-viewport table.cross-tbl')[0]
  const ths=[...t.querySelectorAll('thead th')]
  const cust=ths.filter(e=>/\\bcust-col\\b/.test(e.className||''))
  return { 可见列: ths.filter(e=>getComputedStyle(e).display!=='none').length,
           客户列可见: cust.filter(e=>getComputedStyle(e).display!=='none').length, 表宽: t.style.width }
})()`)))
await page.screenshot('/tmp/v928-ab-before.png', { clip: CLIP })
await br.close?.()
console.log('ok')
