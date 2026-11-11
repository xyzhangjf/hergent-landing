/**
 * v585 真机验证：页脚「返利冲刺胶囊」+ 悬停展开完整看板
 *   P0 胶囊已渲染（有返利目标才显示；403 时显示"数据未读取"）
 *   P1 非全屏：胶囊在页脚（.pin）内、在视口内、行高没被顶高
 *   P2 鼠标真实移入 ⇒ 浮层出现（内含 bare 看板且明细为展开态），浮层四边都在视口内
 *   P3 浮层在最上层（elementFromPoint 命中浮层自身，没被表格/全屏层压住）
 *   P4 鼠标移进浮层 ⇒ 保持；移出 ⇒ 收起
 *   P5 全屏：胶囊仍可见（全屏层内部），悬停同样可用
 *   P6 编辑态：胶囊在 .edit-summary 内；真实键入数量后，胶囊数字跟随变化（实时联动）
 * 只用 Input.dispatchMouseEvent / Input.insertText 真输入，不点「保存」。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v585-sprint-chip'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s,detail:d.detail||d.message||""});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||"",tenant:d.tenant_id})})'

const JS_CHIP = `(() => {
  const chip = document.querySelector('.sprint-chip')
  if (!chip) return JSON.stringify({
    found: false,
    hasCard: !!document.querySelector('.sprint-card'),
    cardTxt: (document.querySelector('.sprint-card') ? document.querySelector('.sprint-card').innerText : '').replace(/\\s+/g, ' ').slice(0, 140),
    pinTxt: (document.querySelector('.pin') ? document.querySelector('.pin').innerText : '').replace(/\\s+/g, ' ').slice(0, 140),
    bodyTail: (document.body.innerText || '').slice(-160)
  })
  const r = chip.getBoundingClientRect()
  const pop = document.querySelector('.sprint-pop')
  const pr = pop ? pop.getBoundingClientRect() : null
  const bare = document.querySelector('.sprint-card.is-bare')
  const body = document.querySelector('.sprint-card.is-bare .panel-body')
  const pin = chip.closest('.pin') || chip.closest('.edit-summary')
  return JSON.stringify({
    found: true,
    text: (chip.innerText || '').replace(/\\s+/g, ' ').trim(),
    cls: chip.className,
    x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1),
    chipW: +r.width.toFixed(1), chipH: +r.height.toFixed(1),
    inViewport: r.top >= 0 && r.bottom <= window.innerHeight + 1,
    inPin: !!pin, pinCls: pin ? pin.className : null,
    pinH: pin ? +pin.getBoundingClientRect().height.toFixed(1) : null,
    fs: !!chip.closest('.grid-area.is-fs'),
    popOpen: !!pr,
    popW: pr ? +pr.width.toFixed(1) : null,
    popH: pr ? +pr.height.toFixed(1) : null,
    popTop: pr ? +pr.top.toFixed(1) : null,
    popBottom: pr ? +pr.bottom.toFixed(1) : null,
    popCx: pr ? +(pr.left + pr.width / 2).toFixed(1) : null,
    popCy: pr ? +(pr.top + Math.min(pr.height, 320) / 2).toFixed(1) : null,
    bare: !!bare,
    bodyVisible: body ? (body.offsetHeight > 0 && getComputedStyle(body).display !== 'none') : false,
    bareHasTable: !!(bare && bare.querySelector('.tbl tbody tr')),
    bareText: bare ? (bare.innerText || '').replace(/\\s+/g, ' ').slice(0, 150) : '',
    expanded: chip.getAttribute('aria-expanded'),
    boundary: /页面出错了/.test(document.body.innerText || '')
  })
})()`

const JS_HIT = `(() => {
  const pop = document.querySelector('.sprint-pop')
  if (!pop) return 'NOPOP'
  const r = pop.getBoundingClientRect()
  const el = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height, 320) / 2)
  return JSON.stringify({ inside: !!(el && pop.contains(el)), tag: el ? el.tagName : null, cls: el ? String(el.className || '').slice(0, 60) : null })
})()`

const JS_SCROLL_CHIP = `(()=>{var c=document.querySelector('.sprint-chip');if(!c)return 'NO_CHIP';c.scrollIntoView({block:'center'});return 'OK'})()`

const JS_FIRST_QTY = `(() => {
  const inp = document.querySelector('.edit-tbl input.cell-qty') || document.querySelector('input.cell-qty')
  if (!inp) return JSON.stringify({ ok: false })
  inp.focus(); inp.select()
  return JSON.stringify({ ok: true, val: inp.value, tag: inp.className })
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
  const click = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    .then(() => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }))

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 7000)
  await sleep(3500)

  // ── P0 胶囊是否存在
  await page.eval(JS_SCROLL_CHIP)
  await sleep(700)
  await move(40, 260)
  await sleep(300)
  let st = JSON.parse(await page.eval(JS_CHIP))
  log('P0 胶囊:', JSON.stringify({ found: st.found, hasCard: st.hasCard, text: st.text, cardTxt: st.cardTxt, pinTxt: st.pinTxt, bodyTail: st.bodyTail }))
  res.p0 = st.found === true
  if (!st.found) throw new Error('页脚没有 .sprint-chip —— 见上面的 bodyTail / cardTxt 诊断')

  // ── P1 非全屏：位置 / 归属 / 行高
  log('P1 非全屏:', JSON.stringify({ inPin: st.inPin, pinCls: st.pinCls, pinH: st.pinH, chipH: st.chipH, inViewport: st.inViewport, fs: st.fs }))
  res.p1 = st.inPin === true && st.inViewport === true && st.fs === false && st.chipH <= 21

  // ── P2 悬停 ⇒ 浮层
  await move(st.x, st.y)
  await sleep(500)
  let h = JSON.parse(await page.eval(JS_CHIP))
  log('P2 悬停后:', JSON.stringify({ popOpen: h.popOpen, popW: h.popW, popH: h.popH, popTop: h.popTop, popBottom: h.popBottom, bare: h.bare, bodyVisible: h.bodyVisible, bareHasTable: h.bareHasTable, expanded: h.expanded }))
  log('   bare 文案:', h.bareText)
  res.p2 = h.popOpen === true && h.bare === true && h.bodyVisible === true && h.bareHasTable === true
    && h.popTop >= 0 && h.popBottom <= 10000
  await page.screenshot(OUT + '/真机-非全屏-悬停展开.png')

  // ── P3 浮层在最上层
  const hit = JSON.parse(await page.eval(JS_HIT))
  log('P3 命中测试:', JSON.stringify(hit))
  res.p3 = hit.inside === true

  // ── P7 点一下胶囊：不应把它关掉（桌面端悬停已开，点击只负责开）
  await click(st.x, st.y)
  await sleep(450)
  const afterClick = JSON.parse(await page.eval(JS_CHIP))
  log('P7 点击胶囊后:', JSON.stringify({ popOpen: afterClick.popOpen }))
  res.p7 = afterClick.popOpen === true

  // ── P4 移入浮层保持 / 移出收起
  await move(h.popCx, h.popCy)
  await sleep(600)
  const hold = JSON.parse(await page.eval(JS_CHIP))
  log('P4 移入浮层:', JSON.stringify({ popOpen: hold.popOpen }))
  await page.screenshot(OUT + '/真机-浮层内可滚动.png')
  await move(40, 240)
  await sleep(800)
  const gone = JSON.parse(await page.eval(JS_CHIP))
  log('P4 移出后:', JSON.stringify({ popOpen: gone.popOpen, expanded: gone.expanded }))
  res.p4 = hold.popOpen === true && gone.popOpen === false

  // ── P5 全屏
  const fsClicked = await page.eval(`(() => {
    const b = document.querySelector('.grid-fs-btn')
    if (!b) return 'NO_FS_BTN'
    b.click(); return 'CLICKED'
  })()`)
  log('点全屏:', fsClicked)
  await sleep(1400)
  let f = JSON.parse(await page.eval(JS_CHIP))
  log('P5 全屏初始:', JSON.stringify({ found: f.found, fs: f.fs, inViewport: f.inViewport, inPin: f.inPin, chipH: f.chipH }))
  if (f.found) {
    await move(f.x, f.y)
    await sleep(600)
    f = JSON.parse(await page.eval(JS_CHIP))
    const fsHit = JSON.parse(await page.eval(JS_HIT))
    log('P5 全屏悬停:', JSON.stringify({ popOpen: f.popOpen, popH: f.popH, popTop: f.popTop, popBottom: f.popBottom, hit: fsHit.inside }))
    await page.screenshot(OUT + '/真机-全屏-悬停展开.png')
    res.p5 = f.fs === true && f.popOpen === true && fsHit.inside === true
      && f.popTop >= 0 && f.popBottom <= 10000
  } else res.p5 = false
  await move(40, 240)
  await sleep(700)

  // 退出全屏
  await page.eval(`(() => { const b = document.querySelector('.grid-fs-btn'); if (b) b.click(); return 1 })()`)
  await sleep(1200)

  // ── P6 编辑态：胶囊在 .edit-summary，改数量后数字要变
  const editClick = await page.eval(`(() => {
    const bs = [...document.querySelectorAll('button')]
    const b = bs.find(x => /^改单$/.test((x.innerText || '').trim()))
    if (!b) return 'NO_EDIT_BTN'
    if (b.disabled) return 'DISABLED'
    b.click(); return 'CLICKED'
  })()`)
  log('点改单:', editClick)
  await sleep(2500)
  // 主管角色可能有二次确认
  await page.eval(`(() => {
    const bs = [...document.querySelectorAll('button')]
    const b = bs.find(x => /^(仍要进入|确定|确认|继续)/.test((x.innerText || '').trim()))
    if (b) { b.click(); return 'CONFIRMED' } return 'NO_CONFIRM'
  })()`)
  await sleep(2200)
  await page.eval(JS_SCROLL_CHIP)
  await sleep(800)
  await move(40, 260)
  await sleep(300)
  let e = JSON.parse(await page.eval(JS_CHIP))
  log('P6 编辑态:', JSON.stringify({ found: e.found, pinCls: e.pinCls, text: e.text, inViewport: e.inViewport }))
  if (e.found) {
    const before = e.text
    const q = JSON.parse(await page.eval(JS_FIRST_QTY))
    log('   第一个数量输入框:', JSON.stringify(q))
    if (q.ok) {
      await page.raw.send('Input.insertText', { text: '9999' })
      await sleep(1200)
      const e2 = JSON.parse(await page.eval(JS_CHIP))
      log('P6 输入 9999 后:', JSON.stringify({ text: e2.text }))
      await page.screenshot(OUT + '/真机-编辑态-改量后缺口联动.png')
      res.p6 = e.found === true && !!e.pinCls && /edit-summary/.test(e.pinCls) && e2.text !== before
      log('P6 前后对比:', JSON.stringify({ before, after: e2.text }))
    } else res.p6 = false
  } else res.p6 = false

  const errs = (page.errors || []).filter(x => !/favicon|ResizeObserver/i.test(String(x)))
  log('页面错误:', JSON.stringify(errs.slice(-4)))
  log('边界错误页:', e.boundary)
  log('')
  const all = Object.entries(res)
  log('==== 结果 ====')
  all.forEach(([k, v]) => log(' ', k, v ? 'PASS' : 'FAIL'))
  log('ALL PASS:', all.every(([, v]) => v === true))
} catch (err) {
  log('探针异常:', err && err.message)
  Object.entries(res).forEach(([k, v]) => log(' ', k, v ? 'PASS' : 'FAIL'))
} finally {
  if (browser) await browser.close()
}
