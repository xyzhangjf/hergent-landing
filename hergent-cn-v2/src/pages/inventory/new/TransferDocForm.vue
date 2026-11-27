<template>
  <div class="inv-page">
    <div class="page-hd split">
      <div class="isn-hd-t">
        <h1>{{ cfg.title }}</h1>
        <span v-if="cfg.sub" class="page-sub">{{ cfg.sub }}</span>
      </div>
      <div class="isn-acts">
        <button class="btn btn-ghost btn-sm" :disabled="busy" @click="back">返回</button>
      </div>
    </div>

    <!-- ══ 表单头（框式字段，与销售 / 采购建单页**同一个形态**）════════════════════
         🔴 与舟谱「创建调拨订单」的**有意差异**（老板 2026-10-11 口径 +
            `transfer_orders` 表的真实列）：
            · 舟谱有 `*搬运费` —— 我方**没有这一列** ⇒ 不放。放一个填了不落库的
              输入框就是**假入口**（用户填了、保存了、什么也没发生，且零报错）。
            · 舟谱有 `司机` —— 我方**没有这一列**，且调拨是仓到仓的内部移动、
              不由司机决定归属 ⇒ 不放。
            · 舟谱有 `*经办人` —— 我方由**服务端**从登录身份写 `transfer_orders.operator_id`
              （客户端传什么都不采信）⇒ 不放输入框，改为在读数条里如实显示。
            · 舟谱有 `单据日期` —— 我方 `transfer_orders` 只有 `created_at`
              （写库时取当天）⇒ **只读显示今天**，不做可选日期的假输入。
         三格「假输入」全部撤掉是**有意的取舍**：宁可少一格，也不要一格填了没用。 -->
    <div class="isn-hd isn-hd-flat hd-box">
      <div class="isn-f">
        <label class="isn-lb"><span class="isn-req">*</span>调出仓库</label>
        <select aria-label="调出仓库" v-model.number="form.from_warehouse_id" class="input isn-sel">
          <option :value="0" disabled>请选择调出仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id"
                  :disabled="w.id === form.to_warehouse_id">
            {{ w.name }}<template v-if="w.id === form.to_warehouse_id">（已是调入仓）</template>
          </option>
        </select>
      </div>
      <!-- 方向提示：两个下拉之间放一个 `→`，免得看错哪边是调出。
           ⚠️ 不套 `.isn-f`（那是**字段框**，箭头进去会变成"一个装着箭头的空框"）；
              也不用图标 —— 图标库里没有箭头字形，而 `→` 是全站文案规范里允许保留的符号。 -->
      <div class="isn-arrow">→</div>
      <div class="isn-f">
        <label class="isn-lb"><span class="isn-req">*</span>调入仓库</label>
        <select aria-label="调入仓库" v-model.number="form.to_warehouse_id" class="input isn-sel">
          <option :value="0" disabled>请选择调入仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id"
                  :disabled="w.id === form.from_warehouse_id">
            {{ w.name }}<template v-if="w.id === form.from_warehouse_id">（已是调出仓）</template>
          </option>
        </select>
      </div>
      <div class="isn-f">
        <label class="isn-lb">单据日期</label>
        <input aria-label="单据日期" :value="form.order_date" class="input isn-date" readonly
               title="调拨单按保存当天记录，不能选别的日期" />
      </div>
      <div class="isn-f">
        <label class="isn-lb">部门</label>
        <select aria-label="部门" v-model.number="form.department_id" class="input isn-sel">
          <option :value="0">未选</option>
          <option v-for="d in departments" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select>
      </div>
      <div class="isn-f">
        <label class="isn-lb">搬运费（元）</label>
        <input aria-label="搬运费（元）" v-model.number="form.handling_fee" type="number" min="0" step="0.01" class="input isn-num" />
      </div>
      <div class="isn-f isn-f-grow">
        <label class="isn-lb">备注</label>
        <input aria-label="备注" v-model.trim="form.note" maxlength="200" class="input isn-note-in" />
      </div>
    </div>

    <p v-if="cfg.hint" class="isn-hint">{{ cfg.hint }}</p>

    <!-- 读数条：只放**真有的数据**。单据日期那一格是只读的（见表单头注释）。 -->
    <div class="isn-strip">
      <span class="isn-si">
        <span class="isn-sk">调拨方向</span>
        <b>{{ fromWhName }} → {{ toWhName }}</b>
      </span>
      <span class="isn-si">
        <span class="isn-sk">已录商品</span><b>{{ filledRows.length }} 项</b>
      </span>
      <span class="isn-si">
        <span class="isn-sk">单据日期</span><b>{{ form.order_date || '—' }}</b>
      </span>
    </div>

    <!-- 已保存、还没过账的提示条。**必须显眼**：不提示就是在制造一张找不到的单。 -->
    <div v-if="draft && !done && !submitted" class="isn-at-bar">
      <b>已保存，还没过账</b>
      <span>单号 {{ draft.order_no }} —— 库存**一动没动**，要点右边的「过账」才会真的移库。</span>
      <button class="btn btn-primary btn-sm" :disabled="busy" @click="post">
        <Icon name="check" :size="14" />{{ busy ? '处理中…' : '过账' }}
      </button>
    </div>

    <!-- v997（P3）：已提交审核。**必须与「已过账」分开说** ——
         这里库存一动没动，货还在调出仓；写错一句就会让人以为货已经调过去了。 -->
    <div v-if="submitted && !done" class="isn-at-bar">
      <b>已提交审核</b>
      <span>单号 {{ draft.order_no }} —— 等审批人通过后才能过账，<b>库存一动没动</b>。</span>
      <button class="btn btn-ghost btn-sm" @click="back">去列表看进度</button>
    </div>

    <div v-if="done" class="isn-at-bar ok">
      <b>已过账</b>
      <span>调拨单 {{ draft.order_no }} 的货已经移过去了（调出仓减少、调入仓增加）。</span>
      <button class="btn btn-ghost btn-sm" @click="resetAll">再开一张</button>
    </div>

    <div class="isn-body">
      <div class="isn-bar">
        <b>{{ cfg.tblTitle }}</b>
        <span class="isn-cnt">{{ filledRows.length }} 项</span>
      </div>

      <p v-if="cfg.tip" class="isn-tip">
        <Icon name="lightbulb" :size="14" />
        <span>{{ cfg.tip }}</span>
      </p>

      <div v-if="!items.length" class="state-empty">还没有明细，点击任意行末尾的 + 按钮添加一行。</div>

      <div v-else class="table-wrap freeze-list">
        <table class="tbl isn-tbl" @keydown="onGridKey">
          <thead>
            <tr>
              <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th>
              <th class="isn-c-prod" :style="wStyle('prod')"><span class="isn-req">*</span>商品<ColResizeHandle col="prod" :start="startResize" :reset="resetColW" /></th>
              <th class="num isn-c-qty" :style="wStyle('qty')"><span class="isn-req">*</span>数量<ColResizeHandle col="qty" :start="startResize" :reset="resetColW" /></th>
              <th class="isn-c-unit" v-if="isVisible('unit')" :style="wStyle('unit')">单位<ColResizeHandle col="unit" :start="startResize" :reset="resetColW" /></th>
              <th class="isn-c-op">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in items" :key="row.uid" :data-uid="row.uid">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td class="isn-c-prod">
                <ProductCombo :row="row" :products="products" @pick="onPick" />
              </td>
              <td data-col="qty">
                <input v-model="row.quantity" class="input isn-in num" inputmode="decimal" placeholder="0"
                       :aria-label="`第${i + 1}行 数量`" />
              </td>
              <td v-if="isVisible('unit')" class="isn-c-unit">
                <!-- v683：单位改成**下拉**（可选项 = 该商品档案里配的可用单位）。
                     🔴 不用 `v-model` + `@change`：v-model 会在 change 派发**前**改掉
                        row.unit，于是"切成哪一档"这个事实在事件里已经丢了
                        （采购页 `_prevUnit` 快照就是为了绕开同一个坑）。
                        用 `:value` + 事件取值，语义干净。 -->
                <select v-if="unitOptionsOf(row).length" class="input isn-in isn-unit-sel"
                        :value="row.unit" :title="unitCellTitle(row)"
                        @change="onUnitChange(row, $event)">
                  <option v-for="o in unitOptionsOf(row)" :key="o.key" :value="o.name">{{ o.name }}</option>
                </select>
                <span v-else-if="row.unit" class="isn-unit">{{ row.unit }}</span>
                <span v-else class="isn-unit none"></span>
                <div v-if="row.convText" class="isn-conv">{{ row.convText }}</div>
              </td>
              <td class="isn-c-op">
                <button class="btn-row-ic" title="在下面插入一行" :disabled="busy" @click="insertAfter(i)">
                  <Icon name="plus" :size="14" />
                </button>
                <button class="btn-row-ic danger" title="删除这一行" :disabled="busy" @click="removeRow(i)">
                  <Icon name="trash" :size="14" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ColMenuPanel ref="panel" :col-list="DOC_COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />
    </div>

    <div class="isn-bottom">
      <!-- 🔴 这里**不做**跨商品的数量合计：不同商品的小单位不同（袋 / 瓶 / 盒），
           加起来是一个没有意义的数字（同一个坑在销售退货的可退量注释里写过）。
           舟谱底栏显示「合计」—— 我方改成「已录商品 N 项」，宁少一个数字也不编一个。 -->
      <span class="isn-total">已录商品 <b>{{ filledRows.length }}</b> 项</span>
      <!-- v997（P3）：快捷键提示（与采购建单页同一位置、同一写法）。
           🔴 是真快捷键，不是装饰 —— 见脚本层 `onHotkey`。
           只在**初始表单**状态显示：已存/已交/已过账之后 Ctrl+S 会被忽略，
           继续挂着提示会让人以为还能按。 -->
      <span v-if="!draft && !done && !submitted" class="isn-kbd-hint">
        <kbd>Ctrl</kbd>+<kbd>S</kbd> 存草稿<em>·</em><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 保存并过账
      </span>
      <div class="isn-save">
        <template v-if="draft && !done && !submitted">
          <button class="btn btn-ghost btn-sm" @click="resetAll">再开一张</button>
          <button class="btn btn-primary btn-sm" :disabled="busy" @click="post">
            <Icon name="check" :size="14" />{{ busy ? '过账中…' : '过账' }}
          </button>
        </template>
        <!-- v997：两个终态（已过账 / 已提交审核）的后续动作完全一致，合并成一个分支
             —— 差别已经由上方提示条说清，按钮不必再分两套。 -->
        <template v-else-if="done || submitted">
          <button class="btn btn-ghost btn-sm" @click="back">返回</button>
          <button class="btn btn-primary btn-sm" @click="resetAll">再开一张</button>
        </template>
        <template v-else>
          <button class="btn btn-ghost btn-sm" :disabled="busy" @click="saveDraft()">
            {{ busy ? '处理中…' : '仅保存草稿' }}
          </button>
          <!-- v997（P3）：「保存并提交审核」。此前想走审批只能"存草稿 → 回列表 → 再点提交审核"，
               而建单时就知道这单需要别人点头，多跳一次纯属浪费。 -->
          <button class="btn btn-ghost btn-sm" :disabled="busy" @click="saveAndSubmit">
            {{ busy ? '处理中…' : '保存并提交审核' }}
          </button>
          <button class="btn btn-primary btn-sm" :disabled="busy" @click="saveAndPost">
            <Icon name="check" :size="14" />{{ busy ? '处理中…' : '保存并过账' }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
/* 调拨建单内核（v449）—— 一个组件承载**一种**单据：调拨单。
   老板 2026-10-11 口径：**调拨不需要调拨退单**（舟谱也没有这个类型）
   ⇒ 这里只有一种配置；`type` prop 留着是为了和另外两个内核同形，
     将来真要加类型只需在 `docTypes.js` 里加一条配置。

   🔴 为什么调拨**不能**用销售建单内核（虽然拆分前它就是 `?type=transfer`）：
      `sale_orders` 只有**一个** `warehouse_id`，「调出 → 调入」表达不了 ——
      拆分前那个入口建出来的是「一张 `order_type='transfer'` 的销售单，
      只有一个仓库」，名不副实。真正的双仓通道是 `transfer_orders`
      （`from_warehouse_id` / `to_warehouse_id`），走
      `POST /api/psi/transfer-orders`（v449 新端点，归 `inventory` 模块）。

   🔴 **两步动作，不是一个**（这是本页与其它建单页最大的不同）：
      ① 建单 = 只是落一条 `status='draft'` 的调拨单，**库存一动没动**；
      ② 过账 = 逐行「调出仓 −数量 / 调入仓 +数量」，同一笔事务
         （`POST /api/psi/transfer-orders/{id}/complete`）。
      为什么不做成「保存即过账」一步：过账会真动两个仓的库存、且**不可撤销**
      （没有反向单据），必须让操作员明确按第二次。界面上把这两步写成
      「保存并过账」（一次点两下）与「仅保存草稿」（留着稍后过账）两种走法。

   🔴 **已知差距（本轮有意不做，登记在案）**：调拨单**没有列表页** ——
      `transfer_orders` 目前只有列表接口（`GET /api/psi/transfer-orders`），
      没有页面在读它。所以「仅保存草稿」之后离开本页，那张草稿在界面上
      **再也找不回来**（只能从接口过账）。界面已经把这件事说出来（草稿提示条），
      但根治要新建一个调拨单列表页 + 决定「251 张舟谱导入的 `order_type=transfer`
      销售单」与「新建的双仓调拨单」这两套数据怎么同屏（是合并展示还是分区），
      那是产品决策，得老板拍板 ⇒ 不在本轮擅自定。

   反例对照（为什么 `from == to` 要在前端拦一次）：后端也拦（400「调出仓库与
   调入仓库不能是同一个」），前端拦只是为了少一次往返 —— 唯一强制仍在后端。 */
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../../../components/Icon.vue'
import ProductCombo from './ProductCombo.vue'
import ColMenuPanel from '../../../components/ColMenuPanel.vue'
import { useColSettings } from '../../../composables/useColSettings.js'
import { useColResize } from '../../../composables/useColResize.js'
/* v1009（阶段 0-2）：明细表键盘流 —— Enter/↑↓ 同列上下、Tab/←→ 左右。只移焦点，不碰提交。 */
import { useGridKeys, focusRowCell } from '../../../composables/useGridKeys.js'
import ColResizeHandle from '../../../components/ColResizeHandle.vue'
import { psiApi } from '../../../api/psi'
/* v997（P3）：提交审核（走既有审批链端点，不新写一套）。
   与列表页行内「提交审核」同一个端点、同一套服务端判据。 */
import { approvalApi } from '../../../api/approvals'
import { toast } from '../../../store'
import { transferDocConfig, TRANSFER_DOC_TYPES } from './docTypes.js'
import {
  applyPricingToRow, applyUnitChange, createPricingCache, unitOptionsOf, unitCellTitle,
  PRICE_SOURCE_LABEL,
} from './unitPricing.js'
/* v685：refs 拉全量（limit=500 会截断商品，表现为"搜不到商品 / 单位不能选"）。 */
import { REF_LIMIT } from './productPick.js'

const props = defineProps({
  type: { type: String, default: TRANSFER_DOC_TYPES.TRANSFER_ORDER },
})
const router = useRouter()
const cfg = computed(() => transferDocConfig(props.type))

/* 列设置：**新的云端偏好键** `inv-transfer-new`。
   🔴 为什么不复用 `inv-sale-new`：那是另一种单据的列（有单价 / 金额），
      共用一份偏好会让「调拨表显隐」和「销售表显隐」互相顶掉。 */
const DOC_COLS = [
  { key: 'prod', label: '商品', core: true },
  { key: 'qty', label: '数量', core: true },
  { key: 'unit', label: '单位', core: false },
]
const { isVisible, toggleCol, resetCols } = useColSettings('inv-transfer-new', DOC_COLS)
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }
const { wStyle, startResize, resetColW } = useColResize('inv-transfer-new', DOC_COLS)/* v1009（阶段 0-2）：键盘流（挂在 `<table @keydown>` 上，一次绑定覆盖全表）。 */
const { onGridKey } = useGridKeys()

