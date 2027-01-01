<template>
  <!--
    编辑网格的**一行**（v654 从 Forecast.vue 拆出）。
    ============================================================
    为什么要拆：单组件里 `cross.rows` 的任一格变化都会让整个 Forecast 组件的
    render effect 失效 ⇒ **294 行 × 53 列全部重建 vnode + patch**。实测（tenant 1，
    期次 36）停手后一次 flush 为 143~186ms，CPU profile 里 `(program)` 105ms +
    两个模板渲染匿名函数 21ms 全在 patch 上，而 `rowSumOf`／校验扫描合计不到 20ms。

    🔴 拆开的**收益前提**是：本组件只依赖「本行」与「全局且低频」的状态。
       下面三个 computed 刻意在本组件内按本行重算，**不能**改成读父组件的全表数组：
         · issues —— 父组件原先是 `cellIssueIndex`（全表 Map），任一格变则全表失效
         · sum    —— 原先 `rowSumArr[ri]`（全表 computed 数组），同上
         · warn   —— 原先 `rowWarnArr[ri]`，同上
       把它们留在父级 = 所有行一起重渲染 = 拆组件毫无意义。

    🔴 不改渲染结果：本组件产出的 DOM 与拆分前**逐节点一致**（结构 + 计算样式由
       `tests/perf/forecast-style-snapshot.mjs` 在真机逐元素逐属性比对，不是靠肉眼）。
  -->
  <tr :class="{ 'cur-row-hd': ctx.isCurRowHd(ri), 'row-sel': ctx.inRowSpan(ri), 'pick-sel': !!row._sel, 'cond-warn': ctx.condWarnOn && warn === 'low', 'new-row': row._new }" :aria-selected="ctx.inRowSpan(ri) || row._sel ? 'true' : null" :aria-current="ctx.isCurRowHd(ri) ? 'true' : null" v-show="ctx.rowBaseShown(ri)">
    <td class="td seq-cell" :class="{ 'row-bad': hasIssue }" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">
      <div class="seq-in">
        <!-- v615：`@mousedown.stop` 是硬要求 —— 序号格本身的 mousedown 会启动**整行选择轴**
             （onRowDown），不挡住的话勾一个复选框会连带把整行铺蓝、并搬走焦点。 -->
        <input v-if="ctx.editMode" type="checkbox" class="row-pick" :checked="!!row._sel"
               :title="row._sel ? '已选中：' + (row.name || '（无名称）') : '选中这一行（配合工具栏「批量操作」）'"
               @mousedown.stop @click.stop="ctx.toggleRowSel(ri, row)">
        <span class="seq-num">{{ ri + 1 }}</span>
      </div>
    </td>
    <td v-for="(c,  ci) in ctx.visibleCols" :key="c.key" :class="['td', c.cls, ctx.pasteLandCls(ri, ci), { frozen: c.fixed || c.key === ctx.frozenExtra, selected: ctx.selected.r === ri && ctx.selected.c === ci, 'sel-col': ctx.inColSpan(ci), 'range-sel': ctx.inRange(ri, ci), invalid: issueAt(ci) !== '', flash: flashHere(ci) }]" :style="c.fixed ? 'left:' + ctx.frozenLeftOf(c.key) : (c.key === ctx.frozenExtra ? 'left:' + ctx.frozenRight() : '')" :data-r="ri" :data-c="ci" :title="issueAt(ci) || null" @mousedown="ctx.onCellDown(ri, ci, $event)" @mouseover="ctx.onCellOver(ri, ci)">
      <template v-if="c.key === 'name'">
        <!-- v215：商品名候选**自建面板**（替掉原生 datalist）。
             🔴 为什么必须自建：datalist 的过滤由浏览器定（Safari 只认前缀）、
                只按 value 匹配 ⇒ 条码后四位 / 拼音首字母**无从表达**。
             ⚠️ `@input` 里开面板（datalist 时代没有这一格的输入事件）；
                `@keydown` 上下选 / 回车选中 / Esc 关闭；`@blur` 关闭。 -->
        <input v-model="row.name" class="cell-input cell-name" :placeholder="ctx.namePh" :style="ctx.namePadStyle(row)" :title="row.name || ''" :data-r="ri" :data-c="ci" @focus="ctx.onFocusCell(ri, ci, $event)" @input="ctx.onNameInput(row, ri, ci, $event)" @keydown="ctx.nameSugKey" @blur="ctx.nameSugClose" @change="ctx.onCellChange">
        <!-- v211（P1-1）：商品名称**补全候选** —— 数据源是 /api/products/grid 下发的**全量商品主档**
             （约 428 条），不是本期那 158 行。
             🔴 为什么这一格最值得补：保存时 `prodPayloadOf` 会把 name 一起回写**商品档案**
                （走 productsApi.bulkUpsert）⇒ 名字打歪一次就等于**给档案里添一条错商品**，
                比「打错字」严重得多（下游的对账/返利/统计都会带上它）。
             原实现这一格**既无候选、也没有 @change** —— 后者是个静默缺陷：
                商品名改动不进撤销栈（`_pendingCell` 只在 onCellChange 里消费），
                改了之后 Ctrl+Z / 「回退」都还原不了，也不点亮状态条。
             ⚠️ 照 1026 行同款「**仅首行渲染一份**」：每行都渲染会得到重复 id + 428×行数 个
                option 节点（实测同类做法会让点击展开时标签页卡死）。
             ⚠️ 非编辑态不渲染（查看态没有输入框，白挂 428 个节点）。
             ⚠️ option 的 `label` 在 Chrome 里是**下拉里显示的辅助文字**、`value` 才是填入值
                ⇒ label 放「名称 · 规格」，用户在下拉里看到规格便于区分同名的不同规格。 -->
        <!-- datalist 已由下面的**自建面板**取代（v215）。刻意**不保留空壳 datalist** ——
             留着会被别处的 `list=` 意外命中（v212 数量格那条注释里的同款教训）。 -->
        <div class="name-badges">
          <span v-if="warn === 'low'" class="warn-badge" title="低于安全库存"><Icon name="alert-triangle"/></span>
          <span v-else-if="warn === 'short'" class="warn-badge short" title="短保（保质期≤7天）"><Icon name="alert-triangle"/></span>
          <span v-if="ctx.lossWarn(row)" class="loss-badge" :class="ctx.lossWarn(row)" :title="ctx.lossTip(row)"><Icon name="flame"/></span>
          <span v-if="ctx.rtBadge(row)" class="rt-badge" :class="ctx.rtBadge(row)" :title="ctx.rtBadgeTip(row)"><Icon name="bell"/></span>
          <span v-if="ctx.rowNote(row) && canDo('data', 'update')" class="note-badge" :title="ctx.rowNote(row)" @click="ctx.setRowNote(ri)"><Icon name="message"/></span>
          <span v-else-if="ctx.rowNote(row)" class="note-badge" style="cursor:default" :title="ctx.rowNote(row)"><Icon name="message"/></span>
          <span v-if="ctx.hsMap[row.product_id] !== undefined && ctx.hsMap[row.product_id] < 60" class="hs-badge" :title="'健康分 '+ctx.hsMap[row.product_id]+'（偏低，需补全资料）'"><Icon name="lightbulb"/></span>
          <!-- v613：已点「加入本期清单」但还没保存成功的行必须看得见 ——
               否则保存被校验/冲突拦下后，用户只记得「我点过按钮」，回来却找不到哪些行标记过，
               再点一次按钮数还对不上（候选已排除它们）。 -->
          <span v-if="row._listAdd" class="listadd-badge" title="保存后加入本期清单（小程序里可搜到）">待上架</span>
          <!-- v614：撤下同理，标记必须看得见：保存被拦下后回来看不出哪些行已被标记。 -->
          <span v-if="row._listDel" class="listdel-badge" title="保存后从本期清单撤下（门店在小程序搜不到）">待撤下</span>
        </div>
      </template>
      <template v-else-if="c.edit === 'text' && c.options && c.options.length">
        <input v-model="row[c.key]" class="cell-input cell-wide" :placeholder="c.label" :data-r="ri" :data-c="ci" :list="'opt-' + c.key" @focus="ctx.onFocusCell(ri, ci, $event)" @change="ctx.onCellChange">
        <!-- 共享 datalist：仅首行渲染一份，避免每行重复 id + 海量 option 节点导致点击展开时标签页崩溃 -->
        <datalist v-if="ri === 0" :id="'opt-' + c.key">
          <option v-for="o in c.options" :key="o" :value="o"></option>
        </datalist>
      </template>
      <template v-else-if="c.edit === 'text'">
        <input v-model="row[c.key]" class="cell-input cell-wide" :placeholder="c.label" :data-r="ri" :data-c="ci" @focus="ctx.onFocusCell(ri, ci, $event)" @change="ctx.onCellChange">
      </template>
      <!-- v926（2026-11-16）：**空数字格不再显示淡点占位 `·`**（用户要求，与查看态一致）。
           `·` 原本靠 `.cell-input::placeholder{opacity:.4}` 画成浅灰小点，作用只是"这里能填"；
           但编辑态一屏 35 行 × 20 列，满屏 4000 个点反而成了噪点，真数字被淹没。
           现在空格=纯空，**"能填"靠白底 + 聚焦框表达**；不影响录入/校验/保存任何链路
           （`:value` 与 `@input`/`@change` 一字未动，placeholder 只是绘画提示，不进模型）。 -->
      <template v-else-if="c.edit === 'num'">
        <input :value="row[c.key] ?? ''" class="cell-input cell-num" type="text" :inputmode="c.num === 'int' ? 'numeric' : 'decimal'" :data-r="ri" :data-c="ci" @focus="ctx.onFocusCell(ri, ci, $event)" @input="ctx.numInput($event, row, c.key)" @change="ctx.numCommit($event, row, c.key)">
      </template>
      <!-- v860（2026-11-13）：到货周期从「只读」放开成可写可粘（`edit:'days'`）。
           输入框收 `3` / `+3` / `3天`，提交走 `parseArrivalDays`（utils/arrival.js 唯一实现），
           行对象里存整数。⚠️ 不做 `@input` 实时写：'+' '天' 这类中间态必须先攒在输入框里，
               否则边打边解析会把 '+3天' 判成非法（与 numCommit 里"不能边打边收敛"同一个理由）。 -->
      <template v-else-if="c.edit === 'days'">
        <input :value="daysVal(ci, c.key)" class="cell-input cell-num" type="text" inputmode="numeric" :data-r="ri" :data-c="ci" @focus="daysFocus(ci, $event)" @input="daysInput($event, ci)" @change="daysCommit($event, c.key)" @blur="daysBlur()">
      </template>
      <!-- v860：下单日（`edit:'rule'`）—— 显示人话（每天 / 隔天·单号组 / 周一三五），存紧凑串（`p:odd` / `w:1,3,5`）。
           ⚠️ 用 `:value` + `@change` 而不是 `v-model`：v-model 会把 '隔天·单号组' 这类人话原样写进行对象，
              保存时被后端 `normalize_order_rule` 拒掉 ⇒ 整列不写、且不报错（静默丢数据）。 -->
      <template v-else-if="c.edit === 'rule'">
        <input :value="ruleVal(ci)" class="cell-input cell-wide" :placeholder="c.label" :data-r="ri" :data-c="ci" @focus="ruleFocus(ci, $event)" @input="ruleInput($event, ci)" @change="ruleCommit($event, c.key)" @blur="ruleBlur()">
      </template>
      <!-- v184：只读列（edit:'ro'）—— 有**展示**、没有写入口。
           ⚠️ 这里刻意不放 input：本列（到货周期）唯一写入口是「预报导入」，
              后端 bulk_upsert 的字段白名单里没有 arrival_lead_days ⇒
              摆个输入框就是**假旋钮**（用户改了、保存后静默回旧值、且不报错）。
           文案与查看态共用同一个 fmt（masterVal 也走 fmt）⇒ 两态显示必然一致。 -->
      <template v-else-if="c.edit === 'ro'">
        <span class="cell-ro">{{ c.fmt ? c.fmt(row) : (row[c.key] != null && row[c.key] !== '' ? row[c.key] : '—') }}</span>
      </template>
      <!-- v598（D1）：「本次改过」角标（右上角小三角）。单列判定见 cellDirty 注释；
           只对可编辑列显示 —— 只读列（到货周期）永远不会有改动，基线里也没有它。 -->
      <span v-if="c.edit !== 'ro' && ctx.cellDirty(row, 'm:' + c.key)" class="cell-dirty-dot" aria-label="本次改过" title="这一格本次改过（尚未保存）"></span>
      <!-- v211（P1-3）：错误角标 —— **触屏唯一能读到「为什么错」的入口**（td 的 title 要悬停，
           平板/手机没有悬停）。桌面侧它也顺带把「哪一格错了」标得比纯红框显眼。 -->
      <span v-if="issueAt(ci)" class="cell-err-dot" :title="issueAt(ci)" @mousedown.stop.prevent @click.stop="ctx.showCellErr(ri, ci)" aria-label="查看此格的错误原因"><Icon name="alert-triangle"/></span>
      <span v-if="ctx.selAxis === 'cell' && ctx.selected.r === ri && ctx.selected.c === ci" class="fill-handle" @mousedown.prevent.stop="ctx.startFill(ri, ci, $event)" @dblclick.stop.prevent="ctx.autoFillDown(ri, ci)" title="拖拽填充（双击 = 向下填到已报数量的末行）"></span>
    </td>
    <td v-for="(u, ui) in ctx.cross.units" :key="u.name" v-show="!ctx.isHiddenUnit(u)" class="qty-cell" :class="[ctx.pasteLandCls(ri, ctx.visibleCols.length + ui), { selected: ctx.selected.r === ri && ctx.selected.c === ctx.visibleCols.length + ui, 'sel-col': ctx.inColSpan(ctx.visibleCols.length + ui), 'range-sel': ctx.inRange(ri, ctx.visibleCols.length + ui), invalid: issueAt(ctx.visibleCols.length + ui) !== '', 'warn-low': warn === 'low', 'warn-short': warn === 'short', 'diff-chg': ctx.snapCompare && ctx.cellDiff(ri, ui) !== 0, flash: flashHere(ctx.visibleCols.length + ui), 'cell-soft-miss': softAtUi(ui) === 'miss', 'cell-soft-over': softAtUi(ui) === 'over' }]" :style="ctx.heatOf(row, u.name).style" :data-r="ri" :data-c="ctx.visibleCols.length + ui" :title="issueAt(ctx.visibleCols.length + ui) || ctx.heatOf(row, u.name).title || null" @mousedown="ctx.onCellDown(ri, ctx.visibleCols.length + ui, $event)" @mouseover="ctx.onCellOver(ri, ctx.visibleCols.length + ui)">
      <!-- v211（P1-2）：补 `inputmode` —— 触屏设备（平板 / 手机开网页）点这一格直接弹**数字键盘**。
           ⚠️ 不能只靠 `type="number"`：iOS 会弹数字键盘，但部分安卓浏览器不给 ⇒ 加 inputmode 是双保险。
           ⚠️ 只有**数量**用 numeric（整数）；单价有 `step="0.01"`（两位小数）必须用 decimal，
              否则安卓上小数点键会消失，用户永远填不了小数价。 -->
      <!-- v661：`:value` 走 `ctx.qtyCellShown()`（报量 + 分摊），用户手动改这一格即"接管"
           （见 Forecast.vue::qtyCellTakeOver）—— 否则填 60 会被显示成 60+分摊，越改越乱。 -->
      <!-- v892：去掉 `:list="ctx.qtyListFor(...)"` —— 数量格的「上期/其它客户」候选 datalist
           会在**每次点击/聚焦该格**时由浏览器自动展开成面板，压住相邻行，反而拖慢逐格录数。
           用户 2026-11-14 明确要求删除。`onFocusCell` 仍保留（选区 / 旧值快照 / 单击全选都靠它）。 -->
      <!-- v926：客户数量格的 `placeholder="·"` 也已去掉 —— 这一列是**空格最多**的
           （853 报单格里有 800+ 个空），满屏淡点最扎眼。去掉后与查看态一致：空就是空。 -->
      <!-- 🔴 v947：`:value` 走**本行函数** `qtyVal()`，不直接调 `ctx.qtyCellDisplay()` ——
           空格子点进去要显示空框、敲 6 就是 6（详见 setup 里 `qtyTyping` 那段血泪）。
           `@input`/`@change` 仍由父级收口（归一 / 防抖 / 落值 / 校验一个字没动）。 -->
      <input :value="qtyVal(u, ui)" class="cell-input cell-qty" type="text" inputmode="numeric" :data-r="ri" :data-c="ctx.visibleCols.length + ui" :class="ctx.qtyAllocCls(row, u.name)" :title="issueAt(ctx.visibleCols.length + ui) || null" @focus="qtyFocus(u, ui, $event)" @blur="qtyBlur()" @input="qtyInput($event, u, ui)" @keydown="qtyKey" @change="ctx.onQtyCellCommit($event, row, u.name)" @mouseenter="ctx.openPtTipLines($event, issueAt(ctx.visibleCols.length + ui) ? [] : ctx.qtyAllocTipLines(row, u.name))" @mouseleave="ctx.closePtTip">
      <!-- v598（D1）：数量格的「本次改过」角标 —— 同 master 列，cid 用 `q:` 前缀带客户名。 -->
      <span v-if="ctx.cellDirty(row, 'q:' + u.name)" class="cell-dirty-dot" aria-label="本次改过" title="这一格本次改过（尚未保存）"></span>
      <!-- v211（P1-3）：同主档列的角标。这里用与本格 title **同一个判据**，
           否则角标和悬停会各说一套。 -->
      <span v-if="issueAt(ctx.visibleCols.length + ui)" class="cell-err-dot" :title="issueAt(ctx.visibleCols.length + ui)" @mousedown.stop.prevent @click.stop="ctx.showCellErr(ri, ctx.visibleCols.length + ui)" aria-label="查看此格的错误原因"><Icon name="alert-triangle"/></span>
      <!-- v894：**疑点标记重做**（原 v212 的「右上角黄角标」）。
           为什么改：旧角标 13×11 贴 `right:0/top:0`，而数量格的数字**右对齐**、距右边缘仅 6px
           ⇒ 角标整块压在数字上。真机实测期次 47 改单态有 **169 个**「疑漏订」格，
           这些格的显示值正是 `0`（宽约 7px），被角标 **100% 遮住**，看上去像"这一格没填"，
           而业务上恰恰相反 —— 上期有量、本期是 0，最该被看见。
           现在：**左下角 7px 三角**（Excel「此格有批注」的惯例，也与本表左上=硬错、右上=改过、
           右下=填充柄的角标语言一致）。归属靠格子本身表达，不靠离数字的远近；零遮挡。
           点三角 = 看原因（原行为不变），点数字 = 正常进格编辑（旧角标压在数字上，点数字等于点角标）。
           ⚠️ `z-index` 必须 < 6（`.seq-cell` / `.frozen` 都是 6）—— 否则横向滚动时
              标记会浮在冻结列**上方**，像贴错了格子。 -->
      <span v-if="softAtUi(ui)" class="cell-soft-dot" :class="'soft-' + softAtUi(ui)" :title="ctx.cellSoftMsg(ri, ui)" @mousedown.stop.prevent @click.stop="ctx.showCellSoft(ri, ui)" role="button" aria-label="查看此格的疑点"></span>
      <span v-if="ctx.selAxis === 'cell' && ctx.selected.r === ri && ctx.selected.c === ctx.visibleCols.length + ui" class="fill-handle" @mousedown.prevent.stop="ctx.startFill(ri, ctx.visibleCols.length + ui, $event)" @dblclick.stop.prevent="ctx.autoFillDown(ri, ctx.visibleCols.length + ui)" title="拖拽填充（双击 = 向下填到已报数量的末行）"></span>
    </td>
    <td class="num calc sum" :class="[warnCls, ctx.moqWarn(row) === 'below' ? 'moq-below' : '']" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">{{ fmt(sum) }}</td>
    <td class="num calc boxes" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)"><span :class="{ 'miss-price': boxMissing(row) }">{{ boxText(row) }}</span></td>
    <!-- v662：建议列一律按「件」显示（后端与弹窗同一算层）；建议为 0 但到货前会断货时，
         显示缺口数而不是一个光秃秃的 0 —— 否则用户会以为"不用补"而断货。 -->
    <td v-if="ctx.showSuggest" class="num calc suggest" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)" :title="row.suggest > 0 ? ('建议 ' + row.suggest + ' ' + (row.suggestBigUnit || '件') + '（' + (row.suggestQty || 0) + (row.suggestUnit || '') + '）；点「采纳」写入加单') : (row.leadGap > 0 ? ('按到货间隔不用补货，但到货前（提前下单期）约缺 ' + row.leadGap + (row.suggestUnit || '') + '，需另补或催在途') : '点工具栏「补货建议」填入')">
      <template v-if="row.suggest > 0">{{ fmt(row.suggest) }}<button class="mini-btn" @click="ctx.adoptSuggestion(ri)">采纳</button></template>
      <template v-else-if="row.leadGap > 0"><span class="sg-gap">缺{{ row.leadGap }}</span></template>
      <span v-else class="hint">—</span>
    </td>
    <!-- v895：加减单格 —— **小单位**录入（行字段 `extraQty` 仍是箱，换算只在父级 onExtraInput/Commit 一处）。
         三个视觉层次：
           · 负数红字（`.cell-minus`，既有）—— 向下取整的零头就是负数，一眼看出"少订了"；
           · `extra-auto`（斜体）—— 这个数是**系统预填**、不是你填的；悬停说明里写死算法；
           · `xm-alert`（既有）—— 分不到人头上等高危状态。
         v898：右上角那个状态角标（`pt-xm-b`）在**分摊结果与本格数字相等时文本为空**
           —— 与输入框重复的两个数并排会让人以为其中一个错了（用户 2026-11-15 报障
           「减4组 -4组」）。文本为空时绝对定位的空 `<b>` 不占位，但 `v-if` 判据要留着，
           悬停那张「分给谁各多少」的表挂在同一个判据上（`ptExtraTip`）。
         ⚠️ 输入用 `extraCellValue(row, ri)`（带"正在输入原串"缓冲），**不要**直接写
            `row.extraQty` —— 那会把中间态（"-" / "12."）当场抹回去，见父级 extraEdit 注释。 -->
    <td class="num calc extra pt-xmtd" :class="ctx.ptExtraCellCls(row)" :data-r="ri" :data-c="ctx.C_EXTRA_INPUT"><input :value="ctx.extraCellValue(row, ri)" class="cell-input cell-qty" :class="{ 'cell-minus': ctx.extraShowSmall(row) < 0, 'xm-alert': ctx.ptExtraAlert(row), 'extra-auto': ctx.extraIsAuto(row) }" type="text" inputmode="numeric" :data-r="ri" :data-c="ctx.C_EXTRA_INPUT" @focus="ctx.onFocusCell(ri, ctx.C_EXTRA_INPUT, $event)" @input="ctx.onExtraInput($event, row, ri)" @change="ctx.onExtraCommit($event, row, ri)" @mouseenter="ctx.openPtTip(row, $event, true)" @mouseleave="ctx.closePtTip"><!-- v318：一键分摊入口。**只在编辑态**出现（比例写档案、加单量回填本行，都属"改单"范畴），
         readonly 态不放开 —— 免得在"只是看一眼"的状态下误写全期目标档案。
         v336：判据从「有目标且有承接人」放宽为「**有人可分**」
         （后端 `alloc_members` 唯一判定：目标承接人 或 本期报单人）。
         且**只有 ≥2 人时才出按钮** —— 只有一个人可承接时分摊是恒等映射，
         弹窗纯属打扰（用户 2026-09-30 拍板方案 B）。
         ⚠️ readonly 态不出按钮，但**悬停说明两种状态都给**（见 `ptExtraTip`，
            `editable` 只决定"这一格怎么填"那几句给不给 —— 查看态没有输入框）。
         🔴 @click 参数**直接传 row**：本行 v-for 遍历的正是 cross.rows（编辑态唯一实例）。
         不要再套一层「按 product_id 回查」——**同品多行**时会命中错行，回填加单量就写到别人头上。 -->
      <!-- v899（用户 2026-11-15 拍板）：按钮**就是状态** ——
           未分摊 ⇒ 「分摊」琥珀（待办，用琥珀不用红：这一列红字已铺满「负数=减单」，
           红按钮混在红数字里反而不显眼；橙是这格唯一的橙，一眼跳出来）；
           已分摊 ⇒ 「已分」绿（--ok-green / --ok-green-bg）。
           ⚠️ 文案用两字「已分」不是三字「已分摊」：按钮只有 26×16px，
              三字要把按钮加宽 12px、把数字区从 54px 压到 40px（v886 血案换来的宽度，别退回去）。
           ⚠️ 数字**不染色** —— 字号颜色在本列专属于「正负」语义（负=减单，红字），
              再叠一层「分没分」会让"被砍了多少"这个风险信号被绿色抹掉。 -->
      <button v-if="ctx.hasAllocTarget(row)" type="button" class="pt-alloc-btn" :class="ctx.allocApplied(row) ? 'pt-alloc-done' : 'pt-alloc-todo'" @mouseenter="ctx.openPtTipLines($event, ctx.ptAllocBtnTipLines(row))" @click.stop.prevent="ctx.openAlloc(row)">{{ ctx.allocApplied(row) ? '已分' : '分摊' }}</button><b v-if="ctx.ptExtraMark(row)" class="pt-xm-b pt-xm-abs" :class="'has-' + ctx.ptExtraMark(row).kind">{{ ctx.ptExtraMark(row).text }}</b></td>
    <td class="num calc final" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)"><b>{{ fmt(rowFinalQty(row)) }}</b></td>
    <!-- v880：单价列默认隐藏，由「列设置」勾选后显示。判据与父模板 thead / 表尾 / editColKeys
         同源（ctx.showPrice = calcColOn('price')），四处必须同增同减，否则整表逐列错位。 -->
    <td v-if="ctx.showPrice" class="num calc price" :class="{ 'miss-price': pricePerCase(row) == null }" :data-r="ri" :data-c="ctx.C_PRICE_INPUT"><input :value="row.casePrice ?? ''" class="cell-input cell-price" :class="{ 'manual-price': Number(row.casePrice) > 0 }" type="text" inputmode="decimal" :placeholder="pricePh(row)" :title="priceTitle(row)" :data-r="ri" :data-c="ctx.C_PRICE_INPUT" @focus="ctx.onFocusCell(ri, ctx.C_PRICE_INPUT, $event)" @input="ctx.numInput($event, row, 'casePrice')" @change="ctx.onCasePriceChange(row, $event)"></td>
    <td class="num calc amount" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)"><span :class="{ 'miss-price': pricePerCase(row) == null }">{{ amountValue(row) != null ? fmt(amountValue(row)) : (factoryPrice(row) <= 0 ? '缺价' : '缺规格') }}</span></td>
    <td v-if="ctx.compareOn" class="num calc" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">{{ ctx.prevQty(row) != null ? fmt(ctx.prevQty(row)) : '—' }}</td>
    <td v-if="ctx.compareOn" class="num calc delta" :class="ctx.deltaClass(row)" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">{{ ctx.deltaQty(row) == null ? '—' : (ctx.deltaQty(row) > 0 ? '+' : '') + fmt(ctx.deltaQty(row)) }}</td>
    <td v-if="ctx.showSpark" class="spark-td" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">
      <svg v-if="(row.history || []).length >= 2" width="84" height="18"><polyline :points="ctx.sparkPoints(row)" fill="none" :stroke="ctx.sparkColor(row)" stroke-width="1.5"/></svg>
      <span v-else class="muted">—</span>
    </td>
    <td v-if="ctx.yoyOn" class="num calc" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">{{ ctx.yoyQty(row) != null ? fmt(ctx.yoyQty(row)) : '—' }}</td>
    <td v-if="ctx.yoyOn" class="num calc delta" :class="ctx.yoyPct(row) > 0 ? 'up' : (ctx.yoyPct(row) < 0 ? 'down' : '')" :data-r="ri" @mousedown="ctx.onRowDown(ri, $event)" @mouseover="ctx.onCellOver(ri, ctx.SEQ_CI)">{{ ctx.yoyPct(row) == null ? '—' : (ctx.yoyPct(row) > 0 ? '+' : '') + ctx.yoyPct(row) + '%' }}</td>
    <!-- v885：行尾「操作」列（含常驻删除按钮）已撤除 —— 与右键菜单重复且易误删。
         删除行走 ctx 的右键菜单；本行最后一个 td 现为「下单金额(进价)」，
         ⚠️ 与 editColKeys / thead / 表尾四处列数保持一致。 -->
  </tr>
