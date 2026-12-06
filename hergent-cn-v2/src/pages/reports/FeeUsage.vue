<template>
  <ReportTable
    title="费用使用记录"
    subtitle="费用申请（expense_requests）的使用明细"
    :columns="columns"
    :rows="rows"
    :kpis="kpis"
    :footer="footer"
    :footer-note="footerNote"
    :loading="loading"
    :err="err"
    emptyHint="暂无费用使用记录。"
    @reload="load"
  >
    <template #footnote>
      数据源 <code>GET /api/reports/fee-usage</code>。金额单位元。
      若暂无数据，说明当前账套还没有提交费用申请。
    </template>
  </ReportTable>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { reportsApi } from '../../api/modules'
import ReportTable from '../../components/ReportTable.vue'

const loading = ref(true)
const err = ref('')
const raw = ref({ rows: [], total: {} })

const columns = [
  { key: 'contact_id', label: '往来单位' },
  { key: 'amount', label: '金额', fmt: 'money' },
  { key: 'category', label: '类别' },
  { key: 'note', label: '说明' },
  { key: 'status', label: '状态' },
  { key: 'operator_id', label: '操作人' },
  { key: 'created_at', label: '提交时间', fmt: 'date' },
]

const rows = computed(() => Array.isArray(raw.value.rows) ? raw.value.rows : [])
const total = computed(() => raw.value.total || {})
const kpis = computed(() => [
  { label: '记录数', value: fmtInt(total.value.count) },
  { label: '金额', value: fmtMoney(total.value.amount) },
])

/* B-1（v1024）：表尾合计 —— 取后端 `total.amount`，前端不累加。
   🔴 后端 rows 是 `LIMIT 500`、`total` 是同一 WHERE 的全量聚合。 */
const footer = computed(() => [
  '合计', total.value.amount, '', '', '', '', '',
])
const footerNote = computed(() =>
  '合计为全部费用申请（表内最多显示 500 条）；金额按当前筛选条件统计。')

function fmtMoney(v) {
  const n = Number(v || 0)
  if (Math.abs(n) >= 10000) return '¥' + (n / 10000).toFixed(1) + ' 万'
  return '¥' + n.toFixed(2)
}
function fmtInt(v) { return Number(v || 0).toLocaleString('zh-CN') }

async function load() {
  loading.value = true
  err.value = ''
  try {
    const d = await reportsApi.feeUsage()
    raw.value = (d && typeof d === 'object') ? d : { rows: [], total: {} }
  } catch (e) {
    err.value = (e && e.message) || '加载失败'
    raw.value = { rows: [], total: {} }
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>
