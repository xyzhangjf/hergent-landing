<template>
  <div class="lg">
    <!-- 筛选条：全部后端筛选（前端过滤只作用于当前页，分页就会骗人） -->
    <div class="card lg-f">
      <div class="lg-fi">
        <label class="lg-lb">商品</label>
        <input v-model.trim="f.product_keyword" class="input lg-kw" placeholder="商品名 / 条码"
               @keyup.enter="load()" />
      </div>
      <div class="lg-fi">
        <label class="lg-lb">仓库</label>
        <select v-model.number="f.warehouse_id" class="input lg-sel" @change="load()">
          <option :value="0">全部仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="lg-fi">
        <label class="lg-lb">变动类型</label>
        <select v-model="f.change_type" class="input lg-sel" @change="load()">
          <option value="">全部类型</option>
          <option v-for="t in types" :key="t.value" :value="t.value">{{ t.label }}（{{ t.count }}）</option>
        </select>
      </div>
      <div class="lg-fi">
        <label class="lg-lb">日期</label>
        <div class="lg-range">
          <input v-model="f.date_from" type="date" class="input lg-d" @change="load()" />
          <span class="lg-tilde">至</span>
          <input v-model="f.date_to" type="date" class="input lg-d" @change="load()" />
        </div>
      </div>
      <button class="btn btn-primary btn-sm" @click="load()">查询</button>
    </div>

    <!-- 🔴 「为什么是空的 / 为什么全是期初」由**后端**给结论（`hint`），
         前端不自己编一句「暂无数据」—— 编出来的分不清「没有」和「没做」。 -->
    <div v-if="hint" class="lg-hint">
      <Icon name="info" :size="14" /><span>{{ hint }}</span>
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" @click="load()">重试</button>
    </div>

    <div v-else-if="!rows.length" class="card">
      <div class="state-empty">
        <div class="se-ic"><Icon name="package" :size="22" /></div>
        <p>这个范围内没有库存变动记录。</p>
      </div>
    </div>

    <template v-else>
      <div class="card lg-tbl">
        <div class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>时间</th>
                <th>商品</th>
                <th>规格</th>
                <th>仓库</th>
                <th>变动类型</th>
                <th class="num">变动<em v-if="summary" class="th-sum" :title="'全部 ' + summary.count + ' 条的净变动'">{{ fmtQty(summary.net_qty) }}</em></th>
                <th class="num">变动前</th>
                <th class="num">变动后</th>
                <th class="num">金额差</th>
                <th>来源单号</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="r.id">
                <td>{{ (r.created_at || '').slice(0, 16) }}</td>
                <td class="lg-name">{{ r.product_name || ('商品 ' + r.product_id) }}</td>
                <td>{{ r.spec || '—' }}</td>
                <td>{{ r.warehouse_name || ('仓库 ' + r.warehouse_id) }}</td>
                <td><span class="tag" :class="typeTag(r.change_type)">{{ r.change_type_label }}</span></td>
                <td class="num lg-delta" :class="Number(r.change_qty) < 0 ? 'is-out' : 'is-in'">
                  {{ Number(r.change_qty) > 0 ? '+' : '' }}{{ fmtQty(r.change_qty) }}
                </td>
                <td class="num">{{ r.before_qty === null || r.before_qty === undefined ? '—' : fmtQty(r.before_qty) }}</td>
                <td class="num">{{ r.after_qty === null || r.after_qty === undefined ? '—' : fmtQty(r.after_qty) }}</td>
                <td class="num">{{ r.stock_value_difference === null || r.stock_value_difference === undefined ? '—' : '¥' + fmtMoney(r.stock_value_difference) }}</td>
                <td>{{ r.ref_no || '—' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb" colspan="5">合计</td>
                <td class="num">{{ summary ? fmtQty(summary.net_qty) : '—' }}</td>
                <td class="num" colspan="2">
                  <template v-if="summary">
                    期初 {{ fmtQty(summary.opening_qty) }} · 入 {{ fmtQty(summary.in_qty) }} · 出 {{ fmtQty(summary.out_qty) }}
                  </template>
                  <template v-else>—</template>
                </td>
                <td class="num">—</td>
                <td>共 {{ total }} 条</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="lg-pg">
          <span class="lg-cnt">共 {{ total }} 条，第 {{ pageFrom }}–{{ pageTo }} 条</span>
          <button class="btn btn-ghost btn-sm" :disabled="offset <= 0 || loading" @click="prev">上一页</button>
          <button class="btn btn-ghost btn-sm" :disabled="offset + limit >= total || loading" @click="next">下一页</button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 库存流水（v1010 / P1-3 页签「库存流水」）—— 数据源 `GET /api/psi/stock/logs`。
   🔴 合计一律服务端算（`summary`），表头与表尾读同一份：
      本页服务端分页，前端对当前页 30 行求和会得出"像总数但其实只是首屏"的数。
   🔴 「期初建账」在这个页签里**单列**（`opening_qty`），不并入「入库」——
      它是建账那一刻的起点，不是这期间真的收进了货。生产实测 280 条全是期初，
      混进去会显示「入库 70,674」而一张采购单都没入库。
   🔴 变动类型的中文名与下拉候选都来自**后端** `type_options`（未登记的类型原样显示），
      前端不维护第二份词表 —— 两处词表必然漂移。 */
import { ref, computed, onMounted } from 'vue'
import Skeleton from '../../../components/Skeleton.vue'
import Icon from '../../../components/Icon.vue'
import { psiApi } from '../../../api/psi'
import { fmtMoney } from '../../../constants/psiLabels'

const props = defineProps({
  warehouses: { type: Array, default: () => [] },
})

const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
const summary = ref(null)
const types = ref([])
const hint = ref('')
const limit = 30
const offset = ref(0)

const f = ref({ product_keyword: '', warehouse_id: 0, change_type: '', date_from: '', date_to: '' })

const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit, total.value))

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const d = await psiApi.stockLogs({
      product_keyword: f.value.product_keyword,
      warehouse_id: f.value.warehouse_id,
      change_type: f.value.change_type,
      date_from: f.value.date_from,
      date_to: f.value.date_to,
      limit,
      offset: offset.value,
    })
    rows.value = d.rows || []
    total.value = Number(d.total || 0)
    summary.value = d.summary || null
    types.value = d.type_options || []
    hint.value = d.hint || ''
  } catch (e) {
    err.value = e.message || '库存流水读取失败'
  } finally {
    loading.value = false
  }
}

