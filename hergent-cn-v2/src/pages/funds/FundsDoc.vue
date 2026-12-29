<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>{{ meta.label }}</h1>
        <span class="page-sub">{{ subText }}</span>
      </div>
      <div class="fd-acts">
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()"><Icon name="refresh" :size="14" />刷新</button>
        <!-- D-2：收款走独立创建页；其他 16 类资金单据仍走原通用弹窗。 -->
        <button v-if="!isReceipt || receiptCapabilities.create" class="btn btn-primary btn-sm" @click="openCreate"><Icon name="plus" :size="14" />新建</button>
      </div>
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button>
    </div>

    <template v-else>
      <!-- 概览 -->
      <div v-if="!isReceipt" class="card kpi-strip cols-3">
        <div class="kpi"><div class="kpi-label">草稿</div><div class="kpi-val">{{ num(stats.draft) }}</div><div class="kpi-sub">待过账</div></div>
        <div class="kpi"><div class="kpi-label">已过账</div><div class="kpi-val val-ok">{{ num(stats.posted) }}</div><div class="kpi-sub">全量已过账（不止当前页）</div></div>
        <div class="kpi"><div class="kpi-label">金额合计</div><div class="kpi-val">¥{{ fmtMoney(stats.amount) }}</div><div class="kpi-sub">已过账单据</div></div>
      </div>

      <!-- 筛选 -->
      <div class="card fd-filter">
        <div class="fd-frow">
          <label>日期从<input type="date" v-model="f.date_from" class="input"></label>
          <label>日期到<input type="date" v-model="f.date_to" class="input"></label>
          <label v-if="!isReceipt">状态
            <select v-model="f.status" class="input">
              <option value="all">全部</option>
              <option value="draft">草稿</option>
              <option value="posted">已过账</option>
              <option value="void">已作废</option>
            </select>
          </label>
          <label class="fd-grow">关键词<input v-model="f.keyword" class="input" placeholder="单号 / 对方 / 备注"></label>
          <button class="btn btn-ghost btn-sm" @click="load()"><Icon name="search" :size="14" />查询</button>
        </div>
      </div>

      <!-- D-1：收款状态改走共享页签；计数由服务端在忽略状态、保留其它筛选的口径下返回。 -->
      <StatusTabs v-if="isReceipt" :tabs="receiptTabs" :model-value="f.status" @pick="pickReceiptTab" />

      <!-- 列表 -->
      <div class="card fd-card">
        <div v-if="!list.length" class="state-empty">暂无{{ meta.label }}。</div>
        <div v-else-if="isReceipt" class="table-wrap freeze-list fd-receipt-wrap">
          <table class="tbl fd-receipt-tbl">
            <thead>
              <tr>
                <th class="seq-th">序号</th><th>单号 / 流水号</th><th>单据 / 实收日期</th>
                <th>客户 / 收款人</th><th class="num">实收</th><th class="num">预收抵扣</th>
                <th class="num">折让</th><th class="num">本次结款</th><th class="num">未分摊</th>
                <th>交款账户</th><th>状态</th><th class="fd-op">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(d, i) in list" :key="d.id">
                <td class="seq-cell"><span class="seq-num">{{ offset + i + 1 }}</span></td>
                <td><div>{{ d.doc_no }}</div><div class="fd-cell-sub">{{ d.transaction_no || '—' }}</div></td>
                <td><div>{{ d.bill_date || '—' }}</div><div class="fd-cell-sub">{{ d.received_date || '—' }}</div></td>
                <td><div>{{ d.party_name || '—' }}</div><div class="fd-cell-sub">{{ d.operator || '—' }}</div></td>
                <td class="num val-ok">{{ moneyOrDash(d.amount) }}</td>
                <td class="num">{{ moneyOrDash(d.prepay_amount) }}</td>
                <td class="num">{{ moneyOrDash(d.discount_amount) }}</td>
                <td class="num">{{ moneyOrDash(d.allocated_amount) }}</td>
                <td class="num">{{ moneyOrDash(d.unapplied_amount) }}</td>
                <td>{{ d.handover_account || d.account || '—' }}</td>
                <td><span class="tag" :class="receiptStatusTag(d)">{{ receiptStatusText(d) }}</span></td>
                <!-- D-3：列表只保留查看与草稿编辑；审核、交款、作废、红冲统一在详情中确认。 -->
                <td class="fd-op">
                  <button class="btn btn-ghost btn-sm" @click="openDetail(d)">查看</button>
                  <button v-if="canEditReceipt(d)" class="btn btn-ghost btn-sm" @click="editReceipt(d)">编辑</button>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb">合计</td><td></td><td></td><td></td>
                <td class="num">{{ moneyOrDash(summary.amount) }}</td>
                <td class="num">{{ moneyOrDash(summary.prepay_amount) }}</td>
                <td class="num">{{ moneyOrDash(summary.discount_amount) }}</td>
                <td class="num">{{ moneyOrDash(summary.allocated_amount) }}</td>
                <td class="num">{{ moneyOrDash(summary.unapplied_amount) }}</td>
                <td></td><td class="fd-foot-cnt">{{ cntText }}</td><td class="fd-op"></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div v-else class="table-wrap freeze-list">
          <table class="tbl">
            <thead>
              <tr>
                <th class="seq-th">序号</th><th>单号</th><th>日期</th>
                <th v-if="meta.partyType !== 'none'">对方</th>
                <th>账户</th><th class="num">金额</th><th>状态</th><th class="fd-op">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(d, i) in list" :key="d.id">
                <td class="seq-cell"><span class="seq-num">{{ offset + i + 1 }}</span></td>
                <td>{{ d.doc_no }}</td>
                <td>{{ d.bill_date }}</td>
                <td v-if="meta.partyType !== 'none'">{{ d.party_name || '—' }}</td>
                <td>{{ d.account || '—' }}</td>
                <td class="num" :class="amountCls(d)">¥{{ fmtMoney(d.amount) }}</td>
                <td><span class="tag" :class="fundStatusTag(d.status)">{{ fundStatusText(d.status) }}</span></td>
                <td class="fd-op">
                  <button class="btn btn-ghost btn-sm" @click="openDetail(d)">查看</button>
                  <button v-if="isDraft(d)" class="btn btn-ghost btn-sm" @click="doPost(d)">过账</button>
                  <button v-if="!isVoid(d)" class="btn btn-danger btn-sm" @click="doVoid(d)">作废</button>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb">合计</td>
                <td></td>
                <td></td>
                <td v-if="meta.partyType !== 'none'"></td>
                <td></td>
                <td class="num">{{ amtText }}</td>
                <td class="fd-foot-cnt">{{ cntText }}</td>
                <td class="fd-op"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <!-- v1022：分页器。列表是**服务端分页**（`limit` + `offset`），翻页必须重新请求，
           绝不能前端切片 —— 切片会让「第 2 页」与「共 N 张」对不上，且筛选一改就错位。
           结构与样式走共享件 `PsiPager`（`.psi-pager` 唯一出处 = `styles/psi-list.css`，
           与采购 / 销售 / 调拨三页同一条）。 -->
      <PsiPager v-if="list.length" :total="total" :from="pageFrom" :to="pageTo" :page="page"
                :page-nums="pageNums" :page-count="pageCount"
                :limit="limit" :sizes="PAGE_SIZES"
                @go="goPage" @size="onSize" />
    </template>

    <!-- 新建弹窗 -->
    <!-- v691：骨架走公共 Modal（此前本页弹窗不 Teleport、不锁背景滚动、无 Esc） -->
    <Modal guard-close :show="showCreate" :width="560" :title="'新建' + meta.label" @close="showCreate = false">
        <div class="fd-body">
          <div class="fd-frow">
            <label>日期<input type="date" v-model="form.bill_date" class="input"></label>
            <label v-if="isAdvanceReceipt">客户
              <CustomerCombo :model-value="form.party_id" :customers="customers"
                             @update:model-value="selectAdvanceCustomer" />
            </label>
            <label v-else-if="meta.partyType !== 'none'">{{ meta.partyLabel }}名称
              <input v-model="form.party_name" class="input" :placeholder="meta.partyLabel + '名称'">
            </label>
          </div>
          <!-- 账户：调拨单为「从 → 到」双选 -->
          <div class="fd-frow" v-if="meta.dir === 'transfer'">
            <label>调出账户
              <select v-model="form.account" class="input"><option value="">请选择</option><option v-for="a in accounts" :key="a.id" :value="a.name">{{ a.name }}</option></select>
            </label>
            <label>调入账户
              <select v-model="form.to_account" class="input"><option value="">请选择</option><option v-for="a in accounts" :key="a.id" :value="a.name">{{ a.name }}</option></select>
            </label>
          </div>
          <div class="fd-frow" v-else>
            <label>账户
              <select v-model="form.account" class="input"><option value="">请选择</option><option v-for="a in accounts" :key="a.id" :value="a.name">{{ a.name }}（{{ a.type }}）</option></select>
            </label>
            <label v-if="!meta.itemMode">金额
              <input type="number" step="0.01" v-model="form.amount" class="input" placeholder="0.00">
            </label>
          </div>

          <!-- 明细行（结算 / 成本） -->
          <div v-if="meta.itemMode" class="fd-items">
            <div class="fd-items-hd">
              <span>{{ itemLabel }}</span>
              <button class="btn btn-ghost btn-sm" @click="addItem">＋ 加一行</button>
            </div>
            <div class="table-wrap">
              <table class="tbl">
                <thead><tr>
                  <th v-for="c in itemCols" :key="c.key">{{ c.label }}</th><th class="fd-op">删</th>
                </tr></thead>
                <tbody>
                  <tr v-for="(it, idx) in form.items" :key="idx">
                    <td v-for="c in itemCols" :key="c.key">
                      <input v-if="c.type === 'num'" type="number" step="0.01" v-model="it[c.key]" class="input fd-i">
                      <input v-else v-model="it[c.key]" class="input fd-i" :placeholder="c.placeholder">
                    </td>
                    <td class="fd-op"><button class="btn btn-danger btn-sm" @click="form.items.splice(idx, 1)">✕</button></td>
                  </tr>
                  <tr v-if="!form.items.length"><td :colspan="itemCols.length + 1" class="state-empty">暂未添加明细</td></tr>
                </tbody>
              </table>
            </div>
            <div class="fd-items-sum">合计：¥{{ fmtMoney(itemSum) }}</div>
          </div>

          <label class="fd-full">备注<textarea v-model="form.remark" class="input" rows="2" placeholder="选填"></textarea></label>
          <p v-if="formErr" class="fd-err">{{ formErr }}</p>
        </div>
        <template #footer>
          <button class="btn btn-ghost btn-sm" @click="showCreate = false">取消</button>
          <button class="btn btn-primary btn-sm" :disabled="saving" @click="submitCreate">{{ saving ? '保存中…' : '保存' }}</button>
        </template>
    </Modal>

    <!-- 详情弹窗 -->
    <Modal guard-close :show="showDetail" :width="isReceipt ? 1080 : 560" :title="detail.doc_no || ''" @close="showDetail = false">
        <div class="fd-body">
          <div class="fd-dl">
            <div><span>类型</span>{{ fundDocLabel(detail.doc_type) }}</div>
            <div><span>单据日期</span>{{ detail.bill_date || '—' }}</div>
            <div v-if="detail.party_name"><span>{{ meta.partyLabel || '对方' }}</span>{{ detail.party_name }}</div>
            <div v-if="isReceipt"><span>收款人</span>{{ detail.operator || '—' }}</div>
            <div v-if="isReceipt"><span>实收日期</span>{{ detail.received_date || '—' }}</div>
            <div v-if="isReceipt"><span>流水号</span>{{ detail.transaction_no || '—' }}</div>
            <div><span>账户</span>{{ detail.handover_account || detail.account || '—' }}</div>
            <div><span>{{ isReceipt ? '实收' : '金额' }}</span>{{ moneyOrDash(detail.amount) }}</div>
            <template v-if="isReceipt && Number(detail.workflow_version) === 1">
              <div><span>预收抵扣</span>{{ moneyOrDash(detail.prepay_amount) }}</div>
              <div><span>折让</span>{{ moneyOrDash(detail.discount_amount) }}</div>
              <div><span>本次结款</span>{{ moneyOrDash(detail.allocated_amount) }}</div>
              <div><span>未分摊</span>{{ moneyOrDash(detail.unapplied_amount) }}</div>
              <div><span>交款状态</span>{{ handoverStatusText(detail.handover_status) }}</div>
              <div><span>完成时间</span>{{ detail.handover_completed_at || '—' }}</div>
            </template>
            <div><span>状态</span><span class="tag" :class="isReceipt ? receiptStatusTag(detail) : fundStatusTag(detail.status)">{{ isReceipt ? receiptStatusText(detail) : fundStatusText(detail.status) }}</span></div>
            <div v-if="detail.remark"><span>备注</span>{{ detail.remark }}</div>
          </div>
          <div v-if="isReceipt && detail.allocs && detail.allocs.length" class="fd-items">
            <div class="fd-items-hd"><span>欠款分配（{{ detail.allocs.length }} 笔）</span></div>
            <div class="table-wrap">
              <table class="tbl">
                <thead><tr><th>应收编号</th><th class="num">结前尚欠</th><th class="num">实收分配</th><th class="num">预收抵扣</th><th class="num">折让</th><th class="num">本次结款</th><th class="num">结后尚欠</th></tr></thead>
                <tbody><tr v-for="a in detail.allocs" :key="a.id"><td>{{ a.receivable_id }}</td><td class="num">{{ moneyOrDash(a.outstanding_before) }}</td><td class="num">{{ moneyOrDash(a.cash_amount) }}</td><td class="num">{{ moneyOrDash(a.prepay_amount) }}</td><td class="num">{{ moneyOrDash(a.discount_amount) }}</td><td class="num">{{ moneyOrDash(a.allocated_amount) }}</td><td class="num">{{ moneyOrDash(a.outstanding_after) }}</td></tr></tbody>
              </table>
            </div>
          </div>
          <div v-if="isReceipt && detail.prepay_usages && detail.prepay_usages.length" class="fd-items">
            <div class="fd-items-hd"><span>预收来源（{{ detail.prepay_usages.length }} 笔）</span></div>
            <div v-for="p in detail.prepay_usages" :key="p.id" class="fd-event">预收单 #{{ p.prepayment_id }} · {{ moneyOrDash(p.amount) }}</div>
          </div>
          <div v-if="isReceipt && detail.events && detail.events.length" class="fd-items">
            <div class="fd-items-hd"><span>操作留痕（{{ detail.events.length }} 条）</span></div>
            <div v-for="e in detail.events" :key="e.id" class="fd-event">{{ e.created_at }} · {{ e.actor_name || '—' }} · {{ receiptEventText(e) }}</div>
          </div>
          <div v-if="detail.items && detail.items.length" class="fd-items">
            <div class="fd-items-hd"><span>明细（{{ detail.items.length }} 行）</span></div>
            <div class="table-wrap">
              <table class="tbl">
                <thead><tr><th v-for="c in itemCols" :key="c.key">{{ c.label }}</th><th class="num">金额</th></tr></thead>
                <tbody>
                  <tr v-for="(it, idx) in detail.items" :key="idx">
                    <td v-for="c in itemCols" :key="c.key">{{ it[c.key] || '—' }}</td>
                    <td class="num">¥{{ fmtMoney(it.amount || 0) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <p v-if="actionErr" class="fd-err" role="alert">{{ actionErr }}</p>
        </div>
        <template #footer>
          <button class="btn btn-ghost btn-sm" :disabled="!!actionBusy" @click="showDetail = false">关闭</button>
          <button v-if="!isReceipt && isDraft(detail)" class="btn btn-primary btn-sm" @click="doPost(detail); showDetail = false">过账</button>
          <button v-for="a in receiptActions" :key="a.action" class="btn btn-sm"
                  :class="a.kind === 'danger' ? 'btn-danger' : (a.kind === 'primary' ? 'btn-primary' : 'btn-ghost')"
                  :disabled="!!actionBusy" :data-receipt-action="a.action" @click="runReceiptAction(a.action)">
            {{ actionBusy === a.action ? '处理中…' : a.label }}
          </button>
        </template>
    </Modal>
  </div>
</template>

<script setup>
/* 资金管理 · 参数化单据引擎（覆盖 17 类资金单据）。
   🔴 docType 由路由 `meta.docType` 注入（一处配置、28 页复用同一引擎）。
   🔴 复用全局件：.page/.page-hd/.card/.kpi-strip/.tbl/.tag/.state-*；私有类一律 `fd-` 前缀。
   🔴 金额显示唯一实现 = psiLabels.fmtMoney；状态中文/徽标 = fundLabels 词表。
   🔴 失败显式抛出：api() 抛 Error，页面必显示 .state-error，不许 catch {} 吞。 */
import Skeleton from '../../components/Skeleton.vue'
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import Modal from '../../components/Modal.vue'
import PsiPager from '../../components/PsiPager.vue'
import StatusTabs from '../../components/StatusTabs.vue'
import CustomerCombo from '../inventory/new/CustomerCombo.vue'
import { fundsApi } from '../../api/funds'
import { partyLedgerApi } from '../../api/partyLedger'
import { toast } from '../../store'
import { fmtMoney } from '../../constants/psiLabels'
import { FUND_DOC_META, fundDocLabel, fundStatusText, fundStatusTag, normFundStatus, receiptStatusText, receiptStatusTag, FUND_ITEM_COLS } from '../../constants/fundLabels'

const route = useRoute()
const router = useRouter()
const docType = computed(() => route.meta.docType || 'receipt')
const isReceipt = computed(() => docType.value === 'receipt')
const isAdvanceReceipt = computed(() => docType.value === 'advance-receipt')
const meta = computed(() => FUND_DOC_META[docType.value] || { label: fundDocLabel(docType.value), partyType: 'none', dir: 'in', itemMode: null })

const loading = ref(true)
const err = ref('')
const list = ref([])
const accounts = ref([])
const customers = ref([])
const receiptCapabilities = ref({})
/* v1022：服务端分页三态。`total` = 服务端在**同一份筛选条件**下数出来的总条数
   （接口返回的 `total`，与 `summary.count` 同源），不是当前页行数。 */
const total = ref(0)
const limit = ref(50)
const offset = ref(0)
const PAGE_SIZES = [20, 50, 100]

const f = reactive({ date_from: '', date_to: '', status: 'all', keyword: '' })

const subText = computed(() => {
  const m = meta.value
  if (m.dir === 'transfer') return '同一笔调拨在两个账户间互转，不影响资金总额'
  if (m.dir === 'cost') return '核算商品出入库成本，过账后写入成本快照'
  return m.partyType === 'none' ? '资金单据' : `${m.partyLabel}相关资金单据`
})

/* 🔴 v1012：三个 KPI 与表尾合计全部改读服务端 `summary`（同一份 WHERE 的全量数据）。
   旧实现遍历 `list.value` —— 那是**当前页 50 行**，而真实账上有 8,649 张单
   ⇒「已过账 / 金额合计」严重偏小，表尾标签却让人以为那就是全部。
   与 v992 采购/销售/调拨、v1011 资金流水同一条纪律：合计必须对全量求和。 */
const summary = ref({})
const byStatus = computed(() => summary.value.by_status || {})
const stats = computed(() => ({
  draft: Number((byStatus.value.draft || {}).count || 0),
  posted: Number((byStatus.value.posted || {}).count || 0),
  amount: Number((byStatus.value.posted || {}).amount || 0),
}))
const RECEIPT_TAB_DEFS = [
  { value: 'all', text: '全部' },
  { value: 'draft', text: '草稿' },
  { value: 'pending', text: '待审核' },
  { value: 'approved', text: '待交款' },
  { value: 'handing_over', text: '交款中' },
  { value: 'completed', text: '已完成' },
  { value: 'legacy_draft', text: '历史草稿' },
  { value: 'legacy_posted', text: '历史已入账' },
  { value: 'void', text: '已作废' },
]
const receiptTabs = computed(() => {
  const counts = summary.value.status_counts || {}
  return RECEIPT_TAB_DEFS.map(t => ({ ...t, count: Number((counts[t.value] || {}).count || 0) }))
})
function pickReceiptTab(v) {
  f.status = v
  load()
}
/* 取不到就显示 `—`，不显示 0（v1007 纪律：`fmtMoney(undefined)` 会吐假数） */
const amtText = computed(() => {
  const v = summary.value.amount
  if (v === undefined || v === null) return '—'
  const n = Number(v)
  return isFinite(n) ? '¥' + fmtMoney(n) : '—'
})
const cntText = computed(() => {
  const n = Number(total.value || 0)
  if (!n) return ''
  return `共 ${n.toLocaleString('zh-CN')} 张`
})

/* —— 分页器（与采购 / 销售 / 调拨三页同一套算法，不另造第二份）—— */
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const page = computed(() => Math.floor(offset.value / limit.value) + 1)
const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit.value, total.value))
/* 页码窗：当前页居中，最多 7 个 */
const pageNums = computed(() => {
  const n = pageCount.value, cur = page.value
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)
  let s = Math.max(1, cur - 3)
  s = Math.min(s, n - 6)
  return Array.from({ length: 7 }, (_, i) => s + i)
})

