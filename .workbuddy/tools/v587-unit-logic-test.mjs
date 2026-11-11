/**
 * v587 静态逻辑校验（不进浏览器）：
 *   1) 从 RebateSprint.vue **源码原文**正则抽取 isQtyRow / uVal / uGap，配真实 fmt 执行
 *      —— 测的是文件里那段代码本身，不是复制品。
 *   2) 模板级断言：明细表 5 个数字列必须走 uVal/uGap；不得残留 `¥{{ fmt(` 直接拼接。
 *   3) sprintUnit 三个分支（amount / quantity / mixed）在源码与模板里都存在。
 *   4) SprintChip 必须按 summary.unit 分支，且 mixed 时不打印数额。
 *
 * 为什么需要它：生产构建已剥离 __vueParentComponent，无法在真机上把规则临时改成
 * 数量型（改了还要写库，不能做）。单元级 + 模板级证据合起来才能证明分支真的接上。
 */
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

const ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product/hergent-cn-v2/src'
const SRC = fs.readFileSync(`${ROOT}/components/forecast/RebateSprint.vue`, 'utf8')
const CHIP = fs.readFileSync(`${ROOT}/components/forecast/SprintChip.vue`, 'utf8')
const { fmt } = await import(pathToFileURL(`${ROOT}/utils/forecast/format.js`).href)

let pass = 0, fail = 0
const t = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✅', name) } else { fail++; console.log('  ❌', name, extra) }
}

// ── 1) 抽真实函数并执行
const grab = (re, label) => {
  const m = SRC.match(re)
  if (!m) throw new Error('抽取失败: ' + label)
  return m[0]
}
const code = [
  grab(/const isQtyRow = \(s\) => [^\n]+/, 'isQtyRow'),
  grab(/function uVal \(s, v\) \{[^\n]+\}/, 'uVal'),
  grab(/function uGap \(s, v\) \{[^\n]+\}/, 'uGap'),
].join('\n')
const { uVal, uGap, isQtyRow } = new Function('fmt', code + '\nreturn { uVal, uGap, isQtyRow }')(fmt)

console.log('1) 格式化函数（源码原文执行）')
t('isQtyRow: quantity 规则为真', isQtyRow({ targetType: 'quantity' }) === true)
t('isQtyRow: amount 规则为假', isQtyRow({ targetType: 'amount' }) === false)
t('isQtyRow: null 安全', isQtyRow(null) === false)
const MONEY = uVal({ targetType: 'amount' }, 96000)
const QTY = uVal({ targetType: 'quantity' }, 96000)
t('金额型 → ¥96,000', MONEY === '¥96,000', MONEY)
t('数量型 → 96,000 件', QTY === '96,000 件', QTY)
t('数量型不带 ¥', !QTY.includes('¥'), QTY)
t('金额型不带「件」', !MONEY.includes('件'), MONEY)
const GQ = uGap({ targetType: 'quantity' }, 1234.5)
const GA = uGap({ targetType: 'amount' }, 1234.5)
t('缺口·数量型 → 1,234.5 件', GQ === '1,234.5 件', GQ)
t('缺口·金额型保持原样（不加符号）', GA === '1,234.5', GA)
t('零值也带单位', uVal({ targetType: 'quantity' }, 0) === '0 件', uVal({ targetType: 'quantity' }, 0))

// ── 2) 明细表 5 列都走 helper
console.log('2) 模板：明细表数字列')
const tpl = SRC.slice(SRC.indexOf('<template>'))
const rowLine = (tpl.match(/<tr v-for="s in rebateSprint"[^]*?<\/tr>/) || [''])[0]
t('目标列走 uVal', /uVal\(s, s\.target\)/.test(rowLine))
t('已达成列走 uVal', /uVal\(s, s\.reported\)/.test(rowLine))
t('本期贡献列走 uVal', /uVal\(s, s\.contrib\)/.test(rowLine))
t('缺口列走 uGap', /uGap\(s, s\.gap\)/.test(rowLine))
t('建议均单列走 uVal', /uVal\(s, s\.perOrder\)/.test(rowLine))
t('建议区「本期已报」走 uVal', /本期已报 \{\{ uVal\(s, p\.contrib\) \}\}/.test(tpl))
t('残留「¥{{ fmt(s.」直拼', !/¥\{\{ fmt\(s\./.test(tpl))

// ── 3) 汇总三态
console.log('3) 汇总口径三态')
t('sprintUnit 返回 mixed 分支', /kinds\.size === 1 \? \[\.\.\.kinds\]\[0\] : 'mixed'/.test(SRC))
t('mixed 时 sprintTotalText 为空串', /sprintUnit\.value === 'mixed' \? ''/.test(SRC))
t('摘要行有 mixed 分支文案', /各品牌目标口径不一致（元 \/ 件）/.test(SRC))
t('展开段落有 mixed 分支文案', /下表每行各算各的均单/.test(SRC))
t('摘要行不再直拼 ¥ 总缺口', !/总缺口 <b class="val-warn">¥\{\{/.test(SRC))
t('汇总走 sprintTotalText / sprintPerOrderText',
  /sprintTotalText/.test(SRC) && /sprintPerOrderText/.test(SRC))

// ── 4) 胶囊
console.log('4) 页脚胶囊')
t('summary 带 unit 字段', /unit: sprintUnit\.value/.test(SRC))
t('胶囊读 summary.unit', /s\.value\.unit \|\| 'amount'/.test(CHIP))
t('胶囊数量型用「件」', /\$\{fmt\(v\)\} 件/.test(CHIP))
t('胶囊 mixed 不打印数额', /mixedUnit/.test(CHIP) && /目标口径混用/.test(CHIP))
t('胶囊缺口不再硬编码 ¥', !/缺口 <b>¥\{\{/.test(CHIP))

console.log('---')
console.log(fail === 0 ? `✅ 全部通过（${pass} 项）` : `❌ ${fail} 项失败 / 共 ${pass + fail} 项`)
process.exit(fail === 0 ? 0 : 1)
