/* v912 护栏：「逐单补录」视图下线后，不许把它接回来，也不许把旁边的活功能误删
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-15）：「我感觉"逐单补录"这个功能基本用不到，要不要把它清掉」→「动手」
 *
 * 删除依据不是"感觉没用"，是**生产库三个写库点全 0 行**：
 *   · `forecast_orders`（「保存草稿」的写入目标）        = 0 行
 *   · `forecast_audit_decisions`（审核采纳的写入目标）    = 0 行
 *   · `products.alias`（面板里的商品别名）               = 0 条
 * 而真正的报单数据在 `forecast_submissions` 421 行 / `..._items` 3953 行。
 * 且它展示的 库存 / 日均 / 建议下单量，在「补货建议」审核台里都有、且是**全期次全 SKU**。
 *
 * 本护栏钉四件事：
 *   A. 视图切换器与草稿面板**不许回来**（含组件、模板、样式、接口封装）
 *   B. 审核台 / 补货建议 / 厂家返利**不许被误伤**（它们和本视图共用 `auditApi` 的同一命名空间，
 *      最容易被"顺手整个删掉"）
 *   C. `viewMode` 必须恒为 'cross'（没有任何赋值点能改它）
 *   D. 「小程序录单」链路的底层（`draft` + `loadOrders`）**刻意保留**，不许被当成残留删掉
 *
 * 🔴 B 是本护栏最核心的一条：`auditApi` 里 5 个方法已删、3 个必须留。谁要是把 `auditApi`
 *   整个删了（"反正都叫审计"），老板的「补货建议」按钮和厂家返利卡会同时白屏。
 *
 * 判别力自证：`HG_SRC_ROOT=<v911 旧源码副本>` 必 FAIL。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const M = path.join(SRC, 'api/modules.js')
const AP = path.join(SRC, 'components/forecast/AuditPanel.vue')
for (const f of [F, M, AP]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
/* 注释必须剥掉再判 —— 本次改动在源码里写了大段"已删除 X"的说明，
   不剥会把说明文字当成"X 还在"，导致护栏自欺（v905 的 H2 踩过同类坑）。 */
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const mod = strip(fs.readFileSync(M, 'utf8'))
const audit = strip(fs.readFileSync(AP, 'utf8'))

let failed = 0
const ok = (cond, label) => {
  if (cond) console.log('  ✅ ' + label)
  else { console.log('  ❌ ' + label); failed++ }
}
ok(true, '')

