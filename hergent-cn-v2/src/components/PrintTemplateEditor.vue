<template>
  <!-- M2 · 模板编辑器：基础字段 + 变量插入 + HTML 内容编辑。
       不开放富文本 WYSIWYG / 脚本执行；内容按纯 HTML 文本编辑，预览由后端渲染+清洗。 -->
  <Modal :show="show" :width="900" :title="isEdit ? '编辑打印模板' : '新增打印模板'" @close="$emit('close')">
    <div class="pte-layout">
      <!-- 左：基础字段 -->
      <div class="pte-basic">
        <div class="pte-sec-title">基础设置</div>
        <label class="pte-f"><span>模板名称 <b class="req">*</b></span>
          <input v-model="form.name" class="input" aria-label="模板名称" placeholder="如 采购单-标准A4">
        </label>
        <label class="pte-f"><span>单据类型</span>
          <select v-model="form.doc_type" class="input" aria-label="单据类型" :disabled="isEdit">
            <option v-for="t in docTypes" :key="t.key" :value="t.key">{{ t.label }}</option>
          </select>
        </label>
        <label class="pte-f"><span>纸张</span>
          <select v-model="form.paper_size" class="input" aria-label="纸张">
            <option v-for="s in paperSizes" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </label>
        <label class="pte-f pte-check">
          <input type="checkbox" v-model="form.is_default">
          <span>设为该单据类型的默认模板</span>
        </label>
        <p class="pte-hint">同类型只会有一个默认模板，勾选后自动取消旧默认。</p>
      </div>

      <!-- 中：HTML 内容 -->
      <div class="pte-content">
        <div class="pte-sec-title">
          模板内容
          <span class="pte-tip">可直接写 HTML；点右侧变量插入到光标处</span>
        </div>
        <textarea ref="ta" v-model="form.template_html" class="pte-textarea"
                  aria-label="模板内容" spellcheck="false"
                  :placeholder="samplePlaceholder"></textarea>
        <div v-if="err" class="pte-err" role="alert">{{ err }}</div>
      </div>

      <!-- 右：变量清单 -->
      <div class="pte-vars">
        <div class="pte-sec-title">可插入变量</div>
        <p class="pte-hint">点一下插入到内容光标处</p>
        <div v-if="!varGroups.length" class="pte-hint">这种单据没有可插入的变量，内容按原样打印。</div>
        <div v-for="g in varGroups" :key="g.group" class="pte-vgroup">
          <div class="pte-vgroup-hd">{{ g.group }}</div>
          <button v-for="v in g.vars" :key="v.key" type="button" class="pte-var"
                  :title="`样例：${v.sample}`" @click="insertVar(v.key)">
            <span class="pte-var-key">{{ v.key }}</span>
            <span class="pte-var-label">{{ v.label }}</span>
          </button>
        </div>
      </div>
    </div>
    <template #footer>
      <button class="btn btn-ghost" @click="$emit('close')">取消</button>
      <button class="btn btn-primary" :disabled="saving" @click="submit">
        {{ saving ? '保存中…' : '保存模板' }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import Modal from './Modal.vue'
import { printApi } from '../api/print.js'

const props = defineProps({
  show: { type: Boolean, default: false },
  template: { type: Object, default: null },   // null = 新增
  docType: { type: String, default: 'purchase_order' }, // 新增时默认单据类型
  variables: { type: Array, default: () => [] },
  paperSizes: { type: Array, default: () => [] },
})
const emit = defineEmits(['close', 'saved'])

const docTypes = [
  { key: 'purchase_order', label: '采购单' },
  { key: 'sale_order', label: '销售单' },
]
const ta = ref(null)
const saving = ref(false)
const err = ref('')
// 🔴 示例占位符写在 JS 字符串里：若直接写进模板 placeholder 属性，Vue 会把 {{order_no}}
//    当插值表达式求值（未定义 ⇒ 报错），symbol 检查器也会判「未定义」。
const samplePlaceholder = '例如：单号 ' + '{{order_no}}' + '，供应商 ' + '{{supplier_name}}' + '，合计 ¥' + '{{total_amount}}'
const isEdit = computed(() => !!props.template && !!props.template.id)

const form = reactive({
  name: '', doc_type: 'purchase_order', paper_size: 'A4',
  template_html: '', is_default: false,
})

const varGroups = computed(() => props.variables || [])

function reset() {
  err.value = ''
  const t = props.template
  form.name = t ? (t.name || '') : ''
  form.doc_type = t ? (t.doc_type || 'purchase_order') : (props.docType || 'purchase_order')
  form.paper_size = t ? (t.paper_size || 'A4') : 'A4'
  form.template_html = t ? (t.template_html || '') : defaultHtml()
  form.is_default = t ? !!t.is_default : false
}

function defaultHtml() {
  return '<div style="font-family:sans-serif;padding:15px">\n' +
    '  <h2 style="text-align:center">采购单</h2>\n' +
    '  <p>单号：{{order_no}}　日期：{{order_date}}</p>\n' +
    '  <p>供应商：{{supplier_name}}</p>\n' +
    '  <table style="width:100%;border-collapse:collapse">{{items_table}}</table>\n' +
    '  <p style="text-align:right">合计：¥{{total_amount}}</p>\n' +
    '</div>'
}

// show 由 false→true 时重置表单（避免沿用上次未保存内容）
watch(() => props.show, (v) => { if (v) reset() })

function insertVar(key) {
  const el = ta.value
  const token = `{{${key}}}`
  if (!el) { form.template_html += token; return }
  const start = el.selectionStart ?? form.template_html.length
  const end = el.selectionEnd ?? start
  const next = form.template_html.slice(0, start) + token + form.template_html.slice(end)
  form.template_html = next
  // 光标移到插入的占位符之后
  requestAnimationFrame(() => {
    el.focus()
    const pos = start + token.length
    el.setSelectionRange(pos, pos)
  })
}

async function submit() {
  err.value = ''
  if (!String(form.name || '').trim()) { err.value = '请填写模板名称'; return }
  if (!form.doc_type) { err.value = '请选择单据类型'; return }
  saving.value = true
  try {
    const payload = {
      name: String(form.name).trim(),
      doc_type: form.doc_type,
      paper_size: form.paper_size || 'A4',
      template_html: form.template_html || '',
      is_default: form.is_default ? 1 : 0,
    }
    const dlg = isEdit.value
      ? await printApi.updateTemplate(props.template.id, payload)
      : await printApi.createTemplate(payload)
    emit('saved', dlg)
  } catch (e) {
    err.value = `保存失败：${e.message || e}`
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.req { color: var(--danger-txt); }
.pte-layout { display: grid; grid-template-columns: 220px minmax(0, 1fr) 190px; gap: var(--sp-4); min-height: 420px }
.pte-sec-title { font-size: var(--fs-base); font-weight: 600; color: var(--t1); margin-bottom: var(--sp-3);
  display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap }
.pte-tip { font-size: var(--fs-sm); font-weight: 400; color: var(--t3) }
.pte-f { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-3); font-size: var(--fs-sm); color: var(--t2) }
.pte-check { flex-direction: row; align-items: center; gap: var(--sp-2); cursor: pointer }
.pte-hint { font-size: var(--fs-sm); color: var(--t3); line-height: var(--lh-normal); margin: var(--sp-2) 0 }
.pte-textarea { width: 100%; min-height: 360px; resize: vertical; box-sizing: border-box;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--fs-sm);
  line-height: var(--lh-normal); padding: var(--sp-3); border: 1px solid var(--line); border-radius: var(--radius);
  background: var(--surface); color: var(--t1) }
.pte-err { color: var(--danger-txt); font-size: var(--fs-sm); margin-top: var(--sp-2) }
.pte-vgroup { margin-bottom: var(--sp-3) }
.pte-vgroup-hd { font-size: var(--fs-sm); color: var(--t2); font-weight: 600; margin-bottom: var(--sp-1) }
.pte-var { display: flex; flex-direction: column; align-items: flex-start; width: 100%; text-align: left;
  background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius);
  padding: var(--sp-1) var(--sp-2); margin-bottom: var(--sp-1); cursor: pointer; color: var(--t1) }
.pte-var:hover { border-color: var(--brand); }
.pte-var-key { font-family: ui-monospace, monospace; font-size: var(--fs-sm); color: var(--brand) }
.pte-var-label { font-size: var(--fs-sm); color: var(--t3) }
@media (max-width: 900px) { .pte-layout { grid-template-columns: 1fr } }
</style>
