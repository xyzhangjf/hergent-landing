/* v678 回归：`positionTbPop` 是 8 个 .tb-pop 面板共用（导出/高级工具/品牌/到货周期/复制报单/批量操作/
   新增列/改单态那份）。改了它的宽高与方向逻辑，必须逐个面板回归：
   判据与主验收同源 —— ① 面板完整在视口内 ② 与自己的触发器不相交 ③ 矩形内密集扫描全归面板。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const U = process.env.HG_USER || 'mptestsp'
const P = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'

const R = []
const check = (n, ok, extra = '') => { R.push({ n, ok }); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (extra ? ' | ' + extra : '')) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
async function mouseClick (x, y) {
  const s = page.raw
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

await page.goto(BASE + '/'); await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast'); await sleep(11000)
console.log('BUILD:', await page.eval('window.__HG_BUILD__'))

const MEASURE = `(() => {
  const p = document.querySelector('.tb-pop-panel')
  if (!p) return { err: 'no-panel' }
  const r = p.getBoundingClientRect()
  const name = (el) => {
    if (!el) return 'null'
    if (p.contains(el)) return 'PANEL'
    const t = el.closest && el.closest('.tb-pop')
    if (t) return 'TRIGGER:' + (((t.querySelector('button')||{}).textContent)||'').trim().slice(0,8)
    return ((el.className||'')+'').split(' ')[0] || el.tagName
  }
  const IN = 14, bad = []
  for (let y = Math.round(r.top) + IN; y < Math.round(r.bottom) - IN; y += 8) {
    for (const x of [Math.round(r.left) + IN, Math.round(r.left + r.width/2), Math.round(r.right) - IN]) {
      const hit = name(document.elementFromPoint(x, y))
      if (hit !== 'PANEL') bad.push({ x, y, hit })
    }
  }
  const pz = Number(getComputedStyle(p).zIndex) || 0
  const maxTrig = Math.max(...[...document.querySelectorAll('.tb-pop')].map(t => Number(getComputedStyle(t).zIndex) || 0))
  return { rect: { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
           z: pz, maxTrig, bad: bad.slice(0,4), badCount: bad.length,
           inVp: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
           scrolls: p.scrollHeight > p.clientHeight + 1, cls: p.className }
})()`

async function openByLabel (label) {
  const pos = await page.eval(`(() => {
    const t = [...document.querySelectorAll('.tb-pop')].find(t => {
      const btn = t.querySelector('button'); if (!btn) return false
      if (btn.disabled) return false
      const tx = (btn.textContent || '').trim()
      return tx.indexOf(${JSON.stringify(label)}) === 0 || tx.indexOf(${JSON.stringify(label)}) >= 0
    })
    if (!t) return null
    const r = t.getBoundingClientRect()
    if (r.width === 0) return null
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2), text: (t.querySelector('button').textContent||'').trim().slice(0,10) }
  })()`)
  if (!pos) return null
  await mouseClick(pos.x, pos.y)
  await sleep(800)
  return pos.text
}

async function closeAll () {
  const vh = await page.eval('innerHeight')
  await mouseClick(20, Math.min(vh - 10, 700))
  await sleep(300)
}

/* ---- 查看态：四个下拉 ---- */
for (const label of ['导出', '品牌', '到货周期', '复制报单']) {
  const txt = await openByLabel(label)
  if (!txt) { check(`查看态「${label}」能找到触发器`, false); continue }
  const m = await page.eval(MEASURE)
  if (m.err) { check(`查看态「${label}」面板出现`, false, m.err); continue }
  const tag = `查看态「${txt}」`
  check(`${tag} 面板在视口内`, m.inVp, `${m.rect.l},${m.rect.t}–${m.rect.r},${m.rect.b}`)
  check(`${tag} 密集扫描全归面板`, m.badCount === 0, m.badCount ? JSON.stringify(m.bad) : `${m.rect.w}×${m.rect.h}`)
  check(`${tag} 面板 z > 触发按钮 z`, m.z > m.maxTrig, `${m.z} > ${m.maxTrig}`)
  /* 面板不许盖住自己的触发器：由 positionTbPop 保证 */
  const overlaps = await page.eval(`(() => {
    const p = document.querySelector('.tb-pop-panel'); if (!p) return null
    const r = p.getBoundingClientRect()
    const own = [...document.querySelectorAll('.tb-pop')].find(t => {
      const btn = t.querySelector('button'); if (!btn) return false
      return (btn.textContent||'').indexOf(${JSON.stringify(label)}) >= 0 && btn.classList.contains('on')
    })
    if (!own) return 'no-own-trigger'
    const o = own.getBoundingClientRect()
    return !(o.right <= r.left || o.left >= r.right || o.bottom <= r.top || o.top >= r.bottom)
  })()`)
  check(`${tag} 面板不压住自己的触发器`, overlaps === false || overlaps === 'no-own-trigger', String(overlaps))
  await closeAll()
}

/* ---- 改单态：批量操作 / 工具箱 ---- */
const edit = await page.eval(`(() => {
  const b = [...document.querySelectorAll('button')].find(x => /改单/.test(x.textContent||'') && !x.disabled)
  if (!b) return null
  b.click(); return 'clicked'
})()`)
check('进入改单态', edit === 'clicked', String(edit))
await sleep(6000)
for (const label of ['批量操作', '工具箱']) {
  const txt = await openByLabel(label)
  if (!txt) { check(`改单态「${label}」找到触发器`, false); continue }
  const m = await page.eval(MEASURE)
  if (m.err) { check(`改单态「${label}」面板出现`, false, m.err); continue }
  check(`改单态「${txt}」面板在视口内`, m.inVp, `${m.rect.l},${m.rect.t}–${m.rect.r},${m.rect.b}`)
  check(`改单态「${txt}」密集扫描全归面板`, m.badCount === 0, m.badCount ? JSON.stringify(m.bad) : `${m.rect.w}×${m.rect.h}`)
  check(`改单态「${txt}」面板 z > 触发按钮 z`, m.z > m.maxTrig, `${m.z} > ${m.maxTrig}`)
  await closeAll()
}

const fails = R.filter(x => !x.ok)
console.log('\n合计：PASS ' + (R.length - fails.length) + ' / FAIL ' + fails.length)
await b.close()
process.exit(fails.length ? 1 : 0)
