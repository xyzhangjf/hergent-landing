const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v926c 诊断「键盘快捷键」浮层的真实 DOM 归属，便于在截图前精确隐藏 */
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
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){
  const b=[...document.querySelectorAll('button,a')].find(x=>(x.textContent||'').trim()==='改单')
  if(b) b.click(); return b?1:0})()`)
await sleep(8000)

console.log('A. 含「键盘快捷键」的直系文字元素 ' + JSON.stringify(await page.eval(`(function(){
  const out=[]
  ;[...document.querySelectorAll('*')].forEach(e=>{
    let own=''
    for(const n of e.childNodes) if(n.nodeType===3) own+=n.textContent
    if(own.trim().indexOf('键盘快捷键')>=0){
      const cs=getComputedStyle(e)
      out.push({tag:e.tagName, cls:(e.className||'').toString().slice(0,80), pos:cs.position, z:cs.zIndex})
    }
  })
  return out.slice(0,6)
})()`)))

console.log('B. 全页 fixed 大块 ' + JSON.stringify(await page.eval(`(function(){
  const out=[]
  ;[...document.querySelectorAll('body *')].forEach(e=>{
    const cs=getComputedStyle(e)
    if(cs.position!=='fixed'&&cs.position!=='absolute') return
    const r=e.getBoundingClientRect()
    if(r.width<500||r.height<300) return
    if(cs.display==='none'||cs.visibility==='hidden') return
    out.push({cls:(e.className||'').toString().slice(0,70), w:Math.round(r.width), h:Math.round(r.height),
              x:Math.round(r.x), y:Math.round(r.y), z:cs.zIndex, bg:cs.backgroundColor})
  })
  return out.slice(0,10)
})()`)))

console.log('C. Esc 是否关得掉 ' + JSON.stringify(await page.eval(`(function(){
  const before = [...document.querySelectorAll('*')].some(e=>{let t='';for(const n of e.childNodes) if(n.nodeType===3)t+=n.textContent;return t.trim().indexOf('键盘快捷键')>=0})
  return {关闭前存在:before}
})()`)))

console.log('D. 网格视口尺寸/行数 ' + JSON.stringify(await page.eval(`(function(){
  const vp=document.querySelector('.edit-grid-wrap')
  const tbl=document.querySelector('.edit-grid-wrap table')
  return {视口:vp?{w:vp.clientWidth,h:vp.clientHeight,st:vp.scrollTop,sh:vp.scrollHeight}:null,
          表格:tbl?Math.round(tbl.getBoundingClientRect().width):null,
          行数:document.querySelectorAll('.edit-grid-wrap tbody tr').length,
          首格: (function(){const el=document.querySelector('.edit-grid-wrap input.cell-qty'); if(!el) return null; const r=el.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y)}})()}
})()`)))

await br.close?.()
