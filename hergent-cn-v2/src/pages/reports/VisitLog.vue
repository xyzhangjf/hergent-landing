<template>
  <ReportTable
    title="拜访记录"
    subtitle="业务员拜访（visit_logs）的签到 / 签退明细"
    :columns="columns"
    :rows="rows"
    :kpis="kpis"
    :footer="footer"
    :footer-note="footerNote"
    :loading="loading"
    :err="err"
    emptyHint="暂无拜访记录。"
    @reload="load"
  >
    <template #footnote>
      数据源 <code>GET /api/reports/visit-log</code>。时长单位分钟。
      若某日无拜访，属正常业务节奏。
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
  { key: 'contact_id', label: '客户' },
  { key: 'note', label: '拜访记录' },
  { key: 'operator_id', label: '拜访人' },
  { key: 'check_in_time', label: '签到', fmt: 'date' },
  { key: 'check_out_time', label: '签退', fmt: 'date' },
  { key: 'duration_min', label: '时长(分)', fmt: 'num' },
  { key: 'created_at', label: '提交时间', fmt: 'date' },
]

const rows = computed(() => Array.isArray(raw.value.rows) ? raw.value.rows : [])
const total = computed(() => raw.value.total || {})
const kpis = computed(() => [
  { label: '拜访次数', value: fmtInt(total.value.count) },
])

/* B-1（v1024）：表尾合计 —— 取后端 `total`，前端不累加。
   🔴 「时长(分)」一列**后端没有给合计**（`total` 只有 count）⇒ 传 `null` 渲染成「—」。
      🔴 绝不能前端把表内时长加起来：本页后端 `LIMIT 500`，生产拜访记录远超此数，
      前端求和只会得到「前 500 条的时长」，而界面写着「合计」—— 那就是 v992 的同款缺陷。 */
const footer = computed(() => [
  '合计', '', '', '', '', null, '',
])
const footerNote = computed(() =>
  '拜访次数按全部拜访记录统计；「时长」一列系统尚未提供合计，故显示「—」，不代表时长为零。')

function fmtInt(v) { return Number(v || 0).toLocaleString('zh-CN') }

async function load() {
  loading.value = true
  err.value = ''
  try {
    const d = await reportsApi.visitLog()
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
