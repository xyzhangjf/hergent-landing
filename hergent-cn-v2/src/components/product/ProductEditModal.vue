<script setup>
/* 商品档案 · 编辑 / 新增弹窗（v979 从 ProductArchive.vue 2,715 行里整块抽出）
   ==========================================================================
   🔴 抽离纪律（v558 判据）：**函数体一字不改**，只动「组件边界 + props/emits」。
      本文件与 `ProductArchive.vue` 的原实现逐行等价，任何口径调整另开版本号做。

   两份数据（这条是 diff 提交的地基，别动）：
     · `editForm`     —— 与输入框双向绑定（用户改的是它）
     · `editBaseline` —— 打开弹窗那一刻的快照，**永不被写**
   两者归一化后不同 = 有未保存改动；`dirtyCount` 就是差异个数（驱动「保存」按钮可用态）。

   🔴 保存只提交「真正改动过的字段」（diff），不是整表 PUT。三条理由：
     · 不留假痕迹 —— 进价框显示的是 `fpEff()` 解析值（可能是「取进价」的结果），
       无脑整表回传会把 `factory_price` 从 0 写成那个数，留痕里凭空多一条「进价 0→3.5」；
     · 不误清空 —— 表单没渲染到的字段永远不会被覆盖（与 bulk-upsert 那个坑同源）；
     · 并发更安全 —— 两人同时编辑各改各的字段，后保存的不吃掉先保存的。

   🔴 新增与编辑**共用这一份模板**（靠 `formMode` 切换）。历史教训：两套模板哪怕今天
      改成一模一样，明天加个字段就会漂开，用户又会看到「同一个商品两个样子」。

   🔴 与父组件的边界（谁拥有什么）：
     · 父组件（ProductArchive.vue）拥有 `products` 列表、全量索引、品牌候选、筛选与分页；
       `target` / `allProducts` / `brandOptions` 都是**同一批对象的引用**传进来，
       故保存后就地 `Object.assign` 更新行与索引，父组件立刻看到新值（与原实现一致）。
     · 本组件拥有表单、校验、价格矩阵、四张子表、修改记录、停用/启用。
     · 需要父组件跟着动的三件事（刷新品牌候选、重算缺进价计数、新增后重载列表）
       一律 `emit('saved', ...)` 上报，**不在本组件里调父级函数** —— 避免单向数据流被打穿。
     · 关闭由 `emit('close')` 上报；遮罩点击在父组件那层，通过 `defineExpose` 的
       `tryClose()` 转进来（这样「有未保存改动先确认」的逻辑仍只有一处）。
 */
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import Icon from '../Icon.vue'
import SuggestInput from '../SuggestInput.vue'
// v983（S5）：自定义字段（客户/商品/供应商三类共用这一块）
import CustomFieldsPanel from '../CustomFieldsPanel.vue'
import StatusBadge from '../StatusBadge.vue'
import { api } from '../../api/client'
import { productsApi } from '../../api/modules'
import { toast, canDo } from '../../store'
import { parseArrivalDays, ARRIVAL_MAX } from '../../utils/arrival.js'
import { packUnit, packUnitText, _packRatio } from '../../utils/productPack.js'
import ProductPriceMatrix from './ProductPriceMatrix.vue'
import ProductBarcodes from './ProductBarcodes.vue'
import ProductSuppliers from './ProductSuppliers.vue'
import ProductConversions from './ProductConversions.vue'
import ProductReorderPoints from './ProductReorderPoints.vue'
/* S8（2026-11-22）：单位档案弹窗 —— 老板要求「单位档案要在弹窗里有入口」。
   它是字典维护（`/api/dicts/units`），不改换算；候选回填到本弹窗三档单位名输入框。 */
import UnitDictModal from '../dict/UnitDictModal.vue'

const props = defineProps({
  /** 'edit' | 'add' —— 由父组件按入口决定（点行尾「编辑」 / 点工具栏「新增」） */
  mode: { type: String, default: 'edit' },
  /** 编辑态：列表里那一行（与父组件 `products` 同引用）；新增态为 null */
  target: { type: Object, default: null },
  /** 全量商品索引（含停用），用于「合法共码」行内提示；与父组件同引用 */
  allProducts: { type: Array, default: () => [] },
  /** 品牌候选（`/api/brands`） */
  brandOptions: { type: Array, default: () => [] },
  /** v990：全屏编辑页形态（对齐舟谱），只换外层骨架，内部逻辑不变 */
  fullPage: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'saved', 'back'])

/* ============================== 基础状态 ============================== */
const editForm = ref({})
const editBaseline = ref({})
const saving = ref(false)
const confirmActive = ref(false)      // 停用/启用 的内联二次确认
const savingActive = ref(false)
/* 单位档案（S8）：弹窗开关 + 三档单位名的候选列表。
   候选只做**建议提示**（2026-12-11 起用自绘候选组件，不再是原生 datalist），**不做校验** ——
   字典没建、或商品历史单位名不在字典里时，输入框照旧能自由填
   （不因为字典缺一条就把老商品卡住不让人保存）。 */
const unitDictOpen = ref(false)
const unitSuggest = ref([])
/* 🔴 2026-12-11：静默失败**不等于**没有数据。原先 `catch` 里直接把数组清空，
   面板上就只剩一句「没有候选」，用户分不清「单位档案还没建」和「接口没读到 / 没权限」——
   前者该去建字典，后者该重试或找管理员。这里改成只记状态、不弹 toast，
   由候选组件把两种情况说成两句不同的话。 */
const unitSuggestLoading = ref(false)
const unitSuggestError = ref(false)

async function loadUnitSuggest () {
  unitSuggestLoading.value = true
  unitSuggestError.value = false
  try {
    const d = await api('/api/dicts/units?limit=500')
    unitSuggest.value = Array.isArray(d.items) ? d.items : []
  } catch (e) {
    // 拿不到候选不算错误：输入框退化成自由输入（与改造前一致），故不弹 toast 打扰。
    // 但要留下 `unitSuggestError`，让面板说清是「读取失败」而不是「没有单位」。
    unitSuggest.value = []
    unitSuggestError.value = true
  } finally {
    unitSuggestLoading.value = false
  }
}
/* T1（2026-11-22）：销售类目下拉 —— 商品档案的「分类」从手填文本改成从类目树里选。
   🔴 为什么必须改下拉：`products.category` 是斜杠全路径文本（`乳制品/液态奶/低温酸奶`），
      手填必然长出「低温酸奶」「低温酸牛奶」两种写法，于是按分类出的报表两种并列、
      改类目名也级联不到它。下拉把取值收敛到字典里那 12 个节点。
   🔴 但**不做强校验**：若接口拉不到（权限/网络），退回手填文本框，别因为一个下拉
      把老板卡在建不了商品上；若商品历史值不在类目表里，把它单独列成一个选项
      （标「不在分类表里」），绝不静默清空 —— 那是数据丢失，不是规范化。 */
const catOptions = ref([])
const catReady = ref(false)

async function loadCatOptions () {
  try {
    const d = await api('/api/dicts/product_categories?limit=1000')
    const items = Array.isArray(d.items) ? d.items : []
    catOptions.value = items
      .filter(c => c.is_active !== 0)
      .map(c => ({ value: c._path || c.name, label: c._path || c.name }))
      .filter(c => c.value)
    catReady.value = catOptions.value.length > 0
  } catch (e) {
    catOptions.value = []
    catReady.value = false
  }
}

/* 当前值的「野生」判定：存在、但类目表里没有这个路径 */
const catLegacy = computed(() => {
  const v = String(editForm.value?.category || '').trim()
  if (!v) return ''
  return catOptions.value.some(c => c.value === v) ? '' : v
})

const showChanges = ref(false)
const changesList = ref([])
const changesLoading = ref(false)
const changesLoaded = ref(false)      // 首次展开才请求，避免拖慢打开弹窗
const logBox = ref(null)              // 记录区（展开后滚进视野用）

/* v234 P0/P1：编辑弹窗 Tab 状态与新增字段的派生读写 */
const tab = ref('base')
/* v983（S4）：商品标签候选 + 勾选状态。`editForm.tags` 是逗号文本（与 products.tags 同构），
   勾选只改这一份，保存走既有 diff ⇒ 没动过标签就不会进 PUT body。 */
const productTags = ref([])
const selectedTags = computed(() => String(editForm.value?.tags || '').split(',').map(x => x.trim()).filter(Boolean))
function toggleTag(name) {
  const cur = selectedTags.value
  const next = cur.includes(name) ? cur.filter(x => x !== name) : [...cur, name]
  editForm.value.tags = next.join(',')
}
async function loadProductTags() {
  try {
    const d = await api('/api/tags/product')
    productTags.value = Array.isArray(d) ? d : (d.items || [])
  } catch (e) { productTags.value = [] }
}
const savingPrices = ref(false)

/* S1.1：最近成交价（价格轨迹）。打开价格页签时懒加载，避免拖慢弹窗打开。
   🔴 数据源与档案列表「上次售价/采购价」两列同源（单品接口 /api/last-prices/{id}），
      价格不舍入；采购价按 canDo('data') 隔离（后端单品接口虽未隔离，这里前端再兜一层，
      且本弹窗本身只有能进商品档案页的人（data 模块）才看得到）。 */
const lastPrices = ref(null)
const lastPricesLoading = ref(false)
function openPriceTab () {
  tab.value = 'price'
  loadLastPrices()
}
async function loadLastPrices () {
  const pid = detailTarget.value?.id
  if (!pid || isAdd.value) return
  lastPricesLoading.value = true
  try {
    const d = await api('/api/last-prices/' + pid)
    lastPrices.value = d || null
  } catch (e) {
    lastPrices.value = null
  } finally { lastPricesLoading.value = false }
}
const canSeePurchase = computed(() => canDo('data', 'read') !== false)

/* 用户直接点「价格」页签时也要加载轨迹（openPriceTab 只覆盖「从列表上次价点进来」的路径）。 */
watch(tab, v => { if (v === 'price' && !isAdd.value) loadLastPrices() })

/* v241：字段级校验错误（此前校验失败只有 toast，用户不知道错在哪个框）。
   键 = 字段名，值 = 错误文案；空对象 = 无错误。每次保存前清空重算。 */
const errors = ref({})
/* v241：关闭时的「放弃改动」内联确认态（与 confirmActive 同一套交互语言）。 */
const confirmDiscard = ref(false)
/* v241：弹窗根元素引用 —— 打开后要把焦点移进弹窗，否则键盘用户按 Esc 无效、
   且要 Tab 很久才能走到表单。 */
const editModal = ref(null)

/* 目标商品：由父组件传入（同引用）。编辑态才有值，新增态为 null。 */
const detailTarget = computed(() => props.target)

/* v689：新增与编辑**共用同一份弹窗模板**（靠 `formMode` 切换），不再各写一套。
   本组件由父组件按 `mode` 挂载，`formMode` 在挂载时定格 —— 保留这个 ref 而不是直接用
   props，是因为 `saveForm()` 的分流判据、以及模板里 `isAdd` 的语义都以它为准；
   契约 product-form-parity.contract.mjs 也钉着这个结构锚点（存在 formMode + isAdd）。 */
const formMode = ref(props.mode === 'add' ? 'add' : 'edit')
const isAdd = computed(() => formMode.value === 'add')

/* v241：字段 → 所在 Tab。用途：校验失败时**自动切到出错字段所在的 Tab** ——
   到货周期在「库存效期」、名称在「基本信息」，若用户当前在别的 Tab，
   只弹 toast 会让人完全找不到错误在哪（这是字段级错误呈现能生效的前提）。 */
const FIELD_TAB = {
  name: 'base', barcode: 'base', spec: 'base', category: 'base', brand: 'base', factory: 'base', alias: 'base',
  order_seq: 'base', min_order_qty: 'base',
  can_sale: 'base', can_return: 'base', can_purchase: 'base',
  unit: 'pack', medium_unit: 'pack', medium_barcode: 'pack', medium_ratio: 'pack',
  large_unit: 'pack', large_barcode: 'pack', large_ratio: 'pack',
  default_purchase_unit: 'pack', default_sale_unit: 'pack',
  order_unit: 'pack', default_gift_unit: 'pack', mobile_order_units: 'pack',
  sale_price: 'price', factory_price: 'price', dist_price: 'price',
  min_sale_price: 'price', max_sale_price: 'price', tax_rate: 'price',
  safety_stock: 'stock', expiry_days: 'stock', arrival_lead_days: 'stock',
  storage_condition: 'stock', weight_kg: 'stock', volume_m3: 'stock',
  lead_time_days: 'stock', review_period_days: 'stock', reorder_point: 'stock',
}
/** 错误汇总条的数据源：把 errors 摊平成「字段名 + 文案」列表（保留插入顺序）。
    为什么还要汇总条 —— 数值字段（售价/进价/库存…）分散在 3 个 Tab，逐字段插错误
    <span> 要改 9 处模板；汇总条一处即可覆盖全部，且**可点击跳转**到出错字段。 */
const errorList = computed(() =>
  Object.entries(errors.value).map(([key, msg]) => ({ key, msg, label: (FIELD_CN[key] || key) }))
)

/** 跳到某字段所在 Tab，并把焦点移到该字段的输入框。 */
async function focusField(key) {
  const t = FIELD_TAB[key]
  if (t && tab.value !== t) tab.value = t
  await nextTick()
  const el = editModal.value?.querySelector(`[data-f="${key}"]`)
  if (el) el.focus()
}

