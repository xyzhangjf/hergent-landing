<template>
  <!-- 通用「可自由输入的候选输入框」（自绘候选列表，替掉原生 datalist）。
       ============================================================
       为什么要有这个组件（真机取证，2026-12-11）：
       ① 原生 datalist 的**过滤是浏览器固有行为**（Chrome 按当前 value 做前缀/子串过滤）
          ⇒ 输入框里已有默认值「件」时，聚焦后候选只剩「件」一条 —— 用户报的
          「小单位下拉只有『件』」就是这个，不是字典缺数据（接口 200 / 10 条 / 名字全对）。
       ② 原生弹窗是**浏览器私有 UI**，CSS 与仓库主题变量都够不到 ⇒ 浅色模式下它按
          操作系统深色模式渲染成黑底（`color-scheme` 只认最近祖先，本仓 `:root` 恒 light，
          但弹窗不归它管）。两条硬伤同一个根因：**控件不在我们手里**。
       因此这里自绘候选列表，代价是必须自己补齐这些细节：
         · 定位：`position:fixed` + `Teleport to="body"`（见模板下方说明）
         · 主题：只用本仓 CSS 变量（`--bg` / `--bd` / `--t1` / ...），不写死颜色、不依赖 color-scheme
         · 键盘与无障碍：combobox + listbox + aria-activedescendant 全套
         · 空态：分清「没有数据」「读取失败」「没有匹配」三件事，都说清「仍可直接输入」

       🔴 本组件**不做校验、不做换算、不改写用户输入**：只是"给建议"。
          选中候选才写值；没选中就保留用户打的原文 —— 与原生 datalist 的自由输入语义等价。
       🔴 只在需要自由输入的场景用。**不要**把需要强校验的字段改成本组件。 -->
  <div class="si">
    <input
      ref="inpEl"
      v-bind="$attrs"
      class="input si-input"
      type="text"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      :value="text"
      :placeholder="placeholder"
      :aria-expanded="open ? 'true' : 'false'"
      aria-autocomplete="list"
      :aria-controls="open ? listId : null"
      :aria-activedescendant="activeDescendant"
      @input="onInput"
      @focus="onFocus"
      @click="onClick"
      @keydown="onKeydown"
    >
    <!-- 🔴 必须 Teleport 到 body：本组件挂在商品编辑模态里，模态内部是滚动容器，
         祖先还有 `overflow:hidden` / 全屏层 `z-index:1000` / 切页动画 transform。
         浮层留在原地会被**裁掉**或压在别的层下面（本仓 v705 / v882 / v902 三次同族复发）。
         定位用 `position:fixed` + 输入框 `getBoundingClientRect()` 现算，随滚动重算。
         层级取 `--z-sug-pop`（1150，本仓「建议浮层」语义档），高于页面模态，
         与 Forecast 商品名建议浮层同档 —— 同一语义不该有两个层级。 -->
    <Teleport to="body">
      <!-- 🔴 `@pointerdown` 是「别让浮层替用户做决定」那一条的落点（2026-12-11 QA 复报）：
           浮层盖住下一行的输入框时，用户点那个框，命中的却是一条候选项 ——
           实测把小单位从「件」改成了「盒」，而用户根本没想改它。
           处理办法：按下瞬间先临时让路，问一句「这一下真正压着谁」，
           底下若是**别的可聚焦控件**就把焦点交给它、绝不取候选。细节见 onPanelPointerDown。 -->
      <div
        v-if="open"
        ref="panelEl"
        class="si-pop"
        :style="panelStyle"
        :data-placement="pos.up ? 'up' : 'down'"
        @pointerdown="onPanelPointerDown"
      >
        <!-- 空态三种，文案必须区分开：用户看到「没有」时要知道是"确实没建"还是"没读到"，
             两者的处置完全不同（前者去建字典，后者重试 / 找管理员）。 -->
        <div v-if="panelMsg" class="si-empty" role="status">{{ panelMsg }}</div>
        <!-- 🔴 列表**始终渲染**（空态时就是空的）：`aria-controls` 指向的 id 必须真的存在，
             否则屏读器报「悬空引用」。空态文案放在 listbox 外面，避免往 listbox 里塞非 option 子节点。 -->
        <ul :id="listId" class="si-list" role="listbox" :aria-label="listLabel">
          <li
            v-for="(v, i) in filtered"
            :id="optId(i)"
            :key="v + '#' + i"
            class="si-opt"
            :class="{ on: i === idx }"
            role="option"
            :aria-selected="i === idx"
            @mousedown.prevent="pick(v)"
            @mouseenter="idx = i"
          >
            <span class="si-opt-tx">{{ v }}</span>
          </li>
        </ul>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
