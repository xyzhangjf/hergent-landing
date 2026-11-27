/* v893 护栏：表尾/汇总条的合计必须**跟着筛选走**（Excel SUBTOTAL 语义），且「存进去的」不许跟着缩水
 * ---------------------------------------------------------------------------------------------
 * 用户原话（2026-11-14）：「筛选品牌后合计金额出现功能回退：此前只显示所选品牌的合计量，
 *   现在选择任意品牌都显示全部品牌的合计量。」
 *
 * 事实（真机取证，期次 47）：
 *   只读态 → 选「蒙牛低温」= 10,712 / ¥61,463.2（对），选「简爱」= 2,157 / ¥12,097.9（对）
 *   改单态 → 两个品牌都还是 16,459 / ¥86,807.18（全品牌），旁边还写着「含被筛选隐藏的行」。
 *   即：**改单态的四个聚合槽（aggTotals / editTotalQty / editTotalBoxes / editTotalAmount）
 *   全都按 liveRows 全表累加，一个筛选条件都没看**。
 *
 * 根因不是手误，是 v666 的**设计选择**：只读页脚改成跟筛选，改单态故意保留全量（怕「保存也只存
 *   筛出来的行」这个误解）。代价是「筛了等于没筛」——用户在改单核对金额时正是最需要按品牌分工的
 *   场景，于是当场报障。v893 的修法是**把两态统一成筛后口径**，把「保存/推送仍是全量」写成文案，
 *   而不是靠「数字不动」去暗示。
 *
 * 所以本护栏钉三件事，缺一条就会重回事故：
 *   A. 显示聚合（aggTotals）必须把「筛出来的行」单独累加一遍，判据与渲染共用 rowFilterPass；
 *   B. 保存/推送用的 editTotalQty/Amount/Boxes **必须继续是全表**（不能被顺手改掉，
 *      那会静默把「这个期次一共多少」改成「你筛出来多少」）；
 *   C. 编辑态汇总条不许再出现「含被筛选隐藏的行」这种反向文案，且全期对照不许读 cross.grand
 *      （编辑态的 cross.grand.amount 恒为 0，真机第一版就显示成「全期 ¥0」）。
 *
 * 判别力自证：HG_SRC_ROOT=<v892 旧源码副本（git show HEAD:...）> 跑出多条 FAIL / exit 1。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = process.env.HG_SRC_ROOT || path.join(ROOT, 'src')
const F = path.join(SRC, 'pages/Forecast.vue')
const AGG = path.join(SRC, 'components/forecast/ForecastAgg.vue')
for (const f of [F, AGG]) {
  if (!fs.existsSync(f)) { console.error('  ❌ 找不到 ' + f); process.exit(1) }
}
const raw = fs.readFileSync(F, 'utf8')
const aggRaw = fs.readFileSync(AGG, 'utf8')

/* 注释里写满了「反例说明」，扫进去全是假阳性 —— 一律剥掉再判 */
const strip = s => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
const src = strip(raw)
const aggSrc = strip(aggRaw)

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

console.log('v893 · 合计跟筛选走（+ 保存/推送仍全量）')

