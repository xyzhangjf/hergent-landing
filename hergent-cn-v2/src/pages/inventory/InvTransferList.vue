<template>
  <!-- v1013（阶段 2-1）：根元素与「加载 / 错误 / 空态 / 有数据」四态互斥交给共享外壳
       `PsiListShell` —— 这一段原本在采购 / 销售 / 调拨三页逐字重复，且写法已经漂移
       （采购页还在手写 `.state-empty`，本页与销售页已用 `EmptyState`）。
       筛选卡 / 页签条 / 表格卡仍是本页自己的（`.isl-*` 前缀挂在 scoped 样式上，
       壳统一改名会让 scoped 全部失效）。 -->
  <PsiListShell
    :loading="loading"
    :error="err"
    :empty="!rows.length"
    empty-icon="refresh"
    :empty-desc="hasFilter ? '当前条件下没有调拨单。' : '还没有调拨单。'"
    :empty-action-label="canWrite ? '新建' + title : ''"
    empty-action-icon="plus"
    @retry="load()"
    @empty-action="go(newTo)"
  >
    <!-- 筛选：状态 + 创建日期区间 + 商品关键字（三项均为**后端过滤**，对齐采购/销售列表）。
         ⚠️ 不放「前端 filter」：本页服务端分页，前端过滤只作用于当前页行数 ⇒ 假结果。 -->
    <template #filter>
    <div class="card isl-filter">
      <div class="psi-frow">
        <!-- v498：「状态**下拉**」删除 —— 改由筛选区下方的**状态页签**承载（共享件
             StatusTabs，与采购 / 销售两页同款）。`TO_OPTIONS` 一并移除（无引用）。 -->
        <div class="psi-f">
          <label class="psi-lb">创建起</label>
          <input type="date" v-model="f.date_from" class="input psi-date" aria-label="创建起" @change="onDateManual" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">创建止</label>
          <input type="date" v-model="f.date_to" class="input psi-date" aria-label="创建止" @change="onDateManual" />
        </div>
        <div class="psi-f psi-f-kw">
          <label class="psi-lb">商品</label>
          <input v-model.trim="f.keyword" class="input psi-kw" aria-label="商品" placeholder="商品名" @keyup.enter="load()" />
        </div>
        <!-- v496：快捷时间档（规范 §3.3）—— 与采购/销售列表同款五枚 chip；
             手动改上面两个日期框会经 onDateManual 清掉芯片高亮。 -->
        <QuickRangeChips :range="quickRange" @pick="pickRange" />
        <div class="psi-fbtns">
          <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()">
            <Icon name="search" :size="14" />查询
          </button>
          <button class="btn btn-ghost btn-sm" @click="resetFilter">重置</button>
        </div>
      </div>
    </div>
    </template>

    <!-- v498：状态页签（共享件 StatusTabs）。调拨只有 3 个状态值
         （draft / completed / cancelled；无退货 —— 老板 2026-10-11 口径），故只有三档。
         计数来自服务端 `counts`（`erp_db.transfer_order_counts`，v498 新增）。 -->
    <template #tabs>
    <StatusTabs :tabs="tabs" :model-value="f.status" @pick="pickTab">
      <!-- v510：动作组收进页签行右侧（共享件 PsiListActions），顺序 导出 → 批量操作 → 新建 → 刷新。
           v532：调拨单后端批量端点 `POST /api/psi/transfer-orders/batch` 已交付并部署
           （目前一 op：过账）⇒ showBatch 开起来，菜单项由本页 BATCH_ACTIONS 给。
           排序提示经 #status 插槽保留在左侧。 -->
      <template #actions>
        <PsiListActions
          :export-disabled="!rows.length"
          :show-batch="true"
          :batch-items="BATCH_ACTIONS"
          :batch-open="batchOpen"
          :batch-disabled="!canUpdate || busyBatch"
          :show-new="canWrite"
          :new-disabled="!canWrite"
          :new-label="'新建' + title"
          :refresh-disabled="loading"
          @export="doExport"
          @toggle-batch="toggleBatch"
          @batch-pick="pickBatch"
          @new="() => go(newTo)"
          @refresh="load">
          <template #status>
            <!-- v478：排序显式提示（列被隐藏时表头指示器消失，顺序来历变看不见的状态） -->
            <span v-if="sortKey" class="psi-selinfo psi-sortinfo">
              按<b>{{ sortLabel }}</b>{{ sortDir === 'asc' ? '升序' : '降序' }}
              <button class="isl-link" @click="clearSort">清除</button>
            </span>
          </template>
        </PsiListActions>
      </template>
    </StatusTabs>
    </template>

    <!-- v532：批量结果（逐单回报：失败必须带原因，否则用户无法据此行动）。
         失败行显示**单号**而不是裸 id —— 老板要拿着它去开那张单处理。
         样式走共享 `.psi-bres*`（psi-list.css，三页唯一出处），本页不留第二份。 -->
    <template #notice>
    <div v-if="lastBatch" class="psi-bres" :class="{ warn: lastBatch.fail_count }">
      <span class="psi-bres-sum">
        {{ lastBatch.op_label }}：成功 <b>{{ lastBatch.ok_count }}</b> 张<template v-if="lastBatch.fail_count">，
        失败 <b class="dan">{{ lastBatch.fail_count }}</b> 张</template>
      </span>
      <ul v-if="lastBatch.fails.length" class="psi-bres-list">
        <li v-for="x in lastBatch.fails" :key="x.id">{{ noOfId(x.id) }} — {{ x.reason || '未说明原因' }}</li>
      </ul>
      <button class="psi-bres-close" @click="lastBatch = null">知道了</button>
    </div>
    </template>

    <!-- v1013：`Skeleton` / 错误态 / 空态三分支已上收 `PsiListShell`（四态互斥在壳里统一），
         本页只写「有数据」这一支；空态的图标 / 文案 / 动作按钮经壳的 props 传入。 -->
    <div class="card isl-card">
      <div class="table-wrap">
        <!-- v496：挂 .psi-tbl（全局固定布局 + nowrap/ellipsis，规范 §2.1）+ colgroup
             定宽（宽度唯一权威）+ 冻结序号/单号两列，与采购/销售列表同款。
             ⚠️ 调拨**没有详情页** ⇒ 单号保持纯文本（有意差异 D6，不造死链接）。
             v532：勾选列插在序号**前面**（与采购页同序）⇒ 冻结位次整体右移一格
             （勾选 1 / 序号 2 / 单号 3），left 偏移见 LEFT_CHK / LEFT_SEQ / LEFT_FROZEN。 -->
        <table class="tbl isl-tbl psi-tbl" :class="{ 'print-one': !!printOnly }"
               :style="{ '--psi-frz-1': LEFT_CHK + 'px', '--psi-frz-2': LEFT_SEQ + 'px',
                         '--psi-frz-3': LEFT_FROZEN + 'px', '--psi-frz-4': frz2Left + 'px' }">
          <colgroup>
            <!-- v532：勾选列（批量操作逐行勾选；表头**不给全选框** —— v510 按老板口径删除） -->
            <col :style="{ width: CHK_W + 'px' }" />
            <col :style="{ width: SEQ_W + 'px' }" />
            <col v-for="c in visibleCols" :key="'cg-' + c.key" :style="{ width: c.w + 'px' }" />
            <col :style="{ width: OP_W + 'px' }" />
          </colgroup>
          <thead>
            <tr>
              <!-- v671：勾选列表头放**全选三态框**（v532 曾按 v510 口径留空，本轮恢复）。
                   范围 = 当前页，部分选中显示半选。留这一格也是为了与表体列数对齐（table-layout:fixed）。 -->
              <th class="psi-chk psi-frz psi-frz-1">
                <SelectAllCheckbox :checked="pageAllOn" :indeterminate="pageSomeOn"
                                   :disabled="!rows.length" :count="rows.length" unit="张"
                                   @toggle="toggleSelectPage" />
              </th>
              <!-- 齿轮长在序号列表头格子里（与采购/销售列表同一处）。
                   v532：序号列让位给勾选列 ⇒ 冻结位置改 2（psi-frz-2）。 -->
              <th class="seq-th col-gear-th psi-frz psi-frz-2"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th>
              <!-- v478：可排序列 = `SORTABLE`（除「备注」外全可点）。点击三态循环（降 → 升 → 取消），
                   由 `onSort()` 重新拉数据（**服务端排序**，非前端对当前页重排 —— 本页服务端分页，
                   对当前页重排"看着排好了"、一翻页就散架）。
                   指示器：未排 `sort`（中性）→ 升 `arrow-up` → 降 `arrow-down`。
                   v532：单号列冻结位置改 3（psi-frz-3，紧贴序号列右侧）。 -->
              <th v-for="c in visibleCols" :key="c.key"
                  :class="[{ num: c.num, 'isl-sh': canSort(c) }, frzCls(c)]"
                  :aria-sort="ariaSortOf(c)"
                  :title="canSort(c) ? '点击排序：降序 → 升序 → 取消' : null"
                  @click="onSort(c)">
                {{ c.label }}<span v-if="canSort(c)" class="isl-sort-ind"><Icon :name="sortInd(c.key)" :size="14" /></span>
              </th>
              <th class="isl-op-hd"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="r.id"
                :class="{ 'print-target': printOnly === r.id, 'psi-on': selected.includes(r.id) }"
                class="isl-row">
              <!-- v532：行勾选列（批量操作逐行勾选，样式走共享 .psi-chk）。 -->
              <td class="psi-chk psi-frz psi-frz-1">
                <label class="cb-hit"><input type="checkbox" :value="r.id" v-model="selected" /></label>
              </td>
              <!-- 序号 = 服务端分页 ⇒ 必须 `offset + i + 1`。
                   v532：冻结位置改 2。 -->
              <td class="seq-cell psi-frz psi-frz-2"><span class="seq-num">{{ offset + i + 1 }}</span></td>
              <td v-for="c in visibleCols" :key="c.key"
                  :class="[{ num: c.num }, frzCls(c)]">
                <template v-if="c.key === 'order_no'">
                  <!-- v996（P2）：点单号进调拨详情（独立路由 `transfer/detail/:id`）。
                       🔴 只让单号可点、**不做整行点击**：本列表有勾选框 + 批量过账，
                          整行点击会把"我想勾选这一行"变成"跳到详情页去了"。 -->
                  <a class="isl-no isl-no-link" role="button" tabindex="0"
                     :title="'查看调拨单 ' + (r.order_no || ('#' + r.id)) + ' 的详情'"
                     @click.stop="goDetail(r)" @keydown.enter.prevent="goDetail(r)">{{ r.order_no || ('#' + r.id) }}</a>
                  <!-- v997（P2）行级标记小标：复刻舟谱「单号旁挂备注小标」。
                       🔴 为什么需要：「备注」是可选列，被用户隐藏后**完全看不出这单有没有备注**
                          ⇒ 要么漏看，要么逐张点进详情。小标补的就是这个盲区。
                       内容只有两个字，不展示备注正文（正文在详情/悬浮提示里）。 -->
                  <span v-if="(r.note || '').trim()" class="isl-mark"
                        :title="'这张单有备注：' + r.note">备注</span>
                  <!-- v999（P2）：标记小标（加标记后立即可见，不用进详情）。 -->
                  <span v-if="(r.mark || '').trim()" class="isl-mark isl-mark-tag"
                        :title="'这张单的标记：' + r.mark">{{ r.mark }}</span>
                </template>
                <template v-else-if="c.key === 'status'">
                  <span class="tag" :class="tagOf(TRANSFER_STATUS, r.status)">{{ textOf(TRANSFER_STATUS, r.status) }}</span>
                </template>
                <template v-else-if="c.key === 'quantity'">
                  <!-- v997：分档文本（「2箱 24盒」）。完整说明走 title（列窄，放不下长句）。 -->
                  <span :title="tierTitle(r.qty_tiers)">{{ cellVal(r, 'quantity') }}</span>
                </template>
                <template v-else>{{ cellVal(r, c.key) }}</template>
              </td>
              <td class="isl-op">
                <div class="isl-ops">
                  <button class="isl-op-btn" :disabled="printing" @click.stop="rowPrint(r)">打印</button>
                  <!-- v525（P1-2 多级可配审批）：调拨单在列表内直接走完审批流（无详情页）。
                       草稿→提交；待审且轮到我→通过/驳回；待审且非我→待【x】；已审→过账。
                       审批人资格：节点 role==当前用户 role，或 admin/boss 恒可审（服务端 `_can_approve` 再挡）。 -->
                  <template v-if="r.status === 'draft'">
                    <button class="isl-op-btn isl-op-go" :disabled="busyPost" @click.stop="rowSubmit(r)">提交审核</button>
                  </template>
                  <template v-else-if="r.status === 'pending_approval'">
                    <template v-if="trApprCanAct(r)">
                      <button class="isl-op-btn isl-op-go" :disabled="busyPost" @click.stop="rowApprove(r)">通过</button>
                      <button class="isl-op-btn" :disabled="busyPost" @click.stop="rowReject(r)">驳回</button>
                    </template>
                    <span v-else class="isl-appr-wait">待【{{ trCurrentNodeName(r) }}】</span>
                  </template>
                  <button v-else-if="r.status === 'approved'" class="isl-op-btn isl-op-go" :disabled="busyPost" @click.stop="rowPost(r)">过账</button>
                </div>
              </td>
            </tr>
          </tbody>
          <!-- v992（P0-1）：**总计** = 后端 summary（对全部筛选结果求和，不是当前页）。
               原先标「本页合计」并前端求和 ⇒ 一页装不下时老板看到的调拨总量是错的。 -->
          <tfoot>
            <tr>
              <!-- v532：勾选列的合计格（空）—— 表体多了一列，tfoot 必须同步补一格，
                   否则整行单元格右移一格、合计数字落在错误的列下面。 -->
              <td class="psi-frz psi-frz-1"></td>
              <td class="psi-frz psi-frz-2 ft-lb">总计</td>
              <td v-for="c in visibleCols" :key="'ft-' + c.key"
                  :class="[{ num: c.num }, frzCls(c)]">
                <!-- 数量列走后端 summary（v997 起按大/中/小分档）；其余数值列留空
                     （没有后端口径就不编一个本页数）。 -->
                <template v-if="c.key === 'quantity'">
                  <span :title="'全部筛选结果的数量合计（不是本页）'">{{ footQtyText || '—' }}</span>
                </template>
              </td>
              <td class="ft-op"></td>
            </tr>
            <!-- v997：**没算进合计的单据必须说出来**。合计看起来完整、其实漏了量，
                 比显示 0 更危险 —— 老板不会去猜「这个数是不是少算了」。 -->
            <tr v-if="summaryNoneOrders" class="isl-ft-warn">
              <td :colspan="3 + visibleCols.length">
                另有 <b>{{ summaryNoneOrders }}</b> 张单据的明细未记单位，未计入上方数量合计
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- v1008（阶段 1-1）：补上拖拽排序与冻结列。面板那两列由 `on-reorder` /
           `on-freeze` 是否存在决定 —— 本页两条都传了，与采购/销售列表**能力对等**。 -->
      <ColMenuPanel ref="panel" :col-list="COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols"
                    :col-order="colOrder" :frozen-key="frozenKey"
                    :fixed-frozen="FIXED_FROZEN" :freeze-keys="COL_OPTS.freezeKeys"
                    :on-reorder="onColReorder" :on-freeze="onColFreeze"
                    :on-reset-layout="onResetLayout" />

      <!-- v501：分页器换共享件 `PsiPager`（与采购 / 销售两页同一条）。
           只有结构与样式换了：`total` / `pageNums` / `pageCount` 仍由本页 computed 算，
           翻页仍走本页 `goPage`，每页条数候选仍是本页 `PAGE_SIZES`。 -->
      <PsiPager :total="total" :from="pageFrom" :to="pageTo" :page="page"
                :page-nums="pageNums" :page-count="pageCount"
                :limit="limit" :sizes="PAGE_SIZES"
                @go="goPage" @size="onSize" />

      <!-- v997（P2）：勾选浮条（对齐舟谱「已选择 N 条记录 ＋ 批量动作」）。
           🔴 为什么需要：批量入口在**表格上方**的工具栏菜单里，而勾选发生在表格下方
              ⇒ 勾完 5 张要往回滚一屏才找得到入口，或者以为"勾了没用"。
              浮条把入口压到视线附近。
           ⚠️ 只把**已经存在**的两个动作搬过来，不新增动作、不复制逻辑
              —— `pickBatch` 仍是唯一执行入口（含二次确认与逐单回报）。 -->
      <div v-if="selected.length" class="isl-selbar" role="region" aria-label="已选单据的批量操作">
        <span class="isl-selbar-info">已选择 <b>{{ selected.length }}</b> 条记录</span>
        <div class="isl-selbar-ops">
          <button class="btn btn-ghost btn-sm" :disabled="!canUpdate || busyBatch"
                  @click="pickBatch(actOf('complete'))">批量过账</button>
          <button class="btn btn-ghost btn-sm" :disabled="!canUpdate || busyBatch"
                  @click="pickBatch(actOf('note'))">追加备注</button>
          <!-- v999（P2）：批量快捷标签（只改标记，不动库存）。disabled 与其余写动作一致。 -->
          <button class="btn btn-ghost btn-sm" :disabled="!canUpdate || busyBatch"
                  @click="pickBatch(actOf('mark'))">加标记</button>
          <button class="btn btn-ghost btn-sm" :disabled="!canUpdate || busyBatch"
                  @click="pickBatch(actOf('unmark'))">删标记</button>
          <button class="btn btn-ghost btn-sm" @click="clearSel">取消选择</button>
        </div>
      </div>
    </div>
  </PsiListShell>
