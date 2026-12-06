<template>
  <ReportTable
    title="销售汇总表"
    subtitle="按商品 / 品牌 / 类别 / 客户 / 片区 / 渠道 / 业务员 / 仓库汇总销售（商品明细口径，不含调拨与已取消）"
    :table-title="tableTitle"
    :columns="columns"
    :rows="displayRows"
    :kpis="kpis"
    :footer="footer"
    :footer-note="footerNote"
    :loading="loading"
    :err="err"
    :row-class="rowClass"
    empty-hint="当前筛选范围没有销售数据。"
    filterable
    @reload="load"
    @filter="onFilter"
  >
    <template #filters>
      <div class="sd-bar">
        <div class="sd-dim">
          <button v-for="d in DIMS" :key="d.key" type="button" class="sd-dim-btn"
                  :class="{ on: dim === d.key }" @click="switchDim(d.key)">{{ d.label }}</button>
        </div>

        <div class="sd-tools">
          <label class="sd-field">
            <span>展开组合</span>
            <select :value="sub" class="sd-sel" @change="onSubChange($event.target.value)">
              <option value="">不展开</option>
              <option v-for="o in subOptions" :key="o.key" :value="o.key">
                {{ o.label }}{{ SUB_FOR[dim] === o.key ? '（常用）' : '' }}
              </option>
            </select>
          </label>
        </div>
      </div>
    </template>

    <template #footnote>
      金额按商品明细成交额统计（各商品行金额之和），与「销售订单汇总表」是同一批单据。
      <br>
      <b>退货</b>不是另一张单，而是<b>同一张销售单里的负数明细行</b>：退货数量/金额取这些负数行的绝对值，
      净销售额 = 销售金额 − 退货金额。
      <template v-if="dimSum.transfer_excluded">
        <br>
        另有 {{ dimSum.transfer_excluded }} 张调拨单已排除（调拨是内部搬货、金额恒为 0，混进来只会把单数算多）。
      </template>
      <template v-if="sub">
        <br>
        展开后每个汇总下面缩进显示的是它的二级组合（{{ dimLabel }} + {{ subLabel }}），组合金额相加等于上一行的金额。
      </template>
      <br>
      数量是商品档案的<b>最小单位</b>（明细未记录单位，已用「金额 ÷ 数量」反推核对过单价与档案售价一致）；
      不同商品的最小单位不同（杯 / 袋 / 组），加总只作量级参考，横向对比请看金额。
      <br>
      <b>笔单价</b> = 净销售额 ÷ 单数（一单平均多少钱）；净额为负（退货多于销售）的客户，笔单价也是负数，不是算错。
      <template v-if="isCustomer">
        <br>
        <b>片区笔单价 / 渠道笔单价</b> = 这个客户所在片区（渠道）里所有有交易客户的净额合计 ÷ 单数合计，
        用他自己的笔单价去比，就能看出是「卖得比别人零碎」还是「单子比别人大」。
        该片区（渠道）<b>有交易的客户少于 3 家</b>、或是<b>未分配片区 / 未标渠道</b>时显示「—」：
        一两家客户算出来的平均值就等于他自己，摆出来只会误导。
        <br>
        没有做「成单率」对照 —— 系统里只有拜访记录，没有「这次拜访成了哪一单」的对应关系，
        算出来的成单率会和实际对不上。
      </template>
      <br>
      出库率、结算口径、成本与毛利<b>本期不做</b>：系统里还没有出库单，也没有结算价、折扣和成本这三类数据，
      硬做出来只能是假数字。数据只读，改销售数据请到「销售单」模块。
    </template>
  </ReportTable>
</template>

<script setup>
/* 销售汇总表（v1003，对齐舟谱「销售订单汇总表」的多维矩阵口径）
   主数据源 GET /api/reports/sales-dim-summary（商品明细口径、多维、可带子维度）。
   🔴 与 /reports/sales-order（销售订单汇总表）的分工：
      那张是**经营概览**（4 KPI + 月度趋势 + 回款结构，老板每天看的就是那四张卡）；
      这张是**分析用多维表**（8 个维度 × 单数/数量/退货/净额，跨维度下钻）。
      两页同源 sale_orders，不合并 —— 硬塞进一页会把首屏变成宽表、把 KPI 挤走。
   🔴 合计全部走后端 summary（全量求和），前端绝不按当前页 rows 累加。
   🔴 出库率 / 结算口径 / 成本毛利 / 小单位切换 都没有数据支撑，刻意不做（详见后端注释）。 */
import ReportTable from '../../components/ReportTable.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { reportsApi } from '../../api/modules'

const route = useRoute()
const router = useRouter()

/* 8 个维度全部经生产库核验有真实数据（2026-11-26，分母 22506 张有明细销售单）：
   客户/业务员/仓库 100%，片区与渠道各 98.9%，品牌 142856/142859，类别 142194/142859。
   🔴 不收录：部门（sale_orders.department 0/22506）、标签（全空）、超级标记（我方无此概念）。 */
