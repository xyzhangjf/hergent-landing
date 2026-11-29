<template>
  <!-- M2 · 打印模板列表：按单据类型筛选 + 增删改复制默认 + 预览。
       采购单优先开放（计划首批单据）；销售单同能力已在后端就绪，故一并提供。 -->
  <div class="ptl-wrap">
    <div class="ptl-toolbar">
      <div class="ptl-tabs" role="tablist">
        <button v-for="t in docTypes" :key="t.key" class="ptl-tab"
                :class="{ on: t.key === activeDocType }" role="tab"
                :aria-selected="t.key === activeDocType" @click="switchDoc(t.key)">
          {{ t.label }}
        </button>
      </div>
      <div class="ptl-actions">
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="loadAll">
          <Icon name="refresh" :size="14" /> 刷新
        </button>
        <button class="btn btn-primary btn-sm" @click="openCreate">
          <Icon name="plus" :size="14" /> 新增模板
        </button>
      </div>
    </div>

    <div class="card ptl-panel">
      <p class="ptl-lead">
        模板决定单据上打印哪些内容、怎么排版。<b>设为默认</b>后，打印该类单据会优先用它；
        改纸张参数请到「打印设置」，改完点「预览」确认排版。
      </p>
      <Skeleton v-if="loading" />
      <div v-else-if="err" class="ptl-state" role="alert">
        {{ err }} <button class="btn btn-ghost btn-sm" @click="loadAll">重试</button>
      </div>
      <div v-else-if="!rows.length" class="ptl-state">
        这一类还没有模板。点右上角「新增模板」建第一个。
      </div>
      <div v-else class="table-wrap">
        <table class="tbl">
          <thead><tr>
            <th>模板名称</th><th>单据类型</th><th>纸张</th><th>默认</th><th>更新时间</th><th class="ptl-ops-th">操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <td class="ptl-name">{{ r.name }}</td>
              <td>{{ docTypeLabel(r.doc_type) }}</td>
              <td>{{ r.paper_size || 'A4' }}</td>
              <td><span v-if="r.is_default" class="ptl-def">默认</span><span v-else class="ptl-muted">—</span></td>
              <td class="ptl-muted">{{ r.updated_at || '—' }}</td>
              <td class="ptl-ops">
                <button class="ptl-mini" @click="openEdit(r)">编辑</button>
                <button class="ptl-mini" @click="doPreview(r)">预览</button>
                <button class="ptl-mini" @click="doDuplicate(r)">复制</button>
                <button class="ptl-mini" :disabled="!!r.is_default" :title="r.is_default ? '默认模板不能删除，请先把别的模板设为默认' : ''" @click="doDelete(r)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <PrintTemplateEditor
      :show="editorShow" :template="editTarget" :doc-type="activeDocType"
      :variables="variables" :paper-sizes="paperSizes"
      @close="editorShow = false" @saved="onSaved" />

    <PrintPreview
      :show="previewShow" :html="previewHtml" :paper="paperConfig" :title="previewTitle"
      @close="previewShow = false" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { printApi } from '../api/print.js'
import { toast, confirm } from '../store'
import Skeleton from './Skeleton.vue'
import Icon from './Icon.vue'
import PrintTemplateEditor from './PrintTemplateEditor.vue'
import PrintPreview from './PrintPreview.vue'

const docTypes = [
  { key: 'purchase_order', label: '采购单' },
  { key: 'sale_order', label: '销售单' },
]
const activeDocType = ref('purchase_order')
const rows = ref([])
const loading = ref(false)
const err = ref('')
const variables = ref([])
const paperSizes = ref([])
const paperConfig = ref(null)

const editorShow = ref(false)
const editTarget = ref(null)
const previewShow = ref(false)
const previewHtml = ref('')
const previewTitle = ref('模板预览')

function docTypeLabel(k) { return (docTypes.find(t => t.key === k) || {}).label || k || '—' }

