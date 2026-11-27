/* 销售订单明细双视图（v1004）：按单据 / 按商品行 + 服务端合计
   ─────────────────────────────────────────────────────────────
   背景：报表侧「销售订单明细」原来只有单据头列表、**连合计行都没有**，
   而舟谱「品牌销售明细」是**商品行级**（16,988 条/30 天，含条码/片区/渠道）。
   本节把 `view=item` 补上，同时给两个视图都补服务端合计。

   开工前的生产数据核验（2026-11-26，tenant_1 只读）定下了边界：
     ① `sale_order_items.unit` 142,859 行里**只有 1 行**有值 ⇒ **不列单位**；
        数量本身就是档案最小单位（`amount ÷ quantity` ≈ `products.sale_price`）。
     ② `sale_orders.received_amount` 22,506 单**全为 0**（收款走 cash_flow、不回写单头）
        ⇒ 单据视图**不再下发该字段**：满屏 ¥0.00 会被读成「一分没收」。
     ③ 金额两套口径：单头合 ¥8,787,485.86 vs 明细合 ¥8,787,487.59，差 **¥1.73**
        （历史导入逐行四舍五入）⇒ 两个数都给、差额写进 `amount_gap`，不许取其一装作相等。
     ④ 明细里有 4,039 行赠品（`amount=0` 但 `quantity>0`，共 285,572 件）⇒ 只计数量不计金额，
        界面要说出来，否则「数量对得上、金额对不上」无法解释。
     ⑤ 9,681 行负数 = 退货（同单负数明细）⇒ 必须点明「负数行是退货」。
     ⑥ 无明细行的销售单实测 **0 张**（与采购侧 79 张早期导入单不同），但仍按同一判据统计上报
        —— 换个租户未必还是 0。
     ⑦ 调拨单在销售列表里**本来就列**（`order_type` 只是筛选项）⇒ 明细必须同批，
        否则「从列表点进来在明细里找不到」；但销售汇总表按金额分析时已排除 ⇒ 张数显式上报。

   A. 后端 view 分叉：doc 向下兼容、item 商品行级；
   B. 日期比较必须 `date()` 包一层（`order_date` 带时分秒，字符串直比漏当天单）；
   C. 后端不再下发 received_amount（假列下线）；
   D. item 视图不 SELECT unit / base_qty / base_ratio（全空字段不上表）；
   E. summary 全量求和（不受 limit 影响），且 10 个字段齐全；
   F. 前端合计只读 summary、绝不按当前页 rows 累加；
   G. 数量用 fmtQty、金额用 fmtNum，禁止混用；
   H. 界面必须说出：负数行是退货 / 赠品只计数量 / 两套金额差额。

   🔴 否定断言前先剥注释与 docstring，否则说明文字会假红（v999 F3 踩过）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'SalesDetail.vue')

const read = (p) => fs.readFileSync(p, 'utf8')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')
const stripJs = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
const stripPyDoc = (s) => s.replace(/"""[\s\S]*?"""/g, '')
const stripHtmlComment = (s) => s.replace(/<!--[\s\S]*?-->/g, '')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }
function section (t) { console.log('\n' + t) }

const beRaw = stripPy(read(BE))
const be = stripPyDoc(beRaw)
const fe = stripJs(stripHtmlComment(read(FE)))

function pyFunc (src, name) {
  const start = src.indexOf('def ' + name + '(')
  if (start < 0) return ''
  const rest = src.slice(start)
  const m = rest.match(/\ndef [a-zA-Z_]/)
  return m ? rest.slice(0, m.index) : rest
}

const SD = pyFunc(be, 'sales_detail')

/* ── A. 后端 view 分叉 ─────────────────────────────────────────────────── */
section('A. 后端 view 分叉（doc 向下兼容 / item 商品行级）')
ok(SD.length > 0, 'A1 sales_detail 函数存在')
ok(/def sales_detail\([^)]*view: str = "doc"/.test(SD), 'A2 签名有 view 参数，默认 doc（老调用方零影响）')
ok(SD.includes('strip().lower() == "item"'), 'A3 view 大小写/空格容错后再比较')
ok(/return \{"rows": rows, "summary": summary, "view": "item"\}/.test(SD), 'A4 item 分支返回 rows+summary+view')
ok(/"view": "doc", "summary"/.test(SD), 'A5 doc 分支也返回 summary（原来连合计都没有）')
ok(SD.includes('JOIN sale_order_items i ON i.order_id = s.id'), 'A6 item 分支真的 JOIN 了商品明细表')
ok(SD.includes('LEFT JOIN products prd ON prd.id = i.product_id'), 'A7 商品名取档案（不留 product_id 裸值）')

/* ── B. 日期比较必须 date() ────────────────────────────────────────────── */
section('B. 日期比较用 date()（否则漏掉当天整天的单）')
ok(SD.includes('date(s.order_date)>=?'), 'B1 起始日用 date() 包一层')
ok(SD.includes('date(s.order_date)<=?'), 'B2 截止日用 date() 包一层')
ok(!/where\.append\("s\.order_date[<>]=?\?"\)/.test(SD), 'B3 没有残留裸字符串比较')
/* 真机实证：date_to=2026-10-25 时 旧=22505 / 新=22506，差的就是那单 2026-10-25 20:18:04 */

