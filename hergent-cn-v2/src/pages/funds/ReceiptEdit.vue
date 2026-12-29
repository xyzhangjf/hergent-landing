<template>
  <div class="page re-page" :data-dirty="dirty ? '1' : '0'">
    <div class="page-hd split">
      <div>
        <h1>{{ pageTitle }}</h1>
        <span class="page-sub">手工逐笔分配期初欠款；本页只保存草稿，不核销、不占预收、不写资金流水</span>
      </div>
      <div class="re-actions">
        <button class="btn btn-ghost btn-sm" @click="router.push('/funds/receipt')">返回列表</button>
        <button class="btn btn-primary btn-sm" :disabled="saving || loading || !canCreate" @click="saveDraft">
          <Icon name="save" :size="14" />{{ saving ? '保存中…' : '保存草稿' }}
        </button>
      </div>
    </div>

    <Skeleton v-if="loading" />
    <div v-else-if="loadErr" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ loadErr }}</p>
      <button class="btn btn-ghost btn-sm" @click="loadPage">重新加载</button>
    </div>

    <template v-else>
      <div class="re-notice">
        <Icon name="alert" :size="16" />
        <span>草稿会保留结前、结后快照。审核时才重新核验欠款与预收余额；本阶段不提供提交审核按钮。</span>
      </div>

      <section class="card re-section">
        <div class="re-section-hd"><b>1. 客户与单据</b><span>客户必须来自有效客户主档，不能输入自由文本代替</span></div>
        <div class="re-grid re-grid-4">
          <label class="re-field re-customer">客户 <em>*</em>
            <CustomerCombo :model-value="form.customer_id" :customers="customers" @update:model-value="selectCustomer" />
          </label>
          <label class="re-field">单据日期 <em>*</em><input v-model="form.bill_date" type="date" class="input" /></label>
          <label class="re-field">实际收款日期 <em>*</em><input v-model="form.received_date" type="date" class="input" /></label>
          <label class="re-field">交易流水号<input v-model="form.transaction_no" class="input" maxlength="100" placeholder="选填" /></label>
        </div>
      </section>

      <section class="card re-section">
        <div class="re-section-hd"><b>2. 实收信息</b><span>未分配给客户欠款的实收，只记为未分摊，不自动转预收</span></div>
        <div class="re-grid re-grid-3">
          <label class="re-field">整单实收 <em>*</em>
            <div class="re-money"><span>¥</span><input v-model="form.amount" class="input" inputmode="decimal" placeholder="0.00" /></div>
          </label>
          <div class="re-derived"><span>已分配实收</span><b>{{ formatCents(totals.cashAllocated) }}</b></div>
          <div class="re-derived" :class="{ 're-bad': totals.unapplied < 0 }"><span>未分摊</span><b>{{ formatCents(totals.unapplied) }}</b></div>
        </div>
      </section>

      <section class="card re-section">
        <div class="re-section-hd">
          <b>3. 手工欠款分配</b>
          <span>仅显示该客户未清的期初应收；不自动按时间先后分摊</span>
        </div>
        <div v-if="!form.customer_id" class="state-empty">请先选择客户。</div>
        <div v-else-if="sourceLoading" class="state-empty">正在读取期初应收与预收来源…</div>
        <div v-else-if="sourceErr" class="state-error"><p>{{ sourceErr }}</p><button class="btn btn-ghost btn-sm" @click="loadSources">重试</button></div>
        <template v-else>
          <div v-if="remainingReceivables.length" class="re-available">
            <span>可添加欠款：</span>
            <button v-for="ar in remainingReceivables" :key="ar.receivable_id" class="btn btn-ghost btn-sm" @click="addReceivable(ar)">
              <Icon name="plus" :size="14" />期初应收 #{{ ar.receivable_id }} · 尚欠 {{ money(ar.outstanding) }}
            </button>
          </div>
          <div v-if="!allocs.length" class="state-empty">
            {{ availableReceivables.length ? '请从上方手工添加欠款。' : '该客户没有可分配的期初应收，可保存正数实收的全额未分摊草稿。' }}
          </div>
          <div v-for="(row, index) in allocs" :key="row._key" class="re-alloc">
            <div class="re-alloc-hd">
              <b>期初应收 #{{ row.receivable_id }}</b>
              <span>到期日 {{ row.due_date || '—' }} · 结前尚欠 {{ money(row.outstanding) }}</span>
              <button class="btn btn-danger btn-sm" @click="removeAlloc(index)"><Icon name="trash" :size="14" />移除</button>
            </div>
            <div class="table-wrap">
              <table class="tbl re-tbl">
                <thead><tr><th class="num">结前尚欠</th><th>实收分配</th><th>预收抵扣</th><th>折让</th><th class="num">本次结款</th><th class="num">结后尚欠</th></tr></thead>
                <tbody><tr>
                  <td class="num">{{ money(row.outstanding) }}</td>
                  <td><input v-model="row.cash_amount" class="input re-input" inputmode="decimal" aria-label="实收分配" /></td>
                  <td><input v-model="row.prepay_amount" class="input re-input" inputmode="decimal" aria-label="预收抵扣" /></td>
                  <td><input v-model="row.discount_amount" class="input re-input" inputmode="decimal" aria-label="折让" /></td>
                  <td class="num" :class="{ 're-bad': rowAllocated(row) > cents(row.outstanding) }">{{ formatCents(rowAllocated(row)) }}</td>
                  <td class="num">{{ formatCents(rowAfter(row)) }}</td>
                </tr></tbody>
              </table>
            </div>
            <div class="re-usages">
              <div class="re-usages-hd"><span>预收来源（{{ row.prepay_usages.length }} 条）</span><span>来源合计须等于本行预收抵扣</span></div>
              <div v-if="availablePrepayments.length" class="re-add-source">
                <select v-model="row.newPrepaymentId" class="input">
                  <option value="">选择独立预收来源</option>
                  <option v-for="pp in availablePrepayments" :key="pp.prepayment_id" :value="pp.prepayment_id">
                    {{ pp.doc_no }} · 可用 {{ money(pp.available) }}
                  </option>
                </select>
                <button class="btn btn-ghost btn-sm" @click="addPrepay(row)"><Icon name="plus" :size="14" />添加来源</button>
              </div>
              <div v-for="(usage, ui) in row.prepay_usages" :key="usage._key" class="re-usage-row">
                <span>{{ prepayLabel(usage.prepayment_id) }}</span>
                <input v-model="usage.amount" class="input re-input" inputmode="decimal" aria-label="预收来源使用金额" />
                <button class="btn btn-danger btn-sm" @click="row.prepay_usages.splice(ui, 1)"><Icon name="trash" :size="14" /></button>
              </div>
              <div v-if="!row.prepay_usages.length" class="re-source-empty">本行未使用预收；预收抵扣应为 0。</div>
            </div>
          </div>
        </template>
      </section>

      <section class="card re-section">
        <div class="re-section-hd"><b>4. 预收抵扣来源</b><span>预收在每笔欠款下逐条登记；同单同一来源会合并校验可用余额</span></div>
        <div class="re-summary-line"><span>本单预收抵扣</span><b>{{ formatCents(totals.prepay) }}</b><span>折让</span><b>{{ formatCents(totals.discount) }}</b></div>
      </section>

      <section class="card re-section">
        <div class="re-section-hd"><b>5. 交款账户与备注</b><span>一张收款单仅一个账户；完成交款时才真正增加账户余额</span></div>
        <div class="re-grid re-grid-2">
          <label class="re-field">交款账户 <em>*</em>
            <select v-model="form.account_id" class="input">
              <option :value="0">请选择账户</option>
              <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.name }}（{{ accountTypeText(a.type) }}）</option>
            </select>
          </label>
          <label class="re-field">备注<textarea v-model="form.remark" class="input" rows="2" maxlength="1000" placeholder="选填" /></label>
        </div>
      </section>

      <div class="card re-total">
        <div><span>实收</span><b>{{ formatCents(totals.actual) }}</b></div>
        <div><span>预收抵扣</span><b>{{ formatCents(totals.prepay) }}</b></div>
        <div><span>折让</span><b>{{ formatCents(totals.discount) }}</b></div>
        <div><span>本次结款</span><b>{{ formatCents(totals.allocated) }}</b></div>
        <div :class="{ 're-bad': totals.unapplied < 0 }"><span>未分摊</span><b>{{ formatCents(totals.unapplied) }}</b></div>
      </div>
      <p v-if="saveErr" class="re-error" role="alert">{{ saveErr }}</p>
      <div class="re-footer">
        <span>公式：实收 + 预收抵扣 + 折让 = 本次结款 + 未分摊</span>
        <button class="btn btn-primary" :disabled="saving || !canCreate" @click="saveDraft"><Icon name="save" :size="14" />{{ saving ? '保存中…' : '保存草稿' }}</button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import Skeleton from '../../components/Skeleton.vue'
