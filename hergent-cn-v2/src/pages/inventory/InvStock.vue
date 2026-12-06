<template>
  <div class="inv-page">
    <div class="page-hd split">
      <div>
        <h1>库存查询</h1>
        <span class="page-sub">按批次看库存，最早到期的排在最上面</span>
      </div>
      <div class="is-acts">
        <!-- 刷新只作用于「实时库存」——别的页签各自有查询按钮，
             在这里点一个不起作用的东西比没有更糟。 -->
        <button v-if="tab === 'live'" class="btn btn-ghost btn-sm" :disabled="loading" @click="load()">
          <Icon name="refresh" :size="14" />刷新
        </button>
      </div>
    </div>

    <!-- v1010（P1-3）：7 个页签 —— 对齐舟谱库存查询页的页签结构。
         🔴 每个页签都必须有**真实数据源**：有数据的就显示，没数据的把「缺什么」写清楚。
            生产实测（2026-11-26 副本）：实时库存 281 行、库存流水 280 行（全是期初建账）、
            批次库存与实时库存同源；实时占用 0 行、批次流水缺批次号列、在途靠单据口径。
            ⇒「实时占用」「批次流水」两个页签是**诚实的空态**，不是没做完。 -->
    <div class="main-tabs is-tabs">
      <button v-for="t in TABS" :key="t.key" type="button" class="main-tab"
              :class="{ on: tab === t.key }" @click="setTab(t.key)">{{ t.label }}</button>
    </div>

    <template v-if="tab === 'live'">
    <!-- 筛选条：全部由**后端**筛选（分页才不会骗人 —— 前端过滤只作用于当前这 50 行） -->
    <div class="card is-filter">
      <div class="is-f">
        <label class="is-lb">关键字</label>
        <input v-model.trim="f.keyword" class="input is-kw" placeholder="商品名 / 条码 / 批次号"
               @keyup.enter="load()" />
      </div>
      <div class="is-f">
        <label class="is-lb">仓库</label>
        <select v-model.number="f.warehouse_id" class="input is-sel" @change="load()">
          <option :value="0">全部仓库</option>
          <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="is-f">
        <label class="is-lb">到期</label>
        <select v-model.number="f.expiring_within_days" class="input is-sel" @change="load()">
          <option :value="0">全部</option>
          <option :value="7">7 天内到期</option>
          <option :value="15">15 天内到期</option>
          <option :value="30">30 天内到期</option>
          <option :value="60">60 天内到期</option>
          <option :value="90">90 天内到期</option>
        </select>
      </div>
      <label class="is-chk">
        <input type="checkbox" v-model="f.only_saleable" @change="load()" />
        只看还能卖的
      </label>
      <button class="btn btn-primary btn-sm" @click="load()">查询</button>
    </div>

    <Skeleton v-if="loading" />

    <div v-else-if="err" class="state-error">
      <div class="se-ic"><Icon name="alert" :size="22" /></div>
      <p>{{ err }}</p>
      <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-h10)" @click="load()">重试</button>
    </div>

    <div v-else-if="!rows.length" class="card">
      <div class="state-empty">
        <div class="se-ic"><Icon name="package" :size="22" /></div>
        <p>当前条件下没有库存。库存要靠采购单到货入库才会产生。</p>
      </div>
    </div>

    <template v-else>
      <div class="card is-tbl">
        <div class="table-wrap freeze-list">
          <table class="tbl">
            <thead>
              <tr>
                <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th>
                <th>商品</th>
                <th v-if="isVisible('spec')">规格</th>
                <th>仓库</th>
                <th v-if="isVisible('batch')">批次号</th>
                <th v-if="isVisible('expiry')">到期日</th>
                <th v-if="isVisible('days')">剩余</th>
                <!-- v1022（A-2）：数量的表头小字改成**三档拆解**（整 / 中 / 散），
                     口径全部来自后端 `summary.tiers`（服务端分页，前端求和只有 1/6）。 -->
                <th class="num">数量<em v-if="summary" class="th-sum" :title="tierSumTitle(summary.tiers, summary.row_count)">{{ tierSumText(summary.tiers, summary.qty) }}</em></th>
                <th class="num" v-if="isVisible('reserved')" title="该商品-仓被拣货波次/销售单锁定的预留量">已预留<em v-if="summary" class="th-sum" :title="'全部 ' + summary.row_count + ' 行的已预留合计（商品-仓级口径：同一商品-仓的多个批次行共用一份预留量，不与数量列逐行相加）'">{{ fmtQty(summary.reserved) }}</em></th>
                <th class="num" v-if="isVisible('avail')" title="商品-仓实际总量 − 已预留（非批次级）">可用(商品级)<em v-if="summary" class="th-sum" :title="'全部 ' + summary.row_count + ' 行的可用合计（商品-仓级口径：同一商品-仓的多个批次行共用一份可用量，不与数量列逐行相加）'">{{ fmtQty(summary.available) }}</em></th>
                <th class="num" v-if="isVisible('amount')">金额<em v-if="summary" class="th-sum" :title="'全部 ' + summary.row_count + ' 行的金额合计'">¥{{ fmtMoney(summary.amount) }}</em></th>
                <th class="num" v-if="isVisible('cost')">成本价</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="r.id">
                <td class="seq-cell"><span class="seq-num">{{ offset + i + 1 }}</span></td>
                <td>{{ r.product_name || ('商品 ' + r.product_id) }}</td>
                <td v-if="isVisible('spec')">{{ r.spec || '—' }}</td>
                <td>{{ r.warehouse_name || ('仓库 ' + r.warehouse_id) }}</td>
                <td v-if="isVisible('batch')"><a v-if="r.batch_no" class="ibt-link" role="button" tabindex="0" :title="'追溯批次 ' + r.batch_no" @click="onTraceBatch(r.batch_no)" @keydown.enter.prevent="onTraceBatch(r.batch_no)" @keydown.space.prevent="onTraceBatch(r.batch_no)">{{ r.batch_no }}</a><span v-else>—</span></td>
                <td v-if="isVisible('expiry')">{{ r.expiry_date || '—' }}</td>
                <!-- 剩余天数由后端算（与排序、可售判定同源），前端不再拿今天去减 -->
                <td v-if="isVisible('days')">{{ daysText(r) }}</td>
                <td class="num">{{ fmtQty(r.quantity) }}</td>
                <td class="num" v-if="isVisible('reserved')">{{ fmtQty(r.reserved) }}</td>
                <td class="num" v-if="isVisible('avail')">{{ fmtQty(r.available) }}</td>
                <td class="num" v-if="isVisible('amount')">¥{{ fmtMoney(r.stock_value) }}</td>
                <td class="num" v-if="isVisible('cost')">¥{{ fmtMoney(r.cost_price) }}</td>
                <td>
                  <span class="tag" :class="tagOf(EXPIRY_STATUS, r.expiry_status)">
                    {{ textOf(EXPIRY_STATUS, r.expiry_status) }}
                  </span>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="ft-lb" colspan="2">合计</td>
                <td v-if="isVisible('spec')"></td>
                <td></td>
                <td v-if="isVisible('batch')"></td>
                <td v-if="isVisible('expiry')"></td>
                <td v-if="isVisible('days')"></td>
                <!-- v1022（A-2）：数量格改成三档文案，与表头**逐字相同**（同一个函数）。
                     🔴 其余三格（已预留 / 可用 / 金额）不动 —— 它们本来就对。 -->
                <td class="num">{{ summary ? tierSumText(summary.tiers, summary.qty) : '—' }}</td>
                <td class="num" v-if="isVisible('reserved')">{{ summary ? fmtQty(summary.reserved) : '—' }}</td>
                <td class="num" v-if="isVisible('avail')">{{ summary ? fmtQty(summary.available) : '—' }}</td>
                <td class="num" v-if="isVisible('amount')">{{ summary ? '¥' + fmtMoney(summary.amount) : '—' }}</td>
                <td class="num" v-if="isVisible('cost')"></td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        <ColMenuPanel ref="panel" :col-list="STOCK_COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />

        <div class="is-page">
          <span class="is-cnt">共 {{ total }} 行，第 {{ pageFrom }}–{{ pageTo }} 行</span>
          <button class="btn btn-ghost btn-sm" :disabled="offset <= 0 || loading" @click="prev">上一页</button>
          <button class="btn btn-ghost btn-sm" :disabled="offset + limit >= total || loading" @click="next">下一页</button>
        </div>
      </div>
    </template>
    </template><!-- /live -->

    <!-- 批次库存：与「实时库存」同一个端点，只是固定显示批次维度（不重排、不另算合计） -->
    <StockBatch v-else-if="tab === 'batch'" :warehouses="warehouses" />

    <!-- 实时占用：数据源是 inventory_balance（商品×仓），生产 0 行 ⇒ 诚实空态 -->
    <StockOccupancy v-else-if="tab === 'occupancy'" :warehouses="warehouses" />

    <!-- 库存流水：inventory_logs。生产 280 行全是期初建账，后端带 hint 说明 -->
    <StockLogs v-else-if="tab === 'logs'" :warehouses="warehouses" />

    <!-- 批次流水：**真做不出来** —— inventory_logs 表没有批次号列（PRAGMA 实测），
         流水从来没记过批次。这里如实说明缺什么，而不是摆一张永远空的表。 -->
    <div v-else-if="tab === 'batch-logs'" class="card">
      <div class="state-empty">
        <div class="se-ic"><Icon name="info" :size="22" /></div>
        <p>这一页暂时出不了数据：库存流水现在只记到「商品 + 仓库」，没有记批次号。</p>
        <p class="bl-sub">
          也就是说，货是哪一批进来的、又按哪一批出去的，系统暂时没有留下这个线索。
          要按批次查出入库，得先让入库 / 出库在写流水时带上批次号 —— 那是数据结构上的改动，
          不在本次范围内。批次本身的信息仍可在「批次库存」页签里看。
        </p>
      </div>
    </div>

    <!-- 出入库在途：已确认未入库的采购单 + 未过账的调拨单（真实存在的单据口径） -->
    <StockInTransit v-else-if="tab === 'in-transit'" />

    <!-- 进销存报表：期初 + 入 − 出 = 期末，期末取当前库存并交叉校验 -->
    <StockLedger v-else-if="tab === 'ledger'" :warehouses="warehouses" />
  </div>
