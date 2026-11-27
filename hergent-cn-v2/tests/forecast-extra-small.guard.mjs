/* v895 护栏：「加减单」列改成**小单位**、取整改**向下**（可整期切向上）
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-15）：
 *   ① 「把『加单（箱）』改成『加减单（小单位）』，以小单位来加减单」；
 *   ② 「最终下单……不够整箱**向下**取整，并在加减单列把减掉的量**预填**进去，负数红字；
 *      点分摊后自动把预填数字填入面板『本期加单总量』」；
 *   ③ 「有的用户习惯向上取整，分摊面板里能不能提供一个向上取整按钮」；
 *   ④ 「分摊按钮……改成只在这两种情况出现：系统预填了数字 / 用户手填了加减单」。
 *
 * 这一改的**唯一地基**是一条恒等式（B = 报单量小单位、pc = 每箱数、E = 加减单）：
 *        F = 取整(B ÷ pc)          E = F × pc − B          ⇒  F × pc = B + E
 * 它同时被四处消费：格子显示、表尾合计、保存载荷、分摊结果。任何一处自己算一遍，
 * 四条路就会给出四个数（用户 2026-09-19 / 10-24 两次报障都是这么来的）。
 *
 * 所以本护栏只钉「谁都不许自己算」，逐条对应下面的断言：
 *   A. 取整只有一个实现（calc.js 的 roundBoxToInt），方向只由 roundDirOf 决定；
 *   B. 预填是**派生值**，绝不写进 r.extraQty（写进去就与手填打架、报单量一改就过期）；
 *   C. 保存载荷只走 extraSaveBox（有手工值原样、否则显示值 ÷ pc）；
 *   D. 分摊按钮的判据看 extraShowSmall（含预填），不看 r.extraQty；
 *   E. 面板说的是**小单位**、后端契约仍是**箱** ⇒ totalDelta/emit 两头各换算一次，且只这一次。
 *
 * 判别力自证：HG_SRC_ROOT=<v894 旧源码副本> 跑出多条 FAIL / exit 1（旧版列头还是「加单(箱)」）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const CALC = path.join(SRC, 'utils/forecast/calc.js')
const F = path.join(SRC, 'pages/Forecast.vue')
const PANEL = path.join(SRC, 'components/forecast/AllocPanel.vue')
const ROW = path.join(SRC, 'components/forecast/ForecastRow.vue')
for (const f of [CALC, F, PANEL, ROW]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
/* 注释里写满了「反例说明」（"旧实现是 Math.ceil"），扫进去全是假阳性 —— 一律剥掉再判 */
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const calc = strip(fs.readFileSync(CALC, 'utf8'))
const src = strip(fs.readFileSync(F, 'utf8'))
const panel = strip(fs.readFileSync(PANEL, 'utf8'))
const row = strip(fs.readFileSync(ROW, 'utf8'))

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}
const slice = (text, startRe, endRe) => {
  const i = text.search(startRe)
  if (i < 0) return ''
  const rest = text.slice(i)
  const j = endRe ? rest.search(endRe) : -1
  return j > 0 ? rest.slice(0, j) : rest
}
const count = (text, re) => (text.match(re) || []).length

console.log('v895 · 加减单(小单位) + 向下取整 + 预填')

/* ---------- A. 取整只有一个实现、方向只有一个判据 ---------- */
const rnd = slice(calc, /function roundBoxToInt/, /function nearestBox/)
ok(rnd.length > 40 && /dir === 'up' \? Math\.ceil\(v - 1e-9\) : Math\.floor\(v \+ 1e-9\)/.test(rnd),
  'A1 roundBoxToInt 是取整的唯一实现（向上 ceil / 向下 floor，带 ±1e-9 浮点护栏）')
const fq = slice(calc, /export const rowFinalQty/, /^}$/m)
ok(fq.length > 300, 'A2 找到 rowFinalQty 块', `len=${fq.length}`)
ok(/const dir = roundDirOf\(r\)/.test(fq), 'A3 rowFinalQty 的方向取 roundDirOf(r)（商品级/整期开关都写 r.roundDir）')
ok(/if \(rowHasAlloc\(r\)\) return roundBoxToInt\(rowBoxes\(r\), dir\)/.test(fq),
  'A4 已叠加分摊时只取整、不再叠手工值（v661 的老坑：同一笔加单算两遍）')
ok(/if \(man\) return nearestBox\(\(B \+ man\) \/ pc, dir\)/.test(fq),
  'A5 手工值按**意图就近**对齐整箱（用户填 +10 瓶不能被向下取整成少订）')
ok(!/Math\.ceil|Math\.floor/.test(fq.replace(/roundBoxToInt|nearestBox/g, '')),
  'A6 rowFinalQty 内不再有第二处 ceil/floor（取整只走上面两个函数）')
ok(/export const roundDirOf = \(r\) => \(r && r\.roundDir === 'up' \? 'up' : 'down'\)/.test(calc),
  'A7 缺省方向 = 向下（v895 拍板；旧行为向上）')

/* ---------- B. 预填是派生值：不写字段 ---------- */
const pre = slice(calc, /export const prefillExtraSmall/, /export const extraIsAuto/)
ok(/if \(rowHasAlloc\(r\)\) return 0/.test(pre),
  'B1 有分摊时预填返 0（分摊已把差额写进门店列，再预填＝算两遍）')
ok(/Math\.round\(F \* pc - B\)/.test(pre), 'B2 预填 = F×pc − B（与最终下单同一把尺子）')
ok(/export const extraShowSmall/.test(calc), 'B3 加减单列的显示值收口在 extraShowSmall')
const show = slice(calc, /export const extraShowSmall/, /export const extraAlignSmall/)
ok(/if \(rowHasAlloc\(r\)\) return Math\.round\(allocSum\(r\)\)/.test(show),
  'B4 显示优先级：分摊 > 手工 > 预填（分摊最前，否则同一笔差额算两遍）')
