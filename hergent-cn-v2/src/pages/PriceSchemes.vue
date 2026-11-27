<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>价格方案</h1>
        <span class="page-sub">一套商品价 = 一个方案；整套套给一批客户。套用后写进「客户专属价」，开单取价时<b>优先于上次成交价</b>。</span>
      </div>
      <div class="ps-hd-act">
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="reload"><Icon name="refresh"/> 刷新</button>
        <button v-if="canCreate" class="btn btn-primary btn-sm" @click="openNew">＋ 新建方案</button>
      </div>
    </div>

    <!-- 这一句话是这一页的**全部使用说明**。老板不懂「方案 / 明细 / 套用」这套词，
         必须用他的动作顺序讲：先建方案 → 填价 → 选客户 → 套用。 -->
    <div class="pc-why">
      <b>怎么用</b>
      <span>① 新建方案（可先从某个客户或商品档案价<b>抄一份</b>，不用从零填）；② 改价；③ 点「套用客户」勾一批客户，先看<b>影响预览</b>再确认。</span>
    </div>

    <Skeleton v-if="loading && !schemes.length" :rows="6" label="正在加载价格方案" />

    <div v-else-if="!schemes.length" class="card ps-empty">
      <template v-if="inactiveCount">
        <p>当前没有启用中的方案（{{ inactiveCount }} 个已停用，已收起）。</p>
        <p class="ps-empty-hint">
          勾选左上「含已停用」可以看到它们 —— 停用只是收起，明细与套用关系都还在。
        </p>
      </template>
      <template v-else>
        <p>还没有价格方案。</p>
        <p class="ps-empty-hint" v-if="canCreate">点右上角「新建方案」。建好后可以先「从某个客户复制」或「按商品档案价生成」，不用从零填几十行。</p>
      </template>
    </div>

    <div v-else class="ps-wrap">
      <!-- 左：方案列表。停用的排在后面、灰掉（不隐藏 —— 停用只是收起，数据还在） -->
      <aside class="card ps-list">
        <div class="ps-list-hd">
          方案（{{ schemes.length }}）
          <label class="ps-ck">
            <input v-model="showInactive" type="checkbox"> 含已停用
          </label>
        </div>
        <button
          v-for="s in schemes" :key="s.id"
          class="ps-item" :class="{ 'is-on': s.id === curId, 'is-off': !s.is_active }"
          @click="selectScheme(s.id)">
          <b>{{ s.name }}</b>
          <span class="ps-item-meta">
            {{ s.item_count }} 个商品 · {{ s.customer_count }} 个客户
          </span>
          <span v-if="!s.is_active" class="ps-tag off">已停用</span>
        </button>
      </aside>

      <!-- 右：选中方案的明细与客户 -->
      <section class="card ps-main">
        <Skeleton v-if="detailLoading" :rows="8" label="正在加载方案明细" />
        <template v-else-if="detail">
          <div class="ps-scheme-hd">
            <div class="ps-scheme-f">
              <span>方案名称</span>
              <input v-model="head.name" class="input" :disabled="!canUpdate" maxlength="30">
            </div>
            <div class="ps-scheme-f">
              <span>有效期<span class="ps-fhint">可空</span></span>
              <div class="ps-dates">
                <input v-model="head.valid_from" class="input" type="date" :disabled="!canUpdate">
                <em>至</em>
                <input v-model="head.valid_to" class="input" type="date" :disabled="!canUpdate">
              </div>
            </div>
            <div class="ps-scheme-ops">
              <button class="btn btn-ghost btn-sm" :disabled="!canUpdate || savingHead" @click="saveHead">
                {{ savingHead ? '保存中…' : '保存方案信息' }}
              </button>
              <button v-if="canUpdate" class="btn btn-ghost btn-sm" @click="toggleActive">
                {{ head.is_active ? '停用方案' : '恢复启用' }}
              </button>
            </div>
          </div>
          <label class="ps-scheme-f ps-desc">
            <span>说明<span class="ps-fhint">给自己看的备注，如「二批价盘，毛利 12%」</span></span>
            <input v-model="head.description" class="input" :disabled="!canUpdate" maxlength="120">
          </label>

          <div class="ps-tabs" role="tablist">
            <button class="ps-tab" :class="{ on: tab === 'items' }" @click="tab = 'items'">
              方案明细（{{ rows.length }}）
            </button>
            <button class="ps-tab" :class="{ on: tab === 'customers' }" @click="tab = 'customers'">
              已套用客户（{{ detail.customers.length }}）
            </button>
          </div>

          <!-- ── 明细 ───────────────────────────────────────────────── -->
          <template v-if="tab === 'items'">
            <div class="ps-bar">
              <button v-if="canUpdate" class="btn btn-primary btn-sm" :disabled="!dirty || savingItems"
                      @click="saveItems">
                {{ savingItems ? '保存中…' : ('保存明细' + (dirty ? '（有改动）' : '')) }}
              </button>
              <span class="ps-bar-hint" v-if="dirty">改完记得保存 —— 只改界面不保存，套用时用的还是旧价。</span>
              <span class="ps-bar-sp"></span>
              <button v-if="canUpdate" class="btn btn-ghost btn-sm" @click="openSeed">从客户 / 档案价抄一份</button>
            </div>

            <div v-if="!rows.length" class="ps-empty-b">
              <p>这个方案还没有商品价。</p>
              <p class="ps-empty-hint">
                两个省力入口：<b>「从客户 / 档案价抄一份」</b> —— 选一个已有专属价的客户，或按商品档案售价生成，
                之后再逐行改价。不要从空表手填几十行。
              </p>
              <button v-if="canUpdate" class="btn btn-primary btn-sm" @click="openSeed">现在抄一份</button>
            </div>

            <template v-else>
              <div class="table-wrap">
                <table class="tbl ps-tbl">
                  <thead>
                    <tr>
                      <th>商品</th><th>规格</th>
                      <th class="num">小单位价</th><th class="num">中单位价</th><th class="num">大单位价</th>
                      <th class="num">档案售价</th><th class="ps-ops-th"></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(r, i) in rows" :key="r.product_id">
                      <td class="ps-name">{{ r.product_name }}<span v-if="r.barcode" class="ps-sub">{{ r.barcode }}</span></td>
                      <td class="ps-sub">{{ r.spec || '—' }}</td>
                      <td class="num">
                        <input v-model="r.price" class="input ps-in" inputmode="decimal" :disabled="!canUpdate"
                               :aria-label="`第${i + 1}行 小单位价`" @input="dirty = true">
                        <span class="ps-u">{{ r.base_unit || '小单位' }}</span>
                      </td>
                      <td class="num">
                        <input v-model="r.medium_unit_price" class="input ps-in" inputmode="decimal"
                               :disabled="!canUpdate || !(Number(r.medium_ratio) > 1)"
                               :placeholder="autoMed(r)" :aria-label="`第${i + 1}行 中单位价`" @input="dirty = true">
                        <span class="ps-u" v-if="Number(r.medium_ratio) > 1">×{{ r.medium_ratio }}</span>
                        <span class="ps-u" v-else>无中单位</span>
                      </td>
                      <td class="num">
                        <input v-model="r.large_unit_price" class="input ps-in" inputmode="decimal"
                               :disabled="!canUpdate || !(Number(r.large_ratio) > 1)"
                               :placeholder="autoLrg(r)" :aria-label="`第${i + 1}行 大单位价`" @input="dirty = true">
                        <span class="ps-u" v-if="Number(r.large_ratio) > 1">×{{ r.large_ratio }}</span>
                        <span class="ps-u" v-else>无大单位</span>
                      </td>
                      <td class="num ps-sub">{{ r.sale_price ? money(r.sale_price) : '—' }}</td>
                      <td class="ps-ops">
                        <button class="ps-mini ps-mini-danger" :disabled="!canUpdate" @click="dropRow(r)">移除</button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p class="ps-note">
                中 / 大单位价<b>留空 = 按这个商品的换算比自动算</b>（灰色提示值即为自动算出来的价）；
                只有实际存在非整倍的特价时才手填。三档全空的明细不会被保存。
              </p>

              <div v-if="canUpdate" class="ps-add">
                <input v-model="addKw" class="input" placeholder="搜商品名 / 条码，再从右边选">
                <select v-model="addPick" class="input" @change="addRow">
                  <option value="">＋ 选一个商品加进来</option>
                  <option v-for="p in addCandidates" :key="p.id" :value="p.id">{{ p.name }}（{{ p.spec || p.unit }}）</option>
                </select>
              </div>
            </template>
          </template>

          <!-- ── 已套用客户 ──────────────────────────────────────────── -->
          <template v-else>
            <div class="ps-bar">
              <button v-if="canUpdate" class="btn btn-primary btn-sm" @click="openApply">套用客户</button>
              <span class="ps-bar-hint">
                套用会把方案价<b>写进这些客户的专属价</b>，之后开单就按这个价。改方案不会自动影响已套用的客户 —— 要再点一次「套用客户」。
              </span>
            </div>
            <div v-if="!detail.customers.length" class="ps-empty-b">
              <p>还没有客户套用这个方案。</p>
              <p class="ps-empty-hint">点「套用客户」勾选客户；确认前会先给你看「新增几行 / 覆盖几行」。</p>
            </div>
            <div v-else class="table-wrap">
              <table class="tbl">
                <thead>
                  <tr><th>客户</th><th>片区</th><th class="num">套用时商品数</th><th>套用时间</th><th class="ps-ops-th"></th></tr>
                </thead>
                <tbody>
                  <tr v-for="c in detail.customers" :key="c.customer_id">
                    <td class="ps-name">{{ c.customer_name || ('#' + c.customer_id) }}<span v-if="c.customer_code" class="ps-sub">{{ c.customer_code }}</span></td>
                    <td class="ps-sub">{{ c.region || '—' }}</td>
                    <td class="num">{{ c.item_count || 0 }}</td>
                    <td class="ps-sub">{{ c.applied_at || '—' }}</td>
                    <td class="ps-ops">
                      <button class="ps-mini" :disabled="!canUpdate" @click="unbind(c)">解除登记</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="ps-note">
              「解除登记」只把这层关系去掉，<b>不会把客户价改回去</b> —— 价已经写进客户专属价成为事实。
              要回退价格，<GoLink to="/archive/prices">去「渠道与价格」的客户专属价逐条改</GoLink>，或另建一个方案重新套用。
            </p>
          </template>
        </template>
      </section>
    </div>

    <!-- ── 新建方案 ─────────────────────────────────────────────── -->
    <Modal :show="newOn" :width="520" title="新建价格方案" @close="newOn = false">
      <div class="ps-form">
        <label class="ps-f">
          <span>方案名称<span class="ps-req">必填</span></span>
          <input v-model="nf.name" class="input" maxlength="30" placeholder="如 KA 价盘 / 二批价盘" @keyup.enter="doCreate">
        </label>
        <label class="ps-f">
          <span>说明<span class="ps-fhint">可空</span></span>
          <input v-model="nf.description" class="input" maxlength="120" placeholder="如 毛利 12%，只给二批">
        </label>
        <p class="ps-form-hint">建好后进入明细页，可「从客户 / 档案价抄一份」再改价，不用从零填。</p>
        <div v-if="formErr" class="ps-err">{{ formErr }}</div>
        <div class="ps-form-ops">
          <button class="btn btn-ghost btn-sm" @click="newOn = false">取消</button>
          <button class="btn btn-primary btn-sm" :disabled="saving || !nf.name.trim()" @click="doCreate">
            {{ saving ? '创建中…' : '创建' }}
          </button>
        </div>
      </div>
    </Modal>

    <!-- ── 抄底稿（从客户 / 档案价）────────────────────────────────── -->
    <Modal :show="seedOn" :width="560" title="抄一份底稿" @close="seedOn = false">
      <div class="ps-form">
        <p class="ps-tip">
          <b>会把当前方案的明细整个替换掉</b>（不是追加）。已经填过的价会丢，请确认这是新方案。
        </p>
        <label class="ps-f">
          <span>从一个已有专属价的客户复制</span>
          <select v-model="seedCustomer" class="input">
            <option value="0">（不复制客户价）</option>
            <option v-for="c in seedCands" :key="c.id" :value="c.id">{{ c.name }}<template v-if="c.code">（{{ c.code }}）</template></option>
          </select>
        </label>
        <p class="ps-form-hint">
          选了客户 ⇒ 复制他的专属价（含三档）；不选 ⇒ 按<b>商品档案售价</b>生成（只包含售价大于 0 的商品）。
        </p>
        <div class="ps-form-ops">
          <button class="btn btn-ghost btn-sm" @click="seedOn = false">取消</button>
          <button class="btn btn-primary btn-sm" :disabled="seeding" @click="doSeed">
            {{ seeding ? '复制中…' : (seedCustomer ? '复制这个客户的价' : '按档案售价生成') }}
          </button>
        </div>
      </div>
    </Modal>

    <!-- ── 套用客户 ─────────────────────────────────────────────── -->
    <Modal :show="applyOn" :width="900" title="套用客户" @close="applyOn = false">
      <div class="ap">
        <p class="ps-tip">
          勾选客户 → <b>先点「预览影响」</b>看会新增几行、覆盖几行 → 再确认套用。
          套用后这些客户的开单价格就按本方案（明细 {{ rows.length }} 个商品）。
        </p>
        <div class="ap-bar">
          <input v-model="apKw" class="input" placeholder="搜客户名 / 编码" @keyup.enter="loadCands">
          <button class="btn btn-ghost btn-sm" @click="loadCands">搜索</button>
          <span class="ap-count">已选 <b>{{ apSel.length }}</b> / 当前 {{ apCands.length }}</span>
          <button class="btn btn-ghost btn-sm" @click="selectAllVisible">全选当前结果</button>
          <button class="btn btn-ghost btn-sm" @click="apSel = []">清空</button>
        </div>
        <div class="ap-list">
          <label v-for="c in apCands" :key="c.id" class="ap-ck" :class="{ 'is-bound': c.applied }">
            <input type="checkbox" :value="c.id" v-model="apSel">
            <span class="ap-nm">{{ c.name }}</span>
            <span class="ap-sub" v-if="c.code">{{ c.code }}</span>
            <span class="ap-sub" v-if="c.region">{{ c.region }}</span>
            <span v-if="c.applied" class="ps-tag on">已套用过</span>
          </label>
          <p v-if="!apCands.length" class="ps-empty-hint">没有匹配的客户。</p>
        </div>

        <div v-if="apPreview" class="ap-prev">
          <b>影响预览</b>：{{ apPreview.totals.customers }} 个客户 × {{ apPreview.totals.products }} 个商品 ⇒
          共写 <b>{{ apPreview.totals.rows }}</b> 行，
          <span class="ap-new">新增 {{ apPreview.totals.new_rows }}</span> /
          <span class="ap-chg">覆盖 {{ apPreview.totals.changed_rows }}</span> /
          <span class="ap-same">不变 {{ apPreview.totals.same_rows }}</span>
          <div class="ap-prev-list">
            <span v-for="b in apPreview.by_customer.slice(0, 12)" :key="b.customer_id" class="ap-prev-i">
              {{ b.customer_name }}：新增 {{ b.new_rows }} / 覆盖 {{ b.changed_rows }}
            </span>
            <span v-if="apPreview.by_customer.length > 12" class="ap-prev-i">
              …另 {{ apPreview.by_customer.length - 12 }} 个客户
            </span>
          </div>
        </div>

        <div class="ps-form-ops">
          <button class="btn btn-ghost btn-sm" @click="applyOn = false">取消</button>
          <button class="btn btn-ghost btn-sm" :disabled="!apSel.length || previewing" @click="doPreview">
            {{ previewing ? '计算中…' : '预览影响' }}
          </button>
          <button class="btn btn-primary btn-sm" :disabled="!apSel.length || applying" @click="doApply">
            {{ applying ? '套用中…' : ('确认套用（' + apSel.length + ' 个客户）') }}
          </button>
        </div>
      </div>
    </Modal>
  </div>
