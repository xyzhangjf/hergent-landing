<template>
  <!-- 打印模板（v1017）—— 两个子页签：模板列表 / 打印常量。
       模板按单据类型分组；每类可新建「套打」（针式三联单）或「普通」（A4/小票）。
       套打走画布精确定位编辑器，普通走流式设计器，老模板仍可用 HTML 源码改。 -->
  <div class="ptl-wrap">
    <div class="ptl-subtabs" role="tablist">
      <button class="ptl-subtab" :class="{ on: sub === 'list' }" role="tab"
              :aria-selected="sub === 'list'" @click="sub = 'list'">模板列表</button>
      <button class="ptl-subtab" :class="{ on: sub === 'const' }" role="tab"
              :aria-selected="sub === 'const'" @click="sub = 'const'">打印常量</button>
    </div>

    <template v-if="sub === 'list'">
      <div class="ptl-toolbar">
        <p class="ptl-lead">
          模板决定单据上打印哪些内容、怎么排版。<b>套打</b>用于针式预印刷三联单（如中百、武商送货单），
          <b>普通</b>用于 A4 / 小票。设为默认后，打印该类单据优先用它。
        </p>
        <div class="ptl-actions">
          <button class="btn btn-ghost btn-sm" :disabled="loading" @click="loadAll">
            <Icon name="refresh" :size="14" /> 刷新
          </button>
        </div>
      </div>

      <div v-if="err" class="ptl-state" role="alert">
        {{ err }} <button class="btn btn-ghost btn-sm" @click="loadAll">重试</button>
      </div>
      <Skeleton v-else-if="loading" />

      <div v-else class="ptl-groups">
        <section v-for="g in grouped" :key="g.key" class="card ptl-group">
          <header class="ptl-group-hd">
            <span class="ptl-group-name">{{ g.label }}</span>
            <span class="ptl-group-cnt">{{ g.rows.length }} 个模板</span>
            <span class="ptl-group-ops">
              <button class="ptl-mini" @click="openCreate(g.key, 'dot')">＋ 套打模板</button>
              <button class="ptl-mini" @click="openCreate(g.key, 'normal')">＋ 普通模板</button>
            </span>
          </header>

          <div v-if="!g.rows.length" class="ptl-empty">
            还没有{{ g.label }}模板。点右上角新建，或先复制别的类型改。
          </div>
          <div v-else class="table-wrap">
            <table class="tbl">
              <thead>
                <tr>
                  <th>模板名称</th><th class="ptl-th-mode">模式</th><th class="ptl-th-paper">纸张</th>
                  <th class="ptl-th-def">默认</th><th class="ptl-th-time">更新时间</th>
                  <th class="ptl-ops-th">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in g.rows" :key="r.id">
                  <td class="ptl-name">{{ r.name }}</td>
                  <td>
                    <span v-if="isDot(r)" class="ptl-badge ptl-badge-dot">套打</span>
                    <span v-else class="ptl-badge">普通</span>
                  </td>
                  <td class="ptl-muted">{{ paperText(r) }}</td>
                  <td>
                    <span v-if="r.is_default" class="ptl-badge ptl-badge-def">默认</span>
                    <span v-else class="ptl-muted">—</span>
                  </td>
                  <td class="ptl-muted">{{ r.updated_at || r.created_at || '—' }}</td>
                  <td class="ptl-ops">
                    <button class="ptl-mini" @click="openEdit(r)">编辑</button>
                    <button class="ptl-mini" @click="doPreview(r)">预览</button>
                    <button class="ptl-mini" @click="doDuplicate(r)">复制</button>
                    <button class="ptl-mini" @click="openSource(r)">源码</button>
                    <button class="ptl-mini" :disabled="!!r.is_default"
                            :title="r.is_default ? '默认模板不能删除，请先把别的模板设为默认' : ''"
                            @click="doDelete(r)">删除</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>

    <PrintConstantsPanel v-else @changed="onConstantsChanged" />

    <!-- 套打编辑器（mm 绝对定位） -->
    <PrintDotEditor
      :show="dotShow" :template="editTarget" :doc-type="activeDocType"
      :schema="schema" :constants="constantMap"
      @close="dotShow = false" @saved="onSaved" />

    <!-- 设计器（流式） -->
    <PrintCanvasEditor
      :show="canvasShow" :template="editTarget" :doc-type="activeDocType"
      :schema="schema" :constants="constantMap"
      @close="canvasShow = false" @saved="onSaved" />

    <!-- HTML 源码编辑（老模板兜底 / 高级用法） -->
    <PrintTemplateEditor
      :show="sourceShow" :template="editTarget" :doc-type="activeDocType"
      :variables="variables" :paper-sizes="paperSizes"
      @close="sourceShow = false" @saved="onSaved" />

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
import PrintDotEditor from './PrintDotEditor.vue'
import PrintCanvasEditor from './PrintCanvasEditor.vue'
import PrintConstantsPanel from './PrintConstantsPanel.vue'
import PrintPreview from './PrintPreview.vue'
import { DOC_TYPES } from '../utils/printTemplateRender.js'

