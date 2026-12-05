<template>
  <!-- v1013（阶段 2-1）：根元素与「加载 / 错误 / 空态 / 有数据」四态互斥交给共享外壳
       `PsiListShell`。本页是三张进销存列表页里最后迁的一张（采购 / 销售 / 调拨），
       迁移前它还手写 `.state-empty`、另两张已用 `EmptyState` —— 正是这轮要收的漂移。
       🔴 本页比另两张多三块，全部走插槽，不塞进壳（壳保持三页通用）：
          · 草稿区（仅退货视图 + 有待审核草稿）→ `#filter` 首元素，始终可见；
          · 批量结果（逐单回报）→ `#notice`；
          · 退货空态「两条路都能建」说明 → `#empty-extra`（EmptyState desc 之后、按钮之前）。
       🔴 R-3：云端列设置 page 键 `'purchase'` 一个字没动（见 `useColPrefs('purchase')`）——
          改了它用户调过的列宽 / 冻结 / 顺序全丢，且不可逆。 -->
  <PsiListShell
    :loading="loading"
    :error="err"
    :empty="!rows.length"
    empty-icon="inbox"
    :empty-desc="hasFilter || f.status ? '当前条件下没有单据。' : (isReturn ? '还没有退过货。' : '还没有单据。')"
    :empty-action-label="canWrite ? (isReturn ? '新建采购退货单' : '新建采购单') : ''"
    empty-action-icon="plus"
    @retry="load()"
    @empty-action="goNew()"
    :selection-count="selected.length"
    :selection-actions="selBarActions"
    :selection-busy="busyOp"
    @selection-action="k => pickBatch(actOf(k))"
    @selection-clear="selected = []"
  >
    <!-- v501：页头（`.page-hd` = 大标题「采购单」+ 副标题 + 新建/刷新）**整块退役** ——
         它与顶部标签栏显示的是**同一个名字**，是重复的页面标识（老板原话：「删除页面
         内部重复的标签页导航，顶部导航标签已承担该功能」）。删掉它 ⇒ 页面身份收归
         顶部标签栏，同时省下约 54px 纵向空间。
         🔴 前提（v501 同步补上，否则删了就丢信息）：标签栏原先对同 path 不同 `kind`
            的两个入口（`/inventory/purchase?kind=order|return`）取的是**同一个标题**
            ⇒ 两条标签都叫「采购单」。现已按 `kind` 取标题（见 `tabTitles.js` 的
            `QUERY_SUB_TITLES`），与侧栏显示名逐字一致。
         「新建 / 刷新」**不是**被删掉，而是下移到下方状态页签行的右侧（`#actions`
            插槽）——它们是页面级动作，跟着页面身份走，且不再单独占一行。 -->

    <!-- v451（L3）：**待审核退货草稿**。草稿是 v451 引入的新状态 —— 它没扣库存、
         没冲应付、也没回写任何采购单 ⇒ 在下面那张（基于 `purchase_orders` 的）主列表里
         **永远不出现**。少了这一条，用户点「保存」之后那张单就等于"消失了"
         —— 这正是 v451 要消灭的洞（与 v449「独立退货单无列表出口」同源）。
         🔴 只在「采购退货单」视图显示（采购单没有草稿态）。 -->
    <template #filter>
    <div v-if="isReturn && drafts.length" class="card ipl-draft">
      <div class="ipl-draft-hd">
        <b>待审核退货草稿</b>
        <span class="ipl-draft-n">{{ drafts.length }} 张</span>
        <span class="ipl-draft-tip">草稿未过账：不扣库存、不冲应付，审核后才生效</span>
      </div>
      <ul class="ipl-draft-list">
        <li v-for="d in drafts" :key="d.id">
          <span class="ipl-draft-id">#{{ d.id }}</span>
          <span class="ipl-draft-sup">{{ d.supplier_name || '—' }}</span>
          <span class="ipl-draft-wh">{{ d.warehouse_name || '—' }}</span>
          <span class="ipl-draft-amt">{{ fmtAmount(d.total_amount) }}</span>
          <span class="ipl-draft-date">{{ String(d.order_date || d.created_at || '').slice(0, 10) }}</span>
          <button class="btn btn-primary btn-sm" :disabled="approvingId === d.id" @click="approveDraft(d)">
            {{ approvingId === d.id ? '审核中…' : '审核' }}
          </button>
        </li>
      </ul>
    </div>

    <!-- 筛选：常用项一行 + 「更多选项」展开（对齐舟谱工具栏） -->
    <div class="card ipl-filter">
      <!-- v501：类名换成共享的 `.psi-frow` / `.psi-f` / `.psi-lb` / `.psi-*(控件)`，
           样式在 `styles/psi-list.css`（三页唯一出处）。
           🔴 关键变化：`.psi-f` 是**标签与输入框同行**（原 `.psi-f` 竖排：label 一行、
              input 一行 ⇒ 每个筛选项占两倍高度）。放不下时由 `.psi-frow` 的
              `flex-wrap:wrap` **整组换行**，不会把标签和输入框拆开。 -->
      <div class="psi-frow">
        <div class="psi-f">
          <label class="psi-lb">搜索</label>
          <input v-model.trim="f.keyword" class="input psi-kw" aria-label="搜索"
                 placeholder="单号 / 供应商 / 备注" @keyup.enter="load()" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">供应商</label>
          <select v-model.number="f.supplier_id" class="input psi-sel" aria-label="供应商" @change="load()">
            <option :value="0">全部供应商</option>
            <option v-for="s in suppliers" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">单据日期从</label>
          <input type="date" v-model="f.date_from" class="input psi-date" aria-label="单据日期从" @change="onDateManual" />
        </div>
        <div class="psi-f">
          <label class="psi-lb">至</label>
          <input type="date" v-model="f.date_to" class="input psi-date" aria-label="单据日期至" @change="onDateManual" />
        </div>
        <!-- v496：快捷时间档换**共享件** `QuickRangeChips` + `useQuickRange`
             （进销存列表页统一设计规范 §3.3；v479 P0-2 引入、v482 换全局 .chip、
             v496 连逻辑一起上提，三页共用一套口径）。
             行为不变：点一下自动填日期区间并重拉；高亮当前档；手动改日期框会清掉高亮。 -->
        <QuickRangeChips :range="quickRange" @pick="pickRange" />
        <div class="psi-fbtns">
          <button class="btn btn-ghost btn-sm" :disabled="loading" @click="load()">
            <Icon name="search" :size="14" />查询
          </button>
          <button class="btn btn-ghost btn-sm" @click="resetFilter">重置</button>
          <button class="btn btn-ghost btn-sm" :class="{ on: more }" @click="more = !more">
            更多选项<span class="psi-caret" :class="{ up: more }"></span>
          </button>
        </div>
      </div>

      <!-- v500：这一整块「更多选项」里的 8 个筛选项**全是采购单的**（来源 / 打印状态 /
           商品 / 部门 / 经办人 / 审核人 / 标记 / 创建人）—— 退货端点一个都不认，
           摆着就是「选了没反应」（FastAPI 静默忽略未声明参数 ⇒ **零报错**的假控件）。
           退货视图直接不给这一块；它用得上的「仓库」筛选由后端 v500 补上了参数，
           但那一项在下面单独出现。 -->
      <div v-if="more && !isReturn" class="psi-frow psi-frow-sub">
        <div class="psi-f">
          <label class="psi-lb">入库仓库</label>
          <select v-model.number="f.warehouse_id" class="input psi-sel" aria-label="入库仓库" @change="load()">
            <option :value="0">全部仓库</option>
            <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
          </select>
        </div>
        <div v-if="creators.length" class="psi-f">
          <label class="psi-lb">创建人</label>
          <select v-model="f.creator" class="input psi-sel" aria-label="创建人" @change="load()">
            <option value="">全部创建人</option>
            <option v-for="u in creators" :key="u.id" :value="String(u.id)">{{ u.name }}</option>
          </select>
        </div>
        <label class="check-item ipl-chk-mark">
          <input type="checkbox" v-model="f.only_marked" @change="load()" />只看已标记
        </label>
        <!-- v408（P1-3）单据来源 / 打印状态 / 商品 三个筛选。
             🔴 三者的「全部」值都是**空串**（不是 0）—— `psi.js` 的 `qs()` 会把空串、
                0、false 一律**不发**该参数，后端默认值也是空 ⇒ 语义一致。
             ⚠️ 这里**没有**「审核人」筛选 —— 不是因为没有数据：v408（P1-7）起后端
                已经记 `auditor_id` 了。是**本轮只做列不做筛**（报告只要求列），且真要加
                必须先定「审核人为空的历史单怎么筛」（占绝大多数 ⇒ 需要一个「未标注」选项）。
                见 `baseFilter()` 里的同期注释。 -->
        <div class="psi-f">
          <label class="psi-lb">单据来源</label>
          <select v-model="f.source" class="input psi-sel" aria-label="单据来源" @change="load()">
            <option v-for="o in PO_SOURCE_OPTIONS" :key="o.value || 'all'" :value="o.value">{{ o.text }}</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">打印状态</label>
          <select v-model="f.print_state" class="input psi-sel" aria-label="打印状态" @change="load()">
            <option value="">全部</option>
            <option value="printed">已打印</option>
            <option value="unprinted">未打印</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">商品</label>
          <input v-model.trim="f.product_keyword" class="input psi-sel" aria-label="商品"
                 placeholder="商品名 / 条码" @keyup.enter="load()" />
        </div>
        <!-- P1-3：部门 / 经办人 / 审核人 / 标记内容 四个筛选。全部默认空 = 不筛（与后端默认值一致）。 -->
        <div class="psi-f">
          <label class="psi-lb">部门</label>
          <select v-model.number="f.department_id" class="input psi-sel" aria-label="部门" @change="load()">
            <option :value="0">全部部门</option>
            <option v-for="d in departments" :key="d.id" :value="d.id">{{ d.name }}</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">业务员</label>
          <select v-model="f.handler" class="input psi-sel" aria-label="业务员" @change="load()">
            <option value="">全部业务员</option>
            <option v-for="u in creators" :key="u.id" :value="String(u.id)">{{ u.name }}</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">审核人</label>
          <select v-model="f.auditor" class="input psi-sel" aria-label="审核人" @change="load()">
            <option value="">全部审核人</option>
            <option value="__none__">未标注</option>
            <option v-for="u in creators" :key="u.id" :value="String(u.id)">{{ u.name }}</option>
          </select>
        </div>
        <div class="psi-f">
          <label class="psi-lb">标记内容</label>
          <input v-model.trim="f.mark" class="input psi-sel" aria-label="标记内容"
                 placeholder="标记含关键字" @keyup.enter="load()" />
        </div>
        <!-- 🔴 「只看已标记」必须留在**最后**：它的样式是 `margin-left:auto`
             （推到本行最右）。插在它后面的控件会被一起推到右侧、跟前面几项断开。 -->
        <label class="check-item ipl-chk-mark">
          <input type="checkbox" v-model="f.only_marked" @change="load()" />只看已标记
        </label>
      </div>

      <!-- v500：退货视图**自己**的「更多选项」。
           🔴 为什么单开一行而不是往上面那块里塞：上面那块整块是 `v-if="more && !isReturn"`
              （8 项全是采购单专属），塞进去的话 `isReturn` 与块条件互斥 ⇒ 永远不渲染。
           ⚠️ 只放**后端真的认**的项：`supplier_id` / `warehouse_id` / `date_*` / `keyword`
              （后端 v500 补了前两个）。不放「退货原因」独立框 —— 关键字已覆盖
              「供应商 / 原因 / 单号」，再造一个框就是又一个静默无效的控件。 -->
      <div v-if="more && isReturn" class="psi-frow psi-frow-sub">
        <div class="psi-f">
          <label class="psi-lb">退货仓库</label>
          <select v-model.number="f.warehouse_id" class="input psi-sel" aria-label="退货仓库" @change="load()">
            <option :value="0">全部仓库</option>
            <option v-for="w in warehouses" :key="w.id" :value="w.id">{{ w.name }}</option>
          </select>
        </div>
      </div>
    </div>
    </template>

    <!-- 状态页签（v498 起用**共享件** StatusTabs —— 销售 / 调拨两页同一个组件、同一套样式；
         计数来自服务端 counts：忽略状态筛选、保留其它筛选 ⇒ 切页签数字不漂移） -->
    <template #tabs>
    <StatusTabs :tabs="tabs" :model-value="f.status" @pick="pickTab">
      <!-- v510：动作组收进页签行右侧（共享件 PsiListActions），顺序 导出 → 批量操作 → 新建 → 刷新。
           排序提示经 #status 插槽保留在动作组左侧；全选/反选/打印已移除（批量走行内勾选列）。 -->
      <template #actions>
        <PsiListActions
          :export-disabled="!rows.length"
          :show-batch="!isReturn"
          :batch-items="BATCH_ACTIONS"
          :batch-open="batchOpen"
          :batch-disabled="!canUpdate"
          :show-new="canWrite"
          :new-disabled="!canWrite"
          :new-label="isReturn ? '新建采购退货单' : '新建采购单'"
          :refresh-disabled="loading"
          @export="doExport"
          @toggle-batch="toggleBatch"
          @batch-pick="pickBatch"
          @new="goNew"
          @refresh="load">
          <template #status>
            <!-- v470：排序显式提示（列被隐藏时表头指示器消失，顺序来历变看不见的状态） -->
            <span v-if="sortKey" class="psi-selinfo psi-sortinfo">
              按<b>{{ sortLabel }}</b>{{ sortDir === 'asc' ? '升序' : '降序' }}
              <button class="ipl-link" @click="clearSort">清除</button>
            </span>
          </template>
        </PsiListActions>
      </template>
    </StatusTabs>
    </template>

    <!-- v1013：`Skeleton` / 错误态 / 空态三分支已上收 `PsiListShell`（四态互斥在壳里统一），
         本页只写「有数据」这一支。空态的图标 / 文案 / 动作按钮经壳的 props 传入
         （见顶部 `empty-desc` / `empty-action-label`），退货独有的补充说明走 `#empty-extra`。 -->
    <template #notice>
    <!-- 批量结果（逐单回报：失败必须带原因，否则用户无法行动） -->
    <div v-if="lastBatch" class="ipl-result" :class="{ warn: lastBatch.fail_count }">
      <span class="ipl-rsum">
        {{ lastBatch.op_label }}：成功 <b>{{ lastBatch.ok_count }}</b> 张<template v-if="lastBatch.fail_count">，
        失败 <b class="dan">{{ lastBatch.fail_count }}</b> 张</template>
      </span>
      <ul v-if="lastBatch.fails.length" class="ipl-rlist">
        <li v-for="x in lastBatch.fails" :key="x.id">#{{ x.id }} — {{ x.reason || '未说明原因' }}</li>
      </ul>
      <button class="ipl-link" @click="lastBatch = null">知道了</button>
    </div>
    </template>

    <!-- v449：退货单**不再必须**挂原采购单（老板拍板：不选原单据 + 退货仓库可指定）。
         现在两条路都能建：
           · 直接新建 —— 选供应商 + 退货仓库，自己挑商品（走 `purchase_returns` 新通道）；
           · 从已入库的采购单转 —— 打开那张单点「转单为 → 采购退货」，服务端会给可退上限。
         🔴 v1013：这段从手写空态搬进壳的 `#empty-extra`（在 EmptyState 描述之后、按钮之前）。
            原 `v-if="canWrite && !isReturn"` 把退货页签的出口藏掉是旧口径，按钮现在由壳的
            `empty-action-label` 统一给出（canWrite 时显示「新建采购退货单」）。 -->
    <template #empty-extra>
      <p v-if="isReturn && !hasFilter && !f.status"
         style="margin-top:var(--sp-h6);font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal)">
        可以直接新建（选供应商和退货仓库，自己挑商品）；<br>
        也可以打开一张<b>已入库</b>的采购单，点「转单为 → 采购退货」（会自动带上可退数量上限）。
      </p>
    </template>

    <div class="card ipl-card">
      <div class="table-wrap">
        <table class="tbl ipl-tbl psi-tbl" :class="{ 'print-one': !!printOnly }"
               :style="{ '--psi-frz-1': LEFT_CHK + 'px', '--psi-frz-2': LEFT_SEQ + 'px', '--psi-frz-3': LEFT_FROZEN + 'px', '--psi-frz-4': LEFT_FROZEN2 + 'px' }">
          <!-- 列宽**权威来源**（本表 table-layout:fixed ⇒ 声明值即硬值）。
               左侧冻结区的 sticky 偏移（0 / 36 / 82 / 212，经 --psi-frz-N 送给全局
               .psi-frz-N，v496 上提）依赖这三个宽度不被内容撑开。
               ⛔ 别在 scoped CSS 里再给这些列写 width —— 那就是第二个真相来源。 -->
          <colgroup>
            <col :style="{ width: CHK_W + 'px' }" />
            <col :style="{ width: SEQ_W + 'px' }" />
            <col v-for="c in visibleCols" :key="'cg-' + c.key" :style="{ width: c.w + 'px' }" />
            <col v-if="!isReturn" :style="{ width: REL_W + 'px' }" />
            <col :style="{ width: OP_W + 'px' }" />
          </colgroup>
          <thead>
            <tr>
              <!-- v671：表头全选框**恢复**（v510 曾按老板口径删掉）。
                   与 v510 时代的差别是范围与三态：只作用于**当前页**，部分选中显示半选，
                   ⇒ 不会出现"点一下把看不见的几百张单都勾上"。行内勾选列行为不变。 -->
              <th class="psi-chk psi-frz psi-frz-1">
                <SelectAllCheckbox :checked="pageAllOn" :indeterminate="pageSomeOn"
                                   :disabled="!rows.length" :count="rows.length" unit="张"
                                   @toggle="toggleSelectPage" />
              </th>
              <!-- 🔴 §2.6.1「一、」：齿轮长在**序号列表头**格子里、是该格**唯一**的按钮，
                   包在 `.th-in` 里（`.th-in > .col-cfg{margin-inline:auto}` 把它拉回格子正中）。
                   ⛔ 不放工具栏、⛔ 不放别的表头列。 -->
              <th class="seq-th psi-frz psi-frz-2">
                <div class="th-in">
                  <button class="col-cfg gear" @click.stop="openColSettings" title="列设置"><Icon name="settings" :size="16" /></button>
                </div>
              </th>
              <!-- v470：可排序列 = `SORTABLE`。点击三态循环（降 → 升 → 取消），
                   由 `onSort()` 重新拉数据（**服务端排序**，不是前端对当前页重排）。
                   指示器：未排 `sort`（中性 ⇅）→ 升 `arrow-up` → 降 `arrow-down`。 -->
              <th v-for="c in visibleCols" :key="c.key"
                  :class="[{ num: c.num, 'ipl-clip': c.clip, 'ipl-sh': canSort(c),
                             'psi-frz': c.key === FIXED_FROZEN || isFrz2(c),
                             'psi-frz-3': c.key === FIXED_FROZEN, 'psi-frz-4': isFrz2(c) }]"
                  :aria-sort="ariaSortOf(c)"
                  :title="canSort(c) ? '点击排序：降序 → 升序 → 取消' : null"
                  @click="onSort(c)">{{ c.label }}<em v-if="thSum(c.key)" class="th-sum" :title="'全部 ' + summary.count + ' 张单的合计'">{{ thSum(c.key) }}</em><span v-if="canSort(c)" class="ipl-sort-ind"><Icon :name="sortInd(c.key)" :size="14" /></span></th>
              <th v-if="!isReturn" class="ipl-c-rel">关联</th>
              <th class="ipl-c-op">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="r.id"
                :class="{ 'print-target': printOnly === r.id, 'psi-on': selected.includes(r.id) }">
              <td class="psi-chk psi-frz psi-frz-1">
                <label class="cb-hit"><input type="checkbox" :value="r.id" v-model="selected" /></label>
              </td>
              <!-- §2.6.1「二、」：序号 = 服务端分页 ⇒ 必须 `offset + i + 1`（写 i+1 第 2 页会从 1 重来） -->
              <td class="seq-cell psi-frz psi-frz-2"><span class="seq-num">{{ offset + i + 1 }}</span></td>
              <td v-for="c in visibleCols" :key="c.key"
                  :class="[{ num: c.num, 'ipl-clip': c.clip,
                             'psi-frz': c.key === FIXED_FROZEN || isFrz2(c),
                             'psi-frz-3': c.key === FIXED_FROZEN, 'psi-frz-4': isFrz2(c) }]">
                <template v-if="c.key === 'order_no'">
                  <!-- 🔴 v500：**只有采购单**给详情链接。退货行是 `purchase_returns` 的行，
                       它的 id 与 `purchase_orders.id` 是**两套编号空间** —— 沿用旧链接会
                       跳到「另一张不相干的采购单详情页」（#3 可能是任意一张单，零报错）。
                       退货单目前没有详情页 ⇒ 只显示编号文本（不发明假链接）。 -->
                  <template v-if="isReturn">{{ r.order_no || ('#' + r.id) }}</template>
                  <a v-else class="ipl-link strong" @click.prevent="go('/inventory/purchase/' + r.id)"
                     :href="'#/inventory/purchase/' + r.id">{{ r.order_no || ('#' + r.id) }}</a>
                  <span v-if="r.mark" class="ipl-mark" :title="'标记：' + r.mark">
                    <Icon name="target" :size="14" />
                  </span>
                </template>
                <template v-else-if="c.key === 'status'">
                  <!-- v500：状态文案/配色随视图（退货单的 confirmed = 已过账，见 PR_STATUS） -->
                  <span class="tag" :class="tagOf(STATUS_MAP, r.status)">{{ textOf(STATUS_MAP, r.status) }}</span>
                </template>
                <template v-else-if="c.key === 'source'">
                  <span v-if="r.source" class="tag" :class="tagOf(PO_SOURCE, r.source)">{{ textOf(PO_SOURCE, r.source) }}</span>
                  <span v-else>—</span>
                </template>
                <template v-else-if="MONEY_COLS.includes(c.key)">{{ moneyCell(r, c.key) }}</template>
                <template v-else-if="c.key === 'expected_date'">
                  <span>{{ cellVal(r, 'expected_date') }}</span><span v-if="isOverdue(r)" class="ipl-overdue" title="已超过预计到货日期仍未入库">逾期</span>
                </template>
                <template v-else>{{ cellVal(r, c.key) }}</template>
              </td>
              <!-- v470 关联单据穿透。入口都**不新开页面**：
                   「入库 / 货款」是采购单详情页的**派生 tab**（`?tab=`）。
                   ⛔ 退货单视图（isReturn）不给这一列：那些行本身就是退货单，没有"下游"。
                   v678：「退货」**移进操作列的 ⋯ 菜单** —— 三个两字链接在 108px 列里
                   必然换行（实测 2 行 ⇒ 行高 48.6px），而它本质是「对这张单发起退货」的
                   **动作**（跳的是退货建单页 `?from_po=`），不是"查看下游"，归到操作列才顺。 -->
              <td v-if="!isReturn" class="ipl-c-rel">
                <div class="ipl-rel">
                  <a class="ipl-link" :href="'#/inventory/purchase/' + r.id + '?tab=inbound'"
                     @click.prevent="go('/inventory/purchase/' + r.id + '?tab=inbound')">入库</a>
                  <a class="ipl-link" :href="'#/inventory/purchase/' + r.id + '?tab=payments'"
                     @click.prevent="go('/inventory/purchase/' + r.id + '?tab=payments')">货款</a>
                </div>
              </td>
              <td class="ipl-c-op">
                <!-- v678：外面最多 2 个主操作，其余进 ⋯。
                     🔴 之前是「6 个按钮全靠 flex-wrap 换行」⇒ 2 行 ⇒ 行高 32.8→43。
                        现在外面固定单行（`.ipl-op` 不再 wrap），换行这件事从根上没有了。 -->
                <div class="ipl-op">
                  <button v-for="a in (rowActMap[r.id] || NO_ACT).inline" :key="a.key"
                          class="ipl-op-btn" :class="{ danger: a.danger }"
                          :disabled="a.disabled" :title="a.title || null"
                          @click.stop="onRowAction(a.key, r)">{{ a.text }}</button>
                  <!-- ⋯ 只在**真的还有剩下的**动作时才渲染（否则是个空菜单＝死按钮） -->
                  <RowMoreMenu v-if="(rowActMap[r.id] || NO_ACT).more.length"
                               :items="(rowActMap[r.id] || NO_ACT).more" label="更多操作"
                               @pick="k => onRowAction(k, r)" />
                </div>
              </td>
            </tr>
          </tbody>
          <!-- 合计行**跟随列设置**：每个可见列都出一格，金额列落值、其余留空。
               写死 colspan 会在列被隐藏/重排后错位（原来就是 colspan="8" / "6"）。 -->
          <tfoot>
            <tr>
              <td :colspan="2" class="ipl-ft-lb psi-frz psi-frz-1">总计</td>
              <td v-for="c in visibleCols" :key="'ft-' + c.key"
                  :class="[{ num: c.num, 'ipl-ft-num': MONEY_COLS.includes(c.key),
                             'psi-frz': c.key === FIXED_FROZEN || isFrz2(c),
                             'psi-frz-3': c.key === FIXED_FROZEN, 'psi-frz-4': isFrz2(c) }]">
                <!-- v500：退货视图的「退货金额」合计读 `summary.return_amount`
                     （PO 那份键名是 `order_amount`；两个视图各自的后端字段，不混用）。
                     v1007（0-2）：一律走 `ftMoney` —— 空结果 / 取不到数显示 `—`，
                     不再让 `fmtMoney(undefined)` 吐出「合计 ¥0.00」这个假数。 -->
                <template v-if="c.key === 'total_amount'">{{ ftMoney(isReturn ? summary.return_amount : summary.order_amount) }}</template>
                <template v-else-if="c.key === 'received_amount'">{{ ftMoney(summary.received_amount) }}</template>
                <template v-else-if="c.key === 'paid_amount'">{{ ftMoney(summary.paid_amount) }}</template>
                <template v-else-if="c.key === 'unpaid'">{{ ftMoney(summary.unpaid_amount) }}</template>
                <!-- 「退货金额」列（采购单视图，逐行是 `return_total`）：后端没有这一列的合计 ⇒
                     显式 `—`。留空会被读成「合计是 0」。 -->
                <template v-else-if="c.key === 'return_amount'">—</template>
              </td>
              <td v-if="!isReturn" class="ipl-c-rel"></td>
              <td class="ipl-c-op"></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- v501：分页器换共享件 `PsiPager`（与销售 / 调拨两页同一条；样式在
           `psi-list.css` 的 `.psi-pager`）。**只有结构与样式换了**：`total` /
           `pageNums` / `pageCount` 仍由本页 computed 算，翻页仍走本页 `goPage`
           （要发请求），每页条数候选仍是本页 `PAGE_SIZES`（刻意不与销售统一 ——
           那是各页既有能力，不是样式）。 -->
      <PsiPager :total="total" :from="pageFrom" :to="pageTo" :page="page"
                :page-nums="pageNums" :page-count="pageCount"
                :limit="limit" :sizes="PAGE_SIZES"
                @go="goPage" @size="onSize" />
    </div>

    <!-- v1013（阶段 2-1）：列设置改接**全站共享件** `ColMenuPanel`。
         迁入前本页是**第二份实现**（自绘 Teleport + 自己再解一遍 useColDraft + 自己的开合逻辑），
         与共享件同源不同步：v881 的草稿制、v1008 的冻结列当时都得在两处各改一遍。
         🔴 本页比共享件多的能力**全部走 props / 插槽注入**，没有复制面板代码：
            · `#name-extra` —— 自定义字段行内的「改名 / 删除」（服务端字段，别处没有）
            · `#extra`      —— 「新增字段 / 恢复默认（顺序与冻结列）」整块
            · `is-default-on` —— 本页可选列**默认收起**（`on === true` 才显示），
                                与共享件「默认全开」相反；不注入的话「恢复默认勾选」会把列全勾上
            · `note`        —— 说明文案要额外交代自定义字段与「恢复默认」也是即时的
         ⛔ 不传 `on-reset-layout`：本页「恢复默认」同时重置顺序+显隐+冻结并弹 toast，
            与共享件那个只重置布局的按钮不是一件事，传了底栏会多出第二个按钮。 -->
    <ColMenuPanel
      ref="colMenuRef"
      :col-list="menuCols"
      :is-visible="isColVisible"
      :toggle-col="toggleCol"
      :reset-cols="resetCols"
      :col-order="colOrder"
      :frozen-key="frozenKey"
      :freeze-keys="FREEZE_KEYS"
      :fixed-frozen="FIXED_FROZEN"
      :on-reorder="onColDrop"
      :on-freeze="toggleFreezeCol"
      :is-default-on="isDefaultColOn"
      :note="COL_SET_NOTE"
    >
      <!-- 自定义字段的改名 / 删除长在**它自己那一行**里 —— 本页没有表头右键菜单，
           面板是列管理唯一的家（§2.6.1 也不许往工具栏加按钮）。
           🔴 作用域里的 `col` 就是该行那一条列定义；按 `col.custom` 决定画不画按钮。 -->
      <template #name-extra="{ col }">
        <template v-if="col.custom">
          <input v-if="renameKey === col.key" :ref="setRenameEl" v-model.trim="renameVal"
                 class="ipl-cm-in" placeholder="字段名称（≤12 字）" maxlength="12"
                 @click.stop @keyup.enter="applyRename(col.key)" @keyup.esc="cancelRename" />
          <template v-else>
            <button class="ipl-cm-i" title="改字段名（已经填过的值不受影响）"
                    @click.stop="startRename(col.key)">改名</button>
            <button v-if="canDelCol" class="col-menu-del" title="删除字段（连同所有单据上已填的值）"
                    @click.stop="delField(col.key)"><Icon name="close" /></button>
          </template>
        </template>
      </template>

      <template #extra>
        <div class="col-set-extra">
          <div class="cm-sec-t">自定义字段（即时生效）</div>
          <!-- v415（P2-7）新增入口。
               🔴 读定义失败时**不给表单**，只说明原因 —— 判据全在服务端，读不到定义时
                  新增必然失败，让用户在一个注定失败的表单上填东西是不诚实的。
               🔴 这里建的是**服务端字段**（稳定 key、所有单据共用、换设备还在），
                  不是往当前表格里插一列本地列。 -->
          <div class="cs-blk">
            <span v-if="!defsOk" class="ipl-cm-err" :title="defsErr">
              字段配置没读到，暂时不能新增（{{ defsErr || '原因未知' }}）
            </span>
            <template v-else-if="addOpen">
              <input ref="addEl" v-model.trim="addName" class="ipl-cm-in" maxlength="12"
                     placeholder="字段名称（≤12 字）" @keyup.enter="applyAddField" @keyup.esc="cancelAddField" />
              <select v-model="addType" class="ipl-cm-sel" aria-label="字段类型">
                <option value="text">文本</option>
                <option value="number">数字</option>
              </select>
              <button class="btn btn-xs btn-ghost" :disabled="addBusy" @click="applyAddField">
                {{ addBusy ? '提交中…' : '确认' }}
              </button>
              <button class="btn btn-xs btn-ghost" @click="cancelAddField">取消</button>
            </template>
            <button v-else-if="canAddCol" class="btn btn-xs btn-ghost" @click="startAddField">新增字段</button>
          </div>
          <div class="cs-blk">
            <button class="btn btn-ghost btn-xs" @click="resetCols">恢复默认（顺序与冻结列）</button>
          </div>
        </div>
      </template>
    </ColMenuPanel>

    <!-- 批量操作的输入/确认浮层（标记内容 / 备注内容 / 危险动作确认） -->
    <div v-if="dlg.open" class="ipl-mask" @click.self="closeDlg">
      <div class="card ipl-dlg">
        <div class="ipl-dlg-hd">{{ dlg.title }}</div>
        <p v-if="dlg.msg" class="ipl-dlg-msg">{{ dlg.msg }}</p>
        <input v-if="dlg.needInput" v-model="dlg.value" class="input"
               :placeholder="dlg.ph" @keyup.enter="runDlg" />
        <div class="ipl-dlg-ft">
          <button class="btn btn-ghost btn-sm" :disabled="dlg.busy" @click="closeDlg">取消</button>
          <button class="btn btn-primary btn-sm" :disabled="dlg.busy" @click="runDlg">
            {{ dlg.busy ? '处理中…' : '确定' }}
          </button>
        </div>
      </div>
    </div>
  </PsiListShell>