</template>

<script setup>
import { computed, inject } from 'vue'
import Icon from '../Icon.vue'
import { canDo } from '../../store'
import { fmt } from '../../utils/forecast/format.js'
import { rowSum, rowSumAll, rowFinalQty, factoryPrice, boxMissing, boxText, pricePerCase, pricePh, priceTitle, amountValue } from '../../utils/forecast/calc.js'
import { FC_ROW_CTX } from './rowCtx.js'

const props = defineProps({
  /* 行对象（cross.rows[i] 本身）。**不要**在 setup 里 `const r = props.row` 解构 ——
     那会在组件实例被复用时指向旧对象（过滤/排序后行索引变化），表现为「改的是别的行」。
     模板里直接用 `row` 才是响应式的。 */
  row: { type: Object, required: true },
  ri: { type: Number, required: true },
})

const ctx = inject(FC_ROW_CTX)
if (!ctx) throw new Error('[ForecastRow] 缺少 FC_ROW_CTX 注入')

/* 🔴🔴 v947（用户 2026-11-16 报障「空格子敲 6 变成 60」）：本行**正在输入的那个报单格**
   的「原串缓冲」。`ui` = 数量列列内序号（-1 = 当前没有在输入的格），`txt` = 输入框里此刻的字。

   **为什么必须有这块东西**（三层，缺一层就出鬼）：
     ① v925 定「值为 0 的报单格不显示数字」（线上 4000 个 "0" 淹没那 110 个真报单）；
     ② 为了让用户敲 "0" 时不被抹成空框，那一版在**聚焦时**把显示值强行改成 0
        —— 结果是：空格子点进去先冒出 "0"（光标被挤到 0 位），再敲 6 ⇒ **"60"**，
        失焦就存成 60。真机取证：`聚焦后 value="0" caret=0` → `敲 6 后 "60"` → `失焦 "60"`。
     ③ 若干脆不管，用户敲 "0" 后 150ms 防抖落值 0 ⇒ 显示层又回 '' ⇒ 输入框被抹空，
        用户以为没输进去（v925 的原始诉求又回来了）。
   ⇒ 唯一正解：**编辑中的这一格显示用户自己敲的原串**，其余格子仍走 v925 的显示口径。
      缓冲只在"光标停在这一格"期间有效，失焦 / Esc / 撤销即作废 —— 模型仍是唯一口径。

   ⚠️ 刻意用**普通变量**而不是 `ref`：这里每敲一个键都会更新 `txt`，若做成响应式
      就是「一键一次重渲染」（v845 实测过这条路：单键 ~121ms）。它不是响应式的也照样正确 ——
      渲染函数读到的是闭包里的当前值，而"模型落值"（防抖 150ms 后）本来就会触发重渲染，
      那一刻读到的正是最新原串。
   ⚠️ 状态放行内（与 v925 的 `focusUi` 同位置、同理由）：改一格只重渲染这一行。
   ⚠️ 别把它挪到父组件 ref：父级一写，294 行全部重渲染。 */