import Icon from '../../components/Icon.vue'
import CustomerCombo from '../inventory/new/CustomerCombo.vue'
import { fundsApi } from '../../api/funds'
import { whApi } from '../../api/wh'
import { toast } from '../../store'
import { centsToYuan, formatCents, parseMoneyCents } from '../../utils/moneyCents'
import { fmtMoney } from '../../constants/psiLabels'

const route = useRoute()
const router = useRouter()
const editingId = computed(() => Number(route.params.id || 0))
const isEdit = computed(() => editingId.value > 0)
const pageTitle = computed(() => isEdit.value ? '编辑收款草稿' : '新建收款单')
const today = new Date().toISOString().slice(0, 10)
const form = reactive({ customer_id: 0, bill_date: today, received_date: today, transaction_no: '', amount: '', account_id: 0, remark: '' })
const customers = ref([])
const accounts = ref([])
const capabilities = ref({})
const availableReceivables = ref([])
const availablePrepayments = ref([])
const allocs = ref([])
const loading = ref(true)
const sourceLoading = ref(false)
const saving = ref(false)
const loadErr = ref('')
const sourceErr = ref('')
const saveErr = ref('')
const version = ref(1)
const baseline = ref('')
const clientRequestId = newRequestId()
let keySeed = 1

function newRequestId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `receipt-${Date.now()}-${Math.random().toString(36).slice(2)}`
}
function key() { return keySeed++ }
function money(v) { return '¥' + fmtMoney(v) }
function accountTypeText(v) {
  return ({
    cash: '现金', bank: '银行', alipay: '支付宝', wechat: '微信', other: '其他',
    现金: '现金', 银行: '银行', 支付宝: '支付宝', 微信: '微信', 其他: '其他',
  })[v] || '其他'
}
function canCreateValue() { return capabilities.value.create === true }
const canCreate = computed(canCreateValue)
function cents(v) {
  try { return parseMoneyCents(v) } catch (_) { return 0 }
}
function rowAllocated(row) { return cents(row.cash_amount) + cents(row.prepay_amount) + cents(row.discount_amount) }
function rowAfter(row) { return cents(row.outstanding) - rowAllocated(row) }
const totals = computed(() => {
  const actual = cents(form.amount)
  let cashAllocated = 0, prepay = 0, discount = 0, allocated = 0
  for (const row of allocs.value) {
    cashAllocated += cents(row.cash_amount)
    prepay += cents(row.prepay_amount)
    discount += cents(row.discount_amount)
    allocated += rowAllocated(row)
  }
  return { actual, cashAllocated, prepay, discount, allocated, unapplied: actual - cashAllocated }
})
const remainingReceivables = computed(() => {
  const selected = new Set(allocs.value.map(r => Number(r.receivable_id)))
  return availableReceivables.value.filter(ar => !selected.has(Number(ar.receivable_id)))
})
function prepayLabel(id) {
  const pp = availablePrepayments.value.find(x => Number(x.prepayment_id) === Number(id))
  return pp ? `${pp.doc_no} · 可用 ${money(pp.available)}` : `预收 #${id}`
}
function snapshot() {
  return JSON.stringify({
    form: { ...form },
    allocs: allocs.value.map(r => ({
      receivable_id: r.receivable_id, cash_amount: r.cash_amount,
      prepay_amount: r.prepay_amount, discount_amount: r.discount_amount,
      prepay_usages: r.prepay_usages.map(u => ({ prepayment_id: u.prepayment_id, amount: u.amount })),
    })),
  })
}
const dirty = computed(() => !!baseline.value && snapshot() !== baseline.value)
async function markClean() { await nextTick(); baseline.value = snapshot() }

