<template>
  <div class="inv-page">
    <!-- v993（P1-D1）单据中心 —— **只读**混合流水：采购/采购退货/销售/销售退货/调拨。
         🔴 不放「近 7 天」快捷档：生产单据目前止于 2026-10-28，默认近 7 天打开即空，
         老板会误判"系统没数据"。改为日期输入 + 类型 + 关键字，默认不限日期。 -->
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
        <div class="psi-f">
          <label class="psi-lb">单据类型</label>
          <select v-model="f.doc_type" class="input" aria-label="单据类型" @change="load()">
            <option v-for="t in DOC_TYPES" :key="t.value" :value="t.value">{{ t.text }}</option>
          </select>
        </div>
        <div class="psi-f psi-f-kw">
          <label class="psi-lb">单号 / 单位</label>
          <input v-model.trim="f.keyword" class="input psi-kw" aria-label="单号或往来单位"
                 placeholder="单号或往来单位" @keyup.enter="load()" />
        </div>
        <div class="psi-fbtns">
          <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()">
            <Icon name="search" :size="14" />查询
          </button>
          <button class="btn btn-ghost btn-sm" @click="resetFilter">重置</button>
        </div>
      </div>
    </div>

    <!-- 工具栏：对齐舟谱单据中心 —— **只有导出**，无创建、无批量。 -->
    <div class="card doc-tools">
      <span class="doc-tools-info">
        共 <b>{{ total }}</b> 张单据 · 合计为净额（退货已抵减）
      </span>
      <span class="doc-tools-btns">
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
      <EmptyState icon="audit" :desc="hasFilter ? '当前条件下没有单据。' : '系统里还没有单据。'" />
    </div>

    <div v-else class="card isl-card">
      <div class="table-wrap">
        <table class="tbl isl-tbl psi-tbl doc-tbl">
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
            <tr v-for="(r, i) in rows" :key="r.doc_type + '-' + r.doc_id">
              <td class="seq-cell"><span class="seq-num">{{ offset + i + 1 }}</span></td>
              <td v-for="c in COLS" :key="'td-' + c.key"
                  :class="{ num: c.num, 'doc-neg': c.key === 'amount' && Number(r.amount || 0) < 0 }">
                <template v-if="c.key === 'doc_no'">{{ r.doc_no || '—' }}</template>
                <template v-else-if="c.key === 'doc_type'">
                  <span class="doc-tag" :class="{ 'is-return': !!r.is_return }">{{ typeText(r.doc_type) }}</span>
                </template>
                <template v-else-if="c.key === 'party_name'">{{ r.party_name || '—' }}</template>
                <template v-else-if="c.key === 'doc_date'">{{ fmtDate(r.doc_date) }}</template>
                <template v-else-if="c.key === 'audit_time'">{{ fmtDate(r.audit_time) }}</template>
                <template v-else-if="c.key === 'created_at'">{{ fmtDate(r.created_at) }}</template>
                <template v-else-if="c.key === 'amount'">{{ fmtAmount(r.amount) }}</template>
                <template v-else-if="c.key === 'status'">
                  <span class="tag" :class="'tag-' + statusOf(r).tag">{{ statusOf(r).text }}</span>
                </template>
              </td>
            </tr>
          </tbody>
          <!-- v992 纪律：**总计**读后端 summary（全部筛选结果），不是当前页求和。
               调拨单无金额列 ⇒ 后端返回 null，SUM 自动跳过，此处只显示净额。 -->
          <tfoot>
            <tr>
              <td class="seq-cell"></td>
              <td v-for="c in COLS" :key="'ft-' + c.key" :class="{ num: c.num, 'ft-lb': c.key === 'doc_type' }">
                <template v-if="c.key === 'doc_type'">总计（净额）</template>
                <template v-else-if="c.key === 'amount'">¥{{ fmtMoney(footNet) }}</template>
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
/* 单据中心（v993 / P1-D1）。数据源：`GET /api/psi/documents`（只读 CTE UNION）。
   🔴 这里刻意**不写任何业务规则**：净额、退货取负、跨表筛选全在后端同一个 WHERE 里，
      前端只负责显示。前端再算一遍 = 同一口径两个实现，必然漂移（见 psi.js 头注）。 */
import { ref, computed, onMounted } from 'vue'
import Icon from '../../components/Icon.vue'
import Skeleton from '../../components/Skeleton.vue'
import EmptyState from '../../components/EmptyState.vue'
import PsiPager from '../../components/PsiPager.vue'
import { psiApi } from '../../api/psi'
import { downloadCsv, localDateStamp } from '../../utils/csv'
import { PO_STATUS, SO_STATUS, TRANSFER_STATUS, textOf, tagOf } from '../../constants/psiLabels'

