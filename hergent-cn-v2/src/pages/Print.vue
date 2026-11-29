<template>
  <div class="page page-default">
    <div class="page-hd split">
      <div>
        <h1>打印</h1>
        <span class="page-sub">打印设置、单据模板与打印记录 · 设置仅老板/管理员可改</span>
      </div>
      <span v-if="tab === 'settings'" class="tag">{{ hasDirty ? '有未保存修改' : '已保存' }}</span>
    </div>

    <!-- ============ 打印设置（M1 已落地） ============ -->
    <template v-if="tab === 'settings'">
      <div v-if="loading" class="card"><div class="skel-line" style="margin:var(--sp-4)"></div><div class="skel-line" style="margin:var(--sp-4)"></div></div>
      <div v-else-if="error" class="card state-error">
        {{ error }}
        <button class="btn btn-sm btn-ghost" style="margin-left:var(--sp-3)" @click="loadConfig">重试</button>
      </div>
      <template v-else>
        <!-- 手机版打印 -->
        <div class="card pr-card">
          <div class="panel-hd">
            <b>手机版打印</b>
            <span class="page-sub">小程序 / 手机打印单据时带上的内容</span>
          </div>
          <div class="pr-grid">
            <label class="pr-fld check">
              <input type="checkbox" v-model="draft.mobile.print_phone" @change="mark('mobile')">
              <span>打印手机号</span>
            </label>
            <label class="pr-fld check">
              <input type="checkbox" v-model="draft.mobile.print_time_count" @change="mark('mobile')">
              <span>打印时间和打印次数</span>
            </label>
            <label class="pr-fld">
              <span class="pr-lb">页头文字</span>
              <input class="input" v-model="draft.mobile.header_text" @input="mark('mobile')" placeholder="例如：湖北福宝商贸有限公司">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">页尾文字 1</span>
              <input class="input" v-model="draft.mobile.footer_text_1" @input="mark('mobile')" placeholder="例如：售后电话：18671058882">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">页尾文字 2</span>
              <input class="input" v-model="draft.mobile.footer_text_2" @input="mark('mobile')" placeholder="选填">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">页头图片地址</span>
              <input class="input" v-model="draft.mobile.header_image" @input="mark('mobile')" placeholder="选填，图片链接">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">页尾图片地址</span>
              <input class="input" v-model="draft.mobile.footer_image" @input="mark('mobile')" placeholder="选填，图片链接">
            </label>
          </div>

          <!-- 分享模板映射（v1018）：手机开单后分享给客户时套用哪个模板 -->
          <div class="pr-block">
            <div class="pr-block-hd">分享模板</div>
            <p class="pr-note">
              手机开单后分享给客户看的单子，按单据类型套用哪个模板。不选就用该类型的默认模板。
            </p>
            <div class="pr-grid">
              <label v-for="s in SHARE_MAP" :key="s.key" class="pr-fld">
                <span class="pr-lb">{{ s.label }}分享模板</span>
                <select class="input" v-model="draft.mobile.doc_template_map[s.key]" @change="mark('mobile')">
                  <option value="">不指定（用默认模板）</option>
                  <option v-for="t in mapOptions(s.key)" :key="t.id" :value="t.id">{{ t.name }}</option>
                </select>
              </label>
            </div>
            <p v-if="!templates.length" class="pr-note">
              这里没读到模板。先到「打印模板」页确认该单据类型下已有模板，再回来选。
            </p>
          </div>

          <div class="pr-ft">
            <button class="btn btn-primary btn-sm" :disabled="saving.mobile || !dirty.mobile" @click="save('mobile')">
              {{ saving.mobile ? '保存中…' : '保存手机版' }}
            </button>
            <span v-if="savedAt.mobile" class="pr-saved">已保存 {{ savedAt.mobile }}</span>
          </div>
        </div>

        <!-- 电脑版打印 -->
        <div class="card pr-card">
          <div class="panel-hd">
            <b>电脑版打印信息</b>
            <span class="page-sub">打印在单据上的商铺信息</span>
          </div>
          <div class="pr-grid">
            <label class="pr-fld">
              <span class="pr-lb">商铺名称</span>
              <input class="input" v-model="draft.desktop.shop_name" @input="mark('desktop')" placeholder="打印在单据页头">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">公司地址</span>
              <input class="input" v-model="draft.desktop.company_address" @input="mark('desktop')" placeholder="打印在单据页头或页尾">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">订货电话</span>
              <input class="input" v-model="draft.desktop.order_phone" @input="mark('desktop')" placeholder="打印在单据页头或页尾">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">价格小数位数</span>
              <input class="input" type="number" min="0" max="4" v-model.number="draft.desktop.price_decimals" @input="mark('desktop')">
            </label>
          </div>
          <div class="pr-ft">
            <button class="btn btn-primary btn-sm" :disabled="saving.desktop || !dirty.desktop" @click="save('desktop')">
              {{ saving.desktop ? '保存中…' : '保存电脑版' }}
            </button>
            <span v-if="savedAt.desktop" class="pr-saved">已保存 {{ savedAt.desktop }}</span>
          </div>
        </div>

        <!-- 纸张设置（v1018：单据打印 / 报表打印两套，各存一份、互不覆盖） -->
        <div class="card pr-card">
          <div class="panel-hd">
            <b>纸张设置</b>
            <span class="page-sub">单据打印与报表打印各存一套，改一个不影响另一个</span>
          </div>
          <div class="pr-subtabs" role="tablist">
            <button v-for="t in PAPER_TABS" :key="t.key" class="pr-subtab"
                    :class="{ on: paperTab === t.key }" role="tab"
                    :aria-selected="paperTab === t.key" @click="paperTab = t.key">
              {{ t.label }}
            </button>
          </div>
          <div class="pr-grid">
            <label class="pr-fld">
              <span class="pr-lb">纸张大小</span>
              <select class="input" v-model="draft.paper[paperTab].default_paper" @change="mark('paper')">
                <option v-for="s in paperSizes" :key="s.id" :value="s.id">{{ s.name }}</option>
                <option v-if="!paperSizes.length" value="A4">A4</option>
              </select>
            </label>
            <label class="pr-fld">
              <span class="pr-lb">纸张方向</span>
              <select class="input" v-model="draft.paper[paperTab].orientation" @change="mark('paper')">
                <option value="portrait">竖向</option>
                <option value="landscape">横向</option>
              </select>
            </label>
            <label class="pr-fld">
              <span class="pr-lb">打印类型</span>
              <select class="input" v-model="draft.paper[paperTab].print_type" @change="mark('paper')">
                <option value="none">无边距</option>
                <option value="margin">有边距</option>
                <option value="custom">自定义</option>
              </select>
            </label>
            <label class="pr-fld check">
              <input type="checkbox" v-model="draft.paper[paperTab].print_page_no" @change="mark('paper')">
              <span>打印页码</span>
            </label>
            <label class="pr-fld check">
              <input type="checkbox" v-model="draft.paper[paperTab].repeat_header" @change="mark('paper')">
              <span>每页打印表头</span>
            </label>
          </div>
          <div class="pr-grid" v-if="draft.paper[paperTab].print_type !== 'none'">
            <label class="pr-fld">
              <span class="pr-lb">上边距（毫米）</span>
              <input class="input" type="number" min="0" max="50" v-model.number="draft.paper[paperTab].margin_top" @input="mark('paper')">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">右边距（毫米）</span>
              <input class="input" type="number" min="0" max="50" v-model.number="draft.paper[paperTab].margin_right" @input="mark('paper')">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">下边距（毫米）</span>
              <input class="input" type="number" min="0" max="50" v-model.number="draft.paper[paperTab].margin_bottom" @input="mark('paper')">
            </label>
            <label class="pr-fld">
              <span class="pr-lb">左边距（毫米）</span>
              <input class="input" type="number" min="0" max="50" v-model.number="draft.paper[paperTab].margin_left" @input="mark('paper')">
            </label>
          </div>
          <p class="pr-note">
            四边距按毫米填写（套打微调需要 1 毫米精度）。纸张参数与模板排版相关，改后建议打开模板预览确认。
          </p>
          <div class="pr-ft">
            <button class="btn btn-primary btn-sm" :disabled="saving.paper || !dirty.paper" @click="save('paper')">
              {{ saving.paper ? '保存中…' : '保存纸张设置' }}
            </button>
            <span v-if="savedAt.paper" class="pr-saved">已保存 {{ savedAt.paper }}</span>
            <span v-if="dirty.paper" class="pr-saved">两套一起保存</span>
          </div>
        </div>
      </template>
    </template>

    <!-- ============ 打印模板（M2 已落地：列表 + 编辑器 + 预览） ============ -->
    <PrintTemplateList v-else-if="tab === 'templates'" />

    <!-- ============ 打印记录（M3 已落地：服务端汇总 + 筛选 + 分页） ============ -->
    <PrintLogList v-else-if="tab === 'logs'" />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { printApi } from '../api/print.js'
