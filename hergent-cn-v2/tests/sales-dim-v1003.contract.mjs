/* 销售汇总表（v1003）：对齐舟谱「销售订单汇总表」的多维矩阵口径
   ─────────────────────────────────────────────────────────────
   开工前的生产数据核验（2026-11-26，tenant_1 只读）决定了这一版**能做与不能做**的边界：

     ① **退货不是独立表**，而是同一张销售单里的**负数数量明细行**
        （9681 行 / −¥292651.68 / 涉及 3943 张单）⇒ 退货指标可做，
        且必须满足恒等式：净 = 下单 − 退货。
     ② **出库率做不了**：wh_outbound_orders / wh_outbound_items 各 0 行、delivery_status 22506 行全空。
     ③ **结算口径 4 列做不了**：无结算价字段且 discount 22506 行全 0 ⇒ 与订单口径恒等，是假指标。
     ④ **成本/毛利做不了**：allocated_cost 22506 行全 0、cost_snapshots 0 行。
     ⑤ **小单位切换做不了**：sale_order_items.unit 142858 行全空（仅 1 行有值）。
        但数量本身已是档案最小单位（反推单价 ≈ products.sale_price）⇒ 只给数量 + 标注，不做假开关。
     ⑥ 维度只收录**有真实数据**的：客户/业务员/仓库 100%、片区与渠道各 98.9%、品牌与类别近 100%；
        部门 0/22506、标签全空 ⇒ 不列。

   A. 后端维度白名单（防注入）+ 只收录有数据的维度；子维度白名单且不能等于主维度；
   B. 后端退货口径：负数行取绝对值、下单取正数行、净=全部行；排除调拨与已取消；日期用 date()；
   C. 后端 JOIN 按「主维度 + 子维度」合并去重；聚合常量末尾必须有空格（v1001 真机语法错）；
   D. 后端 summary 全量求和（不受 limit），并显式报出被排除的调拨单数；
   E. 前端合计只读 summary、绝不按当前页 rows 累加；数量用 fmtQty、金额用 fmtNum，不许混；
   F. 三处登记（路由 + PAGE_RULES + Shell 侧栏）缺一不可；
   G. 刻意不做的列不得被后人偷偷加上（出库率/结算/成本毛利/小单位开关）。

   🔴 否定断言前先剥注释与 docstring，否则说明文字会假红（v999 F3 踩过）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'SalesDimSummary.vue')
const ROUTER = path.resolve(ROOT, 'src', 'router', 'index.js')
const PAGES = path.resolve(ROOT, 'src', 'constants', 'pages.js')
const SHELL = path.resolve(ROOT, 'src', 'components', 'Shell.vue')
const API = path.resolve(ROOT, 'src', 'api', 'modules.js')

const read = (p) => fs.readFileSync(p, 'utf8')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')
const stripJs = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
const stripPyDoc = (s) => s.replace(/"""[\s\S]*?"""/g, '')
const stripHtmlComment = (s) => s.replace(/<!--[\s\S]*?-->/g, '')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }
function section (t) { console.log('\n' + t) }

const be = stripPy(read(BE))
const fe = stripJs(stripHtmlComment(read(FE)))
const rt = stripJs(read(ROUTER))
const pages = stripJs(read(PAGES))
const shell = stripJs(read(SHELL))
const api = stripJs(read(API))

function pyFunc (src, name) {
  const start = src.indexOf('def ' + name + '(')
  if (start < 0) return ''
  const rest = src.slice(start)
  const m = rest.match(/\ndef [a-zA-Z_]/)
  return m ? rest.slice(0, m.index) : rest
}
const dimFn = stripPyDoc(pyFunc(be, 'sales_dim_summary'))
const dimsBlock = (be.match(/_SALES_DIMS\s*=\s*\{([\s\S]*?)\n\}/) || ['', ''])[1]
const aggRaw = (be.match(/_SALES_AGG\s*=\s*\(([\s\S]*?)\n\)/) || ['', ''])[1]

/* ── A 维度白名单 ─────────────────────────────────────────── */
section('A 后端：维度白名单（只收录有真实数据的）')
ok(dimFn.length > 0, 'A1 端点 sales_dim_summary 存在')
for (const k of ['product', 'brand', 'category', 'customer', 'region', 'channel', 'salesperson', 'warehouse']) {
  ok(new RegExp('"' + k + '"\\s*:').test(dimsBlock), 'A2 收录维度 ' + k)
}
ok(!/"department"\s*:/.test(dimsBlock), 'A3 不收录部门（sale_orders.department 0/22506，假维度）')
ok(!/"tags?"\s*:/.test(dimsBlock), 'A4 不收录标签（contacts.tags / products.tags 全空）')
ok(dimFn.includes('d not in _SALES_DIMS'), 'A5 主维度走白名单校验（防 SQL 注入）')
ok(/s not in _SALES_DIMS or s == d/.test(dimFn), 'A6 子维度也走白名单，且不得等于主维度')