</template>

<script setup>
/* 采购单列表 —— 数据源：`GET /api/psi/purchase-orders`（v403 重塑，对齐舟谱采购订单列表）。
   ------------------------------------------------------------------
   🔴 状态一律走 `psiLabels` 的中文映射，**不许出现 `received`/`draft` 这类英文值**。

   🔴 v403 三处**不能靠前端凑**的地方（都由服务端给）：
     1. 状态页签的计数 = 后端 `counts`。它**忽略状态筛选、保留其它筛选** ——
        前端拿当前页数据数一遍的话，切页签时所有数字会跟着变，页签就没意义了。
     2. 「采购单 / 采购退货单」的排除 = 后端 `exclude_status`。旧做法是
        **先分页再从当页 filter 掉 returned** ⇒ 每页少几行、`total` 对不上、翻页跳记录。
        服务端分页 + 客户端过滤必然错位，排除必须在 SQL 里做。
     3. 底部合计 = 后端 `summary`（对**全部匹配行**求和，不是只算当前页）。

   🔴 `has_items=false`（历史舟谱导入单只落了表头）的行：「订单数量 / 入库金额 / 未结款」
      是**真没有数据**，显示 `—` 而不是 `0` —— 后者会被读成「入库了 0 元、一分没欠」，
      是把「不知道」伪装成「是 0」。但「已结款」不躲：`paid_amount` 是库里的真实值，
      0 就是 0，藏起来反而会掩盖一笔真实付款。 */
