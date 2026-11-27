const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v917 实验 2：把「逐列合计条」搬进滚动容器 + sticky 吸底后，
   横滚时它是否自动与表头列对齐（不再依赖 --foot-sl 位移）？
   只操作克隆体，不碰 Vue 真节点。三个位置各量一次对齐误差：0 / 700 / 最右。
*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v917'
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

/* 搬进容器 */
const setup = await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'); const bar=document.querySelector('.col-total-bar')
  if(!vp||!bar) return {err:'missing', hasVp:!!vp, hasBar:!!bar}
  document.getElementById('bar-clone')?.remove()
  const c=bar.cloneNode(true); c.id='bar-clone'
  c.style.cssText='position:sticky;bottom:0;left:auto;z-index:6;width:max-content;min-width:100%;'
    +'max-width:none;margin-top:0;background:var(--bg4,#f4f6f7);--foot-sl:0px'
  vp.appendChild(c)
  bar.style.visibility='hidden'
  const t=c.querySelector('.col-total-vp>table')
  if(t) t.style.transform='none'
  // 容器底部留出合计条高度，避免遮住最后一行
  vp.style.paddingBottom = Math.round(c.getBoundingClientRect().height) + 'px'
  return {ok:true, 克隆宽:Math.round(c.getBoundingClientRect().width), 表格宽:Math.round(vp.querySelector('table').getBoundingClientRect().width), 高度:Math.round(c.getBoundingClientRect().height)}
})()`)
console.log('搬入结果:', JSON.stringify(setup))
await sleep(500)

const ALIGN = `(function(sl){
  const vp=document.querySelector('.cross-viewport')
  vp.scrollLeft=sl
  const ths=[...vp.querySelectorAll('thead th')]
  const bar=document.getElementById('bar-clone')
  const tds=[...bar.querySelectorAll('.col-total td')]
  const out=[]
  for(let i=0;i<Math.min(ths.length,tds.length);i++){
    const a=ths[i].getBoundingClientRect(), b=tds[i].getBoundingClientRect()
    if(a.width<1||b.width<1) continue
    out.push({i, 列:ths[i].textContent.trim().slice(0,6), 表头x:Math.round(a.left), 合计x:Math.round(b.left), 差:Math.round(b.left-a.left), 宽差:Math.round(b.width-a.width)})
  }
  const nonZero=out.filter(o=>Math.abs(o.差)>2)
  return {scrollLeft:vp.scrollLeft, 列数:out.length, 错位列数:nonZero.length, 前6列:out.slice(0,6), 错位样例:nonZero.slice(0,5),
          可见: bar.getBoundingClientRect().top>0}
})`

for (const sl of [0, 700, 99999]) {
  const r = await page.eval(`${ALIGN}(${sl})`)
  console.log(`\n===== scrollLeft=${sl} =====`)
  console.log(JSON.stringify(r, null, 1))
  await sleep(500)
}

await page.eval(`(function(){const vp=document.querySelector('.cross-viewport'); vp.scrollLeft=700; vp.scrollTop=300; return 1})()`)
await sleep(700)
await page.screenshot(`${OUT}-C-align.png`, { clip: { x: 285, y: 240, width: 1300, height: 700, scale: 1 } })
console.log('\n已截 C')

await br.close?.()
process.exit(0)
