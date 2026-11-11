/**
 * v634 验收：副驾用户消息里的「文档上下文注」是否被渲染成附件条
 *
 * 为什么要注入消息：那条英文注是 Hermes 网关按「用户发来文档」实时生成的，
 *   探针没法凭空触发一次真实上传（要走 t1 实例 + 真实 xlsx）。
 *   ⇒ 直接把**生产上真实出现过的那段原文**塞进 store，验证渲染层。
 *   （原文取自 /opt/hermes-tenants/hergent_t1/cache/documents/ 的实际文件列表与网关
 *     `gateway/run.py::_build_document_context_note` 的模板。）
 *
 * 走 Vue 应用的 pinia（`#app.__vue_app__` → `$pinia._s.get('app')`），
 *   与「探针不许靠文案认卡片」（v627）同思路：断言用 DOM 事实（.cp-doc-chip 是否存在）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'
import fs from 'node:fs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const USER = process.env.HG_USER || 'mptestsp'
const PASS = process.env.HG_PASS || 'Mpsup@1'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v634'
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

/* supervisor（mptestsp）没有 chat 模块权限 ⇒ 工具栏不渲染 `.tb-copilot`，副驾面板压根不存在。
   改用演示租户登录（有 chat 权限），才能验到真正的渲染层。 */
const JS_LOGIN_DEMO = `fetch('/api/auth/demo-login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  .then(r=>r.json()).then(d=>{
    if(!d.token) return JSON.stringify({ok:false})
    localStorage.setItem('hergent_v2_token', d.token)
    localStorage.setItem('hergent_v2_tenant', String(d.tenant_id))
    localStorage.setItem('hergent_v2_user', JSON.stringify(d.user))
    return JSON.stringify({ok:true, tenant:d.tenant_id})
  })`

const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message || '')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`
const JS_ERR = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`

