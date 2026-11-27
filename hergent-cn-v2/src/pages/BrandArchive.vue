<template>
  <div class="page">
    <div class="page-hd">
      <div>
        <h1>品牌档案</h1>
        <span class="page-sub">维护品牌主档 · 支撑品牌目标与返利</span>
      </div>
    </div>

    <!-- 品牌列表 -->
    <div class="card ba-panel">
      <div class="panel-hd">
        <b>品牌主档</b>
      </div>

      <!-- 新增品牌 -->
      <div class="ba-add-row">
        <!-- v335 按钮级门禁：POST /api/brands ⇒ 模块 data / 动作 create -->
        <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="openCreate">+ 添加品牌</button>
        <!-- v713：已停用品牌默认收起（停用后仍占一行、只是变灰，攒久了列表会越来越长） -->
        <InactiveToggle
          v-model="showInactiveBrand"
          :count="inactiveBrandCount"
          unit="个品牌"
        />
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="brands.length" class="table-wrap freeze-list">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th">序号</th><th>品牌</th><th>厂商</th><th>等级</th>
            <th class="num">关联商品</th><th>状态</th><th></th>
          </tr></thead>
          <tbody>
            <tr v-for="(b, i) in brands" :key="b.id" :class="{ stopped: b.is_active === 0 }">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td>
                {{ b.name }}
                <span v-if="b.is_active === 0" class="ba-stopped-tag">已停用</span>
              </td>
              <td>{{ b.manufacturer || '—' }}</td>
              <td>{{ b.tier || '—' }}</td>
              <td class="num">{{ b.product_count || 0 }}</td>
              <td>
                <span class="ba-status" :class="b.is_active === 0 ? 'off' : 'on'">
                  {{ b.is_active === 0 ? '停用' : '启用' }}
                </span>
              </td>
              <td class="ba-ops">
                <!-- v335 按钮级门禁：编辑=PUT /api/brands/{id} ⇒ data/update；
                     停用·启用=**POST** /api/brands/{id}/toggle ⇒ data/**create**（动作由 HTTP 方法推导） -->
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="openEdit(b)">编辑</button>
                <button v-if="b.is_active !== 0 && canDo('data', 'create')" class="btn btn-ghost btn-sm danger" @click="askDisable(b)">停用</button>
                <button v-else-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" @click="brandToggle(b.id, 1)">启用</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- v713：空态分两种 —— 品牌全被停用时说「还没有品牌」是谎报（品牌在，只是被收起） -->
      <div v-else-if="!brandsAll.length" class="state-empty">还没有品牌，先添加，或在导入/连接器里发现的品牌会进「待审」队列</div>
      <div v-else class="state-empty">
        当前没有启用中的品牌（{{ inactiveBrandCount }} 个已停用，已收起）——<button type="button" class="lnk-btn" @click="showInactiveBrand = true">显示已停用</button>
      </div>
    </div>

    <!-- 待审品牌（决策②：导入/连接器未匹配品牌入队） -->
    <div class="card ba-panel">
      <div class="panel-hd">
        <b>待审品牌</b>
      </div>

      <!-- v725：原先用 .state-empty 显示「加载中…」—— 空态是虚框 + 居中灰字，
           视觉语言是「这里是空的」，与文案矛盾。改真骨架。 -->
      <div v-if="pendingLoading" class="sk-block">
        <span class="skel-line sk-h12" style="width:64%"></span>
        <span class="skel-line sk-h12" style="width:78%"></span>
        <span class="skel-line sk-h12" style="width:52%"></span>
      </div>
      <div v-else-if="pending.length" class="ba-pending-list">
        <div v-for="p in pending" :key="p.id" class="ba-pending-item">
          <div class="ba-pending-info">
            <div class="ba-pending-name">
              {{ p.raw_name }}
              <span class="ba-ref">命中 {{ p.ref_count }} 次</span>
            </div>
            <div class="ba-pending-meta">
              <span v-if="p.source">来源：{{ brandSrcLabel(p.source) }}</span>
              <span v-if="p.created_at">发现于：{{ p.created_at }}</span>
            </div>
          </div>
          <div class="ba-pending-actions">
            <input v-model="p._canonical" class="input ba-canonical" :placeholder="p.raw_name" style="width:150px">
            <!-- v335 按钮级门禁：三者都打 **POST** /api/brands/pending/{id}/resolve
                 ⇒ 模块 data、动作 **create**（`merge` / `dismiss` 在业务上是"改"，
                    但后端动作由 HTTP 方法推导 ⇒ 三个入口同一个动作，门禁必须与后端一致） -->
            <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="!canonicalOf(p)" @click="resolve(p, 'create')">新建为品牌</button>
            <select v-if="canDo('data', 'create')" v-model="p._mergeTarget" class="input ba-merge" style="width:150px">
              <option value="">合并到已有品牌…</option>
              <option v-for="b in activeBrands" :key="b.id" :value="b.name">{{ b.name }}</option>
            </select>
            <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="!p._mergeTarget" @click="resolve(p, 'merge')">合并</button>
            <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm ba-notbrand" title="标记为「不是品牌」：只从待审队列移除，不改动任何商品数据" @click="askDismiss(p)">不是品牌</button>
          </div>
        </div>
      </div>
      <div v-else class="state-empty">待审队列为空</div>
    </div>

    <!-- 新建/编辑品牌弹窗（v691：骨架走公共 Modal；布局放 slot 内的 wrapper，
         因为子组件内部元素只带子组件 scope id，页面 scoped 的 .ba-modal-body 命中不到） -->
    <!-- v990 全屏编辑页（舟谱形态）；字段与弹窗同源。 -->
    <ArchiveEditorShell v-if="isFullPage && formOpen" ref="shellRef"
      :title="formMode === 'create' ? '新建品牌' : ('编辑品牌 · ' + (editTarget?.name || ''))"
      :columns="3" :dirty="formDirty" :show-save-add="false"
      @back="goBackToList" @save="saveForm">
      <div class="ba-fields ba-fields-3">
        <label class="ba-field"><span>品牌名称 *</span><input v-model="editForm.name" class="input" placeholder="必填，如 蒙牛 / 伊利"></label>
        <label class="ba-field"><span>厂商</span><input v-model="editForm.manufacturer" class="input"></label>
        <label class="ba-field"><span>等级</span><input v-model="editForm.tier" class="input" placeholder="如 KA / BC / 便利店"></label>
        <label class="ba-field"><span>统一社会信用代码</span><input v-model="editForm.credit_code" class="input"></label>
        <label class="ba-field"><span>官网</span><input v-model="editForm.website" class="input"></label>
        <label class="ba-field"><span>联系方式</span><input v-model="editForm.contact_info" class="input"></label>
        <label class="ba-field ba-field-wide"><span>备注</span><input v-model="editForm.description" class="input"></label>
      </div>
    </ArchiveEditorShell>

    <Modal v-if="!isFullPage" guard-close :show="formOpen" :width="460"
           :title="formMode === 'create' ? '新建品牌' : ('编辑品牌 · ' + (editTarget?.name || ''))"
           @close="formOpen = false">
      <div class="ba-fields">
        <label class="ba-field"><span>品牌名称 *</span><input v-model="editForm.name" class="input" placeholder="必填，如 蒙牛 / 伊利"></label>
        <label class="ba-field"><span>厂商</span><input v-model="editForm.manufacturer" class="input"></label>
        <label class="ba-field"><span>等级</span><input v-model="editForm.tier" class="input" placeholder="如 KA / BC / 便利店"></label>
        <label class="ba-field"><span>统一社会信用代码</span><input v-model="editForm.credit_code" class="input"></label>
        <label class="ba-field"><span>官网</span><input v-model="editForm.website" class="input"></label>
        <label class="ba-field"><span>联系方式</span><input v-model="editForm.contact_info" class="input"></label>
        <label class="ba-field ba-field-wide"><span>备注</span><input v-model="editForm.description" class="input"></label>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="formOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="!editForm.name.trim()" @click="saveForm">保存</button>
      </template>
    </Modal>

    <!-- 停用确认弹窗 -->
    <Modal guard-close :show="disableOpen" :width="460" title="停用品牌" @close="disableOpen = false">
      <p class="ba-tip warn-text">确认停用「{{ disableTarget?.name }}」？<br>停用后该品牌仍保留在历史商品记录里，只是不再作为可选规范品牌。</p>
      <template #footer>
        <button class="btn btn-ghost" @click="disableOpen = false">取消</button>
        <button class="btn btn-danger" @click="confirmDisable">确认停用</button>
      </template>
    </Modal>
    <!-- 「不是品牌」确认弹窗（防误点：说清「不改商品数据」这一关键语义） -->
    <Modal guard-close :show="dismissOpen" :width="580" title="标记为「不是品牌」" @close="dismissOpen = false">
      <p class="ba-tip">确认把「<b>{{ dismissTarget?.raw_name }}</b>」（命中 {{ dismissTarget?.ref_count }} 个商品）标记为<b>不是品牌</b>？</p>
      <ul class="ba-bullets">
        <li class="ok-line">这条会从待审队列移除，以后<b>不再</b>反复提示（这个决定会记下来）。</li>
        <li class="warn-line">想反悔：到上方「<b>+ 添加品牌</b>」把它建成品牌即可 —— 建成后它反而会出现在各处的品牌下拉里。</li>
        <li class="warn-line">它<b>不会</b>改动任何商品的品牌字段 —— 关联商品的品牌名仍是「{{ dismissTarget?.raw_name }}」。</li>
        <li class="warn-line">若要让这些商品彻底从「本期预报」的品牌筛选里消失，请到<b>商品档案</b>把它们<b>停用</b>（停用可逆，不影响历史订单与统计）。</li>
      </ul>
      <p class="ba-tip dim">还拿不准的话，先点「取消」，留着以后再决定。</p>
      <template #footer>
        <button class="btn btn-ghost" @click="dismissOpen = false">取消</button>
        <button class="btn btn-primary" @click="confirmDismiss">确认不是品牌</button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import Skeleton from '../components/Skeleton.vue'
import Modal from '../components/Modal.vue'
/* v713：已停用品牌默认收起 —— 全站统一件，口径见 composables/useInactiveFilter.js */
import InactiveToggle from '../components/InactiveToggle.vue'
import { useInactiveFilter } from '../composables/useInactiveFilter'
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import ArchiveEditorShell from '../components/archive/ArchiveEditorShell.vue'
import { api } from '../api/client'
import { toast, canDo } from '../store'

