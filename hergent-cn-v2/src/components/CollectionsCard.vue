<template>
  <div class="card cr-panel">
    <div class="panel-hd">
      <b>客户回款</b>
      <span class="badge badge-blue">旧回款记录只读</span>
      <span class="cr-hd-acts">
        <button class="btn btn-ghost" :disabled="loading" @click="load">刷新</button>
        <button class="btn btn-primary" @click="goReceipt()">新建收款单</button>
      </span>
    </div>

    <div v-if="loading && !loaded" class="cr-skel">
      <div class="skel-line" style="width:50%"></div>
      <div class="skel-line" style="width:70%;margin-top:var(--sp-2)"></div>
    </div>

    <!-- 没有任何未清应收时的空态：要解释**为什么**空，而不是只显示 0。
         「应收全清了」与「从来没录过应收」在数字上都是 0，但对老板的意义完全不同。 -->
    <div v-else-if="!items.length" class="cr-empty">
      <p v-if="aging.total_customers === 0">当前没有未清的客户应收。</p>
      <p>客户欠款来自「应收期初建账」或对账结果。请在新收款单中手工选择欠款；审核后更新应收，完成交款后更新账户。</p>
    </div>

    <template v-else>
      <div class="cr-kpis">
        <div class="cr-kpi">
          <span class="num">{{ money(aging.total_open) }}</span><span class="lbl">未收回合计（元）</span>
        </div>
        <div class="cr-kpi">
          <span class="num ok">{{ money(aging.this_month_received) }}</span><span class="lbl">本月已登记回款（元）</span>
        </div>
        <div class="cr-kpi">
          <span class="num" :class="{ warn: overdueTotal > 0 }">{{ money(overdueTotal) }}</span><span class="lbl">其中已逾期（元）</span>
        </div>
        <div class="cr-kpi">
          <span class="num">{{ items.length }}</span><span class="lbl">有欠款的客户（户）</span>
        </div>
      </div>

      <!-- 账龄分布。分桶口径与后端 aging_summary 一致（未到期 / 1-30 / 31-60 / 61-90 / 90+） -->
      <div class="cr-aging">
        <div v-for="b in buckets" :key="b.k" class="cr-ab" :class="b.cls">
          <span class="cr-ab-l">{{ b.label }}</span>
          <span class="cr-ab-v">{{ money(b.v) }}</span>
        </div>
      </div>

      <!-- D-3：旧 FIFO 表单与物理撤回已移除；统一进入新收款页。 -->
      <div class="cr-tables">
        <div class="cr-col">
          <div class="cr-col-h">欠款最多的客户</div>
          <div class="table-wrap">
            <table class="tbl">
              <thead><tr><th>客户</th><th class="num">未收回（元）</th><th class="num">逾期天数</th><th></th></tr></thead>
              <tbody>
                <tr v-for="it in items.slice(0, 8)" :key="it.contact_id">
                  <td>{{ it.contact_name }}</td>
                  <td class="num">{{ money(it.open_amount) }}</td>
                  <td class="num" :class="{ warn: it.max_overdue_days > 30 }">
                    {{ it.max_overdue_days > 0 ? it.max_overdue_days : '—' }}
                  </td>
                  <td class="num">
                    <button class="btn btn-ghost btn-sm" @click="goReceipt(it.contact_id)">去收款</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="cr-col">
          <div class="cr-col-h">旧回款记录（只读）</div>
          <div v-if="!payments.length" class="cr-none">没有旧流程回款记录；新收款请进入收款单查看。</div>
          <div class="table-wrap" v-else>
            <table class="tbl">
              <thead><tr><th>日期</th><th>客户</th><th class="num">金额（元）</th></tr></thead>
              <tbody>
                <tr v-for="p in payments.slice(0, 8)" :key="p.id">
                  <td>{{ (p.paid_at || '').slice(0, 10) }}</td>
                  <td>{{ p.contact_name }}</td>
                  <td class="num">{{ money(p.amount) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { collectionsApi } from '../api/modules'

const router = useRouter()

/* D-3：保留账龄与旧回款只读视图；写操作统一跳转到收款闭环，避免 FIFO 双写。 */
const loading = ref(false)
const loaded = ref(false)
const aging = ref({})
const items = ref([])
const payments = ref([])

function money(v) {
  const n = Number(v || 0)
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const overdueTotal = computed(() => {
  const b = (aging.value && aging.value.buckets) || {}
  return (b.d1_30 || 0) + (b.d31_60 || 0) + (b.d61_90 || 0) + (b.d90p || 0)
})

const buckets = computed(() => {
  const b = (aging.value && aging.value.buckets) || {}
  return [
    { k: 'not_due', label: '未到期', v: b.not_due || 0, cls: '' },
    { k: 'd1_30', label: '逾期 1-30 天', v: b.d1_30 || 0, cls: 'warn' },
    { k: 'd31_60', label: '逾期 31-60 天', v: b.d31_60 || 0, cls: 'warn' },
    { k: 'd61_90', label: '逾期 61-90 天', v: b.d61_90 || 0, cls: 'bad' },
    { k: 'd90p', label: '逾期 90 天以上', v: b.d90p || 0, cls: 'bad' },
  ]
})

async function load() {
  loading.value = true
  try {
    const d = await collectionsApi.aging()
    aging.value = d || {}
    items.value = (d && d.items) || []
    const p = await collectionsApi.payments(0, 10)
    payments.value = (p && p.items) || []
    loaded.value = true
  } catch (e) {
    // 静默降级到空态（不弹错）—— 这一页还有别的卡片，一个接口挂了不该打断整页。
    aging.value = {}
    items.value = []
    payments.value = []
    if (e && e.message) console.warn('客户回款加载失败：', e.message)
  } finally {
    loading.value = false
  }
}

function goReceipt(contactId = 0) {
  router.push({
    path: '/funds/receipt/new',
    query: contactId ? { customer_id: String(Number(contactId)) } : {},
  })
}

onMounted(load)
</script>

<style scoped>
.cr-panel{grid-column:1/-1}
.cr-hd-acts{margin-left:auto;display:flex;gap:var(--sp-2)}
.cr-skel{padding:var(--sp-2) 0}
.cr-empty{font-size:var(--fs-base);color:var(--t2);line-height:var(--lh-loose)}
.cr-empty p{margin:var(--sp-1) 0}
.cr-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:var(--sp-h10);margin-bottom:var(--sp-3)}
.cr-kpi{background:var(--bg2);border-radius:var(--radius-md);padding:var(--sp-h10) var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-h2)}
.cr-kpi .num{font-size:var(--fs-xl);font-weight:600;font-variant-numeric:tabular-nums}
.cr-kpi .num.ok{color:var(--ok-green)}
.cr-kpi .num.warn{color:var(--war)}
.cr-kpi .lbl{font-size:var(--fs-sm);color:var(--t2)}
.cr-aging{display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-bottom:var(--sp-4)}
.cr-ab{display:flex;flex-direction:column;gap:var(--sp-h2);padding:7px var(--sp-3);border-radius:var(--radius-sm);background:var(--bg2);min-width:110px}
.cr-ab-l{font-size:var(--fs-sm);color:var(--t2)}
.cr-ab-v{font-size:var(--fs-md);font-weight:600;font-variant-numeric:tabular-nums}
.cr-ab.warn .cr-ab-v{color:var(--war)}
.cr-ab.bad .cr-ab-v{color:var(--err-red)}
.cr-form{display:grid;grid-template-columns:repeat(4,1fr);gap:var(--sp-h10);padding:var(--sp-4);border:1px solid var(--border-subtle);border-radius:var(--radius-md);background:var(--bg2);margin-bottom:var(--sp-3)}
.cr-fld{display:flex;flex-direction:column;gap:5px;font-size:var(--fs-sm);color:var(--t2)}
.cr-fld .input{height:32px;font-size:var(--fs-base)}
.cr-fld .req{color:var(--war);font-style:normal}
.cr-fld-wide{grid-column:1/-1}
.cr-form-ft{grid-column:1/-1;display:flex;align-items:center;gap:var(--sp-h10);justify-content:flex-end}
.cr-form-ft .cr-tip{margin-right:auto;font-size:var(--fs-sm);color:var(--t3)}
.cr-res{padding:var(--sp-h10) var(--sp-4);border-radius:var(--radius-sm);font-size:var(--fs-base);background:rgba(var(--suc-rgb),.1);color:var(--suc);margin-bottom:var(--sp-3);display:flex;flex-direction:column;gap:3px}
.cr-res.warn{background:rgba(var(--war-rgb),.12);color:var(--war)}
.cr-res i,.cr-res-i{font-size:var(--fs-sm);color:var(--t2)}
.cr-res-warn{font-size:var(--fs-sm);color:var(--war)}
.cr-tables{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-4)}
/* v770：两张表并排时（901~1200px 之间，@media 断点 900px 才转单列）操作列被压到 45px，
   「收款」两字放不下就上下叠两行。按钮文字属短文案，不许竖排 —— 只作用于本卡片，
   不动全局 .btn（全站按钮文案长短不一，全局 nowrap 会让长文案按钮撑破窄屏）。 */
.cr-tables .btn{white-space:nowrap}
.cr-col-h{font-size:var(--fs-sm);font-weight:500;color:var(--t2);margin-bottom:var(--sp-h6)}
.cr-none{font-size:var(--fs-sm);color:var(--t3);padding:var(--sp-2) 0}
.tbl .num{text-align:right;font-variant-numeric:tabular-nums}
.tbl .num.warn{color:var(--war)}
@media (max-width:900px){
  .cr-kpis{grid-template-columns:repeat(2,1fr)}
  .cr-form{grid-template-columns:1fr}
  .cr-tables{grid-template-columns:1fr}
}
</style>
