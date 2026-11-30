<template>
  <!-- 套打编辑器（v1017）—— 对应舟谱「模板设置」里的老式套打编辑器。
       针式预印刷三联单专用：206×117mm 画布、mm 绝对定位、固定明细行数。
       四类占位沿用舟谱语义：$P 单据字段 / $T 合计 / $F 明细列 / $Z 打印常量。 -->
  <Modal :show="show" :width="1180" :title="isEdit ? '编辑套打模板' : '新建套打模板'" @close="$emit('close')">
    <div class="pde-top">
      <label class="pde-f"><span>模板名称 <b class="req">*</b></span>
        <input v-model="form.name" class="input" aria-label="模板名称" placeholder="如 中百[套打]">
      </label>
      <label class="pde-f"><span>单据类型</span>
        <select v-model="form.doc_type" class="input" aria-label="单据类型">
          <option v-for="t in docTypeOpts" :key="t.key" :value="t.key">{{ t.label }}</option>
        </select>
      </label>
      <label class="pde-f pde-check">
        <input type="checkbox" v-model="form.is_default">
        <span>设为默认模板</span>
      </label>
      <div class="pde-top-ops">
        <button class="btn btn-ghost btn-sm" @click="doPreview">
          <Icon name="fullscreen" :size="14" /> 预览
        </button>
        <button class="btn btn-ghost btn-sm" :disabled="!elements.length" @click="clearAll">清空元素</button>
      </div>
    </div>

    <div class="pde-main">
      <!-- 左：可拖字段 -->
      <div class="pde-fields">
        <div class="pde-sec">单据字段</div>
        <p class="pde-hint">点一下或拖到画布上</p>
        <div v-for="g in headerGroups" :key="g.group" class="pde-grp">
          <div class="pde-grp-hd">{{ g.group }}</div>
          <button v-for="f in g.fields" :key="f.key" type="button" class="pde-chip"
                  draggable="true" @dragstart="onFieldDrag($event, 'P', f)"
                  @click="addElement('P', f)">
            <i class="pde-dot">{{ f.token.slice(1, 2) }}</i>{{ f.label }}
          </button>
        </div>

        <div class="pde-sec">明细列</div>
        <p class="pde-hint">拖 2 个以上才成表格</p>
        <div class="pde-grp">
          <button v-for="f in itemFields" :key="f.key" type="button" class="pde-chip"
                  draggable="true" @dragstart="onFieldDrag($event, 'F', f)"
                  @click="addElement('F', f)">
            <i class="pde-dot">F</i>{{ f.label }}
          </button>
        </div>

        <div class="pde-sec">
          打印常量
          <span class="pde-sec-tip">共 {{ constantsList.length }} 条</span>
        </div>
        <p v-if="!constantsList.length" class="pde-hint">
          还没有常量。到「打印常量」里先添加（如 中百 = 500753），这里才能拖。
        </p>
        <div v-else class="pde-grp">
          <button v-for="c in constantsList" :key="c.key" type="button" class="pde-chip"
                  draggable="true" @dragstart="onFieldDrag($event, 'Z', c)"
                  @click="addElement('Z', c)">
            <i class="pde-dot">Z</i>{{ c.key }}
          </button>
        </div>

        <div class="pde-sec">其他</div>
        <div class="pde-grp">
          <button type="button" class="pde-chip" @click="addText">＋ 固定文字</button>
        </div>
      </div>

      <!-- 中：画布 -->
      <div class="pde-stage">
        <div class="pde-stage-bar">
          <span class="pde-mm">{{ form.paper_w }} × {{ form.paper_h }} mm</span>
          <span class="pde-mm-sub">画布 1:{{ (scale * 100).toFixed(0) }}%</span>
          <span class="pde-mm-sub">已放 {{ elements.length }} 个元素</span>
        </div>
        <div class="pde-scroll">
          <div class="pde-holder" :style="holderStyle">
            <div ref="canvasEl" class="pde-canvas" :style="canvasStyle"
                 @dragover.prevent @drop.prevent="onDrop" @click="selId = ''">
              <img v-if="form.bg_image" class="pde-bg" :src="form.bg_image"
                   :style="{ opacity: Number(form.bg_opacity) / 100 }" alt="背景图" />
              <div v-for="el in elements" :key="el.id" class="pde-el"
                   :class="{ on: selId === el.id, f: el.type === 'F' }"
                   :style="elStyle(el)" @click.stop="selId = el.id"
                   @mousedown.stop="startDrag($event, el)">
                <span class="pde-el-badge">{{ badgeOf(el) }}</span>
                <span class="pde-el-txt">{{ previewText(el) }}</span>
              </div>
              <div v-if="!elements.length" class="pde-empty">
                从左侧点或拖字段到这里<br /><small>套打靠 mm 精确定位，位置即印出来的位置</small>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 右：属性 / 纸张 -->
      <div class="pde-side">
        <template v-if="sel">
          <div class="pde-sec">选中元素</div>
          <div class="pde-sel-name">{{ badgeOf(sel) }} · {{ selLabel(sel) }}</div>
          <label class="pde-f"><span>字号（pt）</span>
            <input v-model.number="sel.fontSize" class="input" type="number" min="5" max="24" step="0.5" />
          </label>
          <label class="pde-f"><span>对齐</span>
            <select v-model="sel.align" class="input">
              <option value="left">左</option><option value="center">居中</option><option value="right">右</option>
            </select>
          </label>
          <label class="pde-f pde-check">
            <input v-model="sel.bold" type="checkbox" /><span>加粗</span>
          </label>
          <div class="pde-f2">
            <label class="pde-f"><span>宽 mm</span>
              <input v-model.number="sel.w" class="input" type="number" min="4" step="1" />
            </label>
            <label class="pde-f"><span>高 mm</span>
              <input v-model.number="sel.h" class="input" type="number" min="3" step="1" />
            </label>
          </div>
          <div class="pde-f2">
            <label class="pde-f"><span>X mm</span>
              <input v-model.number="sel.x" class="input" type="number" step="0.5" />
            </label>
            <label class="pde-f"><span>Y mm</span>
              <input v-model.number="sel.y" class="input" type="number" step="0.5" />
            </label>
          </div>
          <label v-if="sel.type === 'text'" class="pde-f"><span>文字内容</span>
            <input v-model="sel.text" class="input" placeholder="固定文字" />
          </label>
          <button class="btn btn-ghost btn-sm pde-del" @click="removeSel">删除这个元素</button>
        </template>
        <template v-else>
          <div class="pde-sec">纸张设置</div>
          <label class="pde-f"><span>规格预设</span>
            <select class="input" :value="presetKey" @change="applyPreset($event.target.value)">
              <option v-for="p in DOT_PRESETS" :key="p.key" :value="p.key">{{ p.label }}</option>
            </select>
          </label>
          <div class="pde-f2">
            <label class="pde-f"><span>宽 mm</span>
              <input v-model.number="form.paper_w" class="input" type="number" min="50" step="1" />
            </label>
            <label class="pde-f"><span>高 mm</span>
              <input v-model.number="form.paper_h" class="input" type="number" min="50" step="1" />
            </label>
          </div>
          <div class="pde-f2">
            <label class="pde-f"><span>上边距 mm</span>
              <input v-model.number="form.margin_top" class="input" type="number" min="0" step="1" />
            </label>
            <label class="pde-f"><span>下边距 mm</span>
              <input v-model.number="form.margin_bottom" class="input" type="number" min="0" step="1" />
            </label>
          </div>
          <div class="pde-f2">
            <label class="pde-f"><span>左边距 mm</span>
              <input v-model.number="form.margin_left" class="input" type="number" min="0" step="1" />
            </label>
            <label class="pde-f"><span>右边距 mm</span>
              <input v-model.number="form.margin_right" class="input" type="number" min="0" step="1" />
            </label>
          </div>
          <div class="pde-f2">
            <label class="pde-f"><span>高度偏移 mm</span>
              <input v-model.number="form.height_offset" class="input" type="number" step="0.5" />
            </label>
            <label class="pde-f"><span>明细固定行数</span>
              <input v-model.number="form.detail_rows" class="input" type="number" min="0" max="30" step="1" />
            </label>
          </div>
          <label class="pde-f"><span>背景图地址</span>
            <input v-model="form.bg_image" class="input" placeholder="https://…（可留空）" />
          </label>
          <label class="pde-f"><span>背景透明度 {{ form.bg_opacity }}%</span>
            <input v-model.number="form.bg_opacity" type="range" min="0" max="100" step="5" />
          </label>
          <label class="pde-f pde-check">
            <input v-model="form.print_qrcode" type="checkbox" /><span>打印二维码</span>
          </label>
          <label v-if="form.print_qrcode" class="pde-f"><span>二维码内容</span>
            <input v-model="form.qr_content" class="input" placeholder="留空则用单号" />
          </label>
          <p class="pde-hint">纸张高度偏移用于微调连续纸走纸位置，印偏了改这里。</p>
        </template>
      </div>
    </div>

    <div v-if="err" class="pde-err" role="alert">{{ err }}</div>

    <template #footer>
      <button class="btn btn-ghost" @click="$emit('close')">取消</button>
      <button class="btn btn-primary" :disabled="saving" @click="submit">
        {{ saving ? '保存中…' : '保存模板' }}
      </button>
    </template>
  </Modal>

  <!-- 本地预览：用同一套渲染规则出稿，不依赖后端 -->
  <Modal :show="pvShow" :width="900" title="套打预览" @close="pvShow = false">
    <div class="pde-pv-bar">
      <span class="pde-hint">样张数据；实际打印替换成单据真实内容</span>
      <button class="btn btn-primary btn-sm" @click="printPv">
        <Icon name="print" :size="14" /> 打印
      </button>
    </div>
    <iframe ref="pvFrame" class="pde-pv-frame" :srcdoc="pvDoc"
            sandbox="allow-modals allow-same-origin" title="套打预览"></iframe>
  </Modal>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import { toast } from '../store'
