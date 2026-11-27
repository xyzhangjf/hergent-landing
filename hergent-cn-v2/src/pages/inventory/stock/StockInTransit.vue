<template>
  <div class="it">
    <div class="it-note">
      <Icon name="info" :size="14" />
      <span>「在途」= 单已经下出去、货还没到位。这里只列两类：<b>已审核但还没入库的采购单</b>，以及<b>还没过账的调拨单</b>。</span>
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" @click="load()">重试</button>
    </div>

    <div v-else-if="!rows.length" class="card">
      <div class="state-empty">
        <div class="se-ic"><Icon name="package" :size="22" /></div>
        <p>{{ hint || '当前没有在途单据。' }}</p>
      </div>
    </div>

    <template v-else>
      <div class="card it-tbl">
        <div class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>类型</th>
                <th>单号</th>
                <th>往来单位 / 路径</th>
                <th>日期</th>
                <th class="num">数量<em v-if="summary" class="th-sum">{{ fmtQty(summary.qty) }}</em></th>
                <th class="num">明细行</th>
                <th class="num">金额</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.doc_kind + '-' + r.id">
                <td>
                  <span class="tag" :class="r.doc_kind === 'purchase' ? 'is-buy' : 'is-move'">{{ r.doc_kind_label }}</span>
                </td>
                <td>
                  <a class="it-link" role="button" tabindex="0"
                     @click="openDoc(r)" @keydown.enter.prevent="openDoc(r)" @keydown.space.prevent="openDoc(r)">{{ r.order_no }}</a>
                </td>
                <td>{{ r.partner_name || r.route || '—' }}</td>
                <td>{{ r.date || '—' }}</td>
                <td class="num">{{ fmtQty(r.qty) }}</td>
                <td class="num">{{ r.line_count === null || r.line_count === undefined ? '—' : r.line_count }}</td>
                <!-- 🔴 调拨单没有金额概念（内部搬货不发生交易）⇒ 显示 `—`，
                     不能写 ¥0.00（那是"搬了但不要钱"，会被读成事实）。 -->
                <td class="num">{{ money(r) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb" colspan="4">合计</td>
                <td class="num">{{ summary ? fmtQty(summary.qty) : '—' }}</td>
                <td class="num">{{ summary ? summary.line_count : '—' }}</td>
                <!-- 🔴 没有任何采购在途单时，金额合计显示 `—` 而不是 ¥0.00：
                     调拨是内部搬货、根本没有金额，写 ¥0.00 等于说"搬了但不要钱"，
                     那是把「不适用」伪装成「是零」。 -->
                <td class="num">{{ summary && purchaseCount > 0 ? '¥' + fmtMoney(summary.amount) : '—' }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div class="it-pg">
          采购 {{ purchaseCount }} 张<template v-if="purchaseTotal > purchaseCount">（共 {{ purchaseTotal }}）</template>
          · 调拨 {{ transferCount }} 张<template v-if="transferTotal > transferCount">（共 {{ transferTotal }}）</template>
          <span v-if="truncated"> —— 这次只显示了其中一部分，请先到单据列表处理前面那几张</span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 出入库在途（v1010 / P1-3 页签「出入库在途」）—— 数据源 `GET /api/psi/stock/in-transit`。
   🔴 为什么不用 `inventory_balance.in_transit_qty` 或 `wh_outbound_orders`：
      生产实测两者都是 **0 行且没有写入路径**（没有任何代码往里写）。拿它们做在途
      等于做一个永远空的页签，用户点进来只会以为功能坏了。
      本页改用**真实存在**的单据口径 —— 已确认未入库的采购单 + 未过账的调拨单，
      每一行都能点进详情页。
   🔴 调拨单金额显示 `—`：内部搬货不发生交易，没有金额，写 ¥0.00 是把「不适用」说成「是零」。 */
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import Skeleton from '../../../components/Skeleton.vue'
import Icon from '../../../components/Icon.vue'
import { psiApi } from '../../../api/psi'
import { fmtMoney } from '../../../constants/psiLabels'

const router = useRouter()
const loading = ref(true)
const err = ref('')
const rows = ref([])
const hint = ref('')
const purchaseCount = ref(0)
const transferCount = ref(0)
/* 库里真实总数（可能是「显示 M 张 / 共 N 张」的关系），与返回行数分开 */
const purchaseTotal = ref(0)
const transferTotal = ref(0)
/* 🔴 合计读**服务端** `summary`，不在前端对 rows 求和：
   后端两个查询各带 `LIMIT 200`，一旦被撑满，前端求和只加到前 200 张，
   而界面照样写着「合计」—— 那是本仓反复修过的同一形态。 */
const summary = ref(null)
const truncated = ref(false)

async function load () {
  loading.value = true
  err.value = ''
  try {
    const d = await psiApi.stockInTransit()
    rows.value = d.rows || []
    hint.value = d.hint || ''
    summary.value = d.summary || null
    truncated.value = !!d.truncated
    purchaseCount.value = Number(d.purchase_count || 0)
    transferCount.value = Number(d.transfer_count || 0)
    purchaseTotal.value = Number(d.purchase_total || 0)
    transferTotal.value = Number(d.transfer_total || 0)
  } catch (e) {
    err.value = e.message || '在途读取失败'
  } finally {
    loading.value = false
  }
}

function money (r) {
  if (r.doc_kind !== 'purchase') return '—'
  const v = r.total_amount
  if (v === null || v === undefined || v === '') return '—'
  return '¥' + fmtMoney(v)
}

function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) }

/* 点单号直达详情：采购走 `/inventory/purchase/detail/:id`，调拨走 `/inventory/transfer/detail/:id`
   （调拨那条路由的名字是本项目踩过的坑：不能写成 `transfer/:id`）。 */
function openDoc (r) {
  if (r.doc_kind === 'purchase') router.push('/inventory/purchase/detail/' + r.id)
  else router.push('/inventory/transfer/detail/' + r.id)
}

onMounted(load)
</script>

<style scoped>
.it-note {
  display: flex; align-items: flex-start; gap: var(--sp-1);
  padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3);
  background: var(--bg2); border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm); font-size: var(--fs-sm); color: var(--t2);
  line-height: var(--lh-loose);
}
.it-note :deep(svg) { flex-shrink: 0; margin-top: var(--sp-h2); color: var(--t3); }
.it-note b { color: var(--t1); font-weight: 500; }
.it-link { color: var(--p-ink); cursor: pointer; text-decoration: none; border-bottom: 1px dashed currentColor; }
.it-link:hover { opacity: .8; }
.it :deep(.tag.is-buy) { background: rgba(var(--p-rgb), .12); color: var(--p-ink); }
.it :deep(.tag.is-move) { background: var(--bg2); color: var(--t2); }
.it-pg { padding-top: var(--sp-3); font-size: var(--fs-sm); color: var(--t3); text-align: right; }
</style>
