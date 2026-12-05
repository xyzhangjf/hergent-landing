<template>
  <!-- ============================================================================
       PsiListShell —— 进销存列表页的「外壳」（v1013 / 阶段 2-1）
       ----------------------------------------------------------------------------
       收的是什么（**只收三页逐字重复、且与业务无关的那部分**）：
         · 根 `.inv-page`（flex 列外壳，三页规则逐字一致，样式在本组件 scoped 里）
         · 四态互斥：loading → Skeleton / error → 错误态 + 重试 / empty → 空态 / 有数据 → 内容
         · 分页器位置
       不收什么（**刻意不收，收了就会造出第二套真相来源**）：
         · 筛选区的 `.card xxx-filter` 外壳 —— 各页私有前缀挂在 scoped 样式上，
           壳统一改名会让三页 scoped 全部失效（视觉直接塌）。
         · `<table>` 本体 —— colgroup 定宽、冻结列 sticky 偏移（--psi-frz-N）、
           行内动作列各页差异巨大；壳吞进去就得给一堆透传 props，可读性反而更差。
         · 状态页签条 —— 共享件 `StatusTabs` 已自带 `#actions` 插槽，壳再包一层是重复。

       用法（筛选区那层 `.card` 由宿主页自己写，塞进 `#filter`）：
         <PsiListShell :loading="loading" :error="err" :empty="!rows.length"
                       empty-icon="refresh" :empty-desc="emptyText"
                       :empty-action-label="canWrite ? '新建' + title : ''"
                       empty-action-icon="plus"
                       @retry="load()" @empty-action="go(newTo)">
           <template #filter>…</template>
           <template #tabs>…</template>
           <template #notice>…</template>
           <div class="card isl-card">…table…</div>       ← 默认插槽（含分页器）
         </PsiListShell>

       ⚠️ 没有 `#pager` 插槽：分页器在三张列表页里都长在 `.xx-card` **内部**（贴表格下沿），
          是表格卡的一部分，不是壳的第五段。单独开个插槽反而逼宿主页把卡片拆开写。

       🔴 零视觉变更约束：本组件第一版只服务「已用 EmptyState 的页」，空态外壳是
          `<div class="card">` + EmptyState —— 与 InvTransferList / InvSaleList 原本
          逐字一致。老的内联 `.state-empty` 页面（采购列表）迁移时**文案与结构一并对齐**，
          不是"塞进壳里就自动变好"。
       ============================================================================ -->
  <div class="inv-page">
    <slot name="filter" />
    <slot name="tabs" />
    <slot name="notice" />

    <Skeleton v-if="loading" />

    <div v-else-if="error" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ error }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="$emit('retry')">
        重试
      </button>
    </div>

    <div v-else-if="empty" class="card">
      <EmptyState
        :icon="emptyIcon"
        :desc="emptyDesc"
        :action-label="emptyActionLabel"
        :action-icon="emptyActionIcon"
        @action="$emit('empty-action')"
      >
        <!-- 空态里的补充说明（采购退货「两条路都能建」那段）—— 由宿主页给。 -->
        <slot name="empty-extra" />
      </EmptyState>
    </div>

    <slot v-else />

    <!-- v1021（A-1）：表尾合计的**第二个落点**（可选）。
         多数页面把合计写在 `<table><tfoot>` 里（结构上属于表格，壳不该吞）；
         但「合计条」形态（不进表格、贴在表格下方的汇总行）此前没有统一位置，
         导致每页自己摆一段 —— 这里给一个插槽，不传则零渲染。 -->
    <slot name="summary" />

    <!-- v1021（A-1/A-4）：**选中态快捷操作条**（对齐舟谱「已选择 N 条记录 + 高频按钮」）。
         🔴 为什么必须收进壳：批量入口在表格**上方**的工具条菜单里，勾选却发生在表格**下方**
            ⇒ 勾完 5 张要往回滚一屏才找得到入口，或者以为"勾了没生效"。
         宿主页只管两件事：传 `selection-count` 与 `selection-actions`；
         执行仍走该页原有的 `pickBatch`（含二次确认与逐单回报）—— 壳不复制任何业务逻辑。 -->
    <div v-if="selectionCount > 0" class="isl-selbar" role="region" aria-label="已选单据的批量操作">
      <span class="isl-selbar-info">已选择 <b>{{ selectionCount }}</b> 条记录</span>
      <div class="isl-selbar-ops">
        <button v-for="a in selectionActions" :key="a.key" class="btn btn-ghost btn-sm"
                :disabled="selectionBusy || !!a.disabled"
                @click="$emit('selection-action', a.key)">{{ a.label }}</button>
        <button v-if="selectionClearable" class="btn btn-ghost btn-sm"
                :disabled="selectionBusy" @click="$emit('selection-clear')">取消选择</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import Skeleton from './Skeleton.vue'
