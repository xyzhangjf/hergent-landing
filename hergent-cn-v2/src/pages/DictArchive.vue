<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>单据选项</h1>
        <span class="page-sub">
          开单、收付款时下拉框里能选的值都来自这里 —— 账户、费用类别、收入类别、调账类型、标签、结算期限、业务类型、会计科目。
          <b>被单据用过的条目不能删除，只能「停用」</b>（停用后新单不再出现，老单据仍显示原名）。
        </span>
      </div>
      <div class="da-actions">
        <span class="da-stat" v-if="!loadingTypes">{{ types.length }} 类 · 共 {{ totalRows }} 条</span>
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="reload">
          <Icon name="refresh" :size="14" /> 刷新
        </button>
      </div>
    </div>

    <div class="da-wrap">
      <!-- 左侧：8 类字典（元数据来自后端 GET /api/dicts，前端不写第二份清单） -->
      <aside class="da-rail" aria-label="选项类型">
        <button v-for="t in types" :key="t.key" class="da-rail-item"
                :class="{ on: t.key === activeKey }" @click="selectType(t.key)">
          <span class="da-rail-name">{{ t.label }}</span>
          <span class="da-rail-n" :class="{ zero: !t.count }">{{ t.count == null ? '—' : t.count }}</span>
        </button>
      </aside>

      <section class="card da-main">
        <div class="da-head">
          <div class="da-head-txt">
            <h2>{{ cur.label || '—' }}</h2>
            <p>{{ cur.hint }}</p>
          </div>
          <div class="da-head-ops">
            <select v-if="isTagMode" v-model="tagType" class="input da-tagtype" aria-label="适用对象" @change="load">
              <option value="">全部适用对象</option>
              <option value="contact">客户</option>
              <option value="product">商品</option>
              <option value="supplier">供应商</option>
            </select>
            <div class="da-search">
              <Icon name="search" :size="14" class="da-search-ico" />
              <input v-model="keyword" class="input da-kw" aria-label="搜索" placeholder="按名称搜索" @input="onSearch">
            </div>
            <label v-if="hasActiveCol" class="da-chk">
              <input type="checkbox" v-model="includeInactive" @change="load"> 含已停用
            </label>
            <button v-if="canCreate" class="btn btn-primary btn-sm" @click="openCreate">
              <Icon name="plus" :size="14" /> 新增{{ cur.label }}
            </button>
          </div>
        </div>

        <div v-if="lockedMsg" class="da-locked">{{ lockedMsg }}</div>

        <Skeleton v-if="loading" />
        <div v-else-if="!rows.length" class="da-empty">
          这一类还没有值。点右上角「新增{{ cur.label }}」建第一条。
        </div>
        <div v-else class="table-wrap da-tablewrap">
          <table class="tbl">
            <thead>
              <tr>
                <th v-for="f in visibleFields" :key="f.name"
                    :class="{ num: isNum(f) }">{{ f.label }}</th>
                <th v-if="hasActiveCol">启停</th>
                <th class="da-ops-th">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="rowKey(r)" :class="{ 'da-off': hasActiveCol && !r.is_active }">
                <td v-for="f in visibleFields" :key="f.name" :class="{ num: isNum(f) }">
                  <template v-if="f.type === 'bool'">
                    <span :class="r[f.name] ? 'da-yes' : 'da-no'">{{ r[f.name] ? '是' : '否' }}</span>
                  </template>
                  <template v-else-if="f.type === 'select' && optionLabel(f, r[f.name])">
                    <span class="da-chip">{{ optionLabel(f, r[f.name]) }}</span>
                  </template>
                  <template v-else-if="f.type === 'money'">
                    {{ r[f.name] == null || r[f.name] === '' ? '—' : money(r[f.name]) }}
                  </template>
                  <template v-else>
                    <span :class="{ 'da-name': f.name === cur.pk || f.name === 'name' }">
                      {{ r[f.name] === null || r[f.name] === '' ? '—' : r[f.name] }}
                    </span>
                  </template>
                </td>
                <td v-if="hasActiveCol">
                  <button class="da-mini" :disabled="!canUpdate"
                          @click="toggleActive(r)">{{ r.is_active ? '停用' : '恢复' }}</button>
                </td>
                <td class="da-ops">
                  <button class="da-mini" :disabled="!canUpdate" @click="openEdit(r)">编辑</button>
                  <button class="da-mini da-mini-danger" :disabled="!canDelete"
                          @click="removeRow(r)">删除</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="rows.length" class="da-foot">
          共 {{ rows.length }} 条{{ includeInactive && hasActiveCol ? '（含已停用）' : '' }}。
          删除前系统会先查引用，被单据用过的只能停用。
        </div>
      </section>
    </div>

    <Modal :show="dialog" :width="560" :title="editId ? ('编辑' + cur.label) : ('新增' + cur.label)"
           @close="dialog = false">
      <div class="da-form">
        <div v-for="f in editableFields" :key="f.name" class="da-fld">
          <label class="da-lab">
            {{ f.label }}<span v-if="f.required" class="da-req">必填</span>
          </label>
          <select v-if="f.type === 'select'" v-model="form[f.name]" class="input" :aria-label="f.label">
            <option value="">（不填）</option>
            <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <label v-else-if="f.type === 'bool'" class="da-bool">
            <input type="checkbox" :checked="!!form[f.name]"
                   :aria-label="f.label"
                   @change="form[f.name] = $event.target.checked ? 1 : 0">
            {{ f.label }}
          </label>
          <input v-else class="input" :type="isNum(f) ? 'number' : 'text'"
                 :aria-label="f.label"
                 :disabled="!!editId && f.name === cur.pk"
                 :value="form[f.name] == null ? '' : form[f.name]"
                 @input="setField(f, $event.target.value)">
          <span v-if="f.hint" class="da-fhint">{{ f.hint }}</span>
        </div>
        <div v-if="formErr" class="da-ferr">{{ formErr }}</div>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="dialog = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
