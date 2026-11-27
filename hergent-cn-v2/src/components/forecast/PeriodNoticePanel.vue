<template>
  <!-- v931（2026-11-16）：本期须知面板。
       🔴 为什么是「按钮 + 居中面板」而不是小程序那样一条常驻横幅：
          桌面端主工具栏横向只剩 48px、表格工具行在 1440 已经是两行 —— 一条通栏横幅
          要吃掉 26~38px 高（实测 37 行 → 35 行），而这页的核心用途就是"一屏多看行"。
          按钮落点选在表格工具行（实测插入后 1600/1440 都不折行，零代价）。
       🔴 骨架沿用全站唯一的 `.col-set-*`（与「列设置」同一套皮肤），不新造弹窗形态。
       🔴 面板**只读**：没有「保存」，只有「关闭」。所有判定（可报/不可报、下单日、
          下次可报日）由后端 `period_brands()` 算好，前端一个字都不推 ——
          星期运算在本项目是踩过坑的地方（2 天/期 与 7 天/周 互质，凭直觉必错）。

       ── v949（2026-11-17）：加「哪几家门店没报单」+ 去冗余 + 压到一屏 ─────────────
       用户：「把具体有哪几家门店没报单加上，设计一下看放在哪个位置，另外把一些冗余的
       文案去掉，最好一屏显示所有信息」。

       🔴 删掉的东西（都是"同一件事说两遍"）：
         ① 「本期需报品牌」整块 chips —— 它把品牌名又列了一遍，只比下表多一个商品数；
            现在商品数并进表格品牌列（灰小字），**一块信息只出现一次**。
         ② 「按品牌报单日判定」「到货日按各品牌在『目标与返利』里配的…本面板不自己推日期」
            —— 实现细节，业务人不看；要解释的地方已经挂在到货日的 `title` 悬浮上。
         ③ 页脚「可报状态与小程序填报页同一数据源…」—— 同上，页脚只留关闭按钮。
         实测这三处共 200px 高、占面板三分之一。

       🔴 未报门店放**第二块**（报单进度里），不是页底：
         面板红点的第二条判据就是"还有门店一家都没报"，也就是说用户点开这个面板，
         十次有八次是为了「谁没报、我去催」。把它排在品牌表下面等于让最该行动的
         信息去承担滚动。位置选择：把「还差 N 家没报」这个**数字就地展开成名单**，
         不新开一节（新开一节就要再加一个标题、一段留白）。
       🔴 全报齐时不留空名单，改成一句绿字 —— 空着会让人以为"名单加载失败"。 -->
  <Teleport to="body">
    <div v-if="open" class="col-set-overlay" @click="$emit('close')"></div>
    <div v-if="open" class="col-set-modal notice-modal" role="dialog" aria-modal="true" aria-label="本期须知" @click.stop>
      <div class="col-set-hd">
        <span class="col-set-title">本期须知</span>
        <button class="col-set-x" title="关闭（Esc）" @click="$emit('close')"><Icon name="close"/></button>
      </div>

      <div class="col-set-bd">
        <!-- ① 期次与三个日期 -->
        <div class="pn-sec">
          <div class="pn-period">
            <b class="pn-period-n">{{ (period && period.name) || '未选择期次' }}</b>
            <span class="pn-tag" :class="{ 'is-off': periodClosed }">{{ statusText }}</span>
          </div>
          <div v-if="dates.length" class="pn-dates">
            <div v-for="d in dates" :key="d.label" class="pn-date" :class="{ 'is-key': d.key, 'is-today': d.today }">
              <span class="pn-date-l">{{ d.label }}</span>
              <b class="pn-date-v">{{ d.text }}</b>
              <span v-if="d.today" class="pn-date-now">今天</span>
            </div>
          </div>
        </div>

        <!-- ② 报单进度 + 没报的门店名单（催人区，放最前：点开这个面板八成就是为了这个） -->
        <div class="pn-sec">
          <div class="pn-h">
            报单进度
            <span v-if="progress.total" class="pn-h-m">{{ progress.done }} / {{ progress.total }} 家已报</span>
          </div>
          <template v-if="progress.total">
            <div class="pn-prog">
              <div class="progress pn-bar"><i :style="{ width: pct + '%' }"></i></div>
            </div>
            <!-- 名单：一个名字一枚胶囊，2~4 字一行能排 6~7 个，21 家全没报也只占 4 行 -->
            <div v-if="unreported.length" class="pn-miss">
              <span class="pn-miss-h">还没报 <b>{{ unreported.length }}</b> 家</span>
              <span v-for="n in unreported" :key="n" class="pn-nm">{{ n }}</span>
            </div>
            <div v-else class="pn-allok">全部 {{ progress.total }} 家门店都已报单</div>
          </template>
          <div v-else class="pn-empty">还没有门店报单记录。</div>
        </div>

        <!-- ③ 品牌与下单日（商品数并进品牌列，不再单独一块 chips） -->
        <div class="pn-sec">
          <div class="pn-h">
            品牌与下单日
            <span class="pn-h-m">{{ brands.length }} 个品牌 · {{ totalProducts }} 个商品</span>
          </div>
          <div v-if="loading" class="pn-empty">读取中…</div>
          <div v-else-if="!brands.length" class="pn-empty">本期预报清单里还没有商品，先导入商品再报单。</div>
          <table v-else class="pn-tbl">
            <thead>
              <tr><th class="pn-c-b">品牌</th><th class="pn-c-d">下单日</th><th class="pn-c-a">到货日</th><th class="pn-c-s">本期状态</th></tr>
            </thead>
            <tbody>
              <tr v-for="b in brands" :key="b.name">
                <td class="pn-td-b">
                  {{ b.name }}<span class="pn-td-n">{{ b.n }}</span>
                </td>
                <td class="pn-td-d">{{ b.weekdays || '不限（每天可报）' }}</td>
                <td class="pn-td-a" :class="{ 'is-fb': b.arrivalSource === 'period', 'is-none': b.arrivalSource === 'none' }"
                    :title="arrivalTip(b)">{{ arrivalOf(b) }}</td>
                <td class="pn-td-s">
                  <span v-if="b.orderable" class="pn-ok">可报</span>
                  <span v-else class="pn-no">本期不可报<template v-if="b.next">，下次 {{ b.next }}</template></span>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="err" class="pn-warn">{{ err }}（品牌可报状态取不到，按「都能报」显示）</div>
        </div>
      </div>

      <div class="col-set-ft">
        <div class="cs-ft-r">
          <button class="cs-btn" @click="$emit('close')">关闭</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, watch, onBeforeUnmount } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  period: { type: Object, default: null },
  brands: { type: Array, default: () => [] },
  progress: { type: Object, default: () => ({ done: 0, total: 0, left: 0 }) },
  /* v949：还没报单的门店名 —— 由页面按「客户列名册 − 已报门店」算好传入。
     🔴 名单口径必须与 `progress` 的分子分母**同源**（都来自 `cross.units` 与
        `reportedStores`），否则会出现「说还差 3 家，名单只列 2 家」。 */
  unreported: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  err: { type: String, default: '' },
})
const emit = defineEmits(['close'])

