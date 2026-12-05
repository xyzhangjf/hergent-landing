<template>
  <div class="inv-page">
    <!-- v999（P1）综合订单 —— 只读派生：按「客户 + 订单日期」把销售单与退货单合成一行。
         🔴 聚合键是订单日期，不是配送日期：生产 delivery_date 全空，用它会把全公司合成一行。
         这句口径差异必须在界面上讲清楚，不能让用户以为是「按配送趟次」。
         🔴 与舟谱「销退一体订单」不是同一实体（2026-12-05 老板拍板，计划 v2.2 §0.4）：
            舟谱那页是实体单据（ZHDD 单号 + 创建 + 审批 + 打印）；本页是派生视图，无单号/无创建/无审批/无打印。
            ⇒ 勿改名（别改成「销退一体订单」）、勿补「子单编号 / 打印次数」列 —— 那些列在本页永远不存在，
               改名等于承诺一个没有的功能。若将来真要做实体单据，是新表 + 新路由，不动本页。 -->
    <div class="card isl-filter">
      <div class="psi-frow">
        <div class="psi-f">
          <label class="psi-lb">单据起</label>
          <input type="date" v-model="f.date_from" class="input psi-date" aria-label="单据起" @change="load()" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">单据止</label>
          <input type="date" v-model="f.date_to" class="input psi-date" aria-label="单据止" @change="load()" />
        </div>
        <div class="psi-f psi-f-kw">
          <label class="psi-lb">客户 / 单号</label>
          <input v-model.trim="f.keyword" class="input psi-kw" aria-label="客户或单号"
                 placeholder="客户或单号" @keyup.enter="load()" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">只看有退货</label>
          <input type="checkbox" v-model="f.only_with_return" aria-label="只看有退货" @change="load()" />
        </div>
        <div class="psi-fbtns">
          <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()">
            <Icon name="search" :size="14" />查询
          </button>
          <button class="btn btn-ghost btn-sm" @click="resetFilter">重置</button>
        </div>
      </div>
    </div>

    <div class="card cmp-tools">
      <span class="cmp-tools-info">
        共 <b>{{ total }}</b> 组 · 合计为净额（退货已抵减） ·
        <span class="cmp-caliber" title="同一客户同一天的销售和退货合成一行，净额直接算给你看。">按客户 + 订单日期分组</span>
      </span>
      <span class="cmp-tools-btns">
        <button class="btn btn-ghost btn-sm" :disabled="loading || !rows.length" @click="doExport">导出本页</button>
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()">
          <Icon name="refresh" :size="14" />刷新
        </button>
      </span>
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button>
    </div>

    <div v-else-if="!rows.length" class="card">
      <EmptyState icon="receipt" :desc="hasFilter ? '当前条件下没有综合订单。' : '系统里还没有销售或退货数据。'" />
    </div>

    <div v-else class="card isl-card">
      <div class="table-wrap">
        <table class="tbl isl-tbl psi-tbl cmp-tbl">
          <colgroup>
            <col :style="{ width: SEQ_W + 'px' }" />
            <col v-for="c in COLS" :key="'cg-' + c.key" :style="{ width: c.w + 'px' }" />
          </colgroup>
          <thead>
            <tr>
              <th class="seq-th">序号</th>
              <th v-for="c in COLS" :key="'th-' + c.key" :class="{ num: c.num }">{{ c.label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="String(r.party_id) + '-' + r.doc_date">
              <td class="seq-cell"><span class="seq-num">{{ offset + i + 1 }}</span></td>
              <td v-for="c in COLS" :key="'td-' + c.key" :class="{ num: c.num }">
                <template v-if="c.key === 'customer_name'">{{ r.customer_name || ('客户 #' + r.party_id) }}</template>
                <template v-else-if="c.key === 'doc_date'">{{ r.doc_date || '—' }}</template>
                <template v-else-if="c.key === 'sale_count'">{{ r.sale_count }}</template>
                <template v-else-if="c.key === 'sale_amount'">{{ fmtAmount(r.sale_amount) }}</template>
                <template v-else-if="c.key === 'return_count'">
                  <span :class="{ 'cmp-has-return': Number(r.return_count) > 0 }">{{ r.return_count }}</span>
                </template>
                <template v-else-if="c.key === 'return_amount'">{{ fmtAmount(r.return_amount) }}</template>
                <template v-else-if="c.key === 'net_amount'">
                  <span class="cmp-net">{{ fmtAmount(r.net_amount) }}</span>
                </template>
                <template v-else-if="c.key === 'sub_nos'">
                  <span :title="subTitle(r)">{{ subText(r) }}</span>
                </template>
              </td>
            </tr>
          </tbody>
          <!-- v992 纪律：合计读后端 summary（全部筛选结果），不是本页 rows 求和。
               v1020（A-3）：没有匹配的单（`total === 0`）显示 `—` 而不是 `¥0.00`
               —— 「这些单一分钱都不值」和「一张都没筛到」是两件事，不能都写 0。 -->
          <tfoot>
            <tr>
              <td class="seq-cell"></td>
              <td v-for="c in COLS" :key="'ft-' + c.key" :class="{ num: c.num, 'ft-lb': c.key === 'customer_name' }">
                <template v-if="c.key === 'customer_name'">总计（净额）</template>
                <template v-else-if="c.key === 'sale_amount'">{{ total ? fmtAmount(footSale) : '—' }}</template>
                <template v-else-if="c.key === 'return_amount'">{{ total ? fmtAmount(footReturn) : '—' }}</template>
                <template v-else-if="c.key === 'net_amount'">{{ total ? fmtAmount(footNet) : '—' }}</template>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <PsiPager :total="total" :from="pageFrom" :to="pageTo" :page="page"
                :page-nums="pageNums" :page-count="pageCount"
                :limit="limit" :sizes="PAGE_SIZES"
                @go="goPage" @size="onSize" />
    </div>
  </div>
</template>

<script setup>
/* 综合订单（v999 / P1）。数据源：`GET /api/psi/composite-orders`（只读 CTE 派生）。
   🔴 前端**不写任何业务规则**：净额 = 销售 − 退货、已取消排除、日期归一全在后端。
      前端再算一遍 = 同一口径两个实现，必然漂移（见 psi.js 头注）。 */
import { ref, computed, onMounted } from 'vue'
import Icon from '../../components/Icon.vue'
import Skeleton from '../../components/Skeleton.vue'
import EmptyState from '../../components/EmptyState.vue'
import PsiPager from '../../components/PsiPager.vue'
import { psiApi } from '../../api/psi'
import { downloadCsv, localDateStamp } from '../../utils/csv'
import { fmtAmount } from '../../constants/psiLabels'

const SEQ_W = 46

const COLS = [
  { key: 'customer_name', label: '客户',       w: 180 },
  { key: 'doc_date',      label: '单据日期',   w: 120 },
  { key: 'sale_count',    label: '销售单数',   w: 100, num: true },
  { key: 'sale_amount',   label: '销售金额',   w: 130, num: true },
  { key: 'return_count',  label: '退货笔数',   w: 100, num: true },
  { key: 'return_amount', label: '退货金额',   w: 130, num: true },
  { key: 'net_amount',    label: '净额',       w: 140, num: true },
  { key: 'sub_nos',       label: '子单号',     w: 240 },
]

const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
const summary = ref({})
const f = ref({ date_from: '', date_to: '', keyword: '', only_with_return: false })

const PAGE_SIZES = [20, 50, 100, 200]
const limit = ref(50)
const offset = ref(0)

const footSale = computed(() => Number((summary.value || {}).sale_amount || 0))
const footReturn = computed(() => Number((summary.value || {}).return_amount || 0))
const footNet = computed(() => Number((summary.value || {}).net_amount || 0))
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const page = computed(() => Math.floor(offset.value / limit.value) + 1)
const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit.value, total.value))
const pageNums = computed(() => {
  const n = pageCount.value
  const cur = page.value
  const start = Math.max(1, Math.min(cur - 2, n - 4))
  return Array.from({ length: Math.min(5, n) }, (_, i) => start + i)
})
const hasFilter = computed(() => !!(f.value.date_from || f.value.date_to || f.value.keyword || f.value.only_with_return))