</template>

<script setup>
/* 调拨单列表 —— 数据源：`GET /api/psi/transfer-orders`（真双仓 `transfer_orders` 表）。
   v449+ 新建：此前「调拨单」侧栏入口指向 `/inventory/sale?type=transfer`，那里出来的是
   `sale_orders` 里 `order_type='transfer'` 的**舟谱导入单**（单仓、与真实调拨不是同一批数据）。
   本页才是 `transfer_orders` 的真列表（与 `TransferOrderNew` 同源、归 `inventory` 模块）。

   🔴 与采购 / 销售列表的**有意差异**（不是遗漏、不是缺陷）：
     ① **服务端排序 + 日期/商品筛选**（v478 新增，对齐采购 v470 / 销售 v473）：表头可点击三态
        排序（降→升→取消，SQL 端做、tiebreaker `to_.id DESC`），筛选区新增「创建日期区间 +
        商品名」三项**后端过滤**。默认按后端 `ORDER BY to_.id DESC`（最新在前）。
        ⚠️ 「备注」列**不进**排序白名单（自由文本无意义）⇒ 该列表头不可点 = 有意差异（不是漏做）；
           若强行点会静默回落 id 排序，反而像是"点了没反应"的假控件。
     ② **批量操作只有一项**（v532 起）：后端 `POST /api/psi/transfer-orders/batch` 只给
        「过账」一个 op（后端 op 名 `complete`，与行内「过账」按钮同名）⇒ 菜单就一项，
        不摆取消 / 删除这类点了 404 的按钮。
        （v532 之前后端无批量接口 ⇒ 批量入口整个不显示；现在有了就开，但仍只开真的有的。）
     ③ **没有打印数**：后端无 `batchTransfers('print')` 这类计数接口，不造前端自增的假计数。
     ④ **行内动作只有「打印 / 过账」**：过账(`POST /complete`)是唯一真后端动作（草稿→已过账，
        真正移库）；调拨无退单、无取消接口 ⇒ 这两类按钮不摆（摆了 = 假控件）。
   除上述四点，本页**逐字复用**采购 / 销售列表的范式：列设置齿轮、服务端分页、导出跟随列设置、
   纯前端打印、空态 / 加载 / 错误态、分页器页码窗，保证三张列表页「看起来、用起来」一致。 */
