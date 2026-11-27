<script setup>
/* 商品档案 · 「价格」页签 —— 价格矩阵（按单位档位）（v979 从 ProductArchive.vue 拆出）
   ==========================================================================
   🔴 这个表最容易出事的一点：它**不参与**预报页「单价(进价/箱)」与「本期需付款」的计算。
      矩阵是独立明细表（PUT /api/products/{pid}/unit-prices），而预报算钱只认主档
      `products.factory_price`（元/大单位）。两处不同源是 v234 起的既有设计，
      但界面长期没说清 ⇒ 用户 2026-11-14 在矩阵里填了进价、发现预报没变，报障「保存失败」。
      故那段说明文字是**功能的一部分**，不许精简掉（契约测试 product-price-caliber 钉着）。
   🔴 行数据与父级 `priceRows` 是同一批引用（父级还要拿它算 priceDirty / 一起保存），
      本组件只做展示与就地编辑，不持有副本。
   🔴 scoped 样式边界：`.pm-wrap/.pm-input/.pm-c/.cb-hit` 是**全局**（variables.css），
      不必也不能在这里重写；只有 `.pm-tip` 与 `.pa-fp-unit` / `.pa-hint` 是页面私有的，
      故在本文件各留一份（父组件 scoped 的 data-v 只打在子组件根元素上，管不到内部）。 */
const props = defineProps({
  rows: { type: Array, default: () => [] },
  isAdd: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  canSave: { type: Boolean, default: false },
  /** 结算单位名（大单位，如「件」）—— 用于说明文字里的「元/件」，由父级按商品算好传进来 */
  packUnit: { type: String, default: '件' },
})
const emit = defineEmits(['save'])
</script>

<template>
  <p class="pm-tip">
    本表按<b>单位档位</b>单独维护价格，<b>不参与</b>预报页「单价(进价/箱)」与「本期需付款」的计算 ——
    那两处只认上面的<b>「进价」（元/{{ packUnit }}）</b>。
    要让预报算钱用这个价，请填上面那个「进价」，矩阵这里不用重复填。
  </p>
  <div class="pm-wrap">
    <table class="tbl">
      <thead><tr>
        <th>单位档位</th><th class="num">批发价</th><th class="num">零售价</th><th class="num">最低售价</th><th class="num">进价<span class="pa-fp-unit">元/该档单位</span></th><th>允许改价</th><th>允许看成本</th>
      </tr></thead>
      <tbody>
        <tr v-for="row in rows" :key="row.level">
          <td>{{ row.name || '—' }}</td>
          <td class="num"><input v-model="row.wholesale_price" class="input pm-input" type="number" min="0" step="0.01"></td>
          <td class="num"><input v-model="row.retail_price" class="input pm-input" type="number" min="0" step="0.01"></td>
          <td class="num"><input v-model="row.min_price" class="input pm-input" type="number" min="0" step="0.01"></td>
          <td class="num"><input v-model="row.purchase_price" class="input pm-input" type="number" min="0" step="0.01"></td>
          <td class="pm-c"><label class="cb-hit"><input type="checkbox" v-model="row.allow_reprice"></label></td>
          <td class="pm-c"><label class="cb-hit"><input type="checkbox" v-model="row.allow_view_cost"></label></td>
        </tr>
      </tbody>
    </table>
    <!-- v335 按钮级门禁：PUT /api/products/{pid}/unit-prices ⇒ data/update（入口判断留在父级） -->
    <!-- v689：新增时价格矩阵随**主保存**一起落库（那时才有 pid），故不给独立按钮。 -->
    <button v-if="!isAdd && canSave" type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="emit('save', false)">{{ saving ? '保存中…' : '保存价格矩阵' }}</button>
    <span v-else-if="isAdd" class="pa-hint">点底部「保存」时一起写入</span>
  </div>
</template>

<style scoped>
.pm-tip{margin:0 0 var(--sp-2);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm);
  background:var(--bg2);border:1px solid var(--bd);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.pm-tip b{color:var(--t1)}
/* v887：「进价」是元/大单位，而这一格以前摆的是小单位名（桶）⇒ 用户按桶填、系统按件存，金额差 10 倍。
   现在表头写明「元/件」、填价下方实时回算小单位价。说明性文字一律 --t2（--t3 对比度不足）。 */
.pa-fp-unit{display:block;font-size:var(--fs-xs);font-weight:400;color:var(--t2);line-height:var(--lh-tight);white-space:nowrap}
/* v241：11px + --t3 的实测对比度只有 2.5:1（WCAG AA 正文要求 4.5:1）⇒ 12px + --t2。 */
.pa-hint{font-size:var(--fs-sm);color:var(--t2);font-weight:400;margin-left:var(--sp-1)}
</style>
