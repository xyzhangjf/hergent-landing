<template>
  <div class="page">
    <div class="page-hd split">
      <div class="br-title">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>
        <div>
          <h1>招投标雷达</h1>
          <span class="page-sub">中国政府采购网 · 全国公共资源交易平台 · 军队采购网 · 低温奶相关商机订阅（每日 07:10 自动抓取）</span>
          <span class="br-fresh">最新公告 {{ maxDate || '—' }}</span>
        </div>
      </div>
    </div>

    <div class="bento">
    <!-- KPI 概览条（顶部紧凑统计带） -->
    <div class="card kpi-strip">
      <div class="kpi">
        <div class="kpi-label">累计商机</div>
        <div class="kpi-val">{{ meta.total === null ? '—' : meta.total }}</div>
        <!-- 区域被记住/选中后这个数就是该地区口径，必须写明 —— 否则与右侧「覆盖省份」并列会被读成全国数 -->
        <div class="kpi-sub">{{ f.region ? regionLabel(f.region) + '范围内公开招投标' : '条公开招投标信息' }}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">近 3 日新增</div>
        <div class="kpi-val" :class="recentCount ? 'val-warn' : ''">{{ recentCount }}</div>
        <div class="kpi-sub">最近 3 天发布</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">覆盖省份</div>
        <div class="kpi-val">{{ meta.regionHit }}</div>
        <div class="kpi-sub">当前有商机的省</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">数据来源</div>
        <div class="kpi-val">{{ meta.sources.length }}</div>
        <div class="kpi-sub">个平台</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">当前结果</div>
        <div class="kpi-val">{{ items.length }}</div>
        <div class="kpi-sub">{{ meta.fetched_at ? '更新于 ' + meta.fetched_at : '尚未抓取' }}</div>
      </div>
    </div>

    <!-- 筛选与列表（主区，整行铺满） -->
    <div class="card br-main">
    <!-- 快速筛选 -->
    <div class="br-presets">
      <button class="br-chip" :class="{ on: f.source === 'plap' }" @click="togglePreset('plap')">军队采购网</button>
      <button class="br-chip" :class="{ on: recentOnly }" @click="toggleRecent">仅看近 3 日新增</button>
    </div>

    <!-- 筛选栏 -->
    <div class="br-filters">
      <input v-model.trim="f.keyword" class="br-inp" placeholder="搜标题 / 采购人关键词" @input="onSearch" />
      <select v-model="f.region" class="br-inp" aria-label="地区" @change="onRegionChange">
        <option value="">全部地区（{{ meta.regionHit }} 个省有商机）</option>
        <!-- 无数据的省不可手选；但「已记住的当前省」放行 —— 否则某些浏览器会把选中项
             回落显示成首个选项，出现「看着是湖北、实际查的是全部地区」的假象。 -->
        <option v-for="r in meta.regions" :key="r.value" :value="r.value" :disabled="!r.count && r.value !== f.region">
          {{ r.name }}{{ r.count ? `（${r.count}）` : '（无）' }}
        </option>
      </select>
      <button v-if="savedRegion && f.region === savedRegion" type="button" class="br-def" @click="clearRegionPref" title="取消默认地区">
        <span class="br-def-tag">默认</span>{{ regionLabel(f.region) }}
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
      <select v-model="f.type" class="br-inp" @change="reload">
        <option value="">全部类型</option>
        <option v-for="t in meta.types" :key="t" :value="t">{{ t }}</option>
      </select>
      <select v-model="f.source" class="br-inp" @change="reload">
        <option value="">全部来源</option>
        <option v-for="s in meta.sources" :key="s.value" :value="s.value">
          {{ s.name }}（{{ s.count }}）
        </option>
      </select>
      <input v-model="f.date_from" type="date" class="br-inp" @change="reload" title="发布日起" />
      <span class="br-tilde">~</span>
      <input v-model="f.date_to" type="date" class="br-inp" @change="reload" title="发布日止" />
      <label class="br-chk">
        <input type="checkbox" v-model="f.capex" @change="reload" /> 含加工设备类
      </label>
      <button class="br-btn" @click="reload">查询</button>
    </div>

    <!-- 区域兜底提示：记住的地区已从可查询清单消失时，说明原因而不是静默改写用户选择 -->
    <div v-if="regionNotice" class="br-notice">{{ regionNotice }}</div>

    <!-- 列表 -->
    <!-- 🔴 v726：加载中原先用 `.br-state`（48px 内距 + 居中灰字，与 `.state-empty` 同族），
         形状读作「这里没有商机」，而实际是「还在查」。换成与列表同容器的骨架。 -->
    <div v-if="loading" class="table-wrap freeze-list">
      <Skeleton :rows="10" :widths="['6%','11%','9%','10%','12%','10%','30%','8%']" label="加载中" />
    </div>
    <!-- 请求失败 ≠ 无数据：原实现把两者都渲染成「暂无匹配」，会把 403/超时误报成「该地区没商机」 -->
    <div v-else-if="loadError" class="br-state br-empty">
      <p class="br-empty-t">加载失败：{{ loadError }}</p>
      <button class="br-btn br-empty-b" type="button" @click="load">重试</button>
    </div>
    <div v-else-if="!items.length" class="br-state br-empty">
      <p class="br-empty-t">{{ emptyText }}</p>
      <button v-if="f.region" class="br-btn br-empty-b" type="button" @click="showAllRegions">查看全部地区</button>
    </div>
    <div v-else class="table-wrap freeze-list">
      <table class="br-tbl seq-host">
        <thead>
          <tr>
            <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th>
            <th class="c-date" v-if="isVisible('date')">发布日</th>
            <th class="c-type" v-if="isVisible('type')">类型</th>
            <th class="c-src" v-if="isVisible('src')">来源</th>
            <th class="c-buyer" v-if="isVisible('buyer')">采购人</th>
            <th class="c-region" v-if="isVisible('region')">地区</th>
            <th>标题</th>
            <th class="c-link" v-if="isVisible('link')">原文</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(it, i) in items" :key="it.url">
            <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
            <td class="c-date" v-if="isVisible('date')">{{ it.date }}</td>
            <td class="c-type" v-if="isVisible('type')"><span class="tag" :class="tagClass(it.type)">{{ it.type }}</span></td>
            <td class="c-src" v-if="isVisible('src')"><span class="src" :class="sourceTagClass(it.source)">{{ it.source_name }}</span></td>
            <td class="c-buyer" v-if="isVisible('buyer')">{{ it.buyer || '—' }}</td>
            <td class="c-region" v-if="isVisible('region')">{{ it.region }}</td>
            <td class="c-title">
              <span v-if="isNew(it)" class="br-new" title="近 24 小时或本次打开后新入库">新</span>
              <span v-if="it.is_capex" class="br-capex" title="制造端 CAPEX，非配送线索">CAPEX</span>
              {{ it.title }}
            </td>
            <td class="c-link" v-if="isVisible('link')"><a :href="it.url" target="_blank" rel="noopener" class="br-link">查看 ↗</a></td>
          </tr>
        </tbody>
      </table>
    </div>
    <ColMenuPanel ref="panel" :col-list="COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />

    <!-- 分页 -->
    <div v-if="meta.total > f.page_size" class="br-pager">
      <button class="br-btn" :disabled="f.page <= 1" @click="goto(f.page - 1)">上一页</button>
      <span class="br-pg-info">第 {{ f.page }} / {{ totalPages }} 页</span>
      <button class="br-btn" :disabled="f.page >= totalPages" @click="goto(f.page + 1)">下一页</button>
    </div>

    </div><!-- /br-main -->

    <p class="br-foot">数据来源：上述平台公开搜索结果 · 仅摘要+原文链接，不整篇搬运 · 合规使用</p>
    </div><!-- /bento -->
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { api } from '../api/client'
// 列设置齿轮（替换「序号」表头）：复用共享 useColSettings + ColMenuPanel，不新建基础设施。
import { useColSettings } from '../composables/useColSettings.js'
import ColMenuPanel from '../components/ColMenuPanel.vue'
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'

