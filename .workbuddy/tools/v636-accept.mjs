/**
 * v636 验收（真机）：副驾消息气泡的时间渲染
 *
 * 为什么要注入：企微会话的时间是**后端同步**补上的（v636 后端改动），
 *   演示租户（tenant 10）没有企微会话，探针没法端到端点开一条。
 *   ⇒ 两句分开验：
 *     ① 后端数据事实 —— 直接读生产库 `im:wecom:*` 的 messages_json（另一个脚本已验）
 *     ② 前端渲染事实 —— 把**真实企微消息的 role/content/created_at** 注入 store，断言 DOM
 *
 * 断言只认 DOM 事实（.msg-time 的存在与文本），不认类名以外的实现细节。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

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
const JS_BUILD = `(() => (window.__HG_BUILD__ || ''))()`

function pad(n) { return String(n).padStart(2, '0') }
const now = new Date()
const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 8, 0).getTime()
const ydayD = new Date(now.getTime() - 86400000)
const ydayMs = new Date(ydayD.getFullYear(), ydayD.getMonth(), ydayD.getDate(), 23, 59, 0).getTime()
const expectToday = '09:08'
const expectYday = pad(ydayD.getMonth() + 1) + '-' + pad(ydayD.getDate()) + ' 23:59'

/* 真实企微消息片段（文案取自 im:wecom:20260911_153316_f57750b7） */
const CASES = [
  { role: 'user', content: '你好', created_at: todayMs, want: expectToday },
  { role: 'assistant', content: '库存预警  经营副驾：以下商品库存不足，建议采购补货', created_at: todayMs, want: expectToday },
  { role: 'user', content: '帮我看看今天该订什么货', created_at: ydayMs, want: expectYday },
  { role: 'assistant', content: '今天该报单了，按 2 天到货、提前 4 天下单的节奏。', created_at: ydayMs, want: expectYday },
  /* 对照组：缺 created_at 的旧消息（v521 之前落盘的真实形态）→ 不渲染时间标签 */
  { role: 'user', content: '今天经营怎么样？', created_at: null, want: null },
  { role: 'assistant', content: '今日待办 3 项，风险 1 项。', created_at: null, want: null }
]

const JS_INJECT = `(() => {
  const el = document.querySelector('#app')
  const app = el && el.__vue_app__
  if (!app) return JSON.stringify({ ok:false, why:'no __vue_app__' })
  const p = app.config.globalProperties.$pinia
  const st = p && p._s && p._s.get('app')
  if (!st || !st.chat) return JSON.stringify({ ok:false, why:'no app.chat' })
  st.chat.messages = ${JSON.stringify(CASES)}.map(m => {
    const o = { role: m.role, content: m.content }
    if (m.created_at) o.created_at = m.created_at
    return o
  })
  st.chat.streaming = false
  return JSON.stringify({ ok:true, n: st.chat.messages.length })
})()`

const JS_READ = `(() => {
  const msgs = [...document.querySelectorAll('.copilot .msg')]
  const out = msgs.map(el => {
    const t = el.querySelector('.msg-time')
    return {
      role: el.classList.contains('user') ? 'user' : (el.classList.contains('assistant') ? 'assistant' : 'other'),
      text: (el.querySelector('.msg-bubble') ? el.querySelector('.msg-bubble').textContent : '').trim().slice(0, 22),
      time: t ? t.textContent.trim() : null
    }
  })
  return JSON.stringify(out)
})()`

const main = async () => {
  const browser = await launch({})
  const page = await browser.newPage()
  await page.enable()
  try {
    await page.goto(BASE)
    await sleep(1500)
    const login = JSON.parse(await page.eval(JS_LOGIN_DEMO))
    chk('A0-演示登录', login.ok === true, JSON.stringify(login))
    if (!login.ok) throw new Error('login failed')

    await page.goto(BASE)
    await sleep(2500)
    await page.eval(JS_HOOK)
    /* 刚部署完，新 chunk 首次拉取 + 102 个文件补传 ⇒ 首屏可能要好几秒。
       轮询等 `__HG_BUILD__`（main.js 执行过的铁证），别用固定 sleep 赌。 */
    let build = ''
    for (let i = 0; i < 30; i++) {
      build = await page.eval(JS_BUILD)
      if (build) break
      await sleep(700)
    }
    if (!build) {
      const diag = await page.eval(`(() => JSON.stringify({
        url: location.href, title: document.title,
        bodyLen: (document.body && document.body.innerHTML || '').length,
        hasApp: !!document.querySelector('#app'),
        txt: (document.body && document.body.innerText || '').slice(0, 120)
      }))()`)
      console.log('DIAG', diag)
    }
    chk('A1-前端构建号 v636', build === 'v636', 'build=' + build)

    let opened = 'no-btn'
    for (let i = 0; i < 20; i++) {
      opened = await page.eval(JS_OPEN)
      if (opened === 'ok') break
      await sleep(600)
    }
    chk('A2-打开副驾', opened === 'ok', opened)
    await sleep(1500)
    if (opened !== 'ok') throw new Error('copilot not opened')

    const inj = JSON.parse(await page.eval(JS_INJECT))
    chk('A3-注入 6 条消息', inj.ok === true && inj.n === 6, JSON.stringify(inj))
    await sleep(800)

    const rows = JSON.parse(await page.eval(JS_READ))
    chk('A4-渲染出 6 条气泡', rows.length === 6, 'got=' + rows.length)

    let okCnt = 0
    for (let i = 0; i < CASES.length; i++) {
      const c = CASES[i]
      const r = rows[i] || {}
      if (c.want) {
        const pass = r.time === c.want
        chk(`B${i + 1}-有时间[${c.role}] 期望 ${c.want}`, pass, `got=${r.time} | ${r.text}`)
        if (pass) okCnt++
      } else {
        const pass = r.time === null
        chk(`B${i + 1}-缺时间[${c.role}] 不应出现时间标签`, pass, `got=${r.time} | ${r.text}`)
        if (pass) okCnt++
      }
    }
    chk('C1-时间标签数量 = 有 created_at 的消息数', rows.filter(r => r.time).length === 4,
      'got=' + rows.filter(r => r.time).length)
    chk('C2-出现 Invalid Date 的地方必须为 0',
      rows.filter(r => r.time && /Invalid/.test(r.time)).length === 0)

    const errs = JSON.parse(await page.eval(JS_ERR))
    chk('D1-零 JS 报错', errs.length === 0, JSON.stringify(errs).slice(0, 200))

    try {
      const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v636'
      const fs = await import('node:fs')
      fs.mkdirSync(OUT, { recursive: true })
      const p = await page.screenshot(OUT + '/msg-time.png')     // cdp-lite 签名：screenshot(path)
      console.log('截图:', p)
    } catch (e) { console.log('截图失败', e.message) }
  } finally {
    await browser.close()
  }
  console.log(`\n===== ${fail.length === 0 ? 'ALL PASS' : fail.length + ' FAILED'} | ${fail.join(', ')} =====`)
  process.exit(fail.length ? 1 : 0)
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1) })