import PsiListShell from '../../components/PsiListShell.vue'
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Icon from '../../components/Icon.vue'
import { psiApi } from '../../api/psi'
import { canDo, toast, confirm } from '../../store'
import { PO_STATUS, PO_SOURCE, PO_SOURCE_OPTIONS, textOf, tagOf, fmtMoney, fmtAmount } from '../../constants/psiLabels'
/* v449：采购侧的两个独立建单页路径（`legacyPurchasePath(kind)` 只做一次判据 ——
   改判据只改 `docTypes.js` 一处，不在这里再抄一遍 `kind === 'return'`）。 */
import { legacyPurchasePath } from './new/docTypes.js'
import { downloadCsv, localDateStamp } from '../../utils/csv'
import { printDocument } from '../../utils/printDoc.js'
/* v408：列设置菜单的开合与定位走**唯一实现**（UI-SPEC §2.6.1「三、」）。
   本页与 `/forecast` 同属齿轮宿主白名单（§2.6.1「五、D」）⇒ 共用同一份契约，不另写一份。 */
// v411（P2-4）：列设置云端持久化。此前只在 localStorage ⇒ 换设备 / 清缓存即丢且零提示。
import { useColPrefs } from '../../composables/useColPrefs.js'
/* v415（P2-7）采购单自定义字段。**列清单不再只有上面那张静态表** ——
   用户自建的字段由服务端注册表下发（唯一源 = `server/db/queries/forecast_columns.py`）。
   归一（服务端定义 → 与 `PO_COLS` 逐字同形的列定义）与取值（`r.extra[key]`）抽在
   composable 里，因为**列表页 / 新建页 / 详情页三处都要**用；
   在页面里各抄一份就是"同一条规则抄多份 ⇒ 漏抄那份出错"（本仓一类专项缺陷）。 */
import { usePurchaseCustomFields, extraVal } from '../../composables/purchaseCustomFields.js'
/* v496：快捷时间档改**共享件**（进销存列表页统一设计规范 §3.3）——
   芯片（组件）与档位逻辑（composable）一起上提，采购 / 销售 / 调拨三页共用一套口径。
   v479 引入本页、v482 把私有 .ipl-qbtn 换成全局 .chip，本轮连日期算法一并收编。 */
import { useQuickRange } from '../../composables/useQuickRange.js'
import QuickRangeChips from '../../components/QuickRangeChips.vue'
/* v498：状态页签改共享件（`StatusTabs.vue`）—— 销售 / 调拨两页 v498 起换成同一条页签条，
   三页共用同一份结构与样式（`.psi-tabs` / `.psi-tabn` 在 psi-list.css）。 */
import StatusTabs from '../../components/StatusTabs.vue'
/* v501：分页器改共享件（采购 / 销售 / 调拨三页同一条；`.psi-pager` 在 psi-list.css）。
   分页算法与每页条数候选仍留在本页 —— 共享件只搬结构与样式。 */
import PsiPager from '../../components/PsiPager.vue'
/* v1013（阶段 2-1）：列设置面板改用**全站共享件**（此前本页是第二份自绘实现）。
   与 20 个表格页同一份皮肤 / 草稿状态机 / 开合逻辑；本页的差异全部走 props + 插槽。 */
import ColMenuPanel from '../../components/ColMenuPanel.vue'
/* v510：列表动作组改共享件（导出 → 批量操作 → 新建 → 刷新；收进页签行右侧）。
   顺序与「全选/反选/打印移除」是老板口径；批量菜单项仍由本页 BATCH_ACTIONS 提供。 */
import PsiListActions from '../../components/PsiListActions.vue'
/* v671：表头全选（三态）全站统一件 —— 原型是本期预报 v615 那颗。
   ⚠️ v510 曾按老板口径把表头全选框删掉，本轮按最新口径恢复：
   范围 = **当前页**（不是全表），半选态明确"只勾了一部分"，不再有"全表全选"的误伤。 */
import SelectAllCheckbox from '../../components/SelectAllCheckbox.vue'
/* v678：行内「更多操作」菜单（⋯）—— 共享件（采购 / 销售 / 调拨 / 仓库各列表同一套）。
   🔴 为什么必须有它：本页操作列最多 5 个按钮（编辑/审核/取消/打印/复制）+ 关联列 3 个链接，
      靠 `flex-wrap` 挤成两行 ⇒ 行高 32.8 → 43~48.6px。详见 `.ipl-op` 处注释。 */
import RowMoreMenu from '../../components/RowMoreMenu.vue'

const router = useRouter()
const route = useRoute()

/* 🔴 v395（2026-10-08）：侧栏「采购单 / 采购退货单」是**同一条 path、不同 query**，
   这里必须读 URL 预置筛选，否则点哪个进去都一样 ⇒ 入口就是假的。
   · `kind=return` → 只看已退货（`status='returned'`）；
   · `kind=order`  → 服务端**排除**已退货（`exclude_status='returned'`）。

   🔴 **必须是 computed + watch，不能在 setup 里取一次常量**（v403 真机探针抓出来的）：
   两个入口共用同一条路由记录 ⇒ 互相切换时 vue-router **复用同一个组件实例**（不会重跑
   `setup`）。写成一次性常量的话，从「采购单」点到「采购退货单」，`kind` 变了而页面纹丝不动
   —— 显示的还是上一批数据，且**零报错**。所以这里用 computed 跟随，并用 watch 重置筛选后重拉。 */
const kind = computed(() => String((route.query && route.query.kind) || ''))
const isReturn = computed(() => kind.value === 'return')
const excludeReturned = computed(() => kind.value === 'order')

const loading = ref(true)
const err = ref('')
const rows = ref([])
const total = ref(0)
const summary = ref({ order_amount: 0, received_amount: 0, paid_amount: 0, unpaid_amount: 0, count: 0 })
const counts = ref({})
const suppliers = ref([])
const warehouses = ref([])
const creators = ref([])
const departments = ref([])

const limit = ref(20)
const offset = ref(0)
/* v501：`jumpTo` 删除 —— 「跳至」输入框的状态随分页器搬进共享件 `PsiPager`（见 goPage 附近注释）。 */
const selected = ref([])
/* ---- v671：表头全选（范围 = 当前页） ----
   `selected` 装的是 id，理论上可跨页；但 L1323 换页/换筛选时会清空，
   所以实际上它恒等于「当前页里被勾上的那些」。这里仍按「当前页」口径写，
   是为了在换页清空那天被改掉时也不会误伤别的页（加只加本页、去只去本页）。 */
const pageIds = computed(() => rows.value.map(r => r.id))
const pageAllOn = computed(() => pageIds.value.length > 0 && pageIds.value.every(id => selected.value.includes(id)))
const pageSomeOn = computed(() => !pageAllOn.value && pageIds.value.some(id => selected.value.includes(id)))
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
const more = ref(false)
const batchOpen = ref(false)
const lastBatch = ref(null)
const printing = ref(false)
const printOnly = ref(0)
const busyOp = ref(false)

const PAGE_SIZES = [20, 50, 100]

/* ══════════════════════════════════════════════════════════════════════════
   列设置（UI-SPEC **§2.6.1「列设置入口与序号列」**）
   ──────────────────────────────────────────────────────────────────────────
   🔴 规范契合点（逐条对应 §2.6.1）：
     「一、」齿轮 = `<button class="col-cfg gear">` + `<Icon name="settings"/>`（线性，**不是** emoji），
            长在**序号列表头**的 `.th-in` 里、是该格**唯一**按钮；⛔ 不放工具栏。
     「二、」序号列 = `.seq-th` / `.seq-cell` / `.seq-num`（样式唯一源在 variables.css），
            取值 `offset + i + 1`（服务端分页 ⇒ 必须跨页连续）；**不在列清单里**（不可隐藏/拖序/删除）。
     「三、」面板 = `.col-menu` + `.col-menu-list` + `.col-menu-reset`，`position:fixed` 且位置与限高
            由 `useColMenu`（共享件）按齿轮 `getBoundingClientRect()` **现算** —— 不写死 top/left。
     「五、D」宿主页白名单 = `/forecast`（v400 基准）＋ `/inventory/purchase`（v408 起）。
   ──────────────────────────────────────────────────────────────────────────
   🔴 为什么列宽写在**这里**而不是 CSS 里：本表 `table-layout:fixed`，宽度权威来源只能是
      `<colgroup>`（`colW()/c.w`）。CSS 里再写一份 `width` 就是**第二个真相来源**，改一处必然漂移。
      左侧冻结区的 sticky 偏移（0 / 36 / 82）也依赖这三个宽度是**硬值**，不能靠内容撑。

   `on` = 默认是否显示。**默认集 = v403 原有的 15 列** ⇒ 改造前后默认观感零变化；
   新增列（数据早已在库，P0-1 是「后端零改动」）默认**收起**，由用户按需勾选 ——
   对应报告「✗ 明确不做」第 2 条：**不硬编码满列**（满列会让表格失去节奏）。
   ══════════════════════════════════════════════════════════════════════════ */
const PO_COLS = [
  // —— v403 已有的 15 列（`on: true` = 默认显示）——
  { key: 'order_no',          label: '单据编号',   w: 130, on: true },
  { key: 'supplier',          label: '供应商',     w: 150, on: true, clip: true },
  { key: 'supplier_category', label: '供应商类别', w: 96,  on: true, clip: true },
  { key: 'qty',               label: '订单数量',   w: 104, on: true, num: true },
  { key: 'warehouse',         label: '仓库',       w: 88,  on: true },
  { key: 'status',            label: '状态',       w: 84,  on: true },
  { key: 'total_amount',      label: '订单金额',   w: 104, on: true, num: true },
  { key: 'received_amount',   label: '入库金额',   w: 104, on: true, num: true },
  { key: 'paid_amount',       label: '已结款',     w: 96,  on: true, num: true },
  { key: 'unpaid',            label: '未结款',     w: 96,  on: true, num: true },
  // —— P1-5（采购退货单列表）退货金额列：数据来自后端 `return_total`（该单对应退货记录的合计）。
  //   🔴 `returnOnly: true` ⇒ 只在「采购退货单」视图出现（普通采购单没有退货金额概念，
  //      强行显示只会造成满屏 ¥0.00 的假象）；`on` 缺省收起，由 visibleCols 强制在退货视图显示。
  { key: 'return_amount',     label: '退货金额',   w: 104, num: true, returnOnly: true },
  { key: 'audit_time',        label: '审核时间',   w: 108, on: true },
  { key: 'order_date',        label: '单据日期',   w: 108, on: true },
  { key: 'creator_name',      label: '创建人',     w: 84,  on: true },
  { key: 'note',              label: '备注',       w: 150, on: true, clip: true },
  { key: 'print_count',       label: '打印数',     w: 64,  on: true, num: true },
  // —— v408 新增 4 列：数据**早已在库**（`source`/`created_at`/`expected_date`/`mark`），
  //    列表接口 `SELECT po.*` 已回 ⇒ **后端零改动**。默认收起（`on` 缺省 = false），用户自选。
  { key: 'source',            label: '单据来源',   w: 90 },
  { key: 'created_at',        label: '创建时间',   w: 108 },
  { key: 'expected_date',     label: '预计到货',   w: 108 },
  { key: 'mark',              label: '标记',       w: 90,  clip: true },
  // —— v408（P1-7）再补 2 列：入库时间 / 审核人 ——
  //    ⚠️ 两者**都不是**「后端零改动」：
  //      · `received_at`（P0-6 加的列）`SELECT po.*` 已带 ⇒ 这列本身后端零改动；
  //      · `auditor_name` 是**端点层解析出来的**（库里只存 `auditor_id`），且 `auditor_id`
  //        是 P1-7 才加的列 + 两个 approve 调用方才开始传人 ⇒ **前端依赖后端本次改动**。
  //    ⚠️ 因此老后端（未部署 P1-7）上这两列**恒为 `—`** —— 这是可降级的，不是崩溃：
  //       `colText` 对缺值一律返回 `''`，界面显示 `—`（本仓铁律：**「没有」≠「是零」**）。
  //    默认收起：沿用本文件既定规则（新增列默认收起，不硬编码满列）。
  { key: 'received_at',       label: '入库时间',   w: 108 },
  { key: 'auditor_name',      label: '审核人',     w: 84 },
  // —— v481（P2-①）：列表「参考金额」= 按参考成本价(products.purchase_price)估算的整单成本。
  //    🔴 与详情页「参考成本价」逐行展示**同一口径**（库里同一列 products.purchase_price），
  //      只是列表是订单级汇总、详情页是逐行展示。依赖本次后端改动（列表聚合子查询 `ref_amount`）；
  //      老后端上恒为 `—`（可降级，不是崩溃）。默认收起：新增列默认收起，不硬编码满列。
  { key: 'ref_amount',        label: '参考金额',   w: 104, num: true },
  // —— v410（P2-3）再补 4 列：最后操作人/时间、最后打印人/时间 ——
  //    ⚠️ **全部依赖本次后端改动**（不像 v408 那 4 列是「后端零改动」）：
  //      · `last_op_at` / `last_print_at` 是 v410 新加的列；
  //      · `last_op_name` / `last_print_name` 是端点层现解析出来的（库里只存 id）。
  //    ⇒ 老后端（未部署 v410）上这四列**恒为 `—`**。这是**可降级**的，不是崩溃：
  //      `colText` 对缺值一律返回 `''`，界面显示 `—`（本仓铁律：**「没有」≠「是零」**，
  //      不许显示 `0` 也不许显示当前时间充数）。
  //    🔴 为什么「最后打印」与「打印数」是两列而不是合并：打印数只答「打过几次」，
  //      答不出「谁打的、什么时候打的」—— 老板真正要的是后者（"小李到底打没打"）。
  //    默认收起：沿用本文件既定规则（新增列默认收起，不硬编码满列）。
  { key: 'last_op_at',        label: '最后操作时间', w: 108 },
  { key: 'last_op_name',      label: '最后操作人',   w: 96 },
  { key: 'last_print_at',     label: '最后打印时间', w: 108 },
  { key: 'last_print_name',   label: '最后打印人',   w: 96 },
]
/* ══════════════════════════════════════════════════════════════════════════
   v500：采购退货单视图的**独立列集**
   ──────────────────────────────────────────────────────────────────────────
   🔴 为什么退货视图不能复用 `PO_COLS`：v500 起它查的是**真退货表** `purchase_returns`
      （此前查 `purchase_orders.status='returned'` —— 那个 `returned` **全系统无人写**
      ⇒ 该入口一直是空的）。两张表的字段集合**根本不同**：
        · 退货单没有「订单数量 / 入库金额 / 已结款 / 未结款 / 预计到货 / 打印数 / 来源」；
        · 退货单有「退货原因 / 关联采购单 / 退货仓库」这些采购单没有的东西。
      硬套 `PO_COLS` 的结果就是满屏 `—` 与 `¥0.00` —— 本仓铁律：**「没有」≠「是零」**，
      显示 ¥0.00 是**编数**，比留空更糟（老板会拿它去对账）。
   🔴 两套列共用**同一套机制**（列设置 / 冻结 / 拖序 / 导出 / 自定义字段面板），
      只是"列的清单"随视图切换 ⇒ 不新造第二套实现，避免两处漂移。
   ⚠️ 自定义字段（`usePurchaseCustomFields`）的作用域是**采购单**，退货视图**不带**它们：
      那些值住在 `purchase_orders.extra_json`，退货行上没有 `extra` ⇒ 恒为 `—`（假象）。
   ══════════════════════════════════════════════════════════════════════════ */
/* v500：采购退货单的状态档（真退货表 `purchase_returns` 只有这两档）。
   🔴 为什么**不**复用 `PO_STATUS`：同一个 `confirmed` 在两张表里是两件事 ——
      采购单的「已确认」= 还没入库；退货单的「已过账」= 库存已扣、应付已冲。
      共用一个文案表 ⇒ 老板会把"货已经退回去了"读成"刚下单"（静默的业务误读）。 */
