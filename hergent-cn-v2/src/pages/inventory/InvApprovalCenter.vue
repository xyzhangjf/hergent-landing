<template>
  <div class="inv-page">
    <div class="page-hd split">
      <div>
        <h1>待我审核</h1>
        <span class="page-sub">只列出当前轮到我这一关的单据</span>
      </div>
      <div class="isd-acts">
        <button class="btn btn-ghost btn-sm" :disabled="loading || busy" @click="load">刷新</button>
      </div>
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load">重试</button>
    </div>
    <div v-else-if="!items.length" class="card empty">
      <Icon name="check" :size="18" />
      <span>当前没有需要你审批的单据。</span>
    </div>

    <div v-else class="card">
      <table class="tbl">
        <thead>
          <tr>
            <!-- v670：本表补上序号列表头。⛔ 修前表体有 `td.seq-cell` 而表头**没有**对应 th
                 ⇒ 表体比表头多一列，整行右移一格（「单据类型」压到序号列下面）。
                 按 §2.6.1「四、」判据：这是「长清单只读表、列固定」⇒ **要序号、不要齿轮**。 -->
            <th class="seq-th">序号</th>
            <th>单据类型</th>
            <th>单号</th>
            <th>往来单位</th>
            <th class="num-th">金额</th>
            <th>事由 / 备注</th>
            <th>当前审批关</th>
            <th>进度</th>
            <th class="op-th">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(it, i) in items" :key="it.doc_type + '-' + it.id">
            <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
            <td>{{ docTypeLabel(it.doc_type) }}</td>
            <td class="mono">{{ it.order_no || ('#' + it.id) }}</td>
            <td class="party" :title="it.party_name || ''">{{ it.party_name || '—' }}</td>
            <td class="num">{{ money(it.amount) }}</td>
            <td class="reason" :title="it.reason || ''">{{ it.reason || '—' }}</td>
            <td>第 {{ it.node + 1 }} 关：{{ it.current_node_name || '—' }}</td>
            <td>
              <span class="tag tag-warn">第 {{ it.node + 1 }} / {{ it.total_nodes }} 关</span>
            </td>
            <td class="op-td">
              <!-- v859：退单也不再有死角。原先这里直接显示「退单暂未在列表页接入」——
                   退单没有详情页，等于「待我审核」里点不动。现在改为**行内通过 / 驳回**，
                   并且上方补了金额 / 客户 / 事由，避免盲审。 -->
              <template v-if="it.doc_type === 'return'">
                <button class="btn btn-primary btn-sm" :disabled="busy" @click="rowApprove(it)">通过</button>
                <button class="btn btn-ghost btn-sm" :disabled="busy" @click="rowReject(it)">驳回</button>
              </template>
              <button v-else-if="linkOf(it)" class="btn btn-primary btn-sm" @click="go(it)">去处理</button>
              <span v-else class="muted">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
/* 待我审核中心 —— 数据源：`GET /api/approvals/pending`。
   🔴 后端 `pending_for_user` 已按「当前用户角色能否审这一关」过滤，返回的就是要我处理的单；
      前端不二次过滤，直接渲染（避免「看到了却点不动」的假清单）。
   🔴 跳转落点：采购/销售 → 详情页（带审批按钮）；调拨 → 列表页（调拨无详情页，行内直接审）。
      退单（return）同样无详情页 ⇒ v859 起改为**本页行内通过 / 驳回**，不再渲染死链或
      「暂未接入」提示（提示本身也是死角：老板看到单却审不了）。
   🔴 v859 后端同时补了 `amount / party_name / reason / doc_date` 四个字段 ——
      退单没有详情页可看，不显示金额与事由就等于让老板盲签。 */
import Skeleton from '../../components/Skeleton.vue'
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import { approvalApi } from '../../api/approvals'
import { toast, confirm, prompt } from '../../store'

const router = useRouter()
const loading = ref(true)
const err = ref('')
const busy = ref(false)
const items = ref([])