</template>

<script setup>
/* 价格方案（T2，2026-11-22）
   ==========================================================================
   老板拍板的两条（改之前先读）：
   ① **方案是批量维护工具，不是第二套取价真相。**「套用」把方案价写进
      `customer_prices`；开单取价链只认那张表（`db/queries/product_pricing.py`）。
      ⇒ 改方案不影响已套用客户，必须重新套用。这是刻意选择：调价要看见影响面。
   ② **客户专属价优先于上次成交价**（开单取价第 0 档）。

   🔴 为什么明细要「三档留空 = 自动」：`customer_prices` 一行有 小/中/大 三档，
      某档写 0 等于把老板手工抹的零抹掉。故留空 ⇒ 后端按换算比自动算后落库
      （见 `db/queries/price_schemes.py::save_price_scheme_items`），
      这样套用时不会出现「填了小档、中档还是客户旧价」的半残状态。

   🔴 为什么必须有「抄一份」：生产 65 个商品有价，从空表手填 65 行没人会用第二次。
      两个底稿口：某客户的现有专属价（最真实）、商品档案售价（没客户价时兜底）。

   权限走 `sales`（本页三个接口都归 `sales`，见 server.py `_PATH_MODULE_MAP`；
   显示层不是边界，后端还会再判一次）。
   ========================================================================== */
