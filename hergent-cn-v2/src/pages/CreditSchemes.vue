<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>信用管控方案</h1>
        <span class="page-sub">
          把「额度 + 账期」存成几套模板，一次发给一批客户。开单超额度会被拦，拦的就是客户身上这两个数。
        </span>
      </div>
      <div class="cs-hd-act">
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="reload"><Icon name="refresh"/> 刷新</button>
        <button v-if="canCreate" class="btn btn-primary btn-sm" @click="openNew">＋ 新建方案</button>
      </div>
    </div>

    <!-- 全页唯一的「怎么用」。老板不懂「方案 / 套用」这套词，按他的动作顺序讲。 -->
    <div class="pc-why">
      <b>怎么用</b>
      <span>
        ① 新建方案（填额度、账期）；② 点「套用给客户」勾一批客户；③ 先看<b>影响预览</b>再确认。
        套用后客户档案里的额度账期就变了，<b>下一张单一开就会被它管住</b>。
      </span>
    </div>

    <!-- 🔴 这条不是装饰，是本页最容易被误解的地方：生产 181 家客户已经挂着期初应收
         共 131 万（2026-06-29 一次性导入），给它们设额度后**开单立刻提示超限**。
         不提前讲，老板会以为新功能坏了。 -->
    <div v-if="ov && ov.open_ar > 0" class="cs-warnbox">
      <div class="cs-warn-hd">先看这条，再动手</div>
      <p>
        系统里有 <b>{{ money(ov.open_ar) }} 元</b>的未结清应收还没核销（多数是期初导入的欠款）。
        给这些客户设额度后，<b>下一张单会立刻提示超限</b> —— 根因是旧欠款，不是这次套用。
        套用时下方预览会把「这家已欠多少」逐家列出来。
      </p>
      <p class="cs-warn-hint">
        想先清掉旧欠款？去 <GoLink to="/funds/party-reconcile">往来核销</GoLink> 处理。
      </p>
    </div>

    <Skeleton v-if="loading && !schemes.length" :rows="6" label="正在加载信用方案" />

    <div v-else-if="!schemes.length" class="card cs-empty">
      <template v-if="inactiveCount">
        <p>当前没有启用中的方案（{{ inactiveCount }} 个已停用，已收起）。</p>
        <p class="cs-empty-hint">勾选左上「含已停用」能看到它们 —— 停用只是收起，套用记录都还在。</p>
      </template>
      <template v-else>
        <p>还没有信用方案。</p>
        <p class="cs-empty-hint" v-if="canCreate">
          点右上角「新建方案」。系统预置了「标准 / 宽松 / 严格」三档，改改数字就能用。
        </p>
      </template>
    </div>

    <div v-else class="cs-wrap">
      <!-- 左：方案列表 -->
      <aside class="card cs-list">
        <div class="cs-list-hd">
          方案（{{ visibleSchemes.length }}）
          <label class="cs-ck">
            <input v-model="showInactive" type="checkbox"> 含已停用
          </label>
        </div>
        <button
          v-for="s in visibleSchemes" :key="s.id"
          class="cs-item" :class="{ 'is-on': s.id === curId, 'is-off': !s.is_active }"
          @click="selectScheme(s.id)">
          <b>{{ s.name }}</b>
          <span class="cs-item-meta">
            额度 {{ s.credit_limit > 0 ? money(s.credit_limit) + ' 元' : '不限' }}
            · 账期 {{ s.credit_days > 0 ? s.credit_days + ' 天' : '无' }}
          </span>
          <span class="cs-item-meta">{{ s.customer_count }} 家客户</span>
          <span v-if="!s.is_active" class="cs-tag off">已停用</span>
        </button>
      </aside>

      <!-- 右：选中方案 -->
      <section class="card cs-main">
        <Skeleton v-if="detailLoading" :rows="6" label="正在加载方案" />
        <template v-else-if="detail">
          <header class="cs-head">
            <div class="cs-head-l">
              <h2>{{ detail.name }}</h2>
              <span v-if="!detail.is_active" class="cs-tag off">已停用</span>
            </div>
            <div class="cs-head-act">
              <button v-if="canUpdate" class="btn btn-ghost btn-sm" @click="openEdit">修改</button>
              <button v-if="canUpdate" class="btn btn-ghost btn-sm" @click="toggleActive">
                {{ detail.is_active ? '停用' : '启用' }}
              </button>
              <button v-if="canUpdate && detail.is_active" class="btn btn-primary btn-sm" @click="openApply">
                套用给客户
              </button>
            </div>
          </header>

          <div class="cs-nums">
            <div class="cs-num">
              <span class="cs-num-k">信用额度</span>
              <span class="cs-num-v">{{ detail.credit_limit > 0 ? money(detail.credit_limit) : '不限制' }}</span>
              <span class="cs-num-t">{{ detail.credit_limit > 0 ? '元 · 欠到这个数以内才放行' : '0 = 不卡额度' }}</span>
            </div>
            <div class="cs-num">
              <span class="cs-num-k">账期</span>
              <span class="cs-num-v">{{ detail.credit_days > 0 ? detail.credit_days + ' 天' : '没有' }}</span>
              <span class="cs-num-t">{{ detail.credit_days > 0 ? '签收后这么多天到期' : '0 = 不设账期' }}</span>
            </div>
            <div class="cs-num">
              <span class="cs-num-k">已发给</span>
              <span class="cs-num-v">{{ applied.length }} 家</span>
              <span class="cs-num-t">{{ driftCount ? driftCount + ' 家已与方案不一致' : '当前都与方案一致' }}</span>
            </div>
          </div>

          <div class="cs-sec-hd">
            已套用本方案的客户
            <span v-if="driftCount" class="cs-drift-tip">
              标「已偏离」的客户当前额度账期已和方案不一样（可能被手工改过，也可能方案改过没重新套用）
            </span>
          </div>

          <div v-if="!applied.length" class="cs-noapply">
            <p>还没有发给任何客户。</p>
            <p class="cs-empty-hint" v-if="canUpdate && detail.is_active">
              点右上角「套用给客户」，勾一批客户，先看影响预览再确认。
            </p>
          </div>

          <div v-else class="cs-table-wrap">
            <table class="cs-table">
              <thead>
                <tr>
                  <th>客户</th>
                  <th class="num">套用前</th>
                  <th class="num">现在</th>
                  <th>套用时间</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in applied" :key="c.customer_id">
                  <td>{{ c.name || ('客户 ' + c.customer_id) }}</td>
                  <td class="num cs-dim">
                    {{ c.old_limit > 0 ? money(c.old_limit) + ' 元' : '不限' }}
                    / {{ c.old_days > 0 ? c.old_days + ' 天' : '无账期' }}
                  </td>
                  <td class="num">
                    {{ c.credit_limit > 0 ? money(c.credit_limit) + ' 元' : '不限' }}
                    / {{ c.credit_days > 0 ? c.credit_days + ' 天' : '无账期' }}
                  </td>
                  <td class="cs-dim">{{ (c.applied_at || '').slice(0, 16) }}</td>
                  <td>
                    <span v-if="c.drifted" class="cs-tag drift">已偏离</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
    </div>

    <!-- 新建 / 修改方案 -->
    <Modal :show="editOpen" :title="editForm.id ? '修改方案' : '新建方案'" @close="editOpen = false">
      <div class="cs-form">
        <label class="cs-f">
          <span>方案名称</span>
          <input v-model="editForm.name" class="input" placeholder="如：A 类客户 / 标准信用" maxlength="30">
          <em>给老板自己认的名字，随便起。</em>
        </label>
        <label class="cs-f">
          <span>信用额度（元）</span>
          <input v-model="editForm.credit_limit" class="input" inputmode="decimal" placeholder="0 = 不限制">
          <em>客户欠款到这个数以内才放行。填 0 表示不卡额度。</em>
        </label>
        <label class="cs-f">
          <span>账期（天）</span>
          <input v-model="editForm.credit_days" class="input" inputmode="numeric" placeholder="0 = 不设账期">
          <em>签收后这么多天到期。填 0 表示不设账期。</em>
        </label>
        <p v-if="editErr" class="cs-err">{{ editErr }}</p>
      </div>
      <template #footer>
        <button class="btn btn-ghost btn-sm" @click="editOpen = false">取消</button>
        <button class="btn btn-primary btn-sm" :disabled="saving" @click="saveEdit">
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </template>
    </Modal>

    <!-- 套用给客户 -->
    <Modal :show="applyOpen" :title="'把「' + (detail?.name || '') + '」套给客户'" :width="920" @close="applyOpen = false">
      <template v-if="!apPreview">
        <div class="cs-ap-bar">
          <input v-model="apKw" class="input cs-ap-search" placeholder="搜索客户名称 / 编号 / 电话" @input="debouncedLoadCand">
          <label class="cs-ck">
            <input type="checkbox" :checked="allPicked" @change="toggleAll"> 全选本页
          </label>
          <span class="cs-ap-cnt">已选 {{ apPicked.length }} 家</span>
        </div>

        <div v-if="apLoading" class="cs-ap-loading">正在加载客户…</div>
        <div v-else-if="!cands.length" class="cs-ap-loading">没有匹配的客户。</div>
        <div v-else class="cs-cand-wrap">
          <label v-for="c in cands" :key="c.id" class="cs-cand" :class="{ 'is-on': apPicked.includes(c.id) }">
            <input type="checkbox" :value="c.id" :checked="apPicked.includes(c.id)" @change="toggleOne(c.id)">
            <span class="cs-cand-name">{{ c.name }}</span>
            <span class="cs-cand-meta">
              现在：{{ c.credit_limit > 0 ? money(c.credit_limit) + ' 元' : '不限额度' }}
              · {{ c.credit_days > 0 ? c.credit_days + ' 天账期' : '无账期' }}
            </span>
            <span v-if="c.used > 0" class="cs-cand-used">已欠 {{ money(c.used) }}</span>
            <span v-if="c.applied_at" class="cs-tag ok">上次套过</span>
          </label>
        </div>

        <p class="cs-ap-note">
          <b>还没改任何东西。</b>先点右下「看影响预览」—— 会把每家「现在 → 套用后」列出来给你确认。
        </p>
      </template>

      <template v-else>
        <div class="cs-pv-sum">
          <span class="cs-pv-k">将要改</span><b class="cs-pv-v">{{ apPreview.totals.will_change }}</b><span class="cs-pv-u">家</span>
          <span class="cs-pv-sep"></span>
          <span class="cs-pv-k">已经一样</span><b class="cs-pv-v">{{ apPreview.totals.same }}</b><span class="cs-pv-u">家</span>
          <span v-if="apPreview.totals.over_after" class="cs-pv-alert">
            {{ apPreview.totals.over_after }} 家套用后立刻超限（他们本来就有旧欠款，见下表「已欠」列）
          </span>
          <span v-else-if="apPreview.totals.used_total > 0" class="cs-pv-alert soft">
            这批客户合计已欠 {{ money(apPreview.totals.used_total) }} 元
          </span>
        </div>

        <div class="cs-table-wrap cs-pv-wrap">
          <table class="cs-table">
            <thead>
              <tr>
                <th>客户</th>
                <th class="num">额度 现在 → 套用后</th>
                <th class="num">账期 现在 → 套用后</th>
                <th class="num">已欠</th>
                <th>套用后</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in apPreview.plans" :key="p.customer_id" :class="{ 'is-same': !p.changed }">
                <td>{{ p.name }}</td>
                <td class="num">
                  <span class="cs-dim">{{ p.old_limit > 0 ? money(p.old_limit) : '不限' }}</span>
                  <span class="cs-arrow">→</span>
                  <b>{{ p.new_limit > 0 ? money(p.new_limit) : '不限' }}</b>
                </td>
                <td class="num">
                  <span class="cs-dim">{{ p.old_days > 0 ? p.old_days + ' 天' : '无' }}</span>
                  <span class="cs-arrow">→</span>
                  <b>{{ p.new_days > 0 ? p.new_days + ' 天' : '无' }}</b>
                </td>
                <td class="num" :class="{ 'cs-danger': p.over_after }">
                  {{ p.used > 0 ? money(p.used) : '—' }}
                </td>
                <td>
                  <span v-if="!p.changed" class="cs-tag">不变</span>
                  <span v-else-if="p.over_after" class="cs-tag bad">立刻超限</span>
                  <span v-else class="cs-tag ok">会改</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p class="cs-ap-note">
          <template v-if="isBoss">
            确认后<b>立刻写进客户档案</b>，每家各留一条修改记录。
          </template>
          <template v-else>
            你是非老板账号，确认后<b>不会直接生效</b> —— 会生成待老板审批的请求，老板在
            <GoLink to="/archive/customers">客户档案 › 待审批</GoLink> 里同意才生效。
          </template>
        </p>
      </template>

      <template #footer>
        <button v-if="apPreview" class="btn btn-ghost btn-sm" @click="apPreview = null">返回重选</button>
        <button class="btn btn-ghost btn-sm" @click="applyOpen = false">取消</button>
        <button
          v-if="!apPreview"
          class="btn btn-primary btn-sm"
          :disabled="!apPicked.length || apBusy"
          @click="doPreview">
          {{ apBusy ? '计算中…' : '看影响预览' }}
        </button>
        <button
          v-else
          class="btn btn-primary btn-sm"
          :disabled="!apPreview.totals.will_change || apBusy"
          @click="doApply">
          {{ apBusy ? '套用中…' : (isBoss ? '确认套用' : '提交待审批') }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
/* 信用管控方案（v989）
   ==========================================================================
   布局与「价格方案」同构（模板 → 套用给一批客户），但这里只有两个数字，
   所以没有明细表格，全部重量在**套用预览**上。

   🔴 三条改之前必须读的：
   ① **方案不是第二套额度真相。** `contacts.credit_limit/credit_days` 才是唯一真相
      （开单超额拦截 `erp_db.check_hierarchy_credit` 读的就是那两列）。
      改方案**不影响**已套用的客户，必须点「重新套用」—— 刻意选择，改额度要看见影响面。
   ② **非老板套用走审批，不直写。** 与 v980 客户档案的敏感字段闸同一条纪律
      （后端 `apply_scheme(..., can_direct=False)` 逐条落 `contact_change_requests`）。
      界面上必须写清楚，否则业务员以为已经改完了。
   ③ **「已欠」列不是附加信息，是必需品。** 生产 181 家客户挂着期初应收共 131 万
      （2026-06-29 一次性导入、从未核销）。给它们设额度会立刻超限，
      不把「已欠」摆出来，老板只会认为这个新功能坏了。

   权限走 `data`（`/api/credit-schemes` 在 `_PATH_MODULE_MAP` 归 `data`）。
   ========================================================================== */
import { ref, computed, onMounted } from 'vue'
import Modal from '../components/Modal.vue'
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
/* v766 指路文案契约：跨页指路必须可点（GoLink），只写「请去某页」算死文案。
   🔴 必须显式 import —— 项目没开 unplugin-vue-components，漏 import 会静默不渲染。 */
import GoLink from '../components/GoLink.vue'
import { api } from '../api/client'
import { toast, canDo, confirm } from '../store'

const canCreate = computed(() => canDo('data', 'create'))
const canUpdate = computed(() => canDo('data', 'update'))

const loading = ref(false)
const detailLoading = ref(false)
const schemes = ref([])
const curId = ref(0)
const detail = ref(null)
const applied = ref([])
const showInactive = ref(false)
const ov = ref(null)
const me = ref(null)

const isBoss = computed(() => ['boss', 'admin'].includes(me.value?.role))

const inactiveCount = computed(() => schemes.value.filter(s => !s.is_active).length)
const driftCount = computed(() => applied.value.filter(c => c.drifted).length)

function money(v) {
  const n = Number(v || 0)
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/* ---------------- 加载 ---------------- */

async function reload() {
  loading.value = true
  try {
    const d = await api('/api/credit-schemes?include_inactive=1')
    schemes.value = d.items || []
    if (!showInactive.value) {
      // 勾选框关着时不展示停用的 —— 后端一次给全，前端过滤，避免每次勾选重新请求
      const shown = schemes.value.filter(s => s.is_active)
      if (!shown.some(s => s.id === curId.value) && shown.length) curId.value = shown[0].id
      else if (!shown.length) curId.value = 0
    }
    if (!curId.value && schemes.value.length) curId.value = schemes.value[0].id
    if (curId.value) await loadDetail(curId.value)
  } catch (e) {
    toast('加载信用方案失败：' + (e.message || e), 'error')
  } finally {
    loading.value = false
  }
}

const visibleSchemes = computed(() =>
  showInactive.value ? schemes.value : schemes.value.filter(s => s.is_active))

async function loadDetail(sid) {
  detailLoading.value = true
  try {
    detail.value = await api('/api/credit-schemes/' + sid)
    const a = await api('/api/credit-schemes/' + sid + '/customers')
    applied.value = a.items || []
  } catch (e) {
    detail.value = null
    applied.value = []
    toast('加载方案详情失败：' + (e.message || e), 'error')
  } finally {
    detailLoading.value = false
  }
}

function selectScheme(sid) {
  if (sid === curId.value) return
  curId.value = sid
  loadDetail(sid)
}

onMounted(async () => {
  // 角色用于「老板直写 / 非老板入队」的文案与按钮措辞（真正的判定在后端）
  try { me.value = await api('/api/auth/me') } catch (e) { me.value = null }
  try { ov.value = await api('/api/credit/overview') } catch (e) { ov.value = null }
  await reload()
})

/* ---------------- 新建 / 修改 ---------------- */

const editOpen = ref(false)
const editErr = ref('')
const saving = ref(false)
const editForm = ref({ id: 0, name: '', credit_limit: '', credit_days: '' })

function openNew() {
  editErr.value = ''
  editForm.value = { id: 0, name: '', credit_limit: '', credit_days: '' }
  editOpen.value = true
}

function openEdit() {
  if (!detail.value) return
  editErr.value = ''
  editForm.value = {
    id: detail.value.id,
    name: detail.value.name,
    credit_limit: detail.value.credit_limit || '',
    credit_days: detail.value.credit_days || '',
  }
  editOpen.value = true
}

async function saveEdit() {
  const f = editForm.value
  if (!String(f.name || '').trim()) { editErr.value = '方案名称不能为空'; return }
  editErr.value = ''
  saving.value = true
  try {
    const body = {
      name: String(f.name).trim(),
      credit_limit: Number(f.credit_limit || 0),
      credit_days: Number(f.credit_days || 0),
    }
    if (f.id) {
      await api('/api/credit-schemes/' + f.id, { method: 'PUT', body })
      toast('已保存')
    } else {
      const r = await api('/api/credit-schemes', { method: 'POST', body })
      toast('方案已建好，下一步「套用给客户」')
      curId.value = r.id
    }
    editOpen.value = false
    await reload()
  } catch (e) {
    editErr.value = e.message || String(e)
  } finally {
    saving.value = false
  }
}

async function toggleActive() {
  if (!detail.value) return
  const turningOff = detail.value.is_active
  const ok = await confirm(
    turningOff
      ? '停用只是把它收起来，已经发给客户的额度账期不会变。以后想改那批客户，得重新套用。'
      : '启用后这个方案会重新出现在列表里，可以继续套用给客户。',
    { title: turningOff ? '停用这个方案？' : '启用这个方案？',
      confirmLabel: turningOff ? '停用' : '启用' }
  )
  if (!ok) return
  try {
    await api('/api/credit-schemes/' + detail.value.id + '/active', {
      method: 'POST', body: { is_active: !turningOff },
    })
    toast(turningOff ? '已停用' : '已启用')
    await reload()
  } catch (e) {
    toast('操作失败：' + (e.message || e), 'error')
  }
}

/* ---------------- 套用给客户 ---------------- */

const applyOpen = ref(false)
const apKw = ref('')
const apLoading = ref(false)
const apBusy = ref(false)
const cands = ref([])
const apPicked = ref([])
const apPreview = ref(null)

const allPicked = computed(() =>
  cands.value.length > 0 && cands.value.every(c => apPicked.value.includes(c.id)))

function openApply() {
  apKw.value = ''
  apPicked.value = []
  apPreview.value = null
  applyOpen.value = true
  loadCands()
}

async function loadCands() {
  apLoading.value = true
  try {
    const d = await api('/api/credit-schemes/' + curId.value + '/candidates?limit=300&keyword='
      + encodeURIComponent(apKw.value || ''))
    cands.value = d.items || []
  } catch (e) {
    cands.value = []
    toast('加载客户失败：' + (e.message || e), 'error')
  } finally {
    apLoading.value = false
  }
}

let _kwTimer = null
function debouncedLoadCand() {
  clearTimeout(_kwTimer)
  _kwTimer = setTimeout(loadCands, 300)
}

function toggleOne(cid) {
  const i = apPicked.value.indexOf(cid)
  if (i >= 0) apPicked.value.splice(i, 1)
  else apPicked.value.push(cid)
}

function toggleAll() {
  if (allPicked.value) {
    const pageIds = cands.value.map(c => c.id)
    apPicked.value = apPicked.value.filter(x => !pageIds.includes(x))
  } else {
    const s = new Set(apPicked.value)
    cands.value.forEach(c => s.add(c.id))
    apPicked.value = [...s]
  }
}

async function doPreview() {
  if (!apPicked.value.length) return
  apBusy.value = true
  try {
    apPreview.value = await api('/api/credit-schemes/' + curId.value + '/preview', {
      method: 'POST', body: { customer_ids: apPicked.value },
    })
  } catch (e) {
    toast('预览失败：' + (e.message || e), 'error')
  } finally {
    apBusy.value = false
  }
}

async function doApply() {
  apBusy.value = true
  try {
    const r = await api('/api/credit-schemes/' + curId.value + '/apply', {
      method: 'POST', body: { customer_ids: apPicked.value },
    })
    toast(r.message || '已套用')
    if (r.failed && r.failed.length) {
      toast(`${r.failed.length} 家失败：` + r.failed.slice(0, 3).map(f => f.name || f.customer_id).join('、'), 'error')
    }
    applyOpen.value = false
    apPreview.value = null
    await reload()
  } catch (e) {
    toast('套用失败：' + (e.message || e), 'error')
  } finally {
    apBusy.value = false
  }
}
</script>

<style scoped>
.cs-hd-act { display: flex; gap: var(--sp-2); }

/* 说明条 —— 与价格方案共用同一套视觉（pc-why 是全局类，这里只用它） */

/* 期初欠款提示 */
.cs-warnbox {
  margin-bottom: var(--sp-3);
  padding: var(--sp-3) var(--sp-4);
  border: 1px solid var(--warn);
  border-left: 3px solid var(--warn);
  border-radius: var(--radius-xs);
  background: var(--bg-subtle);
}
.cs-warn-hd { font-weight: 600; color: var(--warn); margin-bottom: var(--sp-1); font-size: var(--fs-sm); }
.cs-warnbox p { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); color: var(--t2); line-height: var(--lh-loose); }
.cs-warnbox p:last-child { margin-bottom: 0; }
.cs-warn-hint { font-size: var(--fs-xs) !important; color: var(--t3) !important; }

.cs-empty { padding: var(--sp-4); }
.cs-empty p { margin: 0 0 var(--sp-2); }
.cs-empty-hint { font-size: var(--fs-sm); color: var(--t3); line-height: var(--lh-loose); }

/* 布局 */
.cs-wrap { display: grid; grid-template-columns: 280px 1fr; gap: var(--sp-3); align-items: start; }
@media (max-width: 900px) { .cs-wrap { grid-template-columns: 1fr; } }

.cs-list { padding: var(--sp-2); }
.cs-list-hd {
  display: flex; align-items: center; justify-content: space-between;
  font-size: var(--fs-xs); color: var(--t3);
  padding: var(--sp-1) var(--sp-2) var(--sp-2);
}
.cs-ck { display: inline-flex; align-items: center; gap: var(--sp-h2); font-size: var(--fs-xs); color: var(--t3); cursor: pointer; }

.cs-item {
  display: flex; flex-direction: column; gap: var(--sp-h2);
  width: 100%; text-align: left; cursor: pointer;
  padding: var(--sp-2) var(--sp-3);
  border: 1px solid transparent; border-radius: var(--radius-xs);
  background: transparent; color: inherit; font: inherit;
}
.cs-item:hover { background: var(--bg-subtle); }
.cs-item.is-on { background: var(--brand-2); border-color: var(--brand-4); }
.cs-item.is-off { opacity: .55; }
.cs-item b { font-size: var(--fs-base); }
.cs-item-meta { font-size: var(--fs-xs); color: var(--t3); }

.cs-tag {
  display: inline-block; padding: 0 var(--sp-h6); border-radius: var(--radius-2xs);
  font-size: var(--fs-xs); line-height: var(--lh-title);
  background: var(--bg-subtle); color: var(--t2); border: 1px solid var(--border-subtle);
}
.cs-tag.off { color: var(--t3); }
.cs-tag.ok { color: var(--ok); border-color: var(--ok); }
.cs-tag.bad { color: var(--danger); border-color: var(--danger); }
.cs-tag.drift { color: var(--warn); border-color: var(--warn); }

.cs-main { padding: var(--sp-4); }
.cs-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
.cs-head-l { display: flex; align-items: center; gap: var(--sp-2); }
.cs-head-l h2 { margin: 0; font-size: var(--fs-lg); }
.cs-head-act { display: flex; gap: var(--sp-2); }

.cs-nums { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-3); margin: var(--sp-4) 0; }
@media (max-width: 700px) { .cs-nums { grid-template-columns: 1fr; } }
.cs-num {
  display: flex; flex-direction: column; gap: var(--sp-h2);
  padding: var(--sp-3); border-radius: var(--radius-xs); background: var(--bg-subtle);
}
.cs-num-k { font-size: var(--fs-xs); color: var(--t3); }
.cs-num-v { font-size: var(--fs-num-lg); font-weight: 600; font-variant-numeric: tabular-nums; }
.cs-num-t { font-size: var(--fs-xs); color: var(--t3); line-height: var(--lh-normal); }