const busy = ref(false)
const warehouses = ref([])
const products = ref([])
const departments = ref([])
/** 已建但未过账的调拨单 `{id, order_no}`；非空 ⇒ 底部动作切成「过账 / 再开一张」。 */
const draft = ref(null)
const done = ref(false)
/* v997：已提交审核（草稿 → pending_approval）。与 `done` 分开：
   `done` = 已过账（货真移了），`submitted` = 只是进了审批链（货一动没动）。
   两者必须区分 —— 混成一个「完成」，用户会以为货已经过去了。 */
const submitted = ref(false)

const form = ref({
  from_warehouse_id: 0, to_warehouse_id: 0, note: '', order_date: '',
  handling_fee: 0, department_id: 0,
})

let _uid = 0
const items = ref([])

function todayISO () {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const filledRows = computed(() => items.value.filter(r => Number(r.product_id) > 0))
const whName = (id) => (warehouses.value.find(w => Number(w.id) === Number(id)) || {}).name || '—'
const fromWhName = computed(() => (form.value.from_warehouse_id ? whName(form.value.from_warehouse_id) : '未选'))
const toWhName = computed(() => (form.value.to_warehouse_id ? whName(form.value.to_warehouse_id) : '未选'))

/** v444 规范 §4.1：建单页明细表的**出厂预设空行数**（三个建单内核必须同值）。 */
const PRESET_ROWS = 15

function blankRow () {
  return {
    uid: ++_uid, product_id: 0, quantity: '', unit: '', unitFromBase: false,
    unitOptions: [], convText: '', baseUnit: '', barcode: '',
    // v683：默认档 / 价格来源 —— 由后端定价下发，前端不算
    defaultUnit: '', priceSource: '',
  }
}
function insertAfter (i) {
  const r = blankRow()
  items.value.splice(i + 1, 0, r)
  scrollRowIntoView(r.uid)
}
function removeRow (i) { items.value.splice(i, 1) }
function scrollRowIntoView (uid) {
  nextTick(() => {
    const el = document.querySelector(`.isn-tbl tbody tr[data-uid="${uid}"]`)
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })
}

/* v683：单位与默认档**全部来自后端定价接口**（`GET /api/psi/product-pricing`）。
   🔴 前端不再自己按 `order_unit` 推默认档：那样四个建单页会各推一套，而"同一商品
      该默认选哪一档"是**同一件事**，必须只有一份实现（后端 `product_pricing.py`）。
   调拨是内部移库 ⇒ `kind='transfer'`，接口不返价格，本页也没有价格列。 */
const pricingCache = createPricingCache(id => psiApi.productPricing(id, 'transfer'))

async function applyProduct (row) {
  const p = products.value.find(x => Number(x.id) === Number(row.product_id))
  if (!p) {
    row.unitOptions = []; row.convText = ''; row.baseUnit = ''; row.barcode = ''
    row.unit = ''; row.unitFromBase = false; row.defaultUnit = ''; row.priceSource = ''
    return
  }
  row.barcode = String(p.barcode || '')
  try {
    const pricing = await pricingCache.get(row.product_id)
    if (pricing) applyPricingToRow(row, pricing)
  } catch (e) {
    /* 定价接口失败 ⇒ 退回商品档案里已有的档位（与改造前同源），并**如实提示**。
       🔴 不静默留空：单位下拉空着，用户会以为这个商品没配单位。 */
    row.unitOptions = Array.isArray(p.unit_options) ? p.unit_options : []
    row.convText = String(p.conv_text || '')
    row.baseUnit = String(p.unit || '')
    if (!row.unit) row.unit = row.baseUnit
    toast('单位没取到，已按商品档案兜底：' + (e && e.message ? e.message : e))
  }
  row.unitFromBase = false
}
function onPick (row) {
  applyProduct(row)
  /* v1009（阶段 0-2）：选完商品光标落到本行「数量」（调拨只录数量，少一次点击）。 */
  nextTick(() => { focusRowCell(row.uid, 'qty') })
}

/** v683 切档：**数量不动，只重算单价**（老板拍板，四页统一）。
    调拨无价格 ⇒ 这里只会改单位名。 */
function onUnitChange (row, ev) {
  const want = String((ev && ev.target && ev.target.value) || '')
  if (!want) return
  applyUnitChange(row, want)
}

function validate () {
  if (!form.value.from_warehouse_id) return '请选择调出仓库'
  if (!form.value.to_warehouse_id) return '请选择调入仓库'
  if (Number(form.value.from_warehouse_id) === Number(form.value.to_warehouse_id)) {
    return '调出仓库与调入仓库不能是同一个'
  }
  if (!filledRows.value.length) return '请至少添加一行调拨明细'
  const rows = filledRows.value
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (!(Number(r.quantity) > 0)) {
      return `第 ${items.value.indexOf(r) + 1} 行：数量要大于 0`
    }
  }
  return ''
}

