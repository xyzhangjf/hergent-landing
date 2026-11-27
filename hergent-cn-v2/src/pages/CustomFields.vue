<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>自定义字段</h1>
        <span class="page-sub">
          给<b>客户 / 商品 / 供应商</b>加自家才有的维度（冰柜编号、货架层数、片区经理…）。
          定义好之后，对应档案的编辑弹窗里会<b>自动出现这一栏</b>，填了就存。
        </span>
      </div>
      <div class="cf-actions">
        <span class="cf-stat" v-if="!loading">{{ rows.length }} 个自定义字段</span>
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="loadAll">
          <Icon name="refresh" :size="14" /> 刷新
        </button>
        <button v-if="canEdit" class="btn btn-primary btn-sm" @click="openCreate">
          <Icon name="plus" :size="14" /> 新增字段
        </button>
      </div>
    </div>

    <div class="cf-tabs" role="tablist">
      <button v-for="m in modules" :key="m.key" class="cf-tab"
              :class="{ on: m.key === activeModule }" role="tab"
              :aria-selected="m.key === activeModule"
              @click="switchModule(m.key)">
        {{ m.label }}<span class="cf-tab-n">{{ countOf(m.key) }}</span>
      </button>
    </div>

    <div class="card cf-panel">
      <div class="cf-lead">
        字段名（只能用字母、数字、下划线，且字母开头）会作为导出表格的表头，<b>建了就别改</b>；显示名随时能改。
        「单选」类型要填选项，多个用逗号分隔。系统字段（商品名称、条码、标准售价等）不在这里，删不掉也改不了。
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="!rows.length" class="cf-empty">
        这一类还没有自定义字段。点右上角「新增字段」建第一个 —— 建完在档案编辑弹窗里就能填。
      </div>
      <div v-else class="table-wrap">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th">序号</th>
            <th>显示名</th><th>字段名</th><th>类型</th><th>选项</th><th class="num">排序号</th><th class="cf-ops-th">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="(f, i) in rows" :key="f.id">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td class="cf-name">{{ f.field_label }}</td>
              <td class="cf-key">{{ f.field_name }}</td>
              <td><span class="cf-chip">{{ typeLabel(f.field_type) }}</span></td>
              <td class="cf-opts">{{ (f.options || []).join('、') || '—' }}</td>
              <td class="num">{{ f.sort_order || 0 }}</td>
              <td class="cf-ops">
                <button class="cf-mini" :disabled="!canEdit" @click="openEdit(f)">编辑</button>
                <button class="cf-mini cf-mini-danger" :disabled="!canEdit" @click="remove(f)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <Modal :show="dlg" :width="480" :title="editId ? '编辑字段' : '新增字段'" @close="dlg = false">
      <div class="cf-form">
        <label class="cf-f"><span>所属档案</span>
          <select v-model="form.module" class="input" :disabled="!!editId" aria-label="所属档案">
            <option v-for="m in modules" :key="m.key" :value="m.key">{{ m.label }}</option>
          </select>
        </label>
        <label class="cf-f"><span>显示名<span class="cf-hint">档案表单里看到的字</span></span>
          <input v-model="form.field_label" class="input" aria-label="显示名" placeholder="如 冰柜编号">
        </label>
        <label class="cf-f"><span>字段名<span class="cf-hint">小写字母/数字/下划线；建后不可改</span></span>
          <input v-model="form.field_name" class="input" aria-label="字段名"
                 :disabled="!!editId" placeholder="如 cabinet_no">
        </label>
        <label class="cf-f"><span>类型</span>
          <select v-model="form.field_type" class="input" aria-label="类型" @change="onTypeChange">
            <option v-for="t in typeOptions" :key="t.value" :value="t.value">{{ t.label }}</option>
          </select>
        </label>
        <label v-if="form.field_type === 'select'" class="cf-f">
          <span>选项<span class="cf-hint">逗号分隔</span></span>
          <input v-model="form.optionsText" class="input" aria-label="选项" placeholder="如 A区,B区,C区">
        </label>
        <label class="cf-f"><span>排序号<span class="cf-hint">越小越靠前</span></span>
          <input v-model="form.sort_order" class="input" type="number" min="0" step="1" aria-label="排序号" placeholder="0">
        </label>
        <div v-if="formErr" class="cf-ferr">{{ formErr }}</div>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="dlg = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="save">
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
/* S5（自定义字段）—— 定义维护页
   ==========================================================================
   引擎早就在（`/api/custom-fields` GET+POST、`custom_fields` 表、采购单已接入），
   缺的是 ① 定义能改能删 ② 三类档案的**渲染与取值**（值表 v983 新建）。

   本页只管"定义"。值在 `components/CustomFieldsPanel.vue` 里填（三个档案弹窗共用）。
   🔴 列表**只显示 is_system=0** 的行 —— 那 5 条系统字段是元数据目录，不属自定义。
*/
import { ref, computed, onMounted } from 'vue'
import Modal from '../components/Modal.vue'
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
import { api } from '../api/client'
import { toast, canDo, confirm } from '../store'