const SEQ_W = 46

const DOC_TYPES = [
  { value: '', text: '全部类型' },
  { value: 'sale', text: '销售单' },
  { value: 'sale_return', text: '销售退货单' },
  { value: 'purchase', text: '采购单' },
  { value: 'purchase_return', text: '采购退货单' },
  { value: 'transfer', text: '调拨单' },
]

const TYPE_TEXT = {
  sale: '销售单', sale_return: '销售退货',
  purchase: '采购单', purchase_return: '采购退货', transfer: '调拨单',
}

/* 状态词表按单据类型选：各表的 status 枚举不同，不能拿一张表去套另一张。 */
const STATUS_MAP = {
  sale: SO_STATUS, sale_return: SO_STATUS,
  purchase: PO_STATUS, purchase_return: PO_STATUS,
  transfer: TRANSFER_STATUS,
}

const COLS = [
  { key: 'doc_no',     label: '单据号',   w: 170 },
  { key: 'doc_type',   label: '单据类型', w: 110 },
  { key: 'party_name', label: '往来单位', w: 180 },
  { key: 'doc_date',   label: '单据时间', w: 150 },
  { key: 'audit_time', label: '审核时间', w: 150 },
  { key: 'created_at', label: '创建时间', w: 150 },
  { key: 'amount',     label: '单据金额', w: 130, num: true },
  { key: 'status',     label: '单据状态', w: 110 },
]

const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
const summary = ref({})
const f = ref({ doc_type: '', date_from: '', date_to: '', keyword: '' })

const PAGE_SIZES = [20, 50, 100, 200]
const limit = ref(50)
const offset = ref(0)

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
const hasFilter = computed(() => !!(f.value.doc_type || f.value.date_from || f.value.date_to || f.value.keyword))

function typeText (t) { return TYPE_TEXT[t] || t || '—' }
function statusOf (r) {
  const map = STATUS_MAP[r.doc_type] || {}
  return { text: textOf(map, r.status) || r.status || '—', tag: tagOf(map, r.status) || '' }
}
function fmtDate (v) {
  if (!v) return '—'
  const s = String(v)
  return s.length >= 16 ? s.slice(0, 16) : s
}
function fmtMoney (v) {
  return Number(v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
/* 退货金额后端已记负 ⇒ 这里只做展示：负号 + ¥，不做任何再取负。 */
function fmtAmount (v) {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return (n < 0 ? '-¥' : '¥') + fmtMoney(Math.abs(n))
}

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const p = { limit: limit.value, offset: offset.value, doc_type: f.value.doc_type }
    if (f.value.date_from) p.date_from = f.value.date_from
    if (f.value.date_to) p.date_to = f.value.date_to
    if (f.value.keyword) p.keyword = f.value.keyword
    const d = await psiApi.listDocuments(p)
    rows.value = d.rows || []
    total.value = Number(d.total != null ? d.total : d.count || 0)
    /* 🔴 总计只读后端 summary（全部筛选结果）—— 绝不对 rows 求和。 */
    summary.value = d.summary || {}
  } catch (e) {
    err.value = e.message || '单据中心读取失败'
  } finally {
    loading.value = false
  }
}

function resetFilter () {
  f.value = { doc_type: '', date_from: '', date_to: '', keyword: '' }
  load()
}
function goPage (p) { offset.value = (p - 1) * limit.value; load(false) }
function onSize (n) { limit.value = Number(n); offset.value = 0; load(false) }

function doExport () {
  const head = COLS.map(c => c.label)
  const body = rows.value.map(r => COLS.map(c => {
    if (c.key === 'amount') return fmtAmount(r.amount)
    if (c.key === 'status') return statusOf(r).text
    return String(r[c.key] || '')
  }))
  downloadCsv('单据中心-' + localDateStamp() + '.csv', [head, ...body])
}

onMounted(load)
</script>

<style scoped>
.doc-tools {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--sp-h10) var(--sp-h12); margin-bottom: var(--sp-h10);
}
.doc-tools-info { color: var(--t2); font-size: var(--fs-2); }
.doc-tools-info b { color: var(--t1); }
.doc-tools-btns { display: flex; gap: var(--sp-h8); }
.doc-tbl .num { text-align: right; }
.doc-neg { color: var(--danger-txt); }
.doc-tag { color: var(--t1); }
.doc-tag.is-return { color: var(--danger-txt); }
</style>
