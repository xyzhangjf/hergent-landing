#!/usr/bin/env node
/**
 * 诚实空态文案契约（计划卡 A-5）
 *
 * ── 这一条要钉住的是什么 ────────────────────────────────────────────────
 * 全站有一批「诚实空态」页：后端**根本没有**对应的数据表，页面必须把话说到位 ——
 *   ① 「本功能尚未启用」（先给结论，别让人以为数据丢了）
 *   ② 缺什么（哪个模块、为什么没有数据）
 *   ③ 不是故障（明确排除「加载失败 / 权限问题」）
 * 三条缺一条，页面就从「诚实」退化成「敷衍」；少一个模块名，正文直接变成
 * 「系统里还没有「」这块业务的数据」—— 书名号里是空的，是**文案 bug**，不是留白。
 *
 * ── 为什么用静态判据而不是只靠人看 ──────────────────────────────────────
 * 空态页的文案是**纯静态字符串**，改坏不会报错、构建照样过、接口也不受影响。
 * 唯一的暴露路径是有人正好点开那一页 ⇒ 这正是「测不出来」的典型形态。
 * 所以这里把「三要素 + 参数非空 + 路由带 title」全部收成源码判据。
 *
 * ── 实测口径（2026-12-06 真机逐页核对，Playwright 实渲染）──────────────
 * 全站落在本范畴的路由 **20 条**，不是计划文档写的 22 条：
 *   · 16 条挂 `MktPlaceholder`（/mkt/*）—— 侧栏可见 15 条
 *   · 4 条直挂 `ReportUnavailable`（/reports/{presale-goods,presale-orders,material-data,material-usage}）
 *     —— 侧栏全可见
 *   · `Placeholder.vue` 挂 **0 条**（`PLACEHOLDER_PAGES` 已全数落真身、数组为空）
 * 差的那 2 条是 `/reports/stock-upload`「库存上报分析」与 `/reports/personal`「个性化报表」：
 * v855 按 §4.5 决议 5 **已下线**（不是「隐藏但可直达」）—— 路由已删、NAV 已撤，
 * 深链由 `bizCaliber.empty_reports_offline` 名单拦截、回落 /workbench 并带中文 denied。
 * 真机验证：手敲 `#/reports/stock-upload` 落在 `#/workbench`，**渲染不出空态页**。
 * ⇒ 它们是「已下线」，不是「隐藏路由」；本契约按实际口径断言，不迁就文档旧数。
 *
 * ── 与既有契约的分工（别重复、别打架）─────────────────────────────────
 * · `tests/copy-redundancy.guard.mjs` 的 C1 钉死 `ReportUnavailable.vue` 的尾句
 *   「这块业务有数据后，这里会自动出数。」—— 本契约只**校验它在位**，不改它。
 * · `tests/offline-reports.contract.mjs` 钉死两条下线入口的四层清理（PAGE_RULES /
 *   REPORT_PAGES / NAV / 路由守卫）—— 本契约只校验「文案与清单」，不重复那四层。
 *
 * 用法：node tests/empty-state-copy.contract.mjs
 * 退出码：有失败 1，全过 0。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const REPORT_UNAVAILABLE = path.join(SRC, 'components/ReportUnavailable.vue')
const MKT_PLACEHOLDER = path.join(SRC, 'pages/reports/MktPlaceholder.vue')
const PLACEHOLDER = path.join(SRC, 'pages/Placeholder.vue')
const ROUTER = path.join(SRC, 'router/index.js')
const PAGES = path.join(SRC, 'constants/pages.js')
const SHELL = path.join(SRC, 'components/Shell.vue')

let pass = 0
let fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : '')) }
}
const read = (p) => fs.readFileSync(p, 'utf8')

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (/\.(js|vue)$/.test(e.name)) acc.push(p)
  }
  return acc
}

/** 抹掉 JS 注释（保留字符串字面量），与 offline-reports 契约同一实现。
 *  目的：注释里提到旧文案（例如「原话偏乐观」）不该被当成现文案判绿或判红。 */
