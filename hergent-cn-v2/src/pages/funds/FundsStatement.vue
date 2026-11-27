<template>
  <div class="page">
    <div class="page-hd split">
      <div><h1>{{ title }}</h1><span class="page-sub">{{ sub }}</span></div>
      <div class="fs-acts"><button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()"><Icon name="refresh" :size="14" />刷新</button></div>
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="err" class="state-error"><div class="se-ic"><Icon name="alert" :size="22" /></div><p>{{ err }}</p><button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button></div>

    <template v-else>
      <div class="card fs-filter">
        <div class="fs-frow">
          <label>日期从<input type="date" v-model="f.date_from" class="input"></label>
          <label>日期到<input type="date" v-model="f.date_to" class="input"></label>
          <button class="btn btn-ghost btn-sm" @click="load()"><Icon name="search" :size="14" />查询</button>
        </div>
      </div>
      <div class="card fs-card">
        <div v-if="!rows.length" class="state-empty">暂无对账数据。对账单由「收款单 / 预收款单 / 付款单 / 预付款单」等已过账资金单据归集而来，先建单并过账。</div>
        <div v-else class="table-wrap freeze-list">
          <table class="tbl">
            <thead><tr><th class="seq-th">序号</th><th>{{ partyLabel }}名称</th><th class="num">单据数</th><th class="num">收款</th><th class="num">付款</th><th class="num">净额</th><th class="fd-op">明细</th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="r.party_id || r.party_name" :class="{ 'fs-open': openRow === i }" @click="toggle(i)">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>{{ r.party_name }}</td>
                <td class="num">{{ r.doc_count }}</td>
                <td class="num val-ok">¥{{ fmtMoney(r.receivable) }}</td>
                <td class="num val-bad">¥{{ fmtMoney(r.payable) }}</td>
                <td class="num" :class="r.balance >= 0 ? 'val-ok' : 'val-bad'">¥{{ fmtMoney(r.balance) }}</td>
                <td class="fd-op"><Icon :name="openRow === i ? 'chevron-down' : 'chevron-right'" :size="14" /></td>
              </tr>
              <tr v-if="openRow === i && rows[openRow]" class="fs-detail">
                <td colspan="7">
                  <div class="table-wrap">
                    <table class="tbl">
                      <thead><tr><th>单号</th><th>日期</th><th>类型</th><th class="num">金额</th><th>状态</th></tr></thead>
                      <tbody>
                        <tr v-for="d in rows[openRow].docs" :key="d.id">
                          <td>{{ d.doc_no }}</td><td>{{ d.bill_date }}</td><td>{{ fundDocLabel(d.doc_type) }}</td>
                          <td class="num">¥{{ fmtMoney(d.amount) }}</td><td><span class="tag" :class="fundStatusTag(d.status)">{{ fundStatusText(d.status) }}</span></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb">合计</td>
                <td>{{ cntText }}</td>
                <td class="num">{{ ftText('doc_count') }}</td>
                <td class="num">{{ ftText('receivable') }}</td>
                <td class="num">{{ ftText('payable') }}</td>
                <td class="num">{{ ftText('balance') }}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import Skeleton from '../../components/Skeleton.vue'
import { ref, reactive, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import Icon from '../../components/Icon.vue'
import { fundsApi } from '../../api/funds'
import { fmtMoney } from '../../constants/psiLabels'
import { fundDocLabel, fundStatusText, fundStatusTag } from '../../constants/fundLabels'

const route = useRoute()
const partyType = computed(() => route.meta.partyType || 'customer')
const partyLabel = computed(() => (partyType.value === 'supplier' ? '供应商' : '客户'))
/* 🔴 标题可被路由 `meta.title` 覆盖（如「供应商对账明细」复用本引擎、显示不同名）。
   缺省按对方类型给默认名，保证「客户对账单 / 供应商对账单」两入口正确。 */
const title = computed(() => route.meta.title || (partyType.value === 'supplier' ? '供应商对账单' : '客户对账单'))
const sub = computed(() => `按${partyLabel.value}归集的实收 / 实付与净额（已过账资金单据）`)

const loading = ref(true), err = ref(''), rows = ref([]), openRow = ref(-1)
const f = reactive({ date_from: '', date_to: '' })
/* 🔴 v1012：合计改读服务端 `summary`（同一 WHERE 的全量）。
   此前是前端对本页可见行求和，标签却写「本页合计」—— 客户对账单有 436 个对方，
   一旦分页/限量，合计就只覆盖一页。取不到就显示 `—`，不显示 0。 */
const summary = ref({})
const cntText = computed(() => {
  const n = Number(summary.value.party_count || 0)
  if (!n) return ''
  return `共 ${n.toLocaleString('zh-CN')} 个${partyLabel.value}`
})
function ftText(key) {
  const v = summary.value[key]
  if (v === undefined || v === null) return '—'
  const n = Number(v)
  if (!isFinite(n)) return '—'
  return key === 'doc_count' ? n.toLocaleString('zh-CN') : '¥' + fmtMoney(n)
}
function toggle(i) { openRow.value = openRow.value === i ? -1 : i }
async function load() {
  loading.value = true; err.value = ''
  try {
    const d = partyType.value === 'supplier'
      ? await fundsApi.supplierStatement({ ...f })
      : await fundsApi.customerStatement({ ...f })
    rows.value = Array.isArray(d.items) ? d.items : []
    summary.value = d.summary || {}
  } catch (e) { err.value = e.message || '加载失败' } finally { loading.value = false }
}
onMounted(load)
</script>

<style scoped>
.fs-acts { display: flex; gap: var(--sp-2) }
.fs-filter { margin: var(--sp-4) 0 }
.fs-frow { display: flex; gap: var(--sp-3); flex-wrap: wrap; align-items: flex-end }
.fs-frow > label { display: flex; flex-direction: column; gap: var(--sp-1); font-size:var(--fs-sm); color: var(--t2) }
.fs-card { padding: 0; overflow: hidden }
.fs-detail td { background: var(--bg2); padding: var(--sp-h10) var(--sp-4) }
</style>