function buildBody () {
  return {
    from_warehouse_id: Number(form.value.from_warehouse_id),
    to_warehouse_id: Number(form.value.to_warehouse_id),
    note: form.value.note || '',
    handling_fee: Number(form.value.handling_fee || 0),
    department_id: Number(form.value.department_id || 0),
    /* ⚠️ `product_name` 一起带上：后端 `_parse_doc_items` 那一族用它拼错误提示
       （「「蒙牛纯甄」的调拨数量要大于 0」），不带就只能显示「商品 123」。
       `unit_price` **不传** —— 调拨是内部移库，我方明细表没有价格列。
       🔴 v683：`unit` **必须传**。后端据此快照 `base_ratio` / `base_qty`，过账时按
          折小单位量搬货；不传 ⇒ 用户填「2 箱」，库存只搬 2 瓶（过去就是这条路径）。 */
    items: filledRows.value.map(r => ({
      product_id: r.product_id,
      product_name: (products.value.find(p => Number(p.id) === Number(r.product_id)) || {}).name || '',
      quantity: Number(r.quantity),
      unit: r.unit || '',
    })),
  }
}

/** 第一步：落一张草稿调拨单。成功 ⇒ `draft` 就位（**不跳页**，见文件头）。
 *  `silent` = 调用方会接着做下一步（提交审核 / 过账），不要先弹一条「已保存、还没过账」
 *  —— 否则一次点击弹两条互相矛盾的提示（「还没过账」紧接着「已过账」）。
 *  ⚠️ 只能从模板里写 `saveDraft()` 调用，**不能**写 `@click="saveDraft"`：
 *     那样事件对象会当 `silent` 传进来（truthy），保存成功的提示就被吞掉了。
 */
