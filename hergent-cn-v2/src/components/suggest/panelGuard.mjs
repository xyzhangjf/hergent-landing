/* ============================================================================
   panelGuard — 候选浮层的「让路」逻辑（纯 ESM，零 Vue 依赖）。

   为什么单独成模块（不是为分层好看）：
     这段逻辑此前长在 `SuggestInput.vue` 的 `<script setup>` 里。契约测试要证明
     「浮层压在别的控件上时不许替用户做决定」，只能靠正则切函数体 + `new Function`
     拼源码跑（白盒）。那种判据对**重构过敏**：函数改名、加一个参数、改成 async，
     契约就误红甚至整段崩；更糟的是它证不了行为，只证了「源码里出现过某个词」。
     抽成模块后，契约可以直接 `import` 真函数、用普通对象桩驱动，判据变成行为级。

   🔴 逻辑从组件**原样搬出**，只做两处改动：
     ① 闭包里的 `passThrough` / `panelEl` / `inpEl` 换成注入依赖；
     ② 「下拉框」那一支按真机实测重写（旧写法会让原生下拉要点两次，见 onPointerDown 注释）。
   🔴 全模块必须保持**同步**：让路与还原之间一旦跨 `await` / 微任务，
     这次按下的后续事件就已经落到旧 DOM 上，等于白让一次。
   ========================================================================== */

/** 可聚焦控件选择器。
 *  🔴 `[tabindex]` 必须带 `:not([tabindex="-1"])`（一个字符的雷）：
 *     `tabindex="-1"` 是「可编程聚焦的**焦点兜底容器**」，不是「用户想操作的控件」。
 *     模态根 `<div class="pa-modal pa-edit" tabindex="-1">` 正是这么写的，而 `closest()`
 *     是**向上爬**的 —— 只要浮层压在这块卡片上的任意位置，`closest('[tabindex]')`
 *     都会命中模态根，于是整张卡片被当成可操作控件、候选全部让路。
 *     实测：全屏模式下中/大单位面板 10 条候选 **0 条**能点；改掉这一个字符后 8/10。 */
export const FOCUSABLE_SEL = 'input, select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])'

/** 「这次按下只需要把焦点交给它、别的不需要」的控件：文本框类。
 *  对它们要 preventDefault，否则按下的默认动作会在我们 focus() 之后又把焦点抢回去
 *  （真机实测：焦点最终落回原来的输入框，用户以为没反应）。 */
export const TEXTUAL_SEL = 'input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=reset]), textarea'

/** 原生下拉框。**必须单独认**：它的「默认动作」就是展开原生候选列表，
 *  一旦我们替它 preventDefault 或替它 focus()，用户就得点两次（见 onPointerDown 注释）。 */
export const SELECT_SEL = 'select'

/** 容器型节点（模态根 / 抽屉根 / 页面根 / 表格壳）：**能聚焦，但不是「用户想操作它」**。
 *  有些容器挂 `tabindex="-1"` 只为「打开时把焦点兜进去」「Esc 能收全局键」，
 *  点它等于点空白。命中这类节点一律按「底下没有控件」处理 ⇒ 候选正常选中。
 *  两道保险：选择器里已经排除 `tabindex="-1"`，这里再挡一次 —— 将来谁写出别的容器
 *  （例如带 `contenteditable=false` 的壳、或者又给容器加了 `tabindex="-1"`）也不会重演。 */
export function isContainer (el) {
  if (!el || el.nodeType !== 1) return false
  if (typeof el.matches !== 'function') return false
  if (el.matches('input, select, textarea')) return false      // 表单控件永远不算容器
  if (el.isContentEditable) return false                       // 可编辑区算「能操作」
  if (el.getAttribute('tabindex') === '-1') return true
  return false
}

/** 这个控件**真的能操作**吗（≠「能聚焦」）。
 *  本页的「条码」「小单位换算比」都是 `readonly`：能聚焦，但点了什么也做不了 ——
 *  用户不可能是在点它，所以它不该把这一下从候选手上抢走。`disabled` 同理（本来就聚焦不了）。
 *  button / a / [tabindex] 上没有 readOnly 属性（undefined），照旧算数。 */