async function loadSources() {
  if (!form.customer_id) { availableReceivables.value = []; availablePrepayments.value = []; return }
  sourceLoading.value = true
  sourceErr.value = ''
  try {
    const [ars, pps] = await Promise.all([
      fundsApi.availableReceivables(form.customer_id),
      fundsApi.availablePrepayments(form.customer_id),
    ])
    availableReceivables.value = Array.isArray(ars.items) ? ars.items : []
    availablePrepayments.value = Array.isArray(pps.items) ? pps.items : []
  } catch (e) {
    sourceErr.value = e.message || '读取应收与预收失败'
  } finally {
    sourceLoading.value = false
  }
}
async function selectCustomer(id) {
  const next = Number(id || 0)
  if (next === Number(form.customer_id)) return
  form.customer_id = next
  allocs.value = []
  await loadSources()
}
function addReceivable(ar) {
  allocs.value.push({
    _key: key(), receivable_id: Number(ar.receivable_id), outstanding: ar.outstanding,
    due_date: ar.due_date || '', cash_amount: '0', prepay_amount: '0', discount_amount: '0',
    prepay_usages: [], newPrepaymentId: '',
  })
}
function removeAlloc(index) { allocs.value.splice(index, 1) }
function addPrepay(row) {
  const id = Number(row.newPrepaymentId || 0)
  if (!id) { saveErr.value = '请先选择预收来源'; return }
  row.prepay_usages.push({ _key: key(), prepayment_id: id, amount: '0' })
  row.newPrepaymentId = ''
  saveErr.value = ''
}

