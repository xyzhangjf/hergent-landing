<template>
  <div class="bt">
    <div class="bt-note">
      <Icon name="info" :size="14" />
      <span>
        一行 = 一个批次（同一商品同一仓的不同批次分开列）。顺序固定按<b>最早到期排前面</b> ——
        与出库扣减用的顺序是同一个（先进先出），所以屏幕上的顺序就是实际发货顺序。
        <template v-if="noExpiryRows > 0">
          <br />本页有 <b>{{ noExpiryRows }}</b> 行没有到期日（排在最后）。低温奶没有到期日就没法做临期预警和先进先出，建议补录。
        </template>
      </span>
    </div>

    <div class="card bt-f">
      <div class="bt-fi">
        <label class="bt-lb">商品 / 批次</label>
        <input v-model.trim="f.keyword" class="input bt-kw" placeholder="商品名 / 条码 / 批次号"
               @keyup.enter="load()" />
      </div>
      <div class="bt-fi">
        <label class="bt-lb">仓库</label>
        <select v-model.number="f.warehouse_id" class="input bt-sel" @change="load()">
          <option :value="0">全部仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="bt-fi">
        <label class="bt-lb">到期</label>
        <select v-model.number="f.expiring_within_days" class="input bt-sel" @change="load()">
          <option :value="0">全部</option>
          <option :value="7">7 天内</option>
          <option :value="15">15 天内</option>
          <option :value="30">30 天内</option>
          <option :value="60">60 天内</option>
          <option :value="90">90 天内</option>
        </select>
      </div>
      <label class="bt-chk">
        <input type="checkbox" v-model="f.only_saleable" @change="load()" />
        只看还能卖的
      </label>
      <button class="btn btn-primary btn-sm" @click="load()">查询</button>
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
        <p>当前条件下没有批次库存。库存要靠采购到货入库才会产生。</p>
      </div>
    </div>

    <template v-else>
      <div class="card bt-tbl">
        <div class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>商品</th>
                <th>规格</th>
                <th>仓库</th>
                <th>批次号</th>
                <th>生产日期</th>
                <th>到期日</th>
                <th>剩余</th>
                <th class="num">数量<em v-if="summary" class="th-sum">{{ fmtQty(summary.qty) }}</em></th>
                <th class="num">金额<em v-if="summary" class="th-sum">¥{{ fmtMoney(summary.amount) }}</em></th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id">
                <td class="bt-name">{{ r.product_name || ('商品 ' + r.product_id) }}</td>
                <td>{{ r.spec || '—' }}</td>
                <td>{{ r.warehouse_name || ('仓库 ' + r.warehouse_id) }}</td>
                <td>{{ r.batch_no || '—' }}</td>
                <td>{{ r.production_date || '—' }}</td>
                <td>{{ r.expiry_date || '—' }}</td>
                <td>{{ daysText(r) }}</td>
                <td class="num">{{ fmtQty(r.quantity) }}</td>
                <td class="num">¥{{ fmtMoney(r.stock_value) }}</td>
                <td><span class="tag" :class="tagOf(EXPIRY_STATUS, r.expiry_status)">{{ textOf(EXPIRY_STATUS, r.expiry_status) }}</span></td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb" colspan="7">合计</td>
                <td class="num">{{ summary ? fmtQty(summary.qty) : '—' }}</td>
                <td class="num">{{ summary ? '¥' + fmtMoney(summary.amount) : '—' }}</td>
                <td>共 {{ total }} 行</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div class="bt-pg">
          <span class="bt-cnt">共 {{ total }} 行，第 {{ pageFrom }}–{{ pageTo }} 行</span>
          <button class="btn btn-ghost btn-sm" :disabled="offset <= 0 || loading" @click="prev">上一页</button>
          <button class="btn btn-ghost btn-sm" :disabled="offset + limit >= total || loading" @click="next">下一页</button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