/**
 * 通用候选输入框（自由输入 + 自绘候选列表）。
 *
 * 与原生 `<input list="...">` 的差异（也是本组件存在的理由）：
 *   1. 聚焦时**无条件**展示全部候选 —— 不拿输入框里已有的默认值去过滤；
 *   2. 输入时按**包含**匹配（不是前缀）⇒ 打「牛」也能找到「蒙牛」；
 *   3. 匹配不到时**不拦输入**：照常保留原文，只在面板里提示「可直接输入」。
 *
 * 宿主页用法：
 *   <SuggestInput v-model="form.unit" :options="unitSuggest" placeholder="件"
 *                 empty-text="单位档案里还没有单位，可直接输入"
 *                 error-text="单位档案读取失败，可直接输入" />
 *
 * ⚠️ 候选项用 `@mousedown.prevent` 而不是 `@click`：click 之前会先触发 blur，
 *    面板已经关了 ⇒ 点上去毫无反应（本仓 v215 踩过的「死按钮」形态）。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  /** 当前值（v-model）。始终是用户看到的原文，组件不做 trim / 不改写。
   *  放宽成 `[String, Number]`：调用方初态可能是 `{}`（字段 undefined）或历史数据是数字，
   *  不希望为一个建议框在控制台刷 prop 类型告警。 */
  modelValue: { type: [String, Number], default: '' },
  /** 候选池：字符串数组，或带 `name` / `value` / `label` 的对象数组（字典接口原样传入即可）。 */
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '' },
  /** 字典正在读取 —— 面板显示「正在读取…」，不等于「没有数据」。 */
  loading: { type: Boolean, default: false },
  /** 字典读取失败（网络 / 权限）—— 与「没有数据」必须分开说，处置方式不同。 */
  loadError: { type: Boolean, default: false },
  emptyText: { type: String, default: '暂无可选项，可直接输入' },
  errorText: { type: String, default: '候选读取失败，可直接输入' },
  noMatchText: { type: String, default: '没有匹配项，可直接输入' },
  loadingText: { type: String, default: '正在读取候选…' },
  listLabel: { type: String, default: '候选列表' },
})

const emit = defineEmits(['update:modelValue', 'pick'])

/* 每个实例独立的 aria id：同页可能并存三个（小 / 中 / 大单位），
   写死 id 会让 aria-activedescendant 指到别人的列表上。
   （`<script setup>` 每次实例化都会重跑，所以这里不能靠自增计数器，用时间戳 + 随机数。） */
const uid = `si-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`
const listId = `${uid}-listbox`
const optId = (i) => `${uid}-opt-${i}`

const inpEl = ref(null)
const panelEl = ref(null)
/* 「这一下是点在浮层底下那个控件上」的一次性标记：pointerdown 判定完 → mousedown 若仍落在
   某条候选项上，pick() 必须放行而不是写值。每次 openPanel 复位，避免陈旧值吞掉下一次真选。 */
let passThrough = false
/* 「这次 focus 是我们自己把焦点收回来，不要顺手重开面板」的一次性标记。
   focus() 是同步派发的，所以只在 refocusInput() 里亮一下、立刻灭。 */
let keepFocus = false

const open = ref(false)
/** 是否由用户敲键触发过滤。聚焦时为 false ⇒ 展示全量（这就是「聚焦无条件全量」的落点）。 */
const typed = ref(false)
/** 当前高亮项下标。-1 = 无高亮（回车不选任何东西，交给默认行为）。 */
const idx = ref(-1)
const pos = ref({ left: 0, width: 0, up: false, off: 0, maxH: 240 })

