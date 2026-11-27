<template>
  <div class="page">
    <!-- 🔴 v396（2026-10-08）**退役模块内页签**（老板 Q3 A）：
         原来这里铺一排固定页签（员工/客户/供应商/品牌/商品/仓库/渠道与价格），
         点侧栏任何一条进来都会看到**整组** ⇒ 正是老板说的
         「点一个字段，把整个模块的所有标签全展示出来」。
         现在各自成为一个**标签**（对齐舟谱「点一个开一个」）：侧栏「档案管理」
         弹窗里 7 个条目各开一个标签（`Shell.vue` 的 `NAV` 已齐），
         页内不再有页签条。

         ⚠️ 下方 `TABS` / `tabs` + 兜底 `watch` **必须保留** —— 它们退役后唯一的用途是
            「落在不可见页签时自动落到第一个可见页」（v332 必修项）：
            `/archive/employees` 要 `hr` 模块，没有 `hr` 的角色（如主管）一进来就落在
            不可见页上；删掉兜底 = 页签没了、面板也空白，用户只会报「档案管理打不开」。 -->
    <div class="archive-panel">
      <EmployeeArchive v-if="activeTab === 'employees'" />
      <CustomerArchive v-if="activeTab === 'customers'" />
      <BrandArchive v-if="activeTab === 'brands'" />
      <ProductArchive v-if="activeTab === 'products'" />
      <!-- S1.2：单位档案（只读聚合，来自商品主档，不另建单位表） -->
      <UnitArchive v-if="activeTab === 'units'" />
      <!-- S2：单据选项（8 类参数化维护，字段与选项全部来自后端元数据） -->
      <DictArchive v-if="activeTab === 'dicts'" />
      <!-- S3：期初建账（7 项 + 平衡校验 + 锁定状态机） -->
      <OpeningBalance v-if="activeTab === 'opening'" />
      <!-- S5：自定义字段（定义维护；值在三类档案的编辑弹窗里填） -->
      <CustomFields v-if="activeTab === 'fields'" />
      <WarehouseArchive v-if="activeTab === 'warehouses'" />
      <!-- v387（2026-10-06）批次 1.2：供应商档案 = 第 7 个页签 -->
      <SupplierArchive v-if="activeTab === 'suppliers'" />
      <PriceChannels v-if="activeTab === 'prices'" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmployeeArchive from './EmployeeArchive.vue'
import CustomerArchive from './CustomerArchive.vue'
import BrandArchive from './BrandArchive.vue'
import ProductArchive from './ProductArchive.vue'
// S1.2：单位档案（只读聚合视图，来自商品主档三档单位，不新建单位表）
import UnitArchive from './UnitArchive.vue'
// S2：单据选项（账户/费用/收入/调账/标签/结算期限/业务类型/科目 —— 一个页服务 8 类）
import DictArchive from './DictArchive.vue'
// S3：期初建账向导（opening_balances 表 + /api/opening/* 端点）
import OpeningBalance from './OpeningBalance.vue'
// S5：自定义字段定义页（值与定义共用 custom_fields / custom_field_values）
import CustomFields from './CustomFields.vue'
import WarehouseArchive from './WarehouseArchive.vue'
// v387（2026-10-06）批次 1.2：供应商档案（`contacts.type='supplier'`）—— 第 7 个页签。
//   它装的不是新数据：生产 tenant_1 早有 **38 家供应商**（舟谱导入进来的），
//   只是**一直没有页面**能看/能改它们 ⇒ 本页是"补入口"，不是"新功能"。
import SupplierArchive from './SupplierArchive.vue'
// v311：渠道与价格并入本容器当第 6 个页签（侧栏不再单列）。见模板里那段门禁说明。
import PriceChannels from './PriceChannels.vue'
import { canSee } from '../constants/pages'

const route = useRoute()
const router = useRouter()