import { printApi } from '../api/print.js'
import {
  DOC_TYPES, DOT_PRESETS, buildDotDocument, SAMPLE_DATA, fieldLabel,
} from '../utils/printTemplateRender.js'

const props = defineProps({
  show: { type: Boolean, default: false },
  template: { type: Object, default: null },
  docType: { type: String, default: 'sale_order' },
  schema: { type: Object, default: null },      // {groups, item_fields, constant_fields}
  constants: { type: Object, default: () => ({}) }, // {中百: '500753'}
})
const emit = defineEmits(['close', 'saved'])

const MM_PX = 96 / 25.4
const docTypeOpts = DOC_TYPES
const canvasEl = ref(null)
const scale = ref(1)
const selId = ref('')
const saving = ref(false)
const err = ref('')
const pvShow = ref(false)
const pvDoc = ref('')
const pvFrame = ref(null)
let uid = 1

const isEdit = computed(() => !!(props.template && props.template.id))

const form = reactive({
  name: '', doc_type: 'sale_order', is_default: false,
  paper_w: 206, paper_h: 117,
  margin_top: 0, margin_right: 0, margin_bottom: 0, margin_left: 0,
  height_offset: 0, detail_rows: 6,
  bg_image: '', bg_opacity: 100, print_qrcode: false, qr_content: '',
})