/* ── C. received_amount 假列下线 ───────────────────────────────────────── */
section('C. 不再下发 received_amount（22506 单全 0 的假列）')
ok(!SD.includes('s.received_amount'), 'C1 后端 SQL 不再 SELECT received_amount')
ok(!/key: 'received_amount'/.test(fe), 'C2 前端也不再有「已收」列')

/* ── D. 全空字段不上表 ─────────────────────────────────────────────────── */
section('D. item 视图不 SELECT 全空字段（unit / base_qty / base_ratio）')
ok(!/i\.unit,/.test(SD), 'D1 不 SELECT i.unit（142859 行仅 1 行有值）')
ok(!SD.includes('i.base_qty') && !SD.includes('i.base_ratio'), 'D2 不 SELECT base_qty / base_ratio')

/* ── E. summary 全量且字段齐全 ─────────────────────────────────────────── */
section('E. summary 对全部筛选结果求和，10 个字段齐全')
for (const k of ['item_lines', 'doc_with_items', 'item_amount', 'doc_amount', 'amount_gap',
                 'return_lines', 'gift_lines', 'gift_qty', 'docs_without_items',
                 'amount_without_items', 'transfer_docs']) {
  ok(new RegExp('"' + k + '":').test(SD), 'E·' + k + ' 有返回')
}
ok(/JOIN sale_order_items i ON i.order_id = s\.id" \+ w,/.test(SD), 'E12 summary 用同一个 w 驱动（同批数据）')
/* 按语句块切出来判，不要用跨行正则猜 —— 拼接常量在源码文本里隔着引号与换行（v1001 教训）。 */
function blockStart (src, marker) { const i = src.indexOf(marker); return i < 0 ? -1 : i }
function blockTo (src, from, endMarker) { const j = src.indexOf(endMarker, from); return j < 0 ? src.length : j }
{
  const a = blockStart(SD, 's1 = cur.execute')
  const b = blockTo(SD, a, 's2 = cur.execute')
  const blk = a < 0 ? '' : SD.slice(a, b)
  ok(a >= 0 && blk.length > 0, 'E13a summary 语句块能定位到')
  ok(!/LIMIT/.test(blk), 'E13b summary 语句块里没有 LIMIT（全量求和）', '含 LIMIT 就说明 summary 只算了某一页')
}
ok(/amount_gap/.test(SD) && /doc_amount - item_amount/.test(SD), 'E14 两套金额口径的差额由后端算，前端不猜')
ok(/SUM\(CASE WHEN i\.quantity<0 THEN 1 ELSE 0 END\)/.test(SD), 'E15 退货行按 quantity<0 判')
ok(/SUM\(CASE WHEN i\.amount=0 THEN 1 ELSE 0 END\)/.test(SD), 'E16 赠品行按 amount=0 判')
ok(SD.includes("AND s.order_type='transfer'"), 'E17 调拨单张数单独统计（与销售列表同批，但汇总页已排除）')

/* ── F. 前端合计只读 summary ───────────────────────────────────────────── */
section('F. 前端合计只读 summary，绝不按当前页 rows 累加')
ok(fe.includes('d.summary'), 'F1 读取后端 summary')
ok(!/rows\.value\s*\.\s*reduce\(/.test(fe), 'F2 没有对 rows 求和')
ok(!/reduce\(\(a,\s*r\)/.test(fe), 'F3 没有 reduce 累加器')
ok(fe.includes(":kpis=\"kpis\""), 'F4 KPI 走 ReportTable 的 kpis')
ok(fe.includes('const kpis = computed'), 'F5 kpis 是 computed（跟 summary 变）')

/* ── G. 数量用 fmtQty、金额用 fmtNum ──────────────────────────────────── */
section('G. 数量与金额格式分离')
ok(fe.includes('function fmtQty'), 'G1 有 fmtQty')
ok(fe.includes('function fmtNum'), 'G2 有 fmtNum')
ok(/maximumFractionDigits:\s*2,\s*minimum|minimumFractionDigits:\s*0, maximumFractionDigits:\s*2/.test(fe.replace(/\n/g, ' ')), 'G3 fmtQty 最少 0 位小数（不是金额格式）')
ok(!/fmtNum\((?:sum\.value\.)?(?:item_lines|doc_with_items|return_lines|gift_lines|gift_qty|doc_count)/.test(fe), 'G4 计数/数量一律不用金额格式')

/* ── H. 界面必须说清楚的四件事 ─────────────────────────────────────────── */
section('H. 界面说清楚：退货负数行 / 赠品 / 金额差额 / 无明细单')
ok(fe.includes('负数行是退货'), 'H1 点明负数行是退货')
ok(fe.includes('赠品'), 'H2 点明赠品行只计数量不计金额')
ok(fe.includes('amount_gap') && fe.includes('相差'), 'H3 两套金额口径的差额写进脚注')
ok(fe.includes('docs_without_items'), 'H4 无明细单的情况按实际值展示（不是写死 0）')
ok(fe.includes('不设「已收」列'), 'H5 解释为什么没有「已收」列（而不是静默删掉）')

console.log('\n──────────────────────────────')
const total = pass + fail
console.log((fail === 0 ? 'PASS' : 'FAIL') + '  ' + pass + '/' + total)
process.exit(fail === 0 ? 0 : 1)
