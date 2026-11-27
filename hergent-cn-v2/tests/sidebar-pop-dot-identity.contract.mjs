/* v849 契约：侧边栏弹窗「已打开」圆点按**条目身份**判，不再整组批量点亮。
 *
 * 报障（2026-11-11）：打开「本期预报」后，「预报订单管理」下所有功能入口都显示圆点。
 * 预期：圆点只在该功能对应的入口后；未打开的不显示；多开时各入口互不影响。
 *
 * 根因：旧 `isTabOpen(x.path)` 只比 path，而本区 7 条全是 `/forecast`、靠 `?tab=` 区分。
 * 全站同形共 9 组（/forecast、/rebate、/connect、/settings、/print、
 * /loss-accounting、/inventory/purchase、/inventory/sale、/payroll）—— 不是「预报页特有」。
 *
 * 🔴 本契约做**行为级**验证：从 Shell.vue 抽出真实的 locOf / entryKey / entryMatches /
 *    isTabOpen / isCur / recentFor / pushRecent / badgeOf，配上**真实的** NAV 表、
 *    真实的 useTabs.openTab/closeTab（含默认 tab 归一）与真实的 effTab/tabKey，
 *    跑「本期预报复现 / 其他入口开关 / 多开 / 全部分组逐条」四组场景。
 *    并带一个「旧版判据」对照样本 + 4 个静态坏样本，只打印 ✅ 的护栏等于没有护栏。
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const SHELL = path.join(ROOT, 'src/components/Shell.vue')
const USE_TABS = path.join(ROOT, 'src/composables/useTabs.js')
const TAB_TITLES = path.join(ROOT, 'src/constants/tabTitles.js')

let pass = 0
let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) { pass++; console.log('  ✅ ' + label + (extra ? '  ' + extra : '')) }
  else { failed++; console.log('  ❌ ' + label + (extra ? '  → ' + extra : '')) }
}
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), label,
  JSON.stringify(a) === JSON.stringify(b) ? '' : `实际 ${JSON.stringify(a)} / 期望 ${JSON.stringify(b)}`)
const read = (p) => fs.readFileSync(p, 'utf8')

/* ── 从源码里按大括号配平抽一个完整的 function 声明 ───────────────────── */
function fnSource (src, name) {
  const at = src.indexOf('function ' + name + '(')
  if (at < 0) return null
  const open = src.indexOf('{', at)
  let depth = 0, mode = 'code', quote = ''
  for (let i = open; i < src.length; i++) {
    const c = src[i], d = src[i + 1] || ''
    if (mode === 'code') {
      if (c === '/' && d === '*') { mode = 'block'; i++; continue }
      if (c === '/' && d === '/') { mode = 'line'; i++; continue }
      if (c === '"' || c === "'" || c === '`') { mode = 'str'; quote = c; continue }
      if (c === '{') depth++
      else if (c === '}') { depth--; if (depth === 0) return src.slice(at, i + 1) }
    } else if (mode === 'block') { if (c === '*' && d === '/') { mode = 'code'; i++ } } else if (mode === 'line') { if (c === '\n') mode = 'code' } else if (mode === 'str') {
      if (c === '\\') { i++; continue }
      if (c === quote) mode = 'code'
    }
  }
  return null
}