const PR_STATUS = { draft: '草稿', confirmed: '已过账' }
/** 当前视图的状态文案表（模板与 `colText` 共用，不写两份）。 */
const STATUS_MAP = computed(() => (isReturn.value ? PR_STATUS : PO_STATUS))
const PR_COLS = [
  { key: 'order_no',     label: '退货单号',   w: 140, on: true },
  { key: 'supplier',     label: '供应商',     w: 150, on: true, clip: true },
  { key: 'warehouse',    label: '退货仓库',   w: 100, on: true },
  { key: 'total_amount', label: '退货金额',   w: 104, on: true, num: true },
  { key: 'status',       label: '状态',       w: 88,  on: true },
  { key: 'order_date',   label: '单据日期',   w: 108, on: true },
  // `src_order_no` = 关联采购单号（挂在某张采购单上的退货才有；独立退货单为空 ⇒ 显示 —）。
  { key: 'src_order_no', label: '关联采购单', w: 140, on: true },
  { key: 'reason',       label: '退货原因',   w: 150, on: true, clip: true },
  { key: 'department',   label: '部门',       w: 88 },
  { key: 'audit_time',   label: '审核时间',   w: 108, on: true },
  { key: 'note',         label: '备注',       w: 150, clip: true },
  { key: 'created_at',   label: '创建时间',   w: 108 },
]
/** 当前视图的静态列清单（采购单 / 采购退货单两套）。一切"默认"都走它。 */
const BASE_COLS = computed(() => (isReturn.value ? PR_COLS : PO_COLS))
/** 列设置的本地缓存键**按视图分开**：两套列的 key 集合不同，共用一个键会互相覆盖
    （在采购单页拖好列 → 切到退货页存一份 → 切回采购单时顺序被退货那份冲掉，零报错）。 */
function colStorageKey () {
  return isReturn.value ? 'hergent_purchase_return_cols_v1' : 'hergent_purchase_cols_v1'
}

/* ══ v415（P2-7）自定义字段：列清单 = 静态 21 列 ＋ 服务端下发的自定义列 ══════════
   🔴 「字段的定义」权威在**服务端**（`db/queries/forecast_columns.py`，采购单作用域）。
      前端不造 key、不存定义、也不在本地留一份"哪些字段存在"的判据 ——
      本地造 key（`cust_xxx`）只活在这台浏览器，服务端引用不到，换设备后这一列连同
      它上面的数据一起消失（报单矩阵 v161 之前就是这个行为）。
   🔴 归一后的自定义列与 `PO_COLS` 的项**逐字同形**（`{key,label,w,num,clip,custom}`）
      ⇒ 下面所有"列"的判断（可见性 / 顺序 / 宽度 / 取值 / 导出）**不需要为自定义列分叉**。
      唯一的差别是 `custom:true`（面板里可改名 / 可删）与 `on:false`（默认收起）。
   ⚠️ 读定义失败时 `defsOk=false`：已渲染的列**不清空**（降级但可用），
      但「新增字段」入口会**藏起来并说明原因** —— 判据是服务端的，读不到就不能让用户
      在一个必然失败的表单上填东西（fail-closed）。
   ══════════════════════════════════════════════════════════════════════════ */
const {
  defs: customDefs, ok: defsOk, err: defsErr,
  loadDefs, addField, renameField, removeField,
} = usePurchaseCustomFields()
/** 全部列（静态在前、自定义在后）。**列的一切判断都走它**，不再直接读 `PO_COLS`。
    🔴 v500：静态部分随视图在 `PO_COLS` / `PR_COLS` 之间切换；退货视图**不并**自定义列
       （作用域是采购单，见 `PR_COLS` 上方注释）。 */
const ALL_COLS = computed(() => BASE_COLS.value.concat(isReturn.value ? [] : customDefs.value))
const colMap = computed(() => Object.fromEntries(ALL_COLS.value.map(c => [c.key, c])))
/** 新增字段 = `inventory` 模块的 create；删字段会**连带清掉**所有单据上的值 ⇒ 用 delete 轴。 */
const canAddCol = computed(() => canDo('inventory', 'create'))
const canDelCol = computed(() => canDo('inventory', 'delete'))

/* 左侧**固定冻结区**（§2.6.1「二、」的冻结约定 + Forecast 的「固定列强制归位」）：
   复选框列 → 序号列 → 单据编号列。三者恒可见、恒冻结，偏移是硬值。
   ⛔ 单据编号不可隐藏：藏了它这张表就只剩金额，无法定位单据（行操作「打印 / 复制」也随之失去锚点）。 */
const CHK_W = 36
const SEQ_W = 46
/* v678：152 → 128。依据（真机实测文本宽，13px 字）：编辑/审核/打印/复制 = 26px，
   反审核 = 39px，⋯ 按钮 = 18px，`.ipl-op` 间距 6px ⇒ 最宽组合
   「反审核 + 打印 + ⋯」= 39+6+26+6+18 = 95px。
   🔴 必须按**宽松密度**（`td` padding 10px 14px）核算，不能按紧凑档：
      内容宽 = 128 − 28 = 100 ≥ 95 ✓（紧凑档 padding 2px 8px ⇒ 112，更宽松）。
      首版按紧凑档量出 96 就定了 124，宽松档会差 3px ⇒ 横向溢出、被 `overflow:hidden`
      静默裁掉半个 ⋯（v678 自查发现，教训：**内容宽要按最不利的那个密度算**）。
   ⚠️ 若把主操作放到 3 个（或这里再收窄），先跑 `tests/row-more-menu.contract.mjs` 的
      「单行不溢出」判据 —— 挤不下时 `nowrap` 会**横向溢出**（看得见），
      而不是换行涨行高（隐蔽），这正是 v678 要的可观测性。 */
const OP_W = 128
/* v470 关联单据穿透列（**仅采购单视图**出现，退货单视图无"下游"可言）。
   v678：108 → 96。「入库 / 货款」两个两字链接 = 26+10+26 = 62px ≤ 内容宽 68（96 − 14×2）；
   第三个「退货」已移进操作列 ⋯（三个链接要 90px+，塞不进且会静默裁字）。 */
const REL_W = 96
const FIXED_FROZEN = 'order_no'
const LEFT_CHK = 0
const LEFT_SEQ = CHK_W                                  // 36
const LEFT_FROZEN = CHK_W + SEQ_W                       // 82
const LEFT_FROZEN2 = CHK_W + SEQ_W + 130                // 212 = 82 + 单据编号列宽
/** 「冻结列」下拉的可选项 —— 只列语义上值得左侧常驻的列（金额/日期冻结意义不大）。 */
const FREEZE_OPTIONS = [
  { key: 'none', label: '不冻结' },
  { key: 'supplier', label: '供应商' },
  { key: 'supplier_category', label: '供应商类别' },
  { key: 'source', label: '单据来源' },
  { key: 'warehouse', label: '仓库' },
  { key: 'status', label: '状态' },
  { key: 'note', label: '备注' },
]

/* ══ v1013（阶段 2-1）列设置面板：改用全站共享件 `ColMenuPanel` ════════════════
   面板本体（皮肤 / 草稿状态机 / 开合与 Esc / 遮罩）不再由本页持有 —— 本页只留
   「列数据 + 三处差异化注入」（默认勾选口径、说明文案、自定义字段插槽）。
   🔴 这不是重构洁癖：此前同一套面板有**两份实现**，v881（草稿制）与 v1008（冻结列）
      每次都得在两处各改一遍，漏一处就是"这页的保存按钮不生效"这类幽灵缺陷。
   ══════════════════════════════════════════════════════════════════════════ */
const colMenuRef = ref(null)
/** 齿轮入口（契约不变）：面板自己拍快照 + 管开合，这里只透传点击事件。 */
function openColSettings (e) { if (colMenuRef.value) colMenuRef.value.open(e) }

/** 共享面板按列定义上的 `core` 认「固定列」（勾选框禁用 + 显示「固定」标签）。
    本页的判据是 `k === FIXED_FROZEN`，列定义里没有这个字段 ⇒ 在这里补。
    ⛔ 不给 `PO_COLS` 加字段：那是表格渲染与导出共用的数据源，为面板加一个字段等于
       让"哪列是固定列"出现第二个说法。 */
const menuCols = computed(() => ALL_COLS.value.map(
  c => (c.key === FIXED_FROZEN ? { ...c, core: true } : c),
))
const isColVisible = (k) => colVis.value[k] !== false
/** 🔴 默认勾选口径与共享件**相反**：本页是 `on === true` 才默认显示（未标注的新列自动收起）。
    不注入的话，「恢复默认勾选」会把 30+ 列全勾上 —— 那不是恢复默认，是全部打开。 */
const isDefaultColOn = (k) => defaultColVis()[k] !== false
const FREEZE_KEYS = FREEZE_OPTIONS.filter(o => o.key !== 'none').map(o => o.key)
/** 本页多两项即时生效能力（自定义字段、恢复默认），默认那句文案表述不完整。 */
const COL_SET_NOTE = '拖拽顺序、冻结列、自定义字段与「恢复默认」即时生效；'
  + '上方勾选显隐需点「保存」，点「关闭」或点面板外即可放弃。'
/* v881 冻结列开关：本站 frozenKey 是**单选**（同一时刻一个冻结列），
   可选项与原来的下拉 FREEZE_OPTIONS 逐字同源；点开=设为冻结列，点关=不冻结。 */
function freezeAvailable (key) { return FREEZE_OPTIONS.some(o => o.key === key) }
function toggleFreezeCol (key) {
  if (!freezeAvailable(key)) return
  frozenKey.value = frozenKey.value === key ? 'none' : key
  onFreezeChange()
}

function defaultColOrder () {
  /* 🔴 自定义列**也要进默认顺序**（追加在末尾）。为什么不省掉这一步：
     `resetCols()` 与 `applySaved()` 都以它为基准重建 `colOrder`，而 `colOrder` 是列设置面板的
     **唯一数据源** —— 漏了自定义列，「恢复默认」会把它们从面板里整片抹掉
     （要等下次进页面重新拉定义才回来，用户读成「我的字段不见了」）。 */
  return BASE_COLS.value.map(c => c.key).concat(customDefs.value.map(c => c.key))
}
function defaultColVis () {
  const v = {}
  // `on === true` 才默认显示（缺省 = 收起）。**未标注的新列自动落在「收起」** ⇒
  // 升级时老用户不会平白多出几列，需自己勾选。
  BASE_COLS.value.forEach(c => { v[c.key] = c.on === true })
  /* v415：自定义列同样**默认收起**（与静态新增列同一条规则，不硬编码满列）。
     ⚠️ 唯一的例外在 `applyAddField()`：用户在面板里**当场新增**的那个字段会立刻可见 ——
        加了却看不见会被读成"没加上"（静默假成功），与"升级时别平白多出几列"不矛盾：
        这是用户刚刚显式要求的列，不是系统塞给他的。 */
  customDefs.value.forEach(c => { v[c.key] = false })
  return v
}
const colOrder = ref(defaultColOrder())
const colVis = ref(defaultColVis())
const frozenKey = ref(FIXED_FROZEN)

/** 可见列（顺序 = 用户拖拽后的顺序；固定列**强制归位**在最左，第二冻结列紧随其后）。 */
const visibleCols = computed(() => {
  const arr = colOrder.value
    // 固定冻结列**永远可见**：localStorage 里若有脏值把它关掉，会连带齿轮的宿主与行操作锚点一起消失
    .filter(k => {
      const c = colMap.value[k]
      if (!c) return false
      // 🔴 `returnOnly` 列（退货金额）只在「采购退货单」视图出现：普通采购单没有退货金额概念。
      if (c.returnOnly) return isReturn.value
      return k === FIXED_FROZEN || colVis.value[k] !== false
    })
    .map(k => colMap.value[k])
  const head = arr.filter(c => c.key === FIXED_FROZEN)
  let rest = arr.filter(c => c.key !== FIXED_FROZEN)
  const fk = frozenKey.value
  if (fk && fk !== 'none') {
    const hit = rest.find(c => c.key === fk)
    // 冻的那列被隐藏了 ⇒ 不冻（否则会在 212px 处留一个空槽，后续列全被挤开）
    if (hit) rest = [hit].concat(rest.filter(c => c.key !== fk))
  }
  return head.concat(rest)
})
/** 是否落在**第二冻结位**（212px）。固定列自带冻结，不参与这条。 */
function isFrz2 (c) { return frozenKey.value !== 'none' && c.key === frozenKey.value && c.key !== FIXED_FROZEN }

/** 只写 localStorage（**不触发云端推送**）—— 云端值落下来时用它回写本地缓存。 */
function _writeLocal () {
  try {
    localStorage.setItem(colStorageKey(), JSON.stringify(_colCfg()))
  } catch (e) { /* 隐私模式 / 配额满：列设置退化为「本次会话有效」，不打断列表使用 */ }
}
/** 当前列配置的**整体**（顺序 + 可见性 + 冻结列三者互相约束，必须一起存）。 */
function _colCfg () {
  return { order: colOrder.value, vis: colVis.value, frozen: frozenKey.value }
}
const colPrefs = useColPrefs('purchase', {
  // 云端那份**整体覆盖**本地：不做逐字段合并 —— 合并会产生"顺序来自 A 设备、
  // 可见性来自 B 设备"的第三种状态，两边都没见过它（见 useColPrefs 文件头）。
  // 🔴 与本地**逐字相同**则直接返回：省一次无谓的表格重排。
  apply: (cfg) => {
    if (JSON.stringify(_colCfg()) === JSON.stringify(cfg)) return
    applySaved(cfg)
    _writeLocal()
  },
  snapshot: _colCfg,
})
function persistCols () {
  _writeLocal()
  colPrefs.push(_colCfg())     // 云端（debounce，失败只留痕不打断）
}
/** 把一份存下来的配置应用到界面。`saved` 为 null/非法 ⇒ 回默认。 */
function applySaved (saved) {
  const defOrder = defaultColOrder()
  if (saved && Array.isArray(saved.order) && saved.order.length) {
    const known = saved.order.filter(k => colMap.value[k])
    // 升级后**新登记的列**追加到末尾，并沿用其默认可见性（老用户不会平白多出几列）
    const added = defOrder.filter(k => !known.includes(k))
    colOrder.value = known.concat(added)
    const v = defaultColVis()
    Object.keys(v).forEach(k => {
      if (saved.vis && typeof saved.vis[k] === 'boolean') v[k] = saved.vis[k]
    })
    colVis.value = v
    frozenKey.value = (typeof saved.frozen === 'string' && saved.frozen) ? saved.frozen : FIXED_FROZEN
  } else {
    colOrder.value = defOrder
    colVis.value = defaultColVis()
    frozenKey.value = FIXED_FROZEN
  }
  // 存下来的冻结列可能已不在可选项里（例如列被撤了）⇒ 退回不冻，避免一个永远不生效的下拉
  if (!FREEZE_OPTIONS.some(o => o.key === frozenKey.value)) frozenKey.value = 'none'
  colVis.value[FIXED_FROZEN] = true      // 固定冻结列恒可见（脏值兜底）
}
function loadCols () {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(colStorageKey()) || 'null') } catch (e) { saved = null }
  applySaved(saved)
}
loadCols()

/* 列显隐的**唯一写入口**（共享面板保存时对 diff 里的每列调一次，语义是「翻转」）。
   ⚠️ v677 那条「不许 `@click.prevent`、必须 `@change` + nextTick 回写 DOM」的规则没有丢，
      它随面板一起搬进了 `ColMenuPanel.vue::onCheck` —— 本函数不再直接接 DOM 事件，
      但**语义仍是翻转**：谁把它改成"设置成某值"，共享面板的 save 就会反过来勾。 */
function toggleCol (k) {
  if (k === FIXED_FROZEN) return                 // 固定列不参与显隐（勾选框已 disabled）
  colVis.value = { ...colVis.value, [k]: !(colVis.value[k] !== false) }
  persistCols()
}
/** 「调整顺序」回调 `(from, to)` —— 下标来自共享面板**渲染序列**（该序列 = `colOrder` 里的
    有效项 + 未登记的追加项）。两个必须用 key 而不是裸下标的原因：
    1) `colOrder` 里可能残留**当前视图不存在**的键（采购单 ↔ 退货单两张列集不同），
       面板会跳过它们 ⇒ 面板下标 ≠ `colOrder` 下标，裸下标会错位一格。
    2) 🔴 移动必须基于**完整 `colOrder`** 做。若拿过滤后的序列回写 `colOrder`，
       当前视图之外的列会被**静默删除**（退货视图拖一下，采购单的专属列就没了）。
    落点语义与原自研面板逐字一致：`to` 是「移除后要占据的下标」⇒ `from < to` 落在目标列之后。 */
