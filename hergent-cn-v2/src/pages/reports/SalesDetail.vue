<template>
  <ReportTable
    title="销售订单明细"
    :subtitle="view === 'item' ? '按单据逐商品行列出，点单号进完整单据（排除已取消）' : '销售订单逐单列表（与「销售汇总表」同源，排除已取消）'"
    :table-title="view === 'item' ? '销售订单明细（按商品行）' : '销售订单明细（按单据）'"
    :columns="columns"
    :rows="rows"
    :kpis="kpis"
    :loading="loading"
    :err="err"
    :empty-hint="emptyHint"
    filterable
    :breadcrumb="breadcrumb"
    persist-key="sales-detail"
    @reload="load"
    @filter="onFilter"
  >
    <template #filters>
      <div class="sd-view">
        <button type="button" class="sd-view-btn" :class="{ on: view === 'item' }" @click="switchView('item')">按商品行</button>
        <button type="button" class="sd-view-btn" :class="{ on: view === 'doc' }" @click="switchView('doc')">按单据</button>
      </div>
    </template>

    <template #footnote>
      <template v-if="view === 'item'">
        数量为档案最小单位；<b>负数行是退货</b>（同单记负数明细，金额已抵减）。
        <template v-if="sum.gift_lines">另有 {{ fmtQty(sum.gift_lines) }} 行赠品（共 {{ fmtQty(sum.gift_qty) }} 件）单价与金额都是 0，只计数量不计金额。</template>
        按商品行合计 ¥{{ fmtNum(sum.item_amount) }}，与按单据的单据金额 ¥{{ fmtNum(sum.doc_amount) }} 相差 ¥{{ fmtNum(Math.abs(sum.amount_gap)) }}（历史导入逐行四舍五入所致，非漏算）。
        <template v-if="sum.docs_without_items">另有 {{ fmtQty(sum.docs_without_items) }} 张单据没有商品明细（合计 ¥{{ fmtNum(sum.amount_without_items) }}），商品行视图无法计入。</template>
        <template v-if="sum.transfer_docs">其中 {{ fmtQty(sum.transfer_docs) }} 张是调拨单（金额为 0），销售汇总表做金额分析时已单独排除。</template>
        点单号进入该销售单的完整单据。
      </template>
      <template v-else>
        点单号进入该销售单的完整单据（含明细、收款、状态流转）。金额读服务端对全部筛选结果求和，不是本页。
        <template v-if="sum.transfer_docs">其中 {{ fmtQty(sum.transfer_docs) }} 张是调拨单（金额为 0）。</template>
        收款情况请在单据详情的货款页签查看：本系统收款记在收款流水里、不回写单据，所以这里不设「已收」列。
      </template>
    </template>
  </ReportTable>
</template>

<script setup>
/* 销售订单明细（v1004）—— 数据源 GET /api/reports/sales-detail。
   双视图：view=doc（单据头，向下兼容）/ view=item（单据×商品行，对齐舟谱「品牌销售明细」的商品行维度）。
   🔴 合计全部走后端 summary，前端不重算；两套金额口径的差额由后端显式给出，前端照实展示，不编数。
   🔴 **不设「单位」列**：`sale_order_items.unit` 14.3 万行只有 1 行有值，数量本身就是档案最小单位。
   🔴 **不设「已收」列**：`received_amount` 22,506 单全为 0（收款走流水、不回写单头），
      摆一列满屏 ¥0.00 会被读成「一分没收」—— 空列比没有列更误导。
   🔴 **日期比较用 `date()`**（后端）：`order_date` 带时分秒，字符串直比会漏掉当天整天的单。 */
import ReportTable from '../../components/ReportTable.vue'
import { ref, computed, onMounted } from 'vue'
import { reportsApi } from '../../api/modules'

const loading = ref(true)
const err = ref('')
const rows = ref([])
const emptyHint = ref('暂无销售订单数据。')
const view = ref('doc')
const sum = ref({
  doc_count: 0, doc_amount: 0, transfer_docs: 0,
  item_lines: 0, doc_with_items: 0, item_amount: 0, amount_gap: 0,
  return_lines: 0, gift_lines: 0, gift_qty: 0,
  docs_without_items: 0, amount_without_items: 0,
})

const STATUS = {
  draft: '草稿', pending: '待处理', approved: '已审核', confirmed: '已确认',
  signed: '已签收', delivered: '已发货', shipped: '已出库', cancelled: '已取消',
}
const DELIVERY = { pending: '待发货', shipped: '已发货', received: '已签收', '': '' }
const INVOICE = { none: '未开票', done: '已开票', partial: '部分开票', '': '' }

