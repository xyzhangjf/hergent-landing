/* v676d：完整验收 —— 列设置面板（查看态/改单态）+ 点外关闭 + 采购单列面板回归 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/'
const R = []
const check = (n, ok, extra = '') => { R.push({ n, ok }); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (extra ? ' | ' + extra : '')) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast')
await sleep(11000)

const box = `(el) => { const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), left: Math.round(b.left), right: Math.round(b.right), bottom: Math.round(b.bottom) } }`

const AUDIT = `(() => {
  const m = document.querySelector('.col-menu'); if (!m) return { err: 'no-menu' }
  const B = ${box}
  const p = B(m)
  const ctrls = [...m.querySelectorAll('.cm-sel, .cm-in, .scheme-name-ipt, .cm-btn')].map(el => ({ cls: el.className, ...B(el), fs: getComputedStyle(el).fontSize, rad: getComputedStyle(el).borderTopLeftRadius }))
  const grid = [...m.querySelectorAll('.cm-grid .cm-sel')].map(el => B(el))
  return {
    panel: { ...p, scrollH: m.scrollHeight, clientH: m.clientHeight, scrollW: m.scrollWidth, clientW: m.clientWidth },
    secs: [...m.children].map(e => ({ cls: e.className, ...B(e), pt: getComputedStyle(e).paddingTop })),
    ctrls, grid,
    sub: m.querySelector('.col-menu-sub') ? m.querySelector('.col-menu-sub').textContent.trim() : null,
    subtitleTopDelta: (() => { const t = m.querySelector('.cm-hd-t'), s = m.querySelector('.col-menu-sub'); if (!t || !s) return null; return Math.round(B(s).top - B(t).bottom) })(),
    liDraggable: [...m.querySelectorAll('.col-menu-list li')].filter(li => li.draggable).length,
    liTotal: m.querySelectorAll('.col-menu-list li').length,
    delBtnOpacity: (() => { const d = m.querySelector('.col-menu-del'); return d ? getComputedStyle(d).opacity : null })(),
    alignDelta: (() => {
      // 列清单内容左缘 vs 分区标题左缘（都相对面板左缘，差 ≤4px 视为对齐）
      const pr = m.getBoundingClientRect().left
      const li = m.querySelector('.col-menu-list li')
      const cb = li && li.querySelector('.drag')
      const sec = m.querySelector('.col-menu-view') || m.querySelector('.col-menu-schemes')
      const st = sec && sec.querySelector('.cm-sec-t, .cm-label')
      if (!cb || !st) return null
      return Math.round((cb.getBoundingClientRect().left - pr) - (st.getBoundingClientRect().left - pr))
    })(),
  }
})()`

// ══ 查看态
await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
await sleep(900)
console.log('BUILD:', await page.eval('window.__HG_BUILD__ + " / " + document.documentElement.getAttribute("data-build")'))
const a = await page.eval(AUDIT)
console.log('VIEW panel', JSON.stringify(a.panel), 'sub=', a.sub)
check('查看态：面板渲染', !!a.panel)
check('查看态：无横向溢出', a.panel.scrollW <= a.panel.clientW + 1, `${a.panel.scrollW}/${a.panel.clientW}`)
check('查看态：面板整体在视口内', a.panel.bottom <= 913, 'bottom=' + a.panel.bottom)
check('查看态：控件等高 28', new Set(a.ctrls.map(c => c.h)).size === 1 && a.ctrls[0].h === 28, JSON.stringify([...new Set(a.ctrls.map(c => c.h))]))
check('查看态：控件同字号 12', new Set(a.ctrls.map(c => c.fs)).size === 1 && a.ctrls[0].fs === '12px')
check('查看态：控件同圆角 8', new Set(a.ctrls.map(c => c.rad)).size === 1 && a.ctrls[0].rad === '8px')
check('查看态：分组/冻结列下拉左缘对齐', a.grid.length === 2 && a.grid[0].left === a.grid[1].left, JSON.stringify(a.grid.map(g => g.left)))
check('查看态：标题有副标题', !!a.sub, String(a.sub))
check('查看态：可拖行存在', a.liDraggable > 0, `${a.liDraggable}/${a.liTotal}`)
check('查看态：列清单与分区标题左缘对齐', Math.abs(a.alignDelta) <= 4, 'delta=' + a.alignDelta + 'px')
const a1 = { left: a.panel.left, top: a.panel.top, w: a.panel.w, h: a.panel.h }
await page.screenshot(OUT + '_v676_final_view.png', { clip: { x: a1.left - 10, y: Math.max(0, a1.top - 10), width: a1.w + 20, height: Math.min(913 - Math.max(0, a1.top - 10), a1.h + 20), scale: 2 } })

// ══ 点面板外关闭（🔴 必须分两次 eval：`showColMenu=false` 后 Vue 在 nextTick 才 patch DOM，
//     同一次 eval 里同步读 `.col-menu` 一定还是旧的 ⇒ 会把「能关」误判成「关不掉」）
const hasOv = await page.eval(`(() => { const ov = document.querySelector('.col-menu-overlay'); if (!ov) return 'no-overlay'; ov.click(); return 'clicked' })()`)
await sleep(500)
const closed = await page.eval(`document.querySelector('.col-menu') ? 'still-open' : 'closed'`)
check('查看态：点面板外收起', hasOv === 'clicked' && closed === 'closed', hasOv + '/' + closed)
await sleep(200)

// ══ 改单态
await page.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => (x.innerText||'').trim() === '改单'); if (b) b.click(); return 1 })()`)
await sleep(3500)
await page.eval(`(() => { const t = document.querySelector('.edit-tbl'); const g = t ? t.querySelector('.col-cfg.gear') : null; if (g) g.click(); return 1 })()`)
await sleep(900)
const e = await page.eval(AUDIT)
console.log('EDIT panel', JSON.stringify(e.panel), 'sub=', e.sub)
check('改单态：面板渲染', !!e.panel)
check('改单态：无横向溢出', e.panel.scrollW <= e.panel.clientW + 1)
check('改单态：控件等高 28', new Set(e.ctrls.map(c => c.h)).size === 1 && e.ctrls[0].h === 28)
check('改单态：有方案名输入框', e.ctrls.some(c => /scheme-name-ipt/.test(c.cls)))
check('改单态：无「视图」分区', !e.secs.some(s => /col-menu-view/.test(s.cls)), e.secs.map(s => s.cls).join(','))
check('改单态：与查看态同块序（去掉视图）', JSON.stringify(e.secs.map(s => s.cls).filter(c => !/view/.test(c))) === JSON.stringify(a.secs.map(s => s.cls).filter(c => !/view/.test(c))), e.secs.map(s => s.cls).join(' | '))
const e1 = { left: e.panel.left, top: e.panel.top, w: e.panel.w, h: e.panel.h }
await page.screenshot(OUT + '_v676_final_edit.png', { clip: { x: e1.left - 10, y: Math.max(0, e1.top - 10), width: e1.w + 20, height: Math.min(913 - Math.max(0, e1.top - 10), e1.h + 20), scale: 2 } })

// ══ 采购单列表列面板回归（样式上提全局后不能被搞坏）
await page.goto(BASE + '/#/inventory/purchase')
await sleep(9000)
const hasGear = await page.eval(`document.querySelectorAll('.col-cfg.gear').length`)
if (hasGear) {
  await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
  await sleep(900)
  const ipl = await page.eval(`(() => {
    const m = document.querySelector('.col-menu'); if (!m) return { err: 'no-menu' }
    const B = ${box}
    return {
      panel: B(m), w: Math.round(m.getBoundingClientRect().width),
      secs: [...m.children].map(e => ({ cls: e.className, h: B(e).h })),
      viewPad: (() => { const v = m.querySelector('.col-menu-view'); return v ? getComputedStyle(v).paddingLeft : null })(),
      hasAdd: !!m.querySelector('.col-menu-add'),
      labelFs: (() => { const l = m.querySelector('.cm-label'); return l ? getComputedStyle(l).fontSize : null })(),
      overflowX: m.scrollWidth > m.clientWidth,
    }
  })()`)
  console.log('IPL', JSON.stringify(ipl))
  check('采购单：列面板仍能打开', !!ipl.panel && !ipl.err)
  check('采购单：无横向溢出', !ipl.overflowX)
  check('采购单：视图块吃到内边距', ipl.viewPad === '12px', String(ipl.viewPad))
  check('采购单：自定义字段标题有样式', ipl.labelFs === '11px', String(ipl.labelFs))
} else {
  // mptestsp（微信审核账号）不持 inventory 能力 —— 不是缺陷，转静态核对（v676e-orphan-check）
  const where = await page.eval(`location.hash + ' | ' + (document.body.innerText || '').replace(/\\s+/g,' ').slice(0, 80)`)
  console.log('SKIP | 采购单：mptestsp 无 inventory 能力 | ' + where)
}

console.log('\n== 汇总 ' + R.filter(r => r.ok).length + '/' + R.length + ' ==')
console.log('FAILS: ' + JSON.stringify(R.filter(r => !r.ok).map(r => r.n)))
await b.close()