import { ref, computed, nextTick, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../../components/Icon.vue'
import PsiListShell from '../../components/PsiListShell.vue'
import { useColSettings } from '../../composables/useColSettings.js'
import ColMenuPanel from '../../components/ColMenuPanel.vue'
import { downloadCsv, localDateStamp } from '../../utils/csv'
import { psiApi } from '../../api/psi'
import { approvalApi } from '../../api/approvals'
import { canDo, toast, store, confirm, prompt } from '../../store'
import { TRANSFER_STATUS, textOf, tagOf } from '../../constants/psiLabels'
/* v996：审批链解析 / 资格判定的**唯一实现**（与详情页共用，见 transferApproval.js 头部说明）。 */
import { parseChain, canAct, currentNodeName, progressText } from './transferApproval.js'
import { DOC_PATHS } from './new/docTypes.js'
/* v496：快捷时间档改共享件（进销存列表页统一设计规范 §3.3）—— 与采购/销售列表
   同一套芯片 + 同一套日期算法。 */
import { useQuickRange } from '../../composables/useQuickRange.js'
import QuickRangeChips from '../../components/QuickRangeChips.vue'
/* v671：表头全选（三态）全站统一件，范围 = 当前页。v532 曾按 v510 口径留空，本轮按最新口径恢复。 */
import SelectAllCheckbox from '../../components/SelectAllCheckbox.vue'
/* v498：状态页签共享件（与采购 / 销售两页同一条；样式在 psi-list.css 的 .psi-tabs）。 */
import StatusTabs from '../../components/StatusTabs.vue'
/* v501：分页器共享件（采购 / 销售 / 调拨三页同一条）。 */
import PsiPager from '../../components/PsiPager.vue'
/* v510：动作组共享件（导出 → 批量操作 → 新建 → 刷新；收进页签行右侧）。
   v532：调拨单后端批量端点已上线（一 op：过账）⇒ 批量菜单开起来。 */
import PsiListActions from '../../components/PsiListActions.vue'

/* 列设置（齿轮）。核心列（单号 / 状态）进本清单 `core:true` ⇒ 不进云端显隐配置、恒显；
   可选列 key 一旦定下就进云端，改名会丢用户已存配置（故保持稳定）。
   v496：每列补 `w`（列宽）—— 表格改 `table-layout:fixed` 后宽度权威在 `<colgroup>`
   （规范 §2.1），与采购/销售列表同构。 */
const COLS = [
  { key: 'order_no',     label: '单号',     core: true, w: 150 },
  { key: 'from_wh',      label: '调出仓',   core: false, w: 130 },
  { key: 'to_wh',        label: '调入仓',   core: false, w: 130 },
  { key: 'product_name', label: '商品',     core: false, w: 180 },
  /* v997（P2）：数量列宽 80 → 116。舟谱同款分档文本（「2箱 24盒」「402中 775小」）
     最多三段，80px 会被 `text-overflow` 截成「2箱 2…」—— 数字被截断比不显示更误导。 */
  { key: 'quantity',     label: '数量',     core: false, num: true, w: 116 },
  { key: 'status',       label: '状态',     core: true, w: 84 },
  { key: 'created_at',   label: '创建时间', core: false, w: 140 },
  { key: 'note',         label: '备注',     core: false, w: 160 },
]
/* ══ v1008（阶段 1-1）：本页升级为**列可拖序 + 可冻结第二列**（与销售列表同一套能力）══
   `useColSettings` 的 `opts` 是**默认关闭**的开关组：不传 = 与改动前逐字同行为，
   所以全站其余 26 个宿主页零影响。
   🔴 云端 page 键 `INV-TRANSFER-LIST` **一个字都没改**（改键 = 用户存过的显隐一次性丢失）；
      cfg 新增的 `order` / `frozen` 由后端 `col_pref_save`（整体 JSON）原样收下 ⇒ 零后端改动。
   🔴 `fixedFrozen: 'order_no'`：左侧 82px 的 sticky 偏移本来就是给单号列留的，它恒冻结、
      不参与开关；开关管的是 232px 处的**第二冻结列**。
   🔴 `freezeKeys` 只列值得常驻左侧的列 —— 数量/时间冻结会把横向可视区吃掉一大块。 */
const FIXED_FROZEN = 'order_no'
const COL_OPTS = {
  orderable: true,
  freezeable: true,
  fixedFrozen: FIXED_FROZEN,
  freezeKeys: ['from_wh', 'to_wh', 'product_name', 'status', 'note'],
}
const {
  isVisible, toggleCol, resetCols,
  colOrder, orderedCols, frozenKey, isSecondFrozen, moveCol, setFrozen, resetLayout,
} = useColSettings('INV-TRANSFER-LIST', COLS, COL_OPTS)
/** 可见列 = **排过序**的那一份（恒冻结列归位最左、第二冻结列紧随其后）。
 *  ⛔ 不要退回 `COLS.filter(isVisible)` —— 那样拖序白拖。 */
const visibleCols = computed(() => orderedCols.value)
/** 是否有一列处于**第二冻结位**（232px）。 */
const frz2On = computed(() => isSecondFrozen(frozenKey.value))
/** 第二冻结列的 left 偏移 = 82（勾选+序号）+ 恒冻结列宽。从列定义**现算**，
 *  不写死 —— `<colgroup>` 一改宽度，写死的偏移立刻错位。 */
const frz2Left = computed(() => {
  const c = COLS.find(x => x.key === FIXED_FROZEN)
  return LEFT_FROZEN + (c ? Number(c.w) || 150 : 150)
})
/** 冻结相关 class（表头 / 表体 / 合计行三处共用一份判据）。 */
function frzCls (c) {
  if (c.key === FIXED_FROZEN) return { 'psi-frz': true, 'psi-frz-3': true }
  if (frz2On.value && c.key === frozenKey.value) return { 'psi-frz': true, 'psi-frz-4': true }
  return {}
}
/* v992（P0-1）：**底部合计改读后端 summary**（原先对当前页可见行求和、标「本页合计」）。
   🔴 为什么必须改：本列表服务端分页（默认 200/页），对当前页求和 = 「这一页调了多少」，
      而合计行写着「总计」⇒ 一页装不下时老板看到的调拨总量是错的，且零提示。
   v997（P2）：合计**改成分档**（大/中/小各自求和）。原口径 `SUM(to_.quantity)` 已作废 ——
      该列生产实证全为 0，合计行永远是 0，等于没有合计。
   ⚠️ 拿不到 summary（老后端 / 请求失败）显示 0 而不是退回本页求和 ——
      「0」是明确的数据缺失信号；本页求和是一个看起来对、其实错的数。 */
const footQtyText = computed(() => tierText({
  large:  ((summary.value || {}).tiers || {}).large,
  medium: ((summary.value || {}).tiers || {}).medium,
  small:  ((summary.value || {}).tiers || {}).small,
  /* 合计跨单据 ⇒ 同一档的单位名必然混杂（这单「箱」那单「件」）
     ⇒ 强制用 大/中/小，不拿某一单的单位冒充全体。 */
  _no_unit_name: true,
}))
/* v997：有多少张单「有明细但单位归不进三档」⇒ 没算进上方合计。
   🔴 必须显式说出来：合计看起来完整、其实漏了量，比显示 0 更危险。 */
const summaryNoneOrders = computed(() => Number((summary.value || {}).none_orders || 0))
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }
/* v1008：拖序 / 冻结开关的落点。状态与云端持久化全在 `useColSettings` 里
   （`moveCol` / `setFrozen` 自带 persist），这里只转交。 */
