/**
 * v620 回归：改了 SprintChip 的 attrs 转发，必须证明胶囊本体行为没坏。
 *   C1 悬停/点击胶囊 → 浮层 .sprint-pop 出现（attrs 转发不影响事件与 ref）
 *   C2 Esc 关闭浮层
 *   C3 浮层里看板卡有内容（不是空壳）
 *   截图：查看态 / 编辑态页脚局部（对比两态胶囊落点）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v620'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = []
const log = (...a) => console.log(...a)
const chk = (n, c, d = '') => { if (c) log('PASS', n, d); else { fail.push(n); log('FAIL', n, d) } }

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_FOOT = `(() => {
  const row = document.querySelector('.grid-area > .pin') || document.querySelector('.grid-area > .edit-summary')
  if (!row) return JSON.stringify({ ok: false })
  row.scrollIntoView({ block: 'center' })
  const b = row.getBoundingClientRect()
  return JSON.stringify({ ok: true, x: 0, y: Math.max(0, b.top - 8), width: window.innerWidth, height: Math.ceil(b.height + 16) })
})()`

const JS_ENTER = `(() => {
  const el = document.querySelector('.grid-area .sprint-chip')
  if (!el) return JSON.stringify({ ok: false, why: 'no chip' })
  el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
  el.click()
  return JSON.stringify({ ok: true })
})()`

const JS_POP = `(() => {
  const p = document.querySelector('.sprint-pop')
  if (!p) return JSON.stringify({ ok: false })
  const b = p.getBoundingClientRect()
  return JSON.stringify({ ok: true, w: +b.width.toFixed(1), h: +b.height.toFixed(1),
    x: +b.left.toFixed(1), y: +b.top.toFixed(1), txt: p.innerText.slice(0, 80).replace(/\\n/g, '|') })
})()`

const JS_CLICK_EDIT = `(()=>{
  function tx(el){ return el ? String(el.textContent || '').trim() : '' }
  var scope = document.querySelector('.tb-act'); if (!scope) return JSON.stringify({ok:false})
  var hit = null
  Array.from(scope.querySelectorAll('button')).forEach(function(b){ if (!hit && /改单/.test(tx(b))) hit = b })
  if (!hit) return JSON.stringify({ok:false})
  hit.click(); return JSON.stringify({ok:true})
})()`
const JS_CONFIRM = `(()=>{
  var m = document.querySelector('.ui-modal-card'); if (!m) return JSON.stringify({ok:false})
  var hit = null
  Array.from(m.querySelectorAll('button')).forEach(function(b){ if(!hit && /^(确认|仍要进入|继续|确定)$/.test(b.textContent.trim())) hit=b })
  if (!hit) return JSON.stringify({ok:false})
  hit.click(); return JSON.stringify({ok:true})
})()`
const JS_ESC = `(()=>{ document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return 1 })()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  await page.eval(JS_LOGIN('mptestsp', 'Mpsup@1'))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9500)
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 913, deviceScaleFactor: 1, mobile: false })
  await sleep(900)

  const clip = JSON.parse(await page.eval(JS_FOOT))
  await sleep(400)
  await page.screenshot(OUT + '/V1-foot-readonly.png', { clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height } })
  log('截图 V1 页脚（查看态）', JSON.stringify(clip))

  log('打开浮层:', await page.eval(JS_ENTER))
  await sleep(900)
  const pop = JSON.parse(await page.eval(JS_POP))
  log('浮层:', JSON.stringify(pop))
  chk('C1', pop.ok && pop.w > 200 && pop.h > 100, `w=${pop.w} h=${pop.h}`)
  chk('C3', pop.ok && /未达标|缺口|达成/.test(pop.txt || ''), (pop.txt || '').slice(0, 40))
  await page.screenshot(OUT + '/V3-foot-chip-pop.png', { clip: { x: 0, y: Math.max(0, clip.y - 260), width: 1600, height: 300 } })
  await page.eval(JS_ESC)
  await sleep(500)
  const pop2 = JSON.parse(await page.eval(JS_POP))
  chk('C2', !pop2.ok, JSON.stringify(pop2))

  log('点改单:', await page.eval(JS_CLICK_EDIT))
  await sleep(700)
  log('确认:', await page.eval(JS_CONFIRM))
  for (let i = 0; i < 20; i++) {
    await sleep(500)
    const st = JSON.parse(await page.eval(`(()=>JSON.stringify({es:!!document.querySelector('.grid-area > .edit-summary'),m:!!document.querySelector('.ui-modal-card')}))()`))
    if (st.m) await page.eval(JS_CONFIRM)
    if (st.es) break
  }
  const clip2 = JSON.parse(await page.eval(JS_FOOT))
  await sleep(500)
  await page.screenshot(OUT + '/V2-foot-edit.png', { clip: { x: 0, y: Math.max(0, clip2.y), width: 1600, height: clip2.height } })
  log('截图 V2 页脚（编辑态）', JSON.stringify(clip2))

  log(fail.length ? 'FAILED: ' + fail.join(',') : 'ALL PASS')
  process.exit(fail.length ? 1 : 0)
}
main()