function next () { offset.value += limit; load(false) }
function prev () { offset.value = Math.max(0, offset.value - limit); load(false) }

function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) }

/* 类型色：入库类偏品牌色、出库类偏警示色、期初中性。
   ⚠️ 只做视觉分组，**不参与任何判断** —— 判断看 `change_qty` 的正负。 */
function typeTag (t) {
  if (t === 'opening') return 'is-neutral'
  if (t === 'wastage' || t === 'purchase_return') return 'is-warn'
  if (t === 'sale' || t === 'transfer_out') return 'is-out'
  if (t === 'purchase' || t === 'transfer_in' || t === 'batch_in' || t === 'return' || t === 'sale_return') return 'is-in'
  return 'is-neutral'
}

onMounted(load)
</script>

<style scoped>
.lg-f { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3); }
.lg-fi { display: flex; flex-direction: column; gap: var(--sp-1); }
.lg-lb { font-size: var(--fs-sm); color: var(--t3); }
.lg-kw { width: 180px; height: 32px; }
.lg-sel { min-width: 140px; height: 32px; }
.lg-range { display: flex; align-items: center; gap: var(--sp-1); }
.lg-d { width: 140px; height: 32px; }
.lg-tilde { color: var(--t3); font-size: var(--fs-sm); }

.lg-hint {
  display: flex; align-items: flex-start; gap: var(--sp-1);
  padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3);
  background: var(--bg2); border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm); font-size: var(--fs-sm); color: var(--t2);
  line-height: var(--lh-loose);
}
.lg-hint :deep(svg) { flex-shrink: 0; margin-top: var(--sp-h2); color: var(--t3); }

.lg-name { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lg-delta.is-in { color: var(--p-ink); }
.lg-delta.is-out { color: var(--dan); }

.lg-pg { display: flex; align-items: center; gap: var(--sp-2); justify-content: flex-end; padding-top: var(--sp-3); flex-wrap: wrap; }
.lg-cnt { font-size: var(--fs-sm); color: var(--t3); margin-right: auto; }

/* 类型标签配色：走令牌，不写死色值 */
.lg :deep(.tag.is-neutral) { background: var(--bg2); color: var(--t2); }
.lg :deep(.tag.is-in) { background: rgba(var(--p-rgb), .12); color: var(--p-ink); }
.lg :deep(.tag.is-out) { background: var(--dan-bg); color: var(--dan); }
.lg :deep(.tag.is-warn) { background: var(--warn-bg); color: var(--warn-t); }

@media (max-width: 720px) {
  .lg-kw, .lg-sel, .lg-d { width: 100%; }
  .lg-f { align-items: stretch; }
  .lg-fi, .lg-range { width: 100%; }
}
</style>