import Icon from './Icon.vue'
import EmptyState from './EmptyState.vue'

defineProps({
  /** 首屏 / 重新查询中 —— 只盖住内容区，筛选区与页签保持可点（三页原本就是这口径）。 */
  loading: { type: Boolean, default: false },
  /** 请求失败的中文原因。空串 / null = 无错误。 */
  error: { type: String, default: '' },
  /** 查到了 0 行。**由宿主页判定**（`!rows.length`），本组件不猜。 */
  empty: { type: Boolean, default: false },
  /** 空态图标名（必须是 Icon.vue 的 ICONS 表里有的，否则静默兜底成齿轮）。 */
  emptyIcon: { type: String, default: 'inbox' },
  /** 空态描述文案。**由宿主页按「有无筛选条件」分档给**，壳不重写文案。 */
  emptyDesc: { type: String, default: '' },
  /** 空态动作按钮文案；空串则不显示按钮（比如没写权限时不摆一个点了 403 的按钮）。 */
  emptyActionLabel: { type: String, default: '' },
  emptyActionIcon: { type: String, default: '' },
  /** v1021：已勾选条数。0 = 整条不渲染（**不要把"没勾选"做成"0 条记录"的条**）。 */
  selectionCount: { type: Number, default: 0 },
  /** v1021：`[{ key, label, disabled? }]` —— 只放**该页已有**的批量动作，不新增动作。 */
  selectionActions: { type: Array, default: () => [] },
  /** v1021：批量执行中 ⇒ 条上所有按钮置灰（防连点重复提交）。 */
  selectionBusy: { type: Boolean, default: false },
  /** v1021：是否显示「取消选择」。默认显示；"只读批量"页面可关。 */
  selectionClearable: { type: Boolean, default: true },
})

defineEmits(['retry', 'empty-action', 'selection-action', 'selection-clear'])
</script>

<style scoped>
/* 列表页外壳：flex 列 ⇒ 下方 `.xx-card` 能 flex:1 占满剩余高度、再由 `.table-wrap`
   自己滚动（表头 / 合计行冻结的前提）。三张列表页原本各写一份、值逐字相同。
   🔴 为什么写在**本组件 scoped** 而不是 `styles/psi-list.css`：
      全仓 12 个页面在用 `.inv-page`，且声明并不一致（4 页是 `display:block`、
      3 个建单页是 `min-height:100%`）。写到全局就是与它们同权重同台竞争，
      谁赢取决于样式加载顺序 —— 构建顺序一变就漂。带 `[data-v-*]` 后权重 (0,2,0)
      稳压宿主页的 (0,1,0)，且只命中壳自己的根元素，零外溢。详见 psi-list.css 同段注释。 */
.inv-page { display: flex; flex-direction: column; min-height: 0; flex: 1 }

/* v1021：选中条样式**从 `InvTransferList.vue` 逐字搬来**（原 scoped 一份），
   现为全站唯一实现 ⇒ 三页观感一致，改一处三页同步。
   ⚠️ 同样留在 scoped 里：`.isl-selbar` 原先在调拨页 scoped 中权重 (0,2,0)，
      上提到全局会与宿主页同名类同台竞争（见上条同因）。 */
.isl-selbar {
  display: flex; align-items: center; gap: var(--sp-3);
  padding: var(--sp-h6) var(--sp-3); margin-top: var(--sp-2);
  background: var(--bg); border: 1px solid var(--p);
  border-radius: var(--radius-sm);
}
.isl-selbar-info { font-size: var(--fs-sm); color: var(--t3) }
.isl-selbar-info b { color: var(--p-ink) }
.isl-selbar-ops { display: flex; align-items: center; gap: var(--sp-h6); margin-left: auto }
</style>