const elements = ref([])

const headerGroups = computed(() => {
  const gs = (props.schema && props.schema.groups) || []
  // 合计组（T）单独标注，但同为「单据字段」类，落元素时按 prefix 区分
  return gs
})
const itemFields = computed(() => (props.schema && props.schema.item_fields) || [])
const constantsList = computed(() => (props.schema && props.schema.constant_fields) || [])

const sel = computed(() => elements.value.find(e => e.id === selId.value) || null)

const presetKey = computed(() => {
  const hit = DOT_PRESETS.find(p => p.w === Number(form.paper_w) && p.h === Number(form.paper_h))
  return hit ? hit.key : 'custom'
})

const holderStyle = computed(() => ({
  width: `${form.paper_w * MM_PX * scale.value}px`,
  height: `${form.paper_h * MM_PX * scale.value}px`,
}))
const canvasStyle = computed(() => ({
  width: `${form.paper_w}mm`,
  height: `${form.paper_h}mm`,
  padding: `${form.margin_top}mm ${form.margin_right}mm ${form.margin_bottom}mm ${form.margin_left}mm`,
  transform: `scale(${scale.value})`,
  transformOrigin: 'top left',
}))

function elStyle(el) {
  return {
    left: `${el.x}mm`, top: `${el.y}mm`, width: `${el.w}mm`, minHeight: `${el.h}mm`,
    fontSize: `${el.fontSize}pt`, textAlign: el.align || 'left',
    fontWeight: el.bold ? 700 : 400,
  }
}