import { ref, computed, onMounted } from 'vue'
import Modal from '../components/Modal.vue'
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
/* v766 指路文案契约：跨页指路必须**可点**（GoLink），只写「请去某页」算死文案。
   🔴 必须显式 import —— 项目没开 unplugin-vue-components，漏 import 会静默不渲染。 */
import GoLink from '../components/GoLink.vue'
import { api } from '../api/client'
import { toast, canDo, confirm } from '../store'

const canCreate = computed(() => canDo('sales', 'create'))
const canUpdate = computed(() => canDo('sales', 'update'))

const loading = ref(false)
const detailLoading = ref(false)
/* 🔴 拉**全部**再在前端过滤，不按开关重新请求：
   否则每勾一次多一次往返，而且切换瞬间列表会闪空一次（观感像"方案丢了"）。 */
const allSchemes = ref([])
const showInactive = ref(false)
const curId = ref(0)
const detail = ref(null)
const tab = ref('items')

/* 列表只显示启用中的（默认）—— 生产有 3 行历史遗留的"毛利率档"种子（标准售价/促销价/
   VIP专属价，明细为空、无任何消费方），默认展示会让老板以为系统预置了三个空方案。 */
const schemes = computed(() => showInactive.value
  ? allSchemes.value
  : allSchemes.value.filter(s => s.is_active))