import PrintTemplateList from '../components/PrintTemplateList.vue'
import PrintLogList from '../components/PrintLogList.vue'

/* 页签唯一源：`key` 与 `Shell.vue` NAV 三条、`tabTitles.js` 逐字对应。 */
const TABS = ['templates', 'settings', 'logs']
const route = useRoute()
const tab = computed(() => {
  const q = String((route.query && route.query.tab) || '')
  return TABS.includes(q) ? q : TABS[0]
})

/* 纸张设置两套 —— key 与后端 print_db.PAPER_TABS 逐字对应。 */
const PAPER_TABS = [
  { key: 'doc', label: '单据打印' },
  { key: 'report', label: '报表打印' },
]
/* 分享模板可配的单据类型 —— 与后端 print_db.SHARE_MAP_KEYS 逐字对应。
   我方没有访销/车销/自提业态，只保留真实存在的三类。 */
const SHARE_MAP = [
  { key: 'sale_order', label: '销售单' },
  { key: 'purchase_order', label: '采购单' },
  { key: 'sale_return', label: '退货单' },
]

const loading = ref(false)
const error = ref('')
const paperSizes = ref([])
const templates = ref([])
const paperTab = ref('doc')
const savedAt = reactive({ mobile: '', desktop: '', paper: '' })
const saving = reactive({ mobile: false, desktop: false, paper: false })
const dirty = reactive({ mobile: false, desktop: false, paper: false })
// 页头「有未保存修改」标记：dirty 是对象恒真，必须用三段任一为真实判断。
const hasDirty = computed(() => Object.values(dirty).some(Boolean))