function badgeOf(el) {
  if (el.type === 'F') return '明细'
  if (el.type === 'Z') return '常量'
  if (el.type === 'T') return '合计'
  if (el.type === 'P') return '字段'
  return '文字'
}

function selLabel(el) {
  if (el.type === 'text') return el.text || '固定文字'
  return el.label || fieldLabel(el.field) || el.field || ''
}

function previewText(el) {
  if (el.type === 'text') return el.text || '固定文字'
  if (el.type === 'F') return `{${fieldLabel(el.field)}}`
  if (el.type === 'Z') return `{${el.field}}`
  const v = SAMPLE_DATA[el.field]
  return `{${fieldLabel(el.field)}}${v != null ? ' ' + v : ''}`
}

function reset() {
  err.value = ''
  selId.value = ''
  const t = props.template || {}
  form.name = t.name || ''
  form.doc_type = t.doc_type || props.docType || 'sale_order'
  form.is_default = !!t.is_default
  form.paper_w = Number(t.paper_w) || 206
  form.paper_h = Number(t.paper_h) || 117
  form.margin_top = Number(t.margin_top) || 0
  form.margin_right = Number(t.margin_right) || 0
  form.margin_bottom = Number(t.margin_bottom) || 0
  form.margin_left = Number(t.margin_left) || 0
  form.height_offset = Number(t.height_offset) || 0
  form.detail_rows = Number(t.detail_rows) || 0
  form.bg_image = t.bg_image || ''
  form.bg_opacity = Number(t.bg_opacity ?? 100)
  form.print_qrcode = !!t.print_qrcode
  form.qr_content = t.qr_content || ''
  let els = []
  try { els = JSON.parse(t.elements_json || '[]') } catch (e) { els = [] }
  elements.value = (Array.isArray(els) ? els : []).map(e => ({ ...e, id: e.id || nextId() }))
  nextTick(fitScale)
}

function nextId() { return 'e' + (uid += 1) }

watch(() => props.show, (v) => { if (v) { reset(); nextTick(fitScale) } })

function fitScale() {
  const host = canvasEl.value
  if (!host) return
  const avail = (host.parentElement && host.parentElement.parentElement)
    ? host.parentElement.parentElement.clientWidth - 8
    : 760
  const need = form.paper_w * MM_PX
  scale.value = Math.max(0.35, Math.min(1, avail / need || 1))
}

function applyPreset(key) {
  const p = DOT_PRESETS.find(x => x.key === key)
  if (!p || p.key === 'custom') return
  form.paper_w = p.w
  form.paper_h = p.h
  nextTick(fitScale)
}

function mkEl(type, f, x, y) {
  return {
    id: nextId(), type,
    field: (type === 'text') ? '' : (f.key || ''),
    token: f.token || '',
    text: type === 'text' ? '固定文字' : '',
    x: Number(x), y: Number(y),
    w: type === 'F' ? 24 : 40,
    h: 6, fontSize: 9, align: type === 'F' ? 'center' : 'left', bold: false,
  }
}

function addElement(type, f) {
  // 点击添加：按已用位置往下排，避免叠在一起
  const y = 5 + elements.value.filter(e => e.type === type).length * 7
  const el = mkEl(type, f, 8, Math.min(y, Math.max(5, form.paper_h - 10)))
  elements.value.push(el)
  selId.value = el.id
}

