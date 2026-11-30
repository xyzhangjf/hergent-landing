<template>
  <div class="inv-page isd">
    <div class="page-hd split isd-noprint">
      <div>
        <h1>销售单详情</h1>
        <span class="page-sub">
          {{ o.order_no || ('#' + oid) }}
          <span v-if="o.status" class="tag" :class="tagOf(SO_STATUS, o.status)">{{ textOf(SO_STATUS, o.status) }}</span>
          <!-- v994：待审核水印（纯 CSS 印章）。只在该出现的状态显示，不做常驻假章。 -->
          <span v-if="isPendingAudit" class="isd-watermark">待审核</span>
        </span>
      </div>
      <div class="isd-acts">
        <!-- v701：从报表下探进来时，这个按钮回到**那张报表**（筛选也还在），
             而不是把老板扔进全部销售单列表 —— 他是看完这张单要接着看下一张。 -->
        <button class="btn btn-ghost btn-sm" @click="back"
                :title="fromReport ? '回到刚才那张报表（筛选条件保留）' : '回到销售单列表'">
          {{ fromReport ? '返回报表' : '返回列表' }}
        </button>
        <!-- v994：上一条 / 下一条（与采购详情同口径：全库 id 倒序，不跟随列表筛选）。 -->
        <button class="btn btn-ghost btn-sm" :disabled="!nb.has_prev || navBusy" title="上一条（更近的一张销售单）" @click="goNeighbor('prev')">
          <Icon name="chevron-up" :size="14" />上一条
        </button>
        <button class="btn btn-ghost btn-sm" :disabled="!nb.has_next || navBusy" title="下一条（更早的一张销售单）" @click="goNeighbor('next')">
          <Icon name="chevron-down" :size="14" />下一条
        </button>
        <span v-if="navErr" class="isd-note">{{ navErr }}</span>
        <!-- v945：本单操作日志（字段级留痕；AI 建单会标成「AI（真人姓名）」） -->
        <button class="btn btn-ghost btn-sm" @click="openSaleLog"><Icon name="list" :size="14"/> 日志</button>
        <!-- v1019：打印走统一执行器，按该类型默认模板出纸（不再 window.print 当前表格）。 -->
        <button class="btn btn-ghost btn-sm" :disabled="busy" @click="doPrint">
          <Icon name="print" :size="14"/> 打印
        </button>
        <!-- v525（P1-2 多级可配审批）：销售单三段式，逻辑与采购详情同源。
             销售单没有「审核并打印」场景，故只 通过/驳回。审完落 `approved` → 才能「发货」。 -->
        <button v-if="canWrite && o.status === 'draft'" class="btn btn-primary btn-sm" :disabled="busy" @click="doSubmit">
          <Icon name="upload" :size="14" />提交审核
        </button>
        <template v-if="o.status === 'pending_approval'">
          <button v-if="apprCanAct" class="btn btn-primary btn-sm" :disabled="busy" @click="doApprove(apprFinal)">
            <Icon name="check" :size="14" />通过
          </button>
          <button v-if="apprCanAct" class="btn btn-ghost btn-sm" :disabled="busy" @click="doReject">
            <Icon name="close" :size="14" />驳回
          </button>
          <span v-else class="isd-note">待【{{ currentNodeName }}】审批（{{ approvalProgressText }}）</span>
        </template>
        <button v-if="canWrite && canSign" class="btn btn-primary btn-sm" :disabled="busy" @click="doSign">
          <Icon name="check" :size="14" />{{ busy ? '处理中…' : '确认签收' }}
        </button>
        <button v-if="canWrite && canDeliver" class="btn btn-primary btn-sm" :disabled="busy" @click="doDeliver">
          <Icon name="package" :size="14" />{{ busy ? '处理中…' : '发货' }}
        </button>
      </div>
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load">重试</button>
    </div>

    <template v-else-if="o.id">
      <!-- v994：页内两页签（详情 / 货款），用全局 .main-tabs，与采购详情同款。
           页签状态写进 URL `?tab=`，可直接发链接到货款页。 -->
      <div class="main-tabs isd-noprint">
        <button v-for="t in TABS" :key="t.key" class="main-tab"
                :class="{ on: tab === t.key }" @click="pickTab(t.key)">{{ t.text }}</button>
      </div>

      <!-- ══════════ 详情 ══════════ -->
      <div v-if="tab === 'detail'" class="tab-pane">
      <div class="card isd-hd">
        <div class="isd-f"><span class="isd-lb">状态</span>
          <span class="tag" :class="tagOf(SO_STATUS, o.status)">{{ textOf(SO_STATUS, o.status) }}</span>
        </div>
        <div v-if="o.delivery_status" class="isd-f"><span class="isd-lb">配送</span>
          <span class="tag" :class="tagOf(DELIVERY_STATUS, o.delivery_status)">
            {{ textOf(DELIVERY_STATUS, o.delivery_status) }}
          </span>
        </div>
        <div class="isd-f"><span class="isd-lb">客户</span><span>{{ o.customer_name || '—' }}</span></div>
        <div class="isd-f"><span class="isd-lb">仓库</span><span>{{ warehouseName }}</span></div>
        <div class="isd-f"><span class="isd-lb">金额</span><b class="isd-amt">¥{{ fmtMoney(o.total_amount) }}</b></div>
        <div class="isd-f"><span class="isd-lb">出货方式</span><span>{{ orderTypeText(o.order_type) }}</span></div>
        <div class="isd-f"><span class="isd-lb">下单日期</span><span>{{ (o.order_date || '').slice(0, 10) || '—' }}</span></div>
        <div class="isd-f"><span class="isd-lb">交货日期</span><span>{{ (o.delivery_date || '').slice(0, 10) || '—' }}</span></div>
        <div v-if="o.delivery_address" class="isd-f isd-f-grow">
          <span class="isd-lb">交货地址</span><span>{{ o.delivery_address }}</span>
        </div>
        <div v-if="o.note" class="isd-f isd-f-grow"><span class="isd-lb">备注</span><span>{{ o.note }}</span></div>
      </div>

      <!-- v994：信用提示条。欠款 = 该客户全部应收未收（真实数据，来自 erp_db.credit_snapshot），
           额度/账期生产全为 0 ⇒ 显示「未设置」而不是「0」（0 会被读成"额度为零、不能赊"）。 -->
      <div class="card isd-credit">
        <div class="isd-credit-t"><b>客户信用</b><span class="isd-note">按该客户全部往来账，不是本单</span></div>
        <div class="isd-credit-row">
          <div class="isd-f"><span class="isd-lb">应收欠款</span>
            <b class="isd-credit-amt" :class="{ 'isd-credit-due': creditUsed > 0 }">{{ creditText }}</b>
          </div>
          <div class="isd-f"><span class="isd-lb">信用额度</span><span>{{ creditLimitText }}</span></div>
          <div class="isd-f"><span class="isd-lb">账期</span><span>{{ creditDaysText }}</span></div>
          <div class="isd-f"><span class="isd-lb">挂账</span><span>{{ creditSharedText }}</span></div>
        </div>
        <p v-if="creditHint" class="isd-note">{{ creditHint }}</p>
      </div>

      <div v-if="statusHint" class="card isd-hint">
        <Icon name="lightbulb" :size="16" /><span>{{ statusHint }}</span>
      </div>

      <div class="card">
        <div class="isd-bar">
          <b>商品明细</b>
          <span class="isd-note">共 {{ items.length }} 行</span>
        </div>
        <div v-if="!items.length" class="state-empty">这张单没有明细。</div>
        <div v-else class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th>
                <th>商品</th>
                <th v-if="isVisible('barcode')">条形码</th>
                <th v-if="isVisible('spec')">规格</th>
                <th class="num">数量</th>
                <th v-if="isVisible('mixed')" class="num">订单数量(混合)</th>
                <th v-if="isVisible('unit')">单位</th>
                <th class="num">单价</th>
                <th class="num">金额</th>
                <th v-if="isVisible('batch')">出库批次</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(it, i) in items" :key="it.id">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>{{ it.product_name || ('商品 ' + it.product_id) }}</td>
                <!-- v994：条形码。生产 `sale_order_items` 没有 barcode 列 ⇒ 恒 —，不编数。 -->
                <td v-if="isVisible('barcode')" class="isd-barcode">{{ it.barcode || '—' }}</td>
                <td v-if="isVisible('spec')">{{ it.spec || '—' }}</td>
                <td class="num">
                  {{ fmtQty(it.quantity) }}
                  <!-- v683：按中/大档下单时，直接告出折小单位量 —— 否则「2 箱」旁边
                       没有任何地方能看出实际出库了 48 瓶，对账时只能靠猜。
                       判据用 base_ratio>1（=1 时两行数字相同，纯噪声）。 -->
                  <span v-if="Number(it.base_ratio) > 1 && Number(it.base_qty) > 0" class="isd-conv">
                    = {{ fmtQty(it.base_qty) }} {{ it.base_unit || '小单位' }}
                  </span>
                </td>
                <!-- v994：订单数量(混合) —— 按商品换算档位展开，如「2 件 3 袋」。
                     数据源是后端 v683 派生的 conv_text（商品档案真实换算规则），
                     没有换算规则的历史行显示 —，不编造混合量。 -->
                <td v-if="isVisible('mixed')" class="num isd-mixed">
                  {{ it.conv_text || (Number(it.base_ratio) > 1 ? (fmtQty(it.base_qty) + ' ' + (it.base_unit || '小单位')) : '—') }}
                </td>
                <!-- v683：单位优先用 `unit_label`（行上单位 → 报单单位 → 档案小单位 的回退链，
                     与采购详情同源）。只读 `it.unit` 会让**改造前的历史单**全部显示「—」，
                     因为 `sale_order_items.unit` 是本次才补的列，14.28 万行都是空串。 -->
                <td v-if="isVisible('unit')">{{ it.unit_label || it.unit || '—' }}</td>
                <td class="num">
                  ¥{{ fmtMoney(it.unit_price) }}
                  <span v-if="Number(it.base_ratio) > 1 && Number(it.base_unit_price) > 0" class="isd-conv">
                    折 {{ fmtMoney(it.base_unit_price) }} 元/{{ it.base_unit || '小单位' }}
                  </span>
                </td>
                <td class="num">¥{{ fmtMoney(it.amount) }}</td>
                <td v-if="isVisible('batch')">
                  <span v-if="it.batch_no">{{ it.batch_no }}</span>
                  <span v-else class="isd-note">发货后按最早到期批次生成</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <ColMenuPanel ref="panel" :col-list="SALE_DETAIL_COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />

      </div><!-- /明细卡片 -->
      </div><!-- /详情页签 -->

      <!-- ══════════ 货款（收款视角，只读） ══════════
           🔴 生产实测：销售单应收/收款流水全空 ⇒ 这里如实显示空态，
              绝不显示 ¥0.00 让老板以为"不用收钱"。新单签收后自动有数据。 -->
      <div v-else class="tab-pane">
        <div class="card isd-pay-info">
          <div class="isd-credit-t"><b>订单信息</b></div>
          <div class="isd-row"><span class="isd-lb">订单编号</span><span class="isd-mono">{{ pay.order_no || o.order_no || '—' }}</span></div>
          <div class="isd-row"><span class="isd-lb">客户名称</span><span>{{ pay.customer_name || o.customer_name || '—' }}</span></div>
          <div class="isd-row"><span class="isd-lb">订单金额</span><span>¥{{ fmtMoney(o.total_amount) }}</span></div>
          <div class="isd-row"><span class="isd-lb">本单预收</span><span>{{ hasPrepaid ? ('¥' + fmtMoney(pay.prepaid_amount)) : '—' }}</span></div>
          <div class="isd-row"><span class="isd-lb">应收金额</span><span>{{ hasReceivable ? ('¥' + fmtMoney(pay.receivable_amount)) : '—' }}</span></div>
          <div class="isd-row"><span class="isd-lb">已收金额</span><span>{{ hasReceivable ? ('¥' + fmtMoney(pay.received_amount)) : '—' }}</span></div>
          <div class="isd-row isd-row-b"><span class="isd-lb">未收金额</span>
            <b class="isd-pay-due" :class="{ 'isd-credit-due': hasReceivable && pay.unreceived_amount > 0 }">{{ unreceivedText }}</b>
          </div>
          <p v-if="payHint" class="isd-note isd-pay-hint">{{ payHint }}</p>
          <!-- 🔴 收款登记入口只在"本单有应收"时出现；没有应收时给出人话说明，
               不做"点不动的假按钮"。真正的收款登记在「资金管理 / 收款单」里，
               那里按客户维度记，不挂单（本系统收款不按销售单拆）。 -->
          <div v-if="!hasReceivable" class="isd-pay-empty">
            <p>{{ pay.hint || '这张单还没有应收账款和收款记录。' }}</p>
            <p class="isd-note">需要登记收款请到侧栏「资金管理 → 收款单」，按客户记录。</p>
          </div>
        </div>
        <div v-if="hasReceivable" class="card isd-pay-flows">
          <div class="isd-credit-t"><b>收款记录</b></div>
          <div v-if="!pay.receipts || !pay.receipts.length" class="isd-pay-empty">
            <p>已有应收账款，但还没有登记收款记录。</p>
          </div>
          <div v-else class="table-wrap">
            <table class="tbl">
              <thead><tr><th>收款时间</th><th>方式</th><th class="num">本单分摊</th><th>备注</th></tr></thead>
              <tbody>
                <tr v-for="r in pay.receipts" :key="r.id">
                  <td>{{ (r.paid_at || '').slice(0, 16) || '—' }}</td>
                  <td>{{ r.method || '—' }}</td>
                  <td class="num">¥{{ fmtMoney(r.alloc_amount) }}</td>
                  <td>{{ r.note || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </template>

    <!-- v945：本单修改日志（含 AI 建单留痕，操作人显示「AI（真人姓名）」） -->
    <ChangeLogDialog :show="saleLogOpen" :rows="saleLogRows" :loading="saleLogLoading"
                     empty-text="这张单还没有修改记录" @close="saleLogOpen = false"/>
  </div>
</template>

<script setup>
/* 销售单详情 —— 数据源：`GET /api/psi/sale-orders/{id}` + `.../deliver` + `.../sign`。
   🔴 按钮判据**与后端状态前置逐字对齐**：
      `sale_order_deliver` 只接受 `status='draft'`；`sale_order_sign` 只接受 `'delivered'`。
      前端放宽（比如草稿就给「签收」）只会换来一次必然失败点击 + 一句后端报错。
   🔴 发货的后果要写清楚：**按最早到期批次扣减**（过期批次不可售，缺货会被拦），
      因为它会真实改变库存，且用户点之前看不到「会扣哪几个批次」。 */
import Skeleton from '../../components/Skeleton.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import ColMenuPanel from '../../components/ColMenuPanel.vue'
import ChangeLogDialog from '../../components/ChangeLogDialog.vue'
import { useColSettings } from '../../composables/useColSettings.js'
import { printDocument } from '../../utils/printDoc.js'
import { psiApi } from '../../api/psi'
import { approvalApi } from '../../api/approvals'
import { api } from '../../api/client'
import { canDo, toast, store, confirm, prompt } from '../../store'
import {
  SO_STATUS, DELIVERY_STATUS, ORDER_TYPE, textOf, tagOf, fmtMoney,
} from '../../constants/psiLabels'

const route = useRoute()
const router = useRouter()

/* ---- v945：本单修改日志（GET /api/sale-orders/{id}/changes → {changes:[...]}） ---- */
const saleLogOpen = ref(false)
const saleLogLoading = ref(false)
const saleLogItems = ref([])
const SALE_LOG_FIELD = {
  order_no: '单号', customer_id: '客户', total_amount: '金额', status: '状态',
  order_date: '下单日期', delivery_date: '交货日期', note: '备注', operator_id: '操作人'
}
const saleLogRows = computed(() => (saleLogItems.value || []).map((r, i) => ({
  key: (r.id != null ? r.id : 'row-' + i),
  who: r.user_name || '系统',
  whoIsAi: /^AI（/.test(r.user_name || ''),
  at: String(r.created_at || '').replace('T', ' ').slice(0, 19),
  event: ({ create: '建单', update: '修改', delete: '删除', sign: '签收', deliver: '发货' })[r.action] || r.action || '修改',
  detail: (() => {
    const f = SALE_LOG_FIELD[r.field_name] || r.field_name || ''
    const before = r.old_value || '—'
    const after = r.new_value || '—'
    return (f ? f + '：' : '') + before + ' → ' + after
  })()
})))
async function openSaleLog() {
  const id = route.params.id
  if (!id) return
  saleLogOpen.value = true
  saleLogLoading.value = true
  try {
    const d = await api('/api/sale-orders/' + id + '/changes')
    const list = Array.isArray(d) ? d : ((d && d.changes) || (d && d.items) || [])
    saleLogItems.value = list
  } catch (e) {
    toast('修改记录加载失败：' + (e.message || ''), 'error')
    saleLogItems.value = []
  } finally {
    saleLogLoading.value = false
  }
}

const SALE_DETAIL_COLS = [
  { key: 'prod', label: '商品', core: true },
  { key: 'barcode', label: '条形码', core: false },
  { key: 'spec', label: '规格', core: false },
  { key: 'qty', label: '数量', core: true },
  { key: 'mixed', label: '订单数量(混合)', core: false },
  { key: 'unit', label: '单位', core: false },
  { key: 'price', label: '单价', core: true },
  { key: 'amt', label: '金额', core: true },
  { key: 'batch', label: '出库批次', core: false },
]
const { isVisible, toggleCol, resetCols } = useColSettings('inv-sale-detail', SALE_DETAIL_COLS)
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }

/* ---- v994：两页签（详情 / 货款）。用 query 而非本地 state：发链接能直达货款页 ---- */
const TABS = [{ key: 'detail', text: '销售订单详情' }, { key: 'payments', text: '货款' }]
const tab = computed(() => {
  const k = String((route.query && route.query.tab) || '')
  return TABS.some(t => t.key === k) ? k : 'detail'
})
function pickTab (k) {
  router.replace({ path: route.path, query: k === 'detail' ? {} : { tab: k } })
}

/* ---- v994：货款（收款视角，只读派生） ---- */
const pay = ref({})
const payLoading = ref(false)
const hasReceivable = computed(() => !!pay.value.has_receivable)
const hasPrepaid = computed(() => Number(pay.value.prepaid_amount || 0) > 0)
const unreceivedText = computed(() => hasReceivable.value ? ('¥' + fmtMoney(pay.value.unreceived_amount)) : '—')
const payHint = computed(() => pay.value.hint || '')

/* ---- v994：客户信用快照（欠款取真实应收 used；额度/账期全 0 ⇒ 未设置） ---- */
const credit = ref({})
const creditUsed = computed(() => Number(credit.value.used || 0))
const creditText = computed(() => fmtMoney(creditUsed.value))
const creditLimitText = computed(() => Number(credit.value.limit || 0) > 0 ? ('¥' + fmtMoney(credit.value.limit)) : '未设置')
const creditDaysText = computed(() => Number(credit.value.credit_days || 0) > 0 ? (credit.value.credit_days + ' 天') : '未设置')
const creditSharedText = computed(() => credit.value.shared ? '挂账' : '—')
const creditHint = computed(() => {
  if (!Number(credit.value.limit || 0)) return '这家客户没设信用额度和账期，当前欠款按全部未收应收显示。'
  return ''
})
const isPendingAudit = computed(() => o.value.status === 'pending_approval')

/* ---- v994：上一条 / 下一条（全库 id 倒序，不跟随列表筛选） ---- */
const nb = ref({ has_prev: false, has_next: false })
const navBusy = ref(false)
const navErr = ref('')
function goNeighbor (dir) {
  const id = dir === 'prev' ? nb.value.prev_id : nb.value.next_id
  if (!id || navBusy.value) return
  navBusy.value = true
  router.push('/inventory/sale/' + id).catch(() => {}).finally(() => { navBusy.value = false })
}

// v994：oid 必须**响应式** —— 上一条/下一条是同路由换 params，组件复用，
//       常量 oid 会让跳转后仍读旧单据（地址变了、内容没变，且不报错）。
const oid = computed(() => Number(route.params.id))
const loading = ref(true)
const err = ref('')
const busy = ref(false)
const o = ref({})
const items = ref([])
const warehouses = ref([])

// 🔴 v517：本页 `canWrite` 的两处引用（发货 / 签收）都是**状态流转**，属"改" ⇒ 收口提到 `update`。
//    老板 / 管理员是 list / `["*"]` 格式 ⇒ 恒真，行为不变；会计 / 主管只有 `read` + `create`
//    ⇒ 看不到「发货」「签收」按钮（老板拍板：他们能看、能建单，但不能改单据状态）。
const canWrite = computed(() => canDo('inventory', 'update'))
const canDeliver = computed(() => o.value.status === 'draft')
const canSign = computed(() => o.value.status === 'delivered')

/* v525（P1-2 多级可配审批）：与采购详情同源派生。销售单审完落 `approved` → 才能「发货」。 */
const apprChain = computed(() => { try { return JSON.parse(o.value.approval_chain || '[]') } catch (e) { return [] } })
const apprNode = computed(() => Number(o.value.approval_node || 0))
const apprPending = computed(() => o.value.status === 'pending_approval')
const apprCanAct = computed(() => {
  if (!apprPending.value) return false
  const role = store.user.role
  if (role === 'admin' || role === 'boss') return true
  const nd = apprChain.value[apprNode.value]
  return !!(nd && nd.role === role)
})
const apprFinal = computed(() =>
  apprPending.value && apprChain.value.length > 0 && apprNode.value >= apprChain.value.length - 1)
const currentNodeName = computed(() => { const nd = apprChain.value[apprNode.value]; return nd ? (nd.name || nd.role) : '' })
const approvalProgressText = computed(() => {
  if (!apprPending.value) return o.value.status === 'approved' ? '已审待执行' : ''
  return `第 ${apprNode.value + 1} / ${apprChain.value.length} 关：待【${currentNodeName.value}】审批`
})

const warehouseName = computed(() => {
  const w = warehouses.value.find(x => x.id === o.value.warehouse_id)
  return w ? w.name : ('仓库 ' + (o.value.warehouse_id || '—'))
})

function orderTypeText (v) { return textOf(ORDER_TYPE, v, '未标注') }

const statusHint = computed(() => {
  const s = o.value.status
  if (s === 'draft') return '还没发货。点「发货」后系统会按最早到期的批次扣减库存。'
  if (s === 'delivered') return '已发货、库存已扣减。客户收货后点「确认签收」生成应收账款。'
  if (s === 'signed') return '这一单已经完成：库存已出、应收已生成。'
  if (s === 'cancelled') return '这一张已取消。'
  if (s === 'returned') return '这一张已退货。'
  if (s === 'rejected') return '这一张被驳回了。'
  return ''
})

async function load () {
  loading.value = true
  err.value = ''
  const id = oid.value
  // 主单是这一页的根：它失败才进错误态。货款 / 信用 / 相邻单据三个派生视图
  // 各自 catch，任一失败只清空自己，不让整页崩（v994）。
  let d
  try { d = await psiApi.getSale(id) }
  catch (e) { err.value = e.message || '销售单读取失败'; loading.value = false; return }
  o.value = (d && d.order) || {}
  items.value = (d && d.items) || []
  const cid = (o.value.customer_id) || 0
  const [refs, payR, nbR, creditR] = await Promise.all([
    warehouses.value.length ? Promise.resolve(null) : psiApi.refs('warehouses').catch(() => null),
    psiApi.getSalePayments(id).catch(() => ({})),
    psiApi.getSaleNeighbors(id).catch(() => null),
    cid ? psiApi.customerCredit(cid).catch(() => ({})) : Promise.resolve({}),
  ])
  if (refs && Array.isArray(refs.warehouses)) warehouses.value = refs.warehouses
  pay.value = payR || {}
  if (nbR) { nb.value = nbR; navErr.value = '' }
  else { nb.value = { has_prev: false, has_next: false }; navErr.value = '相邻单据读取失败（不影响本单）' }
  credit.value = creditR || {}
  loading.value = false
}

// v994：同路由换 params（上一条/下一条）时组件复用 ⇒ 监听 oid 重新装载。
watch(oid, (nv, ov) => { if (nv && nv !== ov) load() })

async function doDeliver () {
  if (busy.value) return
  const ok = await confirm(
    `确认这一单已经发货？\n\n` +
    `发货后系统会按【最早到期的批次】扣减库存，并生成出库记录。\n` +
    `已经过期的批次不能出库；如果可售库存不够，这一单会被拦下、不会扣减。\n\n` +
    `确定发货吗？`
  )
  if (!ok) return
  busy.value = true
  try {
    const r = await psiApi.deliverSale(oid)
    if (r && r.error) throw new Error(JSON.stringify(r).slice(0, 300))
    toast('已发货：库存已按最早到期批次扣减', 'success')
    await load()
  } catch (e) {
    // 库存不足时后端会带明细（哪几行缺多少），原样显示
    toast(e.message || '发货失败', 'error')
  } finally {
    busy.value = false
  }
}

async function doSign () {
  if (busy.value) return
  const ok = await confirm(
    `确认客户已经签收？\n\n` +
    `签收后会生成这一单的应收账款，并按客户的账期算到期日。\n\n` +
    `确定签收吗？`
  )
  if (!ok) return
  busy.value = true
  try {
    const r = await psiApi.signSale(oid)
    if (r && r.error) throw new Error(JSON.stringify(r).slice(0, 300))
    toast('已签收：应收已生成', 'success')
    await load()
  } catch (e) {
    toast(e.message || '签收失败', 'error')
  } finally {
    busy.value = false
  }
}

/* v1019：打印（按模板）。销售单没有业务打印数字段，这里只写统一打印记录。 */
async function doPrint () {
  if (busy.value) return
  busy.value = true
  try {
    await printDocument('sale_order', oid.value, { docNo: o.value.order_no || '' })
  } finally { busy.value = false }
}

/* v525 销售单审批（与采购详情同引擎）。销售单没有「审核并打印」场景，故只 通过/驳回。 */
async function doSubmit () {
  if (busy.value) return
  const chainTxt = apprChain.value.map((n, i) => `${i + 1}. ${n.name || n.role}`).join('\n')
  if (!await confirm(`提交这一单进入审批流程？\n\n当前审批链：\n${chainTxt}\n\n提交后状态变为「待审批」。`)) return
  busy.value = true
  try {
    const r = await approvalApi.submit('sale', oid)
    if (r && r.error) throw new Error(r.error)
    toast('已提交审核', 'success')
    await load()
  } catch (e) { toast(e.message || '提交失败', 'error') } finally { busy.value = false }
}
async function doApprove () {
  if (busy.value) return
  const final = apprFinal.value
  const ok = await confirm(
    `通过这一关的审批？\n\n当前：${approvalProgressText}\n` +
    (final ? `这是最后一关，通过即「已审待执行」，之后可发货。\n` : `通过后流转到下一关审批人。\n`) +
    `确定吗？`)
  if (!ok) return
  busy.value = true
  try {
    const r = await approvalApi.approve('sale', oid, '')
    if (r && r.error) throw new Error(r.error)
    toast(final ? '终审通过：已审待执行' : '已通过，流转下一关', 'success')
    await load()
  } catch (e) { toast(e.message || '审批失败', 'error') } finally { busy.value = false }
}
async function doReject () {
  if (busy.value) return
  const reason = await prompt('驳回理由（退回草稿，并记入日志）：')
  if (reason === null) return
  busy.value = true
  try {
    const r = await approvalApi.reject('sale', oid, reason || '无理由')
    if (r && r.error) throw new Error(r.error)
    toast('已驳回，退回草稿', 'success')
    await load()
  } catch (e) { toast(e.message || '驳回失败', 'error') } finally { busy.value = false }
}

/* v701：来源判定。报表页跳转时用 `router.push({ state: { fromReport } })` 写进
   history.state，这里读出来 —— 有来源就返回报表，没有就照旧回列表。
   🔴 用 history.state 而不是 localStorage：它是**一次导航**的上下文，
      不会在老板下次直接从侧栏进来时把他莫名弹回报表。 */
const fromReport = (typeof history !== 'undefined' && history.state && history.state.fromReport) || ''
function back () { router.push(fromReport || '/inventory/sale') }
function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) }
onMounted(load)
</script>