/* ── A. 不许回来 ─────────────────────────────────────────────────────────── */
const A = [
  ['ViewSeg 组件 import', /import\s+ViewSeg\s+from/],
  ['视图切换器标签 <ViewSeg', /<ViewSeg/],
  ['报单草稿面板 .draft-section', /class="[^"]*draft-section/],
  ['逐单补录的视图分支 viewMode === \'list\'', /viewMode\s*===\s*'list'/],
  ['switchView 函数', /function\s+switchView\s*\(/],
  ['草稿面板样式 .search-dropdown', /\.search-dropdown\s*\{/],
  ['别名弹窗样式 .al-modal', /\.al-modal\s*\{/],
  ['搜索加购 addToDraft', /function\s+addToDraft\s*\(/],
  ['草稿带入网格 syncDraftToGrid', /function\s+syncDraftToGrid\s*\(/],
  ['智能审核 runAudit', /function\s+runAudit\s*\(/],
  ['草稿保存 saveDraft（非 saveDraftNow）', /async\s+function\s+saveDraft\s*\(/]
]
for (const [label, re] of A) ok(!re.test(src), `A ${label} 不许回来`)

/* 视图切换器的两个落点：工具行首位 + 草稿卡标题栏 */
ok(!/view-seg-wrap/.test(src), 'A 视图切换器容器 .view-seg-wrap 不许回来')
ok(!/\.draft-seg\s*\{/.test(src), 'A 草稿卡标题栏那份切换器的 .draft-seg 样式不许回来')
/* 组件文件本身 */
ok(!fs.existsSync(path.join(SRC, 'components/forecast/ViewSeg.vue')),
  'A ViewSeg.vue 组件文件不许回来')

/* 接口封装：5 个死方法 */
const A2 = [
  ['searchProducts', /searchProducts\s*:/],
  ['setAlias', /setAlias\s*:/],
  ['compute', /\bcompute\s*:/],
  ['save（草稿）', /\bsave\s*:\s*\(body\)\s*=>\s*api\('\/api\/forecast-audit\/save'/],
  ['orders（forecast-audit）', /orders\s*:\s*\(\)\s*=>\s*api\('\/api\/forecast-audit\/orders'/]
]
for (const [label, re] of A2) ok(!re.test(mod), `A auditApi.${label} 不许回来`)

/* ── B. 活功能不许被误伤 ─────────────────────────────────────────────────── */
const B = [
  ['auditApi.rebateSummary（厂家返利卡）', /rebateSummary\s*:\s*\(\)\s*=>\s*api\('\/api\/forecast-audit\/rebate-summary'/],
  ['auditApi.auditPeriod（补货建议 / 审核台）', /auditPeriod\s*:\s*\(body\)/],
  ['auditApi.adoptAudit（审核台采纳）', /adoptAudit\s*:\s*\(body\)/]
]
for (const [label, re] of B) ok(re.test(mod), `B ${label} 必须保留`)

ok(/auditApi\.rebateSummary\s*\(/.test(src), 'B 页面仍调用 rebateSummary（厂家返利卡数据源）')
ok(/function\s+loadRebate\s*\(/.test(src), 'B loadRebate 必须保留')
ok(/function\s+onSuggest\s*\(/.test(src), 'B 「补货建议」按钮实现 onSuggest 必须保留')
ok(/function\s+openAudit\s*\(/.test(src), 'B 审核台入口 openAudit 必须保留')
ok(/<AuditPanel/.test(src), 'B 模板里 <AuditPanel> 必须保留')
ok(/auditApi\.auditPeriod\s*\(/.test(audit) && /auditApi\.adoptAudit\s*\(/.test(audit),
  'B AuditPanel 内部两个调用必须保留')
/* 厂家返利卡片在模板里 */
ok(/v-if="rebateSummary\.length"/.test(src), 'B 厂家返利卡片 <div v-if="rebateSummary.length"> 必须保留')

/* ── C. viewMode 必须恒为 'cross' ─────────────────────────────────────────── */
ok(/const\s+viewMode\s*=\s*ref\('cross'\)/.test(src), "C viewMode 初值必须是 'cross'")
/* 除初值外，不许有任何赋值点 —— 有赋值点就意味着"还能切视图"。
   ⚠️ 判据必须用 `=(?!=)`：`viewMode.value === 'cross'` 里的 `===` 也是"等号开头"，
      裸写 `viewMode\.value\s*=` 会把 4 处**比较**误判成**赋值**（本护栏首次跑就是这么错的）。 */
const assigns = (src.match(/viewMode\.value\s*=(?!=)/g) || []).length
ok(assigns === 0, `C 除初值外不许有 viewMode.value 赋值点（实测 ${assigns} 处）`)

/* ── D. 小程序录单底层刻意保留 ───────────────────────────────────────────── */
ok(/const\s+draft\s*=\s*ref\(\[\]\)/.test(src), 'D draft ref 必须保留（小程序录单展示底层）')
ok(/async\s+function\s+loadOrders\s*\(/.test(src), 'D loadOrders 必须保留（同上）')
ok(/draft\.value\s*=\s*orders\.map/.test(src), 'D loadOrders 内的 draft 赋值必须保留')

/* ── 结构完整性 ──────────────────────────────────────────────────────────── */
const btnO = (src.match(/<button\b/g) || []).length
const btnC = (src.match(/<\/button>/g) || []).length
ok(btnO === btnC, `button 标签配平（${btnO} 开 / ${btnC} 闭）`)

console.log('')
if (failed) { console.log(`  ❌ 未通过：${failed} 项`); process.exit(1) }
console.log('  ✅ 全部通过（逐单补录已下线，审核台/补货建议/厂家返利未受影响）')
