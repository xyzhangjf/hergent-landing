const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v923 改单态复检：进「改单」后，加减单为 0 的格子悬停不许弹框；填了数才弹。 */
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

/* 进改单态 */
const clicked = await page.eval(`(function(){
  const b=[...document.querySelectorAll('button')].find(x=>/^改单/.test((x.textContent||'').trim()))
  if(b){b.click();return (b.textContent||'').trim()}
  return 'NOTFOUND'
})()`)
console.log('点按钮: ' + clicked)
await sleep(3500)
await page.eval(`(function(){const w=document.querySelector('.edit-grid-wrap')||document.querySelector('.cross-viewport');w.scrollTop=Math.round((w.scrollHeight-w.clientHeight)*0.35);return 1})()`)
await sleep(900)

const dump = await page.eval(`(function(){
  const wrap=document.querySelector('.edit-grid-wrap')
  if(!wrap) return '无 .edit-grid-wrap'
  const inputs=[...wrap.querySelectorAll('input')].slice(0,200)
  const cls={}
  inputs.forEach(i=>{const k=i.className+' | td.'+(i.closest('td')||{}).className; cls[k]=(cls[k]||0)+1})
  return {总数:inputs.length, 前几类:Object.entries(cls).slice(0,8), 可视:inputs.filter(i=>{const r=i.getBoundingClientRect();return r.top>250&&r.bottom<900&&r.width>4}).length}
})()`)
console.log('DOM ' + JSON.stringify(dump))

const pick = `(function(){
  const out={zero:[],nonzero:[]}
  const wrap=document.querySelector('.edit-grid-wrap')||document
  wrap.querySelectorAll('input.cell-qty').forEach(el=>{
    const r=el.getBoundingClientRect()
    if(r.top<260||r.bottom>880||r.width<4) return
    if(r.left<120||r.right>1560) return
    const t=(el.value||'').trim()
    const rec={x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),t}
    if(!t||/^-?0(\.0+)?$/.test(t)) out.zero.push(rec); else out.nonzero.push(rec)
  })
  return {zero:out.zero.slice(0,2), nonzero:out.nonzero.slice(0,2)}
})()`
const cand = await page.eval(pick)
console.log('候选 ' + JSON.stringify(cand))
const hasTip = `(function(){const t=document.querySelector('.tip-portal');return t?{open:true,text:(t.innerText||'').slice(0,50)}:{open:false}})()`
for (const [label, list] of [['零值格', cand.zero], ['非零格', cand.nonzero]]) {
  if (!list.length) { console.log(label + ': 没找到'); continue }
  const c = list[0]
  await move(10, 500); await sleep(250)
  await move(c.x, c.y); await sleep(450)
  console.log(`${label} 值="${c.t}" ⇒ ` + JSON.stringify(await page.eval(hasTip)))
}
await page.screenshot('/tmp/v923-edit.png')
await br.close?.()
process.exit(0)
