<template>
  <!-- 打印常量（v1017）—— 对应舟谱「模板设置 › 自定义字段」。
       用途：套打模板里印固定编码，如 中百 = 500753、武商 = 1000654。
       商超收货要核对供应商编码，印不出就拒收，所以这不是可选装饰。 -->
  <div class="pcp-wrap">
    <div class="pcp-head">
      <div>
        <div class="pcp-title">打印常量</div>
        <p class="pcp-lead">
          模板里写 <code>$Z{字段名}</code> 就会印出对应值。例如加一条
          <b>中百 = 500753</b>，套打模板里就能印出中百的供应商编码。
          最多 {{ maxCount }} 条，字段名 ≤ {{ nameMax }} 字，字段值 ≤ {{ valueMax }} 字。
        </p>
      </div>
      <button class="btn btn-primary btn-sm" :disabled="!canAdd || adding" @click="startAdd">
        <Icon name="plus" :size="14" /> 新增常量
      </button>
    </div>

    <div v-if="adding" class="pcp-add">
      <input v-model="draft.name" class="input pcp-in-name" :maxlength="nameMax"
             aria-label="字段名" placeholder="字段名，如 中百" />
      <input v-model="draft.value" class="input pcp-in-val" :maxlength="valueMax"
             aria-label="字段值" placeholder="字段值，如 500753" />
      <button class="btn btn-primary btn-sm" :disabled="saving" @click="saveAdd">
        {{ saving ? '保存中…' : '保存' }}
      </button>
      <button class="btn btn-ghost btn-sm" @click="cancelAdd">取消</button>
    </div>

    <p v-if="!canAdd" class="pcp-warn">
      已经有 {{ rows.length }} 条，到上限了。要加新的，先删掉不用的。
    </p>
    <div v-if="err" class="pcp-err" role="alert">{{ err }}</div>

    <div v-if="loading" class="pcp-state">正在加载…</div>
    <div v-else-if="!rows.length" class="pcp-state">
      还没有打印常量。点了「新增常量」加第一条。
    </div>
    <div v-else class="table-wrap">
      <table class="tbl">
        <thead>
          <tr><th class="pcp-th-name">字段名</th><th>字段值</th><th class="pcp-th-op">操作</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id">
            <td>
              <input v-if="editId === r.id" v-model="editDraft.name" class="input pcp-in-name"
                     :maxlength="nameMax" :aria-label="`字段名 ${r.field_name}`" />
              <code v-else class="pcp-code">{{ r.field_name }}</code>
            </td>
            <td>
              <input v-if="editId === r.id" v-model="editDraft.value" class="input pcp-in-val"
                     :maxlength="valueMax" :aria-label="`字段值 ${r.field_name}`" />
              <span v-else>{{ r.field_value }}</span>
            </td>
            <td class="pcp-ops">
              <template v-if="editId === r.id">
                <button class="pcp-mini" :disabled="saving" @click="saveEdit(r)">保存</button>
                <button class="pcp-mini" @click="editId = ''">取消</button>
              </template>
              <template v-else>
                <button class="pcp-mini" @click="startEdit(r)">编辑</button>
                <button class="pcp-mini pcp-mini-del" @click="doDelete(r)">删除</button>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import Icon from './Icon.vue'
import { toast, confirm } from '../store'
import { printApi } from '../api/print.js'

const emit = defineEmits(['changed'])

// 🔴 与后端 print_db.CONST_NAME_MAX / CONST_VALUE_MAX / CONSTANTS_MAX 同源，改一处必须改那边
const nameMax = 10
const valueMax = 16
const maxCount = 30

const rows = ref([])
const loading = ref(false)
const saving = ref(false)
const err = ref('')
const adding = ref(false)
const draft = ref({ name: '', value: '' })
const editId = ref('')
const editDraft = ref({ name: '', value: '' })

const canAdd = computed(() => rows.value.length < maxCount)