const items = ref([])
// 列设置齿轮（替换「序号」表头，复用共享 useColSettings）。「标题」为永远可见的核心列，其余可隐藏。
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }
const COLS = [
  { key: 'title', label: '标题', core: true },
  { key: 'date', label: '发布日', core: false },
  { key: 'type', label: '类型', core: false },
  { key: 'src', label: '来源', core: false },
  { key: 'buyer', label: '采购人', core: false },
  { key: 'region', label: '地区', core: false },
  { key: 'link', label: '原文', core: false },
]
const { isVisible, toggleCol, resetCols } = useColSettings('bid-radar', COLS)
/* 🔴 v726：初值 `true` —— `onMounted(load)` 必然发请求，而 onMounted 在首次渲染之后才跑。
   取 `false` 会先渲染「暂无匹配」的空态（`!items.length` 分支），那是关于商机的一句
   错误结论，比空白危险。 */
const loading = ref(true)
const recentCount = ref(0)
const loadError = ref('')          // 请求失败原因（与「真的没有数据」分开呈现，避免误报）
const regionNotice = ref('')       // 记住的地区已失效时的一句话说明
const meta = reactive({ total: null, regions: [], types: [], sources: [], fetched_at: '', regionHit: 0 })

/* 区域偏好（v357）：记住用户选的地区，下次打开自动带出、直接只查该地区。
   存储键与既有的 br_last_visit 同前缀同粒度（浏览器级）。region 值就是省名（如「湖北」），
   跨账号语义不变；真失效时由 ensureRegionValid() 兜底清除，不会把用户卡在空白页。 */
