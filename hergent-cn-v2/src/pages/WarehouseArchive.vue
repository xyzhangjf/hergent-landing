<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>仓库档案</h1>
        <span class="page-sub">内部仓主档</span>
      </div>
      <div class="wh-hd-right">
        <!-- v335 按钮级门禁：新建 = POST /api/warehouses/full ⇒ 模块 stock / 动作 create -->
        <button v-if="canDo('stock', 'create')" class="btn btn-primary btn-sm" @click="openCreate">＋ 新建仓库</button>
      </div>
    </div>

    <div class="card df-panel">
      <div class="panel-hd df-ph">
        <b>仓库列表</b>
        <span class="tag info">共 {{ rows.length }} 个仓</span>
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="rows.length" class="table-wrap freeze-list">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th">序号</th><th>仓库名称</th><th>地址</th><th>联系人</th><th>联系电话</th><th>角色</th><th></th>
          </tr></thead>
          <tbody>
            <tr v-for="(w, i) in rows" :key="w.id">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td>
                {{ w.name }}
                <span class="wh-id">DB{{ w.id }}</span>
              </td>
              <td>{{ w.address || '—' }}</td>
              <td>{{ w.contact_name || '—' }}</td>
              <td>{{ w.contact_phone || '—' }}</td>
              <td>
                <span v-if="Number(w.is_default) === 1" class="tag ok">默认仓</span>
                <span v-else class="wh-muted">普通仓</span>
              </td>
              <td class="wh-ops">
                <!-- v335 按钮级门禁：编辑=PUT /api/warehouses/full/{id} ⇒ stock/update；
                     删除=DELETE 同路径 ⇒ stock/delete（弹窗内的「保存」不再重复判 —— 入口已藏） -->
                <button v-if="canDo('stock', 'update')" class="btn btn-ghost btn-sm" @click="openEdit(w)">编辑</button>
                <button
                  v-if="canDo('stock', 'delete')"
                  class="btn btn-ghost btn-sm danger"
                  :disabled="Number(w.is_default) === 1"
                  :title="Number(w.is_default) === 1 ? '默认仓不能删除' : '删除该仓库'"
                  @click="askDelete(w)"
                >删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="state-empty">还没有仓库档案，先新建一个（如「总仓」「刘小顶仓」）</div>

      <p class="df-tip" style="margin-top:var(--sp-4)">
        仓库在这里统一维护，下游三处引用它：
        <b>员工档案 → 个人仓</b>（该员工报「本人仓」调拨单时的目标仓）、
        <b>报单配置 → 源仓 / 目标仓</b>（舟谱调拨单的调出仓与调入仓）、
        <b>库存 / 调拨</b>。
      </p>
    </div>

    <!-- 新建 / 编辑（v691：骨架走公共 Modal，Esc/焦点陷阱/滚动锁/层级统一） -->
    <!-- v990 全屏编辑页（舟谱形态）；字段与弹窗同源。 -->
    <ArchiveEditorShell v-if="isFullPage && editOpen" ref="shellRef"
      :title="isCreate ? '新建仓库' : ('编辑仓库 · ' + (editTarget?.name || ''))"
      :columns="2" :dirty="formDirty" :show-save-add="false"
      @back="goBackToList" @save="save">
      <div class="df-body">
        <label class="df-field"><span>仓库名称 <i class="req">*</i></span><input v-model="form.name" class="input" placeholder="如 刘小顶仓"></label>
        <label class="df-field"><span>地址</span><input v-model="form.address" class="input"></label>
        <label class="df-field"><span>联系人</span><input v-model="form.contact_name" class="input"></label>
        <label class="df-field"><span>联系电话</span><input v-model="form.contact_phone" class="input"></label>
        <label v-if="isCreate" class="df-check"><input type="checkbox" v-model="form.is_default"> 设为默认仓</label>
        <p class="df-tip">仓名会直接出现在报单模板里，<b>建议用真实叫法</b>（如「刘小顶仓」），不要写成「仓库1」。</p>
      </div>
    </ArchiveEditorShell>

    <Modal v-if="!isFullPage" guard-close :show="editOpen" :width="460"
           :title="isCreate ? '新建仓库' : ('编辑仓库 · ' + (editTarget?.name || ''))"
           @close="editOpen = false">
      <div class="df-body">
        <label class="df-field"><span>仓库名称 <i class="req">*</i></span><input v-model="form.name" class="input" placeholder="如 刘小顶仓"></label>
        <label class="df-field"><span>地址</span><input v-model="form.address" class="input"></label>
        <label class="df-field"><span>联系人</span><input v-model="form.contact_name" class="input"></label>
        <label class="df-field"><span>联系电话</span><input v-model="form.contact_phone" class="input"></label>
        <label v-if="isCreate" class="df-check">
          <input type="checkbox" v-model="form.is_default"> 设为默认仓
        </label>
        <p class="df-tip">
          仓名会直接出现在报单模板里，<b>建议用真实叫法</b>（如「刘小顶仓」），
          不要写成「仓库1」—— 下游对账时要靠它认人。
        </p>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="editOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存' }}</button>
      </template>
    </Modal>

    <!-- 删除确认 -->
    <Modal guard-close :show="delOpen" :width="460" title="删除仓库" @close="delOpen = false">
      <div class="df-body">
        <p class="df-tip">确认删除「<b>{{ delTarget?.name }}</b>」？此操作不可撤销。</p>
        <p class="df-tip df-warn">
          若该仓已被引用（员工个人仓 / 报单配置的源仓目标仓 / 库存），
          请先把引用改到别的仓 —— 否则这些配置会指向一个不存在的仓。
        </p>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="delOpen = false">取消</button>
        <button class="btn btn-ghost danger" :disabled="busy" @click="doDelete">{{ busy ? '删除中…' : '确认删除' }}</button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import Skeleton from '../components/Skeleton.vue'