/* ── 抹掉注释，抽出 NAV 的纯数组字面量（保留真实数据，不另造镜像表） ───── */
function stripComments (s) {
  let out = '', mode = 'code', quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i], d = s[i + 1] || ''
    if (mode === 'code') {
      if (c === '/' && d === '*') { mode = 'block'; i++; continue }
      if (c === '/' && d === '/') { mode = 'line'; i++; continue }
      if (c === '"' || c === "'" || c === '`') { mode = 'str'; quote = c; out += c; continue }
      out += c
    } else if (mode === 'block') { if (c === '*' && d === '/') { mode = 'code'; i++ } } else if (mode === 'line') { if (c === '\n') { mode = 'code'; out += '\n' } } else if (mode === 'str') {
      if (c === '\\') { out += c + d; i++; continue }
      if (c === quote) mode = 'code'
      out += c
    }
  }
  return out
}
function navLiteral (shell) {
  const a = shell.indexOf('const NAV = [')
  const end = shell.indexOf('\n]', a)
  return stripComments(shell.slice(a + 'const NAV = '.length, end + 2))
}
const stubPaths = new Proxy({}, { get: (_t, k) => '/stub/' + String(k).toLowerCase() })
function loadNav (shell) {
  const NAV = new Function('DOC_PATHS', 'return ' + navLiteral(shell))(stubPaths)
  const all = []
  for (const it of NAV) for (const g of (it.groups || [])) for (const x of (g.items || [])) all.push({ area: it.name, ...x })
  return { NAV, all }
}

/* ── 真实的 effTab / DEFAULT_SUB_KEY / tabKey / openTab / closeTab ──────── */
function loadTabsModules () {
  const titlesSrc = read(TAB_TITLES).replace(/^export\s+/gm, '')
  const tctx = vm.createContext({ console })
  vm.runInContext(titlesSrc + '\n;globalThis.__T__ = { SUB_TITLES, QUERY_SUB_TITLES, DEFAULT_SUB_KEY, effTab };', tctx)
  const T = tctx.__T__

  const ref = (v) => ({ value: v })
  const tabsSrc = read(USE_TABS)
    .replace(/^import .*$/gm, '')
    .replace(/^export\s+/gm, '')
  const ctx = vm.createContext({
    ref, console,
    SUB_TITLES: T.SUB_TITLES,
    QUERY_SUB_TITLES: T.QUERY_SUB_TITLES,
    DEFAULT_SUB_KEY: T.DEFAULT_SUB_KEY,
    PAGE_RULES: {},
    pageTitle: () => '',
    shortTitleForList: () => ''
  })
  vm.runInContext(tabsSrc + '\n;globalThis.__U__ = { tabKey, cleanQuery, openTab, closeTab, resetTabs, tabs, activeKey };', ctx)
  return { ...T, ...ctx.__U__, ref }
}

/* ── 把 Shell.vue 里的真实函数装成可调用的纯函数集合 ───────────────────── */
function buildShellFns (shell, U) {
  const names = ['navTo', 'locOf', 'entryKey', 'entryMatches', 'isTabOpen', 'isCur', 'recentFor', 'pushRecent', 'badgeOf']
  const srcs = names.map((n) => fnSource(shell, n))
  if (srcs.some((s) => !s)) throw new Error('抽不到函数：' + names.filter((_n, i) => !srcs[i]).join(','))
  const store = new Map()
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    clear: () => store.clear()
  }
  const deps = {
    effTab: U.effTab,
    tabKey: U.tabKey,
    tabs: U.tabs,
    route: { path: '', query: {} },
    canSee: () => true,
    badges: U.ref({}),
    recents: U.ref([]),
    localStorage,
    RECENT_KEY: 'hergent_recent_pages'
  }
  const F = new Function('deps',
    'const { effTab, tabKey, tabs, route, canSee, badges, recents, localStorage, RECENT_KEY } = deps;\n' +
    srcs.join('\n') + '\nreturn { ' + names.join(', ') + ' };')(deps)
  return { F, deps }
}

