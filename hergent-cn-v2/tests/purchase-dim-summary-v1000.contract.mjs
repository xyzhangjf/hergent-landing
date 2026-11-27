/* 采购汇总表升级多维（v1000 / A）
   ────────────────────────────────────────────────────────────────────────
   用户拍板：明细口径 + 显式标注差额；不放重量/体积/成本差额列。

     A. 后端新端点 /reports/purchase-dim-summary，维度白名单（防 SQL 注入），
        只收录生产有真实数据的 6 维（部门 741 单仅 1 单有值、二级类别全空 ⇒ 不列假维度）；
     B. 金额取商品明细 i.amount（明细口径）；summary 全量 + 单列无明细历史单（89 万差额来源）；
     C. users 在主库、租户库无此表 ⇒ 经办人维度不 JOIN users，端点内另开主库只读连接补名；
     D. 前端 6 维切换、合计读服务端 summary、差额照实标注、按状态小表保留不丢；
     E. 不展示重量/体积/成本差额、无英文缩写。

   🔴 否定断言前剥 Python # 注释与 JS 注释。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'PurchaseSummary.vue')
const API = path.resolve(ROOT, 'src', 'api', 'modules.js')
const read = (p) => fs.readFileSync(p, 'utf8')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')
const stripJs = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }
function section (t) { console.log('\n' + t) }

const be = stripPy(read(BE))
const fe = stripJs(read(FE))
const api = stripJs(read(API))
function pyFunc (src, name) {
  const start = src.indexOf('def ' + name + '(')
  if (start < 0) return ''
  const rest = src.slice(start)
  const m = rest.match(/\ndef [a-zA-Z_]/)
  return m ? rest.slice(0, m.index) : rest
}
const dimFn = pyFunc(be, 'purchase_dim_summary')
/* v1001 把聚合列与经办人补名抽成了独立常量/函数（端点里只剩引用）。断言该去哪儿找就得去哪儿找，
   不能因为字面串搬走就把护栏删掉 —— 钉的是"金额取明细、单数去重、跨库只读补名"这些事实本身。 */
const aggConst = (be.match(/_PURCHASE_AGG\s*=\s*\(([\s\S]*?)\)\n/) || ['', ''])[1]
const opNameFn = pyFunc(be, '_operator_names')
const opApplyFn = pyFunc(be, '_apply_operator_names')
const aggAll = dimFn + '\n' + aggConst

section('A. 后端维度白名单')
ok(/def purchase_dim_summary\(/.test(be), 'A1 新增 purchase_dim_summary 端点')
ok(/@router\.get\("\/reports\/purchase-dim-summary"\)/.test(be), 'A2 路由注册')
ok(/_PURCHASE_DIMS\s*=/.test(be), 'A3 维度白名单常量存在')
for (const d of ['product', 'brand', 'category', 'supplier', 'warehouse', 'operator']) {
  ok(new RegExp('"' + d + '"\\s*:').test(be), 'A4 白名单含 ' + d)
}
ok(!/"department"/.test(be) && !/"category_l2"/.test(be), 'A5 不列无数据假维度（部门/二级类别）')
ok(/if d not in _PURCHASE_DIMS/.test(dimFn), 'A6 非白名单维度被拒（防注入）')
ok(/group_expr, join_sql = _PURCHASE_DIMS\[d\]/.test(dimFn), 'A7 分组表达式只从白名单取，不拼用户输入')

section('B. 明细口径 + 差额')
ok(/JOIN purchase_order_items i ON i\.order_id = p\.id/.test(dimFn), 'B1 JOIN 商品明细')
ok(/COALESCE\(SUM\(i\.amount\),0\) AS amount/.test(aggAll), 'B2 分组金额取明细成交额')
ok(/COALESCE\(SUM\(i\.quantity\),0\) AS qty_native/.test(aggAll), 'B3 输出数量列（v1001 起名为原单位量）')
ok(/COUNT\(DISTINCT p\.id\) AS order_count/.test(aggAll), 'B4 单据数按单据去重（非明细行数）')
ok(/NOT EXISTS \(SELECT 1 FROM purchase_order_items i WHERE i\.order_id=p\.id\)/.test(dimFn), 'B5 统计无明细历史单')
ok(/docs_without_items/.test(dimFn) && /amount_without_items/.test(dimFn), 'B6 差额字段输出')
ok(/params \+ \[limit\]/.test(dimFn) && !/summary[\s\S]{0,100}LIMIT/.test(dimFn), 'B7 summary 全量不受 limit 影响')

section('C. 经办人跨库补名')
ok(/"operator":\s*\([^)]*operator_id/.test(be), 'C1 经办人按 operator_id 分组，不 JOIN users')
ok(!/LEFT JOIN users/.test(be), 'C2 不在租户库 JOIN users（租户库无此表）')
ok(/db\.sqlite3\.connect\("file:" \+ db\.DB_PATH \+ "\?mode=ro"/.test(opNameFn), 'C3 主库只读连接补名（mode=ro）')
ok(/display_name, username FROM users/.test(opNameFn), 'C4 主库取 display_name/username（铁律列名）')
ok(/\.isdigit\(\)/.test(opApplyFn) && /NULLIF\(CAST\(p\.operator_id AS TEXT\)/.test(be), 'C5 数字 id 翻名、文本人名原样保留（operator_id 存人名）')
ok(/"人员 #" \+ k/.test(opApplyFn) && /names\.get\(k\) or/.test(opApplyFn), 'C6 数字 id 查不到名字保留 人员#id，不编造')

section('D. 前端多维切换 + 服务端合计')
ok(/const DIMS = \[/.test(fe), 'D1 维度列表存在')
ok(/purchaseDimSummary/.test(api), 'D2 API 层新增端点')
ok(/switchDim/.test(fe) && /ps-dim-btn/.test(fe), 'D3 维度切换按钮')
ok(/reportsApi\.purchaseDimSummary\(qsStr\(dim\.value, sub\.value\)\)/.test(fe), 'D4 切换传 dim 参数（v1001 起同时传 sub）')
ok(/reportsApi\.purchaseSummary\(qsStr\(\)\)/.test(fe), 'D5 按状态小表仍走原端点（信息不丢）')
ok(/dd\.summary/.test(fe) && /dimSum\.value = dd\.summary/.test(fe), 'D6 合计读服务端 summary')
ok(!/\.reduce\(/.test(fe), 'D7 前端不按本页 rows 求和')
ok(/Promise\.all/.test(fe), 'D8 两个端点并行拉取')
ok(/非系统少算/.test(fe) && /docs_without_items/.test(fe), 'D9 差额照实标注')

section('E. 假列与文案')
// 脚注里「重量、体积、成本差额当前无有效数据，暂不展示」是**说明**，不是列；先剥掉该行再查列定义
const feNoNote = fe.replace(/重量、体积、成本差额[^\n]*/g, '')
ok(!/weight|volume|成本差额/.test(feNoNote), 'E1 不展示重量/体积/成本差额列')
ok(/暂不展示/.test(fe), 'E2 明示无有效数据暂不展示')
ok(!/\bpp\b|QoQ|MoM|\bavg\b/i.test(fe), 'E3 无英文缩写')

console.log('\n══ RESULT: ' + pass + ' 通过 / ' + fail + ' 失败 ══')
process.exit(fail ? 1 : 0)
