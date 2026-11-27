/* v928 护栏：「仅显示有报单」从**只筛行**扩展到**也收列**
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-16）：
 *   「实际业务中部分客户对某些品牌根本不报单，若列级也支持该筛选，用户可先按品牌筛选
 *     （如"新希望"），再点击"仅显示有报单"，即可同时隐藏没有报单的列。列级隐藏的效果需与
 *     现有"仅员工报单"功能的隐藏逻辑保持一致，且不影响原有行级筛选。」
 *
 * 与「仅员工报单」（v2026-1112 / v857）对齐的三条：
 *   ① **单点判据**：全页只有 `unitHiddenByName` 一处决定"这列藏不藏"，模板（表头/表体/
 *      表尾/详情行/两态 colgroup）、ForecastRow（经 ctx.isHiddenUnit）、两态表格总宽全走它；
 *   ② **只隐藏视图**：`cross.units` / `data-c` / 保存载荷 / 合计 / 复制 / 导出一律照旧含全部列；
 *   ③ **两态同判据**：查看态走 colOrderList 的 hidden，改单态走 colgroup + v-show，
 *      但两边的"藏不藏"必须是同一个函数（v884 的几何事故就是两边各算一套）。
 *
 * 本护栏钉九件事：
 *   K. 判据本身（在哪些行里判 / 什么算"报了" / 空集兜底 / 默认关闭时零行为）
 *   L. 唯一实现与四处接线（少一处 = 那一处静默错位或静默不生效）
 *   M. 只读视图纪律（不许动数据、不许动坐标）
 *   N. 行级筛选一字不动（这次只加列级，不改原有筛行）
 *
 * 判别力自证：HG_SRC_ROOT=<v928 改动前副本> 跑出多条 FAIL（K1/K2/K3/K5/K6/L1~L4 必红）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const ROW = path.join(SRC, 'components/forecast/ForecastRow.vue')
for (const f of [F, ROW]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
/* 注释里写满了反例（"别用 cross.rows 判"），不剥掉全是假阳性 */
const strip = t => t
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^[ \t]*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const row = strip(fs.readFileSync(ROW, 'utf8'))

let failed = 0
function ok(cond, msg) {
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failed++ }
}

console.log('\nv928 · 列级「仅显示有报单」')

/* ── K 组：判据 ─────────────────────────────────────────────────────────── */
const iU = src.indexOf('const unitsWithReport = computed')
const iH = src.indexOf('function unitHiddenByName')
const iN = src.indexOf('const hiddenUnitCount = computed')
const judge = (iU >= 0 && iH > iU) ? src.slice(iU, iH) : ''

ok(!!judge, 'K1 存在唯一的列级判据 unitsWithReport（在 unitHiddenByName 之前）')

ok(/if \(!hideZeroReport\.value\) return null/.test(judge),
  'K2 开关关着直接 null —— 默认路径零开销、零行为变化（不勾它时列一列都不能少）')

ok(/if \(!rowFilterPass\(r\)\) continue/.test(judge) && !/for \(const r of cross\.value\.rows\)/.test(judge),
  'K3 判"这批行"必须走 rowFilterPass（品牌/到货周期/列筛选/搜索/仅显示有报单同一把尺子）—— 用 cross.rows 会把别品牌的报单算进新希望这屏')

ok(/Math\.abs\(parseFloat\(q\[u\.name\]\) \|\| 0\) > 0/.test(judge),
  'K4 非零就算报了（负数=减单也是真报单，用 > 0 会把减单列整列藏掉）')

ok(/return shown \? hit : null/.test(judge),
  'K5 筛完 0 行 ⇒ null（不藏列）—— 否则整片客户列一起消失，看起来像数据丢了')

/* ── L 组：唯一实现 + 四处接线 ─────────────────────────────────────────── */
const iEnd = src.indexOf('const hiddenUnitCount = computed', iH)
const impl = (iH >= 0 && iEnd > iH) ? src.slice(iH, iEnd) : ''
ok(!!impl, 'L1 存在单点判据 unitHiddenByName')
ok(/internalOnly\.value && externalSet\.value\.has\(name\)/.test(impl) &&
   /const rep = unitsWithReport\.value/.test(impl) && /return !rep\.has\(name\)/.test(impl),
  'L2 两个开关在同一个函数里合流（仅员工报单 ∨ 这批行里没报单）')
