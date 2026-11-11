/**
 * v843 现场验证：粘一个负数，查错面板到底显示什么。
 *
 * 要回答的唯一问题：neg 那条 msg 有没有「（当前 -5）」后缀？
 *   · 有 ⇒ 用户看到的「不能为负数」= 源表真带负号，且系统已给出值，属于数据问题
 *   · 无 ⇒ v791 的 add-value 实现失效（例如 spec 下发的文案不以「不能为负数」开头，
 *          errKindOf 归到 'other' ⇒ 不进加后缀分支），必须修
 *
 * 只读性质：写的是**内存里的格子**，全程不点保存、不调任何写接口。
 * 结束后导航离开，草稿留在该测试账号自己的 localStorage 里。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/tmp/v843-neg'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

// 找「改单」按钮并点它进编辑态
const JS_ENTER_EDIT = `(() => {
  const btns = [...document.querySelectorAll('button,a')]
  const hit = btns.find(b => /^(改单|编辑|编辑本期)$/.test((b.textContent||'').trim()))
  if (!hit) return JSON.stringify({ ok: false, cands: btns.map(b=>(b.textContent||'').trim()).filter(t=>t.length<8).slice(0,40) })
  hit.click(); return JSON.stringify({ ok: true, label: (hit.textContent||'').trim() })
})()`

// 点一个数量格（编辑态才有 td[data-r][data-c]），然后派发真实 paste 事件
const JS_PASTE_NEG = `(() => {
  const tds = [...document.querySelectorAll('td[data-r][data-c]')]
  if (!tds.length) return JSON.stringify({ ok: false, why: 'no td' })
  // 取靠后的一格，避免撞表头/合计列
  const td = tds[Math.min(tds.length - 1, Math.floor(tds.length / 2))]
  const r = +td.dataset.r, c = +td.dataset.c
  td.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  td.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  td.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  const inp = td.querySelector('input')
  const target = inp || td
  if (target.focus) target.focus()
  const dt = new DataTransfer()
  dt.setData('text', '-5')
  target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  return JSON.stringify({ ok: true, r, c, hasInput: !!inp })
})()`

// 打开「查错」并读面板
const JS_OPEN_ERR = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => /^查错/.test((x.textContent||'').trim()))
  if (b) b.click()
  return JSON.stringify({ ok: !!b })
})()`

const JS_READ_ERR = `(() => {
  const lis = [...document.querySelectorAll('.err-list li')]
  return JSON.stringify({
    n: lis.length,
    grps: [...document.querySelectorAll('.err-grp')].map(x => (x.textContent||'').trim()),
    items: lis.slice(0, 8).map(li => li.innerText.replace(/\\n/g, ' | ')),
    negBar: !!([...document.querySelectorAll('button')].find(b => /负数设为/.test(b.textContent||''))),
  })
})()`

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const page = await (await launch({})).newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  console.log('登录:', await page.eval(JS_LOGIN(USER, PASS)))
  await page.goto(BASE + '/#/forecast', 1800)
  await page.raw.send('Page.reload', {})
  await sleep(9000)
  console.log('构建:', await page.eval(`(() => document.documentElement.dataset.build || '?')()`))
  await page.raw.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(600)

  const ed = JSON.parse(await page.eval(JS_ENTER_EDIT))
  console.log('进编辑态:', JSON.stringify(ed).slice(0, 300))
  if (!ed.ok) { await page.screenshot(OUT + '/no-edit.png'); process.exit(2) }
  await sleep(3500)

  const p = JSON.parse(await page.eval(JS_PASTE_NEG))
  console.log('粘贴负数:', JSON.stringify(p))
  await sleep(1500)

  await page.eval(JS_OPEN_ERR)
  await sleep(2500)
  const rr = JSON.parse(await page.eval(JS_READ_ERR))
  console.log('\n=== 查错面板 ===')
  console.log('条数:', rr.n, '| 分组:', JSON.stringify(rr.grps), '| 有负数设为0按钮:', rr.negBar)
  rr.items.forEach((t, i) => console.log(' ', i + 1, t))

  const hasCur = rr.items.some(t => /（当前 /.test(t))
  console.log('\n是否带「（当前 X）」:', hasCur ? '✅ 有' : '❌ 没有 —— v791 未生效，必须修')
  await page.screenshot(OUT + '/err-panel.png')
  fs.writeFileSync(OUT + '/result.json', JSON.stringify({ ed, p, rr, hasCur }, null, 2))
  process.exit(0)
}
main()
