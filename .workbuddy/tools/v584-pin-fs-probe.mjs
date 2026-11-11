/**
 * v584 真机验证：底部汇总条（合计/下单金额/商品数）在全屏模式下可见
 *   P1 只读态 · 非全屏：.pin 可见、未被遮挡，与合计栏间距 = 14px
 *      （= flex gap 10 + 补偿 margin-top 4，与原「margin-top:14px」等价 ⇒ 非全屏观感不变）
 *   P2 只读态 · 全屏：.pin 在视口内、未被遮挡（elementFromPoint 命中它）、与合计栏间距 0（贴合成一条）
 *   P3 全屏下文案含「下单金额 ¥…」+「N 个商品 · N 个报单单元」
 *   P4 编辑态 · 全屏：点全屏层内「改单」进编辑（主管会弹角色确认，点「确认」）⇒ .edit-summary 可见、间距 0
 *   P5 退出全屏：.pin 间距回到 14（没把非全屏布局改坏）
 * 不点「保存」，不改任何数据。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v584-pin-fullscreen'
const GAP_NORMAL = 14   // 改前 .pin{margin-top:14px} 的实测值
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

/* 汇总条状态：可见性用 elementFromPoint 实测（被 fixed 层盖住时一定拿不到自己） */
const JS_STATE = (sel) => `(() => {
  const pin = document.querySelector('${sel}')
  const bar = document.querySelector('.col-total-bar')
  const fs = !!document.querySelector('.grid-area.is-fs')
  if (!pin) return JSON.stringify({ found: false, fs })
  const r = pin.getBoundingClientRect()
  const br = bar ? bar.getBoundingClientRect() : null
  const cx = r.left + Math.min(40, r.width / 2)
  const cy = r.top + r.height / 2
  const hit = document.elementFromPoint(cx, cy)
  return JSON.stringify({
    found: true, fs: !!fs,
    top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), h: +r.height.toFixed(1),
    inViewport: r.top >= 0 && r.bottom <= window.innerHeight + 0.5,
    covered: !(hit && (pin.contains(hit) || hit === pin)),
    hitTag: hit ? (hit.tagName + '.' + (hit.className || '')).slice(0, 60) : null,
    gap: br ? +(r.top - br.bottom).toFixed(1) : null,
    prevGap: (() => {
      const p = pin.previousElementSibling
      if (!p) return null
      const pr = p.getBoundingClientRect()
      if (!pr.height) return null
      return +(r.top - pr.bottom).toFixed(1)
    })(),
    fromBottom: +(window.innerHeight - r.bottom).toFixed(1),
    text: (pin.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120),
    boundary: /页面出错了/.test(document.body.innerText || '')
  })
})()`

const JS_TOGGLE_FS = `(() => {
  const b = document.querySelector('.grid-fs-btn')
  if (!b) return 'NO_FS_BTN'
  b.click(); return 'CLICKED'
})()`

/* 全屏层内的「改单」入口（v209 在主工具栏那份会让位，这里取可见的那一个） */
const JS_ENTER_EDIT_FS = `(() => {
  const bs = [...document.querySelectorAll('button')].filter(x => /^改单$/.test((x.innerText || '').trim()))
  const b = bs.find(x => x.closest('.is-fs')) || bs.find(x => !x.disabled)
  if (!b) return 'NO_EDIT_BTN'
  if (b.disabled) return 'EDIT_DISABLED'
  b.click(); return 'CLICKED'
})()`

/* 角色确认弹窗：主管无填报权限时会先问「仍要进入编辑吗？」 */
const JS_CONFIRM = `(() => {
  const btn = [...document.querySelectorAll('.ui-modal-overlay button, [class*=modal] button')]
    .find(x => /^确认$/.test((x.innerText || '').trim()))
  if (!btn) return 'NO_CONFIRM'
  btn.click(); return 'CONFIRMED'
})()`

