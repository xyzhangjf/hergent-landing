/* v677c：改单态列设置面板 —— 真鼠标验收（两份模板各有一处复选框，必须分别验）
   改单态面板 = `.col-menu.edit-col-menu`；表头 = `.edit-tbl thead th` */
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

// 进改单态
const entered = await page.eval(`(() => {
  const b = [...document.querySelectorAll('button')].find(x => (x.innerText || '').trim() === '改单')
  if (!b) return 'no-btn'
  b.click(); return 'ok'
})()`)
console.log('enter edit:', entered)
await sleep(3500)
const hasEdit = await page.eval(`!!document.querySelector('.edit-tbl')`)
check('已进入改单态（.edit-tbl 存在）', hasEdit === true)

// 开改单态齿轮
const opened = await page.eval(`(() => {
  const tbl = document.querySelector('.edit-tbl')
  const g = tbl ? tbl.querySelector('.col-cfg.gear') : null
  if (!g) return 'no-gear'
  g.click(); return 'ok'
})()`)
await sleep(900)
const isEditMenu = await page.eval(`(() => { const m = document.querySelector('.col-menu'); return m ? m.className : null })()`)
console.log('open:', opened, 'panel:', isEditMenu)
check('改单态面板已打开（带 edit-col-menu）', typeof isEditMenu === 'string' && isEditMenu.includes('edit-col-menu'), String(isEditMenu))

const GEOM = (i) => `(() => {
  const li = [...document.querySelectorAll('.col-menu .col-menu-list li')][${i}]
  if (!li) return null
  const cb = li.querySelector('input[type=checkbox]')
  const sp = li.querySelector('label span')
  const cr = cb.getBoundingClientRect()
  const sr = sp ? sp.getBoundingClientRect() : cr
  return {
    key: sp ? sp.textContent.trim() : null,
    checked: cb.checked, disabled: cb.disabled, hidden: li.classList.contains('hidden'),
    color: getComputedStyle(li).color,
    pCb: { x: Math.round(cr.left + cr.width / 2), y: Math.round(cr.top + cr.height / 2) },
    pText: { x: Math.round(sr.left + Math.min(20, sr.width / 2)), y: Math.round(sr.top + sr.height / 2) },
    heads: document.querySelectorAll('.edit-tbl thead th').length,
  }
})()`

const pick = await page.eval(`(() => {
  const lis = [...document.querySelectorAll('.col-menu .col-menu-list li')]
  for (let i = 0; i < lis.length; i++) {
    const cb = lis[i].querySelector('input[type=checkbox]')
    if (!cb.disabled && cb.checked) return i
  }
  return -1
})()`)
check('改单态：找到可点的列', pick >= 0, 'idx=' + pick)

if (pick >= 0) {
  for (const [name, pk] of [['点复选框本体', 'pCb'], ['点 label 文字', 'pText']]) {
    const s0 = await page.eval(GEOM(pick))
    await mouseClick(s0[pk].x, s0[pk].y)
    await sleep(1000)
    const s1 = await page.eval(GEOM(pick))
    check(`改单态 ${name}：checked ${s0.checked}→${s1.checked}`, s1.checked === !s0.checked, JSON.stringify({ k: s0.key, checked: s1.checked, hidden: s1.hidden, dh: s1.heads - s0.heads }))
    check(`改单态 ${name}：hidden 与 checked 一致`, s1.hidden === !s1.checked, `hidden=${s1.hidden} checked=${s1.checked}`)
    check(`改单态 ${name}：编辑表列数 ${s0.heads}→${s1.heads}`, (s1.heads - s0.heads) === (s0.checked ? -1 : 1), 'delta=' + (s1.heads - s0.heads))
    // 取消勾选后文字应降级为灰（hidden 有样式）
    if (s1.checked === false) {
      check(`改单态 ${name}：取消后行文字变灰（${s1.color} ≠ ${s0.color}）`, s1.color !== s0.color, `${s0.color} → ${s1.color}`)
    }
    // 还原
    const s = await page.eval(GEOM(pick))
    await mouseClick(s[pk].x, s[pk].y)
    await sleep(1000)
    const s2 = await page.eval(GEOM(pick))
    check(`改单态 ${name}：再点还原`, s2.checked === s0.checked && s2.heads === s0.heads, `${s2.checked}/${s2.heads}`)
  }
}

const fails = R.filter(x => !x.ok)
console.log('\nFAILS', fails.length + '/' + R.length)
console.log(JSON.stringify(fails.map(f => f.n)))
await b.close()
