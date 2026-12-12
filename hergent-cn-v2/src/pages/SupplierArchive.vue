<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>供应商档案</h1>
        <span class="page-sub">管理供应商 / 厂家主档 —— 支持<b>逐笔新建</b>与外部 ERP 同步</span>
      </div>
      <div class="sup-actions">
        <span class="sup-stat" v-if="total !== null"><b>{{ total }}</b>&nbsp;家供应商</span>
        <span class="sup-sync" :class="connState">{{ connLabel }}</span>
        <!-- v335 按钮级门禁：本页写入口的接口都归后端模块 **data**（`/api/contacts`、
             `/api/datasources`）—— 注意**不是**页面注册表里的模块名本身，两回事：
              同步=POST /api/datasources/v2/*/sync ⇒ create
              新增供应商=POST /api/contacts            ⇒ create -->
        <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="syncBusy" @click="onSync">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
          {{ syncBusy ? '同步中…' : '同步 ERP' }}
        </button>
        <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="openAdd">+ 新增供应商</button>
      </div>
    </div>

    <div class="card sup-panel">
      <LicenseExpiryAlert type="supplier" />

    <div class="sup-filters">
        <div class="sup-search">
          <svg class="sup-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <input v-model="keyword" class="input sup-kw" placeholder="供应商名称 / 编码 / 助记码 / 电话" @input="onFilterChange">
        </div>
        <!-- 刻意**不**放「供应商类别」筛选下拉：生产 tenant_1 的 38 家供应商里该列只有 2 家有值
             （同一个值），筛下去只剩 1~2 行 —— 那就是一个"点了几乎恒空"的假控件。
             等这条数据被填起来（本页正是干这个的）再加，一行 `<select>` 的事。 -->
        <button class="btn btn-ghost btn-sm" @click="resetFilters">重置</button>
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="items.length" class="table-wrap freeze-list">
        <table class="tbl">
          <thead>
            <tr>
              <!-- 列的选择标准：**生产真有值的才放**（tenant_1 实测 38 家）——
                   对接人 38/38（16 个不同值）、电话 38/38（35 个不同值）⇒ 放；
                   开户行 / 银行账号各只有 3 家、营业执照号 0 家、备注 3 家 ⇒ **不放**，
                   它们只在编辑弹窗里（放上去就是 35/38 行显示「—」的噪音列；
                   且银行账号是加密列，不该默认铺在列表上）。 -->
              <th class="seq-th">序号</th><th>供应商名称</th><th>供应商类别</th><th>对接人</th><th>电话</th><th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(c, i) in items" :key="c.id">
              <td class="seq-cell"><span class="seq-num">{{ (page - 1) * pageSize + i + 1 }}</span></td>
              <td class="sup-name">{{ c.name }}</td>
              <td>{{ c.supplier_category || '—' }}</td>
              <td>{{ c.contact_person || '—' }}</td>
              <td class="sup-phone">{{ c.phone || '—' }}</td>
              <td class="sup-ops">
                <!-- v335 按钮级门禁：编辑 = PUT /api/contacts/{id} ⇒ data/update
                     （弹窗里的「保存」不再重复判 —— 入口已藏就进不去） -->
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="openEdit(c)">编辑</button>
              </td>
            </tr>
          </tbody>
        </table>

        <div class="sup-pager" v-if="total > pageSize">
          <button class="btn btn-ghost btn-sm" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
          <span class="sup-pageinfo">第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 家供应商</span>
          <button class="btn btn-ghost btn-sm" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
          <select v-model="pageSize" class="input sup-size" @change="onPageSizeChange">
            <option :value="20">20 / 页</option>
            <option :value="50">50 / 页</option>
            <option :value="100">100 / 页</option>
          </select>
        </div>
      </div>
      <!-- v767：空态分三层 —— 筛选无结果 / 有权限说「点右上角」/ 只读角色说「你没有这颗按钮」。
           那颗「+ 新增供应商」带 v-if="canDo('data','create')"，只读角色看不到它，
           原来无条件的「点右上角…」会让人以为系统坏了。 -->
      <div v-else class="state-empty">
        <template v-if="keyword">没有匹配的供应商，换个关键词试试</template>
        <template v-else-if="canDo('data', 'create')">还没有供应商档案 —— 点右上角「+ 新增供应商」录入第一家</template>
        <template v-else>{{ noNewPermHint('+ 新增供应商') }}</template>
      </div>
    </div>

    <!-- 新增 / 编辑供应商（v691：骨架走公共 Modal —— role/aria、Esc、焦点陷阱、
         背景滚动锁、层级统一由组件提供；「未保存改动二次确认」仍在本页，
         通过拦 close 事件实现，行为不变） -->
    <!-- ══ v990 全屏编辑页（舟谱形态）。与主档弹窗共用同一套状态；字段模板两处须同步。 -->
    <ArchiveEditorShell v-if="isFullPage && formOpen" ref="shellRef"
      :title="editTarget ? '编辑供应商' : '新增供应商'" :columns="3"
      :dirty="formDirty" :saving="formSaving" :show-save-add="false"
      @back="goBackToList" @save="saveForm">
      <p class="sup-tip">只摆真实在用的字段。没改动的项目会<b>保持原样</b>。</p>
      <div class="sup-form sup-form-3">
        <label class="sup-f"><span>供应商名称 <i>*</i></span>
          <input v-model="form.name" class="input" :class="{ err: nameErr }" placeholder="必填，如「蒙牛低温奶事业部」" @input="nameErr = false"></label>
        <label class="sup-f"><span>供应商类别</span>
          <SuggestInput v-model="form.supplier_category" :options="catOptions"
                        :loading="optLoading" :load-error="optError"
                        placeholder="如 常温奶" list-label="供应商类别候选"
                        empty-text="供应商类别还没有可选值，可直接输入"
                        error-text="类别候选读取失败，可直接输入" /></label>
        <label class="sup-f"><span>对接人</span><input v-model="form.contact_person" class="input" placeholder="如 王经理"></label>
        <label class="sup-f"><span>联系电话</span><input v-model="form.phone" class="input"></label>
        <label class="sup-f"><span>开户行</span><input v-model="form.bank_name" class="input"></label>
        <label class="sup-f"><span>银行账号</span><input v-model="form.bank_account" class="input"></label>
        <label class="sup-f sup-f-full"><span>地址</span><input v-model="form.address" class="input"></label>
        <label class="sup-f sup-f-full"><span>备注</span><textarea v-model="form.note" class="input sup-ta"></textarea></label>
      </div>
      <p v-if="nameErr" class="field-err" role="alert">请填写供应商名称</p>
      <button class="sup-more" @click="showMore = !showMore">{{ showMore ? '收起更多字段' : '更多字段（选填）' }}</button>
      <div v-if="showMore" class="sup-form sup-form-3">
        <label v-for="k in ['code','mnemonic','settlement_method','credit_days','business_license','tax_id','license_type','license_expiry']" :key="k" class="sup-f">
          <span>{{ ({ code:'编码', mnemonic:'助记码', settlement_method:'结算方式', credit_days:'付款账期（天）', business_license:'营业执照号', tax_id:'税号', license_type:'证照类型', license_expiry:'证照到期日' })[k] }}</span>
          <!-- 🔴 2026-12-12：结算方式这一格**多一支**（其余 7 格仍是原样的 `<input>`，循环结构没动）。
               为什么必须在这里补：这一块是 `v-for` 循环出来的，历史上「结算方式」只在
               **弹窗版**（下方 Modal）那一份模板里挂了候选清单，循环版一直是裸 input。
               而本页 `openAdd()` / `openEdit()` 都是 `router.push('/archive/suppliers/new')`
               ⇒ `isFullPage` 恒真、弹窗版**根本渲染不到**（等于那处候选一直是死代码）。
               所以不补这一支，「结算方式能选已有」这件事在全屏编辑页上仍然不存在。
               其它 7 格没有候选来源，保持原样，不要顺手加。 -->
          <SuggestInput v-if="k === 'settlement_method'" v-model="form[k]"
                        :options="settleOptions" :loading="optLoading" :load-error="optError"
                        placeholder="如 现结 / 月结" list-label="结算方式候选"
                        empty-text="还没有可选的结算方式，可直接输入"
                        error-text="结算方式候选读取失败，可直接输入" />
          <input v-else v-model="form[k]" class="input" :type="k === 'license_expiry' ? 'date' : 'text'">
        </label>
      </div>
      <CustomFieldsPanel v-if="editTarget" module="suppliers" :entity-id="editTarget.id" title="供应商自定义字段" />
    </ArchiveEditorShell>

    <Modal v-if="!isFullPage" :show="formOpen" :width="580" :title="editTarget ? '编辑供应商' : '新增供应商'"
           @close="tryClose">
      <p class="sup-tip">
        只摆真实在用的字段；点「更多字段」可填编码 / 营业执照号 / 付款账期等。
        <template v-if="editTarget">没改动的项目会<b>保持原样</b>，不会被动到。</template>
      </p>
      <!-- 主区 = 3 行两列 + 2 行通栏，**恰好填满、零留白**。
           （客户档案弹窗第 7 格右留白那个遗留，就是没按"格数 = 双数列"排造成的。） -->
      <div class="sup-form">
        <label class="sup-f"><span>供应商名称 <i aria-hidden="true">*</i></span>
          <input v-model="form.name" class="input" :class="{ err: nameErr }"
                 placeholder="必填，如「蒙牛低温奶事业部」" aria-required="true"
                 :aria-invalid="nameErr ? 'true' : 'false'"
                 aria-describedby="sup-name-err" @input="nameErr = false"></label>
        <label class="sup-f"><span>供应商类别 <em>选已有或手填</em></span>
          <SuggestInput v-model="form.supplier_category" :options="catOptions"
                        :loading="optLoading" :load-error="optError"
                        placeholder="如 常温奶 / 包装物" list-label="供应商类别候选"
                        empty-text="供应商类别还没有可选值，可直接输入"
                        error-text="类别候选读取失败，可直接输入" /></label>
        <label class="sup-f"><span>对接人</span>
          <input v-model="form.contact_person" class="input" placeholder="如 王经理"></label>
        <label class="sup-f"><span>联系电话</span>
          <input v-model="form.phone" class="input" placeholder="对接人手机 / 座机"></label>
        <label class="sup-f"><span>开户行</span>
          <input v-model="form.bank_name" class="input" placeholder="如 中国银行襄阳分行"></label>
        <label class="sup-f"><span>银行账号 <em>加密存储</em></span>
          <input v-model="form.bank_account" class="input" placeholder="对公账号"></label>
        <label class="sup-f sup-f-full"><span>地址</span>
          <input v-model="form.address" class="input" placeholder="供应商地址"></label>
        <label class="sup-f sup-f-full"><span>备注</span>
          <textarea v-model="form.note" class="input sup-ta" placeholder="选填"></textarea></label>
      </div>
      <p v-if="nameErr" id="sup-name-err" class="field-err" role="alert">请填写供应商名称</p>

      <button class="sup-more" @click="showMore = !showMore">
        {{ showMore ? '收起更多字段' : '更多字段（选填）' }}
        <span class="sup-caret">{{ showMore ? '▲' : '▼' }}</span>
      </button>
      <div v-if="showMore" class="sup-form sup-form-more">
        <label class="sup-f"><span>编码 <em>留空即可</em></span>
          <input v-model="form.code" class="input" placeholder="一般不填"></label>
        <label class="sup-f"><span>助记码 <em>用于快速搜索</em></span>
          <input v-model="form.mnemonic" class="input" placeholder="如 MNRY"></label>
        <!-- 结算方式用「输入 + 已有值补全」而不是固定下拉：与后端 v316 定的口径一致
             （`contacts.channel` 当年被固定 6 项逼出 12 种同义不同字的业态，代价已付过）。
             给供应商固定「现结 / 赊账」两项也会造出"现实塞回格子"的同一个毛病。 -->
        <label class="sup-f"><span>结算方式 <em>选已有或手填</em></span>
          <SuggestInput v-model="form.settlement_method" :options="settleOptions"
                        :loading="optLoading" :load-error="optError"
                        placeholder="如 现结 / 月结" list-label="结算方式候选"
                        empty-text="还没有可选的结算方式，可直接输入"
                        error-text="结算方式候选读取失败，可直接输入" /></label>
        <label class="sup-f"><span>付款账期（天）<em>我们多久付一次</em></span>
          <input v-model="form.credit_days" class="input" type="text" inputmode="numeric" placeholder="0 = 货到即付"></label>
        <label class="sup-f"><span>营业执照号</span>
          <input v-model="form.business_license" class="input" placeholder="统一社会信用代码"></label>
        <label class="sup-f"><span>证照类型 <em>选填</em></span>
          <input v-model="form.license_type" class="input" placeholder="如 食品经营许可证"></label>
        <label class="sup-f"><span>证照到期日 <em>临期会提醒</em></span>
          <input v-model="form.license_expiry" class="input" type="date" placeholder="留空则不提醒"></label>
        <label class="sup-f"><span>税号</span>
          <input v-model="form.tax_id" class="input" placeholder="开票用，一般同执照号"></label>
      </div>

      <!-- v983（S5）：供应商自定义字段（只在编辑已有供应商时出现） -->
      <CustomFieldsPanel v-if="editTarget" module="suppliers"
                         :entity-id="editTarget.id" title="供应商自定义字段" />

      <template #footer>
        <span v-if="closeHint" class="sup-hint" role="alert">有未保存的改动 —— 再点一次就关闭，不会保存</span>
        <button class="btn btn-ghost" @click="onCancel">{{ cancelLabel }}</button>
        <button class="btn btn-primary" :disabled="formSaving" @click="saveForm">{{ formSaving ? '保存中…' : '保存' }}</button>
      </template>
    </Modal>

    <!-- 未连接提醒 -->
    <Modal :show="remindOpen" :width="580" title="尚未连接 ERP" @close="remindOpen = false">
      <p class="sup-tip">「同步」需要先把你的 ERP（畅捷通 / 金蝶）接入 Hergent。</p>
      <p class="sup-tip">请前往 <b>AI 引擎 › 连接器</b> 完成授权连接后，再来点「同步」。</p>
      <p class="sup-tip">还没接 ERP 也没关系 —— 用上面的「+ 新增供应商」先把供应商录进来。</p>
      <template #footer>
        <button class="btn btn-ghost" @click="remindOpen = false">知道了</button>
        <button class="btn btn-primary" @click="goConnect">去 AI 引擎</button>
      </template>
    </Modal>

    <!-- 🔴 2026-12-12：这里原有两个原生候选清单节点（`datalist`，id 分别是 `sup-cat-list` /
         `sup-settle-list`），已并入 `SuggestInput`（自绘候选）。删掉它们的原因见组件头注释：
         原生候选的过滤是浏览器固有行为（框里已有默认值时只剩一条），且弹层是浏览器私有 UI、
         主题变量够不到。现在候选池直接走 `<SuggestInput :options="...">`，本页不再需要全局节点。 -->
  </div>
</template>

<script setup>
import Skeleton from '../components/Skeleton.vue'
import Modal from '../components/Modal.vue'
import LicenseExpiryAlert from '../components/LicenseExpiryAlert.vue'
// v983（S5）：自定义字段面板（客户/商品/供应商三类共用）
import CustomFieldsPanel from '../components/CustomFieldsPanel.vue'
/* 2026-12-12：「供应商类别」「结算方式」两个字段的候选原本靠浏览器原生候选清单，
   现改用自绘候选输入框（聚焦即全量，不受框内既有值过滤；面板配色跟随本仓令牌）。 */
