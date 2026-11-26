<template>
  <ReportUnavailable
    :title="title"
    :module-name="title"
    :detail="'市场营销这类业务当前不在系统覆盖范围内 —— 没有建立对应的数据表，也不采集这类数据。'"
  />
</template>

<script setup>
/* 市场营销区「诚实空态」通用页（v638）：/mkt 下的空态页全部复用本组件，
   按路由 meta.title 显示对应模块名，绝不编造数据。

   🔴 v1009（阶段 0-1）：`title` 必须用 **computed**，不能是 setup 里求值一次的常量。
      这 16 条路由挂的是**同一个组件**，Vue Router 在它们之间切换时会**复用实例**
      ⇒ `setup` 不重跑 ⇒ 常量 title 停在第一次进的那个名字。
      线上实测（2026-11-26）：从「借货单」点进「市场核销」，页头仍写「借货单」，
      正文跟着说「还没有『借货单』这块业务的数据」—— 整页在说谎。
      同族教训：同路由只改 query 时 `onMounted` 不重跑（v1003 两个汇总页）。 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ReportUnavailable from '../../components/ReportUnavailable.vue'

const route = useRoute()
const title = computed(() => (route.meta && route.meta.title) || '市场营销模块')
</script>