function onColDrop (from, to) {
  const known = new Set(menuCols.value.map(c => c.key))
  const seq = colOrder.value.filter(k => known.has(k))
  for (const c of menuCols.value) if (!seq.includes(c.key)) seq.push(c.key)
  if (from < 0 || to < 0 || from >= seq.length || to >= seq.length || from === to) return
  const movedKey = seq[from]
  const toKey = seq[to]
  const a = colOrder.value.slice()
  for (const k of seq) if (!a.includes(k)) a.push(k)      // 追加项补末尾：让 a 能按下标对齐 seq
  const fi = a.indexOf(movedKey)
  if (fi < 0) return
  a.splice(fi, 1)
  const ti = a.indexOf(toKey)
  if (ti < 0) return
  a.splice(from < to ? ti + 1 : ti, 0, movedKey)
  colOrder.value = a
  persistCols()
}
/** 恢复默认（顺序 + 显隐 + 冻结列）—— 报告 P0-1 的「恢复默认」。 */
function resetCols () {
  colOrder.value = defaultColOrder()
  colVis.value = defaultColVis()
  frozenKey.value = FIXED_FROZEN
  persistCols()
  toast('列设置已恢复默认', 'success')
}
function onFreezeChange () { persistCols() }
function colW (k) { const c = colMap.value[k]; return c ? c.w : 90 }

/* ══ v415（P2-7）自定义字段：定义加载 + 并入列清单 ══════════════════════════════
   🔴 合并必须是**增量的**（只补缺的），不能重跑 `applySaved()` —— 后者会以本地/云端那份
      配置为基准**整片重建** `colOrder`，而此刻用户可能已经拖过列、勾过列 ⇒ 覆盖 = 静默
      丢用户的调整。
   🔴 显隐只给**本地还没有记录**的键补默认（收起）：
      `colVis` 里已有的值代表用户勾过 / 云端下来的，每次进页面覆盖一遍就是静默重置用户选择。
   ══════════════════════════════════════════════════════════════════════════ */
async function loadCustomCols () {
  await loadDefs()
  mergeCustomCols()
}
function mergeCustomCols () {
  const keys = customDefs.value.map(c => c.key)
  if (!keys.length) return
  const have = new Set(colOrder.value)
  const add = keys.filter(k => !have.has(k))
  if (add.length) colOrder.value = colOrder.value.concat(add)
  const vis = { ...colVis.value }
  let changed = false
  keys.forEach(k => { if (!(k in vis)) { vis[k] = false; changed = true } })
  if (changed) colVis.value = vis
}

/* ══ v415（P2-7）字段管理：新增 / 改名 / 删除 ══════════════════════════════════
   入口**只在列设置面板里** —— 面板本来就是"管列"的地方，且 §2.6.1 规定齿轮是列设置的
   唯一入口（不再往工具栏加按钮）。
   🔴 三件事的判据**全在服务端**（名字非空 / ≤12 字 / 不重名 / 类型合法 / 整个租户 30 个上限）：
      这里只把 400 原文照显，**不预判**。前端再写一份"名字太长了"就是第二份实现。
   🔴 为什么有「改名」：没有它，用户填错一个字段名就只能「删除再新建」，而删除会
      **连带清掉所有单据上已填的值**（不可恢复）。后端 `update_column` 本就支持改名，
      前端不给入口 = 那条能力不可达（「写了 ≠ 可达」）。
   ══════════════════════════════════════════════════════════════════════════ */
const addOpen = ref(false)
const addName = ref('')
const addType = ref('text')
const addBusy = ref(false)
const addEl = ref(null)
const renameKey = ref('')
const renameVal = ref('')
const renameEl = ref(null)
/** `:ref` 的函数式用法：v-for 里用字符串 ref 会收成一个数组，靠它精确拿到那**一个**输入框。 */
function setRenameEl (el) { if (el) renameEl.value = el }

function startAddField () {
  addName.value = ''
  addType.value = 'text'
  addOpen.value = true
  nextTick(() => { if (addEl.value) addEl.value.focus() })
}
function cancelAddField () { addOpen.value = false; addName.value = '' }

async function applyAddField () {
  const name = addName.value.trim()
  if (!name) { toast('请填写字段名称', 'warn'); return }
  if (addBusy.value) return
  addBusy.value = true
  try {
    const col = await addField(name, addType.value)
    /* 新字段**立刻可见**并落在列清单末尾 —— 加了却看不见会被读成"没加上"（静默假成功）。
       ⚠️ 列设置面板本来就在屏幕上（用户是从这里点的），新行会连同勾选框一起出现，
          这里把勾选状态一并置真，语义是"你要的列，给你打开"。 */
    colOrder.value = colOrder.value.concat([col.key])
    colVis.value = { ...colVis.value, [col.key]: true }
    persistCols()
    addOpen.value = false
    addName.value = ''
    toast(`已新增字段「${col.label || name}」，可在表格里直接填写`, 'success')
  } catch (e) {
    toast(e.message || '新增字段失败', 'error')
  } finally {
    addBusy.value = false
  }
}

function startRename (k) {
  const c = colMap.value[k]
  if (!c || !c.custom) return
  renameVal.value = c.label || ''
  renameKey.value = k
  nextTick(() => {
    if (renameEl.value) {
      renameEl.value.focus()
      if (renameEl.value.select) renameEl.value.select()
    }
  })
}
function cancelRename () { renameKey.value = ''; renameVal.value = '' }

async function applyRename (k) {
  const name = renameVal.value.trim()
  if (!name) { toast('字段名称不能为空', 'warn'); return }
  try {
    // `renameField` 内部会**重拉定义**（服务端是唯一源）⇒ 这里不本地改写 label，
    // 免得出现"本地那份"和"服务端那份"两个显示名的来源。
    await renameField(k, name)
    cancelRename()
    toast(`已改名为「${name}」（已填的值不受影响）`, 'success')
  } catch (e) {
    // 后端会拒重名 / 超长（400 + 人话），原样显示
    toast(e.message || '改名失败', 'error')
  }
}

/** 删除字段。**必须确认** —— 服务端在同一事务里清掉所有单据上该字段的值，不可恢复。 */
async function delField (k) {
  const c = colMap.value[k]
  if (!c || !c.custom) return
  if (!await confirm(`删除字段「${c.label}」？\n\n`
    + '所有采购单上这个字段已经填过的值会一并清除，无法恢复。\n'
    + '（只是想改个名字的话，点「改名」。）')) return
  try {
    const r = await removeField(k)
    colOrder.value = colOrder.value.filter(x => x !== k)
    const vis = { ...colVis.value }
    delete vis[k]
    colVis.value = vis
    // 当前页内存里的值也一并摘掉，避免表里那一列还挂着刚被服务端清掉的残影
    rows.value.forEach(row => {
      if (row.extra && typeof row.extra === 'object') delete row.extra[k]
    })
    persistCols()
    /* 🔴 `purged_products` 是 **products 时代的历史键名**，语义 = **被清掉该键的采购单张数**。
       必须如实报出来：「删了字段、N 张单上的值也一起没了」是用户要知道的事；
       静默清掉就是数据损失而不告知。别按字面读成"被清理的商品数"。 */
    const n = Number((r && r.purged_products) || 0)
    toast(n ? `已删除字段「${c.label}」，并清除了 ${n} 张单据上该字段的值`
            : `已删除字段「${c.label}」`, 'success')
  } catch (e) {
    toast(e.message || '删除字段失败', 'error')
  }
}

/** 单元格的**纯文本**取值 —— 导出与表格共用同一套口径，避免「同屏两个说法」。 */
function colText (r, k) {
  /* v415：自定义字段的值住在 `purchase_orders.extra_json`，由列表端点解析成 `r.extra`
     （与商品档案同一个 `load_extra`）。**必须先判这一支** —— 自定义键是服务端随机的
     `p_xxxxxxxx`，不可能在下面的 switch 里逐条列举。
     ⚠️ 缺值 `''` ⇒ 界面显示 `—`；数字 `0` **原样返回 0**（不写成 `''`）——
        本仓铁律：**「没有」≠「是零」**，把 0 当空会谎报"没填"。 */
  const _d = colMap.value[k]
  if (_d && _d.custom) return extraVal(r, k)
  switch (k) {
    case 'order_no': return r.order_no || ('#' + r.id)
    case 'supplier': return r.supplier_name || ''
    case 'supplier_category': return r.supplier_category || ''
    case 'source': return r.source ? textOf(PO_SOURCE, r.source) : ''
    case 'qty': return r.has_items
      ? (Number(r.order_qty || 0) + (r.order_unit ? ' ' + r.order_unit : '')) : ''
    case 'warehouse': return r.warehouse_name
      || (whName(r.warehouse_id) === '—' ? '' : whName(r.warehouse_id))
    /* v500：状态文案随视图走 —— 退货表的 `confirmed` 是「已过账」（已扣库存/冲应付），
       与采购单的「已确认」（还没入库）**不是一回事**。沿用 `PO_STATUS` 会让老板
       把"货已经退回去了"读成"刚下单"。 */
    case 'status': return textOf(isReturn.value ? PR_STATUS : PO_STATUS, r.status)
    // v500 退货视图两列：`src_order_no` = 关联采购单号；`reason` = 退货原因。
    case 'src_order_no': return r.src_order_no || ''
    case 'reason': return r.reason || ''
    case 'department': return r.department_name || ''
    case 'total_amount': return Number(r.total_amount || 0)
    case 'received_amount': return r.has_items ? Number(r.received_amount || 0) : ''
    case 'paid_amount': return Number(r.paid_amount || 0)
    case 'unpaid': return r.has_items
      ? Number(r.received_amount || 0) - Number(r.paid_amount || 0) : ''
    case 'audit_time': return (r.audit_time || '').slice(0, 10)
    case 'order_date': return (r.order_date || '').slice(0, 10)
    case 'created_at': return (r.created_at || '').replace('T', ' ').slice(0, 16)
    case 'expected_date': return (r.expected_date || '').slice(0, 10)
    // v408（P1-7）两列。⚠️ 缺值一律 `''` ⇒ 模板显示 `—`（**不**显示 `0` / 「无」）。
    //   · `received_at` 取到分钟（与「创建时间」同口径）：它是**动作时刻**，同一天可能到货多次，
    //     只显示日期等于丢掉「什么时候收完的」这个信息；列宽 108 装得下 16 字符。
    //   · `auditor_name` 是**端点层解析出来的**（库里只存 `auditor_id`），老后端上没有这个键 ⇒ `''`。
    case 'received_at': return (r.received_at || '').replace('T', ' ').slice(0, 16)
    case 'auditor_name': return r.auditor_name || ''
    // v410（P2-3）四列。⚠️ 缺值一律 `''` ⇒ 模板显示 `—`（**不**显示 `0` / 「无」/
    //   「未知用户」）。两个时间列取到**分钟**（与「创建时间 / 入库时间」同口径）：
    //   「最后操作」的价值在于定位到**某一次动作**，只显示日期会丢掉「上午改的还是下午改的」。
    case 'last_op_at': return (r.last_op_at || '').replace('T', ' ').slice(0, 16)
    case 'last_op_name': return r.last_op_name || ''
    case 'last_print_at': return (r.last_print_at || '').replace('T', ' ').slice(0, 16)
    case 'last_print_name': return r.last_print_name || ''
    case 'creator_name': return r.creator_name || ''
    case 'note': return r.note || ''
    case 'print_count': return Number(r.print_count || 0)
    case 'mark': return r.mark || ''
    // P1-5：退货金额（仅退货视图出现）。数据 = 后端 `return_total`（该单对应退货记录合计）。
    case 'return_amount': return isReturn.value ? Number(r.return_total || 0) : ''
    // v481（P2-①）：导出时按参考金额原值输出（`num` 单元格表格内走 `moneyCell` 自动带 ¥）。
    case 'ref_amount': return Number(r.ref_amount || 0)
  }
  return ''
}
/** 表格里的展示值：**空值一律 `—`**（不把「没有」写成 0 / 空串）。金额格由模板单独处理。 */
function cellVal (r, k) {
  const t = colText(r, k)
  return (t === '' || t === null || t === undefined) ? '—' : t
}
/** 金额格统一走 ¥ 前缀；`has_items=false` 的「入库金额 / 未结款」→ `—`（不要伪造 ¥0.00）。 */
const MONEY_COLS = ['total_amount', 'received_amount', 'paid_amount', 'unpaid', 'return_amount', 'ref_amount']
function moneyCell (r, k) {
  if ((k === 'received_amount' || k === 'unpaid') && !r.has_items) return '—'
  /* v1020（A-3）：统一走 `fmtAmount` —— 负数写成 `-¥`，缺失写 `—`，不再手拼 `'¥' + fmtMoney`。 */
  if (k === 'unpaid') return fmtAmount(Number(r.received_amount || 0) - Number(r.paid_amount || 0))
  if (k === 'return_amount') return fmtAmount(Number(r.return_total || 0))
  return fmtAmount(r[k])
}

/* v1007（阶段 0-2）：**合计行不许出现「合计 ¥0.00」这种假数**。
   ────────────────────────────────────────────────────────────────────────
   `fmtMoney(n)` 的实现是 `Number(n || 0)` ⇒ 传 `undefined` / 缺失键 / 请求失败后留下的
   空 `summary`，它都会吐出 **0.00**。合计行显示 ¥0.00 的业务含义是「这些单一分钱都不值」，
   而真实情况往往是「没有匹配的单」或「这个数没取到」—— 两件事必须分开说：

     · 筛选结果为空（`summary.count === 0`）⇒ `—`：没有可合计的行，谈合计金额没有意义。
       退货视图尤其明显：库里退货单 0 张时写「合计 ¥0.00」，老板会读成「退过货但没金额」。
     · 取不到数（键缺失 / 非数字）⇒ `—`：没取到就不显示，绝不拿 0 顶替（本仓铁律「没有≠是零」）。
     · 只有**真的算出 0**（有单、金额就是 0）才显示 ¥0.00 —— 那才是事实。

   ⚠️ 采购单视图与退货视图走**同一个**函数、同一套判据 ⇒ 两个视图口径一致（验收要点③）。 */