const sub = ref('list')
const rows = ref([])
const loading = ref(false)
const err = ref('')
const variables = ref([])
const paperSizes = ref([])
const paperConfig = ref(null)

const schema = ref(null)
const constantMap = ref({})
const activeDocType = ref('sale_order')

const dotShow = ref(false)
const canvasShow = ref(false)
const sourceShow = ref(false)
const editTarget = ref(null)

const previewShow = ref(false)
const previewHtml = ref('')
const previewTitle = ref('模板预览')

/** 按 5 类分组；历史遗留的其它 doc_type 归到「其他类型」不丢 */
const grouped = computed(() => {
  const known = DOC_TYPES.map(t => ({ ...t, rows: rows.value.filter(r => r.doc_type === t.key) }))
  const knownKeys = DOC_TYPES.map(t => t.key)
  const rest = rows.value.filter(r => !knownKeys.includes(r.doc_type))
  if (rest.length) known.push({ key: '__other', label: '其他类型', rows: rest })
  return known
})

function isDot(r) { return r && (r.print_mode === 'dot' || r.print_mode === 'one_ticket') }
function paperText(r) {
  if (isDot(r) && r.paper_w && r.paper_h) return `${r.paper_w} × ${r.paper_h} mm`
  return r.paper_size || 'A4'
}

async function loadAll() {
  loading.value = true
  err.value = ''
  try {
    const listR = await printApi.templates()
    rows.value = Array.isArray(listR) ? listR : ((listR && listR.data) || [])
  } catch (e) {
    err.value = `模板列表加载失败：${e.message || e}`
  } finally {
    loading.value = false
  }
}

/** 打开编辑器前按目标单据类型拿字段面板与常量（换了类型必须重取） */
async function loadSchema(docType) {
  try {
    const [schR, cstR] = await Promise.all([
      printApi.schema(docType),
      printApi.constants(),
    ])
    schema.value = (schR && (schR.groups ? schR : schR.data)) || null
    const list = Array.isArray(cstR) ? cstR : ((cstR && cstR.data) || [])
    constantMap.value = list.reduce((acc, c) => { acc[c.field_name] = c.field_value; return acc }, {})
  } catch (e) {
    schema.value = null
    constantMap.value = {}
    toast(`字段面板加载失败：${e.message || e}`, 'error')
  }
}

async function loadMeta() {
  try {
    const [varsR, sizesR, cfgR] = await Promise.all([
      printApi.variables(activeDocType.value),
      printApi.paperSizes(),
      printApi.config('paper'),
    ])
    variables.value = (varsR && varsR.data) || []
    const sizes = (sizesR && (sizesR.data || sizesR)) || []
    paperSizes.value = sizes.length ? sizes : [{ id: 'A4', name: 'A4' }]
    // v1018：纸张拆了「单据/报表」两套，模板打印属于单据那一套
    const cfg = (cfgR && cfgR.data) || null
    paperConfig.value = cfg && cfg.doc ? cfg.doc : cfg
  } catch (e) {
    variables.value = []
    paperSizes.value = [{ id: 'A4', name: 'A4' }]
  }
}

