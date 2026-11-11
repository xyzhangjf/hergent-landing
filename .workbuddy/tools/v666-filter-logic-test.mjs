/* v666 列筛选判定逻辑单测（真源码抽取执行，不复制实现）
   为什么这么测：`cfPassOne` 的 op 分支是本次最容易写错的地方（数值剥字符、between 边界、空值哨兵），
   而生产构建已剥离 `__vueParentComponent`、页面又需要登录 ⇒ 端到端探针跑不到这些分支。
   做法：从 Forecast.vue **原文**里切出 cfPassOne 的源码，用一个 stub 的 cfRowVal 驱动它。
   ⚠️ 一旦源码改动导致切不出来，本脚本会直接报错而不是静默通过（避免「测试绿了但测的是旧代码」）。 */
import fs from 'node:fs'

const SRC = new URL('../../hergent-cn-v2/src/pages/Forecast.vue', import.meta.url).pathname
const s = fs.readFileSync(SRC, 'utf8')

const start = s.indexOf('function cfPassOne(')
const end = s.indexOf('// 列筛选是否放行该行')
if (start < 0 || end < 0 || end <= start) throw new Error('抽不到 cfPassOne 源码（模板被改动了？）')
const code = s.slice(start, end)

const CF_BLANK = '\u0000__blank__'
const cfPassOne = new Function('CF_BLANK', 'cfRowVal',
  code + '\nreturn cfPassOne')(CF_BLANK, (r, f) => String(r.vals[f.key] ?? ''))

let pass = 0
const fails = []
function t(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) pass++
  else fails.push(`${name}：得到 ${JSON.stringify(got)}，期望 ${JSON.stringify(want)}`)
}
const row = (vals) => ({ vals })
const F = (op, extra = {}) => ({ key: 'k', type: 'master', op, ...extra })

// 值清单（多选）—— 空值用哨兵表示
t('in 命中', cfPassOne(row({ k: '蒙牛' }), F('in', { values: ['蒙牛', '伊利'] })), true)
t('in 未命中', cfPassOne(row({ k: '光明' }), F('in', { values: ['蒙牛'] })), false)
t('in 空白项命中', cfPassOne(row({ k: '' }), F('in', { values: [CF_BLANK] })), true)
t('in 空白项不误伤有值行', cfPassOne(row({ k: '蒙牛' }), F('in', { values: [CF_BLANK] })), false)

// 空/非空
t('blank 命中空串', cfPassOne(row({ k: '' }), F('blank')), true)
t('blank 不命中 0', cfPassOne(row({ k: '0' }), F('blank')), false)
t('notBlank', cfPassOne(row({ k: 'x' }), F('notBlank')), true)

// 文本
t('contains', cfPassOne(row({ k: '蒙牛低温' }), F('contains', { a: '蒙牛' })), true)
t('contains 大小写不敏感', cfPassOne(row({ k: 'ABC' }), F('contains', { a: 'abc' })), true)
t('notContains', cfPassOne(row({ k: '蒙牛' }), F('notContains', { a: '蒙牛' })), false)
t('eq', cfPassOne(row({ k: '24盒' }), F('eq', { a: '24盒' })), true)
t('neq', cfPassOne(row({ k: '24盒' }), F('neq', { a: '24盒' })), false)
t('startsWith', cfPassOne(row({ k: '恒滋/24' }), F('startsWith', { a: '恒滋' })), true)
t('endsWith', cfPassOne(row({ k: '恒滋/24' }), F('endsWith', { a: '24' })), true)

// 数值（含混排值剥字符）
t('gt 混排「24盒」', cfPassOne(row({ k: '24盒' }), F('gt', { a: '12' })), true)
t('gte 等于', cfPassOne(row({ k: '24' }), F('gte', { a: '24' })), true)
t('lt', cfPassOne(row({ k: '3' }), F('lt', { a: '12' })), true)
t('lte', cfPassOne(row({ k: '12' }), F('lte', { a: '12' })), true)
t('between 边界含端点', cfPassOne(row({ k: '24' }), F('between', { a: '12', b: '24' })), true)
t('between 逆序参数也能用', cfPassOne(row({ k: '20' }), F('between', { a: '24', b: '12' })), true)
t('between 越界', cfPassOne(row({ k: '36' }), F('between', { a: '12', b: '24' })), false)
t('数值条件遇非数字行 → 排除（不误放行）', cfPassOne(row({ k: '—' }), F('gt', { a: '0' })), false)
t('数值条件没填 a → 排除', cfPassOne(row({ k: '5' }), F('gt', { a: '' })), false)

// 未知 op：放行（防御性，不静默筛空整表）
t('未知 op 放行', cfPassOne(row({ k: 'x' }), F('weird')), true)

console.log(`v666 筛选判定：${pass} 通过 / ${fails.length} 失败`)
if (fails.length) { fails.forEach(f => console.log('  ✗ ' + f)); process.exit(1) }