function tabFromPath(p) {
  // v990：客户全屏编辑路由（/archive/customers/new、/archive/customers/:id/edit）
  // 必须映射回 customers 页签 —— 否则 endsWith('/customers') 不成立，会静默落回员工档案。
  if (/\/archive\/employees(\/new|\/\d+\/edit)$/.test(p)) return 'employees'
  if (/\/archive\/customers(\/new|\/\d+\/edit)$/.test(p)) return 'customers'
  if (/\/archive\/suppliers(\/new|\/\d+\/edit)$/.test(p)) return 'suppliers'
  if (/\/archive\/brands(\/new|\/\d+\/edit)$/.test(p)) return 'brands'
  if (/\/archive\/warehouses(\/new|\/\d+\/edit)$/.test(p)) return 'warehouses'
  if (/\/archive\/products(\/new|\/\d+\/edit)$/.test(p)) return 'products'
  if (p.endsWith('/products')) return 'products'
  // S1.2：`/archive/units` 必须登记，否则刷新会静默落回「员工档案」页签（同 suppliers 的坑）
  if (p.endsWith('/units')) return 'units'
  if (p.endsWith('/dicts')) return 'dicts'
  if (p.endsWith('/opening')) return 'opening'
  if (p.endsWith('/fields')) return 'fields'
  if (p.endsWith('/brands')) return 'brands'
  if (p.endsWith('/warehouses')) return 'warehouses'
  // v387（2026-10-06）：`/archive/suppliers` 必须在这里登记，否则**刷新该 URL 会静默
  //   落回「员工档案」页签**（URL 与内容对不上，且没有任何报错）。
  //   ⚠️ 判据顺序：`/suppliers` 与 `/customers` 互不冲突，但两者都必须排在最后那行
  //      `return ... ? 'customers' : 'employees'` **之前** —— 那行是兜底分支。
  if (p.endsWith('/suppliers')) return 'suppliers'
  // v311：`/archive/prices` —— 顺序无所谓（各分支互斥），但必须在这里登记，
  //   否则刷新 `/archive/prices` 会静默落回「员工档案」页签（URL 与内容对不上）。
  if (p.endsWith('/prices')) return 'prices'
  return p.endsWith('/customers') ? 'customers' : 'employees'
}

/* v990：activeTab 改为**从路由直接派生**的 computed，而不是 ref + watch。
   🔴 原因：6 个编辑路由和客户/品牌/仓库等列表路由都渲染同一个 Archive 组件，
      Vue 复用实例不重建；原来 ref+watch 在「标签栏切换 / 连续 goto」时 watch 与
      goTab 的主动赋值打架，出现「URL 已是仓库编辑、页面还停在品牌编辑」的串台。
      computed 只读 route.path，来源唯一，结构上不可能串台。
   goTab 也不再直接赋值 —— 只 router.replace，让 computed 跟着路由走。 */
const activeTab = computed(() => tabFromPath(route.path))

function goTab(t) {
  const target = '/archive/' + t
  if (route.path !== target) router.replace(target)
}

/* v332（2026-09-29）：页签的定义表 —— **顺序 = 用户心智顺序**（人 → 客户 → 品牌 → 商品
   → 仓库 → 价格），不要按模块分组重排；`path` 必须与 `constants/pages.js` 的登记行逐条对应
   （那是可见性的唯一源，这里只负责渲染）。
   v387（2026-10-06）：插入「供应商档案」。位置 = **客户档案之后**（第 3 位）——
   与「客户 / 供应」成对的心智顺序一致（都是"往来单位"），且**排在品牌/商品之前**：
   供应商是品牌与商品的上游（你在哪个品牌下有什么商品，取决于你从哪家进货）。
   ⚠️ 改动本表**必须**同批确认三处：本表 / `pages.js` 的 `/archive/suppliers` 行 /
   `router/index.js` 的 `archive.children` —— 缺任一处即「假入口」或「假封锁」。 */