/* S2（档案管理弹窗缺口 · 2026-11-20）单据选项维护
   ==========================================================================
   对标舟谱「档案管理」里的字典类入口（账户 / 费用 / 收入 / 调账 / 往来标签 /
   结算期限 / 业务类型 / 科目）。**8 张表早就存在**（费用类别 59 行、科目 343 行、
   业务类型 6 行…），此前缺的只是一个能维护它们的界面 —— 见开发计划 §9.2。

   三条硬约束（改之前先看）：
   ① **一个页面服务 8 类**：字段清单、类型、选项全部来自后端 `GET /api/dicts`
      的元数据，前端不写第二份字典定义（两份必然漂移）。
   ② **删除前先查引用**：后端 `DELETE /api/dicts/{type}/{id}` 有引用会返回 400 +
      引用笔数；这里把这句话原样展示给用户，并引导「停用」——停用后下拉消失、
      历史单据仍显示原名（停用 ≠ 删除）。
   ③ **不用英文缩写**：类型/状态一律显示中文标签（后端 options 已带 label）。
*/
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Modal from '../components/Modal.vue'
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
import { api } from '../api/client'
import { toast, canDo, confirm, store } from '../store'

const types = ref([])
const activeKey = ref('accounts')
/* S6（2026-11-20 v984）：侧栏有 8 个入口指向本页（账户管理 / 费用类别 / … / 会计科目），
   靠 `?type=` 决定落在哪一类。**拆的是入口，不是代码** —— 本页仍是一页服务 8 类。
   只认后端真实存在的 key：URL 里写错 / 换了库少了某类，就落回第一类，不白屏。 */
const route = useRoute()
const router = useRouter()
const loadingTypes = ref(false)
const loading = ref(false)
const rows = ref([])
const keyword = ref('')
const includeInactive = ref(false)
const tagType = ref('')
const lockedMsg = ref('')

const dialog = ref(false)
const editId = ref('')
const form = ref({})
const formErr = ref('')
const saving = ref(false)

