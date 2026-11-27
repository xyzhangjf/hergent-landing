#!/usr/bin/env node
/**
 * history-time.guard.mjs —— 副驾「历史会话查看不改时间」运行时守卫（v953）
 *
 * 用户报障：点开历史消息只是查看、没发任何消息，历史面板里那条会话的时间
 * 却变成了查看时刻。根因是 openChatSession 把 updated_at 写成 now，且
 * saveCurrentSession 被 toggleHistory/切标签/关页频繁调用、每次都刷 updated_at
 * 并推服务端（POST 服务端自己写 now）。
 *
 * 修法：
 *  ① 消息指纹：saveCurrentSession 只在「落盘消息内容真变化」时才刷 updated_at + 推服务端；
 *  ② 最近访问独立成 last_opened_at：查看只写它，updated_at（最后聊天时间）保持不动；
 *  ③ 「接着聊」判据改用 last_opened_at（回退 updated_at）。
 *
 * 本守卫直接加载 store（stub DOM + fetch），跑真实 action，验三条：
 *   G1 仅查看（openChatSession + 多次 save）不改 updated_at、不推服务端
 *   G2 真发消息（messages 变化）正常刷 updated_at + 推服务端
 *   G3 最近会话判定跟随 last_opened_at（v488 意图不丢）
 *
 * 🔴 带坏样本自证：HG_BAD=1 反向注入旧 bug，守卫必须判红。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// ---- 自引导：store 用无扩展名相对 import（Vite 解析），node ESM 需 loader。
//      未带标记时带 loader 重新 spawn 自己，使 `node tests/history-time.guard.mjs` 可直接跑 ----
if (process.env._HG_BOOT !== '1') {
  const HERE = path.dirname(fileURLToPath(import.meta.url))
  const loader = 'data:text/javascript,' + encodeURIComponent(
    `import{register}from"node:module";import{pathToFileURL}from"node:url";register("./_resolve-ext.mjs",pathToFileURL(${JSON.stringify(HERE + '/')}))`
  )
  const r = spawnSync(process.execPath, ['--import', loader, fileURLToPath(import.meta.url)], {
    stdio: 'inherit', env: { ...process.env, _HG_BOOT: '1' },
  })
  process.exit(r.status == null ? 1 : r.status)
}

// ---- stub 浏览器全局（store 顶层会注册 visibilitychange/pagehide）----
const _ls = new Map()
globalThis.localStorage = {
  getItem: (k) => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: (k) => _ls.delete(k),
}
const _evt = {}
const _el = () => ({
  style: {}, classList: { remove() {}, add() {}, contains: () => false },
  setAttribute() {}, getAttribute: () => null, appendChild() {}, removeChild() {},
  addEventListener() {}, removeEventListener() {}, createElement: _el,
  innerHTML: '', textContent: '',
})
globalThis.document = {
  documentElement: { classList: { remove() {}, add() {} }, style: {} },
  createElement: _el, createTextNode: _el, createElementNS: _el,
  querySelector: () => null, querySelectorAll: () => [],
  body: _el(),
  addEventListener: (t, f) => { (_evt[t] ||= []).push(f) },
  removeEventListener() {},
  visibilityState: 'visible',
}
globalThis.window = {
  addEventListener: (t, f) => { (_evt[t] ||= []).push(f) },
  removeEventListener() {}, document: globalThis.document,
  navigator: { userAgent: 'node' }, location: { href: 'http://localhost' },
}
// navigator 在 Node 22 是只读 getter，无需覆盖

// ---- fetch mock：记录 /api/ai/sessions 的 POST 次数，GET 返回空列表 ----
let postCount = 0
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url)
  const method = (opts.method || 'GET').toUpperCase()
  if (u.includes('/api/ai/sessions') && method === 'POST') postCount++
  return {
    ok: true, status: 200,
    headers: { get: () => 'application/json' },
    async json() { return { ok: true, sessions: [], city: null } },
    async text() { return '{}' },
  }
}

const BAD = process.env.HG_BAD === '1'
const { store } = await import('../src/store/index.js')

let failed = 0
function ok(cond, name) {
  if (cond) console.log('  ✅ ' + name)
  else { failed++; console.log('  ❌ ' + name) }
}
const now = () => Date.now()

// 造一段已存在的会话（模拟「老板之前聊过」），时间定在过去
const OLD = now() - 3 * 3600 * 1000
const msgs = [
  { role: 'user', content: '今天该订什么货' },
  { role: 'assistant', content: '建议按上期清单补货' },
]
store.chat.sessions = [
  { id: 'sOld', title: '今天该订什么货', messages: msgs.map(m => ({ ...m })), updated_at: OLD, roleId: 'copilot' },
  { id: 'sOther', title: '别的会话', messages: [{ role: 'user', content: 'hi' }], updated_at: OLD - 1000, roleId: 'secretary' },
]
store.chat.currentId = ''
store.chat.messages = []
store.chat.currentRole = 'copilot'

console.log('\n[G1] 仅查看：openChatSession + 反复 save，updated_at 与 POST 都不动')
store.openChatSession('sOld')
const afterOpen = store.chat.sessions.find(s => s.id === 'sOld')
ok(afterOpen.updated_at === OLD, '打开会话不改 updated_at（历史面板时间保持原样）')
const postsAfterOpen = postCount
// toggleHistory / 切标签 / 关页都会调 saveCurrentSession；消息没变 ⇒ 什么都不该发生
store.saveCurrentSession()
store.saveCurrentSession()
_evt.visibilitychange?.forEach(f => { globalThis.document.visibilityState = 'hidden'; f() })
ok(store.chat.sessions.find(s => s.id === 'sOld').updated_at === OLD, '反复查看/关页后 updated_at 仍是原时间')
ok(postCount === postsAfterOpen, '仅查看不推服务端（服务端 updated_at 不会被刷成 now）')
ok(afterOpen.last_opened_at >= OLD, '写入独立 last_opened_at（最近访问）')

console.log('\n[G2] 真发消息：messages 变化 ⇒ 正常刷 updated_at + 推服务端')
store.chat.messages.push({ role: 'user', content: '再帮我看看库存' })
const postsBefore = postCount
store.saveCurrentSession()
ok(store.chat.sessions.find(s => s.id === 'sOld').updated_at > OLD, '真发消息后 updated_at 刷新为现在')
ok(postCount === postsBefore + 1, '真发消息推送服务端一次')

console.log('\n[G3] 最近会话判据跟随 last_opened_at（v488 意图不丢）')
// 打开 sOther（更老）后，它应成为「最近」，即使 updated_at 没变
store.openChatSession('sOther')
ok(store.latestSessionOverall().id === 'sOther', '打开旧会话后「接着聊」指向刚看的那条')
ok(store.latestSessionOfRole('secretary').id === 'sOther', '按角色的最近会话同样跟随访问')

// ---- 坏样本自证：反向注入 bug，确认守卫能判红 ----
if (BAD) {
  console.log('\n[BAD] 注入旧 bug：查看直接写 updated_at')
  const s = store.chat.sessions.find(x => x.id === 'sOld')
  s.updated_at = now()
  ok(s.updated_at === OLD, '[BAD] 应判红：bug 版查看改了时间')
}

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部通过')
process.exit(failed ? 1 : 0)