function paperSeg() {
  return {
    default_paper: 'A4', orientation: 'portrait', print_type: 'margin',
    margin_top: 10, margin_right: 10, margin_bottom: 10, margin_left: 10,
    print_page_no: false, repeat_header: true,
  }
}

/* 三段默认值 —— 与后端 print_db._SECTION_DEFAULTS 逐字对应（改一处必须同步另一处）。 */
function blank() {
  return {
    mobile: {
      print_phone: false, print_time_count: false,
      header_text: '', footer_text_1: '', footer_text_2: '',
      header_image: '', footer_image: '', doc_template_map: {},
    },
    desktop: {
      shop_name: '', company_address: '', order_phone: '',
      price_decimals: 2, remote_print_enabled: false,
    },
    paper: { doc: paperSeg(), report: paperSeg() },
  }
}
const draft = reactive(blank())

function mark(section) {
  // 🔴 按段精确标脏：三块各自独立保存。保存 A 段时绝不能覆盖 B 段未保存的输入
  //   —— 这正是「编辑格子纪律」里「保存成功才认账」的同类要求。
  dirty[section] = true
}

function mapOptions(docType) {
  return templates.value.filter((t) => (t.doc_type || '') === docType)
}

/* 空串键不落库：后端会把 '' 当「没选」，但存一堆空键没必要。 */
function pruneShareMap(m) {
  const out = {}
  for (const k of Object.keys(m || {})) {
    if (m[k] !== '' && m[k] !== null && m[k] !== undefined) out[k] = m[k]
  }
  return out
}

function applyConfig(data) {
  const d = data || {}
  for (const k of ['mobile', 'desktop']) {
    if (d[k] && typeof d[k] === 'object') Object.assign(draft[k], d[k])
  }
  // 纸张：后端返回 {doc:{…}, report:{…}}；若拿到历史扁平值则整体当单据那一套
  const p = d.paper
  if (p && typeof p === 'object') {
    const nested = p.doc || p.report
    for (const t of ['doc', 'report']) {
      const seg = (nested && p[t]) || (nested ? null : p)
      if (seg && typeof seg === 'object') Object.assign(draft.paper[t], seg)
    }
  }
  draft.mobile.doc_template_map = { ...(draft.mobile.doc_template_map || {}) }
  dirty.mobile = dirty.desktop = dirty.paper = false
}

