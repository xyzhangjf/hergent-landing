/**
 * v632b 验收（补）：主管在改单态**能保存**（不只看「弹窗没了」）。
 *
 * 为什么必须单独跑这一轮：v632 修的是"权限闸误报"，但用户真正怕的是
 * 「配了权限、进了改单、保存时照样被服务器拒绝」。所以要看保存按钮的 enabled 态，
 * 并真的点一次保存，看是**退出编辑态**（v208：保存成功即退出）还是被拒。
 *
 * 判据：
 *   B1 点「改单」后进入编辑态（.edit-grid-wrap 存在）
 *   B2 保存按钮 disabled=false，且 title 不含权限文案
 *   B3 点保存后：退出编辑态（= 成功）**或** 被前端前置闸拦（toast 说明，且不是权限/403）
 *   B4 全程无 403 / 无权限 / 服务器拒绝类错误
 *
 * ⚠️ 零写入保证：不改任何数量，直接点保存 ⇒ 提交的是"原值"。
 *   若期次无数据/无客户列，会被前端前置闸拦（B3 的第②分支），那时不写库也是正确结果。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v632'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

const JS_LOGIN = (u, p) => 'fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},'
  + 'body:JSON.stringify({username:' + JSON.stringify(u) + ',password:' + JSON.stringify(p) + '})})'
  + '.then(r=>r.json().then(d=>({s:r.status,d:d})))'
  + '.then(r=>{var d=r.d;if(!d.token)return JSON.stringify({ok:false,status:r.s});'
  + 'localStorage.setItem("hergent_v2_token",d.token);'
  + 'if(d.csrf_token)localStorage.setItem("hergent_v2_csrf",d.csrf_token);'
  + 'if(d.user)localStorage.setItem("hergent_v2_user",JSON.stringify(d.user));'
  + 'if(d.tenant_id)localStorage.setItem("hergent_v2_tenant",String(d.tenant_id));'
  + 'return JSON.stringify({ok:true})})'

const JS_CLICK_TEXT = (re) => `(() => {
  const bs = [...document.querySelectorAll('button')]
  const b = bs.find(x => ${re}.test(x.textContent || ''))
  if (!b) return JSON.stringify({ ok:false })
  b.dispatchEvent(new MouseEvent('click', { bubbles:true }))
  return JSON.stringify({ ok:true, text:(b.textContent||'').trim(), title:b.title||'', disabled:!!b.disabled }) })()`

const JS_STATE = `(() => {
  const edit = !!document.querySelector('.edit-grid-wrap')
  const bs = [...document.querySelectorAll('button')]
  const sv = bs.find(b => /^\\s*保存\\s*$/.test(b.textContent || '') || /保存中/.test(b.textContent || ''))
  const toasts = [...document.querySelectorAll('.notif-dock .toast')].map(t => (t.textContent || '').trim())
  const banner = document.querySelector('.save-fail-banner')
  return JSON.stringify({
    editMode: edit,
    saveBtn: sv ? { text:(sv.textContent||'').trim(), disabled: !!sv.disabled, title: sv.title || '' } : null,
    toasts,
    failBanner: banner ? (banner.innerText || '').slice(0, 200) : '',
    /* 不能拿裸 403 当判据（v632 实测踩过）：商品条码里天然含 "403"
       （130200004035 / 130200004030）⇒ 假 FAIL，而且看起来"证据确凿"。
       只认真正的权限/拒绝语义词。 */
    bodyHas403: /没有权限|无权限|服务器拒绝|无填报权限|MODULE_NOT_CONFIGURED|HTTP\\s*403|状态码\\s*403/.test(document.body.innerText || '')
  }) })()`

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3000)
  const login = JSON.parse(await page.eval(JS_LOGIN(USER, PASS)))
  chk('B0-主管登录', login.ok === true)

  await page.goto(BASE + '/#/forecast', 4000)
  await sleep(1500)

  // 进编辑态
  const c1 = JSON.parse(await page.eval(JS_CLICK_TEXT('/改单/')))
  chk('B1a-点「改单」', c1.ok === true, c1.text)
  await sleep(3500)
  let s = JSON.parse(await page.eval(JS_STATE))
  chk('B1b-进入编辑态', s.editMode === true, s.editMode ? '' : 'toasts=' + JSON.stringify(s.toasts).slice(0, 120))
  if (!s.editMode) {
    await page.screenshot(`${OUT}/V632b-noedit.png`)
    await browser.close()
    console.log('\n' + (fail.length ? '❌ FAIL: ' + fail.join(', ') : '✅ PASS'))
    process.exit(fail.length ? 1 : 0)
  }

  chk('B2a-保存按钮在', !!s.saveBtn, s.saveBtn ? s.saveBtn.text : '')
  chk('B2b-保存按钮可用（权限门禁通过）', s.saveBtn && s.saveBtn.disabled === false,
      s.saveBtn ? ('disabled=' + s.saveBtn.disabled + ' title=' + String(s.saveBtn.title).slice(0, 70)) : '')
  const badTitle = /没有「报单数据|没有.*新增.*权限|无权/.test((s.saveBtn && s.saveBtn.title) || '')
  chk('B2c-保存按钮 title 无权限文案', !badTitle, String((s.saveBtn && s.saveBtn.title) || '').slice(0, 70))

  // 真点一次保存（原值提交，零改动）
  await page.eval(JS_CLICK_TEXT('/^\\s*保存\\s*$/'))
  await sleep(5000)
  s = JSON.parse(await page.eval(JS_STATE))
  const savedOk = s.editMode === false            // v208：保存成功即退出编辑态
  const frontBlocked = !savedOk && s.toasts.length > 0 && !/权限|403|拒绝/.test(s.toasts.join(' '))
  chk('B3-保存结果（成功退出 / 或前端前置拦且非权限问题）', savedOk || frontBlocked,
      savedOk ? '已退出编辑态 ⇒ 保存成功' : ('toasts=' + JSON.stringify(s.toasts).slice(0, 140) + ' banner=' + s.failBanner.slice(0, 80)))
  chk('B4-无权限/403 类错误', s.bodyHas403 === false && !/没有权限|服务器拒绝|HTTP\s*403/.test(s.failBanner),
      s.bodyHas403 ? '页面出现权限类文案' : '')

  await page.screenshot(`${OUT}/V632b-after-save.png`)
  await browser.close()
  console.log('\n' + (fail.length ? '❌ FAIL: ' + fail.join(', ') : '✅ 全部 PASS'))
  process.exit(fail.length ? 1 : 0)
}

main().catch(e => { console.error('ERR', e.message); process.exit(2) })