import SuggestInput from '../components/SuggestInput.vue'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
/* v990：全屏编辑壳 —— 只换外层骨架，字段/校验/diff 逻辑沿用本页。 */
import ArchiveEditorShell from '../components/archive/ArchiveEditorShell.vue'
import { api } from '../api/client'
import { toast, canDo } from '../store'
import { noNewPermHint } from '../utils/permHint.js'
/* v291：页内跳转入口同判据。v768：收敛到 useGoPage（唯一实现 + 页名反查）。 */
import { useGoPage } from '../utils/useGoPage'

const goNav = useGoPage()

/* ---- 列表 ---- */
const items = ref([])
const total = ref(null)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const keyword = ref('')
const totalPages = computed(() => Math.max(1, Math.ceil((total.value || 0) / pageSize.value)))

/* ---- 表单的「已有值」候选 ---- */
const catOptions = ref([])
const settleOptions = ref([])
/* 候选读取中 / 读取失败：与「档案里确实还没有这个值」必须分开说 ——
   前者该重试、后者该去建字典，把两者混成一句「暂无可选项」会让人白找一圈。
   （原来挂 datalist 时没这个区分，因为原生面板根本不让我们说话。） */
const optLoading = ref(false)
const optError = ref(false)

/* ---- ERP 同步 ---- */
const chanjetLinked = ref(false)
const kingdeeLinked = ref(false)
const syncBusy = ref(false)
const remindOpen = ref(false)
const connState = computed(() => (chanjetLinked.value || kingdeeLinked.value) ? 'linked' : 'unlinked')
const connLabel = computed(() => {
  if (chanjetLinked.value && kingdeeLinked.value) return '畅捷通 + 金蝶 已连接'
  if (chanjetLinked.value) return '畅捷通 已连接'
  if (kingdeeLinked.value) return '金蝶 已连接'
  return '未连接 ERP'
})

