/**
 * v637 验收（真机，boss 真实会话）：
 *   A. 刷新后首次打开副驾 → 显示**全局最近一条会话**（不再因角色不匹配而回退空白）
 *   B. 会话归属角色 ≠ 当前角色 → 角色跟着切过去（避免"秘书的历史 + 副驾的口吻"）
 *   C. 已经把角色设成该会话归属（第一级命中）→ 仍打开同一条（两级不打架）
 *   D. 「＋ 新对话」后再关闭重开 → 保持空白，不把用户拽回历史（不劫持）
 *
 * 判据只认 store/DOM 事实；不硬编码 session id（用 sessions[0] 作期望值）。
 */
import { launch } from '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/tools/lib/cdp-lite.mjs'

const BASE = process.env.HG_BASE || 'https://hergent.cn'
const TOKEN = process.env.HG_TOKEN
if (!TOKEN) { console.error('need HG_TOKEN'); process.exit(1) }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const fail = []
const chk = (n, ok, d = '') => { if (ok) console.log('PASS', n, d); else { fail.push(n); console.log('FAIL', n, d) } }

const JS_SET = (role) => `(() => {
  localStorage.setItem('hergent_v2_token', ${JSON.stringify(TOKEN)})
  localStorage.setItem('hergent_v2_tenant', '1')
  ${role == null ? "localStorage.removeItem('hergent_role')" : "localStorage.setItem('hergent_role', " + JSON.stringify(role) + ')'}
  return 'ok'
})()`

const JS_STATE = `(() => {
  const app = document.querySelector('#app') && document.querySelector('#app').__vue_app__
  const p = app && app.config.globalProperties.$pinia
  const st = p && p._s && p._s.get('app')
  if (!st) return JSON.stringify({ ok:false, why:'no store' })
  const c = st.chat
  return JSON.stringify({
    ok:true, build: window.__HG_BUILD__ || '?',
    roleLocal: localStorage.getItem('hergent_role') || '',
    currentRole: c.currentRole || '',
    currentId: c.currentId || '',
    msgCount: (c.messages || []).length,
    firstMsg: ((c.messages || [])[0] || {}).content ? String(c.messages[0].content).slice(0, 30) : '',
    top: (c.sessions || [])[0] ? { id: c.sessions[0].id, role: c.sessions[0].roleId || '' } : null,
    open: !!st.ui.copilotOpen
  })
})()`

const JS_OPEN = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_CLOSE = `(() => { const b = document.querySelector('.tb-copilot'); if (!b) return 'no-btn'; b.click(); return 'ok' })()`
const JS_HIST = `(() => { const b = document.querySelector('.cp-icon-btn[title="历史会话"]'); if (!b) return 'no-hist'; b.click(); return 'ok' })()`
const JS_NEW = `(() => {
  const b = [...document.querySelectorAll('button')].find(x => /新对话/.test(x.textContent || ''))
  if (!b) return 'no-new-btn'
  b.click(); return 'ok'
})()`

async function boot(page, role) {
  await page.goto(BASE, 3200)
  await page.eval(JS_SET(role))
  await page.goto(BASE, 3200)
  /* 副驾没打开前 store 不会主动拉会话列表（只有打开抽屉/进历史才拉）⇒ 探针自己触发一次，
     拿到「打开之前的基线」：全局最近一条是谁、归属什么角色。等价于用户上次关抽屉时的状态。 */
  const JS_SYNC = `(async () => {
    const app = document.querySelector('#app') && document.querySelector('#app').__vue_app__
    const st = app && app.config.globalProperties.$pinia._s.get('app')
    if (!st) return JSON.stringify({ ok:false })
    await st.loadSessionsFromServer()
    await st.loadAiRoles()
    const c = st.chat
    return JSON.stringify({ ok:true, currentRole: c.currentRole || '', currentId: c.currentId || '',
      msgCount: (c.messages || []).length, sessions: c.sessions || [],
      top: c.sessions[0] ? { id: c.sessions[0].id, role: c.sessions[0].roleId || '' } : null })
  })()`
  const b = JSON.parse(await page.eval(JS_SYNC))
  await sleep(400)
  return b
}

const run = async () => {
  const b = await launch({ headless: true })
  const page = await b.newPage()
  try {
    await page.enable()

    /* A + B：默认角色（localStorage 无值 ⇒ 后端第一个 active，实测 copilot） */
    const s0 = await boot(page, null)
    console.log('baseline:', JSON.stringify({ cur: s0.currentRole, n: (s0.sessions||[]).length, top: s0.top }))
    chk('A0 默认角色不是最近会话的归属（复现前提）', !!s0.top && s0.top.role !== s0.currentRole, `cur=${s0.currentRole} top=${s0.top && s0.top.role}`)
    await page.eval(JS_OPEN)
    await sleep(4500)
    const s1 = JSON.parse(await page.eval(JS_STATE))
    chk('A 打开副驾恢复全局最近一条', s1.currentId === (s0.top && s0.top.id), `got=${s1.currentId} want=${s0.top && s0.top.id}`)
    chk('A2 气泡确有内容', s1.msgCount > 0, 'msgs=' + s1.msgCount)
    chk('B 角色跟随会话归属', s1.currentRole === (s0.top && s0.top.role) && s1.roleLocal === s1.currentRole, `role=${s1.currentRole}/${s1.roleLocal} want=${s0.top && s0.top.role}`)

    /* C：角色已等于归属 ⇒ 第一级直接命中同一条 */
    await boot(page, s0.top.role)
    await page.eval(JS_OPEN)
    await sleep(4000)
    const s2 = JSON.parse(await page.eval(JS_STATE))
    chk('C 第一级命中同一条', s2.currentId === s0.top.id, `got=${s2.currentId}`)

    /* D：＋新对话 → 关 → 开，仍是空白 */
    const hr = await page.eval(JS_HIST)
    await sleep(700)
    const nr = await page.eval(JS_NEW)
    await sleep(600)
    const sNew = JSON.parse(await page.eval(JS_STATE))
    chk('D0 新对话已清空', sNew.msgCount === 0 && !sNew.currentId, `msgs=${sNew.msgCount} id=${sNew.currentId} hist=${hr} btn=${nr}`)
    await page.eval(JS_CLOSE); await sleep(500)
    await page.eval(JS_OPEN); await sleep(3000)
    const s3 = JSON.parse(await page.eval(JS_STATE))
    chk('D 重开仍是空白（不劫持）', s3.msgCount === 0 && !s3.currentId, `msgs=${s3.msgCount} id=${s3.currentId}`)

    chk('E 零 JS 报错', (page.errors || []).length === 0, JSON.stringify((page.errors || []).slice(0, 3)))
    console.log('build =', s1.build)
  } finally {
    try { await b.close() } catch (_) {}
  }
  console.log(fail.length ? ('\n❌ FAIL ' + fail.length + ': ' + fail.join(', ')) : '\n✅ ALL PASS')
  process.exit(fail.length ? 2 : 0)
}
run().catch(e => { console.error('ERR', e && e.message); process.exit(1) })