const itemCols = computed(() => (meta.value.itemMode ? FUND_ITEM_COLS[meta.value.itemMode] : []))
const itemLabel = computed(() => (meta.value.itemMode === 'cost' ? '成本明细' : '结算明细'))
const itemSum = computed(() => form.items.reduce((s, it) => s + Number(it.amount || 0), 0))

function amountCls(d) {
  if (meta.value.dir === 'out') return 'val-bad'
  if (meta.value.dir === 'in') return 'val-ok'
  return ''
}
/* 千分位：8649 → 8,649（金额用 fmtMoney，计数走这个，避免「8649」和「¥-185,734.41」两种风格并排） */
function num(v) {
  const n = Number(v)
  return isFinite(n) ? n.toLocaleString('zh-CN') : '—'
}
function moneyOrDash(v) {
  if (v === undefined || v === null || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? '¥' + fmtMoney(n) : '—'
}
function handoverStatusText(v) {
  return ({ not_started: '未开始', pending: '交款中', completed: '已完成', cancelled: '已取消' })[v] || '未开始'
}
function receiptEventText(e) {
  const labels = {
    create: '新建', update: '编辑', submit: '提交审核', withdraw: '撤回',
    reject: '驳回', approve: '审核通过', handover_start: '开始交款',
    handover_complete: '完成交款', handover_cancel: '取消交款', void: '作废', reverse: '红冲',
  }
  return labels[e.action] || '状态变更'
}
/* 状态判断一律走 `normFundStatus`：导入数据存的是「已审核」，直接比 'posted' 会漏 */
function isDraft(d) { return normFundStatus(d.status) === 'draft' }
function isVoid(d) { return normFundStatus(d.status) === 'void' }
function canEditReceipt(d) {
  return isReceipt.value && Number(d.workflow_version) === 1 && isDraft(d) && receiptCapabilities.value.create === true
}
function editReceipt(d) {
  if (!canEditReceipt(d)) return
  router.push(`/funds/receipt/${d.id}/edit`)
}

async function load(resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const params = { ...f, limit: limit.value, offset: offset.value }
    const [dl, al, caps, cl] = await Promise.all([
      isReceipt.value ? fundsApi.receipts(params) : fundsApi.docs({ doc_type: docType.value, ...params }),
      fundsApi.accounts(),
      isReceipt.value ? fundsApi.receiptCapabilities() : Promise.resolve({ capabilities: {} }),
      isAdvanceReceipt.value ? partyLedgerApi.contacts('customer') : Promise.resolve({ items: [] }),
    ])
    list.value = Array.isArray(dl.items) ? dl.items : []
    summary.value = dl.summary || {}
    /* `total` 与 `summary.count` 是同一个数（服务端同一份筛选条件下的 COUNT）。
       优先读 `total`；老数据没有该键时回落 `summary.count`，两者都没有才显示 0。 */
    total.value = Number(dl.total ?? (summary.value || {}).count ?? 0)
    accounts.value = Array.isArray(al.items) ? al.items : []
    customers.value = Array.isArray(cl.items) ? cl.items : []
    receiptCapabilities.value = caps.capabilities || {}
  } catch (e) {
    err.value = e.message || '加载失败'
  } finally {
    loading.value = false
  }
}

