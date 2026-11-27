const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v949：抓「本期须知」面板改动前 / 改动后的样子 + 量高度。
   用法：BASE=https://hergent.cn SHOT=/tmp/pn-before.png node .workbuddy/tools/v949-notice.mjs */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = process.env.BASE || 'https://hergent.cn'
const SHOT = process.env.SHOT || '/tmp/pn-shot.png'
const THEME = process.env.THEME || 'light'
const VW = Number(process.env.VW || 1680)
const VH = Number(process.env.VH || 950)

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false })
await page.goto(`${BASE}/#/login`, 8000)
const tok = await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const t=(j&&j.data&&j.data.token)||(j&&j.token); if(t) localStorage.setItem('hg_token',t); return !!t
})()`)
console.log('登录:', tok)
await page.goto(`${BASE}/?t=v${Date.now()}#/forecast`, 12000)
await sleep(7000)
console.log('入口:', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).map(s=>s.split('/').pop()).join(',')`))

// 点「本期须知」
const clicked = await page.eval(`(()=>{
  const b=document.querySelector('.notice-btn'); if(!b) return 'NO_BTN'
  b.scrollIntoView({block:'center'}); b.click(); return 'ok'
})()`)
console.log('点按钮:', clicked)
await sleep(1200)

const info = await page.eval(`(()=>{
  const m=document.querySelector('.notice-modal'); if(!m) return {err:'无面板'}
  const bd=m.querySelector('.col-set-bd')
  const secs=[...m.querySelectorAll('.pn-sec')].map(s=>({
    cls:s.className, h:Math.round(s.getBoundingClientRect().height),
    txt:(s.innerText||'').replace(/\\s+/g,' ').slice(0,40)
  }))
  return {
    modalH: Math.round(m.getBoundingClientRect().height),
    bodyScrollH: bd ? bd.scrollHeight : 0,
    bodyClientH: bd ? bd.clientHeight : 0,
    needScroll: bd ? bd.scrollHeight > bd.clientHeight + 1 : false,
    secs,
    brands: [...m.querySelectorAll('.pn-tbl tbody tr')].length,
    chips: [...m.querySelectorAll('.pn-chip')].length,
  }
})()`)
console.log('面板:', JSON.stringify(info, null, 1))

if (info && !info.err) {
  const rect = await page.eval(`(()=>{const r=document.querySelector('.notice-modal').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
  /* 未报门店那一块相对面板的坐标 —— 合成「改前/改后对比图」时要高亮它（说明"放在哪"）。 */
  const missRel = await page.eval(`(()=>{
    const m=document.querySelector('.notice-modal'); if(!m) return null
    const b=m.querySelector('.pn-miss') || m.querySelector('.pn-allok'); if(!b) return null
    const mr=m.getBoundingClientRect(), br=b.getBoundingClientRect()
    return {x:Math.round(br.x-mr.x),y:Math.round(br.y-mr.y),w:Math.round(br.width),h:Math.round(br.height)}
  })()`)
  console.log('未报区块(相对面板):', JSON.stringify(missRel))
  const pad = 12
  const out = await page.screenshot(SHOT, {
    clip: { x: Math.round(rect.x - pad), y: Math.round(rect.y - pad), width: Math.round(rect.w + pad * 2), height: Math.round(rect.h + pad * 2), scale: 2 }
  })
  console.log('截图:', out)
}
console.log('页面报错:', await page.eval(`(window.__errs||[]).slice(0,3).join(' | ') || '无'`))
await br.close()