/** 候选池归一：字符串 / 对象混入都能吃，去空、去重（保持原顺序）。 */
const opts = computed(() => {
  const out = []
  const seen = new Set()
  for (const o of (props.options || [])) {
    let v = ''
    if (typeof o === 'string') v = o
    else if (typeof o === 'number') v = String(o)
    else if (o && typeof o === 'object') {
      const raw = o.name != null ? o.name : (o.value != null ? o.value : o.label)
      v = raw == null ? '' : String(raw)
    }
    v = v.trim()
    if (!v || seen.has(v)) continue
    seen.add(v)
    out.push(v)
  }
  return out
})

const query = computed(() => String(props.modelValue == null ? '' : props.modelValue).trim().toLowerCase())
/** 输入框显示值：只做 null/undefined → 空串，绝不 trim（原文多一个空格也要留住）。 */
const text = computed(() => (props.modelValue == null ? '' : String(props.modelValue)))

const filtered = computed(() => {
  // 聚焦后还没敲键 ⇒ 全量（🔴 绝不用输入框里的既有值过滤，那正是原生 datalist 的病）
  if (!typed.value || !query.value) return opts.value
  return opts.value.filter((v) => v.toLowerCase().includes(query.value))
})

const panelMsg = computed(() => {
  // 有候选就先给候选 —— 读取失败但手里有旧数据时，别拿错误文案顶掉还能用的候选
  if (opts.value.length === 0) {
    if (props.loading) return props.loadingText
    if (props.loadError) return props.errorText
    return props.emptyText
  }
  if (filtered.value.length === 0) return props.noMatchText
  return ''
})

const activeDescendant = computed(() => {
  if (!open.value || panelMsg.value) return null
  if (idx.value < 0 || idx.value >= filtered.value.length) return null
  return optId(idx.value)
})

const panelStyle = computed(() => {
  const s = {
    left: `${pos.value.left}px`,
    width: `${pos.value.width}px`,
    maxHeight: `${pos.value.maxH}px`,
  }
  // 往上翻时锚 `bottom`（不用先量高度）：容器高度会随候选数量变，量了也是错的
  if (pos.value.up) s.bottom = `${pos.value.off}px`
  else s.top = `${pos.value.off}px`
  return s
})

/** 现算浮层位置：贴底时向上翻，左右夹在视口内。 */
function place () {
  const el = inpEl.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const vh = window.innerHeight || 0
  const vw = window.innerWidth || 0
  const GAP = 4
  const MIN_H = 96
  const MAX_H = 280
  const below = vh - r.bottom - GAP - 8
  const above = r.top - GAP - 8
  // 下面放不下「最起码的几行」且上面更宽裕 ⇒ 向上翻（否则用户根本看不到面板）
  const up = below < MIN_H && above > below
  const space = up ? above : below
  const width = Math.max(Math.round(r.width), 200)
  const left = Math.max(8, Math.min(r.left, vw - width - 8))
  pos.value = {
    left,
    width,
    up,
    off: up ? (vh - r.top + GAP) : (r.bottom + GAP),
    maxH: Math.max(MIN_H, Math.min(MAX_H, space)),
  }
}

function openPanel () {
  open.value = true
  typed.value = false
  idx.value = -1
  passThrough = false
  place()
}

function close () {
  open.value = false
  typed.value = false
  idx.value = -1
}

/* ---------------- 事件 ---------------- */

function onFocus () {
  // 收回焦点这一下不要顺手把面板重开（否则「点浮层内边距 = 只收面板」就变成了「收完又开」）
  if (keepFocus) return
  openPanel()
}

function onInput (e) {
  // 🔴 原样上抛（含前端已有空格），组件不 trim、不纠正 —— 自由输入语义不许被削
  emit('update:modelValue', e.target.value)
  typed.value = true
  if (!open.value) open.value = true
  idx.value = -1
  place()
}

function onClick () {
  // Esc 关掉后仍聚焦在框里：再点一下应该能重新打开
  if (!open.value) openPanel()
}

