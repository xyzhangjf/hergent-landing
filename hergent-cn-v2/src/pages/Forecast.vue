<template>
  <!-- v129：全屏时给根节点挂 grid-fs-on，用于把主工具栏弹层容器降回普通层级（见样式区注释） -->
  <!-- v135：AI 副驾抽屉打开时挂 copilot-on，同理收掉主工具栏弹层的超高 z-index，避免三个触发按钮浮在抽屉之上 -->
  <!-- v673：`copilot-on` **已迁到 `<body>`**（见 styles/app-layers.css）。原因：本页三块弹层
       （品牌 / 到货周期 / 复制报单）都是 `Teleport to="body"`，`.page.copilot-on .tb-pop-panel`
       永远匹配不到 ⇒ 面板恒 1101 盖在抽屉 950 上（真机取证）。挂在 body 上才能覆盖它们。 -->
  <div class="page" :class="{ 'grid-fs-on': gridFullscreen }">
    <!-- 🔴 v405（2026-10-08）：**本页的页内模块页签条已退役** ——
         原先是 `本期预报 / 历史期次 / 报单配置 / 商品目标` 四个按钮排成一条
         （类名 `.module-tabs`，v405 连同其样式块一并净删除）。
         为什么删：本页原是全站**最后一处**「页内固定页签条 ＋ 全局标签栏」并存的过渡态
         （`docs/UI-SPEC.md §3.5`）—— 两条同时在屏上，用户分不清哪个回答
         「这个模块有哪些页」、哪个回答「我打开过哪些页」。现在四个子页**各自是一个标签**、
         点一个开一个、可单独关；入口在侧栏「预报订单管理」职能区的弹窗
         （`Shell.vue::NAV` 的 4 条）与手机底部栏，页内不再重复摆一遍全集。
         ⚠️ `activeTab` 仍保留，但它**只由 URL 的 `?tab=` 驱动**（`setTab()` 写、
            下方 `watch(route.query.tab)` 读）—— 顶部标签栏的标题也只认 URL，
            所以任何子页切换都必须写 URL；只改 `activeTab` 会让「标签栏写着历史期次、
            页面却显示本期主表」（`onViewHistory` 就是按这条修的一处）。
         ⚠️ 四个子页的归属**没有变**（v265 既定口径）：`summary` = 本期预报（主表），
            `config` = 报单配置（原档案管理独立页），`target` = 商品目标（原侧栏独立页；
            它**唯一的只读依赖**就是隔壁的报单配置 ⇒ 同页依赖闭环，也消掉了侧栏
            「目标与返利 / 商品目标」两个"目标"并排的困惑）。
         🔴 v424（2026-10-10）：`config`（报单配置）**再拆成四页** ——
            `config`＝报单对象 / `config-auto`＝报单自动化 / `config-remind`＝报单提醒设置
            / `config-template`＝模板参数（原先这四块挤在同一张长页上，首屏放不下）。
            于是本页合法子页从 4 个变 7 个（见下方 `TAB_KEYS`）。
         ⚠️ 历史分析工具不在页签里 —— 它在汇总表工具箱的「对比分析」组（见下）。 -->

    <!-- v651：模块权限被拒（403 ⇒ `forecastDenied`）时**不再页内挂解释横幅** —— 不向无权限者
         主动曝光「你的角色没有 X 权限 / 去找老板开」。改走与路由守卫（v275）一致的落地：
         重定向回经营工作台 + 一句「没有这一页的访问权限」提示（见脚本区对 forecastDenied 的 watch）。 -->
    <template v-if="activeTab === 'summary'">
    <!-- v193（既定方案 §五 阶段 0）：「无进行中期次」时的**常驻**通告 + 就地出口。
         为什么不改成「点了导入才弹错误」：既定方案的判据是
           「📌 **禁用 + 说明好过「点了弹错误」** —— 错误弹窗只在你已经动过手之后才来」。
         判据 noOpenPeriod = **已成功问到后端** && 没有 open 期次（与后端导入硬闸同源，
         见代码区 GATE_MSG / canImport 上方注释）；接口没问到时不显示，避免误报。 -->
    <div v-if="noOpenPeriod" class="gate-bar" role="status">
      <Icon name="calendar"/>
      <span class="gate-txt"><b>{{ GATE_LEAD }}</b>{{ GATE_REST }}</span>
      <!-- v335：按钮级门禁 —— 新建期次 = POST /api/forecast/periods ⇒ 模块 `data`、动作 `create`。
           本页共 5 处 openNewPeriod 入口，同一判据逐处挂（不能只挂主栏那一个）。 -->
      <button v-if="canDo('data', 'create')" class="btn btn-sm btn-primary" @click="openNewPeriod"
              :title="showNewPeriod ? '收起新建期次表单' : '新建期次：设置期次名称与下单 / 到货日期'"><Icon name="plus"/> 新建期次</button>
    </div>

    <!-- v355：**过期未关** —— 有一个还挂着「进行中」、报单窗口却已过去的期次。
         它会**挡住自动建表创建新一期**；而此前它在界面上显示为绿色「进行中」，
         与"其实报不了单"正好相反（生产实证 2026-09-29~10-01：连着两天零提示）。
         ⚠️ 与上面那条**互斥**：僵尸期次自己就是 open ⇒ `noOpenPeriod` 必为假，
            所以用 v-else-if（也顺带保证两条警示不会同时出现）。 -->
    <div v-else-if="staleOpenPeriod" class="gate-bar" role="status">
      <Icon name="alert-triangle"/>
      <span class="gate-txt">
        <b>{{ STALE_LEAD }}</b>{{ autoReapOn ? STALE_REST_AUTO : STALE_REST_MANUAL }}
      </span>
      <!-- v335 门禁：关闭期次 = POST /api/forecast/periods/{pid}/close ⇒ 模块 `data`、动作 `create`。
           复用本页既有的 `askClose`（带确认弹窗 + 加载本期关闭明细），**不新开写路径**。 -->
      <button v-if="canDo('data', 'create')" class="btn btn-sm btn-ghost" @click="askClose(staleOpenPeriod)"
              title="关闭本期（= 定稿）。关闭后自动建表会接着建出新一期"><Icon name="close"/> 关闭本期</button>
    </div>
    <!-- 报单期次选择 -->
    <div class="card toolbar" :class="{ 'tb-dense': editMode }">
      <!-- 工具栏单行布局（2026-09-12）：期次上下文 | 搜索与数据进出 | 决策与编辑，三段以 .tb-sep 分隔。
           原双行结构（.tb-head 行1 / .tb-right 行2）合并为一行；表格级筛选器（仅显示有报单 / 品牌）
           下移到表格卡片顶部的 .grid-ctl-row，贴近其作用的表格。
           v167：「复制报单」随之下移 —— 它与品牌筛选是同一条动作链的两步（先勾品牌，再复制这些品牌的
           厂家编码 / 最终下单数量），品牌在表体上方、复制却在页头，用户勾完要走回头路；且它只对当前
           这张汇总表生效，本就属表格级动作（原挂在"数据进出"段，见 .tb-data 注释）。下移后同行相邻。
           v168：下移后进一步收敛为**只读态专属** —— 编辑态（改单）撤掉复制入口，因草稿未定稿。
           搜索框留在工具栏：findText 跨态生效（汇总表 / 编辑态 / 导出），属全局检索。
           编辑态多出 5 个编辑按钮，故编辑控制组 .tb-edit-group 独占第二行（flex:0 0 100%）。
           v169 校准：原写「6 个」—— v168 撤掉编辑态的「复制报单」后实为 5 个（取消、回退、查错、补录商品、保存）。 -->
      <div class="tb-group tb-ctx">
          <!-- v842：` :title` —— ≤1369 档期次名仍然装不下整句（宽度物理限制，见 .sel-period 注释），
               窄屏用户至少能悬停看全名。option 上也有 title，但那只在**展开下拉时**才可见，
               收起状态（默认）鼠标悬停什么提示都没有 —— 这条补的正是那个缺口。 -->
          <select v-model="curPeriod" class="input sel-period" aria-label="期次选择" @change="onPeriodChange"
                  :title="periodSelTitle">
            <option value="0">— 选择期次 —</option>
            <option v-for="p in periods" :key="p.id" :value="p.id" :title="p.name + '｜报单 ' + p.order_start + ' ~ ' + p.order_end + (p.arrival_date ? '｜到货 ' + p.arrival_date : '')">{{ p.name }}</option>
          </select>
          <!-- 2026-09-12：「新建期次」为高频操作，从原「⋯」溢出菜单中提出，直接以按钮常显在期次选择器右侧
               （仍在 .tb-ctx 段内，占用原 ⋯ 的位置）。按钮常显、不依赖 currentPeriod —— 未选期次时也能新建。
               原菜单中的「关闭期次 / 删除期次」属低频且只作用于“当前已选中的那个期次”，
               已由「历史期次」页每行的「关闭 / 删除」按钮承担（ForecastHistory.vue，同样走 askClose / askDelete），
               故移除 ⋯ 菜单不损失任何能力。 -->
          <button v-if="canDo('data', 'create')" class="btn btn-sm btn-ghost new-period-btn" @click="openNewPeriod"
                  :title="showNewPeriod ? '收起新建期次表单' : '新建期次：设置期次名称与下单 / 到货日期'"
                  aria-label="新建期次"><Icon name="plus"/> <span class="np-txt">新建期次</span></button>
          <!-- 审批状态属于「期次」上下文，紧随期次选择器（原在行1 尾部、与筛选器混排）
               v621f：「已确认 · 微信审核-主管」整条实测 164px —— 其中「已确认/待审核」是**状态**
               （必看），「· 审批人姓名」是补充信息，却在窄屏（≤1459）把工具栏顶折一行，
               正好抵消掉用户要省的那一行。窄屏只留状态，姓名降级到 title/悬停（悬停即出，不丢信息）。
               判据：这是纯展示分层，状态与姓名都还在，不删任何控件。 -->
          <span v-if="confirmInfo" class="confirm-badge ok" :title="confirmInfo.by ? '确认人：' + confirmInfo.by : null"><Icon name="check" /> 已确认<i v-if="confirmInfo.by" class="cb-by"> · {{ confirmInfo.by }}</i></span>
          <span v-else class="confirm-badge draft">待审核</span>
      </div>
      <span class="tb-sep"></span>
      <div class="tb-group tb-data">
        <div class="tb-search">
          <Icon name="search"/>
          <input id="gridFind" v-model="findText" @keydown="onFindKey" class="fld" placeholder="搜索商品名 / 条码（后 4 位也行）…" aria-label="筛选商品名或条码">
        </div>
        <!-- v193：导入的前置条件是**已新建期次**（判据与后端落库口径同源，见 openImport 上方注释）。
             未建期次时按钮置灰并说明原因，而不是隐藏 —— 隐藏会让用户以为功能被删了，
             而「新建期次」按钮就在同一行的左侧一格，置灰 + 指路比消失更好懂。 -->
        <button class="btn btn-sm btn-ghost" @click="openImport" :disabled="!canImport"
                :title="canImport ? '从 Excel 导入预报订单汇总表' : importBlockedReason"><Icon name="upload"/> 导入</button>
        <div class="tb-pop">
          <button ref="exportBtn" class="btn btn-sm btn-ghost" :class="{on:exportMenuOpen}" @click="toggleTbPop('export')" title="导出：全部 / 选中行 / 差异"><Icon name="download"/> 导出 <Icon name="chevron-down"/></button>
          <Teleport to="body">
          <div v-if="exportMenuOpen" class="tb-pop-panel" :style="popStyle" @click.stop>
            <button class="grp-btn" @click="exportAllXlsx(); exportMenuOpen=false">导出全部（当前汇总表）</button>
            <button class="grp-btn" @click="ctxExportSel(); exportMenuOpen=false">导出选中行</button>
            <button class="grp-btn" :disabled="!snapCompare" title="需先在快照对比中选两个期次" @click="exportDiffXlsx(); exportMenuOpen=false">导出差异（快照对比）</button>
            <div class="zp-sep"></div>
            <!-- v703：一键复制整张报单数据（与「导出全部」同一份数据、同一行序，只是走剪贴板）——
                 放在「导出」下拉里而不是新开工具栏按钮：① 语义同族（同一张表的两种出口）；
                 ② 工具栏这一行宽度已紧（1536 视口曾为塞下品牌/复制报单/缩放折过行），下拉不占宽度。
                 🔴 与行首那个「复制报单」下拉**不是一回事**：那个是给厂家系统下单的（编码/下单数量两段纯文本），
                    这个是给主管的 Excel 的（整片报单矩阵）。文案必须能区分，否则用户会复制错东西。 -->
            <button class="grp-btn" @click="copyReportMatrix(); exportMenuOpen=false"
                    title="把屏幕上的报单复制成可粘贴 Excel 的表格，空格留空、行序与屏幕一致">
              复制整表数据（粘贴 Excel）
            </button>
            <div class="zp-sep"></div>
            <!-- v803（2026-11-07）：导舟谱模板前的「当前期次」确认条。
                 🔴 这不是装饰：`zhoupuGen()` 传的是 `{start: p.order_start, end: p.order_end}`，
                    模板**按报单窗口取数、不是按 period_id** ⇒ 文员选错期次会静默导出错数据。
                    新期次名称已自带「报单日 · 到货日」，但窗口与到货日仍要显式摆出来核对。
                 🔴 历史期次名称可能压根没写到货日（如「9月7日报单 · 蒙牛+简爱」）⇒
                    名称不自带双日期时补一行说明，信息仍以结构化日期字段为准（历史原名不动）。 -->
            <div class="zp-cur" v-if="currentPeriod">
              <div class="zp-cur-lb">当前期次 · 导出前请核对</div>
              <div class="zp-cur-name">{{ currentPeriod.name }}</div>
              <div class="zp-cur-meta">报单 {{ currentPeriod.order_start }} ~ {{ currentPeriod.order_end }}</div>
              <div class="zp-cur-meta" v-if="currentPeriod.arrival_date">到货 {{ currentPeriod.arrival_date }}</div>
              <div class="zp-cur-legacy" v-if="!periodNameHasBothDates(currentPeriod.name)">该期次名称未写到货日，以上按日期字段显示</div>
            </div>
            <div class="zp-cur zp-cur-none" v-else>尚未选择期次 —— 请先在页面顶部选择期次，再导出模板</div>
            <div class="zp-hd">舟谱导入模板<span class="zp-hd-sub">· 按当前期次已导入的下单</span></div>
            <button class="grp-btn" :disabled="!currentPeriod || !!zhoupuBusy" title="生成可直接导入舟谱的自提订单 xlsx（直营/分销客户）" @click="zhoupuGen('zhoupu-pickup')">自提订单模板</button>
            <button class="grp-btn" :disabled="!currentPeriod || !!zhoupuBusy" title="生成可直接导入舟谱的调拨订单 xlsx（车销业务员，总仓→业务员仓）" @click="zhoupuGen('zhoupu-transfer')">调拨订单模板</button>
            <button class="grp-btn" :disabled="!currentPeriod || !!zhoupuBusy" title="自提+调拨两份打包为 zip，一次下载" @click="zhoupuGen('zhoupu-all')">合并包（自提+调拨 zip）</button>
          </div>
          </Teleport>
        </div>
      </div>
      <span class="tb-sep"></span>
      <div class="tb-group tb-act">
        <button class="btn btn-sm btn-ghost" :disabled="!cross.period" @click="onSuggest" title="按配方规则（体检/货损/返利/起订量）算出建议补货量，并打开审核台"><Icon name="sparkle"/> <span class="tb-ai-txt">补货建议</span></button>
        <!-- v621：修改日志从撤掉的「视图切换行」搬来，紧贴「改单」左侧 —— 两者是同一动作族：
             先看这张表被谁改过什么，再决定要不要动手改。
             **两态都渲染**（不跟 v-if="!editMode"）：编辑态「改单」不渲染，它就接替成为
             .tb-act 里最后一个常显按钮；且编辑态原本只有「工具箱 → 更多工具」三级下的入口，
             到这里才算回到一级入口。 -->
        <button class="btn btn-sm btn-ghost log-btn" :disabled="!cross.period" :class="{ on: trailOpen }"
                @click="toggleTrail" title="本期报单的修改记录：谁、什么时候、把哪个商品改成了多少"><Icon name="list"/> 日志</button>
        <!-- v629：「冲刺看板」—— 夹在「修改日志」与「改单」之间：三者同属"先看清局势、再动手改"，
             最右那个 primary 的「改单」才是动作，三者按 看 → 看 → 动手 排。
             点击就地向下展开完整看板，不必滚到页脚；页脚胶囊（那份是全屏模式用的）原样保留。
             🔴 v630：**两态都渲染**。v629 只给查看态是为了避让编辑态的容量风险，但改单时
                恰恰最需要盯着缺口调整数量（v585 原话："改单时正是最需要看缺口的时候"）。
                放开前做了容量实测（v630b，模拟编辑态：加 .tb-dense + 摘掉改单 + 补上工具箱）：
                编辑态第一行可用 1600→155 / 1366→160 / 1440→77 / 1280→74 / 1512→67
                ⇒ 全名 106px 只有 1600、1366 放得下，其余靠 .tb-board-txt 收成图标（48px）；
                五档实测 toolbar 均恒 62（未折行），与查看态同一套断点正好吻合，不必另开规则。
             🔴 fsRowHosting 时撤掉：全屏层 fixed/inset:0 把本行盖住，留一个"看得见点不到"的
                按钮是纯噪音（v209 同族处理，与「改单」一致）。 -->
        <SprintBoardBtn v-if="!fsRowHosting"
                        :period="cross.period" :rows="cross.rows" :edit-mode="editMode" :prod-meta="prodMeta" />
        <!-- v209：全屏时让位给表格工具行里那一份（全屏层 fixed/inset:0 把本工具栏整条盖住 ⇒ 这里的按钮点不到）。
             非全屏照旧渲染于此。判据见 fsRowHosting。 -->
        <!-- v219：已定稿（关闭）的期次禁用改单 —— 与后端 save_matrix 闸门同源，避免「能改但保存被拒」 -->
        <button v-if="!editMode && !fsRowHosting" class="btn btn-sm btn-primary" :disabled="loadingEdit || periodLocked"
                :title="periodLocked ? lockHint : (closedEditMode ? '本期次已关闭 · 你以管理者身份改单，保存后会在通知中心留痕' : (editPermBlocked ? editPermHint : '改单：进入可编辑网格，支持整表粘贴、批量录入、增删商品行'))"
                @click="enterEdit"><Icon name="edit"/> {{ loadingEdit ? '载入中…' : '改单' }}</button>
        <!-- 编辑态：高级工具（审批/推送/打印 + 健康体检/AI工具/协同闭环/更多工具） -->
        <div v-if="editMode" class="tb-pop">
          <button ref="advBtn" class="btn btn-sm btn-ghost" :class="{on:advToolsOpen}" @click="toggleTbPop('adv')">工具箱 <Icon name="chevron-down"/></button>
          <Teleport to="body">
          <div v-if="advToolsOpen" class="tb-pop-panel" :style="popStyle" @click.stop>
            <button class="grp-btn" @click="subOpen=!subOpen">审批流</button>
            <!-- v335：按钮级门禁 —— 推送企微审批 = POST /api/forecast/push ⇒ data/create -->
            <button v-if="canDo('data', 'create')" class="grp-btn" @click="pushForecast" :disabled="pushing">推送企微审批</button>
            <button class="grp-btn" @click="printGrid">打印</button>
            <div class="tb-pop-sep"></div>
            <button class="grp-btn" :class="{on:openGroup==='quality'}" @click="openGroup=openGroup==='quality'?null:'quality'">健康体检</button>
            <button class="grp-btn" :class="{on:openGroup==='smart'}" @click="openGroup=openGroup==='smart'?null:'smart'">AI工具</button>
            <button class="grp-btn" :class="{on:openGroup==='collab'}" @click="openGroup=openGroup==='collab'?null:'collab'">协同通知</button>
            <button class="grp-btn" :class="{on:openGroup==='hist'}" @click="openGroup=openGroup==='hist'?null:'hist'" title="对当期汇总表做对比分析：近6期趋势 / 去年同期 / 任选对比期（结果以列形式加进汇总表）">对比分析</button>
            <button class="grp-btn" :class="{on:openGroup==='more'}" @click="openGroup=openGroup==='more'?null:'more'">更多工具</button>
          </div>
          </Teleport>
        </div>
      </div>
      <!-- 编辑控制组：编辑态 6 个按钮独占第二行，紧贴下方表格（视线与鼠标行程最短）。
           v209：全屏时让位给表格工具行里那一份（判据见 fsRowHosting）——全屏层把本行盖住，
           而用户此时**正在改单**，够不着的代价最大。 -->
      <div v-if="editMode && !fsRowHosting" class="tb-edit-group">
        <!-- Q12/Q30：编辑按钮带载入态与权限提示；Q25：校验按钮带待修正角标；Q27：失败后按钮变「重试保存」 -->
        <button class="btn btn-sm btn-ghost" @click="exitEdit">取消</button>
        <!-- v201：可用性与状态条**同源** —— 原为 `:disabled="!lastSavedSnap"`，
             与状态条各判一套：草稿恢复那一态基线为 null，「回退」灰着，而状态条正说
             「有未保存的改动」。现在两者都只看 dirtySinceSave（＝有改动才可回退）。 -->
        <button class="btn btn-sm btn-ghost" :disabled="!dirtySinceSave" title="放弃自上次保存以来的改动，回到起点（上次保存时的内容；本次若从未保存过，则是刚进入编辑时的内容）" @click="undoToLastSaved">回退</button>
        <button class="btn btn-sm btn-ghost" title="全表录入查错：列出类型/必填/上限/条码重复等错误（可点击跳转）" @click="openErrList">
          查错<span v-if="errCount" class="btn-badge err">{{ errCount > 99 ? '99+' : errCount }}</span>
        </button>
        <button class="btn btn-sm btn-ghost" title="在网格末尾新增一行商品（补录商品）" @click="addRow">补录商品</button>
        <button class="btn btn-sm btn-primary" :class="{ 'btn-retry': !!saveFailed }" :disabled="saveDisabled"
                :title="saveGateHint || (periodLocked ? lockHint : (closedEditMode ? '本期次已关闭 · 你以管理者身份改单，保存后会在通知中心留痕' : (noOpenPeriod ? saveBlockedReason : '保存本期报单矩阵')))" @click="saveEdits">{{ savingEdit ? '保存中…' : (saveFailed ? '重试保存' : '保存') }}</button>
        <!-- v201：常驻的保存状态。保存成功只弹一条几秒即消失的提示，之后页面与保存前
             长得一模一样 ⇒ 用户无法确认「到底存进去了没有」。这里给一个**一直挂着**的答案
             （保存失败另有红色横幅，两者语义不重叠）。
             v208：保存成功已改为**退出编辑态**（回到带「改单」按钮的只读态），
             状态条随之不再可见 —— 它的受众是「正在编辑、准备再改一轮」的人。 -->
        <span class="save-state" :class="saveState.cls"
              :title="saveState.cls === 'dirty' ? '改动还没提交：点右侧「保存」才会生效'
                     : (saveState.cls === 'saved' ? '内容已保存；继续改动需再次点「保存」'
                        : '本次进入编辑后还没有任何改动')">
          <i class="ss-dot"></i>{{ saveState.text }}
        </span>
      </div>
      <div v-if="(advToolsOpen && editMode) || exportMenuOpen || brandPopOpen || cyclePopOpen || factoryPopOpen || batchMenuOpen || roundPopOpen" class="pop-overlay" @click="advToolsOpen=false; exportMenuOpen=false; brandPopOpen=false; cyclePopOpen=false; factoryPopOpen=false; batchMenuOpen=false; roundPopOpen=false"></div>

      <!-- v918：整期「取整方式」下拉 —— **全页唯一一份面板**，查看态 / 改单态共用一个。
           为什么不各放一份：两态各一份等于把选项文案复制两遍，"两份口径"就是从模板层
           开始分叉的（`RoundDirSeg.vue` 文件头有完整理由）。
           外壳 / 遮罩 / 定位全复用既有那套：`.tb-pop-panel` + `.pop-overlay` + `positionTbPop()`，
           与品牌 / 到货周期 / 复制报单完全同构 —— 不新增任何定位代码，也不新造控件形态。
           🔴 必须放在这一层（两态工具栏之外）：放在查看态工具栏里，一进改单就被 v-if 摘掉。 -->
      <Teleport to="body">
        <div v-if="roundPopOpen" class="tb-pop-panel round-pop" :style="popStyle" @click.stop>
          <div class="rd-pop-hd">取整方式</div>
          <p class="rd-pop-sub">不足一箱的零头怎么处理（厂家不拆零发货）：</p>
          <button v-for="o in ROUND_DIR_OPTS" :key="o.v" type="button"
                  class="rd-opt" :class="{ on: roundDir === o.v }"
                  :aria-pressed="roundDir === o.v"
                  @click="chooseRoundDir(o.v)">
            <span class="rd-opt-main">
              <span class="rd-opt-lb">{{ o.label }}</span>
              <span class="rd-opt-desc">{{ o.desc }}</span>
            </span>
            <Icon v-if="roundDir === o.v" name="check" :size="14" class="rd-opt-tick"/>
          </button>
          <p class="rd-pop-tip">整期生效：所有行的加减单会按新方向重算。</p>
        </div>
      </Teleport>
    </div>


    <!-- 新建期次表单（紧贴工具条，随时可点，不依赖视图） -->
    <div v-if="showNewPeriod" class="card new-period">
      <div class="np-row">
        <!-- v242e：改成**可见 label**。原先四个字段只靠 placeholder 标识，而 placeholder
             一旦有值就消失 —— 预填改为「今天/明天/明天+4」后**永远有值**，于是打开表单看到的是
             三个光秃秃的日期，分不出哪个是下单开始、哪个是到货。与同页 2252 行那组字段同范式。 -->
        <!-- v803（2026-11-07）：期次名称改由「下单截止（= 报单日）+ 预计到货」**自动派生**，人不再敲。
             🔴 为什么必须改：名称之前是被 `parsePeriodDates` 反解析的输入（v180 名称→日期、
                `shiftPeriodNameDates` 复制期次按名称平移月日）⇒ 名称与日期字段是两个真相，
                对不上就是错期导出（舟谱模板按 order_start~order_end 窗口取数）。
             ⇒ 只读展示，创建时由 createPeriod 用同一个 computed 名字提交；
               历史期次原名一律不动（改期次表单仍可手改，另见下方提示）。 -->
        <label class="np-fld np-fld-name"><span>期次名称</span>
          <input :value="npAutoName" class="input np-name-auto" readonly
                 aria-label="期次名称（按日期自动生成）"
                 :title="npAutoName ? '由「下单截止 = 报单日」与「预计到货」自动生成；改下面两个日期即同步更新' : '请先填写下单截止与预计到货日期'"></label>
        <label class="np-fld"><span>下单开始</span>
          <input v-model="np.order_start" class="input" type="date"></label>
        <label class="np-fld"><span>下单截止</span>
          <input v-model="np.order_end" class="input" type="date"></label>
        <label class="np-fld"><span>预计到货</span>
          <input v-model="np.arrival" class="input" type="date"></label>
        <!-- v273（2026-09-25）：沿用上一期的商品清单。**只在确实存在上一期时出现** ——
             没有上一期还摆一个勾了也不生效的框，就是假旋钮。
             措辞里点明「不含报单数量」：沿用的是**商品清单**这一个桶，不是报单数据
             （后者的归属键是日期窗口，跨期复制会串期，见 forecast-order-domain.md）。 -->
        <label v-if="npPrevPeriod" class="np-fld np-fld-chk"
               title="勾选后，新期次会带上一期的商品清单（不含报单数量）。之后导入会按来源精确替换，不会与上期的品叠加。">
          <input type="checkbox" v-model="np.seed_from_prev">
          <span>沿用上一期「{{ npPrevPeriod.name }}」的商品清单</span></label>
        <!-- v242f：显式「取消」。此前唯一出路是"再点一次工具栏的新建期次"（按钮长得不像开关，
             用户反馈"不想建了只能刷新"）。放主按钮左侧，与全站弹窗底栏「取消 / 主操作」同序。 -->
        <button class="btn btn-sm btn-ghost" @click="cancelNewPeriod">取消</button>
        <!-- v242g：补 btn-sm。原先「创建」是默认档 .btn（36px），而「取消」与
             「按名称更新日期」是 .btn-sm（32px）⇒ 同一行三个按钮两种高度。
             统一到本页既有习惯（工具栏「新建期次」也是 btn-sm）；主次仍靠 btn-primary 的颜色区分，
             不靠尺寸 —— 尺寸只应表达"紧凑/常规"，不该在同一行里分组。 -->
        <!-- v335：按钮级门禁 —— 「创建」= POST /api/forecast/periods ⇒ data/create -->
        <button v-if="canDo('data', 'create')" class="btn btn-sm btn-primary" @click="createPeriod">创建</button>
      </div>
      <!-- v803：自动命名的口径说明。放在三个按钮下方，不挤表单第一行；
           文员最关心的是「报单日取哪一天」，这里直接说清 = 下单截止。 -->
      <p class="np-hint-note">期次名称按「<b>下单截止 = 报单日</b>」「<b>预计到货 = 到货日</b>」自动生成，例如「{{ npAutoName || '11月7日报单 · 11月11日到货' }}」；改这两个日期，名称同步变化。历史期次保持原名不变，可在「历史期次」里手动修改。</p>
      <!-- v242c：口径提示 —— 自动建表用「报单日前一天 ~ 报单日」，手工建期建议一致，
           否则同一种期次的「报单窗口」在列表里显示成两种样子。非阻塞，仅提示。 -->
      <p v-if="npSingleDayWarn" class="np-hint-warn">{{ npSingleDayWarn }}</p>
      <!-- 软警告：同名 / 窗口重叠。硬规则由后端 period_validate 拦截，此处不重复实现 -->
      <ul v-if="npSoftWarn.length" class="np-warn">
        <li v-for="(w, i) in npSoftWarn" :key="i">{{ w }}</li>
      </ul>
    </div>

    <!-- F3：导入弹窗抽离为 forecast/ImportPanel.vue（defineAsyncComponent 懒加载，首屏 chunk 不含它；impOpen 控制挂载，挂载即全新实例） -->
    <ImportPanel v-if="impOpen" :cross="cross" :cur-open-period-id="curOpenPeriodId" :periods="periods" :can-do="canDo" :open-new-period="openNewPeriod" :record-audit="recordAudit" @close="impOpen = false" @reload="impOpen = false; loadCross()" />
    <AllocPanel v-if="allocOpen" :open="allocOpen" :cross="cross" :row="allocRow" :pt-alloc="ptAlloc" :num-input="numInput" :num-commit="numCommit" :load-pt-gap="loadPtGap" :can-do="canDo" @close="closeAlloc" @applied="onAllocApplied" />
    <!-- F5（v560）：关闭期次确认弹窗抽离为 forecast/PeriodOps.vue（懒加载；两入口共用，挂载即拉本期定稿推送明细） -->
    <PeriodOps v-if="closeOpen" :open="closeOpen" :target="closeTarget" @close="onPeriodOpsClose" @confirmed="onCloseConfirmed" />

    <Teleport to="body">
      <Transition name="fade"><div v-if="prodProfile" class="imp-overlay" @click="prodProfile = null"></div></Transition>
      <Transition name="pop">
        <div v-if="prodProfile" class="imp-modal profile-modal">
          <div class="imp-hd"><b>商品档案 · {{ prodProfile.name || '未命名' }}</b><button class="imp-x" @click="prodProfile = null"><Icon name="close"/></button></div>
          <div class="imp-body">
            <div class="pf-grid">
              <div class="pf-item"><span>规格</span><b>{{ prodProfile.spec || '—' }}</b></div>
              <div class="pf-item"><span>单位</span><b>{{ prodProfile.unit || '—' }}</b></div>
              <div class="pf-item"><span>条码</span><b>{{ prodProfile.barcode || '—' }}</b></div>
              <div class="pf-item"><span>分类</span><b>{{ (prodMeta[prodProfile.product_id] || {}).category || '—' }}</b></div>
              <div class="pf-item"><span>品牌</span><b>{{ (prodMeta[prodProfile.product_id] || {}).brand || '—' }}</b></div>
              <div class="pf-item"><span>安全库存</span><b>{{ fmt(prodProfile.safety_stock) }}</b></div>
              <div class="pf-item"><span>起订量</span><b>{{ fmt(prodProfile.moq) }}</b></div>
              <!-- v184：原读 `prodProfile.lead_days` —— 行对象里**没有**这个键（行映射从未带过它），
                   这一格一直是空的；物理列是 `products.arrival_lead_days`。
                   改名的同时接上「到货周期文案」的唯一实现，与主表那一列同口径。 -->
              <div class="pf-item"><span>到货周期</span><b>{{ arrivalCycleText(prodProfile.arrival_lead_days) }}</b></div>
              <div class="pf-item"><span>保质期天</span><b>{{ fmt(prodProfile.expiry_days) }}</b></div>
              <div class="pf-item"><span>标准售价</span><b>{{ prodProfile.sale_price != null ? fmt(prodProfile.sale_price) : '—' }}</b></div>
              <!-- v226b：此前读 `prodProfile.purchase_price` 并叫「进价」 —— 那是**第三个**「进价」实现，
                   且取的正是本页金额**不使用**的那一列（元/小单位、实测等于售价）⇒ 用户在浮层看到
                   「进价 6.99」、回主表却见金额显示「缺价」，无从理解。现与金额基准同源（factoryPrice）
                   并**显式标注量纲**，未录时把后果写出来（不留下"填了却没反应"的悬案）。 -->
              <div class="pf-item"><span>进价(元/箱)</span><b>{{ factoryPrice(prodProfile) > 0 ? fmt(factoryPrice(prodProfile)) : '未录（金额按标准售价估算）' }}</b></div>
              <div class="pf-item"><span>分销价</span><b>{{ prodProfile.dist_price != null ? fmt(prodProfile.dist_price) : '—' }}</b></div>
              <div class="pf-item"><span>健康分</span><b :class="healthClass(prodProfile.product_id)">{{ hsMap[prodProfile.product_id] != null ? hsMap[prodProfile.product_id] : '—' }}</b></div>
              <div class="pf-item"><span>批次资料</span><b :class="gapSet.has(prodProfile.product_id) ? 'pf-warn' : 'pf-ok'">{{ gapSet.has(prodProfile.product_id) ? '缺批次/到期' : '完整' }}</b></div>
              <div class="pf-item pf-note"><span>备注</span><b>{{ notesMap[prodProfile.product_id] || '—' }}</b></div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v901：加减单格的悬停说明浮层（查看态 / 改单态共用一份）。
         必须 Teleport 到 body + position:fixed —— 它在表格里原本被
         `.cross-viewport{overflow:auto}`（滚动容器）与 `.cross-card{overflow:hidden}` 裁掉，
         且与 sticky 表头重叠时会被 thead 的层叠上下文压住。定位由 `placePtTip()` 给。
         ⚠️ 初始放在屏幕外（-9999px），等量完真实宽高再落位 ⇒ 不会在左上角闪一下。 -->
    <!-- v902b：文案里的 `**强调**` 在渲染层分段（`tipSegs`），**不许**用 v-html ——
         文案里拼了门店名 / 商品名 / 操作人名，innerHTML 等于给自己开一个注入面。 -->
    <Teleport to="body">
      <div v-if="ptTipOpen" ref="ptTipEl" class="tip-portal" :style="ptTipStyle" role="tooltip">
        <i v-for="(L, li) in ptTipLines" :key="li"><template v-for="(sg, si) in tipSegs(L)" :key="si"
          ><b v-if="sg.b">{{ sg.t }}</b><span v-else>{{ sg.t }}</span></template></i>
      </div>
    </Teleport>

    <AuditPanel v-if="auditOpen" :period="cross.period" :erp-linked="erpLinked" :record-audit="recordAudit" :num-input="numInput" :audit-final-qty-commit="auditFinalQtyCommit" :go-connect="goConnect" @close="auditOpen = false" @reload="loadCross()" @audited="onAudited" />

    <!-- v628：返利冲刺看板的**顶部卡片已撤**。用户原话「冲刺面板横在工具栏和网格中间有点不太合适，
         很占空间」—— 真机实测它占 133px（卡片 115 + 外距 18），1366×768 上就是视口的 17.3%，
         而它展示的四个数（未达标品牌数 / 总缺口 / 剩余到货次数 / 均单需报）与表格页脚的冲刺胶囊
         **完全同一份**（v585 起胶囊常显、悬停即出完整看板）⇒ 同一组数字印了两遍。
         现在唯一可见形态 = 页脚胶囊 + 悬停浮层。
         🔴 但本组件**不能删**：页脚胶囊的 `summary` 由它算完 emit 上去（v585 单一数据源纪律）。
            ⇒ 留一个**零布局宿主**：照常挂载、照常拉返利规则/达成、照常 emit，只是不占一个像素。
            ⚠️ 看到这段别当成"藏起来的旧卡片"清掉 —— 删了页脚胶囊立刻归零，而且**不会报任何错**。
         为什么不让页脚自己算：那等于把 250 行冲刺计算（品牌维度达成/缺口/均单）复制成第二份，
         两处算出不同缺口是必然的（v183「同一行数与色不得互相矛盾」同族纪律）。
         ⚠️ 撤卡腾出的 119px 已由 `.cross-viewport` 的高度上限补回（见该规则注释），
            表体底边、页脚位置、整页高度均不变 ⇒ 只长高、不位移。 -->
    <div class="sprint-src" aria-hidden="true">
      <RebateSprint v-if="cross.period" :period="cross.period" :rows="cross.rows" :edit-mode="editMode" :prod-meta="prodMeta" @summary="onSprintSummary" />
    </div>

    <!-- v621：原「视图切换行」(.view-seg-row) **整行撤掉** —— 一行 48px 却只承载三件事，
         用户要求把它们拆进已有的行里（"可以省一行出来，页面更干净"）：
           ① 视图切换（汇总表 / 逐单补录）→ 表格工具行首位（v912 该视图已下线，切换器一并删除）；
           ② 修改日志 → 主工具栏「改单」左侧（同属"先看历史留痕、再动手改"一族）；
           ③ 那行长提示语 → 改成**悬停 / 聚焦视图切换才出现**的浮层（v912 随切换器一并删除）。
              常显是噪音：第二次看就没价值了，而它一直在抢最贵的一行。
         ⚠️ v166 当初写"不能放主工具栏（1280 仅剩 22px）"是对的**当时**：此后 v209/v602 把
            品牌筛选、复制报单、缩放那一排整体下移进 .grid-ctl-row，工具栏才腾出余量
            （实测 1600 下 193px、1512 下 105px）。-->

    <!-- P9-6 改动留痕审计 → v166 更名「修改日志」：① 每条加「修改人」；② 交还全局操作；
         ③ **搬出编辑态分支**——原实现挂在 `v-if=editMode` 的网格区内，而非编辑态（文员/经理
         日常看汇总表的默认状态）里点了按钮什么都不会出现。
         位置：仍在返利冲刺看板下方（v166 的"离触发点近"原则不变）；v621 起触发按钮在
         **主工具栏**，「改单」左侧 —— 面板与按钮之间隔着一块冲刺看板，这是撤掉整行视图
         切换行必须付的代价（换来 48px 垂直空间）。本块不依赖 editMode，故两态都能渲染。 -->
    <!-- v945：日志改为全站统一样式的弹窗（复刻舟谱五列 + 10 条分页 + 三种关闭）。
         本期记录与「全局操作」并在同一张表，后者事件列加「全局·」前缀区分，
         既保留 v166 交还全局操作的原意，又不再需要页内折叠区。 -->
    <ChangeLogDialog :show="trailOpen" :rows="auditRows" :loading="auditTrailLoading"
                     empty-text="本期暂无修改记录" @close="trailOpen = false"/>

    <!-- 交叉表视图（P0-1）：行=商品 × 列=报单单元（透视小程序报单 sources） -->
    <div v-if="viewMode === 'cross'" class="cross-area">
      <div class="card cross-card">
        <!-- 列配置条 -->
          <div class="col-config-bar">
            <!-- v881：居中模态列设置（与全站 ColMenuPanel 同一套 `.col-set-*` 皮肤）。
                 🔴 与下方「改单态」那份骨架**逐字一致**，只有「分组」下拉是查看态独有
                    （改单表格不支持分组）；改一处必须两处同改（v676 的血泪教训）。
                 遮罩 / 关闭 / Esc 一律 = 放弃本次勾选草稿。 -->
            <!-- 🔴 v882：Teleport 到 body（与全站共享组件同一处理）。两态的遮罩 / 模态都必须
                 脱离 `.cross-card{overflow:hidden}` 与全屏层 `.grid-area.is-fs{z-index:1000}`
                 的局部层叠上下文，否则品牌 / 到货周期 / 复制报单三个触发按钮仍会浮上来。 -->
            <Teleport to="body">
            <div v-if="showColMenu && !editMode" class="col-set-overlay" @click="cancelColSettings"></div>
            <div v-if="showColMenu && !editMode" ref="colMenuEl" class="col-set-modal" @click.stop>
              <div class="col-set-hd">
                <span class="col-set-title">列设置</span>
                <button class="col-set-x" @click="cancelColSettings" title="关闭"><Icon name="close"/></button>
              </div>
              <div class="col-set-bd">
                <table class="col-set-tbl">
                  <thead>
                    <tr>
                      <th class="cs-c-chk"><input type="checkbox" :checked="colDraftAllOn" :indeterminate.prop="colDraftSomeOn && !colDraftAllOn" aria-label="全选或全不选" @change="onDraftCheckAll"></th>
                      <th class="cs-c-seq">排序</th>
                      <th>列名称</th>
                      <th class="cs-c-frz">冻结列 <span class="cs-q" title="同时只能冻结一列；关掉当前开关即取消冻结">?</span></th>
                      <th class="cs-c-drag">调整顺序</th>
                    </tr>
                  </thead>
                  <tbody>
                    <!-- v184：判定统一走 isLockedCol()，不再只看 c.fixed（固定列不许隐藏/拖拽，
                         否则 visibleCols 会把拖走的位置归位、toggleCol 会拒绝 ⇒ 假控件）。 -->
                    <template v-for="(c, ci) in colOrder" :key="c.key">
                      <tr v-if="canSeeCol(c.key)"
                          :class="{ 'is-on': isLockedCol(c.key) || isDraftOn(c.key), 'is-core': isLockedCol(c.key) }"
                          :draggable="!isLockedCol(c.key)" @dragstart="onColDragStart(ci)" @dragover.prevent @drop="onColDrop(ci)">
                        <td class="cs-chk"><input type="checkbox" :checked="isLockedCol(c.key) || isDraftOn(c.key)" :disabled="isLockedCol(c.key)" :aria-label="c.label" @change="onDraftCheck(c.key, $event)"></td>
                        <td class="cs-seq">{{ ci + 1 }}</td>
                        <td class="cs-name">{{ c.label }}<span v-if="isLockedCol(c.key)" class="cs-tag">固定</span>
                          <button v-if="!isLockedCol(c.key) && c.deletable" class="col-menu-del" @click="deleteMasterCol(c.key)" title="删除该列"><Icon name="close"/></button>
                        </td>
                        <td><button class="cs-sw" :aria-checked="freezeOn(c.key)" :disabled="!freezeAvailable(c.key)"
                                    :title="freezeAvailable(c.key) ? (freezeOn(c.key) ? '取消冻结此列' : '冻结此列（同时只能冻结一列）') : '此列不支持单独冻结'"
                                    @click="toggleFreezeCol(c.key)"></button></td>
                        <td><span class="cs-drag" :class="{ 'is-off': isLockedCol(c.key) }" title="拖动整行调整列顺序">≡</span></td>
                      </tr>
                    </template>
                    <!-- v880 两张计算列：同一份草稿 / 同一条持久化链路，只是默认隐藏、不可拖、不可冻结。 -->
                    <tr class="cs-grp"><td colspan="5">计算列（默认隐藏，勾选后显示）</td></tr>
                    <tr v-for="c in CALC_OPTIONAL_COLS" :key="c.key" :class="{ 'is-on': isDraftOn(c.key) }">
                      <td class="cs-chk"><input type="checkbox" :checked="isDraftOn(c.key)" :aria-label="c.label" @change="onDraftCheck(c.key, $event)"></td>
                      <td class="cs-seq">—</td>
                      <td class="cs-name">{{ c.label }}</td>
                      <td><button class="cs-sw" aria-checked="false" disabled title="计算列不支持冻结"></button></td>
                      <td><span class="cs-drag is-off">≡</span></td>
                    </tr>
                  </tbody>
                </table>

                <div class="col-set-extra">
                  <div class="cm-sec-t">视图与高级设置（即时生效）</div>
                  <div class="cs-blk cm-grid">
                    <label class="cm-k" for="cmGroup">分组</label>
                    <select id="cmGroup" class="cm-sel" v-model="groupBy">
                      <option value="none">不分组</option>
                      <option value="category">按品类</option>
                      <option value="brand">按品牌</option>
                      <option value="product_code">按厂家编码</option>
                      <option value="unit">按单位</option>
                      <option value="spec">按规格</option>
                    </select>
                  </div>
                  <!-- v676：没有可添加的候选时整块隐藏（此前留一个 22px 空标题像坏了一半） -->
                  <div v-if="addableMasterCols.length" class="cs-blk">
                    <div class="cm-sec-t">添加主档列</div>
                    <div class="cm-btns">
                      <button v-for="c in addableMasterCols" :key="c.key" class="cm-btn" @click="addMasterCol(c.key)">{{ c.label }}</button>
                    </div>
                  </div>
                  <div class="cs-blk">
                    <div class="cm-sec-t">列方案</div>
                    <select class="cm-sel" v-model="schemeName" @change="applyScheme(schemeName)" aria-label="列方案">
                      <option value="">选择方案…</option>
                      <option v-for="s in schemes" :key="s.name" :value="s.name">{{ s.name }}</option>
                    </select>
                    <!-- v335：按钮级门禁 —— 列方案保存 = PUT /api/forecast/column-schemes ⇒ data/update -->
                    <div v-if="canDo('data', 'update')" class="scheme-row">
                      <input class="scheme-name-ipt" v-model="schemeSaveName" placeholder="新方案名" @keyup.enter="saveScheme" aria-label="新方案名">
                      <button class="cm-btn" @click="saveScheme">保存当前</button>
                      <button class="cm-btn" :disabled="!schemeName" @click="delScheme(schemeName)" title="删除所选方案">删除</button>
                    </div>
                  </div>
                  <div class="cs-blk">
                    <button class="cm-btn" @click="resetColWidths" title="清除本地列宽记忆，恢复默认列宽">重置列宽</button>
                  </div>
                  <div class="col-set-note">拖拽顺序、冻结列、分组、列方案与增删列即时生效；上方勾选显隐需点「保存」，点「关闭」或点面板外即可放弃。</div>
                </div>
              </div>
              <div class="col-set-ft">
                <button class="cs-btn" @click="resetDraftToDefault">恢复默认勾选</button>
                <div class="cs-ft-r">
                  <button class="cs-btn" @click="cancelColSettings">关闭</button>
                  <button class="cs-btn cs-btn-primary" :disabled="!colDraftDirty" @click="saveColSettings">保存</button>
                </div>
              </div>
            </div>
            </Teleport>
          </div>

        <!-- 表体：加载态 / 空态 / 汇总表（虚拟滚动+分组+展开+行操作+键盘a11y） -->
        <!-- v267（2026-09-24）：无报单汇总权限时**先于加载态**给出常驻说明。
             判据 = 角色白名单（`roles.js::FORECAST_SUMMARY_ROLES` ← 后端 `SUMMARY_ROLES`，有 AST 护栏）
                   **或** 服务端实际回了 403（纵深防御）。
             为什么必须做成**常驻**而不是沿用 toast：真机实测（v265-e2e 相位 9）——
             动作后 1 秒能读到 toast，6 秒后 toast 已消失，页面只剩「空表 + 一排永久灰按钮」，
             全程 0 报错；用户**分不清是「没数据」还是「没权限」**。
             措辞口径：说清「谁不能看 / 谁能看 / 这不是故障」三件事，不出现状态码与英文缩写
             （产品面向不懂技术的经销商）。
             ⚠️ 它必须是这条条件链的**第一支**：放后面就会被 `crossLoading` / `grid-area` 盖住。 -->
        <!-- v651：无汇总权限时**不再曝光角色名单 / 让你去找老板改角色** —— 改成中性空态。
             （彻底「隐藏汇总 tab」需改 Shell 级 URL/NAV 页签系统，风险大，留作后续。） -->
        <div v-if="summaryDenied || crossDenied" class="tbl-state denied-state">
          <div class="denied-hd"><Icon name="alert-triangle"/> 暂无汇总数据</div>
        </div>
        <div v-else-if="crossLoading" class="tbl-state tbl-skeleton" aria-busy="true" aria-label="数据加载中">
          <div class="sk-row" v-for="n in 8" :key="n"><span class="sk-bar" v-for="m in 6" :key="m"></span></div>
        </div>
        <!-- v184：这里原来还有一个「只读态 0 行 ⇒ 整块空态」的分支，它**替换掉整张表**
             （连列头都没有）⇒「哪些列不可删除」（提示挂在列头的右键菜单上）在空期次里
             完全不可达，用户被迫先点「改单」才能看到表。现改为「表头保留 + 表体内一行引导」，
             见下方 tbody 里的 .empty-row。 -->
        <div v-else-if="!editMode" class="grid-area" :class="{ 'is-fs': gridFullscreen }">
          <!-- v931：本期须知面板。根节点是 `<Teleport to="body">`，在本容器里不产生任何 DOM，
               放这里只为「挨着触发按钮」，不影响 .grid-ctl-row 的 flex 布局。 -->
          <PeriodNoticePanel
            :open="noticeOpen"
            :period="cross.period"
            :brands="noticeBrands"
            :progress="noticeProgress"
            :unreported="noticeProgress.unreported"
            :loading="bwLoading"
            :err="bwErr"
            @close="noticeOpen = false"
          />
          <div class="grid-ctl-row">
            <div class="tb-filters">
            <!-- v1023（2026-12-16）：小程序商品上架 / 撤下 —— **一级按钮，两态常驻**。
                 诉求原话：「小程序商品上架/下架藏在批量操作里，对于新用户来说很不友好」。
                 改造前是三重门槛：① 入口在二级下拉且名字里没有"小程序"；② **只在改单态出现**；
                 ③ 清单外商品要先勾「显示全部商品」才看得见。
                 故做成「一件独立的事」：点开就是左右两栏（已上架 / 未上架），不用先勾任何开关、
                 不用先进改单态，走独立接口只写清单表、完全不碰报单数量。
                 🔴 位置放在 `.tb-filters` **行首**：这一行是筛选器扎堆的地方，放末尾会被当成
                    某个筛选的附属；放行首才是"页面上有一件独立的事"。
                 ⚠️ 宽度代价（已知并接受）：本行在 1600 下原本刚好一行，多这一颗约 90~116px
                    会让它折行 —— 换的是"新人找得到入口"，而这正是本次改造的全部目的。
                 ⚠️ 不加前置图标（v911 纪律：文字已自证的那批不带装饰图标）。
                 角标 = 未上架数（**不受面板内搜索/品牌影响**，见 shelfUnlistedCount 注释）。 -->
            <button class="btn btn-sm btn-ghost" :class="{ on: shelfOpen }"
                    :disabled="shelfPermBlocked"
                    :title="shelfPermBlocked
                      ? '当前角色没有「预报订货管理 · 新增」权限，改不了小程序上架清单。'
                      : '小程序上架 / 撤下：左栏是门店现在能搜到能报的商品，右栏是搜不到的。改了立即生效，不用先保存报单。'"
                    @click="toggleShelf">小程序上架<span v-if="shelfUnlistedCount" class="btn-badge" title="还有多少个在售商品没上架到本期">{{ shelfUnlistedCount }}</span></button>
            <!-- v931（2026-11-16）：本期须知 —— 对标小程序填报页顶部那条「本期可报品牌」横幅，
                 但**做成按钮**而不是常驻通栏条。理由（实测，不是估计）：桌面端主工具栏横向
                 只剩 48px，表格工具行 1600 下也是刚好填满 —— 通栏要吃 26~38px 高，
                 等于 37 行变 35 行，而这一页的核心用途就是「一屏多看行」。
                 按钮宽度 90px、与「仅显示有报单」同高，实测两档分辨率插入后都不折行。
                 红点只在这两种情况亮：有品牌本期报不了、或期次还开着且还有门店没报；
                 **点开一次就不再亮**（v933，用户：「点击后红点应被移除并持久保存状态，
                 避免用户再次进入时重复显示」）—— 记忆按期次存，见 `noticeDot` 上方说明。 -->
            <button class="notice-btn" :class="{ 'is-dot': noticeDot }"
                    :title="noticeDot
                      ? '本期须知：有品牌本期报不了单，或还有门店没报 —— 点开看详情'
                      : '本期须知：需要报哪些品牌、各品牌下单日、报单进度'"
                    @click="openNotice">
              本期须知<span v-if="noticeDot" class="n-dot" aria-hidden="true"></span>
            </button>
            <!-- v912：原「汇总表 / 逐单补录」视图切换器已删除（整块功能下线，理由见
                 `pages/Forecast.vue` 顶部 v912 说明或 `.workbuddy/memory/2026-11-15.md`）。
                 生产实测该视图的三个写库点 `forecast_orders` / `forecast_audit_decisions` /
                 `products.alias` **全 0 行**（上线以来零使用），且它提供的库存 / 日均 / 建议量
                 在「补货建议」审核台里都有、还更全（全期次全 SKU）。
                 ⇒ `.cross-area` 现在恒在，本行首位直接是筛选器。 -->
            <!-- v631：缩放条**不再在行首**，搬到了本行末尾、紧挨「全屏」（见 .grid-tail）。
                 理由：它是"这一张表怎么看"的视图操作，与「全屏」同族；放在行首会把
                 「查看 / 填报」这类内容开关和视图操作混在一起，且高频操作离右手更远。
                 去掉「缩放」二字后这一组约 210px，比原来（242px）更窄 ⇒ 行宽反而宽裕。 -->
            <!-- 表格级筛选器（原在主工具栏）：作用于本交叉表，下移到表格工具行，缩短「控件—作用对象」距离 -->
            <!-- v928（2026-11-16）：这个开关现在**同时管两件事** —— 筛行（原有）+ 收起
                 「在这批可见行里一个数都没报」的客户列（新增，用户要求与「仅员工报单」的
                 隐藏逻辑对齐）。悬停说明给出当前实际收起了多少列，避免用户以为列被删了。 -->
            <label class="tb-toggle" :title="hideZeroReport
                     ? (hiddenUnitCount
                        ? `只显示有报单的商品行；已连同 ${hiddenUnitCount} 个在这批行里没有报单的客户列一起收起。取消勾选即可全部恢复。`
                        : '只显示有报单的商品行；取消勾选即可恢复。')
                     : '只显示有报单的商品行，并把在这批行里没有任何报单的客户列一起收起。先按品牌筛选再勾选，效果最准。'"><input type="checkbox" v-model="hideZeroReport"> 仅显示有报单</label>
            <!-- v2026-1112：「仅员工报单」—— 勾上后隐藏分销商（外部客户）列（整列 display:none，不占位）；默认不勾 = 显示全部。
                 v913 文案「仅内部员工报单」→「仅员工报单」：语义不变（员工 = 内部员工，对面就是分销商/外部客户），
                 少 2 字省 26px —— 1600 下「复制报单」能否并上第一行，就差这几十像素。 -->
            <label class="tb-toggle"><input type="checkbox" v-model="internalOnly"> 仅员工报单</label>
            <!-- v602：徽标只留文字（原 v209 的 badge-slim 全屏收图标形态已废 —— 图标删了，再收就是空框）。
                 文案常显；行宽不足时由 .grid-ctl-row 的 flex-wrap 自然折行，不裁切。 -->
            <span v-if="hideZeroReport" class="confirm-badge filter filter-act"
                  role="button" tabindex="0"
                  :title="hiddenUnitCount ? `已隐藏零报单，并连同 ${hiddenUnitCount} 个没有报单的客户列一起收起（点这里全部恢复）` : '已隐藏零报单（点这里恢复显示）'"
                  :aria-label="hiddenUnitCount ? `已隐藏零报单，并连同 ${hiddenUnitCount} 个没有报单的客户列一起收起，点击全部恢复` : '已隐藏零报单，点击恢复显示'"
                  @click="hideZeroReport = false"
                  @keydown.enter.prevent="hideZeroReport = false"
                  @keydown.space.prevent="hideZeroReport = false"
            >已隐藏 <ForecastAgg kind="zeroReportCount"/> 个零报单</span>
            <!-- v179 行底范围：默认只列「本批导入 + 有报单」，勾上回到全量在售商品档案 -->
            <label class="tb-toggle"><input type="checkbox" v-model="showAllProducts"> 显示全部商品</label>
            <!-- v914（2026-11-15）：撤除「显示空列」开关（连带「已收起 N 个空列」角标）。
                 依据：① 判定只认 6 个纯文本主档列 —— 带 fmt 的三列（到货周期 `—` / 下单日
                 `未设置` / 分销价 `—`）占位符被当成"有值"，**永远进不了收起集合**，与注释
                 宣称的"收档案缺口列"不符；② 生产实测（期次 48，195 个商品行）没有任何一列
                 整列全空 ⇒ 勾不勾表头都是 28 列，按钮长期空转；③ 改单态那颗更彻底无效 ——
                 编辑网格的列由 `editColKeys` 决定、从不读收起集合，是纯假旋钮。
                 现行为：主档列**一律全显示**，不再有"空列自动收起"这条隐式规则。
                 护栏 `guard:row` 的 E 组钉住它不许长回来。 -->
            <!-- v621：**窄屏专用落点**。≥1462 时这条角标在表格合计行（.pin / .edit-summary），
                 本行那份由 CSS 隐藏 —— 因为本行在 1600 已用到 95%，它这 180px 就是把
                 「复制报单」顶到第二行的那一刀；而 ≤1461 本行反正要折行，合计行那边也没有余量
                 （1440 下合计行剩不到 130px，塞 180 会把它挤成两行 —— 更亏）。
                 判据与动作与合计行那份**完全相同**（同一个 showAllProducts）。
                 用媒体查询而不是 v-if：模板里拿不到视口宽度，为这一个角标引 resize 监听不值得。 -->
            <span v-if="!showAllProducts && hiddenByRowBase" class="confirm-badge filter filter-act row-more"
                  role="button" tabindex="0"
                  :title="'另有 ' + hiddenByRowBase + ' 个在售商品未显示（点这里显示全部商品）'"
                  :aria-label="'另有 ' + hiddenByRowBase + ' 个在售商品未显示，点击显示全部商品'"
                  @click="showAllProducts = true"
                  @keydown.enter.prevent="showAllProducts = true"
                  @keydown.space.prevent="showAllProducts = true"
            >另有 {{ hiddenByRowBase }} 个在售商品未显示</span>
            <!-- v570：全屏也完整显示文案（原 v209 收成纯图标 ⇒ 用户反馈全屏下只看到漏斗、信息缺失）。
                 文案常显；行宽不足时由 .grid-ctl-row 的 flex-wrap 自然折行，不裁切。
                 v621（上一条角标的落点）：≥1462 时在表格合计行、本行那份由 CSS 隐藏；≤1461 时留在本行。 -->
            <div class="tb-pop">
              <button ref="brandBtn" class="btn btn-sm btn-ghost" :class="{on:brandPopOpen}" @click="toggleBrandPop" title="按品牌（供货方）筛选报单，可多选">品牌<span v-if="brandSel.length" class="btn-badge">{{ brandSel.length }}</span> <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="brandPopOpen" class="tb-pop-panel brand-pop" :style="popStyle" @click.stop>
                <div class="bp-head"><span>按品牌（供货方）筛选报单</span><div class="bp-acts"><label class="bp-selall" :class="{ 'is-off': !brandCandidates.length }"><SelectAllCheckbox :checked="brandAllOn" :indeterminate="brandSomeOn" :disabled="!brandCandidates.length" :count="brandCandidates.length" unit="个品牌" title="全选/取消全选当前列出的品牌（不勾 = 不过滤，显示全部品牌）" @toggle="toggleBrandAll" /><span>{{ brandAllOn ? '取消全选' : '全选' }}</span></label><button class="link-btn" @click="brandSel = []">清空</button></div></div>
                <div class="bp-list">
                  <label v-for="b in brandCandidates" :key="b" class="bp-item"><input type="checkbox" :value="b" v-model="brandSel"> {{ b }}</label>
                  <p v-if="!brandCandidates.length" class="bp-empty">当前汇总表无品牌数据</p>
                </div>
                <p class="bp-tip">只勾选要报单的品牌：表格将只显示这些品牌，复制厂家编码/数量也只针对它们（与到货周期、搜索等筛选叠加生效）。</p>
              </div>
              </Teleport>
            </div>
            <!-- v956：到货周期独立筛选按钮（A1 单选面板 / B1 未设提示 / C1 不持久化）。
                 由来：v934 曾以「与今日下单重合」删掉 v616 的筛子；但新场景是「同一个下单日、
                 不同到货周期要分开下单」—— 与今日下单正交（今天该下 × 下了几天到）。
                 复用品牌筛选整套外壳（.tb-pop + Teleport + positionTbPop + .brand-pop CSS），
                 不新增控件形态。面板里每档右侧行数 = 当前其它筛选下该档的品数，方便确认筛对没有。 -->
            <div class="tb-pop">
              <button ref="cycleBtn" class="btn btn-sm btn-ghost" :class="{ on: cycleSel !== 'all' }" :title="cycleToggleTitle" @click="toggleCyclePop">到货周期{{ cycleSel === 'all' ? '' : '：' + cycleSelText }} <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="cyclePopOpen" class="tb-pop-panel brand-pop" :style="popStyle" @click.stop>
                <div class="bp-head"><span>按下货周期筛选 · 分开下单</span><button class="link-btn" @click="chooseCycle('all')">全部</button></div>
                <div class="bp-list">
                  <label class="bp-item"><input type="radio" name="cyclePick" :checked="cycleSel === 'all'" @change="chooseCycle('all')"> 全部周期 <span class="bp-n">{{ (cross.rows || []).length }}</span></label>
                  <label v-for="d in cycleCandidates" :key="d" class="bp-item"><input type="radio" name="cyclePick" :checked="cycleSel === d" @change="chooseCycle(d)"> {{ arrivalCycleText(d) }} <span class="bp-n">{{ cycleCountMap[d] || 0 }}</span></label>
                  <label v-if="cycleUnsetCount" class="bp-item"><input type="radio" name="cyclePick" :checked="cycleSel === 0" @change="chooseCycle(0)"> 未设置 <span class="bp-n">{{ cycleUnsetCount }}</span></label>
                </div>
                <!-- B1：选具体档会把未设周期的品排除 —— 明确报数，不静默藏行。 -->
                <p v-if="cycleSel !== 'all' && cycleSel !== 0 && cycleUnsetCount" class="bp-tip warn">另有 {{ cycleUnsetCount }} 个未设周期的品被排除（它们不属于任何 +N 档）。</p>
                <p class="bp-tip">与「今日下单」叠加：今天该下 × 该档到货，复制报单也只复制这批。</p>
              </div>
              </Teleport>
            </div>
            <!-- v1020：分厂独立筛选按钮（A1 单选 / B1 未设报数 / C1 不持久化）——与到货周期同构。
                 与今日下单 / 到货周期 / 品牌正交叠加，复制报单只复制这批。 -->
            <div class="tb-pop">
              <button ref="factoryBtn" class="btn btn-sm btn-ghost" :class="{ on: factorySel !== 'all' }" :title="factoryToggleTitle" @click="toggleFactoryPop">分厂{{ factorySel === 'all' ? '' : '：' + factorySelText }} <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="factoryPopOpen" class="tb-pop-panel brand-pop" :style="popStyle" @click.stop>
                <div class="bp-head"><span>按发货工厂筛选 · 分开下单</span><button class="link-btn" @click="chooseFactory('all')">全部</button></div>
                <div class="bp-list">
                  <label class="bp-item"><input type="radio" name="factoryPick" :checked="factorySel === 'all'" @change="chooseFactory('all')"> 全部分厂 <span class="bp-n">{{ (cross.rows || []).length }}</span></label>
                  <label v-for="f in factoryCandidates" :key="f" class="bp-item"><input type="radio" name="factoryPick" :checked="factorySel === f" @change="chooseFactory(f)"> {{ f }} <span class="bp-n">{{ factoryCountMap[f] || 0 }}</span></label>
                  <label v-if="factoryUnsetCount" class="bp-item"><input type="radio" name="factoryPick" :checked="factorySel === UNSET_FACTORY" @change="chooseFactory(UNSET_FACTORY)"> 未设分厂 <span class="bp-n">{{ factoryUnsetCount }}</span></label>
                </div>
                <!-- B1：选具体分厂会把未设分厂的品排除 —— 明确报数，不静默藏行。 -->
                <p v-if="factorySel !== 'all' && factorySel !== UNSET_FACTORY && factoryUnsetCount" class="bp-tip warn">另有 {{ factoryUnsetCount }} 个未填分厂的品被排除。</p>
                <p v-if="!factoryCandidates.length" class="bp-empty">商品档案里还没录分厂（在商品档案 → 基本信息 → 分厂填）。</p>
                <p class="bp-tip">同一品牌由不同工厂发货时，按厂分开筛、分开复制下单。与今日下单 / 到货周期叠加生效。</p>
              </div>
              </Teleport>
            </div>
            <!-- v673：「今日下单」——**纯开关**，不弹面板（不需要候选，判定基准只有一个：今天）。
                 与品牌/到货周期同一行、同一几何（.btn-sm.btn-ghost + on 态），不新增控件形态。
                 文案常显「今日下单」；开启后由汇总条的「· 今日下单（10月31日 周六）」自证，
                 这里不再叠徽标 —— 触发器能表达的就别再加 chip（v608 的教训）。 -->
            <button class="btn btn-sm btn-ghost" :class="{ on: todayOnly }" :title="todayToggleTitle" @click="toggleTodayOnly">今日下单</button>
            <!-- v895：整期取整方式（向下 = 零头不订 / 向上 = 零头按一箱订）。查看态与改单态
                 **各放一个**（同一个 RoundDirSeg 组件）：切完立刻能看到「最终下单」列跟着变，
                 不必先退出改单再回来核对。
                 v918：外层 `.tb-pop` 只为拿 `--z-page-trigger` 1101（> 遮罩 1100）——
                 弹层开着时再点触发器能直接关掉，与品牌 / 复制报单一致。
                 🔴 v950（2026-11-17 用户拍板）：**查看态这一颗只展示、不可点**。
                 它是会改全站数字的整期开关，点一下所有行的「最终下单 / 加减单」当场重算；
                 查看态的人看到的是"当期已定的下单口径"，随手一切 ⇒ 满屏数字都变了却不是他改的、
                 也没落库 —— 等于给他看了一份不存在的数据。故传 `disabled`（灰字、无箭头、无弹层），
                 "切完立刻看到效果"这个原设计收益只在改单态成立。
                 ⚠️ 因此这里**不接 open/toggle**：接了就等于给灰控件留了开面板的路。 -->
            <div class="tb-pop"><RoundDirSeg :dir="roundDir" disabled/></div>
            <!-- v167：「复制报单」从主工具栏下移至此，紧邻品牌筛选 —— 用户的动作链是「勾品牌 →
                 复制那些品牌的编码/数量」，同一行内连续完成，不必回页头。弹层定位走共用的
                 positionTbPop()（fixed + 按触发按钮坐标），与位置无关；.tb-pop 容器自带
                 z-index:var(--z-page-trigger) 1101（> .pop-overlay 1100；v678 起，此前 1120），
                 故与品牌筛选的互斥点击行为完全一致。
                 v168：此处是**唯一**入口 —— 编辑态（改单）已刻意撤掉，理由是草稿数据未定稿。 -->
            <!-- v1021（2026-12-16）：「复制报单」由贴按钮的小下拉改为**居中清单模态框**。
                 诉求：「弹窗里已经把相关条件配置好，我一眼就能看出今天要下几单，直接在每单上分别点击
                 复制厂商编码和下单数量」。⇒ 从「筛选驱动」改成「清单驱动」，见脚本侧 v1021 注释。
                 B1（用户拍板）：**直接换掉旧面板**，不保留「仍按当前筛选复制」的次要入口 ——
                 分组键（品牌×分厂×到货周期）已经覆盖旧面板的全部使用场景。
                 ⚠️ 模态框不再走 positionTbPop()（居中，不需要贴着触发按钮算坐标）。 -->
            <div class="tb-pop">
              <button ref="copyBtn" class="btn btn-sm btn-ghost" :class="{on:copyMenuOpen}" @click="toggleCopyMenu" title="打开快捷复制：自动按 品牌 × 分厂 × 到货周期 把今天该下的分成几单，逐单复制厂商编码与下单数量">复制报单 <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="copyMenuOpen" class="qc-overlay" @click="copyMenuOpen=false">
                <div class="qc-modal" @click.stop>
                  <div class="qc-head">
                    <div>
                      <div class="qc-title">快捷复制报单<span v-if="copyUnitName" class="qc-title-sub"> · {{ copyUnitName }}</span></div>
                      <div class="qc-sub">{{ quickTodayOnly ? '今天 ' + todayText : '本期全部' }} · 要下 <b>{{ quickTotal.orders }}</b> 单 · 合计 {{ quickTotal.items }} 个品 / {{ fmt(quickTotal.boxes) }} 箱<template v-if="!quickTotal.missPrice && !quickTotal.missSpec"> · <b class="qc-amt">¥{{ fmt(quickTotal.amount) }}</b></template><template v-else> · <b class="qc-amt warn">¥{{ fmt(quickTotal.amount) }}</b>（{{ quickTotal.missPrice ? quickTotal.missPrice + ' 个品缺价' : '' }}{{ quickTotal.missPrice && quickTotal.missSpec ? '、' : '' }}{{ quickTotal.missSpec ? quickTotal.missSpec + ' 个品缺规格' : '' }}，未计入）</template></div>
                    </div>
                    <button class="qc-x" title="关闭" @click="copyMenuOpen=false"><Icon name="close"/></button>
                  </div>
                  <!-- v1028（2026-12-17，用户拍板）：今天 vs 本期报单窗口 校验条。
                       🔴 只提示不拦 —— 窗口外补单是合法操作（两天报一次单，剩余的品本来就要在窗口外补下）。
                       🔴 判据取 cross.value.period（面板取数同源），不是 curPeriod，见脚本侧注释。
                       ⚠️ 期次名已经在标题里（copyUnitName），这里只补「今天在不在窗口内」这一件事，不重复。 -->
                  <div v-if="quickWinWarn" class="qc-winwarn" :class="quickWinWarn.kind">
                    <Icon name="alert" class="qc-winwarn-ic"/>
                    <span>{{ quickWinWarn.text }}</span>
                  </div>
                  <div class="qc-bar">
                    <button class="qc-chip" :class="{on:quickTodayOnly}" @click="quickTodayOnly=!quickTodayOnly" :title="quickTodayOnly ? '已开启：只列今天该下的单。点一下看本期全部。' : '当前列的是本期全部。点一下只看今天该下的。'">仅今日下单</button>
                    <span class="qc-note">按 品牌 × 分厂 × 到货周期 自动分单 · 同一品牌的单连续排列 · 不受工具栏筛选影响</span>
                    <!-- v1024（2026-12-17，用户拍板 A）：两颗并排的「去设置」按钮，常驻 .qc-bar 右侧。
                         🔴 为什么常驻而不挂卡片：这是**通用动作**（去补档案），不是某张 warn 单的补救动作；
                            而生产上分厂 394 个全空 ⇒ 挂卡片等于全挂，等于没挂。
                         🔴 权限：必须走 goNav（useGoPage，v768 全站唯一实现）—— 判据与页名都在里面，
                            禁止手抄 canSee + router.push。无权限时**原地 toast、面板不关、不跳走**。
                         🔴 不因写权限隐藏：能看面板就能看到按钮；真正改不动时由档案页自己灰掉并说明。
                            隐藏会让用户以为「系统没有这个功能」。
                         ⚠️ 补完分厂/周期回来，本页会重新加载 ⇒ **单数会变**（原来一单拆成两单），是预期行为，
                            故写进 title 预告。面板只在查看态存在，跳走不会丢未保存的改单草稿。 -->
                    <span class="qc-set">
                      <button class="qc-chip qc-set-btn" @click="goSetCycle"
                              title="去商品档案补到货周期：列表「到货周期」列点格子直接改。补完回来这一页会自动刷新（单数可能变化）">去设到货周期</button>
                      <button class="qc-chip qc-set-btn" @click="goSetFactory"
                              title="去商品档案补分厂：列表「分厂」列点格子直接改。补完回来这一页会自动刷新（原来一单可能拆成两单）">去设分厂</button>
                    </span>
                  </div>
                  <div v-if="quickGroups.length" class="qc-list">
                    <!-- v1022：明细与卡片拆成两层（.qc-item 包一层）—— 卡片本身是 flex 行，
                         明细要占满整宽另起一块，不能塞进 flex 行里。 -->
                    <div v-for="g in quickGroups" :key="g.key" class="qc-item">
                    <div class="qc-card" :class="{ done: quickIsDone(g.key,'code') && quickIsDone(g.key,'qty'), warn: g.warn }">
                      <div class="qc-idx">{{ g.idx }}</div>
                      <div class="qc-main">
                        <div class="qc-name">{{ g.title }}</div>
                        <div class="qc-meta">{{ g.count }} 个品 · {{ fmt(g.boxes) }} 箱 · <span class="qc-amt" :class="{ warn: g.missPrice || g.missSpec }" :title="g.missPrice || g.missSpec ? '这一单有商品算不出金额（' + quickMissText(g) + '），合计只含算得出的部分' : '金额 = 下单数量(箱) × 单价(进价/箱)，与表格「下单金额(进价)」列同一算法'">{{ quickAmtText(g) }}</span><span v-if="g.missPrice || g.missSpec" class="qc-miss">（{{ quickMissText(g) }}）</span></div>
                        <div v-if="g.warn" class="qc-warn">这批{{ g.noFactory ? '没填分厂' : '' }}{{ g.noFactory && g.noCycle ? '、' : '' }}{{ g.noCycle ? '没填到货周期' : '' }}{{ g.noBrand ? (g.noFactory || g.noCycle ? '、' : '') + '没填品牌' : '' }}，无法确认该下给谁、哪天到 —— 仍可复制，建议先补商品档案</div>
                      </div>
                      <div class="qc-acts">
                        <button class="grp-btn qc-btn" :class="{ok:quickIsDone(g.key,'code')}" :title="'复制这一单的厂商编码（' + g.count + ' 个，按行序）'" @click="quickCopyCodes(g)"><Icon name="barcode"/> 厂商编码</button>
                        <button class="grp-btn qc-btn" :class="{ok:quickIsDone(g.key,'qty')}" :title="'复制这一单的下单数量（与编码逐行对齐）'" @click="quickCopyQty(g)"><Icon name="hash"/> 下单数量</button>
                        <!-- v1022：明细开关。A 方案 = 每单独立按钮、可多单同时展开（不手风琴）：
                             核对时往往要两单对着看，强制只开一单反而要多点几次。
                             ⚠️ 不做成「点卡片整块展开」：复制按钮就在卡片上，整块可点必然误触。 -->
                        <button class="grp-btn qc-btn qc-more" :class="{on:quickIsOpen(g.key)}" :title="quickIsOpen(g.key) ? '收起这一单的单品明细' : '看这一单具体要下哪 ' + g.count + ' 个单品（只读，不改数量）'" @click="toggleQuickOpen(g.key)"><Icon :name="quickIsOpen(g.key) ? 'chevron-down' : 'chevron-right'"/> 明细</button>
                      </div>
                      <span v-if="quickIsDone(g.key,'code') && quickIsDone(g.key,'qty')" class="qc-tag">已复制</span>
                    </div>
                    <!-- v1022：这一单的单品明细。**只读** —— 面板里绝不改数量：
                         改数量只有表格一条路，面板再开一个写入口就等于两套数据源。
                         🔴 行数据来自 g.rows（与两个复制按钮**同一次取行**，v616 铁律）：
                             明细里看到的第 N 行，就是复制出去的第 N 个编码 / 第 N 个数量。 -->
                    <div v-if="quickIsOpen(g.key)" class="qc-detail">
                      <div class="qc-detail-tip">这一单要下的 {{ g.count }} 个品 · 行序 = 复制顺序（编码与数量逐行对齐）</div>
                      <div class="qc-tb-wrap">
                        <table class="qc-tb">
                          <thead><tr><th class="idx">#</th><th>商品名称</th><th class="code">厂商编码</th><th class="num">下单数量(箱)</th><th class="num" title="进价(元/箱)。三级来源：本期手工录入 → 沿用上一期录入的价 → 商品档案进价">单价(进价/箱)</th><th class="num amt" title="下单数量(箱) × 单价(进价/箱)，与表格「下单金额(进价)」列同一算法">金额</th></tr></thead>
                          <tbody>
                            <tr v-for="(r, i) in g.rows" :key="i">
                              <td class="idx">{{ i + 1 }}</td>
                              <td class="nm">{{ r.name || '（无名称）' }}</td>
                              <td class="code">{{ _rowCode(r) }}</td>
                              <td class="num">{{ rowFinalQty(r) }}</td>
                              <!-- v1024：单价与金额两列 —— 差几百块时光有合计定位不到哪一行。
                                   措辞与主表逐字一致（缺价 / 缺规格），不留空白、不显示 ¥0。 -->
                              <td class="num"><span :class="{ 'miss-price': pricePerCase(r) == null }">{{ pricePerCase(r) != null ? pricePerCase(r).toFixed(2) : (factoryPrice(r) <= 0 ? '缺价' : '缺规格') }}</span></td>
                              <td class="num amt"><span :class="{ 'miss-price': amountValue(r) == null }">{{ amountValue(r) != null ? '¥' + fmt(amountValue(r)) : (factoryPrice(r) <= 0 ? '缺价' : '缺规格') }}</span></td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div class="qc-detail-foot">
                        <span>合计 {{ g.count }} 品 / {{ fmt(g.boxes) }} 箱 · {{ quickAmtText(g) }}<template v-if="g.missPrice || g.missSpec">（{{ quickMissText(g) }}）</template></span>
                        <span>只读核对 · 有误请回表格改数量后重开面板</span>
                      </div>
                    </div>
                    </div>
                  </div>
                  <div v-else class="qc-empty">
                    <p>{{ quickTodayOnly ? '今天没有该下的单（最终下单有数量、且有厂商编码）' : '本期没有可复制的单（最终下单有数量、且有厂商编码）' }}</p>
                    <p v-if="quickTodayOnly" class="qc-empty-tip">若你确认今天有货要下，点上面「仅今日下单」切到本期全部看看。</p>
                  </div>
                  <div class="qc-foot">
                    <span>已复制 {{ quickDoneOrders }} / {{ quickTotal.orders }} 单 · 编码与数量逐行对齐</span>
                    <!-- v1024：金额口径说明（用户拍板放底部一行）。🔴 必须写清与厂家系统对账的诚实边界：
                         本系统用的是「进价(元/箱)」；厂家若含税口径不同 / 已扣返利 / 搭赠折算，两边本就不等。 -->
                    <span class="qc-caliber" title="单价三级来源：① 本期手工录入 → ② 沿用上一期录入的价 → ③ 商品档案进价。缺价或缺规格的商品不计入合计，会在金额旁标出个数。">金额 = 下单数量(箱) × 单价(进价/箱)，与表格「下单金额(进价)」列同一算法 · 与厂家系统核对时注意两边含税 / 返利口径可能不同</span>
                  </div>
                </div>
              </div>
              </Teleport>
            </div>
            <!-- v209：**全屏专属**「改单」入口。
                 成因：全屏层 `.grid-area.is-fs{position:fixed;inset:0;z-index:1000}` 把主工具栏整条盖住
                 ⇒ 全屏下页头那个「改单」点不到（真机 elementFromPoint 命中到一个无 class 的元素，
                 按钮坐标正常但最上层不是它）。用户在**全屏看表**时想改单，被迫先退出全屏。
                 解法：在**全屏层内部**补一个同源入口，不必退出全屏即可进入改单。
                 非全屏**刻意不渲染**：页头那份本来就在手边，且表格工具行没有多余宽度
                 （实测非全屏 1440 塞入编辑组差 273px、必然折行）—— 这正是「方案 A：全屏专属」的取舍。
                 与主工具栏那份同源（同 :disabled / :title / @click）；两者由 fsRowHosting 保证**同时只有一份**。 -->
            <template v-if="fsRowHosting">
              <span class="tb-sep"></span>
              <!-- v219：同第一处 —— 已定稿期次禁用改单（三处按钮共用 periodClosed 判据） -->
              <button class="btn btn-sm btn-primary" :disabled="loadingEdit || periodLocked"
                      :title="periodLocked ? lockHint : (closedEditMode ? '本期次已关闭 · 你以管理者身份改单，保存后会在通知中心留痕' : (editPermBlocked ? editPermHint : '改单：进入可编辑网格，支持整表粘贴、批量录入、增删商品行'))"
                      @click="enterEdit"><Icon name="edit"/> {{ loadingEdit ? '载入中…' : '改单' }}</button>
            </template>
            </div><!-- /tb-filters -->
            <!-- v631：行尾视图组 = 「缩放 + 全屏」。用户要求：缩放高频、放全屏前面更顺手。
                 ① 全屏按钮从 `position:absolute;right:8px` 的**浮空元素**改为本行流内元素 ——
                    原来它浮在右上角，靠 `.grid-ctl-row` 的 padding-right 留洞避让（全屏态 46px）；
                    入流后这块洞还给了内容，两者距离也由 gap 精确控制（原先是"看运气不重叠"）。
                 ② `margin-left:auto` 的推手挂在 `.grid-tail` 这个**常显容器**上 ——
                    不能挂带 v-if 的组件（v604：v-if 为假时推手一起消失，整组左移）。
                 ③ 全屏态下面还有编辑组（fsRowHosting），它不受影响：本组仍贴行尾。 -->
            <div class="grid-tail">
              <GridZoomCtl v-model="gridZoom" :compact="gridFullscreen"/>
              <button class="grid-fs-btn" :title="gridFullscreen ? '退出全屏（Esc）' : '全屏查看表格（Esc 退出）'" @click="toggleGridFullscreen" aria-label="表体全屏切换">
                <Icon name="fullscreen" size="16"/>
              </button>
            </div>
          </div>
          <!-- v608：品牌筛选不再另起一条胶囊 —— 工具栏「品牌」按钮自带已选数量角标，
               面板内已有「全选 / 清空」⇒ 清除途径不缺。此筛选条只服务**列筛选**。
               v666：列筛选可多列并存 ⇒ 每列一枚胶囊（单独 × 掉）+ 末尾「清除全部筛选」。 -->
          <div class="filter-row" v-if="cfCount()">
            <span v-for="(f, fk) in colFilters" :key="fk" class="filter-chip"
                  :title="'按「' + colLabel(f.key, f.type, -1) + '」筛选：' + cfText(f)">
              筛选「{{ colLabel(f.key, f.type, -1) }}」{{ cfText(f) }}
              <button class="chip-x" @click="cfDrop(f.key, f.type)" aria-label="清除该列筛选"><Icon name="close"/></button>
            </span>
            <button v-if="cfCount() > 1" class="btn btn-xs btn-ghost" @click="clearAllColFilters">清除全部筛选</button>
          </div>
          <!-- v705（A 线 v633 + B 线 v667 并入）：上限由 `viewMaxH`（与编辑态 `editMaxH`
               同一套算法，见 `recalcHeights`）写成内联值 —— 与编辑网格同一套口径，保证
               「合计行 + 底部汇总条」首屏就在视口内；CSS 里的 `calc(72vh + 119px)` 只作首帧兜底
               （JS 未跑到时用它，避免表体先塌再长）。`viewMaxH` 为 0 时不写内联值，
               控制权交回 CSS（全屏态专属）。 -->
          <div class="table-wrap cross-viewport" ref="scrollEl" @scroll="onScroll"
               :style="viewMaxH ? { maxHeight: viewMaxH + 'px' } : null">
            <table class="tbl cross-tbl" role="grid" :aria-rowcount="flatItems.length" :aria-colcount="colOrderList.length" @dblclick="onResizerDblClick" :style="viewTableStyle">
            <colgroup>
              <col v-for="col in colOrderList" :key="'cg' + col.key" :style="col.hidden ? { display: 'none', width: '0px' } : { width: colW(col.key) + 'px' }"></col>
            </colgroup>
            <thead>
              <tr>
                <!-- v739：`cust-col` = 客户列（可整列拖动排序）。判据用 `col.type === 'qty'`，
                     即 `cross.units` 里的列；主档列/合计列不参与（它们走列设置菜单里那套拖拽）。
                     🔴 拖动走 **pointer 事件**、不走 HTML5 draggable：后者在"拖动中把这一列
                        真的挪走"（实时让位）时会丢掉拖动源，手感会一顿一顿地断掉。 -->
                <th v-for="(col, ci) in colOrderList" :key="col.key" v-show="!col.hidden" :class="['th', colCls(col), { frozen: isFrozen(col), sortable: canSort(col), 'cust-col': col.type === 'qty', 'is-drag-src': col.type === 'qty' && custDragName === col.key }]" :style="col.fixed ? 'left:' + frozenLeftOf(col.key) : (isFrozen(col) ? 'left:' + frozenRight() : '')" :aria-sort="ariaSort(col)" :tabindex="col.type === 'qty' ? 0 : null" :title="col.type === 'qty' ? CUST_DRAG_TIP : null" @pointerdown="onCustHeadDown($event, col)" @keydown="onCustHeadKey($event, col)" @click="onHeadClick(col)" @contextmenu.prevent="openHdrCtx($event, col.key, col.type)">
                  <div class="th-in">
                    <template v-if="col.type === 'seq'">
                      <!-- v670：补 `:size="15"` 与全站另 26 处齿轮一致（`<Icon>` 默认是 16）。 -->
                      <button class="col-cfg gear" @click.stop="openColSettings" title="列设置"><Icon name="settings" :size="16" /></button>
                    </template>
                    <template v-else>
                      <span>{{ col.label }}<span v-if="canSort(col)" class="sort-ind"><Icon v-if="sortInd(col.key)" :name="sortInd(col.key)"/></span></span>
                    </template>
                  </div>
                  <!-- v874（2026-11-14）：查看态列头的「漏斗（筛选）」与「＋（新增列）」两枚按钮已移除，
                       功能全部收敛到列头右键菜单（见下方 hdrCtx.mode==='menu' 模板）：
                         · 筛选 → 菜单里原有的「筛选… / 修改筛选…」（startHdrFilter，同一份 Excel 面板）；
                         · 新增列 → 菜单里新增「新增一列…」（hdrAddColFromCtx，复用 quickAddCol 唯一实现）。
                       理由：两枚 14px 小按钮挤在 20px 高的表头格里，与排序点击 / 客户列拖拽 / 改宽手柄
                       抢命中区，表头显得花、也容易误点。
                       ⚠️ v875：改单态表头（ForecastHeadCell.vue）的两枚按钮也已移除，两态统一；
                       改单态菜单原本就有带位置的「← 在左侧 / → 在右侧插入列」+「筛选…」，无需补入口。
                       表头仍保留：点击排序、右键菜单、客户列拖拽、改宽手柄、序号列齿轮（列设置）。 -->
                  <span class="col-resizer" @mousedown.stop.prevent="startResize($event, col.key)" @click.stop></span>
                </th>
              </tr>
            </thead>
            <tbody>
              <!-- v184：本期 0 行时**保留表头**，只在表体内给一行引导。表头在 ⇒ 列设置与
                   列头右键（「该主档列不可删除」的唯一提示出口）都可用了。
                   三个动作 = 三条填数路：手工填 / 从上一期带 / 导入 Excel。 -->
              <tr v-if="!flatItems.length" class="empty-row">
                <td :colspan="colOrderList.length">
                  <!-- v667：勾选即筛 ⇒「一个值都不勾」会合法地把表筛成 0 行。这一屏必须说「被筛选挡住了」，
                       而不是「本期没有商品行 · 去导入 Excel」（后者会让人以为数据丢了、甚至重新导一遍）。 -->
                  <template v-if="filteredToNone">
                    <div class="er-ic"><Icon name="filter"/></div>
                    <div class="er-t">没有符合筛选条件的行</div>
                    <div class="er-s">本期共 {{ liveRows.length }} 个商品行，全部被当前的筛选条件挡住了 —— 数据没有丢，清掉筛选就能全部看到。</div>
                    <div class="er-ops">
                      <button class="btn btn-primary btn-sm" @click="clearEveryRowFilter"><Icon name="close"/> 清除全部筛选</button>
                    </div>
                  </template>
                  <template v-else>
                  <!-- v193：这一屏正是「没有进行中期次时用户会落到哪里」—— 旧文案照样招呼他
                       「导入 Excel」，等于把绕流程的入口直接递到手上。现在无进行中期次时只指路
                       「新建期次」：此刻它确实是唯一有意义的动作（另两个动作没有可落的期次）。
                       ⚠️ 分支用 noOpenPeriod（= **已问到** + 确实没有），**不是** !hasOpenPeriod ——
                          后者在期次还没加载完时会误报。 -->
                  <div class="er-ic"><Icon name="inbox"/></div>
                  <div class="er-t">{{ noOpenPeriod ? '当前没有进行中的期次' : '本期还没有商品行' }}</div>
                  <div class="er-s">{{ noOpenPeriod
                    ? '导入和报单都需要先有一个期次 —— 请先新建期次（期次决定这批数据属于哪一期），之后再导入。'
                    : '可以从上一期把清单带过来、导入 Excel，或直接进「改单」手工填写（也能粘贴 Excel 区域）。' }}</div>
                  <div class="er-ops">
                    <template v-if="noOpenPeriod">
                      <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="openNewPeriod"><Icon name="plus"/> 新建期次</button>
                    </template>
                    <template v-else>
                      <!-- v219：同上 —— 已定稿期次禁用改单 -->
                      <button class="btn btn-primary btn-sm" :disabled="periodLocked"
                              :title="periodLocked ? lockHint : '进入可编辑网格填写报单'"
                              @click="enterEdit"><Icon name="edit"/> 改单填写</button>
                      <!-- v335：按钮级门禁 —— 从上一期复制清单 = POST /api/forecast/periods/{pid}/seed ⇒ data/create -->
                      <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="seedBusy || !nearestPrevPeriod" @click="seedFromPrev">
                        <Icon name="copy"/> {{ nearestPrevPeriod ? `从「${nearestPrevPeriod.name}」复制清单` : '从上一期复制清单' }}
                      </button>
                      <button class="btn btn-ghost btn-sm" @click="openImport" :disabled="!canImport"
                              :title="canImport ? '从 Excel 导入预报订单汇总表' : importBlockedReason"><Icon name="upload"/> 导入 Excel</button>
                    </template>
                  </div>
                  </template>
                </td>
              </tr>
              <tr class="vs-spacer" :style="{ height: vsWindow.top + 'px' }"><td :colspan="colOrderList.length"></td></tr>
              <template v-for="(it, wi) in vsWindow.items" :key="rowKey(it)">
                <tr v-if="it.kind === 'group'" class="grp-head" @click="toggleGroup(it.key)" role="row">
                  <td :colspan="colOrderList.length" @click.stop="toggleGroup(it.key)">
                    <span class="grp-toggle"><Icon :name="openGroups[it.key] ? 'chevron-down' : 'chevron-right'"/></span>
                    <b>{{ it.label }}</b>
                    <span class="grp-sub-info">小计 {{ fmt(it.subtotal.qty) }} 件 · ¥{{ fmt(it.subtotal.amount) }}</span>
                  </td>
                </tr>
                <tr v-else-if="it.kind === 'row' && openGroups[it.gkey] !== false"
                    :class="['data-row', { zebra: it.zi % 2 === 1, selected: selectedPid === it.r.product_id, 'row-loading': rowState(it.r) === 'loading', 'row-error': rowState(it.r) === 'error', 'row-disabled': rowState(it.r) === 'disabled', 'cond-warn': condWarnOn && rowWarn(it.r) === 'low' }]"
                    role="row" :aria-selected="selectedPid === it.r.product_id" :aria-label="rowAria(it.r)">
                  <td v-for="(col, ci) in colOrderList" :key="col.key" v-show="!col.hidden"
                      :class="['td', colCls(col), { frozen: isFrozen(col), 'cell-active': cellActive(it, ci) }]"
                      :style="col.fixed ? 'left:' + frozenLeftOf(col.key) : (isFrozen(col) ? 'left:' + frozenRight() : '')"
                      role="gridcell" :tabindex="cellActive(it, ci) ? 0 : -1"
                      :data-cell="ci" :data-pid="it.r.product_id"
                      :aria-label="cellAria(it.r, col)"
                      @click="onCellClick(it, col, ci, $event)"
                      @dblclick="onCellDbl(it, col, $event)"
                      @focus="onCellFocus(it, ci)"
                      @keydown="onBodyKey">
                    <template v-if="col.type === 'seq'"><span class="seq-num">{{ it.seq }}</span></template>
                    <template v-else-if="col.type === 'master' && col.key === 'name'">
                      <span class="exp-chev" @click.stop="toggleExpand(it.r.product_id)" :title="isExpanded(it.r.product_id) ? '收起明细' : '展开明细'"><Icon :name="isExpanded(it.r.product_id) ? 'chevron-down' : 'chevron-right'"/></span>
                      <div class="pname">{{ it.r.name }}<span v-if="it.r.ordering_entity" class="oe-badge" :class="'oe-c' + oeColorIdx(it.r.ordering_entity)">{{ it.r.ordering_entity }}</span><!-- v574：「多少店报」由原来的独立一行改为品名行尾角标（用户确认这项有用，但不能占行高）。数值 = 本期报这个商品的**门店数**（后端 rows.stores，去重键含 store_kind，见 erp_db::forecast_submission_summary）。⚠️ 不是 rows.people —— 老板一人替十几家门店填单，账号数恒为 1，没有信息量。 --><span v-if="it.r.stores" class="store-badge" :title="'本期有 ' + it.r.stores + ' 家门店报了该商品'">{{ it.r.stores }} 店报</span><span v-if="it.r.offArchive" class="oe-badge off-tag" title="这个商品在你的「在售商品档案」里已停用或已删除，但本期数据引用了它。要让它回到档案列表，请到「商品档案」重新启用。">已停用</span></div>
                      <!-- v878（2026-11-14）：商品名下的「规格 · 单位」副行**彻底取消**。
                           这两项各自有独立列（可见 / 列设置里可开关），重复显示还单独占一行、把行高顶高 13px
                           ⇒ 按用户要求删掉，只读行回到「品名一行 + 可选建议行」。
                           两列都被隐藏时不再回退到副行补显示，请到「列设置」恢复对应列。 -->
                      <div v-if="it.r.suggestAudited" class="ai-hint">建议 {{ fmt(it.r.suggest) }}{{ it.r.suggestBigUnit || '件' }}<span v-if="it.r.leadGap > 0" class="hint"> · 到货前缺 {{ it.r.leadGap }}{{ it.r.suggestUnit }}</span></div>
                      <span v-if="rowWarn(it.r) === 'low'" class="warn-badge" title="低于安全库存"><Icon name="alert-triangle"/></span>
                      <span v-else-if="rowWarn(it.r) === 'short'" class="warn-badge short" title="短保（保质期≤7天）"><Icon name="alert-triangle"/></span>
                      <span v-if="lossWarn(it.r)" class="loss-badge" :class="lossWarn(it.r)" :title="lossTip(it.r)"><Icon name="flame"/></span>
                      <span v-if="rtBadge(it.r)" class="rt-badge" :class="rtBadge(it.r)" :title="rtBadgeTip(it.r)"><Icon name="bell"/></span>
                      <!-- v335：按钮级门禁 —— 批注写库 = PUT /api/forecast/notes ⇒ data/update。
                           无权限时**保留角标**（批注本身是事实，tooltip 照旧可看），只是不可点改。 -->
                      <span v-if="rowNote(it.r) && canDo('data', 'update')" class="note-badge" :title="rowNote(it.r)" @click.stop="setRowNote(cross.rows.indexOf(it.r))"><Icon name="message"/></span>
                      <span v-else-if="rowNote(it.r)" class="note-badge" style="cursor:default" :title="rowNote(it.r)"><Icon name="message"/></span>
                      <span v-if="hsMap[it.r.product_id] !== undefined && hsMap[it.r.product_id] < 60" class="hs-badge" :title="'健康分 ' + hsMap[it.r.product_id] + '（偏低，需补全资料）'"><Icon name="lightbulb"/></span>
                      <!-- v611：「删除该行」从查看态移出（原实现只写内存 _deleted + 提示「点保存生效」，
                           而查看态根本没有保存按钮 ⇒ 行当场消失、刷新又回来，比改数更误导）。
                           删除仍走「改单」→ 编辑网格最左侧 ✕（那里有确认框 + Ctrl+Z 撤销）。 -->
                      <span class="row-ops">
                        <button class="rop" @click.stop="viewRow(it.r.product_id)" title="查看/展开明细"><Icon name="search"/></button>
                        <button class="rop" @click.stop="editRow(it.r.product_id)" title="改单（修改数量 / 删除商品行）"><Icon name="edit"/></button>
                      </span>
                    </template>
                    <template v-else-if="col.type === 'master'"><span :class="{ 'cell-dash': masterVal(it.r, col) === '—' }">{{ masterVal(it.r, col) }}</span></template>
                    <!-- v611：查看态数量格**彻底只读**（删掉原来的内联 input）。
                         原因：这里改数只写 `cross.rows` 内存、从不入库，却会当场改写「最终下单」「页脚合计金额」，
                         而「复制报单 → 下单数量」读的正是这份内存 ⇒ 屏幕上改了、库里没改，复制去厂家下单
                         就会与实报对不上（用户 2026-10-19 提问「对后面的数据链有影响吗」）。
                         现在改数只走行尾「改单」→ 编辑网格 → 保存，只有一条写库路径。 -->
                    <template v-else-if="col.type === 'qty'">
                      <!-- v896：查看态原来只渲染 `qtyByUnit`（报单原值），而表尾合计/列合计
                           都 `+ allocOfStore` ⇒ 分摊完点「完成」，行内数字与合计对不上，
                           差的就是分摊量。这里改走 `qtyCellShown`（同一口径），
                           并按加单绿/减单红着色，悬停给「原报→加减单→定稿」。 -->
                      <!-- v900（用户 2026-11-15）：**去掉「¥X（按行单价估算）」悬停弹窗**。
                           不是"意义不大"这么简单 —— 那个数在单位上根本不成立：
                             · `qtyCellShown()` 是**小单位**（件/瓶/组，来自 `qtyByUnit`）；
                             · `displayPrice()` = `factoryPrice()`，口径是**元/箱**；
                           ⇒ 一格 12 瓶乘出 12 箱的钱，比真实金额大一个装箱数倍（1 箱 12 瓶就虚报 12 倍）。
                           真要看这一行的钱，表尾/行尾已有「下单金额(进价)」列（按箱×元/箱，单位对得上），
                           悬停里再估一次纯属另造口径 ⇒ 直接删，不做单位换算补一个"差不多"的数。
                           ⚠️ `tip-wrap`（虚线下划线 + help 光标）改成**只在真有悬停内容时**才挂 ——
                           否则格子上挂着"可悬停"的暗示、悬停却什么都不出。
                           v903（用户 2026-11-15「网格里的悬浮弹窗样式好像不一样」）：v896 的
                           「原报→加减单→定稿」原先走原生 `title`（与相邻的加减单格是两套外观），
                           现已改走**同一个浮层**，判据 = `qtyAllocTipLines().length`。 -->
                      <span class="qty-num"
                            :class="[qtyAllocCls(it.r, col.key), qtyAllocTipLines(it.r, col.key).length ? 'tip-wrap' : '']"
                            :style="heatOf(it.r, col.key).style"
                            @mouseenter="openPtTipLines($event, qtyAllocTipLines(it.r, col.key))"
                            @mouseleave="closePtTip">{{ qtyCellShown(it.r, col.key) }}</span>
                    </template>
                    <template v-else-if="col.key === 'qty'">{{ fmt(it.r.total) }}</template>
                    <template v-else-if="col.key === 'boxes'"><span :class="{ 'miss-price': boxMissing(it.r) }">{{ boxText(it.r) }}</span></template>
                    <template v-else-if="col.key === 'extra'">
                      <!-- v277（需求 4/6）：有商品目标时，加单量右上角带一个角标 ——
                           未分配显示「缺30」（= 各业务员差额合计），已按占比分配后显示「加6 / 减12」。
                           悬停整格看完整算路（差额怎么算、分到谁、定稿多少）。
                           v898：分摊结果与格子里这个数**相等**时不出角标（纯重复，见 ptExtraMark），
                           只留悬停 —— 此时 `text` 为空，按它再判一次，免得渲染一个空的 `<b>`。 -->
                      <!-- v901（用户 2026-11-15）：「悬停弹窗被表头截断」——
                           算路说明原来是一个 `position:absolute;bottom:100%` 的 `.tip`，长在 td 里。
                           它在**第一行就顶到滚动容器上沿**，被 `.cross-viewport{overflow:auto}` 与
                           `.cross-card{overflow:hidden}` 直接裁掉；与 sticky 表头重叠时还会被压在
                           表头底下（thead th 自成层叠上下文）。
                           ⇒ 改为**Teleport 到 body 的 fixed 浮层**（`openPtTip` / `placePtTip`），
                             定位由 JS 按锚点矩形算，上方不够就翻到下方、左右夹进视口。
                             页面里所有"要跨出表格"的浮层都是这个路子（右键菜单 / 工具条弹层）。 -->
                      <!-- v924：`tip-wrap` 也必须是**条件**的 —— 它带来 `cursor:help`
                           （macOS 上就是一个带问号的光标 = 用户看到的那个「❓」）与虚线下划线。
                           值 0 挂它 ⇒ 鼠标一进去就冒 ❓、点又没内容。判据与 `openPtTip`
                           的入口早退同源（`ptTipable`），不会出现半截状态。
                           `pt-xm` 本身不能去掉：`.pt-xm .extra-num.neg-num` 等配色靠它。 -->
                      <span class="pt-xm" :class="[ptTipable(it.r) ? 'tip-wrap' : '', ptExtraMark(it.r, true) ? ('has-' + ptExtraMark(it.r, true).kind) : '']"
                            @mouseenter="openPtTip(it.r, $event)" @mouseleave="closePtTip">
                        <!-- v895：显示**小单位**且含系统预填（`extraShowSmall` 唯一口径）。
                             旧版读 `rowExtraQty`（库里存的箱、且预填不落库）⇒ 只读态这一列
                             整片 0，而「最终下单」已经向下取整了 —— 用户看到的是"零头凭空消失"。
                             预填态走 `extra-auto`（斜体、去红框），与编辑态同一套语义。 -->
                        <!-- v903：这里的原生 `title`（"系统预填：按整箱取整后少订/多订的零头…"）
                             已删 —— 内容并进 `ptExtraTip` 的开头（`_auto` 分支），
                             悬停由外层 `.pt-xm` 的浮层统一说。否则同一格又出两个框。 -->
                        <span class="extra-num"
                              :class="{ 'extra-auto': extraIsAuto(it.r) && !rowHasAlloc(it.r), 'neg-num': extraShowSmall(it.r) < 0 }">{{ fmt(extraShowSmall(it.r)) }}</span>
                        <b v-if="ptExtraMark(it.r, true) && ptExtraMark(it.r, true).text" class="pt-xm-b">{{ ptExtraMark(it.r, true).text }}</b>
                      </span>
                    </template>
                    <template v-else-if="col.key === 'final'"><b :class="{ 'final-neg': rowFinalQty(it.r) < 0 }" @mouseenter="openPtTipLines($event, finalNegTipLines(it.r))" @mouseleave="closePtTip">{{ fmt(rowFinalQty(it.r)) }}</b></template>
                    <!-- v662：只读表原来直接渲染 `it.r.ai`（= 预报引擎的「未来 7 天需求预测」，
                         不减库存、只对 件/瓶/袋/个 生效 ⇒ 用户的桶/杯/组全恒空）。
                         现在与弹窗/编辑网格同源，读审核回填的 `suggest`（按件）。 -->
                    <template v-else-if="col.key === 'ai'">
                      <span v-if="it.r.suggestAudited" :title="'建议 ' + it.r.suggest + (it.r.suggestBigUnit || '件') + '（' + it.r.suggestQty + (it.r.suggestUnit || '') + '）' + (it.r.leadGap > 0 ? '；到货前约缺 ' + it.r.leadGap + (it.r.suggestUnit || '') : '')">{{ fmt(it.r.suggest) }}</span>
                      <span v-else class="muted">—</span>
                    </template>
                    <template v-else-if="col.key === 'price'"><span :class="{ 'miss-price': pricePerCase(it.r) == null }">{{ pricePerCase(it.r) != null ? pricePerCase(it.r).toFixed(2) + ' /箱' : (factoryPrice(it.r) <= 0 ? '缺价' : '缺规格') }}</span></template>
                    <template v-else-if="col.key === 'amount'"><span :class="{ 'miss-price': pricePerCase(it.r) == null }">{{ amountValue(it.r) != null ? fmt(amountValue(it.r)) : (factoryPrice(it.r) <= 0 ? '缺价' : '缺规格') }}</span></template>
                  </td>
                </tr>
                <tr v-else-if="it.kind === 'detail'" class="det-row" role="row">
                  <td :colspan="colOrderList.length">
                    <div class="det-grid">
                      <div class="det-row2"><span>品类</span><b>{{ it.r.category || '—' }}</b></div>
                      <div class="det-row2"><span>品牌</span><b>{{ it.r.brand || '—' }}</b></div>
                      <div class="det-row2"><span>建议(件)</span><b v-if="it.r.suggestAudited">{{ fmt(it.r.suggest) }}{{ it.r.suggestBigUnit || '件' }}<i v-if="it.r.leadGap > 0" class="det-i">到货前缺 {{ it.r.leadGap }}{{ it.r.suggestUnit }}</i></b><span v-else>—</span></div>
                      <div class="det-row2"><span>备注</span><b>{{ rowNote(it.r) || '—' }}</b></div>
                      <div class="det-row2"><span>风险</span><b :class="riskCls(it.r)">{{ riskText(it.r) }}</b></div>
                      <div class="det-row2 det-units-row"><span>各单元</span>
                        <span class="det-units">
                          <!-- v900：这里原来也印 `¥ = 该单元数量 × displayPrice(r)` —— 与报单数字那个
                               悬停弹窗是**同一个错**（小单位 × 元/箱）。删掉而非"除一下装箱数"：
                               单价在一行里是**常数**（元/箱），所以每个单元的金额只是数量 × 常数，
                               除了一串噪音之外不携带任何信息；真正的钱在「下单金额(进价)」列。 -->
                          <span v-for="u in cross.units" :key="u.name" v-show="!unitHidden(u)" class="det-unit">{{ u.name }}: {{ it.r.qtyByUnit[u.name] || 0 }}{{ it.r.unit }}</span>
                          <span v-if="!cross.units.length" class="muted">无报单单元</span>
                        </span>
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
              <tr class="vs-spacer" :style="{ height: vsWindow.bottom + 'px' }"><td :colspan="colOrderList.length"></td></tr>
            </tbody>
            </table>
          <!-- ⚠️ v917：合计条从 `.cross-viewport` **外面**搬进来了（用户 2026-11-15：
               「左右滚动条现在在合计行上方，把合计行和表体分开了」）。
               物理原因：横向滚动条永远属于滚动容器、贴在它的**底边**（border-box 底部，
               在 padding box 之外）。只要合计条在容器之外，它必然落在滚动条**下面** ⇒
               滚动条就成了表体与合计条之间的一条 18px 隔离带。
               搬进容器 + `sticky bottom:0` 之后，顺序变成「表体 → 合计条 → 滚动条」，
               滚动条落在合计条下方（见 .col-total-bar 的样式注释）。
               ⚠️ 搬进来后**不再需要 `--foot-sl` 位移跟随**：合计条现在和表体在同一张滚动
                  画布上，横滚自然对齐（实测滚到 700 / 最右，列位误差 0px）。 -->
          <div class="col-total-bar">
            <div class="col-total-vp">
          <table class="tbl cross-tbl" :style="viewTableStyle">
            <colgroup>
              <col v-for="col in colOrderList" :key="'cfg' + col.key" :style="col.hidden ? { display: 'none', width: '0px' } : { width: colW(col.key) + 'px' }"></col>
            </colgroup>
            <tbody>
              <tr class="col-total">
                <td v-for="col in colOrderList" :key="'f' + col.key" v-show="!col.hidden" :class="['td', colCls(col), { frozen: isFrozen(col) }]" :style="col.fixed ? 'left:' + frozenLeftOf(col.key) : (isFrozen(col) ? 'left:' + frozenRight() : '')">
                  <template v-if="col.key === 'seq'"><button type="button" class="caliber-q" :aria-expanded="amtNoteOpen" aria-label="口径说明（合计/单价换算口径）" @mouseenter="amtNoteEnter" @mouseleave="amtNoteLeave" @focus="amtNoteEnter" @blur="amtNoteLeave" @click="amtNoteEnter"><Icon name="help-circle" :size="14"/></button></template>
                  <template v-else-if="col.key === 'name'">合计</template>
                  <template v-else-if="col.type === 'qty'">{{ footUnitOf(col.key) || '' }}</template>
                  <template v-else-if="col.key === 'qty'">{{ fmt(footNum('qty')) }}</template>
                  <template v-else-if="col.key === 'boxes'">{{ fmtBox(footNum('boxes')) }}<span v-if="footMissing.length" class="box-miss">（缺规格 {{ footMissing.length }} 行未计入）</span></template>
                  <template v-else-if="col.key === 'extra'">{{ fmt(footTotals.extra) }}</template>
                  <template v-else-if="col.key === 'final'">{{ fmt(footTotals.final) }}</template>
                  <template v-else-if="col.key === 'amount'">{{ fmt(footNum('amount')) }}</template>
                  <template v-else>—</template>
                </td>
              </tr>
            </tbody>
          </table>
            </div>
            <div v-if="amtNoteOpen" class="caliber-pop" @mouseenter="amtNoteEnter" @mouseleave="amtNoteLeave"><div class="caliber-pop-hd">口径说明（合计/单价换算口径）</div>报单金额 = 最终下单数量（箱）× 单价（进价/箱）。<b>单价(进价/箱) = 商品档案的进价</b>（档案里的进价<b>本身就是「元/箱」</b>，不再乘任何换算）；档案进价为空时取该商品的历史进价。<b>每箱数（= 每箱有几个报单单位）</b>取商品档案的单位换算，档案里没填每箱数时，按商品规格自动换算。合计(箱) = <b>逐行</b>「报单数量 ÷ 每箱数」，<b>可为小数</b>（如报 3 瓶 ÷ 24 瓶/箱 = 0.125 箱）；最终下单(箱) = <b>合计(箱) 按整箱取整</b>（厂商不拆零发货，默认<b>向下</b>，可在「改单」工具栏切为本期向上）；<b>加减单(小单位)</b> = 取整后箱数 × 每箱数 − 报单数量 —— 即"少订/多订的那点零头"，正数=加、负数=减。</div>
          </div>
          </div>
          <!-- v584：底部汇总条从 `.cross-card` 移进 `.grid-area` 内 ——
               全屏层是 `position:fixed;inset:0`，之前它作为 grid-area 的**兄弟**被整层遮住
               ⇒ 全屏下看不到「下单金额」，用户必须退出全屏才能核对金额。
               放进 grid-area 后参与 flex 流，全屏/非全屏同一份 DOM、同一处文案（不复制）。 -->
          <div v-if="cross.rows.length" class="pin">
            <!-- v189：原写「总订量 X 件」——X 是 Σ各报单单元数量（小单位，可能是盒/袋/包），
                 「件」不对；且同屏没有箱口径，用户无法自证「合计(箱)=合计(小单位)÷规格」。
                 两个数并列显示，规则错了一眼可见。 -->
            <span class="big">合计(小单位) <b>{{ fmt(footNum('qty')) }}</b> · 合计(箱) <b>{{ fmtBox(footNum('boxes')) }}</b><span v-if="footMissing.length" class="box-miss">（缺规格 {{ footMissing.length }} 行未计入）</span></span>
            <span class="mini">下单金额 <b>¥{{ fmt(footNum('amount')) }}</b></span>
            <!-- v666：筛选生效时这里的三个数**只算筛出来的行**（Excel SUBTOTAL 语义，用户拍板）。
                 🔴 必须自证口径：只说「合计」会被当成整期的数 ⇒ 前面标「筛选后」，后面给全期对照。 -->
            <span v-if="cfOn" class="mini pin-filtered"
                  :title="'上面的合计只统计筛出来的行。当前筛选来源：' + (rowFilterSources || '—') + '（点右侧「清除」恢复全期）'">
              筛选后 <b>{{ footTotals.rows }}</b> / 共 {{ footTotals.total }} 行<span v-if="rowFilterShort" class="pin-src"> · {{ rowFilterShort }}</span><button class="pin-clr" title="清掉品牌 / 到货周期 / 分厂 / 列筛选 / 搜索，恢复全期" @click="clearEveryRowFilter">清除</button>
            </span>
            <span v-if="cfOn" class="mini pin-all" title="不带筛选时这一期的合计">全期：合计 {{ fmt(cross.grand.qty) }} · ¥{{ fmt(cross.grand.amount) }}</span>
            <span v-if="!cfOn" class="mini">{{ cross.grand.sku }} 个商品 · {{ cross.reportedUnits }} 个报单单元</span>
            <!-- v621：从表格工具行挪来的计数（见 .grid-ctl-row 里那条注释）。放这里是因为
                 它和左边这三个数是一回事 —— 都是"这张表里有多少行"。动作不变：点它 = 显示全部商品。 -->
            <span v-if="!showAllProducts && hiddenByRowBase" class="pin-more"
                  role="button" tabindex="0"
                  :title="'另有 ' + hiddenByRowBase + ' 个在售商品未显示（点这里显示全部商品）'"
                  :aria-label="'另有 ' + hiddenByRowBase + ' 个在售商品未显示，点击显示全部商品'"
                  @click="showAllProducts = true"
                  @keydown.enter.prevent="showAllProducts = true"
                  @keydown.space.prevent="showAllProducts = true"
            >另有 {{ hiddenByRowBase }} 个在售商品未显示</span>
            <!-- v585：冲刺胶囊 —— 全屏也常显（本行已在 .grid-area 内，见 v584）。
                 数字来自看板卡回传的同一份 computed；悬停展开完整看板（向上浮出，不挡表格底部）。
                 非全屏同样显示：两档同一份 DOM，玩家不必记住"这个信息只有全屏才有"。 -->
            <SprintChip
              class="pin-sprint"
              :period="cross.period"
              :rows="cross.rows"
              :edit-mode="editMode"
              :prod-meta="prodMeta"
            />
          </div>
        </div>

        <!-- 编辑模式：Excel 式可编辑矩阵（选中/方向键/右键行列菜单/填充柄 + 列配置 + 复制） -->
        <div v-else class="grid-area" :class="{ 'is-fs': gridFullscreen }">
          <div class="grid-ctl-row">
            <div class="tb-filters">
            <!-- v1023：与查看态**同构**的一级入口（两态各一份 DOM 是本页既有结构，
                 判定与动作完全同源：同一个 toggleShelf / 同一个面板 / 同一个接口）。
                 ⚠️ 改单态这一行本来就更挤（「批量操作」常驻），多这一颗会折行 —— 已接受，
                    理由与查看态那条注释相同（新人找得到入口 > 省 40px 高度）。
                 🔴 改单态点它同样走独立接口、**不借道保存**：成功后先 saveDraftNow() 再重载，
                    草稿不丢（见 shelfApply 的注释）。 -->
            <button class="btn btn-sm btn-ghost" :class="{ on: shelfOpen }"
                    :disabled="shelfPermBlocked"
                    :title="shelfPermBlocked
                      ? '当前角色没有「预报订货管理 · 新增」权限，改不了小程序上架清单。'
                      : '小程序上架 / 撤下：左栏是门店现在能搜到能报的商品，右栏是搜不到的。改了立即生效，不用先保存报单。'"
                    @click="toggleShelf">小程序上架<span v-if="shelfUnlistedCount" class="btn-badge" title="还有多少个在售商品没上架到本期">{{ shelfUnlistedCount }}</span></button>
            <!-- v928（2026-11-16）：这个开关现在**同时管两件事** —— 筛行（原有）+ 收起
                 「在这批可见行里一个数都没报」的客户列（新增，用户要求与「仅员工报单」的
                 隐藏逻辑对齐）。悬停说明给出当前实际收起了多少列，避免用户以为列被删了。 -->
            <label class="tb-toggle" :title="hideZeroReport
                     ? (hiddenUnitCount
                        ? `只显示有报单的商品行；已连同 ${hiddenUnitCount} 个在这批行里没有报单的客户列一起收起。取消勾选即可全部恢复。`
                        : '只显示有报单的商品行；取消勾选即可恢复。')
                     : '只显示有报单的商品行，并把在这批行里没有任何报单的客户列一起收起。先按品牌筛选再勾选，效果最准。'"><input type="checkbox" v-model="hideZeroReport"> 仅显示有报单</label>
            <!-- v2026-1112：「仅员工报单」—— 勾上后隐藏分销商（外部客户）列（整列 display:none，不占位）；默认不勾 = 显示全部。
                 v913 文案「仅内部员工报单」→「仅员工报单」：语义不变（员工 = 内部员工，对面就是分销商/外部客户），
                 少 2 字省 26px —— 1600 下「复制报单」能否并上第一行，就差这几十像素。 -->
            <label class="tb-toggle"><input type="checkbox" v-model="internalOnly"> 仅员工报单</label>
            <!-- v602：徽标只留文字（原 v209 的 badge-slim 全屏收图标形态已废 —— 图标删了，再收就是空框）。
                 文案常显；行宽不足时由 .grid-ctl-row 的 flex-wrap 自然折行，不裁切。 -->
            <span v-if="hideZeroReport" class="confirm-badge filter filter-act"
                  role="button" tabindex="0"
                  :title="hiddenUnitCount ? `已隐藏零报单，并连同 ${hiddenUnitCount} 个没有报单的客户列一起收起（点这里全部恢复）` : '已隐藏零报单（点这里恢复显示）'"
                  :aria-label="hiddenUnitCount ? `已隐藏零报单，并连同 ${hiddenUnitCount} 个没有报单的客户列一起收起，点击全部恢复` : '已隐藏零报单，点击恢复显示'"
                  @click="hideZeroReport = false"
                  @keydown.enter.prevent="hideZeroReport = false"
                  @keydown.space.prevent="hideZeroReport = false"
            >已隐藏 <ForecastAgg kind="zeroReportCount"/> 个零报单</span>
            <!-- v179 行底范围：默认只列「本批导入 + 有报单」，勾上回到全量在售商品档案 -->
            <label class="tb-toggle"><input type="checkbox" v-model="showAllProducts"> 显示全部商品</label>
            <!-- v615：「上架 / 撤下」从「按筛选整批」改成「按勾选的行」——用户提的设计。
                 为什么换：v613/v614 的主语是「当前筛选出的全部行」，撤某个品牌会连带撤掉
                 原本清单里同品牌的商品，且无法「只挑这几个」。复选框把主语还给用户。
                 v618：**常驻**（原 v-if="selCount" 撤掉，用户明确要求）。
                   代价是这一行（.grid-ctl-row）更紧、窄屏会折行 —— 用户已知并接受；
                   换来的是「批量操作」不用先勾才知道有这个动作（找不到入口 ≠ 不需要）。
                   未选中时面板照样能打开，里面写明"先勾选"，不靠隐藏来教学。
                 v618：第三项「批量设置到货周期」—— v617 曾是周期面板里的「按品牌」入口，
                   被用户否掉（同一品牌周期也可能不一样）⇒ 主语改为勾选的行，并入本面板。
                 用 .tb-pop + positionTbPop()，与品牌/复制共用同一套定位与互斥。 -->
            <div class="tb-pop">
              <button ref="batchBtn" class="btn btn-sm btn-ghost" :class="{ on: batchMenuOpen }" :disabled="savingEdit"
                      @click="toggleBatchMenu">批量操作<span v-if="selCount" class="btn-badge">{{ selCount }}</span> <Icon name="chevron-down"/></button>
              <Teleport to="body">
                <div v-if="batchMenuOpen" class="tb-pop-panel batch-pop" :style="popStyle" @click.stop>
                  <div class="bp-head">
                    <span v-if="selCount">已选 {{ selCount }} 个商品</span>
                    <span v-else>未勾选商品</span>
                    <button v-if="selCount" class="link-btn" @click="clearRowSel">清空选择</button>
                  </div>
                  <p v-if="!selCount" class="bp-tip">
                    先在序号列勾选商品：可先用<b>品牌 / 到货周期 / 搜索</b>缩小范围，再点序号列表头的复选框全选当前可见。
                  </p>
                  <p v-else-if="selHiddenCount" class="bp-tip warn">
                    其中 {{ selHiddenCount }} 个被当前筛选隐藏（勾选不会因筛选变化而丢失，下面的动作仍会对它们生效）。
                  </p>
                  <button class="batch-item" :disabled="!batchAddCandidates.length || savingEdit" @click="batchAddToList">
                    <Icon name="plus"/><span class="bi-t">批量上架到本期清单</span><b>{{ batchAddCandidates.length }}</b>
                  </button>
                  <button class="batch-item danger" :disabled="!batchDelCandidates.length || savingEdit" @click="batchRemoveFromList">
                    <Icon name="minus"/><span class="bi-t">批量从本期清单撤下</span><b>{{ batchDelCandidates.length }}</b>
                  </button>
                  <button class="batch-item" :disabled="!rowCycRows.length || savingEdit" @click="openRowCyc">
                    <Icon name="clock"/><span class="bi-t">批量设置到货周期</span><b>{{ rowCycRows.length }}</b>
                  </button>
                  <!-- v673：与「批量设置到货周期」并列 —— 两者都是改商品档案、都不产生报单数量，
                       但一个是「下单后几天到」、一个是「哪天该下单」，用户要成对配。 -->
                  <button class="batch-item" :disabled="!rowCycRows.length || savingEdit" @click="openRowOrd">
                    <Icon name="calendar"/><span class="bi-t">批量设置下单日</span><b>{{ rowCycRows.length }}</b>
                  </button>
                  <p v-if="batchDelBlocked" class="bp-tip">
                    另有 {{ batchDelBlocked }} 个已选商品本期已有人报单（有数量），不会被撤下 —— 撤了下次保存会被自动加回。
                  </p>
                  <!-- 两条口径说明只在**有勾选**时出：什么都没选时先解释"上架是什么"属于过早解释，
                       会把面板撑长成一篇说明书（用户此刻要的是"怎么开始"）。 -->
                  <template v-if="selCount">
                    <p class="bp-tip">
                      上架 = 门店在小程序能搜到并报；撤下 = 搜不到（两者都不改商品档案）。
                    </p>
                    <p class="bp-tip">
                      设置到货周期 = 改<b>商品档案</b>（全期生效、不产生报单数量），与本期清单无关。
                    </p>
                    <p class="bp-tip">
                      设置下单日 = 告诉系统<b>这个品哪天该下单</b>（每天 / 隔天·单号组 / 隔天·双号组 / 每周几 / 每月几号），
                      配好后点上方<b>「今日下单」</b>一键筛出今天要下的品，再复制报单。
                    </p>
                  </template>
                </div>
              </Teleport>
            </div>
            <!-- v914：改单态的「显示空列」已撤 —— 它本来就是个假旋钮：编辑网格的列由
                 `editColKeys`（只读 `visibleCols`）决定，从不读空列收起集合 ⇒ 勾不勾都无变化。 -->
            <!-- v621：**窄屏专用落点**。≥1462 时这条角标在表格合计行（.pin / .edit-summary），
                 本行那份由 CSS 隐藏 —— 因为本行在 1600 已用到 95%，它这 180px 就是把
                 「复制报单」顶到第二行的那一刀；而 ≤1461 本行反正要折行，合计行那边也没有余量
                 （1440 下合计行剩不到 130px，塞 180 会把它挤成两行 —— 更亏）。
                 判据与动作与合计行那份**完全相同**（同一个 showAllProducts）。
                 用媒体查询而不是 v-if：模板里拿不到视口宽度，为这一个角标引 resize 监听不值得。 -->
            <span v-if="!showAllProducts && hiddenByRowBase" class="confirm-badge filter filter-act row-more"
                  role="button" tabindex="0"
                  :title="'另有 ' + hiddenByRowBase + ' 个在售商品未显示（点这里显示全部商品）'"
                  :aria-label="'另有 ' + hiddenByRowBase + ' 个在售商品未显示，点击显示全部商品'"
                  @click="showAllProducts = true"
                  @keydown.enter.prevent="showAllProducts = true"
                  @keydown.space.prevent="showAllProducts = true"
            >另有 {{ hiddenByRowBase }} 个在售商品未显示</span>
            <!-- v570：全屏也完整显示文案（原 v209 收成纯图标 ⇒ 用户反馈全屏下只看到漏斗、信息缺失）。
                 文案常显；行宽不足时由 .grid-ctl-row 的 flex-wrap 自然折行，不裁切。
                 v621（上一条角标的落点）：≥1462 时在表格合计行、本行那份由 CSS 隐藏；≤1461 时留在本行。 -->
            <div class="tb-pop">
              <button ref="brandBtn" class="btn btn-sm btn-ghost" :class="{on:brandPopOpen}" @click="toggleBrandPop" title="按品牌（供货方）筛选报单，可多选">品牌<span v-if="brandSel.length" class="btn-badge">{{ brandSel.length }}</span> <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="brandPopOpen" class="tb-pop-panel brand-pop" :style="popStyle" @click.stop>
                <div class="bp-head"><span>按品牌（供货方）筛选报单</span><div class="bp-acts"><label class="bp-selall" :class="{ 'is-off': !brandCandidates.length }"><SelectAllCheckbox :checked="brandAllOn" :indeterminate="brandSomeOn" :disabled="!brandCandidates.length" :count="brandCandidates.length" unit="个品牌" title="全选/取消全选当前列出的品牌（不勾 = 不过滤，显示全部品牌）" @toggle="toggleBrandAll" /><span>{{ brandAllOn ? '取消全选' : '全选' }}</span></label><button class="link-btn" @click="brandSel = []">清空</button></div></div>
                <div class="bp-list">
                  <label v-for="b in brandCandidates" :key="b" class="bp-item"><input type="checkbox" :value="b" v-model="brandSel"> {{ b }}</label>
                  <p v-if="!brandCandidates.length" class="bp-empty">当前汇总表无品牌数据</p>
                </div>
                <p class="bp-tip">只勾选要报单的品牌：表格将只显示这些品牌，复制厂家编码/数量也只针对它们（与到货周期、搜索等筛选叠加生效）。</p>
              </div>
              </Teleport>
            </div>
            <!-- v956：到货周期独立筛选按钮 —— 与查看态同构、同一份 cycleSel 状态与 rowFilterPass 判据。
                 两态各一份 DOM 是既有结构（本页工具栏本来就是查看/改单两套），
                 答案不可能不同：筛选判定只在 rowFilterPass 一处。 -->
            <div class="tb-pop">
              <button ref="cycleBtn" class="btn btn-sm btn-ghost" :class="{ on: cycleSel !== 'all' }" :title="cycleToggleTitle" @click="toggleCyclePop">到货周期{{ cycleSel === 'all' ? '' : '：' + cycleSelText }} <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="cyclePopOpen" class="tb-pop-panel brand-pop" :style="popStyle" @click.stop>
                <div class="bp-head"><span>按下货周期筛选 · 分开下单</span><button class="link-btn" @click="chooseCycle('all')">全部</button></div>
                <div class="bp-list">
                  <label class="bp-item"><input type="radio" name="cyclePick" :checked="cycleSel === 'all'" @change="chooseCycle('all')"> 全部周期 <span class="bp-n">{{ (cross.rows || []).length }}</span></label>
                  <label v-for="d in cycleCandidates" :key="d" class="bp-item"><input type="radio" name="cyclePick" :checked="cycleSel === d" @change="chooseCycle(d)"> {{ arrivalCycleText(d) }} <span class="bp-n">{{ cycleCountMap[d] || 0 }}</span></label>
                  <label v-if="cycleUnsetCount" class="bp-item"><input type="radio" name="cyclePick" :checked="cycleSel === 0" @change="chooseCycle(0)"> 未设置 <span class="bp-n">{{ cycleUnsetCount }}</span></label>
                </div>
                <p v-if="cycleSel !== 'all' && cycleSel !== 0 && cycleUnsetCount" class="bp-tip warn">另有 {{ cycleUnsetCount }} 个未设周期的品被排除（它们不属于任何 +N 档）。</p>
                <p class="bp-tip">与「今日下单」叠加：今天该下 × 该档到货，复制报单也只复制这批。</p>
              </div>
              </Teleport>
            </div>
            <!-- v1020：分厂独立筛选按钮 —— 与查看态同构、同一份 factorySel 状态与 rowFilterPass 判据。 -->
            <div class="tb-pop">
              <button ref="factoryBtn" class="btn btn-sm btn-ghost" :class="{ on: factorySel !== 'all' }" :title="factoryToggleTitle" @click="toggleFactoryPop">分厂{{ factorySel === 'all' ? '' : '：' + factorySelText }} <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="factoryPopOpen" class="tb-pop-panel brand-pop" :style="popStyle" @click.stop>
                <div class="bp-head"><span>按发货工厂筛选 · 分开下单</span><button class="link-btn" @click="chooseFactory('all')">全部</button></div>
                <div class="bp-list">
                  <label class="bp-item"><input type="radio" name="factoryPick" :checked="factorySel === 'all'" @change="chooseFactory('all')"> 全部分厂 <span class="bp-n">{{ (cross.rows || []).length }}</span></label>
                  <label v-for="f in factoryCandidates" :key="f" class="bp-item"><input type="radio" name="factoryPick" :checked="factorySel === f" @change="chooseFactory(f)"> {{ f }} <span class="bp-n">{{ factoryCountMap[f] || 0 }}</span></label>
                  <label v-if="factoryUnsetCount" class="bp-item"><input type="radio" name="factoryPick" :checked="factorySel === UNSET_FACTORY" @change="chooseFactory(UNSET_FACTORY)"> 未设分厂 <span class="bp-n">{{ factoryUnsetCount }}</span></label>
                </div>
                <p v-if="factorySel !== 'all' && factorySel !== UNSET_FACTORY && factoryUnsetCount" class="bp-tip warn">另有 {{ factoryUnsetCount }} 个未填分厂的品被排除。</p>
                <p v-if="!factoryCandidates.length" class="bp-empty">商品档案里还没录分厂（在商品档案 → 基本信息 → 分厂填）。</p>
                <p class="bp-tip">同一品牌由不同工厂发货时，按厂分开筛、分开复制下单。与今日下单 / 到货周期叠加生效。</p>
              </div>
              </Teleport>
            </div>
            <!-- v673：改单态同样给「今日下单」（与查看态同构、同判据）。
                 两态各一份是既有结构（本页工具栏本来就是查看/改单两套 DOM），
                 判定走同一个 rowFilterPass ⇒ 不存在「两态答案不同」。 -->
            <button class="btn btn-sm btn-ghost" :class="{ on: todayOnly }" :title="todayToggleTitle" @click="toggleTodayOnly">今日下单</button>
            <!-- v895：整期取整方式（向下 = 零头不订 / 向上 = 零头按一箱订）。查看态与改单态
                 **各放一个**（同一个 RoundDirSeg 组件）：切完立刻能看到「最终下单」列跟着变，
                 不必先退出改单再回来核对。
                 v918：外层 `.tb-pop` 只为拿 `--z-page-trigger` 1101（> 遮罩 1100）——
                 弹层开着时再点触发器能直接关掉，与品牌 / 复制报单一致。
                 🔴 v950（2026-11-17）：**只有这一颗可点**（查看态那颗传了 `disabled`）。
                 这里是唯一有意义的入口 —— 改单态草稿未落库，切一下能当场看到「最终下单 /
                 加减单」跟着变，改完不满意还能「取消」；查看态没有这层退路，只该如实显示当前口径。 -->
            <div class="tb-pop"><RoundDirSeg :dir="roundDir" :open="roundPopOpen" @toggle="toggleRoundPop"/></div>
            <!-- v170：「新增客户」入口 —— 承接从表头撤下的那一格（合计右侧，默认在视口外 2475px
                 且回车在碰过表格后静默失效）。与品牌筛选用完全同构的 .tb-pop + positionTbPop()，
                 零新增定位代码；面板内回车即可提交，弹层常显故不再有"看不见"的问题。 -->
            <div class="tb-pop">
              <button ref="addColBtn" class="btn btn-sm btn-ghost" :class="{on:addColPopOpen}" @click="toggleAddColPop" title="新增一个客户报单列（本期临时列，不改客户档案）">新增客户列 <Icon name="chevron-down"/></button>
              <Teleport to="body">
              <div v-if="addColPopOpen" class="tb-pop-panel addcol-pop" :style="popStyle" @click.stop>
                <div class="ac-head">新增客户列</div>
                <div class="ac-row">
                  <input ref="addColInput" v-model="addColName" class="ac-input" placeholder="客户名（如：永辉超市）" @keyup.enter="confirmAddCol">
                  <button class="btn btn-sm btn-primary" :disabled="!addColName.trim()" @click="confirmAddCol">添加</button>
                </div>
                <p class="ac-tip">历史报单出现过的客户已自动成列；此处只用于「当期新开、从未提报」的客户/门店。加完请点右上角「保存」。</p>
              </div>
              </Teleport>
            </div>
            <!-- v168：编辑态**刻意不提供**「复制报单」——
                 本态矩阵是**未定稿草稿**，rowFinalQty() 走「合计(箱) + 加单(箱)」口径；此时复制出去的
                 是"还没定稿的数"，很容易被当成最终报单直接粘进厂家系统下单 → 数错。
                 故复制入口**只在只读汇总表**提供（见上方 .grid-ctl-row）。
                 品牌筛选两态都留：它同时是**显示过滤**，改单时按品牌收窄视野仍有意义。 -->
            <!-- v209：**全屏专属**编辑控制组 —— 就是「改单」点击后出现的全部功能按钮 + 常驻保存状态。
                 与主工具栏 .tb-edit-group 那份**同源同文案**（同 :disabled / :title / @click）。
                 ⚠️ 两处必须同步改：任何一处增删按钮，另一处要跟上（本文件里品牌弹层、两态表格工具行
                    也是同样的「同构两处」写法，沿此惯例）。
                 只在全屏渲染的理由同「改单」入口：非全屏时主工具栏那行在手边，
                 而表格工具行没有多余宽度（实测非全屏 1440 塞入编辑组差 273px，必然折行）。 -->
            <template v-if="fsRowHosting">
              <span class="tb-sep"></span>
              <div class="tb-edit-group">
                <!-- Q12/Q30：编辑按钮带载入态与权限提示；Q25：校验按钮带待修正角标；Q27：失败后按钮变「重试保存」 -->
                <button class="btn btn-sm btn-ghost" @click="exitEdit">取消</button>
                <!-- v201：可用性与状态条**同源** —— 两者都只看 dirtySinceSave（＝有改动才可回退） -->
                <button class="btn btn-sm btn-ghost" :disabled="!dirtySinceSave" title="放弃自上次保存以来的改动，回到起点（上次保存时的内容；本次若从未保存过，则是刚进入编辑时的内容）" @click="undoToLastSaved">回退</button>
                <button class="btn btn-sm btn-ghost" title="全表录入查错：列出类型/必填/上限/条码重复等错误（可点击跳转）" @click="openErrList">
                  查错<span v-if="errCount" class="btn-badge err">{{ errCount > 99 ? '99+' : errCount }}</span>
                </button>
                <button class="btn btn-sm btn-ghost" title="在网格末尾新增一行商品（补录商品）" @click="addRow">补录商品</button>
                <button class="btn btn-sm btn-primary" :class="{ 'btn-retry': !!saveFailed }" :disabled="saveDisabled"
                :title="saveGateHint || (periodLocked ? lockHint : (closedEditMode ? '本期次已关闭 · 你以管理者身份改单，保存后会在通知中心留痕' : (noOpenPeriod ? saveBlockedReason : '保存本期报单矩阵')))" @click="saveEdits">{{ savingEdit ? '保存中…' : (saveFailed ? '重试保存' : '保存') }}</button>
                <!-- v201/v208：常驻保存状态。三态 see saveState；保存成功后已改为退出编辑态，
                     故本态是「正在编辑、准备再改一轮」的人的常驻答案。 -->
                <span class="save-state" :class="saveState.cls"
                      :title="saveState.cls === 'dirty' ? '改动还没提交：点右侧「保存」才会生效'
                             : (saveState.cls === 'saved' ? '内容已保存；继续改动需再次点「保存」'
                                : '本次进入编辑后还没有任何改动')">
                  <i class="ss-dot"></i>{{ saveState.text }}
                </span>
              </div>
            </template>
            </div><!-- /tb-filters -->
            <!-- v631：行尾视图组与查看态同构（两处必须同步改，本文件沿此惯例）——
                 缩放紧挨全屏，贴行尾靠右。编辑态这一行本来就挤（v618 起「批量操作」常驻），
                 但去掉「缩放」二字 + 全屏按钮从浮空改入流（原占 padding-right 46px）后净变化
                 约 −12px，不会因此多折一行；实测见 v631 验收。 -->
            <div class="grid-tail">
              <GridZoomCtl v-model="gridZoom" :compact="gridFullscreen"/>
              <button class="grid-fs-btn" :title="gridFullscreen ? '退出全屏（Esc）' : '全屏查看表格（Esc 退出）'" @click="toggleGridFullscreen" aria-label="表体全屏切换">
                <Icon name="fullscreen" size="16"/>
              </button>
            </div>
          </div>
          <!-- v608：品牌筛选不再另起一条胶囊 —— 工具栏「品牌」按钮自带已选数量角标，
               面板内已有「全选 / 清空」⇒ 清除途径不缺。此筛选条只服务**列筛选**。
               v666：列筛选可多列并存 ⇒ 每列一枚胶囊（单独 × 掉）+ 末尾「清除全部筛选」。 -->
          <div class="filter-row" v-if="cfCount()">
            <span v-for="(f, fk) in colFilters" :key="fk" class="filter-chip"
                  :title="'按「' + colLabel(f.key, f.type, -1) + '」筛选：' + cfText(f)">
              筛选「{{ colLabel(f.key, f.type, -1) }}」{{ cfText(f) }}
              <button class="chip-x" @click="cfDrop(f.key, f.type)" aria-label="清除该列筛选"><Icon name="close"/></button>
            </span>
            <button v-if="cfCount() > 1" class="btn btn-xs btn-ghost" @click="clearAllColFilters">清除全部筛选</button>
          </div>
          <!-- v881：改单态列设置 —— 与查看态那份骨架逐字一致（v676 契约），
               只少「分组」下拉（改单表格不支持分组）；两处勾选的是同一份草稿 / colVis。 -->
          <!-- 🔴 v882：与查看态那份结构逐字一致（v676 契约），Teleport 同样不能漏。 -->
          <Teleport to="body">
          <div v-if="showColMenu" class="col-set-overlay" @click="cancelColSettings"></div>
          <div v-if="showColMenu" ref="colMenuEl" class="col-set-modal" @click.stop>
            <div class="col-set-hd">
              <span class="col-set-title">列设置</span>
              <button class="col-set-x" @click="cancelColSettings" title="关闭"><Icon name="close"/></button>
            </div>
            <div class="col-set-bd">
              <table class="col-set-tbl">
                <thead>
                  <tr>
                    <th class="cs-c-chk"><input type="checkbox" :checked="colDraftAllOn" :indeterminate.prop="colDraftSomeOn && !colDraftAllOn" aria-label="全选或全不选" @change="onDraftCheckAll"></th>
                    <th class="cs-c-seq">排序</th>
                    <th>列名称</th>
                    <th class="cs-c-frz">冻结列 <span class="cs-q" title="同时只能冻结一列；关掉当前开关即取消冻结">?</span></th>
                    <th class="cs-c-drag">调整顺序</th>
                  </tr>
                </thead>
                <tbody>
                  <!-- v192：判定统一走 isLockedCol()，与查看态菜单 / toggleCol / quickHide 同源。 -->
                  <template v-for="(c, ci) in colOrder" :key="c.key">
                    <tr v-if="canSeeCol(c.key)"
                        :class="{ 'is-on': isLockedCol(c.key) || isDraftOn(c.key), 'is-core': isLockedCol(c.key) }"
                        :draggable="!isLockedCol(c.key)" @dragstart="onColDragStart(ci)" @dragover.prevent @drop="onColDrop(ci)">
                      <td class="cs-chk"><input type="checkbox" :checked="isLockedCol(c.key) || isDraftOn(c.key)" :disabled="isLockedCol(c.key)" :aria-label="c.label" @change="onDraftCheck(c.key, $event)"></td>
                      <td class="cs-seq">{{ ci + 1 }}</td>
                      <td class="cs-name">{{ c.label }}<span v-if="isLockedCol(c.key)" class="cs-tag">固定</span>
                        <button v-if="!isLockedCol(c.key) && c.deletable" class="col-menu-del" @click="deleteMasterCol(c.key)" title="删除该列"><Icon name="close"/></button>
                      </td>
                      <td><button class="cs-sw" :aria-checked="freezeOn(c.key)" :disabled="!freezeAvailable(c.key)"
                                  :title="freezeAvailable(c.key) ? (freezeOn(c.key) ? '取消冻结此列' : '冻结此列（同时只能冻结一列）') : '此列不支持单独冻结'"
                                  @click="toggleFreezeCol(c.key)"></button></td>
                      <td><span class="cs-drag" :class="{ 'is-off': isLockedCol(c.key) }" title="拖动整行调整列顺序">≡</span></td>
                    </tr>
                  </template>
                  <tr class="cs-grp"><td colspan="5">计算列（默认隐藏，勾选后显示）</td></tr>
                  <tr v-for="c in CALC_OPTIONAL_COLS" :key="c.key" :class="{ 'is-on': isDraftOn(c.key) }">
                    <td class="cs-chk"><input type="checkbox" :checked="isDraftOn(c.key)" :aria-label="c.label" @change="onDraftCheck(c.key, $event)"></td>
                    <td class="cs-seq">—</td>
                    <td class="cs-name">{{ c.label }}</td>
                    <td><button class="cs-sw" aria-checked="false" disabled title="计算列不支持冻结"></button></td>
                    <td><span class="cs-drag is-off">≡</span></td>
                  </tr>
                </tbody>
              </table>

              <div class="col-set-extra">
                <div class="cm-sec-t">高级设置（即时生效）</div>
                <div v-if="addableMasterCols.length" class="cs-blk">
                  <div class="cm-sec-t">添加主档列</div>
                  <div class="cm-btns">
                    <button v-for="c in addableMasterCols" :key="c.key" class="cm-btn" @click="addMasterCol(c.key)">{{ c.label }}</button>
                  </div>
                </div>
                <div class="cs-blk">
                  <div class="cm-sec-t">列方案</div>
                  <select class="cm-sel" v-model="schemeName" @change="applyScheme(schemeName)" aria-label="列方案">
                    <option value="">选择方案…</option>
                    <option v-for="s in schemes" :key="s.name" :value="s.name">{{ s.name }}</option>
                  </select>
                  <div v-if="canDo('data', 'update')" class="scheme-row">
                    <input class="scheme-name-ipt" v-model="schemeSaveName" placeholder="新方案名" @keyup.enter="saveScheme" aria-label="新方案名">
                    <button class="cm-btn" @click="saveScheme">保存当前</button>
                    <button class="cm-btn" :disabled="!schemeName" @click="delScheme(schemeName)" title="删除所选方案">删除</button>
                  </div>
                </div>
                <div class="cs-blk">
                  <button class="cm-btn" @click="resetColWidths" title="清除本地列宽记忆，恢复默认列宽">重置列宽</button>
                </div>
                <div class="col-set-note">拖拽顺序、冻结列、列方案与增删列即时生效；上方勾选显隐需点「保存」，点「关闭」或点面板外即可放弃。</div>
              </div>
            </div>
            <div class="col-set-ft">
              <button class="cs-btn" @click="resetDraftToDefault">恢复默认勾选</button>
              <div class="cs-ft-r">
                <button class="cs-btn" @click="cancelColSettings">关闭</button>
                <button class="cs-btn cs-btn-primary" :disabled="!colDraftDirty" @click="saveColSettings">保存</button>
              </div>
            </div>
          </div>
          </Teleport>
          <!-- v756：**授权改单常驻提示条**（改单态、期次已关闭/已截止、当前角色有改单权限 = v305 通道）。
               为什么必须有一条看得见的横幅：原实现只在「改单」「保存」两个按钮的 title 里说这件事，
               而 title 要悬停才出、且用户在表格里改数时根本不会去悬停 —— 于是他看到的是
               「关单了却还能改」，会怀疑系统是不是放错了行、存了算不算数。
               本项目一条纪律：能做的事要让用户知道为什么能做（与「不能做要说清原因」同等重要）。
               ⚠️ 文案里「销售照旧报不了」是有意写的 —— 用户最先担心的就是"会不会被销售看到又改一遍"，
                 而后端 `save_matrix` 的 allow_closed 只给 SUMMARY_ROLES，销售那条路（小程序 POST）没开。 -->
          <div v-if="closedEditMode" class="closed-edit-bar" role="status">
            <Icon name="lock"/>
            <span>
              <b>{{ periodClosed ? '本期次已关闭（已定稿）' : '本期次已过报单截止日' }}</b>
              · 你以管理者身份改单，保存后会覆盖系统记录并在「通知中心」留痕；销售在小程序那边照旧报不了这一期。
            </span>
          </div>
          <div class="table-wrap edit-grid-wrap" :class="{ 'is-filling': fillDragging }" :style="editMaxH ? { maxHeight: editMaxH + 'px' } : null" @scroll="onEditScroll">
          <!-- v598（C2）：跳转框（Ctrl+G）。Teleport 到 body：全屏模式下 `.grid-area.is-fs`
               是 `position:fixed;inset:0`，留在表内会被它的层叠/裁切影响；挂到 body 才是唯一稳的。 -->
          <Teleport to="body">
            <div v-if="jumpOpen" class="jump-pop" role="dialog" aria-label="跳转到">
              <span class="jump-ic"><Icon name="target" :size="16"/></span>
              <input ref="jumpInputEl" v-model="jumpText" class="jump-input" placeholder="行号，或商品名 / 条码 / 客户名"
                     @keydown.enter.prevent="doJump" @keydown.esc.prevent.stop="closeJump" aria-label="跳转目标" />
              <button class="btn btn-primary btn-sm" @click="doJump">跳转</button>
              <button class="btn btn-ghost btn-sm" @click="closeJump">取消</button>
            </div>
          </Teleport>
          <!-- v593：拖动填充的虚线预览框。`pointer-events:none` 是**硬要求** ——
               拖动的命中判定走 `document.elementFromPoint`，覆盖层一旦可命中就会盖住 td，
               指针永远「落在框上」⇒ fillEnd 不再更新、拖动看起来完全没反应。 -->
          <div v-if="fillBox" class="fill-marquee" :style="{ left: fillBox.left + 'px', top: fillBox.top + 'px', width: fillBox.width + 'px', height: fillBox.height + 'px' }"></div>
          <!-- v597（A1）：复制源「蚂蚁线」。粘贴后仍保留（Excel 同款：可连续粘贴），Esc 清掉。 -->
          <div v-if="copyBox" class="copy-marquee" :style="{ left: copyBox.left + 'px', top: copyBox.top + 'px', width: copyBox.width + 'px', height: copyBox.height + 'px' }"></div>
          <table ref="editTblEl" class="tbl cross-tbl edit-tbl" role="grid" tabindex="-1" :aria-rowcount="cross.rows.length" :aria-colcount="editColKeys.length" :class="{ dragging }" @paste="onPaste" @keydown="onGridKey" @dblclick="onResizerDblClick" @contextmenu.prevent="onTbCtx" :style="editTableStyle">
            <colgroup>
              <col v-for="(k, i) in editColKeys" :key="'eg' + k + i" :style="unitHiddenByName(k) ? { display: 'none', width: '0px' } : { width: colW(k) + 'px' }"></col>
            </colgroup>
            <thead>
              <tr>
                <th class="th seq-th" scope="col">
                  <div class="seq-hd-in">
                    <!-- v615：整列选行。语义 = 「勾上/取消**当前筛选可见**的这些行」，
                         不是「全表全选」—— 与行上的 v-show 同口径（rowBaseShown）。
                         部分选中时用 indeterminate（浏览器原生三态，比自绘方块稳）。
                         v671：这段逻辑上行成为全站共享件 SelectAllCheckbox.vue，
                         全站（进销存三列表 / 分摊 / 筛选面板…）都用它，见 styles/select-all.css。 -->
                    <SelectAllCheckbox v-if="editMode" :checked="selAllVisible"
                           :indeterminate="selSomeVisible" :disabled="!visibleRowIdx.length"
                           :count="visibleRowIdx.length"
                           :title="visibleRowIdx.length ? '全选/取消当前显示的 ' + visibleRowIdx.length + ' 行（不影响被筛选隐藏的行）' : '当前没有显示的行'"
                           @toggle="toggleSelectAllVisible" />
                    <button class="col-cfg gear" @click.stop="openColSettings" title="列设置"><Icon name="settings" :size="16" /></button>
                  </div>
                  <span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'seq')" @click.stop></span>
                </th>
                <!-- v705：改单网格表头下沉到 ForecastHeadCell（v655 组件化 + 本轮回接）。
                     原来父模板在 `<th>` 上直接读 `isCurColHd(ci)`（内部读 `selected`）⇒ 聚焦换格
                     父整模板重渲染一次；下沉后只重渲染变动的那两个表头格（见组件注释）。
                     漏斗 / ＋ / 右键筛选 口径与 view 态共用，经 rowCtx 下发，零变化。 -->
                <ForecastHeadCell v-for="(c, ci) in visibleCols" :key="c.key" kind="master" :ci="ci" :col="c" />
                <ForecastHeadCell v-for="(u, ui) in cross.units" :key="u.name" kind="qty" :ci="visibleCols.length + ui" :ui="ui" :unit="u" v-show="!unitHidden(u)" />
                <!-- v188：列名自证单位（用户 2026-09-18）——「合计」→「合计(小单位)」、「件数(箱)」→「合计(箱)」。
                     原「合计」二字未标单位、同屏又与按箱的「件数(箱)」并列，易被读成同一个量。 -->
                <th class="num calc-th sum" scope="col">合计(小单位)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'sum')" @click.stop></span></th>
                <th class="num calc-th boxes" scope="col">合计(箱)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'boxes')" @click.stop></span></th>
                <th v-if="showSuggest" class="num calc-th suggest" scope="col" title="系统补货建议（按件）：点工具栏「补货建议」后自动填入">建议(件)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'suggest')" @click.stop></span></th>
                <th class="num calc-th extra" scope="col">加减单(小单位)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'extra')" @click.stop></span></th>
                <th class="num calc-th final" scope="col">最终下单(箱)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'final')" @click.stop></span></th>
                <th v-if="showPrice" class="num calc-th price" scope="col" title="填「元/箱」；留空自动用上一期填过的价，没填过就按档案进价算。只在本期生效，不改商品档案、不影响其他期次。">单价(进价/箱)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'price')" @click.stop></span></th>
                <th class="num calc-th amount" scope="col">下单金额(进价)<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'amount')" @click.stop></span></th>
                <th v-if="compareOn" class="num calc-th" scope="col">上期量<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'comparePrev')" @click.stop></span></th>
                <th v-if="compareOn" class="num calc-th delta" scope="col">差异<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'compareDelta')" @click.stop></span></th>
                <th v-if="showSpark" class="spark-th" scope="col">趋势<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'spark')" @click.stop></span></th>
                <th v-if="yoyOn" class="num calc-th" scope="col">去年同期<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'yoyPrev')" @click.stop></span></th>
                <th v-if="yoyOn" class="num calc-th" scope="col">同比<span class="col-resizer" @mousedown.stop.prevent="startResize($event, 'yoyDelta')" @click.stop></span></th>
                <!-- v170：此处原为「客户名」输入框（= 新增客户列入口）。撤除原因（真机实测）：
                     ① 表头总宽 4008px、可视仅 1360px，它默认在视口右界外 2475px，用户基本看不到；
                     ② 回车静默失效 —— <table @keydown="onGridKey"> 在有选区时会 focusCell()，
                        焦点在 keydown 阶段就被搬走，输入框自己的 @keyup.enter 永远收不到。
                     入口已迁到本行工具行的「新增客户」按钮（见上方 .grid-ctl-row），那一列一并撤除。 -->
                <!-- v885：「操作」列表头连同其拖拽手柄一并撤除（原行尾「删除该商品行」按钮的唯一宿主）。
                     删除行走右键菜单：数据格右键 →「删除此行」；行号/只读格右键 →「删除选中行」。
                     ⚠️ 与 editColKeys / ForecastRow 行尾 td / 本表表尾 td 同步，勿单独加回。 -->
              </tr>
            </thead>
            <tbody>
              <!-- v654：一行 = 一个组件实例 ⇒ 改一格只重渲染这一行（见 script 末尾 rowCtx 注释）。隔离子组件的代价是：本行的样式必须能在子组件内命中，见 ForecastRow.vue 的 <style>。 -->
              <!-- v666：⚠️ 数据源是 `editRowsShown`（分批挂载），**不是** `cross.rows`。改成后者会让「点改单一卡 3 秒」立刻回归。 -->
              <ForecastRow v-for="(r, ri) in editRowsShown" :key="ri" :row="r" :ri="ri" :units="cross.units" />
              <!-- v666：尚未挂载的行占一块等高的占位 —— 撑住表格高度，滚动条就不会在补齐过程中跳动；
                   文字如实说明"还在准备"，而不是让用户以为商品少了。补齐完成后本行自动消失。 -->
              <tr v-if="editPendingRows > 0" class="render-pending" :style="{ height: (editPendingRows * 26) + 'px' }">
                <td :colspan="editColKeys.length" class="render-pending-td">正在准备剩余 {{ editPendingRows }} 行…</td>
              </tr>
            </tbody>
            </table>
            <!-- v892：这里原本挂 <ForecastQtyOptions/>（数量格的「上期值 / 本期其它客户填 N」候选
                 datalist）。浏览器会在**每次点击数量格**时自动把它展开成下拉面板，压住相邻行，
                 用户 2026-11-14 明确要求删除 ⇒ 整个 P2-1 候选功能下线，组件与 ctx 下发一并撤掉。 -->
          <!-- v917：合计条搬进滚动容器（同查看态，见上方那段注释） -->
          <div class="col-total-bar">
          <!-- P1-3(v376)：表尾是**独立的第二张 table**（粘性底栏布局所必需，无 thead），读屏听到的是两张
               互不相关的表、「合计」与各列的对应关系丢失。这里给它一个可播报的名字，并把它自己的 tbody
               标为行组。⚠️ 没有把 role="rowgroup" 直接加在 <table> 上 —— rowgroup 是 <tbody> 的角色，
               加在 table 上会顶掉表格语义，反而更差。 -->
            <div class="col-total-vp">
          <table class="tbl cross-tbl edit-tbl" role="table" aria-label="合计行" :style="editTableStyle">
            <colgroup>
              <col v-for="(k, i) in editColKeys" :key="'efg' + k + i" :style="unitHiddenByName(k) ? { display: 'none', width: '0px' } : { width: colW(k) + 'px' }"></col>
            </colgroup>
            <tbody role="rowgroup">
              <tr class="foot-row">
                <td class="seq-cell"><button type="button" class="caliber-q" :aria-expanded="amtNoteOpen" aria-label="口径说明（下单/单价录入口径）" @mouseenter="amtNoteEnter" @mouseleave="amtNoteLeave" @focus="amtNoteEnter" @blur="amtNoteLeave" @click="amtNoteEnter"><Icon name="help-circle" :size="14"/></button></td>
                <td v-for="c in visibleCols" :key="'f' + c.key" class="num calc" :class="{ frozen: c.fixed || c.key === frozenExtra }" :style="c.fixed ? 'left:' + frozenLeftOf(c.key) : (c.key === frozenExtra ? 'left:' + frozenRight() : '')"><template v-if="c.key === 'name'">合计</template><ForecastAgg v-else-if="c.edit === 'num'" kind="footMaster" :ck="c.key"/></td>
                <td v-for="(u, ui) in cross.units" :key="'fu' + u.name" v-show="!unitHidden(u)" class="num calc"><ForecastAgg kind="footUnitSum" :ui="ui"/></td>
                <td class="num calc sum"><ForecastAgg kind="footQty"/></td>
                <td class="num calc boxes"><ForecastAgg kind="editTotalBoxes"/><ForecastAgg kind="boxMissSpan"/></td>
                <td v-if="showSuggest" class="num calc suggest"><ForecastAgg kind="footSuggest"/></td>
                <td class="num calc extra"><ForecastAgg kind="editExtraQty"/></td>
                <td class="num calc final"><ForecastAgg kind="editFinalQty"/></td>
                <td v-if="showPrice" class="num calc price">—</td>
                <td class="num calc amount"><ForecastAgg kind="footAmount"/></td>
                <td v-if="compareOn" class="num calc">—</td>
                <td v-if="compareOn" class="num calc delta">—</td>
                <td v-if="showSpark" class="spark-td"></td>
                <td v-if="yoyOn" class="num calc">—</td>
                <td v-if="yoyOn" class="num calc delta">—</td>
                <!-- v885：原「操作」列在合计行的空占位 td 同步撤除（少删一格会让表尾多出一个无列格）。 -->
              </tr>
            </tbody>
          </table>
            </div>
            <div v-if="amtNoteOpen" class="caliber-pop" @mouseenter="amtNoteEnter" @mouseleave="amtNoteLeave"><div class="caliber-pop-hd">口径说明（下单/单价录入口径）</div>最终下单(箱) = 合计(箱) <b>按整箱取整</b>（厂商不拆零发货；默认<b>向下</b>，可点工具栏「取整」切为本期向上）；<b>下单金额(进价) = 最终下单(箱) × 单价(进价/箱)</b>。<b>加减单(小单位)</b> 是"取整后的零头"：<b>向下</b>取整时为<b>负数</b>（少订，系统预填）、<b>向上</b>取整时为正数（多订）。这一列可直接改（正数加、负数减），改完系统会自动对齐到整箱。<b>单价可直接在格子里录入</b>（填「元/箱」）；留空 = <b>自动沿用上一期录入过的价</b>（不用每期重填），从未填过则按商品档案的进价自动算。录入的价<b>只在本期生效</b> —— 点「保存」后留在本期报单里，不改商品档案，也不影响其他期次。</div>
          </div>
          </div>
          <!-- v584：编辑态汇总行从 `.edit-hint` 移进 `.grid-area` 内（同只读态的 `.pin`）——
               全屏层 `position:fixed;inset:0` 会把 grid-area 之外的 `.edit-hint` 整块遮住
               ⇒ 全屏改单时看不到「下单金额」，必须退出全屏才能核对。移入后参与 flex 流即可见。
               （v605：这一行现在只有合计 + 右侧「冲刺 / 快捷键」两个小控件。） -->
          <!-- ⚠️ v212 两处修正（都是真机探针抓出来的，不是推演出来的）——
               ① 判据从 `selStats` 改成 `selRange`。
                  原写法在**选区里一个数字都没有**时整条不渲染 —— 而「框选一片空格子 → 填同一个数」
                  恰恰是「批量填入」最主要的用法（一个客户这个月每种货都订 10 箱：
                  框选一列空格 → 输 10 → 填入）。结果是**功能在真正需要它的那一步消失**，
                  而且不报错、不出提示（静默缺入口，比报错更难发现）。
               ② 「N 格」提到最外层、恒显示；求和/平均只在**真的有意义**时才显示。
                  理由：这一格的初值大量是 `0`（不是空串）⇒ 逐格算出来的 `sum` 恒为 0，
                  于是恒显示「求和 0 / 平均 0」——对用户是纯噪音，还容易被读成"里面全是 0（有数据）"。
                  格数才是用户在这一刻唯一必须知道的事（**会被写入多少格**）。 -->
          <div v-if="selRange" class="sel-stat">
            <span class="sel-stat-label">{{ selAxisLabel }}</span>
            <span>已选 <b>{{ selSpanCount }}</b> {{ selSpanUnit }}</span>
            <template v-if="selStats && selStats.sum !== 0">
              <span>有数 <b>{{ selStats.count }}</b> 格</span>
              <span>求和 <b>{{ fmt(selStats.sum) }}</b></span>
              <span>平均 <b>{{ fmt(selStats.avg) }}</b></span>
            </template>
            <!-- v212（P2-3）：**「选区批量填同值」的可见入口**。
                 功能（Ctrl+Enter：选中一片 → 输一个值 → 全部写入）自 Q17 就实现了，
                 但**只活在快捷键里** ⇒ 不记快捷键的用户根本不知道它存在。
                 陈列在选区统计条上是刻意选的位置：这条**只在有选区时出现**，
                 正好是「刚框完一片、正想批量改」的那个瞬间。
                 ⚠️ 与右键菜单里那条共用同一个 `ctxFillVal` / `fillSelectionWith` ——
                    同一份状态、同一个写入口，不做第二套。
                 ⚠️ 输入框必须 `<input type=number>` + `inputmode` 双保险（同数量格的理由）；
                    回车与按钮等价（表单心智：填完回车就走）。 -->
            <span class="sel-fill">
              <span class="sel-fill-label">批量填入</span>
              <input :value="ctxFillVal" class="sel-fill-ipt" type="text" inputmode="numeric" :placeholder="selSpanCount + ' ' + selSpanUnit" aria-label="批量填入的值" @input="numInput($event, setFillVal)" @keyup.enter="applySelFill">
              <button class="sel-fill-go" :disabled="String(ctxFillVal == null ? '' : ctxFillVal).trim() === ''" @click="applySelFill" title="把该值写入选中区域（等同于 Ctrl+Enter）">填入</button>
            </span>
            <button class="sel-stat-x" @click="clearSel" title="清除选区（Esc）"><Icon name="close"/></button>
          </div>
          <div v-if="openGroup" class="grp-row">
            <template v-if="openGroup==='quality'">
              <button class="btn btn-ghost btn-sm" @click="gapOpen=!gapOpen" :disabled="gapLoading"><Icon name="alert-triangle"/> 补录批次资料</button>
              <button class="btn btn-ghost btn-sm" @click="safetyOpen=!safetyOpen" :disabled="safetyLoading"><Icon name="shield"/> 安全库存</button>
              <button class="btn btn-ghost btn-sm" @click="rollingOn=!rollingOn"><Icon name="calendar"/> 滚动预报</button>
              <button class="btn btn-ghost btn-sm" @click="loadVariance" :disabled="varLoading"><Icon name="trending-down"/> 偏差归因</button>
              <button class="btn btn-ghost btn-sm" @click="healthOpen=!healthOpen"><Icon name="activity"/> 体检</button>
              <button class="btn btn-ghost btn-sm" @click="loadHealthScore" :disabled="hsLoading"><Icon name="lightbulb"/> 健康分</button>
            </template>
            <template v-else-if="openGroup==='smart'">
              <button class="btn btn-ghost btn-sm" @click="loadTs" :disabled="tsLoading"><Icon name="bot"/> 运行预测</button>
              <button class="btn btn-ghost btn-sm" @click="openCal"><Icon name="calendar"/> 日历因子</button>
              <button class="btn btn-ghost btn-sm" @click="nlOpen=!nlOpen"><Icon name="message"/> 自然语言改单</button>
              <button class="btn btn-ghost btn-sm" @click="topupOpen=!topupOpen"><Icon name="sparkle"/> 凑单达返利</button>
            </template>
            <template v-else-if="openGroup==='collab'">
              <button class="btn btn-ghost btn-sm" @click="poOpen=!poOpen"><Icon name="package"/> 供应商订单</button>
              <!-- v335：按钮级门禁 —— 采购直发 = POST /api/forecast/purchase-order ⇒ data/create -->
              <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" @click="loadPo2" :disabled="po2Loading"><Icon name="receipt"/> 采购直发</button>
              <button class="btn btn-ghost btn-sm" @click="loadHeal" :disabled="healLoading"><Icon name="settings"/> 异常修复</button>
              <button class="btn btn-ghost btn-sm" @click="miniInputOpen=!miniInputOpen"><Icon name="smartphone"/> 小程序录单</button>
              <button class="btn btn-ghost btn-sm" @click="miniOpen=!miniOpen"><Icon name="smartphone"/> 小程序审批</button>
              <button class="btn btn-ghost btn-sm" @click="rtWarnOpen=!rtWarnOpen" :disabled="rtWarnLoading"><Icon name="bell"/> 库存预警</button>
              <label class="basis-toggle"><input type="checkbox" v-model="autoAlertOn" @change="maybeAutoAlert"> 主动预警</label>
            </template>
            <template v-else-if="openGroup==='hist'">
              <label class="basis-toggle">对比期
                <select v-model="compareBaseId" @change="loadComparePeriod(compareBaseId)">
                  <option value="">任选…</option>
                  <option v-for="p in compareablePeriods" :key="p.id" :value="p.id">{{ p.name }}</option>
                </select>
              </label>
              <button v-if="compareOn" class="btn btn-ghost btn-xs" @click="clearCompare">清除期次对比</button>
              <button class="btn btn-ghost btn-sm" @click="loadHistory" :disabled="historyLoading" title="载入近 6 期趋势，在汇总表加「趋势」迷你图列"><Icon name="trending-up"/> 近6期趋势</button>
              <button class="btn btn-ghost btn-sm" @click="loadYoY" :disabled="historyLoading"><Icon name="calendar"/> 去年同期</button>
            </template>
            <template v-else-if="openGroup==='more'">
              <button class="btn btn-ghost btn-sm" @click="batchMode=!batchMode"><Icon name="grid"/> 批量编辑</button>
              <button class="btn btn-ghost btn-sm" @click="saveSnap"><Icon name="save"/> 保存快照</button>
              <button class="btn btn-ghost btn-sm" @click="loadRebatePush" :disabled="rebatePushLoading"><Icon name="coins"/> 返利缺口</button>
              <button class="btn btn-ghost btn-sm" @click="showMoq=!showMoq"><Icon name="package"/> 起订量</button>
              <button class="btn btn-ghost btn-sm" @click="genSuggestBook" :disabled="suggestBookLoading"><Icon name="file-text"/> 生成下单说明</button>
              <button class="btn btn-ghost btn-sm" @click="loadAccuracy" :disabled="accLoading"><Icon name="target"/> 预报准确率</button>
              <!-- v166：常显入口在**主工具栏**（「改单」左侧，v621 起两态都有）；这里保留
                   同一面板的第二个入口，服务"已经在工具箱里找工具"的人 —— 文案 / 图标与
                   常显入口逐字一致，避免两条路径说两套话。 -->
              <button class="btn btn-ghost btn-sm" :class="{on:trailOpen}" @click="toggleTrail"><Icon name="list"/> 日志</button>
              <button class="btn btn-ghost btn-sm" @click="loadTemplates" :disabled="tmplLoading"><Icon name="book"/> 行业模板</button>
              <button class="btn btn-ghost btn-sm" @click="loadBI" :disabled="biLoading"><Icon name="bar-chart"/> 经营看板</button>
              <!-- v662：原「建议算法」是可切换策略（safety/avg/trend/blend）+ 存配方，
                   但那套前端公式在 v662 已被删除（安全库存恒 0 ⇒ 建议列恒 0；avg/trend 又
                   把每期量乘 7 天）。留着可点的开关就是新的静默失效 ⇒ 改为**只读说明**。 -->
              <button class="btn btn-ghost btn-sm" @click="suggestPanel=!suggestPanel" title="建议量算法说明"><Icon name="settings"/> 建议算法</button>
            </template>
          </div>
          <div v-if="suggestPanel" class="recipe-panel">
            <span>日均销量 = 近 30 天出库 ÷ 30</span>
            <span>需求 = 日均销量 × 到货间隔</span>
            <span>建议(件) = max(0, 需求 − 当前库存) ÷ 每件数量</span>
            <span>安全库存只作下限、不额外叠加</span>
            <span>「到货前缺口」单独提示，<b>不计入</b>建议量</span>
            <button class="btn btn-ghost btn-xs" @click="suggestPanel = false">收起</button>
          </div>
          <div v-if="batchMode" class="batch-panel">
            <span>批量应用到选中行：</span>
            <select v-model="batch.col">
              <option value="">选择列…</option>
              <option v-for="c in batchableCols" :key="c.key" :value="c.key">{{ c.label }}</option>
            </select>
            <select v-model="batch.op">
              <option value="mul">× 系数</option>
              <option value="add">+ 加值</option>
              <option value="set">= 设值</option>
            </select>
            <input :value="batch.val" type="text" inputmode="decimal" class="batch-val" placeholder="数值" @input="numInput($event, batch, 'val')">
            <button class="btn btn-primary btn-xs" @click="applyBatch">应用</button>
            <span class="hint">{{ batchHintText }}</span>
          </div>
          <div v-if="snaps.length" class="snap-bar">
            <span>快照对比：</span>
            <button v-for="s in snaps" :key="s.name" class="btn btn-ghost btn-xs" @click="diffSnap(s.name)">对比 {{ s.name }}</button>
            <button class="btn btn-ghost btn-xs" @click="snapCompare = null">清除快照对比</button>
            <button v-if="snapCompare" class="btn btn-primary btn-xs" @click="exportDiffXlsx"><Icon name="download"/> 导出差异</button>
          </div>
          <!-- v790（老张 2026-11-06 22:00 拍板）：**不再展示「区块粘贴」结果面板**。
               v786 曾把粘贴结果做成类 Excel 常驻表格、v787 改收起时机，用户实测后要求：
               「粘贴成功后不需要这个区块，仅保留网格中粘贴区域的品牌色高亮，让用户视觉上
               能看到粘了哪些区域即可，其它交互逻辑不变」。
               ⇒ 结果面板整块移除（含标题/行列标签/落点文字/表格）。
               视觉锚点只剩 `pasteLand`（网格主色框）+ 粘贴成功 toast（行数/列数/落点）。
               面板移除后 `pasteResult` / `setPasteResult()` 一并删除，不留死状态。 -->
          <!-- v174：查错结果面板。
               原实现只把校验结果写进 errList/errListOpen，**模板里没有任何渲染** ⇒
               点「查错」后界面上什么都不出现（连 toast 都没有），用户只看到角标上有个数字
               却不知道错在哪里。本面板把结果落到界面：先按原因分组给出总数，再逐条列出
               「第几行 · 哪个商品 · 哪一列 · 什么错」，点一条即跳到该格。 -->
          <div v-if="editMode && errListOpen" class="info-panel err-panel">
            <div class="panel-hd">
              <b><Icon name="alert-triangle"/> 查错</b>
              <span class="tag" :class="errList.length ? 'warn' : 'ok'">
                {{ errList.length ? errList.length + ' 处待修正' : '全部通过' }}
              </span>
              <button class="imp-x" @click="errListOpen=false"><Icon name="close"/></button>
            </div>
            <template v-if="errList.length">
              <div class="err-grps">
                <button class="err-grp" :class="{ on: errKind === '' }" @click="errKind = ''">全部 {{ errList.length }}</button>
                <button v-for="g in errGroups" :key="g.k" class="err-grp"
                        :class="{ on: errKind === g.k }" @click="errKind = errKind === g.k ? '' : g.k">
                  {{ g.label }} {{ g.n }}
                </button>
              </div>
              <!-- v219 打磨⑤：一键修复入口。只对「原值本身就能算出来」的项可点，
                   其余（重复建档/负数/名称缺失…）明确告知需手工，不给「假装能修」的按钮。 -->
              <div class="err-fixbar">
                <button v-if="fixables.length" class="btn btn-sm btn-primary" @click="openFixPreview">
                  <Icon name="wizard"/> 一键修复 {{ fixables.length }} 处
                </button>
                <!-- v791：负数专属出口。与上面「一键修复」并排但**不同色**：那个是「文案已给出唯一答案」，
                     这个是「由你确认按 0 计」—— 两类语义不能长得一样。 -->
                <button v-if="negFixables.length" class="btn btn-sm" @click="openNegFixPreview"
                        title="把列出的负数一次性改成 0（逐条预览后可整批撤销）">
                  <Icon name="wizard"/> 负数设为 0（{{ negFixables.length }} 处）
                </button>
                <span v-if="manualErrs" class="err-fixhint">
                  {{ (fixables.length || negFixables.length) ? '另有 ' : '' }}{{ manualErrs }} 处需手工判断（重复建档 / 名称缺失等），不会自动改
                </span>
                <!-- v219 打磨⑥：上限入口就放在「被上限拦下」真正发生的地方 -->
                <button v-if="canEditRules" class="err-rulebtn" @click="openRuleEdit"
                        title="改数量录入上限：超过它的数量会被标红并在保存时拦下">
                  数量上限 {{ qtyMax }} · 修改
                </button>
              </div>
              <div class="err-list-wrap">
                <ul class="err-list">
                  <li v-for="it in errShown" :key="it.ri + '_' + it.ci" @click="gotoErr(it)">
                    <span class="err-loc">第 {{ it.row }} 行 · {{ it.name || '（无名称）' }} · {{ it.col }}</span>
                    <span class="err-why">{{ it.msg }}</span>
                  </li>
                </ul>
              </div>
              <div v-if="errShown.length < errFiltered.length" class="err-more">
                还有 {{ errFiltered.length - errShown.length }} 处未列出
              </div>
            </template>
            <div v-else class="err-empty">已全部修正，可以保存了</div>
          </div>
          <!-- v219 打磨⑤：一键修复的**预览确认**弹窗。
               存在的理由：批量改数值必须让用户看见每一处「改成什么、依据是什么」，
               不能点了按钮背后悄悄改。用户看过再确认 ⇒ 不是静默改写。 -->
          <Teleport to="body">
            <div v-if="fixPreviewOpen" class="fix-mask" @click.self="fixPreviewOpen = false">
              <div class="fix-dlg">
                <div class="fix-hd">
                  <b><Icon name="wizard"/> 一键修复预览</b>
                  <button class="imp-x" @click="fixPreviewOpen = false"><Icon name="close"/></button>
                </div>
                <p class="fix-tip">
                  以下 <b>{{ fixables.length }}</b> 处将按<b>原值本身就能算出的结果</b>修改（只取值、不猜、不清空）。
                  确认后整批执行，<b>一次 Ctrl+Z 可整批还原</b>。
                </p>
                <div class="fix-list-wrap">
                  <ul class="fix-list">
                    <li v-for="(x, i) in fixables" :key="i">
                      <span class="fix-loc">第 {{ x.row }} 行 · {{ x.name || '（无名称）' }} · {{ x.col }}</span>
                      <span class="fix-chg"><span class="fix-old">{{ x.old || '（空）' }}</span> → <b class="fix-new">{{ x.neu }}</b></span>
                      <span class="fix-how">{{ x.how }}</span>
                    </li>
                  </ul>
                </div>
                <div class="fix-ft">
                  <span v-if="manualErrs" class="fix-rest">另有 {{ manualErrs }} 处需手工处理，本次不会改动</span>
                  <button class="btn btn-sm" @click="fixPreviewOpen = false">取消</button>
                  <button class="btn btn-sm btn-primary" @click="applyFixes">确认修复 {{ fixables.length }} 处</button>
                </div>
              </div>
            </div>
          </Teleport>
          <!-- v791：负数清 0 的确认弹窗。**逐条列出「原值 → 0」**，与一键修复同一套版式，
               但不共用 fixables 名单 —— 负数没有唯一目标值，必须让用户看见自己在把什么改成 0。 -->
          <Teleport to="body">
            <div v-if="negPreviewOpen" class="fix-mask" @click.self="negPreviewOpen = false">
              <div class="fix-dlg">
                <div class="fix-hd">
                  <b><Icon name="alert-triangle"/> 负数设为 0</b>
                  <button class="imp-x" @click="negPreviewOpen = false"><Icon name="close"/></button>
                </div>
                <p class="fix-tip">
                  以下 <b>{{ negFixables.length }}</b> 处当前是<b>负数</b>，将被改成 <b>0</b>。
                  确认后整批执行，<b>一次 Ctrl+Z 可整批还原</b>。
                  <br>若某些负数本意是<b>退货/冲减</b>，请不要用这里 —— 关闭后手工改为实际数量，退货应走退单。
                </p>
                <div class="fix-list-wrap">
                  <ul class="fix-list">
                    <li v-for="(x, i) in negFixables" :key="i">
                      <span class="fix-loc">第 {{ x.row }} 行 · {{ x.name || '（无名称）' }} · {{ x.col }}</span>
                      <span class="fix-chg"><span class="fix-old">{{ x.old || '（空）' }}</span> → <b class="fix-new">{{ x.neu }}</b></span>
                      <span class="fix-how">{{ x.how }}</span>
                    </li>
                  </ul>
                </div>
                <div class="fix-ft">
                  <span v-if="manualErrs" class="fix-rest">另有 {{ manualErrs }} 处需手工处理，本次不会改动</span>
                  <button class="btn btn-sm" @click="negPreviewOpen = false">取消</button>
                  <button class="btn btn-sm btn-primary" @click="applyNegFixes">确认改为 0（{{ negFixables.length }} 处）</button>
                </div>
              </div>
            </div>
          </Teleport>
          <!-- v219 打磨⑥：数量上限编辑（老板/管理员）。 -->
          <Teleport to="body">
            <div v-if="ruleEditOpen" class="fix-mask" @click.self="ruleEditOpen = false">
              <div class="fix-dlg rule-dlg">
                <div class="fix-hd">
                  <b><Icon name="settings"/> 数量录入上限</b>
                  <button class="imp-x" @click="ruleEditOpen = false"><Icon name="close"/></button>
                </div>
                <p class="fix-tip">
                  超过上限的数量会被标红、并在保存时被服务器拦下（用来挡「手滑多按一位」）。
                  这是本店的设置：改完立即生效，网页端与手机端同时变。
                </p>
                <div class="rule-body">
                  <label class="rule-label">单个客户 · 单项最大数量</label>
                  <!-- type="text" 而**不是** number：type=number 会静默加工输入（v214 判据） -->
                  <input v-model="ruleQtyMax" class="rule-input" type="text" inputmode="numeric" @keydown.enter="saveRuleEdit">
                  <span class="rule-hint">取值 1 ~ 999999999　·　当前生效 {{ qtyMax }}</span>
                </div>
                <div class="fix-ft">
                  <button class="btn btn-sm" @click="ruleEditOpen = false">取消</button>
                  <!-- v335：按钮级门禁 —— 数量上限 = PUT /api/forecast-submissions/validation-rules ⇒ data/update -->
                  <button class="btn btn-sm btn-primary" :disabled="ruleSaving || !canDo('data', 'update')" @click="saveRuleEdit">{{ ruleSaving ? '保存中…' : '保存' }}</button>
                </div>
              </div>
            </div>
          </Teleport>
          <div v-if="rebatePushOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="payment"/> 返利缺口提示</b><button class="imp-x" @click="rebatePushOpen=false"><Icon name="close"/></button></div>
            <div v-if="rebatePushLoading" class="hint">加载中…</div>
            <div v-else-if="!rebatePushList.length" class="hint">暂无未结冲档空间（均已达最高档或未配置合同）</div>
            <ul v-else class="push-list">
              <li v-for="p in rebatePushList" :key="p.supplier">供应商 <b>{{ p.supplier }}</b>：再采 ¥{{ fmt(p.gap) }} 冲下一档 <b>{{ p.pct }}%</b>，预计多拿返利 ¥{{ fmt(p.extra) }}</li>
            </ul>
          </div>
          <div v-if="healthOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="activity"/> 体检</b><span class="tag" :class="healthIssues.length ? 'warn' : 'ok'">{{ healthIssues.length }} 项</span><button class="imp-x" @click="healthOpen=false"><Icon name="close"/></button></div>
            <div v-if="!healthIssues.length" class="hint">未发现明显异常，可放心提交</div>
            <ul v-else class="health-list">
              <li v-for="(it, i) in healthIssues" :key="i" :class="'sev-'+it.sev" @click="jumpToRow(it.ri)"><span class="sev-dot"></span>{{ it.msg }}</li>
            </ul>
          </div>
          <!-- v605：分页整块撤除（用户：「不要搞那么复杂，不要上一页下一页，用户点击改单后直接显示全部」）。
               原来那套（Q7-P7-9）只是 `<tr v-for>` + `v-show` 隐藏非当前页的行 —— **DOM 节点数一个不少**，
               省下的只有 paint，却多出一整条翻页控件 + 「关分页」的第二个开关。现在进改单即全量可见。
               随之删除：pagingOn / pageSize / curPage / totalPages / pageGo / gotoRowPage / pageReset /
               ctxRowOffPage（行区间「另有 N 行不在当前页」提示）与工具栏「更多 → 分页模式」。 -->

          <!-- v584：编辑态汇总行从 `.edit-hint` 移进 `.grid-area` 内（同只读态的 `.pin`）——
               全屏层 `position:fixed;inset:0` 会把 grid-area 之外的 `.edit-hint` 整块遮住
               ⇒ 全屏改单时看不到「下单金额」，必须退出全屏才能核对。移入后参与 flex 流即可见。
               位置取「表格之后、可选面板之前」= 用户所说的「页面最下面这一行」，
               常显元素里它最后一个（下面的下单说明/库存预警等都是点开才有的面板）。
               v187 口径自证：同屏有「分销价」主档列，若只写「金额」会被读成分销价×数量；
               本值实为 amountValue 累加 = 最终下单(箱) × 单价(进价/箱)，与「下单金额(进价)」列逐字同源。
               v188：写「合计(小单位)」而非「件」—— editTotalQty 是 Σ报单单元数量，小单位可能是盒/袋/包。 -->
          <div class="edit-summary">
            <span class="es-txt">合计(小单位) <b><ForecastAgg kind="editTotalQty"/></b> · 合计(箱) <b><ForecastAgg kind="editTotalBoxes"/></b><ForecastAgg kind="boxMissSpan"/> · 下单金额(进价) <b><ForecastAgg kind="editTotalAmount"/></b></span>
            <!-- v893（2026-11-14 用户报障「筛品牌后合计仍是全品牌」）：
                 上面三个数**改为只统计筛出来的行**，与只读态页脚 `footNum` 同一口径（Excel SUBTOTAL）。
                 v666 原本写的是反的（改单态恒全量），理由是「怕用户以为保存也只存这些」——
                 那个顾虑用一句话就说清了，代价却是「筛了等于没筛」，用户当场报障，故改回。
                 🔴 真正不能动的是**保存/推送**：它们走 editTotalQty/Amount/Boxes（恒全量），
                    所以这里必须把「存的是全量」明写出来，别让合计跟筛选走之后又骗了人。 -->
            <span v-if="cfOn" class="es-note">筛选后 <ForecastAgg kind="editRowsShown"/> / 共 <ForecastAgg kind="editRowsTotal"/> 行<span v-if="rowFilterShort"> · {{ rowFilterShort }}</span> · 保存与推送仍是全量</span>
            <span v-if="cfOn" class="es-note">· 全期：合计 <ForecastAgg kind="editAllQty"/> · <ForecastAgg kind="editAllAmount"/></span>
            <!-- v621：同查看态页脚 —— 「另有 N 个在售商品未显示」从工具行挪到这里（两态位置一致，
                 否则点了「改单」这条角标会从表格底部跳回工具行）。 -->
            <span v-if="!showAllProducts && hiddenByRowBase" class="pin-more"
                  role="button" tabindex="0"
                  :title="'另有 ' + hiddenByRowBase + ' 个在售商品未显示（点这里显示全部商品）'"
                  :aria-label="'另有 ' + hiddenByRowBase + ' 个在售商品未显示，点击显示全部商品'"
                  @click="showAllProducts = true"
                  @keydown.enter.prevent="showAllProducts = true"
                  @keydown.space.prevent="showAllProducts = true"
            >另有 {{ hiddenByRowBase }} 个在售商品未显示</span>
            <!-- v604：右侧两件（冲刺胶囊 / 快捷键）包进同一个 `.es-right` 并给 `margin-left:auto`。
                 🔴 必须是**容器**上的 auto，不能再用 `.edit-summary>.pin-sprint{margin-left:auto}`：
                 SprintChip 根元素带 `v-if="show"`（无冲刺数据时整块不渲染）⇒ 推手消失，整行退化成
                 左对齐、右侧控件离右边界空出一大截（v604 真机量出来 211px）。容器常显 ⇒ 有没有冲刺都贴右。 -->
            <div class="es-right">
              <!-- v603：快捷键说明从「表格下方独占一行」挪到页脚这一行的末尾（用户诉求：不要占一行）。
                   两个收益：① 折叠态不再占一整行，展开态也不再顶起表体（浮层）；
                             ② 本行在 `.grid-area` 内部 ⇒ **全屏改单时也看得见**（原来在全屏层下被遮住）。
                   v620：**排在胶囊左边** —— 用户报「底部冲刺胶囊两态位置不一样，对齐非编辑态」。
                     查看态页脚（`.pin`）里胶囊是这一行**最后一个**元素、贴右边界；编辑态原来是
                     「胶囊 → 快捷键」，胶囊被挤在快捷键左侧，两态肉眼差约 90px（快捷键宽 + 12 间距）。
                     把 KbdHelp 提到前面，胶囊成为 `.es-right` 最后一项 ⇒ 与非编辑态同一处右边界。 -->
              <KbdHelp />
              <!-- v585：改单时最需要看的就是缺口 —— 编辑态页脚同样常显冲刺胶囊（全屏改单也可见），
                   改一个数量，缺口/均单在同一帧更新（同一份 cross.rows 行对象）。 -->
              <SprintChip
                class="pin-sprint"
                :period="cross.period"
                :rows="cross.rows"
                :edit-mode="editMode"
                :prod-meta="prodMeta"
              />
            </div>
          </div>

          <!-- P8-1 下单说明文档 -->
          <div v-if="suggestBookOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="file-text"/> 下单说明文档</b><button class="imp-x" @click="suggestBookOpen=false"><Icon name="close"/></button></div>
            <textarea class="book-area" v-model="suggestBookText" rows="10"></textarea>
            <div class="imp-ft"><button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="pushing" @click="sendSuggestBook"><Icon name="upload"/> 推送企微审批</button><span class="hint">AI 据体检/货损/最小起订量自动生成，可手改</span></div>
          </div>

          <!-- P8-2 实时库存预警 -->
          <div v-if="rtWarnOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="bell"/> 实时库存预警</b><span class="tag warn">{{ Object.keys(rtWarnMap).length }} 项</span><button class="imp-x" @click="rtWarnOpen=false"><Icon name="close"/></button></div>
            <div v-if="rtWarnLoading" class="hint">加载中…</div>
            <ul v-else-if="Object.keys(rtWarnMap).length" class="push-list">
              <li v-for="(it,pid) in rtWarnMap" :key="pid"><b>{{ it.name }}</b>：{{ it.msg }}</li>
            </ul>
            <div v-else class="hint">实时库存无临期/缺货预警（含批次与到期校验）</div>
          </div>

          <!-- P8-3 预测准确率 -->
          <div v-if="accOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="target"/> 预测准确率</b><span class="tag" :class="accData&&accData.hit_rate!=null?'ok':'warn'">{{ accData? (accData.hit_rate!=null? accData.hit_rate+'%':'数据不足') : '…' }}</span><button class="imp-x" @click="accOpen=false"><Icon name="close"/></button></div>
            <div v-if="accLoading" class="hint">加载中…</div>
            <div v-else-if="accData">
              <div v-if="accData.note" class="imp-tip">{{ accData.note }}</div>
              <table v-if="accData.items && accData.items.length" class="tbl acc-tbl">
                <thead><tr><th>商品</th><th class="num">预报</th><th class="num">实际</th><th class="num">差异</th><th>命中</th></tr></thead>
                <tbody>
                  <tr v-for="(it,i) in accData.items.slice(0,30)" :key="i">
                    <td>{{ it.product }}</td><td class="num">{{ fmt(it.forecast) }}</td><td class="num">{{ fmt(it.actual) }}</td>
                    <td class="num" :class="it.diff>0?'up':(it.diff<0?'down':'')">{{ it.diff>0?'+':'' }}{{ fmt(it.diff) }}</td>
                    <td><Icon :name="it.hit ? 'check' : 'close'"/></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- P9-4 审批流状态机 -->
          <div v-if="subOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="approve"/> 审批流（状态机）</b><span class="tag" :class="'st-'+subStatus">{{ SUB_LABEL[subStatus] }}</span><button class="imp-x" @click="subOpen=false"><Icon name="close"/></button></div>
            <div class="sub-bar">
              <!-- v335：按钮级门禁 —— 审批流五个动作全走 POST /api/forecast/submission ⇒ data/create
                   （「提交/通过/驳回/退回修改」是**同一端点**换 action 参数，不能只挂其中一个）
                   ⚠️ 不做成 v-if：状态机按钮的 disabled 本身表达「当前状态不该点」，隐藏会让人
                   不知道审批流在哪一步；权限不足只需在既有 disabled 上再叠一条。 -->
              <button class="btn btn-sm" :disabled="!canDo('data', 'create') || (subStatus!=='draft'&&subStatus!=='revised')" @click="doSubmit">提交审批</button>
              <button class="btn btn-primary btn-sm" :disabled="!canDo('data', 'create') || subStatus!=='submitted'" @click="doApprove">通过</button>
              <button class="btn btn-sm" :disabled="!canDo('data', 'create') || subStatus!=='submitted'" @click="doReject">驳回</button>
              <button class="btn btn-sm" :disabled="!canDo('data', 'create') || (subStatus!=='approved'&&subStatus!=='rejected')" @click="doRevise">退回修改</button>
              <!-- v335：按钮级门禁 —— 回写ERP = POST /api/forecast/connector-writeback ⇒ data/create -->
              <button class="btn btn-sm" :disabled="!canDo('data', 'create') || subStatus!=='approved'" @click="doWriteback"><Icon name="link"/> 回写ERP</button>
            </div>
            <div v-if="subBy" class="hint">操作人 {{ subBy }} · {{ subAt }}</div>
            <div v-if="subReason" class="imp-warn">驳回原因：{{ subReason }}</div>
          </div>

          <!-- P10-7 配方行业模板库 -->
          <div v-if="tmplOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="book"/> 配方行业模板库</b><button class="imp-x" @click="tmplOpen=false"><Icon name="close"/></button></div>
            <div v-if="tmplLoading" class="hint">加载中…</div>
            <div v-else>
              <ul v-if="tmplList.length" class="push-list">
                <li v-for="(t,i) in tmplList" :key="i"><b>{{ t.name }}</b> <span class="tag">{{ t.industry||'通用' }}</span> <button class="btn btn-ghost btn-xs" @click="applyTemplate(t)">套用</button><div class="hint">{{ t.desc||'' }}</div></li>
              </ul>
              <div v-else class="hint">暂无模板，可把当前配方存为行业模板</div>
              <div class="tmpl-form">
                <input v-model="tmplName" class="input" placeholder="模板名（如 低温奶-酸奶线）">
                <input v-model="tmplIndustry" class="input" placeholder="行业/品类" style="width:120px">
                <input v-model="tmplDesc" class="input" placeholder="说明（可选）">
                <!-- v335：按钮级门禁 —— 存为模板 = PUT /api/forecast/recipe-templates ⇒ data/update -->
                <button v-if="canDo('data', 'update')" class="btn btn-primary btn-xs" @click="saveTemplate">存为模板</button>
              </div>
            </div>
          </div>

          <!-- P10-8 经营看板 BI -->
          <div v-if="biOpen" class="info-panel bi-panel">
            <div class="panel-hd"><b><Icon name="bar-chart"/> 经营看板 BI</b><button class="imp-x" @click="biOpen=false"><Icon name="close"/></button></div>
            <div v-if="biLoading" class="hint">加载中…</div>
            <div v-else-if="biData" class="bi-grid">
              <div class="bi-card"><div class="bi-num">¥{{ fmt(biData.rebate_target||0) }}</div><div class="bi-lbl">返利目标（{{ biData.rebate_contracts||0 }} 合同）</div></div>
              <div class="bi-card"><div class="bi-num">¥{{ fmt(biData.payroll_latest||0) }}</div><div class="bi-lbl">最近工资合计</div></div>
              <div class="bi-card"><div class="bi-num warn">{{ biData.loss_risk_skus||0 }}</div><div class="bi-lbl">货损风险商品</div></div>
              <div class="bi-card"><div class="bi-num">{{ biData.forecast_amount!=null? '¥'+fmt(biData.forecast_amount):'—' }}</div><div class="bi-lbl">本期预报金额</div></div>
            </div>
          </div>

          <!-- P10-10 小程序端审批契约 -->
          <div v-if="miniOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="smartphone"/> 小程序审批契约</b><button class="imp-x" @click="miniOpen=false"><Icon name="close"/></button></div>
            <div class="imp-tip">老板可在 <b>forecast-order-miniprogram</b> 手机端批单。契约：小程序调 <code>GET /api/forecast/submission?period_id=</code> 取状态，调 <code>POST /api/forecast/submission</code> 执行 approve/reject（复用本页状态机）。本页「<Icon name="check"/> 审批」通过的操作，小程序实时可见。</div>
          </div>

          <!-- P11-1 数据缺口补录 -->
          <div v-if="gapOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="alert-triangle"/> 补录批次资料</b><span class="tag warn">{{ gapList.length }} 项缺批次/到期</span><button class="imp-x" @click="gapOpen=false"><Icon name="close"/></button></div>
            <div v-if="gapLoading" class="hint">加载中…</div>
            <ul v-else-if="gapList.length" class="push-list">
              <li v-for="g in gapList" :key="g.product_id">
                <b>{{ g.name }}</b> <span class="tag">{{ g.spec }}</span>
                <div class="gap-form">
                  <input class="input" v-model="g._batch" placeholder="批次号" style="width:110px">
                  <input class="input" v-model="g._expiry" placeholder="到期 2026-09-01" style="width:130px">
                  <!-- v335：按钮级门禁 —— 补录批次资料 = POST /api/forecast/data-gaps ⇒ data/create -->
                  <button v-if="canDo('data', 'create')" class="btn btn-primary btn-xs" :disabled="gapSavingId===g.product_id" @click="saveGap(g)">补录</button>
                  <span v-if="g.has_batch" class="tag ok">已有批次</span>
                  <span v-if="g.has_expiry" class="tag ok">已有到期</span>
                </div>
              </li>
            </ul>
            <div v-else class="hint">全部商品资料完整 （无缺口）</div>
          </div>

          <!-- P11-2 安全库存 AI 建议 -->
          <div v-if="safetyOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="shield"/> 安全库存建议</b><button class="imp-x" @click="safetyOpen=false"><Icon name="close"/></button></div>
            <div v-if="safetyLoading" class="hint">测算中…</div>
            <ul v-else-if="safetyItems.length" class="push-list">
              <li v-for="s in safetyItems" :key="s.product_id">
                <b>{{ s.name }}</b> 当前 {{ s.current }} ·
                <span v-if="s.suggested!=null">建议 <b class="up">{{ s.suggested }}</b></span>
                <span v-else class="tag">历史不足</span>
                <button v-if="s.suggested!=null" class="btn btn-ghost btn-xs" @click="applySafety(s)">采纳</button>
              </li>
            </ul>
            <div v-else class="hint">暂无可测算商品</div>
          </div>

          <!-- P11-3 多期滚动预报 -->
          <div v-if="rollingOn" class="info-panel">
            <div class="panel-hd"><b><Icon name="calendar"/> 多期滚动预报</b><span class="tag info">未来 {{ rollingN }} 期</span><button class="imp-x" @click="rollingOn=false"><Icon name="close"/></button></div>
            <div class="rolling-chips">
              <button v-for="p in rollingPeriods" :key="p.id" class="btn btn-ghost btn-xs" :class="{on: p.id===curPeriod}" @click="gotoPeriod(p.id)">{{ p.name }}</button>
            </div>
            <div class="hint">点击切换期次，网格随预报节奏联动（默认载入最新期）</div>
          </div>

          <!-- P12-4 偏差归因复盘 -->
          <div v-if="varOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="trending-down"/> 偏差归因复盘</b><span class="tag" :class="varData&&varData.hit_rate!=null?'ok':'warn'">{{ varData? (varData.hit_rate!=null? varData.hit_rate+'%':'数据不足'):'…' }}</span><button class="imp-x" @click="varOpen=false"><Icon name="close"/></button></div>
            <div v-if="varLoading" class="hint">加载中…</div>
            <div v-else-if="varData">
              <div v-if="varData.note" class="imp-tip">{{ varData.note }}</div>
              <div v-for="(items, cat) in varByCategory" :key="cat" class="var-cat">
                <div class="var-cat-hd">{{ cat }}（{{ items.length }} 项）</div>
                <table class="tbl acc-tbl">
                  <thead><tr><th>商品</th><th class="num">预报</th><th class="num">实际</th><th class="num">差异</th><th>归因</th></tr></thead>
                  <tbody>
                    <tr v-for="it in items.slice(0,20)" :key="it.product_id">
                      <td>{{ it.product }}</td><td class="num">{{ fmt(it.forecast) }}</td><td class="num">{{ fmt(it.actual) }}</td>
                      <td class="num" :class="it.diff>0?'up':(it.diff<0?'down':'')">{{ it.diff>0?'+':'' }}{{ fmt(it.diff) }}</td>
                      <!-- v335：按钮级门禁 —— 偏差归因 = PUT /api/forecast/variance-attr ⇒ data/update
                           （用 :disabled 而非 v-if：当前归因值本身是用户要看的事实） -->
                      <td><select class="input" style="width:90px" :value="varAttrs[it.product_id]||''" :disabled="!canDo('data', 'update')" @change="saveVarAttr(it.product_id, $event.target.value)"><option value="">—</option><option v-for="c in varCauses" :key="c" :value="c">{{ c }}</option></select></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- P12-5 自然语言改单 -->
          <div v-if="nlOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="message"/> 自然语言改单</b><button class="imp-x" @click="nlOpen=false"><Icon name="close"/></button></div>
            <div class="nl-row">
              <input class="input" v-model="nlText" placeholder="如：A产品减10箱，因为竞品促销" style="flex:1" @keydown.enter="runNlEdit">
              <button class="btn btn-primary btn-sm" :disabled="nlLoading" @click="runNlEdit">解析</button>
            </div>
            <ul v-if="nlResult.length" class="push-list">
              <li v-for="(e,i) in nlResult" :key="i"><b>#{{ e.product_id }}</b> {{ e.delta>=0?'+':'' }}{{ e.delta }} 箱<button class="btn btn-ghost btn-xs" @click="applyNlEdit(e)">应用到网格</button></li>
            </ul>
            <div v-else class="hint">支持「X产品增/减N箱，因为…」式指令</div>
          </div>

          <!-- P12-6 一键凑单达返利 -->
          <div v-if="topupOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="sparkle"/> 凑单达返利</b><button class="btn btn-primary btn-xs" :disabled="!topupPlan.length" @click="applyTopup">一键凑单</button><button class="imp-x" @click="topupOpen=false"><Icon name="close"/></button></div>
            <ul v-if="topupPlan.length" class="push-list">
              <li v-for="t in topupPlan" :key="t.name"><b>{{ t.name }}</b> 差 ¥{{ fmt(t.gap) }} → 建议 +{{ t.add }} 箱 @¥{{ fmt(t.price) }}</li>
            </ul>
            <div v-else class="hint">无可达返利阈值的凑单项（先点「返利缺口」算缺口）</div>
          </div>

          <!-- P12-7 what-if 配方模拟 -->
          <div v-if="cmp2Open" class="info-panel">
            <div class="panel-hd"><b><Icon name="wizard"/> what-if 配方模拟</b><button class="imp-x" @click="cmp2Open=false"><Icon name="close"/></button></div>
            <div class="nl-row">
              <select class="input" v-model="cmpA"><option value="">配方A…</option><option v-for="t in tmplList" :key="t.name" :value="t.name">{{ t.name }}</option></select>
              <select class="input" v-model="cmpB"><option value="">配方B…</option><option v-for="t in tmplList" :key="t.name" :value="t.name">{{ t.name }}</option></select>
            </div>
            <table v-if="cmpDiff && cmpDiff.rows.length" class="tbl acc-tbl">
              <thead><tr><th>参数</th><th>{{ cmpDiff.aName }}</th><th>{{ cmpDiff.bName }}</th></tr></thead>
              <tbody><tr v-for="d in cmpDiff.rows" :key="d.key"><td>{{ d.key }}</td><td>{{ JSON.stringify(d.a) }}</td><td>{{ JSON.stringify(d.b) }}</td></tr></tbody>
            </table>
            <div v-else-if="cmpDiff" class="hint">两配方参数完全一致</div>
            <div v-else class="hint">选两个行业模板对比参数差异（差异将体现在预警/建议结果上）</div>
          </div>

          <!-- P13-8 供应商 PO 聚合 -->
          <div v-if="poOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="package"/> 供应商订单聚合</b><button class="btn btn-primary btn-xs" :disabled="poLoading" @click="loadPo">聚合</button><button class="btn btn-ghost btn-xs" :disabled="!poData" @click="poWriteback"><Icon name="link"/> 回写ERP</button><button class="imp-x" @click="poOpen=false"><Icon name="close"/></button></div>
            <div v-if="poLoading" class="hint">聚合中…</div>
            <div v-else-if="poData">
              <div v-for="g in poData.pos" :key="g.brand" class="var-cat">
                <div class="var-cat-hd">{{ g.brand }}（{{ g.lines.length }} 项）</div>
                <ul class="push-list"><li v-for="l in g.lines" :key="l.product_id">{{ l.name }} · {{ fmt(l.qty) }} 箱</li></ul>
              </div>
              <div class="imp-tip">按品牌(≈供货方)聚合。真实供应商主档需在商品主档补全。</div>
            </div>
            <div v-else class="hint">点「聚合」按当前网格生成采购单草稿</div>
          </div>

          <!-- P16-10 移动端预报录入（Web 侧闭环，复用 submitOrder） -->
          <div v-if="miniInputOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="smartphone"/> 小程序录单</b><button class="imp-x" @click="miniInputOpen=false"><Icon name="close"/></button></div>
            <div class="imp-tip">销售现场录单：选商品 + 数量，提交后在 Web 端「<Icon name="check"/> 审批」里实时可见。</div>
            <div class="mini-form">
              <select v-model="miniPid" class="input"><option value="">选商品…</option><option v-for="r in cross.rows" :key="r.product_id" :value="r.product_id">{{ r.name }}</option></select>
              <input :value="miniQty" type="text" inputmode="numeric" class="input" placeholder="数量(箱)" style="width:90px" @input="numInput($event, setMiniQty)">
              <input v-model="miniUnit" class="input" placeholder="单位" title="自动带出该商品的报单默认单位（商品档案 → 包装单位）；可手改" style="width:64px">
              <input v-model="miniNote" class="input" placeholder="备注(选填)">
              <!-- v335：按钮级门禁 —— 提交录单 = POST /api/forecast/orders ⇒ data/create -->
              <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="miniSaving" @click="submitMini">提交录单</button>
            </div>
            <div v-if="miniMsg" class="mini-msg">{{ miniMsg }}</div>
          </div>

          <!-- P14-1/2 时间序列预测 + 置信区间 -->
          <div v-if="tsOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="sparkle"/> 销量预测（时间序列 + 置信区间）</b><button class="imp-x" @click="tsOpen=false"><Icon name="close"/></button></div>
            <div v-if="tsLoading" class="imp-tip">预测中…</div>
            <div v-else-if="!tsItems.length" class="imp-tip">无历史销量，暂无法预测（需先产生实际销售数据）</div>
            <template v-else>
              <table class="acc-tbl">
                <thead><tr><th>商品</th><th class="num">预测</th><th class="num">95%区间</th><th class="num">可信度</th><th>方法</th></tr></thead>
                <tbody>
                  <tr v-for="t in tsItems" :key="t.product_id">
                    <td>{{ t.name }}</td>
                    <td class="num">{{ t.predicted == null ? '—' : t.predicted }}</td>
                    <td class="num">{{ t.low != null ? (t.low + '~' + t.high) : '—' }}</td>
                    <td class="num">{{ t.confidence != null ? (t.confidence + '%') : '—' }}</td>
                    <td>{{ t.method }}</td>
                  </tr>
                </tbody>
              </table>
              <button class="btn btn-primary btn-sm" :disabled="tsApplied" @click="applyTs">{{ tsApplied ? '已应用' : '应用到网格' }}</button>
            </template>
          </div>

          <!-- P14-3 节假日/促销日历因子 -->
          <div v-if="calOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="calendar"/> 节假日/促销日历因子</b><button class="imp-x" @click="calOpen=false"><Icon name="close"/></button></div>
            <div class="imp-tip">为节令/促销设置销量放大因子，一键叠加到当前网格预报量。</div>
            <div class="mini-form">
              <select v-model="calFactors.selected" class="input"><option value="">选因子…</option><option v-for="p in calPresets" :key="p" :value="p">{{ p }}</option></select>
              <input :value="calFactors.factors[calFactors.selected]" type="text" inputmode="decimal" class="input" placeholder="倍数" style="width:70px" :disabled="!calFactors.selected" @input="numInput($event, calFactors.factors, calFactors.selected)" @focus="setCalFactor(calFactors.selected)">
              <button class="btn btn-primary btn-sm" @click="applyCal">应用因子</button>
              <!-- v335：按钮级门禁 —— 日历因子 = PUT /api/forecast/calendar-factors ⇒ data/update -->
              <button class="btn btn-ghost btn-sm" :disabled="!canDo('data', 'update')" @click="saveCal">保存</button>
            </div>
            <div class="imp-tip">已设：<span v-for="(v,k) in calFactors.factors" :key="k" class="tag info">{{ k }} ×{{ v }}</span></div>
          </div>

          <!-- P14-4 滞销/临期反向预警 -->
          <div v-if="slowOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="trending-down"/> 滞销/临期反向预警（去库存）</b><button class="imp-x" @click="slowOpen=false"><Icon name="close"/></button></div>
            <div v-if="slowLoading" class="imp-tip">分析中…</div>
            <div v-else-if="!slowItems.length" class="imp-tip">未发现明显滞销/临期商品</div>
            <template v-else>
              <table class="acc-tbl">
                <thead><tr><th>商品</th><th class="num">90天销量</th><th class="num">库存</th><th class="num">临期天数</th><th>建议</th></tr></thead>
                <tbody>
                  <tr v-for="s in slowItems" :key="s.product_id">
                    <td>{{ s.name }}</td><td class="num">{{ s.sales_90d }}</td><td class="num">{{ s.inv_qty }}</td>
                    <td class="num">{{ s.expiry_days_left != null ? s.expiry_days_left : '—' }}</td>
                    <td>{{ s.suggestion }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
          </div>

          <!-- P15-5 采购单直发 -->
          <div v-if="po2Open" class="info-panel">
            <div class="panel-hd"><b><Icon name="receipt"/> 采购单直发</b><button class="imp-x" @click="po2Open=false"><Icon name="close"/></button></div>
            <div v-if="po2Loading" class="imp-tip">生成中…</div>
            <template v-else>
              <div v-if="po2Data" class="imp-tip">采购单 #{{ po2Data.id }} · 状态：{{ PO_STATUS_LABEL[po2Data.status] || '未确认' }} · {{ po2Data.total_lines }} 行</div>
              <table v-if="po2Data" class="acc-tbl">
                <thead><tr><th>品牌(供货方)</th><th>商品</th><th class="num">数量</th></tr></thead>
                <tbody>
                  <template v-for="g in po2Data.pos" :key="g.brand">
                    <tr v-for="l in g.lines" :key="l.product_id"><td>{{ g.brand }}</td><td>{{ l.name }}</td><td class="num">{{ l.qty }}</td></tr>
                  </template>
                </tbody>
              </table>
              <!-- v335：按钮级门禁 —— 直推供应商 = POST /api/forecast/purchase-order/push ⇒ data/create -->
              <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="!po2Data" @click="pushPo2">经连接器直推供应商</button>
            </template>
            <div v-if="po2List.length" class="imp-tip">历史采购单：<span v-for="o in po2List" :key="o.id" class="tag" :class="o.status==='pushed'?'ok':'info'">#{{ o.id }} {{ o.status === 'pushed' ? '已推送' : '未推送' }}</span></div>
          </div>

          <!-- P15-6 异常自愈闭环 -->
          <div v-if="healOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="settings"/> 异常修复闭环</b><button class="imp-x" @click="healOpen=false"><Icon name="close"/></button></div>
            <div v-if="healLoading" class="imp-tip">加载异常…</div>
            <div v-else-if="!healIssues.length" class="imp-tip">当前无待处理异常</div>
            <template v-else>
              <div v-for="it in healIssues" :key="it.id" class="heal-row" :class="it.severity">
                <div><b>{{ it.product }}</b> · <span class="sev-dot" :class="'sev-'+it.severity"></span>{{ it.issue }}</div>
                <div class="imp-tip">建议：{{ it.action }}</div>
                <div class="mini-form">
                  <span class="tag" :class="it.status==='resolved'?'ok':(it.status==='ack'?'info':'warn')">{{ HEAL_STATUS_LABEL[it.status] || '待处理' }}</span>
                  <!-- v335：按钮级门禁 —— 干预项回执 = POST /api/forecast/interventions ⇒ data/create -->
                  <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-xs" @click="setHeal(it.id,'ack')">已知悉</button>
                  <button v-if="canDo('data', 'create')" class="btn btn-primary btn-xs" @click="setHeal(it.id,'resolved')">标记已处理</button>
                </div>
              </div>
            </template>
          </div>

          <!-- P15-7 Hermes 深度联动 -->
          <div v-if="hermesOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="sparkle"/> AI 深度联动（异常根因分析）</b><button class="imp-x" @click="hermesOpen=false"><Icon name="close"/></button></div>
            <textarea v-model="hermesCtx" class="book-area" placeholder="描述预报/库存/销售异常，例如：A商品连续3周预测偏高20%，B商品临期积压…"></textarea>
            <div class="mini-form">
              <button class="btn btn-primary btn-sm" :disabled="hermesLoading" @click="runHermes">{{ hermesLoading ? '分析中…' : '让 AI 分析' }}</button>
            </div>
            <div v-if="hermesResult" class="imp-tip" style="white-space:pre-wrap">{{ hermesResult }}</div>
          </div>

          <!-- 列统计弹层 -->
          <div v-if="statsOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="bar-chart"/> 列统计 · {{ colStats && colStats.label }}</b><button class="imp-x" @click="statsOpen=false"><Icon name="close"/></button></div>
            <div v-if="colStats" class="stats-body">
              <template v-if="colStats.numeric">
                <div class="stat-row"><span>合计</span><b>{{ statFmt(colStats.key, colStats.sum) }}</b></div>
                <div class="stat-row"><span>平均值</span><b>{{ statFmt(colStats.key, colStats.avg) }}</b></div>
                <div class="stat-row"><span>最大值</span><b>{{ statFmt(colStats.key, colStats.max) }}</b></div>
                <div class="stat-row"><span>最小值</span><b>{{ statFmt(colStats.key, colStats.min) }}</b></div>
                <div class="stat-row"><span>数值个数</span><b>{{ colStats.count }}</b></div>
                <div class="stat-row"><span>空值个数</span><b>{{ colStats.empty }}</b></div>
              </template>
              <template v-else>
                <div class="stat-row"><span>非空个数</span><b>{{ colStats.count }}</b></div>
                <div class="stat-row"><span>空值个数</span><b>{{ colStats.empty }}</b></div>
                <div class="stat-row"><span>不同值数</span><b>{{ colStats.distinct }}</b></div>
                <div class="stat-row stat-sample"><span>示例</span><b>{{ colStats.sample }}</b></div>
              </template>
            </div>
          </div>

          <!-- P16-9 数据健康分 -->
          <div v-if="hsOpen" class="info-panel">
            <div class="panel-hd"><b><Icon name="lightbulb"/> 健康分（每个商品的评分）</b><button class="imp-x" @click="hsOpen=false"><Icon name="close"/></button></div>
            <div v-if="hsLoading" class="imp-tip">评分中…</div>
            <template v-else>
              <div class="imp-tip">平均健康分：<b>{{ hsAvg != null ? hsAvg : '—' }}</b>（网格中分&lt;60 的商品已标“健康分”图标）</div>
              <table class="acc-tbl">
                <thead><tr><th>商品</th><th class="num">健康分</th><th>缺失项</th></tr></thead>
                <tbody>
                  <tr v-for="h in hsItems" :key="h.product_id">
                    <td>{{ h.name }}</td>
                    <td class="num" :class="h.score<60?'sev-risk':(h.score<80?'sev-warn':'')">{{ h.score }}</td>
                    <td>{{ h.missing.join('、') || '完整' }}</td>
                  </tr>
                </tbody>
              </table>
            </template>
          </div>

          <!-- 右键上下文菜单 -->
          <div v-if="ctx.show" class="ctx-overlay" @click="closeCtx" @contextmenu.prevent="closeCtx"></div>
          <div v-if="ctx.show" class="ctx-menu" :style="ctxMenuStyle" ref="ctxMenuEl">
            <!-- v377：批量填入子模式**提到最前** —— 行轴菜单也要用它；留在下面的
                 v-else 分支里，行轴右键就永远打不开它。判定顺序固定：模式优先于轴。 -->
            <template v-if="ctxMode === 'fill' && selRange">
              <div class="ctx-ipt-row">
                <!-- ⚠️ `ctx-ipt-fill` 是刻意的**区分性类名**：同一个菜单里还有一个
                     `ctx-ipt`（超放量倍数阈值）。两者共用 `.ctx-ipt` 样式，
                     但在 DOM 层必须能分辨 —— 否则「Esc 退回菜单了吗」这类断言
                     会被阈值输入框误命中（v212 真机上就这么假绿过一次）。 -->
                <input ref="ctxFillInput" :value="ctxFillVal" class="ctx-ipt ctx-ipt-fill" type="text" inputmode="numeric" placeholder="填入选中区域的值…" @input="numInput($event, setFillVal)" @keyup.enter="applyCtxBatchFill" @keyup.esc="ctxMode = 'menu'">
                <span class="ctx-ipt-unit">{{ selSpanCount }} {{ selSpanUnit }}</span>
              </div>
              <div class="ctx-ipt-actions">
                <button class="btn-primary" @click="applyCtxBatchFill">填入</button>
                <button @click="ctxMode = 'menu'">取消</button>
              </div>
            </template>
            <!-- v377：行轴菜单（唯一入口 = openRowCtx）。
                 🔴 所有动作**复用既有的 ctx* 实现**，不另写一套「按行」的复制/清空/填充：
                    同一条规则两处实现，必然在某次改动后漂移成两个口径。
                 行数与被筛选隐藏的行数都写在菜单上 —— 看不到的行也要能被看见（不静默）。 -->
            <template v-else-if="ctx.type === 'row'">
              <div class="ctx-note">行选中 {{ ctxRows.length }} 行<template v-if="ctxRowFiltered">，其中 {{ ctxRowFiltered }} 行已被筛选隐藏</template></div>
              <button @click="ctxCopy"><Icon name="copy"/> 复制选中行（TSV）</button>
              <button @click="ctxCopyCsv"><Icon name="copy"/> 复制为 CSV</button>
              <button @click="ctxCopyMd"><Icon name="copy"/> 复制为 Markdown</button>
              <button @click="ctxExportSel"><Icon name="download"/> 导出选中行</button>
              <div class="ctx-sep"></div>
              <button @click="openCtxFill"><Icon name="edit"/> 批量填入相同值…<kbd>Ctrl+Enter</kbd></button>
              <button @click="ctxClear"><Icon name="backspace"/> 清空选中行<kbd>Delete</kbd></button>
              <div class="ctx-sep"></div>
              <button @click="ctxInsertRow(true)">↑ 在上方插入行</button>
              <button @click="ctxInsertRow(false)">↓ 在下方插入行</button>
              <button @click="ctxCopyRow"><Icon name="copy"/> 复制此行到下方</button>
              <button class="danger" @click="ctxDeleteRow"><Icon name="trash"/> 删除选中行（{{ ctxRows.length }} 行）</button>
              <div class="ctx-sep"></div>
              <button @click="ctxSetNote"><Icon name="edit"/> 本行加备注</button>
              <button v-if="store.canUseAi()" @click="ctxAskAi"><Icon name="sparkle"/> 让 AI 分析这行</button>
              <button v-if="ctxColOpsOk" @click="ctxColStats"><Icon name="list"/> 此列统计</button>
              <div class="ctx-sep"></div>
              <button @click="selAllRows"><Icon name="check"/> 全选所有行</button>
              <button @click="ctxCancelRowSel"><Icon name="close"/> 取消行选中<kbd>Esc</kbd></button>
            </template>
            <template v-else>
            <button @click="ctxSelectAll" title="选中全部可编辑单元格（商品档案 + 各报单单元数量），之后可复制 / 清空 / 批量填充（或按 Ctrl+A）"><Icon name="check"/> 全选编辑区域</button>
            <div class="ctx-sep"></div>
            <button class="ctx-paste" @click="ctxPaste"><Icon name="paste"/> 粘贴</button>
            <button @click="ctxCopy"><Icon name="copy"/> 复制选区</button>
            <!-- v212（P2-3）：批量填同值的入口 —— 子模式本体已提到菜单最前（v377：行轴也要用它）。
                 ⚠️ 这里必须是 v-if 而不是 v-else-if：它上面的子模式块已被搬走，
                    留 v-else-if 就成了悬空链（Vue 直接编译报错）。 -->
            <button v-if="ctxHasRangeSel" @click="openCtxFill"><Icon name="edit"/> 批量填入相同值…<kbd>Ctrl+Enter</kbd></button>
            <!-- v325（2026-09-29）：AI 入口按权限收窄。
                 右键菜单是**第三组入口**（顶部栏 / 命令面板之外的）——
                 漏了它就会出现「侧栏藏了、右键还能点」的假入口。
                 判据同其它处：`store.canUseAi()`（唯一定义处，见 `store/index.js`）。
                 ⚠️ 面板本体（`hermesOpen`）不必再判：它的唯一触发点就是本按钮
                    （`ctxAskAi()` 里 `hermesOpen.value = true`）。 -->
            <button v-if="store.canUseAi()" @click="ctxAskAi"><Icon name="sparkle"/> 让 AI 分析这行</button>
            <button v-if="ctxColOpsOk" @click="ctxColStats"><Icon name="list"/> 此列统计</button>
            <button v-if="ctxNumCell && ctxColOpsOk" @click="ctxFillSafety"><Icon name="sparkle"/> 按安全库存补齐</button>
            <button v-if="ctx.type === 'master' && ctx.key === 'name'" @click="ctxViewProfile"><Icon name="list"/> 查看商品档案</button>
            <div class="ctx-sep"></div>
            <button @click="ctxInsertRow(true)">↑ 在上方插入行</button>
            <button @click="ctxInsertRow(false)">↓ 在下方插入行</button>
            <button v-if="ctx.type !== 'body'" @click="ctxFillDown">↓ 向下填充</button>
            <button v-if="ctx.type !== 'body'" @click="ctxFillRight">→ 向右填充</button>
            <button class="danger" @click="ctxDeleteRow"><Icon name="trash"/> 删除此行</button>
            <template v-if="ctx.type !== 'body'">
            <div class="ctx-sep"></div>
            <template v-if="ctx.type === 'qty' && ctxColOpsOk">
              <button @click="ctxInsertCol(true)">← 在左侧插入列</button>
              <button @click="ctxInsertCol(false)">→ 在右侧插入列</button>
              <button class="danger" @click="ctxDeleteCol"><Icon name="trash"/> 删除此列</button>
            </template>
            <!-- v653：主档单元格右键也支持插列（复用表头插入列表单）。冻结列区不可插。 -->
            <template v-else-if="ctx.type === 'master'">
              <template v-if="!FROZEN_COLS.includes(ctx.key)">
                <button @click="ctxOpenHdrInsert(true)">← 在左侧插入列</button>
                <button @click="ctxOpenHdrInsert(false)">→ 在右侧插入列</button>
              </template>
              <button v-if="ctx.deletable" class="danger" @click="ctxDeleteCol"><Icon name="trash"/> 删除此列</button>
              <div v-else class="ctx-note">该主档列不可删除（可经列配置隐藏）</div>
            </template>
            </template>
            <div class="ctx-sep"></div>
            <button @click="ctxClear"><Icon name="backspace"/> {{ ctxClearLabel }}<kbd v-if="ctxHasRangeSel">Delete</kbd></button>
            <button @click="ctxSetNote"><Icon name="edit"/> 本行加备注</button>
            <button @click="ctxCopyRow"><Icon name="copy"/> 复制此行到下方</button>
            <button @click="ctxCopyCsv"><Icon name="copy"/> 复制为 CSV</button>
            <button @click="ctxCopyMd"><Icon name="copy"/> 复制为 Markdown</button>
            <button @click="ctxExportSel"><Icon name="download"/> 导出选中行</button>
            <div class="ctx-sep"></div>
            <button :class="{ 'ctx-on': condWarnOn }" @click="toggleCondWarn"><span class="st-dot"></span><Icon v-if="condWarnOn" name="check"/> 高亮库存&lt;安全库存</button>
            <!-- v212（P2-2）：软警告（黄角标）的两个分档开关 + 倍数阈值。
                 与上一行 `.ctx-on` 的既有范式一致（点击即切换 + 打勾）。
                 ⚠️ 阈值做成输入框而不是常量：经销商口味不同（有人 3 倍就慌、有人 10 倍才算异常），
                    写死等于每个租户都得改代码。落 localStorage，随租户/浏览器生效。 -->
            <button :class="{ 'ctx-on': softWarnCfg.missOn }" @click="toggleSoftWarn('miss')"><Icon v-if="softWarnCfg.missOn" name="check"/> 疑漏订角标（已报单 · 本项漏了）</button>
            <button :class="{ 'ctx-on': softWarnCfg.overOn }" @click="toggleSoftWarn('over')"><Icon v-if="softWarnCfg.overOn" name="check"/> 疑超放量角标（≥ 上期几倍）</button>
            <div v-if="softWarnCfg.overOn" class="ctx-ipt-row">
              <span class="ctx-ipt-unit">超放量倍数</span>
              <input :value="softWarnCfg.overRatio" class="ctx-ipt" type="text" inputmode="numeric" style="width:76px" @input="numInput($event, softWarnCfg, 'overRatio', true); saveSoftWarnCfg()">
              <span class="ctx-ipt-unit">倍</span>
            </div>
            <div class="ctx-sep"></div>
            <button :disabled="!canUndo" @click="undo"><Icon name="undo"/> 撤销</button>
            <button :disabled="!canRedo" @click="redo"><Icon name="redo"/> 重做</button>
            <!-- v219 打磨②：撤销栈可见 —— 一步步盲退不知道退到哪，点这里看改了哪些、直接退到某一步 -->
            <button :disabled="!undoStack.length" @click="undoPanelOpen = true" title="查看改动记录，可直接回退到某一步"><Icon name="history"/> 改动记录</button>
            </template>
          </div>
        </div>
        <!-- v653：列头右键菜单**移出编辑态 .grid-area** —— 默认只读视图也要能右键看列菜单
             （只读态给视图级操作 + 一句「增删列请先改单」引导，不做假旋钮）。
             .ctx-menu/.ctx-overlay 是 position:fixed，不依赖所在容器 ⇒ 移出不影响定位与样式。 -->
        <div v-if="hdrCtx.show" class="ctx-overlay" @click="closeHdrCtx" @contextmenu.prevent="closeHdrCtx"></div>
          <div v-if="hdrCtx.show" class="ctx-menu" :class="{ 'ctx-fx-menu': hdrCtx.mode === 'excel' }" :style="hdrCtxStyle">
            <!-- 内联：重命名 -->
            <template v-if="hdrCtx.mode === 'rename'">
              <div class="ctx-ipt-row">
                <input ref="hdrRenameInput" v-model="hdrRenameVal" class="ctx-ipt" :placeholder="hdrCtx.type === 'qty' ? '客户/单元名称' : '列名称'" @keyup.enter="applyHdrRename" @keyup.esc="hdrCtx.mode='menu'">
              </div>
              <div class="ctx-ipt-actions">
                <button class="btn-primary" @click="applyHdrRename">确认</button>
                <button @click="hdrCtx.mode='menu'">取消</button>
              </div>
            </template>
            <!-- 内联：插入列（v653：带位置 —— 左/右侧由点中的菜单项决定） -->
            <template v-else-if="hdrCtx.mode === 'add'">
              <div class="ctx-note">将插入到「{{ colLabel(hdrCtx.key, hdrCtx.type, hdrCtx.ui) }}」{{ hdrAddSide === 'left' ? '左侧' : '右侧' }}</div>
              <div class="ctx-ipt-row">
                <input ref="hdrAddInput" v-model="hdrAddName" class="ctx-ipt" :placeholder="hdrCtx.type === 'qty' ? '客户/单元名称' : '新列名称'" @keyup.enter="applyHdrAdd" @keyup.esc="hdrCtx.mode='menu'">
                <select v-if="hdrCtx.type === 'master'" v-model="hdrAddType" class="ctx-sel">
                  <option value="text">文本</option>
                  <option value="num">数字</option>
                </select>
              </div>
              <div class="ctx-ipt-actions">
                <!-- v335：按钮级门禁 —— 新增自定义列 = POST /api/forecast/columns ⇒ data/create。
                     v653：客户列（qty）是网格内编辑、不走上表接口，故不套 data/create（与单元格右键插列同口径）。 -->
                <button v-if="hdrCtx.type === 'qty' || canDo('data', 'create')" class="btn-primary" @click="applyHdrAdd">确认</button>
                <button @click="hdrCtx.mode='menu'">取消</button>
              </div>
            </template>
            <!-- 主菜单 -->
            <template v-else-if="hdrCtx.mode === 'menu'">
              <!-- v377：列轴选中时的批量块。单列 / 未选中时给一条「选中整列」——
                   让「表头能选整列」这件事在菜单里也说得出来（不只靠试）。
                   v653：列选中/批量清空是**改单态**语义（只读态没有可编辑选区）⇒ 只读态不显示，避免假控件。 -->
              <template v-if="editMode">
                <template v-if="hdrColSelOn">
                  <div class="ctx-note">列选中 {{ hdrSelCount }} 列</div>
                  <button @click="hdrColCopy"><Icon name="copy"/> 复制选中列</button>
                  <button @click="hdrColClear"><Icon name="backspace"/> 清空选中列<kbd>Delete</kbd></button>
                  <div class="ctx-sep"></div>
                </template>
                <template v-else>
                  <button @click="hdrColSelect"><Icon name="check"/> 选中整列</button>
                  <div class="ctx-sep"></div>
                </template>
              </template>
              <template v-if="hdrCtx.type === 'master' || hdrCtx.type === 'qty'">
                <!-- v653：列**结构编辑**（改字段 / 插入列 / 删除列）只在改单态生效；
                     只读态给一句明确指引，不做「点了没反应」的假旋钮。视图级操作（统计/筛选/排序/隐藏/冻结/列宽）下方照常可用。 -->
                <template v-if="editMode">
                  <button v-if="hdrCtx.key !== 'name'" @click="startHdrRename"><Icon name="edit"/> 修改字段</button>
                  <!-- 插入列带位置。冻结列区（FROZEN_COLS）是渲染期强制归位的不变区，不能在其内部插列。 -->
                  <template v-if="hdrCtx.type === 'master' && FROZEN_COLS.includes(hdrCtx.key)">
                    <button @click="startHdrAdd('right')"><Icon name="plus"/> 新增列（冻结列之后）</button>
                  </template>
                  <template v-else>
                    <button @click="startHdrAdd('left')"><Icon name="plus"/> ← 在左侧插入列</button>
                    <button @click="startHdrAdd('right')"><Icon name="plus"/> → 在右侧插入列</button>
                  </template>
                  <!-- v335：按钮级门禁 —— 删除自定义列 = DELETE /api/forecast/columns/{key} ⇒ data/delete -->
                  <button v-if="hdrCtx.key !== 'name' && (hdrCtx.type === 'qty' || canDeleteMaster(hdrCtx.key)) && canDo('data', 'delete')" class="danger" @click="hdrDeleteCol"><Icon name="close"/> 删除列</button>
                  <div v-if="hdrCtx.key !== 'name' && hdrCtx.type === 'master' && !canDeleteMaster(hdrCtx.key)" class="ctx-note">该主档列不可删除（可在列设置中隐藏）</div>
                </template>
                <!-- v740：原来这里只有一句灰字「增删列 / 改字段请先点上方『改单』进入编辑态」——
                     **纯文字、点了没反应**，而用户眼里"这一列就在这儿、菜单里却没有删除项"
                     ⇒ 报「这一列为什么删不掉」（2026-11-03 报障）。改成**可点入口**，
                     直接把用户送到能做这件事的地方；权限不够才保留纯说明（不放假旋钮）。 -->
                <template v-else>
                  <!-- v874：查看态列头的 ＋ 按钮移除后，这里补上**唯一**的新增列入口。
                       动作复用 quickAddCol（先 enterEdit 再弹内联新增表单），不另写一套进编辑逻辑；
                       期次关闭 / 无开放期次 / 无写权限三类闸门由 enterEdit 自己 toast 说明。
                       ⚠️ 只放在 !editMode 分支：改单态菜单上方已有「在左/右侧插入列」两条，不重复造入口。
                       筛选入口本就在下面（startHdrFilter），无需新增 —— 同一份 Excel 面板、口径零变化。
                       ⚠️ v875：改单态列头的 ＋ 与漏斗也已移除 ⇒ 上面 editMode 分支的两条插列项 +
                       下面的「筛选…」就是两态共用的全部入口，本分支不因 v875 增加任何项。 -->
                  <button @click="hdrAddColFromCtx($event)"><Icon name="plus"/> 新增一列…</button>
                  <button v-if="canDo('data', 'delete')" @click="hdrGoEditForStructural"><Icon name="edit"/> 去改单里删列 / 改字段</button>
                  <div class="ctx-note">结构编辑只在改单态生效：新增列会先进改单再填列名；删列在改单态列头右键的「删除列」。<b>再点「保存」才真正生效</b>。</div>
                </template>
                <div class="ctx-sep"></div>
                <button @click="hdrColStats"><Icon name="list"/> 列统计</button>
                <button @click="startHdrFilter"><Icon name="filter"/> {{ cfHas(hdrCtx.key, hdrCtx.type) ? '修改筛选…' : '筛选…' }}</button>
                <div class="ctx-sep"></div>
                <template v-if="hdrCtx.type === 'master' && groupableCol(hdrCtx.key)">
                  <button @click="hdrGroupBy"><Icon name="sort"/> 按此列分组小计</button>
                </template>
                <button @click="hdrCopyName"><Icon name="copy"/> 复制列名</button>
                <button @click="startHdrWidth"><Icon name="edit"/> 设置列宽…</button>
                <div v-if="groupBy !== 'none'" class="ctx-sep"></div>
                <button v-if="groupBy !== 'none'" @click="groupBy = 'none'"><Icon name="close"/> 取消分组</button>
                <div class="ctx-sep"></div>
                <button @click="sortByCol('asc')"><Icon name="chevron-down"/> 按此列升序</button>
                <button @click="sortByCol('desc')"><Icon name="chevron-down"/> 按此列降序</button>
                <template v-if="hdrCtx.type === 'master' && hdrCtx.key !== 'name'">
                  <div class="ctx-sep"></div>
                  <button @click="hdrHideCol"><Icon name="close"/> 隐藏此列</button>
                  <!-- v184：固定列不给「冻结此列」开关 —— 它本来就一直冻结，摆一个点了没有变化的
                       按钮就是假旋钮（用户会当成 bug）。改成一句状态说明。 -->
                  <button v-if="!FROZEN_COLS.includes(hdrCtx.key)" @click="hdrFreezeCol"><Icon name="cross"/> {{ frozenExtra === hdrCtx.key ? '取消冻结此列' : '冻结此列' }}</button>
                  <span v-else class="ctx-note">固定列（始终冻结，无需设置）</span>
                </template>
              </template>
              <template v-else>
                <button @click="hdrColStats"><Icon name="list"/> 列统计</button>
                <button @click="startHdrFilter"><Icon name="filter"/> {{ cfHas(hdrCtx.key, hdrCtx.type) ? '修改筛选…' : '筛选…' }}</button>
                <button @click="hdrCopyName"><Icon name="copy"/> 复制列名</button>
                <button @click="startHdrWidth"><Icon name="edit"/> 设置列宽…</button>
                <div class="ctx-note">系统列，不支持字段编辑/增删<span v-if="hdrCtx.key === 'ai' || hdrCtx.key === 'price'">；显示 / 隐藏在「列设置」里</span></div>
              </template>
            </template>
            <!-- v666：Excel 式筛选面板（替换原「筛选此列…包含」与「唯一值筛选」两个内联态） -->
            <template v-else-if="hdrCtx.mode === 'excel'">
              <div class="ctx-fx-hd">
                <span class="ctx-fx-title">筛选「{{ colLabel(fxKey, fxType, -1) }}」</span>
                <button class="ctx-fx-x" title="关闭（筛选已实时生效）" aria-label="关闭筛选面板" @click="closeHdrCtx"><Icon name="close"/></button>
              </div>
              <div class="ctx-ipt-row">
                <input v-model="fxSearch" class="ctx-ipt" placeholder="搜索值…" aria-label="搜索值">
              </div>
              <!-- 值清单：fxOp='in' 时生效；选了条件运算符则整段让位（Excel 同语义）。
                   v667：**勾选即生效** —— 没有「应用」按钮，勾完直接关掉就是结果。 -->
              <template v-if="fxOp === 'in'">
                <div class="ctx-fx-tools">
                  <label class="ctx-uniq-all">
                    <!-- v668：部分勾选时必须显示「半选」——只看 :checked 的话，撤掉 30 个里的 1 个
                         也和「一个都没勾」长得一模一样，用户会误以为自己已经清空了。
                         v705（合并）：改用全站共享件 `SelectAllCheckbox`（v671）。手写三态是
                         `tests/select-all.contract.mjs` 明令禁止的第二套实现，而且迟早会踩回
                         pre-click activation 那个坑（勾选态与真实集合永久相反，只有重建节点才对齐）。 -->
                    <SelectAllCheckbox :checked="fxAllOn()" :indeterminate="fxChecked.length > 0 && !fxAllOn()"
                                       :disabled="!fxVals.length" :count="fxVals.length" unit="个值"
                                       tip="全选/取消全选当前列出的值" @toggle="fxToggleAll" /> 全选
                  </label>
                  <button class="ctx-fx-link" @click="fxClearSel">清空选择</button>
                  <span class="ctx-fx-cnt">{{ fxChecked.length }} / {{ fxVals.length }}</span>
                </div>
                <div class="ctx-uniq-list ctx-fx-list">
                  <label v-for="v in fxValsShown" :key="v" class="ctx-uniq-item">
                    <input type="checkbox" :checked="fxChecked.includes(v)" @change="fxToggleVal(v)">
                    <span class="ctx-uniq-val">{{ fxLabel(v) }}</span>
                  </label>
                  <div v-if="!fxValsShown.length" class="ctx-note">没有匹配的值</div>
                </div>
                <div v-if="!fxChecked.length" class="ctx-fx-warn">一个值都没勾 ⇒ 表格现在是空的。勾回任意值即可恢复。</div>
              </template>
              <!-- v667：条件筛选降为**二级折叠**（Excel 的「数字筛选」同理）——
                   默认只看到勾选清单，需要「>、介于、包含」时再展开；展开后要填值，所以这里保留「应用条件」。 -->
              <div class="ctx-fx-cond">
                <button class="ctx-fx-cond-hd" @click="fxCondOpen = !fxCondOpen">
                  <span>条件筛选</span>
                  <span v-if="fxOp !== 'in'" class="ctx-fx-cond-on">{{ CF_OP_TEXT[fxOp] }}</span>
                  <Icon :name="fxCondOpen ? 'chevron-down' : 'chevron-right'"/>
                </button>
                <template v-if="fxCondOpen">
                  <div class="ctx-ipt-row">
                    <select v-model="fxOp" class="ctx-sel" aria-label="条件筛选" @change="onFxOpChange">
                      <option value="in">（改回按勾选的值）</option>
                      <option value="contains">包含</option>
                      <option value="notContains">不包含</option>
                      <option value="startsWith">开头是</option>
                      <option value="endsWith">结尾是</option>
                      <option value="eq">等于</option>
                      <option value="neq">不等于</option>
                      <option value="blank">为空</option>
                      <option value="notBlank">非空</option>
                      <option value="gt">大于</option>
                      <option value="gte">大于等于</option>
                      <option value="lt">小于</option>
                      <option value="lte">小于等于</option>
                      <option value="between">介于</option>
                    </select>
                  </div>
                  <div v-if="fxOp !== 'in' && fxOp !== 'blank' && fxOp !== 'notBlank'" class="ctx-ipt-row">
                    <input v-model="fxA" class="ctx-ipt" :placeholder="fxNumOps ? '数值' : '条件值'" @keyup.enter="applyColFilter">
                    <template v-if="fxOp === 'between'">
                      <span class="ctx-ipt-unit">~</span>
                      <input v-model="fxB" class="ctx-ipt" placeholder="数值" @keyup.enter="applyColFilter">
                    </template>
                  </div>
                  <div class="ctx-ipt-actions">
                    <button class="btn-primary" :disabled="fxOp === 'in'" @click="applyColFilter">应用条件</button>
                    <button v-if="fxOp !== 'in'" @click="fxResetCond">改回勾选</button>
                  </div>
                </template>
              </div>
              <div class="ctx-ipt-actions ctx-fx-foot">
                <button class="btn-primary" @click="closeHdrCtx">完成</button>
                <button v-if="cfHas(fxKey, fxType)" @click="clearThisColFilter">清除此列筛选</button>
              </div>
            </template>
            <!-- 内联：精确列宽 -->
            <template v-else-if="hdrCtx.mode === 'width'">
              <div class="ctx-ipt-row">
                <input :value="hdrWidthVal" class="ctx-ipt" type="text" inputmode="numeric" style="width:90px" @input="numInput($event, setHdrWidth)" @keyup.enter="applyHdrWidth" @keyup.esc="hdrCtx.mode='menu'"> <span class="ctx-ipt-unit">px</span>
              </div>
              <div class="ctx-ipt-actions">
                <button class="btn-primary" @click="applyHdrWidth">应用</button>
                <button @click="hdrCtx.mode='menu'">取消</button>
              </div>
            </template>
          </div>

        <!-- v584：底部汇总条（.pin）已移入上方的 `.grid-area` 内部，全屏时也可见。 -->

        <!-- Q12：进入编辑要拉全量商品主档，原实现期间白屏无反馈 -->
        <div v-if="editMode && loadingEdit" class="tbl-state tbl-skeleton" aria-busy="true" aria-label="编辑网格加载中">
          <div class="sk-row" v-for="n in 8" :key="n"><span class="sk-bar" v-for="m in 6" :key="m"></span></div>
        </div>
        <!-- v603：本块现在只剩「草稿恢复 / 保存失败」两条告示（快捷键说明已挪到页脚）。
             故判据带上内容存在性 —— 否则无告示时会剩一条空的虚线分隔条（`.edit-hint` 带 border-top）。 -->
        <div v-if="editMode && (draftRestored || saveFailed)" class="edit-hint">
          <!-- v584：汇总行 `.edit-summary`（含口径自证注释）已移入上方 `.grid-area` 内，
               与只读态的 `.pin` 同一处理，全屏改单时也可见。 -->
          <!-- Q14：如实写明恢复范围，不再笼统称「已恢复未完成数据」（原实现只恢复数量，用户被误导以为全保住了） -->
          <div v-if="draftRestored" class="draft-banner">
            <Icon name="alert-triangle"/> 已从本地草稿恢复：数量 <b>{{ (draftRestoreInfo && draftRestoreInfo.qty) || 0 }}</b> 行 ·
            商品资料改动 <b>{{ (draftRestoreInfo && draftRestoreInfo.master) || 0 }}</b> 行 ·
            本地新增 <b>{{ (draftRestoreInfo && draftRestoreInfo.added) || 0 }}</b> 行（共 {{ cross.rows.length }} 行），「保存」后自动清除；
            <button class="link-btn" @click="clearDraft()">放弃草稿</button>
          </div>
          <!-- Q26/Q27：保存失败分流提示 + 部分成功告知 + 重试入口 -->
          <div v-if="saveFailed" class="save-fail-banner">
            <b><Icon name="alert-triangle"/> 上次保存失败（{{ saveFailed.kind }}）</b>
            <span v-if="saveFailed.prodDone" class="sf-partial">商品资料已保存，数量未保存，请重试</span>
            <span class="sf-msg">{{ saveFailed.msg }}</span>
            <span class="sf-time">{{ saveFailed.at }}</span>
            <!-- v335：按钮级门禁 —— 重试保存 = 同一次 POST /api/forecast-submissions/save-matrix ⇒ data/create -->
            <button class="btn btn-xs btn-primary" :disabled="saveDisabled"
                    :title="saveGateHint || (periodLocked ? lockHint : (closedEditMode ? '本期次已关闭 · 你以管理者身份改单，保存后会在通知中心留痕' : (noOpenPeriod ? saveBlockedReason : '重新提交本次保存')))" @click="saveEdits">重试保存</button>
          </div>
          <!-- v603：快捷键说明入口已挪到页脚 `.edit-summary`（KbdHelp 组件）——
               原来在这里独占一行、展开还把表体顶上去，且全屏改单时被全屏层遮住。 -->
        </div>
      </div>
    </div>

    <!-- v912：原「报单草稿」面板（逐单补录视图）整体下线。
         删除依据：三个写库点 `forecast_orders` / `forecast_audit_decisions` /
         `products.alias` 生产实测**全 0 行**（上线以来零使用）；且它展示的
         库存 / 日均 / 建议下单量在「补货建议」审核台（AuditPanel）里都有，
         那边是**全期次全 SKU**，比手工搜索几个商品更全。
         ⚠️ 审核台、厂家返利、补货建议按钮**均不受影响**，它们走 /audit-period、
            /audit-period/adopt、/rebate-summary，与本面板无关。 -->
    <!-- 返利冲刺看板已前置到本期预报顶部（view-seg 之前） -->

    <!-- 厂家返利汇总（v160：标题原「厂家返利达成」→「厂家返利」。本表数据来自 rebate_contracts
         + purchase_orders（目标额 / 已采额 / 达成率），是**合同采购进度**，不是「达成填报」里
         人工或 Hermes 回写的实际返利金额 —— 叫「实际返利」会指鹿为马，故只去掉与全站重名的
         「达成」二字，「达成率」列按指标名保留。 -->
    <div class="card rebate-section" style="margin-top:var(--sp-4)" v-if="rebateSummary.length">
      <div class="panel-hd"><b><Icon name="coins"/> 厂家返利</b><span class="tag info">{{ rebateSummary.length }} 个合同</span></div>
      <div class="table-wrap">
        <table class="tbl">
          <thead>
            <tr><th>合同ID</th><th>供应商</th><th>年度</th><th class="num">目标额</th><th class="num">已采额</th><th class="num">达成率</th><th>返利比例</th><th>进度</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in rebateSummary" :key="r.contract_id">
              <td>#{{ r.contract_id }}</td>
              <td>{{ r.contact_name || '供应商#' + r.contact_id }}</td>
              <td>{{ r.year }}</td>
              <td class="num">¥{{ fmt(r.target_amount) }}</td>
              <td class="num">¥{{ fmt(r.bought_amount) }}</td>
              <td class="num"><b :class="achClass(r.achievement)">{{ r.achievement != null ? Math.round(r.achievement * 100) + '%' : '—' }}</b></td>
              <td>{{ r.rebate_pct ? (r.rebate_pct * 100).toFixed(1) + '%' : '—' }}</td>
              <td style="min-width:100px">
                <div class="progress" :class="achProgressClass(r.achievement)">
                  <i :style="{width: Math.min(100, (r.achievement || 0) * 100) + '%'}"></i>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    </template>

    <ForecastHistory v-if="activeTab === 'history'" :key="historyKey" @view="onViewHistory" @delete="onHistoryDelete" @close="onHistoryClose" @reopen="onHistoryReopen" @unlock="onHistoryUnlock" @push="onHistoryPush" @rename="openPeriodEdit" @copy="openPeriodCopy" @void="onHistoryVoid" />

    <!-- 🔴 v424（2026-10-10）：「报单配置」由**一张长页面**拆成**四张独立子页** ——
         原先它把「运行参数」（报单自动化 / 报单提醒设置 / 模板参数）压在上半屏、
         把「报单对象」列表压在下半屏 ⇒ 首屏放不下全部配置项，用户必须上翻才能看全。
         现在四条各自成一页、各自是一个标签（`?tab=` 四个取值），入口在侧栏
         「预报订单管理 › 报单配置」那一列（`Shell.vue::NAV`）。
         ⚠️ 四条的**归属没有变**：`config` 仍是「报单对象」（原档案管理独立页的主体，
            也是旧深链 `?tab=config` 的落点 —— `ProductTarget` / `EmployeeArchive`
            的「去修配置」按钮都指它），三条新键只是把原先同页的三块拆出来。
         ⚠️ 页内没有第二份入口（v405 起本页页签条已退役）—— 少一条就等于把那个子页
            关在门外。加/删任何一条都要同步 `TAB_KEYS`、`SUB_TITLES['/forecast']` 与 `NAV`。 -->
    <!-- 报单对象（原档案管理独立页，v265 整合为标签页；v424 起 = 「报单配置」的第 1 个子页） -->
    <div v-if="activeTab === 'config'" class="rcfg-obj">
      <ReportMapping />
    </div>

    <!-- 报单自动化（v242 迁入；v424 由「运行参数」区拆出为独立子页） -->
    <div v-else-if="activeTab === 'config-auto'">
      <AutoPeriodBlock />
      <!-- v765：品牌报单日（总开关 + 预览矩阵）。
           🔴 刻意**不新增子页**：加子页要同步 `TAB_KEYS` / `SUB_TITLES` / `NAV` 三处，
              漏一处就把新页关在门外（v405 的教训）。这块与「报单自动化」同一语义族
              （都回答"什么时候能报单"），挂在同一子页里最自然。 -->
      <BrandWindowCard />
    </div>

    <!-- 报单提醒设置（v2026-09-23 从设置页迁入；v424 拆出为独立子页） -->
    <div v-else-if="activeTab === 'config-remind'">
      <ReminderConfig />
    </div>

    <!-- 模板参数（v160；v424 拆出为独立子页，卡片本体已抽到 components/forecast/TemplateParams.vue） -->
    <div v-else-if="activeTab === 'config-template'">
      <TemplateParams />
    </div>

    <!-- 商品目标（v265：原侧栏独立页，收进本页当第 4 个页签）
         v-if 切换 ⇒ 每次切回来都会重新挂载 ⇒ onMounted 里的 loadAudit() 自动重跑，
         「报单配置」改完切回来，顶部那条映射告警会自己消失（不需要手动刷新）。 -->
    <div v-if="activeTab === 'target'" class="target-panel">
      <ProductTarget />
    </div>

    <!-- 删除期次确认弹窗（置于 root 模板内、始终渲染，确保 summary 与 history 两个入口都能唤起） -->
    <Teleport to="body">
      <Transition name="fade"><div v-if="delOpen" class="imp-overlay" @click="delOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="delOpen" class="imp-modal del-modal">
          <div class="imp-hd"><b>删除期次</b><button class="imp-x" @click="delOpen = false"><Icon name="close"/></button></div>
          <div class="imp-body">
            <p class="imp-tip warn-text">确认删除期次「{{ delTarget && delTarget.name }}」？该期次及其全部报单、订单、审核定稿、付款记录将一并删除，<b>且不可恢复</b>。</p>
            <div class="del-actions">
              <button class="btn btn-ghost" @click="delOpen = false">取消</button>
              <button class="btn btn-danger" :disabled="deleting" @click="confirmDelete">{{ deleting ? '删除中…' : '确认删除' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v213-B1 并发编辑冲突（乐观锁 409）：
         为什么必须有这个对话框，而不是「保存失败」一句话 ——
         它要回答的是三个不同的问题，缺一个用户就无从下手：
           ① 发生了什么？  → 本期在你打开之后被别人改过（谁、什么时候，都写出来）
           ② 我的改动怎么了？→ **没保存**（不是系统坏了），屏幕上这一份还是你改的
           ③ 我该怎么做？  → 两个出口（重新载入看对方的 / 坚持用我这份覆盖），用户自己选
         ⚠️ 不自动替用户选：「覆盖」会抹掉别人的录入，「放弃」会丢掉用户自己的录入 ——
            两条都不可逆，必须问一次。默认焦点给「重新载入」（更安全的那个）。 -->
    <Teleport to="body">
      <Transition name="fade"><div v-if="conflictInfo" class="imp-overlay" @click="conflictInfo = null"></div></Transition>
      <Transition name="pop">
        <div v-if="conflictInfo" class="imp-modal del-modal">
          <div class="imp-hd"><b>本期数据已被别人修改</b><button class="imp-x" @click="conflictInfo = null"><Icon name="close"/></button></div>
          <div class="imp-body">
            <p class="imp-tip warn-text">
              你打开这张表之后，<b>{{ conflictInfo.by || '其他人' }}</b> 在
              <b>{{ conflictInfo.at || '刚才' }}</b> 也保存了本期数据，两边改的不是同一份。
              为避免把对方的改动直接盖掉，<b>这次保存没有执行</b> —— 你屏幕上改的内容还在。
            </p>
            <p class="imp-tip">
              选「重新载入最新数据」会看到对方存进去的内容，但<b>你这次未保存的改动会丢失</b>；
              选「用我这份覆盖」会把对方存进去的内容换成你屏幕上的这一份。
            </p>
            <div class="del-actions">
              <button class="btn btn-ghost" @click="conflictInfo = null">先不处理</button>
              <!-- v335：按钮级门禁 —— 「用我这份覆盖」最终仍走 saveEdits ⇒ data/create -->
              <button class="btn btn-ghost" :disabled="savingEdit || !canSaveMatrix" @click="conflictOverride">用我这份覆盖</button>
              <button class="btn btn-primary" :disabled="savingEdit || loadingEdit" autofocus @click="conflictReload">{{ loadingEdit ? '载入中…' : '重新载入最新数据' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v219 打磨②：改动记录（撤销栈可见）。一步步盲退不知道退到哪，这里列出改过什么、可直接退到某一步 -->
    <Teleport to="body">
      <Transition name="fade"><div v-if="undoPanelOpen" class="imp-overlay" @click="undoPanelOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="undoPanelOpen" class="imp-modal del-modal">
          <div class="imp-hd"><b>改动记录</b><button class="imp-x" @click="undoPanelOpen = false"><Icon name="close"/></button></div>
          <div class="imp-body">
            <p class="imp-tip">共 <b>{{ undoStack.length }}</b> 步可撤销（新的在上）。点某一条 = 回退到这一步<b>之前</b>。</p>
            <div v-if="undoShown.length" class="undo-list">
              <button v-for="it in undoShown" :key="it.i" class="undo-item" @click="undoUpto(it.i)">
                <span class="undo-idx">{{ it.i + 1 }}</span>
                <span class="undo-label">{{ it.label }}</span>
              </button>
            </div>
            <p v-else class="imp-tip">还没有任何改动。</p>
            <div class="del-actions">
              <button class="btn btn-ghost" @click="undoPanelOpen = false">关闭</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v180 改期次弹窗（仅 open 期次可改；入口在「历史期次」页每行 + 未来可复用）
         为什么需要它：期次此前没有「改名」路径，名字打错只能「关闭 → 删除」，
         而删除会级联清掉该期全部报单/明细/定稿/付款/订单。 -->
    <Teleport to="body">
      <Transition name="fade"><div v-if="peOpen" class="imp-overlay" @click="peOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="peOpen" class="imp-modal pe-modal">
          <div class="imp-hd"><b>修改期次</b><button class="imp-x" @click="peOpen = false"><Icon name="close"/></button></div>
          <div class="imp-body">
            <p class="imp-tip">没改动的项会保持原样。<b>改动期次窗口会改变该期的达成 / 返利归属口径</b>，所以每一次改动都会记入修改日志。</p>
            <div class="pe-grid">
              <label>期次名称</label>
              <input v-model="pe.name" class="input" placeholder="如 11月7日报单 · 11月11日到货">
              <label>下单开始</label>
              <input v-model="pe.order_start" class="input" type="date" @input="markPeTouched('order_start')">
              <label>下单截止</label>
              <input v-model="pe.order_end" class="input" type="date" @input="markPeTouched('order_end')">
              <label>预计到货</label>
              <input v-model="pe.arrival" class="input" type="date" @input="markPeTouched('arrival')">
            </div>
            <!-- v803：历史期次原名不动（老板口径）。新建表单的名称是自动派生的，
                 这里却可手改 —— 不说清会被当成"日期改了名称也该跟着变"的 bug。 -->
            <p class="imp-tip">这是历史期次：名称保持原名，改上面的日期<b>不会</b>自动改名。若名称里写着旧日期，请一并手动修正。</p>
            <ul v-if="peSoftWarn.length" class="np-warn">
              <li v-for="(w, i) in peSoftWarn" :key="i">{{ w }}</li>
            </ul>
            <div class="del-actions">
              <button class="btn btn-ghost" @click="peOpen = false">取消</button>
              <!-- v335：按钮级门禁 —— 改期次 = PATCH /api/forecast/periods/{pid} ⇒ data/update -->
              <button class="btn btn-primary" :disabled="peSaving || !canDo('data', 'update')" @click="savePeriodEdit">{{ peSaving ? '保存中…' : '保存' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v184 复制期次弹窗（入口：往期预报列表每行的「复制」，源可以是**已关闭**期次）
         默认「整体顺延」不是随手给的默认值 —— 加单与定稿的归属键是
         (period_start, period_end) 日期窗口而非期次 id，沿用旧窗口会让两期共用同一份，
         且同屏不报任何错。名称与窗口一起后移，才谈得上「只改名称即可用」。 -->
    <Teleport to="body">
      <Transition name="fade"><div v-if="pcOpen" class="imp-overlay" @click="pcOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="pcOpen" class="imp-modal pe-modal pc-modal">
          <div class="imp-hd"><b>复制期次</b><button class="imp-x" @click="pcOpen = false"><Icon name="close"/></button></div>
          <div class="imp-body">
            <p class="imp-own">
              复制自：<b>{{ pcSrc && pcSrc.name }}</b>
              <span class="tag" :class="pcSrc && pcSrc.status === 'open' ? 'ok' : 'info'">{{ pcSrc && pcSrc.status === 'open' ? '进行中' : '已关闭' }}</span>
            </p>
            <div class="pe-grid">
              <label>期次名称</label>
              <input ref="pcNameEl" v-model="pc.name" class="input" placeholder="如 9月22日报单-9月26日到货" @input="onPcNameInput">
              <label>下单开始</label>
              <input v-model="pc.order_start" class="input" type="date">
              <label>下单截止</label>
              <input v-model="pc.order_end" class="input" type="date">
              <label>预计到货</label>
              <input v-model="pc.arrival" class="input" type="date">
            </div>
            <div class="pc-shift">
              <span class="pc-shift-lab">整体顺延</span>
              <button v-for="d in PC_SHIFT_OPTS" :key="d" class="btn btn-sm"
                      :class="pcShiftDays === d ? 'btn-primary' : 'btn-ghost'"
                      @click="applyPcShift(d)">{{ d }} 天</button>
              <span class="pc-shift-tip">名称里的日期会一起改，改完只想微调就直接改日期框</span>
            </div>
            <p class="imp-own">
              将带过来：<b>{{ pcSrcCount == null ? '—' : pcSrcCount }} 个商品</b>
              （不含报单数量、加单、定稿 —— 加单与定稿按<b>日期区间</b>归属，跟过来会和源期串数据）
            </p>
            <ul v-if="pcSoftWarn.length" class="np-warn">
              <li v-for="(w, i) in pcSoftWarn" :key="i">{{ w }}</li>
            </ul>
            <div class="del-actions">
              <button class="btn btn-ghost" @click="pcOpen = false">取消</button>
              <!-- v335：按钮级门禁 —— 复制期次 = POST /api/forecast/periods/{pid}/copy ⇒ data/create -->
              <button class="btn btn-primary" :disabled="pcSaving || !canDo('data', 'create')" @click="savePeriodCopy">{{ pcSaving ? '复制中…' : '创建并复制' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v215：商品名候选面板（替掉原生 datalist）。
         🔴 必须用 Teleport 到 body：表格在 `overflow` 容器里、还有 sticky 表头与冻结列，
            浮层留在 `<td>` 内会被裁掉或压住 —— 本项目反复踩过的层级/裁剪问题。
         🔴 候选项绑 `@mousedown.prevent` 而非 `@click`：click 之前先触发 input 的 blur，
            面板已经关了 ⇒ 点上去毫无反应（死按钮形态）。 -->
    <Teleport to="body">
      <div v-if="nameSug.open" class="name-sug-pop"
           :style="{ top: nameSug.top + 'px', left: nameSug.left + 'px', width: nameSug.w + 'px' }">
        <div v-for="(o, i) in nameSug.list" :key="o.v + '@' + i" class="ns-item"
             :class="{ on: i === nameSug.idx }"
             @mousedown.prevent="nameSugPick(o)"
             @mouseenter="nameSug.idx = i">
          <span class="ns-name">{{ o.v }}</span>
          <span v-if="o.l" class="ns-spec">{{ o.l.slice(o.v.length + 3) }}</span>
          <span v-if="o.c" class="ns-code" :title="'条码 ' + o.c">尾号 {{ o.c.slice(-4) }}</span>
        </div>
      </div>
    </Teleport>

    <!-- ══════════ v618：按选中商品批量设置到货周期 ══════════
         由来：v617 做成了「按品牌」，用户当场否掉 ——「同一个品牌到货周期也可能不一样」。
         生产数据印证：蒙牛低温内部本来就并存 +3(13) / +4(21) ⇒ 按品牌设＝把不同商品拉平。
         ⇒ 主语改为**表格里勾选的行**，入口并进「批量操作」，与批量上架/撤下同一套交互
            （先品牌/周期/搜索筛 → 序号列勾 → 批量操作 → 设置）。
         弹出层用全站唯一 Modal 组件（ESC / 焦点陷阱 / 背景锁 / 焦点归还都在组件内）。

         🔴 这一屏必须让用户看清三件事，否则批量动作会误伤：
           ① 改的是**商品档案**、全期生效，且不产生任何报单数量；
           ② 勾了哪些（品牌抽样 + 当前周期分布）—— 让他能确认"我勾的确实是这批"；
           ③ 填 0 = 清除设置（这里没有"留空 = 跳过"的语义：留空直接不给应用）。 -->
    <Modal :show="rowCycOpen" title="批量设置到货周期" :width="560" @close="closeRowCyc">
      <p class="cb-lead">改的是<b>商品档案</b>的到货周期，以后每期都按它算；<b>不产生报单数量</b>，也不动本期清单。</p>

      <div class="rc-picked">
        <div class="rc-line">
          <span class="rc-k">已勾选</span>
          <span class="rc-v"><b>{{ rowCycRows.length }}</b> 个商品</span>
        </div>
        <div class="rc-line">
          <span class="rc-k">涉及品牌</span>
          <span class="rc-v">{{ rowCycBrandText }}</span>
        </div>
        <div class="rc-line">
          <span class="rc-k">当前周期</span>
          <span class="rc-v rc-dist">
            <span v-for="c in rowCycDist" :key="c.days" class="cb-chip" :class="{ unset: !c.days }">{{ c.days ? '+' + c.days + '天' : '未设置' }} × {{ c.n }}</span>
            <span v-if="!rowCycDist.length" class="rc-none">—</span>
          </span>
        </div>
      </div>
      <p v-if="rowCycHidden" class="cb-note">其中 {{ rowCycHidden }} 个被当前筛选隐藏（勾选在改筛选之前就存在），<b>同样会设置</b>。</p>

      <div class="rc-set">
        <label class="rc-lb" for="rowCycInput">统一设为</label>
        <span class="cb-in-wrap">
          <input id="rowCycInput" data-autofocus class="cb-input cb-input-lg" type="text" inputmode="numeric"
                 :class="{ bad: rowCycBad }" :aria-invalid="rowCycBad"
                 aria-label="统一设置的到货天数（0 = 清除设置）"
                 v-model="rowCycDays" @keydown.enter.prevent="applyRowCyc" />
          <em class="cb-in-unit" aria-hidden="true">天</em>
        </span>
        <span class="rc-hint">填 <b>0</b> = 清除设置（表格里那一格恢复「—」）</span>
      </div>

      <template #footer>
        <span class="cb-sum" :class="{ warn: rowCycBad }">{{ rowCycSummary }}</span>
        <button class="btn btn-ghost" @click="closeRowCyc">取消</button>
        <button class="btn btn-primary" :disabled="rowCycBad || !rowCycCount || rowCycSaving" @click="applyRowCyc">
          {{ rowCycSaving ? '保存中…' : '应用' }}
        </button>
      </template>
    </Modal>

    <!-- ══════════ v673：按选中商品批量设置「下单日」 ══════════
         由来：用户「已经能给每个商品配到货周期，但下单时还是得自己算今天该下哪些」——
         到货周期答的是「下单后几天到」，本弹窗配的是「哪天该下单」。
         交互与 v618 逐条同构（同一批勾选 / 改商品档案 / 不产生报单数量 / 应用后本地同步），
         只多了一样：**从品名识别**（生产实测本期 33 个品的名字里本来就写着下单节奏）。 -->
    <Modal :show="rowOrdOpen" title="批量设置下单日" :width="600" @close="closeRowOrd">
      <p class="cb-lead">改的是<b>商品档案</b>的下单日：以后点<b>「今日下单」</b>就按它判断这个品今天该不该下；<b>不产生报单数量</b>，也不动本期清单。</p>

      <div class="rc-picked">
        <div class="rc-line">
          <span class="rc-k">已勾选</span>
          <span class="rc-v"><b>{{ rowOrdRows.length }}</b> 个商品</span>
        </div>
        <div class="rc-line">
          <span class="rc-k">涉及品牌</span>
          <span class="rc-v">{{ rowOrdBrandText }}</span>
        </div>
        <div class="rc-line">
          <span class="rc-k">当前下单日</span>
          <span class="rc-v rc-dist">
            <span v-for="c in rowOrdDist" :key="c.rule" class="cb-chip" :class="{ unset: !c.rule }">{{ c.label }} × {{ c.n }}</span>
            <span v-if="!rowOrdDist.length" class="rc-none">—</span>
          </span>
        </div>
      </div>
      <p v-if="rowOrdHidden" class="cb-note">其中 {{ rowOrdHidden }} 个被当前筛选隐藏（勾选在改筛选之前就存在），<b>同样会设置</b>。</p>

      <div class="rc-set">
        <label class="rc-lb">从品名识别</label>
        <button class="btn btn-sm btn-ghost" :disabled="!ordGuessCount || rowOrdSaving" @click="applyOrdGuess">
          <Icon name="sparkle"/> 按识别结果设置（{{ ordGuessCount }} 个）
        </button>
        <span class="rc-hint">{{ ordGuessText }}</span>
      </div>

      <div class="rc-set rc-set-col">
        <label class="rc-lb">统一设为</label>
        <div class="ord-modes">
          <label v-for="m in ORD_MODES" :key="m.v" class="ord-mode">
            <input type="radio" name="ordMode" :value="m.v" v-model="ordMode"> {{ m.t }}
          </label>
        </div>
        <div v-if="ordMode === 'w'" class="ord-sub">
          <label v-for="w in WEEK_OPTS" :key="w.v" class="ord-wd"><input type="checkbox" :value="w.v" v-model="ordWeek"> {{ w.t }}</label>
        </div>
        <div v-if="ordMode === 'm'" class="ord-sub">
          <input class="cb-input" v-model="ordMonthText" placeholder="如 3、7、11、15、19、23、27"
                 aria-label="每月几号下单，用顿号或逗号分隔" :class="{ bad: ordBad }" />
          <span class="rc-hint">填 1~31，用 、或 , 分隔</span>
        </div>
        <p class="ord-preview">将要写入：<b>{{ ordRuleText }}</b></p>
        <p class="rc-hint">「每天」与「未设置」在「今日下单」里效果相同（都恒命中）—— 想恢复每天都下就选「每天」。</p>
      </div>

      <template #footer>
        <span class="cb-sum" :class="{ warn: ordBad }">{{ rowOrdSummary }}</span>
        <button class="btn btn-ghost" @click="closeRowOrd">取消</button>
        <button class="btn btn-primary" :disabled="ordBad || !rowOrdCount || rowOrdSaving" @click="applyRowOrd">
          {{ rowOrdSaving ? '保存中…' : '应用' }}
        </button>
      </template>
    </Modal>
    <!-- v739：客户列拖动时**跟手**的胶囊（显示"正在搬的是哪一列"）。
         `v-show` 而不是 `v-if`：v-if 每次拖动都新建/销毁节点，第一次 pointermove 里
         就取不到 DOM（要等下一帧），胶囊会"慢半拍才出现"。
         ⚠️ 必须放在滚动容器**外面**：表格有 `zoom`、容器会滚 —— 里面写 fixed 会被一起缩放/偏移。 -->
    <div v-show="!!custDragName" ref="custGhostEl" class="cust-drag-ghost" aria-hidden="true">
      <span class="cdg-grip">⠿</span><span class="cdg-name"></span>
    </div>

    <!-- ══════════ v1023（2026-12-16）：小程序商品上架 / 撤下 面板 ══════════
         整页**只有这一份**模态框（触发按钮在查看态 / 改单态工具行各一颗，同一个 toggleShelf）。
         壳复用 v1021 快捷复制的 `.qc-overlay / .qc-modal`（居中、不走 positionTbPop），
         列表自限高滚动复用 v1022 明细那套 `.qc-tb-wrap` 范式 —— 不新发明控件形态。

         🔴 面板内**绝不改数量**：改数量只有表格一条路，这里再开一个写入口就等于两套数据源。
         🔴 面板内搜索 / 品牌**刻意不继承工具栏筛选**：工具栏筛的是「表格现在显示哪些行」，
            面板回答的是「小程序里现在能报什么」—— 两个不同的问题（见脚本侧注释）。
         🔴 三个计数各答各的，不许混用：
            · 标题上的 已上架/未上架 = 全量（不受面板内搜索/品牌影响）
            · 每栏表头的数字 = 该栏**当前筛出来的**行数
            · 底部「已选 N 个」= 勾选数（跨两栏） -->
    <Teleport to="body">
      <div v-if="shelfOpen" class="qc-overlay" @click="shelfOpen = false">
        <div class="qc-modal shelf-modal" @click.stop>
          <div class="qc-head">
            <div>
              <div class="qc-title">小程序可报商品<span class="qc-title-sub"> · {{ (cross.period && cross.period.name) || '本期' }}</span></div>
              <div class="qc-sub">门店在小程序里能搜到、能报的，就是「已上架」 · 已上架 <b>{{ shelfCounts.listed }}</b> 个 · 未上架 <b>{{ shelfCounts.unlisted }}</b> 个</div>
            </div>
            <button class="qc-x" title="关闭" @click="shelfOpen = false"><Icon name="close"/></button>
          </div>

          <div class="qc-bar">
            <input class="shelf-search" v-model="shelfKw" placeholder="搜商品名 / 厂商编码 / 条码 / 拼音首字母"
                   aria-label="在面板里搜商品">
            <select class="shelf-brand" v-model="shelfBrand" aria-label="按品牌筛选">
              <option value="">全部品牌</option>
              <option v-for="b in shelfBrandOptions" :key="b" :value="b">{{ b }}</option>
            </select>
            <button v-if="shelfKw || shelfBrand" class="link-btn" @click="resetShelfState">清空筛选</button>
            <span class="qc-note">这里的搜索与品牌独立于表格筛选</span>
          </div>

          <!-- 阻断原因（无权限 / 没有期次 / 期次已关闭）直接摆在面板里，不等点了按钮才报错。 -->
          <p v-if="shelfBlockedHint" class="shelf-blocked">{{ shelfBlockedHint }}</p>

          <div class="shelf-cols">
            <!-- 左栏：已上架 -->
            <div class="shelf-col">
              <div class="shelf-col-head">
                <span class="shelf-col-t">已上架 · 门店能搜到能报</span>
                <span class="shelf-col-n">{{ shelfListed.length }}</span>
                <button class="link-btn" @click="shelfSelAll(shelfListed, true)">全选本栏</button>
                <button class="link-btn" @click="shelfSelAll(shelfListed, false)">取消本栏</button>
              </div>
              <div class="shelf-list">
                <label v-for="p in shelfListed" :key="p.pid" class="shelf-item"
                       :class="{ 'is-rep': shelfReportedSet.has(p.pid) }">
                  <input type="checkbox" :checked="shelfIsSel(p.pid)" @change="shelfToggle(p.pid)">
                  <span class="nm">{{ p.name || '（无名称）' }}</span>
                  <span v-if="p.off" class="tag" title="商品档案里已停用，但本期清单里还留着 —— 门店仍然能报">已停用</span>
                  <span v-if="shelfReportedSet.has(p.pid)" class="tag warn" title="本期已经有人报了这个商品（有数量），撤下会被跳过">本期已报</span>
                </label>
                <p v-if="!shelfListed.length" class="shelf-empty">
                  {{ shelfKw || shelfBrand ? '这一栏没有匹配的商品' : '本期清单是空的 —— 在右栏勾选后点「上架选中的」' }}
                </p>
              </div>
            </div>
            <!-- 右栏：未上架 -->
            <div class="shelf-col">
              <div class="shelf-col-head">
                <span class="shelf-col-t">未上架 · 门店搜不到</span>
                <span class="shelf-col-n">{{ shelfUnlisted.length }}</span>
                <button class="link-btn" @click="shelfSelAll(shelfUnlisted, true)">全选本栏</button>
                <button class="link-btn" @click="shelfSelAll(shelfUnlisted, false)">取消本栏</button>
              </div>
              <div class="shelf-list">
                <label v-for="p in shelfUnlisted" :key="p.pid" class="shelf-item">
                  <input type="checkbox" :checked="shelfIsSel(p.pid)" @change="shelfToggle(p.pid)">
                  <span class="nm">{{ p.name || '（无名称）' }}</span>
                  <span v-if="p.brand" class="tag">{{ p.brand }}</span>
                </label>
                <p v-if="!shelfUnlisted.length" class="shelf-empty">
                  {{ shelfKw || shelfBrand ? '这一栏没有匹配的商品' : '在售商品已全部上架到本期' }}
                </p>
              </div>
            </div>
          </div>

          <div class="qc-foot shelf-foot">
            <span>
              已选 <b>{{ shelfSelCount }}</b> 个<template v-if="shelfSelCount">（跨两栏；上架只对未上架的生效、撤下只对已上架的生效）</template>
              <template v-if="shelfSelReported"> · 其中 <b>{{ shelfSelReported }}</b> 个本期已报单，撤下时会被跳过</template>
            </span>
            <div class="shelf-acts">
              <button class="btn btn-sm btn-ghost" :disabled="shelfBusy || !shelfSelCount || !!shelfBlockedHint"
                      title="把选中的商品从本期清单撤下：门店在小程序里搜不到它们（已报的数量不动）"
                      @click="shelfApply('off')">撤下选中的</button>
              <button class="btn btn-sm btn-primary" :disabled="shelfBusy || !shelfSelCount || !!shelfBlockedHint"
                      title="把选中的商品上架到本期清单：门店在小程序里就能搜到并报它们"
                      @click="shelfApply('on')">{{ shelfBusy ? '处理中…' : '上架选中的' }}</button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick, watch, defineAsyncComponent, toRaw, provide } from 'vue'
// 🔴 v265：`useRouter` 与 `useRoute` **必须同时导入** —— `setTab()`（写 `?tab=`）用 `useRouter()`，
//    底部 `watch(() => route.query.tab)` 用 `useRoute()`。曾因两者被分开编辑（import 行只留
//    useRoute、`const router = useRouter()` 留着），构建不报错、`node --check` 也不报，
//    但**运行期 ReferenceError 直接崩掉整个预报页**
//    （ErrorBoundary 捕获，用户看到的是白屏/错误页）。改这一行前先 grep 全文的 `useRouter(`。
//    ⚠️ v405 页签条退役后这两个都**还在用**（别以为"页签删了就不用 router 了"）。
import { useRoute, useRouter } from 'vue-router'
import * as XLSX from 'xlsx'
import { store, toast, canDo } from '../store'
import { auth, api } from '../api/client.js'
import { forecastApi, auditApi, forecastApproveApi, productsApi, forecastRecipeApi, columnSchemeApi, forecastColumnsApi, productTargetsApi } from '../api/modules'
/* v653：商品主档走「缓存 + 预取」而不是直接 productsApi.grid()。
   同一进程内二次进改单/切视图时零等待；写档案后自动失效（钩子在 api() 层统一拦截）。 */
import { fetchProductsGrid, prefetchProductsGrid } from '../api/productsCache'
import Icon from '../components/Icon.vue'
/* v617：通用模态（全站唯一实现，见 components/Modal.vue 头部）。用来承载
   「按品牌批量设置到货周期」面板 —— 全局 esc / 焦点陷阱 / 背景锁都在组件里，不重写。 */
import Modal from '../components/Modal.vue'
import ChangeLogDialog from '../components/ChangeLogDialog.vue'
/* v311（2026-09-28）：页内跳转入口要同判据（见 goConnect）。
   与 CustomerArchive / EmployeeArchive 同一范式：**能进预报的人不一定能进「AI 引擎」**
   （业务员能报单、能开补货建议弹窗，但 `ADMIN_ROLES` 之外进不了 `/connect`）
   ⇒ 不判就是"点了被弹回工作台"的假入口。判据源仍是 `constants/pages.js`。 */
/* v768：带权限闸门的跳转收敛到 useGoPage（全站唯一实现，页名由注册表反查）。
   原这里 `import { canSee }` 只为 `goConnect` 服务，判据收进 useGoPage 后已无引用。 */
import { useGoPage } from '../utils/useGoPage'
import GridZoomCtl from '../components/GridZoomCtl.vue'
import ForecastAgg from '../components/forecast/ForecastAgg.vue'
import PeriodNoticePanel from '../components/forecast/PeriodNoticePanel.vue'
import ForecastRow from '../components/forecast/ForecastRow.vue'
/* v895：整期取整方式开关（向下/向上）—— 查看态与改单态两条 .grid-ctl-row 共用同一个组件。 */
import RoundDirSeg from '../components/forecast/RoundDirSeg.vue'
import ForecastHeadCell from '../components/forecast/ForecastHeadCell.vue'
/* v892：ForecastQtyOptions（数量格候选 datalist）已下线，import 一并删除。 */
/* v655：编辑网格表头单元格下沉（父模板不再读 isCurColHd ⇒ 聚焦换格父组件 0 重渲染）。 */
/* v671：全选复选框上提为全站共享件（本节 v615 那颗就是它的原型，外观与行为零变化）。 */
import SelectAllCheckbox from '../components/SelectAllCheckbox.vue'
/* v823：编辑态「非导入量」判据与后端 `FORECAST_IMPORT_SCOPE_SQL` 同源（按 source，不按 role）。
   期 3 起电脑代录行 role 留空，继续用 `'导入'` 哨兵会算错保存差额 ⇒ v741 改数回退事故复活。 */
import { isNonImportSource } from '../utils/forecast/sourceScope.js'
import { FC_ROW_CTX } from '../components/forecast/rowCtx.js'
import ForecastHistory from './ForecastHistory.vue'
import ReportMapping from './ReportMapping.vue'
// v424：「报单配置」的四条子页 —— 除上面的「报单对象」外，另外三块各自是一个现成组件
//      （原先它们与报单对象挤在同一张长页面上，见模板区顶部注释）。
import AutoPeriodBlock from '../components/forecast/AutoPeriodBlock.vue'
// v765：品牌报单日（挂在「报单自动化」同一子页，见模板区注释）
import BrandWindowCard from '../components/forecast/BrandWindowCard.vue'
import ReminderConfig from '../components/forecast/ReminderConfig.vue'
import TemplateParams from '../components/forecast/TemplateParams.vue'
/* v585：页脚「返利冲刺胶囊」—— 全屏也常显达成摘要，悬停展开完整看板（组件内自取 summary，不重算数字） */
import SprintChip from '../components/forecast/SprintChip.vue'
/* v629：工具栏「冲刺看板」按钮（   点击居中向下展开看板）—— 页脚胶囊要悬停才展开、非全屏时等于没有入口，本按钮负责入口显形。 */
import SprintBoardBtn from '../components/forecast/SprintBoardBtn.vue'
/* v603：`<script setup>` 无自动注册 ⇒ 必须显式 import（v557 教训：漏 import 构建照过、
   运行时渲染成空元素，页面不报错）。 */
import KbdHelp from '../components/forecast/KbdHelp.vue'
// v265：商品目标（原侧栏独立页）收进本页当第 4 个页签
import ProductTarget from './ProductTarget.vue'
/* v408：列设置菜单的开合与定位上提为**唯一实现**（采购单列表接入齿轮后成为第二个宿主页）。
   契约见 UI-SPEC §2.6.1「三、」：fixed + JS 现算坐标 + 必须限高 + 滚动/改窗口收起。 */
import { useColMenu } from '../composables/useColMenu.js'
import { useColDraft } from '../composables/useColDraft.js'   // v881：列设置勾选草稿（全站唯一实现）
// v411（P2-4）：列设置云端持久化（换设备 / 清缓存不再丢列）。
import { useColPrefs } from '../composables/useColPrefs.js'
import { useNameSuggest } from '../composables/useNameSuggest.js'
/* v863：商品档案「编码 ⇄ 名称」互认（粘贴互带 + 保存认回，唯一实现，可单独跑验证）。 */
import { buildProdIndex, barcodeForUnit, resolveArchiveByCode as lookupByCode, resolveArchiveByName as lookupByName } from '../utils/prodLookup.js'
import { useDraft } from '../composables/useDraft.js'
import { useUndoRedo } from '../composables/useUndoRedo.js'
import { useForecastApproval } from '../composables/useForecastApproval.js'
import { useCloudNotes } from '../composables/useCloudNotes.js'
import { useForecastSnapshot } from '../composables/useForecastSnapshot.js'
import { useForecastMoq } from '../composables/useForecastMoq.js'
import { useForecastYoY } from '../composables/useForecastYoY.js'
import { useForecastSchemes } from '../composables/useForecastSchemes.js'
/* v184b：到货周期文案的**唯一实现**移到 utils/arrival.js —— 「商品档案」页也要显示同一个值，
   两处各留一份函数就是第二份拷贝（静默漂移）。本文件只 import，不再定义。 */
import { arrivalCycleText, parseArrivalDays } from '../utils/arrival.js'
/* v673：下单日节奏的**唯一实现**（判定/文案/品名识别都在那里）。
   🔴 不要在页面里再写一份 `day % 2` 之类的判定 —— 「今日下单」筛行与「下单日」列显示
      必须同源，否则会出现「列里写着单号、今天却筛不出来」这种最难查的口径漂移。 */
import {
  orderRuleHit, orderRuleText, todayLabel, guessOrderRuleFromName,
  /* v860：粘贴/手输的「人话 → 紧凑串」解析（'单号' → `p:odd`、'周一三五' → `w:1,3,5`）。
     存储列只认紧凑串，直接写人话会被后端 `normalize_order_rule` 拒掉且不报错。 */
  orderRuleFromText,
} from '../utils/orderDays.js'
import { pyInitials } from '../utils/pinyin.js'
/* v379（P0·E-13）：打印改走仓内既有可打印页基建（PayrollWorkflow / LossWorkflow / AiHub 已在用）。
   原实现是裸 `window.print()` —— 428 行 × 30 列交给浏览器，无分页/无重复表头/无横版 ⇒ 一片乱码。 */
import { openPrintable } from '../utils/printable.js'
// 角色词汇（规范角色名 + 历史视图令牌归一）—— 前端唯一来源，见文件顶部说明
// v267：加 `canViewForecastSummary` —— 报单汇总的角色白名单（= 后端 SUMMARY_ROLES 的前端镜像，
//   有 AST 护栏）。本页用它①提前拦掉那个注定 403 的请求 ②把「无权限」与「加载失败」分开说。
import { normRole, roleName, isCanonicalRole, ROLE_VIEW_TOKEN_NAMES, canViewForecastSummary } from '../constants/roles'
import { fmt, fmtBox, statFmt, toHalfNum, parseNumInput } from '../utils/forecast/format.js'
import { rowSum, rowSumAll, rowExtraQty, rowFinalQty, factoryPrice, perCase, boxesOf, rowBoxes, boxMissing, boxText, priceAuto, priceInherit, inheritPeriodLabel, pricePerCase, pricePh, priceTitle, amountValue, allocOfStore, rowHasAlloc, intAllocSmall, roundDirOf, extraShowSmall, extraIsAuto, extraAlignSmall, extraSaveBox, extraSaveSource, prefillExtraSmall } from '../utils/forecast/calc.js'
import { fmtDate, addDaysStr, shiftPeriodNameDates, parseArrivalWeekdays, countWeekdayArrivalsInWindow, parsePeriodDates, buildPeriodName, periodNameHasBothDates, ARR_WEEKDAY_CN } from '../utils/forecast/date.js'
// v1032：导出/复制口径里「数值 0 留空」的唯一判据（行为级契约钉在 tests/forecast-export-zero-blank.contract.mjs）
import { blankZero } from '../utils/forecast/cellValue.js'

const periods = ref([])
/* 🔴 purchase_orders.status 是后端英文枚举（DDL CHECK：draft / pending_approval /
   confirmed / received / partial / returned / cancelled）。生产实测收到的是 'received'，
   直接渲染会把英文印在「采购单直发」面板上 ⇒ 必须映射；兜底也必须是中文。 */
/* 🔴 后端英文枚举：采购单推送状态 `pushed`、异常干预状态 `resolved`/`ack`
   ⇒ 直接渲染会把英文印在「采购单直发 / 异常修复闭环」面板上（生产实测收到 'received'/'pushed'）。 */
const HEAL_STATUS_LABEL = { resolved: '已处理', ack: '已知悉' }
const PO_STATUS_LABEL = {
  draft: '草稿', pending_approval: '待审批', confirmed: '已确认',
  received: '已收货', partial: '部分收货', returned: '已退货', cancelled: '已取消',
}

const curPeriod = ref(0)
// v180：**归属口径**独立于「当前查看的期次」。
//   curPeriod 会被期次下拉/往期「查看」改写（= 用户正在看哪期），
//   而导入数据的归属是**后端**定的（import_router: forecast_period_current()），
//   前端只能从 GET /periods 的 `current` 拿到，且**不可**随下拉漂移。曾把两者用同一个 ref
//   ⇒ 「归属不一致」提示恒不成立（死分支），且查看往期时会把归属显示成那一期。
const curOpenPeriodId = ref(0)
/* 🔴 v193（2026-09-18）：**进行中（status='open'）的那个期次**，没有则为 0。
   来源 = `GET /api/forecast/periods` 的 **`open`** 字段（= 后端 `forecast_period_current()`）。
   它与 `curOpenPeriodId`（= `current` 字段 = `forecast_period_default()`）**不是一回事，不可互换**：
     · `curOpenPeriodId` 是**展示/归属预告**口径 —— 期次全 closed 时它仍会兜底到一个期次
       （「最近有报单的」/「最新创建的（不限状态）」），它服务默认视图；
     · `openPeriodId`  只认真实进行中的期次 —— **导入的前置条件就是它**。
   据既定方案（`outputs/期次数据流程优化方案-2026-09-17/…§四.1`）：「不是『必须先建期次』，
   而是『必须有一个**进行中**的期次』」，理由② = 事故根因正是「7/8/9/10 期全 closed ⇒ 兜底把
   154 个商品挂到了**已关闭的 9 期**，用户根本看不到」。故闸门必须收窄到 open，否则形同虚设。 */
const openPeriodId = ref(0)
/* v355（2026-10-01）：两个**由后端给的事实位** —— 见 `GET /periods` 的 `open_stale` /
   `auto_reap_on`。🔴 为什么必须由后端给、前端不许自己算：
     · `open_stale` 的判据与后端报单硬锁（`erp_db.forecast_period_writable`）**同源** ——
       前端自己比日期就是第二份口径，跨零点 / 跨时区必然漂移；
     · 「本租户有没有开自动建表」前端**根本看不到**（它在品牌规则 `rebate_target_rules` 里）。
   而这个开关**决定提醒怎么说**，猜错方向的代价不对称：
     说「系统会自动处理」而实际不会 ⇒ 用户干等 —— 正是本轮故障的形态。 */
const openPeriodStale = ref(false)
const autoReapOn = ref(false)
/* 🔴 v193：期次是否**已成功加载过**。
   为什么必须有这个标记，而不是直接判 `openPeriodId > 0`：
   `loadPeriods()` 的 catch 是**静默**的（失败只留注释，不报错）—— 接口抖动 / 401 时
   它停在初始值 **0**，而 0 恰好就是「没有进行中期次」的判据。
   ⇒ 少了这个标记，网络一抖就会把导入入口**锁死**，用户看到的是「功能没了」
   （正是本项目最忌讳的形态：静默失败伪装成能力缺失）。
   故「确实没有进行中期次」与「还没问到」必须严格区分：只有**成功加载过**才启用那道门。 */
const periodsLoaded = ref(false)
const viewPeriod = ref(null) // 往期预报「查看」回载的期次（真实或合成行）
const showNewPeriod = ref(false)
// v273（2026-09-25）：`seed_from_prev` = 新建期次时是否**沿用上一期的商品清单**。
//   默认 true，与后端 `FcPeriodCreate.seed_from_prev=True` 同口径 —— 用户诉求原话：
//   「新建期次时应自动带出上一个期次的商品信息」。表单里给的是**可见可撤销**的勾选项，
//   不做静默自动（v182 设计评审的结论：静默灌数据会让人以为在新建、实际在改旧的）。
const np = ref({ name: '', order_start: '', order_end: '', arrival: '', seed_from_prev: true })
/* v803：期次名称唯一真相 = 「下单截止 + 预计到货」。
   ⚠️ 只读 computed，不是可写的第二份状态 —— 表单里 readonly 展示、createPeriod 直接取它提交，
      杜绝「名称改了、日期没跟」或反过来（v180 那套名称→日期反解析已随之退役）。
   ⚠️ 历史期次 / 改期次表单（pe）不受影响，原名一律不动。 */
const npAutoName = computed(() => buildPeriodName(np.value?.order_end, np.value?.arrival))
const activeTab = ref('summary') // 'summary' | 'history' | 'config' | 'config-auto' | 'config-remind' | 'config-template' | 'target'（v265 加「商品目标」；v424 把「报单配置」拆成四页）

/* ---- P0-1 交叉表视图 ---- */
/* v912：「逐单补录」视图整块下线 ⇒ 本变量**恒为 'cross'**，页面只剩汇总表一种视图。
   ⚠️ 刻意**不删变量**：它还被 4 处判断消费（`.cross-area` 的 v-if、`fsRowHosting`、
      `onPeriodChange` 的刷新分支、`refreshAfterPeriodSwitch`），删变量要改 4 处判据，
      收益为零、风险非零。留着恒真即可 —— 语义是"当前只有这一种视图"，不是"可能切到别的"。
   ⚠️ 想恢复该视图：模板里的 `v-if` 判据、`.draft-section` 面板、`switchView`、
      `auditApi` 那 5 个方法都已删（备份在 `.workbuddy/artifacts/v912-forecast-backup/`），
      **不要只把变量改回可变**就以为恢复了。护栏 `guard:view` 会钉住"面板不许回来"。 */
const viewMode = ref('cross')
/* v199：`hiddenUnits` = **本次要隐去的客户列名**（服务端 `forecast_hidden_units` 的待提交集合）。
   🔴 为什么放在 cross 里而不是单独的 ref：`snapshot()` 是 `clone(cross.value)` 全量深拷贝，
   放进 cross ⇒ **Ctrl+Z 撤销删列时集合自动跟着回退**；若另起一个 ref，用户撤销了删列、
   集合却还留着那个名字，一保存就把列隐掉了 —— 看起来像"撤销没用/系统自己删数据"。
   🔴 为什么用「显式记录删列动作」而不是「保存时算名册差集」：差集会把**改名**也算成删列
   （renameCol 后旧名从 units 消失），用户的意图只是改显示名、并不想动名册 ⇒ 差集方案会误伤。
   显式记录只认「用户真的点了删列」这一个动作，意图精确。
   🔴🔴 v199b（**v199 上线当天就被点崩，用户看到的是整页「页面出错了」**）：
   只要 `cross.value` 还会被**整体替换**，就绝不能假定某个字段一定在。`cross.value = {...}`
   全文有 **5 处**（loadEditGrid 两分支 / 删期次 / 查看态 / 快照恢复），v199 只补了其中一处
   ⇒ 走「有草稿」分支时 `hiddenUnits` 是 `undefined`，`delCol` 里那句 `.includes` 直接抛
   TypeError，被 ErrorBoundary 兜成整页「页面出错了」。同理 `units`：删期次那条路径把 cross
   换成只含 `rows` 的对象，而 `C_EXTRA_INPUT` 在模板里被读、v197 加的 watch 在赋值瞬间即求值
   ⇒ 读 `undefined.length` 同样崩。
   ⇒ 治本两条：① 形状只有**一个**来源（`blankCross()`，别再手写对象字面量）；
              ② 这两类字段的读写一律走 `hiddenUnits()` / `unitCount()` accessor ——
                 替换点再多、将来再加一处，也不会崩页面。 */
function blankCross() {
  return { period: null, units: [], rows: [], colTotals: [], grand: { sku: 0, qty: 0, amount: 0 }, reportedUnits: 0, hiddenUnits: [] }
}
const cross = ref(blankCross())
/* v199b：`hiddenUnits` 的**唯一**读写入口（见上方注释）。读时兜底初始化 ⇒ 无论 cross 被谁
   整体替换过，拿到的都是真数组；最坏也只是「本次没记上」，不会崩页面。 */
function hiddenUnits() {
  if (!Array.isArray(cross.value.hiddenUnits)) cross.value.hiddenUnits = []
  return cross.value.hiddenUnits
}
/* v199b：客户列数的**唯一**读法。`cross.value.units` 同理可能缺失（删期次那条路径就是把
   cross 换成只含 rows 的对象），而它在模板（`C_EXTRA_INPUT`）与 watch 源里都会被立即求值
   ⇒ 读 `undefined.length` 会当场把整页兜成「页面出错了」。
   🔴 2026-09-19 二次修：v199b 的首版把兜底写成了 `? unitCount() : 0` —— **自递归、没有出口**，
   一进预报页就 `RangeError: Maximum call stack size exceeded`，同样被兜成整页「页面出错了」。
   实测生产 `Forecast-*` chunk 里就是 `function X(){return Array.isArray(f.value.units)?X():0}`
   （浏览器栈里 8 层自调用）。本意是「返回客户列个数」⇒ 取 `.length`。
   ⚠️ 教训：给 accessor 写兜底时，兜底分支**绝不能回落到 accessor 自己** ——
      症状与它要防的那个（读 undefined.length）在界面上**长得一模一样**，只会更难查。 */
function unitCount() {
  return Array.isArray(cross.value.units) ? cross.value.units.length : 0
}
// B1 修复 (2026-07-24)：默认只读模式——进入页面先看汇总表，需编辑再点「编辑」
// （原默认 true 直接进入编辑网格，改数量/粘贴/删除等编辑能力对非录入员暴露过早）
const editMode = ref(false)
/* ── v613（2026-10-19）：本期商品清单的档案号集合 ──────────────────────────────
   🔴 为什么需要它：用户的心智是「改单里勾个品牌 → 保存 = 把这批商品上架到小程序」，
      但保存链路里**上架（写 forecast_import_products）**和**报单（写数量明细）**是两件事，
      只有 `qty>0` 或 `is_new` 的行才会入清单（见后端 `_sync_period_product_list`）。
      于是「勾显示全部商品 → 筛品牌 → 保存」这一步什么都不会发生，且**零提示**。
      本集合让前端能算出「当前筛选结果里有 N 个商品还没进本期清单」，从而给出一个显式动作。
   赋值点两处（与 `importedProducts` 同源，缺一处那一态就恒为空集合）：
      · loadEditGrid（编辑态，约 3862）
      · loadCross（查看态，约 10565） */
const listPidSet = ref(new Set())
/* v1023（2026-12-16）：「小程序上架」面板的**两栏数据源**。
   🔴 为什么不新增 GET 接口：新增一个「哪些商品在售」的接口 = 又一份口径分叉。本项目反复踩过
      「同一规则两处实现」的坑（v607 品牌筛选、v616 行可见性都是这么坏的）。这里直接存下
      两个加载函数**本来就已经取到**的两份数据：
        · `shelfAllProds`  = `/api/products/grid` 的全量**在售**档案（与表格行底同源）
        · `shelfImported`  = summary 的 `imported_products`（本期**登记台账**，含已停用商品）
      面板两栏：已上架 = `shelfImported`（清单本身）；未上架 = `shelfAllProds` − `listPidSet`。
   🔴 为什么「已上架」不能写成 `listPidSet ∩ shelfAllProds`：清单里**含已停用商品**
      （生产实测 3 个），而 `products/grid` 只给在售 ⇒ 交集会把它们**静默丢掉**，
      用户看到「清单里明明有、面板里却没有」，两端数量对不上（口径铁律第 5 条）。
   赋值点两处（与 `listPidSet` 同源，缺一处那一态面板就空）：
      · loadEditGrid（编辑态）
      · loadCross（查看态） */
const shelfAllProds = ref([])
const shelfImported = ref([])
/* v211（P1-1）：商品名称**补全候选**（数据源 = 全量商品主档，赋值点在 loadCross 两处）。
   v215：**替掉原生 datalist**，改自建候选面板 —— 因为 datalist 的过滤逻辑由浏览器决定，
      各家不一致、也**无法**支持「条码后四位 / 拼音首字母」这两种检索（它只按 value 匹配）。
   🔴 为什么做成「全局一份」而不是「每行一份」：主档约 428 条，按行算就是 428 × 158 ≈ 6.8 万个
      节点 —— 候选与「哪一行」无关，它回答的是「这个名字在档案里应该怎么写」，那是**全局**问题。
   字段：v=名称（填入值）· l=下拉里显示的辅助文字（名称 · 规格）· c=条码 · y=拼音首字母串。
   ⚠️ 拼音串在 `buildNameOptions` 里**一次性算好**（`attachPy`），不在输入时逐字算 ——
      428 条 × 每次按键，光标会卡。 */
const masterNameOptions = ref([])
function buildNameOptions(list) {
  const out = (list || []).map((p) => {
    const name = String(p.name || '')
    const spec = String(p.spec || '').trim()
    return {
      id: String(p.id == null ? '' : p.id),
      v: name,
      l: spec ? name + ' · ' + spec : '',
      c: String(p.barcode || ''),
      y: pyInitials(name),
    }
  }).filter((o) => o.v)
  return out
}
/* v863：「条码 ⇄ 商品名称」**双向互认**（实现已抽到 `utils/prodLookup.js`，唯一一份）。
   这里只保留「索引 ref + 两个薄封装」—— 封装存在的唯一目的：模板/调用处不必到处传 `prodIndex.value`。
   判据细节（为什么三张表、别名、前缀唯一命中）全部写在模块里，不要再往这里抄一份。 */
const prodIndex = ref(buildProdIndex([]))
const _s = (v) => String(v == null ? '' : v).trim()
function resolveArchiveByCode (v) { return lookupByCode(prodIndex.value, v) }
function resolveArchiveByName (v) { return lookupByName(prodIndex.value, v) }
/* pid → 拼音首字母串。给**网格搜索框**用（`rowMatchText`），保证与候选面板同口径。
   ⚠️ 做成 computed 而不是第二份数组：拼音只该有一个来源，重复构建迟早会漂移。 */
const pyMap = computed(() => {
  const m = {}
  for (const o of masterNameOptions.value) if (o.id && o.y) m[o.id] = o.y
  return m
})

/* ---- v215：商品名候选面板 —— 已抽到 `src/composables/useNameSuggest.js`（唯一实现）。 */
const { nameSug, onNameInput, nameSugKey, nameSugPick, nameSugClose, namePh } = useNameSuggest({ masterNameOptions, cross, onCellChange })

/* ---- 表体优化（P1/P2/P3）：分组/热力图/排序/筛选/风险徽标 ---- */
const prodMeta = ref({})            // pid -> {category, brand}，loadCross 填充
const groupBy = ref('none')         // none | category | brand
const openGroups = ref({})          // 分组折叠状态 key -> true(展开)
const sortKey = ref('none')         // none | name | qty | amount
const sortDir = ref('desc')
const hideZeroReport = ref(false)   // 仅显示有报单（填报数量>0）的商品行
/* v179（2026-09-16）：行底范围开关。
   用户原话：「我需要实现的是模版里有多少产品，导入后就只有那么多产品」——
     他拿预报导入模版**批量建商品档案**（数量由业务员从小程序报），导完 159 行商品后
     主表却铺出 275 行全量在售档案且全是 0，他无法确认「我这 159 个到底进来没有」。
   默认（不勾）= 行底只保留「本期导入登记的商品 ∪ 有报单的商品」；
   勾上 = 回到旧行为（全量在售商品档案），供「翻全量清单挑一个来补报」的场景。
   ⚠️ 与 `hideZeroReport` 是两层不同的东西：那个过滤**已有行**，这个换**行底来源**。 */
const showAllProducts = ref(false)
// v914：空列开关及其状态量已删（连同 v247 的「空列自动收起」整条机制）。
// 原来的背景是「期次一多，十几列全空的列把合计挤出视口」—— 但实测这条规则从未真正生效：
// 判定只认 6 个纯文本主档列，带 fmt 的三列（到货周期/下单日/分销价）永远不算空；
// 生产期次 48（195 行）也没有任何一列整列全空。留着只会让人误以为列被藏了。
/* v2026-1112（v857 修订）：「仅内部员工报单」开关 —— 勾上后只保留**内部员工**列，外部客户列整列隐藏（display:none，不占位）。
   🔴 口径（用户 2026-11-13 拍板）：用「档案-员工档案」的**账号维度**区分内外部，不看报单列名。
      · 内部 = users 账号 role≠distributor（sales/guide/supervisor/accountant/boss/admin），或该列报单行出现过内部角色（sales/guide/boss/主管调整）；
      · 外部 = 其余（distributor 账号；或只有「导入」行、无任何内部角色行）。
   🔴 已修的两个坑：
      ① 旧判据 `role === 'distributor'` 漏判黄家伟/胡奎奎：他们是 external 账号，但报单全是老板「导入」（role=导入）；
      ② 按列名匹配员工名会把导购负责的门店（吾悦/东津/民发…）误判成外部 —— 它们没有员工账号，但报单行有 guide（导购代报）。
   ⚠️ 只隐藏**视图**：保存载荷（saveEdits 的 customers）、删除/插列/列排序等结构性操作仍走完整的 `cross.value.units`，
      绝不动底层数据（避免误删 / 误改外部客户的报单）。表尾合计、复制、导出也照常含全部列。
   ⚠️ 实现方式：保留 `cross.value.units` 与全部列坐标（data-c / ci / ui）100% 不动，仅在渲染层对外部客户列加
      display:none（列头 / 表体 / 表尾 / 详情行的对应 <th>/<td> 一并隐藏，<col> 宽度置 0）⇒ 列真正消失且不占位，
      且不会触发任何下标错位（数量格写入始终按客户名 key，与列序无关）。 */
const internalOnly = ref(false)
// v857：外部客户列集合（Set）。由 loadEdits / loadCross 在拿到 summary 后填入 d.external_units（后端按账号维度算好）。
const externalSet = ref(new Set())
/* 单点判据：某**客户列**是否应被隐藏 —— 唯一实现在下方 `unitHiddenByName`（v928 起两个开关合一）。
   模板（表头 / 表体 / 表尾 / 详情行 / 两态 colgroup）与 ForecastRow（经 ctx.isHiddenUnit）统一走那里，
   ⇒ 不存在「四处各写一份判据」的分叉。 */
/* v928（2026-11-16）：`unitHidden` 的定义已下移到 `liveRows` / `rowFilterPass` 之后 ——
   它现在要读「当前可见行里各列有没有量」（`unitsWithReport`），依赖那两个量。 */
/* v656：原 `zeroReportCount` computed（读 rowSumOf ⇒ 订阅全表 rowSumArr）已删 ——
   v655 起「已隐藏 N 个零报单」由 ForecastAgg kind="zeroReportCount" 渲染，
   v656 起它读 aggTotals.zero 槽（单遍聚合的一部分），不再有任何逐实例扫描。 */
// 行底被收窄时隐藏了多少行 —— 数字必须由**同一份 rows** 现算，不另存计数
// （旧铁律：同屏数字口径必须同源；人工维护的计数必然漂移）。
// 🔴 2026-09-16 口径修正：文案说的是「**在售**商品未显示」，所以被减数只能是**来自在售档案的行**
//   （offArchive === false，由 buildRowBase 显式打标），**不能**用 rows.length ——
//   rows 里还混着两类不属于「在售档案」的行：① 不在在售档案但被本期引用的（实测 5 个：
//   3 个已停用的导入商品 + 2 个已停用的报单商品）② 用户手工补录的新行（offArchive 为 undefined）。
//   用 rows.length 会把它们当成在售商品减掉 → 实测少报 5 个（显示 127，真值 132）。
const hiddenByRowBase = computed(() => {
  const base = cross.value.rowBaseTotal || 0
  const fromArchive = (cross.value.rows || []).filter(r => r.offArchive === false).length
  return Math.max(0, base - fromArchive)
})
/* v179：把「本期引用的商品」归一成与 products/grid 行同形的商品行。
   🔴 为什么必须有这一步：`products/grid` 只返回**在售**商品（实测 285），而本期导入登记与
   报单里都可能出现**已停用**的商品 —— 实测用户真实文件：154 个导入商品里 3 个已停用，
   另有 2 个有报单的商品也已停用。行底若只从 grid 里筛，这 5 个会被**静默丢掉**，
   用户会以为「我导的商品没进来」（正是本轮要修的那个症状）。 */
function asProdRow(src) {
  return {
    id: Number(src.id != null ? src.id : src.product_id) || 0,
    name: src.name || src.product_name || '',
    /* v865：单位口径统一为**报单单位**（`products.order_unit` 优先 → 档案 `unit`），
       与小程序 / 后端 summary（`order_unit_master_sql`）/ 舟谱模板**四处同源**。
       用户口径（2026-11-13）：「档案里报单单位设的是组，小程序显示的也是组，
       本期预报页面却是杯 —— 一定要统一」。根因就是这里取的是档案基本单位。
       ⚠️ `arc_unit` 单独留一份**档案基本单位**：保存商品档案（prodPayloadOf）写的是它，
          不是 `unit`。否则在本页看到的「组」会被当成档案小单位写回 products.unit，
          把 杯/组 的换算关系整条改坏（且不可逆）。 */
    spec: src.spec || '', unit: src.order_unit || src.unit || '件', arc_unit: src.unit || '',
    /* v867：条码跟着**上面的单位**走 —— 一商品多单位多 EAN（杯码 …377 / 组码 …933）。
       用户口径（2026-11-13）：「单位已经改成组了，条码应自动匹配成组条码」。
       ⚠️ `arc_barcode` = 档案**主条码**，保存商品档案时写它 —— 与 `arc_unit` 同一纪律：
          否则在本页看到组码，保存一次就把 products.barcode 从杯码洗成组码，扫码/收货全乱。 */
    barcode: barcodeForUnit(src, src.order_unit || src.unit || '件'), arc_barcode: src.barcode || '',
    product_code: src.product_code || '',
    /* v670：永辉编码。同上一条「显式白名单」纪律 —— 漏了它，凡走本函数的行
       （已停用/已删除但被本期引用、summary 的 imported_products）该列恒显示「—」，
       而在售档案行（products/grid）却有值 ⇒ 同一列两种表现，最难排查的那种。 */
    yonghui_code: src.yonghui_code || '',
    dist_price: src.dist_price || 0, sale_price: src.sale_price || 0,
    purchase_price: src.purchase_price || 0,
    /* 🔴 v226b：本函数是**显式白名单**（见下方 v184 注释）—— 漏列即等于该字段在此路径上不存在。
       `factory_price`（元/箱 进价）此前缺失 ⇒ 凡是走本函数进来的行（已停用/已删除但被本期引用、
       以及 summary 的 imported_products）在本页**金额恒缺价**，而库里明明是有的。 */
    factory_price: Number(src.factory_price) || 0,
    safety_stock: src.safety_stock || 0, expiry_days: src.expiry_days || 0,
    category: src.category || '', brand: src.brand || '',
    // v1020：分厂 —— 显式白名单同样要带（停用/删除但本期引用的行靠这里拿到分厂值，否则筛选漏行）。
    factory: src.factory || '',
    /* v184：到货周期 —— 本函数搬的是**一份显式白名单**，不在这里列出的字段到此为止。
       ⚠️ 而「不在在售档案」的行（已停用/已删除但被本期引用）**不经过 products/grid**，
          它们只从 summary 的 imported_products / rows 里来 ⇒ 漏了这一行，这些行的
          「到货周期」列恒显示「—」，而库里与导入结果明明是 +3天。
          真机实测已复现：沙箱 tenant_9999 的 pid 1160（已停用，本期登记）DB=3 而页面显示「—」。
          对应的后端下发在 erp_db.py::forecast_submission_summary 的 imported_products 查询。 */
    arrival_lead_days: Number(src.arrival_lead_days) || 0,
    /* v673：下单日节奏 —— 同一条「显式白名单」纪律：漏列 ⇒ 停用/已删除但被本期引用的行
       「下单日」列恒显示「未设置」、「今日下单」也筛不中它（而后端已下发）。
       对应下发在 erp_db.py::forecast_submission_summary 的 imported_products 查询。 */
    order_days: src.order_days || '',
    /* v222：三级单位换算（`perCase` 的唯一权威数据源）。两处来源不同，务必分清：
       ① **在售档案行不走本函数** —— `buildRowBase` 的 keep 直接用 `products/grid` 的原对象，
          换算字段由 `routers/data.py::products_grid` 下发；
       ② 本函数只处理「**不在在售档案**」的行（已停用/已删除，靠 summary 的 imported_products/rows）——
          后端那两条查询当前**未下发**换算字段 ⇒ 这里恒为 0/空，`perCase` 回退规格解析（与改动前一致）。
       仍然列在这里：将来后端一旦下发，不会又被这份**显式白名单**吃掉。
       （这份清单就是当年 `arrival_lead_days` 被吃掉、导致停用商品到货周期恒显示「—」的同一个坑。） */
    large_unit: src.large_unit || '', large_ratio: Number(src.large_ratio) || 0,
    medium_unit: src.medium_unit || '', medium_ratio: Number(src.medium_ratio) || 0,
    /* v240：报单默认单位（`products.order_unit`）—— 与上面换算字段同一条「显式白名单」纪律，
       漏列就等于该字段在此路径上不存在 ⇒ 已停用商品的录单单位带不出来（静默回退）。 */
    order_unit: src.order_unit || '',
    extra: src.extra || {},
    offArchive: true,   // 不在「在售档案」里（已停用/已删除）—— 表格据此打「已停用」角标
  }
}
/* v202：**行底原始顺序**（product_id 序列）。
   用途只有一个：`applySort()` 切回「默认（不排序）」时按它恢复 —— 那个分支此前**什么都不做**
   （只处理 asc/desc），于是「按名称升序 → 再切回默认」后顺序停在按名称的结果上，
   回不到导入模板序（用户会认为「排序旋钮坏了」）。
   ⚠️ 存 product_id 而不是行对象引用：行底每次加载都会重建，存引用会指向上一次加载的过期对象。 */
const rowBaseOrder = ref([])
/* v179：行底 = 「在售档案中被本期引用到的」∪「不在在售档案但被本期引用到的」。
   `importedProducts` = summary 的 imported_products（登记台账，含停用商品）；
   `reportRows` = summary 的 rows（本期有报单的商品，同样可能已停用）。
   两路都**来自后端**，前端不自己猜哪些算「本期导入」。 */
function buildRowBase(allProds, importedProducts, reportRows, showAll) {
  const byId = {}
  /* v202：pid -> **导入顺序键**，行底顺序的唯一权威来源。三档（tier 越小越靠前）：
       tier 0 —— 有 `sort_no`：后端登记台账的模板行序（= 批次基准 + 模板行号）⇒ **模板序**
       tier 1 —— 无 `sort_no` 但在 `importedProducts` 里：**存量期次**（v202 之前导入的行，
                迁移补列时一律为 0）或迁移未跑到的库。用**数组下标**作次序 ——
                因为后端那条 SQL 已经按 `(sort_no 是否>0, sort_no, r.id)` 排好，下标即
                「**登记插入序**」。实测 tenant_1：期次 9 与期次 13 的登记序 **154 行逐行相同**
                （同一模板导两次），而它与 `products.id DESC` 恰是反的 ⇒ 登记序就是模板序。
       tier 2 —— 不在 `importedProducts` 里（小程序报单 / 手工新增 / 已删登记）：排在最后。
     🔴 **为什么不做「把存量行 sort_no 按 id 序回填」**：那是对生产库的一次批量数据改写，
        而同样效果在这里用**读端兜底**就能拿到 —— 零数据写入、零回滚风险、对老库同样生效。
        判据：**能用读端口径解决的，就不要动存量数据。** */
  const impOrder = {}
  ;(importedProducts || []).forEach((p, i) => {
    const pid = Number(p.id)
    byId[pid] = byId[pid] || p
    if (pid in impOrder) return
    const sn = Number(p.sort_no) || 0
    impOrder[pid] = sn > 0 ? { t: 0, k: sn } : { t: 1, k: i }
  })
  const reportById = {}
  ;(reportRows || []).forEach(r => { if (r && r.product_id) reportById[Number(r.product_id)] = r })
  const refIds = new Set([...Object.keys(byId).map(Number), ...Object.keys(reportById).map(Number)])
  const gridIds = new Set(allProds.map(p => Number(p.id)))
  const off = []
  refIds.forEach(pid => {
    if (!pid || gridIds.has(pid)) return
    off.push(asProdRow(byId[pid] || reportById[pid] || { id: pid }))
  })
  const keep = showAll ? allProds : allProds.filter(p => refIds.has(Number(p.id)))
  // v179：给「确实来自在售档案」的行显式打 offArchive=false —— hiddenByRowBase 靠这个标记把
  //   「在售档案行」与「档案外的行（true）／用户手工补录行（undefined）」区分开，
  //   否则「另有 N 个在售商品未显示」会多减掉档案外的行（实测少报 5）。
  //   ⚠️ v1023 起 `allProds` **会被复用**（「小程序上架」面板的 `shelfAllProds` 存的就是它），
  //      但这里只**新增**一个 `offArchive` 字段、不改任何既有字段，面板只读 id/name/barcode/brand
  //      ⇒ 就地打标仍然无副作用。**若日后要在这里改写既有字段，必须先想清楚面板那一侧。**
  keep.forEach(p => { p.offArchive = false })
  /* v202（2026-09-19）**按导入模板行序排列** —— 用户诉求原话：
     「预报订单模板导入后，系统中显示的商品名称排序与导入模板中的商品名称排序不一致。
       请调整系统逻辑，使导入后系统中的商品名称排列顺序与导入模板中的商品名称顺序
       完全保持一致，不受其他排序规则影响。」
     🔴 为什么必须在**这里**排（这是本 bug 的根因所在）：行底两个来源各自带一套
        与模板无关的顺序，而 `keep` 的顺序直接决定表格行序（`rowBase.map` 逐行映射）——
        · `allProds` 来自 `/api/products/grid`，是 `ORDER BY id DESC`
          （routers/data.py::products_grid → product_list 的排序）⇒ 顺序 = **建档顺序倒排**。
          模板最后一行若是新商品，它反而顶到最前。**实测 tenant_1 期次 9**：模板首行
          「红桶（福宝下单）」(pid 1475) 沉到末尾，页面首行成了「简爱酸奶吸吸乐…」(pid 1608)。
        · `off` 来自 `refIds` 这个 Set 的插入顺序（= byId 的键序），同样与模板无关。
        ⇒ 前端 `sortedRows` 默认 `sortKey='none'` 原样透传，所以页面**逐行**复现了上面那个错序。
     排序规则（`Array.prototype.sort` 在现代 JS 引擎是**稳定**的）：
        ① 两侧都有顺序键 → 先比 tier（0 在 1 前）、再比次序 k
        ② 只有一侧有 → 有键的在前
        ③ 两侧都没有 → 返回 0，保持原有相对顺序
     为什么「不在登记台账里」的排后面而不是按 id 插进去：它们**不属于这份模板**
        （小程序报单 / 手工新增），插进模板行之间会把「模板顺序」切碎，用户看到的仍是不一致。 */
  const out = keep.concat(off)
  const rank = p => impOrder[Number(p.id)] || null
  out.sort((a, b) => {
    const ao = rank(a), bo = rank(b)
    if (ao && bo) return (ao.t - bo.t) || (ao.k - bo.k)
    if (ao) return -1
    if (bo) return 1
    return 0
  })
  return out
}
/* v179：勾选「显示全部商品」必须**立刻**换行底 —— 否则它就是个假旋钮：
   行底只在 loadCross（查看态）/ loadEditGrid（编辑态）里构建，只改 ref 的话
   勾选框会选中、表格纹丝不动（真机实测：勾上前 158 行、勾上后仍是 158 行）。
   查看态直接重载交叉表（纯读）；编辑态先落草稿再重载，保证未提交的改动不丢。 */
watch(showAllProducts, () => {
  if (editMode.value) { saveDraftNow(); loadEditGrid() } else loadCross()
})
// 统一行匹配：商品名 / 厂家编码 / 条码（含后 4 位末尾片段）
// 口径与小程序商品搜索、后端 _build_product_search 保持一致：数字输入优先命中条码，>=3 位再放宽到末尾匹配
function rowMatchText(r, f) {
  if (!f) return true
  if (!r) return false
  if (String(r.name || '').toLowerCase().includes(f)) return true
  if (String(r.product_code || '').toLowerCase().includes(f)) return true
  const bc = String(r.barcode || '').toLowerCase()
  if (bc && (bc.includes(f) || (f.length >= 3 && bc.endsWith(f)))) return true
  /* v215：补拼音首字母 —— **必须与商品名候选面板同口径**（`matchMasterOne`），
     否则会出现「在筛选框里搜得到、在商品名格搜不到」这种同屏两套答案。
     ⚠️ `f` 已被 lower 过，而 `pyMap` 里存的是大写串 ⇒ 两边都转小写再比。 */
  const py = pyMap.value[String(r.product_id)]
  if (py && py.toLowerCase().includes(f)) return true
  return false
}
/* v616：「这行现在看不看得见」的**唯一实现** —— 查看态 rowVisible 与编辑态 rowBaseShown 都只调它。
   🔴 为什么要合并（此前是两份几乎相同的实现）：
      v607 的事故就是「品牌条件只写进了 rowVisible，rowBaseShown 漏了」⇒ 编辑态点品牌纹丝不动、
      保存退回查看态才突然生效。两份实现 = 迟早再分叉一次。现在新增任何筛选条件只改这里一处，
      两态天然同口径；将来若必须分态判断，也要在这里加参数，而不是另起一份。
   调用面比「渲染」更广：复制报单 / 区间统计 / 跳转到下一行都用它 ⇒ 改语义前先搜调用点。 */
function rowFilterPass(r, skipCycle, skipFactory) {
  if (!r) return false
  const f = (filterText.value || findText.value || '').trim().toLowerCase()
  if (f && !rowMatchText(r, f)) return false
  /* 🔴 v654：这里必须是逐行纯函数 `rowSum(r)`，**不能**用 `rowSumOf(r)`。
     `rowSumOf` 内部读全表 `rowSumArr.value` 来注册依赖 ⇒ 每一行的 `v-show`（rowBaseShown）
     都挂在全表合计上，任一格变更就把 294 行全部重渲染，拆行组件等于白拆。
     两者取值口径完全相同（rowSumOf 只是 rowSumArr 建的 WeakMap 缓存，未命中时回落到 rowSum），
     差别只在「依赖范围」。 */
  if (hideZeroReport.value && rowSum(r) <= 0) return false
  if (!passColFilter(r)) return false
  // v607：品牌筛选走 brandSelSet（Set 命中 O(1)，本函数每帧按行调用）
  if (brandSel.value.length && !brandSelSet.value.has(rowBrand(r))) return false
  // v673：今日下单 —— 只留「今天按它自己的下单日节奏该下单」的行（未设 ⇒ 每天，恒命中）
  if (todayOnly.value && !rowOrderHit(r)) return false
  /* v956（A1/B1/C1）：到货周期独立筛选 —— 单选档，'all'=不过滤；否则只留该档。
     🔴 与 rowOrderHit 是**正交且叠加**：今日下单答「哪天该下」，到货周期答「下了几天到」。
     两个都开着 = 今天该下的、且 +N 天到的 ⇒ 正好给「同一天按到货日拆开下单」用。
     `skipCycle=true` 只给候选计数用（数某档在全期有多少行），不参与真实筛选。 */
  if (!skipCycle && cycleSel.value !== 'all' && rowCycle(r) !== cycleSel.value) return false
  /* v1020：分厂独立筛选 —— 第三个正交维度（哪个厂发货）。'all'=不过滤；
     UNSET_FACTORY 档只留未填分厂的行；具体档只留 factory 完全等于该字符串的行。
     `skipFactory=true` 只给分厂候选计数用（数各厂在其它筛选下有多少行）。 */
  if (!skipFactory && factorySel.value !== 'all') {
    const f = rowFactory(r) || UNSET_FACTORY
    if (f !== factorySel.value) return false
  }
  return true
}
function rowVisible(r) { return rowFilterPass(r) }
// 热力色：绝对值档位（用户 2026-09-23 拍板）—— 不再按「占全场最大值的比例」分档，
// v253 改「绝对值档位 + 预警」：兼顾美观（绿=正常量大，扫读谁订得多）与预警（大单风险）。
// 语义：<100 干净无底色；100~499 浅绿；500~1499 绿（健康大单）；
//   ≥1500 且 ≤ 该商品 AI 周预测总量(r.ai) ⇒ 琥珀「大单留意/可能积压」；
//   > 该商品 AI 周预测总量 ⇒ 红「单客户订量超过整个商品预测需求，极可能填错或严重积压」。
// 红色是数据驱动（对 r.ai 比对），不依赖拍绝对数；r.ai 缺失时退回纯绝对值档（无红）。
const WARN_ABS = 1500 // 琥珀档绝对门槛（可调）：没有 AI 预测时的兜底大单阈值
/* P0(v376)：热力色 + 悬停说明合并成一个按格 memo。
   原来 heatStyle / heatTitle 各 parseInt(r.qtyByUnit[uname]) 一次 ⇒ 同一格重复解析 2 次，
   3234 格 ⇒ 6468 次 parseInt + 6468 次函数调用 / 渲染。合并后：一次解析、同时产出 style 与 title。
   缓存以「行对象 → 列名」为键；命中前**逐项校验原始值 / r.ai / r.unit**（任一变化即重算），
   所以不会读到旧颜色；WeakMap 以行为键 ⇒ 换期次 / 重载后行对象被替换，旧条目自动回收，无泄漏。
   ⚠️ 三个字段必须在返回缓存前**无条件读取**，否则 Vue 收集不到依赖，热力色不会跟着数据刷新。 */
const _heatMemo = new WeakMap()
function heatOf(r, uname) {
  const raw = r.qtyByUnit[uname]
  const ai = r.ai, unit = r.unit
  let m = _heatMemo.get(r); if (!m) { m = new Map(); _heatMemo.set(r, m) }
  const hit = m.get(uname)
  if (hit && hit.raw === raw && hit.ai === ai && hit.unit === unit) return hit
  const v = parseInt(raw) || 0
  let style = {}, title = ''
  if (v >= 100) {
    if (ai != null && v > ai) {
      style = { background: 'var(--danger-bg)', color: 'var(--danger-txt)' }
      title = '红色：本格订量已超过该商品 AI 周预测总量（' + fmt(ai) + unit + '），疑似填错或严重积压，请核对'
    } else if (v >= WARN_ABS) {
      style = { background: 'var(--warn-amber-bg)', color: 'var(--warn-amber)' }
      title = '琥珀色：大单，留意是否会导致库存积压'
    } else if (v >= 500) {
      style = { background: 'var(--heat-3-bg)', color: 'var(--heat-3-txt)' }
    } else {
      style = { background: 'var(--heat-2-bg)', color: 'var(--heat-2-txt)' }
    }
  }
  const obj = { raw: raw, ai: ai, unit: unit, v: v, style: style, title: title }
  m.set(uname, obj)
  return obj
}
const sortedRows = computed(() => {
  const rows = cross.value.rows
  if (sortKey.value === 'none') return rows
  const arr = [...rows]
  const dir = sortDir.value === 'asc' ? 1 : -1
  arr.sort((a, b) => {
    let av, bv
    if (sortKey.value === 'name') { av = (a.name || ''); bv = (b.name || '') }
    else if (sortKey.value === 'qty') { av = rowSum(a); bv = rowSum(b) }
    else { av = amountValue(a); bv = amountValue(b) }
    if (typeof av === 'string') return av.localeCompare(bv, 'zh') * dir
    return (av - bv) * dir
  })
  return arr
})
const renderModel = computed(() => {
  const base = sortedRows.value.filter(r => rowVisible(r))
  if (groupBy.value === 'none') {
    return base.map((r, i) => ({ kind: 'row', r, zi: i, gkey: '' }))
  }
  const map = new Map()
  const gk = groupBy.value
  base.forEach(r => {
    let key
    if (gk === 'category' || gk === 'brand') { const m = prodMeta.value[r.product_id] || {}; key = (m[gk] || '未分类') }
    else { const v = r[gk]; key = (v != null && v !== '') ? String(v) : '未分类' }
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(r)
  })
  const out = []
  let zi = 0
  for (const [key, rs] of map) {
    const sub = { qty: 0, amount: 0 }
    // v184e：小计金额改用 amountValue（进价/箱 × 最终下单箱），与「下单金额(进价)」列同源；qty 仍为合计(小单位) 与「合计(小单位)」列同源。
    rs.forEach(r => { sub.qty += rowSumOf(r); sub.amount += (amountValue(r) || 0) })
    out.push({ kind: 'group', key, label: key, subtotal: sub })
    rs.forEach(r => out.push({ kind: 'row', r, zi: zi++, gkey: key }))
  }
  return out
})
function toggleGroup(key) { openGroups.value = { ...openGroups.value, [key]: !(openGroups.value[key]) } }
function onSort(key) {
  if (sortKey.value === key) { sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc' }
  else { sortKey.value = key; sortDir.value = 'desc' }
}
function sortInd(key) { return sortKey.value === key ? (sortDir.value === 'asc' ? 'arrow-up' : 'arrow-down') : '' }

/* ============ 表体工程化增强（T1-T8）：选中/内联编辑/展开/虚拟滚动/行状态/行操作/冻结列/空加载态/键盘a11y ============ */
const crossLoading = ref(false)

/* v267（2026-09-24）无报单汇总权限 —— 「入口已撤、深链/书签仍能进来」的那一态。
   为什么必须有这一态（而不是继续靠 loadCross 的 catch 兜）：
     ① **措辞**：`/api/forecast-submissions/summary` 对非 admin/boss/supervisor 返回 403
        「仅管理员 / 老板 / 主管可查看报单汇总」。此前 catch 里一律 `toast('交叉表加载失败: …')`
        —— 把**权限不足**说成了**系统故障**，用户会去重启/找客服，而正确动作是换个账号。
     ② **持久性**：toast 几秒后自动消失，之后页面只剩「空表 + 一排永久灰按钮」，
        用户不知道是"没数据"还是"没权限"（真机实测：6 秒后 toast=[]、按钮 disabled=true、0 报错）。
     ③ **省一次注定失败的请求**：`loadCross()` 是 `Promise.all([summary(), products.grid()])`，
        403 会让**整函数 reject** ⇒ `cross.value` 永不被赋值 ⇒ `cross.period` 恒 null
        ⇒ 连「补货建议」按钮都恒 disabled（`:disabled="!cross.period"`）。
   判据来源与后端逐字同源（`roles.js::FORECAST_SUMMARY_ROLES` ← 后端 `SUMMARY_ROLES`，有 AST 护栏），
   不是前端另猜一份。⚠️ 角色未知时不拦（fail-open），理由见该函数注释。 */
const summaryDenied = computed(() => !canViewForecastSummary(store.user.role))

/* v267：**服务端实际拒绝了汇总**（纵深防御那一路）。与 `summaryDenied`（按角色预判）分开存：
   预判会因为白名单漂移而落空，服务端拒绝不会 —— 两者任一为真，表格区都要给常驻说明。
   模板判据 = `summaryDenied || crossDenied`。 */
const crossDenied = ref(false)

/* 🔴 v347（2026-09-30）：**模块级**拒绝态（`/api/forecast/*` ⇒ 模块 `forecast`）。
   与上面两个的区别是**判的轴不同**：`summaryDenied` / `crossDenied` 判的是**角色白名单**
   （谁能看全公司报单汇总），这里判的是**模块开关**（这个角色的权限里有没有「预报订货管理」）。
   v347 把 `/api/forecast/*` 从 `data` 拆到窄模块 `forecast` 之后才需要它：
     · 库管持 `data`、**没有** `forecast` ⇒ 他仍能从深链 / 书签进 `/forecast`
       （入口已消失，但守卫 `router/index.js::beforeEach` **只判角色轴**，
        而库管在本租户 `custom_roles` 里 ⇒ `roleGateOpen` 第 ③ 档让位 ⇒ 放行），
     · 而页内 `loadPeriods()` 会 403，它的 catch 此前是**静默**的
       ⇒ 页面渲染成一个「有页头、有按钮、没有任何期次」的空壳，**零报错、零说明**。
   这正是本项目最忌讳的形态（静默失效伪装成能力缺失）；而且它是 v347 **新引入**的
   （改前库管持 `data`，这个接口是 200）⇒ 属于本批改动带来的新路径，必须一并显式化。
   判据取**状态码** `err.status === 403`（契约），不解析中文文案（文案会变）。
   ⚠️ 它只管**模块**被拒；「接口抖动 / 超时」仍走静默 —— 沿用 v193 的取舍，
      避免网络抖一下就让页面乱报原因（那时用户等一会就好，不需要动手）。 */
const forecastDenied = ref(false)
// v651：模块被拒（403）⇒ 不页内挂解释横幅，改走与路由守卫一致的「回工作台 + 一句提示」。
watch(forecastDenied, (v) => {
  if (v) router.replace({ path: '/workbench', query: { denied: '预报订单管理' } }).catch(() => {})
})

const selectedPid = ref(null)
const expandedRows = ref({})            // pid -> true 展开明细
const frozenKey = ref('name')           // 冻结列：name | product_code | none
const rowStates = ref({})               // pid -> 'loading' | 'error' | 'disabled'
/* v611：查看态数量格只读提示「每次页面加载只说一遍」，避免连点几个数字就刷一串 toast。 */
const roHintShown = ref(false)
/* v591：构建号只读展示（来源是 `main.js` 写入的 window.__HG_BUILD__，唯一定义处）。
   为什么放进「修改日志」面板：部署后「页面没变化」几乎每次都先怀疑代码、其实是**标签页没刷新**，
   有个能对着念的号，一眼就能分清「代码没生效」还是「浏览器还是老包」。 */
const hgBuild = (typeof window !== 'undefined' && window.__HG_BUILD__) || '未知'
const activeCell = ref({ pid: '', ci: 0 })   // 键盘漫游激活格
const scrollTop = ref(0)
const viewportH = ref(600)
const scrollEl = ref(null)
/* v581：`viewportH` 的 600 只是占位 —— 虚拟滚动按它决定「这一屏渲染多少行」，
   初值比真实可视高度小 ⇒ 少渲染，底部留 spacer 空白（用户看到的就是这个）。
   挂载后补一次实测；分页/切页签重挂组件时同样生效。 */
onMounted(() => {
  nextTick(() => { if (scrollEl.value) viewportH.value = scrollEl.value.clientHeight })
})
/* v628：表体高度上限提到 `calc(72vh + 119px)` 后，多了一段「首帧内容高 < 上限 → 数据到达后长到上限」
   的过渡：clientHeight 会变，而 `viewportH` 只在滚动 / 进全屏时更新 ⇒ 首屏按小高度算渲染窗口，
   少渲染几行、底部留一片 spacer 空白（v581 同族坑，只是这次的诱因从"初值 600"变成"高度上限变高"）。
   用 ResizeObserver 兜住：表体真实可视高一变就重算。
   ⚠️ 用 watch 跟 `scrollEl` 而不是在 onMounted 里 observe 一次：`.cross-viewport` 挂在
      `v-if="!editMode"` 分支上 —— 进编辑态时元素被卸载，`scrollEl` 变 null，观察者必须一起断开，
      否则会盯着一个已经不在文档里的节点（不报错，只是从此失效）；切回查看态重绑即可。 */
let vpRO = null
let vpRAF = 0
function _bindVpObserver (el) {
  if (vpRO) { vpRO.disconnect(); vpRO = null }
  if (!el) return
  viewportH.value = el.clientHeight
  if (typeof ResizeObserver === 'undefined') return
  vpRO = new ResizeObserver(() => {
    cancelAnimationFrame(vpRAF)
    vpRAF = requestAnimationFrame(() => { if (scrollEl.value) viewportH.value = scrollEl.value.clientHeight })
  })
  vpRO.observe(el)
}
watch(scrollEl, (el) => _bindVpObserver(el), { immediate: true })
onBeforeUnmount(() => { if (vpRO) { vpRO.disconnect(); vpRO = null } cancelAnimationFrame(vpRAF) })
/* v917：`crossFoot` / `editFoot` 两个 ref 已删 —— 合计条搬进滚动容器后，横滚与高度都不再
   需要 JS 补丁（同一张滚动画布，天然对齐；它自己占流内高度，滚到底正好贴住最后一行）。
   原来那两个 ref 只服务 `--foot-sl` 位移与 `--foot-h` 垫片，两者都已作废。 */
/* v581：这三个常量是**虚拟滚动的唯一高度依据** —— spacer 的上下占位、渲染窗口的起止行、
   滚动到某商品时的落点，全按它们累加。一旦与实际渲染高度不符，就会出现
   「只渲染 N 行 + 表体底部一大片空白」（多算）或「挤成一团、滚动跳行」（少算）。
   实测（cozy 档、真实产物 CSS、无头 Chrome）：纯品名行 **21px**（--fc-cell 20 + 1px 分割线）、
   品名下多一行（规格副行 / 系统建议）各 **+13px** ⇒ 34px；分组行 24px、明细行 134px。
   ⚠️ 旧值 34/30/132 是 v577 把行高从 35 压到 21 **之前**的量级；v577 只改 CSS、没同步这里，
      导致 700px 视口按 34 算只渲染 29 行，而实际这 29 行仅占 609px ⇒ 91px 空白。
   改动纪律：再动 `.cross-tbl` 行高，必须同步这四个数（或用 v581 探针复测）。 */
const ROW_H = 21, GRP_H = 24, DET_H = 134, SUB_H = 13
const OVER = 8                            // 虚拟滚动上下缓冲行
const VSCROLL_MIN = 80                    // 行数超过此值才启用虚拟滚动
const vFocus = { mounted: el => { try { el.focus() } catch (e) {} } }

/* v189：**活跃行**唯一判据 —— 所有「合计」的分子分母都必须与被渲染的行同源。
   软删行（`_deleted`，见 delRowSoft）不进任何合计。此前只有 recomputeTotals 做了过滤，
   编辑网格表尾（foot / inline Σ）、编辑态汇总条（editTotalQty / editTotalAmount）都对
   **全量 rows** 求和 ⇒ 同屏两个「合计」对不上（只读表 3 箱、编辑表尾却是别的数）。
   判据只留这一份，别处一律引用，不再各写一遍 filter。 */
const liveRows = computed(() => cross.value.rows.filter(r => !r._deleted))

/* v1039：非导入量页面级快照（pid → { 客户列名: 非导入量 }），由 loadEditGrid 写入。
   用途与由来见 loadEditGrid 里赋值处的注释；保存差额时作兜底，列改名/删列同步迁移。 */
const nonImportSnap = ref({})

/* ══ v928（2026-11-16）列级「仅显示有报单」══════════════════════════════════════
   用户需求：「仅显示有报单」原来只筛**行**，希望**列**也生效 —— 部分客户对某个品牌
   根本不报单，先按品牌筛（如「新希望」）再勾这个开关，就能把没报单的客户列一起收起来，
   查看和改单都更直观。要求：列级效果与「仅员工报单」的隐藏逻辑保持一致。

   🔴 判据（唯一实现 `unitsWithReport`）：**当前看得见的这批行**里，该客户列有没有任何非零数量。
      · 「看得见的行」= `rowFilterPass` —— 与行级筛选同一把尺子（搜索 / 品牌 / 到货周期 /
        列筛选 / 今日下单 / 仅显示有报单全都在里面）。这正是用户要的语义：先筛品牌，再判列。
        换成 `cross.rows` 就错了 —— 那样客户只要在**别的品牌**上报过，这一列在新希望下也赖着不走。
      · 用 `Math.abs(v) > 0` 而不是 `> 0`：负数也是真报单（减单），藏掉等于丢信息。
      · 筛完 0 行 ⇒ 返回 `null` = 不藏列。否则整片客户列一起消失，看起来像 bug。

   🔴 与「仅员工报单」同纪律（用户点名要对齐，也是 v2026-1112 定下的铁律）：
      **只隐藏视图**。`cross.units` / `data-c` / `ci` / `ui` / 保存载荷 / 合计 / 复制 / 导出
      全部照旧含全部列；隐藏只在渲染层做（表头表体表尾 v-show + `<col>` 宽 0）。
      ⇒ 不会有一处下标错位，也不存在「藏起来的列被漏掉、保存后丢报单」。

   ⚠️ 只在 `hideZeroReport` 开着时才算（关着直接 `null`）⇒ 默认路径零开销、零行为变化：
      不勾这个开关时，连 `liveRows`/`rowFilterPass` 都不读（Vue 只登记真正读到的依赖），
      改单态每敲一格也**不会**连带重渲染父模板。
   ⚠️ 已知边界（与行级同一性质、接受）：改单态把某列最后一个数清成 0 时，这一列会当场收起。
      这与「勾着仅显示有报单、把某行数量清空、整行消失」是同一条规则，不是新坑。 */
const unitNameSet = computed(() => new Set((cross.value.units || []).map(u => u.name)))
const unitsWithReport = computed(() => {
  if (!hideZeroReport.value) return null
  const units = cross.value.units || []
  if (!units.length) return null
  const hit = new Set()
  let shown = 0
  for (const r of liveRows.value) {
    if (!rowFilterPass(r)) continue
    shown++
    const q = r.qtyByUnit || {}
    for (const u of units) {
      if (!hit.has(u.name) && Math.abs(parseFloat(q[u.name]) || 0) > 0) hit.add(u.name)
    }
  }
  return shown ? hit : null
})
/* 单点判据（全页唯一）：某列是否应被隐藏。两个开关在这里合流，不许别处再写一份。
   ⚠️ `unitNameSet` 那道闸是**必需的**：改单态的 `<col>` 与 `editTableW` 拿的是
      `editColKeys`（主档列 key 与客户名混在一起）⇒ 少了它，所有主档列都会被当成
      「不在有报单集合里」而整片隐藏。 */
function unitHiddenByName(name) {
  if (!name) return false
  if (internalOnly.value && externalSet.value.has(name)) return true
  const rep = unitsWithReport.value
  if (!rep || !unitNameSet.value.has(name)) return false
  return !rep.has(name)
}
function unitHidden(u) { return !!(u && unitHiddenByName(u.name)) }
/* 因「这批行里没报单」而收起的客户列数（**不含**「仅员工报单」藏掉的那些 —— 两个开关各说各的，
   混成一个数会让用户以为关掉一个就能全回来）。只用于文案，不参与任何渲染几何。 */
const hiddenUnitCount = computed(() => {
  const rep = unitsWithReport.value
  if (!rep) return 0
  return (cross.value.units || []).filter(u =>
    !rep.has(u.name) && !(internalOnly.value && externalSet.value.has(u.name))).length
})


/* ── v895：整期「取整方向」开关（2026-11-15 用户拍板「整期开关」方案）──────────
   「有的用户习惯向上取整」⇒ 做成**整期一键切**，而不是让他在分摊面板里逐行点
   （默认向下 ⇒ 几乎每行都有预填，逐行点等于开几十次面板）。

   取值去处：**写进每一行的 `r.roundDir`**（calc.js 的 roundDirOf 读它）。
   为什么不集中存一个 ref：`rowFinalQty` 的签名是 `(r)`，且全站 21 处调用都只传行 ——
   把方向挂到行上是唯一能让「列统计 / 复制报单 / 返利达成 / 分摊面板」自动同源的做法。

   ⚠️ 偏好**按人存在 localStorage**（不是按期次）：用户说的是"习惯"，习惯跨期次。
      跨设备不同步是已知代价 —— 真要同步得给 `forecast_periods` 加列，本轮不动后端。
   ⚠️ 切换后**必须重刷两态的行**（只读 cross.rows + 编辑 liveRows 是同一份 rows，
      见 loadEditGrid 复用），所以这里只需遍历 cross.rows 一次。 */
const ROUND_DIR_KEY = 'hergent.forecast.roundDir'
const roundDir = ref('down')
try {
  const _rd = localStorage.getItem(ROUND_DIR_KEY)
  if (_rd === 'up' || _rd === 'down') roundDir.value = _rd
} catch (e) { /* 隐私模式下 localStorage 抛异常 —— 用默认值即可，不影响功能 */ }
function applyRoundDir() {
  const d = roundDir.value === 'up' ? 'up' : 'down'
  for (const r of (cross.value.rows || [])) r.roundDir = d
}
function setRoundDir(d) {
  roundDir.value = d === 'up' ? 'up' : 'down'
  try { localStorage.setItem(ROUND_DIR_KEY, roundDir.value) } catch (e) {}
  applyRoundDir()
  /* 合计/金额全部由 rowFinalQty 派生 ⇒ 改完方向必须重算一次 grand
     （编辑表尾的 aggTotals 是 computed，会自动跟；只读 cross.grand 是普通字段，要手动刷）。 */
  recomputeTotals()
  toast(roundDir.value === 'up'
    ? '已改为「向上取整」：不足一箱按一箱订货，加减单会预填多订的那部分'
    : '已改为「向下取整」：不足一箱的零头不订，加减单会预填少订的那部分', 'ok')
}

/* ── v918：取整「下拉」的开关与选项（触发器在 RoundDirSeg.vue，面板在本页唯一一份）──
   选项文案与后果说明收在**同一个常量**里，面板 v-for 渲染 ⇒ 加一档只改这里，
   不会出现"面板写着 A、别处写着 B"。措辞按 v915 口径（**减单不分摊、只有加单才分摊**）：
   向下的差额是负数 ⇒ 门店不提这部分，由仓库现货顶上；向上的差额是正数 ⇒ 可再分摊给门店。
   这两句是这次改版的主要收益：旧版两颗按钮的 title 只在悬停时才能读到，而"向下=少订"这个
   翻译业务人得自己在脑子里做一遍。 */
const ROUND_DIR_OPTS = [
  { v: 'down', label: '向下　零头不订', desc: '少订零头；加减单是负数，门店提货量不变' },
  { v: 'up', label: '向上　零头也订一箱', desc: '多订一箱；加减单是正数，可再分摊给门店' }
]
const roundPopOpen = ref(false)
/* 触发按钮元素：`positionTbPop()` 按它的视口坐标定位。两态共用一份状态 —— 查看/改单
   本来互斥（同一时刻只有一个工具栏在 DOM 里），不存在"两个触发器同时存在各开一个"的情况。 */
const _roundTrigger = ref(null)
function toggleRoundPop (el) {
  /* v950：**双保险** —— 查看态那颗触发器已在模板里传 `disabled`（组件自己也不 emit），
     这里再挡一次：以后若有人把 `@toggle` 挂回查看态那一处，或者从别处程序性调用，
     都不至于在查看态弹出面板改了全站数字。
     判据用 editMode 而不是"有没有触发器元素"，因为 el 可能是旧引用、也拦不住无参调用。 */
  if (!editMode.value) return
  const open = !roundPopOpen.value
  _closePopPanes(open ? 'round' : '')      // 与品牌 / 到货周期 / 复制报单互斥（同一个遮罩）
  roundPopOpen.value = open
  _roundTrigger.value = el || null
  if (open) nextTick(() => positionTbPop(_roundTrigger.value))
}
function chooseRoundDir (v) {
  roundPopOpen.value = false
  /* 点当前已选中那档 = 只是想关掉面板：不重算、也不弹"已改为…"的 toast
     （toast 是**变更回执**，没变更却弹一句会让人以为改了什么）。 */
  if (v !== roundDir.value) setRoundDir(v)
}

/* ── v666：编辑网格**分批挂载** ────────────────────────────────────────────────
   用户 2026-10-24：「用笔记本电脑点『改单』、改报单数据的时候，卡顿还是很严重」。
   实测（4x CPU 模拟笔记本，生产同一份 dist）：
     · 点「改单」→ 第一个输入框可用 **864ms**，行数完全稳定 **3427ms**；
     · 单次长任务峰值 **936ms**（295 行 × 28 列 = 8252 个 input、2.3 万节点一次性同步建完）。
   v654~v656 优化的是「敲键 → reactive flush」（现 11.5ms，那部分没退化），**入口这段从没量过**。
   A/B 实测 `content-visibility: auto` 对 `tr` 无效（±1~4%，table 布局需要全行尺寸），
   唯一出路是**别一次建完**：首屏先 60 行（约 3 屏），其余在浏览器空闲时每批 24 行补上。
   🔴 判据是「首帧可用 + 长任务峰值」，**不是总时长** —— 活还是那么多，变的是用户多久能开始改。
   🔴 任何「按行号定位 DOM」的入口（focusCell / editRow）都必须先 `ensureRowsRendered`，
      否则 querySelector 找不到未挂载的行 ⇒ **静默 focus 失败**（点查错跳到第 200 行会没反应）。 */
const EDIT_FIRST_BATCH = 24        // 首批（100% 缩放下一屏出头）；实测 60 行在 4x 下要 700ms，太慢
const EDIT_FIRST_CAP = 32          // 🔴 缩小档的首帧上限：再多首帧长任务会回到 500ms+，违背 v666 初衷
const EDIT_SAFETY_CAP = 72         // 安全线上限，防极端缩放把首屏行数算爆（DOM 兜底）
const EDIT_BATCH = 24              // 后续每批；够小才把长任务切碎
const editRenderCount = ref(0)     // 0 / >=总行数 都表示「全渲染」

/* v746：🔴「一屏铺满要几行」必须**跟着缩放算** —— 与只读态 `vsWindow` 是同一个坑。
   真机实测（生产 1600×900，期次 42）：改单态每行 **21px**（= `ROW_H`），容器高 **536px**
   ⇒ 100% 时一屏 25.5 行，v666 的 24 行刚好「一屏出头」。
   但缩到 50% 后每行只剩 10.5px，同样 24 行仅占 252px ⇒ 下方空 **284px（半屏多）**，
   用户看到的是「缩小了反而更空」。
   注意 CSS `zoom` 只改视觉尺寸、**不动布局像素**（`offsetHeight` 恒 21），所以直接用
   「容器高 / (行高 × z)」即可，不需要再量一次 DOM。 */
function editRowsPerScreen() {
  const h = editMaxH.value || 0
  const z = zoomScale()
  if (h <= 0 || !Number.isFinite(z) || z <= 0) return EDIT_FIRST_BATCH
  return Math.ceil(h / (ROW_H * z))
}
/* 首帧行数：100% 档**逐值沿用** v666 的 24 行（默认表现一个像素都不变），
   仅缩小档按屏算，且受 `EDIT_FIRST_CAP` 约束（首帧长任务不能回到 500ms+）。 */
function editFirstBatch() {
  const h = editMaxH.value || 0
  if (zoomScale() >= 0.999 || h <= 0) return EDIT_FIRST_BATCH
  return Math.max(EDIT_FIRST_BATCH, Math.min(EDIT_FIRST_CAP, editRowsPerScreen() + 1))
}
/* 安全线 = 首屏**必须铺满**的行数（+1 行余量）。
   🔴 未达安全线时不许给击键让路：否则用户点完改单直接往格子里打字，
   `_lastGridTypeAt` 会一直把补齐循环挡回去 ⇒ 下方空白长期挂着（不是闪一下，是一直在）。
   🔴 100% 档、或容器高还没量到 ⇒ **沿用 v666 的节奏**（安全线 = 首批 24，下一帧照常 +24）。
      100% 时严格说 24 行还差 32px 才铺满（536/21=25.5），但那是原行为、且百毫秒内就被
      常规批次补上 —— 改它会动默认档的补齐序列，不值当。只在**缩放档**才按屏抬安全线。 */
function editSafetyFloor(total) {
  const h = editMaxH.value || 0
  if (zoomScale() >= 0.999 || h <= 0) return Math.min(total, EDIT_FIRST_BATCH)
  const floor = Math.max(EDIT_FIRST_BATCH, Math.min(EDIT_SAFETY_CAP, editRowsPerScreen() + 1))
  return Math.min(total, floor)
}
const editRowsShown = computed(() => {
  const rows = cross.value.rows || []
  /* 🔴 载入中不建任何行 —— 这条是分批真正生效的前提。
     点「改单」时 `editMode=true` 先落地、`loadEditGrid()` 随后才换掉 `cross.value`；
     这中间模板会拿**只读态那 295 行**渲染一次编辑网格（`editRenderCount` 还是 0 = 全量）
     ⇒ 首帧已经是 295 行，后面的分批等于没做（实测首帧 901ms，与改动前 864ms 一样）。
     载入中给空表（顶部本来就有「载入中…」），数据到位后从 24 行开始长。 */
  if (loadingEdit.value) return []
  const n = editRenderCount.value
  return (!n || n >= rows.length) ? rows : rows.slice(0, n)
})
const editPendingRows = computed(() => {
  const rows = cross.value.rows || []
  if (loadingEdit.value) return 0
  const n = editRenderCount.value
  return (!n || n >= rows.length) ? 0 : rows.length - n
})
let _editFillToken = 0
let _lastGridTypeAt = 0            // 最近一次在格子里敲键的时刻（补齐要让路给输入）
function fillEditRows(token) {
  const total = () => (cross.value.rows || []).length
  if (editRenderCount.value >= total()) return
  /* 🔴 必须「排到下一帧之后」，不能用 requestIdleCallback：实测首批之后浏览器判定主线程
     一直"忙"，十个批次在首帧绘制**之前**连着跑完 ⇒ 首帧仍挂 295 行、耗时 878ms，白改。
     双 rAF = 等这一批真的画出来，再排下一批。 */
  const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn))
  const step = () => {
    if (token !== _editFillToken) return          // 退出编辑 / 重新加载 ⇒ 本批作废
    if (!editMode.value) return
    const t = total()
    if (editRenderCount.value >= t) return
    /* 🔴 v746：安全线**优先于**击键让路 —— 先把首屏铺满，再谈让路。
       旧写法把让路放在最前面，于是「点改单 → 立刻在第一个格子打字」时补齐被无限期挡回，
       下方空白一直挂着（缩放后尤其明显：24 行只占半屏）。 */
    const floor = editSafetyFloor(t)
    const needFloor = editRenderCount.value < floor
    /* 用户正在连打（500ms 内有击键）⇒ 让路，免得补齐批次吃掉输入的那一帧。
       但只在**已铺满一屏**之后才让（见上）。 */
    if (!needFloor && Date.now() - _lastGridTypeAt < 500) { nextFrame(step); return }
    editRenderCount.value = needFloor
      ? floor                                                        // 一步补到铺满（单批增量 ≤ 28 行，可控）
      : Math.min(t, editRenderCount.value + EDIT_BATCH)
    if (editRenderCount.value < t) nextFrame(step)
  }
  nextFrame(step)
}
/* 每次重建编辑网格（进改单 / 保存后回填 / 换期次）都从首屏开始 */
function resetEditRender() {
  const total = (cross.value.rows || []).length
  const my = ++_editFillToken
  /* v746：按当前缩放算首批。`editMaxH` 此刻可能还是 0（只读态被清零、进改单后才由
     recalcEditHeight 量出）⇒ `editRowsPerScreen` 内部回退成 24，等于旧行为，不会算错；
     真正的高度稍后由 `_topUpEditRowsForZoom` 补上。 */
  editRenderCount.value = Math.min(total, editFirstBatch())
  fillEditRows(my)
}
/* v746：`editMaxH` 是**进改单之后**才量出来的（只读态被清零）⇒ 首批若早于它算，
   只能回退成 24（旧行为）。量到真高度 / 缩放变化后在这里补一次到「铺满一屏」，
   否则「先缩到 50% → 再点改单」这一路仍然是 24 行 + 下方空半屏。
   只在**未达安全线**时动手，单批增量 ≤ 28 行，不会造出长任务。 */
function _topUpEditRowsForZoom() {
  if (!editMode.value || loadingEdit.value) return
  const t = (cross.value.rows || []).length
  if (!t || editRenderCount.value >= t) return
  const floor = editSafetyFloor(t)
  if (editRenderCount.value >= floor) return
  editRenderCount.value = floor
  fillEditRows(_editFillToken)
}
/* 按行号定位 DOM 之前必须调：把渲染窗口撑到目标行。
   返回 true 表示「刚撑开过」，调用方若在**同一个 tick 里**就要查 DOM，需等 nextTick。 */
function ensureRowsRendered(ri) {
  if (!editMode.value) return false
  const total = (cross.value.rows || []).length
  const want = Math.min(total, (Number(ri) || 0) + EDIT_BATCH)
  if (want <= editRenderCount.value) return false
  editRenderCount.value = want
  return true
}
/* v666：加/删行后行数变了 —— 原本已经展示到末尾的，直接跟到新长度（新增那几行成本极小）；
   否则补齐循环会因为「count >= total」提前停住，新增的行**永远不会显示**（用户以为没加上）。 */
watch(() => (cross.value.rows || []).length, (n) => {
  if (!editMode.value) return
  if (editRenderCount.value >= n - 1) editRenderCount.value = n
  else fillEditRows(_editFillToken)
})

/* v656：**聚合值单遍计算**（ForecastAgg 的数据源）。
   背景（v655 达标后遗留的 ~60ms flush）：v655 把表尾/汇总条拆成 ~40 个 ForecastAgg
   实例，但每个实例各自对 liveRows 做全表扫描（21 个 footUnitSum + ~13 个 footMaster
   + qty/boxes/amount/extra/final/suggest/zero/boxMiss…）⇒ 改一格 = 每个实例全表跑一遍
   （295 行 × rowSum/rowBoxes/amountValue…），这就是停手后 flush 降不到 20ms 以下的主因。
   改为**父组件一遍算完所有槽位**，Agg 实例只读自己的槽：
   - 口径与 v655 版逐字一致：同一批 calc 纯函数、同一条 liveRows 行序、同一累加顺序
     ⇒ 显示值逐字节相同（渲染指纹零差异是验收线，不是感觉）；
   - 经 rowCtx 下发（reactive 解包），**父模板不读它** ⇒ 父 render effect 不订阅，
     v655 的 parentRenders=0 不回归；
   - Vue 3.5「computed 值不变则不通知」保证：只有自己槽位变了的 Agg 才重渲染。
   🔴 新增槽位必须同步 ForecastAgg.vue 的 val switch —— 两边是同一份口径，别写出两把尺。 */
const aggTotals = computed(() => {
  /* 🔴 v893（2026-11-14 用户报障：改单态筛品牌后合计仍给全品牌数）：
     本槽位的 `qty/boxes/amount/extra/final/suggest/boxMiss/unitSum/masterSum` 全部改成
     **只累加「筛出来的行」**（Excel SUBTOTAL 语义），判据与渲染共用 `rowFilterPass` ——
     与只读态 `footTotals` 是同一把尺子，两态不会再各说一种数。
     · 不筛时（`cfOn=false`）只跑一遍累加（`filt` 为 null，直接复用 `full`），零额外开销；
       筛时跑两遍，其中一遍是**已经为渲染算过的** `rowFilterPass`，不值得再单独优化。
     🔴 `zero` 例外，**恒按全表**：它是「已隐藏 N 个零报单」这句文案的来源，
        而 `hideZeroReport` 本身就在 `cfOn` 里 —— 拿筛后行集去数，一开开关就恒为 0，
        文案会变成「已隐藏 0 个零报单」（比不筛更误导）。
     🔴 这里的数**只供显示**。保存/推送/导出另走 `editTotalQty/Amount/Boxes`（恒全量，
        见那三个 computed 的注释）—— 合计跟筛选走，但「存进去的东西」绝不跟着缩水。 */
  const allRows = liveRows.value
  const units = cross.value.units
  const numCols = visibleCols.value.filter(c => c.edit === 'num')
  const blank = () => {
    const o = {
      qty: 0, boxes: 0, amount: 0,
      viewExtra: 0,                  // viewExtraQty：加减单(小单位) 之和（只读表尾）
      editExtra: 0,                  // editExtraQty：加减单(小单位) 之和（编辑表尾）
      finalQty: 0, suggest: 0, zero: 0, boxMiss: 0, rows: 0,
      unitSum: {}, masterSum: {},
    }
    for (const c of numCols) o.masterSum[c.key] = 0
    return o
  }
  const full = blank()
  const filt = cfOn.value ? blank() : null
  const add = (t, r, s) => {
    t.qty += s
    t.boxes += rowBoxes(r)
    t.amount += (amountValue(r) || 0)
    t.viewExtra += extraShowSmall(r)
    /* v895：两态表尾都换成**小单位显示值**（含系统预填）—— 与格内、与表头同一把尺子。 */
    t.editExtra += extraShowSmall(r)
    t.finalQty += rowFinalQty(r)
    t.suggest += (Number(r.suggest) || 0)
    if (boxMissing(r)) t.boxMiss++
    t.rows++
    for (let ui = 0; ui < units.length; ui++) {
      const n = units[ui].name
      // v661：列合计也要带上该列分摊到的量（否则表尾列合计与格内显示值对不上）
      t.unitSum[n] = (t.unitSum[n] || 0) + (Number(r.qtyByUnit[n]) || 0) + allocOfStore(r, n)
    }
    for (let i = 0; i < numCols.length; i++) {
      const k = numCols[i].key
      t.masterSum[k] += (parseFloat(r[k]) || 0)
    }
  }
  for (const r of allRows) {
    /* v661：合计走 `rowSumAll`（报量 + 分摊），与门店列显示值同源 —— 门店列加了分摊，
       合计不加就会「各列加起来 ≠ 合计」。 */
    const s = rowSumAll(r)
    if (s <= 0) full.zero++
    add(full, r, s)
    if (filt && rowFilterPass(r)) add(filt, r, s)
  }
  const t = filt || full
  return {
    qty: t.qty, boxes: t.boxes, amount: t.amount,
    viewExtra: t.viewExtra, editExtra: t.editExtra, finalQty: t.finalQty,
    suggest: t.suggest, boxMiss: t.boxMiss,
    unitSum: t.unitSum, masterSum: t.masterSum,
    zero: full.zero,                 // 恒全表，见上方注释
    rowsShown: t.rows,               // 当前合计覆盖了多少行（编辑态汇总条「筛选后 N / 共 M 行」）
    rowsTotal: allRows.length,
    /* v893：改单态筛选生效时右侧要给「全期」对照。**必须取 `full`（全表）而不是 `cross.grand`**
       —— 改单态的 cross 是 `loadEditGrid` 另行构建的，grand 只填了 sku/qty/amount=0
       （见 buildEditCross），拿它当全期金额会显示 ¥0（真机第一版就是这样被抓到的）。 */
    allQty: full.qty,
    allAmount: full.amount,
  }
})

function recomputeTotals() {
  /* v895：每次重算前先把「取整方向」刷到所有行上 —— 这里覆盖了**全部**装载路径
     （loadCross / loadEditGrid / 草稿恢复 / 删行后重算），新行不会漏带方向。
     ⚠️ 方向是 `r.roundDir`（calc.js 的 roundDirOf 读它），不是 ref —— 见 setRoundDir 注释。 */
  applyRoundDir()
  const rows = liveRows.value
  const units = cross.value.units
  // v661：列合计 / 合计(小单位) 都带上分摊（与格内显示值、`rowBoxes` 同源）
  cross.value.colTotals = units.map(u => rows.reduce((s, r) => s + (r.qtyByUnit[u.name] || 0) + allocOfStore(r, u.name), 0))
  cross.value.grand = {
    sku: rows.length,
    qty: rows.reduce((s, r) => s + rowSumAll(r), 0),      // 合计(小单位)
    boxes: rows.reduce((s, r) => s + rowBoxes(r), 0),     // 合计(箱)
    // v184e：报单金额合计 = 最终下单(箱) × 单价(进价/箱)，与只读表「下单金额(进价)」列同源。
    amount: rows.reduce((s, r) => s + (amountValue(r) || 0), 0),
  }
}
/* v207：表尾「合计(箱)」必须说清有多少行**没被算进去**（判据见 boxMissing —— 唯一来源）。
   表尾只是「能换算的行」之和；不报出行数，用户会看到表尾比逐行相加少一截却找不到原因。 */
const boxMissingRows = computed(() => liveRows.value.filter(boxMissing))
/* ===== v666：筛选生效时的合计（Excel SUBTOTAL 语义）= **只算筛出来的行** =====
   用户 2026-10-30 拍板：「合计跟筛选走 + 标注全期」。
   🔴 为什么不改 `cross.grand` 而要另算一份：grand 是「整期合计」，还被推送/导出等口径引用
      （push 的 total_qty 走 editTotalQty、导出走 cross.grand）—— 把它换成筛选值，等于把
      「这个期次一共多少」偷偷改成「你筛出来多少」，那是另一类事故。
      故：**显示层**用它，**数据层**一个字段都不动。
   ⚠️ 判据必须与渲染同一把尺子（rowFilterPass）—— 否则「筛出来的行」和「加起来的值」会对不上。 */
const cfOn = computed(() => cfCount() > 0
  || !!(filterText.value || '').trim() || !!(findText.value || '').trim()
  /* v673：🔴 这里与 `anyRowFilterOn`（空态判据）是**两处**必须同改的枚举 —— 漏这一处，
     点「今日下单」行真的少了、但底部汇总条还挂着「187 个商品」的不带筛选口径
     （= 数字与屏幕不同源，实测就是这样被抓到的）。 */
  || hideZeroReport.value || brandSel.value.length > 0
  || todayOnly.value || cycleSel.value !== 'all' || factorySel.value !== 'all')  // v956 到货周期 / v1020 分厂都是挡行条件，汇总条必须跟着变口径
const footTotals = computed(() => {
  const rs = liveRows.value.filter(r => rowFilterPass(r))
  const units = cross.value.units
  return {
    rows: rs.length,
    total: liveRows.value.length,
    /* v705：`cross.colTotals`（无筛选时的列合计）自 v661 起含该列分摊 ⇒ 筛选后这一份必须同口径，
       否则「筛选前 / 筛选后」的列合计会差出分摊那一段。 */
    units: units.map(u => rs.reduce((s, r) => s + (Number(r.qtyByUnit[u.name]) || 0) + allocOfStore(r, u.name), 0)),
    /* v705：口径必须与 `recomputeTotals` 的 grand.qty 逐字一致 —— 那一份自 v661 起走 rowSumAll
       （报量 + 分摊）。这里若还用后端权威 `r.total`（不含分摊），「筛选后合计」会比「全期合计」
       少掉分摊那一段，而两者本来就是同一个数在两种筛选状态下的呈现。 */
    qty: rs.reduce((s, r) => s + rowSumAll(r), 0),
    boxes: rs.reduce((s, r) => s + rowBoxes(r), 0),         // 合计(箱)
    amount: rs.reduce((s, r) => s + (amountValue(r) || 0), 0),
    // v666：加单/最终下单两列原来在模板里各写一次 filter+reduce（每次重渲染两遍全表）⇒ 收到这里
    /* v895：加单 → 加减单，且**单位从小改箱改为小单位**。必须走 `extraShowSmall`（唯一显示值）：
       直接累加 `rowExtraQty`（箱）会让"格里有 −5、表尾写 0"（预填没写进字段），
       而且单位还是箱 —— 同一行表头写小单位、表尾是箱，用户拿它去对账必然对不上。 */
    extra: rs.reduce((s, r) => s + extraShowSmall(r), 0),
    final: rs.reduce((s, r) => s + rowFinalQty(r), 0),
    sku: rs.length,
  }
})
// 显示取值：有筛选用筛选后，无筛选用原口径（零变化 —— 这是「不筛时和以前一模一样」的保证）
function footNum(k) { return cfOn.value ? footTotals.value[k] : cross.value.grand[k] }
function footUnit(ui) { return cfOn.value ? (footTotals.value.units[ui] || 0) : (cross.value.colTotals[ui] || 0) }
/* v739：客户列名 → `cross.units` 下标。**按名字取**，不按列号算术推。
   旧写法 `(ci - 1) - visibleCols.length` 有两个前提，现在两个都不成立：
     · 「列数恰好等于 visibleCols.length」（v914 前"空列自动收起"会让 `colOrderList` 少几列 ⇒
        下标偏；该机制已删，但"按名字取"仍是唯一稳的写法 —— 列设置/权限随时能减列）；
     · 「客户列次序固定」（v739 起用户可整列拖动换位）。
   两处任一漂移的表现都是**表尾合计整列错位**，而且不报错（数还是数，只是挂错了列）。 */
function unitIdxOf (name) {
  const us = cross.value && cross.value.units
  if (!Array.isArray(us)) return -1
  return us.findIndex(u => u.name === name)
}
function footUnitOf (name) {
  const i = unitIdxOf(name)
  return i >= 0 ? footUnit(i) : ''
}
// 「缺规格未计入」同理要跟着筛 —— 否则会出现「合计是筛后的、缺规格行数却是全表的」
const footMissing = computed(() => cfOn.value ? liveRows.value.filter(r => rowFilterPass(r) && boxMissing(r)) : boxMissingRows.value)
function rowState(r) { return rowStates.value[r.product_id] || (r._deleted ? 'disabled' : '') }
function setRowState(pid, s) { rowStates.value = { ...rowStates.value, [pid]: s } }
function toggleExpand(pid) { expandedRows.value = { ...expandedRows.value, [pid]: !expandedRows.value[pid] } }
function isExpanded(pid) { return !!expandedRows.value[pid] }
function viewRow(pid) { if (!isExpanded(pid)) toggleExpand(pid); selectedPid.value = pid; scrollToPid(pid) }
function editRow(pid) {
  const idx = cross.value.rows.findIndex(r => r.product_id === pid && !r._deleted)
  if (idx < 0) return
  editMode.value = true
  nextTick(() => { selectCell(idx, 0, false) })
}
/* v611：删掉 `delRowSoft`。它本来给查看态行尾的垃圾桶用 —— 只写内存 `_deleted` 并提示
   「点保存生效」，而查看态没有保存按钮 ⇒ 行当场消失、刷新又回来。查看态的删除入口已一并移除，
   删除走「改单」→ 行尾「操作」列的 ✕（`delRow`，有确认框 + Ctrl+Z 撤销）。
   v885：该常驻按钮已按用户要求撤除（与右键菜单重复、易误删），现唯一入口是
   右键菜单的「删除此行 / 删除选中行」（`ctxDeleteRow`）；`delRow` 作为带确认的实现保留备用。 */

/* v611：查看态数量格只读 —— 原来单击/双击都会挂一个 `<input>` 直接改 `cross.rows`，
   改完只脏内存、不入库，却会立刻改写「最终下单」「页脚合计金额」，而「复制报单 → 下单数量」
   读的就是这份内存 ⇒ 复制给厂家下单的量与库里实报不一致，对账时无从追溯。
   现在唯一的写数路径是「改单 → 编辑网格 → 保存」；这里只提示一次，不做任何写入。 */
function hintViewReadOnly() {
  if (roHintShown.value) return
  roHintShown.value = true
  toast('查看态的数字是只读的（反映已保存的报单）。要改数量请点行尾的「改单」按钮', 'warn')
}
function onCellClick(it, col, ci, e) {
  if (it.kind !== 'row' || e.target.closest('.row-ops')) return
  activeCell.value = { pid: it.r.product_id, ci }
  selectedPid.value = it.r.product_id
  /* 键盘漫游仍需要「当前格」概念，所以这里照旧记 activeCell；只是不再进编辑。 */
  if (col.type === 'qty') hintViewReadOnly()
}
function onCellDbl(it, col, e) {
  /* 阻止双击选词（只读表格里选出一串数字没有任何用途，反而像"选中了准备改"）。 */
  if (e && e.preventDefault) e.preventDefault()
  if (it.kind !== 'row' || col.type !== 'qty') return
  hintViewReadOnly()
}
function onCellFocus(it, ci) { if (it.kind === 'row') activeCell.value = { pid: it.r.product_id, ci } }

/* v914（2026-11-15）：`emptyColSet` / `hiddenEmptyCols` 与「空列自动收起」整条机制已删除。
   v248 当初的设计（本段原文留档）：客户列永不收（跨期名册），只收"整列全空的主档列"。
   删它的三条依据见模板处注释（判定漏三列 / 实测零列可收 / 改单态假旋钮）。
   ⚠️ 别再用"某列整列空就藏起来"的思路 —— 用户看不到列会当成 bug，而 `colVis`（列设置）
      才是唯一合法的"我要这列消失"的入口，它显式、可恢复、两态一致。 */

const colOrderList = computed(() => {
  const cols = [{ type: 'seq', key: 'seq', label: '列设置' }]
  // v184：把 fixed 一并带下去 —— 查看态的冻结判定（isFrozen）与 left 计算都要读它。
  //   ⚠️ 此前这里只传 key/label/cls/fmt/deletable，fixed 到不了查看态。
  // v914：主档列**全部**按 visibleCols 铺开（不再有按"空列"过滤那一层）。
  visibleCols.value.forEach(c => {
    cols.push({ type: 'master', key: c.key, label: c.label, cls: c.cls, fmt: c.fmt, deletable: c.deletable, fixed: c.fixed })
  })
  /* v2026-1112 / v928：客户列的 hidden 标记由 `unitHidden`（唯一判据）给出 ——
     ①「仅员工报单」开启时的分销商（外部客户）列；
     ②「仅显示有报单」开启时，在这批可见行里一个数都没报的客户列（v928 新增）。
     ⇒ 表头 / 表体 / 表尾 / 详情行 / colgroup 一并 display:none，列真正消失且不占位。
     🔴 不要在这里另写判据：v884 的几何事故就是「合计行与主表各算一套」闹的。 */
  cross.value.units.forEach(u => cols.push({ type: 'qty', key: u.name, label: u.name, hidden: unitHidden(u) }))
  cols.push({ type: 'calc', key: 'qty', label: '合计(小单位)' })
  cols.push({ type: 'calc', key: 'boxes', label: '合计(箱)' })
  // v662：本列原叫「系统建议」，但它的值其实是 `_forecast_product_cached(pid, 7).forecast_total`
  //   —— **未来 7 天的需求预测**：不减库存、不看到货间隔，且只对 unit∈(件/瓶/袋/个) 生效
  //   ⇒ 用户的桶/杯/组商品该列**恒为空**（又一例「名字与口径不符」，旧注释也写错了来源）。
  //   现改为消费「补货建议」的同一份结果（按件），与弹窗、编辑态「建议(件)」列**三处同数**；
  //   未点过「补货建议」时显示「—」而不是 0（0 会被读成"不需要补"）。
  // v880：这两列默认隐藏，由「列设置」勾选后经 calcColOn 统一放行；不 push 即表头 / 表体 /
  //   表尾 / colgroup 四处一起少一列（本函数是查看态唯一的列顺序真源，不存在单点漏改）。
  if (showSuggest.value) cols.push({ type: 'calc', key: 'ai', label: '建议(件)' })
  cols.push({ type: 'calc', key: 'extra', label: '加减单(小单位)' })
  cols.push({ type: 'calc', key: 'final', label: '最终下单(箱)' })
  if (showPrice.value) cols.push({ type: 'calc', key: 'price', label: '单价(进价/箱)' })
  cols.push({ type: 'calc', key: 'amount', label: '下单金额(进价)' })
  return cols
})

/* v878（2026-11-14）：删除 v573 留下的 `nameSubline()` / `_nameSubCols` 与商品名下的 .pspec 副行。
   v573 当初的「保底」（规格/单位列没渲染时才在品名下方补显示）实际仍会让相当一部分行多出一行：
   列被用户/角色隐藏时（v914 前还包括"空列自动收起"），副行就冒出来，甚至显示成「— · 件」这种无信息量的占位。
   用户明确要求：规格、单位已有独立列，品名下方不再显示、省掉这一行。
   ⇒ 不再保留任何回退：规格/单位唯一显示入口就是各自那一列，隐藏了请用「列设置」恢复。
   ⚠️ 同步删除 rowHeightOf() 里为副行加的 SUB_H，否则虚拟滚动 spacer 会多算 13px、底部留白且滚动跳行。 */
function colCls(col) {
  if (col.type === 'seq') return 'seq-cell'
  if (col.type === 'master') return col.cls || ''
  if (col.type === 'qty') return 'qty-cell'
  if (col.key === 'qty') return 'num calc sum'
  if (col.key === 'boxes') return 'num calc'
  if (col.key === 'extra') return 'num calc extra'
  if (col.key === 'final') return 'num calc final'
  if (col.key === 'ai') return 'num calc suggest'
  if (col.key === 'price') return 'num calc price'
  if (col.key === 'amount') return 'num calc amount'
  return 'num calc'
}
// 列宽拖拽：列宽按关键字存入 colWidths，<colgroup> 据此渲染；拖动右侧手柄实时改宽并存 localStorage
const colWidths = ref({})
/* v877 → v879：全表的「按文本长度自适应默认宽度」（v877 只覆盖报单人列 / 自定义列，
   v879 扩到静态主档列 + 汇总列表头）。
   🔴 与 colWidths **分层**：autoColW 不进 localStorage。优先级 =
      colWidths（用户手动拖过 / 双击自适应 / 右键设宽） > autoColW（系统按文本算的默认） >
      colDefault（静态列预设 / 90 兜底）。⇒「重置列宽」清掉的只是用户拖拽，
      回来的是自适应默认，而不是写死的 90px。
   ⚠️ 用户拖过 / 设过宽的列**永远以他设的为准**（本轮刻意不改这层优先级）；
      想让全部列回到自适应默认，点工具栏「重置列宽」即可。 */
const autoColW = ref({})
// v177：随五列一并移除 safety_stock / expiry_days 的默认列宽（列已不渲染，留着就是死配置）。
/* v178：补 `barcode` —— 它此前不在这张默认表里 ⇒ colDefault 落到兜底 90px，13 位条码
   只显示得下 9 位（对账时看不全，且与「条码重复」判定直接相关：看不到全码就无法人工核对）。
   需要 ~130px 才放得下 13 位数字 + 输入框内边距 + 拖拽手柄。用户若手动拖过该列，
   colWidths 里已有值、仍以用户所拖为准（本默认只对没拖过的用户生效）。 */
/* v187：补 `price` —— 表头「单价(进价/箱)」需 ~91px 才不折行，此前不在默认表里 ⇒
   落到兜底 90px，两态表头都会折成两行。与 `amount`(104) 拉平，两态同宽。 */
/* v188：列名带单位后加宽 —— 「合计(小单位)」需 ~95px（原 `qty`=只读表 / `sum`=编辑网格 都只有 74px）；
   「合计(箱)」由「件数(箱)」缩短，但 70px 仍偏窄 ⇒ 与同排 `extra`/`final`(78) 拉平取 84。
   v207：`boxes` 84 → 100 —— 箱数改为**可为小数**后要放下「1,234.567」这类 9 位（原 84px 只够
   6~7 位整数），且表尾那格还要容纳「（缺规格 N 行未计入）」。`final` 不跟着加：它被
   Math.ceil 过、恒为整数，位数没变。
   ⚠️ 两态同列共用同一 key：只读表的「合计(小单位)」= `qty`，编辑网格的 = `sum`，**两个 key 同一个量**
   （历史命名分裂，改名会牵动 readCellVal/导出/col_defs，本轮不动，只保证宽度一致）。 */
/* v615：seq 46 → 76 —— 序号格前面多了一个「选行」复选框（批量上架/撤下的入口）。
   装不下就会出现「checkbox 压在数字上」，所以宽度必须一起改。 */
const COL_DEFAULTS = { seq: 76, name: 210, arrival_lead_days: 92, order_days: 96, barcode: 132, product_code: 120, yonghui_code: 104, category: 90, brand: 90, spec: 90, unit: 70, qty: 104, boxes: 100, extra: 92, final: 78, ai: 84, amount: 104, price: 104, suggest: 80, comparePrev: 80, compareDelta: 80, spark: 92, yoyPrev: 80, yoyDelta: 80, sum: 104 }
function colDefault(key) { return COL_DEFAULTS[key] != null ? COL_DEFAULTS[key] : (key === 'seq' ? 46 : 90) }
function colW(key) {
  if (colWidths.value[key] != null) return colWidths.value[key]   // 用户拖过 / 双击自适应 → 永远优先
  if (autoColW.value[key] != null) return autoColW.value[key]     // v879：全表按文本算的默认
  return colDefault(key)                                          // 静态列预设 / 90 兜底
}
/* ---- v877 / v879：默认列宽按文本长度自适应 ----------------------------------
   v877（用户拍板 A）：只作用于报单人列 / 自定义列，按**列名**测量。
   v879（2026-11-14，用户「好像没完全实现」后拍板 ①）：扩到**全部静态主档列**，
      按「表头文字 + 当前行内容」测量；汇总列只按表头文字。
   🔴 为什么 v877 的净效果 ≈ 0（生产实测）：报单列名全是 2–4 字，量出来被 90px 下限
      夹回 90px，与改造前兜底逐字相同；真正被截断的恰恰是 v877 排除在外的商品名称
      （514 行：p50=20 字 / p90=28 字 / max=50 字，而 COL_DEFAULTS.name 写死 210px）
      与规格列（90px / 最长 24 字）。
   🔴 为什么不能改成 table-layout:auto：本表 colgroup 定宽，合计行是**独立第二张表**、
      冻结列 left 由 colW 累加 ⇒ 自动布局会让表尾逐列错位、冻结区重叠，且拖宽 / 记忆 /
      右键设宽 / 重置整套失效，428 行 × 40 列还会拖垮滚动。正确落点是保持 px 定宽、
      只换「默认值」；两态与表尾仍共用同一份 colW ⇒ 零错位。
   ⚠️ 性能纪律（v655）：watch 签名只订阅 期次 id / 行数 / 列名 / 报单人名字，
      **不出现任何单元格内容** ⇒ 改任一格数量都不会触发整表重测。
      函数体虽遍历 cross.rows 取文本，但它是 watch **回调**（不收集依赖）⇒ 安全；
      每列只对「字符数最长的 3 个候选」measureText ⇒ 全表约 36 次测量，不是 5000 次。
   ✅ 复用 v598 的 `_measureW`（canvas measureText，单一测量真源）；
      +30 = 单元格左右内边距 16 + 改宽手柄/边框余量 14，与 autoFitCol 同口径。
      下限 = COL_DEFAULTS 预设（静态列）/ 90（动态列）⇒ **只加宽不缩窄**；
      上限 320 = autoFitCol 的既有上界（防止一列吃掉整屏）。
      字体取表头输入框口径 `--fs-sm 12px / 500 / --font-sans`（v870 起两态表头同为 500）。 */
const AUTO_FIT_FONT = '500 12px -apple-system,BlinkMacSystemFont,"SF Pro SC","SF Pro Text","PingFang SC","Helvetica Neue",Helvetica,Arial,sans-serif'
/* 汇总/计算列不在 visibleCols 里（两态各自单独渲染），但表头文字较长 —— 按表头量一次
   保证不折行；数据格是短数字，不参与测量。两态「同名不同 key」的历史分裂在此一次列齐。 */
const CALC_HEAD_TEXT = {
  qty: '合计(小单位)', sum: '合计(小单位)', boxes: '合计(箱)',
  ai: '建议(件)', suggest: '建议(件)', extra: '加减单(小单位)', final: '最终下单(箱)',
  price: '单价(进价/箱)', amount: '下单金额(进价)',
  comparePrev: '上期量', compareDelta: '差异', spark: '趋势',
  yoyPrev: '去年同期', yoyDelta: '同比'
}
const AUTO_SCAN_CAP = 3
function _maxTextW (texts, font) {
  const top = texts.filter(Boolean).sort((a, b) => b.length - a.length).slice(0, AUTO_SCAN_CAP)
  return top.reduce((w, t) => Math.max(w, _measureW(t, font)), 0)
}
function refreshAutoColWidths () {
  const m = {}
  const put = (key, w, floor) => {
    if (!key) return
    const t = Math.max(floor != null ? floor : 90, Math.min(320, Math.ceil(w + 30)))
    m[key] = Math.max(m[key] || 0, t)
  }
  const floorOf = key => COL_DEFAULTS[key] != null ? COL_DEFAULTS[key] : 90
  // 报单人列：数据格是短数字，瓶颈就是列名 ⇒ 沿用 v877 的按列名测量
  for (const u of (cross.value.units || [])) {
    const n = u && u.name
    if (n) put(n, _measureW(n, AUTO_FIT_FONT), 90)
  }
  // 静态主档列 + 自定义列：表头 + 当前行内容（跳过已删行；c.fmt 用于「下单日」等人话列）
  const rows = (cross.value.rows || []).filter(r => r && !r._deleted)
  for (const c of (visibleCols.value || [])) {
    const head = String(c.label || c.key || '').replace(/\s+/g, ' ').trim()
    const texts = [head]
    for (const r of rows) {
      let v
      try { v = c.fmt ? c.fmt(r) : r[c.key] } catch (e) { v = r[c.key] }
      if (v != null && v !== '') texts.push(String(v).replace(/\s+/g, ' ').trim())
    }
    put(c.key, _maxTextW(texts, AUTO_FIT_FONT), floorOf(c.key))
  }
  // 汇总列：只按表头（数据格是数字，量了也没意义）
  for (const key of Object.keys(CALC_HEAD_TEXT)) {
    put(key, _measureW(CALC_HEAD_TEXT[key], AUTO_FIT_FONT), floorOf(key))
  }
  autoColW.value = m
}
/* 签名只订阅「期次 / 行数 / 列名 / 报单人名字」，不订阅任何单元格内容。
   ⚠️ watch 必须在 onMounted 阶段注册（由 loadColWidths 调用）—— getter 会立即求一次值，
      那时 colOrder / visibleCols / curPeriod 均已声明；期次与列注册表是异步加载的，
      靠签名变化自动再算一次，不另接各加载函数的回调（避免多处漂移）。
   ⚠️ 期次 id 必须在签名里：换期次时行数可能恰好相同，只靠 rows.length 会漏算。 */
function watchAutoColWidths () {
  const sig = () => [
    curPeriod.value,
    (cross.value.rows || []).length,
    (cross.value.units || []).map(u => u && u.name).join('\u0001'),
    (visibleCols.value || []).map(c => c.key + ':' + (c.label || '')).join('\u0001')
  ].join('\u0002')
  watch(sig, refreshAutoColWidths)
}
// v176：序号列已冻结在 left:0，故**其后每个冻结列的 left 必须整体右移「一个序号列宽」**，
// 否则冻结列会滑到序号列底下与之重叠（只读表的「商品名称」默认就是冻结列，必撞）。
// 六个渲染点（只读表 thead/tbody/表尾 + 编辑表 thead/tbody/表尾）共用本函数，避免 6 份内联
// 表达式各自漂移；序号列宽可被拖拽手柄改（startResize(...,'seq')），故**必须**走 colW('seq')，
// 硬编码 46 会在用户改宽后错位。base = 既有偏移（0 或 200）。
/* v184：左侧冻结区的偏移计算 —— 由「固定列宽度依次累加」得出，**不再硬编码**。
   原实现 `frozenShift(base)` 手工传 0 或 **200**：那个 200 是「商品名称宽」的硬编码猜值，
   而 COL_DEFAULTS.name = 210 ⇒ 只要用户没拖过列宽，第二个冻结列就偏 10px；把名称拖宽后偏更多。
   现改为读实际列宽（colW），且新增固定列时其余冻结列自动右移。 */
const FROZEN_COLS = ['name', 'arrival_lead_days']   // 左侧冻结区，从左到右（序号列另占 left:0）
/* v192：冻结区宽度改由**实际渲染出来的固定列**累加得出（`visibleCols` 已把固定列按 FROZEN_COLS
   次序强制归位到最左 ⇒ 它就是渲染次序的唯一权威）。为什么必须按"渲染出来的"、而不是"定义里的"：
   自 v192 起固定列**允许被隐藏**（「到货周期」= 列设置里可勾掉，见 isLockedCol），被隐藏的固定列
   不再渲染、也就不该再占位 —— 否则它身后的固定列、以及「用户手动冻结列」（left = frozenRight()）
   都会停在空缺的宽度上，表现为凭空多出一段空白（且不报错）。
   ⚠️ 没有任何固定列被隐藏时，本式与旧的「按 FROZEN_COLS 全量累加」**逐字等价** ⇒ 对既有用户零位移。
   这也是不去改 FROZEN_COLS 名单本身的原因：到货周期**仍然是固定列**（依旧钉在左侧、依旧不可删），
   只是多了一个「可隐藏」的许可。 */
function frozenLeftOf(key) {                        // 某固定列的 left
  let x = colW('seq')
  for (const c of visibleCols.value) { if (c.key === key) break; if (c.fixed) x += colW(c.key) }
  return x + 'px'
}
function frozenRight() {                            // 冻结区右界 —— 用户手动冻结的列排在这里
  return (colW('seq') + visibleCols.value.reduce((s, c) => s + (c.fixed ? colW(c.key) : 0), 0)) + 'px'
}
function loadColWidths() {
  try { const s = localStorage.getItem('hergent-forecast-col-widths'); if (s) colWidths.value = JSON.parse(s) || {} } catch (e) {}
  /* v615 迁移：老用户的 localStorage 里 seq 存的是 46（旧默认），装不下新增的选行复选框。
     不迁移的话本机看着正常（默认 76）、他自己的浏览器却把 checkbox 压在序号上，且无从解释。
     只抬窄的不压宽的：用户若已手动拉到 >76 就尊重原值。 */
  const sw = colWidths.value.seq
  if (sw != null && sw < 76) colWidths.value = { ...colWidths.value, seq: 76 }
  /* v879：在 onMounted 阶段首次按「表头 + 当前行」算全表默认宽，并注册签名监听。
     此刻 colOrder / visibleCols / cross / curPeriod 均已声明；首次 rows 还是空的
     （只按表头算），异步加载回来的期次数据 / 自定义列注册表会让「期次 id / 行数 / 列名」
     签名变化 ⇒ 自动重算一次，不需要在各加载函数里逐个补调用。 */
  refreshAutoColWidths()
  watchAutoColWidths()
}
function resetColWidths() {
  try { localStorage.removeItem('hergent-forecast-col-widths') } catch (e) {}
  /* v879：只清用户拖拽记录；autoColW 保留 ⇒ **所有列**回到「按文本自适应」的默认
     （静态列下限仍是 COL_DEFAULTS 预设，只加宽不缩窄），两态与表尾同源不变。 */
  colWidths.value = {}
  toast('已恢复默认列宽（按内容自适应）', 'ok')
}
function startResize(e, key) {
  e.preventDefault(); e.stopPropagation()
  const startX = e.clientX
  const startW = colW(key)
  function onMove(ev) { let w = startW + (ev.clientX - startX); if (w < 40) w = 40; colWidths.value = { ...colWidths.value, [key]: w } }
  function onUp() {
    document.removeEventListener('mousemove', onMove)
    document.removeEventListener('mouseup', onUp)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    try { localStorage.setItem('hergent-forecast-col-widths', JSON.stringify(colWidths.value)) } catch (e2) {}
  }
  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}
/* v598（C1）：**双击列边界 = 自适应列宽**（Excel 同款）。
   🔴 为什么不在每个 `.col-resizer` 上挂 `@dblclick`：本页有 **30 多处** resizer（只读表表头 /
      编辑表表头 × 主档列 / 客户列 / 8 个计算列），逐处加参数既冗长又极易漏一处 ——
      而漏掉的那一列用户双击时「什么都不发生」，正是最难被发现的失效方式。
   ✅ 改为**表级事件委托**：从 `.col-resizer` 反查它所在的 `<th>`，用 `th.cellIndex` 推出列 key。
      这个映射是**唯一权威**的 —— `<colgroup>` 与 `<th>` 同序同源（都来自 editColKeys / colOrderList），
      不存在「key 传错、宽度写到别的列上」的可能。
   ⚠️ 两态表的 key 序列不同（只看读表「合计(小单位)」= `qty`，编辑表 = `sum`，同一量历史命名分裂）
      ⇒ 必须按 `tbl === editTblEl` 分别取，不能共用一份数组。 */
let _fitCtx = null
function _measureW(text, font) {
  if (!text) return 0
  if (!_fitCtx) { try { _fitCtx = document.createElement('canvas').getContext('2d') } catch (e) { _fitCtx = null } }
  if (!_fitCtx) return String(text).length * 7   // 极端兜底（无 canvas）：按 7px/字估算
  _fitCtx.font = font
  return _fitCtx.measureText(String(text)).width
}
function _fontOf(el) {
  const cs = getComputedStyle(el)
  return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
}
function autoFitCol(tbl, idx) {
  if (!tbl || idx < 0) return
  const isEdit = tbl === editTblEl.value
  const key = isEdit
    ? editColKeys.value[idx]
    : (colOrderList.value[idx] && colOrderList.value[idx].key)
  if (!key) return
  const headRow = tbl.tHead && tbl.tHead.rows && tbl.tHead.rows[0]
  const th = headRow && headRow.cells[idx]
  if (!th) return
  /* 表头文字：取 `.th-in`（排除齿轮按钮与 resizer 自身，它们没有文本）。
     ⚠️ 不能用 th.textContent —— 客户列表头里有一个 **input**（其 value 不进 textContent）⇒ 量不到列名。 */
  const thIn = th.querySelector('.th-in') || th
  const thInput = th.querySelector('.cust-hd input')
  const thText = String((thInput && thInput.value) || thIn.textContent || '').replace(/\s+/g, ' ').trim()
  const thFont = _fontOf(thInput || thIn)
  let maxW = _measureW(thText, thFont)
  /* 数据行：只看**当前显示的**行（v-show 隐藏的行 display:none，量出来的宽度是 0，会把列压到最小）。
     只取首行数据格的字体与左右内边距 —— 同列所有格样式一致，逐格 getComputedStyle 在 428 行上纯属浪费。 */
  const body = tbl.tBodies && tbl.tBodies[0]
  const trs = body ? body.rows : []
  let padH = 16, dataFont = null
  for (let i = 0; i < trs.length; i++) {
    const tr = trs[i]
    if (!tr || tr.style.display === 'none') continue
    const td = tr.cells[idx]
    if (!td) continue
    if (!dataFont) {
      const cs = getComputedStyle(td)
      padH = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
      dataFont = _fontOf(td.querySelector('input') || td)
    }
    const inp = td.querySelector('input')
    let txt = inp ? inp.value : String(td.textContent || '')
    txt = txt.replace(/\s+/g, ' ').trim()
    /* 看不见的文本（被 ellipsis 截断）也按真实长度算 —— 这正是「自适应」要解决的问题；
       纯图标格（无文本）跳过，别让一个 0 宽度的空串参与求最大。 */
    if (!txt) continue
    const w = _measureW(txt, dataFont)
    if (w > maxW) maxW = w
  }
  /* +14：resizer 手柄区（9px，右侧 -3）与单元格边框，留一点余量避免贴边折行。
     夹在 [40, 320]：下限是 `startResize` 的既有下界（再窄就点不到手柄），上限防止一格吃掉整屏。 */
  const target = Math.max(40, Math.min(320, Math.ceil(maxW + padH + 14)))
  colWidths.value = { ...colWidths.value, [key]: target }
  try { localStorage.setItem('hergent-forecast-col-widths', JSON.stringify(colWidths.value)) } catch (e) {}
  toast(`「${thText || key}」列宽已按内容调整为 ${target}px`, 'ok')
}
function onResizerDblClick(e) {
  const rz = e.target && e.target.closest ? e.target.closest('.col-resizer') : null
  if (!rz) return
  const th = rz.closest('th')
  const tbl = th && th.closest ? th.closest('table') : null
  if (!th || !tbl) return
  /* 必须有 preventDefault：双击会选中表头文字（列名），随后用户一拖就把列名拖进别的输入框。 */
  e.preventDefault()
  e.stopPropagation()
  autoFitCol(tbl, th.cellIndex)
}
// 编辑网格表头列顺序（必须与实际 <th>/<td> 顺序一致），供 <colgroup> 与拖拽手柄使用
const editColKeys = computed(() => {
  const keys = ['seq']
  visibleCols.value.forEach(c => keys.push(c.key))
  cross.value.units.forEach(u => keys.push(u.name))
  /* v187：汇总列与「汇总表（只读）」逐列对齐（用户 2026-09-18 要求）——
     报单单元 → 合计(小单位) → 合计(箱) → 配方建议 → 加单(箱) → 最终下单(箱) → 单价(进价/箱) → 下单金额(进价)。
     原实现把「合计」甩到最右、且完全缺「最终下单 / 下单金额(进价)」两列（只在只读表有）。
     ⚠️ 本函数驱动 <colgroup>，改这里必须同步 thead th / tbody td / 表尾 td 四处，否则整表错位。
     v188：列名带单位（合计 → 合计(小单位)，件数(箱) → 合计(箱)），key 不变、本节结构不变。 */
  keys.push('sum')          // 合计(小单位)（= 各报单单元数量之和，紧挨报单单元）
  keys.push('boxes')        // 合计(箱) = 合计(小单位) ÷ 每箱小单位数（v207 起**可为小数**；取整只在「最终下单」）
  // v880：与查看态 colOrderList 同一对开关；本函数驱动编辑态 <colgroup>，
  //   改这里必须同步 thead th / ForecastRow 的 td / 表尾 td 三处（下见各处的 v-if）。
  if (showSuggest.value) keys.push('suggest')
  keys.push('extra')        // 加减单(小单位)
  keys.push('final')        // 最终下单(箱) = 取整(合计(箱), roundDir)「+ 加减单」已含在口径内
  if (showPrice.value) keys.push('price')  // 单价(进价/箱) = 商品档案的进价本身（v223 起不再乘每箱数，见 priceAuto）
  keys.push('amount')       // 下单金额(进价) = 最终下单(箱) × 单价(进价/箱)
  if (compareOn.value) { keys.push('comparePrev'); keys.push('compareDelta') }
  if (showSpark.value) keys.push('spark')
  if (yoyOn.value) { keys.push('yoyPrev'); keys.push('yoyDelta') }
  // v170：原此处有 keys.push('spacer')（表头「客户名」输入框的占位列），入口迁到工具行后一并撤除。
  /* v885（2026-11-14）：原末尾还有 `keys.push('op')`（行尾「操作」列，唯一功能是「删除该商品行」）。
     用户拍板撤除：① 与右键菜单「删除此行 / 删除选中行」重复；② 常驻按钮太容易误点，会删错行。
     ⚠️ 撤列必须四处同步：本 colgroup 真源 + thead th + ForecastRow 行尾 td + 表尾 td，
        少一处就会让 td 数 > col 数，table-layout:fixed 下整表错位（v884 刚修过几何同源）。
     ⚠️ 不要再往本函数末尾追加任何占位列：末列已是「下单金额(进价)」，与查看态语义对齐。 */
  return keys
})
/* v187：加单(箱) 输入框的 `data-c` 哨兵值。
   🔴 编辑网格的**选区索引空间只含主档列 + 报单单元**（maxC = visibleCols.length + units.length - 1）；
   calc 列（合计(小单位) / 合计(箱) / 配方建议 / 最终下单 / 单价 / 下单金额）**不参与**键盘导航、填充柄与选区统计
   —— readCellVal / writeCellVal 对 c ≥ master+units 一律返回 '' / false。
   而「加单」是 calc 列里**唯一带输入框**的（v-model 手输加单量），聚焦时必须给 onFocusCell 传一个
   **不会命中任何真实格**的位置，否则会覆盖用户当前选区。
   故传「最后一个报单单元之后」这一越界值 —— 无害空操作：focusCell 查不到元素即 no-op，
   所有 `selected.c === ...` 的比对也永不成立。
   ⚠️ 不要改成 editColKeys.indexOf('extra') - 1：那个值会随 showSuggest 开关漂移，
      且语义并不同源（calc 列压根不在这个索引空间里）。原先硬写成 visibleCols.length + units.length，
      现具名化，免得下次重排列序时误以为它需要跟着变。 */
/* v884（2026-11-14）：主表 / 合计行「几何同源」的唯一真源 ----------------------------
   🔴 事故：勾「仅内部员工报单」后，合计行的列整体比网格宽约 1.28 倍、越靠右偏得越多。
      用户截图像素实测：黄色「合计(小单位)」带 1120→1420、青色「最终下单」带 1320→1700，
      位置比 1.27~1.29。真机复现（1440 视口，把合计行容器撑到未隐藏时的 2884px）：
      主表该列 104px、合计行同列 139px，ratio 1.281 / 1.288 —— 形态与倍数都对上。
   🔴 根因不是列宽算错、不是 zoom 不一致，而是两张表各自依赖全局 `table.tbl{width:100%}`
      + 本页 `.cross-tbl/.edit-tbl{min-width:100%}`：
        · 主表在 `.cross-viewport`（overflow:auto）里，colgroup 总宽 2164px > 容器 ⇒ 撑到
          2164px，**不会**被拉伸；
        · 合计行是**独立第二张表**，一旦它的容器比 colgroup 总宽还宽（旧宽度未回收、
          全屏、父级 min-content 撑开、混合产物等），`table-layout:fixed` 会把各列
          **按比例拉伸填满容器**，主表却不跟着拉 ⇒ 合计行列变宽且逐列右移。
   ⇒ 修法：两态四张表一律把 width / minWidth / maxWidth 锁死到「可见列 colW 累加」，
     并共用同一个 computed style 对象。容器再宽也拉不动它，逐列永远对齐。
   ⚠️ 只写 width 不够：`min-width:100%` 会把它重新撑回容器宽（真机注入 width!important 实测无效）。
   ⚠️ 改单态合计行此前连 zoom 都没绑，本轮一并收口到 editTableStyle。 */
const viewTableW = computed(() =>
  colOrderList.value.reduce((s, c) => s + (c.hidden ? 0 : colW(c.key)), 0))
const editTableW = computed(() =>
  editColKeys.value.reduce((s, k) => s + (unitHiddenByName(k) ? 0 : colW(k)), 0))
function _lockedTableStyle (w) {
  const px = Math.max(1, w) + 'px'
  return { zoom: gridZoom.value + '%', width: px, minWidth: px, maxWidth: px }
}
const viewTableStyle = computed(() => _lockedTableStyle(viewTableW.value))
const editTableStyle = computed(() => _lockedTableStyle(editTableW.value))
const C_EXTRA_INPUT = computed(() => visibleCols.value.length + unitCount())
/* v190：改单网格「单价(进价/箱)」录入框的哨兵值 —— 道理同 C_EXTRA_INPUT（calc 列不在单元格
   选区索引空间内），但**故意取不同的值**：若两者同值，`selected.c` 就分不清「正在填单价」
   还是「正在填加单」，日后给这两格加选中态会互相点亮。
   本值对 readCellVal / writeCellVal 同样是越界 ⇒ 返回 '' / false，语义同 C_EXTRA_INPUT。 */
const C_PRICE_INPUT = computed(() => visibleCols.value.length + unitCount() + 1)
/* v184：查看态的冻结列 = **固定列** ∪ 用户在下拉里选的单列（frozenKey）。
   固定列不受 frozenKey 影响 —— 下拉选了别的列时它照样冻结，否则「固定列」名不副实。
   （此前只看 frozenKey，而它默认 'name'、可被用户改掉 ⇒ 加进来的固定列一改下拉就不见了。） */
function isFrozen(col) { return col.fixed === true || (frozenKey.value !== 'none' && col.key === frozenKey.value) }
function canSort(col) { return col.key === 'name' || col.key === 'qty' || col.key === 'amount' }
function ariaSort(col) { return sortKey.value === col.key ? (sortDir.value === 'asc' ? 'ascending' : 'descending') : 'none' }
function onHeadClick(col) { if (canSort(col)) onSort(col.key) }
function masterVal(r, col) { if (col.fmt) return col.fmt(r); const v = r[col.key]; return v != null && v !== '' ? v : '—' }

/* v190：录入箱价 → 本行立即生效（pricePerCase 优先读它，故「下单金额(进价)」自动跟随：
   下单金额 = 最终下单(箱) × 本列）。清空 = 撤掉手工价，回到档案进价自动算。
   落库发生在「保存」：随 save-matrix 的 case_price 落进 `forecast_extra_qty`
   （按 产品×期次 唯一）⇒ **只在本期生效**，且换浏览器 / 换个人打开本期表看到的都是同一个价。
   录入过程中**不**在行上存任何派生态副本（草稿恢复、复制行都会让副本漂移）。 */
function onCasePriceChange(r, e) {
  /* 🔴 v652：这个处理器不走 `numCommit`（它自己有一套「清空=回退档案价」的分支），
     所以必须**自己**先把防抖里挂着的原串落掉 —— 否则 150ms 后那个定时器会把
     未收敛的原始输入（`"12."`、甚至已被这里清成 null 的那个值）重新写回去。 */
  _numFlush(r, 'casePrice')
  /* v214 A：先把编辑期间的中间态收敛成确定值（`"12."` → 12），与数量格同理 ——
     不收敛会被后端 `_NUM_RE` 判「非数字」拒收，而用户填的明明是 12。
     ⚠️ 顺带堵一个静默清除：原实现直接 `Number(r.casePrice)`，若这一格是**全角**的
        （`v-model.number` 在 `type=number` 下虽打不进来，但粘贴/草稿恢复可以），
        `Number("１２")` = NaN ⇒ `!(NaN > 0)` 成立 ⇒ 走「清空 = 回到档案自动价」分支，
        把用户刚输的价**悄悄抹掉**（看起来像「填了没生效」）。归一后不再发生。 */
  if (e && e.target) r.casePrice = parseNumInput(e.target.value)
  const v = Number(r.casePrice)
  if (!(v > 0)) {                    // 清空 = 回到档案自动价
    r.casePrice = null
    saveDraftNow()
    return
  }
  r.casePrice = v
  if (!(perCase(r.spec, r.unit, r) > 0)) {
    /* 缺规格 ⇒ 「最终下单(箱)」换算不出来 ⇒ 金额也随之算不出来。
       ⚠️ v223：原文写「单价填了也只有金额能算」—— 单价口径修好之后**这句话不再成立**
       （amountValue 已补守卫，缺规格直接返回 null 走「缺规格」文案），改掉以免用户以为金额已按他填的价算好。 */
    toast('该商品缺规格：单价已记下，但箱数换算不出来 ⇒ 最终下单与下单金额都算不出来，请先补规格', 'warn')
  }
  saveDraftNow()
}

function cellText(r, col) {
  if (col.type === 'qty') return r.qtyByUnit[col.key] || 0
  if (col.type === 'master') return masterVal(r, col)
  if (col.key === 'qty') return fmt(r.total)
  if (col.key === 'boxes') return boxText(r)
  if (col.key === 'extra') return fmt(rowExtraQty(r))
  if (col.key === 'final') return fmt(rowFinalQty(r))
  if (col.key === 'ai') return r.ai != null ? fmt(r.ai) : '—'
  if (col.key === 'price') { const pc = pricePerCase(r); return pc != null ? pc.toFixed(2) + ' /箱' : (factoryPrice(r) <= 0 ? '缺价' : '缺规格') }
  if (col.key === 'amount') { const av = amountValue(r); return av != null ? fmt(av) : (factoryPrice(r) <= 0 ? '缺价' : '缺规格') }
  return ''
}
/* ── v703（2026-10-27）：**屏幕口径的唯一取数实现**（复制 / 导出 Excel / 打印三处共用）────
   病因（本轮实测）：此前「导出全部」走 `gridHeaders` / `gridRowCells`，与屏幕**三处不同源** ——
     ① 缺 4 个汇总列（合计(小单位) / 合计(箱) / 加单(箱) / 最终下单(箱) / 单价(进价/箱) 只给了金额和建议）；
     ② 客户空格写 **0**，而屏幕是**空白**（`qtyByUnit` 只为有报单的店建键，取不到就是 undefined）；
     ③ 行序走 `cross.rows` 原始序，**不看排序、分组、品牌/到货周期筛选** ⇒ 屏幕与文件不是同一个集合。
   现在只这一份：列序 = `colOrderList`（屏幕从左到右），行序 = `flatItems`（屏幕从上到下），
   取值 = 各列在模板里**真正渲染的那个函数**。改列/改算法只需改这里。

   🔴 取值有两种用途，**绝不能混**：
     · `cellText()` = 给人读的（千分位、'—'、'/箱' 装饰、'缺规格' 文案）—— 只服务 tooltip / aria；
     · `cellRaw()`  = 进表格文件的（纯数值 / 空串）—— 复制与导出都用它。
       把 `¥1,234.00 /箱` 原样写进 TSV，粘进 Excel 就是文本，主管没法求和 —— 这是本轮的关键取舍。 */
function cellRaw(it, col) {
  const r = it && it.r ? it.r : it
  if (!r) return ''
  if (col.type === 'seq') return it && it.seq != null ? it.seq : ''
  /* 🔴 无报单 = **空串**，不是 0（v1032 补齐另一半）。
     v703 只写了「缺这个键 ⇒ 空」，但真实数据里大量是**显式 0**而不是缺键：
       · `addUnit()` 新增客户列时给每一行 `qtyByUnit[v] = 0`；
       · 草稿恢复 / 复制行也显式写 0。
     于是导出文件满屏 0、屏幕却是空白 —— 这是主管报障「报单数据是 0 的请做成空」的直接来源。
     现在「缺键」与「显式 0」两种来源都收敛成空串：屏幕那一格本来就是空白（客户列是跨期名册，
     谁没报就是空）；0 在 Excel 里是视觉噪音，会盖住真正要看的数；而 0 与空在
     求和/均值/计数上等价，留空**不产生语义损失**。判据统一走 `blankZero()`。
     🔴 负数（减单/退单造成的最终下单为负）必须原样进文件 —— `blankZero` 只吞 0，不吞负数。
     🔴 主档列（type === 'master'）的 0 不动：那里的 0 是**真实档案值**（档案售价就是 0 元），
        留空会被读成"没录"，属于另一类语义，本轮不涉及。序号列（type === 'seq'）同理不动。 */
  if (col.type === 'qty') {
    const v = r.qtyByUnit ? r.qtyByUnit[col.key] : undefined
    return blankZero(v)
  }
  if (col.type === 'master') {
    const v = masterVal(r, col)          // 与页面同一个函数（含 '—' 占位）
    return v === '—' ? '' : v            // '—' 是视觉占位，不是数据
  }
  if (col.key === 'qty') return blankZero(r.total)
  if (col.key === 'boxes') return boxMissing(r) ? '' : blankZero(rowBoxes(r))   // '缺规格' 不进文件
  if (col.key === 'ai') return r.suggestAudited && r.suggest != null ? blankZero(r.suggest) : ''
  /* v1035（2026-12-12）：加减单导出改走 `extraShowSmall`（屏幕唯一口径，小单位）。
     旧写法 `rowExtraQty(r)` 导出的是**箱**（库里存的），但表头写「加减单(小单位)」⇒
     屏幕显示 12（件/瓶），Excel 里却是 1（箱），差一个装箱数，主管照着文件改就填错。
     🔴 必须保留 blankZero 外壳：0 留空是 v1032 的既定规则，负数（减单）原样。 */
  if (col.key === 'extra') return blankZero(extraShowSmall(r))
  if (col.key === 'final') return blankZero(rowFinalQty(r))
  if (col.key === 'price') { const pc = pricePerCase(r); return pc == null ? '' : blankZero(pc) }
  if (col.key === 'amount') { const av = amountValue(r); return av == null ? '' : blankZero(av) }
  return ''
}
/* 行序 = 屏幕上从上到下。`flatItems` 已含 sortedRows（表头排序）+ rowFilterPass
   （搜索 / 品牌 / 到货周期 / 列筛选 / 仅显示有报单）+ 分组。
   🔴 两个必须排除的：
     · 折叠分组里的行 —— 屏幕上看不见，粘出来却多出几十行，用户第一反应是「复制错了」；
     · detail 行（展开明细）—— 视图装饰，不是数据行。 */
function screenRowItems() {
  return flatItems.value.filter(it => it.kind === 'row' && openGroups.value[it.gkey] !== false)
}
/* 列序 = 屏幕从左到右（含序号列）。复制走的是它的**子集**（只报单对象段），见 copyReportMatrix。 */
function screenColumns() { return colOrderList.value }
function screenHeaders() { return screenColumns().map(c => (c.type === 'seq' ? '序号' : c.label)) }
function screenRowCells(it) { return screenColumns().map(c => cellRaw(it, c)) }
function cellAria(r, col) { if (col.type === 'seq') return '序号：' + (r.seq || '') ; return col.label + '：' + cellText(r, col) }
function rowAria(r) { const fq = rowFinalQty(r); const av = amountValue(r); return r.name + '，合计 ' + fmt(r.total) + '，加单 ' + fmt(rowExtraQty(r)) + '，最终下单 ' + fmt(fq) + '，下单金额(进价) ¥' + fmt(av != null ? av : 0) }
function rowKey(it) { return it.kind === 'group' ? 'grp-' + it.key : it.kind === 'row' ? 'row-' + it.r.product_id : 'det-' + it.r.product_id }
function cellActive(it, ci) { return it.kind === 'row' && it.r.product_id === activeCell.value.pid && ci === activeCell.value.ci }
function riskText(r) {
  const parts = []
  const w = rowWarn(r); if (w === 'low') parts.push('低于安全库存'); else if (w === 'short') parts.push('短保≤7天')
  const l = lossWarn(r); if (l) parts.push('货损风险')
  const rt = rtBadge(r); if (rt) parts.push('库存预警')
  if (gapSet.value.has(r.product_id)) parts.push('缺批次/到期')
  if (hsMap[r.product_id] !== undefined && hsMap[r.product_id] < 60) parts.push('数据健康偏低')
  return parts.length ? parts.join('、') : '正常'
}
function riskCls(r) { return riskText(r) === '正常' ? 'ok' : 'warn' }

/* v581：逐行估算高度 —— 必须与模板里**真正渲染出来的块级子节点**一一对应。
   v878：品名下的「规格 · 单位」副行已删 ⇒ 品名固定只占一行，不再有第一处 +SUB_H。
   目前唯一可能再叠一行的是系统建议行（`ai != null`）。
   多算/少算都会让 spacer 高度失真（多算=底部空白，少算=滚动跳行）。 */
function rowHeightOf (r) {
  let h = ROW_H
  if (r.ai != null) h += SUB_H
  return h
}

const flatItems = computed(() => {
  const out = []
  let seq = 0
  for (const it of renderModel.value) {
    if (it.kind === 'group') { out.push({ ...it, h: GRP_H }); continue }
    if (it.r._deleted) continue
    seq++
    out.push({ ...it, h: rowHeightOf(it.r), seq })
    if (expandedRows.value[it.r.product_id]) out.push({ kind: 'detail', r: it.r, gkey: it.gkey, h: DET_H, key: 'det-' + it.r.product_id })
  }
  return out
})
/* v667：勾选即筛之后，「一个值都不勾」会**合法地**把表筛成 0 行。
   这时绝不能落进下面那条「本期还没有商品行 · 去导入 Excel / 从上一期复制」的空态 ——
   那会让人以为数据没了，甚至真的去重新导入一遍。两者必须分开说。 */
const anyRowFilterOn = computed(() => cfCount() > 0
  || brandSel.value.length > 0 || todayOnly.value || cycleSel.value !== 'all' || factorySel.value !== 'all'
  || !!((filterText.value || findText.value || '').trim()) || hideZeroReport.value)
const filteredToNone = computed(() => anyRowFilterOn.value && liveRows.value.length > 0
  && !flatItems.value.some(it => it.kind === 'row'))
/* 空态里的「清除全部筛选」必须清掉**所有**挡行的条件（列筛选之外还有品牌/搜索/今日下单/仅显示有报单），
   只清列筛选会让用户点了没反应。 */
function clearEveryRowFilter() {
  colFilters.value = {}
  brandSel.value = []
  todayOnly.value = false          // v673：今日下单也是挡行的条件之一，不清它 = 点了「清除」还剩 37 行
  cycleSel.value = 'all'           // v956：到货周期同理，不清它 = 点了「清除」只剩某一档
  factorySel.value = 'all'         // v1020：分厂同理，不清它 = 点了「清除」只剩某一厂
  filterText.value = ''
  findText.value = ''
  hideZeroReport.value = false
}
const vScrollOn = computed(() => flatItems.value.length > VSCROLL_MIN)
/* 🔴 v652：累计行高提成独立 computed（只在行 / 展开态变化时算一次）。
   原来每次滚动算窗口要做 **5 遍全表遍历**：`reduce` 求 total、两个 `while` 推进 start/end、
   再 `offsetOf(start)` + `offsetOf(end)` 各一遍。294 行看不出，428 行 + 展开明细就明显了。 */
const vsOffsets = computed(() => {
  const arr = flatItems.value
  const off = new Float64Array(arr.length + 1)
  for (let i = 0; i < arr.length; i++) off[i + 1] = off[i] + (arr[i].h || ROW_H)
  return off
})
function offsetOf(i) {
  if (i <= 0) return 0
  const off = vsOffsets.value
  return off[i < off.length ? i : off.length - 1]
}
/* 🔴 v745：虚拟滚动的**坐标系必须换算**，否则缩放一缩小就「只渲染半屏 + 下面大片留白」。
   `.cross-tbl` 整体带 `zoom: gridZoom%`（见模板），于是同一屏里并存两套像素：
     · **缩放后**：容器 `scrollTop`、`scrollHeight`（容器 clientHeight 本身不变）
     · **未缩放**：`ROW_H` 等行高常量、`vsOffsets` 的累加值、`vs-spacer` 的 height
       （spacer 是 zoom 内部的 `<tr>`，写未缩放值、渲染时被再压一次 —— 那是对的）
   旧代码把 `scrollTop + viewportH` 直接当成未缩放的"可见下沿" ⇒ 50% 时窗口只覆盖半屏
   ⇒ 只挂一半行、下半屏全是 spacer 空白（用户看到的就是"最多 20 行 + 大量留白"）。
   统一换算到未缩放坐标系再比较：`st = scrollTop/z`、可见高 = `viewportH/z`。
   z=1（100%）时与旧行为**逐值等价**，不改变任何默认表现。 */
function zoomScale() {
  const z = (Number(gridZoom.value) || 100) / 100
  return Math.min(2, Math.max(0.5, z))
}
const vsWindow = computed(() => {
  const arr = flatItems.value
  const off = vsOffsets.value
  if (!vScrollOn.value) return { items: arr, top: 0, bottom: 0 }
  const n = arr.length
  const z = zoomScale()
  const lo = scrollTop.value / z - OVER * ROW_H
  const hi = (scrollTop.value + viewportH.value) / z + OVER * ROW_H
  /* 二分边界，语义与原来的线性推进逐字对齐：
     start = 第一个「下沿 ≥ lo」的行（原式继续条件 `off[start+1] < lo`）；
     end   = 第一个「上沿 ≥ hi」的行（原式继续条件 `off[end] < hi`）。 */
  let a = 0, b = n
  while (a < b) { const mid = (a + b) >> 1; if (off[mid + 1] < lo) a = mid + 1; else b = mid }
  const start = a
  a = start; b = n
  while (a < b) { const mid = (a + b) >> 1; if (off[mid] < hi) a = mid + 1; else b = mid }
  const end = a
  return { items: arr.slice(start, end), top: off[start], bottom: Math.max(0, off[n] - off[end]) }
})
/* v666：筛选会骤减 flatItems（几百行 → 几行）。虚拟滚动的 scrollTop 仍停在旧位置，
   而 scrollHeight 已经缩到比它还小 ⇒ 视口滚进一片空白，看起来像「筛完之后啥都没了」。
   筛/取消筛都把滚动位置夹回合法范围（只在越界时动，不打断正常滚动）。 */
watch(() => flatItems.value.length, () => {
  const el = scrollEl.value
  if (!el) return
  const max = Math.max(0, el.scrollHeight - el.clientHeight)
  if (el.scrollTop > max) { el.scrollTop = max; scrollTop.value = max }
})

/* 🔴 v652：滚动**每帧只处理一次**。
   原来每个 scroll 事件都要：① 写 `scrollTop.value`（触发 vsWindow 重算 + 重渲染一屏行）
   ② 读 `scrollEl.clientHeight`（**强制同步布局**，在滚动中等于每个事件打断一次合成）
   ③ 写 footer 的 `--foot-sl`。
   笔记本触控板一次滑动能发几十个事件 ⇒ ② 是最贵的（布局抖动），① 紧随其后。
   现在把 ① 合并到一帧一次；`viewportH` 已由 ResizeObserver（`_bindVpObserver`）在尺寸真变时更新，
   滚动里再读一遍纯属重复。
   🔴 v917：③ **整条删了** —— 合计条已搬进滚动容器吸底，和表体在同一张滚动画布上，
      横滚天然对齐，不需要任何像素跟随（原实现还要按 1/z 预补偿 zoom，一并作废）。
      现在 scroll 事件里**一次布局读取都没有**，比 v652 时更轻。 */
let _scrollRaf = 0
let _pendScrollTop = 0
function onScroll(e) {
  const el = e.target
  _pendScrollTop = el.scrollTop
  if (_scrollRaf) return
  _scrollRaf = requestAnimationFrame(() => {
    _scrollRaf = 0
    if (scrollTop.value !== _pendScrollTop) scrollTop.value = _pendScrollTop
  })
}
let _editScrollRaf = 0
function onEditScroll(e) {
  /* `syncCopyMark` 要读表格几何（`fillRectOf`）⇒ 属于布局读取，滚动里必须合并到帧。
     v917：原来这里还要写 `--foot-sl`，随合计条搬进容器一并删除。 */
  if (copyMark.value && !_editScrollRaf) {
    _editScrollRaf = requestAnimationFrame(() => { _editScrollRaf = 0; if (copyMark.value) syncCopyMark() })
  }
}
/* v917：**原 `syncFootHeight`（量合计条高度写 `--foot-h` 给垫片用）已删** ——
   线上实测：合计条自己就占着 20px 流内高度，滚到底时它的正常位置正好贴在最后一行下方
   （间隙 0px）。再加一块等高垫片反而在最后一行与合计条之间多出 20px 空白（实测），
   等于用一个新毛病换掉一个已解决的问题。
   ⇒ 结论：吸底合计条**不需要**任何 JS 高度同步，也不需要垫片节点。 */

/* ⚠️ v884：重同步的 watch **必须**注册在 `gridFullscreen` / `gridZoom` 定义之后
   （见下方缩放段）。watch 注册当场就会读取 source 数组里的每个 ref 来建立依赖，
   放在这里会撞上 const 的暂时性死区 ⇒ setup 抛 ReferenceError ⇒ 整页白屏。
   首版就是这样翻车的：`Cannot access 'fs' before initialization`。 */
function scrollToIndex(ri) {
  if (!vScrollOn.value || !scrollEl.value) return
  const off = offsetOf(ri)
  const h = (flatItems.value[ri] && flatItems.value[ri].h) || ROW_H
  /* v745：`scrollTop` 是**缩放后**坐标，`off`/`h`/`ROW_H` 是未缩放 ⇒ 落点必须乘 z 再比，
     否则缩小时"滚动到某商品"会滚过头或滚不到（同 vsWindow 的坐标系问题）。 */
  const z = zoomScale()
  const top = off * z, bot = (off + h) * z
  if (top < scrollTop.value) scrollEl.value.scrollTop = Math.max(0, top - ROW_H * z)
  else if (bot > scrollTop.value + viewportH.value) scrollEl.value.scrollTop = bot - viewportH.value + ROW_H * z
}
function scrollToPid(pid) { const i = flatItems.value.findIndex(it => it.kind === 'row' && it.r.product_id === pid); if (i >= 0) scrollToIndex(i) }
function focusActive() {
  if (!scrollEl.value) return
  const sel = `[data-cell="${activeCell.value.ci}"][data-pid="${activeCell.value.pid}"]`
  const el = scrollEl.value.querySelector(sel)
  if (el && el.focus) el.focus()
  else setTimeout(() => { const e2 = scrollEl.value && scrollEl.value.querySelector(sel); if (e2 && e2.focus) e2.focus() }, 60)
}
function onBodyKey(e) {
  const arr = flatItems.value
  const rowItems = arr.filter(it => it.kind === 'row')
  if (!rowItems.length) return
  let cur = arr.findIndex(it => it.kind === 'row' && it.r.product_id === activeCell.value.pid)
  if (cur < 0) cur = arr.indexOf(rowItems[0])
  let ri = cur, ci = activeCell.value.ci
  const cols = colOrderList.value.length
  if (e.key === 'ArrowDown') { ri = Math.min(arr.length - 1, ri + 1); while (ri < arr.length && arr[ri].kind !== 'row') ri++; e.preventDefault() }
  else if (e.key === 'ArrowUp') { ri = Math.max(0, ri - 1); while (ri >= 0 && arr[ri].kind !== 'row') ri--; e.preventDefault() }
  else if (e.key === 'ArrowRight') { ci = Math.min(cols - 1, ci + 1); e.preventDefault() }
  else if (e.key === 'ArrowLeft') { ci = Math.max(0, ci - 1); e.preventDefault() }
  else if (e.key === 'Enter') {
    const it = arr[ri]
    if (it && it.kind === 'row') {
      /* v611：回车不再进数量格编辑（查看态只读）——数量格与非数量格统一为「展开/收起明细」。
         要改数走行尾「改单」，避免键盘上也留一条不改库的写入路径。 */
      const uStart = visibleCols.value.length, uEnd = uStart + unitCount()
      if (ci >= uStart && ci < uEnd) hintViewReadOnly()
      toggleExpand(it.r.product_id)
    }
    e.preventDefault()
  } else if (e.key === ' ') { const it = arr[ri]; if (it && it.kind === 'row') toggleExpand(it.r.product_id); e.preventDefault() }
  else return
  const it = arr[ri]
  if (it && it.kind === 'row') { activeCell.value = { pid: it.r.product_id, ci }; selectedPid.value = it.r.product_id; scrollToIndex(ri); nextTick(focusActive) }
}

/* ---- 列配置（商品名称固定冻结不可隐藏；其余列可隐藏/删除/拖拽排序，存 localStorage） ---- */
// 主档字段列元数据（除名称外）。name 列固定且不在此列表（单独处理）。
/* v177（2026-09-16）：本表移除五列 —— 标准售价(sale_price) / 安全库存(safety_stock) /
   保质期天(expiry_days) / 起订量(moq) / 到货天数(lead_days)。预报订单场景只需要「报什么、
   报多少」，这五个字段是**商品档案的属性**，不是报单决策的输入；它们的维护入口在
   「商品档案」页，不靠报单网格承担。
   ⚠️ 这里是**唯一**决定「哪些列渲染」的地方（visibleCols / 列设置菜单 / 添加列候选 /
   表尾合计 / 导出 xlsx 全部由它派生），故删这五行 = 五个面同时收起，无需改别处。
   ⚠️ **只删显示列，不删数据字段**：行对象仍带 r.safety_stock / r.expiry_days / r.moq /
   r.lead_days / r.sale_price，商品主档 upsert 载荷(DRAFT_MASTER_KEYS / prodRows)、
   粘贴与导入的表头映射(HEADER_KEYS)、以及依赖这些数据的功能（低于安全库存告警、
   短保告警、安全库存建议、AI 分析这一行）一律保持不变。 */
/* v184：新增「到货周期」**固定列**（诉求：一眼看出每个单品 +几天到货）。
   · 字段来源：`products.arrival_lead_days`（物理列，v109 迁移，DEFAULT 0）。
     ⚠️ 它**不是** `products.lead_time_days`（补货算法的提前期，默认 7，进安全库存/补货点公式），
        也不是品牌级的 `rebate_target_rules.order_cadence_days`（每几天到货一次的**频率**）。
        三者是三个量，别混用；本列 = 「下单后第几天到货」的**提前天数**。
   · 写入口有**两个**（结果落同一列，展示走同一个 `arrivalCycleText`）：
     ① 预报订单导入的「到货周期」列（后端 `_re_rhythm` 解析「+3天」/「+3到货」）；
     ② 「商品档案」页该列的行内编辑（v184b 新增，`PUT /api/products/{id}`）。
     故本网格里本列**只读**（`edit:'ro'`）—— 在网格里摆一个存不下去的输入框就是「假旋钮」；
     要改值去「商品档案」，也就是下面右键提示语让用户去的地方。
   · 展示：`+3天`；空/0 → `—`。**不做「继承品牌默认」**：那会让同一格有两个来源，
     与「同屏数字口径必须同源」冲突；要默认值就在导入时填、或在商品档案里设。
   · 位置：数组首位，使 defaultColOrder 里它紧跟「商品名称」；`visibleCols` 另有**强制归位**
     （固定列必须构成左侧连续区，否则按宽度累加出来的冻结偏移会算到别的列头上）。 */
/* v184b：文案函数已移到 `utils/arrival.js`（本文件顶部 import）——
   商品档案页也要显示同一个值，留两份就是第二份拷贝。 */
const MASTER_COL_DEFS = [
  /* v192：本列**可隐藏**（`hideable: true`）—— 用户要能在列设置里把它勾掉、也能右键「隐藏此列」。
     注意它**仍然是固定列**：依旧钉在左侧、依旧不可删除（`deletable: false`），
     「可隐藏」只解掉「不可隐藏」这一条。隐藏后冻结区不留空缺 —— 偏移由 frozenLeftOf/frozenRight
     按**实际渲染的固定列**累加（见那两处注释），这也是它敢被隐藏的前提。 */
  /* v860（2026-11-13）：`edit:'ro'` → `'days'`，从「只读」放开为**可写可粘**。
     上面那两段「网格只读、写入口只有导入和商品档案」的前提已经变了：
     后端 `bulk_upsert` 里 `arrival_lead_days` 走「显式提供才写」守卫（v184b 已加），
     而 `prodPayloadOf` 只在**行对象本来就带这个键**时才发 —— 两条凑齐，"假旋钮"不再成立。
     ⚠️ 写入必须过 `parseArrivalDays`（utils/arrival.js，唯一实现）：粘进来的常是 `+3天` / `3天`，
        后端 `normalize_arrival_days` **只认纯数字**，原样发过去会整列不写（静默丢数据）。 */
  { key: 'arrival_lead_days', label: '到货周期', cls: 'fc-text fc-cycle', edit: 'days', fixed: true, hideable: true, deletable: false,
    fmt: r => arrivalCycleText(r.arrival_lead_days) },
  { key: 'brand', label: '品牌', cls: 'fc-text', edit: 'text', deletable: true },
  /* v1020：分厂 —— 品牌下更细的发货工厂（同一品牌由不同工厂分别发货、需分开下单）。
     档案字段、本页只读（edit:'ro'）：写入口是商品档案页（ProductEditModal），网格 bulk_upsert 不含该键
     ⇒ 不会把档案值静默清零（同 yonghui_code/order_days 的只读纪律）。
     消费方：工具栏独立「分厂」筛选按钮（按本列筛行 + 复制报单）。*/
  { key: 'factory', label: '分厂', cls: 'fc-text', edit: 'ro', deletable: true, after: 'brand' },
  /* v1023（2026-12-16）：小程序上架状态 —— 「这个品门店在小程序里能不能搜到、能不有报」。
     由来：用户「小程序商品上架/下架藏在批量操作里，对于新用户来说很不友好」—— 排查发现
     **表格里没有任何一处显示某商品到底上没上架**，只能靠「它出现在表里」反推。
     · 只读（`edit:'ro'`）：写入口只有「小程序上架」面板（v1023 新增，走独立接口
       `POST /api/forecast/periods/{pid}/shelf`）。网格保存路径 `bulk_upsert` 是
       「缺省写 0」的无条件覆盖语义，任何不带该键的保存路径都会把它**静默清零**
       （`factory_price` / `arrival_lead_days` / `yonghui_code` 都踩过）⇒ 本列只展示不接回写。
     · `deletable: false`：它是**状态**不是数据，删掉等于把「能不能报」这个信息再次藏起来。
     · `hideable: true`：用户嫌列多可在列设置里勾掉（**不**加这条它默认就能藏 —— 见 isLockedCol：
       非冻结列本来就不锁；写明是为了让读代码的人知道这是有意允许的）。
     · 判据 = `listPidSet`（与「小程序上架」面板、行底**同源**，不另起一份在售口径）。
     · `after:'brand'`：紧跟品牌落位（老用户已存列配置里没有这列时首次落位）。 */
  { key: 'listed', label: '小程序', cls: 'fc-text', edit: 'ro', hideable: true, deletable: false, after: 'brand',
    fmt: r => listPidSet.value.has(Number(r && r.product_id)) ? '已上架' : '未上架' },
  { key: 'barcode', label: '条码', cls: 'fc-code', edit: 'text', deletable: false },
  { key: 'spec', label: '规格', cls: 'fc-text', edit: 'text', deletable: true },
  { key: 'unit', label: '单位', cls: 'fc-text', edit: 'text', deletable: true, options: ['件', '箱', '提', '杯', '袋', '瓶', '盒', '托', '板', '根'] },
  // v184d：删除原「进价」列（绑 purchase_price）—— 它与「单价(进价)」列显示的是**同一个数**（v226 起两列合一），
  //   属重复列。删列≠删数据：行对象 r.purchase_price / 导入解析 / 草稿 / 保存载荷一律保留，
  //   报单金额仍按进价口径计算（见 factoryPrice）。仅从 MASTER_COL_DEFS 与列权限表移除。
  { key: 'dist_price', label: '分销价', cls: 'fc-num', edit: 'num', deletable: false, fmt: r => r.dist_price ? r.dist_price.toFixed(2) : '—' },
  { key: 'product_code', label: '厂家编码', cls: 'fc-code', edit: 'text', deletable: false },
  /* v670：永辉编码 —— 永辉门店系统认的商品编码，与「厂家编码」是**两套体系**
     （厂家下单系统认 product_code，永辉门店/分销系统认这个）。数据源 `products.yonghui_code`，
     由「厂家下单模板」的「永辉代码」列回填而来，**非全量**（本期 187 行里 77 行有值）。
     · 只读（`edit:'ro'`）：值属商品主档。主表网格若可写，保存路径 `bulk_upsert` 是
       「缺省写 0」的无条件覆盖语义 —— 任何一条不带该键的保存路径都会把它**静默清零**
       （正是 `factory_price`/`arrival_lead_days` 当年踩过的坑），故本列只展示不接回写。
     · `after:'product_code'`：仅在「老用户已存列配置里没有这一列」时决定首次落位
       （紧跟厂家编码）。用户自己拖过顺序后不会再被动过。 */
  /* v860：`edit:'ro'` → `'text'`，可写可粘。同时后端 `bulk_upsert` 补了
     `yonghui_code` 的「显式提供才写」守卫，`prodPayloadOf` 只在行对象带该键时才发
     ⇒ 不再有「不带该键的保存路径把它静默清零」的风险（下面这段 v670 的原话已过时）。 */
  { key: 'yonghui_code', label: '永辉编码', cls: 'fc-code', edit: 'text', after: 'product_code' },
  /* v673：下单日 —— 这个品**哪天该下单**（每天 / 隔天·单号组 / 隔天·双号组 / 每周几 / 每月几号）。
     由来：用户「已经能给每个商品配到货周期，但下单时还是得自己算今天该下哪些」。
     · 与「到货周期」正交：到货周期 = 下单后几天到（lag），本列 = 哪天该下（cadence）。
     · 只读（`edit:'ro'`）：写入口只有「批量操作 → 批量设置下单日」一个
       （后端 `POST /api/products/batch-order-days`）。网格保存路径 `bulk_upsert`
       根本不含该字段 ⇒ 不存在「保存时被静默清零」的风险（v670 那族的坑）。
     · `after:'arrival_lead_days'`：紧跟到货周期落位（用户是成对看这两个值的）。
     · 文案唯一实现 = `utils/orderDays.js::orderRuleText`（与「今日下单」判定同源）。 */
  /* v860：`edit:'ro'` → `'rule'`（显示人话、存紧凑串），可写可粘。
     后端 `bulk_upsert` 补了 `order_days` 的「显式提供才写」守卫 + `normalize_order_rule`，
     `prodPayloadOf` 只在行对象带该键时才发 ⇒ 不会把已有节奏静默清零。
     ⚠️ 写入必须过 `orderRuleFromText`（utils/orderDays.js）：粘进来的是「单号 / 周一三五」，
        存储列只认 `p:odd` / `w:1,3,5`，原样发过去后端认不出 ⇒ 整列不写。 */
  { key: 'order_days', label: '下单日', cls: 'fc-text fc-order', edit: 'rule', after: 'arrival_lead_days',
    fmt: r => orderRuleText(r.order_days) },
]
const COL_STORAGE_KEY = 'forecast_cols_v1'
// colOrder: 完整列顺序（含 name）。colVis: key->bool 是否显示。
const defaultColOrder = () => [{ key: 'name', label: '商品名称', fixed: true, cls: 'fc-name' }].concat(
  MASTER_COL_DEFS.map(c => ({ key: c.key, label: c.label, cls: c.cls }))
)
const colOrder = ref(defaultColOrder())
const colVis = ref({ name: true, suggest: false, price: false })

/* ---- v880（2026-11-14）：「建议(件)」「单价(进价/箱)」改为**默认隐藏的可选列** ----
   🔴 为什么不能塞进 colOrder：这两列是 calc 列，由两态各自的 colOrderList / editColKeys
      单独渲染；一旦进了 colOrder，visibleCols 会把它们当主档列渲染进表头/表体（输入框、
      右键、导出全乱），且 applySaved 的 MASTER_COL_DEFS 合并会直接把它们剔除。
   ✅ 配置与持久化**完全复用主档列那一套**：同一个 colVis、同一个 onColCheck → toggleCol、
      同一个 _persistCols（localStorage + 云端 ui_col_prefs）、同一份列方案与跨设备同步。
   🔴 判据刻意与主档列相反：主档列 undefined = 显示，这两列**只有显式 true 才显示**。
      老用户的本地存档 / 云端配置 / 已保存的列方案里根本没有这两个 key，若按 !== false
      判就会在升级后自动冒出来 ——「从默认显示列移除」等于没做。calcColOn 是唯一判据，
      两态列顺序表 / 表头 / 表尾 / 行组件 / 列设置复选框全部读它。
   ⚠️ 查看态建议列 key 是 'ai'、编辑态是 'suggest'（历史分裂），但**开关只认 'suggest'**：
      勾选一次，两态与合计行同时生效，不会出现「看得到表头却少了表体」的错位。 */
const CALC_OPTIONAL_COLS = [
  { key: 'suggest', label: '建议(件)' },
  { key: 'price', label: '单价(进价/箱)' },
]
function calcColOn (key) { return colVis.value[key] === true }
const showSuggest = computed(() => calcColOn('suggest'))
const showPrice = computed(() => calcColOn('price'))
// ── 列设置菜单定位（v401 立契约，v408 上提为共享 composable）──────────────
// 定位从「相对工具条 absolute + 写死 top:38px」改为「相对视口 fixed + JS 算坐标」。
// 根因：齿轮长在表格 thead 的序号列里，与 .col-config-bar 不同源，写死坐标必然错位
// （实测菜单反从工具条左上压下、盖住齿轮，Δt=-15px）。
// 🔴 v408：整段逻辑（placeColMenu / toggleColMenu / 滚动收起）已抽到**唯一实现**
//   `src/composables/useColMenu.js` —— 采购单列表（/inventory/purchase）接入齿轮后成为
//   第二个宿主页；两态（查看 / 改单）＋两页共用同一份定位契约，避免各写一份必然漂移。
// v881：列设置改居中模态 ⇒ 不再要齿轮坐标 / 不再被页面滚动收起，但仍由它管开合与 Esc。
const { showColMenu, colMenuEl, toggleColMenu } = useColMenu({ modal: true })

/* ── v881：列设置「勾选草稿」 ───────────────────────────────────────────────
   与全站共享组件 ColMenuPanel 用同一份 useColDraft，行为逐字一致：
   打开拍快照 → 勾选只改草稿 → 保存时按 diff 逐项 toggleCol → 关闭即放弃。
   ⚠️ 草稿只覆盖**显隐**。拖拽顺序 / 冻结列 / 列方案 / 增删列 / 列宽仍是即时生效的
      结构设置，面板「视图与高级设置」区里有一行说明，不制造「关闭要不要撤销服务端
      字段」这种歧义。
   ⚠️ 下面函数体里引用的 colOrder / CALC_OPTIONAL_COLS / frozenExtra 等定义在文件后方，
      但函数只在用户点齿轮（setup 已跑完）时才求值，不是 TDZ 风险。 */
const {
  isOn: isDraftOn, setOn: setDraftOn, toggleAll: toggleAllDraft,
  resetToDefault: resetDraftToDefault, dirty: colDraftDirty,
  allOn: colDraftAllOn, someOn: colDraftSomeOn,
  changedKeys: colDraftChanged, accept: acceptColDraft,
  discard: discardColDraft, open: openColDraft,
} = useColDraft()

/** 参与勾选的列：可见的主档列（去掉固定列 / 角色无权列）+ v880 两张计算列。 */
function colDraftKeys () {
  const main = colOrder.value.filter(c => canSeeCol(c.key) && !isLockedCol(c.key)).map(c => c.key)
  return main.concat(CALC_OPTIONAL_COLS.map(c => c.key))
}
function colCurrentOf (k) {
  return CALC_OPTIONAL_COLS.some(c => c.key === k) ? calcColOn(k) : (colVis.value[k] !== false)
}
/* 恢复默认勾选 = 主档列全显示、计算列默认隐藏（v880 起就是这个默认，无需迁移）。 */
function colDefaultOf (k) { return !CALC_OPTIONAL_COLS.some(c => c.key === k) }
function initColDraft () { openColDraft(colDraftKeys(), colCurrentOf, colDefaultOf) }
function openColSettings (e) {
  if (!showColMenu.value) initColDraft()
  toggleColMenu(e)
}
function cancelColSettings () { discardColDraft(); showColMenu.value = false }
function saveColSettings () {
  for (const k of colDraftChanged()) toggleCol(k)
  acceptColDraft()
  showColMenu.value = false
}
function onDraftCheck (key, e) {
  const el = e && e.target
  setDraftOn(key, !!(el && el.checked))
  if (el) nextTick(() => { el.checked = isDraftOn(key) })
}
function onDraftCheckAll (e) {
  toggleAllDraft()
  const el = e && e.target
  if (el) nextTick(() => {
    el.checked = colDraftAllOn.value
    el.indeterminate = colDraftSomeOn.value && !colDraftAllOn.value
  })
}

/* v881 冻结列开关：外形对齐截图，本站语义是**单选**（同一时刻只冻结一列）。
   查看态真源 frozenKey（name / product_code / none），改单态真源 frozenExtra
   （右键「冻结此列」用的同一个 ref）—— 两态各接各的真实状态，不摆假开关。
   固定列在改单态本就常驻冻结区，禁止手动冻结（与 hdrFreezeCol 判据同源）。 */
function freezeOn (key) {
  return editMode.value ? frozenExtra.value === key : frozenKey.value === key
}
function freezeAvailable (key) {
  return editMode.value
    ? !FROZEN_COLS.includes(key) && !CALC_OPTIONAL_COLS.some(c => c.key === key)
    : (key === 'name' || key === 'product_code')
}
function toggleFreezeCol (key) {
  if (!freezeAvailable(key)) return
  if (editMode.value) frozenExtra.value = frozenExtra.value === key ? '' : key
  else frozenKey.value = frozenKey.value === key ? 'none' : key
}

/* ── v739：客户列（`cross.units`）的**用户顺序** ─────────────────────────────
   一句话：这一列是「客户/报单人」的列，用户可以把某一列整体拖到别人前后。
   🔴 为什么顺序存在**列配置**里（`cfg.cust`）而不是新建一张表：
      · 它就是"我的表长什么样"的一部分，与列顺序/可见性同一语义、同一生命周期；
      · 后端 `/api/ui/col-prefs` 存的是 `cfg` **JSON 原样**（`ui_col_prefs` 表，租户级、page 为键）
        ⇒ 加一个键**零后端改动**，也天然跟着换设备/清缓存一起走。
      ⚠️ 它与「列方案」（`/api/forecast/column-schemes`，具名多套、要手工点保存）是两条轴：
         那条存"我保存过的几套方案"，这条存"我此刻正在用的这一套"。
   数组里只存**名字**（`cross.units[i].name`），不存下标 —— 下标会随期次换人而漂移，
   名字不会；新出现的客户不在数组里 ⇒ 落在末尾（见 `orderedUnits`）。
   ⚠️ 必须在此处（`_colCfg` 之前）声明：`loadCols()` 在 setup 阶段会立刻调用 `applySaved`，
      若它引用的 ref 还没初始化，就是 TDZ 报错（整页白屏）。 */
const custOrder = ref([])
/** 当前列配置的**整体**（顺序 + 可见性 + 客户列顺序一起存/取）。 */
function _colCfg () { return { order: colOrder.value, vis: colVis.value, cust: custOrder.value } }
/** 只写 localStorage（**不触发云端推送**）—— 云端值落下来时用它回写本地缓存。 */
function _writeLocal () {
  try { localStorage.setItem(COL_STORAGE_KEY, JSON.stringify(_colCfg())) } catch (e) {}
}
// v411（P2-4）：列设置云端持久化。此前只有 localStorage ⇒ 换设备 / 清缓存即丢。
// 🔴 与本页既有的「列方案」（`/api/forecast/column-schemes`，具名多套、要手工点保存）
//    是**两条不同的轴**：那条存"我保存过的几套方案"，这条存"我此刻正在用的这一套"。
//    用户顺手拖一下列不该被要求先去给方案起个名字。
const colPrefs = useColPrefs('forecast', {
  apply: (cfg) => {
    // 🔴 与本地**逐字相同**就什么都不做：汇总表的列顺序一变会重排整张矩阵，
    //    用户在编辑中被打断（或冻结点错位）的代价远大于"少一次赋值"。
    //    云端覆盖是**跨设备不一致时**才该发生的事 —— 那正是用户想要的。
    if (JSON.stringify(_colCfg()) === JSON.stringify(cfg)) return
    applySaved(cfg); _writeLocal()
  },
  snapshot: _colCfg,
})
function _persistCols() {
  _writeLocal()
  colPrefs.push(_colCfg())     // 云端（debounce，失败只留痕不打断）
}
/** 把一份存下来的配置应用到界面。`p` 为空/非法 ⇒ 保持默认（原逻辑：无存档不改状态）。 */
function applySaved (p) {
  if (!p || typeof p !== 'object') return
  if (p.order && Array.isArray(p.order)) {
    // 合并新增的主档列（若元数据有新增而存储没有）
    const have = new Set(p.order.map(c => c.key))
    const merged = p.order.filter(c => c.key === 'name' || c.custom || MASTER_COL_DEFS.find(m => m.key === c.key))
    /* v184：新列落位分两类 —— **固定列**插到「商品名称」之后（它参与左侧冻结区的宽度累加，
       位置错 = 冻结偏移错），普通新列仍追加到末尾（不打乱用户已排好的顺序）。
       ⚠️ 老用户的 localStorage 里没有新固定列，走的正是这条 splice 分支。 */
    MASTER_COL_DEFS.forEach(m => {
      if (have.has(m.key)) return
      const item = { key: m.key, label: m.label, cls: m.cls }
      if (m.fixed) {
        const ni = merged.findIndex(c => c.key === 'name')
        merged.splice(ni < 0 ? 0 : ni + 1, 0, item)
      } else if (m.after) {
        /* v670：带 `after` 的新列插到指定列之后（而不是一律甩到末尾）。
           只在「存储里没有这一列」时生效 ⇒ 已排好序的老用户不会被后续新增打乱；
           目标列被用户删掉时退回末尾（不能让一个新列因为锚点不在就消失）。 */
        const ai = merged.findIndex(c => c.key === m.after)
        if (ai >= 0) merged.splice(ai + 1, 0, item); else merged.push(item)
      } else merged.push(item)
    })
    // 确保 name 在第一且 fixed
    const nameFirst = merged.find(c => c.key === 'name')
    if (nameFirst) { nameFirst.fixed = true; nameFirst.label = '商品名称' }
    colOrder.value = merged
  }
  if (p.vis) colVis.value = Object.assign({ name: true }, p.vis)
  /* v739：客户列顺序。**只收字符串**（存档可能被手工改坏）—— 一旦混进对象，
     `orderedUnits` 里 `idx.get(name)` 就永远取不到，表现为"顺序存了但没生效"。 */
  if (Array.isArray(p.cust)) {
    custOrder.value = p.cust.filter(n => typeof n === 'string' && n)
    applyCustOrder()     // 表已加载时立刻重排；还没加载就等 loadCross 用自己的路径应用
  }
}
function loadCols() {
  try {
    const raw = localStorage.getItem(COL_STORAGE_KEY)
    if (!raw) return
    applySaved(JSON.parse(raw))
  } catch (e) {}
}
loadCols()
// v411：云端列配置优先（**刻意不 await** —— 不拖慢汇总表首屏；本地那份已由 loadCols 应用）。
onMounted(() => { colPrefs.syncFromCloud() })

/* ── v739：客户列（`cross.units`）整列拖动排序 ─────────────────────────────────
   交互契约 —— 三项都在这几个函数里落地，改任何一项先读这里：
   ① **触发**：在客户列表头（表头文字那一格）按下左键，**横向移动 ≥5px** 才算进入拖动。
      阈值的理由：表头同一格里还挂着改宽手柄（v874 查看态、v875 改单态的「筛选 / ＋」
      两枚按钮已全部移除），没有阈值时一次普通点击的 1px 抖动就可能被判成拖动 ⇒ 列莫名换位，
      用户根本不知道是自己碰的。
      ⚠️ 改单态**不接**这套手势：那里表头 mousedown = 「选中整列」（`onHeadDown`），
         同一个手势不能既选整列又挪整列 —— 两件事都会做不好。
   ② **放置判定**：只跟**左右相邻列的中线**比 —— 指针越过左邻列中线 ⇒ 插到它前面；
      越过右邻列中线 ⇒ 插到它后面。一次只走一格 ⇒ 不会在两根列之间来回抖。
      "插到某人前面 / 后面"是这条规则的自然结果，**不需要**再维护一个 before/after 状态。
   ③ **反馈**：被拖的列**实时让位**（数组真的在动，表格当场重排，不等到松手）；
      源列表头半透明 + 青色框标出"它现在落在哪"；一个跟手的胶囊显示客户名；
      光标变 grabbing、整页禁止选中。Esc 复位到拖动前的顺序且**不保存**。
   ④ **保存**：落位即写 `cfg.cust`（localStorage 立即写 + 云端 debounce，并 `flush()`），
      复用列配置那条已有通道 —— 不新增接口、不新增表。
      所以"刷新 / 换设备 / 换个人登录"看到的都是同一套顺序（`ui_col_prefs` 是租户级）。
   ⑤ **新客户**：不在数组里的名字排在末尾并保持服务端次序（`orderedUnits` 用稳定排序）。
      ⇒ 某客户第一次报单时，它出现在最后，用户排好的那些一个都不动。 */
const CUST_DRAG_TIP = '按住列头左右拖动，可把这一整列客户换个位置（也可 Alt + ← / →）。顺序自动保存。'
const custDragName = ref('')      // 正在拖的客户列名（'' = 没在拖）；只在开始/结束各变一次
const custGhostEl = ref(null)     // 跟手胶囊：位置用 DOM 直接改，**不走响应式**（否则每次移动重渲染整张大表）
let _cust = null                  // { name, idx, x0, y0, active, orig: [names] | null }
let _custGhostNameEl = null

/** 按偏好顺序排一份 units 副本：不在偏好里的（新客户）保持服务端次序排在末尾。
    稳定排序是**前提**（ES2019 起 Array#sort 保证稳定）—— 否则同分的新客户每次刷新顺序都会变。 */
function orderedUnits (list) {
  const order = custOrder.value
  if (!Array.isArray(order) || !order.length) return list
  const idx = new Map()
  order.forEach((n, i) => { if (!idx.has(n)) idx.set(n, i) })
  const rank = (u) => (idx.has(u.name) ? idx.get(u.name) : Number.MAX_SAFE_INTEGER)
  return list.slice().sort((a, b) => rank(a) - rank(b))
}

/** 把偏好顺序应用到**已经加载**的 cross（云端配置晚到 / 用户刚拖完都走这里）。 */
function applyCustOrder () {
  const c = cross.value
  if (!c || !Array.isArray(c.units) || !c.units.length) return
  if (!custOrder.value.length) return
  const next = orderedUnits(c.units)
  if (next.every((u, i) => u.name === c.units[i].name)) return
  c.units = next
  recomputeTotals()   // colTotals 与 units **同下标**，不同步重算就会出现"列动了、表尾合计没动"
}

/** 把第 from 列挪到第 to 位。表尾列合计按**同一置换**挪一格（不是整表重算，拖动时每秒几十次）。 */
function _custSplice (from, to) {
  const c = cross.value
  if (!c || from === to) return
  const units = c.units
  const [u] = units.splice(from, 1)
  units.splice(to, 0, u)
  const ct = c.colTotals
  if (Array.isArray(ct) && ct.length === units.length) {
    const [v] = ct.splice(from, 1)
    ct.splice(to, 0, v)
  } else {
    recomputeTotals()
  }
}

/** 指针 x → 目标下标；只判断左右邻列的中线，越过才动一格。 */
function _custDropIndexAt (x) {
  const host = scrollEl.value
  if (!host || !_cust || !cross.value) return null
  const ths = [...host.querySelectorAll('thead th.cust-col')]
  /* 🔴 列数必须与 `cross.units` 一致才判位：`_cust.idx` 是 units 下标，而这里量的是
     **渲染出来的** th。两者一旦不等（未来若给客户列加"隐藏"能力），下标就会整体偏移，
     表现是"拖 A 却动了 B"——比不响应更难查。 */
  if (!ths.length || ths.length !== cross.value.units.length) return null
  const cur = _cust.idx
  if (cur < 0 || cur >= ths.length) return null
  const mid = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 }
  if (cur > 0 && x < mid(ths[cur - 1])) return cur - 1
  if (cur < ths.length - 1 && x >= mid(ths[cur + 1])) return cur + 1
  return cur
}

function _custGhostFollow (x, y) {
  const el = custGhostEl.value
  if (!el) return
  el.style.transform = 'translate(' + (x + 12) + 'px,' + (y - 14) + 'px)'
}

function _custCleanup () {
  window.removeEventListener('pointermove', _custMove)
  window.removeEventListener('pointerup', _custUp)
  window.removeEventListener('pointercancel', _custCancel)
  window.removeEventListener('keydown', _custKey, true)
  document.body.classList.remove('cust-col-dragging')
  custDragName.value = ''
  _custGhostNameEl = null
  _cust = null
}

function _custMove (e) {
  const d = _cust
  if (!d) return
  if (!d.active) {
    if (Math.abs(e.clientX - d.x0) < 5 && Math.abs(e.clientY - d.y0) < 5) return
    d.active = true
    d.orig = cross.value ? cross.value.units.map(u => u.name) : null
    custDragName.value = d.name
    document.body.classList.add('cust-col-dragging')
    if (custGhostEl.value) _custGhostNameEl = custGhostEl.value.querySelector('.cdg-name')
    if (_custGhostNameEl) _custGhostNameEl.textContent = d.name
  }
  _custGhostFollow(e.clientX, e.clientY)
  const to = _custDropIndexAt(e.clientX)
  if (to != null && to !== d.idx) { _custSplice(d.idx, to); d.idx = to }
}

function _custUp () {
  const d = _cust
  if (!d) return
  if (d.active && cross.value) {
    // 本次拖动结果 = 新的偏好顺序；**全量写**，新客户也就此进入数组
    custOrder.value = cross.value.units.map(u => u.name)
    _persistCols()
    colPrefs.flush()      // debounce 里那次可能还没发出去 —— 拖完立刻切页也不该丢
  }
  _custCleanup()
}

/** Esc / pointercancel：复位到按下前的顺序，**不写库**。 */
function _custCancel () {
  const d = _cust
  if (!d) return
  if (d.active && Array.isArray(d.orig) && cross.value) {
    const byName = new Map(cross.value.units.map(u => [u.name, u]))
    const back = d.orig.map(n => byName.get(n)).filter(Boolean)
    if (back.length === cross.value.units.length) {
      cross.value.units = back
      recomputeTotals()
    }
  }
  _custCleanup()
}

function _custKey (e) {
  if (!_cust || e.key !== 'Escape') return
  e.preventDefault()
  e.stopPropagation()
  _custCancel()
}

function onCustHeadDown (e, col) {
  if (editMode.value) return                       // 改单态：mousedown 属于「选整列」
  if (e.button !== 0 || !cross.value || !col || col.type !== 'qty') return
  /* v876：两态表头可点件现在只剩改宽手柄（客户列另有名称输入框；v875 的漏斗/＋、
     v876 的客户列 ✕ 已全部移除）。从 button / .col-resizer 上按下时**不接管**手势 ——
     `@mousedown.stop` 只挡 mousedown，挡不住 pointerdown；不显式排除的话，用户想改列宽、
     手一抖移动 5px，列就被搬走了。`closest('button,.col-resizer')` 的 button 分支
     保留作防御（表头里将来再放按钮时不用改这里）。 */
  if (e.target && e.target.closest && e.target.closest('button,.col-resizer')) return
  const idx = cross.value.units.findIndex(u => u.name === col.key)
  if (idx < 0) return
  _cust = { name: col.key, idx, x0: e.clientX, y0: e.clientY, active: false, orig: null }
  window.addEventListener('pointermove', _custMove, { passive: true })
  window.addEventListener('pointerup', _custUp)
  window.addEventListener('pointercancel', _custCancel)
  window.addEventListener('keydown', _custKey, true)
}

/** 键盘等价路径：列头聚焦后 Alt + ←/→ 换位（拖动对键盘/读屏用户不可达，必须有替代）。 */
function onCustHeadKey (e, col) {
  if (editMode.value || !col || col.type !== 'qty') return
  if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
  e.preventDefault()
  moveCustCol(col.key, e.key === 'ArrowLeft' ? -1 : 1)
}
function moveCustCol (name, delta) {
  const c = cross.value
  if (!c) return
  const i = c.units.findIndex(u => u.name === name)
  const j = i + delta
  if (i < 0 || j < 0 || j >= c.units.length) return
  _custSplice(i, j)
  custOrder.value = c.units.map(u => u.name)
  _persistCols()
  colPrefs.flush()
  toast('客户列顺序已更新', 'ok')
}

// 品牌下拉候选（来自 brands 档案表）：编辑网格品牌列以 datalist 形式提供候选，同时允许手填新建（决策②）
const brandOptions = ref([])
async function loadBrandOptions() {
  try {
    const list = await api('/api/brands?include_inactive=1')
    brandOptions.value = (Array.isArray(list) ? list : []).map(b => b.name).filter(Boolean)
  } catch (e) {}
}

// 当前可见列（按 colOrder 过滤 colVis），用于双视图渲染
const visibleCols = computed(() => {
  const defMap = {}
  MASTER_COL_DEFS.forEach(m => { defMap[m.key] = m })
  const arr = colOrder.value
    .filter(c => c.key === 'name' || colVis.value[c.key] !== false)
    .filter(c => c.key === 'name' || canSeeCol(c.key))   // 列级权限：角色无权的列直接剔除
    .map(c => {
      if (c.key === 'name') return { key: 'name', label: '商品名称', fixed: true, cls: 'fc-name' }
      const m = defMap[c.key] || {}
      const opts = c.key === 'brand' ? (brandOptions.value && brandOptions.value.length ? brandOptions.value : m.options) : m.options
      // v184：fixed 由 MASTER_COL_DEFS 决定（此前写死 false ⇒ 任何新列都进不了冻结区）
      return { key: c.key, label: c.label, cls: c.cls || m.cls, fixed: m.fixed === true,
        edit: c.edit || m.edit, deletable: c.deletable !== undefined ? c.deletable : m.deletable,
        fmt: m.fmt, options: opts, custom: !!c.custom }
    })
  /* v184：固定列**强制归位**到最左侧、且按 FROZEN_COLS 的次序。
     为什么不能只靠 defaultColOrder / loadCols 管顺序：用户可以拖列、老 localStorage 里
     也可能是任意顺序，而冻结偏移是按「固定列宽度依次累加」算的 —— 固定列一旦不连续或
     次序颠倒，left 就会落到别的列头上（冻结列错位/互相遮挡，且不报错）。
     在此排序 = 把「固定」做成**渲染期不变式**，不依赖数据碰巧正确。 */
  const fixedPart = FROZEN_COLS.map(k => arr.find(c => c.key === k)).filter(Boolean)
  const rest = arr.filter(c => !FROZEN_COLS.includes(c.key))
  return [...fixedPart, ...rest]
})
const addableMasterCols = computed(() => MASTER_COL_DEFS.filter(m => !colOrder.value.find(c => c.key === m.key)))

/* ---- 列级权限（角色可见性网关）----
   借鉴企业微信智能表格「字段列级权限」。敏感列(分销价)按业务角色可见。

   🔴 2026-09-19 收敛：本层此前用 owner / finance / promoter / dealer 这套**后端并不存在**的角色名，
      而 `bizRole` 取的却是登录角色／localStorage —— 两套词汇永不相等。后果是：一旦真把登录角色
      接进 `store.user.role`，分销价列会对**所有真实角色（含老板）**隐藏，而且没人能从界面上找回来。
      现统一到后端规范角色名（唯一来源 = src/constants/roles.js，权威源 = 后端 core._DEFAULT_PERMS）；
      历史视图令牌经 `normRole` 归一后照旧命中，行为不变。

   ⚠️ **本层目前是空转的**：全仓**没有任何地方给 `store.user.role` 赋值**（Shell.vue 只同步了
      `user.name`）⇒ `bizRole` 实际只会取到 localStorage('hergent_biz_role') 的遗留值或默认值，
      两者都指向「全可见」。也就是说「列级权限」现在既不隐藏任何列、也不构成任何保护。
      ⇒ 日后若把登录角色接进 `store.user.role`，本表会**立刻生效**：届时需确认各角色该看哪些列（业务决定）。

   ⚠️ 且本层**只是前端展示级隐藏**（列头、导出、接口照旧）——真正的列级隔离必须做在后端
      DataSourceAdapter 的字段过滤上，否则只是安全幻觉。 */
const BIZ_ROLE_KEY = 'hergent_biz_role'
// 只接受「已知令牌」（后端规范角色 或 历史视图令牌）。未知值一律忽略 ——
// 否则一个拼错的遗留值就能静默藏掉一列，且无处可改。
function _knownRoleToken(t) {
  const k = String(t || '').trim()
  if (!k) return ''
  return (isCanonicalRole(k) || Object.prototype.hasOwnProperty.call(ROLE_VIEW_TOKEN_NAMES, k)) ? k : ''
}
const bizRole = ref((store.user && store.user.role) || _knownRoleToken(localStorage.getItem(BIZ_ROLE_KEY)) || 'boss')
function setBizRole(r) {
  // ⚠️ 当前**无 UI 入口**（按身份预览的切换器已撤），保留以备复用。
  //    SOURCE 优先级：store.user.role > localStorage > 'boss' —— 改动此处等于改动上面那行。
  bizRole.value = r
  try { localStorage.setItem(BIZ_ROLE_KEY, r) } catch (e) {}
  if (store.user) store.user.role = r
}
// 列权限：key -> 允许查看的**规范角色名**（见 constants/roles.js）；未列出的列所有人可见
// v184d：purchase_price 的列权限随该列一并移除（v226 起它已不单独成列）—— 列不渲染，权限是死配置。
// 2026-09-19：`owner`/`finance` 两个不存在的角色名 → `boss`/`accountant`（原意「老板 + 会计」），
//   并补 `admin`（后端 `_DEFAULT_PERMS['admin'] = ['*']`，管理员本应全见）。
const COLUMN_PERMISSIONS = {
  dist_price: ['admin', 'boss', 'accountant'],                          // 分销价（毛利相关）
}
function canSeeCol(key) {
  const allow = COLUMN_PERMISSIONS[key]
  if (!allow) return true
  const r = normRole(bizRole.value)
  // 角色未知/未配置 ⇒ **不隐藏**。本层既然不是安全边界（见上），失败方向就取「宁可多显示」：
  // 静默藏掉一列而用户没有任何入口把它找回来，是比多显示更坏的故障。
  if (!isCanonicalRole(r)) return true
  return allow.includes(r)
}

/* v184：**固定列默认不可隐藏、不可删除** —— 左侧冻结区的偏移是「按固定列宽度依次累加」
   算出来的，某列一旦被隐藏，冻结区就出现断层，其后冻结列的 left 会落在不存在的宽度上
   （表现为后面几列错位/互相遮挡）。规则**只此一份**，toggleCol / quickHide / 两个列设置菜单共用。

   v192：新增**例外通道** `hideable` —— 固定列在 MASTER_COL_DEFS 里显式声明 `hideable: true`
   就允许被用户隐藏（本轮：到货周期）。之所以现在才敢开这个口子，是因为冻结区偏移已改为按
   **实际渲染出来的固定列**累加（frozenLeftOf / frozenRight）—— 列被隐藏就不再占位，断层问题
   在根上消掉了；否则「中间那个固定列被藏起来」必然把后面所有冻结列的 left 算错。
   ⚠️ 隐藏 ≠ 解除冻结：重新显示时它照旧钉在原位（left 由 frozenLeftOf 现算）。
   ⚠️ 「可隐藏」不波及「可删除」：能否删除仍单独归 deletable / 服务端注册表管（见 canDeleteMaster）。 */
function isLockedCol(key) {
  if (key === 'name') return true
  if (!FROZEN_COLS.includes(key)) return false
  const m = MASTER_COL_DEFS.find(x => x.key === key)
  return !(m && m.hideable === true)
}
function _colLabel(key) { return (MASTER_COL_DEFS.find(m => m.key === key) || { label: key }).label }
function toggleCol(key) {
  if (isLockedCol(key)) { toast('「' + _colLabel(key) + '」是固定列，不能隐藏', 'warn'); return }
  /* v880：计算可选列（suggest / price）走 calcColOn 判显示 —— 老存档里这两个 key 是
     undefined，若沿用下面「=== false ? true : false」，勾第一下会被写成 false（仍隐藏），
     表现为「点了没反应」。主档列判据逐字不变：undefined/true=显示，false=隐藏。 */
  const on = CALC_OPTIONAL_COLS.some(c => c.key === key)
    ? calcColOn(key)
    : (colVis.value[key] !== false)
  colVis.value[key] = on ? false : true
  _persistCols()
}
/* 🔴🔴 v677（**第二次复发**，v669 修过一次后被回退）：列设置复选框的**唯一**入口，
   查看态 / 改单态两个面板共用 —— 别再写回 `@click.prevent="toggleCol(...)"`。

   为什么 `@click.prevent` + 单向 `:checked` 必然坏：
     Chrome 对复选框有 **pre-click activation** —— 点下去时先翻转 `checked`，再派发 click。
     `preventDefault()` 让浏览器在**事件派发结束后**把翻转**还原**；而 Vue 的 patch 只在
     vnode prop **变化**时写 DOM，这次翻转前后 prop 都是旧值 ⇒ 不再 patch
     ⇒ DOM 与 colVis 永久相反，只有关掉面板重开（v-if 重建节点）才对齐。
     用户看到的正是「勾选和取消勾选都没有变化」——列其实已经变了，勾却纹丝不动。

   ⚠️ 为什么探针一直判「正常」：**JS 的 `el.click()` 没有 pre-click activation**，
   必须用 CDP `Input.dispatchMouseEvent` 打真实鼠标才复现（v669 与 v677 各踩一次）。
   验收脚本：`.workbuddy/tools/v677-mouse-toggle.mjs`（真鼠标三路径）。

   实现：`@change` 不 prevent（浏览器翻到新值 → change → toggleCol 让状态跟上），
   再 nextTick 按状态回写 DOM —— 兜住「浏览器已翻、状态没变」的残余（如固定列被拒）。 */
function onColCheck(key, e) {
  toggleCol(key)
  const el = e && e.target
  if (!el) return
  nextTick(() => { el.checked = colVis.value[key] !== false })
}
function quickHide(key) {
  if (isLockedCol(key)) { toast('「' + _colLabel(key) + '」是固定列，不能隐藏', 'warn'); return }
  const m = MASTER_COL_DEFS.find(x => x.key === key)
  if (m && m.deletable) {
    // 主档可删列：从 colOrder 移除（同时隐藏）
    colOrder.value = colOrder.value.filter(c => c.key !== key)
    delete colVis.value[key]
  } else {
    colVis.value[key] = false
  }
  _persistCols()
}
function addMasterCol(key) {
  if (colOrder.value.find(c => c.key === key)) { colVis.value[key] = true; _persistCols(); return }
  const m = MASTER_COL_DEFS.find(x => x.key === key)
  if (!m) return
  // 插在 name 之后、客户列之前
  const idx = colOrder.value.findIndex(c => c.key === 'name')
  colOrder.value.splice(idx + 1, 0, { key: m.key, label: m.label, cls: m.cls })
  colVis.value[key] = true
  _persistCols()
}
/* v197（P1-2b）：删主档列同样会让「可见列总数」-1 ⇒ 选区/锚点可能落到列号之外。
   这里**不需要**加「至少保留一列」守卫：内置列里只有 品牌/规格/单位 三列 `deletable: true`，
   条码/分销价/厂家编码 由服务端 PROTECTED_COLUMNS 挡住、到货周期 由 canDeleteMaster 的本地
   硬否决挡住、商品名称是固定列不进删除菜单 —— 7 个内置列删不空，表体不会失去「商品」这一维。 */
function deleteMasterCol(key) {
  colOrder.value = colOrder.value.filter(c => c.key !== key)
  delete colVis.value[key]
  _persistCols()
  clampSelection()
}
// 拖拽排序
let _dragFrom = -1
function onColDragStart(ci) { _dragFrom = ci }
function onColDrop(ci) {
  if (_dragFrom < 0 || _dragFrom === ci) return
  const arr = colOrder.value
  const [moved] = arr.splice(_dragFrom, 1)
  arr.splice(ci, 0, moved)
  _dragFrom = -1
  _persistCols()
}


/* ---- 交叉表编辑（改数量/改名/增删行列 → 保存重写本期导入数据） ---- */
// Q12：进入编辑要拉全量商品主档 + 期次汇总，原实现期间按钮无禁用、无骨架屏，
// 大数据量下白屏等待，用户会重复点击。
const loadingEdit = ref(false)
/* 🔴 v632（2026-10-20）：填报权限判据改为**模块动作权限**，不再用硬编码角色白名单。
   缺陷原样（用户报「给主管配了改单权限，点改单仍提示可能没有填报权限」）：
     旧判据是 `ENTRY_ROLES = ['admin','boss','accountant','sales']` —— 一个写死的角色名数组。
     它跟「权限页里有没有勾上预报订货管理」**毫无关系** ⇒ `supervisor`（主管）无论怎么配都命中
     warn 分支。而主管是最后审单、按预报调整订单的人，恰恰最需要改单。
   为什么是 `canDo('data','create')` 而不是别的：
     · 保存走 `POST /api/forecast-submissions/save-matrix`，后端 `_PATH_MODULE_MAP` 里
       `/api/forecast-submissions` → `data`，动作由 HTTP 方法推（POST=create）。
     · 这就是**保存按钮自己用的那一条**（`canSaveMatrix`，v335 门禁）。同一语义只许一份判据
       —— 否则又会出现「提示说没权限、按钮却是亮的」这种自相矛盾。
     · 生产实测（erp.db `role_permissions`）：tenants 的 supervisor = `["data","sales","stock",
       "bid","messages","forecast-audit","forecast","loss"]`，经 `normalize_perms_shape` 展开
       为 data 全动作 ⇒ 后端**本来就会接受**他保存。旧提示纯属误报。
   语义也随之改了：旧版是「可能没权限，仍要进入吗？」—— 但保存按钮此时是 disabled 的，
   点「仍要进入」= 改半天存不进去（正是 v244 要消灭的「白干」）。现在直接拦 + 说清下一步。
   ⚠️ `canDo` 三态是 fail-open（`permActs === null` ⇒ true）⇒ 权限接口抖动时**不会**把
      人挡在门外，方向正确。 */
const editPermBlocked = computed(() => !canDo('data', 'create'))
const editPermHint = '当前角色没有「报单数据 · 新增」权限，改不了单。'
  + '如需改单，请让管理员在「设置 › 权限」里给该角色勾上「预报订货管理」。'
/* v219：当期期次是否已定稿（关闭）。三处「改单」按钮与 `enterEdit` 共用**这一个**判据 ——
   判据散在四处迟早会漂移（一处漏判 = 用户能改但保存被拒 = 白干半天）。
   ⚠️ 与后端 `save_matrix` 闸门**同源**：`pid>0 且 status !== 'open'`；
   「今日报单」（无期次，id=0）不算定稿态，照常可改。 */
const periodClosed = computed(() => {
  if (!curPeriod.value) return false
  const _p = periods.value.find(x => Number(x.id) === Number(curPeriod.value))
  return !!(_p && _p.status && _p.status !== 'open')
})

// v2026-09-23：截止硬锁的前端同源判据 —— 期次仍 open 但报单截止日已过。
// 后端 save_matrix / import / recall 已用 `forecast_period_writable` 统一拒（409/400），
// 这里在 UX 层提前拦，避免「改半天才在保存时被拒」。order_end 为空 = 不设截止 ⇒ 不锁。
const _todayStr = () => {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}
const periodDeadlinePassed = computed(() => {
  if (!curPeriod.value) return false
  const _p = periods.value.find(x => Number(x.id) === Number(curPeriod.value))
  const oe = (_p && _p.order_end) || ''
  return !!oe && oe < _todayStr()
})
/* v305（2026-09-28）：**授权改单** —— 关单（定稿）后仍能修单的角色。
   🔴 判据必须取**登录角色**（`store.user.role`）而**不是** `bizRole`：
      `bizRole` 来自 localStorage('hergent_biz_role')（业务角色标签，见其上方注释），
      与后端 `users.role` 是两套词汇 —— 拿它判权限必然出现「前端放行、后端 409」或反向。
   复用 `canViewForecastSummary()`（= `roleIn(role, FORECAST_SUMMARY_ROLES)`，`roles.js` 的
      `FORECAST_SUMMARY_ROLES` ← 后端 `SUMMARY_ROLES`，有 AST 护栏）：用户说的「有 web 端权限
      的人」=「能看全公司报单汇总的人」，两者是同一批人，不新增名单也就不会两侧漂移。
   还顺带继承 `roleIn` 的一条纪律：「角色是空串（权限还没回来）⇒ **放行**」——
      启动瞬间不会先把按钮锁死再解锁（那种"闪一下"会让用户以为功能坏了）。 */
const canEditClosedPeriod = computed(
  () => canViewForecastSummary((store.user && store.user.role) || ''))

/* 编辑/保存双重锁：已定稿（关闭）**或**报单截止日已过，都视为「本期货不可再改」。
   三处改单入口按钮 + enterEdit + saveEdits 共用本判据，与后端硬锁同源。
   🔴 v305：授权角色（管理员/老板/主管）**不受此锁** —— 与后端 `save_matrix` 里
      `allow_closed=True` 那一支**同源**（判据都是 `SUMMARY_ROLES`）。销售/促销照旧被锁：
      他们走的是小程序那条路，后端那条路**没有开**这个口子。 */
const periodLocked = computed(() => {
  if (canEditClosedPeriod.value) return false
  return periodClosed.value || periodDeadlinePassed.value
})
/* v305：`closedEditMode` = 「当前是授权改单场景」（期次已关闭/已截止 **且** 我有权限）。
   它的唯一用途是**把"为什么还能点"说出来** —— 否则授权角色会看到按钮亮着却没有任何解释，
   心里没底（本项目一条纪律：能做的事要让用户知道为什么能做，和「不能做要说清原因」同等重要）。
   判定里**复用** `periodClosed/periodDeadlinePassed` 两个既有判据，不再写第二套日期比较
   （第二套必然与 `forecast_period_writable` 漂移）。 */
const closedEditMode = computed(
  () => canEditClosedPeriod.value && (periodClosed.value || periodDeadlinePassed.value))
/* 锁定时给用户的「原因 + 下一步」：区分定稿与截止两种语境（文案不混用，避免误导）。
   🔴 v319 修正：原文案让用户「去『往期预报』里点『重开』」/「联系管理员重开本期」——
      而「重开」会把**销售的小程序报单通道一起重新打开**（副作用远大于"只想改个数"），
      且自动化开着时会在 2~5 分钟内被调度器重新关掉（生产 2026-09-27 实测两次，见
      `_auto_period_close` 的 docstring）⇒ 那是一条**导向失败的建议**。
      现在指向真正走得通的两个动作：「解锁编辑」（status 不动、销售照旧报不了单）
      与「授权改单」（主管/管理员在汇总表直接改，保存即留痕）。 */
const lockHint = computed(() => {
  if (periodClosed.value) {
    return '该期次已定稿（关闭），不可改单。如需改动：到「往期预报」里对该期次点「解锁编辑」，'
      + '或由主管/管理员在汇总表直接改单（保存后留痕）'
  }
  if (periodDeadlinePassed.value) {
    const _p = periods.value.find(x => Number(x.id) === Number(curPeriod.value))
    return `该期次报单已于 ${_p && _p.order_end || ''} 截止，无法再报单或修改。`
      + '如需改动：请由主管/管理员在汇总表直接改单（保存后留痕）'
  }
  return ''
})

async function enterEdit() {
  /* v2026-09-23：已定稿（关闭）**或**报单截止日已过，都不许进编辑态。
     后端 save_matrix / import / recall 已有硬闸（forecast_period_writable），
     这里是 UX 层提前拦 —— 否则用户改半天才在保存时被拒，白干。 */
  if (periodLocked.value) {
    toast(lockHint.value, 'warn')
    return
  }
  /* v244：没有进行中的期次时**不许进编辑态** —— 否则用户改半小时、点保存才被拒（白干）。
     既定方案的判据同向：「📌 禁用 + 说明好过『点了弹错误』」（§五 阶段 0）。
     后端 `save_matrix` 的 v244 闸是最终约束，这里是同一判据的 UX 层提前拦。
     🔴 v756：**授权角色例外** —— `canEditClosedPeriod`（管理员/老板/主管/财务文员）在
        「当期没有 open 期次」时仍要能改**历史期次**的数（后端对这批人传 allow_closed=True）。
        原实现无条件拦，导致主管明明能进已关闭期次（`periodLocked` 已豁免），却在这条线上
        被挡回去 —— 三处闸门只有这一处没跟上 v305，表现就是"改单按钮亮着，点了弹一句没头没脑的话"。 */
  if (noOpenPeriod.value && !canEditClosedPeriod.value) { toast(saveBlockedReason.value, 'warn'); return }
  /* v632：角色**没有写权限**时不许进编辑态 —— 与 noOpenPeriod 同族判据（改半天存不进去 = 白干）。
     判据 = 保存按钮同一条 `canDo('data','create')`（模板里的 `editPermBlocked`），
     不再看角色名（旧版主管被误伤，见该常量上方注释）。 */
  if (editPermBlocked.value) { toast(editPermHint, 'warn'); return }
  if (loadingEdit.value) return
  /* v912：原此处 `viewMode.value = 'cross'`（"无论从哪个视图点进来都先切到交叉表"）已删 ——
     逐单补录下线后 viewMode 恒为 'cross'，赋值恒等于原值、纯属噪音。
     护栏 guard:view 的 C 项要求"除初值外零赋值点"，正是靠这条判据防止视图开关被接回来。 */
  editMode.value = true
  /* v603：快捷键说明的「首次自动展开」改由 KbdHelp 组件在 onMounted 里自己判断
     （它要等页脚真实可见才弹，页脚在首屏之下时不该弹出一个无主浮层）。 */
  loadingEdit.value = true
  try { await loadEditGrid() } finally {
    /* v666 兜底：loadEditGrid 内部 catch 了异常（toast 后正常返回），那种情况下它末尾的
       resetEditRender 不会执行 ⇒ `editRenderCount` 还是 0（=全量），loadingEdit 一落下
       就会把整表一次性建完。这里补一次，且只在「没被设过」时补，免得把刚排好的补齐打回重来。 */
    if (!editRenderCount.value) resetEditRender()
    loadingEdit.value = false
  }
  // 进编辑态即自动跑一次全表校验，让「待修正」角标立即显示，无需手动点「查错」
  errCount.value = validateAll().length
}

async function loadEditGrid() {
  /* v897：进入改单网格 = 换了一份行对象（服务端重造）⇒ 之前"本地未保存回填"的优先权失效。
     必须清，否则这些 pid 会一直挡住 `applyAllocToAllRows`，连后面真正的服务端更新都进不来。 */
  allocPendingPids.clear()
  // 编辑网格 = 全量商品主档（叠加本期预报量），让粘贴/新增的商品保存后仍在表里
  let p = null
  if (curPeriod.value) p = periods.value.find(x => Number(x.id) === Number(curPeriod.value)) || null
  if (!p) {
    const _d = new Date()
    const today = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, '0')}-${String(_d.getDate()).padStart(2, '0')}`
    p = { id: 0, name: '今日报单', order_start: today, order_end: today, arrival_date: '', arrival: '' }
  }
  /* v212（P2-1/P2-2）：上期「按客户」数量的缓存**随期次变** ⇒ 每次重进编辑网格先清空重取。
     （守卫 `prevUnitsLoaded` 的语义是「这一次加载取过了」，不是「这个会话取过了」——
      留着跨期次的旧数会让候选与软警告那**别的期次**的数去比，比不提示更糟。） */
  prevUnitsLoaded.value = false
  prevUnitMap.value = {}
  prevUnitsPeriod.value = ''
  try {
    const [prods, d] = await Promise.all([
      fetchProductsGrid(),
      forecastApproveApi.summary('', p.order_start || '', p.order_end || '', p.id || 0),
      /* v213：校验规格（上限 + 五类文案）。**并发**取 —— 单加一次串行请求会让「改单」变慢。
         失败由 loadValidationSpec 内部吞掉（沿用默认口径），不会让整个加载失败。 */
      loadValidationSpec(),
    ])
    /* v927：改单态的「已报单客户」集合（唯一实现 collectReportedStores，两态共用）。
       ⚠️ 必须在草稿合并**之前**取 —— 草稿里可能有本地新增/修改的量，
         那不是"谁提交了报单"的事实，掺进来会让没报单的客户也冒出疑漏订角标。 */
    reportedStores.value = collectReportedStores(d.rows)
    confirmInfo.value = (d.confirmed || null)
    /* v213-B1：记下「我打开这张矩阵时看到的版本」——保存时原样回传（见 saveEdits 的 base_rev）。
       ⚠️ 必须在这里取（进编辑态的那一刻），不能在保存前现取 —— 现取永远等于当前值，
          那样乐观锁就恒不触发（等于没做）。 */
    matrixRev.value = d.matrix_rev || ''
    matrixAt.value = d.matrix_at || ''
    matrixBy.value = d.matrix_by || ''
    const srcByPid = {}
    /* v741（易胜玲改数回退）：编辑格显示的是**跨渠道合计**（电脑录入 + 小程序报单等），
       但 save-matrix 只覆盖「电脑端清理范围」内的行（v819 起 = source IN ('web','web_adjust')）——
       小程序报的那部分永远删不掉，刷新后又叠加回来，
       用户改完的合计被抵消 ⇒ "回到改单前"。这里额外记一份「非导入」的来源量，保存时从合计里拆掉，
       只把差额写进电脑端行，刷新后合计 = 差额 + 非导入 = 用户改的值（不动小程序数据，非破坏性）。
       ⚠️ v823：「清理范围」的判据见 utils/forecast/sourceScope.js，与后端常量同源，别在这里另写一份。 */
    const nonImportByPid = {}
    /* v810：**必须 let** —— 下面要按客户列顺序整体重排（`units = orderedUnits(units)`）。
       历史坑：写成 const 时只能就地 splice，容易漏掉某条分支 ⇒ 又是「两态两套顺序」。 */
    let units = []
    const _seenUnit = new Set()
    // ① 跨期持久的客户名册：即使当期无报单，也保留客户列（与后端占位机制互补）
    ;(d.all_units || []).forEach(name => {
      if (name && !_seenUnit.has(name)) { _seenUnit.add(name); units.push({ name, role: '' }) }
    })
    // ② 当期来源：补齐 quantity 与 role（当期有报单的客户优先带角色/数量）
    // 2026-09-13：sources 改为合并而非覆盖（后端已对齐主档单位，同商品正常单行；此处为防御性聚合，
    //   避免同商品多行时后一行覆盖前一行导致各客户报单量丢失）。
    ;(d.rows || []).forEach(r => {
      const prevSrc = srcByPid[r.product_id]
      srcByPid[r.product_id] = prevSrc ? [...prevSrc, ...(r.sources || [])] : (r.sources || [])
      /* v741：非导入来源（小程序报单等）单独归集 —— 与 srcByPid 同源遍历。
         🔴 必须同时排除「主管调整」：那是**本机制自己的产物**（减单负数行），
            若把它算进「非导入」，下次保存时 差额 = 合计 − (门店自报 + 调整) = 0
            ⇒ 不再写任何行 ⇒ 调整行被 scope 一并清掉 ⇒ 合计跳回门店自报量。
         🔴 v823：判据改为与后端 `FORECAST_IMPORT_SCOPE_SQL`（v819 起 `source IN
            ('web','web_adjust')`）同源 —— 「非导入」= 后端清理范围之外的来源。
            旧判据 `s.role && s.role !== '导入' && s.role !== '主管调整'` 在期 3
            电脑代录行 `role` 留空后必然误判，差额算错即 v741 事故复活。
            无 `source` 的历史行由 `sourceScope.js` 的兼容桥退回旧判据，行为逐字不变。 */
      const curNI = (r.sources || []).filter(isNonImportSource)
      const prevNI = nonImportByPid[r.product_id]
      nonImportByPid[r.product_id] = prevNI ? prevNI.concat(curNI) : curNI
      ;(r.sources || []).forEach(s => {
        const name = s.store || s.store_name || '未署名'
        if (!_seenUnit.has(name)) {
          _seenUnit.add(name); units.push({ name, role: s.role || '' })
        } else {
          const u = units.find(u => u.name === name)
          if (u && !u.role && s.role) u.role = s.role
        }
      })
    })
    // v857：建外部客户列集合（仅内部员工报单开关用）。后端 summary 下发的 external_units 已按
    // 「员工档案账号」维度算好（distributor 账号 / 无员工账号且无内部角色行），直接转 Set 供 unitHidden / 胶囊 / colgroup 判定。
    externalSet.value = new Set((d.external_units || []))
    // 行级加单（业务经理按进度追加）：从 summary 的 extra_qty 注入每行（同商品多行时累加）
    const extraByPid = {}
    /* v1038：加减单的「自动/手工」留痕（`forecast_extra_qty.source`）—— 与 extra_qty 同源下发。
       'auto' = 系统预填（加载后仍按当前合计重算）；'manual' = 主管手填（锁定）；
       旧数据 'legacy' / 空 ⇒ 前端退回旧的启发式。同商品多行时：任一行是 manual 即取 manual。 */
    const extraSrcByPid = {}
    ;(d.rows || []).forEach(r => {
      if (!r.product_id) return
      extraByPid[r.product_id] = (extraByPid[r.product_id] || 0) + (r.extra_qty || 0)
      const _s = r.extra_source || ''
      if (_s) extraSrcByPid[r.product_id] = (extraSrcByPid[r.product_id] === 'manual' || _s === 'manual') ? 'manual' : _s
    })
    /* v190：本期手工单价（元/箱）—— 与加单**同源**（同一个 summary 的 rows / 同一张
       `forecast_extra_qty` 表），同样按期次隔离，这正是「只在本期生效」。
       ⚠️ 取**非空值**而非累加：加单是「量」可以累加，单价是「价」——
       同商品多行累加会算出 2 倍价。前端判据 `> 0` 与后端「非正数归 NULL」一致。 */
    const casePriceByPid = {}
    ;(d.rows || []).forEach(r => {
      const cp = Number(r.case_price)
      if (r.product_id && cp > 0) casePriceByPid[r.product_id] = cp
    })
    /* v191b：**沿用价**（只读参考值）—— 后端 summary 下发的 `last_case_price`
       （= 本期之前最近一次录入过的价）＋ 那条记录的期次标签，供占位与 title 说明来源。
       ⚠️ 与 casePrice **分开两个字段**，因为它：
         · 不进 save-matrix 载荷（**不落库**，「没填」不会被保存成「填过」）；
         · 不进 `DRAFT_MASTER_KEYS`（服务端下发的只读值，不该被本地草稿覆盖）。
       取**非空值**而非累加：价不能累加（同 casePrice 的判据）。 */
    const casePriceInheritByPid = {}
    ;(d.rows || []).forEach(r => {
      const lp = Number(r.last_case_price)
      if (r.product_id && lp > 0 && !casePriceInheritByPid[r.product_id]) {
        casePriceInheritByPid[r.product_id] = {
          v: lp, label: inheritPeriodLabel(r.last_case_period_start, r.last_case_period_end),
        }
      }
    })
    // v179：编辑态行底与查看态**同源**（规则与注释见 loadCross 同段 / buildRowBase）——
    //   只列「本期导入登记的商品 ∪ 有报单的商品」（含已停用的），勾「显示全部商品」回到全量。
    // 🔴 两处必须用同一条规则：查看态看到 158 行、一进编辑却铺 285 行，用户会以为
    //    「改单把表撑大了」—— 这正是「同屏数字口径必须同源」在行底上的形态。
    const allProds = prods.items || []
    /* v211（P1-1）：商品名称补全候选随主档一起落。**两处赋值点缺一不可** ——
       这里是「已导入/有报单」那一支，另一支在默认行底分支（下方同款语句）。
       只喂一处 ⇒ 某些期次进编辑态后候选空着，而用户看不出「为什么这次没提示」。 */
    masterNameOptions.value = buildNameOptions(allProds)
    prodIndex.value = buildProdIndex(allProds)   // v863：粘贴互认索引（两处赋值点缺一不可）
    const importedProducts = d.imported_products || []
    setImportNames(importedProducts)          // v673：快照名映射（编辑态赋值点）
    const importedSet = new Set(importedProducts.map(p => Number(p.id)))
    listPidSet.value = importedSet          // v613：编辑态赋值点（供「加入本期清单」算候选）
    shelfAllProds.value = allProds          // v1023：编辑态赋值点（面板「未上架」栏）
    shelfImported.value = importedProducts  // v1023：编辑态赋值点（面板「已上架」栏）
    const rowBase = buildRowBase(allProds, importedProducts, d.rows || [], showAllProducts.value)
    // v202：记下行底原始顺序（＝ 导入模板序 + 无导入序那批的稳定尾随）。
    //   `applySort()` 切回「默认」时按它恢复 —— 这是**编辑态**的那个赋值点。
    rowBaseOrder.value = rowBase.map(p => Number(p.id))
    let rows = rowBase.map(pd => {
      const qtyByUnit = {}
      ;(srcByPid[pd.id] || []).forEach(s => {
        const name = s.store || s.store_name || '未署名'
        qtyByUnit[name] = (qtyByUnit[name] || 0) + (s.qty || 0)
      })
      /* v741：非导入量（小程序等）按客户名归集 —— 保存时从合计里拆掉，只把差额写 '导入'。 */
      const nonImportQtyByUnit = {}
      ;(nonImportByPid[pd.id] || []).forEach(s => {
        const name = s.store || s.store_name || '未署名'
        nonImportQtyByUnit[name] = (nonImportQtyByUnit[name] || 0) + (s.qty || 0)
      })
      return {
        // v161：自定义列的值随 grid 一起回来（服务端权威，按 product_id）。
        // 放在最前，便于一眼看出"这些键不是写死的列，而是列注册表里的自定义列"。
        ...(pd.extra || {}),
        /* v865：`unit` = **报单单位**（order_unit 优先 → 档案 unit），与小程序/舟谱模板同源；
           `arc_unit` = 档案基本单位，只给「保存商品档案」用（见 asProdRow 同一段注释）。 */
        product_id: pd.id, name: pd.name, spec: pd.spec || '',
        /* v867：条码与下面的 `unit` **同档**（unit → medium → large），见 barcodeForUnit。
           `arc_barcode` 存档案主条码，只给「保存商品档案」用（同 arc_unit 的纪律）。 */
        barcode: barcodeForUnit(pd, pd.order_unit || pd.unit || '件'), arc_barcode: pd.barcode || '',
        unit: pd.order_unit || pd.unit || '件', arc_unit: pd.arc_unit || pd.unit || '',
        /* v222：三级单位换算随行带上 —— 它是 `perCase` 的**唯一权威数据源**。
           🔴 **两条加载路径（loadCross / 本处 loadEditGrid）都要带**：漏一处那一态的箱数就退回
              规格串解析，出现「查看态 1 箱、编辑态 0.035 箱」这种同屏两个口径。
           判据是 `large_ratio > 0`，**不是** `has_multi_unit`（实测该标志位漏标 9 条）。 */
        large_unit: pd.large_unit || '', large_ratio: Number(pd.large_ratio) || 0,
        medium_unit: pd.medium_unit || '', medium_ratio: Number(pd.medium_ratio) || 0,
        /* v240：报单默认单位（`products.order_unit`）随行带上 —— 与换算字段同一条「两条加载路径
           都要带」的纪律：漏一处，那一态的新增单据就带不出单位（静默回退档案单位）。 */
        order_unit: pd.order_unit || '',
        sale_price: pd.sale_price || 0, purchase_price: pd.purchase_price || 0,
        /* v190：进价必须随行带上 —— 此前**两处行映射都漏了它**，而 factoryPrice(r) 优先读
           `r.factory_price` ⇒ 前端实际永远回退到进价，与后端 db.factory_price_sql
           （`factory_price` 优先、缺则取 `purchase_price`）不是同一个数：档案里两列不相等的商品，
           本页「单价(进价/箱)」与报单金额都和后端算的对不上。
           ⚠️ 两条加载路径（loadCross / **本处 loadEditGrid**）**都要带**，漏一处就有一态算错。
           本处是**编辑网格**的数据源 —— 没有它，单价框只能退回进价算（自动价整列错）。 */
        factory_price: Number(pd.factory_price) || 0,
        safety_stock: pd.safety_stock || 0, expiry_days: pd.expiry_days || 0,
        product_code: pd.product_code || '', dist_price: pd.dist_price || 0,
        /* v670：永辉编码。loadEditGrid / loadCross 是**两条互不相干的加载路径**，
           缺任何一条，对应那一态该列就整列「—」（与 v190 进价、v222 换算字段同一个坑）。 */
        yonghui_code: pd.yonghui_code || '',
        /* v178：品牌/品类是商品档案字段，此前这条行映射里漏了 —— 编辑网格的品牌列**只有「草稿恢复」
           一条路能拿到值**（草稿是 loadCross 存的整份 cross，行里带 brand），一旦草稿被清
           （「放弃修改」/换期次/首次使用）品牌列就整列空白。
           且「条码重复」必须按品牌判定（同产品两个户头不算重复），判据不能建立在本地草稿的残留上。 */
        category: pd.category || '', brand: pd.brand || '',
        /* v1020：分厂 —— 与品牌同属档案字段，两条加载路径（loadCross/本处 loadEditGrid）都要带，
           缺本处则改单态「分厂」列整列空白、筛选按钮也筛不到。只读，不进保存载荷。 */
        factory: pd.factory || '',
        /* v184：到货周期 —— 后端 /api/products/grid 下发的 products.arrival_lead_days。
           0 或缺 = 未设置 ⇒ 该格显示「—」。本列只读，**不进 prodRows 的保存载荷**
           （写入口是导入；网格保存的白名单里没有它，带上去也会被后端丢弃）。 */
        arrival_lead_days: Number(pd.arrival_lead_days) || 0,
        /* v673：下单日节奏。与到货周期同一条「两条加载路径都要带」纪律 ——
           缺本处（编辑网格），改单态「今日下单」就筛不到任何品、列恒「未设置」。 */
        order_days: pd.order_days || '',
        price: pd.sale_price || 0, qtyByUnit, nonImportQtyByUnit, extraQty: extraByPid[pd.id] || 0, extraSource: extraSrcByPid[pd.id] || '',
        /* v190：本期手工单价 —— 编辑态的**草稿初始值**。没有它，刷新或换个人打开改单网格时
           单价框会回到灰色自动价（明明存过），用户会以为「保存没生效」。 */
        casePrice: casePriceByPid[pd.id] || null,
        /* v191b：**沿用价**（本期未录入时自动带出的「最近一次录入过的价」）＋ 来源期次标签。
           两者都是**只读**：不参与 save-matrix 载荷、不进草稿键 —— 见上方 casePriceInheritByPid 注释。 */
        casePriceInherit: (casePriceInheritByPid[pd.id] || {}).v || null,
        casePriceInheritPeriod: (casePriceInheritByPid[pd.id] || {}).label || '',
        ai: null, suggest: 0, history: [],
        // v179：本行是否来自「本期导入登记」（表格角标用；来源是后端台账，非前端推测）
        imported: importedSet.has(Number(pd.id)),
        // v179：不在「在售档案」里（已停用/已删除）但被本期引用 —— 见 buildRowBase 注释
        offArchive: !!pd.offArchive,
      }
    })
    /* v1039：非导入量（小程序等）**页面级快照** —— 保存差额的兜底取值来源。
       原实现只把 `nonImportQtyByUnit` 挂在行对象上（loadEditGrid 算一次）：
       任何会重建行对象/丢字段的路径（列改名只迁了 qtyByUnit、删列、批量操作…）都会让它变空，
       保存时 差额 = 合计 − 0 ⇒ 把小程序报单量原样写进 '导入' 行（刷新后屏幕数字翻倍累积）。
       2026-12-19 生产期次 64 实测命中（唐成 128 应 24、朱青峰 101 应 0 等 13 店）。
       现在另记一份 pid → {客户列名: 非导入量}，保存时「行上的值优先，缺了用快照」；
       改名/删列同步迁移快照键（见 renameCol / delCol）。 */
    nonImportSnap.value = rows.reduce((acc, r) => {
      const m = {}
      Object.keys(r.nonImportQtyByUnit || {}).forEach(k => { m[k] = Number(r.nonImportQtyByUnit[k]) || 0 })
      if (r.product_id) acc[r.product_id] = m
      return acc
    }, {})
    /* ============================================================
       v810：客户列顺序 —— **改单态也必须应用**（与查看态同一函数）
       ------------------------------------------------------------
       用户报障（2026-11-08）：「11月8日期次，报单人在本期预报里的顺序，
       点『改单』前后不一致」。
       根因：`loadCross`（查看态）在 13575 行对 units 调了 `orderedUnits()`，
       按 `custOrder`（客户列拖拽偏好，存在列配置 `cfg.cust`）排序；
       而本函数（改单态）**从头到尾没有调用** ⇒ 直接用了服务端 `all_units`
       的原始顺序（`GROUP BY store_name ORDER BY MIN(s.id)`，即「首次报单先后」）。
       两态各用一个源，列序必然跳。
       生产实证（tenant_1，2026-11-08）：
         · 列偏好 cust = 唐成…美联保康 + 成丽/备货/易胜玲（23 列，今日 08:30 存）
         · 服务端 all_units = 按首次报单时间，尾部这三人的相对次序与 cust 不同
       ⇒ 只看尾部就错位，用户一眼能看出「列跑了」。
       🔴 纪律：客户列顺序只有 `orderedUnits()` 一个实现，两态都必须在
          **算 colTotals 之前**应用 —— colTotals 与 units 同下标，先排好，
          表尾合计/格内数量/复制报单天然同序。
       ============================================================ */
    units = orderedUnits(units)
    let colTotals = units.map(u => rows.reduce((s, r) => s + (r.qtyByUnit[u.name] || 0), 0))
    /* v196（P0-2）：抓「服务端权威」基线 —— **必须在草稿合并之前**
       （紧接下面的 loadDraft() 会就地改 rows：`r[k] = d[k]`，还可能有补回来的新增行）。
       ⚠️ 若挪到函数末尾（草稿已合入）再抓：草稿里未提交的商品档案改动会被当成
          "本来就长这样" ⇒ 保存时静默漏发，用户改了名称/条码/品牌，保存完一看没生效。
       ⚠️ 只收 product_id>0 的行：无档案号 = 新增行，基线里不该有它（有就等于"已存在"，
          保存时会被判成"没改过"而漏建商品）。
       ⚠️ 两条分支（有草稿 / 无草稿）共用这一处 —— 别再在下面那个 `cross.value = {` 前补一份。
       🔴 v864（2026-11-13 真机）：**必须用全量在售档案做底**，不能只收本期网格里的行。
          用户补录/粘贴的商品经常是「档案里有、这期还没进表」的 —— 基线里没有它，
          `saveEdits` 就判不出脏、拿不到原值来补空，两条路都错：
            · 判不出脏 ⇒ 用户在网格里改的规格/分销价/单价**不写档案**，刷新后回读旧值
              （表现就是用户报的「粘了 45 个品的规格/分销价，保存后又回退了」）；
            · 拿不到原值补空 ⇒ 直接发出去时后端字段无条件覆盖，档案被写成 0/空（v612 那个坑）。
          prodIndex 的 `raw` 就是 grid 接口的原始档案行，字段清单与 prodPayloadOf 同源。
          ⚠️ 先铺全量、再用本期行覆盖：本期行才是"这个网格视角下的服务端值"，优先级更高。 */
    const _baseFull = new Map()
    for (const rec of (prodIndex.value.all || [])) {
      if (rec && rec.pid && rec.raw && !_baseFull.has(rec.pid)) _baseFull.set(rec.pid, prodPayloadOf(rec.raw))
    }
    for (const r of rows) {
      const pid = Number(r.product_id)
      if (pid > 0) _baseFull.set(pid, prodPayloadOf(r))
    }
    prodBaseline.value = _baseFull
    /* v598（D1）：**改过角标的基线** —— 必须与 prodBaseline 同一时点（草稿合并之前）。
       时序就是语义：基线 = 「服务端已保存的内容」。若挪到草稿合并之后，草稿里那些
       **还没保存**的改动会被当成基线 ⇒ 角标全灭，用户以为"这轮什么都没改"。
       ⚠️ 单元表也传进去：客户列在草稿分支里可能被 push 新列（草稿带来的未提交列），
          那些格的基线值取不到 ⇒ 不标脏，但也不会报错。 */
    cellBaseline = buildCellBaseline(rows, units)
    cross.value = {
      period: p, units, rows, colTotals,
      rowBaseTotal: allProds.length,   // v179：收窄前行数（= 在售商品档案总数）
      grand: { sku: rows.length, qty: rows.reduce((s, r) => s + Object.values(r.qtyByUnit).reduce((a, b) => a + (parseInt(b) || 0), 0), 0), amount: 0 },
      reportedUnits: units.length,
      /* v199：每次重新加载都从空开始。loadEditGrid 每次**进入编辑态**都会被调用
         （v208 起保存成功后不再重载网格 —— 改为退出编辑态、回只读），
         此时服务端的隐藏名册已生效、`all_units` 里已不含被删的列 ⇒ 待提交集合必须清空，
         否则下一次进编辑再保存会把同一批名字**再提交一遍**（虽然后端幂等、结果一样，
         但语义是错的：「本次界面删了哪些列」是一个**增量**，不是累计状态）。 */
      hiddenUnits: [],
    }
    // 恢复本地草稿（未提交数据），但绝不允许草稿冲掉服务端客户列：
    // 列集始终以服务端 all_units 为准，草稿仅叠加单元格值 + 补回本地新增列。
    const dr = loadDraft()
    /* v201 补：留一份「服务端内容」快照 —— **必须在下面对 rows / units 就地覆盖之前**。
       它就是「回退」按钮在有草稿时的落点（＝放弃本次草稿的全部改动，回到服务端内容）。
       🔴 不能图省事改成"合并完再 `clone(cross.value)`（后置捕获）"：草稿恢复是**就地改**
          rows（`r[k] = d[k]`）并往 units 里补列，赋值对象与这些数组是**同一份引用**，
          事后 clone 拿到的已经是"草稿内容"，拿它当基线 ⇒ 「回退」点了等于没点。
       ⚠️ 只在**真有草稿**时创建：无草稿分支自己会取一份，别在这里白白全表序列化两次
          （428 行 × 30 列）。 */
    const preDraftSnap = (dr && dr.rows && dr.rows.length) ? clone(cross.value) : null
    if (dr && dr.rows && dr.rows.length) {
      // 1) 草稿里服务端没有的本地新增列（如右键加列未提交）补回来
      ;(dr.units || []).forEach(du => {
        const nm = du && du.name ? du.name : du
        if (nm && !_seenUnit.has(nm)) { _seenUnit.add(nm); units.push({ name: nm, role: (du && du.role) || '' }) }
      })
      /* 2) 用草稿值覆盖（草稿 = 用户最新未提交编辑），按列名对齐到服务端列集。
         Q14：原实现只恢复 qtyByUnit 数量，主档字段（名称/规格/价格…）的本地编辑与
         粘贴/新增的商品行在刷新后全部丢失，但横幅却宣称「已恢复未完成数据」→ 误导。
         现补充：① 恢复主档字段；② 草稿里有、服务端商品库没有的新增行追加回来。 */
      const DRAFT_MASTER_KEYS = ['name', 'barcode', 'spec', 'unit', 'sale_price', 'factory_price', 'purchase_price',
        'safety_stock', 'expiry_days', 'product_code', 'dist_price', 'brand', 'moq', 'lead_days', 'extraQty',
        // v1038：加减单的「自动/手工」标记也要随草稿留住 —— 否则刷新后手工值会被当成旧的自动预填重算。
        'extraSource',
        // v190：手工录入的单价也必须随草稿留住 —— 否则用户在改单网格填了箱价、
        //   还没点「保存」就刷新/切期次，填的价会静默消失（金额也跟着变回去）。
        //   `casePrice` 为 null 时不恢复（草稿守卫要求值非空），符合「清空 = 回到自动价」的语义。
        //   ⚠️ 保存成功后草稿会被清掉，此后单价由**服务端**（`forecast_extra_qty.case_price`）
        //   回填 —— 两条路都通，不会出现「保存完刷新反而变回自动价」。
        'casePrice']
      const draftByPid = {}
      const draftByKey = {}
      ;(dr.rows || []).forEach(r => {
        if (r && r.product_id) draftByPid[r.product_id] = r
        const k = String((r && r.name) || '') + '|' + String((r && r.barcode) || '')
        if (!draftByKey[k]) draftByKey[k] = r
      })
      let restoredQty = 0, restoredMaster = 0
      rows.forEach(r => {
        const d = draftByPid[r.product_id] || draftByKey[String(r.name || '') + '|' + String(r.barcode || '')] || null
        const dq = d ? (d.qtyByUnit || {}) : {}
        const merged = {}
        units.forEach(u => {
          const v = (dq[u.name] !== undefined) ? dq[u.name] : (r.qtyByUnit[u.name] || 0)
          merged[u.name] = v
        })
        r.qtyByUnit = merged
        if (d) {
          if (Object.values(merged).some(v => Number(v) > 0)) restoredQty++
          let touched = false
          DRAFT_MASTER_KEYS.forEach(k => {
            if (d[k] !== undefined && d[k] !== '' && String(d[k]) !== String(r[k])) { r[k] = d[k]; touched = true }
          })
          /* v897：门店列的叠加层（`allocByStore`）也要随草稿恢复 —— 否则刷新后
             「加减单列有值、门店列却没分摊」，两处对不上（它不在 DRAFT_MASTER_KEYS 里，
             因为那是**对象**，进白名单会被 `String(x)` 判成 `[object Object]` 而永远"相等"）。
             它同时是「本地有未保存回填」的证据 ⇒ 登记 pending，防止随后的 loadPtGap
             用服务端空快照把它擦掉 —— 与同会话内那个"闪一下又没了"是同一个根因。 */
          if (d.allocByStore && !r.allocByStore) {
            r.allocByStore = d.allocByStore
            const _p = Number(r.product_id) || 0
            if (_p) allocPendingPids.add(_p)
          }
          if (touched) restoredMaster++
        }
      })
      // 3) 草稿里有、但服务端商品主档里没有的行（粘贴/新增未保存）补回来
      const haveKeys = new Set(rows.map(r => String(r.product_id || '') + '|' + String(r.name || '') + '|' + String(r.barcode || '')))
      let restoredAdded = 0
      ;(dr.rows || []).forEach(d => {
        if (!d) return
        const k = String(d.product_id || '') + '|' + String(d.name || '') + '|' + String(d.barcode || '')
        if (haveKeys.has(k)) return
        if (!String(d.name || '').trim() && !String(d.barcode || '').trim()) return
        const nr = { ...blankRow(), ...d }
        const q = {}
        units.forEach(u => { q[u.name] = (d.qtyByUnit && d.qtyByUnit[u.name] !== undefined) ? d.qtyByUnit[u.name] : 0 })
        nr.qtyByUnit = q
        nr._new = true
        rows.push(nr)
        haveKeys.add(k)
        restoredAdded++
      })
      /* v810：草稿分支可能刚 push 了「本地新增列」（上一步 5237 一带）——
         它们不在 custOrder 里，`orderedUnits` 会把它们稳定地留在末尾；
         若某个名字**在**偏好里（删列后又加回），这里要把它排回原位，
         否则一保存、重进查看态，列又会跳一次。⇒ 定稿前再排一次（幂等）。 */
      units = orderedUnits(units)
      colTotals = units.map(u => rows.reduce((s, r) => s + (Number(r.qtyByUnit[u.name]) || 0), 0))
      cross.value = {
        period: p, units, rows, colTotals,
        rowBaseTotal: allProds.length,   // v179：与上方同源（草稿分支也要带上，否则开关一勾数字会跳）
        grand: { sku: rows.length, qty: rows.reduce((s, r) => s + Object.values(r.qtyByUnit).reduce((a, b) => a + (parseInt(b) || 0), 0), 0), amount: 0 },
        reportedUnits: units.length,
        /* v199b 🔴 漏这一行 = v199 上线当天点删列必崩：本分支会**整体替换** cross.value，
           不带上 `hiddenUnits` 它就是 undefined，而 `delCol` 里 `.includes` 直接抛 TypeError。
           ⚠️ 语义与上面那条分支**必须一致**：一次加载 = 待提交集合从空开始（草稿只回放
              单元格值/主档字段/新增行，**不回放 hiddenUnits** —— 它表示「本次界面删了哪些列」，
              是一个增量动作，跨会话累计会把它变成状态，语义就错了）。 */
        hiddenUnits: [],
      }
      draftRestored.value = true
      draftRestoreInfo.value = { qty: restoredQty, master: restoredMaster, added: restoredAdded }
      _ignoreNextWatch = 1
    } else {
      /* v201 补：本次加载**没有**草稿 ⇒ 把"来自草稿"的标记清掉。
         原先不置假：一旦某次加载命中草稿分支，之后即便草稿已被清（另一标签页清、或别的
         清除路径），再加载时横幅仍会宣称「已从本地草稿恢复」—— 状态由**上一次加载的残留**
         决定，而不是本次加载的事实。标记必须和它描述的那次加载同生共死。 */
      draftRestored.value = false
      draftRestoreInfo.value = null
      _ignoreNextWatch = 1
    }
    // v161：自定义列的值已随 grid 的 extra 字段并入上面的行（服务端权威）。
    // 这里只处理一次旧数据迁移：把此前存在本机的值推到服务端 —— **必须 await**，
    // 否则用户紧接着点保存会用空值把刚迁移上去的键删掉（后写覆盖先写）。
    await migrateLegacyCustVals()
    compareOn.value = false
    snapCompare.value = null
    loadSnaps()
    loadSchemes()
    loadSuggestRecipes()
    loadMoq()
    loadNotes()
    loadCloudNotes()
    loadRealtimeWarn()
    /* v212：上期「按客户」数量（候选 + 软警告的共用数据源）。**刻意不 await** ——
       它是参考数据，进编辑网格不该为它多等一次往返；取到后 prevUnitMap 变化会自动驱动
       候选与角标重算，用户感知到的只是「过一下黄角标冒出来」。 */
    loadPrevUnits().catch(() => {})
    loadSubmission()
    loadAuditLog()
    loadGaps()
    loadSafety()
    /* v277：编辑网格是「加单(箱)」真正被填的地方 ⇒ 角标必须在这一态也有。
       与 loadCross 同源同判据（都调 `loadPtGap()`、它自己从 cross.period 取期次 id）。 */
    loadPtGap().catch(() => {})
    _alertedThisLoad = false
    /* v605：进改单即全量显示（用户：「不要搞那么复杂，不要上一页下一页，点改单直接显示全部」）。
       Q7 当初担心「428 行 × 30 input ≈ 1.2 万节点首屏卡顿」，但那套分页只是 `v-show` 隐藏行 ——
       DOM 节点数一个不少，省下的只有 paint ⇒ 拆掉它并没有把渲染成本加回来。 */
    findIdx.value = -1
    /* v201：给「本次编辑」定一个**起点基线**。
       🔴 为什么必须在这里定，而不是等 saveEdits 时才记：原先只在保存成功后才设基线，
       于是**刚进编辑、什么都没改**时状态条也会显示「有未保存的改动」——
       标记被置真了却没有任何基线能把它比对回来。真机断言 P6 抓到的就是这个：
       进改单立刻显示「有未保存的改动」，而用户一个格子都没动。
       现在起点的语义是**「上次保存时的服务端内容」**，分两态：
         · 没有草稿 / 草稿无实质改动 ⇒ 当前内容就是服务端内容 ⇒ 基线 = 当前内容 ⇒ 「尚未修改」
         · 草稿有实质改动 ⇒ 基线 = 合并草稿**之前**的服务端内容 ⇒ 「有未保存的改动」
       附带两个好处：① 撤销 / 回退回到起点时会自动变干净（refreshDirty 有基线可比）
                    ② 「回退」按钮的可用性改为与状态条**同源**（都看 dirtySinceSave）——
                       不会再出现"状态条说有未保存改动、紧邻的「回退」却是灰的"这种自相矛盾。 */
    if (draftRestored.value) {
      /* ⚠️ 不能因为「读到过草稿」就判脏 —— 草稿内容**完全可能等于服务端内容**：
         进页面时 cross 被填充 → `watch` 800ms 后自动写一份草稿 → 下次进编辑就读到它。
         真机实测正是这种情况：横幅显示「已从本地草稿恢复」，而数量 / 商品资料 / 本地新增
         三项都还是 0（见 `draftRestoreInfo`）。若按"有没有草稿"判，**刚进编辑、什么都没改**
         也会显示「有未保存的改动」（P6 断言抓到的就是这个）。
         ⇒ 改用 `draftRestoreInfo` 的**实质差异计数**判定。 */
      const info = draftRestoreInfo.value || {}
      const real = (Number(info.qty) || 0) + (Number(info.master) || 0) + (Number(info.added) || 0)
      /* 草稿含实质改动 ⇒ 当前内容 ≠ 服务端内容（横幅已如实提示恢复范围）。
         起点基线取**合并草稿之前**的那份服务端快照（preDraftSnap）。
         🔴 这里原先写 `= null`：于是状态条说「有未保存的改动」，紧邻的「回退」（＝丢掉
           这些改动）却是灰的 —— 用户唯一出路只剩"保存"或"取消后重进"，而"取消"并不丢草稿
           （草稿仍在 localStorage，再进来又恢复）。这不是罕见态：**改完没保存就关页面，
           下次进编辑必然命中本分支**。 */
      if (real > 0) {
        lastSavedSnap.value = preDraftSnap
        dirtySinceSave.value = true
      }
    }
    if (!dirtySinceSave.value) {
      /* 走到这里 = 没有草稿，或草稿与服务端完全一致。
         ⚠️ 这两态都**不能**把基线留成 null：refreshDirty() 的前提就是"基线存在"，
            null 会让「撤销回到起点」再也回不到干净态。⇒ 当前内容即服务端内容 ⇒ 基线 = 当前内容。 */
      lastSavedSnap.value = clone(cross.value)
      dirtySinceSave.value = false
    }
    /* v666：编辑网格分批挂载的**唯一启动点** —— 放在 loadEditGrid 最末，两条草稿分支都已把
       rows 定稿之后。若挪到 enterEdit 里（rows 尚未就绪）会以 0 行为基准算出「已全部渲染」。 */
    resetEditRender()
  } catch (e) {
    toast('商品清单加载失败: ' + (e.message || ''), 'error')
  }
}

/* v208：退出编辑态的**唯一收口**。两个入口共用，差别只在「要不要问那一句」：
     ① 用户点「取消」 → exitEdit()：有未保存改动时二次确认
     ② 保存成功       → exitEditAfterSave()：**永不确认**（内容刚落库）
   ⚠️ 都是同步返回、**不 await** loadCross()：与「取消」路径保持完全一致的行为。
      若在这里 await，loadCross 的异常会冒泡进 saveEdits 的 try/catch ⇒
      明明保存成功了却弹「保存失败」，是比不刷新严重得多的错。 */
function leaveEdit() {
  clearPasteLand()       // v787/v790：取消改单 / 退出编辑态时主色框一起收起（否则下次进编辑态会重现上次的框）
  editMode.value = false
  /* v950：「取整方式」面板只在改单态有意义，退出时**必须收起**。
     面板渲染在页面顶层（两态共用一份，不随工具栏 v-if 一起被摘掉）⇒ 不显式关掉的话，
     点了「取消」回到查看态，那个面板还浮在只读表上，而且此刻触发器已经是灰的、
     用户连"关它的按钮"都点不动，只能点空白遮罩 —— 这是纯人祸，一句话解决。 */
  roundPopOpen.value = false
  loadingEdit.value = false
  errListOpen.value = false   // v174：退出编辑态收起查错面板（否则下次进入会先闪一屏旧结果）
  clearCopyMark()          // v597：蚂蚁线只在编辑网格里有意义，退出即清（否则回到只读还挂一圈虚线）
  loadCross()  // 回到只读 —— 也就是「带『改单』按钮」的那一态
}
async function exitEdit() {
  /* Q2：有未保存改动时二次确认，避免误点「取消」让长时间录入白费。
     v201：判据从「撤销栈非空」改为**真实的未保存状态**。原写法在保存成功后仍为真
     （Q5 刻意保留了撤销栈以支持 Ctrl+Z）⇒ 用户保存完点「取消」，会收到
     「放弃本次编辑？未保存的改动将不会提交」—— 改动明明已经提交了，这句是**误导**。 */
  const dirty = dirtySinceSave.value
  if (dirty) {
    const ok = await store.confirm('放弃本次编辑？\n\n未保存的改动将不会提交。\n已录入的数量仍存于本地草稿，再次点「编辑」可恢复。')
    if (!ok) return
  }
  leaveEdit()
}
/* v208（2026-09-19 用户拍板）：保存成功 ⇒ 退出编辑态。原话：
   「点击『保存』后，页面应回到带有『改单』按钮的状态，此行为与关闭期次无关……
     可继续点击『改单』，改完再次点击『保存』，支持反复修改，且每次修改都需记录
     并体现在修改日志中。」
   ⚠️ 为什么不复用 exitEdit()：那是「用户主动放弃」的入口，dirty 时会弹
      「放弃本次编辑？未保存的改动将不会提交」—— 内容刚存进去，这句话纯属误导
      （与 v201 修掉的那处是同一个坑，只是入口从「用户点取消」变成「系统自动退出」）。
   ⚠️ 为什么不做成一个带参函数：`@click="exitEdit"` 会把 **MouseEvent** 当第一个实参传进来，
      改签名还得同步改模板，稍不留神就是「取消按钮悄悄跳过确认框」。独立函数零耦合。 */
/* v787（2026-11-06 用户拍板）：「按下按钮即消失」+「取消也一起收起」。
   收起不再挂在「保存成功」这个出口，而是前移到**两个动作发起处**：
     ① saveEdits() 开头 → 按下「保存」的瞬间就清，不等成功 / 失败 / 网络回执；
     ② leaveEdit()     → 「取消改单」与保存成功退出编辑态都经过这里，一并收起，
                          也顺带治掉「取消后再进编辑态重现上次结果表」。
   ⚠️ 本函数保持 v208 的既有职责（永不确认 + 退出编辑态），不再重复 clear
      （clear 幂等，但重复调用点会让「收起时机」出现第二个解释，本项目铁律：口径只写一处）。 */
function exitEditAfterSave() { leaveEdit() }


/* P0(v376/P0-2 续)：整表行合计**一次算好**。
   真机 parseInt 采样归因：在修掉 rowWarn / heat 的重复之后，剩余 parseInt 的 **94.4% 仍来自 rowSum**
   —— 它每次 `Object.values(qtyByUnit)` 遍历全部数量列（21 次 parseInt），而模板每行要问它 4 遍
   （合计列取值 / moqWarn 类 / rowBaseShown 显隐 / rowWarn），154 行 ⇒ 单次渲染数万次 parseInt。
   改 computed 后每行只算 1 次，且**不随选区、筛选变化重算**（只依赖 rows / qtyByUnit）。
   `_rowSumByObj` 让「手里只有行对象、没有下标」的调用方（rowVisible / moqWarn / cellErrMsg /
   deltaQty …）也能命中同一份缓存：取值前先读一次 `rowSumArr.value` 注册依赖，因此 WeakMap 与
   computed 世代永远同步，不会读到过期合计；不属于本表的行对象则退回原 rowSum，行为不变。 */
const _rowSumByObj = new WeakMap()
const rowSumArr = computed(() => {
  const list = cross.value.rows || []
  const out = new Array(list.length)
  for (let i = 0; i < list.length; i++) { out[i] = rowSum(list[i]); _rowSumByObj.set(list[i], out[i]) }
  return out
})
function rowSumOf(r) {
  const snap = rowSumArr.value            // 注册依赖，并保证 WeakMap 与当前世代同步
  const hit = _rowSumByObj.get(r)
  return hit === undefined ? rowSum(r) : hit
}

/* v859（2026-11-13）：新增 / 插入商品行后的**唯一收尾实现**。
   🔴 用户报障原话：「在 173 行下面增加了一行，但无法进入编辑态进行补录，根本看不到光标」。
      根因 = **两套实现**：工具条「补录商品」走 `addRow`（有 selectCell/focusCell/scrollRowIntoView），
      右键「在上方/下方插入行」走 `ctxInsertRow`（只 splice 一行、随后 closeCtx，**什么都不做**）
      ⇒ 行进了数据但没有任何代码去点光标；且它没标 `_new`，保存时也不会进本期商品清单。
      本仓铁律「第二份拷贝必然漂移」的又一例。现两条路径共用本函数，判据只有一处。
   职责：
     ① 标 `_new` —— 保存时据此进本期商品清单（后端 `_sync_period_product_list` 的 is_new 分支）；
     ② 让行**可见** —— 品牌筛选单值时继承品牌；被任何行级筛选藏起来时**明确说是哪个筛选**；
     ③ 选中并把光标落到「商品名」格 —— data-c=0 是 visibleCols 的第一列（商品名）。
        ⚠️ 序号格只有 `data-r`、没有 `data-c` 也没有 input，`focusCell` 是靠
           `input[data-r][data-c]` 查元素的 ⇒ 传错列号就**静默查不到、没有光标**；
     ④ 滚到视口中央 —— 在 173 行插入时，视口外的行等于没加。 */
function afterRowInserted(ri) {
  const nr = (cross.value.rows || [])[ri]
  if (!nr) return
  nr._new = true
  /* v861：让「插在哪就存哪」。splice 已完成，ri 本身就编码了上/下方：
     向前找最近一行已建档商品作为锚点，保存时随 is_new 一起下发 insert_after_pid；
     0 = 插在最前面（上方没有有效商品）。连续插多行时前面那些行 product_id=0 会被跳过，
     于是共享同一个锚点，后端按 payload 顺序依次插入，相对次序不变。 */
  const prev = (cross.value.rows || []).slice(0, ri).reverse()
    .find(x => Number(x.product_id) > 0 && !x._deleted) || null
  nr._insertAfterPid = prev ? Number(prev.product_id) : 0
  const bs = brandSel.value || []
  /* v607：只筛 1 个品牌 ⇒ 新行直接继承该品牌（报单本来就是按品牌逐个填的）；
     筛多个品牌 ⇒ 不猜用户要给哪个品牌，提示他自己填或清筛选。 */
  if (bs.length === 1 && !String(nr.brand || '').trim()) nr.brand = bs[0]
  /* 新增行 = 零数量 + 无名 + 无品牌 ⇒ 任何行级筛选都会把它藏起来（v-show）。
     藏起来还硬聚焦，用户看到的就是「点了没反应」——必须画像说清是哪个筛选。 */
  const why = []
  if (bs.length > 1) why.push(`品牌筛选（已选 ${bs.length} 个品牌，本行品牌为空）`)
  if (hideZeroReport.value) why.push('「仅显示有报单」')
  if ((filterText.value || '').trim()) why.push('搜索/筛选文本')
  if (todayOnly.value) why.push('「今日下单」')
  if (cycleSel.value !== 'all') why.push('「到货周期 ' + cycleSelText.value + '」')  // v956
  if (factorySel.value !== 'all') why.push('「分厂 ' + factorySelText.value + '」')  // v1020
  if (why.length || !rowBaseShown(ri)) {
    toast(`第 ${ri + 1} 行已插入，但当前${why.length ? '' : '筛选条件'}把它隐藏了（${why.join('、') || '当前筛选'}）。请先清掉筛选再补录，或直接在这行填入数量`, 'warn')
    return
  }
  nextTick(() => { selectCell(ri, 0); focusCell(ri, 0, { select: true }); scrollRowIntoView(ri) })
}
function addRow() {
  snapshot()
  const ri = cross.value.rows.length
  cross.value.rows.push(blankRow())
  afterRowInserted(ri)
}

/* v885：本函数原由行尾「操作」列的 ✕ 调用，现该列已撤除 ⇒ 当前没有 UI 调用点。
   刻意保留（不删）：它是全表唯一「带二次确认 + 焦点归还 + 重算合计」的单行删除实现，
   日后若要给右键菜单的「删除此行」补确认层，直接挂回即可，不必重新造一份。
   右键菜单当前走 `ctxDeleteRow`（行选区批量语义、snapshot + Ctrl+Z 撤销、无二次确认）。 */
async function delRow(ri) {
  const r = cross.value.rows[ri]
  // Q3：原实现无确认直接 splice，误点即丢一行（虽有撤销但用户常不知道）
  if (r && (String(r.name || '').trim() || rowSum(r) > 0)) {
    const ok = await store.confirm(`删除商品行「${String(r.name || '').trim() || '（未命名）'}」？\n\n该行的报单数量会一并删除，可用 Ctrl+Z 撤销。`)
    if (!ok) return
  }
  snapshot()
  cross.value.rows.splice(ri, 1)
  // v189：splice 后必须重算 —— 原实现漏了这一步（delRowSoft 有调、delRow 没调），
  //   删行后 grand 会僵在删前的值：同屏「行没了、合计没变」。
  recomputeTotals()
  /* 🔴 v606：把焦点交回表格。原先删除按钮就在被删的那一行里 ⇒ 点完它，按钮连同焦点一起消失，
     `activeElement` 变成 BODY；而 Ctrl+Z / 方向键 / Delete 全挂在 `<table @keydown>` 上
     ⇒ 上面那个确认弹窗里明明写着「可用 Ctrl+Z 撤销」，实际按下去毫无反应。
     （与 v597「拖框选后快捷键全灭」是同一个病根：只看 activeElement 在不在表格里。） */
  focusGrid()
}

/* 新增客户列 —— 全站唯一实现（v170 收敛）
   收敛前有两份拷贝：表头「客户名」输入框的 addCol(ev)，与表头右键「增加列」的
   applyHdrAdd() qty 分支。后者还漏了重名提示（静默 return，用户以为没点上）——
   正是"第二份拷贝 = 静默漂移"的典型。v170 入口从表头迁到工具行「新增客户」弹层，
   两处逻辑一并收敛到本函数。返回是否真的加成功。 */
function addUnit(name, at = -1) {
  const v = String(name || '').trim()
  if (!v) return false
  if (cross.value.units.find(u => u.name === v)) {
    // Q3：重名原为静默 return，界面毫无反应，用户以为没点上、反复输入
    toast(`客户列「${v}」已存在`, 'warn')
    return false
  }
  snapshot()
  /* v653：支持**指定位置插入**（表头/单元格右键「在左/右侧插入列」）。
     at < 0 或越界 ⇒ 追加到末尾，与旧的 push 行为逐字等价 ⇒ 既有「新增客户」弹层零变化。 */
  const unit = { name: v, role: '' }
  if (at < 0 || at > cross.value.units.length) cross.value.units.push(unit)
  else cross.value.units.splice(at, 0, unit)
  cross.value.rows.forEach(r => { if (!(v in r.qtyByUnit)) r.qtyByUnit[v] = 0 })
  /* v199：**加回列**的入口。若这个名字在「待隐去」集合里 ⇒ 移除它；
     保存时该名会出现在 `customers` 里，后端 save_matrix 反向 DELETE 隐藏记录 ⇒ 列真正回来。
     ⚠️ 这是「删错列」的唯一反悔路径，也是本方案可逆性的关键 —— 必须留在这里，
        否则用户删掉一列后**再也加不回来**（列不在名册里、后端记录也还在）。
     ⚠️ 不用 push 判断「是否已存在」：列本身有重名校验（上方），但集合里可能有**别处**
        留下的同名残留，直接按值剔除最稳。 */
  const hu = hiddenUnits()
  const hi = hu.indexOf(v)
  if (hi >= 0) hu.splice(hi, 1)
  return true
}

function renameCol(ui, newName) {
  const u = cross.value.units[ui]
  const oldName = u ? u.name : ''
  const v = String(newName || '').trim()
  if (!v || v === oldName) return
  if (cross.value.units.find(x => x.name === v)) {
    // Q3：重名静默 return → 用户以为改名没生效
    toast(`客户列「${v}」已存在，改名未生效`, 'warn')
    return
  }
  // 校验通过后才入撤销栈，避免「无变化也产生一条撤销记录」
  snapshot()
  /* v666：客户列的筛选**键就是列名** ⇒ 改名必须同步迁移，否则那一列看着还在筛、
     实际匹配不到任何值（整表被筛空，用户会当成数据丢了）。与 qtyByUnit 的重键同一时刻做。 */
  const _f = cfGet(oldName, 'qty')
  cross.value.rows.forEach(r => {
    if (oldName in r.qtyByUnit) {
      r.qtyByUnit[v] = r.qtyByUnit[oldName]
      delete r.qtyByUnit[oldName]
    }
    /* v1039：非导入量快照同样按列名存键 —— 不迁它，新列名的差额会算成 合计 − 0
       ⇒ 保存把小程序量并进 '导入' 行（改名后第一次保存必翻倍）。 */
    if (r.nonImportQtyByUnit && oldName in r.nonImportQtyByUnit) {
      r.nonImportQtyByUnit[v] = r.nonImportQtyByUnit[oldName]
      delete r.nonImportQtyByUnit[oldName]
    }
  })
  Object.keys(nonImportSnap.value).forEach(pid => {
    const m = nonImportSnap.value[pid]
    if (m && oldName in m) { m[v] = m[oldName]; delete m[oldName] }
  })
  u.name = v
  if (_f) { cfDrop(oldName, 'qty'); cfPut(v, 'qty', { ..._f, key: v }) }
  /* v811 🔴 这里**故意不**同步客户列顺序偏好 `custOrder` —— 落点在保存成功处（见 saveEdits）。
     为什么：`custOrder` 是一份**列名快照**，不同步的后果是硬伤（用 `orderedUnits` 的真实算法
     模拟过）—— 保存后回查看态，排序按偏好找新名找不到 ⇒ `rank` 落到 `MAX_SAFE_INTEGER`
     ⇒ 该列被排到**最末位**（第 1 列改名后跑到第 21 列），也就是「改了报单人，顺序就乱」。
     但**在这里**写云端同样错：改名在改单态属于**待保存**动作（与 `delCol` 同类，都要点保存才
     落库）。若改名瞬间就把偏好写进云端，用户「改完发现写错 → 直接刷新、不保存」时就会变成
     列名退回旧名、偏好里却是新名 ⇒ 旧名反而跳末尾 —— 修一个造一个。
     ⇒ 正确落点：`saveEdits` 成功、退出编辑态**之前**，把「本次保存后的实际列序」整体定为偏好
       （与拖列结束 `_custUp` 的全量写同一语义：偏好 = 用户确认过的列序，只有一种表达方式）。 */
}

/* v197（P1-2c）：客户列是这张表**唯一**的「下单对象」维度 —— 删到一列不剩，
   保存载荷的 customers 就成了 `[]`（`saveEdits` 里 `cross.value.units.map(u => u.name)`），
   后端 save_matrix 与小程序报单都会拿到一张「有商品、没有客户」的行集。
   拦在**唯一的删列漏斗**上：v876 起两处入口（单元格右键 ctxDeleteCol / 表头右键
   hdrDeleteCol）都调本函数 ⇒ 拦一处即全覆盖。客户列表头的 ✕ 已移除（误删风险高），
   但删列功能一条没少，仍是这两处右键菜单。护栏本身（至少留一列）继续生效。
   ⚠️ 顺带补越界守卫：若调用方传进来的 ui 已失效（例如菜单是上一帧渲染的、期间数组被改过），
     `cross.value.units[ui]` 是 undefined，下一行 `u.name` 直接抛异常 —— 而 snapshot() 已经压栈，
     用户按 Ctrl+Z 会撤销掉一个「什么都没发生的快照」，看起来像系统自己乱改数据。 */
function delCol(ui) {
  /* v199b：改用 unitCount() —— `cross.value.units` 在「删期次」等路径上会是 undefined，
     而本函数是三个删列入口的**唯一漏斗**，这里读 `undefined.length` 同样会崩整页。 */
  if (ui < 0 || ui >= unitCount()) return
  if (unitCount() <= 1) {
    toast('至少要保留一列客户列，不能全部删完', 'warn')
    return
  }
  snapshot()
  const u = cross.value.units[ui]
  cfDrop(u.name, 'qty')     // v666：列没了，它的筛选必须一起走 —— 否则残留一个指向不存在列的筛选，整表被筛空
  cross.value.units.splice(ui, 1)
  cross.value.rows.forEach(r => {
    delete r.qtyByUnit[u.name]
    /* v1039：非导入量同步删 —— 否则同名加回列时 qtyByUnit 从 0 起而它还在，
       保存差额 = 0 − 旧非导入量 ⇒ 平白写出一笔负的「主管调整」。 */
    if (r.nonImportQtyByUnit) delete r.nonImportQtyByUnit[u.name]
  })
  Object.keys(nonImportSnap.value).forEach(pid => {
    const m = nonImportSnap.value[pid]
    if (m) delete m[u.name]
  })
  /* v199：把这一列记进「待隐去」集合 —— 保存时随 save-matrix 提交，后端落
     `forecast_hidden_units`，`all_units` 名册随之不再下发它（这是「删列」第一次有持久化载体；
     旧实现只删本期 role='导入' 的记录，而列来自**全历史名册** ⇒ 刷新必然回来）。
     ⚠️ snapshot() 在上面 ⇒ 快照里存的还是**没有这个名字**的旧 hiddenUnits，
        所以 Ctrl+Z 撤销删列时集合会一起回退（否则撤销后一保存仍会把列隐掉，看着像"撤销没用"）。
     ⚠️ 去重：正常路径删完该列就不在 units 里、不会重复记；这里防的是「删 → 撤销 → 再删」
        之类的组合把同名记两遍（后端幂等，纯为保持集合语义干净）。 */
  const hu = hiddenUnits()
  if (u.name && !hu.includes(u.name)) hu.push(u.name)
  clampSelection()          // v197：列总数少一列 ⇒ 选区/锚点要跟着夹（见 clampSelection 注释）
  /* v740 🔴 删列是**待保存**动作，不是即时生效：后端要等 save-matrix 的 `hidden_customers`
     落进 `forecast_hidden_units`，名册的 NOT EXISTS 过滤才生效。此前这里**零反馈** ——
     列当场从屏幕上消失，用户以为删掉了，一刷新又回来，唯一结论只能是"删不掉"
     （2026-11-03 报障：易胜玲那一列）。屏幕上已经变了，就必须同时说清楚"还差一步"。 */
  toast(`已删除客户列「${u.name || ''}」· 点「保存」才会真正生效`, 'warn')
}

/* ---- Q16 / Q25：全量校验 + 可点击跳转的错误清单 ----
   原实现保存拦截时只报「存在 N 个单元格录入不合法」，428 行里用肉眼找 N 个红框
   几乎不可能，错误原因还要逐个悬停才看得到。 */
const QTY_MAX = 999999          // 兜底上限（= 后端默认口径；成功取到 spec 后被覆盖）
/* v213（2026-09-20）：数量判据与后端**同源**。
   原先前端写死 QTY_MAX=999999、后端小程序入口写 10000、Web 保存入口毫无上限 —— 同一件事
   四个口径（还有小程序端的 99999）。现在唯一来源是
   `GET /api/forecast-submissions/validation-spec`（后端见 db/queries/forecast_rules.py）：
   **上限与五类文案都由它下发**，前端只负责显示。
   ⚠️ fail-safe：取不到就退回下面这组默认值（与后端默认口径一致）。绝不能因为一次请求失败
      就把表格判成「全部合法」（漏拦）或「全部非法」（变成假红）。
   ⚠️ 这里只是**预检**（让用户当场看见红框），权威判定始终在后端 —— 保存时后端会再判一次，
      不一致时以服务端回执为准（见 saveEdits 的 400/409 分支）。 */
const qtyMax = ref(QTY_MAX)
const SPEC_MSG_FALLBACK = {
  over: '数量过大（上限 {max}）',
  neg: '不能为负数',
  int: '必须为整数',
  num: '必须是数字（当前值无法识别，如「12箱」请改为 12）',
  name: '商品名称必填（该行已填报数量）',
}
const specMsg = ref({ ...SPEC_MSG_FALLBACK })
/* 文案模板里的 {max} 等占位符按当前规则填充。缺项一律回退默认文案 ⇒ 后端多下发一类
   前端不认识的 kind 也不会显示成空串。 */
function specText(kind, repl) {
  let t = specMsg.value[kind] || SPEC_MSG_FALLBACK[kind] || ''
  if (repl) for (const key in repl) t = t.split('{' + key + '}').join(String(repl[key]))
  return t
}
/* 🔴 v213：**整串**数字判据（与后端 normalize_qty 逐字对齐）。
   原来是 `parseFloat(...)` —— **前缀解析**：`parseFloat('12箱')` = 12 ⇒ 前端判「合法、
   不标红、放行」，而后端整串解析直接拒收 ⇒ 那一格被**静默丢弃**（用户以为报上去了 = 漏订货）。
   文案当时写着「必须是数字（当前值无法识别，如「12箱」请改为 12）」—— 承诺了、实现没做到。
   现在同一条判据：NFKC 归一把全角数字转半角 → 去千分位逗号 → 整串正则（**允许记数法**，
   因为 `1e3` 是 Excel 与 JS 都认的合法数字，拒绝它会造出一格假红）。 */
const NUM_RE = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/
/* 取一次校验规格（进编辑网格时随另外两个请求并发，不额外增加一次串行等待）。
   失败静默 —— 保留上一次取到的值（首次即默认口径），不打断任何流程。 */
async function loadValidationSpec() {
  try {
    const d = await forecastApproveApi.validationSpec()
    const sp = (d && d.spec) || {}
    const m = Number(sp.qty_max)
    if (Number.isFinite(m) && m > 0) qtyMax.value = m
    const tpl = { ...SPEC_MSG_FALLBACK }
    if (Array.isArray(sp.kinds)) sp.kinds.forEach(k => { if (k && k.k && k.msg) tpl[k.k] = String(k.msg) })
    specMsg.value = tpl
  } catch (e) { /* fail-safe：沿用现有（默认）口径 */ }
}
const errListOpen = ref(false)
const errList = ref([])
/* v174：查错面板的筛选与派生数据。
   errList 存**全量**（不再切 200）—— 分组计数与「还有几处未列出」都要按全量算，
   只在实际渲染时截断，否则角标说 300 处、分组加起来只有 200 处，用户会对不上账。 */
const errKind = ref('')            // '' = 全部；否则是 ERR_KINDS 里的 k
const errFiltered = computed(() => errKind.value ? errList.value.filter(x => x.kind === errKind.value) : errList.value)
const errShown = computed(() => errFiltered.value.slice(0, 300))
const errGroups = computed(() => {
  const m = new Map()
  errList.value.forEach(x => {
    const g = m.get(x.kind) || { k: x.kind, label: x.kindLabel, n: 0 }
    g.n++
    m.set(x.kind, g)
  })
  return [...m.values()].sort((a, b) => b.n - a.n)
})
const saveFailed = ref(null)    // Q26/Q27：{ kind, msg, prodDone, at }
/* Q25：待修正数量角标。全表校验是 428×30≈1.3 万次判断，不能每次输入都算，
   因此在草稿 watch 里以 1.5s 节流更新（与本地草稿同一次 deep watch，不新增 watcher）。 */
const errCount = ref(0)
let _errTimer = null
/* v603：Q28 的快捷键说明状态（kbdHelpOpen / toggleKbdHelp / initKbdHelp / KBD_HELP_SEEN_KEY）
   已整块迁进 `components/forecast/KbdHelp.vue` —— 入口挂在页脚 `.edit-summary` 内，
   开合状态与「首次自动展开一次」由该组件自己管，本页不再持有第二份状态。 */
function colNameOf(ci) {
  if (ci < visibleCols.value.length) return (visibleCols.value[ci] || {}).label || ''
  const ui = ci - visibleCols.value.length
  return cross.value.units[ui] ? cross.value.units[ui].name : ''
}
/* v174：把校验消息归成稳定的「原因类型」，供查错面板分组与筛选。
   不能直接拿 msg 分组 —— 「数量过大（上限 999999）」「条码重复（第 7 行 同品牌「蒙牛低温」）」
   都带随行变化的括号说明，同一种错会碎成许多组。 */
const ERR_KINDS = [
  { k: 'over', label: '数量过大', re: /^数量过大/ },
  { k: 'neg', label: '负数', re: /^不能为负数/ },
  { k: 'int', label: '非整数', re: /^必须为整数/ },
  { k: 'num', label: '非数字', re: /^必须是数字/ },
  { k: 'name', label: '商品名称必填', re: /^商品名称必填/ },
  { k: 'dup', label: '条码重复', re: /^条码重复/ },
  { k: 'enum', label: '取值不在候选中', re: /^应为：/ },
]
function errKindOf(msg) {
  for (const e of ERR_KINDS) if (e.re.test(msg)) return e
  return { k: 'other', label: '其他' }
}
function pushErr(list, ri, ci, r, msg) {
  const kd = errKindOf(msg)
  /* 🔴 v791：数值类错误必须**带上当前值**。
     起因（2026-11-06 报障）：粘贴后 7 处全报「不能为负数」，用户在 Excel 里看自己那一列
     明明全是 0/正数 ⇒ 只看到一句「不能为负数」，既不知道是哪一格、也不知道系统认为多少，
     只能逐格点开猜，最后结论是「软件算错了」。
     ⚠️ 取值必须与本格校验**同源**（`rawCellVal`，不是 `readCellVal`）：
        readCellVal 对数量列有 `|| 0`，真负值能读对，但「没填过」会被读成 0 ⇒ 清单里会冒出
        「不能为负数（当前 0）」这种自相矛盾的句子。rawCellVal 取字段本身，空就是空。
     ⚠️ 只追加在**尾部括号**里，前缀一字不动 —— `ERR_KINDS` 全部按 `^` 前缀分组（负数的正则是
        `/^不能为负数/`），改前缀会让分组、筛选、契约判据一起失效。 */
  let show = msg
  if (kd.k === 'neg' || kd.k === 'over' || kd.k === 'int') {
    const raw = rawCellVal(ri, ci)
    if (raw !== '' && raw != null) show = msg + '（当前 ' + String(raw) + '）'
  }
  list.push({
    ri, ci, row: ri + 1, col: colNameOf(ci), name: r.name || '', msg: show,
    kind: kd.k, kindLabel: kd.label,
  })
}
function validateAll() {
  const list = []
  const nc = visibleCols.value.length
  const nu = unitCount()
  // v175：不再单独扫一遍条码 —— 「条码重复」已并入 cellIssue，表格红框与清单同源，
  // 否则又是「清单报了、格子上没标」这种两套规则各自漂移的老毛病
  cross.value.rows.forEach((r, ri) => {
    for (let ci = 0; ci < nc + nu; ci++) {
      const msg = cellIssue(ri, ci)
      if (msg) pushErr(list, ri, ci, r, msg)
    }
  })
  return list
}
/* v174：点一条错误 → 跳到那一格。
   原实现先 `errListOpen = false`（那是为居中弹窗准备的：弹窗盖住表格，不关就看不到目标格）。
   现在的面板内联在表格下方、不遮挡网格，关掉反而丢掉「还剩哪些没改」的上下文 ——
   保持打开，改对后该条会自己消失。 */
/* v211（P1-3）：**触屏可读的错误原因**。
   问题：错误原因一直只挂在 `<td :title>` 上（**悬停**才出来）—— 平板 / 手机根本没有悬停，
   用户只看见一个红框、不知道错在哪；要查原因还得滚到表格下方的「查错」清单。
   做法：有错的格子在角上加一个**可点击**的角标，点它直接弹出完整原因。
   ⚠️ 位置取**左上角**：右侧垂直中线是 `.name-badges` 的地盘、右下角是 `.fill-handle`
      （拖拽填充要用）—— 只有左上角是完全空闲的。
   ⚠️ `mousedown.stop.prevent` + `click.stop` **缺一不可**：少了任一，按下角标会先被 td 的
      `onCellDown` 接走（选中该格 / 起拖框选）⇒ 用户点一下「看原因」，顺手把选区也改了。 */
function showCellErr(ri, ci) {
  const msg = cellIssue(ri, ci)
  if (msg) toast(msg, 'warn')
}
/* v219 打磨④：跳转后让目标格**闪一下**。
   「跳过去了」和「用户看见跳到哪一格」是两件事 —— 428 行表 + 全屏 + 缩放之后，
   光标落在某个格上往往根本看不见，观感仍然是「点了清单没反应」。
   ⚠️ 用 `k` 计数而不是布尔：连续点同一处错误时，布尔不变 ⇒ CSS 动画**不会重放**
   （第二次点等于没闪，又变回「点了没反应」）。改 key 强制重挂载是一种办法，但会连带
   丢焦点；这里改的是 class 的**开关 + 计数**，靠 v-if 之外的 `animation-name` 重放更麻烦
   ⇒ 退而求其次：清一次再置一次（下面的 setTimeout(0) 就是干这个的）。 */
const flashCell = ref({ r: -1, c: -1, k: 0 })
let _flashTimer = null
function isFlash (r, c) {
  return flashCell.value.r === r && flashCell.value.c === c
}
function flashAt (r, c) {
  if (_flashTimer) clearTimeout(_flashTimer)
  flashCell.value = { r: -1, c: -1, k: flashCell.value.k + 1 }   // 先关掉，逼动画重放
  nextTick(() => { flashCell.value = { r, c, k: flashCell.value.k + 1 } })
  _flashTimer = setTimeout(() => { flashCell.value = { r: -1, c: -1, k: flashCell.value.k } }, 1400)
}

/* v756（2026-11-04）：**粘贴落点矩形高亮** —— 用户报障原话：
   「粘贴完成后虽然能看到数据已进入系统，但整个反馈是静默的，视觉上无法感知数据粘贴到了哪个区域。」
   现场：主管把汇总导到 Excel 改完，再整块粘回本表。原实现只有一条 toast（「已粘贴 8×5」），
   而这张表 294 行 × 三十来列客户、常配 50% 缩放 ⇒ 落点经常在视口外，
   用户看到的是"表格动了但不知道动在哪"，只能靠再数一遍确认（286 行里数 8 行）。

   🔴 与 `flashCell`（单格闪烁）**分开**而不是复用它：
      `flashCell` 是 {r,c} 单格语义，服务于「从错误清单跳到某一格」；
      把它改成矩形会让那条路也亮一片，反而看不出是哪一格错。二者语义不同，各留一份。

   ⚠️ 用 `k` 计数逼动画重放（同 `flashAt` 的教训）：连续粘两次到同一片区域时，
      布尔不变 ⇒ CSS 动画不重放 ⇒ 第二次"没反应"，用户会以为没粘上。
   🔴 v786：原先 2.6s 定时自动清空已撤 —— 用户明确要求「保存前主色框不得自动收起」。
      v787：现在只在「按下保存」或「取消改单」时由 `clearPasteLand()` 置回 -1；「先清空一次再置位」仍保留，
      用于同一区域连续粘贴时触发重渲染 + 动画重放（若只改动画时长，class 一直在，
      下次同一区域粘贴会因为"值没变"而不触发重渲染）。
   🔴 v790：粘贴结果面板已整块删除（见模板注释），**本高亮成为粘贴唯一的视觉反馈**，
      因此更不能再加定时器自动清 —— 清了就等于"粘完什么都没发生"。 */
const pasteLand = ref({ r0: -1, c0: -1, r1: -1, c1: -1, k: 0 })
/* 返回该格的落点样式类：内部格只淡底、**边界格**描边 ⇒ 整片看起来是一个框，
   而不是"每个格子各圈一道"的网格（后者在 8×5 以上的落点上会糊成一片）。 */
function pasteLandCls (r, c) {
  const p = pasteLand.value
  if (p.r0 < 0 || r < p.r0 || r > p.r1 || c < p.c0 || c > p.c1) return ''
  return (r === p.r0 || r === p.r1 || c === p.c0 || c === p.c1) ? 'paste-land edge' : 'paste-land'
}
function markPasteLand (r0, c0, r1, c1) {
  /* v786：不再起定时器 —— 高亮从「粘贴成功」一直留到「保存成功」，中途绝不自动清除。 */
  // 先清空一次再置位：同一区域连续粘贴时靠这步触发重渲染 + 动画重放
  pasteLand.value = { r0: -1, c0: -1, r1: -1, c1: -1, k: pasteLand.value.k + 1 }
  nextTick(() => {
    pasteLand.value = { r0, c0, r1, c1, k: pasteLand.value.k + 1 }
  })
}
/* v787：两个收起出口 —— ① `saveEdits()` 开头（按下「保存」即清，不等成功）；
   ② `leaveEdit()`（「取消改单」及保存成功退出编辑态都经过）。
   ⚠️ v786 曾只在「保存成功」清，且刻意不放在 leaveEdit()；本轮用户明确拍板
      「按下按钮即消失」+「取消也一起收起」，口径已反转，别再按旧注释改回去。
   🔴 v790：改名 clearPasteResult → clearPasteLand —— 结果面板已删除，本函数现在
      **只清主色框**，叫「Result」会误导后人以为还有个结果对象要维护。 */
function clearPasteLand () {
  pasteLand.value = { r0: -1, c0: -1, r1: -1, c1: -1, k: pasteLand.value.k + 1 }
}
/* 落点的「人话坐标」：**单一实现**供区块粘贴与交叉表粘贴共用（两条路各写一份必然漂移，
   本项目铁律）。用商品名 / 客户名而不是「第 137 行第 9 列」—— 286 行的表里没人按行号定位。 */
function pasteRowName (r) {
  const rw = (cross.value.rows || [])[r]
  const n = rw && String(rw.name || '').trim()
  return n || ('第 ' + (r + 1) + ' 行')
}
function pasteColName (c) {
  if (c < visibleCols.value.length) {
    const col = visibleCols.value[c]
    return (col && (col.label || col.key)) || ('第 ' + (c + 1) + ' 列')
  }
  /* v860：计算列里有两格**带输入框**（加单 / 单价），粘贴现在够得着它们 ——
     落点提示必须说得出名字，否则只报「第 25 列」，用户对不上是哪一格。 */
  if (c === C_EXTRA_INPUT.value) return '加减单(小单位)'
  if (c === C_PRICE_INPUT.value) return '单价(进价/箱)'
  const u = (cross.value.units || [])[c - visibleCols.value.length]
  return (u && u.name) || ('第 ' + (c + 1) + ' 列')
}
/* 🔴 落点行是否已渲染：**直接复用既有的 `ensureRowsRendered(ri)`（见 v666 / editRenderCount 段）**，
   不在这里另写一份 —— 它的语义就是"把渲染窗口撑到目标行"（会多撑 EDIT_BATCH 一批，返回是否刚撑开）。
   曾经在本批里新写了一个同名函数，靠函数声明提升把旧的**静默覆盖**掉：编译不报错、行为却变成
   "只撑到落点末行不多撑"，与 v666 的分批策略打架。教训：加函数前先 grep 同名。 */

function gotoErr(it) {
  nextTick(() => {
    selectCell(it.ri, it.ci); focusCell(it.ri, it.ci, { select: true }); scrollRowIntoView(it.ri)
    flashAt(it.ri, it.ci)
  })
}
/* v174：把面板滚进视野。面板在表格下方，用户在长表中间点「查错」或保存失败时，
   结果可能落在视口之外 —— 那样「点了没反应」的观感其实并没真正消除。 */
function revealErrPanel() {
  nextTick(() => {
    const el = document.querySelector('.err-panel')
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  })
}
function openErrList() {
  const list = validateAll()
  if (!list.length) { toast('当前没有需要修正的录入', 'ok'); errListOpen.value = false; return }
  errList.value = list          // 全量存，渲染时才截断（见 errShown）
  errKind.value = ''            // 每次重新打开回到「全部」
  errListOpen.value = true
  revealErrPanel()
}

/* ---- v219 打磨⑤：预检「一键修复」 ----
   起因：清单能**列出**错误、能**跳转**到那一格，但改还得一格一格手改。
   从 Excel / 微信粘一整片进来时，几十处「带单位的数字」（`12箱`）要挨个删字。

   🔴 判据：**只自动修「官方文案自己给出了唯一目标值」的两类** —— 文案承诺什么才做什么
      （文案来自后端 `db/queries/forecast_rules.py`，经 validation-spec 下发、两端逐字同构）：
        · over「数量过大（上限 {max}）」 ⇒ 目标值唯一 = {max}            ✅ 自动修
        · num 「…如「12箱」请改为 12」   ⇒ 目标值唯一 = 串里那个数字      ✅ 自动修
      其余一律**不自动修**，理由逐条（这不是保守，是文案没给答案）：
        · num  串里**没有**数字（「箱」）→ 只能归零，而「这件不报了」是业务决定 ⇒ 不猜
        · num  串里**多个**数字（`12箱24瓶`）→ 哪个是数量无法判定 ⇒ 不猜
        · num  带正负号（`-5箱`）→ 符号有语义，抽掉可能把「要减 5」变成「要加 5」⇒ 不猜
        · int 「必须为整数」    → 12.5 改 12 还是 13？两解 ⇒ 不猜
        · neg 「不能为负数」    → 改 0 / 取绝对值 / 本意是退货（该走退单）？⇒ 不猜
        · name「商品名称必填」  → 选哪个商品是业务决定 ⇒ 不猜
        · dup 「条码重复」      → 档案跨行关系（v196 多规格共码）⇒ 不猜
        · enum「取值不在候选中」→ 多个候选 ⇒ 不猜
      净效果：**只把原值里本就有的信息取出来，绝不凭空造值、绝不清空**。

   为什么敢自动改数值：① 每处改动都在确认弹窗里**逐条列给用户看**（原值 → 新值 → 依据），
   点是用户点的；② 整批只入**一条**撤销记录（一次 Ctrl+Z 整批还原）；③ 全程不静默。 */
function cellNumericMeta(ci) {
  if (ci < visibleCols.value.length) {
    const col = visibleCols.value[ci]
    if (!col || col.edit !== 'num') return null      // 非数字列（名称/条码等）本就不该有数字错
    return { isInt: col.num === 'int' }
  }
  const ui = ci - visibleCols.value.length
  if (ui >= unitCount()) return null
  return { isInt: true }                             // 客户数量列 = 非负整数（同 cellErrMsg）
}
function fixCandidate(ri, ci, msg) {
  const meta = cellNumericMeta(ci)
  if (!meta) return null
  const raw = String(readCellVal(ri, ci))
  const kind = errKindOf(msg).k
  let cand, how
  if (kind === 'over') {
    cand = String(qtyMax.value)
    how = '超出上限，按上限 ' + qtyMax.value + ' 计'
  } else if (kind === 'num') {
    /* 🔴 归一**必须排在符号检查之前**（v219 判据，由本护栏的 B17 用例抓出）：
       `HALF_MAP` 会把 U+2212 数学减号「−」折成 ASCII '-'（从公式或某些输入法复制的
       「负号」常是它）。若先拿**原串**判符号，`−5箱` 会绕过守卫、被抽出 5 ——
       把用户的「减 5」静默改成「加 5」，方向反了，而屏幕上没有任何异常。
       「先查后归一」这个写法在别的字符上是同一类漏洞，别改回原序。 */
    const s = toHalfNum(raw)
    if (/^[+-]/.test(s.trim())) return null
    const ms = s.match(/[0-9]+(?:\.[0-9]+)?/g) || []
    if (ms.length !== 1) return null
    cand = ms[0]
    how = '从「' + raw + '」中取出数字 ' + cand
  } else return null
  /* 自我验证（照着 cellErrMsg 的判据重来一遍）：候选值不合法就**不修** ——
     否则会出现「点了修复、格子还是红的」这种假修复，比不修更糟。 */
  const n = Number(cand)
  if (!Number.isFinite(n) || n < 0) return null
  if (meta.isInt && !Number.isInteger(n)) return null
  if (n > qtyMax.value) return null
  if (raw === cand) return null
  return { v: cand, how }
}
const fixables = computed(() => {
  const out = []
  const seen = new Set()
  const nc = visibleCols.value.length + unitCount()
  for (const it of errList.value) {
    if (it.ci < 0 || it.ci >= nc) continue
    const key = it.ri + '_' + it.ci
    if (seen.has(key)) continue
    /* 🔴 复核这道闸门**不能省**：errList 有两个来源 —— 本地 `validateAll()`（ri/ci 精确）
       与后端 400 回执 `errFromViolations()`（ri/ci 是**推算**的：列名对不上时会退到
       「该行第一个可编辑格」）。拿推算坐标去写数值 = 改错格。
       因此动手前用当前表格状态重算这一格，必须**与清单里那条同类**才认。 */
    const now = cellIssue(it.ri, it.ci)
    if (!now || errKindOf(now).k !== it.kind) continue
    const f = fixCandidate(it.ri, it.ci, now)
    if (!f) continue
    seen.add(key)
    out.push({
      ri: it.ri, ci: it.ci, row: it.row, col: it.col, name: it.name,
      kind: it.kind, kindLabel: it.kindLabel,
      oldRaw: readCellVal(it.ri, it.ci), old: String(readCellVal(it.ri, it.ci)),
      neu: f.v, how: f.how,
    })
  }
  return out
})
/* v791：负数已有专属的一键清 0 通道 ⇒ 这里要把它扣掉，否则同一批负数既显示「可一键」
   又显示「需手工判断」，两个数字加起来超过总数，用户会当成清单算错。
   ⚠️ 两组互斥（fixables 只收 over/num，negFixables 只收 neg），相减不会重复扣。 */
const manualErrs = computed(() => errList.value.length - fixables.value.length - negFixables.value.length)
/* 🔴 v791：负数「设为 0」的**显式**修复。
   为什么不并进上面的 `fixables`：那一组的判据是「官方文案自己给出了唯一目标值」（超上限→
   上限值、`12箱`→12），而负数**没有唯一答案** —— 可能真是退货/冲减，该走退单。把它混进去
   等于替用户决定业务语义，这与 v219 立的规矩冲突。
   但另一种真实情形必须兜住：用户从 Excel 粘了一列，源里带了几格负号残渣（或旧草稿留的负值），
   他明确知道「这些不是退货」，却要一格一格手改成 0 —— 7 处就得点 7 次。
   所以给一个**独立按钮**：只列负数、逐条显示「原值 → 0」、整批一次 Ctrl+Z 可撤销，
   改不改由用户按下确认。既不做静默猜测，也不让人干手工活。
   ⚠️ 复核闸门与 fixables 一致（用当前表格状态重算，必须仍是负数才动手）—— errList 里可能有
      上一次校验的残留坐标，拿过期坐标写数值会改错格。 */
const negFixables = computed(() => {
  const out = []
  const nc = visibleCols.value.length + unitCount()
  const seen = new Set()
  for (const it of errList.value) {
    if (it.kind !== 'neg') continue
    if (it.ci < 0 || it.ci >= nc) continue
    const key = it.ri + '_' + it.ci
    if (seen.has(key)) continue
    const now = cellIssue(it.ri, it.ci)
    if (!now || errKindOf(now).k !== 'neg') continue
    seen.add(key)
    const oldRaw = readCellVal(it.ri, it.ci)
    out.push({
      ri: it.ri, ci: it.ci, row: it.row, col: it.col, name: it.name,
      oldRaw, old: String(oldRaw), neu: '0', how: '负数按 0 计（本格不留负值）',
    })
  }
  return out
})
const negPreviewOpen = ref(false)
function openNegFixPreview() {
  if (!negFixables.value.length) { toast('当前没有负数需要处理', 'ok'); return }
  negPreviewOpen.value = true
}
const fixPreviewOpen = ref(false)
function openFixPreview() {
  if (!fixables.value.length) { toast('这类错误需要你手工判断，没有可自动修复的项', 'warn'); return }
  fixPreviewOpen.value = true
}
function applyFixes() {
  fixPreviewOpen.value = false
  applyFixList(fixables.value)
}
/* v791：负数清 0 走**同一段**写入/撤销/回写逻辑（见 applyFixList），只换名单来源。
   两份实现必然漂移 —— 本项目已多次吃过「第二份拷贝」的亏（存档、载荷、撤销各一次）。 */
function applyNegFixes() {
  negPreviewOpen.value = false
  applyFixList(negFixables.value)
}
function applyFixList(list) {
  if (!list.length) return
  /* 先抓 old 再写：pushBatchSnap 存的是 old→new 补丁，写之前 old 必须已经在手。
     ⚠️ `?? ''` 这道兜底不能省：readCellVal 对「从未填过」的格返回 undefined，
        undo 时 writeCellVal(r,c,undefined) 会被 parseNumInput 里的 String(undefined)
        变成字面量 "undefined" 写进格子里 —— 回退反而把数据搞脏。 */
  const cells = list.map(x => ({ r: x.ri, c: x.ci, old: x.oldRaw == null ? '' : x.oldRaw, new: x.neu }))
  for (const x of list) writeCellVal(x.ri, x.ci, x.neu)
  pushBatchSnap(cells)
  refreshDirty()
  const rest = validateAll()
  errList.value = rest
  /* 🔴 角标必须与清单在**同一次**回写：errCount 平时靠 1.5s 节流自更新（见 Q25），
     但「修完还剩几处」是用户正盯着看的结果 —— 只回写 errList 会让角标与面板
     在最长 1.5s 内自相矛盾（角标「1」/ 面板「没有了」）。v219 真机取证抓到的就是这个。 */
  errCount.value = rest.length
  errKind.value = ''
  toast(
    '已修复 ' + list.length + ' 处' + (rest.length ? '，还剩 ' + rest.length + ' 处需手工处理' : '，可以保存了'),
    rest.length ? 'warn' : 'ok'
  )
  if (rest.length) revealErrPanel()
}

/* ---- v219 打磨⑥：数量上限**可配** ----
   在此之前上限是「只读」的：前端按服务端下发的 qtyMax 判红框与文案，
   而租户**没有任何办法改它**（`set_rules` 全仓无 HTTP 调用方，见本轮新增的
   `PUT /api/forecast-submissions/validation-rules`）⇒ 出厂值 99999 用到底，
   遇到「一个正常的量被拦了」只能忍着。
   入口就放在**查错面板**里：这是「被上限拦下」这件事真正发生的地方，
   把「上限是多少、怎么改」放在用户当下正在看的这一屏，比埋进设置页有用。 */
/* 与后端 `_admin`（role ∈ admin/boss）**同判据**。
   ⚠️ 直接用**原始** role 比，不过 `normRole` —— 后端判的就是原始 role，
      两侧归一规则不同会造出「前端给了入口、后端回 403」这个最差组合。
      前端这里只是提前隐藏，**权威判定始终在后端**。 */
const canEditRules = computed(() => ['admin', 'boss'].includes(String(bizRole.value || '')))
const ruleEditOpen = ref(false)
const ruleQtyMax = ref('')
const ruleSaving = ref(false)
function openRuleEdit() {
  ruleQtyMax.value = String(qtyMax.value)
  ruleEditOpen.value = true
}
async function saveRuleEdit() {
  if (ruleSaving.value) return
  const raw = String(ruleQtyMax.value).trim()
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 999999999) {
    toast('数量上限要是 1 ~ 999999999 之间的整数', 'warn')
    return
  }
  ruleSaving.value = true
  try {
    const d = await forecastApproveApi.setValidationRules({ qty_max: n })
    const rr = (d && d.rules) || {}
    const got = Number(rr.qty_max)
    if (Number.isFinite(got) && got > 0) qtyMax.value = got   // 以服务端回执为准，不用本地输入值
    ruleEditOpen.value = false
    /* 放宽上限后可能有格子不再「超上限」、收紧后可能新出现一批 ⇒ 清单必须跟着重算，
       否则面板上留着上一次的结论（用户按它去修，修的是不存在的错）。 */
    const rest = validateAll()
    errList.value = rest
    errKind.value = ''
    toast('数量上限已改为 ' + qtyMax.value + (rest.length ? '，当前还有 ' + rest.length + ' 处待修正' : '，当前录入全部合规'), 'ok')
  } catch (e) {
    toast('保存失败：' + (e.message || ''), 'err')
  } finally {
    ruleSaving.value = false
  }
}

/* v213-B1：把 409 回执里的违规清单式冲突渲染成可行动的清单。
   （400 的 violations 走同一套「点一行跳到那一格」的清单 —— 见 errFromViolations。） */
function errFromViolations(vlist) {
  const list = []
  ;(vlist || []).forEach(v => {
    const ri = Math.max(0, (Number(v.row) || 1) - 1)
    const colName = String(v.col || '')
    /* col 定位：后端给的是**列名**（Web 端 = 客户名；小程序端无客户列维度故恒为「报单数量」）。
       在客户列里按名找；找不到再按主档列名找；都没有就只定位到行（清单仍可点，跳到该行）。 */
    let ci = -1
    if (colName && colName !== '报单数量') {
      const ui = cross.value.units.findIndex(u => String(u.name) === colName)
      if (ui >= 0) ci = visibleCols.value.length + ui
      else ci = visibleCols.value.findIndex(c => String(c.label || '') === colName)
    }
    /* 定位不到具体列时退到「该行第一个可编辑格」，**不留 -1** —— 清单每一行都要能点，
       否则用户点了没反应，比不给清单更糟（回到「400 只报一句数量」的老问题）。 */
    if (ci < 0) ci = unitCount() ? visibleCols.value.length : 0
    const kd = errKindOf(v.msg || '')
    list.push({
      ri, ci, row: Number(v.row) || 0, col: colName,
      name: (cross.value.rows[ri] && cross.value.rows[ri].name) || '',
      msg: String(v.msg || '录入不合法'),
      kind: String(v.kind || kd.k), kindLabel: String(v.label || kd.label) || '录入不合法',
    })
  })
  return list
}

async function saveEdits(opts = {}) {
  /* v787：用户拍板「按下按钮即消失」—— 保存动作**一发起**就收起主色框，
     不依赖保存成功；校验失败 / 409 / 网络失败也照收，这是用户明确要的表现。
     （v790 删掉结果面板后，这里收的就只剩主色框。）
     ⚠️ 必须是函数体第一行：所有提前 return 的守卫路径同样会清，避免「按了保存却还亮着」。
     ⚠️ 只动展示状态，opts / 载荷 / 校验 / 乐观锁 / 留痕一行不改。
     ⚠️ 放在唯一提交入口而非模板 @click：四条保存路径（两个按钮、Ctrl+S、批量上架隐式保存、
        并发冲突「用我这份覆盖」）都走这里，另写一份必然漂移。 */
  clearPasteLand()
  /* opts.force：用户在并发冲突对话框上明确选了「用我这份覆盖」⇒ 只给 save-matrix 多带一个
     force=true（后端跳过冲突判定）。
     ⚠️ 复用**同一个函数**而不是在对话框里另写一份提交逻辑：两份载荷字段清单必然漂移
        （本项目已多次吃过「第二份拷贝」的亏）。force 路径下**跳过商品档案那一步** ——
        第一次尝试时已经写过了，重跑只是白白多一次写锁和一条修改日志。 */
  const force = !!opts.force
  const p = cross.value.period
  if (!p) return
  /* v244 期次归属硬守卫（与后端 `save_matrix` 新增的 v244 闸**同源判据**）：
     没有进行中的期次时保存，会产出 `period_id=0` 的孤儿行 —— 看板会把它补成「合成行」
     （`id<0`），而四个行级按钮的判据都是 `Number(row.id)>0` ⇒ 那批数据**既改不了也关不掉**，
     只能人工清库（2026-08-22 那 20 条 / 12,709 件就是这么来的）。
     放在**唯一的提交入口**上，与按钮 disabled 构成两层：按钮态只是提示，挡不住直接调用
     与将来新增的第三个入口。`!p.id` 兜住「拿到的是合成期次（今日报单，id=0）」这一形态
     —— 那时 noOpenPeriod 未必为真（可能只是当前视图没指到真实期次），文案单独兜底。 */
  /* 🔴 v756：这道守卫原先写的是 `noOpenPeriod || !p.id` —— `noOpenPeriod` 会在
     「系统里当期没有 open 期次」时把**授权角色在历史期次上的保存**一起拦掉，
     与他能进编辑态（`periodLocked` 已豁免）自相矛盾。现在只对**非授权角色**拦 noOpenPeriod；
     `!p.id`（合成期次「今日报单」）对所有人一律拦 —— 那写下去就是 period_id=0 的孤儿行。 */
  if ((noOpenPeriod.value && !canEditClosedPeriod.value) || !Number(p.id || 0)) {
    toast(noOpenPeriod.value && !canEditClosedPeriod.value
      ? (saveBlockedReason.value || '当前没有进行中的期次，无法保存报单。')
      : '当前编辑的不是一个真实期次，无法保存：请先选择一个期次。', 'warn')
    return
  }
  /* v2026-09-23 截止硬锁 UX 层提前拦：后端 `save_matrix` 已用 `forecast_period_writable`
     统一判据（status!=='open' 或 order_end<today 均拒 409/400）。这里提前拦，避免改半天被拒白干。
     与后端同源：order_end 为空视为不设截止 ⇒ 不锁。
     🔴 v305：**授权角色直接跳过本道 UX 锁** —— 后端已对它传 `allow_closed=True`（会放行），
        若前端仍在这里 `return`，就会出现「后端其实能存、前端却拦下不提交」的假封锁
        （比真封锁更坏：用户看不出是谁拦的）。 */
  if (!canEditClosedPeriod.value) {
    const _oe = (p.order_end || '').trim()
    if (_oe && _oe < _todayStr()) {
      toast(`该期次报单已于 ${_oe} 截止，无法再保存。如需改动：请由主管/管理员在汇总表直接改单（保存后留痕）。`, 'warn')
      return
    }
  }
  /* v197（P1-2d）：提交前拦「一个客户列都没有」。
     `delCol` 已加「至少保留一列」守卫（P1-2c），这里是**第二道**，因为能把 units 变成空的路径不止那条：
     套用列方案（applyScheme 整体替换 colOrder/colVis）、本地草稿恢复、以及载入进来的期次本身
     就没有客户列。与其让后端收到 `customers: []` 后报一个说不清的错误（或静默写出一张
     「有商品、没有客户」的矩阵），不如在发请求之前就说人话。
     ⚠️ 放在 validateAll() **之前**：客户列是这张表的**位置**语义（数量按客户名存在 qtyByUnit 里），
        一个客户都没有时逐格校验也在校验一堆无意义的空列，先拦更省事也更好懂。 */
  if (!unitCount()) {
    toast('至少要有一个客户列才能保存：请先点工具行的「新增客户」加回一列', 'warn')
    return
  }
  // Q25：全量校验（单元格类型 + 名称必填 + 数量上限 + 条码重复），失败直接弹清单
  const list = validateAll()
  if (list.length) {
    errList.value = list
    errKind.value = ''
    errListOpen.value = true
    revealErrPanel()
    toast(`存在 ${list.length} 处需要修正，见表格下方清单`, 'err')
    return
  }
  /* Q17：商品主档与数量矩阵必须用「同一份过滤结果」。
     原实现商品侧 .filter(r => r.name || r.barcode)，矩阵侧用未过滤的全量 rows ——
     无名行的商品不建、数量却写进矩阵（或反之），产生孤儿数量 / 数据错位。 */
  // v189：改用 liveRows（活跃行唯一判据）—— 此处原本第二次手写 filter，与合计口径各写一份
  //   ⇒ 判据一改就只改一半（同「第二份拷贝 = 静默漂移」）。保存的行集与合计的行集必须是同一份。
  const kept = liveRows.value
  const usable = kept.filter(r => Number(r.product_id) > 0 || String(r.name || '').trim() || String(r.barcode || '').trim())
  const ignored = kept.length - usable.length
  if (ignored > 0) {
    const ok = await store.confirm(`有 ${ignored} 行缺少商品名称/条码，保存时将被忽略（其数量也不会写入）。\n\n继续保存其余 ${usable.length} 行？`)
    if (!ok) return
  }
  savingEdit.value = true
  let prodDone = false
  let prodMsg = ''
  try {
    // 1) 商品主档（网格直编 / 粘贴）—— 先落商品，再落数量矩阵
    /* v196（P0-2）：只提交**与基线不同**的行。
       此前是无脑 upsert 全部 usable（≈154 行），`fields` 字面量**无条件覆盖** ⇒ 纯写放大；
       更要命的是只要其中还有 1 行未注册品牌，就要白等一次写锁（v195 修的是那个自锁，
       本处修的是**规模**：规模不降，"阈值"只是变宽松）。
       ⚠️ 判定与载荷共用 prodPayloadOf **同一个**函数（见其注释：两份字段清单必然漂移）。
       ⚠️ 基线里没有该 pid / 行没有档案号 ⇒ **必发** —— 宁多勿漏。
       ⚠️ 数量矩阵的 payload 仍然走全量 `usable`：本期录入数量是整表语义，不能只发改动行。
       v213-B1：`force`（并发冲突下用户选「用我这份覆盖」）时**整段跳过** —— 商品档案在第一次
       尝试时已经写成功（那一步失败会直接抛错、根本走不到矩阵保存），重跑只会多占一次写锁。 */
    const base = prodBaseline.value
    /* ── v612（2026-10-19）：新增行先「认回档案」，再决定要不要发给 bulk-upsert ─────
       🔴 真实链路：用户补录商品时，商品名基本是从候选面板挑的，而 `nameSugPick` **只写 name**、
         不带档案号（useNameSuggest.js:74-82）。于是该行 `product_id` 仍是 0，
         保存时被当成"新商品"发给 `/api/products/bulk-upsert` —— 而它那边的字段是
         **无条件覆盖**（缺省写 0）⇒ 这个商品档案的 规格/单位/售价/进价/保质期 被整行清零，
         全程无提示。用户看到的是"我只加了个报单商品，怎么金额列没价了"。
       ✅ 这里在提交前按「条码 → 厂家编码 → 名称」把档案号认回来，并把**行里还空着**的字段补成档案值：
          行与档案一致 ⇒ 既不会被当脏行重发（不写放大），网格上也能立刻看到正确的规格/单位/价格。
       ⚠️ 只在「行里空着」时补（`_blank`），用户手填过的值一律不覆盖。
       ⚠️ 名称/条码不补：它们正是匹配依据，补了等于把用户的输入改掉。 */
    const _prodByBarcode = new Map()
    for (const o of masterNameOptions.value) {
      if (!o.id) continue
      const pid0 = Number(o.id) || 0
      if (!pid0) continue
      if (o.c && !_prodByBarcode.has(String(o.c))) _prodByBarcode.set(String(o.c), pid0)
    }
    /* v863：**再补一张「厂家编码」表**。生产库实测 `barcode` 是 13 位 EAN、`product_code`
       才是 8 位厂编码（50006974 这一族）；而下单表导出给用户的恰恰是厂编码，人也都管它叫"条码"。
       只按条码认 ⇒ 这批行认不回来，又被当新商品建一遍（重复建档）。 */
    const _prodByCode = new Map()
    for (const [k, rec] of prodIndex.value.byCode) if (rec && rec.pid && !_prodByCode.has(k)) _prodByCode.set(k, rec.pid)
    const _blank = (r, k) => {
      const v = r[k]
      if (k === 'unit') return !v || v === '件'      // blankRow 的默认单位是「件」⇒ 与"没填"同义
      if (typeof v === 'number' || ['sale_price', 'purchase_price', 'factory_price',
        'safety_stock', 'expiry_days', 'dist_price'].includes(k)) return !Number(v)
      return !String(v == null ? '' : v).trim()
    }
    /* ── v864（2026-11-13 真机）：认回档案后**照常参与脏行判定**，不再一律跳过 ────────
       🔴 用户报障原话：「我粘了 45 个品，规格/分销价/单价我都粘贴了，但保存后又回退了，
          是不是系统只认商品档案里的数据，保存时没有先更新商品档案，把档案原来的数据又回填了」
       —— 判断完全正确。v612 当时为了防「拿不到基线 ⇒ 当新商品发 ⇒ 后端无条件覆盖把档案清零」，
          干脆把认回的行**整行排除**在 bulk-upsert 之外。副作用是：用户在这一行粘的规格/分销价/
          单价（那是**改档案**的动作，不是本期数量）全被丢掉，刷新后从档案回读旧值 = 回退。
       ✅ 现在两条一起修：
          ① 基线换成**全量在售档案**（见 loadEdits），任何 pid 都拿得到原值 ⇒ 不会再清零；
          ② 认回的行补齐空字段后照常比基线 ⇒ 用户改过的字段真正写回档案。
       ⚠️ 补齐的键**必须覆盖 prodPayloadOf 输出的全部档案字段**（含 moq/lead_days）：
          漏一个，该字段在行里仍是 0/空，判脏后就会被后端「无条件覆盖」写成 0。 */
    const _adopted = new Map()          // pid → 行（仅用于提示与条码保护）
    const _barcodeFix = new Map()       // pid → 档案条码（认回行**不走**行里的条码覆盖档案）
    usable.forEach(r => {
      if (Number(r.product_id)) return
      const bc = String(r.barcode || '').trim()
      const pc = String(r.product_code || '').trim()
      let pid0 = (bc && (_prodByBarcode.get(bc) || _prodByCode.get(bc)))   // v863：条码列里放的可能就是厂编码
        || (pc && _prodByCode.get(pc))
        || 0
      /* v864：名称这一路改走 prodIndex 的完整规则（全等 → 归一化 → 数字边界前缀 → 剥前导编码）。
         原来只用 `_prodByName` 的**原始全等**，而厂家下单表的「简称」是档案名**截断**的
         （实测 `…100g*3` vs 档案 `…100g*3杯*12组`）⇒ 一条都认不回 ⇒ 45 行里 8 行被重复建档。 */
      if (!pid0) {
        const hit = resolveArchiveByName(String(r.name || '').trim())
        pid0 = (hit && hit.rec && Number(hit.rec.pid)) || 0
      }
      if (!pid0) return                                  // 真是新商品 ⇒ 照旧走 bulk-upsert 建档
      r.product_id = pid0
      _adopted.set(pid0, r)
      const b = base && base.get(pid0)
      if (!b) return
      /* 条码单独保护：行里粘的是厂家台账上的 EAN，常与档案差末位（实测 6941704426403 /
         6941704426410）。条码是扫码/发货的身份字段，改错代价比"认不出"大得多
         ⇒ 这一列**只提示、不回写档案**，要改请去商品档案页（那里有字段级留痕）。 */
      const rb = String(r.barcode || '').trim()
      /* v867：行上的条码已按**报单单位**取（组码/件码），与档案主条码（杯码）不同是**正常的**。
         只有「不属于该商品任何一档条码」的码才算用户换了码 ⇒ 才回写档案主条码保护。
         不改这条判据的后果：每期保存都误报「N 行条码与档案不一致」。 */
      const _own = rb ? lookupByCode(rb) : null
      const _isOwnCode = !!(_own && _own.rec && Number(_own.rec.pid) === pid0)
      if (rb && b.barcode && rb !== String(b.barcode) && !_isOwnCode) _barcodeFix.set(pid0, String(b.barcode))
      for (const k of ['spec', 'unit', 'sale_price', 'purchase_price', 'factory_price',
        'safety_stock', 'expiry_days', 'product_code', 'dist_price', 'brand',
        'arrival_lead_days', 'yonghui_code', 'order_days', 'moq', 'lead_days']) {
        if (!_blank(r, k)) continue
        if (b[k] === undefined || b[k] === '' || b[k] === null) continue
        if (typeof b[k] === 'number' && !b[k]) continue
        r[k] = b[k]
      }
    })
    /* v612：这里必须同时留下**行对象**与**载荷**两列 —— 行对象用于下面回填档案号。
       原实现 `.filter(...).map(prodPayloadOf)` 只剩载荷，回填时无法定位到是哪一行。 */
    const prodPairs = force ? [] : usable.filter(r => {
      const pid = Number(r.product_id) || 0
      if (!pid) return true                                   // 新增行：档案里还没有它
      const b = base && base.get(pid)
      if (!b) return true                                     // 基线没有 ⇒ 当新行发
      const now = prodPayloadOf(r)
      /* 认回行的条码差异**不算脏**（见上：条码不回写档案）。※ 其余字段一律照比。 */
      const keys = _adopted.get(pid) === r ? Object.keys(now).filter(k => k !== 'barcode') : Object.keys(now)
      return keys.some(k => String(now[k]) !== String(b[k]))
    })
    const prodRows = prodPairs.map(r => {
      const pl = prodPayloadOf(r)
      const pid = Number(r.product_id)
      const ab = _barcodeFix.get(pid)
      if (ab) pl.barcode = ab                                 // 认回行用档案条码落库，不让新 EAN 覆盖档案
      /* 🔴 v864：**截断名不回写档案**。厂家下单表的「简称」是档案名截断的产物
         （`…100g*3` vs 档案 `…100g*3杯*12组`），一旦原样写回去，档案里那个能看出包装规格的
         完整名就永久丢了 —— 而且用户下次在档案页会以为"名字本来就该这么短"。
         判据：档案名以行名开头 ⇒ 视为截断，保留档案完整名；**其它情况照写**
         （真是手改名字，就该生效）。 */
      const b = base && base.get(pid)
      if (b && b.name && pl.name && String(b.name) !== String(pl.name)
        && String(b.name).startsWith(String(pl.name))) pl.name = b.name
      return pl
    })
    if (prodRows.length) {
      /* v196（P0-3）：给这一步单独的**较长**超时（默认 20 秒，见 client.js:184）。
         P0-1 修好后这条正常根本用不到（实测 0.17 秒）；留着是防"某天又慢下来"时，
         用户至少不会在 20 秒被硬掐断却看到一个和超时无关的报错。
         ⚠️ 放宽超时**不解决写锁**，只是让失败来得晚一点、且文案说人话（见下方 catch）。 */
      const pr = await productsApi.bulkUpsert(prodRows, { timeout: 60000 })
      prodMsg = ` · 商品 ${pr.inserted} 新增 / ${pr.updated} 更新`
      /* ── v612（2026-10-19）：把档案号回填到行对象 ──────────────────────────────
         🔴 为什么必须有这一步：`/api/products/bulk-upsert` 此前只回 `inserted/updated`
            两个计数、**不回 id** ⇒ 新增行保存后 `product_id` 仍是 0。两层后果：
            ① 每次保存都把它当"新商品"重发一遍（写放大，且不断覆盖同一行档案）；
            ② 本期商品清单（`forecast_import_products`，小程序报单页的商品唯一来源）
               的唯一键是 (period_id, product_id) ⇒ 没有 id 就登不进清单，
               用户在小程序里**永远搜不到**刚补录的商品。
         ⚠️ 按**数组下标**对齐（`ids[i] ↔ prodRows[i] ↔ prodPairs[i]`），不按名称/条码回查：
            名称可改、条码可空，只有入参位置是确定的。
         ⚠️ 只在「原本没有 id」时回填 —— 已有 id 的行以后端回执为准反而是倒退风险。 */
      const _ids = Array.isArray(pr && pr.ids) ? pr.ids : []
      prodPairs.forEach((rw, i) => {
        const id = Number(_ids[i]) || 0
        if (rw && !Number(rw.product_id) && id > 0) rw.product_id = id
      })
      /* v197（P2-1）：品牌待审登记失败**不再让整个保存失败**（后端已逐个吞住并计数）。
         但「不失败」不等于「没事」—— 登记失败的那几个品牌不会进 `brand_pending`，
         也就进不了 `brands` 表，而品牌下拉候选正是从 `GET /api/brands` 读的
         ⇒ 用户下次报单会发现「我明明填过这个品牌，怎么选不出来」。
         商品本身这次是存住了（后端事务先提交、登记在提交之后），所以只提醒这一件事。
         ⚠️ 指向的必须是**真实存在**的改法（吃过亏）：品牌档案页有「+ 添加品牌」按钮
            → `POST /api/brands`（BrandArchive.vue:19/241），这条路能真正把品牌补进候选表。 */
      if (pr && pr.brands_failed) {
        toast(`${pr.brands_failed} 个品牌未能登记到待审清单（商品已保存）。可在「档案管理 → 品牌档案」点「+ 添加品牌」补上`, 'warn')
      }
      /* v1029（2026-12-17）：一码多品后，按条码认回可能命中多个商品。
         🔴 后端对这种行是**跳过**（不猜、不新建重复档），只把 `skipped` 计数回一个数字
            ⇒ 用户只会看到「少了几行」，不知道哪几行、为什么、该去哪修。
         这里把明细摆出来：点名条码 + 候选商品 + 该怎么办。 */
      const _amb = Array.isArray(pr && pr.ambiguous) ? pr.ambiguous : []
      if (_amb.length) {
        const _lines = _amb.slice(0, 3).map(a =>
          `「${a.name || a.barcode}」条码 ${a.barcode} 对应 ${(a.candidates || []).length} 个商品（${(a.candidates || []).map(c => c.name).join(' / ')}）`)
        toast(`有 ${_amb.length} 行因条码对应多个商品被跳过，未导入：${_lines.join('；')}${_amb.length > 3 ? '…' : ''}。请在「商品档案」核对这些商品，或给该行补上准确的商品名称后重试`, 'warn')
      }
      prodDone = true
    }
    /* v190（2026-09-18 口径变更）：手工录入的「单价(进价/箱)」**只在本期生效** ——
       不再反推写回商品档案的进价（那是当时的另一个选项，用户明确选了「只在本期」）。
       本期价随下面的 saveMatrix 载荷走 `rows[].case_price`，后端落进 `forecast_extra_qty`
       （唯一键含 产品×期次）⇒ 天然按期次隔离，也天然不碰商品档案。
       ⚠️ 不要把它塞进上面的 productsApi.bulkUpsert：那是**商品档案**写通道，
          塞进去就等于「本期单价」和「档案进价」两个不同生命周期的东西共用一张表。
       要改档案进价请去商品档案页（那里有字段级留痕）。 */
    // 2) 数量矩阵（保持原 save_matrix 语义：幂等覆盖本期『导入』数据）
    const payload = {
      start: p.order_start, end: p.order_end,
      // Q28（2026-09-15）：显式传期次号 —— 后端不再靠窗口猜期次
      // （窗口完全相同的两个期次，靠猜会落到 id 最大的那个，可能不是当前正在编辑的这一期）
      period_id: p.id || 0,
      customers: cross.value.units.map(u => u.name),
      /* v199：本次界面**删掉的**客户列名 → 后端落 `forecast_hidden_units`，`all_units` 名册
         随之不再下发它们（否则列在刷新后必然回来 —— 见 save_matrix docstring 的说明）。
         ⚠️ 传**名字数组**（后端按名 INSERT）；传错成数量后端只会静默少隐藏几列。
         ⚠️ 向后兼容：旧后端不认识这个字段会直接忽略，不会 400 —— 前后端各自可独立上线。 */
      hidden_customers: hiddenUnits(),
      rows: usable.map(r => ({
        product_id: r.product_id || 0, product_name: r.name || '', spec: r.spec || '',
        unit: r.unit || '件', price: r.sale_price || 0,
        /* v741：格子显示的是「跨渠道合计」（电脑录入 + 小程序等），而本接口只覆盖
           电脑端清理范围内的行（v819 起按 `source IN ('web','web_adjust')`，见 sourceScope.js）。
           若原样把合计发过去，刷新后合计 = 写入的导入值 + 小程序量 ⇒ 用户改的数被抵消/叠加回原值。
           这里只发 差额 = 合计 − 非导入；写回后合计 = 差额 + 非导入 = 用户填的值。
           🔴 **允许为负**（用户 2026-11-03 拍板「不设下限，主管有减单的权利」）：
              合计被压到低于门店自报量时，负差额由后端落成一条 `role='主管调整'` 明细
              （见 routers/forecast_submissions.py::save_matrix 的 v741 段），门店自报的原始
              行**分毫不动**，刷新后合计仍等于用户填的那个数。 */
        qty_by_unit: (() => {
          const q = r.qtyByUnit || {}
          const niRow = r.nonImportQtyByUnit || {}
          /* v1039：行上的非导入量丢了就用页面级快照兜底（见 nonImportSnap 注释）——
             否则差额退化成 合计本身，小程序量被并进 '导入' 行、屏幕数字累加翻倍。 */
          const niSnap = nonImportSnap.value[r.product_id] || {}
          const out = {}
          for (const k of Object.keys(q)) {
            const ni = niRow[k] !== undefined ? (Number(niRow[k]) || 0) : (Number(niSnap[k]) || 0)
            out[k] = (Number(q[k]) || 0) - ni
          }
          return out
        })(),
        /* v612：标记「这是用户手动新增的行（补录 / 粘贴）」——
           后端据此决定要不要把该商品登记进**本期商品清单**（小程序的商品来源）。
           ⚠️ 只标 `_new`（addRow / 粘贴导入时置位，保存成功后清除），
              不要改成"凡在表里就算新" —— 勾「显示全部商品」时整份在售档案都在表里。 */
        is_new: !!r._new,
        /* v861：插入位置锚点 —— 仅 is_new 行有意义，取插入时前一行已建档商品的 product_id；
           0 = 置顶。旧后端不认识该字段会忽略并维持末尾追加，前后端可独立上线。 */
        insert_after_pid: Number(r._insertAfterPid) || 0,
        /* v613/v615：「上架到本期清单」的显式旗标（工具栏「批量操作 → 批量上架」置位）。
           与 is_new 分开的原因：is_new 的语义是「这一行是用户新加的（补录/粘贴）」，
           而这里整个档案商品本来就在表里、只是没登记进本期清单 —— 两件事。
           后端 eligible 取「qty>0 ∪ is_new ∪ add_to_list」三支并集。 */
        add_to_list: !!r._listAdd,
        /* v614/v615：「从本期清单撤下」的显式旗标（工具栏「批量操作 → 批量撤下」置位）。
           ⚠️ 与「删行」是两件事，不要合并：删行 = 从 payload 里剔除 ⇒ 后端 rem 也会删清单，
              但整期报单重建会让该行数量一并消失；而这里**行照常留在 payload**，
              只是让后端把它从清单里摘掉 ⇒ 已报数量 / 加单 / 手工单价一个字不动。
           后端判据：`rem = 清单 − keep` ∪ `keep 里 list_del=True 的`（见 _sync_period_product_list）。 */
        list_del: !!r._listDel,
        /* v895：加减单列改成**小单位**录入后，这一格不能再直接传 `r.extraQty`。
           两个后果，任一个都会让"屏幕上有数、库里没有"：
             · 系统预填是**派生值**（从不写进 r.extraQty）⇒ 传 0，定稿/分摊全部落空；
             · 手工值在小单位与箱之间要换算 ⇒ 传小单位会差 pc 倍（−5 瓶变 −5 箱）。
           `extraSaveBox()` 是这条换算的**唯一出口**：有手工值原样（已是箱）、
           否则把当前显示值（含预填）÷ pc。见 calc.js 同名函数注释。 */
        extra_qty: extraSaveBox(r),
        /* v1038：加减单来源留痕（'auto' 系统预填 / 'manual' 主管手填）。
           没有它，系统只能靠「手工值与当前预填的差」猜 —— 主管把调整列贴到整箱后，
           旧预填会被误判成手填而卡死。见 calc.js::extraIsAuto 注释。 */
        extra_source: extraSaveSource(r),
        /* v190：本期手工单价（元/箱）→ 后端落 `forecast_extra_qty.case_price`。
           未录入传 null（**不传 0**：前端判据是「> 0 才算手工录入」，传 0 会让两边判据
           出现「0 vs null」的表述差，虽然结果一样、但读代码的人要重新推一遍）。
           清空后再保存 = 写回 NULL ⇒ 该行回到「按档案进价自动算」。
           🔴 v191b：**只能传 `r.casePrice`（用户真填过的那个）**，绝不把 `casePriceInherit`（沿用的价）
              传上去 —— 传上去等于把「没填」记成「填过」：本期会凭空多出一条价记录，
              且清空后再保存又被写回 ⇒ 用户永远清不掉（沿用值把它带回来）。 */
        case_price: Number(r.casePrice) > 0 ? Number(r.casePrice) : null,
      })),
      /* v213-B1 乐观锁：把「我打开这张矩阵时看到的版本」原样回传。后端与当前指纹比对，
         不一致 ⇒ 409 + conflict（期间有人保存过），本次保存**一个字节都不写**。
         ⚠️ 传空串 = 不判冲突（后端 fail-open 的同一约定）：进编辑态时若 summary 没给
            `matrix_rev`（比如后端还没升级），行为就与 v212 逐字相同 —— 前后端可各自独立上线。 */
      base_rev: matrixRev.value || '',
    }
    if (force) payload.force = true
    const r = await forecastApproveApi.saveMatrix(payload)
    if (!r.success) throw new Error(r.error || '保存失败')
    /* v213-B1：采纳**回执里的新指纹** —— 本次保存已经把库里的内容换成了屏幕上这一份，
       所以「我看到的版本」现在就是它。不采纳的话，用户接着改再保存会 409（自己和自己冲突）。 */
    if (r.matrix_rev) { matrixRev.value = r.matrix_rev; matrixAt.value = r.matrix_at || ''; matrixBy.value = '' }
    syncMoq()
    saveCloudNotes()
    // v166：明细里补上商品主档的增改数——「改单」同时会落商品档案，只报客户/明细数看不出这层。
    // 前缀「保存汇总表」由动作列承担，明细不再重复（面板按 时间·修改人·动作·明细 四段渲染）
    /* v208：改为 **await** —— 用户要求「每次修改都需记录并体现在修改日志中」。
       原实现是「发射后不管」，与随后的「退出编辑态」构成竞态：刚退出就点「修改日志」可能看不到这一条。
       ⚠️ 仍**不阻断保存**：recordAudit 内部自己 catch（失败只告警、不抛出）。
       ⚠️ 必须在 exitEdit() **之前**调 —— 先记痕，再离开编辑态。 */
    /* v741：主管减单条数 —— 必须当场回执。减单是「把合计压到低于门店自报量」的负差额，
       若静默执行，用户分不清「我改成功了」与「我手滑清空了一格」（清空 = 合计 0，也会产生减单）。
       只在**有减单**时说，日常保存不增加噪音。 */
    const _adj = Number(r.saved_adjusts) || 0
    const _adjAudit = _adj ? ` / 减单 ${_adj} 行` : ''
    await recordAudit('save_changes',
      `${r.saved_customers} 客户 / ${r.saved_items} 条明细${_adjAudit}${prodMsg}`
      + (r.closed_edit ? '（已关闭期次 · 授权改单）' : ''))
    /* 🔴 v305：授权改单必须**当场回执** —— 用户改的是「已关闭」的期次，要立刻看到"已留痕"，
       否则他无法确认系统真的记了账（本项目最怕那类「看起来做了、其实没做」）。
       用 `warn` 色而非 `ok` 色：这是**例外操作**，不该长得和日常保存一样。 */
    const _ceTip = r.closed_edit ? '　· 本期次已关闭，本次修改已按授权操作留痕' : ''
    /* v612：本期商品清单（小程序报单页的商品来源）同步结果必须回执 ——
       「加了商品、小程序里却没有」正是本次要修的病，不能修完还让它静默。
       只在**有增减**时说（日常保存绝大多数是 0/0，多一句就是噪音）。 */
    const _la = Number(r.list_added) || 0
    const _lr = Number(r.list_removed) || 0
    const _lTip = (_la || _lr) ? `　· 小程序商品清单：新增 ${_la} 个 / 移除 ${_lr} 个` : ''
    const _adjTip = _adj ? `　· 其中 ${_adj} 行按减单处理（低于门店自报量）` : ''
    /* v864：认回行里粘的条码与档案不一致时**必须回执** —— 用户会以为「我粘的条码怎么没生效」。
       实际是刻意不覆盖（条码是扫码/发货的身份字段，见上方 `_barcodeFix` 注释）。 */
    const _bcN = _barcodeFix.size
    const _bcTip = _bcN ? `　· ${_bcN} 行条码与档案不一致，已保留档案条码（要改条码请到「商品档案」页）` : ''
    toast(`已保存：${r.saved_customers} 个客户 · ${r.saved_items} 条商品明细${prodMsg}${_lTip}${_adjTip}${_ceTip}${_bcTip}`,
          r.closed_edit ? 'warn' : 'ok')
    /* 清单同步失败（后端已单独 catch，报单本身是存上的）⇒ **必须**单独说一句：
       否则用户以为小程序能看到新商品，明天销售报单时才发现搜不到。 */
    if (r.list_sync_error) {
      toast(`报单已保存，但本期商品清单没同步成功（小程序里可能看不到刚加的商品）：${r.list_sync_error}`, 'warn')
    }
    /* ── v277（需求 6 / 需求 7）：把本次保存算出的「加/减单按占比分配」结果当场回执给经理 ──
       ① `r.extra_alloc` 直接采纳进 `ptAlloc` —— 后端这个回执与 `GET /extra-alloc` 的 items
          是**同一处生成**的同一结构，所以不必再打一次接口；加单列的悬停立刻能看到结果。
       ② 单独一条 toast：分配是**经理看不见的副作用**（他只填了总量），
          「分了多少 / 涉及几个人 / 通知发了几条」必须回执 —— 否则他无法确认系统真的做了，
          而这件事的失败模式恰恰是「看起来做了、其实没做」（本项目最怕的那类）。
       ③ 没分满**必须点名**（占比合计不足 100% / 减单时有人报量不够被夹断）：
          后端只在日志里留了痕，用户端不说就等于静默。 */
    const _ea = (r && r.extra_alloc) || {}
    const _eaKeys = Object.keys(_ea)
    if (_eaKeys.length) {
      const _m = {}
      _eaKeys.forEach(k => { _m[Number(k)] = _ea[k] })
      ptAlloc.value = Object.assign({}, ptAlloc.value, _m)
      const _tot = _eaKeys.reduce((s, k) => s + (Number(_ea[k].total_delta) || 0), 0)
      const _ppl = new Set()
      _eaKeys.forEach(k => (_ea[k].rows || []).forEach(o => _ppl.add(o.employee_id)))
      const _short = _eaKeys.filter(k => !_ea[k].fully_applied).length
      /* v916：减单不再产生分摊（v915 口径）⇒ 回执只可能是「加」；
         `没分满` 的成因也少了一类（"减单时有人报量不够被夹断"已不存在）。 */
      toast(`已按目标占比分配加单：${_eaKeys.length} 个商品 · 合计加 `
            + `${fmt(Math.abs(_tot))} 箱 · 涉及 ${_ppl.size} 人`
            + (Number(r.notified) ? ` · 已发 ${r.notified} 条通知` : '')
            + (_short ? `　⚠️ ${_short} 个商品没分满（占比合计不足 100%，或有人的报单量不够承接），详情见「加减单(小单位)」列角标` : ''),
            _short ? 'warn' : 'ok')
    }
    /* v897：保存成功 ⇒ 服务端 `forecast_extra_alloc` 已是本次的真实结果（上面的回执
       `ptAlloc` 也已同步），本地"未保存回填"的优先权到此为止，交回服务端为准。
       ⚠️ 只在这条**成功**分支清：409/网络失败时服务端没写进去，清了就会被旧快照擦掉。 */
    allocPendingPids.clear()
    clearDraft(true)          // Q11：静默清除草稿，不再弹「已放弃草稿」
    /* v201：记下保存时刻，并把状态条置回「干净」—— 这是让用户**看见**「已经存进去了」的唯一信号。
       ⚠️ `hour12:false` 显式给定：中文 locale 默认可能带「上午/下午」，与 24 小时制混排很啰嗦。 */
    lastSavedAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
    dirtySinceSave.value = false
    // v161：自定义列的值写回服务端。**必须 await** —— 失败要能被上面的 try/catch 捕获并提示，
    // 自定义列没落库属于"静默丢数据"，不能吞。
    await collectCustVals()
    usable.forEach(rw => { delete rw._new })   // Q9：保存后清除「新增行」标识
    usable.forEach(rw => { delete rw._insertAfterPid })  // v861：插入锚点已落库，清掉避免脏标记进草稿
    /* v613：清单标记同理清掉 —— 本次已随 saveMatrix 落进清单，留着会让「批量上架」
       的候选数少算（同一批商品点第二次时按钮数不对），且草稿里也会带着过期标记。 */
    usable.forEach(rw => { delete rw._listAdd })
    /* v614：撤下标记同理 —— 本次已随 saveMatrix 从清单摘掉，留着会让「批量撤下」的候选数
       反复虚高（同一批商品点第二次仍显示 N 个），草稿里也会带着过期标记。 */
    usable.forEach(rw => { delete rw._listDel })
    /* v615：勾选状态也清掉 —— 本次动作已经落地，继续勾着会让工具栏「批量操作」挂着
       一批「什么都不能做」的选中行（候选全被排除），用户会以为按钮坏了。 */
    usable.forEach(rw => { delete rw._sel })
    saveFailed.value = null
    /* Q5：不再清空撤销栈；改为记录「上次保存基线」，保存后仍可 Ctrl+Z / 一键回退。
       ⚠️ 位置**必须**在退出编辑态之前 —— `leaveEdit()` 会调 `loadCross()` 把
          `cross.value` 重建为**只读态**对象（字段集与编辑态不同：没有 `_new` /
          `casePrice` 这类编辑态专有字段），之后再 clone 会得到一个残缺基线，
          「回退」就退歪了。 */
    lastSavedSnap.value = clone(cross.value)
    /* v208（2026-09-19 用户拍板）：保存成功 ⇒ **退出编辑态**，回到带「改单」按钮的只读态
       （原实现是 `await loadEditGrid()` 保持编辑态，用户点保存后页面「长得一模一样」）。
       用户原话见 exitEditAfterSave() 的说明。
       ⚠️ 保存**失败**不走这里 —— catch 分支停在编辑态、数据不丢（另有红色横幅）。
       副作用（已核对）：粘贴/新增的商品行不会消失 —— 它们已随本次 saveMatrix 落库，
       只读态 loadCross() 会从服务端把它们读回来。 */
    /* v752：删列落库「回读校验」护栏 —— 防「以为删了其实没删」的静默失败。
       根因（2026-11-04 真机）：用户删列+保存后列又回来，逐层核查后端写入逻辑正确、
       守卫也能过，唯一解释是那次保存没把 hidden_customers 真正落库（最常见是保存瞬间
       撞乐观锁 409 被整单拦掉，或操作路径未真正提交）。此处保存成功后**重新拉一次
       服务端列名册**，对比本次待删集合：若仍有名字残留 ⇒ 明确提示（而不是让用户以为删好了）。
       ⚠️ 不阻断退出：校验失败（网络等）只吞掉，照常 exitEditAfterSave。 */
    try {
      const _pendingHidden = (hiddenUnits() || []).filter(Boolean)
      if (_pendingHidden.length) {
        const _chk = await forecastApproveApi.summary('', p.order_start || '', p.order_end || '', p.id || 0)
        const _still = _pendingHidden.filter(n => ((_chk && _chk.all_units) || []).includes(n))
        if (_still.length) {
          toast(`⚠️ 以下客户列未能隐藏（可能保存时遇并发冲突未真正落库）：${_still.join('、')}。请重新进入「改单」删除并保存。`, 'warn')
        }
      }
    } catch (_e) { /* 校验不影响主流程 */ }
    /* ── v811：把「本次保存后的客户列顺序」确认为偏好 ────────────────────────────
       为什么必须在这里、且必须在 `exitEditAfterSave()` **之前**：
         · 改名 / 删列 / 新增客户都是改单态的**待保存**动作，保存成功才是用户确认的那一刻；
         · `custOrder` 是**列名快照**，改名后不同步 ⇒ 退出编辑态时 `loadCross()` 按偏好重排
           找不到新名 ⇒ 该列跳到**最末位**（报障原话：「改了报单人，列顺序就变了」）；
         · 放到 `exitEditAfterSave()` 之后再写就晚了 —— 那时 `loadCross()` 已经排完，
           要等下一次刷新才生效，用户当场仍会看到列跳。
       ⚠️ 只在偏好**非空**时写：从没拖过列的租户（偏好为空＝不参与排序）不该因为一次普通保存
          就凭空被冻结成一份偏好 —— 那会让以后新增的客户一律掉末尾，与原行为不同。
       ⚠️ 全量写「保存后的实际列序」，与拖列结束 `_custUp` 完全同一语义：
          偏好 = 用户确认过的列序，只保留这一种表达方式，不另立第二份。 */
    if (custOrder.value.length) {
      const _nextCust = (cross.value.units || []).map(u => u.name)
      if (_nextCust.length && JSON.stringify(_nextCust) !== JSON.stringify(custOrder.value)) {
        custOrder.value = _nextCust
        _persistCols()
        colPrefs.flush()
      }
    }
    exitEditAfterSave()
  } catch (e) {
    // Q26：按错误类型分流，并明确告知「商品已落库、数量未保存」的部分成功状态
    const msg = String((e && e.message) || '')
    const nm = String((e && e.name) || '')
    const pay = (e && e.payload) || null
    /* ---- v213-B1：409 并发冲突 —— 单独一条分支，先于所有按文案分类的兜底 ----
       用**状态码**判（client.js 已把 payload 与 status 挂到 Error 上），不猜中文文案。
       这里要做的不是 toast 一句「保存失败」，而是把三件事摆到用户面前：
         · 发生了什么（谁、什么时候改过本期）；
         · 我的改动怎么了（**没保存**，不是系统坏了）；
         · 两个出口（重新载入看对方的 / 坚持用我这份覆盖）由对话框按钮承接。
       ⇒ 弹对话框，不进红色横幅那条道（横幅说的是「失败」，这里语义是「冲突」）。 */
    if (e && e.status === 409 && pay && pay.conflict) {
      conflictInfo.value = pay.conflict
      saveFailed.value = null
      return
    }
    /* ---- v213：400 违规清单 —— 后端与前端同一条判据，把清单原样搬进「查错」面板 ----
       正常情况下 `validateAll()` 已经在保存前拦住了（同一份判据、同一句话）；
       走到这里说明前端预检漏了一格（例如后端租户上限刚被调小、或某列判据前端未覆盖）。
       把服务端给的 `{row, col, kind, msg}` 直接渲染成可点清单，比只说一句「校验未通过」强得多。 */
    if (pay && Array.isArray(pay.violations) && pay.violations.length) {
      errList.value = errFromViolations(pay.violations)
      errKind.value = ''
      errListOpen.value = true
      revealErrPanel()
      saveFailed.value = { kind: '数据校验未通过', msg, prodDone, at: new Date().toLocaleTimeString('zh-CN') }
      toast(`服务端拦下 ${pay.violations.length} 处录入不合法，见表格下方清单（点一行跳到那一格）`, 'err')
      return
    }
    /* v196（P0-3）：**超时优先判定，且按结构化字段判、不靠猜文案**。
       原先只看 message 文本 —— 而 AbortController 到点 abort 抛出的 DOMException，其 message
       是英文（"signal is aborted without reason" / "The user aborted a request."），
       既不含「超时」也不含 timeout/network/fetch ⇒ 一律落到兜底「网络或服务器异常」，
       用户看不出该等一会还是该重试（v194b 真机实测即此形态）。
       client.js 现已把 abort 统一转成 `name='TimeoutError' / timeout=true`，
       这里加一条**最高优先级**分支接住它。 */
    let kind = '网络或服务器异常'
    if (e && (e.timeout || nm === 'TimeoutError' || nm === 'AbortError')) kind = '保存超时'
    else if (/403|权限|forbidden|未授权|无权限/i.test(msg)) kind = '无权限'
    else if (/超时|timeout|network|fetch/i.test(msg)) kind = '网络超时'
    else if (/不合法|校验|invalid/i.test(msg)) kind = '数据校验未通过'
    saveFailed.value = { kind, msg, prodDone, at: new Date().toLocaleTimeString('zh-CN') }
    /* 文案必须**可行动**：告诉用户下一步能做什么，而不是替他猜一个原因。
       ⚠️ 这里是 toast 单行，别写成小作文。 */
    const hint = kind === '保存超时' ? '，请稍后重试；若反复出现请联系我们' : ''
    toast(`保存失败（${kind}）` + (prodDone ? '：商品资料已保存，数量未保存' : '') + hint + (msg ? ` · ${msg}` : ''), 'err')
  } finally {
    savingEdit.value = false
  }
}

/* ---- v213-B1：并发冲突对话框的两个出口 ----
   为什么必须给两个出口、而不是替用户自动选一个：
     · 自动「覆盖」= 把别人的改动**静默抹掉**（改单是几个人协作的活，很可能对方刚录完）；
     · 自动「放弃我的」= 把用户这几分钟的录入无声丢掉。
   两条都不可接受，所以停下来问一次。默认焦点在「重新载入」（更安全的那个）。 */
async function conflictReload() {
  conflictInfo.value = null
  toast('已载入最新数据（你未保存的改动已放弃）', 'warn')
  await loadEditGrid()
}
async function conflictOverride() {
  const info = conflictInfo.value
  conflictInfo.value = null
  if (info) {
    /* 覆盖前记一笔痕：这是一次**有意识的**覆盖 —— 事后有人问「我的数怎么没了」时，
       修改日志里要能看出是「谁在什么时候选择了覆盖」，而不是一条普通的保存记录。 */
    try {
      await recordAudit('conflict_override',
        `覆盖并发改动（对方：${info.by || '其他人'} ${info.at || ''}）`)
    } catch (e) { /* 记痕失败不阻断保存 */ }
  }
  await saveEdits({ force: true })
}

/* Q23：粘贴「商品 × 客户」交叉表。
   原实现 onPaste 只映射商品主档列（名称/条码/规格…），从 Excel 复制的交叉表
   （首列商品名 + 后续各客户数量）粘进来只会建商品主档，数量整块不写入客户列。
   本函数先尝试按「列名 = 客户列」建立映射，命中则按行匹配商品名后写入数量；
   未命中返回 false，由 onPaste 回退到主档粘贴逻辑。 */
function tryPasteCross(block) {
  /* v783（P0·C-2 反转 v379）：与区块粘贴共用 `pasteCellEmpty`，语义统一为**空白也覆盖清空**
     （qty 列置 0、文本列置空），不再「原值保留」。
     🔴 v379 当年担心「源表空白静默清零」，但本表空白语义就是「这一期不报」，改单清空即此意；
        现改为在提示里明确报出「清空了几格」，报出来就不算静默事故。
     🔴 曾设计「Alt 覆盖空值」出口，已确认 `ClipboardEvent.altKey` 在真实 paste 事件上恒为 undefined
        （假旋钮），故不依赖修饰键。 */
  if (!block.length || block[0].length < 2) return false
  const head = block[0]
  const nameIdx = head.findIndex(h => /名称|品名|货品|商品/.test(String(h == null ? '' : h).trim()))
  if (nameIdx < 0) return false
  const map = []
  head.forEach((h, bi) => {
    if (bi === nameIdx) return
    const key = String(h == null ? '' : h).trim()
    if (!key) return
    const ui = cross.value.units.findIndex(u => u.name === key)
    if (ui >= 0) map.push({ bi, c: visibleCols.value.length + ui })
  })
  if (!map.length) return false
  const dataRows = block.slice(1)
  if (!dataRows.length) return false
  snapshot()
  let added = 0, updated = 0, bad = 0, cleared = 0, blankRows = 0, negN = 0
  /* v756：落点包围盒。这条路径按「商品名匹配行、列名匹配客户列」写 ⇒ 落点**不是**一个从剪贴板
     左上角起算的矩形（客户列可能不连续、商品行也可能散落）。取所有实际写入格的包围盒：
     视觉上就是"这批数据落进了这一片"，语义正确，也比逐个格闪烁更容易一眼看清范围。 */
  let _minR = -1, _maxR = -1, _minC = -1, _maxC = -1
  const _touched = new Set()   // v784：粘贴触及的行，用于粘贴后放松品牌筛选
  const _hit = (r, c) => {
    if (_minR < 0 || r < _minR) _minR = r
    if (r > _maxR) _maxR = r
    if (_minC < 0 || c < _minC) _minC = c
    if (c > _maxC) _maxC = c
  }
  dataRows.forEach(cells => {
    const nm = String(cells[nameIdx] == null ? '' : cells[nameIdx]).trim()
    if (!nm) {
      /* v785：空白行**明确报数，不再静默丢弃**。
         ⚠️ 这条路径按「商品名」匹配（内容寻址），源表行序未必等于系统表行序；
            空白行没有商品名 ⇒ 无法确定它对应系统里哪一行，按位置盲清会误伤别的商品
            （比原 bug 更严重）。因此这里只如实回执，不做猜测式写入。
            🔴 需要「严格 N 行按位置全覆盖」时请点选落点格走区块粘贴（pasteRegion，v785 已实现）。 */
      blankRows++
      return
    }
    let ri = cross.value.rows.findIndex(r => String(r.name || '').trim() === nm)
    const isNew = ri < 0
    if (isNew) {
      cross.value.rows.push({ ...blankRow(), name: nm, _new: true })
      ri = cross.value.rows.length - 1
      added++
    } else updated++
    _touched.add(ri)
    map.forEach(({ bi, c }) => {
      /* v783（反转 v379）：客户列空格也覆盖清空（qty→0、文本→空），不再原值保留。
         新商品行默认已是 0，跳过不计入「清空」。0 走 writeCellVal 写 0，覆盖旧值。 */
      const v = cells[bi]
      if (pasteCellEmpty(v)) { if (!isNew) { writeCellVal(ri, c, ''); cleared++ } return }
      writeCellVal(ri, c, v)
      if (cellInvalid(ri, c)) {
        bad++
        if (errKindOf(cellIssue(ri, c)).k === 'neg') negN++   // v791：同 pasteRegion
      }
      _hit(ri, c)
    })
  })
  /* v784：粘贴触及的行若被品牌筛选藏住，自动取消筛选（数据其实已落库，这里只是让人"看得见"）。 */
  const _relaxed = relaxBrandFilterForPaste([..._touched])
  toast(`已按客户列粘贴：新增 ${added} 个商品 · 更新 ${updated} 个商品`
    + (_minR >= 0 ? ` → 落点「${pasteRowName(_minR)}」~「${pasteRowName(_maxR)}」第 ${_minC - visibleCols.value.length + 1}~${_maxC - visibleCols.value.length + 1} 个客户（已用主色框标出）` : '')
    + (blankRows ? ` · ${blankRows} 行空白无商品名（未定位，需按位置粘贴请点选落点格）` : '')
    + (cleared ? ` · 清空 ${cleared} 个空白格` : '')
    + (bad ? ` · ${bad} 格不合法（已标红）` : '')
    + (negN ? ` · 其中 ${negN} 格是负数（源表里那一格带负号/破折号）` : '')
    + (_relaxed ? '；已自动取消品牌筛选以便查看全部' : '')
    + '（改完点「保存」）', bad || blankRows || cleared ? 'warn' : 'ok')
  /* v756：与区块粘贴同款三件套（扩渲染 → 标落点 → 滚到眼前），顺序理由见 pasteRegion 注释。 */
  if (_minR >= 0) {
    ensureRowsRendered(_maxR)
    markPasteLand(_minR, _minC, _maxR, _maxC)
    scrollRowIntoView(_minR)
  }
  return true
}

/* v781：判断剪贴板是否为「纯数字列」（无任何可识别表头、所有非空行都是数字）。
   用于拦截"未选中单元格就粘报单数量"的静默错误 —— 否则这串数字会被主档粘贴当成
   新增商品名，唐成列数量反而落空，还偷生一堆叫数字的商品行。带表头的商品主档表格
   （首行含名称/条码/规格等）一律放行，交由下面的主档粘贴处理。 */
const PASTE_HEADER_WORDS = ['名称', '商品名称', '品名', '货品', '商品', '条码', '条形码',
  '厂家编码', '产品编码', '货号', '规格', '单位', '售价', '单价', '销售价', '分销价',
  '进价', '厂价', '出厂价', '工厂价', '成本价', '采购价',   '安全库存', '库存下限', '保质期', '保质期天数'];
function pasteIsPureNumbers(lines) {
  if (!lines || !lines.length) return false
  const first = String(lines[0] || '').split('\t').map(s => s.trim())
  if (first.some(h => PASTE_HEADER_WORDS.includes(h))) return false  // 有表头 ⇒ 商品主档，放行
  const numRe = /^[+-]?(\d+\.?\d*|\.\d+)$/
  return lines.every(l => {
    const v = String(l || '').trim()
    if (!v) return true
    const s = v.normalize('NFKC').replace(/,/g, '').trim()
    return numRe.test(s)
  })
}

function onPaste(e) {
  const cd = e.clipboardData || window.clipboardData
  const text = cd ? cd.getData('text') : ''
  if (!text) return
  /* v379（P0·C-2）：两条粘贴路径（区块 / 交叉表）**只有一种空格语义：跳过**（防误清原值）。
     不再传递任何「策略」参数 —— 曾经按 `e.altKey` 分流，实测 paste 事件上读不到修饰键（假旋钮），已撤。 */
  // 编辑态且已选中单元格 → 区块单元格粘贴（还原 Excel 选区黏贴体验）
  if (editMode.value && selected.value.r >= 0) {
    e.preventDefault()
    pasteRegion(text)
    return
  }
  e.preventDefault()
  // B3 修复 (2026-07-24)：只读视图不允许粘贴新增商品行——原实现会静默 push 进
  // cross.rows 但保存按钮不可见、loadCross 重载即丢失，用户以为粘贴失败。
  if (!editMode.value) {
    toast('当前为只读视图，请先点「改单」再粘贴数据', 'warn')
    return
  }
  /* v785：**不再过滤中间的空白行**。原 `.filter(l => l.trim().length)` 会把源数据里的空白行整段删掉，
     N 行压成 M 行且后续行全部上移错位 —— 本次「99 行只进 76 行、第 98 个商品 0 没覆盖旧值 12」
     的直接元凶。
     2026-12-15 修正（from Excel 复制多一行）：与 parseTSV 同款只剥**末尾恰好一个**行结束符伪影
        空串（Excel 每行含末行都以 \r\n 结尾，split 后必多一个 ''）。真有空白末行时是 '\n\n'，
        剥一个后仍留一个 '' 代表真实末行，不会回到 v785 修的「少行」bug。绝不 while 循环剥。 */
  const lines = stripClipboardTrailingNewline(text.replace(/\r/g, '').split('\n'))
  if (!lines.length) return
  // Q23：先尝试按「商品 × 客户」交叉表粘贴，命中则直接返回
  if (tryPasteCross(lines.map(l => l.split('\t').map(s => s.trim())))) return
  /* v781：未选中单元格 + 纯数字列（无表头、每行都是数字）⇒ 不能走下面的「主档粘贴」——
     否则这串数字会被当成"新增商品名"塞进表格（唐成列数量反而落空，还偷生一堆叫数字的商品行）。
     正确做法是提示用户先点选要填的客户列单元格（如唐成那一列）再 Ctrl+V。
     ⚠️ 只在 `selected.r < 0` 时拦：已选中单元格的路径（首个分支）走的是 pasteRegion，
        那是真正的"列对列批量填充"，绝不能误伤。 */
  if (selected.value.r < 0 && pasteIsPureNumbers(lines)) {
    toast('请先点选要粘贴的客户列单元格（如唐成那一列），再按 Ctrl+V 粘贴整列；若要新增商品，请保证每行含商品名称', 'warn')
    return
  }
  const HEADER_KEYS = {
    '名称': 'name', '商品名称': 'name', '货品': 'name', '品名': 'name', '条码': 'barcode', '条形码': 'barcode',
    /* 🔴 v860 修正：`永辉代码 / 永辉编码` 原本被映射到 `product_code`（厂家编码）—— 那是**错的**。
       v670 已明确二者是两套体系（厂家下单系统认 product_code，永辉门店/分销系统认 yonghui_code，
       由「厂家下单模板」的「永辉代码」列回填）。映射错 = 粘完把永辉编码写进厂家编码列，
       两种编码在同一个字段里互相覆盖，下游对账全乱。现各归各位。 */
    '厂家编码': 'product_code', '客户代码': 'product_code', '产品编码': 'product_code', '货号': 'product_code',
    '永辉代码': 'yonghui_code', '永辉编码': 'yonghui_code',
    '规格': 'spec', '单位': 'unit', '售价': 'sale_price', '单价': 'sale_price', '销售价': 'sale_price',
    /* v860：带括号的「单价（进价/箱）」是页面上那一列的头（全角/半角括号都收）。
       它必须命中 `factory_price` 而**不是** `sale_price` —— 这一格参与下单金额。 */
    '单价(进价/箱)': 'factory_price', '单价（进价/箱）': 'factory_price',
    '进价/箱': 'factory_price', '进价(元/箱)': 'factory_price', '进价（元/箱）': 'factory_price',
    /* v860：v673 的两列（原来只读、表头也认不出，粘进来会被整列丢掉）。 */
    '到货周期': 'arrival_lead_days', '到货天数': 'arrival_lead_days', '到货周期(天)': 'arrival_lead_days',
    '下单日': 'order_days', '下单节奏': 'order_days',
    /* v1020：分厂 —— 粘报表/档案时若带这一列就接住。⚠️「工厂价/出厂价」在下方已映射为进价
       （factory_price），这里只认纯"工厂/分厂/产地"字样，不认带"价"的，避免和进价列打架。 */
    '分厂': 'factory', '工厂': 'factory', '发货厂': 'factory', '产地': 'factory', '分厂名': 'factory',
    '分销价': 'dist_price', '分销价格': 'dist_price', '批发价': 'dist_price',
    /* 🔴 v226b：此处原为 `'进价': 'purchase_price'` —— 与「商品档案页的进价输入框 / 导入模板 /
       后端 import_router 的「进价」列」指向了**不同的物理列**（同一个词、两个列）。后果是
       用户在这里粘了进价，主表金额却仍显示「缺价」（那一列不参与金额）—— 典型的"填了没反应"。
       现统一为 `factory_price`（元/箱），与上述三处同一物理列。
       老列名「厂价」系列一并接住：Excel 列头写「厂价 / 出厂价 / 工厂价」的用户不必改表。 */
    '进价': 'factory_price', '厂价': 'factory_price', '出厂价': 'factory_price', '工厂价': 'factory_price',
    '成本价': 'factory_price', '采购价': 'factory_price',
    '安全库存': 'safety_stock', '库存下限': 'safety_stock', '保质期': 'expiry_days', '保质期天数': 'expiry_days',
  }
  const first = lines[0].split('\t').map(s => s.trim())
  let headerMap = null, startIdx = 0
  const known = first.filter(h => HEADER_KEYS[h]).length
  /* Q20：表头识别阈值收紧。原 `known >= 2` 过于宽松——若首行数据恰好含 2 个表头词
     （例如某商品就叫「规格」），整行会被误当表头丢弃。现要求：
     命中 ≥3 个，或「首行非空单元格全部都能映射到已知表头」。 */
  const nonEmpty = first.filter(h => h).length
  if (known >= 3 || (known >= 2 && nonEmpty > 0 && known === nonEmpty)) {
    headerMap = first.map(h => HEADER_KEYS[h] || null)
    startIdx = 1
  } else {
    // 无表头：默认顺序 名称/条码/规格/单位/售价/分销价/厂家编码/进价(元/箱)/安全库存/保质期
    headerMap = ['name', 'barcode', 'spec', 'unit', 'sale_price', 'dist_price', 'product_code', 'factory_price', 'safety_stock', 'expiry_days']
  }
  let added = 0, skipped = 0
  /* v860：`到货周期 / 下单日 / 永辉编码` 三列**只在这期数据真的带了该列、且该格非空时**才写进行对象。
     为什么必须"没带就不写"：`prodPayloadOf` 只在行对象带这个键时才发键 ⇒ 不带键就不会覆盖档案里的旧值。
     否则「粘一份只有名称+数量的清单」会把已有商品配好的到货周期/下单日**全部清零**
     （v157 进价、v184b 到货周期已经踩过这一族的坑，见 prodPayloadOf 注释）。 */
  let badVal = 0
  snapshot()
  for (let i = startIdx; i < lines.length; i++) {
    const cells = lines[i].split('\t')
    const row = { product_id: 0, name: '', barcode: '', spec: '', unit: '件',
      sale_price: 0, factory_price: 0, safety_stock: 0, expiry_days: 0, product_code: '', dist_price: 0,
      price: 0, qtyByUnit: {}, ai: null, _new: true }
    headerMap.forEach((key, ci) => {
      if (!key) return
      const v = (cells[ci] || '').trim()
      /* 这三列的空格**不算写入**：留空 = 这期没提这件事，不等于"清空档案里的值"。 */
      if (key === 'arrival_lead_days') {
        if (!v) return
        const a = parseArrivalDays(v)
        if (a.ok) row.arrival_lead_days = a.value
        else badVal++
        return
      }
      if (key === 'order_days') {
        if (!v) return
        const r = orderRuleFromText(v)
        if (r == null) badVal++
        else row.order_days = r
        return
      }
      if (key === 'yonghui_code') { if (v) row.yonghui_code = v; return }
      if (key === 'sale_price' || key === 'factory_price' || key === 'safety_stock' || key === 'expiry_days' || key === 'dist_price') row[key] = parseNumInput(v)
      else row[key] = v
    })
    // Q19：跳过行必须显式计数并告知，原实现静默 continue → 用户粘 50 行只进 43 行却不知原因
    if (!row.name && !row.barcode) { skipped++; continue }
    cross.value.rows.push(row)
    added++
  }
  if (added || skipped) {
    toast(`已从 Excel 粘贴 ${added} 行商品`
      + (skipped ? `，跳过 ${skipped} 行（缺少商品名称或条码）` : '')
      + (badVal ? `，${badVal} 格的到货周期/下单日认不出（已按未设置处理，可在表里手改）` : '')
      + (added && brandSel.value.length ? '，品牌筛选生效中，品牌为空的新行暂不显示' : '')
      + '（改完点「保存」）', (skipped || badVal) ? 'warn' : 'ok')
  }
}
const savingEdit = ref(false)
const confirmInfo = ref(null)  // 2026-08-27：期次确认（经理保存汇总表=审批定稿）状态，老板进汇总表一眼看出是否已定稿
/* ---- v213-B1：乐观锁状态（并发编辑冲突） ----
   后端 `GET /summary` 下发 `matrix_rev`（本期矩阵的**内容指纹**，见 erp_db.forecast_matrix_rev）。
   前端把它当作「我打开时看到的版本」，保存时原样回传 ⇒ 不一致即 409。
   语义要点（决定了这里怎么用）：
     · 指纹只由**内容**决定（不按自增 id）⇒ 同一内容重复保存指纹不变，不会「自己和自己冲突」；
     · 覆盖范围 = 后端保存时真正会删改的那些行（导入报单 + 加单/单价 + 删列名册）
       ⇒ 别人改的是小程序报单（v823 起判据 = `source` 不在电脑端清理范围）时
         **不会**误报冲突（保存也动不到它）；
     · 保存成功回执里带**新的** `matrix_rev`，直接采纳即可继续改，不必重新载入。 */
const matrixRev = ref('')
const matrixAt = ref('')   // 最后写入时刻（仅用于冲突对话框展示）
const matrixBy = ref('')   // 最后写入人显示名
const conflictInfo = ref(null)  // 409 冲突详情：{by, at, current_rev, items}（null = 无冲突）

/* ---- Excel 式交互（单元格选中 / 方向键导航 / 右键行列菜单 / 填充柄） ---- */
// 选中单元格坐标：r=行索引, c=统一列索引（主档列 0..n-1，客户列 n..n+m-1；计算列与已撤除的操作列都不参与导航）
const selected = ref({ r: -1, c: -1 })
/* v210（2026-09-20 用户拍板）：单元格**两态模型**。
   用户诉求是两条：「① 单击单元格应选中所有内容，便于快速修改已有内容」「② 要支持键盘方向键在
   不同单元格之间跳转」。这两条**单独看都很容易做，合在一起做就会打架** ——
   焦点落在一个 `<input>` 上时，方向键到底是「跳格」还是「在数字中间移光标」？
   当年 Q21（见 onGridKey 顶部的注释）为了治「想改一位数字却被跳格」，把方向键在输入框内**一律放行**，
   代价是 **② 整个功能等于不存在**：单元格被选中时焦点必定在 input 里 ⇒ 永远走不到跳格分支。
   ⇒ 正解不是二选一，而是像 Excel 那样**分两态**，用一个布尔量显式区分：

     · **导航态** `cellTyping = false`（默认；单击选中 / 键盘跳到的格子）
         - 单击即**全选内容** ⇒ 直接打字就是整体替换（诉求①）
         - 方向键 / Home / End / PageUp·Down **跨格跳转**（诉求②）
     · **输入态** `cellTyping = true`（双击 / F2 / 在**已选中的同一格**上再按一次）
         - 不强制全选，光标落在点击处 ⇒ 想改一位数字就改一位（Q21 的老诉求不丢）
         - 方向键放行给浏览器**在文本内移动光标**

   ⚠️ 本值只描述「当前聚焦格处于哪一态」，是**瞬态**、不入草稿、不参与保存载荷。
   ⚠️ 判定它是否生效必须**同时**看焦点是否真在输入框内（见 onGridKey 里的 `&& editing`），
      否则「拖框选」这类把输入框 blur 掉的操作会让它停留在 true ⇒ 方向键整体失效且不报错。 */
const cellTyping = ref(false)
const ctx = ref({ show: false, x: 0, y: 0, top: 0, r: -1, c: -1, type: '', key: '', ui: -1, deletable: false })
const ctxMenuEl = ref(null)
/* v593：拖动填充的**实时视觉反馈**。
   原来 `fillEnd` 只是个普通状态，拖的时候只更新坐标、界面无任何变化 ⇒「已经填成功了但看不见」
   （用户 2026-10-18）。现在三件一起给：
     ① `fillDragging`  true 期间在网格上画一个**虚线框**（整段填充范围，随鼠标长大，Excel 同款）；
     ② 网格内光标强制 `crosshair`（拖出填充柄后不再变回文本光标 ⇒「光标没跟着动」）；
     ③ 松手后把**填充后的整段范围**设为选区，结果本身也看得见。
   ⚠️ 框是**绝对定位覆盖层**（放在滚动容器里、随内容滚动），不用逐格加类 ——
      逐格加类要处理缩放/滚动/虚拟行，且虚线框会断成一格格方块。 */
const fillStart = ref({ r: -1, c: -1 })
const fillEnd = ref({ r: -1, c: -1 })
const fillDragging = ref(false)
const fillBox = ref(null)              // { left, top, width, height }，相对滚动容器内容坐标
/* v596：填充方向（`'v'` 纵向 / `'h'` 横向）—— **线性填充**的唯一依据。
   之前是「矩形填充」：斜着拖就铺满一整片 m×n，从第 1 行拖到第 5 行会顺手把 5 个客户一起改。
   而改单的真实动作是「这一格的值沿着**一个方向**铺开」⇒ 只沿主方向铺，另一轴恒等于源格。
   ⚠️ 是 ref 而不是局部变量：`fillSpan` 同时被预览框 / 写入 / 提示三处调用，必须共用同一方向。 */
const fillAxis = ref('v')
/* v597（A1）：**复制源标记**（Excel 的「蚂蚁线」）。
   诉求：「复制后没有任何反馈，不知道剪贴板里是哪块、按 Esc 会不会清掉」。
   做法与填充框完全同源：记住范围，再把它换算成覆盖层几何（`fillRectOf`）——
   所以缩放、滚动、冻结列都不需要另写一套坐标。
   ⚠️ 只在**复制/剪切**时点亮，粘贴后**不清**（Excel 同款：可以连续粘贴多次），
      按 Esc 或再次复制才换/清。清除点见 `onGridKey` 的 Escape 分支。
   ⚠️ 只存范围、不存几何：几何每次重算（`syncCopyMark`），否则筛行/改列宽后会停在旧位置。 */
const copyMark = ref(null)             // { r0, c0, r1, c1 }
const copyBox = ref(null)              // { left, top, width, height }
function syncCopyMark() {
  const m = copyMark.value
  if (!m) { copyBox.value = null; return }
  const box = fillRectOf(m.r0, m.c0, m.r1, m.c1)
  /* 范围被筛掉 / 滚出虚拟窗口 ⇒ 先隐藏（保留范围，滚回来还能亮），别留一个错位的框 */
  copyBox.value = box || null
}
function setCopyMark(r0, c0, r1, c1) {
  copyMark.value = { r0, c0, r1, c1 }
  nextTick(syncCopyMark)
}
function clearCopyMark() {
  copyMark.value = null
  copyBox.value = null
}
const ctxMenuStyle = computed(() => {
  const ww = typeof window !== 'undefined' ? window.innerWidth : 400
  const top = ctx.value.top != null ? ctx.value.top : ctx.value.y
  return { top: top + 'px', left: Math.min(ctx.value.x, ww - 190) + 'px' }
})
// 右键菜单越界翻转：菜单渲染后测真实高度，若向下溢出视口底部则向上弹，仍不够则贴底留 8px
// （菜单项数量动态，硬编码估算高度会漏算，必须在挂载后按真实 DOM 高度修正）
function fitCtxMenu() {
  nextTick(() => {
    const el = ctxMenuEl.value
    if (!el || !ctx.value.show) return
    const h = el.getBoundingClientRect().height
    const wh = window.innerHeight
    if (ctx.value.y + 6 + h > wh - 8) {
      let t = ctx.value.y - h - 6
      if (t < 8) t = Math.max(8, wh - h - 8)
      ctx.value.top = t
    }
  })
}
// 右键菜单：当前单元格是否为数字列（用于「按安全库存补齐」显隐）
const ctxNumCell = computed(() => {
  const v = ctx.value
  if (v.type === 'qty') return true
  if (v.type === 'master') { const col = visibleCols.value[v.c]; return !!(col && col.edit === 'num') }
  return false
})
// 右键是否落在当前选区上（决定「清空」作用于整片还是单格 / 是否提示 Delete）
const ctxHasRangeSel = computed(() => {
  const sr = selRange.value
  if (!sr) return false
  const { r, c } = ctx.value
  return c >= 0 && r >= sr.r0 && r <= sr.r1 && c >= sr.c0 && c <= sr.c1
})
// 「清空」按钮文案：选区内右键=清空选区；表体空白右键=作用于当前选中/提示先全选；否则=清空单格
const ctxClearLabel = computed(() => {
  if (ctxHasRangeSel.value) return '清空选区'
  if (ctx.value.type === 'row') return '清空选中行'
  if (ctx.value.type === 'body') return selRange.value ? '清空选区' : '清空当前选中'
  return '清空此单元格'
})
// 表头右键菜单状态（隐藏/冻结/排序）
const hdrCtx = ref({ show: false, x: 0, y: 0, key: '', type: 'master', ui: -1, mode: 'menu' })
const hdrRenameVal = ref('')
const hdrAddName = ref('')
const hdrAddType = ref('text')
// v653：插入列位置（表头/单元格右键「在左/右侧插入列」）—— 'left' | 'right'，默认右。
const hdrAddSide = ref('right')
const hdrRenameInput = ref(null)
const hdrAddInput = ref(null)
const frozenExtra = ref('')   // 商品名称之外额外冻结的列 key（会话级，仅一列）
/* ===== v666：Excel 式列筛选 =====
   一张**按列的表**，多列之间是「且」。此前是两个单例：`colFilter`（包含）+ `colFilterSet`
   （唯一值多选），各只允许一列 ⇒ 筛第二列就把第一列顶掉，无法「品牌=蒙牛 且 规格=24盒 且 客户A>0」。
   结构：{ 'master:brand': { key, type, op, values, a, b }, 'qty:永诺旗舰店': {...} }
   复合键（type:key）—— 主档列 key 与客户列名分属两个命名空间，不去拼运气防撞名。
   op 取值与语义：
     'in'          → 值清单多选命中（空值用 CF_BLANK 哨兵，UI 上显示「(空白)」）
     'blank'/'notBlank' → 空 / 非空
     'contains' 'notContains' 'eq' 'neq' 'startsWith' 'endsWith' → a 作比较值
     'gt' 'gte' 'lt' 'lte' → a 作数值；'between' → a..b
   🔴 只改这一处：`rowFilterPass` 是「行看不看得见」的唯一实现（v616）⇒ 查看态 / 改单态 /
      复制报单 / 导出 / 区间统计天然同口径，不会再出现「筛了但复制还是全量」那种分叉。 */
const colFilters = ref({})
const CF_BLANK = '\u0000__blank__'   // 空值哨兵（真实数据里不可能出现的串）
function cfKey(key, type) { return type + ':' + key }
function cfGet(key, type) { return colFilters.value[cfKey(key, type)] || null }
function cfHas(key, type) { return !!colFilters.value[cfKey(key, type)] }
function cfCount() { return Object.keys(colFilters.value).length }
function cfPut(key, type, f) {
  const next = { ...colFilters.value }
  next[cfKey(key, type)] = f
  colFilters.value = next
}
function cfDrop(key, type) {
  const k = cfKey(key, type)
  if (!(k in colFilters.value)) return
  const next = { ...colFilters.value }
  delete next[k]
  colFilters.value = next
}
function clearAllColFilters() { colFilters.value = {} }
/* 一行人话，给胶囊与漏斗 title 用（别在模板里拼 switch） */
function cfText(f) {
  if (!f) return ''
  switch (f.op) {
    /* 选中值：少于一屏能读完的（≤3）直接写出来 —— 胶囊上写「∈ 1 值」等于没说。
       超过 3 个才收成计数（逐字铺开会把工具栏挤爆）。 */
    case 'in': {
      const vs = f.values || []
      /* v667：一个值都不勾是合法状态（Excel 里就是筛出空表）⇒ 胶囊上必须写清楚，
         不能显示「∈ 0 值」这种没人看得懂的话。 */
      if (!vs.length) return '全不选'
      if (vs.length === 1) return vs[0] === CF_BLANK ? '（空白）' : `=${vs[0]}`
      if (vs.length <= 3) return '=' + vs.map(v => v === CF_BLANK ? '（空白）' : v).join('、')
      return `∈ ${vs.length} 值`
    }
    case 'blank': return '为空'
    case 'notBlank': return '非空'
    case 'between': return `${f.a} ~ ${f.b}`
    default: return `${CF_OP_TEXT[f.op] || f.op} ${f.a}`
  }
}
const CF_OP_TEXT = {
  in: '选中值', contains: '包含', notContains: '不包含', eq: '等于', neq: '不等于',
  startsWith: '开头是', endsWith: '结尾是', gt: '大于', gte: '大于等于',
  lt: '小于', lte: '小于等于', between: '介于', blank: '为空', notBlank: '非空',
}
// 品牌（供货方）多选筛选：空数组=不过滤；非空时同时作用于表格显示(rowVisible)与复制动作
const brandSel = ref([])
/* v178：品牌取「**行内值优先、档案兜底**」。原实现档案优先 ⇒ 编辑网格里刚把品牌改成
   「蒙牛低温（恒滋）」的那一行，品牌筛选与「条码重复」判据仍按档案值算，用户刚做的改动
   在判据里不可见（改了却照样报重复）。只读表的行本身就来自档案（loadCross 注入），
   两种顺序结果相同，故本改动对只读面零影响。 */
function rowBrand(r) {
  const own = r && r.brand
  if (own != null && String(own).trim() !== '') return String(own).trim()
  const m = prodMeta.value[r && r.product_id]
  return String((m && m.brand) || '').trim()
}
const brandCandidates = computed(() => {
  const s = new Set()
  cross.value.rows.forEach(r => { const b = rowBrand(r); if (b) s.add(b) })
  return [...s].sort((a, b) => a.localeCompare(b, 'zh'))
})
/* v607：品牌筛选的**唯一判定集合**，供两个行显隐判据共用。
   🔴 根因（用户 2026-10-18 反馈「编辑态品牌按钮没用，保存后才有用」）：
      行显隐有两条实现 —— 查看态 `rowVisible(r)`、编辑态 `rowBaseShown(ri)`（编辑表 `v-show` 的唯一判据）。
      v607 之前品牌只写在 `rowVisible` 里，`rowBaseShown` 漏了这条 ⇒ 编辑态点品牌按钮只是把
      `brandSel` 改了，行一条都不动（`brandSel.length` 变、表格纹丝不动），保存退出编辑态切到
      查看态才「突然生效」。以后新增筛选条件，**两条判据必须同时改**，否则又会出现同屏两套答案。 */
const brandSelSet = computed(() => new Set(brandSel.value || []))
/* ---- v671：品牌筛选面板的全选三态 ----
   ⚠️ 本面板的「空集」= **不过滤**（显示全部品牌），不是「一个品牌都没选」
   —— 所以提示文案必须写明，否则未勾的框会被读成"什么都不显示"。 */
const brandAllOn = computed(() => brandCandidates.value.length > 0 && brandSel.value.length === brandCandidates.value.length)
const brandSomeOn = computed(() => !brandAllOn.value && brandSel.value.length > 0)
function toggleBrandAll (on) { brandSel.value = on ? brandCandidates.value.slice() : [] }

/* 单品行「下单后第几天到」= `products.arrival_lead_days`（0 = 未设置）。
   ⚠️ 三个「天数」不是一个东西，别互相顶替：
      · `products.arrival_lead_days`   = 下单后第几天到（**单品维度**，本函数读的就是它）；
      · `products.lead_time_days`      = 补货算法的提前期（默认 7，进安全库存公式）；
      · `rebate_target_rules.order_lead_days` = 品牌维度的「报单日 + N 天到货」（v932 面板用）。
   消费面：表格「到货周期」列（`arrivalCycleText`）、「批量设置到货周期」弹窗（rowCyc*）、
          列头排序（`cycleSort`）。
   🔴 v934（2026-11-16）：原来的「按到货周期筛行」工具栏按钮（v616）**已下线**。
      用户原话：「有『今日下单』按钮后，『到货周期』这个按钮我觉得用不上，请评估一下」
      ⇒ 实测两者筛的是同一批商品（+3天 45 行里 37 行是单号下单、+4天 22 行里 18 行是双号），
        且 195 行里 100 行没设周期 —— 一筛就藏掉一半，还要靠一条黄条兜底。
      ⇒ **只删筛子**：字段、列、批量设置全保留，`rowCycle` 因此也必须留着。 */
function rowCycle(r) { return Number(r && r.arrival_lead_days) || 0 }

/* ===================== v956（2026-12-16）：到货周期独立筛选按钮（A1/B1/C1） =====================
   诉求原话：「到货周期在下单时是高频操作，同一个下单日，不同到货周期要分开下单」。
   ⇒ 恢复 v616/v934 删掉的筛选按钮，做成一个**独立入口**：单选一个到货档，
     表格与该档复制报单同步收窄。与「今日下单」正交且叠加（见 rowFilterPass 注释）。
   C1（不持久化）：每次进页面都是「全部周期」，绝不把昨天的档位带到今天漏单。
   A1（单选面板）：候选来自**本期真实出现的档**（+1/+2/+3…）+「未设置」档，不用硬编码。
   B1（未设提示）：未设周期的行不属于任何 +N 档，选具体档时排除，面板黄字明确报数，
     并提供「未设置」档让用户能单独把它们捞出来 —— 不静默藏行（v934 的顾虑用"说清楚"化解）。 */
const cycleSel = ref('all')        // 'all' | 天数(>=1) | 0(未设置档)
const cycleBtn = ref(null)
const cyclePopOpen = ref(false)
const cycleCandidates = computed(() => {
  const s = new Set()
  cross.value.rows.forEach(r => { const d = rowCycle(r); if (d > 0) s.add(d) })
  const list = [...s].sort((a, b) => a - b)
  /* 若当前档本期没有（跨期次切走），也把它列出来 —— 否则面板里看不到自己选中的档，
     用户会以为筛丢了；配合空态「清除全部筛选」可一键回全期。 */
  const cur = cycleSel.value
  if (cur !== 'all' && cur > 0 && !list.includes(cur)) list.push(cur), list.sort((a, b) => a - b)
  return list
})
/* 每档行数按「当前其它筛选下的行」数（品牌/今日下单/搜索/列筛选/仅显示有报单），
   但不算周期自己 —— skipCycle=true。这正是 v616 注释说的「+3天 18 = 今天要下多少 SKU」。 */
const cycleCountMap = computed(() => {
  const m = {}
  cross.value.rows.forEach(r => { if (rowFilterPass(r, true)) { const d = rowCycle(r); m[d] = (m[d] || 0) + 1 } })
  return m
})
const cycleUnsetCount = computed(() => cycleCountMap.value[0] || 0)
const cycleSelText = computed(() => {
  if (cycleSel.value === 'all') return '全部周期'
  return cycleSel.value === 0 ? '未设置' : arrivalCycleText(cycleSel.value)
})
const cycleToggleTitle = computed(() => {
  if (cycleSel.value === 'all') {
    return '按下货周期筛选：同一天把不同到货日的货分开下单。与品牌 / 今日下单叠加生效。'
  }
  const n = cycleCountMap.value[cycleSel.value] || 0
  return `已按「${cycleSelText.value}」筛选：当前 ${n} 个品。再点可改档或回「全部周期」。`
})
function toggleCyclePop () {
  const open = !cyclePopOpen.value
  _closePopPanes(open ? 'cycle' : '')
  cyclePopOpen.value = open
  if (open) nextTick(() => positionTbPop(cycleBtn.value))
}
function chooseCycle (v) {
  cycleSel.value = v
  cyclePopOpen.value = false
}

/* ===================== v1020（2026-12-16）：分厂独立筛选按钮 =====================
   诉求：「同一个下单日和到货周期，但不同工厂的单品也要分开下单」。
   ⇒ 下单拆分的第三个正交维度：今日下单（哪天该下）× 到货周期（几天到）× 分厂（哪个厂发）。
   与 cycleSel 完全同构，只是档位是字符串（工厂名）而非数字天数。
   A1 单选面板 / B1 未设排除并报数 / C1 不持久化 —— 与到货周期同一套纪律。
   数据源：products.factory（档案页录入、grid 下发），同一厂的商品填完全相同的字符串才会归到一档。 */
const UNSET_FACTORY = '__unset__'   // 未设置档的哨兵值（真实分厂名不会用它）
const factorySel = ref('all')       // 'all' | 分厂名字符串 | UNSET_FACTORY
const factoryBtn = ref(null)
const factoryPopOpen = ref(false)
const UNSET_FACTORY_CN = '未设分厂'
function rowFactory (r) { return String((r && r.factory) || '').trim() }
const factoryCandidates = computed(() => {
  const s = new Set()
  cross.value.rows.forEach(r => { const f = rowFactory(r); if (f) s.add(f) })
  const list = [...s].sort((a, b) => a.localeCompare(b, 'zh'))
  const cur = factorySel.value
  if (cur !== 'all' && cur !== UNSET_FACTORY && !list.includes(cur)) list.push(cur)  // 跨期切走仍显示当前档
  return list
})
/* 每档行数按「当前其它筛选下的行」数（品牌/今日下单/到货周期/搜索/列筛选/仅显示有报单），
   但不算分厂自己 —— skipFactory=true，与 cycleCountMap 的 skipCycle 同理。 */
const factoryCountMap = computed(() => {
  const m = {}
  cross.value.rows.forEach(r => {
    if (rowFilterPass(r, true, true)) {
      const f = rowFactory(r) || UNSET_FACTORY
      m[f] = (m[f] || 0) + 1
    }
  })
  return m
})
const factoryUnsetCount = computed(() => factoryCountMap.value[UNSET_FACTORY] || 0)
const factorySelText = computed(() => {
  if (factorySel.value === 'all') return '全部分厂'
  return factorySel.value === UNSET_FACTORY ? UNSET_FACTORY_CN : factorySel.value
})
const factoryToggleTitle = computed(() => {
  if (factorySel.value === 'all') {
    return '按发货工厂筛选：同一天、同一到货周期下，把不同工厂的单品分开下单。与品牌 / 今日下单 / 到货周期叠加生效。'
  }
  const n = factoryCountMap.value[factorySel.value] || 0
  return `已按分厂「${factorySelText.value}」筛选：当前 ${n} 个品。再点可改厂或回「全部分厂」。` // eslint-disable-line
})
function toggleFactoryPop () {
  const open = !factoryPopOpen.value
  _closePopPanes(open ? 'factory' : '')
  factoryPopOpen.value = open
  if (open) nextTick(() => positionTbPop(factoryBtn.value))
}
function chooseFactory (v) {
  factorySel.value = v
  factoryPopOpen.value = false
}
/* ===================== v673：按「下单日」筛行（今日下单） =====================
   用户场景（原话）：「已经能给每个商品配到货周期，但下单的时候还是得自己算今天该下哪些单品；
   用户点今日下单即可筛出今天可以下单的单品，再通过筛品牌把某品牌今日下单的筛出来，
   然后复制报单 → 厂家编码，再复制下单数量，粘贴到厂家系统。」
   ⇒ 本功能只做「筛」，复制回路一行不动 —— 复制报单本来就只复制**当前筛出来的行**
     （copyRows 走的就是 rowFilterPass），所以筛对＝复制对。

   🔴 与「到货周期」是两个正交维度，别互相顶替：
      · `arrival_lead_days`（到货周期）= 下单后第几天到（lag）；
      · `order_days`（下单日，本功能）= 哪天该下单（cadence）。
      同一个品牌既能「+3 到货」又「双号下单」。判定的唯一实现在 utils/orderDays.js。

   🔴 不做本地持久化（与品牌筛选**刻意不同**）：今天勾了「今日下单」，明天打开还留着
      ⇒ 明天看到的仍是昨天的集合，一整天都在漏单。品牌是长期视角，这个是当天视角。
   🔴 未设下单日的行**恒命中**（= 每天都能下）：生产本期 187 个品里 154 个品名无线索、
      到货周期也多为空；若未设置就判"不下"，用户点一下看到空表＝以为数据丢了（v672 同一个雷）。 */
const todayOnly = ref(false)
const todayDate = ref(new Date())
/* v673：pid → **报单快照名**（summary 的 `imported_products[].import_name`）。
   用途只有一个：批量设置下单日时的「从品名识别」。
   🔴 为什么需要它：本期 187 行里 91 行的「档案名 ≠ 报单快照名」，其中 20 行的下单节奏
      （「单号下单」「（3.7.11…）」）**只写在快照名里**，档案名早已改成规范品名
      ⇒ 只看档案名会漏掉这 20 个品（实测 11 vs 31）。
   刻意**不挂在行对象上**（与 import_name 无关的字段一律不进 asProdRow 白名单：
     那是「加一个字段要改 4 处」的雷区），只做一张旁路映射。 */
const importNameByPid = ref({})
function setImportNames (importedProducts) {
  const m = {}
  ;(importedProducts || []).forEach(p => {
    const k = Number(p.id)
    if (p && p.import_name) m[k] = String(p.import_name)
  })
  importNameByPid.value = m
}
const todayText = computed(() => todayLabel(todayDate.value))
function toggleTodayOnly () {
  // 每次「开启」都重新取今天 —— 页面挂着跨过零点后，判定基准不能还停在昨天。
  if (!todayOnly.value) todayDate.value = new Date()
  todayOnly.value = !todayOnly.value
}
function rowOrderRule (r) { return String((r && r.order_days) || '') }
function rowOrderHit (r) { return orderRuleHit(rowOrderRule(r), todayDate.value) }
/* 命中数 / 未设数只为**按钮 title 自证**用（不另出徽标：触发器能表达的就别再叠一个 chip，v608）。 */
const todayHitCount = computed(() => (cross.value.rows || []).filter(r => rowOrderHit(r)).length)
const todayUnsetCount = computed(() => (cross.value.rows || []).filter(r => !rowOrderRule(r).trim()).length)
const todayToggleTitle = computed(() => {
  const head = todayOnly.value
    ? '已开启：表格只显示今天该下单的商品，复制报单也只复制这些行。再点一次取消。'
    : '只看今天该下单的商品（与品牌 / 到货周期 / 搜索叠加生效）。'
  return head + '今天 ' + todayText.value + '：命中 ' + todayHitCount.value + ' 个品' +
    (todayUnsetCount.value ? '（其中 ' + todayUnsetCount.value + ' 个未设下单日，按「每天」算）' : '') + '。'
})

/* v672：**筛选来源必须自证** —— 用户实测报障「我怎么只看到 177 个品」。
   查下来数据一个没少：期次 40 清单 187 行，DB / 接口 / 真机三处都是 187。
   真实原因是他上次在「品牌」面板勾过品牌，而**品牌筛选会被持久化**
   （BRAND_SEL_KEY，见 brandRestored 的恢复逻辑）⇒ 下次进页面直接带着筛。
   当时汇总条只说「筛选后 177 / 共 187 行」，**不说是谁筛的** ⇒ 看着像数据丢了。
   ⇒ 把挡行的四类条件（品牌 / 今日下单 / 列筛选 / 搜索·仅显示有报单）显式报出来，
     并在同一格给「清除」，一键回全期。
   ⚠️ 判据必须与 `rowFilterPass` 一一对应：新增一种筛选就加一条，否则汇总条又会「少说不说清」。 */
const rowFilterSourceList = computed(() => {
  const out = []
  const bn = brandSel.value.length
  if (bn) {
    const total = brandCandidates.value.length
    out.push(bn >= total ? `品牌全选（${total} 个）` : `品牌 ${bn}/${total} 个`)
  }
  // v673：与 rowFilterPass 一一对应 —— 新增一种筛选就必须在这里加一条
  if (todayOnly.value) out.push('今日下单（' + todayText.value + '）')
  // v956：到货周期档位也要自证 —— 筛完少了行必须说清是谁筛的
  if (cycleSel.value !== 'all') out.push('到货周期 ' + cycleSelText.value)
  if (factorySel.value !== 'all') out.push('分厂 ' + factorySelText.value)  // v1020
  if (cfCount() > 0) out.push('列筛选 ' + cfCount() + ' 项')
  const kw = (filterText.value || findText.value || '').trim()
  if (kw) out.push('搜索「' + kw + '」')
  if (hideZeroReport.value) out.push('仅显示有报单')
  return out
})
/* v928：短文案（汇总条那一行）**不加**列数 —— 1440 下合计行已经挤到只剩百来像素，
   加一句「另收 15 个无报单客户列」会把整条顶成两行。列数只进 title（长文案）。 */
const rowFilterSources = computed(() => {
  const extra = hiddenUnitCount.value ? `（另收起 ${hiddenUnitCount.value} 个无报单客户列）` : ''
  return rowFilterSourceList.value.join(' · ') + extra
})
/* 汇总条那一行横向很挤：只显示第一项 + 「等 N 项」，完整来源放 title。 */
const rowFilterShort = computed(() => {
  const l = rowFilterSourceList.value
  if (!l.length) return ''
  return l.length === 1 ? l[0] : `${l[0]} 等 ${l.length} 项`
})

/* v618：v617 那套「按品牌批量设置」的前端逻辑已整体移除 —— 品牌粒度是错的
   （用户原话：「同一个品牌到货周期也可能不一样」）。现改为「按勾选的行」设置，
   实现见下方批量操作段（`rowCyc*`）。后端 `GET /products/arrival-stats` 与
   `POST /products/bulk-arrival` 两个端点保留不动（无前端调用，CLI/后续排查可用）。 */


/* v185：承接跨页品牌上下文（`#/forecast?brand=A,B`）。
   来源页＝「目标与返利 › 仪表盘」达成列表标题行的链接「实时达成（含预报贡献）→」
   （Rebate.vue 的 goSprint）。此前那个链接只做 `location.hash = '#/forecast'`，
   用户刚筛好的品牌到了这页就没了，还得重新勾一遍。
   🔴 两页品牌是**两套词表**：来源页给的是「品牌档案名 / 返利规则 scope_name」，
      本页 brandCandidates 来自「本期报单行的商品档案品牌（供货方）」⇒ 必须**求交集**后再落定。
      交集为空 = 词表对不上 ⇒ **什么都不筛**（静默降级）。宁可不过滤，也不能让用户
      一头撞进一张空表、还以为数据丢了。
   ⚠️ 时机：brandCandidates 由 cross.rows 异步装载，挂载瞬间恒为空 ⇒ 必须 watch 候选集，
      等到有货再判。`brandParamDone` 记住"这个参数值已处理过"，避免候选集每变一次就重筛一次
      （否则用户手动改完筛选会被立刻改回去 = 死控件）。参数被清空时复位，下次同值再来仍生效。 */
const route = useRoute()
const router = useRouter()   // v265：页签同步 URL 用（setTab）
const goNav = useGoPage()   // v768：带权限闸门的跳转（唯一实现，判据 + 页名都在里面）
const brandParamDone = ref('')
watch([brandCandidates, () => route.query.brand], () => {
  const q = String(route.query.brand || '').trim()
  if (!q) { brandParamDone.value = ''; return }
  if (brandParamDone.value === q) return
  const cand = brandCandidates.value || []
  if (!cand.length) return          // 报单数据未就位，等下一次触发
  const want = q.split(',').map(s => s.trim()).filter(Boolean)
  brandParamDone.value = q
  const hit = want.filter(w => cand.includes(w))
  if (!hit.length) return           // 词表对不上 → 不筛（静默降级，不弹错）
  brandSel.value = hit
  toast(`已按来源页品牌筛选：${hit.join('、')}`, 'success')
}, { immediate: true })

/* v265：子页与 URL 同步（`#/forecast?tab=target`）。
   为什么必须同步、不能只用一个 ref：
     ① 旧链 `#/product-target` 改成 redirect 到 `?tab=target` —— 不同步就落在「本期预报」上，
        用过书签的人会以为这个功能没了；
     ② 同页互跳要能表达（商品目标页顶部那条映射告警 → 切「报单配置」修完再切回来，
        v-if 重挂 ⇒ onMounted 的 loadAudit() 自动重跑 ⇒ 告警自己消失）；
     ③ 刷新 / 收藏 / 后退时能停在原子页。
   只把**非默认**子页写进 URL：默认 summary 不写，保持 /forecast 干净（与本节 brand 参数同一风格）。

   🔴 v405（2026-10-08）页内页签条退役后，本函数的**角色变了**（读注释的人最容易在这里走错）：
     · 它不再是"页签按钮的 click 处理器"（那些按钮已删）—— 现在**唯一的调用方是页内互跳**
       （`onViewHistory`：历史期次列表点「查看」⇒ 回本期预报）；
     · 而它顺带做的那半件事（**写 URL**）成了不可省略的一步：顶部标签栏的标题**只认 URL**
       （`composables/useTabs.js::tabKey`），只改 `activeTab` 不写 URL ⇒
       标签栏写着「历史期次」而页面显示本期主表。
     · `TAB_KEYS` 仍是"合法子页"的唯一名单 —— 下面的 `watch` 也读它，别只改一处。 */
/* v424：本页合法子页的**唯一名单**（`setTab` 写 URL、下面的 `watch` 读 URL 都只认它）。
   🔴 四条 `config*` 是「报单配置」按入口拆出的四个子页（见模板区顶部注释）；
      `config` 仍是「报单对象」，且是**旧深链** `?tab=config` 的落点，不许删。
      加/删任何一条都要同步 `constants/tabTitles.js::SUB_TITLES['/forecast']` 与 `Shell.vue::NAV`。 */
const TAB_KEYS = ['summary', 'history', 'config', 'config-auto', 'config-remind', 'config-template', 'target']
const setTab = (t) => {
  const v = TAB_KEYS.includes(t) ? t : 'summary'
  const cur = (v === 'summary') ? '' : v
  if (activeTab.value === v && String(route.query.tab || '') === cur) return
  activeTab.value = v
  const q = { ...route.query }
  if (cur) q.tab = v; else delete q.tab
  router.replace({ path: '/forecast', query: q }).catch(() => {})
}
// 外部进入（redirect / 手改地址 / 后退）也要落对页签；immediate 让首次进入即生效。
watch(() => route.query.tab, (t) => {
  const v = (typeof t === 'string' && TAB_KEYS.includes(t) && t !== 'summary') ? t : 'summary'
  if (activeTab.value !== v) activeTab.value = v
}, { immediate: true })

/* v243b：品牌筛选「本地记忆」（仅本页作用域）。
   - 用户勾选的品牌刷新/重进本页后自动恢复，免去重复勾选。
   - 🔴 不覆盖 v185 跨页上下文：`route.query.brand` 存在时由上文 watch 优先落定，本逻辑跳过还原。
   - 🔴 候选集校验：localStorage 里的值必须用当前 brandCandidates 过滤（过期/改名品牌不残留）。
   - 不污染跨页：键名带本页标识，且不写 route，不影响「目标与返利」来源页。 */
const BRAND_SEL_KEY = 'hergent.forecast.brandSel'
const brandRestored = ref(false)
watch(brandCandidates, () => {
  const cand = brandCandidates.value || []
  if (!cand.length) return                              // 报单数据未就位，等下一次触发
  if (brandRestored.value) return                       // 已处理过候选集就绪，避免重复/覆盖用户当前选择
  brandRestored.value = true
  if (String(route.query.brand || '').trim()) return     // 跨页参数优先，跳过本地恢复（写入仍启用）
  let saved = []
  try { saved = JSON.parse(localStorage.getItem(BRAND_SEL_KEY) || '[]') } catch (e) { saved = [] }
  if (!Array.isArray(saved)) saved = []
  const hit = saved.filter(b => cand.includes(b))
  if (hit.length) brandSel.value = hit                  // 仅恢复仍为有效候选的品牌
}, { immediate: true })

// 用户改动后写回本地（仅在已尝试恢复之后启用，避免挂载瞬间把初始 [] 写回覆盖旧值）
watch(brandSel, () => {
  if (!brandRestored.value) return
  try { localStorage.setItem(BRAND_SEL_KEY, JSON.stringify(brandSel.value || [])) } catch (e) {}
}, { deep: true })

// 取某行在指定列上的「显示值」用于筛选（复用只读表渲染逻辑 cellText，兼容 master/qty/calc/计算列）
function cellValOf(r, key, type) {
  if (!r) return ''
  const col = type === 'qty'
    ? { key, type: 'qty' }
    : (colOrderList.value.find(c => c.key === key)
       || visibleCols.value.find(c => c.key === key)
       || { key, type: type === 'master' ? 'master' : 'calc' })
  return cellText(r, col)
}
/* v666：列 key → 列定义（master 取值要列对象）。预建 Map 的理由见 cfRowVal 注释。
   🔴 v668 修复（用户实测「厂家编码筛选面板只有（空白）、显示 1/1」）：
      `visibleCols` 的元素**没有 `type` 字段**（它的 map 只搬 key/label/cls/fixed/edit/fmt…），
      而 `cellText` 的分支是 `col.type === 'master'` ⇒ type 为 undefined 时一路漏到末尾
      `return ''` ⇒ 该列每一行的取值都是空串 ⇒ 值清单里只剩一个「（空白）」。
      受影响的是**全部主档列**（厂家编码 / 条码 / 规格 / 单位 / 品牌 / 分销价…），
      不只是这一列 —— 客户列（qty 分支）与计算列（走 colOrderList 兜底）没被波及，
      这也是它一直没被发现的原因：先测的恰好是能用的那两类。
      ⇒ 建 Map 时显式补 `type: 'master'`，并把**计算列**（合计/箱/加单/最终下单/单价/金额…）
        从 `colOrderList` 补进来（它们只在那里，且带 type:'calc'），否则 calc 列同样取到空串。 */
const colByKey = computed(() => {
  const m = new Map()
  visibleCols.value.forEach(c => m.set(c.key, c.type ? c : { ...c, type: 'master' }))
  colOrderList.value.forEach(c => { if (!m.has(c.key) && c.type !== 'seq') m.set(c.key, c) })
  return m
})
/* v666：单个列条件是否放行该行（一个 f 一个判据）。
   ⚠️ 取值必须走 colByKey 预建 Map，**不要**每次 cellValOf（内部 colOrderList.find）——
      本函数在 renderModel 里按行调用，嵌套 find 会退化成 O(行×列×筛)：300×30×3 ≈ 2.7 万次/帧。 */
function cfRowVal(r, f) {
  if (f.type === 'qty') return String(r.qtyByUnit[f.key] ?? '')
  const col = colByKey.value.get(f.key)
  const s = String(col ? cellText(r, col) : cellValOf(r, f.key, f.type))
  /* v668：主档列的「空」在网格里显示为 `—`（masterVal / arrivalCycleText 的约定），
     但筛选口径必须把它当**空**——否则同一列的值清单里会同时出现「（空白）」与「—」，
     用户分不清哪个才是"这列没填"的行，而真正的空行还分成了两桶。Excel 里空就是空。 */
  if (f.type === 'master' && s === '—') return ''
  return s
}
function cfPassOne(r, f) {
  const s = cfRowVal(r, f)
  const low = s.toLowerCase()
  const A = String(f.a ?? '').toLowerCase()
  switch (f.op) {
    case 'blank': return s === ''
    case 'notBlank': return s !== ''
    case 'in': return (f.values || []).includes(s === '' ? CF_BLANK : s)
    case 'contains': return low.includes(A)
    case 'notContains': return !low.includes(A)
    case 'eq': return low === A
    case 'neq': return low !== A
    case 'startsWith': return low.startsWith(A)
    case 'endsWith': return low.endsWith(A)
    case 'gt': case 'gte': case 'lt': case 'lte': case 'between': {
      // 允许「24盒」这类混排值：剥掉非数字字符再比（规格列最常见的比较场景）
      const v = parseFloat(s.replace(/[^0-9.\-]/g, ''))
      if (!isFinite(v)) return false
      const a = parseFloat(f.a); const b = parseFloat(f.b)
      if (f.op === 'between') return isFinite(a) && isFinite(b) && v >= Math.min(a, b) && v <= Math.max(a, b)
      if (!isFinite(a)) return false
      if (f.op === 'gt') return v > a
      if (f.op === 'gte') return v >= a
      if (f.op === 'lt') return v < a
      return v <= a
    }
    default: return true
  }
}
// 列筛选是否放行该行（多列 = 且；无筛选恒通过）
function passColFilter(r) {
  const fs = colFilters.value
  for (const k in fs) { if (!cfPassOne(r, fs[k])) return false }
  return true
}
// 由列 key/type/ui 解析可读列名（用于菜单占位与筛选提示）
function colLabel(key, type, ui) {
  if (type === 'qty') {
    const idx = ui >= 0 ? ui : cross.value.units.findIndex(x => x.name === key)
    const u = cross.value.units[idx]; return u ? u.name : key
  }
  const found = visibleCols.value.find(x => x.key === key)
    || colOrder.value.find(x => x.key === key)
    || colOrderList.value.find(x => x.key === key)
  if (found && found.label) return found.label
  const m = MASTER_COL_DEFS.find(x => x.key === key)
  return (m && m.label) || key
}
const hdrCtxStyle = computed(() => {
  const wh = typeof window !== 'undefined' ? window.innerHeight : 800
  const ww = typeof window !== 'undefined' ? window.innerWidth : 400
  /* v666：Excel 筛选面板比普通菜单宽（值清单要读得清）也更高 ⇒ 边界钳制按模式分开算，
     否则右边缘会被视口切掉、底部按钮够不到。面板自身 overflow-y:auto，钳不住时可滚。
     v667：面板现在锚在**列头下方**，高度随值清单变化 ⇒ 下限按 460 估（比 v666 的 380 宽裕），
     若下方实在放不下（列头贴近视口底部，例如全屏浮动窗口），CSS 的 max-height + 内部滚动兜住。 */
  const fx = hdrCtx.value.mode === 'excel'
  const w = fx ? 268 : 190
  const h = fx ? 460 : 180
  return {
    top: Math.max(8, Math.min(hdrCtx.value.y, wh - h)) + 'px',
    left: Math.max(8, Math.min(hdrCtx.value.x, ww - w)) + 'px',
  }
})
// ===== 右键增强状态 =====
const condWarnOn = ref(false)      // 条件格式：库存<安全库存 整行高亮
const statsOpen = ref(false)       // 列统计弹层
const colStats = ref(null)         // { key, label, numeric, sum, avg, min, max, count, empty, distinct, sample }
/* v207：列统计面板按**列**选小数位 —— 箱数列必须与表格单元格同精度（3 位）。
   否则右键「合计(箱)」列的统计会显示 0.13，而同一屏的单元格写着 0.125 ⇒ 同屏两个精度。
   （用户对「同屏两个数对不上」最敏感，0.13 vs 0.125 正好会让人以为其中一个是错的。） */

const hdrWidthVal = ref(120)       // 精确列宽输入
// 列统计：取某行在某列上的「数值」（可统计列返回 number，否则返回 null 视为文本列）
const NUMERIC_MASTER = { sale_price: 1, factory_price: 1, purchase_price: 1, dist_price: 1, safety_stock: 1, expiry_days: 1, moq: 1, lead_days: 1 }
function colStatVal(r, desc) {
  if (!r) return null
  if (desc.type === 'qty') return Number(r.qtyByUnit[desc.key] || 0)
  if (desc.type === 'master') {
    if (desc.edit === 'num' || NUMERIC_MASTER[desc.key]) return Number(r[desc.key] || 0)
    return String(r[desc.key] != null ? r[desc.key] : '')
  }
  // calc 列
  switch (desc.key) {
    case 'amount': { const av = amountValue(r); return av != null ? av : null }
    case 'qty': return Number(r.total || 0)
    case 'boxes': return Number(rowBoxes(r))
    case 'extra': return extraShowSmall(r)   // v895：列的统计基准也得是小单位（含预填），否则统计值与格子对不上
    case 'final': return rowFinalQty(r)
    case 'ai': return r.suggestAudited ? Number(r.suggest || 0) : null
    case 'suggest': return Number(r.suggest || 0)
    case 'comparePrev': return prevQty(r)
    case 'compareDelta': return deltaQty(r)
    case 'yoyPrev': return yoyQty(r)
    case 'yoyDelta': return null
    case 'sum': return rowSum(r)
    default: return null
  }
}
function computeColStats(desc) {
  const nums = [], texts = []
  cross.value.rows.forEach(r => {
    const v = colStatVal(r, desc)
    if (v == null || (typeof v === 'number' && isNaN(v))) { texts.push('') ; return }
    if (typeof v === 'number') nums.push(v)
    else texts.push(String(v))
  })
  if (nums.length) {
    const sum = nums.reduce((a, b) => a + b, 0)
    const avg = sum / nums.length
    colStats.value = {
      key: desc.key, label: desc.label, numeric: true,
      sum, avg, min: Math.min(...nums), max: Math.max(...nums),
      count: nums.length, empty: texts.filter(t => !t).length,
      distinct: 0, sample: ''
    }
  } else {
    const nonEmpty = texts.filter(t => t !== '')
    const dist = new Set(nonEmpty)
    colStats.value = {
      key: desc.key, label: desc.label, numeric: false,
      sum: 0, avg: 0, min: 0, max: 0, count: nonEmpty.length,
      empty: texts.length - nonEmpty.length, distinct: dist.size,
      sample: Array.from(dist).slice(0, 6).join('、')
    }
  }
  statsOpen.value = true
}
// 由编辑表列索引 c 反推列描述（用于单元格右键「此列统计」）
/* 🔴 v377 修正（本次改造顺带发现并修掉的既有缺陷）：
   本函数与 colHeaderAt 此前按「**含序号列的 1 基**」口径取列（`c <= 0` 当序号、`visibleCols[c-1]`），
   而**所有调用方传进来的都是 td 的 data-c（不含序号的 0 基）**。
   后果（都不报错、只让数字 / 表头错位，属最难发现的一类）：
     · 右键「此列统计」——点第 1 列报「不可统计」，点第 k 列给的是第 k-1 列的统计；
     · CSV / Markdown 复制的表头整体左移一位。
   现改为唯一直读 visibleCols / cross.units 的 0 基口径，并把两个哨兵列显式认下
   （它们没有统一列号，但确实是可统计 / 可复制的数字列）。 */
function editColDescAt(c) {
  const ck = calcInputKey(c)
  if (ck) return { type: 'master', key: ck, label: CALC_INPUT_LABEL[ck], edit: 'num' }
  if (c < 0) return null
  const vm = visibleCols.value.length
  if (c < vm) { const m = visibleCols.value[c]; return m ? { type: 'master', key: m.key, label: m.label, edit: m.edit, cls: m.cls } : null }
  const u = cross.value.units[c - vm]
  return u ? { type: 'qty', key: u.name, label: u.name } : null
}
// 分组小计：仅文本型主档列可分组
function groupableCol(key) { return ['product_code', 'unit', 'spec', 'category', 'brand'].includes(key) }

// 商品档案弹层
const prodProfile = ref(null)
/* 选区**面积**（格数）—— 与「有几个数字」是两件事。
   分开算的理由：「批量填入」的入口与提示要看的是**会被写入多少格**（面积），
   而「求和 / 平均 / 计数」看的是**选区里有多少个数字**。
   曾经把两者混成一个 `selStats`（没有数字就返回 null），
   于是框选一片空格子时整条统计条连同入口一起消失 —— v212 真机上抓到。
   面积是唯一的：占位符、菜单里的「N 格」、无数字时的回退文案都取它。 */
const selCellCount = computed(() => {
  const sr = selRange.value
  if (!sr) return 0
  return (sr.r1 - sr.r0 + 1) * (sr.c1 - sr.c0 + 1)
})
// 选区统计（求和/平均/计数）—— **只统计有数字的格**，没有就返回 null
const selStats = computed(() => {
  const sr = selRange.value
  if (!sr) return null
  const nums = []
  for (let r = sr.r0; r <= sr.r1; r++) {
    const rw = cross.value.rows[r]; if (!rw) continue
    for (let c = sr.c0; c <= sr.c1; c++) {
      let v
      if (c < visibleCols.value.length) { const col = visibleCols.value[c]; if (!col || col.edit !== 'num') continue; v = rw[col.key] }
      else { const ui = c - visibleCols.value.length; const u = cross.value.units[ui]; if (!u) continue; v = rw.qtyByUnit[u.name] }
      const n = Number(v)
      if (v !== '' && v != null && !isNaN(n)) nums.push(n)
    }
  }
  if (!nums.length) return null
  const sum = nums.reduce((a, b) => a + b, 0)
  return { count: nums.length, sum, avg: sum / nums.length }
})

/* v196（P0-2）：**商品档案字段的唯一映射** —— 保存载荷与「脏行判定」共用它。
   为什么必须唯一：若发载荷写一份字段清单、脏行判定另写一份，日后加字段只改一处，
   就会退化成「改了 A 却不算改动 ⇒ 保存时静默漏发」。这类"第二份拷贝"是本项目的老毛病
   （v189 的合计口径、v175 的校验判据都栽在同一坑上）。
   字段清单与取值写法**逐字沿用** v195 前 `saveEdits` 里的 prodRows 字面量 ⇒ 写入内容一字不变。 */
function prodPayloadOf(r) {
  const x = r || {}
  return {
    /* 🔴 v865：这里写的是**档案基本单位**（`arc_unit`），不是行上的「报单单位」。
       本对象是「保存商品档案」的载荷 —— 行单位已是 order_unit（组），若原样写回
       `products.unit`，档案的小单位就被改成「组」，medium_ratio/large_ratio 的层级
       整条错位（舟谱模板、箱数换算、价格档位全部跟着错），且**不可逆**。
       `arc_unit` 为空（历史行/新增行）时回退 `unit`，存量行为不变。 */
    name: x.name || '',
    /* 🔴 v867：条码同理写**档案主条码**（`arc_barcode`），不写行上那个「按单位取的码」。
       行上的 barcode 已按报单单位换成组码（…933），若原样写回 `products.barcode`，
       档案主条码就被改成组码（杯码丢失），扫码/收货/历史对账全部错位。
       `arc_barcode` 为空（历史行/新增行）时回退 `barcode`，存量行为不变。 */
    barcode: x.arc_barcode || x.barcode || '',
    spec: x.spec || '', unit: x.arc_unit || x.unit || '件',
    sale_price: x.sale_price || 0, purchase_price: x.purchase_price || 0,
    /* 🔴 v226b：补齐 `factory_price`（元/箱 进价）—— 此前本映射**漏了它**，后果是
       「在预报页粘贴带进价的表 → 那列写进了行对象 → 保存时载荷不带它 → 静默不落库」，
       用户看到进价填了、下期打开又是空的（"填了没反应"的那一族）。
       🔴 **条件带键**（不是无条件 `|| 0`）：本对象同时是**脏行判定与写入载荷**的共用体，
       无条件带键会在 `factory_price` 为空的行上把库里已有的进价**清零**
       （同类缺陷在 `ProductArchive.vue` 的新增弹窗里已修过一次）。*/
    ...(Number(x.factory_price) > 0 ? { factory_price: Number(x.factory_price) } : {}),
    safety_stock: x.safety_stock || 0, expiry_days: x.expiry_days || 0,
    product_code: x.product_code || '', dist_price: x.dist_price || 0,
    brand: x.brand || '',
    /* v860：下面三列由「只读」放开为可写（用户 2026-11-13）。**条件带键**，判据是
       「行对象本来就定义了这个键」，不是"值非空"：
         · 行对象来自产品主档（loadEdits / loadCross 都赋过这三个键）⇒ 一定带键；
           用户在网格里把到货周期改成 0、把下单日清空，都是**明确动作**，必须发得出去；
         · 行对象来自 blankRow / 只粘了名称数量的主档粘贴 ⇒ 键未定义 ⇒ 不发，
           不会把档案里已有的值清零（后端这三列都是「显式提供才写」守卫，见 data.py::bulk_upsert）。
       ⚠️ 不能写成 `x.arrival_lead_days || undefined`：0 是**合法值**（= 取消设置），
          用真值判断会把"显式取消"静默吞掉 —— 与后端 `is not None` 的口径必须一致。 */
    ...(x.arrival_lead_days !== undefined && x.arrival_lead_days !== null
      ? { arrival_lead_days: Number(x.arrival_lead_days) || 0 } : {}),
    ...(x.yonghui_code !== undefined ? { yonghui_code: String(x.yonghui_code || '') } : {}),
    ...(x.order_days !== undefined ? { order_days: String(x.order_days || '') } : {}),
    moq: x.moq || 0, lead_days: x.lead_days || 0,
  }
}
/* v196（P0-2）：**基线** = 进入编辑态时服务端权威的商品档案值（pid → payload）。
   保存时只把「与基线不同」的行发出去 —— 此前每次保存都无脑 upsert 全部 ≈154 行。 */
const prodBaseline = ref(null)
function blankRow() {
  /* v895：新行必须带上当前取整方向 —— 否则用户在「向上取整」下粘贴/新增的行
     会静默按向下算（roundDirOf 的默认值），同一张表出现两种口径，且零报错。 */
  return { product_id: 0, name: '', barcode: '', arc_barcode: '', spec: '', unit: '件', arc_unit: '',
    sale_price: 0, factory_price: 0, purchase_price: 0, safety_stock: 0, expiry_days: 0, product_code: '', dist_price: 0,
    price: 0, qtyByUnit: {}, ai: null, roundDir: roundDir.value }
}
function selectCell(r, c) {
  /* v377：键盘导航 / 单击单元格一律回到单元格轴。不在这里复位就会出现
     「selAxis 还是 row、selRange 已被清空」的错位态：界面没有任何高亮，
     右键却按行菜单弹 —— 用户完全无从理解。 */
  /* v379：原第三参数 `shift`（扩选）已**删除** —— 它的语义是「从**当前活动格**扩一格」
     而不是「从锚点扩」，逐步按下会越括越小（第二次按 Shift+↓ 反而把 4 行缩回 2 行）。
     扩选现在只有唯一实现：`extendSelTo` / `extendSel`。
     ⇒ 不要在本题内加回 shift 分支，需要扩选请调上面那两个。 */
  selAxis.value = 'cell'
  selAnchor.value = { r, c }
  selRange.value = null
  selected.value = { r, c }
}
/* v379（P0·B-3/B-4/B-5）：**Shift 扩选的唯一实现** —— 键盘四向、Shift+Home·End、
   Ctrl+Shift+方向键、Ctrl+Shift+End 全部共用这一对函数。Excel 有两条硬约定：
     ① **活动格不跟着跑**：Shift 推的是「推进端」（离锚点较远的那一端），锚点原地不动。
        本表原本就同构 —— 拖选时 `selected` 也停在起点（见 _beginCellDrag）⇒ 不引入新语义，
        也因此「Shift+↓×3 再 Ctrl+D」能按 Excel 语义从选区首行向下填。
     ② **推进的基线是选区当前边界，不是活动格**：否则第二次按 Shift+↓ 会从锚点+1 重算，
        把刚括起来的 4 行又缩回 2 行（这正是 `selectCell(r,c,true)` 不能直接复用的原因 ——
        它的 shift 分支每次都把锚点重置成「当前活动格」）。
   🔴 另一个隐形死因（旧 `Ctrl+Shift+方向键` 实际无效的根因）：扩选后调 `focusCell(新格)`，
      焦点会**同步**触发模板上的 @focus → `onFocusCell` → 无参 `selectCell(r,c)` ⇒ `selRange = null`，
      刚建好的选区当场被擦掉。鼠标拖选之所以没事，是因为它的 focus 发生在建立选区**之前**。
      ⇒ 扩选期间**不调 focusCell**：焦点留在锚点的输入框上，不触发 @focus，选区自然存活；
        视口另用 `followEdge` 跟随推进端（否则 428 行表里 Shift+↓ 会「选区在长、屏幕不动」）。
   ⚠️ 返回推进端坐标（供 followEdge 用）；越界 / 无可扩基线时返回 null。 */
function extendSelTo(r, c) {
  const maxR = gridMaxR(), maxC = gridMaxC()
  if (maxR < 0 || maxC < 0) return null
  const cur = selRange.value
  const aR = cur ? selAnchor.value.r : selected.value.r
  const aC = cur ? selAnchor.value.c : selected.value.c
  if (aR < 0 || aC < 0) return null
  const tr = Math.max(0, Math.min(maxR, r)), tc = Math.max(0, Math.min(maxC, c))
  selAxis.value = 'cell'                      // 扩选后仍是单元格轴（与 selectCell 同源）
  selAnchor.value = { r: aR, c: aC }
  selRange.value = normRange(aR, aC, tr, tc)
  return { r: tr, c: tc }
}
/* 沿一个方向把推进端再推一格。`dr` / `dc` 只给一个：纵向扩选不得改横向宽度（反之亦然）——
   而「推进端取较远那端」自然就保住了另一轴的跨度（推进端 = 该轴的另一端 ⇒ 归一后跨度不变）。 */
function extendSel(dr, dc) {
  const cur = selRange.value
  const aR = cur ? selAnchor.value.r : selected.value.r
  const aC = cur ? selAnchor.value.c : selected.value.c
  if (aR < 0 || aC < 0) return null
  const pR = cur ? (Math.abs(cur.r1 - aR) >= Math.abs(cur.r0 - aR) ? cur.r1 : cur.r0) : aR
  const pC = cur ? (Math.abs(cur.c1 - aC) >= Math.abs(cur.c0 - aC) ? cur.c1 : cur.c0) : aC
  if (dr) return extendSelTo(pR + dr, pC)
  if (dc) return extendSelTo(pR, pC + dc)
  return null
}
/* v379：扩选后把**推进端**滚进视口。焦点留在锚点（见 extendSelTo 注释），
   因此没有任何浏览器默认行为会去滚推进端。
   ⚠️ v605 起不再有分页，推进端永远在当前 DOM 里（除非被筛选/「只看有数」隐藏，那时本来就不该滚）。 */
function followEdge(er, ec) {
  /* v379（P0·B-3）修正：扩选时**视口必须跟着推进端走**（否则选区在长、屏幕不动 ＝ 用户以为键盘坏了）。
     🔴 这里**不能**用 `focusCell()` 去顺带滚动 —— 它会 `el.focus()`，而模板上的 `@focus` 是**同步**的
        `onFocusCell` → 第一句就是 `selectCell(r, c)`（无 shift 参数）⇒ 刚扩出的选区被当场清空。
        （这正是旧 `Ctrl+Shift+方向键` 扩选长期失效的同一个坑，见 selectCell 顶部注释。）
     ⚠️ 也**不能**只靠 `keepCellClear()`：它只调 `wrap.scrollTop += …`，而 `.table-wrap` 未必是
        真正的滚动约束者（实测：页面有 2 个 `.table-wrap`，且该容器高度可撑出视口、由窗口滚动）。
        实测症状：Shift+↓×15 后推进端 input 仍在视口下方约 330px。
     ⇒ 用 `scrollIntoView({block:'nearest'})`：它会把**所有**可滚动祖先 + 窗口一起算进去，
        且「已经可见时什么都不做」＝ 逐行推进不会抖。随后的 `keepCellClear` 专门修
        「停在粘性列 / 粘性表头底下」那一档（原生最小滚动解决不了），两者互补、都不是多余的。 */
  nextTick(() => {
    const el = document.querySelector(`input[data-r="${er}"][data-c="${ec}"]`)
    if (!el) return
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    keepCellClear(el)
  })
}
/* v210（需求②的连带缺陷，同批修）：**键盘跳到的格子不能被粘性列 / 粘性表头遮住**。
   🔴 为什么必须显式处理 —— 浏览器原生 focus() 的「滚进视口」是**最小滚动**语义：只把目标格
      送到滚动口的**边缘**就算「已可见」。而本表两处边缘都被粘性元素占据：
        · 左边缘：`.cross-tbl .seq-cell{position:sticky;left:0}`（序号 46px）
                  + `.cross-tbl .frozen{position:sticky;left:0;min-width:200px}`（商品名称）
                  ⇒ 冻结区实测约 250px
        · 上边缘：`.cross-tbl thead th{position:sticky;top:0}`
      浏览器不知道 sticky 会盖住内容 ⇒ 于是「跳过去 = 光标停在冻结列底下」，
      表现是**按了方向键，光标看不见**。这比「没跳」更难排查：格子确实被选中、值也能改，
      但用户看不到，会认为是随机失灵。
   🔴 这条路径是 **v210 新开出来的** —— 改之前方向键在输入框内一律放行，根本不会跳格
      （见 onGridKey 顶部注释），所以老版本不存在这个问题，不能算「历史遗留」。
   ⚠️ 只在**需要时**才滚：已经舒舒服服可见的格子一律不动，否则相邻格之间按方向键会不停抖动。
   ⚠️ 粘性格自身（序号 / 商品名称）**直接跳过**：它按定义永远可见，对它做补偿只会让
      横向滚动条无意义地漂移（按 Home 回首列时表体还停在右边 —— 那才是反直觉的）。 */
function keepCellClear(el) {
  const td = el.closest('td')
  if (td && getComputedStyle(td).position === 'sticky') return
  const wrap = el.closest('.table-wrap')
  if (!wrap) return
  const wr = wrap.getBoundingClientRect()
  /* 冻结区右边界：取本行所有 sticky 格子里最靠右的那个（行内通用，不写死 250px） */
  let leftGuard = wr.left
  const tr = el.closest('tr')
  if (tr) {
    for (const cell of tr.children) {
      if (getComputedStyle(cell).position === 'sticky') {
        const cr = cell.getBoundingClientRect()
        if (cr.right > leftGuard) leftGuard = cr.right
      }
    }
  }
  /* 粘性表头下边界（表头可能是多行，故取最大 bottom） */
  let topGuard = wr.top
  wrap.querySelectorAll('thead th').forEach((th) => {
    if (getComputedStyle(th).position === 'sticky') {
      const hr = th.getBoundingClientRect()
      if (hr.bottom > topGuard) topGuard = hr.bottom
    }
  })
  const M = 6  // 留一点余量，让格子边缘不贴着冻结区
  const r = el.getBoundingClientRect()
  if (r.left < leftGuard + M) wrap.scrollLeft -= (leftGuard + M - r.left)
  else if (r.right > wr.right - M) wrap.scrollLeft += (r.right - (wr.right - M))
  if (r.top < topGuard + M) wrap.scrollTop -= (topGuard + M - r.top)
  else if (r.bottom > wr.bottom - M) wrap.scrollTop += (r.bottom - (wr.bottom - M))
}
/* v845：**本次聚焦后真的打过字**的那个输入框元素。
   `cellTyping` 只能表达「是不是输入态」，表达不了「用户是否已经动了内容」——
   而方向键该移光标还是该跳格，恰好取决于后者（详见 onGridKey 顶部注释）。
   ⚠️ 存**元素引用**而不是行列号：换格后新旧格子行列号可能相同（跳回去），
      元素引用天然唯一，也免了在每条跳格路径上同步清理（focusCell 里顺手清一次即可）。 */
let _typedEl = null
function focusCell(r, c, opts) {
  const doSelect = !opts || opts.select !== false
  /* v210：**所有键盘跳格都走这里**（方向键 / Enter / Tab / Home / End / PageUp·Down / Ctrl+方向键，
     以及 F2 与 Ctrl+Z 后的定位）。故「跳到新格 ⇒ 回到导航态」这条语义在此**统一落定**，
     各调用点不必各写一遍 —— 也让「漏了某条跳格路径没复位」这种错不可能发生。
     🔴 必须写在 nextTick **之前**：下面的 el.focus() 会**同步**触发模板上的 @focus（onFocusCell），
        那里面要读 cellTyping 才能决定「要不要全选」。放到 nextTick 里就晚了一步 ⇒
        用 F2 进输入态时会被 @focus 抢先把内容全选掉（正好把 F2 的语义做反）。 */
  cellTyping.value = !doSelect
  /* v845：换格 ⇒ 新格尚未打过字（否则会沿用上一格的「已键入」⇒ 一进去方向键就跳格）。 */
  _typedEl = null
  /* v666：目标行可能还没挂载（编辑网格分批渲染）⇒ 先把渲染窗口撑到它。
     下面 nextTick 里的 querySelector 是在本次 flush **之后**跑的，所以这里改了
     editRenderCount 就能查到新行；漏了这一行 = 跳到未挂载的行**静默无反应**。 */
  ensureRowsRendered(r)
  nextTick(() => {
    const el = document.querySelector(`input[data-r="${r}"][data-c="${c}"]`)
    if (el) {
      el.focus()
      if (doSelect && el.select) { try { el.select() } catch (e) {} }
      /* 输入态（F2）：光标落到**末尾**，内容不清空 —— Excel 的 F2 就是这个手感。
         ⚠️ 数字输入框上 setSelectionRange 会抛 InvalidStateError（Chrome 至今如此），
            必须 try 包住；失败时保持浏览器默认行为（聚焦即落在末尾），不能让它冒泡中断。 */
      else if (el.setSelectionRange) { try { const n = String(el.value || '').length; el.setSelectionRange(n, n) } catch (e) {} }
      /* v210：跳到的格子若停在粘性列/粘性表头底下（原生 focus 的最小滚动会这样停），
         把它滚出来 —— 否则「按了方向键但光标看不见」。详见 keepCellClear 顶部注释。 */
      keepCellClear(el)
    }
  })
}
// 判断按键是否发生在正在编辑的输入框内（决定该放行给浏览器还是被表格导航拦截）
function isEditingInput(e) {
  const tag = e && e.target && e.target.tagName
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
}
// 键盘导航：Enter 下移 / Shift+Enter 上移 / Tab 右移(到头换下一行) / Shift+Tab 左移 / Esc 取消选中
/* v219 打磨①：整表「已用区域」右下角 —— Ctrl+End 的定位依据。
   行与列**独立**取最大有数据的下标（Excel 同口径）：右下角那一格自己可以是空的。
   ⚠️「空」的判据与全站同源：`'' / null / undefined / 0` 都算空 —— 数量格填 0 表达的就是
      「这一格不报」，把它当有数据会让定位跳到一长串 0 的尾巴上去（等于没跳）。 */
function lastDataPos () {
  const maxR = cross.value.rows.length - 1
  const maxC = visibleCols.value.length + unitCount() - 1
  let lr = -1
  let lc = -1
  for (let i = maxR; i >= 0; i--) {
    for (let j = maxC; j >= 0; j--) {
      const v = readCellVal(i, j)
      if (v === '' || v === null || v === undefined || Number(v) === 0) continue
      if (i > lr) lr = i
      if (j > lc) lc = j
    }
  }
  return { r: lr, c: lc }
}

function onGridKey(e) {
  if (!editMode.value) return
  const editing = isEditingInput(e)
  /* v210（需求②）：方向键 / Home / End / Ctrl+方向键 / PageUp·Down 在**输入态**放行给浏览器（字内移光标），
     在**导航态**则被下面的跳格分支接管 ⇒ 跨单元格跳转。

     🔴 Q21 的老注释（原文保留在此，因为它记录了「为什么当年不敢这么做」）：
        「方向键 / Home / End / Ctrl+方向键 在输入框内一律放行。原实现只对 Delete/Backspace 做了 tag
          判断，方向键没有 —— 导致用户跳格后内容被全选，想按左右键在数字中间改一位，结果直接跳到相邻格
          且新格又被全选，只能整格重输。这是最违背 Excel 心智的手感问题。」
        当年的处置治好了「改一位数字」，但代价是**方向键跳格功能等于不存在**
        （单元格一被选中，焦点必定落在 input 里 ⇒ 这个 return 必然命中 ⇒ 下面所有跳格分支都是死代码）。
        ⇒ v210 把判据从**过粗的「焦点在输入框内」**换成**两态**：`cellTyping` 才是「用户正在改文本」的信号。

     ⚠️ 必须 `&& editing`，不能只判 `cellTyping`：拖框选（onCellOver）会把输入框 blur 掉，
        但 cellTyping 仍是上次的 true ⇒ 只判它会**让拖框选之后方向键整体失效**（不报错、就是不动，
        与「键盘坏了」长得一样）。带上 editing 后，焦点不在输入框里就一律按导航处理，自愈。 */
  /* v845（2026-11-11 用户报障「手动输入一个数据后方向键没反应」）：
     原判据是 `cellTyping && editing` ⇒ 方向键**整族**放行给浏览器。当年的目的是「能在数字中间
     移光标改一位」（见下 Q21 引文），但代价被严重低估：
       · 双击 / 在同一格再点一次 / F2 都会进输入态，而输入态**只能靠键盘跳格或鼠标点别格退出**
         —— 恰恰是方向键失效的那一刻，用户没有别的键盘出路，于是「按了完全没反应」；
       · 数量格内容通常只有 1~3 位，光标在末尾时按 ←→ 无处可移、↑↓ 在单行输入框里天然无效
         ⇒ 视觉上逐字坐实了「方向键坏了」。老板的原话就是「不能移动光标」。
     ⇒ 收窄为**按格分键**放行（单行输入框里这几条严格不损失任何既有能力）：
       · 本格**还没打过字**（刚双击进来想挑候选 / 改一位数字）⇒ 整族照旧放行，
         原生 datalist 候选的 ↑↓ 选择、字内 ←→ 移光标一字不变；
       · 本格**打过字**（用户报障的真实场景：输完数就想走）⇒ ↑↓ 交给下面的跳格分支；
         ←→ 只在光标已顶到行首 / 行尾时才跳格，中间照旧移光标 ⇒ Q21 的「改一位」不复发；
       · Home / End / PageUp / PageDown 永远放行（它们在输入框里有明确语义，且不承担「离开这一格」）。
     ⚠️ 判据是「**这个 input 元素**打过字」（`_typedEl`），不是 `cellTyping`：
        后者在整个输入态期间恒 true，用它判会让上面第一条永远命中、修复完全失效。 */
  const arrowKey = e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight'
  if (cellTyping.value && editing && (e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown')) return
  if (cellTyping.value && editing && arrowKey) {
    if (e.target !== _typedEl) return                      // 还没打字 ⇒ 放行（候选 / 移光标）
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      let s = null, s2 = null
      try { s = e.target.selectionStart; s2 = e.target.selectionEnd } catch (err) {}
      if (s == null || s !== s2) return                    // 有选区（含全选）⇒ 先让浏览器收掉选区
      const len = String(e.target.value == null ? '' : e.target.value).length
      if (e.key === 'ArrowRight' && s < len) return        // 光标还能右移 ⇒ 移光标
      if (e.key === 'ArrowLeft' && s > 0) return           // 光标还能左移 ⇒ 移光标
    }
    /* 其余情形（↑↓ / 已到边界）落到下面的跳格分支 ⇒ 提交本格并移动 */
  }
  // Ctrl+A 在输入框内放行（选中本格文本），非编辑态才是「全选表格」
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    if (editing) return
    e.preventDefault(); selectAll(); return
  }
  const maxC = visibleCols.value.length + unitCount() - 1
  const maxR = cross.value.rows.length - 1
  let { r, c } = selected.value
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
    if (selected.value.r >= 0) { e.preventDefault(); copyRegion() }
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    if (selected.value.r < 0) return
    e.preventDefault()
    const sr = selected.value.r, sc = selected.value.c
    const src = readCellVal(sr, sc)
    let er = sr
    if (selRange.value) er = selRange.value.r1
    else {
      /* Q6：无选区时原实现 er = sr，循环 `ri from sr+1 to sr` 不执行 → 按 Ctrl+D 毫无反应。
         现按 Excel 双击填充柄的行为：向下填到「下一个非空行」之前。 */
      let e2 = sr
      while (e2 + 1 <= maxR) {
        const nv = readCellVal(e2 + 1, sc)
        if (nv === '' || nv === null || nv === undefined || Number(nv) === 0) break
        e2++
      }
      er = e2
    }
    if (er === sr) { toast('请先框选填充范围，或确保下方有连续数据可填充', 'warn'); return }
    snapshot()
    for (let ri = sr + 1; ri <= er; ri++) writeCellVal(ri, sc, src)
    toast(`已向下填充 ${er - sr} 格`, 'ok')
    return
  }
  /* v598（C2）：Ctrl/Cmd+G = 打开跳转框（输行号 / 商品名 / 客户名，回车直达）。
     🔴 同样必须 preventDefault：Cmd+G 是浏览器的「查找下一个」，漏掉会在改单途中弹出
        浏览器查找条 —— 而且它会抢走键盘焦点，用户会以为「表格卡住了」。
     ⚠️ 刻意放在 `editing` 判断**之前**（本分支不判 editing）：在输入框里按 Ctrl+G
        也应该打开跳转框，而不是被浏览器接走。 */
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
    e.preventDefault()
    openJump()
    return
  }
  /* v597（A2）：Ctrl/Cmd+R 向右填充。
     🔴 必须 `preventDefault` —— 这个组合键在浏览器里是**刷新页面**，一旦漏掉，
        用户改单改到一半按下去会把整个未保存的草稿刷掉（比没有这个功能严重得多）。
        所以本分支放在最前面（c/x 之后、delete 之前），且**不判 editing**：
        在输入框里按 Ctrl+R 同样要拦住刷新。 */
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
    e.preventDefault()
    fillRight()
    return
  }
  // Q22：Ctrl/Cmd+X 剪切选区（复制后清空），Excel 基本操作
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
    if (editing) return
    if (selected.value.r < 0) return
    e.preventDefault()
    copyRegion()
    clearRange()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    if (selRange.value) {
      e.preventDefault()
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur()
      batchWrite(readCellVal(selected.value.r, selected.value.c))
    }
    return
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    const tag = e.target && e.target.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return   // 正在编辑输入框，放行删除字符
    if (!selRange.value && selected.value.r < 0) return
    e.preventDefault(); clearRange(); return
  }
  if (selected.value.r < 0) return
  /* v379（P0·B-1/B-2）：**带 Ctrl/Meta 的组合键必须整体让位给下面的专属分支**。
     🔴 旧链条里裸方向键 / Home / End 这几个分支**都没排除 ctrl**，会先一步命中 ⇒
        `Ctrl+End`、`Ctrl+方向键` 整族**永远走不到**（连 `lastDataPos()` 都成了死代码）。
        症状是「按 Ctrl+↓ 只往下一格」—— 像功能没做，其实是**分支顺序**问题。
     ⚠️ 别改成「把 ctrl 分支往上挪」：那要移动 5 个分支，diff 大得多、更容易与并行会话冲突。
     ⚠️ PageUp / PageDown **不在此列**（没有 ctrl 专属分支，不存在可达性问题，保持原行为）。 */
  const navMod = e.ctrlKey || e.metaKey
  if (e.key === 'Enter') {
    e.preventDefault(); r = Math.min(maxR, r + (e.shiftKey ? -1 : 1)); selectCell(r, c); focusCell(r, c)
  } else if (e.key === 'Tab') {
    e.preventDefault(); c = e.shiftKey ? c - 1 : c + 1
    if (c < 0) { c = maxC; r = Math.max(0, r - 1) }
    if (c > maxC) { c = 0; r = Math.min(maxR, r + 1) }
    selectCell(r, c); focusCell(r, c)
  } else if (!navMod && e.key === 'ArrowDown') {
    /* v379（P0·B-3）：Shift+方向键 = **从锚点扩选**（Excel 最核心的选区手势）。
       此前四个 Arrow 分支**都不判 shiftKey** ⇒ Shift+↓ 只是移动一格、选区不长大，
       而 Ctrl+Shift+↓ 却"看起来有" —— 同族不一致，用户会以为键盘坏了。
       ⚠️ 扩选走 extendSel + followEdge，**不能**跟普通移动共用 selectCell/focusCell：
          focusCell 会把选区的锚点重置掉（见 extendSelTo 顶部注释）。 */
    e.preventDefault()
    if (e.shiftKey) { const m = extendSel(1, 0); if (m) followEdge(m.r, m.c) }
    else { r = Math.min(maxR, r + 1); selectCell(r, c); focusCell(r, c) }
  } else if (!navMod && e.key === 'ArrowUp') {
    e.preventDefault()
    if (e.shiftKey) { const m = extendSel(-1, 0); if (m) followEdge(m.r, m.c) }
    else { r = Math.max(0, r - 1); selectCell(r, c); focusCell(r, c) }
  } else if (!navMod && e.key === 'ArrowRight') {
    e.preventDefault()
    if (e.shiftKey) { const m = extendSel(0, 1); if (m) followEdge(m.r, m.c) }
    else { c = Math.min(maxC, c + 1); selectCell(r, c); focusCell(r, c) }
  } else if (!navMod && e.key === 'ArrowLeft') {
    e.preventDefault()
    if (e.shiftKey) { const m = extendSel(0, -1); if (m) followEdge(m.r, m.c) }
    else { c = Math.max(0, c - 1); selectCell(r, c); focusCell(r, c) }
  } else if (e.key === 'F2') {
    /* v210：F2 = 进入**输入态**（Excel 同款：光标落末尾、内容保留）。
       原实现是 { select: true } = 全选，与「单击」完全等价 ⇒ 用户按 F2 想改一位数字，
       得到的是整格替换，等于这个键**白给**。 */
    e.preventDefault(); focusCell(r, c, { select: false })
  } else if (e.key === 'Escape') {
    if (errListOpen.value) { errListOpen.value = false; return }
    /* v602：Esc = **放弃本格修改**（还原成「进这一格那一刻」的值）。用户拍板的行为变更。
       🔴🔴 判据是「当前值 ≠ 进格前的值」，**不能只看 `cellTyping`**：
          单击进格的其实是**导航态**（v590 的"单击即全选"，cellTyping=false），用户点一下就键入，
          视觉上整格就是输入框 —— 只看 cellTyping 的话这条路按 Esc 会直接掉到 clearSel，
          「改 99 → Esc 还是 99、连 toast 都没有」。真机首轮就是这么挂的。
          所以两种态都要认：只要「这一格有未提交的改动」就还原。
       🔴 还原源是 `_pendingCell.rawOld`（进格时抓的**原始存储值**），不是 readCellVal ——
          后者对数量列是 `|| 0`，空格子会被还原成 0（界面 · 变 0，保存还真写 0）。
       🔴 还原后**不需要**调 onCellChange：它拿 `_pendingCell.old` 与当前值比，还原后两者相等
          ⇒ 本来就直接 return。而且这次改动从头到尾没触发过 `change`，撤销栈里不该多出
          一条「改了又改回来」的空记录。
       🔴 只在「当前格 = 待提交格」时还原：拖框选 / 键盘跳格后 `_pendingCell` 可能指向别处，
          那时按 Esc 只是退出/取消，绝不越界改别人。
       ⚠️ 位置：放在 `errListOpen` 之后、蚂蚁线之前 —— 有**未提交改动**时它是最该被撤的东西，
          比"取消复制"更贴近用户此刻的诉求（Excel 里改到一半按 Esc 也是先撤改动）。
       ⚠️ v210 曾刻意不回退（怕"改到一半按 Esc"变静默丢数据）。现在做回退的前提有两条：
          ① 有 toast 明确告知；② 只作用于「还没提交的这一格」。Tab 走过的改动仍归「回退」/ Ctrl+Z。
       ⚠️ 同步写一次 DOM value：`rw[key]` 变化的 patch 在微任务里，而紧随的 focusCell().select()
          在 nextTick —— 不显式写这一步，极端情况下会先选中旧文本再被覆盖。 */
    const pend = _pendingCell
    if (pend && pend.r === r && pend.c === c) {
      const cur = rawCellVal(r, c)
      if (String(cur ?? '') !== String(pend.rawOld ?? '')) {
        restoreCellRaw(r, c, pend.rawOld)
        /* v1038：Esc 放弃本格修改时，加减单的「自动/手工」标记也要一起还原（进格时抓的快照）。 */
        if (c === C_EXTRA_INPUT.value && cross.value.rows[r]) cross.value.rows[r].extraSource = pend.rawExtraSrc || ''
        if (e.target && e.target.tagName === 'INPUT') e.target.value = pend.rawOld == null ? '' : String(pend.rawOld)
        toast('已放弃本格修改', 'info')
        cellTyping.value = false
        /* 留在这一格（保持全选，与"单击后想直接重打"的手感一致）；再按一次 Esc 才取消选中。 */
        focusCell(r, c, { select: true })
        return
      }
    }
    if (cellTyping.value) { cellTyping.value = false; focusCell(r, c, { select: true }); return }
    /* v597（A1）：**有蚂蚁线时 Esc 先取消复制**（Excel 同款），且**不清选区** ——
       用户按 Esc 十有八九是「刚才复制错了」，顺手把辛苦框的选区一起清掉更烦。
       ⚠️ 必须放在 `cellTyping` 分支**之后**：输入态按 Esc 的第一诉求永远是"退出输入"，
          若在这里先吃掉事件，用户会发现 Esc 突然不退出输入了。
       ⚠️ 也放在 `errListOpen` 之后：浮动清单是模态感更强的层，先关它。 */
    if (copyMark.value) { clearCopyMark(); toast('已取消复制', 'info'); return }
    /* v377：Esc 是行 / 列轴唯一的**显式**退出键，必须连轴一起复位 ——
       只清 selected 会让「整行还亮着、右键却已是单元格菜单」（错位态）。
       ⚠️ 别把上面这句读成「只有 Esc 能退出」：方向键 / Home / End / PageUp·Down / Ctrl+A
          都会经 selectCell / selectAll 回到单元格轴，那是**隐式**退出，同样有效。
          这里必须显式处理的是「用户什么都没选中、只想把高亮清干净」这条路。 */
    clearSel()
    selected.value = { r: -1, c: -1 }
  /* ---- Q22：补齐大表定位快捷键（428 行只靠滚轮找商品效率极低） ---- */
  } else if (!navMod && e.key === 'Home') {
    /* v379（B-1/B-4）：`!navMod` 是 Ctrl+Home 可达的前提（旧写法被这一支抢走 ⇒ 见 navMod 注释）；
       Shift+Home = 扩选到行首（Excel 同款，与 Shift+方向键共用 extendSelTo）。 */
    e.preventDefault()
    if (e.shiftKey) { const m = extendSelTo(r, 0); if (m) followEdge(m.r, m.c) }
    else { c = 0; selectCell(r, c); focusCell(r, c) }
  } else if (!navMod && e.key === 'End') {
    e.preventDefault()
    if (e.shiftKey) { const m = extendSelTo(r, maxC); if (m) followEdge(m.r, m.c) }
    else { c = maxC; selectCell(r, c); focusCell(r, c) }
  } else if (e.key === 'PageDown') {
    e.preventDefault(); r = Math.min(maxR, r + 20); selectCell(r, c); focusCell(r, c)
  } else if (e.key === 'PageUp') {
    e.preventDefault(); r = Math.max(0, r - 20); selectCell(r, c); focusCell(r, c)
  } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowDown') {
    // 跳到当前列连续数据的最后一行（遇空行停），Excel 同款
    e.preventDefault()
    let nr = r
    while (nr + 1 <= maxR) {
      const nv = readCellVal(nr + 1, c)
      if (nv === '' || nv === null || nv === undefined || Number(nv) === 0) break
      nr++
    }
    /* v219 打磨③：Ctrl+**Shift**+方向键 = 从当前格**扩展选区**到连续数据边界（Excel 同款）。
       此前只支持不带 Shift 的跳转 ⇒ 要选一整片连续行只能鼠标拖，428 行表里极易拖过头。 */
    /* v379（B-3 同族）：扩选改走 extendSelTo + followEdge ——
       原写法 `selectCell(nr,c,true)` 紧跟 `focusCell(nr,c)`，焦点**同步**触发
       onFocusCell → 无参 selectCell ⇒ selRange 当场被清空，**扩选等于没做**（只是活动格动了）。 */
    if (e.shiftKey) { const m = extendSelTo(nr, c); if (m) followEdge(m.r, m.c) }
    else { selectCell(nr, c); focusCell(nr, c) }
  } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp') {
    e.preventDefault()
    let nr = r
    while (nr - 1 >= 0) {
      const nv = readCellVal(nr - 1, c)
      if (nv === '' || nv === null || nv === undefined || Number(nv) === 0) break
      nr--
    }
    if (e.shiftKey) { const m = extendSelTo(nr, c); if (m) followEdge(m.r, m.c) }
    else { selectCell(nr, c); focusCell(nr, c) }
  } else if ((e.ctrlKey || e.metaKey) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    /* 补齐 Ctrl+左右：原先**只有上下两个方向**，左右没实现 ⇒ 按下去毫无反应，
       与「键盘坏了」长得完全一样（不报错、就是不动）。语义与上下同源：
       跳到本行连续数据的最后一格 / 第一格（遇空格停）。 */
    e.preventDefault()
    const step = e.key === 'ArrowRight' ? 1 : -1
    let nc = c
    while (nc + step >= 0 && nc + step <= maxC) {
      const nv = readCellVal(r, nc + step)
      if (nv === '' || nv === null || nv === undefined || Number(nv) === 0) break
      nc += step
    }
    if (e.shiftKey) { const m = extendSelTo(r, nc); if (m) followEdge(m.r, m.c) }
    else { selectCell(r, nc); focusCell(r, nc) }
  } else if ((e.ctrlKey || e.metaKey) && e.key === 'Home') {
    /* v379（P0·B-1）：Ctrl+Home = 回整表左上角（Excel 同款）。
       旧实现**只有裸 Home**（= 本行首列），而那个分支没排除 ctrl ⇒ 按 Ctrl+Home 得到的是
       「本行第 1 格」，用户以为跳到了表头。与 B-2（Ctrl+End 不可达）同根：**分支顺序**。 */
    e.preventDefault()
    if (e.shiftKey) { const m = extendSelTo(0, 0); if (m) followEdge(m.r, m.c) }
    else { selectCell(0, 0); focusCell(0, 0) }
  } else if ((e.ctrlKey || e.metaKey) && e.key === 'End') {
    /* v219 打磨①：跳到**最后一处有数据**的格（Excel 的 Ctrl+End）。
       与 Ctrl+方向键的区别：后者只在本列/本行的**连续**数据里走、遇空格就停；
       本键**跨空行空列**，直接定位整张表已用区域的右下角 —— 428 行表里找最后一行报单
       不必滚到底。⚠️ 行列**独立**取最大值（Excel 同口径），不要求右下角那一格自己非空。 */
    e.preventDefault()
    const p = lastDataPos()
    if (p.r < 0) { toast('当前表格还没有填入任何数据', 'warn'); return }
    /* v379（B-5）：Ctrl+Shift+End = 从锚点扩选到已用区右下角（Excel 同款）——
       与 Ctrl+Shift+方向键 共用 extendSelTo + followEdge。 */
    if (e.shiftKey) { const m = extendSelTo(p.r, p.c); if (m) followEdge(m.r, m.c) }
    else { selectCell(p.r, p.c); focusCell(p.r, p.c) }
  }
}
// 右键上下文菜单（插入/删除行、插入/删除列、清空内容）
function openCtx(e, r, c, type) {
  hdrCtx.value.show = false
  // 若右键位置已在当前选区内，保留选区（便于右键复制整片）；否则重置为单格
  const sr = selRange.value
  if (!sr || r < sr.r0 || r > sr.r1 || c < sr.c0 || c > sr.c1) selectCell(r, c)
  let key = '', ui = -1, deletable = false
  if (type === 'master') {
    const col = visibleCols.value[c]
    key = col ? col.key : ''; deletable = col ? !!col.deletable : false
  } else if (type === 'qty') {
    ui = c - visibleCols.value.length
  }
  ctx.value = { show: true, x: e.clientX, y: e.clientY, top: e.clientY, r, c, type, key, ui, deletable }
  fitCtxMenu()
}
/* v212（P2-3）：右键菜单的**内联子模式**。原菜单是纯按钮列表（点一下即关），
   而「批量填入相同值」需要一个输入框 —— 照 hdrCtx.mode 的既有范式加一层模式，
   而不是弹 window.prompt（prompt 会阻塞渲染线程、样式不可控、移动端体验差）。
   ⚠️ `ctxFillVal` 必须在 `closeCtx()` 里清空：菜单是复用的，残留上次输入会让
      第二次打开时输入框里躺着旧数字，用户以为「它默认就是这个值」。 */
const ctxMode = ref('menu')   // 'menu' | 'fill'
const ctxFillVal = ref('')
const ctxFillInput = ref(null)
function openCtxFill() {
  ctxMode.value = 'fill'
  ctxFillVal.value = ''
  /* 进子模式即聚焦（v-focus 指令只跑 mounted 一次，而这里只是模式切换、节点已存在
     ⇒ 必须手动 focus）。try 包住：聚焦失败不该中断右键菜单本身。 */
  nextTick(() => { try { if (ctxFillInput.value) ctxFillInput.value.focus() } catch (e) {} })
}
/* 把输入框里的值铺到整个选区 —— 与 Ctrl+Enter **同一个写入口**（batchWrite）。
   🔴 刻意复用而不是另写一份循环：`Ctrl+Enter` 那条路径已被生产验证（含只读列跳过、
      数值净化、快照入栈、提示文案），另写一份就是「同一条规则两处实现」的经典开局。
   ⚠️ **空值一律拒**：留空点「填入」如果被当成「清空选区」执行，用户会在毫不知情下删掉
      一整片数据（清空有它自己的入口 Delete / 「清空选区」，两者语义必须分开）。 */
function fillSelectionWith(raw) {
  const sr = selRange.value
  if (!sr) { toast('请先框选要填充的区域，再执行批量填入', 'warn'); return }
  const s = String(raw == null ? '' : raw).trim()
  if (s === '') { toast('请输入要填入的值（清空选区请用 Delete 或「清空选区」）', 'warn'); return }
  batchWrite(parseNumInput(s))
}
function applyCtxBatchFill() { const v = ctxFillVal.value; closeCtx(); fillSelectionWith(v) }
function applySelFill() { fillSelectionWith(ctxFillVal.value) }
function closeCtx() { ctxMode.value = 'menu'; ctxFillVal.value = ''; ctx.value.show = false }
// 表体任意位置右键统一入口（table 级冒泡）：
//  - 数据格（td[data-r][data-c]）→ 单元格菜单（master/qty）
//  - 行号 / 只读计算列（仅 data-r）→ 行菜单（含「删除选中行」，v885 起也是删行的唯一入口族）
function onTbCtx(e) {
  if (!editMode.value) return
  const t = e.target
  const td = t && t.closest ? t.closest('td') : null
  if (!td) return
  const tr = td.parentElement
  if (!tr || !tr.parentElement || tr.parentElement.tagName !== 'TBODY') return  // 表头/合计行走 hdrCtx 或忽略
  const rAttr = td.getAttribute('data-r')
  if (rAttr == null) return
  const ri = parseInt(rAttr, 10)
  if (Number.isNaN(ri) || !cross.value.rows[ri]) return
  const cAttr = td.getAttribute('data-c')
  /* 🔴 v861：`data-c` 不一定挂在 `<td>` 上 —— 两个计算输入列（加单 / 单价）是挂在**格内 `<input>`** 上
     （哨兵列号 `C_EXTRA_INPUT` / `C_PRICE_INPUT`，见 ForecastRow 的 `.calc.extra` / `.calc.price`）。
     只读 td 属性会拿到 null ⇒ 被下面 `ci < 0` 那条判成「非输入格」推给行菜单
     ⇒ 这两列右键**没有「粘贴」**（用户实际碰到的就是这一条）。
     回退顺序：`td[data-c]` → 格内 `input[data-c]`。 */
  let ci = cAttr != null ? parseInt(cAttr, 10) : SEQ_CI
  if (cAttr == null && t && t.closest) {
    const inp = t.closest('input[data-c]')
    if (inp) { const a = inp.getAttribute('data-c'); if (a != null) ci = parseInt(a, 10) }
  }
  /* ================= v377 右键路由（唯一判定处）=================
     <th> 表头                     → 列菜单（hdrCtx），本函数不参与
     ① 列轴选中 且 该格在列区间内   → 列菜单（同一个 hdrCtx，只是锚在表体）
     ② 行轴选中 且 该行在行区间内   → 行菜单
     ③ 非输入格（行号 / 只读计算列）→ 行菜单（并把选区迁到该行）
     ④ 其余                        → 原有单元格菜单
     注：列轴下点「非输入格」仍走列菜单（①优先），否则同一屏里「选中整列后右键」
     会因为点到的格子类型不同而弹出两个不同菜单，用户完全猜不到规律。 */
  if (ci >= 0 && selAxis.value === 'col' && inColSpan(ci)) { openHdrCtxAt(e, ci); return }
  if (selAxis.value === 'row' && inRowSpan(ri)) { openRowCtx(e, ri, ci); return }
  if (ci < 0 || !isInputColIdx(ci)) { openRowCtx(e, ri, ci); return }
  openCtx(e, ri, ci, ci < visibleCols.value.length ? 'master' : 'qty')
}
/* v377：原「表体级菜单」入口 openBodyCtx 已被 openRowCtx 取代 —— 行号 / 只读列
   右键现在都归行轴菜单（带整行选中语义），不再需要一个「什么都不选」的空壳菜单。
   删除而不是留着：留一个没有调用点的入口，下次改菜单时很容易误以为它还在生效。 */
// 右键菜单「复制选区」：关闭菜单后复制当前选区（保留拖选区域）
function ctxCopy() { closeCtx(); copyRegion() }
// 右键菜单「粘贴」：以右键单元格为锚点，读取系统剪贴板并区块填充（自动进撤销栈）
async function ctxPaste() {
  const ar = ctx.value.r, ac = ctx.value.c
  closeCtx()
  selected.value = { r: ar, c: ac }
  selRange.value = null
  let text = ''
  try {
    if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText()
    else if (window.clipboardData && window.clipboardData.getData) text = window.clipboardData.getData('Text')
  } catch (e) {
    toast('无法读取剪贴板，请改用 Ctrl+V 粘贴', 'warn')
    return
  }
  if (!text || !text.trim()) { toast('剪贴板为空', 'warn'); return }
  pasteRegion(text)
}
function ctxInsertRow(above) {
  snapshot()
  /* v859：插入位置必须夹在 [0, 行数] 内 —— 右键可能落在 -1（表头/空白）或已被筛选/删除
     改过的旧下标上；越界时 splice 会静默追加到末尾，随后 afterRowInserted 取不到行 ⇒ 又是"没反应"。 */
  const raw = above ? Number(ctx.value.r) : Number(ctx.value.r) + 1
  const at = Math.max(0, Math.min(Number.isFinite(raw) ? raw : cross.value.rows.length, cross.value.rows.length))
  cross.value.rows.splice(at, 0, blankRow())
  closeCtx()
  /* v859：原实现到此为止（不聚焦/不滚动/不标 _new）⇒ 用户「看不到光标」。
     收尾统一走 afterRowInserted（与工具条「补录商品」同一份实现）。 */
  afterRowInserted(at)
}
/* v377：删除行为**行轴感知** —— 在行选区里右键就删整段（一次 snapshot = 一次撤销可回），
   否则仍是原来的「删这一行」。看不见的行（被筛选隐藏的）也在这个区间里，删了就删了，
   所以**必须报出行数**，不能让它悄悄发生；否则用户会拿「有 104 行被筛选隐藏」
   去翻一个根本没开的筛选（v377 修）。v605：分页已删，「不在本页」这一类不再存在。 */
function ctxDeleteRow() {
  const rows = ctxRows.value
  if (!rows.length) { closeCtx(); return }
  const filtered = ctxRowFiltered.value
  snapshot()
  for (let i = rows.length - 1; i >= 0; i--) cross.value.rows.splice(rows[i], 1)
  clearSel()
  closeCtx()
  const why = []
  if (filtered) why.push(`${filtered} 行已筛选隐藏`)
  toast(why.length ? `已删除 ${rows.length} 行（含 ${why.join('、')}）` : `已删除 ${rows.length} 行`, 'ok')
}
function ctxInsertCol(left) {
  if (ctx.value.type !== 'qty') return
  snapshot()
  const ui = ctx.value.ui
  const at = left ? ui : ui + 1
  let base = unitCount() + 1, i = 1, name = '新客户' + base
  while (cross.value.units.find(u => u.name === name)) { name = '新客户' + (base + i++); }
  cross.value.units.splice(at, 0, { name, role: '' })
  cross.value.rows.forEach(rw => { if (!(name in rw.qtyByUnit)) rw.qtyByUnit[name] = 0 })
  closeCtx()
  /* v654：与表头「＋」同手感 —— 插入后光标直接落在新列第一格（列名可事后在表头改）。 */
  const colIdx = visibleCols.value.length + at
  nextTick(() => focusNewCol(colIdx))
}
/* v653：主档单元格右键「插入列」→ 复用**表头的插入列内联表单**（同一份输入 UI 与落库逻辑），
   不写第二套 —— 避免"两处输入框/两套落库漂移"这种本仓反复踩过的坑。 */
function ctxOpenHdrInsert(left) {
  const { key, x, y } = ctx.value
  closeCtx()
  hdrCtx.value = { show: true, x, y, key, type: 'master', ui: -1, mode: 'add' }
  hdrAddName.value = ''
  hdrAddType.value = 'text'
  hdrAddSide.value = left ? 'left' : 'right'
  nextTick(() => { if (hdrAddInput.value) hdrAddInput.value.focus() })
}
function ctxDeleteCol() {
  if (ctx.value.type === 'qty') { snapshot(); delCol(ctx.value.ui) }
  else if (ctx.value.type === 'master' && ctx.value.deletable) { snapshot(); deleteMasterCol(ctx.value.key) }
  closeCtx()
}
// 右键「清空」：右键落在现有选区上（或表体空白且已有选区）→ 清空整个选区；否则清空该单元格
function ctxClear() {
  const { r, c, type, key, ui } = ctx.value
  closeCtx()
  const sr = selRange.value
  const inSel = !!(sr && c >= 0 && r >= sr.r0 && r <= sr.r1 && c >= sr.c0 && c <= sr.c1)
  /* v377：type === 'row'（行轴菜单）也走 clearRange —— 行区间就是选区，
     清空语义与「清空选区」完全同源，不为它写第二条清空实现。 */
  if (sr && (inSel || type === 'body' || type === 'row')) { clearRange(); return }   // clearRange 自带 snapshot + 撤销
  if (type === 'body' || type === 'row') { toast('请先框选区域或点「全选编辑区域」，再执行清空', 'warn'); return }
  if (r < 0) return
  /* v184：只读列（edit:'ro'，目前是「到货周期」）**不接受清空**。
     本函数是**绕过 writeCellVal 的第二条写路径**（直接 `rw[key] = ''`）⇒ 只在
     writeCellVal 里加闸门不够：右键「清空此单元格」会把 rw.arrival_lead_days 置空，
     界面立刻显示「—」，但网格保存的字段白名单里没有 arrival_lead_days ⇒ 一刷新又变回 +3天。
     「清了会自己回来」比「清不动」更糟 —— 用户会以为系统在丢数据。
     故与 toggleCol / quickHide / hdrFreezeCol 同一处理：显式提示 + 不做，并说清该去哪改。
     🔴 v184b：提示语必须指向**真实存在**的改法 —— 此前只说「由预报导入决定」，
        而现在是两个写入口（导入 / 商品档案），用户拿到的应是「去哪能改」而不是「不能改」。 */
  if (type === 'master' && visibleCols.value[c] && visibleCols.value[c].edit === 'ro') {
    toast('「' + (visibleCols.value[c].label || key) + '」在网格里只读；要改请到「商品档案」页点该商品的到货周期格（或走预报导入）', 'warn')
    return
  }
  snapshot()
  const rw = cross.value.rows[r]
  if (rw) {
    /* v377：`cross.value.units[ui]` 对哨兵列（加单 / 单价）**不存在** ⇒ 旧写法在这里
       直接抛 TypeError（右键那两格 → 清空此单元格 = 崩）。改为先取再判，
       并给哨兵列真正的清空语义。 */
    if (type === 'qty') { const u = cross.value.units[ui]; if (u) rw.qtyByUnit[u.name] = 0 }
    else if (type === 'master') rw[key] = (visibleCols.value[c] && visibleCols.value[c].edit === 'num') ? 0 : ''
    else { const ck = calcInputKey(c); if (ck) rw[ck] = '' }
  }
}
// 右键「全选编辑区域」：选中主档可编辑列 + 各报单单元数量列的整块矩形（等价 Ctrl+A）
function ctxSelectAll() {
  closeCtx()
  const mr = cross.value.rows.length - 1
  const mc = visibleCols.value.length + unitCount() - 1
  if (mr < 0 || mc < 0) { toast('表格暂无数据，可先「补录商品」或粘贴导入', 'warn'); return }
  selectAll()
  toast(`已全选 ${mr + 1} 行 × ${mc + 1} 列编辑区 — 可 Ctrl+C 复制 / Delete 清空，或在本菜单选「复制选区 / 清空选区」`, 'ok')
}
// 右键「按安全库存补齐」：把当前数字格填到该商品的安全库存
function ctxFillSafety() {
  snapshot()
  const { r, type, key, ui } = ctx.value
  const rw = cross.value.rows[r]
  if (rw) {
    const tgt = Number(rw.safety_stock) || 0
    if (type === 'qty') rw.qtyByUnit[cross.value.units[ui].name] = tgt
    else if (type === 'master') rw[key] = tgt
  }
  closeCtx()
  toast('已按安全库存补齐', 'ok')
}
// 右键「查看商品档案」：打开只读弹层
function ctxViewProfile() {
  const r = ctx.value.r
  const rw = cross.value.rows[r]
  if (rw) prodProfile.value = rw
  closeCtx()
}
// 右键「复制此行到下方」：克隆整行作为新行（product_id 置 0 避免重复主键），可撤销
function ctxCopyRow() {
  snapshot()
  const at = ctx.value.r + 1
  const src = cross.value.rows[ctx.value.r]
  if (src) {
    const nr = clone(src)
    nr.product_id = 0
    cross.value.rows.splice(at, 0, nr)
  }
  closeCtx()
  toast('已复制此行到下方', 'ok')
}
// 右键「导出选中行」：把选区（或当前行）导出为 xlsx
function ctxExportSel() {
  closeCtx()
  const sr = selRange.value
  let rows, seq0 = 1
  if (sr) { rows = cross.value.rows.slice(sr.r0, sr.r1 + 1); seq0 = sr.r0 + 1 }
  else { const rw = cross.value.rows[ctx.value.r]; rows = rw ? [rw] : [] }
  if (!rows.length) { toast('没有可导出的行', 'warn'); return }
  // v703：buildXlsx 收 [{r, seq}] —— 序号取选区在原表里的真实行号，不是 1 起重新数
  buildXlsx(rows.map((r, i) => ({ r, seq: seq0 + i })), `${(cross.value.period && cross.value.period.name) || '预报单'}_选中${rows.length}行`)
  toast('已导出选中行', 'ok')
}
// 工具栏「导出」：导出当前预报订单汇总表（v703：行序与列序**与屏幕完全同源**，见 screenRowItems）
function exportAllXlsx() {
  const items = screenRowItems()
  if (!items.length) { toast('没有可导出的数据', 'warn'); return }
  buildXlsx(items, `${(cross.value.period && cross.value.period.name) || '预报单'}_汇总`)
  // 报出行数：导出与屏幕不同集合时，这是用户唯一能自查的数
  toast(`已导出 ${items.length} 行（与屏幕同序）`, 'ok')
}
// 舟谱导入模板生成下载（导出下拉三项）：窗口=当前选中期次 order_start~order_end，后端确定性生成（不依赖 LLM）
const zhoupuBusy = ref('')
async function zhoupuGen(tid) {
  const p = currentPeriod.value
  if (!p) { toast('请先在期次下拉选择要导出的报单期次', 'warn'); return }
  const LAB = { 'zhoupu-pickup': '自提订单', 'zhoupu-transfer': '调拨订单', 'zhoupu-all': '合并包' }
  const lab = LAB[tid] || tid
  zhoupuBusy.value = tid
  try {
    /* v844（2026-11-11 报障）：品牌筛选此前**只是显示过滤** —— `brandSelSet` 仅参与
       `rowBaseShown`，舟谱导出从没收到过它 ⇒ 用户筛了「新希望」，模板照样出全部品牌。
       这里把当前选中的品牌一并传给后端（后端按 `products.brand` 过滤，与 `rowBrand` 同源）。
       · 空数组 = 不过滤，与改动前行为逐字一致；
       · 必须**在发请求这一刻取快照**（`[...brandSel.value]`）：请求是异步的，
         若传 ref 本身，用户在等待期间改勾选会让「导出的品牌」与「屏幕上的品牌」对不上。 */
    const _brands = Array.isArray(brandSel.value) ? [...brandSel.value] : []
    const r = await forecastApi.zhoupuGenerate(tid, {
      start: p.order_start || '', end: p.order_end || '', brands: _brands,
    })
    const url = URL.createObjectURL(r.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = r.fname || `舟谱${lab}导入模板.xlsx`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    // v665：分批导出时，「第几批 / 用了哪段单号」是唯一能跟舟谱里那批单对上的凭据，
    //   必须当场说给用户；同内容重复下载（复用原号段）也要点明，否则他会以为每次都吃了新号。
    // 🔴 整段包 try：文件**已经下载成功**了，提示文案绝不能因为解析头部出错而把流程
    //   打到 catch 里变成「提示失败」—— 那会让用户以为没导出来，重新点一次。
    let _info = ''
    try {
      const _pick = (k) => { const m = (r.batch || '').match(new RegExp(k + '=(\\d+)')); return m ? Number(m[1]) : 0 }
      const _seqOf = (k) => {
        const hit = String(r.seq || '').split(';').map(s => s.split('=')).find(x => x[0] === k)
        return (hit && hit[1] && hit[1] !== '-') ? hit[1].replace(/^(\d+)-(\d+)$/, '$1–$2') : ''
      }
      const _bzt = _pick('ZT'), _bdb = _pick('DB')
      const bits = []
      if (_bzt) bits.push(`自提第 ${_bzt} 批`)
      if (_bdb && tid !== 'zhoupu-pickup') bits.push(`调拨第 ${_bdb} 批`)
      const _szt = _seqOf('ZT')
      if (_szt) bits.push(`自提单号 ${_szt}`)
      if (r.rows && tid !== 'zhoupu-all') bits.push(`${r.rows} 行`)
      if (r.reuse) bits.push('内容同上次，沿用原号段')
      if (bits.length) _info = '（' + bits.join(' · ') + '）'
    } catch (e) { _info = '' }
    toast(`已下载${lab}导入文件${_info}`, 'ok')
    if (r.warnings) toast(`提示：${r.warnings}`, 'warn')
    exportMenuOpen.value = false
  } catch (e) {
    toast(e.message || `生成${lab}导入文件失败`, 'err')
  } finally { zhoupuBusy.value = '' }
}
// 表头右键：打开列操作菜单
function openHdrCtx(e, key, type, ui = -1) {
  ctx.value.show = false
  hdrCtx.value = { show: true, x: e.clientX, y: e.clientY, key, type,
    ui: ui < 0 ? (type === 'qty' ? cross.value.units.findIndex(u => u.name === key) : -1) : ui,
    mode: 'menu' }
}
function closeHdrCtx() { hdrCtx.value.show = false; hdrCtx.value.mode = 'menu' }
/* v740：只读态菜单里的「去改单」入口。走 enterEdit 本身（不另起一套进编辑逻辑）——
   期次已关闭 / 无权限 / 无开放期次这些闸门都由它自己 toast 说明，这里不要重复判断，
   否则两处判据迟早漂移（一半能进、一半不能，用户完全猜不到规律）。 */
function hdrGoEditForStructural () {
  closeHdrCtx()
  if (!editMode.value) enterEdit()
}
/* v874：查看态右键「新增一列…」—— 接住被移除的查看态列头 ＋ 按钮。
   🔴 单一实现纪律：**不另写**一套「先进改单再弹表单」，直接复用 quickAddCol ——
      期次闸门 / 权限闸门 / 内联新增表单 / 插入后聚焦新列全走同一条链，两处不会漂移。
   传菜单项的点击坐标（菜单本身已在视口内，重开的内联表单不会被屏幕边缘切掉）；
   极端情况（无事件对象）退回菜单自身坐标。 */
function hdrAddColFromCtx (e) {
  const { key, type, x, y } = hdrCtx.value
  quickAddCol(e && Number.isFinite(e.clientX) ? e : { clientX: x, clientY: y }, key, type)
}
/* ===== v666 → v875：Excel 式筛选面板（两态列头漏斗已移除，统一由右键「筛选…」进入，只有一份 UI） =====
   面板内三件事：值清单多选（含搜索、全选、清空、空白项）+ 条件筛选（包含/等于/大于/介于…，二级折叠）。
   v667：**勾选即生效**（Excel 交互，无「应用」按钮），条件区仍要填值后确认。
   `fxOp === 'in'` 时值清单生效，选了任何条件运算符则值清单让位（Excel 同语义：值是「∈」，条件是判据）。 */
const fxKey = ref(''), fxType = ref('master')
const fxOp = ref('in')
const fxVals = ref([])        // 本列全部可选值（含 CF_BLANK 哨兵，排在最后）
const fxChecked = ref([])
const fxSearch = ref('')
const fxA = ref(''), fxB = ref('')
const fxCondOpen = ref(false)     // v667：条件筛选二级区是否展开
const fxNumOps = computed(() => ['gt', 'gte', 'lt', 'lte', 'between'].includes(fxOp.value))
// 值清单按搜索词过滤（只影响显示，不影响已勾选集合）
const fxValsShown = computed(() => {
  const q = fxSearch.value.trim().toLowerCase()
  if (!q) return fxVals.value
  return fxVals.value.filter(v => (v === CF_BLANK ? '(空白)' : v).toLowerCase().includes(q))
})
// 值清单里的显示文本：空值哨兵在界面上写「（空白）」（Excel 同名），其余原样
function fxLabel(v) { return v === CF_BLANK ? '（空白）' : v }
function fxInit(key, type) {
  const f = cfGet(key, type)
  fxKey.value = key
  fxType.value = type
  // 该列可选值：取全部活跃行（不受其它列筛选影响 —— Excel 也是「这一列有哪些值」的静态清单）
  const set = new Set()
  liveRows.value.forEach(r => {
    const v = cfRowVal(r, { key, type })
    set.add(v)
  })
  // v666：纯数字列按**数值**排（Excel 同感）。按字符串排会把 100 排在 24 前面，值清单一乱，
  //   用户找「24」得翻半天 —— 这是筛选面板最高频的交互，值得这一行判断。
  const allNum = Array.from(set).every(v => v === '' || /^-?\d+(\.\d+)?$/.test(v))
  const vals = Array.from(set).sort((a, b) => allNum ? (Number(a) || 0) - (Number(b) || 0) : a.localeCompare(b, 'zh'))
  const blankAt = vals.indexOf('')
  if (blankAt >= 0) { vals.splice(blankAt, 1); vals.push(CF_BLANK) }   // 空值固定排最后，与 Excel 一致
  fxVals.value = vals
  fxOp.value = f ? f.op : 'in'
  /* v667：重开面板必须把**已生效的筛选**还原成勾选状态，而不是一律「全选」——
     这就是「关闭后保留已选状态」的落点：状态存在 colFilters 里（不是面板临时 state），
     面板关掉/切到别的列再回来，勾选与结果都还在。`values: []`（一个都不勾）也如实还原成空勾。 */
  fxChecked.value = f && f.op === 'in' ? (f.values || []).slice() : vals.slice()
  fxA.value = f ? (f.a ?? '') : ''
  fxB.value = f ? (f.b ?? '') : ''
  fxSearch.value = ''
  fxCondOpen.value = !!(f && f.op !== 'in')   // 条件型筛选打开面板时先展开，否则用户看不到「为什么筛成这样」
}
function fxAllOn() { return fxChecked.value.length === fxVals.value.length }
/* v705（合并）：`SelectAllCheckbox` 的 `@toggle` 直接把目标态传进来（true=全选），
   不再自己读 `fxAllOn()` 取反 —— DOM 只由 `fxChecked` 单向决定（v677 那条坑的同族）。 */
function fxToggleAll(on) {
  fxChecked.value = on ? fxVals.value.slice() : []
  fxSync()
}
function fxToggleVal(v) {
  const i = fxChecked.value.indexOf(v)
  fxChecked.value = i >= 0 ? fxChecked.value.filter(x => x !== v) : [...fxChecked.value, v]
  fxSync()
}
/* v667：勾选即生效（Excel 的核心交互，不再有「应用筛选」按钮）。三条口径：
   ① 勾满 = 不筛 —— 否则每列都挂一枚「∈ N 值」的假筛选，漏斗全亮反而看不出哪列真筛了；
   ② 一个都不勾 = **筛出 0 行** —— 不能退回「不筛」：点掉最后一个勾、表格反而全回来，与 Excel 相反，
      也让人以为没点上。空表态由 `filteredToNone` 那条专属提示兜住（不会掉进「去导入 Excel」）；
   ③ 其余 = ∈ 选中值。
   只写 `colFilters` 一个源 ⇒ 查看态 / 改单态 / 复制报单 / 导出自动同口径（rowFilterPass 是唯一实现）。 */
function fxSync() {
  if (fxOp.value !== 'in') return
  const key = fxKey.value, type = fxType.value
  if (fxChecked.value.length === fxVals.value.length) { cfDrop(key, type); return }
  cfPut(key, type, { key, type, op: 'in', values: fxChecked.value.slice() })
}
function fxClearSel() {
  fxChecked.value = []
  fxSync()
}
/* 条件区与勾选区互斥：切运算符时值清单让位，切回「按勾选的值」要立刻按勾选集合落筛，
   否则屏幕上还留着上一个条件的筛选结果，而面板已经在展示勾选清单 —— 两处说的不是一回事。 */
function onFxOpChange() {
  if (fxOp.value === 'in') fxSync()
  else fxCondOpen.value = true
}
function fxResetCond() {
  fxOp.value = 'in'
  fxCondOpen.value = false
  fxA.value = ''; fxB.value = ''
  fxSync()
}
function applyColFilter() {
  const key = fxKey.value, type = fxType.value
  const op = fxOp.value
  if (op === 'in') { fxSync(); return }
  if (op === 'blank' || op === 'notBlank') {
    cfPut(key, type, { key, type, op })
  } else if (op === 'between') {
    if (!String(fxA.value).trim() || !String(fxB.value).trim()) { toast('「介于」需要填两个数', 'warn'); return }
    cfPut(key, type, { key, type, op, a: fxA.value, b: fxB.value })
  } else {
    if (!String(fxA.value).trim()) { toast('请填写条件值', 'warn'); return }
    cfPut(key, type, { key, type, op, a: fxA.value })
  }
  /* 条件生效后把勾选恢复成「全选」语义 —— 此刻面板展示的是条件而不是值，
     清掉条件时若沿用一份看不见的 ∈ 集合，用户会得到「什么都没勾却还在筛」的怪状态。 */
  fxChecked.value = fxVals.value.slice()
}
/* v667：只清筛选、**不关面板** —— 点「清除此列筛选」是要接着挑值的，
   旧实现把面板退回右键菜单，等于逼用户再开一次。 */
function clearThisColFilter() {
  cfDrop(fxKey.value, fxType.value)
  fxOp.value = 'in'
  fxCondOpen.value = false
  fxChecked.value = fxVals.value.slice()
  fxA.value = ''; fxB.value = ''
}
// 表头右键 → 筛选面板（保留旧函数名，菜单两处入口都指向它）
/* v875：查看态（v874）+ 改单态（v875）列头漏斗都已移除 ⇒ 这是筛选面板的**唯一入口**：
   master/qty 分支与系统列分支的两条菜单项都指向它，面板本身仍是唯一一份 UI。
   筛选是纯视图操作（不写数据、不进改单）⇒ 只读态直接可用，不需要 enterEdit。
   锚点仍由 openHdrCtx 的落点决定（菜单在列头附近，不会被视口边缘切掉）。
   随按钮一起删掉的 quickOpenColFilter 原本负责「贴列头下沿 + 同列再点收起」，
   那套坐标/收起逻辑只服务漏斗，无按钮后无调用点 ⇒ 不留死代码。 */
function startHdrFilter() {
  const { key, type } = hdrCtx.value
  fxInit(key, type)
  hdrCtx.value.mode = 'excel'
}
// ===================== 右键增强功能 =====================
// A. 让 AI 分析这一行（调用 Hermes 副驾）
function ctxAskAi() {
  const r = cross.value.rows[ctx.value.r]; if (!r) return
  let hist = ''
  try { (r.history || []).slice(-4).forEach(h => { hist += ` ${h.period}:${h.qty || h.value || ''}` }) } catch (e) {}
  const units = cross.value.units.map(u => `${u.name}:${r.qtyByUnit[u.name] || 0}`).join('，')
  hermesCtx.value = `我是低温奶经销商，请基于以下商品分析本期订货建议，重点说明：是否合理、库存/货损风险、可优化点。\n商品：${r.name}（规格 ${r.spec || '—'} ${r.unit || ''}）\n安全库存：${r.safety_stock || 0}　保质期：${r.expiry_days || 0}天\n各报单单元订量：${units || '无'}\n合计：${r.total || 0}${r.unit || ''}　下单金额：¥${fmt(r.amount)}\n系统建议：${r.suggestAudited ? (r.suggest + (r.suggestBigUnit || '件') + (r.leadGap > 0 ? '（到货前缺 ' + r.leadGap + (r.suggestUnit || '') + '）' : '')) : '未审核'}\n历史销量：${hist || '无'}`
  hermesOpen.value = true
  closeCtx()
  runHermes()
}
// B. 向下/向右填充
function ctxFillDown() {
  const { r, c } = ctx.value
  snapshot()
  const src = readCellVal(r, c)
  const last = cross.value.rows.length - 1
  for (let i = r + 1; i <= last; i++) writeCellVal(i, c, src)
  recomputeTotals(); closeCtx(); toast('已向下填充', 'ok')
}
function ctxFillRight() {
  const { r, c } = ctx.value
  snapshot()
  const src = readCellVal(r, c)
  const last = visibleCols.value.length + unitCount() - 1
  for (let i = c + 1; i <= last; i++) writeCellVal(r, i, src)
  recomputeTotals(); closeCtx(); toast('已向右填充', 'ok')
}
// C. 此列统计（单元格入口）
function ctxColStats() {
  const d = editColDescAt(ctx.value.c); closeCtx()
  if (!d) { toast('该列不可统计', 'warn'); return }
  computeColStats(d)
}
// G. 此列统计（表头入口）
function hdrColStats() {
  const { key, type, ui } = hdrCtx.value
  let d
  if (type === 'qty') d = { type: 'qty', key, label: (cross.value.units[ui] || { name: key }).name }
  else if (type === 'master') { const m = visibleCols.value.find(x => x.key === key); d = { type: 'master', key, label: colLabel(key, type, ui), edit: m ? m.edit : undefined } }
  else d = { type: 'calc', key, label: colLabel(key, type, ui) }
  closeHdrCtx(); computeColStats(d)
}
// D. 条件格式：库存<安全库存 整行高亮
function toggleCondWarn() { condWarnOn.value = !condWarnOn.value; closeCtx() }
// E. 复制选区为 CSV / Markdown
/* 列标题（CSV / Markdown 表头）。口径同 editColDescAt —— **0 基**，与 data-c 同源。
   ⚠️ 原来那份 calc 列的 key 顺序数组与真实列序也不一致（它把 amount 排在首位，而表里
      amount 在 final / price 之后）⇒ 即便修好偏移，表头仍是错位的另一份。
      此处不再维护第二份顺序表：只有「有统一列号」的列才可能落进选区，其余一律返回空串。 */
function colHeaderAt(c) {
  const ck = calcInputKey(c)
  if (ck) return CALC_INPUT_LABEL[ck]
  if (c < 0) return '序号'
  const vm = visibleCols.value.length
  if (c < vm) { const m = visibleCols.value[c]; return m ? m.label : '' }
  const u = cross.value.units[c - vm]
  return u ? u.name : ''
}
function regionRect() {
  let r0, c0, r1, c1
  if (selRange.value) { r0 = selRange.value.r0; c0 = selRange.value.c0; r1 = selRange.value.r1; c1 = selRange.value.c1 }
  else { const { r, c } = selected.value; if (r < 0) return null; r0 = r1 = r; c0 = c1 = c }
  return { r0, c0, r1, c1 }
}
function ctxCopyCsv() {
  const rect = regionRect(); if (!rect) { toast('请先选中单元格', 'warn'); return }
  const { r0, c0, r1, c1 } = rect
  const esc = s => { s = String(s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const head = []; for (let j = c0; j <= c1; j++) head.push(esc(colHeaderAt(j)))
  const lines = [head.join(',')]
  for (let i = r0; i <= r1; i++) { const row = []; for (let j = c0; j <= c1; j++) row.push(esc(readCellVal(i, j))); lines.push(row.join(',')) }
  _copyText(lines.join('\n'), 'CSV', `已复制 ${r1 - r0 + 1}×${c1 - c0 + 1} 为 CSV`)
  closeCtx()
}
function ctxCopyMd() {
  const rect = regionRect(); if (!rect) { toast('请先选中单元格', 'warn'); return }
  const { r0, c0, r1, c1 } = rect
  const head = []; for (let j = c0; j <= c1; j++) head.push(colHeaderAt(j))
  const lines = ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |']
  for (let i = r0; i <= r1; i++) { const row = []; for (let j = c0; j <= c1; j++) row.push(String(readCellVal(i, j))); lines.push('| ' + row.join(' | ') + ' |') }
  _copyText(lines.join('\n'), 'Markdown', `已复制 ${r1 - r0 + 1}×${c1 - c0 + 1} 为 Markdown`)
  closeCtx()
}
// F. 本行加备注
function ctxSetNote() { const ri = ctx.value.r; closeCtx(); setRowNote(ri) }
// H. 唯一值筛选（表头入口）—— v666：并入 Excel 面板（值清单就是原「唯一值多选」+ 搜索 + 空白项），
//    旧的两个入口/两套状态（hdrUniqVals / hdrUniqChecked / uniqAll）已删，避免第三套筛选并存。
// I. 分组小计（表头入口）
function hdrGroupBy() { const { key } = hdrCtx.value; groupBy.value = key; closeHdrCtx(); toast('已按「' + colLabel(key, 'master', -1) + '」分组', 'ok') }
// J. 复制列名（表头入口）
function hdrCopyName() { const { key, type, ui } = hdrCtx.value; _copyText(colLabel(key, type, ui), '列名', '已复制列名'); closeHdrCtx() }
// K. 精确列宽（表头入口）
function startHdrWidth() { const { key } = hdrCtx.value; hdrWidthVal.value = colW(key); hdrCtx.value.mode = 'width' }
function applyHdrWidth() {
  const { key } = hdrCtx.value
  let w = parseInt(hdrWidthVal.value); if (isNaN(w) || w < 40) w = 40
  colWidths.value = { ...colWidths.value, [key]: w }
  try { localStorage.setItem('hergent-forecast-col-widths', JSON.stringify(colWidths.value)) } catch (e) {}
  closeHdrCtx(); toast('列宽已设为 ' + w + 'px', 'ok')
}
function sortByCol(dir) {
  const { key, type } = hdrCtx.value
  snapshot()
  const arr = cross.value.rows
  const dirN = dir === 'asc' ? 1 : -1
  arr.sort((a, b) => {
    let av, bv
    if (type === 'qty') { av = a.qtyByUnit[key] || 0; bv = b.qtyByUnit[key] || 0 }
    else if (key === 'name') { return dirN * (a.name || '').localeCompare((b.name || ''), 'zh') }
    else { av = a[key] || 0; bv = b[key] || 0 }
    return dirN * (Number(av) - Number(bv))
  })
  cross.value.rows = arr
  saveDraftNow()
  closeHdrCtx()
}
function hdrHideCol() {
  /* v666：把列藏起来就必须把它的筛选一起撤 —— 否则会出现「表里看不到这一列、行却被它筛着」，
     而漏斗也跟着消失（没有入口可点）= 用户永远找不到原因，只能全部清筛选。 */
  cfDrop(hdrCtx.value.key, 'master')
  toggleCol(hdrCtx.value.key)
  closeHdrCtx()
}
function hdrFreezeCol() {
  const k = hdrCtx.value.key
  /* v184：固定列（FROZEN_COLS）本就常驻冻结区，不接受「手动冻结」——
     若让 frozenExtra 指向它们，就会与 c.fixed 的 left 争同一个位置（表现为点了没反应 / 错位）。
     ⚠️ 显式提示而非静默 no-op：静默无操作会被当成 bug 反复点（「按钮点了没反应」的经典形态）。 */
  if (FROZEN_COLS.includes(k)) {
    const lb = (visibleCols.value.find(c => c.key === k) || {}).label || k
    toast('「' + lb + '」是固定列，始终冻结', 'warn')
    closeHdrCtx()
    return
  }
  frozenExtra.value = (frozenExtra.value === k) ? '' : k
  closeHdrCtx()
}

/* ---- v161 列注册表：不可删除列由**服务端**决定，自定义列的定义与值也落服务端 ----
   改造前：deletable 由前端 MASTER_COL_DEFS 说了算；自定义列定义存 forecast_cols_v1、
   值存 forecast_customvals_v1（按 `条码::名称` 定位）—— 换设备即丢，商品改名/改条码还会**丢值**。
   现在：GET /api/forecast/columns 下发 system（不可删除）与 custom（自建），
        值走 /api/products/extra-values，按 product_id 定位。 */
const protectedKeys = ref(new Set())   // 服务端下发的不可删除列 key
const registryColumns = ref([])        // 服务端下发的自定义列 [{key,label,type}]
const registryOk = ref(false)          // 注册表是否成功加载（失败时降级，并提示而不是静默）
let _registryWarned = false

async function loadColumnRegistry() {
  try {
    const d = await forecastColumnsApi.list()
    const cols = d && d.columns ? d.columns : {}
    protectedKeys.value = new Set((cols.system || []).map(c => c.key))
    registryColumns.value = (cols.custom || []).map(c => ({ key: c.key, label: c.label, type: c.type }))
    registryOk.value = true
    reconcileCustomColumns()
    return true
  } catch (e) {
    registryOk.value = false
    if (!_registryWarned) {
      _registryWarned = true
      // 降级但不静默：明确告诉用户"这次用的是本地内置规则"，避免把降级误当正常
      toast('列配置未能从服务器加载，本次按内置规则显示（新增/删除列不可用）', 'warn')
    }
    return false
  }
}

/* 主档列是否可删除：自定义列恒可删；内置列以**服务端注册表**为准（加载失败才回落 MASTER_COL_DEFS）。
   v192：补一道**本地硬否决** —— MASTER_COL_DEFS 里显式 `deletable: false` 的内置列一律不可删，
   哪怕服务端注册表没把它列进 PROTECTED_COLUMNS。
   为什么必须有这道否决（实测）：内置列被 deleteMasterCol 从 colOrder 移除后，`loadCols` 的
   「合并新增主档列」会把它当成「元数据里有、本地没有」⇒ **下次刷新原样补回来**。于是
   「右键 → 删除列」成了一条**看着成功、刷新即复原**的死路（同族陷阱：清了会自己回来比清不动更糟，
   用户会以为系统在丢数据）。要让内置列从视野里消失，正解是**隐藏** —— colVis 会被持久化、
   loadCols 也认它（本轮「到货周期」就是这么处理的）。
   ⚠️ 影响面恰好只有「到货周期」一列：其余 `deletable:false` 的内置列（条码/分销价/厂家编码）
   本就在服务端 PROTECTED_COLUMNS 里 ⇒ 本否决对它们等价、零行为变化。 */
function canDeleteMaster(key) {
  const c = colOrder.value.find(x => x.key === key)
  if (c && c.custom) return true
  const m = MASTER_COL_DEFS.find(x => x.key === key)
  if (m && m.deletable === false) return false
  if (registryOk.value) return !protectedKeys.value.has(key)
  return !!(m && m.deletable)
}

// 把服务端的自定义列并入列顺序：服务端有的补进来；服务端已删的本地列剔除。
// 本地只保留"顺序/显隐"这类显示偏好，**不再持有列的存在性**。
function reconcileCustomColumns() {
  const order = colOrder.value.slice()
  const serverKeys = new Set(registryColumns.value.map(c => c.key))
  // ① 服务端已删除的自定义列 → 从本地剔除（数值也一并清）
  for (let i = order.length - 1; i >= 0; i--) {
    if (order[i].custom && !serverKeys.has(order[i].key)) order.splice(i, 1)
  }
  // ② 服务端有、本地没有的自定义列 → 追加到末尾
  const have = new Set(order.map(c => c.key))
  registryColumns.value.forEach(sc => {
    if (!have.has(sc.key)) {
      order.push({ key: sc.key, label: sc.label, cls: sc.type === 'number' ? 'fc-num' : 'fc-text', edit: sc.type === 'number' ? 'num' : 'text', deletable: true, custom: true })
      colVis.value[sc.key] = true
    }
  })
  colOrder.value = order
  _persistCols()
}

// 自定义列的值：**服务端**（products.extra_json，按 product_id）。localStorage 仅作一次性迁移来源。
const CUSTVAL_KEY = 'forecast_customvals_v1'   // ← 仅用于迁移旧数据，迁移后即删
function _loadLegacyCustVals() { try { return JSON.parse(localStorage.getItem(CUSTVAL_KEY) || '{}') } catch (e) { return {} } }
function _legacyProdKeyOf(r) { return (r.barcode || '') + '::' + (r.name || '') }

// 一次性迁移：把旧版存在本机的自定义列值推到服务端（只补服务端为空的商品），成功后清掉本地键。
// 为什么必须迁移：不迁 = 用户此前手工填过的值会**无声消失**（旧键按 条码::名称 定位，服务端对不上）。
async function migrateLegacyCustVals() {
  const custKeys = colOrder.value.filter(c => c.custom).map(c => c.key)
  if (!custKeys.length || !cross.value.rows) return
  const map = _loadLegacyCustVals()
  const keys = Object.keys(map)
  if (!keys.length) return
  const items = []
  cross.value.rows.forEach(r => {
    const m = map[_legacyProdKeyOf(r)]
    if (!m || !r.product_id) return
    const vals = {}
    custKeys.forEach(k => { if (k in m && (r[k] === undefined || r[k] === null || r[k] === '')) vals[k] = m[k] })
    if (Object.keys(vals).length) {
      items.push({ id: r.product_id, values: vals })
      custKeys.forEach(k => { if (k in vals) r[k] = vals[k] })   // 同时反映到当前界面，免得看起来"没迁"
    }
  })
  if (!items.length) { try { localStorage.removeItem(CUSTVAL_KEY) } catch (e) {} return }
  try {
    const res = await productsApi.extraValues(items)
    try { localStorage.removeItem(CUSTVAL_KEY) } catch (e) {}
    toast(`已把本机存的 ${res.updated} 条自定义列数据同步到服务器`, 'ok')
  } catch (e) { /* 迁移失败就保留本地键，下次进页面再试，绝不静默丢弃 */ }
}

// 保存：把当前表格里的自定义列值写回服务端（合并写；空值 = 删除该键）
async function collectCustVals() {
  const custKeys = colOrder.value.filter(c => c.custom).map(c => c.key)
  if (!custKeys.length || !cross.value.rows) return
  const items = []
  cross.value.rows.forEach(r => {
    if (!r.product_id) return
    const vals = {}
    custKeys.forEach(k => { vals[k] = r[k] != null ? r[k] : '' })
    items.push({ id: r.product_id, values: vals })
  })
  if (!items.length) return
  try {
    const res = await productsApi.extraValues(items)
    if (res && (res.skipped || []).length) {
      toast(`有 ${res.skipped.length} 行的自定义列未写入（商品已不存在）`, 'warn')
    }
  } catch (e) {
    // 不能吞：自定义列没落库就是**静默丢数据**，必须让用户知道
    toast('自定义列数据保存失败：' + (e && e.message ? e.message : '请重试'), 'warn')
  }
}

// 修改字段：进入内联重命名
function startHdrRename() {
  const { key, type } = hdrCtx.value
  let cur = ''
  if (type === 'qty') { const u = cross.value.units.find(x => x.name === key); cur = u ? u.name : '' }
  else { const c = colOrder.value.find(x => x.key === key); cur = c ? c.label : '' }
  hdrRenameVal.value = cur
  hdrCtx.value.mode = 'rename'
  nextTick(() => { if (hdrRenameInput.value) hdrRenameInput.value.focus(); if (hdrRenameInput.value) hdrRenameInput.value.select && hdrRenameInput.value.select() })
}
function applyHdrRename() {
  const v = (hdrRenameVal.value || '').trim()
  const { key, type } = hdrCtx.value
  if (v) {
    if (type === 'qty') {
      const ui = cross.value.units.findIndex(u => u.name === key)
      if (ui >= 0) renameCol(ui, v)
    } else {
      const c = colOrder.value.find(x => x.key === key)
      if (c) { c.label = v; _persistCols() }
    }
  }
  closeHdrCtx()
}
/* ===== v654 → v875：插入列的唯一实现（现在只由右键菜单调用）=====
   历史：v654 加表头悬停「＋」是为了让「怎么插一列」看得见；v874 查看态、v875 改单态
   两枚按钮先后移除，入口统一收进列头右键菜单（查看态「新增一列…」经 hdrAddColFromCtx，
   改单态「← 在左侧 / → 在右侧插入列」经 startHdrAdd）。
   🔴 quickAddCol 仍是**查看态新增列的唯一实现**：负责先 enterEdit、再按点击坐标
     openHdrCtx、最后 startHdrAdd('right')；改单态菜单不经过它（本来就在改单态，
     直接 startHdrAdd(side)），两条链各自成立、不重复。删按钮 ≠ 删函数。
   ⚠️ 只读态点它会先 `enterEdit()`（自带「定稿期次 / 无进行中期次 / 无写权限」三条拦截与提示），
     被拦住就停在那里并说明原因 —— 不做「点了没反应」的假按钮。
   qaTitle（按钮 title 文案）随按钮一起删除：冻结列措辞已由菜单「新增列（冻结列之后）」
   承担，不需要第二处口径。 */
async function quickAddCol(e, key, type) {
  // 先快照坐标：下面可能 await 一整轮 editGrid 加载，事件对象届时的坐标已不代表「刚才点在哪」
  const x = e.clientX, y = e.clientY
  if (!editMode.value) {
    await enterEdit()
    if (!editMode.value) return            // 被拦住了，enterEdit 已 toast 原因
    await nextTick()
  }
  openHdrCtx({ clientX: x, clientY: y }, key, type,
    type === 'qty' ? cross.value.units.findIndex(u => u.name === key) : -1)
  startHdrAdd('right')
}
/* 插入完成后把光标落到**新列第一格**（沿用当前行；该行被筛选隐藏/不存在时退回第一条可见行）。
   为什么必须有：新列可能落在视口右侧几百像素外 —— 不跟过去，用户只看到「表头多了个东西」，
   既不知道插在哪、也接不上手填。只读态不涉及（能插入时必然已在改单态）。 */
function focusNewCol(c) {
  if (!editMode.value || c < 0) return
  const n = cross.value.rows.length
  if (!n) return
  let r = selected.value.r
  if (!(r >= 0 && r < n && rowBaseShown(r))) {
    r = -1
    for (let i = 0; i < n; i++) { if (rowBaseShown(i)) { r = i; break } }
  }
  if (r < 0) return
  focusCell(r, c)
}
// 插入列：进入内联新增（主档列 → 插入自定义字段列；报单单元列 → 插入客户列）
// v653：side = 'left' | 'right'，决定插入到**当前列**的左侧还是右侧（用户诉求：在当前列前插入）。
function startHdrAdd(side = 'right') {
  hdrAddName.value = ''
  hdrAddType.value = 'text'
  hdrAddSide.value = side === 'left' ? 'left' : 'right'
  hdrCtx.value.mode = 'add'
  nextTick(() => { if (hdrAddInput.value) hdrAddInput.value.focus() })
}
async function applyHdrAdd() {
  const v = (hdrAddName.value || '').trim()
  const { type, ui } = hdrCtx.value
  let focusC = -1
  if (v) {
    // v170：客户列统一走 addUnit()（唯一实现，含重名提示）。
    //   原先此处自带一份 push 逻辑、重名时静默不提示，与表头输入框那份已经漂移。
    if (type === 'qty') {
      // 客户列：left → 插到当前列之前；right → 之后。ui 越界（-1）退回追加。
      const at = ui < 0 ? -1 : (hdrAddSide.value === 'left' ? ui : ui + 1)
      if (addUnit(v, at)) {
        const i = cross.value.units.findIndex(u => u.name === v)
        if (i >= 0) focusC = visibleCols.value.length + i
      }
    } else {
      const newKey = await addCustomMasterCol(v, hdrAddType.value, hdrAddSide.value)
      if (newKey) {
        const ci = visibleCols.value.findIndex(c => c.key === newKey)
        if (ci >= 0) focusC = ci
      }
    }
  }
  /* ⚠️ 必须在 addCustomMasterCol 之后才关闭菜单 —— 它要读 `hdrCtx.value.key` 定位插入点
     （closeHdrCtx 只清 show/mode，不碰 key，但依赖这一点太脆，顺序写明）。 */
  closeHdrCtx()
  if (focusC < 0) return
  await nextTick()   // 等新列真正渲染进 DOM（列宽、可见性都要重算）
  focusNewCol(focusC)
}
// 自定义列：**先在服务端登记拿稳定 key**，再插进列顺序。
// 为什么不能像以前那样本地造 key：本地随机 key（cust_xxx）只活在这台浏览器，
// 服务端引用不到，换设备后这一列连同它上面的数据都会消失（2026-09-15 前的实际行为）。
async function addCustomMasterCol(name, editType, side = 'right') {
  if (!registryOk.value) { toast('列配置未从服务器加载，暂时不能新增列', 'warn'); return }
  let col = null
  try {
    const r = await forecastColumnsApi.add({ label: name, type: editType === 'num' ? 'number' : 'text' })
    col = r && r.column
  } catch (e) {
    toast('新增列失败：' + (e && e.message ? e.message : '请重试'), 'warn')
    return
  }
  if (!col || !col.key) { toast('新增列失败：服务端未返回列标识', 'warn'); return }
  snapshot()
  const key = col.key
  const newCol = { key, label: col.label || name, cls: editType === 'num' ? 'fc-num' : 'fc-text', edit: editType, deletable: true, custom: true }
  /* v653：按 side 决定插到目标列的**左侧或右侧**（此前固定 idx+1 = 只能插在右侧）。
     ⚠️ 冻结列区（FROZEN_COLS）由 visibleCols 渲染期强制归位 ⇒ 若目标是冻结列，
        新列最终落在冻结区之后（UI 上目标冻结列只给「新增列（冻结列之后）」一项，不误导）。 */
  const idx = colOrder.value.findIndex(c => c.key === hdrCtx.value.key)
  if (idx >= 0) colOrder.value.splice(side === 'left' ? idx : idx + 1, 0, newCol)
  else colOrder.value.push(newCol)
  colVis.value[key] = true
  registryColumns.value = [...registryColumns.value, { key, label: newCol.label, type: col.type || 'text' }]
  const def = editType === 'num' ? 0 : ''
  cross.value.rows.forEach(r => { if (!(key in r)) r[key] = def })
  _persistCols()
  return key   // v654：交给调用方定位新列（插入后把光标落到新列第一格）
}
// 删除列
async function hdrDeleteCol() {
  const { key, type } = hdrCtx.value
  if (type === 'qty') {
    const ui = cross.value.units.findIndex(u => u.name === key)
    if (ui >= 0) delCol(ui)
  } else {
    // 自定义列：先在**服务端**注销该列（后端会在同一事务里清掉所有商品上该列的值），
    // 成功才动本地 —— 反过来做会出现"本地没了、服务端还留着列和值"的分叉。
    if (colOrder.value.find(c => c.key === key && c.custom)) {
      if (!registryOk.value) { toast('列配置未从服务器加载，暂时不能删除列', 'warn'); closeHdrCtx(); return }
      try {
        const r = await forecastColumnsApi.remove(key)
        if (r && r.purged_products) toast(`已删除列，并清理了 ${r.purged_products} 个商品上该列的值`, 'ok')
        registryColumns.value = registryColumns.value.filter(c => c.key !== key)
      } catch (e) {
        toast('删除列失败：' + (e && e.message ? e.message : '请重试'), 'warn')
        closeHdrCtx(); return
      }
    }
    deleteMasterCol(key)
  }
  cfDrop(key, type)   // v666：列没了 ⇒ 它的筛选也要撤（残留 = 指向不存在列的筛选，整表被筛空）
  closeHdrCtx()
}
// 数据健康分颜色
function healthClass(pid) {
  const s = hsMap.value[pid]
  if (s == null) return ''
  return s < 60 ? 'pf-warn' : (s < 80 ? 'pf-mid' : 'pf-ok')
}
/* v379 立的规矩「表头与行的口径只许有一份」，在 v703 才真正落地：
   那一份 = `screenHeaders()` / `screenRowCells()`（定义在 cellText 之后，与屏幕逐列同源）。
   ⚠️ 此前的 `gridHeaders` / `gridRowCells` 是**第三份**口径（与屏幕差 4 个汇总列、客户空格写 0、
   行序不看筛选），v703 已**删除**，刻意不留同义封装 —— 留一个空壳，下次就一定有人往里加分支。 */
// 通用 xlsx 构建（导出全部 / 导出选中行 / 导出差异共用）—— items = [{ r, seq }]
function buildXlsx(items, fname) {
  if (!items.length) { toast('没有可导出的数据', 'warn'); return }
  const data = [screenHeaders()]
  items.forEach(it => { data.push(screenRowCells(it)) })
  const ws = XLSX.utils.aoa_to_sheet(data)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '预报单')
  XLSX.writeFile(wb, `${fname}.xlsx`)
}
/* ---- v214 A：全角数字自动转半角（输入法容错） ----
   🔴 病根**不在校验层**（`cellErrMsg` 与后端 `normalize_qty` 早已走 NFKC），而在**输入层**。
      而且它的真实行为**不是**「收不到全角字符」（这是我最初的猜测，真机取证推翻了）——
      `<input type="number">` 会**静默加工**你敲进去的东西：
         `１２。５` → `125`   中文句号被删 ⇒ 小数点消失 ⇒ **数量放大 10 倍**
         `12箱`    → `12`    汉字被删 ⇒ 脏值变成合法数字
         `12.`     → `12`    中间态被打断 ⇒ 小数**根本打不出来**
      🔴 用户**看不到任何异常**：没有报错、没有红框、框里显示的就是个"正常数字"。
         这比「输不进去」危险得多 —— 与 v213 已确立的原则完全同向（宁可标红，不要静默丢/改）。
      取证方式：同一台真实 Chrome 里放两个**裸** input，只差 `type`，灌同一批输入（见
      `.workbuddy/tools/v214-browser-input-verify.cjs`）。改 API 或改注释前请先跑它。
   ⚠️ 改成 `type="text"` 后必须自己接住校验责任：`type=text` 会**原样**收下任何字符
      （含 `12箱`、`abc`）—— 所以 `cellErrMsg` 的整串判据是这套设计的**组成部分**，
      不是可选装饰。
   ⚠️ 本表与后端 `db/queries/forecast_rules.py` 的 `_HALF_MAP` 是**同一张表**（逐字同源，
      护栏 `v213-rules-selftest.py` + `v214-halfnum-parity.py` 两侧断言）。改一侧必须改两侧。
   ⚠️ 只收「在数字格内语义唯一」的字符，不做 `O→0` / `l→1` 这类歧义映射 ——
      那会把「真打错的字」静默改成看似合法的数字，比报错贵得多。 */

/* 数字格的 `@input`：**边打边转**。
   🔴 必须同时做两件事，缺一不可：
      ① 回写 DOM 的 value（用户**看得见**转换 —— 这是本功能的全部价值）；
      ② 显式写 model。不能只让 `v-model` 去写：两者的执行顺序取决于原生监听器的注册次序
         （props 的 `onInput` 先于 `v-modelText` 指令注册 ⇒ 实际是「本处理器先跑、v-model 后跑」），
         **顺序一旦反转就会把全角原串写进 model** —— 而 `parseInt('１２')` = NaN、
         `rowSum` 会对它静默按 0 累加（合计错、没有任何提示）。显式写入让两种顺序都得到正确结果。
   ⚠️ 光标：全角→半角是 1:1（长度不变），但**去逗号会让文本变短** ⇒ 不能沿用原 `selectionStart`
      （会把光标顶到逗号右侧）。按「光标左侧文本转换后的长度」重算。
   ⚠️ IME 组合期（`e.isComposing`）**一律不碰 DOM** —— 改 value 会打断输入法候选框。
      组合结束时浏览器会再补一次 `input`（`isComposing` 已为 false）⇒ 转换不会漏。 */
/* 🔴 v652（实测驱动）：**输入期不再每键写响应式**。
   真机 CDP 实测（tenant 1，294 行 × 41 列）：同一输入框
     · 保留 `@input`（写 `obj[key]`）⇒ 单键 ~121ms、EventDispatch 内 ~130ms 未打点 C++；
     · cloneNode 丢监听器 / 加空监听器 ⇒ 0.1ms。
   ⇒ 卡顿的触发点就是「每敲一键写一次响应式」引起的整表重算/重渲染，与表格 DOM 规模无关。
   改为 **150ms 尾部防抖**：打字过程零响应式开销；停手 150ms 后合计/校验自动更新；
   失焦 / 回车走 `numCommit` 立即落值，保证最后一次编辑不丢。
   附带好处：防抖期间若发生其它重渲染把 DOM 值刷掉，pending 的 `rec.val` 仍会写回，不丢输入。 */
const NUM_DEBOUNCE_MS = 150
const _numDebounce = new WeakMap()   // obj -> Map(key -> { timer, val, el })
/* 反向索引：输入框元素 -> 待落值。失焦时只有元素可用（拿不到 obj/key），
   所以必须按元素能查回来 —— 否则「打完最后一个字符 100ms 内点别的按钮」会丢这次输入。 */
const _numPendingEl = new Map()      // el -> rec（rec 自带 obj/key，失焦时就地能落值）

function _numFlush(obj, key) {
  const m = _numDebounce.get(obj)
  if (!m) return
  const rec = m.get(key)
  if (!rec) return
  if (rec.timer) { clearTimeout(rec.timer); rec.timer = null }
  m.delete(key)
  if (rec.el && _numPendingEl.get(rec.el) === rec) _numPendingEl.delete(rec.el)
  obj[key] = rec.val
}
/* 失焦兜底：把这一格挂着没落的值立刻落掉（等价于「用户手已经离开这一格」）。 */
function _numFlushEl(el) {
  const rec = el && _numPendingEl.get(el)
  if (!rec) return
  _numFlush(rec.obj, rec.key)
}
/* 整体兜底：离开编辑态 / 卸载页面时把还挂着的待落值全部落掉。 */
function _numFlushAll() {
  if (!_numPendingEl.size) return
  Array.from(_numPendingEl.values()).forEach(rec => _numFlush(rec.obj, rec.key))
}
/* 失焦就用**捕获阶段**在 document 上收一次 —— 覆盖全表 7000+ 个数字格 + 各面板里的输入框，
   不必逐个挂 `@blur`（也不会因为新增输入框忘了挂而丢值）。
   为什么必须有它：`@change` 在「输入后立刻用鼠标点别的按钮」时**不一定**先于 click 到达
   目标处理器（尤其滚动容器内有 preventDefault 的场景）；而 pending 值不落库，合计/校验就停在旧值上。 */
onMounted(() => document.addEventListener('focusout', _onNumFocusOut, true))
onBeforeUnmount(() => {
  document.removeEventListener('focusout', _onNumFocusOut, true)
  _numFlushAll()
})
function _onNumFocusOut(e) { _numFlushEl(e.target) }

/* `immediate`：调用方在**同一条处理语句里**紧接着要读这个值（如 `saveSoftWarnCfg()`
   直接持久化配置）时传 true —— 否则防抖会让它存到旧值，属于静默失效。 */
function numInput(e, obj, key, immediate) {
  const el = e && e.target
  if (!el) return
  if (e.isComposing) return
  /* v666：记一次「刚在格子里敲过键」—— 编辑网格的分批补齐见到它就主动让路
     （否则补齐的 24 行会在两次击键之间抢走一帧，连打时手感一顿一顿）。 */
  _lastGridTypeAt = Date.now()
  /* v845：标记「这个格子已经被用户打过字」—— 方向键据此决定移光标还是跳格（见 onGridKey）。
     ⚠️ 只认**表格里的格子**（带 data-r）：批量填值框 / 列宽输入框等也会走 numInput；
        若把那些元素记进来，格内输入框的 `e.target !== _typedEl` 恒成立 ⇒ 修复当场失效。 */
  if (el.dataset && el.dataset.r != null) _typedEl = el
  const before = el.value
  const after = toHalfNum(before)
  if (after !== before) {
    const pos = el.selectionStart == null ? after.length : el.selectionStart
    const newPos = toHalfNum(before.slice(0, pos)).length
    el.value = after
    try { el.setSelectionRange(newPos, newPos) } catch (_) {}
  }
  /* 写入目标：`obj[key]`（对象字段）；`obj` 本身是函数时当 setter 用 —— 供 ref 场景
     （如批量填值框 `ctxFillVal` 是个 ref，没有可写的字段名）。
     ⚠️ 函数 setter（批量填值等非逐键场景）保持立即写入，不做防抖。 */
  if (typeof obj === 'function') { obj(after); return }
  if (!obj) return
  if (immediate) { obj[key] = after; return }
  let m = _numDebounce.get(obj)
  if (!m) { m = new Map(); _numDebounce.set(obj, m) }
  let rec = m.get(key)
  if (!rec) { rec = { timer: null, val: after, el, obj, key }; m.set(key, rec) }
  rec.el = el
  rec.val = after
  _numPendingEl.set(el, rec)
  if (rec.timer) clearTimeout(rec.timer)
  rec.timer = setTimeout(() => {
    rec.timer = null
    if (m.get(key) === rec) m.delete(key)
    if (rec.el && _numPendingEl.get(rec.el) === rec) _numPendingEl.delete(rec.el)
    obj[key] = rec.val
  }, NUM_DEBOUNCE_MS)
}
/* 数字格的 `@change`：把编辑期间的中间态收敛成**确定值**。
   ⚠️ 收敛只能在离开这一格时做，**不能**放进 `@input`：`Number("12.")` = 12，边打边收敛
      会让用户**永远打不出小数点**（敲了 `.` 立刻被抹掉）。
   ⚠️ 不收敛会真出错：后端 `normalize_num_text("12.")` 仍返回 `"12."`，而 `_NUM_RE` 要求
      小数点后必须有数字 ⇒ `"12."` 被判「非数字」拒收。用户填的明明是 12，却看到红框。 */
function numCommit(e, obj, key) {
  const el = e && e.target
  /* v652：离开这一格时先把防抖里挂着的值落掉，再按输入框真实值收敛 —— 保证最后一次编辑不丢。 */
  if (obj && typeof obj !== 'function') _numFlush(obj, key)
  obj[key] = parseNumInput(el ? el.value : obj[key])
  onCellChange()
}

/* 审核台「定稿量」专用提交（2026-11-17 代码审查中-新-1）：
   与 numCommit 唯一差别 = **清空写 null（未定）而不是 0**。
   ⚠️ 为什么不复用 numCommit：它内部 `parseNumInput('')` → 0，而 doAdopt 的
      `a.final_qty ?? a.suggested_qty` 对 0 不生效 ⇒ 该 SKU 被定成 0，
      等于替用户宣布"这行订 0"（正是 v948 注释明令避免的）。
   🔴 必须先 `_numFlush` 作废防抖 pending：Chrome 事件序 input→change→blur→focusout(cap)，
      不 flush 的话这里写进去的 null 会被随后 focusout 刷回的 '' 覆盖（与 onCasePriceChange 同坑）。
      正常数字照 `parseNumInput` 收敛（"12." → 12），不收敛会被后端 _NUM_RE 判非数字拒收。 */
function auditFinalQtyCommit(e, obj, key) {
  if (obj && typeof obj !== 'function') _numFlush(obj, key)
  const raw = e && e.target ? e.target.value : obj[key]
  obj[key] = String(raw).trim() === '' ? null : parseNumInput(raw)
}

/* ── v895：「加减单(小单位)」两格的专用输入/提交 ──────────────────────────────
   为什么不能复用 numInput/numCommit：那两个函数**原样写回 `row[key]`**，而这一列
   显示的是小单位、`row.extraQty` 存的是箱（库表/后端/分摊全是箱）。照搬就会把
   "−5 瓶"写成 "−5 箱"——差 24 倍，而且界面上那个数看起来还挺对。

   ① 输入中（每键，防抖）：**不取整**，只把"小单位 ÷ pc"写进行字段，让最终下单随打随变；
   ② 提交（失焦/回车）：按「意图就近整箱」对齐（用户 2026-11-15 拍板），
      并把输入框**改写成对齐值** + 提示一次 —— 否则用户填 +10、行里存 +19，
      下次进来数字自己变了，他会以为"保存把我的数改了"。
   ⚠️ pc 缺失（缺规格）时不换算、不对齐，原样按箱存：换算不出来就不装作算得出，
      与 `boxMissing` 同一纪律（宁可显示「缺规格」，不给一个差 24 倍的假数）。 */
function _extraPc(row) { return perCase(row && row.spec, row && row.unit, row) }
/* 🔴 为什么需要 `extraEdit` 这个"正在输入的原串"缓冲：
   本格是**受控输入**（`:value` 绑到派生值）。直接用 `:value="显示值"` 会出两种鬼打墙：
     · 用户敲 "-" 或 "12." —— 解析不成数字 ⇒ 模型没变 ⇒ 下一次重渲染把输入框**改回去**；
     · 用户删空想"不要这个减量" —— 清空 ⇒ 模型 0 ⇒ 预填值又冒出来，看起来"删不掉"。
   缓冲只在"这一格正在打字"期间生效（按 `ri` 认格），提交/换格即失效 ⇒ 显示值仍是唯一口径，
   输入过程中的中间态不污染 model。与数量格那套（numInput 防抖写 model）不同 ——
   那里写进去的数就是显示的数，这里中间要过一次"÷ pc + 整箱对齐"，不能边打边算。 */
const extraEdit = ref({ ri: -1, txt: '' })
function extraCellValue(row, ri) {
  if (extraEdit.value.ri === ri) return extraEdit.value.txt
  const v = extraShowSmall(row)
  return v ? String(v) : ''
}
function onExtraInput(e, row, ri) {
  const el = e && e.target
  if (!el || e.isComposing) return
  const s = toHalfNum(el.value)
  if (s !== el.value) el.value = s
  extraEdit.value = { ri, txt: s }
  const v = parseNumInput(s)
  const pc = _extraPc(row)
  /* 只在"能解析成数字"时写 model —— 让「最终下单」随打随变（这是用户要的即时反馈），
     但中间态（"-"、"12."）一个字节都不写，免得把上一笔真值冲掉。 */
  if (typeof v !== 'number') return
  /* v1038：一旦在这一格敲出数，就是「主管手填」⇒ 显式打 manual（清空则回到 auto）。 */
  if (!(pc > 0)) { row.extraQty = v; row.extraSource = v ? 'manual' : 'auto'; return }
  row.extraQty = v ? v / pc : 0
  row.extraSource = v ? 'manual' : 'auto'
  /* v923：空格子悬停不再弹说明（0 不弹）；但**一旦在这一格敲出数字**，就该立刻看到
     「这一格会分给谁各多少」的预演 —— 鼠标还停在本格上时补弹一次。
     `:hover` 交给浏览器判，不自己维护"是不是还在格里"的标志（滚动/失焦时它天然正确）。 */
  if (el.matches && el.matches(':hover')) openPtTip(row, { currentTarget: el }, true)
}
function onExtraCommit(e, row, ri) {
  const el = e && e.target
  const pc = _extraPc(row)
  const v = parseNumInput(el ? el.value : '')
  extraEdit.value = { ri: -1, txt: '' }
  // 解析不了（如「12箱」以外的怪串）：回写当前真实值，不动 model —— 绝不静默清成 0
  if (typeof v !== 'number') {
    if (el) el.value = String(extraShowSmall(row) || '')
    return
  }
  if (!(pc > 0)) { row.extraQty = v; row.extraSource = v ? 'manual' : 'auto'; onCellChange(); return }
  if (!v) {
    row.extraQty = 0
    row.extraSource = 'auto'   // v1038：清空 = 回到系统预填（不锁）
    /* 清空 = **回到系统预填**（不是"填了个 0"）—— 见 calc.js::extraAlignSmall 的口径。
       所以不能把输入框留成空：预填还在，下一次渲染又会把它写回来，用户会看到
       "我删了它自己又冒出来"。这里直接把即将显示的预填值写回去，行为就是所见即所得。 */
    const back = extraShowSmall(row)
    if (el) el.value = back ? String(back) : ''
    onCellChange()
    return
  }
  const aligned = extraAlignSmall(row, v)
  row.extraQty = aligned / pc
  /* v1038：对齐后仍有量 = 主管手填（锁定）；对齐成 0（填的数刚好凑回原箱数）= 回到预填。 */
  row.extraSource = aligned ? 'manual' : 'auto'
  if (el) el.value = aligned ? String(aligned) : ''
  if (aligned !== v) {
    const unit = (row.unit || '小单位')
    const box = rowFinalQty(row)
    toast(`已按整箱对齐：${v > 0 ? '+' : ''}${v} → ${aligned > 0 ? '+' : ''}${aligned} ${unit}`
          + `（最终下单 ${fmt(box)} 箱 —— 厂家只能按整箱发货）`, 'warn')
  }
  onCellChange()
}

/* ===== v860：到货周期（`edit:'days'`）/ 下单日（`edit:'rule'`）两格的手输提交 =====
   这两列原来都是 `edit:'ro'`（只读），本轮放开成可写 + 可粘贴。共同的纪律：
     ① 输入框里显示**人话**（`+3天` / `单号`），行对象里存**存储格式**（`3` / `p:odd`）；
     ② 解析失败**不改值也不清值**：把输入框恢复成当前真实值并提示 —— 绝不静默写成 0/空
        （那等于用户打错一个字就把配置清空了）。
   解析一律复用唯一实现：`parseArrivalDays`（utils/arrival.js）/ `orderRuleFromText`（utils/orderDays.js）。 */
function ruleCellText(row) { return orderRuleText(row && row.order_days) }
function onDaysCommit(e, row, key) {
  const el = e && e.target
  const r = parseArrivalDays(el ? el.value : row[key])
  if (!r.ok) {
    toast('「到货周期」只认天数：3 / +3 / 3天 都行；认不出就不改（留空 = 未设置）', 'warn')
    if (el) el.value = row[key] || ''
    return
  }
  row[key] = r.value
  if (el) el.value = r.value || ''
  onCellChange()
}
function onRuleCommit(e, row, key) {
  const el = e && e.target
  const r = orderRuleFromText(el ? el.value : row[key])
  if (r == null) {
    toast('认不出这个下单日。可用：每天 / 隔天·单号组 / 隔天·双号组 / 周一三五 / 每月3、7、11号（留空 = 未设置）', 'warn')
    if (el) el.value = orderRuleText(row[key])
    return
  }
  row[key] = r
  if (el) el.value = orderRuleText(r)
  onCellChange()
}
/* ref 场景的 setter 集合 —— 模板里 ref 会被**自动解包**，没法把 ref 对象本身传给 `numInput`
   （传进去的是解包后的值，写回无效）。故给每个需要全角容错的 ref 包一层 setter。
   ⚠️ reactive 对象（`suggRecipe` / `calFactors` / `softWarnCfg` / `ref({})` 解包出的 `batch`）
      不需要这一层，直接 `numInput($event, obj, 'key')` 即可。 */
function setFillVal(v) { ctxFillVal.value = v }
function setMiniQty(v) { miniQty.value = v }
function setHdrWidth(v) { hdrWidthVal.value = v }
/* v598（D1）：**改过的格打角标** —— 「这一格跟进来时不一样」。
   为什么值得做：改单页有 428 行 × 30 列，用户填到一半被打断、或者两个人轮流改，
   没有任何迹象能看出「哪些格是我这轮动过的」。保存前没法自查，改错了也发现不了。
   🔴 判据是「**当前值 ≠ 本轮编辑开始时的值**」，不是「被点过」：
      · 改了一格又改回原值 ⇒ 角标自动消失（这才对得上「有没有实际改动」）；
      · 粘贴 / 拖填充 / Ctrl+Enter 批量写 / 撤销重做，全部自动覆盖 ——
        因为它们最终都落到 `rw[字段]` 上，没有一条旁路需要单独挂钩子。
   🔴 基线用 **WeakMap<行对象, Map<格id, 值>>**，不是「按行号/列号」的普通表：
      行会被插入/删除/sort/筛选，行号一动就整体错位（表现是「满屏都是改过的」）。
      行对象是稳定的引用（编辑只改属性、不换对象），splice 插入的新行自然没有基线 ⇒ 不标脏，
      而「新增一行」本来就该由「新增行」自己的视觉去表达，不该混进「改过」。
   ⚠️ WeakMap 不是响应式的 —— 但**不需要**：值变化本身会触发该 td 重渲染，
      渲染时再读一次 `cellDirty()` 就能拿到最新结果，没有额外的依赖追踪开销。 */
let cellBaseline = new WeakMap()
function buildCellBaseline(rows, units) {
  const m = new WeakMap()
  const keys = visibleCols.value.filter(c => c.edit && c.edit !== 'ro').map(c => c.key)
  const unames = (units || []).map(u => u.name)
  ;(rows || []).forEach(r => {
    if (!r) return
    const snap = new Map()
    keys.forEach(k => snap.set('m:' + k, r[k] == null ? '' : r[k]))
    unames.forEach(n => snap.set('q:' + n, (r.qtyByUnit && r.qtyByUnit[n] != null) ? r.qtyByUnit[n] : 0))
    m.set(r, snap)
  })
  return m
}
/* 值的比较键：数字一律按数值比（`30` / `"30"` / `30.0` 是同一个值 —— 输入框写回的是字符串、
   填充与粘贴写回的是数字，不归一化会把「没改」误判成「改过」）。 */
function cellValKey(v) {
  if (v === '' || v === null || v === undefined) return ''
  const s = String(v).trim()
  if (s === '') return ''
  const n = Number(s)
  return Number.isFinite(n) ? 'n' + n : 's' + s
}
function cellDirty(rw, cid) {
  if (!rw || !cid) return false
  /* 🔴 必须 `toRaw` —— 基线是用**原始行对象**建的（loadEditGrid 里 `cross.value = {rows}` 之前），
     而模板里的 `r` 是 Vue 深层响应式包出来的 **Proxy**。Proxy 与目标对象是**不同的 WeakMap key**
     ⇒ 不归一化的话 `cellBaseline.get(rw)` 永远 undefined，角标一次都不会亮（而且不报任何错）。
     真机实测（v598 首轮）：改一格 99 后 `.cell-dirty-dot` 全表 0 个，正是这一条。 */
  const snap = cellBaseline.get(toRaw(rw))
  if (!snap || !snap.has(cid)) return false
  const cur = cid.charAt(0) === 'q'
    ? (rw.qtyByUnit || {})[cid.slice(2)]
    : rw[cid.slice(2)]
  return cellValKey(cur) !== cellValKey(snap.get(cid))
}
// 填充柄：从选中单元格拖拽，复制填充到矩形范围（兼容主档列 + 客户数量列）
function readCellVal(r, c) {
  const rw = cross.value.rows[r]; if (!rw) return ''
  if (c < visibleCols.value.length) {
    const col = visibleCols.value[c]
    /* v860：下单日存的是紧凑串（`p:odd` / `w:1,3,5`），但**读路径**（复制 / 导出 / 向下填充）
       必须给人话（「隔天·单号组」/「周一三五」）—— 否则导出到 Excel 的是一串机器码。
       粘回来有 `orderRuleFromText` 兜底（'p:odd' 与 '单号' / '隔天·单号组' 都认），不会因为改成文案而失配。 */
    if (col.edit === 'rule') return orderRuleText(rw.order_days)
    return rw[col.key] ?? ''
  }
  const ui = c - visibleCols.value.length
  if (ui < unitCount()) return rw.qtyByUnit[cross.value.units[ui].name] || 0
  /* v377：两个 calc 输入格（加单 / 单价）此前对读路径是越界值 ⇒ 复制 / CSV / 向下填充
     在这一列上永远读到空。纳入统一口径后，它们与普通列同待遇。 */
  const ck2 = calcInputKey(c)
  if (ck2) return rw[ck2] ?? ''
  return ''
}

/* v602：**进格那一刻的原始存储值**（Esc「放弃本格修改」要用它还原）。
   🔴 不能用 `readCellVal` 代替：数量列在那边是 `rw.qtyByUnit[name] || 0`，**空值被读成 0**，
      拿它还原会把「本来空着、显示占位符 ·」的格子变成实打实的 0（保存时也会真的写 0 进去）。
      这里按列种逐条取**字段本身**：空就是 undefined / ''，还原后跟没碰过完全一样。 */
function rawCellVal(r, c) {
  const rw = cross.value.rows[r]; if (!rw) return ''
  if (c < visibleCols.value.length) return rw[visibleCols.value[c].key]
  const ui = c - visibleCols.value.length
  if (ui < unitCount()) return rw.qtyByUnit[cross.value.units[ui].name]
  const ck2 = calcInputKey(c)
  if (ck2) return rw[ck2]
  return ''
}
/* 把原始值**原样**写回。与 writeCellVal 的唯一区别：不过 `parseNumInput`。
   🔴 必须不过：raw 本来就是确定值（进格前就在库里），再收敛一次纯属多余；
      更要命的是 `parseNumInput(undefined)` 会得到 NaN/''，空格子永远还原不回去。
   只读列仍拒写（与 writeCellVal 同一道闸门，保持「界面上不留假值」的既有约束）。 */
function restoreCellRaw(r, c, raw) {
  const rw = cross.value.rows[r]; if (!rw) return false
  if (c < visibleCols.value.length) {
    const col = visibleCols.value[c]
    if (col.edit === 'ro') return false
    rw[col.key] = raw
    return true
  }
  const ui = c - visibleCols.value.length
  if (ui < unitCount()) { rw.qtyByUnit[cross.value.units[ui].name] = raw; return true }
  const ck2 = calcInputKey(c)
  if (ck2) { rw[ck2] = raw; return true }
  return false
}

/* v184：**返回是否真的写进去了**（false = 被拒或越界）。`clearRange` 用它统计实际清掉的
   格数 —— 只读列被跳过后不能再按选区面积报数（否则提示「已清除 12 个」而实际只变 10 个）。 */
function writeCellVal(r, c, v) {
  const rw = cross.value.rows[r]; if (!rw) return false
  if (c < visibleCols.value.length) {
    const col = visibleCols.value[c]
    /* v184：只读列（edit:'ro'）**不接受写入** —— 粘贴与拖拽填充都是「按列位置横扫一整片」，
       没有这道闸门时「到货周期」会被邻居列的数量文案覆盖，而它又存不回去（写入口是导入）
       ⇒ 界面上留下一个假的、刷新即消失的值。 */
    if (col.edit === 'ro') return false
    /* v860：新放开的两类列必须**先解析成存储格式**再落行对象（理由见 MASTER_COL_DEFS 各列注释）：
       · `days`（到货周期）：`+3天` / `3天` / `3` → 整数；认不出 return false。
       · `rule`（下单日）：`单号` / `周一三五` / `每月3、7、11号` → 紧凑串；认不出 return false。
       ⚠️ 认不出**绝不能**退化成"写 0 / 写空" —— 那等于静默清空用户已有配置，
          而这正是本轮要治的病。调用方（pasteRegion / batchWrite）据 false 计「没写入」并报数。 */
    if (col.edit === 'days') {
      const a = parseArrivalDays(v)
      if (!a.ok) return false
      rw[col.key] = a.value
      return true
    }
    if (col.edit === 'rule') {
      const r = orderRuleFromText(v)
      if (r == null) return false
      rw[col.key] = r
      return true
    }
    rw[col.key] = col.edit === 'num' ? parseNumInput(v) : (v == null ? '' : String(v))
    return true
  }
  const ui = c - visibleCols.value.length
  if (ui < unitCount()) {
    const store = cross.value.units[ui].name
    /* 🔴 v792（2026-11-06，老张口径）：「**粘贴/批量写入 = 绝对覆盖**」——
       系统 6、粘 0 ⇒ 变 0（减到 0）；粘 6 ⇒ 还是 6（没改单）；粘 12 ⇒ 变 12（加 6）。
       写值这一半本来就是覆盖（直接赋值，不是累加），**缺的是另一半**：
       门店格的**显示值** = `qtyByUnit[store]` + `allocOfStore(r,store)`（分摊叠加层），
       而本函数只写前一半 ⇒ 用户粘 12，屏幕上却是 12 + 分摊（或分摊盖住 0 显出旧量），
       体感就是「粘了没覆盖」。分摊叠加见 calc.js::allocOfStore 与 qtyCellShown。
       ⇒ 用户主动写这一格时，先按「手工打字」同一待遇把它**接管**（`allocTaken[store]=true`），
          此后该格只显示他自己写进去的数，分摊不再叠加。
       ⚠️ 复用 `qtyCellTakeOver` 而不再写一份：它已处理「本行没有分摊 / 该格已接管」两种短路，
          重复实现必然漂移（onQtyCellInput / onQtyCellCommit 也走它）。
       ⚠️ 只标这一格、不影响同行别的门店 —— 用户常常只改一个店。
       ⚠️ 本函数是**所有主动写入**的唯一入口（粘贴 / 填充柄 / Ctrl+Enter / Delete 清空 /
          一键修复负数），故在此统一接管即可全覆盖；`restoreCellRaw`（Esc 放弃本格修改）
          与本函数的职责不同，不走这里，也不会误接管。 */
    qtyCellTakeOver(rw, store)
    rw.qtyByUnit[store] = parseNumInput(v)
    return true
  }
  /* v377：写路径同上。空值写 ''（模板用 `?? ''` 判断「没填」⇒ 清空后回到占位符，
     而不是留下一个显示成 0 的「假已填」）。 */
  const ck2 = calcInputKey(c)
  if (ck2) {
    rw[ck2] = (v == null || String(v).trim() === '') ? '' : parseNumInput(v)
    /* v1038：粘贴/填充写进加减单 = 主管手填 ⇒ 显式打 manual（清空则回 auto），
       否则下次加载会被系统预填重算盖掉。 */
    if (ck2 === 'extraQty') rw.extraSource = (rw.extraQty === '' || !Number(rw.extraQty)) ? 'auto' : 'manual'
    return true
  }
  return false
}
/* v595：填充范围的**唯一源** —— 预览框、实际写入、提示文案必须共用同一套夹取规则。
   否则会出现「框住了一大片、却只写了一部分」，比没有框更让人困惑。
   🔴 横向**只在数量区（报单单元列）内扩散**：源列左边是商品档案（名称/规格/条码），
      右边是合计/加单/单价/金额。横向铺过去会把「客户 A 的 30 箱」写进「单价」和「加单」——
      `writeCellVal` 对 `edit:'num'` 的列一律放行（只拦 `edit:'ro'`），**不会**帮你挡住，
      而这种脏数据直接进下单金额。横向填充只在数量列之间有意义，这是唯一安全口径。
   v596：**线性填充** —— 只沿 `fillAxis` 一个方向铺，另一轴恒等于源格（不再是矩形）。
      例：从第 1 行第 3 列往下拖 5 行 ⇒ 只改第 3 列的 5 格；往右拖 4 列 ⇒ 只改第 1 行的 4 格。
      这样「斜着拖」也不会顺手改掉旁边客户的数据。 */
function fillSpan(a, b) {
  const vert = fillAxis.value !== 'h'
  const r0 = vert ? Math.min(a.r, b.r) : a.r
  const r1 = vert ? Math.max(a.r, b.r) : a.r
  let c0 = vert ? a.c : Math.min(a.c, b.c)
  let c1 = vert ? a.c : Math.max(a.c, b.c)
  const unitStart = visibleCols.value.length
  const unitEnd = unitStart + unitCount()
  if (!vert) {
    /* 横向：源列不在数量区 ⇒ 不扩散（见上）；在数量区则在数量区内夹取，不越进合计/单价/金额 */
    if (a.c >= unitStart && a.c < unitEnd) {
      c0 = Math.max(unitStart, c0)
      c1 = Math.min(unitEnd - 1, c1)
    } else {
      c0 = c1 = a.c
    }
    if (c1 < c0) c1 = c0
  }
  return { r0, r1, c0, c1 }
}
/* v593：把「填充范围」换算成覆盖层几何。
   用**首尾两格的真实矩形**求外框，而不是累加行列高度 —— 行高在舒适/紧凑两档不同、
   表格还有 `zoom`（gridZoom），累加必错位。坐标相对滚动容器内容原点，故覆盖层随滚动自然跟随。 */
function fillRectOf(r0, c0, r1, c1) {
  const tbl = editTblEl.value
  const wrap = tbl && tbl.parentElement
  if (!tbl || !wrap) return null
  const a = tbl.querySelector(`td[data-r="${r0}"][data-c="${c0}"]`)
  const b = tbl.querySelector(`td[data-r="${r1}"][data-c="${c1}"]`)
  if (!a || !b) return null
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
  /* 被筛选隐藏的行是 `display:none` ⇒ 宽高为 0，此时**保持上一帧的框**（不要闪成左上角一个点）。 */
  if (!ra.width || !ra.height || !rb.width || !rb.height) return null
  const wr = wrap.getBoundingClientRect()
  return {
    left: ra.left - wr.left - wrap.clientLeft + wrap.scrollLeft,
    top: ra.top - wr.top - wrap.clientTop + wrap.scrollTop,
    width: rb.right - ra.left,
    height: rb.bottom - ra.top
  }
}
function updateFillBox() {
  if (!fillDragging.value) { fillBox.value = null; return }
  const a = fillStart.value, b = fillEnd.value
  if (a.r < 0 || b.r < 0) { fillBox.value = null; return }
  const sp = fillSpan(a, b)
  const box = fillRectOf(sp.r0, sp.c0, sp.r1, sp.c1)
  if (box) fillBox.value = box
}
/* v594：把「屏幕坐标」翻译成格子坐标 —— 鼠标移动与自动滚动共用同一套判定，
   避免两处各写一遍（`elementFromPoint` + `closest` + 两个 data-* 属性，写两遍迟早错一处）。 */
function fillHitAt(x, y) {
  /* 指针落在覆盖层上是正常的（pointer-events:none 会让它穿透，这里再兜一层 closest） */
  const el = document.elementFromPoint(x, y)
  const td = el && el.closest ? el.closest('td[data-r]') : null
  if (!td) return null
  const r = parseInt(td.getAttribute('data-r')), c = parseInt(td.getAttribute('data-c'))
  return (isNaN(r) || isNaN(c)) ? null : { r, c }
}
function startFill(r, c, e) {
  fillStart.value = { r, c }
  fillEnd.value = { r, c }
  fillDragging.value = true
  fillAxis.value = 'v'          // v596：默认纵向，首次移动超 10px 后按主方向锁定
  updateFillBox()
  const wrap = editTblEl.value && editTblEl.value.parentElement
  const pt = { x: e && e.clientX != null ? e.clientX : 0, y: e && e.clientY != null ? e.clientY : 0 }
  /* v595：横向夹取的左界 = **冻结列（序号/商品名/规格…）的右边界**。
     这些列是 sticky、永远压在容器左边；不夹的话指针推到最左时 `elementFromPoint`
     命中的是冻结列 ⇒ 终点从数量列跳到「商品名」列 ⇒ 填充框横向长进档案区，
     松手把一串商品名写成本行商品名。 */
  let leftGuard = 0
  if (wrap) {
    const wr0 = wrap.getBoundingClientRect()
    const cLeft0 = wr0.left + wrap.clientLeft
    let fr = 0
    wrap.querySelectorAll('thead .seq-th, thead th.frozen').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width && r.right > fr) fr = r.right
    })
    leftGuard = Math.max(0, fr - cLeft0)
  }
  const apply = (hit) => { if (hit) { fillEnd.value = hit; updateFillBox() } }
  /* v596：**方向判定 = 线性填充的核心**。用屏幕像素位移而不是格数差：
     行高 31px、列宽 90px，同样拖 90px 在纵向只是「3 行」、横向才是「1 列」，
     按格数比会偏向行；按像素比才等于用户手感。
     · 起点附近 10px 内方向未定（此时怎么算都只有源格，无所谓）；
     · 一旦越过就锁住主方向 —— 45° 附近 ddx/ddy 逐格交替，不锁会一帧横一帧竖地抖；
     · 只允许「另一轴明显超过」时改向（2 倍以上且 >40px），这样画个 L 形也能改过去，
       而轻微手抖不会让已经铺出去的框突然换方向。 */
  const org = { x: pt.x, y: pt.y }
  let axisDecided = false
  /* 横向只在**数量（报单单元）列**之间扩散：源格在单价/加单/档案列时横向铺开是错的
     （`writeCellVal` 只拦 `edit:'ro'`，单价这类 `edit:'num'` 会被写脏 ⇒ 直接进下单金额），
     ⇒ 这类列**直接锁死纵向**，拖右也不横向长，避免"框不长、用户以为坏了"。 */
  const unitStartC = visibleCols.value.length
  const canH = c >= unitStartC && c < unitStartC + unitCount()
  const lockAxis = () => {
    const ddx = Math.abs(pt.x - org.x), ddy = Math.abs(pt.y - org.y)
    if (Math.max(ddx, ddy) < 10) return false
    if (!axisDecided) {
      fillAxis.value = (!canH || ddy >= ddx) ? 'v' : 'h'
      axisDecided = true
      return true
    }
    const cur = fillAxis.value === 'h' ? ddx : ddy
    const other = fillAxis.value === 'h' ? ddy : ddx
    if (other > cur * 2 && other > 40) {
      const next = fillAxis.value === 'h' ? 'v' : 'h'
      if (next === 'h' && !canH) return false
      fillAxis.value = next
      return true
    }
    return false
  }
  /* 横向夹取（move 与自动滚动共用）：只夹横向，纵向保持原行为 ——
     指针移到表头/工具栏时命中 null 就"保持上一帧"，不该把框弹回第一行。 */
  const safeX = (x) => {
    if (!wrap) return x
    const wr = wrap.getBoundingClientRect()
    const cLeft = wr.left + wrap.clientLeft
    const vLeft = Math.max(cLeft, 0)
    const vRight = Math.min(cLeft + wrap.clientWidth, window.innerWidth)
    return Math.max(vLeft + leftGuard + 4, Math.min(vRight - 4, x))
  }
  const move = (ev) => {
    pt.x = ev.clientX; pt.y = ev.clientY
    const flipped = lockAxis()
    apply(fillHitAt(safeX(pt.x), pt.y))
    /* 换向时命中格可能没变（斜着拖时行列同时在动）⇒ 不补这一下，框会停在旧方向上 */
    if (flipped) updateFillBox()
  }
  /* v594：**拖到可视区边缘自动滚动**。没有它，一次拖动最多只能填满一屏 ——
     154 行的表要重复「拖一屏 → 滚 → 再拖」十几次，而用户想的是"一路拖到底"。
     每帧滚 4~20px（离边缘越远越快），滚动后**重新取边缘那一格**当终点：
     此时指针很可能已经不在任何格上（拖出容器/落在页脚合计行上），只靠 mousemove 收不到。
     v595：**横向同样生效** —— 拖动填充的主用途就是快速改单，而改单最常见的动作是
     「把这一格的值横向铺到旁边几个报单单元」。横向用更小的热区（18px vs 26px）：
     表格横向有四千多像素，纵向拖时指针常常离右边缘不到一个格宽，热区大了会误横滚。
     v596：**只滚当前方向那一轴** —— 线性填充下另一轴恒等于源格，它滚了也不会改变填充结果，
     反而会让整张表在用户垂直拖行时莫名左右跑（指针在宽表右边缘附近就会触发）。 */
  let raf = 0
  const tick = () => {
    if (!fillDragging.value) { raf = 0; return }
    if (wrap) {
      const wr = wrap.getBoundingClientRect()
      const cTop = wr.top + wrap.clientTop
      const cBottom = cTop + wrap.clientHeight          // 扣掉横向滚动条/边框，别把"滚动条"当格子
      const cLeft = wr.left + wrap.clientLeft
      const cRight = cLeft + wrap.clientWidth           // 扣掉竖向滚动条
      /* 🔴 都要再和**视口**取交集：表体高 `72vh`，矮窗口下沿跑到视口外
         （实测 1600×913：容器底 1052 > innerHeight 913，下面一百多像素根本点不到）。
         只按容器算 ⇒ 夹取出来的坐标落在视口外 ⇒ `elementFromPoint` 返回 null ⇒ 终点永不更新，
         症状是"滚是滚了、框却不长"。 */
      const vTop = Math.max(cTop, 0)
      const vBottom = Math.min(cBottom, window.innerHeight)
      const vLeft = Math.max(cLeft, 0)
      const vRight = Math.min(cRight, window.innerWidth)
      const thead = wrap.querySelector('thead')
      const topGuard = thead ? thead.offsetHeight : 0    // 表头是 sticky 的，滚到它下面才算可见区
      const EDGE = 26, EDGE_H = 18, MAX = 20
      let dy = 0, dx = 0
      if (fillAxis.value === 'v') {
        if (pt.y > vBottom - EDGE) dy = Math.min(MAX, Math.ceil((pt.y - vBottom + EDGE) / 3) + 4)
        else if (pt.y < vTop + topGuard + EDGE) dy = -Math.min(MAX, Math.ceil((vTop + topGuard + EDGE - pt.y) / 3) + 4)
      } else {
        if (pt.x > vRight - EDGE_H) dx = Math.min(MAX, Math.ceil((pt.x - vRight + EDGE_H) / 3) + 4)
        else if (pt.x < vLeft + leftGuard + EDGE_H) dx = -Math.min(MAX, Math.ceil((vLeft + leftGuard + EDGE_H - pt.x) / 3) + 4)
      }
      /* 只有**滚动真的发生了**才重算终点：`scrollLeft/scrollTop` 到底后设值不变，
         此时再 hit-test 只会拿同一格反复触发同一帧，白费且容易在边界上抖动。 */
      let moved = false
      if (dy) {
        const max = Math.max(0, wrap.scrollHeight - wrap.clientHeight)
        const before = wrap.scrollTop
        wrap.scrollTop = Math.max(0, Math.min(max, before + dy))
        if (wrap.scrollTop !== before) moved = true
      }
      if (dx) {
        const max = Math.max(0, wrap.scrollWidth - wrap.clientWidth)
        const before = wrap.scrollLeft
        wrap.scrollLeft = Math.max(0, Math.min(max, before + dx))
        if (wrap.scrollLeft !== before) moved = true
      }
      if (moved) {
        const y = Math.max(vTop + topGuard + 4, Math.min(vBottom - 4, pt.y))
        apply(fillHitAt(safeX(pt.x), y))
      }
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  /* 拖动中途滚轮/滚动条改变可视区 ⇒ 框按内容坐标算，不需重算；但缩放后子像素会漂，顺手补一次。 */
  const onScroll = () => updateFillBox()
  const finish = (commit) => {
    document.removeEventListener('mousemove', move)
    document.removeEventListener('mouseup', onUp)
    document.removeEventListener('keydown', onKey)
    if (wrap) wrap.removeEventListener('scroll', onScroll)
    if (raf) { cancelAnimationFrame(raf); raf = 0 }
    const a = fillStart.value, b = fillEnd.value
    fillDragging.value = false
    fillBox.value = null
    fillStart.value = { r: -1, c: -1 }
    if (!commit) { toast('已取消填充', 'info'); return }
    /* 只拖了一格（等于没拖动）⇒ 不写、不弹提示 —— 原实现会提示「已填充 1 个单元格」，
       而那一格本来就是它自己的值，属于**噪音提示**。 */
    if (a.r === b.r && a.c === b.c) return
    doFill(a, b)
  }
  const onUp = () => finish(true)
  /* Esc 取消（Excel 同款）：拖到一半反悔不必松手也不必承受一次写入 + 撤销。 */
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false) } }
  document.addEventListener('mousemove', move)
  document.addEventListener('mouseup', onUp)
  document.addEventListener('keydown', onKey, true)
  if (wrap) wrap.addEventListener('scroll', onScroll)
}
function doFill(a, b) {
  if (!a) return
  const { r0, r1, c0, c1 } = fillSpan(a, b)
  /* v596：线性填充下可能出现「拖了但实际只覆盖源格自己」——
     例如横向拖一个**非数量列**（安全口径禁止横向扩散），或方向还没定就松手。
     这类情况一个字都不该写（写了也是原值），更不该弹「已填充 1 格」的噪音提示。 */
  if (r0 === r1 && c0 === c1 && r0 === a.r && c0 === a.c) return
  snapshot()
  const sv = readCellVal(a.r, a.c)
  for (let ri = r0; ri <= r1; ri++)
    for (let ci = c0; ci <= c1; ci++) writeCellVal(ri, ci, sv)
  /* v593：填完把整段范围留成选区 —— 用户能看到「刚才这几格被改了」，也是撤销前的视觉锚点。 */
  selAxis.value = 'cell'
  selRange.value = { r0, c0, r1, c1 }
  selected.value = { r: r1, c: c1 }
  /* v594：说清「填到哪儿了」。原来只报「已填充 3 个单元格」——
     行号用的是**表格里显示的行号**（序号列 = 下标 + 1，筛选后跳号也一致），不是内部下标。 */
  const nr = r1 - r0 + 1, nc = c1 - c0 + 1
  const where = nr === 1 ? `第 ${r0 + 1} 行` : `第 ${r0 + 1}→${r1 + 1} 行`
  toast(nc === 1 ? `已填充 ${nr} 格（${where}）` : `已填充 ${nr * nc} 格（${where} × ${nc} 列）`, 'ok')
}
/* v597（A2）：**Ctrl/Cmd+R = 向右填充**（与 Ctrl+D 向下填充对称）。
   为什么必须做：改单的主线动作是「把这一家的量铺到旁边几个报单单元」，而 Ctrl+D 只往下。
   Excel 语义：用**选区最左列**的值，填满选区里它右边的所有格（不是用活动格的値）——
   所以框选「1 个源列 + 3 个目标列」再按一下就够，不必先点回源格。
   🔴 右侧**只在数量区（报单单元列）内**结束：再往右是合计/加单/单价/金额，
      `writeCellVal` 对 `edit:'num'` 一律放行 ⇒ 会把数量写进单价，直接算错下单金额。
     源列本身不在数量区时**明确拒绝并说明原因**，不静默什么都不做（静默=用户以为坏了）。 */
function fillRight() {
  const sr = selRange.value
  const r = selected.value.r, c = selected.value.c
  if (r < 0) return
  const unitStart = visibleCols.value.length
  const unitEnd = unitStart + unitCount() - 1
  const deny = () => toast('向右填充只在报单数量列内生效：右边是合计 / 加单 / 单价，横铺会把数量写进单价', 'warn')
  if (sr) {
    const c0 = sr.c0, c1 = Math.min(sr.c1, unitEnd)
    if (c0 < unitStart || c1 <= c0) { deny(); return }
    snapshot()
    let n = 0
    for (let ri = sr.r0; ri <= sr.r1; ri++) {
      const sv = readCellVal(ri, c0)
      for (let ci = c0 + 1; ci <= c1; ci++) if (writeCellVal(ri, ci, sv)) n++
    }
    selAxis.value = 'cell'
    selected.value = { r: sr.r0, c: c1 }
    toast(`已向右填充 ${n} 格（第 ${sr.r0 + 1}→${sr.r1 + 1} 行 × ${c1 - c0} 列）`, 'ok')
    return
  }
  if (c < unitStart || c > unitEnd) { deny(); return }
  /* 无选区时照 Ctrl+D 的口径：填到「右边连续有数据」的最后一格 —— 与 Excel 的"填到相邻数据末端"同义。 */
  let ec = c
  while (ec + 1 <= unitEnd) {
    const nv = readCellVal(r, ec + 1)
    if (nv === '' || nv == null || Number(nv) === 0) break
    ec++
  }
  if (ec <= c) { toast('请先框选填充范围，或确保右侧已有连续数据可填', 'warn'); return }
  snapshot()
  const sv = readCellVal(r, c)
  for (let ci = c + 1; ci <= ec; ci++) writeCellVal(r, ci, sv)
  selAxis.value = 'cell'
  selRange.value = { r0: r, c0: c, r1: r, c1: ec }
  selected.value = { r, c: ec }
  toast(`已向右填充 ${ec - c} 格（第 ${r + 1} 行 × ${ec - c + 1} 列）`, 'ok')
}
/* v597（A3）：**双击填充柄 = 向下填到「本期已报数量的最后一行」**（Excel 最经典的动作）。
   端点的取法很关键：Excel 是"填到相邻列的数据末端"，但本表的每一行都**必然**有商品名
   （行存在 ≠ 这一行已经被填过），照搬过去等于"一键铺满全表"——一次误双击改写几百格。
   在报单场景里真正有意义的端点是：**下面最后一行已经填了数量（任一报单单元 > 0）**。
   这样"把这一格铺到所有已报商品的同一客户列"是一击完成的，且不会碰到还没报的行。
   ⚠️ 仍然走 `doFill` ⇒ 提示、选区、撤销都是一套；Ctrl+Z 可整段回退。 */
function autoFillDown(r, c) {
  const unitStart = visibleCols.value.length
  const unitEnd = unitStart + unitCount()
  if (c < unitStart || c >= unitEnd) { toast('双击填充只作用于报单数量列', 'info'); return }
  if (r < 0) return
  const us = cross.value.units || []
  let last = r
  cross.value.rows.forEach((rw, i) => {
    if (i <= r) return
    const q = rw.qtyByUnit || {}
    if (us.some((u) => Number(q[u.name]) > 0)) last = i
  })
  if (last <= r) { toast('下面还没有已填数量的商品行：可拖填充柄，或按 Ctrl+D 向下填充', 'info'); return }
  fillAxis.value = 'v'
  doFill({ r, c }, { r: last, c })
}
// 批量写入：把活动单元格的值铺到整个选区（Ctrl/Cmd+Enter）
function batchWrite(val) {
  const sr = selRange.value; if (!sr) return
  snapshot()
  const { r0, c0, r1, c1 } = sr
  /* v212：按**实际写入成功**的格数报数 —— 与下面 `clearRange` 完全同一口径。
     原实现报的是**选区面积** `(r1-r0+1)*(c1-c0+1)`，而 `writeCellVal` 会**跳过只读列**
     （条码 / 规格 / 单位 / 到货周期 / 厂家编码…）⇒ 提示的个数与实际变化对不上，
     用户会以为「有些格没填进去」而反复重试。
     真机实测：12 格的选区里只有 4 格是数量格，提示却报「已批量写入 12 个单元格」。
     ⚠️ 同一个坑 **v184 已经在「清空」上踩过并修掉**（见 clearRange 的注释），
        这里当时漏了 —— 典型的「同一条规则两处实现、只修一处」。两处现在同口径。 */
  let n = 0
  /* v860：同 pasteRegion —— 没写进去的格也要报数，不能再出现「说写了 12 格、其实只动 4 格」。 */
  let skip = 0
  for (let ri = r0; ri <= r1; ri++)
    for (let ci = c0; ci <= c1; ci++) { if (writeCellVal(ri, ci, val)) n++; else skip++ }
  /* v756：单值铺满选区也是**粘贴的一条路**（剪贴板恰好 1×1 + 已框选一片，见 pasteRegion 的 v598 分支），
     用户感受与区块粘贴完全一样 ⇒ 落点反馈必须同款，否则「有的粘贴有框、有的没有」更难理解。 */
  ensureRowsRendered(r1)
  markPasteLand(r0, c0, r1, c1)
  toast((pasteCellEmpty(val) ? `已清空 ${n} 个单元格` : `已批量写入 ${n} 个单元格`)
    + (skip ? `，${skip} 格没写入（该列不可写，或内容对它不合法）` : ''),
    skip ? 'warn' : 'ok')
}
// 批量清除：清空选区（或单格）内容（Delete / Backspace，非编辑态）
function clearRange() {
  const sr = selRange.value
    ? selRange.value
    : (selected.value.r >= 0 ? { r0: selected.value.r, c0: selected.value.c, r1: selected.value.r, c1: selected.value.c } : null)
  if (!sr) return
  snapshot()
  const { r0, c0, r1, c1 } = sr
  /* v184：按**实际写入成功**的格数报数。原实现是选区面积 (r1-r0+1)*(c1-c0+1)，
     而 writeCellVal 会跳过只读列 ⇒ 提示的个数与实际变化对不上，用户会以为漏清了。 */
  let n = 0
  for (let ri = r0; ri <= r1; ri++)
    for (let ci = c0; ci <= c1; ci++) { if (writeCellVal(ri, ci, '')) n++ }
  toast(`已清除 ${n} 个单元格`, 'ok')
}

/* ---- 一键复制厂家下单文本（厂家编码+数量，直接粘厂家系统） ---- */
function _rowCode(r) {
  // 优先厂家编码，缺则用条码
  return (r.product_code || '').trim() || (r.barcode || '').trim() || ''
}
/* v1026：写入剪贴板前**统一把换行归一成 CRLF（`\r\n`）**，粘厂家系统的那几路再补一个结尾行结束符。
   🔴 根因一（v1025）：复制「厂商编码」「下单数量」用的是裸 `\n`（LF）。蒙牛系统这类 Windows 端控件
      只把 CRLF 当行结束，单独 LF 被当普通字符 ⇒ 粘过去全部挤成一行、编码与数量对不上行。
      同文件 `copyReportMatrix` 早已用 `\r\n` 并写明「比 `\n` 在 Windows Excel 里更稳」——
      是这四处**漏改**，不是新需求。
   🔴 根因二（v1026）：光有 CRLF 还不够 —— **最后一行必须也带行结束符**。
      Excel 复制出来的文本是 `A1\r\nA2\r\nA3\r\n`（每行含末行都以 \r\n 结尾，本仓 `parseTSV` 上方
      注释与 `stripClipboardTrailingNewline` 就是在处理这个末尾伪影）；而 `join('\r\n')` 只有
      n-1 个换行符，末行**没有终止符**。蒙牛系统把换行符当**行终止符**而非分隔符 ⇒ 末段被判为
      「未输入完的行」直接丢弃。用户实测三段对比完全吻合：我们→蒙牛丢末行 / 我们→Excel 不丢 /
      Excel→蒙牛不丢。
   🔴 为什么改**唯一出口**而不是逐个调用点：单一判据源。以后新增复制动作自动带上，不会再漏一处；
      反过来若哪天又要改口径，只需改这一处。
   🔴 幂等：先 `\r\n`→`\n` 再 `\n`→`\r\n`，已经是 CRLF 的不会被加成 `\r\r\n`。
   🔴 粘贴**回本系统**不受影响：读剪贴板那条路（`norm`）本就先把 `\r\n` 归一成 `\n` 再分行，
      `stripClipboardTrailingNewline` 会剥掉补出来的这个末尾空串（v785 语义不变）。 */
function _crlf(text) {
  return String(text == null ? '' : text).replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
}
/* v1026：`tailEol` = 这次复制是**给厂家系统粘的**（编码 / 数量）。
   只有这几路补结尾行结束符；CSV / Markdown / 选区复制 / 列名**不补** ——
   那些补了会在 Excel 里多出一个空行。 */
function _copyText(text, label, okMsg, after, tailEol) {
  if (!text) { toast('没有可复制的内容', 'warn'); return }
  /* v597：`after` 只在**真的写进剪贴板之后**跑（蚂蚁线不能先亮——复制失败却亮框，
     用户会以为复制成功了）。 */
  const done = () => {
    if (typeof after === 'function') { try { after() } catch (e) { /* 装饰性副作用，不许影响复制 */ } }
    toast(okMsg || `已复制 ${label}（厂家编码+数量，可直接粘贴厂家系统）`, 'ok')
  }
  /* v1025：两条写剪贴板的路都走归一后的 `out`，不能只改一条
     （只改 navigator 那条的话，降级到 fallback 时又会退回 LF）。 */
  let out = _crlf(text)
  /* v1026：补结尾行结束符 —— 幂等，already 结尾有就不重复加（避免粘出一行空白）。 */
  if (tailEol && !/\r\n$/.test(out)) out += '\r\n'
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(out).then(done).catch(() => fallbackCopy(out, done))
  } else {
    fallbackCopy(out, done)
  }
}
/* v1025：`fallbackCopy` 原来靠 `textarea.value` 中转 —— 但 **textarea 的 value 会把 CRLF
   归一成 LF**（HTML 规范），所以这条降级路会把换行又吃回去。改成挂 `copy` 事件直接
   `setData('text/plain', text)` 写入，原样保住 CRLF。 */
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  const onCopy = e => {
    try {
      e.clipboardData.setData('text/plain', text)
      e.preventDefault()
    } catch (err) { /* 取不到 clipboardData 时退回 textarea 默认行为（仍是 LF） */ }
  }
  document.addEventListener('copy', onCopy)
  try { document.execCommand('copy'); done() } catch (e) { toast('复制失败，请手动选择', 'err') }
  document.removeEventListener('copy', onCopy)
  document.body.removeChild(ta)
}
/* v616：复制报单的**唯一取行实现** —— 「编码」与「数量」必须逐行对齐。
   此前是两个各自实现的 forEach（品牌条件各写一遍）：任何一处改口径，
   两份清单就错行（第 3 个编码配第 4 个数量，厂家系统不会报错，直接下错单）。
   现在只产出一次，两个复制动作都从它取，天然对齐。

   取行口径 = 当前表格里**看得见的行**：品牌 / 到货周期 / 搜索 / 列筛选 / 只看有报单 全部计入。
   🔴 v616 之前只认品牌：用户筛了「+3天」再点复制，粘进厂家系统的仍是全表数量 ——
      屏幕与剪贴板不是同一个集合，这是本次最重要的修正。
   再叠两条硬门槛：无「最终下单」数量 = 不该下单；无厂家编码 = 厂家系统认不出这一行。

   🔴 v1021：两条硬门槛抽成 `copyGatePass()`，**旧的 copyRows() 与新的快捷复制共用** ——
     「同一条规则两处实现、只修一处」是本仓踩过的坑（v184/v860 都栽过），这里不重复。 */
function copyGatePass(r) {
  if (rowFinalQty(r) <= 0) return false
  if (!_rowCode(r)) return false
  return true
}
function copyRows() {
  const out = []
  ;(cross.value.rows || []).forEach(r => {
    if (!copyGatePass(r)) return
    if (!rowFilterPass(r)) return
    out.push(r)
  })
  return out
}
/* 复制回执里报出「按什么筛的」—— 用户粘完才发现数量对不上时，这是唯一的自查线索 */
function copyScopeText() {
  const parts = []
  if (todayOnly.value) parts.push('今日下单：' + todayText.value)
  if (cycleSel.value !== 'all') parts.push('到货周期 ' + cycleSelText.value)  // v956：粘进厂家系统后发现数量不对，这是唯一自查线索
  if (factorySel.value !== 'all') parts.push('分厂 ' + factorySelText.value)  // v1020：同上，按厂分开复制后自查
  if (brandSel.value.length) parts.push('品牌：' + brandSel.value.join('、'))
  return parts.length ? `（${parts.join('；')}）` : ''
}
// 复制厂家编码（按当前可见行序；与「下单数量」逐行对应）
function copyCodes() {
  const rows = copyRows()
  if (!rows.length) {
    toast((brandSel.value.length || todayOnly.value || cycleSel.value !== 'all' || factorySel.value !== 'all') ? '当前筛选下没有可复制的厂家编码' : '本期没有可复制的厂家编码（最终下单为空）', 'warn')
    return
  }
  /* v1026：第 5 参 `true` = 这次是给厂家系统粘的，补结尾行结束符，否则末行会被蒙牛系统丢掉。 */
  _copyText(rows.map(r => _rowCode(r)).join('\n'), 'codes', `已复制 ${rows.length} 个厂家编码${copyScopeText()}`, null, true)
}
// 复制下单数量（行序与编码完全一致：同一次 copyRows() 产出，不各自过滤）
function copyQty() {
  const rows = copyRows()
  if (!rows.length) {
    toast((brandSel.value.length || todayOnly.value || cycleSel.value !== 'all' || factorySel.value !== 'all') ? '当前筛选下没有可复制的下单数量' : '本期没有可复制的下单数量（最终下单为空）', 'warn')
    return
  }
  /* v1026：同 copyCodes —— 补结尾行结束符。 */
  _copyText(rows.map(r => String(rowFinalQty(r))).join('\n'), 'qty', `已复制 ${rows.length} 条下单数量${copyScopeText()}`, null, true)
}

/* ===================== v1021（2026-12-16）：快捷复制报单（清单驱动） =====================
   诉求原话：「点击『复制报单』以后，弹窗里已经把相关条件配置好，我一眼就能看出今天要下几单，
   直接在每单上分别点击复制厂商编码和下单数量」。

   🔴 范式变了：**从「筛选驱动」改成「清单驱动」**。
     旧：点今日下单 → 筛品牌 → 筛周期 →（筛分厂）→ 复制 → 回表格再筛下一单，进度全靠脑子记。
     新：点一次按钮，弹窗把今天该下的每一单**列出来**（分组成单），逐单点两个按钮即可。

   分组键 = 品牌 × 分厂 × 到货周期 —— 这三个维度正是「厂家系统里一张单」的边界
   （用户已分别确认：同一下单日下，不同到货周期要分开、不同分厂要分开）。

   ⚠️ 弹窗**不继承工具栏的品牌 / 到货周期 / 分厂 / 搜索 / 列筛选**（设计已拍板）：
     分组已经天然替代了前三个筛选；再叠搜索/列筛选会让「今天要下几单」被临时筛选算错。
     弹窗顶部明写这一点，不静默。唯一开关是「仅今日下单」（默认开，每次打开重置）。

   🔴 v616 铁律照搬：**编码与数量必须来自同一次取行**，绝不各自过滤 ——
     厂家系统不会报错，只会静默下错单。每个分组只产出一次 rows，两个按钮都从它取。

   D1（不持久化）：打勾状态只在本次打开期间有效，关掉弹窗/刷新即清 ——
     避免隔天打开还留着昨天的勾、误以为下过。 */
const quickTodayOnly = ref(true)          // C：默认开；每次打开弹窗重置（不持久化）
const quickDone = reactive({})            // D1：{ [组key]: { code: bool, qty: bool } }，不落库
/* v1022：明细展开态。**同样不落库**（与打勾一致 D1）——
   隔天再打开还留着昨天的展开，用户会以为「昨天这单就是这些品」，实际今天的量已经变了。 */
const quickOpen = reactive({})            // { [组key]: bool }
function resetQuickState() {
  quickTodayOnly.value = true
  for (const k of Object.keys(quickDone)) delete quickDone[k]
  for (const k of Object.keys(quickOpen)) delete quickOpen[k]
  /* v1028：**每次打开面板都重取「今天」**。
     🔴 为什么必须在这里刷：`rowOrderHit` / `todayText` / 本次新增的窗口校验全部以 `todayDate` 为基准，
        而它此前**只在 `toggleTodayOnly()` 里刷新**。页面挂着跨过零点后再打开面板 ⇒ 判定基准还停在昨天
        ⇒ 「仅今日下单」筛的是昨天的集合、窗口提示也说「昨天」—— 与 `toggleTodayOnly` 注释里
        「判定基准不能还停在昨天」是同一条铁律，只是漏了这个入口。
     ⚠️ 顺带修正主表：`todayOnly` 开着时基准同样会跟着刷新（今天就是今天，不存在「昨天该下的品」）。 */
  todayDate.value = new Date()
}
/* v1028（2026-12-17，用户拍板）：面板顶部「今天 vs 本期报单窗口」校验提示。

   🔴 起因（实测期次 63「12月16日报单 · 12月20日到货」，窗口 12/15~12/16）：
      用户 12/17 才下这一期的单，面板照常列出 6 单 —— 因为面板只按「下单日规则 + 今天几号」筛，
      **从不校验期次窗口**，用户看不出「今天已经超出报单窗口」，全靠人记。
      同期还踩到第二个坑：期次 64 凌晨自动开启后，页面期次下拉**默认选中 open 期次（64）**，
      要补期次 63 的单必须先手动切回去 —— 面板同样不提示。

   🔴 判据必须取 `cross.value.period`（= `loadCross` 实际取数用的那个 p），
      **不是** `curPeriod` / `currentPeriod`：面板的行来自 `cross.value.rows`，与 `cross.value.period`
      严格同源。往期「查看」回载合成行时 `viewPeriod` 与 `curPeriod` 可能不同源，拿 curPeriod 判
      就是在判一个「面板里根本没显示的期次」。

   🔴 只提示、**绝不拦**：补单是合法且常见的操作（两天报一次单，窗口外补下剩余的品）。
      拦掉等于把用户的正常业务卡死；这里只负责把「你在窗口外」这件事说清楚。 */
const quickWinWarn = computed(() => {
  const p = cross.value && cross.value.period
  if (!p) return null
  const s = String(p.order_start || '').trim()
  const e = String(p.order_end || '').trim()
  if (!s && !e) return null                 // 窗口未知 ⇒ 无从判断，不出声（宁可不说，不说错）
  const today = fmtDate(todayDate.value)
  const md = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
    return m ? `${Number(m[2])}月${Number(m[3])}日` : String(iso || '')
  }
  const win = s && e ? (s === e ? md(s) : `${md(s)}~${md(e)}`) : md(s || e)
  const todayMd = md(today)
  if (e && today > e) {
    return { kind: 'after', todayMd, win,
      text: `今天 ${todayMd} 已超出本期报单窗口（${win}）—— 面板列的是这一期的补单，下单前请确认这一期是否已经下过` }
  }
  if (s && today < s) {
    return { kind: 'before', todayMd, win,
      text: `今天 ${todayMd} 还没到本期报单窗口（${win}）—— 报单窗口尚未开始` }
  }
  return null
})
function toggleQuickOpen(key) { quickOpen[key] = !quickOpen[key] }
function quickIsOpen(key) { return !!quickOpen[key] }
const quickBrandOf = (r) => rowBrand(r) || ''
const quickFactoryOf = (r) => rowFactory(r) || ''
const quickCycleOf = (r) => rowCycle(r) || 0
/* 分组键：三个维度拼成一个稳定字符串。用 \u0001 分隔，避免品牌/分厂名里含空格或常见符号时撞键。 */
function quickKeyOf(r) {
  return [quickBrandOf(r), quickFactoryOf(r), String(quickCycleOf(r))].join('\u0001')
}
/* 分组取行 —— 硬门槛与 copyRows() **共用 copyGatePass()**（单一实现），
   但**不套 rowFilterPass**（不继承工具栏筛选，见上）。 */
function quickRowsOf() {
  const out = []
  ;(cross.value.rows || []).forEach(r => {
    if (!copyGatePass(r)) return
    if (quickTodayOnly.value && !rowOrderHit(r)) return
    out.push(r)
  })
  return out
}
/* 排序：品牌 → 分厂 → 周期（周期数字升序，未设置排最后）。缺项不藏，单独标黄。 */
const quickGroups = computed(() => {
  const map = new Map()
  quickRowsOf().forEach(r => {
    const k = quickKeyOf(r)
    let g = map.get(k)
    if (!g) {
      g = { key: k, brand: quickBrandOf(r), factory: quickFactoryOf(r), cycle: quickCycleOf(r), rows: [] }
      map.set(k, g)
    }
    g.rows.push(r)
  })
  const list = [...map.values()]
  list.forEach(g => {
    g.count = g.rows.length
    g.boxes = g.rows.reduce((s, r) => s + rowFinalQty(r), 0)
    /* v1024（2026-12-17，用户拍板）：每单合计金额 —— 用于与厂家系统下单金额快速核对。
       🔴 口径铁律：单行金额**必须**调 `amountValue(r)`（utils/forecast/calc.js 唯一实现），
          绝不在这里另写 `rowFinalQty(r) * pricePerCase(r)`；合计写法与表尾 `footTotals.amount`
          逐字一致（`(amountValue(r) || 0)` 累加）⇒ 面板金额与表格「下单金额(进价)」列不可能对不上。
       🔴 乘数同源：金额的乘数就是 `rowFinalQty(r)`，也就是「下单数量」按钮复制出去的那个数
          ⇒ 金额与复制出去的数量天然对得上，这是能与厂家系统对账的前提。
       🔴 空值绝不静默当 0：`amountValue` 返回 null 有**两种**原因，必须分开计数、分开措辞
          （缺价 / 缺规格），否则用户拿一个偏小的金额去对厂家系统，差多少、差在哪全不知道。 */
    g.amount = g.rows.reduce((s, r) => s + (amountValue(r) || 0), 0)
    g.missPrice = g.rows.filter(r => pricePerCase(r) == null).length
    g.missSpec = g.rows.filter(r => pricePerCase(r) != null && !(perCase(r.spec, r.unit, r) > 0)).length
    /* 整单全部算不出 ⇒ 显示「—」而不是「¥0」（¥0 会被读成「这一单不要钱」）。 */
    g.amountNone = g.missPrice + g.missSpec >= g.count
    g.noBrand = !g.brand
    g.noFactory = !g.factory
    g.noCycle = !g.cycle
    g.warn = g.noBrand || g.noFactory || g.noCycle
    g.title = (g.brand || '未设品牌') + ' · ' + (g.factory || '未设分厂') + ' · ' + (g.cycle > 0 ? '+' + g.cycle + '天到' : '未设到货周期')
  })
  /* v1027（2026-12-17，用户拍板）：排序改为 **品牌第一优先** —— 同一个品牌的单必须上下连续。
     诉求原话：「蒙牛鲜奶如果有三张单，这三张单排从上到下排在一起，中间不要插入别的品牌，
     因为需要一次把同一个品牌订单下完」。

     🔴 为什么原来的排序是错的：旧规则把 `warn`（缺项单）放在**品牌之前**沉底。
        生产上分厂 394 个全空 ⇒ 绝大多数单都是 warn，于是同一个品牌被拆成两截：
        填了分厂的那单被顶到最前（正常单在前），同品牌没填分厂的几单被压到最底，
        中间插进别的品牌 —— 正是用户截图里「蒙牛鲜奶」被拆开的现象。
        用户是**照着清单一次下一个品牌**的，品牌被打断等于每单都要来回找。

     🔴 沉底规则**没有丢，只是降级到品牌内部**：
        · 未设品牌 ⇒ 无法归组，整体沉到最末（品牌为空在 localeCompare 里最小，必须显式判）；
        · 同品牌内仍是「正常单在前、缺项单在后」—— 口径与原来一致，只是作用域从全局缩到品牌内。
        ⚠️ 副作用（预期）：要补档案的单不再全部聚在末尾，会散在各品牌块内。
           这正是「一次下完一个品牌」的代价，用户已明确要这个。缺项仍有琥珀边框 + 左侧色条 + 文案兜底。 */
  list.sort((a, b) =>
    (a.noBrand ? 1 : 0) - (b.noBrand ? 1 : 0) ||
    a.brand.localeCompare(b.brand, 'zh') ||
    (a.warn ? 1 : 0) - (b.warn ? 1 : 0) ||
    a.factory.localeCompare(b.factory, 'zh') ||
    (a.cycle || 99) - (b.cycle || 99))
  /* 序号在**排序后**才赋：回执里报「第 N 单」必须与弹窗里看到的顺序一致，否则用户对不上号。 */
  list.forEach((g, i) => { g.idx = i + 1 })
  return list
})
const quickTotal = computed(() => {
  const gs = quickGroups.value
  /* v1024：金额与两类缺口一并汇总 —— 顶部汇总条也要带「几个没计入」，不能只卡片带。 */
  return {
    orders: gs.length,
    items: gs.reduce((s, g) => s + g.count, 0),
    boxes: gs.reduce((s, g) => s + g.boxes, 0),
    amount: gs.reduce((s, g) => s + g.amount, 0),
    missPrice: gs.reduce((s, g) => s + g.missPrice, 0),
    missSpec: gs.reduce((s, g) => s + g.missSpec, 0),
  }
})
/* v1024：金额展示的唯一格式化 —— 走既有 `fmt()`（千分位、最多 2 位小数），与主表一致，
   **不新写格式化函数**；前缀 ¥ 与主表一致。
   🔴 三态：有金额 → 「¥1,284.50」；整单全缺 → 「—」（不是 ¥0）；有缺口 → 外层加 .warn 变琥珀。 */
function quickAmtText(g) {
  if (!g || g.amountNone) return '—'
  return '¥' + fmt(g.amount)
}
/* v1024：缺口说明文案（缺价 / 缺规格分开措辞，不合并成一句「缺数据」）。 */
function quickMissText(g) {
  if (!g) return ''
  const parts = []
  if (g.missPrice) parts.push(`${g.missPrice} 个品缺价`)
  if (g.missSpec) parts.push(`${g.missSpec} 个品缺规格`)
  return parts.length ? parts.join('、') + '，未计入' : ''
}
/* 「已复制 x / N 单」：两样都复制过才算这一单完成（只复制编码没复制数量 = 单子没下完） */
const quickDoneOrders = computed(() => quickGroups.value.filter(g => quickDone[g.key] && quickDone[g.key].code && quickDone[g.key].qty).length)
function quickMark(key, kind) {
  if (!quickDone[key]) quickDone[key] = { code: false, qty: false }
  quickDone[key][kind] = true
}
function quickIsDone(key, kind) { return !!(quickDone[key] && quickDone[key][kind]) }
/* 复制某组的厂商编码 —— 与数量共用 g.rows（v616 铁律：同一次取行） */
function quickCopyCodes(g) {
  if (!g || !g.rows.length) { toast('这一单没有可复制的内容', 'warn'); return }
  /* v1026：第 5 参 `true` = 给厂家系统粘的，补结尾行结束符（否则蒙牛系统丢末行）。
     `after`（第 4 参）保持原样 —— 蚂蚁线只在真写进剪贴板后亮。 */
  _copyText(g.rows.map(r => _rowCode(r)).join('\n'), 'codes',
    `已复制 ${g.rows.length} 个厂商编码（第 ${g.idx} 单 · ${g.title}）`, () => quickMark(g.key, 'code'), true)
}
/* 复制某组的下单数量 —— 行序与编码完全一致（同一个 g.rows） */
function quickCopyQty(g) {
  if (!g || !g.rows.length) { toast('这一单没有可复制的内容', 'warn'); return }
  /* v1026：同 quickCopyCodes —— 补结尾行结束符。 */
  _copyText(g.rows.map(r => String(rowFinalQty(r))).join('\n'), 'qty',
    `已复制 ${g.rows.length} 条下单数量（第 ${g.idx} 单 · ${g.title}）`, () => quickMark(g.key, 'qty'), true)
}

/* v1024：「去设置」两颗按钮 —— 去商品档案补到货周期 / 补分厂。
   🔴 必须走 `goNav`（useGoPage，v768 全站唯一实现）：权限判据 + 页名反查都在里面。
      两页门槛**不同**（/forecast = forecast 模块 + 4 角色；/archive/products = data 模块 + 5 角色），
      不能假设「能看面板就能进档案」—— 所以必须判据，不是直接 router.push。
   🔴 无权限时 goNav 内部原地 toast、返回 false ⇒ 这里**不关面板、不跳走**（按钮动作要「留在原地 + 一句反馈」）。
   🔴 跳转只解决「到得了」，不解决「改得动」：无写权限的人跳过去会看到灰字不可点（档案页自己处理）。 */
function goSetCycle() { goNav('/archive/products') }
function goSetFactory() { goNav('/archive/products') }

/* ===================== v1023（2026-12-16）：小程序商品上架 / 撤下（独立面板） =====================
   诉求原话：「我们现在小程序商品上架/下架藏在批量操作里，对于新用户来说很不友好，有没有更好的做法」。

   改造前是**三重门槛**（代码实测，非印象）：
     ① 入口在「批量操作」下拉第 2 项，名字里没有"小程序"三个字；
     ② **只在改单编辑态出现** —— 只读态工具行里 `batchMenuOpen` 出现 0 次；
     ③ 清单外商品默认看不见，要先勾「显示全部商品」，而那个开关与上架毫无文字关联。
   更硬的一条：上架/撤下**借道「保存报单」生效**（打 `_listAdd` 标记 → `saveEdits()` →
     后端 `save_matrix` → `_sync_period_product_list` 整期重算）⇒ 上架 3 个商品 = 把整张
     294 行报单表重提一遍，且必须先进改单态。

   本面板把「上架/下架」从批量操作里的一个动作，变成**一件独立的事**：
     · 一级按钮「小程序上架」，**只读态与改单态都常驻**（放 `.grid-ctl-row`，两态都有这个容器）；
     · 左右两栏：已上架（门店能搜到能报）/ 未上架（门店搜不到）—— 不用先勾任何开关；
     · 走**独立接口** `POST /api/forecast/periods/{pid}/shelf`，只写清单表、完全不碰报单数量。

   🔴 数据来源**不新增 GET**（见 shelfAllProds / shelfImported 声明处）：新增一个「哪些商品在售」
      的接口 = 又一份口径分叉，本项目在 v607 品牌筛选、v616 行可见性上各踩过一次。

   🔴 与 `save_matrix` 的互相覆盖（设计方案 §3.5，**端到端验收的最后一格**）：
      后端 `save_matrix` 每次保存都按 payload 行集**整期重算**清单（不在 payload 的清单行被删、
      payload 里有正数量的行被加回）。故本面板操作成功后**必须立即重载**，否则会出现
      「刚上架的商品保存一次又没了」「刚撤下的商品自己回来」。

   权限：后端按 `/api/forecast` 前缀归 `forecast` 模块 + `create` 动作（RBAC 中间件），
     前端门禁必须用 `canDo('forecast','create')` —— **不是**改单那颗的 `canDo('data','create')`，
     否则会造出「点得动却 403」的假入口。 */
const shelfOpen = ref(false)
const shelfKw = ref('')                 // 面板内搜索（不继承工具栏筛选，见下）
const shelfBrand = ref('')              // 面板内品牌（空 = 全部）
const shelfSel = reactive({})           // { [pid]: true }，**不落库**（关面板即清）
const shelfBusy = ref(false)
/* 面板内搜索/品牌**刻意不继承工具栏**那套筛选：工具栏筛的是「表格现在显示哪些行」，
   而面板回答的是「小程序里现在能报什么」—— 两个不同的问题。继承会让用户「明明搜到了、
   却因为表格上有个筛选而看不到」，且面板里没有任何地方提示那个筛选开着。 */
function resetShelfState() {
  shelfKw.value = ''
  shelfBrand.value = ''
  for (const k of Object.keys(shelfSel)) delete shelfSel[k]
}
function toggleShelf() {
  const open = !shelfOpen.value
  _closePopPanes(open ? 'shelf' : '')
  shelfOpen.value = open
  if (open) resetShelfState()
}
/* 面板门禁：与后端 RBAC 同模块同动作（见上方注释）。`canDo` 三态 fail-open ⇒ 权限接口抖动时
   不会把按钮藏掉（方向正确：真正的边界在后端）。 */
const shelfPermBlocked = computed(() => !canDo('forecast', 'create'))
/* 本期已报数量（按 pid）—— 撤下这些商品会被后端拒绝（`skipped.reason='reported'`）。
   判据与「批量撤下」的 `rowHasQty` **同一个函数**（不另写一份）。
   ⚠️ 它只是**面板里的提示**（标黄 + 说明会跳过几个）；真正的拒绝在后端，且回执会如实报出跳过数。 */
const shelfReportedSet = computed(() => {
  const s = new Set()
  ;(cross.value.rows || []).forEach(r => {
    const pid = Number(r && r.product_id) || 0
    if (pid > 0 && rowHasQty(r)) s.add(pid)
  })
  return s
})
/* 两栏原始数据（未筛）。`listed` 侧来自登记台账（含已停用），`unlisted` 侧 = 在售档案 − 清单。 */
const shelfRowsAll = computed(() => {
  const listed = []
  ;(shelfImported.value || []).forEach(p => {
    const pid = Number(p && p.id) || 0
    if (pid <= 0) return
    listed.push({ pid, name: p.name || '', barcode: p.barcode || '', brand: p.brand || '',
      spec: p.spec || '', code: p.product_code || '', off: !(Number(p.is_active) === 1) })
  })
  const inList = listPidSet.value || new Set()
  const unlisted = []
  ;(shelfAllProds.value || []).forEach(p => {
    const pid = Number(p && p.id) || 0
    if (pid <= 0 || inList.has(pid)) return
    unlisted.push({ pid, name: p.name || '', barcode: p.barcode || '', brand: p.brand || '',
      spec: p.spec || '', code: p.product_code || '', off: false })
  })
  return { listed, unlisted }
})
/* 面板内品牌候选（两栏合并去重） */
const shelfBrandOptions = computed(() => {
  const s = new Set()
  const { listed, unlisted } = shelfRowsAll.value
  listed.forEach(p => { if (p.brand) s.add(p.brand) })
  unlisted.forEach(p => { if (p.brand) s.add(p.brand) })
  return [...s].sort((a, b) => a.localeCompare(b, 'zh'))
})
/* 面板内搜索：与表格 `rowMatchText` **同口径**（名称 / 厂家编码 / 条码含后 4 位 / 拼音首字母），
   不另写一份匹配规则 —— 否则会出现「表格搜得到、面板搜不到」这种同屏两套答案。 */
function shelfMatch(p) {
  const f = shelfKw.value.trim().toLowerCase()
  if (f) {
    if (String(p.name || '').toLowerCase().includes(f)) return true
    if (String(p.code || '').toLowerCase().includes(f)) return true
    const bc = String(p.barcode || '').toLowerCase()
    if (bc && (bc.includes(f) || (f.length >= 3 && bc.endsWith(f)))) return true
    const py = pyMap.value[String(p.pid)]
    if (py && py.toLowerCase().includes(f)) return true
    return false
  }
  return true
}
function shelfBrandPass(p) { return !shelfBrand.value || p.brand === shelfBrand.value }
const shelfListed = computed(() => shelfRowsAll.value.listed
  .filter(p => shelfMatch(p) && shelfBrandPass(p))
  .sort((a, b) => a.name.localeCompare(b.name, 'zh')))
const shelfUnlisted = computed(() => shelfRowsAll.value.unlisted
  .filter(p => shelfMatch(p) && shelfBrandPass(p))
  .sort((a, b) => a.name.localeCompare(b.name, 'zh')))
const shelfCounts = computed(() => ({
  listed: shelfRowsAll.value.listed.length,
  unlisted: shelfRowsAll.value.unlisted.length,
}))
/* 角标：未上架数（**不受面板内搜索/品牌影响** —— 角标回答的是「还有多少品没上架」，
   跟着面板筛选变会让人以为筛掉的那批已经上架了）。 */
const shelfUnlistedCount = computed(() => shelfRowsAll.value.unlisted.length)
function shelfIsSel(pid) { return !!shelfSel[pid] }
function shelfToggle(pid) { if (shelfSel[pid]) delete shelfSel[pid]; else shelfSel[pid] = true }
function shelfSelAll(list, on) {
  list.forEach(p => { if (on) shelfSel[p.pid] = true; else delete shelfSel[p.pid] })
}
const shelfSelIds = computed(() => Object.keys(shelfSel).map(Number).filter(v => v > 0))
const shelfSelCount = computed(() => shelfSelIds.value.length)
/* 选中的里面有多少「本期已报单」—— 提前告诉用户会跳过几个，不等点完才被拒 */
const shelfSelReported = computed(() => shelfSelIds.value.filter(pid => shelfReportedSet.value.has(pid)).length)
/* 当前期次 id（就地取，与本文件其它期次取值同式 —— 见 _allocPid 那段注释） */
function shelfPid() { return Number((cross.value && cross.value.period && cross.value.period.id) || 0) }
const shelfNoPeriod = computed(() => !(shelfPid() > 0))
const shelfPeriodClosed = computed(() => {
  const pid = shelfPid()
  if (!pid) return false
  const p = periods.value.find(x => Number(x.id) === pid)
  return !!(p && p.status && p.status !== 'open')
})
const shelfBlockedHint = computed(() => {
  if (shelfPermBlocked.value) return '当前角色没有「预报订货管理 · 新增」权限，改不了小程序上架清单。'
  if (shelfNoPeriod.value) return '当前没有期次（合成「今日报单」没有期次），无法调整小程序上架清单。请先新建或选择一个期次。'
  if (shelfPeriodClosed.value) return '本期次已关闭（关闭即定稿），不能调整小程序上架清单。如需调整请新建期次。'
  return ''
})
/* 执行上架 / 撤下。
   🔴 成功后**必须立即重载**（设计方案 §3.5）：后端 `save_matrix` 会按 payload 行集整期重算清单，
   不重载就会出现「刚上架的商品保存一次又没了」「刚撤下的商品自己回来」。
     · 只读态 → `loadCross()`
     · 改单态 → 先 `saveDraftNow()` 保住未提交改动，再 `loadEditGrid()`（既有范式，见 watch(showAllProducts)） */

/* 唯一执行入口 —— 「小程序上架」面板与「批量操作」里那两项**都走这里**。
   🔴 为什么必须共用：两套写入路径 = 两套口径，迟早打架（设计方案 §4.5）。
      改这里之前先搜调用点：`shelfApply`（面板）、`batchAddToList` / `batchRemoveFromList`（批量操作）。 */
async function shelfCall(action, ids) {
  const pid = shelfPid()
  const r = await forecastApi.shelfPeriod(pid, { action, product_ids: ids })
  /* 成功后清空面板选择并**立即重载**（§3.5 铁律）。 */
  for (const k of Object.keys(shelfSel)) delete shelfSel[k]
  if (editMode.value) { saveDraftNow(); await loadEditGrid() } else { await loadCross() }
  return r
}
/* 回执**如实报出跳过数与原因**，绝不静默 —— 面板里标黄只是提示，后端才是判据。
   返回 [文案, 级别]，由调用方决定怎么显示（面板用 toast，批量操作也用 toast）。 */
function shelfReceipt(action, r) {
  const isOn = action === 'on'
  const added = Number(r && r.added) || 0
  const removed = Number(r && r.removed) || 0
  const skipped = (r && r.skipped) || []
  const why = {}
  skipped.forEach(s => { why[s.reason] = (why[s.reason] || 0) + 1 })
  const parts = []
  if (why.reported) parts.push(`${why.reported} 个本期已有人报单、不能撤`)
  if (why.already) parts.push(`${why.already} 个本来就是这个状态`)
  if (why.not_in_archive) parts.push(`${why.not_in_archive} 个在商品档案里找不到`)
  const done = isOn ? added : removed
  return [
    (isOn ? `已上架 ${done} 个商品` : `已撤下 ${done} 个商品`)
      + (parts.length ? `；跳过 ${skipped.length} 个（${parts.join('、')}）` : '')
      + `；本期清单现有 ${Number(r && r.listed_count) || 0} 个商品`,
    skipped.length ? 'warn' : 'ok',
  ]
}
async function shelfApply(action) {
  if (shelfBusy.value) return
  const ids = shelfSelIds.value.slice()
  if (!ids.length) { toast('请先在面板里勾选商品', 'warn'); return }
  const hint = shelfBlockedHint.value
  if (hint) { toast(hint, 'warn'); return }
  const isOn = action === 'on'
  const n = ids.length
  const rep = shelfSelReported.value
  const ok = await store.confirm(
    (isOn ? `把选中的 ${n} 个商品上架到本期小程序清单？\n\n` : `把选中的 ${n} 个商品从本期小程序清单撤下？\n\n`)
    + (isOn
      ? `· 上架后：所有门店在小程序报单页都能搜到并报这些商品。\n`
      : `· 撤下后：门店在小程序报单页**搜不到**这些商品（不能报新单）。\n`
        + (rep > 0 ? `· ⚠️ 其中 ${rep} 个本期已有人报单（有数量），**不会被撤下**。\n` : ''))
    + `· 不改商品档案，不产生也不删除任何报单数量。\n`
    + `· 只对本期生效，不影响其他期次。\n`
    + (isOn ? '' : `· 想再加回来：重新打开本面板，在右栏勾选后点「上架选中的」。\n`)
    + `\n点「确定」立即生效。`
  )
  if (!ok) return
  shelfBusy.value = true
  try {
    const [text, kind] = shelfReceipt(action, await shelfCall(action, ids))
    toast(text, kind)
  } catch (e) {
    toast('操作失败：' + ((e && e.message) || '请稍后重试'), 'warn')
  } finally {
    shelfBusy.value = false
  }
}
/* ── v703（2026-10-27）：一键复制**整张报单数据**（给主管的 Excel 用；与上面「复制报单」不是一回事）──
   用户口径（2026-10-27 当面确认，原话）：
     「只复制数字，列从『周运潘』开始、『备货』结束，行从商品第一行到最后一行；
       如果按品牌筛选，行就从筛选后的第一行到最后一行。」
   ⇒ 复制的是**报单对象列那一段**（`cross.units` 全段），不是整张表：
     · 不含表头、不含商品名等主档列、不含合计/金额等汇总列；
     · 列序 = 报单对象名册顺序（生产实测 2026-10-27：周运潘 → 备货，共 19 列）；
     · 行序 = 屏幕从上到下（含排序、品牌/到货周期/搜索/列筛选、分组折叠的影响）；
     · 无报单格**留空**（TSV 里是两个连续制表符），**绝不写 0** —— 屏幕就是空白，
       写 0 会把「没报」与「报了 0」混为一谈，主管算均值/计数全被污染。
       v1032：这句话原来的实现只挡了「缺这个键」，挡不住数据里大量存在的**显式 0**
       （`addUnit()` 建列时给每行塞 0、草稿恢复/复制行也写 0）⇒ 粘出来满屏 0。
       现在缺键与显式 0 都走 `blankZero()` 收敛成空，负数原样保留（见 `cellRaw()` 的同一段注释）。
   格式 = TSV（`\t` 分列、`\r\n` 分记录）：Excel 粘贴零调整的唯一稳妥格式 ——
     逗号会被 Excel 按 CSV 猜列，中文列名一多就错位；`\r\n` 比 `\n` 在 Windows Excel 里更稳。
   🔴 因为**不含商品名**，粘贴位置必须与页面行序对齐（主管的表里已有商品行）。
      一旦对不齐，整体错位且肉眼看不出来 ⇒ 回执必须报出「首行商品 → 末行商品」，
      这是用户粘完唯一能自查的锚点（不静默失效原则）。 */
function copyReportMatrix() {
  const items = screenRowItems()
  const units = cross.value.units || []
  if (!items.length) { toast('当前没有可复制的商品行（还没选期次，或筛选后为空）', 'warn'); return }
  if (!units.length) { toast('本期没有报单对象列可复制', 'warn'); return }
  const clean = v => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ')
  const lines = items.map(it => units.map(u => {
    const q = it.r.qtyByUnit ? it.r.qtyByUnit[u.name] : undefined
    /* v1032：与 `cellRaw()` 同一判据 —— **显式 0 也留空**，不只是缺键。
       用户说"导出"，但一键复制粘进 Excel 是同一个意图、同一批数据；
       只改导出的话，主管换个按钮又是满屏 0，会再来一轮。
       🔴 顺序不能反：先 `blankZero` 判空、非空再过 `clean`（clean 只负责清制表符/换行，
          它在 `null` 上是靠 `v == null` 兜的，别指望它顺手吞 0）。 */
    const b = blankZero(q)
    return b === '' ? '' : clean(b)
  }).join('\t'))
  const first = items[0].r.name || '—'
  const last = items[items.length - 1].r.name || '—'
  _copyText(lines.join('\r\n'), '报单数据',
    `已复制 ${items.length} 行 × ${units.length} 列（${units[0].name} → ${units[units.length - 1].name}；商品 ${first} → ${last}）${copyScopeText()}`)
}

/* ---- 增强：撤销/重做 · 校验 · 区域复制 · 金额 · 草稿 · 筛选 · 口径 · 导出 ---- */
// 价格口径：dist=分销价 / sale=标准售价
// v184d：报单金额 / 单价口径统一为「进价」。
//   此前 displayPrice 走 dist/sale_price（受已失效的 priceBasis 开关影响），与「按进价」要求不符，
//   且只读表「单价(进价)」列因无渲染分支而空白、「下单金额(进价)」列误显分销价。现统一改走 factoryPrice。
// 🔴 v226b：本处原写「与后端 db.factory_price_sql 逐字同构（两列同义）」—— **该表述已不成立**，
//   两处口径**有意分家**：本函数（金额基准）只认 `factory_price`（元/箱）；而
//   `db.factory_price_sql` 服务的是「档案里有没有价格信息」（闸门/缺价计数/列表展示），仍含历史列回退。
//   详见 `factoryPrice()` 定义处的长注释。改这条链前请先确认问的是「算钱」还是「有没有录过」。
function displayPrice(r) {
  const v = factoryPrice(r)
  return v > 0 ? v : null
}
/* ⚠️ v900：模板里**已经不再调用** displayPrice —— 原来两处调用（报单数字悬停的「按行单价估算」、
   明细展开行的「各单元 ¥」）都是「小单位数量 × 元/箱」，单位不成立，已整段删除。
   行金额的唯一口径是 `amountValue()`（最终下单箱 × 元/箱），别再拿本函数去乘小单位数量。 */
// 筛选（商品名）
const filterText = ref('')
/* v377：把「为什么这行看不见」拆成两段 —— 前三条是**筛选类**（用户主动把行筛掉了）；
   原最后一条是**分页**（行还在，只是不在当前页），v605 起分页机制已删除 ⇒ 只剩筛选类。
   🔴 为什么当初要拆：行菜单要告诉用户「你选中的区间里有几行是看不见的」，两种原因的
      用户动作完全不同（前者要去清筛选，后者只需翻页）。笼统算成「已被筛选隐藏」会骗人。
   本函数就是「这行现在看不看得见」的唯一判据（模板 `v-show` 直接用它）。 */
function rowBaseShown(ri) {
  /* v616：判据已合并到 rowFilterPass（与查看态 rowVisible 同源）。
     v607 那条「品牌条件只写在查看态」的根因就是两份实现，现只保留一条。
     rowSumOf 命中 rowSumArr 建的 WeakMap，等价于原先直接取 rowSumArr[ri]，无额外开销。 */
  return rowFilterPass(cross.value.rows[ri])
}
/* ===================== v615：选行 → 批量上架 / 批量撤下 =====================
   v613/v614 给的是「按**当前筛选结果**整批上架/撤下」，主语是筛选。真机用下来暴露两个
   结构性问题（用户因此提出本版设计）：
     ① 撤某个品牌会连带撤掉**原本就在清单里**的同品牌商品 —— 筛选表达不了「只要这几个」；
     ② 按钮上的数 = 候选总数（实测 156 个），手滑一下就是一次大批量动作，且无法逐项复核。
   ⇒ v615 把主语从「筛选」还给「用户选中的行」：
        序号列前加复选框（单勾 / 多勾 / 表头全选当前可见）→ 工具栏「批量操作」→ 上架 / 撤下。
      筛选只决定「哪些行能被勾到」，不再直接决定「动哪些」。

   语义铁律（沿用 v613/v614，一条没改）：
   · 上架 = 只进 `forecast_import_products`（小程序 fill-search 的唯一来源），**不产生报单数量**、
     不改商品档案。后端靠 payload 里的 `add_to_list` 旗标拿到资格（eligible 第三支）。
   · 撤下 = 只退清单（门店搜不到），**行仍留在 payload** ⇒ 已报数量 / 加单 / 手工单价一个字不动。
     与「删行」严格分开：删行走的是 `save_matrix` 整期清空重建，数量会一并消失。
   · 🔴 有数量的行**不许撤**：后端 eligible 含 `qty>0`，撤了下次任何保存都会被自动加回
     （"撤下了过几天自己回来"，且零报错）。所以候选里排除，并在面板/确认框明说被跳过几个。
   · 补录行（`_new`）既不进「上架」候选（v612 的 is_new 已覆盖，保存即入清单），
     也不进「撤下」候选（它此刻还不在清单里，谈不上撤）。

   ⚠️ 勾选状态放在**行对象**上（`r._sel`）而不是索引数组：排序会重排行序、筛选会隐藏行，
     而用户的心智是「我勾的是这个商品」，不是「第 7 行」。代价是已勾的行被筛选藏起来后，
     批量动作仍对它生效 —— 所以面板与确认框都必须报出「其中 N 个被隐藏」，不能静默扩大范围。 */

/* 当前可见行的索引（＝ 模板 `v-show` 用的同一判据 rowBaseShown）。
   表头全选、候选统计、隐藏计数三处共用，避免又一次「两份实现」（v607 的老坑）。 */
const visibleRowIdx = computed(() => {
  const rows = cross.value.rows || []
  const out = []
  for (let i = 0; i < rows.length; i++) if (rowBaseShown(i)) out.push(i)
  return out
})
const selRows = computed(() => (cross.value.rows || []).filter(r => r && r._sel && !r._deleted))
const selCount = computed(() => selRows.value.length)
const selAllVisible = computed(() => {
  const vis = visibleRowIdx.value
  if (!vis.length) return false
  const rows = cross.value.rows || []
  return vis.every(i => rows[i] && rows[i]._sel)
})
const selSomeVisible = computed(() => {
  if (selAllVisible.value) return false
  const rows = cross.value.rows || []
  return visibleRowIdx.value.some(i => rows[i] && rows[i]._sel)
})
/* 已勾但当前被筛选隐藏的行数 —— 批量动作会波及它们，所以必须显式报出来。 */
const selHiddenCount = computed(() => {
  const rows = cross.value.rows || []
  let n = 0
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (r && r._sel && !r._deleted && !rowBaseShown(i)) n++
  }
  return n
})

function toggleRowSel(ri, r) {
  if (!editMode.value) return
  const row = r || (cross.value.rows || [])[ri]
  if (!row) return
  row._sel = !row._sel
  /* 刻意**不** saveDraftNow：勾选是瞬时交互状态，而 saveDraftNow 会把整个 cross 全量
     JSON.stringify 一次（294 行）—— 连勾几十个就是几十次全量序列化，卡在 UI 线程上。
     代价：刷新后勾选丢失（可接受，用户此时还没开始批量动作）。 */
}
/* 表头全选：只勾/取消**当前可见**的行；已勾上的隐藏行保持原状
   （否则用户「筛品牌 A 全选 → 改筛品牌 B 全选」会把 A 的选择清掉，与他的心智相反）。 */
function toggleSelectAllVisible(on) {
  const rows = cross.value.rows || []
  visibleRowIdx.value.forEach(i => { if (rows[i]) rows[i]._sel = !!on })
}
function clearRowSel() {
  ;(cross.value.rows || []).forEach(r => { if (r) delete r._sel })
  batchMenuOpen.value = false
}
/* 候选一律从「选中的行」里筛。与 v613/v614 的差别只在数据源（selRows vs 全表可见行）。 */
const batchAddCandidates = computed(() => {
  if (!editMode.value) return []
  const inList = listPidSet.value || new Set()
  return selRows.value.filter(r => {
    const pid = Number(r.product_id) || 0
    if (pid <= 0) return false          // 无档案号：清单唯一键 (period_id, product_id) 登不进去
    if (inList.has(pid)) return false   // 已在本期清单里，无需再上架
    if (r._new) return false            // 手工补录行：保存即入清单（v612 已覆盖）
    return true
  })
})
function rowHasQty(r) {
  const q = (r && r.qtyByUnit) || {}
  for (const k in q) { if ((Number(q[k]) || 0) > 0) return true }
  return false
}
const batchDelPlan = computed(() => {
  const ok = []
  let blocked = 0
  if (!editMode.value) return { ok, blocked }
  const inList = listPidSet.value || new Set()
  selRows.value.forEach(r => {
    const pid = Number(r.product_id) || 0
    if (pid <= 0 || !inList.has(pid)) return   // 本来就不在本期清单里，无「撤下」可言
    if (r._new) return
    if (rowHasQty(r)) { blocked++; return }
    ok.push(r)
  })
  return { ok, blocked }
})
const batchDelCandidates = computed(() => batchDelPlan.value.ok)
const batchDelBlocked = computed(() => batchDelPlan.value.blocked)

/* ===================== v618：按勾选的行批量设置到货周期 =====================
   v617 曾做成「按品牌」，用户当场否掉：「同一个品牌到货周期也可能不一样」。
   生产数据印证：蒙牛低温内部本就并存 +3(13) / +4(21) ⇒ 按品牌设＝把不同商品强行拉平。
   ⇒ 主语改为**表格里勾选的行**，入口并进「批量操作」（与上架/撤下同一套交互）。

   🔴 四条口径（改这里之前先读完）：
     ① 可设置 = `product_id > 0` 的选中行。**不排除停用、不排除本期清单外** ——
        用户勾了就是他要改（本期清单里就混着 3 个 is_active=0 却照样在报单的商品；
        按在售过滤 = "勾了却没变"，本项目最难查的缺陷形态）。
     ② 这里**没有「留空 = 跳过」**：这是专为设置打开的弹窗，留空直接不给应用；
        要清除周期必须显式填 0。（与 v617 品牌面板的「留空=跳过」相反 —— 那是多行表格，
        空格子多半是"这个品牌还没想好"；这里是单值输入，空 = 还没填。）
     ③ 预告数 `rowCycCount` 与后端 `changed` **同源**（都从行上的现值差分算），
        不会出现「预告 8、实际改了 6」。后端 UPDATE 另带 `!=days` 守卫，重复设同值 ⇒ 0。
     ④ 应用成功只**本地同步 `arrival_lead_days` 一个字段**（不重拉数据）——
        重拉会丢掉改单草稿；而本次改动已由后端确认落库。
   勾选状态**不清**：用户很可能接着对同一批做撤下/上架。 */
const rowCycOpen = ref(false)
const rowCycDays = ref('')
const rowCycSaving = ref(false)

const rowCycRows = computed(() => selRows.value.filter(r => Number(r.product_id) > 0))

/* 当前周期分布：未设置（0）排最后，与周期筛选面板同序。 */
const rowCycDist = computed(() => {
  const m = {}
  rowCycRows.value.forEach(r => { const d = rowCycle(r); m[d] = (m[d] || 0) + 1 })
  return Object.keys(m).map(k => ({ days: Number(k), n: m[k] }))
    .sort((a, b) => ((a.days === 0 ? 1 : 0) - (b.days === 0 ? 1 : 0)) || (a.days - b.days))
})
/* 品牌抽样：让用户确认"勾的是这批"，不是统计口径（选择很大时只列前 4 个）。 */
const rowCycBrandText = computed(() => {
  const seen = []
  rowCycRows.value.forEach(r => {
    const b = String(rowBrand(r) || '').trim() || '未填品牌'
    if (!seen.includes(b)) seen.push(b)
  })
  if (!seen.length) return '—'
  return seen.slice(0, 4).join('、') + (seen.length > 4 ? ' 等 ' + seen.length + ' 个品牌' : '')
})
/* 已勾但被筛选隐藏的行：动作照样生效，必须显式报（沿用 v615 selHiddenCount 的口径）。 */
const rowCycHidden = computed(() => rowCycRows.value.filter(r => !rowFilterPass(r)).length)

/* 输入解析：空 = 还没填（不能应用，也不是"清除"）；0 = 清除；其余走 parseArrivalDays。 */
const rowCycVal = computed(() => {
  const raw = String(rowCycDays.value == null ? '' : rowCycDays.value).trim()
  if (raw === '') return { ok: false, empty: true, value: 0 }
  const r = parseArrivalDays(raw)
  return { ok: r.ok, empty: false, value: r.value }
})
const rowCycBad = computed(() => !rowCycVal.value.ok && !rowCycVal.value.empty)
const rowCycCount = computed(() => {
  const v = rowCycVal.value
  if (!v.ok) return 0
  return rowCycRows.value.filter(r => rowCycle(r) !== v.value).length
})
const rowCycSummary = computed(() => {
  const v = rowCycVal.value
  if (v.empty) return '填一个到货天数（如 3 表示 +3 天）'
  if (!v.ok) return '请填 0~365 的整数天数（如 3）'
  if (!rowCycCount.value) {
    return v.value ? '所选商品已经是 +' + v.value + '天了，无需修改' : '所选商品本来就没设周期，无需修改'
  }
  /* 覆盖已有周期必须报数：勾中的行里 +3/+4 完全可能混着（同品牌也会混），
     一律设成一个值就会改掉其中一部分 —— 不报＝用户改完才发现某几个"变早了"。 */
  const ow = rowCycRows.value.filter(r => rowCycle(r) > 0 && rowCycle(r) !== v.value).length
  return '将修改 ' + rowCycCount.value + ' 个商品' + (ow ? '，其中 ' + ow + ' 个原本已有别的周期' : '')
})

function openRowCyc() {
  if (!rowCycRows.value.length || savingEdit.value) return
  batchMenuOpen.value = false          // Modal 自带遮罩，下拉留着会叠两层
  rowCycDays.value = ''
  rowCycOpen.value = true
  /* 不做手动 focus：输入框标了 `data-autofocus`，由 Modal 组件在打开时统一聚焦
     （两处都抢会赛跑 —— watch 也在 nextTick 之后，谁后跑谁赢，结果不稳定）。 */
}
function closeRowCyc() {
  rowCycOpen.value = false
  rowCycSaving.value = false
}

async function applyRowCyc() {
  const v = rowCycVal.value
  if (!v.ok || !rowCycCount.value || rowCycSaving.value) return
  const pids = rowCycRows.value.map(r => Number(r.product_id)).filter(n => n > 0)
  if (!pids.length) return
  rowCycSaving.value = true
  try {
    const r = await api('/api/products/batch-arrival', {
      method: 'POST',
      body: { product_ids: pids, days: v.value },
    })
    // 本地同步：改完立刻按周期筛就必须看得到（等下次重载 = 用户以为没生效）。
    //   只改 arrival_lead_days 这一个字段 —— 数量、加单、草稿一律不碰。
    const want = new Set(pids)
    ;(cross.value.rows || []).forEach(row => {
      if (want.has(Number(row.product_id))) row.arrival_lead_days = v.value
    })
    const n = Number(r && r.changed) || 0
    toast(n > 0
      ? '已把 ' + n + ' 个商品的到货周期设为 ' + (v.value ? '+' + v.value + '天' : '未设置')
      : '所选商品已经是这个周期，无改动',
      n > 0 ? 'success' : 'warn')
    rowCycOpen.value = false
  } catch (e) {
    toast(e.message || '设置失败', 'err')
  } finally {
    rowCycSaving.value = false
  }
}

/* ===================== v673：按勾选的行批量设置「下单日」 =====================
   与 v618「批量设置到货周期」逐条同构（同一批勾选、同样改商品档案、同样不产生报单数量），
   差别只有字段与值域：`order_days` 是一个**节奏**而不是一个天数。
   🔴 两条值得记住的口径：
     ① 「每天」与「未设置」在筛行上**等价**（都恒命中），故不提供「清除」这个第 6 个选项 ——
        少一个选项就少一种误操作；要恢复"每天都下"就选「每天」。
     ② 「从品名识别」是**批量**动作：勾中的行各自按自己的品名得到不同规则，故按规则分组、
        逐组调接口（组数 = 本批出现的规则种类，实测最多 4~5 组），不是一次全设成一个值。 */
const rowOrdOpen = ref(false)
const rowOrdSaving = ref(false)
const ordMode = ref('')          // '' | 'd' | 'p:odd' | 'p:even' | 'w' | 'm'
const ordWeek = ref([])          // number[]（1=周一 … 7=周日）
const ordMonthText = ref('')

const ORD_MODES = [
  { v: 'd', t: '每天' },
  { v: 'p:odd', t: '隔天·单号组' },
  { v: 'p:even', t: '隔天·双号组' },
  { v: 'w', t: '每周几' },
  { v: 'm', t: '每月几号' },
]
const WEEK_OPTS = [
  { v: 1, t: '周一' }, { v: 2, t: '周二' }, { v: 3, t: '周三' }, { v: 4, t: '周四' },
  { v: 5, t: '周五' }, { v: 6, t: '周六' }, { v: 7, t: '周日' },
]

/* 主语与 v618 完全同一批（product_id>0 的勾选行）—— 两个弹窗永远面对同一批商品。 */
const rowOrdRows = computed(() => rowCycRows.value)
const rowOrdBrandText = computed(() => rowCycBrandText.value)
const rowOrdHidden = computed(() => rowOrdRows.value.filter(r => !rowFilterPass(r)).length)
const rowOrdDist = computed(() => {
  const m = new Map()
  rowOrdRows.value.forEach(r => {
    const k = String(r.order_days || '')
    m.set(k, (m.get(k) || 0) + 1)
  })
  return [...m.entries()].map(([rule, n]) => ({ rule, n, label: orderRuleText(rule) }))
})

const ordMonthParsed = computed(() => {
  const nums = []
  let bad = false
  String(ordMonthText.value || '').split(/[^\d]+/).forEach(x => {
    if (!x) return
    const n = Number(x)
    if (!(n >= 1 && n <= 31)) { bad = true; return }
    if (nums.indexOf(n) < 0) nums.push(n)
  })
  nums.sort((a, b) => a - b)
  return { nums, bad }
})

const ordRule = computed(() => {
  const m = ordMode.value
  if (!m) return { ok: false, empty: true, rule: '' }
  if (m === 'd' || m === 'p:odd' || m === 'p:even') return { ok: true, empty: false, rule: m }
  if (m === 'w') {
    const v = (ordWeek.value || []).slice().sort((a, b) => a - b)
    if (!v.length) return { ok: false, empty: true, rule: '' }
    return { ok: true, empty: false, rule: 'w:' + v.join(',') }
  }
  if (m === 'm') {
    const p = ordMonthParsed.value
    if (p.bad || !p.nums.length) return { ok: false, empty: !p.nums.length, rule: '' }
    return { ok: true, empty: false, rule: 'm:' + p.nums.join(',') }
  }
  return { ok: false, empty: true, rule: '' }
})
const ordBad = computed(() => ordRule.value.ok === false && !ordRule.value.empty)
const ordRuleText = computed(() => (ordRule.value.ok ? orderRuleText(ordRule.value.rule) : '—'))
const rowOrdCount = computed(() => {
  const rr = ordRule.value
  if (!rr.ok) return 0
  return rowOrdRows.value.filter(r => String(r.order_days || '') !== rr.rule).length
})
const rowOrdSummary = computed(() => {
  const rr = ordRule.value
  if (rr.empty) return '先选一个下单日规则（每天 / 隔天·单号组 / 隔天·双号组 / 每周几 / 每月几号）'
  if (!rr.ok) return '每月几号请填 1~31（用 、或 , 分隔，如 3、7、11）'
  if (!rowOrdCount.value) return '所选商品已经是这个下单日，无需修改'
  const ow = rowOrdRows.value.filter(r => String(r.order_days || '').trim() && String(r.order_days || '') !== rr.rule).length
  return '将修改 ' + rowOrdCount.value + ' 个商品' + (ow ? '，其中 ' + ow + ' 个原本已设了别的下单日' : '')
})

/* 从品名识别：只为"给出建议 + 一键应用"，不自动改值（改错比不改危险）。
   两个名字都看：先档案名，认不出再看**报单快照名**（20 行的节奏只写在快照名里）。 */
function guessOfRow (r) {
  const g = guessOrderRuleFromName(r && r.name)
  if (g) return g
  const alt = importNameByPid.value[Number(r && r.product_id)]
  if (alt && alt !== (r && r.name)) return guessOrderRuleFromName(alt)
  return null
}
const ordGuesses = computed(() => {
  const out = []
  rowOrdRows.value.forEach(r => {
    const g = guessOfRow(r)
    if (g && g.rule) out.push({ pid: Number(r.product_id), rule: g.rule })
  })
  return out
})
const ordGuessCount = computed(() => ordGuesses.value.length)
const ordGuessGroups = computed(() => {
  const m = new Map()
  ordGuesses.value.forEach(x => {
    if (!m.has(x.rule)) m.set(x.rule, [])
    m.get(x.rule).push(x.pid)
  })
  return [...m.entries()].map(([rule, ids]) => ({ rule, ids }))
})
const ordGuessText = computed(() => {
  if (!rowOrdRows.value.length) return '先在表格里勾选商品'
  if (!ordGuessCount.value) return '所勾商品的名字里没有可识别的节奏，请手动选下面的规则'
  return ordGuessGroups.value.map(g => orderRuleText(g.rule) + ' ' + g.ids.length + ' 个').join(' / ')
})

function openRowOrd () {
  if (!rowOrdRows.value.length || savingEdit.value) return
  batchMenuOpen.value = false
  ordMode.value = ''
  ordWeek.value = []
  ordMonthText.value = ''
  rowOrdOpen.value = true
}
function closeRowOrd () {
  rowOrdOpen.value = false
  rowOrdSaving.value = false
}

/* 应用后**本地同步** `order_days`（不重拉，重拉会丢改单草稿）——
   与 v618 对 arrival_lead_days 的处理同一理由：不同步 = 用户得刷新才看得到，会以为没生效。 */
function syncOrderDays (rule, ids) {
  const want = new Set(ids)
  ;(cross.value.rows || []).forEach(row => {
    if (want.has(Number(row.product_id))) row.order_days = rule
  })
}

async function applyRowOrd () {
  const rr = ordRule.value
  if (!rr.ok || !rowOrdCount.value || rowOrdSaving.value) return
  const pids = rowOrdRows.value.map(r => Number(r.product_id)).filter(n => n > 0)
  if (!pids.length) return
  rowOrdSaving.value = true
  try {
    const res = await api('/api/products/batch-order-days', {
      method: 'POST',
      body: { product_ids: pids, rule: rr.rule },
    })
    syncOrderDays(rr.rule, pids)
    const n = Number(res && res.changed) || 0
    toast(n > 0
      ? '已把 ' + n + ' 个商品的下单日设为「' + orderRuleText(rr.rule) + '」'
      : '所选商品已经是这个下单日，无改动',
      n > 0 ? 'success' : 'warn')
    rowOrdOpen.value = false
  } catch (e) {
    toast(e.message || '设置失败', 'err')
  } finally {
    rowOrdSaving.value = false
  }
}

async function applyOrdGuess () {
  if (!ordGuessCount.value || rowOrdSaving.value) return
  rowOrdSaving.value = true
  let changed = 0
  let failed = 0
  const applied = []
  try {
    for (const g of ordGuessGroups.value) {
      try {
        const res = await api('/api/products/batch-order-days', {
          method: 'POST',
          body: { product_ids: g.ids, rule: g.rule },
        })
        changed += Number(res && res.changed) || 0
        syncOrderDays(g.rule, g.ids)
        applied.push(orderRuleText(g.rule) + ' ' + g.ids.length + ' 个')
      } catch (e) {
        failed++
      }
    }
    const skipped = rowOrdRows.value.length - ordGuessCount.value
    toast('已按品名识别设置 ' + changed + ' 个商品（' + applied.join(' / ') + '）'
      + (skipped ? '；另有 ' + skipped + ' 个品名认不出节奏，未改动' : '')
      + (failed ? '；' + failed + ' 组失败，可重试' : ''),
      failed ? 'warn' : 'success')
    if (!failed) rowOrdOpen.value = false
  } finally {
    rowOrdSaving.value = false
  }
}

/* v1023（2026-12-16）：两项**改接独立接口**，不再借道「保存报单」。
   🔴 改前：`r._listAdd = true` → `saveEdits()` → 后端 `save_matrix` → `_sync_period_product_list`
      按 payload 行集**整期重算**清单 ⇒ 上架 3 个商品要把整张报单表（生产实测 294 行）重提一遍，
      而且必须先进改单态；被校验或 409 拦下时标记还留在行上，语义含糊。
   🔴 改后：只写清单表、完全不碰报单数量；成功后由 `shelfCall` **立即重载**（§3.5 铁律），
      草稿由 `saveDraftNow()` 保住。
   ⚠️ 后端 `save_matrix` 的 `add_to_list` / `list_del` 能力**保留不动**（导入路径仍依赖），
      只是本页不再使用 —— payload 里那两行留着（恒为 false），别顺手删。 */
async function batchAddToList() {
  const list = batchAddCandidates.value
  if (!list.length || savingEdit.value || shelfBusy.value) return
  batchMenuOpen.value = false
  const hint = shelfBlockedHint.value
  if (hint) { toast(hint, 'warn'); return }
  const n = list.length
  const hid = selHiddenCount.value
  const ok = await store.confirm(
    `把选中的 ${n} 个商品上架到本期报单清单？\n\n`
    + (hid > 0 ? `· 其中 ${hid} 个被当前筛选隐藏（勾选在改筛选之前就存在），**同样会上架**。\n` : '')
    + (n >= 20 ? `⚠️ 数量较大（${n} 个）：上架后所有门店的小程序都会列出这些商品，请确认选中的是对的。\n\n` : '')
    + `· 上架后：所有门店在小程序报单页都能搜到并报这些商品。\n`
    + `· 不产生任何报单数量，也不改商品档案。\n`
    + `· 想撤下：再勾选这些行 → 批量操作 → 批量从本期清单撤下（或用工具行的「小程序上架」面板）。\n\n`
    + `点「确定」立即生效，不需要再点保存。`
  )
  if (!ok) return
  const ids = list.map(r => Number(r.product_id) || 0).filter(v => v > 0)
  shelfBusy.value = true
  try {
    const [text, kind] = shelfReceipt('on', await shelfCall('on', ids))
    toast(text, kind)
  } catch (e) {
    toast('操作失败：' + ((e && e.message) || '请稍后重试'), 'warn')
  } finally {
    shelfBusy.value = false
  }
}
async function batchRemoveFromList() {
  const plan = batchDelPlan.value
  const list = plan.ok
  if (!list.length || savingEdit.value || shelfBusy.value) return
  batchMenuOpen.value = false
  const hint = shelfBlockedHint.value
  if (hint) { toast(hint, 'warn'); return }
  const n = list.length
  const hid = selHiddenCount.value
  const ok = await store.confirm(
    `把选中的 ${n} 个商品从本期报单清单撤下？\n\n`
    + (hid > 0 ? `· 其中 ${hid} 个被当前筛选隐藏（勾选在改筛选之前就存在），**同样会撤下**。\n` : '')
    + (n >= 20 ? `⚠️ 数量较大（${n} 个）：撤下后所有门店的小程序都搜不到这些商品。\n\n` : '')
    + `· 撤下后：门店在小程序报单页**搜不到**这些商品（不能报新单）。\n`
    + (plan.blocked > 0 ? `· 另有 ${plan.blocked} 个已选商品本期已有人报单（有数量），**不会被撤下**。\n` : '')
    + `· 不改商品档案，不删任何已报数量。\n`
    + `· 想再加回来：用工具行的「小程序上架」面板，在右栏勾选后点「上架选中的」。\n\n`
    + `点「确定」立即生效，不需要再点保存。`
  )
  if (!ok) return
  const ids = list.map(r => Number(r.product_id) || 0).filter(v => v > 0)
  shelfBusy.value = true
  try {
    const [text, kind] = shelfReceipt('off', await shelfCall('off', ids))
    toast(text, kind)
  } catch (e) {
    toast('操作失败：' + ((e && e.message) || '请稍后重试'), 'warn')
  } finally {
    shelfBusy.value = false
  }
}
// 排序：none / asc / desc（直接重排 rows，提交按 product_id 无关顺序）
const sortMode = ref('none')
/* v202：切回「默认」时要能**真正回到导入模板序**。
   旧实现只处理 asc/desc，`none` 分支什么都不做（`rows` 原样赋回）⇒ 顺序停在
   「按名称排完」的结果上：旋钮显示「默认」、行序却不是默认，且**没有任何办法回去**
   （再点两下轮回到 none 也还是那个顺序）。这正是用户那句「不受其他排序规则影响」的落点 ——
   默认态必须等于模板序。现按 `rowBaseOrder`（行底原始顺序，＝ buildRowBase 的产出顺序）恢复。
   ⚠️ 不在本函数里重置光标/选区：排序只动行序，`selAnchor` 是 (行, 列) 坐标，排序后它指向
      别的行属于既有行为；本轮只修「顺序」，避免把一次排序变成一次隐性的选区跳转。 */
function applySort() {
  snapshot()
  const rows = cross.value.rows
  if (sortMode.value === 'asc') rows.sort((a, b) => (a.name || '').localeCompare((b.name || ''), 'zh'))
  else if (sortMode.value === 'desc') rows.sort((a, b) => (b.name || '').localeCompare((a.name || ''), 'zh'))
  else {
    // 恢复导入模板序：按行底原始顺序的索引重排；不在原始顺序里的行（草稿恢复出来的新增行）
    // 稳定地留在末尾 —— 与 buildRowBase 对「无导入序」那批的处理一致。
    const ix = {}
    ;(rowBaseOrder.value || []).forEach((pid, i) => { ix[pid] = i })
    rows.sort((a, b) => {
      const ai = ix[a.product_id], bi = ix[b.product_id]
      if (ai !== undefined && bi !== undefined) return ai - bi
      if (ai !== undefined) return -1
      if (bi !== undefined) return 1
      return 0
    })
  }
  cross.value.rows = rows
  saveDraftNow()
}
function cycleSort() {
  sortMode.value = sortMode.value === 'none' ? 'asc' : sortMode.value === 'asc' ? 'desc' : 'none'
  applySort()
}

const selAnchor = ref({ r: -1, c: -1 })
const selRange = ref(null)
/* v377：当前生效的选择轴。'cell' = 原有单元格矩形（默认，行为不变）；
   'row' / 'col' = 整行 / 整列。三者互斥，规则见下方「三轴选择」注释块。 */
const selAxis = ref('cell')
/* ===================== v377：行轴 / 列轴（状态 + 派生量 + 右键路由） =====================
   选择引擎本体在下方 onCellDown 一带（三轴共用），本块只放状态与路由判定。 */
const editTblEl = ref(null)

/* 选区统计条的轴感知文案。三个量都只从 selRange 派生 —— 与真正被操作的矩形同源，
   不做第二套计数（否则「说 5 行、清了 12 格」这种错位迟早出现）。 */
const selSpanCount = computed(() => {
  const sr = selRange.value
  if (!sr) return 0
  if (selAxis.value === 'row') return sr.r1 - sr.r0 + 1
  if (selAxis.value === 'col') return sr.c1 - sr.c0 + 1
  return (sr.r1 - sr.r0 + 1) * (sr.c1 - sr.c0 + 1)
})
const selSpanUnit = computed(() => selAxis.value === 'row' ? '行' : (selAxis.value === 'col' ? '列' : '格'))
const selAxisLabel = computed(() => selAxis.value === 'row' ? '行选中' : (selAxis.value === 'col' ? '列选中' : '选区统计'))
/* 批量编辑面板（P4-7）提示。列轴下「应用到选中行」会把整列选中理解成整表 —— 风险远大于收益，
   故 selectedRows() 在列轴下只认当前焦点行，这里把规则明说。 */
const batchHintText = computed(() => selAxis.value === 'col'
  ? '列选中不参与批量应用，请先选中要改的行'
  : '先 Shift+点击 或 拖选多行；也可点行号 / 只读格拖选整行')

/* ---- 右键路由（唯一判定处，见交付文档「右键路由表」）---- */
/* 单元格菜单里「与某一列绑定的动作」是否成立。
   🔴 哨兵列（加单 / 单价这两个 calc 输入格）在 visibleCols / units 里都找不到，
      旧实现会让「插入列 / 删除列 / 此列统计 / 按安全库存补齐」带着越界下标去执行 ——
      splice 落到末尾、units[ui] 直接 undefined。**宁可不出按钮，也不出会做错事的按钮。** */
const ctxColOpsOk = computed(() => {
  const v = ctx.value
  if (v.type === 'master') return !!visibleCols.value[v.c]
  if (v.type === 'qty') return v.ui >= 0 && v.ui < cross.value.units.length
  if (v.type === 'row') return v.c >= 0 && !!visibleCols.value[v.c]
  return false
})
/* 行轴菜单要操作的行号：右键落在行选区内 ⇒ 整个区间；否则只有当前行。 */
const ctxRows = computed(() => {
  const sr = selRange.value
  if (selAxis.value === 'row' && sr && ctx.value.r >= sr.r0 && ctx.value.r <= sr.r1) {
    const a = []
    for (let i = sr.r0; i <= sr.r1; i++) a.push(i)
    return a
  }
  return ctx.value.r >= 0 ? [ctx.value.r] : []
})
/* 行区间里看不见的行数（v377：原先把「筛选挡掉」和「不在当前页」混成一个数会谎报；
   v605 分页机制删除后只剩前者这一类，故不再分栏）。
   区间是**行号连续**的（与矩形选区同一语义，不另立一套），所以被筛掉的行也会被一起操作 ——
   唯一能做的是**把它说出来**，不让用户在看不见的地方丢数据。 */
const ctxRowFiltered = computed(() => {
  if (ctx.value.type !== 'row' || selAxis.value !== 'row') return 0
  let n = 0
  for (const i of ctxRows.value) if (!rowBaseShown(i)) n++
  return n
})

/* 表头菜单的「列轴」块：本次右键的列是否落在列选区内 / 一共选了几列。 */
function hdrCtxColIndex() {
  const n = visibleCols.value.length
  if (hdrCtx.value.type === 'master') return visibleCols.value.findIndex(x => x.key === hdrCtx.value.key)
  if (hdrCtx.value.type === 'qty') return (hdrCtx.value.ui >= 0 && hdrCtx.value.ui < cross.value.units.length) ? n + hdrCtx.value.ui : -1
  return -1
}
const hdrSelCount = computed(() => {
  const sr = selRange.value
  if (!sr || selAxis.value !== 'col') return 1
  return sr.c1 - sr.c0 + 1
})
const hdrColSelOn = computed(() => {
  const sr = selRange.value
  if (!sr || selAxis.value !== 'col') return false
  const c = hdrCtxColIndex()
  return c >= 0 && inColSpan(c)
})
function hdrColCopy() { closeHdrCtx(); copyRegion() }
function hdrColClear() { closeHdrCtx(); clearRange() }
function hdrColSelect() { const c = hdrCtxColIndex(); closeHdrCtx(); selCol(c) }
/* 从**表体**（非表头）弹出列菜单：复用 hdrCtx 整份菜单与它的内联子模式，只换个锚点。
   不另造一个「列菜单」的理由与上面的 ctx* 复用同源：菜单项与内联状态只该有一份。 */
function openHdrCtxAt(e, ci) {
  const n = visibleCols.value.length
  if (ci < n) { const col = visibleCols.value[ci]; if (col) openHdrCtx(e, col.key, 'master') }
  else { const u = cross.value.units[ci - n]; if (u) openHdrCtx(e, u.name, 'qty', ci - n) }
}
/* 行菜单入口。右键落在当前行选区**外** ⇒ 先把选区迁到该行（Excel 心智：右键哪行就管哪行）；
   落在**内** ⇒ 保留多行选区，菜单作用于整段。 */
function openRowCtx(e, ri, ci) {
  hdrCtx.value.show = false
  if (!(selAxis.value === 'row' && selRange.value && inRowSpan(ri))) setAxisRange('row', ri, ri)
  if (ci >= 0) selected.value = { r: ri, c: ci }
  ctx.value = { show: true, x: e.clientX, y: e.clientY, top: e.clientY, r: ri, c: ci, type: 'row', key: '', ui: -1, deletable: false }
  fitCtxMenu()
}
function clone(o) { return JSON.parse(JSON.stringify(o)) }

// Q5：保存成功后不再清空撤销栈（原实现保存后无法 Ctrl+Z 回退）。
// 改为记录「上次保存基线」，并提供「回退到上次保存」入口，避免用户保存后误改无法还原。
const lastSavedSnap = ref(null)

/* v201：把「当前到底存没存」变成**看得见**的状态。
   🔴 起因（用户原话）：「点击保存后整个页面还是在可编辑状态，这样设计对吗」
   当时（v201）的处置是**只补状态可见性、编辑态留着**，因为提示是不对称的：
     · 保存**失败** → 有持久的红色横幅（`save-fail-banner`）
     · 保存**成功** → 只有一条几秒就消失的提示，之后页面与保存前**长得一模一样**
   ⇒ 用户无法确认「到底存没存进去」。补两个值，在编辑工具行常驻显示。
   🔴 v208（2026-09-19 用户拍板）：**编辑态本身也去掉了** —— 保存成功即退出编辑态、
   回到带「改单」按钮的只读态（见 saveEdits 尾部的 exitEditAfterSave()）。
   ⚠️ 但本段这两个状态值**继续保留、不要删** —— 编辑态里反复改单时，「有未保存的改动」
      仍是用户在**离开页面前**唯一能看到的警告（草稿虽在本地，用户并不知道）。 */
const dirtySinceSave = ref(false)   // 自上次保存以来是否改过内容
const lastSavedAt = ref('')         // 上次保存成功的时刻（HH:MM）
// 撤销/重做 + 撤销面板（Q24/Q5/v201/v219）—— 已抽到 src/composables/useUndoRedo.js（唯一实现）。
// 🔴 调用点必须放在 dirtySinceSave 定义**之后**：composable 内部 snapshot/push* 要写它（const 不 hoist，提前引用会 TDZ）。
const { undoStack, redoStack, canUndo, canRedo, snapshot, pushCellSnap, pushBatchSnap, undo, redo, undoPanelOpen, undoShown, undoUpto } = useUndoRedo({ cross, dirtySinceSave, clone, writeCellVal, clampSelection, refreshDirty, visibleCols, toast })
/* 改动登记的两个**唯一漏斗**：一切会改内容的动作都经过 snapshot()（结构变更）或
   pushCellSnap()（单元格提交）。已逐个核对：addRow / addUnit / renameCol / delCol /
   粘贴 / 填充 / 右键删除列 / 快照恢复 / 软删行 …… 全部走这两个，无遗漏。
   ⚠️ 视图偏好（列宽、列显隐、分组、排序）**故意不标** —— 它们不改变要落库的内容。 */
function refreshDirty() {
  /* v201：基线由 `loadEditGrid` 在**加载收尾**处写入（＝服务端内容）；保存成功后由
     saveEdits 用「退出编辑态**之前**的编辑态快照」覆盖（v208 —— 必须在 leaveEdit()
    之前取，否则 clone 到的是只读态对象，字段集不同 ⇒ 基线残缺）。
     ⇒ 一进编辑就有基线可比，撤销回到起点时会自动变干净。
     没有基线时（例如网格加载失败）**保持标记不变** —— 偏保守：可能误报「有改动」，
     但不会漏报；漏报会让用户以为已经存好而直接关掉页面，代价大得多。 */
  if (!lastSavedSnap.value) return
  dirtySinceSave.value = JSON.stringify(cross.value) !== JSON.stringify(lastSavedSnap.value)
}
const saveState = computed(() => {
  if (dirtySinceSave.value) return { cls: 'dirty', text: '有未保存的改动' }
  if (lastSavedAt.value) return { cls: 'saved', text: '已保存 ' + lastSavedAt.value }
  return { cls: 'clean', text: '尚未修改' }
})
async function undoToLastSaved() {
  if (!lastSavedSnap.value) return
  if (!await store.confirm('回退到本次编辑的起点（上次保存时的内容，或刚进入编辑时的内容）？\n\n当前未保存的改动将被丢弃，可用 Ctrl+Z 再撤销回来。')) return
  snapshot()
  cross.value = clone(lastSavedSnap.value)
  clampSelection()
  dirtySinceSave.value = false      // v201：内容已回到基线 ⇒ 状态条回到干净态
  toast('已回退到本次编辑的起点', 'ok')
}
/* v197（P1-2b）：把**矩形选区与拖拽锚点**也一起夹进合法区间。
   改前只夹 selected（单格焦点），漏了 selRange / selAnchor —— 而删列（表头 × / 右键
   「删除此列」）是把客户列从 `cross.units` 里 splice 掉，列总数随之变小，
   此时 selRange.c1 仍指向那个**已经不存在的列号**：
     · inRange() 照旧把越界列当命中 ⇒ 表体画出并不存在的选中底色（`.range-sel`）；
     · 选区求和 / 复制 / 清空按 c0..c1 遍历 ⇒ 读到 undefined，状态栏数字悄悄少算。
   这类问题不报错、不崩溃，只让数字对不上 —— 比崩溃更难发现，所以必须在唯一的夹取入口修。
   ⚠️ 只做**按下标夹取**，不做「删除后整体左移补偿」：后者会让选区语义变成「跳到旁边那一列」，
      用户看到的是「我删了 A 列，怎么选中变成 B 列了」。此处的诉求仅仅是「别读到不存在的列」。 */
function clampSelection() {
  const nr = Math.max(0, cross.value.rows.length - 1)
  const nc = Math.max(0, visibleCols.value.length + unitCount() - 1)
  if (selected.value.r > nr) selected.value.r = nr
  if (selected.value.c > nc) selected.value.c = nc
  if (selected.value.r < 0) selected.value.r = -1
  const sr = selRange.value
  if (sr) {
    const r0 = Math.min(Math.max(sr.r0, 0), nr)
    const r1 = Math.min(Math.max(sr.r1, 0), nr)
    const c0 = Math.min(Math.max(sr.c0, 0), nc)
    const c1 = Math.min(Math.max(sr.c1, 0), nc)
    if (r0 > r1 || c0 > c1) {
      selRange.value = null          // 夹完区间反向 ⇒ 整体作废，界面显示「无选区」而不是留个假选区
    } else if (r0 !== sr.r0 || c0 !== sr.c0 || r1 !== sr.r1 || c1 !== sr.c1) {
      selRange.value = { r0, c0, r1, c1 }   // 只在真的变了才换对象，避免每次空转触发重渲染
    }
  }
  const sa = selAnchor.value
  if (sa && (sa.r > nr || sa.c > nc)) {
    // 锚点是「拖选的起点」，越界后再拖会从不存在的位置开始算 ⇒ 同样夹进合法区
    selAnchor.value = { r: Math.min(sa.r, nr), c: Math.min(sa.c, nc) }
  }
  /* v377：行/列轴的两端是**不变式**（行轴恒满宽、列轴恒满高）。
     删列 / 隐藏列 / 套用列方案都会改变列数：不在这里重铺两端，行选区会「短一截」——
     右端一截不跟着高亮，而清空 / 复制按区间走 ⇒ **数字悄悄少算**（v197 记录过的同一类病）。
     与上面的夹取共用这一个入口，不为同一条规则开第二处实现。
     ⚠️ 只重铺端点，不动 r0/r1（区间本身），也不写回被 watch 的源 ⇒ 无回环。 */
  const _ax = selAxis.value
  const _sr = selRange.value
  if (_ax === 'row' && _sr) selRange.value = { r0: _sr.r0, c0: 0, r1: _sr.r1, c1: nc }
  else if (_ax === 'col' && _sr) selRange.value = { r0: 0, c0: _sr.c0, r1: nr, c1: _sr.c1 }
  else if (_ax !== 'cell' && !_sr) selAxis.value = 'cell'   // 区间已被判定作废 ⇒ 轴一并回中，不留错位态
}
/* v197（P1-2b）：列数一变就夹一次选区。
   上面 delCol / deleteMasterCol 里的显式调用只覆盖「删除列」，而**会改变可见列数的路径不止两条**：
     · 列设置里取消勾选 / 右键「隐藏此列」→ toggleCol（colVis 置 false）
     · 右键「隐藏此列」对可删内置列 → quickHide（直接从 colOrder 移除，等同删除）
     · 套用列方案 → applyScheme（顺序 + 显隐一起换）
   补三处调用能治今天，补一个 watch 能治以后 —— 漏一处就是同一类「数字悄悄少算」的复发。
   只在**列数真的变化**时触发（watch 源是两个长度相加），列重排、改名、改标签都不会空转；
   clampSelection 只写 selected/selRange/selAnchor，不写被 watch 的源，无回环风险。 */
watch(
  () => visibleCols.value.length + unitCount(),
  () => clampSelection()
)
function normRange(r0, c0, r1, c1) {
  return { r0: Math.min(r0, r1), c0: Math.min(c0, c1), r1: Math.max(r0, r1), c1: Math.max(c0, c1) }
}
function inRange(r, c) {
  if (!selRange.value) return false
  const { r0, c0, r1, c1 } = selRange.value
  return r >= r0 && r <= r1 && c >= c0 && c <= c1
}
/* Q24：单元格聚焦只记录「这一格的旧值」（O(1)），change 时若值有变则入增量补丁。
   不再 clone/stringify 整表。 */
let _pendingCell = null
function onFocusCell(r, c, e) {
  selectCell(r, c)
  /* v895：焦点离开加减单格 ⇒ 丢掉那一格的"正在输入原串"缓冲。
     不清的话：用户在某格敲了 "-" 就点走，用方向键再回到同一格会看到那个半截字符串，
     而模型里其实是预填值 —— 屏幕与数据不一致。 */
  if (c !== C_EXTRA_INPUT.value && extraEdit.value.ri >= 0) extraEdit.value = { ri: -1, txt: '' }
  /* v892：此处原来调 `syncQtyCellOptions(r, c)` 给聚焦格挂候选 datalist（P2-1），已下线。 */
  /* v210 缺陷修复（与需求①②同路径，一并改）：_pendingCell 必须**每格一套**。
     🔴 原写法是 `if (!_pendingCell)`，有个完全静默的后果：焦点在**没有改动**的格子之间连续移动时
        （从前靠鼠标逐格点，v210 起方向键跳格会让它变成**常态**），_pendingCell 会一直停在**第一个**格子上；
        之后在别处改一格 ⇒ onCellChange 拿它去比对「那个压根没动过的格子」⇒ 两边相等 ⇒
        **直接 return**：这次改动既不进撤销栈（Ctrl+Z / 回退都还原不了），也不点亮状态条
        （refreshDirty 只在 undo/redo 里被调，`dirtySinceSave` 唯一置真的地方就是 pushCellSnap）
        ⇒ 用户明明改了内容，状态条却说「尚未修改」、紧邻的「回退」还是灰的。
     ⚠️ 同格重复 focus 不重记（保持原 old）：方向键在同一格上按左右 / 再次点击都会回到这里，
        若重记，old 会变成「改了一半的值」，撤销就撤不回去了。 */
  if (!_pendingCell || _pendingCell.r !== r || _pendingCell.c !== c) {
    /* v602：`rawOld` = 字段原始值（未归一），Esc「放弃本格修改」靠它还原；
       `old` 仍走 readCellVal（撤销栈比对用，口径与 pushCellSnap 一致）。 */
    _pendingCell = {
      r, c, old: readCellVal(r, c), rawOld: rawCellVal(r, c),
      // v1038：加减单格的来源标记（Esc 还原用；其它列恒 ''）
      rawExtraSrc: (c === C_EXTRA_INPUT.value && cross.value.rows[r]) ? (cross.value.rows[r].extraSource || '') : '',
    }
  }
  /* v210（需求①）：导航态下「**单击即全选内容**」——
     点一下就能直接打字整体替换，不必三击 / 拖选 / 先删再输。
     ⚠️ 只在导航态全选：输入态（双击 / F2 / 在已选中的格上再按一次）必须放行浏览器的
        「光标落在点击处」，否则「想改一位数字」又变成整格重输 —— Q21 的老病立刻复发。
     ⚠️ try 包住：判断与写法都照抄同文件 focusCell() 里已被生产验证过的那句，
        数字输入框上某些选 API 会抛 InvalidStateError，绝不能让它冒泡中断聚焦。 */
  if (!cellTyping.value && e && e.target && e.target.select) { try { e.target.select() } catch (err) {} }
}
function onCellChange() {
  const p = _pendingCell
  _pendingCell = null
  if (!p) return
  const cur = readCellVal(p.r, p.c)
  if (String(cur) === String(p.old)) return
  pushCellSnap(p.r, p.c, p.old, cur)
}
// 区域复制（TSV，可直接粘 Excel/厂家系统）
function copyRegion() {
  let r0, c0, r1, c1
  if (selRange.value) { r0 = selRange.value.r0; c0 = selRange.value.c0; r1 = selRange.value.r1; c1 = selRange.value.c1 }
  else {
    const { r, c } = selected.value
    if (r < 0) { toast('请先选中单元格', 'warn'); return }
    r0 = r1 = r; c0 = c1 = c
  }
  const lines = []
  for (let i = r0; i <= r1; i++) {
    const row = []
    for (let j = c0; j <= c1; j++) row.push(String(readCellVal(i, j)))
    lines.push(row.join('\t'))
  }
  _copyText(lines.join('\n'), `选区 ${r1 - r0 + 1}×${c1 - c0 + 1}`, `已复制选区 ${r1 - r0 + 1}×${c1 - c0 + 1} 个单元格`,
    () => setCopyMark(r0, c0, r1, c1))
}
/* ===================================================================
   v377：单元格 / 整行 / 整列 **三轴选择**（互斥，共用同一套选区数据）
   -------------------------------------------------------------------
   **互斥**：任一时刻只有一个轴生效（`selAxis`）。「同时选行又选列」没有无歧义的语义 ——
   矩形求和在叉积与并集之间说不清、清空也说不清是取交还是取并。所以后起的动作**直接替换**
   前一个轴，与 Excel「点行号选行、点列头选列、两者互相顶替」的心智一致。
   **联动**：三轴共用 `selRange / selected / selAnchor`，且行轴恒为满宽区间
   （c0=0..maxC）、列轴恒为满高区间（r0=0..maxR）⇒ 复制、清空、批量填入、导出、
   选区统计、CSV / Markdown 这些下游**一行都不用改**就同时支持行 / 列粒度。
   该不变式只有两个维护点：`setAxisRange()` 与 `clampSelection()`。
   =================================================================== */
const SEQ_CI = -1                  // 哨兵：没有统一列号的格（行号格 / 只读计算列）
let _dragAxis = 'cell'             // 本次拖拽锁定的轴 —— 中途经过别的格也**不换轴**

function gridMaxR() { return cross.value.rows.length - 1 }
function gridMaxC() { return visibleCols.value.length + unitCount() - 1 }
/* 「输入格」的**唯一判据 = 列元数据**，不看 DOM 目标。
   🔴 不能用 `e.target.tagName === 'INPUT'` 判：可编辑格的**内边距**点下去 target 是 td，
      按 DOM 判会把「点在自己要编辑的那一格边缘」误判成「点了非输入区 ⇒ 选整行」。
   ⚠️ 两个 calc 输入列（加单 / 单价）用的是哨兵列号，必须显式认下，否则它们会被归到
      「非输入区」——左键选不中、右键也跟着走错菜单。 */
function isInputColIdx(ci) {
  if (ci < 0) return false
  const n = visibleCols.value.length
  if (ci < n) {
    /* 🔴 v861：判据必须与真正的写入口 `writeCellVal` **同源** —— 那边认的是
       「`edit !== 'ro'` 就能写」（见 writeCellVal 第一道闸门），不是一份手写白名单。
       这里原先写死 `edit === 'text' || 'num'`，于是两类列必然漏掉：
         · `name`（商品名称）**根本没有 edit 字段**（列定义见 defaultColOrder）⇒ 永远判 false；
         · `days`（到货周期）/ `rule`（下单日）是 v860 才放开的**新类型** ⇒ 白名单没跟着长。
       后果一致且很难自证：这些格**能打字、能 Ctrl+V 粘**，但右键被路由到「行菜单」
       ⇒ 菜单里没有「粘贴」，用户只能猜「是不是这列不让粘」。
       一份判据只能有一个定义处，别再往这里补枚举。 */
    const col = visibleCols.value[ci]
    return !!col && col.edit !== 'ro'
  }
  if (ci < n + unitCount()) return true
  return ci === C_EXTRA_INPUT.value || ci === C_PRICE_INPUT.value
}
/* 「计算列里的两个输入格」的唯一读写口径。
   🔴 改前它们对 readCellVal / writeCellVal 是越界值（返 '' / false）⇒ 复制、清空、粘贴、
      向下填充在这一列上**静默无效**；右键「清空此单元格」还会因 `cross.units[ui]` 是
      undefined 而抛 TypeError（右键即崩）。这四类都是「看起来做了、其实没做」。 */
function calcInputKey(c) {
  if (c === C_EXTRA_INPUT.value) return 'extraQty'
  if (c === C_PRICE_INPUT.value) return 'casePrice'
  return ''
}
const CALC_INPUT_LABEL = { extraQty: '加减单(小单位)', casePrice: '单价(进价/箱)' }

function clearSel() { selRange.value = null; selAxis.value = 'cell' }
/* 行轴 / 列轴的**唯一写入口**。a0 = 锚点（拖选起点），a1 = 当前指针端（可为反向）。 */
function setAxisRange(axis, a0, a1) {
  const maxR = gridMaxR(), maxC = gridMaxC()
  if (maxR < 0 || maxC < 0) { clearSel(); return }
  const hi0 = axis === 'row' ? maxR : maxC
  const cl = v => Math.min(hi0, Math.max(0, v))
  const e0 = cl(a0), e1 = cl(a1)
  const lo = Math.min(e0, e1), hi = Math.max(e0, e1)
  selAxis.value = axis
  if (axis === 'row') {
    selRange.value = { r0: lo, c0: 0, r1: hi, c1: maxC }
    selected.value = { r: e1, c: Math.max(0, selected.value.c) }
    selAnchor.value = { r: e0, c: Math.max(0, selected.value.c) }
  } else {
    selRange.value = { r0: 0, c0: lo, r1: maxR, c1: hi }
    selected.value = { r: Math.max(0, selected.value.r), c: e1 }
    selAnchor.value = { r: Math.max(0, selected.value.r), c: e0 }
  }
}
function inRowSpan(ri) { return selAxis.value === 'row' && inRange(ri, 0) }
function inColSpan(ci) { return selAxis.value === 'col' && inRange(0, ci) }
/* ---- v378：把「选中跨度」与「定位指示」拆成两条互不重叠的通道 ----
   ① **选中跨度** spanHas()：有矩形用矩形、没有（单击）用活动格 —— 它回答的是
      「哪些格 / 行 / 列**真的被选中了**」，是**唯一**允许在数据区上色的依据。
      ⚠️ `selected.r < 0` 这个守卫不能丢：Esc 之后 selRange 已为 null 而 selected 可能仍有值
         （clearSel 只清 selRange 与轴，不清 selected），少了它冷启动就会点亮一整行/一整列。
   ② **定位指示** isCurColHd() / isCurRowHd()：**只画在表头 / 行号格**，且**只在单元格轴**。
      它表达的是「我在这一行/这一列」，**不是选中** —— 因此强度必须低于选中态，
      且**永不进入数据区**。
   🔴 旧实现把这两个语义混成了一个类（`sel-col`）+ 一个令牌（`--p-bg`）+ 一条整行底
      （`tr.sel-row > td`）⇒ 「随便点一格，整列整行看上去都被选中了」。
      本次改造要修的正是这件事：数据区的底色只能来自真选区。 */
function spanHas(axis, i) {
  const sr = selRange.value
  if (sr) return axis === 'c' ? (i >= sr.c0 && i <= sr.c1) : (i >= sr.r0 && i <= sr.r1)
  if (selected.value.r < 0) return false
  return axis === 'c' ? selected.value.c === i : selected.value.r === i
}
function isCurColHd(ci) { return selAxis.value === 'cell' && ci >= 0 && spanHas('c', ci) }
function isCurRowHd(ri) { return selAxis.value === 'cell' && ri >= 0 && spanHas('r', ri) }
function selCol(ci) { if (ci >= 0 && ci <= gridMaxC()) setAxisRange('col', ci, ci) }
function selRow(ri) { if (ri >= 0 && ri <= gridMaxR()) setAxisRange('row', ri, ri) }
function selAllRows() { if (gridMaxR() >= 0) setAxisRange('row', 0, gridMaxR()) }
function ctxCancelRowSel() { closeCtx(); clearSel() }

/* 进入行 / 列轴之前**提交待写改动**。
   🔴 为什么必须显式做：行/列轴的 mousedown 会 preventDefault（禁止浏览器默认的焦点转移），
      于是原先聚焦的输入框**不会失焦** ⇒ 它的 `change` 永不触发 ⇒ `onCellChange` 不执行 ⇒
      刚改的那一格既不进撤销栈、也不点亮「未保存」。用户眼里「我明明改了」，
      系统眼里「什么都没发生」—— 与 v210 记录过的静默丢改动同一类。 */
function commitPendingEdit() {
  const ae = document.activeElement
  if (ae && ae.tagName === 'INPUT' && ae.blur) { try { ae.blur() } catch (e) {} }
  cellTyping.value = false
}
/* 行/列轴选中后把键盘焦点交还给网格本体（表格上加了 tabindex="-1"）。
   少了这一步：blur 之后焦点落在 body ⇒ `@keydown` 收不到事件 ⇒ Delete / 方向键全失效，
   而「选中整行再按 Delete」正是行轴最主要的使用姿势。 */
function focusGrid() {
  const el = editTblEl.value
  if (!el || !el.focus) return
  try { el.focus({ preventScroll: true }) } catch (e) { try { el.focus() } catch (e2) {} }
}

// 鼠标拖拽选区：mousedown 起锚、mouseover 扩展、mouseup 收尾（区分输入框编辑态）
const dragging = ref(false)
let _dragMoved = false
let _dragEditing = false
function onCellDown(ri, ci, e) {
  if (e.button === 2) return          // 右键：不重置选区，交给 openCtx（区域内保留选区、区域外重置单格）
  const t = e.target
  /* v210：本格这次按下是「选中」还是「进入输入态」。
     判据 = **按下这一刻，该输入框是否已经是 document.activeElement**：
       · 是 ⇒ 在**已选中的同一格**上再按一次（含双击的第二下）⇒ 输入态，
              放行浏览器把光标落在点击处（这就是「想改一位数字」的入口，见需求②的两态注释）
       · 否 ⇒ 新格/未聚焦 ⇒ 导航态：随之触发的 @focus 会全选内容（需求①）
     🔴 判据**不能用 `selected` 比对**代替：键盘跳格后 selected 已指向该格，但焦点未必还在输入框
        （例如拖框选之后焦点在 body）—— 那时单击必须仍是「全选」，不能变成「输入态」。
        只有「焦点此刻真在这个输入框里」才够资格叫「第二次点击」。 */
  const wasFocus = !!(t && t.tagName === 'INPUT' && document.activeElement === t)
  cellTyping.value = wasFocus
  /* v377：输入格 ⇒ 仍走单元格轴（行为逐字不变）；非输入格 ⇒ 行轴。
     ⚠️ 顺序固定：先 commitPendingEdit，后 preventDefault（理由见该函数注释）。 */
  if (isInputColIdx(ci)) { _beginCellDrag(ri, ci, e, wasFocus); return }
  commitPendingEdit()
  dragging.value = true
  _dragMoved = false
  _dragEditing = false
  _dragAxis = 'row'
  if (e.preventDefault) e.preventDefault()
  const a0 = (e.shiftKey && selAxis.value === 'row' && selAnchor.value.r >= 0) ? selAnchor.value.r : ri
  setAxisRange('row', a0, ri)
  if (ci >= 0) selected.value = { r: ri, c: ci }
  focusGrid()
}
/* 单元格轴的起拖 —— 原 onCellDown 主体的搬迁，行为逐字不变（只多了 `_dragAxis` / `selAxis` 两处复位）。 */
function _beginCellDrag(ri, ci, e, wasFocus) {
  dragging.value = true
  _dragMoved = false
  _dragEditing = !!(e.target && e.target.tagName === 'INPUT')
  if (!_dragEditing && e.preventDefault) e.preventDefault()
  _dragAxis = 'cell'
  selAxis.value = 'cell'
  /* v379：Shift+点击 的「扩选」与键盘扩选**共用唯一实现**（这里原来手抄了一份同样的逻辑）。
     两条分支都不动 `selected` —— Shift 扩选时活动格留在锚点（与拖选、与 Excel 同口径）。 */
  if (e.shiftKey && selected.value.r >= 0) extendSelTo(ri, ci)
  else selectCell(ri, ci)
}
/* 行号格 / 只读计算列（没有统一列号的格）→ 行轴。
   这些格里的按钮与图标角标要**放行**，不抢它们的点击（角标自己还 stop 了 mousedown）。 */
function onRowDown(ri, e) {
  if (e.button === 2) return
  const t = e.target
  if (t && t.closest && t.closest('button,a,input,select,textarea,[contenteditable]')) return
  onCellDown(ri, SEQ_CI, e)
}
function onCellOver(ri, ci) {
  if (!dragging.value) return
  /* v377：行轴拖动**只动行**。轴在 mousedown 那一刻就锁定 —— 中途越过输入格、或左右横扫，
     都不会把行选区「变形成」矩形选区（那是最容易让人觉得「表格乱选」的失败模式）。 */
  if (_dragAxis === 'row') { _dragMoved = true; setAxisRange('row', selAnchor.value.r, ri); return }
  /* v377：行号格 / 只读计算列没有统一列号（传进来的是 `SEQ_CI = -1`）。单元格轴拖动
     横扫过它们时，-1 会被写进 `selected.c` 和选区左端 ⇒ 「当前列」变成一个不存在的列，
     随后方向键 / 填充 / 右键「此列统计」全都指向空格（不报错、就是不对）。
     这些格在单元格轴里只该贡献**行**：列沿用锚点列。 */
  if (ci < 0) ci = Math.max(0, selAnchor.value.c)
  if (ri === selAnchor.value.r && ci === selAnchor.value.c) return
  if (!_dragMoved && _dragEditing && document.activeElement && document.activeElement.blur) {
    try { document.activeElement.blur() } catch (e) {}
    /* v210：拖框选会把输入框 blur 掉（焦点回到 body），此时必须**显式回到导航态**。
       虽然 onGridKey 的判据带了 `&& editing` 已能自愈，但留着 true 就是一颗定时炸弹：
       下一个读 cellTyping 而不读“焦点在不在输入框”的地方就会踩雷（onFocusCell 正是这么读的）。
       拖框选后紧接着单击某格 → onCellDown 会重算，所以这里只是把中间态收干净。 */
    cellTyping.value = false
  }
  _dragMoved = true
  selRange.value = normRange(selAnchor.value.r, selAnchor.value.c, ri, ci)
  selected.value = { r: ri, c: ci }
}
function onCellUp() {
  if (!dragging.value) return
  dragging.value = false
  /* v377：行/列轴的「单击」在 mousedown 那一刻就已完成选中 —— 收尾不许再走 selectCell，
     否则 selectCell 会把轴复位成单元格轴（= 整行刚选中就散架）。 */
  if (_dragAxis !== 'cell') return
  if (!_dragMoved && !_dragEditing) { selectCell(selAnchor.value.r, selAnchor.value.c, false); return }
  /* v597（关键修复）：**拖框选之后必须把焦点还给表格**。
     `onCellOver` 为了结束"正在输入"会主动 `blur()` 输入框（见那里的注释），
     焦点于是落到 `<body>`；而所有快捷键（Ctrl+D / Ctrl+R / Ctrl+C / Delete / 方向键）
     都挂在 `<table @keydown>` 上 ⇒ **鼠标框选完，键盘就整体失灵**（不报错、就是没反应）。
     Excel 心智恰恰相反：框完一片立刻按键才是主路径（例如框选后 Ctrl+R 向右填充）。
     ⚠️ 只 `_dragMoved` 时补：单击路径走 selectCell → focusCell，焦点已经在输入框里，
        在这里再抢一次会把"单击即可改一位数字"的落点弄丢。 */
  if (_dragMoved) focusGrid()
}
/* 表头（列轴）：单击选整列，横向拖动连选多列。
   ⚠️ 列宽拖拽手柄已 `@mousedown.stop.prevent` ⇒ 根本走不到这里，不冲突。
   ⚠️ Shift+单击用**当前焦点列**做锚点（跨轴转换时锚点取 selected.c 才有意义）。 */
function onHeadDown(ci, e) {
  if (e.button === 2) return
  /* v948（全站扫描发现的同类缺陷）：表头里的**输入框**自己就是编辑控件，不许被"选整列"抢走焦点。
     原实现无条件 `preventDefault()` + `focusGrid()` ⇒ 客户列改名框（v876 之后客户列表头只剩它
     和改宽手柄）**点不动**：mousedown 的默认动作被吃掉、焦点被拽到网格，看起来能点、实际打不进字。
     判据用 tagName，不用 class —— 手柄 `.col-resizer` 自己 stop 了事件，不会走到这里。 */
  if (e.target && e.target.tagName === 'INPUT') return
  if (!editMode.value) return
  commitPendingEdit()
  dragging.value = true
  _dragMoved = false
  _dragEditing = false
  _dragAxis = 'col'
  if (e.preventDefault) e.preventDefault()
  const base = (e.shiftKey && selected.value.c >= 0 && selected.value.c <= gridMaxC()) ? selected.value.c : ci
  setAxisRange('col', base, ci)
  focusGrid()
}
function onHeadOver(ci) {
  if (!dragging.value || _dragAxis !== 'col') return
  _dragMoved = true
  setAxisRange('col', selAnchor.value.c, ci)
}
// Ctrl/Cmd+A 全选当前表体
function selectAll() {
  const maxR = cross.value.rows.length - 1
  const maxC = visibleCols.value.length + unitCount() - 1
  if (maxR < 0 || maxC < 0) return
  selAnchor.value = { r: 0, c: 0 }
  selected.value = { r: maxR, c: maxC }
  selAxis.value = 'cell'          // v377：全选编辑区 = 单元格轴的满表矩形
  selRange.value = normRange(0, 0, maxR, maxC)
}
/* 剥掉「剪贴板末尾行结束符」产生的恰好一个伪影空行（2026-12-15 修复：
   从 Excel 复制粘贴总多一行）。根因：Excel/WPS 复制区域时，每一行（含最后一行）
   都以 \r\n 结尾，`split('\n')` 后末尾必然多出一个 ''，它不是数据行。
   🔴 只剥末尾「一个」，绝不 while 循环 —— v785 当年为修「99 行只进 76 行」把
      尾部空白数据行一并剥掉，故反转成完全不剥；两个极端都不对。真有空白末行时
      文本是 …\n\n，剥掉一个后仍留一个 '' 占位 ⇒ 真实空白行照旧参与覆盖。
   判据：末项恰为空串（说明原文以换行符结尾）才剥；无结尾换行的纯文本不剥。 */
function stripClipboardTrailingNewline(lines) {
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}
// 解析 Excel 剪贴板文本：\r\n/\r → \n，按 \n 分行、\t 分列，去行尾结束符伪影行
function parseTSV(text) {
  const norm = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = stripClipboardTrailingNewline(norm.split('\n'))
  /* v785：**严格保留源数据全部 N 行**（含空白行、含尾部空白行），一行不删 ——
     指「真实数据行」一行不删；仅剥掉上面那个行结束符伪影空串。
     v379~v783 这里的 `while (尾部 trim 空) pop()` 会整段剥掉尾部空白数据行 ——
     Excel 复制 A1:A99 且末行为空时，剪贴板文本正是以 '\n\n' 结尾，剥一个伪影后
     仍留一个 '' 代表**真实的第 99 行空白**；循环剥才会少一行、目标位置旧值残留。
     🔴 空白行必须占位并参与覆盖（清空对应格），绝不能在这里过滤。
     ⚠️ 整段空白剪贴板也不在这里拦：v785 起「全空白粘贴」= 逐格覆盖清空，
        pasteRegion 的 toast 会明确报出清空格数（不静默），且要保住 v783 的
        「复制单个空白格 → 清空选区」能力。 */
  return lines.map(l => l.split('\t').map(s => s.trim()))
}
// v605：原 `gotoRowPage(ri)`（Q7 配套，翻到目标行所在页）随分页机制一并删除；
// 它是纯空操作（只有 pagingOn 时才做事），调用点已全部清掉。
// 把某一行滚动到可视区（新增行/错误跳转后定位）
function scrollRowIntoView(ri) {
  nextTick(() => {
    const el = document.querySelector(`td[data-r="${ri}"]`)
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'nearest' })
  })
}
/* ==================== v598（C2）：跳转框（Ctrl+G） ====================
   诉求：428 行的表、三十来列客户，靠滚轮和拖滚动条找一格效率极低。
   设计上刻意**不占工具栏**（本项目纪律：不在主工具行加按钮），
   走 Excel 的「定位」心智：`Ctrl+G` 唤出一个输入框，回车直达。
   三种输入（全部大小写/前后空格不敏感）：
     · 纯数字          → 第 N 行（序号列显示的就是 N，与用户看到的一致）
     · 商品名/条码/编码 → 行
     · 客户名          → 列
     都命中 ⇒ 直接跳到「那一行 × 那一列」的交叉格（这是最常要的：给某客户的某个商品改数）。
   ⚠️ 行被**筛选/「只看有数」隐藏**时必须明确拒绝并说明原因，不能"跳了但看不见" ——
      那会被理解成「跳转坏了」。（v605 起不再有分页，不需要"自动翻到目标页"这一步。） */
const jumpOpen = ref(false)
const jumpText = ref('')
const jumpInputEl = ref(null)
function openJump() {
  if (!editMode.value) return
  jumpOpen.value = true
  jumpText.value = ''
  /* v-focus 指令只在 mounted 跑一次，而这里是条件渲染（v-if）后新出现的节点 ⇒ 必须手动聚焦。 */
  nextTick(() => { try { if (jumpInputEl.value) jumpInputEl.value.focus() } catch (e) {} })
}
function closeJump() {
  jumpOpen.value = false
  if (selected.value.r >= 0) focusCell(selected.value.r, selected.value.c)
}
function jumpToCell(r, c) {
  const maxR = cross.value.rows.length - 1
  const maxC = visibleCols.value.length + unitCount() - 1
  if (maxR < 0 || maxC < 0) return
  r = Math.max(0, Math.min(maxR, r))
  c = Math.max(0, Math.min(maxC, c))
  if (!rowBaseShown(r)) { toast('目标行已被筛选隐藏 —— 请先清除筛选（搜索框 / 品牌筛选 / 只看有数）再跳转', 'warn'); return }
  /* 翻页/筛选切换后行才真正可见 ⇒ 选中与滚动都放到下一帧。 */
  nextTick(() => {
    selectCell(r, c)
    focusCell(r, c)
    const el = editTblEl.value && editTblEl.value.querySelector(`td[data-r="${r}"][data-c="${c}"]`)
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'nearest' })
    jumpOpen.value = false
  })
}
function doJump() {
  const t = String(jumpText.value || '').trim()
  if (!t) return
  const maxR = cross.value.rows.length - 1
  /* ① 纯数字 = 行号（Excel 名称框同款）。优先于文本匹配 —— 客户名/商品名里带数字的情况远多于
     「用户想按名字找一行叫 12 的商品」，且这样行为可预测。 */
  if (/^\d+$/.test(t)) {
    const ri = parseInt(t, 10) - 1
    if (ri < 0 || ri > maxR) { toast(`没有第 ${t} 行（当前共 ${maxR + 1} 行）`, 'warn'); return }
    jumpToCell(ri, selected.value.c >= 0 ? selected.value.c : 0)
    return
  }
  const low = t.toLowerCase()
  const ui = cross.value.units.findIndex(u => String(u.name || '').toLowerCase().includes(low))
  const rows = cross.value.rows
  let ri = -1, hits = 0
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {}
    if ([r.name, r.barcode, r.product_code].some(v => String(v == null ? '' : v).toLowerCase().includes(low))) {
      hits++
      if (ri < 0) ri = i
    }
  }
  if (ri < 0 && ui < 0) { toast(`没找到「${t}」—— 可输行号、商品名 / 条码，或客户名`, 'warn'); return }
  if (ri >= 0 && ui >= 0) {
    jumpToCell(ri, visibleCols.value.length + ui)
    toast(`已定位：第 ${ri + 1} 行 · ${cross.value.units[ui].name}`, 'ok')
    return
  }
  if (ri >= 0) {
    jumpToCell(ri, selected.value.c >= 0 ? selected.value.c : 0)
    toast(hits > 1 ? `命中 ${hits} 行，已跳到第一条（第 ${ri + 1} 行）` : `已定位到第 ${ri + 1} 行`, 'ok')
    return
  }
  jumpToCell(selected.value.r >= 0 ? selected.value.r : 0, visibleCols.value.length + ui)
  toast(`已定位到客户列「${cross.value.units[ui].name}」`, 'ok')
}
  /* v783（P0·C-2 反转 v379）：粘贴时「源格为空是否覆盖」的**唯一判据** ——
   区块粘贴（pasteRegion）与交叉表粘贴（tryPasteCross）共用 `pasteCellEmpty`，不再两处各写一套。
   🔴 v379 当年：空格一律**不覆盖**（防静默清零）。但本表里「空白」语义就是「这一期不报」，
      改单时你从 Excel 把某商品清空/改成空白，本意就是「这期清零」——结果它不给你清、还静默
      留着旧值，用户以为粘上了实际没变（漏订货 / 错订货）。这是 2026-11-06 报障的真实痛点。
   ✅ 现改为**空白也覆盖**：源表空白 → qty 列置 0、文本/计算列置空，与 Excel 习惯一致。
   ⚠️ v379 当年真正怕的是「**静默**清零」（全程不报错）—— 现改为在提示里明确报出「清空了几格」，
      报出来就不再是事故。唯一保留的安全网是「尾行整行空白不白白带出空商品行」（见 pasteRegion）。
   🔴 注：曾经设计过「Alt/Option 覆盖空值」出口，已确认 `ClipboardEvent.altKey` 在真实 paste 事件
      上恒为 undefined（假旋钮），故不依赖修饰键，改用「默认即覆盖 + 明确上报」。 */
  function pasteCellEmpty(v) { return v === '' || v === null || v === undefined }

// 区块单元格粘贴：从选中格（或选区左上角）起逐格写入，行超界自动补空商品行、列超界截断
/* v784（粘贴可见性修复）：粘贴是「把一批报单数据灌进表」的操作。
   🔴 若此刻品牌筛选（brandSel）生效，被筛掉的粘贴行会"看不见"，用户误以为没粘进去 ——
      但数据其实已落库（save 走 `liveRows`/`usable`，两条都不过滤品牌）。非技术用户尤其容易踩：
      brandSel 会写进 localStorage 并**跨会话自动恢复**（v243b），常常"看不见但筛选已开"。
   这里在粘贴写入后，若受影响行里有被品牌筛选隐藏的，直接取消品牌筛选，保证"粘贴即所见、所见即所存"。
   ⚠️ 只在"确实会藏"时才动，避免无辜清掉用户有意设的筛选（例如他只想看某一品牌、又顺手粘了几行）。 */
function relaxBrandFilterForPaste(touchedRows) {
  if (!brandSel.value.length || !touchedRows || !touchedRows.length) return false
  const hides = touchedRows.some(r => {
    const rw = cross.value.rows[r]
    return rw && !brandSelSet.value.has(rowBrand(rw))
  })
  if (!hides) return false
  brandSel.value = []
  return true
}

/* v863：粘「条码」带「名称」、粘「名称」带「条码」，并顺手把档案里的规格/单位/价格补到空格上。
   🔴 用户诉求（2026-11-13）原话：「我如果先粘条码，如果商品档案里已有该商品，是否能把商品名称
      先带出，反过来如果先粘商品，如果商品名称一致能否把对应条码带出，再粘商品名称或条码时
      商品档案里有的商品不重复建档，商品档案里没有的商品自动建档。」
      ⇒ 前半句（互带）在这里做；后半句（不重复建档 / 自动建档）由保存环节的「认回档案」保证
        （见 saveEdits 里 v612 那一段 + 后端 bulk_upsert 按 barcode→name 命中就不新建）。
        本函数只**补空**，绝不覆盖用户刚粘的值 —— 单一职责，避免"粘贴改了我没输的东西"。
   ⚠️ 一律只补**空**字段（`_autoBlank`），且跳过用户明确粘空的格（`clears`）。
      规则与保存环节的 `_blank` 同口径：`unit === '件'` 视同没填（blankRow 的默认值）。
   ⚠️ 已绑定档案号的行（product_id>0）整行跳过：那是从档案铺下来/已认回的行，
      多补一个字都可能让"脏行判定"误判，进而多写一次档案。 */
function _autoBlank(rw, k) {
  const v = rw[k]
  if (k === 'unit') return !v || v === '件'
  if (typeof v === 'number') return !v
  return !_s(v)
}
function autoFillFromArchive(writes, clears) {
  const st = { hit: 0, miss: 0, norm: 0, nameOut: 0, codeOut: 0, codeFixed: 0, noCode: 0, missNames: [] }
  if (!writes || !writes.length) return st
  const nameOf = new Map()    // r → 粘进「商品名称」的原值
  const codeOf = new Map()    // r → { v, colKey } 粘进「条码 / 厂家编码」的原值
  for (const w of writes) {
    const col = visibleCols.value[w.c]
    if (!col) continue
    if (col.key === 'name') nameOf.set(w.r, w.v)
    else if (col.key === 'barcode' || col.key === 'product_code') codeOf.set(w.r, { v: w.v, colKey: col.key })
  }
  if (!nameOf.size && !codeOf.size) return st
  const cleared = new Set()
  for (const k of (clears || [])) {
    const col = visibleCols.value[k.c]
    if (col) cleared.add(k.r + '\u0000' + col.key)
  }
  const rowsAll = new Set([...nameOf.keys(), ...codeOf.keys()])
  for (const r of rowsAll) {
    const rw = cross.value.rows[r]
    if (!rw || Number(rw.product_id)) continue
    const codeHit = codeOf.get(r)
    const nameV = nameOf.get(r)
    /* 认档案：先按编码（用户最常粘的就是码），认不到再按名称。 */
    let res = codeHit ? resolveArchiveByCode(codeHit.v) : null
    if (!res && nameV !== undefined) res = resolveArchiveByName(nameV)
    if (!res) {
      st.miss++
      const lab = _s(nameV !== undefined ? nameV : (codeHit && codeHit.v))
      if (lab) st.missNames.push(lab)
      continue
    }
    st.hit++
    /* v864：`name-norm`（去括号/空格同名）、`name-prefix`（档案名是源表名的截断）、
       `name-strip-code`（名称前粘着厂家编码）都是**推断**认到的 —— 都算 norm，
       提示里统一说「按名称近似认到，请核对」。宁可多说一句，也不要让用户以为 100% 精确。 */
    if (res.how === 'name-norm' || res.how === 'name-prefix'
      || res.how === 'name-skel' || res.how === 'name-strip-code') st.norm++
    const rec = res.rec
    /* ① 名称：只有「这次没粘名称」时才带出（粘了就以用户为准） */
    if (nameV === undefined && !_s(rw.name) && rec.name && !cleared.has(r + '\u0000name')) {
      rw.name = rec.name; st.nameOut++
    }
    /* ② 条码：粘的是**厂家编码**却落在「条码」列时，把它挪回「厂家编码」列、
       并把档案里的**真条码**填进条码列 —— 否则这一列从此存着厂编码，
       扫码/发货按条码查全都查不到（生产库里 barcode 是 13 位 EAN，product_code 才是 8 位厂编码）。 */
    if (codeHit && codeHit.colKey === 'barcode' && res.how === 'code') {
      if (_autoBlank(rw, 'product_code') && !cleared.has(r + '\u0000product_code')) rw.product_code = _s(codeHit.v)
      /* v867：换进来的条码必须与**本行单位**同档（组→组码、件→件码）。写死 `rec.barcode`
         会让「单位=组」的行被塞进杯码，导出又要再洗一次（且用户看到的是错的）。 */
      const _bcU = barcodeForUnit(rec, rw.unit || rec.order_unit || rec.unit)
      if (_bcU && !cleared.has(r + '\u0000barcode')) { rw.barcode = _bcU; st.codeFixed++ }
      else { st.noCode++ }
    } else {
      if (codeHit && codeHit.colKey === 'product_code' && !_s(rw.product_code)) rw.product_code = _s(codeHit.v)
      if (codeHit === undefined) {
        const _bcU2 = barcodeForUnit(rec, rw.unit || rec.order_unit || rec.unit)
        if (!_bcU2) st.noCode++
        else if (!_s(rw.barcode) && !cleared.has(r + '\u0000barcode')) { rw.barcode = _bcU2; st.codeOut++ }
      }
    }
    /* ③ 描述 / 价格：只补空，不覆盖（手填过的值一律保留） */
    const _fill = [['spec', rec.spec], ['unit', rec.unit], ['brand', rec.brand], ['yonghui_code', rec.yonghui_code],
      ['sale_price', rec.sale_price], ['purchase_price', rec.purchase_price],
      ['factory_price', rec.factory_price], ['dist_price', rec.dist_price],
      ['safety_stock', rec.safety_stock], ['expiry_days', rec.expiry_days]]
    for (const [k, val] of _fill) {
      if (val === '' || val === 0 || val == null) continue
      if (!_autoBlank(rw, k)) continue
      if (cleared.has(r + '\u0000' + k)) continue
      rw[k] = val
    }
  }
  return st
}
function pasteRegion(text) {
  /* v785：parseTSV 保留全部行（含空白行）后，整段空白粘贴 = 逐格覆盖清空，
     这正是「空白也覆盖」语义，且 toast 会明确报数，不静默；故此处**不拦空**，
     以保住 v783 的「复制单个空白格 → 清空选区」能力。 */
  const block = parseTSV(text)
  if (!block.length) return
  /* v785：列数取「全块最大列数」而非首行列数 —— 空白行常被 Excel 压成 ''（长度 1），
     若按首行取列数，后续多列的数据行只写第一列 ⇒ 静默丢列。缺失的格按空白占位覆盖清空。 */
  const rows = block.length
  let cols = block.reduce((m, r) => Math.max(m, r.length), 0)   // reduce 而非展开，超长粘贴不爆栈
  if (!cols) return
  /* v862（用户 2026-11-13）：**剥掉「整列全空白」的尾列**。
     症状：只复制了 Excel 的「简称」一列，粘进来却是 2 列 —— 一列有值、一列空白。
     根因：不少复制源（WPS 智能表格 / 网页里的表格预览 / 选中了「值列 + 紧邻空列」）会在每行
     末尾多带一个 `\t` ⇒ `'值\t'` 拆出 `['值','']` ⇒ 整块最大列数算成 2。这多出来的一列
     不含任何数据，唯一效果是把**右边那一列**（如「到货周期」）当成"要清空"去覆盖，
     于是界面上多出一个空列、右边的配置被误清。
     ⚠️ 只剥**尾列**且必须**所有行都空白** —— 中间的空列（用户真的要清某列）照旧按位置覆盖；
        真正的"清空某一列"请选中该列按 Delete（clearRange），语义比粘一列空白更明确。
     剥了几列会在提示里报出来，不静默改口径。 */
  const colsRaw = cols
  /* v868（用户 2026-11-14）：**「幽灵列」回位** —— 只复制 Excel 一列却粘成 2 列的第二种成因。
     症状：45 行商品名称粘进来成了 45×2，绿色落点框画成两列，第二列落在「到货周期」，
     toast 报「1 格没写入」。根因不是 v862 那个「每行末尾多一个 \t」，而是**源表里某个
     商品名称单元格以制表符开头**（本次是 `\t新希望牛角包椰椰牛乳200G*16`）：
     Excel 复制时单元格内的 \t 与列分隔符无法区分 ⇒ 那一行拆成 ['', '名称']，其余行
     是 ['名称']（或 ['名称','']）。整块最大列数被抬成 2，且尾列**不是全空白**（那一行有值）
     ⇒ 躲过了 v862 的「全空白才剥」判据，整列错位，那行的商品名还被自己清成空。
     处理：尾列只有极少数行非空时仍判为幽灵列并剥掉；把这些被挤到右边的值**移回本行
     最左侧的空位**（典型就是前导 \t 造成的 ['', '名称'] ⇒ ['名称']），而不是丢弃。
     ⚠️ 阈值刻意保守：非空行数 ≤ max(3, 10%) 且不到半数。真正粘了 2 列数据的块不受影响。
     ⚠️ 整行没有空位可接时不动它、只报数，绝不静默丢用户数据。
     🔴 v1037（2026-12-18）：上面的「稀疏即幽灵」判据**误伤稀疏报单列** ——
        用户在 Excel「调整」列只填了少数几行减单（负数），整表粘回来时这一列
        非空数少、左侧客户格又都非空 ⇒ 被当幽灵列搬走且无处安放 ⇒ 6 个负数被清空，
        提示却说「已忽略源表末尾 4 个空白列」，用户以为粘上了、实际数据全丢。
        修法：幽灵列必须**整列都符合幽灵特征**才处理 ——
          ① 每个非空值都不是纯数字（报单/加减单数字永远是真实数据，绝不可能是被挤的商品名）；
          ② 每个非空值所在行的左侧都有空位可接（前导 \t 挤位必然在本行留下洞）。
        任一不符 ⇒ 整列 break 保留，宁可少剥一列，绝不静默丢用户数据。
        真正的商品名幽灵列（v868 场景）两条都满足，照旧搬回并剥掉，回归不受影响。 */
  let ghostFixed = 0, ghostDropped = 0
  while (cols > 1) {
    const nonBlank = block.reduce((n, r) => n + (!pasteCellEmpty((r || [])[cols - 1]) ? 1 : 0), 0)
    const tolerate = nonBlank > 0 && nonBlank <= Math.max(3, Math.floor(rows * 0.1)) && nonBlank < rows / 2
    if (nonBlank !== 0 && !tolerate) break
    if (tolerate) {
      // v1037：先整列体检，确认每一格都是「被挤出来的文本」而非真实稀疏数据。
      let canGhost = true
      for (let i = 0; i < rows; i++) {
        const rr = block[i] || []
        const vv = rr[cols - 1]
        if (pasteCellEmpty(vv)) continue
        if (/^[+-]?\d+(\.\d+)?$/.test(String(vv).trim())) { canGhost = false; break }  // 数字=真实报单
        let hasHole = false
        for (let j = 0; j < cols - 1; j++) if (pasteCellEmpty(rr[j])) { hasHole = true; break }
        if (!hasHole) { canGhost = false; break }  // 无空位可接 ⇒ 不是幽灵，是真的填在这列
      }
      if (!canGhost) break
      for (let i = 0; i < rows; i++) {
        const r = block[i] || []
        const v = r[cols - 1]
        if (pasteCellEmpty(v)) continue
        let at = -1
        for (let j = 0; j < cols - 1; j++) if (pasteCellEmpty(r[j])) { at = j; break }
        if (at >= 0) { r[at] = v; ghostFixed++; r[cols - 1] = '' } else ghostDropped++
        // v1037：只有成功搬回本行空位才清空尾列；搬不动就原样留着，绝不静默丢数。
      }
    }
    cols--
  }
  const droppedCols = colsRaw - cols
  let sr, sc
  if (selRange.value) { sr = selRange.value.r0; sc = selRange.value.c0 }
  else { sr = selected.value.r; sc = selected.value.c }
  if (sr < 0 || sc < 0) return
  /* v860：可写列上限不再死钉在「最后一个客户列」。
     问题（用户 2026-11-13 原话）：「单价（进价/箱）这一列不能批量粘贴」——
     该格本来就有输入框（v190），`writeCellVal` 也支持写 `casePrice`，
     但上限只到最后一个客户列 ⇒ 粘这一列时 `useCols` 算成 0，报「选区右侧没有可写入的列」。
     现按**落点/选区实际触及的列**决定上限，最多放到 `单价(进价/箱)`。
     ⚠️ 只在粘贴确实触及计算列时才放开：从客户列横扫时上限仍是最后一个客户列，
        避免「一片数量」被顺手写进单价/加单（那会直接污染下单金额）。 */
  const _unitEnd = visibleCols.value.length + unitCount() - 1
  const _reach = Math.max(sc, selRange.value ? selRange.value.c1 : sc)
  const maxC = _reach > _unitEnd ? Math.min(_reach, C_PRICE_INPUT.value) : _unitEnd
  let useCols = cols, truncated = false
  if (sc + cols - 1 > maxC) { useCols = Math.max(0, maxC - sc + 1); truncated = true }
  if (useCols <= 0) { toast('选区右侧没有可写入的列', 'warn'); return }
  /* v598（A4）：**单个值 + 已框选一片区域 ⇒ 铺满整个选区**（Excel 同款语义）。
     诉求来自改单场景：给 20 个客户都报「30」，现在要先框选、再 Ctrl+Enter（或右键「批量填入」），
     而人从 Excel 过来的肌肉记忆是「复制一个 30 → 框一片 → Ctrl+V」。
     🔴 只在**剪贴板恰好是 1×1** 且**选区面积 > 1** 时才走这条路：
        多行多列的区块粘贴必须严格按左上角对齐，绝不能因为「用户刚好也框了一片」就被拉伸 ——
        那会把 5 行数据摊成一整片，是最典型的「粘贴后表格全乱」。
     ⚠️ 写入复用 `batchWrite`（= Ctrl+Enter 同一条路径），不另写循环：
        它已经带 snapshot / 只读列跳过 / parseNumInput 收敛 / 按实际写入格数报数。 */
  const _sr0 = selRange.value
  if (rows === 1 && useCols === 1 && _sr0 && (_sr0.r1 > _sr0.r0 || _sr0.c1 > _sr0.c0)) {
    /* v783：单值铺满选区，复制的若是空白即「清空整片选区」（与空白覆盖清空同义），
        不再因「粘贴内容为空」被拒。 */
    batchWrite(pasteCellEmpty(block[0][0]) ? '' : block[0][0])
    return
  }
  /* v785：**严格 N 行全覆盖** —— 源数据的每一行、每一格都必须落到目标同位置，
     空白行/空白格同样占位并覆盖清空，0 与非空值一律写入，绝不中途截断、绝不保留旧值。
     🔴 v783 的「尾行整行空白不撑行」(+ clears 的 `k.r < rows.length` 守卫) 会让
        源数据尾部空白行整段丢失、目标位置旧值残留 —— 正是本次 99→76 截断的根因，已反转。 */
  const writes = []   // 非空单元格（含 "0"）：真正改值
  const clears = []   // 源表空白单元格：覆盖清空原值（qty→0、文本/计算列→空）
  let blankRows = 0   // 源数据中整行空白的行数（同样占位，用于提示回执）
  /* v862：**空白格不覆盖「配置列」**（到货周期 / 下单日）。
     这两列是商品档案上的**配置**，不是本期报单载荷 —— 源表里这一格空，含义是"这份表没带这个字段"，
     绝不是"把它清成未设置"。而 `parseArrivalDays('')` 恰好返回 `{ok:true, value:0}`
     ⇒ 空白会被当成"设成 0"，整列配置被静默清空（用户 2026-11-13 的"多出一列空白"就是它：
     复制源每行末尾多带一个 `\t`，第二列落在「到货周期」上，整列被刷成 '—'）。
     真要把某列清成未设置：选中那几格按 Delete（clearRange），或直接在格子里按回车清空。 */
  const _isCfgCol = (c) => {
    if (c < 0 || c >= visibleCols.value.length) return false
    const e = visibleCols.value[c].edit
    return e === 'days' || e === 'rule'
  }
  for (let i = 0; i < rows; i++) {
    let rowAllBlank = true
    for (let j = 0; j < useCols; j++) {
      const v = (block[i] || [])[j]
      const R = sr + i, C = sc + j
      if (pasteCellEmpty(v)) { if (!_isCfgCol(C)) clears.push({ r: R, c: C }); continue }
      rowAllBlank = false
      writes.push({ r: R, c: C, v })
    }
    if (rowAllBlank) blankRows++
  }
  if (!writes.length && !clears.length) { toast('粘贴内容为空，未改动任何数据', 'warn'); return }
  /* v785：补行按**源数据总行数**算（sr + rows）—— 空白行也占位，最后一行一定被覆盖。 */
  const needRows = sr + rows
  while (cross.value.rows.length < needRows) cross.value.rows.push(blankRow())
  snapshot()
  // Q13：粘贴后立即统计非法格，不再等到「保存」才告诉用户埋了雷
  let bad = 0
  /* v860：**没写进去的格**数。以前 `writeCellVal` 的返回值被丢掉，于是只读列 / 认不出的值
     被静默跳过，提示却照样说「逐行全覆盖」—— 用户看到的是「粘了但没生效」。 */
  let skipped = 0
  /* v791：负数单独计数 —— 「N 格不合法」太笼统，用户根本想不到是负号（尤其源表里那格
     看着像 0 或空）。粘贴**当场**说清「其中 N 格是负数」，比等到点保存被拦更有用。 */
  let negN = 0
  for (const w of writes) {
    /* v860：接住返回值 —— 认不出的值必须**报数**（到货周期写 'abc'、下单日写 '随便'
       都会返回 false）。不接返回值就会出现「一边说逐行全覆盖、一边整列没动」。 */
    if (!writeCellVal(w.r, w.c, w.v)) { skipped++; continue }
    if (cellInvalid(w.r, w.c)) {
      bad++
      if (errKindOf(cellIssue(w.r, w.c)).k === 'neg') negN++
    }
  }
  /* v785：空白格逐格全覆盖清空 —— 行已按总行数撑够，不再有「越界跳过」；
     0 走 writes 写 0、空白走 clears 写空，两者都能覆盖目标位置原有旧值。 */
  let cleared = 0
  for (const k of clears) { if (writeCellVal(k.r, k.c, '')) cleared++ }
  /* v863：**粘条码带名称 / 粘名称带条码**（详见 autoFillFromArchive 注释）。
     放在 clears 之后跑：用户明确粘空的格不再被回填，否则会出现"清了又自己长回来"。 */
  const _af = autoFillFromArchive(writes, clears)
  /* v784：受粘贴影响的行若是被品牌筛选藏住的，自动取消筛选，避免"看得见才以为粘进去了"。 */
  const _touched = []
  for (const w of writes) _touched.push(w.r)
  for (const k of clears) _touched.push(k.r)
  const _relaxed = relaxBrandFilterForPaste(_touched)
  /* v756：**把落点说出来** —— 坐标走 `pasteRowName/pasteColName`（与交叉表粘贴共用同一实现）。 */
  const _rEnd = sr + rows - 1, _cEnd = sc + useCols - 1
  const _span = (rows > 1 || useCols > 1)
    ? `「${pasteRowName(sr)}」·「${pasteColName(sc)}」→「${pasteRowName(_rEnd)}」·「${pasteColName(_cEnd)}」`
    : `「${pasteRowName(sr)}」·「${pasteColName(sc)}」`
  toast(`已粘贴 ${rows} 行 × ${useCols} 列${skipped ? '' : '（逐行全覆盖）'} → 落点 ${_span}（已用主色框标出）`
    + (blankRows ? `，其中 ${blankRows} 行空白也占位清空` : '')
    + (truncated ? '（右侧列超出表格已截断）' : '')
    + (droppedCols ? `，已忽略源表末尾 ${droppedCols} 个空白列（避免误清右边的列）` : '')
    + (ghostFixed ? `，已把 ${ghostFixed} 个被 Tab 挤到右边的商品名移回本行（源表单元格内含制表符）` : '')
    + (ghostDropped ? `，${ghostDropped} 个错位值无空位可放、已忽略，请核对源表` : '')
    + (skipped ? `，${skipped} 格没写入（到货周期只认天数、下单日只认「每天/隔天·单号组/隔天·双号组/周一三五/每月N号」，或该列不可写）` : '')
    /* v863：互认结果必须**说清楚**，否则用户无法判断"这几行会不会又建一遍档案" */
    + (_af.hit ? `，${_af.hit} 行在商品档案里认到`
      + (_af.nameOut ? `（带出名称 ${_af.nameOut} 行）` : '')
      + (_af.codeOut + _af.codeFixed ? `（带出/校正条码 ${_af.codeOut + _af.codeFixed} 行）` : '') : '')
    + (_af.noCode ? `，其中 ${_af.noCode} 行档案里没填条码` : '')
    + (_af.miss ? `，${_af.miss} 行档案里没有（保存时会自动建档）` : '')
    + (_af.norm ? `；其中 ${_af.norm} 行是按名称近似认到的（去括号/源表简称是档案名截断/名称前带编码），请核对` : '')
    + (cleared ? `，清空 ${cleared} 个空白格` : '')
    + (bad ? `，其中 ${bad} 格不合法（已标红，需修正后才能保存）` : '')
    + (negN ? `，其中 ${negN} 格是负数（源表里那一格带负号/破折号）` : '')
    + (_relaxed ? '；已自动取消品牌筛选以便查看全部' : ''), (bad || skipped || _af.norm) ? 'warn' : 'ok')
  /* v756：**标出来 + 滚到眼前**（原来只有上面那条数字 toast）。
     三件事缺一不可：
       ① `ensureRowsRendered` —— 改单态分批挂载（v666），落点行没渲染时 DOM 里没有那个 td，
          高亮与滚动都会"什么也没发生"（这正是"静默"的另一种成因）；
       ② `markPasteLand` —— 贴住落点的矩形框（视觉锚点，v786 起持续保留到保存）；
       ③ `scrollRowIntoView` —— 落点在视口外时把人带过去（286 行的表里滚错一屏就等于没提示）。
     ⚠️ 顺序不能反：先扩渲染、再标、最后滚；先滚的话目标 td 还没挂载，滚了个空。
     ⚠️ 这三行本身是既有契约判据（顺序 + 齐全），v790 删掉结果面板后**仍是唯一**的
        视觉反馈链 —— 少任何一环，「粘完不知道粘到哪」的老毛病就回来。 */
  ensureRowsRendered(_rEnd)
  markPasteLand(sr, sc, _rEnd, _cEnd)
  scrollRowIntoView(sr)
}
/* v377：窗口失焦（切 App / 系统弹窗抢焦点）时 mouseup 收不到 ⇒ `dragging` 会永远停在 true，
   表现是「表格一直跟着鼠标选」。挂到 blur 上兜一次，共用同一个收尾函数。 */
onMounted(() => { window.addEventListener('mouseup', onCellUp); window.addEventListener('blur', onCellUp) })
onBeforeUnmount(() => { window.removeEventListener('mouseup', onCellUp); window.removeEventListener('blur', onCellUp) })
// 列类型校验：返回错误原因（空串=合法）。覆盖 master 数字列与 qty 数量列
function cellErrMsg(r, c) {
  const rw = cross.value.rows[r]; if (!rw) return ''
  let isNum = false, isInt = false, raw
  if (c < visibleCols.value.length) {
    const col = visibleCols.value[c]
    if (col.edit !== 'num') {
      raw = rw[col.key]
      // Q16：商品名称「有数量才必填」——该行已填报单数量却没名字，保存后会变成无名商品/孤儿数量
      // v654：这里必须用纯函数 `rowSum()`，**不能用 `rowSumOf()`** —— 后者读全表 `rowSumArr`，
      //   会把「全表任意一格变化」变成每一行的依赖，行组件隔离随即失效（值相同，代价是渲染）。
      if (col.key === 'name' && !String(raw == null ? '' : raw).trim() && rowSum(rw) > 0)
        return specText('name')   // v213：文案与后端同一来源
      // options 仅作输入候选提示（datalist 下拉），不强制校验；如需强制枚举约束的列，设 enforceOptions:true
      if (col.options && col.options.length && col.enforceOptions && raw !== '' && raw != null && raw !== undefined && !col.options.includes(String(raw)))
        return '应为：' + col.options.join('/') + ' 之一'
      return ''                                  // 文本列（无枚举）不校验
    }
    isNum = true; isInt = col.num === 'int'
    raw = rw[col.key]
  } else {
    const ui = c - visibleCols.value.length
    if (ui >= unitCount()) return ''
    const k = cross.value.units[ui].name
    isNum = true; isInt = true                    // 客户数量=非负整数
    raw = rw.qtyByUnit[k]
  }
  if (raw === '' || raw === null || raw === undefined) return ''   // 空=未填=合法(0)
  /* v213：整串判据（原为 parseFloat 前缀解析，见 NUM_RE 注释）。与后端 normalize_qty
     同一套：NFKC 归一并去千分位逗号后**整串**匹配；bool 单独挡掉（`Number(true)=1`
     会让 JSON 里一个 true 静默变成「1 件」）。 */
  let n
  if (typeof raw === 'number') n = raw
  else if (typeof raw === 'boolean') return specText('num')
  else {
    const s = String(raw).trim().normalize('NFKC').replace(/,/g, '').trim()
    if (!NUM_RE.test(s)) return specText('num')
    n = Number(s)
  }
  if (!Number.isFinite(n)) return specText('num')
  /* v1036（2026-12-18 用户拍板）：**整表放行负数**，删掉原来的 `if (n<0) neg` 拦截。
     场景：主管在 Excel 加一列「调整」填负数（减单），整表粘回来 ⇒ 原实现报「不能为负数」
     存不进去。真实链路里后端 v843 起 `normalize_qty(allow_negative=True)` 早已支持负差额
     （落成独立的「主管调整」单据，门店原始报单一分不动），本页 saveMatrix 的 payload 注释
     也写明「允许为负，主管有减单的权利」—— 全链路只剩这一道格子校验在拦，前后端口径打架。
     🔴 为什么"整表"放开而不针对「调整」列：报单对象会增减、列位置会变，按列名/列号放行
        下次加对象又失效。索性所有数量格统一放行，负数由后端差额机制兜底。
     ⚠️ 只放 n<0；整数 / 上限 / 格式三种校验一个不松（-0.5 仍报非整数、'abc' 仍报非数字）。 */
  if (isInt && !Number.isInteger(n)) return specText('int')
  // Q16：数量上限（原先前端 999999 / 后端小程序 10000 / Web 无上限 ⇒ 现由服务端下发单源）
  if (n > qtyMax.value) return specText('over', { max: qtyMax.value })
  return ''
}
/* v175：把「某一格到底有没有错、错在哪」收敛成唯一权威 —— 红框标记、悬停提示、
   「查错」清单三处共用同一份判定，不再各写一套。
   此前「条码重复」是行级判断，只进了清单、没进格子 ⇒ 清单报 7 条重复，表格里那 7 格
   却干干净净，标记与清单对不上（用户要的正是「标记准确对应错误所在处」）。
   ⚠️ 条码重复必须用 computed 预建「行号 → 说明」索引：若在 cellErrMsg 里现扫全表，
   模板逐格渲染会退化成 O(N²×M)。 */
const barcodeColIdx = computed(() => visibleCols.value.findIndex(c => c.key === 'barcode'))
/* 条码重复判据（**两度放宽，只认本条**）
   ── v178（2026-09-16 用户定调）：同条码 + **同品牌** 才算重复。
      靠**品牌名**区分两个户头 —— 公司在蒙牛有两个户头，品牌列分别写
      「蒙牛低温（福宝）」「蒙牛低温（恒滋）」，同一产品两个户头都会下单，共码是正常的。
   ── v196（2026-09-19 用户定调，本轮）：**再收窄一层**。两个新事实推翻了 v178 的判据：
      ① 「**多规格本就允许共用条码**」—— 同一商品 200g*10瓶*6组 与 200g*24瓶 共码是正常的
         （生产实测：12 组重复条码里 6 组是这类多规格，另有 5 个赠品杯子共用占位码 8003）；
      ② 用户要求把 福宝/恒滋 **归并**为「蒙牛低温」（该 25 行条码全部唯一，归并零副作用）
         ⇒ 归并后品牌名不再能区分户头，v178 的判据会**大面积误报**。
      现行判据：**同条码 + 同品牌 + 同名 + 同规格 + 双方都还在售** 才算「条码重复」。
      这才是唯一有真实危害的情形：同一商品在档案里被**重复建了两行**——
      无档案号的新行保存时按「条码」匹配商品，两条并存会串档
      （生产实测现存 3 组：每日鲜酪桂花马蹄 1199/1438、青青柚子 1198/1439、阿慕乐黄桃 1219/1451）。
      其余一律放行：品牌不同（两个户头）、名称或规格不同（多规格/同系列不同口味）、
      一方已停用（历史旧档，如友芝友 3 组、赠品 1335/1433）。
   ── 为什么敢 fail-open：条码列自 v178 起有 132px 宽、13 位全码可见，人工能核对；
      而误报的代价是**用户点保存被拦住**（本轮用户实际踩到的就是这条）。
      比较用归一化键（去空白、全角括号统一），显示值不动。 */
function brandKeyOf(v) {
  return String(v == null ? '' : v).trim().replace(/\s+/g, '')
    .replace(/\(/g, '（').replace(/\)/g, '）')
}
const dupBarcodeAt = computed(() => {
  const m = new Map()
  if (barcodeColIdx.value < 0) return m
  const byBc = new Map()   // 条码 → [{ri, key, off}]（按行序）
  cross.value.rows.forEach((r, ri) => {
    const bc = String((r && r.barcode) || '').trim()
    if (!bc) return
    /* v196 命中判据：品牌 / 名称 / 规格 **三者全同**，且**双方都还在售**。
       ⚠️ 名称里本身常带规格（「…200g*10瓶*6组」）⇒「同名」已强于「同规格」；
          两条同时比是刻意的冗余：名称被手工改短、规格字段留着时仍能判准。
       ⚠️ off = 已停用/已删除的档案行（v179 的 offArchive）。任一方 off ⇒ 不报：
          「停用旧档 + 在用新档」共码是档案演进而非本期录入错误。 */
    const key = [brandKeyOf(rowBrand(r)), String((r && r.name) || '').trim().replace(/\s+/g, ''),
      String((r && r.spec) || '').trim()].join('\u0001')
    const off = !!(r && r.offArchive)
    const prev = byBc.get(bc)
    const hit = prev && prev.find(p => !p.off && !off && p.key === key)
    if (hit) m.set(ri, `条码重复（第 ${hit.ri + 1} 行 同品牌同名同规格）`)
    if (prev) prev.push({ ri, key, off })
    else byBc.set(bc, [{ ri, key, off }])
  })
  return m
})
// 某格的问题说明（空串 = 没问题）。红框、悬停提示、查错清单都走这里
function cellIssue(ri, ci) {
  const msg = cellErrMsg(ri, ci)
  if (msg) return msg
  if (ci === barcodeColIdx.value) return dupBarcodeAt.value.get(ri) || ''
  return ''
}
/* P0(v376)：整表「哪一格有错、错在哪」一次算好，模板与 errRowSet 共用同一份。
   原实现同一格被问 3 遍（invalid 类 / :title / 错误圆点）+ errRowSet 再全表扫一遍，而 cellErrMsg
   内含 NFKC 归一 + 正则 + rowSum ⇒ 单次渲染约 9700 次，是编辑态第二大热路径。改 computed 后精确
   = 行 × 列，且 Vue 追踪依赖（任一格原值 / 列配置 / 单位 / qtyMax 变 ⇒ 自动重算），不存在手工缓存
   失效导致「错误标记不刷新」的风险。键 = ri * ISSUE_STRIDE + ci（列数上限 < 1000，实测 < 60）。 */
const ISSUE_STRIDE = 1000
const cellIssueIndex = computed(() => {
  const m = new Map(); const rows = new Set()
  const list = cross.value.rows || []
  const nc = visibleCols.value.length + unitCount()
  for (let ri = 0; ri < list.length; ri++) {
    for (let ci = 0; ci < nc; ci++) {
      const msg = cellIssue(ri, ci)
      if (msg) { m.set(ri * ISSUE_STRIDE + ci, msg); rows.add(ri) }
    }
  }
  return { m: m, rows: rows }
})
function cellIssueAt(ri, ci) { return cellIssueIndex.value.m.get(ri * ISSUE_STRIDE + ci) || '' }
function cellInvalid(r, c) { return cellIssueAt(r, c) !== '' }
// 有错的行号集合：行号格标红，「一眼定位」先定位到行、再定位到格
const errRowSet = computed(() => cellIssueIndex.value.rows)
// v187：编辑态顶部汇总口径与「汇总表（只读）」完全对齐 ——
//   合计(小单位) = 各报单单元数量之和（与「合计(小单位)」列同源）；金额 = amountValue（最终下单箱 × 单价(进价/箱)）。
//   原 rowAmount（分销价 × 合计）已删除：编辑网格不再有分销价口径的「金额」列，分销价仍作为主档可见列存在。
//   v189 三个「合计」的行集一律走 liveRows（软删行不计），与只读表 grand 同一行集。
const editTotalQty = computed(() => liveRows.value.reduce((s, r) => s + rowSumOf(r), 0))
const editTotalAmount = computed(() => liveRows.value.reduce((s, r) => s + (amountValue(r) || 0), 0))
/* v189：**合计(箱)** 的唯一实现（推送正文 / 汇总条共用）。
   🔴 不可写成「Σ小单位 ÷ 某个规格」—— 生产档案规格异构（288 个里 192 个是描述串、30 个为空），
      该式无定义。必须**逐行除再相加**，且与只读表「合计(箱)」列共用同一个 rowBoxes()。 */
const editTotalBoxes = computed(() => liveRows.value.reduce((s, r) => s + rowBoxes(r), 0))

// 本地草稿：未提交前自动缓存，刷新可恢复；保存后清除
const draftRestored = ref(false)
// Q14：如实记录草稿恢复范围（数量 / 商品资料 / 新增行），横幅按实际范围展示，不再笼统称「已恢复未完成数据」
const draftRestoreInfo = ref(null)   // { qty: n, master: n, added: n }
const { saveDraftNow, clearDraft, loadDraft } = useDraft({ cross, draftRestored, draftRestoreInfo, toast })
let _ignoreNextWatch = 0
let _draftTimer = null
watch(() => cross.value, () => {
  if (_ignoreNextWatch > 0) { _ignoreNextWatch--; return }
  clearTimeout(_draftTimer); _draftTimer = setTimeout(saveDraftNow, 800)
  // Q25：节流更新「待修正」角标（见 errCount 注释）
  // v174：同一次计算顺带刷新查错面板 —— 面板开着时「改对一条就从清单消失」，
  //       否则用户改完还得手点一次「查错」才知道还剩几处。
  clearTimeout(_errTimer)
  _errTimer = setTimeout(() => {
    if (!editMode.value) { errCount.value = 0; errList.value = []; return }
    const list = validateAll()
    errCount.value = list.length
    if (errListOpen.value) errList.value = list
  }, 1500)
}, { deep: true })

// 导出 Excel（.xlsx）
function exportXlsx() {
  const items = screenRowItems()
  const pname = (cross.value.period && cross.value.period.name) || '预报单'
  buildXlsx(rows, pname)
}
// 导出/打印用行（与屏幕、复制报单**同一把尺子**：rowFilterPass；不受排序重排影响）
function filteredRowsForExport() {
  /* v666：原实现自带一份「搜索 + 单列包含 + 只看有数」的判据拷贝 —— 漏了品牌、到货周期、
     唯一值多选（以及现在的多列筛选）⇒ 屏幕上筛剩 3 行，导出的却是 40 行。
     这正是本项目反复踩的「第二份拷贝 = 静默漂移」，故直接收敛到唯一实现。
     ⚠️ 不重排、不分组：导出/打印要的是「筛出来哪些行」，不是「屏幕上摆成什么样」。 */
  return cross.value.rows.filter(r => rowFilterPass(r))
}
/* 🔴 v703：此前的 `filteredRowsForExport()` 已删除 —— 它自己重写了一遍筛选
   （**只**认搜索/列筛选/仅显示有报单，漏了品牌与到货周期），且明写「不受排序重排影响」。
   实测后果：勾了品牌再导出，文件里仍有别的品牌的行；屏幕上排好的顺序到文件里又变回原始序。
   现在唯一的取行口径是 `screenRowItems()`（直接读 flatItems，不可能与屏幕分叉）。 */

/* ===== P3-P4 增强 ===== */
// P3-1 配方化建议引擎（策略可配置；契合「业务规则通过配方可配置」战略；后端 /api/forecast/recipe 就绪钩子）
// v880：showSuggest / showPrice 已上移到「列配置」区（与 colVis 同源），这里不再是恒 true 的死开关。
const SUGGEST_RECIPE_KEY = () => 'forecast_suggest_recipe_' + (auth.user?.id || 'default')
const suggestPanel = ref(false)
const recipePick = ref('')
const suggestRecipes = ref([])
const suggRecipe = reactive({
  strategy: 'safety',   // safety | avg | trend | blend
  coverageDays: 7,
  trendSteps: 1,
  trendWeight: 0.3,
})
function recipeLabel(s) {
  return ({ safety: '安全库存法', avg: '历史均值法', trend: '趋势外推法', blend: '加权混合法' })[s] || s
}
/* 🔴 v662（2026-10-24）：这里**删掉**了前端那套 `computeSuggestion` 独立公式。
   生产实测它的两个死法：
     ① `safety` 策略读 `r.safety_stock`，而全库 1270 个商品该字段恒为 0
        ⇒ 该列**永远返回 0**（静默失效，界面上只看到一列 0，没有任何报错）；
     ② 切到 avg/trend 策略时，`avg` 是「每期(2 天)历史量」，却乘 `coverageDays=7`
        ⇒ 放大 3.5 倍。
   现在唯一算法是后端 `routers/forecast_audit.py::_audit_items`（与审核台弹窗同源），
   由 AuditPanel 的 `audited` 事件回抛，本页只负责按 product_id 落到行上。
   单位：表内一律按「件」（与弹窗一致）；最小单位原值留 `suggestQty` 供核对。 */
function applyAudited(items) {
  const map = {}
  ;(items || []).forEach(a => { if (a && a.product_id) map[Number(a.product_id)] = a })
  const rows = cross.value.rows || []
  if (!rows.length) return
  snapshot()   // 整表建议列会被改写 ⇒ 必须可一键撤销
  rows.forEach(r => {
    const a = map[Number(r.product_id)]
    if (!a) { r.suggest = 0; r.suggestCases = 0; r.suggestQty = 0; r.leadGap = 0; r.suggestAudited = false; return }
    r.suggestCases = Number(a.suggested_cases) || 0
    r.suggestQty = Number(a.suggested_qty) || 0
    r.leadGap = Number(a.lead_gap) || 0
    r.suggest = r.suggestCases
    r.suggestAudited = true          // 只在"确实审核过这个商品"时显示 0，否则显示「—」
    r.suggestUnit = a.unit || ''
    r.suggestBigUnit = a.large_unit || '件'
    r.caseRatio = Number(a.case_ratio) || 1
  })
  saveDraftNow()
}
function onAudited(items) {
  try { applyAudited(items) } catch (e) { console.warn('[audit] 建议列回填失败', e) }
}
// 合并入口：按钮「补货建议」= 弹后端审核台（唯一算层）→ 结果自动回填表内「建议(件)」列
function onSuggest() {
  openAudit()
}
function adoptSuggestion(ri) {
  const r = cross.value.rows[ri]; if (!r) return
  const cases = Number(r.suggestCases) || 0
  if (!(cases > 0)) {
    const gap = Number(r.leadGap) || 0
    toast(gap > 0
      ? ('按到货间隔不用补货，但到货前约缺 ' + gap + (r.suggestUnit || '') + '，需另补或催在途')
      : '该商品当前无需补货', 'warn')
    return
  }
  snapshot()
  /* 写「加减单」而不是 `units[0]`（门店列）—— 建议量是整行总量，
     落到某一个门店会把归属算错（旧实现 `qtyByUnit[units[0].name] += s` 就是这个错）。
     🔴 v895：改列成小单位后，**不能**再简单 `extraQty += cases` —— 加减单是"整箱对齐差额"，
        不是自由量。直接加 2 箱到一个本来有零头的行（报 77 瓶 = 3.208 箱）会得到
        (77+48)/24 = 5.208 ⇒ 就近对齐成 5 箱 ⇒ 实际只加了 43 瓶，用户点的"采纳 +2 箱"被静默吃掉 5 瓶。
        正确做法：**在当前最终下单的基础上 +N 箱**，再反推差额 ⇒ 恒等，且再点一次仍是 +N 箱。 */
  const _pc = perCase(r.spec, r.unit, r)
  if (_pc > 0) {
    const want = rowFinalQty(r) + cases
    const wantSmall = Math.round(want * _pc - rowSumAll(r))
    r.extraQty = Math.round(wantSmall / _pc * 1e6) / 1e6
  } else {
    r.extraQty = Math.round(((Number(r.extraQty) || 0) + cases) * 10) / 10
  }
  r.extraSource = 'manual'   // v1038：采纳建议 = 主管手填，锁定不被预填重算
  r.suggest = 0; r.suggestCases = 0
  saveDraftNow()
  toast('已采纳 +' + cases + ' 件（写入加单）', 'ok')
}
/* v656：原 `totalSuggest` computed 已删 —— 唯一读者是已删除的 `foot`（v655 起
   表尾各列 Σ 全部由 ForecastAgg 渲染）。建议列合计现在的唯一实现是
   aggTotals.suggest 槽 + ForecastAgg kind="footSuggest"。 */
// 建议配方：命名保存/载入（localStorage 持久化；后端 /api/forecast/recipe 随租户下发就绪）
async function loadSuggestRecipes() {
  try {
    const d = await forecastRecipeApi.get()         // 后端配方（随租户下发）
    if (d && Array.isArray(d.recipes) && d.recipes.length) { suggestRecipes.value = d.recipes; return }
  } catch (e) { /* 后端未部署，回退本地 */ }
  try { suggestRecipes.value = JSON.parse(localStorage.getItem(SUGGEST_RECIPE_KEY()) || '[]') } catch (e) { suggestRecipes.value = [] }
}
async function saveSuggestRecipe() {
  const n = (await store.prompt('配方名称：') || '').trim(); if (!n) return
  let list = []
  try { list = JSON.parse(localStorage.getItem(SUGGEST_RECIPE_KEY()) || '[]') || [] } catch (e) { list = [] }
  const item = { name: n, recipe: clone(suggRecipe) }
  const i = list.findIndex(x => x.name === n); if (i >= 0) list[i] = item; else list.push(item)
  localStorage.setItem(SUGGEST_RECIPE_KEY(), JSON.stringify(list))   // 本地兜底
  // 云端同步失败不说成成功：本地已落盘，但换设备/清缓存后会丢，须让用户知道
  let cloudOk = true
  try { await forecastRecipeApi.save(list) } catch (e) { cloudOk = false }
  loadSuggestRecipes(); recipePick.value = n
  toast(cloudOk ? '已存为配方「' + n + '」' : '已存到本地，但云端同步失败（换设备不可用）', cloudOk ? 'ok' : 'warn')
}
function applySuggestRecipe(name) {
  const s = suggestRecipes.value.find(x => x.name === name); if (!s) return
  Object.assign(suggRecipe, s.recipe); recipePick.value = name; toast('已载入配方「' + name + '」', 'ok')
}

// P3-2 条件格式告警
/* 本行库存/效期警告档。v654：`sumOpt` 允许调用方传入本行合计 ——
   `rowSumOf()` 会读全表 `rowSumArr`（见其定义），于是「任何一格变」都会让每个调用方失效。
   行组件（ForecastRow.vue）必须传自己的 `rowSum(row)`，否则拆行隔离就白拆了。
   ⚠️ 算法**只有这一份**：父级不传参仍走 rowSumOf（等价于 rowSum），别在子组件里另写一套。 */
function rowWarn(r, sumOpt) {
  if (!r) return ''
  const s = sumOpt === undefined ? rowSumOf(r) : sumOpt
  if (r.safety_stock > 0 && s < r.safety_stock) return 'low'
  if (r.expiry_days > 0 && r.expiry_days <= 7) return 'short'
  return ''
}
/* P0(v376)：行告警一次算好、模板按下标直读 —— 原每格调 rowWarn(r) 两次（warn-low / warn-short 各一次）
   ⇒ 3234 格 × 2 + 行上 1 + 徽标 2 ≈ 7084 次/渲染；而 rowWarn 内 rowSum(r) 要遍历全部数量列（21 次
   parseInt）⇒ 单次渲染约 14.9 万次 parseInt，是编辑态最贵的路径（行数越多越差）。改 computed 后每行
   仅 1 次（154 次）。
   ⚠️ 必须用 computed 而非手工 Map 缓存：Vue 会追踪 r.safety_stock / r.expiry_days / r.qtyByUnit[*]，
   任一变化自动失效，不会出现「改了数量但告警没跟着变」的静默失效。 */
const rowWarnArr = computed(() => (cross.value.rows || []).map(r => rowWarn(r)))
function warnClass(ri) {
  const w = rowWarnArr.value[ri]
  return w === 'low' ? 'warn-low' : w === 'short' ? 'warn-short' : ''
}

// P3-3 多期对比（任选基线期；保留「对比上期」快捷）
const compareOn = ref(false)
const compareBaseId = ref('')
const prevMap = ref({})
const prevPeriodName = ref('')
const compareablePeriods = computed(() => {
  const cur = cross.value.period
  return [...periods.value]
    .sort((a, b) => (a.order_start || '').localeCompare(b.order_start || ''))
    .filter(x => !cur || Number(x.id) !== Number(cur.id))
})
async function loadComparePeriod(pid) {
  const cur = cross.value.period
  if (!cur) { toast('请先选定期次', 'warn'); return }
  const base = periods.value.find(x => Number(x.id) === Number(pid))
  if (!base) { toast('请选择对比期', 'warn'); return }
  prevPeriodName.value = base.name
  try {
    const d = await forecastApproveApi.summary('', base.order_start || '', base.order_end || '', base.id || 0)
    const m = {}
    ;(d.rows || []).forEach(r => {
      const name = r.product_name || r.name
      const total = (r.sources || []).reduce((s, x) => s + (parseInt(x.qty) || 0), 0)
      m[name] = (m[name] || 0) + total
    })
    prevMap.value = m
    compareOn.value = true
    toast('已载入「' + base.name + '」对比', 'ok')
  } catch (e) { toast('对比期载入失败', 'err') }
}
function comparePrev() {
  const cur = cross.value.period
  if (!cur || !periods.value.length) { toast('无可用期次', 'warn'); return }
  const sorted = [...periods.value].sort((a, b) => (a.order_start || '').localeCompare(b.order_start || ''))
  const idx = sorted.findIndex(x => Number(x.id) === Number(cur.id))
  const prev = idx > 0 ? sorted[idx - 1] : null
  if (!prev) { toast('没有上一期可对比', 'warn'); return }
  compareBaseId.value = prev.id
  loadComparePeriod(prev.id)
}
function clearCompare() { compareOn.value = false; compareBaseId.value = ''; prevMap.value = {}; prevPeriodName.value = '' }
function prevQty(r) { const v = prevMap.value[r.name]; return v != null ? v : null }
function deltaQty(r) { const p = prevQty(r); if (p == null) return null; return rowSum(r) - p }
function deltaClass(r) { const d = deltaQty(r); if (d == null) return ''; return d > 0 ? 'up' : d < 0 ? 'down' : '' }

/* ==== v927（2026-11-16）：「疑漏订」角标的**前置条件** —— 该客户本期到底报没报单 ====
   用户原话：「角标在用户尚未提交报单时也会出现，导致满屏角标、纯噪音、起不到提醒作用。
   请改为：仅当用户已提交报单且存在漏单时才显示，未提交报单的情况一律不显示。」

   🔴 病根不在阈值，在**主语搞错了**：`softOfRow` 原来的快路径是 `rowTotal > 0`
      （= 本**商品**行有任一客户报了量），于是只要一个客户报了单，
      同一行里其余「没报单」的客户列只要上期有量，就**全部**被打上「疑漏订」。
      线上实证（tenant_1，2026-11-16 08:10，只读 summary）：
        · 客户列 **21** 个，本期真正提交过报单的只有 **3** 个 ⇒ **18 个根本还没报**
        · 编辑态视口内 `.cell-soft-dot.soft-miss` **212 个**，全部来自这 18 个未报列
      ⇒ 角标表达的不是"你漏订了"，而是"你还没报"，后者本来就是**待办状态**，
        每格标一次等于把待办画成错误，用户只能全部无视。

   ⇒ 判据改成**按客户列**：该客户（unit）本期有报单来源（`sources` 里出现过），
     才可能"漏"；没报单的客户报 0 是**正常**，不是漏。
   ⚠️ 为什么用 `sources` 判"已报单"而不是"该格 qty > 0"：两者不等价 ——
      报了单但**没订这个商品**的客户，在这一行没有来源明细，恰恰是最该提醒的情形（真漏单）。
      所以取"该客户在本期**任何商品**上出现过"这一全局事实。
   ⚠️ 两条加载路径（loadCross 查看态 / loadEditGrid 改单态）都要填 —— 漏一处，
      那一态的角标就退回满屏（与 v222/v670 那条"两条加载路径缺一不可"同一纪律）。 */
function collectReportedStores(rows) {
  const s = new Set()
  ;(rows || []).forEach(r => (r.sources || []).forEach(x => {
    const name = x.store || x.store_name || ''
    if (name) s.add(name)
  }))
  return s
}
const reportedStores = ref(new Set())

/* ══ v931（2026-11-16）：本期须知 —— 按钮 + 居中面板 ══════════════════════
   用户需求：电脑端点开本期预报就要能看到「这期该报哪些品牌、什么时候下单」，
   对标小程序填报页顶部那条横幅。拍板结论：做成按钮（不占版面），点开居中面板；
   报单进度保留、不能报的品牌也露出、按钮带红点、标题就叫「本期须知」。

   🔴 数据有三个来源，各管一件事，互不顶替：
      ① `brand-window` 端点（**与小程序横幅同一个**）：每个品牌的可报状态 / 下单日 /
         下次可报日。判定与星期运算**一律来自后端** —— 本项目反复栽过"前端自己推星期"，
         2 天/期 与 7 天/周 互质，凭直觉必错。
      ② 本期清单的品牌与商品数：`cross.rows` + `rowBrand()`，与「品牌筛选」同口径
         （后端 `period_brands()` 也按清单算，但它只下发整句 banner，不拆结构）。
      ③ 报单进度：`reportedStores`（v927 那套「已提交报单的门店」，与疑漏订角标同源）。
      ④ 品牌级**到货日**（v932）：同一个 `brand-window` 端点的 `brand_arrivals` ——
         到货日 = 该品牌在「目标与返利 → 新增品牌目标」里配的「报单日 + 提前天数」，
         各品牌各算各的（用户原话：「不同品牌到货日不一样…请在那个里面取数」）。

   ⚠️ 面板挂在行组件外侧、`Teleport to="body"`（组件内部），与列设置同一层次 —— 否则会被
      `.grid-area.is-fs` 的层叠上下文和 `.cross-card{overflow:hidden}` 裁掉。 */
const noticeOpen = ref(false)
const bwCtx = ref(null)          // brand-window 原始返回；null = 还没取到 / 取失败
const bwLoading = ref(false)
const bwErr = ref('')
const bwForPeriod = ref(0)       // 已经为哪个期次取过（免得每次刷新都重复请求）

/* 品牌名对齐：后端 `normalize_brand()` 只做「去括号备注 + 压空白」两件事，前端这份
   **只是为了把两个来源的数据对到同一行**，不参与任何判定 ——
   `orderable` / `weekdays_label` / `next_date` 全部照抄后端返回值。 */
function normBrandKey(s) {
  const t = String(s || '').replace(/[(（][^()（）]*[)）]/g, '').replace(/\s+/g, '').trim()
  return t || String(s || '').trim()
}

/* 本期清单里的品牌 → 商品数 + 后端判定的可报状态。
   排序**按商品数降序**（与后端 `period_brands()` 一致），不把不可报的排到末尾：
   「简爱 51 个商品本期报不了」这条信息越靠前越有用（今天它占清单的四分之一）。 */
const noticeBrands = computed(() => {
  const cnt = new Map()
  ;(cross.value.rows || []).forEach(r => {
    const b = rowBrand(r)
    if (!b) return
    const k = normBrandKey(b)
    if (!k) return
    const cur = cnt.get(k)
    if (cur) cur.n += 1
    else cnt.set(k, { name: b, n: 1 })
  })
  const judged = new Map()
  const raw = (bwCtx.value && bwCtx.value.brands) || {}
  Object.keys(raw).forEach(k => judged.set(normBrandKey(k), raw[k] || null))
  /* v932：品牌级到货日（用户 2026-11-16：「不同品牌到货日不一样，在『目标与返利』
     新增品牌目标时有设置到货日，请在那个里面取数」）。
     `arrival` / `source` 全部照抄后端 `brand_arrivals`，前端一个字都不算日期 ——
     「报单日 + 提前天数」是星期运算，本项目踩过（2 天/期 与 7 天/周 互质）。
     🔴 后端还没升级 / 取不到时 `source` 落空 ⇒ 面板退到「期次到货日」（= v931 行为），
        不会因为一个新字段把整列变成空白。 */
  const arr = new Map()
  const rawArr = (bwCtx.value && bwCtx.value.brand_arrivals) || {}
  Object.keys(rawArr).forEach(k => arr.set(normBrandKey(k), rawArr[k] || null))
  const out = []
  cnt.forEach((v, k) => {
    const j = judged.get(k) || null
    const a = arr.get(k) || null
    out.push({
      name: v.name,
      n: v.n,
      orderable: j ? !!j.orderable : true,          // 取不到 = 可报（与后端 fail-open 同向）
      weekdays: (j && j.weekdays_label) || '',
      next: (j && j.next_date) || '',
      arrival: (a && a.arrival_date) || '',
      arrivalSource: (a && a.source) || '',
      arrivalLead: (a && Number(a.lead_days)) || 0,
    })
  })
  return out.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'zh'))
})

/* 报单进度：分母 = 客户列名册（跨期持久名册，本期没报单的也在），分子 = 其中已提交报单的。
   ⚠️ 不拿 `cross.rows` 数门店 —— 同一家店出现在每一行，会数成 N 倍。
   v949（2026-11-17）：多返一个 `unreported` 名单（用户：「把具体有哪几家门店没报单加上」）。
   🔴 名单必须与 done/left **同一次过滤**算出来 —— 分开两处写迟早出现
      「说还差 3 家、名单只列 2 家」，而这种不一致主管会当成系统算错。
   🔴 顺序沿用 `cross.units`（= 后端 apply_unit_order 的事业顺序），不在这里按拼音重排：
      催人时按他熟悉的顺序扫，比按字母排好找。 */
const noticeProgress = computed(() => {
  const all = [...new Set((cross.value.units || []).map(u => u && u.name).filter(Boolean))]
  const rep = reportedStores.value
  const done = all.filter(n => rep.has(n)).length
  const unreported = all.filter(n => !rep.has(n))
  return { total: all.length, done, left: Math.max(0, all.length - done), unreported }
})

/* 红点「已读」记忆（v933，用户 2026-11-16：「为该红点添加点击交互——当用户点击『本期须知』
   按钮后，红点应被移除并持久保存状态，避免用户再次进入时重复显示」）。
   🔴 按**期次**记，不是全局永久静音：红点说的是「本期有品牌报不了 / 本期还有门店没报」，
      换一期就是另一件事 —— 永久关掉会把下一期的真问题一起吞了，而这条提示存在的意义
      恰恰就是拦住那类问题。存最近 20 期，够覆盖「来回翻历史期次」。
   🔴 localStorage 不可用（隐私模式 / 存储写满）时**静默退化成不记忆**：红点会重新亮，
      但整个页面不许因为一个提示的记忆失败而报错（同 `cc_tip_dismissed` 的写法）。 */
const NOTICE_SEEN_KEY = 'hergent_forecast_notice_seen'
const noticeSeenIds = ref([])
try {
  const rawSeen = JSON.parse(localStorage.getItem(NOTICE_SEEN_KEY) || '[]')
  if (Array.isArray(rawSeen)) noticeSeenIds.value = rawSeen.map(String)
} catch (e) { noticeSeenIds.value = [] }

const noticePid = computed(() => String((cross.value.period && cross.value.period.id) || ''))
const noticeSeen = computed(() => !!noticePid.value && noticeSeenIds.value.includes(noticePid.value))

function markNoticeSeen() {
  const pid = noticePid.value
  if (!pid || noticeSeenIds.value.includes(pid)) return
  noticeSeenIds.value = noticeSeenIds.value.concat(pid).slice(-20)
  try { localStorage.setItem(NOTICE_SEEN_KEY, JSON.stringify(noticeSeenIds.value)) } catch (e) {}
}

/* 红点判据（用户 2026-11-16：「红点吧」）—— 只在这两种情况下亮，报完了就灭：
   ① 有品牌本期**报不了**（这是最容易出错的地方，且光看表格看不出来）；
   ② 本期还开着、并且还有门店一家都没报（主管据此去催人）。
   期次关闭后第 ② 条不再亮：那时没报就是没报，红点只会变成永久噪音。
   🔴 v933：**点开过一次就灭**（用户：「当用户点击『本期须知』按钮后，红点应被移除并
      持久保存状态，避免用户再次进入时重复显示」）。这条必须排在两条判据**之前**短路，
      否则面板看过了、红点还在闪，提示就变成了纯噪音。 */
const noticeDot = computed(() => {
  if (noticeSeen.value) return false
  if (noticeBrands.value.some(b => !b.orderable)) return true
  const pr = noticeProgress.value
  return !periodClosed.value && pr.total > 0 && pr.left > 0
})

async function loadBrandWindow(pid, force) {
  const id = Number(pid || 0)
  if (!id) { bwCtx.value = null; bwErr.value = ''; return }
  if (!force && bwForPeriod.value === id && bwCtx.value) return
  bwLoading.value = true
  bwErr.value = ''
  try {
    bwCtx.value = await api('/api/forecast/brand-window?period_id=' + id)
    bwForPeriod.value = id
  } catch (e) {
    /* 取不到就整块按「都能报」显示（后端同样是 fail-open）—— 须知面板不许因为
       一个附加信息把报单这事挡住。 */
    bwCtx.value = null
    bwErr.value = '品牌报单日读取失败'
  } finally {
    bwLoading.value = false
  }
}

function openNotice() {
  noticeOpen.value = true
  /* v933：点开即算「看过」—— 红点当场灭掉并写进 localStorage，刷新 / 下次进来都不再亮。
     放在打开的同时而不是关闭时：用户已经看到内容了，这时红点继续闪只会让人以为漏看了什么。 */
  markNoticeSeen()
  const pid = Number((cross.value.period && cross.value.period.id) || 0)
  if (pid) loadBrandWindow(pid)
}

/* ==== v212（P2-1 + P2-2）：**上一期「按客户」的数量** —— 一个数据源，喂两个功能 ====
   · 用途①「数量格候选」：点进数量格时给「上期这客户订了多少」（P2-1）。
   · 用途②「软警告分级」：本格 vs 上期同格 ⇒ 疑「超放量」/ 疑「漏订」（P2-2）。

   🔴 为什么必须是**按客户**（per store），不能用现成的 `prevMap`：
      `prevMap`（「上期量」列的数据）是**按商品汇总**的（所有客户合计）。拿它去比**单格**数量
      ⇒ 一个客户订 20、而该商品上期 10 个客户共 200 ⇒ 会被判成「严重漏订」，
      整表满屏黄。**逐格比必须用逐格的数**。
      好在不需要改后端也不需要新接口 —— sources 里本来就带 `store` + `qty`
      （见后端 erp_db.py::forecast_submission_summary 的 by_product 段）。

   ⚠️ 失败**静默降级**（prevUnitMap 留空 ⇒ 候选少一类、软警告不亮），绝不 toast 报错：
      这是**增益信息**；新建期次第一次用时它天然为空，报错就是纯噪音。
   ⚠️ 调用处**不 await**：进编辑网格不该为参考数据多等一次往返。 */

const prevUnitMap = ref({})        // { product_id: { 客户名: 上期数量和 } }
const prevUnitsLoaded = ref(false)  // 已尝试加载（含「加载过但为空」）—— 防重复请求
const prevUnitsPeriod = ref('')    // 上期名字，候选/角标文案里要说明「这些数从哪来」
async function loadPrevUnits() {
  if (prevUnitsLoaded.value) return
  const cur = cross.value.period
  if (!cur || !periods.value.length) return
  const sorted = [...periods.value].sort((a, b) => (a.order_start || '').localeCompare(b.order_start || ''))
  const idx = sorted.findIndex(x => Number(x.id) === Number(cur.id))
  const prev = idx > 0 ? sorted[idx - 1] : null
  if (!prev) return
  prevUnitsLoaded.value = true
  try {
    const d = await forecastApproveApi.summary('', prev.order_start || '', prev.order_end || '', prev.id || 0)
    const m = {}
    ;(d.rows || []).forEach(r => {
      const pid = Number(r.product_id) || 0
      if (!pid) return
      const bucket = m[pid] || (m[pid] = {})
      ;(r.sources || []).forEach(s => {
        const name = s.store || s.store_name || '未署名'
        bucket[name] = (bucket[name] || 0) + (parseInt(s.qty) || 0)
      })
    })
    prevUnitMap.value = m
    prevUnitsPeriod.value = prev.name || ''
  } catch (e) { /* 增益信息：静默降级 */ }
}
function prevUnitQty(r, unitName) {
  const b = prevUnitMap.value[Number(r && r.product_id) || 0]
  if (!b) return null
  const v = b[unitName]
  return v == null ? null : v
}

/* ---- v892：P2-1 数量格候选 datalist 已下线 ----
   原实现在数量格上挂 `:list="opt-qty"`，浏览器每次点击/聚焦该格都自动展开一个下拉面板
   （候选 =「上期 96」「本期其它客户填 24（3 个客户）」）。用户 2026-11-14 反馈：
   逐格录数时这个面板反复弹出、压住相邻行，**明确要求删除**。
   ⇒ 这里原有的 qtyCellOptions / qtyOptKey / buildQtyCellOptions / syncQtyCellOptions /
     qtyListFor 全部撤掉；`.vue` 组件 ForecastQtyOptions 同时删除。
   ⚠️ `prevUnitMap` / `loadPrevUnits`（上期同格数量）**保留** —— 它们还供「疑漏订/疑超放量」
      软警告（softOfRow）与 `prevQty` 列使用，与本次删除无关。
   ⚠️ 不要再加回「聚焦即展开」的候选：那是本功能的原始设计，也正是被否掉的那一点。

/* ---- P2-2：软警告分级 —— 「黄 = 疑」 ----
   红框（`cellIssue`）管的是**一定错**：非数字 / 负数 / 非整数 / 超上限 / 条码重复。
   这里管的是**可能错**，两类：
     · `over` 疑超放量：本格 > 0 且 本格 ≥ 上期同格 × overRatio（默认 5 倍）
     · `miss` 疑漏订：上期同格 > 0 而本格 = 0

   🔴 漏订判据**必须带一个前提**：该商品行本期**已经有别的客户填过值**（`rowSum(r) > 0`）。
      否则一进编辑网格（全表数量皆空、视作 0）时，每一格「上期有值」的都会亮黄 ⇒
      满屏黄 = 没人再看。带上前提后语义才对：**这个商品本期确实在报，只是这个客户漏了**。
   ⚠️ 阈值进 `softWarnCfg` 并落 localStorage，**不写死在判据里** ——
      经销商口味不同（有人 3 倍就慌、有人 10 倍才算异常），写死等于每个租户都得改代码。
   ⚠️ 只在**数量格**判。主档数字列（安全库存 / 保质期 / 到货周期…）拿「上期数量」去比
      没有业务含义，判了就是假警报。 */
const SOFTWARN_KEY = () => 'hergent_forecast_softwarn_v1'
const softWarnCfg = reactive({ overOn: true, missOn: true, overRatio: 5 })
try {
  const _sw = JSON.parse(localStorage.getItem(SOFTWARN_KEY()) || 'null')
  if (_sw && typeof _sw === 'object') Object.assign(softWarnCfg, _sw)
} catch (e) { /* 存储不可用：用默认值 */ }
function saveSoftWarnCfg() {
  try {
    localStorage.setItem(SOFTWARN_KEY(), JSON.stringify({
      overOn: softWarnCfg.overOn, missOn: softWarnCfg.missOn, overRatio: softWarnCfg.overRatio,
    }))
  } catch (e) {}
}
function softRatio() { const n = Number(softWarnCfg.overRatio); return n >= 2 ? n : 5 }
/* 🔴 必须是**一次成图的 computed**，不能在单元格里现算 —— 与 `dupBarcodeAt` 同一条理由
   （它的注释里写得很清楚：模板逐格渲染时现扫全表会退化成 O(N²×M)）。
   本页编辑网格量级：428 行 × 21 客户列 ≈ 9k 个数量格；判据里要读「本行本期合计」
   （`rowSum` 本身 O(客户数)）⇒ 现算就是 9k × 21 ≈ 19 万次运算，**每次按键**都会跑一遍。
   成图后：每次变化只扫一遍 rows×units（≈9k 次，快路径下几乎全被 `continue` 跳过），
   模板侧退化为 `Map.get` 的 O(1) 查询。
   ⚠️ 快路径刻意放在最前面：**该行本期一条数量都没填 ⇒ 整行跳过**。
      新建期次进编辑态时这就是绝大多数行的情况（全 0），软警告等于零成本。 */
/* v654：软警告的**行级实现**（唯一算法）。
   原先只有双层全表扫描一份代码（`softAt`），行组件无法复用 —— 若行组件仍调 `cellSoftIssue`
   （读 `softAt.value`），则「任何一格变 ⇒ 全表 Map 换新 ⇒ 所有行重渲染」，拆组件白拆。
   故把判据抽成本纯函数：父级用来组装全表 Map（其他消费方继续用），行组件只算自己那一行。
   ⚠️ 不要在两个地方各写一套判据 —— 阈值/快路径/优先级（over 先于 miss）都只在这里。 */
/* v927：`reportedSet` = 本期**已提交报单的客户名**集合（见 collectReportedStores 注释）。
   🔴 它只约束 `miss`（疑漏订），不约束 `over`（疑超放量）：超放量的前提是「本期有量」，
     而那本身就说明这个客户报过单（或被人手工补录过），不存在"还没报就提示超放量"的噪音。
   ⚠️ 不传（undefined）= 空集合 = 不标任何漏订 —— 宁可少标也不退回满屏，
      这正是用户这次要的方向（误标的代价 >> 漏标）。 */
const EMPTY_REPORTED = new Set()
function softOfRow(r, units, cfg, ratio, prevMap, reportedSet) {
  const m = new Map()   // ui → 'miss' | 'over'
  if (!r || !units.length) return m
  const b = prevMap[Number(r.product_id) || 0]
  if (!b) return m
  const reported = reportedSet || EMPTY_REPORTED
  // 本行本期报单合计 —— 同时是 miss 判据的前提，也是本行的快路径开关
  let rowTotal = 0
  for (let ui = 0; ui < units.length; ui++) rowTotal += parseInt(r.qtyByUnit[units[ui].name]) || 0
  if (rowTotal <= 0) return m
  for (let ui = 0; ui < units.length; ui++) {
    const name = units[ui].name
    const pv = b[name]
    if (pv == null || pv <= 0) continue
    const cur = parseFloat(r.qtyByUnit[name]) || 0
    if (cfg.overOn && cur > 0 && cur >= pv * ratio) m.set(ui, 'over')
    // v927：只有**已提交报单**的客户才谈得上「漏」；没报单的客户报 0 是正常待办，不是漏。
    else if (cfg.missOn && cur === 0 && reported.has(name)) m.set(ui, 'miss')
  }
  return m
}
const softAt = computed(() => {
  const m = new Map()   // `${ri}-${ui}` → 'miss' | 'over'
  if (!softWarnCfg.missOn && !softWarnCfg.overOn) return m
  const rows = cross.value.rows, units = cross.value.units
  if (!rows.length || !units.length) return m
  const ratio = softRatio(), prev = prevUnitMap.value, reported = reportedStores.value
  for (let ri = 0; ri < rows.length; ri++) {
    softOfRow(rows[ri], units, softWarnCfg, ratio, prev, reported)
      .forEach((kind, ui) => m.set(ri + '-' + ui, kind))
  }
  return m
})
function cellSoftIssue(ri, ui) { return softAt.value.get(ri + '-' + ui) || '' }
function cellSoftMsg(ri, ui) {
  const kind = cellSoftIssue(ri, ui)
  if (!kind) return ''
  const r = cross.value.rows[ri]
  const u = cross.value.units[ui]
  if (!r || !u) return ''
  const pv = prevUnitQty(r, u.name) || 0
  const cur = parseFloat(r.qtyByUnit[u.name]) || 0
  const src = prevUnitsPeriod.value ? '「' + prevUnitsPeriod.value + '」' : '上一期'
  if (kind === 'miss') {
    return `疑漏订：${u.name} 本期已提交报单，但这一项还是 0（${src}报了 ${fmt(pv)}）。确认不订可忽略。`
  }
  return `疑超放量：本期 ${fmt(cur)} 是${src}的 ${fmt(pv)} 的 ${(cur / pv).toFixed(1)} 倍，请确认是否促销 / 新增渠道。`
}
function showCellSoft(ri, ui) { const m = cellSoftMsg(ri, ui); if (m) toast(m, 'warn') }
function toggleSoftWarn(which) {
  if (which === 'miss') softWarnCfg.missOn = !softWarnCfg.missOn
  else softWarnCfg.overOn = !softWarnCfg.overOn
  saveSoftWarnCfg()
  closeCtx()
  toast('软警告「' + (which === 'miss' ? '疑漏订（只判已报单的门店）' : '疑超放量') + '」已'
    + ((which === 'miss' ? softWarnCfg.missOn : softWarnCfg.overOn) ? '开启' : '关闭'), 'ok')
}

// P3-4 冻结小计行
/* v656：原 `foot` computed（masterSum/unitSum/qty/amount/suggest）已删 —— v655 起
   冻结小计行的每个单元格都是 ForecastAgg 实例（footMaster/footUnitSum/footQty/
   footAmount/footSuggest…），各自按行扫描；v656 起这些实例统一读 aggTotals 槽位。
   注意它临终读者只剩自己引用的 editTotalQty/editTotalAmount（推送流程仍在用，
   那两个 computed 保留）。 */

// P3-6 行内 sparkline（近 6 期趋势，按需载入）
const showSpark = ref(false)
// v246：口径说明默认收起（降噪）
// v583：改为「鼠标悬停即展开、移开即收起」，去掉「再点 ? 收起」那句提示与点击 toggle。
//   · 按钮与浮层之间隔 6px（浮层 bottom:100% + margin-bottom）⇒ 离开后延迟 220ms 再收，
//     鼠标在这段时间内移进浮层就取消计时，所以能「悬停后进去滚动/复制文字」。
//   · 同时绑 focus/blur：键盘 Tab 到问号也能看；触摸屏没有 hover，点一下同样展开（等同 enter）。
const amtNoteOpen = ref(false)
let amtNoteTimer = 0
function amtNoteEnter () {
  clearTimeout(amtNoteTimer)
  amtNoteOpen.value = true
}
function amtNoteLeave () {
  clearTimeout(amtNoteTimer)
  amtNoteTimer = setTimeout(() => { amtNoteOpen.value = false }, 220)
}
const historyLoading = ref(false)
async function fetchHistory() {
  const cur = cross.value.period
  if (!cur || !periods.value.length) return false
  const sorted = [...periods.value].sort((a, b) => (a.order_start || '').localeCompare(b.order_start || ''))
  const idx = sorted.findIndex(x => Number(x.id) === Number(cur.id))
  const prevs = sorted.slice(Math.max(0, idx - 6), idx)
  if (!prevs.length) return false
  const series = {}
  for (const pp of prevs) {
    const d = await forecastApproveApi.summary('', pp.order_start || '', pp.order_end || '', pp.id || 0)
    ;(d.rows || []).forEach(r => {
      const name = r.product_name || r.name
      const total = (r.sources || []).reduce((s, x) => s + (parseInt(x.qty) || 0), 0)
      if (!series[name]) series[name] = []
      series[name].push(total)
    })
  }
  cross.value.rows.forEach(r => { r.history = series[r.name] || [] })
  return true
}
async function loadHistory() {
  if (!cross.value.period || !periods.value.length) { toast('无可用期次', 'warn'); return }
  historyLoading.value = true
  try {
    const ok = await fetchHistory()
    if (!ok) { toast('不足 6 期历史', 'warn'); return }
    showSpark.value = true
    toast('已载入近 6 期趋势', 'ok')
  } catch (e) { toast('历史载入失败', 'err') }
  finally { historyLoading.value = false }
}
function sparkPoints(r) {
  const a = r.history || []
  if (a.length < 2) return ''
  const w = 84, h = 18, max = Math.max(...a, 1), min = Math.min(...a, 0)
  const span = (max - min) || 1
  return a.map((v, i) => {
    const x = (i / (a.length - 1)) * w
    const y = h - ((v - min) / span) * h
    return x.toFixed(1) + ',' + y.toFixed(1)
  }).join(' ')
}
// 迷你折线按趋势方向着色：末值高于首值→涨(红)，否则→跌(绿)，遵循中国涨跌配色约定
function sparkColor(r) {
  const a = r.history || []
  if (a.length < 2) return 'var(--t2)'
  return a[a.length - 1] >= a[0] ? 'var(--dan)' : 'var(--suc)'
}

// P4-7 批量编辑面板
const batchMode = ref(false)
const batch = ref({ col: '', op: 'mul', val: 0 })
const batchableCols = computed(() => {
  const cols = visibleCols.value.filter(c => c.key !== 'name' && c.edit === 'num').map(c => ({ key: c.key, label: c.label }))
  cross.value.units.forEach(u => cols.push({ key: 'unit:' + u.name, label: u.name }))
  return cols
})
/* 🔴 v377：列轴的本体是**满高**区间 ⇒ 不拦一下，selRange 会把「全部行」交给
   P4-7 批量编辑面板，「选了一列 → 点应用」就变成对全表每一行做乘法 —— 静默的全表改写。
   列轴下只认当前焦点行（真要按列批量改，请用列菜单的「清空选中列」或先选中行）。 */
function selectedRows() {
  if (selAxis.value === 'col') return selected.value.r >= 0 ? [selected.value.r] : []
  if (selRange.value) { const a = []; for (let i = selRange.value.r0; i <= selRange.value.r1; i++) a.push(i); return a }
  if (selected.value.r >= 0) return [selected.value.r]
  return []
}
function applyBatch() {
  const rows = selectedRows()
  if (!rows.length) { toast('请先选中行（Shift+点击 或 拖选）', 'warn'); return }
  const v = parseFloat(batch.value.val) || 0
  snapshot()
  rows.forEach(ri => {
    const r = cross.value.rows[ri]
    if (batch.value.col.startsWith('unit:')) {
      const un = batch.value.col.slice(5)
      const cur = parseInt(r.qtyByUnit[un]) || 0
      r.qtyByUnit[un] = batch.value.op === 'mul' ? Math.round(cur * v) : batch.value.op === 'add' ? cur + v : v
    } else {
      const cur = parseFloat(r[batch.value.col]) || 0
      r[batch.value.col] = batch.value.op === 'mul' ? Math.round(cur * v) : batch.value.op === 'add' ? cur + v : v
    }
  })
  toast('已对 ' + rows.length + ' 行应用', 'ok')
}

// P4-8 版本快照对比：纯逻辑已抽离至 composables/useForecastSnapshot.js（v566）

// P4-9 打印 / PDF
/* v379（P0·E-13 / G-10）：原实现是**假按钮** —— 裸 `window.print()`，把 428 行 × 30 列
   直接交给浏览器：没有分页、没有跨页重复表头、没有横版 ⇒ 打出来是一片乱码。
   而仓内**已有**可打印页基建（`utils/printable.js`，PayrollWorkflow / LossWorkflow / AiHub 在用），
   本页一直没接上。现改走它，并补三件它默认不给、而宽表必须要的东西：
     · 横向 A4（竖版一页塞不下 30 列）
     · 跨页自动重复表头（`thead{display:table-header-group}`）
     · 行内不断页（`break-inside:avoid`）
   ⚠️ 行/列口径与「导出 Excel」「复制整表」**同源**（v703：统一到 `screenRowItems` +
      `screenHeaders`/`screenRowCells`）——屏幕 / 导出 / 打印 / 剪贴板必须是同一份数据，
      否则用户会拿着两份不同的单子去对账。此前打印用的是另一套（缺 4 个汇总列、空格写 0），已一并收口。 */
const PRINT_CSS = `
  /* printable.js 的版式是「单栏文档」（max-width:820px）⇒ 宽表要自己撑开 */
  .doc{max-width:none;padding:var(--sp-5) var(--sp-6);}
  .doc-body table.pg{width:auto;min-width:100%;font-size:var(--fs-xs);}
  .doc-body table.pg th,.doc-body table.pg td{padding:3px var(--sp-h6);white-space:nowrap;border:1px solid var(--bd);}
  .doc-body table.pg thead th{background:var(--bg2);}
  @page{size:A4 landscape;margin:8mm;}
  @media print{
    .doc{padding:0 4mm;}
    .doc-body table.pg{font-size:var(--fs-xs);}
    .doc-body thead{display:table-header-group;}
    .doc-body tr{break-inside:avoid;}
  }
`
function printGrid() {
  const items = screenRowItems()
  if (!items.length) { toast('没有可打印的数据', 'warn'); return }
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const body = '<style>' + PRINT_CSS + '</style>'
    + '<table class="pg"><thead><tr>'
    + screenHeaders().map(h => '<th>' + esc(h) + '</th>').join('')
    + '</tr></thead><tbody>'
    + items.map(it => '<tr>' + screenRowCells(it).map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('')
    + '</tbody></table>'
  const pname = (cross.value.period && cross.value.period.name) || '预报单'
  /* 🔴 打了筛选却不说 = 给用户一张「看着像全部、其实是子集」的单子（拿去对账就出事）。
     只列**生效的筛选名**，不复述条件、不枚举明细（hergent-ui-copy-guard）。
     v703：补上「品牌 / 到货周期 / 唯一值筛选」—— 这三项现在**真的**会让打印内容变少
     （此前打印不跟它们走，所以不写也不误导；同源之后不写就是谎报）。 */
  const filt = []
  if ((filterText.value || findText.value || '').trim()) filt.push('搜索')
  // v666：列筛选可多列并存 ⇒ 说「哪几列」而不是笼统一句「列筛选」（老板拿打印件对账时要能复现）
  if (cfCount()) filt.push('列筛选（' + Object.keys(colFilters.value).map(k => colLabel(colFilters.value[k].key, colFilters.value[k].type, -1)).join('、') + '）')
  if (brandSel.value.length) filt.push('品牌')
  // v673：打印件同样要自证「今日下单」—— 一张看着像全部、其实只是今天该下的单子，拿去对账就出事
  if (todayOnly.value) filt.push('今日下单（' + todayText.value + '）')
  // v956：到货周期档位同理 —— 打印件才是子集却不写，拿去对账就是谎报
  if (cycleSel.value !== 'all') filt.push('到货周期 ' + cycleSelText.value)
  if (factorySel.value !== 'all') filt.push('分厂 ' + factorySelText.value)  // v1020
  if (hideZeroReport.value) filt.push('仅显示有报单')
  openPrintable({
    title: pname + ' · 预报订单汇总表',
    subtitle: `共 ${items.length} 个商品` + (filt.length ? `（已筛选：${filt.join('、')}）` : ''),
    filename: pname + '-预报订单汇总表',
    bodyHtml: body,
  })
}

// P4-10 配方化列方案（租户隔离 + 云端就绪：后端 /api/forecast/column-schemes 下发，localStorage 兜底）
// 列方案（列顺序/可见性）：纯逻辑已抽离至 composables/useForecastSchemes.js（v567）

/* ===== P5 / P6 / P7 下一代增强（前端交付，零后端风险；P6-8/P7-10 后端就绪） ===== */
// P5-1 货损联动告警：短保商品订量明显偏高时提示货损风险
function lossWarn(r) {
  if (!r) return ''
  const exp = Number(r.expiry_days) || 0
  if (exp <= 0) return ''
  const qty = rowSum(r)
  const safety = Number(r.safety_stock) || 0
  if (exp <= 7 && safety > 0 && qty > safety) return 'risk'
  if (exp <= 14 && safety > 0 && qty > safety * 1.5) return 'watch'
  return ''
}
function lossTip(r) {
  const w = lossWarn(r); if (!w) return ''
  return w === 'risk'
    ? `短保(保质期${r.expiry_days}天)且订量 ${rowSum(r)} 超安全库存，货损风险高`
    : `保质期仅${r.expiry_days}天，订量偏高，注意货损`
}

// P5-2 返利行内冲刺提示（复用 rebateGap，填报时前置冲档建议）
const rebatePushOpen = ref(false)
const rebatePushList = ref([])
const rebatePushLoading = ref(false)
async function loadRebatePush() {
  rebatePushLoading.value = true
  try {
    let balances = []
    try { const rb = await forecastApi.rebateGap({ supplier_id: 0, extra_amount: 0 }); balances = rb.balances || [] } catch (e) { balances = [] }
    const list = []
    for (const b of balances) {
      try {
        const r = await forecastApi.rebateGap({ supplier_id: b.supplier_id, extra_amount: 0 })
        const p = r.projection
        if (p && !p.at_max_tier && p.gap_amount > 0) list.push({ supplier: b.supplier_name, pct: p.next_pct, gap: p.gap_amount, extra: p.extra_rebate_estimate || 0 })
      } catch (e) {}
    }
    rebatePushList.value = list
    rebatePushOpen.value = true
  } finally { rebatePushLoading.value = false }
}

// P5-3 MOQ 起订量 + 到货周期（前端 localStorage 配置；行内可编辑，零后端风险）
// MOQ / 到货周期配置：纯逻辑已抽离至 composables/useForecastMoq.js（v567）

// P5-4 季节因子同环比（去年同期基线）：纯逻辑已抽离至 composables/useForecastYoY.js（v567）

// P6-5 提交前 AI 体检（异常行扫描）
const healthOpen = ref(false)
const healthIssues = computed(() => {
  const issues = []
  cross.value.rows.forEach((r, ri) => {
    const qty = rowSum(r)
    const safety = Number(r.safety_stock) || 0
    const hist = r.history || []
    const avg = hist.length ? hist.reduce((s, x) => s + (Number(x) || 0), 0) / hist.length : 0
    if (qty === 0 && avg > 0) issues.push({ ri, sev: 'warn', msg: `「${r.name}」订量 0，但历史均值 ${Math.round(avg)}，可能漏订` })
    if (avg > 0 && qty > avg * 2) issues.push({ ri, sev: 'risk', msg: `「${r.name}」订量 ${qty} 暴涨（均值 ${Math.round(avg)} 的 ${(qty / avg).toFixed(1)}×）` })
    if (avg > 0 && qty > 0 && qty < avg * 0.5) issues.push({ ri, sev: 'warn', msg: `「${r.name}」订量 ${qty} 暴跌（均值 ${Math.round(avg)}）` })
    if (safety > 0 && qty > safety * 3) issues.push({ ri, sev: 'warn', msg: `「${r.name}」订量 ${qty} 超安全库存 3 倍（${safety * 3}），注意积压/货损` })
    const lw = lossWarn(r); if (lw === 'risk') issues.push({ ri, sev: 'risk', msg: `「${r.name}」${lossTip(r)}` })
    const mw = moqWarn(r); if (mw === 'below') issues.push({ ri, sev: 'info', msg: `「${r.name}」未达起订量 ${rowMoq(r)}（当前 ${qty}）` })
  })
  const order = { risk: 0, warn: 1, info: 2 }
  return issues.sort((a, b) => order[a.sev] - order[b.sev])
})
function jumpToRow(ri) {
  const r = cross.value.rows[ri]; if (!r) return
  selectCell(ri, 0); focusCell(ri, 0)
  healthOpen.value = false
  nextTick(() => { const el = document.querySelector(`.edit-tbl [data-r="${ri}"]`); if (el) el.scrollIntoView({ block: 'center' }) })
}

const { notesMap, loadNotes, saveNotes, rowNote, setRowNote, loadCloudNotes, saveCloudNotes } = useCloudNotes(cross)
// 商品名输入框右 padding：仅当该行有右侧告警徽标时按数量预留空间，无徽标行文字可用满整框
function namePadStyle(r) {
  let n = 0
  /* 🔴 v654：`rowWarn(r)` 不带第二参会走 `rowSumOf` → 读全表 `rowSumArr`，
     于是每一行的 render effect 都订阅了全表合计 ⇒ 改一格 ⇒ 294 行全部重渲染
     （实测 rowSumArr 的 294 个订阅者全是行组件 render effect，元凶就是这一行）。
     传本行合计进去，`rowWarn` 就走纯函数分支，依赖收窄到本行。 */
  if (rowWarn(r, rowSum(r))) n++
  if (lossWarn(r)) n++
  if (rtBadge(r)) n++
  if (rowNote(r)) n++
  if (gapSet.value.has(r.product_id)) n++
  if (hsMap[r.product_id] !== undefined && hsMap[r.product_id] < 60) n++
  return n ? `padding-right:${n * 18 + 8}px` : 'padding-right:var(--sp-h6)'
}
// setRowNote 已抽到 src/composables/useCloudNotes.js（唯一实现）

// P6-7 网格内搜索（Ctrl+F 聚焦，回车跳下一匹配）
const findText = ref('')
const findIdx = ref(-1)
const findHits = computed(() => {
  const f = (findText.value || '').trim().toLowerCase(); if (!f) return []
  const out = []
  cross.value.rows.forEach((r, i) => { if (rowMatchText(r, f)) out.push(i) })
  return out
})
function focusFind() { const el = document.getElementById('gridFind'); if (el) el.focus() }
function findNext() {
  if (!findHits.value.length) { toast('无匹配', 'warn'); return }
  findIdx.value = (findIdx.value + 1) % findHits.value.length
  const ri = findHits.value[findIdx.value]
  selectCell(ri, 0); focusCell(ri, 0)
  nextTick(() => { const el = document.querySelector(`.edit-tbl [data-r="${ri}"]`); if (el) el.scrollIntoView({ block: 'center' }) })
}
function onFindKey(e) { if (e.key === 'Enter') { e.preventDefault(); findNext() } }
onMounted(() => { window.addEventListener('keydown', onGlobalFind) })
function onGlobalFind(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && editMode.value) { e.preventDefault(); focusFind() }
}

// 表体全屏：一键展开表体至全屏（视觉与 AI 副驾 .cp-icon-btn 全屏按钮对齐）
const gridFullscreen = ref(false)
// 全屏缩放：按比例放大/缩小汇总表，便于查看数据（仅全屏时显示控制条）
const gridZoom = ref(100)
/* v745：缩放一变，内容总高就按比例变（`scrollHeight` = 未缩放总高 × z）。
   原先的 `scrollTop` 可能已越过新的 max —— 元素自身会被浏览器夹到 max，
   但 `scrollTop.value`（虚拟窗口的唯一起点）还停在旧值 ⇒ 窗口落在内容之外 ⇒ 一屏空白。
   这里跟着夹一次并同步 ref（只在越界时动，不打断正常位置）。 */
watch(gridZoom, () => {
  nextTick(() => {
    const el = scrollEl.value
    if (!el) return
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    if (el.scrollTop > max) el.scrollTop = max
    scrollTop.value = el.scrollTop
  })
  /* v746：缩放会让「一屏铺满需要几行」整屏变化 ⇒ 改单态要跟着补行，
     否则缩到 50% 后首批 24 行只占半屏（与只读态 vsWindow 同源的坑）。 */
  nextTick(() => _topUpEditRowsForZoom())
})
/* v917：原来这里挂着一个「量化合计条高度」的 watch（源 = 列宽/缩放/全屏/切态）。
   垫片方案作废后它没有消费方，一并删除 —— 留着一个只为写死变量的 watch 就是死代码。
   ⚠️ 但那条教训仍然有效：凡是要读 `viewTableW` / `editTableW` 的 watch，**必须**在
      onMounted 里注册（setup 期裸注册会撞 TDZ ⇒ 整页白屏，v884 实测）。 */

function toggleGridFullscreen() {
  gridFullscreen.value = !gridFullscreen.value
  if (!gridFullscreen.value) gridZoom.value = 100
  // v129：全屏层 z-index:1000 会盖住主工具栏，若此时仍开着下拉（面板 fixed/1101、遮罩 1100 都在全屏层之上）
  // 会留一个浮在表体上的孤儿弹层，进出全屏一律先收起。
  _closePopPanes('')
  /* v581：进出全屏时容器高度是**剧变**（内嵌 max-height:72vh ↔ fixed inset:0）。
     虚拟滚动的渲染窗口按 `viewportH` 算，若不重测 · 全屏后仍按内嵌高度算 ⇒
     该渲染的行没渲染、最后一行与合计之间留一片 spacer 空白。
     滚动位置一并归零：旧 scrollTop 对应的是旧视口下的偏移量。 */
  nextTick(() => {
    scrollTop.value = 0
    if (scrollEl.value) { scrollEl.value.scrollTop = 0; viewportH.value = scrollEl.value.clientHeight }
  })
}
function onFsKey(e) { if (e.key === 'Escape' && gridFullscreen.value) gridFullscreen.value = false }
onMounted(() => { window.addEventListener('keydown', onFsKey) })
onBeforeUnmount(() => { window.removeEventListener('keydown', onFsKey) })

/* v602：编辑网格高度**自适应** —— 目标是「表格底边（含那条 17px 横向滚动条）和合计栏
   永远留在视口内」，不必再滚页面去找它们。
   🔴 原实现写死 `max-height:72vh`：它是**相对视口**算的，可表格上方还压着页头 + 主工具栏 +
      视图切换行 + 状态条（实测约 300px）⇒ 913 视口下 657+300 溢出 44px、780 下溢出 81px。
      症状正是「最下几十像素点不到」：横向滚动条和合计栏都在屏幕外，而此刻滚轮滚的是
      **表格自己**（overflow:auto），滚到表格底也不会带动页面 ⇒ 看起来像"滚不动了"。
   🔴 必须用**文档流位置**反推，不能用视觉位置：`wrap.top` 随页面滚动变，直接拿它算会变成
      「滚一点 → 表格长高 → 页面又变高 → 还得滚」的抖动。这里换算成「表格顶距滚动容器内容顶的
      偏移」（off，与滚动位置无关），再由 `innerHeight - 容器顶 - off - 底部占位` 得出可用高度。
   ⚠️ 底部占位**必须按实际几何量**（v606）。原来写死 `22 + 10 = 32`，而真实是
      「合计栏 22 + 间距 16 + 页脚 24 = 62」⇒ 表体多算 30px，页脚下沿被顶到视口外 30px
      （1600×913 实测 sum.bottom=943 > 913），用户以为自己没滚到底，其实是算错了。
      现在把 `wrap` 之后的兄弟节点（含 flex gap 与各自 margin-top）逐个累加，改页脚高度/间距
      不用再回来改这个函数。
   ⚠️ 全屏（`.grid-area.is-fs`）有自己的高度链（fixed inset:0 + max-height:none），
      这里返回 0 = 不写内联 max-height，把控制权交回 CSS。
   ⚠️ 下限 180px：极矮窗口算出来可能只剩一百出头，那样表体只有两三行、比溢出更糟，故兜个底。 */
const editMaxH = ref(0)

/* ── v633：两态共用的高度算术（唯一源） ────────────────────────────────────────
   🔴 问题（真机实测，1600 宽）：查看态 `.cross-viewport` 写死 `max-height: calc(72vh + 119px)`
      （119 是 v628 撤冲刺激卡省下的补偿），而编辑态是按视口精确算的「恰好填满」。
      数学上「不溢出」要满足 `上方 + (0.72H + 119) + 下方 <= H` ⇒ **H >= 1539px**，
      也就是**任何真实视口都溢出**：850 高溢出 193、954 溢出 154、1080 溢出 129。
      后果两条：
        ① 看表必须滚动才看得到合计栏/页脚（而此表自己 overflow:auto，滚轮滚的是表格，像"滚不动"）；
        ② 进出编辑态表体从 731/897 掉到 480/580 —— 用户说的"跳来跳去"就是这个（实测差 251px）。
      ⇒ 查看态改用与编辑态**同一套**算法后，差值只剩编辑控制组那一行（约 36~58px）。
   ⚠️ 为什么查看态原来不能照抄这套：查看态页面**会滚动**，而 `max-height` 反过来影响内容总高
      ⇒ 有「滚一点 → 表格长高 → 页面变高」的循环风险。本实现的 off 用**文档流位置**
      （`wrap.top + scrollTop - 容器顶`，与滚动位置无关）换算，且**只在 resize / 布局变化时重算**、
      不挂 scroll ⇒ 不会抖。同理 `.cross-viewport` 的 CSS 兜底值保留，首帧 JS 未跑到时仍有条。
   ⚠️ 全屏时两者都返回 0 = 不写内联，控制权交回 CSS（`max-height:none`）。 */
const viewMaxH = ref(0)

/** 表体**下方**的真实占位：其后每个兄弟的高度 + flex gap + 该兄弟自己的 margin-top。
 *  （合计栏用 margin-top:-10 与表体接合 ⇒ 必须带 margin，不能只加高度。v606 教训） */
function _belowSpan(wrap) {
  const area = wrap.closest('.grid-area')
  let below = 0
  if (area) {
    const kids = [...area.children]
    const gap = parseFloat(getComputedStyle(area).rowGap) || 0
    const idx = kids.indexOf(wrap)
    /* v667：`idx < 0` 说明 wrap 不是 `.grid-area` 的直接子（被中间容器包着）——
       此时整段兄弟累加无意义，落到下面的 32px 兜底，不要拿"全部 children"去凑数。 */
    if (idx >= 0) {
      for (const el of kids.slice(idx + 1)) {
        const cs = getComputedStyle(el)
        below += gap + (parseFloat(cs.marginTop) || 0) + el.getBoundingClientRect().height
      }
    }
  }
  return below || 32          // 兜底：拿不到 .grid-area 时退回旧口径
}

/** 表体顶距滚动容器**内容顶**的偏移（与滚动位置无关）＋ 容器顶的视口坐标 */
function _offsetInScrollHost(wrap) {
  const vw = wrap.closest('.view-wrap')
  if (!vw) return { off: wrap.getBoundingClientRect().top, vwTop: 0 }
  return { off: wrap.getBoundingClientRect().top + vw.scrollTop - vw.getBoundingClientRect().top,
    vwTop: vw.getBoundingClientRect().top }
}

/** 公共算式：视口高 - 容器顶 - 表体偏移 - 下方占位 - 选区状态条 - 2px 余量 */
function _availHeight(wrap, min = 180) {
  const { off, vwTop } = _offsetInScrollHost(wrap)
  /* 选区状态条只存在于编辑态（查看态没有这元素）。判据用「编辑网格在不在」而不是外层类名 ——
     `.is-editing` 这个类在本页并不存在，写它等于恒 false（静默失效）。 */
  const stat = document.querySelector('.edit-grid-wrap') ? document.querySelector('.sel-stat') : null
  const statH = stat ? stat.getBoundingClientRect().height + 6 : 0
  return Math.max(min, Math.floor(window.innerHeight - vwTop - off - _belowSpan(wrap) - statH - 2))
}

function _applyEditHeight(wrap) {
  editMaxH.value = _availHeight(wrap)
  /* v746：高度一量到就把编辑网格补到铺满（见 `_topUpEditRowsForZoom` 注释）。 */
  _topUpEditRowsForZoom()
}

function _applyViewHeight(wrap) {
  viewMaxH.value = _availHeight(wrap, 200)
}

function recalcEditHeight() {
  if (gridFullscreen.value) { editMaxH.value = 0; return }
  const wrap = document.querySelector('.edit-grid-wrap')
  if (!wrap) { editMaxH.value = 0; return }
  _applyEditHeight(wrap)
}

function recalcViewHeight() {
  if (gridFullscreen.value) { viewMaxH.value = 0; return }
  /* 🔴 找不到 `.cross-viewport`（＝此刻在编辑态，它被 v-if 卸载）时**保留上次的值**，不要清零：
     清零 ⇒ 退出编辑态那一帧先用 CSS 兜底的 `72vh+119`（≈ 897），下一帧再跳到真值（≈ 580）
     ⇒ 用户每次「取消/保存」回来都会看到表格先撑高再塌一下，正是要消灭的跳变。
     保留上个值等于「用进入编辑前的高度」—— 布局没变，那就是对的。 */
  const wrap = document.querySelector('.cross-viewport')
  if (!wrap) return
  _applyViewHeight(wrap)
}

/** 两态的**唯一重算入口** —— 任何调用点都调它，别只调其中一个
 *  （只重算一态 ⇒ 切态时另一半用旧值，跳变反而更明显） */
function recalcHeights() { recalcViewHeight(); recalcEditHeight() }
onMounted(() => {
  window.addEventListener('resize', recalcHeights)
  nextTick(() => recalcHeights())
})
onBeforeUnmount(() => window.removeEventListener('resize', recalcHeights))
/* 切态后重算**两态**：进编辑态时 `.cross-viewport` 被卸载（viewMaxH 归 0 无害），
   退回来时它重新挂载、需要立刻拿到正确上限 —— 否则回来那一帧先用 CSS 兜底的 72vh+119，
   下一帧再跳小，用户看到的正是「进出编辑态表格跳一下」。 */
watch(editMode, (v) => { nextTick(() => { recalcHeights(); requestAnimationFrame(recalcHeights) }) })
watch(gridFullscreen, () => nextTick(() => recalcHeights()))
/* v667（B 线并入）：视图切换 —— `.cross-area` 是 v-if，切走再回来时表体曾不在 DOM 里，
   不重算就会沿用上一次的旧上限。
   ⚠️ v912：逐单补录下线后 `.cross-area` **恒在**（`viewMode` 恒 'cross'、零赋值点），
      这个 watch **永远不会触发**。刻意保留不删 —— 它是「视图切换需要重新量高度」这个事实的
      唯一记录点，将来若恢复多视图可直接复用；删了没有任何收益，反而会让下一个人重踩同一个坑。 */
watch(viewMode, () => nextTick(() => recalcHeights()))
/* v667（B 线并入）：查看态数据从骨架换成真表格后才量得到高度（骨架期间 `.cross-viewport`
   不在 DOM 里，量出来是 0 ⇒ 内联 max-height 缺失、表格按 72vh 兜底）。 */
watch(crossLoading, () => nextTick(() => requestAnimationFrame(recalcHeights)))
/* 三个筛选开关会让工具行的徽标出现/消失 ⇒ `.grid-ctl-row` 可能 flex-wrap 折成两行 ⇒
   表格整体下移 32px。`nextTick` 时 flex 还没重排完，必须再等一帧 rAF 才是最终几何。 */
watch([hideZeroReport, showAllProducts], () => {
  nextTick(() => requestAnimationFrame(recalcHeights))
})
/* 审批状态徽标（「已确认 · 审批人」/「待审核」）是接口回来的，晚到 ⇒ 主工具栏可能从单行变两行
   （62 → 100）⇒ 表体上方多 38px。不重算就会多露一截到屏幕外。 */
watch(confirmInfo, () => { nextTick(() => requestAnimationFrame(recalcHeights)) })
/* 期次/数据到达后表体上方才会出现「状态条」一类的行；行数变化是它落地的信号 */
watch(() => cross.value.rows.length, () => { nextTick(() => requestAnimationFrame(recalcHeights)) })
/* 选区统计条的出现/消失改变底部占位。只在「有↔无」翻转时重算 ——
   挂到 selRange 本身会在拖选过程中每帧改 max-height，抖得没法看。 */
watch(() => !!selRange.value, () => { nextTick(() => recalcHeights()) })

/* P2-⑬ 键盘可达性快捷键（与 Esc 退出全屏一起构成键盘操作层）：
   · Ctrl/Cmd+S → 保存（编辑态下；即使用户焦点在输入框也允许，避免「点了没存」焦虑）；
   · [ / ] → 切换上一/下一期次（仅只读态、且焦点不在输入控件时，避免与正常输入冲突）。
   ⚠️ 与既有 onGlobalFind(Ctrl/Cmd+F) 共存：二者绑定在同一 window keydown，互不重叠。 */
function onKbdShortcuts(e) {
  const ae = document.activeElement
  const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    if (editMode.value) { e.preventDefault(); saveEdits() }
    return
  }
  if (!typing && !editMode.value && (e.key === '[' || e.key === ']')) {
    const sorted = [...(periods.value || [])].sort((a, b) => (a.order_start || '').localeCompare(b.order_start || ''))
    if (!sorted.length) return
    const idx = sorted.findIndex(x => Number(x.id) === Number(curPeriod.value))
    const ni = e.key === '[' ? idx - 1 : idx + 1
    if (ni >= 0 && ni < sorted.length) { e.preventDefault(); gotoPeriod(sorted[ni].id) }
  }
}
onMounted(() => { window.addEventListener('keydown', onKbdShortcuts) })
onBeforeUnmount(() => { window.removeEventListener('keydown', onKbdShortcuts) })

/* v209：全屏态把「改单 / 编辑组」搬进表格工具行后，**主工具栏那一份必须让位**。
   不让位也能用（全屏层是不透明 fixed 且 z-index:1000，会把它整条盖住），但会留下两份 DOM：
   被盖住的那份仍在 Tab 序里、屏幕阅读器也会读两遍 —— 同一个按钮出现两次。
   🔴 **让位判据必须与「全屏层此刻真的挂在屏幕上」严格同源**，即模板里那条 v-if 链
      `crossLoading → !editMode → 编辑态` 中真正渲染 .grid-area 的那两支。
      漏掉 `!crossLoading` 会造出**死按钮**：重新加载期间 .grid-area 整块被骨架替换、全屏层随之消失，
      此时若主工具栏那份已经让位，屏幕上就一个「改单」都没有 —— 点了没反应，且**不报任何错**。
      （这类「一个状态两种含义」的失效形态在本项目已多次复现，故此处显式写死三条件。）
   ⚠️ viewMode 也留在判据里（v912 起恒为 'cross'、零赋值点 ⇒ 该项恒真）。
      历史上它是必要的：逐单补录视图下表格工具行不在 DOM 中，若那时仍让位就是无入口。
      视图下线后这条已无判别力，但**保留不删** —— 它保证「表格工具行是否存在于 DOM」
      这个前提被人改动时，这里不会静默失效（宁可多一道恒真判据，也不要少一道真判据）。 */
const fsRowHosting = computed(() => gridFullscreen.value && viewMode.value === 'cross' && !crossLoading.value)

// P6-8 企微/飞书推送快照（后端就绪 /api/forecast/push；失败降级复制）
const pushing = ref(false)
async function pushForecast() {
  const p = cross.value.period; if (!p) { toast('请先选定期次', 'warn'); return }
  const riskN = healthIssues.value.filter(x => x.sev === 'risk').length
  // v187：金额口径改为与全站「报单金额 = 最终下单(箱) × 单价(进价/箱)」同源（原为分销价 × 合计），标签同步自证。
  // v189：原写「总箱 ${editTotalQty}」—— editTotalQty 是 Σ各报单单元数量（**小单位**），
  //   标签「箱」是错的（同「规格 ≠ 1 时件数错」同一个病）。推送是给审批人看的一句话，
  //   口径必须自证：改标「合计(箱)」并用箱口径 editTotalBoxes（= Σ(行小单位 ÷ 行规格)）。
  // v207：箱数改走 fmtBox —— 它可能是**小数**（如 0.125），`${数字}` 直接插值位数不可控。
  const summary = `【预报单待审批】${p.name}\n商品 ${liveRows.value.length} 个 · 合计(箱) ${fmtBox(editTotalBoxes.value)} · 下单金额(进价) ¥${fmt(editTotalAmount.value)}\n风险项 ${riskN} 条 · 生成于 ${new Date().toLocaleString()}`
  pushing.value = true
  try {
    await forecastApi.push({ period: p.name, summary, total_sku: cross.value.rows.length, total_qty: editTotalQty.value, total_amount: editTotalAmount.value })
    toast('已推送审批通知', 'ok')
  } catch (e) {
    try { await navigator.clipboard.writeText(summary) } catch (e2) {}
    toast('已复制审批摘要到剪贴板', 'warn')
  } finally { pushing.value = false }
}

/* v605：P7-9 那套「大数据分页视图」已整块删除（pagingOn / pageSize / curPage / totalPages /
   pageGo / pageReset）。它靠 `v-show` 隐藏非当前页的行，DOM 节点数并不减少，只省 paint，
   却让「改单要先翻页」成为默认体验 ⇒ 用户直接要求去掉。现在进改单一律全量可见。 */

/* ============================================================
   P8 / P9 / P10 下一代增强（2026-08-23 端到端落地）
   ============================================================ */

// P8-1 下单说明文档（汇总体检+货损+MOQ，一键推送审批）
const suggestBookOpen = ref(false)
const suggestBookText = ref('')
const suggestBookLoading = ref(false)
function buildSuggestBook() {
  const p = cross.value.period
  const risk = healthIssues.value.filter(x => x.sev === 'risk')
  const warn = healthIssues.value.filter(x => x.sev === 'warn')
  const top = healthIssues.value.slice(0, 6).map(x => '· ' + x.msg).join('\n')
  let t = `【${p ? p.name : '本期'} 订货下单说明】\n`
  t += `共 ${liveRows.value.length} 个商品，合计(箱) ${fmtBox(editTotalBoxes.value)}，下单金额(进价) ¥${fmt(editTotalAmount.value)}\n`
  if (!healthIssues.value.length) t += '体检：未发现明显异常，可放心定稿。\n'
  else {
    t += `风险提示（${risk.length} 项高危 / ${warn.length} 项注意）：\n${top}\n`
  }
  const lossN = cross.value.rows.filter(r => lossWarn(r) === 'risk').length
  if (lossN) t += `货损：${lossN} 个短保商品订量超安全库存，建议下调或加快周转。\n`
  const moqN = cross.value.rows.filter(r => moqWarn(r) === 'below').length
  if (moqN) t += `起订量：${moqN} 个商品未达起订量，建议凑单或调起订量。\n`
  t += '\n（系统建议，最终以人定稿为准）'
  return t
}
function genSuggestBook() {
  suggestBookLoading.value = true
  suggestBookText.value = buildSuggestBook()
  suggestBookLoading.value = false
  suggestBookOpen.value = true
}
async function sendSuggestBook() {
  const p = cross.value.period; if (!p) return
  pushing.value = true
  try {
    await forecastApi.push({ period: p.name, message: suggestBookText.value, summary: suggestBookText.value,
      total_sku: cross.value.rows.length, total_qty: editTotalQty.value, total_amount: editTotalAmount.value })
    toast('下单说明已推送审批', 'ok')
  } catch (e) {
    try { await navigator.clipboard.writeText(suggestBookText.value) } catch (e2) {}
    toast('已复制下单说明到剪贴板', 'warn')
  } finally { pushing.value = false }
}

// P8-2 接实时库存的临期/缺货预警（后端 inventory 批次+到期）
const rtWarnMap = reactive({})
const rtWarnOpen = ref(false)
const rtWarnLoading = ref(false)
async function loadRealtimeWarn() {
  rtWarnLoading.value = true
  try {
    const p = cross.value.period
    const r = await forecastApi.realtimeWarn(p ? p.id : 0)
    const m = {}
    ;(r.items || []).forEach(it => { m[it.product_id] = it })
    Object.keys(rtWarnMap).forEach(k => delete rtWarnMap[k])
    Object.assign(rtWarnMap, m)
    if ((r.items || []).length) rtWarnOpen.value = true
  } catch (e) {} finally { rtWarnLoading.value = false }
}
function rtWarn(r) { return rtWarnMap[r.product_id] || null }
function rtBadge(r) { const w = rtWarn(r); return w ? w.warn : '' }
function rtBadgeTip(r) { const w = rtWarn(r); return w ? w.msg : '' }

// P8-3 预测准确率追踪（上期预报 vs 实际销量）
const accOpen = ref(false)
const accData = ref(null)
const accLoading = ref(false)
async function loadAccuracy() {
  accLoading.value = true
  try {
    const p = cross.value.period
    const r = await forecastApi.accuracyByPeriod(p ? p.id : 0)
    accData.value = r; accOpen.value = true
  } catch (e) { toast('预报准确率载入失败', 'err') } finally { accLoading.value = false }
}

const { subStatus, subBy, subAt, subReason, subOpen, SUB_LABEL, loadSubmission, doSubmit, doApprove, doReject, doRevise } = useForecastApproval(cross)
const { snaps, snapCompare, loadSnaps, saveSnap, diffSnap, cellDiff, exportDiffXlsx } = useForecastSnapshot(cross, clone)
const { showMoq, loadMoq, rowMoq, moqWarn, syncMoq } = useForecastMoq(cross, rowSumOf)
const { yoyOn, loadYoY, yoyQty, yoyPct } = useForecastYoY(cross, periods)
const { schemes, schemeName, schemeSaveName, loadSchemes, saveScheme, applyScheme, delScheme } = useForecastSchemes(clone, colOrder, colVis, _persistCols)

// P9-5 云端共享批注（多人共享，localStorage 兜底）
// 云端共享批注 loadCloudNotes / saveCloudNotes 已抽到 src/composables/useCloudNotes.js（唯一实现）

// P9-6 改动留痕审计（per period 追加）→ v166 更名「修改日志」：加修改人 + 交还全局操作
const trailOpen = ref(false)
const auditTrail = ref([])
const auditGlobal = ref([])       // 与期次无关的全局操作（后端 audit:0）
const auditTrailLoading = ref(false)   // v945：保留加载态标志（原面板未用，弹窗沿用）

/* v945：规范化成公共日志弹窗的行契约。
   本期在前（新→旧由后端保证），全局操作随后、事件加「全局·」区分；
   前端构建号作为末行「系统信息」保留 —— 它是部署后排障唯一能一眼确认浏览器
   是否跑着最新代码的入口，不能因为换弹窗而丢掉。 */
const auditRows = computed(() => {
  const toRow = (a, global) => ({
    who: a.by || '系统',
    at: fmtAuditAt(a.at),
    event: (global ? '全局·' : '') + auditActionLabel(a.action),
    detail: a.detail || ''
  })
  const rows = (auditTrail.value || []).map(a => toRow(a, false))
  for (const a of (auditGlobal.value || [])) rows.push(toRow(a, true))
  rows.push({ who: '系统', at: '—', event: '系统信息', detail: '前端构建号 ' + hgBuild })
  return rows
})

// 动作码 → 业务话术：raw 的 'submission.revise' 这类点号码对非技术老板没有意义
const AUDIT_ACTION_LABEL = {
  save_changes: '保存汇总表', import: '导入', adopt: '确认定稿', change: '修改',
  'submission.submit': '提交审批', 'submission.approve': '审批通过',
  'submission.reject': '审批驳回', 'submission.revise': '退回修改',
  factory_price_gate: '进价闸门', connector_writeback: '回写ERP',
  purchase_order_push: '推送采购单', intervention: '异常处置',
  hermes_analyze: 'AI根因分析', period_close: '关闭期次', period_delete: '删除期次',
  period_update: '修改期次',
  // v184：复制期次（新建 + 只带商品清单）/ 把某期清单填入已有期次
  period_copy: '复制期次', period_seed: '复制商品清单',
  // v213-B1：并发冲突下用户明确选择「用我这份覆盖」—— 事后有人问「我的数怎么没了」时，
  //   这一条要能一眼看出是**有意识的覆盖**，而不是一条普通保存记录（见 conflictOverride）
  conflict_override: '覆盖并发改动',
}
function auditActionLabel(a) { return AUDIT_ACTION_LABEL[a] || a || '修改' }
function fmtAuditAt(s) { return String(s || '').replace('T', ' ').slice(0, 16) }

async function loadAuditLog() {
  try {
    const p = cross.value.period
    if (!p) { auditTrail.value = []; auditGlobal.value = []; return }
    const r = await forecastApi.auditGet(p.id)
    auditTrail.value = r.items || []
    auditGlobal.value = r.global_items || []
  } catch (e) {}
}
function toggleTrail() {
  trailOpen.value = !trailOpen.value
  if (trailOpen.value) loadAuditLog()   // 打开即刷新：别人刚做的改动要当场看得见
}
async function recordAudit(action, detail, ref_id = '') {
  const p = cross.value.period; if (!p) return
  try {
    await forecastApi.auditPost({ period_id: p.id, action, detail, ref_id })
    /* v208：只在**面板开着**时刷新列表。
       原实现每次记录都无条件 `loadAuditLog()`（白搭一次往返），而保存路径上用户根本看不见
       —— 打开面板时 toggleTrail 本就会拉一次，不依赖这里。 */
    if (trailOpen.value) await loadAuditLog()
  } catch (e) {
    /* v208：**不再完全静默**。用户要求「每次修改都需记录并体现在修改日志中」，
       原来连失败都不留任何痕迹 ⇒ 日志静默少一条，用户只会觉得"我明明改过"。
       仍然**不阻断业务**（保存照常成功），只留一条告警供排查。 */
    console.warn('[forecast] 修改日志写入失败：', e)
  }
}

// P10-7 配方行业模板库（成功客户 recipe 一键套用，护城河变现）
const tmplOpen = ref(false)
const tmplList = ref([])
const tmplLoading = ref(false)
const tmplName = ref(''); const tmplIndustry = ref(''); const tmplDesc = ref('')
async function loadTemplates() {
  tmplLoading.value = true
  try { const r = await forecastApi.recipeTemplatesGet(); tmplList.value = r.templates || []; tmplOpen.value = true }
  catch (e) { toast('模板载入失败', 'err') } finally { tmplLoading.value = false }
}
async function saveTemplate() {
  if (!tmplName.value) { toast('请填写模板名', 'warn'); return }
  const recipes = JSON.parse(JSON.stringify(suggestRecipes.value || []))
  tmplList.value.push({ name: tmplName.value, industry: tmplIndustry.value, desc: tmplDesc.value, recipes })
  try { await forecastApi.recipeTemplatesPut({ templates: tmplList.value }); toast('已存为行业模板', 'ok') }
  catch (e) { toast('模板存储失败', 'err') }
}
function applyTemplate(t) {
  suggestRecipes.value = JSON.parse(JSON.stringify(t.recipes || []))
  if (t.recipes && t.recipes.length) { recipePick.value = t.recipes[0].name; applySuggestRecipe(t.recipes[0].name) }
  toast(`已套用模板「${t.name}」`, 'ok')
}

// P10-8 经营看板 BI（货损/返利/工资/预报 轻量聚合）
const biOpen = ref(false)
const biData = ref(null)
const biLoading = ref(false)
async function loadBI() {
  biLoading.value = true
  try { const p = cross.value.period; const r = await forecastApi.biSummary(p ? p.id : 0); biData.value = r; biOpen.value = true }
  catch (e) { toast('看板载入失败', 'err') } finally { biLoading.value = false }
}

// P10-9 连接器回写（审批通过后，经畅捷通/金蝶/舟谱回写 ERP；战略：回写走连接器不自研）
const writebackLoading = ref(false)
async function doWriteback() {
  const p = cross.value.period; if (!p) return
  if (subStatus.value !== 'approved') { toast('需先审批通过再回写 ERP', 'warn'); return }
  writebackLoading.value = true
  try {
    // v661：下单/回写载荷必须与界面显示的「最终量」一致（门店列已含分摊）
    const items = cross.value.rows.map(r => ({ product_id: r.product_id, name: r.name, qty: rowSumAll(r) }))
    const r = await forecastApi.connectorWriteback({ period_id: p.id, connector: 'kingdee', items })
    if (r.soft_fail) toast('连接器未配置（已留痕），需配置 DataSourceAdapter', 'warn')
    else toast('已回写 ERP', 'ok')
  } catch (e) { toast('回写失败', 'err') } finally { writebackLoading.value = false }
}

// P10-10 小程序审批契约（复用审批状态机；此处仅给信息面板，契约见交付文档）
const miniOpen = ref(false)
const openGroup = ref(null)
const advToolsOpen = ref(false)   // 高级工具抽屉（编辑模式下收起/展开 4 个分组 + 审批/推送/打印）
const exportMenuOpen = ref(false)  // ★导出统一菜单：全部/选中行/差异 收进一个下拉，主栏只留一个「导出」
// 主工具栏弹层（高级）改为 Teleport+fixed，脱离 .toolbar{overflow:auto} 裁切；用触发按钮坐标定位
/* v705（两线同源修复，A 线 v678 / B 线 v704）：多一个 maxHeight —— 视野装不下面板时，positionTbPop 把它钳到可用空间（超出内部滚动），
   否则矮视口下面板会盖住自己的触发按钮（面板层级已在按钮之上）。空串 ⇒ Vue 移除该属性 ⇒
   .brand-pop 的 62vh / .batch-pop 的 70vh 等 CSS 限制照旧生效，不会互相打架。 */
const popStyle = reactive({ top: '0px', left: '0px', maxHeight: '' })
const advBtn = ref(null)
const exportBtn = ref(null)
// 品牌筛选下拉
const brandBtn = ref(null)
const brandPopOpen = ref(false)
// 工具行「新增客户」下拉（v170）：从表头那一格迁来的入口，参与同一套弹层互斥
const addColBtn = ref(null)
const addColPopOpen = ref(false)
/* v615：序列表头的选行 → 工具栏「批量操作」下拉。与品牌/复制/新增客户共用同一套
   popStyle 定位 + .pop-overlay 互斥（新开一个弹层不该发明第二套定位代码）。 */
const batchBtn = ref(null)
const batchMenuOpen = ref(false)
const addColName = ref('')
const addColInput = ref(null)
// 主工具栏各下拉互斥：只允许同时开一个（共享 popStyle 定位 + 一个透明遮罩）。
// 触发按钮已提层(z1101 > overlay z1100，v678 起；此前 1120)，弹层开着时可直接点其它触发按钮做互斥切换，
// 避免用户“先选品牌、再点复制报单”时第一次点击被遮罩吃掉（只关面板不开新面板）。
function _closePopPanes(except) {
  if (except !== 'adv') advToolsOpen.value = false
  if (except !== 'export') exportMenuOpen.value = false
  if (except !== 'brand') brandPopOpen.value = false
  if (except !== 'cycle') cyclePopOpen.value = false   // v956：到货周期独立筛选，与品牌/复制同一套互斥
  if (except !== 'factory') factoryPopOpen.value = false  // v1020：分厂独立筛选，同一套互斥
  if (except !== 'copy') copyMenuOpen.value = false
  if (except !== 'addcol') addColPopOpen.value = false
  if (except !== 'batch') batchMenuOpen.value = false
  if (except !== 'round') roundPopOpen.value = false   // v918：取整下拉（面板在本页顶部）
  if (except !== 'shelf') shelfOpen.value = false       // v1023：小程序上架面板（模态框，与各下拉同一套互斥）
}
/* v615：「批量操作」下拉。面板高度（两条动作 + 说明）约 220px，positionTbPop 的 estH=320
   对它偏保守，但只影响「下方空间不足时翻到按钮上方」的判断点 —— 宁可早翻，不压出视口。 */
function toggleBatchMenu() {
  const open = !batchMenuOpen.value
  _closePopPanes(open ? 'batch' : '')
  batchMenuOpen.value = open
  if (open) nextTick(() => positionTbPop(batchBtn.value))
}
function toggleBrandPop() {
  const open = !brandPopOpen.value
  _closePopPanes(open ? 'brand' : '')
  brandPopOpen.value = open
  if (open) nextTick(() => positionTbPop(brandBtn.value))
}
/* v1021：「复制报单」不再是贴着按钮的小下拉，而是**居中清单模态框**（见模板 .qc-modal）。
   因此这里不再调 positionTbPop()；改为每次打开都重置状态（D1 不持久化 / C 默认仅今日下单）——
   绝不把上一次的打勾和开关带到这一次，否则隔天打开会误以为「下过了」。 */
const copyBtn = ref(null)
const copyMenuOpen = ref(false)
function toggleCopyMenu() {
  const open = !copyMenuOpen.value
  _closePopPanes(open ? 'copy' : '')
  copyMenuOpen.value = open
  if (open) resetQuickState()
}
// 工具行「新增客户」下拉（v170）—— 与品牌/复制报单共用同一套定位(positionTbPop)与互斥
function toggleAddColPop() {
  const open = !addColPopOpen.value
  _closePopPanes(open ? 'addcol' : '')
  addColPopOpen.value = open
  if (open) {
    nextTick(() => {
      positionTbPop(addColBtn.value)
      // 面板 Teleport 到 body，开面板即聚焦，用户可直接敲名字回车
      const el = addColInput.value || document.querySelector('.addcol-pop .ac-input')
      if (el) el.focus()
    })
  } else {
    addColName.value = ''
  }
}
function confirmAddCol() {
  const v = addColName.value.trim()
  if (!v) return
  // 重名时 addUnit 已给 toast，此处刻意**不关面板**，让用户直接改名字重试
  if (addUnit(v)) {
    addColName.value = ''
    addColPopOpen.value = false
  }
}
// 复制只针对「本期期次」（不按报单单元列拆选）
const copyUnitName = computed(() => (cross.value.period && cross.value.period.name) ? cross.value.period.name : (cross.value.units && cross.value.units[0] ? cross.value.units[0].name : '本期'))

/* v616：与 copyCodes/copyQty 共用同一份取行逻辑 —— 面板上写的「共 N 个」必须等于
   实际复制的条数，否则用户拿着 N 去核对厂家系统，差一条就要重来。 */
const copyCount = computed(() => copyRows().length)
function doCopyCodes() { copyMenuOpen.value = false; copyCodes() }
function doCopyQty() { copyMenuOpen.value = false; copyQty() }
function positionTbPop(btnEl) {
  if (!btnEl) return
  const r = btnEl.getBoundingClientRect()
  /* v705（两线同源修复，A 线 v678 / B 线 v704）：宽高一律**实测**，不再估。
     旧实现写死 w=240 / estH=320，而导出面板实测 242×356：
       ① 宽差 2px ⇒ 面板右缘比按钮多出 2px；
       ② 高差 36px 更要命 —— 下方空间不足时翻到按钮上方，`r.top - estH - 6` 会让面板底部
          侵入按钮约 30px。**面板层级已被提到触发按钮之上**（见 .tb-pop 注释），于是翻转后面板
          盖住自己的触发器：看不到"正开着"的反馈，也点不到它来关闭（只剩点遮罩一条路）。
     调用点在 nextTick 里，面板此时已挂载，直接量即可；量不到（理论上不会）才退回保守估值。 */
  const panel = document.querySelector('.tb-pop-panel')
  const pw = panel ? Math.ceil(panel.getBoundingClientRect().width) : 0
  const ph = panel ? Math.ceil(panel.getBoundingClientRect().height) : 0
  const w = pw > 0 ? pw : 240
  const estH = ph > 0 ? ph : 360
  let left = r.right - w
  if (left < 8) left = 8
  /* v705（两线同源修复，A 线 v678 / B 线 v704）：方向改成「**选空间更大的一侧**」，并把面板高度钳制在那一侧的空间内。
     旧逻辑是「下方放不下就翻上去」，在矮视口（实测高 420）会翻车：
       上方空间只有 r.top-8 ≈ 110，而面板 356 ⇒ 强制 top=8 后，面板底部 364 **盖住按钮**
       （按钮 top 118）。面板层级已被提到按钮之上 ⇒ 面板把自己的触发器吃掉了：
       看不见"正开着"，也点不到它关闭，只剩点遮罩一条路。
     现在：哪边空间大就放哪边；面板 max-height 钳到该侧空间（超出则内部滚动，见 .tb-pop-panel）。
     ⇒ 恒等式：面板的矩形永远不与触发按钮重叠（这是判据，探针在 640 / 420 两档视口各验一次）。 */
  const GAP = 6, PAD = 8
  const spaceBelow = window.innerHeight - r.bottom - GAP - PAD
  const spaceAbove = r.top - GAP - PAD
  const putBelow = spaceBelow >= estH || spaceBelow >= spaceAbove   // 放得下就放下方；放不下则挑空间大的那侧
  const space = putBelow ? spaceBelow : spaceAbove
  const top = putBelow ? r.bottom + GAP : Math.max(PAD, r.top - Math.min(estH, space) - GAP)
  // 只在**装不下**时才写 max-height（空串 ⇒ Vue 移除该声明，CSS 里的 62vh 等仍然生效）
  popStyle.maxHeight = estH > space ? Math.max(80, space) + 'px' : ''
  popStyle.top = top + 'px'
  popStyle.left = left + 'px'
}
// 工具栏弹层互斥开关（2026-09-12：'period' 分支已随「⋯」菜单移除，现仅 adv / export 两个触发器）
function toggleTbPop(which) {
  const open = which === 'adv' ? !advToolsOpen.value : !exportMenuOpen.value
  _closePopPanes(open ? which : '')
  if (which === 'adv') {
    advToolsOpen.value = open
    if (open) nextTick(() => positionTbPop(advBtn.value))
  } else {
    exportMenuOpen.value = open
    if (open) nextTick(() => positionTbPop(exportBtn.value))
  }
}

/* ================= P11-P13 第四轮增强 ================= */

// ---------- P11-1 数据缺口补录（缺批次/到期） ----------
const gapOpen = ref(false)
const gapList = ref([])
const gapLoading = ref(false)
const gapSavingId = ref(0)
const gapSet = computed(() => new Set((gapList.value || []).map(g => g.product_id)))
async function loadGaps() {
  gapLoading.value = true
  try { const r = await forecastApi.dataGapsGet(); gapList.value = (r.items || []).map(x => ({ ...x, _batch: '', _expiry: '' })) }
  catch (e) { gapList.value = [] }
  finally { gapLoading.value = false }
}
async function saveGap(g) {
  gapSavingId.value = g.product_id
  const batch = (g._batch || '').trim()
  const exp = (g._expiry || '').trim()
  try {
    await forecastApi.dataGapSave({ product_id: g.product_id, batch_no: batch, expiry_date: exp })
    g.has_batch = !!batch; g.has_expiry = !!exp
    toast('已补录：' + g.name, 'ok')
    if (typeof loadRealtimeWarn === 'function') loadRealtimeWarn()
  } catch (e) { toast('补录失败：' + (e.message || e), 'err') }
  finally { gapSavingId.value = 0 }
}

// ---------- P11-2 安全库存 AI 建议 ----------
const safetyOpen = ref(false)
const safetyItems = ref([])
const safetyLoading = ref(false)
async function loadSafety() {
  safetyLoading.value = true
  try {
    const ids = cross.value.rows.map(r => r.product_id).join(',')
    const r = await forecastApi.safetySuggest(ids)
    safetyItems.value = r.items || []
  } catch (e) { safetyItems.value = [] }
  finally { safetyLoading.value = false }
}
function applySafety(s) {
  const row = cross.value.rows.find(x => x.product_id === s.product_id)
  if (row && s.suggested != null) { row.safety_stock = s.suggested; toast('已采纳安全库存：' + s.name + ' = ' + s.suggested, 'ok') }
}

// ---------- P11-3 多期滚动预报 ----------
const rollingOn = ref(false)
const rollingN = ref(3)
const rollingPeriods = computed(() => (periods.value || []).slice(0, rollingN.value))
function gotoPeriod(pid) {
  curPeriod.value = pid
  if (editMode.value) loadEditGrid(); else loadCross()
}

// ---------- P12-4 偏差归因复盘 ----------
const varOpen = ref(false)
const varData = ref(null)
const varLoading = ref(false)
const varAttrs = reactive({})
const varCauses = ['天气', '促销', '节假日', '竞品', '缺货', '其他']
async function loadVariance() {
  varLoading.value = true
  try {
    const r = await forecastApi.varianceGet(curPeriod.value)
    varData.value = r
    const a = await forecastApi.varianceAttrGet(curPeriod.value)
    Object.assign(varAttrs, a.attrs || {})
  } catch (e) { varData.value = null }
  finally { varLoading.value = false }
}
const varHitRate = computed(() => varData.value ? varData.value.hit_rate : null)
const varByCategory = computed(() => {
  const m = {}
  for (const it of (varData.value ? (varData.value.items || []) : [])) (m[it.category || '未分类'] ||= []).push(it)
  return m
})
async function saveVarAttr(pid, cause) {
  // 留底原值：服务端写失败时回滚，否则归因本地生效而服务端没有，下期重算会丢
  const prevCause = varAttrs[pid]
  varAttrs[pid] = cause
  try {
    await forecastApi.varianceAttrPut({ period_id: curPeriod.value, attrs: JSON.parse(JSON.stringify(varAttrs)) })
  } catch (e) {
    varAttrs[pid] = prevCause
    toast('归因保存失败：' + (e.message || e), 'err')
  }
}

// ---------- P12-5 自然语言改单 ----------
const nlOpen = ref(false)
const nlText = ref('')
const nlLoading = ref(false)
const nlResult = ref([])
async function runNlEdit() {
  nlLoading.value = true; nlResult.value = []
  try {
    const products = cross.value.rows.map(r => ({ product_id: r.product_id, name: r.name }))
    const r = await forecastApi.nlEdit({ text: nlText.value, products })
    if (!r.ok) { toast('AI 解析失败：' + (r.reason || '未知'), 'err'); return }
    nlResult.value = r.edits || []
    if (!nlResult.value.length) toast('未解析出改动，请换种说法', 'warn')
  } catch (e) { toast('解析出错：' + (e.message || e), 'err') }
  finally { nlLoading.value = false }
}
function applyNlEdit(e) {
  const row = cross.value.rows.find(x => x.product_id === e.product_id)
  if (!row) { toast('网格中找不到该商品', 'warn'); return }
  const keys = Object.keys(row.qtyByUnit || {})
  if (!keys.length) { toast('该商品无单位列', 'warn'); return }
  row.qtyByUnit[keys[0]] = (parseInt(row.qtyByUnit[keys[0]]) || 0) + e.delta
  toast(`已${e.delta >= 0 ? '增' : '减'} ${Math.abs(e.delta)} 箱：${row.name}`, 'ok')
}

// ---------- P12-6 一键凑单达返利 ----------
const topupOpen = ref(false)
const topupPlan = computed(() => {
  const plan = []
  for (const it of (rebatePushList.value || [])) {
    const gap = Number(it.gap) || 0
    if (gap <= 0) continue
    const row = cross.value.rows.find(r => r.name === it.name)
    const price = row ? (Number(row.dist_price) || 0) : 0
    if (!price) continue
    plan.push({ name: it.name, gap, price, add: Math.ceil(gap / price) })
  }
  return plan
})
function applyTopup() {
  let n = 0, total = 0
  for (const t of topupPlan.value) {
    const row = cross.value.rows.find(r => r.name === t.name)
    if (!row) continue
    const keys = Object.keys(row.qtyByUnit || {})
    if (!keys.length) continue
    row.qtyByUnit[keys[0]] = (parseInt(row.qtyByUnit[keys[0]]) || 0) + t.add
    n++; total += t.add
  }
  if (n) toast(`已为 ${n} 个商品凑单 +${total} 箱`, 'ok'); else toast('无可用凑单项', 'warn')
}

// ---------- P12-7 what-if 配方模拟 ----------
const cmp2Open = ref(false)
const cmpA = ref(''); const cmpB = ref('')
const cmpDiff = computed(() => {
  const a = (tmplList.value || []).find(t => t.name === cmpA.value)
  const b = (tmplList.value || []).find(t => t.name === cmpB.value)
  if (!a || !b) return null
  const fa = JSON.parse(JSON.stringify(a.recipe || a.params || a))
  const fb = JSON.parse(JSON.stringify(b.recipe || b.params || b))
  const keys = new Set([...Object.keys(fa), ...Object.keys(fb)])
  const rows = []
  for (const k of keys) if (JSON.stringify(fa[k]) !== JSON.stringify(fb[k])) rows.push({ key: k, a: fa[k], b: fb[k] })
  return { aName: cmpA.value, bName: cmpB.value, rows }
})

// ---------- P13-8 供应商 PO 聚合 ----------
const poOpen = ref(false)
const poData = ref(null)
const poLoading = ref(false)
async function loadPo() {
  poLoading.value = true
  try {
    // v661：同上 —— 采购单/PO 按「最终量」（报量 + 分摊）生成，不能比界面少一截
    const items = cross.value.rows.map(r => ({ product_id: r.product_id, qty: rowSumAll(r) }))
    const r = await forecastApi.supplierPo({ items })
    poData.value = r
  } catch (e) { poData.value = null; toast('聚合失败：' + (e.message || e), 'err') }
  finally { poLoading.value = false }
}
async function poWriteback() {
  if (!poData.value) return
  const lines = []
  for (const g of (poData.value.pos || [])) for (const l of g.lines) lines.push({ product_id: l.product_id, qty: l.qty })
  writebackLoading.value = true
  try {
    const r = await forecastApi.connectorWriteback({ connector: 'kingdee', period_id: curPeriod.value, items: lines })
    if (r.ok) toast('已回写ERP', 'ok'); else toast('回写需配置连接器：' + (r.detail || ''), 'warn')
  } catch (e) { toast('回写出错：' + (e.message || e), 'err') }
  finally { writebackLoading.value = false }
}

// ---------- P13-9 移动端预报录入（复用小程序契约） ----------
const miniInputOpen = ref(false)

// ---------- P13-10 主动预警推送 ----------
const autoAlertOn = ref(false)
let _alertedThisLoad = false
function maybeAutoAlert() {
  if (!autoAlertOn.value || _alertedThisLoad || !healthIssues.value.length) return
  _alertedThisLoad = true
  pushForecast()
  toast('已主动推送预警（' + healthIssues.value.length + ' 项异常）', 'ok')
}
/* v656：触发源从 healthIssues 换成 aggTotals。
   原 `watch(healthIssues, …)` 的 getter 每次改格都强制重算 healthIssues ——
   那是一条 295 行全表扫描（rowSum + 历史均值 + lossWarn + moqWarn × 每行），
   而 healthIssues 在编辑态变化的唯一来源就是**数量**（漏订/暴涨/暴跌/MOQ 全看 qty；
   safety_stock / history / 效期库存都是随网格载入的主档数据，编辑期不变）。
   aggTotals 覆盖全部数量变化（qty/boxes/amount…），且它本来就要为表尾算一遍
   ⇒ 这个 watch 不再引入任何额外全表扫描。面板/保存/推送仍按需直接读
   healthIssues.value（computed 惰性，不读不算）。 */
watch(aggTotals, () => maybeAutoAlert())

/* ================= P14-P16 第五轮增强 ================= */

// ---------- P14-1/2 时间序列预测 + 置信区间 ----------
const tsOpen = ref(false)
const tsLoading = ref(false)
const tsItems = ref([])
const tsApplied = ref(false)
async function loadTs() {
  tsLoading.value = true; tsOpen.value = true; tsItems.value = []; tsApplied.value = false
  try {
    const ids = cross.value.rows.map(r => r.product_id).join(',')
    const r = await forecastApi.tsForecast(ids, curPeriod.value)
    tsItems.value = r.items || []
    if (!tsItems.value.length) toast('无历史销量，无法预测', 'warn')
  } catch (e) { toast('预测失败：' + (e.message || e), 'err') }
  finally { tsLoading.value = false }
}
function applyTs() {
  let n = 0
  for (const t of tsItems.value) {
    if (t.predicted == null) continue
    const row = cross.value.rows.find(r => r.product_id === t.product_id)
    if (!row) continue
    const keys = Object.keys(row.qtyByUnit || {})
    if (!keys.length) continue
    row.qtyByUnit[keys[0]] = (parseInt(row.qtyByUnit[keys[0]]) || 0) + t.predicted
    n++
  }
  tsApplied.value = true
  toast(`已应用预测到 ${n} 个商品`, 'ok')
}

// ---------- P14-3 节假日/促销日历因子 ----------
const calOpen = ref(false)
const calFactors = reactive({ factors: {}, selected: '' })
const calPresets = ['春节', '元宵', '清明', '端午', '中秋', '国庆', '双11', '店庆', '常规促销']
async function loadCal() {
  try { const r = await forecastApi.calendarFactorsGet(); Object.assign(calFactors, r.factors || { factors: {}, selected: '' }) } catch (e) {}
}
function openCal() { calOpen.value = !calOpen.value; if (calOpen.value) loadCal() }
function setCalFactor(label) { calFactors.factors[label] = calFactors.factors[label] || 1.2 }
function applyCal() {
  const f = parseFloat(calFactors.factors[calFactors.selected])
  if (!calFactors.selected || !(f > 0)) { toast('请选择并设置有因子', 'warn'); return }
  let n = 0
  for (const row of cross.value.rows) {
    const keys = Object.keys(row.qtyByUnit || {})
    if (!keys.length) continue
    const cur = parseInt(row.qtyByUnit[keys[0]]) || 0
    row.qtyByUnit[keys[0]] = Math.round(cur * f)
    n++
  }
  toast(`已按「${calFactors.selected}」×${f} 调整 ${n} 个商品`, 'ok')
}
async function saveCal() {
  try { await forecastApi.calendarFactorsPut({ factors: JSON.parse(JSON.stringify(calFactors.factors)), selected: calFactors.selected }); toast('日历因子已保存', 'ok') } catch (e) { toast('保存失败', 'err') }
}

// ---------- P14-4 滞销/临期反向预警 ----------
const slowOpen = ref(false)
const slowLoading = ref(false)
const slowItems = ref([])
async function loadSlow() {
  slowLoading.value = true; slowOpen.value = true; slowItems.value = []
  try { const r = await forecastApi.slowMovers(); slowItems.value = r.items || [] } catch (e) { toast('加载失败：' + (e.message || e), 'err') }
  finally { slowLoading.value = false }
}

// ---------- P15-5 采购单直发 ----------
const po2Open = ref(false)
const po2Loading = ref(false)
const po2Data = ref(null)
const po2List = ref([])
async function loadPo2() {
  po2Loading.value = true; po2Open.value = true; po2Data.value = null
  try {
    // v661：同上 —— 采购单/PO 按「最终量」（报量 + 分摊）生成，不能比界面少一截
    const items = cross.value.rows.map(r => ({ product_id: r.product_id, qty: rowSumAll(r) }))
    const r = await forecastApi.purchaseOrderCreate({ items })
    po2Data.value = r.po
    toast('已生成采购单 #' + r.po.id, 'ok')
  } catch (e) { toast('生成失败：' + (e.message || e), 'err') }
  finally { po2Loading.value = false }
  loadPo2List()
}
async function loadPo2List() {
  try { const r = await forecastApi.purchaseOrdersList(); po2List.value = r.orders || [] } catch (e) {}
}
async function pushPo2() {
  if (!po2Data.value) return
  try {
    const r = await forecastApi.purchaseOrderPush({ po_id: po2Data.value.id, pos: po2Data.value.pos, connector: 'kingdee' })
    if (r.ok) toast('已推送', 'ok'); else toast('需配置连接器：' + (r.detail || ''), 'warn')
    loadPo2List()
  } catch (e) { toast('推送失败：' + (e.message || e), 'err') }
}

// ---------- P15-6 异常自愈闭环 ----------
const healOpen = ref(false)
const healLoading = ref(false)
const healIssues = ref([])
async function loadHeal() {
  healLoading.value = true; healOpen.value = true; healIssues.value = []
  try { const r = await forecastApi.interventionsGet(); healIssues.value = r.issues || [] } catch (e) { toast('加载失败：' + (e.message || e), 'err') }
  finally { healLoading.value = false }
}
async function setHeal(id, status, note) {
  const it = healIssues.value.find(x => x.id === id)
  // 先留底再改本地：服务端写失败时能原样回滚，避免界面显示"改了一半"
  const prevStatus = it ? it.status : undefined
  const prevNote = it ? it.note : undefined
  if (it) { it.status = status; if (note != null) it.note = note }
  try {
    await forecastApi.interventionsPost({ id, status, note: note || '' })
  } catch (e) {
    if (it) { it.status = prevStatus; it.note = prevNote }
    toast('保存失败：' + (e.message || e), 'err')
  }
}

// ---------- P15-7 Hermes 深度联动 ----------
const hermesOpen = ref(false)
const hermesLoading = ref(false)
const hermesCtx = ref('')
const hermesResult = ref('')
async function runHermes() {
  if (!hermesCtx.value.trim()) { toast('请填写异常上下文', 'warn'); return }
  hermesLoading.value = true; hermesResult.value = ''
  try {
    const r = await forecastApi.hermesAnalyze({ context: hermesCtx.value })
    if (!r.ok) { toast('AI 副驾未接通：' + (r.detail || ''), 'warn'); return }
    hermesResult.value = r.analysis || '(无返回)'
  } catch (e) { toast('分析失败：' + (e.message || e), 'err') }
  finally { hermesLoading.value = false }
}

// ---------- 配方市场已下线（2026-09-14）----------
// 原 P16-8「配方市场（行业配方可交易资产）」的按钮/面板/函数已删除：
// ① 产品定调为「不对外分发共享配方」（见 outputs/Hergent-产品形态再评估-2026-09-14.md）；
// ② 其存储只是本租户库内 forecast_config[kind=recipe_market]，并非跨租户市场 —— 名不副实。
// 后端 /api/forecast/recipe-market* 三个端点已无调用方，留待后续一并清理。

// ---------- P16-9 数据健康分 ----------
const hsOpen = ref(false)
const hsLoading = ref(false)
const hsItems = ref([])
const hsAvg = ref(null)
const hsMap = ref({})
async function loadHealthScore() {
  hsLoading.value = true; hsOpen.value = true; hsItems.value = []
  try {
    const r = await forecastApi.dataHealth()
    hsItems.value = r.items || []
    hsAvg.value = r.avg
    const m = {}
    for (const it of hsItems.value) m[it.product_id] = it.score
    hsMap.value = m
  } catch (e) { toast('加载失败：' + (e.message || e), 'err') }
  finally { hsLoading.value = false }
}

// ---------- P16-10 移动端录单（Web 侧闭环，复用 submitOrder） ----------
const miniPid = ref('')
const miniQty = ref(0)
const miniUnit = ref('箱')
const miniNote = ref('')
const miniSaving = ref(false)
const miniMsg = ref('')
/* v240：新增单据时「单位」自动带出该商品在档案里配的**报单默认单位**（`products.order_unit`，
   配置入口：商品档案 → 编辑 → 包装单位 → 默认单位）。
   🔴 取值三级回退：**报单默认单位 → 档案单位 → '箱'**（'箱' 是迁入前的既有默认，不动它）。
   🔴 只做**预填**：输入框仍可手改，submitMini 不再二次覆盖（手改值优先）。 */
watch(miniPid, (pid) => {
  const row = cross.value.rows.find(r => String(r.product_id) === String(pid))
  if (!row) return
  miniUnit.value = String(row.order_unit || '').trim() || String(row.unit || '').trim() || '箱'
})
async function submitMini() {
  if (!curPeriod.value) { toast('请先选择期次', 'warn'); return }
  if (!miniPid.value) { toast('请选择商品', 'warn'); return }
  const row = cross.value.rows.find(r => r.product_id === miniPid.value)
  miniSaving.value = true; miniMsg.value = ''
  try {
    await forecastApi.submitOrder({
      period_id: curPeriod.value,
      submitter_name: 'Web录单',
      submitter_type: 'sales',
      product_name: row ? row.name : '',
      quantity: miniQty.value || 0,
      unit: miniUnit.value || '箱',
      unit_price: row ? (Number(row.dist_price) || 0) : 0,
      notes: miniNote.value || '',
    })
    miniMsg.value = '已提交录单：' + (row ? row.name : '') + ' × ' + (miniQty.value || 0)
    toast('录单成功', 'ok')
    miniQty.value = 0; miniNote.value = ''
  } catch (e) { miniMsg.value = '提交失败：' + (e.message || e); toast('提交失败', 'err') }
  finally { miniSaving.value = false }
}

/* ---- P0-2 Excel 导入（forecast_cross） ---- */
const impOpen = ref(false)
const ImportPanel = defineAsyncComponent(() => import('../components/forecast/ImportPanel.vue'))

/* ---- v193 导入的前置条件：必须先有「进行中」的期次 ----------------------------------
   用户诉求（2026-09-18 原话）：「我们之前设计的流程是：用户必须先点击『新建期次』，
   之后才能进行导入操作。但目前导入入口直接暴露在页面上，未新建期次也能使用，
   我实测点击后确实可以正常导入，导致整个业务流程被绕过、逻辑混乱。」

   🔴 判据依据 = 既定方案 `outputs/期次数据流程优化方案-2026-09-17/期次数据流程优化方案-2026-09-17.md`：
     · §四.1「**不是『必须先建期次』，而是『必须有一个「进行中」的期次**』」
       理由② **昨天事故的直接根因**：导入时 7/8/9/10 期**全 closed** ⇒ 兜底
         `forecast_period_default()` 把 154 个商品挂到了**已关闭的 9 期**，用户根本看不到；
       理由③ fail-closed：**做不到正确归属，就不要写进去**。
     · §四.1 同时点名：「闸门若只加在『有没有期次』而不收窄这个兜底，**闸门形同虚设**」
       ⇒「导入侧只接受 `status='open'` 的期次」。
     · §五 阶段 0：「无进行中期次 ⇒ 顶部常驻横幅 + 「导入」按钮**禁用**（不是点了才报错），
       hover 说明原因」；「📌 判据：**禁用 + 说明好过「点了弹错误」**」。

   ⚠️ 因此判据**必须**是「有没有 open 期次」（`openPeriodId`），**不能**是「有没有期次」
   （`curOpenPeriodId`）—— 两者在「期次全 closed」这一情形下结论相反，而那正是事故场景。
   本轮的取舍过程值得留档：先按「有没有期次」实现并验证过（沙箱 6/6 + 8/8 全绿），
   但查既定方案后发现方向错，遂连同后端兜底一起收窄。

   🔴 同源保证：`openPeriodId` 来自 `GET /periods` 的 `open` 字段 = 后端
   `forecast_period_current()` = 后端硬闸（import_router）判定归属用的**同一个函数**
   ⇒ 「前端按钮灰不灰」与「后端会不会 400」是同一条件，不可能各算一份而漂移。 */
const hasOpenPeriod = computed(() => Number(openPeriodId.value || 0) > 0)
// 「确认没有进行中期次」= 已**成功问到**后端 + 确实没有。与 canImport 互为反义（同一份判据，不写第二遍）
const noOpenPeriod = computed(() => periodsLoaded.value && !hasOpenPeriod.value)
// 横幅正文 = 既定方案 §五 阶段 0 的原文，**逐字不改**（拆两段只为把首句加粗）。
const GATE_LEAD = '当前没有进行中的期次。'
const GATE_REST = '导入和报单都需要先有一个期次。'
/* v355（2026-10-01）：**过期未关** —— 有一个还挂着「进行中」、但报单窗口已经过去的期次。
   🔴 为什么单靠上面那条 `noOpenPeriod` 不够：它判的是「**有没有** open 期次」，而僵尸期次
      **自己就冒充 open** ⇒ 横幅不出现 ⇒ 用户看到"有期次"、实际报不了单，而它正挡着自动建表
      （生产实证 2026-09-29 ~ 10-01：连着两天零提示，只靠"报单页是空的"才发现）。
   判据 = 后端 `GET /periods` 的 `open_stale`（与报单硬锁同源）＋ 已成功问到后端。
   返回**那个期次对象** —— 横幅上要「就地关掉」，得拿到 row 交给既有的 `askClose`。 */
const staleOpenPeriod = computed(() => {
  if (!periodsLoaded.value || !openPeriodStale.value) return null
  return (periods.value || []).find(p => Number(p.id) === Number(openPeriodId.value)) || null
})
/* 同一条横幅的两种说法 —— 取决于**系统会不会自己收掉它**（后端 `auto_reap_on`）。
   ⚠️ 手动版的措辞刻意**不断言「系统不会自动处理」**：后端那一侧在"读表失败"时会保守地
      退化成 false（见 routers/forecast.py::_auto_reap_on），此时断言就失真了。
      改为给出路（先手动关，再建议开启自动化）—— 两种真实情形都成立。
   入口名照抄界面原文（`components/forecast/AutoPeriodBlock.vue` 的卡片标题「报单自动化」，
   所在页「报单配置」），不写英文键名、不写接口路径。 */
const STALE_LEAD = '本期报单已经截止，但还挂着「进行中」。'
const STALE_REST_AUTO = '现在还不能报单。系统会自动把它关掉，并接着建出新一期；'
  + '如果过一会儿还没动静，请检查「报单配置 → 报单自动化」是否开启。'
const STALE_REST_MANUAL = '现在还不能报单。请点「关闭本期」把它关掉；'
  + '长期看建议到「报单配置 → 报单自动化」里开启 —— 开启后这类情况系统会自己处理。'
/* 置灰按钮的 hover / 被守卫拦下时的 toast：**原因 + 下一步**。
   与横幅分开写是有意的 —— 横幅里紧邻就有一个「新建期次」按钮，正文再重复一遍「请先新建」
   属冗余；而 tooltip / toast 是**独立语境**（用户可能只看到按钮），必须自带出口。 */
/* v244：同一份文案生成器供**所有**被这道闸挡住的入口复用（导入 / 保存报单）——
   写成函数而不是再抄一份常量：本项目铁律「第二份拷贝 = 静默漂移」（v189/v197/v213 都吃过）。
   尾部的动作短语按入口给（「再导入预报订单」/「再保存报单」），前半句逐字共用。 */
const gateReason = (action) => (noOpenPeriod.value
  ? GATE_LEAD + GATE_REST + '请先点「新建期次」创建期次，再' + action : '')
/* v244：报单保存被**同一道闸**拦住时的原因（原因 + 下一步）。供保存按钮 tooltip、
   函数内守卫的 toast 共用 —— 三处文案同源，不可能各说一套。 */
/* v335：导入被拦的原因也归拢到这里。**权限不足优先于期次/截止日** —— 越靠前的越先要解决：
   没权限的人就算建好期次、掐准时间，也依然导不进去。 */
const importBlockedReason = computed(() => (canDo('data', 'create')
  ? (periodDeadlinePassed.value ? lockHint.value : gateReason('导入预报订单'))
  : '当前角色没有「报单数据 · 新增」权限，不能导入预报订单'))
const canImport = computed(() => !noOpenPeriod.value && !periodDeadlinePassed.value && canDo('data', 'create'))
/* v244：报单保存被**同一道闸**拦住时的原因（原因 + 下一步）。供保存按钮 tooltip、
   函数内守卫的 toast 共用 —— 三处文案同源，不可能各说一套。 */
const saveBlockedReason = computed(() => gateReason('保存报单'))

/* 🔴 v335（2026-09-30）：按钮级门禁 —— 报单矩阵保存/重试保存/冲突覆盖这三处都会发
   `POST /api/forecast-submissions/save-matrix`（模块 `data`、动作 `create`，见后端
   `_PATH_MODULE_MAP` 的 `/api/forecast-submissions` 键 + 中间件按 HTTP 方法推动作）。
   ⚠️ 动作取 `create` 而不是 `update`：动作轴的定义是**HTTP 方法**，不是业务语感
   （「保存」听起来像 update，但它是 POST ⇒ create）。写错会让门禁与后端判据不一致 ——
   即"门禁撒谎"：按钮亮着，一点就 403。
   ⚠️ 这里用 `:disabled` 而不是 `v-if`：格子在、数据在，只是存不进去。若整片按钮凭空消失，
   用户会以为页面坏了；置灰 + tooltip 才是「你没有这一步的权限」的正确表达。 */
const canSaveMatrix = computed(() => canDo('data', 'create'))
const savePermHint = '当前角色没有「报单数据 · 新增」权限，不能保存报单'
/** 保存类按钮的 tooltip：权限不足的说明优先于期次/截止日说明（越靠前的越先要解决）。 */
const saveGateHint = computed(() => (canSaveMatrix.value ? ''
  : savePermHint))
/* 🔴 v756（2026-11-04）：保存按钮的禁用判据**必须与 `saveEdits` 内守卫、与后端 `save_matrix`
   三处同源**。这里此前写的是 `noOpenPeriod || periodDeadlinePassed` 两条**硬判据**，
   完全没有 v305 的授权改单豁免 ⇒ 出现"进得去、粘得进、存不下"的假封锁：

   现场（老板原话，2026-11-04）：主管不适应在系统里改单，仍把汇总导到 Excel 改完粘回来；
   11-04 那期当天关单后，第二天要按库存改「隔天才下单」的那部分品 ——
   ① `periodDeadlinePassed`（order_end < 今天）= true ⇒ 保存灰；
   ② 若系统里当期没有 open 期次，`noOpenPeriod` = true ⇒ 同样灰。
   而 `periodLocked`（管"改单"按钮与 enterEdit 的那条）**早已**对
   `canEditClosedPeriod`（= `FORECAST_SUMMARY_ROLES` 管理员/老板/主管/财务文员）豁免 ——
   于是主管能进编辑态、能粘贴、能看见数据，**只有保存这一步被自己人拦死**。
   后端 `save_matrix` 早就对这批人传 `allow_closed=True` 并写留痕（v305），
   所以这不是"该不该放开"的问题，是前端**漏抄了同一份判据**。

   ⚠️ 仍然保留的两道闸（不要一起删）：
     · `!canSaveMatrix` —— 没有「报单数据·新增」权限的人，后端必 403；
     · `noOpenPeriod && !canEditClosedPeriod` —— 期次全关时，**非授权角色**仍不许存
       （他们该走小程序重新报单，v244 的孤儿行防线也在这里）。
   ⚠️ 用 `periodLocked` 而不是再写一遍 `periodClosed || periodDeadlinePassed`：
     第二份拷贝必然与 v305 的豁免逻辑漂移（本项目反复吃过这个亏）。 */
const saveDisabled = computed(() => !canSaveMatrix.value
  || periodLocked.value
  || (noOpenPeriod.value && !canEditClosedPeriod.value))

function openImport() {
  // v193 硬守卫：无论从哪个入口进来（含将来新增的第三个），先过闸。
  //   凭什么是函数内守卫而不只靠按钮 disabled：按钮态只是**提示**，挡不住
  //   直接调用 / 新入口；约束必须落在唯一的执行入口上。
  if (!canImport.value) { toast(importBlockedReason.value, 'warn'); return }
  impOpen.value = true
  // F3：导入弹窗状态归 ImportPanel 自身（v-if 挂载=全新实例），此处无需重置
}

/* ---- P1-1 周期级 AI 审核台 ---- */
const auditOpen = ref(false)
const AuditPanel = defineAsyncComponent(() => import('../components/forecast/AuditPanel.vue'))
const RebateSprint = defineAsyncComponent(() => import('../components/forecast/RebateSprint.vue'))
/* v585：冲刺看板回传的摘要（未达标数 / 总缺口 / 剩余到货次数 / 均单需报）。
   页脚胶囊与看板卡共用这一份 ⇒ 两处数字不可能分歧；编辑态改数量时它随 computed 同步变。 */
const sprintSummary = ref(null)
function onSprintSummary (v) { sprintSummary.value = v }
/* 🔴 v655：`sprintVisible`（工具栏按钮是否显示）不再是父级 computed，
   改为 SprintBoardBtn 自己 inject sprintSummary 后内部 `sprintHasData` 判（见该组件），
   父模板不再订阅 sprintSummary ⇒ 改格不触发父重渲染。 */
const AllocPanel = defineAsyncComponent(() => import('../components/forecast/AllocPanel.vue'))
const PeriodOps = defineAsyncComponent(() => import('../components/forecast/PeriodOps.vue'))

/* ── F5：分摊弹窗的两个共享 ref 保留在父级（「分摊」按钮在中央网格每行） ── */
const allocOpen = ref(false)
const allocRow = ref(null)   // 本次要分摊的**编辑态行**；回填加单量由父级统一执行

/* F5：分摊按钮点击入口 —— 只做**前置校验**，通过后挂载 AllocPanel 拉取数据。
   写网格（row.extraQty + saveDraftNow）由 onAllocApplied 统一收口。 */
function openAlloc(row) {
  if (!row) return
  const pid = Number(row.product_id) || 0
  // ── v336（方案 B）：**单人可承接 ⇒ 不弹窗**（分摊是恒等映射，弹窗纯属打扰）──────
  //   按钮本就不会出现（`hasAllocTarget` 要求 ≥2 人），这里是**纵深防御**：
  //   万一从别的路径到达（键盘、旧缓存、深链），也走同一条规则，
  //   而不是弹出"只有一个人"的列表让经理白点一次。
  //   🔴 关键：**必须 toast 说清**，不能静默返回 —— 用户点了没反应会以为坏了。
  const _mem = allocMembers(row)
  if (_mem.length === 1) {
    // v658：分摊单位是**门店**
    const _nm = _mem[0].store_name || _mem[0].employee_name || ('员工' + _mem[0].employee_id)
    toast(`本商品本期只有「${_nm}」一个门店能承接 —— 保存汇总表时会自动把全部加/减单给它，`
          + `不需要手动分摊`, 'ok')
    return
  }
  if (!_mem.length) {
    /* ── v657：没有自然承接人 ≠ 不能分 ─────────────────────────────────────────
       「仅在有报单时才触发」是老口径；现在只要**候选池有人**（报单对象名册）且本行
       **填了加单量**，就落入**勾选模式**：AllocPanel 依 setup 下发的 candidates
       渲染名册表格，勾谁谁承接（默认全不勾，「平均分配」一键全勾均分）。
       两者缺一仍走老路 toast：没池 = 真没人可勾；没填量 = 空分摊没有意义。 */
    if (!(allocPool.value.length && Math.abs(Number(row.extraQty) || 0) > 1e-9)) {
      toast('本商品本期没有人能承接这笔加/减单 —— 可以先填上加单数量，再从「分摊」里勾选报单对象；'
            + '或让业务员在「报单」里报这个商品、在「商品目标」里建目标并填承接人', 'warn')
      return
    }
  }
  /* 🔴 v629 修真缺陷：这里原本写 `_allocPid()` —— 那玩意儿**定义在子组件
     AllocPanel.vue 里**（`const _allocPid = () => ...`），父级根本拿不到
     ⇒ 点「分摊」抛 `ReferenceError: _allocPid is not defined`，被 ErrorBoundary
     吞掉 ⇒ 弹窗打不开、零 toast（与上一版 `allocRowRef` 同一类：子组件的
     私有函数在父级被引用）。构建不报错、只有真机点击才现形。
     ⇒ 期次 id 在本文件内**就地取**（`cross` 就是本文件的 ref，与子组件那份同源同式）。 */
  const periodId = Number((cross.value && cross.value.period && cross.value.period.id) || 0)
  if (!pid || !periodId) { toast('当前没有可分摊的期次（合成「今日报单」没有期次）', 'warn'); return }
  allocRow.value = row
  allocOpen.value = true   // ⇒ 挂载 AllocPanel（懒加载），由其内部 onMounted 拉数据
}
/* F5：AllocPanel 应用成功后的**网格回填**—— 唯一写网格的地方。
   子组件只调后端 API，不直接改 cross.rows。

   🔴 v657（P0 回归修复，2026-10-24）：**删掉这里的 `loadCross()`**。
   它是 v559（2c38f63，10-18 抽离分摊弹窗）照抄「只读态面板 reload 模式」引入的：
   编辑态下这一调用会把整个网格换成**服务端重造的只读行**——
     · 用户刚在「加单(箱)」格填的量当场从界面消失（loadCross 造的行只有蛇形
       `extra_qty`，编辑格 `<input :value="row.extraQty ?? ''">` 读的是驼峰）；
     · 保存汇总表时 `extra_qty: Number(r.extraQty) || 0` 传出 **0** ⇒ 分配落空；
     · 期间用户若还改过别的格子，同样被一并冲掉（草稿都救不回视觉，因为行对象已换）。
   生产实锤（2026-10-23 11:21~11:23，期次 36 / 商品 1475）：三次 PUT override 全 200、
   每次必跟 summary+products/grid，但**从未出现过 save-matrix** —— 用户连点三次
   「保存本期占比并回填」，加单格每次都被刷成空白，最终放弃。
   ⇒ 编辑态应用后**网格保持不动**（加单量留在格子里），角标数据由 AllocPanel
      自己的 `props.loadPtGap()`（finally 里）刷新；真正落库仍只走右上角「保存」
      （守 v318 纪律③：不新增第二条写路径）。 */
function onAllocApplied(payload) {
  const row = allocRow.value
  if (row && payload) {
    row.extraQty = Number(payload.extraQty) || 0
    row.extraSource = row.extraQty ? 'manual' : 'auto'   // v1038：分摊回填 = 主管确认过的量，锁定
    /* v897：登记「这一行有本地未保存的回填」—— 随后的 loadPtGap() 不得用服务端旧值覆盖它。
       ⚠️ 必须**先登记再叠加**：`applyAllocToRow` 本身不触发 `applyAllocToAllRows`，
          但 loadPtGap 是异步的，顺序反过来会出现"登记比覆盖晚到"的窗口。 */
    const _pid = Number(row.product_id) || 0
    if (_pid) allocPendingPids.add(_pid)
    /* v661：把这次分摊的结果**当场**叠到各门店列 —— 不能只等 `loadPtGap()`（那是异步的），
       否则用户点完保存、关窗那一刻门店列还是旧数，观感就是"又没回填"。
       `payload.allocs` 由弹窗直接带出来（比再读一次接口更准：那是他刚确认过的那一版）。 */
    applyAllocToRow(row, payload.allocs)
  }
  saveDraftNow()
}
function closeAlloc() { allocOpen.value = false; allocRow.value = null }

/* ── F5（v560）：关闭期次弹窗的两个共享 ref 保留在父级 ──
   「关闭期次」有**两个入口**：① 横幅「就地关闭」askClose(staleOpenPeriod)
   ② 往期预报列表 @close → onHistoryClose(row) ⇒ 入口分发必须留在父级。 */
const closeOpen = ref(false)
const closeTarget = ref(null)
/* 打开确认弹窗 —— 只置状态；定稿推送明细由 PeriodOps 挂载时自己拉（onMounted）。 */
function askClose(row) {
  closeTarget.value = row
  closeOpen.value = true   // ⇒ 挂载 PeriodOps（懒加载）
}
function onHistoryClose(row) { askClose(row) }
function onPeriodOpsClose() { closeOpen.value = false; closeTarget.value = null }
/* PeriodOps 定稿成功后的**页面级**刷新 —— 唯一执行处。
   子组件只调后端 API + toast 回执，不碰 historyKey / loadPeriods（那是页面状态）。 */
function onCloseConfirmed() {
  historyKey.value++            // 重挂往期预报，状态刷新
  loadPeriods()                 // 刷新期次下拉 / 滚动期次
}

// 2026-08-29：占位功能提示——未连接 ERP 时 AI 建议缺少实时库存/销量依据
const chanjetLinked = ref(false)
const kingdeeLinked = ref(false)
const erpLinked = computed(() => chanjetLinked.value || kingdeeLinked.value)
async function probeErp() {
  try { const s = await api('/api/datasources/v2/chanjet/status'); chanjetLinked.value = !!s.connected } catch { chanjetLinked.value = false }
  try { const s = await api('/api/datasources/v2/kingdee/status'); kingdeeLinked.value = !!s.connected } catch { kingdeeLinked.value = false }
}
/* v311（2026-09-28）：原为裸 `location.hash = '#/connect'`。
   补货建议弹窗里的「未连接 ERP」提示对**能开这个弹窗的所有角色**都可见（含业务员），
   而 `#/connect` 只给老板/管理员 ⇒ 业务员点了会被路由守卫弹回工作台，看着像坏了。
   与 CustomerArchive / EmployeeArchive 统一：先判权限，无权限就只提示不跳。
   ⚠️ 改了容器显示名不等于改了路由 —— 跳转目标仍是 `/connect`（没动路径）。
   🔴 v768：收敛到 `useGoPage`。顺带修掉一处**迟来的分叉** —— 这里还用着
      `location.hash`，而其余 10 处早就是 `router.push`：前者拿不到 Promise、
      无法吞掉「导航到当前路由」的 reject，是四种写法并存的最后一块残片。 */
const goConnect = () => goNav('/connect')

async function openAudit() {
  if (!cross.value.period) { toast('请先选择期次', 'warn'); return }
  auditOpen.value = true
}

function onPeriodChange() {
  viewPeriod.value = null
  loadOrders()
  if (viewMode.value === 'cross') { if (editMode.value) loadEditGrid(); else loadCross() }
}

function onViewHistory(row) {
  curPeriod.value = row.id
  viewPeriod.value = row
  /* 🔴 v405（2026-10-08）：这里**必须**走 `setTab('summary')`，不能再直接 `activeTab.value = 'summary'`。
     页内页签条退役后，「我现在在哪一页」只剩**顶部标签栏**一个指示，而标签栏标题
     只认 URL（`useTabs.js::tabKey`）。直接赋值会把 `?tab=history` 留在地址里
     ⇒ 标签栏写着「历史期次」、页面显示的却是本期主表（同屏自相矛盾）。
     走 `setTab` 会一并写 URL（默认子页不写 tab ⇒ 地址变 `/forecast`），
     标签栏随即按"打开过的页"累积出「本期预报」这一条（v396 语义）。 */
  setTab('summary')
  /* v912：原此处 `viewMode.value = 'cross'` 已删（理由同 enterEdit）。 */
  editMode.value = false
  loadCross()
}

// 删除期次（两处入口共用：工具栏「删除期次」+ 往期预报列表「删除」）
const delOpen = ref(false)
const delTarget = ref(null)
const deleting = ref(false)
const historyKey = ref(0)
const currentPeriod = computed(() => (periods.value || []).find(p => p.id === curPeriod.value) || null)
/* v842：期次选择器收起态的全名悬停提示。窗口窄到装不下整句时（≤1369）这是唯一的读全名途径。
   与 <option> 上的 title 同一口径，不另造一套文案。 */
const periodSelTitle = computed(() => {
  const p = currentPeriod.value
  if (!p) return '选择要报单的期次'
  const seg = [p.name]
  if (p.order_start || p.order_end) seg.push('报单 ' + (p.order_start || '?') + ' ~ ' + (p.order_end || '?'))
  if (p.arrival_date) seg.push('到货 ' + p.arrival_date)
  return seg.join('｜')
})

function askDelete(row) {
  delTarget.value = row
  delOpen.value = true
}
function onHistoryDelete(row) {
  askDelete(row)
}
async function confirmDelete() {
  const row = delTarget.value
  if (!row) return
  // A6 防御：合成行（id<0）无真实期次，禁止删除
  if (Number(row.id) <= 0) { delOpen.value = false; delTarget.value = null; toast('合成报单行不可删除', 'warn'); return }
  deleting.value = true
  try {
    await forecastApi.deletePeriod(row.id)
    delOpen.value = false
    delTarget.value = null
    historyKey.value++            // 重挂往期预报，自动重载看板
    await loadPeriods()           // 刷新期次下拉 / 滚动期次
    if (curPeriod.value === row.id) {
      curPeriod.value = 0
      /* v199b：原为 `cross.value = { rows: [] }` —— **只给 rows、没有 units**。
         以前没人立刻读它所以没炸；v197 给列数加了 watch 之后，这次赋值会在同一帧内被
         求值 `undefined.length` ⇒ 删当期期次当场整页「页面出错了」。
         一律走 blankCross()：形状只有一个来源，加字段不会再漏第二处。 */
      cross.value = blankCross()
      viewPeriod.value = null
    }
    toast('已删除期次：' + (row.name || ''), 'ok')
  } catch (e) {
    toast('删除失败: ' + (e.message || ''), 'err')
  } finally {
    deleting.value = false
  }
}

/* v219 → v319：这里已拆成**三个语义不同**的动作（用户 2026-09-29 拍板）。
   历史包袱：v219 的「重开」同时做了 ①让授权角色改数 ②重开销售报单通道 ——
   而真实场景绝大多数只要 ①（**改一个错数**），却被迫连 ② 一起打开：
   老板以为只是改个历史数，实际把报单通道重新开了。副作用必须在**确认框里**说清（不能只在日志里记）。 */
const reopening = ref(false)

async function _doReopen (row, mode, okText) {
  reopening.value = true
  try {
    await forecastApi.reopenPeriod(row.id, mode)
    historyKey.value++            // 重挂往期预报，状态刷新
    await loadPeriods()           // 刷新期次下拉
    toast(okText + '：' + (row.name || ''), 'ok')
  } catch (e) {
    toast('操作失败: ' + (e.message || ''), 'err')
  } finally {
    reopening.value = false
  }
}

/* v319（③）**解锁编辑** —— 只让授权角色能改本期的数，期次**保持已关闭**
   ⇒ 销售的小程序**照旧报不了单**。副作用最小的那个动作（= 「我只要改个数」的正确选择）。 */
async function onHistoryUnlock (row) {
  if (!row) return
  if (Number(row.id) <= 0) { toast('合成报单行不支持该操作', 'warn'); return }
  if (reopening.value) return
  const ok = await store.confirm(
    `解锁编辑期次「${row.name || ''}」？\n\n` +
    `解锁后你和主管/管理员可以修改本期的报单数据（保存会在通知中心留痕）。\n` +
    `✅ 销售的小程序报单通道**不会**打开 —— 销售仍然报不了这一期。\n\n` +
    `如果还想让销售补报单，请改用「恢复报单」。确定解锁吗？`
  )
  if (!ok) return
  await _doReopen(row, 'unlock', '已解锁编辑')
}

/* v319（③）**恢复报单** —— 本期回到「进行中」，销售可继续报单（= 原「重开」的完整行为）。 */
/* v368③：一键作废 —— 关掉一个「本不该建」的期次（那批货不到）。
   🔴 确认框必须讲清**两件事**，缺一件用户就不敢点 / 会点错：
     ① 为什么轮到它：到货日已标记「不到货」（把日期摆出来，让他自己对得上）；
     ② 点了会失去什么：**数据全保留、可恢复**（用户真正怕的是"报单被删了"）。
   它跟「关闭」不是一回事：关闭是定稿（会推通知），作废是撤销（不推通知）。 */
async function onHistoryVoid (row) {
  if (!row) return
  if (Number(row.id) <= 0) { toast('合成报单行不支持该操作', 'warn'); return }
  const ok = await store.confirm(
    `作废期次「${row.name || ''}」？\n\n` +
    `这一期的到货日（${row.arrival_date || '—'}）已标记「不到货」—— 那批货不来，这一期本不该建。\n\n` +
    `作废只是把它关掉、让开自动建表的路：【报单数据全部保留】，之后仍可用「恢复报单」找回来。\n\n` +
    `确定作废吗？`
  )
  if (!ok) return
  try {
    await forecastApi.voidPeriod(row.id)
    toast(`已作废「${row.name || ''}」：不再占用自动建表的路（数据保留，可恢复）`, 'success')
    historyKey.value++            // 重挂往期预报，自动重载看板
    await loadPeriods()
  } catch (e) {
    toast(e.message || '作废失败', 'error')
  }
}
async function onHistoryReopen (row) {
  if (!row) return
  if (Number(row.id) <= 0) { toast('合成报单行不支持该操作', 'warn'); return }
  if (reopening.value) return
  const ok = await store.confirm(
    `恢复报单期次「${row.name || ''}」？\n\n` +
    `本期将回到「进行中」，并且【销售的小程序报单通道会重新打开】—— 销售可以继续报单。\n\n` +
    `⚠️ 如果只是要改历史数据，请改用「解锁编辑」（那种做法不会打开报单通道）。\n\n` +
    `确定恢复报单吗？`
  )
  if (!ok) return
  await _doReopen(row, 'full', '已恢复报单')
}

/* v319（①）**手动推送加单/减单明细**。
   为什么必须有一个"人点"的出口：自动关单（`scheduler` 直调 db 层、不经端点）**不发通知**
   ⇒ 那些期次一条都没推出去，而界面原本完全看不出来（v318 的推送只挂在「关闭期次」端点上）。
   出口定在**人确认的那一次**：自动关单 11:00、授权改单可改到 12:00 —— 若把推送挂在自动关单上，
   11:00 推的是「一小时后还会被改掉」的版本，而推送**不可撤回**。
   ⚠️ 服务端**故意不拦重复推送**（人点两次就发两次）：那是明确的人工动作，
      拦掉反而让"补推一次"这个正当操作做不到。防误点是这里的 confirm 的职责。 */
async function onHistoryPush (row) {
  if (!row) return
  if (Number(row.id) <= 0) { toast('合成报单行不支持该操作', 'warn'); return }
  if (reopening.value) return
  const ok = await store.confirm(
    `把期次「${row.name || ''}」的加单/减单明细推送给对应业务员？\n\n` +
    `推送后消息会出现在相关业务员的「我的通知」里（小程序 / 站内通知中心）。\n` +
    `⚠️ 消息发出后**无法撤回**；若数据还没改完，建议改完再推。\n\n` +
    `确定推送吗？`
  )
  if (!ok) return
  reopening.value = true
  try {
    const r = await forecastApi.pushExtraAlloc(row.id)
    const n = (r && r.notified && r.notified.sent) || 0
    const people = (r && r.notified && r.notified.people) || 0
    historyKey.value++
    if (n > 0) toast(`已推送 ${n} 条通知（涉及 ${people} 人）`, 'ok')
    else toast('本期没有可推送的加单/减单明细', 'warn')
  } catch (e) {
    toast('推送失败: ' + (e.message || ''), 'err')
  } finally {
    reopening.value = false
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   v277 · 商品目标 → 「加单(箱)」列的两块数据（需求 4 / 需求 5 / 需求 6）
   ──────────────────────────────────────────────────────────────────────────
   需求 4：Web 端在加单列显示各业务员的**差额合计**（0糖袋目标 150 箱 ⇒ 均单 11 箱；
           某业务员只报 8 箱差 3 箱；10 人各差 3 箱则显示 30），悬停展示计算逻辑。
   需求 6：经理保存后按**目标分解占比**把加单/减单分到人，结果同样悬停可看计算逻辑。

   🔴 两条纪律（别绕开）：
     ① 两个数都**只取后端**（`/avg-target` 的 gap_total_box+operators、
        `/extra-alloc` 的 rows）。本页不做任何重算 —— 这些数字要拿去跟业务员对账，
        多一份实现就有两个答案（「夹断后重分配」这类边界上两份必然不同）。
     ② 「没设目标」与「差 0 箱」**不是同一个数**。没目标 ⇒ 整块不出现（返回 null）；
        有目标且全员报够 ⇒ 显示 0。把前者显示成 0，老板会读成「都报齐了」。
   ══════════════════════════════════════════════════════════════════════════ */
const ptGap = ref({})      // product_id → avg-target 的 item（gap_total_box / operators / achieved_*）
const ptAlloc = ref({})    // product_id → extra-alloc 的 item（total_delta / rows）
/* v897：本地刚回填、**还没保存到服务端**的商品（product_id 集合）。
   🔴 为什么需要它（2026-11-15 用户反馈「点『保存本期占比并回填』后，回填的数据只闪了
      几秒就恢复原样；但点保存后又成功回填」）：
      ① 点回填 ⇒ 父级 `onAllocApplied` 当场把结果叠到门店列（这一步是对的，立刻可见）；
      ② 紧接着 AllocPanel 的 `finally` 调 `loadPtGap()` 刷新角标 ⇒ 重新拉 `/extra-alloc`；
      ③ **服务端此刻还没有这批数据**（用户还没点「保存」）⇒ `applyAllocToAllRows` 按服务端
         旧值（或空表）覆盖 `allocByStore` ⇒ 刚叠上去的当场被擦掉 —— 这就是"闪一下又没了"；
      ④ 点「保存」后后端 `plan_extra_allocs` 真写库 ⇒ 再拉就是对的 ⇒ "保存后又成功回填"。
   ⇒ 纪律：**本地未保存的回填优先于服务端快照**。保存成功后清除，交回服务端为准
      （见 saveEdits 成功分支；换期次 / 重进网格也清，见 loadCross / loadEditGrid 开头）。
   ⚠️ 声明位置必须在 `onAllocApplied` **之前**：本仓的 SFC 符号检查器按声明顺序静态解析，
      前置引用会被判成"未定义"而把基线打红。 */
const allocPendingPids = new Set()
/* ── v657：**报单对象候选池**（avg-target 的 `alloc_candidates`）─────────────────
   用户 2026-10-24 拍板：加单分摊的候选池 = **报单对象名册**（启用中的 report_mapping
   别名、按员工去重；停用与外部客户按 v342/v343 既有口径排除，后端唯一实现
   `_alloc_candidate_pool()` 下发）。
   用途只有一个：商品**本期没有自然承接人**（无目标 ∧ 没人报过）时，让经理从这个
   名册里**勾选**承接人（勾选模式见 AllocPanel）。⚠️ 它与商品无关、是**期次维度**
   的一份名册 ⇒ 每次 loadPtGap 随 avg-target 一次带回，不另开端点。 */
const allocPool = ref([])

/* 从 `cross.value.period` 自己取期次 id，**不接受调用方传参** ——
   本页有两条装载路径（loadCross / loadEditGrid），传参就意味着两处各写一遍，
   而「两条路都要带」是本页写坏过好几次的地方（见行映射里那几条注释）。 */
async function loadPtGap() {
  const pid = Number((cross.value && cross.value.period && cross.value.period.id) || 0)
  ptGap.value = {}
  ptAlloc.value = {}
  allocPool.value = []
  if (!pid) return                      // 「今日报单」合成期次（id=0）没有期次 ⇒ 无目标可谈
  try {
    const d = await productTargetsApi.avgTarget(pid)
    const m = {}
    const items = (d && d.items) || {}
    Object.keys(items).forEach(k => { m[Number(k)] = items[k] })
    ptGap.value = m
    // v657：候选池与 items 同一次响应带回（期次维度）。老后端没这个键 ⇒ 空池
    //   ⇒ 门禁自动回落到 v336 行为（勾选模式不可用），不是错误。
    allocPool.value = (d && d.alloc_candidates) || []
  } catch (e) {
    /* 辅助提示层：查不到就整层不出现。**刻意不 toast** ——
       没设过目标的期次这里必然为空，属正常态；弹提示会把「功能未使用」说成「功能坏了」。 */
  }
  try {
    const a = await productTargetsApi.extraAlloc(pid)
    const m = {}
    const items = (a && a.items) || {}
    Object.keys(items).forEach(k => {
      const v = items[k]
      /* 🔴 v915（2026-11-15 用户拍板）：**减单不分摊** —— 服务端若还留着"总额为负"的分摊结果
         （生产期次 46/47 共 301 行负数分摊，是旧规则写下的），这里**一律不认**：
           · 门店列保持报单原值（不再被减掉零头）；
           · 「已分」绿勾 / 角标不再宣称"这笔减单已经分到门店头上"（它本来就不该分）。
         判据看**总额符号**而不是逐行 alloc_box：一行内部正负混号不属于正常输出，
         逐行过滤会把"总额为负但个别格为正"这种脏数据切成半截。
         ⚠️ 别在这里顺手删库里的旧行 —— 历史数据留痕，本层只是"不再执行"。 */
      if (!(Number(v && v.total_delta) > 1e-9)) return
      m[Number(k)] = v
    })
    ptAlloc.value = m
  } catch (e) {}
  /* v661：分摊结果一到就叠到各门店列上（含刷新/换期次/重进页面）——
     用户「分摊数量没有回填」的落点就在这里：门店列要显示「报量 + 分到的加单」。 */
  applyAllocToAllRows()
}

/* ── v661：把分摊结果叠加到「门店列」（显示层，不改任何持久化数据）───────────────
   用户 2026-10-24 拍板：分摊后**门店那一格直接显示最终量**
   （例：东津报 30 桶 + 分到 2.5 箱 ⇒ 那格显示 55 桶）。

   🔴 为什么叠加而不是把量写进 `qtyByUnit`：写进去就改写了业务员报的原始量，
      下一次分摊会以"已被改过的量"为基准 ⇒ 在定稿上再加一遍，永远滚雪球。
      叠加层以报单原值为基准 ⇒ 幂等、清除本期占比即归零、随时可撤销。
   单位：`alloc_box` 是**箱**，门店列是**最小单位** ⇒ 用 `perCase`（与「合计(箱)」同源）
      换算，绝不用别的系数（两处系数一旦不一致，门店列加起来就≠合计箱）。 */
function buildAllocMap(r, allocs) {
  const pc = perCase(r.spec, r.unit, r) || 0
  const list = (Array.isArray(allocs) ? allocs : []).map(x => {
    const sn = String((x && x.store_name) || '').trim()
    const ab = Number(x && x.alloc_box) || 0
    const small = pc > 0 ? ab * pc : ab      // 缺规格 ⇒ 按 1:1（与 boxesOf 的降级一致）
    return { sn, small }
  }).filter(o => o.sn && Math.abs(o.small) > 1e-9)
  /* v896：小单位**不可再拆**（瓶/组/袋没有半份）—— 后端按箱浮点分出来的量，
     在这里一次修匀成整数（最大余数法，见 calc.js::intAllocSmall）。
     🔴 这是**唯一收口**：面板回填（onAllocApplied）与本页装载（applyAllocToAllRows）
        都走它 ⇒ 屏幕上看到的一组整数，与网格、合计、悬停说明永远是同一份，不会再分叉。 */
  const ints = intAllocSmall(list.map(o => o.small))
  /* 🔴 v915（2026-11-15 用户拍板）：**减单不分摊** —— 只叠加 > 0 的分摊量。
     理由：减单多半是"仓库有货所以少向厂家订"，若把它摊到门店头上，等于把门店的提货单
     也减了 ⇒ 仓库那批货永远分不出去。⇒ 门店列只加工单，绝不做减法。
     这一行同时兜住了三类历史/旁路来源：
       · 期次 46/47 已落库的 301 行负数分摊（不再把门店列压下去）；
       · 老客户端/深链仍可能提交负数的面板；
       · 后端万一还返回负数（本版后端已改成只对加单生成分摊行）。
     ⚠️ 别改成"负数取绝对值再叠加" —— 那是把减单变成加单，方向反了。 */
  const map = {}
  list.forEach((o, i) => { if (ints[i] > 0) map[o.sn] = ints[i] })
  return map
}
function applyAllocToRow(r, allocs) {
  if (!r) return
  const map = buildAllocMap(r, allocs)
  const keys = Object.keys(map)
  const next = keys.length ? map : null
  // 只有真的变了才赋值 —— 否则每次重新装载都会把全部行对象写成新引用（全表重渲染）
  if (JSON.stringify(r.allocByStore || null) !== JSON.stringify(next)) r.allocByStore = next
  if (r.allocTaken) r.allocTaken = null     // 新一轮分摊 ⇒ 之前"用户接管过"的格作废（以新分摊为准）
}
/* 全表重算（装载完 ptAlloc / 刷新角标时调用一次，不是每格） */
function applyAllocToAllRows() {
  const rows = (cross.value && cross.value.rows) || []
  if (!rows.length) return
  const m = ptAlloc.value || {}
  const _noAlloc = !Object.keys(m).length     // 本期服务端一条分摊都没有
  for (const r of rows) {
    const pid = Number(r && r.product_id)
    /* v897：**本地未保存的回填优先** —— 服务端快照不得覆盖它。
       （否则 applied 后的 loadPtGap 会把刚叠上去的门店列擦掉，见 allocPendingPids 注释） */
    if (pid && allocPendingPids.has(pid)) continue
    /* 本期没有分摊 ⇒ 把残留的叠加层清掉（否则清除占比后门店列还挂着旧量）。
       ⚠️ 这条必须在 pending 判断**之后**：它清的是全表，会把未保存的回填一起擦掉。 */
    if (_noAlloc) { if (r.allocByStore) r.allocByStore = null; continue }
    const it = m[pid]
    applyAllocToRow(r, (it && it.rows) || [])
  }
}
/* 门店格的**显示值**：报量 + 分摊（用户手动改过那一格则只显示他自己填的）
   ⚠️ 没有分摊时必须原样返回原串（null/空 ⇒ ''）—— 直接返回 0 会让几千个空格子
      凭空冒出「0」，那是纯视觉噪声，还会被误当成"报过 0"。 */
function qtyCellShown(r, store) {
  const raw = (r && r.qtyByUnit) ? r.qtyByUnit[store] : undefined
  const add = allocOfStore(r, store)
  if (!add) return (raw == null || raw === '') ? '' : (parseInt(raw) || 0)
  const base = parseInt(raw || 0) || 0
  return Math.round((base + add) * 1000) / 1000
}
/* v925（用户 2026-11-16）：「编辑态下网格里报单数量为 0 的格子还显示 0，请与查看态一致 ——
   0 时不显示数字，让人一眼分出哪些商品已有报单」。
   🔴 线上实测依据（不是凭感觉）：
      · 查看态 861 个报单格，文本 "0" **0 个**、空 823 个、有数字 38 个
        —— 后端对未报单的单位给 null/''，所以查看态本来就是空的；
      · 编辑态 `input.cell-qty` 里 `value === "0"` 的有 **4000 个**（总共 4290 个）
        —— 满屏 0 把"有报单"的那 110 格彻底淹没，这正是用户说的"分不出来"。
   ⇒ 只在**显示层**转空。`qtyCellShown` 的口径一个字没改（合计 / 列合计 / 保存 / 分摊 /
     导出 / 复制全走它），所以录入、修改、保存行为零变化。
   ⚠️ 「用户正在敲 0 时不能被抹成空框」这件事**不在这里解决**（v925 曾用 `focused` 硬显示 0，
      反而把空格子点成 "60"）—— 现由 ForecastRow 的 `qtyTyping` 原串缓冲负责，见下面 v947。
   ⚠️ 不要图省事写成 `!v`：空值是 `''`（未报单）、0 是数字 0，虽然都能过，
      但混在一起以后没法区分"没填"与"填了零"（导出/核对时口径不同）。 */
/* 🔴 v947（用户 2026-11-16「空格子敲 6 变成 60」）：**这里不再有 `focused` 参数**。
   v925 曾在「这一格正在编辑」时照常显示 0，为的是用户敲 "0" 时不被抹成空框 ——
   但那个分支的副作用是：**空格子点进去先冒出 "0"**（光标被挤到 0 位），
   再敲 6 就拼成 "60"，失焦存成 60。真机取证：`聚焦后 value="0" caret=0` → `敲 6 后 "60"`。
   ⇒ 现在改为：显示层永远「0 就是空」；"正在输入的原串"由 ForecastRow 内的 `qtyTyping`
      缓冲负责（编辑中的那一格显示用户自己敲的字，失焦即回到本函数）。
   ⚠️ 别把 focused 参数加回来 —— 那等于把「点一下凭空多一个 0」重新塞回渲染里。 */
function qtyCellDisplay(r, store) {
  const v = qtyCellShown(r, store)
  if (v === '' || v == null) return ''
  return Number(v) === 0 ? '' : v
}
/* v896（用户 2026-11-15 需求③）：分摊回填的着色与悬停说明。
   · 着色：**加单绿 / 减单红**（用户拍板）。只在真分摊了才上色 —— 原报未动的格子
     保持中性，否则整表染色就成了噪音；`allocOfStore` 已处理「用户接管」，
     手改过那格返 0 ⇒ 自动褪色，屏幕数字与颜色不会打架。
   · 悬停：原报 → 加减单 → 定稿 三段。整箱时附箱数（业务按箱下单），带零头不附
     ——「25.333 箱」这种话没人这么讲。 */
function qtyAllocCls(r, store) {
  const d = allocOfStore(r, store)
  if (!d) return ''
  return d > 0 ? 'alloc-up' : 'alloc-down'
}
/* v903（用户 2026-11-15「网格里的悬浮弹窗样式好像不一样」）——
   门店报单格的悬停说明改走**自绘浮层**，与加减单格同一套外观；返回值从"一行字符串"
   改成**行数组**（三段推理各占一行）。
   旧版把 31 个字用全角空格拼成一行塞进原生 `title`：系统框不换行、不能加粗、~1 秒延迟，
   与相邻的加减单格（白底浮层、分段加粗）并排出现，一眼就是两套东西。
   空数组 = 本格没有悬停内容（`tip-wrap` 的虚线下划线仍按 `.length` 判，同一把尺子）。 */
function qtyAllocTipLines(r, store) {
  const d = allocOfStore(r, store)
  if (!d) return []
  const raw = (r && r.qtyByUnit) ? r.qtyByUnit[store] : undefined
  const base = parseInt(raw || 0) || 0
  const u = (r && r.unit) || '小单位'
  const pc = perCase(r.spec, r.unit, r) || 0
  const box = (v) => {
    if (!(pc > 0)) return ''
    const b = v / pc
    return Math.abs(b - Math.round(b)) < 1e-6 ? `（${Math.round(b)} 箱）` : ''
  }
  return [
    `原报 ${base} ${u}${box(base)}`,
    `${d > 0 ? '＋ 加单' : '− 减单'} ${Math.abs(d)} ${u}${box(Math.abs(d))}`,
    `⇒ 定稿 ${base + d} ${u}${box(base + d)}`
  ]
}

/* v903：「最终下单为负」的悬停说明 —— 原是原生 title 里一句 60 字的长话，
   与门店报单格那三行属于同一族（都是"这格数字是怎么来的"），统一走浮层。 */
function finalNegTipLines(r) {
  if (rowFinalQty(r) >= 0) return []
  return [
    '最终下单为负：加减单的负数比「合计(箱)」还大。',
    '厂商不拆零发货，负数量无法下单 —— 请核对加减单。'
  ]
}
/* 门店格被手动编辑 ⇒ 该格视为"用户接管"，此后不再叠加分摊（否则用户填 60，界面会显示 60+分摊）。
   ⚠️ 只标这一格，不影响同一行别的门店 —— 用户常常只调一个店。 */
function qtyCellTakeOver(r, store) {
  if (!r || !store) return
  const m = (r && r.allocByStore) || null
  if (!m || !m[store]) return
  if (r.allocTaken && r.allocTaken[store]) return
  r.allocTaken = Object.assign({}, r.allocTaken || {}, { [store]: true })
}
function onQtyCellInput(e, r, store) {
  qtyCellTakeOver(r, store)
  numInput(e, r.qtyByUnit, store)
}
function onQtyCellCommit(e, r, store) {
  qtyCellTakeOver(r, store)
  numCommit(e, r.qtyByUnit, store)
}

/* 加单列角标的**唯一取值处**（渲染与悬停都读它，免得两处各判一次口径）。
   返回 {kind, text, gap, alloc, short}；null = 这个商品本期没有可显示的加单依据。

   v318 新增第四态 `short`（**分不满**）：
     `kind:'done'` 只说「加6」，但经理填的可能是 9 —— 「说加 9 实际只加了 6」这件事此前
     **只写在服务端 warning 日志里**，界面上完全看不出来。现在角标直接点名「加6 ⚠差3」。
     🔴 判据用 `fully_applied === false`（**严格等于 false**），不用 `!fully_applied`：
        旧版后端响应里没有这个键 ⇒ `!undefined` 为真 ⇒ 会对每一行都误报 ⚠。
        严格比对让「后端还没上线」这一态自然降级为「不显示告警」。 */
/* v895：后端下发的量全是**箱**（gap_total_box / alloc_box / final_box…），但「加减单」列
   从 v895 起说**小单位**。悬停与角标若还写「6 箱」，用户会拿着格子里的「-144 组」对不上，
   于是以为系统算错了。⇒ 所有露在界面上的箱数都过这一个换算。
   ⚠️ 只用于**展示**；落库/接口仍走箱（别拿它的输出当参数传回去）。

   🔴 v898（用户 2026-11-15 报障：「保存分摊后，有减单的那一行显示『减4组 -4组』」）——
      这里原来是 `Math.round(v*pc*100)/100`（**两位小数**），于是：
        · 后端 `total_delta` 是箱级浮点（−0.335 箱）× 12 = **−4.02 组**，
          原样印在角标上；而同一格的输入框里是 **−4** ⇒ 一格里两个数看着互相矛盾；
        · 更糟：`short_box` 的浮点噪声（0.0017 箱 × 12 = 0.02 组）**凭空造出**一条
          「⚠差0.02 组」的"分不满"告警（真机取证：减19.99 杯、减9.99 瓶 ⚠差0.02 瓶）。
      v895/v896 已定「小单位不许再拆」⇒ 露在界面上的小单位一律**取整**，
      不足半个小单位按 0。所有消费者（角标/悬停/判据）都走 ptSmallInt，只有一处。
      ⚠️ 箱级（pc ≤ 1）仍保留两位小数 —— 那是**箱**不是小单位，取整会篡改真实值。 */
function ptSmallInt(r, box) {
  const pc = perCase(r && r.spec, r && r.unit, r)
  const v = Number(box) || 0
  return pc > 0 ? Math.round(v * pc) : Math.round(v)
}
function ptSmallTxt(r, box) {
  const pc = perCase(r && r.spec, r && r.unit, r)
  if (!(pc > 0) || pc === 1) return fmt(Math.round((Number(box) || 0) * 100) / 100) + ' 箱'
  return fmt(ptSmallInt(r, box)) + ' ' + String((r && r.unit) || '小单位')
}
/* v899：这一行的分摊**是否已经落下**（编辑态「分摊」按钮据此改文案/改色，查看态据此出绿勾）。
   🔴 三源取或，缺一个就会说假话：
     ① `ptAlloc` 有分配行 —— 已存到服务端（点过汇总表「保存」之后）；
     ② `r.allocByStore` —— 分摊面板「保存本期占比并回填」刚回填、**还没保存**（v897 那一态：
        门店列已经染色了，按钮若还说"没分"就是自相矛盾）；
     ③ `allocPendingPids` 里还挂着 —— 回填过、服务端快照尚未刷新（v897 的本地优先）。
   ⚠️ 不要只看 ①：v897 的事故正是"本地已回填、服务端还没有"，那一瞬间按钮会闪回「分摊」。 */
function allocApplied(r) {
  const pid = Number(r && r.product_id)
  if (!pid) return false
  const a = ptAlloc.value[pid] || null
  if (a && (a.rows || []).length) return true
  if (r && r.allocByStore && Object.keys(r.allocByStore).length) return true
  return allocPendingPids.has(pid)
}
/* 已落地的分摊挂在几个人/门店头上（按钮悬停用）。三源同上，取能拿到的那一个。 */
function allocLandedCount(r) {
  const pid = Number(r && r.product_id)
  const a = pid ? (ptAlloc.value[pid] || null) : null
  const rows = (a && (a.rows || []).length) || 0
  if (rows) return rows
  if (r && r.allocByStore) return Object.keys(r.allocByStore).length
  return 0
}
function ptExtraMark(r, viewOnly) {
  const pid = Number(r && r.product_id)
  if (!pid) return null
  const g = ptGap.value[pid] || null
  const a = ptAlloc.value[pid] || null
  const gap = g ? Number(g.gap_total_box) : null
  const ops = (g && g.operators) || []
  const hasAlloc = !!(a && (a.rows || []).length)
  // ── v336 第五态「悬空」：**本行填了加单、却一个人都分不到** ────────────────
  // 用户原话：「这样用户知道**到底加没加上**」。此前这一类**完全静默** ——
  //   角标不出现、零报错，经理填了 12 箱以为分出去了，实际没有任何落点。
  // 🔴 判据取「后端下发的 `alloc_members` 是否为空」，**不取**"有没有分配行"：
  //   后者在编辑态（还没保存）恒为空 ⇒ 会把**每一行**都标成悬空（纯噪音）。
  //   「有没有人可分」与「保存了没有」无关，它只取决于事实（有人报过 / 有承接人）。
  if (ptExtraAlert(r) === 'void') {
    return { kind: 'void', text: '悬空', gap, alloc: null, short: 0 }
  }
  if (!hasAlloc && !(ops.length && gap > 0)) return null
  if (hasAlloc) {
    /* 已分配 ⇒ 角标说**结果**（经理要知道自己那一笔最终落了什么）。
       🔴 v898：**结果与格子里的数相同时不出角标**（用户 2026-11-15 报障：
           「保存分摊数据后，加减单列有减单的那一行显示『减4组 -4组』」——
           前半是它、后半是输入框，两个数本来就相等：分摊会把合计写回整行）。
           角标的职责只有两条：**有没有落上**、**差多少**。与格子重复时信息量为 0，
           一格里并排两个数反而让人以为其中一个是错的（尤其浮点会让它显示成 4.02）。
           ⚠️ 只删「文本」，返回对象仍要给 —— 悬停那张「分给谁各多少」的表靠它挂着
           （见模板 `v-if="ctx.ptExtraMark(row)"`）；文本为空时绝对定位的空 `<b>` 不占位。 */
    const d = Number(a.total_delta) || 0
    const shortS = ptSmallInt(r, a.short_box)          // 小单位整数：不足半个 = 没差
    const notFull = a.fully_applied === false && shortS > 0
    const got = Math.abs(ptSmallInt(r, d))             // 实际分出去多少（小单位）
    const own = Math.round(Math.abs(extraShowSmall(r)))
    /* ⚠️ `got === own` 在「已分摊」时几乎恒成立（`extraShowSmall` 本身就是 allocSum，
       见 calc.js 的 B4 优先级）⇒ done 态**不再重复数字**。
       分不满时走 ⚠差；`got === 0`（分出去的是 0）也不许拼「减0」出来。
       🔴 v899（用户拍板）：**编辑态由「已分」按钮承载状态，角标留空**；
          查看态没有按钮 ⇒ 角标给一个绿色 `✓`。同一件事永远只有一个通道，
          这正是 v898「按钮 + 角标同时说一句」的解法。
          ⚠️ 但还有一种"没有按钮的编辑格"：**只有 1 个人可承接**（分摊是恒等映射，
              v336 起刻意不出按钮）或已被分过而名册变了。那里按钮不存在 ⇒ 角标照出 ✓，
              否则「已分摊」在这些行上彻底静默。判据就是"按钮在不在"，不另立规则。 */
    if (!notFull && (got === own || got === 0)) {
      const showTick = !!viewOnly || !hasAllocTarget(r)
      return { kind: 'done', text: showTick ? '✓' : '', gap, alloc: a, short: 0 }
    }
    return {
      kind: notFull ? 'short' : 'done',
      /* v898：文案去掉单位、且「分不满」只报**缺口** —— 总量就在左边输入框里。
         旧文案 `减9.99 瓶 ⚠差0.02 瓶` 实测宽 118.8px，比格子（112px）还宽 ⇒ 溢出压到
         「最终下单」列上。现在 `减4` / `⚠差3` / `缺4` 都在 32px 内，与右对齐的数字不撞。 */
      text: notFull
        ? '⚠差' + fmt(shortS)
        : (d >= 0 ? '加' : '减') + fmt(got),          // got 为 0（纯浮点残留）= 只剩符号，不出
      gap, alloc: a, short: notFull ? a.short_box : 0
    }
  }
  return { kind: 'gap', text: '缺' + fmt(ptSmallInt(r, gap)), gap, alloc: null, short: 0 }
}

/* ══════════════════════════════════════════════════════════════════════════
   v336 · 加/减单分摊「到底加没加上」的**即时反馈**（用户 2026-09-30）

   用户原话：「把加单的那个数字变红，鼠标悬停可以看到这个数是怎么来的，
   这样用户知道到底加没加上」——并补充「变红只是举例，你按自己的 UI 规范选更好的方案」。

   🔴 为什么**不用红色**（这是本轮唯一需要解释的设计取舍）：
      红色在本汇总表已被三处占用且语义已固定 ——
        · `.cell-minus`（加单格**填了负数**= 减单）：红字 + 加粗（v904 起去掉了那圈 1px 红框，
          见 CSS 里 `.cell-input.cell-minus` 上方那段）；
        · 单元格硬错角标 `.cell-err-dot`（重复条码 / 超上限…）；
        · `.final-neg`（最终下单被减成负数 = **真的算不通**）。
      再给红色加上「没人可分」这一义，用户就会「看到红就以为这一格填错了」——
      而**没人可分根本不是填错**：加单量本身完全合法，缺的是别处的数据
      （没人报过这个商品 / 目标没填承接人）。⇒ 用 `--war`（橙）：
      与 `moq-below`、角标 `has-gap` 同族语义 —— **值得注意，但不是错误**。
      红色继续专属「填错了 / 算不通」。

   通道分配（互不遮挡，沿用既有的四通道布局）：
       数字颜色   · 减单 ⇒ 红（既有，不动）
                  · 悬空 ⇒ **橙 + 加粗**（新增；负数时红优先，橙条仍给）
       左侧竖条   · 悬空 ⇒ 橙实线 2px   · 分不满 ⇒ 橙虚线（新增）
       角标(右上) · `悬空` / `加6 ⚠差3`（既有体系扩展）
       悬停       · **完整来源**：按什么依据、分给谁各多少、为什么分不出去
   ══════════════════════════════════════════════════════════════════════════ */

/* 可分摊对象 —— **前端只读后端下发的那一份**，绝不自己判（v336 单一实现）。
   后端 `_alloc_members_of()` 同时驱动「保存落库」与「本判据」，三处同源。 */
function allocMembers(r) {
  const pid = Number(r && r.product_id)
  if (!pid) return []
  const g = ptGap.value[pid] || null
  return (g && g.alloc_members) || []
}
/* 占比来源：'target' = 目标分解档案（可改、全期生效）/ 'reported' = 本期报单量推导（只读） */
function allocBasis(r) {
  const pid = Number(r && r.product_id)
  const g = pid ? (ptGap.value[pid] || null) : null
  return (g && g.alloc_basis) || ''
}

/* 加单格的**告警态**（唯一取值处：模板 class、角标、悬停三处都读它）
     ''      —— 正常：没填 / 已落上 / 只是还没保存
     'void'  —— **无人可分**：这笔加单不会有任何落点（必须显式告知）
     'short' —— 已保存且有分配行，但**没分满**（说加 9 实际加了 6） */
function ptExtraAlert(r) {
  /* v895：判据取**显示值**（含系统预填）—— 预填不写字段，读 r.extraQty 会让
     「预填了 −8 瓶、但一个人都分不到」的行完全静默（正是 v336 修过的那个病）。 */
  const eq = extraShowSmall(r)
  /* v916：**减单不参与这套告警** —— 减单按口径不分摊（v915 用户拍板），
     所以「一个人都分不到」「分不满」这两件事对它根本不成立。
     旧判据用 `Math.abs(eq)`，减单行会被标成「悬空」+ 红竖条，悬停还指路"让人报单 / 建目标"，
     等于拿一条已经不存在的规矩报警 ⇒ 只有**加单**才谈得上"分没分出去"。 */
  if (!(eq > 0.5)) return ''                          // 没有量、或本行是减单 ⇒ 无事发生
  const a = ptAlloc.value[Number(r.product_id)] || null
  if (a && (a.rows || []).length) {
    // 已有分配结果 ⇒ 按**实际结果**判（与角标同源判据）
    // v898：门槛按小单位整数 —— `short_box` 的浮点残留（0.0017 箱 × 12 = 0.02 组）
    //   曾被判成「分不满」，于是整格挂上红虚线竖条 + 「⚠差0.02 组」，凭空报警。
    return (a.fully_applied === false && ptSmallInt(r, a.short_box) > 0) ? 'short' : ''
  }
  // 还没有分配结果 ⇒ 只有「**一个人都分不到**」才是真问题（保存后也不会有落点）
  // ── v657：判据加一层「候选池也为空」—— 名册里有人时这不是死路：点本格右下角
  //    「分摊」就能勾选承接人（勾选模式）。此时若还标「悬空」等于说假话
  //    （明明有路可走），而「悬空」的橙色告警样式会被当成"这一格出事了"。
  //    改由 `ptExtraTip` 指路（见该函数 no_mem 分支）。
  return (allocMembers(r).length || allocPool.value.length) ? '' : 'void'
}
/* 加单格容器的类（左侧竖条走它：在 input 上做 box-shadow 会被单元格裁剪） */
function ptExtraCellCls(r) {
  const s = ptExtraAlert(r)
  return s ? ('xm-' + s) : ''
}

/* ── v342：「报单挂不上人」的**成因**必须分类说清（老板 2026-09-30 拍板 A）────────
   旧文案一律说「报单列头没在「报单配置」里对应到「报单人」」——
   生产实测这是**假话**：分销商「唐成」清清楚楚列在「报单配置」里、状态正常，
   只是登记为**外部客户账号**。经理照着这句话去翻配置 ⇒ **永远翻不出问题**。

   🔴 判据唯一来源 = 后端下发的 `unmapped_split`（`avg-target` 的 `unmapped_split`），
      与后端「归谁头上」用的是同一份判据 ⇒ 界面说的原因不可能与系统做法分叉：
      · external —— 外部客户账号（分销商）。**按既定口径不参与内部业绩分摊**，无需处理；
      · inactive —— 该列头的配置**已停用**（v343）：停用后不再计入报单汇总。**有正门** ——
                    去「报单配置」点「启用」即可恢复 ⇒ 属于**要处理**的那一类（要给指引）；
      · nomap    —— 列头从没在「报单配置」里登记过（如经理自建的「备货」列）；
      · empty    —— 登记了，但没绑定报单人。
   拿不到 `unmapped_split`（后端未上线 / 老版本）⇒ **降级为中性说法**，
   **绝不**再把「没在「报单配置」里对应」当成唯一原因 —— 那等于把假话又写回去。

   ⚠️ 两处（本行加单格悬停 / 编辑格内提示）**必须共用这两个函数** ——
      同一件事只能有一个说法，各写一遍就是 v336b 修过的那个病（悬停说 A、格内说 B）。 */
function unmappedSplit(g) {
  const sp = (g && g.unmapped_split) || null
  return (sp && typeof sp === 'object') ? sp : null
}

/* 成因说明（多行）。总量为 0 ⇒ 返回空数组（调用方走「本期没人报过」那条分支）。 */
function unmappedCauseLines(g) {
  const tot = Number(g && g.unmapped_box) || 0
  if (!(tot > 0)) return []
  const sp = unmappedSplit(g)
  if (!sp) {
    // 后端没给分类 ⇒ **中性**说法：列出可能性，不下断言（不说假话是第一原则）
    return ['这 ' + fmt(tot) + ' 箱报单没能算到任何人头上：可能是报单列头没在「报单配置」里'
            + '对应到报单人，也可能该列头是**外部客户账号**（外部客户的报量不参与内部分摊），'
            + '还可能该列头的配置**已经停用**（停用后不再计入报单汇总）。']
  }
  const L = []
  const ext = sp.external || null
  const inactive = sp.inactive || null      // v343：配置已停用 ⇒ 不再计入报单汇总
  const nomap = sp.nomap || null
  const empty = sp.empty || null
  if (ext) {
    L.push('其中 ' + fmt(ext.box) + ' 箱来自**外部客户账号**（' + (ext.columns || []).join('、')
           + '）—— 外部客户的分销报量**不参与内部业绩分摊**，属正常，不用处理。')
  }
  if (inactive) {
    L.push((ext ? '另有 ' : '') + fmt(inactive.box) + ' 箱的报单列头（'
           + (inactive.columns || []).join('、') + '）在「报单配置」里**已经停用** —— '
           + '停用后该列不再计入报单汇总。要恢复请把那条配置**启用**。')
  }
  if (nomap) {
    L.push((ext || inactive ? '另有 ' : '') + fmt(nomap.box) + ' 箱的报单列头（'
           + (nomap.columns || []).join('、') + '）**还没在「报单配置」里对应到报单人**。')
  }
  if (empty) {
    L.push((ext || inactive || nomap ? '另有 ' : '') + fmt(empty.box) + ' 箱的报单列头（'
           + (empty.columns || []).join('、') + '）在「报单配置」里**已登记、但没有绑定报单人**。')
  }
  return L
}

/* 修复路径（**只针对真要处理的那几类**）。只有外部客户 ⇒ 返回空串（不多给无用指引）。 */
function unmappedFixLine(g) {
  const sp = unmappedSplit(g)
  if (!sp) return '要让它生效：去「报单配置」把该列头对应到报单人。'
  const need = []
  if (sp.nomap || sp.empty) need.push('把该列头对应到报单人')
  if (sp.inactive) need.push('把已停用的那条**启用**')   // v343：停用有正门（可启用恢复）
  if (!need.length) return ''                            // 只有外部客户 ⇒ 无需处理
  return '要让它生效：去「报单配置」' + need.join('，或') + '。'
}

/* 加减单格的悬停说明 —— 直接回答用户那一问：**「这个数是怎么来的 / 到底加没加上」**
   v895：整段从小单位重写。三个必须说清的层次（少一层就会出现"我看得见数、不知道是谁给的"）：
     ① 这个数是**系统预填**还是**你填的**（判据 extraIsAuto）；
     ② 预填的算法（合计多少小单位 → 最终下单几箱 → 差多少）；
     ③ 这个量分到谁头上（沿用 v336/v657 的原算路，只把单位换成小单位）。 */
/* v903：改单态**专有**的一段 —— 这一格填了之后会分给谁各多少（**预演，不是结果**）。
   分工：`ptExtraTip` 讲"差额怎么来的 / 已经分到谁"；这里只讲"还没分的话会怎么分"。
   查看态不显示（那里没有输入框，"你填的"是假话）；已分配时也不显示（`ptExtraTip`
   已经给了**实际**落账明细，再给一份预演就是同屏两个同名数）。
   这段原先在 `ptExtraInputTitle` 里，连同"分不到人"那几条一起挂在 input 的原生 title 上
   —— 而同一个 input 还挂着 `.tip-portal` 浮层 ⇒ 悬停一次弹两个框（v903 用户报"样式不一样"）。 */
function ptExtraPreviewLines(r) {
  if (allocApplied(r)) return []
  /* v916：**减单不做预演** —— v915 起减单不分摊，而这段是"保存时会怎么分"的预告。
     旧版对减单行照样逐人列出「⇒ 减 1.07 组」，读起来正好是系统准备把门店提货量减掉，
     与实际行为（门店列一个字不动）完全相反。只有加单才谈得上"分给谁"。 */
  if (!(extraShowSmall(r) > 0.5)) return []
  const mem = allocMembers(r)
  if (!mem.length) return []
  const pc = perCase(r && r.spec, r && r.unit, r)
  const U = (r && r.unit) || '小单位'
  const eq = extraShowSmall(r)
  const _bs = allocBasis(r)
  const L = ['按' + (_bs === 'override'
                 ? '**本期临时占比**（只影响本期，未改商品目标档案）'
                 : (_bs === 'reported'
                    ? '**本期各人报单量**（原本自动推导；可在「分摊」里改成本期专用占比）'
                    : '**商品目标分解占比**（档案配置，改了全期生效）'))
         + '分给 ' + mem.length + ' 个门店/人：']
  mem.forEach(m => {
    // v658：分摊对象是**门店**（可能同一员工多门店）⇒ 名字优先显示门店
    const nm = m.store_name || m.employee_name || ('员工' + m.employee_id)
    const al = eq * (Number(m.ratio) || 0) / 100
    /* v895：这一段必须与上面同一个单位（小单位），否则同一条悬停里"减 2 瓶"与
       "报 12 箱"并排出现，用户没法把两个数连起来算。 */
    const rep = pc > 0 ? Math.round((Number(m.reported_box) || 0) * pc) : 0
    L.push('· ' + nm + '：占比 ' + fmt(m.ratio) + '% ⇒ '
           + (al >= 0 ? '加' : '减') + ' ' + fmt(Math.abs(al)) + ' ' + U
           + '（本期报 ' + fmt(rep) + ' ' + U + '）')
  })
  /* v899：按钮文案分二态，指引里必须写对那两个字 */
  L.push(mem.length === 1
    ? '只有 1 人可承接 ⇒ 保存汇总表时**自动全部给他**，不必手动分摊。'
    : `保存汇总表时自动生效；要调占比，点本格右侧的 ${allocApplied(r) ? '「已分」' : '「分摊」'}。`)
  return L
}

/* 「分摊」按钮的悬停说明 —— 依据必须说清（两种来源改不改得动完全不同）。
   v903：与其它长文案一起改走自绘浮层 ⇒ 返回**行数组**（一句一行，别再用一行塞满）。 */
function ptAllocBtnTipLines(r) {
  const _bs = allocBasis(r)
  const src = _bs === 'override' ? '本期临时占比（只影响本期）'
    : (_bs === 'reported' ? '本期各人报单量（该商品本月没有目标；改动会存成本期专用占比）'
                          : '商品目标分解占比')
  const eq = extraShowSmall(r)
  const U = (r && r.unit) || '小单位'
  /* v899：按钮文案二态（分摊 / 已分），悬停必须跟着改 ——
     已分时再说「把这一行的加减单分到各门店」是假话（已经分过了）。 */
  if (allocApplied(r)) {
    const n = allocLandedCount(r)
    return [
      `已分摊：按「${src}」分给 ${n} 个门店/人`,
      '点开可改占比或重新分摊（改占比只影响本期还是全期，见面板内提示）'
    ]
  }
  /* v916：按钮**只在加单行出现**（`hasAllocTarget` 判 eq > 0.5）⇒ 这里不必再分「加/减」，
     旧文案的 `eq > 0 ? '加' : '减'` 是死分支，且会让读到"减"的人以为减单也能分。 */
  const head = eq > 0.5
    ? `把这一行的加单（+${fmt(eq)} ${U}）分到各门店`
    : '把这一行的加单分到各门店'
  return [head, `按「${src}」分；可在此直接改占比或加单量`]
}

/* v318 起：本行**能不能打开「按比例分摊」**。
   v336 两处改动（用户拍板方案 B）：
     ① **放宽** —— 判据从「有目标 + 有承接人」改为「**可分摊对象 ≥ 2 人**」。
        无目标商品的承接人 = 本期报单人（后端 `alloc_members` 唯一判定），
        所以「只要填了加单数字、且有人可分」入口就出现。
     ② **收紧** —— **只有 1 人时不弹窗**：分摊是恒等映射（全部给他），
        弹窗纯属打扰；改由加单格悬停告知「保存时自动全部给他」。
   ⚠️ 判据取「可分摊对象」，**不取**「有没有角标」—— 角标还要求"差额 > 0"，
      而经理在**差额为 0** 时同样可能想预分一笔加单。

   v657（2026-10-24 用户拍板）：**再放宽一层** —— 本期一个自然承接人都没有时，
      只要**候选池有人**（报单对象名册）且本行**填了加单量**，按钮也出现：
      点开进入**勾选模式**（从名册里挑承接人，默认全不勾）。
      ⚠️ 刻意**不**放宽「只有 1 个自然承接人」—— v336 方案 B 拍板过那是恒等映射。

   v895（2026-11-15 用户拍板）：**只在这两种情况下出按钮** ——
      ① 系统为了凑整箱，在「加减单」里预填了数（向下取整的零头）；② 用户自己填了加减单。
      ⇒ 判据从「有人可分」改成「**先有量、再有人**」：
        `|加减单(小单位)| < 0.5` 时一律不出 —— 没东西可分，按钮只会占地方。
      旧实现只要有两个报单人就把按钮铺满整张表（用户原话：「只要有报单就出现」）。
      ⚠️ 判据取 `extraShowSmall`（含**预填**）而不是 `r.extraQty` —— 预填是派生值、
         从不写进字段；读 `r.extraQty` 会让"预填了但没手填"的行永远不出按钮，
         而那恰恰是新流程下的**主要**场景。 */
/* v915（2026-11-15 用户拍板）：**减单不分摊，只有加单才分摊**。
   老板原话：「减单很大一部分原因是仓库有货才减单，但如果做成分摊把提货单减掉，
   那么仓库里的货永远分不出去」。
   ⇒ 减单只减「向厂家订的量」（最终下单），**不动门店提货量**（门店列 = 报单原值）。
     所以减单行根本没有"分摊"这件事可做 —— 按钮不该出现（出现就是引导用户去做错的事）。
   ⚠️ 判据是 `extraShowSmall(r) > 0.5`（小单位整数，不足半个 = 没有），
      不是 `!== 0` —— 老实现是 `Math.abs(...) < 0.5` 取反，把负的减单也算进来了。 */
function hasAllocTarget(r) {
  if (!(extraShowSmall(r) > 0.5)) return false
  const mem = allocMembers(r).length
  if (mem >= 2) return true
  return mem === 0 && allocPool.value.length > 0
}

/* ══════════════════════════════════════════════════════════════════════════
   v318 · 一键分摊（预演台）

   定位：**不是再发明一次分摊**。算法（后端 `domain/product_targets.allocate`）、比例档案
   （`product_target_alloc.ratio`）都早已存在；本弹窗只做「一屏预览 + 可改比例 + 实时校验」。

   🔴 三条纪律（绕开就会重演本项目反复栽的同一类坑）：
     ① **预览必须调后端**（`/extra-alloc/preview`），前端**绝不另写一份 allocate**：
        减单的「夹断到 0 后按相对占比重分」是边界敏感的，两份实现必然在边界上给出两个答案
        —— 而这页的数字要拿去跟业务员对账（「同屏两个同名数对不上」）。
     ② **比例写档案**（`PUT /api/product-targets/{tid}`），不是本期一次性覆盖 —— 用户原文
        「系统既定分摊比例」指的就是档案。⚠️ 副作用：**全期生效**，弹窗里必须红字说清。
     ③ **加单量仍随「保存汇总表」落库**（本弹窗只把它回填到本行）—— 与既有落库时机一致，
        不新增第二条写路径。
   ══════════════════════════════════════════════════════════════════════════ */

/* 悬停说明 = 「这一格加单量是怎么来的」的完整算路：差额怎么算 → 是否已按占比分到人。
   返回字符串数组（多行），模板里逐行渲染。**不在这里做任何运算**，只做文案。 */
/* v916：减单行唯一那句解释（悬停与面板说同一件事，不再各写一遍）。
   用户原话：「减单很大一部分原因是仓库有货才减单，如果分摊把提货单减掉，
   那么仓库里的货永远分不出去」⇒ 必须说清"少订的量去哪了"，
   否则减单行右下角没有「分摊」按钮，用户会以为系统把这一笔弄丢了。 */
function negNoAllocLine(eq, U) {
  return `减单 ${fmt(Math.abs(eq))} ${U} —— **不分摊**：只减「向厂家订的量」（最终下单），`
    + `门店提货量保持报单原值，差额由仓库现货顶上。`
}
function ptExtraTip(r, editable) {
  const pid = Number(r && r.product_id)
  const g = ptGap.value[pid] || null
  const a = ptAlloc.value[pid] || null
  const _void = ptExtraAlert(r) === 'void'
  const U = (r && r.unit) || '小单位'
  const eq = extraShowSmall(r)
  /* v903：**「系统预填是什么」与「这一格怎么填」并进这一份文案** ——
     它们原先挂在改单态 input 的原生 `title`（`ptExtraInputTitle`）上，而同一个 input
     还挂着本浮层 ⇒ **同一格弹两个框**；更糟的是原生框不吃 `\n`，几百字挤成一坨。
     现在两态共用这一个来源，`editable` 只决定"能不能填"那几句给不给
     （查看态说了是假话：那里根本没有输入框）。 */
  const _auto = extraIsAuto(r) && !rowHasAlloc(r)
  /* v923：原来这里有个 `_idle`（改单态 + 本格为 0 ⇒ 教一遍「可填负数」）。
     现在入口 `openPtTip` 就把「0 不弹」拦掉了 ⇒ 这一支永远进不来，删掉。
     那句「可填负数 = 减单」没有丢：它属于**列级口径**，已由表头「加减单(小单位)」的
     「?」口径说明（`amtNote`）与工具栏「取整」弹层承担，不该在每一行重复。 */
  /* v916：本行是减单 —— 必须有一条常驻解释，否则用户填完发现右下角没有「分摊」按钮，
     会以为入口丢了。口径：减单不分摊（v915 用户拍板）。 */
  const _neg = eq < -0.5
  if (!g && !a && !_void && !_auto && !_neg) return []
  const L = []
  if (_auto) {
    const _dir = roundDirOf(r) === 'up' ? '向上' : '向下'
    L.push(`系统预填（${_dir}取整）：合计 ${fmt(rowSumAll(r))} ${U} ≈ ${fmt(rowBoxes(r))} 箱`
           + ` ⇒ 最终下单 ${fmt(rowFinalQty(r))} 箱 ⇒ ${eq > 0 ? '多订' : '少订'} ${fmt(Math.abs(eq))} ${U}`)
    if (editable) {
      L.push(`想改成"${_dir === 'down' ? '零头也订一箱' : '零头不订'}"：点工具栏「取整」切到`
             + `${_dir === 'down' ? '向上' : '向下'}，或直接在格子里填数。`)
    } else {
      L.push('斜体 = 系统算的，不是你填的；进「改单」手填后自动转成你的数。')
    }
    if (_neg) L.push(negNoAllocLine(eq, U))
  } else if (_neg) {
    L.push(negNoAllocLine(eq, U))
  }
  // ── v336：**悬空**（本行填了加单，但一个人都分不到）—— 放在最前，因为它最要紧 ────
  // 此前这一类**完全静默**：角标不出现、零报错，用户无从知道「到底加没加上」。
  if (_void) {
    L.push(`本商品本期加 ${fmt(eq)} ${U} —— **分不到任何人头上**`)
    // v336b：成因有两类，**必须分开说** —— 否则「有人报过、只是报单列头没接上员工」
    //   会被说成「本期没有人报过这个商品」（**假话**），经理会去查一个不存在的问题。
    //   判据取自后端下发的 `unmapped_box`（>0 才下发）：报单列头在「报单配置」里
    //   没对应到「报单人」⇒ 那部分量进不了分摊。生产实测确有此类（某期次某商品 18 箱全挂空）。
    // v342：改成**三类分离**（外部客户 / 未登记 / 登记未绑人）—— 旧文案把三种混成一句
    //   「没在「报单配置」里对应到「报单人」」，而生产上真正的成因是**外部客户账号**，
    //   那句话对「唐成」是假的（他在配置里、状态正常）⇒ 经理永远翻不出问题。
    const _unm = Number(g && g.unmapped_box) || 0
    if (_unm > 0) {
      unmappedCauseLines(g).forEach(x => L.push(x))
      const _fix = unmappedFixLine(g)
      if (_fix) L.push(_fix)
    } else {
      L.push('本期没有人报过这个商品，该商品也没有启用目标（或目标没填分解承接人）'
             + '⇒ 保存汇总表后也不会有任何人的量被调整。')
      L.push('要让它生效：先让业务员在「报单」里报这个商品，'
             + '或在「商品目标」里建目标并填承接人。')
    }
  }
  // ── v657：**候选池有人、但还没勾选** —— 指路，不贴「悬空」标签 ──────────────
  //   `_void` 为假（名册里有人可勾）但也没自然承接人 ⇒ 这笔量**还没有落点**，
  //   只是出路在「分摊」弹窗里。悬停必须说清下一步，否则用户以为已经生效了。
  /* v916：只对**加单**说这句 —— 减单没有落点问题（不分摊），指路只会把人引去干无用的事。 */
  if (!_void && eq > 0.5 && !allocMembers(r).length && allocPool.value.length) {
    const eq2 = extraShowSmall(r)
    L.push(`本商品本期没有人报过、也没有启用目标 —— 这 ${fmt(Math.abs(eq2))} ${(r && r.unit) || '小单位'}`
           + '**还没有落点**，需要手动勾选承接门店。')
    L.push('点本格右侧的「分摊」打开**报单门店名册**（默认全不勾；「平均分配」一键全勾均分），'
           + '应用占比后，还要点汇总表**右上角「保存」**才真正落到各门店名下。')
  }
  if (g && (g.operators || []).length) {
    const avg = Number(g.avg_box) || 0
    L.push(`差额合计 ${ptSmallTxt(r, g.gap_total_box)} —— 均单目标 ${ptSmallTxt(r, avg)}，`
           + `逐人算「均单 − 本人本期报单」，只累计不足的（超报不抵扣别人的缺口）`)
    ;(g.operators || []).forEach(o => {
      // v658：逐门店差额（同一员工两门店各占一行）⇒ 名字优先显示门店
      const nm = o.store_name || o.employee_name || ('员工' + o.employee_id)
      const rb = ptSmallTxt(r, o.reported_box)
      const gp = Number(o.gap_box) || 0
      L.push(`· ${nm}（占比 ${fmt(o.ratio)}%）：报 ${rb}` +
             (gp > 0 ? ` ⇒ 差 ${ptSmallTxt(r, gp)}` : ` ⇒ 已达标`))
    })
    if (Number(g.target_box)) {
      L.push(`月目标 ${fmt(g.target_box)} 箱 · 本月已达成 ${fmt(g.achieved_box)} 箱`
             + `（${g.achieved_src === 'sales' ? '按销售单自动汇总' : '按达成填报录入'}）`
             + ` · 剩余可报 ${Number(g.remaining_periods) || 0} 次到货`)
    }
  }
  if (a && (a.rows || []).length) {
    const d = Number(a.total_delta) || 0
    // v336：**依据必须说出来** —— 占比来源的**含义与影响范围完全不同**
    //   （'target' 改了就全期生效；'reported' 是推导值；'override' 是本期临时设定）。
    //   同屏都是「30%」，不说依据用户根本不知道哪个能改、改了会波及多远。
    //   v339 起第三类：`'override'` = 本期临时占比（只影响本期，未改档案）。
    const _basisTxt = a.basis === 'override'
      ? '按**本期临时占比**（只影响本期，未改商品目标档案）'
      : (a.basis === 'reported'
        ? '按**本期各人报单量**推导的占比（该商品本月没有商品目标）'
        : '按**商品目标分解占比**（档案配置）')
    L.push(`已分配（保存汇总表时生效）：本商品共${d >= 0 ? '加' : '减'} ${ptSmallTxt(r, Math.abs(d))}`
           + `　＝ ${_basisTxt} × ${ptSmallTxt(r, Math.abs(d))}`
           + (a.operator ? `　· 操作人：${a.operator}` : ''))
    ;(a.rows || []).forEach(o => {
      // v658：落账明细按**门店**展示（`store_name` 由后端保证非空，退回员工名）
      const nm = o.store_name || o.employee_name || ('员工' + o.employee_id)
      const al = Number(o.alloc_box) || 0
      L.push(`· ${nm}：占比 ${fmt(o.ratio)}% ⇒ ${al >= 0 ? '加' : '减'} ${ptSmallTxt(r, Math.abs(al))}；`
             + `原报 ${ptSmallTxt(r, o.reported_box)} ⇒ 定稿 ${ptSmallTxt(r, o.final_box)}`)
    })
    L.push('减单时某人的报量不足会被夹到 0，缺口再分给还有余量的人（保证「说减多少就真减多少」）')
    /* v318：分不满必须**当面说清缺口来自哪** —— 否则经理只看到「我说加 60、实际只加了 54」，
       而系统一声不响（此前只写服务端 warning 日志）。两类成因分开讲，因为它们要改的地方不同：
         · 占比合计不足 100% ⇒ 去改商品目标的分解占比；
         · 减单时有人报量不够被夹断 ⇒ 那是数据事实，不是配置错，改占比也没用。 */
    const _short = Number(a.short_box) || 0
    /* v898：门槛按**小单位整数**（与角标、格内红虚线同源）—— 否则会出现
       「还差 0 组」这种自相矛盾的悬停（浮点残留 0.02 组）。 */
    if (a.fully_applied === false && ptSmallInt(r, _short) > 0) {
      // 🔴 v336：成因必须**按依据分支** —— `'reported'`（按报单量推导）的占比合计
      //   **恒等于 100%**，不可能出现"占比缺口"。照旧文案会指着一个根本不存在的
      //   配置错误让用户去改（改了也没用），还会让人怀疑系统算错了。
      const _why = a.basis === 'reported'
        ? '缺口只可能来自「减单时有人报量不够被夹到 0」（按报单量推导的占比合计恒为 100%）'
        : '缺口来自「该商品目标分解的占比合计不足 100%」或「减单时有人报量不够被夹到 0」'
      L.push(`⚠ 分不满：经理填的是 ${ptSmallTxt(r, a.requested_box)}，实际只分出去 ${ptSmallTxt(r, Math.abs(d))}，`
             + `还差 ${ptSmallTxt(r, _short)} —— ${_why}。（点「改单」进入编辑态后，本格会出现「分摊」按钮，`
             + `可打开「按比例分摊」核对）`)
    }
  } else if (g && (g.operators || []).length) {
    L.push('尚未按占比分配 —— 在下方「加减单(小单位)」填好总量后点保存，系统才会分到各人。')
  }
  return L
}

/* v902b：悬停文案里写了大量 markdown 强调（`**还没有落点**` / `**报单门店名册**`），
   而渲染层是**纯文本插值** `<i>{{ L }}</i>` ⇒ 用户看到的是字面星号（2026-11-15 截图取证：
   「这 0 桶**还没有落点**，需要手动勾选承接门店」）。`.tip-portal b{color:var(--p-ink)}`
   这条加粗主色样式**本来就备着** —— 说明原意就是要强调，只是渲染丢了。
   这里在**渲染层**做极轻量分段，**不用 v-html**：文案里会拼进门店名 / 商品名 / 操作人名，
   innerHTML 等于给自己开一个注入面。分段是纯数据，模板用 `<b>` / 文本各渲染一段。 */
function tipSegs(s) {
  const str = String(s == null ? '' : s)
  const out = []
  const re = /\*\*([^*]+)\*\*/g
  let last = 0, m
  while ((m = re.exec(str))) {
    if (m.index > last) out.push({ b: false, t: str.slice(last, m.index) })
    out.push({ b: true, t: m[1] })
    last = m.index + m[0].length
  }
  if (last < str.length) out.push({ b: false, t: str.slice(last) })
  return out.length ? out : [{ b: false, t: str }]
}

/* ===================== v901：加减单格的悬停说明（Teleport + fixed 浮层）==========
   用户 2026-11-15：「表格网格中悬停弹窗被表头截断 —— 靠近表头的行上，弹窗应完整显示」。
   原实现是 td 里的 `position:absolute;bottom:calc(100% + 6px)`，两个毛病叠在一起：
     ① **裁剪**：`.cross-viewport{overflow:auto}`（表格滚动容器）与 `.cross-card{overflow:hidden}`
        都会裁掉绝对定位后代。它**向上开** ⇒ 第一行直接顶到容器上沿被切掉；滚到中间反而正常，
        所以观感是"有时好有时坏"。
     ② **层级**：`thead th` 是 `position:sticky` 且自带 z-index ⇒ 自成层叠上下文，弹窗与表头
        重叠时被压在表头下面（看起来像"钻到表头里去了"）。
   ⚠️ 这两个都不可能靠调 `.tip` 的 z-index 解决：裁剪是 overflow 造的，z-index 管不到。
   ⇒ 与页面里其它"要跨出表格"的浮层（右键菜单 / 工具条弹层 / 拖拽幽灵）同一路子：
     Teleport 到 body + position:fixed，位置由锚点矩形算。
     · 上方放不下（< 8px）就翻到**下方** —— 这就是"靠近表头那一行"的解法；
     · 左右夹进视口（8px 边距），不会横向出界；
     · 滚动/缩放时**跟着锚点重新贴**（capture 监听，表格内部滚动也收得到）；锚点被滚出
       视口就直接收掉，不留一个浮在半空的框。
   ⚠️ 内容仍只有 `ptExtraTip(r)` 一个来源（查看态 / 改单态同一份文案），不另造。 */
const ptTipOpen = ref(false)
const ptTipLines = ref([])
const ptTipEl = ref(null)
/* 初始放屏幕外：等量完真实宽高再落位 ⇒ 不会在左上角闪一下 */
const ptTipStyle = ref({ left: '-9999px', top: '-9999px' })
let ptTipAnchor = null
const PT_TIP_GAP = 6
const PT_TIP_PAD = 8

function placePtTip() {
  const el = ptTipAnchor
  if (!el || !ptTipOpen.value) return
  const box = ptTipEl.value
  const a = el.getBoundingClientRect()
  const vw = window.innerWidth || document.documentElement.clientWidth
  const vh = window.innerHeight || document.documentElement.clientHeight
  const w = box ? box.offsetWidth : 360
  const h = box ? box.offsetHeight : 140
  let top = a.top - h - PT_TIP_GAP          // 默认贴在格子上方
  if (top < PT_TIP_PAD) top = a.bottom + PT_TIP_GAP   // 上边放不下 ⇒ 翻到下方
  if (top + h > vh - PT_TIP_PAD) top = Math.max(PT_TIP_PAD, vh - h - PT_TIP_PAD)
  const left = Math.max(PT_TIP_PAD,
    Math.min(a.left + a.width / 2 - w / 2, vw - w - PT_TIP_PAD))
  ptTipStyle.value = { left: Math.round(left) + 'px', top: Math.round(top) + 'px' }
}

/* v903：浮层的**通用入口** —— 任何"长文案"悬停都用它，不再只服务加减单格。
   `lines` 是**已拆好的行数组**（`**加粗**` 交给渲染层的 `tipSegs` 解析）。
   🔴 为什么要通用入口：此前网格里并存两套悬停提示 —— 本浮层（白底/圆角/阴影/多行/可加粗）
     与浏览器**原生 title**（系统灰框/单行/不吃 `\n`/样式不可控）。最刺眼的一对就在相邻两列：
     加减单格走浮层、门店报单格走原生 title，而那是同一件事的两半（v896 同一批需求）。
     真机取证 `v903-tooltip-style-audit.mjs`：网格内 **165 个元素**用原生 title、1 处用浮层。 */
function openPtTipLines(ev, lines) {
  const el = (ev && (ev.currentTarget || ev.target)) || null
  if (!el) return
  const L = (lines || []).filter(x => x)
  if (!L.length) return
  ptTipAnchor = el
  ptTipLines.value = L
  ptTipOpen.value = true
  /* 必须等浮层渲染出来再量宽高：翻上/翻下的判据要用**真实高度**，否则长文案会翻错方向 */
  nextTick(placePtTip)
}
/* 加减单格：文案只有 `ptExtraTip(r, editable)` 一个来源。
   `editable` 只决定"能不能填"那几句给不给（查看态不能填，说了是假话）。
   🔴 v923：**这一格没有数字就不弹**（用户 2026-11-15：「鼠标悬停到每一行都有提示弹窗出现，
      这是纯噪音，弹窗只应该在有加减单数字时才需要出现，当数字是0时不要出现」）。
      改前判据在 `ptExtraTip` 里：只要本行挂了商品目标（`ptGap`）或系统预填，就有话可说
      ⇒ 网格里 **每一行** 悬停都弹一段「差额合计…/逐人占比…」。那是把**列级口径**按行重复，
      而列级说明本来就有两处（表头「加减单(小单位)」旁的「?」口径说明、工具栏取整弹层），
      逐行再讲一遍既不看、又挡住表体。
      ⇒ 门槛放在入口这里（两态共同入口），`Math.abs(加减单) < 1e-9` 直接 return。
        注意判据用**显示值** `extraShowSmall`（含系统预填），不是 `r.extraQty`（库里存的箱）。
   🔴 v924：光拦"弹什么"不够，还得拦"暗示可弹"（用户 2026-11-15：「现在无悬浮弹窗了，
      但在查看态鼠标悬停还是会出现一个❓的标志」）。
      那个 ❓ 不是画出来的图标，是 `.tip-wrap` 带来的 `cursor:help` —— **macOS 上 help 光标
      本身就是「箭头旁边带一个小问号」**。而 `.tip-wrap` 原来是无条件挂在每个加减单格上的，
      于是值为 0 的行鼠标一进去就冒 ❓，点又什么都没有（纯误导）。
      线上实测确认：`cursor=help`、`border-bottom: dashed 1px`，值 "0" 的格子同样挂着；
      页面上**没有任何** ❓ 字符元素（`querySelectorAll` 扫全文为 0 命中）。
      ⇒ 判据收敛成下面这一个 `ptTipable`，**模板挂类**与**入口早退**共用它：
        有数字 ⇒ 挂 `tip-wrap`（help 光标 + 虚线下划线 + 可弹）；没数字 ⇒ 三样一起消失。
        这样永不会出现「有光标没内容」或「有内容没光标」两种半截状态。 */
function ptTipable(r) {
  return Math.abs(extraShowSmall(r)) >= 1e-9
}
function openPtTip(r, ev, editable) {
  const _el = (ev && (ev.currentTarget || ev.target)) || null
  if (!ptTipable(r)) {
    /* 悬停的正是这一格、而值被清空（改单态常见的"删掉减单"）⇒ 旧框要收掉，不然挂着过期数字 */
    if (_el && ptTipAnchor === _el) closePtTip()
    return
  }
  const L = ptExtraTip(r, editable)
  /* 改单态再追加"预演"段：这一格填了会分给谁各多少（查看态没有输入框，不给）。 */
  if (editable) L.push(...ptExtraPreviewLines(r))
  openPtTipLines(ev, L)
}

function closePtTip() {
  ptTipOpen.value = false
  ptTipAnchor = null
}

function onPtTipScroll() {
  if (!ptTipOpen.value) return
  const el = ptTipAnchor
  if (!el || !el.isConnected) { closePtTip(); return }
  const a = el.getBoundingClientRect()
  if (a.bottom < 0 || a.top > (window.innerHeight || 0)) { closePtTip(); return }
  placePtTip()
}
function onPtTipKey(e) { if (e && e.key === 'Escape') closePtTip() }

onMounted(() => {
  /* capture=true：scroll 不冒泡，但**捕获**阶段会从 window 一路下来 ⇒ 表格自己的
     `.cross-viewport` / `.edit-grid-wrap` 滚动也能收到（否则一滚就停在不该在的位置）。 */
  window.addEventListener('scroll', onPtTipScroll, true)
  window.addEventListener('resize', onPtTipScroll)
  document.addEventListener('keydown', onPtTipKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onPtTipScroll, true)
  window.removeEventListener('resize', onPtTipScroll)
  document.removeEventListener('keydown', onPtTipKey)
})

/* 加单格是不是负数（= 需求 5/6 的「减单」）。判据与 `parseNumInput` 同源：
   先 `toHalfNum`（折全角/数学减号）再 `Number`，否则 `－6`、`−6` 这两种手写负号不会被认出。
   中间态（`-`、`-6.`）不标色 —— 边打边闪比不标更烦。 */
function isMinus(v) {
  const s = toHalfNum(v)
  if (!s) return false
  const n = Number(s)
  return isFinite(n) && n < 0
}

async function loadCross() {
  /* v897：只读汇总表完全由服务端重造 ⇒ 本地"未保存回填"的优先权到此失效。
     （回填只发生在改单网格里，所以这一清不会误伤任何用户正在看的东西。） */
  allocPendingPids.clear()
  /* v267：无汇总权限时**直接停在无权限态、一个请求都不发**。
     为什么要在最前面拦（而不是让它 403 再靠 catch 兜）：
       · 省掉一次**注定失败**的请求（业务员每次进页都白打一条 403，网络面板一片红）；
       · 更重要的是 —— 403 会经 `Promise.all` 让整函数 reject，`cross.value` 永不被赋值
         ⇒ 页面停在「空表 + 全灰按钮」这一**无法自解释**的状态（见 summaryDenied 注释）。
     ⚠️ 仍保留下方 catch 的 403 分支做**纵深防御**：万一日后白名单漂移（比如后端放开了某角色
        而前端镜像没跟上，护栏没拦住），页面也不会再退化成「交叉表加载失败」这种误导文案。 */
  if (summaryDenied.value) {
    crossDenied.value = true
    crossLoading.value = false
    return
  }
  crossDenied.value = false   // v267：有权限 ⇒ 清掉上一轮可能留下的拒绝态
  let p = null
  if (viewPeriod.value && Number(viewPeriod.value.id) === Number(curPeriod.value)) {
    // 往期预报合成行（无真实期次记录）：直接用行内日期回载，避免回退到「今日」
    p = viewPeriod.value
  } else if (curPeriod.value) {
    p = periods.value.find(x => Number(x.id) === Number(curPeriod.value)) || null
  }
  if (!p) {
    // 无期次：默认「今日报单」窗口——导入/小程序报单的数据立即可见，期次用于正式双日周期管理
    const _d = new Date()
    const today = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, '0')}-${String(_d.getDate()).padStart(2, '0')}`
    p = { id: 0, name: '今日报单', order_start: today, order_end: today, arrival_date: '', arrival: '' }
  }
  try {
    crossLoading.value = true
    expandedRows.value = {}
    selectedPid.value = null
    scrollTop.value = 0
    const [d, prods] = await Promise.all([
      forecastApproveApi.summary('', p.order_start || '', p.order_end || '', p.id || 0),
      fetchProductsGrid(),
    ])
    /* v927：查看态的「已报单客户」集合 —— 与 loadEditGrid 同源同函数（两条加载路径缺一不可）。 */
    reportedStores.value = collectReportedStores(d.rows)
    /* v931：本期须知面板的品牌可报状态（与小程序填报页横幅同一端点）。
       不 await、失败静默 —— 这是附加信息，不许拖慢也不许挡住报单主流程。 */
    loadBrandWindow(p.id)
    confirmInfo.value = (d.confirmed || null)
    const meta = {}
    ;(prods.items || []).forEach(pd => { meta[pd.id] = { category: pd.category || '', brand: pd.brand || '', factory: pd.factory || '' } })
    prodMeta.value = meta
    // 报单单元（列）：跨期持久名册打底（即使当期无报单也保留列），当期来源补 role
    const unitMap = new Map()
    ;(d.all_units || []).forEach(name => {
      if (name && !unitMap.has(name)) unitMap.set(name, { name, role: '' })
    })
    ;(d.rows || []).forEach(r => (r.sources || []).forEach(s => {
      const name = s.store || s.store_name || '未署名'
      if (!unitMap.has(name)) unitMap.set(name, { name, role: s.role || '' })
      else if (!unitMap.get(name).role && s.role) unitMap.get(name).role = s.role
    }))
    /* v739：客户列的**用户顺序**在这里落地（唯一入口）。
       在这一步排序 —— 而不是加载完再排 —— 是因为下面 `colTotals`/`matrixRows` 全都按
       `units` 的下标算：先排好，后续一切（表尾列合计、格内数量、导出、复制报单）天然同序，
       不会出现"列动了、合计还是老顺序"。 */
    const units = orderedUnits([...unitMap.values()])
    // v857：建外部客户列集合（仅内部员工报单开关用），与 loadEdits 同源（后端 external_units）。
    externalSet.value = new Set((d.external_units || []))
    // 2026-09-13：后端汇总已把名称/规格/单位对齐商品主档，同一 product_id 正常只返回一行。
    //   此处仍做「合并而非覆盖」的防御性聚合 —— 此前 sumById[pid]=r 是单键赋值，
    //   同商品多行时后一行直接覆盖前一行，导致数量静默丢失（实测 pid=1537 的 12 件被 300 件吞掉）。
    const sumById = {}
    ;(d.rows || []).forEach(r => {
      const prev = sumById[r.product_id]
      if (!prev) { sumById[r.product_id] = r; return }
      sumById[r.product_id] = {
        ...prev,
        total_qty: (prev.total_qty || 0) + (r.total_qty || 0),
        total_amount: (prev.total_amount || 0) + (r.total_amount || 0),
        people: (prev.people || 0) + (r.people || 0),
        // v574：同 people 的合并范式（此路径是「同商品多行」的防御性兜底，正常不会走到）。
        //   两行相加是**上界**（同一门店出现在两行会重复计），但比取 MAX 少漏门店；
        //   与 people 保持同一处置，避免两个字段口径不一致。
        stores: (prev.stores || 0) + (r.stores || 0),
        sources: [...(prev.sources || []), ...(r.sources || [])],
        extra_qty: (prev.extra_qty || 0) + (r.extra_qty || 0),
        // v1038：加减单来源留痕（同商品多行合并：任一行 manual 即 manual）
        extra_source: (prev.extra_source === 'manual' || r.extra_source === 'manual') ? 'manual' : (prev.extra_source || r.extra_source || ''),
        final_qty: (prev.final_qty != null ? prev.final_qty : r.final_qty),
        forecast_decided: !!(prev.forecast_decided || r.forecast_decided),
        ai_suggested_qty: (prev.ai_suggested_qty != null ? prev.ai_suggested_qty : r.ai_suggested_qty),
        ai_method: prev.ai_method || r.ai_method || '',
      }
    })
    // v179（2026-09-16）**行底改造**：不再是「全量在售商品档案」。
    // 用户原话「我需要实现的是模版里有多少产品，导入后就只有那么多产品」—— 他拿预报导入
    //   模版批量建商品档案（数量由业务员从小程序报），导完 159 行商品后主表仍铺 275 行
    //   全量档案且全是 0，他无法确认「我这 159 个到底进来没有」。
    // 新行底 = 「本期导入登记的商品」∪「有报单的商品」（含已停用的，见 buildRowBase）；
    //   勾「显示全部商品」回到旧行为（全量在售档案）。
    // ⚠️ 两个来源都**来自后端**（imported_products / rows），前端不自己猜：
    //    「本批导入」这件事只有后端知道（登记台账），前端凭空推导必然与后端漂移。
    const allProds = prods.items || []
    /* v211（P1-1）：商品名称补全候选随主档一起落。**两处赋值点缺一不可** ——
       这里是「已导入/有报单」那一支，另一支在默认行底分支（下方同款语句）。
       只喂一处 ⇒ 某些期次进编辑态后候选空着，而用户看不出「为什么这次没提示」。 */
    masterNameOptions.value = buildNameOptions(allProds)
    prodIndex.value = buildProdIndex(allProds)   // v863：粘贴互认索引（两处赋值点缺一不可）
    const importedProducts = d.imported_products || []
    setImportNames(importedProducts)          // v673：快照名映射（从品名识别用）
    const importedSet = new Set(importedProducts.map(p => Number(p.id)))
    listPidSet.value = importedSet          // v613：查看态赋值点（两处缺一不可，见 listPidSet 声明）
    shelfAllProds.value = allProds          // v1023：查看态赋值点（面板「未上架」栏）
    shelfImported.value = importedProducts  // v1023：查看态赋值点（面板「已上架」栏）
    // 第三参传 summary 的**原始 rows**（不是聚合后的 sumById）：要拿它的 name/spec/unit
    //   给「不在在售档案」的商品补行，聚合后的对象不带 product_name。
    const rowBase = buildRowBase(allProds, importedProducts, d.rows || [], showAllProducts.value)
    // v202：行底原始顺序 —— **查看态**的赋值点（编辑态那份在 loadEditGrid 里）。
    //   两处都必须赋值：只改一处会让「切回默认」在另一态下按上一个态的顺序恢复（静默错序）。
    rowBaseOrder.value = rowBase.map(p => Number(p.id))
    const matrixRows = rowBase.map(pd => {
      const r = sumById[pd.id]
      /* v865：本态（查看/只读汇总表）的单位必须与编辑态、小程序、舟谱模板同一个口径 ——
         `order_unit`（报单单位）优先，空则回退档案 `unit`。写成局部常量，
         让「合计(箱)」的换算基准与「单位」列显示**不可能分叉**。 */
      const _u = pd.order_unit || pd.unit || '件'
      const qtyByUnit = {}
      let total = 0, amount = 0, price = null, boxes = null
      let ai = null, aiMethod = null, people = 0, stores = 0, final_qty = null, decided = false, extra_qty = 0
      let extra_source = ''
      if (r) {
        ;(r.sources || []).forEach(s => {
          const name = s.store || s.store_name || '未署名'
          qtyByUnit[name] = (qtyByUnit[name] || 0) + (s.qty || 0)
        })
        total = r.total_qty || 0
        amount = r.total_amount || 0
        price = total ? amount / total : null
        // v207：与 rowBoxes 同源（不取整）—— 只读汇总表这一列此前也在这里被 Math.round 抹成 0。
        boxes = total ? boxesOf(total, pd.spec, _u, pd) : null
        ai = r.ai_suggested_qty; aiMethod = r.ai_method; people = r.people || 0; stores = r.stores || 0
        final_qty = r.final_qty != null ? r.final_qty : null; decided = !!r.forecast_decided
        extra_qty = r.extra_qty || 0
        extra_source = r.extra_source || ''   // v1038：查看态的加减单同样按来源留痕区分「预填 / 手填」
      }
      return {
        product_id: pd.id, name: pd.name, spec: pd.spec, unit: _u, arc_unit: pd.arc_unit || pd.unit || '',
        /* v222：三级单位换算随行带上（同 loadEditGrid —— **两条加载路径缺一不可**）。
           本处是**查看态（只读汇总表）**的数据源：不带它，「合计(箱)」与「下单金额(进价)」
           就会按规格串解析算，与编辑态/保存时看到的不一致。 */
        large_unit: pd.large_unit || '', large_ratio: Number(pd.large_ratio) || 0,
        medium_unit: pd.medium_unit || '', medium_ratio: Number(pd.medium_ratio) || 0,
        // v240：报单默认单位随行带上（同 loadEditGrid —— 两条加载路径缺一不可）。
        order_unit: pd.order_unit || '',
        /* v867：条码与上面 `_u` 同档（同 loadEditGrid —— 两条加载路径缺一不可，
           漏一处就会出现「查看态显示组码、编辑态显示杯码」这种同屏两个条码）。 */
        barcode: barcodeForUnit(pd, _u), arc_barcode: pd.barcode || '',
        product_code: pd.product_code || '', dist_price: pd.dist_price || 0,
        // v670：永辉编码随行带上（与 loadEditGrid 同一纪律：两条加载路径缺一不可）。
        yonghui_code: pd.yonghui_code || '',
        sale_price: pd.sale_price || 0, purchase_price: pd.purchase_price || 0,
        // v190：进价随行带上（同 loadEditGrid —— 两条加载路径都必须带，漏一处该态就算错）。
        //   本行是**查看态（只读汇总表）**的数据源：不带上它，汇总表的「单价(进价/箱)」与
        //   报单金额只能退回进价算，与后端 db.factory_price_sql 的口径不是一个数。
        factory_price: Number(pd.factory_price) || 0,
        safety_stock: pd.safety_stock || 0, expiry_days: pd.expiry_days || 0,
        category: meta[pd.id] ? (meta[pd.id].category || '') : '', brand: meta[pd.id] ? (meta[pd.id].brand || '') : '',
        // v1020：分厂（行内值优先、meta 兜底 —— 与 rowBrand 同构；筛选按钮读的就是本键）。
        factory: pd.factory || (meta[pd.id] ? (meta[pd.id].factory || '') : ''),
        // v184：到货周期（同 loadCross —— 本处的 pd 同样来自 productsApi.grid）。
        //   ⚠️ 两条加载路径都要带：漏一处会让「本期」显示 +3天 而「往期」全变「—」。
        arrival_lead_days: Number(pd.arrival_lead_days) || 0,
        // v673：下单日节奏随行带上。本处是**查看态（只读汇总表）**的数据源，
        //   而 `pd` 来自 productsApi.grid ⇒ 在同一期里，查看态与改单态必须同值，
        //   否则「列里写着双号、今日下单却筛不出」＝ 两态口径打架。
        order_days: pd.order_days || '',
        qtyByUnit, total, boxes, price, amount,
        ai, aiMethod, people, stores, final_qty, decided, extra_qty, extra_source,
        /* v190：本期手工单价（元/箱）—— 只读汇总表的**金额列要靠它**。
           没有它，老板在查看态看到的「单价(进价/箱)」与「下单金额(进价)」会退回档案自动价，
           与填单人保存时看到的不一致（同屏两个口径打架）。值来自 summary 的 rows（按期次隔离）。
           ⚠️ 这里判 `> 0` 而不是 `!= null`：与前端 `pricePerCase` / 后端「非正数归 NULL」同判据。 */
        casePrice: (r && Number(r.case_price) > 0) ? Number(r.case_price) : null,
        /* v191b：沿用价 + 来源期次标签（**只读参考值**，与 loadEditGrid 同源同判据）——
           两条加载路径都要带：漏一处，「查看态（只读汇总表）」的单价与下单金额就会退回档案自动价，
           与填单人在改单网格里看到的不是同一个数（同屏两个口径打架）。 */
        casePriceInherit: (r && Number(r.last_case_price) > 0) ? Number(r.last_case_price) : null,
        casePriceInheritPeriod: r ? inheritPeriodLabel(r.last_case_period_start, r.last_case_period_end) : '',
        // v179：这一行是不是「本批导入进来的」—— 供表格角标显示（用户要能一眼确认
        //   他那 159 个商品进来了）。来源是后端登记台账，不是前端推测。
        imported: importedSet.has(Number(pd.id)),
        // v179：这一行不在「在售档案」里（已停用/已删除），但本期数据引用了它。
        //   必须显式标出来 —— 否则用户会以为档案列表少了商品。
        offArchive: !!pd.offArchive,
      }
    })
    const colTotals = units.map(u => matrixRows.reduce((s, r) => s + (r.qtyByUnit[u.name] || 0), 0))
    cross.value = {
      period: p,
      units,
      rows: matrixRows,
      colTotals,
      // v179：收窄前有多少行（= 在售商品档案总数）—— 「另有 N 个未显示」由它与 rows.length
      //   现算，不另存一份计数（同屏数字口径必须同源）。
      rowBaseTotal: allProds.length,
      // v184e：grand 初值先占位，随后由 recomputeTotals() 用行级同源函数重算（含 boxes），
      // 保证表尾「合计(箱)」合计与只读表逐行 rowBoxes 完全一致，不在此另写一套累加。
      grand: {
        sku: matrixRows.length,
        qty: matrixRows.reduce((s, r) => s + r.total, 0),
        amount: matrixRows.reduce((s, r) => s + (amountValue(r) || 0), 0),
      },
      reportedUnits: units.length,
    }
    recomputeTotals()   // v184e：装载完成后用唯一权威函数重算 grand（含 boxes）
    /* v277：商品目标的差额 + 加单分配明细。**刻意不 await** —— 它是「加单(箱)」列角标的
       辅助提示层，主表不该为它多等两次往返；取到后 ref 变化会自动让角标冒出来。
       失败也不弹提示（没设过目标的期次这里必然空，属正常态）。 */
    loadPtGap().catch(() => {})
  } catch (e) {
    /* v267：把「无权限」与「加载失败」分开说。
       此前一律显示「交叉表加载失败: 仅管理员 / 老板 / 主管可查看报单汇总」——
       一句话里同时出现"失败"和"权限"，用户只会读到前半句（以为是系统坏了）。
       判据取**状态码**（`client.js:237` 把 HTTP 状态挂到 `err.status`），不解析文案：
       文案会变、状态码是契约。
       ⚠️ 这里只 toast 是不够的（几秒后就没影了）⇒ 同时置 `crossDenied` 让**表格区**
          常驻一段说明。两条路给的是同一个事实，只是生命周期不同。 */
    if (Number((e && e.status) || 0) === 403) {
      crossDenied.value = true
      toast('你的角色没有查看报单汇总的权限（仅管理员 / 老板 / 主管 / 财务文员可看）', 'warn')
    } else {
      toast('交叉表加载失败: ' + (e.message || ''), 'error')
    }
  } finally {
    crossLoading.value = false
  }
}

/* v912：逐单补录视图已下线 ⇒ `searchQ` / `searchResults` / 别名弹窗三个 ref 与
   `openAlias` / `saveAlias` / `onSearch` / `doSearch` 一并删除。
   ⚠️ `draft` 与 `loadOrders` **刻意保留**：它们是「小程序录单」(P16-10) 的展示底层，
      属另一条链路（生产同样 0 行），要清另行评估，不在本次范围。 */
const draft = ref([])
const rebateSummary = ref([])

async function createPeriod() {
  // v803：名称由「下单截止 + 预计到货」派生，提交时取同一个 computed；
  //   表单里的 np.name 已不再可写，避免名称与日期字段两个真相。
  const b = { ...np.value, name: npAutoName.value }
  if (!b.name || !b.order_start || !b.order_end || !b.arrival) {
    toast(b.name ? '请填写完整期次信息' : '请先填写「下单截止」与「预计到货」，期次名称会自动生成', 'error')
    return
  }
  try {
    // v273：带回执 —— 后端会把「沿用了几期、带过来几个商品」放在响应的 copied/src_name 里。
    const r = await forecastApi.createPeriod(b)
    // 🔴 必须把「带没带、带了多少」说出来：否则用户回到原来那个疑问
    //    「新建完表格是空的，到底建成功没有 / 怎么没自动带出来」。
    const _copied = Number((r && r.copied) || 0)
    const _src = (r && r.src_name) || ''
    // v908（2026-11-15）：后端复制清单时还会**另补**「上一期清单定格之后新建的在售商品」
    //   （`origin='seeded-new'`，判据 = (源清单最后导入, 源期次截止日]）。
    //   必须说明，否则那几个多出来的品会被当成串期；而"新品漏掉"正是这一版要根治的病。
    const _newN = Number((r && r.copied_new) || 0)
    const _newTip = _newN > 0 ? `，另补入 ${_newN} 个清单后新建的商品` : ''
    // 四种结局要能分开说（`src_name` 非空 = **确实存在**上一期）：
    //   ① 没勾沿用              → 空白期次，是用户的选择
    //   ② 勾了、带过来 N 个      → 正常
    //   ③ 勾了、上一期自己也空   → 有上一期但没清单（不是"没有上一期"！）
    //   ④ 勾了、压根没有上一期   → 本期是第一期
    // 把 ③④ 混成一句话会让用户以为「上一期的清单丢了」。
    // v282（2026-09-26）：后端新增 `carry_warn` —— 「有上一期、却带过来 0 个商品」时给出**可操作**说明。
    //   🔴 原来这一支是 `success` 色 + 一句「上一期里也没有商品清单」，读起来像正常结果；
    //   生产实测这条路会让**小程序报单页整页空白，且下一期继续沿用这个空清单**（逐期传染）。
    //   顺序：有 `carry_warn` 就用它（后端已区分「源本身为空」与「本期已有同商品」两种成因）。
    const _warn = String((r && r.carry_warn) || '')
    if (!b.seed_from_prev) {
      toast('期次已创建（本期商品清单为空，可直接导入或手填）', 'success')
    } else if (_copied > 0) {
      toast(`期次已创建，已沿用「${_src}」的 ${_copied} 个商品${_newTip}`, 'success')
    } else if (_warn) {
      toast(_warn, 'warn')
    } else if (_newN > 0) {
      // v908：源清单一个都没带（全被幂等跳过 / 源本身为空），但**补入了新建商品** ⇒
      //   不能落到下面那句「上一期里也没有商品清单」，否则用户会以为清单是空的。
      toast(`期次已创建，已补入 ${_newN} 个清单后新建的商品（上一期清单本身没有可沿用的行）`, 'success')
    } else if (_src) {
      // 兜底（后端 `carry_warn` 理论上已覆盖这一支）：仍然用 warn 色，不再报「一切正常」
      toast(`期次已创建（上一期「${_src}」里也没有商品清单）`, 'warn')
    } else {
      toast('期次已创建（没有更早的期次可沿用，本期商品清单为空）', 'success')
    }
    showNewPeriod.value = false
    np.value = { name: '', order_start: '', order_end: '', arrival: '', seed_from_prev: true }
    await loadPeriods()
    // v184：loadPeriods() 内部会把 curPeriod 改成新建的这个期次（下拉跟着走），
    // 但它**从不重载表格** ⇒ 画面是「下拉 = 新期次、表格 = 上一期的数据」，
    // 用户会以为没建成功（2026-09-17 那次「导入的品不见了」正是同一个根因）。
    // 复用期次切换的**唯一收口**（onPeriodChange 内部即 loadOrders + loadCross/loadEditGrid），
    // 不新写第二份重载逻辑。
    onPeriodChange()
  } catch (e) {
    toast('创建失败: ' + (e.message || ''), 'error')
  }
}

/* ---- v180 (2026-09-16) 软警告：**一处实现，两处（新建 / 改期次）共用** ----
   硬规则（名称非空 / 窗口不反向 / 到货不早于下单截止）由后端 `period_validate` 拦截并
   返回中文原因 —— 前端**不再写第二份**（两台实现必然漂移）。此处只提示两件「不拦你、
   但你得知道」的事：同名、以及与已有期次窗口重叠。 */
function periodSoftWarn(name, start, end, excludeId) {
  const out = []
  const nm = String(name || '').trim()
  const s = String(start || ''), e = String(end || '')
  const others = (periods.value || []).filter(p => Number(p.id) !== Number(excludeId || 0))
  if (nm && others.some(p => String(p.name || '').trim() === nm)) {
    out.push('已有同名期次 —— 下拉有限宽，两个同名项很难分辨，建议名称里带上日期。')
  }
  if (s && e) {
    const hit = others.find(p => p.order_start && p.order_end && s <= p.order_end && e >= p.order_start)
    if (hit) out.push(`与「${hit.name}」（${hit.order_start} ~ ${hit.order_end}）窗口重叠 —— 同一笔报单可能被两期同时统计。`)
  }
  return out
}
const npSoftWarn = computed(() => periodSoftWarn(npAutoName.value, np.value?.order_start, np.value?.order_end, 0))

/* ---- v180 改期次（仅 open 期次；走 PATCH /api/forecast/periods/{pid}） ----
   为什么必须有：此前只有 create / close / delete ⇒ 名字打错唯一修法是「关闭 → 删除」，
   而删除级联清掉该期全部报单/明细/定稿/付款/订单且不可恢复。 */
const peOpen = ref(false)
const peTarget = ref(null)
const peSaving = ref(false)
const pe = ref({ name: '', order_start: '', order_end: '', arrival: '' })
// 改期次表单里手改过的日期字段（沿用 v180 手改标记语义；新建表单 v803 起已不需要）
const peTouched = ref({ order_start: false, order_end: false, arrival: false })
function markPeTouched(k) { peTouched.value[k] = true }

function openPeriodEdit(row) {
  if (!row || Number(row.id) <= 0) { toast('这个期次没有可修改的记录', 'warn'); return }
  if (String(row.status || 'open') !== 'open') { toast('已关闭的期次不能修改，如需调整请新建期次', 'warn'); return }
  peTarget.value = row
  pe.value = {
    name: row.name || '',
    order_start: row.order_start || '',
    order_end: row.order_end || '',
    arrival: row.arrival_date || row.arrival || '',
  }
  peTouched.value = { order_start: false, order_end: false, arrival: false }
  peOpen.value = true
}
const peSoftWarn = computed(() => periodSoftWarn(pe.value?.name, pe.value?.order_start, pe.value?.order_end, peTarget.value?.id || 0))

async function savePeriodEdit() {
  const t = peTarget.value
  if (!t) return
  peSaving.value = true
  try {
    // 只提交**真的变了**的字段：后端按「同值重提不留痕」处理，这里先收窄可让回执更准
    const body = {}
    for (const k of ['name', 'order_start', 'order_end', 'arrival']) {
      const old = k === 'arrival' ? (t.arrival_date || t.arrival || '') : (t[k] || '')
      if (String(pe.value[k] || '').trim() !== String(old || '').trim()) body[k] = String(pe.value[k] || '').trim()
    }
    if (!Object.keys(body).length) { toast('没有要修改的内容', 'warn'); peSaving.value = false; return }
    const r = await forecastApi.updatePeriod(t.id, body)
    const n = Object.keys(r?.changed || {}).length
    toast(n ? `已保存（改动 ${n} 处）` : '没有要修改的内容', n ? 'success' : 'warn')
    peOpen.value = false
    // v180 真机实测补：历史期次列表是在子组件里自己 load() 的，改名后不重挂
    // ⇒ 弹窗关了、库里也改了，表格却还显示旧名称，用户会以为没保存成功（真机 D6 命中）。
    if (n) historyKey.value++
    await loadPeriods()
    // 改的是当前选中的期次 ⇒ 它的窗口变了，汇总表必须重取（否则同屏新旧口径打架）
    if (Number(t.id) === Number(curPeriod.value)) { if (editMode.value) loadEditGrid(); else loadCross() }
  } catch (e) {
    toast('保存失败: ' + (e.message || e), 'error')
  } finally {
    peSaving.value = false
  }
}

/* ---- v184 (2026-09-17) 复制期次（入口：往期预报列表每行的「复制」） ----
   为什么默认「整体顺延」：加单（`forecast_submissions.py:462`）与定稿（`erp_db.py:15200`）
   的归属键是 `(period_start, period_end)` **日期窗口**，不是期次 id。沿用旧窗口 ⇒
   两期**共用同一份**加单与定稿（窗口重叠即串期），而同屏不报任何错。
   所以复制时名称与窗口**一起**后移 —— 这样「只改名称即可用」才成立。 */
const pcOpen = ref(false)
const pcSrc = ref(null)
const pcSaving = ref(false)
const pcNameEl = ref(null)
const pc = ref({ name: '', order_start: '', order_end: '', arrival: '' })
const PC_SHIFT_OPTS = [3, 7, 14]   // 天。默认 7 = 低温奶报单的周节奏
const pcShiftDays = ref(7)



// 按顺延天数重算名称与三个日期。⚠️ 一律**相对源期次**重算，不是相对当前值 ——
// 否则连点两次「+7 天」会叠加成 +14，而按钮上写的是 7。
function applyPcShift(n) {
  const src = pcSrc.value
  if (!src) return
  pcShiftDays.value = Number(n || 0)
  pc.value.name = shiftPeriodNameDates(src.name || '', pcShiftDays.value, src.order_start)
  pc.value.order_start = addDaysStr(src.order_start, pcShiftDays.value)
  pc.value.order_end = addDaysStr(src.order_end, pcShiftDays.value)
  pc.value.arrival = addDaysStr(src.arrival_date || src.arrival, pcShiftDays.value)
}

function openPeriodCopy(row) {
  if (!row || Number(row.id) <= 0) { toast('这个期次没有可复制的记录', 'warn'); return }
  pcSrc.value = row
  applyPcShift(pcShiftDays.value)
  pcOpen.value = true
  // 名称预填后**全选**：点进来直接打字即覆盖，不用先删掉原名（「仅需修改名称即可使用」）
  nextTick(() => { try { pcNameEl.value && pcNameEl.value.select() } catch (e) { /* 忽略 */ } })
}

// 名称 → 日期联动。复制场景里新期次没有「手改保护」的需求，故一律覆盖 ——
// 让「改名称里的日期」真的能带动窗口，这正是「只改名称」成立的前提。
function onPcNameInput() {
  const ds = parsePeriodDates(pc.value.name)
  if (!ds || !ds.length) return
  pc.value.order_start = pc.value.order_end = fmtDate(new Date(ds[0].year, ds[0].month - 1, ds[0].day))
  if (ds.length >= 2) pc.value.arrival = fmtDate(new Date(ds[1].year, ds[1].month - 1, ds[1].day))
}

const pcSoftWarn = computed(() => periodSoftWarn(pc.value && pc.value.name, pc.value && pc.value.order_start, pc.value && pc.value.order_end, 0))
const pcSrcCount = computed(() => {
  const n = pcSrc.value && pcSrc.value.imported_count
  return (n == null) ? null : Number(n)
})

async function savePeriodCopy() {
  const src = pcSrc.value
  if (!src) return
  pcSaving.value = true
  try {
    const r = await forecastApi.copyPeriod(src.id, {
      name: String(pc.value.name || '').trim(),
      order_start: pc.value.order_start,
      order_end: pc.value.order_end,
      arrival: pc.value.arrival,
    })
    toast(`已复制为「${r.name}」，带过来 ${r.copied} 个商品`, 'success')
    pcOpen.value = false
    historyKey.value++      // 往期列表在子组件里自己 load()，不重挂会继续显示旧数据（v180 D6 教训）
    await loadPeriods()
    // 新期次落库后即为 current（loadPeriods 已把 curPeriod 指过去）⇒ 表格必须跟着重载，
    // 否则画面还是源期次的数据，用户会以为复制没生效。
    onPeriodChange()
  } catch (e) {
    toast('复制失败: ' + (e.message || e), 'error')
  } finally {
    pcSaving.value = false
  }
}

/* ---- v184 空期次的「从上一期复制清单」（就地填入，**不新建期次**） ----
   与往期列表的「复制」分工不同：那个会新建一期，这个直接往**当前查看的这一期**里填。
   否则用户在空期次上想补清单，只能「去往期列表复制 → 建出新期 → 再删掉旧的」。 */
const seedBusy = ref(false)
const nearestPrevPeriod = computed(() => {
  const cur = Number(curPeriod.value || 0)
  const pool = (periods.value || [])
    .filter(p => Number(p.id) > 0 && Number(p.id) !== cur && p.order_start && p.order_end)
  if (!pool.length) return null
  const cs = String((cross.value && cross.value.period && cross.value.period.order_start) || '')
  // 优先「窗口在本期之前的最近一期」；本期是首个期次时（没有更早的）退回任意最近一期
  const before = cs ? pool.filter(p => String(p.order_start) < cs) : pool
  const use = before.length ? before : pool
  return use.slice().sort((a, b) => String(b.order_start).localeCompare(String(a.order_start)))[0]
})

async function seedFromPrev() {
  const src = nearestPrevPeriod.value
  const cur = Number(curPeriod.value || 0)
  if (!src) { toast('没有可用的上一期 —— 可以直接导入 Excel，或先建一个期次', 'warn'); return }
  if (cur <= 0) { toast('请先选定一个期次', 'warn'); return }
  seedBusy.value = true
  try {
    const r = await forecastApi.seedPeriod(src.id, { target_period_id: cur })
    // v282（2026-09-26）：填入 0 个时**必须给出原因** —— 用户点完看到还是空表格，
    //   只回一句「填入 0 个商品」等于把「源期次本身是空的」这件事又藏起来。
    // v908：判据要把 `added_new`（清单定格后新建商品的补入）算进去 ——
    //   否则「源清单全被跳过、但补进了 2 个新品」会被误报成"该期清单是空的"。
    const _newN2 = Number(r.added_new || 0)
    const _newTip2 = _newN2 > 0 ? `，另补入 ${_newN2} 个清单后新建的商品` : ''
    if (Number(r.added || 0) + _newN2 === 0) {
      toast(String(r.carry_warn || `「${r.src_name}」里没有可复制的商品（该期清单是空的）`), 'warn')
    } else {
      toast(`已从「${r.src_name}」填入 ${r.added} 个商品${_newTip2}`
        + (r.skipped ? `（跳过 ${r.skipped} 个本期已有的）` : ''), 'success')
    }
    // 🔴 `loadPeriods()` 会把 curPeriod 重设成**后端默认期次**（`forecast_period_default()`，
    //    见 erp_db.py:15261）——它只回答「默认该看哪一期」，**不是**「保持用户当前在看的那一期」。
    //    而 seed 的目标可能是一个**更老的空期次**（这正是「不必先删再建」的用法）：不还原的话，
    //    用户点「从上一期复制清单」后视图会被**甩到另一期**去，同屏不报任何错 ——
    //    真机 E 组当初之所以通过，只因被 seed 的那期恰好是最新的一期（侥幸 PASS）。
    //    对比 `createPeriod()` 里那个同名的 `loadPeriods()`：那里「切到新建的那一期」正是想要的
    //    行为，所以只有 seed 这条路需要守住视图。
    const keep = cur
    await loadPeriods()
    if (keep > 0 && (periods.value || []).some(p => Number(p.id) === keep)) curPeriod.value = keep
    if (editMode.value) loadEditGrid(); else loadCross()
  } catch (e) {
    toast('复制清单失败: ' + (e.message || e), 'error')
  } finally {
    seedBusy.value = false
  }
}

// ---- 新建期次：日期预填 + 名称解析自动填日期（2026-08-26） ----


function openNewPeriod() {
  if (showNewPeriod.value) {
    showNewPeriod.value = false
    return
  }
  showNewPeriod.value = true
  // 打开即预填（v242c 统一为**填报窗口**口径；v242d 按用户口径校正锚点）：
  //   报单日 = **明天** ⇒ 下单开始 = 今天、下单截止 = 明天、到货 = 明天 + 4 天
  //   （到货跟着报单日走，保持「到货 = 报单日 + 提前天数」的关系；三项均可手改）
  const t = new Date()
  const tomorrow = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)
  const arr = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 5)
  np.value.order_start = fmtDate(t)
  np.value.order_end = fmtDate(tomorrow)
  np.value.arrival = fmtDate(arr)
  // v803：名称由上面两个日期自动派生（npAutoName），无需再管「手改标记」
}

// v242f：取消新建 —— 关闭表单并清空已填内容。
//   不弹二次确认：这是用户**主动**放弃，与「误点遮罩」不同族（后者才需要"确认放弃/继续编辑"）。
//   npSoftWarn / npAutoName 都是 computed，跟着 np 自动归零，无需单独重置。
function cancelNewPeriod() {
  showNewPeriod.value = false
  // v273：开关也要一起复位 —— 下次打开表单必须是「默认沿用」，不能继承上次取消时的选择
  np.value = { name: '', order_start: '', order_end: '', arrival: '', seed_from_prev: true }
}

/* v803（2026-11-07）：v180 的「名称 → 日期」反解析整套退役。
   原因：名称与日期字段互为两个真相，对不上就是错期导出。现在名称是**只读派生值**
   （npAutoName = buildPeriodName(下单截止, 预计到货)），日期字段才是唯一输入。
   ⚠️ `parsePeriodDates` / `shiftPeriodNameDates` 两个工具**保留**：复制期次预览与
      历史名称平移仍在用（见下方 `pc` 相关逻辑）；小程序端也靠同一套「M月D日」正则。
   ⚠️ 改期次表单（pe）是**历史期次编辑**，按老板口径原名不动，仍可手改名称与日期。 */

// v242c：报单窗口只有一天时给出与「自动建表」口径对齐的提示（不阻塞创建 —— 后端
//   period_validate 允许 start<=end，且有些客户确实只报一天）
const npSingleDayWarn = computed(() => {
  const a = np.value?.order_start, b = np.value?.order_end
  if (!a || !b || a !== b) return ''
  return '这一期的「报单窗口」只有一天。自动建表用的是「报单日前一天 ~ 报单日」，若要口径一致，请把「下单开始」改成报单日的前一天。'
})

/* v273（2026-09-25）：新建期次表单用 ——「上一期」是哪一期，只用来**提示**用户
   「会带过来哪一期的商品清单」；真正执行沿用的是后端（`POST /api/forecast/periods`
   → `erp_db.forecast_period_prev_id` → `forecast_period_seed`）。
   🔴 判据必须与后端**逐字同源**，否则会出现「提示说带 A、实际带了 B」：
      ① 锚点是 **`order_start`（业务时间序）**，不是 id；
      ② 严格 `<`（窗口相等的一期不算「上一期」，后端注释里写了原因：两套建表口径会撞同一天）；
      ③ 并列时取 id 更大者（后端 `ORDER BY order_start DESC, id DESC`）。
   前端算不出来就不显示勾选项（`npPrevPeriod === null`）——宁可少一个提示，
   也不给一个会撒谎的提示。 */
const npPrevPeriod = computed(() => {
  const os = String(np.value?.order_start || '')
  if (!os) return null
  const cands = (periods.value || []).filter(p => String(p.order_start || '') < os)
  if (!cands.length) return null
  cands.sort((a, b) => {
    const sa = String(a.order_start || ''), sb = String(b.order_start || '')
    if (sa !== sb) return sa < sb ? -1 : 1
    return Number(a.id || 0) - Number(b.id || 0)
  })
  return cands[cands.length - 1]
})

async function loadPeriods() {
  try {
    const d = await forecastApi.periods()
    periods.value = d.periods || []
    const cid = d.current ? Number(d.current.id || 0) : 0
    if (d.current) {
      curPeriod.value = cid
      // 归属口径记录（= 后端 forecast_period_default()，与导入落库同源）；
      // 之后用户切下拉只看不改它。
    }
    // ⚠️ 必须**无条件**赋值：期次被全部删掉时 current 变 null，若沿用旧值，
    //    pick 步会继续显示一个已经不存在的「本期归属」，而导入实际会落 0。
    curOpenPeriodId.value = cid
    // v193：**进行中**期次（= 后端 forecast_period_current()，导入落库归属的同一判据）。
    // 与上面 cid 分开取 —— cid 来自 `current`（展示兜底口径），可能是一个已关闭的期次。
    openPeriodId.value = d.open ? Number(d.open.id || 0) : 0
    // v355：上面那个「进行中」的期次是不是其实**已经过了报单窗口**（僵尸），
    //   以及本租户的自动建表开没开（决定提醒说「系统会自动收」还是「只能你手动收」）。
    // ⚠️ 与 openPeriodId 同样**无条件赋值**；catch 分支里同样**不复位**（保持上一次的事实，
    //   接口抖动时不把已确认的警示撤掉，也不凭空造一个）。判据见 ref 定义处的注释。
    openPeriodStale.value = !!d.open_stale
    autoReapOn.value = !!d.auto_reap_on
    // v193：本次确实问到了后端（无论有没有进行中期次）⇒ 这才允许「没有进行中期次」这个结论成立。
    periodsLoaded.value = true
    forecastDenied.value = false   // v347：确实问到了 ⇒ 清掉上一轮可能留下的模块拒绝态
  } catch (e) {
    /* v347：**403 不再静默**。它是「这个角色没有「预报订货管理」的权限」，
       与「接口抖动 / 超时」是两回事 —— 前者要老板去开权限（用户自己解决不了、也猜不到），
       后者等一会就好（此时报原因反而是噪音）。其余错误一律保持 v193 的静默取舍。 */
    if (Number((e && e.status) || 0) === 403) forecastDenied.value = true
  }
}

async function loadOrders() {
  if (!curPeriod.value) return
  try {
    const d = await forecastApi.periodOrders(curPeriod.value)
    const orders = d.orders || d || []
    // 把已有报单填入草稿
    draft.value = orders.map(o => ({
      product_id: o.product_id,
      name: o.product_name,
      spec: '',
      unit: o.unit || '',
      requested_qty: o.quantity || 0,
      current_stock: null,
      avg_daily_sales: null,
      suggested_qty: null,
      verdict: '',
    }))
  } catch (e) { /* 静默 */ }
}

async function loadRebate() {
  try {
    const d = await auditApi.rebateSummary()
    rebateSummary.value = d.data || d || []
  } catch (e) { /* 静默 */ }
}


/* P1-4 下单主体徽标配色：把主体名稳定散列到 6 色色板（oe-c0..oe-c5）。
   不针对任何具体主体名做特判 —— 主体由租户在「报单配置」里自己定义，
   相同主体恒定同色，不同主体大概率异色。 */
const OE_COLOR_N = 6
function oeColorIdx(name) {
  const s = String(name || '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973
  return h % OE_COLOR_N
}
function achClass(ach) {
  if (ach == null) return ''
  if (ach >= 1) return 'val-ok'
  if (ach >= 0.8) return ''
  return 'val-bad'
}
function achProgressClass(ach) {
  if (ach == null) return ''
  if (ach >= 1) return 'green'
  if (ach < 0.7) return 'amber'
  return ''
}

onMounted(async () => {
  loadColWidths()
  loadBrandOptions()
  loadRebate()
  probeErp()
  // v161：列注册表要在渲染网格**之前**到位 —— 它决定"哪些列不可删除"以及有哪些自定义列。
  // 失败不阻断页面（降级到内置规则），但 loadColumnRegistry 内部会提示，不静默。
  await loadColumnRegistry()
  await loadPeriods()
  // 默认进入交叉表视图：按默认模式加载报单汇总表，避免空白
  if (viewMode.value === 'cross') {
    if (editMode.value) loadEditGrid(); else loadCross()
  }
  /* v653：空闲预取商品主档。用户在这次页面停留里**几乎一定会点「改单」**，
     而那一键要等 `/api/products/grid`（实测 0.31 秒）。预取把它藏进浏览时间里。
     ⚠️ 必须放在首屏那两个请求**发起之后**（本行以下）、且走 requestIdleCallback ——
        否则会和首屏抢连接，把「进页面」变慢、去换一个用户还没触发的操作。 */
  prefetchProductsGrid()
})

/* ===================================================================
   v654：编辑网格的「一行」拆成子组件 —— 行级渲染隔离
   -------------------------------------------------------------------
   问题（实测 2026-10-23，tenant 1 / 期次 36 / 294 行 × 53 列）：
     这 294 行原先是**同一个组件**里的一段 v-for ⇒ 改任意一格都会让整个组件的
     render effect 失效 ⇒ 294 行 × 53 列全部重建 vnode 并 patch。
     CPU profile 显示停手后那次 flush 为 143~186ms，其中 `(program)` 105ms（DOM 内建）
     + 两个模板渲染匿名函数 21ms 都在 patch 上；而 JS 侧的校验/合计合计不到 20ms。
     ⇒ 瓶颈是**渲染粒度**，不是计算量（这一点与最初的猜测相反，故按实测改）。

   做法：`<ForecastRow v-for>`，每行一个组件实例。改一格 ⇒ 只有该行的 render effect 失效。
     🔴 收益前提是下面这个 ctx **不含任何「另一行变化它就会变」的东西**：
        · 全表错误集合 `cellIssueIndex` / `errRowSet` —— 不进 ctx（行组件内按 issues 重算）
        · 全表行合计 `rowSumArr` —— 不进 ctx（行组件内 rowSum(row)）
        · 全表行警告 `rowWarnArr` —— 不进 ctx（rowWarn(row, sum)）
        · 全表软警告 `softAt` —— 不进 ctx（softOfRow(row, …) 按行调用）
        新增字段前先自问一句「它会不会因为别的行变化而变化」，会就不要放进来。

   🔴 必须用 `reactive`，**不能**用 `shallowReactive`：
      `cross` 是 ref、`visibleCols` 是 computed，而 `shallowReactive` **不解包 ref**
      ⇒ 子组件里 `ctx.cross` 拿到的是 RefImpl 对象，`ctx.cross.units.length` 直接
      `Cannot read properties of undefined (reading 'length')`，整个编辑表渲染崩掉。
      `reactive` 会在读取属性时解包 ref（Vue 文档「Ref 解包」），这才是这里要的语义。
      深层代理的代价只是每个对象被包一次（Vue 内部 WeakMap 缓存），不是每次读取都新建。
   =================================================================== */
const rowCtx = reactive({
  /* —— 状态（低频变化；变则全表重渲染，这是正确语义）—— */
  cross, visibleCols, selected, selAxis, selRange, editMode, condWarnOn, frozenExtra,
  hsMap, snapCompare, compareOn, showSuggest, showPrice, showSpark, yoyOn, namePh, flashCell,
  /* v2026-1112：「仅内部员工报单」开关 + 单点判据，下放给 ForecastRow（编辑网格表体）隐藏分销商列。 */
  internalOnly, isHiddenUnit: unitHidden,
  /* v756：粘贴落点矩形（低频变化：v786 起只在粘贴后置位、保存成功后清空 —— 符合 ctx「不放会因别的行变化而变化的东西」铁律）。 */
  pasteLand, pasteLandCls,
  softWarnCfg, prevUnitMap,
  /* v927：本期「已提交报单的客户」集合 —— 行组件调 softOfRow 时作为 miss 的前置条件。
     放进 ctx 不违反 v654 铁律：它是**低频变化**（只在整表加载时换一次 Set 引用），
     不随某一格的数量变化而变化。 */
  reportedStores,
  C_EXTRA_INPUT, C_PRICE_INPUT, SEQ_CI,
  /* —— 行级判据（只读本行 / 只读低频全局）—— */
  cellIssue, isFlash, inRange, inColSpan, frozenLeftOf, frozenRight,
  isCurRowHd, inRowSpan, rowBaseShown,
  /* 🔴 v656：聚合值单遍计算的结果（qty/boxes/amount/unitSum/masterSum/zero/boxMiss…）。
     放它进 ctx 不违反 v654 铁律「不放会因别的行变化的东西」—— 它**就是**全表合计，
     读取方是 ForecastAgg（表尾/汇总条），它们的职责就是显示全表数字；
     父模板不读它（parentRenders=0 不回归），且槽位级读取让 Vue 3.5 的
     「值不变不通知」自动剪掉与自己无关的重渲染。 */
  aggTotals,
  /* v892：`qtyListFor` 随 P2-1 候选 datalist 一起撤下（数量格不再挂 list）。 */
  moqWarn, heatOf, cellDirty, cellDiff,
  cellSoftMsg, softOfRow, softRatio,
  lossWarn, lossTip, rtBadge, rtBadgeTip, rowNote, setRowNote,
  ptExtraCellCls, ptExtraAlert, hasAllocTarget, ptAllocBtnTipLines,
  ptExtraMark, ptExtraTip,
  /* v903：长文案悬停一律走这一个入口（`openPtTipLines(ev, lines)`），文案各自成函数。
     删掉的三项：`ptExtraInputTitle`（内容并入 `ptExtraTip` 的 `_auto` 分支）、
     `ptAllocBtnTitle`→`ptAllocBtnTipLines`、`qtyAllocTitle`→`qtyAllocTipLines`。 */
  openPtTipLines,
  /* v901：悬停说明改由 body 上的 fixed 浮层承载 ⇒ 两态共用这一对开关
     （改单态由 ForecastRow 的 td 调用，必须经 ctx 下发）。 */
  openPtTip, closePtTip,
  /* v899：分摊是否已落地 —— 「分摊 / 已分」两态按钮的唯一判据（三个来源，见函数注释） */
  allocApplied, allocLandedCount,
  /* v895：加减单格（小单位）。**必须走 ctx** —— ForecastRow 是纯展示叶子，
     它自己不 import calc.js（否则"显示口径"会在两个文件里各写一遍，迟早分叉）。 */
  extraShowSmall, extraIsAuto, extraCellValue, onExtraInput, onExtraCommit,
  prevQty, deltaClass, deltaQty, sparkPoints, sparkColor, yoyQty, yoyPct,
  rowWarn,
  /* —— 交互（全是不依赖其它行的命令式函数）—— */
  adoptSuggestion, autoFillDown, delRow,
  isMinus, namePadStyle, nameSugKey, nameSugClose, onNameInput,
  numInput, numCommit, onCasePriceChange, onCellChange,
  /* v860：到货周期 / 下单日 两格（本轮从只读放开）的显示文案与提交。 */
  ruleCellText, onDaysCommit, onRuleCommit,
  /* v661：门店列的分摊叠加（显示值 / 接管标记）—— 见 applyAllocToRow 注释 */
  qtyCellShown, qtyCellDisplay, onQtyCellInput, onQtyCellCommit,
  /* v896：分摊回填的着色（加单绿/减单红）；v903 起悬停说明（原报→加减单→定稿）
     也走浮层，返回值是**行数组**（`qtyAllocTipLines`）。 */
  qtyAllocCls, qtyAllocTipLines,
  onCellDown, onCellOver, onFocusCell, onRowDown,
  openAlloc, showCellErr, showCellSoft, startFill, toggleRowSel,
  /* v892：`qtyOptKey` / `qtyCellOptions` 随 P2-1 候选 datalist 下线一并从 ctx 撤下。 */
  /* 🔴 v655：表头单元格抽到 ForecastHeadCell 子组件（从 ctx 读选区判据），父模板不再读
     `isCurColHd`（它内部读 selected）⇒ 聚焦换格只重渲染那一个表头格，父组件 0 次重渲染。 */
  isCurColHd, onHeadDown, onHeadOver, openHdrCtx, startResize, renameCol,
  /* v875：v705 曾把「列头漏斗 / 快捷插列」的一组判据与动作下发给 ForecastHeadCell，
     专供表头那两枚 14px 按钮。v874（查看态）+ v875（改单态）按钮全部移除后，子组件
     已无任何读取点 ⇒ 从 rowCtx 撤下这 6 个键，不再挂无人消费的下发。
     ⚠️ 撤的是**下发**，不是功能：cfHas/cfGet/cfText 仍被本页筛选胶囊与右键文案使用，
       quickAddCol 仍是查看态右键「新增一列…」的唯一实现（hdrAddColFromCtx 调它）；
       只有 quickOpenColFilter / qaTitle 两个纯按钮函数随按钮一起删除（见各自位置）。
     ⚠️ 其余键（onHeadDown / openHdrCtx / startResize / renameCol 等）仍在
       ForecastHeadCell 模板里被读，一条都不能动。
     ⚠️ v876：客户列表头 ✕ 移除 ⇒ `delCol` 也从这个下发里撤下（子组件已无读取点）；
       函数本体**保留**，仍是表头右键 hdrDeleteCol 与单元格右键 ctxDeleteCol 的唯一删列漏斗。 */
})
provide(FC_ROW_CTX, rowCtx)
/* 🔴 v655：返利冲刺摘要 `sprintSummary` 原被父模板直接读（工具栏 `v-if="sprintVisible"` +
   `<SprintChip :summary="sprintSummary">` 两处），而 `RebateSprint` 在改任意一格时会 emit 新
   summary ⇒ 父组件 render effect 订阅该 ref ⇒ 改一格父整模板重渲染一次。
   改为 provide 给子组件（SprintChip / SprintBoardBtn）自行 inject 读取，父模板不再碰
   `sprintSummary` ⇒ 改格只重渲染那两个叶子，父组件 0 次重渲染。数据仍只来自 RebateSprint
   的 emit（单一数据源纪律不变），只是不再经父模板中转。 */
provide('sprintSummary', sprintSummary)
</script>

<style scoped>
/* v666：编辑网格「分批挂载」期间的占位行。
   作用有两个，缺一不可：① 用等高的空行撑住表格高度 ⇒ 补齐过程中滚动条不跳动（用户在
   看第一屏时，位置不会被后面的补渲染顶走）；② 如实说明还有多少行在路上，而不是让人
   以为「商品变少了」。补齐完成后这一行自动消失。 */
.render-pending { background: transparent; }
.render-pending-td {
  padding: var(--sp-h6) var(--sp-3);
  vertical-align: top;      /* 文字贴顶：撑出来的是空白，居中会飘在那一大片空白中央 */
  color: var(--fg-3);
  font-size:var(--fs-sm);
  border: none;
}
/* v405（2026-10-08）：`.module-tabs` 的样式块已随页签条一起删除（净删除，无迁移遗漏）。
   ⚠️ 别把它当成"全站消失"：`Settings.vue`（设置）页内那一条同名的 `.module-tabs`
      是**另一个页面**自己的分区导航，与这里无关，未在本次范围内。
   ⚠️ 弹窗 / 表单内部的**分区**页签仍走全局的 `.main-tabs`（见 `styles/variables.css`），
      那不是模块导航，不受本次退役影响。 */
/* 报单配置嵌入为标签页时，去掉其自身 .page 包裹的内边距，并隐藏与标签重复的小标题（独立深链页不受影响） */
/* v424：`.config-panel` 随四页拆分改名 `.rcfg-obj`（它只剩「报单对象」这一页在用）；
   `.rcfg-obj :deep(.page){padding:0;margin:0}` 去掉内嵌页自身的容器边距（与外壳叠加会双倍）。
   🔴 原来的 `.config-panel :deep(.page-hd){display:none}` **已撤** —— 那时整页只有一个标签名
      「报单配置」，藏掉 h2 避免与标签重名；现在本页叫「报单对象」，
      **改挂 `.target-panel` 那条成例**：只藏 h2（与标签同名），保留副标题
      （「把系统全称 ↔ 报单简称(列头) ↔ 单型…」）—— 那句是业务口径，标签上看不出来。 */
.rcfg-obj :deep(.page){padding:0;margin:0}
.rcfg-obj :deep(.page-hd :is(h1,h2)){display:none}
/* v265 商品目标嵌入为标签页：同 config-panel 成例收掉内边距与重复标题。
   与报单配置唯一的差别 —— **只藏 <h2>「商品目标」（与页签同名），保留副标题**
   「按月设总量 · 分解到人 · 期次自动认领」：那句是业务口径，页签上看不出来。 */
.target-panel :deep(.page){padding:0;margin:0}
.target-panel :deep(.page-hd :is(h1,h2)){display:none}
.toolbar{display:flex;align-items:center;justify-content:flex-start;padding:var(--sp-4) var(--sp-4);margin-bottom:var(--sp-4);flex-wrap:wrap;gap:var(--sp-2)}
.tb-left,.tb-right,.toolbar>.tb-group{display:flex;align-items:center;gap:var(--sp-2);flex:0 0 auto}
.tb-left .btn,.tb-right .btn,.toolbar>.tb-group .btn{flex:0 0 auto;white-space:nowrap}
/* 工具栏单行布局（2026-09-12）：分三段，段间以 .tb-sep 分隔、段内 gap 8
   段1 .tb-ctx  期次上下文（期次选择 / 新建期次 / 审批状态徽标）
   段2 .tb-data 搜索与数据进出（搜索框 / 导入 / 导出）  ← v167：复制报单已下移到表格工具行
   段3 .tb-act  决策与编辑（补货建议 / 改单 / 编辑态工具箱）
   容量实测（v619 用真机逐档量「工具栏是否折行」重算，判据 tbH：单行 62 / 折行 102）：
     期次胶囊上限 —— ≥1460 → 208｜1360~1459 → 192（1440 下 200 起折行）｜<1360 → 150（160 起折行）
     对应工具栏：1600/1512/1440/1366/1280 五档均单行（v619 实测，见 .sel-period 与两条 @media）。
   表格级筛选器（仅显示有报单 / 品牌）已下移到表格卡片顶部的 .grid-ctl-row。
   v167：「复制报单」从段2 下移到同一行 —— 它与品牌筛选是同一条动作链的两步（先勾品牌、再复制那些
   品牌的编码/数量），且只对当前这张汇总表生效；下移后"勾品牌 → 复制"同行相邻，不必走回页头。
   编辑态多出的 5 个编辑按钮交由 .tb-edit-group 独占第二行（v169 校准：v168 撤掉编辑态「复制报单」后由 6 个减为 5 个），故 toolbar 保留 flex-wrap 作窄屏兜底。
   注：类名用 .tb-dense 而非 .tb-compact —— 后者是 variables.css 的全局类（Toolbar.vue 在用），避免命名碰撞。 */
.toolbar>.tb-group>*{flex:0 0 auto;white-space:nowrap}
/* 编辑控制组：编辑态独占整行（flex-basis 100% 强制换行），且位于工具栏最末 → 最贴近下方表格。
   v209：本组自 v209 起**同时被全屏表格工具行复用**（.grid-ctl-row 内那份，见 fsRowHosting）。
   故必须拆成「共用布局 + 上下文修饰」—— 原为单条 `.toolbar>.tb-edit-group` 同时管这两件事，
   若直接复用会连带继承「独占整行」(flex:0 0 100%)，在表格工具行里立刻被强制折行。 */
.tb-edit-group{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap}
.tb-edit-group>.btn{flex:0 0 auto;white-space:nowrap}
/* v201：编辑工具行的**常驻保存状态**（未修改 / 有未保存的改动 / 已保存 HH:MM）。
   放在「保存」按钮之后 ⇒ 阅读顺序自然变成「点保存 → 往右看结果」。
   三态用「小圆点 + 中文文案」，不依赖图标字体；底色用半透明 ⇒ 浅色与深色主题都可读。 */
.tb-edit-group>.save-state{flex:0 0 auto;display:inline-flex;align-items:center;gap:var(--sp-h6);
  padding:0 var(--sp-h10);height:28px;border-radius:var(--radius-lg);font-size:var(--fs-sm);white-space:nowrap;line-height:var(--lh-none)}
/* ① 工具栏内：独占整行（工具栏最末一段，视觉上紧贴下方表格） */
.toolbar>.tb-edit-group{flex:0 0 100%}
/* ② 表格工具行内：与同行控件并列 —— 不占满行、自身也不换行
      （行级换行统一由 .grid-ctl-row 的 flex-wrap 决定，避免「组内换行」产生视觉断层） */
.grid-ctl-row>.tb-edit-group{flex:0 0 auto;flex-wrap:nowrap}
.save-state .ss-dot{width:6px;height:6px;border-radius:var(--radius-circle);background:currentColor;flex:0 0 auto}
.save-state.clean{color:var(--t3);background:var(--bg4)}
.save-state.saved{color:var(--ok-green);background:var(--ok-green-bg)}
.save-state.dirty{color:var(--warn-amber);background:var(--warn-amber-bg)}
.toolbar.tb-dense,.toolbar.tb-dense>.tb-edit-group{gap:var(--sp-h6)}
.toolbar.tb-dense .tb-sep{margin:0 3px}
/* 窄屏（<1460）：收紧段间距、AI 按钮只留图标 → 单行仍成立。
   v619 断点由 1439 提到 1459：**1440 正好落在旧断点之外**（不触发收紧）⇒ 胶囊放宽到 208 后
   1440 视口实测工具栏折行（tbH 62 → 102），而 1366 因为走了收紧档反而单行 —— 断点前后行为
   倒挂。提到 1459 让 1440 也吃收紧档，并同时把胶囊收到实测值 192（1440 下 200 起折行）。 */
@media(max-width:1459px){
  .toolbar,.toolbar>.tb-group,.toolbar>.tb-edit-group{gap:var(--sp-h6)}
  .toolbar .tb-sep{margin:0 3px}
  .tb-ai-txt{display:none}
  /* v842：192 → 212。v619 那个 192 是「1440 下 200 起折行」测出来的，但该结论的前提是
     期次名 163.3px + 原生箭头预留；v842 把箭头改成自绘、预留还给了文字，且 .sel-period
     期次名字号降到 13px 后整句只需 196px ⇒ 212 仍在本档「不折行上限（v842 实测 1440 档 ≥300）」之内。
     这里不再单独收窄，与默认档同值，避免"1440 比 1512 还窄"的倒挂。 */
  .toolbar .sel-period{max-width:212px}
}
/* 🔴 v621f 审批人姓名让位：断点**独立**在1539（不是 1459）—— 真机实测 1512 下这条角标
   整条 164.8px（姓名占 88.8），去掉姓名后工具栏 need 1130 / 可用 1177 才回到单行。
   挂进 1459 那档会漏掉 1512（它 > 1459，不吃那档规则）⇒ 实测 h 仍 102。
   判据同 .cb-by 注释：状态（「已确认」/「待审核」）任何宽度常显，姓名降级到 title。 */
@media(max-width:1539px){
  .confirm-badge .cb-by{display:none}
}
/* 🔴 v619 编辑态单独收窄：编辑态第一行比查看态多一个「工具箱」按钮（89px），胶囊放宽后会顶折。
   真机基线（同一构建只改内联宽度，量 toolbar 高：编辑态正常两行=100，多折一行=138）：
     1366 胶囊 192 → 138（折）；收到 150 → 100（不折）
     1280 胶囊 150 → 138（折）；收到 126 → 100（不折）—— 126 正是 v619 之前该档的值
   所以这两档编辑态各自回落到「能保持两行」的宽度；1440 及以上编辑态用 192/208 实测仍是 100。
   取舍：1366/1280 编辑态里期次名可能被截（与 v619 之前完全一致，不是新问题），
   换来表格不被挤矮 38px —— 改单时看数量比看期次全名更要紧，且期次日期在查看态已确认过。 */
@media(max-width:1439px){
  .toolbar.tb-dense .sel-period{max-width:150px}
}
/* 1366 及以下档：三条收紧共省约 80px。
   🔴 v621f 断点由 1359 提到 **1369**：1366 这一档实测 need=1022（与 1440 完全相同）
   但可用只有 1063（比 1440 少 74px），叠加 .tb-sep 的**外边距不计入元素宽度**
   （2px 宽 + 上下 margin + 2 个 gap，约 22px）刚好溢出 3px ⇒ 工具栏 62 → 100。
   教训：算「这行放不放得下」必须把 margin/gap 全算进去，只加元素 getBoundingClientRect 宽度会算漏。
   ① 隐藏两条 .tb-sep 装饰分隔条 —— 不丢任何信息/控件；
   ② 段间距 6 → 5（1px，肉眼不可辨；编辑态第一行多一个 89px 的「工具箱」按钮，靠它压住不折行）；
   ③ 期次选择器收到 150 —— v619 实测 150 是该档不折行的上限。
   ⚠️ 取舍：该档期次名仍装不下整句（13px 下整句需 196px，而 1280 档不折行上限只有
     164px）—— 这是**宽度**的物理限制，不是样式没写对。v842 把该档从 150 提到 160
     （仍在 164 上限内），多露约 1 个字；完整全名由 `.sel-period` 的 :title 悬停显示兜底。
     1370 及以上一律显示全名（≥1370 给 212）。用户若在意期次全名，拉宽窗口即可。 */
@media(max-width:1369px){
  .toolbar>.tb-sep{display:none}
  .toolbar,.toolbar>.tb-group,.toolbar>.tb-edit-group{gap:5px}
  /* v842：150 → 160。实测该档（含 1280）不折行上限 164，留 4px 余量。 */
  .toolbar .sel-period{max-width:160px}
  /* v619：该档编辑态回落到 126（v619 之前的原值）—— 实测 150 会让编辑态多折一行（100 → 138） */
  .toolbar.tb-dense .sel-period{max-width:126px}
  /* v621f：「新建期次」收成纯 `+` 图标（省 66px）。它本来就带 title 与 aria-label，
     窄屏下悬停即知；与「补货建议」在同档用同一手法（.tb-ai-txt），属既有约定不是新发明。 */
  .np-txt{display:none}
}
/* 期次选择器：v619 从「限宽 150」改为「按内容自适应」。
   🔴 v619 之前这里是 max-width:150 —— 实测（1600 视口、14px 字体）当前期次名
   「2026-10-19 报单期次」文字宽就有 136.8px，扣掉左右 padding 16 后只剩 134px 给内容区，
   再减原生下拉箭头的预留（约 20-24px）⇒ 实际可用约 **114px**，于是「报单期次」被截掉一截，
   用户只看到「2026-10-19 报单…」。而「报单期次」四个字正是判断"这期是不是我要报的那期"的
   关键信息，日期+名称缺一段就等于胶囊失效。
   现改 width:auto（浏览器按**最长 option** 自然算宽，这是唯一不需要猜箭头宽度的算法），
   max-width 208 只作兜底：实测最长历史期次名「9月20日报单9月25日到货」=163.3px，
   +padding16 +箭头预留 ≈ 203px，208 留 5px 余量。宽度由最长名决定、切换期次**不抖动**。
   分档见下方 @media：窄屏优先保「工具栏不折行」，宽屏优先保「期次名显示全」。

   🔴 v842（2026-11-11）又截了 —— 老板报「期次没有完整显示」。根因：**v803 改了期次名格式**，
   从「2026-11-08 报单期次」变成自动派生的「11月10日报单 · 11月14日到货」（14px 下文字宽 179.2px），
   而 208 这个上限是按旧名 163.3px 定的。**上限是死的、名字是会长长的，绑死具体字数必复发。**

   ⚠️ 两条「看起来该管用」的路都不通，别再试（v842 逐条实测过）：
     ① 加宽：1512 档工具栏「不折行上限」实测 212px（216 折），加不上去；
     ② `appearance:none` + 自绘箭头：**换不掉** Chrome 给 select 的内部预留（约 17px）。
        实测 max-width 设成 260 甚至 none，框宽仍是 208、末尾「货」照样被裁 —— 裁它的是
        「自然宽本身就少算」，不是 max-width。自绘箭头仍保留（外观可控、深色下也看得见），
        但它**不省宽**，别指望它。

   ✅ 真解法：**字号 14 → 13px**（`--fs-base`，与同排 `.btn-sm` 按钮、`.fld` 搜索框本来同值）。
     整句所需 208 → **196px**，212 上限够用，且比原来还窄 12px，所以分档断点一个都不用动。
     视觉上也是归一：工具栏里只有 input/select 是 14px，其余控件一直是 13px。

   🔴 判「装不装得下」不能用「canvas 文字宽 + padding」—— 那只算了两头，漏掉浏览器给 select
     的内部预留。v842 连算两次都说「够」，截图一看末尾「货」就是没了。**唯一可信的判据是截图目视。**
   ⚠️ 也别指望 text-overflow:ellipsis：原生 select 不认，宽度不够就是硬裁，连省略号都没有。 */
.sel-period{width:auto;max-width:212px;height:32px;font-size:var(--fs-base);
  padding:0 var(--sp-5) 0 var(--sp-h6);flex-shrink:0;
  appearance:none;-webkit-appearance:none;cursor:pointer;position:relative;z-index:2;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238a8a92' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right var(--sp-1) center;text-overflow:ellipsis;white-space:nowrap}

/* ---- P0-1 交叉表视图 ---- */
/* v912：`.draft-seg`（原 ViewSeg 在「报单草稿卡标题栏」那一份的定位微调）已随面板删除。
   `.ph-actions` 保留 —— 它还有别的宿主（面板标题栏右侧动作组通用类）。 */
.ph-actions{margin-left:auto;display:inline-flex;gap:var(--sp-2)}
/* 2026-08-27 期次确认徽标（经理保存汇总表=审批定稿） */
.confirm-badge{display:inline-flex;align-items:center;gap:var(--sp-1);font-size:var(--fs-sm);padding:3px var(--sp-h10);border-radius:var(--radius-sm);font-weight:500;white-space:nowrap}
.confirm-badge.ok{background:rgba(var(--suc-rgb),.14);color:var(--confirm-green)}
.confirm-badge.draft{background:var(--bg3);color:var(--t3)}
.confirm-badge.filter{background:var(--p-bg);color:var(--p-ink)}
/* v621f：审批人姓名单独成元素，窄屏（≤1459）降级到 title —— 实测「已确认 · 微信审核-主管」
   整条 164px，姓名部分约 88px，而「修改日志」进工具栏后 1512 及以下本来就只差 21~111px，
   这一条就是把它顶折的元凶。状态（「已确认」/「待审核」）任何宽度都常显。
   ⚠️ 用<i> 而不是裸文本节点：display:none 才有作用点，裸文本得包一层。 */
.cb-by{font-style:normal}
/* v599：「已隐藏 N 个零报单 / 已收起 N 个空列 / 另有 N 个在售商品未显示」这三个徽标原本是
   25.2px / 12px / 无边框 / cursor:auto 的浅青标签，夹在一排 32px / 13px / 1px 边框 / pointer 的控件
   （缩放 / 三个勾选框 / 品牌 / 复制报单）中间 —— ① 一行里高低不齐，右边缘像被咬掉一块；
   ② 它们带漏斗图标、文案是"已隐藏…/另有…"，看起来就能点，**点下去什么都不会发生**。
   故三个统一加 `.filter-act`：几何/字号/圆角/边框/悬停**逐属性对齐 `.tb-toggle`**（同行基准，
   连浅青底也去掉 —— 用户要求"不要跟旁边不一样"，那就一个像素都不差）。
   动作分别是：取消勾选「仅显示有报单」/ 勾上「显示空列」/ 勾上「显示全部商品」，
   也就是 title 里一直写着的那个手工动作 —— 现在直接点它就做了。
   ⚠️ 这三处在只读与改单两个分支各出现一次，模板必须同步改（否则改单里还是旧形态）。
   ⚠️ v914（2026-11-15）：「已收起 N 个空列」这个徽标随「显示空列」开关一并删除，现只剩两个
      （「已隐藏 N 个零报单」/「另有 N 个在售商品未显示」），本段几何规则对它们仍然生效。 */
.confirm-badge.filter.filter-act{
  height:32px;padding:0 var(--sp-3);font-size:var(--fs-base);font-weight:500;
  background:transparent;color:var(--t1);
  border:1px solid var(--bd);
  cursor:pointer;user-select:none;
  transition:background var(--dur-base);
}
.confirm-badge.filter.filter-act:hover{background:var(--bg2)}
/* v602：**三个徽标不带图标，只留文字**（用户拍板）。
   来龙去脉：v601 把它们从 `filter` 漏斗换成 `eye-off`（原与右侧「品牌」按钮同图、且 16px vs 14px 差 2px），
   用户看过之后仍嫌图标多余 —— 它们本质是「状态 + 撤销动作」，同行勾选框也都没图标，图标在这里纯冗余。
   故整个删掉（连同 v601 那条 `svg.ico{14px}`）。
   ⚠️ 全屏态的 `badge-slim`（收成图标形态）**随之作废** —— 没有图标再收就是空框，故模板同步去掉
      `:class` 与 `v-if`，两个计数徽标与「另有 N 个」一样**全屏也显示完整文案**（与 v570 同一取向）。 */
/* P0-1 工具栏语义分隔条（筛选/数据/编辑/AI/设置 五簇） */
.tb-sep{display:inline-block;width:1px;height:20px;background:var(--bd);margin:0 5px;flex:0 0 auto;opacity:.65;align-self:center}
/* P0-2 状态徽标曾独立成行（.tb-status-row 已废弃：现直接挂在 .tb-ctx 段内，紧随期次选择器） */
.cross-area{margin-bottom:var(--sp-4)}
.cross-card{padding:0 var(--sp-4) var(--sp-4);overflow:hidden}
.cross-tbl{min-width:100%;font-size:var(--fs-sm)}
/* 🔴 v579：表头与合计行走**同一条高度链** —— 都取 --fc-cell（=20px 内容盒）。
   原实现 th 是 `padding:8px 7px` + 继承 body 的 line-height(1.6×12=19.2) ⇒ 38px，
   加上序号列表头那个 30×30 齿轮按钮撑到 **47px**，比合计行(22px)高一倍多。
   现在：垂直 padding 归零（只留 1px 顶留白凑出与合计行同高的 22px）、行高取 --fc-cell、
   表头内的齿轮/输入框一并压到 20px 内容盒 ⇒ 表头 = 合计 = 22px。
   ⚠️ 表头里的任何子元素高过 20px 都会重新把整行撑高（见下面 .col-cfg.gear / .cell-input 两条）。 */
/* v870（2026-11-14）：网格文字黑度统一到「商品名称」基准 --t1（#1d1d1f，白底 16.8:1）。
   原表头 / 主档数据列 / 数量格 / 只读格走 --t2|--t3（浅色下同为 #6a6a70，仅 5.4:1），
   主管反馈「除商品名称外都偏浅、看不清」。本次只把**有值文字**提到基准，字重同基准 500。
   ⚠️ 范围纪律：全局 `table.tbl td.seq-cell`（variables.css:1424）保持 --t3 不动，
      序号列改由本页 :deep 规则单点覆盖 ⇒ 不外溢到采购单等其它页面。
   ⚠️ 刻意不纳入：空值占位（· / —）、规格副行、明细标签、加载提示（它们代表「没有数」），
      以及合计暖棕 / 最终下单深青 / 警示红 / 热力等语义色（改成纯黑会丢掉口径自证）。
   ⚠️ 只动 color + font-weight：字号、行高、列宽、底色、边框、选中态、数据一律不变。 */
.cross-tbl thead th{position:sticky;top:0;z-index:5;background:var(--bg3);border-bottom:1px solid var(--bd);font-weight:500;color:var(--t1);padding:1px 7px 0;line-height:var(--fc-cell,20px);white-space:nowrap}
/* 序号列（查看态 + 改单态共用）：特异性 (0,3,1) 稳压全局 (0,2,2)，仅本网格生效。
   选中行 `.row-sel .seq-num` 走 --p-ink / 600，作用在更内层 span 上，优先级更高 ⇒ 状态色保留。 */
:deep(.cross-tbl td.seq-cell){color:var(--t1);font-weight:500}
/* v875：v666/v667 的两枚列头小按钮（漏斗 / ＋）样式已整体删除 ——
   查看态 v874、改单态 v875 先后移除按钮，两态表头现在都只剩标题文字 + .col-resizer
   （查看态另有序号列的列设置齿轮）。原 9 条规则全是 .th-qa / .th-funnel 的专属尺寸、
   hover / 已筛选高亮 / 10px 图标覆盖，没有任何其它元素复用 ⇒ 一并清掉，不留死样式。
   ⚠️ 已筛选列的**表头高亮**随之消失：筛选生效仍由顶部 .filter-row 胶囊、底部
      「筛选后 N / 共 M 行」、右键「修改筛选…」三处自证，功能不丢。
   ⚠️ 表头行高 20px 的成因不在这里（是 .th-in 与 .sort-ind 的 12px inline-flex 规则，
      见下方 v579 注释）⇒ 删按钮样式不改变行高 / 列宽 / 命中区。 */
/* v579：排序箭头的 svg 是 inline-block + `vertical-align:middle` ⇒ 它按基线对齐会给行盒
   额外顶出 2px（实测 .th-in 从 20 → 22、整行 24）。改成 12px 高的 inline-flex「盒子」后
   svg 不再参与基线计算 ⇒ 行盒回到 20px、整行 **22px = 合计行**，且箭头视觉上更居中。
   ⚠️ 只作用于本页表头，别上提到全局（采购单等页的表头高度另有自己的口径）。 */
.cross-tbl thead .sort-ind{display:inline-flex;align-items:center;height:12px;vertical-align:middle}
/* 🔴 v738：冻结列的底色**必须跟着行走**，不能写死 `var(--bg)`。
   由来（用户 2026-11-03）：「序号 / 商品名称 / 到货周期 三列的行底色不跟着斑马纹深浅交替」。
   根因不是斑马纹没画上，而是**画在了被盖住的地方**：斑马纹是 `<tr>` 的背景，
   而冻结列为了遮住横向滚过来的内容，自己在 `td` 上刷了一层**不透明白底** ⇒
   行底色被这层盖掉。实测（同一 zebra 行，浅色）：tr=#f5f5f7，前三格=#ffffff，第四格起=#f5f5f7。
   ⇒ 冻结列改读 `--row-bg`（由下面各条行状态规则统一下发），仍未声明时兜底 `var(--bg)`。
   同一处变量化的收益：hover / 选中 / 错误行**一并**恢复，不会出现"斑马纹修好了、hover 还是死的"。 */
:deep(.cross-tbl .frozen){position:sticky;left:0;background:var(--row-bg,var(--bg));z-index:6;min-width:200px;box-shadow:1px 0 0 var(--bd)}
/* v184：到货周期是**固定列**，但比「商品名称」窄得多 —— 覆盖 .frozen 的 200px 宽度下限。
   ⚠️ 位置：排在 `.cross-tbl .frozen` 之后（既然后写者赢，又多了个类 → 特异性更高，双重保险）。
   ⚠️ 本表是 `table-layout:fixed` ⇒ **列宽实际由 colgroup 的 colW() 单独决定**
      （COL_DEFAULTS.arrival_lead_days = 92），这条 min-width 当前不参与计算、属**防御**：
      一旦有人把表改回 auto，它会阻止该列被 `.frozen` 的 200px 下限顶宽。
   ⚠️ 别把 min-width 写回模板的 inline style：inline 优先级最高，会盖掉这条。 */
:deep(.cross-tbl .frozen.fc-cycle){min-width:88px}
:deep(.cross-tbl thead .frozen){background:var(--bg3)}
/* v870：查看态主档数据列（条码 / 厂家编码 / 永辉编码 / 品牌 / 规格 / 单位 / 分销价 / 到货周期 / 下单日 / 自定义列）
   原先统一 --t2 ⇒ 与同排商品名称（--t1）差 11.4:1 对比度，是「只有品名够黑」的直接来源。
   改单态这些 td 里是 input（自带 --t1），颜色不受影响；这里的 font-weight 同样由 .cell-input 单独下发。 */
:deep(.fc-code){min-width:96px;font-variant-numeric:tabular-nums;color:var(--t1);font-weight:500;font-size:var(--fs-xs)}
:deep(.fc-num){min-width:72px;text-align:right;font-variant-numeric:tabular-nums;color:var(--t1);font-weight:500}
:deep(.fc-text){min-width:70px;color:var(--t1);font-weight:500}
:deep(.fc-name){min-width:200px}

/* ---- 列配置条 + 菜单 ---- */
/* 🔴 v408：`.col-config-bar` / `.col-menu*` / `.col-cfg` / `.gear` / `.th-in` / `.btn-xs`
   已**整体上提全局**（`src/styles/variables.css`「列设置」段）—— 采购单列表
   （`/inventory/purchase`）接入齿轮后成为第二个宿主页，两页共用同一份外观与定位契约。
   本文件不再保留副本（本仓「同一选择器 ≥3 次且逐字相同 ⇒ 必须上提」，UI-SPEC §8.4）。 */
/* P1-② 表格去线：去掉表体行分隔线，行区分完全交给斑马纹 + hover（已存在），
   40+ 列大表视觉更透气；表头底线 / 列合计顶线 / 分组头底线保留（结构性分隔）。 */
/* 🔴 v575：**行高的唯一来源 = `--fc-cell`（单元格内容盒高度）**。
   为什么要单独立一个变量：此前「只读态」和「编辑态」各自算自己的高度 ——
   只读是文本继承 body 的 line-height，编辑是 `.cell-input` 的固定 height，
   两者互不相干 ⇒ 同一行在「汇总视图」和「改单填写」里能差 2~3px，行高参差、密度降不下来。
   现改成：td 的 line-height、输入框、表头齿轮**全部取同一个值** ⇒ 两态必然等高。
   🔴 v606：20 → **18px**（用户要求"每行再压一档"）。
     · 数据行实测 18 + 2（`.seq-num` 是 20px 的 inline-block，基线对齐给行盒多顶 2px）= **20px**
     · 表头 / 表尾合计栏同步落 20px（三者共用这一个变量，不许单独写死数字）
   ⚠️ 改这个值等于同时改两态 + 表头 + 合计栏，不要再给某一种状态单独写高度。
   ⚠️ 16px 是下限：错误/疑点角标 13×11、改过角标 6px 三角、填充柄 9px，再压会互相压边。
   🔴 **行高真凶往往不是这个变量** —— v606 之前编辑态一直是 31px（18+2 之外又多 9px），
      根因是当时行尾操作列 `.btn-del` 30×30 + `inline-flex` **按基线参与行盒**（与 v579 表头齿轮同款，v885 已随该列撤除）。
      所以：**行比预期高一截时，先逐格量 td 高度、再量格内子元素的 display/vertical-align**。 */
/* v592：`--cell-pad-h` = 单元格**横向**留白，与密度档同步（舒适 8 / 紧凑 6，见下方
   `[data-density="compact"] .cross-tbl tbody td`）。编辑框靠它出血铺满整格，
   所以它必须"跟着密度走"，不许在别处写死数字（写死 8px 在紧凑档会外溢 2px 盖到邻格）。 */
.cross-tbl{--fc-cell:18px;--cell-pad-h:8px}
/* 🔴 v577：**垂直 padding 归零，行高紧贴编辑态输入框**。
   用户三轮反馈「太高」，前两轮只压了紧凑档（25px），但他实际用的是**舒适档 35px**
   （云端 ui-density=cozy，2026-10-14 设的）⇒ 改的地方不是他看的地方。
   本次直接以「内容盒 = 输入框高度」为准，不再靠 padding 撑高：
     · 行高 = `--fc-cell` 20px + 表格分割线 ≈ **21px**，编辑态输入框同为 20px ⇒ 严丝合缝
     · 密度开关此后**只影响横向留白**（舒适 8px / 紧凑 6px），不再拉开行高
   ⚠️ 不要再给任一密度档单独加垂直 padding —— 那会重新把两档拉开。 */
.cross-tbl :deep( tbody td){padding:0 var(--sp-2);white-space:nowrap;line-height:var(--fc-cell)}
/* 🔴 v571：本表此前**无视全站密度开关**（设置页「紧凑/舒适」对这一页不生效）。
   原因不是没写，而是**同分被后者覆盖**：页面 scoped 的 `.cross-tbl tbody td[data-v-x]` = (0,2,2)，
   全局 `[data-density=compact] table.tbl td` 也是 (0,2,2)；而页面 CSS 属懒加载 chunk、在
   全球样式表之后注入 ⇒ 恒由 7px 胜出（已在产物里同时确认两条规则存在）。
   修法：本表**自己**显式声明紧凑档，特异性 (0,3,2) 稳压基础档 ⇒ 不依赖样式表加载顺序。
   ⚠️ 别改成 `.grid-area .cross-tbl td` 那种"加一层父类"的写法 —— 那同样会把全局紧凑档压死。 */
[data-density="compact"] .cross-tbl :deep( tbody td){padding:0 var(--sp-h6)}
[data-density="compact"] .cross-tbl{--cell-pad-h:6px}
[data-density="compact"] .cross-tbl :deep( thead th){padding:1px 7px 0}
.qty-th{text-align:center;min-width:52px}
/* ── v739：客户列整列拖动 ───────────────────────────────────────────────
   反馈分三层，缺一层用户就会怀疑"到底动了没"：
     ① 源列表头 `is-drag-src`：浅青底 + 青框 ⇒ 一眼看到"我现在搬的是这一列、它落在哪"。
        🔴 v883：原先用整格 `opacity:.45` 做「半透明」—— 但它是 sticky 表头，整体降透明度
        会让滚过去的数据行透上来（与 .calc-th.final 同一个缺陷）。改成不透明底 + 浅青叠层，
        保留青框，去掉 opacity；拖拽反馈不丢，遮挡能力恢复。
     ② 真实让位：被搬的列**已经**在数组里换过位置了（表格当场重排）⇒ 不是虚影；
     ③ 跟手胶囊 `.cust-drag-ghost`：写得下客户名，横向滚很远也不会忘记在搬谁。
   ⚠️ `touch-action:pan-y` 而不是 `none`：横向手势留给拖动（否则触屏上按下就被浏览器
      当成横向滚动，永远等不到 pointermove）；纵向仍可滚页面。 */
.cross-tbl thead th.cust-col{cursor:grab;touch-action:pan-y}
.cross-tbl thead th.cust-col:active{cursor:grabbing}
.cross-tbl thead th.is-drag-src{background:var(--bg3);background-image:linear-gradient(var(--p-bg),var(--p-bg));box-shadow:inset 0 0 0 2px var(--p)}
body.cust-col-dragging{cursor:grabbing;user-select:none;-webkit-user-select:none}
body.cust-col-dragging .cross-tbl thead th.cust-col{cursor:grabbing}
body.cust-col-dragging .cross-tbl tbody td{cursor:grabbing}
.cust-drag-ghost{position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none;display:flex;align-items:center;gap:var(--sp-h6);max-width:240px;padding:var(--sp-1) var(--sp-3);border-radius:var(--radius-circle);background:var(--p-solid);color:#fff;font-size:var(--fs-sm);font-weight:600;line-height:var(--lh-none);box-shadow:0 8px 22px rgba(0,0,0,.22);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;will-change:transform}
.cust-drag-ghost .cdg-grip{opacity:.75;font-size:var(--fs-base);flex-shrink:0}
.cust-drag-ghost .cdg-name{overflow:hidden;text-overflow:ellipsis}
/* v597（B2）：数量列改**右对齐**（Excel 同款）。数字左/居中时个位对不齐，154 行里
   一眼看不出 66 和 660 差在哪；右对齐 + 等宽数字后，量级差异是**数位长度**带来的，
   扫读成本最低。
   ⚠️ 只动数量列（`.qty-cell` 及其输入框）。商品名/规格/条码仍居中或左对齐 —— 那是文本列，
      文本右对齐会让人找不到行首。 */
/* v870：数量格未命中 `.has` 时原为 --t3 ⇒ 有数的格看起来像「没数」。提到基准 --t1 / 500。
   ⚠️ 热力色由 heatOf() 内联写在 .qty-num / td 上，语义警示优先，这里不覆盖它。 */
:deep(.qty-cell){text-align:right;color:var(--t1);font-weight:500}
.qty-cell.has{color:var(--t1);font-weight:500}
.calc-th{text-align:right}
.calc-th.sum{background:var(--sum-bg);color:var(--sum-txt)}
/* 🔴 v883（2026-11-14）：**所有 sticky 表头必须不透明** —— 不透明底写在 background /
   background-color，语义浅染改走 background-image 叠层（与 v871 列纹、v873 定位指示同一轴）。
   根因（真实 Chrome 取证）：「最终下单」表头原写 `background:var(--p-bg)` =
   rgba(15,118,110,.10)，只有 10% 浓度。sticky 表头 z-index:7 本来就正确压在表体之上
   （elementFromPoint 命中 TH，不是层级倒挂），但**半透明底挡不住底下滚过去的数据行** ⇒
   向上滚时表体的「最终下单」数字透到表头文字上，视觉上像「数字盖在表头之上」。
   洋红探针取证：把数据行滚到表头正下方，现状表头格透出 36 个数据像素，改后 0 个。
   ⇒ 不抬 z-index（抬了也挡不住透明底），靠「遮挡面必须不透明」。
   ⚠️ 表体 `.calc.final` 数据格**仍保持半透明** —— 它要透出 v738 的行斑马纹，且不是遮挡面；
      下面只给 thead 里的表头格补不透明底。两条选择器分别对应改单态 `.calc-th.final`
      与查看态 `colCls('final') = 'num calc final'`，后者必须带 thead 前缀才压得住
      `:deep(.calc.final)` 的 (0,2,1)。 */
.calc-th.final{background:var(--bg3);background-image:linear-gradient(var(--p-bg),var(--p-bg));color:var(--p-ink)}
:deep(.cross-tbl thead th.calc.final){background:var(--bg3);background-image:linear-gradient(var(--p-bg),var(--p-bg))}
.calc-th.final .th-sub{font-weight:400;font-size:var(--fs-xs);opacity:.7}
/* 表体优化 P1/P2/P3：斑马纹/排序/分组/吸底合计 */
/* 🔴 v738：行底色**唯一源 = `--row-bg`**。这里只负责"这一行是什么色"，冻结列负责"照着刷"。
   ⇒ 以后新增任何行状态，只需在这里多写一行 `--row-bg`，冻结列自动跟上；
     反之若把底色只写在 `tr` 的 background 上，冻结列就又会脱节（本次缺陷即此）。
   ⚠️ `background` 仍保留给非冻结格（它们本来就能透出 tr 的底色，不必多刷一层）。 */
.tb-toolbar{display:flex;gap:var(--sp-3);align-items:center;margin:var(--sp-1) 0 var(--sp-2);flex-wrap:wrap}
.tb-toolbar .hint{color:var(--t3);font-size:var(--fs-sm)}
:deep(.cross-tbl tbody tr.data-row){--row-bg:var(--bg)}
:deep(.cross-tbl tbody tr.data-row.zebra){background:var(--bg2);--row-bg:var(--bg2)}
/* ── v935：整行悬停高亮（查看态 / 改单态各一条，色值同源 `--row-hover`） ──────
   用户 2026-11-16：「鼠标悬停某一网格时，会高亮该网格所在的整行。目前该高亮在查看态和编辑态下
   几乎不可见，请优化……同时补充深色模式样式」。
   🔴 病根是**色阶选错了**，不是选择器没命中（实测两态都确实在变，只是变了没人看得出）：
      · 旧值 `--bg3`：浅色 #fafafa 对白底只差 **5/255 ≈ 2%**，肉眼等于没变；
        对**斑马行** --bg2 #f5f5f7 它反而是**变亮** 5 ⇒ 奇偶两行的反馈方向相反，
        一深一浅，看起来像"这一行高亮被取消了"。深色 #3a3a3c 对斑马 #2c2c2e 也只差 14。
      · 200 行 × 40+ 列的宽表，视线常常落在中间某列 —— 底色必须够一档，才能把"同一行"横着串起来。
   ⇒ 改用专用 token `--row-hover`（浅色 #e7ebec、深色 #3f4746，取值理由见 variables.css）：
      浅色对白差 24 / 对斑马差 14（两档同向变深），深色对 bg 差 33+ / 对斑马差 17+（两档同向变亮）。
   🔴 必须**同时**下发 `--row-bg`：`.frozen`（商品名称冻结列）与 `.seq-cell`（序号列）是
      不透明 sticky 遮挡面，它们读 `--row-bg` 刷自己的底（v738）。只改 tr 的 background 会让
      左侧两列停在旧色、右侧变新色 —— 整行从中间断开，比不高亮更难看。
   ⚠️ 只动 background，不动 border / padding / width / position：行高、列宽、虚拟滚动
      （ROW_H 等常量）与选择/框选/错误行等状态一律不受影响。语义色优先级仍高于悬停：
      `.selected`（品牌色 10%，特异性更高）、`.row-error`（写在本条之后）都照旧压住悬停色。
   🔴 v936：以上只解决了"整行变不变色"，没解决"变成**几个色**" —— 列斑马纹 + 口径色让同一条带子
      深浅相间。悬停行的统一涂色见下面 v936 条。 */
:deep(.cross-tbl tbody tr.data-row:hover){background:var(--row-hover);--row-bg:var(--row-hover)}
.cross-tbl.edit-tbl :deep( tbody tr:nth-child(even)){background:var(--bg2);--row-bg:var(--bg2)}
/* 改单态：行是 ForecastRow 渲染的，**没有** `data-row` 类，斑马纹来自上面那条 nth-child(even)；
   本条与它同特异性（各 3 类 2 元素）、且写在它之后 ⇒ 悬停时覆盖斑马色，奇偶行统一成同一个悬停色。 */
.cross-tbl.edit-tbl :deep( tbody tr:hover){background:var(--row-hover);--row-bg:var(--row-hover)}
/* ── v871：按列交替的斑马纹（叠在既有行斑马纹之上） ───────────────────────
   用户 2026-11-14：40+ 列「看不清是哪一列、容易填错单元格」。
   ① 为什么用 background-image 而不是 background：
      行纹的唯一源是 tr 的 background(--row-bg)，冻结列 / 序号列又各自刷了一层不透明底
      （v738）。列纹若也写 background-color，会整片盖掉行纹、冻结列再脱节一次。
      background-image 走独立轴：半透明叠在 tr 底色 / td 底色之上 ⇒ 行纹与列纹相乘，
      「白 / 行灰 / 列灰 / 行列叠加」四档都在。与 v756 粘贴落点同一手法。
   ② 为什么按「可见列」计数：v-show 隐藏的列（列设置、仅内部员工报单）仍留在 DOM 里，
      直接 :nth-child(even) 会在隐藏列分散时出现连续两列同色 ⇒ 用
      :nth-child(even of td:not([style*="display: none"])) 只数真实可见的 td。
      隐藏/显示列、拖动列、条件列开关后相位自动重排，零 JS、零模板改动。
   ③ 状态可区分（不依赖、也不新增 !important）：
      · 表头 thead：规则只挂 tbody，表尾表本就无 thead ⇒ 天然不染；
      · 选中格 / 框选 / 错误格 / 条件告警 / 整行选中 / 热力 / 手工价：它们用 background
        简写（内联或 !important），简写会把 background-image 复位为 none ⇒ 语义色原样保留；
        这里再显式 :not() 一遍，防止将来有人把状态改成 background-color 长属性时被列纹抢色；
      · .cur-col-hd / .cur-row-hd 的「定位指示」同为 background-image（v873 换浅青叠层后仍同属此轴）：
        前者在 th（不染），后者在第 1 列 seq-cell（可见列序号 1 = odd，不染）⇒ 两条轴互不抢占；
      · td.sel-col 的 inset 巨幅阴影本就在背景之上，仍显式排除，列选中态更干净。
   ④ 强度 rgba(var(--t3-rgb),.08)：浅色比原底暗约 12/255、深色比原底亮约 11/255，
      与既有行纹（白 ↔ #f5f5f7，差 10）同量级；--t3-rgb 两套主题各自定义，深浅自动换向，
      零裸色值。文字 --t1 在最深叠加格上仍 ≥14:1（浅色）/ ≥11:1（深色）。
   ⑤ 只改背景：不动 border / padding / width / position / 交互 / 数据；不加列分隔线，
      沿用 P1-②「表体去线」的既有决定。
   ⑥ v872（用户 2026-11-14「斑马纹要延伸到合计行」）：表尾是**独立第二张 table**
      （v580 粘性底栏约束下 <tfoot> / sticky;bottom 都不可靠），但它的 td 序列、
      v-show 隐藏方式、colCls 语义类（.sum / .final）与表体数据行**完全同源**：
      查看态 `tr.col-total` 用 `v-for col in colOrderList`，改单态 `tr.foot-row` 用
      visibleCols + cross.units + 条件列，隐藏列一律 `style="display: none"`。
      ⇒ 只需把 `.col-total-bar` 加进容器 :is()，竖条即接到最后一行，且按「可见列」
      计数与上方数据列逐格对齐；隐藏/拖动/条件列开关后表体与表尾**一起**重排，零 JS。
      ⚠️ 表尾 td 自带 background **简写**（.col-total td / .foot-row td /
      .col-total-bar .frozen → v873 起 --bg4）会把 background-image 复位为 none；本规则
      特异性远高于它们 ⇒ 简写照旧负责灰底、列纹只叠半透明层，两者不互抢、合计行
      仍靠 --bg4 + 加粗与数据行区分。.calc.sum(暖棕) / .calc.final(深青) 继续由
      :not() 排除，口径色一眼可辨（v936 起**悬停行**例外：那一行统一涂 --row-bg，见下面 v936 条，
      否则悬停带会被这两块色挖断成三截）；表头仍不染（列纹从表头下方贯通到表尾）。 */
:is(.cross-viewport,.edit-grid-wrap,.col-total-bar) :deep(.cross-tbl tbody tr:not(.row-error):not(.row-disabled):not(.row-sel):not(.cond-warn):not(.selected):not(:hover):not(.cur-row-hd) > td:nth-child(even of td:not([style*="display: none"])):not(.selected):not(.cell-active):not(.range-sel):not(.invalid):not(.paste-land):not(.sel-col):not(.row-bad):not(.sum):not(.final):not(.warn-low):not(.warn-short)){
  background-image:linear-gradient(rgba(var(--t3-rgb),.08),rgba(var(--t3-rgb),.08))
}
/* 兜底：不支持 :nth-child(An+B of S) 的旧浏览器（Chrome <111 / Firefox <113）。
   退化为按 DOM 列序交替 —— 隐藏列分散时相位可能不齐，但列纹不会整片消失。 */
@supports not selector(td:nth-child(2n of td)){
:is(.cross-viewport,.edit-grid-wrap,.col-total-bar) :deep(.cross-tbl tbody tr:not(.row-error):not(.row-disabled):not(.row-sel):not(.cond-warn):not(.selected):not(:hover):not(.cur-row-hd) > td:nth-child(even):not(.selected):not(.cell-active):not(.range-sel):not(.invalid):not(.paste-land):not(.sel-col):not(.row-bad):not(.sum):not(.final):not(.warn-low):not(.warn-short)){
  background-image:linear-gradient(rgba(var(--t3-rgb),.08),rgba(var(--t3-rgb),.08))
}
}
/* ── v936：悬停整行必须是一条「同色等高的直线」──────────────────────────────
   用户 2026-11-16：「现在看上去不是一条直线，在深色的单元格收窄了、在浅色的单元格放宽了」。
   🔴 病根**不是**悬停色值，而是**同一条带子里有三种底色在打架**（v935 只换了色值，没治分层）：
      ① 列斑马纹 `background-image`（8% --t3，按可见列交替，v871）—— 隔一列一条深色竖杠；
         实测浅色 231,235,236 ↔ 221,225,226（差 10），深色 63,71,70 ↔ 72,79,78（差 9）。
      ② 口径色：`.calc.sum`（暖底实色 #fffbe6）、`.calc.final`（10% 主色）—— 在带子里挖出
         一个米黄块 + 一个青绿块，横看就是断成三截。
      ③ 冻结列 / 序号列各自刷 `--row-bg`（v738），与 ①② 再叠加一次。
   ⇒ 治法：悬停时**整行每个 td 统一涂 `--row-bg` 并清掉 background-image**，一次抹平 ①②③。
      · 用 `background` 简写（不是 background-color）：简写才会把列斑马纹的 background-image 复位；
      · 用 `--row-bg` 而不是 `--row-hover`：选中行 / 悬停选中行的 `--row-bg` 是 10%/14% 品牌色
        （v883），这样选中行悬停时整条带子同样是一个色，不会被这里"洗白"；
      · 列斑马纹那条规则同时加了 `:not(:hover)` —— 双保险，且省得靠特异性硬拼
        （那边 `:not()` 有 15 个，硬拼会写成怪物）；
      · **不覆盖**真正的状态色：选中格 / 框选 / 无效格 / 粘贴落点 / 列选中 / 行内告警
        （.warn-low/.warn-short 本就是 !important）/ 错误行 / 新增行（.new-row 有自己的品牌底）。
        这些是"这一格有问题"的信号，被悬停色盖住就是骗人。
   ⚠️ 只动 background / background-image，不动 border / padding / width / position / 行高。
   ⚠️ 代价（有意的取舍）：悬停那一行看不到口径底色了。但 `.calc.sum/.calc.final` 的**字色**
      仍是暖棕 / 深青（--sum-txt / --p-ink），列身份靠字色 + 表头照旧可辨；指针移开立刻还原。

   ── v937：底色加深 + 行内次要文字同时提亮 ─────────────────────────────────
   用户 2026-11-16（v936 上线当天）：「悬停高亮我用了两下现在又没有了，选中高亮还有」。
   实测规则**没坏**（连续悬停 6 行、虚拟滚动往返、点格/点行之后均正常命中，本行底色恒为 1 种），
   真正原因是**强度**：v935 的 --row-hover 对白底只差 9.4%、对斑马行只差 5.7% —— 斑马行本来就是灰的，
   整片 5% 的灰人眼两三次扫视就适应了；而选中行是品牌青（有色相），所以"选中还看得见、悬停没了"。
   ⇒ 底色加深到 Δ33 / Δ23（见 variables.css），**同时**把悬停行内的 `--t2` 提到 `--t1`：
      底色压深会把次要数字（--t2 #6a6a70）的对比度从 4.5 压到 3.8，提亮文字正好抵回来 ——
      悬停行反而更"聚焦"，不是"变糊"。`--t3` 不动：它只用于空值破折号（本身 opacity .55）与占位符。
   ⚠️ 只重定义**变量**，不写 color 属性 ⇒ 状态色（--danger/--sum-txt/--p-ink…）全部不受影响。 */
:is(.cross-viewport,.edit-grid-wrap) :deep(.cross-tbl tbody tr:not(.row-error):not(.row-disabled):not(.row-sel):not(.cond-warn):not(.new-row):hover > td:not(.selected):not(.cell-active):not(.range-sel):not(.invalid):not(.paste-land):not(.sel-col):not(.row-bad):not(.warn-low):not(.warn-short)){
  background:var(--row-bg,var(--row-hover));background-image:none;--t2:var(--t1)
}
/* ── v940→v941：编辑态「点格子 → 当前行整行亮，与勾选同色」 ────────────────────────────
   用户 2026-11-16 先拍板「需要点格子也整行亮」，再拍板「点格子要跟勾选一个色」。
   这条推翻 v378/v939 的「定位指示永不进数据区」半条约束 —— 但只推翻这一半，另一半仍成立且更关键：
     ✅ 与勾选**同一个 token** --row-selected（浅 #bad7d5 / 深 #42605f）—— v941 取消原 --row-focus
        独立档（浅 Δ42 / 深亮 48）。直接复用选中色，两处永远同步，点格子与勾选视觉一致。
        悬停仍是更轻的 --row-hover ⇒ 保留「扫过轻 / 选中（含点格）重」的层级。
     ✅ 列指示 cur-col-hd **仍只在表头** —— 数据区只有整行亮，不会出现 v378 老坑的
        "点一格整行整列都像被选中"（那个老坑的病根是定位+选中共用一个强通道 sel-col）。
     ✅ 真选中（row-sel 拖行号 / pick-sel 勾选）在 tr 级被 :not() 排除 —— 同色后这些行本来就已亮，
        排除是避免重复叠层；两种交互视觉一致，但状态语义仍分开。
   实现与 v936/v938 同构：tr 级下发 --row-bg（冻结列/序号列是不透明 sticky 面，必须跟着走 —— v738 老坑），
   td 级用 background **简写**统一涂色并 background-image:none（简写才清得掉列斑马纹那层）。
   同时列斑马纹两条规则加 :not(.cur-row-hd)（与 :not(:hover) 并列）—— 双保险，不靠特异性硬拼。
   ⚠️ 只动 background / background-image 与 --t2（底色压深后提亮次要数字，抵回对比度），
      不动 border / padding / width / position / 行高；状态色（无效/告警/当前格/错误行）一律不覆盖。 */
:deep(.cross-tbl.edit-tbl tbody tr.cur-row-hd:not(.row-error):not(.row-disabled):not(.row-sel):not(.pick-sel):not(.cond-warn):not(.new-row)){--row-bg:var(--row-selected);--t2:var(--t1)}
:is(.cross-viewport,.edit-grid-wrap) :deep(.cross-tbl.edit-tbl tbody tr.cur-row-hd:not(.row-error):not(.row-disabled):not(.row-sel):not(.pick-sel):not(.cond-warn):not(.new-row) > td:not(.selected):not(.cell-active):not(.range-sel):not(.invalid):not(.paste-land):not(.sel-col):not(.row-bad):not(.warn-low):not(.warn-short)){
  background:var(--row-bg,var(--row-selected));background-image:none;--t2:var(--t1)
}
:deep(th.sortable){cursor:pointer;user-select:none}
:deep(th.sortable:hover){color:var(--p-ink)}
.sort-ind{font-size:var(--fs-xs);margin-left:var(--sp-h2);color:var(--p-ink)}
.grp-head{background:var(--bg3);cursor:pointer}
.grp-head :deep( td){padding:var(--sp-h6) var(--sp-2);border-bottom:1px solid var(--border-subtle)}
.grp-toggle{display:inline-block;width:14px;color:var(--p-ink)}
.grp-sub-info{margin-left:var(--sp-h10);color:var(--t2);font-size:var(--fs-sm);font-weight:400}

/* 选区统计状态栏 */
/* 🔴 `position:fixed` 是**功能的一部分**，不是装饰。这条为什么必须浮起来：
   ① 表格自己是一个 `max-height:72vh` 的滚动盒（.table-wrap.edit-grid-wrap），
      统计条在它**下面**；整个页面又在 `main.content`（overflow-y:auto）里滚，
      页面比可视区高 ~574px ⇒ 1600×950 视口下统计条落在 y≈1200，**在屏幕外**。
      后果：用户刚框完一片格、正想批量填，入口却在屏幕外，得先往下滚 ——
      而这条统计条存在的**全部意义**就是"框完之后一眼看见"。
   ② 试过 `position:sticky;bottom:0`（真机实测**无效**）：它是 `.grid-area` 的
      **最后一个子元素**，包含块底边就在它下面 ⇒ sticky 无处可移（实测 top 仍是 1200）。
      这条约束是硬性的：页面里任何"把表格改矮"的做法都救不了（页头+工具栏就已经超出视口）。
   `left:var(--sidebar-w)` 让开左侧栏（该变量由 Shell 写在 documentElement 上，
   且侧栏可拖拽调宽 ⇒ 跟随自动生效）。
   `z-index:40` > 粘性列的 6；又远低于各类浮层（ctx-menu 1091 / modal 1130），不抢层级。 */
/* v873（方案二）：选区统计条与「当前选区/当前列」呼应 —— 沿用既有浅青底 + 淡青描边。
   只换底色与边线；label(--t1) / 数值(--p-ink) / 关闭按钮仍各自既有色，文字不整条变色。 */
.sel-stat{display:flex;align-items:center;gap:var(--sp-4);padding:7px var(--sp-4);background:var(--p-bg);border-top:1px solid var(--p-border);font-size:var(--fs-sm);color:var(--t2);position:fixed;left:var(--sidebar-w,248px);right:0;bottom:0;z-index:40;box-shadow:0 -2px 8px rgba(0,0,0,.07)}
/* 全屏层 `.grid-area.is-fs` 是 `position:fixed;inset:0`，把整个视口（含侧栏位）都占了
   ⇒ 那里必须让统计条铺满全宽，否则左边缘会凭空缺一块。 */
.grid-area.is-fs .sel-stat{left:0}
.sel-stat-label{font-weight:600;color:var(--t1)}
.sel-stat b{color:var(--p-ink);font-weight:600;margin-left:var(--sp-h2)}
.sel-stat-x{margin-left:auto;width:22px;height:22px;border:none;background:var(--bg);border-radius:var(--radius-sm);color:var(--t2);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.sel-stat-x:hover{background:var(--dan-bg);color:var(--dan)}
/* v212（P2-3）：选区统计条上的「批量填入」可见入口。放在 `margin-left:auto` 的关闭按钮
   **之前** ⇒ 它留在左侧统计数字那一簇里，跟「计数/求和/平均」同一组心智（都作用于选区）。 */
.sel-fill{display:inline-flex;align-items:center;gap:var(--sp-h6);padding-left:var(--sp-4);border-left:1px solid var(--bd)}
.sel-fill-label{color:var(--t2)}
.sel-fill-ipt{width:88px;padding:3px 7px;border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);font-size:var(--fs-sm);outline:none}
.sel-fill-ipt:focus{border-color:var(--p)}
.sel-fill-ipt::placeholder{color:var(--t3)}
.sel-fill-go{padding:3px var(--sp-h10);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);font-size:var(--fs-sm);cursor:pointer}
.sel-fill-go:hover:not(:disabled){background:var(--bg3)}
.sel-fill-go:disabled{opacity:.45;cursor:default}

/* 商品档案弹层 */
.profile-modal{max-width:480px}
.pf-grid{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--bd);border-radius:var(--radius-sm);overflow:hidden}
.pf-item{display:flex;flex-direction:column;gap:3px;padding:var(--sp-h10) var(--sp-3);background:var(--bg)}
.pf-item span{font-size:var(--fs-xs);color:var(--t3)}
.pf-item b{font-size:var(--fs-base);color:var(--t1);font-weight:600;word-break:break-all}
.pf-item.pf-note{grid-column:1 / -1}
.pf-warn{color:var(--dan) !important}
.pf-ok{color:var(--suc) !important}
.pf-mid{color:var(--war) !important}
.cross-tbl,.edit-tbl{border-collapse:separate;border-spacing:0;table-layout:fixed}
.cross-tbl :deep(>tbody>tr>td), .edit-tbl :deep(>tbody>tr>td){position:relative}
.col-resizer{position:absolute;top:0;right:-3px;width:9px;height:100%;cursor:col-resize;z-index:5;touch-action:none}
.col-resizer::after{content:'';position:absolute;right:3px;top:8%;height:84%;width:2px;border-radius:var(--radius-hair);background:var(--resizer-bg)}
.col-resizer:hover::after,.col-resizer.active::after{background:var(--p)}
/* v593：`position:relative` 是拖动填充虚线框的**定位基准**（覆盖层是它的绝对定位子元素）。
   `.fill-handle` 等原本就有的 absolute 元素都挂在 td 上（td 自己 relative）⇒ 不受影响。 */
/* ⚠️ v602：这里的 `72vh` 只剩**首帧兜底**作用 —— 真值由 JS 算出的 `editMaxH` 以
   内联 max-height 覆盖（见 recalcEditHeight：按「表格顶到视口底」反推，保证横向滚动条
   与合计栏不落到屏幕外）。`72vh` 是按视口算的，而表格上方还有约 300px 页头/工具栏，
   两者相加必然溢出（913 视口溢出 44px、780 溢出 81px）。别把内联那层去掉只留这条。 */
.table-wrap.edit-grid-wrap{flex:1 1 auto;min-height:0;max-height:72vh;overflow:auto;max-width:100%;position:relative}
/* v593：拖动填充的预览框 —— Excel 同款虚线。半透明填充让「哪几格会被改写」一眼可见。
   🔴 `pointer-events:none` 不可去掉：命中判定用 elementFromPoint，可命中就会吃掉整个拖动。
   z-index 4：低于冻结列（6）与填充柄（9），高于普通单元格。 */
.fill-marquee{position:absolute;z-index:4;pointer-events:none;border:1.5px dashed var(--p);background:rgba(15,118,110,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.55)}
/* v597（A1）：复制源「蚂蚁线」。用 4 条 `repeating-linear-gradient` 各画一条边（2px 宽），
   靠 `background-position` 位移做**流动虚线** —— 比 4 个子元素省 DOM，也比动画 `border-style` 可靠。
   ⚠️ 位移量必须等于虚线周期（5px 实 + 5px 空 = 10px），否则动画会「跳一下再走」。
   ⚠️ 四层的顺序 = 上 / 下 / 左 / 右，`keyframes` 里必须**逐层**给值，少一层会整组失效。 */
.copy-marquee{
  position:absolute;z-index:5;pointer-events:none;
  background-image:
    repeating-linear-gradient(90deg,var(--p) 0 5px,transparent 5px 10px),
    repeating-linear-gradient(90deg,var(--p) 0 5px,transparent 5px 10px),
    repeating-linear-gradient(0deg,var(--p) 0 5px,transparent 5px 10px),
    repeating-linear-gradient(0deg,var(--p) 0 5px,transparent 5px 10px);
  background-size:100% 2px,100% 2px,2px 100%,2px 100%;
  background-position:0 0,0 100%,0 0,100% 0;
  background-repeat:no-repeat;
  animation:copyAnts .9s linear infinite;
}
@keyframes copyAnts{
  from{background-position:0 0,0 100%,0 0,100% 0}
  to{background-position:10px 0,-10px 100%,0 -10px,100% 10px}
}
@media (prefers-reduced-motion: reduce){.copy-marquee{animation:none}}
/* v593：拖动期间全网格强制十字光标 —— 原来是「拖出填充柄就变回文本光标/箭头」，
   用户会以为拖动已结束（原话「光标没有跟着拖动移动」）。 */
.edit-grid-wrap.is-filling,.edit-grid-wrap.is-filling *{cursor:crosshair !important}
/* v401：序号列的**基础样式**（列宽 46 / 居中 / 灰字 / 等宽数字）已上提为全站唯一源 —— 见
   src/styles/variables.css 的 table.tbl .seq-th / .seq-cell / .seq-num，页面里别再抄一份。
   本节只保留 **Forecast 特有的宽表横向冻结** 规则（下面几条）。 */
/* 序号列冻结（v176）：横向滚动时保持可见 —— 「商品名称」之前这一列不许被滚走。
   ① 必须 sticky + **不透明**底色：sticky 只改绘制位置，透明底会把滚过来的内容透出来；
   ② 底色与既有冻结列 .frozen 完全一致（体 `--row-bg` 兜底 var(--bg) / 表头 var(--bg3) / 表尾 var(--bg3)），
      让「序号 + 商品名称」读作**一个整体冻结块**，而不是给序号列单染一条色带；
      🔴 v738：体不能用 `var(--bg)` 写死 —— 那会把 `<tr>` 的斑马纹整块盖成纯白（同 .frozen 的缺陷）；
   ③ 行状态优先级更高、**自动生效无需在此重复**：条件告警行 `.cond-warn>td` 带 !important；
      错误行 `.td.seq-cell.row-bad`(0,3,0) > 本规则(0,2,0)；键盘选中 `.cross-tbl td.cell-active`(0,2,1) 亦然；
      两个表尾的底色由下面第 3 行单独兜回 var(--bg4)（v873 与结果条同档），否则会被第 1 行（0,2,0 > .col-total td 的 0,1,1）染白；
   ④ z-index：单元格 6（与 .frozen 同级）、表头 **9** —— 表头必须高于既有 thead th(7) 与 th.frozen(8)，
      否则横向滚过来的普通表头会盖在序号表头上（同为 sticky，z 相同时后出现者胜）；
   ⑤ 权威列宽是 <colgroup> 的 colW('seq')（.cross-tbl/.edit-tbl 为 table-layout:fixed）；
      冻结列的右移量见 v184 的 frozenLeftOf()。 */
.cross-tbl .seq-th, :deep(.cross-tbl .seq-cell){position:sticky;left:0;background:var(--row-bg,var(--bg));z-index:6}
.cross-tbl thead .seq-th, :deep(.cross-tbl thead .seq-cell){background:var(--bg3);z-index:9}
:deep(.cross-tbl .col-total .seq-cell), :deep(.cross-tbl .foot-row .seq-cell){background:var(--bg4)}
/* v408：`.gear` 已上提全局（variables.css「列设置」段），此处不再保留副本。 */
/* v580：合计从「浮层」改回「表格的最后一行」（用户选 A：Excel 心智）。
   结构上它**必须**是滚动容器外的独立表（虚拟滚动 vs-spacer + zoom + 冻结列 translateX
   三重约束下，<tfoot> 与 sticky;bottom 都不可靠），所以只能从视觉上接上：
   ① `.grid-area` 的 10px flex gap 是**全页通用节奏**（工具行↔表体也是 10px），不能改它，
      只在本条上抵消 ⇒ 用相邻选择器，空态/其他兄弟节点不受影响；
   ② 原来 2px 粗线 + 上投影是「浮起来」的暗示，一并去掉，只留 1px 分隔；
   ③ 表内 `.col-total td` / `.foot-row td` 自己的 2px 上边框同时降为 0 —— 否则与容器这条
      叠加成 4px 双线，断开感反而更重。
   合计行仍靠灰底 + 加粗与数据行区分，不依赖那道线。
   v873（方案二「结果条」）：灰底从 `--bg3` 换到既有更沉一档 `--bg4`（浅 #f0f0f2 / 深 #444446），
   并同步下方 6 处同源底色（容器 / 冻结列 / 序号列 / 两种表尾 td / 全屏汇总条），否则接缝断层。
   ⚠️ 实测文字对比度：浅色 14.79:1、叠列纹 13.39:1；深色 8.92:1、叠列纹 7.75:1（仍 > 7:1）。 */
/* ── v917：合计条 = 滚动容器内的「粘性底行」 ─────────────────────────────────
   用户 2026-11-15：「左右滚动条现在在合计行上方，把合计行和表体分开了」。
   滚动条永远属于滚动容器、贴在它底边 ⇒ 合计条只要在容器外，就必然落在滚动条**下面**。
   搬进容器 + `sticky bottom:0` 后顺序变成「表体 → 合计条 → 横向滚动条」。
   🔴 三条配套（少一条就换一种毛病）：
     ① `width:max-content` —— 必须与表体同宽。只写 100% 时它是 1246px，横滚后留在原地，
        整条列位全错；
     ② `.col-total-vp` **不许** `overflow:hidden` —— 它会变成 sticky 的包含块，
        合计条里冻结的序号/商品名列就粘不住（实测错位 1675px，正是首版翻车的点）；
     ③ **不要**再加等高垫片。线上实测：合计条自己占着 20px 流内高度，滚到底时它的正常
        位置正好贴在最后一行下方（间隙 0px）；加垫片反而多出 20px 空白。
        ⇒ 整体不需要任何 JS 高度同步（`syncFootHeight` 因此已删）。
   ⚠️ 不再需要 `--foot-sl` / translateX 跟随：两行现在在同一张滚动画布上，横滚天然对齐
      （实测 scrollLeft=700 与最右，表头↔合计格列位误差均 0px）。v884 那个 1/z 缩放预补偿
      也随之作废 —— 它本来只是为了抵消 translateX 被 zoom 放大。 */
.col-total-bar{position:sticky;bottom:0;z-index:9;background:var(--bg4);border-top:1px solid var(--bd);
  width:max-content;min-width:100%;max-width:none}
/* 🔴 v923：合计条自己的「同色裙边」—— 盖住滚动条盒子顶部那条没被涂到的带子。
   表体是按**边框盒**裁剪的（所以那条带子里真的有行在画），而滚动条只在中间一段上色
   ⇒ 合计条往下延伸 4px 同色，任何一套滚动条绘制（胶囊 / 经典 / 叠加式）都盖得住。
   层级：合计条 z-index 9 > 表体（单元格 6）；滚动条 UI 永远在最上层 ⇒ 不会挡住滑块。
   边缘情况：滚到最底时合计条已在流末尾，这条裙边正好落在滚动条轨道上（同色，看不见）；
   浏览器用**叠加式滚动条**（无占位）时它被容器裁掉，也无副作用。 */
.col-total-bar::after{content:'';position:absolute;left:0;right:0;top:100%;height:4px;
  background:var(--bg4);pointer-events:none}
/* v582：横向裁剪下沉到内层 —— 合计栏自身必须 overflow:visible，否则口径说明浮层
   向上展开时会被它裁掉（浮层以合计栏为定位锚点，bottom:100%）。
   v917：内层**不再裁剪**（原来那道 overflow:hidden 是配 `--foot-sl` 位移用的），
   否则冻结列粘不住；横向裁剪改由滚动容器负责。 */
.col-total-vp{width:100%;min-width:0}
.col-total-vp>table{will-change:transform}
.caliber-q{display:flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;margin:0 auto;
  border:0;border-radius:var(--radius-circle);background:none;color:var(--t3);cursor:pointer;vertical-align:middle}
.caliber-q:hover{color:var(--p-ink);background:var(--bg2)}
.caliber-q[aria-expanded="true"]{color:var(--p-ink);background:var(--p-bg)}
.caliber-pop{position:absolute;z-index:30;left:0;right:0;bottom:100%;margin-bottom:var(--sp-h6);padding:var(--sp-h10) var(--sp-3);max-width:760px;
  background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius);
  box-shadow:0 8px 24px rgba(15,23,42,.14);font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--t3);
  max-height:40vh;overflow:auto;overscroll-behavior:contain}
.caliber-pop b{color:var(--t1)}
.caliber-pop-hd{font-weight:600;color:var(--t1);margin-bottom:var(--sp-1)}
/* v247：档案列空值（—）淡显，与数量格空格子同一套语言 */
.cell-dash{color:var(--t3);opacity:.55}
:deep(.col-total-bar .frozen){background:var(--bg4)}
/* v917：原「表尾冻结列反向位移」规则已删。
   它存在的前提是「表尾自己不滚动、靠 `--foot-sl` 整体位移跟随」，而冻结列需要抵消一份位移
   才不滑出左边界（2026-09-16 实测 scrollLeft=600 时冻结列下方是别的列）。
   现在合计条已在滚动容器内，`.frozen` 的 `position:sticky;left:…` 直接生效，反向位移会
   把冻结格再推走一份 ⇒ **绝不能再加回来**。 */
:deep(.miss-price){color:var(--danger-txt);font-weight:500}
/* v207：表尾/汇总条里「有几行没被算进合计(箱)」的补充说明。
   小字 + 警示色，挂在主数字**之后** —— 不抢主数字，但也不允许静默省略。
   （单元格级的「缺规格」直接复用上面的 .miss-price —— 同一个视觉语言：「数据缺」，不另立类。） */
.box-miss{margin-left:var(--sp-1);font-size:var(--fs-xs);font-weight:400;color:var(--war)}
.calc-th.amount{min-width:80px}
/* v870：计算列（合计/箱数/建议/加单/最终下单/金额/上期量/差异/同比/表尾）颜色本就继承 --t1，
   只把字重从 400 提到与商品名称一致的 500。
   v873（方案二「录入 vs 计算手感差」）：计算列整体提到 600；可录入格（.cell-input / .qty-cell /
   .fc-* 一族）仍 500 ⇒ 一眼分得清「要我填的」和「系统算出来的」，零新颜色、零新元素。
   ⚠️ .calc.final(600) / .calc.amount(600) / .col-total td(600) 本就 600；.calc.sum 同步 600；
      两列语义色仍靠深棕 / 深青文字自证，不因字重变化改色。 */
:deep(.calc){text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
:deep(.calc.sum){background:var(--sum-bg);color:var(--sum-txt);font-weight:600}
:deep(.calc.final){background:var(--p-bg);color:var(--p-ink);font-weight:600}
:deep(.calc.amount){font-weight:600}
/* v580：分隔线画在容器上（横贯全宽、不随 `--foot-sl` 位移），td 只补 1px 上内边距
   ⇒ 合计行内容盒仍是 20px + 1 = 21px，与数据行同高、与表头 22px 目视齐平。
   ⚠️ 必须带 `.cross-tbl tbody` 前缀：`.cross-tbl tbody td{padding:0 8px}` 是 (0,2,2)，
      只写 `.col-total td` 的 (0,2,1) 会输（v571 同款特异性坑）。 */
.col-total :deep( td){background:var(--bg4);font-weight:600}
.cross-tbl tbody .col-total :deep( td), .cross-tbl tbody .foot-row :deep( td){padding-top:1px}
:deep(.col-total .calc.sum){background:var(--sum-col-bg)}
:deep(.col-total .calc.final){background:var(--final-bg)}

/* ---- 表体工程化增强（T1-T8：虚拟滚动/选中/展开/行状态/行操作/空加载态/键盘a11y） ---- */
/* v628：上限 = 视口 72%（原值）+ 撤掉的冲刺卡占位 119px。
   顶部冲刺卡撤除后 `.grid-area` 整体上移 119px；若上限不补，表体底边与页脚会一起上移
   119px、页面底部空出一块（真机实测，用户说的「表体整体上移不好看」就是这个）。
   为什么是 119 而不是卡片视觉高度 133：卡片 = 115 + margin 14/4，但它的 margin-top 被父级
   间距吸收，实际只占 119（115 + 4）。
   ✅ 实测（1366×768 / 1600×913）：表体 553→672 / 657→776，**底边 1014 / 1078 分毫不动**，
      页脚位置与整页高度同样不变 ⇒ 表格只长高、不位移。
   ⚠️ 以后改顶部卡片高度（或恢复它）时这个数必须同步；现值 = 卡片高 115 + 4。
   ⚠️ 全屏态 `.grid-area.is-fs` 下 max-height:none，本值不参与，不用改。
   🔴 v633：本规则**已降级为「首帧兜底」** —— 真值由 JS 的 `viewMaxH` 以行内 max-height 覆盖。
      原因：`72vh + 119` 在数学上要求视口高 ≥ 1539px 才不溢出，
      而实测 850/954/1080 三档分别溢出 193/154/129 ⇒ 看表必须滚动才见得到合计栏与页脚；
      同时编辑态是按视口精确算的「恰好填满」⇒ 进出编辑态表体从 897 掉到 580，
      这才是用户说的「跳来跳去」。现在两态共用 `_availHeight()`，差值只剩编辑控制组那一行。
      留着这个值只是为了「JS 还没跑到」的那一帧表体不至于先塌成一条。 */
.cross-viewport{flex:1 1 auto;min-height:0;min-width:0;
  /* v633 首帧兜底：`72vh + 119` 与「视口内可用」取小 —— 后者用实测的「上方 278 + 下方 34 ≈ 300」
     做近似（窄屏工具栏折行会多 34，JS 会在下一帧按真实几何修正）。
     这样 JS 算出的真值与首帧值几乎相等，用户看不到"先撑高再塌"。 */
  max-height:min(calc(72vh + 119px), calc(100vh - 300px));overflow:auto;position:relative}
/* v454：交叉表横向滚动条加粗 + 显眼，方便鼠标点中拖动（特别是横向滚动） */
/* 🔴 v923：合计条与横向滚动条之间那条「3px 文字」的真凶 = `scrollbar-color` 的**绘制方式**
   （v922 只把轨道改成实色，治的是另一种表现：半透明轨道把底色透出来）。
   实证（用户两张截图 + 线上注入）：
     · 写了 `scrollbar-color` 之后，Chrome 走 fluent 绘制 —— 轨道与滑块都是
       **内缩 + 圆角** 的胶囊，滚动条盒子 17px 里真正被涂的只有中间 11~15px
       ⇒ 盒子**上沿**留出一条没被涂的带子（2~3px），下层表体就从那里透出来，
         恰好是合计条下沿，于是看起来"合计条没盖住商品名"。
       · 而滚动的内容被裁在**边框盒**（不是 17px 的内边距盒）⇒ 那条带子里确实有行在画。
   治法：把 `scrollbar-color` 交回 `auto`，改用 `::-webkit-scrollbar-*` 伪元素。
     伪元素的轨道是**满铺矩形**（不是胶囊），盒子被涂满 ⇒ 不存在"没涂到的带子"。
     ⚠️ 这两条是互斥的：**只要 `scrollbar-color` 有值，Chrome 就忽略全部 webkit 伪元素**
        （v922 实测过，`!important` 也没用）—— 所以 v454 想加的 `height:18px` 此前从未生效。
        设成 `auto` 之后它才真正生效（线上实测占位 17 → 18，滑块铺满 18px）。
   🔴 以后要调这条滚动条：**只能改下面这四条伪元素规则**，别再加 `scrollbar-color` 的颜色值。
   📏 尺寸取 15px 而不是 v454 写的 18px：v922 那种 fluent 绘制下，17px 的盒子里真正被涂的
      约 15px（上下各留 1px 不涂）—— 也就是说**「占位」一直按 17px 在啃表体高度**。
      这里 15px + 容器上下各 1px 边框 = 占位 17px，与改前**完全一致** ⇒ 一屏行数不变
      （实测 1600×1000 完全可见 35 行，与 v922 相同）。
      想加粗到 18px 会再吃掉 3px ⇒ 一屏少一行，那是另一次取舍，得先问老板，别顺手改。 */
.cross-viewport::-webkit-scrollbar,
.edit-grid-wrap::-webkit-scrollbar{height:15px;width:15px;background:var(--bg4)}
/* 滑块用「透明边框 + background-clip:content-box」做内缩胶囊 —— 视觉与系统胶囊一致，
   但轨道仍由上面那条满铺实色打底 ⇒ 既有留白好看，又不会在接缝处露出表体。 */
.cross-viewport::-webkit-scrollbar-thumb,
.edit-grid-wrap::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border:4px solid transparent;
  background-clip:content-box;border-radius:var(--radius-sm);min-height:44px}
.cross-viewport::-webkit-scrollbar-thumb:hover,
.edit-grid-wrap::-webkit-scrollbar-thumb:hover{background:var(--scroll-thumb-hover);background-clip:content-box}
.cross-viewport::-webkit-scrollbar-track,
.edit-grid-wrap::-webkit-scrollbar-track{background:var(--bg4)}
.cross-viewport::-webkit-scrollbar-corner,
.edit-grid-wrap::-webkit-scrollbar-corner{background:var(--bg4)}
/* 关键的一条：交回伪元素控制（`auto` = 不用 fluent 胶囊绘制）。
   Firefox 不认 webkit 伪元素，`auto` 下用它自己的默认滚动条 —— 可接受，
   这条页面本来就是 Chromium 在做（老板的电脑 + 生产环境实测）。 */
.cross-viewport,.edit-grid-wrap{scrollbar-color:auto}
/* 表体全屏按钮：尺寸/图标/颜色/圆角/悬停态与 AI 副驾 .cp-icon-btn 全屏按钮完全对齐 */
/* v628：冲刺看板的零布局宿主（见模板里那段注释）—— 它是页脚胶囊/悬停浮层的数据来源，
   组件照常挂载、computed 照常求值、summary 照常 emit，只是不参与布局。
   ⚠️ 只能 display:none。改成 visibility:hidden / opacity:0 都**仍占位**，等于白撤。
   ⚠️ display:none 不影响 Vue 的渲染与 computed 求值；只有"拿尺寸"的逻辑会量到 0
      （RebateSprint 的 paceFits 只影响它自己那份不显示的明细，浮层里是独立实例、自己量）。 */
.sprint-src{display:none}
.grid-area{position:relative;display:flex;flex-direction:column;gap:var(--sp-h10)}
.grid-area.is-fs{position:fixed;inset:0;z-index:var(--z-page-fs);background:var(--bg);padding:var(--sp-3);display:flex;flex-direction:column;gap:var(--sp-h10)}
/* 🔴 v578：全屏态**不再让表体强制撑满**（flex 1 1 ⇒ 0 1 auto）。
   原 `flex:1 1 auto` 把 `.cross-viewport` 拉到剩余全部高度，而商品行数不足时表格只占
   内容高度 ⇒ 空白全落在**表体容器内部**，视觉上就是「最后一行与合计之间大幅留白」
   （实测 30 行 / 900 高视口：viewport 776.6、表格 665.2 ⇒ 容器内空白 110.4px）。
   改成 `flex:0 1 auto`：
     · 行少 ⇒ 容器贴合内容，合计紧跟最后一行，余量留在合计**之后**（无参照物，不显眼）
     · 行多 ⇒ flex-shrink 照常压缩到可用高度并内部滚动，行数上限不受影响
   ⚠️ 别写成 `flex:0 0 auto` —— 那样行多时**不收缩**，会顶破全屏层、合计被挤到视口外。 */
.grid-area.is-fs .cross-viewport,
.grid-area.is-fs .edit-grid-wrap{flex:0 1 auto;min-height:0;max-height:none}
/* 表体控制条：筛选开关 + 行尾「缩放 + 全屏」整合为一行，置于表体上方（flex 流），与表格主体保持间距、互不遮挡（非全屏/全屏均成立） */
.grid-ctl-row{display:flex;align-items:center;flex-wrap:nowrap;gap:var(--sp-h6);min-height:30px;padding:1px 0}
/* v2026-1113：筛选开关 + 徽标 + 弹层按钮包进 .tb-filters（内部可折行），.grid-tail（缩放 + 全屏）
   钉在第一行右侧，不再因徽标出现/消失被挤到第二行。 */
.grid-ctl-row>.tb-filters{display:flex;align-items:center;flex-wrap:wrap;gap:var(--sp-h6);flex:1 1 auto;min-width:0}
/* ===== v913：把「复制报单」并上第一行（1600 宽）=====
   问题（实测 1600）：第一行 8 个控件宽合计 871 + 7 个 gap 56 = 927，最右到 1212；
   `.tb-filters` 右边界 1268 ⇒ 只剩 56px，而「复制报单」需要 8(gap) + 102 = 110px，**差 54px**。
   措施（三处纯收紧，不动控件数量、不改结构）：
     ① 行/组间距 8 → 6（7 个 gap 省 14px）；
     ② 本行控件横向内边距 12 → 10（4 个勾选框 + 4 个按钮 + 取整 2 档，省约 40px）；
     ③ 文案「仅内部员工报单」→「仅员工报单」（见模板，省 26px）。
   合计省约 80px ⇒ 需求 927+110=1037，可用 983，改后约 957，**富余 26px**。
   🔴 1440 及以下**仍然两行，且不可能一行**：9 个控件合计约 1146px、可用仅 823px（差 323px），
      这不是间距能救的量级。谁想"再收一档"就别在这几个像素上抠了，得动控件数量。
   🔴 用后代选择器命中「本行内」的控件，不碰全局 `.btn-sm` / `.tb-toggle`（其它工具栏、弹层面板
      里的按钮一个像素都不变）。全屏态仍由下面 `.grid-area.is-fs` 那条 9px 覆盖，优先级 4>3。 */
.grid-ctl-row>.tb-filters .btn-sm{padding-left:var(--sp-h10);padding-right:var(--sp-h10)}
.grid-ctl-row>.tb-filters .tb-toggle{padding-left:var(--sp-h10);padding-right:var(--sp-h10)}
/* v631：行尾视图组。
   成因：全屏按钮原先是 `position:absolute;top:8px;right:8px` 的**浮空元素**，靠本行 padding-right
   留洞避让 —— 那种写法有两个隐性代价：① 洞的宽度是猜的（留 46px 时按钮左缘在视口−40px，靠人工对数字）；
   ② 它与「内容」之间没有结构关系，缩放条想挨着它就只能再补一条绝对定位 + 再挖一个洞。
   用户要求「缩放放到全屏前面」⇒ 把两者收进同一个常显容器、由 flex 的 gap 决定间距：
   结构关系成立后，"挨着"这件事不再依赖像素计算。
   🔴 `margin-left:auto` 必须挂在本容器上，不能挂带 v-if 的组件（v604：v-if 为假时推手一起没了，整组左移）。
   🔴 本组 `flex:0 0 auto`：宁可让它折到下一行，也不许它被压缩 —— 滑杆被压窄会先失去精度感。 */
.grid-tail{display:flex;align-items:center;gap:var(--sp-h6);margin-left:auto;flex:0 0 auto}
.grid-fs-btn{
  width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;
  border:none;background:none;border-radius:var(--radius-sm);color:var(--t2);cursor:pointer;
}
.grid-fs-btn:hover:not(:disabled){background:var(--bg2);color:var(--t1)}
.grid-fs-btn:disabled{opacity:.35;cursor:default}
/* ===== v209：全屏态把「改单 / 编辑组」搬进表格工具行（方案 A：全屏专属）=====
   背景：全屏层 .grid-area.is-fs 是 position:fixed;inset:0;z-index:var(--z-page-fs)，把主工具栏整条盖住
   ⇒ 全屏下页头那个「改单」点不到（真机 elementFromPoint 命中到无 class 的元素）。用户在**全屏看表**
   时想改单被迫先退出全屏。解法 = 在**全屏层内部**补同源入口（见模板 fsRowHosting）。
   ⚠️ 下面各条**只在全屏生效**，非全屏表格工具行一个像素都不动（方案 A 的取舍：非全屏页头那份在手边，
      且实测非全屏 1440 塞入编辑组差 273px、必然折行）。 */
/* ① v631：行尾**不再需要留洞**。原先是给 position:absolute 的全屏按钮让位（padding-right 34→46px）；
      现在全屏按钮已入流、住在 `.grid-tail` 里（26px + gap 6），这块洞还给了内容。
      🔴 别再往这里加 padding-right —— 那会变成「留了洞但没人站」的空白，行尾看起来被咬掉一块。
   🔴 v631 补 `flex:0 0 auto`（这次的真 bug，不是外观微调）：本行是 `.grid-area`（column flex）
      的子项，默认 `flex:0 1 auto` ⇒ **可以被压缩到 min-height:30**。一旦内容折行（全屏 1366/1280
      确实放不下：行内 1340px 内容 + gap ≈ 1400 vs 可用 1256~1342），第二行会被压出容器外、
      直接落到表头下面被表格盖住 —— 实测全屏 1366 的「缩放 + 全屏」组 top=51、表头 top=53，
      截图里整组**完全看不见**（零报错，只是没了）。原来浮空按钮不占流宽，所以这个坑一直没被踩到。
      写法必须是 `0 0 auto`：宁可让表格少 30px 也要让控件可见（控件没了就没法操作）。 */
.grid-area.is-fs .grid-ctl-row{flex:0 0 auto;gap:var(--sp-h6)}
/* ③ v602：`badge-slim`（全屏收成图标形态）**已整体废弃** —— 三个徽标在 v602 去掉了图标，
   没有图标可收，再 slim 就是空框。现在三个徽标全屏也显示完整文案（与 v570 的取向一致），
   行宽不足由 .grid-ctl-row 的 flex-wrap 自然折行，不裁切，故这里不再需要任何徽标专属规则。 */
/* v129 修复：全屏时把主工具栏弹层容器降回普通层级。
   .tb-pop 常态 z-index:var(--z-page-trigger) 1101（v678 前是 --z-page-bar 1120；要高于
   .pop-overlay 1100 才能“弹层开着直接点别的触发按钮”，1101 已满足，见下方 .tb-pop 规则），
   但全屏层 .grid-area.is-fs 只有 1000 → 仍在工具栏的「导出」「工具箱」触发器会盖在全屏层上，
   脱离工具栏悬浮在表体中间、遮挡表头与数据行。全屏时置为 auto（< 1000）即可随工具栏一起被覆盖。
   不动 .tb-pop 常态值，退出全屏后普通模式的互斥点击行为完全不变。
   v167 校准：品牌筛选（2026-09-12 下移）与复制报单（v167 下移）现已挂在 .grid-ctl-row 上，
   属全屏层**内部**元素，不再"脱离工具栏悬浮"；本条规则对它们只剩把容器降为 auto 的中性效果。
   v168 补充：复制报单只挂**只读态**那条 .grid-ctl-row（编辑态已撤），但无论哪条都在全屏层内部，
   故上面这条结论不变。 */
.page.grid-fs-on .tb-pop{z-index:auto}
/* ④ 编辑组在全屏再收一档：按钮横向内边距 12→9、组内间距 8→6。仅外观微调，不删任何按钮。 */
.grid-area.is-fs .grid-ctl-row>.tb-edit-group{gap:var(--sp-h6)}
.grid-area.is-fs .grid-ctl-row>.tb-edit-group>.btn{padding-left:9px;padding-right:9px}
/* v135 修复（**v673 已迁走**）：AI 副驾抽屉（.copilot z-index:950）打开时，主工具栏 .tb-pop 的常态
   z-index（v704 起是 --z-page-trigger 1101，此前 --z-page-bar 1120）仍高于抽屉，会浮在抽屉之上——
   触发按钮（工具栏内「导出 / 期次 / 高级工具」，表体工具行内「品牌 / 复制报单」）脱离页面悬浮在副驾抽屉上。
   🔴 v673：这段逻辑整体**迁到 `styles/app-layers.css`（`body.copilot-on …`）**，原因有二：
     ① `.tb-pop-panel` 是 `Teleport to="body"` ⇒ `.page.copilot-on .tb-pop-panel` **永不匹配**，
        三块弹层（品牌/到货周期/复制报单）恒在页面层盖在抽屉上（v135 当年只治住了按钮容器）；
     ② 列菜单 `.col-menu`(1101) / 遮罩(1100) 从来不在名单里，同样盖住抽屉。
   ⇒ 不要在页面里再写一份（第二个真相源），全站唯一位置是 app-layers.css。 */
/* 主工具栏整合：搜索框 / 表格设置&高级工具 弹层 / 活动筛选行 */
/* 2026-09-12 修复「点击后浮出淡淡品牌色光圈」：
   本控件是「胶囊 + 内层无边框 input」的复合结构，内层 .fld 的 border 被置 none，
   但全局 .fld:focus 的 box-shadow:0 0 0 3px var(--p-bg) 照旧生效 ——
   光晕不贴合胶囊边界，变成凭空浮在胶囊内部的一圈淡青方框（且 input 高 32px 溢出
   容器 30px 内容区，光晕上下还会顶出胶囊）。修法：焦点反馈上移到胶囊整体，
   对齐 CopilotDrawer 的 .cp-composer:focus-within 范式。 */
.tb-search{display:inline-flex;align-items:center;gap:var(--sp-h6);padding:0 var(--sp-h10);height:32px;background:var(--bg3);border:1px solid var(--bd);border-radius:var(--radius-sm);color:var(--t2);flex:0 0 auto;transition:border-color var(--dur-slow),box-shadow var(--dur-slow)}
.tb-search:focus-within{border-color:var(--p-dark);box-shadow:0 0 0 3px var(--p-bg)}
.tb-search .fld{border:none;background:transparent;outline:none;font-size:var(--fs-base);color:var(--t1);width:150px;height:100%}
.tb-search .fld:focus{box-shadow:none}
.tb-search .fld::placeholder{color:var(--t3)}
/* 🔴 v705（两线同源修复：A 线 v678 / B 线 v704，合并后只此一份）：触发按钮 1120 → 1101
   （`--z-page-trigger`），面板 1101 → 1116（`--z-page-pop`）。
   原因（真机取证）：面板从「导出」向下展开时罩住表体工具行的「品牌/到货周期/复制报单」，
   而那三个按钮当时是 1120 > 面板 1101 ⇒ 浮在面板上并劫走点击（点面板中部会打开到货周期筛选），
   界面上看起来只是"多了一条带边框的遮挡带"。
   1120 那档原意只是「高于 .pop-overlay(1100) ⇒ 弹层开着仍可直接点别的触发按钮做互斥切换」，
   1101 就满足，多出来的 19 档纯属误伤。面板则必须**压过**触发按钮，否则遮挡永不可修。
   层级全序：遮罩 1100 < 触发按钮 1101 < 面板 1116 < 天气浮层 1121 < 外壳浮层 1122 < 模态 1125。
   🔴 这条修过一次却复发了（源码线被整体回退）⇒ 已配静态护栏
   `tests/zorder-trigger-below-panel.guard.mjs`，改这两个值前先跑它。 */
.tb-pop{position:relative;display:inline-flex;z-index:var(--z-page-trigger)}/* > .pop-overlay(1100)：弹层开着时仍可直接点触发按钮做互斥切换；< 面板本体 */
.tb-pop-panel{position:fixed;z-index:var(--z-page-pop);background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-md);box-shadow:var(--shadow-lg);padding:var(--sp-3);display:flex;flex-direction:column;gap:var(--sp-h10);min-width:220px;max-height:calc(100vh - 16px);overflow-y:auto}/* max-height/overflow：兜底，矮视口下宁可内部滚动，也不许溢出视口到点不到 */
.zp-sep{height:1px;background:var(--bd);margin:var(--sp-h2) 0}
/* v803：导舟谱模板前的「当前期次」确认条。名称自带报单/到货日，但底层按
   order_start~order_end 窗口取数 ⇒ 窗口与到货日必须显式摆出来给文员核对。
   用 --p-bg / --p-ink 走品牌令牌，浅深两套自动适配（v801/v802 口径）。 */
.zp-cur{background:var(--p-bg);border:1px solid var(--p-border);border-radius:var(--radius-sm);padding:var(--sp-h6) var(--sp-h10);display:flex;flex-direction:column;gap:var(--sp-1)}
.zp-cur-lb{font-size:var(--fs-xs);color:var(--t3);letter-spacing:.02em}
.zp-cur-name{font-size:var(--fs-md);font-weight:600;color:var(--p-ink);overflow-wrap:anywhere;line-height:var(--lh-tight)}
.zp-cur-meta{font-size:var(--fs-sm);color:var(--t2);font-variant-numeric:tabular-nums}
.zp-cur-legacy{font-size:var(--fs-xs);color:var(--t3)}
.zp-cur-none{color:var(--war);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.zp-hd{font-size:var(--fs-sm);font-weight:600;color:var(--t3);margin-top:var(--sp-h2)}
.zp-hd-sub{font-weight:400;color:var(--t3);margin-left:5px}
.pop-overlay{position:fixed;inset:0;z-index:var(--z-page-overlay)}
.tb-pop-sep{height:1px;background:var(--bd);margin:var(--sp-h2) 0}
.filter-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--sp-2)}
.cross-tbl :deep( thead th){position:sticky;top:0;z-index:7}
:deep(.cross-tbl thead th.frozen){z-index:8}
.cross-tbl :deep( td){position:relative}
/* v738：这两个状态的底色是**半透明**的（选中 10% 青 / 错误浅红），冻结列不能直接抄同一句 ——
   冻结格刷在 tr 的底色**之上**，同色刷两遍会叠成两倍浓度（选中行会看起来比旁边深一档）。
   ⇒ 用 `color-mix` 把"半透明色压在本表底色上"算成**实色**下发给 `--row-bg`；
   冻结格与 tr 各刷一次，但两者都是同一个实色 ⇒ 深浅一致、不叠色。
   ⚠️ tr 自己的 background 也改成读 `--row-bg`（不再另写 `rgba(15,118,110,.10)`）——
      两个值写两遍就会漂，这里要的就是**一个值两处用**。
      同时这也是唯一能过 `check-tokens` 的写法：裸 hex 会被护栏当场拦下（已实测）。
   （`--danger-bg` 本身不透明，直接下发即可。） */
/* 🔴 v939：选择器**必须带 tbody** —— 原写法 `.cross-tbl tr.data-row.selected` 是 (0,3,1)，
   压不住斑马行 `.cross-tbl tbody tr.data-row.zebra` 的 (0,3,2) ⇒ 深色（斑马）行选中后一移开鼠标，
   --row-bg 就被斑马规则抢回 --bg2，整行选中色消失（用户 2026-11-16 实测）。
   补 tbody 后两者同为 (0,3,2)，本条写在后面 ⇒ 稳赢；浅色行本来就正常，这次一并统一。 */
:deep(.cross-tbl tbody tr.data-row.selected){--row-bg:var(--row-selected);background:var(--row-bg);--t2:var(--t1)}
/* ── v935：**选中行**悬停时保住选中色，不让它被普通的悬停灰吃掉 ─────────────────────────
   特异性账（这是本条唯一存在的理由）：`.data-row.selected` = 3 类 1 元素，
   而悬停规则 `.data-row:hover` = 3 类 2 元素 ⇒ **悬停本来就压过选中**。
   旧悬停色是 #fafafa 那种"几乎等于白"的色，压上去也看不出来，所以这个洞一直没人踩到；
   v935 悬停色变明显之后，选中的行只要鼠标扫过就变成一片中性灰 —— 看起来像"选中被取消了"。
   ⇒ 悬停时把选中色**加深一档**（10% → 14%）而不是抹掉：既是"我还选中着"的确认，也仍然看得出悬停。
   🔴 仍走 `--row-bg` 实色下发（不写半透明）：`.frozen` / `.seq-cell` 靠它挡横滚内容，见上面 v883。 */
:deep(.cross-tbl tbody tr.data-row.selected:hover){--row-bg:var(--row-selected-hover);background:var(--row-bg);--t2:var(--t1)}

/* ── v938：选中行**静止时**也要整行同色（用户：「选中一行后，把鼠标移到别处，填色就消失了」） ──
   🔴 病根与 v936 悬停那次一模一样，只是发生在"移开鼠标"：选中色只涂在 `<tr>` 上，
      而每个 `<td>` 各有自己的底 —— 列斑马纹（background-image 8% --t3）、合计列米黄实底、
      最终下单列 10% 青绿、未上色的透明格 —— 四层一起把 tr 的淡青切碎。
      悬停时有 v936 的整格涂色兜着，所以"看着有"；移开后整格规则失效，淡青被切散 ⇒ 像没选中。
   ⇒ 给 `.selected` 也补一条同样的整格涂色：读 `--row-bg`（= --row-selected 两层实色）+ 清 background-image。
      排除清单与 v936 完全一致；`--t2` 提亮仍只改变量，不动任何状态色。
      与 v936 悬停规则都写 `var(--row-bg)`，谁后写结果都一样，不靠特异性硬拼。 */
:is(.cross-viewport,.edit-grid-wrap) :deep(.cross-tbl tbody tr.selected > td:not(.selected):not(.cell-active):not(.range-sel):not(.invalid):not(.paste-land):not(.sel-col):not(.row-bad):not(.warn-low):not(.warn-short)){
  background:var(--row-bg,var(--row-selected));background-image:none;--t2:var(--t1)
}
/* v883：选中态浅青改走 background-image 叠层，不再用 `background` 简写把底色洗成透明。
   原因：`.frozen` / `.seq-cell` 是 sticky 遮挡面，靠 `var(--row-bg)` 的不透明底挡住横滚内容；
   `background` 简写会把这层底一并复位成透明 ⇒ 选中一格冻结列时，横滚内容会透出来。
   叠层覆在原来的不透明底之上，视觉浓度与改前一致（同样是 10% 主色压在行底色上），
   且与 v871 列纹、v873 定位指示共用同一条「背景图像轴」，不互相清洗。 */
:deep(.cross-tbl td.cell-active){outline:2px solid var(--p);outline-offset:-2px;background-image:linear-gradient(var(--p-bg),var(--p-bg));z-index:4}
.cross-tbl :deep( td:focus){outline:2px solid var(--p);outline-offset:-2px}
:deep(.cross-tbl tr.data-row.row-loading){opacity:.6}
.cross-tbl tr.data-row.row-loading .pname::after{content:' 加载中…';font-size:var(--fs-xs)}
:deep(.cross-tbl tr.data-row.row-error){background:var(--danger-bg);--row-bg:var(--danger-bg)}
.cross-tbl tr.data-row.row-error .pname{color:var(--danger-txt)}
:deep(.cross-tbl tr.data-row.row-disabled){opacity:.45;filter:grayscale(.6)}
/* v572：展开箭头**不再单独占一行**。
   原为 display:inline-block 的 span，而紧跟的 .pname 是块级 div ⇒ 块级强制换行，
   箭头自占一整行，把只读行高从 ~37px 顶到 ~55px（这是「只读比编辑还高」的第二层原因）。
   改为 float:left：箭头与品名同行（.pname 是 overflow:hidden 的 BFC，会自动绕开浮动，
   省略号仍正常工作）；副行（.ai-hint）在浮动下方本就与 16px 无重叠，故补左内边距保持两行左对齐。
   v878：原与 .ai-hint 并列的选择器 `.pspec` 已随规格副行一起删除。 */
.exp-chev{float:left;cursor:pointer;color:var(--p-ink);width:14px;line-height:var(--lh-none);user-select:none;margin:1px var(--sp-h2) 0 0}
.cross-tbl td.fc-name>.ai-hint{padding-left:var(--sp-4)}
.row-ops{position:absolute;top:1px;right:4px;display:none;gap:var(--sp-h2);z-index:5}
.cross-tbl tr.data-row:hover .row-ops{display:flex}
.row-ops .rop{border:none;background:var(--bg3);border-radius:var(--radius-sm);cursor:pointer;font-size:var(--fs-sm);line-height:var(--lh-normal);padding:0 var(--sp-1);box-shadow:0 1px 3px rgba(0,0,0,.15)}
.row-ops .rop:hover{background:var(--p-bg);color:var(--p-ink)}
.row-ops .rop.danger:hover{background:var(--dan-bg,rgba(239,68,68,.12));color:var(--dan)}
.det-row{background:var(--bg2)}
.det-grid{display:grid;grid-template-columns:64px 1fr;gap:3px var(--sp-3);padding:var(--sp-2) var(--sp-h10);font-size:var(--fs-sm)}
.det-row2{display:contents}
.det-row2>span{color:var(--t3)}
.det-row2>b{font-weight:500}
.det-row2 b.ok{color:var(--suc)}
:deep(.det-row2 b.warn){color:var(--dan)}
.det-i{font-style:normal;color:var(--t3);font-size:var(--fs-xs)}
.det-units{display:flex;flex-wrap:wrap;gap:var(--sp-1) var(--sp-h10)}
.det-unit{background:var(--bg);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:1px var(--sp-h6)}
.det-units-row{grid-column:1 / -1}
.vs-spacer :deep( td){border:none;padding:0;height:0;line-height:0;background:transparent;font-size:0}
.qty-num{display:inline-block;min-width:18px}
.tbl-state{padding:40px var(--sp-4);text-align:center}
/* v267→v651：无汇总权限时的中性空态头部 —— 用琥珀（--warn-amber）而**不是**红（--dan）：
   这不是错误。用红会让人以为系统坏了。明/暗两套主题下 --warn-amber / --warn-amber-bg
   都由 variables.css 成对给出，不写死 rgba。（v651 删去 .denied-body 的角色说明文案，只留中性头部。） */
.tbl-state.denied-state{padding:48px var(--sp-6)}
.denied-state .denied-hd{display:inline-flex;align-items:center;gap:var(--sp-h6);
  padding:var(--sp-1) var(--sp-3);border-radius:var(--radius-sm);background:var(--warn-amber-bg);color:var(--warn-amber);
  font-weight:600;font-size:var(--fs-md);line-height:var(--lh-loose)}
.tbl-skeleton .sk-row{display:flex;gap:var(--sp-h10);padding:7px var(--sp-1);border-bottom:1px solid var(--border-subtle)}
.tbl-skeleton .sk-bar{flex:1;height:14px;border-radius:var(--radius-sm);background:linear-gradient(90deg,var(--bg2) 25%,var(--bg3) 37%,var(--bg2) 63%);background-size:400% 100%;animation:sk 1.2s ease-in-out infinite}
@keyframes sk{0%{background-position:100% 50%}100%{background-position:0 50%}}
/* v251：原写死 max-width:200px —— 列宽由 colgroup（拖宽/拖窄）决定，而这条硬上限把
   商品名永远卡在 200px 内，用户拖再宽也显示不全（只能出省略号）。
   现改为 max-width:100% ⇒ 跟着列宽走；表仍是 table-layout:fixed，内容不会反推列宽。 */
/* 🔴 v571：只读态行高偏高的**唯一主因**就在这三行 —— 商品名列是「品名 / 规格·单位·人数」两行堆叠，
   而 line-height 一直**继承 body 的 1.6**（12px→19.2、11px→17.6），再加 td 上下各 7px：
   单行实测约 52px，比**编辑态**（1 行输入框 26px ⇒ 约 40px）还高 12px —— 只读反而更费屏，违反直觉。
   收紧到 1.25 / 1.2 并去掉 1px 外边距后：紧凑档约 36px、舒适档约 42px，且与编辑态基本齐平。
   ⚠️ 别再退回 1.6：这是**行内文本**不是正文段落，1.6 是给长文阅读留的，网格里只会把行撑高。
   v878：规格·单位副行已整体取消 ⇒ 上段描述的是历史状态；现在品名恒定一行，只有建议行可能再叠一行。 */
.pname{font-weight:500;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:var(--fc-cell,20px)}
.ai-hint{color:var(--p-ink);font-size:var(--fs-xs);margin-top:1px;font-weight:500;line-height:var(--lh-title)}
.tip-wrap{position:relative;cursor:help;border-bottom:1px dashed var(--bd)}
/* ── v901：加减单格的悬停说明 = **Teleport 到 body 的 fixed 浮层** ────────────────
   原来它是 `position:absolute;bottom:calc(100% + 6px)` 的 `.tip`，长在 td 里，两个毛病：
     · **被裁**：它**向上开** ⇒ 靠近表头那几行直接顶出滚动容器，被
       `.cross-viewport{overflow:auto}` 裁掉（外层 `.cross-card` 还有一道 `overflow:hidden`）；
       滚到中间反而正常 ⇒ 用户看到的是"时好时坏"。
     · **被压**：`thead th` 是 `position:sticky` 且自带 z-index ⇒ 自成层叠上下文，
       与表头重叠时弹窗钻到表头底下。
   ⚠️ 这两条都不是 z-index 能解决的：裁剪是 overflow 造的，z-index 管不到它。
   ⇒ 与右键菜单 / 工具条弹层 / 拖拽幽灵同一路子：挪到 body 上 + `position:fixed`，
     定位（含"上方不够就翻到下方"、左右夹进视口）由 JS 的 `placePtTip()` 算。
   观感与旧 `.tip` 完全一致（同底色/描边/圆角/阴影），只是不再受容器约束。
   ⚠️ `pointer-events:none` 是**必须**的：否则鼠标移到浮层上会触发 td 的 mouseleave ⇒ 闪。
   🔴 v902：层级取 `--z-page-tip`(1117)，**不是** `--z-popover`(1010) —— 工具条触发按钮
     `.tb-pop`（品牌 / 到货周期 / 复制报单 / 导出）是 `--z-page-trigger`(1101)，1010 会被它们
     整片压住（用户复报「品牌/到货周期按钮渲染在弹窗之上」）。为什么能放到工具弹层 1116 之上：
     本浮层不吃指针，不会劫持点击（v705 的教训针对的是"可点元素互相遮挡"）。详见 variables.css。 */
.tip-portal{position:fixed;z-index:var(--z-page-tip);pointer-events:none;
  max-width:430px;min-width:240px;white-space:normal;text-align:left;
  background:var(--bg);color:var(--t1);font-size:var(--fs-xs);
  line-height:var(--lh-normal);padding:7px var(--sp-h10);
  border:1px solid var(--bd);border-radius:var(--radius-sm);box-shadow:var(--shadow-md)}
.tip-portal i{display:block;font-style:normal}
.tip-portal i+i{margin-top:var(--sp-h2)}
.tip-portal b{color:var(--p-ink)}
/* ── v277（需求 4 / 需求 6）：「加单(箱)」列的角标 + 多行悬浮算路 ──
   · 角标（`pt-xm-b`）是**纯提示、不可点**：编辑格里它压在 input 的右上角，
     若可点会把「点进这一格输数字」挡住（那是这一列最常用的动作）⇒ 只给视觉，
     悬停的触发面交给**整格**（`.pt-xmtd:hover`），符合「鼠标悬停时展示计算逻辑」。
   · `.tip` 本体是 `white-space:nowrap`（单行 ¥金额 用的）—— 这里要多行算路，必须覆盖。 */
:deep(.pt-xm-b){font-size:var(--fs-xs);font-weight:600;line-height:var(--lh-none);letter-spacing:-.2px}
:deep(.pt-xm .pt-xm-b){vertical-align:super;margin-left:var(--sp-h2)}
:deep(.pt-xm.has-gap .pt-xm-b){color:var(--warn-amber)}
/* v899：查看态「已分摊」的绿勾（编辑态那种情况由「已分」按钮说，角标留空）。
   绿用 --ok-green（语义绿），与按钮同色 ⇒ 同一个事实在两种模式下同一个颜色。 */
:deep(.pt-xm.has-done .pt-xm-b){color:var(--ok-green)}
.pt-xm.has-gap{border-bottom-color:var(--warn-amber)}
.pt-xm.has-done{border-bottom-color:var(--p-dark)}
:deep(.pt-xmtd){position:relative}
/* v898（用户 2026-11-15：「『减4组』这个文案还有些错位」）——
   真机取证 `.workbuddy/tools/v898-badge-geometry-probe.mjs`（斜杠 112px 格）：
     · 有「分摊」按钮时角标 `left:2px; top:0` ⇒ 宽 49.2px 紧贴数字起点，且**贴上沿**、
       数字**垂直居中** ⇒ 一格里两行字的错觉，读成「减4组 -4组」；
     · 没有按钮时右锚 `right:1px` ⇒ 直接盖在右对齐的数字上（-6 的「6」被压住）。
   ⇒ 一律**贴左 + 与数字同基线**（数字右对齐，padding-right 32 是留给按钮的），
     不再按「有无按钮」分两套锚点 —— 那套分法正是错位来源。
     文案同步精简（`减4` / `⚠差3` / `缺4` / `悬空`，均 ≤32px），不会再溢出到下一列。 */
:deep(.pt-xm-abs){position:absolute;top:50%;left:3px;right:auto;transform:translateY(-50%);z-index:3;pointer-events:none;white-space:nowrap}
/* v901：`.pt-tip` / `.pt-tip-abs` 两条样式随"浮层搬到 body"一起删掉 ——
   悬停说明现在只有一个实现 `.tip-portal`（上面那段），不再有"格内 absolute" 那一路。
   ⚠️ 别再往这里加 `.tip` 的 hover 规则：那等于把浮层重新关回表格里，裁剪就回来了。 */
/* ── v318（一键分摊 + 分不满点名）────────────────────────────────────────────
   · 「分摊」入口刻意**不复用角标**：角标压在 input 的右上角且 `pointer-events:none`
     （见上一段注释：它不能挡住"点进这一格输数字"这个最常用动作）。
   · 第四态角标 `has-short`（**分不满** = 经理填的 > 实际分出去的）用危险色：
     它是**要人去处理的告警**，不是"已完成"那种回执，两者必须一眼能分开。

   🔴 v886（2026-11-14 用户报障：「分摊」按钮遮挡了加单数量）——
     原实现 `bottom:0;right:1px` + `padding:1px 3px`，真机实测 **29.6×15px**，占 78px 格子的 38%；
     而数字右对齐 ⇒「0」的右边界 2848 落在按钮 [2823.4, 2853] 之内，**整格只看得到「分摊」两字**。
   ⇒ 改为**格内两段式**：右侧固定 26px 操作带（按钮），左侧全部留给数字。
      · 按钮 26×16、垂直居中、贴右 2px ⇒ 占位区间 [右-28, 右-2]；
      · 输入框右侧留 32px ⇒ 数字右边界恒在「右-32」，与按钮保留 **4px 间隙**；
      · 列默认宽 78 → 92（COL_DEFAULTS.extra）⇒ 数字可用区 54px，6~7 位（含负号）。
   ⚠️ 这三个数是配套的：改 width / right 必须同步下面 `.pt-xmtd .cell-input.cell-qty` 的
      padding-right，护栏 V30 会算这笔账（padding-right ≥ width + right + 4）。
   ⚠️ 不要改回 `padding` 简写：按钮内边距必须为 0，宽度才能稳定 26px。 */
:deep(.pt-alloc-btn){position:absolute;top:50%;right:2px;transform:translateY(-50%);z-index:4;
  width:26px;height:16px;padding:0;box-sizing:border-box;
  display:flex;align-items:center;justify-content:center;
  font-size:var(--fs-xs);line-height:var(--lh-none);letter-spacing:-.2px;
  border:1px solid var(--bd);border-radius:var(--radius-2xs);background:var(--bg);color:var(--t3);cursor:pointer}
:deep(.pt-alloc-btn:hover){border-color:var(--p-dark);color:var(--p-ink);background:var(--p-bg)}
/* ── v899（用户 2026-11-15 拍板）：按钮 = 状态 ────────────────────────────────
   · 未分摊 ⇒ 「分摊」**琥珀**（待办）。为什么不用红：这一列的红字已经铺满
     「负数=减单」（期次47 实测 29 个有值格全是负数），红按钮混在红数字里反而跳不出来；
     橙是这一格唯一的橙，待办一眼可见。红色继续专属「填错 / 算不通 / 负量」。
   · 已分摊 ⇒ 「已分」**绿**（--ok-green，语义绿不是品牌青绿 —— 品牌色已经在
     悬停、选中上用得很多，再用它说"完成"会读成"可点"）。
   · 语义色成对用（字色 + 浅底 + 同色边框），深色主题在 variables.css 里有各自覆盖值，
     这里**不要写死 hex**。 */
:deep(.pt-alloc-btn.pt-alloc-todo),
:deep(.pt-alloc-btn.pt-alloc-todo:hover){border-color:var(--warn-amber);color:var(--warn-amber);background:var(--warn-amber-bg);font-weight:600}
:deep(.pt-alloc-btn.pt-alloc-done),
:deep(.pt-alloc-btn.pt-alloc-done:hover){border-color:var(--ok-green);color:var(--ok-green);background:var(--ok-green-bg);font-weight:600}
/* 悬停反馈：只加一圈同色外环（box-shadow 不占布局，不会挤到数字；间隙有 4px） */
:deep(.pt-alloc-btn.pt-alloc-todo:hover){box-shadow:0 0 0 2px var(--warn-amber-bg)}
:deep(.pt-alloc-btn.pt-alloc-done:hover){box-shadow:0 0 0 2px var(--ok-green-bg)}
/* v886：数字让位（见上）。只加 padding、不动 width —— width 是 `calc(100% + pad*2)` 出血铺满整格，
   改它会把输入框右边缘从 td 边界缩回来，与其它列的出血口径不一致。 */
.cross-tbl :deep(.pt-xmtd .cell-input.cell-qty){padding-right:var(--sp-7)}
/* v898：原来这里按「有没有分摊按钮」把角标推到左上角（`right:auto;left:2px`）——
   正是错位来源，已并入上面 `.pt-xm-abs` 的一条规则（一律贴左 + 同基线）。
   别按按钮在不在再分两套锚点。 */
.pt-xm-b.has-short{color:var(--danger-txt)}
:deep(.pt-xm.has-short .pt-xm-b){color:var(--danger-txt)}
.pt-xm.has-short{border-bottom-color:var(--danger-txt)}
/* ── v336：加单格「到底加没加上」的视觉通道（悬空 / 分不满）───────────────────
   🔴 用**琥珀 `--warn-amber`** 而不是红 —— 理由见 Forecast.vue 里 `ptExtraAlert()` 上方
      那段说明：红色在本表已被「减单(负数)」「硬错」「算不通」三处占用且语义固定，
      而「没人可分」**不是这一格填错了**（加单量本身合法，缺的是别处的数据）。
      ⚠️ 用 `--warn-amber`（不是 `--war`）：前者是**为文字可读性**按主题分别调过的
      （浅色 #854F0B / 深色 #e2b274），后者是固定亮橙，在浅色白底上对比不足。
   左侧竖条用 `box-shadow: inset`（不占布局、不受 td 裁剪）；`void` 实线、`short` 虚线。 */
.pt-xmtd.xm-void{box-shadow:inset 2px 0 0 var(--warn-amber)}
.pt-xmtd.xm-short{background-image:repeating-linear-gradient(to bottom,var(--warn-amber) 0 4px,transparent 4px 8px);background-repeat:no-repeat;background-position:left top;background-size:2px 100%}
.cross-tbl :deep(.cell-input.cell-qty.xm-alert){color:var(--warn-amber);font-weight:600}
/* 负数（减单）的红**优先**于"悬空"的琥珀 —— 数值符号是最基础的一层语义。
   两个信号同时在时：**颜色给符号、左侧竖条仍给悬空**（两者都不丢）。 */
.cross-tbl :deep(.cell-input.cell-qty.xm-alert.cell-minus){color:var(--danger-txt)}
.pt-xm-b.has-void, :deep(.pt-xm.has-void .pt-xm-b){color:var(--warn-amber)}
/* ── v318：一键分摊弹窗（预演台） ── */
/* v277（需求 5/6）：加单填负数 = 减单，必须一眼能认出来（否则会被当成手误删掉）。
   与「单价」列手工录入的红字口径一致：变色 + 加粗，不改数字本身。
   🔴 v904（用户 2026-11-15：「加减单定稿后会给有加减单数据那个单元格加个红框，
      我感觉很丑，也不协调」）—— **去掉原来那条 `box-shadow: inset 0 0 0 1px` 红框**。
      取证 `.workbuddy/tools/v904-minus-frame-probe.mjs`（期次 11-14、改单态）：
        有值格 29 个，**28 个带红框**，只有 1 个系统预填格无框（v895 已降档）。
      四条理由：
        ① 表格本身有网格线，再叠一层 1px 内描边 = 「框里套框」，视觉发脏；
        ② 28/29 格有框 ⇒ 判别力为零（v895 注释里那句「被铺满之后等于没有语义」应验了）；
        ③ 红框的语义在本表已被 `invalid` 占用（真填错：2px 红框 + 淡红底 + 红字），
           1px 红框会与"填错"混淆 —— 而减单是**合法业务**（向下取整的零头 / 分摊砍量），
           它不该长得像一条报错；
        ④ 红字 + 加粗已经是这一格唯一的红，足够承载"少了"这一层信息。
      对比取样 `.workbuddy/tools/v904b-minus-frame-visual.mjs`（A=去框 / B=改淡红底）：
      淡红底会在「合计」列的淡黄底之外引入第三种底色、且破坏斑马线 ⇒ 不采用。
      ⚠️ 别再把它加回来：唯一能加框的文字级告警是 `invalid`（真填错），
         这条规则现在只负责「颜色 + 字重」。 */
.cross-tbl :deep(.cell-input.cell-minus){color:var(--danger-txt);font-weight:600}
/* ── v895：系统预填的负数**降一档**（红字保留，但改斜体 + 常规字重）──────────────
   为什么必须分两档：向下取整后**几乎每一行**都有预填负数（期次 47 实测 169 行）。
   若与"手工减单"那档同权重渲染，整张表的分量感会被抹平，扫不出"哪个是我填的"。
   现在：预填 = 斜体红字（能扫出来、不抢眼）；你填的/分摊的 = 正体红字 + 加粗。
   （v904 起两档都不再有框 —— 这一条的 `box-shadow:none` 留着当**防回归保险**：
     将来若有人给 `.cell-minus` 加回框，预填格也不该跟着有。）
   ⚠️ 选择器要带 `input.` 前缀并按优先级压过上面那条（同权重靠顺序，这里显式加长选择器）。 */
.cross-tbl :deep(.cell-input.cell-qty.extra-auto.cell-minus){
  font-weight:400;font-style:italic;box-shadow:none
}
/* v895：**只读表**的同一档语义（那一列没有 input，样式挂在 span 上）。
   只读态不出现红框（本来就是只读），所以只需两件事：负数红、预填斜体降一档。 */
.pt-xm .extra-num.neg-num{color:var(--danger-txt)}
.pt-xm .extra-num.extra-auto{font-style:italic;font-weight:400;color:var(--t2)}
.pt-xm .extra-num.extra-auto.neg-num{color:var(--danger-txt)}
/* v277：最终下单被减成负数 —— 这是**真的算不通**（厂商不拆零发货），必须显式标红；
   不做静默夹断（夹了用户就不知道自己的加单量超过了合计）。 */
.final-neg{color:var(--danger-txt)}
/* v896（用户 2026-11-15 需求③）：分摊回填到**门店列**的数字 —— 加单绿、减单红。
   语义与「加减单」列一致：减单是"被砍掉的量"（红色警示），加单是"多要的"（绿色）。
   ⚠️ 只在真分摊了的格子出现（`qtyAllocCls` 返空串时没有这两个类），原报未动保持
      中性色 —— 整表染色等于没染色。查看态（`.qty-num`）与改单态（`input`）都要覆盖。 */
.cross-tbl :deep(.cell-input.cell-qty.alloc-up),
.cross-tbl .qty-num.alloc-up{color:var(--st-ok-txt)}
.cross-tbl :deep(.cell-input.cell-qty.alloc-down),
.cross-tbl .qty-num.alloc-down{color:var(--danger-txt)}
/* v668：汇总条整条瘦身（用户：「合计(小单位) 570 · 合计(箱) 62.833 这些字体过大，调小一点省一点行高」）。
   原来主数字 18px、上间距 14 + 内上边距 12 ⇒ 这一条实测占 42px 高 + 14px 外边距，
   在笔记本视口下刚好把表格挤掉一行半。
   现在与编辑态 `.edit-summary` **同一档**（标签 13 / 数字 15），两态不再一大一小；
   间距 14/12 收到 10/8。⚠️ 别再把 `.big` 单独放大：它和右侧 12px 的「下单金额」是同一行信息，
   字号拉开只会让这一行的高度由最大那个字决定，省不下来。 */
.pin{display:flex;align-items:baseline;gap:var(--sp-4);flex-wrap:wrap;margin-top:var(--sp-h10);padding-top:var(--sp-2);border-top:1px solid var(--bd)}
/* v621：「另有 N 个在售商品未显示」从工具行挪到合计行。页脚是 baseline 对齐，胶囊要 align-self:center
   才不会把行高顶歪；尺寸比工具行那版小一号（24 高），因为这里挨着的都是 12px 小字。 */
.pin .pin-more,.edit-summary .pin-more{align-self:center;display:inline-flex;align-items:center;
  font-size:var(--fs-sm);line-height:var(--lh-normal);padding:var(--sp-h2) 9px;border-radius:var(--radius-sm);
  background:var(--p-bg);color:var(--p-ink);cursor:pointer;white-space:nowrap}
.pin .pin-more:hover,.edit-summary .pin-more:hover{color:var(--p-ink);text-decoration:underline}
/* v621：这条计数有两个落点，按视口宽度二选一（见模板里 .row-more 的注释）：
     ≥1462 → 合计行（工具行腾出 180px，视图切换才塞得进「缩放」前）
     ≤1461 → 工具行（合计行在 1440 已只剩 ~130px，塞不下；工具行那一档本来就要折行） */
@media(min-width:1462px){ .grid-ctl-row .row-more{display:none} }
@media(max-width:1461px){ .pin .pin-more,.edit-summary .pin-more{display:none} }
.pin .big{font-size:var(--fs-base);font-weight:500}
.pin .big b{color:var(--p-ink);font-size:var(--fs-lg)}
.pin .mini{font-size:var(--fs-sm);color:var(--t2)}
.pin .mini b{color:var(--t1)}
/* v666：「筛选后 N / 共 M 行」用主题色（这是本轮新增的口径说明），
   「全期」对照用 t3 弱化 —— 两者都在解释左边那三个数，不能抢主数字的视觉权重。 */
.pin .pin-filtered{color:var(--p-ink)}
/* v672：筛选**来源**（品牌 2/3 个 · 到货周期 +3天…）—— 比主题色再弱一档，
   它解释「为什么只有 N 行」，不该和「筛选后 177」抢读。 */
.pin .pin-src{color:var(--t3);font-size:var(--fs-sm);font-weight:400}
.pin .pin-clr{margin-left:5px;padding:0 var(--sp-1);height:16px;line-height:var(--lh-none);display:inline-flex;align-items:center;justify-content:center;font-size:var(--fs-sm);
  color:var(--p-ink);background:none;border:1px solid color-mix(in srgb,var(--p) 35%,transparent);
  border-radius:var(--radius-2xs);cursor:pointer}
.pin .pin-clr:hover{background:color-mix(in srgb,var(--p) 12%,transparent)}
.pin .pin-all{color:var(--t3);font-size:var(--fs-sm)}
/* v585：冲刺胶囊靠页脚最右。align-self:center 抵消 .pin 的 baseline 对齐 ——
   胶囊是定高 20px 的 inline-flex，按文字基线对齐会被 Icon 的基线带偏 1~2px。
   🔴 v620：这条 v585 的规则**从来没生效过**（真机量：胶囊 margin-left 恒 0px，
   1600 视口下右侧空 316px、1440 空 156px —— 胶囊其实是跟在「N 个商品」后面的行内元素）。
   根因不在选择器写错，而在 **SprintChip 的模板是 Fragment**（`<button>` + `<Teleport>` 两个根）：
   Vue 只给「单一根组件」的根元素打父组件的 scope id，Fragment 不打 ⇒ 编译产物
   `.pin>.pin-sprint[data-v-xxx]` 里的 `[data-v-xxx]` 在按钮上永远找不到。
   改成 `:deep()`：scope 锚点落在 `.pin` 上，右半边不再要求 scope 属性。
   ⚠️ 别再写回 `.pin>.pin-sprint` —— 那个选择器在这套 DOM 上恒为空，且**零报错**（静默失效）。 */
.pin>:deep(.pin-sprint){margin-left:auto;align-self:center}
/* ===== v584：汇总条（.pin / .edit-summary）移入 .grid-area 内，让全屏也可见 =====
   成因：全屏层 `.grid-area.is-fs{position:fixed;inset:0}` 盖住整个视口，而这两条汇总原先挂在
   `.grid-area` **之外** ⇒ 全屏看表/改单时看不到「下单金额」，必须退出全屏才能核对。
   移进 grid-area 后参与 flex 流，同一份 DOM、同一处文案。
   ⚠️ 间距补偿：grid-area 是 `display:flex;gap:10px`，gap 会与元素自身的 margin-top 叠加 ⇒
      非全屏间距凭空多 10px。用 margin-top:4px / 6px 抵消回原值（10+4+12=26 = 原 14+12）。 */
.grid-area>.pin{margin-top:var(--sp-1)}
/* v606：6px → **0**。改单页的诉求是「把表体让出来、页脚贴紧合计栏」——那 6px 是为了凑回
   v584 之前的旧的 26px 间距，纯装饰性留白，在 913 高的笔记本上等于少半行。flex gap 10px
   已经足以把两条分开（全屏态另有 -10px 贴合成一整条，不受这里影响）。 */
.grid-area>.edit-summary{margin-top:0}
/* 全屏：汇总条紧贴合计栏下方（与 v580「合计接回表格」同一口径）—— margin -10 抵消 gap，
   同底色 bg3 连成一整条，不再出现 26px 断口 + 多一条分隔线。 */
.grid-area.is-fs>.pin,
.grid-area.is-fs>.edit-summary{margin-top:-10px;padding:var(--sp-h6) var(--sp-2);border-top:0;background:var(--bg4)}

/* ---- 交叉表编辑模式 ---- */
.edit-tbl{min-width:100%}
.edit-tbl :deep( thead th){background:var(--bg3)}
.cust-hd{display:flex;align-items:center;gap:var(--sp-1)}
/* v184：只读单元格（edit:'ro'，目前只有「到货周期」）—— 视觉口径与同排的 input 对齐
   （同字号、居中、tabular-nums 让 +3天 / +12天 的数字对齐），但**不是**输入框，
   以免暗示「这里能改」。它只出现于编辑网格的只读列；查看态走 masterVal 的纯文本路径。 */
/* v575：只读列（edit:'ro'）也必须落在同一个内容盒 20px 内 —— 原来它靠 padding 撑
   （2px 上下 + 继承的 20.8px 行高 = 24.8px），比旁边 20px 的输入框高，会把整行顶到 30px。 */
:deep(.cell-ro){display:block;height:var(--fc-cell,20px);line-height:calc(var(--fc-cell,20px) - 4px);box-sizing:border-box;padding:var(--sp-h2) var(--sp-h6);color:var(--t1);font-weight:500;font-size:var(--fs-sm);text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
/* 🔴 v575：输入框高度 = 行高唯一源 `--fc-cell`（见 `.cross-tbl{--fc-cell:20px}` 段注释）。
   原来这里写死 26px，而全局紧凑档 `[data-density=compact] table.tbl input{height:24px}`
   特异性 (0,2,2) 压过本条的 (0,2,0) ⇒ 实际渲染 24px，与只读态的 20.8px 文本行**不相等**，
   这就是「只读 29.8 / 编辑 32.5」两个高度并存的原因。
   本条带上 `.cross-tbl` 前缀后 = (0,3,0)，稳压全局那条 ⇒ 两态取同一个值。 */
/* 🔴 v592：编辑态 = **Excel 式「格内即输入框」**（用户诉求：「把输入框直接撑满网格」）。
   旧样子是「格里再套一个圆角小方框」：input 自带 1px 边框 + 圆角 + 白底（`--bg`），
   而 td 本身还有 8px 左右留白 ⇒ 视觉上是个嵌进去的盒子，且它把 td 的选中底色整片盖住
   （`.cross-tbl td.selected{background:var(--p-bg)}` 被白底遮掉，只剩外面一圈 outline，
   看起来像"框里有框"，用户实感是"输入区很小、点不准"）。
   现在：**无边框 / 无圆角 / 透明底 / 负 margin 出血到格边** ——
     · 文字位置不动（内侧仍 8px padding，与只读文本、`.cell-ro` 严格同列）；
     · 点击面积 = 整个单元格（原来 8px 留白点不到，得瞄准中间那点宽）；
     · 选中/选区/热力底色全部透出来（Excel 的"选中格"就是整格变色）；
     · 高度仍取 `--fc-cell`（行高唯一源，见 v575 段注释），不影响 21px 行高。
   ⚠️ 出血量必须由 `--cell-pad-h` 推导（舒适 8 / 紧凑 6），不能写死 -8px：
      紧凑档 td 是 `padding:0 6px`，写死 8 会让输入框**外溢 2px 盖到邻格**（v592 实测）。 */
:deep(.cross-tbl .cell-input){height:var(--fc-cell,20px);padding:0 var(--sp-h6);margin:0 calc(-1 * var(--cell-pad-h, 8px));width:calc(100% + var(--cell-pad-h, 8px) * 2);border:0;border-radius:0;background:transparent;color:var(--t1);font-weight:500;font-size:var(--fs-sm);outline:none;display:block;min-width:0;box-sizing:border-box;text-align:center}
/* v870：input 的 UA `font` 简写会盖掉继承 ⇒ 字重必须在此显式下发，光改 td 的 font-weight 不生效。
   `.cell-name`(500) 同值；手工价 / 负数 / 校验失败(600) 与选中态由更高特异性规则保留。 */
/* v597（B2）：数量 / 加单这类**纯数字**输入框右对齐，与单元格本身、与 Excel 一致。
   特异性 (0,3,0) > 上面 `.cross-tbl .cell-input` 的 (0,2,0)，不需要 !important。
   `tabular-nums` 让 1 和 7 同宽 —— 否则右对齐后小数点位仍在跳。 */
:deep(.cross-tbl .cell-input.cell-qty){text-align:right;font-variant-numeric:tabular-nums}
/* v579：表头里的**客户名列输入框**与数据行取同一个内容盒（--fc-cell=20px）。
   原来写死 24px ⇒ 那一列表头比其它表头高、整行被顶到 47px。现在表头 = 合计 = 22px。
   特异性 (0,3,1) / (0,4,0) 都高于全局紧凑档 (0,2,2)，写多少就是多少。 */
/* ── v905（用户 2026-11-15）：「编辑态报单人被一层胶囊包裹着，能不能改成跟网格里
      数据填报输入框一样的模式」—— 去掉 v592 那套「1px 边框 + 8px 圆角 + 白底」。
   v592 当初的理由是「表头底色就是 --bg3，若做成无框，用户完全看不出『这列名字能改』」。
   实测代价不划算（`.workbuddy/tools/v905-head-pill-probe.mjs`，编辑态 20 个客户列）：
     · 每个名字被一个 **76×18 的白胶囊**裹住（`1px #E5E5EA` + `radius 8px` + 不透明白底）；
       8px 圆角落在 18px 高的框上 ≈ 半高 ⇒ 就是一颗药丸。20 颗并排，
       表头读起来像一排「表单输入框」，与下面的网格线互相打架（用户说的"不协调"）；
     · 同一屏里「表头有框、数据格无框」，反而暗示"表头能编辑、数据不能"——正好说反；
     · 🔴 白底是**不透明**的，把 `th.cur-col-hd`（当前列的浅青叠层）整个盖住 ⇒
       编辑态点进某个门店列时，该列表头**没有任何"当前列"指示**（这条一起修掉）。
   ⇒ 常态完全扁平（无框 / 无圆角 / 透明底），与数据格 `.cell-input.cell-qty` 同一模式；
     「能改名」改走**交互时**才出现的两个信号：
       · hover  一档浅底（`--bg2` 比表头 `--bg3` 深一档，肉眼可辨但不抢眼）；
       · focus  一圈 1px 主色**内描边**（box-shadow 不占布局；v906 起单价格 `.cell-price:focus`
         也是这一套 —— 本表所有"格内输入框"的焦点语言到此统一）。
     `color:inherit` 是让 `th.cur-col-hd` 的 `--p-ink` 能透到文字上（原来被 input 自己的
     `color:var(--t1)` 顶掉，当前列只剩底色可依赖，而底色又被白底盖了）。
   （th 的内边距是 `1px 7px 0`，与 td 的 8px 不同，所以负 margin 必须归零、宽度回 100%。） */
:deep(.cross-tbl thead .cell-input){height:var(--fc-cell,20px);margin:0;width:100%;padding:0 var(--sp-h6);border:0;border-radius:0;background:transparent;color:inherit}
:deep(.cross-tbl thead .cell-input:hover){background:color-mix(in srgb,var(--t1) 6%,transparent)}
:deep(.cross-tbl thead .cell-input:focus){background:var(--bg);box-shadow:inset 0 0 0 1px var(--p)}
/* v579：序号列表头那个 **列设置齿轮**（全局 `.col-cfg.gear` 是 30×30 + inline-flex，见
   styles/col-menu.css）是表头被撑高的最后一处 —— 30+8×2+1 = 47px；而即便压到 20×20，
   inline-flex 仍按**基线**参与行盒，把整行顶到 26px。所以这里同时改 display:flex
   （block 级 ⇒ 不生成行内行盒，块级居中用 margin:auto），行高才真正落到 22px。
   特异性 (0,4,0) 稳压全局 (0,2,0)。 */
.cross-tbl thead .col-cfg.gear{width:var(--fc-cell,20px);height:var(--fc-cell,20px);display:flex;margin:0 auto}
/* ===================== v615：序号列的「选行」复选框 + 批量操作下拉 =====================
   ① 布局：`.seq-in` / `.seq-hd-in` 都用 flex 居中（checkbox + 序号 / checkbox + 齿轮），
      **不写 height** —— 高度由 `.seq-num`（20px）决定，与原来 `inline-block` 的行盒高度一致。
      🔴 别给这两个容器加 height/padding（v606 的教训：数据行 21px 是被子元素顶出来的，
         多一个 20px 以上的子元素就变 31px，且不会有任何报错）。
   ② checkbox 尺寸必须显式写：`input[type=checkbox]` 在 flex 容器里会被 stretch，
      且 Chrome 默认 13px 与 Safari 不一致 ⇒ 写死 13px + `flex:0 0 auto`。
   ③ `accent-color` 让勾选态用品牌青（系统主题色在深色模式下会和底撞）。 */
.cross-tbl .seq-hd-in{display:flex;align-items:center;justify-content:center;gap:var(--sp-h2)}
.cross-tbl thead .seq-hd-in .col-cfg.gear{margin:0}
:deep(.cross-tbl td.seq-cell .seq-in){display:flex;align-items:center;justify-content:center;gap:var(--sp-h2)}
:deep(.cross-tbl .row-pick){width:13px;height:13px;margin:0;padding:0;flex:0 0 auto;cursor:pointer;accent-color:var(--p)}
:deep(.cross-tbl .row-pick:disabled){cursor:not-allowed;opacity:.35}
/* 批量操作面板：与 .tb-pop-panel 同壳，只覆盖宽度与条目样式。
   ⚠️ 面板里**不要再放 fixed/sticky 子元素** —— 它自己就是 position:fixed。 */
/* v618：多了一条动作 + 两条说明 ⇒ 限高滚动（否则窄屏/小屏会顶出视口下边）。
   视口 70vh 与 440px 取小：屏幕上永远看得全，内容多时在面板内滚。 */
.batch-pop{width:312px;min-width:312px;gap:var(--sp-2);max-height:min(70vh,440px);overflow:auto}
.batch-pop .bp-head{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-2);font-size:var(--fs-sm);color:var(--t2)}
.batch-item{display:flex;align-items:center;gap:var(--sp-2);width:100%;height:32px;padding:0 var(--sp-h10);
  border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);
  font-size:var(--fs-base);cursor:pointer;text-align:left}
.batch-item:hover:not(:disabled){background:var(--bg3);border-color:var(--p)}
.batch-item:disabled{opacity:.4;cursor:not-allowed}
.batch-item .bi-t{flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.batch-item b{font-size:var(--fs-sm);font-weight:600;font-variant-numeric:tabular-nums;color:var(--p-ink)}
.batch-item.danger b{color:var(--danger-txt)}
.batch-item.danger:hover:not(:disabled){background:var(--danger-bg);border-color:var(--danger-txt)}
/* `.bp-tip` / `.bp-head` 的基础样式只挂在 `.brand-pop` 下（见下方品牌面板那段），
   批量面板是另一个容器 ⇒ 必须自己写全，否则提示文字会没字号/没行距/没边距。 */
.batch-pop .bp-tip{margin:0;font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--t3)}
.batch-pop .bp-tip.warn{color:var(--danger-txt)}
/* v592：输入框已无边框（见 `.cross-tbl .cell-input`）⇒ 焦点视觉交给**单元格自身**
   （`.cross-tbl td.selected{outline:2px solid var(--p)}` + 青底）。这正是 Excel 的表现：
   变色的是"格"，不是"格里的小框"。⚠️ 别以为这里漏了焦点样式又给它加回边框。 */
/* v246 零值降噪：空格子的占位点（·）淡显，避免「满屏 0」淹没有效数据 */
/* v870：占位「·」是零值降噪，刻意保持浅色 + 常规字重（不代表有效数据，不随基准加黑）。 */
.cross-tbl :deep(.cell-input)::placeholder{color:var(--t3);opacity:.4;font-weight:400}
/* v190：「单价(进价/箱)」录入框。
   ① 手工录入价 —— 必须与「档案进价算出来的自动价」在视觉上区分，否则用户分不清
      「这个价是系统带的还是我填的」（同屏两个来源的数必须能自证，见项目铁律）。
   ② 未录入且缺价/缺规格 —— 灰字占位改用警示色，避免空框看起来像「这一格本来就没数」。 */
/* v592：手工价 = 主色淡底 + 1px 内描边（原来是 border-color，现已无边框，改用 inset 阴影保语义）
   ── v906（用户 2026-11-15「按同一套改法」，即照 v905 表头那套）：**底和框都去掉，只留 600 字重**。
   为什么敢去掉（实测 `.workbuddy/tools/v906-manual-price-probe.mjs`，期次 11-12 报单）：
     · 本列「自动价」根本不是值，是**灰字占位**（`pricePh` 把当前生效价挂在 placeholder 上，
       含"沿用上一期录入的价"）；「本期手工录入」才是**实色值**。⇒ 来源本来就能自证：
       灰字 + 500 字重 = 系统给的，实色 + 600 = 我填的。再叠主色淡底 + 1px 框等于同一件事说三遍。
     · 104×18 的格子逐行画一个框，与网格线成了"框里套框"，和 v905 表头胶囊是同一个毛病；
       而全表 195 个单价格里通常只有零星几格是手工价（库里全表仅 2 行），框本身也没有扫描价值。
   ⚠️ 别顺手把 600 也删掉 —— 去掉框之后，字重是"我填的"唯一剩下的静态标记。
   ⚠️ 反过来，**焦点态必须由输入框自己给**：单价格是全表唯一**不参与** `td.selected` 的录入格
     （ForecastRow 里 price 的 td 没有 @mousedown）⇒ 只删内描边、不补焦点样式，点进去会
     **完全没有"正在编辑这一格"的指示**。见下一条。 */
.cross-tbl :deep(.cell-input.cell-price.manual-price){font-weight:600}
/* 焦点 = 白底 + 1px 主色内描边，与 v905 表头改名同款。作用对象是**所有**单价格（不只手工价）：
   "正在编辑哪一格" 与 "这格是不是我填的" 是两件事，前者不能靠后者的样式兼职。 */
.cross-tbl :deep(.cell-input.cell-price:focus){background:var(--bg);box-shadow:inset 0 0 0 1px var(--p)}
:deep(.calc.price.miss-price .cell-input)::placeholder{color:var(--danger-txt);font-weight:600;opacity:1}
:deep(.cell-name){text-align:left;font-weight:500}
:deep(.cell-wide){text-align:left}
/* v905：`.cell-cust{}` 这条**空规则**随表头胶囊一起删掉 —— 表头客户名现在完全沿用
   `.cell-input` 基类（`.cross-tbl thead .cell-input` 只覆写盒模型与交互态），
   留一个空选择器只会让人以为"这里还有一档样式没写完"。 */
:deep(.cell-price){text-align:right}
/* v592：数量列原来靠灰底（`--bg3`）暗示"这格能填"。现在整格就是输入框（无框出血），
   灰底反而会把"格内即输入框"重新画成一个盒子 ⇒ 去掉，由**选中格青底 + 热力底色**承担识别。 */
:deep(.cell-qty){background:transparent}
:deep(.edit-tbl .fc-code .cell-wide){width:100%}
:deep(.edit-tbl .fc-num .cell-num){width:100%}
/* v876：.col-del 三条死样式删除 —— 客户列表头的 ✕ 按钮已移除（功能在两处右键菜单里），
   子组件 ForecastHeadCell.vue 的 scoped 副本也已同步删除；本页 scoped 规则本来也作用不到
   子组件内部元素（根 <th> 才继承父 scope），留着只会误导后来人以为按钮还在。 */
/* v885：`.op-th` 规则随「操作」列一并撤除（本页 scoped，其它页的同名类不受影响）。 */
.edit-hint{font-size:var(--fs-sm);color:var(--t3);margin-top:var(--sp-h10);line-height:var(--lh-normal);border-top:1px dashed var(--bd);padding-top:var(--sp-2)}

/* ---- Excel 式交互视觉（选中/行列高亮/填充柄/右键菜单） ---- */
.edit-tbl :deep( td){position:relative}
:deep(.cross-tbl td.selected){outline:2px solid var(--p);outline-offset:-2px;background-image:linear-gradient(var(--p-bg),var(--p-bg));z-index:3}
/* ---- v378 / v873：「定位指示」—— 只画在**表头 / 行号格**，永不进入数据区 ----
   语义：这是「我在哪一列 / 哪一行」的**指位**，**不是选中**。对照 Excel：点一个单元格时，
   行号与列标变灰（定位），而数据区的其他格**一点颜色都不上**（选中只发生在真选区）。
   🔴 三条设计约束（v873 只放宽 ② 的「用色」，①③ 原样保留）：
     ① **只在表头 / 行号格**：数据区一旦被「当前行/当前列」上色，用户就会以为整行整列被选中；
     ② **强度必须低于选中态**：v873 起（方案二「十字定位」）允许浅青底 + 深青强调字，
        但**绝不加** 2px 主色下划线（th.sel-col 专属）/ 3px 主色竖条（row-sel 专属）/ 整列覆盖，
        否则「只是光标停在这列」会被误读成「整列已选中」⇒ 框选后批量填数必出误操作；
     ③ **不抢 box-shadow**：定位仍走 background-image 叠一层（而不是 box-shadow），
        否则会把冻结列的 1px 分隔线（.frozen 的 box-shadow）整条顶掉。
   ⚠️ v873 用 `--p-bg`(10% 主色半透明) 取代中性灰 `--t3-rgb`：叠在任意既有底色上都温和，
      两套主题各自反向取档 ⇒ 深色自动适配、零裸色值。当前格仍是既有 `td.selected /
      td.cell-active`（2px 主色描边 + 浅青底），它就是十字的交点，v873 **不另造类**。
   ⚠️ 「合计(小单位)/最终下单(箱)」两个语义色表头由 :not(.sum):not(.final) **完全排除**：
      它们各自保持暖黄/深棕、浅青/深青 ⇒ 表头→数据→合计的三层色带完整、口径自证不丢。
   ⚠️ 选择器必须带 `thead` + 两个 :not()：`.cross-tbl thead th{background:var(--bg3)}` 是
      `background` 简写（会把 background-image 复位为 none）且带 scoped，裸 `th.cur-col-hd`
      的 (0,2,1) 压不住它 (0,2,2) ⇒ 定位叠层会被静默清掉。现 (0,4,2) 稳压。 */
:deep(.cross-tbl thead th.cur-col-hd:not(.sum):not(.final)){color:var(--p-ink);font-weight:600;background-image:linear-gradient(var(--p-bg),var(--p-bg))}
:deep(.cross-tbl tr.cur-row-hd > td.seq-cell){background-image:linear-gradient(var(--p-bg),var(--p-bg));color:var(--p-ink);font-weight:600}
/* v939：编辑态的 `cur-row-hd` 是**定位指示**（"我在这一行"），v378 原决策**只画行号格**。
   ⚠️ v940/v941（用户 2026-11-16 拍板「需要点格子也整行亮」+「点格子要跟勾选一个色」）：
      上面"永不进入数据区"这一半已被推翻 —— 现在当前行整行亮，且与勾选同用 --row-selected；
      但**列指示仍只在表头**，完整取舍见上方规则注释；这里保留行号格的青底/青字/600 字重不变（十字定位的行轴半边）。
   编辑态的整行选中 `.row-sel`（拖行号）/ `.pick-sel`（勾选）同样用 --row-selected —— 与点格子当前行一个色。 */
/* v873（方案二「结算区有起点」）：两态「合计(小单位)」表头都带 .sum
   （查看态 colCls→'num calc sum'；改单态 .calc-th.sum）。用 background-image 画 2px
   中性左线，不碰 box-shadow ⇒ 不抢冻结列分隔线、不改列宽、不加新元素。 */
.cross-tbl thead th.sum{background-image:linear-gradient(to right,var(--bd) 0 2px,transparent 2px)}
/* 列**选中**（强通道，只在列轴出现）：表头 = 青底 + 青字 + 2px 主色下划线
   （与全站激活态 .main-tab.on::after 同一语法）。
   表体 = 左右 1px 主色边线 + 6% 半透明青覆盖（box-shadow inset 实现，不抢 background）。
   🔴 v378 起本类**只由 `inColSpan()` 驱动** —— 单元格轴下改用 `cur-col-hd`（v873 起为浅青弱态，见上）。
   两个类由两条互斥的判据驱动，永不同时命中。v873 起 `--p-bg` 也用于定位指示的浅青叠层，
   但「2px 主色下划线 + 整列覆盖」这组强符号仍为选中态独占 ⇒ 弱/强两档不混淆。 */
/* v883：列选中态也是 sticky 表头，底色同样必须不透明（原因见上方 v883 注释），
   浅青改走 background-image 叠层；2px 主色下划线仍是选中态独占的强符号，不动。 */
:deep(.cross-tbl th.sel-col){background:var(--bg3);background-image:linear-gradient(var(--p-bg),var(--p-bg));color:var(--p-ink);font-weight:500;box-shadow:inset 0 -2px 0 var(--p)}
:deep(.cross-tbl td.sel-col){box-shadow:inset 1px 0 0 var(--p-border),inset -1px 0 0 var(--p-border),inset 0 0 0 100vmax var(--p-bg)}
/* v377：行轴选中 —— 用 tr 级类**一次覆盖整行**（含只读计算列：它们没有统一列号，
   拿不到 per-cell 的 .range-sel）。这也是两轴视觉语言的差异来源：
   行轴 = 左侧竖条 + 整行底色；列轴 = 列头高亮 + 整列左右描边。
   🔴 必须 `!important`：数量格的底色由 heatOf() 以内联 :style 写死，
      类选择器不加 !important 压不住内联样式（`.range-sel` 用的就是同一招）。
   🔴 v883：改用 `background-image … !important`（原来整条 `background` 简写）。
      简写会把冻结列 / 序号列的不透明底一并洗成透明 ⇒ 选整行时横向滚动会透字；
      叠层既压得住内联 `background` 复位的图像轴，又保留各格自己的不透明底色。
   ⚠️ 新增行的左侧 3px 竖条由 `.new-row` 那条规则按更高特异性负责，此处不抢它。 */
/* v939：勾选行底由 10% --p-bg 提到 --row-selected（与查看态选中同一档）。原值太淡，
   编辑态勾完几行后肉眼分不清哪些行真的被勾上；仍用 background-image 叠层 + !important，
   保住内联 heat 底色与冻结列的不透明遮挡（v883 老坑），cond-warn 的红色 !important 写在后面照旧优先。 */
/* v939：`row._sel`（勾选行首复选框）此前**没有任何 tr 类**，勾上了也看不出哪几行被选中
   —— 这就是「编辑态没有选中高亮」的真正原因。它和 `row-sel`（拖行号选整行）是两套状态，这里合并同一套皮肤：
   整行 --row-selected 实色叠层 + 序号列 3px 品牌竖条 + 序号字色，二者视觉完全一致。 */
.cross-tbl :deep( tr.row-sel > td), .cross-tbl :deep( tr.pick-sel > td){background-image:linear-gradient(var(--row-selected),var(--row-selected)) !important}
:deep(.cross-tbl tr.row-sel > td.seq-cell), :deep(.cross-tbl tr.pick-sel > td.seq-cell){box-shadow:inset 3px 0 0 var(--p)}
:deep(.cross-tbl tr.row-sel > td.seq-cell .seq-num), :deep(.cross-tbl tr.pick-sel > td.seq-cell .seq-num){color:var(--p-ink);font-weight:600}
/* v377：编辑网格成为可聚焦容器（模板上加了 tabindex="-1"）—— 行/列轴选中后焦点交还表格，
   Delete / 方向键才到得了 @keydown。焦点可见性的替代**不是** outline，而是选中本身
   （整行 / 整列高亮 + 左侧竖条）；见 UI-SPEC §4「禁止 outline:none 后不补替代」。 */
.cross-tbl.edit-tbl:focus{outline:none}
:deep(.fill-handle){position:absolute;right:-4px;bottom:-4px;width:9px;height:9px;background:var(--p);border:1.5px solid #fff;border-radius:var(--radius-hair);cursor:crosshair;z-index:9;box-shadow:0 1px 2px rgba(0,0,0,.25)}
:deep(.fill-handle:hover){background:var(--p-dark)}
.ctx-overlay{position:fixed;inset:0;z-index:var(--z-ctx-overlay)}
.ctx-menu{position:fixed;z-index:var(--z-ctx-menu);background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-md);box-shadow:var(--shadow-lg);padding:5px;min-width:172px;font-size:var(--fs-sm);max-height:calc(100vh - 16px);overflow-y:auto}
.ctx-menu button{display:flex;width:100%;align-items:center;gap:var(--sp-2);padding:7px var(--sp-h10);border:none;background:none;color:var(--t1);cursor:pointer;text-align:left;border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.ctx-menu button:hover{background:var(--bg3)}
.ctx-menu button:disabled{opacity:.4;cursor:default}
.ctx-menu button.danger:hover{background:var(--dan-bg,rgba(239,68,68,.1));color:var(--dan)}
.ctx-menu kbd{margin-left:auto;padding:0 5px;border:1px solid var(--bd);border-bottom-width:2px;border-radius:var(--radius-2xs);background:var(--bg2);font-family:var(--mono,ui-monospace,monospace);font-size:var(--fs-xs);color:var(--t2);font-weight:400}
.ctx-menu .ctx-sep{height:1px;background:var(--border-subtle);margin:var(--sp-1) var(--sp-h2)}
.ctx-menu .ctx-note{padding:var(--sp-h6) var(--sp-h10);color:var(--t3);font-size:var(--fs-xs)}
.ctx-menu .ctx-ipt-row{display:flex;gap:var(--sp-h6);padding:var(--sp-h6) var(--sp-2)}
.ctx-menu .ctx-ipt{flex:1;min-width:0;padding:5px 7px;border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);font-size:var(--fs-sm);outline:none}
.ctx-menu .ctx-ipt:focus{border-color:var(--p)}
.ctx-menu .ctx-sel{padding:5px var(--sp-1);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);font-size:var(--fs-sm);outline:none}
.ctx-menu .ctx-ipt-actions{display:flex;gap:var(--sp-h6);padding:0 var(--sp-2) 7px}
.ctx-menu .ctx-ipt-actions button{flex:1;justify-content:center;padding:5px var(--sp-2);border:none;background:var(--bg3);color:var(--t1);cursor:pointer;border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.ctx-menu .ctx-ipt-actions button.btn-primary{background:var(--p-solid);color:#fff}
.ctx-menu .ctx-ipt-actions button.btn-primary:hover{filter:brightness(.95)}
.ctx-menu .ctx-ipt-actions button:hover{background:var(--bg2)}
.ctx-menu button.ctx-on{background:color-mix(in srgb,var(--p) 14%,var(--bg));color:var(--p-ink)}
/* 表头右键：唯一值筛选列表 */
.ctx-uniq-hd{padding:7px var(--sp-h10) var(--sp-1);font-size:var(--fs-sm);color:var(--t1);display:flex;align-items:center;justify-content:space-between;gap:var(--sp-2)}
/* v666：Excel 式筛选面板（比普通菜单宽 —— 值清单要能读全；高度由内容决定，超出则菜单自身滚动）
   v667：改成「勾选即生效」的下拉：贴列头掉下来、勾完就关，不再有「应用筛选」。 */
.ctx-fx-menu{width:268px;min-width:268px;padding:0}
.ctx-fx-hd{display:flex;align-items:center;gap:var(--sp-h6);padding:var(--sp-2) var(--sp-2) 3px var(--sp-h10);font-size:var(--fs-sm);font-weight:600;color:var(--t1)}
.ctx-fx-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* ⚠️ 必须覆盖 `.ctx-menu button`（width:100%/display:flex）—— 关闭钮要的是 22px 小方块，不是整行 */
.ctx-menu .ctx-fx-x{flex:0 0 auto;width:22px;height:22px;padding:0;display:inline-flex;
  align-items:center;justify-content:center;border-radius:var(--radius-sm);color:var(--t3)}
.ctx-menu .ctx-fx-x:hover{background:var(--bg3);color:var(--t1)}
.ctx-fx-x .ico{width:12px;height:12px}
.ctx-fx-tools{display:flex;align-items:center;gap:var(--sp-h10);padding:var(--sp-h2) var(--sp-h10) var(--sp-1)}
.ctx-fx-cnt{margin-left:auto;color:var(--t3);font-size:var(--fs-xs);font-variant-numeric:tabular-nums}
/* 「清空选择」是同排里的小号文字钮：不能长成整行按钮，否则和「全选」抢视线 */
.ctx-menu .ctx-fx-link{width:auto;display:inline-flex;padding:0;background:none;border:none;
  color:var(--p-ink);font-size:var(--fs-xs);line-height:var(--lh-none);cursor:pointer}
.ctx-menu .ctx-fx-link:hover{background:none;text-decoration:underline}
.ctx-uniq-all{display:flex;align-items:center;gap:var(--sp-1);color:var(--t2);font-size:var(--fs-sm);cursor:pointer}
.ctx-uniq-list{max-height:200px;overflow:auto;padding:var(--sp-h2) var(--sp-h6)}
.ctx-fx-list{max-height:240px}
.ctx-uniq-item{display:flex;align-items:center;gap:7px;padding:var(--sp-1) var(--sp-h6);border-radius:var(--radius-sm);cursor:pointer}
.ctx-uniq-item:hover{background:var(--bg3)}
.ctx-uniq-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* 「一个值都不勾」的告警条：必须点明「表现在是空的」，否则会被当成数据丢了 */
.ctx-fx-warn{margin:var(--sp-1) var(--sp-h10) var(--sp-h6);padding:5px var(--sp-2);border-radius:var(--radius-sm);
  background:var(--warn-amber-bg);color:var(--warn-amber);font-size:var(--fs-xs);line-height:var(--lh-normal)}
/* 条件筛选：二级折叠，默认收起，只留一行入口（Excel 的「数字筛选」同理） */
.ctx-fx-cond{margin-top:var(--sp-1);border-top:1px solid var(--border-subtle);padding-top:var(--sp-h2)}
.ctx-menu .ctx-fx-cond-hd{width:100%;padding:var(--sp-h6) var(--sp-h10);color:var(--t2);font-size:var(--fs-xs);gap:var(--sp-h6);align-items:center}
.ctx-fx-cond-hd .ico{margin-left:auto;width:12px;height:12px;color:var(--t3)}
.ctx-fx-cond-on{margin-left:var(--sp-h6);padding:0 var(--sp-h6);border-radius:var(--radius-pill);background:var(--p-bg);color:var(--p-ink);font-size:var(--fs-xs);line-height:var(--lh-normal)}
.ctx-fx-foot{border-top:1px solid var(--border-subtle);padding-top:7px}
.ctx-ipt-unit{color:var(--t2)}
/* 条件格式：库存<安全库存 整行高亮 */
.edit-tbl tr.cond-warn :deep( > td), .cross-tbl tr.cond-warn :deep( > td){background:color-mix(in srgb,var(--dan) 14%,var(--bg))!important}
.edit-tbl tr.cond-warn:hover :deep( > td), .cross-tbl tr.cond-warn:hover :deep( > td){background:color-mix(in srgb,var(--dan) 20%,var(--bg))!important}
/* 列统计弹层 */
.stats-body{padding:var(--sp-h6) var(--sp-3) var(--sp-3)}
.stat-row{display:flex;justify-content:space-between;gap:var(--sp-4);padding:5px var(--sp-h2);border-bottom:1px dashed var(--border-subtle)}
.stat-row:last-child{border-bottom:none}
.stat-row span{color:var(--t2)}
.stat-row b{color:var(--t1);font-variant-numeric:tabular-nums}
.stat-sample b{font-weight:600;white-space:pre-wrap;text-align:right}

/* 表头右键「筛选」激活提示 */
.filter-chip{display:inline-flex;align-items:center;gap:var(--sp-h6);padding:3px var(--sp-2);border:1px solid var(--p);background:color-mix(in srgb,var(--p) 12%,var(--bg));color:var(--p-ink);border-radius:var(--radius-pill);font-size:var(--fs-sm);white-space:nowrap;max-width:280px}
.filter-chip{overflow:hidden;text-overflow:ellipsis}
.filter-chip .chip-x{border:none;background:transparent;color:var(--p-ink);cursor:pointer;font-size:var(--fs-sm);line-height:var(--lh-none);padding:0 var(--sp-h2);border-radius:var(--radius-circle)}
.filter-chip .chip-x:hover{background:color-mix(in srgb,var(--p) 22%,var(--bg));color:var(--p-ink)}

/* ---- P0-2 Excel 导入弹窗 ---- */
/* v136 修复：模态层必须高于「页面内所有浮层」，原先的 980/990 排在工具栏下拉之下。
   成因：本弹窗与遮罩都 Teleport 到 body，而 .page/.card/.toolbar/.grid-ctl-row 祖先链
   无 position+transform/filter/backdrop-filter，均不创建 stacking context ——
   于是工具栏 .tb-pop 的常态（v678 起 1101，此前 1120）直接在根层与这里的 990 比较，仍 > 990，
   只要两者矩形重叠（实测视口高 >= 1040px 时品牌按钮即落入弹窗矩形），
   品牌/导出/复制报单三个按钮就浮在弹窗之上；遮罩 980 同样失效（品牌按钮仍可点穿）。
   取值：页面内浮层天花板 = 天气面板 .wx-pop 1121（注释「高于页面内所有下拉浮层」），
   故模态取 1125/1130 压过它，且远低于 toast 9999 / 空闲超时 9998。
   不要再改回 < 1121，也不要为此抬高 .tb-pop（会破坏「弹层开着直接点别的触发按钮」）。 */
.imp-overlay{position:fixed;inset:0;background:rgba(0,0,0,.3);z-index:var(--z-page-modal-overlay)}
.imp-modal{position:fixed;left:50%;top:45%;transform:translate(-50%,-50%);width:min(560px,94vw);background:var(--bg);border-radius:var(--radius-lg);z-index:var(--z-page-modal);box-shadow:var(--shadow-lg);max-height:86vh;display:flex;flex-direction:column}
.imp-hd{display:flex;align-items:center;justify-content:space-between;padding:var(--sp-4) var(--sp-5);border-bottom:1px solid var(--border-subtle)}
.imp-hd b{font-size:var(--fs-md)}
.imp-x{border:none;background:none;font-size:var(--fs-md);color:var(--t3);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.imp-x:hover{color:var(--p-ink);background:var(--bg2);border-radius:var(--radius-sm)}
.imp-body{padding:var(--sp-4) var(--sp-5);overflow-y:auto}
.imp-actions{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.imp-tip{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);margin-bottom:var(--sp-4)}
.del-modal{width:min(440px,92vw)}
.warn-text{color:var(--dan);font-weight:500}
.del-actions{display:flex;justify-content:flex-end;gap:var(--sp-h10);margin-top:var(--sp-4)}
.btn.danger{color:var(--dan)}
.btn.danger:hover{filter:brightness(.95)}
/* v367：`.btn-retry` 此前**全仓无定义** —— 模板在保存失败时给「保存」主按钮挂上这个类
   （本文件两处：编辑网格工具行 / 汇总表工具行），按钮文案同步变「重试保存」，
   但样式与正常态**逐像素相同** ⇒ 用户看不出该按钮已变成「重试」，
   也看不出它与下方那条红色失败横幅讲的是同一件事。
   补一条危险实心底：底色走 `--danger-solid`（深浅两态同值，配白字 5.0:1）。 */
.btn-primary.btn-retry{background:var(--danger-solid);color:#fff}
.btn-primary.btn-retry:hover:not(:disabled){filter:brightness(.94)}
.imp-file{font-size:var(--fs-sm);color:var(--t3);margin-top:var(--sp-h10)}
/* v178：原 `.imp-ident*` / `.imp-customers` / `.imp-miss` 一组样式随只读识别摘要一并移除
   —— 那组回显已被 ImportMapping 组件的可编辑映射表取代，留着就是死 CSS。 */
/* 列映射确认步要横向空间（文件列 / 识别为 / 依据 / 样例值四列） */
.imp-modal.imp-wide{width:min(880px,94vw)}
/* 进价列未识别时的提示：不是「说明文字」而是风险提示（闸门开启会整行拒收），且指明了去哪改 */
.imp-gate{margin:var(--sp-h10) 0 var(--sp-3);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm);font-size:var(--fs-sm);line-height:var(--lh-normal);background:var(--warn-amber-bg);color:var(--warn-amber)}
.imp-matrix{max-height:180px;overflow:auto;border:1px solid var(--bd);border-radius:var(--radius-md);margin-bottom:var(--sp-3)}
.imp-matrix table{font-size:var(--fs-sm)}
:deep(.imp-matrix th), :deep(.imp-matrix td){padding:5px var(--sp-2);border-bottom:1px solid var(--border-subtle);white-space:nowrap}
/* v883：与 ImportPanel.vue 的同款规则同步补 z-index（两态导入预览共用一套表头）。 */
:deep(.imp-matrix thead th){position:sticky;top:0;z-index:1;background:var(--bg3)}
.imp-ft{display:flex;justify-content:flex-end;gap:var(--sp-h10);padding-top:var(--sp-h6)}
.imp-ok{color:var(--suc);font-size:var(--fs-base);margin-bottom:var(--sp-3)}
.imp-warn{color:var(--war);font-size:var(--fs-sm);margin-bottom:var(--sp-2)}
/* v179：「建档成功但没有数量」与「真的什么都没有」两个中性结局（信息蓝，不是错误色）。
   旧实现把前者渲染成绿色的「导入成功：0 个客户」，正是用户误判导入成功的直接原因。 */
.imp-none{color:var(--info-blue);font-size:var(--fs-base);line-height:var(--lh-normal);margin-bottom:var(--sp-3)}
.imp-errs{margin:0;padding-left:var(--sp-5);font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-loose)}

/* v157 零档案建档结果块 */
.imp-arch{margin-top:var(--sp-3);padding:var(--sp-3) var(--sp-4);border:1px solid var(--bd);border-radius:var(--radius-md);background:var(--bg2)}
.imp-arch-hd{font-size:var(--fs-sm);font-weight:600;color:var(--t1);margin-bottom:var(--sp-2)}
.imp-arch-line{display:flex;gap:var(--sp-h10);flex-wrap:wrap}
.imp-arch-tag{font-size:var(--fs-sm);color:var(--t2);padding:3px var(--sp-h10);border-radius:var(--radius-pill);background:var(--bg3)}
.imp-arch-tag b{color:var(--t1);font-size:var(--fs-md);margin-left:var(--sp-h2)}
.imp-arch-tag.ok{background:rgba(var(--suc-rgb),.12);color:var(--suc)}
.imp-arch-tag.ok b{color:var(--suc)}
.imp-arch-list{margin:var(--sp-2) 0 0;padding-left:var(--sp-5);font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal)}
.imp-arch-note{margin:var(--sp-h10) 0 0;font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--t2)}
.imp-arch-note.warn{color:var(--war)}
.imp-arch-note.bad{color:var(--dan)}
.imp-arch-note.bad b{color:var(--dan)}

/* ---- P1-1 周期级 AI 审核台 ---- */

/* ---- P1-4 下单主体徽标 ---- */
/* P1-4 下单主体徽标：按主体名稳定散列到有限色板。
   原先只写了两个具体户头名的类（`.oe-<户头名>`），后果有二：
   ① 真实户头名随产品交付到客户机器；② 其它租户的主体徽标匹配不到任何类 → 永远没有配色（只有裸徽标）。
   现改为通用色板 oe-c0..oe-c5，同名恒定同色，与主体名具体叫什么无关。 */
.oe-badge{display:inline-flex;align-items:center;height:16px;padding:0 var(--sp-h6);border-radius:var(--radius-pill);font-size:var(--fs-xs);margin-left:var(--sp-h6);vertical-align:1px}
/* v179：本批导入角标（信息蓝，与户头徽标的彩色系区分开 —— 户头是"谁下单"，这个是"哪来的"） */
/* v250：「导入」来源标已撤（用户反馈徽章形似按钮、看着像要点击）；原 .imp-tag 样式随之删除，不留死 CSS */
/* v179：不在「在售档案」里的行（已停用/已删除）—— 琥珀色，与「导入」蓝明确区分 */
.off-tag{background:var(--warn-amber-bg);color:var(--warn-amber)}
.oe-c0{background:var(--p-bg);color:var(--p-ink)}
.oe-c1{background:var(--violet-bg);color:var(--violet)}
.oe-c2{background:var(--sev-info-bg);color:var(--sev-info)}
.oe-c3{background:var(--st-approved-bg);color:var(--st-approved-txt)}
.oe-c4{background:var(--st-revised-bg);color:var(--st-revised-txt)}
.oe-c5{background:var(--st-submitted-bg);color:var(--st-submitted-txt)}
/* v574：「N 店报」角标 —— 原先这条信息跟在「规格 · 单位」那一行末尾，随该行一起被删（v573）。
   用户确认「这项有用」，故回到品名行尾：inline 元素，**不占额外行高**（实测行高不变）。
   🔴 口径是**门店数**（rows.stores），不是账号数（rows.people）—— 老板一人替十几家门店填单，
      账号数恒为 1。类名刻意用 store 而非 people，防止后人又按「人」去理解。
   中性灰而非户头的彩色系 —— 户头是「谁的下单主体」，这个是「几家店报了」，量级不同。
   ⚠️ 放在 .pname 内（同 .oe-badge 范式）：品名超长时随省略号一起被截断，这是既有行为，不额外处理。 */
.store-badge{display:inline-flex;align-items:center;height:15px;padding:0 5px;border-radius:var(--radius-pill);
  /* v575：`vertical-align:1px`（相对基线上移）会让 15px 的 inline-flex 把品名行盒从 20px 顶到
     20.4px ⇒ 表格取整后整行 25px，比不带角标的 24px 高 1px、也比编辑态高。
     改成 `middle` 后角标在 20px 行盒内居中，行高与「无角标 / 编辑态」完全一致。 */
  font-size:var(--fs-xs);font-weight:400;margin-left:var(--sp-h6);vertical-align:middle;
  background:var(--bg2);color:var(--t2);white-space:nowrap}

/* v193（既定方案 §五 阶段 0）：无「进行中期次」时的**常驻通告条**。
   配色沿用本页既有的提示级范式（同 .imp-gate / .tag.warn：warn-amber-bg 底 + warn-amber 字），
   不用 danger —— 这是「还差一步」而不是「出错了」。
   ⚠️ 布局影响：期次就绪时整条**不在 DOM 里**（v-if），故对既有用户零位移；
   出现时是页面纵向流的第一个块，不挤压工具栏那一行（不参与 .tb-group 的宽度竞争）。 */
.gate-bar{display:flex;align-items:center;gap:var(--sp-h10);margin-bottom:var(--sp-3);padding:var(--sp-h10) var(--sp-4);
  border-radius:var(--radius-md);font-size:var(--fs-sm);line-height:var(--lh-normal);
  background:var(--warn-amber-bg);color:var(--warn-amber)}
.gate-bar .gate-txt{flex:1}
.gate-bar b{font-weight:600}
.new-period{margin-bottom:var(--sp-4)}
/* v242h（用户定）：**行内标签**（label 在输入框左侧）+ 输入框本地降到 32px + 收窄宽度。
   为什么 32px：与 .btn-sm / 本页工具栏（期次选择器 32 + 新建期次按钮 32）齐平，整行一个高度。
   为什么要收窄：原 `.np-fld{flex:1}` 把 4 个字段各拉到卡片 1/4，日期框被撑到 200px+ ——
   一个「2026-09-22」用不了那么宽，纯浪费。现在日期固定 140px、名称 240px，行内不抢空间。 */
.np-row{display:flex;gap:var(--sp-h10);flex-wrap:wrap;align-items:center}
.np-fld{display:flex;align-items:center;gap:var(--sp-h6);flex:0 0 auto}
.np-fld>span{font-size:var(--fs-sm);color:var(--t2);white-space:nowrap}
.np-fld .input{flex:none;width:130px;height:32px;min-width:0;padding:0 var(--sp-h10)}
/* v273：新建期次表单里「沿用上一期商品清单」的勾选开关。
   刻意**不复用** `.np-fld>span` 的灰字 —— 那是字段标签的样式；这里是可操作的选择项，
   字体要能看出「可以点」。高度与同排 32px 输入框对齐，避免整行高低不齐。
   🔴 v273b 真机回归改的：初版给 span 加了 `max-width:260px + nowrap + 省略号`，实测在
   1440 下把「沿用上一期「张记乳品演示期次-2026-09」的**商品清单**」截成「…的…」——
   恰好把最关键的「商品清单」三个字藏掉了（截图实测）。期次名本来就长，限宽只会稳定地
   藏住尾部。改成**允许换行 + 可收缩**：文字永远完整，行宽不够时自己折行，不挤按钮。 */
.np-fld-chk{cursor:pointer;user-select:none;min-height:32px}
.np-fld-chk>input{flex:none;width:14px;height:14px;margin:0;cursor:pointer}
.np-fld-chk>span{font-size:var(--fs-sm);color:var(--t1);white-space:normal;line-height:var(--lh-tight);max-width:420px;min-width:0;overflow-wrap:anywhere}
/* 名称要比日期宽（「9月20日报单9月25日到货」这类名字装得下）。
   v803：这个 .input 已成只读派生值 —— 用品牌浅染底 + 深色读数与可编辑日期输入框区分，
   但**保留 .input 的框高/圆角**，表单第一行不会一高一矮。 */
.np-fld-name .input{width:210px}
.np-fld-name .np-name-auto{background:var(--p-bg);color:var(--p-ink);font-weight:600;cursor:default}
.np-hint-note{font-size:var(--fs-sm);color:var(--t3);margin:var(--sp-h10) 0 0;line-height:var(--lh-normal)}
.np-hint-note b{color:var(--t2);font-weight:600}
/* v180 期次软警告（同名 / 窗口重叠）—— 非阻塞提示；硬规则由后端 period_validate 拦截 */
.np-hint-warn{font-size:var(--fs-sm);color:var(--warn-amber);background:rgba(245,158,11,.1);border-left:3px solid rgba(245,158,11,.5);border-radius:var(--radius-sm);padding:var(--sp-h6) 9px;margin:var(--sp-2) 0 0;line-height:var(--lh-normal)}
.np-warn{margin:var(--sp-h10) 0 0;padding-left:var(--sp-5);font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--war)}
/* v180 导入弹窗「本期归属」行 —— 归属由后端在导入那一刻定死，故必须前置展示 */
.imp-own{margin:0 0 var(--sp-3);font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--t2)}
.imp-own b{color:var(--t1)}
.imp-own.warn{color:var(--war)}
.imp-own.warn :deep( b){color:var(--war)}
.imp-own .btn{margin-left:var(--sp-h6);vertical-align:middle}
/* v180 改期次弹窗 */
.pe-modal{width:min(520px,94vw)}
.pc-shift{display:flex;align-items:center;gap:var(--sp-2);margin:var(--sp-3) 0 var(--sp-h10);flex-wrap:wrap}
.pc-shift-lab{font-size:var(--fs-sm);color:var(--t2)}
.pc-shift-tip{font-size:var(--fs-sm);color:var(--t3)}
/* v184 空期次的表内引导行：表头保留（列与列右键可达），只替换表体 */
.empty-row :deep( td){background:transparent;border-bottom:none;padding:34px var(--sp-4)!important;text-align:center}
.empty-row .er-t{font-size:var(--fs-md);font-weight:600;color:var(--t1);margin-bottom:var(--sp-h6)}
.empty-row .er-s{font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal);margin-bottom:var(--sp-4)}
.empty-row .er-ic{width:48px;height:48px;border-radius:var(--radius-lg);background:var(--p-bg);color:var(--p-ink);display:flex;align-items:center;justify-content:center;margin:0 auto var(--sp-4)}
.empty-row .er-ic svg{width:24px;height:24px}
.empty-row .er-ops{display:flex;gap:var(--sp-2);justify-content:center;flex-wrap:wrap}
.pe-grid{display:grid;grid-template-columns:76px 1fr;gap:var(--sp-h10) var(--sp-3);align-items:center}
.pe-grid label{font-size:var(--fs-sm);color:var(--t2)}
/* v912：原「逐单补录」面板的全部样式随之删除 ——
   `.draft-section` / `.search-row` / `.search-dropdown` / `.sd-*`（搜索结果行）/
   `.al-*`（别名弹窗，含 v136 那条 z-index 说明）/ `.qty-input`。
   模板引用已全部归零（删前实测：30 个类在 template 里出现次数均为 0）。
   ⚠️ `.btn-del` 那组规则**保留**（注释里提到的 `draft.splice` 是「新增商品」弹窗的局部变量，
      与本次删除的模块级 `draft` 同名但不是同一个东西）。 */
:deep(.btn-del){width:24px;height:24px;padding:0;border:none;background:none;border-radius:var(--radius-sm);color:var(--t2);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
:deep(.btn-del:hover){color:var(--dan);background:var(--dan-bg)}
.rebate-section{}
.val-ok{color:var(--suc)}
.val-warn{color:var(--war)}
.val-bad{color:var(--dan)}

@media(max-width:768px){
  .toolbar{padding:var(--sp-h10) var(--sp-3);gap:var(--sp-h6)}
  .toolbar>.tb-edit-group{gap:var(--sp-h6)}
  .grid-ctl-row{gap:var(--sp-h6)}
}

/* ---- 增强：校验/选区/口径/筛选/草稿 ---- */
/* v175：出错位置醒目化 —— 红框 + 红字加粗放大 + 浅红底（三重，保证「一眼定位」）。
   ⚠️ 数量列（.qty-cell）的底色/字色来自 heatStyle 的 inline style（热力色），
   inline 优先于类选择器 ⇒ 必须 !important，否则错误格会被热力色盖住看不出异常。
   错误语义高于热力语义：先让人看见「这里错了」，再看量级。 */
.cross-tbl :deep(.cell-input.invalid), :deep(.qty-cell.invalid input), :deep(td.invalid input){border-color:var(--danger-txt) !important;box-shadow:inset 0 0 0 2px var(--danger-txt);background:var(--danger-bg) !important;color:var(--danger-txt) !important;font-weight:600;font-size:var(--fs-base)}
/* v592：边框已移除，错误态靠 inset 阴影（上面那条）+ 底色，不需要再改 border-color。
   原 `.cell-input.invalid, .cell-input:focus{border-color:var(--p)}` 一并删掉 —— 它本来就会把
   错误态的红色边框在聚焦时顶成主色（!important 才压得住），现在没有边框，这条只剩误导。 */
:deep(.range-sel){background:var(--p-bg) !important}
.cross-tbl.dragging, .cross-tbl.dragging *{user-select:none}
:deep(.fc-num.invalid), :deep(.fc-code.invalid), :deep(.fc-text.invalid){border-radius:var(--radius-sm)}
:deep(td.invalid), :deep(.qty-cell.invalid){background:var(--danger-bg) !important}
/* v219 打磨④：错误跳转/清单点击后目标格闪两下。
   ⚠️ 用 outline 而不是 background —— 背景色会跟「红框错误色 / 热力图底色 / 选区底色」
      抢同一块视觉（用户会分不清「这是刚跳到的格」还是「这格错了」）。outline 不占位、
      不影响布局，也不改背景。 */
:deep(td.flash), :deep(.qty-cell.flash){animation:cellFlash .45s ease-out 2}
@keyframes cellFlash{0%{outline:2px solid var(--p-dark);outline-offset:-2px}100%{outline-color:transparent}}
/* v756：**粘贴落点** —— 整片淡底 + 只有边界格描边（内部格不描边，否则一片格子各自圈框会糊成网格，
   看不出"这是一整块"）。配合 `pasteLandCls()`：非边界格给 `paste-land`、边界格再多一个 `edge`。
   🔴 用 `background-image` 而不是 `background`：选区（`.range-sel`，`background !important`）
      与错误格（`td.invalid`，同上）都是背景色上的，而粘贴前用户**通常先框一片**再按 Ctrl+V ⇒
      若这里也写 background，会被选区色整片顶掉，看起来像"根本没高亮"（本项目老病：判据对、优先级错）。
      linear-gradient 走的是 background-image 轴，与它们的 background-color 正交。
   🔴 不用虚线：50% 缩放下虚线会碎成点，实线仍是连续的一条（用户现场就配 50% 用）。 */
:deep(td.paste-land), :deep(.qty-cell.paste-land){
  background-image:linear-gradient(color-mix(in srgb, var(--p) 14%, transparent), color-mix(in srgb, var(--p) 14%, transparent));
}
:deep(td.paste-land.edge), :deep(.qty-cell.paste-land.edge){
  outline:2px solid var(--p);
  outline-offset:-2px;
  animation:pasteLandPulse .5s ease-out 2;
}
@keyframes pasteLandPulse{
  0%{outline-width:3px;outline-offset:-3px}
  100%{outline-width:2px;outline-offset:-2px}
}
/* v790：v786 的粘贴结果表（.paste-result-panel / .pr-*）随面板一起删除 ——
   粘贴的视觉反馈只保留 .paste-land 主色框（见上方 pasteLandPulse）。 */
/* v219 打磨②：改动记录列表 */
.undo-list{display:flex;flex-direction:column;gap:var(--sp-h2);max-height:320px;overflow-y:auto;margin:var(--sp-2) 0;border:1px solid var(--bd);border-radius:var(--radius-md)}
.undo-item{display:flex;align-items:center;gap:var(--sp-2);padding:var(--sp-h6) var(--sp-2);background:none;border:0;border-bottom:1px solid var(--bd);cursor:pointer;text-align:left;font-size:var(--fs-sm);color:var(--t1)}
.undo-item:last-child{border-bottom:0}
.undo-item:hover{background:var(--p-bg)}
.undo-idx{flex:0 0 28px;color:var(--t3);font-variant-numeric:tabular-nums;font-size:var(--fs-sm)}
.undo-label{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* 行号格标红：长表里先看见「哪一行有问题」，再落到具体格 */
:deep(.td.seq-cell.row-bad){background:var(--danger-bg);color:var(--danger-txt);font-weight:600}
:deep(.td.seq-cell.row-bad .seq-num){color:var(--danger-txt)}
.basis-toggle{display:inline-flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-sm);color:var(--t2)}
/* 表格工具行的「仅显示有报单」开关。
   v169 规格对齐：它原先自成一派（12px/400/var(--bg3) 底/10px 内边距），与同行的
   品牌、复制报单（.btn .btn-sm .btn-ghost → 13px/500/透明底/12px 内边距）肉眼可见地
   不一致（字号与字重有粗细跳变）。此处改为与 .btn-sm.btn-ghost 逐属性同值，
   使整行三种控件只有一种文字规格。注意本行是页面 scoped 样式，覆盖的是全局
   .btn-sm 的同名视觉属性，改这里等于把这一个控件的规格「归队」。 */
/* v931：本期须知入口。与 `.tb-toggle` 同高同字号，但**主色描边 + 浅主色底** ——
   它不是筛选开关（开关管"看哪些行"，它管"这期能不能报"），外形上要分得开。
   红点绝对定位挂右上角：不占位、不改按钮宽度，所以有没有红点都不影响折行。 */
.notice-btn{display:inline-flex;align-items:center;gap:var(--sp-h6);height:32px;padding:0 var(--sp-3);font-size:var(--fs-base);font-weight:500;color:var(--p-ink);background:var(--p-bg);border:1px solid var(--p-border);border-radius:var(--radius-sm);white-space:nowrap;cursor:pointer;user-select:none;flex:0 0 auto}
.notice-btn:hover{background:var(--bg2)}
/* v933：红点从「绝对定位压在胶囊右上角外面」改成「行内跟在文字后面」——
   用户 2026-11-16：「位于『本期须知』文字后方且在胶囊组件内水平居中显示」。
   旧写法 `position:absolute;top:-3px;right:-3px` 有一半悬在胶囊边框外，靠 `box-shadow:
   0 0 0 2px var(--bg1)` 假装「挖」出一圈底色；它同时受 .tb-filters 背景影响，悬浮变
   `--bg2` 时那圈底色就不对了。现在它是 inline-flex 子项，由 `align-items:center`
   自动落在胶囊的水平中线上（不贴边、不出头），也就不用再造底色。
   ⚠️ 与旧版的差别：它**占位**（点 6px + gap 6px = 按钮宽 +12px）。按钮本来就按 90px
   算过（v931 实测 1600 仍 34px、1440 仍 72px），仍在富余内；改宽度须重跑折行实测。
   ⚠️ 尺寸固定 6px 是"点"的视觉重量：再大就成了状态徽标，抢「本期不可报」的注意力。 */
.notice-btn .n-dot{flex:0 0 auto;width:6px;height:6px;border-radius:var(--radius-circle);background:var(--danger)}
.tb-toggle{display:inline-flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-base);font-weight:500;color:var(--t1);background:transparent;border:1px solid var(--bd);border-radius:var(--radius-sm);height:32px;padding:0 var(--sp-3);white-space:nowrap;cursor:pointer;user-select:none;flex:0 0 auto}
.tb-toggle:hover{background:var(--bg2)}
.tb-toggle input{width:14px;height:14px;accent-color:var(--p);cursor:pointer}
.basis-toggle select{border:1px solid var(--bd);border-radius:var(--radius-sm);padding:var(--sp-h2) var(--sp-h6);font-size:var(--fs-sm);background:var(--bg);color:var(--t1)}
/* v585：编辑态汇总行由纯文本改为「文本 + 右侧冲刺胶囊」两段（flex）。
   gap 12px 小于只读页脚的 18px：编辑态左侧文案更长，胶囊又要靠右，挤一点更不容易折行。 */
.edit-summary{margin-top:var(--sp-2);font-size:var(--fs-base);color:var(--t2);display:flex;align-items:baseline;gap:var(--sp-3);flex-wrap:wrap}
/* v604：推右交给常显容器 `.es-right`。原来 auto 挂在 `.pin-sprint` 上，而 SprintChip 根带
   `v-if="show"`（无冲刺数据时不渲染）⇒ 推手会整块消失、整行退化成左对齐（真机实测右侧空 211px）。 */
.edit-summary>.es-right{margin-left:auto;align-self:center;display:flex;align-items:center;gap:var(--sp-3);flex-wrap:nowrap}
.edit-summary b{color:var(--p-ink);font-size:var(--fs-lg)}
/* v666：改单态合计恒为全量 —— 筛选生效时把这句话明写出来（避免"保存只存筛出来的"的误解） */
.edit-summary>.es-note{font-size:var(--fs-sm);color:var(--t3)}
.link-btn{border:none;background:none;color:var(--warn-amber);text-decoration:underline;cursor:pointer;font-size:var(--fs-sm);padding:0}

/* ---- P3-P4 增强样式 ---- */
:deep(.warn-low){background:var(--danger-bg) !important}
:deep(.warn-short){background:var(--sum-bg) !important}
/* v211（P1-3）：错误角标。**左上角是格内唯一空闲位** —— 右侧垂直中线被 .name-badges 占、
   右下角被 .fill-handle 占（拖拽填充要用手势起在那里）。触屏点它即弹原因（td 的 title 要悬停，触屏没有）。
   ⚠️ z-index 取 5：**必须低于粘性列（.seq-cell / .frozen 都是 6）** ——
      否则横向滚动时，被冻结列盖住的那半张表上的角标会浮出来「飘在冻结列上面」。
   ⚠️ 尺寸压到 13×11、图标 9px：格子本身只有约 26px 高，再大就会压住输入文字的首字符。 */
:deep(.cell-err-dot){position:absolute;left:0;top:0;width:13px;height:11px;display:flex;align-items:center;justify-content:center;background:var(--danger-bg);color:var(--danger-txt);border-bottom-right-radius:6px;cursor:pointer;z-index:5;line-height:var(--lh-none)}
:deep(.cell-err-dot svg.ico){width:9px;height:9px;vertical-align:top;margin:0}
/* v598（D1）：「本次改过」角标 —— 右上角 6px 实心三角（border 三角形，零额外节点）。
   🔴 占右上角而不是左上：左上已被 `.cell-err-dot`（红底错误角标）占住，两者会叠在一起
      谁都看不清；右下是填充柄 `.fill-handle`。三处各占一角，互不遮挡。
   ⚠️ `pointer-events:none` 是硬要求 —— 角标盖在输入框右上角，能命中就会让用户
      「点那一小块点不进编辑」（而且因为只差 6px，极难判断是自己点偏了还是坏了）。 */
:deep(.cell-dirty-dot){position:absolute;right:0;top:0;width:0;height:0;border-top:6px solid var(--p);border-left:6px solid transparent;z-index:4;pointer-events:none;opacity:.9}
/* v598（C2）：跳转框。固定垂直位置在视口上方 14%（不遮住当前行），水平居中；
   z-index 高于页面浮层（--z-page-fs=1000）与表体浮层（1250 同档），避免被全屏网格压住。 */
.jump-pop{position:fixed;left:50%;top:14vh;transform:translateX(-50%);z-index:1250;display:flex;align-items:center;gap:var(--sp-2);padding:var(--sp-h10) var(--sp-3);background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-sm);box-shadow:0 14px 36px rgba(0,0,0,.18);min-width:380px;box-sizing:border-box}
.jump-ic{display:flex;align-items:center;flex:none;color:var(--t2)}
.jump-input{flex:1;min-width:190px;height:32px;padding:0 var(--sp-h10);border:1px solid var(--bd);border-radius:var(--radius-xs);background:var(--bg);color:var(--t1);font-size:var(--fs-base);outline:none;box-sizing:border-box}
.jump-input:focus{border-color:var(--p)}
/* v894：疑点标记**重做** —— 从「右上角 13×11 角标」改成「**左下角 7px 三角**」。
   为什么必须改（真机实测，期次 47 改单态）：数量格 90×19、数字**右对齐**、距右边缘仅 6px，
   而旧角标占 `right:0` 起的 13px × 上 11px ⇒ 整块压在数字上。全表 **169 个**「疑漏订」格的
   显示值正是 `0`（约 7px 宽），被 **100% 遮住** —— 用户看到的是一格"空白"配一个黄块，
   而语义恰好相反：上期有量、本期 0，这是最该被看见的格。
   为什么是左下角三角（试过并否掉的两种）：
     · ❌ 左缘圆点：视觉上离本格数字 80px、却紧贴**上一格**的数字，归属读错；
     · ❌ 左缘整高竖条：与列分隔线糊成一条，看起来像"整列有标记"而不是"这一格"；
     · ✅ 左下角三角：与本表既有的角标语言一致（`.cell-err-dot` 左上=硬错、
          `.cell-dirty-dot` 右上=本次改过、填充柄右下），且是 Excel「此格有批注」的惯例 —— 
          归属靠**格子本身**表达，不靠距离数字的远近。
   四角占用：左上=硬错、右上=改过、右下=填充柄、**左下=疑点**。
   ⚠️ `z-index:5` 必须 < 6（`.seq-cell` / `.frozen` 是 6），否则横向滚动时会浮在冻结列上方。
   ⚠️ 三角本体只有 7×7（边框画法，与 `.cell-dirty-dot` 同构），命中区用 `::after` 扩到 10×10
      —— 太小点不中；扩出来的区域仍在格子左下角，不压数字。 */
:deep(.cell-soft-dot){position:absolute;left:0;bottom:0;width:0;height:0;border-bottom:7px solid var(--sev-warn);border-right:7px solid transparent;cursor:pointer;z-index:5}
:deep(.cell-soft-dot::after){content:'';position:absolute;left:0;bottom:0;width:10px;height:10px}
/* 两档靠**实心 / 淡填**区分（同属黄系，不靠换色）：
     · soft-miss 疑漏订（少报=少赚，业务上更痛）→ 实心琥珀
     · soft-over 疑超放量（占库存/压资金）→ 同色 45%，次要
   ⚠️ 三角自身不占文字区，所以不再需要旧的「实心底 + 底色字」那套对比度处理。 */
:deep(.cell-soft-dot.soft-over){opacity:.45}
/* v894：疑漏订格的**数字本身**也变琥珀加粗。
   理由：标记只说"有疑点"，而 0 与其它 0 的区别在数字上 —— 这一格是「上期有量、本期 0」。
   彩色的 0 让用户不依赖标记也能扫出来；万一标记被关掉（右键菜单可关）语义也不丢。
   ⚠️ 颜色用 `--sev-warn`（浅色 #AE4F08 / 深色 #e2b274，两档都是**文字色**口径，
      对比度 4.77:1），不要拿它当底色再叠白字。 */
:deep(.qty-cell.cell-soft-miss .cell-input){color:var(--sev-warn);font-weight:600}
:deep(.name-badges){position:absolute;right:4px;top:50%;transform:translateY(-50%);display:flex;align-items:center;gap:var(--sp-h2);pointer-events:none}
.name-badges :deep(>span){margin-left:0;pointer-events:auto}
/* v613：「待上架」角标。沿用 v606 那条纪律 —— 格内行内控件的尺寸必须自己钉死，
   否则它会按基线/默认行高把 21px 数据行顶高（`.btn-del` 30×30 就是这么把表撑到 31px 的）。 */
:deep(.listadd-badge){display:inline-flex;align-items:center;justify-content:center;height:14px;line-height:var(--lh-none);padding:0 var(--sp-1);border-radius:var(--radius-2xs);background:var(--p-bg);color:var(--p-ink);font-size:var(--fs-xs);white-space:nowrap;vertical-align:middle}
/* v614：撤下角标 —— 与上架角标同尺寸（14 高 / 10 号字），只换配色，避免行内出现两种高度 */
:deep(.listdel-badge){display:inline-flex;align-items:center;justify-content:center;height:14px;line-height:var(--lh-none);padding:0 var(--sp-1);border-radius:var(--radius-2xs);background:var(--danger-bg);color:var(--danger-txt);font-size:var(--fs-xs);white-space:nowrap;vertical-align:middle}
:deep(.warn-badge){display:inline-block;margin-left:3px;font-size:var(--fs-xs);color:var(--danger-txt);vertical-align:middle}
:deep(.warn-badge.short){color:var(--warn-amber)}
:deep(.diff-chg){outline:2px solid var(--p);outline-offset:-2px}
:deep(.mini-btn){margin-left:var(--sp-1);font-size:var(--fs-xs);padding:1px var(--sp-h6);border:1px solid var(--p);color:var(--p-ink);background:transparent;border-radius:var(--radius-sm);cursor:pointer}
/* v606：编辑表里所有「格内的行内控件」都必须 ≤ `--fc-cell`，否则它们会按基线把行盒顶高
   （同 `.btn-del` 那个坑）。这里把「采纳」压到 16px 内容高并改中线对齐。 */
:deep(.edit-tbl .mini-btn){display:inline-flex;align-items:center;justify-content:center;height:16px;line-height:var(--lh-none);padding:0 5px;font-size:var(--fs-xs);vertical-align:middle}
:deep(.mini-btn:disabled){opacity:.4;cursor:default}
:deep(.suggest){color:var(--p-ink);font-weight:500}
/* v662：建议为 0 但到货前会断货 —— 显示缺口，别让「0」看着像"不用管" */
:deep(.sg-gap){color:var(--dan);font-size:var(--fs-xs);font-weight:600;cursor:help}
:deep(.delta.up){color:var(--suc)}
:deep(.delta.down){color:var(--danger-txt)}
:deep(.spark-td){text-align:center}
/* v367：`.spark-th` 此前**全仓无定义** —— 它靠 `<th>` 的浏览器默认对齐（center）**碰巧**
   与数据格 `.spark-td`（居中，内嵌 svg 折线）对齐；而 `.cross-tbl thead th` 并未声明对齐，
   一旦哪天给它加了 text-align，趋势列表头就会与数据格错位。
   补一条显式声明（与 `.qty-th` / `.seq-th` 同款），视觉零变化。 */
.spark-th{text-align:center}
:deep(.spark-td .muted){color:var(--t3);font-size:var(--fs-xs)}
/* v873（方案二「结果条」）：数值 600、标签 500，读起来是「结果」而不是又一排数据。 */
.foot-row :deep( td){background:var(--bg4);font-weight:600}
:deep(.foot-row td.frozen){background:var(--bg4);z-index:6;font-weight:500}
.grp-btn{display:inline-flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-sm);padding:5px var(--sp-3);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t1);cursor:pointer;white-space:nowrap;text-align:left}
.grp-btn:hover{border-color:var(--p)}
.grp-btn.on{background:var(--p-solid);color:#fff;border-color:transparent}
.grp-btn.danger{color:var(--dan);border-color:rgba(var(--dan-rgb),.4)}
.grp-btn.danger:hover{border-color:var(--dan)}
.grp-row{display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2);padding:var(--sp-2) var(--sp-h10);background:var(--bg2);border:0.5px solid var(--bd);border-radius:var(--radius-md)}
.batch-panel{display:flex;gap:var(--sp-2);align-items:center;flex-wrap:wrap;margin-top:var(--sp-2);padding:var(--sp-2) var(--sp-h10);background:var(--bg3);border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.batch-val{width:84px;border:1px solid var(--bd);border-radius:var(--radius-sm);padding:var(--sp-1) var(--sp-h6);font-size:var(--fs-sm);background:var(--bg);color:var(--t1)}
.snap-bar{display:flex;gap:var(--sp-h6);flex-wrap:wrap;align-items:center;margin-top:var(--sp-2);font-size:var(--fs-sm)}
.recipe-panel{display:flex;gap:var(--sp-h10);flex-wrap:wrap;align-items:center;margin-top:var(--sp-2);padding:var(--sp-2) var(--sp-h10);background:var(--bg2);border:1px solid var(--bd);border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.recipe-panel>span{display:inline-flex;align-items:center;gap:var(--sp-1);color:var(--t2)}
.recipe-val{width:64px;border:1px solid var(--bd);border-radius:var(--radius-sm);padding:3px var(--sp-h6);font-size:var(--fs-sm);background:var(--bg);color:var(--t1)}
:deep(.loss-badge){cursor:help;font-size:var(--fs-xs);margin-left:var(--sp-h2)}
.loss-badge.risk{color:var(--sev-risk)}
.loss-badge.watch{color:var(--sev-warn)}
:deep(.note-badge){cursor:pointer;font-size:var(--fs-xs);margin-left:var(--sp-h2);opacity:.65}
:deep(.note-badge:hover){opacity:1}
:deep(.moq-below){background:var(--sev-risk-bg);color:var(--sev-risk);font-weight:500}
.info-panel{margin-top:var(--sp-h10);padding:var(--sp-h10) var(--sp-3);background:var(--bg2);border:1px solid var(--bd);border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.info-panel .panel-hd{display:flex;align-items:center;gap:var(--sp-2);margin-bottom:var(--sp-h6)}
.info-panel .imp-x{margin-left:auto;border:none;background:none;cursor:pointer;color:var(--t2);font-size:var(--fs-md);line-height:var(--lh-none)}
/* v591：前端构建号（很淡，只在需要核对版本时才被看到） */
.hg-build{margin-left:var(--sp-h6);font-size:var(--fs-xs);color:var(--t3,var(--t2));opacity:.7;user-select:text}
/* v174：查错结果面板 —— 上排是「按原因分组」的总览（点一下只看该类），
   下面是逐条明细，每条自带「第几行 · 商品 · 列」，点一条跳到那一格。 */
.err-grps{display:flex;flex-wrap:wrap;gap:var(--sp-h6);margin:var(--sp-h2) 0 var(--sp-2)}
.err-grp{border:1px solid var(--bd);background:var(--bg);color:var(--t2);border-radius:var(--radius-pill);padding:var(--sp-h2) 9px;font-size:var(--fs-sm);line-height:var(--lh-normal);cursor:pointer}
.err-grp:hover{border-color:var(--p);color:var(--t1)}
.err-grp.on{border-color:var(--p);background:var(--p-bg);color:var(--p-ink);font-weight:600}
.err-list-wrap{max-height:240px;overflow:auto}
.err-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
.err-list li{display:flex;gap:var(--sp-h10);align-items:baseline;padding:3px var(--sp-2);border-radius:var(--radius-sm);cursor:pointer;line-height:var(--lh-normal)}
.err-list li:hover{background:color-mix(in srgb,var(--p) 12%,transparent)}
/* 位置列封顶 + 省略号：客户名/商品名可能很长，不封会把面板撑出横向滚动条 */
.err-loc{flex:none;max-width:52%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--t2)}
.err-why{color:var(--danger-txt);font-weight:600}
.err-more{margin-top:var(--sp-h6);color:var(--t2)}
/* v219 打磨⑤：查错面板的一键修复条 + 修复预览弹窗 */
.err-fixbar{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;margin:0 0 var(--sp-2)}
.err-fixhint{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal)}
.fix-mask{position:fixed;inset:0;background:rgba(15,23,42,.42);z-index:var(--z-mask);display:flex;align-items:center;justify-content:center;padding:var(--sp-5)}
.fix-dlg{width:min(720px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-md);box-shadow:var(--shadow-lg);overflow:hidden}
.fix-hd{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-h10);padding:var(--sp-3) var(--sp-4);border-bottom:1px solid var(--bd);font-size:var(--fs-base)}
.fix-tip{margin:0;padding:var(--sp-h10) var(--sp-4);font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);background:var(--bg2)}
.fix-list-wrap{flex:1 1 auto;overflow:auto;padding:var(--sp-h6) var(--sp-h10)}
.fix-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
.fix-list li{display:flex;gap:var(--sp-h10);align-items:baseline;padding:5px var(--sp-2);border-radius:var(--radius-sm);line-height:var(--lh-normal);font-size:var(--fs-sm)}
.fix-list li:nth-child(odd){background:var(--bg2)}
.fix-loc{flex:none;max-width:46%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--t2)}
.fix-chg{flex:none;font-variant-numeric:tabular-nums}
.fix-old{color:var(--t3)}
.fix-new{color:var(--p-ink)}
.fix-how{flex:1 1 auto;color:var(--t2);font-size:var(--fs-sm);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fix-ft{display:flex;align-items:center;gap:var(--sp-h10);padding:var(--sp-3) var(--sp-4);border-top:1px solid var(--bd)}
.fix-rest{flex:1 1 auto;font-size:var(--fs-sm);color:var(--dan)}
.fix-ft .btn:first-of-type{margin-left:auto}
/* v219 打磨⑥：数量上限入口与编辑弹窗 */
.err-rulebtn{margin-left:auto;border:1px dashed var(--bd);background:none;color:var(--t2);border-radius:var(--radius-pill);padding:var(--sp-h2) 9px;font-size:var(--fs-sm);line-height:var(--lh-normal);cursor:pointer;white-space:nowrap}
.err-rulebtn:hover{border-color:var(--p);color:var(--p-ink)}
.rule-dlg{width:min(420px,94vw)}
.rule-body{padding:var(--sp-4) var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-2)}
.rule-label{font-size:var(--fs-sm);color:var(--t2)}
.rule-input{border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);padding:var(--sp-h6) var(--sp-h10);font-size:var(--fs-base);font-variant-numeric:tabular-nums;outline:none}
.rule-input:focus{border-color:var(--p)}
.rule-hint{font-size:var(--fs-sm);color:var(--t2)}
.err-empty{color:var(--t2)}
.push-list,.health-list{margin:0;padding-left:var(--sp-5);line-height:var(--lh-loose)}
.health-list li{cursor:pointer;display:flex;align-items:center;gap:var(--sp-h6)}
.health-list li:hover{text-decoration:underline}
.sev-risk{color:var(--sev-risk)}.sev-warn{color:var(--sev-warn)}.sev-info{color:var(--sev-info)}
.sev-dot{width:7px;height:7px;border-radius:var(--radius-circle);flex:none;display:inline-block}
.sev-risk .sev-dot{background:var(--sev-risk)}.sev-warn .sev-dot{background:var(--sev-warn)}.sev-info .sev-dot{background:var(--sev-info)}
/* v166 修改日志面板：已从编辑态网格区搬到工具栏正下方，成为 .page 的直属元素（不再是卡片内
   的次级面板），故按 .card 的外观给（白底 / 同半径 / 同边框），免得与其它卡片割裂。 */
.audit-log-panel{margin:0 0 var(--sp-4);padding:var(--sp-4) var(--sp-4);background:var(--bg);border:1px solid var(--border-subtle);border-radius:var(--radius-lg)}
/* 后端每期最多留 200 条 → 列表内部滚动，别把汇总表整张顶出屏幕 */
.audit-log-panel .at-log{max-height:300px;overflow:auto;padding-right:var(--sp-1)}
/* v166 修改日志：每条是「时间 · 修改人 · 动作 · 明细」，文字长需换行，故不复用 .health-list
   的「单行 flex 且 hover 下划线」范式——那里隐含着"这一条可以点"，而留痕条只是展示。 */
.at-log li{cursor:default;display:block;line-height:var(--lh-loose)}
.at-log li:hover{text-decoration:none}
.at-log .sev-dot{margin-right:var(--sp-h6);vertical-align:middle}
.at-time{color:var(--t3);font-variant-numeric:tabular-nums}
.at-who{color:var(--t1)}
.at-act{color:var(--t2)}
.at-global{margin-top:var(--sp-2);border-top:1px dashed var(--bd);padding-top:var(--sp-2)}
.at-global-hd{display:flex;align-items:center;gap:var(--sp-h6);border:none;background:none;cursor:pointer;color:var(--t2);font-size:var(--fs-sm);padding:0;margin-bottom:var(--sp-1)}
.at-global-hd:hover{color:var(--t1)}
/* v605：`.es-pager / .pg-btn / .pg-info` 随分页控件一起删除（页脚右侧现在只有冲刺胶囊 + 快捷键）。 */
/* P8/P9/P10 新增强样式 */
:deep(.rt-badge){cursor:help;font-size:var(--fs-xs);margin-left:var(--sp-h2)}
.rt-badge.stockout{color:var(--sev-risk)}:deep(.rt-badge.low){color:var(--sev-warn)}.rt-badge.expiry{color:var(--sev-info)}.rt-badge.expired{color:var(--sev-expired)}
.book-area{width:100%;box-sizing:border-box;font-family:inherit;font-size:var(--fs-sm);line-height:var(--lh-normal);padding:var(--sp-2);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);resize:vertical;margin-top:var(--sp-1)}
.acc-tbl{margin-top:var(--sp-h6);font-size:var(--fs-sm)}
:deep(.acc-tbl td.num), :deep(.acc-tbl th.num){text-align:right}
.sub-bar{display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-1)}
.tag.st-draft{background:var(--st-draft-bg);color:var(--st-draft-txt)}.tag.st-submitted{background:var(--st-submitted-bg);color:var(--st-submitted-txt)}
.tag.st-approved{background:var(--st-approved-bg);color:var(--st-approved-txt)}.tag.st-rejected{background:var(--st-rejected-bg);color:var(--st-rejected-txt)}.tag.st-revised{background:var(--st-revised-bg);color:var(--st-revised-txt)}
.tmpl-form{display:flex;gap:var(--sp-h6);flex-wrap:wrap;margin-top:var(--sp-2);align-items:center}
.tmpl-form .input{width:auto;flex:1;min-width:120px}
.bi-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:var(--sp-h10);margin-top:var(--sp-h6)}
.bi-card{background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-sm);padding:var(--sp-h10);text-align:center}
.bi-num{font-size:var(--fs-xl);font-weight:600;color:var(--p-ink)}
.bi-num.warn{color:var(--sev-risk)}
.bi-lbl{font-size:var(--fs-xs);color:var(--t2);margin-top:var(--sp-h2)}
/* P11-P13 第四轮增强样式 */
/* v576：删掉品名旁的「缺批次/到期」三角角标（入口统一收在「补录批次资料」按钮 + 商品详情） */
.gap-form{display:flex;gap:var(--sp-h6);align-items:center;margin-top:var(--sp-1);flex-wrap:wrap}
.rolling-chips{display:flex;gap:var(--sp-h6);flex-wrap:wrap;margin-top:var(--sp-h6)}
.rolling-chips .on{background:var(--p-solid);color:#fff;border-color:transparent}
.var-cat{margin-top:var(--sp-2);border-top:1px dashed var(--bd);padding-top:var(--sp-h6)}
.var-cat-hd{font-size:var(--fs-sm);font-weight:600;color:var(--t1);margin-bottom:var(--sp-1)}
.nl-row{display:flex;gap:var(--sp-2);align-items:center;margin-top:var(--sp-h6)}
/* P14-P16 第五轮增强样式 */
:deep(.hs-badge){cursor:help;font-size:var(--fs-xs);margin-left:var(--sp-h2);color:var(--info-blue)}
.mini-form{display:flex;gap:var(--sp-h6);align-items:center;margin-top:var(--sp-h6);flex-wrap:wrap}
.mini-form .input{flex:1;min-width:90px}
.mini-msg{margin-top:var(--sp-h6);font-size:var(--fs-sm);color:var(--ok-green)}
.heal-row{border:1px solid var(--bd);border-radius:var(--radius-sm);padding:var(--sp-2) var(--sp-h10);margin-top:var(--sp-2);background:var(--bg)}
.heal-row.risk{border-left:3px solid var(--sev-risk)}
.heal-row.warn{border-left:3px solid var(--sev-warn)}
@media print{
  body *{visibility:hidden}
  .table-wrap,.table-wrap *{visibility:visible}
  .table-wrap{position:absolute;left:0;top:0;width:100%;overflow:visible}
  .edit-tbl{width:100%}
  .batch-panel,.snap-bar,.edit-hint,.col-config-bar,.draft-banner,.ctx-menu,.ctx-overlay,.sel-stat{display:none !important}
}
/* Q9：编辑态新增行标识（左侧品牌色竖条 + 轻微底色，保存后随 _new 清除） */
.cross-tbl.edit-tbl :deep( tbody tr.new-row > td), .edit-tbl :deep( tbody tr.new-row > td){box-shadow:inset 3px 0 0 var(--p);background:color-mix(in srgb,var(--p) 9%,var(--bg))}
/* 列选中 × 新增行：两者同屏并存 —— 新增行的左侧 3px 竖条特异性(0,3,3)高于 .sel-col(0,2,1)，
   若不显式合并，选中任意列时新增行的整条列高亮会被顶掉。此处左条(3px)+右线+覆盖一次写全。 */
:deep(.cross-tbl.edit-tbl tbody tr.new-row > td.sel-col), :deep(.edit-tbl tbody tr.new-row > td.sel-col){box-shadow:inset 3px 0 0 var(--p),inset -1px 0 0 var(--p-border),inset 0 0 0 100vmax var(--p-bg)}
.cross-tbl.edit-tbl :deep( tbody tr.new-row:hover > td), .edit-tbl :deep( tbody tr.new-row:hover > td){background:color-mix(in srgb,var(--p) 14%,var(--bg))}
/* Q14：草稿恢复范围说明条 */
.draft-banner{margin:var(--sp-h6) 0;padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);background:color-mix(in srgb,var(--war) 14%,var(--bg));color:var(--t1);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.draft-banner .link-btn{margin-left:var(--sp-1)}
/* Q27/Q28：保存失败分流条 + 重试入口 */
.save-fail-banner{margin:var(--sp-h6) 0;padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);background:color-mix(in srgb,var(--dan) 14%,var(--bg));color:var(--t1);font-size:var(--fs-sm);display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center}
/* v756：授权改单提示条（期次已关闭/已截止，但你在 v305 通道里改单）。
   🔴 用**主色**而不是警示黄/错误红 —— 这条横幅说的是「**允许**你做这件事」，不是出了问题。
      用 --war/--dan 会让用户以为自己操作违法，反而不敢改（本项目反复强调"文案要给出路、不要制造恐慌"）。
   同款底色写法对齐 .draft-banner（color-mix 掺底色，明暗模式下都不会糊成一片）。 */
.closed-edit-bar{margin:var(--sp-h6) 0;padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);background:color-mix(in srgb,var(--p) 10%,var(--bg));border-left:3px solid var(--p);color:var(--t1);font-size:var(--fs-sm);line-height:var(--lh-normal);display:flex;align-items:flex-start;gap:var(--sp-h6);flex:0 0 auto}
.closed-edit-bar svg{flex:0 0 auto;margin-top:1px;color:var(--p)}
.closed-edit-bar b{font-weight:600}
.save-fail-banner .sf-partial{color:var(--war);font-weight:600}
.save-fail-banner .sf-msg{color:var(--t2)}
.save-fail-banner .sf-time{color:var(--t2);opacity:.7}
/* Q28：快捷键说明面板 —— v603 已整块迁进 `components/forecast/KbdHelp.vue`
   （原 `.kbd-help` / `.kbd-grid` 两条规则随之删除：入口不在本页 DOM 里了，留着就是死 CSS）。 */

:deep(.panel-hd svg.ico){width:16px;height:16px;vertical-align:-3px;margin-right:5px}
/* ---- emoji → Icon 组件后的尺寸/对齐统一（设计规范：只用线性 SVG，不用 emoji） ---- */
:deep(.ico){vertical-align:middle}
:deep(.btn svg.ico){width:14px;height:14px;vertical-align:-2px;margin-right:var(--sp-1)}
:deep(.btn-primary svg.ico), :deep(.btn-ghost svg.ico){vertical-align:-2px}
:deep(.rop svg.ico){width:14px;height:14px;vertical-align:middle}
:deep(.grp-toggle svg.ico), :deep(.exp-chev svg.ico){width:14px;height:14px;vertical-align:middle}
:deep(.name-badges svg.ico){width:12px;height:12px;vertical-align:middle;margin-left:var(--sp-h2)}
:deep(.filter-chip .chip-x svg.ico){width:12px;height:12px;vertical-align:middle}
:deep(.empty-ico svg.ico){width:40px;height:40px;opacity:.35}
:deep(.ctx-menu button svg.ico){width:14px;height:14px;vertical-align:-2px;margin-right:var(--sp-h6)}
:deep(.link-btn svg.ico){width:14px;height:14px;vertical-align:-2px}
/* v215 商品名候选面板 —— 配色/圆角/阴影沿用 `.ctx-menu`（同一套浮层观感）。
   🔴 z-index 取 1101+：与 `.tb-pop-panel` 同级但更高，保证盖在工具栏浮层之上；
      又远低于全屏遮罩层（950 那条是表格内的），不会压住真正的模态。
   ⚠️ `position:fixed` + Teleport to body：表格有 overflow 容器与 sticky 表头，
      浮层留在单元格里会被裁掉。 */
.name-sug-pop{position:fixed;z-index:var(--z-sug-pop);background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-md);box-shadow:var(--shadow-lg);padding:var(--sp-1);max-height:220px;overflow-y:auto;font-size:var(--fs-sm)}
.ns-item{display:flex;align-items:center;gap:var(--sp-2);padding:5px var(--sp-2);border-radius:var(--radius-sm);cursor:pointer;white-space:nowrap}
.ns-item.on{background:var(--p-bg);color:var(--p-ink)}
.ns-name{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;font-weight:500}
.ns-spec{flex:0 0 auto;color:var(--t3);font-size:var(--fs-sm)}
.ns-code{flex:0 0 auto;color:var(--t3);font-size:var(--fs-sm);font-variant-numeric:tabular-nums}
.st-dot{display:inline-block;width:8px;height:8px;border-radius:var(--radius-circle);background:var(--dan);margin-right:5px;vertical-align:middle}
:deep(.sort-ind svg.ico){width:12px;height:12px;vertical-align:middle;margin-left:3px}
:deep(.zb-btn svg.ico){width:14px;height:14px;vertical-align:middle}
/* 品牌筛选下拉 + 期次复制弹窗 */
.brand-pop{min-width:240px;max-height:62vh;overflow:auto}
.brand-pop .bp-head{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-2);font-weight:600;color:var(--t1)}
/* v671：头部里现在装着「全选三态框 + 清空链接」⇒ 必须 align-items:center，
   否则 13px 的复选框与 12px 的链接文字基线对不齐（看着像错位）。 */
.brand-pop .bp-acts{display:flex;align-items:center;gap:var(--sp-h6)}
/* v709：「全选」原本是一颗 13px 裸复选框 —— 功能早就有，但夹在 12px 灰字标题和「清空」
   链接之间完全不成形，用户反馈「现在只有清空按钮」。⇒ 包一层 label 挂文字，让它长得像
   一个能点的控件（点文字也能勾选，label 原生行为）。
   ⛔ 不改 components/SelectAllCheckbox.vue —— 那是全站唯一源，加文字会把库存三张单据、
      商品档案、调拨面板的裸框全部变样，那里横向空间本来就紧。
   文字随三态切换（全选/取消全选），与右侧「清空」职责区分：全选 = 勾满所有候选，
   清空 = 一个都不勾（两者在「不勾 = 不过滤」口径下都显示全部行，但按钮角标不同）。 */
.brand-pop .bp-selall{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;
  font-size:var(--fs-sm);font-weight:400;color:var(--t2);cursor:pointer;user-select:none;
  white-space:nowrap;padding:var(--sp-h2) 5px;border-radius:var(--radius-xs);transition:background-color var(--dur-base),color var(--dur-base)}
.brand-pop .bp-selall:hover{background:var(--bg2);color:var(--p-ink)}
.brand-pop .bp-selall.is-off{cursor:not-allowed;color:var(--t3);opacity:.55}
.brand-pop .bp-selall.is-off:hover{background:none;color:var(--t3)}
/* 🔴 v709b：这里必须是 `line-height: normal`，**不能**写数值、更不能 `line-height: 1`。
   实测（1440×900，Chrome）文字渲染中心与右侧「清空」的差：
     line-height:1(12px) → 偏高 0.5px  ← 用户肉眼报「全选和清空没有对齐」
     line-height:14px / 16px / 18px → 偏高 0.5px
     line-height:19.2px（继承值）→ 偏低 0.31px
     **normal → 0.00px**（与「清空」的 computed 值同为 `normal`、同 12px 字号 ⇒ 行盒同源）
   ⇒ 跟邻居用**同一个关键字**，不去猜数值；显式写 normal 是因为不写会继承到 19.2px。 */
.brand-pop .bp-selall span{line-height:normal}
.brand-pop .bp-list{display:flex;flex-direction:column;gap:var(--sp-1);max-height:42vh;overflow:auto;padding:var(--sp-h2) 0}
.brand-pop .bp-item{display:flex;align-items:center;gap:var(--sp-2);font-size:var(--fs-base);color:var(--t1);cursor:pointer;padding:var(--sp-h2) var(--sp-h2)}
.brand-pop .bp-item:hover{background:var(--bg2)}
.brand-pop .bp-empty{color:var(--t3);font-size:var(--fs-sm);margin:var(--sp-1) 0}
.brand-pop .bp-tip{font-size:var(--fs-sm);color:var(--t3);margin:0;line-height:var(--lh-normal)}
/* v616：到货周期面板 —— 每档右侧的行数（「+3天 18」才是今天要下多少 SKU，是这个控件的核心信息）；
   未设置档的告警用 danger 色，因为它代表「这批商品不会出现在任何 +N 筛选里」= 漏单风险。 */
.brand-pop .bp-item .bp-n{margin-left:auto;font-variant-numeric:tabular-nums;font-size:var(--fs-sm);color:var(--t3);padding-left:var(--sp-h10)}
.brand-pop .bp-tip.warn{color:var(--danger-txt)}
/* ⚠️ max-width 必写：.tb-pop-panel 是 shrink-to-fit，长 tip 的 max-content 会把面板撑开
   （实测 487px，而旁边品牌面板只有 240px）。与 .addcol-pop 同一条纪律。 */
/* v616 补：`.brand-pop` 是 shrink-to-fit，长 tip 会把面板撑到 487px（超出工具栏，右侧被切）。
   v617 曾在这里塞「按品牌批量设置周期」入口行，v618 已撤（粒度错，见下方 .cb-* 注释）。 */

/* ===================== v618：批量设置到货周期（Modal 内容） =====================
   主语是**勾选的行**（v617 的按品牌版已废除）。三块信息按「确认 → 输入 → 后果」排：
   勾了什么 → 设成几天 → 会改几个。字色只用 t1/t2/t3 三档，不用装饰色。 */
.cb-lead{margin:0 0 var(--sp-h10);font-size:var(--fs-base);line-height:var(--lh-normal);color:var(--t1)}
.cb-lead b{color:var(--t1);font-weight:600}
.cb-note{margin:var(--sp-2) 0 0;font-size:var(--fs-sm);line-height:var(--lh-normal);color:var(--warn-amber)}
.cb-note b{font-weight:600}
/* 勾选摘要：左标签定宽 62px ⇒ 三行值左边界对齐（不是每行各排各的） */
.rc-picked{display:flex;flex-direction:column;gap:var(--sp-h6);padding:var(--sp-h10) var(--sp-3);
  border-radius:var(--radius-sm);background:var(--bg2);border:1px solid var(--border-subtle)}
.rc-line{display:flex;align-items:flex-start;gap:var(--sp-2);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.rc-k{flex:none;width:62px;color:var(--t3)}
.rc-v{flex:1;min-width:0;color:var(--t1)}
.rc-v b{font-variant-numeric:tabular-nums}
.rc-dist{display:flex;flex-wrap:wrap}
.rc-none{color:var(--t3)}
.cb-chip{display:inline-block;margin:1px var(--sp-h6) 1px 0;padding:1px var(--sp-h6);border-radius:var(--radius-2xs);
  background:var(--bg3);color:var(--t2);font-size:var(--fs-sm);font-variant-numeric:tabular-nums;white-space:nowrap}
.cb-chip.unset{background:var(--warn-amber-bg);color:var(--warn-amber)}
/* 设置行：标签 + 输入 + 说明同基线；窄屏说明自然折到下一行 */
.rc-set{display:flex;align-items:center;gap:var(--sp-h10);margin-top:var(--sp-4);flex-wrap:wrap}
.rc-lb{font-size:var(--fs-base);color:var(--t2)}
.rc-hint{font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-tight)}
.rc-hint b{color:var(--t2);font-weight:600}
/* v673：批量设置下单日 —— 「统一设为」规则组 + 两个子输入（每周几 / 每月几号）。
   几何与同行基准同构（32 高 / 13 字 / 1px 边 / radius-sm），不另立一套外观（v599 纪律）。 */
.rc-set-col{flex-direction:column;align-items:stretch;gap:var(--sp-2)}
.ord-modes{display:flex;flex-wrap:wrap;gap:var(--sp-h10)}
.ord-mode{display:inline-flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-base);color:var(--t1);
  cursor:pointer;user-select:none;height:32px;padding:0 var(--sp-3);border:1px solid var(--bd);
  border-radius:var(--radius-sm);background:transparent}
.ord-mode:hover{background:var(--bg2)}
.ord-mode input{width:14px;height:14px;accent-color:var(--p);cursor:pointer}
.ord-sub{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;width:100%}
.ord-wd{display:inline-flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-base);color:var(--t1);cursor:pointer;white-space:nowrap}
.ord-wd input{width:14px;height:14px;accent-color:var(--p);cursor:pointer}
/* 每月几号是**文字输入**（3、7、11…），故覆盖 .cb-input 的 74px 右对齐 —— 那是给「天数」用的 */
.ord-sub input.cb-input{width:100%;max-width:380px;text-align:left;padding:0 var(--sp-h10);height:32px}
.ord-preview{margin:var(--sp-h2) 0 0;font-size:var(--fs-sm);color:var(--t2)}
.ord-preview b{color:var(--p-ink);font-weight:600}
.cb-in-wrap{position:relative;display:inline-block}
/* 单位「天」常驻在框内右侧（不是 placeholder）—— 填了数字也还看得见单位；
   补 20px 右内边距给这俩字腾位置，否则值会压在它上面。 */
.cb-input{width:74px;height:28px;padding:0 var(--sp-5) 0 var(--sp-2);box-sizing:border-box;border:1px solid var(--bd);
  border-radius:var(--radius-sm);background:var(--bg);color:var(--t1);font-size:var(--fs-base);font-family:inherit;
  text-align:right;font-variant-numeric:tabular-nums}
/* 弹窗里只有一个输入框 ⇒ 给到与 btn-sm 同高的 32px（v599：同行控件必须同构，
   不能比旁边的「应用」按钮矮一档）。 */
.cb-input-lg{width:92px;height:32px;font-size:var(--fs-md)}
.cb-input:focus{border-color:var(--p-dark)}
/* 非法输入只改边框 + 底纹（不塞问号）：footer 已用红字说明"哪里不对、该填什么"，
   再挂个 ? 属于同一状态说两遍（v608 教训），还会顶出宽度。 */
.cb-input.bad{border-color:var(--danger-txt);background:color-mix(in srgb,var(--dan) 8%,var(--bg))}
.cb-in-unit{position:absolute;right:7px;top:50%;transform:translateY(-50%);font-style:normal;
  font-size:var(--fs-xs);line-height:var(--lh-none);color:var(--t3);pointer-events:none}
.cb-sum{margin-right:auto;align-self:center;font-size:var(--fs-sm);color:var(--t3)}
.cb-sum.warn{color:var(--danger-txt)}
/* v170：工具行「新增客户」弹层（承接表头撤下的那一格；外壳复用 .tb-pop-panel）
   ⚠️ max-width 必写：.tb-pop-panel 是 flex column 的 shrink-to-fit，缺它时长 tip 的
   max-content 会把面板撑到 700px+（真机实测 707.7px，而旁边的品牌面板只有 240px）。 */
.addcol-pop{min-width:264px;max-width:320px}
.addcol-pop .ac-head{font-weight:600;color:var(--t1);font-size:var(--fs-base)}
.addcol-pop .ac-row{display:flex;gap:var(--sp-h6);align-items:center}
.addcol-pop .ac-input{flex:1;min-width:0;height:32px;padding:0 var(--sp-h10);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg3);color:var(--t1);font-size:var(--fs-base);font-family:inherit}
.addcol-pop .ac-input:focus{border-color:var(--p-dark);background:var(--bg)}
.addcol-pop .ac-tip{font-size:var(--fs-sm);color:var(--t3);margin:0;line-height:var(--lh-normal)}
.copy-pop{min-width:246px;max-width:320px}
.copy-pop .cp-title{font-weight:600;color:var(--t1);font-size:var(--fs-base)}
.copy-pop .cp-title-sub{font-weight:400;color:var(--t3);font-size:var(--fs-sm)}
.copy-pop .cp-tip{font-size:var(--fs-sm);color:var(--t3);margin:var(--sp-h2) 0 0;line-height:var(--lh-normal)}
.copy-pop .cp-tip.ok{color:var(--t2);margin-top:var(--sp-h6)}
.copy-pop .cp-tip.ok b{color:var(--p-ink)}
.copy-pop .cp-unit-btns{display:flex;gap:var(--sp-h6);margin-top:var(--sp-2)}
.copy-pop .cp-act{flex:1;display:flex;align-items:center;justify-content:center;gap:5px;padding:var(--sp-1) var(--sp-h6)}
.copy-pop .cp-act:disabled{opacity:.45;cursor:not-allowed}
.copy-pop .cp-empty{font-size:var(--fs-sm);color:var(--t3);margin:var(--sp-2) 0 0;text-align:center}
/* ── v1021：快捷复制报单（清单驱动模态框）──────────────────────────────────────
   居中模态，不是贴按钮的弹层：清单要一眼看全「今天要下几单」，贴按钮会被表格挤到角落。
   层级用页面级模态那两档（遮罩 1125 / 本体 1130），压过工具栏弹层与全屏层。
   颜色全部走既有语义变量，深浅色自适应；不新增任何色值。 */
.qc-overlay{position:fixed;inset:0;z-index:var(--z-page-modal-overlay);background:rgba(0,0,0,.38);display:flex;align-items:center;justify-content:center;padding:var(--sp-4)}
.qc-modal{width:min(760px,calc(100vw - 32px));max-height:calc(100vh - 64px);display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-lg);box-shadow:var(--shadow-lg);overflow:hidden}
.qc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--sp-3);padding:var(--sp-3) var(--sp-4) var(--sp-2)}
.qc-title{font-size:var(--fs-lg);font-weight:600;color:var(--t1)}
.qc-title-sub{font-weight:400;color:var(--t3);font-size:var(--fs-sm)}
.qc-sub{font-size:var(--fs-sm);color:var(--t2);margin-top:var(--sp-h6)}
.qc-sub b{color:var(--t1);font-weight:600}
.qc-x{flex:none;border:none;background:transparent;color:var(--t3);cursor:pointer;padding:var(--sp-h6);border-radius:var(--radius-sm);line-height:0}
.qc-x:hover{background:var(--bg2);color:var(--t1)}
/* v1028（2026-12-17，用户拍板）：今天 vs 本期报单窗口 校验条。
   🔴 只提示不拦 —— 窗口外补单是合法操作，样式必须是「提醒」而不是「报错」。
   🔴 琥珀色与 `.qc-card.warn`（缺项单）**刻意同色系但不同形态**：那条是「档案没填全」，
      这条是「时间不在窗口内」，两件事不能混；这里用整条底色 + 图标，卡片那条用边框 + 左侧色条。
   ⚠️ 文案可换行（长句），故 align-items:flex-start + 图标不压缩。 */
.qc-winwarn{display:flex;align-items:flex-start;gap:var(--sp-2);margin:0 var(--sp-4) var(--sp-2);padding:var(--sp-2) var(--sp-3);border:1px solid var(--warn-amber);border-radius:var(--radius-md);background:var(--warn-amber-bg);color:var(--warn-amber);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.qc-winwarn-ic{flex:none;margin-top:var(--sp-h2)}
.qc-bar{display:flex;align-items:center;gap:var(--sp-2);padding:0 var(--sp-4) var(--sp-3);border-bottom:1px solid var(--bd)}
.qc-chip{flex:none;font-size:var(--fs-sm);padding:var(--sp-1) var(--sp-2);border-radius:var(--radius-pill);border:1px solid var(--bd);background:var(--bg2);color:var(--t2);cursor:pointer}
.qc-chip.on{background:var(--p-bg);color:var(--p-ink);border-color:transparent}
.qc-note{font-size:var(--fs-sm);color:var(--t3)}
.qc-list{flex:1;min-height:0;overflow-y:auto;padding:var(--sp-3) var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-2)}
.qc-card{display:flex;align-items:center;gap:var(--sp-3);padding:var(--sp-2) var(--sp-3);border:1px solid var(--bd);border-radius:var(--radius-md);background:var(--bg2)}
/* v1027（2026-12-17，用户报「第一张订单背景色跟其它不一样」）：
   🔴 根因不是 bug，是**缺项单整卡铺琥珀底**（`.qc-card.warn{background:var(--warn-amber-bg)}`）。
      生产上分厂 394 个全空 ⇒ 绝大多数单都是 warn ⇒ 打开面板时满屏琥珀，只有少数填了分厂的单
      是正常灰底 —— 于是**正常的那张反而显得像异类**（用户截图里第 1 单「蒙牛鲜奶·马鞍山」是灰底，
      其余 5 单全是琥珀）。用户要的是「同一个品牌连续 + 每张单长得一样」，整卡换底色与此冲突。
   🔴 修法：**底色统一为 --bg2**，缺项改用「琥珀边框 + 左侧 3px 色条 + 琥珀序号 + 警示文案」表达。
      · 左侧色条走站内既有范式（同 `.pt-xmtd.xm-void{box-shadow:inset 2px 0 0 var(--warn-amber)}`），
        不新发明控件形态；用 box-shadow 而不是 border-left 是为了**不挤动卡片内文字**。
      · 缺项仍一眼可辨（边框 + 色条 + 序号 + 文案四重），只是不再靠整卡换底色。
      · 明暗两套主题都成立：--warn-amber / --warn-amber-bg 均按主题分别调过。 */
/* 缺项单（没填分厂/周期/品牌）⇒ 琥珀框 + 左侧色条 + 警示文案；底色与正常单一致；仍可复制，不拦业务 */
.qc-card.warn{border-color:var(--warn-amber);box-shadow:inset 3px 0 0 var(--warn-amber)}
.qc-card.warn .qc-idx{background:var(--warn-amber);color:var(--bg)}
/* 已复制（编码+数量都复制过）⇒ 整行转成功绿，序号同步；单复制一样不算完成。
   ⚠️ 声明顺序**必须在 .warn 之后**：一张单可能既缺项又已复制完，此时「已完成」的绿底优先，
      但 .warn 的左侧色条（box-shadow）不受影响、仍保留 ⇒ 缺项信息不丢。 */
.qc-card.done{background:var(--ok-green-bg);border-color:transparent}
.qc-card.done .qc-idx{background:var(--ok-green);color:var(--bg)}
.qc-idx{flex:none;width:22px;height:22px;border-radius:var(--radius-circle);background:var(--bd);color:var(--t1);font-size:var(--fs-sm);display:flex;align-items:center;justify-content:center}
.qc-main{flex:1;min-width:0}
.qc-name{font-size:var(--fs-base);font-weight:600;color:var(--t1)}
.qc-meta{font-size:var(--fs-sm);color:var(--t2);margin-top:var(--sp-h2)}
.qc-warn{font-size:var(--fs-sm);color:var(--warn-amber);margin-top:var(--sp-h2);line-height:var(--lh-normal)}
.qc-acts{flex:none;display:flex;gap:var(--sp-h6)}
.qc-btn{background:var(--bg)}
.qc-btn.ok{border-color:transparent;background:var(--ok-green);color:var(--bg)}
.qc-tag{flex:none;font-size:var(--fs-sm);color:var(--ok-green);padding-left:var(--sp-1)}
/* v1022：单品明细（只读核对）。三层结构：.qc-item 把「卡片 + 明细」捆成一组，
   明细另起一块占满整宽 —— 塞进卡片的 flex 行会被三个按钮挤成一条细缝。
   🔴 明细最多几十行，**自己限高自滚**（260px）：不这么做，一单展开就把整张清单顶到
      模态框外，别的单要滚动半个屏幕才够得着。表头 sticky，滚到第 15 行仍知道哪列是数量。 */
.qc-item{display:flex;flex-direction:column;gap:var(--sp-1)}
.qc-more.on{border-color:var(--p-border);background:var(--p-bg);color:var(--p-ink)}
.qc-detail{border:1px solid var(--bd);border-radius:var(--radius-md);background:var(--bg);padding:var(--sp-2) var(--sp-3)}
.qc-detail-tip{font-size:var(--fs-sm);color:var(--t2);margin-bottom:var(--sp-1)}
.qc-tb-wrap{max-height:260px;overflow:auto;border:1px solid var(--bd);border-radius:var(--radius-sm)}
.qc-tb{width:100%;border-collapse:collapse;table-layout:fixed;font-size:var(--fs-sm)}
.qc-tb th{position:sticky;top:0;z-index:1;background:var(--bg2);color:var(--t3);font-weight:500;text-align:left;padding:var(--sp-1) var(--sp-2);border-bottom:1px solid var(--bd)}
.qc-tb td{padding:var(--sp-1) var(--sp-2);border-bottom:1px solid var(--bd);color:var(--t1);vertical-align:top;word-break:break-word}
.qc-tb tbody tr:last-child td{border-bottom:none}
.qc-tb .idx{width:40px;color:var(--t3)}
/* v1024：加「单价 / 金额」两列后，名称列靠 table-layout:fixed 自适应吃掉剩余宽度。
   厂商编码列由 120 收窄到 108（纯数字串，108px 足够）⇒ 给名称列多留 12px，避免品名频繁折行。 */
.qc-tb .code{width:108px;font-family:var(--mono,ui-monospace,monospace)}
.qc-tb .num{width:92px;text-align:right}
.qc-tb .amt{width:96px;text-align:right}
.qc-tb th.num{text-align:right}
.qc-detail-foot{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-3);margin-top:var(--sp-1);font-size:var(--fs-sm);color:var(--t3)}
.qc-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--sp-1);padding:var(--sp-5) var(--sp-4);color:var(--t2);font-size:var(--fs-base);text-align:center}
.qc-empty p{margin:0}
.qc-empty-tip{font-size:var(--fs-sm);color:var(--t3)}
.qc-foot{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-3);padding:var(--sp-2) var(--sp-4);border-top:1px solid var(--bd);font-size:var(--fs-sm);color:var(--t3)}
/* v1024：金额与缺口标记。全部走既有语义变量、零新色值（check-tokens 会拦裸 hex）。
   · .qc-amt      —— 金额本体，tabular-nums 让多单金额的数位对齐（核对时眼睛好扫）。
   · .qc-amt.warn —— 有未计入项时转琥珀，与 .qc-card.warn 同一语义变量。
   · .qc-miss     —— 「N 个品缺价，未计入」，灰字跟在金额后面，不与金额同色（避免被读成金额的一部分）。
   · .qc-set      —— 「去设置」两颗按钮的容器：靠 margin-left:auto 推到 .qc-bar 右侧，
                     并允许换行（面板窄屏时两颗按钮整体落到第二行，不挤压左侧 chip 与说明文字）。
   · .qc-caliber  —— 底部口径说明，长句允许收缩并右对齐。 */
.qc-amt{font-variant-numeric:tabular-nums;font-weight:600;color:var(--t1)}
.qc-amt.warn{color:var(--warn-amber)}
.qc-miss{color:var(--t3);font-size:var(--fs-sm)}
.qc-set{margin-left:auto;display:flex;flex-wrap:wrap;gap:var(--sp-1);justify-content:flex-end}
.qc-set-btn{background:var(--bg)}
.qc-set-btn:hover{border-color:var(--p-border);color:var(--p-ink)}
.qc-caliber{flex:1;min-width:0;text-align:right;color:var(--t3)}

/* ── v1023（2026-12-16）：小程序上架面板 ──────────────────────────────────────
   壳（遮罩 / 居中 / 限高 / 头 / 条 / 脚）**全部复用上面的 .qc-***，列表自限高滚动沿用
   v1022 明细那套 `.qc-tb-wrap` 的范式；这里只写「左右两栏」本身，不新发明控件形态。
   ⚠️ 全部走既有语义变量、零新色值（prebuild 的 check-tokens 会拦裸 hex）。 */
.shelf-modal{width:min(1040px,calc(100vw - 32px))}
.shelf-search{flex:1 1 220px;min-width:0;font-size:var(--fs-sm);padding:var(--sp-1) var(--sp-2);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1)}
.shelf-brand{flex:none;max-width:180px;font-size:var(--fs-sm);padding:var(--sp-1) var(--sp-2);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);color:var(--t1)}
/* 阻断原因（无权限 / 没有期次 / 期次已关闭）摆在面板里，不等点了按钮才报错。 */
.shelf-blocked{margin:0;padding:var(--sp-2) var(--sp-4);font-size:var(--fs-sm);color:var(--warn-amber);background:var(--warn-amber-bg);border-bottom:1px solid var(--bd)}
.shelf-cols{flex:1;min-height:0;display:flex;gap:var(--sp-3);padding:var(--sp-3) var(--sp-4)}
.shelf-col{flex:1 1 0;min-width:0;display:flex;flex-direction:column;border:1px solid var(--bd);border-radius:var(--radius-md);background:var(--bg2);overflow:hidden}
.shelf-col-head{display:flex;align-items:center;gap:var(--sp-2);padding:var(--sp-2) var(--sp-3);border-bottom:1px solid var(--bd);font-size:var(--fs-sm)}
.shelf-col-t{font-weight:600;color:var(--t1)}
/* `margin-right:auto` 把两个「全选/取消本栏」推到栏头右侧，数字紧跟标题（不与按钮抢位置）。 */
.shelf-col-n{color:var(--t3);margin-right:auto}
.shelf-list{flex:1;min-height:0;max-height:46vh;overflow-y:auto;padding:var(--sp-1) 0}
.shelf-item{display:flex;align-items:center;gap:var(--sp-2);padding:var(--sp-1) var(--sp-3);font-size:var(--fs-sm);color:var(--t1);cursor:pointer}
.shelf-item:hover{background:var(--bg)}
/* 黄底 = 本期已有人报单，撤下会被跳过（面板里只是提示，真正的拒绝在后端）。 */
.shelf-item.is-rep{background:var(--warn-amber-bg)}
.shelf-item .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.shelf-item .tag{flex:none;font-size:var(--fs-xs);color:var(--t3);border:1px solid var(--bd);border-radius:var(--radius-pill);padding:0 var(--sp-1)}
.shelf-item .tag.warn{color:var(--warn-amber);border-color:transparent;background:var(--bg)}
.shelf-empty{margin:0;padding:var(--sp-4) var(--sp-3);text-align:center;font-size:var(--fs-sm);color:var(--t3)}
.shelf-foot{flex-wrap:wrap}
.shelf-acts{display:flex;gap:var(--sp-2);flex:none}

/* v918：整期「取整方式」下拉。**全页唯一一处新样式** —— 外壳（fixed / 背景 / 边框 / 阴影 /
   z-index / 限高）全部复用 `.tb-pop-panel`，遮罩复用 `.pop-overlay`，定位复用 `positionTbPop()`，
   所以这里只写"两行式选项"本身：主行 = 档位，副行 = 后果。
   为什么不用原生 radio：一个 13px 的点在中文旁几乎看不见，而这两档真正需要被读懂的是
   **差别**（少订 / 多订 + 能不能分摊给门店），不是"选中了哪个"⇒ 整行可点 + 选中打勾 + 副行常显。 */
.round-pop{min-width:272px;max-width:320px;gap:var(--sp-h6)}
.round-pop .rd-pop-hd{font-weight:600;color:var(--t1);font-size:var(--fs-base)}
.round-pop .rd-pop-sub{margin:0;font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal)}
.round-pop .rd-opt{display:flex;align-items:flex-start;gap:var(--sp-h10);width:100%;text-align:left;padding:var(--sp-h10);border:1px solid var(--bd);border-radius:var(--radius-sm);background:var(--bg);cursor:pointer;font:inherit}
.round-pop .rd-opt:hover:not(.on){background:var(--bg2)}
.round-pop .rd-opt.on{border-color:var(--p-border);background:var(--p-bg)}
.round-pop .rd-opt-main{display:flex;flex-direction:column;gap:var(--sp-1);min-width:0;flex:1}
.round-pop .rd-opt-lb{font-size:var(--fs-base);color:var(--t1);line-height:var(--lh-tight)}
.round-pop .rd-opt.on .rd-opt-lb{color:var(--p-ink);font-weight:600}
.round-pop .rd-opt-desc{font-size:var(--fs-xs);color:var(--t3);line-height:var(--lh-normal)}
.round-pop .rd-opt-tick{flex:0 0 auto;color:var(--p-solid);margin-top:var(--sp-1)}
.round-pop .rd-pop-tip{margin:0;font-size:var(--fs-xs);color:var(--t3);line-height:var(--lh-normal)}
</style>

