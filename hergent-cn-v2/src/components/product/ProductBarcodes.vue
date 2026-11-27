<script setup>
/* 商品档案 · 「主数据子表」页签 —— 条码子表（v979 从 ProductArchive.vue 拆出）
   ==========================================================================
   🔴 抽离纪律（v558 判据，别破）：函数体一字不改，只动「组件边界 + props/emits」。
   🔴 为什么「新增行」的输入态仍然留在父级（`draft` 对象）而不是搬进本组件：
      条码要先过 `isBarcodeOk` 格式闸才允许入库（父级校验，失败要 toast 且**保留用户输入**
      让人自己改）。若把输入态放本组件内、emit 后立刻清空，校验失败时用户刚敲的码就没了 ——
      正是 v804 定的「不要静默改掉用户输入」的反面。故组件只管「显示 + 抛事件」。
   🔴 样式随组件自含：scoped 父组件的 data-v 只打在子组件**根元素**上，
      中间那些 <td>/<div> 拿不到 ⇒ .pa-sub-* 必须在本文件重写一份（与另三个子表同源）。
      这不算「第二份口径」：它们是纯视觉规则，且四张子表结构本就一致。 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  draft: { type: Object, required: true },   // { code, type } —— 由父级持有，组件只读写字段
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['add', 'del'])
</script>

<template>
  <div class="pa-sub-add">
    <input v-model="draft.code" class="input" placeholder="条码（数字/字母/-/_，最多 32 位）">
    <select v-model="draft.type" class="input pa-sub-type">
      <option value="ean13">EAN-13</option>
      <option value="code128">Code128</option>
      <option value="qr">二维码</option>
      <option value="other">其它</option>
    </select>
    <button class="btn btn-sm btn-primary" :disabled="!draft.code || saving" @click="emit('add')">添加</button>
  </div>
  <table class="tbl pa-sub-tbl">
    <thead><tr><th>条码</th><th>类型</th><th class="pa-sub-op"></th></tr></thead>
    <tbody>
      <tr v-for="b in items" :key="b.id">
        <td>{{ b.barcode }}</td><td>{{ b.barcode_type }}</td>
        <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="saving" @click="emit('del', b.id)">删除</button></td>
      </tr>
      <tr v-if="!items.length"><td colspan="3" class="pa-empty">暂无其它条码</td></tr>
    </tbody>
  </table>
</template>

<style scoped>
.pa-sub-add{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap;margin:0 0 var(--sp-3)}
.pa-sub-add .input{flex:1 1 160px;min-width:120px}
.pa-sub-add .pa-sub-type{flex:0 0 120px}
.pa-sub-tbl{margin:0 0 var(--sp-4);border:1px solid var(--bd)}
.pa-sub-tbl td,.pa-sub-tbl th{padding:5px var(--sp-2);white-space:nowrap}
.pa-sub-op{width:74px;text-align:right}
.pa-empty{color:var(--t3);text-align:center;padding:var(--sp-h10) 0 !important}
</style>