const loading = ref(false)
const pendingLoading = ref(false)
/* v713：`brandsAll` = 接口全量（含停用，接口本来就传 include_inactive:1）；
   `brands` = 渲染视图（默认剔除停用，开关展开）。切换是纯前端过滤 ⇒ 零请求、即时生效。 */
const brandsAll = ref([])
const {
  showInactive: showInactiveBrand,
  inactiveCount: inactiveBrandCount,
  list: brands,
} = useInactiveFilter(brandsAll)
const pending = ref([])

/* ⚠️ 下拉候选要基于**全量**：把已停用品牌从「品牌目标」等处的候选里删掉，
   会让历史配置回填时选中一个不存在的选项（显示为空，保存即丢）。 */
const activeBrands = computed(() => brandsAll.value.filter(b => b.is_active !== 0))

/* 🔴 brand_pending.source 是后端内部标识（生产实测 backfill / unit_test / selftest），
   直接渲染会把英文枚举印在界面上 ⇒ 映射成中文；兜底也必须是中文。 */
function brandSrcLabel(s) {
  return ({
    backfill: '历史数据自动补齐',
    write: '从商品档案发现',
    manual: '手工添加',
    import: '导入时发现',
    unit_test: '测试数据',
    selftest: '自检数据',
  })[s] || '自动发现'
}

