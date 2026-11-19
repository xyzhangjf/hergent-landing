<script setup>
/* 自定义字段（S5）—— 三类档案编辑弹窗里动态渲染的那一块
   ==========================================================================
   数据来源：
     · 定义：`GET /api/fields/meta?module=xxx`（**只回 is_system=0 的**，否则会把
       「商品名称/条码/售价」这些系统字段再画一遍，页面上出现两个同名输入框）
     · 值：`GET /api/custom-field-values?module=xxx&entity_id=N`
   写入：改一个字段就存一个（`PUT /api/custom-field-values/...`），
   不依赖外层表单的保存按钮 —— ① 外层三个弹窗各有各的保存链，接进去要改三处、
   且要处理"字段值没保存 vs 表单已保存"的错位；② 自定义字段本来就是附加信息，
   丢了不致命，独立存更不容易被外层表单校验挡下。

   只在**编辑态**且实体已有 id 时才渲染：新增时还没有 id，值无处可挂。
*/
import { ref, watch } from 'vue'
import { api } from '../api/client'
import { toast } from '../store'

const props = defineProps({
  module: { type: String, required: true },
  entityId: { type: [Number, String], default: 0 },
  title: { type: String, default: '自定义字段' }
})

const fields = ref([])
const values = ref({})
const loading = ref(false)
const savingId = ref(0)
const errMsg = ref('')

function pid () { return Number(props.entityId) || 0 }

async function load () {
  const id = pid()
  if (!id) { fields.value = []; return }
  loading.value = true
  errMsg.value = ''
  try {
    const meta = await api('/api/fields/meta?module=' + encodeURIComponent(props.module))
    fields.value = (meta && meta.items) || []
    if (!fields.value.length) { values.value = {}; return }
    const vals = await api('/api/custom-field-values?module=' + encodeURIComponent(props.module)
      + '&entity_id=' + id)
    const m = {}
    for (const v of (Array.isArray(vals) ? vals : [])) m[v.field_id] = v.value
    values.value = m
  } catch (e) {
    errMsg.value = e.message || '自定义字段加载失败'
    fields.value = []
  } finally { loading.value = false }
}

async function commit (f) {
  const id = pid()
  if (!id) return
  savingId.value = f.id
  try {
    await api('/api/custom-field-values/' + encodeURIComponent(props.module) + '/' + id, {
      method: 'PUT',
      body: { values: [{ field_id: f.id, value: values.value[f.id] == null ? '' : values.value[f.id] }] }
    })
  } catch (e) {
    toast(e.message || '自定义字段保存失败', 'err')
  } finally { savingId.value = 0 }
}

watch(() => [props.module, props.entityId], load, { immediate: true })
</script>

<template>
  <div v-if="pid() && (fields.length || errMsg)" class="cf-block">
    <div class="cf-hd">
      <span class="cf-title">{{ title }}</span>
      <span class="cf-sub">在「档案管理 › 自定义字段」里增删</span>
    </div>
    <div v-if="errMsg" class="cf-err">{{ errMsg }}</div>
    <div v-else class="cf-grid">
      <label v-for="f in fields" :key="f.id" class="cf-f">
        <span class="cf-lab">{{ f.field_label }}<span v-if="savingId === f.id" class="cf-saving">保存中…</span></span>
        <select v-if="f.field_type === 'select'" class="input"
                :value="values[f.id] == null ? '' : values[f.id]"
                :aria-label="f.field_label"
                @change="values[f.id] = $event.target.value; commit(f)">
          <option value="">（不填）</option>
          <option v-for="o in (f.options || [])" :key="o" :value="o">{{ o }}</option>
        </select>
        <input v-else-if="f.field_type === 'date'" type="date" class="input"
               :value="values[f.id] == null ? '' : values[f.id]"
               :aria-label="f.field_label"
               @change="values[f.id] = $event.target.value; commit(f)">
        <input v-else class="input"
               :type="f.field_type === 'number' ? 'number' : 'text'"
               :value="values[f.id] == null ? '' : values[f.id]"
               :aria-label="f.field_label"
               @change="values[f.id] = $event.target.value; commit(f)">
      </label>
    </div>
  </div>
</template>

<style scoped>
.cf-block { margin-top: var(--sp-4); padding-top: var(--sp-3); border-top: 1px solid var(--border-subtle) }
.cf-hd { display: flex; align-items: baseline; gap: var(--sp-3); margin-bottom: var(--sp-2) }
.cf-title { color: var(--t1); font-size: var(--fs-sm); font-weight: 600 }
.cf-sub { color: var(--t3); font-size: var(--fs-sm) }
.cf-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: var(--sp-3) }
.cf-f { display: flex; flex-direction: column; gap: var(--sp-1) }
.cf-lab { display: flex; align-items: baseline; gap: var(--sp-2); color: var(--t2); font-size: var(--fs-sm) }
.cf-saving { color: var(--t3); font-size: var(--fs-sm) }
.cf-err { color: var(--danger-txt); font-size: var(--fs-sm) }
</style>