const loading = ref(false)
const all = ref([])
const modules = ref([{ key: 'customers', label: '客户' }, { key: 'products', label: '商品' },
                     { key: 'suppliers', label: '供应商' }])
const typeOptions = ref([{ value: 'text', label: '文本' }, { value: 'number', label: '数字' },
                         { value: 'date', label: '日期' }, { value: 'select', label: '单选' }])
const activeModule = ref('customers')

const dlg = ref(false)
const editId = ref(0)
const form = ref({ module: 'customers', field_label: '', field_name: '', field_type: 'text', optionsText: '', sort_order: 0 })
const formErr = ref('')
const saving = ref(false)

const canEdit = computed(() => canDo('data', 'update'))

const rows = computed(() => all.value
  .filter(f => f.module === activeModule.value)
  .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || a.id - b.id))

function countOf (m) { return all.value.filter(f => f.module === m).length }
function typeLabel (v) { const t = typeOptions.value.find(x => x.value === v); return t ? t.label : (v || '文本') }

async function loadAll () {
  loading.value = true
  try {
    const d = await api('/api/fields/meta')
    all.value = Array.isArray(d.items) ? d.items : []
    if (Array.isArray(d.modules) && d.modules.length) modules.value = d.modules
    if (Array.isArray(d.types) && d.types.length) typeOptions.value = d.types
  } catch (e) {
    toast(e.message || '字段定义加载失败', 'err')
    all.value = []
  } finally { loading.value = false }
}

function switchModule (k) { activeModule.value = k }

function openCreate () {
  editId.value = 0
  form.value = { module: activeModule.value, field_label: '', field_name: '', field_type: 'text', optionsText: '', sort_order: 0 }
  formErr.value = ''
  dlg.value = true
}

function openEdit (f) {
  editId.value = f.id
  form.value = {
    module: f.module, field_label: f.field_label, field_name: f.field_name,
    field_type: f.field_type || 'text',
    optionsText: (f.options || []).join(','),
    sort_order: f.sort_order || 0
  }
  formErr.value = ''
  dlg.value = true
}

function onTypeChange () {
  if (form.value.field_type !== 'select') form.value.optionsText = ''
}