/* 翻页：钳制到 [1, pageCount]，改 offset 后**重新请求**（不做前端切片）。 */
function goPage(p) {
  const n = Math.min(Math.max(1, p), pageCount.value)
  offset.value = (n - 1) * limit.value
  load(false)
}
/* 改每页条数必须回到第 1 页 —— 否则 offset 还停在第 8 页的位置而总页数已变 ⇒ 落在空白页。 */
function onSize(n) {
  limit.value = n
  goPage(1)
}

/* —— 新建 —— */
const showCreate = ref(false)
const saving = ref(false)
const formErr = ref('')
const form = reactive({ bill_date: new Date().toISOString().slice(0, 10), party_id: 0, party_name: '', account: '', to_account: '', amount: '', remark: '', items: [] })

function openCreate() {
  if (isReceipt.value) {
    if (receiptCapabilities.value.create) router.push('/funds/receipt/new')
    return
  }
  formErr.value = ''
  form.bill_date = new Date().toISOString().slice(0, 10)
  form.party_id = 0
  form.party_name = ''
  form.account = accounts.value[0] ? accounts.value[0].name : ''
  form.to_account = ''
  form.amount = ''
  form.remark = ''
  form.items = []
  showCreate.value = true
}
function addItem() {
  const row = {}
  for (const c of itemCols.value) row[c.key] = ''
  form.items.push(row)
}
function selectAdvanceCustomer(id) {
  form.party_id = Number(id || 0)
  const selected = customers.value.find(c => Number(c.id) === form.party_id)
  form.party_name = selected ? selected.name : ''
}
async function submitCreate() {
  formErr.value = ''
  if (isAdvanceReceipt.value && !form.party_id) { formErr.value = '请选择有效客户'; return }
  if (!form.account && meta.value.dir !== 'transfer') { formErr.value = '请选择账户'; return }
  if (meta.value.dir === 'transfer' && (!form.account || !form.to_account)) { formErr.value = '请选择调出与调入账户'; return }
  const account = meta.value.dir === 'transfer' ? `${form.account} → ${form.to_account}` : form.account
  const payload = {
    doc_type: docType.value,
    bill_date: form.bill_date,
    party_type: meta.value.partyType,
    party_id: isAdvanceReceipt.value ? Number(form.party_id || 0) : 0,
    party_name: form.party_name,
    account,
    amount: meta.value.itemMode ? itemSum.value : Number(form.amount || 0),
    remark: form.remark,
    items: meta.value.itemMode ? form.items.map(it => ({ ...it, amount: Number(it.amount || 0), qty: Number(it.qty || 0), cost: Number(it.cost || 0) })) : []
  }
  if (!meta.value.itemMode && !(payload.amount > 0)) { formErr.value = '金额必须大于 0'; return }
  if (meta.value.itemMode && !form.items.length) { formErr.value = `请至少添加一行${itemLabel.value}`; return }
  saving.value = true
  try {
    await fundsApi.createDoc(payload)
    showCreate.value = false
    await load()
  } catch (e) {
    formErr.value = e.message || '保存失败'
  } finally {
    saving.value = false
  }
}

