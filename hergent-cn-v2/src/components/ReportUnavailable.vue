<template>
  <div class="page">
    <div class="page-hd">
      <div>
        <h2>{{ title }}</h2>
        <span class="page-sub">{{ subtitle }}</span>
      </div>
      <!-- v1009（阶段 0-1）：19 个诚实空态页统一挂这枚标记。
           🔴 为什么必须有它：此前只有正文里一句「框架已就绪、数据待接入」，
              客户进来看到一张空表 + 一段解释，判断不出「这是还没做」还是「我的数据丢了」。
              一枚「未启用」把话说到前面，正文再解释缺什么。 -->
      <span class="ua-tag">未启用</span>
    </div>
    <div class="card rpt-card">
      <div class="unavail">
        <div class="ua-ic"><Icon name="info" :size="22" /></div>
        <h3>本功能尚未启用</h3>
        <p class="ua-main">系统里还没有「<b>{{ moduleName }}</b>」这块业务的数据。这不是加载失败，也不是权限问题。</p>
        <p class="ua-sub">{{ detail }}</p>
        <p class="ua-note">这块业务有数据后，这里会自动出数。</p>
      </div>
    </div>
  </div>
</template>

<script setup>
/* 诚实空态报表组件（批次3）：对应业务模块在系统中尚无数据表 / 尚未启用。
   🔴 绝不编造数据：只说明「尚未启用 + 缺什么」，明确这不是故障。
   v1009（阶段 0-1）：标题从「报表框架已就绪，数据待接入」改为「本功能尚未启用」——
     原话偏乐观，客户读完会以为「快好了」，而实际是**没有这块业务**（连数据表都没建）。
     措辞改实话，并补一枚「未启用」标记，让人在读到正文之前就知道没坏。
     ⚠️ 尾句「这块业务有数据后，这里会自动出数。」被 `tests/copy-redundancy.guard.mjs`
        的 C1 判据钉死，不许删改。 */
import Icon from './Icon.vue'

defineProps({
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  moduleName: { type: String, default: '' },
  detail: { type: String, default: '' },
})
</script>

<style scoped>
.rpt-card { margin-top: var(--sp-4); }
/* 标记靠右：`.page-hd` 是左右两端布局，`margin-left:auto` 让它贴右侧，
   与「新建 / 导出」这类按钮在同一视觉位。 */
.ua-tag {
  margin-left: auto; flex-shrink: 0;
  padding: var(--sp-h2) var(--sp-2); border-radius: var(--radius-pill);
  background: var(--bg4); color: var(--t2); border: 1px solid var(--bd);
  font-size: var(--fs-xs); line-height: var(--lh-none); white-space: nowrap;
}
.unavail {
  padding: 40px var(--sp-6); text-align: center; color: var(--t2);
  display: flex; flex-direction: column; align-items: center; gap: var(--sp-2);
}
.ua-ic { color: var(--t3); margin-bottom: var(--sp-1); }
.unavail h3 { margin: 0; font-size:var(--fs-lg); color: var(--t1); }
.ua-main { margin: var(--sp-1) 0 0; font-size:var(--fs-md); max-width: 560px; line-height: var(--lh-loose); }
.ua-main b { color: var(--t1); }
.ua-sub { margin: 0; font-size:var(--fs-sm); color: var(--t3); max-width: 560px; line-height: var(--lh-loose); }
.ua-note { margin: var(--sp-2) 0 0; font-size:var(--fs-sm); color: var(--t3); max-width: 560px; line-height: var(--lh-loose); }
</style>
