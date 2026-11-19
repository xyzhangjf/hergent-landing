#!/usr/bin/env node
/**
 * W0/T1 A 类字段上页面契约（防「假上线」）
 *
 * 🔴 本契约的核心不是「前端有没有输入框」，而是**后端收不收这个字段**。
 *    `db/queries/products.py::product_update` 有一份 allowed 白名单，注释原话：
 *    「不在这里放行 = 前端改完静默回旧值（不报错）」—— v277 的 `large_ratio`
 *    就是这样让生产 98 个商品的换算比长期为 0。只改前端会做出一批
 *    「能填、保存后无声回退」的假字段，比不做更糟。
 *
 * 所以判据是：前端 EDIT_FIELDS 的每个字段，必须同时在
 *    product_create 与 product_update 两处白名单里（快照取自生产、只读抽取）。
 * 快照：`.workbuddy/stage11/product-allowlist.json`（改后端后需重抽）。
 *
 * 用法：node tests/archive-a-fields.contract.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readProductSrc } from './_product-src.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
/* v979：字段表（EDIT_FIELDS/FIELD_TAB/FIELD_CN）与模板输入框原本在同一文件里，
   拆分后字段表与大部分输入框搬到 components/product/ProductEditModal.vue。
   本组判的正是「五处一字不差地一致」，天然要跨文件读 ⇒ 用商品域拼接源码。 */
const ALLOWLIST = path.resolve(ROOT, '../.workbuddy/stage11/product-allowlist.json')

let pass = 0
let fail = 0
const ok = (cond, label, extra) => {
  if (cond) { pass++; console.log('  ✅ ' + label) }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  ← ' + JSON.stringify(extra) : '')) }
}

const NEW_FIELDS = ['min_sale_price', 'max_sale_price', 'storage_condition', 'weight_kg', 'volume_m3', 'tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point']
const NUM_FIELDS = ['min_sale_price', 'max_sale_price', 'weight_kg', 'volume_m3', 'tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point']
/* v855 W1：上述 9 列后端白名单（product_create / product_update 两处，见已重抽的
   `.workbuddy/stage11/product-allowlist.json`）现已全部放行，属「库里有、页面已接」的 A 类字段。
   其中 tax_rate / lead_time_days / review_period_days / reorder_point 是 W1 才放行的 4 列（原 GATED）。 */
/* product_create 的 name 是位置参数 `def product_create(name, ...)`，不在 allowed 列表里，
   但 product_update 确实收 name。这是抽取口径的边界，不是缺字段。 */
const KNOWN_EXEMPT = ['name']
/* `product_code` 是「上游同步、编辑只读」的新增专用字段：源码 1764 行有明确注释，
   `saveAdd` 里单独 `body.product_code = ...` 提交。故不在 EDIT_FIELDS 里是设计，
   不是漏登记；但契约会反向断言这条提交路径仍在，避免把真 bug 豁免掉。 */
const MODEL_EXEMPT = ['product_code']

/** 括号配对抽取数组字面量 —— 兼容 `= [...]` 与 `= new Set([...])` 两种结尾。 */
function listFrom(src, name) {
  const a = src.indexOf('const ' + name)
  if (a < 0) return null
  const b = src.indexOf('[', a)
  if (b < 0) return null
  let depth = 0, end = -1
  for (let i = b; i < src.length; i++) {
    if (src[i] === '[') depth++
    else if (src[i] === ']') { depth--; if (depth === 0) { end = i; break } }
  }
  if (end < 0) return null
  const body = src.slice(b, end).replace(/\/\/[^\n]*/g, '')
  return [...body.matchAll(/'([a-z_][a-z0-9_]*)'/g)].map((x) => x[1])
}
function objKeys(src, name) {
  const a = src.indexOf('const ' + name + ' = {')
  if (a < 0) return null
  const b = src.indexOf('\n}', a)
  return [...src.slice(a, b).replace(/\/\/[^\n]*/g, '').matchAll(/([a-z_][a-z0-9_]*)\s*:/g)].map((x) => x[1])
}

/** 纯静态判据；坏样本自证复用。 */
function checkA(src, allow) {
  const reasons = []
  const fields = listFrom(src, 'EDIT_FIELDS') || []
  const nums = listFrom(src, 'EDIT_NUM_FIELDS') || []
  const tabs = objKeys(src, 'FIELD_TAB') || []
  const cn = objKeys(src, 'FIELD_CN') || []
  const models = [...src.matchAll(/v-model="editForm\.([a-z_][a-z0-9_]*)"/g)].map((m) => m[1])
  const both = new Set(allow.product_create.filter((x) => allow.product_update.includes(x)))

  // ① 防假上线：所有可编辑字段都必须被后端两处白名单收下
  for (const f of fields) {
    if (KNOWN_EXEMPT.includes(f)) continue
    if (!both.has(f)) reasons.push('EDIT_FIELDS 含后端不收的字段：' + f)
  }
  // ② 模板里的每个输入框都要在提交白名单里（现有 product-unit-barcode-fields 契约同源）
  for (const m of models) {
    if (fields.includes(m)) continue
    if (MODEL_EXEMPT.includes(m)) {
      if (!new RegExp('body\\.' + m + '\\s*=').test(src)) reasons.push('豁免字段 ' + m + ' 的独立提交路径不见了')
      continue
    }
    reasons.push('模板输入框不在 EDIT_FIELDS：' + m)
  }
  // ③ 5 个本轮新增字段必须五处齐全：字段表 / 模板 / Tab 跳转 / 中文名 / 后端白名单
  for (const f of NEW_FIELDS) {
    if (!fields.includes(f)) reasons.push('缺 EDIT_FIELDS：' + f)
    if (!models.includes(f)) reasons.push('缺模板输入框：' + f)
    if (!tabs.includes(f)) reasons.push('缺 FIELD_TAB（报错时跳不到该字段）：' + f)
    if (!cn.includes(f)) reasons.push('缺 FIELD_CN（修改记录会显示英文）：' + f)
    if (!both.has(f)) reasons.push('后端白名单不放行（假上线）：' + f)
    if (!new RegExp('data-f="' + f + '"').test(src)) reasons.push('缺 data-f（无法自动聚焦）：' + f)
  }
  // ④ 文本字段不能进数值集合；数值字段必须在
  if (nums.includes('storage_condition')) reasons.push('storage_condition 被误当数值字段')
  for (const f of NUM_FIELDS) if (!nums.includes(f)) reasons.push('数值字段未登记：' + f)
  // ⑤ W1 后端已放行 4 列，不再有「未放行字段不许接」的硬约束（正向断言见下方「W1 放行的 4 列已闭环」）
  // ⑥ 白名单快照本身有效
  if (!allow.product_create || allow.product_create.length < 50 || !allow.product_update || allow.product_update.length < 50) {
    reasons.push('白名单快照不完整（需从生产重抽）')
  }
  return { ok: reasons.length === 0, reasons, fields, nums, tabs, cn, models, both }
}