function onKeydown (e) {
  const k = e.key
  if (k === 'ArrowDown') {
    if (!open.value) { openPanel(); e.preventDefault(); return }
    e.preventDefault()
    if (!filtered.value.length) return
    idx.value = idx.value < 0 ? 0 : (idx.value + 1) % filtered.value.length
    return
  }
  if (k === 'ArrowUp') {
    if (!open.value) { openPanel(); e.preventDefault(); return }
    e.preventDefault()
    if (!filtered.value.length) return
    idx.value = idx.value < 0 ? filtered.value.length - 1 : (idx.value - 1 + filtered.value.length) % filtered.value.length
    return
  }
  if (k === 'Home' || k === 'End') {
    if (!open.value || !filtered.value.length) return
    e.preventDefault()
    idx.value = k === 'Home' ? 0 : filtered.value.length - 1
    return
  }
  if (k === 'Enter') {
    if (open.value && idx.value >= 0 && filtered.value[idx.value] != null) {
      // 🔴 选中候选项时**不许**把回车继续传给表单 —— 否则会顺手提交/关闭模态
      e.preventDefault()
      e.stopPropagation()
      pick(filtered.value[idx.value])
    }
    return
  }
  if (k === 'Escape') {
    if (!open.value) return
    // 🔴 必须 stopPropagation：模态自己也听 Esc，否则「关下拉」会连模态一起关掉
    e.preventDefault()
    e.stopPropagation()
    close()
    return
  }
  if (k === 'Tab') {
    // Tab 是离开，收面板但不拦默认行为（焦点该去哪去哪）
    if (open.value) close()
  }
}

function pick (v) {
  // 这一下已经被判定为「用户其实在点下层的控件」⇒ 不许把候选写进值里
  if (passThrough) { passThrough = false; return }
  if (v == null) return
  emit('update:modelValue', v)
  emit('pick', v)
  close()
}

/* ---------------- 浮层挡住的其实是别的控件（QA 2026-12-11 复报） ----------------
   症状：小单位候选开着 → 用户去点下面的「中单位」输入框 → 命中浮层里的候选项 →
        小单位被改成那个候选（实测「件」→「盒」），用户根本没想改小单位。
   为什么不能用 click 判：click 时元素早已拿到焦点、默认行为也发生了，来不及。
   为什么要在同一个同步块里让路再还原：中间只要过一次 await / 微任务，
   这次按下的后续事件就已经落到旧 DOM 上，等于白让一次。

   ⚠️ 取舍（重要，别当成 bug 再改回去）：判据是「这一下底下压着一个**别的、真能操作的控件**」，
      此时优先把焦点交给那个控件、不取候选。代价是——当某条候选项正好压在邻座**可编辑**
      控件的框体上时，那一条不能用鼠标点（键盘 ↑↓ 和直接输入照样可选）。
      反过来如果优先取候选，用户「点下面那个框」就永远是被改成错值，两种错里这是更坏的那种。
      所以判定顺序是：**底下的可编辑控件优先 > 候选项 > 只收面板**。
   🔴 只让**能编辑**的控件优先：本页的「条码」「小单位换算比」都是 `readonly`，
      点它们没有任何用处，用户不可能是在点它 —— 它们不该把这一下从候选手上抢走
      （真机实测：不排除 readonly 时，小单位浮层里前两条候选正好压在自己的换算比上，
       点下去只是把焦点挪到那个只读框，候选选不中）。
   🔴 `[tabindex]` 必须带 `:not([tabindex="-1"])`（QA 2026-12-11 二报复验，一个字符的雷）：
      `tabindex="-1"` 是「可编程聚焦的**焦点兜底容器**」，不是「用户想操作的控件」。
      模态根 `<div class="pa-modal pa-edit" tabindex="-1">` 正是这么写的，而 `closest()`
      是**向上爬**的 —— 只要浮层压在这块卡片上的任意位置（卡片背景、标题、页脚），
      `closest('[tabindex]')` 都会命中模态根，于是整张卡片被当成一个可操作控件、候选全部让路。
      实测：全屏模式下中/大单位面板 10 条候选 **0 条**能点；改掉这一个字符后 8/10。 */

