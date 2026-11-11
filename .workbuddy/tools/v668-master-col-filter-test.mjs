/* v668 回归单测：主档列的筛选**取值**必须不是空串
   事故（用户截图）：打开「厂家编码」的筛选面板，值清单里只有一项「（空白）」，计数 1/1 ⇒
   这一列根本筛不出东西。根因 = `colByKey` 用 `visibleCols` 建 Map，而 `visibleCols` 的元素
   **没有 `type` 字段** ⇒ `cellText` 的 `col.type === 'master'` 不成立，一路漏到末尾 `return ''`
   ⇒ 每行取值都是空串。受影响的是**全部主档列** + **全部计算列**（后者根本不在 visibleCols 里）。

   生产构建剥离了组件实例、页面又要登录 ⇒ 端到端探针打不到这条分支，故沿用 v666/v667 的做法：
   从 Forecast.vue 原文切出函数真实执行（不复制实现）。源码结构改了切不出来直接抛错，
   绝不静默通过 —— 「测试绿了但测的是旧代码」比没有测试更危险。 */
import fs from 'node:fs'

const SRC = new URL('../../hergent-cn-v2/src/pages/Forecast.vue', import.meta.url).pathname
const s = fs.readFileSync(SRC, 'utf8')
const cut = (startMark, endMark, what) => {
  const a = s.indexOf(startMark)
  const b = a < 0 ? -1 : s.indexOf(endMark, a + startMark.length)
  if (a < 0 || b < 0 || b <= a) throw new Error(`抽不到 ${what} 源码（被改动了？）`)
  return s.slice(a, b)
}

let pass = 0
const fails = []
function t(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) pass++
  else fails.push(`${name}：得到 ${JSON.stringify(got)}，期望 ${JSON.stringify(want)}`)
}

/* ---- 从源码切出三支：colByKey / cfRowVal / cellText + masterVal ---- */
const colByKeySrc = cut('const colByKey = computed(', '/* v666：单个列条件', 'colByKey')
const cfRowValSrc = cut('function cfRowVal(', 'function cfPassOne(', 'cfRowVal')
const cellTextSrc = cut('function cellText(', 'function cellAria(', 'cellText')
const masterValSrc = cut('function masterVal(', '/* v190：录入箱价', 'masterVal')

/* visibleCols 的真实形状（关键：**没有 type**）—— 照抄 visibleCols 的 map 返回字段 */
const visibleCols = [
  { key: 'name', label: '商品名称', fixed: true, cls: 'fc-name' },
  { key: 'product_code', label: '厂家编码', cls: 'fc-code', edit: 'text', deletable: false },
  { key: 'brand', label: '品牌', cls: 'fc-text', edit: 'text', deletable: true },
  { key: 'arrival_lead_days', label: '到货周期', cls: 'fc-text fc-cycle', edit: 'ro',
    fixed: true, deletable: false, fmt: r => (Number(r.arrival_lead_days) > 0 ? '+' + Number(r.arrival_lead_days) + '天' : '—') },
]
/* colOrderList 的真实形状（带 type；计算列只在这里） */
const colOrderList = [
  { type: 'seq', key: 'seq', label: '列设置' },
  ...visibleCols.map(c => ({ type: 'master', key: c.key, label: c.label, cls: c.cls, fmt: c.fmt, fixed: !!c.fixed })),
  { type: 'qty', key: '永诺旗舰店', label: '永诺旗舰店' },
  { type: 'calc', key: 'qty', label: '合计(小单位)' },
  { type: 'calc', key: 'boxes', label: '合计(箱)' },
]

const computed = fn => ({ get value() { return fn() } })
const colByKey = new Function('computed', 'visibleCols', 'colOrderList', colByKeySrc + '\nreturn colByKey')(
  computed, { value: visibleCols }, { value: colOrderList })

/* cellText 内部还要用到的那几个计算函数：只给最小桩，被测分支（master）不碰它们 */
const masterVal = new Function('return ' + masterValSrc.replace('function masterVal', 'function masterVal') + '\nreturn masterVal')()
const stub = () => 0
const cellText = new Function('masterVal', 'fmt', 'boxText', 'rowExtraQty', 'rowFinalQty', 'pricePerCase', 'factoryPrice', 'amountValue',
  cellTextSrc + '\nreturn cellText')(
  masterVal, n => String(n), stub, stub, stub, stub, stub, stub)

const cfRowVal = new Function('colByKey', 'cellText', 'cellValOf', cfRowValSrc + '\nreturn cfRowVal')(
  colByKey, cellText, () => '__FALLBACK__')

/* ---- ① 主档列：必须取到网格里显示的那个值 ---- */
const row = { product_id: 1, name: '蒙牛低温酸奶 100g', product_code: '130200003651', brand: '蒙牛低温（恒滋）', arrival_lead_days: 3, qtyByUnit: { '永诺旗舰店': 12 }, total: 12 }
t('厂家编码取值不是空串（事故本体）', cfRowVal(row, { key: 'product_code', type: 'master' }), '130200003651')
t('商品名称可筛', cfRowVal(row, { key: 'name', type: 'master' }), '蒙牛低温酸奶 100g')
t('品牌可筛', cfRowVal(row, { key: 'brand', type: 'master' }), '蒙牛低温（恒滋）')
t('带 fmt 的列走展示文本（到货周期）', cfRowVal(row, { key: 'arrival_lead_days', type: 'master' }), '+3天')

/* ---- ② 空值口径：网格显示 — 的格，筛选里归「（空白）」一桶 ---- */
const emptyRow = { product_id: 2, name: '无编码商品', product_code: '', brand: '', arrival_lead_days: 0, qtyByUnit: {} }
t('空厂家编码 = 空串（进（空白）桶）', cfRowVal(emptyRow, { key: 'product_code', type: 'master' }), '')
t('未设置到货周期 = 空串（不另立「—」桶）', cfRowVal(emptyRow, { key: 'arrival_lead_days', type: 'master' }), '')
t('空品牌 = 空串', cfRowVal(emptyRow, { key: 'brand', type: 'master' }), '')

/* ---- ③ 计算列：只在 colOrderList 里，也必须取到值（此前同样全空） ---- */
t('计算列取到值，不再返回空串', cfRowVal(row, { key: 'boxes', type: 'calc' }), '0')

/* ---- ④ 客户列走 qty 分支，与主档列互不干扰 ---- */
t('客户列取值照旧', cfRowVal(row, { key: '永诺旗舰店', type: 'qty' }), '12')
t('客户列未报单 = 空串', cfRowVal(row, { key: '某未报客户', type: 'qty' }), '')

/* ---- ⑤ 值清单去重后的规模：模拟 fxInit 的 Set 收集，确认不再是「1 项」 ---- */
const rows = [
  { product_id: 1, product_code: '130200003651' },
  { product_id: 2, product_code: '130200003652' },
  { product_id: 3, product_code: '' },
  { product_id: 4, product_code: '130200003651' },
]
const uniq = new Set(rows.map(r => cfRowVal(r, { key: 'product_code', type: 'master' })))
t('厂家编码值清单 = 2 个编码 + 1 个空白', [...uniq].sort(), ['', '130200003651', '130200003652'].sort())

console.log(`\n通过 ${pass} / ${pass + fails.length}`)
if (fails.length) { fails.forEach(f => console.log('  ✗ ' + f)); process.exit(1) }
console.log('全部通过')