function addText() {
  const el = mkEl('text', {}, 8, 6)
  el.text = '固定文字'
  elements.value.push(el)
  selId.value = el.id
}

let dragField = null
function onFieldDrag(e, type, f) {
  dragField = { type, f }
  try { e.dataTransfer.setData('text/plain', f.key || '') } catch (err) { /* 老浏览器忽略 */ }
}

function onDrop(e) {
  const type = dragField ? dragField.type : 'P'
  const f = dragField ? dragField.f : { key: '', token: '' }
  dragField = null
  const host = canvasEl.value
  if (!host) return
  const r = host.getBoundingClientRect()
  const xPx = (e.clientX - r.left) / scale.value
  const yPx = (e.clientY - r.top) / scale.value
  const x = Math.max(0, +(xPx / MM_PX).toFixed(1))
  const y = Math.max(0, +(yPx / MM_PX).toFixed(1))
  const el = mkEl(type, f, x, y)
  elements.value.push(el)
  selId.value = el.id
}

let drag = null
function startDrag(e, el) {
  selId.value = el.id
  drag = { id: el.id, sx: e.clientX, sy: e.clientY, ox: Number(el.x) || 0, oy: Number(el.y) || 0 }
  window.addEventListener('mousemove', onDragMove)
  window.addEventListener('mouseup', onDragUp)
}
function onDragMove(e) {
  if (!drag) return
  const el = elements.value.find(x => x.id === drag.id)
  if (!el) return
  const dx = (e.clientX - drag.sx) / scale.value / MM_PX
  const dy = (e.clientY - drag.sy) / scale.value / MM_PX
  el.x = Math.max(0, +(drag.ox + dx).toFixed(1))
  el.y = Math.max(0, +(drag.oy + dy).toFixed(1))
}
function onDragUp() {
  drag = null
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragUp)
}
onBeforeUnmount(onDragUp)

function removeSel() {
  elements.value = elements.value.filter(e => e.id !== selId.value)
  selId.value = ''
}
function clearAll() {
  elements.value = []
  selId.value = ''
}

