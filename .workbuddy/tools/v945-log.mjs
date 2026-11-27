import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const THEME = DARK ? 'dark' : 'light'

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
  await page.goto(`https://hergent.cn/?t=v945${DARK?'d':'l'}${Date.now()}#${hash}`, 9000)
  await sleep(6500)
}
const clickText = async (txt) => page.eval(`(()=>{
  const b=[...document.querySelectorAll('button')].find(x=>x.offsetHeight>0&&x.innerText.trim()===${JSON.stringify(txt)})
  if(!b)return false; b.click(); return true
})()`)

console.log('=== 主题', THEME, '入口', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))

// ── 1. 预报页：日志弹窗 ──
await visit('/forecast')
const btnOk = await clickText('日志')
await sleep(1200)
const dlg = await page.eval(`(()=>{
  const card=document.querySelector('.clg-panel')
  if(!card) return {open:false}
  const heads=[...card.querySelectorAll('thead th')].map(x=>x.innerText.trim())
  const rows=card.querySelectorAll('tbody tr').length
  const pager=card.querySelector('.clg-pg-now')?.innerText.trim()
  const per=card.querySelector('.clg-per')?.innerText.trim()
  return {open:true, heads, rows, pager, per, title:card.querySelector('.ui-modal-hd b')?.innerText.trim()}
})()`)
console.log('预报日志弹窗:', JSON.stringify(dlg),
  dlg.open && dlg.heads.length === 5 && dlg.per === '10 条/页' ? '✅' : '❌')

// ESC 关闭
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await sleep(600)
const escClosed = await page.eval(`!document.querySelector('.clg-panel')`)
console.log('ESC 关闭:', escClosed ? '✅' : '❌', '(按钮点击', btnOk, ')')

// 翻页测试（若有多页）
await clickText('日志'); await sleep(1000)
const pages = await page.eval(`(()=>{const w=document.querySelector('.clg-tbl');if(!w)return 0;const cnt=document.querySelector('.clg-count')?.innerText||'';const m=cnt.match(/共\\s*(\\d+)/);return m?+m[1]:0})()`)
const nextEnabled = await page.eval(`(()=>{const b=[...document.querySelectorAll('.clg-pg-btn')].find(x=>x.getAttribute('aria-label')==='下一页');return b&&!b.disabled})()`)
if (pages > 10 && nextEnabled) {
  await page.eval(`[...document.querySelectorAll('.clg-pg-btn')].find(x=>x.getAttribute('aria-label')==='下一页').click()`)
  await sleep(400)
  const p2 = await page.eval(`document.querySelector('.clg-pg-now')?.innerText.trim()`)
  console.log('翻到第 2 页:', p2, p2 === '2' ? '✅' : '❌')
} else {
  console.log('翻页:', pages <= 10 ? `记录 ${pages} 条，单页无需翻` : '下一页不可用')
}
// 遮罩关闭
await page.eval(`document.querySelector('.ui-modal-overlay')?.click()`)
await sleep(500)
console.log('遮罩关闭:', await page.eval(`!document.querySelector('.clg-panel')`) ? '✅' : '❌')

// ── 2. 返利页：两个页签的日志 ──
await visit('/rebate')
const rebateLog = async () => {
  const ok = await clickText('日志')
  await sleep(1200)
  const r = await page.eval(`(()=>{const c=document.querySelector('.clg-panel');if(!c)return{open:false};return{open:true,heads:[...c.querySelectorAll('thead th')].map(x=>x.innerText.trim()),rows:c.querySelectorAll('tbody tr').length}})()`)
  console.log('返利日志弹窗:', JSON.stringify(r), r.open && r.heads.length === 5 ? '✅' : '❌', '(按钮', ok, ')')
  await page.keyboard?.press?.('Escape').catch(()=>{})
  await page.raw.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27 })
  await sleep(400)
}
await rebateLog()

// ── 3. 新按钮存在性：客户档案 / 销售单详情 ──
await visit('/archive/customers')
const custAddBtn = await page.eval(`!![...document.querySelectorAll('button')].find(x=>x.innerText.trim().includes('新增客户'))`)
console.log('客户档案页可达:', custAddBtn ? '✅' : '❌')

const saleRows = await page.eval(`document.querySelectorAll('table tbody tr').length`)
console.log('客户档案可见', saleRows, '行（日志按钮在编辑弹窗内）')

await br.close()
