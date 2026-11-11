/**
 * v622 回归：切换历史会话后必须落在最新一条（两个会话条数相同 —— 靠 messages.length 变化
 * 触发滚动的那条旧路径不会响，正是 openSession 里新增显式 scrollBottom 的原因）
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const STUB = `(() => {
  const orig = window.fetch.bind(window)
  const mk = (tag) => {
    const out = []
    const LONG = '这是一段用于验证滚动位置的长文本，包含结论、口径、下一步建议等常规内容。'
    for (let i = 0; i < 12; i++) {
      out.push({ role: 'user', content: tag + ' 第 ' + (i * 2 + 1) + ' 问：帮我看一下这一项。', created_at: '2026-10-19 10:00:00' })
      out.push({ role: 'assistant', content: tag + ' 第 ' + (i * 2 + 2) + ' 答：' + LONG.repeat(6), created_at: '2026-10-19 10:00:10' })
    }
    return out
  }
  const A = 'sv622a', B = 'sv622b'
  const MA = mk('【A】'), MB = mk('【B】')
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : ((input && input.url) || '')
    if (url.indexOf('/api/ai/sessions') > -1) {
      const method = ((init && init.method) || 'GET').toUpperCase()
      const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      if (url.indexOf(A) > -1) return json({ ok: true, session: { session_id: A, title: 'A 会话', messages: MA } })
      if (url.indexOf(B) > -1) return json({ ok: true, session: { session_id: B, title: 'B 会话', messages: MB } })
      if (method !== 'GET') return json({ ok: true })
      return json({ ok: true, sessions: [
        { session_id: A, title: 'A 会话（最近）', updated_at: '2026-10-19 10:23:00', role_id: 'copilot' },
        { session_id: B, title: 'B 会话（更早）', updated_at: '2026-10-18 09:00:00', role_id: 'copilot' }
      ] })
    }
    return orig(input, init)
  }
  return 1
})()`

const JS_LOGIN_DEMO = `fetch('/api/auth/demo-login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  .then(r=>r.json()).then(d=>{
    if(!d.token) return JSON.stringify({ok:false})
    localStorage.setItem('hergent_v2_token', d.token)
    localStorage.setItem('hergent_v2_tenant', String(d.tenant_id))
    localStorage.setItem('hergent_v2_user', JSON.stringify(d.user))
    return JSON.stringify({ok:true})
  })`

const JS_STATE = `(() => {
  const aside = document.querySelector('.copilot')
  if (!aside) return JSON.stringify({ open:false, hasBtn: !!document.querySelector('.tb-copilot') })
  if (document.querySelector('.cp-restoring')) return JSON.stringify({ open:true, restoring:true })
  const body = document.querySelector('.cp-body')
  if (!body) return JSON.stringify({ open:true, body:null })
  const b = body.getBoundingClientRect()
  const msgs = [...body.querySelectorAll('.msg')]
  const inView = msgs.filter(m => { const r = m.getBoundingClientRect(); return r.bottom > b.top + 1 && r.top < b.bottom - 1 })
  const last = msgs[msgs.length - 1]
  const lr = last && last.getBoundingClientRect()
  return JSON.stringify({
    open: true, count: msgs.length, scrollTop: Math.round(body.scrollTop),
    gapToBottom: Math.round(body.scrollHeight - body.clientHeight - body.scrollTop),
    lastInView: !!(lr && lr.bottom > b.top + 1 && lr.top < b.bottom - 1),
    firstText: msgs[0] ? (msgs[0].innerText || '').replace(/\\s+/g,' ').slice(0, 8) : '',
    firstVisible: inView[0] ? (inView[0].innerText || '').replace(/\\s+/g,' ').slice(0, 10) : ''
  })
})()`

const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_HIST = `(() => { const a = document.querySelector('.copilot'); if (!a) return 'no'
  const b = [...a.querySelectorAll('.cp-head .cp-icon-btn')].find(x => (x.getAttribute('title')||'') === '历史会话')
  if (!b) return 'no-hist'; b.click(); return 'ok' })()`
const JS_PICK_B = `(() => { const items = [...document.querySelectorAll('.cp-hist-item')]
  if (items.length < 2) return 'only ' + items.length
  items[1].click(); return 'ok' })()`
const JS_ERRS = `(() => JSON.stringify(window.__HG_ERRS__ || []))()`
const JS_HOOK = `(() => { if (window.__HG_ERRS__) return 1; window.__HG_ERRS__ = [];
  window.addEventListener('error', e => window.__HG_ERRS__.push('err:' + (e.message||'')));
  window.addEventListener('unhandledrejection', e => window.__HG_ERRS__.push('rej:' + (e.reason && e.reason.message || e.reason)));
  return 1 })()`

const browser = await launch({})
const page = await browser.newPage()
await page.enable()
await page.goto(BASE, 2500)
log('演示登录:', await page.eval(JS_LOGIN_DEMO))
const id = await page.addInitScript(STUB)
await page.goto(BASE + '/#/forecast', 2000)
await page.raw.send('Page.reload', {})
await sleep(11000)
await page.removeInitScript(id)
await page.eval(JS_HOOK)

log('点击 AI:', await page.eval(JS_OPEN))
for (let i = 0; i < 24; i++) {
  const s = JSON.parse(await page.eval(JS_STATE))
  if (s.open && !s.restoring && s.count) break
  await sleep(500)
}
const a = JSON.parse(await page.eval(JS_STATE))
log('A 会话:', JSON.stringify(a))

log('打开历史:', await page.eval(JS_HIST))
await sleep(800)
log('切换到 B（同样 24 条）:', await page.eval(JS_PICK_B))
await sleep(1500)
const b = JSON.parse(await page.eval(JS_STATE))
log('B 会话:', JSON.stringify(b))

log('控制台报错:', await page.eval(JS_ERRS))
log('判定：')
log('  条数相同(24→24) =', a.count === b.count)
log('  切到 B 后停在最新一条 =', b.gapToBottom <= 8 && b.lastInView, '(gap=' + b.gapToBottom + ')')
log('  确实换了会话（首条文本 A/B 不同）=', a.firstText !== b.firstText, '(' + a.firstText + ' → ' + b.firstText + ')')

await browser.close()