function onColReorder (from, to) { moveCol(from, to) }
function onColFreeze (key) { setFrozen(key) }
function onResetLayout () {
  resetLayout()
  toast('列顺序与冻结列已恢复默认', 'success')
}
/* v496：序号列宽与全局序号列逐字一致（variables.css `table.tbl th.seq-th{width:46px}`）；
   冻结偏移也用它。操作列 120px = 「打印 + 过账」两枚按钮 + padding 的实测宽度。
   v532：勾选列 36px 与采购页 `CHK_W` **同值**（三页勾选框观感一致）；
   左侧冻结偏移改为 勾选0 / 序号36 / 单号82，与采购页同一套算法。 */
const CHK_W = 36
const SEQ_W = 46
const LEFT_CHK = 0                      // 勾选列在最左
const LEFT_SEQ = CHK_W                  // 36
const LEFT_FROZEN = CHK_W + SEQ_W       // 82 = 勾选 + 序号（单号列贴在其右侧）
/* v525：操作列加宽到 172px —— 行内新增「提交审核 / 通过 / 驳回」三类审批按钮（原仅 打印 + 过账）。 */
const OP_W = 172

/* ── v478：服务端排序 ──────────────────────────────────────────────────────
   🔴 排序键必须**映射**：列 key（云端列配置主键，不能改）≠ 后端白名单键（`_TRANSFER_ORDER_SQL`）。
      `SORTABLE` ⊆ 后端白名单，缺一个键 = 点了没反应零报错（最难查的一类）。
      `note` 不在 `SORTABLE`（自由文本不排，也不在后端白名单）⇒ 该列表头不点。
   🔴 排序在 SQL 里做：本页服务端分页，前端对当前页重排翻页即散架。
   ⚠️ 排序**不进** `f`：它是"怎么看"不是"看哪些"，混进 `f` 会被带进 `hasFilter`、被重置清掉。 */
/* ⚠️ v997：「商品」「数量」两列的排序入口**已移除**（原先映射到 `to_.product_name` /
   `to_.quantity`）。那两列是 v107 遗留字段，生产实证全为空串 / 全为 0 ⇒ 点了表头
   一点反应都没有，看起来像"排序坏了"，其实是在对一堆同值排序。
   数量要排序得先定义"跨单位怎么比大小"（折小单位？那又回到换算比缺失的老问题），
   口径没定之前**宁可不可点**，也不给一个假响应。后端白名单里那两个键保留但不再被调用。 */
/* v999（P2）：调拨标记白名单 —— 必须与后端 `db._TRANSFER_MARKS` 逐字一致。
   这里是即时提示用；**权威校验在后端**（前端可被绕过，后端永远按白名单存）。 */
const TRANSFER_MARKS = ['加急', '缺货', '待对账', '已核对', '重点']

const SORT_KEY = {
  order_no: 'order_no',
  status: 'status',
  created_at: 'created_at',
  from_wh: 'from_wh_name',
  to_wh: 'to_wh_name',
}
const SORTABLE = new Set(Object.keys(SORT_KEY))
const sortKey = ref('')
const sortDir = ref('')
function canSort (c) { return SORTABLE.has(c.key) }
function sortInd (colKey) {
  const k = SORT_KEY[colKey]
  if (!k || sortKey.value !== k) return 'sort'
  return sortDir.value === 'asc' ? 'arrow-up' : 'arrow-down'
}
function ariaSortOf (c) {
  if (!canSort(c) || sortKey.value !== SORT_KEY[c.key]) return 'none'
  return sortDir.value === 'asc' ? 'ascending' : 'descending'
}
function onSort (c) {
  if (!canSort(c)) return
  const k = SORT_KEY[c.key]
  // 三态循环：无 → 降序 → 升序 → 无。第一下给**降序**（与"新单在前"默认观感一致）。
  if (sortKey.value !== k) { sortKey.value = k; sortDir.value = 'desc' }
  else if (sortDir.value === 'desc') { sortDir.value = 'asc' }
  else { sortKey.value = ''; sortDir.value = '' }
  load(true)
}
const sortLabel = computed(() => {
  const k = sortKey.value
  if (!k) return ''
  const col = COLS.find(c => SORT_KEY[c.key] === k)
  return col ? col.label : k
})
function clearSort () {
  sortKey.value = ''
  sortDir.value = ''
  load(true)
}