const LS_REGION = 'br_region'
function _lsGet(k) { try { return localStorage.getItem(k) || '' } catch (e) { return '' } }  // 隐私模式/禁用存储时别抛
function _lsSet(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch (e) {} }

const savedRegion = ref(_lsGet(LS_REGION))     // 已记住的地区（空字符串 = 用户未选择）
const f = reactive({
  keyword: '', region: savedRegion.value, type: '', source: '', date_from: '', date_to: '', capex: false,
  page: 1, page_size: 50
})
let _searchTimer = null
let _regionChecked = false         // 「记住的地区是否仍有效」只校验一次，避免反复重载

// 日期助手：用于「近 3 日」窗口与「新」角标判定
function fmtDate(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
const NOW = new Date()
const _d3 = new Date(NOW); _d3.setDate(_d3.getDate() - 2)
const RECENT_FROM = fmtDate(_d3)                 // 近 3 日窗口下界（含今天共 3 天）
const NOW_MS = NOW.getTime()
const recentOnly = computed(() => f.date_from === RECENT_FROM && !f.date_to)
const LS_KEY = 'br_last_visit'
const lastVisitMs = ref(Number(localStorage.getItem(LS_KEY) || 0))   // 上次打开的时间戳

const totalPages = computed(() => Math.max(1, Math.ceil((meta.total || 0) / f.page_size)))
const maxDate = computed(() => {
  let m = ''
  for (const it of items.value) if (it.date > m) m = it.date
  return m
})
let _persisted = false

function tagClass(type) {
  if (['公开招标', '招标公告', '竞争性磋商', '竞争性谈判', '询价公告'].includes(type)) return 'tag-active'
  if (['成交公告'].includes(type)) return 'tag-done'
  return 'tag-muted'
}
function sourceTagClass(source) {
  if (source === 'plap') return 'src-plap'
  if (source === 'ggzy') return 'src-ggzy'
  if (source === 'ccgp') return 'src-ccgp'
  return 'src-other'
}
function isNew(it) {
  // 「新」= 近 24h 入库，或本次打开后才入库（自上次访问以来新增）
  const c = it.created_at ? new Date(it.created_at.replace(/-/g, '/')) : null
  if (!c || isNaN(c.getTime())) return false
  const t = c.getTime()
  if (t > lastVisitMs.value) return true
  if (NOW_MS - t <= 24 * 3600 * 1000) return true
  return false
}

/* ---- 区域偏好：记住 / 取消 / 兜底 ---------------------------------------- */
function regionLabel(v) {
  const hit = (meta.regions || []).find(r => r.value === v)
  return hit ? hit.name : v        // 清单尚未返回时退回原值（value 本身就是省名）
}
function onRegionChange() {
  _lsSet(LS_REGION, f.region)
  savedRegion.value = f.region
  regionNotice.value = ''
  reload()
}
function clearRegionPref() {
  // 只取消「记住」，不动当前筛选 —— 用户可能还想接着看这个省，只是不想下次默认看它
  _lsSet(LS_REGION, '')
  savedRegion.value = ''
}
function showAllRegions() {
  // 从「该地区没数据」兜底进来：切回全部地区，并一并取消记住（否则下次打开又空一次）
  f.region = ''
  onRegionChange()
}

/* 空结果归因：0 条可能是「该地区确实没商机」，也可能是别的筛选卡住了 —— 两者提示不同 */
const emptyText = computed(() => {
  if (!f.region) return '暂无匹配的招投标信息。可放宽筛选条件，或等待次日自动抓取。'
  const hit = (meta.regions || []).find(r => r.value === f.region)
  if (hit && !hit.count) {
    return `${hit.name}当前暂无商机，可先看全部地区或等次日抓取。`
  }
  return `${hit ? hit.name : f.region}没有符合当前筛选条件的商机，可放宽关键词 / 类型 / 日期后重试。`
})

/* 兜底一：记住的地区已不在可查询清单里（省份清单调整 / 历史脏值 /「其他」分组消失）
   ⇒ 清掉记忆并回落全部地区，同时说明原因，不让用户停在一条永远 0 条的空白列表上。
   ⚠️ 清单没拿到（请求失败）时**绝不能**判定失效 —— 否则一次 403/超时就把用户的记忆清掉。 */
function ensureRegionValid() {
  if (_regionChecked || !f.region) return false
  if (!(meta.regions || []).length) return false
  _regionChecked = true
  if (!(meta.regions || []).some(r => r.value === f.region)) {
    const gone = regionLabel(f.region)
    f.region = ''
    _lsSet(LS_REGION, '')
    savedRegion.value = ''
    regionNotice.value = `之前记住的地区「${gone}」已不在可查询范围内，已切换为全部地区。`
    return true
  }
  return false
}

function buildQuery() {
  const p = new URLSearchParams()
  if (f.keyword) p.set('keyword', f.keyword)
  if (f.region) p.set('region', f.region)
  if (f.type) p.set('type', f.type)
  if (f.source) p.set('source', f.source)
  if (f.date_from) p.set('date_from', f.date_from)
  if (f.date_to) p.set('date_to', f.date_to)
  if (f.capex) p.set('capex', '1')
  p.set('page', String(f.page))
  p.set('page_size', String(f.page_size))
  return p.toString()
}

async function reload() {
  f.page = 1
  await load()
}
async function goto(pg) {
  f.page = pg
  await load()
}
function onSearch() {
  clearTimeout(_searchTimer)
  _searchTimer = setTimeout(reload, 400)
}
function togglePreset(src) {
  f.source = f.source === src ? '' : src
  reload()
}
function toggleRecent() {
  if (recentOnly.value) {
    f.date_from = ''
  } else {
    f.date_from = RECENT_FROM
    f.date_to = ''
  }
  reload()
}

async function load() {
  loading.value = true
  loadError.value = ''
  let needRefetch = false            // 记住的地区已失效 ⇒ 本轮结束后用「全部地区」重查一次
  try {
    const res = await api(`/api/bid-radar?${buildQuery()}`, { method: 'GET' })
    items.value = res.items || []
    meta.total = res.total
    meta.regions = res.regions || []
    meta.regionHit = (res.regions || []).filter(r => r.count > 0).length
    meta.types = res.types || []
    // 修复既存缺陷：后端 /api/bid-radar 一直返回 sources（bid_radar.py 的 "sources" 字段），
    // 但此处此前漏了赋值 → 筛选栏「全部来源」下拉与 KPI 概览条的来源数恒为空。
    meta.sources = res.sources || []
    meta.fetched_at = res.fetched_at || ''
    // 首次拿到清单后校验一次「记住的地区」是否仍可查询（只在首次，且不会递归进 try）
    needRefetch = ensureRegionValid()
    // 近 3 日新增计数（独立轻量查询，规避「按浏览器当天」白天恒为 0 的误导）
    // 🔴 必须带上当前 region：否则锁定「湖北」时，KPI 会出现「累计商机 12（湖北）」
    //    与「近 3 日新增 300（全国）」两个同名并排却不同口径的数字。
    const t = await api(`/api/bid-radar?date_from=${RECENT_FROM}&page_size=1${f.region ? '&region=' + encodeURIComponent(f.region) : ''}`, { method: 'GET' })
    recentCount.value = t.total || 0
    // 记录本次打开时间，供下次访问判断「自上次打开后新增」
    if (!_persisted) { try { localStorage.setItem(LS_KEY, String(Date.now())) } catch (e) {} _persisted = true }
  } catch (e) {
    // 失败原因要留着：原先这里与「真的没有数据」共用同一个空状态，会把 403/超时
    // 说成「暂无匹配的招投标信息」，用户据此以为该地区没商机（静默误导）。
    loadError.value = e && e.message ? e.message : '请求失败'
    items.value = []
    meta.total = 0
    recentCount.value = 0
  } finally {
    loading.value = false
  }
  // 放到 finally 之后：若写在 try 里 `return load()`，finally 会先把 loading 置回 false，
  // 重查期间页面会闪一下空状态。
  if (needRefetch) await load()
}

onMounted(load)
</script>

<style scoped>
/* Bento 分栏：.bento / .kpi-strip 及 KPI 子元素走全局层（variables.css），这里只声明本页占宽。
   此前 .br 被 1200px 限宽（1920 视口下占宽仅 74%）；招投标雷达属表格密集页，改为整行铺满。
   页头统一走全局 .page-hd.split —— 原来的 .br-head / .br-stat / .br-title h2|p / .br-new-n
   已分别由全局页头与 KPI 概览条替代，故一并删除。 */
.br-main{grid-column:1/-1}
.br-foot{grid-column:1/-1}
.br-title{display:flex;align-items:center;gap:var(--sp-3)}
.br-title svg{color:var(--p-ink);background:var(--p-bg);padding:var(--sp-2);border-radius:var(--radius-md);box-sizing:content-box}
.br-fresh{display:block;margin-top:var(--sp-1);font-size:var(--fs-xs);color:var(--t3)}

.br-presets{display:flex;gap:var(--sp-2);margin-bottom:var(--sp-3);flex-wrap:wrap}
.br-chip{height:32px;padding:0 var(--sp-4);border:1px solid var(--border-subtle);background:var(--bg2);color:var(--t2);border-radius:var(--radius-pill);font-size:var(--fs-sm);cursor:pointer;transition:all var(--dur-base)}
.br-chip:hover{border-color:var(--p)}
.br-chip.on{background:var(--p-solid);color:#fff;border-color:transparent}

.br-filters{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;margin-bottom:var(--sp-4)}
/* 「默认地区」chip：只在当前区域 == 已记住的区域时出现，点击取消记住（弱化样式，不与主按钮抢视线） */
.br-def{display:inline-flex;align-items:center;gap:var(--sp-h6);height:38px;padding:0 var(--sp-h10);border:1px solid var(--p);background:var(--p-bg);color:var(--p-ink);border-radius:var(--radius-sm);font-size:var(--fs-sm);cursor:pointer;white-space:nowrap}
.br-def:hover{filter:brightness(.97)}
.br-def-tag{font-size:var(--fs-xs);font-weight:600;letter-spacing:.5px;opacity:.7}
.br-def svg{opacity:.55}
.br-def:hover svg{opacity:1}
.br-notice{margin-bottom:var(--sp-3);padding:9px var(--sp-3);border-radius:var(--radius-sm);font-size:var(--fs-sm);color:var(--t2);background:var(--bg3);border:1px solid var(--border-subtle)}
.br-inp{height:38px;padding:0 var(--sp-3);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t1);font-size:var(--fs-base);outline:none}
.br-inp:focus{border-color:var(--p)}
.br-filters input[type=date]{width:150px}
.br-tilde{color:var(--t3)}
.br-chk{display:flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-base);color:var(--t2);cursor:pointer;user-select:none}
.br-btn{height:38px;padding:0 var(--sp-5);border:1px solid var(--border-subtle);background:var(--bg2);color:var(--t1);border-radius:var(--radius-sm);font-size:var(--fs-base);cursor:pointer;transition:all var(--dur-base)}
.br-btn:hover:not(:disabled){border-color:var(--p);color:var(--p-ink)}
.br-btn:disabled{opacity:.5;cursor:default}

