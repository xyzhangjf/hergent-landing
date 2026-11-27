<script setup>
/* 客户档案 · 信用管控查看入口（S1.3，阶段四）
   ==========================================================================
   舟谱「信用管控方案」在我们系统里的现实：
     · 信用额度 credit_limit / 账期 credit_days / 结算方式 settlement_method
       三个字段已有（v980 起非 boss 改动走审批闸）；
     · 「拦截 / 警告 / 放行」超额策略是**新字段新表**，而当前 702 客户 100% 现结、
       额度全 0 ⇒ 做了也没流量 ⇒ 本轮**只做查看入口**，策略配置等真有赊销客户再说。
   数据取自 /api/contacts（列表接口 SELECT c.* 已含三字段 + ar_balance 应收余额）。
   🔴 ar_balance（应收余额）是"客户已经欠多少"，可作**已用额度**的近似，但它不等于
      严格意义的"占用授信额度"（赊销单未到期部分才算占用）——文案如实写「应收余额」，
      不冒充精确授信占用，避免对账时口径打架。
*/
import { ref, computed, watch } from 'vue'
import Modal from '../Modal.vue'
import Skeleton from '../Skeleton.vue'
import { api } from '../../api/client'
import { toast } from '../../store'

const props = defineProps({ show: { type: Boolean, default: false } })
const emit = defineEmits(['close'])

const loading = ref(false)
const items = ref([])
const keyword = ref('')
const errMsg = ref('')
const onlyCredit = ref(false)   // 只看有信用政策的客户（额度>0 或 账期>0）

const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return items.value.filter(c => {
    if (onlyCredit.value && !(Number(c.credit_limit) > 0 || Number(c.credit_days) > 0)) return false
    if (!q) return true
    return String(c.name || '').toLowerCase().includes(q) || String(c.code || '').toLowerCase().includes(q)
  })
})
const creditCount = computed(() => items.value.filter(c => Number(c.credit_limit) > 0 || Number(c.credit_days) > 0).length)

function money (n) {
  const v = Number(n || 0)
  return '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function quotaText (c) {
  const lim = Number(c.credit_limit) > 0 ? money(c.credit_limit) : '不限'
  const days = Number(c.credit_days) > 0 ? Number(c.credit_days) + ' 天' : '现结'
  return lim + ' · ' + days
}

async function load () {
  loading.value = true
  errMsg.value = ''
  try {
    const d = await api('/api/contacts?type=customer&include_inactive=1&limit=5000')
    items.value = (d && d.items) || []
  } catch (e) {
    errMsg.value = e.message || '取不到客户信用数据'
    items.value = []
  } finally { loading.value = false }
}

watch(() => props.show, v => { if (v) load() })
</script>

<template>
  <Modal :show="show" :width="820" title="客户档案 · 信用管控" @close="emit('close')">
    <div class="cv-lead">
      这里汇总每个客户的<b>信用额度 / 账期 / 结算方式</b>和<b>应收余额</b>。额度与账期改动需老板审批（见「待审批」）；
      当前 {{ items.length }} 个客户里有 {{ creditCount }} 个设了信用政策，其余为现结。
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="errMsg" class="cv-err">{{ errMsg }}</div>
    <template v-else>
      <div class="cv-filters">
        <input v-model="keyword" class="input cv-kw" aria-label="搜索客户" placeholder="客户名称 / 编码">
        <label class="cv-chk"><input type="checkbox" v-model="onlyCredit"> 只看设了信用政策的客户</label>
      </div>
      <div v-if="!filtered.length" class="cv-empty">没有匹配的客户。</div>
      <table v-else class="tbl cv-tbl">
        <thead><tr>
          <th>客户</th><th>信用政策（额度 · 账期）</th><th>结算方式</th><th class="num">应收余额</th>
        </tr></thead>
        <tbody>
          <tr v-for="c in filtered" :key="c.id">
            <td class="cv-name">{{ c.name || ('#' + c.id) }}</td>
            <td class="cv-quota">{{ quotaText(c) }}</td>
            <td>{{ c.settlement_method || '—' }}</td>
            <td class="num" :class="{ 'cv-ar': Number(c.ar_balance) > 0 }">{{ Number(c.ar_balance) > 0 ? money(c.ar_balance) : '—' }}</td>
          </tr>
        </tbody>
      </table>
      <div class="cv-note">说明：「应收余额」是客户当前欠款合计，供核对授信时参考；超额拦截策略暂未启用（当前无赊销流量）。</div>
    </template>

    <template #footer>
      <button class="btn btn-ghost" @click="emit('close')">关闭</button>
    </template>
  </Modal>
</template>

<style scoped>
.cv-lead{margin:0 0 var(--sp-3);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.cv-lead b{color:var(--t1)}
.cv-filters{display:flex;gap:var(--sp-3);align-items:center;margin-bottom:var(--sp-3);flex-wrap:wrap}
.cv-kw{flex:1 1 220px;min-width:160px}
.cv-chk{display:flex;align-items:center;gap:var(--sp-2);color:var(--t2);font-size:var(--fs-sm);cursor:pointer}
.cv-tbl{width:100%}
.cv-name{font-weight:600;color:var(--t1)}
.cv-quota{color:var(--t2)}
.cv-ar{color:var(--war);font-weight:600}
.cv-empty{padding:var(--sp-6) 0;text-align:center;color:var(--t3);font-size:var(--fs-sm)}
.cv-err{padding:var(--sp-4);color:var(--danger-txt);font-size:var(--fs-sm)}
.cv-note{margin-top:var(--sp-3);color:var(--t3);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
</style>
