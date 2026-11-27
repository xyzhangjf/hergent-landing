/* v935 护栏：本期预报网格的「整行悬停高亮」
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-16）：
 *   「鼠标悬停某一网格时，会高亮该网格所在的整行。目前该高亮在查看态和编辑态下几乎不可见。
 *     请优化这一整行高亮的视觉效果，使其在两种状态下都清晰可辨，同时补充或调整对应的深色模式样式，
 *     保证深色模式下高亮的对比度和可读性同样达标，并确保样式改动不影响网格的其他交互和布局。」
 *
 * 病根（不是选择器没命中，是**色阶选错了**）—— 线上实测（1600×900，tenant_1 第 48 期）：
 *   浅色  奇数行 #ffffff → #fafafa（Δ5，2%）；偶数行 #f5f5f7 → #fafafa（Δ5，**且是变亮**）
 *   深色  奇数行 #1c1c1e → #3a3a3c（Δ30，尚可）；偶数行 #2c2c2e → #3a3a3c（Δ14，发虚）
 *   ⇒ 两态都确实在变，但浅色只有 2%、方向还相反：一深一浅，看起来像"高亮被取消了"。
 *   根源是拿 `--bg3`（**输入框底** #fafafa）当悬停底 —— 它比斑马底 `--bg2` 还浅。
 *
 * 本护栏钉五组：
 *   A. 两条 hover 规则都用专用 token `--row-hover`，且都**同时下发 `--row-bg`**
 *      （`.frozen` / `.seq-cell` 是不透明 sticky 面，只改 tr 会让整行从中间断开 —— v738 老坑）；
 *   B. 不许退回 --bg3 / --bg4（这就是回归判据）；
 *   C. token 在两套主题都有定义，且**同向 + 差异达标**（浅色更暗、深色更亮，各自压过 bg 与 bg2）；
 *   D. 只动背景：不许出现任何影响布局/虚拟滚动的属性，不许 !important；
 *   E. 语义色优先不被抢：整行选中、错误行、条件告警的规则仍在且顺序正确。
 *
 * 判别力自证：HG_SRC_ROOT=<v935 改动前副本> 跑出 A1/A2/A3/A4/B1/B2/C1 多条红。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const V = path.join(SRC, 'styles/variables.css')
for (const f of [F, V]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
/* 注释里写满了反例（"旧值 --bg3 #fafafa 只差 5"），扫进去全是假阳性 —— 一律剥掉 */
const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
const vars = fs.readFileSync(V, 'utf8')
const ROW = path.join(SRC, 'components/forecast/ForecastRow.vue')
const rowSrc = fs.existsSync(ROW) ? strip(fs.readFileSync(ROW, 'utf8')) : ''

let failed = 0
let total = 0
function ok (cond, msg) {
  total++
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failed++ }
}

/* ── 取一条 CSS 规则的声明体 ──────────────────────────────────────────────────────────────── */
function ruleBody (text, selectorRe) {
  const m = selectorRe.exec(text)
  if (!m) return ''
  const i = text.indexOf('{', m.index)
  const j = text.indexOf('}', i)
  return i >= 0 && j > i ? text.slice(i + 1, j) : ''
}

console.log('\nv935 · 本期预报网格：整行悬停高亮（查看态 + 改单态 + 深色）')

/* ── A. 两条 hover 规则 ──────────────────────────────────────────────────────────────────── */
const viewSel = /:deep\(\.cross-tbl tbody tr\.data-row:hover\)/
const editSel = /\.cross-tbl\.edit-tbl :deep\( tbody tr:hover\)/
const viewBody = ruleBody(src, viewSel)
const editBody = ruleBody(src, editSel)

ok(viewSel.test(src) && /background:var\(--row-hover\)/.test(viewBody),
  'A1 查看态悬停底读 `--row-hover`（不是 --bg3 / --bg4 那种"顺手能拿到"的档）')
ok(/--row-bg:var\(--row-hover\)/.test(viewBody),
  'A2 查看态悬停**同时**下发 `--row-bg` —— 少了这条，冻结列与序号列停在旧色、整行从中间断开')

ok(editSel.test(src) && /background:var\(--row-hover\)/.test(editBody),
  'A3 改单态悬停底同源 `--row-hover`（两态用同一个 token，才不会有"一态明显一态发虚"）')