const FOCUSABLE_SEL = 'input, select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])'
/* 「这次按下只需要把焦点交给它、别的不需要」的控件：文本框类。
   对它们要 preventDefault，否则按下的默认动作会在我们 focus() 之后又把焦点抢回去
   （真机实测：焦点最终落回原来的输入框，用户以为没反应）。 */
const TEXTUAL_SEL = 'input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=reset]), textarea'

/** 容器型节点（模态根 / 抽屉根 / 页面根 / 表格壳）：**能聚焦，但不是「用户想操作它」**。
 *  有些容器挂 `tabindex="-1"` 只为「打开时把焦点兜进去」「Esc 能收全局键」，
 *  点它等于点空白。命中这类节点一律按「底下没有控件」处理 ⇒ 候选正常选中。
 *  两道保险：选择器里已经排除 `tabindex="-1"`，这里再挡一次 —— 将来谁写出别的容器
 *  （例如带 `contenteditable=false` 的壳、或者又给容器加了 `tabindex="-1"`）也不会重演。 */
function isContainer (el) {
  if (!el || el.nodeType !== 1) return false
  if (typeof el.matches !== 'function') return false
  if (el.matches('input, select, textarea')) return false      // 表单控件永远不算容器
  if (el.isContentEditable) return false                       // 可编辑区算「能操作」
  if (el.getAttribute('tabindex') === '-1') return true
  return false
}

/** 这一下真正压在浮层底下的是什么（浮层先让路，命中完立刻还原 —— 全程同步）。
 *  返回 `{ node, x, y }`：`x / y` 是**真正用来探查的那个点**（可能是退路点，不一定是指针坐标），
 *  后面的「这个控件算不算用户要点的那个」要按这个点判，不能拿指针坐标硬套。
 *  🔴 `void el.offsetHeight` 不是凑数：只改 style 而不强制一次样式刷新，`elementFromPoint`
 *     有可能仍按**旧值**命中浮层自己（实测就是这样：探针永远返回浮层 ⇒ 判定永远走不到
 *     「底下是别的控件」那一支）。读一次布局属性把样式刷下去，代价是一次同步 reflow。
 *  🔴 兜底：万一探针还是命中浮层内部，返回 null 让上层走「只收面板」——
 *     宁可这一下不选，也绝不错改用户的值。 */
