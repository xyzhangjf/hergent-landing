<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>期初建账</h1>
        <span class="page-sub">
          新账套的第一天：<b>把历史欠款、库存成本、账户余额带过来</b>。
          七项逐个录入 → 校验通过后<b>锁定</b>，锁定后要改必须解锁并留原因。
        </span>
      </div>
      <div class="ob-actions">
        <span v-if="status.locked" class="ob-badge ob-badge-lock">已锁定</span>
        <span v-else class="ob-badge">未锁定</span>
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load">
          <Icon name="refresh" :size="14" /> 刷新
        </button>
      </div>
    </div>

    <!-- 状态条：锁了就要说清「谁什么时候锁的」，并给唯一的改账出路 -->
    <div class="card ob-status">
      <div class="ob-status-main">
        <b>{{ status.locked ? '期初已锁定' : '期初未锁定' }}</b>
        <span v-if="status.locked" class="ob-status-sub">
          锁定于 {{ status.locked_at || '—' }}{{ status.locked_by ? '，操作人 ' + status.locked_by : '' }}。
          锁定后所有期初明细不可增删改，避免已出的报表被悄悄改掉。
        </span>
        <span v-else class="ob-status-sub">
          现在可以自由增删改。录完并校验通过后请点「锁定期初」—— 锁定是给这套账留一个确定的起点。
        </span>
      </div>
      <div class="ob-status-ops">
        <button v-if="!status.locked" class="btn btn-primary btn-sm" :disabled="!canLock"
                @click="doLock">锁定期初</button>
        <button v-else class="btn btn-ghost btn-sm" :disabled="!canLock" @click="doUnlock">解锁期初</button>
        <span v-if="!canLock" class="ob-hint">锁定 / 解锁只有老板与管理员能操作</span>
      </div>
    </div>

    <div v-if="picks.has_documents && !status.locked" class="ob-warn">
      这个账套<b>已经有销售单据</b>。现在补期初会让已出的报表口径变化 —— 建议先备份，或确认只在补漏。
    </div>

    <div class="ob-wrap">
      <!-- 左：7 步 -->
      <aside class="card ob-steps" aria-label="期初录入步骤">
        <button v-for="(t, i) in types" :key="t.key" class="ob-step"
                :class="{ on: t.key === activeKey, done: (t.rows || []).length }"
                @click="activeKey = t.key">
          <span class="ob-step-n">{{ i + 1 }}</span>
          <span class="ob-step-txt">
            <span class="ob-step-name">{{ t.label }}</span>
            <span class="ob-step-meta">{{ stepMeta(t) }}</span>
          </span>
          <Icon v-if="(t.rows || []).length" name="check" :size="14" class="ob-step-ck" />
        </button>
      </aside>

      <!-- 右：当前步 -->
      <section class="card ob-main">
        <div class="ob-main-hd">
          <div>
            <h2>{{ cur.label }}</h2>
            <p>{{ cur.hint }}</p>
          </div>
          <span class="ob-main-sum">{{ sumText(cur) }}</span>
        </div>

        <Skeleton v-if="loading" />
        <template v-else>
          <!-- 录入行 -->
          <div class="ob-form">
            <select v-if="cur.party" v-model="draft.ref_id" class="input ob-sel" :aria-label="partyLabel">
              <option value="">{{ '选择' + partyLabel }}</option>
              <option v-for="p in partyOptions" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
            <select v-else-if="cur.key === 'coa'" v-model="draft.ref_id" class="input ob-sel" aria-label="会计科目">
              <option value="">选择会计科目</option>
              <option v-for="a in picks.coa" :key="a.code" :value="a.code">{{ a.code }} {{ a.name }}</option>
            </select>
            <select v-else-if="cur.key === 'inventory'" v-model="draft.ref_id" class="input ob-sel" aria-label="商品">
              <option value="">选择商品</option>
              <option v-for="p in picks.products" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
            <select v-else-if="cur.key === 'cashflow'" v-model="draft.ref_id" class="input ob-sel" aria-label="账户">
              <option value="">选择账户</option>
              <option v-for="a in picks.accounts" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select>

            <template v-if="cur.key === 'coa'">
              <input v-model="draft.debit" class="input ob-num" inputmode="decimal" aria-label="借方" placeholder="借方">
              <input v-model="draft.credit" class="input ob-num" inputmode="decimal" aria-label="贷方" placeholder="贷方">
            </template>
            <template v-else-if="cur.key === 'inventory'">
              <input v-model="draft.quantity" class="input ob-num" inputmode="decimal" aria-label="期初数量" placeholder="期初数量">
              <input v-model="draft.cost_price" class="input ob-num" inputmode="decimal" aria-label="单位成本" placeholder="单位成本（元）">
            </template>
            <template v-else>
              <input v-model="draft.amount" class="input ob-num" inputmode="decimal" aria-label="金额" placeholder="金额（元）">
            </template>

            <button class="btn btn-primary btn-sm" :disabled="saving || status.locked" @click="addRow">
              <Icon name="plus" :size="14" /> 添加
            </button>
          </div>
          <div v-if="formErr" class="ob-ferr">{{ formErr }}</div>

          <!-- 明细 -->
          <div v-if="!(cur.rows || []).length" class="ob-empty">
            这一步还没录。{{ emptyHint }}
          </div>
          <div v-else class="table-wrap ob-tablewrap">
            <table class="tbl">
              <thead>
                <tr>
                  <th>{{ refHeader }}</th>
                  <th v-if="cur.key === 'coa'" class="num">借方</th>
                  <th v-if="cur.key === 'coa'" class="num">贷方</th>
                  <th v-else-if="cur.key === 'inventory'" class="num">数量</th>
                  <th v-else-if="cur.key === 'inventory'" class="num">单位成本</th>
                  <th class="num">{{ cur.key === 'inventory' ? '期初金额' : '金额' }}</th>
                  <th>日期</th>
                  <th class="ob-ops-th">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in cur.rows" :key="r.id">
                  <td class="ob-ref">{{ r.ref_name || '—' }}</td>
                  <template v-if="cur.key === 'coa'">
                    <td class="num">{{ r.side === 'D' ? money(r.amount) : '—' }}</td>
                    <td class="num">{{ r.side === 'C' ? money(r.amount) : '—' }}</td>
                  </template>
                  <template v-else-if="cur.key === 'inventory'">
                    <td class="num">{{ num(r.qty) }}</td>
                    <td class="num">{{ money(r.cost) }}</td>
                  </template>
                  <td class="num">{{ money(r.amount) }}</td>
                  <td class="ob-date">{{ r.date || '—' }}</td>
                  <td class="ob-ops">
                    <button class="ob-mini ob-mini-danger" :disabled="status.locked"
                            @click="removeRow(r)">删除</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
    </div>

    <!-- 校验 -->
    <div class="card ob-check">
      <div class="ob-check-hd">
        <b>平衡校验</b>
        <span class="ob-check-sub">三条：科目借贷相等 / 库存都带成本 / 同一客户不混挂应收与预收</span>
        <button class="btn btn-ghost btn-sm" :disabled="checking" @click="runCheck">
          {{ checking ? '校验中…' : '重新校验' }}
        </button>
      </div>
      <ul class="ob-check-list">
        <li v-for="c in checks" :key="c.key" :class="{ bad: !c.pass && !c.skipped, skip: c.skipped }">
          <span class="ob-ck-ico">{{ c.pass ? '✓' : (c.skipped ? '·' : '!') }}</span>
          <span class="ob-ck-label">{{ c.label }}</span>
          <span class="ob-ck-detail">{{ c.detail }}</span>
        </li>
      </ul>
      <div v-if="blocking" class="ob-check-warn">
        有校验未通过，<b>现在不能锁定</b>。按上面的提示改完再校验一次。
      </div>
    </div>

    <Modal :show="unlockDlg" :width="480" title="解锁期初" @close="unlockDlg = false">
      <p class="ob-unlock-lead">解锁会让期初重新可改，并记一条变更日志（谁、什么时候、为什么）。请写清原因。</p>
      <input v-model="unlockReason" class="input" aria-label="解锁原因" placeholder="例如：客户 8 月欠款漏登 2 笔，补录后重新锁定">
      <template #footer>
        <button class="btn btn-ghost" @click="unlockDlg = false">取消</button>
        <button class="btn btn-primary" :disabled="unlocking" @click="confirmUnlock">
          {{ unlocking ? '处理中…' : '确认解锁' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
/* S3（阶段四 4.2 / 舟谱「期初录入」7 项）—— 期初建账向导
   ==========================================================================
   核查结论（见开发计划 §9.2 偏差 #2）：`opening_balances` 表 + purchase.py 5 个老端点
   早就存在，真正缺的是「前端向导」与「锁定状态机」。
   ⇒ 本页把 7 项收进一个向导，写入走后端 `/api/opening/entries`（带校验与锁定），
      锁定状态存 `opening_periods`（v983 新建，租户库各自一份）。

   三条口径（改之前先看）：
   ① **金额不舍入**：输入原样提交，后端原值落库；这里只在显示时格式化。
   ② **期初不是调整工具**：库存期初遇到"该商品已有库存"会被后端拒绝 ——
      在跑的账请用「其他入库」，期初只给空账套。
   ③ **锁定后必须解锁才能改**，解锁要写原因并留 `entity_change_logs`。
*/
import { ref, computed, onMounted } from 'vue'
import Modal from '../components/Modal.vue'
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
import { api } from '../api/client'
import { toast, confirm } from '../store'

const loading = ref(false)
const saving = ref(false)
const checking = ref(false)
const unlocking = ref(false)
const status = ref({ locked: false })
const types = ref([])
const picks = ref({ customers: [], suppliers: [], products: [], accounts: [], coa: [], has_documents: false })
const activeKey = ref('ar')
const checks = ref([])
const blocking = ref(false)
const canLock = ref(false)
const formErr = ref('')
const draft = ref({ ref_id: '', amount: '', quantity: '', cost_price: '', debit: '', credit: '' })

const unlockDlg = ref(false)
const unlockReason = ref('')

const cur = computed(() => types.value.find(t => t.key === activeKey.value) || { rows: [] })
const partyLabel = computed(() => (cur.value.party === 'supplier' ? '供应商' : '客户'))
const partyOptions = computed(() => (cur.value.party === 'supplier' ? picks.value.suppliers : picks.value.customers))
const refHeader = computed(() => {
  if (cur.value.key === 'coa') return '会计科目'
  if (cur.value.key === 'inventory') return '商品'
  if (cur.value.key === 'cashflow') return '账户'
  return partyLabel.value
})
const emptyHint = computed(() => {
  if (cur.value.key === 'coa') return '没有期初余额的科目不用录；只录有余额的。'
  if (cur.value.key === 'inventory') return '没有期初库存就不用录 —— 库存从「其他入库」走。'
  if (cur.value.key === 'cashflow') return '现金 / 银行各账户的账面余额，按账户录。'
  return '没有历史往来就跳过这一步。'
})

function money (n) { return '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function num (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 3 }) }

function stepMeta (t) {
  const n = (t.rows || []).length
  if (!n) return '未录'
  if (t.key === 'coa') {
    const d = (t.total && t.total.debit) || 0
    const c = (t.total && t.total.credit) || 0
    return n + ' 条 · 借 ' + money(d) + ' / 贷 ' + money(c)
  }
  if (t.key === 'inventory') {
    const q = (t.total && t.total.qty) || 0
    return n + ' 个商品 · ' + num(q) + ' 件'
  }
  return n + ' 条 · ' + money((t.total && t.total.amount) || 0)
}

function sumText (t) {
  if (!t || !t.rows || !t.rows.length) return ''
  if (t.key === 'coa') {
    const d = (t.total && t.total.debit) || 0
    const c = (t.total && t.total.credit) || 0
    return '借 ' + money(d) + ' · 贷 ' + money(c) + (Math.abs(d - c) < 0.005 ? ' · 平' : ' · 差 ' + money(d - c))
  }
  if (t.key === 'inventory') return '期初成本合计 ' + money((t.total && t.total.cost) || 0)
  return '合计 ' + money((t.total && t.total.amount) || 0)
}

async function load () {
  loading.value = true
  try {
    const d = await api('/api/opening/overview')
    status.value = d.status || { locked: false }
    types.value = d.types || []
    picks.value = d.picks || picks.value
    canLock.value = !!d.can_lock
    if (!types.value.some(t => t.key === activeKey.value) && types.value.length) {
      activeKey.value = types.value[0].key
    }
  } catch (e) {
    toast(e.message || '期初数据加载失败', 'err')
  } finally { loading.value = false }
}

async function runCheck () {
  checking.value = true
  try {
    const d = await api('/api/opening/check')
    checks.value = d.checks || []
    blocking.value = !!d.blocking
  } catch (e) {
    toast(e.message || '校验失败', 'err')
  } finally { checking.value = false }
}

function resetDraft () {
  draft.value = { ref_id: '', amount: '', quantity: '', cost_price: '', debit: '', credit: '' }
}

async function addRow () {
  formErr.value = ''
  const k = cur.value.key
  const item = { ref_id: draft.value.ref_id }
  if (!item.ref_id) { formErr.value = '请先选择' + refHeader.value; return }
  if (k === 'coa') {
    if (!draft.value.debit && !draft.value.credit) { formErr.value = '借方或贷方至少填一个'; return }
    if (draft.value.debit && draft.value.credit) { formErr.value = '一行只能填借方或贷方之一'; return }
    item.debit = draft.value.debit
    item.credit = draft.value.credit
  } else if (k === 'inventory') {
    item.quantity = draft.value.quantity
    item.cost_price = draft.value.cost_price
  } else {
    item.amount = draft.value.amount
  }
  saving.value = true
  try {
    await api('/api/opening/entries', { method: 'POST', body: { key: k, items: [item] } })
    resetDraft()
    toast('已添加')
    await load()
    await runCheck()
  } catch (e) {
    formErr.value = e.message || '保存失败'
  } finally { saving.value = false }
}

async function removeRow (r) {
  const ok = await confirm('删除这条期初？\n' + (cur.value.key === 'inventory'
    ? '注意：删除只删期初记录，库存数量不会自动冲回。' : '删除后可以重新录。'),
  { title: '删除期初', confirmLabel: '删除' })
  if (!ok) return
  try {
    const d = await api('/api/opening/entries/' + r.id, { method: 'DELETE' })
    toast(d && d.warning ? d.warning : '已删除', d && d.warning ? 'info' : 'ok')
    await load()
    await runCheck()
  } catch (e) { toast(e.message || '删除失败', 'err') }
}

async function doLock () {
  const ok = await confirm('锁定后所有期初明细不可增删改（要改得先解锁并写原因）。确认锁定？',
                           { title: '锁定期初', confirmLabel: '锁定' })
  if (!ok) return
  try {
    await api('/api/opening/lock', { method: 'POST', body: {} })
    toast('期初已锁定')
    await load(); await runCheck()
  } catch (e) { toast(e.message || '锁定失败', 'err') }
}

async function doUnlock () {
  unlockReason.value = ''
  unlockDlg.value = true
}

async function confirmUnlock () {
  const reason = unlockReason.value.trim()
  if (!reason) { toast('请写解锁原因', 'err'); return }
  unlocking.value = true
  try {
    await api('/api/opening/unlock', { method: 'POST', body: { reason } })
    unlockDlg.value = false
    toast('已解锁，改完请重新锁定')
    await load(); await runCheck()
  } catch (e) { toast(e.message || '解锁失败', 'err') }
  finally { unlocking.value = false }
}

onMounted(async () => { await load(); await runCheck() })
</script>

<style scoped>
.page { display: flex; flex-direction: column; height: 100% }
.ob-actions { display: flex; align-items: center; gap: var(--sp-3) }
.ob-badge {
  padding: var(--sp-1) var(--sp-3); border-radius: var(--radius-sm);
  background: var(--bg3); color: var(--t2); font-size: var(--fs-sm);
}
.ob-badge-lock { background: rgba(var(--ok-rgb), .14); color: var(--ok) }
.ob-status { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-3); flex-wrap: wrap }
.ob-status-main { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0 }
.ob-status-main b { color: var(--t1); font-size: var(--fs-md) }
.ob-status-sub { color: var(--t2); font-size: var(--fs-sm); line-height: var(--lh-relaxed) }
.ob-status-ops { display: flex; align-items: center; gap: var(--sp-3) }
.ob-hint { color: var(--t3); font-size: var(--fs-sm) }
.ob-warn { margin-bottom: var(--sp-3); padding: var(--sp-3); border-radius: var(--radius-sm); background: rgba(var(--war-rgb), .1); color: var(--war); font-size: var(--fs-sm) }
.ob-wrap { display: flex; gap: var(--sp-4); flex: 1 1 0; min-height: 0 }
.ob-steps { width: 232px; flex: 0 0 232px; padding: var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-1); overflow: auto }
.ob-step { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2); border: 0; border-radius: var(--radius-sm); background: transparent; text-align: left; font-family: inherit; cursor: pointer }
.ob-step:hover { background: var(--bg3) }
.ob-step.on { background: rgba(var(--p-rgb), .12) }
.ob-step-n {
  flex: 0 0 20px; width: 20px; height: 20px; border-radius: var(--radius-circle);
  display: flex; align-items: center; justify-content: center;
  background: var(--bg3); color: var(--t2); font-size: var(--fs-sm);
}
.ob-step.on .ob-step-n { background: var(--p-ink); color: var(--p-bg) }
.ob-step.done .ob-step-n { background: rgba(var(--ok-rgb), .18); color: var(--ok) }
.ob-step-txt { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto }
.ob-step-name { color: var(--t1); font-size: var(--fs-sm) }
.ob-step-meta { color: var(--t3); font-size: var(--fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.ob-step-ck { color: var(--ok); flex: 0 0 auto }
.ob-main { flex: 1 1 0; min-width: 0; padding: var(--sp-4); display: flex; flex-direction: column; min-height: 0 }
.ob-main-hd { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); flex-wrap: wrap }
.ob-main-hd h2 { margin: 0 0 var(--sp-1); font-size: var(--fs-md); color: var(--t1) }
.ob-main-hd p { margin: 0; max-width: 62ch; color: var(--t3); font-size: var(--fs-sm); line-height: var(--lh-relaxed) }
.ob-main-sum { color: var(--t2); font-size: var(--fs-sm); white-space: nowrap }
.ob-form { display: flex; gap: var(--sp-2); align-items: center; margin: var(--sp-3) 0; flex-wrap: wrap }
.ob-sel { flex: 1 1 240px; min-width: 180px }
.ob-num { width: 128px }
.ob-ferr { color: var(--danger-txt); font-size: var(--fs-sm); margin-bottom: var(--sp-2) }
.ob-empty { padding: var(--sp-8) 0; text-align: center; color: var(--t3); font-size: var(--fs-sm) }
.ob-tablewrap { flex: 1 1 0; min-height: 0; overflow: auto }
.ob-ref { font-weight: 600; color: var(--t1) }
.ob-date { color: var(--t3); font-size: var(--fs-sm) }
.ob-ops-th { width: 72px }
.ob-ops { white-space: nowrap }
.ob-mini { border: 0; background: none; padding: 0 var(--sp-2); font-family: inherit; font-size: var(--fs-sm); color: var(--p-ink); cursor: pointer }
.ob-mini:disabled { color: var(--t3); cursor: not-allowed }
.ob-mini-danger { color: var(--danger-txt) }
.ob-check { margin-top: var(--sp-4); padding: var(--sp-3) var(--sp-4) }
.ob-check-hd { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap }
.ob-check-hd b { color: var(--t1); font-size: var(--fs-md) }
.ob-check-sub { color: var(--t3); font-size: var(--fs-sm); flex: 1 1 auto }
.ob-check-list { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1) }
.ob-check-list li { display: flex; align-items: baseline; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--t2) }
.ob-ck-ico { flex: 0 0 16px; width: 16px; text-align: center; color: var(--ok); font-weight: 700 }
.ob-check-list li.bad .ob-ck-ico { color: var(--danger-txt) }
.ob-check-list li.skip { opacity: .65 }
.ob-check-list li.skip .ob-ck-ico { color: var(--t3) }
.ob-ck-label { color: var(--t1); white-space: nowrap }
.ob-ck-detail { color: var(--t3) }
.ob-check-warn { margin-top: var(--sp-3); color: var(--danger-txt); font-size: var(--fs-sm) }
.ob-unlock-lead { margin: 0 0 var(--sp-3); color: var(--t2); font-size: var(--fs-sm); line-height: var(--lh-relaxed) }
</style>
