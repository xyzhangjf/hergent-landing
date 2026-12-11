/* ============================================================
   api.js — 统一请求封装
   对接现有后端 hergent-erp（/api/*，Bearer Token 鉴权）
   ============================================================ */

const TOKEN_KEY = 'hergent_v2_token'
const TENANT_KEY = 'hergent_v2_tenant'
const LEGACY_CSRF_KEY = 'hergent_v2_csrf'

/* ============================================================
   P0-4 (v628)：会话凭证从「localStorage + Bearer」迁到「httpOnly Cookie」
   ------------------------------------------------------------
   🔴 为什么要迁：token 存在 localStorage ⇒ 页面上**任意** JS（含第三方脚本、XSS
      注入）都能读到它，等于把会话凭证摊在能被脚本够到的地方。迁到 httpOnly cookie
      后，浏览器自动携带、JS 读不到，XSS 即便执行也偷不走会话。

   分工（后端 /opt/hergent-erp/routers/auth.py 同步改造）：
     erp_token    = 真凭证，httponly=True ⇒ JS 不可读（这才是本次的安全收益）
     hergent_auth = 非 httpOnly 的「已登录」标记，仅供前端路由守卫/UI 判断，
                    **无鉴权价值**（真边界始终是后端 _auth；泄露它换不到任何东西）
     csrf_token / __Host-csrf = 非 httpOnly，前端读出来回传 X-CSRF-Token 头

   ⚠️ 为什么必须有个「非 httpOnly 标记」：httpOnly 的本质就是 JS 看不见，
      于是前端**无法**判断"我登录了没"。业界通行解（如 GitHub 的 logged_in）
      就是另发一个只读标记，这里同法。

   ⚠️ 不删 Bearer 分支：小程序 / 桌面端 / bot token 仍走 Authorization 头，
      后端 _extract_token_candidates 保持「Bearer 优先、失效回退 cookie」。
   ============================================================ */

/** 读 cookie。httpOnly 的读不到（这正是 erp_token 想要的效果）。 */
function getCookie(name) {
  try {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = document.cookie.match(new RegExp('(?:^|; )' + esc + '=([^;]*)'))
    return m ? decodeURIComponent(m[1]) : ''
  } catch { return '' }
}

/** 一次性抹掉历史 localStorage 残留（老版本把 token / CSRF 存在这里）。
 *  迁移后这里必须为空 —— 否则"XSS 能读到凭证"这个洞就没真补上。 */
function purgeLegacyToken() {
  try {
    if (localStorage.getItem(TOKEN_KEY) || localStorage.getItem(LEGACY_CSRF_KEY)) {
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(LEGACY_CSRF_KEY)
    }
  } catch { /* 隐私模式 / 禁用存储：忽略，cookie 通道不受影响 */ }
}
purgeLegacyToken()

export const auth = {
  /* 🔴 恒为空 —— 凭证已移到 httpOnly cookie，JS 不该再看见它。
     保留这个 getter 是为了让既有 `auth.token ? { Authorization: ... } : {}`
     **全部自动退化成空对象**：一处收口，不必改 N 个调用点，也留了唯一改回点。 */
  get token() { return '' },
  set token(_v) { /* 兼容旧赋值点（login/register/logout 等）：凭证由后端 Set-Cookie 下发，这里忽略 */ },
  /** 是否已登录 —— 读**非** httpOnly 的标记 cookie（见上方说明）。 */
  get hasSession() { return getCookie('hergent_auth') === '1' },
  /** CSRF —— 后端校验顺序是 `__Host-csrf` 优先、`csrf_token` 兜底，这里同序取。 */
  get csrf() { return getCookie('__Host-csrf') || getCookie('csrf_token') },
  get user() {
    try { return JSON.parse(localStorage.getItem('hergent_v2_user') || 'null') } catch { return null }
  },
  set user(v) { v ? localStorage.setItem('hergent_v2_user', JSON.stringify(v)) : localStorage.removeItem('hergent_v2_user') },
  get tenant() { return localStorage.getItem(TENANT_KEY) || '' },
  set tenant(v) { v ? localStorage.setItem(TENANT_KEY, String(v)) : localStorage.removeItem(TENANT_KEY) }
}

/* ---- 租户上下文（2026-09-05）----------------------------------------------
   后端解析租户的优先级：X-Tenant-Id 头 → hergent_tenant cookie → 按 token 推导。
   风险：cookie 是隐式来源，一旦残留了当前账号无权访问的租户 id（典型场景：先在
   本站点过「先看看演示效果」，后端 set-cookie hergent_tenant=<演示租户>；之后换
   真实账号登录但沿用旧会话 token 未重登，cookie 不会被覆盖），所有 /api/ 业务接口
   会被 403 TENANT_FORBIDDEN「无权访问该租户」整体锁死，表现即「交叉表加载失败」。
   对策：
     1) 登录/注册/演示登录后把后端返回的 tenant_id 存本地，后续请求显式带
        X-Tenant-Id 头（头优先级高于 cookie），彻底摆脱不可控的 cookie；
     2) 万一仍撞上 403，自愈一次：清空租户上下文后重试，让后端回落到按 token
        推导用户所属租户（见 api() 内的 TENANT_FORBIDDEN 分支）。
   ------------------------------------------------------------------------ */