</template>

<script setup>
/* 库存查询（批次级）—— 数据源：`GET /api/psi/stock`。
   🔴 默认排序**不在前端做**：后端已按 `到期日升序（无到期日排最后）` 返回，且与出库
      扣减（FEFO）同口径。前端再 sort 一遍就会出现「屏幕顺序 ≠ 实际扣减顺序」。
   🔴 本页**刻意没有「创建」入口**（计划 §七 页面 8）：库存是采购/销售的**结果**，
      手改库存要走去库存效期补录或盘点，不该在这里凭空加。 */
import Skeleton from '../../components/Skeleton.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import ColMenuPanel from '../../components/ColMenuPanel.vue'
/* v1010（P1-3）：7 页签里另外 5 个视图各自成组件 ——
   全塞进本文件会到 1500 行以上，且每个视图的筛选/合计口径互不相干。 */
import StockBatch from './stock/StockBatch.vue'
import StockOccupancy from './stock/StockOccupancy.vue'
import StockLogs from './stock/StockLogs.vue'
import StockInTransit from './stock/StockInTransit.vue'
import StockLedger from './stock/StockLedger.vue' 
import { useColSettings } from '../../composables/useColSettings.js'
import { psiApi } from '../../api/psi'
import { EXPIRY_STATUS, textOf, tagOf, fmtMoney } from '../../constants/psiLabels'

