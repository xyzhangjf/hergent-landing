<script setup>
/* 商品档案 · 「主数据子表」页签 —— 按仓补货点子表（v979 从 ProductArchive.vue 拆出）
   ==========================================================================
   不同仓库可设不同的补货点与安全库存（`warehouse_reorder_points`，按 product_id+warehouse_id upsert）。
   🔴 表体那两列是**就地可改**的（改完点行尾「更新」才写库）：`items` 里的对象与父级
      `reorderPoints` 是**同一批引用** ⇒ 在格子里改数字 = 改父级数组里的值，不会另存一份。
      这是刻意的：原实现就是这样，拆组件时不许顺手加一层本地副本（那会让「更新」传回旧值）。
   🔴 抽离纪律同 ProductBarcodes.vue：函数体不动，只切组件边界；输入态留在父级 `draft`。 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  draft: { type: Object, required: true },   // { warehouse_id, reorder_point, safety_stock }
  warehouseOptions: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['add', 'save'])
</script>

<template>
  <div class="pa-sub-add">
    <select v-model="draft.warehouse_id" class="input">
      <option value="">选择仓库</option>
      <option v-for="w in warehouseOptions" :key="w.id" :value="w.id">{{ w.name }}</option>
    </select>
    <input v-model="draft.reorder_point" class="input pa-sub-num" type="number" min="0" step="1" placeholder="补货点(件)">
    <input v-model="draft.safety_stock" class="input pa-sub-num" type="number" min="0" step="1" placeholder="安全库存(件)">
    <button class="btn btn-sm btn-primary" :disabled="!draft.warehouse_id || saving" @click="emit('add')">保存</button>
  </div>
  <table class="tbl pa-sub-tbl">
    <thead><tr><th>仓库</th><th class="num">补货点(件)</th><th class="num">安全库存(件)</th><th class="pa-sub-op"></th></tr></thead>
    <tbody>
      <tr v-for="r in items" :key="r.id">
        <td>{{ r.warehouse_name || '—' }}</td>
        <td class="num"><input v-model="r.reorder_point" class="input pa-sub-num" type="number" min="0" step="1"></td>
        <td class="num"><input v-model="r.safety_stock" class="input pa-sub-num" type="number" min="0" step="1"></td>
        <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="saving" @click="emit('save', r)">更新</button></td>
      </tr>
      <tr v-if="!items.length"><td colspan="4" class="pa-empty">暂无按仓补货点</td></tr>
    </tbody>
  </table>
</template>

<style scoped>
.pa-sub-add{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap;margin:0 0 var(--sp-3)}
.pa-sub-add .input{flex:1 1 160px;min-width:120px}
.pa-sub-add .pa-sub-num{flex:0 0 110px}
.pa-sub-tbl{margin:0 0 var(--sp-4);border:1px solid var(--bd)}
.pa-sub-tbl td,.pa-sub-tbl th{padding:5px var(--sp-2);white-space:nowrap}
.pa-sub-op{width:74px;text-align:right}
.pa-sub-num{width:90px}
.pa-empty{color:var(--t3);text-align:center;padding:var(--sp-h10) 0 !important}
</style>