const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`

const NOTE = "[The user sent a document: '9_E6_9C_88_E9_94_80_E5_94_AE_E7_BB_93_E7_AE_97_E6_98_8E_E7_BB_86_.xlsx'. It is saved at: /opt/hermes-tenants/hergent_t1/cache/documents/doc_c40ca93e97e6_9%E6%9C%88%E9%94%80%E5%94%AE%E7%BB%93%E7%AE%97%E6%98%8E%E7%BB%86+.xlsx. Its text is not inlined here (it's a binary format such as PDF or DOCX). To read it, extract the document's text yourself — for example with the terminal tool or the ocr-and-documents skill — before answering, instead of asking the user to paste the contents.]"
const CN_FMT = '【附件：9月销售结算明细.xlsx（120 行）】（已上传，AI 已读取全量数据）\n\n我的问题：算一下工资'

const JS_INJECT = `(() => {
  const el = document.querySelector('#app')
  const app = el && el.__vue_app__
  if (!app) return JSON.stringify({ ok:false, why:'no __vue_app__' })
  const p = app.config.globalProperties.$pinia
  if (!p || !p._s) return JSON.stringify({ ok:false, why:'no pinia' })
  const st = p._s.get('app')
  if (!st || !st.chat) return JSON.stringify({ ok:false, why:'no app.chat', ids:[...p._s.keys()] })
  const N = ${JSON.stringify(NOTE)}
  const C = ${JSON.stringify(CN_FMT)}
  const base = (st.chat.messages || []).length
  st.chat.messages.push({ role:'user', content: N })
  st.chat.messages.push({ role:'user', content: N + '\\n\\n帮我算一下 9 月的工资' })
  st.chat.messages.push({ role:'user', content: C })
  return JSON.stringify({ ok:true, base, after: st.chat.messages.length })
})()`

const JS_READ = `(() => {
  const msgs = [...document.querySelectorAll('.copilot .msg.user')]
  const pick = (i) => {
    const m = msgs[msgs.length - 3 + i]
    if (!m) return null
    const chips = [...m.querySelectorAll('.cp-doc-chip')]
    const bubble = m.querySelector('.msg-bubble')
    return {
      chips: chips.map(c => ({
        name: (c.querySelector('.cp-doc-chip-name') || {}).textContent || '',
        tag: (c.querySelector('.cp-doc-chip-tag') || {}).textContent || '',
        sw: c.scrollWidth, cw: c.clientWidth
      })),
      bubbleText: bubble ? (bubble.innerText || '') : '',
      bubbleH: bubble ? Math.round(bubble.getBoundingClientRect().height) : 0,
      raw: m.innerText || ''
    }
  }
  return JSON.stringify({
    build: window.__HG_BUILD__ || '',
    nUser: msgs.length,
    a: pick(0), b: pick(1), c: pick(2),
    chipCssOk: (() => {
      const c = document.querySelector('.cp-doc-chip')
      if (!c) return 'no-chip'
      const cs = getComputedStyle(c)
      return [cs.display, cs.borderRadius, cs.background].join('|')
    })()
  })
})()`

const main = async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  await page.goto(BASE, 3000)

  const login = JSON.parse(await page.eval(JS_LOGIN_DEMO))
  chk('A0-演示租户登录', login.ok === true, `tenant=${login.tenant || ''}`)
  if (!login.ok) { await browser.close(); process.exit(1) }

  await page.eval(JS_HOOK)
  await page.goto(BASE + '/#/forecast', 3500)
  await sleep(1000)
  const opened = await page.eval(JS_OPEN)
  chk('A1-打开副驾', opened === 'ok', opened)
  await sleep(1200)
  if (opened !== 'ok') { await browser.close(); process.exit(1) }

  const inj = JSON.parse(await page.eval(JS_INJECT))
  chk('A2-注入消息成功', inj.ok === true, inj.why ? inj.why + ' ids=' + JSON.stringify(inj.ids || []) : `base=${inj.base} → ${inj.after}`)
  if (!inj.ok) { await browser.close(); process.exit(1) }
  await sleep(1200)

  const r = JSON.parse(await page.eval(JS_READ))
  chk('Z1-构建号 v634', String(r.build) === 'v634', r.build)

  const a = r.a || {}, b = r.b || {}, c = r.c || {}

  // ① 纯文档注：1 个 chip，名字还原成中文，正文无英文残留
  chk('B1-纯注 → 出现 1 个附件条', (a.chips || []).length === 1, `n=${(a.chips || []).length}`)
  chk('B2-附件名还原成中文', ((a.chips || [])[0] || {}).name === '9月销售结算明细 .xlsx', JSON.stringify(((a.chips || [])[0] || {}).name))
  chk('B3-标记「已收到」', ((a.chips || [])[0] || {}).tag === '已收到', ((a.chips || [])[0] || {}).tag)
  chk('B4-气泡里不再有英文注', !/It is saved at|not inlined|openai|document's text yourself/i.test(a.raw), (a.raw || '').replace(/\n/g, ' ').slice(0, 90))
  chk('B5-附件条不溢出', ((a.chips || [])[0] || {}).sw <= (((a.chips || [])[0] || {}).cw || 0) + 1, `sw=${((a.chips || [])[0] || {}).sw} cw=${((a.chips || [])[0] || {}).cw}`)

  // ② 注 + 人话：chip 保留、正文只剩人话
  chk('C1-注+人话 → 仍有 1 个附件条', (b.chips || []).length === 1)
  chk('C2-正文只剩人话', /帮我算一下 9 月的工资/.test(b.raw) && !/It is saved at/.test(b.raw), (b.raw || '').replace(/\n/g, ' ').slice(0, 90))

  // ③ 前端自己拼的中文【附件：】—— 不被吃掉（那是给人看的）
  chk('D1-中文【附件：】原样保留', /【附件：9月销售结算明细\.xlsx（120 行）】/.test(c.raw), (c.raw || '').replace(/\n/g, ' ').slice(0, 90))
  chk('D2-中文格式不产生附件条', (c.chips || []).length === 0, `n=${(c.chips || []).length}`)

  chk('E1-chip 样式生效（非默认 inline）', r.chipCssOk !== 'no-chip' && !/^inline\|/.test(r.chipCssOk), r.chipCssOk)

  const errs = JSON.parse(await page.eval(JS_ERR))
  chk('F1-零报错', errs.length === 0, JSON.stringify(errs).slice(0, 160))

  try {
    await page.screenshot(OUT + '/chip-1440.png')
    console.log('截图:', OUT + '/chip-1440.png')
  } catch (e) { console.log('截图失败', e.message) }

  console.log(`\n===== ${fail.length === 0 ? 'ALL PASS' : 'HAS FAIL: ' + fail.join(',')} =====`)
  await browser.close()
  process.exit(fail.length === 0 ? 0 : 1)
}

main().catch((e) => { console.error('探针崩了:', e); process.exit(2) })
