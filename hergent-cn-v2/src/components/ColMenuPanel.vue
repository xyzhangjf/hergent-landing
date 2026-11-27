<template>
  <!-- v881 列设置：对标舟谱的**居中模态 + 表格化清单 + 保存 / 可放弃**。
       全站 20 个表格页共用本组件；宿主页契约（4 个 props + open(e)）逐字未变，
       所以 20 个宿主页一行都不用改，行为与视觉自动统一。

       🔴 「冻结列 / 调整顺序」两列**默认不出现**：这 20 页的列清单是常量、
          表头用写死的 v-if 渲染，没有可配置的冻结列与拖拽排序能力。
          摆上开关 / 手柄就是点了没反应的假控件。
       v1008：改成**宿主页显式声明能力**——传了 `on-reorder` 才出现「调整顺序」，
          传了 `on-freeze` 才出现「冻结列」。具备真实能力的页面（进销存三张列表）
          自己把表头改成 `v-for="<orderedCols>"` 并挂 `.psi-frz-4`，才敢开这两个开关。
          没传的页面渲染结果与 v1007 之前**逐字一致**（不出现空 <th>、不带 draggable 属性）。

       v1013（阶段 2-1）：加两个**可选插槽** `#name-extra`（作用域 `{col}`，列名右侧）
          与 `#extra`（说明文案上方整块）—— 目的只有一个：让采购列表那份自研面板
          （带「自定义字段」新增/改名/删除）能迁进本组件，而不丢能力。
          同一条纪律：不传插槽 ⇒ 20 个宿主页渲染结果与 v1008 逐字一致。
          ⚠️ 「自定义字段」不是列显隐：它是**服务端字段**（稳定 key、所有单据共用），
             与「当前这套列的显隐/顺序/冻结」是两条不同的轴，所以走 `#extra` 而不并进表里。 -->
  <!-- 🔴 v882：模态必须 Teleport 到 body。留在页面 DOM 里会被宿主页祖先的层叠上下文
       （全屏层 z-index:1000 / 切页动画 transform / overflow:hidden）困住，
       1124 也只是局部值，与 Teleport 到根层的工具弹层、确认框比较时仍会倒挂。 -->
  <Teleport to="body">
  <div v-if="showColMenu" class="col-set-overlay" @click="cancel"></div>
  <div v-if="showColMenu" ref="colMenuEl" class="col-set-modal" @click.stop>
    <div class="col-set-hd">
      <span class="col-set-title">列设置</span>
      <button class="col-set-x" @click="cancel" title="关闭"><Icon name="close" /></button>
    </div>

    <div class="col-set-bd">
      <table class="col-set-tbl">
        <thead>
          <tr>
            <th class="cs-c-chk">
              <input type="checkbox" :checked="allOn" :indeterminate.prop="someOn && !allOn"
                     :disabled="!optionalCols.length" aria-label="全选或全不选"
                     @change="onCheckAll" />
            </th>
            <th class="cs-c-seq">排序</th>
            <th>列名称</th>
            <th v-if="canFreeze" class="cs-c-frz">冻结列 <span class="cs-q" title="同时只能冻结一列；关掉当前开关即取消冻结">?</span></th>
            <th v-if="canReorder" class="cs-c-drag">调整顺序</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(c, i) in rows" :key="c.key"
              :class="{ 'is-on': c.core || isOn(c.key), 'is-core': c.core }"
              :draggable="canReorder ? (c.key !== fixedFrozen) : null"
              @dragstart="onDragStart(i)" @dragover.prevent @drop="onDrop(i)">
            <td class="cs-chk">
              <input type="checkbox" :checked="c.core || isOn(c.key)" :disabled="!!c.core"
                     :aria-label="c.label" @change="onCheck(c.key, $event)" />
            </td>
            <td class="cs-seq">{{ i + 1 }}</td>
            <td class="cs-name">{{ c.label }}<span v-if="c.core" class="cs-tag">固定</span><!--
              v1013（阶段 2-1）：列名右侧的**可选**扩展位。
              给具备「自定义字段」能力的宿主页（采购列表）放「改名 / 删除」按钮 ——
              那里没有表头右键菜单，面板是字段管理唯一的家。
              🔴 不传 = 渲染结果与 v1008 逐字一致（空插槽只留一个注释节点，不参与布局）。
              ⚠️ 作用域给 `{ col }`：宿主页要按 `col.custom` 决定要不要画按钮。 --><slot name="name-extra" :col="c" /></td>
            <!-- v1008 冻结列：单选开关。恒冻结列（`fixedFrozen`）显示为「已开 + 不可点」——
                 它本来就是冻结的，显示成"关"是撒谎，允许点掉又会让 freeze 语义自相矛盾。 -->
            <td v-if="canFreeze">
              <button class="cs-sw" :aria-checked="frozenOf(c.key)" :disabled="!frozenClickable(c.key)"
                      :title="frozenClickable(c.key)
                        ? (frozenOf(c.key) ? '取消冻结此列' : '冻结此列（同时只能冻结一列）')
                        : (c.key === fixedFrozen ? '此列始终冻结' : '此列不支持单独冻结')"
                      @click="onFreezeClick(c.key)"></button>
            </td>
            <td v-if="canReorder">
              <span class="cs-drag" :class="{ 'is-off': c.key === fixedFrozen }" title="拖动整行调整列顺序">≡</span>
            </td>
          </tr>
        </tbody>
      </table>
      <!-- v1013（阶段 2-1）：说明文案上方的**可选**扩展区。
           采购列表的「自定义字段（新增 / 恢复默认顺序）」整块从这里塞进来 ——
           它是**服务端字段**（稳定 key、所有单据共用、换设备还在），
           与「当前这套列的显隐/顺序/冻结」是两条不同的轴，所以不能并进上面的表。
           不传 = 零渲染（20 个宿主页视觉不变）。 -->
      <slot name="extra" />
      <div class="col-set-note">{{ noteText }}</div>
    </div>

    <div class="col-set-ft">
      <button class="cs-btn" @click="resetToDefault">恢复默认勾选</button>
      <!-- 🔴 v1013：判据从 `canReorder || canFreeze` 改成**看有没有回调**。
           原来只要宿主页有拖序/冻结能力就画这个按钮，但点击走 `onResetLayoutClick`
           在没传 `onResetLayout` 时**什么都不做** —— 那正是本组件注释里明令禁止的
           「不摆一个点了没反应的按钮」（v1008 起注释这么写、实现反着来，直到采购页
           迁进来才暴露：它有拖序+冻结能力，但「恢复默认」是另一件事，故意不传）。
           传了的页面（调拨 / 销售）行为与文案零变化。 -->
      <button v-if="typeof onResetLayout === 'function'" class="cs-btn" @click="onResetLayoutClick">恢复默认顺序</button>
      <div class="cs-ft-r">
        <button class="cs-btn" @click="cancel">关闭</button>
        <button class="cs-btn cs-btn-primary" :disabled="!dirty" @click="save">保存</button>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useColMenu } from '../composables/useColMenu.js'
