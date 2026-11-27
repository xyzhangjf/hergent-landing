/* v906：改单态「单价(进价)」手工价格的现状取证（线上只读）
   目的：①量出 `.manual-price` 与自动价格的样式差；②数清有多少格是手工价；
        ③同一位置拍「现状 / 去掉底+框只留字重色 / 聚焦」三张对比图。
   输出 /tmp/v906/{1-before,2-tight,3-focus}.png */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = '/tmp/v906'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await page.raw.send('Emulation.setFocusEmulationEnabled', { enabled: true })
await page.goto(BASE + '/#/login', 7000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:'mptestsp',password:'Mpsup@1'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
console.log('选期次:', await page.eval(`(function(){
  const sel = document.querySelector('.sel-period') || document.querySelector('select'); if (!sel) return 'x'
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('${process.env.PERIOD || '11月12日报单'}') >= 0)
  if (!o) return 'no-opt'
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true}))
  return o.textContent.trim()
})()`))
await sleep(9000)
console.log('改单:', await page.eval(`(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent||'').trim() === '改单')
  if (!btn || btn.disabled) return 'no-btn'
  btn.click(); await sleep(9000)
  return 'ok'
})()`))
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop,.fix-hint').forEach(e=>e.style.display='none'); return 1 })()`)

/* ① 样式取证 + 计数 */
const stat = await page.eval(`(function(){
  const all = [...document.querySelectorAll('.edit-tbl input.cell-price')]
  const man = all.filter(i => i.classList.contains('manual-price'))
  const auto = all.filter(i => !i.classList.contains('manual-price'))
  const desc = el => {
    if (!el) return null
    const cs = getComputedStyle(el)
    return {
      值: el.value,
      底色: cs.backgroundColor,
      阴影: cs.boxShadow,
      字重: cs.fontWeight,
      字色: cs.color,
      圆角: cs.borderRadius,
      宽高: Math.round(el.getBoundingClientRect().width) + '×' + Math.round(el.getBoundingClientRect().height)
    }
  }
  return {
    总价格: all.length,
    手工价: man.length,
    自动价: auto.length,
    手工样本: man.slice(0, 4).map(desc),
    自动样本: auto.slice(0, 2).map(desc)
  }
})()`)
console.log('① 样式取证:', JSON.stringify(stat, null, 1))

/* ② 裁剪区：单价列前后两列 + 若干行（含表头，方便看列名） */
const clip = await page.eval(`(function(){
  const td = document.querySelector('.edit-tbl input.cell-price.manual-price')
            || document.querySelector('.edit-tbl input.cell-price')
  if (!td) return { err: 'no-price' }
  td.scrollIntoView({ block: 'center', inline: 'center' })
  return new Promise(res => setTimeout(() => {
    const ins = [...document.querySelectorAll('.edit-tbl input.cell-price')]
    const r0 = ins[0].getBoundingClientRect()
    const left = r0.left, right = r0.right
    /* 纵向：从表头第一行到第 7 个价格 */
    const th = document.querySelector('.edit-tbl thead th')
    const top = th ? th.getBoundingClientRect().top : r0.top - 40
    const last = ins[Math.min(6, ins.length - 1)].getBoundingClientRect()
    res({
      x: Math.max(0, Math.round(left + window.scrollX) - 130),
      y: Math.max(0, Math.round(top + window.scrollY) - 6),
      width: Math.round(right - left) + 200,
      height: Math.round(last.bottom - top) + 12
    })
  }, 800))
})()`)
console.log('② 裁剪区:', JSON.stringify(clip))

const setStyle = async css => page.eval(`(function(){
  let s = document.getElementById('v906-probe')
  if (!s) { s = document.createElement('style'); s.id='v906-probe'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(css)}
  return s.textContent.length
})()`)

await setStyle(''); await sleep(400)
if (!clip.err) await page.screenshot(OUT + '/1-before.png', { clip: { ...clip, scale: 3 } })

/* 方案 B：常态只留「字重 600 + 主色字」，去掉主色淡底与 1px 内描边；
   聚焦时才有 1px 主色内描边（与表头改名同款语言）。
   注意：网格里 `td.selected` 本身有 2px 主色 outline，所以聚焦态这里只做「淡底」更克制，
   两版都拍一张，交给用户挑。 */
const B = `
.cross-tbl .cell-input.cell-price.manual-price{box-shadow:none !important;background:transparent !important;
  color:var(--p) !important;font-weight:600 !important}
`
const B_FOCUS = B + `.cross-tbl .cell-input.cell-price.manual-price:focus{background:var(--p-bg) !important}
`
await setStyle(B); await sleep(400)
if (!clip.err) await page.screenshot(OUT + '/2-tight.png', { clip: { ...clip, scale: 3 } })

/* 真实聚焦手工价格 */
await setStyle(''); await sleep(200)
const foc = await page.eval(`(function(){
  const i = document.querySelector('.edit-tbl input.cell-price.manual-price')
  if (!i) return 'none'
  i.focus(); return i.value + ' active=' + (document.activeElement === i)
})()`)
console.log('③ 聚焦:', foc)
await sleep(500)
if (!clip.err) await page.screenshot(OUT + '/3-focus.png', { clip: { ...clip, scale: 3 } })

/* ④ 顺带核实：手工价格与自动价格在「最终下单」金额上是否已经能自证（不必，只记数） */
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 300))
await br.close()
