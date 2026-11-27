import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const TAG = DARK ? 'dark' : 'light'

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${TAG}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token)
  if(tk) localStorage.setItem('hg_token',tk); return !!tk
})()`)
await page.goto(`https://hergent.cn/?e=${TAG}#/forecast`, 9000)
await sleep(13000)

// 点「改单」
const clicked = await page.eval(`(()=>{
  const b=[...document.querySelectorAll('button')].find(x=>/^\\s*改单\\s*$/.test(x.textContent||''))
  if(b){b.click();return true} return false
})()`)
console.log('点改单:', clicked)
await sleep(7000)

const geo = await page.eval(`(()=>{
  const rows=[...document.querySelectorAll('.edit-grid-wrap .edit-tbl tbody tr')].filter(t=>t.offsetHeight>0).slice(0,4)
  return rows.map((t,i)=>{const b=t.getBoundingClientRect();return {i, cls:t.className||'(无类)', y:Math.round(b.y+b.height/2), x:Math.round(b.x+500), h:Math.round(b.height)}})
})()`)
console.log('编辑态行:', JSON.stringify(geo))

async function probe (i, tag) {
  const g = geo[i]; if (!g) return
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1590, y: 20, button: 'none' })
  await sleep(400)
  const before = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('.edit-grid-wrap .edit-tbl tbody tr')].filter(x=>x.offsetHeight>0)[${i}]
    const g=e=>e?getComputedStyle(e).backgroundColor:'-'
    return {tr:g(t), rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), td1:g(t.children[0]), td3:g(t.children[2])}
  })()`)
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x, y: g.y, button: 'none' })
  await sleep(600)
  const after = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('.edit-grid-wrap .edit-tbl tbody tr')].filter(x=>x.offsetHeight>0)[${i}]
    const g=e=>e?getComputedStyle(e).backgroundColor:'-'
    return {tr:g(t), rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), td1:g(t.children[0]), td3:g(t.children[2]), hover:t.matches(':hover')}
  })()`)
  console.log(`\n[编辑态·${tag}] 第 ${i} 行 cls="${g.cls}" h=${g.h}`)
  console.log('  悬停前:', JSON.stringify(before))
  console.log('  悬停后:', JSON.stringify(after))
}
await probe(0, '奇数行')
await probe(1, '偶数行·斑马')

await page.screenshot(`/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/hover-edit-${TAG}.png`)
await br.close()
