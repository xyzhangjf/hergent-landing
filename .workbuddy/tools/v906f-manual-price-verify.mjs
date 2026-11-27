const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v906f：上线后复检（线上只读）
   ① 手工价：不再有底/框，只剩 600 字重；② 自动价不变（灰字占位）；
   ③ 聚焦单价格：白底 + 1px 主色内描边（这格不参与 td.selected，没这条就没有焦点指示）。
   输出 /tmp/v906/d-flat-online.png、e-focus-online.png */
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

const geo = await page.eval(`(function(){
  const m = document.querySelector('.edit-tbl input.cell-price.manual-price')
  if (!m) return { err: 'no-manual' }
  m.scrollIntoView({ block: 'center', inline: 'center' })
  return new Promise(res => setTimeout(() => {
    const m2 = document.querySelector('.edit-tbl input.cell-price.manual-price')
    const r = m2.getBoundingClientRect()
    const rows = [...document.querySelectorAll('.edit-tbl tbody tr')]
    const idx = rows.indexOf(m2.closest('tr'))
    const from = rows[Math.max(0, idx - 2)].getBoundingClientRect()
    const to = rows[Math.min(rows.length - 1, idx + 2)].getBoundingClientRect()
    const th = document.querySelector('.edit-tbl thead th').getBoundingClientRect()
    res({
      裁剪: {
        x: Math.max(0, Math.round(r.left + window.scrollX) - 130),
        y: Math.max(0, Math.round(th.top + window.scrollY) - 4),
        width: Math.round(r.width) + 260,
        height: Math.round(to.bottom - th.top) + 10
      }
    })
  }, 800))
})()`)
console.log('geo:', JSON.stringify(geo))
if (geo.err) { await br.close(); process.exit(1) }

/* ① 常态取证 */
console.log('① 常态:', JSON.stringify(await page.eval(`(function(){
  const desc = el => {
    const cs = getComputedStyle(el)
    return { 值: el.value, 底色: cs.backgroundColor, 阴影: cs.boxShadow, 字重: cs.fontWeight, 字色: cs.color }
  }
  const all = [...document.querySelectorAll('.edit-tbl input.cell-price')]
  const man = all.filter(i => i.classList.contains('manual-price'))
  const auto = all.filter(i => !i.classList.contains('manual-price') && !i.value)
  return { 总: all.length, 手工: man.length, 手工样本: man.slice(0, 3).map(desc), 自动样本: auto.slice(0, 2).map(desc) }
})()`), null, 1))
await page.screenshot(OUT + '/d-flat-online.png', { clip: { ...geo.裁剪, scale: 3 } })

/* ② 聚焦取证（.focus() 会真的触发 :focus；headless 需要焦点模拟，上面已开） */
console.log('② 聚焦:', JSON.stringify(await page.eval(`(function(){
  const m = document.querySelector('.edit-tbl input.cell-price.manual-price')
  m.focus()
  const cs = getComputedStyle(m)
  return { 命中: document.activeElement === m, 匹配focus: m.matches(':focus'),
           底色: cs.backgroundColor, 阴影: cs.boxShadow }
})()`)))
await sleep(400)
await page.screenshot(OUT + '/e-focus-online.png', { clip: { ...geo.裁剪, scale: 3 } })
console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
