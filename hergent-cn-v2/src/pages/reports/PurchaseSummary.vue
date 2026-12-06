<template>
  <ReportTable
    title="采购汇总表"
    subtitle="按商品 / 品牌 / 类别 / 供应商 / 仓库 / 经办人汇总采购（商品明细口径，排除已作废）"
    :table-title="tableTitle"
    :columns="columns"
    :rows="displayRows"
    :kpis="kpis"
    :footer="footer"
    :footer-note="footerNote"
    :loading="loading"
    :err="err"
    :row-class="rowClass"
    empty-hint="暂无采购汇总数据。"
    filterable
    @reload="load"
    @filter="onFilter"
  >
    <template #filters>
      <div class="ps-bar">
        <div class="ps-dim">
          <button v-for="d in DIMS" :key="d.key" type="button" class="ps-dim-btn"
                  :class="{ on: dim === d.key }" @click="switchDim(d.key)">{{ d.label }}</button>
        </div>

        <div class="ps-tools">
          <label class="ps-field">
            <span>展开组合</span>
            <select :value="sub" class="ps-sel" @change="onSubChange($event.target.value)">
              <option value="">不展开</option>
              <option v-for="o in subOptions" :key="o.key" :value="o.key">
                {{ o.label }}{{ SUB_FOR[dim] === o.key ? '（常用）' : '' }}
              </option>
            </select>
          </label>

          <div class="ps-qty">
            <span>数量按</span>
            <button type="button" class="ps-dim-btn" :class="{ on: qtyMode === 'native' }"
                    @click="setQty('native')">原单位</button>
            <button type="button" class="ps-dim-btn" :class="{ on: qtyMode === 'base' }"
                    @click="setQty('base')">小单位</button>
          </div>
        </div>
      </div>
    </template>

    <template #extra>
      <div class="card pps-card">
        <div class="sec-hd"><span>按状态</span></div>
        <div v-if="byStatus.length" class="table-wrap freeze-list">
          <table class="tbl">
            <thead><tr><th>状态</th><th class="num">单数</th><th class="num">金额</th></tr></thead>
            <tbody>
              <tr v-for="r in byStatus" :key="r.status">
                <td>{{ statusText(r.status) }}</td>
                <td class="num">{{ r.cnt }}</td>
                <td class="num">{{ fmtMoney(r.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="state-empty">暂无状态分布数据。</div>
      </div>
    </template>

    <template #footnote>
      金额按商品明细成交额统计（各商品行金额之和）。
      <template v-if="dimSum.docs_without_items">
        早期导入的 {{ dimSum.docs_without_items }} 张采购单只有单据金额、未记录商品明细（合计 ¥{{ fmtNum(dimSum.amount_without_items) }}），
        无法计入上方按维度的金额，属真实数据原因、非系统少算。
      </template>
      <template v-else>当前筛选范围内没有缺失商品明细的单据。</template>

      <template v-if="qtyMode === 'base'">
        <br>
        小单位数量按商品档案的换算比现算（1 件 / 1 组 = 多少最小单位），不用单据里的旧数量列。
        <template v-if="dimSum.qty_unconverted_lines">
          <span class="ps-warn">
            其中 {{ dimSum.qty_unconverted_lines }} 行（原单共 {{ fmtQty(dimSum.qty_unconverted_qty) }} 件）在档案里找不到对应单位换算
            （例如明细记「杯」、档案最小单位是「组」），这些行未计入小单位数量，行名后带 ⚠。
          </span>
        </template>
      </template>
      <template v-else>
        <br>
        同一行里不同商品可能用不同单位（箱 / 盒 / 杯），这些数字不能相加，所以「原单位」只适合逐行看，
        要加总请切到「小单位」。
        <template v-if="sub">
          <br>
          展开后每个汇总下面缩进显示的是它的二级组合（{{ dimLabel }} + {{ subLabel }}），组合金额相加等于上一行的金额。
        </template>
      </template>
      <br>
      重量、体积、成本差额当前无有效数据，暂不展示。数据只读，改采购数据请到「采购单」模块。
    </template>
  </ReportTable>
</template>

<script setup>
/* 采购汇总表（v1000-A 多维 + v1001 展开组合 / 数量口径切换）
   主数据源 GET /api/reports/purchase-dim-summary（商品明细口径、多维、可带子维度）。
   按状态小表仍走原端点 GET /api/reports/purchase-summary，保留原有信息不丢。
   🔴 合计全部走后端 summary，前端不重算；89 万差额由后端显式给出，前端照实标注。
   🔴 数量两套口径都由后端算好一起返回（qty_native 原单位 / qty_base 折最小单位），
      前端切换只切显示，不重算、不四舍五入 —— 「率」和「量」都不能在前端算。 */
import ReportTable from '../../components/ReportTable.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { reportsApi } from '../../api/modules'

const route = useRoute()
const router = useRouter()

const DIMS = [
  { key: 'product', label: '按商品' },
  { key: 'brand', label: '按品牌' },
  { key: 'category', label: '按类别' },
  { key: 'supplier', label: '按供应商' },
  { key: 'warehouse', label: '按仓库' },
  { key: 'operator', label: '按经办人' },
]
const DIM_LABEL = Object.fromEntries(DIMS.map((d) => [d.key, d.label.replace('按', '')]))

/* v1001 展开组合：每个主维度给一个默认子维度（都是生产有真实数据、且最能说明问题的下一级）。
   product 自己已是最细粒度，没有更细的子维度 —— 不给它编一个假层级。 */
const SUB_FOR = {
  brand: 'product',
  category: 'product',
  supplier: 'product',
  warehouse: 'product',
  operator: 'supplier',
}

const loading = ref(true)
const err = ref('')
const dim = ref('supplier')
const sub = ref('')
const qtyMode = ref('base')
const rows = ref([])
const dimSum = ref({
  order_count: 0, item_lines: 0, item_amount: 0, qty_base: 0,
  qty_unconverted_lines: 0, qty_unconverted_qty: 0,
  docs_without_items: 0, amount_without_items: 0,
})
const byStatus = ref([])

const statusMap = { draft: '草稿', confirmed: '已确认', received: '已收货', cancelled: '已作废', audit: '待审核' }
function statusText (st) { return statusMap[st] || st || '未知' }
const dimLabel = computed(() => DIM_LABEL[dim.value] || '商品')
const subLabel = computed(() => DIM_LABEL[sub.value] || '')
const tableTitle = computed(() => (sub.value ? dimLabel.value + ' + ' + subLabel.value + '组合汇总' : dimLabel.value + '采购汇总'))

/* 可选子维度：除当前主维度以外的全部（组合汇总本来就该能自由配两维，不锁死成固定搭配）。
   默认不展开；SUB_FOR 只用来在界面提示「这个维度常配哪个下一级」，不限制用户选别的。 */
const subOptions = computed(() => DIMS.filter((d) => d.key !== dim.value))

/* 表格行：主行 + （已展开时）它的二级组合子行。子行只是展示，不参与任何合计。 */
const displayRows = computed(() => {
  const out = []
  for (const r of rows.value) {
    out.push({
      ...r,
      dim_name: r.dim_name + (r.qty_unconverted_lines > 0 ? ' ⚠' : ''),
      qty: qtyMode.value === 'base' ? r.qty_base : r.qty_native,
    })
    if (sub.value) {
      for (const c of (r.children || [])) {
        out.push({
          ...c,
          dim_name: '└ ' + c.dim_name + (c.qty_unconverted_lines > 0 ? ' ⚠' : ''),
          qty: qtyMode.value === 'base' ? c.qty_base : c.qty_native,
          _child: true,
        })
      }
    }
  }
  return out
})

function rowClass (r) { return r && r._child ? 'ps-child-row' : '' }

/* B-1（v1024）：表尾合计 —— **只读后端 `dimSum`，前端一行都不累加**。
   🔴 为什么这条在本页尤其要紧：展开组合时 `displayRows` 同时含主行与二级子行，
      对可见行求和会把同一笔采购算两遍；而后端 summary 是按同一筛选算的全量聚合。
   🔴 数量列跟随「数量按」切换（最小单位 / 原单位），与表体同口径。 */
const footer = computed(() => [
  '合计',
  dimSum.value.order_count,
  dimSum.value.item_lines,
  qtyMode.value === 'base' ? dimSum.value.qty_base : dimSum.value.qty_native,
  dimSum.value.item_amount,
])
const footerNote = computed(() =>
  '合计为当前筛选范围内的全部采购；展开组合时表内的二级子行不重复计入。')

const columns = computed(() => [
  { key: 'dim_name', label: sub.value ? dimLabel.value + ' / ' + subLabel.value : dimLabel.value },
  { key: 'order_count', label: '单数', fmt: 'num', cls: 'num' },
  { key: 'item_lines', label: '明细行', fmt: 'num', cls: 'num' },
  { key: 'qty', label: qtyMode.value === 'base' ? '数量(最小单位)' : '数量(原单位)', fmt: 'num', cls: 'num' },
  { key: 'amount', label: '成交金额', fmt: 'rmb', cls: 'num' },
])

const kpis = computed(() => {
  const base = [
    { label: '涉及采购单', value: fmtQty(dimSum.value.order_count), sub: '有商品明细的单据数' },
    { label: '商品明细行', value: fmtQty(dimSum.value.item_lines), sub: '当前筛选范围全部匹配行' },
    {
      label: '商品成交金额',
      value: '¥' + fmtNum(dimSum.value.item_amount),
      sub: dimSum.value.docs_without_items
        ? '另有 ' + dimSum.value.docs_without_items + ' 张无明细单 ¥' + fmtNum(dimSum.value.amount_without_items) + ' 未计入'
        : '各商品行金额合计',
    },
  ]
  /* 第 4 张卡必须跟着「数量按」切换 —— v1001 真机验收发现固定写「折最小单位数量」
     会让切到原单位后表头（数量(原单位)）与 KPI 自相矛盾。 */
  base.push(qtyMode.value === 'base'
    ? {
        label: '折最小单位数量',
        value: fmtQty(dimSum.value.qty_base),
        sub: dimSum.value.qty_unconverted_lines
          ? '另有 ' + dimSum.value.qty_unconverted_lines + ' 行无档案换算比，未计入'
          : '按商品档案换算比现算',
      }
    : {
        label: '原单位数量合计',
        value: fmtQty(dimSum.value.qty_native),
        sub: '含全部明细行，不同单位不能相加',
      })
  return base
})

/* 计数与数量用「最少 0 位、最多 2 位」：662 不能显示成 662.00（单数没有小数），
   折算后若真有半箱之类的小数仍如实显示，不做四舍五入到整数。金额另走 fmtNum（固定 2 位）。 */
function fmtQty (n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
function fmtNum (n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function fmtMoney (n) {
  return '¥' + fmtNum(n)
}

const filter = ref({ date_from: '', date_to: '' })
function qsStr (extraDim, extraSub) {
  const p = []
  if (extraDim) p.push('dim=' + encodeURIComponent(extraDim))
  if (extraSub) p.push('sub=' + encodeURIComponent(extraSub))
  if (filter.value.date_from) p.push('date_from=' + encodeURIComponent(filter.value.date_from))
  if (filter.value.date_to) p.push('date_to=' + encodeURIComponent(filter.value.date_to))
  return '?' + p.join('&')
}
function onFilter (r) { filter.value = { ...r }; load() }
function switchDim (d) {
  if (dim.value === d) return
  dim.value = d
  sub.value = ''          // 换维度就收起上次的组合，避免「按品牌 + 商品」这种对不上的残留
  syncUrl()
  load()
}
function onSubChange (v) {
  sub.value = v || ''
  syncUrl()
  load()
}
function setQty (v) {
  if (qtyMode.value === v) return
  qtyMode.value = v
  syncUrl()
}

/* URL 同步（v1002）：维度 / 展开组合 / 数量口径写进地址栏，刷新、分享、从侧栏再进来都还原现场。
   只同步这三项，日期筛选沿用 ReportTable 自己的行为，避免两处状态打架。 */
const VALID_DIM = new Set(DIMS.map((d) => d.key))
function initFromUrl () {
  const q = route.query || {}
  const d = String(q.dim || '')
  if (VALID_DIM.has(d)) dim.value = d
  const s = String(q.sub || '')
  if (s && s !== dim.value && VALID_DIM.has(s)) sub.value = s
  const m = String(q.qty || '')
  if (m === 'native' || m === 'base') qtyMode.value = m
}
function syncUrl () {
  const q = { ...(route.query || {}) }
  if (dim.value !== 'supplier') q.dim = dim.value; else delete q.dim
  if (sub.value) q.sub = sub.value; else delete q.sub
  if (qtyMode.value !== 'base') q.qty = qtyMode.value; else delete q.qty
  try { router.replace({ query: q }) } catch (e) { /* 地址栏同步失败不影响数据 */ }
}

async function load () {
  loading.value = true
  err.value = ''
  try {
    const [dd, ss] = await Promise.all([
      reportsApi.purchaseDimSummary(qsStr(dim.value, sub.value)),
      reportsApi.purchaseSummary(qsStr()),
    ])
    rows.value = Array.isArray(dd.rows) ? dd.rows : []
    if (dd.summary) dimSum.value = dd.summary
    if (dd.error) err.value = dd.error
    byStatus.value = Array.isArray(ss.by_status) ? ss.by_status : []
  } catch (e) {
    err.value = (e && e.message) || '采购汇总读取失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => { initFromUrl(); load() })

/* 🔴 v1003 真机补：同一路由**只改地址栏 query** 时 vue-router 会复用组件，onMounted 不重跑
   ⇒ 页面停在旧维度上。v1002 做的「链接可分享」因此只在**首次打开**有效：同事已经在该页时
   粘贴链接、或浏览器后退，看到的都是错的状态。加一次 query 监听，并比较状态避免 syncUrl 自触发循环。 */
watch(() => route.query, () => {
  if (route.path !== '/reports/purchase') return
  const before = dim.value + '|' + sub.value + '|' + qtyMode.value
  initFromUrl()
  if (dim.value + '|' + sub.value + '|' + qtyMode.value !== before) load()
})
defineExpose({ load })
</script>

<style scoped>
.ps-bar { display: flex; flex-direction: column; gap: var(--sp-2); width: 100% }
.ps-dim { display: inline-flex; gap: var(--sp-1); align-items: center; flex-wrap: wrap }
.ps-dim-btn {
  border: 1px solid var(--border); background: var(--bg); color: var(--t2);
  padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm); cursor: pointer; font-size: var(--fs-sm);
}
.ps-dim-btn.on { background: var(--brand); color: #fff; border-color: var(--brand) }
.ps-tools { display: inline-flex; gap: var(--sp-4); align-items: center; flex-wrap: wrap }
.ps-field, .ps-qty { display: inline-flex; gap: var(--sp-1); align-items: center; font-size: var(--fs-sm); color: var(--t2) }
.ps-sel {
  border: 1px solid var(--border); background: var(--bg); color: var(--t1);
  padding: var(--sp-1) var(--sp-2); border-radius: var(--radius-sm); font-size: var(--fs-sm);
}
.ps-warn { color: var(--warn) }
.pps-card { margin-top: var(--sp-4) }
/* v1001：展开后的二级组合行做浅底 + 次要字色，与主行区分（纯样式，不影响数字）。 */
:deep(.ps-child-row td) { background: var(--brand-1); color: var(--t2) }
:deep(.ps-child-row td:first-child) { padding-left: var(--sp-4) }
</style>
