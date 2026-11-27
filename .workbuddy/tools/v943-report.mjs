import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const THEME = DARK ? 'dark' : 'light'
const SEL = DARK ? 'rgb(66, 96, 95)' : 'rgb(186, 215, 213)'
const HOVER = DARK ? 'rgb(63, 71, 70)' : 'rgb(211, 226, 223)'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
const visit = async (hash) => {
  await page.goto(`https://hergent.cn/?t=v943${DARK?'d':'l'}${Date.now()}#${hash}`, 9000)
  await sleep(6500)
}
const click = async (x, y) => {
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  await sleep(500)
}
const hover = async (x, y) => { await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }); await sleep(500) }
const away = async () => { await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 8, button: 'none' }); await sleep(300) }

console.log('=== ', THEME, '入口', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))

// ── ReportTable 页：点行定住 / 悬停 / 选中行再悬停 ──
for (const path of ['/reports/sales-order', '/reports/purchase', '/reports/sales-detail', '/reports/purchase-detail']) {
  await visit(path)
  const n = await page.eval(`document.querySelectorAll('.rpt-card table.tbl tbody tr').length`)
  if (n <= 2) { console.log('跳过（无数据）', path); continue }
  const g = await page.eval(`(()=>{const t=document.querySelectorAll('.rpt-card table.tbl tbody tr')[1];const td=t.children[t.children.length-1];const b=td.getBoundingClientRect();return{x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()`)
  await click(g.x, g.y); await away()
  const r = await page.eval(`(()=>{const t=document.querySelectorAll('.rpt-card table.tbl tbody tr')[1];return{cls:t.className,bg:getComputedStyle(t).backgroundColor}})()`)
  console.log('ReportTable 点行', path, JSON.stringify(r), r.cls.includes('rpt-row-on') && r.bg === SEL ? '✅' : '❌')

  const g2 = await page.eval(`(()=>{const t=document.querySelectorAll('.rpt-card table.tbl tbody tr')[2];const td=t.children[t.children.length-1];const b=td.getBoundingClientRect();return{x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()`)
  await hover(g2.x, g2.y)
  const r2 = await page.eval(`(()=>{const t=document.querySelectorAll('.rpt-card table.tbl tbody tr')[2];return{bg:getComputedStyle(t).backgroundColor}})()`)
  console.log('ReportTable 悬停他行', JSON.stringify(r2), r2.bg === HOVER ? '✅' : '❌')

  await hover(g.x, g.y)
  const r3 = await page.eval(`(()=>{const t=document.querySelectorAll('.rpt-card table.tbl tbody tr')[1];return{bg:getComputedStyle(t).backgroundColor}})()`)
  console.log('ReportTable 选中行再悬停', JSON.stringify(r3), r3.bg === SEL ? '✅ 仍是选中色' : '❌')
  break
}

// ── GenericReport 页：点行定住 ──
for (const path of ['/reports/summary', '/reports/goods-sales', '/reports/company-profit', '/reports/customer-rank']) {
  await visit(path)
  const gr = await page.eval(`document.querySelectorAll('.gr-card').length`)
  const n = await page.eval(`document.querySelectorAll('.gr-card table.tbl tbody tr').length`)
  if (!gr) { console.log('跳过（该路由渲染的是独立报表页，不是通用报表组件）', path); continue }
  if (n <= 2) { console.log('跳过（无数据）', path); continue }
  const g = await page.eval(`(()=>{const t=document.querySelectorAll('.gr-card table.tbl tbody tr')[1];const td=t.children[t.children.length-1];const b=td.getBoundingClientRect();return{x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()`)
  await click(g.x, g.y); await away()
  const r = await page.eval(`(()=>{const t=document.querySelectorAll('.gr-card table.tbl tbody tr')[1];return{cls:t.className,bg:getComputedStyle(t).backgroundColor}})()`)
  console.log('GenericReport 点行', path, JSON.stringify(r), r.cls.includes('gr-row-on') && r.bg === SEL ? '✅' : '❌')
  break
}
await br.close()
