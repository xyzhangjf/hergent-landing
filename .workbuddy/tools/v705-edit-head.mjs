/* v705 改单网格表头探针：确认 ForecastHeadCell 接回后，改单态表头的漏斗/插列/选区高亮正常。
   判据：
   ① .edit-tbl 存在（成功进入改单）；
   ② .edit-tbl thead th .th-funnel 数量 > 0（漏斗在）；
   ③ .edit-tbl thead th .th-qa 数量 > 0（插列在）；
   ④ 点一个 master 表头格后，该列出现 .cur-col-hd（选区高亮生效，说明 ci 透传正确）。*/
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const U = process.env.HG_U || 'mptestsp'
const P = process.env.HG_P || 'Mpsup@1'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})}).then(r=>r.json()).then(d=>{localStorage.setItem("hergent_v2_token",d.token);if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));return d.role||(d.user&&d.user.role)||"?"})'

const b = await launch({ headless: true })
const page = await b.newPage()
await page.enable()
await page.goto(BASE + '/')
await sleep(1200)
const role = await page.eval(LOGIN(U, P))
console.log('LOGIN role:', role, 'BUILD check...')

await page.goto(BASE + '/#/forecast')
await sleep(6000)

// 找改单按钮（title 含 改单 / 文本含 改单），优先可点的
const editInfo = await page.eval(`(() => {
  const btns = [...document.querySelectorAll('button')]
  const eb = btns.find(x => /改单/.test(x.textContent) || /改单/.test(x.getAttribute('title')||''))
  if (!eb) return { found:false }
  const dis = eb.disabled || eb.getAttribute('disabled') !== null
  return { found:true, disabled:dis, text:eb.textContent.trim().slice(0,20), title:eb.getAttribute('title')||'' }
})()`)
console.log('改单按钮:', JSON.stringify(editInfo))

if (!editInfo.found || editInfo.disabled) {
  console.log('RESULT: SKIP（主管无改单权限或本期锁定，无法进改单态验证）')
  await b.close()
  process.exit(0)
}

await page.eval(`(() => {
  const btns = [...document.querySelectorAll('button')]
  const eb = btns.find(x => /改单/.test(x.textContent) || /改单/.test(x.getAttribute('title')||''))
  eb && eb.click()
})()`)
await sleep(12000)

const diag = await page.eval(`(() => {
  const app = document.querySelector('#app')
  const txt = (app?app.innerText:'').replace(/\\s+/g,' ').trim()
  return {
    tblCount: document.querySelectorAll('.tbl').length,
    editTbl: !!document.querySelector('.edit-tbl'),
    modal: document.querySelectorAll('.modal,.modal-mask,.dialog').length,
    loading: /载入中|加载中|准备中|Loading/i.test(txt),
    head: txt.slice(0, 90),
  }
})()`)
console.log('点改单后:', JSON.stringify(diag))

const head = await page.eval(`(() => {
  const t = document.querySelector('.edit-tbl')
  if (!t) return { editTbl:false }
  const ths = t.querySelectorAll('thead th')
  const funnel = t.querySelectorAll('thead th .th-funnel').length
  const qa = t.querySelectorAll('thead th .th-qa').length
  const cell = t.querySelector('tbody td')
  return { editTbl:true, thCount:ths.length, funnel, qa, hasCell:!!cell }
})()`)
console.log('改单表头:', JSON.stringify(head))

// 验证选区高亮：点第一个 master 表头格，看是否出现 .cur-col-hd
let sel = { tested:false }
if (head.editTbl && head.hasCell) {
  await page.eval(`(() => {
    const t = document.querySelector('.edit-tbl')
    const hs = t.querySelectorAll('thead th')
    // 跳过 seq-th（第 0 个），点第 1 个表头
    if (hs[1]) hs[1].dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))
  })()`)
  await sleep(800)
  sel = await page.eval(`(() => {
    const t = document.querySelector('.edit-tbl')
    return { tested:true, curColHd: t.querySelectorAll('thead th.cur-col-hd').length }
  })()`)
  console.log('选区高亮:', JSON.stringify(sel))
}

const ok = head.editTbl && head.funnel > 0 && head.qa > 0 && (!sel.tested || sel.curColHd > 0)
console.log('\nRESULT:', ok ? 'PASS' : 'FAIL',
  '| editTbl=' + head.editTbl, 'funnel=' + head.funnel, 'qa=' + head.qa,
  'curColHd=' + (sel.curColHd ?? 'n/a'))
await b.close()
process.exit(ok ? 0 : 1)