async function loadPage() {
  loading.value = true
  loadErr.value = ''
  saveErr.value = ''
  try {
    const [cs, as, caps] = await Promise.all([
      whApi.customers(), fundsApi.accounts(), fundsApi.receiptCapabilities(),
    ])
    customers.value = Array.isArray(cs) ? cs : []
    accounts.value = Array.isArray(as.items) ? as.items : []
    capabilities.value = caps.capabilities || {}
    if (capabilities.value.workflow_enabled === false) throw new Error('当前租户尚未开放收款写流程')
    if (!canCreate.value) throw new Error('当前角色没有新建或编辑收款单的权限')
    if (!isEdit.value) {
      form.account_id = accounts.value.length ? Number(accounts.value[0].id) : 0
      const requestedCustomer = Number(route.query.customer_id || 0)
      if (requestedCustomer > 0 && customers.value.some(c => Number(c.id) === requestedCustomer)) {
        await selectCustomer(requestedCustomer)
      }
    } else {
      const d = await fundsApi.receipt(editingId.value)
      if (Number(d.workflow_version) !== 1 || d.status !== 'draft') throw new Error('只有新流程草稿可以编辑')
      version.value = Number(d.version || 1)
      Object.assign(form, {
        customer_id: Number(d.party_id || 0), bill_date: String(d.bill_date || '').slice(0, 10),
        received_date: d.received_date || '', transaction_no: d.transaction_no || '',
        amount: Number(d.amount || 0).toFixed(2), account_id: Number(d.handover_account_id || 0), remark: d.remark || '',
      })
      allocs.value = (d.allocs || []).map(a => ({
        _key: key(), receivable_id: Number(a.receivable_id), outstanding: a.outstanding_before,
        due_date: '', cash_amount: Number(a.cash_amount || 0).toFixed(2),
        prepay_amount: Number(a.prepay_amount || 0).toFixed(2),
        discount_amount: Number(a.discount_amount || 0).toFixed(2),
        prepay_usages: (d.prepay_usages || []).filter(u => Number(u.alloc_id) === Number(a.id)).map(u => ({
          _key: key(), prepayment_id: Number(u.prepayment_id), amount: Number(u.amount || 0).toFixed(2),
        })), newPrepaymentId: '',
      }))
      await loadSources()
    }
    await markClean()
  } catch (e) {
    loadErr.value = e.message || '页面加载失败'
  } finally {
    loading.value = false
  }
}

