/* v911 护栏：工具栏「装饰性前置图标」必须清干净，且「强共识 / 纯图标 / 展开箭头」一个都不许丢
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-15）：「请评估这些图标是否真正必要，去掉后页面是否会更加简洁干净」
 *   → 分析后拍板「现在动手」，只做第一步的纯减法。
 *
 * 病根不是「图标多」，是**没有规则**（实测：报单页 60% 按钮带图标，其余 26 页平均 13%）；
 * 同一容器里还混杂（工具箱 8 项 3 有 5 无 ⇒ 文字左边缘错位 46px；
 * 编辑态第二行 5 个按钮只有「补录商品」带 + ⇒ 宽 52/52/52/102/50 参差）。
 *
 * 本护栏钉两件事：
 *   A. 装饰性前置图标不许回来（文字已自证的那批）
 *   B. 三类别误删 —— 纯图标按钮（无文字，图标是唯一载体）、强共识图标、展开箭头 chevron
 *
 * 🔴 B 为什么必须单独钉：窄屏有 `.np-txt`(≤1369) / `.tb-ai-txt`(≤1459) / `.tb-board-txt`(≤1539,≤1339)
 *   三处把文字 display:none —— 那几个按钮在窄屏下**只剩图标**。谁要是照着这份护栏「顺手把
 *   .btn 里的 svg 全删了」，窄屏就会出现空白按钮。这是本次最容易被误伤的地方。
 *
 * 判别力自证：`HG_SRC_ROOT=<v910 旧源码副本>` 必 FAIL（旧版这批按钮都带前置图标）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
if (!fs.existsSync(F)) { console.error('  ❌ 找不到 ' + F); process.exit(1) }
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const src = strip(fs.readFileSync(F, 'utf8'))
/* 缩放组在独立组件里（−/＋ 是字符本身，只有「重置」用 refresh 图标） */
const Z = path.join(SRC, 'components/GridZoomCtl.vue')
if (!fs.existsSync(Z)) { console.error('  ❌ 找不到 ' + Z); process.exit(1) }
const zoom = strip(fs.readFileSync(Z, 'utf8'))

let failed = 0
const ok = (cond, label) => {
  if (cond) console.log('  ✅ ' + label)
  else { console.log('  ❌ ' + label); failed++ }
}

/* 取「包含 marker 的 button 块」，返回数组（同一按钮可能在查看态/编辑态各有一份） */
function btnBlocks(text, marker) {
  const out = []
  const re = /<button\b[\s\S]*?<\/button>/g
  let m
  while ((m = re.exec(text))) if (m[0].includes(marker)) out.push(m[0])
  return out
}
/* 块内用到的图标名集合 */
const iconNames = blk => [...blk.matchAll(/<Icon[^>]*name="([^"]+)"/g)].map(x => x[1])
const onlyChevron = blk => iconNames(blk).every(n => n === 'chevron-down')

console.log('v911 · 工具栏装饰图标已清；纯图标/强共识/展开箭头不许丢')

/* ============ A. 装饰性前置图标已清 ============ */
const A = [
  ['品牌（查看+编辑两态）', 'toggleBrandPop', 2, true],
  ['今日下单（查看+编辑两态）', 'toggleTodayOnly', 2, false],
  ['复制报单（仅查看态）', 'toggleCopyMenu', 1, true],
  ['批量操作（编辑态）', 'toggleBatchMenu', 1, true],
  ['新增客户列（编辑态）', 'toggleAddColPop', 1, true],
  ['补录商品（两处同构）', 'addRow', 2, false],
  ['工具箱·审批流', 'subOpen=!subOpen', 1, false],
  ['工具箱·推送企微审批', 'pushForecast', 1, false],
  ['工具箱·打印', 'printGrid', 1, false]
]
for (const [label, marker, expectN, keepChevron] of A) {
  const blks = btnBlocks(src, marker)
  ok(blks.length === expectN, `A·${label} 命中 ${blks.length}/${expectN} 处（少一处说明被删/被重构，需重新核对）`)
  if (!blks.length) continue
  const bad = blks.filter(b => keepChevron ? !onlyChevron(b) : iconNames(b).length > 0)
  ok(bad.length === 0, `A·${label} 不许再带${keepChevron ? '装饰图标（chevron-down 除外）' : '任何图标'}`
    + (bad.length ? ' → 残留 ' + iconNames(bad[0]).join(',') : ''))
}