let browser
const log = (...a) => console.log(...a)
const results = {}
try {
  fs.mkdirSync(OUT, { recursive: true })
  browser = await launch()
  const page = await browser.newPage()
  await page.enable()
  const move = (x, y) => page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })

  await page.goto(BASE, 3500)
  log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 6000)
  await sleep(3000)
  await move(1200, 300)

  // ── P1 非全屏
  await page.eval(`(()=>{var b=document.querySelector('.pin');if(b)b.scrollIntoView({block:'center'});return 1})()`)
  await sleep(600)
  let s = JSON.parse(await page.eval(JS_STATE('.pin')))
  log('P1 非全屏:', JSON.stringify(s))
  results.p1 = !!s.found && s.covered === false && Math.abs((s.gap ?? 99) - GAP_NORMAL) <= 1
  await page.screenshot(OUT + '/真机-非全屏-汇总条.png')

  // ── P2 进全屏
  log('点全屏:', await page.eval(JS_TOGGLE_FS))
  await sleep(1200)
  await move(900, 400)
  await sleep(300)
  s = JSON.parse(await page.eval(JS_STATE('.pin')))
  log('P2 全屏:', JSON.stringify(s))
  results.p2 = !!s.found && s.fs === true && s.covered === false && s.inViewport === true && Math.abs(s.gap ?? 99) <= 1.5
  results.p3 = /下单金额/.test(s.text) && /个商品/.test(s.text) && /个报单单元/.test(s.text)
  log('P3 文案:', s.text)
  await page.screenshot(OUT + '/真机-全屏-汇总条可见.png')

  // ── P4 全屏内「改单」⇒ 编辑态全屏看汇总行（不保存）
  log('全屏内点改单:', await page.eval(JS_ENTER_EDIT_FS))
  await sleep(900)
  log('角色确认:', await page.eval(JS_CONFIRM))
  await sleep(2600)
  const e = JSON.parse(await page.eval(JS_STATE('.edit-summary')))
  const editInfo = JSON.parse(await page.eval(`(()=>JSON.stringify({
    editTbl: !!document.querySelector('.edit-tbl'), footRow: !!document.querySelector('.foot-row'),
    hint: !!document.querySelector('.edit-hint'), fs: !!document.querySelector('.grid-area.is-fs')
  }))()`))
  log('P4 编辑态全屏:', JSON.stringify({ ...e, ...editInfo }))
  results.p4 = !!e.found && e.fs === true && e.covered === false && e.inViewport === true && Math.abs(e.prevGap ?? 99) <= 1.5 && editInfo.editTbl
  await page.screenshot(OUT + '/真机-编辑态全屏-汇总行.png')

  // ── P5 退出全屏（编辑态先退出到只读：点「取消/返回」不落库，改用直接切全屏观察 .pin 不可用 ⇒ 新建一页只读）
  log('\n=== 结论（编辑态页面） ===')
  for (const [k, v] of Object.entries(results)) log(k.toUpperCase(), v ? 'PASS' : 'FAIL')
  log('errors:', JSON.stringify((page.errors || []).slice(-4)))

  // 新开一页做 P5：只读 → 全屏 → 退出全屏，确认 .pin 间距回到 14
  const p2 = await browser.newPage()
  await p2.enable()
  await p2.goto(BASE, 2500)
  await p2.eval(JS_LOGIN(USER, PASS))
  await p2.goto(BASE + '/#/forecast', 6000)
  await sleep(2800)
  await p2.eval(JS_TOGGLE_FS)
  await sleep(1000)
  const f1 = JSON.parse(await p2.eval(JS_STATE('.pin')))
  await p2.eval(JS_TOGGLE_FS)
  await sleep(1000)
  await p2.eval(`(()=>{var b=document.querySelector('.pin');if(b)b.scrollIntoView({block:'center'});return 1})()`)
  await sleep(400)
  const f2 = JSON.parse(await p2.eval(JS_STATE('.pin')))
  log('P5 全屏→退出全屏:', JSON.stringify({ fsWhenFs: f1.fs, gapWhenFs: f1.gap, fsAfter: f2.fs, gapAfter: f2.gap, covered: f2.covered }))
  results.p5 = f1.fs === true && f2.fs === false && f2.covered === false && Math.abs((f2.gap ?? 99) - GAP_NORMAL) <= 1

  log('\n=== 最终结论 ===')
  for (const [k, v] of Object.entries(results)) log(k.toUpperCase(), v ? 'PASS' : 'FAIL')
  log('ALL', Object.values(results).every(Boolean) ? 'PASS' : 'FAIL')
} catch (err) {
  log('ERR', err.message)
} finally {
  if (browser) await browser.close()
}