const cur = computed(() => types.value.find(t => t.key === activeKey.value) || {})
const fields = computed(() => cur.value.fields || [])
const pkName = computed(() => cur.value.pk || 'id')
const isTagMode = computed(() => activeKey.value === 'tags')
/* 有 is_active 列才能「停用/恢复」。后端在标签与其他字典上都用 is_active 表示启停；
   `chart_of_accounts` 也有该列。故按字段判断，不按类型名写死。 */
const hasActiveCol = computed(() => fields.value.some(f => f.name === 'is_active') || isTagMode.value)

/* 老板 / 管理员：`store.user` 由 /api/auth/permissions 回填（主角色 + 兼任角色）。
   用途只有一个 —— 把 admin_only 字段（账户期初余额等）对非老板藏起来。
   🔴 这是显示层便利，不是权限边界：后端 `_pick_payload` 会对非老板直接 403。 */
const isBoss = computed(() => {
  const u = store.user || {}
  const rs = [u.role, ...(u.roles || [])].filter(Boolean)
  return rs.includes('boss') || rs.includes('admin')
})
/* admin_only 字段（如账户期初余额、会计科目全部）对非老板隐藏 */
const visibleFields = computed(() => fields.value.filter(f => !f.admin_only || isBoss.value))
const editableFields = computed(() => fields.value.filter(f => f.name !== 'is_active'))
const canCreate = computed(() => canDo('data', 'create') && !cur.value.admin_write)
const canUpdate = computed(() => canDo('data', 'update'))
const canDelete = computed(() => canDo('data', 'delete'))

const totalRows = computed(() => types.value.reduce((s, t) => s + (Number(t.count) || 0), 0))