import { useColDraft } from '../composables/useColDraft.js'
import Icon from './Icon.vue'

const props = defineProps({
  colList:   { type: Array,    required: true },
  isVisible: { type: Function, required: true },
  toggleCol: { type: Function, required: true },
  // v881 起「恢复默认勾选」只重置草稿，不再直接调它（草稿制下保存才生效）。
  // 仍然保留这个 prop：20 个宿主页都在传，去掉就得改 20 处，没有收益。
  resetCols: { type: Function, required: true },

  /* ══ v1008：可选能力（全默认关闭 ⇒ 20 个宿主页渲染结果不变）════════════════ */
  /** 拖拽换位回调 `(fromIndex, toIndex)`；传了才出现「调整顺序」列。 */
  onReorder:    { type: Function, default: null },
  /** 冻结开关回调 `(colKey)`；传了才出现「冻结列」列。 */
  onFreeze:     { type: Function, default: null },
  /** 「恢复默认顺序」回调；不传则该按钮不出现（不摆一个点了没反应的按钮）。 */
  onResetLayout:{ type: Function, default: null },
  /** 宿主页当前的列顺序（key 数组）。传了按它渲染，且拖拽下标与它对齐。 */
  colOrder:     { type: Array,  default: null },
  /** 当前第二冻结列的 key（`'none'` / 空串 = 没有）。 */
  frozenKey:    { type: String, default: 'none' },
  /** 可被冻结的列 key 列表（不在表里的列，开关 disabled）。 */
  freezeKeys:   { type: Array,  default: () => [] },
  /** 恒冻结、不参与开关的列 key。 */
  fixedFrozen:  { type: String, default: '' },

  /* ══ v1013（阶段 2-1）：口径覆写（全默认「不传」⇒ 20 个宿主页渲染与行为不变）═══════ */
  /** 可选：该列的**默认勾选**判据 `(colKey) => boolean`。
   *  为什么要这个口子：本组件原本的默认口径是「可选列默认全开，除非显式 `def: false`」，
   *  而采购列表的口径**相反** —— `on === true` 才默认显示、未标注的新列自动收起
   *  （否则升级时老用户会平白多出十几列，横向直接炸开）。
   *  ⚠️ 不注入时，点「恢复默认勾选」会把对方的可选列**全勾上** —— 那不是"恢复默认"，
   *     是"全部打开"。所以这一项必须可注入，而不是让对方去改 `colList` 里的 `def`。 */
  isDefaultOn:  { type: Function, default: null },
  /** 可选：替换底部说明文案。采购列表多了「自定义字段 / 恢复默认」两项即时生效能力，
   *  默认那句「拖拽顺序与冻结列即时生效」对它**表述不完整**（用户会以为自定义字段也要保存）。 */
  note:         { type: String, default: '' },
})

/* modal 模式：不注入齿轮坐标、不因页面滚动收起、接管 Esc（见 useColMenu.js）。 */
const { showColMenu, colMenuEl, toggleColMenu } = useColMenu({ modal: true })
const {
  isOn, setOn, toggleAll, resetToDefault, dirty,
  allOn, someOn, changedKeys, accept, discard, open: openDraft,
} = useColDraft()

