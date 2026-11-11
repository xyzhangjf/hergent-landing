/* v667「勾选即生效」逻辑单测（真源码抽取，不复制实现）
   本轮最容易写错、又最难靠肉眼发现的是三处**判定**，不是 UI：
     ① 勾满 ⇒ 必须**删掉**该列筛选（否则每列都挂假筛选，漏斗全亮 → 看不出哪列真筛了）；
     ② 一个都不勾 ⇒ 必须落成 `values: []`（筛出 0 行），**不能**退回「不筛」；
     ③ `cfText` 对 `values: []` 要说人话（旧实现会输出「∈ 0 值」）。
   生产构建已剥离 `__vueParentComponent`、页面又要登录 ⇒ 端到端探针跑不到这些分支，
   故沿用 v666 的做法：从 Forecast.vue 原文里切出函数执行。
   ⚠️ 源码改动导致切不出来时直接抛错，不静默通过（避免「测试绿了但测的是旧代码」）。 */
import fs from 'node:fs'

const SRC = new URL('../../hergent-cn-v2/src/pages/Forecast.vue', import.meta.url).pathname
const s = fs.readFileSync(SRC, 'utf8')
const cut = (startMark, endMark, what) => {
  const a = s.indexOf(startMark)
  const b = a < 0 ? -1 : s.indexOf(endMark, a + startMark.length)
  if (a < 0 || b < 0 || b <= a) throw new Error(`抽不到 ${what} 源码（被改动了？）`)
  return s.slice(a, b)
}

const CF_BLANK = '\u0000__blank__'

let pass = 0
const fails = []
function t(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) pass++
  else fails.push(`${name}：得到 ${JSON.stringify(got)}，期望 ${JSON.stringify(want)}`)
}

/* ---- ① fxSync：勾选 → colFilters 的决策表 ---- */
const syncSrc = cut('function fxSync(', 'function fxClearSel(', 'fxSync')
let calls = []
const H = {
  fxOp: { value: 'in' }, fxKey: { value: 'brand' }, fxType: { value: 'master' },
  fxChecked: { value: [] }, fxVals: { value: [] },
}
const fxSync = new Function('fxOp', 'fxKey', 'fxType', 'fxChecked', 'fxVals', 'cfDrop', 'cfPut',
  syncSrc + '\nreturn fxSync')(
  H.fxOp, H.fxKey, H.fxType, H.fxChecked, H.fxVals,
  (k, t) => calls.push(['drop', k, t]),
  (k, t, f) => calls.push(['put', k, t, f])
)
const sync = (checked, all, op = 'in') => {
  calls = []
  H.fxOp.value = op; H.fxChecked.value = checked; H.fxVals.value = all
  fxSync()
  return calls
}

t('勾满 ⇒ 删除该列筛选（不挂假筛选）', sync(['a', 'b'], ['a', 'b']), [['drop', 'brand', 'master']])
t('一个都不勾 ⇒ 落 values: []（筛 0 行，不退回全量）',
  sync([], ['a', 'b']), [['put', 'brand', 'master', { key: 'brand', type: 'master', op: 'in', values: [] }]])
t('部分勾选 ⇒ ∈ 选中值',
  sync(['a'], ['a', 'b']), [['put', 'brand', 'master', { key: 'brand', type: 'master', op: 'in', values: ['a'] }]])
t('条件模式下勾选不写筛选（条件由 applyColFilter 负责）', sync(['a'], ['a', 'b'], 'gt'), [])

/* ---- ② values: [] 在判定层确实筛掉所有行（含空值行） ---- */
const passSrc = cut('function cfPassOne(', '// 列筛选是否放行该行', 'cfPassOne')
const cfPassOne = new Function('CF_BLANK', 'cfRowVal',
  passSrc + '\nreturn cfPassOne')(CF_BLANK, (r, f) => String(r.vals[f.key] ?? ''))
t('values: [] 筛掉有值行', cfPassOne({ vals: { k: '蒙牛' } }, { key: 'k', type: 'master', op: 'in', values: [] }), false)
t('values: [] 也筛掉空值行', cfPassOne({ vals: { k: '' } }, { key: 'k', type: 'master', op: 'in', values: [] }), false)
t('按勾选值仍正常命中', cfPassOne({ vals: { k: '蒙牛' } }, { key: 'k', type: 'master', op: 'in', values: ['蒙牛'] }), true)

/* ---- ③ cfText 对空集合要写人话 ---- */
const opTextSrc = cut('const CF_OP_TEXT = {', '}', 'CF_OP_TEXT') + '}'
const CF_OP_TEXT = new Function(opTextSrc + '\nreturn CF_OP_TEXT')()
const cfTextSrc = cut('function cfText(', 'const CF_OP_TEXT = {', 'cfText')
const cfText = new Function('CF_BLANK', 'CF_OP_TEXT', cfTextSrc + '\nreturn cfText')(CF_BLANK, CF_OP_TEXT)
t('cfText 空选中集合 = 「全不选」', cfText({ op: 'in', values: [] }), '全不选')
t('cfText 单值写等号', cfText({ op: 'in', values: ['蒙牛'] }), '=蒙牛')
t('cfText 三值全列', cfText({ op: 'in', values: ['a', 'b', 'c'] }), '=a、b、c')
t('cfText 多值收计数', cfText({ op: 'in', values: ['a', 'b', 'c', 'd'] }), '∈ 4 值')
t('cfText 空白哨兵', cfText({ op: 'in', values: [CF_BLANK] }), '（空白）')

console.log(`\n通过 ${pass} / ${pass + fails.length}`)
if (fails.length) { fails.forEach(f => console.log('  ✗ ' + f)); process.exit(1) }
console.log('全部通过')