ok(/!unitNameSet\.value\.has\(name\)/.test(impl),
  'L3 主档列 key 必须被 unitNameSet 挡掉 —— 改单态 <col> 拿的是混合 key，漏了这道闸所有主档列都会被藏')

ok(/function unitHidden\(u\) \{ return !!\(u && unitHiddenByName\(u\.name\)\) \}/.test(src),
  'L4 unitHidden 只是转调，不许自己再写一份判据')

ok(/cross\.value\.units\.forEach\(u => cols\.push\(\{ type: 'qty', key: u\.name, label: u\.name, hidden: unitHidden\(u\) \}\)\)/.test(src),
  'L5 查看态 colOrderList 的客户列 hidden 走 unitHidden（表头/表体/表尾/详情行/colgroup 五处共享）')

const editCols = (src.match(/unitHiddenByName\(k\) \? \{ display: 'none', width: '0px' \}/g) || []).length
ok(editCols === 2,
  `L6 改单态两张表（主表 + 合计行）的 <col> 都走同一判据，实测 ${editCols}/2`)
ok(!/internalOnly && externalSet\.has\(k\)/.test(src) && !/internalOnly\.value && externalSet\.value\.has\(k\)/.test(src),
  'L7 不许留内联的旧写法（`internalOnly && externalSet.has(k)`）—— 它只认员工开关，列级隐藏会漏 ⇒ 合计行整段右移（v884 原样复发）')

ok(/editColKeys\.value\.reduce\(\(s, k\) => s \+ \(unitHiddenByName\(k\) \? 0 : colW\(k\)\), 0\)/.test(src),
  'L8 改单态表格总宽与 colgroup 同判据（两处不一致 = 列被拉伸错位）')

const thQty = (src.match(/kind="qty"[\s\S]{0,160}?v-show="!unitHidden\(u\)"/g) || []).length
const footQty = (src.match(/v-show="!unitHidden\(u\)" class="num calc"/g) || []).length
ok(thQty >= 1 && footQty >= 1 && /v-show="!unitHidden\(u\)" class="det-unit"/.test(src),
  'L9 表头 th / 表尾合计 td / 详情行各单元 三处仍共用 unitHidden')

ok(/v-show="!ctx\.isHiddenUnit\(u\)"[\s\S]{0,80}class="qty-cell"/.test(row),
  'L10 行组件的客户格仍走 ctx.isHiddenUnit（与父组件同判据）')

/* ── M 组：只读视图纪律 ─────────────────────────────────────────────────── */
/* 判据里只许"读"，不许"写"：改 units 数组或往 qtyByUnit 里落值，都会把显示层的事变成数据层的事
   （structOps 的 splice 是「新增/删除/拖动列」，那是结构性操作，不在本块内，属正常）。 */
ok(!/cross\.value\.units\s*(=[^=]|\.splice)|qtyByUnit\[[^\]]*\]\s*=[^=]/.test(judge),
  'M1 判据内只读不写（不碰 units 数组、不往 qtyByUnit 落值）⇒ 保存/合计/复制/导出仍含全部列')

ok(/data-c="ctx\.visibleCols\.length \+ ui"/.test(row),
  'M2 客户格的 data-c 仍是「主档列数 + ui」，不因隐藏而重编号（重编号会让写入按错列落库）')

const cnt = src.slice(iN, iN + 460)
ok(/!\(internalOnly\.value && externalSet\.value\.has\(u\.name\)\)/.test(cnt),
  'M3 hiddenUnitCount 只数「因没报单」收起的列，不把仅员工报单藏掉的一起算（两个开关各说各的）')

/* ── N 组：行级筛选一字不动 ─────────────────────────────────────────────── */
ok(/if \(hideZeroReport\.value && rowSum\(r\) <= 0\) return false/.test(src),
  'N1 行级筛选原样保留 —— 本次只加列级，不许顺手改筛行口径')

ok(/只显示有报单的商品行[^"]*客户列/.test(src),
  'N2 开关的悬停说明要讲清「同时收列」（列一列列消失却不解释，会被当成 bug）')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 18 项通过')
process.exit(failed ? 1 : 0)