export function usableControl (el) {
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
export function focusableOf (node, x, y) {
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

/** 打开面板时的状态复位：**无条件**展示全量候选（不拿输入框既有值过滤）。
 *  `state` 是 `{ open, typed, idx }` 三个 ref 对象；`place()` 现算浮层位置。
 *  🔴 `typed` 必须打回 false —— 那一行删掉，聚焦时就会按当前值过滤，
 *     正是用户报的「小单位下拉只有『件』」那条（原生 datalist 的病）。
 *  ⚠️ 顺带复位的 `passThrough` 在调用方（组件）里做：它是一次性闭包标记，
 *     不属于面板状态，放进本函数会让「状态复位」和「手势标记」两件事缠在一起。 */
export function resetForOpen (state, place) {
  state.open.value = true
  state.typed.value = false
  state.idx.value = -1
  place()
}

/**
 * 造一个「浮层让路」守卫。所有对组件闭包的读写都从参数进来，逻辑本身与组件无关。
 *
 * @param {object} deps
 * @param {() => (Element|null)} deps.getPanelEl 取浮层根节点（`.si-pop`）
 * @param {() => (Element|null)} deps.getInputEl 取本组件自己的输入框
 * @param {() => void} deps.close 收起面板
 * @param {() => void} deps.refocusInput 把焦点收回本组件输入框（且不重开面板）
 * @param {() => void} deps.markPass 置「这一下不取候选」的一次性标记
 * @param {() => boolean} deps.takePass 读并清掉该标记（读一次即失效）
 * @returns {{ onPointerDown: (e: Event) => void, elementUnder: (e: Event) => ({node: Element, x: number, y: number}|null) }}
 */
export function createPanelGuard (deps) {
  const { getPanelEl, getInputEl, close, refocusInput, markPass, takePass } = deps

  /** 这一下真正压在浮层底下的是什么（浮层先让路，命中完立刻还原 —— 全程同步）。
   *  返回 `{ node, x, y }`：`x / y` 是**真正用来探查的那个点**（可能是退路点，不一定是指针坐标），
   *  后面的「这个控件算不算用户要点的那个」要按这个点判，不能拿指针坐标硬套。
   *  🔴 `void el.offsetHeight` 不是凑数：只改 style 而不强制一次样式刷新，`elementFromPoint`
   *     有可能仍按**旧值**命中浮层自己（实测就是这样：探针永远返回浮层 ⇒ 判定永远走不到
   *     「底下是别的控件」那一支）。读一次布局属性把样式刷下去，代价是一次同步 reflow。
   *  🔴 兜底：万一探针还是命中浮层内部，返回 null 让上层走「只收面板」——
   *     宁可这一下不选，也绝不错改用户的值。 */
  function elementUnder (e) {
    const el = getPanelEl()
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
    let node = pt ? globalThis.document.elementFromPoint(pt.x, pt.y) : null
    if (!node || el.contains(node)) {
      // 还是浮层自己（含「点的是内边距 / 滚动条」这类情形）⇒ 换候选自己的矩形再探一次
      const alt = targetPoint()
      if (alt && (!pt || alt.x !== pt.x || alt.y !== pt.y)) {
        pt = alt
        node = globalThis.document.elementFromPoint(alt.x, alt.y)
      }
    }
    el.style.pointerEvents = prev
    if (!node || el.contains(node)) return null
    return { node, x: pt.x, y: pt.y }
  }

  /** 同步把浮层从命中/绘制里摘掉。
   *  🔴 光靠 `close()` 不够：面板是 `v-if`，Vue 要到 nextTick 才真把它从 DOM 摘走，
   *     而这次按下的后续事件就在同一帧里派发 —— 上一帧的浮层还压在那个控件上。
   *     先 `display:none` 保证用户看到的是「浮层立刻消失、底下那个控件露出来」，
   *     而不是「浮层还挂着、原生下拉从它下面冒出来」。 */
  function hidePanelNow () {
    const el = getPanelEl()
    if (el && el.style) el.style.display = 'none'
  }

  /** 按下瞬间的判定（从组件原样搬出的判定分支，「下拉框」那一支本轮按实测修过，见下方）。
   *
   *  症状：小单位候选开着 → 用户去点下面的「中单位」输入框 → 命中浮层里的候选项 →
   *        小单位被改成那个候选（实测「件」→「盒」），用户根本没想改小单位。
   *  为什么不能用 click 判：click 时元素早已拿到焦点、默认行为也发生了，来不及。
   *
   *  ⚠️ 取舍（重要，别当成 bug 再改回去）：判据是「这一下底下压着一个**别的、真能操作的控件**」，
   *     此时优先把焦点交给那个控件、不取候选。代价是——当某条候选项正好压在邻座**可编辑**
   *     控件的框体上时，那一条不能用鼠标点（键盘 ↑↓ 和直接输入照样可选）。
   *     反过来如果优先取候选，用户「点下面那个框」就永远是被改成错值，两种错里这是更坏的那种。
   *     所以判定顺序是：**底下的可编辑控件优先 > 候选项 > 只收面板**。
   *  🔴 只让**能编辑**的控件优先：本页的「条码」「小单位换算比」都是 `readonly`，
   *     点它们没有任何用处，用户不可能是在点它 —— 它们不该把这一下从候选手上抢走。
   */
  function onPointerDown (e) {
    if (e.button != null && e.button !== 0) return   // 右键 / 中键不接管
    // 丢弃上一手势可能残留的标记（等价于原来的 `passThrough = false`）。
    // 标记是一次性的：真被 pick() 消费掉时这里读到 false，无副作用。
    takePass()
    const hit = e.target
    const onOption = !!(hit && hit.closest && hit.closest('.si-opt'))

    const under = elementUnder(e)
    const ctl = under ? focusableOf(under.node, under.x, under.y) : null
    const self = getInputEl()
    if (ctl && ctl !== self) {
      // 用户要的是底下那个控件：收面板 + 把焦点交过去，**不取候选**
      markPass()

      /* 下拉框：**一次点击就要到位**（用户点的就是这个下拉，那就让它的原生候选列表正常展开）。
         🔴 实测（2026-12-12，真机 Chrome 158 / 商品编辑「包装单位」页签）：
            ① 旧写法只 `close()` + `focus()`：mousedown 要么仍落在候选项上（被
               `@mousedown.prevent` 吃掉），要么落在已经被摘掉的浮层上 → 目标退化成 BODY。
               结果：焦点虽然给了 select，原生下拉却**不展开**，用户得点第二次。
            ② 「同步 display:none 让浏览器把 mousedown 派给 select」这条**做不到**：
               Chrome 在这次按下的 pointerdown 那一刻就把 mousedown 的命中目标定死了
               （实测 mousedown 派发时 `elementFromPoint` 已经返回 SELECT、`e.target` 却是 BODY）。
               目标已消失 ⇒ 事件退化成 BODY，select 永远收不到那一下。
          ⇒ 所以：`preventDefault()` 掐掉这条**注定落空的** mousedown（否则它会把刚打开的
             原生列表 / 焦点打掉），然后显式 `focus()` + `showPicker()` 唤起原生下拉。
             `showPicker()` 是标准 API（Chrome 99+ / Safari 16+ / Firefox 101+），
             在 pointerdown 里有用户激活，可以正常调用；不支持时 try/catch 兜住，
             焦点仍在 select 上（键盘←↓仍可展开），不会出现「点了完全没反应」。
         🔴 值一个字不动：`markPass()` 已置位，后面的 pick（若还发生）一律放行。 */
      if (typeof ctl.matches === 'function' && ctl.matches(SELECT_SEL)) {
        e.preventDefault()
        hidePanelNow()
        close()
        try { ctl.focus({ preventScroll: true }) } catch (err) { try { ctl.focus() } catch (err2) { /* 不可聚焦就算了 */ } }
        try {
          if (typeof ctl.showPicker === 'function') ctl.showPicker()
        } catch (err) { /* 老浏览器 / 无用户激活：保持「已聚焦」，不抛错打断后续事件 */ }
        return
      }

      close()
      // 文本框类：按下的默认动作会把焦点又送回原控件（实测焦点最终落回「小单位」），
      // 所以这里必须拦掉默认动作，只保留我们自己给的焦点。
      // button / a 这类「点它就是要它自己动作」的不拦，让 click 正常发生。
      if (typeof ctl.matches === 'function' && ctl.matches(TEXTUAL_SEL)) e.preventDefault()
      try { ctl.focus({ preventScroll: true }) } catch (err) { try { ctl.focus() } catch (err2) { /* 不可聚焦就算了 */ } }
      // 🔴 兜底再补一次：同一次按下里浏览器还会跑默认动作（可能把焦点送回去）。
      //    放到下一个任务里校正一次，这才保证「点哪个框，焦点就在哪个框」。
      //    只在真的跑偏时才动手，正常情况不干扰浏览器。
      const goal = ctl
      setTimeout(() => {
        if (globalThis.document.activeElement !== goal && globalThis.document.contains(goal)) {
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

  // 把放行标记的两个入口一并返回：`pick()` 要在「随后的 mousedown」里问一句
  // 「这一下是不是已经判定给底下的控件了」，调用点写成 `guard.takePass()` 最清楚。
  return { onPointerDown, elementUnder, markPass, takePass }
}
