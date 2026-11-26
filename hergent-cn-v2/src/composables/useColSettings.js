/**
 * 列设置的「列数据集 + 可见性 + 顺序 + 冻结列 + 云端持久化」统一封装
 * （v432 起，配合 ColMenuPanel.vue；v1008 补顺序与冻结列）。
 *
 * ## 为什么存在
 * 原先「序号表头换成齿轮 + 勾选可选列显隐」的逻辑只在 `/inventory/purchase` 一处手写，
 * 现在要把它推广到全站 16 个表格页。列菜单的**定位/限高**（`useColMenu`）与**云端同步**
 * （`useColPrefs`）已是唯一实现，本 composable 再补上「中间这层」—— 列清单、默认可见性、
 * isVisible / toggleCol / resetCols —— 让各页只写「自己的列清单」这一份差异化数据，其余全复用。
 *
 * ## 不负责什么
 * 齿轮的点击开合、面板的 fixed 定位由 ColMenuPanel.vue 内部的 useColMenu 负责；
 * 本 composable 只产出 `isVisible / toggleCol / resetCols`，以及云端读写（通过 useColPrefs）。
 *
 * ## 用法（逐字照抄，类名/命名见 §2.6.1）
 *   const COLS = [
 *     { key: 'prod', label: '商品',   core: true },
 *     { key: 'code', label: '条码',   core: false },
 *     ...
 *   ]
 *   const { isVisible, toggleCol, resetCols, panel } = useColSettings('customer-archive', COLS)
 *   // 表头/单元格：<th v-if="isVisible('code')">条码</th>  /  <td v-if="isVisible('code')">…</td>
 *   // 齿轮（替换原 <th class="seq-th">序号</th>）：
 *   //   <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="15"/></button></th>
 *   // 面板（放在表格附近，常驻挂载，由内部 v-if 控制显隐）：
 *   //   <ColMenuPanel ref="panel" :col-list="COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />
 *   // 齿轮点击：function openColMenu(e){ panel.value && panel.value.open(e) }
 *
 * ## ══ v1008：可选「拖拽排序 + 冻结列」════════════════════════════════════════
 * 第三个参数 `opts` 是**默认关闭**的开关组，不传 = 与 v1007 之前逐字同行为：
 *
 *   useColSettings('INV-SALE-LIST', COLS, {
 *     orderable:   true,                 // 面板出现「调整顺序」拖拽；colOrder 生效
 *     freezeable:  true,                 // 面板出现「冻结列」开关；frozenKey 生效
 *     fixedFrozen: 'order_no',           // 恒冻结、不参与开关的列（左侧第一位）
 *     freezeKeys:  ['customer', 'wh'],   // 可被冻结的列（语义上值得常驻的列，别把金额/日期列进来）
 *   })
 *
 * 🔴 为什么默认关闭、而不是给全站 27 页都开：本仓的表格是**逐列写 v-if 的表头**，
 *    顺序与冻结不是配置一项就能变的 —— 宿主页必须自己改成 `v-for="orderedCols"`、
 *    自己给第二冻结列挂 `.psi-frz-4` 与 `--psi-frz-4` 偏移。没改的页面若把开关打开，
 *    就是**点了没反应的假控件**（`ColMenuPanel` 头部那条老注释说的正是这件事）。
 *    所以：开关由宿主页显式声明"我具备这个能力"，本 composable 只负责状态与持久化。
 *
 * 🔴 云端 cfg（`ui_col_prefs.cfg`）是**只增不改**的：没开 opts 的页面，
 *    `snapshot()` 写出去的仍只有 `{vis}`（或 `{vis, extra}`），与改动前**逐字一致**；
 *    开了 opts 的页面才多出 `order` / `frozen` 两个键。后端 `col_pref_save` 把 cfg
 *    当整体 JSON 存（只校验 dict 与大小）⇒ 零后端改动，且旧配置（只有 vis）读回来
 *    自动落到默认顺序/默认冻结列，不需要迁移脚本、不会丢用户存过的显隐。
 */
import { ref, computed, onMounted } from 'vue'
import { useColPrefs } from './useColPrefs.js'

/** 「不冻结」的哨兵值 —— 与采购列表 `FREEZE_OPTIONS` 的 `{key:'none'}` 同字面，
 *  面板拿它判「没有任何一列处于第二冻结位」。空串也当不冻结（老配置里可能是 ''）。 */
const NO_FREEZE = 'none'