let qtyTyping = { ui: -1, txt: '' }

/** 报单格显示值：正在输入的这一格 = 用户敲的原串；其余 = v925 口径（空 / 0 都显示为空）。 */
function qtyVal(u, ui) {
  if (qtyTyping.ui === ui) return qtyTyping.txt
  return ctx.qtyCellDisplay(props.row, u.name)
}
/** 聚焦：缓冲初值取**屏幕上此刻显示的值**（空格 / 0 都得到 ''）—— 绝不凭空塞一个 "0"。 */
function qtyFocus(u, ui, e) {
  qtyTyping = { ui, txt: ctx.qtyCellDisplay(props.row, u.name) }
  /* 选区 / 旧值快照 / 导航态单击全选都靠它（v210：有值格点一下即可整体重打）。 */
  ctx.onFocusCell(props.ri, ctx.visibleCols.length + ui, e)
}
/** 输入：先让父级归一（全角→半角会改写 `e.target.value`），再记最终原串。 */
function qtyInput(e, u, ui) {
  ctx.onQtyCellInput(e, props.row, u.name)
  qtyTyping = { ui, txt: e.target.value }
}
/** 失焦：缓冲作废，显示立刻回到模型口径（敲的是 0 ⇒ 这一格变回空，正是 v925 要的）。 */
function qtyBlur() { qtyTyping = { ui: -1, txt: '' } }
/** Esc = 放弃本格修改、Ctrl/Cmd+Z / Y = 撤销重做：父组件会把**模型**改回旧值，
    缓冲必须同时作废 —— 否则屏幕上还留着用户敲的字，模型却已经回滚，两边脱节。 */