const DIMS = [
  { key: 'customer', label: '按客户' },
  { key: 'product', label: '按商品' },
  { key: 'brand', label: '按品牌' },
  { key: 'category', label: '按类别' },
  { key: 'region', label: '按片区' },
  { key: 'channel', label: '按渠道' },
  { key: 'salesperson', label: '按业务员' },
  { key: 'warehouse', label: '按仓库' },
]
const DIM_LABEL = Object.fromEntries(DIMS.map((d) => [d.key, d.label.replace('按', '')]))
const DEFAULT_DIM = 'customer'

/* 展开组合：给每个主维度提示一个"最常配"的下一级，但不限制用户选别的（自由两维）。
   product 已是最细粒度，给它配客户（看"这个商品谁在买"）比编一个假层级有意义。 */
const SUB_FOR = {
  product: 'customer',
  brand: 'product',
  category: 'product',
  customer: 'product',
  region: 'customer',
  channel: 'customer',
  salesperson: 'customer',
  warehouse: 'product',
}

const loading = ref(true)
const err = ref('')
const dim = ref(DEFAULT_DIM)
const sub = ref('')
const rows = ref([])
const dimSum = ref({
  order_count: 0, item_lines: 0, qty_gross: 0, qty_return: 0, qty_net: 0,
  amount_gross: 0, amount_return: 0, amount_net: 0, transfer_excluded: 0,
})

const dimLabel = computed(() => DIM_LABEL[dim.value] || '客户')
const subLabel = computed(() => DIM_LABEL[sub.value] || '')
const isCustomer = computed(() => dim.value === 'customer')

/* B-1（v1024）：表尾合计 —— **只读后端 `dimSum`，前端一行都不累加**（本页注释里原有
   「合计全部走后端 summary」的纪律，这里把它落到表尾）。
   🔴 笔单价 / 片区笔单价 / 渠道笔单价是**均值不是和**：
      · 「笔单价」用后端给的**整体**笔单价（`summary.avg_price` = 净销售额 ÷ 销售单数），
        不把各行的笔单价加起来（那是个没有业务意义的数）；
      · 「片区 / 渠道笔单价」是逐行的对照基准，**没有整体口径** ⇒ 传 `null` 渲染成「—」。 */
const footer = computed(() => {
  const cells = [
    '合计',
    dimSum.value.order_count,
    dimSum.value.qty_gross,
    dimSum.value.qty_return,
    dimSum.value.amount_gross,
    dimSum.value.amount_return,
    dimSum.value.amount_net,
    dimSum.value.avg_price ?? null,
  ]
  if (isCustomer.value) cells.push(null, null)
  return cells
})
const footerNote = computed(() =>
  '合计为当前筛选范围内的全部销售；展开组合时表内的二级子行不重复计入。「笔单价」为整体均值（净销售额 ÷ 销售单数），不是各行相加；片区 / 渠道笔单价没有整体口径，显示「—」。')
const tableTitle = computed(() => (sub.value ? dimLabel.value + ' + ' + subLabel.value + '组合汇总' : dimLabel.value + '销售汇总'))

const subOptions = computed(() => DIMS.filter((d) => d.key !== dim.value))

/* 表格行：主行 + （已展开时）它的二级组合子行。子行只展示，不参与任何合计。 */
const displayRows = computed(() => {
  const out = []
  for (const r of rows.value) {
    out.push({ ...r })
    if (sub.value) {
      for (const c of (r.children || [])) {
        out.push({ ...c, dim_name: '└ ' + c.dim_name, _child: true })
      }
    }
  }
  return out
})

function rowClass (r) { return r && r._child ? 'sd-child-row' : '' }

const columns = computed(() => {
  const cols = [
    { key: 'dim_name', label: sub.value ? dimLabel.value + ' / ' + subLabel.value : dimLabel.value },
    { key: 'order_count', label: '单数', fmt: 'num', cls: 'num' },
    { key: 'qty_gross', label: '销售数量', fmt: 'num', cls: 'num' },
    { key: 'qty_return', label: '退货数量', fmt: 'num', cls: 'num' },
    { key: 'amount_gross', label: '销售金额', fmt: 'rmb', cls: 'num' },
    { key: 'amount_return', label: '退货金额', fmt: 'rmb', cls: 'num' },
    { key: 'amount_net', label: '净销售额', fmt: 'rmb', cls: 'num' },
    { key: 'avg_price', label: '笔单价', fmt: 'rmb', cls: 'num' },
  ]
  /* 片区/渠道对照基准只对「按客户」有意义：客户才有明确归属，其它维度自己就是片区/渠道。
     对齐舟谱「客户销售分析」的后几列 —— 但只做笔单价对照，不做成单率（我方没有拜访→成单的归因链路）。 */
  if (isCustomer.value) {
    cols.push(
      { key: 'region_avg_price', label: '片区笔单价', fmt: 'rmb', cls: 'num' },
      { key: 'channel_avg_price', label: '渠道笔单价', fmt: 'rmb', cls: 'num' },
    )
  }
  return cols
})