/* ---- 新增 / 编辑 ---- */
/* 表单字段清单 = 提交白名单的**唯一来源**（校验、diff、新建三条路都读它）。
   🔴 后端 `contact_create` / `contact_update` **各有自己的 allowed 白名单**；
      两边不对齐就是「填了不生效、零报错」那一族缺陷（v316 修过一次，v387 又修过一次：
      `bank_name`/`bank_account`/`supplier_category`/`business_license` 四列当时
      **只在 `contact_update` 里、不在 `contact_create` 里**）。
      往这里加字段时，**必须同时确认那两个白名单里有它** ——
      护栏脚本：`tools/v387-form-whitelist-align.py`（本清单 ↔ 两个白名单逐字段比对）。
   ⚠️ 刻意**不含** `credit_limit`（信用额度）：那是"我们给客户赊多少"的客户侧概念，
      供应商侧没有对应业务含义（计划 §三·1.2「去掉信用/账期」）。
      `credit_days` 保留了，但**降级放进「更多字段」**并改文案为「付款账期（天）」——
      理由：生产 38 家供应商该列**全部有值**（舟谱导入），若整条去掉，
      老板发现某个供应商账期填错了将**没有任何入口**能改 = 又一个"填了改不了"。 */
const FORM_FIELDS = ['name', 'supplier_category', 'contact_person', 'phone',
                     'bank_name', 'bank_account', 'address', 'note',
                     'code', 'mnemonic', 'settlement_method', 'credit_days',
                     'business_license', 'tax_id',
                     'license_type', 'license_expiry']
