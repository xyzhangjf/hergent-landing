const HG_PASS = process.env.HG_PASS || 'Mpsup@1'
/* v904b：红框（减单格 inset 1px 红描边）的**视觉对比**取样。
   线上改单态、只读不写；用注入 <style> 的方式做 A/B/C 三态同位置截图：
     现状  —— `.cell-input.cell-minus{...box-shadow:inset 0 0 0 1px var(--danger-txt)}`
     方案A —— 去掉红框（只留红字 + 600）
     方案B —— 去掉红框 + 手工格淡红底（--danger-bg）
   输出 /tmp/v904/1-before.png / 2-a-noframe.png / 3-b-tint.png */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE || 'https://hergent.cn'
const OUT = '/tmp/v904'
mkdirSync(OUT, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
/* 视口用 CDP 原始通道设（cdp-lite 没暴露 setViewport；默认 800×600 会把表格挤成一团） */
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

/* 把加减单列滚进视野，并算出一块裁剪区（含 品种名 + 报单合计 + 加减单 + 最终下单）
   ⚠️ 上一版用「沿祖先找 overflow 容器 + 改 scrollLeft」失败了：编辑态那层
      `.tbl.cross-tbl.edit-tbl` 的 scrollLeft 设不进去（td 仍在页面 x=2776），
      截出来的 clip 落在页面外 ⇒ 三张图都是 1875 字节的纯白。
      改用 `scrollIntoView`（浏览器沿整条祖先链滚，不猜谁是滚动者），
      clip 再用「视口坐标 + window.scrollX/Y」换回页面坐标。 */
const clip = await page.eval(`(function(){
  const td = document.querySelector('.pt-xmtd')
  if (!td) return { err: 'no-td' }
  td.scrollIntoView({ block: 'center', inline: 'center' })
  return new Promise(res => setTimeout(() => {
    const t2 = document.querySelector('.pt-xmtd')
    const r2 = t2.getBoundingClientRect()
    const rows = [...document.querySelectorAll('.pt-xmtd')].slice(0, 9)
    const top = rows[0].getBoundingClientRect().top
    const bot = rows[rows.length - 1].getBoundingClientRect().bottom
    res({
      scroller: String((t2.closest('[class*=tbl]') || {}).className || '-'),
      tdViewLeft: Math.round(r2.left),
      scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY),
      x: Math.max(0, Math.round(r2.left + window.scrollX - 250)),
      y: Math.max(0, Math.round(top + window.scrollY - 26)),
      width: 420,
      height: Math.round(bot - top + 26)
    })
  }, 800))
})()`)
console.log('clip:', JSON.stringify(clip))
/* 诊断：裁剪点到底是哪个元素在最上层（防止被固定浮层盖住而不自知） */
console.log('点栈:', JSON.stringify(await page.eval(`(function(){
  const el = document.elementFromPoint(${JSON.stringify(0)}, 0)
  const td = document.querySelector('.pt-xmtd')
  const r = td.getBoundingClientRect()
  const cx = r.left + 10, cy = r.top + r.height / 2
  return {
    td: { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    视口: [window.innerWidth, window.innerHeight],
    td中心命中: (document.elementsFromPoint(cx, cy).slice(0, 4).map(e => e.tagName.toLowerCase() + '.' + [...(e.classList||[])].slice(0,2).join('.')))
  }
})()`)))

const setStyle = async css => page.eval(`(function(){
  let s = document.getElementById('v904-probe')
  if (!s) { s = document.createElement('style'); s.id = 'v904-probe'; document.head.appendChild(s) }
  s.textContent = ${JSON.stringify(css)}
  return s.textContent.length
})()`)
/* 快捷键帮助浮层（.kbd-pop）盖在网格上（上一步 elementsFromPoint 实测它是最上层），
   截图前临时藏掉；只改 DOM 显示，不动任何业务数据。 */
await page.eval(`(function(){
  let n = 0
  document.querySelectorAll('.kbd-pop').forEach(e => { e.style.display = 'none'; n++ })
  return n
})()`)

await setStyle('')
await sleep(400)
await page.screenshot(OUT + '/1-before.png', { clip: { ...clip, scale: 2 } })

await setStyle('.cross-tbl .cell-input.cell-minus{box-shadow:none !important}')
await sleep(400)
await page.screenshot(OUT + '/2-a-noframe.png', { clip: { ...clip, scale: 2 } })

await setStyle('.cross-tbl .cell-input.cell-minus{box-shadow:none !important;background:var(--danger-bg) !important}')
await sleep(400)
await page.screenshot(OUT + '/3-b-tint.png', { clip: { ...clip, scale: 2 } })

console.log('page errors:', JSON.stringify((page.errors || []).slice(0, 3)).slice(0, 200))
await br.close()