/* ── 静态护栏：防止以后有人把判据退回「只比 path」 ─────────────────────── */
function staticGuard (shell) {
  const bad = []
  const has = (cond, label) => { if (!cond) bad.push(label) }
  /* 🔴 负向断言必须先看「剥掉注释的源码」：解释根因的注释里本来就写着旧写法
     `isTabOpen(x.path)` / `badges.value[x.path]`，拿整份文件搜会恒红（假红）。 */
  const code = stripComments(shell)
  /* v851：圆点按「有没有常驻右侧按钮」分两处渲染，两个分支都必须传**整个条目** x。
     不能用裸 `v-if="isTabOpen(x)"` 做锚点 —— 那会一行出两个点（v850 单分支时才是它）。 */
  has(shell.includes('v-if="isTabOpen(x) && !rowTail(x)"') &&
      shell.includes('v-if="isTabOpen(x) && rowTail(x)"'),
    '模板必须传整个条目 isTabOpen(x)（v851 两分支）')
  has(!code.includes('isTabOpen(x.path)'), '不许残留 isTabOpen(x.path)')
  const isTabOpen = fnSource(shell, 'isTabOpen') || ''
  const isCur = fnSource(shell, 'isCur') || ''
  const recentFor = fnSource(shell, 'recentFor') || ''
  const badgeOf = fnSource(shell, 'badgeOf') || ''
  has(isTabOpen.includes('entryMatches'), '圆点必须走共享判据 entryMatches')
  has(isCur.includes('entryMatches'), '当前高亮必须走同一份 entryMatches')
  const recentCode = stripComments(recentFor)
  const badgeCode = stripComments(badgeOf)
  has(recentCode.includes('byKey.get(key)') && recentCode.includes('items.map((x) => [entryKey(x), x])'), '最近打开必须按 entryKey 建索引并求交集')
  has(!recentCode.includes('x.path === p'), '最近打开不许退回按 path 找条目')
  has(badgeCode.includes('badges.value[entryKey(x)]'), '动态徽标必须按身份键取')
  has(!badgeCode.includes('badges.value[x.path]'), '动态徽标不许回落裸 path')
  has(shell.includes(':to="r.to"') && shell.includes('@click="onPick(r.to)"'), '最近打开 chip 必须回填完整落点')
  has(shell.includes('import { useTabs, tabTitle, tabKey }'), '必须复用标签栏的 tabKey')
  has(/\.map\(locOf\)\.filter\(Boolean\)/.test(shell), '历史 localStorage 纯路径数据必须用 locOf 归一')
  return bad
}

console.log('══ v849 侧栏弹窗圆点身份契约 ══')
const shell = read(SHELL)
const U = loadTabsModules()
const { F, deps } = buildShellFns(shell, U)
const { NAV, all } = loadNav(shell)

/* ① 静态护栏 + 坏样本自证 */
console.log('\n① 静态护栏（含坏样本自证）')
const gb = staticGuard(shell)
ok(gb.length === 0, '真身护栏全绿', gb.join('；'))
const mutations = [
  ['模板退回只传 path', (s) => s.replace('v-if="isTabOpen(x) && !rowTail(x)"', 'v-if="isTabOpen(x.path)"')],
  ['圆点退回只比 path', (s) => s.replace('return tabs.value.some((t) => entryMatches(x, t.path, t.query))', 'return tabs.value.some((t) => t.path === x.path)')],
  ['徽标退回裸 path', (s) => s.replace('return badges.value[entryKey(x)] || x.badge || null', 'return badges.value[x.path] || x.badge || null')],
  ['最近打开退回按 path 找', (s) => s.replace('const byKey = new Map(items.map((x) => [entryKey(x), x]))', 'const byKey = new Map()')]
]
for (const [label, mutate] of mutations) {
  const s2 = mutate(shell)
  ok(s2 !== shell && staticGuard(s2).length > 0, '坏样本必须被抓：' + label)
}

/* ② NAV 全量分组体检：同 path 多入口的区有几组、身份是否两两可分 */
console.log('\n② 侧边栏弹窗全部分组体检')
const groups = new Map()
for (const x of all) {
  if (!groups.has(x.path)) groups.set(x.path, [])
  groups.get(x.path).push(x)
}
const samePath = [...groups.entries()].filter(([, v]) => v.length > 1)
/* 两类要分开：
   · varying —— 同 path 但 tab/q 不同 = 本次批量误显示的 8 组，必须逐条独立；
   · identical —— 同一个页面在两个**不同区**各挂一个快捷入口（资金管理/数据报表
     共 2 组），身份本来就相同 ⇒ 两个入口一起亮是正确行为，不是串扰。 */
