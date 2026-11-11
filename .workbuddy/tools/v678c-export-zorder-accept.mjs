/* v678 验收：导出下拉面板不再被「品牌 / 到货周期 / 复制报单」压住，也不许劫走点击。
   ⚠️ 一律用 CDP 真鼠标（Input.dispatchMouseEvent）。`el.click()` 不能替代（v669/v677 各被骗一次）。

   判据（**不验数字，验手指**）：
   A. 面板矩形内逐 6px 密集扫描，elementFromPoint 必须**全部归面板**（这就是"遮挡带"的直接判据；
      九点采样会跳过 32px 高的一条带 —— v678a 就是这么漏掉真凶的，故此处必须密集扫）。
   B. 面板 z-index > 同屏所有 .tb-pop 触发按钮的 z-index（数值层面钉死方向）。
   C. 面板矩形与**自己的触发器**（导出按钮）永不相交（positionTbPop 的恒等式）。
   D. 面板必须完整在视口内，且右缘不越界。
   E. 真点面板内的「导出选中行」→ 面板关闭，且**没有**误开到货周期/品牌弹层。
   F. 反向：关掉面板后点「品牌」仍能打开（证明按钮降到 1101 没破坏互斥切换）。
   G. 三档视口重复 A/B/C/D：1600×1000 / 1366×640 / 1366×420。
*/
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

/* ---------- 面板几何 + 密集扫描 + 层级对比（一次 eval 取全） ---------- */
const SCAN = `(() => {
  const p = [...document.querySelectorAll('.tb-pop-panel')].find(el => el.querySelector('.grp-btn'))
  if (!p) return { err: 'no-panel' }
  const r = p.getBoundingClientRect()
  const name = (el) => {
    if (!el) return 'null'
    if (p.contains(el)) return 'PANEL'
    const t = el.closest && el.closest('.tb-pop')
    if (t) return 'TRIGGER:' + (((t.querySelector('button')||{}).textContent)||'').trim().slice(0,8)
    return ((el.className||'')+'').split(' ')[0] || el.tagName
  }
  const bad = []
  /* ② 采样点必须避开圆角：面板 radius≈10px，贴边 4px 采会落在圆角外、命中底下遮罩 = 假 FAIL。
     故四个方向各内缩 14px。遮挡带（32px 高、横跨面板中部）仍然会被扫到。 */
  const IN = 14
  for (let y = Math.round(r.top) + IN; y < Math.round(r.bottom) - IN; y += 6) {
    for (const x of [Math.round(r.left) + IN, Math.round(r.left + r.width / 2), Math.round(r.right) - IN]) {
      const hit = name(document.elementFromPoint(x, y))
      if (hit !== 'PANEL') bad.push({ x, y, hit })
    }
  }
  /* 同屏所有 .tb-pop 触发按钮层级 */
  const trig = [...document.querySelectorAll('.tb-pop')].map(t => {
    const rr = t.getBoundingClientRect()
    const btn = t.querySelector('button')
    return { txt: ((btn ? btn.textContent : '') || '').trim().slice(0, 10),
             z: Number(getComputedStyle(t).zIndex) || 0,
             rect: { l: rr.left, t: rr.top, r: rr.right, b: rr.bottom },
             center: { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) } }
  }).filter(t => t.txt)
  const opener = trig.find(t => t.txt === '导出')
  const ow = opener && opener.rect
  const overlapOpener = ow ? !(ow.r <= r.left || ow.l >= r.right || ow.b <= r.top || ow.t >= r.bottom) : null
  const pz = Number(getComputedStyle(p).zIndex) || 0
  return {
    rect: { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
    z: pz, maxTrigZ: Math.max(...trig.map(t => t.z)), trig,
    overlapOpener, badCount: bad.length, bad: bad.slice(0, 6),
    inViewport: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    vw: innerWidth, vh: innerHeight,
  }
})()`

const OPEN = `(() => { const b=[...document.querySelectorAll('button')].find(x=>/导出/.test(x.textContent||'')); if(!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)} })()`

await page.goto(BASE + '/'); await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast'); await sleep(11000)
console.log('BUILD:', await page.eval('window.__HG_BUILD__'))

