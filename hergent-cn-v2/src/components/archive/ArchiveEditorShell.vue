<template>
  <!--
    档案全屏编辑壳（v990 · 2026-11-22 对标舟谱「编辑=独立全屏标签页」）
    ============================================================================
    分工边界（与 Modal.vue 同一风格：壳管骨架、页管内容）：
      ✅ 壳负责：整屏骨架、顶部页签条（可选）、单页连续滚动、底部固定操作栏、
                 离开前未保存确认（供页面 onBeforeRouteLeave 调用）。
      ❌ 壳不负责：字段长什么样、怎么校验、怎么提交 —— 全在页面/子表单里。
                 所以字段区只给 slot，页签内容由页面用 <template #tab-xxx> 提供。

    🔴 两个实测约束（开工前核验 #2，2026-11-22）：
      ① 页签**可选**：只有客户（5 组）、商品（5 组、名字不同）有页签；
         供应商/品牌/仓库/员工是单组小表单 ⇒ 传空 tabs 就不渲染页签条，
         强行造 5 组只会造出空页签。
      ② 列数**自适应**：字段少的页（品牌/仓库）用 2 列，多的（客户/商品）3 列；
         窄屏回落 1 列，避免 3 列挤爆。
    ⚠️ 所有尺寸/颜色只用 variables.css 的令牌，禁止硬编码 hex/px（设计令牌护栏）。

    用法：
      <ArchiveEditorShell
        :title="editTarget ? '编辑客户' : '新增客户'"
        :tabs="FORM_TABS" v-model:tab="formTab" :columns="3"
        :dirty="formDirty" ref="shellRef"
        @back="goBack" @save="saveForm(false)" @save-add="saveForm(true)">
        <template #tab-basic> …字段… </template>
        <template #footer-extra><button>日志</button></template>
      </ArchiveEditorShell>

      离开确认：页面里写 onBeforeRouteLeave((to, from, next) => {
        next(shellRef.value?.confirmLeave() ? true : false)
      })，壳内的 dirty=false 时直接放行。
  -->
  <div class="aes-page">
    <header class="aes-hd">
      <button type="button" class="aes-back" aria-label="返回列表" @click="$emit('back')">
        <Icon name="chevron-left" :size="18" />
        <span>返回列表</span>
      </button>
      <div class="aes-title">{{ title }}</div>
      <div class="aes-hd-right"><slot name="header-extra" /></div>
    </header>

    <div v-if="tabs && tabs.length" class="aes-tabs" role="tablist" :aria-label="title + '分区'">
      <button v-for="t in tabs" :key="t.key" type="button" class="aes-tab"
              role="tab" :aria-selected="activeTab === t.key"
              :class="{ on: activeTab === t.key }" @click="setTab(t.key)">
        {{ t.label }}
      </button>
    </div>

    <!-- 单页连续滚动。两种用法：
         ① 页面提供 #tab-xxx 具名槽 → 每页签一个 section；
         ② 页面只提供默认槽 → 壳不管内容显隐，页面自己用 v-show/v-if 控制
            （客户档案走这条：字段渲染逻辑与弹窗版共用 curFields，零重复）。
         底部栏在两种情况下都固定不随滚动。 -->
    <div class="aes-body">
      <template v-if="hasNamedTabs">
        <section v-for="t in tabs" :key="t.key" v-show="activeTab === t.key"
                 class="aes-pane" :class="'aes-cols-' + columns" role="tabpanel">
          <slot :name="'tab-' + t.key" />
        </section>
      </template>
      <section v-else class="aes-body-default">
        <slot />
      </section>
    </div>

    <footer class="aes-ft">
      <div class="aes-ft-left"><slot name="footer-extra" /></div>
      <div class="aes-ft-right">
        <button type="button" class="btn btn-ghost" :disabled="saving" @click="$emit('back')">取消</button>
        <button v-if="!finishMode && showSaveAdd" type="button" class="btn btn-ghost" :disabled="saving" @click="$emit('save-add')">
          {{ saveAddLabel }}
        </button>
        <button v-if="finishMode" type="button" class="btn btn-primary" @click="$emit('back')">完成</button>
        <button v-else type="button" class="btn btn-primary" :disabled="saving" @click="$emit('save')">
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </div>
    </footer>

    <!-- 离开确认：不用 window.confirm（打断流、不可样式化），用同屏提示条。
         与 Modal 的 guard-close 同一套交互语言：第一次点提示、第二下才真走。 -->
    <div v-if="leaveHint" class="aes-leave-hint" role="alert">
      还有没保存的改动，确定要离开吗？
      <button type="button" class="btn btn-sm btn-primary" @click="forceLeave">确定离开</button>
      <button type="button" class="btn btn-sm btn-ghost" @click="cancelLeave">继续编辑</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, useSlots } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps({
  title: { type: String, default: '编辑' },
  tabs: { type: Array, default: () => [] },        // [{key,label}]，空数组=无页签
  tab: { type: String, default: '' },              // v-model:tab
  columns: { type: Number, default: 3 },           // 2 或 3，窄屏自动回落
  dirty: { type: Boolean, default: false },        // 有未保存改动
  saving: { type: Boolean, default: false },
  finishMode: { type: Boolean, default: false },     // 新建刚存完 ⇒ 主按钮变「完成」
  showSaveAdd: { type: Boolean, default: true },     // 供应商/品牌等无「保存并新增」的页传 false
  saveAddLabel: { type: String, default: '保存并新增' }
})
const emit = defineEmits(['back', 'save', 'save-add', 'update:tab'])