/* v1020（A-3）：金额格式化统一走 `constants/psiLabels.js` 的 `fmtAmount`
   （本地 `fmtMoney`/`fmtAmount` 两份副本已删 —— 本页原本就是全站唯一的正例，
   现在规则本身也只有一份实现，模板与 CSV 导出同源）。 */
/* 后端金额为**正数**（退货也是正），`fmtAmount` 不做取负。 */
function subText (r) {
  const sale = r.sale_nos || ''
  const ret = r.return_nos || ''
  if (!sale && !ret) return '—'
  const parts = []
  if (sale) parts.push('销 ' + sale)
  if (ret) parts.push('退 ' + ret)
  return parts.join(' ｜ ')
}
function subTitle (r) {
  return '销售单：' + (r.sale_nos || '无') + '\n退货单：' + (r.return_nos || '无')
}

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const p = { limit: limit.value, offset: offset.value }
    if (f.value.date_from) p.date_from = f.value.date_from
    if (f.value.date_to) p.date_to = f.value.date_to
    if (f.value.keyword) p.keyword = f.value.keyword
    if (f.value.only_with_return) p.only_with_return = '1'
    const d = await psiApi.listCompositeOrders(p)
    rows.value = d.rows || []
    total.value = Number(d.total != null ? d.total : d.count || 0)
    /* 🔴 合计只读后端 summary（全部筛选结果）—— 绝不对 rows 求和。 */
    summary.value = d.summary || {}
  } catch (e) {
    err.value = e.message || '综合订单读取失败'
  } finally {
    loading.value = false
  }
}

function resetFilter () {
  f.value = { date_from: '', date_to: '', keyword: '', only_with_return: false }
  load()
}
function goPage (p) { offset.value = (p - 1) * limit.value; load(false) }
function onSize (n) { limit.value = Number(n); offset.value = 0; load(false) }

function doExport () {
  const head = COLS.map(c => c.label)
  const body = rows.value.map(r => COLS.map(c => {
    if (c.key === 'customer_name') return r.customer_name || ('客户 #' + r.party_id)
    if (c.key === 'sub_nos') return subText(r)
    if (['sale_amount', 'return_amount', 'net_amount'].includes(c.key)) return fmtAmount(r[c.key])
    return String(r[c.key] || '')
  }))
  downloadCsv('综合订单-' + localDateStamp() + '.csv', [head, ...body])
}

onMounted(load)
</script>

<style scoped>
.cmp-tools {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--sp-h10) var(--sp-h12); margin-bottom: var(--sp-h10);
}
.cmp-tools-info { color: var(--t2); font-size: var(--fs-2); }
.cmp-tools-info b { color: var(--t1); }
.cmp-caliber { cursor: help; border-bottom: 1px dashed var(--bd); }
.cmp-tools-btns { display: flex; gap: var(--sp-h8); }
.cmp-tbl .num { text-align: right; }
.cmp-has-return { color: var(--danger-txt); font-weight: 600; }
.cmp-net { font-weight: 600; color: var(--p-ink); }
</style>