function elementUnder (e) {
  const el = panelEl.value
  if (!el) return null
  const prev = el.style.pointerEvents
  el.style.pointerEvents = 'none'
  void el.offsetHeight
  const target = e.target
  /** 退路点：这一条候选自己的矩形（横向只取靠左 24px —— 候选文字就在那儿） */
  const targetPoint = () => {
    if (!target || typeof target.getBoundingClientRect !== 'function') return null
    const r = target.getBoundingClientRect()
    if (!r || (!r.width && !r.height)) return null
    return { x: r.left + Math.min(r.width / 2, 24), y: r.top + r.height / 2 }
  }
  // 坐标缺失（个别输入通道给 0,0）时不要拿 (0,0) 去探 —— 那会探到页面左上角，
  // 得出「底下没控件」的错误结论，进而把候选写进值里。直接用退路点。
  let pt = (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : targetPoint()
  let node = pt ? document.elementFromPoint(pt.x, pt.y) : null
  if (!node || el.contains(node)) {
    // 还是浮层自己（含「点的是内边距 / 滚动条」这类情形）⇒ 换候选自己的矩形再探一次
    const alt = targetPoint()
    if (alt && (!pt || alt.x !== pt.x || alt.y !== pt.y)) {
      pt = alt
      node = document.elementFromPoint(alt.x, alt.y)
    }
  }
  el.style.pointerEvents = prev
  if (!node || el.contains(node)) return null
  return { node, x: pt.x, y: pt.y }
}

/** 这个控件**真的能操作**吗（≠「能聚焦」）。
 *  本页的「条码」「小单位换算比」都是 `readonly`：能聚焦，但点了什么也做不了 ——
 *  用户不可能是在点它，所以它不该把这一下从候选手上抢走。`disabled` 同理（本来就聚焦不了）。
 *  button / a / [tabindex] 上没有 readOnly 属性（undefined），照旧算数。 */
function usableControl (el) {
  if (!el || el.nodeType !== 1) return null
  if (el.disabled) return null
  if (el.readOnly) return null
  return el
}

/** 命中的节点 → 它代表的可操作控件（含 <label> 包着的那个）。
 *  🔴 `<label>` 这一支**只认框体本身压着这一下**的情形（指针落在那个输入框的矩形里）。
 *     为什么加这条限制：浮层盖住的往往是一整条 `label`（字段名 + 提示 + 输入框 + 报错行），
 *     若整条 label 都算「用户想点的控件」，浮层里压在这条 label 上的那几行候选就点不动了
 *     （点下去只是把焦点挪走，值没变）—— 那是把「误改」换成了「点不中」，一样是坏的。
 *     只认输入框矩形，能把让路的面积从「整条 label」缩到「那一个框」。
 *  🔴 坐标拿不到时**按控件处理**（不按候选）：这一支的全部意义是别擅自写值，
 *     判不出来就往安全的一侧倒。 */
function focusableOf (node, x, y) {
  if (!node || node.nodeType !== 1) return null
  // 命中容器本身或容器内部（卡片背景 / 标题 / 页脚）⇒ 底下没有「用户想点的控件」
  if (isContainer(node)) return null
  const ctl = usableControl(node.closest(FOCUSABLE_SEL))
  if (ctl && !isContainer(ctl)) return ctl
  const lb = node.closest('label')
  if (!lb || !usableControl(lb.control) || isContainer(lb.control)) return null
  const hasPoint = typeof x === 'number' && typeof y === 'number' && (x || y)
  if (!hasPoint) return lb.control
  const r = lb.control.getBoundingClientRect()
  if (!r || (!r.width && !r.height)) return null
  const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  return inside ? lb.control : null
}

function onPanelPointerDown (e) {
  if (e.button != null && e.button !== 0) return   // 右键 / 中键不接管
  passThrough = false
  const hit = e.target
  const onOption = !!(hit && hit.closest && hit.closest('.si-opt'))

  const under = elementUnder(e)
  const ctl = under ? focusableOf(under.node, under.x, under.y) : null
  if (ctl && ctl !== inpEl.value) {
    // 用户要的是底下那个控件：收面板 + 把焦点交过去，**不取候选**
    passThrough = true
    close()
    // 文本框类：按下的默认动作会把焦点又送回原控件（实测焦点最终落回「小单位」），
    // 所以这里必须拦掉默认动作，只保留我们自己给的焦点。
    // select / button / a 这类「点它就是要它自己动作」的不拦，让 click 正常发生。
    if (typeof ctl.matches === 'function' && ctl.matches(TEXTUAL_SEL)) e.preventDefault()
    try { ctl.focus({ preventScroll: true }) } catch (err) { try { ctl.focus() } catch (err2) { /* 不可聚焦就算了 */ } }
    // 🔴 兜底再补一次：同一次按下里浏览器还会跑默认动作（可能把焦点送回去）。
    //    放到下一个任务里校正一次，这才保证「点哪个框，焦点就在哪个框」。
    //    只在真的跑偏时才动手，正常情况不干扰浏览器。
    const goal = ctl
    setTimeout(() => {
      if (document.activeElement !== goal && document.contains(goal)) {
        try { goal.focus({ preventScroll: true }) } catch (err) { /* 不可聚焦就算了 */ }
      }
    }, 0)
    return
  }
  if (onOption) return        // 底下没别的控件 ⇒ 就是来选候选的，交给 @mousedown.prevent="pick"
  // 点在浮层空白 / 内边距 / 边缘 / 滚动条上，底下也没有控件 ⇒ 只收面板。
  // 🔴 但**不许顺手把焦点丢掉**：浮层是 Teleport 到 body 的，按下的默认动作会把焦点交给
  //    那个「焦点兜底容器」（模态根 `tabindex="-1"`）—— 用户接着打字就打到空处
  //    （QA 二报复验实测）。所以既拦掉默认动作，又显式把焦点收回输入框。
  e.preventDefault()
  close()
  refocusInput()
}

/** 把焦点收回本组件自己的输入框，且**不重开面板**（走 keepFocus 一次性标记）。 */
function refocusInput () {
  const el = inpEl.value
  if (!el) return
  if (document.activeElement === el) return
  keepFocus = true
  try { el.focus({ preventScroll: true }) } catch (err) {
    try { el.focus() } catch (err2) { /* 不可聚焦就算了 */ }
  }
  keepFocus = false
}

/* ---------------- 外部关闭 / 跟随滚动 ---------------- */

let raf = 0
let bound = false

function onDocDown (e) {
  if (!open.value) return
  const t = e.target
  if (inpEl.value && inpEl.value.contains(t)) return
  if (panelEl.value && panelEl.value.contains(t)) return
  close()
}

function onWinScroll (e) {
  if (!open.value) return
  // 面板自身的滚动（滚动条拖到列表底部）不算"页面滚了"
  if (panelEl.value && e.target instanceof Node && panelEl.value.contains(e.target)) return
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    if (!open.value) return
    const el = inpEl.value
    if (!el) return
    const r = el.getBoundingClientRect()
    // 输入框被滚出视口 ⇒ 面板跟过去也没意义，直接收掉
    if (r.bottom < 0 || r.top > (window.innerHeight || 0)) { close(); return }
    place()
  })
}

