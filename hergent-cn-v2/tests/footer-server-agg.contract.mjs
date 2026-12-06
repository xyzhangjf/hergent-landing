/* ============================================================================
   B-2 契约：7 页表尾合计**必须读服务端全量聚合**，前端不许再对可见行 reduce。

   背景（v1025 / B-2）：以下 7 页原先的表尾是对「前端拿回来的那一批行」reduce，
   而那一批是被服务端 LIMIT 截断的子集 —— 老板看到的是全量的 1/N，界面却长得一样。
   这是 v992 在销售 / 调拨 / 采购三页修过的同款缺陷。

   🔴 本契约只管一件事：**这 7 页的表尾数值必须来自服务端聚合字段**，
      且页面里不许再出现对行集合求和的 `reduce` / 累加循环。
   ⚠️ 不管「数字对不对」—— 那是真机验数的事；这里只钉**取数来源**，
      因为取数方式错了，数字迟早会错（生产 0 行的页面尤其危险：现在看不出，
      一有数据就错）。

   自带坏样本自证：把任一页的表尾改回 `rows.reduce(...)` / 逐行累加，必须判红。
   ========================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')

let pass = 0
let fail = 0
const fails = []

function ok (cond, label, extra = '') {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; fails.push(label); console.log('  ❌ ' + label + (extra ? '  ← ' + extra : '')) }
}

/** 读源码。 */
function read (rel) {
  return fs.readFileSync(path.join(SRC, rel), 'utf8')
}