.br-state{padding:48px;text-align:center;color:var(--t3);font-size:var(--fs-md)}
.br-empty{color:var(--t2)}
.br-empty-t{margin:0 0 var(--sp-4);line-height:var(--lh-normal)}

/* 表格已置于 .card 内（卡片自带边框与圆角），故去掉自身的边框/圆角，避免双层描边 */
.br-tbl{width:100%;border-collapse:collapse;font-size:var(--fs-base)}
.br-tbl th{text-align:left;padding:var(--sp-h10) var(--sp-3);background:var(--bg2);color:var(--t2);font-weight:500;border-bottom:1px solid var(--border-subtle);white-space:nowrap}
.br-tbl td{padding:var(--sp-h10) var(--sp-3);border-bottom:1px solid var(--border-subtle);color:var(--t1);vertical-align:top}
/* v943（推广清单 B）：由通用的卡片灰换成专用悬停色，深色下才看得见整行反馈。 */
.br-tbl tbody tr:hover{background:var(--row-hover)}
.c-date{white-space:nowrap;color:var(--t2);font-variant-numeric:tabular-nums}
.c-type{white-space:nowrap}
.c-src{white-space:nowrap}
.c-buyer{white-space:nowrap;color:var(--t1)}
.c-region{white-space:nowrap;color:var(--t2)}