const router = useRouter()
const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
const counts = ref({})         // v498：状态页签计数（服务端 counts，见 tabs）
/* v992（P0-1）：底部合计（**服务端**，对全部筛选结果求和，不是当前页）。 */
const summary = ref({})
const printing = ref(false)
const printOnly = ref(0)
const busyPost = ref(false)
/* v532：行勾选（批量操作）—— 与采购页 `selected` 同构。
   🔴 `load()` 成功后**必须清空**：换页 / 换筛选后旧选择指向看不见的行，
      照着它执行批量 = 对"以为没选中的单据"动手（调拨完成会真移库，不可逆）。 */
const selected = ref([])
/* ---- v671：表头全选（范围 = 当前页）---- */
const pageIds = computed(() => rows.value.map(r => r.id))
const pageAllOn = computed(() => pageIds.value.length > 0 && pageIds.value.every(id => selected.value.includes(id)))
const pageSomeOn = computed(() => !pageAllOn.value && pageIds.value.some(id => selected.value.includes(id)))
/** v997：浮条的「取消选择」。`selected` 在 `load()` 里也会被清，这里只是给用户一个显式出口。 */
function clearSel () { selected.value = [] }
function toggleSelectPage (on) {
  const ids = pageIds.value
  if (!ids.length) return
  if (on) {
    const set = new Set(selected.value)
    for (const id of ids) set.add(id)
    selected.value = [...set]
  } else {
    const drop = new Set(ids)
    selected.value = selected.value.filter(id => !drop.has(id))
  }
}
const batchOpen = ref(false)              // 批量菜单展开态（共享件 PsiListActions）
/* v532：上一次批量操作的逐单结果（成功几张 / 失败几张 + 后端给的中文原因）。
   放屏幕上而不是只弹 toast —— 失败原因要留着让用户照着处理，toast 几秒就没了。 */
const lastBatch = ref(null)

const PAGE_SIZES = [20, 50, 100, 200]
const limit = ref(50)
const offset = ref(0)
/* v501：`jumpTo` 删除 —— 「跳至」输入框的状态随分页器搬进共享件 `PsiPager`。 */

function baseFilter () { return { status: '', date_from: '', date_to: '', keyword: '' } }
const f = ref(baseFilter())

/* v496：快捷时间档（规范 §3.3，共享 composable）。quickRange 只用于芯片高亮，
   真实值落在 f.date_from/date_to；手动改日期框走 onDateManual 清高亮。 */
const { quickRange, setDateRange, clearDateRange, onDateManual, pickRange } = useQuickRange(f, load)

const title = '调拨单'
const subTitle = '双仓调拨台账（调出仓 → 调入仓）'
const newTo = { path: DOC_PATHS.transferOrder }

const canWrite = computed(() => canDo('inventory', 'create'))
/* 🔴 v532：批量「调拨完成」是**状态流转**（会真移库）⇒ 用 `update` 收口，与采购 /
   销售两页 `batch-disabled` 同口径。老板 / 管理员恒真；只有建单权的人不给批量按钮。 */
const canUpdate = computed(() => canDo('inventory', 'update'))
const hasFilter = computed(() => !!(f.value.status || f.value.date_from || f.value.date_to || f.value.keyword))
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const page = computed(() => Math.floor(offset.value / limit.value) + 1)
const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit.value, total.value))

/* v498：状态页签档位（替换原「状态下拉」的 `TO_OPTIONS`）。
   ⚠️ 三个档位 = `TRANSFER_STATUS` 的**全部**取值（调拨无退货，老板 2026-10-11 口径）
      ⇒ 不发明第四档；零值照显（「这一档是空的」本身是信息）。 */
const TAB_DEFS = [
  { value: '', text: '全部' },
  { value: 'draft', text: textOf(TRANSFER_STATUS, 'draft') },
  { value: 'completed', text: textOf(TRANSFER_STATUS, 'completed') },
  { value: 'cancelled', text: textOf(TRANSFER_STATUS, 'cancelled') },
]
const tabs = computed(() => TAB_DEFS.map(
  t => ({ ...t, count: t.value ? (counts.value[t.value] || 0) : (counts.value.all || 0) })))
function pickTab (v) { f.value.status = v; load() }

/* ── v532：批量操作 ──────────────────────────────────────────────────────
   后端端点 `POST /api/psi/transfer-orders/batch`（erp 仓 dc7e6a0 + 2eecc2e，已部署生产）。
   🔴 目前只有一 op：`complete`（界面叫「过账」，**真的在两个仓之间搬库存**）
      ⇒ 标 `danger` 走二次确认（老板口径：危险操作必须二次确认）。
   🔴 后端**逐单**判否并给中文原因（原样展示，用户据此行动），例如状态已完成的单会被拒
      ⇒ 界面必须如实报「成功 N 张，失败 M 张」+ 逐张原因，不能只弹一个"操作成功"。
   ⛔ 不要照后端 op 名写英文或缩写到界面上（op 值只留在代码里）。

   🔴 v532c：文案口径 —— **同一个动作只有一个说法**（菜单 / 二次确认 / 结果条 / toast
      四处同一个串），一律取这里的 `text`，**不读**后端 `op_label`：
        · 这里定「过账」，与**行内按钮 `rowPost` 的「过账」**同名（psiLabels 里
          `TRANSFER_STATUS.completed` 的注释也是这条纪律：徽标与动作同名）；
        · 后端 op_label 恰好也是「过账」，两边一致 —— 但显示仍以本页 `text` 为准，
          免得后端哪天改了词，界面就自己分裂成两个说法。 */
const BATCH_ACTIONS = [
  { op: 'complete', text: '过账', danger: true },
  /* v997（P2）：追加备注（对齐舟谱「批量操作 › 追加备注」）。
     `needText` 存在 ⇒ 执行前先弹输入框；没有 `danger` ⇒ 不动库存、不动状态。 */
  { op: 'note', text: '追加备注',
    needText: '备注内容（会追加到每张单的末尾，自动带时间与操作人）：' },
  /* v999（P2）：批量快捷标签。needText 复用 prompt 输入标签名，前端按白名单校验；
     后端 db._TRANSFER_MARKS 是**权威**校验（这里是为了少一次往返、给出即时提示）。 */
  { op: 'mark', text: '加标记',
    needText: `输入要打的标记（可选：${TRANSFER_MARKS.join(' / ')}）：` },
  { op: 'unmark', text: '删标记' },
]
/** 按 op 取动作定义 —— 浮条要复用同一份文案，避免"菜单叫追加备注、浮条叫写备注"。 */
function actOf (op) { return BATCH_ACTIONS.find(a => a.op === op) || { op, text: op } }

async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const p = { status: f.value.status, limit: limit.value, offset: offset.value }
    /* v478：日期/商品筛选（后端过滤）。空值不加键 ⇒ 后端回落"不筛"。 */
    if (f.value.date_from) p.date_from = f.value.date_from
    if (f.value.date_to) p.date_to = f.value.date_to
    if (f.value.keyword) p.keyword = f.value.keyword
    /* v478：服务端排序。未排序时两个键都不加 ⇒ 后端回落 `to_.id DESC`（旧行为零变化）。 */
    if (sortKey.value) { p.order_by = sortKey.value; p.order_dir = sortDir.value }
    const d = await psiApi.listTransfers(p)
    rows.value = d.rows || []
    /* 🔴 优先用后端 `total`（v449+ 已补的真总数）；旧 `count` 只是本页行数（≤limit），
       用它当总数会让分页器永远只有 1 页。两者都兼容。 */
    total.value = Number(d.total != null ? d.total : d.count || 0)
    /* v498：状态页签计数（后端 v498 起随响应返回；忽略 status、保留日期/关键字筛选
       ⇒ 切页签各档数字不漂移）。拿不到给 `{}` ⇒ 页签显示 0（可降级，不报错）。 */
    counts.value = d.counts || {}
    /* v992（P0-1）：底部合计（后端对全部筛选结果求和）。拿不到给 `{}` ⇒ 显示 0。 */
    summary.value = d.summary || {}
    /* v532：换页 / 换筛选 ⇒ 勾选作废（否则会对着看不见的行做批量操作）。
       ⚠️ `lastBatch` 也在清，但批量执行体是在 `load()` **之后**才写 `lastBatch`
       ⇒ 刚跑完的那次结果不会被自己发起的刷新抹掉。 */
    selected.value = []
    lastBatch.value = null
  } catch (e) {
    err.value = e.message || '调拨单读取失败'
  } finally {
    loading.value = false
  }
}