<style scoped>
.inv-page { display: block }
.isd-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap }
.isd-hd { display: flex; gap: var(--sp-5); flex-wrap: wrap; margin-bottom: var(--sp-3); align-items: baseline }
.isd-f { display: flex; flex-direction: column; gap: var(--sp-1) }
.isd-f-grow { flex: 1; min-width: 200px }
.isd-lb { font-size:var(--fs-sm); color: var(--t3) }
.isd-amt { font-size:var(--fs-lg); font-variant-numeric: tabular-nums }

.isd-hint {
  display: flex; align-items: center; gap: var(--sp-h10); margin-bottom: var(--sp-3);
  border-left: 3px solid var(--p); font-size:var(--fs-base); color: var(--t1);
}
.isd-hint svg { color: var(--p-ink); flex: none }

.isd-bar { display: flex; align-items: baseline; gap: var(--sp-h10); margin-bottom: var(--sp-h10); flex-wrap: wrap }
.isd-note { font-size:var(--fs-sm); color: var(--t3) }
/* v683：明细「折小单位」小字（数量列 / 单价列）。与采购详情 `.ipd-conv` 同一口径：
   块级 + 11px + 弱色，**不占行高**（明细行是只读表格，不涉及建单页那套 29.8px 约束）。 */
.isd-conv {
  display: block; margin-top: var(--sp-h2);
  font-size:var(--fs-xs); color: var(--t3); white-space: nowrap;
}