/* 可编辑字段清单 —— **同时是提交白名单**（只有这里列的才可能进 PUT body）。
   v804：条码纳入本清单（编辑时能改、改动进 diff、后端落字段级修改记录）。
   🔴 v805 补漏：`medium_barcode` / `large_barcode` 两个输入框一直在「包装单位」页签里，
      后端 `product_update` / `product_create` 白名单也一直认，却**漏在本清单之外** ⇒
      改动既不算 dirtyCount（保存按钮永远灰），也不会进 POST/PUT body（新增同样静默丢弃）。
      与 v277「large_ratio 漏在后端白名单」同一类「漏一个」缺陷，不是设计取舍。
      ⇒ 加一个「模板绑定字段 ⊆ EDIT_FIELDS」的契约护栏，见 tests/product-barcode-editable.contract.mjs。
   ⚠️ 厂家编码仍不在这里：它由上游同步，不是手输纠错场景（仅新增态单独提交）。 */
const EDIT_FIELDS = [
  'name', 'barcode', 'spec', 'unit', 'order_unit', 'large_unit', 'large_ratio', 'medium_unit', 'medium_ratio',
  'medium_barcode', 'large_barcode',
  'category', 'brand', 'factory', 'alias',
  'sale_price', 'purchase_price', 'factory_price', 'dist_price',
  'safety_stock', 'expiry_days', 'arrival_lead_days', 'description',
  // v234 P0/P1：业务范围开关 / 排序号 / 起订量 / 默认单位 / 移动端可见位掩码。
  'min_order_qty', 'order_seq', 'can_sale', 'can_return', 'can_purchase', 'mobile_order_units',
  'default_purchase_unit', 'default_sale_unit', 'default_gift_unit',
  // 🔴 v855 W0/T1 + W1：以下 9 列都在生产 products 表，且 `product_create` / `product_update`
  //    两处 allowed 白名单都已放行（证据见 `.workbuddy/stage11/product-allowlist.json`）⇒
  //    属「库里有、页面没接」的 A 类字段，纯前端即可真实生效，无 DDL、无需改后端。
  //    ⚠️ tax_rate 是 §4-C3 含税口径的硬前置；lead_time_days=补货提前期、review_period_days=复核周期、
  //       reorder_point=补货点，三列与「库存效期」页签的补货逻辑同源。
  'min_sale_price', 'max_sale_price', 'storage_condition', 'weight_kg', 'volume_m3',
  'tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point',
  // v983（S4）：商品标签。后端 `product_update` 白名单早已放行 `tags`（逗号文本），
  //   此前前端没有任何入口 ⇒ 生产只有一个商品带标签。放进本清单才会进 diff 与 PUT body
  //   —— 不然勾了保存也静默回旧值（v277 large_ratio 同款坑）。
  'tags',
]
/* v233：`order_unit`（报单单位）是**字符串**字段、留空合法（= 跟随 `unit`）⇒
   不进 `EDIT_NUM_FIELDS`；`_norm` 对它做 trim 后比较即可。
   后端白名单在 `db/queries/products.py` 的 `product_update`（不加 = 这里填了也静默回旧值）。 */

/* 数值型字段（diff 比较、校验、提交都按数字；其余按 trim 后的字符串）。
   与「留空 = 清空」配套：数值留空归一成 0 提交，字符串留空提交空串。 */
const EDIT_NUM_FIELDS = new Set([
  'sale_price', 'purchase_price', 'factory_price', 'dist_price',
  'safety_stock', 'expiry_days', 'arrival_lead_days',
  'large_ratio', 'medium_ratio',
  // v234：整数型字段（金额相关走 0.01 步进，这里都是整数）
  'min_order_qty', 'order_seq', 'can_sale', 'can_return', 'can_purchase', 'mobile_order_units',
  // v855：售价上下限 / 重量 / 体积按数值归一（storage_condition 是文本，不在此）
  'min_sale_price', 'max_sale_price', 'weight_kg', 'volume_m3',
  // v855 W1：税率 / 补货提前期 / 复核周期 / 补货点 均按数值归一（税率留空 = 0 = 未设税率）
  'tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point',
])

/* 修改记录里 `field_name`（英文键）→ 中文。
   ⚠️ 这是**展示层**叫法，与后端 `routers/import_router.py::FIELD_LABELS`（「导入列能识别成哪个
      字段」的候选清单）**受众不同**，故不强行共用一份；但**同一字段的叫法必须对齐**：
        · `sale_price` 后端导入标签写「售价」，本页列头写「标准售价」⇒ 本表跟**页面口径**
          （同屏一致优先，用户在同一个页面不该看到两种叫法）；
        · `arrival_lead_days` / `alias` / `description` 不在 FIELD_LABELS 里，用页面已有叫法。
   映射不到的键**原样显示英文**（不隐藏、不猜）—— 否则下一个人会以为记录丢了。 */
const FIELD_CN = {
  name: '商品名称', spec: '规格', unit: '单位', barcode: '条码', brand: '品牌',
  // v1020：分厂（品牌下更细的发货工厂）。预报页按它分开下单；与 brand 同是档案字段但语义不同。
  factory: '分厂',
  category: '分类', factory_price: '进价', purchase_price: '进价（历史字段）', dist_price: '分销价',
  sale_price: '标准售价', safety_stock: '安全库存', expiry_days: '保质期(天)',
  product_code: '厂家商品编码', arrival_lead_days: '到货周期', alias: '别名',
  order_unit: '报单默认单位',
  // v234 P0/P1 新增字段中文
  can_sale: '可销售', can_return: '可退货', can_purchase: '可采购', order_seq: '顺序号',
  default_purchase_unit: '采购默认单位', default_sale_unit: '销售默认单位',
  default_gift_unit: '赠送默认单位', mobile_order_units: '移动端可见单位',
  medium_barcode: '中单位条码', large_barcode: '大单位条码',
  description: '描述', wholesale_price: '批发价', min_order_qty: '起订量',
  is_active: '状态', status: '状态', lead_time_days: '补货提前期',
  review_period_days: '复核周期(天)', reorder_point: '补货点',
  weight_kg: '重量(kg)', volume_m3: '体积(立方米)',   large_unit: '大单位',
  // v855 W0/T1：A 类字段中文名（修改记录展示用；映射不到的键会原样显示英文，故补齐）
  min_sale_price: '最低售价', max_sale_price: '最高售价',
  storage_condition: '储存条件', tax_code_id: '税收分类编码', tax_rate: '税率(%)',
  large_ratio: '大单位换算比',
  unit_ratio: '换算比', medium_unit: '中包装单位', medium_ratio: '中包装换算比',
  created_at: '创建时间', updated_at: '更新时间',
}

/** 修改记录里「值」的展示美化。
 *  后端对数值列取 `str()` 落库，于是 `REAL` 列存 0 会写成 `'0.0'` —— 业务上就是「0」，
 *  末尾那个 `.0` 是浮点表示的噪音（对不懂技术的老板是纯干扰）。
 *  ⚠️ 只削**整数尾巴**，不碰其它任何字符：名称/规格/别名这类文本字段的值原样显示，
 *     否则「削尾巴」会把真实内容改掉（例如商品名正好叫「2026.0」）。
 *  空值统一显示「空」（比空白格更明确：它表示「改前是空的」，不是「没有这一列」）。 */
function logVal(v) {
  if (v === '' || v == null) return '空'
  const s = String(v)
  return /^-?\d+\.0$/.test(s) ? s.slice(0, -2) : s
}

/** 归一化：数值字段恒为数字（空/非法 → 0），其余为去掉首尾空白的字符串。
 *  ⚠️ 必须与后端口径一致 —— 若把 `''` 与 `0` 判成不同，就会为「其实什么都没改」多发一次 PUT，
 *  于是修改记录里凭空多出一条。 */
function _norm(k, v) {
  if (EDIT_NUM_FIELDS.has(k)) {
    const n = Number(v)
    return isFinite(n) ? n : 0
  }
  return String(v == null ? '' : v).trim()
}

/* 未保存改动数（0 → 保存按钮置灰）。 */
const dirtyCount = computed(() => {
  const a = editForm.value || {}, b = editBaseline.value || {}
  let n = 0
  for (const k of EDIT_FIELDS) if (_norm(k, a[k]) !== _norm(k, b[k])) n++
  return n
})

/* v804：条码格式 —— 与后端 `routers/data.py::_clean_barcode` 同一份口径。
   生产只读实测：最长 15 位、仅 1 条测试档案含下划线 ⇒ 放行数字 / 字母 / - / _，最多 32 位；
   空格、中文、全角符号一律拒（文员从 Excel 复制粘贴最常见的错就是带空格或多一位）。 */
const BARCODE_RE = /^[0-9A-Za-z_-]{0,32}$/
const BARCODE_ERR = '条码只能填数字、字母、- 或 _，最多 32 位，且不能带空格'
function isBarcodeOk(v) { return BARCODE_RE.test(String(v == null ? '' : v).trim()) }

/* v805：三档条码（小单位 = 主条码 / 中单位 / 大单位）共用同一份格式口径。
   文员从 Excel 往中、大单位条码框里粘贴同样会带空格或多一位，不该只防主条码。
   ⚠️ 输入框**不要 maxlength**：那会在用户看不见的情况下静默截断（v804 已定原则），
      超长一律在保存时拦下并说明，让人自己决定怎么改。 */
const UNIT_BARCODE_FIELDS = ['medium_barcode', 'large_barcode']
function barcodeErr(k) {
  return k === 'barcode' ? BARCODE_ERR
    : `${FIELD_CN[k] || '条码'}只能填数字、字母、- 或 _，最多 32 位，且不能带空格`
}

/* v804：条码纠错的两条**行内提示**（是提示不是错误 ⇒ 不拦保存、不进错误汇总条）。
   ① 清空：原本有码改成空 ⇒ 扫码、舟谱导入都匹配不到这个商品；
   ② 共码：生产存在多规格共码 / 赠品占位码，属合法业务，必须让文员看见，不能静默放行。
   🔴 v1029（2026-12-17）：② 的文案随行为改了 —— 原来说「扫码会匹配其中一条」，
      一码多品放开后已不成立：扫码会**列出这些商品让你选**（routers/barcode.py），
      报单导入则用名称二次确认、仍多条则跳过并回报（routers/data.py）。
      文案不跟着改，用户会以为系统还是会瞎挑一个。 */
const barcodeClearHint = computed(() => {
  if (isAdd.value) return ''
  const old = String(editBaseline.value?.barcode || '').trim()
  const now = String(editForm.value?.barcode || '').trim()
  return (old && !now) ? '清空后扫码、舟谱导入都匹配不到这个商品，请确认是不是真要清空' : ''
})
const barcodeShareHint = computed(() => {
  const now = String(editForm.value?.barcode || '').trim()
  if (!now || !isBarcodeOk(now)) return ''
  const others = (props.allProducts || []).filter(p =>
    String(p.barcode || '').trim() === now && p.id !== detailTarget.value?.id)
  if (!others.length) return ''
  return `已有 ${others.length} 个商品用这个条码（如「${others[0].name}」）；多规格共码属正常，扫码时会列出这些商品让你选，报单导入会按名称二次确认`
})

/** 弹窗是否「有未保存内容」（关闭时要问一句）。v804 起条码已进 `EDIT_FIELDS`、
 *  `dirtyCount` 能看见；只需额外补上仍只读、由新增单独提交的「厂家编码」。 */
const hasUnsaved = computed(() => isAdd.value
  ? (dirtyCount.value > 0 || !!String(editForm.value.product_code || '').trim())
  : (dirtyCount.value > 0 || priceDirty.value))   // v887：矩阵改动也算未保存
/** 新增时「保存」按钮的可用条件：只要求名称非空（其余字段都有默认值）。 */
const canSaveAdd = computed(() => !!String(editForm.value.name || '').trim())

/* 业务范围三个开关：editForm 里存 0/1 整数，这里用布尔 computed 桥接 checkbox。 */
const canSale = computed({ get: () => Number(editForm.value.can_sale) === 1, set: v => { editForm.value.can_sale = v ? 1 : 0 } })
const canReturn = computed({ get: () => Number(editForm.value.can_return) === 1, set: v => { editForm.value.can_return = v ? 1 : 0 } })
const canPurchase = computed({ get: () => Number(editForm.value.can_purchase) === 1, set: v => { editForm.value.can_purchase = v ? 1 : 0 } })

/* 移动端可见单位：editForm.mobile_order_units 是位掩码（bit0=小/1=中/2=大）。 */
function _setMobileBit(bit, on) {
  const cur = Number(editForm.value.mobile_order_units) || 0
  const mask = 1 << bit
  editForm.value.mobile_order_units = on ? (cur | mask) : (cur & ~mask)
}
const mobileSmall = computed({ get: () => (Number(editForm.value.mobile_order_units) || 0) & 1, set: v => _setMobileBit(0, v) })
const mobileMedium = computed({ get: () => (Number(editForm.value.mobile_order_units) || 0) & 2, set: v => _setMobileBit(1, v) })
const mobileLarge = computed({ get: () => (Number(editForm.value.mobile_order_units) || 0) & 4, set: v => _setMobileBit(2, v) })

/* 默认单位下拉可选项：取该商品当前各档位的单位名（小/中/大）。 */
const unitOptions = computed(() => {
  const f = editForm.value
  const arr = []
  if (f.unit) arr.push(f.unit)
  if (f.medium_unit) arr.push(f.medium_unit)
  if (f.large_unit) arr.push(f.large_unit)
  return arr
})