/** 清掉可能残留的 hergent_tenant cookie（非 HttpOnly，JS 可清）。
 *  仅本模块内部使用（resetTenantContext / bootstrapTenantContext），故不对外导出。 */
function clearTenantCookie() {
  try {
    const host = window.location.hostname
    const base = 'hergent_tenant=; Max-Age=0; path=/; SameSite=lax'
    document.cookie = base
    document.cookie = `${base}; domain=${host}`
    document.cookie = `${base}; domain=.${host}`
  } catch { /* 非浏览器环境或禁用了 cookie：忽略，后续由 api() 自愈兜底 */ }
}

/* ---- 会话失效时的 cookie 清理（v1025，2026-12-11）----------------------------
   🔴 缺陷原样（P0，生产已复现）：服务端会话已失效，浏览器里 `hergent_auth=1`
      却还在 ⇒ `auth.hasSession` 恒为 true ⇒ 路由守卫把 `#/login` 又弹回首页
      ⇒ 首页在 `perms === null`（拉不到）且 `role === ''`（未赋值）下 fail-open
      ⇒ **侧栏渲染全部菜单**，等于给一个普通会计画出了 boss 的界面。
      原先 401 分支只清了 `auth.token` / `auth.tenant`（前者 setter 是空实现），
      **一个 cookie 都没清**，于是"已登出"这件事在浏览器里从未真正发生过。

   清谁 / 不清谁：
     hergent_auth   登录标记（非 httpOnly）—— 必须清，它是 `hasSession` 的唯一来源
     hergent_tenant 租户上下文（非 httpOnly）—— 一并清，否则残留租户会锁死后续请求
     csrf_token     非 httpOnly 兜底 CSRF —— 会话都没了，留着只会让下次登录前误发头
     __Host-csrf    非 httpOnly 主 CSRF —— 同上
     erp_token      httpOnly ⇒ **JS 清不掉**，必须由后端在 401 响应里 Set-Cookie 清
                    （见 core.py `_clear_auth_cookies`，三处 401 出口共用）；这也是
                    "客户端缓存了旧前端也安全"的根本保障，前端这层只是让它更快生效。
     + localStorage `hergent_v2_user` —— 见下方函数内的说明（清的是"上一个登录者的身份
       缓存"，不清会让右上角显示别人的姓名）。

   🔴 关于会话 / cookie **时长**（2026-12-11 定稿，改之前先读完这段）：
      **当前线上：7 天，已生效。** `erp_token` 与 `hergent_auth` 都走
      `routers/auth.py:308` 的 `_SESSION_COOKIE_MAX_AGE = 7 * 86400`（311/313 两处引用），
      与 `sessions.expires_at` 的 `datetime('now','+7 days')` 对齐。
      理由：v252 把会话绝对过期改成 7 天，但 cookie 一直停在 86400（24h）⇒
      **会话还活着、cookie 却先死** ⇒ 活跃用户满 24 小时被迫重登。本处把它补完整。

      🔴🔴 **7 天之所以安全，全靠下面这条「401 即清 cookie」的链，两处同生共死**：
        前端：本函数 —— 401 分支在 `probeSession()` 复核确认已死之后调用它，
              并置 `err.sessionExpired = true`，`store.loadPerms()` 据此跳 `#/login`；
        后端：`core.py::_clear_auth_cookies` —— 三条 401 出口共用
              （全局认证中间件 / RBAC 中间件 / `http_exception_handler` 的 401 分支，
               最后这条覆盖 `_PUBLIC_PATHS` 前缀匹配放过的 `/api/auth/*`）。
        把 cookie 从 24h 拉到 7 天，同时也会把「服务端会话已死、浏览器 cookie 还活」
        的窗口从约 15 小时（空闲超时 12h → cookie 24h）拉到约 6.5 天。
        **这个窗口之所以无害，是因为它活不过一个请求** —— 客户端拿到 401 的那一刻
        `hergent_auth` 就没了，`hasSession` 必为 false，假登录态无法存活。
        **谁要是把上面那条清理链拆了，这一行 7 天立刻变回真实的 6.5 天越权窗口。**
        （后端 `auth.py:295-303` 有同一段警示，两处互相指向，改动务必同步。）

      ⚠️ **不要再「顺手对齐」其它入口**：`sso.py:473` 与 `/register` 的下发仍是
      86400、`/demo-login` 是 14400。这四个入口目前取值不同，是**已知遗留**，
      需要老板拍板「四处统一到 7 天」还是「承认语义不同」（会话绝对过期本就不同：
      login 7d / register 24h / demo 4h）。**不要在前端或单个入口单方面改。**

      📋 评审经过（留档，便于审计）：本项曾一度被叫停、回退到 86400，理由是
      "加长 cookie 会放大死窗口"；在 A/B/D 落地、且确认 D 覆盖到
      `http_exception_handler` 这条现场路径之后，该前提不成立，遂恢复 7 天。
      撤销与恢复各上线过一次，两版均留档在
      `/opt/_backup/v1025-auth-cookie-fix-20261211/`。
   -------------------------------------------------------------------------- */