const kpis = computed(() => [
  { label: '销售单数', value: fmtQty(dimSum.value.order_count), sub: '含商品明细、不含调拨' },
  { label: '销售金额', value: '¥' + fmtNum(dimSum.value.amount_gross), sub: '商品明细成交额合计' },
  {
    label: '退货金额',
    value: '¥' + fmtNum(dimSum.value.amount_return),
    sub: dimSum.value.item_lines ? '来自同一张单里的负数明细行' : '当前范围没有退货',
  },
  {
    label: '净销售额',
    value: '¥' + fmtNum(dimSum.value.amount_net),
    sub: '销售金额 − 退货金额',
  },
  {
    label: '平均笔单价',
    value: dimSum.value.avg_price == null ? '—' : '¥' + fmtNum(dimSum.value.avg_price),
    sub: '净销售额 ÷ 销售单数',
  },
])

/* 计数与数量「最少 0 位、最多 2 位」；金额固定 2 位。两者不能混用（v1002 真机教训）。 */
function fmtQty (n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
function fmtNum (n) {
  const v = Number(n || 0)
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const filter = ref({ date_from: '', date_to: '' })
function qsStr () {
  const p = ['dim=' + encodeURIComponent(dim.value)]
  if (sub.value) p.push('sub=' + encodeURIComponent(sub.value))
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

/* URL 同步：维度与展开组合写进地址栏，刷新/发同事都能还原现场（与采购汇总表同一套做法）。 */
const VALID_DIM = new Set(DIMS.map((d) => d.key))
function initFromUrl () {
  const q = route.query || {}
  const d = String(q.dim || '')
  if (VALID_DIM.has(d)) dim.value = d
  const s = String(q.sub || '')
  if (s && s !== dim.value && VALID_DIM.has(s)) sub.value = s
}
function syncUrl () {
  const q = { ...(route.query || {}) }
  if (dim.value !== DEFAULT_DIM) q.dim = dim.value; else delete q.dim
  if (sub.value) q.sub = sub.value; else delete q.sub
  try { router.replace({ query: q }) } catch (e) { /* 地址栏同步失败不影响数据 */ }
}

async function load () {
  loading.value = true
  err.value = ''
  try {
    const dd = await reportsApi.salesDimSummary(qsStr())
    rows.value = Array.isArray(dd.rows) ? dd.rows : []
    if (dd.summary) dimSum.value = dd.summary
    if (dd.error) err.value = dd.error
  } catch (e) {
    err.value = (e && e.message) || '销售汇总读取失败'
  } finally {
    loading.value = false
  }
}

onMounted(() => { initFromUrl(); load() })

/* 🔴 真机踩到（2026-11-26）：同一路由**只改地址栏 query** 时 vue-router 会复用组件，
   onMounted 不会重跑 ⇒ 页面停在旧维度上（粘贴链接 / 浏览器后退 / 从书签再进来都错）。
   所以必须再听一次 query。判据加「状态真的变了才取数」：syncUrl 自己写的 replace 也会触发本 watch，
   不比较就会无限取数。 */
watch(() => route.query, () => {
  if (route.path !== '/reports/sales-dim') return
  const before = dim.value + '|' + sub.value
  initFromUrl()
  if (dim.value + '|' + sub.value !== before) load()
})
defineExpose({ load })
</script>

<style scoped>
.sd-bar { display: flex; flex-direction: column; gap: var(--sp-2); width: 100% }
.sd-dim { display: inline-flex; gap: var(--sp-1); align-items: center; flex-wrap: wrap }
.sd-dim-btn {
  border: 1px solid var(--border); background: var(--bg); color: var(--t2);
  padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm); cursor: pointer; font-size: var(--fs-sm);
}
.sd-dim-btn.on { background: var(--brand); color: #fff; border-color: var(--brand) }
.sd-tools { display: inline-flex; gap: var(--sp-4); align-items: center; flex-wrap: wrap }
.sd-field { display: inline-flex; gap: var(--sp-1); align-items: center; font-size: var(--fs-sm); color: var(--t2) }
.sd-sel {
  border: 1px solid var(--border); background: var(--bg); color: var(--t1);
  padding: var(--sp-1) var(--sp-2); border-radius: var(--radius-sm); font-size: var(--fs-sm);
}
/* 展开后的二级组合行：浅底 + 次要字色，与主行区分（纯样式，不影响数字）。 */
:deep(.sd-child-row td) { background: var(--brand-1); color: var(--t2) }
:deep(.sd-child-row td:first-child) { padding-left: var(--sp-4) }
</style>
