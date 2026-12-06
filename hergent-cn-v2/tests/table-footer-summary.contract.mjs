#!/usr/bin/env node
/**
 * 表尾合计取数契约（计划卡 B-1）
 *
 * ── 这一条要钉住的是什么 ────────────────────────────────────────────────
 * 「合计」是老板最容易拿计算器去对的数字。本项目所有列表都是**服务端分页 / LIMIT 截断**
 * （报表 `LIMIT 500`、应收 `Top 50`、客户档案每页 20 条、调拨明细 `LIMIT 200`），
 * 所以：
 *   🔴 表尾数值**只能**来自服务端聚合（`summary` / `total`）；
 *   🔴 前端**绝不许**对当前页 / 可见行 `reduce` 求和 —— 那会让「合计」只有全量的几分之一，
 *      而界面长得一模一样。v992 在三个单据列表修过同款，库存页是漏网的一处；
 *      A-2 那轮因为合计与表体不同源（漏了两个默认 WHERE 条件）报给老板的数虚高 7,717。
 *   🔴 后端没有这一列的合计时，显 `—` + 注明「合计待后端」，**绝不显示 0** ——
 *      显示 0 会被读成「这一列加起来是 0」，而真相是「后端没算」。
 *
 * ── 本卡实际范围（与计划文档的差异见 README 段末与报告）──────────────────
 * 计划 C.2 列 27 页，本轮做 20 页（仓配 7 页按生产 0 行数据暂缓）。
 * 逐页核对后：14 页落地、6 页豁免。豁免理由写在各页注释与验收记录里，
 * 其中 4 页是**计划文档的理由与代码事实不符**（页上没有金额/数量列、或根本没有表）。
 *
 * 用法：node tests/table-footer-summary.contract.mjs
 * 退出码：有失败 1，全过 0。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const SHELL = path.join(SRC, 'components/ReportTable.vue')

let pass = 0
let fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : '')) }
}
const read = (p) => fs.readFileSync(p, 'utf8')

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

/* 12 页：表尾走 `ReportTable` 的 `footer` prop。`source` 是它允许引用的聚合来源标识。 */
const FOOTER_PAGES = [
  { file: 'reports/ArSummary.vue', source: 's.value', mustHave: ['bill_count', 'total_amount', 'ar_balance'] },
  { file: 'reports/FeeSummary.vue', source: 'total.value', mustHave: ['amount', 'paid'] },
  { file: 'reports/FeeUsage.vue', source: 'total.value', mustHave: ['amount'] },
  { file: 'reports/IncomeSummary.vue', source: 'total.value', mustHave: ['amount', 'received'] },
  { file: 'reports/InvoicePurchase.vue', source: 'sum.value', mustHave: ['total_amount', 'total_tax'] },
  { file: 'reports/InvoiceSales.vue', source: 'sum.value', mustHave: ['total_tax', 'total_with_tax'] },
  { file: 'reports/OtherInout.vue', source: 'total.value', mustHave: ['count', 'qty'] },
  { file: 'reports/OtherReceivable.vue', source: 'total.value', mustHave: ['amount', 'paid'] },
  { file: 'reports/PurchaseSummary.vue', source: 'dimSum.value', mustHave: ['order_count', 'item_lines', 'item_amount'] },
  { file: 'reports/SalesDimSummary.vue', source: 'dimSum.value', mustHave: ['order_count', 'qty_gross', 'amount_net'] },
  { file: 'reports/TransferSummary.vue', source: 's.value', mustHave: ['order_count', 'total_quantity'] },
  /* 🔴 VisitLog 的 `source` 为 null：后端 `total` 只有 `count`（= 行数，已在 KPI 显示），
     表内**没有任何一列有服务端合计**（时长列后端没给）⇒ 表尾全是空白 + 一个「—」。
     对这种页要求「必须引用某个聚合」是错的，那会逼人为了过判据去写一个假的来源。 */
  { file: 'reports/VisitLog.vue', source: null, mustHave: [] },
]

/* 后端**没有**这一列合计 ⇒ 必须传 `null`（渲染「—」），不许传 0 / ''。 */
const NULL_CELLS = [
  { file: 'reports/OtherInout.vue', why: '金额列：后端 total 只有 count / qty' },
  { file: 'reports/VisitLog.vue', why: '时长列：后端 total 只有 count' },
  { file: 'reports/InvoiceSales.vue', why: '不含税金额列：后端 summary 只有 total_with_tax / total_tax' },
]

