const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v918：把「取整 向下/向上」这段按钮按真实像素截下来，看它现在的视觉形态与尺寸。
   同时量它在工具行里的占宽、与相邻控件的间距，作为替代方案的宽度预算。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Network.setCacheDisabled', { cacheDisabled: true })
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})});const j=await r.json().catch(()=>null);const tk=(j&&j.data&&j.data.token)||(j&&j.token);if(tk)localStorage.setItem('hg_token',tk);return !!tk})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(14000)
await page.eval(`(function(){document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none');return 1})()`)

const M = await page.eval(`(function(){
  const seg=document.querySelector('.rd-seg')
  if(!seg) return {err:'no-seg'}
  const r=seg.getBoundingClientRect()
  const row=seg.closest('.grid-ctl-row')
  const rr=row?row.getBoundingClientRect():null
  const btns=[...seg.querySelectorAll('button')].map(b=>{
    const q=b.getBoundingClientRect(), cs=getComputedStyle(b)
    return {文字:(b.textContent||'').trim(), 宽:Math.round(q.width), 高:Math.round(q.height),
            on:b.classList.contains('on'), 底色:cs.backgroundColor, 字色:cs.color, 边:cs.borderColor,
            圆角:cs.borderRadius, 字重:cs.fontWeight}
  })
  const lb=seg.querySelector('.rd-lb')
  // 同行邻居
  const kids=row?[...row.children].map(k=>{const t=(k.textContent||'').trim().slice(0,10);const q=k.getBoundingClientRect();return {文本:t, 左:Math.round(q.left), 宽:Math.round(q.width)}}):[]
  return {
    段: {左:Math.round(r.left), 上:Math.round(r.top), 宽:Math.round(r.width), 高:Math.round(r.height)},
    '取整标签': lb?{字宽:Math.round(lb.getBoundingClientRect().width), 字号:getComputedStyle(lb).fontSize, 色:getComputedStyle(lb).color}:null,
    按钮: btns,
    工具行: rr?{左:Math.round(rr.left), 右:Math.round(rr.right), 宽:Math.round(rr.width), 高:Math.round(rr.height)}:null,
    行内控件: kids
  }
})()`)
console.log(JSON.stringify(M, null, 1))

// 截「段 + 左右各 200px」的横条，方便看它与邻居的关系
const seg = M.段
await page.screenshot(`${OUT}/v918-roundseg-context.png`, {
  clip: { x: Math.max(0, seg.左 - 220), y: seg.上 - 8, width: 460, height: seg.高 + 16, scale: 3 }
})
// 只截这一小段，放大看细节
await page.screenshot(`${OUT}/v918-roundseg-zoom.png`, {
  clip: { x: seg.左 - 4, y: seg.上 - 4, width: seg.宽 + 8, height: seg.高 + 8, scale: 5 }
})
console.log('\nshots ok')
await br.close?.()
process.exit(0)