function openCreate(docType, mode) {
  editTarget.value = null
  activeDocType.value = docType
  loadMeta()
  loadSchema(docType)
  if (mode === 'dot') dotShow.value = true
  else canvasShow.value = true
}

function openEdit(r) {
  editTarget.value = r
  activeDocType.value = r.doc_type
  loadMeta()
  loadSchema(r.doc_type)
  if (isDot(r)) dotShow.value = true
  else canvasShow.value = true
}

/** HTML 源码编辑：老模板（无套打/设计器配置）改内容用 */
function openSource(r) {
  editTarget.value = r
  activeDocType.value = r.doc_type
  loadMeta()
  sourceShow.value = true
}

async function onSaved() {
  dotShow.value = false
  canvasShow.value = false
  sourceShow.value = false
  toast('模板已保存')
  await loadAll()
}

function onConstantsChanged() {
  if (activeDocType.value) loadSchema(activeDocType.value)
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
    if (res && res.success === false) throw new Error(res.error || '预览生成失败')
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
.ptl-subtabs { display: flex; gap: var(--sp-1); margin-bottom: var(--sp-3); border-bottom: 1px solid var(--line) }
.ptl-subtab { padding: var(--sp-2) var(--sp-4); font-size: var(--fs-base); color: var(--t2);
  background: none; border: none; border-bottom: 2px solid transparent; cursor: pointer }
.ptl-subtab.on { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600 }
.ptl-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-3);
  margin-bottom: var(--sp-3); flex-wrap: wrap }
.ptl-lead { font-size: var(--fs-sm); color: var(--t2); line-height: var(--lh-normal); margin: 0; max-width: 78ch }
.ptl-actions { display: flex; gap: var(--sp-2) }
.ptl-groups { display: flex; flex-direction: column; gap: var(--sp-3) }
.ptl-group { padding: var(--sp-4) }
.ptl-group-hd { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2) }
.ptl-group-name { font-size: var(--fs-base); font-weight: 600; color: var(--t1) }
.ptl-group-cnt { font-size: var(--fs-sm); color: var(--t3) }
.ptl-group-ops { margin-left: auto; display: flex; gap: var(--sp-2) }
.ptl-empty { padding: var(--sp-4); font-size: var(--fs-sm); color: var(--t3);
  background: var(--surface-2); border-radius: var(--radius); text-align: center }
.ptl-state { padding: var(--sp-6); text-align: center; font-size: var(--fs-base); color: var(--t3) }
.ptl-name { font-weight: 600; color: var(--t1) }
.ptl-muted { color: var(--t3); font-size: var(--fs-sm) }
.ptl-badge { display: inline-block; padding: 1px var(--sp-2); font-size: var(--fs-sm); color: var(--t2);
  background: var(--surface-2); border-radius: var(--radius-pill) }
.ptl-badge-def { color: var(--brand) }
.ptl-badge-dot { color: var(--brand); background: var(--surface-2); border: 1px solid var(--brand) }
.ptl-ops { white-space: nowrap }
.ptl-mini { padding: 0 var(--sp-2); margin-right: var(--sp-1); font-size: var(--fs-sm); color: var(--brand);
  background: none; border: none; cursor: pointer }
.ptl-mini:hover { text-decoration: underline }
.ptl-mini:disabled { color: var(--t3); cursor: not-allowed; text-decoration: none }
.ptl-ops-th { width: 260px }
.ptl-th-mode { width: 70px }
.ptl-th-paper { width: 130px }
.ptl-th-def { width: 70px }
.ptl-th-time { width: 160px }
</style>
