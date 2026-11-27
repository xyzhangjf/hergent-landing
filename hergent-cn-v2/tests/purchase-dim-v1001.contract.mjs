/* 采购汇总 P2 两项（v1001）：展开组合汇总 + 展示方式（原单位 / 小单位）
   ────────────────────────────────────────────────────────────────────────
   用户拍板做这两个 P2。两条硬约束来自开工前的生产数据核验（2026-11-25）：

     ① **不能信 purchase_order_items.base_qty**：10005 行里 9994 行 base_ratio 是导入默认 1.0，
        base_qty 恒等于 quantity —— 等于没换算（v997 调拨「折小单位变假精确」同款坑）。
        必须按商品档案三档现值算：unit(最小单位) / medium_unit / large_unit。
        生产核验：513 商品 unit_ratio 全为 1（unit 就是最小单位）、无中/大单位同名歧义、
        medium_ratio 无脏值、仅 2 个商品 large_ratio<=0 需排除。

     ② **160 行折不出来**（明细记「杯/瓶/袋」，档案最小单位是「组/板/包」）⇒ 必须单独计数上报，
        绝不按 1.0 硬折、绝不猜。前端行名带 ⚠，脚注说明未计入。

     A. 后端折算表达式按档案三档、三档都对不上返回 NULL、排除 ratio<=0 的脏换算；
     B. 后端一次返回两套数量（qty_native / qty_base）+ 无法换算行数与件数，前端只切显示不重算；
     C. 后端子维度 sub 白名单 + 不能等于主维度；二级分组用二次查询（不做 N+1）；
     D. 前端默认不展开、换主维度自动收起、子行不参与合计；
     E. 文案：不出现英文缩写、说明业务理由（不是运维口吻）。

   🔴 否定断言前剥 Python # 注释与 JS 注释（否则 docstring / 注释里的说明文字会假红，v999 F3 踩过）。
*/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJ = path.resolve(ROOT, '..')
const BE = path.resolve(PROJ, '.workbuddy', 'remote-erp', 'routers', 'reports.py')
const FE = path.resolve(ROOT, 'src', 'pages', 'reports', 'PurchaseSummary.vue')
const RT = path.resolve(ROOT, 'src', 'components', 'ReportTable.vue')
const read = (p) => fs.readFileSync(p, 'utf8')
const stripPy = (s) => s.replace(/^\s*#.*$/gm, '')
const stripJs = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
const stripPyDoc = (s) => s.replace(/"""[\s\S]*?"""/g, '')

let pass = 0, fail = 0
function ok (c, n, m) { if (c) { pass++; console.log('  ✓ ' + n) } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')) } }
function section (t) { console.log('\n' + t) }

const beRaw = read(BE)
const be = stripPy(beRaw)
const fe = stripJs(read(FE))
const rt = stripJs(read(RT))

function pyFunc (src, name) {
  const start = src.indexOf('def ' + name + '(')
  if (start < 0) return ''
  const rest = src.slice(start)
  const m = rest.match(/\ndef [a-zA-Z_]/)
  return m ? rest.slice(0, m.index) : rest
}
const dimFn = stripPyDoc(pyFunc(be, 'purchase_dim_summary'))
const aggConst = (be.match(/_PURCHASE_AGG\s*=\s*\(([\s\S]*?)\)\n/) || ['', ''])[1]
const qtyExpr = (be.match(/_QTY_BASE_EXPR\s*=\s*\(([\s\S]*?)\)\n/) || ['', ''])[1]

/* ── A 后端折算表达式 ─────────────────────────────────────── */
section('A 后端：折最小单位按商品档案三档现值算')
ok(qtyExpr.includes('prd.unit') && qtyExpr.includes('i.quantity'), 'A1 按商品档案 unit 与明细 unit 比对后折算')
ok(/prd\.medium_unit/.test(qtyExpr) && /prd\.medium_ratio/.test(qtyExpr), 'A2 中单位分支用 medium_ratio')
ok(/prd\.large_unit/.test(qtyExpr) && /prd\.large_ratio/.test(qtyExpr), 'A3 大单位分支用 large_ratio')
ok(/ELSE NULL/.test(qtyExpr), 'A4 三档都对不上返回 NULL（= 无法换算），不按 1 硬折')
ok(/COALESCE\(prd\.medium_ratio,0\)>0/.test(qtyExpr), 'A5 中单位 ratio<=0 的脏换算被排除')
ok(/COALESCE\(prd\.large_ratio,0\)>0/.test(qtyExpr), 'A6 大单位 ratio<=0 的脏换算被排除')
ok(!/base_qty/.test(qtyExpr), 'A7 折算不读单据里的 base_qty（生产该列是导入默认值，无意义）')
ok(!/base_ratio/.test(qtyExpr), 'A8 折算不读单据里的 base_ratio')

/* ── B 后端两套数量 + 无法换算上报 ─────────────────────────── */
section('B 后端：两套数量口径 + 无法换算行数显式上报')
ok(/qty_native/.test(aggConst) && /qty_base/.test(aggConst), 'B1 聚合同时输出原单位量与小单位量')
ok(/qty_unconverted_lines/.test(aggConst), 'B2 无法换算的行数单独计数')
ok(/qty_unconverted_qty/.test(aggConst), 'B3 无法换算的原数量单独计数')
ok(/_QTY_BASE_EXPR/.test(aggConst), 'B4 聚合复用同一折算表达式（不另写一份口径）')
ok(/"qty_base":\s*round/.test(dimFn), 'B5 summary 给出全量折小单位合计（不受分页影响）')
ok(/"qty_unconverted_lines":\s*int/.test(dimFn), 'B6 summary 给出全量无法换算行数')
ok(/COUNT\(DISTINCT p\.id\)/.test(aggConst), 'B7 单数仍按去重订单数（一行多商品不重复计单）')
/* 🔴 真机踩过：_PURCHASE_AGG 末尾漏一个空格 ⇒ 拼成 `qty_unconverted_qtyFROM purchase_orders`，
   静态断言全绿、真机 SQL 直接报 near "purchase_orders" 语法错。拼接常量必须留尾空格。 */
ok(/qty_unconverted_qty\s+"/.test(aggConst), 'B8 聚合常量末尾留空格（否则与 FROM 粘连成语法错）')

/* ── C 后端子维度（展开组合） ──────────────────────────────── */
section('C 后端：展开组合汇总（子维度白名单 + 二次查询）')
ok(/sub:\s*str\s*=\s*""/.test(dimFn), 'C1 端点接受 sub 子维度参数')
ok(/s not in _PURCHASE_DIMS/.test(dimFn), 'C2 子维度必须在白名单内（防注入）')
ok(/s == d/.test(dimFn) && /s = ""/.test(dimFn), 'C3 子维度不能等于主维度（自己展开自己没有意义）')
ok(/GROUP BY parent_name, dim_name/.test(dimFn), 'C4 二级分组一次查完（(主,子) 两列分组，不做 N+1）')
ok(/IN \(\" \+ ph \+ \"\)/.test(dimFn), 'C5 二级查询限定已取到的主组，结果量可控')
ok(/"children"/.test(dimFn), 'C6 主行带 children 子组列表')
ok(/child_map\.setdefault/.test(dimFn), 'C7 子组按主组名归位')
/* 🔴 真机踩过：主维度按品牌、子维度按供应商时，contacts 的 JOIN 只有子维度需要。
   只拼主维度的 JOIN 就会 no such column: c.name —— 子维度自己的 JOIN 必须一并带上。 */
ok(/_PURCHASE_DIMS\[s\]\[1\]/.test(dimFn), 'C8 子维度所需的 JOIN 一并拼进 FROM（否则缺列报错）')

/* ── D 后端：经办人维度在主组/子组都补名 ───────────────────── */
section('D 后端：经办人翻名覆盖主组与子组')
ok(/d == "operator" or s == "operator"/.test(dimFn), 'D1 主维度或子维度是经办人时都补名')
ok(/_apply_operator_names\(all_children/.test(dimFn), 'D2 子组也补名（不与主组共用一份映射）')
ok(/except Exception:\s*\n\s*pass/.test(dimFn), 'D3 补名失败不连坐聚合数字（保留原始 id）')

/* ── E 前端：展示方式切换 ─────────────────────────────────── */
section('E 前端：展示方式切换只切显示、不重算')
ok(/qtyMode/.test(fe) && /'native'/.test(fe) && /'base'/.test(fe), 'E1 提供原单位 / 小单位两种口径')
ok(/qtyMode\.value === 'base' \? r\.qty_base : r\.qty_native/.test(fe), 'E2 行数量按模式取后端已算好的两套值')
ok(!/qty_base\s*\+\s*qty_base|reduce\([^)]*qty/.test(fe), 'E3 前端不对数量做累加（合计走服务端 summary）')
ok(/qty_unconverted_lines/.test(fe), 'E4 前端使用无法换算行数做标注')
ok(/数量\(最小单位\)/.test(fe) && /数量\(原单位\)/.test(fe), 'E5 列名随口径变化，写明是哪套单位')
ok(/不能相加/.test(fe), 'E6 原单位模式明确告知混合单位不可相加')

/* ── F 前端：展开组合汇总 ─────────────────────────────────── */
section('F 前端：展开组合汇总')
ok(/const SUB_FOR\s*=\s*\{/.test(fe), 'F1 每个主维度有默认子维度映射')
ok(/brand:\s*'product'/.test(fe) && /operator:\s*'supplier'/.test(fe), 'F2 品牌/类别/供应商/仓库展开到商品、经办人展开到供应商')
ok(/const sub = ref\(''\)/.test(fe), 'F3 默认不展开')
ok(/sub\.value = ''/.test(fe), 'F4 换主维度自动收起上次的组合（不残留对不上的组合）')
ok(/'└ ' \+ c\.dim_name/.test(fe), 'F5 子行带缩进前缀，能看出从属关系')
ok(/_child: true/.test(fe), 'F6 子行有 _child 标记（供样式与合计隔离）')
ok(/rowClass/.test(rt) && /props\.rowClass \? props\.rowClass\(r\)/.test(rt), 'F7 ReportTable 支持行样式回调（不传则零影响）')
ok(/const subOptions = computed/.test(fe) && /DIMS\.filter\(\(d\) => d\.key !== dim\.value\)/.test(fe),
  'F8 子维度可自由选（除自己外全部），不锁死成固定搭配')

/* ── G 文案 ──────────────────────────────────────────────── */
section('G 文案：业务语言、无英文缩写')
ok(!/\bpp\b|\bQoQ\b|\bMoM\b|\bavg\b|\bSUM\b/.test(fe), 'G1 界面文案无英文缩写')
ok(!/SQL|数据库|索引|字段为空|生产库/.test(fe), 'G2 不出现运维口吻')
ok(/weight|volume|重量/.test(fe), 'G3 重量体积仍按用户拍板不展示（脚注说明）')

console.log('\n══ RESULT: ' + pass + ' 通过 / ' + fail + ' 失败 ══')
process.exit(fail ? 1 : 0)