const inactiveCount = computed(() => allSchemes.value.filter(s => !s.is_active).length)

const head = ref({ name: '', description: '', valid_from: '', valid_to: '', is_active: 1 })
const rows = ref([])
const dirty = ref(false)
const savingHead = ref(false)
const savingItems = ref(false)

const products = ref([])
const addKw = ref('')
const addPick = ref('')

/* 新建 */
const newOn = ref(false)
const nf = ref({ name: '', description: '' })
const formErr = ref('')
const saving = ref(false)

/* 抄底稿 */
const seedOn = ref(false)
const seedCustomer = ref(0)
const seedCands = ref([])
const seeding = ref(false)

/* 套用 */
const applyOn = ref(false)
const apKw = ref('')
const apCands = ref([])
const apSel = ref([])
const apPreview = ref(null)
const previewing = ref(false)
const applying = ref(false)

function money (n) {
  const v = Number(n || 0)
  return '¥' + v.toFixed(2)
}
function autoMed (r) {
  const mr = Number(r.medium_ratio || 0)
  const p = Number(r.price || 0)
  return (mr > 1 && p > 0) ? '自动 ' + money(p * mr) : '—'
}
function autoLrg (r) {
  const lr = Number(r.large_ratio || 0)
  const p = Number(r.price || 0)
  return (lr > 1 && p > 0) ? '自动 ' + money(p * lr) : '—'
}

