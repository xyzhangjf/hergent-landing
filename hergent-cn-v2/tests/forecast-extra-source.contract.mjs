/* v1038 契约：加减单的「自动 / 手工」必须靠**持久标记**（`forecast_extra_qty.source`），
 * 不能再用「手工值 vs 当前预填」的差值猜。
 *
 * 用户场景（2026-12-18 截图）：主管在 Excel「调整」列把数量减到刚好整箱、贴回本期预报，
 * 屏幕上「加减单(小单位)」却还在显示向下取整的旧数（−3 瓶）。
 *
 * 病灶（真函数复现）：旧 `extraIsAuto` 判据 `|手工值 − 当前预填| < 0.5`：
 *   ① 上次保存把系统预填 −3 瓶写进了 `extra_qty`（= −0.125 箱）；
 *   ② 主管把调整贴到整箱 ⇒ 合计 B 变整箱 ⇒ 当前预填应该变成 0；
 *   ③ |−3 − 0| = 3 ≥ 0.5 ⇒ 旧预填被误判成「主管手填」⇒ 永远盖住预填、最终下单仍向下取整。
 * 根因是「派生值和人工值长得一样，只能猜」。
 *
 * 修法：显式留痕 `source`：
 *   'auto'   = 系统预填（加载后仍按当前合计重算）
 *   'manual' = 主管手填（锁定）
 *   其余（旧数据 'legacy' / 空）= 旧启发式兜底（历史行行为不变）
 *
 * 本契约钉四件事：
 *   ① 行为级：真 import calc.js，验「auto 行 B 变整箱后显示 0（不再卡 −3）」「manual 锁定」
 *      「legacy 退回旧启发式」「extraSaveSource 与 extraIsAuto 同源」；
 *   ② 坏样本自证：按旧判据（差值启发式）跑同一行必须得到 −3（证明契约对病态实现会红）；
 *   ③ 接线级：Forecast.vue 加载 / 保存 / 手输 / 粘贴 / 分摊 / 采纳建议 / 草稿键 / Esc 还原
 *      全链路都要带上标记（缺任一环，保存一次就退回歧义态）；
 *   ④ 回归：清空（extraQty=0）仍回到系统预填（auto），不能被锁死。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  perCase, prefillExtraSmall, extraShowSmall, extraIsAuto, extraAlignSmall,
  extraSaveBox, extraSaveSource, extraSourceOf, extraManualSmall,
} from '../src/utils/forecast/calc.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const PAGE = path.join(ROOT, 'src/pages/Forecast.vue')
const rawVue = fs.readFileSync(PAGE, 'utf8')
const vue = rawVue
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

let failed = 0
const ok = (cond, label, extra = '') => {
  if (cond) console.log('  ✅ ' + label + (extra ? ' ' + extra : ''))
  else { console.log('  ❌ ' + label + (extra ? ' ' + extra : '')); failed++ }
}

/* 一箱 12 瓶。B = 10 瓶时向下取整：F=0 箱 ⇒ 预填 = 0×12 − 10 = −10 瓶（≈ −0.8333 箱）。
   存档值用 extraSaveBox 同一条换算（s / pc）来造，避免手拍一个不对的数。 */
const PC = 12
const mkRow = (total, extraQty, extraSource) => ({
  spec: '500ml*12', unit: '瓶', total,
  extra_qty: extraQty,
  ...(extraSource !== undefined ? { extraSource } : {}),
})
const saveBoxOf = (small) => Math.round(small / PC * 1e6) / 1e6

