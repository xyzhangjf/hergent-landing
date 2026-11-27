<script setup>
/* ---- v655：编辑网格的**表头单元格**（一列一个 `<th>`）----
   诉求：父模板原先在表头 `<th>` 上直接读 `isCurColHd(ci)`（内部读 `selected`），
   而聚焦换格会 `selected.value = {r,c}` ⇒ 父组件 render effect 订阅 `selected`
   ⇒ 每聚焦一格父整模板重渲染一次（连带 295 行 vnode 重建）。
   把 `<th>` 连同选区判据（sel-col / cur-col-hd / aria-*）下沉到本组件，从 ctx 读
   ⇒ 聚焦换格只重渲染「新旧当前列」这两个表头格，父组件 0 次重渲染。

   🔴 为什么抽的是**编辑网格**表头（Forecast.vue 的 `.edit-tbl`），不是只读网格：
      只读网格表头（view 态）不读 isCurColHd，且编辑态下只读网格根本不挂载（0 行）。
   🔴 样式：根级规则（.th / .qty-th / .frozen / .sel-col / .cur-col-hd）经「子组件根
      继承父 scope id」+ Forecast.vue 的 :deep 规则继续生效；本文件只自备原 Forecast.vue 里
      **非 :deep 的后代**规则（.cust-hd / .col-resizer）—— 根级元素拿不到父 scope，
      这些后代规则若不在此复制会静默丢失（手柄 / 客户名输入框的外观全没）。
      v876：客户列表头 ✕ 删除按钮移除 ⇒ .col-del 规则随之删除，Icon 导入也不再需要。 */
import { inject } from 'vue'
import { FC_ROW_CTX } from './rowCtx.js'

const props = defineProps({
  ci:   { type: Number, required: true },   // 该列在整个网格里的列号（含左侧主列）
  kind: { type: String, required: true },   // 'master'（主列） | 'unit'（客户/期次列）
  col:  { type: Object, default: null },    // kind==='master' 时的列定义（含 key/cls/fixed/label）
  unit: { type: Object, default: null },    // kind==='unit' 时的客户列（含 name/role）
  ui:   { type: Number, default: -1 },      // unit 在 cross.units 里的下标
})

const ctx = inject(FC_ROW_CTX)
if (!ctx) throw new Error('[ForecastHeadCell] 缺少 FC_ROW_CTX 注入')

/* 🔴 v948（与 v947 报单格同一条纪律）：客户列改名框的「正在输入原串」缓冲。
   为什么必须有：`:value="unit.name"` 是**派生值**（提交后才改），编辑期间任何一次重渲染
   都会把它算回**旧名字** ⇒ 用户敲到一半的字被整段抹掉（同一行的数字格在 150ms 防抖落值时
   就会触发这类重渲染）。缓冲只在"光标停在这一格"期间生效，`@change` 提交后立即作废。
   ⚠️ 用普通变量、不用 ref：每键一次响应式写就是每键一次重渲染（v845 实测 ~121ms/键）；
      模板里只能经**函数**读它（`nameVal`），dev 下裸 `let` 经 `$setup` 会取到快照。 */
let nameTyping = { ui: -1, txt: '' }
function nameVal (u, ui) { return nameTyping.ui === ui ? nameTyping.txt : u.name }
function nameInput (e, ui) { nameTyping = { ui, txt: e.target.value } }
function nameCommit (u, ui, e) {
  /* 先让父级改名（它会校验/落库/回写列名），再作废缓冲 ⇒ 显示立刻回到 `unit.name` 的真相。 */
  ctx.renameCol(ui, e.target.value)
  nameTyping = { ui: -1, txt: '' }
}
function nameBlur () { nameTyping = { ui: -1, txt: '' } }

/* 右键菜单：主列 openHdrCtx(e, key, 'master')；客户列 openHdrCtx(e, name, 'qty', ui)。
   与原 Forecast.vue 表头两条 `<th>` 上的 `@contextmenu.prevent` 逐字等价。 */
function onCtx (e) {
  if (props.kind === 'master') ctx.openHdrCtx(e, props.col.key, 'master')
  else ctx.openHdrCtx(e, props.unit.name, 'qty', props.ui)
}
</script>