/* 「今天」只在打开面板这一刻取一次 —— 面板是短生命周期浮层，跨零点还开着是极端情况，
   而每次重算 Date 会让 computed 抖动（它依赖时间但不订阅时间）。 */
function pad2 (n) { return String(n).padStart(2, '0') }
const TODAY = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
})()

/* 🔴 不显示期次三个日期的星期。本项目纪律：星期只允许有一处实现（后端）。
   这里再算一遍 Date.getDay() 就是第二份口径 —— 期次的 order_end 星期后端已在
   brand-window 里下发（`weekday_cn`），而 order_start / arrival 没有，所以干脆都不显示，
   改标「今天」，把"紧迫感"这件事表达清楚就够了。 */
function fmtDay (s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${Number(m[2])}月${Number(m[3])}日` : (s || '—')
}

const statusText = computed(() => {
  const s = String((props.period && props.period.status) || 'open')
  if (s === 'open') return '进行中'
  if (s === 'closed') return '已关闭'
  if (s === 'archived') return '已归档'
  return s
})
const periodClosed = computed(() => {
  const s = String((props.period && props.period.status) || 'open')
  return s !== 'open'
})

const dates = computed(() => {
  const p = props.period || {}
  const out = []
  if (p.order_start) out.push({ label: '开始报单', v: p.order_start })
  if (p.order_end) out.push({ label: '报单截止', v: p.order_end, key: true })
  if (p.arrival_date) out.push({ label: '到货', v: p.arrival_date })
  return out.map(d => ({ ...d, text: fmtDay(d.v), today: d.v === TODAY }))
})

const totalProducts = computed(() => props.brands.reduce((s, b) => s + (Number(b.n) || 0), 0))
/* 到货日（用户 2026-11-16 追加「在下单日后面，本期状态前面，跟一个到货日」；
   同日再追加：「不同品牌到货日不一样，在侧边栏『目标与返利』模块新增品牌目标时
   有设置到货日，请在那个里面取数」）。
   🔴 品牌级，不是期次级：`brand_arrivals` 由后端按「该品牌本期报单日 + 该品牌提前天数」
      算好 —— 与「目标与返利 → 新增品牌目标」表单里那两个框**同一个算式**。
      前端一个日期都不算（星期运算全仓只准一处实现：`arrival_schedule.compute_order_dates`）。
   三态：
     · `rule`   → 该品牌自己的到货日；
     · `none`   → 该品牌本期没有报单日（报不了单）⇒ 这一批没有它的货；
     · `period` → 品牌在目标里没有对应规则（商品档案叫「蒙牛低温」、目标里叫
                  「蒙牛酸奶」这类名字对不上），退回期次到货日，**淡色 + 悬浮提示**，
                  不冒充品牌日期。 */
const arrivalText = computed(() => {
  const v = (props.period && props.period.arrival_date) || ''
  return v ? fmtDay(v) : '未设置'
})
function arrivalOf (b) {
  const src = (b && b.arrivalSource) || ''
  if (src === 'none') return '本期不到货'
  const v = (b && b.arrival) || ''
  if (v) return fmtDay(v)
  return arrivalText.value
}
function arrivalTip (b) {
  const src = (b && b.arrivalSource) || ''
  if (src === 'rule') {
    const lead = Number(b && b.arrivalLead) || 0
    return '按「目标与返利 → 品牌目标」里配的报单节奏推算：报单日 + ' + lead + ' 天到货'
  }
  if (src === 'none') return '该品牌本期没有报单日，这一批没有它的货'
  if (src === 'period') return '该品牌在「目标与返利」里没有对应规则，按本期次的到货日显示'
  return '本期次的预计到货日'
}
const pct = computed(() => {
  const t = Number(props.progress.total) || 0
  if (!t) return 0
  return Math.max(0, Math.min(100, Math.round((Number(props.progress.done) || 0) * 100 / t)))
})

function onKey (e) {
  if (e.key === 'Escape') { e.stopPropagation(); emit('close') }
}
watch(() => props.open, (v) => {
  if (v) window.addEventListener('keydown', onKey)
  else window.removeEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<style scoped>
/* 宽一点：这张表有三列且「本期不可报，下次 11月18日」这串不能折行。
   680 与「列设置」同宽时那列会被挤成三行。 */
.notice-modal { width: min(760px, calc(100vw - 32px)) }
/* v949：页脚现在只剩「关闭」一个按钮，而全局 `.col-set-ft` 是 space-between ——
   唯一子项会被推到**左边**（原来有左边那行说明文字撑着）。这里显式右对齐。 */
.notice-modal .col-set-ft { justify-content: flex-end }

.pn-sec { padding: var(--sp-3) 0; border-bottom: 1px solid var(--border-subtle) }
.pn-sec:first-child { padding-top: 0 }
.pn-sec:last-child { border-bottom: 0; padding-bottom: 0 }

.pn-period { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-3) }
.pn-period-n { font-size: var(--fs-lg); font-weight: 600; color: var(--t1) }
.pn-tag { font-size: var(--fs-sm); padding: 1px var(--sp-2); border-radius: var(--radius-pill);
  background: var(--p-bg); color: var(--p-ink); border: 1px solid var(--p-border) }
.pn-tag.is-off { background: var(--bg2); color: var(--t2); border-color: var(--border-subtle) }

.pn-dates { display: flex; gap: var(--sp-2); flex-wrap: wrap }
.pn-date { flex: 1 1 0; min-width: 132px; display: flex; align-items: baseline; gap: var(--sp-h6);
  padding: var(--sp-2) var(--sp-3); background: var(--bg2); border: 1px solid transparent;
  border-radius: var(--radius-sm) }
.pn-date-l { font-size: var(--fs-sm); color: var(--t3); white-space: nowrap }
.pn-date-v { font-size: var(--fs-md); font-weight: 600; color: var(--t1); font-variant-numeric: tabular-nums }
.pn-date.is-key { background: var(--p-bg); border-color: var(--p-border) }
.pn-date.is-key .pn-date-v { color: var(--p-ink) }
.pn-date-now { font-size: var(--fs-xs); color: #fff; background: var(--p-solid);
  padding: 0 5px; border-radius: var(--radius-2xs); line-height: var(--lh-none) }

.pn-h { display: flex; align-items: baseline; gap: var(--sp-2); font-size: var(--fs-base);
  font-weight: 600; color: var(--t1); margin-bottom: var(--sp-2) }
.pn-h-m { margin-left: auto; font-size: var(--fs-sm); font-weight: 400; color: var(--t3) }

/* 表格：品牌列带商品数（原来单独一块 chips，v949 并进来） */
.pn-tbl { width: 100%; border-collapse: collapse; font-size: var(--fs-base) }
.pn-tbl th { text-align: left; font-weight: 500; font-size: var(--fs-sm); color: var(--t3);
  padding: var(--sp-h6) var(--sp-2); border-bottom: 1px solid var(--border-subtle); white-space: nowrap }
.pn-tbl td { padding: var(--sp-h6) var(--sp-2); border-bottom: 1px solid var(--border-subtle); color: var(--t1) }
.pn-tbl tr:last-child td { border-bottom: 0 }
.pn-c-b { width: 30% }
.pn-c-d { width: 24% }
.pn-c-a { width: 18% }
.pn-td-b { font-weight: 500 }
/* 商品数是"辅助"，不是主信息 —— 灰、小、贴着品牌名，不参与扫读 */
.pn-td-n { margin-left: var(--sp-h6); font-size: var(--fs-xs); font-weight: 400; color: var(--t3);
  font-variant-numeric: tabular-nums }
.pn-td-d { color: var(--t2) }
.pn-td-a { color: var(--t2); font-variant-numeric: tabular-nums; white-space: nowrap }
/* 兜底态（品牌在目标里没有对应规则）：淡一档 + 虚线下划，一眼看得出「这不是它的到货日」；
   不出「本期不到货」那种红/黄警色 —— 那是 `none` 的语义，不能混。 */
.pn-td-a.is-fb { color: var(--t3); text-decoration: underline dashed; text-underline-offset: 2px }
.pn-td-a.is-none { color: var(--warn-amber) }
.pn-td-s { white-space: nowrap }
.pn-ok { color: var(--p-ink) }
.pn-no { color: var(--warn-amber) }

.pn-empty { padding: var(--sp-2) 0; font-size: var(--fs-sm); color: var(--t3) }
.pn-warn { margin-top: var(--sp-2); font-size: var(--fs-sm); color: var(--warn-amber) }

/* 催人区：进度条 + 未报名单 */
.pn-prog { display: flex; align-items: center; gap: var(--sp-3) }
.pn-bar { flex: 1 1 auto }
.pn-miss { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-h6); margin-top: var(--sp-3) }
.pn-miss-h { font-size: var(--fs-sm); color: var(--t3); margin-right: var(--sp-h6) }
.pn-miss-h b { color: var(--warn-amber); font-variant-numeric: tabular-nums }
.pn-nm { font-size: var(--fs-sm); color: var(--warn-amber); background: var(--warn-amber-bg);
  border-radius: var(--radius-pill); padding: 1px var(--sp-2); white-space: nowrap }
.pn-allok { margin-top: var(--sp-2); font-size: var(--fs-sm); color: var(--ok-green) }
</style>