function ftMoney (v) {
  if (Number(summary.value.count || 0) === 0) return '—'
  if (v === undefined || v === null || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? fmtAmount(n) : '—'
}

/* ── v1010（P1-2）：**表头实时合计** ─────────────────────────────────────────
   与表尾「总计」调**同一个** `ftMoney`、读**同一份** `summary` ⇒ 两处必然同值
   （验收判据就是这个，所以绝不在表头另写一份求和）。

   🔴 `qty`（订单数量）列**刻意不给合计**：它本身是后端
      `SUM(purchase_order_items.quantity)` —— 一单里箱/盒/包混装时就已经是跨单位
      相加了（后端 `order_unit` 只在"整单单位唯一"时才敢给单位名，正是为此）。
      再对几百张单做跨单位合计，误差只会放大，等于给老板一个**看起来精确、
      其实无意义**的数。本项目铁律：宁可 `—`，不给假数。
      （舟谱同一位置显示「2大 402中 775小」——按单位分档，正是为了避开这件事；
        分档属阶段 2，且「大单位折算」是已拍板不做的方向。）

   🔴 退货视图的 `summary` 是**另一套字段**：后端 `purchase_return_summary`
      只返回 `{return_amount, count}`，没有订单/入库/结款金额（退货单没有这些概念）。
      故退货视图只在「退货金额」列表头出合计，其余列一律不出 —— 不去拿采购单的字段硬凑。

   🔴 取不到数时返回空串（表头**不显示**），而不是让 `ftMoney` 的 `—` 冒到表头：
      表尾那行写 `—` 是「这个数不适用」，表头小字冒一个 `—` 只会让人以为是故障。
       两处的差别仅此一处，数值本身仍然是同一来源。 */
const TH_SUM_FIELDS = {
  total_amount: 'order_amount',
  received_amount: 'received_amount',
  paid_amount: 'paid_amount',
  unpaid: 'unpaid_amount',
}
function thSum (key) {
  if (Number(summary.value.count || 0) === 0) return ''
  let v
  if (isReturn.value) {
    if (key !== 'return_amount') return ''
    v = summary.value.return_amount
  } else {
    const field = TH_SUM_FIELDS[key]
    if (!field) return ''
    v = summary.value[field]
  }
  const txt = ftMoney(v)
  return txt === '—' ? '' : txt
}


/** 筛选初值：退货单入口把状态钉在「已退货」（页签条也因此不渲染）。 */
function baseFilter () {
  return {
    /* v500：退货视图的状态档改为「全部 / 草稿 / 已过账」—— 它查的是真退货表，
       状态只有这两档（不再沿用采购单那个**无人写**的 `returned`）。 */
    status: '', supplier_id: 0, date_from: '', date_to: '',
    keyword: '', warehouse_id: 0, creator: '', only_marked: false,
    /* v408（P1-3）三个新筛选。**默认空 = 不筛**，与后端默认值逐一对应：
       `source`（精确）/ `print_state`（printed|unprinted）/ `product_keyword`（商品名或条码）。 */
    source: '', print_state: '', product_keyword: '',
    /* P1-3 再补四个筛选（部门 / 经办人 / 审核人 / 标记内容）。全部默认空 = 不筛，
       与后端 `purchase_order_list` 的默认值逐一对应：
         · `department_id` 精确匹配部门 id（0 = 不筛）
         · `handler`       精确匹配经办人 id（空 = 不筛）
         · `auditor`       精确匹配审核人 id；`__none__` 哨兵 = 只看「未标注审核人」
         · `mark`          标记内容模糊匹配（含子串） */
    department_id: 0, handler: '', auditor: '', mark: '',
  }
}
const f = ref(baseFilter())

/* v496：快捷时间档走共享 composable（规范 §3.3）。quickRange 仍只用于高亮当前档；
   真实值落在 f.date_from/date_to（与手动填框同一条路径）。
   ⚠️ `load` 是函数声明（hoisted）⇒ 这里先引用后定义没问题；改 load 签名要同步核对
      另外两页（销售/调拨）的调用形状。 */
const { quickRange, setDateRange, clearDateRange, onDateManual, pickRange } = useQuickRange(f, load)

/* ══ v470：表头点击排序（**服务端排序**） ══════════════════════════════════
   🔴 为什么必须走后端：本列表是**服务端分页**（`limit/offset`）。只对当前页这 20 行
      重排，看着"排好了"，一翻页就散架（第 2 页是另一批 20 行，排序基准不同）。
      ⇒ 排序键/方向必须作为查询参数传给 `/api/psi/purchase-orders`，由 SQL 排。
   🔴 `SORTABLE` 必须与后端白名单 `_PO_ORDER_SQL` **逐键一致**：后端对未知键会
      **静默回落 `po.id`** ⇒ 少登记一个键的症状是「这一列点了没反应、零报错」，最难查。
      后端侧取证脚本：`.workbuddy/tools/v470-po-order-sort-probe.py`（27 键全部 SQL 合法）。
   ⚠️ 排序**不进** `baseFilter()`：它是"怎么看"不是"看哪些" —— 混进筛选会被带进
      `hasFilter`（空结果文案会答错）、也会被「清空筛选」清掉（用户等于白点）。 */
const SORTABLE = new Set([
  'order_no', 'supplier', 'supplier_category', 'qty', 'warehouse', 'status',
  'total_amount', 'received_amount', 'paid_amount', 'unpaid', 'return_amount',
  'audit_time', 'order_date', 'creator_name', 'note', 'print_count',
  'source', 'created_at', 'expected_date', 'mark', 'received_at', 'auditor_name',
  'last_op_at', 'last_op_name', 'last_print_at', 'last_print_name',
])
const sortKey = ref('')
const sortDir = ref('')            // '' | 'asc' | 'desc'
function canSort (c) { return SORTABLE.has(c.key) }
/** 表头指示器图标：未排 → 中性 `sort`（提示"这列能点"）；已排 → 升/降箭头。 */
function sortInd (key) {
  if (sortKey.value !== key) return 'sort'
  return sortDir.value === 'asc' ? 'arrow-up' : 'arrow-down'
}
function ariaSortOf (c) {
  if (!canSort(c) || sortKey.value !== c.key) return 'none'
  return sortDir.value === 'asc' ? 'ascending' : 'descending'
}
function onSort (c) {
  if (!canSort(c)) return
  // 三态循环：无 → 降序 → 升序 → 无。第一下给**降序**（与"新单在前"的默认观感一致）。
  if (sortKey.value !== c.key) { sortKey.value = c.key; sortDir.value = 'desc' }
  else if (sortDir.value === 'desc') { sortDir.value = 'asc' }
  else { sortKey.value = ''; sortDir.value = '' }
  load(true)
}
/* 排序提示里的列名。取不到（列定义被删/自定义列下线）就退回 key —— 不显示"未知列"这种
   编出来的字，但也不能什么都不显示（那又成了看不见的状态）。 */
const sortLabel = computed(() => {
  const c = colMap.value[sortKey.value]
  return c ? c.label : sortKey.value
})
function clearSort () {
  sortKey.value = ''
  sortDir.value = ''
  load(true)
}

/* 入口切换（采购单 ⇄ 采购退货单）⇒ 筛选归零 + 重拉。**排序也一并归零**：
   同一个排序键在两个视图里可能语义不同（「退货金额」只有退货视图有），
   带着它过去会让新视图一进来就是一个"莫名其妙的顺序"。 */
watch(kind, () => {
  f.value = baseFilter()
  sortKey.value = ''
  sortDir.value = ''
  /* v500：列集随视图切换（采购单 / 采购退货单两套列，见 `PR_COLS`）。
     🔴 必须**重读**该视图自己的本地缓存：两套列的 key 不同，带着上一套的 `colOrder`
        过来会整片对不上 `colMap` ⇒ 表格空列、齿轮面板也空（零报错，最难查）。 */
  loadCols()
  load()
  /* v451 的「待审核草稿卡片条」v500 起**停用**：主列表已经能看见草稿（状态页签
     「草稿」档 + 行内「审核」按钮），再留一条卡片就是同一件事两个入口 ——
     两处各改一处会漂移。这里把 `drafts` 清空 ⇒ 模板 `v-if` 恒假，条自然不渲染。 */
  drafts.value = []
})

// 新建 / 复制（本页 196/197/251/367 四处）按老板拍板给会计 / 主管 ⇒ 仍走 `create`。
const canWrite = computed(() => canDo('inventory', 'create'))
// 🔴 v517：行内「编辑 / 审核 / 反审核 / 取消 / 退货审核」与批量操作都是**改写或状态流转**
//    ⇒ 单独用 `update` 收口。老板 / 管理员 list / `["*"]` ⇒ 恒真；会计 / 主管只有
//    `read` + `create` ⇒ 这些按钮对他们整体收起（老板拍板：能看能建，但不能改不能删）。
const canUpdate = computed(() => canDo('inventory', 'update'))
const hasFilter = computed(() => !!(
  f.value.supplier_id || f.value.date_from || f.value.date_to || f.value.keyword ||
  f.value.warehouse_id || f.value.creator || f.value.only_marked ||
  /* v408（P1-3）🔴 三个新筛选**必须**也列进来：`hasFilter` 决定空结果时说
     「还没有采购单」还是「没有符合条件的结果（可清空筛选）」——漏一个就会出现
     「明明筛了商品、页面上说一张单都没有」，用户会以为数据丢了。 */
  f.value.source || f.value.print_state || f.value.product_keyword ||
  /* P1-3 四个新筛选同样必须列进来，理由同上。 */
  f.value.department_id || f.value.handler || f.value.auditor || f.value.mark
))
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const page = computed(() => Math.floor(offset.value / limit.value) + 1)
/* v496：分页器区间文案（规范 §6：「共 N 条记录，第 X–Y 条」——与销售/调拨页逐字同款）。
   区间只在有数据时才有意义；本卡整体在 `rows.length > 0` 时才渲染，故此处 total 必 > 0。 */
const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + limit.value, total.value))

/* 状态页签。顺序 = 业务流：草稿 → 待审批 → 已确认 → 已入库 → 部分入库 → 已退货 → 已取消。
   ⚠️ 每个页签都是**一个真实状态值**（1:1），不发明后端不支持/前端拼出来的复合状态。
   零值也照显（舟谱同样显示 `待审核(0)`）——「这一档现在是空的」本身是信息。 */
const TAB_DEFS = [
  { value: '', text: '全部' },
  { value: 'draft', text: '草稿' },
  { value: 'pending_approval', text: '待审批' },
  { value: 'confirmed', text: '已确认' },
  { value: 'received', text: '已入库' },
  { value: 'partial', text: '部分入库' },
  { value: 'returned', text: '已退货' },
  { value: 'cancelled', text: '已取消' },
]
/* v500：退货视图的页签 = 真退货表的两档（全部 / 草稿 / 已过账）。
   🔴 为什么不再 `return []`：v500 之前退货视图查的是 `purchase_orders.status='returned'`
      ⇒ 只有一种状态，"页签没意义"成立。改查**真退货表** `purchase_returns` 之后，
      它**真的有** `draft` / `confirmed` 两档（v451 的草稿态）⇒ 正是页签最该出现的地方。
   ⚠️ 「已过账」对应后端 `confirmed`；页签值传 `confirmed` 时后端走**黑名单**语义
      （非 draft 全算已过账）⇒ 老数据（`status` 空串）不会被漏掉。 */
const PR_TAB_DEFS = [
  { value: '', text: '全部' },
  { value: 'draft', text: '草稿' },
  { value: 'confirmed', text: '已过账' },
]
const tabs = computed(() => {
  const defs = isReturn.value ? PR_TAB_DEFS : TAB_DEFS
  const n = (t) => (t.value ? (counts.value[t.value] || 0) : (counts.value.all || 0))
  if (isReturn.value) return PR_TAB_DEFS.map(t => ({ ...t, count: n(t) }))
  return defs
    .filter(t => !(excludeReturned.value && t.value === 'returned'))
    .map(t => ({ ...t, count: n(t) }))
})

/* 批量操作菜单（对齐舟谱「批量操作 ▾」展开后的 7 项）。
   `input` = 需要先填内容；`danger` = 有业务后果，先弹确认。 */
/* v1021（A-1/A-4）：勾选浮条只搬**已有**动作，执行仍走 `pickBatch`（含二次确认 + 逐单回报）。
   条子本身在 `PsiListShell`，本页不再自建一份。 */
function actOf (op) { return BATCH_ACTIONS.find(a => a.op === op) || { op, text: op } }
const selBarActions = computed(() => [
  { key: 'print', label: '单据打印', disabled: !canUpdate.value },
  { key: 'note', label: '添加备注', disabled: !canUpdate.value },
  { key: 'mark', label: '单据标记', disabled: !canUpdate.value },
  { key: 'approve', label: '单据审核', disabled: !canUpdate.value },
])

const BATCH_ACTIONS = [
  { op: 'print', text: '单据打印' },
  { op: 'note', text: '添加备注', input: 'note', label: '备注内容', ph: '例如：已催货，周五到' },
  { op: 'mark', text: '单据标记', input: 'mark', label: '标记内容', ph: '例如：加急 / 待对账' },
  { op: 'unmark', text: '删除标记' },
  { op: 'approve', text: '单据审核' },
  { op: 'unapprove', text: '单据反审核' },
  { op: 'cancel', text: '单据取消', danger: true },
]

const whMap = computed(() => {
  const m = {}
  warehouses.value.forEach(w => { m[w.id] = w.name })
  return m
})
function whName (id) { return whMap.value[id] || '—' }

/* ⚠️ 原先这里的 `qtyText` / `moneyOrDash` / `unpaidText` 三个「格内格式化」函数 v408 已删：
   列设置把单元格取值收敛到 `colText`（纯文本，导出复用）＋ `moneyCell`（金额格）两处；
   再留一份页面私有实现就是**第二个真相来源** —— 表格与导出必然漂移。 */
async function load (resetPage = true) {
  if (resetPage) offset.value = 0
  loading.value = true
  err.value = ''
  try {
    const p = { ...f.value, limit: limit.value, offset: offset.value }
    /* v500：退货视图走**真退货表**端点 `/api/psi/purchase-return-orders`。
       🔴 为什么换端点：原先退货视图筛的是 `purchase_orders.status='returned'`，
          而那个 `returned` **全系统无人写**（v449 的独立退货单不回写任何采购单）
          ⇒ 该入口建完退货单就看不见，恒空且零报错。
       ⚠️ 退货端点**没有** `order_by` / `exclude_status` / `summary`：
          排序键与 `exclude_status` 一律**不传**（传了后端也静默忽略，界面点了没反应）；
          `summary` 拿不到就给 `{}` ⇒ 合计行显示 ¥0.00 —— 这是**降级不是崩溃**，
          且退货视图的合计行本来就该由后端补，本轮不做（见 `summary` 注释）。 */
    if (isReturn.value) {
      const d = await psiApi.listPurchaseReturns(p)
      rows.value = d.rows || []
      total.value = Number(d.total || 0)
      counts.value = d.counts || {}
      /* v500：合计行走**后端**（`/purchase-return-orders` 的 `summary`）——
         不能拿当前页 20 行求和：那会得出一个"像总数但其实只是首屏"的数。 */
      summary.value = d.summary || {}
      selected.value = []
      lastBatch.value = null
      return
    }
    if (excludeReturned.value) p.exclude_status = 'returned'
    /* v470：排序（服务端）。未排序时这两个键**一个都不加** ⇒ 后端回落 `po.id DESC`，
       与 v470 之前逐字一致（老行为零变化）。 */
    if (sortKey.value) { p.order_by = sortKey.value; p.order_dir = sortDir.value }
    const d = await psiApi.listPurchases(p)
    rows.value = d.orders || []
    total.value = Number(d.total || 0)
    counts.value = d.counts || {}
    summary.value = d.summary || {}
    selected.value = []          // 换页/换筛选 ⇒ 选择作废（否则会对着看不见的行做批量操作）
    lastBatch.value = null
  } catch (e) {
    err.value = e.message || (isReturn.value ? '采购退货单读取失败' : '采购单读取失败')
  } finally {
    loading.value = false
    await nextTick()
  }
}

async function loadBase () {
  try {
    const refs = await psiApi.refs('warehouses,suppliers,users,departments', '', 200)
    warehouses.value = refs.warehouses || []
    suppliers.value = refs.suppliers || []
    /* 🔴 创建人下拉的选项必须来自**后端主库 users**（`operator_id` 存的就是用户 id）。
       拿员工档案顶替是错的 —— `users` 与 `hr_employees` 是**两套编号**（实测
       users id=2 是张俊峰、hr_employees id=2 是王老板，id=7 才是张俊峰）⇒ 同一个 id
       会显示成另一个人，选出来的归属是错的却零报错。后端读不到主库时**不返回 `users` 键**，
       这里保持空数组 ⇒ 页面把这一项藏起来（比放一个假下拉诚实）。 */
    creators.value = Array.isArray(refs.users) ? refs.users : []
    // P1-3：部门下拉。后端 `get_departments()` 自带 `is_active=1` ⇒ 只列在用的部门。
    departments.value = Array.isArray(refs.departments) ? refs.departments : []
  } catch (e) {
    // 基础资料拉不到不阻塞列表 —— 但要说出来，不静默
    toast(e.message || '基础资料读取失败', 'error')
  }
}

function resetFilter () { f.value = baseFilter(); quickRange.value = ''; load() }
function pickTab (v) { f.value.status = v; load() }
/* v449：直达**本页签对应的独立建单页**（采购单 / 采购退货单各一张页面）。
   旧写法是 `/inventory/purchase/new?kind=return` 再靠路由 `beforeEnter` 改道 ——
   能到，但多一跳，且让「旧入口」看起来还像是正常入口。 */
function goNew () {
  router.push(legacyPurchasePath(isReturn.value ? 'return' : 'order'))
}
/* v470：列表行直达「关联单据」（**穿透**，不是新建）。
   · 入库 / 货款 ⇒ 采购单**详情页的两个派生 tab**（`?tab=inbound|payments`）——
     它们不是独立单据页，全系统没有"入库单详情路由"（见 InvPurchaseDetail 的 TABS）。
   · 退货 ⇒ 既有采购退货建单页，`?from_po=` 让服务端给出**可退上限** ——
     与详情页「转单为 → 采购退货」是**同一落点**（不另造第二条入口）。
   ⚠️ 只有「已入库 / 部分入库」才给退货入口：其余状态原单没有可退量，
      点进去只会看到一张空的可退表（造**假入口**是本仓反复付学费的那类）。
      口径与后端 `returnable=True` 的 `status IN ('received','partial','returned')` 对齐
      —— 这里不含 `returned`：已退完的单再点退货没有意义。 */
/* v684（老板 2026-10-25）：行内「退货」改走**自由退货**，不再以「按原单退货」为主入口。
   · 跳的是空白退货单 + `?supplier_id=`：把这一行的供应商预填，省得用户重选。
   · **状态限制随之取消**（原先只在 `received/partial` 给入口）：那套限制是「按原单退货」
     语义下的东西（原单没入库就没有可退量）。自由退货根本不看原单，货早在仓里，
     退货事实与"那张采购单走到哪一步"无关。
   · 「按原单退货 · 服务端算可退上限」**没有删**，仍在采购单详情页的
     「转单为 → 采购退货」（`?from_po=`）—— 那里才是需要上限的场景（同一批货防超退）。
     注：`legacyPurchasePath('return')` 是 `/inventory/purchase/return/new`。 */
function goReturn (r) {
  const sid = Number(r.supplier_id) || 0
  router.push(legacyPurchasePath('return') + (sid > 0 ? '?supplier_id=' + sid : ''))
}
function go (p) { router.push(p) }