/* 固定列（core）恒显示、不参与勾选 —— 与 useColSettings.isVisible 同一判据。 */
const optionalCols = computed(() => props.colList.filter(c => !c.core))

const canReorder = computed(() => typeof props.onReorder === 'function')
const canFreeze  = computed(() => typeof props.onFreeze === 'function')

/**
 * 面板渲染的列（顺序 = 宿主页拖过的顺序）。
 * 没有 `colOrder` ⇒ 直接按 `colList`（v1007 之前的行为）。
 * 有 ⇒ 先按它排，再把 `colList` 里有、`colOrder` 里没有的列**追加到末尾** ——
 *   升级后新增的列不能因为老配置里没有它的 key 就从面板里消失（那是"静默丢列"）。
 */
const rows = computed(() => {
  if (!canReorder.value || !Array.isArray(props.colOrder) || !props.colOrder.length) return props.colList
  const map = Object.fromEntries(props.colList.map(c => [c.key, c]))
  const out = []
  for (const k of props.colOrder) { const c = map[k]; if (c) out.push(c) }
  const seen = new Set(out.map(c => c.key))
  return out.concat(props.colList.filter(c => !seen.has(c.key)))
})

function frozenOf (key) {
  if (key === props.fixedFrozen) return true
  return props.frozenKey === key
}
function frozenClickable (key) {
  if (!canFreeze.value) return false
  if (key === props.fixedFrozen) return false
  return props.freezeKeys.includes(key)
}
function onFreezeClick (key) {
  if (!canFreeze.value || !frozenClickable(key)) return
  props.onFreeze(key)
}

/* 拖拽：起点下标 → 落点下标。`rows` 与宿主页 `colOrder` 同序 ⇒ 下标可直接透传。 */
const dragFrom = ref(-1)
function onDragStart (i) {
  if (!canReorder.value) return
  dragFrom.value = i
}
function onDrop (i) {
  if (!canReorder.value) return
  const from = dragFrom.value
  dragFrom.value = -1
  if (from < 0 || from === i) return
  props.onReorder(from, i)
}
function onResetLayoutClick () {
  if (typeof props.onResetLayout === 'function') props.onResetLayout()
}

/* 说明文案：把"哪些改动即时生效、哪些要点保存"讲清楚。
   开了拖序/冻结的页面必须说明它们的即时性 —— 否则用户会去点「保存」等它生效。 */
const noteText = computed(() => {
  /* 宿主页给了就逐字用它（采购列表要额外交代「自定义字段 / 恢复默认」也是即时的）。 */
  if (props.note) return props.note
  if (canReorder.value || canFreeze.value) {
    return '拖拽顺序与冻结列即时生效；勾选显隐需点「保存」，点「关闭」或点面板外即可放弃。'
  }
  return '勾选后需点「保存」才会生效；点「关闭」或点面板外即可放弃本次修改。'
})

function initDraft () {
  /* 默认显隐口径：宿主页注入了 `isDefaultOn` 就照它，否则逐字对齐 useColSettings.defaultVis()
     （可选列默认全开，除非该列显式写了 `def: false`）。别在这里另拍一套默认值。 */
  openDraft(
    optionalCols.value.map(c => c.key),
    k => props.isVisible(k),
    k => {
      if (typeof props.isDefaultOn === 'function') return props.isDefaultOn(k) !== false
      const c = props.colList.find(x => x.key === k)
      return c ? c.def !== false : true
    },
  )
}

/** 外部齿轮按钮调用（契约不变）：每次打开重新拍一次真实状态快照。 */
function open (e) {
  if (!showColMenu.value) initDraft()
  toggleColMenu(e)
}
defineExpose({ open })

function cancel () { discard(); showColMenu.value = false }
function save () {
  /* toggleCol 语义是「翻转」：changedKeys 里的列恰好都与打开时相反，
     各翻一次就与草稿完全一致，不需要新增 setter，也不碰云端持久化链路。 */
  for (const k of changedKeys()) props.toggleCol(k)
  accept()
  showColMenu.value = false
}

/* 🔴 v677：不许写回 `@click.prevent`。Chrome 的 pre-click activation 会在派发
   click 之前翻转 checkbox，preventDefault() 让它在派发结束后还原；Vue 只在
   vnode prop 变化时写 DOM ⇒ 勾选态与状态永久相反。正解：`@change` 不 prevent
   + nextTick 按状态回写 DOM。草稿制下这里回写的是草稿，不是真实列状态。 */
function onCheck (key, e) {
  const el = e && e.target
  setOn(key, !!(el && el.checked))
  if (el) nextTick(() => { el.checked = isOn(key) })
}
function onCheckAll (e) {
  toggleAll()
  const el = e && e.target
  if (el) nextTick(() => {
    el.checked = allOn.value
    el.indeterminate = someOn.value && !allOn.value
  })
}
/* Esc / 遮罩 / X 关闭统一走同一路径，草稿一律丢弃，下次打开重拍快照。 */
watch(showColMenu, v => { if (!v) discard() })
</script>
