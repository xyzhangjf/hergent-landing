<template>
  <div v-if="items.length" class="lea" :class="hasExpired ? 'lea-bad' : 'lea-warn'">
    <div class="lea-hd" role="button" tabindex="0"
         @click="open = !open" @keydown.enter.prevent="open = !open">
      <span class="lea-dot"></span>
      <b class="lea-title">证照到期提醒</b>
      <span class="lea-sum">
        <template v-if="expiredN">已过期 <b>{{ expiredN }}</b> 家</template>
        <template v-if="expiredN && soonN"> · </template>
        <template v-if="soonN">30 天内到期 <b>{{ soonN }}</b> 家</template>
      </span>
      <span class="lea-toggle">{{ open ? '收起' : '展开明细' }}</span>
    </div>
    <div v-if="open" class="lea-body">
      <table class="lea-tbl">
        <thead><tr><th>名称</th><th>证照</th><th>到期日</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="r in items" :key="r.id">
            <td>{{ r.name }}</td>
            <td>{{ r.license_type || '—' }}</td>
            <td>{{ r.license_expiry }}</td>
            <td :class="r.expired ? 'lea-t-bad' : 'lea-t-warn'">
              {{ r.expired ? '已过期 ' + (-r.days_left) + ' 天' : r.days_left + ' 天后到期' }}
            </td>
          </tr>
        </tbody>
      </table>
      <p class="lea-tip">到期日在「更多字段」里填写；填了才会在这里提醒。</p>
    </div>
  </div>
</template>

<script setup>
/* v856（2026-11-12）T15 证照到期预警条。
   数据源：GET /api/contacts/license-expiring?days=30&type=<customer|supplier>
   🔴 只读、失败不阻塞档案页（catch 里 console.warn 而非空吞）。
   🔴 type 由调用方传入：客户档案传 customer、供应商档案传 supplier，
      不传则客户+供应商都查（后端默认）。 */
import { ref, computed, onMounted } from 'vue'
import { api } from '../api/client'

const props = defineProps({ type: { type: String, default: '' } })
const items = ref([])
const open = ref(false)

const expiredN = computed(() => items.value.filter(r => r.expired).length)
const soonN = computed(() => items.value.filter(r => !r.expired).length)
const hasExpired = computed(() => expiredN.value > 0)

onMounted(async () => {
  try {
    const q = ['days=30']
    if (props.type) q.push('type=' + encodeURIComponent(props.type))
    const d = await api('/api/contacts/license-expiring?' + q.join('&'))
    items.value = Array.isArray(d) ? d : (Array.isArray(d && d.items) ? d.items : [])
  } catch (e) {
    console.warn('证照到期预警加载失败:', (e && e.message) || e)
  }
})
</script>

<style scoped>
.lea{ margin-bottom:var(--sp-4); border:1px solid var(--warn-amber); background:var(--warn-amber-bg); }
.lea-bad{ border-color:var(--danger-txt); background:var(--danger-bg); }
.lea-hd{ display:flex; align-items:center; gap:var(--sp-h10); padding:var(--sp-h10) var(--sp-4);
         cursor:pointer; font-size:var(--fs-sm); color:var(--t2); }
.lea-dot{ width:var(--sp-h6); height:var(--sp-h6); background:var(--warn-amber); flex:0 0 auto; }
.lea-bad .lea-dot{ background:var(--danger-txt); }
.lea-title{ flex:0 0 auto; color:var(--t2); }
.lea-sum{ flex:1 1 auto; color:var(--t2); }
.lea-sum b{ color:var(--danger-txt); }
.lea-toggle{ flex:0 0 auto; color:var(--t3); font-size:var(--fs-sm); }
.lea-body{ padding:0 var(--sp-4) var(--sp-4); }
.lea-tbl{ width:100%; border-collapse:collapse; font-size:var(--fs-sm); }
.lea-tbl th,.lea-tbl td{ text-align:left; padding:var(--sp-h6) var(--sp-2); border-bottom:1px solid var(--bd); }
.lea-tbl th{ color:var(--t3); font-weight:500; }
.lea-t-bad{ color:var(--danger-txt); }
.lea-t-warn{ color:var(--warn-amber); }
.lea-tip{ margin:var(--sp-h6) 0 0; color:var(--t3); font-size:var(--fs-sm); }
</style>