async function saveDraft (silent = false) {
  const bad = validate()
  if (bad) { toast(bad, 'warn'); return false }
  if (busy.value) return false
  busy.value = true
  try {
    const r = await psiApi.createTransfer(buildBody())
    /* 🔴 幂等：`transfer_order_create` **没有**幂等键（`_gen_no("TF")` 每次都是新单号）
       ⇒ 重复点击会落下两张草稿。所以这里**立刻**把按钮切成「过账」，
         并在 `busy` 期间禁用 —— 这是本页唯一的防重手段，不能省。 */
    draft.value = { id: r && (r.id || r.order_id), order_no: (r && r.order_no) || '' }
    if (!silent) {
      toast(`调拨单已保存（${draft.value.order_no || '#' + draft.value.id}），还没过账`, 'success')
    }
    return true
  } catch (e) {
    toast(e.message || '保存失败', 'error')
    return false
  } finally {
    busy.value = false
  }
}

/** v997（P3）：保存并提交审核 —— 落草稿后立刻推进审批链。
 *
 *  🔴 与「保存并过账」是两条不同的路：
 *     · 过账 = draft → completed，**真的移库**；
 *     · 提交审核 = draft → pending_approval，**库存一动没动**，等审批人点头。
 *     把这两条混成一个按钮就是记账级歧义，所以界面上分成两个按钮、两种提示条。
 *  🔴 提交失败**不能**把草稿丢掉：单已经落库了，必须说清「草稿在、但没提交」——
 *     否则用户以为提交成功，实际没有任何人会来审，那张单会烂在草稿里。
 */
async function saveAndSubmit () {
  const ok = await saveDraft(true)     // silent：成功提示由本函数给，避免两条互相矛盾的 toast
  if (!ok) return
  busy.value = true
  try {
    await approvalApi.submit('transfer', draft.value.id)
    submitted.value = true
    toast(`调拨单 ${draft.value.order_no || ''} 已提交审核，等审批人通过后才能过账`, 'success')
  } catch (e) {
    toast(`草稿已保存，但提交审核失败：${e.message || '请到调拨单列表重试'}`, 'error')
  } finally {
    busy.value = false
  }
}

/** 第二步：过账（真的移库）。 */
async function post () {
  if (!draft.value || busy.value) return
  busy.value = true
  try {
    await psiApi.completeTransfer(draft.value.id)
    done.value = true
    toast(`调拨单 ${draft.value.order_no || ''} 已过账，库存已移动`, 'success')
  } catch (e) {
    /* 过账失败后端会给人话（如「调出仓库存不足」）—— 原样显示。
       ⚠️ 失败时 `draft` **保持不变**：那张草稿还在、还能改完库存再试一次
          （后端过账走同一笔事务，失败即整体回滚，**不会**留下半截调拨）。 */
    toast(e.message || '过账失败', 'error')
  } finally {
    busy.value = false
  }
}

async function saveAndPost () {
  /* v997：`silent` —— 否则一次点击先弹「已保存、还没过账」再弹「已过账」。 */
  const ok = await saveDraft(true)
  if (ok) await post()
}

/* v997（P3）：真快捷键（复刻舟谱底栏那行提示，与采购建单页同一套语义）。
   Ctrl/Cmd+S = 仅保存草稿；Ctrl/Cmd+Enter = 保存并过账。
   🔴 三个前置闸门缺一不可：
      ① `busy` —— 正在提交时再按一次 = 重复建单（建单没有幂等键，会落两张草稿）；
      ② `done || submitted` —— 已经过账/已交审之后按 Ctrl+Enter 会去动一张不该再动的单；
      ③ `draft` —— 已存过草稿时按 Ctrl+S 会**再建一张**（`saveDraft` 不认已有的 draft）。
   ⚠️ 不拦输入法 / 输入框：在备注框里按 Ctrl+Enter 就是要保存，这是用户本意。 */
function onHotkey (e) {
  if (!(e.ctrlKey || e.metaKey)) return
  if (busy.value || done.value || submitted.value || draft.value) return
  const k = String(e.key || '').toLowerCase()
  if (k === 's') {
    e.preventDefault()
    saveDraft()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    saveAndPost()
  }
}
onMounted(() => window.addEventListener('keydown', onHotkey))
onBeforeUnmount(() => window.removeEventListener('keydown', onHotkey))

function resetAll () {
  draft.value = null
  done.value = false
  submitted.value = false        // v997：不清 ⇒ 再开一张时还挂着「已提交审核」提示条
  form.value = {
    /* 调出 / 调入仓**保留**（连开几张多半同一对仓），备注清空。 */
    from_warehouse_id: form.value.from_warehouse_id || 0,
    to_warehouse_id: form.value.to_warehouse_id || 0,
    note: '',
    order_date: todayISO(),
    handling_fee: 0,
    department_id: 0,
  }
  items.value = []
  for (let i = 0; i < PRESET_ROWS; i++) items.value.push(blankRow())
}

function back () {
  /* v997 修两处过时：
     ① 原注释/toast 写「调拨单列表页还没做、离开后找不回来」—— 那是 v449 的事实。
        v478 起 `/inventory/transfer` 列表页就在了，草稿 / 待审 / 已过账都能看到，
        点单号还能进详情。再这么提示，老板会以为单子会丢。
     ② 原跳转硬拼 `{type:'transfer', kind:'order'}` —— 调拨建单配置里**没有** `listQuery`，
        那串 query 是从销售建单配置照搬的残留（列表页对它无感，只在 URL 上留脏参数）。
        改成「配置有就带上、没有就不带」。 */
  const q = cfg.value.listQuery
  router.push(q ? { path: cfg.value.listPath, query: q } : { path: cfg.value.listPath })
}

async function loadRefs () {
  try {
    const d = await psiApi.refs('warehouses,products,departments', '', REF_LIMIT)
    warehouses.value = d.warehouses || []
    products.value = d.products || []
    departments.value = Array.isArray(d.departments) ? d.departments : []
    const defs = warehouses.value.filter(w => w.is_default)
    const pick = (defs.length ? defs : warehouses.value).slice().sort((a, b) => a.id - b.id)[0]
    if (pick) form.value.from_warehouse_id = pick.id
  } catch (e) {
    toast(e.message || '基础资料读取失败', 'error')
  }
}