const NUM_FIELDS = ['credit_days']
/* v990：全屏编辑路由（/archive/suppliers/new、/:id/edit）。同一组件双形态，
   ruleFor 逐级回退自动继承 /archive/suppliers 权限 ⇒ 无需 pages.js 登记。 */
const route = useRoute()
const router = useRouter()
const isFullPage = computed(() => /\/(suppliers\/new|suppliers\/\d+\/edit)$/.test(route.path))
const shellRef = ref(null)
const formOpen = ref(false)
const formSaving = ref(false)
const showMore = ref(false)
const editTarget = ref(null)
const form = ref({})
const baseline = ref({})
const nameErr = ref(false)
const closeHint = ref(false)

/* 未保存改动的判据 —— 同时服务三件事：关闭二次确认、取消按钮文案、遮罩点击拦截。
   🔴 口径必须与 `saveForm` 的 diff 口径**完全一致**（都走 `normVal`），
      否则会出现"提示说没改动、其实有"或反之。 */
const isDirty = computed(() => {
  const f = form.value || {}
  const b = baseline.value || {}
  if (!editTarget.value) {
    // 新建：任意一个字段非空就算有改动
    return FORM_FIELDS.some(k => normVal(k, f[k]) !== '')
  }
  return FORM_FIELDS.some(k => normVal(k, f[k]) !== b[k])
})
const cancelLabel = computed(() => (isDirty.value || closeHint.value) ? '放弃改动' : '取消')

