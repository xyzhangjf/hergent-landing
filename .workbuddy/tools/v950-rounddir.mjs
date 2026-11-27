#!/usr/bin/env node
/* v950 探针：「取整 向下」查看态只展示 / 改单态可点
   验四件事：
     ① 查看态：灰字、无箭头、无描边、cursor 不是 pointer
     ② 查看态：**真实鼠标点它** ⇒ 不许冒出取整面板（本改动的核心判据）
     ③ 改单态：可点、有箭头、点开面板出现、能切到「向上」
     ④ 面板开着点「取消」退出改单 ⇒ 面板必须消失
   用法：BASE=http://127.0.0.1:8802 [SHOT=...] node .workbuddy/tools/v950-rounddir.mjs */
import { launch } from './lib/cdp-lite.mjs'

const BASE = process.env.BASE || 'http://127.0.0.1:8802'
const SHOT = process.env.SHOT || ''
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const br = await launch({ headless: true })
const page = await br.newPage()
await page.enable()
await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1680, height: 950, deviceScaleFactor: 1, mobile: false })

await page.goto(`${BASE}/#/login`, 12000)
await page.eval(`(async()=>{
  const r = await fetch('/api/auth/login', {method:'POST',headers:{'Content-Type':'application/json'},
    body: JSON.stringify({username:${JSON.stringify(USER)},password:${JSON.stringify(PASS)}})})
  const j = await r.json(); const t = (j&&j.data&&j.data.token)||(j&&j.token)
  localStorage.setItem('hg_token', t); return !!t })()`)
await page.goto(`${BASE}/#/forecast`, 18000)
await sleep(3500)

const probe = `(()=>{
  const els=[...document.querySelectorAll('.rd-trigger')].filter(e=>e.offsetParent!==null)
  if(!els.length) return {err:'找不到可见的取整触发器'}
  const el=els[0], cs=getComputedStyle(el), r=el.getBoundingClientRect()
  const lb=el.querySelector('.rd-lb'), vl=el.querySelector('.rd-val')
  return {n:els.length,
    text:(el.innerText||'').replace(/\\s+/g,' ').trim(),
    color:cs.color, cursor:cs.cursor, opacity:cs.opacity,
    lbColor: lb?getComputedStyle(lb).color:null,
    valColor: vl?getComputedStyle(vl).color:null,
    border:cs.borderTopWidth+' '+cs.borderTopColor, bg:cs.backgroundColor,
    hasChevron: !!el.querySelector('svg'),
    ariaDisabled: el.getAttribute('aria-disabled'),
    ariaHaspopup: el.getAttribute('aria-haspopup'),
    title: el.getAttribute('title'),
    cls: el.className,
    box:{x:r.x,y:r.y,w:r.width,h:r.height}}
})()`

async function clickAt(box) {
  const x = box.x + box.w / 2, y = box.y + box.h / 2
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await page.raw.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
const hasPanel = `!!document.querySelector('.tb-pop-panel.round-pop')`

/* ── ① 查看态外观 ───────────────────────────────────────────────────── */
const ro = await page.eval(probe)
if (ro.err) { console.log('❌', ro.err); console.log('页面报错:', page.errors.slice(0,3)); await br.close(); process.exit(1) }
console.log('① 查看态触发器:', JSON.stringify(ro))
const okRO = !ro.hasChevron && ro.cursor === 'default' &&
             ro.lbColor === 'rgb(106, 106, 112)' && ro.valColor === 'rgb(106, 106, 112)' &&
             /rgba\(0, 0, 0, 0\)|transparent/.test(ro.border)
console.log(okRO ? '① 查看态外观 ✅ 灰字（标签与值都 --t3）/ 无箭头 / 无可见描边 / 非 pointer' : '① 查看态外观 ❌ 与预期不符')

/* ── ② 查看态真点它 ─────────────────────────────────────────────────── */
await clickAt(ro.box)
await sleep(600)
const openedInRO = await page.eval(hasPanel)
console.log(openedInRO ? '② 查看态点击 ❌ 面板竟然开了' : '② 查看态点击 ✅ 面板没开（点不动）')

/* ── ③ 进改单态 ─────────────────────────────────────────────────────── */
const entered = await page.eval(`(()=>{
  const b=[...document.querySelectorAll('button')].find(e=>e.offsetParent!==null && /^改\\s*单$/.test((e.innerText||'').trim()))
  if(!b) return false; b.click(); return true })()`)
console.log('③ 点「改单」:', entered ? '已点' : '❌ 找不到改单按钮')
await sleep(4500)

const ed = await page.eval(probe)
console.log('③ 改单态触发器:', JSON.stringify(ed))
const okED = ed.hasChevron && !ed.ariaDisabled && ed.cursor !== 'default'
console.log(okED ? '③ 改单态外观 ✅ 有箭头、可点' : '③ 改单态外观 ❌ 与预期不符')

await clickAt(ed.box)
await sleep(700)
const openedInED = await page.eval(hasPanel)
console.log(openedInED ? '③ 改单态点击 ✅ 面板已开' : '③ 改单态点击 ❌ 面板没开')
if (SHOT) { await page.screenshot(SHOT); console.log('截图:', SHOT) }

/* 切到「向上」确认面板真能用 */
const picked = await page.eval(`(()=>{
  const b=[...document.querySelectorAll('.round-pop .rd-opt')].find(e=>/向上/.test(e.innerText||''))
  if(!b) return false; b.click(); return true })()`)
await sleep(1000)
const after = await page.eval(`(()=>{const e=[...document.querySelectorAll('.rd-trigger')].find(x=>x.offsetParent!==null);return e?(e.innerText||'').replace(/\\s+/g,' ').trim():''})()`)
console.log(picked ? `③ 切到向上：触发器显示「${after}」` : '③ 切向上 ❌ 选项没找到')

/* ── ④ 面板开着点取消 ───────────────────────────────────────────────── */
await clickAt(ed.box)
await sleep(500)
const beforeCancel = await page.eval(hasPanel)
await page.eval(`(()=>{
  const b=[...document.querySelectorAll('button')].find(e=>e.offsetParent!==null && /取消/.test((e.innerText||'').trim()))
  if(b) b.click(); return !!b })()`)
await sleep(1200)
await page.eval(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.offsetParent!==null && /^(确定|确认|放弃|是)/.test((e.innerText||'').trim())); if(b) b.click(); return !!b})()`)
await sleep(3000)
const afterCancel = await page.eval(hasPanel)
console.log(`④ 取消前 面板=${beforeCancel} / 取消后 面板=${afterCancel}`)
console.log(beforeCancel && !afterCancel ? '④ 退出改单收面板 ✅' : '④ 退出改单收面板 ❌ 面板残留或本就没开')

const backRO = await page.eval(probe)
console.log('④ 回到查看态:', JSON.stringify({ hasChevron: backRO.hasChevron, cursor: backRO.cursor, color: backRO.color, ariaDisabled: backRO.ariaDisabled, text: backRO.text }))

/* ⑤ 把偏好恢复成「向下」（探针切过向上，会写 localStorage） */
console.log('页面报错:', page.errors.length ? page.errors.slice(0, 3) : '无')
await br.close()