/* ---- 新建 / 编辑（统一弹窗） ---- */
/* v990 全屏编辑路由：ruleFor 逐级回退自动继承 /archive/brands 权限。 */
const route = useRoute()
const router = useRouter()
const isFullPage = computed(() => /\/(brands\/new|brands\/\d+\/edit)$/.test(route.path))
const shellRef = ref(null)
const formOpen = ref(false)
const formMode = ref('create') // 'create' | 'edit'
const editTarget = ref(null)
const editForm = reactive({ name: '', manufacturer: '', tier: '', credit_code: '', website: '', contact_info: '', description: '' })

/* ---- 停用 ---- */
const disableOpen = ref(false)
const disableTarget = ref(null)

/* ---- 待审：标记为「不是品牌」 ---- */
const dismissOpen = ref(false)
const dismissTarget = ref(null)

function canonicalOf(p) { return (p._canonical || '').trim() || p.raw_name }

async function loadBrands() {
  loading.value = true
  try {
    const d = await api('/api/brands?include_inactive=1')
    brandsAll.value = Array.isArray(d) ? d : []
  } catch (e) { toast(e.message || '加载品牌失败', 'err') }
  finally { loading.value = false }
}

async function loadPending() {
  pendingLoading.value = true
  try {
    const d = await api('/api/brands/pending')
    pending.value = (Array.isArray(d) ? d : []).map(p => ({ ...p, _canonical: '', _mergeTarget: '' }))
  } catch (e) { toast(e.message || '加载待审品牌失败', 'err') }
  finally { pendingLoading.value = false }
}

