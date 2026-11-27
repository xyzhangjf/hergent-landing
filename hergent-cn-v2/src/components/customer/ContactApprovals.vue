<script setup>
/* 客户档案 · 敏感字段变更审批面板（v980，阶段四）
   ==========================================================================
   谁提的、改了哪一格、从什么改成什么、什么时候提的，一屏看完再决定通过/驳回。

   🔴 这一屏存在的理由不是"审批流程要好看"，而是**待审期间库里的值还是旧的**
      （见 `routers/contact_approval.py` 模块头 ①）。业务员以为额度已经改了，
      老板以为额度还没给 —— 两边都得有个地方把这件事说清楚，否则月底对账才发现。

   🔴 不按前端角色判断"能不能批"：进门先问后端 `/count` 的 `can_approve`
      （与 `_admin` 同一个判据）。前端自己判角色会在权限调整后与后端分叉。
*/
import { ref, watch } from 'vue'
import Modal from '../Modal.vue'
import Skeleton from '../Skeleton.vue'
import { api } from '../../api/client'
import { toast } from '../../store'

const props = defineProps({
  show: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'changed'])

const loading = ref(false)
const items = ref([])
const busy = ref(0)          // 正在处理的请求 id（防连点；0 = 空闲）
const errMsg = ref('')

/* 值的中文单位：金额加「元」、账期加「天」。
   🔴 不加单位的话「0 → 5000」在审批台上读不出是五千块还是五千天。 */
const UNIT = { credit_limit: ' 元', credit_days: ' 天', settlement_method: '' }

function fmt (it, v) {
  const s = String(v ?? '').trim()
  if (s === '') return '未设置'
  return s + (UNIT[it.field_name] || '')
}

async function load () {
  loading.value = true
  errMsg.value = ''
  try {
    const r = await api('/api/contact-approvals?status=pending')
    items.value = (r && r.items) || []
  } catch (e) {
    errMsg.value = e.message || '取不到待审批列表'
    items.value = []
  } finally {
    loading.value = false
  }
}

async function approve (it) {
  if (busy.value) return
  busy.value = it.id
  try {
    await api('/api/contact-approvals/' + it.id + '/approve', { method: 'POST' })
    toast(`${it.contact_name} 的${it.field_label}已改为 ${fmt(it, it.new_value)}`, 'ok')
    await load()
    emit('changed')            // 列表要重查：通过后那一列的值真的变了
  } catch (e) {
    /* 409 STALE_REQUEST：提交之后这个字段被别人改过 ⇒ 不能拿过期前提硬写。
       这不是"失败"，是"该让老板重新看一眼"，所以文案要说人话。 */
    const msg = e.message || ''
    if (/STALE_REQUEST|前提/.test(msg) || /409/.test(msg)) {
      toast(msg || '该字段在提交后被改过，请驳回后让对方重新提交', 'warn')
      await load()
    } else {
      toast(msg || '通过失败', 'err')
    }
  } finally { busy.value = 0 }
}

async function reject (it) {
  if (busy.value) return
  busy.value = it.id
  try {
    await api('/api/contact-approvals/' + it.id + '/reject', { method: 'POST', body: {} })
    toast(`已驳回 ${it.contact_name} 的${it.field_label}变更`, 'ok')
    await load()
  } catch (e) {
    toast(e.message || '驳回失败', 'err')
  } finally { busy.value = 0 }
}

watch(() => props.show, v => { if (v) load() })
</script>

<template>
  <Modal :show="show" :width="760" title="客户档案 · 待审批变更" @close="emit('close')">
    <div class="cap-lead">
      业务员改「信用额度 / 账期 / 结算方式」不会立即生效 —— 先在这里过一遍。
      <b>待审期间客户档案里仍是原值</b>，通过后才写进去。
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="errMsg" class="cap-err">{{ errMsg }}</div>

    <div v-else-if="!items.length" class="cap-empty">
      没有待审批的变更。业务员改这三个字段时会出现在这里。
    </div>

    <table v-else class="tbl cap-tbl">
      <thead>
        <tr>
          <th>客户</th><th>项目</th><th>当前 → 申请</th>
          <th>提出人</th><th>时间</th><th class="num">操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="it in items" :key="it.id">
          <td class="cap-name">{{ it.contact_name || ('#' + it.contact_id) }}</td>
          <td>{{ it.field_label }}</td>
          <td class="cap-diff">
            <span class="cap-old">{{ fmt(it, it.old_value) }}</span>
            <span class="cap-arrow">→</span>
            <b>{{ fmt(it, it.new_value) }}</b>
          </td>
          <td>{{ it.requested_by || '—' }}</td>
          <td class="cap-time">{{ String(it.requested_at || '').slice(5, 16) }}</td>
          <td class="num cap-ops">
            <button class="btn btn-primary btn-sm" :disabled="!!busy" @click="approve(it)">通过</button>
            <button class="btn btn-ghost btn-sm" :disabled="!!busy" @click="reject(it)">驳回</button>
          </td>
        </tr>
      </tbody>
    </table>

    <template #footer>
      <button class="btn btn-ghost" @click="emit('close')">关闭</button>
    </template>
  </Modal>
</template>

<style scoped>
.cap-lead{margin:0 0 var(--sp-3);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.cap-lead b{color:var(--t1)}
.cap-tbl{width:100%}
.cap-name{font-weight:600;color:var(--t1)}
.cap-diff{white-space:nowrap}
.cap-old{color:var(--t3);text-decoration:line-through}
.cap-arrow{margin:0 var(--sp-h6);color:var(--t3)}
.cap-time{color:var(--t3);font-size:var(--fs-sm);white-space:nowrap}
.cap-ops{white-space:nowrap}
.cap-ops .btn+.btn{margin-left:var(--sp-h6)}
.cap-empty{padding:var(--sp-6) 0;text-align:center;color:var(--t3);font-size:var(--fs-sm)}
.cap-err{padding:var(--sp-4);color:var(--danger-txt);font-size:var(--fs-sm)}
</style>
