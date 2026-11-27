<template>
  <div class="inv-page ird">
    <div class="page-hd split ird-noprint">
      <div>
        <h1>销售退货单详情</h1>
        <span class="page-sub">
          {{ o.order_no || ('#' + rid) }}
          <span v-if="o.status" class="tag" :class="tagOf(SR_STATUS, o.status)">{{ textOf(SR_STATUS, o.status) }}</span>
          <!-- v999（P3）：退货单没有 pending_approval，草稿态 draft 即「待审核」（审核=过账，见 doApprove）。 -->
          <span v-if="isDraft" class="psi-stamp">待审核</span>
        </span>
      </div>
      <div class="ird-acts">
        <button class="btn btn-ghost btn-sm" @click="back" title="回到退货单列表">返回列表</button>
        <!-- v995：上一条 / 下一条（全库 id 倒序，不跟随列表筛选）。 -->
        <button class="btn btn-ghost btn-sm" :disabled="!nb.has_prev || navBusy" title="上一条（更近的一张退货单）" @click="goNeighbor('prev')">
          <Icon name="chevron-up" :size="14" />上一条
        </button>
        <button class="btn btn-ghost btn-sm" :disabled="!nb.has_next || navBusy" title="下一条（更早的一张退货单）" @click="goNeighbor('next')">
          <Icon name="chevron-down" :size="14" />下一条
        </button>
        <span v-if="navErr" class="ird-note">{{ navErr }}</span>
        <!-- 草稿态审核 = 过账（回增库存 + 冲减应收），与列表行内审核同端点。 -->
        <button v-if="canWrite && isDraft" class="btn btn-primary btn-sm" :disabled="busy" @click="doApprove">
          <Icon name="check" :size="14" />{{ busy ? '处理中…' : '审核' }}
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
      <div class="card ird-hd">
        <div class="ird-f"><span class="ird-lb">状态</span>
          <span class="tag" :class="tagOf(SR_STATUS, o.status)">{{ textOf(SR_STATUS, o.status) }}</span>
        </div>
        <div class="ird-f"><span class="ird-lb">客户</span><span>{{ o.customer_name || '—' }}</span></div>
        <div class="ird-f"><span class="ird-lb">退货仓库</span><span>{{ o.warehouse_name || (o.warehouse_id ? ('仓库 ' + o.warehouse_id) : '—') }}</span></div>
        <div class="ird-f"><span class="ird-lb">退货金额</span><b class="ird-amt">¥{{ fmtMoney(o.total_amount) }}</b></div>
        <div class="ird-f"><span class="ird-lb">单据类型</span><span>{{ orderTypeText(o.order_type) }}</span></div>
        <div v-if="o.quality_status" class="ird-f"><span class="ird-lb">质检</span><span>{{ o.quality_status }}</span></div>
        <div v-if="o.driver_id" class="ird-f"><span class="ird-lb">送货司机</span><span>{{ o.driver_id }}</span></div>
        <div class="ird-f"><span class="ird-lb">退货日期</span><span>{{ (o.order_date || '').slice(0, 10) || '—' }}</span></div>
        <!-- 独立退货单不挂原单 ⇒ src_order_no 为空串，显示 — 而不是编一个单号。 -->
        <div class="ird-f"><span class="ird-lb">原销售单</span><span>{{ o.src_order_no || '—' }}</span></div>
        <div v-if="o.reason" class="ird-f ird-f-grow"><span class="ird-lb">退货原因</span><span>{{ o.reason }}</span></div>
        <div v-if="o.reject_reason" class="ird-f ird-f-grow"><span class="ird-lb">驳回原因</span><span class="ird-danger">{{ o.reject_reason }}</span></div>
        <div v-if="o.note" class="ird-f ird-f-grow"><span class="ird-lb">备注</span><span>{{ o.note }}</span></div>
      </div>

      <div v-if="statusHint" class="card ird-hint">
        <Icon name="lightbulb" :size="16" /><span>{{ statusHint }}</span>
      </div>

      <div class="card">
        <div class="ird-bar">
          <b>退货商品明细</b>
          <span class="ird-note">共 {{ items.length }} 行</span>
        </div>
        <div v-if="!items.length" class="state-empty">这张退货单没有明细。</div>
        <div v-else class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th class="seq-th"><span class="seq-num">#</span></th>
                <th>商品</th>
                <th class="num">退货数量</th>
                <th class="num">订单数量(混合)</th>
                <th>单位</th>
                <th class="num">单价</th>
                <th class="num">金额</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(it, i) in items" :key="it.id">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>{{ it.product_name || ('商品 ' + it.product_id) }}</td>
                <td class="num">{{ fmtQty(it.quantity) }}</td>
                <td class="num ird-mixed">{{ it.conv_text || '—' }}</td>
                <td>{{ it.unit_label || '—' }}</td>
                <td class="num">
                  ¥{{ fmtMoney(it.unit_price) }}
                  <span v-if="Number(it.base_ratio) > 1 && Number(it.base_unit_price) > 0" class="ird-conv">
                    折 {{ fmtMoney(it.base_unit_price) }} 元/{{ it.base_unit || '小单位' }}
                  </span>
                </td>
                <td class="num">¥{{ fmtMoney(it.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card ird-meta">
        <div class="ird-credit-t"><b>单据信息</b></div>
        <div class="ird-row"><span class="ird-lb">创建人</span><span>{{ o.operator_id || o.handler || '—' }}</span></div>
        <div class="ird-row"><span class="ird-lb">审核人</span><span>{{ o.auditor_id || '—' }}</span></div>
        <div class="ird-row"><span class="ird-lb">审核时间</span><span>{{ (o.audit_time || '').slice(0, 19) || '—' }}</span></div>
        <div class="ird-row"><span class="ird-lb">位置</span><span>第 {{ nb.position }} / {{ nb.total }} 张（全库）</span></div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 销售退货单详情 —— 数据源：`GET /api/psi/sale-return-orders/{id}`（纯只读派生）。
   🔴 退单 id 与销售单 id 是**两套编号空间** ⇒ 独立路由 `/inventory/sale-return/:id`，
      不能复用 `/inventory/sale/:id`（会串到销售单）。
   🔴 审核按钮判据与后端 `sale_return_post` 逐字对齐：只接受 `status='draft'`。
      后端走乐观锁幂等，重复点报人话错误，不会回增两次库存。 */
import Skeleton from '../../components/Skeleton.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import { psiApi } from '../../api/psi'
import { canDo, toast, confirm } from '../../store'
import { SR_STATUS, ORDER_TYPE, textOf, tagOf, fmtMoney } from '../../constants/psiLabels'

const route = useRoute()
const router = useRouter()

/* 🔴 rid 必须响应式：上一条/下一条是同路由换 params，组件复用，
     常量会让地址变了、内容没变（v994 oid 踩过同一个坑）。 */
const rid = computed(() => Number(route.params.id))
const loading = ref(true)
const err = ref('')
const busy = ref(false)
const o = ref({})
const items = ref([])
const nb = ref({ has_prev: false, has_next: false, position: 0, total: 0 })
const navBusy = ref(false)
const navErr = ref('')

const canWrite = computed(() => canDo('inventory', 'update'))
const isDraft = computed(() => o.value.status === 'draft')
const statusHint = computed(() => {
  const s = o.value.status
  if (s === 'draft') return '这是草稿：还没有回增库存、也没有冲减应收。点「审核」后才正式过账。'
  if (s === 'confirmed') return '这张退货单已过账：库存已回增、应收已冲减。'
  if (s === 'cancelled') return '这张退货单已取消。'
  return ''
})

function goNeighbor (dir) {
  const id = dir === 'prev' ? nb.value.prev_id : nb.value.next_id
  if (!id || navBusy.value) return
  navBusy.value = true
  router.push('/inventory/sale-return/' + id).catch(() => {}).finally(() => { navBusy.value = false })
}

async function load () {
  loading.value = true
  err.value = ''
  const id = rid.value
  let d
  try { d = await psiApi.getSaleReturn(id) }
  catch (e) { err.value = e.message || '退货单读取失败'; loading.value = false; return }
  o.value = (d && d.order) || {}
  items.value = (d && d.items) || []
  if (d && d.neighbors) { nb.value = d.neighbors; navErr.value = '' }
  else { nb.value = { has_prev: false, has_next: false, position: 0, total: 0 }; navErr.value = '' }
  loading.value = false
}

watch(rid, (nv, ov) => { if (nv && nv !== ov) load() })

async function doApprove () {
  if (busy.value) return
  const ok = await confirm(
    '确认审核这张退货单？\n\n审核后会【回增库存】并【冲减这张退货单对应客户的应收】，单据变为「已确认」。\n重复审核不会再加一次库存。\n\n确定吗？'
  )
  if (!ok) return
  busy.value = true
  try {
    const r = await psiApi.approveSaleReturn(rid.value)
    if (r && r.error) throw new Error(r.error)
    toast('已审核：库存已回增、应收已冲减', 'success')
    await load()
  } catch (e) {
    toast(e.message || '审核失败', 'error')
    await load()
  } finally {
    busy.value = false
  }
}

function back () { router.push('/inventory/sale?kind=return') }
function orderTypeText (v) { return textOf(ORDER_TYPE, v, '未标注') }
function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) }
onMounted(load)
</script>

<style scoped>
.inv-page { display: block }
.ird-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap }
.ird-hd { display: flex; gap: var(--sp-5); flex-wrap: wrap; margin-bottom: var(--sp-3); align-items: baseline }
.ird-f { display: flex; flex-direction: column; gap: var(--sp-1) }
.ird-f-grow { flex: 1; min-width: 200px }
.ird-lb { font-size: var(--fs-sm); color: var(--t3) }
.ird-amt { font-size: var(--fs-lg); font-variant-numeric: tabular-nums }
.ird-danger { color: var(--danger) }
.ird-note { font-size: var(--fs-sm); color: var(--t3) }
.ird-conv { display: block; margin-top: var(--sp-h2); font-size: var(--fs-xs); color: var(--t3); white-space: nowrap }
.ird-mixed { white-space: nowrap; font-variant-numeric: tabular-nums }
.ird-hint {
  display: flex; align-items: center; gap: var(--sp-h10); margin-bottom: var(--sp-3);
  border-left: 3px solid var(--p); font-size: var(--fs-base); color: var(--t1);
}
.ird-hint svg { color: var(--p-ink); flex: none }
.ird-bar { display: flex; align-items: baseline; gap: var(--sp-h10); margin-bottom: var(--sp-h10); flex-wrap: wrap }
.ird-meta { padding: var(--sp-3) var(--sp-4); margin-top: var(--sp-3) }
.ird-credit-t { display: flex; align-items: baseline; gap: var(--sp-3); margin-bottom: var(--sp-h10) }
.ird-row { display: flex; gap: var(--sp-4); padding: var(--sp-h6) 0; border-bottom: 1px solid var(--border-subtle) }
.ird-row:last-child { border-bottom: none }
@media (max-width: 640px) { .ird-hd { gap: var(--sp-4) } }
</style>