export function useColSettings (page, colList, opts = {}) {
  const cols = Array.isArray(colList) ? colList : []
  const orderable = opts.orderable === true
  const freezeable = opts.freezeable === true
  /** 恒冻结、不参与开关的列（左侧第一位）。空串 = 本页没有恒冻结列。 */
  const fixedFrozen = String(opts.fixedFrozen || '')
  /** 可被用户点开关冻结的列。**必须显式列出** —— 默认空表 = 一个都冻不了。 */
  const freezeKeys = Array.isArray(opts.freezeKeys) ? opts.freezeKeys.slice() : []

  // 默认可见性：core（固定列）恒显示、不参与勾选；可选列默认全开，
  // 除非该列显式写 `def: false`（v452：采购单详情把「批次号 / 到期日」收进列设置，
  // 与舟谱的 11 列口径对齐 —— 数据不删，只是默认不占屏幕）。
  // ⚠️ 没传 `def` 的页行为不变（仍默认全开）：本 composable 被全站 16 个表格页共用，
  //    不能为了某一页把全局默认值翻过来。
  function defaultVis () {
    const v = {}
    cols.forEach(c => { if (!c.core) v[c.key] = c.def !== false })
    return v
  }
  const colVis = ref(defaultVis())

  /* ---- v1008：顺序与冻结列（默认值都是「不动」）---- */
  function defaultOrder () { return cols.map(c => c.key) }
  const colOrder = ref(defaultOrder())
  /** 当前处于**第二冻结位**的列 key；等于 `fixedFrozen` 或 `NO_FREEZE` 都表示"没有第二冻结列"。 */
  const frozenKey = ref(fixedFrozen || NO_FREEZE)

  function isVisible (key) {
    const c = cols.find(x => x.key === key)
    if (!c) return true
    return c.core || colVis.value[key] !== false
  }
  function toggleCol (key) {
    const c = cols.find(x => x.key === key)
    if (!c || c.core) return
    colVis.value = { ...colVis.value, [key]: !(colVis.value[key] !== false) }
    persistCols()
  }
  function resetCols () {
    colVis.value = defaultVis()
    persistCols()
  }

  /* ---- 顺序 / 冻结：三个写入口，都在自己内部持久化 ---- */

  /** 拖拽换位。`from` / `to` 是**面板渲染行的下标**，等于 `colOrder` 的下标
   *  （面板直接用 colOrder 渲染，见 ColMenuPanel 的 rows）。 */
  function moveCol (from, to) {
    if (!orderable) return
    const a = colOrder.value.slice()
    if (!Number.isInteger(from) || !Number.isInteger(to)) return
    if (from < 0 || to < 0 || from >= a.length || to >= a.length || from === to) return
    const moved = a.splice(from, 1)[0]
    if (!moved) return
    a.splice(to, 0, moved)
    colOrder.value = a
    persistCols()
  }

  /** 点冻结开关。**单选**：点开 → 成为第二冻结列；点同一列 → 取消（回 `NO_FREEZE`）。
   *  恒冻结列（`fixedFrozen`）不接受点击 —— 面板那格的开关是 disabled 的。 */
  function setFrozen (key) {
    if (!freezeable) return
    const k = String(key || '')
    if (!k || k === fixedFrozen) return
    if (!freezeKeys.includes(k)) return
    frozenKey.value = (frozenKey.value === k) ? NO_FREEZE : k
    persistCols()
  }

  /** 恢复默认顺序 + 冻结列（**不动显隐** —— 显隐归 `resetCols()` 与面板底部那个按钮）。 */
  function resetLayout () {
    if (!orderable && !freezeable) return
    colOrder.value = defaultOrder()
    frozenKey.value = fixedFrozen || NO_FREEZE
    persistCols()
  }

  /** 是否落在**第二冻结位**（宿主页据此挂 `.psi-frz-4`）。恒冻结列不算。 */
  function isSecondFrozen (key) {
    const fk = frozenKey.value
    return !!fk && fk !== NO_FREEZE && fk !== fixedFrozen && key === fk
  }

  /**
   * 最终渲染顺序（宿主页 `v-for` 用它，别再自己 filter）。
   *
   *   · 顺序 = 用户拖过的 `colOrder`；`colOrder` 里没有登记的新列追加末尾
   *     （升级后新增列不会凭空消失）；登记了但已不存在的键丢弃。
   *   · 可见性 = core 恒显 + `colVis`。
   *   · 开了 `fixedFrozen` ⇒ 那一列**强制归位最左**（左侧 sticky 偏移是硬值，
   *     它一旦被拖到中间，后面冻结列的 left 会落在不存在的宽度上）。
   *   · 第二冻结列紧随其后；它若被隐藏了就不冻（否则会留一个空槽把后续列挤开）。
   */
  const orderedCols = computed(() => {
    const map = Object.fromEntries(cols.map(c => [c.key, c]))
    const out = []
    for (const k of colOrder.value) { const c = map[k]; if (c) out.push(c) }
    for (const c of cols) if (!colOrder.value.includes(c.key)) out.push(c)
    const vis = out.filter(c => c.core || colVis.value[c.key] !== false)
    if (!orderable && !freezeable) return vis
    const head = fixedFrozen ? vis.filter(c => c.key === fixedFrozen) : []
    let rest = fixedFrozen ? vis.filter(c => c.key !== fixedFrozen) : vis.slice()
    const fk = frozenKey.value
    if (freezeable && fk && fk !== NO_FREEZE && fk !== fixedFrozen) {
      const hit = rest.find(c => c.key === fk)
      if (hit) rest = [hit].concat(rest.filter(c => c.key !== fk))
    }
    return head.concat(rest)
  })

  /* v789：除「列显隐」之外的**页面级布尔偏好**（首个用例：采购单「是否录生产日期」）。
     与 colVis 分开存，理由有三：① 它不是表格列，混进列清单会让列设置面板出现一个
     不存在的「列」；② resetCols() 重置列时不该顺手重置它；③ 后端 col_pref_save
     把 cfg 当整体 JSON 存（只校验 dict 与大小），加 extra 键零后端改动。
     🔴 没设过 extra 的页面，写出去的 cfg 与改动前**逐字一致**（不带 extra 键），
        全站 27 个宿主页行为不变。 */
  const extra = ref({})
  function isExtra (key, def = false) {
    const v = extra.value[key]
    return typeof v === 'boolean' ? v : def
  }
  function setExtra (key, value) {
    extra.value = { ...extra.value, [key]: !!value }
    persistCols()
  }

  // 可见性落云端：进站先同步一次；本地改动 debounce 推上去。
  const prefs = useColPrefs(page, {
    apply: (cfg) => {
      if (cfg && cfg.vis) {
        const v = defaultVis()
        Object.keys(v).forEach(k => { if (typeof cfg.vis[k] === 'boolean') v[k] = cfg.vis[k] })
        colVis.value = v
      }
      if (cfg && cfg.extra && typeof cfg.extra === 'object') {
        extra.value = { ...cfg.extra }
      }
      /* v1008：只有声明了能力的页面才读 order / frozen。
         ⚠️ 老配置（v1007 之前存的，只有 vis）**不覆盖**默认顺序与默认冻结列 ——
            这不叫"配置丢了"，它本来就没存过这两项。 */
      if (orderable && cfg && Array.isArray(cfg.order) && cfg.order.length) {
        const known = cfg.order.filter(k => cols.some(c => c.key === k))
        const added = defaultOrder().filter(k => !known.includes(k))
        colOrder.value = known.concat(added)
      }
      if (freezeable && cfg && typeof cfg.frozen === 'string' && cfg.frozen) {
        frozenKey.value = cfg.frozen
      }
      // 存下来的冻结列可能已经不在可选项里（列被撤了 / 换了一套列清单）⇒ 退回默认，
      // 否则会是一个永远不生效、界面上又显示"已冻结"的死状态。
      if (freezeable) {
        const fk = frozenKey.value
        const ok = !fk || fk === NO_FREEZE || fk === fixedFrozen || freezeKeys.includes(fk)
        if (!ok) frozenKey.value = fixedFrozen || NO_FREEZE
      }
    },
    snapshot: () => _snapshot(),
  })
  function _snapshot () {
    const o = { vis: colVis.value }
    if (Object.keys(extra.value).length) o.extra = extra.value
    /* 🔴 只增不改：没开能力的页面写出去的 cfg 与 v1007 之前**逐字一致**。 */
    if (orderable) o.order = colOrder.value
    if (freezeable) o.frozen = frozenKey.value
    return o
  }
  function persistCols () { prefs.push(_snapshot()) }

  onMounted(() => { prefs.syncFromCloud() })

  return {
    colVis, isVisible, toggleCol, resetCols, persistCols, isExtra, setExtra,
    /* v1008 */
    colOrder, frozenKey, orderedCols, moveCol, setFrozen, resetLayout, isSecondFrozen,
    orderable, freezeable, fixedFrozen, freezeKeys,
  }
}