/* ---- v994：待审核水印（纯 CSS 印章，只在该出现的状态显示） ---- */
.isd-watermark {
  display: inline-block; margin-left: var(--sp-2); padding: 1px var(--sp-2);
  border: 2px solid var(--warn); color: var(--warn);
  border-radius: var(--radius-sm); font-weight: 700; letter-spacing: 2px;
  transform: rotate(-8deg); opacity: .8; font-size: var(--fs-sm);
}
/* ---- v994：客户信用条 ---- */
.isd-credit { padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-3) }
.isd-credit-t { display: flex; align-items: baseline; gap: var(--sp-3); margin-bottom: var(--sp-h10) }
.isd-credit-row { display: flex; gap: var(--sp-6); flex-wrap: wrap; align-items: baseline }
.isd-credit-amt { font-size: var(--fs-lg); font-variant-numeric: tabular-nums }
.isd-credit-due { color: var(--danger) }
/* ---- v994：明细新列 ---- */
.isd-barcode { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--t3) }
.isd-mixed { white-space: nowrap; font-variant-numeric: tabular-nums }
/* ---- v994：货款页签（收款视角） ---- */
.isd-pay-info { padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-3) }
.isd-row { display: flex; gap: var(--sp-4); padding: var(--sp-h6) 0; border-bottom: 1px solid var(--border-subtle) }
.isd-row:last-child { border-bottom: none }
.isd-row-b { padding-top: var(--sp-3) }
.isd-mono { font-family: var(--font-mono) }
.isd-pay-due { font-size: var(--fs-lg); font-variant-numeric: tabular-nums }
.isd-pay-hint { margin-top: var(--sp-2) }
.isd-pay-empty { padding: var(--sp-5) var(--sp-4); color: var(--t2); text-align: center; line-height: var(--lh-normal) }
.isd-pay-empty p { margin: 0 0 var(--sp-2) }
.isd-pay-flows { padding: var(--sp-3) var(--sp-4) }

@media (max-width: 640px) {
  .isd-hd { gap: var(--sp-4) }
  .isd-credit-row { gap: var(--sp-4) }
}
</style>