async function reload () {
  loading.value = true
  try {
    const d = await api('/api/price-schemes?include_inactive=1')
    allSchemes.value = Array.isArray(d.items) ? d.items : []
    if (!schemes.value.some(s => s.id === curId.value)) {
      curId.value = schemes.value.length ? schemes.value[0].id : 0
    }
    if (curId.value) await loadDetail(curId.value)
    else { detail.value = null; rows.value = [] }
  } catch (e) {
    toast('价格方案没取到：' + (e.message || e))
  } finally {
    loading.value = false
  }
}

async function loadDetail (sid) {
  detailLoading.value = true
  try {
    const d = await api('/api/price-schemes/' + sid)
    detail.value = d
    head.value = {
      name: d.scheme.name || '', description: d.scheme.description || '',
      valid_from: d.scheme.valid_from || '', valid_to: d.scheme.valid_to || '',
      is_active: d.scheme.is_active == null ? 1 : d.scheme.is_active
    }
    rows.value = (d.items || []).map(it => ({
      product_id: it.product_id,
      product_name: it.product_name || ('#' + it.product_id),
      barcode: it.barcode || '', spec: it.spec || '', base_unit: it.base_unit || '',
      medium_ratio: it.medium_ratio || 0, large_ratio: it.large_ratio || 0,
      sale_price: it.sale_price || 0,
      price: it.price ? String(it.price) : '',
      medium_unit_price: it.medium_unit_price ? String(it.medium_unit_price) : '',
      large_unit_price: it.large_unit_price ? String(it.large_unit_price) : ''
    }))
    dirty.value = false
  } catch (e) {
    toast('方案明细没取到：' + (e.message || e))
    detail.value = null; rows.value = []
  } finally {
    detailLoading.value = false
  }
}

function selectScheme (sid) {
  if (sid === curId.value) return
  if (dirty.value && !confirm('当前方案的明细还有未保存的改动，切过去会丢。继续？')) return
  curId.value = sid
  tab.value = 'items'
  loadDetail(sid)
}

/* ── 方案头 ─────────────────────────────────────────────── */
async function saveHead () {
  if (!head.value.name.trim()) { toast('方案名称不能为空'); return }
  savingHead.value = true
  try {
    await api('/api/price-schemes/' + curId.value, {
      method: 'PUT',
      body: {
        name: head.value.name.trim(), description: head.value.description,
        valid_from: head.value.valid_from, valid_to: head.value.valid_to
      }
    })
    toast('方案信息已保存')
    await reload()
  } catch (e) {
    toast('保存失败：' + (e.message || e))
  } finally {
    savingHead.value = false
  }
}