/* v240：报单默认单位的下拉可选项 = 三档单位（小/中/大）**+ 库里已有的历史值**。
   🔴 为什么要兜底历史值：`order_unit` 在 v240 之前是**手填文本**，生产里有 29 个商品的值
      并不等于任何一档单位名（那批商品档案没录过小单位、unit 落了默认「件」）。
      若只给三档选项，这些已生效的报单单位在下拉里**匹配不到任何 option** ⇒ 界面显示成空白
      （看着像「跟随档案单位」，实际不是）⇒ 用户以为没配、或保存时静默改掉。
      补进列表 ⇒ 看得见、可改回，不静默丢。没有历史孤儿值时行为与「销售默认单位」完全一致。 */
const orderUnitOptions = computed(() => {
  const arr = unitOptions.value
  const v = String(editForm.value.order_unit || '').trim()
  if (v && !arr.includes(v)) arr.push(v)
  return arr
})

/* v683：三个「默认开单单位」配了已不存在的单位名时的提示。
   🔴 为什么只提示、不自动纠正：那可能是用户刚把某个包装层级清空（例如删掉大单位），
      自动改成「跟随档案」会**静默丢掉一条人工决定**；提示出来让人自己定。
   🔴 `order_unit` 不在此列：它历史上有 29 个商品是手填的孤儿值（档案没录过小单位那批），
      那个通道按 v240 的设计允许孤儿值存在并显式列进下拉。 */
const staleUnitWarning = computed(() => {
  const f = editForm.value
  const opts = unitOptions.value
  const pairs = [
    ['采购默认单位', f.default_purchase_unit],
    ['销售默认单位', f.default_sale_unit],
    ['赠送默认单位', f.default_gift_unit],
  ]
  const bad = pairs.filter(([, v]) => {
    const s = String(v || '').trim()
    return s && !opts.includes(s)
  })
  if (!bad.length) return ''
  return bad.map(([lab, v]) => `${lab}「${v}」不是这个商品的单位`).join('；')
    + '。保存会被拒绝，请重选或改成「跟随档案单位」。'
})

/* v887：编辑弹窗「进价」框的回算提示（跟着输入实时变）：`；≈ 9.9 元/桶（1件=10桶）` */
const editFpConv = computed(() => {
  const t = detailTarget.value
  const v = Number(editForm.value?.factory_price) || 0
  const r = _packRatio(t), su = String(t?.unit || '').trim()
  if (!(v > 0) || r <= 1 || !su) return ''
  return `；≈ ${(v / r).toFixed(2)} 元/${su}（1${packUnit(t)}=${r}${su}）`
})

/* ============================ 价格矩阵 ============================ */
// 价格矩阵（按单位档位）：[{level,name,wholesale_price,retail_price,min_price,purchase_price,allow_reprice,allow_view_cost}]
const priceRows = ref([])
/* 🔴 v887：价格矩阵的「基线签名」。矩阵是**独立明细表**（PUT /unit-prices），不在 EDIT_FIELDS 里 ⇒
   改它不会让 `dirtyCount` 变 1 ⇒ 底部「保存」一直是灰的、点不动，`saveEdit` 也只会回一句「没有改动」。
   用户 2026-11-14 的「输入价格后不能保存」就是这么来的（他填的是矩阵里的『进价』）。
   现在矩阵改动也算「未保存改动」，并由**同一个保存按钮**一并落库。 */
const priceBaseline = ref('')
function _priceSig() {
  return (priceRows.value || []).map(r => [
    r.level, String(r.name || ''),
    Number(r.wholesale_price) || 0, Number(r.retail_price) || 0, Number(r.min_price) || 0,
    Number(r.purchase_price) || 0, r.allow_reprice ? 1 : 0, r.allow_view_cost ? 1 : 0,
  ].join('~')).join('|')
}
const priceDirty = computed(() => _priceSig() !== priceBaseline.value)

/* v234 P1：拉取价格矩阵（按单位档位）。先按商品可售档位铺空行，再异步用已有数据覆盖。 */
async function loadUnitPrices(pid) {
  const t = detailTarget.value
  const base = [{ level: 0, name: t?.unit || '小单位' }]
  if (t?.medium_unit) base.push({ level: 1, name: t.medium_unit })
  if (t?.large_unit) base.push({ level: 2, name: t.large_unit })
  priceRows.value = base.map(l => ({ level: l.level, name: l.name, wholesale_price: 0, retail_price: 0, min_price: 0, purchase_price: 0, allow_reprice: true, allow_view_cost: true }))
  try {
    const d = await api('/api/products/' + pid + '/unit-prices')
    const items = d.items || []
    priceRows.value = priceRows.value.map(r => {
      const ex = items.find(x => x.unit_level === r.level)
      if (!ex) return r
      return { ...r, wholesale_price: Number(ex.wholesale_price) || 0, retail_price: Number(ex.retail_price) || 0, min_price: Number(ex.min_price) || 0, purchase_price: Number(ex.purchase_price) || 0, allow_reprice: !!Number(ex.allow_reprice), allow_view_cost: !!Number(ex.allow_view_cost) }
    })
  } catch (e) { /* 价格矩阵为增强项，失败不影响主流程 */ }
  priceBaseline.value = _priceSig()   // v887：拉完（或拉失败）立刻定基线，用户此后的编辑才算「改动」
}

/* v234 P1：保存价格矩阵（整表替换）。独立端点，不走 diff 提交。
   v887：`silent=true` 供 `saveEdit` 复用（底部「保存」要一次性把主档 + 矩阵一起存掉），
   返回是否成功 —— 调用方要能如实说「商品存了、矩阵没存上」，不能只报成功。 */
async function saveUnitPrices(silent = false) {
  const pid = detailTarget.value?.id
  if (!pid) return false
  savingPrices.value = true
  try {
    const rows = priceRows.value.map(r => ({
      unit_level: r.level, unit_name: r.name,
      wholesale_price: Number(r.wholesale_price) || 0, retail_price: Number(r.retail_price) || 0,
      min_price: Number(r.min_price) || 0, purchase_price: Number(r.purchase_price) || 0,
      allow_reprice: r.allow_reprice ? 1 : 0, allow_view_cost: r.allow_view_cost ? 1 : 0,
    }))
    await api('/api/products/' + pid + '/unit-prices', { method: 'PUT', body: { items: rows } })
    priceBaseline.value = _priceSig()        // 存成功才移基线；失败要留成「未保存」让人重试
    if (!silent) toast('价格矩阵已保存', 'ok')
    return true
  } catch (e) {
    toast(e.message || '保存失败', 'err')
    return false
  } finally { savingPrices.value = false }
}

/* ==================== 主数据子表（条码 / 供应商 / 换算 / 按仓补货点） ====================
   ⚠️ 子表都挂在 product_id 上，故**仅编辑模式**有意义（新增态商品还没 id）；
      编辑弹窗「主数据子表」页签在 isAdd 时禁用。
   ⚠️ 端点形态（api() 已对 `data.data` / 裸数组 / {items} 三种信封归一）：
       · 条码    GET  /api/product-barcodes/{pid}        → 裸数组 [{id,barcode,barcode_type}]
                 POST /api/product-barcodes              → {success,id}   body {product_id,barcode,barcode_type}
                 DELETE /api/product-barcodes/{id}
       · 供应商  GET  /api/product-suppliers/{pid}        → 裸数组
                 POST /api/product-suppliers             → {success,id}
                 DELETE /api/product-suppliers/{id}
       · 换算    GET  /api/unit-conversions               → 全量（前端按 product_id 过滤；已删 is_active=0 不返回）
                 POST /api/unit-conversions              DELETE /api/unit-conversions/{id}（软删）
       · 补货点  GET  /api/warehouse-reorder-points/{pid}  POST /api/warehouse-reorder-points（upsert）
   🔴 v979：表体已拆成 components/product/ 下的四个叶子组件；**全部 API 调用留在本组件**
      （写入口收口在一处），子组件只做展示 + emit。四个「新增行」输入态留在本组件
      （条码要先过格式闸，校验失败得保留用户输入），以 `draft` 对象传给子组件读写。 */
const barcodes = ref([])
const productSuppliers = ref([])
const conversions = ref([])
const reorderPoints = ref([])
const supplierOptions = ref([])   // [{id,name}]
const warehouseOptions = ref([])  // [{id,name}]
const subSaving = ref(false)
const subLoaded = ref(false)
const newBarcode = ref({ code: '', type: 'ean13' })
const newSupplier = ref({ supplier_id: '', supplier_sku: '', supplier_price: 0 })
const newConv = ref({ from_unit: '', to_unit: '', ratio: 1 })
const newReorder = ref({ warehouse_id: '', reorder_point: 0, safety_stock: 0 })

async function loadSubOptions() {
  if (supplierOptions.value.length && warehouseOptions.value.length) return
  try {
    const cs = await api('/api/contacts?type=supplier&limit=500')
    supplierOptions.value = (Array.isArray(cs) ? cs : (cs?.items || [])).map(x => ({ id: x.id, name: x.name }))
  } catch (e) { /* 候选是增强项 */ }
  try {
    const ws = await api('/api/warehouses')
    warehouseOptions.value = (Array.isArray(ws) ? ws : []).map(x => ({ id: x.id, name: x.name }))
  } catch (e) { /* 候选是增强项 */ }
}

async function loadSubData(pid) {
  if (!pid) return
  subLoaded.value = true
  const pidN = Number(pid)
  try { barcodes.value = await api('/api/product-barcodes/' + pidN) || [] } catch (e) { barcodes.value = [] }
  try { productSuppliers.value = await api('/api/product-suppliers/' + pidN) || [] } catch (e) { productSuppliers.value = [] }
  try {
    const all = await api('/api/unit-conversions') || []
    const list = Array.isArray(all) ? all : (all.data || [])
    conversions.value = list.filter(c => Number(c.product_id) === pidN)
  } catch (e) { conversions.value = [] }
  try {
    const rp = await api('/api/warehouse-reorder-points/' + pidN) || []
    reorderPoints.value = Array.isArray(rp) ? rp : (rp.data || [])
  } catch (e) { reorderPoints.value = [] }
}

