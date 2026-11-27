<template>
  <Modal :show="show" :width="700" title="单位档案" @close="close">
    <div class="ud">
      <!-- 🔴 这段是这一屏的全部设计约束，别删：
           单位名是「商品档案的文本引用」，所以这里维护的是**候选名单**，
           换算（1 件 = 24 瓶）的权威仍在每个商品的「包装单位」里。
           写成可改换算的话，开单换算会与商品档案分叉。 -->
      <p class="ud-tip">
        这里维护<b>单位名候选</b>：商品档案填单位时从这里挑，免得同一个「件」被录成「件装」「PCS」。
        <b>换算不在这里</b>——「1 件 = 24 瓶」写在每个商品的「包装单位」里，本页不改、也不参与开单换算。
      </p>

      <div class="ud-bar">
        <button v-if="canCreate" class="btn btn-primary btn-sm" @click="startCreate">＋ 新增单位</button>
        <label class="ud-chk">
          <input v-model="includeInactive" type="checkbox" @change="load"> 含已停用
        </label>
        <span class="ud-stat" v-if="!loading">{{ rows.length }} 个单位</span>
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="!rows.length" class="ud-empty">
        还没有单位。点「新增单位」建第一条，比如「件」。
      </div>
      <div v-else class="table-wrap ud-tablewrap">
        <table class="tbl">
          <thead>
            <tr>
              <th>单位名称</th><th>说明</th><th class="num">排序号</th><th>状态</th><th class="ud-ops-th">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id" :class="{ 'ud-off': !r.is_active }">
              <td class="ud-name">{{ r.name }}</td>
              <td class="ud-desc">{{ r.description || '—' }}</td>
              <td class="num">{{ r.sort_order == null ? 0 : r.sort_order }}</td>
              <td>
                <span class="ud-st" :class="r.is_active ? 'ud-st-on' : 'ud-st-off'">{{ r.is_active ? '启用' : '已停用' }}</span>
              </td>
              <td class="ud-ops">
                <button class="ud-mini" :disabled="!canUpdate" @click="startEdit(r)">编辑</button>
                <button class="ud-mini" :disabled="!canUpdate" @click="toggle(r)">{{ r.is_active ? '停用' : '恢复' }}</button>
                <button class="ud-mini ud-mini-danger" :disabled="!canDelete" @click="remove(r)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 新增 / 编辑表单（master-detail，不开第二层弹窗：叠层会带来焦点与滚动问题） -->
      <div v-if="formOn" class="ud-form">
        <div class="ud-form-hd">{{ editId ? '编辑单位' : '新增单位' }}</div>
        <div class="ud-form-grid">
          <label class="ud-f">
            <span>单位名称<span class="ud-req">必填</span></span>
            <input v-model="form.name" class="input" maxlength="8" placeholder="如 件 / 箱 / 条" @keyup.enter="save">
          </label>
          <label class="ud-f">
            <span>排序号<span class="ud-fhint">越小越靠前</span></span>
            <input v-model="form.sort_order" class="input" type="number" placeholder="0">
          </label>
        </div>
        <label class="ud-f">
          <span>说明<span class="ud-fhint">可空，如「整箱装」</span></span>
          <input v-model="form.description" class="input" placeholder="选填">
        </label>
        <div v-if="editId" class="ud-note">
          改名只在这一条没有任何商品引用时才行得通。已在用的单位请<b>新建目标单位、再到商品档案逐个改</b>——直接改名会让那些商品指向一个不存在的单位。
        </div>
        <div v-if="formErr" class="ud-err">{{ formErr }}</div>
        <div class="ud-form-ops">
          <button class="btn btn-ghost btn-sm" @click="cancelForm">取消</button>
          <button class="btn btn-primary btn-sm" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </Modal>
</template>