/** 清掉所有**可被 JS 清除**的登录残留（cookie + 本地身份缓存）。会话确认失效时调用。 */
export function clearAuthCookies() {
  try {
    const host = window.location.hostname
    // 与后端 set_cookie 对齐：生产是 https + Secure。Secure 不参与 cookie 身份
    // （身份只看 name/domain/path），但带上可避开个别浏览器对"安全 cookie 用非安全
    // 方式删除"的保守处理。
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    for (const name of ['hergent_auth', 'hergent_tenant', 'csrf_token', '__Host-csrf']) {
      const base = `${name}=; Max-Age=0; path=/; SameSite=lax${secure}`
      // `__Host-` 前缀按规范**禁止**带 Domain 属性（带了浏览器直接丢弃整条 Set-Cookie），
      // 所以只写不带 domain 的那一次；其余 cookie 三种作用域各写一遍，
      // 覆盖「后端当时写在 host」与「写在 .host」两种历史情况。
      if (name.startsWith('__Host-')) {
        document.cookie = base
        continue
      }
      document.cookie = base
      document.cookie = `${base}; domain=${host}`
      document.cookie = `${base}; domain=.${host}`
    }
    /* 🔴 必须同时清掉身份缓存 `hergent_v2_user`（`auth.user` 的落盘处，见本文件
       `get user()` / `set user(v)`）。不清的后果：`Shell.vue` 用
       `auth.user.display_name` 回填 `store.user.name` ⇒ 会话失效后右上角仍显示
       **上一个登录者的姓名**（QA 实测）。它不参与任何权限判定（权限只认
       `perms` / `role`，二者此时已清空），但"明明该重新登录，名字却是别人的"
       在观感上极像"登成了别人的账号"，会加重这类事故的误解。
       走 `auth.user = null` 而不是直接 `removeItem`：setter 是这条键的唯一定义处，
       将来键名改动不必再改这里（本仓反复栽在"同一条规则抄两份"）。 */
    auth.user = null
  } catch { /* 非浏览器环境 / 禁用了 cookie：忽略，后端 401 响应会兜底清 */ }
}

/** 清空本地租户上下文（localStorage + cookie） */
export function resetTenantContext() {
  auth.tenant = ''
  clearTenantCookie()
}

/** 启动自愈：已有登录态却没有 tenant_id（老会话/演示残留）→ 清掉失效的租户 cookie */
export function bootstrapTenantContext() {
  // P0-4：token 已不落 localStorage，登录态改由 hergent_auth 标记 cookie 判定
  if (auth.hasSession && !auth.tenant) clearTenantCookie()
}

/* 认证类接口的统一错误文案。
   nginx 层按 IP 限流（conf.d/hergent-ratelimit.conf）返回的是 HTML 429，不是 JSON，
   res.json() 解析失败后 data 为空对象；若直接回落成「登录失败」，用户会误以为
   密码错了。按状态码补一条可读文案。后端自身的 429（账户锁定）带 detail，优先展示。 */
function _authErrText(res, data, fallback) {
  return data.detail || data.message || (res.status === 429 ? '操作过于频繁，请稍后再试' : fallback)
}

/* 登录（复用现有后端 /api/auth/login，字段与后端 routers/auth.py 一致）

   v307：网页端必须自报家门 `X-Client: web`。
   🔴 为什么必须带：后端「登录范围」判据里，**缺头一律视为小程序**（fail-open）——
     存量小程序客户端不带这个头且已备案上线，改成"必带头"会当场切断所有存量小程序登录，
     所以只能由**随时可发版的网页端**来补。不带 ⇒ 网页端被当成小程序，
     于是「仅网页端」的账号登不进来、而「仅小程序」的账号反而能从网页端登进去。
   🔴 这条头只是**自报家门**（客户端可伪造），不是安全边界；真正的边界仍是后端模块权限。 */
