<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>单位档案</h1>
        <span class="page-sub">全站商品用到的<b>计量单位</b>与换算关系一览，数据摊自商品主档。<b>换算</b>要改请点商品名进商品档案的「包装单位」；<b>单位名候选</b>点右上角「管理单位」。</span>
      </div>
      <div class="ua-actions">
        <span class="ua-stat" v-if="!loading"><b>{{ rows.length }}</b>&nbsp;个单位</span>
        <button class="btn btn-primary btn-sm" @click="dictOpen = true">管理单位</button>
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load">刷新</button>
      </div>
    </div>

    <!-- 这一屏是两手分工，改文案前先看 UnitDictModal.vue 头部的三条口径：
         ① 本页 = 商品主档的**聚合视图**（谁在用、换算多少），只读；
         ② 「管理单位」弹窗 = **单位名字典**（可选哪些名字），可增删改停；
         ③ 换算（1 件 = 24 瓶）只在商品档案里，两边都不改它 —— 否则开单换算会分叉。 -->
    <div class="card ua-why">
      <b>这一页和「管理单位」各管什么</b>
      <span>
        这一页把每个商品的「小 / 中 / 大」单位和换算比摊开，用来看「谁在用、1 件等于几个」——它只读，
        因为它照的不是另一张表，而是商品主档本身。<br>
        「管理单位」管的是<b>可选哪些单位名</b>（件 / 箱 / 条 / 袋）：新增、改名、停用都在那里，
        商品档案填单位时就从这份名单里挑，免得同一个「件」被录成「件装」「PCS」。<br>
        换算仍然只在商品档案的「包装单位」里改 —— 那是全站唯一的权威，两处都改必然对不上。
      </span>
    </div>

    <div class="card ua-panel">
      <div class="ua-filters">
        <div class="ua-search">
          <svg class="ua-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <input v-model="keyword" class="input ua-kw" aria-label="搜索单位" placeholder="单位名 / 换算比，如 箱、件、12">
        </div>
        <select v-model="tier" class="input" aria-label="单位层级筛选">
          <option value="">全部层级</option>
          <option value="small">小单位</option>
          <option value="medium">中单位</option>
          <option value="large">大单位（件/箱）</option>
        </select>
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="!rows.length" class="ua-empty">没有匹配的单位。清掉筛选再试，或先到商品档案补单位。</div>
      <div v-else class="table-wrap">
        <table class="tbl">
          <thead><tr>
            <th>单位</th><th>层级</th><th class="num">换算比（折小单位）</th><th class="num">引用商品数</th><th>示例商品</th>
          </tr></thead>
          <tbody>
            <tr v-for="r in filteredRows" :key="r.tier + '|' + r.name">
              <td class="ua-name">{{ r.name }}</td>
              <td><span class="ua-tier" :class="'ua-tier-' + r.tier">{{ tierLabel(r.tier) }}</span></td>
              <td class="num">{{ r.ratioText }}</td>
              <td class="num">{{ r.count }}</td>
              <td class="ua-sample">
                <button v-if="r.sampleId" class="ua-link" @click="goProduct()">{{ r.sampleName }}</button>
                <span v-else>—</span>
                <span v-if="r.more > 0" class="ua-more">等 {{ r.count }} 个</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="ua-foot" v-if="filteredRows.length !== rows.length">显示 {{ filteredRows.length }} / {{ rows.length }} 个单位</div>
    </div>

    <!-- 弹窗改完字典后刷新本页聚合（不改商品主档，但用户可能在别处同时改了商品） -->
    <UnitDictModal :show="dictOpen" @close="dictOpen = false" @changed="load" />
  </div>
</template>

<script setup>
/* S1.2（阶段四·档案管理弹窗缺口）单位档案 —— 只读聚合入口
   ==========================================================================
   舟谱「单位档案」看着像个能增删改的字典，但我们的换算权威是 products 主档列
   （large_unit/large_ratio/medium_unit/medium_ratio）；unit_conversions / unit_archive
   是 0 行空表（data.py 注释明写"不得反向写入，第二份拷贝必然漂移"）。
   ⇒ 这里不新建单位表、不做增删改，只把主档里已有的单位摊开聚合，供查/对账。
   与「商品档案 › 中单位/大包装」两列同源口径，不产生第二份事实。 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api/client'
import { toast } from '../store'
import Skeleton from '../components/Skeleton.vue'
import UnitDictModal from '../components/dict/UnitDictModal.vue'

const router = useRouter()
const loading = ref(false)
const keyword = ref('')
const tier = ref('')
const products = ref([])
const dictOpen = ref(false)

/* 从商品主档摊开三档单位。同一单位名可能出现在多个层级/多个换算比（如「件」既是某商品
   的小单位、又是另一商品的大单位名）⇒ 按「层级 + 单位名 + 换算比」聚合，计数为引用商品数。 */