function onWinResize () {
  if (!open.value) return
  if (raf) return
  raf = requestAnimationFrame(() => { raf = 0; if (open.value) place() })
}

function bind () {
  if (bound) return
  bound = true
  // 捕获阶段：模态内部的滚动容器不会把 scroll 冒泡到 window，只能靠 capture
  document.addEventListener('mousedown', onDocDown, true)
  window.addEventListener('scroll', onWinScroll, true)
  window.addEventListener('resize', onWinResize)
}

function unbind () {
  if (!bound) return
  bound = false
  document.removeEventListener('mousedown', onDocDown, true)
  window.removeEventListener('scroll', onWinScroll, true)
  window.removeEventListener('resize', onWinResize)
}

watch(open, (v) => { if (v) bind(); else unbind() })

// 候选变化后高亮下标可能越界（例如刚敲了一个字把列表从 10 条缩到 0 条）
watch(filtered, (list) => {
  if (!open.value) return
  if (idx.value >= list.length) idx.value = list.length ? list.length - 1 : -1
  if (list.length === 0) idx.value = -1
})

onBeforeUnmount(() => {
  unbind()
  if (raf) cancelAnimationFrame(raf)
  raf = 0
})
</script>

<style scoped>
/* 🔴 全部颜色 / 间距 / 圆角 / 字号 / 阴影 / 层级都取本仓令牌，**不写死颜色、不写十六进制**：
   浅色深色两套自动跟随（令牌在 variables.css 的 :root 与 :root.dark 里各定义一份）。
   也不依赖 color-scheme —— 原生弹窗之所以黑底就是因为它只认 color-scheme，
   而本仓 :root 恒为 light，靠它等于把问题交回浏览器。
   ⚠️ 令牌禁止带 hex 兜底值：`scripts/check-tokens.mjs` 会把新文件里的 hex 直接判红。 */
.si { position: relative; width: 100%; display: block; }

.si-pop {
  position: fixed;
  z-index: var(--z-sug-pop);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--sp-1);
  background: var(--bg);
  border: 1px solid var(--bd);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  font-size: var(--fs-base);
  color: var(--t1);
  text-align: left;
}

.si-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.si-opt {
  display: flex;
  align-items: center;
  min-height: 28px;
  padding: 0 var(--sp-2);
  border-radius: var(--radius-sm);
  color: var(--t1);
  cursor: pointer;
  /* 单位名之类的短词不换行，避免一行候选撑成两行高 */
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.si-opt.on {
  background: var(--p-bg);
  color: var(--p-ink);
  font-weight: 600;
}

.si-empty {
  padding: var(--sp-2);
  color: var(--t3);
  font-size: var(--fs-sm);
  line-height: var(--lh-normal);
}
</style>
