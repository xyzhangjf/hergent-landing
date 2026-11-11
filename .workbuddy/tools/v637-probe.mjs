/**
 * v637 侦察：打开副驾时「自动恢复最后一次对话」到底恢复了哪条 / 有没有恢复
 *
 * 只读数，不改任何生产数据（不点 ＋ 新对话、不发消息）。
 * 用 boss 的真实会话列表来判定 v488 的 `latestSessionOfRole(当前角色)` 在真实数据下是否为空。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
if (!TOKEN) { console.error('need HG_TOKEN'); process.exit(1) }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const JS_SET = `(() => {
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)})
  localStorage.setItem('hergent_v2_tenant', '1')
  return 'ok'
})()`

const JS_STATE = `(() => {
  const app = document.querySelector('#app') && document.querySelector('#app').__vue_app__
  const p = app && app.config.globalProperties.$pinia
  const st = p && p._s && p._s.get('app')
  if (!st) return JSON.stringify({ ok:false, why:'no store' })
  const c = st.chat
  return JSON.stringify({
    ok: true,
    build: window.__HG_BUILD__ || '?',
    roleLocal: localStorage.getItem('hergent_role') || '',
    currentRole: c.currentRole || '',
    currentId: c.currentId || '',
    msgCount: (c.messages || []).length,
    sessions: (c.sessions || []).map(s => ({
      id: s.id, roleId: s.roleId || '', upd: s.updated_at, n: (s.messages||[]).length,
      title: (s.title || '').slice(0, 28)
    }))
  })
})()`

const JS_DOM = `(() => {
  const body = document.querySelector('.cp-body')
  const bubbles = document.querySelectorAll('.cp-msg').length
  const welcome = document.querySelector('.cp-welcome, .state-empty')
  const mask = document.querySelector('.cp-restore, .cp-loading-mask')
  return JSON.stringify({
    open: !!document.querySelector('.cp-drawer, .cp-panel'),
    hasBody: !!body,
    bubbles,
    welcomeText: welcome ? (welcome.textContent || '').trim().slice(0, 60) : '',
    maskText: mask ? (mask.textContent || '').trim().slice(0, 40) : ''
  })
})()`

const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`

const run = async () => {
  const b = await launch({ headless: true })
  const page = await b.newPage()
  try {
    await page.enable()
    await page.goto(BASE, 3500)
    await page.eval(JS_SET)
    await page.goto(BASE, 3500)
    await sleep(2500)
    console.log('before-open store:', await page.eval(JS_STATE))
    console.log('open:', await page.eval(JS_OPEN))
    for (const t of [300, 800, 1500, 3000, 6000]) {
      await sleep(t === 300 ? 300 : t - 0)
      console.log('t+' + t + ' dom:', await page.eval(JS_DOM))
    }
    console.log('after-open store:', await page.eval(JS_STATE))
    console.log('errors:', JSON.stringify((page.errors || []).slice(0, 5)))
  } finally {
    try { await b.close() } catch (_) {}
  }
}
run().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