function doPreview() {
  pvDoc.value = buildDotDocument(
    { ...form, print_mode: 'dot', elements_json: JSON.stringify(elements.value) },
    SAMPLE_DATA, props.constants,
  ) || '<!doctype html><body style="font-family:sans-serif;padding:6mm;color:gray">还没有放任何元素，画布是空的。</body>'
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
  saving.value = true
  try {
    const payload = {
      name: String(form.name).trim(),
      doc_type: form.doc_type,
      paper_size: 'custom',
      // 🔴 PUT 是整字段覆盖：template_html 必须带原值，否则老 HTML 兜底内容被清空
      template_html: (props.template && props.template.template_html) || '',
      is_default: form.is_default ? '1' : '0',
      print_mode: 'dot',
      paper_w: Number(form.paper_w) || 206,
      paper_h: Number(form.paper_h) || 117,
      margin_top: Number(form.margin_top) || 0,
      margin_right: Number(form.margin_right) || 0,
      margin_bottom: Number(form.margin_bottom) || 0,
      margin_left: Number(form.margin_left) || 0,
      height_offset: Number(form.height_offset) || 0,
      detail_rows: Number(form.detail_rows) || 0,
      bg_image: form.bg_image || '',
      bg_opacity: Number(form.bg_opacity ?? 100),
      print_qrcode: form.print_qrcode ? 1 : 0,
      qr_content: form.qr_content || '',
      elements_json: JSON.stringify(elements.value.map(stripLocal)),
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

function stripLocal(e) {
  const { id, ...rest } = e
  return rest
}
</script>

<style scoped>
.req { color: var(--danger-txt) }
.pde-top { display: flex; gap: var(--sp-3); align-items: flex-end; flex-wrap: wrap; margin-bottom: var(--sp-3) }
.pde-top-ops { margin-left: auto; display: flex; gap: var(--sp-2) }
.pde-main { display: grid; grid-template-columns: 190px minmax(0, 1fr) 220px; gap: var(--sp-3); min-height: 460px }
.pde-fields, .pde-side { border: 1px solid var(--line); border-radius: var(--radius); padding: var(--sp-3);
  max-height: 520px; overflow: auto; background: var(--surface) }
.pde-sec { font-size: var(--fs-sm); font-weight: 600; color: var(--t1); margin: var(--sp-2) 0 var(--sp-1);
  display: flex; align-items: baseline; gap: var(--sp-2) }
.pde-sec:first-child { margin-top: 0 }
.pde-sec-tip { font-size: var(--fs-sm); font-weight: 400; color: var(--t3) }
.pde-hint { font-size: var(--fs-sm); color: var(--t3); line-height: var(--lh-normal); margin: 0 0 var(--sp-2) }
.pde-grp { margin-bottom: var(--sp-2) }
.pde-grp-hd { font-size: var(--fs-sm); color: var(--t2); margin-bottom: var(--sp-1) }
.pde-chip { display: flex; align-items: center; gap: var(--sp-1); width: 100%; text-align: left;
  background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--radius);
  padding: var(--sp-1) var(--sp-2); margin-bottom: var(--sp-1); font-size: var(--fs-sm);
  color: var(--t1); cursor: grab }
.pde-chip:hover { border-color: var(--brand) }
.pde-dot { font-style: normal; font-size: var(--fs-sm); color: var(--brand); font-weight: 600; width: 12px }
.pde-stage { display: flex; flex-direction: column; min-width: 0 }
.pde-stage-bar { display: flex; gap: var(--sp-3); align-items: baseline; margin-bottom: var(--sp-2) }
.pde-mm { font-size: var(--fs-sm); color: var(--t1); font-weight: 600 }
.pde-mm-sub { font-size: var(--fs-sm); color: var(--t3) }
.pde-scroll { flex: 1; overflow: auto; background: var(--surface-2); border: 1px solid var(--line);
  border-radius: var(--radius); padding: var(--sp-2) }
.pde-holder { position: relative; overflow: hidden }
.pde-canvas { position: relative; background: #fff; box-sizing: border-box; overflow: hidden;
  background-image:
    repeating-linear-gradient(to right, var(--line) 0, var(--line) 0.2mm, transparent 0.2mm, transparent 10mm),
    repeating-linear-gradient(to bottom, var(--line) 0, var(--line) 0.2mm, transparent 0.2mm, transparent 10mm);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12) }
.pde-bg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none }
.pde-el { position: absolute; box-sizing: border-box; border: 1px dashed var(--brand); cursor: move;
  background: rgba(15, 118, 110, 0.06); overflow: hidden; white-space: nowrap; padding: 0 1mm }
.pde-el.f { border-style: dotted; background: rgba(217, 119, 6, 0.08); border-color: var(--brand) }
.pde-el.on { border-width: 2px; box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.18) }
.pde-el-badge { position: absolute; left: 0; top: 0; font-size: 0.55em; color: var(--brand);
  background: var(--surface-2); padding: 0 1mm; line-height: var(--lh-tight) }
.pde-el-txt { display: block; margin-top: 2.6mm; color: var(--t1); overflow: hidden; text-overflow: ellipsis }
.pde-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: center; font-size: var(--fs-sm); color: var(--t3); text-align: center; gap: var(--sp-1) }
.pde-side .pde-f { margin-bottom: var(--sp-2) }
.pde-f { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--t2) }
.pde-f2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-2) }
.pde-check { flex-direction: row; align-items: center; gap: var(--sp-2); cursor: pointer }
.pde-sel-name { font-size: var(--fs-sm); color: var(--brand); margin-bottom: var(--sp-2) }
.pde-del { color: var(--danger-txt); margin-top: var(--sp-2) }
.pde-err { color: var(--danger-txt); font-size: var(--fs-sm); margin-top: var(--sp-2) }
.pde-pv-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-2) }
.pde-pv-frame { width: 100%; height: 520px; border: 1px solid var(--line); border-radius: var(--radius); background: #fff }
@media (max-width: 1100px) { .pde-main { grid-template-columns: 1fr } }
</style>
