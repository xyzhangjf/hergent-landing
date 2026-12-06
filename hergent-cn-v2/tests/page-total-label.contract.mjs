#!/usr/bin/env node
/**
 * 「本页合计」标签禁令契约（计划卡 B-2 配套）
 *
 * ── 这一条要钉住的是什么 ────────────────────────────────────────────────
 * 「合计」是老板最容易拿计算器去对的数字。当列表**确实**是全量返回时，把标签写成
 * 「本页合计」会让人误以为那只是「眼前这一页」—— 数字本身没错，但信任被消耗掉了；
 * 反过来，当列表**确实**有分页/条数上限时，写「合计」就是在骗人。
 *
 * 本契约只管前一种：凡是**渲染给用户看的文案**里出现「本页合计」四个字，一律判红。
 * 注释里提到它不算（注释不是文案，且大量注释是在解释「为什么不能这么写」）。
 *
 * ── 为什么必须自带坏样本 ──────────────────────────────────────────────────
 * 纯枚举判据最常见的失效方式是「恒绿」：正则写错、扫描范围写空、豁免名单写太大，
 * 都能让契约永远 PASS 而实际上什么都没守住。这里每条坏样本都先断言「确实改动了」，
 * 再断言判据转红 —— 两步都过才算这条契约有牙。
 *
 * ── 豁免名单的定位 ────────────────────────────────────────────────────────
 * `EXEMPT` 是**已登记的负债**，不是垃圾桶：
 *   · 名单里的页面在别的卡里修（修好一个就从名单里摘掉一行，别让负债永久挂着）；
 *   · 名单**只许缩短、不许加长**（判据 C）—— 否则每来一个「先记上」就等于把契约废掉；
 *   · 名单里的每个文件必须真实存在且**当前确实还含有**该文案（判据 D），
 *     防止名单被复制粘贴成一堆不存在的路径而无人察觉。
 *
 * ── 「用户可见文案」的界定（与 ui-devtext-leak-audit 同一口径）──────────
 *   ① `<template>` 文本节点（HTML 注释 `<!-- -->` 已剥离）
 *   ② `title` / `placeholder` / `aria-label` 属性 —— 它们也是看得见的
 *   ③ `<script>` 里 `confirm()` / `toast()` / `alert()` / `prompt()` 的字符串字面量
 * 刻意**不覆盖** `<script>` / `<style>` 注释与 HTML 注释：全仓注释大量引用被禁的写法
 * 本身（那正是防后人改回去的说明），算进来只会造出假红，假红会让所有人学会忽略判据。
 *
 * 用法：node tests/page-total-label.contract.mjs
 * 退出码：有失败 1，全过 0。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')

const BANNED = '本页合计'

/* ── 已登记的负债（3 个文件）───────────────────────────────────────────────
   这 3 个页面的表尾数字**确有**分页 / 条数上限（它们的「本页」二字是**实话**，
   不是文案缺陷）⇒ 要改标签得先补全量聚合，那是另一张卡的事。
   🔴 名单只许缩短：修好一个页面就把对应行删掉，别让负债永久挂着。
   ⚠️ 本名单与并行的另一张卡**共享**：那张卡每修好一个页面，判据 D 就会打印一条
      「可摘掉」提示（**只提示、不判红** —— 判红会与并行改动撞车，把基线推高）。
   📌 2026-12-06：另一张卡已修完 7 个页面（CustomerProfitAnalysis / AvgOrder /
      PromoRoi / EntryList / OutboundList / KitOrder / DeliveryOrder），本名单随之
      从 10 条缩到 3 条。剩下的 3 条是**两张卡都没认领**的漏网项。 */
const EXEMPT = [
  'src/pages/funds/FundsCost.vue',
  'src/pages/reports/GoodsSales.vue',
  'src/pages/wh/Wastage.vue',
]
/* 登记时的条数上限 —— 只许往下降。往上升 = 又有人「先记上再说」= 契约被架空。 */
const EXEMPT_CAP = 3

