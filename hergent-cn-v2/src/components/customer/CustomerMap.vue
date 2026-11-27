<template>
  <div class="cmap">
    <!-- 顶部：当前位置 + 三个计数 + 批量定位。地图没配 key 时这几块照样有用
         （能看清「多少家有地址、多少家还没定位」），不至于整页一片空白。 -->
    <div class="cmap-bar">
      <div class="cmap-stat">
        <span class="cmap-k">当前筛选</span>
        <b>{{ S.matched ?? '—' }}</b> 家
        <span class="cmap-dot">·</span>
        <span class="cmap-k">已定位</span><b>{{ S.located ?? '—' }}</b>
        <span class="cmap-k">待定位</span><b :class="{ warn: (S.need_geo || 0) > 0 }">{{ S.need_geo ?? '—' }}</b>
        <span class="cmap-k">无地址</span><b>{{ S.no_addr ?? '—' }}</b>
        <span v-if="S.stale" class="cmap-k cmap-stale" title="地址改过、坐标还是旧的 —— 重跑一次定位即可">
          （{{ S.stale }} 家地址已变，坐标待更新）
        </span>
      </div>
      <div class="cmap-ops">
        <button v-if="cfg.enabled" class="btn btn-ghost btn-sm" :disabled="!S.need_geo || busy" @click="geocodeAll">
          {{ busy ? `定位中 ${geoDone}/${geoTotal}…` : `批量定位${S.need_geo ? '（' + S.need_geo + ' 家）' : ''}` }}
        </button>
        <button class="btn btn-ghost btn-sm" :disabled="busy" @click="reload">刷新</button>
      </div>
    </div>

    <!-- ① 没配 key：给**可执行的**申请指引，而不是只说"未配置" -->
    <div v-if="!cfg.enabled" class="cmap-guide">
      <div class="cmap-guide-hd">
        <Icon name="map-pin" :size="18" />
        <b>地图需要一把腾讯位置服务的 key（免费）</b>
      </div>
      <p class="cmap-guide-p">
        底图只允许用国内合规服务（腾讯 / 高德 / 百度 / 天地图），本项目选腾讯。key 由管理员配在服务端，
        不会写进网页源码。
      </p>
      <ol class="cmap-guide-ol">
        <li>打开 <b>lbs.qq.com</b> → 控制台 → 应用管理 → 创建应用</li>
        <li>在应用下「添加 key」，勾选 <b>WebServiceAPI</b> 与 <b>JavaScript API GL</b></li>
        <li>把这个 key 发给管理员，配到服务端环境变量 <code>TMAP_KEY</code>（或系统配置 <code>tmap_key</code>）</li>
      </ol>
      <!-- 没 key 也先把「地址底数」摊开：407 家连地址都没填，这些永远打不了点，
           比"地图一片空白"有用得多（补地址这件事跟有没有 key 无关）。 -->
      <p class="cmap-coverage">
        当前筛选 <b>{{ S.matched ?? '—' }}</b> 家里，<b>{{ S.need_geo ?? 0 }}</b> 家有地址可以定位；
        <b :class="{ warn: (S.no_addr || 0) > 0 }">{{ S.no_addr ?? 0 }}</b> 家连地址都没填
        —— 这些打不了点，先在档案里补上地址。
      </p>
      <div class="cmap-guide-ft">
        <span class="cmap-hint">配好后点右边重试即可，不用重启页面。</span>
        <button class="btn btn-ghost btn-sm" :disabled="busy" @click="loadConfig(true)">我已配好，重新检查</button>
      </div>
    </div>

    <!-- ② 配了 key：整块地图 + 选中客户的浮动卡 -->
    <div v-show="cfg.enabled" class="cmap-wrap">
      <div ref="el" class="cmap-canvas" role="img" aria-label="客户分布地图"></div>
      <div v-if="mapErr" class="cmap-err">{{ mapErr }}</div>

      <div v-if="sel" class="cmap-card">
        <div class="cmap-card-hd">
          <b>{{ sel.name }}</b>
          <button class="cmap-x" aria-label="关闭" @click="sel = null"><Icon name="close" :size="14" /></button>
        </div>
        <div class="cmap-card-row"><span class="cmap-k">片区</span>{{ sel.region || '—' }}</div>
        <div class="cmap-card-row"><span class="cmap-k">地址</span>{{ sel.address || '—' }}</div>
        <div v-if="sel.stale" class="cmap-card-warn">这家地址改过，坐标是旧的 —— 点「批量定位」重算</div>
      </div>

      <div v-if="!points.length && !loading" class="cmap-empty">
        当前筛选里没有可打点的客户（{{ S.no_addr || 0 }} 家连地址都没填）
      </div>
    </div>
  </div>
</template>