ok(!/extraQty\s*\*\=|r\.extraQty\s*=/.test(calc),
  'B5 calc.js 里没有任何「把预填写回字段」的赋值（预填是派生值）')

/* ---------- C. 保存载荷只走 extraSaveBox ---------- */
ok(/extra_qty: extraSaveBox\(r\)/.test(src),
  'C1 保存汇总表的 extra_qty 走 extraSaveBox（预填没写字段，直接读 r.extraQty 会存成 0）')
ok(!/extra_qty: Number\(r\.extraQty\)/.test(src),
  'C2 旧的 `extra_qty: Number(r.extraQty) || 0` 已删除')
const save = slice(calc, /export const extraSaveBox/, /export const rowFinalQty/)
ok(/if \(man && !extraIsAuto\(r\)\) return man/.test(save),
  'C3 有手工值时保存原值（已是箱，不来回换算，避免 0.333→8→0.333 漂移）')
ok(/Math\.round\(s \/ pc \* 1e6\) \/ 1e6/.test(save),
  'C4 否则存 显示值 ÷ pc（库表/后端都按箱，4368 行历史零迁移）')

/* ---------- D. 分摊按钮判据：先有量、再有人 ---------- */
const hat = slice(src, /function hasAllocTarget/, /^}$/m)
ok(hat.length > 50, 'D1 找到 hasAllocTarget')
ok(/if \(!\(extraShowSmall\(r\) > 0\.5\)\) return false/.test(hat),
  'D2 只有**加单**才出按钮（v915：`> 0.5`，不是 `|加减单| ≥ 0.5` —— 减单不分摊）')
ok(/extraShowSmall\(r\)/.test(hat) && !/Number\(r\.extraQty\)/.test(hat),
  'D3 判据取 extraShowSmall（含预填），不读 r.extraQty')

/* ---------- E. 面板：说小单位、契约仍是箱 ---------- */
ok(/totalDelta: allocToBox\(_allocNum\(allocTotalRaw\.value\)\)/.test(panel),
  'E1 预演下发前 ÷ pc（后端 allocate 只认箱）')
ok(/extraQty: allocToBox\(_amt\)/.test(panel),
  'E2 回填给父级的 extraQty 折回箱（父级直接赋 row.extraQty，不做第二次换算）')
ok(/allocTotalRaw\.value = String\(Math\.max\(0, Math\.round\(extraShowSmall\(row\)\)\)\)/.test(panel),
  'E3 开窗带入格子此刻的显示值，且**只带加单部分**（v915：减单带进来就是引导用户做错事）')
ok(/function allocRoundTotal\(dir\)/.test(panel) && /allocRoundTotal\('up'\)/.test(panel),
  'E4 面板保留「按整箱向上」一键按钮（v915 起「向下」已撤：它的结果是减单，分不了）')
ok(!/allocRoundTotal\('down'\)/.test(panel),
  'E4b 面板里不许再出现「按整箱向下」按钮（点不了的按钮 = 假旋钮）')
ok(/const box = dir === 'up' \? Math\.ceil\(B \/ pc - 1e-9\) : Math\.floor\(B \/ pc \+ 1e-9\)/.test(panel),
  'E5 按钮的算法与格子预填同源（F×pc − B），不是第二套凑整')
ok(!/large_ratio/.test(panel),
  'E6 面板不再用 product.large_ratio 换算（按中单位报单的行 pc = lr/mr ≠ lr，会整倍错）')

/* ---------- F. 文案：全站不许再叫「加单(箱)」 ---------- */
ok(!/加单\(箱\)/.test(src) && !/加单\(箱\)/.test(panel),
  'F1 「加单(箱)」已全站清除（列头/口径说明/悬停/面板表头）')
ok(/<th class="num calc-th extra" scope="col">加减单\(小单位\)/.test(src),
  'F2 查看态列头已是「加减单(小单位)」（用户原话的落点）')
ok(/class="cell-input cell-qty"[\s\S]{0,200}extraShowSmall\(row\)/.test(row),
  'F3 编辑格显示值取 extraShowSmall（受控输入，不是裸 r.extraQty）')
ok(/extra-auto/.test(row) && /cell-minus/.test(row),
  'F4 预填态有独立样式（extra-auto）且负数有 cell-minus（红字）')