async function save () {
  formErr.value = ''
  const label = String(form.value.field_label || '').trim()
  if (!label) { formErr.value = '显示名不能为空'; return }
  if (!editId.value && !String(form.value.field_name || '').trim()) {
    formErr.value = '字段名不能为空'
    return
  }
  if (form.value.field_type === 'select' && !String(form.value.optionsText || '').trim()) {
    formErr.value = '选了「单选」就要填选项'
    return
  }
  saving.value = true
  try {
    if (editId.value) {
      await api('/api/custom-fields/' + editId.value, {
        method: 'PUT',
        body: {
          field_label: label,
          field_type: form.value.field_type,
          options: form.value.optionsText,
          sort_order: Number(form.value.sort_order) || 0
        }
      })
      toast('已保存')
    } else {
      await api('/api/custom-fields', {
        method: 'POST',
        body: {
          module: form.value.module,
          field_name: String(form.value.field_name || '').trim(),
          field_label: label,
          field_type: form.value.field_type,
          options: form.value.optionsText,
          sort_order: Number(form.value.sort_order) || 0
        }
      })
      toast('已新增')
    }
    dlg.value = false
    await loadAll()
  } catch (e) {
    formErr.value = e.message || '保存失败'
  } finally { saving.value = false }
}

async function remove (f) {
  const ok = await confirm('删除字段「' + f.field_label + '」？\n已经填过的值会一起删掉，无法恢复。',
                           { title: '删除字段', confirmLabel: '删除' })
  if (!ok) return
  try {
    const d = await api('/api/custom-fields/' + f.id, { method: 'DELETE' })
    toast(d && d.values_removed ? '已删除（连带清掉 ' + d.values_removed + ' 条已填的值）' : '已删除')
    await loadAll()
  } catch (e) { toast(e.message || '删除失败', 'err') }
}

onMounted(loadAll)
</script>

<style scoped>
.page { display: flex; flex-direction: column; height: 100% }
.cf-actions { display: flex; align-items: center; gap: var(--sp-3) }
.cf-stat { color: var(--t2); font-size: var(--fs-sm) }
.cf-tabs { display: flex; gap: var(--sp-2); margin-bottom: var(--sp-3) }
.cf-tab {
  display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3);
  border: 1px solid var(--bd); border-radius: var(--radius-sm); background: var(--bg2);
  color: var(--t2); font-family: inherit; font-size: var(--fs-sm); cursor: pointer;
}
.cf-tab.on { background: rgba(var(--p-rgb), .12); border-color: var(--p-ink); color: var(--p-ink); font-weight: 600 }
.cf-tab-n { color: var(--t3); font-variant-numeric: tabular-nums }
.cf-tab.on .cf-tab-n { color: var(--p-ink) }
.cf-panel { flex: 1 1 0; min-height: 0; padding: var(--sp-4); display: flex; flex-direction: column; overflow: auto }
.cf-lead { margin-bottom: var(--sp-3); color: var(--t3); font-size: var(--fs-sm); line-height: var(--lh-relaxed) }
.cf-lead b { color: var(--t2) }
.cf-name { font-weight: 600; color: var(--t1) }
.cf-key { color: var(--t2); font-size: var(--fs-sm) }
.cf-chip { display: inline-block; padding: var(--sp-1) var(--sp-2); border-radius: var(--radius-sm); background: var(--bg3); color: var(--t2); font-size: var(--fs-sm) }
.cf-opts { color: var(--t3); font-size: var(--fs-sm) }
.cf-ops-th { width: 96px }
.cf-ops { white-space: nowrap }
.cf-mini { border: 0; background: none; padding: 0 var(--sp-2); font-family: inherit; font-size: var(--fs-sm); color: var(--p-ink); cursor: pointer }
.cf-mini:disabled { color: var(--t3); cursor: not-allowed }
.cf-mini-danger { color: var(--danger-txt) }
.cf-empty { padding: var(--sp-8) 0; text-align: center; color: var(--t3); font-size: var(--fs-sm) }
.cf-form { display: flex; flex-direction: column; gap: var(--sp-3) }
.cf-f { display: flex; flex-direction: column; gap: var(--sp-1); color: var(--t2); font-size: var(--fs-sm) }
.cf-hint { margin-left: var(--sp-2); color: var(--t3) }
.cf-ferr { color: var(--danger-txt); font-size: var(--fs-sm) }
</style>
