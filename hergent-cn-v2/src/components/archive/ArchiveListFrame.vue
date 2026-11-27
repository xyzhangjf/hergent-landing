<template>
  <!--
    档案列表共享骨架（v990 · 2026-11-22 对标舟谱档案管理列表）
    ============================================================================
    分工边界：壳管「四段式布局 + 视觉统一」，页管「筛什么、显示什么列、怎么操作」。
      ✅ 壳负责：筛选区两行骨架、左树面板外框与工具条槽、表格外框、底部统计栏、
                 全族统一的序号列与列设置挂点。
      ❌ 壳不负责：具体筛选项、树的内容、表格列、分页逻辑 —— 全走 slot。

    🔴 三个刻意的取舍（别"为了对齐"改掉）：
      ① 深筛保持各页现有的「更多筛选」折叠（比舟谱永远摆一排更省版面，是我们已有的优点）。
      ② 左树工具条只提供**外观槽**：增删改指向各页已有的字典/管理入口，不在壳里新造后端。
      ③ 序号列由壳统一渲染（对齐舟谱），但各页可传 :numbered="false" 关掉（如单位档案）。

    ⚠️ 尺寸/颜色只用 variables.css 令牌，禁止硬编码 hex/px。
  -->
  <div class="alf-page">
    <!-- ① 筛选区：首行常用项 + 更多筛选折叠 + 查询/重置 -->
    <div class="alf-filter">
      <div class="alf-filter-main"><slot name="filter" /></div>
      <div class="alf-filter-actions">
        <slot name="filter-extra" />
        <button type="button" class="btn btn-primary btn-sm" :disabled="loading" @click="$emit('query')">查询</button>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="loading" @click="$emit('reset')">重置</button>
      </div>
    </div>
    <div v-if="$slots['filter-more']" class="alf-filter-more"><slot name="filter-more" /></div>

    <!-- ② 主体：左树（可选）+ 右表 -->
    <div class="alf-main" :class="{ 'alf-with-tree': $slots.tree }">
      <aside v-if="$slots.tree" class="alf-tree">
        <div class="alf-tree-hd">
          <span>{{ treeTitle }}</span>
          <span class="alf-tree-tools"><slot name="tree-tools" /></span>
        </div>
        <div class="alf-tree-body"><slot name="tree" /></div>
      </aside>

      <section class="alf-content">
        <!-- 工具栏：右上按钮组（导入/导出/批量/新建），顺序由页面决定 -->
        <div class="alf-toolbar"><slot name="toolbar" /></div>

        <div class="alf-table-wrap">
          <table class="tbl alf-tbl">
            <thead>
              <tr>
                <th v-if="selectable" class="alf-col-chk"><SelectAllCheckbox :checked="allSelected" @toggle="$emit('toggle-all', $event)" /></th>
                <th v-if="numbered" class="alf-col-idx">序号</th>
                <slot name="head" />
              </tr>
            </thead>
            <tbody>
              <slot name="body" />
              <tr v-if="!loading && !total"><td :colspan="colspan" class="alf-empty"><slot name="empty">暂无数据</slot></td></tr>
            </tbody>
          </table>
          <div v-if="loading" class="alf-loading">加载中…</div>
        </div>

        <!-- ④ 底部统计 + 分页 -->
        <div class="alf-foot">
          <span class="alf-selected">已选择 {{ selectedCount }} 条</span>
          <span class="alf-total">共 {{ total }} 条记录</span>
          <div class="alf-pager"><slot name="pager" /></div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import SelectAllCheckbox from '../SelectAllCheckbox.vue'

defineProps({
  treeTitle: { type: String, default: '' },
  numbered: { type: Boolean, default: true },
  selectable: { type: Boolean, default: false },
  allSelected: { type: Boolean, default: false },
  selectedCount: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
  colspan: { type: Number, default: 10 }
})
defineEmits(['query', 'reset', 'toggle-all'])
</script>

<style scoped>
.alf-page { display: flex; flex-direction: column; height: 100%; min-height: 0 }

.alf-filter { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3) }
.alf-filter-main { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; flex: 1 1 auto }
.alf-filter-actions { display: flex; align-items: center; gap: var(--sp-2); margin-left: auto }
.alf-filter-more { margin-bottom: var(--sp-3) }

.alf-main { display: flex; flex: 1 1 0; min-height: 0; gap: var(--sp-4) }
.alf-tree { flex: 0 0 var(--tree-w, 200px); display: flex; flex-direction: column; min-height: 0;
  background: var(--bg1); border: 1px solid var(--bd); border-radius: var(--radius-md) }
.alf-tree-hd { display: flex; align-items: center; gap: var(--sp-2); flex: 0 0 auto;
  padding: var(--sp-3) var(--sp-3); font-weight: 600; color: var(--t1); border-bottom: 1px solid var(--bd) }
.alf-tree-tools { margin-left: auto; display: inline-flex; gap: var(--sp-1); font-weight: 400; font-size: var(--fs-sm) }
.alf-tree-body { flex: 1 1 0; min-height: 0; overflow: auto; padding: var(--sp-2) }

.alf-content { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column }
.alf-toolbar { display: flex; align-items: center; gap: var(--sp-2); flex: 0 0 auto;
  margin-bottom: var(--sp-3); min-height: 32px }
.alf-toolbar > :first-child { margin-right: auto }

.alf-table-wrap { position: relative; flex: 1 1 0; min-height: 0; overflow: auto;
  background: var(--bg1); border: 1px solid var(--bd); border-radius: var(--radius-md) }
.alf-tbl { width: 100%; border-collapse: collapse }
.alf-col-chk { width: 40px }
.alf-col-idx { width: 56px; color: var(--t3); font-variant-numeric: tabular-nums }
.alf-empty { padding: var(--sp-7) !important; text-align: center; color: var(--t2) }
.alf-loading { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  background: var(--bg4); color: var(--t2); opacity: .85 }

.alf-foot { display: flex; align-items: center; gap: var(--sp-4); flex: 0 0 auto;
  padding: var(--sp-2) var(--sp-1); color: var(--t2); font-size: var(--fs-sm) }
.alf-selected { color: var(--p-ink) }
.alf-pager { margin-left: auto }
</style>
