/**
 * v622 复现：副驾「关掉 → 再打开」后对话流的滚动位置
 *
 * 为什么用桩数据：mptestsp（supervisor）没有 chat 模块 ⇒ 顶栏 AI 按钮不渲染；
 * 演示租户 demo_boss 有 chat，但历史会话都只有 1~3 条短消息，撑不满一屏 ⇒ 测不出滚动。
 * 所以这里在页面启动前把 `/api/ai/sessions*` 换成一段 24 条长消息的假会话
 * （其余请求照旧打真实后端），用真实页面 + 真实组件逻辑量 scrollTop。
 * 只读：POST / DELETE 也被桩接住，不会往演示租户写任何东西。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/outputs/v622'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(...a)

const STUB = `(() => {
  const orig = window.fetch.bind(window)
  const LONG = '这是一段用于验证滚动位置的长文本，包含结论、口径、下一步建议等常规内容。'
  const t = (i) => ({ b: '2026-10-19 10:' + String(i).padStart(2, '0') + ':00' })
  const MSGS = []
  for (let i = 0; i < 12; i++) {
    MSGS.push({ role: 'user', content: '第 ' + (i * 2 + 1) + ' 问：帮我看一下这一项。', created_at: t(i * 2).b })
    MSGS.push({ role: 'assistant', content: '第 ' + (i * 2 + 2) + ' 答：' + LONG.repeat(6), created_at: t(i * 2 + 1).b })
  }
  const SID = 'sv622fake'
  window.__V622 = { sid: SID, n: MSGS.length }
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : ((input && input.url) || '')
    if (url.indexOf('/api/ai/sessions') > -1) {
      const method = ((init && init.method) || 'GET').toUpperCase()
      const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      if (/\\/api\\/ai\\/sessions\\/[^/?]+/.test(url)) return json({ ok: true, session: { session_id: SID, title: 'v622 滚动验证', messages: MSGS } })
      if (method === 'POST' || method === 'DELETE' || method === 'PUT') return json({ ok: true })
      return json({ ok: true, sessions: [{ session_id: SID, title: 'v622 滚动验证', updated_at: '2026-10-19 10:23:00', role_id: 'copilot' }] })
    }
    return orig(input, init)
  }
  return 1
})()`

const JS_LOGIN_DEMO = `fetch('/api/auth/demo-login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  .then(r=>r.json()).then(d=>{
    if(!d.token) return JSON.stringify({ok:false,d:d})
    localStorage.setItem('hergent_v2_token', d.token)
    localStorage.setItem('hergent_v2_tenant', String(d.tenant_id))
    localStorage.setItem('hergent_v2_user', JSON.stringify(d.user))
    return JSON.stringify({ok:true, role:d.user && d.user.role})
  })`

const JS_STATE = `(() => {
  const aside = document.querySelector('.copilot')
  const btn = document.querySelector('.tb-copilot')
  if (!aside) return JSON.stringify({ open:false, hasBtn: !!btn, hash: location.hash })
  if (document.querySelector('.cp-restoring')) return JSON.stringify({ open:true, restoring:true })
  const body = document.querySelector('.cp-body')
  if (!body) return JSON.stringify({ open:true, body:null })
  const b = body.getBoundingClientRect()
  const msgs = [...body.querySelectorAll('.msg')]
  const inView = msgs.filter(m => { const r = m.getBoundingClientRect(); return r.bottom > b.top + 1 && r.top < b.bottom - 1 })
  const last = msgs[msgs.length - 1]
  const lr = last && last.getBoundingClientRect()
  return JSON.stringify({
    open: true, count: msgs.length,
    scrollTop: Math.round(body.scrollTop),
    scrollH: body.scrollHeight, clientH: Math.round(body.clientHeight),
    gapToBottom: Math.round(body.scrollHeight - body.clientHeight - body.scrollTop),
    lastInView: !!(lr && lr.bottom > b.top + 1 && lr.top < b.bottom - 1),
    lastText: last ? (last.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 20) : '',
    inViewCount: inView.length,
    firstVisible: inView[0] ? (inView[0].innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 20) : ''
  })
})()`

const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_CLOSE = `(() => {
  const a = document.querySelector('.copilot'); if (!a) return 'no-aside'
  const b = [...a.querySelectorAll('.cp-head .cp-icon-btn')].find(x => (x.getAttribute('title') || '') === '关闭')
  if (!b) return 'no-close'; b.click(); return 'ok' })()`
const JS_SCROLL_UP = `(() => { const b = document.querySelector('.cp-body'); if (!b) return 'no'; b.scrollTop = 0; return 'ok' })()`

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

let st = JSON.parse(await page.eval(JS_STATE))
log('页面就绪：hasBtn=', st.hasBtn, 'hash=', st.hash)

async function waitSettled(tag) {
  for (let i = 0; i < 24; i++) {
    const s = JSON.parse(await page.eval(JS_STATE))
    if (s.open && !s.restoring && s.count) return s
    await sleep(500)
  }
  return JSON.parse(await page.eval(JS_STATE))
}

log('\n=== A 第 1 次打开（恢复最近会话）===')
log('点击:', await page.eval(JS_OPEN))
const a = await waitSettled('A')
log(JSON.stringify(a))

log('\n=== B 关闭 → 立刻再打开（用户的实际动作）===')
log('关闭:', await page.eval(JS_CLOSE))
await sleep(1000)
log('点击:', await page.eval(JS_OPEN))
await sleep(1500)
const b = JSON.parse(await page.eval(JS_STATE))
log(JSON.stringify(b))

log('\n=== C 手动滚到顶部 → 关闭 → 再打开（应还原，不该拽回底部）===')
log('滚到顶:', await page.eval(JS_SCROLL_UP))
await sleep(500)
const cBefore = JSON.parse(await page.eval(JS_STATE))
log('关闭前 scrollTop =', cBefore.scrollTop)
log('关闭:', await page.eval(JS_CLOSE))
await sleep(900)
log('点击:', await page.eval(JS_OPEN))
await sleep(1500)
const c = JSON.parse(await page.eval(JS_STATE))
log(JSON.stringify(c))

log('\n=== 判定（用户诉求：重开必须看到最新那条回复）===')
log('A 首开  gapToBottom=%s lastInView=%s count=%s', a.gapToBottom, a.lastInView, a.count)
log('B 重开  gapToBottom=%s lastInView=%s', b.gapToBottom, b.lastInView)
log('C 读历史后重开 scrollTop=%s (关闭前 %s)', c.scrollTop, cBefore.scrollTop)
const passB = b.gapToBottom <= 8 && b.lastInView === true
const passC = c.scrollTop <= 8
log(passB ? 'RESULT B PASS 重开停在最新回复' : 'RESULT B FAIL 重开停在顶部（看到的是历史第一条）')
log(passC ? 'RESULT C PASS 中段位置被还原' : 'RESULT C INFO 中段位置未还原（滚回了 ' + c.scrollTop + '）')

await browser.close()
