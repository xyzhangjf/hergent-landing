<template>
  <!-- M2 · 模板预览：iframe 展示后端渲染并清洗后的 HTML + 浏览器打印。
       双保险：后端 _sanitize_html 去脚本 + iframe 不给 allow-scripts。
       v1019：给 allow-same-origin 是必要的 —— 否则父页读 contentWindow 会 SecurityError，
       三个打印入口全部打不出纸；同源但不给脚本，安全边界仍然成立。 -->
  <Modal :show="show" :width="820" :title="title" @close="$emit('close')">
    <div class="ppv-bar">
      <span class="ppv-hint">预览用样例数据；实际打印会替换成单据真实内容</span>
      <button class="btn btn-primary btn-sm" @click="doPrint">
        <Icon name="print" :size="14" /> 打印预览
      </button>
    </div>
    <div v-if="loading" class="ppv-loading">正在生成预览…</div>
    <div v-else-if="err" class="ppv-err" role="alert">{{ err }}</div>
    <iframe v-else ref="frame" class="ppv-frame" :srcdoc="doc"
            sandbox="allow-modals allow-same-origin" title="打印模板预览"></iframe>
  </Modal>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'

const props = defineProps({
  show: { type: Boolean, default: false },
  html: { type: String, default: '' },     // 后端渲染后的 HTML
  paper: { type: Object, default: null },  // 纸张设置（打印设置 paper 段）
  title: { type: String, default: '模板预览' },
})
const emit = defineEmits(['close'])

const frame = ref(null)
const loading = ref(false)
const err = ref('')

// 拼接完整 HTML 文档，注入 @page 纸张与页边距。
// 🔴 套打模板（v1017）渲染出的 HTML 自带 `@page{size:206mm 117mm}`，
//    这里再注入一次会互相打架（后写的覆盖前者 ⇒ 三联单被打成 A4）。带 @page 就原样用。
const doc = computed(() => {
  const p = props.paper || {}
  const size = p.default_paper || 'A4'
  const orientation = p.orientation === 'landscape' ? 'landscape' : 'portrait'
  let margin = '10mm'
  if (p.print_type === 'margin' || p.print_type === 'custom') {
    const t = num(p.margin_top, 10), r = num(p.margin_right, 10)
    const b = num(p.margin_bottom, 10), l = num(p.margin_left, 10)
    margin = `${t}mm ${r}mm ${b}mm ${l}mm`
  } else if (p.print_type === 'none') {
    margin = '0'
  }
  const ownPage = /@page/.test(props.html || '')
  const pageCss = ownPage ? '' : `@page { size: ${size} ${orientation}; margin: ${margin}; }`
  const footerCss = (!ownPage && p.print_page_no) ? `body::after { content: counter(page); }` : ''
  return `<!doctype html><html><head><meta charset="utf-8"><style>${pageCss}\n${footerCss}\nbody{margin:0}\n</style></head><body>${props.html || ''}</body></html>`
})

function num(v, dflt) {
  const n = Number(v)
  return Number.isFinite(n) ? n : dflt
}

watch(() => props.show, (v) => {
  if (!v) return
  loading.value = false
  err.value = ''
  if (!props.html) { err.value = '没有可预览的内容'; return }
})

function doPrint() {
  const w = frame.value && frame.value.contentWindow
  if (!w) return
  try {
    if (w.document && w.document.readyState === 'loading') {
      w.addEventListener('load', () => w.print(), { once: true })
    } else {
      w.print()
    }
  } catch (e) {
    err.value = `打印失败：${e.message || e}`
  }
}
</script>

<style scoped>
.ppv-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-3) }
.ppv-hint { font-size: var(--fs-sm); color: var(--t3) }
.ppv-frame { width: 100%; height: 560px; border: 1px solid var(--line); border-radius: var(--radius); background: #fff }
.ppv-loading, .ppv-err { padding: var(--sp-6); text-align: center; font-size: var(--fs-base); color: var(--t3) }
.ppv-err { color: var(--danger-txt) }
</style>
