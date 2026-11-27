<script setup>
/* 商品档案 · 「主数据子表」页签 —— 供应商货号 / 进价子表（v979 从 ProductArchive.vue 拆出）
   ==========================================================================
   一个商品可由多个供应商供货，各自有不同的货号与进价（同一商品在不同厂家结算价不同）。
   🔴 抽离纪律同 ProductBarcodes.vue：函数体不动，只切组件边界；输入态留在父级 `draft`。 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  draft: { type: Object, required: true },        // { supplier_id, supplier_sku, supplier_price }
  supplierOptions: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['add', 'del'])
</script>

<template>
  <div class="pa-sub-add">
    <select v-model="draft.supplier_id" class="input">
      <option value="">选择供应商</option>
      <option v-for="s in supplierOptions" :key="s.id" :value="s.id">{{ s.name }}</option>
    </select>
    <input v-model="draft.supplier_sku" class="input" placeholder="供应商货号（选填）">
    <input v-model="draft.supplier_price" class="input pa-sub-num" type="number" min="0" step="0.01" placeholder="进价（元）">
    <button class="btn btn-sm btn-primary" :disabled="!draft.supplier_id || saving" @click="emit('add')">添加</button>
  </div>
  <table class="tbl pa-sub-tbl">
    <thead><tr><th>供应商</th><th>货号</th><th class="num">进价(元)</th><th class="pa-sub-op"></th></tr></thead>
    <tbody>
      <tr v-for="s in items" :key="s.id">
        <td>{{ s.supplier_name || '—' }}</td><td>{{ s.supplier_sku || '—' }}</td><td class="num">{{ s.supplier_price }}</td>
        <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="saving" @click="emit('del', s.id)">删除</button></td>
      </tr>
      <tr v-if="!items.length"><td colspan="4" class="pa-empty">暂无供应商记录</td></tr>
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