<script setup>
/* 单位档案弹窗（S8，2026-11-22）
   ==========================================================================
   老板原话：「单位档案要在弹窗里有入口」—— 侧栏那页（`/archive/units`）是**商品主档的聚合只读视图**，
   在商品编辑弹窗里改包装单位时进不去。本组件补的就是这个入口 + 可维护的**单位名字典**。

   设计口径（改之前先读完，三处都有代价）：
   1. **不新建表**：`unit_archive` 表与 `get_unit_archive/save_unit/save_unit_edit/toggle_unit`
      四个 DAO 早就在（erp_db.py），只是端点没接。本组件走已落地的通用字典端点
      `/api/dicts/units`（dicts.py 第 9 类），不另开一套单位 CRUD。
   2. **不做换算**：表里那两列「换算比 / 基准单位」**不进字段白名单**
      ⇒ 弹窗上根本改不到。换算权威在 `products.large_ratio / medium_ratio`，
      见 data.py::products_grid 与 erp_db.py::forecast_barcode_units 的注释（第二份拷贝必然漂移）。
   3. **停用 ≠ 删除**：被商品引用的单位删不掉（后端 400 + 引用笔数），只能停用；
      停用后不再进候选，但商品档案里已填的单位名照旧显示 —— 不会把历史数据变成野值。

   权限：全走 `canDo('data', ...)`，与「单据选项」页同一套；后端还会再判一次（显示层不是边界）。
   保存成功后 `emit('changed')`，让宿主页（单位一览 / 商品编辑）刷新候选。 */
import { ref, computed, watch } from 'vue'
import Modal from '../Modal.vue'
import Skeleton from '../Skeleton.vue'
import { api } from '../../api/client'
import { toast, canDo, confirm } from '../../store'

const props = defineProps({
  show: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'changed'])

const loading = ref(false)
const rows = ref([])
const includeInactive = ref(false)
/* 三个动作**分开判**（与 DictArchive 同一套）：早先写成 any(...) 会让只持「新增」的
   角色也看见编辑/删除按钮，点下去才 403 —— 那是假入口。
   ⚠️ 必须用 computed：`store.user` 在 `/api/auth/permissions` 回来后才填充，
   写成普通常量会在登录态到达前就算成 false，按钮永久不出现。 */
const canCreate = computed(() => canDo('data', 'create'))
const canUpdate = computed(() => canDo('data', 'update'))
const canDelete = computed(() => canDo('data', 'delete'))

const formOn = ref(false)
const editId = ref(0)
const form = ref({ name: '', description: '', sort_order: '' })
const formErr = ref('')
const saving = ref(false)

async function load () {
  loading.value = true
  try {
    const d = await api('/api/dicts/units?include_inactive=' + (includeInactive.value ? '1' : '0') + '&limit=500')
    rows.value = Array.isArray(d.items) ? d.items : []
  } catch (e) {
    // 🔴 后端 403 / 404 会在前端被吞成「暂无数据」是同类坑的老版本（rbac 未登记时），
    //   这里必须把原因说出来，否则用户只会看到空表。
    toast(e.message || '加载单位档案失败', 'err')
    rows.value = []
  } finally { loading.value = false }
}

function startCreate () {
  editId.value = 0
  form.value = { name: '', description: '', sort_order: '' }
  formErr.value = ''
  formOn.value = true
}

function startEdit (r) {
  editId.value = r.id
  form.value = {
    name: r.name || '',
    description: r.description || '',
    sort_order: r.sort_order == null ? '' : String(r.sort_order),
  }
  formErr.value = ''
  formOn.value = true
}

function cancelForm () {
  formOn.value = false
  formErr.value = ''
}

async function save () {
  const name = String(form.value.name || '').trim()
  if (!name) { formErr.value = '单位名称不能为空'; return }
  const body = {
    name,
    description: String(form.value.description || '').trim(),
    sort_order: form.value.sort_order === '' ? 0 : Number(form.value.sort_order) || 0,
  }
  saving.value = true
  formErr.value = ''
  try {
    if (editId.value) {
      await api('/api/dicts/units/' + encodeURIComponent(editId.value), { method: 'PUT', body })
      toast('已保存')
    } else {
      await api('/api/dicts/units', { method: 'POST', body })
      toast('已新增「' + name + '」')
    }
    formOn.value = false
    await load()
    emit('changed')
  } catch (e) {
    // 后端会把「同名已存在」「被 N 个商品使用不能改名」原样带回来，直接贴在表单里
    formErr.value = e.message || '保存失败'
  } finally { saving.value = false }
}

async function toggle (r) {
  const next = r.is_active ? 0 : 1
  if (!next) {
    const ok = await confirm('停用「' + r.name + '」？', {
      title: '停用这个单位',
      consequence: '停用后它不再出现在单位候选里；已经填了这个单位的商品照旧显示原名，随时可以恢复。',
      confirmLabel: '停用',
    })
    if (!ok) return
  }
  try {
    await api('/api/dicts/units/' + encodeURIComponent(r.id), { method: 'PUT', body: { is_active: next } })
    toast(next ? '已恢复' : '已停用')
    await load()
    emit('changed')
  } catch (e) { toast(e.message || '操作失败', 'err') }
}

