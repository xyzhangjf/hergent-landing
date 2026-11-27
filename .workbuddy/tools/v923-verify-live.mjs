const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v923 线上复检：
   ① 加减单格为 0 时悬停**不许**弹框，非 0 时必须弹；
   ② 滚动条是否已交回伪元素（占位 17→18）、轨道是否满铺实色。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(15000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=Math.round((vp.scrollHeight-vp.clientHeight)*0.35);vp.scrollLeft=vp.scrollWidth;return 1})()`)
await sleep(800)

console.log('环境 ' + JSON.stringify(await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport');
  return {入口:[...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0],
    滚动条占位: vp.offsetHeight-vp.clientHeight, scrollbarColor: getComputedStyle(vp).scrollbarColor}
})()`)))

/* 找两个在视口内的加减单格：一个显示 0、一个非 0 */
const pick = `(function(){
  const out={zero:[],nonzero:[]}
  document.querySelectorAll('.tip-wrap.pt-xm').forEach(el=>{
    const r=el.getBoundingClientRect()
    if(r.top<250||r.bottom>900||r.width<4) return
    if(r.left<120||r.right>1560) return
    const t=(el.textContent||'').trim()
    const rec={x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), t}
    if(/^-?0(\.0+)?$/.test(t)) out.zero.push(rec)
    else if(t && !/^0/.test(t)) out.nonzero.push(rec)
  })
  return {zero: out.zero.slice(0,3), nonzero: out.nonzero.slice(0,3)}
})()`
const cand = await page.eval(pick)
console.log('候选 ' + JSON.stringify(cand))

const hasTip = `(function(){const t=document.querySelector('.tip-portal');return t?{open:true,text:(t.innerText||'').slice(0,60)}:{open:false}})()`

for (const [label, list] of [['零值格', cand.zero], ['非零格', cand.nonzero]]) {
  if (!list.length) { console.log(`${label}: 视口内没找到`); continue }
  const c = list[0]
  await move(10, 500); await sleep(250)          // 先移开，清掉上一次
  await move(c.x, c.y); await sleep(450)
  console.log(`${label} @(${c.x},${c.y}) 值="${c.t}" ⇒ ` + JSON.stringify(await page.eval(hasTip)))
}

/* 底部带子：滚到中间后扫合计条下沿 */
await move(10, 500)
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=Math.round((vp.scrollHeight-vp.clientHeight)*0.6);return 1})()`)
await sleep(700)
console.log('几何 ' + JSON.stringify(await page.eval(`(function(){
  const vp=document.querySelector('.cross-viewport'), bar=document.querySelector('.col-total-bar')
  const vr=vp.getBoundingClientRect(), b=bar.getBoundingClientRect()
  let rows=0, full=0
  vp.querySelectorAll('.cross-tbl tbody tr').forEach(tr=>{
    if(tr.closest('.col-total-bar')) return
    const r=tr.getBoundingClientRect()
    if(r.height<4) return
    if(r.top>=vr.top && r.bottom<=b.top) rows++
    if(r.bottom>vr.top && r.top<b.top) full++
  })
  return {合计条底:Math.round(b.bottom), 容器底:Math.round(vr.bottom), 之间:Math.round(vr.bottom-b.bottom),
          完全可见行:rows, 表体内行:full}
})()`)))
await page.screenshot('/tmp/v923-live.png')
await br.close?.()
process.exit(0)