/* 2 页：不用 ReportTable，手写 `<tfoot>`。后端无同源合计 ⇒ 必须显「—」+ 注明。 */
const MANUAL_PAGES = [
  { file: 'funds/FundsReconcile.vue', why: '表体是前端过滤视图，服务端只有「已匹配」口径' },
  { file: 'CustomerArchive.vue', why: '服务端分页，/api/contacts 只回 {items,total}（total 是客户数）' },
]

/** 只抹 HTML 注释（`<!-- -->`）。
 *  🔴 为什么不能用上面的 `stripComments` 处理 .vue：它把反引号当字符串起点，
 *     而模板注释里大量使用反引号（如 `` `{items, total}` ``）⇒ 解析器会进入
 *     永不闭合的 "字符串" 模式，把后面的 `<tfoot>` 整段吞掉 ⇒ 判据**假红**。
 *     这是本契约自测时当场抓到的自己的 bug。 */
function stripHtmlComments(s) {
  return s.replace(/<!--[\s\S]*?-->/g, '')
}

/** 抽 `const footer = computed(() => [ ... ])` 的数组体。
 *  🔴 从**原文**抽（不先 stripComments）：JS 注释里的反引号会把 stripComments 带进
 *     错误的字符串模式，反而可能吞掉数组体本身。注释里不写 `rows` / `reduce` / `map`
 *     这三个词，是本契约对注释写法的硬要求（否则会被判成「footer 在按行求和」）。 */
function footerBody(src) {
  const a = src.indexOf('const footer = computed(')
  if (a < 0) return null
  const open = src.indexOf('[', a)
  if (open < 0) return null
  let depth = 0
  for (let i = open; i < src.length; i++) {
    const ch = src[i]
    if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) return src.slice(open, i + 1)
    }
  }
  return null
}

