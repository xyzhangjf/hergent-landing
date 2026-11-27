<template>
  <!-- v945：全站统一「日志」弹窗 —— 复刻舟谱的五列视觉（操作人 / 时间 / 事件 / 详情信息），
       加序号列便于口头对账。骨架走全站唯一 Modal ⇒ 右上角 X / 点遮罩 / ESC 三种关闭一致，
       焦点陷阱与层级不用各页自己写。各页只负责把数据源规范化成 rows，样式与分页在此收口。

       行数据契约（rows: Array<{who, at, event, detail, whoIsAi?}>）：
         who      操作人显示名；AI 操作传「AI（张俊峰）」，组件自动加 AI 标记色
         at       时间字符串（后端已格式化，原样显示，前端不二次解析）
         event    事件话术（如「订单修改」「审核」），已由后端/页面翻译成中文
         detail   详情信息（字段变化写成一句话，如「单价 3.33 → 3.70」）；空则显示 —
         whoIsAi  可选；true 时操作人列按 AI 徽标渲染（who 已含 AI 前缀亦可不传）

       分页为纯前端切片：各页把该维度全部记录传进来，组件按 10 条/页切；
       这样无论后端是键值存储（预报）还是 SQL 分页（返利）都能复用同一套交互。 -->
  <Modal :show="show" title="查看日志" :width="760" @close="$emit('close')">
    <!-- v946：内容一律包在自有 `.clg-root` 里，**不再**向 Modal 透传 panel/header/body/close
         类名。原因：Modal 是另一个组件，它渲染的那几个容器节点拿不到本组件的 scoped 属性，
         `.clg-panel{…}` / `.clg-body{…}` 之类规则从来就没命中过（宽度靠 `:width` 的内联样式，
         内边距一直走 Modal 默认值）。包一层自己的节点后，所有样式都落在**本组件能命中的
         节点上**，不再依赖对方的类名约定。 -->
    <div class="clg-root">
    <div v-if="$slots.toolbar" class="clg-toolbar"><slot name="toolbar" /></div>
    <div v-if="loading && !rows.length" class="clg-state">载入中…</div>
    <div v-else-if="!rows.length" class="clg-state">{{ emptyText }}</div>
    <template v-else>
      <div class="clg-table-wrap">
        <table class="tbl clg-tbl">
          <thead>
            <tr><th class="clg-seq"></th><th>操作人</th><th>时间</th><th>事件</th><th>详情信息</th></tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in pageRows" :key="r.key || i">
              <td class="clg-seq">{{ (page - 1) * pageSize + i + 1 }}</td>
              <td class="clg-who" :class="{ ai: isAi(r) }">
                <span class="clg-ai-tag" v-if="isAi(r)">AI</span>{{ whoText(r) }}
              </td>
              <td class="clg-at">{{ r.at }}</td>
              <td class="clg-event">{{ r.event }}</td>
              <td class="clg-detail" :title="r.detail || ''">{{ r.detail || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="clg-foot">
        <div class="clg-pager">
          <button class="clg-pg-btn" :disabled="page <= 1" aria-label="上一页" @click="page = Math.max(1, page - 1)">‹</button>
          <span class="clg-pg-now">{{ page }}</span>
          <button class="clg-pg-btn" :disabled="page >= totalPages" aria-label="下一页" @click="page = Math.min(totalPages, page + 1)">›</button>
        </div>
        <span class="clg-per">10 条/页</span>
        <span class="clg-count">共 {{ rows.length }} 条</span>
      </div>
    </template>
    </div>
  </Modal>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import Modal from './Modal.vue'

const props = defineProps({
  show: { type: Boolean, default: false },
  rows: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  emptyText: { type: String, default: '暂无修改记录' }
})
defineEmits(['close'])

const pageSize = 10
const page = ref(1)
const totalPages = computed(() => Math.max(1, Math.ceil((props.rows || []).length / pageSize)))
const pageRows = computed(() => (props.rows || []).slice((page.value - 1) * pageSize, page.value * pageSize))

/* 操作人列的「中文收口」——放在组件里而不是各页：四个数据源（预报审计 / 返利留痕 /
   客户留痕 / 单据留痕）里，系统账号会以 `system` / `root` / 空值等形态出现，
   逐页各写一份必然写漏（用户口径：业务界面不许出现英文账号名）。
   空值 / 技术账号一律显示「系统」；AI 操作由后端写成「AI（姓名）」，原样透出。 */
const SYS_ACCOUNT = /^(system|sys|root|unknown|null|none|anonymous)$/i
function whoText(r) {
  const s = String((r && r.who) || '').trim()
  if (!s || SYS_ACCOUNT.test(s)) return '系统'
  return s
}
/* AI 标记：显式 whoIsAi，或操作人已是「AI（…）」格式。
   注意括号是**全角** —— 后端写入的就是 `AI（张俊峰）`，半角匹配会漏。 */
function isAi(r) {
  if (!r) return false
  if (r.whoIsAi) return true
  return /^AI[（(]/.test(String(r.who || '').trim())
}

// 每次打开回到第一页：避免上次翻到第 5 页、这次只有 2 条记录却停在第 5 页的空页。
watch(() => props.show, (v) => { if (v) page.value = 1 })
watch(totalPages, (n) => { if (page.value > n) page.value = n })
</script>

<style scoped>
.clg-root { display: flex; flex-direction: column; }
.clg-toolbar { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3); }
.clg-table-wrap { border: 1px solid var(--border-subtle); border-radius: var(--radius-md); overflow: auto; max-height: min(56vh, 480px); }
.clg-tbl { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
.clg-tbl th { position: sticky; top: 0; z-index: 1; background: var(--bg3); color: var(--t2); font-weight: 500; text-align: left; padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--border-subtle); white-space: nowrap; }
.clg-tbl td { padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--border-subtle); color: var(--t1); vertical-align: middle; }
.clg-tbl tbody tr:last-child td { border-bottom: none; }
.clg-seq { width: 40px; text-align: center; color: var(--t3); }
.clg-who { width: 130px; white-space: nowrap; }
.clg-at { width: 160px; white-space: nowrap; color: var(--t2); }
.clg-event { width: 96px; white-space: nowrap; }
.clg-detail { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--t2); }
.clg-who.ai { color: var(--p-ink); }
.clg-ai-tag { display: inline-block; margin-right: var(--sp-1); padding: 0 var(--sp-1); border-radius: var(--radius-2xs); background: var(--p-bg); color: var(--p-ink); font-size: var(--fs-xs); line-height: var(--lh-normal); }
.clg-state { padding: var(--sp-6) 0; text-align: center; color: var(--t3); font-size: var(--fs-sm); }
.clg-foot { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-3); margin-top: var(--sp-3); font-size: var(--fs-sm); color: var(--t2); }
.clg-pager { display: inline-flex; align-items: center; gap: var(--sp-h6); }
.clg-pg-btn { min-width: 26px; height: 26px; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); color: var(--t2); cursor: pointer; line-height: normal; }
.clg-pg-btn:hover:not(:disabled) { color: var(--p-ink); border-color: var(--p); }
.clg-pg-btn:disabled { opacity: .45; cursor: default; }
.clg-pg-now { min-width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--p); border-radius: var(--radius-sm); color: var(--p-ink); }
.clg-count { color: var(--t3); }
</style>