onMounted(() => { resetAll(); loadRefs() })
</script>

<style scoped>
/* 🔴 本样式块与 `SaleDocForm.vue` 的 `.isn-*` 块**逐字节相同**（抽取自 v448 的
   `InvSaleNew.vue`）—— 目的是让调拨页与销售 / 采购建单页在字号 / 行高 / 内距 /
   控件宽高上**共用同一份数值**（《进销存建单页开发规范》§R 的视觉基准）。
   ⚠️ 为什么是**复制**而不是抽成一个共享 css 文件：`<style scoped>` 编译后会给每条
      规则加上 `[data-v-xxx]`（特异性 0,2,0）；抽成全局文件后掉回 (0,1,0)
      ⇒ 会被其它全局规则盖住 —— §R 的基准会**静默漂移**，而且只在某些页面看得出来。
      复制能保证特异性一模一样。
   ⚠️ 代价：改 §R 基准时要同时改两份（或更多）。**改之前先 grep 一遍 `.isn-`**，
      确认还有哪些文件带着这一块。
   本文件**额外**加的是末尾那几条（`.isn-arrow` 方向符号 + `.isn-at-bar` 草稿提示条
   —— 后者销售页不需要，因为销售刚建出来的单在列表里找得到）。 */
/* 🔴 竖排 + 底部条两件套：目的是让底部动作条在**内容不足一屏时也钉在视口底部**
   （对齐舟谱：合计与保存在最底一行），内容超一屏时由页内滚动区接管。
   高度链 = InventoryShell 的 `.page{display:flex;flex-direction:column;min-height:100%}`
   ＋ 本页的 `.inv-page`；两处必须**成对**存在，只改一边就会退回原状
   （v403 实测：中间层高度 auto ⇒ 百分比链断开、动作条紧贴明细表）。
   ⚠️ 若 `InventoryShell` 的容器契约改了（`.page` 不再是竖排 flex），这里要一起看。 */
.inv-page { display: flex; flex-direction: column; min-height: 100% }
/* 让 `.isn-body` 成为**唯一占满剩余高度**的滚动容器，表格在内部滚动；
   其它兄弟元素只取内容高度，不再分走空间（覆盖 Shell 的 `:deep(*)` 的 `flex:1 1 auto`）。
   这样新增行永远落在 `.isn-body` 滚动区内，不会被底部合计条盖住。 */
.inv-page > .page-hd,
.inv-page > .isn-hd,
.inv-page > .isn-strip,
.inv-page > .isn-bottom { flex: 0 0 auto }
.isn-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap }
.isn-body {
  display: flex; flex-direction: column;
  /* v722：`flex-basis` 必须是 **0**，不是 `auto`。
     🔴 治本（v720 只补了 `max-height` 魔数，页头一变高就又开始双滚动区）：
        `basis:auto` ⇒ 基准尺寸 = **内容高度** ⇒ 45 行明细时 body 量出 1776px，
        `.inv-page` 跟着长、整页出滚动条 ⇒ 「页面滚 + 表格滚」两个滚动区互相吃
        滚动事件（鼠标停在表里滚页面不动，移到表外表格又跑了）。老板口径
        2026-11-02：「能做成一个滚动区就不要做成两个滚动区」。
        改成 `basis:0` + 容器高度确定（InventoryShell 的 `.page{height:100%}`）
        ⇒ body 恰好吃「剩余高度」，页面永不出滚动条，唯一滚动区就是明细表。
     ⚠️ `min-height:120px` 是**兜底**：极端矮屏（375×568 且单据头就吃掉一屏）下
        保底约 3 行，宁可让整页滚一点，也不能把明细压成 0（一行都看不见最致命）。
     ⚠️ 别把 `basis` 写回 `auto`：那会让本页退回「两个滚动区」。 */
  flex: 1 1 0;
  min-height: 120px;
  overflow: hidden;
}
.isn-body > .isn-bar,
.isn-body > .isn-tip,
.isn-body > .state-empty,
.isn-body > .state-error { flex: 0 0 auto }
.isn-body > .table-wrap {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  border: 0;
  border-radius: 0;
}

/* 页头单行 —— 标题与副标题回到**同一基线行**（全局 `.page-hd` 的「内联 / 堆叠」
   由模板结构分派：外面包一层 div 就会回落到两行，故这里只给内层容器定对齐）。 */
.isn-hd-t { display: flex; align-items: baseline; gap: var(--sp-h10); flex-wrap: wrap; min-width: 0 }

/* 表单头。标签与框**同行**（v438 定的口径）：每格由「12px 标签 + 4px 间距 + 32px 框
   ≈ 48px」压到 32px，且一行能并更多字段 —— 紧凑感就来自这里。 */
.isn-hd { display: flex; align-items: center; gap: var(--sp-h10); flex-wrap: wrap; margin-bottom: var(--sp-3) }
/* 去卡片包裹：页面底 `.content{background:var(--bg)}` 与 `.card{background:var(--bg)}`
   同色 —— 那个框本来只是 border+shadow，去掉不影响配色（深色同理）。
   scoped 属性把特异性抬到 0,2,0 > 全局 `.card` 的 0,1,0，覆盖必然生效（无需 !important）。 */
.isn-hd-flat { padding: 0; background: transparent; border: 0; border-radius: 0; box-shadow: none }
/* 🔴 `flex: none` 是**必需的**：少了它，`flex-shrink` 会把没有 min-width 的格挤窄，
   格内的「标签 + 控件」随即被 `flex-wrap` **拆成上下两行**。改成 flex:none 后，
   宽度放不下时整格换行，永不把标签与框拆开。 */
.isn-f { display: flex; flex-direction: row; align-items: center; gap: var(--sp-h6); flex-wrap: wrap; flex: none }
.isn-f-grow { flex: 1; min-width: 160px }
/* 退货模式「原销售单」格必须**给死宽度**：它带一句 `.isn-hint`（`flex-basis:100%`），
   百分比基会把这一格的 max-content 撑得很宽，而 `.isn-f` 是 `flex:none`（不再回缩）
   ⇒ 右侧会留一大片空白，把后面「客户 / 退货仓库 / 原单状态」推到半屏外。 */
.isn-f-so { width: 380px }
.isn-lb { font-size:var(--fs-sm); color: var(--t3); white-space: nowrap; flex: none }
/* 必填标记：用**红 `*`**（对齐舟谱的 `*供应商：`）—— 每个必填格省下 2 个字的宽度，
   一行更容易并下全部字段。**不用**「必填」两个字，也**不写**「选填」（无 `*` 即选填）。 */
.isn-req { color: var(--dan-ink); font-size:var(--fs-base); line-height: var(--lh-none); margin-right: var(--sp-h2) }