const varying = samePath.filter(([, xs]) => new Set(xs.map((x) => F.entryKey(x))).size > 1)
const identical = samePath.filter(([, xs]) => new Set(xs.map((x) => F.entryKey(x))).size === 1)
/* v984：+1 组 —— `/archive/dicts` 一个页面 8 个业务入口（账户管理 / 费用类别 / … /
   标签维护），同 path、靠 `q.type` 区分。它们**必须**两两可分，否则点「结算期限」
   会把「账户管理」也点亮（正是本契约防的那种串扰）。 */
ok(varying.length === 10, '同 path 且需按身份区分的组共 10 组（含 v960 算工资三入口、销售类目后单据选项 9 入口）', '实际 ' + varying.length)
const dictGroup = varying.find(([p]) => p === '/archive/dicts')
const dictKeys = dictGroup ? new Set(dictGroup[1].map((x) => F.entryKey(x))) : new Set()
/* T1（2026-11-22）：第 10 类「销售类目」也挂 `/archive/dicts` ⇒ 8 → 9。
   它照样必须有一无二的 `q.type`，否则点「销售类目」会把「账户管理」也点亮。 */
ok(dictKeys.size === 9, '单据选项 9 个入口身份两两不同（q.type 各异 ⇒ 不会一开全亮）', dictKeys.size)
for (const [p, xs] of varying) {
  const keys = xs.map((x) => F.entryKey(x))
  ok(new Set(keys).size === xs.length, `  ${p} 的 ${xs.length} 条身份两两可分`, keys.join(' , '))
}
ok(identical.length === 2, '另有 2 组「同一页两个区各挂一个入口」（合法同源）', '实际 ' + identical.length)
for (const [p, xs] of identical) {
  ok(new Set(xs.map((x) => x.area)).size === xs.length, `  ${p} 的两个入口分属不同区`, xs.map((x) => x.area).join(' / '))
}
/* 🔴 v855（W0/T16）：基线 165 → **163**。§4.5 决议 5 下线「个性化报表」
   「库存上报分析」两个数据报表入口（全站侧栏口径；五模块页面口径是 109 → 107）。
   这不是放宽断言：数字仍写死，只按已拍板的下线动作同步一次。 */
/* 165 = 163（v855 下线 2 个）+ v960 算工资 1 拆 3 净增 2。
   166 = +v965 提成页签（第 4 个 payroll 入口，前序会话新增时未同步本数字）。
   167 = +S1.2 单位档案（阶段四，档案管理商品相关组新增只读入口）。
   177 = 170 + 7：v984 把原「基础字典」一个入口摊成 8 个业务入口（账户管理 / 费用类别 /
   收入类别 / 调账类型 / 结算期限 / 会计科目 / 业务类型 / 标签维护）= 净 +7。
   178 = +T1 销售类目（2026-11-22，档案管理 › 商品相关，复用 `/archive/dicts?type=product_categories`）。
   179 = +T2 价格方案（2026-11-22，档案管理 › 商品相关，独立页 `/archive/price-schemes`）。
   180 = +v989 信用方案（2026-11-22，档案管理 › 往来相关，独立页 `/archive/credit-schemes`）。
         注意它**同 path 之外的独立页**，靠 path 区分 ⇒ 与客户档案各亮各的。
   181 = +v993 单据中心（2026-11-23，进销存 › 综合，独立页 `/inventory/documents`，只读视图）。 */
/* v999：综合订单入口挂「综合」列（与单据中心同级）⇒ 181 → 182。
   v1003：数据报表 › 业财报表 新增「销售汇总表」（`/reports/sales-dim`，独立页）⇒ 182 → 183。 */
ok(all.length === 183, '弹窗入口总数 183（170 + 单据选项摊成 8 个 + 销售类目 1 + 价格方案 1 + 信用方案 1 + 单据中心 1 + 综合订单 1 + 销售汇总表 1）', '实际 ' + all.length)