const STOCK_COLS = [
  { key: 'prod', label: '商品', core: true },
  { key: 'spec', label: '规格', core: false },
  { key: 'wh', label: '仓库', core: true },
  { key: 'batch', label: '批次号', core: false },
  { key: 'expiry', label: '到期日', core: false },
  { key: 'days', label: '剩余', core: false },
  { key: 'qty', label: '数量', core: true },
  { key: 'reserved', label: '已预留', core: false },
  { key: 'avail', label: '可用(商品级)', core: false },
  { key: 'amount', label: '金额', core: false },
  { key: 'cost', label: '成本价', core: false },
  { key: 'status', label: '状态', core: true },
]
const { isVisible, toggleCol, resetCols } = useColSettings('inv-stock', STOCK_COLS)
/* v529（P1-5）：批次号下钻去追溯页 */
const router = useRouter()

/* ── v1010（P1-3）：7 页签 ─────────────────────────────────────────────
   `tab` 与地址栏 `?tab=` **双向同步**：刷新不变、复制链接能到同一页签。
   🔴 必须 `watch(route.query.tab)`，不能只在 onMounted 读一次：
      同一路由下只改 query 时组件实例被**复用**、`onMounted` 不会重跑
      —— 这个坑本项目在 v1003 两个汇总页上都补过一遍。
   🔴 非法值一律回落 `live`（手敲地址栏写错不报错，但也别停在一个空页面）。 */
