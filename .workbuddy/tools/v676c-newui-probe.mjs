/* v676c：本地 dev 验列设置面板新 UI（查看态 + 改单态） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'http://127.0.0.1:5198', U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/'
const results = []
const check = (n, ok, extra = '') => { results.push({ n, ok }); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (extra ? ' | ' + extra : '')) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await sleep(1500)
console.log('login:', await page.eval(LOGIN(U, P)))
await page.goto(BASE + '/#/forecast')
await sleep(9000)

const AUDIT = `(() => {
  const m = document.querySelector('.col-menu')
  if (!m) return { err: 'no-menu' }
  const r = m.getBoundingClientRect()
  const q = (s) => m.querySelectorAll(s)
  const box = (el) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), left: Math.round(b.left) } }
  const ctrls = [...q('.cm-sel, .cm-in, .scheme-name-ipt, .cm-btn')].map(el => ({ cls: el.className, ...box(el), fs: getComputedStyle(el).fontSize, radius: getComputedStyle(el).borderTopLeftRadius, border: getComputedStyle(el).borderTopWidth + ' ' + getComputedStyle(el).borderTopStyle }))
  const sel = [...q('.cm-grid .cm-sel')].map(el => ({ id: el.id, ...box(el) }))
  return {
    panel: { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), scrollH: m.scrollHeight, clientH: m.clientHeight },
    secs: [...m.children].map(e => ({ cls: e.className, ...box(e), pad: getComputedStyle(e).paddingTop + ' ' + getComputedStyle(e).paddingLeft })),
    ctrls, sel,
    overflowsX: m.scrollWidth > m.clientWidth,
    listFlex: getComputedStyle(m.querySelector('.col-menu-list')).flex,
    cb: (() => { const c = m.querySelector('input[type=checkbox]'); if (!c) return null; const bb = c.getBoundingClientRect(); return { w: Math.round(bb.width), h: Math.round(bb.height), accent: getComputedStyle(c).accentColor } })(),
  }
})()`

// ── 查看态
await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
await sleep(900)
const a1 = await page.eval(AUDIT)
console.log('VIEW', JSON.stringify(a1, null, 1))
if (a1 && a1.panel) {
  const g1 = { left: a1.panel.left, top: a1.panel.top, w: a1.panel.w, h: a1.panel.h }
  await page.screenshot(OUT + '_v676_new_view.png', { clip: { x: g1.left - 14, y: g1.top - 14, width: g1.w + 28, height: g1.h + 28, scale: 2 } })
  check('查看态：无横向溢出', !a1.overflowsX)
  check('查看态：面板在视口内', g1.top + g1.h <= 913 && g1.left >= 0, `top=${g1.top} h=${g1.h}`)
  const heights = [...new Set(a1.ctrls.map(c => c.h))]
  check('查看态：控件等高', heights.length === 1, JSON.stringify(heights))
  const fs = [...new Set(a1.ctrls.map(c => c.fs))]
  check('查看态：控件同字号', fs.length === 1, JSON.stringify(fs))
  const rad = [...new Set(a1.ctrls.map(c => c.radius))]
  check('查看态：控件同圆角', rad.length === 1, JSON.stringify(rad))
  const sels = a1.sel.map(s => s.left)
  check('查看态：两个下拉左缘对齐', sels.length >= 2 && new Set(sels).size === 1, JSON.stringify(sels))
  check('查看态：列清单可收缩', /1 1 auto|1 1 0/.test(a1.listFlex || ''), a1.listFlex)
  check('查看态：复选框已统一', a1.cb && a1.cb.w === 14, JSON.stringify(a1.cb))
  console.log('SHOT view saved')
}

// 关闭 → 改单态
await page.eval(`(() => { const x = document.querySelector('.col-menu-x'); if (x) x.click(); return 1 })()`)
await sleep(400)
await page.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => (x.innerText||'').trim() === '改单'); if (b) b.click(); return 1 })()`)
await sleep(3500)
await page.eval(`(() => { const t = document.querySelector('.edit-tbl'); const g = t ? t.querySelector('.col-cfg.gear') : null; if (g) g.click(); return 1 })()`)
await sleep(900)
const a2 = await page.eval(AUDIT)
console.log('EDIT', JSON.stringify(a2, null, 1))
if (a2 && a2.panel) {
  const g2 = { left: a2.panel.left, top: a2.panel.top, w: a2.panel.w, h: a2.panel.h }
  await page.screenshot(OUT + '_v676_new_edit.png', { clip: { x: g2.left - 14, y: g2.top - 14, width: g2.w + 28, height: g2.h + 28, scale: 2 } })
  check('改单态：无横向溢出', !a2.overflowsX)
  check('改单态：控件等高', [...new Set(a2.ctrls.map(c => c.h))].length === 1, JSON.stringify([...new Set(a2.ctrls.map(c => c.h))]))
  check('改单态：有方案名输入框', a2.ctrls.some(c => /scheme-name-ipt/.test(c.cls)))
  check('改单态：块序与查看态一致（无视图块）', !a2.secs.some(s => /col-menu-view/.test(s.cls)), a2.secs.map(s => s.cls).join(','))
  console.log('SHOT edit saved')
}

// 回归：面板块是否都定义（防「注释说全局已有」）
console.log('\n== 汇总 ' + results.filter(r => r.ok).length + '/' + results.length + ' ==')
await b.close()