function buildPayload() {
  if (!form.customer_id) throw new Error('请选择有效客户')
  if (!form.account_id) throw new Error('请选择交款账户')
  if (!form.bill_date || !form.received_date) throw new Error('单据日期和实际收款日期必填')
  const actual = parseMoneyCents(form.amount, '整单实收')
  if (!allocs.value.length && actual <= 0) throw new Error('无应收分配时，整单实收必须大于 0')
  const payloadAllocs = allocs.value.map((row, index) => {
    const label = `第 ${index + 1} 行`
    const cash = parseMoneyCents(row.cash_amount, `${label}实收分配`)
    const prepay = parseMoneyCents(row.prepay_amount, `${label}预收抵扣`)
    const discount = parseMoneyCents(row.discount_amount, `${label}折让`)
    if (cash + prepay + discount > cents(row.outstanding)) throw new Error(`${label}本次结款超过结前尚欠`)
    const usages = row.prepay_usages.map((u, ui) => {
      const amount = parseMoneyCents(u.amount, `${label}第 ${ui + 1} 条预收来源`)
      if (amount <= 0) throw new Error(`${label}预收来源使用金额必须大于 0，不用时请移除该来源`)
      return { prepayment_id: Number(u.prepayment_id), amount: centsToYuan(amount) }
    })
    const usageTotal = usages.reduce((sum, u) => sum + cents(u.amount), 0)
    if (usageTotal !== prepay) throw new Error(`${label}预收来源合计与预收抵扣不一致`)
    return {
      receivable_id: Number(row.receivable_id), cash_amount: centsToYuan(cash),
      prepay_amount: centsToYuan(prepay), discount_amount: centsToYuan(discount), prepay_usages: usages,
    }
  })
  if (totals.value.cashAllocated > actual) throw new Error('实收分配合计不能超过整单实收')
  const body = {
    client_request_id: clientRequestId, customer_id: Number(form.customer_id), account_id: Number(form.account_id),
    bill_date: form.bill_date, received_date: form.received_date, transaction_no: form.transaction_no.trim(),
    amount: centsToYuan(actual), remark: form.remark.trim(), allocs: payloadAllocs,
  }
  if (isEdit.value) body.version = version.value
  return body
}
async function saveDraft() {
  if (saving.value || !canCreate.value) return
  saveErr.value = ''
  try {
    const body = buildPayload()
    saving.value = true
    const result = isEdit.value
      ? await fundsApi.updateReceipt(editingId.value, body)
      : await fundsApi.createReceipt(body)
    version.value = Number(result.version || version.value)
    await markClean()
    toast(`收款草稿已保存（${result.doc_no}），尚未审核，未核销欠款`, 'success')
    await router.push('/funds/receipt')
  } catch (e) {
    saveErr.value = e.message || '保存失败'
  } finally {
    saving.value = false
  }
}
function beforeUnload(e) {
  if (!dirty.value) return
  e.preventDefault()
  e.returnValue = ''
}
onBeforeRouteLeave(() => {
  if (dirty.value && !window.confirm('收款草稿有未保存修改，确定离开吗？')) return false
  return true
})
onMounted(() => { window.addEventListener('beforeunload', beforeUnload); loadPage() })
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
</script>