console.log('① 行为级：auto 行（上次保存的系统预填）在合计变整箱后必须重算，不再卡旧值')
{
  ok(perCase('500ml*12', '瓶') === PC, 'perCase = 12（前提校验）', String(perCase('500ml*12', '瓶')))

  // 上次保存：B=10 ⇒ 预填 −10 瓶；extraSaveBox 落库 −10/12 箱，source='auto'
  const stale = saveBoxOf(-10)
  const autoRowNow = mkRow(24, stale, 'auto')     // 主管把调整贴到 24 瓶（正好 2 整箱）
  ok(prefillExtraSmall(autoRowNow) === 0, '当前合计 24 瓶（整箱）⇒ 预填 = 0')
  ok(extraShowSmall(autoRowNow) === 0,
     'source=auto 的旧预填不再卡住显示：extraShowSmall = 0（修前是 −10）', String(extraShowSmall(autoRowNow)))
  ok(extraIsAuto(autoRowNow) === true, 'extraIsAuto(auto 行) = true（按当前合计重算）')
  ok(extraSaveSource(autoRowNow) === 'auto', '保存仍回传 source=auto（幂等，不会退化成 manual）')

  // 同一行若还挂着旧存档值、但 B 没变：显示仍等于预填（行为与改前一致）
  const autoSame = mkRow(10, stale, 'auto')
  ok(extraShowSmall(autoSame) === -10, 'B 仍是 10 ⇒ auto 行显示 −10（预填正常）')

  // 坏样本自证：旧判据（不看 source，纯差值）在「B 变整箱」那行上会误判成手工 ⇒ 卡 −10
  const legacyGuessAuto = (r) => {
    const man = extraManualSmall(r)
    if (!man) return true
    return Math.abs(man - prefillExtraSmall(r)) < 0.5
  }
  const buggyShow = (r) => {
    const man = extraManualSmall(r)
    return (man && !legacyGuessAuto(r)) ? man : prefillExtraSmall(r)
  }
  ok(buggyShow(autoRowNow) === -10,
     '坏样本：旧差值判据在同一行上给出 −10（卡死），证明本契约能区分病态实现', String(buggyShow(autoRowNow)))
}

console.log('② 行为级：manual 行（主管手填）锁定，不被预填覆盖')
{
  const manRow = mkRow(10, -1, 'manual')   // 手填 −1 箱 = −12 瓶（整箱对齐差额）
  ok(extraShowSmall(manRow) === -12, 'manual 行显示手填值 −12', String(extraShowSmall(manRow)))
  ok(extraIsAuto(manRow) === false, 'extraIsAuto(manual 行) = false')
  ok(extraSaveSource(manRow) === 'manual', '保存回传 source=manual（锁定留痕）')
  const manSave = saveBoxOf(-12)
  ok(extraSaveBox(manRow) === manSave, '保存载荷 extra_qty 原样 = −1 箱', String(extraSaveBox(manRow)))

  // 即使手填值「恰好等于」当前预填，显式 manual 也照样锁定（人在那格敲过 = 他的数）
  const eqRow = mkRow(10, saveBoxOf(-10), 'manual')
  ok(extraIsAuto(eqRow) === false && extraShowSmall(eqRow) === -10,
     '显式 manual 且数值恰等于预填 ⇒ 仍锁定（与旧启发式「恰好相等算 auto」刻意不同）')
}

console.log('③ 行为级：legacy（旧数据）/ 缺字段 ⇒ 退回旧差值启发式，历史行为不变')
{
  const legacyStale = mkRow(24, saveBoxOf(-10), 'legacy')
  ok(extraShowSmall(legacyStale) === -10, 'legacy 行 B 变整箱仍按旧判据显示 −10（历史行为不变）')
  ok(extraIsAuto(legacyStale) === false, 'legacy 行被旧判据判成 manual')

  const legacySame = mkRow(10, saveBoxOf(-10), 'legacy')
  ok(extraIsAuto(legacySame) === true && extraShowSmall(legacySame) === -10,
     'legacy 行数值等于当前预填 ⇒ 仍按 auto 处理（与改前逐字一致）')

  // 后端未升级：字段缺失 / 空串 / null ⇒ 同样走启发式（前后端可各自独立上线）
  const noField = mkRow(10, saveBoxOf(-10))
  ok(extraSourceOf(noField) === '' && extraIsAuto(noField) === true, '缺 extra_source 字段 ⇒ 退回旧启发式')
  ok(extraIsAuto(mkRow(10, saveBoxOf(-10), '')) === true, '空串 source ⇒ 退回旧启发式')
  ok(extraIsAuto(mkRow(10, saveBoxOf(-10), null)) === true, 'null source ⇒ 退回旧启发式')
  // 兼容 snake_case（查看态行用 extra_source）
  ok(extraSourceOf({ extra_source: 'MANUAL' }) === 'manual', 'extraSourceOf 认 snake_case 且归一大小写')
}

