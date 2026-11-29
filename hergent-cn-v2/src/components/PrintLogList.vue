<template>
  <!-- M3 打印记录：谁 / 何时 / 打了哪张单 / 用哪个模板。
       🔴 不放「近 7 天」快捷档：打印日志是 M0 才建的新表，真实数据多少取决于
          有没有人打印过。默认带日期范围会打开即空，老板会误判「系统没数据」
          （同 InvDocuments 的教训）。默认不限日期，按打印时间倒序。 -->
  <div>
    <!-- 筛选栏 -->
    <div class="card pl-filter">
      <div class="psi-frow">
        <div class="psi-f">
          <label class="psi-lb">打印起</label>
          <input type="date" v-model="f.date_from" class="input psi-date" aria-label="打印起" @change="reload" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">打印止</label>
          <input type="date" v-model="f.date_to" class="input psi-date" aria-label="打印止" @change="reload" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">单据类型</label>
          <select v-model="f.doc_type" class="input" aria-label="单据类型" @change="reload">
            <option v-for="t in DOC_TYPES" :key="t.value" :value="t.value">{{ t.text }}</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">结果</label>
          <select v-model="f.status" class="input" aria-label="打印结果" @change="reload">
            <option value="">全部</option>
            <option value="success">成功</option>
            <option value="failed">失败</option>
          </select>
        </div>
        <div class="psi-f psi-f-kw">
          <label class="psi-lb">单号 / 模板 / 操作人</label>
          <input v-model.trim="f.keyword" class="input psi-kw" aria-label="单号、模板或操作人"
                 placeholder="单号、模板或操作人" @keyup.enter="reload" />
        </div>
        <div class="psi-fbtns">
          <button class="btn btn-ghost btn-sm" :disabled="loading" @click="reload">
            <Icon name="search" :size="14" />查询
          </button>
          <button class="btn btn-ghost btn-sm" @click="resetFilter">重置</button>
        </div>
      </div>
    </div>

    <!-- 服务端汇总条：与列表共用同一 WHERE（后端 log_list/log_summary 同源），
         不能前端拿当前页手算 —— 只有 50 行/页，手算会少算。 -->
    <div class="card pl-sum">
      <div class="pl-sum-item"><span>打印次数</span><b>{{ summary.count || 0 }} 次</b></div>
      <div class="pl-sum-item"><span>成功</span><b class="pl-ok">{{ summary.success || 0 }} 次</b></div>
      <div class="pl-sum-item"><span>失败</span><b class="pl-fail">{{ summary.failed || 0 }} 次</b></div>
      <div class="pl-sum-item"><span>合计份数</span><b>{{ summary.copies || 0 }} 份</b></div>
      <span class="pl-sum-note">按上方条件统计全部记录</span>
    </div>

    <Skeleton v-if="loading" :rows="6" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button>
    </div>

    <div v-else-if="!rows.length" class="card">
      <EmptyState icon="print"
        :desc="hasFilter ? '当前条件下没有打印记录。' : '还没有打印记录。打印过单据后，这里会留下记录。'" />
    </div>

    <template v-else>
      <div class="card pl-tbl-wrap">
        <table class="psi-tbl pl-tbl">
          <colgroup>
            <col style="width:15%" /><col style="width:10%" /><col style="width:17%" />
            <col style="width:18%" /><col style="width:12%" /><col style="width:8%" />
            <col style="width:10%" /><col style="width:10%" />
          </colgroup>
          <thead>
            <tr>
              <th>打印时间</th><th>单据类型</th><th>单号</th><th>模板</th>
              <th>操作人</th><th>份数</th><th>方式</th><th>结果</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <td :title="r.printed_at || ''">{{ fmtTime(r.printed_at) }}</td>
              <td>{{ typeText(r.doc_type) }}</td>
              <td :title="r.doc_no || ''">{{ r.doc_no || '—' }}</td>
              <td :title="r.template_name || ''">{{ r.template_name || '—' }}</td>
              <td :title="r.operator_name || ''">{{ r.operator_name || '—' }}</td>
              <td class="pl-num">{{ r.copies || 0 }} 份</td>
              <td>{{ channelText(r.channel) }}</td>
              <td>
                <span :class="['pl-st', r.status === 'failed' ? 'pl-st-fail' : 'pl-st-ok']"
                      :title="r.error_msg || ''">{{ statusText(r.status) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <PsiPager :total="total" :from="pageFrom" :to="pageTo" :page="page"
        :page-nums="pageNums" :page-count="pageCount" :limit="limit" :sizes="PAGE_SIZES"
        @go="goPage" @size="onSize" />
    </template>
  </div>
</template>

<script setup>
/* M3 打印记录页。关键纪律：
   1. 筛选参数原样透传给服务端（后端 _where_clause 统一构造），汇总与列表同批数据。
   2. doc_type 给后端渲染引擎真实支持的五类（与 utils/printTemplateRender.DOC_TYPES 逐字一致）。
   3. 默认不限日期、按打印时间倒序 —— 打印日志是新表，避免打开即空。
   4. 分页用共享件 PsiPager，页码窗算法与进销存列表一致（在父组件算，组件只发动作）。 */
import { ref, reactive, computed, onMounted } from 'vue'
import { printApi } from '../api/print.js'
import EmptyState from './EmptyState.vue'
import Skeleton from './Skeleton.vue'
import PsiPager from './PsiPager.vue'
import Icon from './Icon.vue'

/* 与后端 _load_record_data / _VARIABLE_GROUPS 支持的 doc_type 逐字对应（铁律 11）。 */
const DOC_TYPES = [
  { value: '', text: '全部类型' },
  { value: 'sale_order', text: '销售单' },
  { value: 'purchase_order', text: '采购单' },
  { value: 'sale_return', text: '销售退货单' },
  { value: 'purchase_return', text: '采购退货单' },
  { value: 'transfer', text: '调拨单' },
]
const TYPE_TEXT = {
  sale_order: '销售单', purchase_order: '采购单',
  sale_return: '销售退货单', purchase_return: '采购退货单', transfer: '调拨单',
}
const CHANNEL_TEXT = { browser: '电脑浏览器', mobile: '手机', plugin: '打印插件' }
const PAGE_SIZES = [20, 50, 100, 200]

const f = ref({ date_from: '', date_to: '', doc_type: '', status: '', keyword: '' })
const rows = ref([])
const summary = ref({})
const total = ref(0)
const limit = ref(50)
const offset = ref(0)
const loading = ref(false)
const err = ref('')

const hasFilter = computed(() => !!(f.value.date_from || f.value.date_to || f.value.doc_type || f.value.status || f.value.keyword))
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

function typeText(t) { return TYPE_TEXT[t] || t || '—' }
function statusText(s) { return s === 'failed' ? '失败' : (s === 'success' ? '成功' : (s || '—')) }
function channelText(c) { return CHANNEL_TEXT[c] || c || '—' }
function fmtTime(v) {
  if (!v) return '—'
  const s = String(v)
  return s.length >= 16 ? s.slice(0, 16) : s
}

async function load() {
  loading.value = true
  err.value = ''
  try {
    const params = {
      date_from: f.value.date_from, date_to: f.value.date_to,
      doc_type: f.value.doc_type, status: f.value.status, keyword: f.value.keyword,
      page: page.value, page_size: limit.value,
    }
    const r = await printApi.logs(params)
    // api() 成功返回 data.data（后端本接口返回平坦包，无 data 字段 ⇒ 返回整包）。
    const d = (r && r.data && typeof r.data === 'object') ? r.data : (r || {})
    rows.value = Array.isArray(d.items) ? d.items : []
    total.value = Number(d.total != null ? d.total : 0)
    summary.value = d.summary || {}
  } catch (e) {
    err.value = `打印记录加载失败：${e.message || e}`
    rows.value = []
    total.value = 0
    summary.value = {}
  } finally {
    loading.value = false
  }
}

function reload() { offset.value = 0; load() }
function resetFilter() {
  f.value = { date_from: '', date_to: '', doc_type: '', status: '', keyword: '' }
  offset.value = 0
  load()
}
function goPage(p) {
  const target = Math.max(1, Math.min(p, pageCount.value))
  offset.value = (target - 1) * limit.value
  load()
}
function onSize(n) { limit.value = n; offset.value = 0; load() }

onMounted(load)
</script>

<style scoped>
.pl-filter { margin-bottom: var(--sp-3) }
.pl-sum { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-5); margin-bottom: var(--sp-3) }
.pl-sum-item { display: flex; flex-direction: column; gap: var(--sp-1) }
.pl-sum-item > span { font-size: var(--fs-sm); color: var(--t3) }
.pl-sum-item > b { font-size: var(--fs-lg); color: var(--t1) }
.pl-ok { color: var(--st-ok-txt) }
.pl-fail { color: var(--danger-txt) }
.pl-sum-note { margin-left: auto; font-size: var(--fs-sm); color: var(--t3) }
.pl-tbl-wrap { overflow-x: auto }
.pl-tbl { width: 100% }
.pl-tbl th, .pl-tbl td { padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm) }
.pl-tbl th { color: var(--t2); text-align: left }
.pl-tbl td { color: var(--t1) }
.pl-num { text-align: right }
.pl-st { display: inline-block; padding: var(--sp-1) var(--sp-2); border-radius: var(--radius); font-size: var(--fs-sm) }
.pl-st-ok { color: var(--st-ok-txt); background: var(--ok-green-bg) }
.pl-st-fail { color: var(--danger-txt); background: var(--danger-bg) }
@media (max-width: 720px) {
  .pl-sum { gap: var(--sp-3) }
  .pl-sum-note { margin-left: 0 }
}
</style>