async function toggleActive () {
  const off = !!head.value.is_active
  const msg = off
    ? '停用后这个方案不再出现在启用列表里，明细与套用关系都保留。已下发的客户价不会被改回去。确定停用？'
    : '恢复启用这个方案？'
  if (!confirm(msg)) return
  try {
    await api('/api/price-schemes/' + curId.value + '/active', {
      method: 'POST', body: { is_active: off ? 0 : 1 }
    })
    toast(off ? '已停用' : '已恢复启用')
    await reload()
  } catch (e) {
    toast('操作失败：' + (e.message || e))
  }
}

function openNew () {
  nf.value = { name: '', description: '' }
  formErr.value = ''
  newOn.value = true
}

async function doCreate () {
  if (!nf.value.name.trim()) return
  saving.value = true
  formErr.value = ''
  try {
    const r = await api('/api/price-schemes', {
      method: 'POST',
      body: { name: nf.value.name.trim(), description: nf.value.description }
    })
    newOn.value = false
    curId.value = r.id
    await reload()
    openSeed()          // 建完直接引导抄底稿 —— 空表手填 65 行没人会用第二次
  } catch (e) {
    formErr.value = e.message || String(e)
  } finally {
    saving.value = false
  }
}

/* ── 明细 ───────────────────────────────────────────────── */
async function saveItems () {
  savingItems.value = true
  try {
    const items = rows.value
      .map(r => ({
        product_id: r.product_id,
        price: Number(r.price || 0),
        medium_unit_price: r.medium_unit_price === '' ? 0 : Number(r.medium_unit_price),
        large_unit_price: r.large_unit_price === '' ? 0 : Number(r.large_unit_price)
      }))
      .filter(x => x.price > 0)
    await api('/api/price-schemes/' + curId.value + '/items', { method: 'PUT', body: { items } })
    toast('明细已保存（' + items.length + ' 个商品）')
    await loadDetail(curId.value)
    const s = allSchemes.value.find(x => x.id === curId.value)
    if (s) s.item_count = items.length
  } catch (e) {
    toast('保存失败：' + (e.message || e))
  } finally {
    savingItems.value = false
  }
}

function dropRow (r) {
  rows.value = rows.value.filter(x => x.product_id !== r.product_id)
  dirty.value = true
}

const addCandidates = computed(() => {
  const have = new Set(rows.value.map(r => Number(r.product_id)))
  const kw = addKw.value.trim().toLowerCase()
  return products.value
    .filter(p => !have.has(Number(p.id)))
    .filter(p => !kw || String(p.name || '').toLowerCase().includes(kw)
      || String(p.barcode || '').includes(kw))
    .slice(0, 80)
})

function addRow () {
  const pid = Number(addPick.value || 0)
  addPick.value = ''
  if (!pid) return
  const p = products.value.find(x => Number(x.id) === pid)
  if (!p) return
  rows.value.push({
    product_id: pid, product_name: p.name, barcode: p.barcode || '',
    spec: p.spec || '', base_unit: p.unit || '',
    medium_ratio: p.medium_ratio || 0, large_ratio: p.large_ratio || 0,
    sale_price: p.sale_price || 0,
    price: p.sale_price ? String(p.sale_price) : '',
    medium_unit_price: '', large_unit_price: ''
  })
  dirty.value = true
}

/* ── 抄底稿 ─────────────────────────────────────────────── */
async function openSeed () {
  seedCustomer.value = 0
  seedOn.value = true
  try {
    const d = await api('/api/price-schemes/' + curId.value + '/candidates?limit=500')
    seedCands.value = Array.isArray(d.items) ? d.items : []
  } catch (e) {
    seedCands.value = []
  }
}

async function doSeed () {
  seeding.value = true
  try {
    const r = await api('/api/price-schemes/' + curId.value + '/seed', {
      method: 'POST',
      body: { from_customer_id: Number(seedCustomer.value) || 0 }
    })
    seedOn.value = false
    toast('已抄入 ' + (r.copied || 0) + ' 个商品价，接下来逐行改价并保存')
    await loadDetail(curId.value)
    const s = allSchemes.value.find(x => x.id === curId.value)
    if (s) s.item_count = r.copied || 0
  } catch (e) {
    toast('复制失败：' + (e.message || e))
  } finally {
    seeding.value = false
  }
}

/* ── 套用 ───────────────────────────────────────────────── */
async function openApply () {
  apKw.value = ''
  apSel.value = []
  apPreview.value = null
  applyOn.value = true
  await loadCands()
}

async function loadCands () {
  try {
    const d = await api('/api/price-schemes/' + curId.value + '/candidates?limit=500'
      + '&keyword=' + encodeURIComponent(apKw.value.trim()))
    apCands.value = Array.isArray(d.items) ? d.items : []
  } catch (e) {
    apCands.value = []
    toast('客户列表没取到：' + (e.message || e))
  }
}

