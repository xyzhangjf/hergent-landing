<template>
  <div class="ld">
    <div class="card ld-f">
      <div class="ld-fi">
        <label class="ld-lb">商品</label>
        <input v-model.trim="f.product_keyword" class="input ld-kw" placeholder="商品名 / 条码"
               @keyup.enter="load()" />
      </div>
      <div class="ld-fi">
        <label class="ld-lb">仓库</label>
        <select v-model.number="f.warehouse_id" class="input ld-sel" @change="load()">
          <option :value="0">全部仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="ld-fi">
        <label class="ld-lb">日期</label>
        <div class="ld-range">
          <input v-model="f.date_from" type="date" class="input ld-d" @change="load()" />
          <span class="ld-tilde">至</span>
          <input v-model="f.date_to" type="date" class="input ld-d" @change="load()" />
        </div>
      </div>
      <button class="btn btn-primary btn-sm" @click="load()">查询</button>
    </div>

    <div class="ld-note">
      <Icon name="info" :size="14" />
      <span>
        期初 <b>+</b> 入库 <b>−</b> 出库 <b>=</b> 期末。期末取的是<b>当前库存</b>，
        不是自己再算一遍 —— 最后一列拿它跟「期初 + 净变动」对一次，对不上就标红。
        <template v-if="inactiveQty > 0">
          <br />本页合计包含已停用商品的库存 <b>{{ fmtQty(inactiveQty) }}</b> 件
          （在售 <b>{{ fmtQty(summary.active_close_qty) }}</b> 件）—— 库存查询页只算在售商品，
          所以那页的合计会比这里少这一块，两个数都对。
        </template>
      </span>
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
        <p>这个范围内没有可汇总的库存记录。进销存要靠期初建账或采购入库才会产生数据。</p>
      </div>
    </div>

    <template v-else>
      <div class="card ld-tbl">
        <div class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>商品</th>
                <th>规格</th>
                <th>仓库</th>
                <th class="num">期初<em v-if="summary" class="th-sum">{{ fmtQty(summary.opening_qty) }}</em></th>
                <th class="num">入库<em v-if="summary" class="th-sum">{{ fmtQty(summary.in_qty) }}</em></th>
                <th class="num">出库<em v-if="summary" class="th-sum">{{ fmtQty(summary.out_qty) }}</em></th>
                <th class="num">期末<em v-if="summary" class="th-sum">{{ fmtQty(summary.close_qty) }}</em></th>
                <th>核对</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="r.product_id + '-' + r.warehouse_id">
                <td class="ld-name">{{ r.product_name || ('商品 ' + r.product_id) }}</td>
                <td>{{ r.spec || '—' }}</td>
                <td>{{ r.warehouse_name || ('仓库 ' + r.warehouse_id) }}</td>
                <td class="num">{{ fmtQty(r.opening_qty) }}</td>
                <td class="num">{{ fmtQty(r.in_qty) }}</td>
                <td class="num">{{ fmtQty(r.out_qty) }}</td>
                <td class="num">{{ fmtQty(r.close_qty) }}</td>
                <td>
                  <span v-if="r.matches" class="ld-ok">一致</span>
                  <span v-else class="ld-bad" :title="'期初 + 净变动 = ' + fmtQty(r.calc_qty) + '，当前库存 = ' + fmtQty(r.close_qty)">
                    {{ diffText(r.diff) }}
                  </span>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb" colspan="3">合计</td>
                <td class="num">{{ summary ? fmtQty(summary.opening_qty) : '—' }}</td>
                <td class="num">{{ summary ? fmtQty(summary.in_qty) : '—' }}</td>
                <td class="num">{{ summary ? fmtQty(summary.out_qty) : '—' }}</td>
                <td class="num">{{ summary ? fmtQty(summary.close_qty) : '—' }}</td>
                <!-- 🔴 必须写「本页」：`mismatch` 只统计当前页的行，写「共 N 组」
                     会让人以为已经核过全部（一页 50 组、共 200 组时会严重低报）。 -->
                <td>{{ mismatch ? '本页 ' + mismatch + ' 组对不上' : '本页全部对得上' }}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="ld-pg">
          <span class="ld-cnt">共 {{ total }} 组（商品 × 仓库），第 {{ pageFrom }}–{{ pageTo }} 组</span>
          <button class="btn btn-ghost btn-sm" :disabled="offset <= 0 || loading" @click="prev">上一页</button>
          <button class="btn btn-ghost btn-sm" :disabled="offset + limit >= total || loading" @click="next">下一页</button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 进销存报表（v1010 / P1-3 页签「进销存报表」）—— 数据源 `GET /api/psi/stock/ledger`。
   🔴 口径（与后端逐字一致）：
        期初 = `change_type='opening'` 的变动合计
        入库 = 非 opening 的正变动
        出库 = 负变动取绝对值
        期末 = `inventory` 该商品-仓当前合计（**不是**自己算的）
      再用「期初 + 入库 − 出库」算一遍（`calc_qty`）跟期末对一次，不等就标红。
      生产实测 280 组全部一致（因为期初快照之后库存没动过）—— 这是事实，不是巧合。
   🔴 合计里的「期末」= 各组期末之和 = 全库当前库存；而「期初+入−出」之和是
      `summary.calc_qty`。两者不等时**不改写任何一个**，让差异留在核对列里。 */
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
const limit = 50
const offset = ref(0)
const f = ref({ product_keyword: '', warehouse_id: 0, date_from: '', date_to: '' })