function stripComments(s) {
  let out = ''
  let mode = 'code'
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    const d = s[i + 1] || ''
    if (mode === 'code') {
      if (c === '/' && d === '*') { mode = 'block'; i++; continue }
      if (c === '/' && d === '/') { mode = 'line'; i++; continue }
      if (c === '"' || c === "'" || c === '`') { mode = 'str'; quote = c; out += c; continue }
      out += c
    } else if (mode === 'block') {
      if (c === '*' && d === '/') { mode = 'code'; i++ }
    } else if (mode === 'line') {
      if (c === '\n') { mode = 'code'; out += '\n' }
    } else if (mode === 'str') {
      if (c === '\\') { out += c + d; i++; continue }
      if (c === quote) mode = 'code'
      out += c
    }
  }
  return out
}

/* ── 路由解析 ────────────────────────────────────────────────────────────────
   router/index.js 是普通 JS，但 import 了 .vue ⇒ node 直接 import 会炸。
   故按源码文本解析：只认 `path: 'x', component: Y` 这一种写法（全仓统一）。
   `title` 允许落在下一行（wh/stocktake-full 那种多行条目），
   但必须在**下一条 route 之前** —— 否则会把别人的 title 认成自己的。 */
const ROUTE_RE = /path:\s*['"]([^'"]+)['"]\s*,\s*component:\s*([A-Za-z0-9_]+)/g

function routesOf(routerSrc) {
  const clean = stripComments(routerSrc)
  const list = []
  let m
  ROUTE_RE.lastIndex = 0
  while ((m = ROUTE_RE.exec(clean)) !== null) {
    const from = m.index + m[0].length
    const tail = clean.slice(from, from + 400)
    const nextPathAt = tail.indexOf('path:')
    const scope = nextPathAt >= 0 ? tail.slice(0, nextPathAt) : tail
    const tm = scope.match(/title:\s*['"]([^'"]*)['"]/)
    list.push({ path: m[1], component: m[2], title: tm ? tm[1] : null, at: m.index })
  }
  return list
}

/* ── `<ReportUnavailable ... />` 调用的属性解析 ─────────────────────────────
   属性名归一化：`moduleName` / `:module-name` / `:moduleName` 一律成 `module-name`，
   值保留原文（绑定表达式原样保留，空串表达式 `''` 会被判成空）。 */