/* 批次库存（v1010 / P1-3 页签「批次库存」）—— 数据源 `GET /api/psi/stock`（与「实时库存」同一个）。
   🔴 为什么复用同一个端点而不是另开一个：两个页签看的是**同一批数据**，只是列的取舍不同
      （这里固定显示批次号 / 生产日期 / 到期日，不给列设置）。各开一个端点必然有一天口径漂移，
      届时"同一条库存两个页面两个数"。
   🔴 排序交给后端（到期日升序 = FEFO），前端**不重排** —— 屏幕上看到的顺序必须是
      实际扣减的顺序，否则用户按屏幕顺序发货会先发后到期的货。
   🔴 合计（`summary`）是**全量**的（服务端对全部匹配行求和），不是当前页。 */
import { ref, computed, onMounted } from 'vue'
import Skeleton from '../../../components/Skeleton.vue'
import Icon from '../../../components/Icon.vue'
import { psiApi } from '../../../api/psi'
import { EXPIRY_STATUS, textOf, tagOf, fmtMoney } from '../../../constants/psiLabels'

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
const f = ref({ keyword: '', warehouse_id: 0, expiring_within_days: 0, only_saleable: false })

const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit, total.value))
/* 当前页里没有到期日的行数 —— 只说明「本页」，不冒充全量（全量要另查一次）。 */
const noExpiryRows = computed(() => rows.value.filter(r => !r.expiry_date).length)

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const d = await psiApi.stock({
      keyword: f.value.keyword,
      warehouse_id: f.value.warehouse_id,
      expiring_within_days: f.value.expiring_within_days,
      only_saleable: f.value.only_saleable,
      limit,
      offset: offset.value,
    })
    rows.value = d.rows || []
    total.value = Number(d.total || 0)
    summary.value = d.summary || null
  } catch (e) {
    err.value = e.message || '批次库存读取失败'
  } finally {
    loading.value = false
  }
}

function next () { offset.value += limit; load(false) }
function prev () { offset.value = Math.max(0, offset.value - limit); load(false) }
function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) }

/* 与「实时库存」页同一套文案：后端给的是 `expiry_days_left` + `expiry_status`，
   两者的区别（无到期日 vs 日期不可解析）已由状态区分，这里只做单位中文化。 */
function daysText (r) {
  if (r.expiry_status === 'none' || r.expiry_status === 'unknown') return '—'
  const d = r.expiry_days_left
  if (d === null || d === undefined) return '—'
  if (d < 0) return `已过 ${Math.abs(d)} 天`
  if (d === 0) return '今天到期'
  return `${d} 天`
}

onMounted(load)
</script>

<style scoped>
.bt-note {
  display: flex; align-items: flex-start; gap: var(--sp-1);
  padding: var(--sp-2) var(--sp-3); margin-bottom: var(--sp-3);
  background: var(--bg2); border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm); font-size: var(--fs-sm); color: var(--t2);
  line-height: var(--lh-loose);
}
.bt-note :deep(svg) { flex-shrink: 0; margin-top: var(--sp-h2); color: var(--t3); }
.bt-note b { color: var(--t1); font-weight: 500; }

.bt-f { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; margin-bottom: var(--sp-3); }
.bt-fi { display: flex; flex-direction: column; gap: var(--sp-1); }
.bt-lb { font-size: var(--fs-sm); color: var(--t3); }
.bt-kw { width: 220px; height: 32px; }
.bt-sel { min-width: 130px; height: 32px; }
.bt-chk { display: flex; align-items: center; gap: var(--sp-h6); font-size: var(--fs-base); color: var(--t2); height: 32px; }

.bt-name { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bt-pg { display: flex; align-items: center; gap: var(--sp-2); justify-content: flex-end; padding-top: var(--sp-3); flex-wrap: wrap; }
.bt-cnt { font-size: var(--fs-sm); color: var(--t3); margin-right: auto; }

@media (max-width: 720px) {
  .bt-kw, .bt-sel { width: 100%; }
  .bt-f { align-items: stretch; }
  .bt-fi { width: 100%; }
}
</style>