function qtyKey(e) {
  const k = e.key
  if (k === 'Escape' || ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(k))) qtyTyping = { ui: -1, txt: '' }
}

/* 🔴 v948：「下单日/报单节奏」列的同类缓冲（与上面 `qtyTyping`、`ForecastHeadCell` 的
   `nameTyping` 是**同一条纪律的三处落地**，改一处务必核另两处）。
   这一格显示的是 `ctx.ruleCellText(row)`（"每天 / 隔天·双号组 / 周一三五 / 每月1、3、5号"，
   由 `order_days` 算出来的**派生文本**），而提交在 `@change` —— 也就是说用户的每一键都
   不在模型里，任何一次重渲染都会把输入框算回旧文本。同一行数字格 150ms 防抖落值时
   就会触发这种重渲染 ⇒ 用户敲到一半整段消失（"我明明打了字"）。
   ⇒ 编辑中的这一格显示用户自己的原串；`@change` 提交（父级会把输入框改写成标准写法）后作废。
   v1046：`p:odd` / `p:even` 的文案改为「隔天·单号组 / 隔天·双号组」（判定改锚点隔天），
   本文件只显示派生文本，无判定逻辑。 */
let ruleTyping = { ci: -1, txt: '' }
function ruleVal(ci) {
  return ruleTyping.ci === ci ? ruleTyping.txt : ctx.ruleCellText(props.row)
}
function ruleFocus(ci, e) {
  ruleTyping = { ci, txt: ctx.ruleCellText(props.row) }
  ctx.onFocusCell(props.ri, ci, e)
}
function ruleInput(e, ci) { ruleTyping = { ci, txt: e.target.value } }
function ruleCommit(e, key) {
  /* 父级会按解析结果**改写输入框**（认出来就写标准写法、认不出就还原）⇒ 先提交，再作废缓冲，
     让显示立刻回到"父级认可的那个值"。顺序反了会把父级刚写的标准写法又抹回用户原串。 */
  ctx.onRuleCommit(e, props.row, key)
  ruleTyping = { ci: -1, txt: '' }
}
function ruleBlur() { ruleTyping = { ci: -1, txt: '' } }