function resetFilter () {
  f.value = baseFilter()
  sortKey.value = ''
  sortDir.value = ''
  quickRange.value = ''          // v496：重置一并清芯片高亮（规范 §3.3）
  load()
}

/* ---- 分页（服务端分页） ---- */
function goPage (p) {
  const n = Math.min(Math.max(1, p), pageCount.value)
  offset.value = (n - 1) * limit.value
  load(false)
}
/* v501：「跳至」输入框随分页器搬进共享件 `PsiPager`，本页 `jumpTo` / `doJump` 随之删除。
   改每页条数必须回到第 1 页（offset 还停在第 N 页而总页数已变 ⇒ 会落在空白页）。 */
function onSize (n) {
  limit.value = n
  goPage(1)
}
const pageNums = computed(() => {
  const n = pageCount.value, cur = page.value
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)
  let s = Math.max(1, cur - 3)
  s = Math.min(s, n - 6)
  return Array.from({ length: 7 }, (_, i) => s + i)
})

/* ── v997（P2）：调拨数量「大 / 中 / 小」分档展示 ─────────────────────────
   口径来自舟谱真样板（evidence/v995-15-调拨订单-列表-真样板.png）：数量列显示
   `2大` / `402中775小` / `12小` —— 明细按**所填单位**归到大/中/小三档**分别累加**，
   不折算、不进位。后端 `transfer_order_list` 以 `qty_tiers` 下发三档量。
   🔴 三档**绝不相加**：2 大 + 402 中 = 404 没有任何业务含义（量纲不同）。
   🔴 每档带 `unit` 与 `unit_kinds`：`unit_kinds === 1` 说明该档在整张单里单位名唯一
      （都是「箱」）⇒ **显示真实单位名**（「2箱」），比「2大」直观得多；
      `> 1` 说明同档混了多种单位名（「箱」和「件」）⇒ 退回「大/中/小」，
      不拿其中一个冒充全体。
   🔴 `none_qty` = 单位为空的**历史/脏数据**，单独标「未记单位」，绝不并进三档。 */
function fmtQty (v) {
  const n = Number(v || 0)
  if (!isFinite(n) || n === 0) return ''
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000)
}
function tierParts (t, noUnitName) {
  if (!t) return []
  const out = []
  const LB = { large: '大', medium: '中', small: '小' }
  for (const k of ['large', 'medium', 'small']) {
    const seg = t[k] || {}
    const q = fmtQty(seg.qty)
    if (!q) continue
    const one = Number(seg.unit_kinds || 0) === 1 && !!seg.unit
    out.push({ qty: q, unit: (!noUnitName && one) ? seg.unit : LB[k], plain: LB[k] })
  }
  return out
}
function tierText (t) {
  const ps = tierParts(t, t && t._no_unit_name)
  const none = fmtQty(t && t.none_qty)
  if (!ps.length) return none ? (none + '（未记单位）') : ''
  let s = ps.map(p => p.qty + p.unit).join(' ')
  if (none) s += ' +' + none + '未记'
  return s
}
function tierTitle (t) {
  const ps = tierParts(t, t && t._no_unit_name)
  const none = fmtQty(t && t.none_qty)
  const seg = ps.map(p => p.plain + ' ' + p.qty + (p.unit !== p.plain ? p.unit : ''))
  if (none) seg.push('未记单位 ' + none)
  return seg.length ? ('调拨数量：' + seg.join(' · ')) : '这张单没有明细数量'
}

/* ---- 单元格取值（**导出与表格共用同一套口径**，避免「同屏两个说法」）----
   ⚠️ 空值一律返回 '' ⇒ 模板显示 '—'（**不**显示 0 / 「无」）：本仓铁律「没有 ≠ 是零」。 */
function colText (r, k) {
  switch (k) {
    case 'order_no': return r.order_no || ('#' + r.id)
    case 'from_wh': return r.from_wh_name || ''
    case 'to_wh': return r.to_wh_name || ''
    case 'product_name': {
      /* v997：单头 `product_name` 生产实证**全为空串**（v107 遗留字段，见后端注释）
         ⇒ 改读 `product_name_text`（后端已按「单头优先、空则明细首行」派生好）。
         多行时补「等 N 种」—— 一单两商品只显示第一个名字，会让老板以为只调了一种。 */
      const nm = (r.product_name_text || r.product_name || '').trim()
      if (!nm) return ''
      const n = Number(r.line_count || (r.qty_tiers && r.qty_tiers.line_count) || 0)
      return n > 1 ? (nm + ' 等 ' + n + ' 种') : nm
    }
    /* v997：数量列改分档文本（「2箱 24盒」），与合计行、导出同源。 */
    case 'quantity': return tierText(r.qty_tiers)
    case 'status': return textOf(TRANSFER_STATUS, r.status)
    case 'created_at': return (r.created_at || '').slice(0, 16)
    case 'note': return r.note || ''
  }
  return ''
}
function cellVal (r, k) {
  const t = colText(r, k)
  return (t === '' || t === null || t === undefined) ? '—' : t
}

/* ---- 导出（跟随列设置）----
   🔴 v532：导出范围 = **有勾选就导勾选行，没勾选就导当前页**（与采购页同口径）。
      「当前页」而不是「筛选后的全部」—— 本页是服务端分页，前端手上只有这 50 行。
   文件名日期戳用 `localDateStamp()`（本地时区，非 UTC）。 */
function doExport () {
  const list = selected.value.length
    ? rows.value.filter(r => selected.value.includes(r.id))
    : rows.value
  if (!list.length) return
  const cols = visibleCols.value
  if (!cols.length) { toast('当前没有可导出的列，请先在列设置里勾选', 'warn'); return }
  const head = cols.map(c => c.label)
  const body = list.map(r => cols.map(c => colText(r, c.key)))
  downloadCsv(`${title}-${localDateStamp()}.csv`, [head, ...body])
}

/* ---- v532：批量操作的执行体 ----
   🔴 逐单结果**如实告知**（老板硬要求）：后端逐单判否并给中文原因，界面必须报出
      「成功 N 张，失败 M 张」并把每一张失败的原因列出来 —— 只弹一个"操作成功"是撒谎，
      用户会以为 20 张全成了、实际只成了 12 张，剩下的永远没人处理。
   ⚠️ 顺序有讲究：`lastBatch` 在 `load()` **之后**才写 —— `load()` 会清掉它，
      写早了结果条刚出现就被自己发起的刷新抹掉（采购页 `runOp` 就是这个顺序坑，本轮不复制）。 */