function goPage (p) {
  const n = Math.min(Math.max(1, p), pageCount.value)
  offset.value = (n - 1) * limit.value
  load(false)
}
/* v501：「跳至」的输入框随分页器一起进了共享件 `PsiPager`（越界钳制与清空都在那里做），
   本页的 `jumpTo` / `doJump` 随之删除 —— 留着就是"从未被执行过的代码"。
   每页条数下拉改为响应共享件的 `size` 事件：改条数必须回到第 1 页
   （否则 offset 还停在第 8 页的位置而总页数已变 ⇒ 落在空白页）。 */
function onSize (n) {
  limit.value = n
  goPage(1)
}

/* ---- 批量操作 ---- */
const dlg = ref({ open: false, title: '', msg: '', needInput: false, ph: '', value: '', busy: false, action: null })

function toggleBatch () {
  if (!canUpdate.value) return
  batchOpen.value = !batchOpen.value
}
function pickBatch (a) {
  batchOpen.value = false
  if (!selected.value.length) { toast('请先勾选要操作的单据', 'warn'); return }
  if (a.input) {
    dlg.value = { open: true, title: `${a.text}（${selected.value.length} 张）`, msg: '',
      needInput: true, ph: a.ph, value: '', busy: false, action: () => runBatch(a.op, { [a.input]: dlg.value.value }) }
    return
  }
  if (a.danger) {
    dlg.value = { open: true, title: `确认${a.text}？`, msg: `将${a.text}已勾选的 ${selected.value.length} 张单据。已入库的单据不会被取消，需要走退货单。`,
      needInput: false, ph: '', value: '', busy: false, action: () => runBatch(a.op, {}) }
    return
  }
  runBatch(a.op, {})
}
function closeDlg () { if (!dlg.value.busy) dlg.value.open = false }
async function runDlg () {
  const fn = dlg.value.action
  if (!fn) return
  dlg.value.busy = true
  try { await fn() } finally { dlg.value.busy = false }
}

/* 单行 / 批量共用的执行体：调用后端批量端点（单张也走它，后端按 ids 数组处理）。
   成功/失败逐单回报（失败带原因），刷新当前页让状态/计数/合计同步。 */
async function runOp (op, ids, extra) {
  const d = await psiApi.batchPurchases(op, ids, extra)
  const fails = (d.results || []).filter(x => !x.ok)
  /* v532b：状态/标记/备注都变了 ⇒ 先重拉当前页（计数与合计一并更新）。
     🔴 `lastBatch` **必须**在 `load()` 之后才赋值 —— `load()` 里（两个分支末尾）
        都有 `lastBatch.value = null`（换页 / 换筛选要让上一次的结果作废）。
        写在 `load()` 之前的话，结果条刚设好就被自己发起的这次刷新抹掉 ⇒ 用户永远
        看不到「成功几张、失败几张及原因」，而这是批量操作的硬要求（v532 实测修）。
     ⚠️ `d` 是局部变量，`load()` 之后照常可用 —— 不要为了"怕顺序错"去复制一份响应。 */
  await load(false)
  lastBatch.value = { op_label: d.op_label || op, ok_count: Number(d.ok_count || 0),
    fail_count: Number(d.fail_count || 0), fails }
  if (d.fail_count) {
    toast(`${d.op_label}：成功 ${d.ok_count} 张，失败 ${d.fail_count} 张 —— 失败原因见列表上方`, 'warn')
  } else {
    toast(`${d.op_label}完成：${d.ok_count} 张`, 'success')
  }
}
async function runBatch (op, extra) {
  const ids = [...selected.value]
  if (!ids.length) { toast('请先勾选要操作的单据', 'warn'); return }
  try {
    await runOp(op, ids, extra)
    dlg.value.open = false
  } catch (e) {
    toast(e.message || '批量操作失败', 'error')
  }
}
/** 单行操作（审核 / 反审核 / 取消）：复用同一后端端点，仅把 ids 换成单张。
   取消是危险动作，先弹确认；`busyOp` 防连点。 */
async function rowOp (op, r) {
  if (!canUpdate.value || busyOp.value) return
  if (op === 'cancel') {
    if (!r || !await confirm(`确认取消单据 #${r.order_no || r.id}？\n\n`
      + '已入库的单据不会被取消，需要走退货单。此操作不可恢复。')) return
  }
  busyOp.value = true
  try { await runOp(op, [r.id], {}) }
  catch (e) { toast(e.message || '操作失败', 'error') }
  finally { busyOp.value = false }
}

/* ---- 打印（只记数 + 浏览器打印）----
   🔴 「打印数」必须落库：只在前端打印不记数的话刷新就归 0，那一列等于假的。
      真正的打印由 `window.print()` 完成，这里只负责把计数更新到最新值。 */
async function bumpPrint (ids) {
  try {
    const d = await psiApi.batchPurchases('print', ids)
    const c = (d && d.counts) || {}
    rows.value.forEach(r => {
      const v = c[r.id]
      if (v !== undefined && v !== null) r.print_count = v
    })
  } catch (e) {
    toast(e.message || '打印计数未记录', 'error')
  }
}
async function rowPrint (r) {
  if (printing.value) return
  printing.value = true
  try {
    // v1019：按模板出纸；成功才记业务打印数。
    // 🔴 退货视图的 id 是另一套空间，绝不能拿去 bumpPrint（会把打印数记到同号采购单上）。
    const ok = await printDocument(isReturn.value ? 'purchase_return' : 'purchase_order',
      r.id, { docNo: r.order_no || '' })
    if (!ok || isReturn.value) return
    await bumpPrint([r.id])
  } finally {
    printing.value = false
  }
}
function rowCopy (r) { router.push(`/inventory/purchase/new?copy=${r.id}`) }

/* —— 单行操作按钮的可见性（与后端 `purchase_order_list` 的状态机一致）——
   🔴 可见性只由单据状态决定，不臆造后端不支持的动作。编辑入口仅采购订单有
   （采购退货单按 docTypes 约定无编辑入口）。审核/反审核/取消两态都可用。 */
function goEdit (r) { router.push(`/inventory/purchase/new?edit=${r.id}`) }
const EDITABLE = ['draft', 'pending_approval', 'cancelled']
function isEditable (r) { return !isReturn.value && EDITABLE.includes(r.status) }
/* 🔴 三个按钮**只属于采购单**：它们打的是 `/api/psi/purchase-orders/batch` 的
   approve / unapprove / cancel，而退货表的 id 空间是**另一套**（`purchase_returns`
   的 id=3 与 `purchase_orders` 的 id=3 是两张不相干的单）。v500 之前退货视图恒空、
   这些按钮碰不到；改查真表之后若不 gate 掉，点「取消」会**静默取消一张采购单**。 */
function canApprove (r) { return !isReturn.value && ['draft', 'pending_approval'].includes(r.status) }
function canUnapprove (r) { return !isReturn.value && ['confirmed', 'partial'].includes(r.status) }
function canCancel (r) { return !isReturn.value && !['cancelled', 'returned'].includes(r.status) }
/** v500：退货视图**自己**的「审核」—— 走 `approvePurchaseReturn`（`purchase_returns` 那套端点）。
    只有 `status === 'draft'` 才给（已过账的单点它是重复过账，后端会拒但界面不该先给假入口）。 */
function canApproveReturn (r) { return isReturn.value && r.status === 'draft' }

/* 到货逾期：有预计到货日期、且至今未入库（非已入库/已退货/已取消）⇒ 标「逾期」。
   纯前端判断（expected_date 已随列表下发），不依赖后端新接口。 */
function isOverdue (r) {
  if (!r || !r.expected_date) return false
  if (['received', 'returned', 'cancelled'].includes(r.status)) return false
  const exp = String(r.expected_date).slice(0, 10)
  if (!exp) return false
  const t = new Date(); t.setHours(0, 0, 0, 0)
  const d = new Date(exp + 'T00:00:00')
  return !isNaN(d.getTime()) && d < t
}

/* ---- 导出（当前勾选，未勾选则导出当前页）----
   🔴 v408：导出**跟随列设置**（顺序 + 显隐）—— 表里看到什么就导出什么。
      写死一份固定列会出现「表里没有的列被导出」与「表里有的列导不出」两个说法，
      而「同屏两个说法互相打脸」正是本仓一类专项缺陷。取值一律走 `colText`（唯一口径）。
   🔴 v408（P1-5）：CSV 的转义 / BOM / 文件名日期戳**上提到 `utils/csv.js`** ——
      详情页这一轮也要导出，规则留在页面里就变成两份（漏抄那份会静默输出乱码）。
      顺带修掉一个真问题：原先文件名用 `toISOString()`（**UTC**）⇒ 北京时间凌晨 0–8 点
      导出的文件标的是**前一天**，用户按文件名归档会以为导错了。改用 `localDateStamp()`。 */
function doExport () {
  const list = selected.value.length
    ? rows.value.filter(r => selected.value.includes(r.id))
    : rows.value
  if (!list.length) return
  const cols = visibleCols.value
  if (!cols.length) { toast('当前没有可导出的列，请先在列设置里勾选', 'warn'); return }
  const head = cols.map(c => c.label)
  const body = list.map(r => cols.map(c => colText(r, c.key)))
  downloadCsv(`采购单-${localDateStamp()}.csv`, [head, ...body])
}

/* 分页器的页码窗（当前页居中，最多 7 个） */
const pageNums = computed(() => {
  const n = pageCount.value, cur = page.value
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1)
  let s = Math.max(1, cur - 3)
  s = Math.min(s, n - 6)
  return Array.from({ length: 7 }, (_, i) => s + i)
})

function onDocClick () { batchOpen.value = false }

/* ══ v451（L3）：待审核退货草稿 ═══════════════════════════════════════════════
   🔴 为什么必须单列一块（而不并进主列表）：主列表的数据源是 `purchase_orders`
      （退货视图筛 `status='returned'`）。**草稿不快照任何采购单状态**（草稿的定义就是
      "什么都没发生"）⇒ 它在主列表里永远查不到。这里单独读 `GET /purchase-return-orders?status=draft`。
   🔴 审核 = `POST /purchase-return-orders/{id}/approve` —— 由后端做扣库存 + 冲应付 +
      回写源单，前端只发起。成功后**两个列表都要重拉**（草稿少一张、主列表可能多一张
      已退货的采购单）。
   ⚠️ 拉不到草稿**不阻塞**主列表（它是附加信息），但**不静默**：toast 一次原因。 */
const drafts = ref([])
const approvingId = ref(0)

/**
 * v500：**不再被调用**（主列表已能看见草稿）。保留函数体是为了 `approveDraft` 里
 * 那两处刷新仍然成立（`loadDrafts()` 退化为清空），以及将来若又要单开草稿视图时
 * 不用重写。**不要**在 `onMounted` / `watch(kind)` 里把它加回来 —— 见那两处注释。
 */
async function loadDrafts () {
  drafts.value = []
}

/** 审核一张**采购退货草稿**（v451 端点）。行内「审核」按钮（v500）走这一条。 */
async function approveDraft (row) {
  if (approvingId.value) return
  approvingId.value = row.id
  try {
    await psiApi.approvePurchaseReturn(row.id)
    toast(`退货单 ${row.order_no || ('#' + row.id)} 已审核（已扣库存并冲减应付）`, 'success')
    await load(false)          // 主列表刷新（该行从「草稿」档移到「已过账」档）
  } catch (e) {
    toast(e.message || '审核失败', 'error')
    await load(false)          // 失败可能是"已被别人审过"⇒ 拉一次让界面回到事实
  } finally {
    approvingId.value = 0
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   v678：行内操作模型 —— 「外面 ≤2 个主操作 + ⋯ 里其余」
   ──────────────────────────────────────────────────────────────────────────
   🔴 为什么要模型化（而不是继续在模板里堆 `v-if`）：
      改前操作列有 6 个 `v-if` 按钮 + 关联列 3 个链接，全部靠 `flex-wrap` 换行 ——
      实测一行最多塞 4 个（反审核 39 + 取消 26 + 打印 26 + 复制 26 + 3×10 间距 = 147px
      > 列内容宽 124px）⇒ 折 2 行 ⇒ 行高 43px；带「退货」的行更惨（48.6px）。
      **换行是唯一成因**，与字号/密度无关。
   🔴 判据是"主操作"而不是"我觉得它常用"：
      rank 1 = 状态机上的**主推进**（编辑 / 审核）；rank 2 = 反审核；rank 3 = 打印；
      其余（取消 / 复制 / 退货）= 9，一律进 ⋯。
      外面最多 `INLINE_MAX` 个 ⇒ 最宽组合是「反审核 + 打印 + ⋯」= 39+26+8+20 = 93px
      ≤ 124（`OP_W` 内容宽），单行成立；「编辑 + 审核 + ⋯」更窄（80px）。
      ⇒ 已入库/已退货这种**没有状态动作**的行，外面留「打印」（唯一日常动作），不会只剩一个 ⋯。
   🔴 取消（危险动作）**永不外露**：误点代价是真金白银，进 ⋯ 多一步正好当防呆。
   ⚠️ 退货虽在「关联」语义下，但它跳的是**退货建单页**（`?from_po=`），是动作不是查看 ⇒
      并入本列 ⋯，关联列只留「入库 / 货款」两个纯查看链接（2 个 = 62px，96px 列放得下）。
   ══════════════════════════════════════════════════════════════════════════ */
const INLINE_MAX = 2
const NO_ACT = { inline: [], more: [] }

/** 单行动作清单（**按状态机算可见性**，与后端一致；不臆造后端不支持的动作）。 */
function rowActions (r) {
  const all = []
  const busy = busyOp.value
  if (!isReturn.value && canUpdate.value && isEditable(r)) {
    all.push({ key: 'edit', text: '编辑', rank: 1, disabled: busy })
  }
  /* 退货视图的「审核」= 过账草稿（端点与采购单的批量审核**不是一套**） */
  if (canUpdate.value && canApproveReturn(r)) {
    all.push({ key: 'approveReturn', text: approvingId.value === r.id ? '审核中' : '审核', rank: 1, disabled: approvingId.value === r.id })
  }
  if (canUpdate.value && canApprove(r)) all.push({ key: 'approve', text: '审核', rank: 1, disabled: busy })
  if (canUpdate.value && canUnapprove(r)) all.push({ key: 'unapprove', text: '反审核', rank: 2, disabled: busy })
  if (canUpdate.value && canCancel(r)) all.push({ key: 'cancel', text: '取消', rank: 9, danger: true, disabled: busy })
  /* v500：打印计数 / 复制依赖**采购单**端点与编号空间 ⇒ 退货视图不给
     （给了就是"点了没反应"或"复制出一个空表单"的假入口）。 */
  if (!isReturn.value) all.push({ key: 'print', text: '打印', rank: 3, disabled: printing.value })
  if (!isReturn.value) {
    all.push({ key: 'copy', text: '复制', rank: 9, disabled: !canWrite.value, title: canWrite.value ? null : '没有新建权限，无法复制' })
  }
  /* v684：自由退货 ⇒ 不再按原单状态过滤（理由见 `goReturn` 上方）。 */
  if (!isReturn.value) all.push({ key: 'return', text: '退货', rank: 9 })
  const inline = []
  const more = []
  for (const a of all) (a.rank <= 3 && inline.length < INLINE_MAX ? inline : more).push(a)
  /* ⋯ 里把危险项排到最后（取消别顶在第一条，手指滑一下就点到） */
  more.sort((a, b) => (a.danger ? 1 : 0) - (b.danger ? 1 : 0))
  return { inline, more }
}

/** 每行算一次的索引（模板里 `rowActMap[r.id]`；避免一次渲染把 `rowActions` 调 3 遍/行）。 */
const rowActMap = computed(() => {
  const m = {}
  for (const r of rows.value) m[r.id] = rowActions(r)
  return m
})

/** 统一分发（外面按钮与 ⋯ 菜单项共用这一条，避免两处各写一份 `if` 链而漂移）。 */
function onRowAction (key, r) {
  switch (key) {
    case 'edit': return goEdit(r)
    case 'approveReturn': return approveDraft(r)
    case 'approve': return rowOp('approve', r)
    case 'unapprove': return rowOp('unapprove', r)
    case 'cancel': return rowOp('cancel', r)
    case 'print': return rowPrint(r)
    case 'copy': return rowCopy(r)
    case 'return': return goReturn(r)
  }
}

onMounted(async () => {
  document.addEventListener('click', onDocClick)
  /* 🔴 v415：**先**拉自定义字段定义，**再**同步云端列配置。
     反过来的话会有一条静默的丢列路径：`applySaved()` 以"已知列"过滤云端那份顺序，
     而此刻 `colMap` 里还没有自定义键 ⇒ 它们在 `known` 里被滤掉，只能作为"新增列"补到
     末尾（顺序丢了，且不会报错）。先拿定义，云端那份的顺序就被完整认下来。 */
  await loadCustomCols()
  // v411：云端列配置优先。**刻意不 await** —— 列设置的同步不该拖慢列表首屏；
  // 本地那份已经在 `loadCols()` 里应用过了，云端到了再覆盖（覆盖时列顺序会闪一次，
  // 但换来的是"换设备也一致"）。
  colPrefs.syncFromCloud()
  await loadBase()
  await load()
  /* v500：**不再**调 `loadDrafts()` —— 主列表已经能看见草稿（「草稿」状态页签 +
     行内「审核」按钮），v451 那条「待审核草稿卡片条」成了同一件事的第二个入口。
     ⛔ 两个入口的代价不是"多一个按钮"，而是将来改一处漏一处（本仓反复付学费那类）。 */
})
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
</script>

<style scoped>
/* v1013：`.inv-page` 规则随根元素收进 `PsiListShell.vue` 的 scoped 块 —— 本页不再留第二份。
   历史（v511 / v513 的来由，别再踩一遍）：`.inv-page` 撑满父级靠 `flex:1`（不是 `height:100%`
   —— 父级 `.page` 是 `min-height:100%` 高度 auto，height:100% 解析不出确定高度，flex 链断裂、
   `.table-wrap` 不成滚动容器、表头/合计行不冻结）。⛔ 不能写进全局 psi-list.css：全仓 12 页
   在用这个类且声明不一（4 页 display:block、3 建单页 min-height:100%），同权重只能靠加载顺序
   决胜（铁律 14）。 */
/* v501：`.ipl-acts`（页头动作组）随 `.page-hd` 一起删除 —— 新建 / 刷新已并入页签行右侧
   （`.psi-tabact`，共享样式在 psi-list.css）。 */

/* v451（L3）：待审核退货草稿条 —— 与筛选卡同族观感（`.card`），但用**警示色**左边框
   提醒"这里有没生效的单"，不与正常数据混同（深色/浅色主题下都靠 --war 一色成立）。
   margin 与 `.ipl-filter` 对齐（都是 12px 下距）。 */
.ipl-draft { margin-bottom: var(--sp-3); padding: var(--sp-3) var(--sp-5); border-left: 3px solid var(--war) }
.ipl-draft-hd { display: flex; align-items: center; gap: var(--sp-h10); flex-wrap: wrap; margin-bottom: var(--sp-2) }
.ipl-draft-n { color: var(--war); font-weight: 600; font-variant-numeric: tabular-nums }
.ipl-draft-tip { font-size:var(--fs-sm); color: var(--t3) }
.ipl-draft-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-h6) }
.ipl-draft-list li {
  display: flex; align-items: center; gap: var(--sp-4); flex-wrap: wrap;
  padding: var(--sp-h6) var(--sp-h10); border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm); font-size:var(--fs-base); color: var(--t1);
}
.ipl-draft-id { font-variant-numeric: tabular-nums; color: var(--t2) }
.ipl-draft-sup { min-width: 120px; flex: 1 }
.ipl-draft-wh { color: var(--t3); font-size:var(--fs-sm) }
.ipl-draft-amt { font-variant-numeric: tabular-nums; color: var(--p-ink) }
.ipl-draft-date { color: var(--t3); font-size:var(--fs-sm); font-variant-numeric: tabular-nums }