/* ---------- G. v896：小单位不可拆 / 按钮高亮 / 回填着色与悬停 ---------- */
ok(/export function intAllocSmall\(list\)/.test(calc) && /\.sort\(\(x, y\) => \(y\.f - x\.f\)/.test(calc),
  'G1 calc.js 有唯一一处小单位整数修匀（最大余数法，零头给小数部分最大的）')
ok(/const ints = intAllocSmall\(list\.map\(o => o\.small\)\)/.test(src),
  'G2 门店回填（buildAllocMap）走整数修匀 —— 网格里不会出现 1.333 瓶')
ok(/const ints = intAllocSmall\(okRows\.map\(x => \(Number\(x\.alloc_box\) \|\| 0\) \* _pc\)\)/.test(panel),
  'G3 面板预演结果就地整数化，且喂进去的是**未取整**的浮点（先 round 再修匀会少一瓶）')
ok(/return pc > 0 \? Math\.round\(v \* pc\) : v/.test(panel),
  'G4 箱→小单位换算一律取整（否则铺出 304.00000000000006）')
ok(/allocPickDir === 'up'/.test(panel) && /allocPickDir\.value = dir/.test(panel),
  'G5 整箱按钮的高亮读"这一次点的方向"，不是整期开关（v895 的 bug；v915 起只剩向上那颗）')
ok(/function qtyAllocCls\(r, store\)/.test(src) && /function qtyAllocTipLines\(r, store\)/.test(src) &&
   /qtyAllocCls, qtyAllocTipLines,/.test(src),
  'G6 回填着色与悬停说明各只有一处实现，且已进 ctx（v903 起说明返回行数组）')
ok(/class="qty-num"[\s\S]{0,400}qtyCellShown\(it\.r, col\.key\)/.test(src) &&
   /\[qtyAllocCls\(it\.r, col\.key\),/.test(src),
  'G7 查看态门店列走 qtyCellShown + 着色（否则分摊后行内与合计对不上）')

/* ── H 组（v897）：本地未保存的回填不得被服务端快照擦掉 ─────────────────────
   用户反馈：「点『保存本期占比并回填』后，回填的数据只闪了几秒就恢复原样；
   点保存后又成功回填」。根因是 applied 之后 AllocPanel 的 finally 调 loadPtGap()，
   服务端此刻还没有这批数据 ⇒ applyAllocToAllRows 按旧值/空表覆盖 allocByStore。
   这一组的四条**必须同时成立**，少一条就会漏掉一个入口。 */
ok(/const allocPendingPids = new Set\(\)/.test(src) &&
   /allocPendingPids\.add\(_pid\)/.test(src),
  'H1 回填时登记 pending（onAllocApplied 里 add，且先登记再叠加）')
ok(/if \(pid && allocPendingPids\.has\(pid\)\) continue/.test(src),
  'H2 applyAllocToAllRows 逐行跳过 pending —— 不能只清"整表无分摊"那条分支')
/* 顺序纪律：pending 判断必须在 _noAlloc 清全表**之前**，否则清全表会把刚填的一起擦掉。
   用索引比较而不是行号（行号会随改动漂移）。 */
ok(src.indexOf('if (pid && allocPendingPids.has(pid)) continue') <
   src.indexOf('if (_noAlloc) { if (r.allocByStore) r.allocByStore = null; continue }'),
  'H3 pending 判断在"清全表"之前（顺序反了等于没修）')
ok(/allocPendingPids\.clear\(\)/.test(src) &&
   (src.match(/allocPendingPids\.clear\(\)/g) || []).length >= 3,
  'H4 三个清除点齐全：保存成功 / loadCross / loadEditGrid（少一个就会挡住后续服务端更新）')
ok(/if \(d\.allocByStore && !r\.allocByStore\) \{[^}]*allocPendingPids\.add/.test(src),
  'H5 草稿恢复 allocByStore 时同步登记 pending（刷新页面同样会丢，同一个根因）')

/* ── I 组（v898）：加减单格的**状态角标** ─────────────────────────────────────
   用户反馈（2026-11-15）：「保存分摊数据后，有减单的那一行显示『减4组 -4组』，
   前面那个『减4组』的用意是什么？另外这个文案还有些错位。」
   真机取证（`ptSmallTxt` 两位小数 + 角标锚点）：
     · 角标显示「减4.02 组」「减19.99 杯」= 后端箱级浮点 × pc 的小数残留，
       而同一格输入框是 −4 ⇒ 一格里两个互相矛盾的数；
     · 同一份残留让 `short_box` 判成 >0 ⇒ 凭空一条「⚠差0.02 组」的"分不满"告警；
     · 角标宽 118.8px（格 112px）溢出到「最终下单」列；无按钮时右锚直接压住数字。
   四条判据对应四个修复点，少一条用户还会再看到同样的东西。 */
ok(/function ptSmallInt\(r, box\)/.test(src) && count(src, /function ptSmallInt/g) === 1,
  'I1 小单位整数换算只有一处实现（ptSmallInt），不再各算各的两位小数')
ok(/return fmt\(ptSmallInt\(r, box\)\) \+ ' ' \+ String/.test(src),
  'I2 ptSmallTxt 走 ptSmallInt（角标/悬停同一把尺子）')
ok(!/Math\.round\(v \* pc \* 100\) \/ 100/.test(src),
  'I3 旧的两位小数换算已删（它是 4.02 / 19.99 / 差0.02 三个毛病的共同源头）')
const alertBlk = slice(src, /function ptExtraAlert/, /^}$/m)
ok(/ptSmallInt\(r, a\.short_box\) > 0/.test(alertBlk),
  'I4 ptExtraAlert 的「分不满」门槛也走整数（浮点残留不再挂红虚线）')
const markBlk = slice(src, /function ptExtraMark/, /^}$/m)
ok(/if \(!notFull && \(got === own \|\| got === 0\)\) \{/.test(markBlk) &&
   /const showTick = !!viewOnly \|\| !hasAllocTarget\(r\)/.test(markBlk) &&
   /text: showTick \? '✓' : ''/.test(markBlk),
  'I5 分摊已落地 ⇒ 有按钮时角标留空（按钮说），没按钮时出绿勾（1 人承接那种行不许静默）')
ok(!/ptSmallTxt\(r, Math\.abs\(d\)\)\.replace\(' 箱', ''\)/.test(markBlk),
  'I6 角标文案不再拼「减4 组」这类带单位的长串（宽度会溢出格子）')
ok(/:\s*'?⚠差' \+ fmt\(shortS\)/.test(markBlk) || /'⚠差' \+ fmt\(shortS\)/.test(markBlk),
  'I7 「分不满」只报**缺口**（总量就在左边输入框里，重复两次必然撞字）')
ok(/:deep\(\.pt-xm-abs\)\{position:absolute;top:50%;left:3px;right:auto;transform:translateY\(-50%\)/.test(src),
  'I8 角标贴左 + 与数字同基线（top:0 贴上是"两行字"错位感的来源）')
ok(!/:has\(\.pt-alloc-btn\) \.pt-xm-abs/.test(src),
  'I9 不再按「有没有分摊按钮」分两套锚点（那套分法正是错位来源）')

/* ── J 组（v899）：「分摊 / 已分」按钮 = 状态；查看态用绿勾 ──────────────────
   用户 2026-11-15：「已分的数字做成绿、没分的做红；已分按钮写『已分摊』变绿、没分还是
   『分摊』红色」。经拍板取：**数字不染色**（红字专属于"负数=减单"），
   **按钮承载状态**（未分=琥珀「分摊」/ 已分=绿「已分」），查看态**用绿勾**（没有按钮）。
   这一组钉住四件事：判据三源齐全、两个字文案、语义色成对、数字不许被染色。 */
const appBlk = slice(src, /function allocApplied/, /^}$/m)
ok(/ptAlloc\.value\[pid\]/.test(appBlk) && /r\.allocByStore/.test(appBlk) &&
   /allocPendingPids\.has\(pid\)/.test(appBlk),
  'J1 「已分」判据三源齐全（服务端分配行 / 本地回填 / pending），少一个就会闪回「分摊」')
ok(/allocApplied\(row\) \? '已分' : '分摊'/.test(row),
  'J2 按钮文案二态：已分 / 分摊（两字，尺寸不用改，数字区不被压）')
ok(/pt-alloc-done/.test(row) && /pt-alloc-todo/.test(row),
  'J3 两态各有一枚 class，颜色走 CSS 令牌而不是内联')
ok(/:deep\(\.pt-alloc-btn\.pt-alloc-todo\)[\s\S]{0,160}--warn-amber/.test(src) &&
   /:deep\(\.pt-alloc-btn\.pt-alloc-done\)[\s\S]{0,160}--ok-green/.test(src),
  'J4 未分=琥珀、已分=绿（琥珀是为在"铺满红字的列"里跳出来；语义色成对用）')
/* 数字染色禁令：input 的 :class 里不许出现按分摊状态上色的键 */
const inpCls = (row.match(/class="cell-input cell-qty" :class="\{([^}]*)\}"/) || [])[1] || ''
ok(!/allocApplied|allocDone|alloc-todo/.test(inpCls),
  'J5 加减单数字**不随分摊状态染色**（红字只表示负数=减单，不能被绿色抹掉）')
ok(/ptExtraMark\(it\.r, true\)/.test(src),
  'J6 查看态显式传 viewOnly=true（那一路才出绿勾，编辑态由按钮说）')
ok(/:deep\(\.pt-xm\.has-done \.pt-xm-b\)\{color:var\(--ok-green\)\}/.test(src),
  'J7 绿勾与「已分」按钮同色（同一个事实在两种模式下必须同一个颜色）')

/* ── K 组（v900）：查看态报单数字**不再挂「按行单价估算」弹窗** ───────────────
   用户 2026-11-15：「非编辑态鼠标悬停在报单数字上会有按行单价估算的弹窗，
   1. 这个弹窗意义不大，可以取消；2. 计算出的数字也是错的」。
   错在**单位不成立**：`qtyCellShown()` 是小单位（件/瓶/组），`displayPrice()` = `factoryPrice()`
   是元/箱 ⇒ 12 瓶/箱的商品，弹窗里的钱虚报 12 倍。删掉，不做"换个系数补一个差不多"的版本。 */
ok(!/class="tip">¥/.test(src),
  'K1 价格弹窗整个删掉（不是靠 CSS 藏起来 —— 藏起来的口径还会被人翻出来用）')
ok(!/\(qtyCellShown\(it\.r, col\.key\) \|\| 0\) \* displayPrice\(it\.r\)/.test(src),
  'K2 「小单位 × 元/箱」的乘法已删（这就是那个错数字的来源）')
ok(/qtyAllocTipLines\(it\.r, col\.key\)\.length \? 'tip-wrap' : ''/.test(src),
  'K3 tip-wrap（虚线下划线 + help 光标）只挂给真有悬停内容的格，不悬挂空提示')
ok(!/qtyByUnit\[u\.name\] \|\| 0\) \* displayPrice/.test(src),
  'K4 明细展开行「各单元 ¥」同一处错也删了（单价是行内常数 ⇒ 逐单元金额纯噪音）')

