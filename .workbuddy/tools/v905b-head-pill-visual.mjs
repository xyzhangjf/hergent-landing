const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v905b：编辑态「报单人胶囊」的视觉对比取样。
   线上只读；用注入 <style> + 合成鼠标事件做出四态，同一位置截图：
     1 现状（1px 边框 + 8px 圆角 + 白底 = 胶囊）
     2 去胶囊（无框/无圆角/透明底，与数据填报格同款）
     3 去胶囊 + 悬停（淡底）
     4 去胶囊 + 聚焦改名（1px 主色内描边）
   输出 /tmp/v905/{1..4}-*.png */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = '/tmp/v905'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
await page.eval(`(function(){
  const sel = document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月14日') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return 1
})()`)
await sleep(9000)
await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent||'').trim() === '改单')
  if (!btn || btn.disabled) return 'no-btn'
  btn.click(); await sleep(9000)
  return 'ok'
})()`)
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop').forEach(e=>e.style.display='none'); return 1 })()`)

/* 裁剪区：第 1~6 个表头格的并集（表格第一行表头 + 下面两行数据，方便看"表头 vs 数据格"对照） */
const clip = await page.eval(`(function(){
  const ths = [...document.querySelectorAll('.edit-tbl thead th')].slice(0, 7)
  if (!ths.length) return { err: 'no-th' }
  ths[1].scrollIntoView({ block: 'start', inline: 'start' })
  return new Promise(res => setTimeout(() => {
    const rs = [...document.querySelectorAll('.edit-tbl thead th')].slice(0, 7).map(e => e.getBoundingClientRect())
    const left = Math.min(...rs.map(r => r.left))
    const right = Math.max(...rs.map(r => r.right))
    const top = Math.min(...rs.map(r => r.top))
    const h = Math.max(...rs.map(r => r.height))
    res({
      x: Math.max(0, Math.round(left + window.scrollX) - 4),
      y: Math.max(0, Math.round(top + window.scrollY) - 4),
      width: Math.round(right - left) + 8,
      height: Math.round(h) + 44
    })
  }, 700))
})()`)
console.log('clip:', JSON.stringify(clip))

const setStyle = async css => page.eval(`(function(){
  let s = document.getElementById('v905-probe')
  if (!s) { s = document.createElement('style'); s.id = 'v905-probe'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(css)}
  return s.textContent.length
})()`)

const NO_PILL = `
.cross-tbl thead .cell-input{height:var(--fc-cell,20px);margin:0;width:100%;padding:0 var(--sp-h6);
  border:0 !important;border-radius:0 !important;background:transparent !important;color:inherit !important}
`
const HOVER = NO_PILL + `.cross-tbl thead .cell-input:hover{background:var(--bg3) !important}
.cross-tbl thead .cell-input:focus{background:var(--bg) !important;box-shadow:inset 0 0 0 1px var(--p)}
`
/* 让第三列（唐成）表现 hover 外观（合成 hover 不可靠，直接给它挂同款样式） */
const HOVER_DEMO = HOVER + `
.edit-tbl thead th:nth-child(3) .cell-input{background:var(--bg3) !important}
`
const FOCUS_DEMO = HOVER + `
.edit-tbl thead th:nth-child(3) .cell-input{background:var(--bg) !important;box-shadow:inset 0 0 0 1px var(--p)}
`

await setStyle(''); await sleep(400)
await page.screenshot(OUT + '/1-pill.png', { clip: { ...clip, scale: 3 } })
/* 线上已是 v905 扁平版 ⇒ 这张 `1-pill.png` 拍的是**改后**效果。
   为了留一张"改前"的对照，这里按 v592 原样式注入回去再拍一张（纯视觉还原，不动源码）。 */
await setStyle(`.edit-tbl thead .cell-input{border:1px solid var(--bd) !important;
  border-radius:var(--radius-sm) !important;background:var(--bg) !important}`)
await sleep(400)
await page.screenshot(OUT + '/0-pill-before.png', { clip: { ...clip, scale: 3 } })
await setStyle(''); await sleep(300)

await setStyle(NO_PILL); await sleep(400)
await page.screenshot(OUT + '/2-flat.png', { clip: { ...clip, scale: 3 } })

await setStyle(HOVER_DEMO); await sleep(400)
await page.screenshot(OUT + '/3-hover.png', { clip: { ...clip, scale: 3 } })

await setStyle(FOCUS_DEMO); await sleep(400)
await page.screenshot(OUT + '/4-focus.png', { clip: { ...clip, scale: 3 } })

/* 真实聚焦态（不注入样式，直接 focus 第二个客户名输入框）——比注入演示更可信 */
await setStyle(''); await sleep(300)
const focused = await page.eval(`(function(){
  const ins = document.querySelectorAll('.edit-tbl thead .cell-cust')
  if (!ins.length) return 'none'
  ins[1].focus()
  return ins[1].value + ' / active=' + (document.activeElement === ins[1])
})()`)
console.log('真实聚焦:', focused)
await sleep(500)
await page.screenshot(OUT + '/5-focus-real.png', { clip: { ...clip, scale: 3 } })

/* 顺手核实：当前列表头指示（th.cur-col-hd 浅青底）现在是否被白底盖住 */
const cur = await page.eval(`(function(){
  const th = document.querySelector('.edit-tbl thead th.cur-col-hd')
  if (!th) return { err: 'no-cur-col' }
  const in_ = th.querySelector('input')
  return { th类: th.className, th底图: getComputedStyle(th).backgroundImage.slice(0, 70),
           input底: in_ ? getComputedStyle(in_).backgroundColor : 'n/a' }
})()`)
console.log('当前列表头:', JSON.stringify(cur))
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