function normalizeAttr(name) {
  return name.replace(/^:/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}
function reportUnavailableCalls(src) {
  const calls = []
  const re = /<ReportUnavailable\b([\s\S]*?)\/>/g
  let m
  while ((m = re.exec(src)) !== null) {
    const attrs = {}
    const attrRe = /([:\w-]+)\s*=\s*"([^"]*)"/g
    let a
    while ((a = attrRe.exec(m[1])) !== null) attrs[normalizeAttr(a[1])] = a[2]
    calls.push(attrs)
  }
  return calls
}
/** 绑定表达式是否「等于空串」：`''` / `""` / `\`\`` / 纯空白字面量。 */
function isEmptyExpr(v) {
  if (v === undefined || v === null) return true
  const t = String(v).trim()
  if (t === '') return true
  return /^(['"`])\s*\1$/.test(t)
}

/* ── PLACEHOLDER_PAGES 是否还有条目 ────────────────────────────────────────
   `Placeholder.vue` 是另一套空态文案（「能力正在建设中」），**不含**本契约的三要素。
   它当前挂 0 条路由（占位表已清空）⇒ 不在本卡清单内。
   但一旦有人往表里加回一条，那些页就会以「不是诚实空态」的形态上线 ——
   所以这里留一道联动判据：表非空 ⇒ Placeholder.vue 必须补齐三要素。 */
function placeholderEntries(pagesSrc) {
  const clean = stripComments(pagesSrc)
  const a = clean.indexOf('export const PLACEHOLDER_PAGES = [')
  if (a < 0) return null
  const b = clean.indexOf('\n]', a)
  if (b < 0) return null
  const block = clean.slice(a, b)
  return [...block.matchAll(/\{\s*path:\s*['"][^'"]+['"]/g)].length
}

/* ══════════════════════════════════════════════════════════════════════════
   判据本体（抽成纯函数：坏样本自证复用它，保证「加回一行」真能被抓到）
   ══════════════════════════════════════════════════════════════════════════ */
const THREE_ELEMENT_HEADING = '本功能尚未启用'
const THREE_ELEMENT_MAIN = '系统里还没有「<b>{{ moduleName }}</b>」这块业务的数据。这不是加载失败，也不是权限问题。'
const THREE_ELEMENT_NOTE = '这块业务有数据后，这里会自动出数。'

const MKT_ROUTE_COUNT = 16 // 挂 MktPlaceholder 的路由数（真机核过：/mkt/* 16 条）
const EMPTY_STATE_ROUTE_COUNT = 20 // 16 + 4；文档旧口径 22 已因两条下线失效
const REPORT_EMPTY_STATE_PATHS = [
  'reports/presale-goods',
  'reports/presale-orders',
  'reports/material-data',
  'reports/material-usage',
]

function checkCopy({ reportUnavailable, mktPlaceholder, placeholder, router, pages, shell }) {
  const reasons = []
  const ru = stripComments(reportUnavailable)
  const mk = stripComments(mktPlaceholder)
  const ph = stripComments(placeholder)

  /* ① 组件三要素 —— 结论 / 缺什么 / 不是故障，三者都在同一个正文块里 */
  if (!/<span class="ua-tag">未启用<\/span>/.test(ru)) reasons.push('① 缺「未启用」标记')
  if (!ru.includes(THREE_ELEMENT_HEADING)) reasons.push('① 缺「本功能尚未启用」')
  if (!ru.includes(THREE_ELEMENT_MAIN)) reasons.push('① 缺「系统里还没有「…」这块业务的数据。这不是加载失败，也不是权限问题。」')
  if (!/\{\{\s*detail\s*\}\}/.test(ru)) reasons.push('② 缺 detail 槽（「缺什么」没处落）')
  /* 尾句被 copy-redundancy.guard C1 钉死 ⇒ 这里只校验在位，不改它 */
  if (!ru.includes(THREE_ELEMENT_NOTE)) reasons.push('尾句被改动（C1 判据会红）')

  /* ② 组件默认值 —— 空串默认值是「书名号里空着」的根因，必须保持可判 */
  for (const p of ['title', 'subtitle', 'moduleName', 'detail']) {
    if (!new RegExp(p + ":\\s*\\{\\s*type:\\s*String,\\s*default:\\s*''\\s*\\}").test(ru)) {
      reasons.push('② 组件 props 缺省值不是空串：' + p)
    }
  }

  /* ③ MktPlaceholder：title 必须是 computed + 有兜底（v1009 串页名事故的根因） */
  if (!/const title = computed\(/.test(mk)) reasons.push('③ MktPlaceholder 的 title 不是 computed（会串页名）')
  if (!/useRoute\(\)/.test(mk)) reasons.push('③ MktPlaceholder 未读 useRoute')
  if (!/route\.meta\.title\) \|\| '市场营销模块'/.test(mk)) reasons.push('③ MktPlaceholder 的 title 无兜底')
  if (!/module-name="title"/.test(mk)) reasons.push('③ MktPlaceholder 未把 title 传给 moduleName')

  /* ④ 路由层：挂 MktPlaceholder 的每条都必须有非空 meta.title */
  const routes = routesOf(router)
  const mktRoutes = routes.filter((r) => r.component === 'MktPlaceholder')
  const noTitle = mktRoutes.filter((r) => !r.title || !r.title.trim())
  if (noTitle.length) reasons.push('④ 有 MktPlaceholder 路由缺 meta.title：' + noTitle.map((r) => r.path).join(','))
  if (mktRoutes.length !== MKT_ROUTE_COUNT) {
    reasons.push('④ 挂 MktPlaceholder 的路由数应为 ' + MKT_ROUTE_COUNT + '，实际 ' + mktRoutes.length)
  }
  const phRoutes = routes.filter((r) => r.component === 'Placeholder')
  const entries = placeholderEntries(pages)
  if (entries === null) reasons.push('④ 解析不到 PLACEHOLDER_PAGES')
  else if (entries !== phRoutes.length) {
    reasons.push('④ PLACEHOLDER_PAGES 条目数(' + entries + ') 与 Placeholder 路由数(' + phRoutes.length + ') 不一致')
  }
  const total = mktRoutes.length + REPORT_EMPTY_STATE_PATHS.filter((p) => routes.some((r) => r.path === p)).length
  if (total !== EMPTY_STATE_ROUTE_COUNT) {
    reasons.push('④ 诚实空态路由数应为 ' + EMPTY_STATE_ROUTE_COUNT + '，实际 ' + total)
  }

  /* ⑤ 4 条直挂 ReportUnavailable 的报表路由：路由在、title 在、组件不被占位页顶掉 */
  for (const p of REPORT_EMPTY_STATE_PATHS) {
    const r = routes.find((x) => x.path === p)
    if (!r) { reasons.push('⑤ 路由缺失：' + p); continue }
    if (!r.title || !r.title.trim()) reasons.push('⑤ 路由缺 meta.title：' + p)
    if (r.component === 'Placeholder' || r.component === 'MktPlaceholder') {
      reasons.push('⑤ 真报表页被占位组件顶掉：' + p)
    }
  }

  /* ⑥ 3 条「入口撤」的处理口径 —— 1 条门禁保留（深链可达），2 条已下线（深链拦截） */
  const srcRebate = routes.find((r) => r.path === 'mkt/supplier-rebate-calc')
  if (!srcRebate) reasons.push('⑥ mkt/supplier-rebate-calc 路由被删（深链会 404）')
  else if (!srcRebate.title) reasons.push('⑥ mkt/supplier-rebate-calc 缺 meta.title')
  if (!/^\s*'\/mkt\/supplier-rebate-calc'\s*:\s*\{/m.test(pages)) {
    reasons.push('⑥ pages.js 里 /mkt/supplier-rebate-calc 的登记被删（等于给所有人放宽门禁）')
  }
  if (!/入口已撤/.test(pages)) reasons.push('⑥ pages.js 缺「入口已撤 / 门禁保留」说明')
  if (/path: '\/mkt\/supplier-rebate-calc'/.test(shell)) reasons.push('⑥ 侧栏又把 supplier-rebate-calc 挂回去了')

  for (const p of ['reports/stock-upload', 'reports/personal']) {
    if (routes.some((r) => r.path === p)) reasons.push('⑥ 已下线页被加回路由：' + p)
  }
  if (!/已下线/.test(pages)) reasons.push('⑥ pages.js 缺「已下线」说明')
  if (!/isOfflineReport\(to\.path\)/.test(router)) reasons.push('⑥ 路由守卫未拦已下线深链（假下线）')

  /* ⑦ 全站不得出现空的 moduleName / title 字面量调用 */
  for (const file of walk(SRC)) {
    if (!/ReportUnavailable/.test(read(file))) continue
    const rel = path.relative(ROOT, file)
    for (const attrs of reportUnavailableCalls(read(file))) {
      if (isEmptyExpr(attrs['module-name'])) reasons.push('⑦ moduleName 为空：' + rel)
      if (isEmptyExpr(attrs.title)) reasons.push('⑦ title 为空：' + rel)
      if (isEmptyExpr(attrs.detail)) reasons.push('⑦ detail 为空（「缺什么」少一句）：' + rel)
      /* `:module-name="title"` 的兜底由 ③ 保证；这里只拦「绑到会变空的东西上」 */
      if (attrs['module-name'] && /^[A-Za-z_$][\w$]*$/.test(attrs['module-name'].trim())) {
        const ident = attrs['module-name'].trim()
        if (ident === 'title' && !/const title = computed\(/.test(stripComments(read(file)))) {
          reasons.push('⑦ moduleName 绑到非常量化的 title：' + rel)
        }
      }
    }
  }

  /* ⑧ 占位骨架联动：占位表非空 ⇒ Placeholder.vue 必须补齐三要素 */
  if (entries && entries > 0) {
    if (!ph.includes(THREE_ELEMENT_HEADING)) reasons.push('⑧ 占位表非空但 Placeholder.vue 缺「本功能尚未启用」')
    if (!/不是故障|不是加载失败/.test(ph)) reasons.push('⑧ 占位表非空但 Placeholder.vue 缺「不是故障」')
  }

  return { ok: reasons.length === 0, reasons, routes, mktRoutes, total }
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('══ 诚实空态文案契约（计划卡 A-5）══')

const reportUnavailable = read(REPORT_UNAVAILABLE)
const mktPlaceholder = read(MKT_PLACEHOLDER)
const placeholder = read(PLACEHOLDER)
const router = read(ROUTER)
const pages = read(PAGES)
const shell = read(SHELL)

const chk = checkCopy({ reportUnavailable, mktPlaceholder, placeholder, router, pages, shell })
ok(chk.ok, '静态判据：三要素齐备 / 参数非空 / 路由带 title / 入口撤的三条口径正确', chk.reasons)

console.log('\n── ① 组件三要素（ReportUnavailable）──')
const ruClean = stripComments(reportUnavailable)
ok(/<span class="ua-tag">未启用<\/span>/.test(ruClean), '① 页头有「未启用」标记')
ok(ruClean.includes(THREE_ELEMENT_HEADING), '① h3 =「本功能尚未启用」')
ok(ruClean.includes(THREE_ELEMENT_MAIN), '① 正文点名模块 + 明确「不是加载失败，也不是权限问题」')
ok(/\{\{\s*detail\s*\}\}/.test(ruClean), '② detail 槽在位（每页可写清「缺什么」）')
ok(ruClean.includes(THREE_ELEMENT_NOTE), '尾句「这块业务有数据后，这里会自动出数。」未被改动（C1 判据）')

console.log('\n── ② MktPlaceholder：title 必须 computed（v1009 串页名事故）──')
const mkClean = stripComments(mktPlaceholder)
ok(/const title = computed\(/.test(mkClean), 'title 是 computed')
ok(/route\.meta\.title\) \|\| '市场营销模块'/.test(mkClean), 'title 有兜底，不会渲染成空模块名')
ok(/module-name="title"/.test(mkClean), 'moduleName 跟着 title 走')

console.log('\n── ③ 路由清单（实测 20 条 = 16 + 4，不是文档旧口径 22）──')
ok(chk.mktRoutes.length === MKT_ROUTE_COUNT, '挂 MktPlaceholder 的路由 ' + MKT_ROUTE_COUNT + ' 条', chk.mktRoutes.length)
ok(chk.mktRoutes.every((r) => r.title && r.title.trim()), '每条 MktPlaceholder 路由都有非空 meta.title')
ok(chk.total === EMPTY_STATE_ROUTE_COUNT, '诚实空态路由合计 ' + EMPTY_STATE_ROUTE_COUNT + ' 条', chk.total)
for (const p of REPORT_EMPTY_STATE_PATHS) {
  const r = chk.routes.find((x) => x.path === p)
  ok(!!r && !!r.title && r.component !== 'Placeholder' && r.component !== 'MktPlaceholder',
    '真报表空态路由在位：' + p, r)
}
const phCount = chk.routes.filter((r) => r.component === 'Placeholder').length
ok(phCount === 0, 'Placeholder.vue 当前挂 0 条路由（占位表已清空）', phCount)

console.log('\n── ④ 三条「入口撤」的登记与注释 ──')
ok(!!chk.routes.find((r) => r.path === 'mkt/supplier-rebate-calc'), 'mkt/supplier-rebate-calc 路由保留（深链不 404）')
ok(/^\s*'\/mkt\/supplier-rebate-calc'\s*:\s*\{/m.test(pages), 'pages.js 登记保留（门禁不放宽）')
ok(/入口已撤/.test(pages), 'pages.js 有「入口已撤、门禁保留」注释')
ok(!/path: '\/mkt\/supplier-rebate-calc'/.test(shell), '侧栏确实没有该入口')
ok(/已下线/.test(pages), 'pages.js 说明「库存上报分析 / 个性化报表」已下线')
ok(!chk.routes.some((r) => r.path === 'reports/stock-upload' || r.path === 'reports/personal'),
  '两条下线页没有路由（不是「隐藏但可直达」）')
ok(/isOfflineReport\(to\.path\)/.test(router), '深链由 bizCaliber 名单拦截并回落工作台')

console.log('\n── ⑤ 坏样本自证（判据必须抓得住「改坏一行」）──')
/* 每个坏样本只改一处，且先断言「确实改动了」—— 否则 replace 打空会造出假绿。 */
const badSamples = [
  {
    label: 'h3 改回「框架已就绪，数据待接入」',
    layer: 'reportUnavailable',
    f: (s) => s.replace('<h3>本功能尚未启用</h3>', '<h3>报表框架已就绪，数据待接入</h3>'),
  },
  {
    label: '删掉「不是加载失败，也不是权限问题」',
    layer: 'reportUnavailable',
    f: (s) => s.replace('这不是加载失败，也不是权限问题。', ''),
  },
  {
    label: '删掉 detail 槽（页面少一句「缺什么」）',
    layer: 'reportUnavailable',
    f: (s) => s.replace('<p class="ua-sub">{{ detail }}</p>', ''),
  },
  {
    label: '尾句被改写（C1 会红）',
    layer: 'reportUnavailable',
    f: (s) => s.replace('这块业务有数据后，这里会自动出数。', '后续会自动接入。'),
  },
  {
    label: 'MktPlaceholder 的 title 改成 setup 常量（v1009 事故复现）',
    layer: 'mktPlaceholder',
    f: (s) => s.replace("const title = computed(() => (route.meta && route.meta.title) || '市场营销模块')",
      "const title = (route.meta && route.meta.title) || '市场营销模块'"),
  },
  {
    label: 'MktPlaceholder 去掉 title 兜底',
    layer: 'mktPlaceholder',
    f: (s) => s.replace("|| '市场营销模块'", '|| \'\''),
  },
  {
    label: '某条 MktPlaceholder 路由删掉 meta.title',
    layer: 'router',
    f: (s) => s.replace("{ path: 'mkt/lend',             component: MktPlaceholder,   meta: { title: '借货单' } }",
      "{ path: 'mkt/lend',             component: MktPlaceholder,   meta: {} }"),
  },
  {
    label: '某页 moduleName 改成空串',
    layer: 'materialData',
    f: (s) => s.replace('moduleName="物料管理"', 'moduleName=""'),
  },
  {
    label: '某页 detail 改成空串',
    layer: 'materialData',
    f: (s) => s.replace('detail="系统当前未建立物料档案与耗用数据表，故本报表暂无内容。"', 'detail=""'),
  },
  {
    label: '删掉 pages.js 的 supplier-rebate-calc 登记（放宽门禁）',
    layer: 'pages',
    f: (s) => s.replace("  '/mkt/supplier-rebate-calc': { title: '供应商返利试算', module: null, roles: BOSS_ROLES, lock: true, cat: 'biz' },\n", ''),
  },
  {
    label: '删掉 pages.js 的「入口已撤」注释',
    layer: 'pages',
    f: (s) => s.replace(/入口已撤/g, '入口下线'),
  },
  {
    label: '把已下线的库存上报分析加回路由（假复活）',
    layer: 'router',
    f: (s) => s.replace("        { path: 'reports/data-health'",
      "        { path: 'reports/stock-upload', component: ReportsMaterialData },\n        { path: 'reports/data-health'"),
  },
  {
    label: '占位表加回一条（Placeholder.vue 会顶上空态页）',
    layer: 'pages',
    f: (s) => s.replace('export const PLACEHOLDER_PAGES = [\n',
      "export const PLACEHOLDER_PAGES = [\n  { path: '/mkt/legacy-x', title: '遗留页', area: '市场营销' },\n"),
  },
]

const materialDataPath = path.join(SRC, 'pages/reports/MaterialData.vue')
const base = {
  reportUnavailable,
  mktPlaceholder,
  placeholder,
  router,
  pages,
  shell,
  materialData: read(materialDataPath),
}
for (const b of badSamples) {
  const mutated = { ...base, [b.layer]: b.f(base[b.layer]) }
  ok(mutated[b.layer] !== base[b.layer], '坏样本确实改动了 ' + b.layer + '：' + b.label)
  /* MaterialData.vue 不在 checkCopy 的入参里（它属于「全站扫描」那一路），
     故空参反例走同一条扫描逻辑：把该文件内容当作单文件树喂进去。 */
  if (b.layer === 'materialData') {
    const attrs = reportUnavailableCalls(stripComments(mutated.materialData))
    const emptyFound = attrs.some((a) => isEmptyExpr(a['module-name']) || isEmptyExpr(a.detail))
    ok(emptyFound, '  └ 判据判红：' + b.label, emptyFound ? '判据假绿！' : '')
    continue
  }
  const r = checkCopy({
    reportUnavailable: mutated.reportUnavailable,
    mktPlaceholder: mutated.mktPlaceholder,
    placeholder: mutated.placeholder,
    router: mutated.router,
    pages: mutated.pages,
    shell: mutated.shell,
  })
  ok(!r.ok, '  └ 判据判红：' + b.label, r.ok ? '判据假绿！' : r.reasons[0])
}

console.log('\n── ⑥ 真机口径留痕（防后人照文档旧数改回 22）──')
ok(!/22 条/.test(stripComments(router)), 'router 注释里没有「22 条」这种已失效口径')
ok(EMPTY_STATE_ROUTE_COUNT === 20 && MKT_ROUTE_COUNT === 16, '清单口径常量 20 = 16 + 4')

console.log('\n══ 结果：' + pass + ' 通过 / ' + fail + ' 失败 ══')
if (fail) process.exit(1)