async function remove (r) {
  const ok = await confirm('删除「' + r.name + '」？', {
    title: '删除这个单位',
    consequence: '删除前系统会查引用：还有商品在用它就删不掉（会告诉你有几个商品在用），那种情况请改用「停用」——停用后不再进候选，但商品档案里的单位照旧显示。',
    confirmLabel: '删除',
  })
  if (!ok) return
  try {
    await api('/api/dicts/units/' + encodeURIComponent(r.id), { method: 'DELETE' })
    toast('已删除')
    if (editId.value === r.id) formOn.value = false
    await load()
    emit('changed')
  } catch (e) { toast(e.message || '删除失败', 'err') }
}

function close () {
  formOn.value = false
  formErr.value = ''
  emit('close')
}

// 每次打开都重新拉：宿主页可能刚在别处改过单位（例如商品档案里新增过）
watch(() => props.show, v => { if (v) load() }, { immediate: true })
</script>

<style scoped>
.ud{display:flex;flex-direction:column;gap:var(--sp-3)}
.ud-tip{margin:0;padding:var(--sp-3);border-radius:var(--radius-md);background:rgba(var(--p-rgb),.07);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.ud-tip b{color:var(--t1)}
.ud-bar{display:flex;align-items:center;gap:var(--sp-3);flex-wrap:wrap}
.ud-chk{display:flex;align-items:center;gap:var(--sp-1);color:var(--t2);font-size:var(--fs-sm);cursor:pointer}
.ud-stat{margin-left:auto;color:var(--t3);font-size:var(--fs-sm)}
/* 表格自己的滚动区。320px 时第 10 行会被切一半（实测行高约 34px），
   老板一眼看到「盒」被切断会当成坏图 ⇒ 放到 420px，常见的 10~12 个单位一屏看完；
   再多仍内部滚动，不撑破卡片（Modal 卡片是 max-height:88vh + overflow:hidden）。 */
.ud-tablewrap{max-height:min(52vh, 420px);overflow-y:auto}
.ud-name{font-weight:600;color:var(--t1)}
.ud-desc{color:var(--t2);font-size:var(--fs-sm)}
.ud-off{opacity:.55}
/* 🔴 不要写 `rgba(var(--ok-rgb),.14)`：本项目的 `--ok-rgb` **没有定义**
   （UnitArchive.vue / OpeningBalance.vue 里那几处是历史笔误，整条声明会失效、背景透明）。
   这里只用确定存在的变量，避免"本地看着有底色、别人机器上没有"的错位。 */
.ud-st{display:inline-block;padding:var(--sp-1) var(--sp-2);border-radius:var(--radius-sm);font-size:var(--fs-sm);border:1px solid var(--line)}
.ud-st-on{color:var(--ok);border-color:var(--ok)}
.ud-st-off{color:var(--t3)}
.ud-ops-th{width:170px}
.ud-ops{white-space:nowrap}
.ud-mini{border:none;background:none;padding:0 var(--sp-1);font-family:inherit;font-size:var(--fs-sm);color:var(--p-ink);cursor:pointer}
.ud-mini:hover{text-decoration:underline;text-underline-offset:var(--sp-1)}
.ud-mini:disabled{color:var(--t3);cursor:not-allowed;text-decoration:none}
.ud-mini-danger{color:var(--err)}
.ud-empty{padding:var(--sp-8) 0;text-align:center;color:var(--t3);font-size:var(--fs-sm)}
.ud-form{margin-top:var(--sp-2);padding:var(--sp-3);border:1px solid var(--line);border-radius:var(--radius-md);background:var(--bg3)}
.ud-form-hd{margin-bottom:var(--sp-2);color:var(--t1);font-size:var(--fs-md);font-weight:600}
.ud-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3)}
.ud-f{display:flex;flex-direction:column;gap:var(--sp-1);color:var(--t2);font-size:var(--fs-sm);margin-bottom:var(--sp-2)}
.ud-req{margin-left:var(--sp-1);color:var(--err);font-size:var(--fs-xs,11px)}
.ud-fhint{margin-left:var(--sp-2);color:var(--t3);font-size:var(--fs-xs,11px)}
.ud-note{padding:var(--sp-2);border-radius:var(--radius-sm);background:rgba(var(--war-rgb),.10);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed);margin-bottom:var(--sp-2)}
.ud-note b{color:var(--t1)}
.ud-err{color:var(--err);font-size:var(--fs-sm);margin-bottom:var(--sp-2)}
.ud-form-ops{display:flex;justify-content:flex-end;gap:var(--sp-2)}
</style>