console.log('══ W0/T1 A 类字段上页面契约（防静默回退）══')
const src = readProductSrc()
const allow = JSON.parse(fs.readFileSync(ALLOWLIST, 'utf8'))
const r = checkA(src, allow)
ok(r.ok, '静态判据：字段表／模板／Tab／中文名／后端白名单五处一致', r.reasons)

console.log('\n── 本轮接通的 5 个 A 类字段 ──')
for (const f of NEW_FIELDS) {
  ok(r.fields.includes(f) && r.models.includes(f) && r.tabs.includes(f) && r.cn.includes(f) && r.both.has(f),
    f + '：五处齐全且后端两处白名单都放行')
}
/* 41 = 31 + 9（v855 A 类 9 列）+ 1（v983 S4 商品标签 tags）。
   🔴 这个数字是"白名单条目数"的护栏：加字段必须同步改这里，
      否则「前端加了输入框、契约没跟上」会在下一次静默漏检。 */
ok(r.fields.length === 41, 'EDIT_FIELDS 共 41 条（31 + 9 + 商品标签 1）', r.fields.length)
const missingAllow = r.fields.filter((f) => !KNOWN_EXEMPT.includes(f) && !r.both.has(f))
ok(missingAllow.length === 0, '零「前端能填、后端不收」字段', missingAllow)

console.log('\n── W1 放行的 4 列已闭环（前端五处齐全 + 后端两处白名单放行）──')
for (const f of ['tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point']) {
  ok(r.fields.includes(f) && r.models.includes(f) && r.tabs.includes(f) && r.cn.includes(f) && r.both.has(f),
    f + '：五处齐全且后端两处白名单都放行')
}
ok(!r.nums.includes('storage_condition'), '储存条件是文本，未进数值集合')

console.log('\n── 数值归一与自动聚焦 ──')
for (const f of NUM_FIELDS) ok(r.nums.includes(f), f + ' 已登记为数值字段')
for (const f of NEW_FIELDS) ok(new RegExp('data-f="' + f + '"').test(src), f + ' 可被 focusField 自动聚焦')

console.log('\n── 坏样本自证 ──')
const bad = [
  ['字段表接了 tax_rate 却漏掉模板绑定（沉默回退同类）', (s) => s.replace('v-model="editForm.tax_rate"', 'v-model="editForm.tax_rate_X"')],
  ['新字段只加字段表、忘加模板输入框', (s) => s.replace('v-model="editForm.min_sale_price"', 'v-model="editForm.min_sale_price_X"')],
  ['忘登记 FIELD_TAB（报错跳不过去）', (s) => s.replace("  min_sale_price: 'price', max_sale_price: 'price', tax_rate: 'price',\n", '')],
  ['忘补中文名（修改记录显示英文）', (s) => s.replace("  min_sale_price: '最低售价', max_sale_price: '最高售价',", '')],
  ['把储存条件误设成数值字段', (s) => s.replace("  'min_sale_price', 'max_sale_price', 'weight_kg', 'volume_m3',", "  'min_sale_price', 'max_sale_price', 'weight_kg', 'volume_m3', 'storage_condition',")],
  ['去掉自动聚焦标记', (s) => s.replace(' data-f="volume_m3"', '')],
]
for (const [label, mutate] of bad) {
  const s2 = mutate(src)
  ok(s2 !== src, '坏样本确实改动了源码：' + label)
  const rr = checkA(s2, allow)
  ok(!rr.ok, '  └ 判据判红：' + label, rr.ok ? '判据假绿！' : rr.reasons[0])
}
// 防回归：若后端白名单某天把已接字段撤掉（或前端误接一个库里没有的字段），契约必须判红。
{
  const allowRevoked = { product_create: allow.product_create.filter((x) => x !== 'tax_rate'), product_update: allow.product_update.filter((x) => x !== 'tax_rate') }
  const rr = checkA(src, allowRevoked)
  ok(!rr.ok && rr.reasons.some((x) => x.includes('后端不收')), '后端撤掉 tax_rate 放行后契约判红（防假上线回潮）', rr.reasons)
}

console.log('\n══ W0/T1 结果：' + pass + ' 通过 / ' + fail + ' 失败 ══')
if (fail) process.exit(1)
