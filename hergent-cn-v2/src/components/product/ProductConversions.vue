<script setup>
/* 商品档案 · 「主数据子表」页签 —— 单位换算子表（v979 从 ProductArchive.vue 拆出）
   ==========================================================================
   如「1 箱 = 12 件」。已删除的（is_active=0）后端不返回，故这里不判软删。
   🔴 与「包装单位」页签的小/中/大单位**不是同一份数据**：那三档是
      `products.medium_ratio / large_ratio`（档案主档字段，算价与开单只认它），
      本表是 `unit_conversions` 明细表（多对多换算，供开单时选任意单位对）。
      两处并存是既有设计，别把它们"合并" —— 合并会改变开单换算口径。
   🔴 抽离纪律同 ProductBarcodes.vue：函数体不动，只切组件边界；输入态留在父级 `draft`。 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  draft: { type: Object, required: true },   // { from_unit, ratio, to_unit }
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['add', 'del'])
</script>

<template>
  <div class="pa-sub-add">
    <input v-model="draft.from_unit" class="input" placeholder="从单位（如 箱）">
    <span class="pa-conv-eq">=</span>
    <input v-model="draft.ratio" class="input pa-conv-ratio" type="number" min="0" step="0.0001" placeholder="数量">
    <input v-model="draft.to_unit" class="input" placeholder="到单位（如 件）">
    <button class="btn btn-sm btn-primary" :disabled="!draft.from_unit || !draft.to_unit || saving" @click="emit('add')">添加</button>
  </div>
  <table class="tbl pa-sub-tbl">
    <thead><tr><th>从单位</th><th class="num">数量</th><th>到单位</th><th class="pa-sub-op"></th></tr></thead>
    <tbody>
      <tr v-for="c in items" :key="c.id">
        <td>{{ c.from_unit }}</td><td class="num">{{ c.ratio }}</td><td>{{ c.to_unit }}</td>
        <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="saving" @click="emit('del', c.id)">删除</button></td>
      </tr>
      <tr v-if="!items.length"><td colspan="4" class="pa-empty">暂无换算关系</td></tr>
    </tbody>
  </table>
</template>

<style scoped>
.pa-sub-add{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap;margin:0 0 var(--sp-3)}
.pa-sub-add .input{flex:1 1 160px;min-width:120px}
.pa-sub-add .pa-conv-ratio{flex:0 0 90px}
.pa-conv-eq{color:var(--t2);font-weight:600;padding:0 var(--sp-1)}
.pa-sub-tbl{margin:0 0 var(--sp-4);border:1px solid var(--bd)}
.pa-sub-tbl td,.pa-sub-tbl th{padding:5px var(--sp-2);white-space:nowrap}
.pa-sub-op{width:74px;text-align:right}
.pa-empty{color:var(--t3);text-align:center;padding:var(--sp-h10) 0 !important}
</style>