const TABS = [
  { key: 'live', label: '实时库存' },
  { key: 'occupancy', label: '实时占用' },
  { key: 'logs', label: '库存流水' },
  { key: 'batch', label: '批次库存' },
  { key: 'batch-logs', label: '批次流水' },
  { key: 'in-transit', label: '出入库在途' },
  { key: 'ledger', label: '进销存报表' },
]
const TAB_KEYS = TABS.map(t => t.key)
const route = useRoute()
const _qk = String((route.query && route.query.tab) || '')
const tab = ref(TAB_KEYS.includes(_qk) ? _qk : 'live')
function setTab (k) {
  if (!TAB_KEYS.includes(k) || k === tab.value) return
  tab.value = k
  /* 保留其它 query（例如将来可能加的筛选参数），只覆盖 tab */
  router.replace({ query: { ...route.query, tab: k } })
}
watch(() => (route.query ? route.query.tab : ''), (v) => {
  const k = String(v || '')
  tab.value = TAB_KEYS.includes(k) ? k : 'live'
})
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }

const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
/* v1010（P1-2）：表头小字 + 表尾「合计」**共用这一份**服务端 summary。
   🔴 不许再在前端对 rows 求和（原先的 `pageTotals` 就是这样）：本页服务端分页、
      每页 50 行，前端求出来的是「这 50 行」而界面上写着「合计」—— 与全量差几十倍
      且零提示。v992 在采购/销售/调拨三个单据列表修过同一形态，库存页是漏网的一处。
   后端口径见 `psi_stock`：qty/amount 行级求和；reserved/available 先按「商品-仓」
   去重再求和（同一商品-仓的多个批次行共用一份预留量）。 */
const summary = ref(null)
const warehouses = ref([])
const limit = 50
const offset = ref(0)

const f = ref({
  keyword: '',
  warehouse_id: 0,
  expiring_within_days: 0,
  only_saleable: false,
})

const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit, total.value))

/* v1023：请求序号 —— 防「后发先至」把界面覆盖成上一次筛选的数（弱网必现）。
   场景：老板先点「总仓」再立刻改「临期仓」，两个请求在飞；若「总仓」那次后返回，
   它会把 rows / total / summary 覆盖成总仓的数据，而筛选控件显示的是临期仓
   —— 界面自相矛盾、零报错、且**持久**（不手动再查就一直错）。
   修法：每次请求领一个号，回来时不是最新的号就**整段丢弃，一个 ref 都不许写**
   （含 loading：落后的请求不许把加载态关掉，否则界面会在真正的最新请求返回前闪空）。 */
let _seq = 0