const busyBatch = ref(false)
function toggleBatch () {
  if (!canUpdate.value) return
  batchOpen.value = !batchOpen.value
}
/** 结果条里的失败行显示**单号**（老板要拿它去开那张单），查不到就退回 `#编号`。 */
function noOfId (id) {
  const r = rows.value.find(x => x.id === id)
  return r ? (r.order_no || ('#' + r.id)) : ('#' + id)
}
async function pickBatch (a) {
  batchOpen.value = false
  if (!canUpdate.value) return
  /* v532c：执行中**先挡在确认框之前** —— 挡在后面的话用户已经点了「确定」，
     再被静默 return，就是"点了没反应"（按钮禁用态同时也在 :batch-disabled 里）。 */
  if (busyBatch.value) return
  if (!selected.value.length) { toast('请先勾选要操作的单据', 'warn'); return }
  const n = selected.value.length

  /* v997：需要额外入参的动作（追加备注）先取文本、再确认。
     🔴 顺序不能反：先弹确认框、用户点"确定"之后再弹输入框，取消输入就会留下
        一个已经确认过、却什么都没执行的悬空状态。
     ⚠️ `prompt` 返回 `null`（用户取消），空串当作"没填"同理中止 —— 不写空备注。 */
  let extra = {}
  if (a.needText) {
    const t = await prompt(a.needText)
    if (t === null || t === undefined) return
    const txt = String(t).trim()
    if (!txt) { toast(a.op === 'mark' ? '请先输入标记' : '备注内容不能为空', 'warn'); return }
    if (a.op === 'mark' && !TRANSFER_MARKS.includes(txt)) {
      toast(`标记只能是：${TRANSFER_MARKS.join(' / ')}`, 'warn'); return
    }
    extra = a.op === 'mark' ? { mark: txt } : { note: txt }
  }

  /* 🔴 确认文案必须按 op 说真话：过账是「立刻搬库存、不可撤销」；追加备注只是写一行字。
     用同一段文案会让用户以为备注也会动库存 —— 而这两个动作的后果天差地别。 */
  const detail = a.op === 'note'
    ? '只在备注末尾追加一行文字，不动库存、不改状态、不改金额；已有备注完整保留。'
      + '\n\n已过账的单也可以追加备注（备注不是记账字段）。'
    : a.op === 'mark' || a.op === 'unmark'
      ? (a.op === 'mark'
        ? '只给这几张单打上一个标记，方便按标记筛选查找；不动库存、不改状态、不改金额、不改备注。'
        : '只清除这几张单的标记；不动库存、不改状态、不改金额、不改备注。')
      : '立刻在调出仓减库存、调入仓加库存，同一事务，不可撤销。'
        + '\n\n状态不符（如已完成 / 已取消）的单据会被逐单拒绝；执行后会如实列出成功几张、失败几张及原因。'
  const ok = await confirm(
    `确认${a.text}？\n\n将对已勾选的 ${n} 张调拨单执行「${a.text}」：\n\n${detail}\n\n确定执行吗？`)
  if (!ok) return
  runBatch(a.op, a.text, extra)
}
async function runBatch (op, text, extra = {}) {
  const ids = [...selected.value]
  if (!ids.length) { toast('请先勾选要操作的单据', 'warn'); return }
  if (busyBatch.value) return
  busyBatch.value = true
  try {
    const d = await psiApi.batchTransfers(op, ids, extra)
    await load(false)                  // 状态变了 ⇒ 重拉当前页（页签计数一并同步）
    const fails = (d.results || []).filter(x => !x.ok)
    /* v532c：`op_label` 取本页 `text`（BATCH_ACTIONS 的中文），**不读** `d.op_label`
       —— 同一个动作从头到尾只显示一个串（详见 BATCH_ACTIONS 处注释）。 */
    lastBatch.value = {
      op_label: text,
      ok_count: Number(d.ok_count || 0),
      fail_count: Number(d.fail_count || 0),
      fails,
    }
    if (lastBatch.value.fail_count) {
      toast(`${lastBatch.value.op_label}：成功 ${lastBatch.value.ok_count} 张，失败 ${lastBatch.value.fail_count} 张 —— 失败原因见列表上方`, 'warn')
    } else {
      toast(`${lastBatch.value.op_label}完成：${lastBatch.value.ok_count} 张`, 'success')
    }
  } catch (e) {
    toast(e.message || '批量操作失败', 'error')
  } finally {
    busyBatch.value = false
  }
}

/* ---- 打印（纯前端 `window.print()`）---- 没有打印数（后端无计数接口）。
   v510：工具栏批量打印入口已移除（与采购 / 销售页同口径），仅保留操作列逐行 `rowPrint`。 */
async function rowPrint (r) {
  if (printing.value) return
  printing.value = true
  try { printOnly.value = r.id; await nextTick(); window.print(); setTimeout(() => { printOnly.value = 0 }, 800) } finally { printing.value = false }
}

/* ---- 过账（草稿 → 已过账，真正移库）---- 唯一真后端行内动作；带确认（动了库存不可逆）。 */
async function rowPost (r) {
  if (busyPost.value || (r.status !== 'draft' && r.status !== 'approved')) return
  if (!await confirm(`确认过账调拨单 #${r.order_no || r.id}？\n\n过账将立刻在调出仓减库存、调入仓加库存，同一事务，不可撤销。`)) return
  busyPost.value = true
  try {
    await psiApi.completeTransfer(r.id)
    toast('调拨单已过账', 'success')
    await load(false)
  } catch (e) {
    toast(e.message || '过账失败', 'error')
  } finally {
    busyPost.value = false
  }
}

/* v525（P1-2 多级可配审批）：调拨单行内审批。
   🔴 v996：审批链解析 / 资格判定搬进 `./transferApproval.js` —— **唯一实现**。
      详情页（`InvTransferDetail.vue`）也要显示"待谁审"并摆同一组按钮，
      若各写一份，两侧规则迟早漂（一侧改了、另一侧按旧规则显示按钮 ⇒ 点了就 403）。
      本地这层只是保留旧函数名，模板与调用点零改动。
   🔴 资格判定：服务端 `_can_approve` 是硬闸；前端只决定按钮显隐，越权点也会被 403。 */
const trParseChain = parseChain
const trApprCanAct = (r) => canAct(r, store.user.role)
const trCurrentNodeName = currentNodeName
const trApprProgress = progressText
async function rowSubmit (r) {
  if (busyPost.value) return
  const txt = trParseChain(r).map((n, i) => `${i + 1}. ${n.name || n.role}`).join('\n')
  if (!await confirm(`提交调拨单 #${r.order_no || r.id} 进入审批流程？\n\n当前审批链：\n${txt}`)) return
  busyPost.value = true
  try {
    const res = await approvalApi.submit('transfer', r.id)
    if (res && res.error) throw new Error(res.error)
    toast('已提交审核', 'success'); await load(false)
  } catch (e) { toast(e.message || '提交失败', 'error') } finally { busyPost.value = false }
}
async function rowApprove (r) {
  if (busyPost.value) return
  const chain = trParseChain(r)
  const final = Number(r.approval_node || 0) >= chain.length - 1
  if (!await confirm(`通过这一关的审批？\n\n当前：${trApprProgress(r)}\n` +
    (final ? '这是最后一关，通过即「已审待执行」，之后可过账。\n' : '通过后流转到下一关审批人。\n') + '确定吗？')) return
  busyPost.value = true
  try {
    const res = await approvalApi.approve('transfer', r.id, '')
    if (res && res.error) throw new Error(res.error)
    toast(final ? '终审通过：已审待执行' : '已通过，流转下一关', 'success'); await load(false)
  } catch (e) { toast(e.message || '审批失败', 'error') } finally { busyPost.value = false }
}
async function rowReject (r) {
  if (busyPost.value) return
  const reason = await prompt('驳回理由（退回草稿）：')
  if (reason === null) return
  busyPost.value = true
  try {
    const res = await approvalApi.reject('transfer', r.id, reason || '无理由')
    if (res && res.error) throw new Error(res.error)
    toast('已驳回，退回草稿', 'success'); await load(false)
  } catch (e) { toast(e.message || '驳回失败', 'error') } finally { busyPost.value = false }
}

function go (p) { router.push(p) }
/* v996（P2）：单号 → 调拨详情。路由是 `transfer/detail/:id`（**不是** `transfer/:id`，
   同级有 `transfer/new`，写 `:id` 会把新建页吃掉 —— 见 router/index.js 的注释）。 */
function goDetail (r) { if (r && r.id) go('/inventory/transfer/detail/' + r.id) }
onMounted(load)
</script>

<style scoped>
/* v511：`.inv-page` 撑满 `.view-wrap` 高度（flex 列），让下方 `.isl-card` 能 flex:1 占满
   剩余空间、再由 `.table-wrap` 自己滚动 ⇒ 表头 / 合计行冻结。三列表页同口径。 */