/** 抹掉 JS 行/块注释（保留模板注释 —— 模板注释里的 reduce 字样不该被算作实现）。 */
function stripJsComments (s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

/** 抹掉 HTML 模板注释。 */
function stripHtmlComments (s) {
  return s.replace(/<!--[\s\S]*?-->/g, '')
}

/** 抹掉 <style> 段（样式里不会有求和实现）。 */
function stripStyle (s) {
  return s.replace(/<style[\s\S]*?<\/style>/g, '')
}

/** 取 `<script setup>` 段。 */
function scriptOf (s) {
  const m = s.match(/<script[^>]*>([\s\S]*?)<\/script>/)
  return m ? m[1] : ''
}

/** 判「这段代码里有没有对行集合求和」—— reduce / 逐行累加循环。 */
const SUM_PATTERNS = [
  /\.reduce\s*\(/,
  /\bfor\s*\(\s*const\s+\w+\s+of\s+[\w.]*(rows|pageRows|viewRows|items|list)\b[\s\S]{0,400}?\+=/,
  /\b(rows|pageRows|viewRows|items)\.value\.forEach\s*\([\s\S]{0,300}?\+=/,
]

function hasRowSum (code) {
  return SUM_PATTERNS.some(re => re.test(code))
}

/**
 * 抽 `const NAME = computed( ... )` 的**整个参数体**（按圆括号配平）。
 * 🔴 为什么必须抽体而不是扫整页：页面上还有**计数型** computed（如 `cnt` 按状态数
 *    单据张数给 KPI 用），那是「数行数」不是「对可见行求和当合计」，判进来就是误伤。
 *    本契约只管**表尾那几个变量**的取数来源。
 * ⚠️ 必须同时吃两种写法：块体 `computed(() => { ... })` 与
 *    表达式体 `computed(() => Number(...))` / `computed(() => ({ ... }))` ——
 *    只匹配 `=> {` 会把后两种判成「未找到」。
 */
function computedBody (code, name) {
  const re = new RegExp('const\\s+' + name + '\\s*=\\s*computed\\s*\\(')
  const m = re.exec(code)
  if (!m) return null
  let i = m.index + m[0].length
  let depth = 1
  const start = i
  while (i < code.length && depth > 0) {
    const ch = code[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    i++
  }
  return code.slice(start, i - 1)
}

/** 每页的「表尾变量」白名单 —— 只有这些变量的定义体受判据 ③ 约束。 */
const FOOTER_VARS = {
  'pages/reports/CustomerProfitAnalysis.vue': ['totals'],
  'pages/reports/AvgOrder.vue': ['totalOrders', 'totalRevenue', 'totalQty'],
  'pages/reports/PromoRoi.vue': ['giftTotals', 'actTotals'],
  'pages/wh/EntryList.vue': ['pageTotals'],
  'pages/wh/OutboundList.vue': ['pageTotals'],
  'pages/wh/KitOrder.vue': ['ktTotals'],
  'pages/wh/DeliveryOrder.vue': ['dvoTotal'],
}

/* ── 7 页登记表 ───────────────────────────────────────────────────────────
   `mustRead` = 表尾必须引用的服务端聚合字段（至少命中一个）
   `api`      = 必须出现的服务端聚合调用（证明确实走了新端点）            */
const PAGES = [
  {
    file: 'pages/reports/CustomerProfitAnalysis.vue',
    api: 'biPivotSummary',
    mustRead: ['s.order_count', 's.revenue', 's.cost', 's.profit'],
    label: '客户利润分析',
  },
  {
    file: 'pages/reports/AvgOrder.vue',
    api: 'biPivotSummary',
    mustRead: ['summary.value.order_count', 'summary.value.revenue', 'summary.value.quantity'],
    label: '均单分析',
  },
  {
    file: 'pages/reports/PromoRoi.vue',
    api: null,   /* 走的是 /api/promotion-impact，服务端直接在 gift_cost 里给全量字段 */
    mustRead: ['gift.value.total_qty', 'gift.value.total_cost', 'gift.value.by_product_count',
               'actSummary.value', 'actSummaryCount.value'],
    label: '促销 ROI 分析',
  },
  {
    file: 'pages/wh/EntryList.vue',
    api: 'entryTotals',
    mustRead: ['summary.value.item_count', 'summary.value.total_qty'],
    label: '其它出入库单',
  },
  {
    file: 'pages/wh/OutboundList.vue',
    api: 'outboundTotals',
    mustRead: ['summary.value.item_count', 'summary.value.total_qty'],
    label: '出库单',
  },
  {
    file: 'pages/wh/KitOrder.vue',
    api: 'kitTotals',
    mustRead: ['summary.value.total_qty'],
    label: '组拆单',
  },
  {
    file: 'pages/wh/DeliveryOrder.vue',
    api: 'taskTotals',
    mustRead: ['summary.value.total_amount'],
    label: '配送单',
  },
]

console.log('\n══ B-2：7 页表尾合计取数来源 ══\n')

/* ── 判据 1：每页必须调服务端聚合端点 ─────────────────────────────────── */
console.log('── ① 表尾必须调服务端聚合端点 ──')
for (const p of PAGES) {
  const raw = read(p.file)
  const code = stripStyle(stripJsComments(scriptOf(raw)))
  if (p.api) {
    ok(code.includes(p.api), `${p.label} 调了 ${p.api}()`)
  } else {
    ok(code.includes('promoImpact'), `${p.label} 调了 promoImpact()（服务端直给全量字段）`)
  }
}

/* ── 判据 2：表尾数值必须来自服务端聚合字段 ───────────────────────────── */
console.log('\n── ② 表尾数值必须读服务端聚合字段 ──')
for (const p of PAGES) {
  const raw = read(p.file)
  const code = stripStyle(stripJsComments(scriptOf(raw)))
  const missing = p.mustRead.filter(k => !code.includes(k))
  ok(missing.length === 0, `${p.label} 表尾读了全部服务端字段`, '缺: ' + missing.join(' / '))
}

/* ── 判据 3：表尾变量的定义体里不许对行集合求和 ───────────────────────── */
console.log('\n── ③ 表尾变量不许对行集合 reduce / 逐行累加 ──')
for (const p of PAGES) {
  const raw = read(p.file)
  const code = stripStyle(stripJsComments(scriptOf(raw)))
  const vars = FOOTER_VARS[p.file] || []
  let bad = []
  for (const v of vars) {
    const body = computedBody(code, v)
    if (body === null) { bad.push(v + '(未找到)'); continue }
    if (hasRowSum(body)) bad.push(v)
  }
  ok(bad.length === 0, `${p.label} 表尾变量无行集合求和`, '违规: ' + bad.join(' / '))
}

/* ── 判据 4：表尾标签不许再写「本页合计」 ─────────────────────────────── */
console.log('\n── ④ 表尾标签不许写「本页合计」 ──')
for (const p of PAGES) {
  const raw = read(p.file)
  /* 注释里提到不算（历史说明大量引用被禁写法本身，算进来只造假红）。 */
  const visible = stripHtmlComments(stripStyle(raw))
  ok(!visible.includes('本页合计'), `${p.label} 可见文案无「本页合计」`)
}

/* ── 判据 5：被截断时必须写明合计范围 ─────────────────────────────────── */
console.log('\n── ⑤ 表体被截断时必须写明合计范围 ──')
const RANGE_PAGES = [
  { file: 'pages/reports/CustomerProfitAnalysis.vue', key: 'summaryCount', label: '客户利润分析' },
  { file: 'pages/reports/AvgOrder.vue', key: 'summaryGroupCount', label: '均单分析' },
  { file: 'pages/reports/PromoRoi.vue', key: 'giftProductCount', label: '促销 ROI 分析' },
]
for (const p of RANGE_PAGES) {
  const raw = read(p.file)
  const tpl = stripHtmlComments(stripStyle(raw))
  ok(tpl.includes(p.key), `${p.label} 模板用了 ${p.key} 做范围说明`)
  ok(/不只表内|只展示前|全部\s*\{\{/.test(tpl), `${p.label} 有「合计范围」业务话说明`)
}

/* ── 判据 6：筛选必须下推到服务端（否则表体与表尾不同源）──────────────── */
console.log('\n── ⑥ 筛选条件下推到服务端（表体与表尾同源） ──')
const FILTER_PAGES = [
  { file: 'pages/wh/EntryList.vue', must: ['status: f.value.status', 'reason: f.value.reason',
                                          'keyword: f.value.keyword', 'warehouse_id: f.value.warehouse_id'],
    label: '其它出入库单' },
  { file: 'pages/wh/OutboundList.vue', must: ['status: f.value.status', 'keyword: f.value.keyword',
                                            'warehouse_id: f.value.warehouse_id'],
    label: '出库单' },
  { file: 'pages/wh/KitOrder.vue', must: ['props.type'], label: '组拆单（type 下推）' },
  { file: 'pages/wh/DeliveryOrder.vue', must: ['delivery_status: statusFilter.value'], label: '配送单（delivery_status 下推）' },
]
for (const p of FILTER_PAGES) {
  const raw = read(p.file)
  const code = stripStyle(stripJsComments(scriptOf(raw)))
  const missing = p.must.filter(k => !code.includes(k))
  ok(missing.length === 0, `${p.label} 筛选已下推`, '缺: ' + missing.join(' / '))
}

/* ── 判据 7：本地不得再留一层 filter（会造成表体 ≠ 表尾）──────────────── */
console.log('\n── ⑦ 不许在服务端筛选之上再叠一层本地 filter ──')
const NO_LOCAL_FILTER = [
  { file: 'pages/wh/EntryList.vue', label: '其它出入库单' },
  { file: 'pages/wh/OutboundList.vue', label: '出库单' },
  { file: 'pages/wh/DeliveryOrder.vue', label: '配送单' },
]
for (const p of NO_LOCAL_FILTER) {
  const raw = read(p.file)
  const code = stripStyle(stripJsComments(scriptOf(raw)))
  /* 允许 `return rows.value` / `return items` 这类恒等透传；不允许 `.filter(`。 */
  const bad = /\.filter\s*\(/.test(code)
  ok(!bad, `${p.label} 无本地 filter`, '仍有 .filter(')
}

/* ── 判据 8：API 层必须提供聚合方法 ───────────────────────────────────── */
console.log('\n── ⑧ API 层提供聚合方法 ──')
const whApi = read('api/wh.js')
for (const m of ['entryTotals', 'outboundTotals', 'kitTotals', 'kitListByType', 'taskTotals']) {
  ok(whApi.includes(m + ':'), `wh.js 提供 ${m}()`)
}
const modApi = read('api/modules.js')
ok(modApi.includes('biPivotSummary:'), 'modules.js 提供 biPivotSummary()')

/* ── 判据 9：新端点路径必须写对（静态段顺序是本项目的经典坑）─────────── */
console.log('\n── ⑨ 聚合端点路径 ──')
ok(whApi.includes('/api/wh/entries/totals'), 'entries totals 路径正确')
ok(whApi.includes('/api/wh/outbound/totals'), 'outbound totals 路径正确')
ok(whApi.includes('/api/assembly/totals'), 'assembly totals 路径正确')
ok(whApi.includes('/api/delivery-tasks/totals'), 'delivery-tasks totals 路径正确')
ok(modApi.includes('/api/bi/pivot-summary'), 'bi pivot-summary 路径正确')

/* ══════════════════════════════════════════════════════════════════════
   坏样本自证：先断言「确实改动了」，再断言「判据判红」。
   ⚠️ 顺序不能反：先判红再改，可能压根没改（replace 打空）⇒ 假绿。
   ══════════════════════════════════════════════════════════════════════ */
console.log('\n── ⑩ 坏样本自证（把表尾改回前端求和必须判红）──')

const ORIGINALS = {}
for (const p of PAGES) ORIGINALS[p.file] = read(p.file)

function withPatched (file, mutator, fn) {
  const full = path.join(SRC, file)
  const orig = ORIGINALS[file]
  const mutated = mutator(orig)
  /* 🔴 先证明确实改动了 —— 否则后面的判红是假的。 */
  if (mutated === orig) {
    ok(false, `坏样本 [${file}] 确实被改动（mutator 打空）`)
    return
  }
  fs.writeFileSync(full, mutated, 'utf8')
  try { fn(mutated) } finally { fs.writeFileSync(full, orig, 'utf8') }
}

/* 坏样本 A：CustomerProfitAnalysis 表尾改回 rows.reduce */
withPatched('pages/reports/CustomerProfitAnalysis.vue', s =>
  s.replace(
    'const totals = computed(() => {\n  const s = summary.value || {}',
    'const totals = computed(() => {\n  const s = rows.value.reduce((a, r) => ({ order_count: a.order_count + Number(r.order_count || 0), revenue: a.revenue + Number(r.revenue || 0), cost: a.cost + Number(r.cost || 0), profit: a.profit + Number(r.profit || 0) }), { order_count: 0, revenue: 0, cost: 0, profit: 0 })'
  ), mutated => {
  const code = stripStyle(stripJsComments(scriptOf(mutated)))
  ok(hasRowSum(computedBody(code, 'totals') || ''), '坏样本 A：客户利润分析改回 reduce → 判据 ③ 能判红')
})

/* 坏样本 B：EntryList 表尾改回逐行累加 */
withPatched('pages/wh/EntryList.vue', s =>
  s.replace(
    'const pageTotals = computed(() => ({\n  itemCount: Number(summary.value.item_count || 0),\n  totalQty: Number(summary.value.total_qty || 0),\n}))',
    'const pageTotals = computed(() => {\n  let itemCount = 0, totalQty = 0\n  for (const r of pageRows.value) {\n    itemCount += Number(r.item_count || 0)\n    totalQty += Number(r.total_qty || 0)\n  }\n  return { itemCount, totalQty }\n})'
  ), mutated => {
  const code = stripStyle(stripJsComments(scriptOf(mutated)))
  ok(hasRowSum(computedBody(code, 'pageTotals') || ''), '坏样本 B：其它出入库改回逐行累加 → 判据 ③ 能判红')
})

/* 坏样本 C：DeliveryOrder 表尾改回 reduce */
withPatched('pages/wh/DeliveryOrder.vue', s =>
  s.replace(
    'const dvoTotal = computed(() => Number(summary.value.total_amount || 0))',
    'const dvoTotal = computed(() => viewRows.value.reduce((s, o) => s + Number(o.total_amount || 0), 0))'
  ), mutated => {
  const code = stripStyle(stripJsComments(scriptOf(mutated)))
  ok(hasRowSum(computedBody(code, 'dvoTotal') || ''), '坏样本 C：配送单改回 reduce → 判据 ③ 能判红')
})

/* 坏样本 D：OutboundList 恢复本地 filter（表体 ≠ 表尾） */
withPatched('pages/wh/OutboundList.vue', s =>
  s.replace(
    'const view = computed(() => {\n  /* v1025（B-2）：筛选已下推到服务端，这里**不再本地过滤**（否则表体与表尾不同源）。 */\n  return rows.value\n})',
    'const view = computed(() => {\n  const kw = f.value.keyword.toLowerCase()\n  return rows.value.filter(r => !kw || `${r.order_no || ""}`.toLowerCase().includes(kw))\n})'
  ), mutated => {
  const code = stripStyle(stripJsComments(scriptOf(mutated)))
  ok(/\.filter\s*\(/.test(code), '坏样本 D：出库单恢复本地 filter → 判据 ⑦ 能判红')
})

/* 坏样本 E：AvgOrder 表尾标签改回「本页合计」 */
withPatched('pages/reports/AvgOrder.vue', s =>
  s.replace('<div class="sec-hd"><span>合计</span></div>',
            '<div class="sec-hd"><span>本页合计</span></div>')
  , mutated => {
  const visible = stripHtmlComments(stripStyle(mutated))
  ok(visible.includes('本页合计'), '坏样本 E：均单分析标签改回「本页合计」→ 判据 ④ 能判红')
})

/* 坏样本 F：PromoRoi 删掉服务端全量字段引用（退回 Top20 求和） */
withPatched('pages/reports/PromoRoi.vue', s =>
  s.replace('const giftTotals = computed(() => ({\n  qty: Number(gift.value.total_qty || 0),\n  cost: Number(gift.value.total_cost || 0),\n}))',
            'const giftTotals = computed(() => {\n  let qty = 0, cost = 0\n  for (const r of rows.value) { qty += Number(r.qty || 0); cost += Number(r.cost || 0) }\n  return { qty, cost }\n})')
  , mutated => {
  const code = stripStyle(stripJsComments(scriptOf(mutated)))
  ok(hasRowSum(computedBody(code, 'giftTotals') || ''), '坏样本 F：促销 ROI 退回 Top20 求和 → 判据 ③ 能判红')
})

/* ── 收尾：确认坏样本已全部还原 ─────────────────────────────────────── */
console.log('\n── ⑪ 坏样本已还原 ──')
for (const p of PAGES) {
  const now = read(p.file)
  ok(now === ORIGINALS[p.file], `${p.label} 源码已还原`, '被坏样本污染！')
}

console.log('\n' + '─'.repeat(60))
console.log(`B-2 表尾取数契约：${pass} 通过 / ${fail} 失败`)
if (fail) {
  console.log('\n失败项：')
  fails.forEach(f => console.log('  · ' + f))
}
console.log('─'.repeat(60))
process.exit(fail === 0 ? 0 : 1)