/* ============ 档位一：默认视口，做完全套 ============ */
const ex = await page.eval(OPEN)
check('导出触发器存在', !!ex)
await mouseClick(ex.x, ex.y)
await sleep(800)

let g = await page.eval(SCAN)
console.log('面板:', JSON.stringify(g.rect), 'z=' + g.z, '| 触发按钮最高 z=' + g.maxTrigZ)
check('A 面板矩形内密集扫描全归面板（0 处被劫）', g.badCount === 0, g.badCount ? JSON.stringify(g.bad) : '')
check('B 面板 z > 所有触发按钮 z', g.z > g.maxTrigZ, `${g.z} > ${g.maxTrigZ}`)
check('C 面板与自己触发器（导出按钮）不相交', g.overlapOpener === false)
check('D 面板完整在视口内', g.inViewport, `${g.rect.l},${g.rect.t}–${g.rect.r},${g.rect.b} in ${g.vw}x${g.vh}`)

/* E：真点面板中部那一项「导出选中行」——旧版这里会误开到货周期筛选 */
const itemY = Math.round(g.rect.t + g.rect.h * 0.26)
const itemX = Math.round(g.rect.l + g.rect.w / 2)
await mouseClick(itemX, itemY)
await sleep(1000)
const after = await page.eval(`(() => ({
  panelStillOpen: !!document.querySelector('.tb-pop-panel'),
  cycleOpen: !!document.querySelector('.cycle-pop'),
  brandOpen: !!document.querySelector('.brand-pop'),
}))()`)
check('E 点面板项后：面板关闭', after.panelStillOpen === false)
check('E 点面板项后：没有误开到货周期弹层', after.cycleOpen === false && after.brandOpen === false)

/* F：反向 —— 点面板外的「品牌」仍能打开（互斥切换未被破坏） */
const brand = await page.eval(`(() => {
  const t = [...document.querySelectorAll('.tb-pop')].find(t => /品牌/.test((t.querySelector('button')||{}).textContent||''))
  if (!t) return null
  const r = t.getBoundingClientRect()
  return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) }
})()`)
if (brand) {
  await mouseClick(brand.x, brand.y)
  await sleep(700)
  const opened = await page.eval(`!!document.querySelector('.brand-pop')`)
  check('F 面板外点「品牌」仍能互斥切换（仍高于遮罩 1100）', opened === true)
  /* 关掉，免得影响下一档 */
  await mouseClick(brand.x, brand.y)
  await sleep(400)
} else {
  check('F 找到「品牌」触发按钮', false, 'not found')
}

/* ============ 档位二 / 三：矮视口重复 A/B/C/D ============ */
for (const [W, H] of [[1366, 640], [1366, 420]]) {
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
  await sleep(600)
  /* 先关掉可能残留的弹层，再重开 */
  await mouseClick(5, H - 5)
  await sleep(400)
  const op = await page.eval(OPEN)
  if (!op) { check(`${W}×${H}：找到导出触发器`, false); continue }
  await mouseClick(op.x, op.y)
  await sleep(800)
  const gg = await page.eval(SCAN)
  console.log(`${W}×${H} 面板:`, JSON.stringify(gg.rect), 'z=' + gg.z, '| maxTrigZ=' + gg.maxTrigZ)
  check(`${W}×${H} A 密集扫描全归面板`, gg.badCount === 0, gg.badCount ? JSON.stringify(gg.bad) : '')
  check(`${W}×${H} B 面板 z > 触发按钮 z`, gg.z > gg.maxTrigZ, `${gg.z} > ${gg.maxTrigZ}`)
  check(`${W}×${H} C 面板与自己触发器不相交`, gg.overlapOpener === false)
  check(`${W}×${H} D 面板完整在视口内`, gg.inViewport, `${gg.rect.l},${gg.rect.t}–${gg.rect.r},${gg.rect.b} in ${W}x${H}`)
  await page.screenshot('/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/_v678_' + W + 'x' + H + '.png', {
    clip: { x: 0, y: 0, width: W, height: Math.min(H, 560), scale: 1 }
  })
}

const fails = R.filter(x => !x.ok)
console.log('\n合计：PASS ' + (R.length - fails.length) + ' / FAIL ' + fails.length)
await b.close()
process.exit(fails.length ? 1 : 0)
