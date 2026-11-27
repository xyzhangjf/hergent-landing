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
// 🔴 必须整页重载：hash 路由不重新执行 main.js 的 setTheme，深色不会生效
await page.goto(`https://hergent.cn/?t=${TAG}#/forecast`, 9000)
await sleep(13000)
console.log('当前主题:', await page.eval(`document.documentElement.className+' bg='+getComputedStyle(document.documentElement).getPropertyValue('--bg')`))

// 找两个数据行：一个奇数行（白底）、一个偶数行（zebra）
const geo = await page.eval(`(()=>{
  const rows=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(t=>t.offsetHeight>0).slice(0,4)
  return rows.map((t,i)=>{const b=t.getBoundingClientRect();return {i, cls:t.className, y:Math.round(b.y+b.height/2), x:Math.round(b.x+400), h:Math.round(b.height)}})
})()`)
console.log('行几何:', JSON.stringify(geo))

async function probe (rowIdx, tag) {
  const g = geo[rowIdx]
  if (!g) return null
  // 先移开，读基准
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1590, y: 20, button: 'none' })
  await sleep(400)
  const before = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[${rowIdx}]
    const td=[...t.children]
    const g=e=>e?getComputedStyle(e).backgroundColor:'-'
    return {tr:g(t), rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), td1:g(td[0]), td2:g(td[1]), td4:g(td[3]), rd:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()+'/'+getComputedStyle(document.documentElement).getPropertyValue('--bg2').trim()+'/'+getComputedStyle(document.documentElement).getPropertyValue('--bg3').trim()}
  })()`)
  // 真正把鼠标移到该行
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: g.x, y: g.y, button: 'none' })
  await sleep(600)
  const after = await page.eval(`(()=>{
    const t=[...document.querySelectorAll('.cross-viewport .cross-tbl tbody tr')].filter(x=>x.offsetHeight>0)[${rowIdx}]
    const td=[...t.children]
    const g=e=>e?getComputedStyle(e).backgroundColor:'-'
    return {tr:g(t), rowBg:getComputedStyle(t).getPropertyValue('--row-bg').trim(), td1:g(td[0]), td2:g(td[1]), td4:g(td[3]), trHover:t.matches(':hover')}
  })()`)
  console.log(`\n[${tag}] 第 ${rowIdx} 行 cls="${g.cls}"`)
  console.log('  悬停前:', JSON.stringify(before))
  console.log('  悬停后:', JSON.stringify(after))
  return { before, after }
}
await probe(0, '奇数行·白底')
await probe(1, '偶数行·zebra')

if (!DARK) await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/hover-after-light.png')
else await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/hover-after-dark.png')

await br.close()