async function loadConfig() {
  loading.value = true
  error.value = ''
  try {
    const data = await printApi.config()
    applyConfig(data && data.data ? data.data : data)
  } catch (e) {
    error.value = `打印设置加载失败：${e.message || e}`
  } finally {
    loading.value = false
  }
  if (!paperSizes.value.length) {
    try {
      const r = await printApi.paperSizes()
      paperSizes.value = (r && (r.data || r)) || []
    } catch { /* 纸张清单拉取失败不影响表单：用默认 A4 兜底 */ }
  }
  if (!templates.value.length) {
    try {
      const r = await printApi.templates()
      templates.value = (r && (r.data || r)) || []
    } catch { /* 模板清单拉取失败只影响分享模板下拉，不挡整页 */ }
  }
}

async function save(section) {
  saving[section] = true
  try {
    const payload = section === 'mobile'
      ? { ...draft.mobile, doc_template_map: pruneShareMap(draft.mobile.doc_template_map) }
      : draft[section]
    const r = await printApi.saveConfig(section, payload)
    const now = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    savedAt[section] = now
    // 保存成功才挪基线（与编辑格子纪律一致：失败不认账）。
    // 只回填本段、只清本段脏标记 —— 其它两段的未保存改动原样保留。
    const back = r && r.data && typeof r.data === 'object' ? r.data : null
    if (back) {
      if (section === 'paper' && (back.doc || back.report)) {
        for (const t of ['doc', 'report']) {
          if (back[t] && typeof back[t] === 'object') Object.assign(draft.paper[t], back[t])
        }
      } else {
        Object.assign(draft[section], back)
      }
    }
    dirty[section] = false
  } catch (e) {
    error.value = `保存失败：${e.message || e}`
  } finally {
    saving[section] = false
  }
}

// 🔴 `?tab=` 直达时 watch 不因初值触发 ⇒ onMounted 显式加载（v1003 铁律）。
onMounted(() => { if (tab.value === 'settings') loadConfig() })
watch(tab, (t) => { if (t === 'settings' && !Object.values(dirty).some(Boolean)) loadConfig() })
</script>

<style scoped>
/* 只补本页排版；容器/卡片/按钮/输入/标签一律用全局件（UI-SPEC §6.2）。 */
.pr-card { margin-bottom: var(--sp-4); padding: var(--sp-5) }
.pr-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-3) var(--sp-5); margin-top: var(--sp-3) }
.pr-fld { display: flex; flex-direction: column; gap: var(--sp-1); font-size: var(--fs-base); color: var(--t2) }
.pr-fld.check { flex-direction: row; align-items: center; gap: var(--sp-2); cursor: pointer }
.pr-lb { color: var(--t2); font-size: var(--fs-sm) }
.pr-desc { font-size: var(--fs-base); color: var(--t2); line-height: var(--lh-normal); margin: var(--sp-3) 0 }
.pr-foot { font-size: var(--fs-sm); color: var(--t3) }
.pr-note { font-size: var(--fs-sm); color: var(--t3); margin: var(--sp-3) 0 0 }
/* 纸张两套子页签：与模板列表的 ptl-subtab 同一视觉语言 */
.pr-subtabs { display: flex; gap: var(--sp-1); margin: var(--sp-3) 0 0; border-bottom: 1px solid var(--line) }
.pr-subtab { padding: var(--sp-2) var(--sp-4); font-size: var(--fs-base); color: var(--t2);
  background: none; border: none; border-bottom: 2px solid transparent; cursor: pointer }
.pr-subtab.on { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600 }
/* 卡片内分块（分享模板）：一条细分隔线，不再套一层卡片 */
.pr-block { margin-top: var(--sp-4); padding-top: var(--sp-4); border-top: 1px solid var(--line) }
.pr-block-hd { font-size: var(--fs-base); font-weight: 600; color: var(--t1) }
.pr-ft { display: flex; align-items: center; gap: var(--sp-3); margin-top: var(--sp-4) }
.pr-saved { font-size: var(--fs-sm); color: var(--t3) }
@media (max-width: 720px) { .pr-grid { grid-template-columns: 1fr } }
</style>