/* 数值归一化：中文输入法常打出**全角数字**（１２３）与中文标点（。、，）。
   先 NFKC 折半角，再把「。」当小数点、「、」「，」当千分位去掉 —— 与站内数字格同一套规则。
   ⚠️ 本项目数字格的病根在**输入层**：用 `type=number` 时浏览器会直接吞掉这些字符，
      用户看到的是「打了没反应」，所以这里用 `type=text + inputmode=numeric`。 */
function numNorm(v) {
  let s = String(v ?? '').trim()
  if (!s) return ''
  s = s.normalize('NFKC').replace(/。/g, '.').replace(/[、，,]/g, '')
  const n = Number(s)
  return isFinite(n) ? n : ''
}
function normVal(k, v) {
  if (NUM_FIELDS.includes(k)) return numNorm(v)
  return String(v ?? '').trim()
}

async function loadList() {
  loading.value = true
  try {
    const q = ['type=supplier',                     // 🔴 必须显式传：不传会把 702 个客户 + 14 个员工一起列出来
               'limit=' + pageSize.value,
               'offset=' + ((page.value - 1) * pageSize.value)]
    if (keyword.value) q.push('keyword=' + encodeURIComponent(keyword.value))
    const d = await api('/api/contacts?' + q.join('&'))
    items.value = d.items || []
    total.value = d.total || 0
  } catch (e) { toast(e.message || '加载供应商失败', 'err') }
  finally { loading.value = false }
}

async function loadOptions() {
  optLoading.value = true
  optError.value = false
  try {
    const d = await api('/api/contacts/options?type=supplier')
    const o = (d && d.options) || {}
    catOptions.value = o.supplier_category || []
    settleOptions.value = o.settlement_method || []
  } catch (e) {
    /* 候选是增强项，失败不影响主流程；但要留痕，让候选面板说清是「没读到」而不是「没有」 */
    optError.value = true
  } finally {
    optLoading.value = false
  }
}