/* v513：原为 `height:100%`，但父级 `.page`（InventoryShell）是 `min-height:100%`（高度 auto），
   `height:100%` 解析不出确定高度 ⇒ flex 链断裂、`.table-wrap` 从不成为滚动容器、表头/合计行
   不冻结。改为 `flex:1`：内容不足一屏时撑满 `.page`，卡片随之填到底；内容超高时退化为内容高度、
   由 `.table-wrap` 的 max-height 兜底滚动。 */
/* v1013：`.inv-page` 规则随根元素收进 `PsiListShell.vue` 的 scoped 块 —— 本页不再留第二份。
   （不能写进全局 psi-list.css：全仓 12 个页面在用这个类，且 4 页是 display:block、
     3 个建单页是 min-height:100%，同权重只能靠加载顺序决胜。详见该处注释。） */
/* v501：`.isl-acts`（页头动作组）随 `.page-hd` 一起删除 —— 新建 / 刷新已并入页签行右侧。 */
/* 筛选
   🔴 v501：筛选行 / 标签 / 控件尺寸 / 按钮组的样式已上提 `psi-list.css`（`.psi-frow` /
      `.psi-f` / `.psi-lb` / `.psi-sel` / `.psi-date` / `.psi-kw` / `.psi-fbtns`），
      三页唯一出处 ⇒ 这里不再留第二份（原 `.isl-f-kw{margin-left:4px}` 一并删除：
      它只是给商品框补的手动偏移，共享尺寸统一后不再需要）。
      本页只剩筛选卡外壳 `.isl-filter`。 */
.isl-filter { margin-bottom: var(--sp-3) }
/* 工具栏：v510 工具栏 `.psi-tb` 已退役，动作组收进页签行右侧（共享件 PsiListActions）；
   排序提示（`.psi-selinfo` / `.psi-sortinfo`）经 #status 插槽注入。 */

.isl-card { padding-bottom: 0 }
/* v496：固定布局 + colgroup 定宽（规范 §2.1）。min-width = 序号46 + 八列定宽 + 操作列
   之和；v525 操作列 120→172 ⇒ 1272px；v532 再加勾选列 36 ⇒ 1308px。
   窄屏由 .table-wrap 横向滚动，列不被内容撑宽。 */
.isl-tbl { min-width: 1308px }
.isl-row { cursor: default }
.isl-no { font-variant-numeric: tabular-nums; font-weight: 500 }
/* v996：单号是可点进详情的链接。保持原有字重/字距，只补「可以点」的视觉与焦点。 */
.isl-no-link { cursor: pointer; color: var(--p-ink); text-decoration: none; border-radius: var(--radius-2xs) }
.isl-no-link:hover { text-decoration: underline }
.isl-no-link:focus-visible { outline: 2px solid var(--p); outline-offset: 2px }

/* v997：单号旁的「备注」小标（舟谱同款行级标记）。
   尺寸刻意做小：它是**提示存在**，不是让人去读的正文 —— 正文在 title / 详情里。 */
.isl-mark {
  display: inline-block; margin-left: var(--sp-1); padding: 0 var(--sp-h6);
  font-size: var(--fs-sm); line-height: var(--lh-none);
  color: var(--t3); background: var(--bg);
  border: 1px solid var(--bd); border-radius: var(--radius-2xs);
  vertical-align: middle; cursor: help;
}
/* v999（P2）：标记小标用品牌色区别于灰色的「备注」小标 —— 标记是主动打的检索键，
   应当一眼可扫；但仍用细边框而非实心，避免盖过单号本身。 */
.isl-mark-tag { color: var(--p-ink); border-color: var(--p); background: var(--bg2); font-weight: 500 }
/* v997：合计行下方的「未计入」警示行。左对齐横跨整表，不用红色 —— 它不是错误，
   是口径说明；用错误色会让老板以为账出问题了。 */
.isl-ft-warn td {
  padding: var(--sp-h6) var(--sp-2); font-size: var(--fs-sm);
  color: var(--t3); text-align: left;
}
/* v997：勾选浮条。边框用主色（不是错误色）—— 它是"有东西被选中了"的状态提示。 */
.isl-selbar {
  display: flex; align-items: center; gap: var(--sp-3);
  padding: var(--sp-h6) var(--sp-3); margin-top: var(--sp-2);
  background: var(--bg); border: 1px solid var(--p);
  border-radius: var(--radius-sm);
}
.isl-selbar-info { font-size: var(--fs-sm); color: var(--t3) }
.isl-selbar-info b { color: var(--p-ink) }
.isl-selbar-ops { display: flex; align-items: center; gap: var(--sp-h6); margin-left: auto }
/* v478：可排序列表头 —— 手型 + 指示器（对齐销售列表 v473） */
.isl-tbl thead th.isl-sh { cursor: pointer; user-select: none; white-space: nowrap }
.isl-tbl thead th.isl-sh:hover { color: var(--p-ink) }
.isl-sort-ind { display: inline-flex; vertical-align: middle; margin-left: 3px; color: var(--t3) }
.isl-tbl thead th.isl-sh:hover .isl-sort-ind { color: var(--p-ink) }
.isl-sort-ind svg.ico { width: 12px; height: 12px }
.isl-op { color: var(--p-ink); white-space: nowrap }
/* v525：待他人审批时的占位提示（无按钮、纯信息） */
.isl-appr-wait { font-size:var(--fs-sm); color: var(--t3); padding: var(--sp-h2) var(--sp-h6); border: 1px dashed var(--bd); border-radius: var(--radius-xs) }
/* v496：删 `.isl-op-hd{width:1%}` —— 操作列宽进 colgroup（OP_W=120），宽度唯一权威。 */
.isl-ops { display: inline-flex; align-items: center; gap: var(--sp-h6) }
.isl-op-btn {
  border: 1px solid var(--bd); background: var(--bg); color: var(--p-ink);
  border-radius: var(--radius-sm); padding: var(--sp-h2) var(--sp-2); font-size:var(--fs-sm); cursor: pointer; white-space: nowrap;
}
.isl-op-btn:hover:not(:disabled) { border-color: var(--p); color: var(--p-ink) }
.isl-op-btn:disabled { opacity: .45; cursor: not-allowed }
.isl-op-go { border-color: var(--p); color: var(--p-ink) }

/* 分页器
   🔴 v501：整段删除 —— 改共享件 `PsiPager.vue`，样式随 `psi-list.css` 的 `.psi-pager`。 */

/* 打印：只留数据表；单张打印时只留那一行。 */
@media print {
  /* v501：`.page-hd` 已删除，`.isl-tb` / `.isl-pager` 已换共享件 ⇒ 三者隐藏规则
     都在 `psi-list.css`（三页唯一出处）。这里只留本页外壳。 */
  /* v1013：`.col-set-modal / .col-set-overlay` 两条已删 —— 面板由共享件 `ColMenuPanel`
     渲染，元素带的是它的 scope id，本页 scoped 规则不再匹配（死选择器）；
     全局 `styles/col-menu.css` 的 @media print 已有同一条。与采购 / 销售三页同步。 */
  .isl-filter { display: none !important }
  .isl-card { border: none; box-shadow: none; padding-bottom: 0 }
  .isl-card .table-wrap { overflow: visible; border: none; border-radius: 0 }
  .isl-tbl { min-width: 0; width: 100%; table-layout: auto }
  .isl-op-hd, .isl-op { display: none !important }
  /* 齿轮按钮必须在纸上消失：它是交互控件，印出来读者点不动。 */
  .isl-tbl thead .col-cfg, .isl-tbl .isl-sort-ind { display: none !important }
  /* v511：本页合计行在打印稿里略去（只印当前页部分行、合计没有全局含义，且冻结列回静态后
     合计行再钉底反而错位）。与采购页 `.ipl-tbl tfoot` 同口径。 */
  .isl-tbl tfoot { display: none !important }
  .isl-tbl.print-one tbody tr:not(.print-target) { display: none !important }
}

/* v501：窄屏规则随共享类一起上提 `psi-list.css`（三页唯一出处）——
   本页已无私有的筛选控件需要窄屏规则，故整段删除。 */
</style>
