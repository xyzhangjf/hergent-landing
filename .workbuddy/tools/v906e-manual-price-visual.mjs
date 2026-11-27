const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v906e：手工价格「扁平化」的可视对比（线上只读）
   A 现状（主色淡底 + 1px 内描边 + 600）
   B 扁平：去掉底与描边，只留 600 字重
   C 扁平 + 真实鼠标点进该格（看网格自身的 td.selected 2px 描边够不够）
   输出 /tmp/v906/{a-now,b-flat,c-flat-clicked}.png */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = 'https://hergent.cn'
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
    body:JSON.stringify({username:'mptestsp',password:'${HG_PASS}'})})
  const j = await r.json().catch(()=>null)
  const tk = (j&&j.data&&j.data.token)||(j&&j.token)
  if (tk) localStorage.setItem('hg_token', tk)
  return !!tk
})()`)
await page.goto(BASE + '/#/forecast', 8000)
await sleep(11000)
await page.eval(`(function(){
  const sel = document.querySelector('.sel-period')
  const o = [...sel.options].find(x => (x.textContent||'').indexOf('11月12日报单') >= 0)
  const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set
  set.call(sel, o.value); sel.dispatchEvent(new Event('change', {bubbles:true})); return 1
})()`)
await sleep(9000)
console.log('改单:', await page.eval(`(async function(){
  const s = ms => new Promise(r => setTimeout(r, ms))
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent||'').trim() === '改单')
  if (!b || b.disabled) return 'no'
  b.click(); await s(9000); return 'ok'
})()`))
await page.eval(`(function(){ document.querySelectorAll('.kbd-pop,.fix-hint').forEach(e=>e.style.display='none'); return 1 })()`)

/* 把手工价那一格滚到视口中间，并算出裁剪区 */
const geo = await page.eval(`(function(){
  const m = document.querySelector('.edit-tbl input.cell-price.manual-price')
  if (!m) return { err: 'no-manual' }
  m.scrollIntoView({ block: 'center', inline: 'center' })
  return new Promise(res => setTimeout(() => {
    const m2 = document.querySelector('.edit-tbl input.cell-price.manual-price')
    const r = m2.getBoundingClientRect()
    const tr = m2.closest('tr').getBoundingClientRect()
    const ins = [...document.querySelectorAll('.edit-tbl input.cell-price')]
    /* 纵向：该行上下各 3 行；横向：单价列左右各留 130px */
    const rows = [...document.querySelectorAll('.edit-tbl tbody tr')]
    const idx = rows.indexOf(m2.closest('tr'))
    const from = rows[Math.max(0, idx - 3)].getBoundingClientRect()
    const to = rows[Math.min(rows.length - 1, idx + 3)].getBoundingClientRect()
    res({
      点击点: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) },
      行高: Math.round(tr.height),
      裁剪: {
        x: Math.max(0, Math.round(r.left + window.scrollX) - 130),
        y: Math.max(0, Math.round(from.top + window.scrollY) - 6),
        width: Math.round(r.width) + 260,
        height: Math.round(to.bottom - from.top) + 12
      }
    })
  }, 800))
})()`)
console.log('geo:', JSON.stringify(geo))
if (geo.err) { await br.close(); process.exit(1) }
const clip = geo.裁剪

await page.screenshot(OUT + '/a-now.png', { clip: { ...clip, scale: 3 } })

const FLAT = `.cross-tbl .cell-input.cell-price.manual-price{
  box-shadow:none !important;background:transparent !important;font-weight:600 !important;color:inherit !important}`
await page.eval(`(function(){
  let s=document.getElementById('v906e'); if(!s){s=document.createElement('style');s.id='v906e';document.head.appendChild(s)}
  s.textContent=${JSON.stringify(FLAT)}; return 1
})()`)
await sleep(400)
await page.screenshot(OUT + '/b-flat.png', { clip: { ...clip, scale: 3 } })

/* 真实鼠标点进该格：mousedown 才会设 ctx.selected ⇒ 看网格自身的 2px 主色描边 */
const pt = geo.点击点
for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
  await page.raw.send('Input.dispatchMouseEvent', {
    type, x: pt.x, y: pt.y, button: type === 'mouseMoved' ? 'none' : 'left',
    clickCount: type === 'mouseMoved' ? 0 : 1, buttons: type === 'mousePressed' ? 1 : 0
  })
  await sleep(180)
}
await sleep(600)
console.log('点后状态:', JSON.stringify(await page.eval(`(function(){
  const a = document.activeElement
  const td = a && a.closest && a.closest('td')
  if (!a || !td) return { err: 'no-focus', tag: a && a.tagName }
  const cs = getComputedStyle(td), ci = getComputedStyle(a)
  return { 焦点: a.className, td类: td.className, td轮廓: cs.outline, td底图: cs.backgroundImage.slice(0,60),
           输入阴影: ci.boxShadow, 输入底: ci.backgroundColor, 字重: ci.fontWeight }
})()`)))
await page.screenshot(OUT + '/c-flat-clicked.png', { clip: { ...clip, scale: 3 } })
await br.close()
