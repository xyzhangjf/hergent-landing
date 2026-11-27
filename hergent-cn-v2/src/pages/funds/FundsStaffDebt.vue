<template>
  <div class="page">
    <div class="page-hd split">
      <div><h1>员工欠款</h1><span class="page-sub">按人归集的借支未还金额（需借支台账支撑）</span></div>
      <div class="fsd-acts"><button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()"><Icon name="refresh" :size="14" />刷新</button></div>
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="err" class="state-error"><div class="se-ic"><Icon name="alert" :size="22" /></div><p>{{ err }}</p><button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button></div>

    <template v-else>
      <div class="card fsd-card">
        <!-- 🔴 v1012：后端 `supported=false` 时如实说明「为什么算不出」，不拿别的数冒充欠款 -->
        <div v-if="!rows.length" class="state-empty">{{ reason || '没有员工欠款。' }}</div>
        <div v-else class="table-wrap freeze-list">
          <table class="tbl">
            <thead><tr><th class="seq-th">序号</th><th>员工</th><th class="num">借款</th><th class="num">已还</th><th class="num">欠款</th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="r.staff">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>{{ r.staff }}</td>
                <td class="num">¥{{ fmtMoney(r.fee) }}</td>
                <td class="num val-ok">¥{{ fmtMoney(r.income) }}</td>
                <td class="num val-bad">¥{{ fmtMoney(r.debt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import Skeleton from '../../components/Skeleton.vue'
import { ref, onMounted } from 'vue'
import Icon from '../../components/Icon.vue'
import { fundsApi } from '../../api/funds'
import { fmtMoney } from '../../constants/psiLabels'

const loading = ref(true), err = ref(''), rows = ref([]), reason = ref('')
/* 🔴 v1012：本页**算不出真实欠款**，后端返回 `supported=false` + 原因。
   原实现按 `party_type='internal'` 筛（该列 8,649 行全为空串）+ 英文枚举比中文存值，
   一直是空表；就算改对，「内部费用净额」里最大一笔是老板提款 −196 万，
   那不是「借支未还」。显示假欠款比显示空表更糟 ⇒ 照实说明缺什么。 */
async function load() {
  loading.value = true; err.value = ''
  try {
    const d = await fundsApi.staffDebt()
    rows.value = Array.isArray(d.items) ? d.items : []
    reason.value = d.supported === false ? (d.reason || '') : ''
  } catch (e) { err.value = e.message || '加载失败' } finally { loading.value = false }
}
onMounted(load)
</script>

<style scoped>
.fsd-acts { display: flex; gap: var(--sp-2) }
.fsd-card { padding: 0; overflow: hidden }
</style>
