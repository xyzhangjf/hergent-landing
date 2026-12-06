<template>
  <ReportTable
    title="客户利润分析"
    subtitle="按客户的销售额 / 成本 / 毛利拆解 · 只统计已送达、已签收的订单"
    :table-title="'客户利润（按销售额从高到低 · ' + rows.length + ' 家）'"
    :columns="columns"
    :rows="rows"
    :loading="loading"
    :err="err"
    empty-hint="暂无客户利润数据。"
    @reload="load"
  >
    <template #extra>
      <!-- ⚠️ 缺进货价警示：原文案整段保留，只换容器（骨架表头无警示位，挂在 #extra）。 -->
      <div v-if="revenueTotal > 0 && costTotal === 0" class="warn-banner">
        🔴 当前全部客户「成本」均为 0 —— 这是商品档案<b>未录入进货价</b>导致，不是真零成本。
        因此本页「毛利」＝销售额、毛利率＝100%，<b>不能当作真实盈利</b>。<GoLink to="/archive/products?fp=1">去商品档案补齐进货价</GoLink>，利润口径会自动启用。
      </div>

      <!-- v1025（B-2）：合计改读服务端全量聚合。
           🔴 原先是 `rows.reduce(...)`，而 `rows` 来自 `biPivot({limit:300})` ——
              生产实测客户维度 **427 组 > 300**，表尾只有全量的约 97%，界面却长得一样。
           ⚠️ 标签从「当前页合计」改成「合计」：这一行不是「当前页」，是当前筛选条件下的全量。 -->
      <div class="card rpt-tot">
        <div class="sec-hd"><span>合计</span></div>
        <div class="rpt-tot-row">
          <span class="rpt-tot-i"><i>订单数</i><b>{{ fmtInt(totals.order_count) }}</b></span>
          <span class="rpt-tot-i"><i>销售额</i><b>{{ fmtMoney(totals.revenue) }}</b></span>
          <span class="rpt-tot-i"><i>成本</i><b>{{ fmtMoney(totals.cost) }}</b></span>
          <span class="rpt-tot-i"><i>毛利</i><b>{{ fmtMoney(totals.profit) }}</b></span>
        </div>
        <p v-if="summaryCount > rows.length" class="rpt-sum-note">
          表内按销售额从高到低展示前 {{ rows.length }} 家客户；以上合计为全部 {{ summaryCount }} 家客户，
          不只表内这几家。
        </p>
      </div>
    </template>

    <template #footnote>
      口径：仅统计「已送达 / 已签收」的销售订单；收入 = 明细实际成交金额，成本 = 净销量 × 商品进货价。
      🔴 成本依赖商品档案进货价：<b>缺进货价 ⇒ 成本记 0 ⇒ 毛利虚高</b>，本页顶部已显式警示，不静默当真盈利。
      数据源 <code>POST /api/bi/pivot</code>。
    </template>
  </ReportTable>
</template>

<script setup>
/* 客户利润分析（数据报表）—— 数据源：POST /api/bi/pivot（customer_name 维度 + revenue/cost/profit/margin_pct）。
   🔴 不新造后端：BI 引擎按 customer_name 聚合。
   🔴 只读、前端不重算；缺进货价时顶部红色警示，严禁把虚高毛利当真实利润。
   v646：外壳收编进 ReportTable（列 / 行 / 口径脚注）；警示条与原 tfoot 合计移入 #extra，
      取数与合计算法一字未动（原页本就没有 KPI 条，不擅自新增）。
   🔴 不开 `filterable`：/api/bi/pivot 不支持 date_from/date_to，开了就是假筛选。 */
import ReportTable from '../../components/ReportTable.vue'
import GoLink from '../../components/GoLink.vue'
import { ref, computed, onMounted } from 'vue'
import { reportsApi } from '../../api/modules'

const loading = ref(true)
const err = ref('')
const raw = ref([])

const columns = [
  { key: 'seq', label: '序号', cls: 'num' },
  { key: 'customer_name', label: '客户' },
  { key: 'order_count', label: '订单数', fmt: 'num', cls: 'num' },
  { key: 'revenue', label: '销售额', fmt: 'money', cls: 'num' },
  { key: 'cost', label: '成本', fmt: 'money', cls: 'num' },
  { key: 'profit', label: '毛利', fmt: 'money', cls: 'num' },
  { key: 'margin_pct_txt', label: '毛利率', cls: 'num' },
]