function selectAllVisible () {
  const s = new Set(apSel.value)
  for (const c of apCands.value) s.add(c.id)
  apSel.value = Array.from(s)
}

async function doPreview () {
  previewing.value = true
  try {
    apPreview.value = await api('/api/price-schemes/' + curId.value + '/preview', {
      method: 'POST', body: { customer_ids: apSel.value }
    })
  } catch (e) {
    apPreview.value = null
    toast('预览失败：' + (e.message || e))
  } finally {
    previewing.value = false
  }
}

async function doApply () {
  /* 没预览也能提交，但明确提示一句 —— 老板要养成"先看影响面再动手"的习惯 */
  if (!apPreview.value && !confirm('还没预览影响。直接套用会立刻改写这些客户的专属价。继续？')) return
  applying.value = true
  try {
    const r = await api('/api/price-schemes/' + curId.value + '/apply', {
      method: 'POST', body: { customer_ids: apSel.value }
    })
    toast('已套用：写 ' + (r.written || 0) + ' 行（新增 ' + r.totals.new_rows
      + ' / 覆盖 ' + r.totals.changed_rows + '），' + r.totals.customers + ' 个客户')
    applyOn.value = false
    await reload()
    tab.value = 'customers'
  } catch (e) {
    toast('套用失败：' + (e.message || e))
  } finally {
    applying.value = false
  }
}

async function unbind (c) {
  if (!confirm('解除「' + (c.customer_name || c.customer_id) + '」与本方案的套用登记？客户价不会被改回。')) return
  try {
    await api('/api/price-schemes/' + curId.value + '/customers/' + c.customer_id, { method: 'DELETE' })
    toast('已解除登记')
    await loadDetail(curId.value)
    const s = allSchemes.value.find(x => x.id === curId.value)
    if (s) s.customer_count = detail.value ? detail.value.customers.length : s.customer_count
  } catch (e) {
    toast('解除失败：' + (e.message || e))
  }
}

onMounted(async () => {
  await reload()
  try {
    const d = await api('/api/products/grid')
    products.value = Array.isArray(d.items) ? d.items : []
  } catch (e) {
    products.value = []      // 加商品的选择器不可用，但已有关联的商品照常显示
  }
})
</script>

<style scoped>
.ps-hd-act { display: flex; gap: var(--sp-2); align-items: center }
.ps-wrap { display: grid; grid-template-columns: 264px 1fr; gap: var(--sp-3); align-items: start }
@media (max-width: 1100px) { .ps-wrap { grid-template-columns: 1fr } }

/* 左列 */
.ps-list { padding: var(--sp-2); display: flex; flex-direction: column; gap: var(--sp-h2) }
.ps-list-hd {
  display: flex; align-items: center; justify-content: space-between;
  font-size: var(--fs-sm); color: var(--t3); padding: var(--sp-1) var(--sp-2) var(--sp-2);
}
.ps-ck { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); cursor: pointer }
.ps-item {
  display: block; width: 100%; text-align: left; padding: var(--sp-2) var(--sp-2);
  border: 1px solid transparent; border-radius: var(--radius-xs); background: none;
  cursor: pointer; color: var(--t1);
}
.ps-item:hover { background: var(--bg-subtle) }
.ps-item.is-on { background: var(--bg-subtle); border-color: var(--border-strong) }
.ps-item.is-off { opacity: .55 }
.ps-item b { display: block; font-size: var(--fs-base); font-weight: 600 }
.ps-item-meta { display: block; font-size: var(--fs-xs); color: var(--t3); margin-top: var(--sp-h2) }
.ps-tag { display: inline-block; font-size: var(--fs-xs); padding: 0 var(--sp-h6); border-radius: var(--radius-2xs); margin-top: var(--sp-h2) }
.ps-tag.off { background: var(--bg-subtle); color: var(--t3); border: 1px solid var(--border-subtle) }
.ps-tag.on { background: var(--brand-2); color: var(--brand-8); }

/* 右列 */
.ps-main { padding: var(--sp-3) }
.ps-scheme-hd { display: flex; gap: var(--sp-3); align-items: flex-end; flex-wrap: wrap }
.ps-scheme-f { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 180px }
.ps-scheme-f > span { font-size: var(--fs-sm); color: var(--t3) }
.ps-fhint { margin-left: var(--sp-h6); font-size: var(--fs-xs); color: var(--t3); font-weight: 400 }
.ps-dates { display: flex; align-items: center; gap: var(--sp-h6) }
.ps-dates .input { width: 148px }
.ps-dates em { font-style: normal; font-size: var(--fs-sm); color: var(--t3) }
.ps-scheme-ops { display: flex; gap: var(--sp-h6); margin-left: auto }
.ps-desc { margin-top: var(--sp-2) }
.ps-desc .input { width: 100% }