async function loadAll() {
  loading.value = true
  err.value = ''
  try {
    const [listR, varsR, sizesR, cfgR] = await Promise.all([
      printApi.templates(activeDocType.value),
      printApi.variables(activeDocType.value),
      printApi.paperSizes(),
      printApi.config('paper'),
    ])
    rows.value = (listR && (listR.data || listR)) || []
    variables.value = (varsR && varsR.data) || []
    const sizes = (sizesR && (sizesR.data || sizesR)) || []
    paperSizes.value = sizes.length ? sizes : [{ id: 'A4', name: 'A4' }]
    paperConfig.value = (cfgR && cfgR.data) || null
  } catch (e) {
    err.value = `模板列表加载失败：${e.message || e}`
  } finally {
    loading.value = false
  }
}

function switchDoc(k) {
  if (k === activeDocType.value) return
  activeDocType.value = k
  loadAll()
}

function openCreate() { editTarget.value = null; editorShow.value = true }
function openEdit(r) { editTarget.value = r; editorShow.value = true }

async function onSaved() {
  editorShow.value = false
  toast('模板已保存')
  await loadAll()
}

async function doDuplicate(r) {
  try {
    await printApi.duplicateTemplate(r.id)
    toast('已复制模板')
    await loadAll()
  } catch (e) { toast(`复制失败：${e.message || e}`, 'error') }
}

async function doDelete(r) {
  const ok = await confirm(`删除模板「${r.name}」？删除后不可恢复。`,
    { title: '删除模板', confirmLabel: '删除' })
  if (!ok) return
  try {
    await printApi.deleteTemplate(r.id)
    toast('已删除')
    await loadAll()
  } catch (e) { toast(`删除失败：${e.message || e}`, 'error') }
}

async function doPreview(r) {
  previewShow.value = true
  previewHtml.value = ''
  previewTitle.value = `预览 · ${r.name}`
  try {
    const res = await printApi.preview(r.id, 0)
    previewHtml.value = (res && res.html) || ''
    if (!previewHtml.value) toast('预览内容为空，请检查模板内容', 'error')
  } catch (e) {
    previewHtml.value = ''
    toast(`预览失败：${e.message || e}`, 'error')
  }
}

onMounted(loadAll)
</script>

<style scoped>
.ptl-wrap { margin-bottom: var(--sp-4) }
.ptl-toolbar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-3); flex-wrap: wrap }
.ptl-tabs { display: flex; gap: var(--sp-1); border-bottom: 1px solid var(--line) }
.ptl-tab { padding: var(--sp-2) var(--sp-4); font-size: var(--fs-base); color: var(--t2); background: none; border: none;
  border-bottom: 2px solid transparent; cursor: pointer }
.ptl-tab.on { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600 }
.ptl-actions { display: flex; gap: var(--sp-2) }
.ptl-panel { padding: var(--sp-5) }
.ptl-lead { font-size: var(--fs-sm); color: var(--t2); line-height: var(--lh-normal); margin: 0 0 var(--sp-4) }
.ptl-state { padding: var(--sp-6); text-align: center; font-size: var(--fs-base); color: var(--t3) }
.ptl-name { font-weight: 600; color: var(--t1) }
.ptl-muted { color: var(--t3); font-size: var(--fs-sm) }
.ptl-def { display: inline-block; padding: 1px var(--sp-2); font-size: var(--fs-sm); color: var(--brand);
  background: var(--surface-2); border-radius: var(--radius-pill) }
.ptl-ops { white-space: nowrap }
.ptl-mini { padding: 0 var(--sp-2); margin-right: var(--sp-1); font-size: var(--fs-sm); color: var(--brand);
  background: none; border: none; cursor: pointer }
.ptl-mini:hover { text-decoration: underline }
.ptl-mini:disabled { color: var(--t3); cursor: not-allowed; text-decoration: none }
.ptl-ops-th { width: 200px }
</style>
