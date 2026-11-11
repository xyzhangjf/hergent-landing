/* v677b：逐个 li 勾选 → 比对表头增删是否 1:1（定位到底哪一列「点了没变化」） */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
const BASE = 'https://hergent.cn', U = 'mptestsp', P = 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return "ok"})'

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await sleep(1500)
await page.eval(LOGIN(U, P))
await page.goto(BASE + '/#/forecast')
await sleep(11000)

// 表头列名（只取主档区域 th，排除报单单元/计算列 → 用 th.th 且 class 含 master 或取前 N 个）
const HEAD = `(() => [...document.querySelectorAll('thead th.th')].map(th => (th.innerText || '').trim()))()`
const LIS = `(() => [...document.querySelectorAll('.col-menu .col-menu-list li')].map((li, i) => ({ i, key: (li.querySelector('label span') || {}).textContent, checked: li.querySelector('input').checked, disabled: li.querySelector('input').disabled })))()`

await page.eval(`(() => { const g = document.querySelector('.col-cfg.gear'); if (g) g.click(); return 1 })()`)
await sleep(900)
const base = await page.eval(HEAD)
const lis = await page.eval(LIS)
console.log('BASE heads(' + base.length + '):', base.join(' | '))
console.log('LIS:', JSON.stringify(lis))

for (const it of lis) {
  if (it.disabled) { console.log(`SKIP  ${it.key} (locked)`); continue }
  await page.eval(`(() => { const li = [...document.querySelectorAll('.col-menu .col-menu-list li')][${it.i}]; li.querySelector('input').click(); return 1 })()`)
  await sleep(450)
  const now = await page.eval(HEAD)
  const added = now.filter(x => !base.includes(x))
  const removed = base.filter(x => !now.includes(x))
  const cb = await page.eval(`(() => { const li = [...document.querySelectorAll('.col-menu .col-menu-list li')][${it.i}]; const c = li.querySelector('input'); return { checked: c.checked, cls: li.className } })()`)
  console.log(`${it.checked ? 'UNCHECK' : 'CHECK  '} ${it.key}: heads ${base.length}->${now.length} added=[${added}] removed=[${removed}] cb=${cb.checked} li.class="${cb.cls}"`)
  // 还原
  await page.eval(`(() => { const li = [...document.querySelectorAll('.col-menu .col-menu-list li')][${it.i}]; li.querySelector('input').click(); return 1 })()`)
  await sleep(450)
  const back = await page.eval(HEAD)
  if (back.length !== base.length) console.log(`  ⚠️ 还原异常：${back.length} != ${base.length}`)
}
await b.close()
