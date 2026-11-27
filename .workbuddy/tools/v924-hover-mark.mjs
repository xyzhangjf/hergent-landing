const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v924 线上诊断：查看态加减单格悬停时到底冒出什么「❓」
   怀疑对象：`.tip-wrap{cursor:help}` 无条件挂在每个加减单格上
   —— macOS 的 help 光标就是一个「箭头旁边带小问号」。
   同时兜底扫一遍页面里有没有真的渲染出 ❓ 字符的元素。 */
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

console.log('环境 ' + JSON.stringify(await page.eval(`(function(){
  return {入口:[...document.scripts].map(x=>x.src).filter(x=>x.indexOf('/assets/index-')>=0).map(x=>x.split('/').pop())[0]}
})()`)))

/* ① 页面上有没有真的 ❓ 字符 */
console.log('实体问号 ' + JSON.stringify(await page.eval(`(function(){
  const hits=[]
  document.querySelectorAll('body *').forEach(el=>{
    if(el.children.length) return
    const t=(el.textContent||'').trim()
    if(/[?？❓❔]/.test(t) && t.length<=3){
      const r=el.getBoundingClientRect()
      hits.push({cls:el.className&&el.className.toString().slice(0,40), t, x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height)})
    }
  })
  return hits.slice(0,10)
})()`)))

/* ② 加减单格的计算样式：cursor / border-bottom */
console.log('格子样式 ' + JSON.stringify(await page.eval(`(function(){
  const out=[]
  document.querySelectorAll('.tip-wrap.pt-xm').forEach(el=>{
    const r=el.getBoundingClientRect()
    if(r.top<250||r.bottom>900||r.width<4) return
    if(out.length>=4) return
    const cs=getComputedStyle(el)
    out.push({t:(el.textContent||'').trim().slice(0,10), cursor:cs.cursor,
              bb:cs.borderBottomStyle+' '+cs.borderBottomWidth,
              cls:el.className})
  })
  return out
})()`)))

/* ③ 真把鼠标放上去，看有没有元素位置变化或伪元素冒出来 */
const cand = await page.eval(`(function(){
  const out=[]
  document.querySelectorAll('.tip-wrap.pt-xm').forEach(el=>{
    const r=el.getBoundingClientRect()
    if(r.top<300||r.bottom>820||r.width<4||r.left<400||r.right>1500) return
    out.push({x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), t:(el.textContent||'').trim().slice(0,12)})
  })
  return out.slice(0,4)
})()`)
console.log('候选 ' + JSON.stringify(cand))

const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
const hasTip = `(function(){const t=document.querySelector('.tip-portal');return t?{open:true,text:(t.innerText||'').slice(0,80)}:{open:false}})()`
for (const c of cand.slice(0, 2)) {
  await move(10, 500); await sleep(200)
  await move(c.x, c.y); await sleep(450)
  console.log(`hover "${c.t}" @(${c.x},${c.y}) ⇒ ` + JSON.stringify(await page.eval(hasTip)))
}

await page.screenshot('/tmp/v924-hover.png', { clip: { x: 0, y: 0, width: 1600, height: 1000, scale: 1 } })
console.log('截图 /tmp/v924-hover.png')
await br.close?.()