/* ══ 框式字段（复刻舟谱建单头）═════════════════════════════════════════════
   舟谱建单头那排是「**一个描边框**里左边标签、右边值」，不是「标签在框外、旁边再放一个框」。
   这里把 `.isn-f` 本身做成那个框：
     · 框 = 底色 + 1px 描边 + 圆角 + 左右内距，标签与值都是框内的 flex 子项；
     · 框内控件**必须去掉自己的边框 / 底色 / 内距** —— 否则「框里再套一个框」。
       🔴 全局 `.input` 是 `width:100%`：在横排框里会解析成「撑满整框」并把标签挤出去
          ⇒ 这里一律 `width:auto`，宽度由各控件自己的类显式给。
     · 高度：框内控件收到 30px ⇒ 框 = 30 + 上下 1px 边框 = **32px**，与全站输入框同高。
     · 聚焦高亮**上移到框**（`:focus-within`）；框内控件的 focus 环要关掉，
       否则一大一小两层环。
     · 标签的冒号（`*供应商：`）由 `::after` 生成，**不改模板文案**。
   🔴 v448 起**退单模式也挂**（原先刻意不挂，理由已随本轮作废：那排有只读格 ——
      处理方式见下方 `.isn-ro` 的规则）。同一个建单页的两种模式 / 同一批退单入口
      必须是同一套界面。 */
/* v462：上述 5 条结构性规则已抽到全局 variables.css 的 `.hd-box`（单一来源），本页容器改挂 `.hd-box`，不再重复定义 */
/* 框内控件宽度（覆盖全局 `.input{width:100%}`——见上）。
   112 / 120 是**实测**值：本租户仓名「东津仓」3 字、日期串「2026/10/10」
   都在此宽度内完整显示；再窄会把日期控件的日历图标挤掉。 */
.hd-box .isn-f .isn-kw { width: 112px }
.hd-box .isn-f .isn-sel { width: 112px }
.hd-box .isn-f .isn-date { width: 120px }
.hd-box .isn-f .isn-addr { width: 150px }
.hd-box .isn-f .isn-note-in { flex: 1; width: auto; min-width: 120px }

/* 退货模式的说明（v448：由「原销售单」格内**移到表单头外**）。
   留在框里会把那一格撑到 120px 高、四个框永远不等高；移出后表单头 = 四个 32px 等高的框。
   `max-width` 由 340 放到 900：它现在占整行，不必再挤在 380px 的格里反复换行。
   `-6px` 上边距抵掉表单头那 12px 的下外边距，让说明贴着它说明的那个头。 */
.isn-hint { font-size:var(--fs-xs); color: var(--t3); line-height: var(--lh-tight); max-width: 900px; margin: -6px 0 var(--sp-3) }
.isn-hint b { color: var(--t2) }
/* 只读值（退货模式的客户 / 退货仓库 / 原单状态）：由原单带出，**改不了**
   （刻意不用 disabled input —— 那会让人以为点开能改）。
   v448：退单头改框式后，它**进框成为「值」** —— 与框内控件同款（30px 高 / 无边框 /
   无底色 / 内距 `0 2px` / 14px），只差不能输入。
   🔴 撤掉原先的 `1px dashed + --bg2` 虚线框：那套「虚框 = 不可改」是**自造语义**，
      放进框式头更像「少画了一半的框」。「不可改」交回它该在的地方 ——
      点不动、没有下拉箭头。
   `min-width: 112px` = §R.4 里下拉的宽度：**不取下限的话**格宽由值的长短决定
   （没选原单时值是 `—`，整格只有 74px；一选中又被撑宽）⇒ 表头跟着来回跳。
   `max-width` + 省略号：客户 / 仓名长度不可控，别让它把这一格撑爆。 */