.cs-sec-hd {
  display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap;
  font-size: var(--fs-sm); font-weight: 600; color: var(--t2);
  margin: var(--sp-4) 0 var(--sp-2);
}
.cs-drift-tip { font-weight: 400; font-size: var(--fs-xs); color: var(--warn); }

.cs-noapply { padding: var(--sp-4) 0; }
.cs-noapply p { margin: 0 0 var(--sp-2); }

.cs-table-wrap { overflow-x: auto; }
.cs-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
.cs-table th, .cs-table td {
  padding: var(--sp-1) var(--sp-3); text-align: left;
  border-bottom: 1px solid var(--border-subtle);
}
.cs-table th { font-weight: 500; color: var(--t3); font-size: var(--fs-xs); white-space: nowrap; }
.cs-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cs-table tr.is-same td { opacity: .6; }
.cs-dim { color: var(--t3); }
.cs-danger { color: var(--danger); }
.cs-arrow { color: var(--t3); margin: 0 var(--sp-h6); }

/* 弹窗 · 表单 */
.cs-form { display: flex; flex-direction: column; gap: var(--sp-3); }
.cs-f { display: flex; flex-direction: column; gap: var(--sp-1); }
.cs-f > span { font-size: var(--fs-sm); color: var(--t2); }
.cs-f > em { font-size: var(--fs-xs); color: var(--t3); font-style: normal; line-height: var(--lh-normal); }
.cs-err { color: var(--danger); font-size: var(--fs-sm); margin: 0; }