/* ── B 退货口径 ───────────────────────────────────────────── */
section('B 后端：退货 = 同一张单里的负数明细行')
ok(/i\.quantity<0 THEN -i\.quantity/.test(aggRaw), 'B1 退货量取负数行绝对值（不是另查退货表）')
ok(/i\.quantity>=0 THEN i\.quantity/.test(aggRaw), 'B2 下单量取正数行')
ok(/SUM\(i\.quantity\)/.test(aggRaw), 'B3 净销量 = 全部行合计（退货自然抵减）')
ok(/i\.amount<0 THEN -i\.amount/.test(aggRaw), 'B4 退货金额取负数行绝对值')
ok(/SUM\(i\.amount\)/.test(aggRaw), 'B5 净销售额 = 全部行合计')
ok(dimFn.includes("o.order_type!='transfer'"), 'B6 排除调拨单（251 张、金额恒 0，只污染单数）')
ok(dimFn.includes("o.status!='cancelled'"), 'B7 排除已取消')
ok(/date\(o\.order_date\)>=\?/.test(dimFn) && /date\(o\.order_date\)<=\?/.test(dimFn),
   'B8 日期用 date(order_date) 比较（字段带时分秒，字符串直比会漏单）')

/* ── C 拼接与 JOIN ────────────────────────────────────────── */
section('C 后端：拼接安全（v1001 两次真机事故的护栏）')
// 聚合常量必须以 " " 结尾，否则拼进 base 会变成 "...amount_netFROM sale_orders"
const aggTail = (be.match(/_SALES_AGG\s*=\s*\([\s\S]*?\)\n/) || [''])[0]
ok(/"\s*\n\)/.test(aggTail), 'C1 聚合常量末尾带空格（防与 FROM 粘连成语法错）')
ok(/if _sub_join and _sub_join not in join_parts/.test(dimFn), 'C2 子维度 JOIN 与主维度合并去重')
ok(/if s and rows:/.test(dimFn), 'C3 展开组合仅在已取到主组时二次查询')
ok(dimFn.includes('IN ('), 'C4 二级分组限定 top 主组（不做 N+1）')
ok(/GROUP BY parent_name, dim_name/.test(dimFn), 'C5 二级分组按 (主,子) 两列')
ok(dimFn.includes('child_map.setdefault') && dimFn.includes('r["children"]'), 'C6 子行按主组名归位')

/* ── D 服务端全量合计 ─────────────────────────────────────── */
section('D 后端：summary 全量求和（不受 limit 截断）')
ok(/s1 = cur\.execute/.test(dimFn), 'D1 汇总单独一次查询')
ok(dimFn.includes('"order_count": int(s1[0]'), 'D2 order_count 取汇总值')
ok(dimFn.includes('"amount_gross": round(float(s1[5]'), 'D3 销售金额取汇总值')
ok(dimFn.includes('"amount_return": round(float(s1[6]'), 'D4 退货金额取汇总值')
ok(dimFn.includes('"amount_net": round(float(s1[7]'), 'D5 净销售额取汇总值')
ok(dimFn.includes('"transfer_excluded": int(tf[0]'), 'D6 显式报出被排除的调拨单数（差异可见）')

/* ── E 前端口径 ───────────────────────────────────────────── */
section('E 前端：合计只读 summary、格式不混用')
ok(/if \(dd\.summary\) dimSum\.value = dd\.summary/.test(fe), 'E1 合计取后端 summary（全量，非当前页）')
ok(!/reduce\([^)]*(amount|qty)/.test(fe), 'E2 前端不累加金额/数量')
ok(/amount_gross/.test(fe) && /amount_net/.test(fe) && /amount_return/.test(fe), 'E3 三个金额列都取后端字段')
ok(/fmtQty/.test(fe) && /minimumFractionDigits: 0/.test(fe), 'E4 计数/数量用 fmtQty（最少 0 位）')
ok(!/fmtNum\(dimSum\.value\.(order_count|item_lines|qty_)/.test(fe), 'E5 计数不交给金额格式（662 不显示成 662.00）')
ok(fe.includes('VALID_DIM') && fe.includes('initFromUrl'), 'E6 维度/组合可从地址栏还原')
ok(/dim\.value !== DEFAULT_DIM/.test(fe), 'E7 默认维度不写进地址栏（链接干净）')
ok(fe.includes('router.replace'), 'E8 用 replace 同步，不污染后退历史')
/* 真机踩到：同一路由只改 query 时组件被复用、onMounted 不重跑 ⇒ 页面停在旧维度。
   必须再听一次 query，且加「状态真变了才取数」，否则 syncUrl 自己写的 replace 会造成取数循环。 */
ok(/watch\(\(\) => route\.query/.test(fe), 'E9 监听路由 query 变化（同路由改参数也要重取）')
ok(/initFromUrl\(\)[\s\S]{0,120}if \(dim\.value \+ '\|' \+ sub\.value !== before\) load\(\)/.test(fe),
   'E10 query 变化后仅在维度/组合真的变了才重新取数（防取数循环）')

/* ── F 三处登记 ───────────────────────────────────────────── */
section('F 路由 / 权限 / 侧栏 三处登记')
ok(/path: 'reports\/sales-dim'/.test(rt), 'F1 router 注册 reports/sales-dim')
ok(rt.includes('ReportsSalesDim'), 'F2 router 有对应动态导入')
ok(/'\/reports\/sales-dim':\s*\{[^}]*module: 'reports'/.test(pages), 'F3 PAGE_RULES 登记且归 reports 模块')
ok(/'\/reports\/sales-dim':\s*\{[^}]*roles: REPORT_VIEWER_ROLES/.test(pages), 'F4 PAGE_RULES 给到报表可见角色')
ok(/path: '\/reports\/sales-dim'/.test(shell), 'F5 Shell 侧栏有入口')
ok(shell.includes("name: '销售汇总表'"), 'F6 侧栏名字与 PAGE_RULES / meta.title 一致')
ok(shell.includes("name: '销售订单汇总表'"), 'F7 原「销售订单汇总表」入口仍在（不替换、只新增）')
ok(/salesDimSummary:/.test(api), 'F8 api 封装存在')

/* ── G 刻意不做的列不得被偷加 ─────────────────────────────── */
section('G 无数据支撑的列刻意不做（防以后有人偷加假列）')
/* 只查**列定义块**与**KPI 块**，不查脚注：脚注里本来就要写「这几列本期不做、原因是没数据」，
   拿整份文件做否定断言会把那句正当说明判成假红（v999 F3 同类）。
   🔴 v1005 起列定义改成 `computed(() => { const cols = [...]; if (...) cols.push(...); return cols })`
   —— 条件列（片区/渠道笔单价只在客户维度出现）必须被这段范围覆盖，所以改成按「起点→KPI 起点」切片，
   不再依赖 `\n])` 收尾（结构一改就取不到，v1005 踩过：G0 假红）。 */
const _colStart = fe.indexOf('const columns = computed')
const _kpiStart = fe.indexOf('const kpis = computed')
const _kpiEnd = fe.indexOf('function fmtQty')
const colsBlock = (_colStart >= 0 && _kpiStart > _colStart) ? fe.slice(_colStart, _kpiStart) : ''
const kpiBlock = (_kpiStart >= 0 && _kpiEnd > _kpiStart) ? fe.slice(_kpiStart, _kpiEnd) : ''
ok(colsBlock.length > 0 && kpiBlock.length > 0, 'G0 能取到列定义与 KPI 定义')
ok(!/出库率/.test(colsBlock + kpiBlock), 'G1 列与 KPI 中不出「出库率」（无出库量分母）')
ok(!/结算数量|结算金额|结算价/.test(colsBlock + kpiBlock), 'G2 列与 KPI 中不出结算口径（与订单口径恒等，是假指标）')
ok(!/成本|毛利/.test(colsBlock + kpiBlock), 'G3 列与 KPI 中不出成本/毛利（成本字段全 0）')
ok(!/qtyMode/.test(fe), 'G4 不做单位切换开关（明细 unit 全空，折不出来）')
ok(!/SUM\(|SQL|数据库|索引/.test(fe), 'G5 界面文案不出现技术黑话')
ok(/本期不做/.test(fe) && /没有|全为 0|全空/.test(fe), 'G6 脚注必须如实说明为什么不做（不是静默省略）')

console.log('\n══ RESULT: ' + pass + ' 通过 / ' + fail + ' 失败 ══')
process.exit(fail ? 1 : 0)
