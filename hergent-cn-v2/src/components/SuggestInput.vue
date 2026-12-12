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
/* 浮层「让路」那一段（谁是浮层底下真正的控件）抽成了纯 ESM 模块：
   `tests/unit-suggest.contract.mjs` 直接 import 它做行为级断言，不再正则切源码。
   组件这边只剩薄适配层（见下方 guard / onPanelPointerDown / pick）。 */
import { createPanelGuard, resetForOpen } from './suggest/panelGuard.mjs'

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
  passThrough = false
  // 面板状态复位（open / typed / idx）在 panelGuard 里，逻辑与抽离前逐字一致：
  // 聚焦**无条件**全量候选（typed 必须打回 false）。
  resetForOpen({ open, typed, idx }, place)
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
  // 这一下已经被判定为「用户其实在点下层的控件」⇒ 不许把候选写进值里。
  // 标记是**一次性**的：takePass() 读完即清，避免陈旧值吞掉下一次真选。
  if (guard.takePass()) return
  if (v == null) return
  emit('update:modelValue', v)
  emit('pick', v)
  close()
}

/* 判定本身全部搬到了 `./suggest/panelGuard.mjs`（选择器、容器识别、可用性过滤、
   探查与让路分支都在那儿，逻辑一字未改）。这里只留适配：
   组件自己的东西（面板节点 / 输入框 / 收起 / 收焦点 / 一次性放行标记）以参数注入。 */
const guard = createPanelGuard({
  getPanelEl: () => panelEl.value,
  getInputEl: () => inpEl.value,
  close,
  refocusInput,
  markPass: () => { passThrough = true },
  takePass: () => { const v = passThrough; passThrough = false; return v },
})

/** 模板里的 `@pointerdown` 落点：直接转给守卫，组件不再持有判定逻辑。 */
function onPanelPointerDown (e) {
  guard.onPointerDown(e)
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

/* 🔴 尺寸基线只在这里写一次（2026-12-12 收回）：内部 input 的 32px 高 + 10px 左右内边距。
   为什么非得写在组件里：scoped 的 `data-v` 只落到子组件**根节点**（`.si` 那层 div），
   **落不进下面的 <input>**，所以宿主页写 `.sup-f .input{height:32px}` 根本选不中它，
   它会退回全局 `.input` 的 40px / 16px —— 同一行相邻字段一高一矮，真机 40 vs 32。
   此前这段规则在 4 个宿主页各抄了一份 `:deep(.si-input){…}`，逐字相同；改一处漏三处
   是必然的，所以收回到组件单点。
   性能级：`.si-input[data-v]` = (0,2,0) > 全局 `.input` = (0,1,0)，够用；
   宿主若确有特殊覆盖，仍可用 `:deep()`（(0,3,0)）压过这里，不必改本文件。 */
.si-input { height: 32px; padding: 0 var(--sp-h10); }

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