/* ── L 组（v901）：悬停弹窗**不许再被表格裁掉** ─────────────────────────────────
   用户 2026-11-15：「表格网格中悬停弹窗被表头截断 —— 靠近表头的行上，弹窗应完整显示」。
   根因两条，都必须靠"把浮层挪出容器"解决，z-index 调不动：
     ① `.cross-viewport{overflow:auto}` + `.cross-card{overflow:hidden}` 会裁掉绝对定位后代，
        而浮层是 `bottom:100%` **向上开** ⇒ 第一行顶到容器上沿就被切掉（中间行反而正常）；
     ② `thead th` 是 sticky 且自带 z-index ⇒ 自成层叠上下文，重叠时把浮层压到下面。
   所以这一组钉的是「浮层在 body 上、fixed、有翻转与左右夹取、滚动跟随」这几条地基。 */
ok(/<Teleport to="body">[\s\S]{0,300}class="tip-portal"/.test(src) &&
   /\.tip-portal\{position:fixed;z-index:var\(--z-page-tip\)/.test(src),
  'L1 悬停说明是 Teleport 到 body 的 fixed 浮层（脱离两道 overflow 与 thead 层叠上下文；'
  + '层级 v902 起由 zorder-tip-above-page-floats 护栏专管，此处只认"有令牌、不写字面量"）')
ok(!/class="tip pt-tip/.test(src) && !/:deep\(\.pt-tip\)/.test(src),
  'L2 格内那一份 `.tip` 已彻底删掉（只留一份实现，否则又会被裁一次）')
ok(/if \(top < PT_TIP_PAD\) top = a\.bottom \+ PT_TIP_GAP/.test(src) &&
   /Math\.min\(a\.left \+ a\.width \/ 2 - w \/ 2, vw - w - PT_TIP_PAD\)/.test(src),
  'L3 上方放不下就翻到下方 + 左右夹进视口（贴表头那一行与最右一列都靠这两条）')
ok(/addEventListener\('scroll', onPtTipScroll, true\)/.test(src) &&
   /removeEventListener\('scroll', onPtTipScroll, true\)/.test(src),
  'L4 滚动用**捕获**监听（表格自己的滚动容器不冒泡，漏了它就会滚完还停在原地）+ 卸载时摘掉')
ok(/@mouseenter="openPtTip\(it\.r, \$event\)"/.test(src) &&
   /ctx\.openPtTip\(row, \$event, true\)/.test(row),
  'L5 查看态与改单态共用同一对开关（两态各写一份必然漂移；改单态第三参 true = 多给"怎么填"）')
ok(/\.tip-portal\{[^}]*pointer-events:none/.test(src),
  'L6 浮层不吃指针事件（否则鼠标移到浮层上会触发 td 的 mouseleave ⇒ 疯狂闪）')

/* ── M 组（v902b）：悬停文案里的 `**强调**` 必须被渲染，不能露出字面星号 ──
   取证：2026-11-15 截图里明晃晃写着「这 0 桶**还没有落点**，需要手动勾选承接门店」。
   成因：`ptExtraTip` 的文案是按 markdown 写的，而渲染层是纯文本插值 ⇒ 星号原样上屏。
   `.tip-portal b` 的加粗主色样式**本来就备着**，说明原意就是要强调 —— 丢的是渲染这一步。 */
ok((src.match(/function tipSegs\(s\) \{/g) || []).length === 1,
  'M1 `tipSegs` 只有一个实现（分段规则唯一，避免两套正则各说各话）')
ok(/v-for="\(sg, si\) in tipSegs\(L\)"/.test(src) && /<b v-if="sg\.b">/.test(src),
  'M2 浮层逐行按 `tipSegs` 分段渲染（否则 `**x**` 又变成字面星号）')
ok(!/v-html/.test(src),
  'M3 🔴 全程不许 v-html（文案里拼了门店名/商品名/操作人名，innerHTML = 注入面）')
ok(/\.tip-portal b\{color:var\(--p-ink\)\}/.test(src),
  'M4 强调段有专用样式（加粗 + 主色；否则「强调了」也看不出来）')

/* ── N 组（v903）：悬停提示**只有一套** ────────────────────────────────────────
   用户 2026-11-15：「网格里的悬浮弹窗样式好像不一样，请核实」。
   核实结果：网格内 **165 个元素**走浏览器原生 `title`（系统灰框/单行/不吃 `\n`），
   只有加减单格走自绘浮层 —— 而最扎眼的一对（门店报单格 vs 加减单格）是 v896
   同一批需求的两半，就在相邻两列。更糟：改单态加减单 input **同时**挂了原生 title
   与本浮层 ⇒ 悬停一次弹两个框。
   本组钉死三件事：① 长文案一律走 `openPtTipLines`；② 那几处原生 title 不许回来；
   ③ 同一格不许有两个开关。 */
ok(/function openPtTipLines\(ev, lines\)/.test(src),
  'N1 浮层有通用入口 openPtTipLines(ev, lines)（长文案不必各写一套开关）')
ok(!/ptExtraInputTitle/.test(src + row) && /@mouseenter="ctx\.openPtTip\(row, \$event, true\)"/.test(row) &&
   !/:title="ctx\.ptExtra/.test(row),
  'N2 🔴 改单态加减单格只剩一个开关（原生 title 与本浮层同时挂 ⇒ 同一格弹两个框；' +
  '且原生框把 \\n 折成空格，几百字挤成一坨）')
ok(/@mouseenter="openPtTipLines\(\$event, qtyAllocTipLines\(it\.r, col\.key\)\)"/.test(src) &&
   /ctx\.openPtTipLines\(\$event, issueAt\(ctx\.visibleCols\.length \+ ui\) \? \[\] : ctx\.qtyAllocTipLines\(row, u\.name\)\)/.test(row) &&
   !/qtyAllocTitle/.test(src + row),
  'N3 门店报单格两态都走浮层（与相邻的加减单格同一套外观），且硬错时让位给错误提示')
ok(/return \[\s*`原报 \$\{base\}/.test(src) && /`\$\{d > 0 \? '＋ 加单' : '− 减单'\}/.test(src) &&
   /`⇒ 定稿 \$\{base \+ d\}/.test(src),
  'N4 「原报 / 加减单 / 定稿」拆成三行（原来 31 个字用全角空格拼一行，系统框读不动）')
ok(/if \(editable\) L\.push\(\.\.\.ptExtraPreviewLines\(r\)\)/.test(src) &&
   /function ptExtraPreviewLines\(r\) \{\s*if \(allocApplied\(r\)\) return \[\]/.test(src),
  'N5 "会分给谁各多少"的预演只给改单态，且已分摊时不再给（否则同屏两个同名数）')
ok(/openPtTipLines\(\$event, finalNegTipLines\(it\.r\)\)/.test(src) &&
   /function finalNegTipLines\(r\)/.test(src) &&
   !/:title="[^"]*最终下单为负/.test(src),
  'N6 「最终下单为负」走浮层，不再留那句 60 字的原生 title')
ok(/ctx\.openPtTipLines\(\$event, ctx\.ptAllocBtnTipLines\(row\)\)/.test(row) && !/ptAllocBtnTitle/.test(row),
  'N7 「分摊 / 已分」按钮走浮层（依据那段是长文案，系统框没法分段）')
ok(/const _auto = extraIsAuto\(r\) && !rowHasAlloc\(r\)/.test(src) &&
   /if \(!_auto\) return \[\]/.test(src) === false &&
   !/系统预填：按整箱取整后少订\/多订的零头/.test(src),
  'N8 「系统预填是什么」并进 ptExtraTip 一处说（删掉 extra-num 上那句原生 title）')

/* ── O 组（v904）：减单格的**红框**不许回来 ────────────────────────────────────
   用户 2026-11-15：「加减单定稿后会给有加减单数据那个单元格加个红框，我感觉很丑，也不协调」。
   取证（`.workbuddy/tools/v904-minus-frame-probe.mjs`，期次 11-14 改单态）：
   有值格 29 个、**28 个带 `inset 0 0 0 1px` 红框**（只 1 个系统预填格无框）。
   也就是说这圈框已经铺满整列 —— 与 v895 注释里「被铺满之后等于没有语义」的判断一致。
   ⇒ 减单格只留「红字 + 600」；框的语义留给 `invalid`（真填错：2px 框 + 淡红底）。
   🔴 这三条是**防回归**用的：以后谁想"再强调一下"给 `.cell-minus` 加回框，护栏当场红。
   ⚠️ 别把断言写成 `!/box-shadow/`（那条会连预填档的 `box-shadow:none` 一起判死），
      只针对减单档的规则体。 */
const minusRule = slice(src, /:deep\(\.cell-input\.cell-minus\)\{/, /\}/)
ok(minusRule && !/box-shadow/.test(minusRule),
  'O1 🔴 减单档规则体里不许有 box-shadow（28/29 格铺满红框 = 零判别力，用户嫌"很丑也不协调"）')
ok(/color:var\(--danger-txt\)/.test(minusRule) && /font-weight:600/.test(minusRule),
  'O2 减单仍要"红字 + 加粗"（去框后这格唯一的红，少了就看不出来"少订了"）')
ok(!/\.cell-minus[^}]*box-shadow:[^;}]*inset/.test(src) &&
   /\.cell-input\.cell-qty\.extra-auto\.cell-minus\)\{[^}]*box-shadow:none/.test(src),
  'O3 别处也不许再给 .cell-minus 挂 inset 描边；预填档的 box-shadow:none 留作防回归保险')

/* ── Q 组（v915）：**减单不分摊，只有加单才分摊** ───────────────────────────────
   用户 2026-11-15 原话：「减单很大一部分原因是仓库有货才减单，但如果做成分摊把提货单减掉，
   那么仓库里的货永远分不出去。所以我们要做成减单不分摊，加单才分摊」。
   ⇒ 减单只减「向厂家订的量」（最终下单），门店列保持报单原值。
   四个执行点必须同时成立，少一处就会出现"后端不分了、界面还在减"这类半吊子状态：
     ① 保存时的自动分摊（后端 `plan_extra_allocs`，**本仓护栏读不到后端源码**，靠部署记录核）；
     ② 装载（loadPtGap 丢掉总额为负的分摊结果）；
     ③ 回填（buildAllocMap 只写 > 0 的格）；
     ④ 入口（按钮与面板都不接受负数）。
   判别力自证：把 `if (ints[i])` 与 `Math.max(0, …)` 还原成旧写法，Q 组必须红。 */
ok(/if \(!\(extraShowSmall\(r\) > 0\.5\)\) return false/.test(hat),
  'Q1 分摊按钮只对**加单**出现（减单行没有"分摊"这件事可做）')
ok(/if \(ints\[i\] > 0\) map\[o\.sn\] = ints\[i\]/.test(src),
  'Q2 门店回填只叠加 > 0 的分摊量 —— 减单绝不把门店提货量减下去')
ok(/if \(!\(Number\(v && v\.total_delta\) > 1e-9\)\) return/.test(src),
  'Q3 装载时丢弃"总额为负"的历史分摊结果（期次 46/47 那 301 行不再生效）')
ok(/if \(v < 0\) \{[\s\S]{0,400}减单不分摊/.test(panel),
  'Q4 面板总量框拒收负数，并说清"减单只减向厂家订的量、门店提货不变"')
ok(/if \(_amt < 0\) \{[\s\S]{0,200}减单不分摊/.test(panel),
  'Q5 应用前再拦一次负数（草稿恢复/键盘回车这些旁路）')
ok(/allocRowDeltaSmall/.test(panel) && /本行是<b>减单/.test(panel),
  'Q6 减单行在面板里有一条常驻说明（否则用户以为分摊没生效，再去点别的）')
ok(!/if \(ints\[i\]\) map/.test(src),
  'Q7 旧的"正负都叠加"写法不许回来')

/* ── R 组（v916）：**口径改了，文案必须同步改** ─────────────────────────────
   病根：口径是"减单不分摊"，但面板里还写着"正数加单、负数减单"、按钮悬停还说
   "把这一行的减单 X 分到各门店"、保存回执还说"合计加/减" —— 用户读到的是"能分"，
   点下去却没有入口。这类"代码对了、话没改"的债最容易在下一轮被当成 bug 修反。
   判别力自证：把这几句还原成 v915 的旧写法，R 组必须红。 */
ok(!/正数加单、负数减单/.test(panel),
  'R1 面板不许再说"正数加单、负数减单"（负数已被拒收，写这句就是假话）')
ok(/allocTotalZero && allocRowDeltaSmall >= 0/.test(panel),
  'R2 "还没填总量"的告警必须排除减单行（减单带入的总量恒为 0，那是正常态不是漏填）')
ok(!/本期加减单总量/.test(panel),
  'R3 面板里那个框已改名「本期加单总量」，旧名不许残留（会把人指到一个不存在的框）')
ok(!/\$\{_tot >= 0 \? '加' : '减'\}/.test(src),
  'R4 保存回执只说"加"（减单不产分摊，回执里出现"减"就是把没发生的事说成发生了）')
ok(/if \(!\(eq > 0\.5\)\) return ''/.test(src),
  'R5 减单行不判「悬空」（减单没有落点问题，标它等于拿旧规矩报警）')
ok(/eq > 0\.5[\s\S]{0,80}把这一行的加单/.test(src),
  'R6 「分摊」按钮悬停只讲加单，不许再出现"减 X 分到各门店"')
ok(/function negNoAllocLine/.test(src),
  'R7 减单格必须有一条常驻解释（否则用户以为分摊入口丢了）')
ok(/function ptExtraPreviewLines\(r\) \{[\s\S]{0,600}if \(!\(extraShowSmall\(r\) > 0\.5\)\) return \[\]/.test(src),
  'R8 减单不做"保存时会怎么分"的预演（旧版逐人写「⇒ 减 X」，与门店列不动的事实相反）')

/* ══════════════════════════════════════════════════════════════════════════
   S 组（v923）：**加减单为 0 不许弹悬停框**
   用户 2026-11-15：「加减单列现在鼠标悬停到每一行都有提示弹窗出现，这是纯噪音，
   弹窗只应该在有加减单数字时才需要出现，当数字是0时不要出现」。
   病根：`ptExtraTip` 的入场判据看的是"有没有话可说"（挂了商品目标 / 系统预填 / 减单），
   而网格里几乎每行都挂了目标 ⇒ **每行都弹**。列级口径（"可填负数=减单"）本就有
   两处承载（表头「?」口径说明 `amtNote`、工具栏「取整」弹层），逐行重复是纯噪音。
   🔴 门槛必须放在**入口** `openPtTip`（查看态 / 改单态共用），放在 `ptExtraTip` 里
     会漏掉改单态那条 `_idle` 分支。判别力自证：删掉这行 return，S1/S2 双红。 */
ok(/function ptTipable\(r\) \{\s*return Math\.abs\(extraShowSmall\(r\)\) >= 1e-9\s*\}/.test(src) &&
   /function openPtTip\(r, ev, editable\) \{[\s\S]{0,220}if \(!ptTipable\(r\)\) \{[\s\S]{0,160}return/.test(src),
  'S1 加减单为 0 时 openPtTip 必须直接返回（判据统一走 ptTipable，模板与入口同源）')
ok(!/_idle/.test(src),
  'S2 `_idle`（改单态空格子教一遍"可填负数"）必须删掉 —— 入口已拦住 0 值，留着就是死代码')
ok(/el\.matches\(':hover'\)[\s\S]{0,80}openPtTip\(row, \{ currentTarget: el \}, true\)/.test(src),
  'S3 敲出数字后要补弹「会分给谁」的预演（空着不弹，一旦有了数字不能还要挪开鼠标才看得见）')
/* 🔴 v924（用户 2026-11-15：「现在无悬浮弹窗了，但在查看态鼠标悬停还是会出现一个❓的标志」）：
   那个 ❓ 不是画出来的图标，是 `.tip-wrap` 的 `cursor:help` —— **macOS 上 help 光标本身就是
   「箭头旁边带一个小问号」**。原来 `class="tip-wrap pt-xm"` 无条件挂在每个加减单格上，
   值 0 的行鼠标一进去就冒 ❓、点又没内容。判据必须与入口早退同源（`ptTipable`），
   否则要么「有光标没内容」（本次的病）、要么「有内容没光标」。 */
ok(!/class="tip-wrap pt-xm"/.test(src) && /ptTipable\(it\.r\) \? 'tip-wrap' : ''/.test(src),
  'S4 `tip-wrap`（help 光标 = macOS 上的 ❓，外加虚线下划线）必须跟着 ptTipable 走 —— 值 0 不许挂')
ok(/\.tip-wrap\{position:relative;cursor:help;border-bottom:1px dashed var\(--bd\)\}/.test(src),
  'S5 `.tip-wrap` 本身仍是 help 光标 + 虚线（那是"有说明可看"的正字标记，别为了去掉 ❓ 把它删了）')

/* ===== v925（用户 2026-11-16）：编辑态报单格「值为 0 不显示数字」，与查看态一致 =====
   🔴 线上实测依据（不是凭感觉）：查看态 861 个报单格里文本 "0" **0 个**（空 823 / 有数 38）；
      编辑态 `input.cell-qty` 里 `value === "0"` 的有 **4000 个**（总 4290）—— 满屏 0
      把"有报单"的那 110 格彻底淹没，这就是用户说的「分不出哪些已有报单」。
   ⇒ 只在**显示层**转空。`qtyCellShown` 一个字不许动（合计/列合计/保存/分摊/导出全走它），
     否则 0 会从"不显示"变成"不算数"，那是改数据不是改展示。 */
console.log('\nv925 · 编辑态报单格 0 值不显示（与查看态一致）')
ok(/function qtyCellDisplay\(r, store\) \{[\s\S]{0,400}qtyCellShown\(r, store\)[\s\S]{0,200}if \(v === '' \|\| v == null\) return ''[\s\S]{0,120}Number\(v\) === 0 \? '' : v/.test(src),
  'T1 `qtyCellDisplay`：先放行空值 → 再把数值 0 转空（v947 起**不再有 focused 参数**）')
ok(!/function qtyCellDisplay\(r, store, focused\)/.test(src),
  'T1b 不许把 `focused` 参数加回来 —— v947 的病根就是"聚焦时硬显示 0"（空格子敲 6 变 "60"）')
ok(/function qtyCellShown\(r, store\) \{[\s\S]{0,260}const add = allocOfStore\(r, store\)[\s\S]{0,260}return Math\.round\(\(base \+ add\) \* 1000\) \/ 1000/.test(src),
  'T2 `qtyCellShown` 的口径一个字不许动（合计 / 保存 / 分摊 / 导出全走它）')
ok(/:value="qtyVal\(u, ui\)"/.test(row) &&
   /@focus="qtyFocus\(u, ui, \$event\)"/.test(row) &&
   /@blur="qtyBlur\(\)"/.test(row) &&
   /@input="qtyInput\(\$event, u, ui\)"/.test(row) &&
   /@change="ctx\.onQtyCellCommit\(/.test(row),
  'T3 报单格的显示/聚焦/输入/失焦全走行内四个函数（`qtyVal` / `qtyFocus` / `qtyInput` / `qtyBlur`），提交仍归父级')
ok(/let qtyTyping = \{ ui: -1, txt: '' \}/.test(row) && !/const qtyTyping = ref\(/.test(row),
  'T4 「正在输入原串」缓冲必须是**普通变量**（做成 ref 就是每键一次重渲染，v845 实测 ~121ms/键）')
ok(!/qtyTyping = \{ ui, txt: '0' \}/.test(row) &&
   /function qtyFocus\(u, ui, e\) \{[\s\S]{0,200}qtyTyping = \{ ui, txt: ctx\.qtyCellDisplay\(props\.row, u\.name\) \}/.test(row),
  'T5 聚焦时缓冲初值只能取**屏幕上此刻的值**（空格 / 0 都是空串）—— 凭空塞 "0" 就是 "6→60" 的成因')
ok(!/:value="ctx\.qtyCellShown\(row/.test(row),
  'T6 不许退回直接绑 qtyCellShown —— 那会让满屏 0 重现（线上实测 4000 个 "0"）')
/* v947 的另外两个"缓冲作废点"：Esc 放弃本格修改、Ctrl/Cmd+Z 撤销 —— 父组件改的是**模型**，
   缓冲不跟着作废，屏幕上就会留着用户敲的字而模型已回滚。 */
ok(/function qtyKey\(e\) \{[\s\S]{0,300}Escape[\s\S]{0,160}\/\^\[zy\]\$\//.test(row) &&
   /@keydown="qtyKey"/.test(row),
  'T7 Esc / Ctrl+Z / Cmd+Z 必须一并清掉缓冲（模型被父级改回旧值，屏幕不能还挂着敲过的字）')
ok(/function qtyBlur\(\) \{ qtyTyping = \{ ui: -1, txt: '' \} \}/.test(row),
  'T8 失焦必须清缓冲 —— 敲的是 0 时这一格要立刻变回空（v925 的诉求不能因为 v947 回退）')

/* ===== v926（用户 2026-11-16「去掉吧」）：编辑态淡点占位 `·` 全部去掉 =====
   前情：v925 把值为 0 的报单格转成空之后，编辑态空格里剩下的唯一视觉元素就是
         `placeholder="·"` —— 靠 `.cross-tbl .cell-input::placeholder{opacity:.4}`
         画成一颗浅灰小点，本意是"这里能填"。
   为什么必须去掉：客户列 20 列 × 35 行里有 800+ 个空格（线上实测 853 格里空 823），
         满屏淡点 ⇒ 既没告诉用户任何新信息，又把真数字淹掉。查看态那边本来是纯空。
   四处一起清（主档数字列 / 到货周期 / 加减单 / 客户数量格），**留一处就是"还有点点"**。
   🔴 placeholder 只是绘画提示，不进数据模型：删它不碰 value / @input / @change /
      校验 / 保存 / 分摊 / 合计 —— 护栏 U2/U3 专门钉这条，防止"顺手清理"改成改逻辑。 */
console.log('\nv926 · 编辑态淡点占位 · 全部去掉')
ok(!/placeholder="·"/.test(row),
  'U1 ForecastRow 里不许再有 placeholder="·"（数量列 / 到货周期 / 加减单 / 客户数量格四处全清）')
ok(!/placeholder="(?:\s|[·•‥…—–])/.test(row) && !/:placeholder="'·'"/.test(row),
  'U2 也不许换成别的符号/空白占位（换皮不换实质，用户看到还是"满屏点点"）')
ok(/:value="qtyVal\(u, ui\)"/.test(row) &&
   /@input="qtyInput\(\$event, u, ui\)"/.test(row) &&
   /@change="ctx\.onQtyCellCommit\(/.test(row),
  'U3 客户数量格只许删 placeholder：录入链路（qtyVal / qtyInput / onQtyCellCommit）一个不许少')
/* 🔴 v948 起，到货周期的 `@change` 从 `ctx.onDaysCommit` 换成了行内 `daysCommit`
   （它是 v947「打字纪律」的缓冲四件套之一：先让父级提交、再作废缓冲）。
   链路没断，只是多了一层中转 ⇒ 判据改成「模板挂 daysCommit **且** 它内部确实调了
   ctx.onDaysCommit」，比原来只认字面量更严（能抓住"中转函数里漏调父级"这种真错）。 */
ok(/:inputmode="c\.num === 'int' \? 'numeric' : 'decimal'"/.test(row) &&
   /@input="ctx\.numInput\(/.test(row) && /@change="ctx\.numCommit\(/.test(row) &&
   ((/@change="daysCommit\(\$event, c\.key\)"/.test(row) &&
     /function daysCommit\(e, key\) \{[\s\S]{0,160}?ctx\.onDaysCommit\(e, props\.row, key\)/.test(row)) ||
    /@change="ctx\.onDaysCommit\(/.test(row)),
  'U4 主档数字列与到货周期的录入/提交链路完好（inputmode 也要在，触屏靠它弹数字键盘）')
ok(/\.cross-tbl :deep\(\.cell-input\)::placeholder\{color:var\(--t3\);opacity:\.4/.test(src),
  'U5 `::placeholder` 的灰化样式要留 —— 列名占位（c.label）与商品名提示仍靠它')
ok(/:placeholder="pricePh\(row\)"/.test(row),
  'U6 价格列的 pricePh 占位必须留 —— 那是"沿用自动价"的业务信息，不是装饰点')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 107 项通过')
process.exit(failed ? 1 : 0)