async function load (resetPage = true) {
  const my = ++_seq
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const [d, refs] = await Promise.all([
      psiApi.stock({
        keyword: f.value.keyword,
        warehouse_id: f.value.warehouse_id,
        expiring_within_days: f.value.expiring_within_days,
        only_saleable: f.value.only_saleable,
        limit,
        offset: offset.value,
      }),
      warehouses.value.length ? Promise.resolve(null) : psiApi.refs('warehouses'),
    ])
    /* 🔴 这一行必须在**所有** ref 赋值之前：晚到的旧响应连 `warehouses` 都不许写
       （仓库下拉是共用的一份，写错下拉会连带把后面的请求筛选条件带偏）。 */
    if (my !== _seq) return
    rows.value = d.rows || []
    total.value = Number(d.total || 0)
    summary.value = d.summary || null
    if (refs && Array.isArray(refs.warehouses)) warehouses.value = refs.warehouses
  } catch (e) {
    /* 落后请求的**失败**同样要丢掉：否则会把最新那次（可能成功）的结果盖成一条错误提示。 */
    if (my !== _seq) return
    err.value = e.message || '库存读取失败'
  } finally {
    if (my === _seq) loading.value = false
  }
}

function next () { offset.value += limit; load(false) }
function prev () { offset.value = Math.max(0, offset.value - limit); load(false) }

/* 批次号下钻（v529 P1-5）：带 ?batch= 进追溯页，对方进入即自动查一次 */
function onTraceBatch (no) { router.push('/inventory/batch-trace?batch=' + encodeURIComponent(no)) }

/* 「剩余天数」文案：后端给的是 `expiry_days_left`（null = 无到期日或日期不可解析，
   两者已由 `expiry_status` 区分）⇒ 这里只做**单位中文化**，不参与任何判断。 */
function daysText (r) {
  const s = r.expiry_status
  if (s === 'none') return '—'
  if (s === 'unknown') return '—'
  const d = r.expiry_days_left
  if (d === null || d === undefined) return '—'
  if (d < 0) return `已过 ${Math.abs(d)} 天`
  if (d === 0) return '今天到期'
  return `${d} 天`
}

function fmtQty (n) { return Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) }
/* v1022（A-2）：数量合计的三档文案。口径来自后端 `summary.tiers`，
   逐字对齐舟谱库存查询页的「当前合计:653 整34 中249 散」。
   🔴 三档绝不相加（件 + 包 无业务含义）；`unsplittable > 0` 必须明说，不能悄悄吞掉。
   🔴 表头单元格只有一行、宽度很窄 ⇒ 只放数字与档名（档名用 整 / 中 / 散 ——
      舟谱原文如此，经销商口语也是「整件 / 中包 / 散袋」），完整口径走 title 悬浮。
   🔴 没有量一律显示 `—` 而不是 `0`：本仓铁律「没有 ≠ 是零」。 */
function tierSumText (t, total) {
  /* 后端未升级（响应里没有 `summary.tiers`）：退回旧形态的「总量」而不是 `—` ——
     `—` 在本仓的意思是「没有量」，把 653 袋显示成 `—` 比少两档更误导。
     这种情况只会出现在前后端版本错开的窗口里。 */
  if (!t) return Number(total || 0) ? fmtQty(total) : '—'
  const large = Number(t.large || 0)
  const medium = Number(t.medium || 0)
  const small = Number(t.small || 0)
  const unsplit = Number(t.unsplittable || 0)
  if (!large && !medium && !small && !unsplit) return '—'
  const parts = [fmtQty(total)]
  if (large) parts.push('整' + fmtQty(large))
  if (medium) parts.push('中' + fmtQty(medium))
  if (small) parts.push('散' + fmtQty(small))
  if (unsplit) parts.push('+' + fmtQty(unsplit) + ' 档位算不出')
  return parts.join(' ')
}

/* 三档文案的悬浮说明：把「三档为什么不能相加」与「哪一堆算不出档」讲清楚。
   `rowCount` = 全部匹配行数（服务端给的 `summary.row_count`，不是当前页行数）。 */