import Modal from '../components/Modal.vue'
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { toast, canDo } from '../store'
import { warehouseApi } from '../api/modules'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import ArchiveEditorShell from '../components/archive/ArchiveEditorShell.vue'

const router = useRouter()
const route = useRoute()
/* v990 全屏编辑路由：ruleFor 逐级回退继承 /archive/warehouses 权限。 */
const isFullPage = computed(() => /\/(warehouses\/new|warehouses\/\d+\/edit)$/.test(route.path))
const shellRef = ref(null)
const rows = ref([])
const loading = ref(false)
const denied = ref(false)
// v651：模块被拒（403）⇒ 不页内挂解释，改走与路由守卫一致的「回工作台 + 一句提示」。
watch(denied, (v) => {
  if (v) router.replace({ path: '/workbench', query: { denied: '仓库档案' } }).catch(() => {})
})

const editOpen = ref(false)
const isCreate = ref(true)
const editTarget = ref(null)
const form = reactive({ name: '', address: '', contact_name: '', contact_phone: '', is_default: false })

const delOpen = ref(false)
const delTarget = ref(null)
const busy = ref(false)

async function load() {
  loading.value = true
  denied.value = false
  try {
    rows.value = await warehouseApi.list() || []
  } catch (e) {
    // 403 = 当前角色没勾「库存」模块。这与"真的一行都没有"必须分开呈现，
    // 否则老板会以为自己刚建的仓丢了。
    const msg = String((e && e.message) || '')
    if (/403|权限|无权/.test(msg)) { denied.value = true; rows.value = [] }
    else toast(msg || '加载仓库失败', 'err')
  } finally { loading.value = false }
}

function openCreate () { router.push('/archive/warehouses/new') }
function openEdit (w) { router.push('/archive/warehouses/' + w.id + '/edit') }
function fillCreate () {
  isCreate.value = true
  editTarget.value = null
  Object.assign(form, { name: '', address: '', contact_name: '', contact_phone: '', is_default: false })
  editOpen.value = true
}

function fillEdit (w) {
  isCreate.value = false
  editTarget.value = w
  Object.assign(form, {
    name: w.name || '',
    address: w.address || '',
    contact_name: w.contact_name || '',
    contact_phone: w.contact_phone || '',
    is_default: Number(w.is_default) === 1,
  })
  editOpen.value = true
}

async function save() {
  const name = String(form.name || '').trim()
  if (!name) { toast('请填写仓库名称', 'err'); return }
  busy.value = true
  try {
    if (isCreate.value) {
      await warehouseApi.create({
        name,
        address: form.address || '',
        contact_name: form.contact_name || '',
        contact_phone: form.contact_phone || '',
        is_default: form.is_default ? 1 : 0,
      })
      toast('已新建仓库', 'ok')
    } else {
      // ⚠️ 这里**原样发送**每个字段（含空串）：后端 v294 起把「空串」当作"清空"，
      // 若像别处那样写成 `form.address || undefined`，删掉地址就永远存不下去。
      await warehouseApi.update(editTarget.value.id, {
        name,
        address: form.address || '',
        contact_name: form.contact_name || '',
        contact_phone: form.contact_phone || '',
      })
      toast('已保存', 'ok')
    }
    editOpen.value = false
    if (isFullPage.value) { router.push('/archive/warehouses'); return }
    await load()
  } catch (e) { toast((e && e.message) || '保存失败', 'err') }
  finally { busy.value = false }
}