export async function login(username, password) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client': 'web' },
    body: JSON.stringify({ username, password })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(_authErrText(res, data, '登录失败'))
  // P0-4：不再落 token / CSRF 到 localStorage —— 二者都由后端 Set-Cookie 下发：
  //   erp_token  httpOnly，JS 读不到（XSS 偷不走）
  //   csrf_token 非 httpOnly，写操作时由 `auth.csrf` 现读现用
  // ⚠️ 响应体里仍带 token 字段（小程序要用），网页端**故意不读**。
  auth.user = data.user || null
  if (data.tenant_id) auth.tenant = data.tenant_id   // 显式租户上下文（优先于 cookie）
  return data
}

/** 当前注册校验方式：invite（邀请码，内测）/ sms（短信）/ open（免验证）。
 *  由后端 /api/auth/register-mode 下发，前端不硬编码 —— 日后切真短信时前端零改动。 */
export async function fetchRegisterMode() {
  const fallback = { mode: 'invite', need_invite: true, need_sms: false, hint: '' }
  try {
    const res = await fetch('/api/auth/register-mode')
    if (!res.ok) return fallback
    const d = await res.json().catch(() => ({}))
    return d && d.mode ? d : fallback
  } catch (e) {
    return fallback
  }
}

export async function register(company, phone, password, { inviteCode = '', smsCode = '' } = {}) {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company, phone, password, invite_code: inviteCode, code: smsCode })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(_authErrText(res, data, '注册失败'))
  // P0-4：同 login() —— 凭证与 CSRF 均由后端 Set-Cookie 下发，前端不再落 localStorage
  auth.user = data.user || null
  if (data.tenant_id) auth.tenant = data.tenant_id
  return data
}