/* v701：下探路径。第一级「数据报表」是侧栏分组，没有独立首页 ⇒ 只做文字不做链接
   （给它一个点了会 404 的地址，等于假入口）。末级就是本页，组件会渲染成不可点。 */
const breadcrumb = [
  { label: '数据报表' },
  { label: '销售订单明细' },
]

const itemColumns = [
  { key: 'order_no', label: '单号', drill: 'sale' },
  { key: 'product', label: '商品' },
  { key: 'customer', label: '客户' },
  { key: 'warehouse', label: '仓库', width: '96px' },
  { key: 'order_date', label: '单据日期', fmt: 'date' },
  { key: 'quantity', label: '数量', fmt: 'num', cls: 'num' },
  { key: 'unit_price', label: '单价', cls: 'num' },
  { key: 'amount', label: '成交金额', fmt: 'rmb', cls: 'num' },
]

const docColumns = [
  { key: 'order_no', label: '订单号', drill: 'sale' },
  { key: 'customer', label: '客户' },
  { key: 'order_date', label: '下单日期', fmt: 'date' },
  { key: 'total_amount', label: '金额(元)', fmt: 'rmb', cls: 'num' },
  { key: 'status', label: '状态' },
  { key: 'delivery_status', label: '发货' },
  { key: 'invoice_status', label: '发票' },
]

const columns = computed(() => (view.value === 'item' ? itemColumns : docColumns))

/* 合计读服务端 summary（全部筛选结果），前端只格式化不重算。 */
const kpis = computed(() => {
  if (view.value === 'item') {
    return [
      { label: '商品明细行', value: fmtQty(sum.value.item_lines), sub: '当前筛选范围全部匹配行' },
      { label: '涉及销售单', value: fmtQty(sum.value.doc_with_items), sub: '有商品明细的单据数' },
      { label: '商品成交金额', value: '¥' + fmtNum(sum.value.item_amount), sub: '各商品行金额合计（含退货负数行）' },
      { label: '退货行', value: fmtQty(sum.value.return_lines), sub: '同单负数明细，金额已抵减' },
    ]
  }
  return [
    { label: '销售单数', value: fmtQty(sum.value.doc_count), sub: '当前筛选范围全部匹配单据' },
    { label: '金额合计', value: '¥' + fmtNum(sum.value.doc_amount), sub: '单据金额合计，不是本页' },
  ]
})

/* 数量格式：最少 0 位、最多 2 位小数。
   🔴 绝不能用金额格式 —— `662.00` 件在经销商眼里就是乱码（v1002 真机教训）。 */
function fmtQty (n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
function fmtNum (n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function mapRow (r) {
  return {
    ...r,
    status: STATUS[r.status] || r.status || '—',
    delivery_status: DELIVERY[r.delivery_status] ?? (r.delivery_status || '—'),
    invoice_status: INVOICE[r.invoice_status] ?? (r.invoice_status || '—'),
  }
}

/* v643：日期筛选。🔴 后端 /api/reports/sales-detail 已支持 date_from/date_to 才敢开
   `filterable`；参数拼在 query 上，绝不在前端本地过滤（口径必须后端算）。
   v1004：view 也拼进 query —— 后端按 view 分叉返回不同列与 summary。 */
const filter = ref({ date_from: '', date_to: '' })
function qs () {
  const p = ['view=' + view.value]
  if (filter.value.date_from) p.push('date_from=' + encodeURIComponent(filter.value.date_from))
  if (filter.value.date_to) p.push('date_to=' + encodeURIComponent(filter.value.date_to))
  return '?' + p.join('&')
}
function onFilter (r) { filter.value = { ...r }; load() }
function switchView (v) { if (view.value === v) return; view.value = v; load() }

async function load () {
  loading.value = true
  err.value = ''
  try {
    const d = await reportsApi.salesDetail(qs())
    const list = Array.isArray(d) ? d : (d.rows || [])
    rows.value = list.map(mapRow)
    if (d && d.summary) sum.value = { ...sum.value, ...d.summary }
    if (!rows.value.length) emptyHint.value = '暂无销售订单数据（或当前筛选无匹配）。'
  } catch (e) {
    err.value = (e && e.message) || '销售订单明细读取失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)
defineExpose({ load })
</script>

<style scoped>
.sd-view { display: inline-flex; gap: var(--sp-1); align-items: center }
.sd-view-btn {
  border: 1px solid var(--border); background: var(--bg); color: var(--t2);
  padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm); cursor: pointer; font-size: var(--fs-sm);
}
.sd-view-btn.on { background: var(--brand); color: #fff; border-color: var(--brand) }
</style>