let _t = null
function onFilterChange() {
  clearTimeout(_t)
  _t = setTimeout(() => { page.value = 1; loadList() }, 250)
}
function resetFilters() { keyword.value = ''; page.value = 1; loadList() }
function goPage(p) { if (p < 1 || p > totalPages.value) return; page.value = p; loadList() }
function onPageSizeChange() { page.value = 1; loadList() }

function blankForm() {
  const f = {}
  for (const k of FORM_FIELDS) f[k] = ''
  return f
}
/* v990：列表按钮走路由；watch 路由负责填表。 */
function openAdd() { router.push('/archive/suppliers/new') }
function openEdit(c) { router.push('/archive/suppliers/' + c.id + '/edit') }
function fillAddForm() {
  editTarget.value = null
  form.value = blankForm()
  baseline.value = {}
  showMore.value = false
  formSaving.value = false
  nameErr.value = false
  closeHint.value = false
  formOpen.value = true
}
function fillEditForm(c) {
  editTarget.value = c
  const f = {}
  for (const k of FORM_FIELDS) f[k] = c[k] == null ? '' : String(c[k])
  form.value = f
  /* 🔴 v691 修（v690 审计发现的真 bug）：基线必须与 isDirty 的判据**同口径归一化**。
     原来直接存 `{ ...f }` —— 那是后端来的原始字符串（credit_days = "30"），
     而 isDirty 走 `normVal`，NUM_FIELDS 归一后返回的是**数字** 30
     ⇒ `30 !== "30"` 恒真 ⇒ 编辑一个填了付款账期的供应商，什么都没改也显示「放弃改动」，
     点取消还要走二次确认。症状是「老是问我是不是要放弃」，但界面上看不到任何改动。
     归一化后两边都是 number/string 同型，比较才有意义。 */
  baseline.value = Object.fromEntries(FORM_FIELDS.map((k) => [k, normVal(k, f[k])]))
  showMore.value = false
  formSaving.value = false
  nameErr.value = false
  closeHint.value = false
  formOpen.value = true
}

/* ---- 关闭（UI-SPEC §4.1-④：有未保存改动不得直接关闭） ---- */
function tryClose() {
  if (formSaving.value) return                 // 保存中不许关，避免"关掉了但其实写进去了"
  /* 🔴 v691 修（全量回归探针抓到）：原来只有 `if (isDirty.value) { closeHint = true; return }`，
     漏了 `&& !closeHint.value` ⇒ 只要改过字段，**永远关不掉**（closeHint 已为 true 仍然
     走 return），ESC / X / 点遮罩全部失效，用户只能去点底部「放弃改动」按钮。
     与下面 onCancel 的二次确认写成一致口径：第一次提示，第二次真关。 */
  if (isDirty.value && !closeHint.value) { closeHint.value = true; return }
  formOpen.value = false
}
function onCancel() {
  if (formSaving.value) return
  if (isDirty.value && !closeHint.value) { closeHint.value = true; return }
  formOpen.value = false
}

/* 打开后把焦点移入弹窗 —— v691 起由 components/Modal.vue 统一负责
   （焦点陷阱 + 关闭归还焦点），本页不再自己抢焦点：两处都抢会互相覆盖。 */

