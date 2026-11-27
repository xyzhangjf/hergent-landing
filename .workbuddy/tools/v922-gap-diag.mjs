const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v922 诊断：合计条与横向滚动条之间是否漏缝（透过缝隙看到商品名称） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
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
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await sleep(400)

const M = `(function(){
  const vp=document.querySelector('.cross-viewport')
  const bar=document.querySelector('.col-total-bar')
  const t=document.querySelector('.col-total-bar table')
  const inner=document.querySelector('.col-total-vp')
  const tb=vp.querySelector('table.cross-tbl')
  const r=x=>x?x.getBoundingClientRect():null
  const rv=r(vp), rb=r(bar), rt=r(t), ri=r(inner), rtb=r(tb)
  const cs=x=>x?getComputedStyle(x):null
  const cv=cs(vp), cb=cs(bar)
  // 表体最后一行的位置（正常流，不是 sticky）
  const trs=[...tb.querySelectorAll('tbody tr')].filter(x=>!x.classList.contains('vs-spacer'))
  const lastTr=trs[trs.length-1]
  return {
    容器: {top:Math.round(rv.top), bottom:Math.round(rv.bottom), h:Math.round(rv.height),
           clientH:vp.clientHeight, offsetH:vp.offsetHeight, 滚动条高:vp.offsetHeight-vp.clientHeight,
           横滚条宽:vp.offsetWidth-vp.clientWidth,
           padding:cv.padding, borderB:cv.borderBottomWidth,
           scrollTop:vp.scrollTop, scrollH:vp.scrollHeight},
    合计条: {top:Math.round(rb.top), bottom:Math.round(rb.bottom), h:rb.height,
             bottom样式:cb.bottom, position:cb.position, zIndex:cb.zIndex, bg:cb.backgroundColor,
             padding:cb.padding, margin:cb.margin, borderT:cb.borderTopWidth, overflow:cb.overflow},
    内层: {top:Math.round(ri.top), bottom:Math.round(ri.bottom), h:ri.height, overflow:cs(inner).overflow},
    合计表: {top:Math.round(rt.top), bottom:Math.round(rt.bottom), h:rt.height},
    表体表: {top:Math.round(rtb.top), bottom:Math.round(rtb.bottom), h:Math.round(rtb.height)},
    最后行: {top:Math.round(r(lastTr).top), bottom:Math.round(r(lastTr).bottom), h:r(lastTr).height},
    缝: {合计底到容器内容底: Math.round(vp.getBoundingClientRect().bottom - (vp.offsetHeight-vp.clientHeight) - rb.bottom)},
    合计TD高: (function(){const td=bar.querySelector('td'); const r2=td.getBoundingClientRect(); const c=getComputedStyle(td); return {h:r2.height, padding:c.padding, font:c.fontSize, lineH:c.lineHeight}})(),
    合计TR高: (function(){const tr=bar.querySelector('tr'); return tr.getBoundingClientRect().height})()
  }
})()`.replace(/`/g, '')
console.log('== 初始（未滚动）==')
console.log(JSON.stringify(await page.eval(M), null, 1))

// 滚到中部
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=260;return vp.scrollTop})()`)
await sleep(900)
console.log('== 滚到 scrollTop=260 ==')
console.log(JSON.stringify(await page.eval(M), null, 1))
await page.screenshot('/tmp/v922-mid.png')

// 滚到底
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=vp.scrollHeight;return vp.scrollTop})()`)
await sleep(900)
console.log('== 滚到底 ==')
console.log(JSON.stringify(await page.eval(M), null, 1))
await page.screenshot('/tmp/v922-bottom.png')

await br.close?.()
process.exit(0)
