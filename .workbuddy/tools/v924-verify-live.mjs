const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v924 线上复检：查看态加减单格
   ① 值 0  ⇒ 不许挂 `tip-wrap`（也就是不许 cursor:help = macOS 那个带问号的光标）、不许虚线下划线
   ② 值非0 ⇒ 仍要有 help 光标 + 虚线 + 悬停浮层（别把正常提示一起削掉） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(15000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)
await page.eval(`(function(){const vp=document.querySelector('.cross-viewport');vp.scrollTop=Math.round((vp.scrollHeight-vp.clientHeight)*0.2);return 1})()`)
await sleep(700)

console.log('环境 ' + JSON.stringify(await page.eval(`(function(){
  return {入口:[...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]}
})()`)))

/* 先把加减单列横滚进视口（29 列，该列在 x≈2870 处，不滚根本照不到） */
const scrolled = await page.eval(`(function(){
  const els=[...document.querySelectorAll('.pt-xm')]
  if(!els.length) return '无 .pt-xm'
  const el=els[Math.min(3,els.length-1)]
  el.scrollIntoView({block:'center',inline:'center'})
  return {总数:els.length, 首格:(el.textContent||'').trim().slice(0,8)}
})()`)
console.log('横滚 ' + JSON.stringify(scrolled))
await sleep(900)

/* 逐格 dump：值 / cursor / 虚线 / 有没有 tip-wrap */
console.log('明细 ' + JSON.stringify(await page.eval(`(function(){
  const out=[]
  document.querySelectorAll('.pt-xm').forEach(el=>{
    const r=el.getBoundingClientRect()
    if(r.top<200||r.bottom>900||r.width<4||r.left<100||r.right>1560) return
    if(out.length>=8) return
    const cs=getComputedStyle(el)
    const t=(el.textContent||'').trim()
    out.push({值:t.slice(0,8), cursor:cs.cursor, 虚线:cs.borderBottomStyle,
              tipwrap:el.classList.contains('tip-wrap'),
              x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)})
  })
  return out
})()`)))

const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
const hasTip = `(function(){const t=document.querySelector('.tip-portal');return t?{open:true,text:(t.innerText||'').slice(0,50)}:{open:false}})()`

/* 挑一个 0 值和一个非 0 值，实际把鼠标放上去 */
const cand = await page.eval(`(function(){
  const out={zero:null,nonzero:null}
  document.querySelectorAll('.pt-xm').forEach(el=>{
    const r=el.getBoundingClientRect()
    if(r.top<300||r.bottom>820||r.width<4||r.left<400||r.right<0) return
    const t=(el.textContent||'').trim()
    const rec={x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), t:t.slice(0,10)}
    if(!out.zero && /^-?0(\.0+)?$/.test(t)) out.zero=rec
    if(!out.nonzero && t && !/^-?0(\.0+)?$/.test(t)) out.nonzero=rec
  })
  return out
})()`)
console.log('候选 ' + JSON.stringify(cand))

for (const [label, c] of [['0 值', cand.zero], ['非 0', cand.nonzero]]) {
  if (!c) { console.log(`${label}: 视口内没找到`); continue }
  await move(10, 500); await sleep(200)
  await move(c.x, c.y); await sleep(500)
  console.log(`${label} 值="${c.t}" @(${c.x},${c.y}) ⇒ ` + JSON.stringify(await page.eval(hasTip)))
}

await move(10, 500); await sleep(300)
await page.screenshot('/tmp/v924-live.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v924-live.png')
await br.close?.()
