const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* 量「横向滚动条 / 合计行」的真实几何关系（只读，不改任何东西）。
   要回答三件事：
     ① 滚动条是不是真的落在合计行上方（viewport 底边 ≈ 滚动条顶边，pin 顶边 > viewport 底边）；
     ② 横向确实溢出吗（表格宽 > 容器宽）；
     ③ 编辑态（.edit-grid-wrap + .edit-summary）是不是同一个结构。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

const MEASURE = `(function(tag){
  const vp=document.querySelector('.cross-viewport') || document.querySelector('.edit-grid-wrap')
  const pin=document.querySelector('.pin') || document.querySelector('.edit-summary')
  const tbl=(vp&&vp.querySelector('table'))||null
  if(!vp) return {tag, err:'no-viewport'}
  const r=vp.getBoundingClientRect(), pr=pin?pin.getBoundingClientRect():null
  const cs=getComputedStyle(vp)
  return {
    tag,
    视口: innerWidth+'x'+innerHeight,
    滚动容器: {cls: vp.className, rect:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
              底边: Math.round(r.bottom)},
    横向滚动条高: vp.offsetHeight - vp.clientHeight,
    纵向滚动条宽: vp.offsetWidth - vp.clientWidth,
    表格宽: tbl?Math.round(tbl.getBoundingClientRect().width):null,
    容器内容宽: vp.clientWidth,
    横向溢出: tbl ? Math.round(tbl.getBoundingClientRect().width) - vp.clientWidth : null,
    scrollLeft: vp.scrollLeft,
    overflow: cs.overflowX + '/' + cs.overflowY,
    合计行: pin ? {cls: pin.className, 顶边: Math.round(pr.top), 高: Math.round(pr.height),
                   在容器内: vp.contains(pin)} : null,
    间距_容器底到合计顶: pr ? Math.round(pr.top - r.bottom) : null
  }
})`

console.log('===== 查看态 =====')
console.log(JSON.stringify(await page.eval(`${MEASURE}('view')`), null, 1))

// 滚到最右，确认真的能横滚
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); if(!vp) return 0; vp.scrollLeft=99999; return vp.scrollLeft})()`)
await sleep(600)
console.log('\n滚到最右后 scrollLeft =', await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); return vp?vp.scrollLeft:null})()`))

// 切改单态
await page.eval(`(function(){const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='改单'); if(b)b.click(); return !!b})()`)
await sleep(5000)
console.log('\n===== 改单态 =====')
console.log(JSON.stringify(await page.eval(`${MEASURE}('edit')`), null, 1))

await br.close?.()
process.exit(0)