<script setup>
/* 客户分布地图（v979，阶段三 3.4 / 对标舟谱「地图显示」）
 *
 * 🔴 合规：底图只用腾讯（GCJ-02）。key 来自后端 `/api/contacts/map/config`，
 *    **不硬编码、不写进源码**（本项目为"硬编码密钥"付过代价）。
 *    对外销售前要把这里改成后端 key 代理（腾讯 `_TMapSecurityConfig`）。
 *
 * 🔴 为什么点位接口复用列表的 `_contact_where`（后端）而不是前端过滤：
 *    地图和列表必须是同一批客户。前端二次过滤 ⇒ 「列表 3 行、地图 200 个点」这种
 *    谁也不信的对照表（导出与列表已经为此统一过一次，见 contacts.py）。
 */
import { ref, computed, watch, onBeforeUnmount, nextTick } from 'vue'
import { api } from '../../api/client'
import { toast } from '../../store'
import Icon from '../Icon.vue'

const props = defineProps({
  query: { type: String, default: 'type=customer' },
})

const el = ref(null)
const cfg = ref({ enabled: false, key: '', provider: 'tencent' })
const points = ref([])
const S = ref({ matched: null, located: null, need_geo: null, no_addr: null, stale: 0 })
const loading = ref(false)
const busy = ref(false)
const mapErr = ref('')
const sel = ref(null)
const geoDone = ref(0)
const geoTotal = ref(0)

let map = null
let markers = null
let sdkPromise = null

/* 襄阳（客户全在本地）—— 没有任何已定位客户时的初始视野 */
const HOME = { lat: 32.009, lng: 112.122 }

/* ── 1. 读配置 ───────────────────────────────────────────── */
async function loadConfig(showToast) {
  try {
    const d = await api('/api/contacts/map/config')
    cfg.value = { enabled: !!d.enabled, key: d.key || '', provider: d.provider || 'tencent' }
    if (cfg.value.enabled) {
      await nextTick()
      ensureSdk().then(renderMap).catch(e => { mapErr.value = '地图加载失败：' + (e.message || e) })
    }
    if (showToast) toast(cfg.value.enabled ? '地图已可用' : '还没读到 key，检查配置后再试', cfg.value.enabled ? 'ok' : 'warn')
  } catch (e) {
    cfg.value = { enabled: false, key: '' }
    if (showToast) toast(e.message || '读地图配置失败', 'err')
  }
}

/* ── 2. 拉点位 ───────────────────────────────────────────── */
async function reload() {
  loading.value = true
  try {
    const q = (props.query || 'type=customer').replace(/^\?/, '')
    const d = await api('/api/contacts/map/points?' + q)
    points.value = d.points || []
    S.value = d.stats || {}
    sel.value = null
    if (cfg.value.enabled) renderMap()
  } catch (e) {
    toast(e.message || '加载点位失败', 'err')
  } finally {
    loading.value = false
  }
}

/* ── 3. 腾讯 GL JS（动态注入，key 从后端拿） ─────────────── */
function ensureSdk() {
  if (window.TMap) return Promise.resolve()
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://map.qq.com/api/gljs?v=1.exp&key=' + encodeURIComponent(cfg.value.key)
    s.async = true
    s.onload = () => (window.TMap ? resolve() : reject(new Error('SDK 已加载但没有 TMap')))
    s.onerror = () => reject(new Error('脚本请求失败（检查网络或 key 是否绑定了当前域名）'))
    document.head.appendChild(s)
  })
  return sdkPromise
}

/* 视野：按点位外包框算中心与粗略 zoom（不依赖 SDK 的 fitBounds，
   那个在部分版本上不存在 ⇒ 用了就是"地图空白但没报错"）。 */
function _view() {
  const pts = points.value.filter(p => p.lng != null && p.lat != null)
  if (!pts.length) return { center: HOME, zoom: 11 }
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180
  for (const p of pts) {
    minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat)
    minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng)
  }
  const center = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }
  const span = Math.max(maxLat - minLat, maxLng - minLng)
  // 跨度 → 层级：0.005°≈1km 用 15；0.05°≈5km 用 12；0.2°≈20km 用 10
  const zoom = span < 0.01 ? 15 : span < 0.03 ? 14 : span < 0.08 ? 12 : span < 0.2 ? 11 : 10
  return { center, zoom }
}

/* 标记图：用**运行时读到的品牌色**拼 SVG，不在源码里写死色值
   （设计令牌护栏禁裸 hex；写死一次，下次改品牌色这张图就掉队了）。 */
function _pin() {
  const cs = getComputedStyle(document.documentElement)
  const fill = (cs.getPropertyValue('--p') || '').trim()
  const dot = (cs.getPropertyValue('--bg') || '').trim()
  return 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="32" viewBox="0 0 24 32">' +
    '<path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20c0-6.6-5.4-12-12-12z" fill="' + fill + '"/>' +
    '<circle cx="12" cy="12" r="4.5" fill="' + dot + '"/></svg>')
}

