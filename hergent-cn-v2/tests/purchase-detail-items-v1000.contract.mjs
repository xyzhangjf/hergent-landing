/* 采购明细报表补到「单据×商品行」级（v1000 / B）
   ────────────────────────────────────────────────────────────────────────
   生产实证（只读，2026-11-25）：tenant_1 采购单头金额合计 ¥9,223,220.05，
   purchase_order_items 明细金额合计仅 ¥8,324,287.32，差约 ¥89.8 万 —— 因为有
   79 张早期导入单只有单头金额、没有商品明细行。若把明细报表改成按商品行聚合，
   合计会「少 89 万」，老板会以为系统丢了数据。所以本轮钉死：

     A. 后端 /reports/purchase-detail 加 view=item 分支，JOIN purchase_order_items，
        输出单据×商品行（商品名/数量/单位/单价/成交金额/仓库）；
     B. summary 由同一 WHERE 驱动、全量（不受 limit 影响），并显式给出
        无明细历史单的数量与金额（差额来源），前端照实标注，绝不编数；
     C. received_qty 生产全 0，不 SELECT、不展示（同 received_amount 假列铁律）；
     D. 前端保留 view=doc 向下兼容，新增「按商品行 / 按单据」切换，
        合计读服务端 summary、不按本页 rows 求和；
     E. 文案业务语言、无英文缩写、重量/体积无数据不展示。

   🔴 否定断言前剥 Python # 注释与 JS // 注释（改动说明必然引用旧写法，否则自我命中）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'PurchaseDetail.vue')
const read = (p) => fs.readFileSync(p, 'utf8')

const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')
const stripJs = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')

let pass = 0
let fail = 0
function ok(cond, name, msg) {
  if (cond) { pass++; console.log('  ✓ ' + name) }
  else { fail++; console.log('  ✗ ' + name + (msg ? ' — ' + msg : '')) }
}
function section(t) { console.log('\n' + t) }

const beRaw = read(BE)
const be = stripPy(beRaw)
const feRaw = read(FE)
const fe = stripJs(feRaw)

// 截取 purchase_detail 函数体（到下一个顶层 def）
function pyFunc(src, name) {
  const start = src.indexOf('def ' + name + '(')
  if (start < 0) return ''
  const rest = src.slice(start)
  const m = rest.match(/\ndef [a-zA-Z_]/)
  return m ? rest.slice(0, m.index) : rest
}
const pd = pyFunc(be, 'purchase_detail')

section('A. 后端 view=item 分支')
ok(/def purchase_detail\([\s\S]*?view:\s*str\s*=\s*"doc"/.test(be), 'A1 端点声明 view 参数，默认 doc 向下兼容')
ok(/str\(view[^)]*\)\.strip\(\)\.lower\(\)\s*==\s*"item"/.test(pd), 'A2 有 view=item 分支')
ok(/JOIN purchase_order_items i ON i\.order_id\s*=\s*p\.id/.test(pd), 'A3 JOIN 商品明细行')
ok(/COALESCE\(prd\.name, '商品#' \|\| i\.product_id\) product/.test(pd), 'A4 商品名解析，缺失退回 商品#id（不编造）')
ok(/i\.quantity[\s\S]*?i\.unit[\s\S]*?i\.unit_price[\s\S]*?i\.amount/.test(pd), 'A5 输出数量/单位/单价/金额')
ok(/"view":\s*"item"/.test(pd) && /"view":\s*"doc"/.test(pd), 'A6 双视图都在返回值中标明 view')

section('B. summary 全量 + 差额诚实')
ok(/SELECT count\(\*\) item_lines, count\(DISTINCT p\.id\) doc_with_items/.test(pd), 'B1 summary 统计明细行数与涉及单据数')
ok(/COALESCE\(SUM\(i\.amount\),0\) item_amount/.test(pd), 'B2 明细金额来自 i.amount 求和')
ok(/NOT EXISTS \(SELECT 1 FROM purchase_order_items i WHERE i\.order_id = p\.id\)/.test(pd), 'B3 单独统计无明细历史单')
ok(/docs_without_items/.test(pd) && /amount_without_items/.test(pd), 'B4 输出无明细单数量与金额（差额来源）')
ok(/params\s*\+\s*\[limit\]/.test(pd) && !/summary[\s\S]{0,80}LIMIT/.test(pd), 'B5 limit 只作用于 rows，summary 不受分页影响')
ok(!/SUM\(p\.total_amount\)[\s\S]{0,40}item_amount/.test(pd), 'B6 item_amount 不用单头金额冒充（防 89 万差额被掩盖）')

section('C. 不展示满屏假列')
ok(!/i\.received_qty/.test(pd), 'C1 后端不 SELECT received_qty（生产全 0）')
ok(!/weight|volume/i.test(fe), 'C2 前端不展示重量/体积（无有效数据）')

section('D. 前端双视图 + 服务端合计')
ok(/view === 'item'/.test(fe) && /view === 'doc'/.test(fe), 'D1 前端两视图分支')
ok(/switchView\('item'\)/.test(fe) && /switchView\('doc'\)/.test(fe), 'D2 有视图切换按钮')
ok(/'view=' \+ view\.value/.test(fe), 'D3 view 参数拼进请求 query')
ok(/if \(d && d\.summary\) sum\.value = d\.summary/.test(fe), 'D4 合计读服务端 summary')
ok(/kpis[\s\S]*?fmtNum\(sum\.value\.item_amount\)/.test(fe), 'D5 KPI 金额来自 summary 而非本页 rows')
ok(!/rows\.value\.reduce/.test(fe) && !/\.reduce\(/.test(fe), 'D6 前端不按本页 rows 求和')

section('E. 差额标注 + 文案')
ok(/docs_without_items/.test(fe) && /amount_without_items/.test(fe), 'E1 前端展示无明细单数量与金额')
ok(/只有单据金额、未记录商品明细/.test(fe), 'E2 差额原因用业务语言解释')
ok(/非系统少算/.test(fe), 'E3 明确告知不是系统算错')
ok(!/\b(pp|avg|QoQ|MoM|delta|mo)\b/i.test(fe), 'E4 无英文缩写')

console.log('\n══ RESULT: ' + pass + ' 通过 / ' + fail + ' 失败 ══')
process.exit(fail ? 1 : 0)