/* 🔴 v948：「到货周期」（`edit:'days'`）—— 第四条同族。
   它只挂 `@change`（`'+'` `'天'` 这类中间态必须攒在框里，不能边打边解析，见上方 v860 注释），
   所以编辑期间模型一个字都不变 ⇒ 任何一次重渲染都会把框里回填成**旧天数**，
   用户敲到一半的「+3天」当场消失（随后 change 也就没东西可提交了）。 */
let daysTyping = { ci: -1, txt: '' }
function daysVal(ci, key) {
  if (daysTyping.ci === ci) return daysTyping.txt
  return props.row[key] || ''          // 未设置 ⇒ 空框（不显示 0）
}
function daysFocus(ci, e) {
  const el = e && e.target
  /* 初值取框里此刻的字（而不是模型值）：聚焦不改变用户看到的内容。 */
  daysTyping = { ci, txt: el ? el.value : '' }
  ctx.onFocusCell(props.ri, ci, e)
}
function daysInput(e, ci) { daysTyping = { ci, txt: e.target.value } }
function daysCommit(e, key) {
  /* 父级会把输入框改写成解析后的整数（`'3天'` ⇒ `'3'`、认不出就还原）⇒ 先提交再作废缓冲。 */
  ctx.onDaysCommit(e, props.row, key)
  daysTyping = { ci: -1, txt: '' }
}
function daysBlur() { daysTyping = { ci: -1, txt: '' } }