const rows = computed(() => {
  const list = [...(raw.value || [])]
  list.sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0))
  return list.map((r, i) => ({
    ...r,
    seq: i + 1,
    customer_name: r.customer_name || '未分类',
    order_count: Number(r.order_count || 0),
    revenue: Number(r.revenue || 0),
    cost: Number(r.cost || 0),
    profit: Number(r.profit || 0),
    margin_pct_txt: fmtPct(r.margin_pct),
  }))
})

/* v1025（B-2）：合计改读服务端全量聚合，**前端不再有任何 reduce**。
   🔴 原实现是 `rows.reduce(...)`，而 `rows` 来自 `biPivot({limit:300})` ——
      生产实测客户维度 **427 组 > 300** ⇒ 表尾只有全量的约 97%（销售额差 ¥49.3 万），
      界面却长得一模一样。这是 v992 在三个单据列表修过的同款缺陷。
   🔴 `summary` 与 `rows` **同源**：服务端 `bi_pivot` / `bi_pivot_summary` 逐字共用
      同一套 WHERE / JOIN / 指标表达式，唯一差别是后者不分组、不排序、不 LIMIT。 */
const summary = ref({})
const summaryCount = ref(0)
const totals = computed(() => {
  const s = summary.value || {}
  return {
    order_count: Number(s.order_count || 0),
    revenue: Number(s.revenue || 0),
    cost: Number(s.cost || 0),
    profit: Number(s.profit || 0),
  }
})
const revenueTotal = computed(() => totals.value.revenue)
const costTotal = computed(() => totals.value.cost)

function fmtMoney(v) {
  const n = Number(v || 0)
  if (Math.abs(n) >= 10000) return '¥' + (n / 10000).toFixed(1) + ' 万'
  return '¥' + n.toFixed(0)
}
function fmtInt(v) { return Number(v || 0).toLocaleString('zh-CN') }
function fmtPct(v) { const n = Number(v || 0); return (n > 0 ? n : 0).toFixed(1) + '%' }

async function load() {
  loading.value = true
  err.value = ''
  try {
    const body = {
      dimensions: ['customer_name'],
      measures: ['order_count', 'revenue', 'cost', 'profit', 'margin_pct'],
      filters: {},
      limit: 300,
    }
    /* 🔴 两次请求**同一个 body**：行与合计必须同维度、同指标、同筛选。
       ⚠️ 不能只调一次再在前端算 —— 那就是本轮要修的缺陷本身。 */
    const [d, s] = await Promise.all([
      reportsApi.biPivot(body),
      reportsApi.biPivotSummary(body),
    ])
    raw.value = Array.isArray(d) ? d : (d && Array.isArray(d.rows) ? d.rows : [])
    summary.value = (s && s.summary) || {}
    /* 🔴 `group_count` 是服务端给的**全量分组数**（不受 limit 影响）。
       ⚠️ 绝不能用 `raw.value.length` 顶替：被截断时它是 300，而真实是 427 ——
          那句「合计为全部 N 家」就会变成假信息。 */
    summaryCount.value = Number((s && s.summary && s.summary.group_count) || 0)
  } catch (e) {
    err.value = (e && e.message) || '加载失败'
    raw.value = []
    summary.value = {}
    summaryCount.value = 0
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
/* 仅保留仍被引用的私有类（警示条 / 合计卡挂在 #extra 插槽，插槽内容在本页作用域编译）。 */
.warn-banner {
  margin-top: var(--sp-4); padding: var(--sp-h10) var(--sp-4); border-radius: var(--radius-sm);
  background: var(--warn-bg); color: var(--warn-t);
  border: 1px solid var(--warn-bd); font-size:var(--fs-sm); line-height: var(--lh-loose);
}
.rpt-tot { margin-top: var(--sp-4); padding: var(--sp-3) var(--sp-4); }
.rpt-tot-row { display: flex; flex-wrap: wrap; gap: var(--sp-5); margin-top: var(--sp-2); }
.rpt-tot-i { display: flex; align-items: baseline; gap: var(--sp-h6); font-size:var(--fs-base); }
.rpt-tot-i i { font-style: normal; color: var(--t2); }
.rpt-tot-i b { color: var(--t1); }
/* v1025（B-2）：合计范围说明（表体被截断时才出现）。 */
.rpt-sum-note { margin-top: var(--sp-2); font-size: var(--fs-sm); color: var(--t2); line-height: var(--lh-normal); }
</style>