/* ③ 行为场景：打开 / 关闭 / 多开 */
const dots = () => all.filter((x) => F.isTabOpen(x)).map((x) => x.area + ' › ' + x.name)
const reset = () => { U.resetTabs(); deps.recents.value = []; deps.localStorage.clear() }
const open = (p, q = {}) => U.openTab({ path: p, query: q, meta: {} })
const close = (p, q = {}) => {
  /* 🔴 openTab 会把「省略 tab」按 DEFAULT_SUB_KEY 补齐再算 key ⇒ 关闭时必须做
     同样的归一，否则 `/forecast` 关不掉 `/forecast?tab=summary`（探针自身假红）。 */
  const qq = { ...q }
  if (U.DEFAULT_SUB_KEY[p] && !qq.tab) qq.tab = U.DEFAULT_SUB_KEY[p]
  return U.closeTab(U.tabKey(p, qq))
}
const find = (p, tab, q) => all.find((x) => x.path === p && (x.tab || '') === (tab || '') && JSON.stringify(x.q || {}) === JSON.stringify(q || {}))
const label = (x) => x.area + ' › ' + x.name

console.log('\n③ 本期预报复现路径')
reset()
ok(dots().length === 0, '什么都没打开 ⇒ 181 个入口一个圆点都没有')
open('/forecast', {})
eq(dots(), [label(find('/forecast', ''))], '打开「本期预报」⇒ 全站只有这一条亮')
// 旧版判据对照：同样的状态，旧的「只比 path」实现会把整组点亮
const oldDots = all.filter((x) => U.tabs.value.some((t) => t.path === x.path)).map((x) => x.area + ' › ' + x.name)
eq(oldDots, all.filter((x) => x.path === '/forecast').map(label), '旧版判据（只比 path）确实整组 7 条全亮 ⇒ 契约能抓回归')

console.log('\n④ 其他入口打开与关闭')
reset()
open('/forecast', { tab: 'history' })
eq(dots(), [label(find('/forecast', 'history'))], '单独打开「历史期次」⇒ 只有它亮')
close('/forecast', { tab: 'history' })
eq(dots(), [], '关掉「历史期次」⇒ 圆点消失')
open('/forecast', { tab: 'config-auto' })
eq(dots(), [label(find('/forecast', 'config-auto'))], '打开「报单自动化」⇒ 只有它亮')
close('/forecast', { tab: 'config-auto' })
eq(dots(), [], '关掉 ⇒ 圆点消失')

console.log('\n⑤ 多个功能同时打开（跨区互不影响）')
reset()
const opened = [
  ['/forecast', {}],
  ['/forecast', { tab: 'history' }],
  ['/forecast', { tab: 'config' }],
  ['/rebate', { tab: 'rules' }],
  ['/connect', { tab: 'skill' }],
  ['/print', { tab: 'logs' }],
  ['/inventory/sale', { type: 'self_pickup', kind: 'order' }]
]
const expected = opened.map(([p, q]) => label(find(p, q.tab, q.type ? { type: q.type, kind: q.kind } : undefined)))
for (const [p, q] of opened) open(p, q)
eq(dots().slice().sort(), expected.slice().sort(), '7 个功能同时打开 ⇒ 恰好 7 个圆点，无批量串扰')
close('/forecast', { tab: 'config' })
eq(dots().slice().sort(), expected.filter((s) => !s.includes('报单对象')).sort(), '关掉其中一个 ⇒ 只消失它自己的圆点')
for (const [p, q] of opened) if (!(p === '/forecast' && q.tab === 'config')) close(p, q)
eq(dots(), [], '全部关掉 ⇒ 圆点清零')