/* ---- 行内计算（v654）----
   🔴 这三个必须留在**本组件内**按本行重算。它们原先是父组件的全表 computed
      （`cellIssueIndex` / `rowSumArr` / `rowWarnArr`），任一格变化都会让数组/Map 变新，
      于是所有行组件一起重渲染 —— 那样拆组件就一点收益都没有。
   缓存粒度由 Vue 的 computed 保证：只在本行数据或列配置变化时重算。 */
const issues = computed(() => {
  /* 键 = 列序号，值 = 错误说明。只有出错的格才进 Map（绝大多数格是空 ⇒ 零分配）。 */
  const m = new Map()
  const nc = ctx.visibleCols.length + ctx.cross.units.length
  const row = props.row
  if (!row) return m
  for (let ci = 0; ci < nc; ci++) {
    const msg = ctx.cellIssue(props.ri, ci)
    if (msg) m.set(ci, msg)
  }
  return m
})
/** 某格的错误说明（'' = 没错）。模板里同一格会问 2~3 次，走 Map 取值而不是重复算。 */
function issueAt(ci) { return issues.value.get(ci) || '' }
/** 本行是否有错（等价于原先的 `errRowSet.has(ri)`）—— 序号格标红用。 */
const hasIssue = computed(() => issues.value.size > 0)