.isn-ro {
  display: flex; align-items: center; height:32px; padding: 0 var(--sp-h2);
  min-width: 112px; max-width: 260px; flex: none;
  font-size:var(--fs-md); color: var(--t1); background: transparent; border: 0;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
/* 「原销售单」格宽度放宽到 420px：框式头有 16px 左右内距，且框内控件收掉了全局
   `.input` 的 `width:100%`，380px 装不下「标签 + 搜索框 + 下拉」。
   v448：说明行已挪到框外 ⇒ 这一格与其余三格同是 32px 等高，不再需要 `flex-wrap: wrap`。 */
.hd-box .isn-f-so { width: 420px }
/* 🔴 框式头里 `.hd-box .isn-f .input { width: auto }`（0,3,0）会**吃掉**
   `.isn-kw{width:130px}` / `.isn-sel{min-width:140px}`（0,1,0）⇒ 显式写回。
   只限定在「原销售单」格：订单模式那排（含「出货方式」下拉 `.isn-sel`）一个都不动。 */
.hd-box .isn-f-so .isn-kw { width: 130px }
.hd-box .isn-f-so .isn-sel { width: 200px; min-width: 0 }
/* 退货模式「原销售单」搜索框 + 下拉：仍是两框并列 */
.isn-pick { display: flex; gap: var(--sp-h6) }
.isn-kw { width: 130px; height: 32px }
.isn-sel { min-width: 140px; height: 32px }
.isn-date { width: 140px; height: 32px }
.isn-addr { width: 180px; height: 32px }
.isn-note-in { flex: 1; min-width: 140px; height: 32px; padding: 0 var(--sp-h10) }

/* 读数条（舟谱「应付/预付余额」那条的位置）—— 品牌色浅底 + 细边 + 圆角 */
.isn-strip {
  display: flex; align-items: center; gap: var(--sp-5); flex-wrap: wrap;
  margin-bottom: var(--sp-3); padding: 9px var(--sp-4);
  background: var(--p-bg); border: 1px solid var(--p-border);
  border-radius: var(--radius-md); font-size:var(--fs-base); color: var(--t1);
}
.isn-si { display: inline-flex; align-items: center; gap: var(--sp-h6) }
.isn-sk { color: var(--t3); font-size:var(--fs-sm) }
.isn-strip-amt { color: var(--p-ink); font-variant-numeric: tabular-nums }

/* 明细工具条 */
.isn-bar { display: flex; align-items: center; gap: var(--sp-h10); flex-wrap: wrap; margin-bottom: var(--sp-2) }
.isn-cnt { color: var(--t3); font-variant-numeric: tabular-nums; flex: none }
.isn-tip { display: flex; align-items: flex-start; gap: var(--sp-h6); font-size:var(--fs-sm); color: var(--t2); margin: 0 0 var(--sp-h10) }
.isn-tip svg { color: var(--p-ink); flex: none; margin-top: 1px }
.isn-tip b { color: var(--t1) }
/* 退货明细的工具条（全部可退 / 清零）：推到右侧，不与标题挤在一起 */
.isn-ret-quick { display: flex; gap: var(--sp-2); margin-left: auto }
/* 退货明细列少（9 列 vs 销售单 7 列）⇒ 表宽给个下限，避免列被压扁 */
/* 退货明细列少（9 列 vs 销售单 8 列 + 换算，表更窄）⇒ 表宽小一档。
   🔴 v448 提权重到 `.isn-tbl.isn-ret-tbl`：原先写单类 `.isn-ret-tbl`（0,1,0），
      在文件里排在 `.isn-tbl { min-width: 720px }`（同为 0,1,0）**之前** ⇒ 被静默吃掉，
      退货表实际按 720px 渲染（"小一档"从未生效）。同权重靠顺序取胜是隐式的 ——
      谁把这两条换个位置就又翻回去，故用两个类把意图写死。 */
.isn-tbl.isn-ret-tbl { min-width: 900px }
.isn-ret-unit { width: 72px; color: var(--t2) }
/* 底部「退货原因」：吃掉左侧以外的空白，把右侧的保存按钮顶到最右 */
.isn-ret-reason { flex: 1; min-width: 220px; height: 32px }

/* ══ v447：明细表内距**对齐基准**（「新建采购订单」）════════════════════════════
   本页原先**一条内距规则都没有** ⇒ 落到全局 `table.tbl th/td{padding:10px 14px}`，
   真机实测数据行高被顶到 **62.6px**（基准 31.8）、表头 46.5（基准 38.5），
   同屏只放得下 14.99 行 vs 基准 21.12 行 —— 少 6 行。
   🔴 选择器**必须**带 `table.isn-tbl`：写成 `.isn-tbl td` 的 specificity (0,1,1)
      低于全局 `table.tbl td` (0,1,2) ⇒ 静默不生效（这一条与采购建单页同源）。
   🔴 v670：写 `table.tbl.isn-tbl td.seq-cell` = (0,3,2) —— 修前是
      `table.isn-tbl td.seq-cell` = (0,2,2)，与全局 `table.tbl td.seq-cell` **同分**，
      靠「页面样式后加载」才赢。同分靠顺序是脆的：一旦加载顺序变了（异步 chunk、
      构建合并、样式上提）就会静默翻车且**没有任何报错**。加一个 `.tbl` 提权即可稳压。
      去掉它就退回全局的 `padding:6px 4px`，序号列会自己被顶高、把整行撑起来。 */
table.isn-tbl th { padding: var(--sp-1) var(--sp-2) }
table.isn-tbl td { padding: var(--sp-h2) var(--sp-2) }
table.tbl.isn-tbl td.seq-cell { padding: var(--sp-h2) var(--sp-1) }
/* 🔴 紧凑档必须**在本页再收一档**（同采购建单页）：全局
   `[data-density="compact"] table.tbl td{padding:4px 10px}` = (0,2,2) 压过上面的
   `table.isn-tbl td` (0,1,2) ⇒ 只写普通档的话，开关一打开本页反而比基准更松（半截生效）。 */
[data-density="compact"] table.isn-tbl th { padding: 3px var(--sp-2) }
[data-density="compact"] table.isn-tbl td { padding: 1px var(--sp-2) }
[data-density="compact"] .isn-in { height: 20px }

/* 明细表列宽。数量 / 单价 / 金额等宽数字 + 右对齐，成列才好扫读。
   🔴 v680：同名同义列的**地板值**对齐基准页「新建采购订单」（数量 86、单位 84、
      商品 min-width 240）。改之前本页是 110 / 76 / 280 ⇒ 切页面时列宽会跳。
      ⚠️ 这些值是**地板**不是实际宽：表是 `table-layout:auto` + `width:100%`，
         列少时余量摊给最宽那列（商品），宽屏下实际列宽仍随列数浮动（规范 §R.9 同口径）。 */
.isn-tbl { min-width: 720px }
.isn-c-prod { min-width: 240px }
.isn-c-qty { width: 86px }
.isn-c-unit { width: 84px }
.isn-c-stk { width: 78px; font-variant-numeric: tabular-nums; white-space: nowrap }
/* v680：操作列 64px → 76px。64px 净宽只有 48px，而行内两个 26×26 图标按钮 + 4px 间距
   = 56px ⇒ 按钮装不下就**换行成两行** ⇒ 数据行高 29.8px 翻成 **56.6px**。 */
.isn-c-op { width: 76px; min-width: 76px }
/* v680：sticky 操作列**补底色 + 左侧分割线**（此前只写了 sticky 定位）。
   🔴 不补底色：横向滚动时右侧列会**从操作列底下透出来**；少的那条左边框线，
      也让「操作」区与左边内容区没有分界。基准页用 inset 阴影当分割线
      （border-collapse:collapse 下 sticky 的真 border 会丢）。 */
table.isn-tbl th.isn-c-op, table.isn-tbl td.isn-c-op {
  position: sticky; right: 0; z-index: 2;
  background: var(--bg);
  box-shadow: inset 1px 0 0 var(--border-subtle);
  white-space: nowrap;
}
table.isn-tbl th.isn-c-op { background: var(--bg2) }
/* v942：与全局 table.tbl 悬停色同源，操作列不再单独用 --bg2，避免整行一深一浅 */
table.isn-tbl tbody tr:hover td.isn-c-op { background: var(--row-hover) }
/* v447：与采购建单页 `.ipn-in` **逐值对齐**（明细格控件高 28 → 22）。
   原值 28px 是本页单独写的，比基准高 6px —— 真机实测它把数据行顶到 62.6px
   （基准 31.8），同屏少放 6 行。字号 / 内距 / 圆角三项同采购页：
   不写就继承全局 `.input`（14px / `0 14px` / radius-md=12），本页 CSS 里看不到这些数。
   `padding` 取 3px 与采购页同值（1px 真边框 + 3px = 4px 内容内距，与 `.ipn-v` 的 4px 对齐）。 */
.isn-in { width: 100%; height:22px; font-size:var(--fs-base); padding: 0 3px; border-radius: var(--radius-sm) }
/* v444：**撤掉**明细表输入框的底色 —— 全局 `.input{background:var(--bg3)}` 在 15 行 × 7 列
   铺下来是满屏灰底方块，压过了数据本身（老板原话：「全屏输入框给人感觉确实有点压抑」）。
   🔴 必须**显式写 transparent** 而不是把规则删掉：删了会让输入框退回全局 `.input` 的
      灰底 —— 那正是「样式看着改了、实际没生效」的静默失效。
   「哪里能填」改由 hover / focus 时的描边承载，不再靠底色。
   与采购建单页同一口径（`InvPurchaseNew.vue` 的 `.ipn-in` / `.ipn-v` 两条）。 */
table.isn-tbl .isn-in:not(:focus) { background: transparent; border-color: transparent }
/* ══ v445：明细表输入框「默认无框」（与采购建单页 `.ipn-in` 完全同一口径）════════
   🔴 只切 `border-color` 为 transparent、**不改 border 宽度**：盒模型一字不变 ⇒
   hover ⇄ focus 切换零尺寸抖动、表格行零位移（写 `border:none` 会让输入框缩 2px）。
   🔴 「默认透明」specificity (0,3,1) 会压过全局 `.input.err`(0,2,0) ⇒ 错误红框会被
   一起变没，故 `.err` / `:disabled` / `[readonly]` 三条必须在下面显式写回。 */
table.isn-tbl tr:hover .isn-in:not(:focus):not(:disabled):not([readonly]) { border-color: var(--bd) }
table.isn-tbl .isn-in:focus { border-color: var(--p-dark); box-shadow: 0 0 0 3px var(--p-bg) }
/* 禁用 / 只读：永不浮框（退货明细「退货数量」无可退量时是 disabled，浮框=假承诺） */
table.isn-tbl .isn-in:disabled,
table.isn-tbl .isn-in[readonly] { border-color: transparent; box-shadow: none }
/* 校验错误：红框默认可见；focus 的外发光也要写回红色，否则被上面的青光盖住 */
table.isn-tbl .isn-in.err,
table.isn-tbl .isn-in.err:focus { border-color: var(--dan) }
table.isn-tbl .isn-in.err:focus { box-shadow: 0 0 0 3px var(--dan-bg) }
.isn-in.num { text-align: right; font-variant-numeric: tabular-nums }
.isn-amt { font-variant-numeric: tabular-nums; white-space: nowrap }
/* v680：换算小字从「行内第二行」改为「指向该格才浮出的浮层」—— 照抄基准页 v417c。
   🔴 为什么必须改：这段小字是**解释**不是数据，却占掉整整一行的行高；
      多档单位商品一选中，行高立刻从 29.8px 再涨一截 ⇒ 与「六页行高统一到基准」冲突。
      基准页 v417c 早就改掉（改后**不占行高**），本页是 v417c **之前**的老写法 ⇒ 拆页时漏抄。 */
.isn-c-unit, .isn-c-price, .isn-c-qty { position: relative }
.isn-conv {
  display: none; position: absolute; z-index: 6;
  left: 2px; top: calc(100% - 4px);
  padding: 1px var(--sp-h6); white-space: nowrap; pointer-events: none;
  font-size:var(--fs-xs); color: var(--t2); font-variant-numeric: tabular-nums;
  background: var(--bg); border: 1px solid var(--bd);
  border-radius: var(--radius-sm); box-shadow: var(--shadow-sm);
}
.isn-c-unit:hover .isn-conv, .isn-c-unit:focus-within .isn-conv,
.isn-c-price:hover .isn-conv, .isn-c-price:focus-within .isn-conv,
.isn-c-qty:hover .isn-conv, .isn-c-qty:focus-within .isn-conv { display: block }
.isn-unit { font-size:var(--fs-base); color: var(--t1) }
/* 档案没设报单单位时的回落值 —— 用弱化色标注，不静默 */
.isn-unit.fallback, .isn-unit.none { color: var(--t3) }
/* v683：单位下拉。高度与行内数字输入框同高（26px）—— 否则多档单位商品一选中，
   整行被下拉的 UA 默认高度（约 28~30px）顶高，与「六页行高统一 29.8px」冲突。
   `padding:0 2px` 是把 UA 给 select 的左右内距收掉：单位名只有 1~2 个字，
   8px 的内距会让「箱」这个字看着偏右。 */
.isn-unit-sel { height: 26px; padding: 0 var(--sp-h2); font-size:var(--fs-base) }

/* 底部动作条：普通 flex 项，由 `.inv-page` 布局推到 `.isn-body` 下方
   （不用 sticky —— `.isn-body` 自己滚动占满剩余高度，动作条自然落在它下面，
   也不会盖住表格最后一行）。负边距用于抵消 Shell 的 `.view-wrap{padding:20px}`。 */
.isn-bottom {
  display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap;
  flex: 0 0 auto;
  margin: auto -20px -20px -20px; padding: var(--sp-1) var(--sp-5);
  background: var(--bg); border-top: 1px solid var(--border-subtle);
}
.isn-total { font-size:var(--fs-md) }
.isn-total b { font-size:var(--fs-stat); font-variant-numeric: tabular-nums }
/* v997（P3）：底栏快捷键提示（与采购建单页 `.ipn-kbd-hint` 同款观感，前缀跟本页走）。
   `margin-left:auto` 放在 `.isn-save` 上，这里不抢——提示要贴着按钮组左侧。 */
.isn-kbd-hint { font-size: var(--fs-sm); color: var(--t3); white-space: nowrap }
.isn-kbd-hint kbd {
  display: inline-block; padding: 1px 5px;
  border: 1px solid var(--border-subtle); border-radius: var(--radius-2xs);
  background: var(--bg2);
  font-family: inherit; font-size: var(--fs-xs); line-height: var(--lh-normal); color: var(--t2);
}
.isn-kbd-hint em { margin: 0 var(--sp-h6); font-style: normal; color: var(--t3) }
.isn-save { position: relative; display: inline-flex; gap: var(--sp-2); margin-left: auto }

@media (max-width: 640px) {
  .isn-hd { align-items: stretch }
  .isn-f, .isn-kw, .isn-sel, .isn-date, .isn-addr { width: 100%; min-width: 0 }
  .isn-pick { flex-direction: column }
  .isn-bottom { margin-inline: 0; padding-inline: 0 }
  /* 窄屏下框内控件要跟着撑满 —— 不写这几条，上面框式规则的定宽特异性更高
     （`.hd-box .isn-f .isn-sel` 0,3,0 > `.isn-sel` 0,1,0），会把媒体查询的
     「全宽」顶掉，留下 112px 的短框 + 右半行空白。 */
  .hd-box .isn-f { width: 100% }
  .hd-box .isn-f .isn-sel,
  .hd-box .isn-f .isn-date,
  .hd-box .isn-f .isn-kw,
  .hd-box .isn-f .isn-addr { width: auto; flex: 1; min-width: 0 }
}

/* ══ v449（销售侧拆分）══════════════════════════════════════════════════════
   框式头里 `.hd-box .isn-f .input { width: auto }`（特异性 0,3,0）会**吃掉**
   `.isn-kw { width:130px }` / `.isn-sel { min-width:140px }`（0,1,0）—— 必须**显式写回**，
   否则「客户」格里的搜索框与下拉会塌成 auto（v448 在「原销售单」格上踩过同一个坑）。
   `.isn-f-cust` = 客户格（搜索框 + 下拉两件）。
   ⚠️ `.isn-f-so`（原先给「原销售单」格的 420px）与 `.isn-tbl.isn-ret-tbl`（退货表
      min-width 900px）随 v449 撤掉「选原单 + 独立退货明细表」而**不再被使用**；
      规则留着不删（删它们不影响任何渲染，而留下能让人看出"这里曾经是什么"）。 */
.hd-box .isn-f-cust .isn-kw { width: 130px }
.hd-box .isn-f-cust .isn-sel { width: 200px; min-width: 0 }

/* ---- 调拨页**额外**的两条（不在 §R 共享块里）-------------------------------- */

/* 「调出 → 调入」之间的方向符号。
   `align-self:center` 让它对着两个**字段框**的中线（框高 32px），不是文字基线。 */
.isn-arrow { flex: none; align-self: center; font-size:var(--fs-lg); line-height: var(--lh-none); color: var(--t3); padding: 0 var(--sp-h2) }

/* 草稿 / 已过账提示条（调拨页专用）。
   为什么不是 `.isn-strip`：那条是**读数**（已有的数据）；这条是**动作提示** ——
   有一件事还没做完。所以底色用品牌浅底 + 右侧跟一个动作按钮，看起来像"待办"。
   `.ok` 变体退回中性底色：过账已经完成，不该继续用"待办"的视觉。 */
.isn-at-bar {
  display: flex; align-items: center; gap: var(--sp-h10); flex-wrap: wrap;
  margin-bottom: var(--sp-3); padding: 9px var(--sp-4);
  background: var(--p-bg); border: 1px solid var(--p-dark); border-radius: var(--radius-md);
  font-size:var(--fs-base); color: var(--t1);
}
.isn-at-bar > b { flex: none }
.isn-at-bar > span { flex: 1; min-width: 200px; color: var(--t2) }
.isn-at-bar > .btn { flex: none }
.isn-at-bar.ok { background: var(--bg2); border-color: var(--bd) }

</style>