/* 弹窗 · 选客户 */
.cs-ap-bar { display: flex; align-items: center; gap: var(--sp-3); margin-bottom: var(--sp-3); flex-wrap: wrap; }
.cs-ap-search { flex: 1; min-width: 200px; }
.cs-ap-cnt { font-size: var(--fs-sm); color: var(--t2); }
.cs-ap-loading { padding: var(--sp-4); text-align: center; color: var(--t3); font-size: var(--fs-sm); }

.cs-cand-wrap { max-height: 380px; overflow-y: auto; border: 1px solid var(--border-subtle); border-radius: var(--radius-xs); }
.cs-cand {
  display: flex; align-items: center; gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3); cursor: pointer;
  border-bottom: 1px solid var(--border-subtle);
}
.cs-cand:last-child { border-bottom: none; }
.cs-cand:hover { background: var(--bg-subtle); }
.cs-cand.is-on { background: var(--brand-2); }
.cs-cand-name { font-size: var(--fs-sm); min-width: 140px; }
.cs-cand-meta { font-size: var(--fs-xs); color: var(--t3); }
.cs-cand-used { font-size: var(--fs-xs); color: var(--warn); margin-left: auto; }

.cs-ap-note {
  margin: var(--sp-3) 0 0; font-size: var(--fs-sm); color: var(--t2);
  line-height: var(--lh-loose);
}

/* 弹窗 · 预览 */
.cs-pv-sum {
  display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap;
  padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-2);
  background: var(--bg-subtle); border-radius: var(--radius-xs);
  font-size: var(--fs-sm);
}
.cs-pv-k { color: var(--t3); font-size: var(--fs-xs); }
.cs-pv-v { font-size: var(--fs-base); font-variant-numeric: tabular-nums; }
.cs-pv-u { color: var(--t3); font-size: var(--fs-xs); }
.cs-pv-sep { width: 1px; height: var(--sp-h14); background: var(--border-strong); margin: 0 var(--sp-1); }
.cs-pv-alert { color: var(--warn); font-size: var(--fs-xs); margin-left: auto; }
.cs-pv-alert.soft { color: var(--t3); }
.cs-pv-wrap { max-height: 400px; overflow-y: auto; }
</style>
