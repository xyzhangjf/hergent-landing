/* 渲染一致性契约（P1-4，v1018）
   ────────────────────────────────────────────────────────────────────────
   为什么要有这个：套打最贵的错误是「编辑器里对齐了、打出来错位」。
   前端（编辑区预览）和后端（真打印输出）是两份渲染实现，改一侧漏另一侧很常见，
   肉眼看样张抓不住 4mm 的纸张差异。这里把同一份模板 + 同一份数据分别交给两端，
   比对「@page 尺寸 / 定位元素数 / 表头列名 / 单元格数 / 可见文本」。

   取样器：hergent-erp/tests/parity_dump.py（复用渲染器源码抽取 + stub，不依赖 web 框架）

   🔴 这条契约的价值在「同输入」：fixture 只有一份，JS 与 Python 读的是同一个对象。
*/
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { buildDotDocument, buildFlowDocument } from '../src/utils/printTemplateRender.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BE = path.resolve(ROOT, '../../hergent-erp')
const DUMP = path.join(BE, 'tests', 'parity_dump.py')

let pass = 0, fail = 0
const ok = (cond, msg) => {
  if (cond) { pass++; console.log('  ✅ ' + msg) } else { fail++; console.log('  ❌ ' + msg) }
}
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b),
  `${msg}（前 ${JSON.stringify(a)} / 后 ${JSON.stringify(b)}）`)

console.log('\n── 渲染一致性 v1017 ───────────────────────────────')

// ── 同一份 fixture ────────────────────────────────────────────
const DATA = {
  order_no: 'SO-2026-0001',
  order_date: '2026-06-22',
  customer_name: '中百仓储',
  total_amount: '12580.00',
  items: [
    { no: 1, name: '蒙牛 0糖 200g', spec: '200g×12', quantity: 10, unit: '箱', price: '58.00', amount: '580.00' },
    { no: 2, name: '蒙牛 纯甄<script>alert(1)</script>', spec: '200g×12', quantity: 20, unit: '箱', price: '35.00', amount: '700.00' },
  ],
}
const CONSTANTS = { 中百: '500753', 武商: '1000654' }

const DOT = {
  print_mode: 'dot',
  paper_w: 206, paper_h: 117,
  margin_top: 4, margin_right: 4, margin_bottom: 4, margin_left: 6,
  detail_rows: 6,
  elements_json: JSON.stringify([
    { type: 'text', text: '湖北福宝商贸有限公司 送货单', x: 6, y: 2, w: 120, h: 7, fontSize: 13, bold: true },
    { type: 'P', token: '$P{order_no}', x: 150, y: 2, w: 50, h: 6, fontSize: 9, align: 'right' },
    { type: 'P', field: 'customer_name', token: '$P{customer_name}', x: 16, y: 12, w: 80, h: 5, fontSize: 9 },
    { type: 'F', field: 'no', x: 6, y: 20, w: 12, fontSize: 9 },
    { type: 'F', field: 'name', x: 18, y: 20, w: 66, fontSize: 9 },
    { type: 'F', field: 'quantity', x: 84, y: 20, w: 18, fontSize: 9 },
    { type: 'F', field: 'price', x: 102, y: 20, w: 20, fontSize: 9, align: 'right' },
    { type: 'F', field: 'amount', x: 122, y: 20, w: 22, fontSize: 9, align: 'right' },
    { type: 'T', token: '$T{total_amount}', x: 158, y: 74, w: 42, h: 6, fontSize: 10, align: 'right', bold: true },
    { type: 'Z', field: '中百', token: '$Z{中百}', x: 6, y: 84, w: 40, h: 5, fontSize: 9 },
    { type: 'grid', x: 6, y: 92, w: 190, h: 18 },
  ]),
}

const FLOW = {
  print_mode: 'normal',
  blocks_json: JSON.stringify([
    { type: 'text', text: '销售送货单', fontSize: 18, align: 'center', bold: true },
    { type: 'field', token: '$P{order_no}', label: '单号', fontSize: 10 },
    { type: 'field', token: '$P{customer_name}', label: '客户', fontSize: 10 },
    { type: 'table' },
    { type: 'field', token: '$T{total_amount}', label: '合计金额', fontSize: 12, align: 'right', bold: true },
  ]),
}

function backendDump(mode, template) {
  const req = JSON.stringify({ mode, template, data: DATA, constants: CONSTANTS })
  const out = execFileSync('python3', [DUMP], { input: req, encoding: 'utf8' })
  return JSON.parse(out)
}

