/* v677：列设置面板「勾选/取消勾选无变化」复现探针（生产真机）
   目标：判断是 (a) 点了 colVis 没变 还是 (b) colVis 变了但 visibleCols/表头没变 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'
const R = []
const check = (n, ok, extra = '') => { R.push({ n, ok }); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (extra ? ' | ' + extra : '')) }

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
const consoleErrs = []
page.on && page.on('console', m => { if (m.type && m.type() === 'error') consoleErrs.push(m.text()) })
await page.goto(BASE + '/')
await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast')
await sleep(11000)
console.log('BUILD:', await page.eval('window.__HG_BUILD__ + " / " + document.documentElement.getAttribute("data-build")'))

// 读表头列名 + 面板内所有 li 的勾选态
const SNAP = `(() => {
  const hd = [...document.querySelectorAll('.tbl-wrap th.th, th.th')].map(th => (th.innerText || '').trim()).filter(Boolean)
  const m = document.querySelector('.col-menu')
  const lis = m ? [...m.querySelectorAll('.col-menu-list li')].map((li, i) => {
    const cb = li.querySelector('input[type=checkbox]')
    const lb = li.querySelector('label span')
    return { i, key: lb ? lb.textContent.trim() : null, checked: cb ? cb.checked : null, disabled: cb ? cb.disabled : null,
             liClass: li.className, labelW: Math.round((li.querySelector('label') || li).getBoundingClientRect().width),
             dragW: li.querySelector('.drag') ? Math.round(li.querySelector('.drag').getBoundingClientRect().width) : null }
  }) : null
  const toast = [...document.querySelectorAll('.toast, .hg-toast, [class*=toast]')].map(e => (e.innerText || '').trim()).filter(Boolean)
  return { headCount: hd.length, heads: hd, lis, toast }
})()`

// 打开面板
await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
await sleep(900)
let s0 = await page.eval(SNAP)
console.log('INIT heads(' + s0.headCount + '):', s0.heads.join(' | '))
console.log('INIT li:', JSON.stringify(s0.lis))

// 找一个「可点且当前显示」的 li（未 disabled、label 不在固定列）
const idx = (s0.lis || []).findIndex(x => x.disabled === false && x.checked === true)
console.log('will click li index', idx, '=>', s0.lis && s0.lis[idx] && s0.lis[idx].key)

// 方式 A：点 input 本身
await page.eval(`(() => {
  const m = document.querySelector('.col-menu')
  const lis = [...m.querySelectorAll('.col-menu-list li')]
  const li = lis[${idx}]
  const cb = li.querySelector('input[type=checkbox]')
  cb.click()
  return 1
})()`)
await sleep(700)
const s1 = await page.eval(SNAP)
console.log('AFTER-A heads(' + s1.headCount + '):', s1.heads.join(' | '))
console.log('AFTER-A li[%d]:', idx, JSON.stringify(s1.lis && s1.lis[idx]))
console.log('AFTER-A toast:', JSON.stringify(s1.toast))
check('点 input：复选框状态翻转', s1.lis && s1.lis[idx] && s1.lis[idx].checked === false, JSON.stringify(s1.lis && s1.lis[idx]))
check('点 input：表头列数减少 1', s1.headCount === s0.headCount - 1, `${s0.headCount} -> ${s1.headCount}`)

// 再点回来（此时已 unchecked）
await page.eval(`(() => {
  const m = document.querySelector('.col-menu')
  const li = [...m.querySelectorAll('.col-menu-list li')][${idx}]
  li.querySelector('input[type=checkbox]').click()
  return 1
})()`)
await sleep(700)
const s2 = await page.eval(SNAP)
console.log('AFTER-B heads(' + s2.headCount + '):', s2.heads.join(' | '))
check('再点：恢复显示', s2.headCount === s0.headCount, `${s1.headCount} -> ${s2.headCount}`)

// 方式 C：点 label 文本（用户最可能的操作）
await page.eval(`(() => {
  const m = document.querySelector('.col-menu')
  const li = [...m.querySelectorAll('.col-menu-list li)'][0]
  return 1
})()`).catch(() => {})
await page.eval(`(() => {
  const m = document.querySelector('.col-menu')
  const li = [...m.querySelectorAll('.col-menu-list li')][${idx}]
  const sp = li.querySelector('label span')
  sp.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
  return 1
})()`)
await sleep(700)
const s3 = await page.eval(SNAP)
console.log('AFTER-C heads(' + s3.headCount + '):', s3.heads.join(' | '))
check('点 label 文字：表头列数变化（应为 -1）', s3.headCount === s0.headCount - 1, `${s2.headCount} -> ${s3.headCount}`)

console.log('CONSOLE ERRORS:', JSON.stringify(consoleErrs.slice(0, 5)))
const fails = R.filter(x => !x.ok)
console.log('FAILS', fails.length + '/' + R.length, JSON.stringify(fails))
await b.close()