const rows = computed(() => {
  const bucket = new Map()
  for (const p of products.value) {
    addUnit(bucket, 'small', p.unit, 1, p)
    if (p.medium_unit) addUnit(bucket, 'medium', p.medium_unit, Number(p.medium_ratio) || 0, p)
    if (p.large_unit) addUnit(bucket, 'large', p.large_unit, Number(p.large_ratio) || 0, p)
  }
  const out = [...bucket.values()].map(b => ({
    ...b,
    ratioText: b.ratio > 0 ? String(b.ratio) : '—',
  }))
  return out.sort((a, b) => a.tier.localeCompare(b.tier) || b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
})

function addUnit (bucket, layer, name, ratio, product) {
  const n = String(name || '').trim()
  if (!n) return
  const key = layer + '|' + n + '|' + ratio
  let b = bucket.get(key)
  if (!b) {
    b = { tier: layer, name: n, ratio, count: 0, sampleId: 0, sampleName: '' }
    bucket.set(key, b)
  }
  b.count++
  if (!b.sampleId) { b.sampleId = product.id; b.sampleName = product.name || ('#' + product.id) }
}

const filteredRows = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return rows.value.filter(r => {
    if (tier.value && r.tier !== tier.value) return false
    if (!q) return true
    return r.name.toLowerCase().includes(q) || r.ratioText.includes(q) || r.sampleName.toLowerCase().includes(q)
  })
})

function tierLabel (t) { return { small: '小单位', medium: '中单位', large: '大单位' }[t] || t }

function goProduct () {
  // 到商品档案去维护单位。商品档案不认 focus 参数（不为这个只读入口扩它的 query 契约），
  // 故只做纯跳转，不假装能定位到具体那一行 —— 诚实优于半吊子的假定位。
  router.push('/archive/products')
}

async function load () {
  loading.value = true
  try {
    // 与商品档案 refreshProductIndex 同口径：全量含停用，一次拉够（千行级可接受）
    const d = await api('/api/products?include_inactive=1&limit=5000')
    products.value = Array.isArray(d.items) ? d.items : []
  } catch (e) {
    toast(e.message || '加载单位失败', 'err')
    products.value = []
  } finally { loading.value = false }
}

onMounted(load)
</script>

<style scoped>
.ua-actions{display:flex;align-items:center;gap:var(--sp-3)}
.ua-stat{color:var(--t2);font-size:var(--fs-sm)}
.ua-why{display:flex;flex-direction:column;gap:var(--sp-1);margin-bottom:var(--sp-4);padding:var(--sp-3) var(--sp-4)}
.ua-why b{color:var(--t1);font-size:var(--fs-md)}
.ua-why span{color:var(--t2);font-size:var(--fs-sm);line-height:var(--lh-relaxed)}
.ua-panel{padding:var(--sp-4)}
.ua-filters{display:flex;gap:var(--sp-3);align-items:center;margin-bottom:var(--sp-4);flex-wrap:wrap}
.ua-search{position:relative;flex:1 1 280px;min-width:200px}
.ua-search-ico{position:absolute;left:var(--sp-3);top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--t3)}
.ua-kw{width:100%;padding-left:var(--sp-8)}
.ua-name{font-weight:600;color:var(--t1)}
.ua-tier{display:inline-block;padding:var(--sp-1) var(--sp-2);border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.ua-tier-small{background:rgba(var(--p-rgb),.12);color:var(--p-ink)}
.ua-tier-medium{background:rgba(var(--war-rgb),.14);color:var(--war)}
.ua-tier-large{background:rgba(var(--ok-rgb),.14);color:var(--ok)}
.ua-sample{color:var(--t2);font-size:var(--fs-sm)}
.ua-link{border:none;background:none;padding:0;font-family:inherit;font-size:var(--fs-sm);color:var(--p-ink);cursor:pointer;text-decoration:underline;text-underline-offset:var(--sp-1)}
.ua-link:hover{text-decoration:none}
.ua-more{margin-left:var(--sp-2);color:var(--t3)}
.ua-empty{padding:var(--sp-8) 0;text-align:center;color:var(--t3);font-size:var(--fs-sm)}
.ua-foot{margin-top:var(--sp-3);color:var(--t3);font-size:var(--fs-sm)}
</style>