function openCreate () { router.push('/archive/brands/new') }
function openEdit (b) { router.push('/archive/brands/' + b.id + '/edit') }
function fillCreate () {
  editTarget.value = null
  editForm.name = ''
  editForm.manufacturer = ''
  editForm.tier = ''
  editForm.credit_code = ''
  editForm.website = ''
  editForm.contact_info = ''
  editForm.description = ''
  formMode.value = 'create'
  formOpen.value = true
}

function fillEdit (b) {
  editTarget.value = b
  editForm.name = b.name || ''
  editForm.manufacturer = b.manufacturer || ''
  editForm.tier = b.tier || ''
  editForm.credit_code = b.credit_code || ''
  editForm.website = b.website || ''
  editForm.contact_info = b.contact_info || ''
  editForm.description = b.description || ''
  formMode.value = 'edit'
  formOpen.value = true
}

async function saveForm() {
  const f = editForm
  if (!f.name.trim()) { toast('请输入品牌名称', 'err'); return }
  const body = {
    name: f.name.trim(),
    manufacturer: f.manufacturer || undefined,
    tier: f.tier || undefined,
    credit_code: f.credit_code || undefined,
    website: f.website || undefined,
    contact_info: f.contact_info || undefined,
    description: f.description || undefined,
  }
  try {
    if (formMode.value === 'create') {
      await api('/api/brands', { method: 'POST', body })
      toast('已添加品牌', 'ok')
    } else {
      await api('/api/brands/' + editTarget.value.id, { method: 'PUT', body })
      toast('已保存', 'ok')
    }
    formOpen.value = false
    if (isFullPage.value) { router.push('/archive/brands'); return }
    loadBrands()
  } catch (e) { toast(e.message || '保存失败', 'err') }
}

function askDisable(b) { disableTarget.value = b; disableOpen.value = true }
async function confirmDisable() {
  const b = disableTarget.value
  disableOpen.value = false
  await brandToggle(b.id, 0)
}
async function brandToggle(bid, val) {
  try {
    await api('/api/brands/' + bid + '/toggle', { method: 'POST', body: { is_active: val } })
    toast(val ? '已启用品牌' : '已停用品牌', 'ok')
    loadBrands()
  } catch (e) { toast(e.message || '操作失败', 'err') }
}

/* ---- 待审处理 ---- */
function askDismiss(p) { dismissTarget.value = p; dismissOpen.value = true }
async function confirmDismiss() {
  const p = dismissTarget.value
  dismissOpen.value = false
  if (p) await resolve(p, 'dismiss')
}

async function resolve(p, action) {
  try {
    const body = { action }
    if (action === 'create') body.target_name = canonicalOf(p)
    if (action === 'merge') body.target_name = p._mergeTarget
    const r = await api('/api/brands/pending/' + p.id + '/resolve', { method: 'POST', body })
    const msg = action === 'dismiss'
      ? '已标记为「不是品牌」：以后不再提示，也未改动任何商品数据'
      : ('已归一为「' + (r?.canonical || canonicalOf(p)) + '」，商品已改挂')
    toast(msg, 'ok')
    loadPending()
    loadBrands()
  } catch (e) { toast(e.message || '处理失败', 'err') }
}

onMounted(() => {
  loadBrands()
  loadPending()
  if (isFullPage.value) syncFormFromRoute()
})