console.log('\n⑥ 8 组同 path 入口逐条验证（打开一个，只亮一个）')
let groupCases = 0, groupOk = 0
for (const [p, xs] of varying) {
  for (const x of xs) {
    reset()
    const loc = F.locOf(x)
    open(loc.path, loc.query)
    const got = all.filter((e) => F.isTabOpen(e)).map(label)
    groupCases++
    if (got.length === 1 && got[0] === label(x)) groupOk++
    else console.log('     ↳ 失败', p, x.name, '实际', got.join(' | '))
  }
}
ok(groupOk === groupCases, `逐条打开 ${groupCases} 个入口 ⇒ 每次恰好只亮对应那一个`, `${groupOk}/${groupCases}`)
for (const [p, xs] of identical) {
  reset()
  open(p, F.locOf(xs[0]).query)
  const got = all.filter((e) => F.isTabOpen(e)).map(label)
  eq(got.slice().sort(), xs.map(label).sort(), `合法同源组 ${p} ⇒ 两个区各亮一个（非串扰）`)
}

/* ⑦ 当前高亮 / 导航落点 / 最近打开 / 动态徽标 —— 保持原行为，不串台 */
console.log('\n⑦ 同族状态回归（高亮、最近打开、徽标）')
reset()
deps.route.path = '/forecast'; deps.route.query = { tab: 'config' }
ok(F.isCur(find('/forecast', 'config')) && !F.isCur(find('/forecast', '')), '停在报单对象 ⇒ 高亮只落报单对象')
deps.route.query = {}
ok(F.isCur(find('/forecast', '')) && !F.isCur(find('/forecast', 'history')), 'URL 省略 tab ⇒ 高亮仍落本期预报（effTab 归一未变）')
eq(F.navTo('/x'), '/x', 'navTo 纯路径行为未变')
eq(F.navTo({ path: '/forecast' }), '/forecast', 'navTo 无 query 行为未变')
eq(F.navTo({ path: '/forecast', tab: 'history' }), { path: '/forecast', query: { tab: 'history' } }, 'navTo tab 行为未变')
eq(F.navTo({ path: '/inventory/sale', q: { type: 'self_pickup', kind: 'order' } }), { path: '/inventory/sale', query: { type: 'self_pickup', kind: 'order' } }, 'navTo q 行为未变')

const forecastArea = NAV.find((it) => it.key === 'forecast')
F.pushRecent(find('/forecast', 'history'))
F.pushRecent(find('/forecast', ''))
const recent = F.recentFor(forecastArea)
eq(recent.map((r) => r.name), ['本期预报', '历史期次'], '最近打开按子页分别记录，名字不串台')
ok(recent[1].to && recent[1].to.query && recent[1].to.query.tab === 'history', '「历史期次」chip 落点带 ?tab=history')
ok(new Set(recent.map((r) => r.key)).size === 2, '最近打开两条身份键不同')
eq(F.locOf('/forecast'), { path: '/forecast', query: {} }, '历史 localStorage 纯路径字符串可归一')

deps.badges.value = { '/reports/ar-summary': { text: '可催收 3', count: 3, tone: 'warn' } }
ok(!!F.badgeOf(find('/reports/ar-summary')), '现有「可催收」徽标仍显示（行为一字未变）')
ok(!F.badgeOf(find('/forecast', 'config')), '徽标不会贴到无关入口')
deps.badges.value = { '/forecast': { text: '待审 2', count: 2 } }
const badgeHit = all.filter((x) => x.path === '/forecast' && F.badgeOf(x))
ok(badgeHit.length <= 1, '裸 path 徽标最多命中 1 条，不会整组 7 条批量显示', '实际 ' + badgeHit.length)
deps.badges.value = {}

/* ⑧ 额外 query 不影响圆点（页面自己加过滤参数时不该让圆点消失） */
console.log('\n⑧ 附加 query 容错')
reset()
open('/forecast', { tab: 'history', period: '46' })
eq(dots(), [label(find('/forecast', 'history'))], 'URL 多带过滤参数 ⇒ 圆点仍在对应入口')

console.log(`\n══ RESULT: ${pass} 通过 / ${failed} 失败 ══`)
process.exit(failed === 0 ? 0 : 1)