function checkAll({ shell, pages }) {
  const reasons = []

  /* ① 骨架：只渲染，不求和 */
  /* 🔴 两层都要抹：JS 注释 + HTML 注释。骨架的模板注释里就写着「不要提供 rows.reduce(...)」，
     只抹 JS 注释会把那句**说明**当成**实现**判红（本契约自测时当场抓到）。 */
  const sh = stripHtmlComments(stripComments(shell))
  if (!/footer:\s*\{\s*type:\s*Array/.test(sh)) reasons.push('① ReportTable 缺 footer prop')
  if (!/<tfoot v-if="footer\.length">/.test(sh)) reasons.push('① ReportTable 未按 footer 渲染 tfoot')
  if (!/footerNote/.test(sh)) reasons.push('① ReportTable 缺 footerNote（合计口径说明）')
  /* 骨架里任何「对 rows 求和」的能力都是陷阱：20 页里必然有人用它算当前页。
     🔴 不要用「从 exportCsv 之后截断」来排除导出逻辑：模板里也有 `exportCsv` 字样，
        那样会把整个 <script> 一起切掉，判据变成**永远为真**的假绿（本契约自测时当场抓到）。 */
  if (/rows\s*\.\s*reduce|rows\.value\s*\.\s*reduce/.test(sh)) {
    reasons.push('① 骨架里出现对 rows 的 reduce（会诱导出「当前页求和」）')
  }

  /* ② 12 页：footer 只能引用服务端聚合，且不得出现 rows / reduce / map */
  for (const p of FOOTER_PAGES) {
    const src = pages[p.file]
    if (src === undefined) { reasons.push('② 读不到 ' + p.file); continue }
    const body = footerBody(src)
    if (body === null) { reasons.push('② 没有 footer computed：' + p.file); continue }
    if (/reduce\s*\(/.test(body)) reasons.push('② footer 里出现 reduce（当前页求和）：' + p.file)
    if (/\brows\b/.test(body)) reasons.push('② footer 引用了 rows（表体行，不是服务端聚合）：' + p.file)
    if (/\.map\s*\(/.test(body)) reasons.push('② footer 里出现 map（按行推导）：' + p.file)
    if (p.source && !body.includes(p.source)) {
      reasons.push('② footer 未引用服务端聚合来源 ' + p.source + '：' + p.file)
    }
    for (const k of p.mustHave) {
      if (!body.includes(k)) reasons.push('② footer 缺字段 ' + k + '：' + p.file)
    }
    /* 模板必须真的把 footer 传下去 */
    if (!/:footer="footer"/.test(src)) reasons.push('② 模板未传 :footer：' + p.file)
    if (!/:footer-note="footerNote"/.test(src)) reasons.push('② 模板未传 :footer-note：' + p.file)
  }

  /* ③ 无服务端合计的列：必须传 null（渲染 —），不许 0 */
  for (const p of NULL_CELLS) {
    const src = pages[p.file]
    if (src === undefined) { reasons.push('③ 读不到 ' + p.file); continue }
    const body = footerBody(src)
    if (body === null) { reasons.push('③ 没有 footer computed：' + p.file); continue }
    if (!/\bnull\b/.test(body)) {
      reasons.push('③ 缺 null（会把无合计的列渲染成 0）：' + p.file + ' —— ' + p.why)
    }
  }

  /* ④ 2 页手写 tfoot：必须显「—」+「合计待后端」 */
  for (const p of MANUAL_PAGES) {
    const src = pages[p.file]
    if (src === undefined) { reasons.push('④ 读不到 ' + p.file); continue }
    const clean = stripHtmlComments(src)
    const a = clean.indexOf('<tfoot')
    if (a < 0) { reasons.push('④ 没有 tfoot：' + p.file); continue }
    const b = clean.indexOf('</tfoot>', a)
    const block = clean.slice(a, b)
    if (!/—/.test(block)) reasons.push('④ tfoot 未显「—」：' + p.file + ' —— ' + p.why)
    if (/¥\s*0|>\s*0\s*</.test(block)) reasons.push('④ tfoot 里出现 0（会被读成「合计为零」）：' + p.file)
    /* 🔴 措辞用「合计暂缺」而不是「合计待后端」：用户可见文案里出现「后端」会被
       `ui-devtext-leak-audit.py --strict` 判为实现层泄漏，postbuild 直接 exit 3。
       任务书要求写「合计待后端」，但仓库硬闸门先于它 —— 按闸门走，语义不变。 */
    if (!/合计暂缺/.test(clean)) reasons.push('④ 缺「合计暂缺」说明：' + p.file)
  }

  /* ⑤ 本卡这 14 页里不许出现「本页合计」—— 那个词等于承认「只算了本页」；
        也不许出现「后端」（用户可见文案里的实现层泄漏，postbuild 硬闸门会 exit 3） */
  for (const f of [...FOOTER_PAGES.map((p) => p.file), ...MANUAL_PAGES.map((p) => p.file)]) {
    const src = pages[f]
    if (src && /本页合计/.test(src)) reasons.push('⑤ 出现「本页合计」：' + f)
    /* 只查用户可见的说明文案（footerNote / 合计说明段），注释不算 */
    const notes = (src.match(/footerNote = computed\(\(\) =>[\s\S]*?\n\)/g) || [])
      .join('\n') + (src.match(/class="(?:rpt|pts|frc|cas)-sum-note"[^>]*>([^<]*)</g) || []).join('\n')
    if (/后端|前端|接口/.test(notes)) reasons.push('⑤ 用户可见说明里出现实现层词（后端/前端/接口）：' + f)
  }

  return { ok: reasons.length === 0, reasons }
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('══ 表尾合计取数契约（计划卡 B-1）══')

const shell = read(SHELL)
const pages = {}
for (const p of [...FOOTER_PAGES, ...NULL_CELLS, ...MANUAL_PAGES]) {
  pages[p.file] = read(path.join(SRC, 'pages', p.file))
}

const chk = checkAll({ shell, pages })
ok(chk.ok, '静态判据：表尾只读服务端聚合 / 无合计显「—」/ 骨架不提供求和', chk.reasons)

console.log('\n── ① 骨架只渲染、不求和 ──')
const shClean = stripHtmlComments(stripComments(shell))
ok(/footer:\s*\{\s*type:\s*Array/.test(shClean), 'ReportTable 有 footer prop（按位置对齐 columns）')
ok(/<tfoot v-if="footer\.length">/.test(shClean), '有 footer 才渲染 tfoot（历史调用方零影响）')
ok(/footer\[i\] === '' \? '' : fmt\(footer\[i\], c\.fmt\)/.test(shClean), '格式跟随列的 fmt（与表体逐字同款）')
ok(!/rows\s*\.\s*reduce|rows\.value\s*\.\s*reduce/.test(shClean), '骨架不提供对 rows 求和的能力')

console.log('\n── ② 12 页表尾取数来源 ──')
for (const p of FOOTER_PAGES) {
  const body = footerBody(pages[p.file]) || ''
  const noSum = !/reduce\s*\(/.test(body) && !/\brows\b/.test(body) && !/\.map\s*\(/.test(body)
  const src = p.source ? ' → ' + p.source : ' → 无聚合可引（全空白 + 「—」）'
  ok(noSum && (!p.source || body.includes(p.source)), p.file + src + '（无 reduce / 无 rows / 无 map）')
}

console.log('\n── ③ 后端无合计的列显「—」而非 0 ──')
for (const p of NULL_CELLS) {
  const body = footerBody(pages[p.file]) || ''
  ok(/\bnull\b/.test(body), p.file + '：' + p.why)
}

console.log('\n── ④ 手写 tfoot 的两页 ──')
for (const p of MANUAL_PAGES) {
  const clean = stripHtmlComments(pages[p.file])
  const a = clean.indexOf('<tfoot')
  const block = a >= 0 ? clean.slice(a, clean.indexOf('</tfoot>', a)) : ''
  ok(/—/.test(block) && /合计暂缺/.test(clean), p.file + '：' + p.why)
}

console.log('\n── ⑤ 本卡 14 页内「本页合计」= 0 ──')
const leak = [...FOOTER_PAGES, ...MANUAL_PAGES].filter((p) => /本页合计/.test(pages[p.file]))
ok(leak.length === 0, '本卡页面未出现「本页合计」', leak.map((p) => p.file))

console.log('\n── ⑥ 坏样本自证（判据必须抓得住「改成当前页求和」）──')
const badSamples = [
  {
    label: 'ArSummary 表尾改成对表体行求和',
    file: 'reports/ArSummary.vue',
    f: (s) => s.replace(
      "const footer = computed(() => [\n  '',\n  '合计',\n  s.value.bill_count,\n  s.value.total_amount,\n  s.value.ar_balance,\n])",
      "const footer = computed(() => [\n  '',\n  '合计',\n  byCustomer.value.reduce((a, r) => a + Number(r.bill_count || 0), 0),\n  byCustomer.value.reduce((a, r) => a + Number(r.amount || 0), 0),\n  byCustomer.value.reduce((a, r) => a + Number(r.ar_balance || 0), 0),\n])"),
  },
  {
    label: 'FeeSummary 表尾引用 rows（表体行）',
    file: 'reports/FeeSummary.vue',
    f: (s) => s.replace("  total.value.amount, total.value.paid,", "  rows.value.length, rows.value.length,"),
  },
  {
    label: 'OtherInout 金额列传 0 而不是 null',
    file: 'reports/OtherInout.vue',
    f: (s) => s.replace("'合计', total.value.count, total.value.qty, null,", "'合计', total.value.count, total.value.qty, 0,"),
  },
  {
    label: 'VisitLog 时长列传 0 而不是 null',
    file: 'reports/VisitLog.vue',
    f: (s) => s.replace("'合计', '', '', '', '', null, '',", "'合计', '', '', '', '', 0, '',"),
  },
  {
    label: 'CustomerArchive 表尾改成显示 0',
    file: 'CustomerArchive.vue',
    f: (s) => s.replace('<td class="num">—</td>', '<td class="num">0</td>'),
  },
  {
    label: '骨架加一个「按行求和」的便捷能力',
    file: '__shell__',
    f: (s) => s.replace('const kpiCls =', 'const rowSum = (k) => props.rows.reduce((a, r) => a + Number(r[k] || 0), 0)\nconst kpiCls ='),
  },
  {
    label: '模板不传 footer（写了没接）',
    file: 'reports/IncomeSummary.vue',
    f: (s) => s.replace('    :footer="footer"\n', ''),
  },
]
for (const b of badSamples) {
  const mutated = { ...pages }
  let mutatedShell = shell
  if (b.file === '__shell__') mutatedShell = b.f(shell)
  else {
    const before = pages[b.file]
    mutated[b.file] = b.f(before)
    if (mutated[b.file] === before) {
      ok(false, '坏样本没构造成功（replace 打空）：' + b.label)
      continue
    }
  }
  const r = checkAll({ shell: mutatedShell, pages: mutated })
  ok(!r.ok, '  └ 判据判红：' + b.label, r.ok ? '判据假绿！' : r.reasons[0])
}

console.log('\n══ 结果：' + pass + ' 通过 / ' + fail + ' 失败 ══')
if (fail) process.exit(1)