async function load() {
  loading.value = true
  err.value = ''
  try {
    const res = await printApi.constants()
    rows.value = Array.isArray(res) ? res : ((res && res.data) || [])
  } catch (e) {
    err.value = `加载失败：${e.message || e}`
  } finally {
    loading.value = false
  }
}

function startAdd() {
  err.value = ''
  adding.value = true
  editId.value = ''
  draft.value = { name: '', value: '' }
}
function cancelAdd() {
  adding.value = false
  draft.value = { name: '', value: '' }
}

async function saveAdd() {
  err.value = ''
  const name = String(draft.value.name || '').trim()
  const value = String(draft.value.value || '').trim()
  if (!name) { err.value = '字段名不能为空'; return }
  if (rows.value.some(r => r.field_name === name)) { err.value = `字段名「${name}」已经有了`; return }
  saving.value = true
  try {
    await printApi.createConstant({ field_name: name, field_value: value })
    adding.value = false
    draft.value = { name: '', value: '' }
    toast('已添加')
    await load()
    emit('changed')
  } catch (e) {
    err.value = `保存失败：${e.message || e}`
  } finally {
    saving.value = false
  }
}

function startEdit(r) {
  err.value = ''
  adding.value = false
  editId.value = r.id
  editDraft.value = { name: r.field_name, value: r.field_value }
}

async function saveEdit(r) {
  err.value = ''
  const name = String(editDraft.value.name || '').trim()
  if (!name) { err.value = '字段名不能为空'; return }
  saving.value = true
  try {
    await printApi.updateConstant(r.id, {
      field_name: name, field_value: String(editDraft.value.value || ''),
    })
    editId.value = ''
    toast('已保存')
    await load()
    emit('changed')
  } catch (e) {
    err.value = `保存失败：${e.message || e}`
  } finally {
    saving.value = false
  }
}

async function doDelete(r) {
  const ok = await confirm(`删除常量「${r.field_name}」？用了它的模板会印成空白。`,
    { title: '删除常量', confirmLabel: '删除' })
  if (!ok) return
  try {
    await printApi.deleteConstant(r.id)
    toast('已删除')
    await load()
    emit('changed')
  } catch (e) {
    err.value = `删除失败：${e.message || e}`
  }
}

onMounted(load)
</script>

<style scoped>
.pcp-wrap { margin-bottom: var(--sp-4) }
.pcp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-3);
  margin-bottom: var(--sp-3); flex-wrap: wrap }
.pcp-title { font-size: var(--fs-base); font-weight: 600; color: var(--t1); margin-bottom: var(--sp-1) }
.pcp-lead { font-size: var(--fs-sm); color: var(--t2); line-height: var(--lh-normal); margin: 0; max-width: 68ch }
.pcp-lead code { background: var(--surface-2); padding: 0 var(--sp-1); border-radius: var(--radius) }
.pcp-add { display: flex; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-3); flex-wrap: wrap }
.pcp-in-name { max-width: 180px }
.pcp-in-val { max-width: 220px }
.pcp-warn { font-size: var(--fs-sm); color: var(--t2); background: var(--surface-2);
  border-radius: var(--radius); padding: var(--sp-2) var(--sp-3); margin: 0 0 var(--sp-3) }
.pcp-err { color: var(--danger-txt); font-size: var(--fs-sm); margin-bottom: var(--sp-2) }
.pcp-state { padding: var(--sp-6); text-align: center; font-size: var(--fs-base); color: var(--t3) }
.pcp-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--fs-sm);
  color: var(--brand) }
.pcp-ops { white-space: nowrap }
.pcp-mini { padding: 0 var(--sp-2); margin-right: var(--sp-1); font-size: var(--fs-sm); color: var(--brand);
  background: none; border: none; cursor: pointer }
.pcp-mini:hover { text-decoration: underline }
.pcp-mini:disabled { color: var(--t3); cursor: not-allowed }
.pcp-mini-del { color: var(--danger-txt) }
.pcp-th-name { width: 34% }
.pcp-th-op { width: 140px }
</style>
