<template>
  <div class="oc">
    <div class="card oc-f">
      <div class="oc-fi">
        <label class="oc-lb">商品</label>
        <input v-model.trim="f.product_keyword" class="input oc-kw" placeholder="商品名 / 条码"
               @keyup.enter="load()" />
      </div>
      <div class="oc-fi">
        <label class="oc-lb">仓库</label>
        <select v-model.number="f.warehouse_id" class="input oc-sel" @change="load()">
          <option :value="0">全部仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
      </div>
      <button class="btn btn-primary btn-sm" @click="load()">查询</button>
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" @click="load()">重试</button>
    </div>

    <!-- 🔴 空态文案由后端 `empty_reason` 给：这张表为空 ≠ 这个功能坏了。
         前端不写「暂无数据」四个字 —— 那句话把「确实没有」和「还没做」混成一件事。 -->
    <div v-else-if="!rows.length" class="card">
      <div class="state-empty">
        <div class="se-ic"><Icon name="package" :size="22" /></div>
        <p>{{ emptyReason || '当前没有占用记录。' }}</p>
      </div>
    </div>

    <template v-else>
      <div class="card oc-tbl">
        <div class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>商品</th>
                <th>规格</th>
                <th>仓库</th>
                <th class="num">实际库存<em v-if="summary" class="th-sum">{{ fmtQty(summary.actual_qty) }}</em></th>
                <th class="num">已预留<em v-if="summary" class="th-sum">{{ fmtQty(summary.reserved_qty) }}</em></th>
                <th class="num">可用<em v-if="summary" class="th-sum">{{ fmtQty(available) }}</em></th>
                <th class="num">在途</th>
                <th>更新时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id">
                <td class="oc-name">{{ r.product_name || ('商品 ' + r.product_id) }}</td>
                <td>{{ r.spec || '—' }}</td>
                <td>{{ r.warehouse_name || ('仓库 ' + r.warehouse_id) }}</td>
                <td class="num">{{ fmtQty(r.actual_qty) }}</td>
                <td class="num">{{ fmtQty(r.reserved_qty) }}</td>
                <td class="num">{{ fmtQty(r.available_qty) }}</td>
                <td class="num">{{ fmtQty(r.in_transit_qty) }}</td>
                <td>{{ (r.updated_at || '').slice(0, 16) || '—' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb" colspan="3">合计</td>
                <td class="num">{{ summary ? fmtQty(summary.actual_qty) : '—' }}</td>
                <td class="num">{{ summary ? fmtQty(summary.reserved_qty) : '—' }}</td>
                <td class="num">{{ summary ? fmtQty(available) : '—' }}</td>
                <td class="num">{{ summary ? fmtQty(summary.in_transit_qty) : '—' }}</td>
                <td>共 {{ total }} 行</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="oc-pg">
          <span class="oc-cnt">共 {{ total }} 行，第 {{ pageFrom }}–{{ pageTo }} 行</span>
          <button class="btn btn-ghost btn-sm" :disabled="offset <= 0 || loading" @click="prev">上一页</button>
          <button class="btn btn-ghost btn-sm" :disabled="offset + limit >= total || loading" @click="next">下一页</button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 实时占用（v1010 / P1-3 页签「实时占用」）—— 数据源 `GET /api/psi/stock/occupancy`。
   🔴 数据源是 `inventory_balance`（商品 × 仓一行），**不是** `inventory` 的批次级
      `reserved` 列。两者口径不同：批次级那一列是"同一商品-仓的每个批次都显示同一份
      预留量"，直接求和会按批次数翻倍。本页要的是"占用"这个商品级事实，故用余额表。
   🔴 生产实测余额表 0 行 ⇒ 后端返回 `empty_reason`，界面原样显示。
      不拿 `/stock` 的数字拼凑一个"看起来有"的占用页。 */
import { ref, computed, onMounted } from 'vue'
import Skeleton from '../../../components/Skeleton.vue'
import Icon from '../../../components/Icon.vue'
import { psiApi } from '../../../api/psi'

const props = defineProps({
  warehouses: { type: Array, default: () => [] },
})

const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
const summary = ref(null)
const emptyReason = ref('')
const limit = 50
const offset = ref(0)
const f = ref({ product_keyword: '', warehouse_id: 0 })

const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit, total.value))
/* 可用 = 实际 − 预留（服务端在行里算好了 `available_qty`；合计这里同口径再算一次，
   🔴 只对**汇总数**做减法，不对行求和 —— 行的 total 由服务端给） */
const available = computed(() => {
  const s = summary.value
  if (!s) return 0
  return Math.max(0, Number(s.actual_qty || 0) - Number(s.reserved_qty || 0))
})

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const d = await psiApi.stockOccupancy({
      product_keyword: f.value.product_keyword,
      warehouse_id: f.value.warehouse_id,
      limit,
      offset: offset.value,
    })
    rows.value = d.rows || []
    total.value = Number(d.total || 0)
    summary.value = d.summary || null
    emptyReason.value = d.empty_reason || ''
  } catch (e) {
    err.value = e.message || '占用读取失败'
  } finally {
    loading.value = false
  }
}

function next () { offset.value += limit; load(false) }
function prev () { offset.value = Math.max(0, offset.value - limit); load(false) }
function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) }

onMounted(load)
</script>

<style scoped>
.oc-f { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3); }
.oc-fi { display: flex; flex-direction: column; gap: var(--sp-1); }
.oc-lb { font-size: var(--fs-sm); color: var(--t3); }
.oc-kw { width: 200px; height: 32px; }
.oc-sel { min-width: 140px; height: 32px; }
.oc-name { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-pg { display: flex; align-items: center; gap: var(--sp-2); justify-content: flex-end; padding-top: var(--sp-3); flex-wrap: wrap; }
.oc-cnt { font-size: var(--fs-sm); color: var(--t3); margin-right: auto; }

@media (max-width: 720px) {
  .oc-kw, .oc-sel { width: 100%; }
  .oc-f { align-items: stretch; }
  .oc-fi { width: 100%; }
}
</style>
