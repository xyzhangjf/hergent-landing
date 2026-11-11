/* v677：列设置复选框「真鼠标」验收 —— 唯一能抓到 pre-click activation 的方式。
   ⚠️ JS 的 `el.click()` **没有** pre-click activation ⇒ 用 el.click() 的探针会对这个 bug 判 PASS
      （v669 与 v677 各被骗一次）。本脚本一律走 CDP `Input.dispatchMouseEvent`。

   断言三件事在**派发结束后 1s**仍一致（这是 bug 的判据：浏览器会在派发结束后把翻转还原）：
     ① input.checked  ② li 是否有 hidden 类  ③ 表头列数增减方向
   三条路径：点复选框本体 / 点 label 文字 / 点行内空白。 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = process.env.HG_BASE || 'https://hergent.cn'
const U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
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
console.log('BUILD:', await page.eval('window.__HG_BUILD__ + " / " + document.documentElement.getAttribute("data-build")'))

async function mouseClick (x, y) {
  const s = page.raw
  await s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 })
  await s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

/* 取某个 li 的三种点击坐标 + 当前态 */
const GEOM = (i) => `(() => {
  const li = [...document.querySelectorAll('.col-menu .col-menu-list li')][${i}]
  if (!li) return null
  const cb = li.querySelector('input[type=checkbox]')
  const sp = li.querySelector('label span')
  const lr = li.getBoundingClientRect()
  const cr = cb.getBoundingClientRect()
  const sr = sp ? sp.getBoundingClientRect() : cr
  return {
    key: sp ? sp.textContent.trim() : null,
    checked: cb.checked, disabled: cb.disabled, hidden: li.classList.contains('hidden'),
    pCb: { x: Math.round(cr.left + cr.width / 2), y: Math.round(cr.top + cr.height / 2) },
    pText: { x: Math.round(sr.left + Math.min(20, sr.width / 2)), y: Math.round(sr.top + sr.height / 2) },
    pBlank: { x: Math.round(lr.right - 26), y: Math.round(lr.top + lr.height / 2) },
    heads: document.querySelectorAll('thead th.th').length,
    rowColor: getComputedStyle(li).color,
  }
})()`

async function state (i) { return await page.eval(GEOM(i)) }

/* 选一个非锁定、当前可见的列（如「品牌」），三种路径各点一次 */
await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
await sleep(900)

// 找 index：未 disabled 且 checked
const pick = await page.eval(`(() => {
  const lis = [...document.querySelectorAll('.col-menu .col-menu-list li')]
  for (let i = 0; i < lis.length; i++) {
    const cb = lis[i].querySelector('input[type=checkbox]')
    if (!cb.disabled && cb.checked) return i
  }
  return -1
})()`)
if (pick < 0) { console.log('找不到可点的列'); await b.close(); process.exit(1) }

const paths = [
  ['点复选框本体', 'pCb'],
  ['点 label 文字', 'pText'],
  ['点行内空白', 'pBlank'],
]

for (const [name, pk] of paths) {
  const s0 = await state(pick)
  const pt = s0[pk]
  await mouseClick(pt.x, pt.y)
  await sleep(1000)   // 🔴 必须等过「派发结束 → 浏览器还原 → Vue flush」这一整段
  const s1 = await state(pick)
  const colDelta = s1.heads - s0.heads
  // 期望：checked 翻转、hidden 随 checked 同步、列数按 -1/+1 变化
  const okChecked = s1.checked === !s0.checked
  const okSync = (s1.hidden === !s1.checked)  // hidden 与 checked 必须同帧一致
  const okCol = colDelta === (s0.checked ? -1 : 1)
  check(`${name}：「${s0.key}」checked ${s0.checked}→${s1.checked}`, okChecked, JSON.stringify({ checked: s1.checked, hidden: s1.hidden, colDelta }))
  check(`${name}：hidden 与 checked 一致（1s 后仍一致）`, okSync, `hidden=${s1.hidden} checked=${s1.checked}`)
  check(`${name}：表头列数 ${s0.heads}→${s1.heads}`, okCol, 'delta=' + colDelta)
  // 还原
  const back = await state(pick)
  const bp = back[pk]
  await mouseClick(bp.x, bp.y)
  await sleep(1000)
  const s2 = await state(pick)
  check(`${name}：再点还原（checked=${s2.checked}，列数=${s2.heads}）`, s2.checked === s0.checked && s2.heads === s0.heads, `${s2.checked}/${s2.heads}`)
}

// 固定列（商品名称）真鼠标点一下：应被拒且勾仍为 true
const lockedIdx = await page.eval(`(() => {
  const lis = [...document.querySelectorAll('.col-menu .col-menu-list li')]
  for (let i = 0; i < lis.length; i++) if (lis[i].querySelector('input[type=checkbox]').disabled) return i
  return -1
})()`)
if (lockedIdx >= 0) {
  const s0 = await state(lockedIdx)
  await mouseClick(s0.pCb.x, s0.pCb.y)
  await sleep(900)
  const s1 = await state(lockedIdx)
  check('固定列：点了仍为勾选（不被翻掉）', s1.checked === true, `checked=${s1.checked}`)
}

const fails = R.filter(x => !x.ok)
console.log('\nFAILS', fails.length + '/' + R.length)
console.log(JSON.stringify(fails.map(f => f.n)))
await b.close()