/** 发送短信验证码（仅 REGISTER_MODE=sms 时可用；invite 模式下后端会明确拒绝）。 */
export async function sendCode(phone) {
  const res = await fetch('/api/auth/send-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(_authErrText(res, data, '验证码发送失败'))
  return data
}

/* 修改密码（首次登录强制改密 与 设置页改密 共用）
   POST /api/auth/password，body { old_password, new_password }。
   成功后后端会置 password_changed=1，并删除该用户其它会话（保留当前会话）。 */
export async function changePassword(oldPassword, newPassword) {
  const csrf = auth.csrf   // P0-4：改从 cookie 现读（后端 Set-Cookie 下发，不再存 localStorage）
  const res = await fetch('/api/auth/password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      ...(auth.tenant ? { 'X-Tenant-Id': String(auth.tenant) } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {})
    },
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(_authErrText(res, data, '修改密码失败'))
  return data
}

export async function demoLogin() {
  const res = await fetch('/api/auth/demo-login', { method: 'POST' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(_authErrText(res, data, '演示入口暂不可用'))
  // P0-4：同 login() —— 凭证由后端 Set-Cookie 下发（demo 亦已补发 erp_token + csrf）
  auth.user = data.user || null
  auth.demo = !!data.demo
  if (data.tenant_id) auth.tenant = data.tenant_id
  return data
}

/* ============================================================
   v653：写操作失效钩子（供缓存层登记）
   ------------------------------------------------------------
   为什么放在 client 层而不是各业务模块：商品主档缓存（`api/productsCache.js`）
   必须在**任何**商品写操作后失效。写入口分散在 bulkUpsert / PUT / extra-values /
   batch-factory-price …，逐个包一层等于「漏一个就静默读到旧档案」——正是本仓
   反复吃过的「同一规则抄多份、漏抄那份出错」。在这里按 path 前缀统一拦截，
   以后新增的商品写接口**自动**被覆盖。
   用回调注册而不是 import 业务模块：避免 client ↔ modules 循环依赖。
   ============================================================ */
const _writeHooks = []
/** 登记一个「某前缀的写请求成功后」的回调。多次登记互不影响；回调异常绝不影响请求本身。 */
export function onWriteSuccess(prefix, fn) { _writeHooks.push({ prefix, fn }) }

/* 统一 api()：带 Bearer + CSRF、错误信封、超时
 *
 * 契约（统一错误信封）：
 *   后端统一返回 { success: boolean, data?, detail?, message? }。
 *   - 成功且 data 存在：return data.data（即业务载荷）。
 *   - 成功但无 data（如 DELETE / 空响应）：return 整包（兼容裸响应）。
 *   - 失败（!res.ok）：抛 Error(detail || message || 状态文案)。
 *   raw: true 时直接 return 整包（供需要读取外层 success/message 的调用方，如上传接口）。
 *
 * body 类型：
 *   - FormData：透传（不 JSON.stringify、不设 Content-Type，由浏览器补 multipart 边界）。
 *   - 其它：JSON.stringify 并设 application/json。
 *
 * silent401：
 *   后台轮询/心跳等场景不希望 401 直接踢回登录页；置 true 时仅清空 token 并 throw，
 *   不跳转。主动请求保持默认（401 即跳登录）。
 */
/** 复核当前会话是否仍然有效（401 时用于区分「偶发」与「真的掉线」） */
async function probeSession() {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8000)
    const r = await fetch('/api/auth/me', {
      // P0-4：凭证在 httpOnly cookie 里，无需手拼头；显式声明带上 cookie
      credentials: 'same-origin',
      signal: ctrl.signal
    })
    clearTimeout(timer)
    return r.ok
  } catch { return false }
}

export async function api(path, opts = {}) {
  const { method = 'GET', body, timeout = 20000, raw = false, silent401 = false } = opts
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  const csrf = auth.csrf   // P0-4：改从 cookie 现读
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  try {
    const headers = {
      ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      // 显式租户上下文：优先级高于后端的 hergent_tenant cookie，避免残留 cookie 锁死请求
      ...(auth.tenant ? { 'X-Tenant-Id': String(auth.tenant) } : {}),
      ...(csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {})
    }
    if (!isForm) headers['Content-Type'] = 'application/json'
    const res = await fetch(path, {
      method,
      headers,
      // P0-4：显式声明携带同源 cookie —— 会话凭证（erp_token）走的就是它。
      // 同源下这本来就是默认值，写明是防后人误加 `credentials:'omit'` 把登录态静默掐掉。
      credentials: 'same-origin',
      body: body !== undefined ? (isForm ? body : JSON.stringify(body)) : undefined,
      signal: ctrl.signal
    })
    if (res.status === 401) {
      // 401 不再「一票否决」。旧逻辑只要任一请求返回 401 就立刻清 token + 整页踢回登录页，
      // 首屏并发 6~9 个请求时，只要有一个偶发 401（后端同时支持 cookie erp_token 与
      // Authorization 头，两者短暂不一致即会触发），用户就被弹回登录页，表现为
      // 「反复登录又回到登录页」。改为：先用 /api/auth/me 复核会话是否真的失效，
      // 仍有效则只让本次请求失败，不毁掉会话。
      if (!opts._authRechecked) {
        const alive = await probeSession()
        if (alive) {
          const e = new Error('请求未授权 (401)')
          e.status = 401
          throw e
        }
        return api(path, { ...opts, _authRechecked: true })
      }
      auth.token = ''
      auth.tenant = ''
      /* v1025：**会话真的失效了** —— 必须把登录标记 cookie 也清掉，否则
         `auth.hasSession` 仍为 true，路由守卫（router/index.js）会把刚跳到的
         `#/login` 立刻踢回首页，形成"永远回不到登录页"的死循环，
         而首页在权限未知时 fail-open ⇒ 显示全部菜单（P0 越权展示）。
         ⚠️ 位置：必须在改 hash 之前 —— 同一次事件循环内先让 hasSession 变 false，
            守卫重新求值时才不会把人弹回去。 */
      clearAuthCookies()
      if (!silent401 && !window.location.hash.startsWith('#/login')) window.location.hash = '#/login'
      /* v1025：把「会话已确认失效」这件事显式标在错误上。
         🔴 为什么不能只靠 `status === 401` 区分：上面 `probeSession()` 返回 true 的
            分支（本文件 `if (alive)` 那段，偶发 401 保护）**同样**抛 `status = 401` 的错误 —— 它的语义
            恰恰相反：「复核后会话仍然有效，只是本次请求失败」。若上层按 `status === 401`
            收紧，就会把**健康会话**也清掉，正是那个保护要防的事。
            所以用一个独立的布尔量 `sessionExpired` 表达"复核确认已死"，
            上层（`store.loadPerms()`）只认它。`status` 仍保留 401（语义上确实如此）。 */
      const err401 = new Error('登录已过期，请重新登录')
      err401.status = 401
      err401.sessionExpired = true
      throw err401
    }
    const data = await res.json().catch(() => ({}))
    if (res.status === 403 && data.error_code === 'TENANT_FORBIDDEN' && !opts._tenantRetried) {
      // 租户上下文（本地 tenant_id 或残留 cookie）对当前登录账号无效 → 清空后重试一次，
      // 让后端回落到「按 token 推导用户所属租户」，用户无需手动清 cookie/重登即可恢复。
      resetTenantContext()
      return api(path, { ...opts, _tenantRetried: true })
    }
    if (!res.ok) {
      // 后端错误信封字段不统一：部分端点用 detail/message，部分用 error；
      // 任一有值都优先展示，避免降级成「请求失败 (N)」丢失可读信息。
      // 同时把 HTTP 状态与原始响应体挂到 Error 上，供上层按状态码精确处理
      // （如 409 冲突可读取 payload.conflicts 明细）。
      const err = new Error(data.detail || data.message || data.error || `请求失败 (${res.status})`)
      err.status = res.status
      err.payload = data
      throw err
    }
    /* v653：写操作成功 ⇒ 通知缓存层失效。只在**真的成功**后才触发（上面 !res.ok 已抛）。
       ⚠️ 用独立 try 包住：钩子里的异常绝不能让一次成功的写请求变成失败
          （否则「保存成功但界面报错」= 用户会重试，造成重复写入）。 */
    if (method !== 'GET' && _writeHooks.length) {
      for (const h of _writeHooks) {
        if (path.startsWith(h.prefix)) { try { h.fn(path) } catch (e) { /* 缓存失效失败不影响业务 */ } }
      }
    }
    return raw ? data : (data.data !== undefined ? data.data : data)
  } catch (e) {
    /* v196：把「到点 abort」转成**可读、可判定**的错误。
       fetch 在 signal abort 时抛的是 DOMException(name='AbortError')，message 为英文
       （"signal is aborted without reason" / "The user aborted a request."）——
       既无「超时」也无 timeout/network/fetch 字样 ⇒ 上层任何按文案分类的兜底逻辑
       都会把它归成「网络或服务器异常」，用户看到一条与真实原因（超时）无关的提示
       （v194b 真机实测即此形态；改单保存 140 秒撞 20 秒超时就是这样报出来的）。
       统一在此转换，全站受益。⚠️ 只改失败路径，成功路径与既有 401/403 分支一字不动。 */
    if (e && e.name === 'AbortError') {
      const err = new Error(`请求超时（${Math.round(timeout / 1000)} 秒未响应）`)
      err.name = 'TimeoutError'
      err.timeout = true
      err.status = 0
      throw err
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/* 🔴 二进制下载专用（v408 P1-8 附件下载）—— **不能**用 `api()`：
     · `api()` 一律 `res.json()` ⇒ 拿到的是空对象，文件根本取不回来；
     · 也不能 `<a href="...">` 直接跳：P0-4 起凭证在 httpOnly cookie（跳转确实会带上），
       但链接跳转**拿不到响应码与后端 detail**，失败只会表现成"下载了半个文件/没反应"，
       排查成本极高。仍必须 fetch → blob → objectURL。
   所以必须自己 fetch 成 blob 再触发下载。放在**本文件**是因为只有这里知道鉴权头怎么拼 ——
   放到页面里再拼一份就是第二个真相来源（token 头一改就漂移）。
   返回 `Blob`；失败抛 `Error`（带 `status`），错误文案优先用后端的 detail。
   v456：不再只限 GET —— 支持 `{ method, body }`，供副驾朗读 `/api/ai/tts`（POST 长文本）
   复用同一套鉴权头 / 超时 / 错误文案逻辑；`GET` 默认值下原有调用方行为完全不变。 */
export async function apiBlob(path, { timeout = 60000, method = 'GET', body = null } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(path, {
      method,
      headers: {
        ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
        // 与 api() 同一条纪律：显式租户头优先级高于后端 cookie，避免残留 cookie 锁死
        ...(auth.tenant ? { 'X-Tenant-Id': String(auth.tenant) } : {}),
        // v456：新增 POST + JSON body 支持（副驾朗读 /api/ai/tts 要 POST 长文本；
        // 长文本不放 URL —— 会被 access log 记录且受 URL 长度限制）。GET 调用方行为不变。
        ...(body != null ? { 'Content-Type': 'application/json' } : {})
      },
      body: body != null ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',   // P0-4：凭证在 httpOnly cookie，靠它带上去
      signal: ctrl.signal
    })
    if (!res.ok) {
      let msg = `下载失败 (${res.status})`
      try {
        const d = await res.json()
        if (d && (d.detail || d.message || d.error)) msg = d.detail || d.message || d.error
      } catch { /* 非 JSON（如 nginx 的 HTML 错误页）⇒ 沿用状态文案 */ }
      const e = new Error(msg)
      e.status = res.status
      throw e
    }
    return await res.blob()
  } catch (e) {
    if (e && e.name === 'AbortError') {
      const err = new Error(`下载超时（${Math.round(timeout / 1000)} 秒未响应）`)
      err.name = 'TimeoutError'
      err.timeout = true
      err.status = 0
      throw err
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/* ============================================================
   Hermes 通道 —— 一律经**本仓后端代理** `/api/ai/copilot/chat`
   （后端再直连 127.0.0.1:18765；网关凭据只存在于服务端 .env）
   AI 能力 100% 由 Hermes 提供，前端不实现任何 AI 逻辑
   🔴 v281（2026-09-26）：原先前端还持有网关 Key（`hermesKey`/`hermes_v2_key`）并把
      `/hermes/*` 当作直连通道 —— 因该路径「对公网无鉴权且带 terminal/file 工具集」
      已被封堵；Key 与直连路径一并撤除，前端不再持有任何网关凭据。
   ============================================================ */

/* Hermes 流式超时分级（P1-v413）：普通对话 3 分钟；长任务（对账/复盘/报表等
   工具循环）10 分钟（原 5 分钟，实测大额跨文件对账常跑满被掐断）。
   仅作安全上限——用户点「停止」可随时中止；WorkBuddy 对生成本身不设墙钟上限，
   本值只是兜底防止后端静默死亡时前端卡在「生成中」。 */
export const CHAT_TIMEOUT_NORMAL = 180000
export const CHAT_TIMEOUT_LONG = 600000

/* 🔴 v309（2026-09-28）外部中止信号支持 —— 让「停止生成」成为可能。
   对齐 WorkBuddy 的做法（其 SendButton 是 `handleClick = loading ? onCancel : onSend`，
   停止真正落地靠三件事：① 取消 SSE reader ② `abortController.abort()` 掐断 fetch
   ③ 再向服务端发一条 DELETE 拆除服务端那次运行）。我们只有 ①② 这一条路
   （后端是同步直通代理，浏览器 abort 会让 Starlette 关闭上游生成器并 `resp.close()`），
   所以**中止信号必须真的传到 fetch**，否则按钮是个摆设。
   ⚠️ 与内部超时共用 AbortController：两者都表现为 `AbortError` ⇒ 调用方无法区分
   「我等了 3 分钟没动静」和「我自己按的停止」。这里主动区分：**外部信号触发的**中止
   抛 `StoppedError`（带 `stopped=true`），内部超时仍抛原生 `AbortError`。 */
function _abortError() {
  const e = new Error('已停止生成')
  e.name = 'StoppedError'
  e.stopped = true
  return e
}

/** 合并两个 AbortSignal（优先 `AbortSignal.any`；老浏览器回退成手工转发，绝不静默丢弃外部信号） */
function _mergeSignal(external, internal) {
  if (!external) return internal
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([external, internal])
  }
  if (external.aborted) return external   // 已中止 ⇒ 直接用它（fetch 会立刻抛 AbortError）
  external.addEventListener('abort', () => internal.abort(), { once: true })
  return internal
}

export async function hermesChat(messages, { onDelta, onTool, onReasoning, model, system, roleId, timeout = 300000, signal } = {}) {
  const ctrl = new AbortController()
  // 长任务（复杂对账/报表）会让 Hermes 工具循环跑数分钟；120s 硬杀会中途断流
  // 并误报离线（P0 评审炸弹 #4）。放宽到 5 分钟，由调用方按需覆盖。
  const timer = setTimeout(() => ctrl.abort(), timeout)
  // 外部 signal（用户点「停止」）与内部超时 signal 合并后交给 fetch；
  // 谁先 abort 都掐断请求，但抛出的错误类型按下方 catch 区分。
  const sig = _mergeSignal(signal, ctrl.signal)
  try {
    // 🔴 v319（L2）：`system` 改为**独立字段**上送，不再拼进 `messages[0]`。
    //   为什么必须拆开：后端要按 `role_id` 用**服务端角色定义**拼装人格与能力边界；
    //   若 system 混在 messages 里，后端只能整包透传 ⇒ 角色边界仍由前端说了算。
    const finalMessages = messages
    // 🔴 v281（2026-09-26）**只走本仓后端代理**，直连通道已整条撤除。
    //   原先后备有两条"保险"，都已删除：
    //   ① 「无 chat 权限账号自动退回 `/hermes/`」——那条路径是 nginx 上**对公网零鉴权直通生产
    //      网关**（带 terminal/file 工具集，实测外网零凭据可执行命令）⇒ 已封堵，退回也没有意义；
    //   ② 「localStorage.hergent_copilot_proxy='0' 紧急回滚」——应急开关改由**后端环境变量**承担，
    //      用户侧不再持有能绕过后端 `ai_mode` 权威判定的开关。
    //   密钥不再经前端：网关凭据只存在于服务端（.env），后端经 127.0.0.1 直连网关。
    const payload = { model: model || 'hermes-agent', messages: finalMessages, stream: true }
    if (system) payload.system = system
    // v319（L2）：角色 id 上送 ⇒ 后端按角色裁决能力（技能包 / 数据范围 / 权限档）。
    //   不传（老客户端）后端逐字沿用旧行为，所以这里是纯 additive。
    if (roleId) payload.role_id = roleId
    const proxyHdrs = { 'Content-Type': 'application/json' }
    // P0-4：改走 cookie 凭证后，**POST 必须带 CSRF**（server.py 的 CSRF 中间件只对 Bearer
    //   放行；cookie 模式缺 X-CSRF-Token 一律 403 CSRF_REQUIRED）。
    //   🔴 漏这一条 = 整个 AI 对话直接瘫痪，且报的是 **403 不是 401**，很容易误判成权限问题。
    const _csrf = auth.csrf
    if (_csrf) proxyHdrs['X-CSRF-Token'] = _csrf
    const post = (url, hdrs) => fetch(url, {
      method: 'POST', headers: hdrs, body: JSON.stringify(payload), signal: sig,
      credentials: 'same-origin'   // P0-4：带上 erp_token cookie
    })
    const res = await post('/api/ai/copilot/chat', proxyHdrs)
    if (!res.ok) {
      const e = await res.json().catch(() => ({}))
      // 把 HTTP 状态码前置到 message，便于上层区分「鉴权失败(401/403)」「服务不可用(502/503/504)」「临时错误」
      throw new Error(`[HTTP ${res.status}] ` + (e.detail || e.message || 'AI 服务错误'))
    }
    if (!onDelta) {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let full = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        full += decoder.decode(value, { stream: true })
      }
      return full
    }
    // SSE 流式解析
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    let full = ''
    let pendingEvent = ''   // 跟踪上一行的 event: 类型（OpenAI Responses 风格）
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const line of lines) {
        const t = line.trim()
        if (t.startsWith('event:')) { pendingEvent = t.slice(6).trim(); continue }
        if (!t.startsWith('data:')) continue
        const payload = t.slice(5).trim()
        if (payload === '[DONE]') continue
        try {
          const j = JSON.parse(payload)
          // 文本增量（Chat Completions 格式，既有链路，保持不变）
          const delta = j.choices?.[0]?.delta?.content || ''
          if (delta) { full += delta; onDelta && onDelta(delta, full) }
          // 推理流（DeepSeek 的 `reasoning_content`）：模型在吐答案前先流式输出思考。
          // 🔴 2026-09-25 实测：模型侧**确实在流**（直连 api.deepseek.com 能看到逐字
          //    reasoning_content），但 **Hermes 目前没有把它转发到对客户端的 SSE**
          //    （其 `_thinking` 事件只是把助手正文回传、用于子智能体转播，不是推理流）。
          //    故此处按协议备好解析：**Hermes 一旦转发即自动生效**，无需再改前端。
          const rdel = j.choices?.[0]?.delta?.reasoning_content || ''
          if (rdel) { onReasoning && onReasoning(rdel) }
          // 工具调用生命周期（OpenAI Responses 风格 event:）
          if (onTool && pendingEvent === 'response.output_item.added') {
            const item = j.item
            if (item && item.type === 'function_call') {
              if (item.status === 'in_progress')
                onTool({ phase: 'start', name: item.name || '', args: item.arguments || '' })
              else if (item.status === 'completed')
                onTool({ phase: 'done', name: item.name || '' })
            } else if (item && item.type === 'function_call_output') {
              onTool({ phase: 'result', name: item.name || '', result: item.output || '' })
            }
          } else if (onTool && pendingEvent === 'response.output_item.done') {
            const item = j.item
            if (item && item.type === 'function_call' && item.status === 'completed')
              onTool({ phase: 'done', name: item.name || '' })
          } else if (onTool && pendingEvent === 'hermes.tool.progress') {
            // 🔴 Hermes **原生**工具进度事件。实测事件名就是 `hermes.tool.progress`，
            //   payload = {tool, emoji, label, toolCallId, status:'running'|'completed'}。
            //   此前这里只认 OpenAI Responses 风格的 `response.output_item.added` ⇒ **事件名对不上**，
            //   实测一轮「查库存」对话里 14 个过程事件被**全部丢弃**，老板在 26 秒里只看到
            //   三个跳动的点（2026-09-25 定位并修复）。
            if (j && j.tool) {
              onTool({
                phase: j.status === 'completed' ? 'done' : 'start',
                id: j.toolCallId || '',
                name: j.tool,
                emoji: j.emoji || '',
                label: j.label || '',
              })
            }
          }
        } catch { /* 忽略不完整行 */ }
        pendingEvent = ''   // 一条 data 消费后清空，避免误用到下一帧
      }
    }
    return full
  } catch (e) {
    // 外部信号（用户点「停止」/ 按 Esc）导致的中止 —— 与内部超时区分开，
    // 否则调用方会把「我自己按的停止」显示成「回答生成超时」。
    if (e && e.name === 'AbortError' && signal && signal.aborted) throw _abortError()
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/* 🔴 v281（2026-09-26）`hermesRequest(path)` 已**删除**。
   它用于向 `/hermes/*` 发非流式请求（唯一调用点是设置页的「测试连接」）。
   该路径已被封堵（对公网无鉴权直通生产网关），且前端不再持有网关 Key；
   设置页的测试改为直接打后端真实链路（`/api/ai/skills`）。 */

/* ============================================================
   表格全量计算已上移至服务端（方案 A）：
   Hermes 通过 spreadsheet MCP server（/opt/hergent-mcp-spreadsheet）直接调用
   后端 _run_query 对【整张表】精确计算。前端只把上传文件的 file_id 以软提示形式
   透传给 Hermes，由它自行规划参数并调用 spreadsheet_summary / spreadsheet_query
   工具，避免前端替模型做脆弱的意图推断与参数猜测，也避免预览被截断导致瞎算。
   前端不再实现任何表格计算逻辑（见 CopilotDrawer.spreadsheetSoftHint）。
   ============================================================ */