let _seq = 0
async function syncFormFromRoute () {
  // v990 BUG 修复：全屏编辑保存后 router.push 回列表会跳过 save 里的 loadBrands，
  // 且组件因路由派生 computed 复用不重建 ⇒ 借回列表时机补一次刷新。
  if (!isFullPage.value) { formOpen.value = false; loadBrands(); return }
  const m = route.path.match(/\/brands\/(\d+)\/edit$/)
  if (!m) { fillCreate(); return }
  const id = Number(m[1])
  let b = brandsAll.value.find(x => Number(x.id) === id)
  if (!b) {
    const s = ++_seq
    try { const d = await api('/api/brands?limit=5000'); if (s !== _seq) return; b = (d.items || []).find(x => Number(x.id) === id) } catch {}
  }
  if (b) fillEdit(b); else toast('没找到这个品牌', 'err')
}
watch(() => route.path, () => { syncFormFromRoute() })
const formDirty = computed(() => !!formOpen.value && !!editForm.name.trim())
onBeforeRouteLeave((_to, _from, next) => {
  if (!isFullPage.value || !formDirty.value) { next(); return }
  const p = shellRef.value?.confirmLeave()
  if (!p || typeof p.then !== 'function') { next(); return }
  p.then(ok => next(ok))
})
function goBackToList () { router.replace('/archive/brands') }
</script>

<style scoped>
.ba-panel{padding:var(--sp-5);margin-bottom:var(--sp-4)}
.ba-tip{font-size:var(--fs-sm);color:var(--t2);margin:var(--sp-1) 0 var(--sp-4);line-height:var(--lh-normal)}
.ba-tip.dim{color:var(--t3);font-size:var(--fs-sm);margin-bottom:0}
.ba-bullets{margin:0 0 var(--sp-3);padding-left:var(--sp-5);font-size:var(--fs-sm);line-height:var(--lh-loose);color:var(--t2)}
.ba-bullets li{margin-bottom:var(--sp-h6)}
.ba-bullets .ok-line{color:var(--t2)}
.ba-bullets .warn-line{color:var(--war)}
.ba-bullets b{color:var(--t1)}
.ba-notbrand{color:var(--t3)}
.tag{font-size:var(--fs-sm);padding:3px var(--sp-h10);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t3);white-space:nowrap}

.ba-add-row{display:flex;gap:var(--sp-2);margin-bottom:var(--sp-4);flex-wrap:wrap}
.ba-ops{white-space:nowrap}
.ba-ops .btn{margin-left:var(--sp-h6)}

.ba-stopped-tag{display:inline-block;margin-left:var(--sp-h6);font-size:var(--fs-xs);padding:1px 7px;border-radius:var(--radius-sm);background:var(--st-draft-bg);color:var(--st-draft-txt)}
.ba-status{font-size:var(--fs-sm);padding:var(--sp-h2) var(--sp-2);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t3)}
.ba-status.on{background:rgba(var(--suc-rgb),.12);color:var(--suc)}
.ba-status.off{background:rgba(var(--t3-rgb),.14);color:var(--t3)}
.tbl tbody tr.stopped td{color:var(--t3);background:var(--bg2)}

/* 待审 */
.ba-pending-list{display:flex;flex-direction:column;gap:var(--sp-h10)}
.ba-pending-item{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-4);padding:var(--sp-3) var(--sp-4);border:1px solid var(--bd);border-radius:var(--radius-md);flex-wrap:wrap}
.ba-pending-info{min-width:0}
.ba-pending-name{font-size:var(--fs-md);font-weight:600;color:var(--t1);display:flex;align-items:center;gap:var(--sp-2)}
.ba-ref{font-size:var(--fs-xs);font-weight:400;color:var(--war);background:rgba(var(--war-rgb),.1);padding:1px 7px;border-radius:var(--radius-sm)}
.ba-pending-meta{font-size:var(--fs-sm);color:var(--t3);margin-top:var(--sp-1);display:flex;gap:var(--sp-4);flex-wrap:wrap}
.ba-pending-actions{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap}
.ba-canonical{height:30px}
.ba-merge{height:30px}

/* 弹窗（v691：骨架与定位/层级/圆角/遮罩统一由 components/Modal.vue 提供，
   本页只保留「弹窗里长什么样」的字段布局；这些 class 挂在 slot 内元素上，
   因而带得到本组件的 scope id） */
.ba-fields{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3) var(--sp-4)}
.ba-fields-3{grid-template-columns:repeat(3,minmax(0,1fr))}
@media (max-width:1024px){.ba-fields-3{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ba-field{display:flex;flex-direction:column;gap:var(--sp-h6);font-size:var(--fs-sm);color:var(--t2)}
.ba-field-wide{grid-column:1 / -1}

.btn.danger{color:var(--dan)}
.btn-danger{background:var(--dan-solid);color:#fff;border:none}
.btn-danger:hover{filter:brightness(.95)}
.warn-text{color:var(--dan);font-weight:500}

</style>