ok(/--row-bg:var\(--row-hover\)/.test(editBody),
  'A4 改单态也下发 `--row-bg`')

/* 改单态斑马纹必须仍在 hover 规则**之前**：同特异性（3 类 2 元素）靠顺序决胜，
   顺序反了偶数行就永远是斑马色、悬停只在奇数行生效。 */
const idxZebra = src.search(/\.cross-tbl\.edit-tbl :deep\( tbody tr:nth-child\(even\)\)/)
const idxHover = src.search(editSel)
ok(idxZebra > 0 && idxHover > idxZebra,
  'A5 改单态「斑马纹」写在「悬停」之前（同特异性靠顺序决胜；反了偶数行悬停不会变色）')

/* ── B. 不许退回旧档 ─────────────────────────────────────────────────────────────────────── */
ok(!/tr\.data-row:hover\)\{background:var\(--bg[34]\)/.test(src) &&
   !/tbody tr:hover\)\{background:var\(--bg[34]\)/.test(src),
  'B1 两条 hover 规则不许退回 `--bg3`（#fafafa，浅色只差 2% 且对斑马行变亮）或 `--bg4`（对斑马行只差 5）')

/* ── C. token 值：同向 + 差异达标 ───────────────────────────────────────────────────────── */
/* 🔴 必须按「行首的规则选择器」定位，不能 indexOf(':root.dark') ——
   文件开头的注释里就写着 `:root.dark` 这几个字，搜到的是注释，会把深浅两段切反。 */