<style scoped>
.re-page { padding-bottom: var(--sp-5) }
.re-actions { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap }
.re-notice { display: flex; gap: var(--sp-2); align-items: flex-start; padding: var(--sp-h10) var(--sp-3); margin-bottom: var(--sp-3); border: 1px solid var(--line); border-radius: var(--radius-md); background: var(--bg2); color: var(--t2); font-size: var(--fs-sm) }
.re-section { padding: var(--sp-4); margin-bottom: var(--sp-3) }
.re-section-hd { display: flex; justify-content: space-between; gap: var(--sp-3); align-items: baseline; margin-bottom: var(--sp-3); color: var(--t1) }
.re-section-hd span { color: var(--t3); font-size: var(--fs-sm); font-weight: 400 }
.re-grid { display: grid; gap: var(--sp-3) }
.re-grid-4 { grid-template-columns: minmax(220px, 1.4fr) repeat(3, minmax(160px, 1fr)) }
.re-grid-3 { grid-template-columns: repeat(3, minmax(160px, 1fr)) }
.re-grid-2 { grid-template-columns: minmax(200px, 1fr) minmax(280px, 2fr) }
.re-field { display: flex; flex-direction: column; gap: var(--sp-1); color: var(--t2); font-size: var(--fs-sm); min-width: 0 }
.re-field em { color: var(--danger-txt); font-style: normal }
.re-customer { position: relative; z-index: 5 }
.re-money { display: flex; align-items: center; gap: var(--sp-2) }
.re-money > span { color: var(--t3) }
.re-money .input { flex: 1 }
.re-derived { display: flex; flex-direction: column; justify-content: center; gap: var(--sp-1); padding: var(--sp-2) var(--sp-3); background: var(--bg2); border-radius: var(--radius-md); color: var(--t2); font-size: var(--fs-sm) }
.re-derived b { color: var(--t1); font-size: var(--fs-lg); font-variant-numeric: tabular-nums }
.re-available { display: flex; gap: var(--sp-2); flex-wrap: wrap; align-items: center; margin-bottom: var(--sp-3); color: var(--t2); font-size: var(--fs-sm) }
.re-alloc { border: 1px solid var(--line); border-radius: var(--radius-md); padding: var(--sp-3); margin-top: var(--sp-3) }
.re-alloc-hd { display: flex; align-items: center; gap: var(--sp-3); margin-bottom: var(--sp-2); color: var(--t1) }
.re-alloc-hd span { flex: 1; color: var(--t3); font-size: var(--fs-sm) }
.re-tbl { min-width: 820px }
.re-input { min-width: 110px; text-align: right; font-variant-numeric: tabular-nums }
.re-usages { margin-top: var(--sp-3); padding: var(--sp-3); background: var(--bg2); border-radius: var(--radius-md) }
.re-usages-hd { display: flex; justify-content: space-between; color: var(--t2); font-size: var(--fs-sm); margin-bottom: var(--sp-2) }
.re-add-source { display: flex; gap: var(--sp-2); align-items: center }
.re-add-source .input { max-width: 420px }
.re-usage-row { display: grid; grid-template-columns: minmax(200px, 1fr) 150px auto; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); color: var(--t2); font-size: var(--fs-sm) }
.re-source-empty { color: var(--t3); font-size: var(--fs-sm) }
.re-summary-line { display: flex; gap: var(--sp-3); align-items: center; color: var(--t2) }
.re-summary-line b { color: var(--t1); font-variant-numeric: tabular-nums }
.re-total { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--sp-3); padding: var(--sp-3) }
.re-total > div { display: flex; flex-direction: column; gap: var(--sp-1); color: var(--t2); font-size: var(--fs-sm) }
.re-total b { color: var(--t1); font-size: var(--fs-lg); font-variant-numeric: tabular-nums }
.re-bad, .re-bad b { color: var(--danger-txt) !important }
.re-error { padding: var(--sp-3); margin: var(--sp-3) 0 0; color: var(--danger-txt); background: var(--bg2); border-radius: var(--radius-md) }
.re-footer { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-3); margin-top: var(--sp-3); color: var(--t3); font-size: var(--fs-sm) }
@media (max-width: 1050px) {
  .re-grid-4, .re-grid-3, .re-grid-2 { grid-template-columns: 1fr 1fr }
  .re-total { grid-template-columns: repeat(3, 1fr) }
}
@media (max-width: 680px) {
  .re-grid-4, .re-grid-3, .re-grid-2, .re-total { grid-template-columns: 1fr }
  .re-section-hd, .re-footer { align-items: flex-start; flex-direction: column }
  .re-usage-row { grid-template-columns: 1fr 120px auto }
}
</style>