.ps-tabs { display: flex; gap: var(--sp-h6); border-bottom: 1px solid var(--border-subtle); margin: var(--sp-3) 0 var(--sp-2) }
.ps-tab {
  background: none; border: none; padding: var(--sp-h6) var(--sp-h2); cursor: pointer;
  font-size: var(--fs-base); color: var(--t3); border-bottom: 2px solid transparent; margin-bottom: -1px;
}
.ps-tab.on { color: var(--t1); font-weight: 600; border-bottom-color: var(--brand) }

.ps-bar { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); flex-wrap: wrap }
.ps-bar-sp { flex: 1 }
.ps-bar-hint { font-size: var(--fs-xs); color: var(--t3) }
.ps-note { font-size: var(--fs-xs); color: var(--t3); margin: var(--sp-2) 0 0; line-height: var(--lh-loose);}

.ps-tbl td { vertical-align: middle }
.ps-name { font-weight: 600 }
.ps-sub { color: var(--t3); font-size: var(--fs-xs); display: block }
.ps-in { width: 92px; text-align: right }
.ps-u { display: block; font-size: var(--fs-xs); color: var(--t3); text-align: right; margin-top: var(--sp-h2) }
.ps-ops-th { width: 64px }
.ps-ops { text-align: right; white-space: nowrap }
.ps-mini {
  background: none; border: none; cursor: pointer; font-size: var(--fs-sm);
  color: var(--t2); padding: var(--sp-h2) var(--sp-1); border-radius: var(--radius-2xs);
}
.ps-mini:hover { background: var(--bg-subtle) }
.ps-mini-danger { color: var(--danger) }
.ps-mini:disabled { opacity: .45; cursor: not-allowed }
.ps-add { display: flex; gap: var(--sp-2); margin-top: var(--sp-3) }
.ps-add .input:first-child { width: 200px }

.ps-empty, .ps-empty-b { padding: var(--sp-4); text-align: center; color: var(--t2) }
.ps-empty-hint { font-size: var(--fs-sm); color: var(--t3); line-height: var(--lh-loose); max-width: 620px; margin: var(--sp-h6) auto 0 }
.ps-empty-b .btn { margin-top: var(--sp-2) }

/* 表单 / 弹窗 */
.ps-form { display: flex; flex-direction: column; gap: var(--sp-2) }
.ps-f { display: flex; flex-direction: column; gap: var(--sp-1) }
.ps-f > span { font-size: var(--fs-sm); color: var(--t3) }
.ps-req { margin-left: var(--sp-h6); font-size: var(--fs-xs); color: var(--danger) }
.ps-form-hint { font-size: var(--fs-xs); color: var(--t3); line-height: var(--lh-loose); margin: 0 }
.ps-tip { font-size: var(--fs-sm); line-height: var(--lh-loose); color: var(--t1); background: var(--bg-subtle); padding: var(--sp-2); border-radius: var(--radius-xs); margin: 0 0 var(--sp-2) }
.ps-err { font-size: var(--fs-sm); color: var(--danger) }
.ps-form-ops { display: flex; justify-content: flex-end; gap: var(--sp-2); margin-top: var(--sp-2) }

/* 套用客户弹窗 */
.ap { display: flex; flex-direction: column; gap: var(--sp-2) }
.ap-bar { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap }
.ap-bar .input { width: 220px }
.ap-count { font-size: var(--fs-sm); color: var(--t3) }
.ap-list {
  max-height: min(46vh, 360px); overflow: auto; border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs); padding: var(--sp-1);
}
.ap-ck { display: flex; align-items: center; gap: var(--sp-h6); padding: var(--sp-h6); border-radius: var(--radius-2xs); cursor: pointer; font-size: var(--fs-base) }
.ap-ck:hover { background: var(--bg-subtle) }
.ap-ck.is-bound { background: color-mix(in srgb, var(--brand) 6%, transparent) }
.ap-nm { font-weight: 500 }
.ap-sub { font-size: var(--fs-xs); color: var(--t3) }
.ap-prev { font-size: var(--fs-sm); line-height: var(--lh-loose); background: var(--bg-subtle); padding: var(--sp-2); border-radius: var(--radius-xs) }
.ap-new { color: var(--brand); font-weight: 600 }
.ap-chg { color: var(--warn); font-weight: 600 }
.ap-same { color: var(--t3) }
.ap-prev-list { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-h10); margin-top: var(--sp-1) }
.ap-prev-i { font-size: var(--fs-xs); color: var(--t2) }
</style>