async function addBarcode() {
  const pid = detailTarget.value?.id
  const code = String(newBarcode.value.code || '').trim()
  if (!pid || !code) return
  if (!isBarcodeOk(code)) { toast(BARCODE_ERR, 'err'); return }
  subSaving.value = true
  try {
    await api('/api/product-barcodes', { method: 'POST', body: { product_id: pid, barcode: code, barcode_type: newBarcode.value.type } })
    newBarcode.value.code = ''      // 只清码、不动类型（连续录同类条码不用每次重选）
    barcodes.value = await api('/api/product-barcodes/' + pid) || []
    toast('已添加条码', 'ok')
  } catch (e) { toast(e.message || '添加失败', 'err') }
  finally { subSaving.value = false }
}
async function delBarcode(id) {
  const pid = detailTarget.value?.id
  if (!pid) return
  subSaving.value = true
  try {
    await api('/api/product-barcodes/' + id, { method: 'DELETE' })
    barcodes.value = barcodes.value.filter(b => b.id !== id)
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { subSaving.value = false }
}

async function addSupplier() {
  const pid = detailTarget.value?.id
  const sid = Number(newSupplier.value.supplier_id)
  if (!pid || !sid) return
  subSaving.value = true
  try {
    await api('/api/product-suppliers', { method: 'POST', body: { product_id: pid, supplier_id: sid, supplier_sku: String(newSupplier.value.supplier_sku || '').trim(), supplier_price: Number(newSupplier.value.supplier_price) || 0 } })
    newSupplier.value = { supplier_id: '', supplier_sku: '', supplier_price: 0 }
    productSuppliers.value = await api('/api/product-suppliers/' + pid) || []
    toast('已添加供应商记录', 'ok')
  } catch (e) { toast(e.message || '添加失败', 'err') }
  finally { subSaving.value = false }
}
async function delSupplier(id) {
  const pid = detailTarget.value?.id
  if (!pid) return
  subSaving.value = true
  try {
    await api('/api/product-suppliers/' + id, { method: 'DELETE' })
    productSuppliers.value = productSuppliers.value.filter(s => s.id !== id)
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { subSaving.value = false }
}

async function addConv() {
  const pid = detailTarget.value?.id
  const f = String(newConv.value.from_unit || '').trim()
  const t = String(newConv.value.to_unit || '').trim()
  const r = Number(newConv.value.ratio)
  if (!pid || !f || !t || !(r > 0)) { toast('请填 从单位 / 数量 / 到单位（数量需大于 0）', 'err'); return }
  subSaving.value = true
  try {
    await api('/api/unit-conversions', { method: 'POST', body: { product_id: pid, from_unit: f, to_unit: t, ratio: r } })
    newConv.value = { from_unit: '', to_unit: '', ratio: 1 }
    const all = await api('/api/unit-conversions') || []
    const list = Array.isArray(all) ? all : (all.data || [])
    conversions.value = list.filter(c => Number(c.product_id) === pid)
    toast('已添加换算关系', 'ok')
  } catch (e) { toast(e.message || '添加失败', 'err') }
  finally { subSaving.value = false }
}
async function delConv(id) {
  const pid = detailTarget.value?.id
  if (!pid) return
  subSaving.value = true
  try {
    await api('/api/unit-conversions/' + id, { method: 'DELETE' })
    conversions.value = conversions.value.filter(c => c.id !== id)
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { subSaving.value = false }
}

async function saveReorder(rec) {
  const pid = detailTarget.value?.id
  const wid = Number(rec.warehouse_id)
  if (!pid || !wid) return
  subSaving.value = true
  try {
    await api('/api/warehouse-reorder-points', { method: 'POST', body: { product_id: pid, warehouse_id: wid, reorder_point: Number(rec.reorder_point) || 0, safety_stock: Number(rec.safety_stock) || 0 } })
    toast('已保存按仓补货点', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { subSaving.value = false }
}
async function addReorder() {
  const pid = detailTarget.value?.id
  const wid = Number(newReorder.value.warehouse_id)
  if (!pid || !wid) { toast('请选择仓库', 'err'); return }
  subSaving.value = true
  try {
    await api('/api/warehouse-reorder-points', { method: 'POST', body: { product_id: pid, warehouse_id: wid, reorder_point: Number(newReorder.value.reorder_point) || 0, safety_stock: Number(newReorder.value.safety_stock) || 0 } })
    newReorder.value = { warehouse_id: '', reorder_point: 0, safety_stock: 0 }
    reorderPoints.value = await api('/api/warehouse-reorder-points/' + pid) || []
    toast('已保存按仓补货点', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { subSaving.value = false }
}

/* ============================ 打开 / 保存 / 关闭 ============================ */

/** 打开编辑弹窗：把该商品的值拷两份 —— `editForm`（可变）+ `editBaseline`（diff 基线，不动）。
 *
 *  ⚠️ 数值字段**为 0 时渲染成空框**（而不是「0」）：这样用户一眼能分清「没设」与「有值」，
 *  也与本弹窗的「留空 = 清空」语义一致（想清掉就把框清空）。placeholder 里写了 0/示例，
 *  所以空框不会被误读成「这个字段不存在」。
 *  ⚠️ 进价框显示的是**存储值**（`factory_price`）而不是列表列那个 `fpEff()` 解析值 —— 列表里
 *  「取进价 3.5」说的是「factory_price 没单独录，按口径用 purchase_price」，若在这里显示 3.5，
 *  用户会以为已录，保存时也会把 0 写成 3.5。 */
function openDetail(p) {
  formMode.value = 'edit'          // v689：与新增共用同一弹窗，切回编辑模式
  const f = {}, b = {}
  for (const k of EDIT_FIELDS) {
    let v
    if (EDIT_NUM_FIELDS.has(k)) {
      const n = Number(p[k])
      v = (isFinite(n) && n > 0) ? String(n) : ''
    } else {
      v = p[k] == null ? '' : String(p[k])
    }
    f[k] = v
    b[k] = _norm(k, v)
  }
  editForm.value = f
  editBaseline.value = b
  saving.value = false
  confirmActive.value = false
  confirmDiscard.value = false
  errors.value = {}
  showChanges.value = false
  changesLoaded.value = false
  changesList.value = []
  tab.value = 'base'            // v234：每次打开回到第一个 Tab
  /* v241：打开后把焦点移进弹窗 —— 否则焦点仍在页面背景，
     ① Esc 键（绑在弹窗根元素上）收不到；② 键盘用户要 Tab 很久才走到表单。 */
  nextTick(() => editModal.value?.focus())
  loadUnitPrices(p.id)         // v234 P1：异步拉价格矩阵（铺空行后覆盖）
  loadSubOptions(); loadSubData(p.id)  // v855 W1：异步拉主数据子表（仅编辑态有 product_id）
}

/** 新增时的空表单 —— 字段清单与编辑**完全一致**（同一个 `editForm` 结构），
 *  再按 `products` 表的列默认值预填。预填值来自生产 schema 实查（不是猜）：
 *  `can_sale/can_return/can_purchase=1`、`mobile_order_units=7`、`min_order_qty=1`、`unit='件'`。
 *  ⚠️ `product_code` 不在 `EDIT_FIELDS` 里（上游同步、编辑只读），
 *     但新增必须能填 ⇒ 单独挂在这份表单对象上，提交时单独带。 */
function emptyAddForm() {
  const f = {}
  for (const k of EDIT_FIELDS) f[k] = ''
  f.can_sale = 1
  f.can_return = 1
  f.can_purchase = 1
  f.mobile_order_units = 7
  f.min_order_qty = 1
  f.unit = '件'
  f.product_code = ''
  return f
}

function openAdd() {
  formMode.value = 'add'
  const f = emptyAddForm(), b = {}
  for (const k of EDIT_FIELDS) b[k] = _norm(k, f[k])
  editForm.value = f
  editBaseline.value = b
  saving.value = false
  confirmActive.value = false
  confirmDiscard.value = false
  errors.value = {}
  showChanges.value = false
  changesLoaded.value = false
  changesList.value = []
  tab.value = 'base'
  rebuildPriceRows()                 // 价格矩阵先铺「小单位」一行，填了中/大单位会自动增行
  nextTick(() => editModal.value?.focus())
}

/** 按当前三档单位名重建价格矩阵行（同 level 已填的数值保留）。
 *  新增模式下单位名是边填边变的，行名要跟着变，否则矩阵里永远是「件」。 */
function rebuildPriceRows() {
  const f = editForm.value || {}
  const prev = new Map((priceRows.value || []).map(r => [r.level, r]))
  const specs = [{ level: 0, name: String(f.unit || '').trim() || '小单位' }]
  if (String(f.medium_unit || '').trim()) specs.push({ level: 1, name: String(f.medium_unit).trim() })
  if (String(f.large_unit || '').trim()) specs.push({ level: 2, name: String(f.large_unit).trim() })
  priceRows.value = specs.map(s => {
    const p = prev.get(s.level)
    return p
      ? { ...p, name: s.name }
      : { level: s.level, name: s.name, wholesale_price: 0, retail_price: 0, min_price: 0, purchase_price: 0, allow_reprice: true, allow_view_cost: true }
  })
}

/* 新增模式下单位名变化 ⇒ 矩阵行跟着变（编辑模式由 `loadUnitPrices` 拉库，不在这里动）。
   v979：原来还要判 `detailOpen` —— 组件只在打开时才存在，这个条件已无意义，去掉。 */
watch(() => [editForm.value.unit, editForm.value.medium_unit, editForm.value.large_unit], () => {
  if (isAdd.value) rebuildPriceRows()
})

/** 关闭弹窗。有未保存改动时**提示一次**再关 —— 不静默丢弃（用户会以为存上了），
 *  也不挡着不让人关。
 *
 *  v241：此前**任何**关闭入口（点遮罩 / 点取消 / 点 X）都会直接丢弃未保存改动，
 *  只在事后 toast「已放弃 N 处」—— 提示是马后炮，改动已经没了。遮罩是全屏区域，
 *  误触概率最高。改为：有改动时第一次触发只进入**内联确认态**（不关闭），
 *  与「停用商品」同一套交互，不叠第二层弹窗。
 *  v979：遮罩在父组件那层，通过 defineExpose 的 tryClose() 转进来，
 *  保证「有改动先确认」这套逻辑仍然只有一处。
 *  ⚠️ `quiet` 只给「保存成功后自己关窗」用：那条路径上表单里当然还填着东西，
 *     但**那是已经存进去的值**，不是「被放弃的改动」，说成「已放弃」是误报。 */
function tryClose(force, quiet = false) {
  if (saving.value) return                    // 保存进行中不给关，避免半途状态
  if (hasUnsaved.value && !force) { confirmDiscard.value = true; return }
  if (hasUnsaved.value && !quiet) toast(isAdd.value
    ? '已放弃这次新增'
    : `已放弃 ${dirtyCount.value} 处未保存的改动`, 'warn')
  confirmActive.value = false
  confirmDiscard.value = false
  errors.value = {}
  emit('close')
}

/** 保存：**只提交改动过的字段**（diff）。
 *
 *  三处在发出请求前必须拦住（拦住 = 不发请求，与后端「宁可不写、不写脏」同向）：
 *   ① **商品名称为空** —— `products.name` 是 NOT NULL，但**空串不是 NULL**，SQLite 会照收 ⇒
 *      库里会出现无名商品（而它会出现在报单/小程序里）。后端也已补同一道闸（双保险）。
 *   ② **到货周期非法** —— 走 `utils/arrival.js` 同一份规则（上界与后端 `_ATD_MAX` 同值）。
 *   ③ **数值为负 / 非数字** —— `type=number` 只在 DOM 层拦得住「字母」，拦不住负数与越界。 */
async function saveEdit() {
  const p = detailTarget.value
  if (!p) return
  const f = editForm.value, b = editBaseline.value
  const body = {}
  for (const k of EDIT_FIELDS) {
    const nv = _norm(k, f[k])
    if (nv === b[k]) continue                 // 没动过 → 不进 body（这就是 diff）
    body[k] = nv
  }
  if (!Object.keys(body).length && !priceDirty.value) { toast('没有改动', 'warn'); return }
  /* 🔴 v887：原来这里是 `if (!Object.keys(body).length) { toast('没有改动'); return }` ——
     矩阵改动不在 body 里（它是独立明细表），于是「只在矩阵里填了价」的用户点保存
     只会得到一句「没有改动」，看起来就是**存不进去**（2026-11-14 生产实测报障）。
     现在两条改动各自独立判断，矩阵改动照样能保存。 */

  /* v241：由「遇到第一个错误就 return + toast」改为**收集全部错误** ——
     ① 一次把所有问题都标红，用户不用改一次点一次保存；
     ② 错误挂到字段上（红框 + 框下文案）而不是只飘一条 toast；
     ③ 自动切到第一个出错字段所在的 Tab 并聚焦（跨 Tab 时 toast 完全找不到目标）。 */
  const errs = {}
  if ('name' in body && !String(body.name).trim()) errs.name = '商品名称不能为空'
  if ('barcode' in body && !isBarcodeOk(body.barcode)) errs.barcode = BARCODE_ERR
  for (const k of UNIT_BARCODE_FIELDS) {
    if (k in body && !isBarcodeOk(body[k])) errs[k] = barcodeErr(k)   // v805：三档条码同一份格式闸
  }
  if ('arrival_lead_days' in body) {
    const r = parseArrivalDays(body.arrival_lead_days)
    if (!r.ok) errs.arrival_lead_days = `请填 0~${ARRIVAL_MAX} 之间的整数（留空或 0 = 取消设置）`
    else body.arrival_lead_days = r.value
  }
  for (const k of EDIT_NUM_FIELDS) {
    if (k in body && (!isFinite(body[k]) || body[k] < 0)) errs[k] = '不能是负数或非数字'
  }
  if (Object.keys(errs).length) {
    errors.value = errs
    await focusField(Object.keys(errs)[0])
    toast('请先修正标红的字段', 'err')
    return
  }
  saving.value = true
  /* 🔴 v979：关窗**必须放在 finally 里**（保存成功后置位、finally 复位 saving 后再关）。
     踩过的坑：直接在 try 里 `tryClose(true)`，而 tryClose 开头有 `if (saving.value) return`
     —— 那一刻 saving 还是 true ⇒ 请求 200、toast「已保存」也弹了，弹窗却纹丝不动，
     用户只会认为「保存没反应」。这是拆分弹窗时新引入的，老代码是父级直接 `detailOpen=false`。 */
  let closeAfterSave = false
  try {
    const priceWasDirty = priceDirty.value
    // v887：主档没有任何字段改动时**不发 PUT**（发空 body 会被后端当空更新，白写一条留痕）
    const res = Object.keys(body).length
      ? await api('/api/products/' + p.id, { method: 'PUT', body })
      : null
    // 就地更新列表行 + 全量索引：切页回来、后续金额/补价计算都读到新值
    Object.assign(p, body)
    /* v979：基线跟着挪 —— 不挪的话「已保存」之后 dirtyCount 仍是 1，
       关窗时 tryClose 会误报「已放弃 N 处未保存的改动」（老代码直接关窗，看不见这个）。 */
    for (const k of Object.keys(body)) b[k] = body[k]
    const hit = (props.allProducts || []).find(x => x.id === p.id)
    if (hit) Object.assign(hit, body)
    // v887：矩阵改动一并落库（独立端点），失败要**分开说**，不能报「都存上了」
    const priceOk = priceWasDirty ? await saveUnitPrices(true) : true
    // v804：合法共码（多规格 / 赠品占位码）后端放行但回执带提示 ⇒ 一定要让文员看见
    const parts = []
    const nFields = Object.keys(body).length
    if (nFields) parts.push(`${nFields} 处字段`)
    if (priceWasDirty) parts.push(priceOk ? '价格矩阵' : '价格矩阵（失败）')
    const savedMsg = parts.length ? `已保存 ${parts.join(' + ')}` : '已保存'
    if (!priceOk) {
      toast('商品字段已保存，但价格矩阵没存上 —— 请再点一次保存重试', 'err')
    } else {
      toast(res?.barcode_warning ? `${savedMsg}；${res.barcode_warning}` : savedMsg,
        res?.barcode_warning ? 'warn' : 'ok')
    }
    if (nFields && changesLoaded.value) loadChanges(p.id)   // 记录已展开 → 顺手刷新
    /* 父组件要跟着动的三件事：品牌候选可能新增 / 停用会改变缺进价计数口径。
       一律上报，不在本组件里直接调父级函数。 */
    emit('saved', { body })
    closeAfterSave = priceOk          // 矩阵没存上就**别关窗**，让人能重试
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally {
    saving.value = false
    if (closeAfterSave) tryClose(true, true)
  }
}

/** 停用 / 启用（`v` = 1 启用 / 0 停用）。
 *
 *  ⚠️ 走同一个 `PUT /api/products/{id}`（`is_active` 本就在 `product_update` 白名单里）。
 *  ⚠️ 停用是**有业务后果**的动作：该商品会从报单导入与小程序报单的可选列表里消失
 *     （既有单据不受影响）⇒ 故用内联二次确认，不做一键直通。 */
async function applyActive(v) {
  const p = detailTarget.value
  if (!p) return
  savingActive.value = true
  try {
    await api('/api/products/' + p.id, { method: 'PUT', body: { is_active: v } })
    p.is_active = v
    const hit = (props.allProducts || []).find(x => x.id === p.id)
    if (hit) hit.is_active = v
    toast(v === 0
      ? '已停用 —— 该商品不再出现在报单与小程序的可选列表'
      : '已启用 —— 该商品重新可选', 'ok')
    confirmActive.value = false
    emit('saved', { body: { is_active: v } })   // 父组件据此重算「缺进价」计数（只算启用商品）
    if (changesLoaded.value) loadChanges(p.id)
  } catch (e) { toast(e.message || '操作失败', 'err') }
  finally { savingActive.value = false }
}

/** 展开/收起修改记录：**首次展开才请求**；展开后把记录区滚进视野。
 *
 *  ⚠️ 最后那步 `scrollIntoView` 不是装饰 —— 弹窗内容比视口长（14 字段 + 状态 + 记录），
 *  记录区在底部，用户点「展开」时它往往在视口外 ⇒「点了展开却什么都没出现」，
 *  看起来就像**没有记录**（v184c 首轮真机截图正是如此）。这个动作让「打开」的结果立刻可见。 */
async function toggleChanges() {
  showChanges.value = !showChanges.value
  if (!showChanges.value) return
  if (!changesLoaded.value) await loadChanges(detailTarget.value?.id)
  await nextTick()      // 记录区可能刚由 v-if 挂载出来，要等这一拍才拿得到元素
  if (logBox.value && logBox.value.scrollIntoView) {
    logBox.value.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
}

/** 拉商品修改记录（字段级留痕）。
 *  ⚠️ 后端 `GET /api/products/{pid}/changes` 直接返回 **数组**（与本仓销售订单那个返回
 *  `{changes:[...]}` 的端点**形态不同**）—— 这里两种都兼容，免得换个端点就静默空白。 */
async function loadChanges(pid) {
  if (!pid) return
  changesLoading.value = true
  try {
    const d = await productsApi.changes(pid)
    changesList.value = Array.isArray(d) ? d : (d && d.changes) || []
    changesLoaded.value = true
  } catch (e) { toast(e.message || '修改记录加载失败', 'err') }
  finally { changesLoading.value = false }
}

/** 新增校验：**全量**判（编辑那边只判 diff 过的字段 —— 存量脏值不该挡住无关保存）。 */
function validateAdd() {
  const f = editForm.value
  const errs = {}
  if (!String(f.name || '').trim()) errs.name = '商品名称不能为空'
  if (!isBarcodeOk(f.barcode)) errs.barcode = BARCODE_ERR   // v804：新增也要过同一份格式闸
  for (const k of UNIT_BARCODE_FIELDS) {
    if (!isBarcodeOk(f[k])) errs[k] = barcodeErr(k)         // v805：中 / 大单位条码一并校验
  }
  const r = parseArrivalDays(f.arrival_lead_days)
  if (!r.ok) errs.arrival_lead_days = `请填 0~${ARRIVAL_MAX} 之间的整数（留空或 0 = 不设置）`
  for (const k of EDIT_NUM_FIELDS) {
    const raw = String(f[k] ?? '').trim()
    if (raw === '') continue
    const n = Number(raw)
    if (!isFinite(n) || n < 0) errs[k] = '不能是负数或非数字'
  }
  return errs
}

/** 新增保存：`POST /api/products` —— 走 `product_create`，**28 个字段全支持**。
 *
 *  🔴 为什么不再走 `bulk-upsert`（v689 换掉）：那个端点是「条码→名称 upsert」的批量语义，
 *     只认 17 个列，且**同名即更新别人那行**。三个后果都在生产踩过：
 *       ① 进价被清零（v226）、② 到货周期被清零（v184b）、③ 报单单位被清空（v233）——
 *       根因全是「空值也跟着覆盖」。而 `products.name` 本来就**没有唯一索引**
 *       （生产已有 130 组同名商品），所以「同名=同一条」这个前提根本不成立。
 *     ⇒ 新增就老老实实新建一条；要改已有商品走「编辑」（那里是 diff 提交，只写改过的字段）。 */
async function saveAdd() {
  const errs = validateAdd()
  if (Object.keys(errs).length) {
    errors.value = errs
    await focusField(Object.keys(errs)[0])
    toast('请先修正标红的字段', 'err')
    return
  }
  const f = editForm.value
  saving.value = true
  let closeAfterSave = false      // v979：同 saveEdit —— 关窗要等 saving 复位，否则被守卫挡住
  try {
    const body = {}
    for (const k of EDIT_FIELDS) body[k] = _norm(k, f[k])
    body.unit = body.unit || '件'
    body.barcode = String(f.barcode || '').trim()
    body.product_code = String(f.product_code || '').trim()
    const r = await api('/api/products', { method: 'POST', body })
    const pid = Number(r?.id) || 0
    // 价格矩阵：整表替换端点要 pid，故只能建完再写；失败不回滚商品（商品已建档是既成事实），
    // 但要**说清楚哪一半没成**，不能让用户以为全存上了。
    const priced = (priceRows.value || []).some(r0 =>
      Number(r0.wholesale_price) || Number(r0.retail_price) || Number(r0.min_price) || Number(r0.purchase_price))
    if (pid && priced) {
      try {
        await api('/api/products/' + pid + '/unit-prices', {
          method: 'PUT',
          body: {
            items: priceRows.value.map(r0 => ({
              unit_level: r0.level, unit_name: r0.name,
              wholesale_price: Number(r0.wholesale_price) || 0, retail_price: Number(r0.retail_price) || 0,
              min_price: Number(r0.min_price) || 0, purchase_price: Number(r0.purchase_price) || 0,
              allow_reprice: r0.allow_reprice ? 1 : 0, allow_view_cost: r0.allow_view_cost ? 1 : 0,
            })),
          },
        })
      } catch (e2) {
        toast('商品已建档，但价格矩阵没存上：' + (e2.message || '未知错误'), 'warn')
      }
    }
    toast(`已新增商品「${body.name}」`, 'ok')
    /* 新增成功 = 数据确实变了：父组件要 loadProducts + refreshProductIndex()。
       先上报再关窗（关窗会卸载本组件，之后 emit 就没意义了）。 */
    emit('saved', { created: true })
    closeAfterSave = true
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally {
    saving.value = false
    if (closeAfterSave) tryClose(true, true)
  }
}

/** 底部「保存」的唯一入口：按模式分流（模板只绑这一个，免得两套按钮又漂移）。 */
async function saveForm() {
  return isAdd.value ? await saveAdd() : await saveEdit()
}

/* 挂载即初始化：由父组件的 `v-if="editOpen"` 控制，每次打开都是全新实例
   ⇒ 不需要（也不能）在关窗时清状态。 */
onMounted(() => {
  if (props.mode === 'add') openAdd()
  else openDetail(props.target)
  loadProductTags()
  loadUnitSuggest()
  loadCatOptions()
})

/* 父组件的遮罩点击要能走到「有改动先确认」这套逻辑 ⇒ 只暴露这一个入口。
   不把 detailOpen 再抄一份到父级：那会变成两个开关说同一件事，迟早不同步。 */
defineExpose({ tryClose, openPriceTab })
</script>

<template>
  <!-- v990：fullPage=true 时切换为全屏编辑页（对标舟谱）。内部 5 组页签/子表/价格轨迹
       一行不改，只换外层骨架，风险面最小。 -->
  <div class="pa-modal pa-edit" :class="{ 'pa-full': fullPage }" role="dialog" aria-modal="true"
       aria-labelledby="pa-edit-title" tabindex="-1" ref="editModal" @keydown.esc="tryClose()">
    <div class="pa-modal-hd">
      <b id="pa-edit-title">{{ isAdd ? '新增商品' : '编辑商品 · ' + (detailTarget?.name || '') }}</b>
      <button class="pa-x" :title="fullPage ? '返回列表' : '关闭'" @click="tryClose()">
        <Icon :name="fullPage ? 'chevron-left' : 'close'"/>
      </button>
    </div>
    <div class="pa-modal-body">
      <p class="pa-tip" v-if="isAdd">四个页签按需填，只填必填（商品名称）也能建档。留空的数值 = 用默认值，不会变成 0。</p>
      <p class="pa-tip" v-else>改哪个字段就只提交哪个 —— 没动过的字段不会被覆盖，也不会产生多余的修改记录。</p>

      <!-- v241：校验错误汇总条。字段级错误（红框 + 框下文案）覆盖名称与到货周期；
           其余数值字段分散在 3 个 Tab，用这条统一列出并**可点击跳转** ——
           否则用户在「价格」Tab 填错了，提示却在看不见的地方。 -->
      <div v-if="errorList.length" class="pa-errbar" role="alert">
        <span class="pa-errbar-hd">有 {{ errorList.length }} 处需要修正：</span>
        <button v-for="e in errorList" :key="e.key" type="button" class="pa-errbar-item" @click="focusField(e.key)">
          {{ e.label }}：{{ e.msg }}
        </button>
      </div>

      <!-- v241：改用**全局** .main-tabs / .main-tab（variables.css 注释明确「全站唯一一份」）。
           此前自造的 pa-tabs/pa-tab **全仓零 CSS 定义** ⇒ 退化成浏览器默认按钮。
           role="tablist"/"tab" + aria-selected：屏幕阅读器才能知道这是 Tab 组、当前在哪一页。 -->
      <div class="main-tabs" role="tablist" aria-label="商品资料分区">
        <button type="button" class="main-tab" role="tab" :aria-selected="tab==='base'" :class="{on: tab==='base'}" @click="tab='base'">基本信息</button>
        <button type="button" class="main-tab" role="tab" :aria-selected="tab==='pack'" :class="{on: tab==='pack'}" @click="tab='pack'">包装单位</button>
        <button type="button" class="main-tab" role="tab" :aria-selected="tab==='price'" :class="{on: tab==='price'}" @click="tab='price'">价格</button>
        <button type="button" class="main-tab" role="tab" :aria-selected="tab==='stock'" :class="{on: tab==='stock'}" @click="tab='stock'">库存效期</button>
        <!-- v855 W1：主数据子表（条码/供应商/换算/按仓补货点）。仅编辑模式可用：子表挂在 product_id 上，新增态还没 id。 -->
        <button type="button" class="main-tab" role="tab" :aria-selected="tab==='sub'" :class="{on: tab==='sub'}" :disabled="isAdd" :title="isAdd ? '先保存商品才能维护子表' : ''" @click="tab='sub'">主数据子表</button>
      </div>

      <!-- Tab 1 基本信息 -->
      <div v-show="tab==='base'" class="tab-pane">
        <div class="pa-form">
          <!-- v241：必填标识从「纯视觉星号」升级为可访问 —— aria-required + aria-invalid +
               字段级错误文案（此前校验失败只有 toast，用户不知道错在哪个框）。 -->
          <label class="pa-f">
            <span>商品名称 <i aria-hidden="true">*</i></span>
            <input v-model="editForm.name" class="input" data-f="name" :class="{err: !!errors.name}"
                   aria-required="true" :aria-invalid="!!errors.name" aria-describedby="err-name" placeholder="必填">
            <span id="err-name" class="field-err" v-if="errors.name">{{ errors.name }}</span>
          </label>
          <label class="pa-f"><span>规格</span><input v-model="editForm.spec" class="input" placeholder="如 200g×12"></label>
          <!-- v240：报单默认单位已从本 Tab 迁到「包装单位」Tab 的「默认单位」区块（与销售默认单位同排），
               字段仍是 `products.order_unit`（v233 落地的报单单位真身），只是控件由手填文本改为下拉。 -->
          <!-- T1：分类从手填改下拉（取值来自「档案管理 › 商品相关 › 销售类目」）。
               拉不到类目表时退回文本框 —— 退化，不是报错。 -->
          <label class="pa-f">
            <span>分类<span class="pa-hint">{{ catReady ? '从销售类目里选' : '类目表暂不可用，可手填' }}</span></span>
            <select v-if="catReady" v-model="editForm.category" class="input" data-f="category"
                    aria-label="分类">
              <option value="">（不选）</option>
              <option v-if="catLegacy" :value="catLegacy">{{ catLegacy }}（不在分类表里，建议改选）</option>
              <option v-for="c in catOptions" :key="c.value" :value="c.value">{{ c.label }}</option>
            </select>
            <input v-else v-model="editForm.category" class="input" data-f="category" placeholder="如 液态奶">
          </label>
          <!-- v804：条码放开编辑 —— 文员建档时输错一位就得能改，锁死只会逼出重复档案。
               新增 / 编辑共用同一个 v-model（不再分 isAdd 两套控件），改动走 diff 提交，
               只有真改过才进 PUT body；字段级修改记录由后端 log_product_changes 留痕。 -->
          <label class="pa-f"><span>条码<span class="pa-hint">{{ isAdd ? '选填，扫码与导入靠它匹配' : '填错可在这里改' }}</span></span>
            <input v-model="editForm.barcode" class="input" data-f="barcode"
                   :class="{err: !!errors.barcode}" :aria-invalid="!!errors.barcode"
                   aria-describedby="err-barcode" placeholder="选填；留空则不参与扫码匹配">
            <span id="err-barcode" class="field-err" v-if="errors.barcode">{{ errors.barcode }}</span>
            <span class="pa-bc-note" v-if="barcodeClearHint">{{ barcodeClearHint }}</span>
            <span class="pa-bc-note" v-if="barcodeShareHint">{{ barcodeShareHint }}</span>
          </label>
          <label class="pa-f"><span>厂家编码<span class="pa-hint">{{ isAdd ? '选填' : '不可改' }}</span></span>
            <input v-if="isAdd" v-model="editForm.product_code" class="input" data-f="product_code" placeholder="选填，上游厂家编码">
            <input v-else :value="detailTarget?.product_code || '—'" class="input" readonly aria-readonly="true" title="厂家编码由上游同步，不可修改">
          </label>
          <!-- 2026-12-12：品牌候选原来靠 `<input list="pa-brand-list">`，而那个候选清单节点
               **不在本组件里**，它挂在 `ProductArchive.vue` 的模板底部（另一个 1500 多行的
               页面文件），意味着：本弹窗被别的页面复用时品牌候选会静默消失，且「组件依赖父页
               模板里某个全局 id」这种耦合查起来极难。现在改成读本组件已有的 `brandOptions`
               prop（来源 `/api/brands`，ProductArchive 已在传），跨文件耦合就此解除。 -->
          <label class="pa-f"><span>品牌<span class="pa-hint">保存时自动归一</span></span>
          <SuggestInput v-model="editForm.brand" :options="brandOptions" placeholder="可手填或选已有"
                        list-label="品牌候选"
                        empty-text="品牌档案里还没有品牌，可直接输入"
                        error-text="品牌候选读取失败，可直接输入" /></label>
          <!-- v1020：分厂 —— 品牌下更细的发货工厂。同一品牌可由不同工厂分别发货、需分开下单。
               预报页「分厂」筛选按钮按这个值筛行 + 复制报单，所以同一厂的商品要填**完全一样**的字符串。
               文本字段（非数值），留空 = 未分厂（筛选时归入"未设置"档）。候选值由预报页从本期已有值自动汇总，
               这里不另立接口，纯手填（同"别名"），避免为一次性小字段引入额外的档案表与维护负担。 -->
          <label class="pa-f"><span>分厂<span class="pa-hint">同一品牌下的发货工厂，用于预报页分开下单；同厂填相同文字</span></span><input v-model="editForm.factory" class="input" data-f="factory" placeholder="如 蒙牛低温一厂 / 焦作厂"></label>
          <label class="pa-f"><span>别名<span class="pa-hint">逗号分隔的俗称，用于智能匹配</span></span><input v-model="editForm.alias" class="input" placeholder="如 纯甄,蒙牛纯甄"></label>
          <!-- v983（S4）：商品标签 —— 与「客户标签」共用一套字典（tag_definitions.tag_type='product'），
               不另立第二份打标。保存时按逗号文本写回 products.tags（后端白名单已放行）。 -->
          <div class="pa-f pa-f-full" role="group" aria-labelledby="lbl-tags">
            <span id="lbl-tags">标签<span class="pa-hint">用于列表筛选；在「档案管理 › 往来相关 › 标签维护」维护</span></span>
            <div class="tag-pick" v-if="productTags.length">
              <button v-for="t in productTags" :key="t.id" type="button"
                      class="tag-chip" :class="{ on: selectedTags.includes(t.name) }"
                      :aria-pressed="selectedTags.includes(t.name)"
                      @click="toggleTag(t.name)">{{ t.name }}</button>
            </div>
            <span v-else class="pa-bc-note">还没有商品标签。到「档案管理 › 往来相关 › 标签维护」建一个（适用对象选「商品」），回来就能勾。</span>
          </div>
          <!-- v234 P1：业务范围控制 —— 该商品可用于哪些业务。三个开关独立，默认都开。 -->
          <!-- v241：role="group" + aria-labelledby —— 三个复选框是**一组**（属于同一个语义单元），
               不加分组时屏幕阅读器只会念出三个孤立的「可销售/可退货/可采购」。
               用 role=group 而非 <fieldset>：后者在 flex/grid 容器里各浏览器渲染不一致。 -->
          <div class="pa-f pa-f-full" role="group" aria-labelledby="lbl-scope">
            <span id="lbl-scope">业务范围<span class="pa-hint">控制该商品可用于哪些业务</span></span>
            <div class="check-group">
              <label class="check-item"><input type="checkbox" v-model="canSale"> 可销售</label>
              <label class="check-item"><input type="checkbox" v-model="canReturn"> 可退货</label>
              <label class="check-item"><input type="checkbox" v-model="canPurchase"> 可采购</label>
            </div>
          </div>
          <label class="pa-f"><span>顺序号<span class="pa-hint">列表/报单排序，越小越靠前；0 = 不指定</span></span><input v-model="editForm.order_seq" class="input" type="number" min="0" step="1" placeholder="0"></label>
          <label class="pa-f"><span>起订量<span class="pa-hint">一次最少订多少（件）</span></span><input v-model="editForm.min_order_qty" class="input" type="number" min="0" step="1" placeholder="0"></label>
        </div>
      </div>

      <!-- Tab 2 包装单位 -->
      <div v-show="tab==='pack'" class="tab-pane">
        <!-- 单位档案入口（老板 2026-11-22：单位档案要在弹窗里有入口）。
             分工：单位**名字**从这边的「单位档案」挑（同一份字典，三档输入框都可选）；
             **换算比**仍在下面三张卡片里填 —— 那是全站唯一权威，不在单位档案里改。 -->
        <div class="pa-unit-entry">
          <span class="pa-unit-entry-tx">单位名可以从「单位档案」里挑；<b>换算比</b>在下面三张卡片里填。</span>
          <button type="button" class="btn btn-ghost btn-sm" @click="unitDictOpen = true">单位档案</button>
        </div>
        <!-- 🔴 2026-12-11：这里原来是一个原生候选清单节点（`datalist`，id=`pa-unit-suggest`），
             三档单位名共用。删掉它的原因（真机取证，不是审美问题）：
               ① 原生 datalist 的过滤是浏览器固有行为 —— 小单位默认值「件」一进框，
                  聚焦后候选就只剩「件」一条（用户报的「下拉只有件」正是这个，
                  字典本身有 10 条、接口 200）。它做到"聚焦即全量"这件事，没有开关。
               ② 原生弹窗是浏览器私有 UI，CSS 与主题变量都改不到 ⇒ 浅色模式下按
                  操作系统深色模式渲染成黑底。
             现在改成通用自绘组件 `SuggestInput`：聚焦无条件全量、输入按包含过滤、
             匹配不到也不拦自由输入。三档各自一个实例（候选池共享同一份字典）。 -->
        <!-- 小单位（基础单位）卡片 -->
        <div class="sub-card">
          <div class="sub-card-hd">小单位（基础单位）</div>
          <div class="pa-form">
            <label class="pa-f"><span>单位名</span>
              <SuggestInput v-model="editForm.unit" :options="unitSuggest" :loading="unitSuggestLoading"
                            :load-error="unitSuggestError" placeholder="件" list-label="单位候选"
                            empty-text="单位档案里还没有单位，可直接输入"
                            error-text="单位档案读取失败，可直接输入" /></label>
            <label class="pa-f"><span>条码</span><input :value="editForm.barcode || '—'" class="input" readonly aria-readonly="true" title="小单位条码就是这个商品的条码，在「基本信息」页签填或改"></label>
            <label class="pa-f"><span>换算比</span><input class="input" value="1" readonly aria-readonly="true" title="小单位是基准单位，换算比恒为 1"></label>
          </div>
        </div>
        <!-- 中单位卡片 -->
        <div class="sub-card">
          <div class="sub-card-hd">中单位</div>
          <div class="pa-form">
            <label class="pa-f"><span>中单位名<span class="pa-hint">如 条 / 组 / 板；留空 = 无中单位层级</span></span>
              <SuggestInput v-model="editForm.medium_unit" :options="unitSuggest" :loading="unitSuggestLoading"
                            :load-error="unitSuggestError" maxlength="8" placeholder="如 条" list-label="中单位候选"
                            empty-text="单位档案里还没有单位，可直接输入"
                            error-text="单位档案读取失败，可直接输入" /></label>
            <label class="pa-f"><span>中单位条码<span class="pa-hint">选填，扫中包装码用</span></span>
              <input v-model="editForm.medium_barcode" class="input" data-f="medium_barcode"
                     :class="{err: !!errors.medium_barcode}" :aria-invalid="!!errors.medium_barcode"
                     aria-describedby="err-medium_barcode" placeholder="选填">
              <span id="err-medium_barcode" class="field-err" v-if="errors.medium_barcode">{{ errors.medium_barcode }}</span>
            </label>
            <label class="pa-f"><span>换算比<span class="pa-hint">1 中单位 = ? 个小单位</span></span><input v-model="editForm.medium_ratio" class="input" type="number" min="0" step="1" placeholder="如 5"></label>
          </div>
        </div>
        <!-- 大单位卡片 -->
        <div class="sub-card">
          <div class="sub-card-hd">大单位</div>
          <div class="pa-form">
            <label class="pa-f"><span>大单位名<span class="pa-hint">如 件 / 箱；留空 = 无大单位层级</span></span>
              <SuggestInput v-model="editForm.large_unit" :options="unitSuggest" :loading="unitSuggestLoading"
                            :load-error="unitSuggestError" maxlength="8" placeholder="如 件" list-label="大单位候选"
                            empty-text="单位档案里还没有单位，可直接输入"
                            error-text="单位档案读取失败，可直接输入" /></label>
            <label class="pa-f"><span>大单位条码<span class="pa-hint">选填，扫箱码用</span></span>
              <input v-model="editForm.large_barcode" class="input" data-f="large_barcode"
                     :class="{err: !!errors.large_barcode}" :aria-invalid="!!errors.large_barcode"
                     aria-describedby="err-large_barcode" placeholder="选填">
              <span id="err-large_barcode" class="field-err" v-if="errors.large_barcode">{{ errors.large_barcode }}</span>
            </label>
            <label class="pa-f"><span>换算比<span class="pa-hint">1 大单位 = ? 个小单位</span></span><input v-model="editForm.large_ratio" class="input" type="number" min="0" step="1" placeholder="如 40"></label>
          </div>
        </div>
        <!-- v683：本节由「默认单位」更名为**默认开单单位**，并说清它真正的作用。
             🔴 为什么改名：这三个字段自 v234 起就有控件、能保存，但**没有任何建单页
                读过它们**（生产非空值 0 条 ⇒ 等于没人用过、也没人发现不生效）。
                v683 起它们决定"开单时单位下拉默认选中哪一档"，是本轮改造的落点。
             空 = 跟随档案单位（再由后端按单据类型回退：采购回大包装、退货回小单位）。 -->
        <div class="sub-sec">默认开单单位<span class="pa-hint">开单时单位下拉**默认选中**哪一档；留空 = 跟随档案单位</span></div>
        <div class="pa-form">
          <label class="pa-f" title="新建采购订单 / 采购退货时，单位下拉默认选中这一档"><span>采购默认单位</span>
            <select v-model="editForm.default_purchase_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in unitOptions" :key="'p'+o" :value="o">{{ o }}</option></select></label>
          <label class="pa-f" title="新建自提 / 车销 订单与退单时，单位下拉默认选中这一档"><span>销售默认单位</span>
            <select v-model="editForm.default_sale_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in unitOptions" :key="'s'+o" :value="o">{{ o }}</option></select></label>
          <!-- v240：报单默认单位（原「报单单位」，在基本信息 Tab 的手填输入框）。
               🔴 字段仍绑 `products.order_unit`（v233 落地的真身：主表「单位」列与舟谱模板「*单位」列同源），
                  只把控件改成与「销售默认单位」**同一个下拉**（同 class="input"、同尺寸、同样式、同「跟随档案单位」空项）。
               🔴 单值语义 ⇒ 天然满足「最多一个报单默认单位」：选中新值即顶掉旧值；新增单位不会自动选中。 -->
          <label class="pa-f" title="报单时使用的单位 —— 主表「单位」列与舟谱模板「*单位」列都用它；留空 = 跟随档案单位"><span>报单默认单位</span>
            <select v-model="editForm.order_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in orderUnitOptions" :key="'o'+o" :value="o">{{ o }}</option></select></label>
          <label class="pa-f" title="赠品出库时单位下拉默认选中这一档"><span>赠送默认单位</span>
            <select v-model="editForm.default_gift_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in unitOptions" :key="'g'+o" :value="o">{{ o }}</option></select></label>
        </div>
        <!-- v683：配了不存在的单位名 ⇒ 后端 PUT 会 400（`routers/data.py`）。这里提前
             标出来，别等用户点保存才看到报错。历史上 `order_unit` 有 29 个商品是手填的
             孤儿值（档案没录过小单位那批），所以只对 `order_unit` 放行、不判红。 -->
        <p v-if="staleUnitWarning" class="pa-warn">
          {{ staleUnitWarning }}
        </p>
        <!-- v234 P0：移动端开单可见单位（位掩码，勾选才在报单小程序出现） -->
        <div class="sub-sec" id="lbl-mobile">移动端开单可见单位<span class="pa-hint">勾选的单位才会在小程序报单里出现</span></div>
        <div class="check-group" role="group" aria-labelledby="lbl-mobile">
          <label class="check-item"><input type="checkbox" v-model="mobileSmall"> 小单位</label>
          <label class="check-item" v-if="editForm.medium_unit"><input type="checkbox" v-model="mobileMedium"> 中单位</label>
          <label class="check-item" v-if="editForm.large_unit"><input type="checkbox" v-model="mobileLarge"> 大单位</label>
        </div>
      </div>

      <!-- Tab 3 价格 -->
      <div v-show="tab==='price'" class="tab-pane">
        <div class="pa-form">
          <label class="pa-f"><span>标准售价<span class="pa-hint">导入模版里叫「售价」</span></span><input v-model="editForm.sale_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
          <!-- v226：只留一个「进价」输入框（绑 factory_price）。
               v887：提示里去掉「元/箱」这种和商品大单位（件）对不上的说法，并在填了数之后
               直接回算「≈ 每桶多少钱」—— 用户上一次就是把 9.9 元/桶 填进了元/件 的框里。 -->
          <label class="pa-f"><span>进价<span class="pa-hint">厂家跟你结算的价（元/{{ packUnit(detailTarget) }}）；{{ isAdd ? '留空 = 暂不填，可后补' : '留空 = 按档案历史进价列取' }}{{ editFpConv }}</span></span><input v-model="editForm.factory_price" class="input" type="number" min="0" step="0.01" placeholder="留空 = 按档案历史进价列取"></label>
          <label class="pa-f"><span>分销价</span><input v-model="editForm.dist_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
          <!-- v855 W0/T1：库里早有、页面没接的 A 类字段。后端两处白名单都已放行 ⇒ 保存真实生效。 -->
          <label class="pa-f"><span>最低售价（元）</span><input v-model="editForm.min_sale_price" data-f="min_sale_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
          <label class="pa-f"><span>最高售价（元）</span><input v-model="editForm.max_sale_price" data-f="max_sale_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
          <!-- v855 W1：税率（%），§4-C3 含税口径硬前置；库里已有列、后端白名单已放行，纯前端接通。 -->
          <label class="pa-f"><span>税率（%）</span><input v-model="editForm.tax_rate" data-f="tax_rate" class="input" type="number" min="0" step="0.01" placeholder="如 13"></label>
        </div>
        <!-- v234 P1：价格矩阵（按单位档位），本轮仅展示/录入，不切换预报/返利读价链 -->
        <div class="sub-sec">价格矩阵（按单位档位）</div>
        <ProductPriceMatrix :rows="priceRows" :is-add="isAdd" :saving="savingPrices"
                            :can-save="canDo('data', 'update')" :pack-unit="packUnit(detailTarget)"
                            @save="saveUnitPrices" />
        <!-- S1.1：最近成交价轨迹（只读）。上面是「档案里写的价」，这里是「最近一次真实成交的价」，
             两者对照才能回答「这个品上次到底卖/进多少钱」。价格不舍入，原样下发、显示时格式化。 -->
        <div class="sub-sec">最近成交价<span class="pa-hint">取自最近一笔销售单 / 采购单，与档案价对照着看</span></div>
        <div v-if="isAdd" class="pa-track-empty">先保存商品，才能查它的成交记录。</div>
        <div v-else-if="lastPricesLoading" class="pa-track-empty">正在查最近成交价…</div>
        <div v-else-if="!lastPrices || (!lastPrices.last_sale_price && !lastPrices.last_purchase_price)" class="pa-track-empty">暂无成交记录。</div>
        <div v-else class="pa-track">
          <div class="pa-track-row">
            <span class="pa-track-k">上次售价</span>
            <b class="pa-track-v">{{ lastPrices.last_sale_price ? '¥' + Number(lastPrices.last_sale_price).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—' }}</b>
            <span class="pa-track-d">{{ lastPrices.last_sale_date ? String(lastPrices.last_sale_date).slice(0, 10) : '无记录' }}</span>
          </div>
          <div class="pa-track-row">
            <span class="pa-track-k">上次采购价</span>
            <template v-if="canSeePurchase">
              <b class="pa-track-v">{{ lastPrices.last_purchase_price ? '¥' + Number(lastPrices.last_purchase_price).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—' }}</b>
              <span class="pa-track-d">{{ lastPrices.last_purchase_date ? String(lastPrices.last_purchase_date).slice(0, 10) : '无记录' }}</span>
            </template>
            <span v-else class="pa-track-deny">进货价属商业秘密，你的角色无权查看</span>
          </div>
        </div>
      </div>

      <!-- Tab 4 库存效期 -->
      <div v-show="tab==='stock'" class="tab-pane">
        <div class="pa-form">
          <label class="pa-f"><span>安全库存</span><input v-model="editForm.safety_stock" class="input" type="number" min="0" step="1" placeholder="0"></label>
          <label class="pa-f"><span>保质期(天)</span><input v-model="editForm.expiry_days" class="input" type="number" min="0" step="1" placeholder="0"></label>
          <!-- v855 W0/T1：冷链储存条件与装车体积/重量，库里已有列，纯前端接通。 -->
          <label class="pa-f"><span>储存条件<span class="pa-hint">如 冷藏 2~6℃、常温；留空 = 未设置</span></span><input v-model="editForm.storage_condition" data-f="storage_condition" class="input" placeholder="如 冷藏 2~6℃"></label>
          <label class="pa-f"><span>重量（kg／件）</span><input v-model="editForm.weight_kg" data-f="weight_kg" class="input" type="number" min="0" step="0.001" placeholder="0"></label>
          <label class="pa-f"><span>体积（立方米／件）</span><input v-model="editForm.volume_m3" data-f="volume_m3" class="input" type="number" min="0" step="0.0001" placeholder="0"></label>
          <label class="pa-f">
            <span>到货周期<span class="pa-hint">+几天到货；留空 = {{ isAdd ? '不设置' : '取消设置' }}</span></span>
            <input v-model="editForm.arrival_lead_days" class="input" data-f="arrival_lead_days" type="number" min="0" :max="ARRIVAL_MAX" step="1"
                   :class="{err: !!errors.arrival_lead_days}" :aria-invalid="!!errors.arrival_lead_days"
                   aria-describedby="err-arrival" placeholder="如 3">
            <span id="err-arrival" class="field-err" v-if="errors.arrival_lead_days">{{ errors.arrival_lead_days }}</span>
          </label>
          <!-- v855 W1：补货三件套 —— 与「主数据子表 / 按仓补货点」同源。库里已有列、后端白名单已放行。 -->
          <label class="pa-f"><span>补货提前期（天）</span><input v-model="editForm.lead_time_days" data-f="lead_time_days" class="input" type="number" min="0" step="1" placeholder="如 7"></label>
          <label class="pa-f"><span>复核周期（天）</span><input v-model="editForm.review_period_days" data-f="review_period_days" class="input" type="number" min="0" step="1" placeholder="如 30"></label>
          <label class="pa-f"><span>补货点（件）</span><input v-model="editForm.reorder_point" data-f="reorder_point" class="input" type="number" min="0" step="1" placeholder="0"></label>
        </div>
      </div>

      <!-- Tab 5 主数据子表（v855 W1）：条码 / 供应商货号进价 / 单位换算 / 按仓补货点 -->
      <div v-show="tab==='sub'" class="tab-pane">
        <div v-if="isAdd" class="pa-sub-add-hint">先保存商品，才能维护它的条码、供应商、单位换算与按仓补货点。</div>
        <template v-else>
          <!-- 5.1 条码：一个商品可挂多个条码（中/大单位码已在「包装单位」页签填，这里补扫不进的异码）
               v979：表体抽到 components/product/ProductBarcodes.vue（页签小标题留在本层，
               与另三张子表一致 —— 标题是页签结构，不是子表内容） -->
          <div class="sub-sec">条码<span class="pa-hint">一个商品可挂多个条码（中/大单位码已在「包装单位」页签填，这里补扫不进的异码）</span></div>
          <ProductBarcodes :items="barcodes" :draft="newBarcode" :saving="subSaving"
                           @add="addBarcode" @del="delBarcode" />

          <!-- 5.2 供应商货号 / 进价 -->
          <div class="sub-sec">供应商货号 / 进价<span class="pa-hint">记录各供应商给这个商品的货号与进价</span></div>
          <ProductSuppliers :items="productSuppliers" :draft="newSupplier" :supplier-options="supplierOptions"
                            :saving="subSaving" @add="addSupplier" @del="delSupplier" />

          <!-- 5.3 单位换算 -->
          <div class="sub-sec">单位换算<span class="pa-hint">如 1 箱 = 12 件；已删除的不会列出</span></div>
          <ProductConversions :items="conversions" :draft="newConv" :saving="subSaving"
                              @add="addConv" @del="delConv" />

          <!-- 5.4 按仓补货点 -->
          <div class="sub-sec">按仓补货点<span class="pa-hint">不同仓库可设不同补货点与安全库存（保存即覆盖）</span></div>
          <ProductReorderPoints :items="reorderPoints" :draft="newReorder" :warehouse-options="warehouseOptions"
                                :saving="subSaving" @add="addReorder" @save="saveReorder" />
        </template>
      </div>

      <!-- 常驻底部：描述 / 状态 / 修改记录 -->
      <div class="pa-sec">描述</div>
      <label class="pa-f pa-f-full"><span>描述<span class="pa-hint">内部备注，不印在单据上{{ isAdd ? '' : '；留空 = 清空' }}</span></span>
        <textarea v-model="editForm.description" class="input pa-ta" rows="3" placeholder="选填"></textarea></label>

      <!-- 状态（仅编辑模式：新建商品一律启用，改状态是编辑的事） -->
      <template v-if="!isAdd">
      <div class="pa-sec">状态</div>
      <div class="pa-active">
        <StatusBadge :active="detailTarget?.is_active !== 0" :label="detailTarget?.is_active === 0 ? '已停用' : '启用中'" />
        <span class="pa-hint">停用后该商品不再出现在报单与小程序的可选列表里</span>
        <!-- 二次确认做成**内联**的（不叠第二层弹窗）：第一次点变成「确认停用」，点「取消」撤销。
             停用是有业务后果的动作（商品从报单/小程序可选列表消失），故不给一键直通。 -->
        <button v-if="!confirmActive" class="btn btn-ghost btn-sm" @click="confirmActive = true">{{ detailTarget?.is_active === 0 ? '启用此商品' : '停用此商品' }}</button>
        <template v-else>
          <button class="btn btn-sm btn-danger" :disabled="savingActive" @click="applyActive(detailTarget?.is_active === 0 ? 1 : 0)">确认{{ detailTarget?.is_active === 0 ? '启用' : '停用' }}</button>
          <button class="btn btn-ghost btn-sm" @click="confirmActive = false">取消</button>
        </template>
      </div>
      </template>

      <!-- 修改记录：后端自 v107.41 起**一直在写**（`product_update` 内部自动留痕），
           本区块只是把**早已存在**的查询端点接出来 —— 在此之前前端零入口，
           于是「改了但查不到谁改的」。首次展开才请求，不拖慢打开弹窗。 -->
      <template v-if="!isAdd">
      <div class="pa-sec pa-sec-click" @click="toggleChanges()">
        <span>修改记录</span>
        <span class="pa-hint">{{ changesLoaded ? ('共 ' + changesList.length + ' 条') : '点此展开' }}</span>
        <span class="pa-caret">{{ showChanges ? '收起' : '展开' }}</span>
      </div>
      <div v-if="showChanges" class="pa-log" ref="logBox">
        <div v-if="changesLoading" class="pa-log-empty">加载中…</div>
        <div v-else-if="!changesList.length" class="pa-log-empty">该商品还没有修改记录</div>
        <div v-else class="pa-log-list">
          <div v-for="(c, i) in changesList" :key="i" class="pa-log-row">
            <span class="pa-log-t">{{ (c.created_at || '').slice(0, 16) }}</span>
            <span class="pa-log-w">{{ c.user_name || '—' }}</span>
            <span class="pa-log-f">{{ FIELD_CN[c.field_name] || c.field_name }}</span>
            <span class="pa-log-v"><i>{{ logVal(c.old_value) }}</i> → <b>{{ logVal(c.new_value) }}</b></span>
          </div>
        </div>
      </div>
      </template>

      <!-- v983（S5）：自定义字段 —— 只读展示位（编辑态且已有 id 时才渲染）。
           值独立即时保存，不进本弹窗的 diff/保存链（各自职责分开，互不牵连）。 -->
      <CustomFieldsPanel v-if="!isAdd && detailTarget" module="products"
                         :entity-id="detailTarget.id" title="商品自定义字段" />
    </div>
    <div class="pa-modal-ft">
      <!-- v887：矩阵里的价也算「未保存」—— 否则用户填了矩阵价，这里没有任何提醒、按钮还是灰的 -->
      <span class="pa-ft-note" v-if="dirtyCount || priceDirty">
        {{ isAdd ? dirtyCount + ' 个字段已填，未保存'
            : [dirtyCount ? dirtyCount + ' 个字段已改' : '', priceDirty ? '价格矩阵有改动' : ''].filter(Boolean).join(' · ') + '，未保存' }}
      </span>
      <!-- v241：有改动时「取消」先进内联确认态（放弃 / 继续编辑），
           不直接关窗丢数据；按钮换成危险色以匹配「这是不可逆动作」。 -->
      <template v-if="confirmDiscard">
        <span class="pa-ft-ask">{{ isAdd ? '放弃这次新增？' : '放弃未保存的改动（' + [dirtyCount ? dirtyCount + ' 个字段' : '', priceDirty ? '价格矩阵' : ''].filter(Boolean).join(' + ') + '）？' }}</span>
        <button class="btn btn-danger btn-sm" @click="tryClose(true)">确认放弃</button>
        <button class="btn btn-ghost btn-sm" @click="confirmDiscard = false">{{ isAdd ? '继续填写' : '继续编辑' }}</button>
      </template>
      <template v-else-if="isAdd">
        <button class="btn btn-ghost" @click="tryClose()">取消</button>
        <button class="btn btn-primary" :disabled="saving || !canSaveAdd"
                :title="canSaveAdd ? '' : '商品名称必填'" @click="saveForm()">{{ saving ? '保存中…' : '保存' }}</button>
      </template>
      <template v-else>
        <button class="btn btn-ghost" @click="tryClose()">取消</button>
        <button class="btn btn-primary" :disabled="saving || !(dirtyCount || priceDirty)"
                :title="(dirtyCount || priceDirty) ? '' : '还没有改动任何字段'" @click="saveForm()">{{ saving ? '保存中…' : '保存' }}</button>
      </template>
    </div>

    <!-- 单位档案弹窗：叠在商品编辑之上（`--z-page-modal` 1130 > 本弹窗 990）。
         ESC 只会关它这一层 —— Modal.vue 有栈顶判断；本弹窗的 ESC 是元素级
         `@keydown.esc`，焦点在子弹窗内时不会冒泡到这里。 -->
    <UnitDictModal :show="unitDictOpen" @close="unitDictOpen = false" @changed="loadUnitSuggest" />
  </div>
</template>

<style scoped>
/* 🔴 为什么本文件要自带 `.pa-modal` 这套壳样式：scoped 的 data-v 只打在子组件**根元素**上，
   壳内部的 .pa-modal-hd / .pa-modal-body / .pa-modal-ft 拿不到父组件的 data-v。
   与父组件（导入 / 补进价 / 下单日三个弹窗仍在那边）各持一份，是 scoped 下唯一可行解；
   两者取值必须一致，改一处请同步另一处（都在各自文件里就近注明）。 */
.pa-modal{position:fixed;left:50%;top:45%;transform:translate(-50%,-50%);width:min(520px,92vw);background:var(--bg);border-radius:var(--radius-lg);z-index:var(--z-modal);box-shadow:var(--shadow-lg)}
.pa-modal-hd{display:flex;align-items:center;justify-content:space-between;padding:var(--sp-4) var(--sp-5);border-bottom:1px solid var(--border-subtle)}
.pa-modal-hd b{font-size:var(--fs-lg);color:var(--t1)}
.pa-x{border:none;background:none;font-size:var(--fs-md);color:var(--t3);cursor:pointer}
.pa-modal-body{padding:var(--sp-5) var(--sp-5)}
.pa-modal-ft{display:flex;justify-content:flex-end;gap:var(--sp-h10);padding:var(--sp-4) var(--sp-5);border-top:1px solid var(--border-subtle)}
.pa-tip{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);margin:0 0 var(--sp-4);background:var(--bg2);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm)}

/* ---- v184c 商品编辑弹窗 ----
   宽度 720 而非默认 520：14 个字段 + 状态 + 修改记录，520 下两列会挤到每行只剩半句。
   body 可滚动 + max-height：本项目弹窗没有内置滚动，字段一多底部按钮会被推出视口（点不到保存）。 */
.pa-modal.pa-edit{width:min(720px,94vw);max-height:88vh;display:flex;flex-direction:column}
.pa-modal.pa-edit .pa-modal-body{overflow-y:auto}
/* v990：全屏编辑页 —— 占满视口、无圆角、body 单一滚动区、底栏固定。
   ⚠️ z-index 用现有 --z-modal（全屏时它比标签栏高即可，不再叠遮罩）。 */
.pa-modal.pa-edit.pa-full{position:fixed;inset:0;transform:none;width:100vw;height:100vh;max-height:none;
  border-radius:0;box-shadow:none;z-index:var(--z-modal)}
.pa-full .pa-modal-hd{flex:0 0 auto}
.pa-full .pa-modal-body{flex:1 1 0;min-height:0;overflow-y:auto;max-width:1320px;width:100%;margin:0 auto}
.pa-full .pa-modal-ft{flex:0 0 auto}
/* 分组小标题：把 14 个字段切成「身份 / 品牌 / 价格 / 库存效期 / 描述 / 状态 / 记录」。
   没有分隔时就是一长条输入框，找「进价」和找「保质期」都得靠扫。 */
.pa-sec{font-size:var(--fs-sm);font-weight:600;color:var(--t2);margin:var(--sp-4) 0 var(--sp-2);padding-bottom:5px;
  border-bottom:1px solid var(--border-subtle);display:flex;align-items:center;gap:var(--sp-h6)}
.pa-modal-body>.pa-sec:first-of-type{margin-top:var(--sp-h2)}
.pa-sec-click{cursor:pointer;user-select:none}
.pa-sec-click:hover{color:var(--p-ink)}
.pa-caret{margin-left:auto;font-size:var(--fs-sm);color:var(--p-ink);font-weight:400}
.pa-f-full{grid-column:1 / -1}
/* v983（S4）：商品标签勾选 —— 与「业务范围」那组复选框同一种交互（点一下就切），
   但用 chip 而不是 checkbox：标签是多个可叠加的值，chip 能一眼看出"已选了几个"。 */
.tag-pick{display:flex;flex-wrap:wrap;gap:var(--sp-2);margin-top:var(--sp-1)}
.tag-chip{padding:var(--sp-1) var(--sp-3);border:1px solid var(--bd);border-radius:var(--radius-pill);
  background:var(--bg2);color:var(--t2);font-family:inherit;font-size:var(--fs-sm);cursor:pointer}
.tag-chip:hover{border-color:var(--p-ink);color:var(--p-ink)}
.tag-chip.on{background:rgba(var(--p-rgb),.12);border-color:var(--p-ink);color:var(--p-ink);font-weight:600}
.pa-ta{height:auto;min-height:66px;padding:var(--sp-2) var(--sp-h10);line-height:var(--lh-normal);resize:vertical;font-family:inherit}
/* 状态行：徽标 + 说明 + 按钮排一行；说明占满剩余宽度，长句不撑破弹窗。 */
.pa-active{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.pa-active .pa-hint{margin-left:0;flex:1 1 220px;min-width:0}
/* v241：.btn-danger 已**上提到全局层**（variables.css 三档按钮之一）——
   它此前只存在于本页 scoped，其他页需要「停用/删除」这类危险动作时只能再抄一份，
   违反「第二份拷贝＝静默漂移」。这里不再本地定义。 */
/* 底部左侧未保存提示：margin-right:auto 把它顶到左边，按钮组留在原位（不跳位）。 */
.pa-ft-note{margin-right:auto;font-size:var(--fs-sm);color:var(--war)}
/* 修改记录：时间 / 人 / 字段 / 改前→改后，前三列不换行、末列自适应。 */
/* v241：10px 在规范圆角档位（8/12/16/22）里**不存在** ⇒ 改 --radius-md(12px)。 */
.pa-log{border:1px solid var(--border-subtle);border-radius:var(--radius-md);max-height:210px;overflow-y:auto}
.pa-log-empty{padding:var(--sp-4);text-align:center;font-size:var(--fs-sm);color:var(--t3)}
.pa-log-row{display:flex;align-items:baseline;gap:var(--sp-h10);padding:7px var(--sp-3);font-size:var(--fs-sm);
  border-bottom:1px solid var(--border-subtle)}
.pa-log-row:last-child{border-bottom:0}
.pa-log-t{color:var(--t3);font-variant-numeric:tabular-nums;white-space:nowrap}
.pa-log-w{color:var(--t2);white-space:nowrap;max-width:96px;overflow:hidden;text-overflow:ellipsis}
.pa-log-f{color:var(--t2);white-space:nowrap;min-width:76px}
.pa-log-v{color:var(--t1);word-break:break-all;min-width:0}
.pa-log-v i{font-style:normal;color:var(--t3);text-decoration:line-through}
.pa-log-v b{font-weight:600}

/* 表单网格 */
.pa-form{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3) var(--sp-4)}
/* 单位档案入口条（S8）：一行说明 + 右侧按钮。刻意做成「说明 + 按钮」而不是只放个按钮 ——
   不写清「换算还在下面填」，用户会以为单位档案能改换算（那是全站唯一的权威，不能有第二处）。 */
.pa-unit-entry{display:flex;align-items:center;gap:var(--sp-3);flex-wrap:wrap;margin-bottom:var(--sp-3);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-md);background:var(--bg3)}
.pa-unit-entry-tx{flex:1 1 auto;color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.pa-unit-entry-tx b{color:var(--t1)}
.pa-f{display:flex;flex-direction:column;gap:5px;font-size:var(--fs-sm);color:var(--t2)}
.pa-f i{color:var(--dan);font-style:normal}
/* v241：34px 是全站**独有的第三档**（全局只有 .input=40px 与 .fld=32px 两档）。
   弹窗表单密集 ⇒ 取紧凑档 32px，内距对齐 .fld(0 10px)，消除第三档。 */
.pa-f .input{height:32px;padding:0 var(--sp-h10)}
/* 2026-12-12：`.si-input` 的尺寸基线已收回到 `SuggestInput.vue` 的 scoped 样式里
   （scoped 的 data-v 只落到子组件根节点，选不中内部 input；同一条规则抄 4 份必然漏，
   所以收回单点）。这里不再需要 :deep()。 */

/* v241：11px + --t3 的实测对比度只有 **2.5:1**（WCAG AA 正文要求 4.5:1，11px 不属
   「大字」无豁免）⇒ 说明性文字对弱视用户基本不可读。字号提到 --fs-sm(12px)、
   颜色换 --t2(#6e6e73 ≈ 5.0:1 达标)。--t3 今后只用于**装饰性/非说明性**文字。 */
.pa-hint{font-size:var(--fs-sm);color:var(--t2);font-weight:400;margin-left:var(--sp-1)}
/* v804：条码纠错的行内提示（清空 / 合法共码）。只换文字色不换底色，
   与字段级红框错误区分开；--warn 在深色段会自动反向，不写死色值。 */
.pa-bc-note{display:block;font-size:var(--fs-sm);color:var(--warn);line-height:var(--lh-normal);margin-top:var(--sp-1)}
/* v683：默认开单单位配错时的提示条。用告警色而不是错误红框 —— 它是"保存前先提醒"，
   还没发生提交失败；红框会让人以为已经存坏了。 */
.pa-warn{margin:var(--sp-h6) 0 0;padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);
  background:var(--warn-bg);color:var(--warn);
  font-size:var(--fs-sm);line-height:var(--lh-normal)}

/* v241：校验错误汇总条（弹窗顶部）。列出全部错误，点条目跳到出错字段 ——
   数值字段分散在 3 个 Tab，没有它时「填错了但提示在看不见的地方」。 */
.pa-errbar{display:flex;flex-direction:column;align-items:flex-start;gap:3px;margin:0 0 var(--sp-3);padding:var(--sp-2) var(--sp-3);
  border:1px solid var(--dan);border-radius:var(--radius-sm);background:var(--danger-bg)}
.pa-errbar-hd{font-size:var(--fs-sm);font-weight:600;color:var(--danger-txt)}
.pa-errbar-item{border:none;background:none;padding:0;font-family:inherit;font-size:var(--fs-sm);
  color:var(--danger-txt);text-align:left;text-decoration:underline;cursor:pointer}
.pa-errbar-item:hover{text-decoration:none}
.pa-ft-ask{font-size:var(--fs-sm);color:var(--dan);font-weight:500}

/* v855 W1：主数据子表（条码 / 供应商 / 换算 / 按仓补货点）—— 新增态禁用提示。
   四张子表的表体与「新增行」样式随组件自含（components/product/*.vue）。 */
.pa-sub-add-hint{margin:0 0 var(--sp-3);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm);
  background:var(--bg2);border:1px solid var(--bd);color:var(--t2);font-size:var(--fs-sm)}

/* S1.1：最近成交价轨迹（只读）。 */
.pa-track{border:1px solid var(--bd);border-radius:var(--radius-sm);overflow:hidden}
.pa-track-row{display:flex;align-items:center;gap:var(--sp-2);padding:var(--sp-2) var(--sp-3)}
.pa-track-row+.pa-track-row{border-top:1px solid var(--bd)}
.pa-track-k{flex:0 0 88px;color:var(--t2);font-size:var(--fs-sm)}
.pa-track-v{flex:0 0 120px;color:var(--t1);font-size:var(--fs-md)}
.pa-track-d{flex:1;color:var(--t3);font-size:var(--fs-sm);text-align:right}
.pa-track-deny{flex:1;color:var(--t3);font-size:var(--fs-sm);text-align:right}
.pa-track-empty{padding:var(--sp-3);color:var(--t3);font-size:var(--fs-sm);border:1px dashed var(--bd);border-radius:var(--radius-sm)}

/* v241：响应式断点 —— 720px 弹窗在 94vw 窄屏（375px 视口实测每列仅约 160px）
   会把标签与数值挤成两行，故 640px 以下表单降为单列。 */
@media(max-width:640px){
  .pa-form{grid-template-columns:1fr}
  .pa-modal.pa-edit{width:96vw;max-height:92vh}
  .pa-modal-ft{flex-wrap:wrap}
}
</style>
