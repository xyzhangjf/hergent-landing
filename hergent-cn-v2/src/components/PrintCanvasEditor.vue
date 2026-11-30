<template>
  <!-- 模板设计器（v1017）—— 对应舟谱 print.zhoupu.com 新版设计器。
       普通纸（A4 / A5 / 小票）用流式排版：标题 → 抬头字段 → 明细表格 → 合计。
       一期 4 类控件：标题文字 / 字段 / 图片 / 明细表格（二维码·条码·布局网格登记为二期）。 -->
  <Modal :show="show" :width="1120" :title="isEdit ? '编辑打印模板' : '新建打印模板'" @close="$emit('close')">
    <div class="pce-top">
      <label class="pce-f"><span>模板名称 <b class="req">*</b></span>
        <input v-model="form.name" class="input" aria-label="模板名称" placeholder="如 销售单-A4">
      </label>
      <label class="pce-f"><span>单据类型</span>
        <select v-model="form.doc_type" class="input" aria-label="单据类型">
          <option v-for="t in docTypeOpts" :key="t.key" :value="t.key">{{ t.label }}</option>
        </select>
      </label>
      <label class="pce-f"><span>纸张</span>
        <select v-model="form.paper_size" class="input" aria-label="纸张">
          <option v-for="p in paperOpts" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label class="pce-f pce-check">
        <input v-model="form.is_default"><span>设为默认模板</span>
      </label>
      <div class="pce-top-ops">
        <button class="btn btn-ghost btn-sm" @click="doPreview">
          <Icon name="fullscreen" :size="14" /> 预览
        </button>
      </div>
    </div>

    <div class="pce-main">
      <!-- 左：控件库 -->
      <div class="pce-palette">
        <div class="pce-sec">加控件</div>
        <button class="pce-add" @click="addBlock('text')">标题文字</button>
        <button class="pce-add" @click="addBlock('field')">字段</button>
        <button class="pce-add" @click="addBlock('image')">图片</button>
        <button class="pce-add" @click="addBlock('table')">明细表格</button>
        <p class="pce-hint">二维码 / 条形码 / 布局网格，二期开放。</p>

        <div class="pce-sec">字段速查</div>
        <div v-for="g in headerGroups" :key="g.group" class="pce-grp">
          <div class="pce-grp-hd">{{ g.group }}</div>
          <button v-for="f in g.fields" :key="f.key" class="pce-chip" @click="addFieldBlock(f)">
            {{ f.label }}
          </button>
        </div>
      </div>

      <!-- 中：画布（流式，所见即所得） -->
      <div class="pce-stage">
        <div class="pce-stage-bar">
          <span class="pce-paper">{{ paperLabel }}</span>
          <span class="pce-hint">{{ blocks.length }} 个控件</span>
        </div>
        <div class="pce-paper-body">
          <div v-for="(b, i) in blocks" :key="b.id" class="pce-block"
               :class="{ on: selId === b.id }" @click.stop="selId = b.id">
            <span class="pce-block-op">
              <button class="pce-mini" title="上移" :disabled="i === 0" @click.stop="move(i, -1)">↑</button>
              <button class="pce-mini" title="下移" :disabled="i === blocks.length - 1" @click.stop="move(i, 1)">↓</button>
              <button class="pce-mini pce-mini-del" title="删除" @click.stop="removeAt(i)">×</button>
            </span>
            <div v-if="b.type === 'text'" :style="blockTextStyle(b)" v-text="b.text || '标题文字'"></div>
            <div v-else-if="b.type === 'field'" :style="blockTextStyle(b)">
              <span v-if="b.label" class="pce-flag">{{ b.label }}：</span>{{ sampleOf(b) }}
            </div>
            <div v-else-if="b.type === 'image'" :style="{ textAlign: b.align || 'left' }">
              <img v-if="b.src" :src="b.src" class="pce-img" :style="{ width: b.w ? b.w + 'mm' : '' }" alt="模板图片" />
              <span v-else class="pce-img-ph">图片（填地址后显示）</span>
            </div>
            <div v-else-if="b.type === 'table'" class="pce-tbl-wrap">
              <table class="pce-tbl">
                <thead><tr><th v-for="c in DEFAULT_COLS" :key="c">{{ c }}</th></tr></thead>
                <tbody>
                  <tr v-for="(it, idx) in SAMPLE_DATA.items" :key="idx">
                    <td v-for="(c, ci) in DEFAULT_COLS" :key="ci">{{ sampleCell(it, ci) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div v-if="!blocks.length" class="pce-empty">
            从左面加控件，这里是打印出来的样子
          </div>
        </div>
      </div>

      <!-- 右：属性 -->
      <div class="pce-side">
        <template v-if="sel">
          <div class="pce-sec">选中控件</div>
          <div class="pce-sel-name">{{ BLOCK_LABEL[sel.type] || '控件' }}</div>

          <label v-if="sel.type === 'text'" class="pce-f"><span>文字内容</span>
            <input v-model="sel.text" class="input" placeholder="如 送货单" />
          </label>

          <label v-if="sel.type === 'field'" class="pce-f"><span>字段</span>
            <select v-model="sel.token" class="input" @change="onFieldPick">
              <option v-for="f in allFields" :key="f.token" :value="f.token">{{ f.label }}</option>
            </select>
          </label>
          <label v-if="sel.type === 'field'" class="pce-f"><span>字段前文字</span>
            <input v-model="sel.label" class="input" placeholder="如 客户" />
          </label>

          <label v-if="sel.type === 'image'" class="pce-f"><span>图片地址</span>
            <input v-model="sel.src" class="input" placeholder="https://…" />
          </label>
          <label v-if="sel.type === 'image'" class="pce-f"><span>宽度 mm（留空自适应）</span>
            <input v-model.number="sel.w" class="input" type="number" min="0" step="1" />
          </label>

          <label class="pce-f"><span>字号（pt）</span>
            <input v-model.number="sel.fontSize" class="input" type="number" min="6" max="30" step="0.5" />
          </label>
          <label class="pce-f"><span>对齐</span>
            <select v-model="sel.align" class="input">
              <option value="left">左</option><option value="center">居中</option><option value="right">右</option>
            </select>
          </label>
          <label class="pce-f pce-check"><input v-model="sel.bold" type="checkbox" /><span>加粗</span></label>

          <button class="btn btn-ghost btn-sm pce-del" @click="removeSel">删除这个控件</button>
        </template>
        <template v-else>
          <div class="pce-sec">说明</div>
          <p class="pce-hint">点画布上的控件改它的属性。上下箭头调顺序，删除在控件右上角。</p>
          <div class="pce-sec">纸张</div>
          <p class="pce-hint">纸张在顶部选择；页边距去「打印设置 › 纸张与排版」统一调。</p>
        </template>
      </div>
    </div>

    <div v-if="err" class="pce-err" role="alert">{{ err }}</div>

    <template #footer>
      <button class="btn btn-ghost" @click="$emit('close')">取消</button>
      <button class="btn btn-primary" :disabled="saving" @click="submit">
        {{ saving ? '保存中…' : '保存模板' }}
      </button>
    </template>
  </Modal>

  <Modal :show="pvShow" :width="880" title="模板预览" @close="pvShow = false">
    <div class="pce-pv-bar">
      <span class="pce-hint">样张数据；实际打印替换成单据真实内容</span>
      <button class="btn btn-primary btn-sm" @click="printPv">
        <Icon name="print" :size="14" /> 打印
      </button>
    </div>
    <iframe ref="pvFrame" class="pce-pv-frame" :srcdoc="pvDoc"
            sandbox="allow-modals allow-same-origin" title="模板预览"></iframe>
  </Modal>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import { toast } from '../store'
import { printApi } from '../api/print.js'
import {
  DOC_TYPES, BLOCK_LABEL, buildFlowDocument, SAMPLE_DATA, resolveToken,
} from '../utils/printTemplateRender.js'

const props = defineProps({
  show: { type: Boolean, default: false },
  template: { type: Object, default: null },
  docType: { type: String, default: 'sale_order' },
  schema: { type: Object, default: null },
  constants: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['close', 'saved'])

const DEFAULT_COLS = ['行号', '商品名称', '规格', '数量', '单位', '单价', '金额']
const docTypeOpts = DOC_TYPES
const paperOpts = [
  { id: 'A4', name: 'A4' }, { id: 'A5', name: 'A5' },
  { id: '58mm', name: '58mm 热敏小票' }, { id: '80mm', name: '80mm 热敏小票' },
]

const saving = ref(false)
const err = ref('')
const selId = ref('')
const pvShow = ref(false)
const pvDoc = ref('')
const pvFrame = ref(null)
let uid = 1

const isEdit = computed(() => !!(props.template && props.template.id))
const form = reactive({ name: '', doc_type: 'sale_order', paper_size: 'A4', is_default: false })
const blocks = ref([])

const headerGroups = computed(() => (props.schema && props.schema.groups) || [])
const allFields = computed(() => {
  const out = []
  headerGroups.value.forEach(g => g.fields.forEach(f => out.push(f)))
  return out
})
const sel = computed(() => blocks.value.find(b => b.id === selId.value) || null)
const paperLabel = computed(() => (paperOpts.find(p => p.id === form.paper_size) || {}).name || form.paper_size)

function reset() {
  err.value = ''
  selId.value = ''
  const t = props.template || {}
  form.name = t.name || ''
  form.doc_type = t.doc_type || props.docType || 'sale_order'
  form.paper_size = t.paper_size || 'A4'
  form.is_default = !!t.is_default
  let bs = []
  try { bs = JSON.parse(t.blocks_json || '[]') } catch (e) { bs = [] }
  blocks.value = (Array.isArray(bs) ? bs : []).length
    ? bs.map(b => ({ ...b, id: b.id || nextId() }))
    : defaultBlocks()
}

function nextId() { return 'b' + (uid += 1) }

function defaultBlocks() {
  return [
    { id: nextId(), type: 'text', text: '送货单', fontSize: 18, align: 'center', bold: true },
    { id: nextId(), type: 'field', token: '$P{customer_name}', label: '客户', fontSize: 10, align: 'left' },
    { id: nextId(), type: 'table', fontSize: 10 },
  ]
}

watch(() => props.show, (v) => { if (v) { reset(); nextTick(() => { selId.value = '' }) } })

function addBlock(type) {
  const b = { id: nextId(), type, fontSize: type === 'text' ? 14 : 10, align: 'left', bold: false }
  if (type === 'text') b.text = '标题文字'
  if (type === 'field') { b.token = '$P{order_no}'; b.label = '单号' }
  if (type === 'image') b.src = ''
  if (type === 'table') b.fontSize = 10
  blocks.value.push(b)
  selId.value = b.id
}

function addFieldBlock(f) {
  const b = { id: nextId(), type: 'field', token: f.token, label: f.label, fontSize: 10, align: 'left' }
  blocks.value.push(b)
  selId.value = b.id
}

function onFieldPick() {
  if (!sel.value) return
  const hit = allFields.value.find(f => f.token === sel.value.token)
  if (hit) sel.value.label = hit.label
}

function move(i, delta) {
  const j = i + delta
  if (j < 0 || j >= blocks.value.length) return
  const arr = blocks.value.slice()
  const [x] = arr.splice(i, 1)
  arr.splice(j, 0, x)
  blocks.value = arr
}

function removeAt(i) { blocks.value.splice(i, 1) }
function removeSel() {
  blocks.value = blocks.value.filter(b => b.id !== selId.value)
  selId.value = ''
}

function blockTextStyle(b) {
  return {
    fontSize: `${Number(b.fontSize) || 10}pt`,
    textAlign: b.align || 'left',
    fontWeight: b.bold ? 700 : 400,
  }
}

function sampleOf(b) {
  return resolveToken(b.token, SAMPLE_DATA, props.constants) || '—'
}
function sampleCell(it, ci) {
  const keys = ['no', 'name', 'spec', 'quantity', 'unit', 'price', 'amount']
  return it[keys[ci]] != null ? it[keys[ci]] : ''
}

function doPreview() {
  pvDoc.value = buildFlowDocument(
    { ...form, print_mode: 'normal', blocks_json: JSON.stringify(blocks.value) },
    SAMPLE_DATA, props.constants,
  ) || '<!doctype html><body style="font-family:sans-serif;padding:6mm;color:gray">还没有加控件。</body>'
  pvShow.value = true
}
function printPv() {
  const w = pvFrame.value && pvFrame.value.contentWindow
  if (!w) return
  try { w.print() } catch (e) { toast('打印失败：' + (e.message || e), 'error') }
}

async function submit() {
  err.value = ''
  if (!String(form.name || '').trim()) { err.value = '请填写模板名称'; return }
  if (!blocks.value.length) { err.value = '至少加一个控件，否则打出来是白纸'; return }
  saving.value = true
  try {
    const payload = {
      name: String(form.name).trim(),
      doc_type: form.doc_type,
      paper_size: form.paper_size || 'A4',
      template_html: (props.template && props.template.template_html) || '',
      is_default: form.is_default ? '1' : '0',
      print_mode: 'normal',
      blocks_json: JSON.stringify(blocks.value.map(stripLocal)),
    }
    if (isEdit.value) await printApi.updateTemplate(props.template.id, payload)
    else await printApi.createTemplate(payload)
    emit('saved')
  } catch (e) {
    err.value = `保存失败：${e.message || e}`
  } finally {
    saving.value = false
  }
}

function stripLocal(b) {
  const { id, ...rest } = b
  return rest
}
</script>

<style scoped>
.req { color: var(--danger-txt) }
.pce-top { display: flex; gap: var(--sp-3); align-items: flex-end; flex-wrap: wrap; margin-bottom: var(--sp-3) }
.pce-top-ops { margin-left: auto }
.pce-main { display: grid; grid-template-columns: 180px minmax(0, 1fr) 210px; gap: var(--sp-3); min-height: 460px }
.pce-palette, .pce-side { border: 1px solid var(--line); border-radius: var(--radius); padding: var(--sp-3);
  max-height: 520px; overflow: auto; background: var(--surface) }
.pce-sec { font-size: var(--fs-sm); font-weight: 600; color: var(--t1); margin: var(--sp-2) 0 var(--sp-1) }
.pce-sec:first-child { margin-top: 0 }
.pce-hint { font-size: var(--fs-sm); color: var(--t3); line-height: var(--lh-normal); margin: 0 0 var(--sp-2) }
.pce-add { display: block; width: 100%; text-align: left; background: var(--surface-2); border: 1px solid var(--line);
  border-radius: var(--radius); padding: var(--sp-2); margin-bottom: var(--sp-1); font-size: var(--fs-sm);
  color: var(--t1); cursor: pointer }
.pce-add:hover { border-color: var(--brand); color: var(--brand) }
.pce-grp { margin-bottom: var(--sp-2) }
.pce-grp-hd { font-size: var(--fs-sm); color: var(--t2); margin-bottom: var(--sp-1) }
.pce-chip { display: block; width: 100%; text-align: left; background: none; border: none;
  padding: var(--sp-1) var(--sp-2); font-size: var(--fs-sm); color: var(--t2); cursor: pointer;
  border-radius: var(--radius) }
.pce-chip:hover { background: var(--surface-2); color: var(--brand) }
.pce-stage { display: flex; flex-direction: column; min-width: 0 }
.pce-stage-bar { display: flex; gap: var(--sp-3); align-items: baseline; margin-bottom: var(--sp-2) }
.pce-paper { font-size: var(--fs-sm); font-weight: 600; color: var(--t1) }
.pce-paper-body { flex: 1; overflow: auto; background: var(--surface-2); border: 1px solid var(--line);
  border-radius: var(--radius); padding: var(--sp-4) }
.pce-block { position: relative; background: #fff; border: 1px dashed transparent; border-radius: var(--radius);
  padding: var(--sp-1) var(--sp-2); margin-bottom: var(--sp-1); cursor: pointer }
.pce-block:hover { border-color: var(--line) }
.pce-block.on { border-color: var(--brand); box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.15) }
.pce-block-op { position: absolute; right: var(--sp-1); top: var(--sp-1); display: none; gap: var(--sp-1);
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 0 var(--sp-1) }
.pce-block.on .pce-block-op, .pce-block:hover .pce-block-op { display: flex }
.pce-mini { background: none; border: none; cursor: pointer; color: var(--t2); font-size: var(--fs-sm);
  padding: 0 var(--sp-1) }
.pce-mini:disabled { color: var(--line); cursor: not-allowed }
.pce-mini-del { color: var(--danger-txt) }
.pce-flag { color: var(--t3) }
.pce-img { max-width: 100%; }
.pce-img-ph { display: inline-block; padding: var(--sp-2) var(--sp-3); border: 1px dashed var(--line);
  color: var(--t3); font-size: var(--fs-sm); border-radius: var(--radius) }
.pce-tbl-wrap { overflow-x: auto }
.pce-tbl { width: 100%; border-collapse: collapse; font-size: var(--fs-sm) }
.pce-tbl th, .pce-tbl td { border: 1px solid var(--line); padding: var(--sp-1) var(--sp-2); text-align: left }
.pce-tbl th { background: var(--surface-2); font-weight: 600 }
.pce-empty { padding: var(--sp-6); text-align: center; color: var(--t3); font-size: var(--fs-sm);
  background: #fff; border: 1px dashed var(--line); border-radius: var(--radius) }
.pce-f { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-2);
  font-size: var(--fs-sm); color: var(--t2) }
.pce-check { flex-direction: row; align-items: center; gap: var(--sp-2); cursor: pointer }
.pce-sel-name { font-size: var(--fs-sm); color: var(--brand); margin-bottom: var(--sp-2) }
.pce-del { color: var(--danger-txt) }
.pce-err { color: var(--danger-txt); font-size: var(--fs-sm); margin-top: var(--sp-2) }
.pce-pv-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-2) }
.pce-pv-frame { width: 100%; height: 520px; border: 1px solid var(--line); border-radius: var(--radius); background: #fff }
@media (max-width: 1000px) { .pce-main { grid-template-columns: 1fr } }
</style>
