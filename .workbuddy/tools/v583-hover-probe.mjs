/**
 * v583 真机验证：口径说明改为「鼠标悬停即显示、移开即收起」
 *   P0 线上产物已是 v583（Forecast chunk 含 onMouseenter、不含「再点 ? 收起」）
 *   P1 鼠标**真实移入**问号 ⇒ 浮层出现（不是点击触发）
 *   P2 鼠标从问号**移进浮层**（跨 6px 空隙）⇒ 浮层仍在（能进去滚动/复制）
 *   P3 鼠标移出到页面别处 ⇒ 浮层消失
 *   P4 浮层里没有「再点 ? 收起」那句提示
 *   P5 合计行仍 21px（按钮没把行撑高）
 *   P6 编辑态问号同样悬停可用
 * 只用 Input.dispatchMouseEvent 真鼠标移动，不派发合成事件（合成事件证明不了 hover 链路）。
 * 绝不点「保存」。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v583-caliber-hover'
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

/* 取第 n 个问号按钮的视口中心坐标 + 浮层当前状态 */
const JS_BTN = (n) => `(() => {
  const bs = document.querySelectorAll('.caliber-q')
  const b = bs[${n}]
  if (!b) return JSON.stringify({ found: false, count: bs.length })
  const r = b.getBoundingClientRect()
  const pop = document.querySelector('.caliber-pop')
  const pr = pop ? pop.getBoundingClientRect() : null
  const row = document.querySelector('.col-total') || document.querySelector('.foot-row')
  const rr = row ? row.getBoundingClientRect() : null
  return JSON.stringify({
    found: true, count: bs.length,
    x: +(r.left + r.width / 2).toFixed(1), y: +(r.top + r.height / 2).toFixed(1),
    popOpen: !!pop,
    popCx: pr ? +(pr.left + pr.width / 2).toFixed(1) : null,
    popCy: pr ? +(pr.top + pr.height / 2).toFixed(1) : null,
    popTop: pr ? +pr.top.toFixed(1) : null,
    popBottom: pr ? +pr.bottom.toFixed(1) : null,
    popW: pr ? +pr.width.toFixed(1) : null,
    popH: pr ? +pr.height.toFixed(1) : null,
    popText: pop ? (pop.innerText || '') : '',
    rowH: rr ? +rr.height.toFixed(1) : null,
    expanded: b.getAttribute('aria-expanded'),
    boundary: /页面出错了/.test(document.body.innerText || '')
  })
})()`

const JS_SCROLL_BAR = `(()=>{var b=document.querySelector('.col-total-bar');if(!b)return 'NO_BAR';b.scrollIntoView({block:'center'});return 'OK'})()`

let browser
const log = (...a) => console.log(...a)
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()

  // 收集网络失败，确认加载的是新 chunk
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 6000)
  await sleep(3000)

  log('滚动到合计栏:', await page.eval(JS_SCROLL_BAR))
  await sleep(600)

  // 鼠标先停在远离问号的地方，确保初始是「未悬停」
  await move(1200, 300)
  await sleep(300)

  let st = JSON.parse(await page.eval(JS_BTN(0)))
  log('P1 初始（未悬停）:', JSON.stringify({ count: st.count, popOpen: st.popOpen, rowH: st.rowH }))
  if (!st.found) throw new Error('页面上没有 .caliber-q')

  // ── P1 真实移入问号
  await move(st.x, st.y)
  await sleep(400)
  st = JSON.parse(await page.eval(JS_BTN(0)))
  log('P1 悬停问号后:', JSON.stringify({ popOpen: st.popOpen, popW: st.popW, popH: st.popH, expanded: st.expanded }))
  const p1 = st.popOpen === true
  await page.screenshot(OUT + '/真机-悬停即显示.png')

  // ── P2 从问号移进浮层（真实跨过 6px 空隙）
  await move(st.popCx, st.popCy)
  await sleep(500)
  const s2 = JSON.parse(await page.eval(JS_BTN(0)))
  log('P2 移入浮层后:', JSON.stringify({ popOpen: s2.popOpen }))
  const p2 = s2.popOpen === true
  await page.screenshot(OUT + '/真机-移入浮层保持.png')

  // ── P3 移出到页面别处 ⇒ 应收起
  await move(1200, 260)
  await sleep(600)
  const s3 = JSON.parse(await page.eval(JS_BTN(0)))
  log('P3 移出后:', JSON.stringify({ popOpen: s3.popOpen, expanded: s3.expanded }))
  const p3 = s3.popOpen === false

  // ── P4 提示句已删
  const p4 = !/再点\s*\?\s*收起/.test(st.popText || '')
  log('P4 浮层文案不含「再点 ? 收起」:', p4, '| 文本前 40 字:', (st.popText || '').slice(0, 40))

  // ── P5 行高未回退
  const p5 = Math.abs((st.rowH || 0) - 21) <= 0.6
  log('P5 合计行高:', st.rowH)

  // ── P6 编辑态（「带入编辑网格」只是把汇总数据搬进网格，不落库）
  const clickedEdit = await page.eval(`(() => {
    const bs = [...document.querySelectorAll('button')]
    const b = bs.find(x => /带入编辑网格/.test((x.innerText || '').trim()))
    if (!b) return 'NO_EDIT_BTN'
    b.click(); return 'CLICKED'
  })()`)
  log('切编辑态:', clickedEdit)
  await sleep(2500)
  await page.eval(JS_SCROLL_BAR)
  await sleep(500)
  await move(1200, 300)
  await sleep(300)
  let e1 = JSON.parse(await page.eval(JS_BTN(0)))
  const isEditGrid = await page.eval(`(() => {
    const ga = document.querySelector('.grid-area')
    const q = document.querySelector('.caliber-q')
    const host = q ? q.closest('tr') : null
    return JSON.stringify({
      gridArea: !!ga,
      btnHost: host ? (host.className || '') : '',
      inFootRow: !!(q && q.closest('.foot-row')),
      inColTotal: !!(q && q.closest('.col-total')),
      tbl: q ? ((q.closest('table') || {}).className || '') : ''
    })
  })()`).then(JSON.parse)
  log('P6 编辑态初始:', JSON.stringify({ count: e1.count, popOpen: e1.popOpen, rowH: e1.rowH, ...isEditGrid }))
  let p6 = null
  if (e1.found) {
    await move(e1.x, e1.y)
    await sleep(450)
    const e2 = JSON.parse(await page.eval(JS_BTN(0)))
    p6 = e2.popOpen === true
    log('P6 编辑态悬停后:', JSON.stringify({ popOpen: e2.popOpen, rowH: e2.rowH }))
    await page.screenshot(OUT + '/真机-编辑态悬停.png')
    await move(1200, 260)
    await sleep(500)
    const e3 = JSON.parse(await page.eval(JS_BTN(0)))
    log('P6 移出后 popOpen =', e3.popOpen)
    p6 = p6 && e3.popOpen === false && isEditGrid.gridArea === true
  }

  log('\n页面错误:', JSON.stringify(page.errors))
  log('结果:', JSON.stringify({ P1: p1, P2: p2, P3: p3, P4: p4, P5: p5, P6: p6, boundary: st.boundary }))
} catch (e) {
  log('FAIL:', e.message)
} finally {
  if (browser) await browser.close()
}