console.log('④ 回归：清空回到系统预填（auto），不能被锁死；对齐成 0 也回 auto')
{
  const cleared = mkRow(10, 0, 'auto')
  ok(extraIsAuto(cleared) === true, '清空（extraQty=0）⇒ extraIsAuto = true')
  ok(extraShowSmall(cleared) === -10, '清空后显示预填 −10')
  ok(extraSaveSource(cleared) === 'auto', '清空保存回传 auto')
  // 手输一个刚好凑回原箱数的数（B=12、填 −2 ⇒ 就近对齐回 1 箱 ⇒ 对齐后 0 瓶）⇒ 落库 0，保存为 auto
  const r = mkRow(12, 0, 'auto')
  const aligned = extraAlignSmall(r, -2)
  ok(aligned === 0, 'extraAlignSmall(B=12, 填 −2) = 0（凑回 1 整箱的差额为 0）', String(aligned))
}

console.log('⑤ 接线级：Forecast.vue 全链路都要带标记（缺一环，保存一次就回到歧义态）')
{
  ok(/extra_source:\s*extraSaveSource\(r\)/.test(vue), '保存载荷带 extra_source: extraSaveSource(r)')
  ok(/import\s*\{[^}]*extraSaveSource[^}]*\}\s*from\s*'\.\.\/utils\/forecast\/calc\.js'/.test(vue),
     'Forecast.vue 已导入 extraSaveSource')
  ok(/extraSource:\s*extraSrcByPid\[pd\.id\]/.test(vue), 'loadEditGrid 行对象带上 extraSource（来自 summary 的 extra_source）')
  ok(/extraSrcByPid\[r\.product_id\]|extraSrcByPid\[r\.product_id\]\s*=/.test(rawVue) && /r\.extra_source/.test(vue),
     'loadEditGrid 从 summary 行的 extra_source 收集来源')
  ok(/'extraSource'/.test(rawVue) && /DRAFT_MASTER_KEYS\s*=\s*\[[^\]]*'extraSource'/.test(vue),
     'DRAFT_MASTER_KEYS 含 extraSource（草稿恢复不丢标记）')
  ok(/row\.extraSource\s*=\s*v\s*\?\s*'manual'\s*:\s*'auto'/.test(vue)
     && /row\.extraSource\s*=\s*aligned\s*\?\s*'manual'\s*:\s*'auto'/.test(vue)
     && /row\.extraSource\s*=\s*'auto'/.test(vue),
     'onExtraInput / onExtraCommit 写 manual / auto（清空回 auto）')
  ok(/function onExtraCommit[\s\S]{0,2200}row\.extraSource\s*=\s*aligned\s*\?\s*'manual'\s*:\s*'auto'/.test(vue),
     'onExtraCommit 提交后按对齐结果落 manual / auto')
  ok(/function writeCellVal[\s\S]{0,2600}rw\.extraSource\s*=/.test(vue),
     'writeCellVal（粘贴/填充/清空）写 extra 列时同步打标记')
  ok(/r\.extraSource\s*=\s*'manual'\s*\/\/\s*v1038|adoptSuggestion[\s\S]{0,1600}r\.extraSource\s*=\s*'manual'/.test(vue),
     'adoptSuggestion（采纳建议）打 manual')
  ok(/onAllocApplied[\s\S]{0,600}row\.extraSource\s*=/.test(vue), 'onAllocApplied（分摊回填）打标记')
  ok(/rawExtraSrc/.test(vue) && /pend\.rawExtraSrc/.test(vue), 'Esc 放弃本格修改时一并还原 extraSource')
  // 查看态（loadCross）也要把 extra_source 带进行对象，否则只读表会按旧启发式显示
  ok(/extra_source\s*=\s*r\.extra_source/.test(vue) && /decided,\s*extra_qty,\s*extra_source/.test(vue),
     'loadCross（查看态）行对象带 extra_source')
}

console.log('')
if (failed) { console.log(`FAILED (${failed})`); process.exit(1) }
console.log('ALL PASS')