function isNum (f) { return f.type === 'int' || f.type === 'money' || f.type === 'number' }
function rowKey (r) { return String(r[pkName.value]) }
function optionLabel (f, v) {
  const o = (f.options || []).find(x => x.value === v)
  return o ? o.label : ''
}
function money (n) {
  return '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

async function loadTypes () {
  loadingTypes.value = true
  try {
    const d = await api('/api/dicts')
    types.value = Array.isArray(d) ? d : (d.items || [])
    /* 先认 URL 里的 `?type=`（侧栏 8 个入口各带一个），再兜底第一类 */
    const want = String((route.query && route.query.type) || '')
    if (want && types.value.some(t => t.key === want)) activeKey.value = want
    if (!types.value.some(t => t.key === activeKey.value) && types.value.length) {
      activeKey.value = types.value[0].key
    }
  } catch (e) {
    toast(e.message || '单据选项类型加载失败', 'err')
  } finally { loadingTypes.value = false }
}

async function load () {
  if (!cur.value.key) return
  loading.value = true
  lockedMsg.value = ''
  try {
    const qs = new URLSearchParams()
    if (keyword.value.trim()) qs.set('keyword', keyword.value.trim())
    if (includeInactive.value) qs.set('include_inactive', '1')
    if (isTagMode.value && tagType.value) qs.set('tag_type', tagType.value)
    const d = await api('/api/dicts/' + cur.value.key + (qs.toString() ? '?' + qs : ''))
    rows.value = (d && d.items) || []
  } catch (e) {
    rows.value = []
    /* 403 要说清是权限，不要说成"暂无数据" —— 否则用户会以为字典是空的 */
    lockedMsg.value = e.status === 403
      ? '你的角色没有「档案管理」权限，看不到这一类选项。'
      : (e.message || '加载失败')
  } finally { loading.value = false }
}

function reload () {
  loadTypes().then(load)
}

let searchTimer = null
function onSearch () {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(load, 250)
}

function selectType (k) {
  if (activeKey.value === k) return
  activeKey.value = k
  keyword.value = ''
  includeInactive.value = false
  tagType.value = ''
  rows.value = []
  /* 侧栏高亮跟着走：`entryMatches` 逐键比 `q`，不写回 URL 就会出现
     「停在收入类别、侧栏还亮着账户管理」。replace 不新增历史记录。 */
  if (String(route.query.type || '') !== k) {
    router.replace({ path: route.path, query: { ...route.query, type: k } }).catch(() => {})
  }
  load()
}

/* 从侧栏在 8 个入口之间直接切换时，本页**不重建**（同一个 path），
   只变 `?type=` ⇒ 必须 watch，否则点「结算期限」停在原地不动。 */
watch(() => route.query.type, (t) => {
  const k = String(t || '')
  if (!k || k === activeKey.value) return
  if (!types.value.some(x => x.key === k)) return
  activeKey.value = k
  keyword.value = ''
  includeInactive.value = false
  tagType.value = ''
  rows.value = []
  load()
})

function blankForm () {
  const o = {}
  for (const f of editableFields.value) o[f.name] = f.type === 'bool' ? 0 : ''
  return o
}

function openCreate () {
  editId.value = ''
  form.value = blankForm()
  if (isTagMode.value) form.value.tag_type = tagType.value || 'product'
  formErr.value = ''
  dialog.value = true
}

function openEdit (r) {
  editId.value = rowKey(r)
  const o = {}
  for (const f of editableFields.value) {
    const v = r[f.name]
    o[f.name] = v == null ? (f.type === 'bool' ? 0 : '') : v
  }
  form.value = o
  formErr.value = ''
  dialog.value = true
}

function setField (f, v) {
  /* 🔴 编辑格子打字纪律：不在输入时改写用户输入（不 trim、不补 0、不转数字），
     原样缓冲；只有空串才落成 null，提交时后端统一归一。 */
  form.value[f.name] = v === '' ? null : v
}

async function save () {
  formErr.value = ''
  for (const f of editableFields.value) {
    if (f.required && (form.value[f.name] === null || form.value[f.name] === '')) {
      formErr.value = '「' + f.label + '」不能为空'
      return
    }
  }
  saving.value = true
  try {
    const body = {}
    for (const f of editableFields.value) body[f.name] = form.value[f.name]
    if (editId.value) {
      await api('/api/dicts/' + cur.value.key + '/' + encodeURIComponent(editId.value),
                { method: 'PUT', body })
      toast('已保存')
    } else {
      await api('/api/dicts/' + cur.value.key, { method: 'POST', body })
      toast('已新增')
    }
    dialog.value = false
    await loadTypes()
    await load()
  } catch (e) {
    formErr.value = e.message || '保存失败'
  } finally { saving.value = false }
}

async function toggleActive (r) {
  const next = r.is_active ? 0 : 1
  if (!next) {
    const ok = await confirm('停用「' + (r[cur.value.name_col] || rowKey(r)) + '」？\n停用后它不再出现在下拉里，但历史单据仍显示原名，之后可随时恢复。',
                             { title: '停用这一条', confirmLabel: '停用' })
    if (!ok) return
  }
  try {
    await api('/api/dicts/' + cur.value.key + '/' + encodeURIComponent(rowKey(r)),
              { method: 'PUT', body: { is_active: next } })
    toast(next ? '已恢复' : '已停用')
    await loadTypes(); await load()
  } catch (e) { toast(e.message || '操作失败', 'err') }
}

async function removeRow (r) {
  const name = r[cur.value.name_col] || rowKey(r)
  const ok = await confirm('删除「' + name + '」？\n若它已被单据引用，系统会拦下并告诉你被用了几笔（那种情况请改用「停用」）。',
                           { title: '删除这一条', confirmLabel: '删除' })
  if (!ok) return
  try {
    const d = await api('/api/dicts/' + cur.value.key + '/' + encodeURIComponent(rowKey(r)),
                        { method: 'DELETE' })
    toast(d && d.soft ? '已停用（这项不能硬删，已改为停用）' : '已删除')
    await loadTypes(); await load()
  } catch (e) {
    /* 有引用时后端返回 400 + 引用明细；原样展示，别吞成"删除失败" */
    toast(e.message || '删除失败', 'err')
  }
}

onMounted(async () => {
  await loadTypes()
  /* URL 没带 `?type=`（从页签栏、旧书签、或直接敲地址进来）时补上当前这一类 ——
     否则侧栏那 8 个业务入口**一个都不亮**，用户会以为自己点错了页面。 */
  if (!String(route.query.type || '') && activeKey.value) {
    router.replace({ path: route.path, query: { ...route.query, type: activeKey.value } }).catch(() => {})
  }
  await load()
})
</script>

<style scoped>
.page { display: flex; flex-direction: column; height: 100% }
.da-actions { display: flex; align-items: center; gap: var(--sp-3) }
.da-stat { color: var(--t2); font-size: var(--fs-sm) }
.da-wrap { display: flex; gap: var(--sp-4); flex: 1 1 0; min-height: 0 }
.da-rail {
  width: 168px; flex: 0 0 168px; display: flex; flex-direction: column; gap: var(--sp-1);
  padding: var(--sp-2); background: var(--bg2); border: 1px solid var(--bd);
  border-radius: var(--radius-md); overflow: auto;
}
.da-rail-item {
  display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2);
  padding: var(--sp-2) var(--sp-3); border: 0; border-radius: var(--radius-sm);
  background: transparent; color: var(--t2); font-family: inherit; font-size: var(--fs-sm);
  text-align: left; cursor: pointer;
}
.da-rail-item:hover { background: var(--bg3); color: var(--t1) }
.da-rail-item.on { background: rgba(var(--p-rgb), .12); color: var(--p-ink); font-weight: 600 }
.da-rail-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.da-rail-n { color: var(--t3); font-size: var(--fs-sm); font-variant-numeric: tabular-nums }
.da-rail-n.zero { opacity: .55 }
.da-main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; padding: var(--sp-4); min-height: 0 }
.da-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); flex-wrap: wrap }
.da-head-txt h2 { margin: 0 0 var(--sp-1); font-size: var(--fs-md); color: var(--t1) }
.da-head-txt p { margin: 0; max-width: 62ch; color: var(--t3); font-size: var(--fs-sm); line-height: var(--lh-relaxed) }
.da-head-ops { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap }
.da-search { position: relative }
.da-search-ico { position: absolute; left: var(--sp-2); top: 50%; transform: translateY(-50%); color: var(--t3) }
.da-kw { padding-left: var(--sp-7); width: 180px }
.da-tagtype { width: 128px }
.da-chk { display: flex; align-items: center; gap: var(--sp-1); color: var(--t2); font-size: var(--fs-sm); cursor: pointer }
.da-locked { margin-top: var(--sp-3); padding: var(--sp-3); border-radius: var(--radius-sm); background: rgba(var(--war-rgb), .1); color: var(--war); font-size: var(--fs-sm) }
.da-tablewrap { margin-top: var(--sp-3); overflow: auto; flex: 1 1 0; min-height: 0 }
.da-off { opacity: .55 }
.da-name { font-weight: 600; color: var(--t1) }
.da-yes { color: var(--ok) }
.da-no { color: var(--t3) }
.da-chip { display: inline-block; padding: var(--sp-1) var(--sp-2); border-radius: var(--radius-sm); background: var(--bg3); color: var(--t2); font-size: var(--fs-sm) }
.da-ops-th { width: 108px }
.da-ops { white-space: nowrap }
.da-mini {
  border: 0; background: none; padding: 0 var(--sp-2); font-family: inherit;
  font-size: var(--fs-sm); color: var(--p-ink); cursor: pointer;
}
.da-mini:disabled { color: var(--t3); cursor: not-allowed }
.da-mini-danger { color: var(--danger-txt) }
.da-empty { padding: var(--sp-8) 0; text-align: center; color: var(--t3); font-size: var(--fs-sm) }
.da-foot { margin-top: var(--sp-3); color: var(--t3); font-size: var(--fs-sm) }
.da-form { display: flex; flex-direction: column; gap: var(--sp-3) }
.da-fld { display: flex; flex-direction: column; gap: var(--sp-1) }
.da-lab { color: var(--t2); font-size: var(--fs-sm); font-weight: 600 }
.da-req { margin-left: var(--sp-2); color: var(--danger-txt); font-weight: 400 }
.da-fhint { color: var(--t3); font-size: var(--fs-sm) }
.da-bool { display: flex; align-items: center; gap: var(--sp-2); color: var(--t2); font-size: var(--fs-sm); cursor: pointer }
.da-ferr { color: var(--danger-txt); font-size: var(--fs-sm) }
</style>