/* 筛选
   🔴 v501：筛选**行 / 标签 / 控件尺寸 / 按钮组 / 下拉三角**的样式已全部上提
      `styles/psi-list.css`（`.psi-frow` / `.psi-f` / `.psi-lb` / `.psi-sel` /
      `.psi-date` / `.psi-kw` / `.psi-fbtns` / `.psi-caret`）—— 三页唯一出处，
      这里不再留第二份（留了就是"改一处漂移两处"）。
      本页只剩筛选卡**外壳** `.ipl-filter`（它的内距/下距是本页值）。 */
.ipl-filter { margin-bottom: var(--sp-3) }
/* 「只看已标记」是**本页独有**的筛选控件（销售 / 调拨没有）⇒ 留在 scoped 里。
   v501：删掉原 `align-self:flex-end` —— 筛选行改 `align-items:center` 后它已居中，
   再写 flex-end 会让它比同行的下拉框低半格。 */
.ipl-chk-mark { margin-left: auto }

.ipl-link {
  border: none; background: none; padding: 0; font-size:var(--fs-base);
  color: var(--p-ink); cursor: pointer;
}
.ipl-link:hover { text-decoration: underline }
.ipl-link.strong { font-weight: 500; font-variant-numeric: tabular-nums }
.ipl-link:disabled { color: var(--t3); cursor: default; text-decoration: none }
.ipl-c-op .ipl-link + .ipl-link { margin-left: var(--sp-h10) }

/* 单行操作按钮：复用 .ipl-link 的观感，改为**恒定单行**的「主操作 + ⋯」。
   v678：这里曾是 `flex-wrap: wrap` —— 6 个按钮挤成 2 行，行高 32.8 → 43/48.6px。
     现在外面最多 2 个主操作（`rowActions()` 里定 INLINE_MAX=2），其余进 ⋯，
     ⇒ `nowrap` 才是正确约束：真挤不下时**暴露**（横向溢出）而不是偷偷换行涨行高。
     ⚠️ `align-items:center` 必须留着：⋯ 按钮 18px、文字按钮 18px，居中对齐才不歪。 */
.ipl-tbl td.ipl-c-op { white-space: nowrap; text-align: right }
.ipl-op { display: flex; flex-wrap: nowrap; align-items: center; gap: var(--sp-h6); justify-content: flex-end }
.ipl-op-btn {
  border: none; background: none; padding: 0; font-size:var(--fs-base);
  color: var(--p-ink); cursor: pointer; white-space: nowrap;
}
.ipl-op-btn:hover { text-decoration: underline }
.ipl-op-btn.danger { color: var(--danger-txt) }
.ipl-op-btn.danger:hover { background: var(--danger-bg); text-decoration: none }
.ipl-op-btn:disabled { color: var(--t3); cursor: default; text-decoration: none }

/* 到货逾期标识（纯前端，基于 expected_date + 状态） */
.ipl-overdue {
  display: inline-flex; align-items: center; justify-content: center; margin-left: var(--sp-h6); padding: 0 var(--sp-h6); height: 16px; line-height: var(--lh-none);
  font-size:var(--fs-xs); font-weight: 600; border-radius: var(--radius-sm); vertical-align: middle;
  color: var(--danger-txt); background: var(--danger-bg);
}

/* 批量结果条 */
.ipl-result {
  display: flex; align-items: flex-start; gap: var(--sp-h10); flex-wrap: wrap;
  margin: 0 0 var(--sp-3); padding: var(--sp-h10) var(--sp-4);
  border: 1px solid var(--border-subtle); border-left: 3px solid var(--suc);
  border-radius: var(--radius-md); background: var(--bg2); font-size:var(--fs-base);
}
.ipl-result.warn { border-left-color: var(--war) }
.ipl-rsum b { font-variant-numeric: tabular-nums }
.ipl-rsum .dan, .ipl-rlist { color: var(--danger-txt) }
.ipl-rlist { margin: 0; padding-left: var(--sp-5); width: 100% }
.ipl-result .ipl-link { margin-left: auto }

/* 表格
   🔴 v408：列宽**不再写在这里** —— 本表 `table-layout:fixed`，宽度权威来源是模板里的
      `<colgroup>`（见脚本「列设置」段）。原先每个 `.ipl-c-*` 各写一份 `width`，与 colgroup
      并存就是**第二个真相来源**（改一处必然漂移），且内容一撑就会把列撑宽、错开冻结偏移。
      这里只留**排版语义**（对齐 / 裁剪）。
   v496：`table-layout:fixed` 与「fixed 下声明宽度即硬值 ⇒ 超宽只能裁」的规则已随
      `.psi-tbl` 上提全局（`styles/psi-list.css`，销售/调拨页同款）；本页只留 min-width
      这一项**页面值**（列数比销售/调拨多 ⇒ 表格更宽）。 */
.ipl-card { padding: 0; overflow: hidden }
.ipl-tbl { min-width: 1700px }
.ipl-clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
/* v672：勾选列类名 `.ipl-c-chk` 退役，改用共享 `.psi-chk`（唯一源 styles/psi-list.css）。
   原因：本页那份只写了 `text-align:center`，缺了「左右内边距归零」⇒ 内容盒 8px < 13px
   复选框 ⇒ `text-overflow:ellipsis` 在复选框右边画出「…」（老板截图里的"三个小点"）。
   ⛔ 别再在页面 scoped 里补勾选列样式。 */
.ipl-c-op { text-align: right }
/* ── v470：表头可排序。可点列手型 + hover 高亮；指示器（⇅ 中性 / ↑ 升 / ↓ 降）贴标签后。
   中性图标常显是**有意的**：不给提示的话，用户根本不知道这几列能点（"功能做了但没人发现"）。 */
.ipl-tbl thead th.ipl-sh { cursor: pointer; user-select: none }
.ipl-tbl thead th.ipl-sh:hover { color: var(--p-ink) }
.ipl-sort-ind { display: inline-flex; vertical-align: middle; margin-left: 3px; color: var(--t3) }
.ipl-tbl thead th.ipl-sh:hover .ipl-sort-ind { color: var(--p-ink) }
.ipl-sort-ind svg.ico { width: 12px; height: 12px }
/* ── v470：关联单据穿透列（**仅采购单视图**）。
   v678：从「3 个链接」收到「2 个」（退货移进操作列 ⋯），列宽 108 → 96；
   两个两字链接 = 26+10+26 = 62px ≤ 内容宽 68（96 − 14×2）。
   🔴 为什么不是「把 3 个塞窄一点」：3 个要 90px 以上，任何 `padding` 微调都会在
      字号/字体回退时**静默裁掉第三个链接**（`.psi-tbl` 是 overflow:hidden）。
      宁可移走，不留一个"看不见但存在"的入口。 */
.ipl-c-rel { text-align: right }
.ipl-tbl td.ipl-c-rel { white-space: nowrap }
.ipl-rel { display: inline-flex; flex-wrap: nowrap; gap: var(--sp-h10); justify-content: flex-end }
.ipl-tbl td.num { font-variant-numeric: tabular-nums }

/* ---- 左侧冻结区（UI-SPEC §2.6.1「二、」的冻结约定）----
   v496：冻结实现已上提全局 `styles/psi-list.css`（`.psi-frz` + `.psi-frz-1..4`，
   left 偏移经 `<table :style="--psi-frz-N">` 由本页的 LEFT_* 常量送来 ——
   那些常量 = colgroup 各列宽之和，改列宽时偏移自动跟着走，不会再漂移）。
   偏移值：复选框 0 / 序号 36 / 固定冻结列（单据编号）82 / 第二冻结列 212。
   ⛔ 不要在本文件里再写一份 `.ipl-frz-*`（那就是第二个真相来源）。 */

.ipl-mark { display: inline-flex; margin-left: var(--sp-1); color: var(--war); vertical-align: middle }

.ipl-tbl tfoot td {
  padding: var(--sp-h10) var(--sp-4); background: var(--bg2); font-weight: 600;
  border-top: 1px solid var(--bd); font-variant-numeric: tabular-nums;
}
.ipl-ft-lb { text-align: center; color: var(--t1) }
.ipl-ft-num { color: var(--t1) }

/* ══ v415（P2-7）列设置面板里的「自定义字段」块 ══════════════════════════════
   外壳 `.col-menu-add` / `.col-menu-del` / `.cm-label` 是**全局层已有**的件
   （`variables.css`，与 `/forecast` 面板同源）⇒ 直接复用，不另抄一份定位。
   这里只补三样本页独有的小件：行内输入框 / 类型下拉 / 失败说明。
   🔴 不复用 `.col-menu-schemes .scheme-name-ipt`：它被**后代选择器**限定在
      `.col-menu-schemes` 容器内，放到 `.col-menu-add` 里不会生效（引用了会假绿）。 */
.ipl-cm-in {
  flex: 1; min-width: 0; height: 24px; padding: 0 var(--sp-h6); font-size:var(--fs-sm);
  border: 1px solid var(--bd); border-radius: var(--radius-sm);
  background: var(--bg); color: var(--t1);
}
.ipl-cm-in:focus { border-color: var(--p); outline: 2px solid var(--p); outline-offset: -2px }
.ipl-cm-sel {
  height: 24px; padding: 0 var(--sp-1); font-size:var(--fs-sm); flex: none;
  border: 1px solid var(--bd); border-radius: var(--radius-sm);
  background: var(--bg); color: var(--t1);
}
/* 行内「改名」按钮：比照 `.col-menu-del` 的体量，但**不用**它的红色 hover ——
   改名不是破坏性动作，染红会让人以为改个名也会丢数据。 */
.ipl-cm-i {
  border: none; background: none; color: var(--t3); cursor: pointer;
  font-size:var(--fs-xs); padding: 1px var(--sp-1); border-radius: var(--radius-sm); flex: none;
}
.ipl-cm-i:hover { color: var(--p-ink); background: var(--bg2) }
/* 读定义失败 / 无权限的说明：**必须显式**（藏起来用户会以为这页没有这个功能） */
.ipl-cm-err { font-size:var(--fs-xs); color: var(--danger-txt); line-height: var(--lh-tight); flex-basis: 100% }

/* 分页器
   🔴 v501：整段删除 —— 分页器改共享件 `PsiPager.vue`，样式随 `psi-list.css` 的
      `.psi-pager` / `.psi-pg-*`（三页唯一出处）。本页 scoped 里再留一份就是
      第二个真相来源（且共享件根元素虽带本页 scope id，类名已不匹配 ⇒ 留着也无效）。 */

/* 批量操作浮层 */
.ipl-mask {
  position: fixed; inset: 0; z-index: var(--z-modal);
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .35);
}
.ipl-dlg { width: min(400px, 92vw); padding: var(--sp-5) }
.ipl-dlg-hd { font-size: var(--fs-lg); font-weight: 600; margin-bottom: var(--sp-h10) }
.ipl-dlg-msg { font-size:var(--fs-base); color: var(--t2); margin-bottom: var(--sp-3) }
.ipl-dlg .input { margin-bottom: var(--sp-4) }
.ipl-dlg-ft { display: flex; justify-content: flex-end; gap: var(--sp-2) }

/* 打印：只留数据表；单张打印时只留那一行。合计行在打印稿里略去（复选框/操作列被隐藏，
   tfoot 的 colspan 会错位 ⇒ 与其印一行错位的数字，不如不印）。 */
@media print {
  /* v510：`.page-hd` 已整块删除（页头退役），工具栏 `.psi-tb` 也已退役、动作组收进
     `.psi-tabbar`（`.psi-acts`）—— 两者的打印隐藏规则都已上提 `psi-list.css`
     （三页唯一出处），这里不再列（列了也是死选择器：类名已不匹配）。
     本页只剩自己外壳的部分：筛选卡 / 批量结果条 / 浮层 / 列设置面板。 */
  /* v1013：`.col-set-modal / .col-set-overlay` 两条已删 —— 面板改由共享件渲染，
     元素带的是它的 scope id，本页 scoped 规则不再匹配（留着就是死选择器）；
     全局 `styles/col-menu.css` 的 @media print 已有同一条，不需要第二份。 */
  .ipl-filter, .ipl-result, .ipl-mask { display: none !important }
  .ipl-card { border: none; box-shadow: none }
  .ipl-card .table-wrap { overflow: visible; border: none; border-radius: 0 }
  /* 打印稿一次性摊开 ⇒ 回到 auto 布局按纸张宽度收缩；fixed + colgroup 硬宽会溢出纸面 */
  .ipl-tbl { min-width: 0; width: 100%; table-layout: auto }
  /* v672：勾选列已改用共享 `.psi-chk`，它的隐藏规则在 psi-list.css 的 @media print（唯一出处）。 */
  .ipl-c-rel, .ipl-c-op { display: none !important }
  .ipl-tbl tfoot, .ipl-mark { display: none !important }
  /* 冻结列回静态已随 .psi-frz 上提全局（psi-list.css 的 @media print）—— 三页同一条。 */
  .ipl-tbl.print-one tbody tr:not(.print-target) { display: none !important }
  .psi-on { background: transparent !important }
}

/* 窄屏：筛选行整体转竖排（每个筛选项占满一行，标签与输入框仍同行）
   🔴 v501：`.psi-frow` / `.psi-f` / `.psi-fbtns` 是共享类 ⇒ 窄屏规则也得上提
      `psi-list.css`，否则三页各写一份、数值必然漂移。这里只留本页私有控件。 */
@media (max-width: 640px) {
  .ipl-chk-mark { margin-left: 0 }
}
</style>