function askDelete(w) { delTarget.value = w; delOpen.value = true }

async function doDelete() {
  const w = delTarget.value
  busy.value = true
  try {
    await warehouseApi.remove(w.id)
    toast('已删除', 'ok')
    delOpen.value = false
    await load()
  } catch (e) {
    // 后端的拒绝是有理由的（默认仓 / 仓里还有库存）—— 原样透出，别改成"删除失败"
    toast((e && e.message) || '删除失败', 'err')
  } finally { busy.value = false }
}

onMounted(() => {
  load()
  if (isFullPage.value) syncFormFromRoute()
})

let _seq = 0
async function syncFormFromRoute () {
  // v990 BUG 修复：从全屏编辑页返回列表时刷新数据。
  // 保存成功后 save() 里 router.push 直接 return（跳过 load），而 Archive 容器的
  // activeTab 是从路由派生的 computed，/new 与列表同映射到 warehouses ⇒ 组件实例
  // 复用、onMounted 的 load() 不会重跑 ⇒ 新建/编辑的仓库不刷新就看不到。
  // 这里借 watch(route.path) 的回列表时机补一次 load()。
  if (!isFullPage.value) { editOpen.value = false; load(); return }
  const m = route.path.match(/\/warehouses\/(\d+)\/edit$/)
  if (!m) { fillCreate(); return }
  const id = Number(m[1])
  let w = rows.value.find(x => Number(x.id) === id)
  if (!w) {
    const s = ++_seq
    try { const d = await warehouseApi.list(); if (s !== _seq) return; w = (d.items || d || []).find(x => Number(x.id) === id) } catch {}
  }
  if (w) fillEdit(w); else toast('没找到这个仓库', 'err')
}
watch(() => route.path, () => { syncFormFromRoute() })
const formDirty = computed(() => !!editOpen.value && !!String(form.name || '').trim())
onBeforeRouteLeave((_to, _from, next) => {
  if (!isFullPage.value || !formDirty.value) { next(); return }
  // 兜底：壳若意外未挂载（如表单状态先于壳渲染变化），不能让 next 永不调用卡死导航。
  const p = shellRef.value?.confirmLeave()
  if (!p || typeof p.then !== 'function') { next(); return }
  p.then(ok => next(ok))
})
function goBackToList () { router.replace('/archive/warehouses') }
</script>

<style scoped>
.wh-hd-right{display:flex;align-items:center;gap:var(--sp-h10);flex-shrink:0}
.df-panel{padding:var(--sp-5);margin-bottom:var(--sp-4)}
.df-tip{font-size:var(--fs-sm);color:var(--t2);margin:var(--sp-1) 0 var(--sp-4);line-height:var(--lh-normal)}
.df-warn{color:var(--war);background:rgba(var(--war-rgb),.08);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm);font-size:var(--fs-sm)}

/* 仓号（DB3）：与报单配置里的「本人仓」标识同源，方便对账时口头引用 */
.wh-id{display:inline-block;margin-left:var(--sp-h6);font-size:var(--fs-xs);padding:1px var(--sp-h6);border-radius:var(--radius-xs);background:var(--bg2);color:var(--t3);font-variant-numeric:tabular-nums}
.wh-muted{font-size:var(--fs-sm);color:var(--t3)}
.wh-ops{white-space:nowrap}

.df-check{display:flex;align-items:center;gap:var(--sp-2);font-size:var(--fs-base);color:var(--t1);cursor:pointer}
.df-field{display:flex;flex-direction:column;gap:var(--sp-h6);font-size:var(--fs-base);color:var(--t2)}
.df-field .req{color:var(--err);font-style:normal}

/* 弹窗（v691：定位/层级/圆角/遮罩/三段结构统一由 components/Modal.vue 提供，
   本页只保留弹窗内排版 —— 挂在 slot 内元素上） */
.df-body{display:flex;flex-direction:column;gap:var(--sp-3)}
</style>
