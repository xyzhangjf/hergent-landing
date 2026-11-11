/**
 * v592 真机验证：编辑态「格内即输入框」（Excel 式无框出血）
 *   两档密度都量：舒适（用户实际用的档）/ 紧凑
 *   G1 输入框宽度 = 单元格宽度（±1px），左右不外溢、不内缩
 *   G2 无边框 / 无圆角 / 透明底
 *   G3 行高未被改变（20~23px）
 *   G4 点一下 ⇒ 单元格自身出选中框（不是格里小框）+ 全选
 *   G5 键入替换成立
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v592-excel-cell'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s,detail:d.detail||d.message||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||""})})'

const JS_ENTER_EDIT = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('改单') && x.offsetParent !== null)
  if (!b) return JSON.stringify({ ok: false })
  b.click(); return JSON.stringify({ ok: true })
})()`

const JS_CONFIRM = `(() => {
  const m = document.querySelector('.imp-modal, .modal, [role="dialog"]')
  if (!m) return JSON.stringify({ ok: false })
  const b = [...m.querySelectorAll('button')].find(x => /仍要|确定|进入|确认/.test(x.textContent || ''))
  if (!b) return JSON.stringify({ ok: false })
  b.click(); return JSON.stringify({ ok: true, label: (b.textContent || '').trim() })
})()`

// 量「数据行里」的第一个数量格（跳过分组行/表头）
const JS_MEASURE = `(() => {
  const tbl = document.querySelector('table.edit-tbl')
  if (!tbl) return JSON.stringify({ ok: false, reason: 'no edit-tbl' })
  const rows = [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelector('td.qty-cell input.cell-qty'))
  const td = rows.length ? rows[0].querySelector('td.qty-cell') : null
  const inp = td ? td.querySelector('input.cell-qty') : null
  if (!td || !inp) return JSON.stringify({ ok: false, reason: 'no cell' })
  const cs = getComputedStyle(inp), ts = getComputedStyle(td)
  const t = td.getBoundingClientRect(), i = inp.getBoundingClientRect()
  return JSON.stringify({
    ok: true,
    density: document.documentElement.getAttribute('data-density') || '(none)',
    tdPad: ts.padding, cellW: +t.width.toFixed(1), cellH: +t.height.toFixed(1),
    inpW: +i.width.toFixed(1), inpH: +i.height.toFixed(1),
    dw: +(i.width - t.width).toFixed(1), dh: +(i.height - t.height).toFixed(1),
    dxL: +(i.left - t.left).toFixed(1), dxR: +(t.right - i.right).toFixed(1),
    border: cs.borderTopWidth, radius: cs.borderTopLeftRadius, bg: cs.backgroundColor,
    rowH: +rows[0].getBoundingClientRect().height.toFixed(1),
    x: +(i.left + i.width / 2).toFixed(1), y: +(i.top + i.height / 2).toFixed(1)
  })
})()`

const JS_SET_DENSITY = (d) => `(() => {
  document.documentElement.setAttribute('data-density', ${JSON.stringify(d)})
  return new Promise(r => setTimeout(() => r(document.documentElement.getAttribute('data-density')), 350))
})()`

const JS_AFTER_CLICK = `(() => {
  const tbl = document.querySelector('table.edit-tbl')
  const rows = tbl ? [...tbl.querySelectorAll('tbody tr')].filter(tr => tr.querySelector('td.qty-cell input.cell-qty')) : []
  const td = rows.length ? rows[0].querySelector('td.qty-cell') : null
  if (!td) return JSON.stringify({ ok: false })
  const cs = getComputedStyle(td), inp = td.querySelector('input.cell-qty')
  return JSON.stringify({
    ok: true, tdSelected: td.classList.contains('selected'),
    tdOutline: cs.outlineWidth, tdBg: cs.backgroundColor,
    active: document.activeElement === inp,
    start: inp ? inp.selectionStart : null, end: inp ? inp.selectionEnd : null,
    val: inp ? String(inp.value) : null
  })
})()`

let browser
const log = (...a) => console.log(...a)
const res = {}
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  const down = (x, y, n) => page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: n })
  const up = (x, y, n) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: n })
  const click1 = async (x, y) => { await move(x, y); await down(x, y, 1); await up(x, y, 1); await sleep(450) }

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(4000)
  log('构建:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))

  log('改单:', await page.eval(JS_ENTER_EDIT))
  await sleep(900)
  const c = JSON.parse(await page.eval(JS_CONFIRM))
  log('确认框:', JSON.stringify(c))
  if (c.ok) await sleep(1500)
  await page.screenshot(OUT + '/G0-编辑网格.png')

  for (const d of ['cozy', 'compact']) {
    log('设密度:', await page.eval(JS_SET_DENSITY(d)))
    await sleep(400)
    const m = JSON.parse(await page.eval(JS_MEASURE))
    log('  ' + d + ' 几何:', JSON.stringify(m))
    const ok = m.ok && Math.abs(m.dw) <= 1 && Math.abs(m.dxL) <= 1 && Math.abs(m.dxR) <= 1
      && parseFloat(m.border) === 0 && parseFloat(m.radius) === 0 && (m.bg === 'rgba(0, 0, 0, 0)')
      && Math.abs(m.inpH - 20) <= 0.5
    res['g_' + d] = ok
    if (d === 'cozy') {
      await page.screenshot(OUT + '/G1-舒适档.png')
      // 行高回归：运行时还原 v591 旧样式，行高必须一模一样（证明本次只动了横向/边框，没碰高度链）
      await page.eval(`(() => {
        const s = document.createElement('style'); s.id = 'oldcell'
        s.textContent = '.cross-tbl .cell-input{margin:0!important;width:100%!important;border:1px solid var(--bd)!important;border-radius:4px!important;background:#fff!important;padding:0 6px!important}'
        document.head.appendChild(s); return 1
      })()`)
      await sleep(300)
      const old = JSON.parse(await page.eval(JS_MEASURE))
      log('  旧样式对照行高:', old.rowH, '| 新样式行高:', m.rowH)
      res.g_rowh = old.rowH === m.rowH
      await page.eval(`(() => { const s = document.getElementById('oldcell'); if (s) s.remove(); return 1 })()`)
      await sleep(250)
      await click1(m.x, m.y)
      const a = JSON.parse(await page.eval(JS_AFTER_CLICK))
      log('  G4 点击后:', JSON.stringify(a))
      res.g4 = a.ok && a.tdSelected && a.active && parseFloat(a.tdOutline) >= 2 && a.start === 0 && a.end === String(a.val).length
      await page.screenshot(OUT + '/G4-选中格.png')
      await page.raw.send('Input.insertText', { text: '9' })
      await sleep(400)
      const a2 = JSON.parse(await page.eval(JS_AFTER_CLICK))
      log('  G5 键入 9:', JSON.stringify(a2))
      res.g5 = a2.val === '9'
      await page.screenshot(OUT + '/G5-键入.png')
    } else {
      await page.screenshot(OUT + '/G2-紧凑档.png')
    }
  }

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-5)))
} catch (e) {
  log('探针异常:', e && e.message)
  res.error = String(e && e.message)
} finally {
  if (browser) { try { await browser.close() } catch { /* ignore */ } }
}
log('\n=== 结果 ===')
for (const k of ['g_cozy', 'g_compact', 'g_rowh', 'g4', 'g5']) log(k, res[k] ? 'PASS' : 'FAIL')
process.exit(0)