const slots = useSlots()
/** 是否提供了任一 #tab-xxx 具名槽。没有就渲染默认槽（页面自己管显隐）。 */
const hasNamedTabs = computed(() => !!(props.tabs || []).some(t => slots['tab-' + t.key]))

const activeTab = computed({
  get: () => props.tab || (props.tabs[0] && props.tabs[0].key) || '',
  set: v => emit('update:tab', v)
})
function setTab (k) { activeTab.value = k }

const leaveHint = ref(false)
let _leaveResolver = null

/** 供页面 onBeforeRouteLeave 调用：dirty=false 直接放行；dirty=true 弹同屏提示，
 *  返回 Promise —— 用户点「确定离开」resolve(true)，点「继续编辑」resolve(false)。
 *  ⚠️ 每次调用前先关掉上一次的提示，避免切换标签后残留旧 Promise。 */
function confirmLeave () {
  if (!props.dirty) return Promise.resolve(true)
  leaveHint.value = true
  return new Promise(resolve => { _leaveResolver = resolve })
}
function forceLeave () {
  leaveHint.value = false
  if (_leaveResolver) { _leaveResolver(true); _leaveResolver = null }
}
function cancelLeave () {
  leaveHint.value = false
  if (_leaveResolver) { _leaveResolver(false); _leaveResolver = null }
}
watch(() => props.dirty, d => { if (!d && leaveHint.value) cancelLeave() })

defineExpose({ confirmLeave })
</script>

<style scoped>
/* v990 修复：全屏壳必须脱离文档流铺满视口，与商品/员工的 fullPage 模态同一形态。
   原 `height:100%` 是普通流布局 —— 壳排在 `.page` 里列表的**后面**，
   实测客户/供应商/品牌/仓库的编辑表单被挤到列表下方（top=368~576），
   点「新建仓库」用户看到的是「列表 + 下方表单」，不是全屏编辑页。
   `position:fixed;inset:0` 后与 ProductEditModal.pa-full / Modal.ui-modal-full 完全对齐。 */
.aes-page { position: fixed; inset: 0; z-index: var(--z-modal);
  display: flex; flex-direction: column; min-height: 0; background: var(--bg1) }

.aes-hd { display: flex; align-items: center; gap: var(--sp-4); flex: 0 0 auto;
  padding: var(--sp-3) var(--sp-6); background: var(--bg1); border-bottom: 1px solid var(--bd) }
.aes-back { display: inline-flex; align-items: center; gap: var(--sp-1); padding: var(--sp-h6) var(--sp-2);
  border: none; background: none; color: var(--t2); font-size: var(--fs-base); cursor: pointer; border-radius: var(--radius-sm) }
.aes-back:hover { background: var(--bg2); color: var(--t1) }
.aes-title { font-size: var(--fs-lg); font-weight: 600; color: var(--t1) }
.aes-hd-right { margin-left: auto }

.aes-tabs { display: flex; gap: var(--sp-h6); flex: 0 0 auto; padding: 0 var(--sp-6);
  background: var(--bg1); border-bottom: 1px solid var(--bd) }
.aes-tab { padding: var(--sp-3) var(--sp-5); border: none; background: none; font-size: var(--fs-md);
  color: var(--t2); cursor: pointer; position: relative; font-weight: 500 }
.aes-tab:hover { color: var(--t1) }
.aes-tab.on { color: var(--p-ink) }
.aes-tab.on::after { content: ''; position: absolute; left: var(--sp-4); right: var(--sp-4); bottom: -1px;
  height: 2px; background: var(--p-solid); border-radius: var(--radius-2xs) }

.aes-body { flex: 1 1 0; min-height: 0; overflow: auto; padding: var(--sp-5) var(--sp-6) }
.aes-pane { max-width: 1320px; margin: 0 auto }
.aes-cols-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4) var(--sp-5) }
.aes-cols-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-4) var(--sp-5) }
@media (max-width: 1024px) {
  .aes-cols-3 { grid-template-columns: repeat(2, minmax(0, 1fr)) }
}
@media (max-width: 720px) {
  .aes-cols-2, .aes-cols-3 { grid-template-columns: minmax(0, 1fr) }
  .aes-hd, .aes-tabs, .aes-body { padding-left: var(--sp-4); padding-right: var(--sp-4) }
}

.aes-ft { display: flex; align-items: center; gap: var(--sp-4); flex: 0 0 auto;
  padding: var(--sp-3) var(--sp-6); background: var(--bg1); border-top: 1px solid var(--bd);
  box-shadow: 0 -2px 8px var(--shadow-sm) }
.aes-ft-right { margin-left: auto; display: flex; gap: var(--sp-2) }

.aes-leave-hint { position: fixed; left: 50%; bottom: var(--sp-7); transform: translateX(-50%);
  z-index: var(--z-toast); display: flex; align-items: center; gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-5); background: var(--bg1); border: 1px solid var(--warn-bd);
  border-radius: var(--radius-md); box-shadow: var(--shadow-lg); color: var(--t1); font-size: var(--fs-base) }
</style>