/* 前端指标：与 parity_dump.metrics 同口径（剥 style、取 body、归一空白、尺寸转数值） */
function frontendMetrics(html, mode) {
  if (!html) return { empty: true }
  let body = html.replace(/<style[\s\S]*?<\/style>/g, '')
  body = body.split('<body>')[body.includes('<body>') ? 1 : 0].split('</body>')[0]
  const text = body.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim()
  const m = html.match(/@page\{\s*size:\s*([\d.]+)mm\s+([\d.]+)mm\s*;\s*margin:([^;}]+)/)
  return {
    empty: false,
    mode,
    page_w: m ? parseFloat(m[1]) : 0,
    page_h: m ? parseFloat(m[2]) : 0,
    page_margin: m ? m[3].trim() : '',
    abs: (html.match(/position:absolute/g) || []).length,
    div: (html.match(/<div/g) || []).length,
    th: [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map(x => x[1].replace(/<[^>]+>/g, '').trim()),
    td: (html.match(/<td/g) || []).length,
    tr: (html.match(/<tr>/g) || []).length,
    text,
  }
}

// ── A 套打：两端同一份配置 → 同一张纸 ─────────────────────────
console.log('\n[A] 套打（dot）')
const feDot = frontendMetrics(buildDotDocument(DOT, DATA, CONSTANTS), 'dot')
const beDot = backendDump('dot', DOT)

ok(!feDot.empty && !beDot.empty, 'A0 两端都渲染出内容（不是空串）')
eq([feDot.page_w, feDot.page_h], [beDot.page_w, beDot.page_h], 'A1 @page 纸张尺寸一致')
eq(feDot.page_margin, beDot.page_margin, 'A2 @page 边距一致')
eq(feDot.abs, beDot.abs, 'A3 绝对定位元素个数一致（套打错位的第一信号）')
eq(feDot.th, beDot.th, 'A4 明细表头列名与顺序一致')
eq(feDot.td, beDot.td, 'A5 明细单元格数一致（补空行数相同）')
eq(feDot.tr, beDot.tr, 'A6 明细行数一致')
eq(feDot.text, beDot.text, 'A7 可见文本完全一致（含常量 500753）')
ok(feDot.text.includes('500753'), 'A8 常量 $Z{中百} 两端都印出 500753')
ok(!feDot.text.includes('<script>') && !beDot.text.includes('<script>'),
  'A9 恶意商品名两端都转义（不出现裸 <script>）')

// ── B 普通：流式排版两端同构 ──────────────────────────────────
console.log('\n[B] 普通（normal）')
const feFlow = frontendMetrics(buildFlowDocument(FLOW, DATA, CONSTANTS), 'normal')
const beFlow = backendDump('normal', FLOW)

ok(!feFlow.empty && !beFlow.empty, 'B0 两端都渲染出内容')
eq(feFlow.th, beFlow.th, 'B1 表格表头一致')
eq(feFlow.td, beFlow.td, 'B2 单元格数一致')
eq(feFlow.text, beFlow.text, 'B3 可见文本一致')
eq(feFlow.page_margin, beFlow.page_margin, 'B4 @page 边距一致')

// ── C 默认纸张兜底：没设尺寸时两端必须同一种纸 ────────────────
console.log('\n[C] 未设纸张尺寸时的兜底')
const DOT_NO_PAPER = { ...DOT, paper_w: 0, paper_h: 0 }
const feNP = frontendMetrics(buildDotDocument(DOT_NO_PAPER, DATA, CONSTANTS), 'dot')
const beNP = backendDump('dot', DOT_NO_PAPER)
eq([feNP.page_w, feNP.page_h], [beNP.page_w, beNP.page_h], 'C1 兜底尺寸一致（206×117，不许一侧 A4）')

// ── D 空配置不臆造 ────────────────────────────────────────────
console.log('\n[D] 空配置')
const feEmpty = buildDotDocument({ print_mode: 'dot', elements_json: '[]' }, DATA, {})
const beEmpty = backendDump('dot', { print_mode: 'dot', elements_json: '[]' })
ok(feEmpty === '', 'D1 前端套打空配置返回空串')
ok(beEmpty.empty === true, 'D2 后端套打空配置返回空串（交给回落链）')

// ── E 白名单同源（两端认得的元素类型必须一样） ─────────────────
console.log('\n[E] 元素类型白名单')
const beSrc = fs.readFileSync(path.join(BE, 'server/routers/print_templates.py'), 'utf8')
const feSrc = fs.readFileSync(path.join(ROOT, 'src/utils/printTemplateRender.js'), 'utf8')
const beTypes = (beSrc.match(/_ELEMENT_TYPES\s*=\s*\{([^}]*)\}/) || [, ''])[1]
  .split(',').map(s => s.trim().replace(/^"|"$/g, '')).filter(Boolean).sort()
const feBlock = (feSrc.match(/ELEMENT_LABEL\s*=\s*\{([\s\S]*?)\n\}/) || [, ''])[1]
const feTypes = [...feBlock.matchAll(/([A-Za-z]+)\s*:/g)].map(m => m[1]).sort()
eq(feTypes, beTypes, 'E1 两端套打元素类型白名单一致')

console.log(`\n渲染一致性 v1017：${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