const TABS = [
  { key: 'employees',  path: '/archive/employees',  label: '员工档案' },
  { key: 'customers',  path: '/archive/customers',  label: '客户档案' },
  { key: 'suppliers',  path: '/archive/suppliers',  label: '供应商档案' },
  { key: 'brands',     path: '/archive/brands',     label: '品牌档案' },
  { key: 'products',   path: '/archive/products',   label: '商品档案' },
  { key: 'units',      path: '/archive/units',      label: '单位档案' },
  { key: 'dicts',      path: '/archive/dicts',      label: '单据选项' },
  { key: 'opening',    path: '/archive/opening',    label: '期初建账' },
  { key: 'fields',     path: '/archive/fields',     label: '自定义字段' },
  { key: 'warehouses', path: '/archive/warehouses', label: '仓库档案' },
  // v311：渠道与价格并入本容器（侧栏不再单列）。它**必须**带门禁 —— 本容器比它宽：
  //   `/archive` 对 BIZ_ROLES（含 主管 / 业务员）开放，而价格只给 老板 / 管理员 / 会计。
  //   三层同源（本表 + `pages.js::/archive/prices` + 路由守卫）⇒ 手敲 URL 也进不去。
  { key: 'prices',     path: '/archive/prices',     label: '渠道与价格' }
]
const tabs = computed(() => TABS.filter(t => canSee(t.path)))

/* v332：兜住「落在不可见页签上」这一种状态。
   🔴 它**不是**防御性代码，是必修：`/archive` 的路由 redirect 是**写死**
      `/archive/employees` 的，而员工档案要 `hr` 模块 —— 没有 `hr` 的角色（如主管）
      一进来就落在**不可见**的页签上：页签条一个都不渲染、面板空白，用户只会报「档案管理打不开」。
   这里把它落到第一个可见页签。v341 起容器门槛改为 `module:'data'`，故只要能进本容器（持 data）
   就至少能看到「品牌档案 / 商品档案 / 供应商档案 / 渠道与价格」四个 data 页签，`tabs` 不会为空；
   真为空时**不 replace**，以免把用户推进重定向死循环。 */
watch(tabs, (list) => {
  if (!list.length) return
  if (!list.some(t => t.key === activeTab.value)) goTab(list[0].key)
}, { immediate: true })
</script>

<style scoped>
/* 🔴 v722：把高度链从 `.view-wrap` 一路打通到子页（`.page → .archive-panel → 子页 .page`）。
   为什么必须在这里补：`.view-wrap` 高度确定（`flex:1;min-height:0`），但本文件的
   `.page`（块级、高度 auto）和 `.archive-panel` 都在中间，于是子页那句
   `height:100%` 解析不出确定高度（百分比在 auto 高度上退化为 auto）⇒ 子页的
   「填充版」布局失效，`.card` 只剩 min-height（商品档案实测面板 198px、表格 61px）。
   ⇒ 本层两个容器各补一句：`.page` 拿一屏高、`.archive-panel` 吃掉剩余高度。
   ⚠️ 对其它档案子页零影响：它们不声明 `flex` ⇒ 仍是内容高度，超出照旧由
      `.view-wrap` 出滚动条（overflow 仍 visible，溢出量计入 scrollHeight）。
   用途见 `ProductArchive.vue` 的「填充版」注释（老板口径：一个页面只留一个滚动区）。 */
.page { display: flex; flex-direction: column; height: 100% }
.archive-panel { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0 }
/* v396：`.module-tabs` 的样式块已随页签条一起删除（净删除，无迁移遗漏）。
   ⚠️ 它本就是 UI-SPEC §6.2「同一视觉语言不写第二份」的一处历史欠账 ——
      全站页签早已统一用全局 `.main-tabs`，本页私有的这份从来就是重复；
      而全局 `.main-tabs` 本轮也退出了这些模块（改由标签栏承担）。 */
.archive-panel :deep(.page) { padding: 0; margin: 0; }
/* 嵌入时隐藏子页面各自标题，避免与父级 tab 重复。
   ⚠️ 2026-09-13 真机 E2E 修正：原规则 `.page-hd{display:none}` 把**整块**页头藏了，
   而各子页面的**操作按钮**恰好就在 `.page-hd`（.split 变体）里面 ——
   于是 商品档案的「补进价 / 新增 / 导入 / 导出」、员工与客户档案的「同步」全都点不到
   （`Archive.vue` 自 2026-08-31 引入 tab 壳起一直如此）。改法：只藏标题块，保留工具条并右对齐。 */
.archive-panel :deep(.page-hd) { display: none; }
.archive-panel :deep(.page-hd.split) { display: flex; justify-content: flex-end; margin: 0 0 var(--sp-3); }
.archive-panel :deep(.page-hd.split > div:first-child) { display: none; }
</style>