const darkAt = vars.search(/^:root\.dark\s*\{/m)
const lightPart = darkAt > 0 ? vars.slice(0, darkAt) : vars
const darkPart = darkAt > 0 ? vars.slice(darkAt) : ''

function hex (part, name) {
  const m = new RegExp('--' + name + ':\\s*#([0-9a-fA-F]{6})').exec(part)
  return m ? m[1] : ''
}
function gray (h) {
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b
}
const L = { rh: hex(lightPart, 'row-hover'), bg: hex(lightPart, 'bg'), bg2: hex(lightPart, 'bg2'), bg3: hex(lightPart, 'bg3'), bg4: hex(lightPart, 'bg4') }
const D = { rh: hex(darkPart, 'row-hover'), bg: hex(darkPart, 'bg'), bg2: hex(darkPart, 'bg2') }

ok(!!L.rh, 'C1 浅色段定义了 `--row-hover`')
ok(!!D.rh, 'C2 深色段（:root.dark）单独定义了 `--row-hover` —— 深浅必须各给一档，不能共用浅色的值')
ok(L.rh !== D.rh, 'C3 深浅两值不同（同值等于深色没做）')

ok(L.rh && L.bg && gray(L.rh) < gray(L.bg) - 28,
  `C4 浅色：悬停底比页面底**明显更深**（Δ=${L.rh ? (gray(L.bg) - gray(L.rh)).toFixed(1) : '?'}，需 >28；v935 的 24 已实测"看不见"）`)
ok(L.rh && L.bg2 && gray(L.rh) < gray(L.bg2) - 18,
  `C5 浅色：悬停底比**斑马底**也更深且差异够（Δ=${L.rh ? (gray(L.bg2) - gray(L.rh)).toFixed(1) : '?'}，需 >18；v935 只有 11，斑马行肉眼近乎无）`)
ok(L.rh && L.bg3 && L.rh !== L.bg3 && L.rh !== L.bg4,
  'C6 浅色：`--row-hover` 不等于 --bg3 / --bg4（复用输入底/悬浮底就是这次缺陷的起点）')

ok(D.rh && D.bg && gray(D.rh) > gray(D.bg) + 25,
  `C7 深色：悬停底比页面底**明显更亮**（Δ=${D.rh ? (gray(D.rh) - gray(D.bg)).toFixed(1) : '?'}，需 >25）`)
ok(D.rh && D.bg2 && gray(D.rh) > gray(D.bg2) + 15,
  `C8 深色：比斑马底也亮且差异够（Δ=${D.rh ? (gray(D.rh) - gray(D.bg2)).toFixed(1) : '?'}，需 >15；旧值只差 14）`)

/* ── D. 只动背景，不碰布局 ─────────────────────────────────────────────────────────────── */
const BAD = /(^|;)\s*(width|height|min-width|min-height|max-width|max-height|padding|margin|border|border-width|position|top|right|bottom|left|transform|translate|display|flex|font-size|line-height|letter-spacing|zoom)\s*:/
ok(!BAD.test(viewBody) && !BAD.test(editBody),
  'D1 两条悬停规则里没有任何布局/排版属性（行高 19px、列宽、虚拟滚动常量都不受影响）')
ok(!/!important/.test(viewBody) && !/!important/.test(editBody),
  'D2 悬停规则不许用 !important —— 用了会连错误行/条件告警/整行选中的语义色一起抢掉')

/* ── E. 语义色优先 ─────────────────────────────────────────────────────────────────────── */
ok(/:deep\(\.cross-tbl tbody tr\.data-row\.selected\)\{--row-bg:var\(--row-selected\)/.test(src),
  'E1 整行选中读专用 token `--row-selected`，选择器带 tbody 才压得住斑马行（否则深色行移开就掉色）')
ok(/tr\.data-row\.row-error\)\{background:var\(--danger-bg\);--row-bg:var\(--danger-bg\)\}/.test(src),
  'E2 加载失败行仍是警示色（写在悬停规则之后 ⇒ 悬停不抢它）')
ok(/tr\.cond-warn:hover :deep\( > td\)\{background:color-mix\(in srgb,var\(--dan\) 20%/.test(src),
  'E3 条件告警行悬停仍是加深的暖红（!important 在 td 上，压过 tr 的悬停底）')
ok(/tr\.new-row:hover > td\)\{background:color-mix/.test(src),
  'E4 新增行悬停仍是品牌色加深（td 级背景，压过 tr 的悬停底）')
/* 🔴 这条是真会出问题的：`.data-row.selected` 只有 3 类 1 元素，悬停规则没有 selected 却有 2 个元素选择器
   ⇒ 扫过选中行时悬停**压过**选中。旧悬停色近乎等于白，压了看不出来；v935 变明显后就会像"选中丢了"。 */
ok(/:deep\(\.cross-tbl tbody tr\.data-row\.selected:hover\)\{--row-bg:var\(--row-selected-hover\)/.test(src),
  'E5 选中行悬停时保住选中色并再深一档（`--row-selected-hover`），不被悬停灰抹掉')

/* ── F. v936：悬停带必须是「同色等高的直线」 ─────────────────────────────────────────────
 * 用户 2026-11-16（v935 上线后）：「现在看上去不是一条直线，在深色的单元格收窄了，在浅色的
 * 单元格放宽了」。病根：同一条带子里三种底在打架 —— 列斑马纹（8% --t3 逐列交替）、口径色
 * （.sum 暖底 / .final 10% 主色）、冻结列与序号列各刷一次 --row-bg。
 * ⇒ 悬停时整行每个 td 统一涂 `--row-bg` 并清掉 background-image；列斑马纹规则加 `:not(:hover)`。
 */
const bandRe = /:is\(\.cross-viewport,\.edit-grid-wrap\) :deep\(\.cross-tbl tbody tr:not\(\.row-error\)[^{]*\{/
const bandM = bandRe.exec(src)
const bandText = bandM ? bandM[0] : ''
const bandBody = ruleBody(src, bandRe)

ok(!!bandText && /background:var\(--row-bg,var\(--row-hover\)\)/.test(bandBody),
  'F1 悬停行有「整格统一涂色」规则，且读 `--row-bg`（读 --row-hover 会把选中行的品牌色洗白）')
ok(/background-image:none/.test(bandBody),
  'F2 同一条规则里显式 `background-image:none` —— 不清掉它，列斑马纹的竖条还在，带子仍是断的')
ok(/:not\(\.selected\)/.test(bandText) && /:not\(\.invalid\)/.test(bandText) &&
   /:not\(\.warn-low\)/.test(bandText) && /:not\(\.warn-short\)/.test(bandText),
  'F3 状态色不被悬停色盖掉（选中格 / 无效格 / 行内告警 都在 :not() 里）')
ok(!!bandText && !/\.sum\)/.test(bandText) && !/\.final\)/.test(bandText),
  'F4 口径色 `.sum` / `.final` **不**排除 —— 排除就会在带子里挖出米黄块与青绿块（"不是直线"的第二个根因）')
ok((src.match(/:not\(:hover\)/g) || []).length === 2,
  'F5 列斑马纹两条规则（现代 + @supports 兜底）都加了 `:not(:hover)` —— 双保险，不靠特异性硬拼')
ok(!!bandBody && !BAD.test(bandBody), 'F6 整格涂色规则同样不含任何布局属性（行高 19px / 列宽 / 虚拟滚动不受影响）')
ok(!!bandBody && !/!important/.test(bandBody), 'F7 整格涂色规则不用 !important（用了连错误行/告警行一起抢）')
ok(/:not\(\.row-error\)/.test(bandText) && /:not\(\.new-row\)/.test(bandText),
  'F8 错误行与新增行（.new-row 自带品牌底）在 tr 级就被排除，不被统一涂色洗掉')
ok(/--t2:\s*var\(--t1\)/.test(bandBody),
  'F9 悬停行内把 `--t2` 提到 `--t1` —— 底色加深后次要数字会掉到 3.8:1，提亮正好抵回来（v937）')

/* ── G. v938：选中行静止时也要同色、且明显重于悬停 ──────────────────────────────────────
 * 用户：「选中一行后，再把鼠标移到其它地方时选中行的高亮填色消失了」。
 * 病根与 F 组同类：选中色只涂在 tr，每个 td 各有底色（列纹/口径色/透明）把它切碎；
 * 悬停时有 F 组整格涂色兜着，移开就被切散。⇒ 选中行也要一条整格涂色规则。
 */
const selBandSel = /:is\(\.cross-viewport,\.edit-grid-wrap\) :deep\(\.cross-tbl tbody tr\.selected > td[^{]*\{/
const selBandBody = ruleBody(src, selBandSel)
const selBandText = selBandSel.exec(src) ? selBandSel.exec(src)[0] : ''
const ls = { rh: hex(lightPart, 'row-hover'), sel: hex(lightPart, 'row-selected'), selh: hex(lightPart, 'row-selected-hover') }
const ds = { rh: hex(darkPart, 'row-hover'), sel: hex(darkPart, 'row-selected'), selh: hex(darkPart, 'row-selected-hover') }

ok(!!selBandText && /background:var\(--row-bg,var\(--row-selected\)\)/.test(selBandBody) && /background-image:none/.test(selBandBody),
  'G1 选中行**静止时**也有整格涂色规则（读 --row-bg + 清 background-image），移开鼠标不再被列纹/口径色切碎')
ok(/:not\(\.selected\)/.test(selBandText) && /:not\(\.cell-active\)/.test(selBandText) && /:not\(\.warn-low\)/.test(selBandText),
  'G2 选中行的整格涂色同样不盖状态色（选中格 / 活动格 / 行内告警）')
ok(!!ls.rh && !!ls.sel && !!ls.selh && !!ds.rh && !!ds.sel && !!ds.selh,
  'G3 深浅两套主题都定义了 --row-hover / --row-selected / --row-selected-hover 三档')
ok(!!ls.rh && !!ls.sel && gray(ls.sel) < gray(ls.rh) - 10,
  `G4 浅色：选中明显重于悬停（灰度 ${ls.sel ? gray(ls.sel).toFixed(0) : '?'} vs ${ls.rh ? gray(ls.rh).toFixed(0) : '?'}，需差 >10）—— 借鉴舟谱"选中重、悬浮轻"的层级`)
ok(!!ds.rh && !!ds.sel && gray(ds.sel) > gray(ds.rh) + 10,
  `G5 深色：选中比悬停更亮（灰度 ${ds.sel ? gray(ds.sel).toFixed(0) : '?'} vs ${ds.rh ? gray(ds.rh).toFixed(0) : '?'}，需差 >10）`)
ok(!!ls.sel && !!ls.selh && gray(ls.sel) - gray(ls.selh) > 5,
  'G6 选中行悬停还要比静止再深一档（不是直接抹成悬停灰）')

/* ── H. v939：斑马行不掉色 + 编辑态选中高亮 ──────────────────────────────────────────── */
ok(/:deep\(\.cross-tbl tbody tr\.data-row\.selected\)\{--row-bg:var\(--row-selected\)/.test(src),
  'H1 查看态选中规则带 tbody（与斑马行同特异性、写在后面）—— 否则斑马行移开鼠标就掉色')
/* v940：用户明确拍板「点格子也整行亮」⇒ H2 由反向断言翻转为正向。
   v941：用户再拍板「点格子要跟勾选一个色」⇒ 焦点行直接复用 --row-selected，取消 --row-focus 独立档。
   仍守 v378 的另一半：列指示仍只在表头、真选中在 tr 级排除。 */
const focusTr = /:deep\(\.cross-tbl\.edit-tbl tbody tr\.cur-row-hd:not\([^\n]*\)\)\{--row-bg:var\(--row-selected\)/
const focusBand = /:deep\(\.cross-tbl\.edit-tbl tbody tr\.cur-row-hd[^\n]*> td:not\([^{]*\)\{[^}]*background:var\(--row-bg,var\(--row-selected\)\);background-image:none/
ok(focusTr.test(src) && focusBand.test(src),
  'H2 v941 点格子当前行整格涂色且复用 --row-selected（与勾选同色），用户拍板推翻 v378「定位指示不进数据区」')
ok(/:deep\(\.cross-tbl tr\.cur-row-hd > td\.seq-cell\)\{background-image:linear-gradient\(var\(--p-bg\)/.test(src),
  'H3 十字定位的「行号格」青底仍在 —— 新增整行色不能把 v873 的定位指示抹掉')
ok(/tr\.row-sel > td\), \.cross-tbl :deep\( tr\.pick-sel > td\)\{background-image:linear-gradient\(var\(--row-selected\),var\(--row-selected\)\) !important/.test(src),
  'H4 编辑态两种整行选中（拖选 row-sel / 勾选 pick-sel）同用 --row-selected 实色叠层，仍用 !important 保住内联热度与冻结列遮挡')
ok(/'pick-sel':\s*!!row\._sel/.test(rowSrc),
  'H5 行组件给勾选状态下发 pick-sel 类 —— 没有它，勾了复选框也看不出哪几行被选中')

/* ── I. v941：点格子与勾选**同色**，独立 focus 档取消；列指示仍只在表头 ─────────────── */
ok(!/--row-focus/.test(strip(vars)) && !/--row-focus/.test(src),
  'I1 独立档 `--row-focus` 已彻底移除（token 定义 + 规则引用都不许留）—— 留着就会出现「点格子和勾选不同色」')
ok(!!ls.sel && !!ls.rh && gray(ls.rh) > gray(ls.sel) + 10,
  `I2 浅色选中（点格 / 勾选共用）仍明显重于悬停（${ls.rh ? gray(ls.rh).toFixed(0) : '?'} > ${ls.sel ? gray(ls.sel).toFixed(0) : '?'}）—— 取消 focus 档不能把层级也抹平`)
ok(!!ds.sel && !!ds.rh && gray(ds.rh) < gray(ds.sel) - 10,
  `I3 深色选中仍明显亮于悬停（${ds.rh ? gray(ds.rh).toFixed(0) : '?'} < ${ds.sel ? gray(ds.sel).toFixed(0) : '?'}）`)
ok((src.match(/:not\(\.cur-row-hd\) > td/g) || []).length === 2,
  'I4 列斑马纹两条规则（现代 + @supports 兜底）都加 `:not(.cur-row-hd)` —— 不靠特异性硬拼，与 :not(:hover) 双保险')
ok(/tr\.cur-row-hd:not\([^\n]*\.row-sel[^\n]*\.pick-sel/.test(src),
  'I5 焦点行规则仍排除真选中（row-sel 拖行号 / pick-sel 勾选）—— 同色后避免重复叠层，状态语义仍分开')
ok(!/td\.cur-col-hd/.test(src),
  'I6 列指示 cur-col-hd **仍只在表头** —— 数据区不能出现整列涂色，否则退回 v378「点一格整行整列都像被选中」的老坑')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : `\n  ✅ 全部 ${total} 项通过`)
process.exit(failed ? 1 : 0)