.src{display:inline-block;padding:var(--sp-h2) var(--sp-2);border-radius:var(--radius-sm);font-size:var(--fs-xs);font-weight:500;white-space:nowrap;cursor:default}
.src-ccgp{color:var(--p-ink);background:var(--p-bg)}
.src-ggzy{color:var(--violet);background:rgba(139,92,246,.14)}
.src-plap{color:var(--dan);background:rgba(220,38,38,.12);font-weight:600}
.src-other{color:var(--t3);background:var(--bg3)}
.c-title{color:var(--t1);min-width:280px}
.c-link{white-space:nowrap}
.br-link{color:var(--p-ink);text-decoration:none;font-weight:500}
.br-link:hover{text-decoration:underline}
.br-new{display:inline-block;margin-right:var(--sp-h6);font-size:var(--fs-xs);font-weight:700;color:#fff;background:var(--dan-solid);padding:1px var(--sp-h6);border-radius:var(--radius-xs);vertical-align:middle}
.br-capex{display:inline-block;margin-right:var(--sp-h6);font-size:var(--fs-xs);font-weight:600;color:var(--war);background:rgba(245,158,11,.16);padding:1px var(--sp-h6);border-radius:var(--radius-xs);vertical-align:middle}

.tag{display:inline-block;padding:var(--sp-h2) 9px;border-radius:var(--radius-sm);font-size:var(--fs-sm);font-weight:500;white-space:nowrap}
.tag-active{color:var(--p-ink);background:var(--p-bg)}
.tag-done{color:var(--suc);background:rgba(34,197,94,.13)}
.tag-muted{color:var(--t3);background:var(--bg3)}

.br-pager{display:flex;align-items:center;justify-content:center;gap:var(--sp-4);margin:var(--sp-4) 0}
.br-pg-info{font-size:var(--fs-base);color:var(--t2)}
.br-foot{margin-top:var(--sp-4);font-size:var(--fs-xs);color:var(--t3);text-align:center}
</style>