/** 本行合计（小单位）。原先取自 `rowSumArr[ri]`，现按本行算（O(单位数)，不再是全表 O(行×单位)）。
 *  v661：改用 `rowSumAll`（报量 + 分摊）—— 门店列已经显示分摊后的量，合计必须跟着走，
 *        否则「各门店加起来 220，合计却写 120」，用户一眼就判这是错的。 */
const sum = computed(() => rowSumAll(props.row))
/** 本行库存/效期警告档（'low' | 'short' | ''）。原先取自 `rowWarnArr[ri]`。
    传 `sum.value` 进去 —— 不传的话 rowWarn 内部会走 `rowSumOf` → 全表 `rowSumArr`，
    于是「别的行改了」也会让本行的 warn 失效（等于没拆）。 */
const warn = computed(() => ctx.rowWarn(props.row, sum.value))
/** 合计格的 class（原先 warnClass(ri)）。 */
const warnCls = computed(() => warn.value === 'low' ? 'warn-low' : warn.value === 'short' ? 'warn-short' : '')

/** 本行软警告（黄点）：ui → 'miss' | 'over'。原先取自全表 `softAt`。
    判据本身只有一份（父组件 `softOfRow`），这里只是把它按本行调用。
    v927：第 6 参传「已提交报单的客户」集合 —— 没报单的客户列不打疑漏订角标。
    🔴 **不能写 `ctx.reportedStores.value`**：ctx 是 `reactive({...})`，会**自动解包 ref**
       ⇒ 取到的就是 Set 本身，再点 `.value` 得到 `undefined` ⇒ 判据恒按空集合处理
       ⇒ 疑漏订角标**全部消失**（线上实测：应为 10 个，实际 0 个，护栏 M7 抓到）。
       同 `ctx.prevUnitMap` 的用法（也是解包后的对象）。 */
const EMPTY_MAP = new Map()
const soft = computed(() => {
  const cfg = ctx.softWarnCfg
  if (!cfg.overOn && !cfg.missOn) return EMPTY_MAP
  return ctx.softOfRow(props.row, ctx.cross.units, cfg, ctx.softRatio(), ctx.prevUnitMap, ctx.reportedStores)
})
/** 某数量格的软警告 kind（'' = 无疑点）。 */
function softAtUi(ui) { return soft.value.get(ui) || '' }

/* 本行是否处于「刚提交、闪一下」状态。
   🔴 为什么不能直接用父组件的 `ctx.isFlash(ri, ci)`：那是个函数，写在模板里等于
      本行 render 直接依赖全局 `flashCell` ref —— 提交任意一格都会让 **294 行全部重渲染**
      （实测 componentRows = 294）。改成行内 computed 后，非本行取到的永远是 `null`，
      computed 的新旧值相等 ⇒ Vue 不通知依赖者 ⇒ 只有「上一次闪的行」和「这一次闪的行」重渲染。 */
const flashHereC = computed(() => {
  const f = ctx.flashCell
  return f && f.r === props.ri ? f : null
})
function flashHere(ci) {
  const f = flashHereC.value
  return !!f && f.c === ci
}
</script>