async function saveForm() {
  const f = form.value
  nameErr.value = false
  if (!String(f.name || '').trim()) {
    // §4「错误」：字段级呈现优先，toast 只作兜底、不能是唯一呈现
    nameErr.value = true
    toast('请填写供应商名称', 'err')
    return
  }
  formSaving.value = true
  try {
    if (editTarget.value) {
      // **只提交真的改动过的字段**（与商品/客户编辑弹窗同一范式）：
      // 不整表回传 ⇒ 不误清空、不留假痕迹、并发时不吃掉别人刚改的字段。
      const body = {}
      for (const k of FORM_FIELDS) {
        const nv = normVal(k, f[k])
        if (nv === baseline.value[k]) continue
        if (nv === '' && NUM_FIELDS.includes(k)) continue   // 数字留空 = 不动（不写成 0）
        body[k] = nv
      }
      if (!Object.keys(body).length) { toast('没有改动', 'warn'); formSaving.value = false; return }
      await api('/api/contacts/' + editTarget.value.id, { method: 'PUT', body })
      toast('已保存 ' + Object.keys(body).length + ' 处改动', 'ok')
    } else {
      // 🔴 `type` 必须原样传「供应商」：后端 `POST /api/contacts` 早期把请求体 `**d` 展开，
      //    而 `contact_create` 的形参叫 `contact_type` ⇒ `type` 被白名单丢掉、**恒落 customer**
      //    （v387 修，见 `routers/data.py::create_contact` 的长注释）。这里传的值现在真的生效。
      const body = { name: String(f.name).trim(), type: 'supplier' }
      for (const k of FORM_FIELDS) {
        if (k === 'name') continue
        const nv = normVal(k, f[k])
        if (nv === '') continue
        body[k] = nv
      }
      const r = await api('/api/contacts', { method: 'POST', body })
      toast(r && r.id ? '供应商已新建' : '已提交', 'ok')
    }
    // ⚠️ 保持单行：契约按正则钉死这句，加大括号会假红
    formOpen.value = false
    if (isFullPage.value) { router.push('/archive/suppliers'); return }
    await Promise.all([loadList(), loadOptions()])
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { formSaving.value = false }
}

/* ---- ERP 同步 ---- */
async function probeConnectors() {
  try { const s = await api('/api/datasources/v2/chanjet/status'); chanjetLinked.value = !!s.connected } catch { chanjetLinked.value = false }
  try { const s = await api('/api/datasources/v2/kingdee/status'); kingdeeLinked.value = !!s.connected } catch { kingdeeLinked.value = false }
}
async function onSync() {
  if (!chanjetLinked.value && !kingdeeLinked.value) { remindOpen.value = true; return }
  syncBusy.value = true
  try {
    const jobs = []
    if (chanjetLinked.value) jobs.push(api('/api/datasources/v2/chanjet/sync', { method: 'POST', body: { objects: ['suppliers'] } }))
    if (kingdeeLinked.value) jobs.push(api('/api/datasources/v2/kingdee/sync', { method: 'POST', body: { objects: ['suppliers'] } }))
    await Promise.all(jobs)
    toast('已同步供应商档案', 'ok')
    loadList()
  } catch (e) { toast(e.message || '同步失败', 'err') }
  finally { syncBusy.value = false }
}
/* v291（2026-09-27）：入口同判据 —— 能进档案的人**不一定**能进「AI 引擎」
   （业务员能进档案，但不能进连接器/数据源配置）⇒ 不判就会出现"点了被弹回工作台"（假入口）。
   🔴 v311：容器已由「能力中心」更名「AI 引擎」。v768 起这个页名**不再手写** ——
     由 `useGoPage` 从页面注册表反查，改名时提示自动跟着变（上一批清掉的正是这类假指路）。 */
const goConnect = () => goNav('/connect', { before: () => { remindOpen.value = false } })

onMounted(() => {
  loadList(); loadOptions(); probeConnectors()
  if (isFullPage.value) syncFormFromRoute()
})

/* v990 全屏编辑路由联动：路由是表单开不开、开哪一个的唯一真相。 */
let _routeLoadSeq = 0
async function syncFormFromRoute () {
  // v990 BUG 修复：全屏编辑保存后 router.push 回列表会跳过 save 里的 loadList，
  // 且组件因路由派生 computed 复用不重建 ⇒ 借回列表时机补一次刷新。
  if (!isFullPage.value) { formOpen.value = false; loadList(); loadOptions(); return }
  const m = route.path.match(/\/suppliers\/(\d+)\/edit$/)
  if (!m) { fillAddForm(); return }
  const id = Number(m[1])
  let c = items.value.find(x => Number(x.id) === id)
  if (!c) {
    const seq = ++_routeLoadSeq
    try {
      const d = await api('/api/contacts?type=supplier&limit=5000')
      if (seq !== _routeLoadSeq) return
      c = (d.items || []).find(x => Number(x.id) === id)
    } catch { /* 下方统一提示 */ }
  }
  if (c) fillEditForm(c)
  else toast('没找到这家供应商（可能已被删除）', 'err')
}
watch(() => route.path, () => { syncFormFromRoute() })

const formDirty = computed(() => !!formOpen.value && isDirty.value)
onBeforeRouteLeave((_to, _from, next) => {
  if (!isFullPage.value || !formDirty.value) { next(); return }
  const p = shellRef.value?.confirmLeave()
  if (!p || typeof p.then !== 'function') { next(); return }
  p.then(ok => next(ok))
})

/** v990：全屏页返回/取消，回列表（replace 不在历史里留编辑页）。 */
function goBackToList () {
  if (formSaving.value) return
  router.replace('/archive/suppliers')
}
onBeforeUnmount(() => { clearTimeout(_t) })
</script>

<style scoped>
/* 前缀 sup- = 供应商档案（UI-SPEC §6.1）。
   能走全局层的一律走全局层：.page / .page-hd / .card / .btn* / .input / .table-wrap
   / .tbl / .num / .state-empty / .field-err —— 本页**不重定义**任何一个全局件（§6.2）。 */
.sup-actions{display:flex;align-items:center;gap:var(--sp-2);flex-shrink:0;flex-wrap:wrap}
.sup-stat{font-size:var(--fs-sm);color:var(--t2)}
.sup-stat b{font-size:var(--fs-lg);color:var(--t1)}
.sup-sync{font-size:var(--fs-sm);padding:3px var(--sp-h10);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t3);white-space:nowrap}
.sup-sync.linked{background:rgba(var(--suc-rgb),.12);color:var(--suc)}
.sup-sync.unlinked{background:rgba(var(--war-rgb),.12);color:var(--war)}

