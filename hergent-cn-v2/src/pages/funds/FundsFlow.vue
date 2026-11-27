<template>
  <div class="page">
    <div class="page-hd split">
      <div><h1>资金流水账</h1><span class="page-sub">所有已过账资金单据的流水记录（收正付负）</span></div>
      <div class="ff-acts"><button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()"><Icon name="refresh" :size="14" />刷新</button></div>
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="err" class="state-error"><div class="se-ic"><Icon name="alert" :size="22" /></div><p>{{ err }}</p><button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button></div>

    <template v-else>
      <div class="card ff-filter">
        <div class="ff-frow">
          <label>账户
            <select v-model="f.account" class="input"><option value="">全部</option><option v-for="a in accounts" :key="a.id" :value="a.name">{{ a.name }}</option></select>
          </label>
          <label>日期从<input type="date" v-model="f.date_from" class="input"></label>
          <label>日期到<input type="date" v-model="f.date_to" class="input"></label>
          <button class="btn btn-ghost btn-sm" @click="load()"><Icon name="search" :size="14" />查询</button>
        </div>
      </div>
      <div class="card ff-card">
        <div v-if="!rows.length" class="state-empty">暂无资金流水。</div>
        <div v-else class="table-wrap freeze-list">
          <table class="tbl">
            <thead><tr><th class="seq-th">序号</th><th>日期</th><th>单据号</th><th>类型</th><th>对方</th><th>账户</th><th class="num">发生额</th><th class="num">余额</th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="r.id">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>{{ r.bill_date }}</td><td>{{ r.doc_no }}</td><td>{{ fundDocLabel(r.doc_type) }}</td>
                <td>{{ r.party_name || '—' }}</td><td>{{ r.account }}</td>
                <td class="num" :class="r.amount >= 0 ? 'val-ok' : 'val-bad'">{{ r.amount >= 0 ? '+' : '' }}{{ fmtMoney(r.amount) }}</td>
                <td class="num">¥{{ fmtMoney(r.balance_after) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb">合计</td>
                <td></td><td></td><td></td><td></td><td></td>
                <td class="num">{{ amtText }}</td>
                <!-- 条数说明：列表 limit=200，不写出来就是在骗人（对齐舟谱「表尾单行：总计 + 共N条」） -->
                <td class="ff-foot-cnt">{{ cntText }}</td>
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
import Icon from '../../components/Icon.vue'
import { fundsApi } from '../../api/funds'
import { fmtMoney } from '../../constants/psiLabels'
import { fundDocLabel } from '../../constants/fundLabels'

const loading = ref(true), err = ref(''), rows = ref([]), accounts = ref([])
const f = reactive({ account: '', date_from: '', date_to: '' })
/* v1011：合计改读服务端 `summary`（全量），**删掉前端对当前页求和**。
   🔴 为什么必须删（实测依据）：后端 `/api/funds/flow` 的 `limit` 默认 **200**，
      而真实租户账上有 **8,649** 条流水。v512 那个「本页合计」只累加了前 200 行，
      数字本身没算错、但页面**从头到尾没说还有 8,600 多条没显示** ——
      这正是 v992 P0-1 在采购/销售/调拨三页修过的同一个病（当时只修了那三页）。
   🔴 余额列是滚动余额（`balance_after`），**绝不合计** —— 加起来没有业务含义，
      与 v511 资金台账同口径。
   🔴 代数和：收正付负；合计为正 = 净流入，为负 = 净流出。 */
const summary = ref({})
const shownCount = computed(() => rows.value.length)
/* 合计金额：**取不到就显示 `—`，不显示 0**（v1007 同一条纪律：`fmtMoney(undefined)`
   会吐出「+0.00」这个假数，把"还没拿到"伪装成"确实是 0"）。后端未升级时这里会显示 `—`。 */
const amtText = computed(() => {
  const v = summary.value.amount
  if (v === undefined || v === null) return '—'
  const n = Number(v)
  if (!isFinite(n)) return '—'
  return (n >= 0 ? '+' : '') + fmtMoney(n)
})
/* 「共 N 条」必须说清"显示了多少"。只在真的被 limit 截断时才写括号那半句 ——
   总数 ≤ 显示数时加一句「（显示最近 N 条）」纯属噪音。 */
const cntText = computed(() => {
  const total = Number(summary.value.count || 0)
  if (!total) return ''
  const shown = shownCount.value
  const t = total.toLocaleString('zh-CN')
  return shown < total ? `共 ${t} 条（显示最近 ${shown} 条）` : `共 ${t} 条`
})
async function load() {
  loading.value = true; err.value = ''
  try {
    const [fl, al] = await Promise.all([fundsApi.flow({ ...f }), fundsApi.accounts()])
    rows.value = Array.isArray(fl.items) ? fl.items : []
    summary.value = fl.summary || {}
    accounts.value = Array.isArray(al.items) ? al.items : []
  } catch (e) { err.value = e.message || '加载失败' } finally { loading.value = false }
}
onMounted(load)
</script>

<style scoped>
.ff-acts { display: flex; gap: var(--sp-2) }
.ff-filter { margin: var(--sp-4) 0 }
.ff-frow { display: flex; gap: var(--sp-3); flex-wrap: wrap; align-items: flex-end }
.ff-frow > label { display: flex; flex-direction: column; gap: var(--sp-1); font-size:var(--fs-sm); color: var(--t2) }
.ff-card { padding: 0; overflow: hidden }
/* 表尾条数说明：紧贴合计格右侧，小字灰——它是注脚不是数值，别跟金额抢注意力。 */
.ff-foot-cnt { font-size:var(--fs-xs); color: var(--t3); white-space: nowrap }
</style>