/* 导出下拉：7 项曾用 5 个重复的 ⬇，同图形重复即失去区分力，整组清掉 */
const expMarkers = ['exportAllXlsx(); exportMenuOpen=false', 'ctxExportSel(); exportMenuOpen=false',
  'exportDiffXlsx(); exportMenuOpen=false', 'copyReportMatrix()', "zhoupuGen('zhoupu-pickup')",
  "zhoupuGen('zhoupu-transfer')", "zhoupuGen('zhoupu-all')"]
const expBad = expMarkers.filter(mk => {
  const b = btnBlocks(src, mk)
  return b.length && iconNames(b[0]).length > 0
})
ok(expBad.length === 0, 'A·导出下拉 7 项均无图标（5 个重复 ⬇ 等于没有图标）'
  + (expBad.length ? ' → 残留：' + expBad.join(' / ') : ''))

/* ============ B. 三类别误删 ============ */
/* B1 纯图标按钮：删了图标 = 按钮变空白 */
const B1 = [
  ['全屏 ⛶', /<button class="grid-fs-btn"[\s\S]{0,400}?<Icon name="fullscreen"/],
  ['列设置 ⚙', /<button class="col-cfg gear"[^>]*><Icon name="settings"/],
  ['弹窗关闭 ✕', /class="imp-x"[^>]*><Icon name="close"/]
]
for (const [label, re] of B1) ok(re.test(src), `B1 ${label} 必须保留（无文字，图标是唯一载体）`)
ok(/class="zb-btn zb-reset"[^>]*><Icon name="refresh"/.test(zoom),
  'B1 缩放重置 ⟳ 必须保留（在 GridZoomCtl.vue 里；−/＋ 是字符、只有它是图标）')

/* B2 强共识图标：+ / ⬆ / ⬇ / ✏ / ✦ / 🔍 —— 其中三个在窄屏是文字被隐藏后的唯一载体 */
const B2 = [
  ['新建期次 +', '<Icon name="plus"/> <span class="np-txt">新建期次</span>'],
  ['导入 ⬆', '<Icon name="upload"/> 导入</button>'],
  ['导出 ⬇ + ▾', '<Icon name="download"/> 导出 <Icon name="chevron-down"/>'],
  ['改单 ✏', '<Icon name="edit"/> {{ loadingEdit'],
  ['补货建议 ✦', '<Icon name="sparkle"/> <span class="tb-ai-txt">补货建议</span>'],
  ['日志 ☰', '<Icon name="list"/> 日志</button>'],
  ['搜索框 🔍', '<Icon name="search"/>']
]
for (const [label, frag] of B2) ok(src.includes(frag), `B2 ${label} 必须保留（${label.includes('新建期次') || label.includes('补货建议') ? '窄屏文字被 CSS 隐藏，图标是唯一载体' : '强共识，跨行业通用'}）`)

/* B3 展开箭头：按钮后面那个 ▾ 是「能点开」的结构信号，不是装饰 */
const chevronBtns = [['品牌', 'toggleBrandPop'], ['复制报单', 'toggleCopyMenu'],
  ['批量操作', 'toggleBatchMenu'], ['新增客户列', 'toggleAddColPop'], ['导出', 'toggleTbPop(\'export\')']]
for (const [label, mk] of chevronBtns) {
  const b = btnBlocks(src, mk)
  ok(b.length > 0 && b.every(x => iconNames(x).includes('chevron-down')),
    `B3 ${label} 的展开箭头 ▾ 不许删（删了用户不知道能点开）`)
}

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部通过')
process.exit(failed ? 1 : 0)