.sup-panel{padding:var(--sp-5);margin-bottom:var(--sp-4)}
.sup-filters{display:flex;gap:var(--sp-h10);flex-wrap:wrap;align-items:center;margin-bottom:var(--sp-3)}
.sup-search{position:relative;display:flex;align-items:center;flex:0 1 300px;min-width:180px}
.sup-search-ico{position:absolute;left:10px;width:15px;height:15px;color:var(--t3);pointer-events:none}
.sup-kw{width:100%;padding-left:var(--sp-7)}

.tbl td.sup-name{font-weight:600;color:var(--t1)}
.sup-phone{font-variant-numeric:tabular-nums}
.sup-ops{text-align:right;white-space:nowrap}

.sup-pager{display:flex;align-items:center;gap:var(--sp-3);margin-top:var(--sp-4);flex-wrap:wrap}
.sup-pageinfo{font-size:var(--fs-sm);color:var(--t2)}
.sup-size{height:30px;width:auto}

/* 弹窗（v691：定位/层级/圆角/遮罩/三段结构与动画全部由 components/Modal.vue 提供，
   本页只保留「弹窗里长什么样」—— 这些 class 都挂在 slot 内的元素上） */
.sup-tip{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);margin:0 0 var(--sp-3);background:var(--bg2);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm)}
.sup-hint{font-size:var(--fs-sm);color:var(--war);margin-right:auto}

.sup-form{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3) var(--sp-4)}
.sup-form-3{grid-template-columns:repeat(3,minmax(0,1fr))}
@media (max-width:1024px){.sup-form-3{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:720px){.sup-form-3{grid-template-columns:minmax(0,1fr)}}
.sup-form-more{margin-top:var(--sp-3);padding-top:var(--sp-3);border-top:1px dashed var(--border-subtle)}
.sup-f{display:flex;flex-direction:column;gap:5px;font-size:var(--fs-sm);color:var(--t2)}
.sup-f>span{display:flex;align-items:baseline;gap:var(--sp-h6)}
.sup-f i{color:var(--dan);font-style:normal}
.sup-f em{font-size:var(--fs-xs);color:var(--t3);font-style:normal}
.sup-f .input{height:32px;padding:0 var(--sp-h10)}
/* 🔴 2026-12-12：「供应商类别」「结算方式」改用 `SuggestInput` 后，input 不再直接挂在
   `.sup-f` 下，而是套在子组件根节点那层 `.si` div 里。scoped 的 data-v 只落到**子组件的
   根节点**，落不进它内部的 input ⇒ 上面那条 32px 够不到它，它退回全局 `.input` 的
   40px 高 + 16px 内边距。真机实测：同一行里这个字段比隔壁「对接人」高 8px、文字右偏 6px
   （40 vs 32，肉眼一眼看出来）。下面用 :deep() 把同一套尺寸补进去 —— 只补尺寸，
   不碰颜色 / 边框 / 圆角（那些仍由全局 `.input` 提供）。 */
.sup-f :deep(.si-input){height:32px;padding:0 var(--sp-h10)}
.sup-f-full{grid-column:1 / -1}
.sup-ta{height:auto;min-height:60px;padding:var(--sp-2) var(--sp-h10);line-height:var(--lh-normal);resize:vertical;font-family:inherit}
.sup-more{width:100%;margin-top:var(--sp-3);padding:var(--sp-2);border:1px dashed var(--border-subtle);border-radius:var(--radius-sm);
  background:none;color:var(--t2);font-size:var(--fs-sm);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:var(--sp-h6)}
.sup-more:hover{color:var(--p-ink);border-color:var(--p)}
.sup-caret{font-size:var(--fs-xs)}

/* UI-SPEC §3.3：表单型页面**必须**有 640px 断点（四个档案页曾全部为 0 个 @media）。 */
@media (max-width:640px){
  .sup-form{grid-template-columns:1fr}
  .sup-search{flex:1 1 100%}
}
</style>
