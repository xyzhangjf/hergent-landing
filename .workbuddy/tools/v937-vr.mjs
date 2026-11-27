import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','light')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=vr${Date.now()}#/forecast`, 9000)
await sleep(13000)

const SEL = '.cross-viewport .cross-tbl'

// 1) 有没有虚拟滚动容器
const vr = await page.eval(`(()=>{
  const sp=[...document.querySelectorAll('${SEL} tbody tr')].find(x=>/vs-spacer/.test(x.className))
  return {spacer:!!sp, rows:[...document.querySelectorAll('${SEL} tbody tr')].length,
    vpScrollH: (()=>{const v=document.querySelector('.cross-viewport'); return v?[v.clientHeight,v.scrollHeight]:null})()}
})()`)
console.log('虚拟滚动:', JSON.stringify(vr))

// 2) 悬停第2行 → 打标记 → 触发一次极小滚动再回滚（内容不变）→ 看该物理行还是不是同一 DOM 节点
const g = await page.eval(`(()=>{
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const t=ts[2]; const b=t.getBoundingClientRect()
  window.__t0=t; window.__idx=2
  return {hx:Math.round(b.x+900), hy:Math.round(b.y+b.height/2)}
})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.hx, y: g.hy, button: 'none' })
await sleep(600)
console.log('悬停后:', await page.eval(`(()=>{const t=window.__t0; return JSON.stringify({hover:t.matches(':hover'), bg:getComputedStyle(t).backgroundColor, connected:t.isConnected})})()`))

// 触发重渲染：滚动 30px 再回 0（虚拟滚动会重建窗口内的行）
await page.eval(`(()=>{const v=document.querySelector('.cross-viewport'); v.scrollTop=30; return 1})()`)
await sleep(900)
await page.eval(`(()=>{const v=document.querySelector('.cross-viewport'); v.scrollTop=0; return 1})()`)
await sleep(900)
const after = await page.eval(`(()=>{
  const t=window.__t0
  const ts=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const same=ts.includes(t)
  const cur=ts[2]
  return {oldConnected:t.isConnected, oldHover:t.matches(':hover'), oldBg:getComputedStyle(t).backgroundColor,
    stillInList:same, curIsSameNode:cur===t, curHover:cur.matches(':hover'), curBg:getComputedStyle(cur).backgroundColor,
    curRowBg:getComputedStyle(cur).getPropertyValue('--row-bg').trim()}
})()`)
console.log('滚动往返后:', JSON.stringify(after))
await sleep(300)
await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v937-vr.png')
await br.close()