const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit, total.value))
/* 当前页对不上的组数 —— 只统计**当前页**，所以文案写「本页 N 组」而不是「共 N 组」，
   避免让人以为已经核过全部。 */
const mismatch = computed(() => rows.value.filter(r => !r.matches).length)
/* 停用商品占用的库存：期末合计 − 在售合计。
   🔴 这个差不是错误，是**口径差**（库存查询页按 `is_active=1` 过滤，本报表不过滤）。
      摆出来是为了让用户能自己把两页的合计对上，而不是怀疑哪边算错了。 */
const inactiveQty = computed(() => {
  const s = summary.value
  if (!s) return 0
  return Math.max(0, Number(s.close_qty || 0) - Number(s.active_close_qty || 0))
})

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const d = await psiApi.stockLedger({
      product_keyword: f.value.product_keyword,
      warehouse_id: f.value.warehouse_id,
      date_from: f.value.date_from,
      date_to: f.value.date_to,
      limit,
      offset: offset.value,
    })
    rows.value = d.rows || []
    total.value = Number(d.total || 0)
    summary.value = d.summary || null
  } catch (e) {
    err.value = e.message || '进销存读取失败'
  } finally {
    loading.value = false
  }
}

function next () { offset.value += limit; load(false) }
function prev () { offset.value = Math.max(0, offset.value - limit); load(false) }
function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) }
/* 差异文案：写成「少 2 / 多 2」而不是「差 -2 / 差 2」——
   负数前面挂一个「差」字，读起来是"差值是负的"，不是"少了"。
   `diff = 期末 − (期初+净变动)`：负 = 账上的存量比流水推出来的少。 */
function diffText (d) {
  const n = Number(d || 0)
  if (n > 0) return '多 ' + fmtQty(n)
  if (n < 0) return '少 ' + fmtQty(-n)
  return '一致'
}

onMounted(load)
</script>

<style scoped>
.ld-f { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3); }
.ld-fi { display: flex; flex-direction: column; gap: var(--sp-1); }
.ld-lb { font-size: var(--fs-sm); color: var(--t3); }
.ld-kw { width: 180px; height: 32px; }
.ld-sel { min-width: 140px; height: 32px; }
.ld-range { display: flex; align-items: center; gap: var(--sp-1); }
.ld-d { width: 140px; height: 32px; }
.ld-tilde { color: var(--t3); font-size: var(--fs-sm); }

.ld-note {
  display: flex; align-items: flex-start; gap: var(--sp-1);
  padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3);
  background: var(--bg2); border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm); font-size: var(--fs-sm); color: var(--t2);
  line-height: var(--lh-loose);
}
.ld-note :deep(svg) { flex-shrink: 0; margin-top: var(--sp-h2); color: var(--t3); }
.ld-note b { color: var(--t1); font-weight: 500; }

.ld-name { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ld-ok { color: var(--t3); font-size: var(--fs-sm); }
.ld-bad { color: var(--dan); font-size: var(--fs-sm); cursor: help; }

.ld-pg { display: flex; align-items: center; gap: var(--sp-2); justify-content: flex-end; padding-top: var(--sp-3); flex-wrap: wrap; }
.ld-cnt { font-size: var(--fs-sm); color: var(--t3); margin-right: auto; }

@media (max-width: 720px) {
  .ld-kw, .ld-sel, .ld-d { width: 100%; }
  .ld-f { align-items: stretch; }
  .ld-fi, .ld-range { width: 100%; }
}
</style>
