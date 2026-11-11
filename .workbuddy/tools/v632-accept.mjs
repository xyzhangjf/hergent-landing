/**
 * v632 验收：主管（supervisor）点「改单」不再被"可能没有填报权限"误拦。
 *
 * 缺陷原样（用户报）：主管已配改单权限，点改单仍弹
 *   「当前角色「主管」可能没有填报权限，保存时可能被服务器拒绝。仍要进入编辑吗？」
 * 根因：前端 `ENTRY_ROLES = ['admin','boss','accountant','sales']` 硬编码角色白名单，
 *   与权限页配置**毫无关系** ⇒ supervisor 永远命中 warn 分支。
 * 后端真实门槛 = `data` 模块的 `create` 动作（`/api/forecast-submissions` → data，POST=create），
 *   生产实测主管 data = ["read","create","update","delete"] ⇒ 后端本来就会接受他保存。
 *
 * 判据：
 *   Z1 构建号 v632
 *   A1 接口：主管 permissions_detail.data 含 create（强证据，不经前端）
 *   A2 「改单」按钮存在，且 title **不含**旧文案（"可能无填报权限"）
 *   A3 点「改单」后**不出现**权限确认弹窗（正文含「仍要进入编辑」/「可能没有填报权限」）
 *   A4 点「改单」后若被拦，原因是**期次状态**而非权限（demo 租户当前无进行中期次）
 *   A5 `canDo('data','create')` 为真（侧证：「新建期次」等 v-if 门禁按钮在页面上存在）
 *   A6 零报错
 *
 * ⚠️ 边界：demo 租户（mptestsp）当前没有"进行中"期次 ⇒ 无法真正进入编辑态验证保存；
 *   本次修的是"权限闸误报"，期次闸（noOpenPeriod）按设计仍会拦 —— A4 正是验这个先后顺序。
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
  + 'return JSON.stringify({ok:true,role:(d.user&&d.user.role)||""})})'

const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`

/** 找「改单」按钮 + 页面上的权限门禁侧证。 */
const JS_BTN = `(() => {
  const bs = [...document.querySelectorAll('button')]
  const ed = bs.find(b => /改单/.test(b.textContent || '') && !/修改|重/.test(b.textContent || ''))
  const newP = bs.find(b => /新建期次/.test(b.textContent || ''))
  return JSON.stringify({
    edit: ed ? { text: (ed.textContent||'').trim(), title: ed.title || '', disabled: !!ed.disabled } : null,
    newPeriod: !!newP,
    build: window.__HG_BUILD__ || ''
  }) })()`

/** 点改单后：抓页面全部可读文本里的权限/期次线索 + toast。 */
const JS_AFTER = `(() => {
  const toasts = [...document.querySelectorAll('.notif-dock .toast')].map(t => (t.textContent || '').trim())
  const body = document.body.innerText || ''
  return JSON.stringify({
    toasts,
    hasPermWarn: /可能没有填报权限|可能无填报权限|仍要进入编辑|仍要编辑吗/.test(body),
    hasNoPeriod: /没有进行中的报单期次|请先新建期次/.test(body),
    editMode: !!document.querySelector('.edit-grid-wrap'),
    modalTitle: (() => { const m = document.querySelector('.modal, .modal-mask'); return m ? (m.innerText||'').slice(0,120) : '' })()
  }) })()`

const JS_CLICK_EDIT = `(() => {
  const bs = [...document.querySelectorAll('button')]
  const ed = bs.find(b => /改单/.test(b.textContent || '') && !/修改|重/.test(b.textContent || ''))
  if (!ed) return JSON.stringify({ ok:false, why:'no button' })
  ed.dispatchEvent(new MouseEvent('click', { bubbles:true }))
  return JSON.stringify({ ok:true, title: ed.title || '' }) })()`

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3000)

  // A1：先不经前端，直连接口取主管真实权限
  const login = JSON.parse(await page.eval(JS_LOGIN(USER, PASS)))
  chk('A0-主管登录', login.ok === true, `role=${login.role || '(login 未回 role)'}`)
  const perms = JSON.parse(await page.eval(`fetch('/api/auth/permissions',{headers:{'Authorization':'Bearer '+localStorage.getItem('hergent_v2_token')}})`
    + `.then(r=>r.json()).then(d=>JSON.stringify({data:(d.permissions_detail||{}).data, mods:d.permissions}))`))
  const dActs = perms.data || []
  chk('A1-主管 data 含 create（后端会接受保存）', dActs.includes('create') || dActs.includes('*'), JSON.stringify(dActs))

  await page.eval(JS_HOOK)
  await page.goto(BASE + '/#/forecast', 3500)
  await sleep(1200)

  const b1 = JSON.parse(await page.eval(JS_BTN))
  chk('Z1-构建号 v632', String(b1.build) === 'v632', b1.build)
  chk('A2a-「改单」按钮在', !!b1.edit, b1.edit ? b1.edit.text : '')
  const badTitle = /可能无填报权限|可能没有填报权限/.test((b1.edit && b1.edit.title) || '')
  chk('A2b-title 不再含「可能无填报权限」', !badTitle, (b1.edit && b1.edit.title || '').slice(0, 60))
  chk('A5-canDo(data,create) 为真（「新建期次」门禁按钮存在）', b1.newPeriod === true,
      'v-if="canDo(\'data\',\'create\')" 的按钮渲染了')

  // A3/A4：点改单
  const c = JSON.parse(await page.eval(JS_CLICK_EDIT))
  chk('A3a-点击已发出', c.ok === true, c.title)
  await sleep(1400)
  const a = JSON.parse(await page.eval(JS_AFTER))
  chk('A3b-无权限确认弹窗', a.hasPermWarn === false, a.hasPermWarn ? '出现了「仍要进入编辑」/「可能没有填报权限」' : '')
  chk('A4-被拦原因是期次状态（非权限）', a.hasNoPeriod === true || a.editMode === true,
      a.editMode ? '已进编辑态' : ('toast=' + JSON.stringify(a.toasts).slice(0, 90)))

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('A6-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 160))

  await page.screenshot(`${OUT}/V632-forecast.png`)
  await browser.close()
  console.log('\n' + (fail.length ? '❌ FAIL: ' + fail.join(', ') : '✅ 全部 PASS'))
  process.exit(fail.length ? 1 : 0)
}

main().catch(e => { console.error('ERR', e.message); process.exit(2) })