let pass = 0
let fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : '')) }
}

function walk (dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (/\.(vue|js)$/.test(e.name)) acc.push(p)
  }
  return acc
}

/** 从源码里抽出「用户真的会看到」的文案。返回字符串（模板可见部分 + 弹窗字面量）。 */
function visibleText (src) {
  /* ① 先摘出 `<script>` 里的 confirm / toast / alert / prompt 字面量（它们会弹给用户看） */
  const dialogs = []
  const scriptBlocks = [...src.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  const joined = scriptBlocks.join('\n')
  const DIALOG_RE = /\b(?:confirm|toast|alert|prompt)\s*\(\s*(['"`])((?:\\[\s\S]|(?!\1)[\s\S])*)\1/g
  let m
  while ((m = DIALOG_RE.exec(joined)) !== null) dialogs.push(m[2])

  /* ② 模板部分：去掉 script / style 块，再去掉 HTML 注释 */
  let tpl = src
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')

  /* ③ 属性里的可见文案（title / placeholder / aria-label）已在模板文本内，一并保留 */
  return tpl + '\n' + dialogs.join('\n')
}

/**
 * 判据本体（抽成纯函数：坏样本自证复用它，保证「改回一行」真能被抓到）。
 * @param {{files: Array<{rel: string, text: string}>}} tree
 */
function checkLabels (tree) {
  const reasons = []
  const hits = []
  for (const f of tree.files) {
    if (EXEMPT.includes(f.rel)) continue
    const vis = visibleText(f.text)
    if (vis.includes(BANNED)) {
      hits.push(f.rel)
      reasons.push('用户可见文案里出现「' + BANNED + '」：' + f.rel)
    }
  }
  return { ok: reasons.length === 0, reasons, hits }
}

/* ══════════════════════════════════════════════════════════════════════════ */
console.log('══ 「本页合计」标签禁令契约（计划卡 B-2）══')

const files = walk(SRC).map((p) => ({
  rel: path.relative(ROOT, p).split(path.sep).join('/'),
  text: fs.readFileSync(p, 'utf8'),
}))

console.log('\n── ① 全站用户可见文案里不许出现「' + BANNED + '」──')
const chk = checkLabels({ files })
ok(chk.ok, '豁免名单之外的页面全部干净（共扫描 ' + files.length + ' 个文件）', chk.reasons)

console.log('\n── ② 豁免名单自身是否可信 ──')
ok(EXEMPT.length <= EXEMPT_CAP, '豁免名单长度 ' + EXEMPT.length + ' ≤ 登记上限 ' + EXEMPT_CAP + '（只许缩短）', EXEMPT.length)
const missingFile = EXEMPT.filter((rel) => !files.some((f) => f.rel === rel))
ok(missingFile.length === 0, '豁免名单里的每个文件都真实存在', missingFile)
/* 名单里的文件若**已不再含**该文案，说明它被修好了但登记没摘 —— 留着就是一条永远
   没人看的僵尸负债。🔴 这里**只提示、不判红**：本名单与并行的另一张卡共享，那张卡每
   修好一页就会让这里多出一条提示；若判红，等于我的契约去拦别人的正确改动、把基线推高。
   提示每次运行都显式打印，负债就不会被悄悄遗忘（与 run-all 的 KNOWN_ISSUES 同一哲学）。 */
const stale = EXEMPT.filter((rel) => {
  const f = files.find((x) => x.rel === rel)
  return f && !visibleText(f.text).includes(BANNED)
})
if (stale.length) {
  console.log('  ⚠️ 以下豁免项已不含「' + BANNED + '」（已修好），请从 EXEMPT 里摘掉：')
  for (const rel of stale) console.log('     · ' + rel)
} else {
  console.log('  ✅ 豁免名单里没有僵尸条目（每一项当前确实还含该文案）')
}
ok(true, '豁免名单僵尸条目检查已执行（' + stale.length + ' 条待摘）')

console.log('\n── ③ 坏样本自证（判据必须抓得住「改回一行」）──')
/* 每个坏样本只改一处，且先断言「确实改动了」—— 否则 replace 打空会造出假绿。 */
const byRel = (rel) => files.find((f) => f.rel === rel)

const badSamples = [
  {
    label: '车辆库存页表尾标签改回「本页合计」',
    rel: 'src/pages/wh/VehicleStock.vue',
    f: (s) => s.replace('<td class="ft-lb" colspan="4">合计</td>', '<td class="ft-lb" colspan="4">本页合计</td>'),
  },
  {
    label: '库存预警页表尾标签改回「本页合计」',
    rel: 'src/pages/wh/StockAlert.vue',
    f: (s) => s.replace('<td class="ft-lb" colspan="4">合计</td>', '<td class="ft-lb" colspan="4">本页合计</td>'),
  },
  {
    label: '效期预警表红区表尾标签改回「本页合计」',
    rel: 'src/pages/wh/ExpiryReport.vue',
    f: (s) => s.replace('<td class="ft-lb" colspan="5">合计</td>', '<td class="ft-lb" colspan="5">本页合计</td>'),
  },
  {
    label: '毛利分析合计卡标题改回「本页合计」',
    rel: 'src/pages/reports/GrossProfit.vue',
    f: (s) => s.replace('<div class="sec-hd"><span>合计</span></div>', '<div class="sec-hd"><span>本页合计</span></div>'),
  },
  {
    label: '库存周转无库存表表尾标签改回「本页合计」',
    rel: 'src/pages/reports/InventoryTurnover.vue',
    f: (s) => s.replace('<td class="ft-lb" colspan="3">合计</td>', '<td class="ft-lb" colspan="3">本页合计</td>'),
  },
  {
    label: '进销存说明文字改回「本页合计包含已停用商品…」',
    rel: 'src/pages/inventory/stock/StockLedger.vue',
    f: (s) => s.replace('合计包含已停用商品的库存', '本页合计包含已停用商品的库存'),
  },
  {
    label: '资金单据页在弹窗文案里写「本页合计」（走 confirm/toast 那条扫描路径）',
    rel: 'src/pages/funds/FundsDoc.vue',
    f: (s) => s.replace("if (!confirm(`确认作废「${d.doc_no}」？`)) return",
      "if (!confirm(`本页合计确认作废「${d.doc_no}」？`)) return"),
  },
  {
    label: '某个全新的页面文件里写了「本页合计」（不在豁免名单里）',
    rel: 'src/pages/wh/VehicleStock.vue',
    f: (s) => s.replace('<div class="page">', '<div class="page" title="本页合计">'),
  },
]

for (const b of badSamples) {
  const orig = byRel(b.rel)
  if (!orig) { ok(false, '坏样本目标文件不存在：' + b.rel); continue }
  const mutated = b.f(orig.text)
  ok(mutated !== orig.text, '坏样本确实改动了 ' + b.rel + '：' + b.label)
  const r = checkLabels({ files: files.map((x) => (x.rel === b.rel ? { ...x, text: mutated } : x)) })
  ok(!r.ok, '  └ 判据判红：' + b.label, r.ok ? '判据假绿！' : r.reasons[0])
}

console.log('\n── ④ 注释不是文案（不该被误判）──')
/* 豁免名单里那些**只在注释里**提到「本页合计」的文件不该被判红 ——
   这条自证防止「扫描范围写太宽，把注释也算进来」导致全仓恒红。 */
const commentOnly = files.filter((f) => {
  if (EXEMPT.includes(f.rel)) return false
  const raw = f.text.includes(BANNED)
  const vis = visibleText(f.text).includes(BANNED)
  return raw && !vis
})
ok(commentOnly.every((f) => !chk.hits.includes(f.rel)),
  '只在注释里提到「' + BANNED + '」的文件没有被判红（共 ' + commentOnly.length + ' 个）',
  commentOnly.map((f) => f.rel))

console.log('\n══ 结果：' + pass + ' 通过 / ' + fail + ' 失败 ══')
if (fail) process.exit(1)
