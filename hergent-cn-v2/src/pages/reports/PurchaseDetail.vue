<template>
  <ReportTable
    title="采购订单明细"
    :subtitle="view === 'item' ? '按单据逐商品行列出，点单号进完整单据（排除已取消）' : '采购订单逐单列表（与「采购汇总表」同源，排除已取消）'"
    :table-title="view === 'item' ? '采购订单明细（按商品行）' : '采购订单明细（按单据）'"
    :columns="columns"
    :rows="rows"
    :kpis="kpis"
    :loading="loading"
    :err="err"
    :empty-hint="emptyHint"
    filterable
    :breadcrumb="breadcrumb"
    persist-key="purchase-detail"
    @reload="load"
    @filter="onFilter"
  >
    <template #filters>
      <div class="pd-view">
        <button type="button" class="pd-view-btn" :class="{ on: view === 'item' }" @click="switchView('item')">按商品行</button>
        <button type="button" class="pd-view-btn" :class="{ on: view === 'doc' }" @click="switchView('doc')">按单据</button>
      </div>
    </template>

    <template #footnote>
      <template v-if="view === 'item'">
        按商品行列出的金额是各商品成交金额之和（合计见上方），与「按单据」视图的单头金额存在差额：
        <template v-if="sum.docs_without_items">早期导入的 {{ sum.docs_without_items }} 张采购单只有单据金额、未记录商品明细（合计 ¥{{ fmtNum(sum.amount_without_items) }}），商品行视图无法计入这些金额，属真实数据状态、非系统少算。</template>
        <template v-else>当前筛选范围内没有缺失商品明细的单据。</template>
        点单号进入该采购单的完整单据（含审批、入库、付款）。重量、体积、入库数量当前无有效数据，暂不展示。
      </template>
      <template v-else>
        点单号进入该采购单的完整单据（含审批、入库、付款）；早期导入的采购单只有单据金额、
        没有逐商品明细行，进去后商品表为空属正常。
      </template>
    </template>
  </ReportTable>
</template>

<script setup>
/* 采购订单明细（v1000）—— 数据源 GET /api/reports/purchase-detail。
   双视图：view=doc（单据头，向下兼容）/ view=item（单据×商品行，对齐舟谱采购明细报表）。
   🔴 合计全部走后端 summary，前端不重算；金额差额由后端显式给出，前端照实展示，不编数。 */
import ReportTable from '../../components/ReportTable.vue'
import { ref, computed, onMounted } from 'vue'
import { reportsApi } from '../../api/modules'

const loading = ref(true)
const err = ref('')
const rows = ref([])
const emptyHint = ref('暂无采购订单数据。')
const view = ref('doc')
const sum = ref({ item_lines: 0, doc_with_items: 0, item_amount: 0, docs_without_items: 0, amount_without_items: 0 })

const STATUS = {
  draft: '草稿', pending: '待处理', approved: '已审核', confirmed: '已确认',
  partial: '部分收货', received: '已收货', issued: '已下发', cancelled: '已取消',
}

/* v701：下探路径。第一级是侧栏分组（无独立首页）⇒ 只做文字不做链接。 */
const breadcrumb = [
  { label: '数据报表' },
  { label: '采购订单明细' },
]

const itemColumns = [
  { key: 'order_no', label: '单据号', drill: 'purchase' },
  { key: 'product', label: '商品' },
  { key: 'supplier', label: '供应商' },
  { key: 'warehouse', label: '仓库', width: '96px' },
  { key: 'order_date', label: '单据日期', fmt: 'date' },
  { key: 'quantity', label: '订单数量', fmt: 'num', cls: 'num' },
  { key: 'unit', label: '单位', width: '64px' },
  { key: 'unit_price', label: '单价', cls: 'num' },
  { key: 'amount', label: '成交金额', fmt: 'rmb', cls: 'num' },
]

const docColumns = [
  { key: 'order_no', label: '订单号', drill: 'purchase' },
  { key: 'supplier', label: '供应商' },
  { key: 'order_date', label: '下单日期', fmt: 'date' },
  { key: 'total_amount', label: '金额(元)', fmt: 'rmb', cls: 'num' },
  { key: 'paid_amount', label: '已付(元)', fmt: 'rmb', cls: 'num' },
  { key: 'status', label: '状态' },
]

const columns = computed(() => (view.value === 'item' ? itemColumns : docColumns))

/* 商品行视图：合计读服务端 summary（含差额说明），前端只格式化不重算。 */
const kpis = computed(() => {
  if (view.value !== 'item') return []
  return [
    { label: '商品明细行', value: fmtNum(sum.value.item_lines), sub: '当前筛选范围全部匹配行' },
    { label: '涉及采购单', value: fmtNum(sum.value.doc_with_items), sub: '有商品明细的单据数' },
    { label: '商品成交金额', value: '¥' + fmtNum(sum.value.item_amount), sub: '各商品行金额合计（不含无明细单）' },
    { label: '无明细历史单', value: fmtNum(sum.value.docs_without_items), sub: '只有单头金额、未记商品，金额未计入上方' },
  ]
})

function fmtNum(n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function mapRow(r) {
  return { ...r, status: STATUS[r.status] || r.status || '—' }
}

/* 日期筛选（后端已支持 date_from/date_to），view 也拼进 query。 */
const filter = ref({ date_from: '', date_to: '' })
function qs() {
  const p = ['view=' + view.value]
  if (filter.value.date_from) p.push('date_from=' + encodeURIComponent(filter.value.date_from))
  if (filter.value.date_to) p.push('date_to=' + encodeURIComponent(filter.value.date_to))
  return '?' + p.join('&')
}
function onFilter(r) { filter.value = { ...r }; load() }
function switchView(v) { if (view.value === v) return; view.value = v; load() }

async function load() {
  loading.value = true
  err.value = ''
  try {
    const d = await reportsApi.purchaseDetail(qs())
    const list = Array.isArray(d) ? d : (d.rows || [])
    rows.value = list.map(mapRow)
    if (d && d.summary) sum.value = d.summary
    if (!rows.value.length) emptyHint.value = '暂无采购订单数据（或当前筛选无匹配）。'
  } catch (e) {
    err.value = (e && e.message) || '采购订单明细读取失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)
defineExpose({ load })
</script>

<style scoped>
.pd-view { display: inline-flex; gap: var(--sp-1); align-items: center }
.pd-view-btn {
  border: 1px solid var(--border); background: var(--bg); color: var(--t2);
  padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm); cursor: pointer; font-size: var(--fs-sm);
}
.pd-view-btn.on { background: var(--brand); color: #fff; border-color: var(--brand) }
</style>
