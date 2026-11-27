import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DARK = process.argv.includes('--dark')
const THEME = DARK ? 'dark' : 'light'
const SAME = DARK ? 'rgb(66, 96, 95)' : 'rgb(186, 215, 213)'
const SEL = '.cross-tbl.edit-tbl'
const SHOT = `/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v941-${THEME}.png`

const br = await launch({ headless: true })
const page = await br.newPage(); await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false })
await page.goto('https://hergent.cn/#/login', 7000)
await page.eval(`(async()=>{
  localStorage.setItem('hergent_theme','${THEME}')
  const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j=await r.json().catch(()=>null); const tk=(j&&j.data&&j.data.token)||(j&&j.token); if(tk) localStorage.setItem('hg_token',tk); return !!tk})()`)
await page.goto(`https://hergent.cn/?t=v941${DARK?'d':'l'}${Date.now()}#/forecast`, 9000)
await sleep(13000)
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/改单|编辑/.test(x.textContent||'')); if(b) b.click(); return 1})()`)
await sleep(6500)
// 编辑态首次进入有 .kbd-pop 快捷键浮层盖住表格，先关掉再点格子
for (let i = 0; i < 2; i++) {
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.raw.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(400)
}

console.log('BUILD', await page.eval(`[...document.querySelectorAll('script[src]')].map(x=>x.src).filter(x=>/index-/.test(x)).join(',')`))

// 1. 点第 3 行第 5 列数据格 → 当前行整行亮，鼠标移开后读色
const g = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)[2]
  const td=t.children[5], b=td.getBoundingClientRect(), x=Math.round(b.x+b.width/2), y=Math.round(b.y+b.height/2)
  return {x, y, hit:document.elementFromPoint(x,y)?.className}
})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g.x, y: g.y, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g.x, y: g.y, button: 'left', clickCount: 1 })
await sleep(700)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(500)

const r1 = await page.eval(`(()=>{
  const S='${SAME}'
  const trs=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  const colors=t=>[...t.children].map(td=>{const c=getComputedStyle(td); return c.backgroundImage==='none'?c.backgroundColor:'grad'})
  const hit=trs.map((tr,i)=>({i,n:colors(tr).filter(c=>c===S).length})).filter(x=>x.n>0)
  const t=trs[2]
  return {hit:${JSON.stringify(g.hit)}, cls:t.className, uniq:[...new Set(colors(t))], n:colors(t).length,
    sameRows:hit.length, sameRowIdx:hit.map(x=>x.i),
    colHd:[...document.querySelectorAll('${SEL} thead th.cur-col-hd')].length,
    selColCells:[...document.querySelectorAll('${SEL} tbody td.sel-col')].length}
})()`)
console.log('点格移开:', JSON.stringify(r1))

// 2. 勾选第 6 行（走 background-image 叠层），提取 gradient 内的 rgb 与焦点行比较
const g2 = await page.eval(`(()=>{
  const t=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)[5]
  const cb=t.querySelector('input.row-pick'), b=cb.getBoundingClientRect()
  return {x:Math.round(b.x+b.width/2), y:Math.round(b.y+b.height/2)}
})()`)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: g2.x, y: g2.y, button: 'left', clickCount: 1 })
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g2.x, y: g2.y, button: 'left', clickCount: 1 })
await sleep(700)
await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 60, button: 'none' })
await sleep(400)
const r2 = await page.eval(`(()=>{
  const trs=[...document.querySelectorAll('${SEL} tbody tr')].filter(x=>x.offsetHeight>0)
  // 焦点行是 background 简写（backgroundImage=none），勾选行是 gradient 叠层 ⇒ 统一提取 rgb()
  const read=td=>{const c=getComputedStyle(td);const m=c.backgroundImage.match(/rgb\\([^)]+\\)/);return m?m[0]:c.backgroundColor}
  const uniq=t=>[...new Set([...t.children].map(read))]
  return {focusRow:{cls:trs[2].className,bg:read(trs[2].children[6]),uniq:uniq(trs[2])},
          checkedRow:{cls:trs[5].className,bg:read(trs[5].children[6]),uniq:uniq(trs[5])}}
})()`)
console.log('焦点行 vs 勾选行:', JSON.stringify(r2))
console.log('同色判定:', r2.focusRow.bg === r2.checkedRow.bg ? `✅ 同色 ${r2.focusRow.bg}` : `❌ 不同色 ${r2.focusRow.bg} / ${r2.checkedRow.bg}`)

await page.screenshot(SHOT)
await br.close()