<template>
  <th scope="col"
      :class="kind === 'master'
        ? ['th', col.cls, { frozen: col.fixed || col.key === ctx.frozenExtra, 'sel-col': ctx.inColSpan(ci), 'cur-col-hd': ctx.isCurColHd(ci) }]
        : ['qty-th', { 'sel-col': ctx.inColSpan(ci), 'cur-col-hd': ctx.isCurColHd(ci) }]"
      :aria-current="ctx.isCurColHd(ci) ? 'true' : null"
      :aria-selected="ctx.inColSpan(ci) ? 'true' : null"
      :style="kind === 'master' ? (col.fixed ? 'left:' + ctx.frozenLeftOf(col.key) : (col.key === ctx.frozenExtra ? 'left:' + ctx.frozenRight() : '')) : ''"
      @mousedown="ctx.onHeadDown(ci, $event)"
      @mouseover="ctx.onHeadOver(ci)"
      @contextmenu.prevent="onCtx($event)">
    <template v-if="kind === 'master'">
      <div class="th-in">
        <span>{{ col.label }}</span>
      </div>
      <!-- v875（2026-11-14）：改单态列头的「漏斗（筛选）」与「＋（插入列）」两枚按钮已移除，
           与查看态 v874 统一 —— 两态功能都在列头右键菜单里，且菜单原本就齐全：
             · 筛选 → 「筛选… / 修改筛选…」（startHdrFilter，同一份 Excel 面板）；
             · 插入列 → 改单态菜单已有「← 在左侧插入列 / → 在右侧插入列」（带位置，比单条
               「新增一列…」更明确），冻结列则是「新增列（冻结列之后）」⇒ 不重复造入口。
           客户列（qty）表头本来就没有这两枚；v876 起连 ✕ 删除按钮也移除，只剩名称输入框 + 改宽手柄。
           这里只留标题文字 + .col-resizer；点击排序 / 右键菜单 / onHeadDown 选整列 /
           @mousedown.stop 手势 / 右键 openHdrCtx 全部原样。 -->
      <span class="col-resizer" @mousedown.stop.prevent="ctx.startResize($event, col.key)" @click.stop></span>
    </template>
    <template v-else>
      <!-- v876（2026-11-14）：客户列表头的 ✕「删除该客户列」已移除 —— 误删风险高
           （20px 高、52px 宽的表头里，✕ 紧贴改名输入框，本想点输入框就删掉整列），
           而删列在**两处右键菜单**里都有：表头右键「删除列」（hdrDeleteCol → delCol）与
           单元格右键「删除列」（ctxDeleteCol → delCol），同一条唯一漏斗、行为完全等价。
           客户列现在只保留「改名输入框 + 改宽手柄」，右键 / 拖拽 / 选整列全部不受影响。 -->
      <div class="cust-hd">
        <input :value="nameVal(unit, ui)" class="cell-input cell-cust" @input="nameInput($event, ui)" @change="nameCommit(unit, ui, $event)" @blur="nameBlur()" :title="unit.role || '报单单元'">
      </div>
      <span class="col-resizer" @mousedown.stop.prevent="ctx.startResize($event, unit.name)" @click.stop></span>
    </template>
  </th>
</template>

<style scoped>
/* 原 Forecast.vue 里**非 :deep 的后代**规则副本（根级元素继承不到父 scope ⇒ 必须自备）。
   逐字复制，不重写，避免列宽手柄 / 客户名输入框 / 删除按钮外观漂移。 */
.cust-hd{display:flex;align-items:center;gap:var(--sp-1)}
.col-resizer{position:absolute;top:0;right:-3px;width:9px;height:100%;cursor:col-resize;z-index:5;touch-action:none}
.col-resizer::after{content:'';position:absolute;right:3px;top:8%;height:84%;width:2px;border-radius:var(--radius-hair);background:var(--resizer-bg)}
.col-resizer:hover::after,.col-resizer.active::after{background:var(--p)}
/* v876：.col-del（客户列表头 ✕）两条规则随按钮一并删除 —— 两态表头已无任何 .col-del 元素，
   留着就是死样式。删按钮不改变 .cust-hd / .col-resizer ⇒ 列宽、行高、命中区零变化。 */
</style>