/* ---------- A. 显示聚合：aggTotals 必须筛后累加 ---------- */
const aggBlock = slice(src, /const aggTotals = computed\(/, /function recomputeTotals\(/)
ok(aggBlock.length > 200, 'T0 找到 aggTotals 计算块', `len=${aggBlock.length}`)
ok(/const\s+filt\s*=\s*cfOn\.value\s*\?\s*blank\(\)\s*:\s*null/.test(aggBlock),
  'T1 筛选生效时另建一份「筛后」累加器（无筛选只跑一遍，不额外开销）')
ok(/if\s*\(\s*filt\s*&&\s*rowFilterPass\(r\)\s*\)/.test(aggBlock),
  'T2 筛后行判据必须是 rowFilterPass —— 与渲染/只读页脚同一把尺子')
ok(/const\s+t\s*=\s*filt\s*\|\|\s*full/.test(aggBlock),
  'T3 对外槽位取「筛后」（无筛选时回落全量，保证不筛时数字与以前逐字相同）')
ok(/zero:\s*full\.zero/.test(aggBlock),
  'T4 zero 例外：恒按全表（hideZeroReport 本身在 cfOn 里，筛后数会恒为 0，文案变「已隐藏 0 个」）')
ok(/rowsShown:\s*t\.rows/.test(aggBlock) && /rowsTotal:\s*allRows\.length/.test(aggBlock),
  'T5 输出「覆盖行数 / 总行数」两槽，供汇总条自证「筛选后 N / 共 M 行」')
ok(/allQty:\s*full\.qty/.test(aggBlock) && /allAmount:\s*full\.amount/.test(aggBlock),
  'T6 另出「全期」两槽（取 full，不取 cross.grand —— 编辑态 grand.amount 恒 0）')

/* ---------- B. 保存/推送：必须全表 ---------- */
const q = slice(src, /const editTotalQty = computed\(/, /const editTotalBoxes = computed\(/)
const box = slice(src, /const editTotalBoxes = computed\(/, /const draftRestored/)
ok(q.length > 20 && /liveRows\.value\.reduce/.test(q) && !/rowFilterPass/.test(q),
  'T7 editTotalQty / editTotalAmount 仍按 liveRows 全表（保存与推送的口径不许跟筛选缩水）')
ok(box.length > 10 && /liveRows\.value\.reduce/.test(box) && !/rowFilterPass/.test(box),
  'T8 editTotalBoxes 同样全表（推送正文「合计(箱)」用它）')
const push = slice(src, /function pushForecast|async function pushForecast/, /function exportXlsx/)
ok(/editTotalQty\.value/.test(push) && /editTotalAmount\.value/.test(push),
  'T9 推送报文仍取 editTotalQty/editTotalAmount（全量），没被换成显示槽')

/* ---------- C. 汇总条文案：不许再说反话 ---------- */
const esBlock = slice(src, /<div class="edit-summary">/, /esc|<\/div>\s*<\/div>/)
ok(!/含被筛选隐藏的行/.test(src),
  'T10 已删除「含被筛选隐藏的行」这句反向文案（它描述的正是被修掉的错误行为）')
ok(/筛选后\s*<ForecastAgg kind="editRowsShown"\/>\s*\/\s*共\s*<ForecastAgg kind="editRowsTotal"\/>/.test(esBlock),
  'T11 汇总条自证「筛选后 N / 共 M 行」')
ok(/保存与推送仍是全量/.test(esBlock),
  'T12 汇总条明写「保存与推送仍是全量」（合计跟筛选走之后，这句是唯一的防误解）')
ok(/全期：合计\s*<ForecastAgg kind="editAllQty"\/>/.test(esBlock) &&
   /<ForecastAgg kind="editAllAmount"\/>/.test(esBlock),
  'T13 筛选时给「全期」对照，且走 editAllQty/editAllAmount（不是 grandQty/grandAmountBar）')
ok(!/kind="grandAmountBar"/.test(esBlock),
  'T14 汇总条不许读 cross.grand.amount（编辑态它是 0，会显示「全期 ¥0」）')

/* ---------- D. 只读态不许被顺手改坏 ---------- */
ok(/function footNum\(k\)\s*\{\s*return cfOn\.value \? footTotals\.value\[k\] : cross\.value\.grand\[k\]/.test(src),
  'T15 只读页脚 footNum 仍是「有筛选用筛后、无筛选用全期」')

/* ---------- E. 子组件的槽位必须与父侧同名 ---------- */
for (const k of ['editRowsShown', 'editRowsTotal', 'editAllQty', 'editAllAmount']) {
  ok(new RegExp(`case '${k}':`).test(aggSrc), `T16 ForecastAgg 已接住槽位 ${k}`)
}
ok(/case 'editAllAmount':\s*return '¥' \+ fmt\(v\)/.test(aggSrc),
  'T17 editAllAmount 显示成 ¥ 前缀（与其他金额槽一致）')

console.log(failed ? `\n  ❌ ${failed} 项未通过` : '\n  ✅ 全部 18 项通过')
process.exit(failed ? 1 : 0)