function renderMap() {
  if (!cfg.value.enabled || !window.TMap || !el.value) return
  mapErr.value = ''
  const TMap = window.TMap
  const v = _view()
  if (!map) {
    map = new TMap.Map(el.value, {
      center: new TMap.LatLng(v.center.lat, v.center.lng),
      zoom: v.zoom,
      pitch: 0,
      viewMode: '2D',
    })
  } else {
    map.setCenter(new TMap.LatLng(v.center.lat, v.center.lng))
    map.setZoom(v.zoom)
  }
  if (markers) { markers.setMap(null); markers = null }
  const geoms = points.value.map(p => ({
    id: String(p.id),
    styleId: 'default',
    position: new TMap.LatLng(p.lat, p.lng),
  }))
  if (!geoms.length) return
  markers = new TMap.MultiMarker({
    map,
    styles: { default: new TMap.MarkerStyle({ width: 24, height: 32, anchor: { x: 12, y: 32 }, src: _pin() }) },
    geometries: geoms,
  })
  markers.on('click', (evt) => {
    const id = Number(evt && evt.geometry && evt.geometry.id)
    sel.value = points.value.find(p => p.id === id) || null
  })
}

/* ── 4. 批量定位（分批循环，每批 ≤20 条） ─────────────────── */
async function geocodeAll() {
  if (busy.value) return
  busy.value = true
  geoDone.value = 0
  geoTotal.value = S.value.need_geo || 0
  const q = (props.query || 'type=customer').replace(/^\?/, '')
  let guard = 0
  try {
    while (guard++ < 40) {
      const d = await api('/api/contacts/map/geocode?' + q, {
        method: 'POST', body: { limit: 20 },
      })
      if (d.key_missing) { toast(d.message || '没配地图 key', 'warn'); break }
      geoDone.value += (d.ok_n || 0)
      if (!d.remain) {
        const failN = d.failed_n || 0
        toast(failN ? `定位完成：成功 ${geoDone.value} 家，失败 ${failN} 家（地址太模糊）`
                    : `定位完成：成功 ${geoDone.value} 家`, failN ? 'warn' : 'ok')
        break
      }
    }
  } catch (e) {
    toast(e.message || '批量定位失败', 'err')
  } finally {
    busy.value = false
    await reload()
  }
}

watch(() => props.query, reload, { immediate: false })

onBeforeUnmount(() => {
  try { if (markers) markers.setMap(null) } catch (e) { /* 卸载时抛错无意义 */ }
  markers = null
  map = null
})

loadConfig(false)
reload()
</script>

<style scoped>
.cmap{display:flex;flex-direction:column;gap:var(--sp-3)}
.cmap-bar{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-3);flex-wrap:wrap;
  padding:var(--sp-2) var(--sp-3);background:var(--bg2);border-radius:var(--radius-md)}
.cmap-stat{font-size:var(--fs-sm);color:var(--t2);display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.cmap-stat b{color:var(--t1);font-variant-numeric:tabular-nums}
.cmap-stat b.warn{color:var(--warn-ink)}
.cmap-k{color:var(--t3)}
.cmap-dot{color:var(--t3)}
.cmap-stale{color:var(--warn-ink)}
.cmap-ops{display:flex;gap:var(--sp-h6)}

.cmap-guide{padding:var(--sp-5);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg)}
.cmap-guide-hd{display:flex;align-items:center;gap:var(--sp-h6);color:var(--t1);margin-bottom:var(--sp-2)}
.cmap-guide-p{margin:0 0 var(--sp-2);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-body)}
.cmap-guide-ol{margin:0;padding-left:var(--sp-5);color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.cmap-guide-ol b{color:var(--t1)}
.cmap-guide-ft{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-3);margin-top:var(--sp-3);flex-wrap:wrap}
.cmap-hint{font-size:var(--fs-sm);color:var(--t3)}
.cmap-coverage{margin:var(--sp-3) 0 0;padding-top:var(--sp-3);border-top:1px dashed var(--border-subtle);
  color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.cmap-coverage b{color:var(--t1)}
.cmap-coverage b.warn{color:var(--warn-ink)}

.cmap-wrap{position:relative;height:min(66vh,620px);min-height:420px;border:1px solid var(--border);
  border-radius:var(--radius-md);overflow:hidden;background:var(--bg2)}
.cmap-canvas{width:100%;height:100%}
.cmap-err{position:absolute;inset:auto var(--sp-3) var(--sp-3);padding:var(--sp-2) var(--sp-3);
  background:var(--bg);border:1px solid var(--warn-txt);border-radius:var(--radius-sm);
  color:var(--warn-ink);font-size:var(--fs-sm)}
.cmap-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  color:var(--t3);font-size:var(--fs-sm);background:var(--bg)}

.cmap-card{position:absolute;top:var(--sp-3);left:var(--sp-3);width:280px;padding:var(--sp-3);
  background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-md);box-shadow:var(--shadow-md)}
.cmap-card-hd{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-h6);margin-bottom:var(--sp-2)}
.cmap-card-hd b{color:var(--t1);font-size:var(--fs-md)}
.cmap-x{background:none;border:0;color:var(--t3);cursor:pointer;padding:var(--sp-h2);line-height:var(--lh-none);border-radius:var(--radius-sm)}
.cmap-x:hover{color:var(--t1);background:var(--bg2)}
.cmap-card-row{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-relaxed)}
.cmap-card-row .cmap-k{margin-right:var(--sp-h4)}
.cmap-card-warn{margin-top:var(--sp-2);font-size:var(--fs-sm);color:var(--warn-ink)}
</style>