function tierSumTitle (t, rowCount) {
  const head = '全部 ' + Number(rowCount || 0) + ' 行的数量合计，按「商品-仓」合并后拆成'
    + '整件 / 中包 / 散三档（同一商品-仓的多个批次行先合并装箱，再拆档）'
  if (!t) return head
  const bits = [head + '。三档不可相加：整、中、散是不同计量单位，只作展示，不参与任何计算。']
  /* 🔴 `inventory.quantity` 有带小数的行（生产实测 6 行、合计 70674.578）⇒ 散档可能是
     `2.578` 这种。本页数字一律按整数显示（与「数量」列同一个 `fmtQty`，口径必须一致），
     ⇒ 三档各自四舍五入后与总量之间可能有 1 以内的尾差，这句要写出来，别让老板对不上账。
     不改成「散档保留 3 位小数」：那样表头唯一一行会被撑到换行，且与数量列的显示口径分叉。 */
  const frac = [t.large, t.medium, t.small, t.unsplittable]
    .some(v => Number(v || 0) !== Math.round(Number(v || 0)))
  if (frac) {
    bits.push('明细里有带小数的数量：本页数字按整数显示（与「数量」列同口径），'
      + '三档与总量之间可能有 1 以内的尾差。')
  }
  const unsplit = Number(t.unsplittable || 0)
  if (unsplit > 0) {
    bits.push('另有 ' + fmtQty(unsplit) + ' 件货算不出档位（商品档案缺大 / 中单位换算比），'
      + '已单列在此，没有并进「散」。')
  }
  return bits.join('')
}
/* 旧 `pageTotals`（对当前页 50 行求和）已删除 —— 见 `summary` 处注释。
   🔴 不要为了「后端没返回时也显示个数」而把它加回来：宁可显示 `—`，
      也不能让「本页 50 行」冒充「全部行」。（`summary` 为 null 时表尾就是 `—`） */
onMounted(load)
</script>

<style scoped>
.inv-page { display: block }
/* 7 页签条：与列表页的 `.main-tabs` 同一套视觉（复用全局类，不另写一套） */
.is-tabs { margin-bottom: var(--sp-3); flex-wrap: wrap; }
/* 批次流水空态的补充说明：比主文案小一号、颜色退一档 */
.bl-sub { max-width: 560px; font-size: var(--fs-sm); color: var(--t3); line-height: var(--lh-loose); }
.is-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap }

.is-filter {
  display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap;
  margin-bottom: var(--sp-3);
}
.is-f { display: flex; flex-direction: column; gap: var(--sp-1) }
.is-lb { font-size:var(--fs-sm); color: var(--t3) }
.is-kw { width: 220px; height: 32px }
.is-sel { min-width: 130px; height: 32px }
.is-chk { display: flex; align-items: center; gap: var(--sp-h6); font-size:var(--fs-base); color: var(--t2); height: 32px }

.is-page {
  display: flex; align-items: center; gap: var(--sp-2); justify-content: flex-end;
  padding-top: var(--sp-3); flex-wrap: wrap;
}
.is-cnt { font-size:var(--fs-sm); color: var(--t3); margin-right: auto }

/* 批次号下钻（v529 P1-5）：有批次号即可点击进追溯页。
   品牌色走 --p-dark（与 .btn-primary / .main-tab.on 同源；不写死色值，深色模式自动跟随） */
.ibt-link { color: var(--p-ink); cursor: pointer; text-decoration: none; border-bottom: 1px dashed currentColor }
.ibt-link:hover { opacity: .8 }
/* 表头合计小字的样式在全局 `styles/variables.css`（`table.tbl th .th-sum`）——
   库存查询与采购列表共用同一条规则，这里不重复定义。 */

@media (max-width: 640px) {
  .is-kw { width: 100% }
  .is-filter { align-items: stretch }
  .is-f, .is-sel { width: 100%; min-width: 0 }
}
</style>
