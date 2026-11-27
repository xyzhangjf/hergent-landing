/* v927 护栏：「疑漏订」角标只对**已提交报单**的门店判断
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-16）：
 *   「角标在用户尚未提交报单时也会出现，导致满屏角标、纯噪音、起不到提醒作用。
 *     请改为：仅当用户已提交报单且存在漏单时才显示，未提交报单的情况一律不显示。」
 *
 * 病根（不是阈值，是主语）：`softOfRow` 的旧快路径是 `rowTotal > 0` ——
 *   「本**商品**行有任一客户报了量」。于是只要一个客户报了单，同一行里其余
 *   「还没报单」的客户列只要上期有量，就**全部**标成疑漏订。
 * 线上实证（tenant_1，2026-11-16 08:10，只读 summary + 真实改单态）：
 *   · 客户列 21 个，本期真正提交过报单的只有 **3** 个 ⇒ 18 个根本没报
 *   · 编辑态视口内 `.cell-soft-dot.soft-miss` **212 个**，全部落在那些未报列上
 * ⇒ 角标说的不是「你漏订了」，而是「你还没报」。后者是**待办状态**，不是错误。
 *
 * 本护栏钉六件事：
 *   A. 「谁报了单」只有一个实现（collectReportedStores，读 sources 的 store）；
 *   B. miss 判据必须带这一前置条件，且不许退回旧写法；
 *   C. 两条加载路径（查看态 loadCross / 改单态 loadEditGrid）都要赋值 —— 漏一处那态就满屏；
 *   D. 全表 softAt 与行组件两处调用都要传集合（少传一处 = 静默全灭或静默满屏）；
 *   E. over（疑超放量）**不动** —— 它的前提「本期有量」本身就说明报过单；
 *   F. 界面口径文案跟着改（不再写「上期有量 · 本期 0」，那是旧判据的说法）。
 *
 * 判别力自证：HG_SRC_ROOT=<v927 改动前副本> 跑出多条 FAIL（M2/M3/M6 必红）。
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
/* 注释里写满了反例说明（"旧实现是 cur === 0 就标"），扫进去全是假阳性 —— 一律剥掉 */
const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const row = strip(fs.readFileSync(ROW, 'utf8'))

let failed = 0
function ok(cond, msg) {
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failed++ }
}

console.log('\nv927 · 疑漏订角标只在「已提交报单」的门店列上出现')

ok(/function collectReportedStores\(rows\) \{[\s\S]{0,320}\.sources[\s\S]{0,200}x\.store \|\| x\.store_name/.test(src),
  'M1 「谁报了单」只有 collectReportedStores 一个实现，判据取 sources 的 store（不是前端推测）')

ok(/const reported = reportedSet \|\| EMPTY_REPORTED/.test(src),
  'M2 未传集合时按空集合处理 —— 宁可少标，也不许退回「满屏」那一侧')

ok(/else if \(cfg\.missOn && cur === 0 && reported\.has\(name\)\) m\.set\(ui, 'miss'\)/.test(src),
  'M3 疑漏订必须同时满足「本期 0」+「该客户已提交报单」')

ok(!/else if \(cfg\.missOn && cur === 0\)\s*m\.set/.test(src),
  'M4 不许退回只判「本期 0」的旧写法 —— 那就是满屏角标的直接原因')

ok(/if \(cfg\.overOn && cur > 0 && cur >= pv \* ratio\) m\.set\(ui, 'over'\)/.test(src),
  'M5 疑超放量一字不动 —— 它的前提「本期有量」本身就意味着报过单，加前置条件是画蛇添足')

ok(/softOfRow\(rows\[ri\], units, softWarnCfg, ratio, prev, reported\)/.test(src),
  'M6 全表 softAt 也要传集合（点击三角弹的说明走这份 Map，两处判据必须同源）')

/* 🔴 这一条是**真踩过的坑**（v927 首版）：`rowCtx` 是 `reactive({...})`，会**自动解包 ref**，
   写成 `ctx.reportedStores.value` 取到的是 `undefined` ⇒ 判据按空集合走 ⇒ 角标全灭。
   线上实测本该 10 个、实际 0 个；而当时这条断言写的是 `.value`，等于把 bug 钉成了标准。 */
ok(/ctx\.softOfRow\(props\.row, ctx\.cross\.units, cfg, ctx\.softRatio\(\), ctx\.prevUnitMap, ctx\.reportedStores\)/.test(row) &&
   !/ctx\.reportedStores\.value/.test(row),
  'M7 编辑网格行组件传 ctx.reportedStores（reactive 已解包 ref，写 .value 会变成 undefined ⇒ 角标全灭）')

const assigns = (src.match(/reportedStores\.value = collectReportedStores\(d\.rows\)/g) || []).length
ok(assigns === 2,
  `M8 两条加载路径都要赋值（查看态 loadCross / 改单态 loadEditGrid），实测 ${assigns} 处`)

ok(/reportedStores,/.test(src) && /reportedStores/.test(src),
  'M9 ctx 里要暴露 reportedStores（行组件靠它拿集合）')

ok(/疑漏订角标（已报单 · 本项漏了）/.test(src) && !/疑漏订角标（上期有量 · 本期 0）/.test(src),
  'M10 工具栏口径文案跟着判据改 —— 旧文案「上期有量 · 本期 0」描述的正是被否掉的那套判据')

ok(/疑漏订：\$\{u\.name\} 本期已提交报单，但这一项还是 0/.test(src),
  'M11 三角的悬停说明也要说清前置条件（"已提交报单，但这一项还是 0"）')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 11 项通过')
process.exit(failed ? 1 : 0)
