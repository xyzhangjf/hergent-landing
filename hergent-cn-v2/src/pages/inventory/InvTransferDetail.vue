<template>
  <div class="inv-page itd">
    <div class="page-hd split itd-noprint">
      <div>
        <h1>调拨单详情</h1>
        <span class="page-sub">
          {{ o.order_no || ('#' + tid) }}
          <span v-if="o.status" class="tag" :class="tagOf(TRANSFER_STATUS, o.status)">{{ textOf(TRANSFER_STATUS, o.status) }}</span>
          <!-- v999（P3）：待审核水印，与销售详情同一套。审批通过后自动消失。 -->
          <span v-if="o.status === 'pending_approval'" class="psi-stamp">待审核</span>
        </span>
      </div>
      <div class="itd-acts">
        <button class="btn btn-ghost btn-sm" title="回到调拨单列表" @click="back">返回列表</button>
        <!-- 上一条 / 下一条（全库 id 倒序，不跟随列表筛选 —— 与销售/退货详情同口径） -->
        <button class="btn btn-ghost btn-sm" :disabled="!nb.has_prev || navBusy" title="上一条（更近的一张调拨单）" @click="goNeighbor('prev')">
          <Icon name="chevron-up" :size="14" />上一条
        </button>
        <button class="btn btn-ghost btn-sm" :disabled="!nb.has_next || navBusy" title="下一条（更早的一张调拨单）" @click="goNeighbor('next')">
          <Icon name="chevron-down" :size="14" />下一条
        </button>
        <span v-if="navErr" class="itd-note">{{ navErr }}</span>
        <button class="btn btn-ghost btn-sm" @click="doPrint">打印</button>

        <!-- 状态动作：与列表行内按钮**同一套后端**（审批走 approvalApi，过账走 completeTransfer），
             不另起一条通道。按钮只决定显隐，越权点仍被服务端挡。 -->
        <button v-if="canWrite && o.status === 'draft'" class="btn btn-primary btn-sm" :disabled="busy" @click="doSubmit">提交审核</button>
        <template v-if="canWrite && o.status === 'pending_approval' && canApprove">
          <button class="btn btn-primary btn-sm" :disabled="busy" @click="doApprove">通过</button>
          <button class="btn btn-ghost btn-sm" :disabled="busy" @click="doReject">驳回</button>
        </template>
        <button v-if="canWrite && o.status === 'approved'" class="btn btn-primary btn-sm" :disabled="busy" @click="doPost">
          {{ busy ? '处理中…' : '过账' }}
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
      <div class="card itd-hd">
        <!-- 双仓是调拨的**核心语义**：调出 → 调入，放最显眼的位置（不是塞进字段列表里） -->
        <div class="itd-flow">
          <div class="itd-wh">
            <span class="itd-lb">调出仓</span>
            <b>{{ o.from_wh_name || (o.from_warehouse_id ? ('仓库 ' + o.from_warehouse_id) : '—') }}</b>
          </div>
          <span class="itd-arrow" aria-hidden="true">→</span>
          <div class="itd-wh">
            <span class="itd-lb">调入仓</span>
            <b>{{ o.to_wh_name || (o.to_warehouse_id ? ('仓库 ' + o.to_warehouse_id) : '—') }}</b>
          </div>
        </div>

        <div class="itd-fields">
          <div class="itd-f">
            <span class="itd-lb">状态</span>
            <span class="tag" :class="tagOf(TRANSFER_STATUS, o.status)">{{ textOf(TRANSFER_STATUS, o.status) }}</span>
          </div>
          <div class="itd-f"><span class="itd-lb">单据日期</span><span>{{ (o.created_at || '').slice(0, 16) || '—' }}</span></div>
          <!-- 经办人 / 审核人：库里存的是用户 id 字符串，服务端已解析出人名；
               解析不到就退回「用户 #id」，不编造姓名。 -->
          <div class="itd-f"><span class="itd-lb">经办人</span><span>{{ personText(o.operator_name, o.operator_id) }}</span></div>
          <div class="itd-f"><span class="itd-lb">审核人</span><span>{{ personText(o.auditor_name, o.auditor_id) }}</span></div>
          <div class="itd-f"><span class="itd-lb">审核时间</span><span>{{ (o.audit_time || '').slice(0, 19) || '—' }}</span></div>
          <div v-if="Number(o.department_id) > 0" class="itd-f"><span class="itd-lb">部门</span><span>#{{ o.department_id }}</span></div>
          <div v-if="o.reject_reason" class="itd-f itd-f-grow"><span class="itd-lb">驳回原因</span><span class="itd-danger">{{ o.reject_reason }}</span></div>
          <div v-if="o.note" class="itd-f itd-f-grow"><span class="itd-lb">备注</span><span>{{ o.note }}</span></div>
        </div>
      </div>

      <div v-if="statusHint" class="card itd-hint">
        <Icon name="lightbulb" :size="16" /><span>{{ statusHint }}</span>
      </div>

      <!-- 审批进度：只在「审批中」且链非空时出现 —— 链为空时不编「第 1 / 0 关」 -->
      <div v-if="o.status === 'pending_approval' && approverHint" class="card itd-hint">
        <Icon name="lightbulb" :size="16" /><span>{{ approverHint }}</span>
      </div>

      <div class="card">
        <div class="itd-bar">
          <b>调拨商品明细</b>
          <span class="itd-note">共 {{ items.length }} 行</span>
        </div>
        <div v-if="!items.length" class="state-empty">这张调拨单没有明细。</div>
        <div v-else class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th class="seq-th"><span class="seq-num">#</span></th>
                <th>商品</th>
                <th>条形码</th>
                <th>单位</th>
                <th class="num">调拨数量</th>
                <th class="num">单位换算</th>
                <th class="num">折小单位数量</th>
                <th class="num">单价</th>
                <th class="num">金额</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(it, i) in items" :key="it.id">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>
                  {{ it.product_name || ('商品 ' + it.product_id) }}
                  <span v-if="it.spec" class="itd-spec">规格 {{ it.spec }}</span>
                </td>
                <!-- 条码取商品档案（明细表不存条码）。查不到就 —，不拼假条码。 -->
                <td class="itd-mono">{{ it.barcode || '—' }}</td>
                <td>{{ it.unit_label || '—' }}</td>
                <td class="num">{{ fmtQty(it.quantity) }}</td>
                <td class="num itd-nowrap">{{ it.conv_text || '—' }}</td>
                <td class="num">{{ it.base_qty === null || it.base_qty === undefined ? '—' : fmtQty(it.base_qty) }}</td>
                <!-- 🔴 金额诚实：调拨建单不记价（生产全 0）⇒ 服务端返回 null ⇒ 显示 —，
                     不渲染成 ¥0.00（那会让老板以为真的一分钱没花）。 -->
                <td class="num">{{ it.unit_price === null || it.unit_price === undefined ? '—' : ('¥' + fmtMoney(it.unit_price)) }}</td>
                <td class="num">{{ it.amount === null || it.amount === undefined ? '—' : ('¥' + fmtMoney(it.amount)) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td></td>
                <td class="ft-lb">合计</td>
                <td></td>
                <td></td>
                <td class="num">{{ fmtQty(totals.quantity) }}</td>
                <td></td>
                <td class="num">{{ totals.base_qty === null || totals.base_qty === undefined ? '—' : fmtQty(totals.base_qty) }}</td>
                <td></td>
                <td class="num">{{ totals.amount === null || totals.amount === undefined ? '—' : ('¥' + fmtMoney(totals.amount)) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div class="card itd-meta">
        <div class="itd-bar"><b>单据信息</b></div>
        <div class="itd-row"><span class="itd-lb">单据编号</span><span class="itd-mono">{{ o.order_no || ('#' + tid) }}</span></div>
        <div class="itd-row"><span class="itd-lb">创建时间</span><span>{{ (o.created_at || '').slice(0, 19) || '—' }}</span></div>
        <div class="itd-row"><span class="itd-lb">位置</span><span>第 {{ nb.position }} / {{ nb.total }} 张（全库）</span></div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 调拨单详情 —— 数据源：`GET /api/psi/transfer-orders/{id}`（纯只读派生，v996 / P2）。
 *
 * 🔴 路由用 `/inventory/transfer/detail/:id` 而**不是** `/inventory/transfer/:id`：
 *    同级已有 `transfer/new`（新建调拨单）。写 `transfer/:id` 会让 `transfer/new`
 *    被当成 `transfer/<id=new>` 吃掉（路由文件里原注释就警告过这条）。
 *
 * 🔴 与舟谱的**有意差异**（不是缺陷）：舟谱调拨详情有三页签（调拨单 / 出库单 / 入库单），
 *    我方调拨是「一次过账」直接调出仓减、调入仓加（`transfer_order_complete` 同一事务），
 *    **没有独立的出库单 / 入库单实体**。所以这里不做那两个页签 —— 造两个永远空的页签
 *    比不造更糟。同理不做「调出成本金额」：`transfer_orders` 没有成本列，
 *    明细 `unit_price/amount` 也从不写入（实测全 0）⇒ 一律显示 `—`。
 *
 * 🔴 状态动作与列表行内按钮**同一条后端**：审批 `approvalApi.submit/approve/reject`，
 *    过账 `psiApi.completeTransfer`。审批链解析来自 `./transferApproval.js`（唯一实现）。
 */
import Skeleton from '../../components/Skeleton.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import { psiApi } from '../../api/psi'
import { approvalApi } from '../../api/approvals'
import { canDo, toast, confirm, prompt, store } from '../../store'
import { TRANSFER_STATUS, textOf, tagOf, fmtMoney } from '../../constants/psiLabels'
import { printDocument } from '../../utils/printDoc.js'
import { canAct, currentNodeName, progressText, chainNames } from './transferApproval.js'

const route = useRoute()
const router = useRouter()

/* 🔴 tid 必须响应式：上一条/下一条是同路由换 params，组件复用 —— 常量会让地址变了内容没变
   （v994 `oid` / v995 `rid` 踩过同一个坑，这里第三次防）。 */
const tid = computed(() => Number(route.params.id))
const loading = ref(true)
const err = ref('')
const busy = ref(false)
const o = ref({})
const items = ref([])
const totals = ref({ lines: 0, quantity: 0, base_qty: null, amount: null })
const nb = ref({ has_prev: false, has_next: false, position: 0, total: 0 })
const navBusy = ref(false)
const navErr = ref('')

const canWrite = computed(() => canDo('inventory', 'update'))
const canApprove = computed(() => canAct(o.value, store.user.role))
const approverHint = computed(() => {
  const t = progressText(o.value)
  if (t) return t
  // 审批中但链为空：如实说"没有配审批链"，而不是编一个待审人。
  return '这张单在审批中，但没有配置审批链（无人可审，需管理员处理）。'
})

const statusHint = computed(() => {
  const s = o.value.status
  if (s === 'draft') return '这是草稿：库存还没动。提交审核并通过后才可过账，过账才真正移库。'
  if (s === 'approved') return '审批已通过（已审待执行）：点「过账」才会在调出仓减、调入仓加库存。'
  if (s === 'completed') return '这张调拨单已过账：调出仓已减库存、调入仓已加库存，不可撤销。'
  if (s === 'cancelled') return '这张调拨单已取消。'
  return ''
})

function personText (name, id) {
  if (name) return name
  const s = String(id || '').trim()
  return s ? ('用户 #' + s) : '—'
}

function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) }

function goNeighbor (dir) {
  const id = dir === 'prev' ? nb.value.prev_id : nb.value.next_id
  if (!id || navBusy.value) return
  navBusy.value = true
  router.push('/inventory/transfer/detail/' + id).catch(() => {}).finally(() => { navBusy.value = false })
}

async function load () {
  const id = tid.value
  if (!id) { err.value = '调拨单编号无效'; loading.value = false; return }
  loading.value = true
  err.value = ''
  let d
  try { d = await psiApi.getTransfer(id) }
  catch (e) { err.value = e.message || '调拨单读取失败'; loading.value = false; return }
  o.value = (d && d.order) || {}
  items.value = (d && d.items) || []
  totals.value = (d && d.totals) || { lines: 0, quantity: 0, base_qty: null, amount: null }
  nb.value = (d && d.neighbors) || { has_prev: false, has_next: false, position: 0, total: 0 }
  navErr.value = ''
  loading.value = false
}

/* 同路由换 params（上一条/下一条）靠 watch 重新取数；不能只 onMounted。 */
watch(tid, (nv, ov) => { if (nv && nv !== ov) load() })

async function doSubmit () {
  if (busy.value) return
  const names = chainNames(o.value)
  const txt = names.length ? '\n\n当前审批链：\n' + names.join('\n') : '\n\n（未配置审批链）'
  if (!await confirm(`提交调拨单 #${o.value.order_no || tid.value} 进入审批流程？${txt}`)) return
  busy.value = true
  try {
    const res = await approvalApi.submit('transfer', tid.value)
    if (res && res.error) throw new Error(res.error)
    toast('已提交审核', 'success')
    await load()
  } catch (e) { toast(e.message || '提交失败', 'error') } finally { busy.value = false }
}

async function doApprove () {
  if (busy.value) return
  const isFinal = (() => {
    const t = progressText(o.value)
    const m = /^第 (\d+) \/ (\d+) 关/.exec(t || '')
    return !!(m && Number(m[1]) >= Number(m[2]))
  })()
  if (!await confirm('通过这一关的审批？\n\n当前：' + (progressText(o.value) || '审批中') + '\n' +
    (isFinal ? '这是最后一关，通过即「已审待执行」，之后可过账。\n' : '通过后流转到下一关审批人。\n') + '确定吗？')) return
  busy.value = true
  try {
    const res = await approvalApi.approve('transfer', tid.value, '')
    if (res && res.error) throw new Error(res.error)
    toast(isFinal ? '终审通过：已审待执行' : '已通过，流转下一关', 'success')
    await load()
  } catch (e) { toast(e.message || '审批失败', 'error') } finally { busy.value = false }
}

async function doReject () {
  if (busy.value) return
  const reason = await prompt('驳回理由（退回草稿）：')
  if (reason === null) return
  busy.value = true
  try {
    const res = await approvalApi.reject('transfer', tid.value, reason || '无理由')
    if (res && res.error) throw new Error(res.error)
    toast('已驳回，退回草稿', 'success')
    await load()
  } catch (e) { toast(e.message || '驳回失败', 'error') } finally { busy.value = false }
}

async function doPost () {
  if (busy.value) return
  if (!await confirm(`确认过账调拨单 #${o.value.order_no || tid.value}？\n\n过账将立刻在调出仓减库存、调入仓加库存，同一事务，不可撤销。`)) return
  busy.value = true
  try {
    const r = await psiApi.completeTransfer(tid.value)
    if (r && r.error) throw new Error(r.error)
    toast('调拨单已过账', 'success')
    await load()
  } catch (e) {
    toast(e.message || '过账失败', 'error')
    await load()
  } finally { busy.value = false }
}

/* v1019：按模板出纸（原来 window.print() 打的是整张详情页）。 */
async function doPrint () {
  if (busy.value) return
  busy.value = true
  try {
    await printDocument('transfer', tid.value, { docNo: o.value.order_no || '' })
  } finally { busy.value = false }
}
function back () { router.push('/inventory/transfer') }
onMounted(load)
</script>

<style scoped>
.inv-page { display: block }
.itd-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center }
.itd-hd { display: flex; flex-direction: column; gap: var(--sp-3); margin-bottom: var(--sp-3) }
/* 双仓：调出 → 调入，是这个页面唯一必须一眼看懂的事 */
.itd-flow {
  display: flex; align-items: center; gap: var(--sp-4); flex-wrap: wrap;
  padding-bottom: var(--sp-3); border-bottom: 1px solid var(--border-subtle);
}
.itd-wh { display: flex; flex-direction: column; gap: var(--sp-1) }
.itd-wh b { font-size: var(--fs-lg) }
.itd-arrow { font-size: var(--fs-xl); color: var(--t3); line-height: var(--lh-none) }
.itd-fields { display: flex; gap: var(--sp-5); flex-wrap: wrap; align-items: baseline }
.itd-f { display: flex; flex-direction: column; gap: var(--sp-1) }
.itd-f-grow { flex: 1; min-width: 200px }
.itd-lb { font-size: var(--fs-sm); color: var(--t3) }
.itd-danger { color: var(--danger) }
.itd-note { font-size: var(--fs-sm); color: var(--t3) }
.itd-mono { font-variant-numeric: tabular-nums; font-family: var(--font-mono) }
.itd-nowrap { white-space: nowrap; font-variant-numeric: tabular-nums }
.itd-spec { display: block; margin-top: var(--sp-h2); font-size: var(--fs-xs); color: var(--t3) }
.itd-hint {
  display: flex; align-items: center; gap: var(--sp-h10); margin-bottom: var(--sp-3);
  border-left: 3px solid var(--p); font-size: var(--fs-base); color: var(--t1);
}
.itd-hint svg { color: var(--p-ink); flex: none }
.itd-bar { display: flex; align-items: baseline; gap: var(--sp-h10); margin-bottom: var(--sp-h10); flex-wrap: wrap }
.itd-meta { padding: var(--sp-3) var(--sp-4); margin-top: var(--sp-3) }
.itd-row { display: flex; gap: var(--sp-4); padding: var(--sp-h6) 0; border-bottom: 1px solid var(--border-subtle) }
.itd-row:last-child { border-bottom: none }
@media print { .itd-noprint { display: none } }
@media (max-width: 640px) { .itd-fields { gap: var(--sp-4) } }
</style>