/* —— 详情 / 收款状态动作 / 其他单据过账 —— */
const showDetail = ref(false)
const detail = ref({})
const actionBusy = ref('')
const actionErr = ref('')
const receiptActions = computed(() => {
  const d = detail.value
  if (!isReceipt.value || Number(d.workflow_version) !== 1) return []
  const status = normFundStatus(d.status)
  const caps = receiptCapabilities.value
  const actions = []
  const add = (allowed, action, label, kind = '') => {
    if (allowed === true) actions.push({ action, label, kind })
  }
  if (status === 'draft') {
    add(caps.create, 'submit', '提交审核', 'primary')
    add(caps.void, 'void', '作废', 'danger')
  } else if (status === 'pending') {
    add(caps.approve, 'approve', '审核通过', 'primary')
    add(caps.approve, 'reject', '驳回', 'danger')
    add(caps.create, 'withdraw', '撤回')
    add(caps.void, 'void', '作废', 'danger')
  } else if (status === 'approved') {
    add(caps.handover, 'handover_start', '开始交款', 'primary')
    add(caps.void, 'void', '作废', 'danger')
  } else if (status === 'handing_over') {
    add(caps.handover, 'handover_complete', '完成交款', 'primary')
    add(caps.handover, 'handover_cancel', '取消交款')
    add(caps.void, 'void', '作废', 'danger')
  } else if (status === 'completed' && !(Number(d.reversed_receipt_id || 0) > 0)) {
    add(caps.void, 'reverse', '红冲', 'danger')
  }
  return actions
})

function newReceiptRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `receipt-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

async function openDetail(d) {
  actionErr.value = ''
  actionBusy.value = ''
  try {
    const r = isReceipt.value ? await fundsApi.receipt(d.id) : await fundsApi.doc(d.id)
    detail.value = r || d
    showDetail.value = true
  } catch (e) {
    err.value = e.message || '加载详情失败'
  }
}

async function runReceiptAction(action) {
  const d = detail.value
  if (actionBusy.value || !d.id || Number(d.workflow_version) !== 1) return
  actionErr.value = ''
  let reason = ''
  if (action === 'reject' || action === 'reverse') {
    const input = window.prompt(action === 'reject' ? '请填写驳回原因（必填）' : '请填写红冲原因（必填）')
    if (input === null) return
    reason = input.trim()
    if (!reason) { actionErr.value = '原因不能为空'; return }
  }
  const confirmations = {
    submit: '确认提交审核？提交后草稿不能再直接编辑。',
    withdraw: '确认撤回到草稿？只有本单创建人可以撤回。',
    reject: '确认驳回该收款单？',
    approve: '确认审核通过？审核将核销应收并占用预收，但不会增加账户余额。',
    handover_start: '确认开始交款？此步骤仍不会增加账户余额。',
    handover_complete: '确认完成交款？系统将写入资金流水并增加交款账户余额。',
    handover_cancel: '确认取消交款并回到待交款？不会回滚已核销的应收和预收。',
    void: '确认作废该收款单？审核后的单据将按原明细恢复应收和预收。',
    reverse: '确认红冲？系统将保留原单和原流水，另建负向红冲单并恢复应收、预收和账户。',
  }
  if (!window.confirm(confirmations[action] || '确认执行该操作？')) return
  actionBusy.value = action
  try {
    const result = await fundsApi.receiptAction(d.id, action, {
      client_request_id: newReceiptRequestId(), version: Number(d.version), reason,
    })
    const successText = {
      submit: '已提交审核', withdraw: '已撤回到草稿', reject: '已驳回到草稿',
      approve: '审核通过，应收和预收已更新，账户尚未入账',
      handover_start: '已开始交款', handover_complete: '交款完成，资金流水和账户余额已更新',
      handover_cancel: '已取消交款，应收和预收保持不变', void: '收款单已作废',
      reverse: `红冲完成${result.reversal_doc_no ? '：' + result.reversal_doc_no : ''}`,
    }
    toast(successText[action] || '操作完成', 'success')
    detail.value = await fundsApi.receipt(d.id)
    await load(false)
  } catch (e) {
    actionErr.value = e.message || '操作失败，请刷新后重试'
  } finally {
    actionBusy.value = ''
  }
}
async function doPost(d) {
  if (isReceipt.value) return
  if (!confirm(`确认过账「${d.doc_no}」？过账后资金余额将更新，且不可再编辑。`)) return
  try {
    await fundsApi.postDoc(d.id)
    await load()
  } catch (e) {
    err.value = e.message || '过账失败'
  }
}
async function doVoid(d) {
  if (isReceipt.value) return
  if (!confirm(`确认作废「${d.doc_no}」？`)) return
  try {
    await fundsApi.voidDoc(d.id)
    await load()
  } catch (e) {
    err.value = e.message || '作废失败'
  }
}

onMounted(() => load())
/* 🔴 v1022：17 张单据页共用**同一个组件实例**（路由不同、组件相同）⇒ 切单据类型时
   Vue 不会重建组件，`onMounted` 也不会再跑。此前没有 watch，列表会**停留在上一个类型
   的数据上**；接上分页器后更糟 —— `offset` 还会停在上一个类型的页码上。
   故这里显式 watch `docType`，切类型即回到第 1 页重新请求。 */
watch(docType, () => {
  f.status = 'all'
  showCreate.value = false
  showDetail.value = false
  load()
})
</script>

<style scoped>
/* v691：弹窗骨架统一由 components/Modal.vue 提供，本页只保留弹窗内排版 */
.fd-body { display: flex; flex-direction: column; gap: var(--sp-3) }
/* 私有类一律 fd- 前缀；全局件（.page/.page-hd/.card/.kpi-strip/.tbl/.tag/.state-*）不重定义。 */
.fd-acts { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap }
.fd-filter { margin: var(--sp-4) 0 }
.fd-frow { display: flex; gap: var(--sp-3); flex-wrap: wrap; align-items: flex-end }
.fd-frow > label { display: flex; flex-direction: column; gap: var(--sp-1); font-size:var(--fs-sm); color: var(--t2) }
.fd-grow { flex: 1; min-width: 160px }
.fd-frow .input { margin-top: var(--sp-h2) }
.fd-card { padding: 0; overflow: hidden }
.fd-receipt-wrap { overflow-x: auto }
.fd-receipt-tbl { min-width: 1280px }
.fd-cell-sub { margin-top: var(--sp-h2); color: var(--t3); font-size: var(--fs-xs); white-space: nowrap }
.fd-event { padding: var(--sp-2) 0; border-bottom: 1px solid var(--line); color: var(--t2); font-size: var(--fs-sm) }
.fd-event:last-child { border-bottom: 0 }
.fd-op { white-space: nowrap; width: 1% }
/* 表尾「共 N 张」：与资金流水页 .ff-foot-cnt 同款（表尾单行：合计 + 共N条） */
.fd-foot-cnt { font-size:var(--fs-xs); color: var(--t3); white-space: nowrap }
.fd-items { margin-top: var(--sp-3) }
.fd-items-hd { display: flex; align-items: center; justify-content: space-between; font-size:var(--fs-base); font-weight: 600; color: var(--t1); margin-bottom: var(--sp-h6) }
.fd-items-sum { text-align: right; font-size:var(--fs-base); color: var(--t1); margin-top: var(--sp-h6); font-weight: 600 }
.fd-i { padding: var(--sp-1) var(--sp-h6); font-size:var(--fs-base) }
.fd-full { display: flex; flex-direction: column; gap: var(--sp-1); font-size:var(--fs-sm); color: var(--t2); margin-top: var(--sp-3) }
.fd-err { color: var(--danger-txt); font-size:var(--fs-sm); margin-top: var(--sp-2) }

/* 弹窗（页面私有 UI，fd- 前缀，不造全局第二份） */
.fd-dl { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-h10) var(--sp-5) }
.fd-dl > div { display: flex; gap: var(--sp-2); font-size:var(--fs-base); color: var(--t1); align-items: center }
.fd-dl span { color: var(--t2); min-width: 48px }
</style>