const DOC_LABELS = { purchase: '采购单', sale: '销售单', transfer: '调拨单', return: '退货单' }
function docTypeLabel (t) { return DOC_LABELS[t] || t }

/* 金额：调拨单没有金额（后端给 0）⇒ 显示「—」而不是「¥0.00」，
   否则会让人以为这张单金额是零。 */
function money (v) {
  const n = Number(v || 0)
  if (!n) return '—'
  return '¥' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/* 跳转到可处理该单的页面（null = 前端未接入，不渲染链接） */
function linkOf (it) {
  if (it.doc_type === 'purchase') return `/inventory/purchase/${it.id}`
  if (it.doc_type === 'sale') return `/inventory/sale/${it.id}`
  if (it.doc_type === 'transfer') return `/inventory/transfer`
  return null
}
function go (it) {
  const p = linkOf(it)
  if (p) router.push(p)
}

async function rowApprove (it) {
  if (busy.value) return
  const final = Number(it.node || 0) >= Number(it.total_nodes || 1) - 1
  const who = it.party_name ? `客户「${it.party_name}」` : '这张单'
  if (!await confirm(`通过这张退货单的审批？\n\n单号：${it.order_no || ('#' + it.id)}\n` +
    `${who}　金额：${money(it.amount)}\n` +
    (final ? '这是最后一关，通过后即「已审待执行」（库存与应收此时还没动）。\n' : '通过后流转到下一关审批人。\n') +
    '确定吗？')) return
  busy.value = true
  try {
    const res = await approvalApi.approve('return', it.id, '')
    if (res && res.error) throw new Error(res.error)
    toast(final ? '终审通过：已审待执行' : '已通过，流转下一关', 'success')
    await load()
  } catch (e) { toast(e.message || '审批失败', 'error') } finally { busy.value = false }
}

async function rowReject (it) {
  if (busy.value) return
  const reason = await prompt('驳回理由（退回草稿，必填）：')
  if (reason === null) return
  if (!String(reason).trim()) { toast('驳回必须填写理由', 'warn'); return }
  busy.value = true
  try {
    const res = await approvalApi.reject('return', it.id, String(reason).trim())
    if (res && res.error) throw new Error(res.error)
    toast('已驳回，退回草稿', 'success')
    await load()
  } catch (e) { toast(e.message || '驳回失败', 'error') } finally { busy.value = false }
}

async function load () {
  loading.value = true
  err.value = ''
  try {
    const d = await approvalApi.pending()
    items.value = Array.isArray(d) ? d : []
  } catch (e) {
    err.value = e.message || '待审清单读取失败'
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.inv-page { display: block }
.page-hd { display: flex; align-items: flex-end; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-3) }
.page-sub { font-size:var(--fs-sm); color: var(--t3) }
.isd-acts { display: flex; gap: var(--sp-2) }
.card { padding: 0; overflow: hidden }
.empty { display: flex; align-items: center; gap: var(--sp-h10); padding: 28px; color: var(--t2) }
.empty svg { color: var(--ok) }
.tbl th, .tbl td { padding: var(--sp-h10) var(--sp-3); text-align: left }
/* v670：删掉原来的 `.seq-cell{color:var(--t3);width:40px}` ——
   ① 列宽与全局 `table.tbl td.seq-cell` 的 46px 冲突，而本规则 specificity (0,1,0) 恒定被
      全局 (0,2,2) 压掉 ⇒ 40px 从来没生效过（死代码）；② 它是「序号列宽」的第二个真相源。
   序号列样式一律走全站唯一源（variables.css），本页不再抄。 */
.mono { font-variant-numeric: tabular-nums }
/* v859：新增三列的排版。金额右对齐 + 等宽数字（对齐才好扫）；往来/事由单行省略，
   完整值挂在 title 上 —— 不给「为了看全名把行高撑成两行」的机会。 */
.num-th, .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap }
.party, .reason { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.op-th, .op-td { text-align: right; width: 150px }
.op-td .btn + .btn { margin-left: var(--sp-2) }
.muted { font-size:var(--fs-sm); color: var(--t3) }
</style>
