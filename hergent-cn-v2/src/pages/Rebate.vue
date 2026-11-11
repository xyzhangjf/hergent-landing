<template>
  <div class="page">
    <!-- 🔴 v396（2026-10-08）**退役模块内页签**（老板 Q3 A）：
         原来这里一排 6 个页签（仪表盘 / 目标配置 / 达成填报 / 返利结算 / 结算节奏 / 厂家承诺），
         点侧栏任一条进来都会看到**整组** —— 正是老板说的
         「点一个字段，把整个模块所有标签全展示出来」。
         现在六个页面各自成为一个**标签**：侧栏「目标与返利」弹窗里 6 条入口
         （`Shell.vue` 的 `NAV`，分「目标 / 返利」两列），页内不再有页签条。
         ⚠️ `mainTab` 仍在，但**改由 URL 的 `?tab=` 驱动**（见下方脚本区那段注释）
            —— 否则从弹窗点「返利结算」进来，URL 与页面、标签栏三者会互相矛盾。 -->

    <!-- ===== 仪表盘 Tab（A：实际返利全景 / 档位进度 / 预警，默认落地） ===== -->
    <template v-if="mainTab === 'dashboard'">
      <div class="card dash-card">
        <div class="dash-hd">
          <!-- v160：原「返利达成仪表盘」→「实际返利仪表盘」。本图表的返利柱已改吃「达成填报」
               录入的实际返利（人工 / Excel / Hermes 回写），不再是用预估应返充数，标题同步改名。 -->
          <b>实际返利仪表盘</b>
          <!-- v154 A1：原副标题 3 个分句（实测 573px）瘦身为 1 句 —— 页头只回答"我在哪"；
               「按风险升序…」与列表图例重复，已删；「含预报贡献的实时达成见冲刺看板」是跨页导航，
               已下沉到达成列表标题行（需要它的那一刻在那里） -->
          <span class="page-sub">本月填报达成全景</span>
          <div class="dash-ctl">
            <!-- v154 P2-A：品牌筛选从图表卡内部提升到页面级 —— 它本来就作用于图表 + 异常区 + 达成列表，
                 长在图表里才导致必须写一句"不随筛选变化"来解释 KPI；现在一处筛选统管全页，位置即说明 -->
            <BrandFilter :list="chartBrandList" v-model="chartBrandSel"
                         empty-text="本年度暂无品牌目标"
                         scope-tip="作用于下方图表与「返利目标达成」列表（顶部 KPI 始终为全部品牌合计）。" />
            <div class="dash-month">
              <!-- v154 A2：原「单月视图」scope 徽标随图表侧「全年视图」一并删除 ——
                   两处徽标本是互相消歧的补丁，标题与「统计月份」自身已表达时间维度 -->
              <label class="achv-lb">统计月份</label>
              <input type="month" v-model="dashMonth" class="input achv-month" @change="onDashMonth" />
            </div>
          </div>
        </div>

        <!-- v725：加载态不借用空态样式（虚框 + 居中灰字读作「这里空的」）。 -->
        <div v-if="achvLoading" class="sk-block">
          <span class="skel-line sk-h12" style="width:66%"></span>
          <span class="skel-line sk-h12" style="width:52%"></span>
          <span class="skel-line sk-h12" style="width:74%"></span>
        </div>
        <EmptyState v-else-if="!dashboardModel || !dashboardModel.items.length" icon="clock">
          <p v-if="!rules.length">暂无返利规则，请先在「目标配置」创建品牌 / 商品目标。
            <!-- v132：全页空态唯一入口，直达创建（原「去创建目标」只切 tab，还要再点一次） -->
            <!-- v335：按钮级门禁 —— 目标创建走 POST /api/rebate-rules ⇒ 动作 create -->
            <button v-if="canDo('sales', 'create')" class="btn btn-primary btn-sm" style="display:block;margin:var(--sp-h10) auto 0" @click="openCreate('brand')">去创建品牌目标</button>
          </p>
          <p v-else>所选月份（{{ dashMonth }}）没有处于生效期的返利目标。</p>
        </EmptyState>
        <div v-else>
          <!-- KPI：钱 + 风险 置顶 -->
          <!-- P2 项11：原独立占一行的 KPI 说明，并入本标题行并弱化为小字（说明"筛选不改 KPI"是设计而非 bug） -->
          <div class="kpi-hd">
            <span class="kpi-hd-t">本月关键指标</span>
            <!-- v154 B1：原「始终统计全部品牌，不随下方图表的品牌筛选变化」已删 ——
                 它存在的唯一原因是品牌筛选控件长在图表卡里、作用范围不可见（说明性文案的数量 = 交互不直观的数量）；
                 筛选提级到页头后，该说明移到筛选弹层内（用户点开筛选的那一刻才需要知道作用域） -->
          </div>
          <div class="dash-kpi">
            <!-- v185 R5（本轮 P0-A）：**补齐页面主语**。
                 标题写的是「实际返利仪表盘」，可原本**全页没有任何"实际返利"的 KPI** —— 主数给的是
                 「按当前达成**推算**出来的预估返利」。同屏四个返利数字（预估 / 预计 / 实际 / 预估应返）
                 标签只差一个字，谁才是"到账"的，读不出来。
                 现在 hero 位给「本月实际返利」：口径 ＝ 本月**全部填报**的 `actual_rebate` 合计
                 （用户 2026-09-18 明确选定；字段与「达成填报」页同源，**不是第二份算法**）。
                 原「本月预估返利」降为次级卡并改名「本月应返 · 按当前达成推算」自证口径。 -->
            <div class="kpi-hero money"
                 :title="'本月实际返利：¥' + fmt(dashboardModel.summary.actualRebateTotal) + '（本月全部填报的返利合计，与「达成填报」页同源）'">
              <!-- v112 R25：长金额缩写（≥1万 万 / ≥1亿 亿），悬停看全量 -->
              <!-- v185：一条都没填报时显示「—」而不是「¥0」—— ¥0 配青色渐变会被读成"有数据、且是零" -->
              <span class="kpi-num">{{ dashboardModel.summary.actualRebateCount ? '¥' + fmtShort(dashboardModel.summary.actualRebateTotal) : '—' }}</span>
              <span class="kpi-lb">本月实际返利<i class="kpi-sub">{{ dashboardModel.summary.actualRebateCount ? ('本月全部填报 · ' + dashboardModel.summary.actualRebateCount + ' 条') : '本月尚未填报' }}</i></span>
            </div>
            <div class="kpi-hero" :class="dashboardModel.summary.risk ? 'risk' : ''">
              <span class="kpi-num">{{ dashboardModel.summary.risk }}</span>
              <span class="kpi-lb">预警规则</span>
            </div>
            <!-- v185 R5：本条由 hero 降为次级卡 —— 它仍是"按当前达成往后推"的**推算值**，
                 不该与"已经到手多少"并肩占同一个视觉等级 -->
            <div class="kpi-sm">
              <span class="kpi-num">¥{{ fmtShort(dashboardModel.summary.totalEstRebate) }}</span>
              <span class="kpi-lb">本月应返<i class="kpi-sub">按当前达成推算</i></span>
            </div>
            <div class="kpi-sm">
              <span class="kpi-num">{{ dashboardModel.summary.done }}<i class="kpi-unit">/ {{ dashboardModel.summary.applicable }}</i></span>
              <span class="kpi-lb">已达标 / 生效目标</span>
            </div>
            <div class="kpi-sm">
              <span class="kpi-num">{{ dashboardModel.summary.weightedAchPct }}</span>
              <!-- v132：口径与图表的「达成率」视图统一（Σ达成 ÷ Σ目标），避免同屏两个"达成率"打架 -->
              <span class="kpi-lb">整体达成率<i class="kpi-sub">按目标加权</i></span>
            </div>
            <!-- v154 P0-C：原独占 44px 琥珀横幅的「本月时间进度」并入 KPI 行第 5 张卡 ——
                 它是判读达成率好坏的参照物，与其它指标同级最合理；dt-hint 说明已删
                 （与达成列表图例逐字重复，同一视觉编码不必讲两遍） -->
            <div class="kpi-sm">
              <span class="kpi-num">{{ dashboardModel.summary.timeProgressPct }}</span>
              <span class="kpi-lb">本月时间进度<i class="kpi-sub">{{ dashboardModel.summary.timeLabel }}</i></span>
            </div>
          </div>
          <!-- v123：KPI 回答"我这个月总共能拿多少返利"，必须始终全量，不能被筛选悄悄改掉 -->

          <!-- v132：状态图例已内联到「返利目标达成」标题行（归属明确，不再悬浮在页面中部）；
               原「本月未填报」长文案已删除。v153：异常区收窄为只报「列表里看不出来的」问题后，
               未填报的发现路径 = 达成列表的 0% 行 + KPI 生效目标数（本页不再有独立引导文案） -->

          <!-- v123：全年月度达成柱状图（位置＝KPI 之下、预警之上；品牌筛选联动预警区与达成列表） -->
          <div class="dash-chart">
            <MonthlyAchvChart
              :model="chartMatrix"
              :loading="chartLoading"
              :year="chartYear"
              :year-options="chartYearOptions"
              :single-brand="chartBrandSel.length === 1"
              @update:year="onChartYear"
            />
          </div>

          <!-- #356：异常预警区（v153：只聚合「列表里看不出来的」问题 —— 现仅规则重复一类） -->
          <div v-if="anomalies.length" class="dash-anom">
            <div class="da-hd"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-2px;margin-right:5px"><path d="M12 3L2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>待处理异常（{{ anomalies.length }}）</div>
            <ul class="da-list">
              <!-- v132：条目可点击 → 把"只读警告"升级为"可闭环处理"；v153 只剩规则重复一类，故图标与动作固定 -->
              <li v-for="(a, ai) in anomalies" :key="ai" class="da-item da-clickable" :class="a.level"
                  role="button" tabindex="0" @click="onAnomalyClick(a)" @keydown.enter="onAnomalyClick(a)">
                <span class="da-ic"><Icon name="alert-triangle"/></span>
                <span class="da-text">{{ a.text }}</span>
                <span class="da-items">{{ a.items.slice(0, 4).join('、') }}<template v-if="a.items.length > 4"> 等 {{ a.items.length }} 项</template></span>
                <span class="da-act">看规则 →</span>
              </li>
            </ul>
          </div>

          <!-- v151：本区标题「返利达成排行」→「返利目标达成」。原「排行」暗示按指标降序、第一名最优，
               但本区实际按风险优先（risk→ontrack→done，同级达成率升序、越危险越靠前），且混排品牌/商品、
               金额/数量口径的目标，不构成同质可排名集合；「返利」也易被读成"返利金额"。详见
               outputs 的《返利目标达成-区块标题评估-2026-09-12.md》。
               v160：本区标题**保留**未改 —— 它讲的是「月度目标 vs 已填报」的对比（带达成率进度条），
               改成「实际返利」会丢掉「目标」这一半语义；实际返利金额已单列在「达成填报」页与图表返利柱。 -->
          <!-- 条形达成列表（v132：状态图例内联到本区标题行右侧，明确它只解释条形配色） -->
          <div class="dash-rank">
            <div class="rank-hd">
              <span class="rank-hd-t">返利目标达成</span>
              <span class="dash-legend">
                <span><i class="lg ahead"></i>超前时间进度</span>
                <span><i class="lg behind"></i>落后时间进度</span>
                <span><i class="lg time"></i>时间进度（虚线）</span>
                <!-- v154 G8：原 note 4 个分句（实测 442px）拆解归属 ——
                     「100% 即达标」已由行内「已达标 / 预警」标签承载；「所选月份口径」归页头月份控件；
                     图例只保留"条形讲什么"这一件它该讲的事 -->
                <span class="dash-legend-note">条形＝达成率 · 风险优先</span>
              </span>
              <!-- v154 A1：原页头副标题的跨页导航句下沉到此处（本区讲填报达成，冲刺看板讲含预报贡献的达成，同源对照） -->
              <a class="rank-hd-link" href="#/forecast" @click.prevent="goSprint"
                 title="直达预报页「返利冲刺看板」：达成 = 填报达成 + 本期预报贡献">实时达成（含预报贡献）→</a>
            </div>
            <div v-for="it in dashItemsFiltered" :key="it.rule.id" class="rank-row" :class="it.level">
              <div class="rr-top">
                <!-- v185 R2：序号圈 `.rr-rank` 已删。v151 已判定本区「混排品牌/商品、金额/数量口径，
                     不构成同质可排名集合」并把标题从「返利达成排行」改成「返利目标达成」，序号却留着 ⇒
                     在本区的**风险优先排序**下，序号会被读成名次，而第 1 条恰恰是最危险的那条；
                     风险行还把序号圈染成红色，看起来更像警示标记而不是序号；品牌筛选重算后序号还会重排，
                     "第 N 条"的清单语义随之失效。清单语义由行本身承担，不需要序号。 -->
                <!-- v154 G6：「品牌 / 蒙牛」是同义叠加 → 有具体对象时只留对象名，仅在对象为「全部」时才用维度标签表达 -->
                <span v-if="it.scopeAll" class="tag info">{{ it.dimLabel }}</span>
                <b class="rr-name">{{ it.rule.rule_name }}</b>
                <span v-if="!it.scopeAll" class="rr-scope">{{ it.scope }}</span>
                <span class="tag" :class="it.level === 'done' ? 'ok' : it.level === 'risk' ? 'risk' : ''">{{ it.levelText }}</span>
                <!-- v156：时间进度判语 chip 整块删除。理由：条形颜色（pace-ahead / pace-behind）已经
                     表达了超前还是落后，上方图例又写明了两色含义，行内再挂一枚「超前 70 个百分点」是
                     同一件事的第三次表达；何况这个差值可由同屏两个数字（右侧达成率、KPI 卡时间进度）相减得到。
                     信息不丢：完整句「达成率 X%，本月时间进度 Y%，超前/落后 Z 个百分点」下沉为条形 hover 提示，
                     同时对色觉障碍用户保留文字可读路径（不再只靠颜色）。 -->
                <span class="rr-ach" :class="it.level === 'risk' ? 'val-warn' : ''">{{ it.achPct }}</span>
                <!-- v132：算式入口只保留「预计返利」旁的「看算式」（原行内双入口已收敛） -->
                <span v-if="!it.simReady" class="rr-calc-loading">试算中…</span>
              </div>
              <div class="rr-bar" :title="it.paceTitle">
                <div class="rr-bar-fill" :class="it.paceCls" :style="{ width: Math.min(100, it.ach * 100) + '%' }"></div>
                <div v-if="dashboardModel.summary.tpShown" class="rr-bar-mark" :style="{ left: dashboardModel.summary.timeProgressPct }"></div>
              </div>
              <div class="rr-meta">
                <!-- v150：显式写「9月目标」—— 品牌目标是年度框架，真正参与达成的分母是该月分解值 -->
                <span>{{ it.monthLabel }}目标 <b>{{ it.targetText }}</b></span>
                <span>已填报 <b>{{ it.reportedText }}</b></span>
                <!-- v185 R3：原「距目标」= 目标 − 已填报，**两个操作数就在左边紧邻**（v153 实测行：
                     `9月目标 ¥900,000 ｜ 已填报 ¥0 ｜ 距目标 ¥900,000`），可心算 ⇒ 信息量为零。
                     用户 2026-09-18 选定：空出的位置给「距下一档的绝对金额」。
                     ⚠️ 生产实测（tenant_1 / tenant_10 共 4 条规则）**全是 on_target、没有一条阶梯** ——
                     所以标签必须随模式自证，否则「距下一档」这个词在生产里一个都不会出现：
                       · 阶梯规则（hasTiers）→「距下一档」：下一档门槛不在屏上（行内只显示百分比），差额有信息量
                       · 达标即返规则 →「距达标」：量的是 trigger_threshold 门槛（默认 100%），讲"门槛"而非"目标"
                     value 一律 = max(0, 门槛基数 − 已填报)，单位随规则口径（金额 / 件数，与左侧两格一致）。
                     v154 G5 已达标行的「超出 ¥X」原样保留 —— 那是继续冲量的真实增量，不可误删。 -->
                <span v-if="it.gap > 0 && it.gapSegText">{{ it.gapSegLabel }} <b class="val-warn">{{ it.gapSegText }}</b></span>
                <span v-else-if="it.gap <= 0">超出 <b class="val-ok">{{ it.overText }}</b></span>
                <!-- v153：按返利模式分述 —— 阶梯规则讲「档位 X → Y，多赚 ¥Z」；非阶梯规则（达标即返）无档位概念，
                     改述「达标可得 ¥X」；已达标且无剩余档位时该段整段不渲染（无门槛、无缺口，且返利金额
                     已在右侧「预计返利」呈现，此处再印一次会在同一行重复同一个数字）。 -->
                <span v-if="it.hasTiers" class="rr-next">档位 <b>{{ it.curTierText }} → {{ it.nextTierPct || '满档' }}</b><template v-if="it.nextGain > 0">，多赚 <b class="val-ok">¥{{ fmt(it.nextGain) }}</b></template></span>
                <span v-else-if="it.level !== 'done'" class="rr-next">达标可得 <b class="val-ok">¥{{ fmt(it.estRebateNext) }}</b></span>
                <span class="rr-est">预计返利 <b class="val-ok">¥{{ fmt(it.estRebate) }}</b>
                  <!-- v154 G10：预计返利为 0 时「看算式」降为次级（hover 才显形），避免 ¥0 与入口并排的矛盾感 -->
                  <button v-if="it.simReady" class="rr-calc-link" :class="{ dim: !(it.estRebate > 0) }" @click="openCalc(it.simData, it.rule.rule_name)">看算式</button>
                </span>
                <!-- v154 G2+G3+G7：risk 行的预判文案（含唯一不可从别处推断的「预计月底仅达成 X%」）并入指标行，
                     去掉与「距目标」重复的「还差 ¥X」；原独占 38px 的红底横幅已删，红色梯度归还给标签与进度条 -->
                <span v-if="it.level === 'risk'" class="rr-riskchip">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-1px;margin-right:3px"><path d="M12 3L2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>
                  预计月底仅达成 {{ it.predictedPct }}，建议补单/催款
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template v-if="mainTab === 'rules'">
    <!-- 操作栏 -->
    <div class="card toolbar">
      <div class="tb-left">
        <select v-model="filterDim" class="input sel-filter">
          <option value="">全部维度</option>
          <option value="brand">品牌维度</option>
          <option value="product">单品维度</option>
        </select>
        <select v-model="filterActive" class="input sel-filter">
          <option value="">全部状态</option>
          <option value="1">已启用</option>
          <option value="0">已停用</option>
        </select>
        <!-- v112 R10：按归属合同筛选（后端 list_rules 已支持 contract_id，前端补入口） -->
        <select v-model="filterContract" class="input sel-filter">
          <option value="">全部合同</option>
          <option v-for="c in contracts" :key="c.id" :value="c.id">{{ contractName(c) }} · {{ c.year }}{{ c.brand_name ? ' · ' + c.brand_name : '' }}</option>
        </select>
      </div>
      <div class="tb-right">
        <!-- v172：本页（品牌 / 商品目标）的修改日志。与「达成填报」共用同一个弹窗与
             同一套留痕设施，按钮规格与同排的「试算」对齐。 -->
        <button class="btn btn-ghost" @click="openRuleLog"><Icon name="list"/> 修改日志</button>
        <button class="btn btn-ghost" title="按规则试算返利（也可在规则详情弹窗进入）" @click="showSimulate = !showSimulate">试算</button>
      </div>
    </div>

    <!-- 维度入口卡片（P0-1：对标舟谱目标分类入口） -->
    <!-- v702：作用对象统一为**供应商**（原来按品牌名 / 商品名手填）。两个入口的差别只剩
         「目标形态」（品牌页 = 12 月分解 + 阶梯返利 + 报单节奏；商品页 = 按数量冲量），
         作用对象一律从供应商档案里选，可多选。 -->
    <div class="entry-row">
      <div class="card entry-card">
        <div class="ec-body">
          <h3>品牌目标</h3>
          <p>按<b>供应商</b>设置月度目标与返利（可多选，各自独立成一条），下单时副驾提示冲刺进度与缺口建议。</p>
        </div>
        <!-- v335 按钮级门禁：POST /api/rebate-rules ⇒ 模块 sales / 动作 create -->
        <button v-if="canDo('sales', 'create')" class="btn btn-primary btn-sm" @click="openCreate('brand')">+ 创建品牌目标</button>
      </div>
      <div class="card entry-card">
        <div class="ec-body">
          <h3>商品目标</h3>
          <p>按<b>供应商</b>设置数量冲量目标（可多选），目标度量可选销售数量（大单位）或下单金额。</p>
        </div>
        <button v-if="canDo('sales', 'create')" class="btn btn-primary btn-sm" @click="openCreate('product')">+ 创建商品目标</button>
      </div>
    </div>

    <!-- v128：原「全局默认到货周期」卡片已移除 —— 它是运维兜底参数（v121 后仅 Forecast 看板兜底消费，
         后端计算完全不读，且新建规则的 order_cadence_days 恒为 2 不看它）。节奏一律在每条规则里单独配。 -->

    <!-- 规则列表 -->
    <div class="card list-card">
      <div v-if="loading" class="state-empty"><div class="skel-line" style="width:60%;margin:0 auto"></div></div>
      <EmptyState v-else-if="!filteredRules.length" icon="clock" desc="暂无返利规则，点击上方「创建品牌目标 / 商品目标」新建" />
      <div v-else class="table-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenuRules" title="列设置"><Icon name="settings" :size="16" /></button></th>
              <th>规则名称</th><th>维度</th>
              <th v-if="isVisRules('period')">周期</th><th>作用对象</th>
              <th v-if="isVisRules('target')" class="num">目标值</th>
              <th v-if="isVisRules('trigger')">触发</th><th v-if="isVisRules('rebate')">返利</th>
              <th v-if="isVisRules('eff')">生效期</th><th>状态</th><th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in filteredRules" :key="r.id">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td>{{ r.rule_name }}</td>
              <td><span class="tag info">{{ dimText(r.dimension) }}</span></td>
              <td v-if="isVisRules('period')">{{ periodText(r.period_type) }}<span v-if="r.is_monthly" class="tag ok" style="margin-left:var(--sp-h6)" title="按 12 个月分解目标与返利">月分解</span></td>
              <td>{{ r.scope_name || '全部供应商' }}</td>
              <td v-if="isVisRules('target')" class="num">{{ fmtTarget(r) }}</td>
              <td v-if="isVisRules('trigger')"><span class="tag" :class="r.trigger_mode === 'tiered' ? 'info' : 'ok'">{{ triggerText(r.trigger_mode) }}</span></td>
              <td v-if="isVisRules('rebate')">{{ rebateText(r) }}</td>
              <td v-if="isVisRules('eff')" class="td-date">{{ r.effective_start || '—' }} ~ {{ r.effective_end || '—' }}</td>
              <td><span class="tag" :class="statusOf(r).cls">{{ statusOf(r).text }}</span></td>
              <td>
                <button class="btn-mini" @click="openDetail(r)">详情</button>
                <!-- v335 按钮级门禁（本页写接口全归后端模块 **sales**）：
                     编辑 / 停用·启用 → PUT /api/rebate-rules/{id} ⇒ update
                     复制 → 落入 POST /api/rebate-rules ⇒ **create**
                     删除 → DELETE /api/rebate-rules/{id} ⇒ delete
                     （「详情 / 算式 / 版本」都只是 GET 或只读试算 ⇒ 不门禁） -->
                <button v-if="canDo('sales', 'update')" class="btn-mini" @click="openEdit(r)">编辑</button>
                <!-- #354：规则级「查看算式」（以 100% 达成为例生成算式链） -->
                <button class="btn-mini" @click="openRuleCalc(r)">算式</button>
                <!-- v114 (B2-1)：阶梯版本管理（按生效期锁定历史月份计提口径） -->
                <button class="btn-mini" @click="openVersionManager(r)">版本</button>
                <!-- v112 R11：复制（清空生效期，名称带副本后缀），多 SKU 同结构目标免重复录入 -->
                <button v-if="canDo('sales', 'create')" class="btn-mini" @click="dup(r)">复制</button>
                <!-- v112 R5：停用/启用三态 —— 停用=软删可恢复；启用=重新生效 -->
                <button v-if="r.is_active && canDo('sales', 'update')" class="btn-mini" @click="toggleActive(r)">停用</button>
                <button v-else-if="canDo('sales', 'update')" class="btn-mini" style="color:var(--p-ink);border-color:rgba(var(--p-rgb),.4)" @click="toggleActive(r)">启用</button>
                <button v-if="canDo('sales', 'delete')" class="btn-mini btn-danger" @click="del(r)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <ColMenuPanel ref="panelRules" :col-list="RULES_COLS" :is-visible="isVisRules" :toggle-col="toggleRules" :reset-cols="resetRules" />
      </div>
    </div>

    </template>

    <!-- ===== 达成填报 Tab（无 API / 手动上传客户的达成数据入口） ===== -->
    <template v-if="mainTab === 'achv'">
      <div class="card achv-card">
        <div class="panel-hd">
          <b>达成填报</b>
          <span class="page-sub">在此填报实际达成与实际返利 · 实际返利供仪表盘「全年月度达成」返利柱使用 · 支持人工录入 / Excel 导入 / AI 自动回填</span>
        </div>

        <div class="achv-bar">
          <!-- v173：原来的「周期口径」下拉已删除。它让用户自选写进哪个存储桶
               （YYYY-MM / YYYY-Qn / YYYY），而三个消费方（仪表盘全年月度对比、
               预报页返利冲刺看板、返利合同计提）全部按月键读取 —— 选季/年只是把
               数据写进没人读的桶。达成数据只有一个月度桶，月份之外的口径由
               每条规则自己的 period_type 决定（下表「周期」列显示，系统自动取值）。 -->
          <label class="achv-lb">填报月份</label>
          <input type="month" v-model="achvMonth" class="input achv-month" @change="onAchvMonth" />
          <span class="achv-hint">共 {{ achvRows.length }} 行 · 已填报 {{ achvFilledCount }} 行</span>
          <div class="achv-ops">
            <!-- v171：修改日志（字段级留痕；数据源与写路径见下方弹窗注释） -->
            <button class="btn btn-ghost btn-sm" @click="openAchvLog"><Icon name="list"/> 修改日志</button>
            <button class="btn btn-ghost btn-sm" @click="downloadAchvTemplate">下载模板</button>
            <!-- v335：按钮级门禁 —— 导入 = POST /api/rebate-achievements/import（预览用同一端点 + preview=1，
                 不在 `_READ_ONLY_POST` 白名单里 ⇒ 预览也是 create）⇒ 整条导入链按 create 收起 -->
            <button v-if="canDo('sales', 'create')" class="btn btn-primary btn-sm" @click="achvImpOpen = true">Excel 导入</button>
          </div>
        </div>

        <!-- v725：加载态不借用空态样式（虚框 + 居中灰字读作「这里空的」）。 -->
        <div v-if="achvLoading" class="sk-block">
          <span class="skel-line sk-h12" style="width:66%"></span>
          <span class="skel-line sk-h12" style="width:52%"></span>
          <span class="skel-line sk-h12" style="width:74%"></span>
        </div>
        <div v-else-if="!achvRows.length" class="state-empty">
          <p>本月还没有可填报的行。请先在「目标配置」创建品牌 / 商品目标，或直接「Excel 导入」达成数据。</p>
          <GoLink @click="openCreate('brand')">去创建品牌目标</GoLink>
        </div>
        <div v-else class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <!-- v173：列名由「月度目标 / 目标值」统一为「本月目标」。达成数据只有月度桶，
                     所以这一列永远是「所选那个月的目标」：年度规则取该月的月度分解额
                     （monthTargetOf → monthly_amounts[MM]），单期规则在生效起始月取整额。
                     至于是哪一种，由右侧新增的「周期」列显式标出，用户不必再自己选口径。 -->
                <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenuAchv" title="列设置"><Icon name="settings" :size="16" /></button></th>
                <th>维度</th><th>作用对象</th>
                <th v-if="isVisAchv('period')">周期</th><th class="num">本月目标</th>
                <th v-if="isVisAchv('ach_amt')" class="num">实际达成金额</th>
                <th v-if="isVisAchv('ach_qty')" class="num">实际达成数量</th>
                <th class="num">实际返利（元）</th>
                <th v-if="isVisAchv('rate')" class="num">达成率</th>
                <th v-if="isVisAchv('source')">来源</th><th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in achvRows" :key="row.key">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td><span class="tag info">{{ dimText(row.dimension) }}</span></td>
                <td>{{ row.scope_name || row.scope_key }}</td>
                <!-- v173：目标规则的周期口径（读数，不是选项）。它只说明「本月目标」是怎么
                     来的 —— 年度规则取 monthly_amounts 的当月分解额，单期规则在生效起始月
                     取整额。系统按规则自身口径自动取值，用户无需（也无法）在这里切换。 -->
                <td v-if="isVisAchv('period')">
                  <span v-if="row.periodLabel" class="tag" :title="row.periodTitle">{{ row.periodLabel }}</span>
                  <span v-else :title="row.periodTitle">—</span>
                </td>
                <td class="num">{{ row.target_type ? fmtAchvTarget(row) : '—' }}</td>
                <!-- v335：按钮级门禁 —— 达成三个格子在 `@change` 上自动落库（POST /api/rebate-achievements
                     ⇒ create）。无 create 权限时置灰：数值仍可读（是事实），但改不动、也不会发出写请求。 -->
                <td v-if="isVisAchv('ach_amt')" class="num">
                  <input class="input num-input" type="number" v-model.number="row.achAmount"
                         :placeholder="row.target_type === 'amount' ? '填金额' : '—'"
                         :disabled="achvSaving[row.key] || !canDo('sales', 'create')"
                         @change="saveAchv(row)" />
                </td>
                <td v-if="isVisAchv('ach_qty')" class="num">
                  <input class="input num-input" type="number" v-model.number="row.achQty"
                         :placeholder="row.target_type === 'quantity' ? '填数量' : '—'"
                         :disabled="achvSaving[row.key] || !canDo('sales', 'create')"
                         @change="saveAchv(row)" />
                </td>
                <!-- v160：实际返利（元）—— 始终可填（不像金额/数量受 target_type 限制），
                     它是人工/Excel/AI 回写的业务事实，与目标是什么口径无关 -->
                <td class="num">
                  <input class="input num-input" type="number" v-model.number="row.achRebate" placeholder="填返利"
                         :disabled="achvSaving[row.key] || !canDo('sales', 'create')"
                         @change="saveAchv(row)" />
                </td>
                <td v-if="isVisAchv('rate')" class="num"><span :class="achvRateCls(row)">{{ achvRateText(row) }}</span></td>
                <td v-if="isVisAchv('source')">
                  <!-- v160：来源增列「AI 自动回填」—— Hermes 经 API / MCP 与 ERP 对接后写入的是 source='api'，
                       此前会被并进「手工」，看不出这条数是人填的还是机器回的 -->
                  <span class="tag" :class="row.achId ? 'ok' : ''">
                    {{ row.achId ? achvSourceText(row.source) : '未填报' }}
                  </span>
                  <!-- v112 R14：行级保存状态（防抖期间 / 请求中 / 失败待重试） -->
                  <span v-if="achvSaving[row.key]" class="achv-saving">保存中…</span>
                  <span v-else-if="achvFail[row.key]" class="achv-fail" @click="retryAchv(row)">保存失败，点击重试</span>
                </td>
                <td><button v-if="row.achId && canDo('sales', 'delete')" class="btn-mini btn-danger" :disabled="achvSaving[row.key]" @click="delAchv(row)">清除</button></td>
              </tr>
            </tbody>
          </table>
          <ColMenuPanel ref="panelAchv" :col-list="ACHV_COLS" :is-visible="isVisAchv" :toggle-col="toggleAchv" :reset-cols="resetAchv" />
        </div>
      </div>

      <!-- v156：全年月度对比（目标 vs 达成）—— 按月份维度横向对比，满足"各月度同时呈现目标与达成" -->
      <div class="card achv-year" v-if="yearMonthRows.length">
        <div class="panel-hd">
          <b>全年月度对比（目标 vs 达成）</b>
          <span class="page-sub">{{ currentYear }} 年 · 各月月度目标（取自年度目标的月度分解）与实际达成横向对比，末列附当月实际返利</span>
        </div>
        <div class="table-wrap">
          <table class="tbl">
            <thead>
              <tr>
                <th class="seq-th">序号</th>
                <th>月份</th>
                <th class="num">月度目标</th>
                <th class="num">实际达成</th>
                <th class="num">达成率</th>
                <th class="num">实际返利</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in yearMonthRows" :key="r.m">
                <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
                <td>{{ r.m }} 月</td>
                <td class="num">{{ r.targetText }}</td>
                <td class="num">{{ r.achText }}</td>
                <td class="num"><span :class="r.rateCls">{{ r.rateText }}</span></td>
                <!-- v160：与仪表盘返利柱同源（rebate_achievements.actual_rebate 按月求和），
                     独立于左侧的 amount/quantity 口径 —— 返利永远是元 -->
                <td class="num">{{ r.rebateText }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 达成数据 Excel 导入弹窗 -->
      <Teleport to="body">
        <Transition name="fade">
          <div v-if="achvImpOpen" class="modal-overlay" @click.self="achvImpOpen = false"></div>
        </Transition>
        <Transition name="modal">
          <div v-if="achvImpOpen" class="modal-card">
            <div class="modal-hd">
              <b>导入达成数据</b>
              <button class="btn-close" @click="achvImpOpen = false"><Icon name="close"/></button>
            </div>
            <div class="modal-body">
              <p class="achv-tip">列顺序：<code>月份 / 维度 / 作用对象 / 实际达成金额 / 实际达成数量 / 实际返利 / 备注</code>。首次使用请先「下载模板」。</p>
              <p class="achv-tip">同一「月份 + 维度 + 作用对象」重复导入将<b>覆盖</b>旧值，可放心重导。商品维度按名称或条码匹配商品档案，匹配不到按原文导入并在结果中提示。</p>
              <!-- v160：三源共存（人工 / Excel / Hermes 回写）后的关键约定 —— 只覆盖文件里真有的列，
                   否则拿一份「只有达成额」的老模板重导，会把人工填的实际返利悄悄清零 -->
              <p class="achv-tip">只覆盖<b>表里出现的列</b>：表格没写「实际返利」列就不会动已填的实际返利，反之只导实际返利也不会抹掉达成额。</p>
              <!-- v173：达成数据只按月归集，导入的「月份」列不再接受季 / 年键。
                   这是格式约束（承载规则），必须写明；只写「填月份」会让沿用旧模板的人
                   把 2026-Q3 填进来、被后端逐行拒掉还不知道为什么。 -->
              <p class="achv-tip">月份列留空时，按上方选择的 <b>{{ achvMonth }}</b> 归入；填写时须为「年-月」（如 2026-09），<b>不支持季度 / 年度</b>。</p>
              <input type="file" accept=".xlsx,.xls,.csv" @change="onAchvFile" />
              <p v-if="achvImpFileName" class="achv-file">已选：{{ achvImpFileName }}</p>
              <!-- v112 R34：先预览（干跑校验）再确认导入，避免整表导入后才发现格式问题 -->
              <div v-if="achvPreview" class="achv-preview">
                <p class="achv-preview-hd">
                  预览结果：将导入 <b>{{ achvPreview.imported }}</b> 行，
                  跳过 {{ achvPreview.skipped }} 行
                  <span v-if="(achvPreview.errors || []).length" class="val-warn">，{{ achvPreview.errors.length }} 处提示</span>
                </p>
                <ul v-if="(achvPreview.errors || []).length" class="achv-preview-errs">
                  <li v-for="(er, ei) in achvPreview.errors.slice(0, 20)" :key="ei">第 {{ er.row }} 行：{{ er.msg }}</li>
                  <li v-if="achvPreview.errors.length > 20">… 共 {{ achvPreview.errors.length }} 处提示</li>
                </ul>
                <p v-else class="achv-preview-ok">校验通过，可放心导入。</p>
              </div>
            </div>
            <div class="modal-ft">
              <button class="btn btn-ghost" @click="achvImpOpen = false">取消</button>
              <button v-if="!achvPreview" class="btn btn-primary" :disabled="!achvImpFile || achvImporting" @click="previewAchvImport">
                {{ achvImporting ? '校验中…' : '预览并校验' }}
              </button>
              <template v-else>
                <button class="btn btn-ghost" @click="achvPreview = null; achvImpFile = null; achvImpFileName = ''">重新选择</button>
                <button class="btn btn-primary" :disabled="achvImporting" @click="runAchvImport">
                  {{ achvImporting ? '导入中…' : '确认导入' }}
                </button>
              </template>
            </div>
          </div>
        </Transition>
      </Teleport>

      <!-- v171 修改日志弹窗：字段级留痕（谁 · 何时 · 哪一行 · 哪个字段 · 改成什么）。
           数据源 = 后端 entity_change_logs（与商品/客户/销售单的「修改记录」同一张表），
           由本页三条写路径（填报 / 清除 / Excel 导入）在提交后写入。 -->
    </template>

    <!-- ===== 返利结算 Tab（原年度合同：展示 rebate_contracts，含计提/结算/申领/余额） ===== -->
    <template v-if="mainTab === 'contracts'">
      <div class="card list-card">
        <div class="dash-hd">
          <b>返利结算</b>
          <span class="page-sub">厂家 / 平台给你的年度返利合同，在此做计提 / 结算 / 申领与余额管理</span>
          <!-- v112 R12：合同搜索（名称 / 年度） -->
          <input v-model="contractSearch" class="input" style="width:180px" placeholder="搜索合同名称 / 年度" />
          <!-- v335：按钮级门禁 —— 批量计提 = POST /api/rebate-contracts/batch-accrue ⇒ create -->
          <button v-if="canDo('sales', 'create')" class="btn btn-ghost btn-sm" :disabled="batchAccruing" @click="batchAccrue">{{ batchAccruing ? '计提中…' : '批量计提(本月)' }}</button>
          <!-- v335：按钮级门禁 —— 录入年度合同 = POST /api/rebate-contracts ⇒ create -->
          <button v-if="canDo('sales', 'create')" class="btn btn-primary btn-sm" style="margin-left:auto" @click="openCreateContract">+ 录入年度合同</button>
        </div>

        <!-- v725：加载态不借用空态样式（虚框 + 居中灰字读作「这里空的」）。 -->
        <div v-if="contractLoading" class="sk-block">
          <span class="skel-line sk-h12" style="width:66%"></span>
          <span class="skel-line sk-h12" style="width:52%"></span>
          <span class="skel-line sk-h12" style="width:74%"></span>
        </div>
        <EmptyState v-else-if="!contracts.length" icon="clock" desc="暂无返利结算。点击「录入年度合同」新增（如「蒙牛 2026 年度返利合同」）。" />
        <div v-else class="contract-list">
          <div v-for="c in filteredContracts" :key="c.id" class="contract-card">
            <div class="cc-top">
              <b class="cc-name">{{ contractName(c) }}</b>
              <span class="tag info">{{ c.year }} 年度</span>
              <span class="tag info" v-if="c.brand_name">{{ c.brand_name }}</span>
              <span class="tag" :class="c.settled ? '' : 'ok'">{{ c.settled ? '已结算' : '进行中' }}</span>
              <span class="tag warn">{{ contractTypeText(c) }}</span>
              <span class="tag" :class="claimBadgeClass(c)">{{ claimStatusText(c) }}</span>
              <!-- v335：按钮级门禁 —— 合同动作按「HTTP 方法」判动作，不按业务语感：
                   阶梯设置=PUT …/tiers ⇒ update；计提本月/结算/申领/审核·驳回·冲销 = POST ⇒ create；
                   编辑=PUT …/rebate-contracts/{cid} ⇒ update；删除=DELETE ⇒ delete -->
              <span class="cc-actions">
                <button v-if="canDo('sales', 'update')" class="btn btn-ghost btn-xs" @click="openTierForm(c)">阶梯设置</button>
                <button v-if="!c.settled && canDo('sales', 'create')" class="btn btn-ghost btn-xs" @click="openAccrueMonth(c)">计提本月</button>
                <button v-if="!c.settled && canDo('sales', 'create')" class="btn btn-primary btn-xs" @click="settleContract(c)">结算</button>
                <button v-if="!c.settled && claimStatus(c)==='none' && canDo('sales', 'create')" class="btn btn-ghost btn-xs" @click="claimSubmit(c)">申领</button>
                <button v-if="!c.settled && claimStatus(c)==='submitted' && canDo('sales', 'create')" class="btn btn-primary btn-xs" @click="claimReview(c,'approve')">审核通过</button>
                <button v-if="!c.settled && claimStatus(c)==='submitted' && canDo('sales', 'create')" class="btn btn-ghost btn-xs danger" @click="claimReview(c,'reject')">驳回</button>
                <button v-if="claimStatus(c)==='approved' && canDo('sales', 'create')" class="btn btn-ghost btn-xs danger" @click="claimReview(c,'reverse')">冲销</button>
                <button v-if="canDo('sales', 'update')" class="btn btn-ghost btn-xs" @click="openEditContract(c)">编辑</button>
                <button v-if="canDo('sales', 'delete')" class="btn btn-ghost btn-xs danger" @click="deleteContract(c)">删除</button>
              </span>
            </div>
            <div class="cc-grid">
              <div class="cc-item"><span class="cc-l">目标额</span><span class="cc-v">¥{{ fmt(c.target_amount) }}</span></div>
              <div class="cc-item"><span class="cc-l">返利比例</span><span class="cc-v">{{ rebatePctText(c.rebate_pct) }}</span></div>
              <div class="cc-item"><span class="cc-l">当年达成</span><span class="cc-v">¥{{ fmt(c.achieved) }}</span></div>
              <div class="cc-item"><span class="cc-l">进度</span><span class="cc-v">{{ c.progress_pct != null ? c.progress_pct + '%' : '—' }}</span></div>
              <div class="cc-item" title="全年预计：按当年已达成口径，用合同阶梯/比例计算（区别于月度表的「当月试算」）"><span class="cc-l">预计返利</span><span class="cc-v">¥{{ fmt(c.expected_rebate) }}</span></div>
              <div class="cc-item" v-if="c.rule_count != null"><span class="cc-l">挂载规则</span><span class="cc-v">{{ c.rule_count }} 条</span></div>
              <div class="cc-item" v-if="c.contact_rebate_balance != null"><span class="cc-l">未结算余额(BV)</span><span class="cc-v">¥{{ fmt(c.contact_rebate_balance) }}</span></div>
              <div class="cc-item" v-if="c.settled"><span class="cc-l">已返金额</span><span class="cc-v">¥{{ fmt(c.settled_amount) }}</span></div>
              <div class="cc-item" v-if="c.settled && c.settled_date"><span class="cc-l">结算日期</span><span class="cc-v">{{ c.settled_date }}</span></div>
            </div>
            <div class="cc-tier" v-if="tierList(c).length">
              <div class="cc-tier-h">阶梯返利</div>
              <table class="dt-tier">
                <thead><tr><th>区间</th><th>返利</th></tr></thead>
                <tbody>
                  <tr v-for="(t, i) in tierList(c)" :key="i">
                    <td>{{ tierRangeText(t) }}</td>
                    <td class="dt-ok">{{ tierPctText(t) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- v111: 月度构成（年度合同按月分解） -->
            <div class="cc-mo">
              <button class="cc-mo-toggle" @click="toggleMonths(c)">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" :style="{transform: (expandedMonths[c.id] ? 'rotate(90deg)' : '')}"><path d="M9 18l6-6-6-6"/></svg>
                月度构成（按 1~12 月分解目标 / 达成 / 计提）
              </button>
              <div v-if="expandedMonths[c.id]" class="cc-months">
                <div v-if="moLoading[c.id]" class="state-empty" style="padding:var(--sp-h10)">加载月度明细…</div>
                <template v-else-if="moError[c.id]">
                  <div class="dt-note" style="margin-top:0">{{ moError[c.id] }}</div>
                </template>
                <template v-else-if="moData[c.id]">
                  <!-- #357 目标分解：分解方式 + 校验条 -->
                  <div class="cc-mo-toolbar">
                    <!-- v335：按钮级门禁 —— 月度目标保存 = PUT …/months ⇒ update（只读角色改不了，
                         故「保存」与「分解方式」这两组**编辑工具**一并收起；右侧校验条是事实，保留可见） -->
                    <div v-if="canDo('sales', 'update')" class="cc-months-save">
                      <span class="cc-ms-tip">月度目标之和 = 合同年度目标（保存后自动回写）</span>
                      <button class="btn btn-primary btn-xs" :disabled="moSaving[c.id]" @click="saveMonths(c)">{{ moSaving[c.id] ? '保存中…' : '保存月度目标' }}</button>
                    </div>
                    <div v-if="canDo('sales', 'update')" class="cc-mo-split">
                      <label class="cc-mo-split-l">分解方式</label>
                      <select v-model="moSplitMode[c.id]" class="input input-sm cc-mo-select" @change="applySplit(c)">
                        <option value="manual">手动（自定义）</option>
                        <option value="avg">平均</option>
                        <option value="hist">按去年同期占比</option>
                      </select>
                      <button class="btn btn-ghost btn-xs" :disabled="moSplitBusy[c.id]" @click="applySplit(c)">应用分解</button>
                      <button class="btn btn-ghost btn-xs" :disabled="moSplitBusy[c.id]" @click="topUpMonths(c)" title="把差额补到最后一个未锁定月，使月度合计=年度目标">差额补平</button>
                    </div>
                    <div class="cc-mo-valid" :class="moMismatch(c) ? 'warn' : 'ok'">
                      <span>月度合计 <b>¥{{ fmt(moEditSum(c)) }}</b></span>
                      <span class="cc-mo-vs">年度目标 <b>¥{{ fmt(moContractTarget(c)) }}</b></span>
                      <span v-if="moMismatch(c)" class="cc-mo-bad">差 ¥{{ fmt(Math.abs(moEditSum(c) - moContractTarget(c))) }}</span>
                      <span v-else class="cc-mo-good">一致</span>
                    </div>
                  </div>
                  <div class="cc-mtable-wrap">
                    <table class="dt-tier cc-mtable">
                      <thead>
                        <tr>
                          <th>月份</th><th>月度目标</th><th>达成</th><th>达成率</th>
                          <th title="当月试算：按当月达成计算（区别于合同卡片的「全年预计」）">试算返利</th><th>已计提</th><th>累计计提</th><th>状态</th><th>操作</th>                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="m in moData[c.id].months" :key="m.month">
                          <td class="cc-m-label">{{ m.label }}</td>
                          <td>
                            <span v-if="monthLocked(m)" class="mo-locked">
                              ¥{{ fmt(m.target_amount) }}
                              <svg class="mo-lock" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" title="已计提，已锁定不可改"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
                            </span>
                            <!-- v335：按钮级门禁 —— 无 update 权限时保留「月度目标」这个事实可见，但不可改
                                 （用 readonly 而非 v-if：整列消失会让用户以为「这个月没设目标」） -->
                            <input v-else v-model.number="moEdits[c.id][m.month]" class="input cc-m-input" type="number" min="0" step="1000" placeholder="0" :readonly="!canDo('sales', 'update')" />
                          </td>
                          <td>¥{{ fmt(m.achieved) }}</td>
                          <td :class="m.achievement_pct != null ? (m.achievement_pct >= 1 ? 'dt-ok' : '') : ''">{{ m.achievement_pct != null ? (m.achievement_pct * 100).toFixed(1) + '%' : '—' }}</td>
                          <td>¥{{ fmt(m.est_rebate) }}</td>
                          <td>¥{{ fmt(m.accrued_rebate) }}</td>
                          <td>¥{{ fmt(m.cum_accrued) }}</td>
                          <td>
                            <span v-if="m.settled" class="tag">已结算</span>
                            <span v-else-if="m.accrued_rebate > 0" class="tag ok">已计提</span>
                            <span v-else-if="m.has_achievement" class="tag warn">待计提</span>
                            <span v-else class="tag">—</span>
                          </td>
                          <td>
                            <!-- v335：按钮级门禁 —— 单月计提 = POST …/accrue ⇒ create
                                 （「已结算」这一事实在左侧「状态」列已有 tag，隐藏本按钮不丢信息） -->
                            <button v-if="canDo('sales', 'create')" class="btn btn-ghost btn-xs" :disabled="m.settled || accrueLoading[c.id+'-'+m.month]" @click="accrueMonth(c, m)">
                              <!-- v112 R33：区分首次计提 / 重提（覆盖旧值） -->
                              {{ m.settled ? '已结算' : (accrueLoading[c.id+'-'+m.month] ? '计提中…' : (Number(m.accrued_rebate) > 0 ? '重提' : '计提')) }}
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div class="cc-mtotals">
                    <span>目标 ¥{{ fmt(moData[c.id].totals.target) }}</span>
                    <span>达成 ¥{{ fmt(moData[c.id].totals.achieved) }}</span>
                    <span>预计返利 ¥{{ fmt(moData[c.id].totals.est_rebate) }}</span>
                    <span>已计提 ¥{{ fmt(moData[c.id].totals.accrued) }}</span>
                    <span class="cc-mtotals-p" :class="moData[c.id].totals.progress_pct >= 100 ? 'ok' : ''">进度 {{ moData[c.id].totals.progress_pct }}%</span>
                    <span v-if="moData[c.id].contact_rebate_balance != null" class="cc-mtotals-p">未结算余额 ¥{{ fmt(moData[c.id].contact_rebate_balance) }}</span>
                  </div>
                  <div v-if="accrueResult[c.id]" class="dt-note" style="margin-top:var(--sp-h10)">
                    <b>{{ accrueResult[c.id].month }} 计提完成：</b>达成 ¥{{ fmt(accrueResult[c.id].achieved) }} → 返利 ¥{{ fmt(accrueResult[c.id].rebate) }}
                    <ul style="margin:var(--sp-h6) 0 0 var(--sp-5);padding:0">
                      <li v-for="(dd, di) in (accrueResult[c.id].details || [])" :key="di" :style="{color: dd.triggered ? 'var(--suc)' : 'var(--t3)'}">
                        {{ dd.scope }}：达成 ¥{{ fmt(dd.achieved) }} → ¥{{ fmt(dd.rebate) }}（{{ dd.detail }}）<span v-if="dd.tier_version_id" class="tag info" style="margin-left:var(--sp-h6)">按 v{{ dd.tier_version_id }} 算</span>
                      </li>
                    </ul>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <Teleport to="body">
      <Transition name="fade">
        <div v-if="achvLogOpen" class="modal-overlay" @click.self="achvLogOpen = false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="achvLogOpen" class="modal-card achv-log-card">
          <div class="modal-hd">
            <b><Icon name="list"/> 修改日志</b>
            <button class="btn-close" @click="achvLogOpen = false"><Icon name="close"/></button>
          </div>
          <div class="modal-body achv-log-body">
            <div class="achv-log-bar">
              <input class="input" v-model.trim="achvLogKeyword"
                     placeholder="搜索 修改人 / 对象 / 字段 / 数值" @keyup.enter="reloadAchvLog" />
              <label v-if="achvLogSource === 'achv'" class="achv-log-chk">
                <input type="checkbox" v-model="achvLogThisPeriod" @change="reloadAchvLog" />
                只看本期（{{ achvMonth }}）
              </label>
              <button class="btn btn-ghost btn-sm" :disabled="achvLogLoading" @click="reloadAchvLog">
                {{ achvLogLoading ? '载入中…' : '刷新' }}
              </button>
            </div>
            <div v-if="achvLogLoading && !achvLogItems.length" class="state-empty">载入中…</div>
            <div v-else-if="!achvLogItems.length" class="state-empty">
              <p v-if="achvLogKeyword">没有匹配「{{ achvLogKeyword }}」的记录。</p>
              <p v-else-if="achvLogThisPeriod">本期（{{ achvMonth }}）还没有修改记录。</p>
              <p v-else>还没有修改记录。</p>
            </div>
            <template v-else>
              <div class="achv-log-count">
                共 <b>{{ achvLogTotal }}</b> 条
                <span v-if="achvLogThisPeriod">· 已按期次「{{ achvMonth }}」筛选</span>
                <span v-if="achvLogItems.length < achvLogTotal">· 当前显示最新 {{ achvLogItems.length }} 条</span>
              </div>
              <div class="table-wrap achv-log-wrap">
                <table class="tbl">
                  <thead>
                    <tr>
                      <th>时间</th><th>修改人</th><th>动作</th><th>对象</th>
                      <th>字段</th><th class="num">修改前</th><th class="num">修改后</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="r in achvLogItems" :key="r.id">
                      <td class="achv-log-at">{{ r.at }}</td>
                      <td class="achv-log-who">{{ r.user_name || '系统' }}</td>
                      <td><span class="tag" :class="achvLogActCls(r)">{{ r.action_label }}</span></td>
                      <td class="achv-log-target" :title="r.target">{{ r.target || '—' }}</td>
                      <td>{{ r.field_label }}</td>
                        <td class="num achv-log-old" :title="achvLogVal(r, 'old')">{{ achvLogVal(r, 'old') }}</td>
                        <td class="num achv-log-new" :title="achvLogVal(r, 'new')">
                          <span v-if="r.action === 'delete'" class="achv-log-cleared">已清除</span>
                          <template v-else>{{ achvLogVal(r, 'new') }}</template>
                        </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </div>
          <div class="modal-ft">
            <button v-if="achvLogItems.length < achvLogTotal" class="btn btn-ghost"
                    :disabled="achvLogLoading" @click="loadMoreAchvLog">
              加载更多（已显示 {{ achvLogItems.length }}/{{ achvLogTotal }}）
            </button>
            <button class="btn btn-ghost" @click="achvLogOpen = false">关闭</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 新建/编辑弹层 -->
    <!-- v122 拆分：目标规则表单已抽到 components/rebate/ —— 品牌页 / 商品页各自独立，
         本页只负责「打开哪个模式 + 传依赖 + 收结果」 -->
    <TargetFormModal
      :open="showForm" :mode="formMode" :rule="formRule" :preset-dim="formPresetDim"
      :brand-options="brandOptions" :product-names="productNames" :product-refs="productRefs"
      :supplier-options="supplierOptions"
      :scale-options="scaleOptions"
      :existing-rules="rules"
      @close="showForm=false" @saved="onRuleSaved" @conflict="conflictInfo=$event"
      @load-existing="onLoadExisting"
    />

    <!-- 试算弹层 -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="showSimulate" class="modal-overlay" @click.self="showSimulate=false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="showSimulate" class="modal-card">
          <div class="modal-hd"><b>返利试算</b><button class="btn-close" @click="showSimulate=false"><Icon name="close"/></button></div>
          <div class="modal-body">
            <div class="form-row"><label>选择规则</label>
              <select v-model="simRuleId" class="input" @change="simResult = null">
                <option value="">— 选择 —</option>
                <option v-for="r in rules" :key="r.id" :value="r.id">{{ r.rule_name }}</option>
              </select>
              <!-- v112 R17①：切规则自动带出目标值/单位提示 -->
              <span v-if="simRuleTarget" class="sr-hint">{{ simRuleTarget }}</span>
            </div>
            <div class="form-row"><label>实际完成值（{{ simRuleId ? (simActual != null && simActual !== '' ? fmt(simActual) : '0') : '—' }}）</label>
              <input v-model.number="simActual" class="input" type="number" min="0" placeholder="实际完成金额或数量" />
              <!-- #355：滑块快速拖动看不同达成下的返利（与目标值联动） -->
              <input v-if="simRuleId" type="range" class="sim-slider" min="0" :max="simSliderMax" step="any" v-model.number="simActual" />
            </div>
            <!-- #355：What-if 覆盖（不落库，仅试算看差异） -->
            <div class="form-grid2 sim-ov">
              <div class="form-row"><label>计法（覆盖）</label>
                <select v-model="simScaleOverride" class="input" @change="simResult = null">
                  <option value="">沿用规则</option>
                  <option v-for="s in scaleOptions" :key="s.value" :value="s.value">{{ s.label }}</option>
                </select>
              </div>
              <div class="form-row"><label>舍入（覆盖）</label>
                <select v-model="simRoundingMode" class="input" @change="simResult = null">
                  <option value="">沿用规则</option>
                  <option v-for="o in roundingOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
                </select>
              </div>
            </div>
            <div v-if="simResult" class="sim-result">
              <div class="sr-row"><span>应返金额</span><b class="sr-val">¥{{ fmt(simResult.rebate) }}</b></div>
              <div class="sr-row"><span>返利比例（实际）</span><b>{{ simResult.effectiveRate != null ? (simResult.effectiveRate * 100).toFixed(2) + '%' : '—' }}</b></div>
              <div class="sr-row"><span>达成率</span><b>{{ simResult.achievementPct != null ? (simResult.achievementPct * 100).toFixed(1) + '%' : '—' }}</b></div>
              <div class="sr-row"><span>边际率</span><b>{{ simResult.marginalRate != null ? (simResult.marginalRate * 100).toFixed(2) + '%' : '—' }}</b></div>
              <div class="sr-row"><span>计法 / 舍入</span><b>{{ simResult.scaleLabel || '—' }} · {{ simResult.rounding ? roundingLabel(simResult.rounding) : '—' }}</b></div>
              <div v-if="!simResult.triggered" class="sr-flag">未达触发门槛，返利为 0</div>
              <div v-if="simResult.detail" class="sr-note">{{ simResult.detail }}</div>
              <!-- #354：直接在此展开算式链（也可点「查看完整算式」放大看） -->
              <button class="btn btn-ghost btn-sm sim-calc-btn" @click="openCalc(simResult, (simRuleName))">查看完整算式</button>
            </div>
          </div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="showSimulate=false">关闭</button>
            <button class="btn btn-primary" @click="runSimulate">计算</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- #354 透明化算式链 Modal（点金额/达成率/「算式」按钮弹出） -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="showCalc" class="modal-overlay" @click.self="showCalc=false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="showCalc && calcData" class="modal-card calc-card">
          <div class="modal-hd">
            <b>返利计算算式 · {{ calcTitle }}</b>
            <button class="btn-close" @click="showCalc=false"><Icon name="close"/></button>
          </div>
          <div class="modal-body">
            <!-- 摘要 -->
            <div class="calc-sum">
              <div class="cs-cell"><span>达成基数</span><b>{{ calcData.basisValue != null ? fmtByType(calcData.basisValue, calcData.targetType) : '—' }}</b></div>
              <div class="cs-cell"><span>达成率</span><b>{{ calcData.achievementPct != null ? (calcData.achievementPct * 100).toFixed(1) + '%' : '—' }}</b></div>
              <div class="cs-cell"><span>应返金额</span><b class="cs-ok">¥{{ fmt(calcData.rebate) }}</b></div>
              <div class="cs-cell"><span>计法</span><b>{{ calcData.scaleLabel || '—' }}</b></div>
            </div>
            <!-- 算式链 steps[]：基数 → 达成率 → 命中档位 → 比率 → 金额 → 舍入 -->
            <div class="calc-sec">
              <h4>计算步骤</h4>
              <ol class="calc-steps">
                <li v-for="(s, i) in calcData.steps" :key="i" class="cs-step">
                  <span class="cs-key">{{ s.label }}</span>
                  <span class="cs-text">{{ s.text }}</span>
                  <span v-if="s.value != null" class="cs-val">{{ typeof s.value === 'number' ? (calcData.targetType === 'amount' && /金额|返利|基数/.test(s.label) ? '¥' + fmt(s.value) : fmt(s.value)) : s.value }}</span>
                </li>
              </ol>
            </div>
            <!-- 档位明细 tiers[] -->
            <div v-if="calcData.tiers.length" class="calc-sec">
              <h4>档位明细（{{ calcData.scaleType === 'graduated' ? '累进：每档只对落入部分计价' : '全量按档：命中档对全部基数计价' }}）</h4>
              <table class="dt-tier calc-tiers">
                <thead><tr><th>区间</th><th>比率</th><th>该档基数</th><th>该档返利</th><th>状态</th></tr></thead>
                <tbody>
                  <tr v-for="(t, i) in calcData.tiers" :key="i" :class="t.hit ? 'tier-hit' : 'tier-miss'">
                    <td>{{ fmtByType(t.from, calcData.targetType) }} ~ {{ t.to_infinite ? '以上' : fmtByType(t.to, calcData.targetType) }}</td>
                    <td>{{ t.rate != null ? (Number(t.rate) * 100).toFixed(1) + '%' : '—' }}</td>
                    <td>¥{{ fmt(t.amount) }}</td>
                    <td :class="t.hit ? 'dt-ok' : ''">¥{{ fmt(t.rebate) }}</td>
                    <td><span class="tag" :class="t.hit ? 'ok' : ''">{{ t.hit ? '命中' : '未命中' }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="calcData.detail" class="dt-note">{{ calcData.detail }}</div>
          </div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="showCalc=false">关闭</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 详情弹层（P0-4） -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="showDetail" class="modal-overlay" @click.self="showDetail=false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="showDetail && detailRule" class="modal-card">
          <div class="modal-hd">
            <b>规则详情</b>
            <button class="btn-close" @click="showDetail=false"><Icon name="close"/></button>
          </div>
          <div class="modal-body">
            <div class="dt-head">
              <span class="tag" :class="statusOf(detailRule).cls">{{ statusOf(detailRule).text }}</span>
              <span class="dt-name">{{ detailRule.rule_name }}</span>
            </div>
            <div class="dt-grid">
              <div class="dt-item"><span class="dt-l">计算维度</span><span class="dt-v">{{ dimText(detailRule.dimension) }}</span></div>
              <div class="dt-item"><span class="dt-l">目标度量</span><span class="dt-v">{{ detailRule.target_type === 'amount' ? '下单金额' : '销售数量' }}</span></div>
              <div class="dt-item"><span class="dt-l">作用对象</span><span class="dt-v">{{ detailRule.scope_name || '全部供应商' }}</span></div>
              <div class="dt-item"><span class="dt-l">周期口径</span><span class="dt-v">{{ periodText(detailRule.period_type) }}</span></div>
              <div class="dt-item"><span class="dt-l">目标值</span><span class="dt-v">{{ fmtTarget(detailRule) }}</span></div>
              <div class="dt-item"><span class="dt-l">优先级</span><span class="dt-v">{{ detailRule.priority }}</span></div>
            </div>
            <div class="dt-sec">
              <h4>触发与返利</h4>
              <div class="dt-grid">
                <div class="dt-item"><span class="dt-l">触发方式</span><span class="dt-v">{{ triggerText(detailRule.trigger_mode) }}</span></div>
                <div class="dt-item" v-if="detailRule.trigger_mode === 'tiered'"><span class="dt-l">计法</span><span class="dt-v">{{ detailRule.scale_type === 'graduated' ? '累进（分档累计）' : '全量按档' }}</span></div>
                <div class="dt-item" v-if="detailRule.trigger_mode === 'on_target'"><span class="dt-l">达成门槛</span><span class="dt-v">{{ thresholdText(detailRule) }}</span></div>
                <div class="dt-item"><span class="dt-l">返利形式</span><span class="dt-v">{{ detailRule.rebate_basis === 'rate' ? '比例' : '固定金额' }}</span></div>
                <div class="dt-item"><span class="dt-l">{{ detailRule.rebate_basis === 'rate' ? '返利比例' : '返利固定金额' }}</span><span class="dt-v">{{ rebateText(detailRule) }}</span></div>
              </div>
              <table v-if="detailRule.trigger_mode === 'tiered' && tierList(detailRule).length" class="dt-tier">
                <thead><tr><th>达成区间</th><th>返利</th></tr></thead>
                <tbody>
                  <tr v-for="(t, i) in tierList(detailRule)" :key="i">
                    <td>{{ (t.from_pct * 100).toFixed(0) }}% ~ {{ (t.to_pct * 100).toFixed(0) }}%</td>
                    <td class="dt-ok">{{ detailRule.rebate_basis === 'rate' ? (t.rebate_rate * 100).toFixed(1) + '%' : '¥' + t.rebate_amount }}</td>
                  </tr>
                </tbody>
              </table>
              <!-- 阶段2: 月度分解（金额层 + 返利层）明细 -->
              <table v-if="detailRule.is_monthly" class="dt-tier">
                <thead><tr><th>月份</th><th>目标金额</th><th>返利率</th></tr></thead>
                <tbody>
                  <tr v-for="mm in MONTHS_12" :key="mm">
                    <td>{{ mm }} 月</td>
                    <!-- 上面金额用 truthy 判是**对的**：金额 0 = 该月没有目标，本就该显示「—」。
                         下面是 v360 改的：返利率用 `!= null` 判 —— 用户填的 **0%**（该月确实没有返利）
                         是有效值，若沿用 truthy 会被显示成「—」，看起来像"没填"（静默）。
                         两行不对称是有意的，别顺手统一。 -->
                    <td>{{ detailRule.monthly_amounts && detailRule.monthly_amounts[mm] ? '¥' + fmt(detailRule.monthly_amounts[mm]) : '—' }}</td>
                    <td class="dt-ok">{{ detailRule.monthly_rates && detailRule.monthly_rates[mm] != null ? (detailRule.monthly_rates[mm] * 100).toFixed(1) + '%' : '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="dt-sec">
              <!-- v292（2026-09-27）：标题与字段名对齐新口径 ——「生效区间」极易被读成
                   "这个目标只在起止月份内生效"，实际它是**规则整体的启停窗口**；
                   逐月适用性看上面的「月度分解」。 -->
              <h4>规则启停区间</h4>
              <div class="dt-grid">
                <div class="dt-item"><span class="dt-l">规则启用日</span><span class="dt-v">{{ detailRule.effective_start || '不限' }}</span></div>
                <div class="dt-item"><span class="dt-l">规则停用日</span><span class="dt-v">{{ detailRule.effective_end || '不限' }}</span></div>
                <div class="dt-item"><span class="dt-l">创建时间</span><span class="dt-v">{{ detailRule.created_at || '—' }}</span></div>
                <div class="dt-item"><span class="dt-l">更新时间</span><span class="dt-v">{{ detailRule.updated_at || '—' }}</span></div>
              </div>
            </div>
            <div class="dt-note">整体达成全景（档位进度 / 预警 / 预估返利）见「仪表盘」tab；含预报贡献的实时达成见 AI 副驾「预报 → 返利冲刺看板」。本页为规则配置视图。</div>
          </div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="showDetail=false">关闭</button>
            <button class="btn btn-ghost" @click="openRuleCalc(detailRule)">查看算式</button>
            <button class="btn btn-ghost" @click="showSimulate=true; showDetail=false">返利试算</button>
            <!-- v335：按钮级门禁 —— 详情弹窗内「编辑」= PUT /api/rebate-rules/{id} ⇒ update -->
            <button v-if="canDo('sales', 'update')" class="btn btn-primary" @click="openEdit(detailRule); showDetail=false">编辑</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v112 R20：统一确认弹窗（替换原生 confirm，全站 Modal 风格一致；危险操作红色确认按钮） -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="confirmState" class="modal-overlay" @click.self="confirmClose"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="confirmState" class="modal-card confirm-card">
          <div class="modal-hd"><b>{{ confirmState.title }}</b><button class="btn-close" @click="confirmClose"><Icon name="close"/></button></div>
          <div class="modal-body"><p class="cf-tip" style="margin:0;white-space:pre-line">{{ confirmState.message }}</p></div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="confirmClose">取消</button>
            <button class="btn btn-primary" :style="confirmState.danger ? 'background:var(--dan);border-color:rgba(var(--dan-rgb),.5)' : ''" @click="confirmOk">{{ confirmState.okText || '确定' }}</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 规则冲突弹窗（409）：列出与已启用规则的冲突明细 + 解决建议 -->
    <Teleport to="body">
      <div v-if="conflictInfo" class="modal-overlay" @click.self="conflictInfo=null"></div>
      <Transition name="modal">
        <div v-if="conflictInfo" class="modal-card">
          <div class="modal-hd"><b>规则冲突，无法创建</b><button class="btn-close" @click="conflictInfo=null"><Icon name="close"/></button></div>
          <div class="modal-body">
            <p class="cf-tip">
              你正在为「<b>{{ conflictInfo.scopeName }}</b>」（{{ conflictInfo.dimension==='brand'?'品牌':'单品' }}维度）创建规则，<br>
              它在 <b>{{ conflictInfo.monthsText || '相同生效期' }}</b> 与下面这些 <b>已启用</b> 规则撞车了 ——
              同一品牌同一月份只能有一条目标，否则返利会被<b>重复计算</b>，因此被拦截：
            </p>
            <table class="tbl cf-tbl">
              <thead><tr><th>冲突规则</th><th>口径</th><th>冲突月份</th><th>生效期</th></tr></thead>
              <tbody>
                <tr v-for="c in conflictInfo.conflicts" :key="c.id">
                  <td>{{ c.rule_name }}</td>
                  <td>{{ c.period_type === 'year' ? '年度' : (c.period_type === 'month' ? '单期' : (c.period_type || '—')) }}</td>
                  <td class="cf-period"><b>{{ (c.months || []).join('、') || '—' }}</b></td>
                  <td class="cf-period">{{ c.effective_start || '不限' }} ~ {{ c.effective_end || '不限' }}</td>
                </tr>
              </tbody>
            </table>
            <p class="cf-sol">解决方式（任选其一）：<br>
              ① 若新规则是<b>年度总纲</b>：先停用同品牌的各月单期规则，再保存（停用后月份立即释放）；<br>
              ② 若只想改某个月：直接 <b>编辑旧规则</b>，不要新建；<br>
              ③ 调整本规则的 <b>生效起止 / 目标年度</b>，避开上面列出的月份。</p>
          </div>
          <div class="modal-ft">
            <button class="btn btn-primary" @click="conflictInfo=null">我知道了</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 录入年度合同返利弹窗 -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="contractFormOpen" class="modal-overlay" @click.self="contractFormOpen=false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="contractFormOpen" class="modal-card">
          <div class="modal-hd">
            <b>{{ editingContractId ? '编辑年度合同返利' : '录入年度合同返利' }}</b>
            <div class="cf-wizard-actions">
              <button class="btn btn-ghost btn-xs" type="button" @click="quotePrevYear" title="复制上一年度同厂家/同品牌合同的配置">引用上一年度</button>
              <button class="btn btn-ghost btn-xs" type="button" @click="loadContractTemplate" title="套用上次保存的合同模板">引用模板</button>
            </div>
            <button class="btn-close" @click="contractFormOpen=false"><Icon name="close"/></button>
          </div>
          <!-- #357/§1.1 向导步骤条 -->
          <div class="cf-steps">
            <div class="cf-step" :class="{active: contractStep===1, done: contractStep>1}"><span>1</span>基本信息</div>
            <div class="cf-step" :class="{active: contractStep===2, done: contractStep>2}"><span>2</span>年度与比例</div>
            <div class="cf-step" :class="{active: contractStep===3, done: contractStep>3}"><span>3</span>月度分解</div>
            <div class="cf-step" :class="{active: contractStep===4, done: contractStep>4}"><span>4</span>预览确认</div>
          </div>
          <div class="modal-body">
            <!-- Step 1 基本信息 -->
            <div v-if="contractStep===1">
              <div class="form-row">
                <label class="cb-line">
                  <input type="checkbox" v-model="contractForm.byName">
                  合作方列表里没有这家？按名称直接录
                </label>
              </div>
              <div class="form-row" v-if="!contractForm.byName">
                <label>合作方（厂家）</label>
                <select v-model="contractForm.contact_id" class="input">
                  <option value="">— 选择 —</option>
                  <option v-for="o in contactOptions" :key="o.id" :value="o.id">{{ o.name }}</option>
                </select>
                <span v-if="!contactOptions.length" class="cf-hint" style="color:var(--dan);font-size:var(--fs-sm)">未找到厂家档案，请先
                  <button type="button" class="cf-jump" @click="goNav('/archive/suppliers')">到「档案管理 › 供应商档案」录入厂家</button>（如 蒙牛），或勾选上方按名称直录</span>
              </div>
              <div class="form-row" v-else>
                <label>合作方名称（直接填写）</label>
                <input v-model="contractForm.contact_name" class="input" placeholder="如 蒙牛低温奶事业部">
              </div>
              <div class="form-row">
                <label>品牌（可选）</label>
                <select v-model="contractForm.brand_id" class="input">
                  <option value="">— 选择已录入的品牌 —</option>
                  <option v-for="b in brandList" :key="b.id" :value="b.id">{{ b.name }}</option>
                </select>
                <span v-if="!brandList.length" class="cf-hint" style="color:var(--war);font-size:var(--fs-sm)">暂无品牌档案，可先
                  <button type="button" class="cf-jump" @click="goNav('/archive/brands')">到「档案管理 › 品牌档案」录入</button>；不选品牌则合同视为覆盖全部品牌</span>
              </div>
            </div>
            <!-- Step 2 年度与比例 -->
            <div v-if="contractStep===2">
              <div class="form-grid2">
                <div class="form-row"><label>年度</label><input v-model="contractForm.year" class="input" placeholder="如 2026"></div>
                <div class="form-row"><label>返利比例</label><input v-model.number="contractForm.rebate_pct" class="input" type="number" min="0" step="0.1" placeholder="百分点，如 3 = 3%"></div>
              </div>
              <p class="cf-tip">阶梯 / 档位返利在「目标配置」中按品牌、单品单独配置；此处填年度整体返利比例基准。</p>
            </div>
            <!-- Step 3 月度分解 -->
            <div v-if="contractStep===3">
              <div class="cf-mo-toolbar">
                <span class="cf-mo-label">月度目标（元）<span class="cf-mo-hint">空与 0 均视为无目标</span></span>
                <span class="cf-mo-avg">
                  <input v-model.number="cfAvgTarget" class="input input-sm" type="number" min="0" step="10000" placeholder="全年目标，用于平均填充">
                  <button class="btn btn-ghost btn-xs" type="button" @click="fillCreateAvg">平均填充</button>
                </span>
              </div>
              <div class="cf-mo-grid">
                <div v-for="i in 12" :key="i" class="cf-mo-cell">
                  <label>{{ i }}月</label>
                  <input v-model.number="contractForm.months[monthKey(i)]" class="input" type="number" min="0" placeholder="0">
                </div>
              </div>
              <div class="cf-mo-sum">
                <span>全年目标（自动汇总）</span>
                <b>¥{{ fmt(contractYearSum) }}</b>
              </div>
            </div>
            <!-- Step 4 预览确认 -->
            <div v-if="contractStep===4">
              <div class="cf-review">
                <div class="cf-r-row"><span>合作方</span><b>{{ contractForm.byName ? contractForm.contact_name : contactNameById(contractForm.contact_id) }}</b></div>
                <div class="cf-r-row"><span>品牌</span><b>{{ brandNameById(contractForm.brand_id) }}</b></div>
                <div class="cf-r-row"><span>年度</span><b>{{ contractForm.year }}</b></div>
                <div class="cf-r-row"><span>返利比例</span><b>{{ rebatePctText(contractForm.rebate_pct) }}</b></div>
                <div class="cf-r-row"><span>全年目标</span><b>¥{{ fmt(contractYearSum) }}</b></div>
              </div>
              <p class="cf-tip">保存后可在年度合同列表展开「月度构成」继续微调。</p>
            </div>
          </div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="contractFormOpen=false">取消</button>
            <span style="flex:1"></span>
            <button v-if="contractStep>1" class="btn btn-ghost" @click="contractStep--">上一步</button>
            <button v-if="contractStep<4" class="btn btn-primary" @click="nextContractStep">下一步</button>
            <!-- v335：按钮级门禁 —— 新建合同走 POST /api/rebate-contracts ⇒ create；编辑走 PUT ⇒ update。
                 按 `editingContractId` 二选一判动作（同一按钮两种方法，不能只取其一）。
                 保留按钮、置灰而非 v-if：这是表单最后一步，凭空消失会让用户以为「填完了却没了下一步」。 -->
            <button v-else class="btn btn-primary" :disabled="!canDo('sales', editingContractId ? 'update' : 'create')" @click="saveContract">保存</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v111: 阶梯设置弹窗（年度合同 tiers_json 编辑） -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="tierFormOpen" class="modal-overlay" @click.self="tierFormOpen=false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="tierFormOpen" class="modal-card">
          <div class="modal-hd">
            <b>阶梯设置 · {{ tierFormContract ? contractName(tierFormContract) : '' }} {{ tierFormContract ? tierFormContract.year : '' }}</b>
            <button class="btn-close" @click="tierFormOpen=false"><Icon name="close"/></button>
          </div>
          <div class="modal-body">
            <p class="cf-tip">按<b>累计达成额</b>累进计算返利，比例按<b>百分点</b>填（3 = 3%）。未设阶梯时用合同的单一返利比例。</p>
            <table class="dt-tier" style="margin-top:var(--sp-2)">
              <thead><tr><th>下限（元）</th><th>上限（元，0=以上）</th><th>返利 %</th><th></th></tr></thead>
              <tbody>
                <tr v-for="(t, i) in tierFormTiers" :key="i">
                  <td><input v-model.number="t.min_amount" class="input cc-ti" type="number" min="0" placeholder="0"></td>
                  <td><input v-model.number="t.max_amount" class="input cc-ti" type="number" min="0" placeholder="0=以上"></td>
                  <td><input v-model.number="t.pct" class="input cc-ti" type="number" min="0" step="0.1" placeholder="3"></td>
                  <td><button class="btn btn-ghost btn-xs danger" @click="tierFormTiers.splice(i,1)">删除</button></td>
                </tr>
              </tbody>
            </table>
            <button class="btn btn-ghost btn-sm" style="margin-top:var(--sp-2)" @click="tierFormTiers.push({min_amount:0,max_amount:0,pct:0})">+ 加一档</button>
          </div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="tierFormOpen=false">取消</button>
            <!-- v335：按钮级门禁 —— 保存阶梯 = PUT …/tiers ⇒ update（入口按钮已按 update 收起，此处防守备） -->
            <button class="btn btn-primary" :disabled="tierSaving || !canDo('sales', 'update')" @click="saveTiers">{{ tierSaving ? '保存中…' : '保存阶梯' }}</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v114 (B2-1): 阶梯版本管理弹窗 -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="versionModalOpen" class="modal-overlay" @click.self="versionModalOpen=false"></div>
      </Transition>
      <Transition name="modal">
        <div v-if="versionModalOpen" class="modal-card" style="max-width:680px">
          <div class="modal-hd">
            <b>阶梯版本管理 · {{ versionRule ? versionRule.rule_name : '' }}</b>
            <button class="btn-close" @click="versionModalOpen=false"><Icon name="close"/></button>
          </div>
          <div class="modal-bd">
            <p class="cf-tip">按生效期锁定历史月份计提口径：计提某月时自动采用当时生效的版本阶梯，避免年中改阶梯后历史月份口径争议。</p>
            <!-- v725：加载态不借用空态样式（虚框 + 居中灰字读作「这里空的」）。 -->
            <div v-if="versionLoading" class="sk-block">
              <span class="skel-line sk-h12" style="width:66%"></span>
              <span class="skel-line sk-h12" style="width:52%"></span>
              <span class="skel-line sk-h12" style="width:74%"></span>
            </div>
            <!-- v767：「新增版本」带 v-if="canDo('sales','create')"，只读角色看不到它，
                 空态不能再说「点「新增版本」」。 -->
            <div v-else-if="!versionList.length" class="state-empty">
              <p v-if="canDo('sales', 'create')">暂无版本。点「新增版本」把当前阶梯快照为一版（可设生效期）。</p>
              <p v-else>暂无版本。{{ noNewPermHint('新增版本') }}</p>
            </div>
            <table v-else class="dt-tier" style="margin-top:var(--sp-2)">
              <thead><tr><th>版本</th><th>生效期</th><th>阶梯</th><th>计法</th><th></th></tr></thead>
              <tbody>
                <tr v-for="v in versionList" :key="v.id">
                  <td>v{{ v.version_no }}</td>
                  <td class="td-date">{{ v.effective_start || '—' }} ~ {{ v.effective_end || '—' }}</td>
                  <td>{{ tierCountOf(v.tiers_json) }} 档</td>
                  <td>{{ v.scale_type === 'graduated' ? '累进' : '全量按档' }}</td>
                  <!-- v335：按钮级门禁 —— 删除版本 = DELETE …/tier-versions/{id} ⇒ delete -->
                  <td><button v-if="canDo('sales', 'delete')" class="btn btn-ghost btn-xs danger" @click="deleteVersion(v)">删除</button></td>
                </tr>
              </tbody>
            </table>
            <div class="cf-mo-toolbar" style="margin-top:var(--sp-4)"><b>新增版本（快照当前阶梯）</b></div>
            <div class="form-row" style="margin-top:var(--sp-2)">
              <label>生效起</label>
              <input v-model="versionForm.effective_start" class="input" placeholder="2026-01-01" />
              <label>生效止</label>
              <input v-model="versionForm.effective_end" class="input" placeholder="2026-06-30（空=长期）" />
            </div>
            <div class="form-row" style="margin-top:var(--sp-2)">
              <label>备注</label>
              <input v-model="versionForm.note" class="input" placeholder="如：H1 旧政策" />
            </div>
          </div>
          <div class="modal-ft">
            <button class="btn btn-ghost" @click="versionModalOpen=false">关闭</button>
            <!-- v335：按钮级门禁 —— 新增版本 = POST …/tier-versions ⇒ create -->
            <button v-if="canDo('sales', 'create')" class="btn btn-primary" :disabled="versionSaving" @click="createVersion">{{ versionSaving ? '保存中…' : '新增版本' }}</button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- v303：厂家承诺台账（第 5 个页签）。数据由组件自己在 onMounted 拉，
         所以 switchTab('promises') 不需要预加载分支 —— 切走再切回会自动重挂载刷新。 -->
    <!-- v375：结算节奏（配置面）—— 与「返利结算」（执行面）分开：一个月初配一次、可逆，
         一个期末执行、不可逆（结算/冲销落账改不回来）。 -->
    <SettlementScheduleTab v-if="mainTab === 'settle'" />

    <CommitmentsTab v-if="mainTab === 'promises'" />

  </div>
</template>

<script setup>
import Icon from '../components/Icon.vue'
import ColMenuPanel from '../components/ColMenuPanel.vue'
import CommitmentsTab from '../components/CommitmentsTab.vue'
import SettlementScheduleTab from '../components/rebate/SettlementScheduleTab.vue'
import EmptyState from '../components/EmptyState.vue'
import GoLink from '../components/GoLink.vue'
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast, canDo } from '../store'
import { noNewPermHint } from '../utils/permHint.js'
/* v387（2026-10-06）：页内跳转入口的**同判据**。v768：收敛到 `useGoPage`
   （判据 + 提示 + 页名反查的唯一实现）。不判就是"假入口"：能进返利的人不一定能进那个档案页
   （如会计进不了员工档案）。唯一源仍是 `constants/pages.js`（本文件不另写一份名单）。 */
import { useGoPage } from '../utils/useGoPage'
import { rebateApi } from '../api/modules'
import { api } from '../api/client.js'
import { useColSettings } from '../composables/useColSettings.js'
import TargetFormModal from '../components/rebate/TargetFormModal.vue'
import MonthlyAchvChart from '../components/rebate/MonthlyAchvChart.vue'
import BrandFilter from '../components/rebate/BrandFilter.vue'
// v186：生效期门禁**只有一处实现** —— useMonthlyAchv.ruleCoversMonth(r, year, month)
//   （与后端 domain/rebate_period.rule_covers_month 同源）。
//   本文件此前有两份本地实现（ruleEffectiveInMonth / ruleActiveInMonth，一份走本地时区
//   new Date(y,m-1,1)、一份走 Date.UTC）外加 hook 里的第三份 —— 三份口径分叉就出现
//   「图表不画柱、列表却算进去」「品牌候选与图表错配」这类同屏自相矛盾。现已全部删除。
import { buildYearMatrix, buildSimItems, applySimResults, monthTargetOf, monthEndISO, ruleCoversMonth, ruleYear } from '../components/rebate/useMonthlyAchv.js'

// v123：mainTab 提到最前 —— 上方的图表代码（watch/computed）会引用它，
// 定义靠后时一旦有顶层求值就会触发 TDZ「Cannot access 'mainTab' before initialization」
const mainTab = ref('dashboard')
const rules = ref([])
// v242b：「报单配置」页的「改节奏」深链落点 —— #/rebate?edit_rule=<id> 直接打开该规则
const _route = useRoute()
const _router = useRouter()
const goNav = useGoPage()   // v768：带权限闸门的跳转（唯一实现）

/* ---------------------------------------------------------------------------
   v396（2026-10-08）：**主 Tab 改由 URL 的 `?tab=` 驱动**（此前是纯本地状态）
   ---------------------------------------------------------------------------
   为什么必须改：页签条按 Q3 A 退役 ⇒ 页内没有切换按钮了，唯一入口是侧栏弹窗
   （它带 `?tab=`）。若 `mainTab` 仍是本地 ref：
     · 从弹窗点「返利结算」进来，URL 是 `?tab=contracts` 而页面停在仪表盘（对不上）；
     · **更糟**：标签栏的标题取自 URL ⇒ 显示「返利结算」而页面是仪表盘，界面在说谎。
   归一规则与 `constants/tabTitles.js` 的 `_default` 一致：省略 tab ⇒ dashboard。
   ⚠️ 取数不受影响：本页 `onMounted` 是**全量加载**（见文件末那一行），
      任意 mainTab 落地都拿得到数据；`switchTab` 里的按需加载只是增量优化。
   --------------------------------------------------------------------------- */
const TAB_KEYS = ['dashboard', 'rules', 'achv', 'contracts', 'settle', 'promises']

/* v432：返利页多表各自独立的列设置（齿轮 + 可选列显隐）。
   规则表 / 达成填报表 各一套 useColSettings 实例；「全年月度对比」表仅 1 个可选列（达成率），
   低于 ≥2 阈值，按规范跳过、不挂齿轮。 */
const RULES_COLS = [
  { key: 'name',   label: '规则名称', core: true },
  { key: 'dim',    label: '维度',     core: true },
  { key: 'period', label: '周期',     core: false },
  { key: 'scope',  label: '作用对象', core: true },
  { key: 'target', label: '目标值',   core: false },
  { key: 'trigger',label: '触发',     core: false },
  { key: 'rebate', label: '返利',     core: false },
  { key: 'eff',    label: '生效期',   core: false },
  { key: 'status', label: '状态',     core: true },
  { key: 'op',     label: '操作',     core: true },
]
const { isVisible: isVisRules, toggleCol: toggleRules, resetCols: resetRules } = useColSettings('rebate-rules', RULES_COLS)
const panelRules = ref(null)
function openColMenuRules (e) { if (panelRules.value) panelRules.value.open(e) }

const ACHV_COLS = [
  { key: 'dim',       label: '维度',         core: true },
  { key: 'scope',     label: '作用对象',     core: true },
  { key: 'period',    label: '周期',         core: false },
  { key: 'target',    label: '本月目标',     core: true },
  { key: 'ach_amt',   label: '实际达成金额', core: false },
  { key: 'ach_qty',   label: '实际达成数量', core: false },
  { key: 'ach_rebate',label: '实际返利',     core: true },
  { key: 'rate',      label: '达成率',       core: false },
  { key: 'source',    label: '来源',         core: false },
  { key: 'op',        label: '操作',         core: true },
]
const { isVisible: isVisAchv, toggleCol: toggleAchv, resetCols: resetAchv } = useColSettings('rebate-achv', ACHV_COLS)
const panelAchv = ref(null)
function openColMenuAchv (e) { if (panelAchv.value) panelAchv.value.open(e) }

function tabFromUrl(q) {
  const t = String((q && q.tab) || '')
  return TAB_KEYS.indexOf(t) >= 0 ? t : 'dashboard'
}

/* 首屏就按 URL 落地（`_route` 已可用；写在 setup 同步段，渲染前生效，无闪烁）。 */
mainTab.value = tabFromUrl(_route.query)

/** 切页的**唯一实现**（取数 + 状态同步）—— `switchTab`（页内按钮）与路由 watch 都走它。 */
async function applyTab(t) {
  if (t === mainTab.value) return
  // v173：两个月签都用月度键（YYYY-MM），月份恒双向同步。
  if (t === 'dashboard') dashMonth.value = achvMonth.value
  else if (t === 'achv') achvMonth.value = normAchvMonth(dashMonth.value)
  mainTab.value = t
  if (t === 'achv') { await loadAchievements(achvMonth.value); await loadYearAchievements() }
  else if (t === 'dashboard') await loadAchievements(dashMonth.value)
  else if (t === 'contracts') await loadContracts()
}

/* 浏览器前进/后退、或点标签栏切到本页的另一个子页 ⇒ 跟着 URL 走。 */
watch(() => (_route.query || {}).tab, function () {
  const t = tabFromUrl(_route.query)
  if (t !== mainTab.value) applyTab(t)
})

/** 把子页写进 URL（`replace`：切页签不产生历史记录，与退役前行为一致）。
 *  🔴 已经是目标状态就不 replace —— 重复 `router.replace` 同一 URL 会抛
 *     "Avoided redundant navigation"（vue-router 4），而且会多出一条无意义的路由记录。
 *     唯一的例外：URL 上还挂着一次性的 `edit_rule` / `new`，那种情况必须清掉它。 */
function syncTabUrl(t) {
  const q0 = _route.query || {}
  const cur = String(q0.tab || '')
  const want = (t === 'dashboard') ? '' : t
  if (cur === want && !q0.edit_rule && !q0.new) return
  const q = { ...q0 }
  delete q.edit_rule                    // 一次性编辑指令，消费过就不要再带回 URL
  delete q.new                          // 一次性新建指令（v765e），同上
  if (t === 'dashboard') delete q.tab   // 默认子页省略 ⇒ `/rebate` 与 `?tab=dashboard` 同义
  else q.tab = t
  _router.replace({ path: _route.path, query: q })
}

/* v387（2026-10-06）：把「档案管理 → xx」这类**提示文案**变成真能点到的入口。
   背景：`合约` 弹窗里原本有两句指路文案（「档案管理 → 供应商」「档案管理 → 品牌档案」），
   但它们是**死文本** —— 一句指向当时**并不存在**的页面（供应商档案页 v387 才有），
   另一句虽然指向存在的页面却点不动。老板按提示去找，找不到就以为系统坏了。
   现在：统一走 `goNav()`，**判据同源** + 无权限时给一句可读的 toast，而不是把用户推进空白页。
   🔴 v768：原函数收 `(path, label)` 两个参数，label 是**手抄的页名** ——
     正是不该手抄的东西（注册表改名它不会跟）。收敛后 `pageTitle(path)` 自动反查，
      两个调用点都少传一个参数，也就不可能传错。 */
let _routeEditDone = false
function _applyRouteEdit() {
  if (_routeEditDone) return
  const rid = Number((_route.query || {}).edit_rule || 0)
  if (!rid) return
  const r = (rules.value || []).find(x => Number(x.id) === rid)
  if (!r) return
  _routeEditDone = true          // 只认一次，避免保存后 loadRules 再次弹出
  openEdit(r)
}

/* v765e（2026-11-04）：「品牌报单日」卡片的空态要能**直达新建品牌规则**。
   背景：那张卡片说「去 返利目标 → 品牌 → 新建/编辑 → 报单模式选按固定星期 → 勾报单星期」——
   四个层级全靠记，还得认出是「品牌」维度不是「单品」。既然卡住的是「找到了还要再找」，
   就让入口把这四步一次走完：`/rebate?tab=rules&new=brand` 进来直接弹出新建弹窗、维度预设品牌。
   🔴 只认 `new=brand` 这一种：其它维度（单品/客户）没有对应的深链需求，
      放开任意 `new=<dim>` 等于给这个一次性指令开了个后门，将来谁传错值都会弹出一个
      「看起来像用户自己点的」新建窗。
   🔴 与 `edit_rule` 一样是**一次性**指令：消费后由 `syncTabUrl` 从 URL 清掉，
      否则按 F5 会再弹一次（用户会以为没保存成功）。 */
let _routeNewDone = false
function _applyRouteNew() {
  if (_routeNewDone) return
  if (String((_route.query || {}).new || '') !== 'brand') return
  _routeNewDone = true
  openCreate('brand')
  /* 消费完立即从 URL 摘掉 —— 只靠 `syncTabUrl`（切子页才执行）不够：
     用户可能进来就关掉弹窗、然后按 F5，那时 `_routeNewDone` 已被重置而 URL 上还挂着 `new`，
     于是又弹一次新建窗。**用户会以为上次没保存成功**，这是最难解释的一类困惑。
     这里只摘 `new`，不动 `edit_rule`（那条路径已有既有行为，不在这轮改）。 */
  const q = { ...(_route.query || {}) }
  delete q.new
  _router.replace({ path: _route.path, query: q }).catch(() => {})
}
const loading = ref(false)
const filterDim = ref('')
const filterActive = ref('')
// v112 R10：按归属合同筛选规则
const filterContract = ref('')

const showForm = ref(false)
// v122 拆分：表单状态与逻辑已迁入 TargetFormModal，本页只留「打开模式 + 选中的规则」
const formMode = ref('create')      // 'create' | 'edit' | 'dup'
const formRule = ref(null)          // 编辑/复制时的原始规则对象
const formPresetDim = ref('brand')  // 新建时的预设维度（入口按钮决定）
// 规则阶梯档位编辑器（达成率分档，UI 用百分比，落库转小数；to_pct=0 表示无上限→哨兵 999）
const MONTHS_12 = ['01','02','03','04','05','06','07','08','09','10','11','12']


const showSimulate = ref(false)
const simRuleId = ref('')
const simActual = ref(null)
const simResult = ref(null)
const showDetail = ref(false)
const detailRule = ref(null)

// v113 §2.3（#354 透明化面板 / #355 试算器共用）：算式链 Modal
const showCalc = ref(false)
const calcData = ref(null)      // 归一化后的试算结果（带 steps[] / tiers[]）
const calcTitle = ref('')
// What-if 覆盖项（不落库，供试算器临时改计法/舍入看差异）
const simScaleOverride = ref('')
const simRoundingMode = ref('')
const simRoundingDigits = ref(2)
// 规则冲突（异常预警区用）
const conflicts = ref([])

// v112 R17①：试算弹窗选中规则后带出目标值/单位提示（分维度与周期口径）
const simRuleTarget = computed(() => {
  const r = rules.value.find(x => String(x.id) === String(simRuleId.value))
  if (!r) return ''
  const t = r.target_type === 'amount' ? '¥' + fmt(r.target_value) : r.target_value + ' 件'
  return `目标 ${t} · ${dimText(r.dimension)} · ${periodText(r.period_type)} · ${r.scope_name || '全部供应商'}`
})
// #355：What-if 滑块上限（按选中规则目标值的 1.5 倍，至少 1）
const simSliderMax = computed(() => {
  const r = rules.value.find(x => String(x.id) === String(simRuleId.value))
  if (!r || !r.target_value) return 100000
  return Math.max(Number(r.target_value) * 1.5, 1)
})
// 选中规则名（试算结果标题用）
const simRuleName = computed(() => {
  const r = rules.value.find(x => String(x.id) === String(simRuleId.value))
  return r ? r.rule_name : ''
})
// 舍入对象 {mode, digits} → 文案
function roundingLabel(rd) {
  if (!rd) return '—'
  const m = { half_up: '四舍五入', up: '向上进位', down: '向下舍去' }[rd.mode] || rd.mode
  return m + (rd.digits != null ? (' · ' + rd.digits + ' 位') : '')
}

// 创建/更新规则被后端以 409 拦截（与已启用规则冲突）时，承载 conflicts 明细弹窗
const conflictInfo = ref(null)

// v112 R20：统一确认弹窗（危险操作红色按钮），替换原生 window.confirm
const confirmState = ref(null)
function openConfirm({ title, message, okText = '确定', danger = false, onOk }) {
  confirmState.value = { title, message, okText, danger, onOk }
}
function confirmClose() { confirmState.value = null }
function confirmOk() {
  const s = confirmState.value
  confirmState.value = null
  if (s && s.onOk) s.onOk()
}

// D4：品牌下拉候选（来自 brands 档案表），作用对象为品牌时提供候选 + 校验存在（决策：品牌必须先在档案创建）
const brandOptions = ref([])
// v113：品牌 id+name 列表（合同弹窗「品牌（可选）」下拉用；brandOptions 是 name 数组供规则弹窗 datalist 校验）
const brandList = ref([])
async function loadBrandOptions() {
  try {
    const list = await api('/api/brands?include_inactive=1')
    const arr = Array.isArray(list) ? list : (list.items || list.data || [])
    brandList.value = arr.map(b => ({ id: Number(b.id), name: String(b.name || '') })).filter(b => b.name)
    brandOptions.value = brandList.value.map(b => b.name)
  } catch (e) {}
}

// v113（对标国际 ERP 第一批 §1.3）：维度扩展 + 计法开关
// meta 承载枚举候选（维度 / 渠道 / 计法 / 舍入），前端直接消费，避免前后端各写一份。
const rebateMeta = ref({ data: {} })
async function loadRebateMeta() {
  try { rebateMeta.value = await api('/api/rebate-rules/meta') || { data: {} } } catch (e) {}
}
// v128：全局默认到货周期卡片已移除（/api/params 读写仍在，值冻结为当前 2，Forecast 兜底继续消费）

// v127：计算维度下拉已从创建弹窗移除（维度由入口按钮决定，后端锁定不可改）
// 计法候选（来自 meta.scale_options）
const scaleOptions = computed(() => (rebateMeta.value.data && rebateMeta.value.data.scale_options) || [
  { value: 'non_graduated', label: '全量按档' }, { value: 'graduated', label: '累进' },
])
// 舍入候选（来自 meta.rounding_options，What-if 试算器覆盖用）
const roundingOptions = computed(() => (rebateMeta.value.data && rebateMeta.value.data.rounding_options) || [
  { value: 'half_up', label: '四舍五入' }, { value: 'up', label: '向上进位' }, { value: 'down', label: '向下舍去' },
])

const filteredRules = computed(() => {
  return rules.value.filter(r => {
    if (filterDim.value && r.dimension !== filterDim.value) return false
    if (filterActive.value !== '' && String(r.is_active) !== filterActive.value) return false
    // v112 R10：contract_id=0 或缺失 = 独立规则（未挂合同），归入「独立规则」过滤组时同样可筛
    if (filterContract.value && String(r.contract_id || 0) !== String(filterContract.value)) return false
    return true
  })
})

function openCreate(presetDim) {
  formMode.value = 'create'
  formRule.value = null
  formPresetDim.value = presetDim || 'brand'
  showForm.value = true
}

function openEdit(r) {
  formMode.value = 'edit'
  formRule.value = { ...r }
  showForm.value = true
}

// v128：创建弹窗里点「编辑这条」—— 就地切到编辑该规则，弹窗不关（关了再开会像新建）
function onLoadExisting(r) {
  if (!r || !r.id) return
  formMode.value = 'edit'
  formRule.value = { ...r }
  showForm.value = true
}

// v112 R11：复制规则 —— 复制全部配置，清空生效期与 id（走新建）
function dup(r) {
  formMode.value = 'dup'
  formRule.value = { ...r }
  showForm.value = true
}

// 表单保存成功（由 TargetFormModal 回调）：刷新列表
//   v365：**不再在这里关弹窗** —— 当「停单/取消停单」顺带改变了报单期次时，要留在原地
//   让用户把回执看完（关掉了就等于没说过）；由表单自己决定何时 close()
//   （close → @close → showForm=false），无回执时行为与从前完全一致。
async function onRuleSaved() {
  await loadRules()
}

async function del(r) {
  // v112 R5/R20：删除=物理删除（含历史达成关联失效），停用请用「停用」按钮（可恢复）
  openConfirm({
    title: '物理删除规则',
    message: `确定「物理删除」规则「${r.rule_name}」吗？\n此操作不可恢复，历史达成关联将失效。\n如需暂时下线请用「停用」。`,
    okText: '物理删除', danger: true,
    onOk: async () => {
      try {
        await rebateApi.delete(r.id, true)
        toast('已删除', 'success')
        await loadRules()
      } catch (e) {
        toast('删除失败: ' + (e.message || ''), 'error')
      }
    },
  })
}

// v112 R5：停用=软删（is_active=0，列表可见可恢复）；启用=重新生效（若与现存启用规则冲突，后端 409 拦截）
async function toggleActive(r) {
  const next = r.is_active ? 0 : 1
  try {
    await rebateApi.update(r.id, { is_active: next })
    toast(next ? '已启用' : '已停用', 'success')
    await loadRules()
  } catch (e) {
    if (e.status === 409 && e.payload && Array.isArray(e.payload.conflicts) && e.payload.conflicts.length) {
      conflictInfo.value = {
        dimension: r.dimension,
        scopeName: r.scope_name || r.scope_key || '全部',
        // v125：冲突月份（跨「年度/单期」口径）
        monthsText: [...new Set((e.payload.conflicts || []).flatMap(c => c.months || []))].sort().join('、'),
        conflicts: e.payload.conflicts
      }
    } else {
      toast('操作失败: ' + (e.message || ''), 'error')
    }
  }
}

async function runSimulate() {
  if (!simRuleId.value || simActual.value == null || simActual.value === '') { toast('请选择规则并输入实际值', 'error'); return }
  try {
    const body = { rule_id: parseInt(simRuleId.value), actual_value: simActual.value }
    // #355 What-if：允许临时覆盖计法/舍入（不落库），看不同口径下返利差异
    if (simScaleOverride.value) body.scale_type = simScaleOverride.value
    if (simRoundingMode.value) body.rounding_mode = simRoundingMode.value
    if (simRoundingDigits.value != null && simRoundingDigits.value !== '') body.rounding_digits = Number(simRoundingDigits.value)
    const r = await rebateApi.simulate(body)
    // api() 已解开信封：r 即 data 载荷（含 steps[] / tiers[]）
    simResult.value = normalizeCalc(r)
  } catch (e) {
    toast('试算失败: ' + (e.message || ''), 'error')
  }
}

/* ---- v113 §2.3：算式链归一化 ----
 * /simulate（单条）与 /simulate-batch（批量）返回键名不一致：
 *   单条：rebate_amount / achievement / steps / tiers
 *   批量：rebate / achievement_pct / steps / tiers
 * 统一归一成前端渲染用的规范形状，避免模板里两套键名散落。
 */
function normalizeCalc(d) {
  if (!d) return null
  return {
    ruleName: d.rule_name || d.name || '',
    targetType: d.target_type || '',
    targetValue: d.target_value != null ? d.target_value : null,
    basisValue: d.basis_value != null ? d.basis_value : null,
    achievementPct: d.achievement_pct != null ? d.achievement_pct
      : (d.achievement != null ? d.achievement : null),
    triggered: d.triggered,
    rebate: d.rebate != null ? d.rebate : (d.rebate_amount != null ? d.rebate_amount : 0),
    rawRebate: d.raw_rebate != null ? d.raw_rebate : null,
    effectiveRate: d.effective_rate != null ? d.effective_rate : null,
    marginalRate: d.marginal_rate != null ? d.marginal_rate : null,
    scaleType: d.scale_type || '',
    scaleLabel: d.scale_label || '',
    rounding: d.rounding || null,
    detail: d.detail || d.note || '',
    steps: Array.isArray(d.steps) ? d.steps : [],
    tiers: Array.isArray(d.tiers) ? d.tiers : [],
  }
}

// 打开透明化算式链 Modal（d 为原始试算结果，内部归一化）
function openCalc(d, title) {
  const n = normalizeCalc(d)
  if (!n) { toast('暂无试算数据，请先在仪表盘/试算器生成', 'warn'); return }
  calcData.value = n
  calcTitle.value = title || n.ruleName || '返利算式'
  showCalc.value = true
}
// 规则列表/详情的「查看算式」：以 100% 达成（target_value）为例跑一次单条试算，再看算式
async function openRuleCalc(r) {
  try {
    const d = await rebateApi.simulate({ rule_id: r.id, actual_value: Number(r.target_value) || 0 })
    openCalc(d, r.rule_name)
  } catch (e) {
    toast('算式生成失败: ' + (e.message || ''), 'error')
  }
}
// 规则冲突加载（异常预警区用）；/conflicts 返回 { success, data:[...] }，api 解开后 d 可能是数组或对象
async function loadConflicts() {
  try {
    const d = await rebateApi.conflicts()
    conflicts.value = Array.isArray(d) ? d
      : (d && Array.isArray(d.conflicts)) ? d.conflicts
      : (d && d.data && Array.isArray(d.data)) ? d.data
      : []
  } catch (e) { conflicts.value = [] }
}
// 异常预警区：只聚合「列表里看不出来的」问题
// v153：删掉原「未填报」「预计不达标」两类 —— 它们在 KPI（预警规则数 / 生效目标数）与达成列表
//   （0% 行 + 红色预警行）里已各自表达过一次，异常区再复述只是**需要用户二次核对的摘要**；
//   而摘要与明细一旦不一致，用户会开始怀疑数据。留下的只有规则重复：两条同月目标在列表里
//   看起来都正常，正文任何位置都看不出来 → 这才是异常区不可替代的职责。
const anomalies = computed(() => {
  const list = []
  // v125：判重口径升级为「覆盖月份交集」——同品牌同月存在两条目标（含"单期 vs 年度"）
  if (conflicts.value.length) list.push({
    type: 'conflict', level: 'dan',
    text: `${conflicts.value.length} 组目标在同一品牌同一月份重复（返利会被重复计算，新建同月目标会被拦截）`,
    items: conflicts.value.map(c => {
      // /conflicts 返回「冲突对」{a, b, months}
      const ms = c.months || []
      const na = (c.a && c.a.rule_name) || (c.rule_name) || ('规则#' + (c.a && c.a.id))
      const nb = (c.b && c.b.rule_name) || ('规则#' + (c.b && c.b.id))
      return `${na} × ${nb}` + (ms.length ? `（${ms.join('、')}）` : '')
    }),
  })
  return list
})

// v132：异常条目点击分流 —— 把"只读警告"升级为"可闭环处理"（本次审计投入产出比最高的改进）
function onAnomalyClick(a) {
  // v153：异常区现只剩「规则重复」一类，分流简化为单分支
  if (!a || a.type !== 'conflict') return
  // 目标重复 → 冲突只发生在「已启用」规则之间，故切到目标与返利并只保留启用规则
  filterActive.value = '1'
  /* v396：走 `switchTab`（不再直接赋 `mainTab`）—— 它会把 `?tab=rules` 同步进 URL，
     否则页签条退役后「标签栏标题」与「页面显示」会对不上。 */
  switchTab('rules')
  toast('重复目标只可能出现在「已启用」规则之间，已为你筛出启用规则', 'warn')
}

// v123：图表筛选后，预警区与达成列表同步收窄（KPI 卡保持全量，不受影响）
const dashItemsFiltered = computed(() => {
  const m = dashboardModel.value
  if (!m || !Array.isArray(m.items)) return []
  const sel = (chartBrandSel.value || []).filter(Boolean)
  if (!sel.length) return m.items
  const set = new Set(sel)
  return m.items.filter(it => {
    const nm = String(it.rule?.scope_name || it.rule?.scope_key || '')
    return set.has(nm) || set.has(String(it.rule?.scope_key || ''))
  })
})

/* ===================== v123：全年月度达成柱状图 =====================
   口径：销量达成取「达成填报」rebate_achievements；没填的月份就是 0，不插值。
   返利一律由后端 simulate-batch 产出，前端不镜像算法。                    */
const chartYear = ref(String(new Date().getFullYear()))
const chartBrandSel = ref([])      // 空 = 全部品牌
const yearAchv = ref([])           // 全年达成（与单月 achievements 分开，互不污染）
const chartLoading = ref(false)
const chartMatrix = ref(null)
let _chartSeq = 0

const chartYearOptions = computed(() => {
  const set = new Set([Number(chartYear.value), new Date().getFullYear()])
  // v186：年份口径统一走 ruleYear（target_year > 生效期年份 > 当前年）——
  //   与 ruleCoversMonth 内部的年份判定同源，避免"下拉里有这个年份、图表却一根柱都不画"。
  for (const r of (rules.value || [])) set.add(ruleYear(r))
  return [...set].sort((a, b) => b - a)
})

// 品牌候选 = **本年度确有品牌目标**的品牌名（v185 R7）。
// 判据与图表消费方 buildYearMatrix **逐字同源**：∃ 月 m 使
//   ruleCoversMonth(r, year, m) 且 monthTargetOf(r, year, m) > 0
//   ⇒ 候选里出现的品牌，图表必然画得出至少一根柱 —— 「选中后整页空白」不再可能。
// v185 前取「品牌档案全量（含已停用）∪ 规则里出现过的品牌名」：档案里那些本年度没有目标的品牌
//   被选中后图表与列表全空、而顶部 KPI 仍照常显示 ⇒ 用户以为页面坏了。
// ⚠️ 判据**不得**依赖 chartBrandSel：buildYearMatrix 的 measure / kept 会随选中态变化，
//    一旦引用就成环（候选 → 选中 → measure → 候选）。
// v186：谓词换成共享的 ruleCoversMonth —— 原来调的 hook 版 ruleActiveInMonth 已删除；
//   它按生效期逐月裁剪，会把"分解里有目标、生效期没覆盖"的月份判掉，与图表消费方同源但口径错。
const chartBrandList = computed(() => {
  const y = Number(chartYear.value)
  const set = new Set()
  for (const r of (rules.value || [])) {
    if (!r || r.dimension !== 'brand') continue
    const nm = String(r.scope_name || r.scope_key || '').trim()
    if (!nm || set.has(nm)) continue
    for (let m = 1; m <= 12; m++) {
      if (ruleCoversMonth(r, y, m) && monthTargetOf(r, y, m) > 0) { set.add(nm); break }
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh')).map(name => ({ id: name, name }))
})

// v185 R7 配套：候选随「年份切换 / 规则增删」变化后，把已选中但已不在候选里的品牌剔掉。
// 不剔会留下**看不见的筛选** —— chip 与按钮徽标都不显示它、图表却空着，比原痛点更难排查。
// 首次挂载 chartBrandSel 为空 ⇒ 不会误弹。
watch(chartBrandList, (list) => {
  const cur = (chartBrandSel.value || []).filter(Boolean)
  if (!cur.length) return
  const ok = new Set((list || []).map(x => x.name))
  const gone = cur.filter(b => !ok.has(b))
  if (!gone.length) return
  chartBrandSel.value = cur.filter(b => ok.has(b))
  toast(`已取消筛选：${gone.join('、')}（${chartYear.value} 年无品牌目标）`, 'warn')
})

const chartBase = computed(() => buildYearMatrix({
  year: chartYear.value,
  rules: rules.value || [],
  achievements: yearAchv.value || [],
  brandSel: chartBrandSel.value || [],
}))

async function loadYearAchv() {
  chartLoading.value = true
  try {
    const d = await api('/api/rebate-achievements?year=' + encodeURIComponent(chartYear.value))
    const list = Array.isArray(d) ? d : (d && Array.isArray(d.data) ? d.data : [])
    yearAchv.value = list
  } catch (e) {
    yearAchv.value = []
  } finally {
    chartLoading.value = false
  }
}

// 返利试算：每月每条规则两档（目标档 / 达成档），一次请求带 item 级 ref_date
async function runChartSim() {
  const base = chartBase.value
  if (!base || !base.hasAny) { chartMatrix.value = base; return }
  const seq = ++_chartSeq
  const { items, keys } = buildSimItems(base)
  if (!items.length) { chartMatrix.value = base; return }
  try {
    const res = await rebateApi.simulateBatch({ items })
    if (seq !== _chartSeq) return
    const m = JSON.parse(JSON.stringify(base))
    applySimResults(m, (res && res.results) || [], keys)
    chartMatrix.value = m
  } catch (e) {
    // 试算失败也要显示销量，返利降为 0，不整块空白
    if (seq === _chartSeq) chartMatrix.value = base
  }
}

let _chartTimer = null
function scheduleChart() {
  if (mainTab.value !== 'dashboard') return
  clearTimeout(_chartTimer)
  _chartTimer = setTimeout(() => { loadYearAchv(); runChartSim() }, 200)
}
function onChartYear(y) { chartYear.value = String(y); scheduleChart() }
// 注意：mainTab 定义在下方，必须用 getter 惰性取值，直接写 mainTab 会触发 TDZ
watch([chartYear, chartBrandSel, () => rules.value, () => mainTab.value], scheduleChart)
watch(yearAchv, runChartSim)

async function loadRules() {
  loading.value = true
  try {
    // v112 R5：include_inactive=1 —— 停用规则也要加载，否则无法恢复/筛选「已停用」
    const d = await rebateApi.list(1)
    rules.value = d.rules || d.data || d || []
    _applyRouteEdit()
    /* v765e：`?new=brand` 直达新建。**放在 edit 之后** —— 两个一次性指令同时挂在 URL 上时
       （不该发生，但 URL 是用户可手改的）以「打开已有那一条」为准：那是有具体对象的动作，
       比"开个空白新建窗"更可能是本意。 */
    _applyRouteNew()
  } catch (e) {
    // 静默
  } finally {
    loading.value = false
  }
}

function dimText(d) { return d === 'brand' ? '品牌' : d === 'product' ? '单品' : d }
function periodText(p) { return { month: '月', quarter: '季', year: '年', custom: '自定义' }[p] || p }
function triggerText(t) { return t === 'on_target' ? '达成即返' : t === 'tiered' ? '阶梯' : t }
function rebateText(r) {
  // v360：rate 用 `!= null` 判 —— 用户填的 **0%**（该目标确实没有返利）是**有效值**，
  //   用 truthy 会把已合法保存的 0 显示成「—」，看起来像"没填"（静默，且与「保存时 0 是允许的」自相矛盾）。
  //   下面 fixed 那行**保持 truthy**：固定金额 0 目前仍被后端拦（存不进库），显示「—」不产生歧义。
  if (r.rebate_basis === 'rate') return (r.rebate_rate != null && r.rebate_rate !== '') ? (r.rebate_rate * 100).toFixed(1) + '%' : '—'
  return r.rebate_amount ? '¥' + r.rebate_amount : '—'
}
function fmtTarget(r) {
  if (r.target_type === 'amount') return '¥' + fmt(r.target_value)
  return r.target_value + ' 件'
}
// v156/v173：达成填报「本月目标」列 —— 取 row.monthTarget（由规则自身口径推出的该月目标）。
//   v173 起页面只有月度口径，原来「其它口径回退年度目标值」的分支已随下拉删除。
function fmtAchvTarget(row) {
  const t = row.monthTarget
  if (t == null || t === '') return '—'
  if (row.target_type === 'amount') return '¥' + fmt(t)
  return t + ' 件'
}
function fmt(n) {
  if (n == null) return '—'
  return Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}
// v112 R25：长金额缩写 —— ≥1亿 显示「1.2亿」、≥1万 显示「1.2万」，防 KPI 卡溢出
function fmtShort(n) {
  if (n == null) return '—'
  const v = Number(n)
  if (Math.abs(v) >= 1e8) return (v / 1e8).toFixed(1).replace(/\.0$/, '') + '亿'
  if (Math.abs(v) >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0$/, '') + '万'
  return fmt(v)
}
// v112 R41：状态直接消费后端返回的 status（服务端日期判定，跨时区/改时钟不再漂移）；
// 老后端/无字段时按 is_active 兜底。
function statusOf(r) {
  const map = {
    inactive: { cls: '', text: '停用' },
    upcoming: { cls: 'warn', text: '未开始' },
    active: { cls: 'ok', text: '进行中' },
    expired: { cls: '', text: '已结束' },
  }
  return map[r.status] || (r.is_active ? map.active : map.inactive)
}
function openDetail(r) { detailRule.value = r; showDetail.value = true }
// v112 R43：threshold 展示侧 clamp 到 (0,1]，防绕过 API 直插越界数据导致显示/判断错乱
function thresholdText(r) {
  const t = Number(r.trigger_threshold) || 1
  const c = Math.min(1, Math.max(0.01, t))
  return (c * 100).toFixed(0) + '%'
}
function tierList(r) {
  try {
    const a = typeof r.tiers_json === 'string' ? JSON.parse(r.tiers_json) : (r.tiers_json || [])
    return Array.isArray(a) ? a : []
  } catch (e) { return [] }
}

/* ---- 达成填报 Tab（v109：无 API / 手动上传客户的达成数据入口） ---- */
// v173：达成数据**只有一个月度桶**（period_month = YYYY-MM）。
//   权威口径见后端 domain/rebate_period.py 文首：「两条规则是否重复，不看 period_type，
//   只看实际覆盖哪些月份」（v125）、「年度与单期不再是两种口径 —— 它们只是月表里占
//   12 格还是占 1 格的差别」（v126）。三个消费方也全部按月键读：
//     ① 仪表盘「全年月度对比」→ useMonthlyAchv.buildYearMatrix（achvMap 键含 period_month）
//     ② 预报页返利冲刺看板   → /api/rebate-achievements?month=YYYY-MM
//     ③ 返利合同计提         → _contract_year_achieved（本次一并改成按月读）
//   故此处不再有「周期口径」选择器：写入端恒写月度桶，规则自身的 period_type 只决定
//   「本月目标」怎么取（见 monthTargetOf），并在表格「周期」列作为**读数**显示。
const achvMonth = ref(new Date().toISOString().slice(0, 7))
/** 把任意期次值归一到 YYYY-MM（唯一合法桶键）。历史遗留的季/年键归到该期首月，
 *  保证即使有外部写入把非月键塞进来，页面也不会把用户再带回非月桶。 */
function normAchvMonth(v) {
  const s = String(v ?? '').trim()
  const m = /^(\d{4})-(\d{1,2})$/.exec(s)
  if (m) return m[1] + '-' + String(m[2]).padStart(2, '0')
  const q = /^(\d{4})-?Q([1-4])$/i.exec(s)
  if (q) return q[1] + '-' + String((Number(q[2]) - 1) * 3 + 1).padStart(2, '0')
  const y = /^(\d{4})$/.exec(s)
  if (y) return y[1] + '-' + new Date().toISOString().slice(5, 7)
  return new Date().toISOString().slice(0, 7)
}
// 规则周期口径的中文读数（表格「周期」列）。与 periodText() 的「月/季/年」不同：
// 这里是要让人一眼看懂「本月目标」的来源，故用双字词。
const ACHV_PERIOD_LABELS = { month: '月度', quarter: '季度', year: '年度', custom: '自定义' }
const dashMonth = ref(new Date().toISOString().slice(0, 7))
const achievements = ref([])
const achvRows = ref([])
const achvLoading = ref(false)
const achvImpOpen = ref(false)
const achvImpFile = ref(null)
const achvImpFileName = ref('')
const achvImporting = ref(false)
// v112 R34：导入干跑预览结果（{imported, skipped, errors}），确认后才真正导入
const achvPreview = ref(null)
// v156：全年月度对比（目标 vs 达成）—— 按月份维度横向对比，需要全年 12 月达成数据
const yearAchievements = ref([])
// v173：月份口径唯一（YYYY-MM），年份恒取月份键前 4 位；原来「年口径下 achvMonth 本身就是年份」
//   那条分支随下拉一起删除。
const currentYear = computed(() => String(achvMonth.value).split('-')[0])
async function loadYearAchievements() {
  try {
    const list = await api('/api/rebate-achievements?year=' + encodeURIComponent(currentYear.value))
    yearAchievements.value = Array.isArray(list) ? list : []
  } catch (e) { yearAchievements.value = [] }
}
// 对比表口径：存在金额类年度规则→按金额汇总，否则按数量汇总（不跨口径相加）
const achvMeasure = computed(() => {
  const rs = rules.value.filter(r => r.is_active && r.period_type === 'year')
  return rs.some(r => r.target_type === 'amount') ? 'amount' : 'quantity'
})
// 全年 1~12 月：月度目标（monthTargetOf 求和）+ 实际达成（yearAchievements 按月份归集）
const yearMonthRows = computed(() => {
  const yr = Number(currentYear.value)
  if (!yr) return []
  const active = rules.value.filter(r => r.is_active)
  const measure = achvMeasure.value
  const out = []
  for (let m = 1; m <= 12; m++) {
    let tAmt = 0, tQty = 0
    for (const r of active) {
      const t = monthTargetOf(r, yr, m)
      if (r.target_type === 'quantity') tQty += t; else tAmt += t
    }
    const key = yr + '-' + String(m).padStart(2, '0')
    let aAmt = 0, aQty = 0, aRebate = 0
    for (const a of yearAchievements.value) {
      if (String(a.period_month || '').slice(0, 7) === key) {
        aAmt += Number(a.actual_amount) || 0
        aQty += Number(a.actual_qty) || 0
        aRebate += Number(a.actual_rebate) || 0
      }
    }
    const target = measure === 'amount' ? tAmt : tQty
    const ach = measure === 'amount' ? aAmt : aQty
    const rate = target > 0 ? (ach / target * 100) : null
    const fmtT = measure === 'amount' ? ('¥' + fmt(target)) : (fmt(target) + ' 件')
    const fmtA = measure === 'amount' ? ('¥' + fmt(ach)) : (fmt(ach) + ' 件')
    out.push({
      m,
      targetText: target > 0 ? fmtT : '—',
      achText: fmtA,
      rateText: rate == null ? '—' : rate.toFixed(1) + '%',
      rateCls: rate == null ? '' : (rate >= 100 ? 'val-ok' : rate >= 80 ? 'val-warn' : ''),
      // v160：实际返利恒为元，不参与上面的 amount/quantity 口径切换；未录入显示「—」而非 ¥0
      rebateText: aRebate > 0 ? ('¥' + fmt(aRebate)) : '—',
    })
  }
  return out
})

const achvFilledCount = computed(() => achvRows.value.filter(r => r.achId).length)

// v112 R39：product 维度「名称/条码 → 商品 ID」映射 —— Excel 导入未匹配到商品档案时
// 达成行 scope_key 是原文（名称/条码），与规则的 scope_key（商品 ID）不一致导致行不合并、
// 仪表盘算不到该规则。这里用商品主档补齐映射，让两边键对齐。
const productRefs = ref({ byName: new Map(), byBarcode: new Map() })
// v122：商品名候选（规则弹窗「作用对象」datalist 用）—— 之前商品维度候选为空，用户只能手填商品 ID
// 🔴 v702：作用对象已统一为供应商 ⇒ 本候选**不再传给规则弹窗**（props 仍保留以便回退）。
//    `productRefs` / `resolveProductKey` 必须留着 —— 达成行的「名称/条码 → 商品 ID」键对齐仍在用（见上）。
const productNames = ref([])

/* v702：作用对象候选 = 供应商（contacts type='supplier'）。
   🔴 用服务端 `type=supplier` 过滤，不在前端从 contacts 全量里筛 —— 客户有 700+ 条，
      前端筛会把 700 条全拉下来，拖慢首屏且容易漏（分页只回一页）。
   🔴 一次取 500（生产 38 个，留足余量）；取不到时**不清空旧值**、也不假装有候选 ——
      弹窗里会显示"没有匹配的供应商"，用户能立刻看出是档案问题而不是系统卡了。 */
const supplierOptions = ref([])
async function loadSuppliers() {
  try {
    const d = await api('/api/contacts?type=supplier&limit=500')
    const items = Array.isArray(d) ? d : ((d && d.items) || [])
    supplierOptions.value = items.filter(x => x && x.id != null && String(x.name || '').trim())
  } catch (e) { /* 加载失败不阻断页面：弹窗内会显示"没有匹配的供应商" */ }
}
async function loadProductRefs() {
  try {
    const d = await api('/api/products/grid')
    const items = Array.isArray(d) ? d : (d.items || [])
    const byName = new Map(), byBarcode = new Map()
    const names = []
    for (const p of items) {
      const pid = String(p.id)
      if (p.name) {
        byName.set(String(p.name).trim().toLowerCase(), pid)
        const nm = String(p.name).trim()
        if (nm) names.push(nm)
      }
      if (p.barcode) byBarcode.set(String(p.barcode).trim(), pid)
    }
    productRefs.value = { byName, byBarcode }
    productNames.value = names
  } catch (e) { /* 映射加载失败不阻塞，键保持原文 */ }
}
function resolveProductKey(key) {
  const s = String(key ?? '').trim()
  if (/^\d+$/.test(s)) return s // 已是商品 ID
  const { byName, byBarcode } = productRefs.value
  if (!byName.size) return s
  return byBarcode.get(s) || byName.get(s.toLowerCase()) || s
}

/* v396（2026-10-08）：页签条退役后，本函数只剩**页内**入口在用（异常区分流、
   预警区跳转、以及各处「去填报 / 看规则」按钮）。切页逻辑已抽到 `applyTab`，
   URL 同步抽到 `syncTabUrl` —— 三处（页内按钮 / 路由 watch / 弹窗直达）共用同一份实现。
   🔴 先同步 URL 再切页：标签栏读的是 URL ⇒ 两者同时到位，不会出现"标题先说、
      页面后到"的错位帧。 */
async function switchTab(t) {
  syncTabUrl(t)
  await applyTab(t)
}

/** 「周期」列的 hover 说明：讲清「本月目标」这个数是怎么来的 / 为什么为空。
 *  它承载的是**取数口径**（不是可由页面自证的废话），故必须解释而不可省略。 */
function achvPeriodTip(pt, ym, hasTarget, hasStart) {
  const label = ACHV_PERIOD_LABELS[pt] || '—'
  if (pt === 'year') {
    return hasTarget ? `年度目标 · 取自当月分解额`
                     : `年度目标 · 当月无分解额，故为空`
  }
  if (hasTarget) {
    return hasStart ? `整额目标落在生效起始月`
                    : `整额目标按月适用`
  }
  return `当月不在生效起始月，目标为空`
}

/** 把「启用中的目标规则」与「已填报达成」合并成可编辑行。
 *  纳入规则的门禁 = `ruleCoversMonth`（v186）：该月**有目标可言**就纳入。
 *  无对应规则的达成行（用户已手动录入 / 历史导入）仍保留，否则导入数据会"看不见"。 */
function buildAchvRows() {
  const byKey = new Map()
  // v156/v173：本月的「本月目标」必须是「所选月份的月度目标」（monthTargetOf），绝不能用年度总额
  //   target_value 去比月度达成（否则年度 868 万 vs 月度 32 万 = 3.7% 失真）。口径与仪表盘排行同源。
  //   v173：取哪一格由**规则自己的 period_type** 决定（年度→monthly_amounts[MM]，单期→生效起始月整额），
  //   不再由用户选的「周期口径」决定 —— 用户选口径时其实是在选存储桶，那是实现细节。
  // v186：原来用本地的 ruleEffectiveInMonth（按生效期逐月裁剪）—— 年度规则 12 个月分解齐全、
  //   生效期只写 9 月时，8 月这行会**根本不出现**（或退化成"没有对应规则"的历史行），
  //   用户连"8 月目标 95 万、达成 32.4 万"都看不到，更没法在页面上补填。
  const ym = normAchvMonth(achvMonth.value)
  const yy = Number(ym.split('-')[0]) || 0
  const mm = Number(ym.split('-')[1]) || 0
  for (const r of rules.value.filter(x => x.is_active && ruleCoversMonth(x, yy, mm))) {
    const key = `${r.dimension}::${r.scope_key || ''}`
    const pt = ACHV_PERIOD_LABELS[r.period_type] ? r.period_type : 'custom'
    const monthTarget = monthTargetOf(r, yy, mm)
    const hasTarget = !!r.target_type && (Number(monthTarget) || 0) > 0
    byKey.set(key, {
      key,
      dimension: r.dimension,
      scope_key: r.scope_key || '',
      scope_name: r.scope_name || r.scope_key || '全部',
      target_type: r.target_type,
      target_value: r.target_value,
      monthTarget,
      periodLabel: ACHV_PERIOD_LABELS[pt] || '',
      periodTitle: achvPeriodTip(pt, ym, hasTarget, !!r.effective_start),
      achId: null, achAmount: null, achQty: null, achRebate: null, source: '', note: '',
    })
  }
  for (const a of achievements.value) {
    // v112 R39：product 维度先把 名称/条码 解析成商品 ID，再与规则 key 匹配合并
    let sk = a.scope_key || ''
    if (a.dimension === 'product') sk = resolveProductKey(sk)
    const key = `${a.dimension}::${sk}`
    const hit = byKey.get(key)
    if (hit) {
      hit.achId = a.id
      hit.achAmount = a.actual_amount
      hit.achQty = a.actual_qty
      hit.achRebate = a.actual_rebate
      hit.source = a.source
      hit.note = a.note || ''
    } else {
      // 没有对应规则的达成行（历史导入 / 规则已停用或过期）—— 仍要显示，否则用户无法清除它。
      // 「周期」列留空并说明原因，而不是硬套一个规则口径。
      byKey.set(key, {
        key, dimension: a.dimension, scope_key: sk,
        scope_name: a.scope_name || sk,
        target_type: '', target_value: 0, monthTarget: 0,
        periodLabel: '', periodTitle: '这一行没有对应的目标规则（历史导入，或规则已停用 / 已过期）',
        achId: a.id, achAmount: a.actual_amount, achQty: a.actual_qty, achRebate: a.actual_rebate,
        source: a.source, note: a.note || '',
      })
    }
  }
  achvRows.value = [...byKey.values()]
}

// v173：月份变更。唯一合法的桶键是 YYYY-MM，先归一再刷新（<input type="month"> 清空时
//   v-model 会变成 ''，若直接拿去请求，后端 _norm_month 会回落到当月 —— 前端先补当月，
//   避免「URL 上是本月、界面显示空」这种两处不一致）。
function onAchvMonth() {
  achvMonth.value = normAchvMonth(achvMonth.value)
  loadAchievements(); loadYearAchievements()
}

// v112 R15：仪表盘/达成填报切月份竞态保护 —— 旧请求晚返回不覆盖新月份
let achvReqSeq = 0
async function loadAchievements(month) {
  const m = month || achvMonth.value
  const seq = ++achvReqSeq
  achvLoading.value = true
  try {
    const list = await api('/api/rebate-achievements?month=' + encodeURIComponent(m))
    if (seq !== achvReqSeq) return // 已有更新的请求发出，丢弃本次旧结果
    achievements.value = Array.isArray(list) ? list : []
  } catch (e) {
    if (seq !== achvReqSeq) return
    achievements.value = []
    toast('达成数据加载失败: ' + (e.message || ''), 'error')
  } finally {
    if (seq === achvReqSeq) {
      achvLoading.value = false
      buildAchvRows()
    }
  }
}

// v112 R14：行内编辑 300ms 防抖（连续改多个单元格只发一次请求）+ 行级保存中禁用 + 失败还原原值、新值保留供「点击重试」
const achvTimers = {}
const achvSaving = ref({})
const achvFail = ref({})
async function saveAchv(row) {
  // v112 R45：显式 0 视为有效达成（用户可能想记录"本月为 0"），仅三个输入都为 null/空才不落库
  // v160：判空必须带上 achRebate —— 否则「只填实际返利」的新行会被判为无内容、整个输入被丢掉
  if (!row.achId && row.achAmount == null && row.achQty == null && row.achRebate == null) {
    row.__orig = null; row.__pending = null; return
  }
  // 首次编辑该行时记录原值快照（失败还原基准），已有快照则保留
  if (row.__orig == null) row.__orig = { achAmount: row.achAmount, achQty: row.achQty, achRebate: row.achRebate }
  row.__pending = { achAmount: row.achAmount, achQty: row.achQty, achRebate: row.achRebate }
  delete achvFail.value[row.key]
  clearTimeout(achvTimers[row.key])
  achvTimers[row.key] = setTimeout(() => doSaveAchv(row), 300)
}
async function doSaveAchv(row) {
  const p = row.__pending || { achAmount: row.achAmount, achQty: row.achQty, achRebate: row.achRebate }
  if (!row.achId && p.achAmount == null && p.achQty == null && p.achRebate == null) {
    row.__orig = null; row.__pending = null; return
  }
  const amount = Number(p.achAmount) || 0
  const qty = Number(p.achQty) || 0
  const rebate = Number(p.achRebate) || 0
  achvSaving.value[row.key] = true
  try {
    const r = await api('/api/rebate-achievements', {
      method: 'POST',
      body: {
        period_month: achvMonth.value,
        dimension: row.dimension,
        scope_key: row.scope_key,
        scope_name: row.scope_name,
        actual_amount: amount,
        actual_qty: qty,
        actual_rebate: rebate,
        source: 'manual',
        note: row.note || '',
      },
    })
    if (r && r.item) { row.achId = r.item.id; row.source = r.item.source }
    // 保存成功：把最终落库值写回行（含重试场景，input 显示最终值）
    row.achAmount = amount
    row.achQty = qty
    row.achRebate = rebate
    row.__orig = null
    row.__pending = null
    delete achvFail.value[row.key]
    toast('已保存', 'success')
  } catch (e) {
    // 失败还原原值；用户改过的新值保留在 __pending，点「点击重试」用新值再发
    if (row.__orig) { row.achAmount = row.__orig.achAmount; row.achQty = row.__orig.achQty; row.achRebate = row.__orig.achRebate }
    achvFail.value[row.key] = true
    toast('保存失败: ' + (e.message || ''), 'error')
  } finally {
    achvSaving.value[row.key] = false
  }
}
// 失败后点击重试：以 __pending（用户改过的新值）再次提交
function retryAchv(row) {
  if (row.__orig == null && row.__pending == null) {
    row.__pending = { achAmount: row.achAmount, achQty: row.achQty, achRebate: row.achRebate }
  }
  doSaveAchv(row)
}

async function delAchv(row) {
  if (!row.achId) return
  // v112 R20：统一确认弹窗。v160：文案涵盖实际返利 —— 清除是整行删除，会一并带走返利金额。
  openConfirm({
    title: '清除达成与实际返利',
    message: `确认清除「${row.scope_name}」${achvMonth.value} 的达成与实际返利数据？\n清除后该行恢复为未填报（实际返利会从仪表盘返利柱上消失）。`,
    okText: '清除', danger: true,
    onOk: async () => {
      try {
        await api('/api/rebate-achievements/' + row.achId, { method: 'DELETE' })
        row.achId = null; row.achAmount = null; row.achQty = null; row.achRebate = null; row.source = ''
        delete achvFail.value[row.key]
        toast('已清除', 'success')
      } catch (e) {
        toast('清除失败: ' + (e.message || ''), 'error')
      }
    },
  })
}

function onAchvFile(e) {
  const f = e.target.files?.[0] || null
  achvImpFile.value = f
  achvImpFileName.value = f?.name || ''
  achvPreview.value = null // v112 R34：换文件后旧预览失效
}

// v112 R34：干跑校验预览（后端 preview=1 不落库，返回可导入行数与逐行提示）
async function previewAchvImport() {
  if (!achvImpFile.value) return
  achvImporting.value = true
  try {
    const fd = new FormData()
    fd.append('file', achvImpFile.value)
    fd.append('month', achvMonth.value)
    fd.append('preview', '1')
    const r = await api('/api/rebate-achievements/import', { method: 'POST', raw: true, body: fd, timeout: 60000 })
    achvPreview.value = r || {}
    const errs = (r?.errors || []).length
    if (errs) toast(`预览完成：${r?.imported ?? 0} 行可导入，${errs} 处提示`, 'warn')
    else toast(`预览完成：${r?.imported ?? 0} 行可导入`, 'success')
  } catch (e) {
    toast('预览失败: ' + (e.message || ''), 'error')
  } finally {
    achvImporting.value = false
  }
}

async function runAchvImport() {
  if (!achvImpFile.value) return
  achvImporting.value = true
  try {
    const fd = new FormData()
    fd.append('file', achvImpFile.value)
    fd.append('month', achvMonth.value)
    // v112 R35：10MB Excel 解析 + upsert 在低配服务器可能超 20s 默认超时，显式放宽到 60s
    const r = await api('/api/rebate-achievements/import', { method: 'POST', raw: true, body: fd, timeout: 60000 })
    const errs = r?.errors || []
    if (errs.length) toast(`导入完成 ${r?.imported ?? 0} 行，${errs.length} 处提示`, 'warn')
    else toast(`导入完成：${r?.imported ?? 0} 行`, 'success')
    achvImpOpen.value = false
    achvImpFile.value = null
    achvImpFileName.value = ''
    achvPreview.value = null
    await loadAchievements()
  } catch (e) {
    toast('导入失败: ' + (e.message || ''), 'error')
  } finally {
    achvImporting.value = false
  }
}

// ---- v171：修改日志（达成填报页的字段级留痕）--------------------------------
// 数据源 = 后端 entity_change_logs（与商品档案/客户档案/销售订单的「修改记录」同一张
// 表、同一套写入设施），由本页三条写路径（填报 / 清除 / Excel 导入）在事务提交后写入。
// 故前端**只读**：不在前端造第二条留痕路径，否则同一个「谁改了什么」会有两份答案。
const ACHV_LOG_PAGE = 200
// v172：「达成填报」与「目标与返利」两个页签**共用一个弹窗**（同一份模板、同一套渲染），
// 由 source 切数据源。复制出第二份弹窗意味着以后每改一处渲染都要记得改两遍，早晚漂移。
const ACHV_LOG_ACT_CLS = {
  create: 'ok', update: 'info', delete: 'bad', import: 'warn',
  tier_add: 'warn', tier_del: 'bad',
}
const ACHV_LOG_SRC = {
  achv: '/api/rebate-achievements/audit',   // 达成填报（rebate_achievement）
  rule: '/api/rebate-rules/audit',          // 目标与返利（rebate_rule）
}
const achvLogOpen = ref(false)
const achvLogSource = ref('achv')
const achvLogLoading = ref(false)
const achvLogItems = ref([])
const achvLogTotal = ref(0)
const achvLogKeyword = ref('')
const achvLogThisPeriod = ref(false)

function achvLogActCls(r) { return ACHV_LOG_ACT_CLS[r.action] || '' }
function achvLogVal(r, which) {
  const v = String((which === 'old' ? r.old_value : r.new_value) ?? '')
  if (v === '') return '—'
  // v172：该不该千分位由**后端**告知（numeric 标志）——前端不再维护一份「哪些字段是数字」
  // 的清单：那种清单必然与后端的字段语义漂移，而且每新增一个金额字段都要改两处。
  if (!r.numeric) return v
  const n = Number(v)
  return isFinite(n) ? n.toLocaleString('zh-CN') : v
}
async function loadAchvLog(append = false) {
  achvLogLoading.value = true
  try {
    const q = ['limit=' + ACHV_LOG_PAGE, 'offset=' + (append ? achvLogItems.value.length : 0)]
    // 默认**不按期次筛**：追溯时若被页面上当前选中的月份悄悄缩小视野，
    // 「上个月是谁改的」在自己没注意选了本月时就会永远查不到。
    // 「只看本期」只对达成填报有意义（规则没有期次概念）—— 该页签下复选框本身也不渲染，
    // 这里再收一道，保证任何调用路径都不会给规则日志带上 month。
    if (achvLogSource.value === 'achv' && achvLogThisPeriod.value) {
      q.push('month=' + encodeURIComponent(achvMonth.value || ''))
    }
    if (achvLogKeyword.value) q.push('keyword=' + encodeURIComponent(achvLogKeyword.value))
    const r = await api(ACHV_LOG_SRC[achvLogSource.value] + '?' + q.join('&'))
    // ⚠️ api() 已解开一层信封（client.js：`data.data !== undefined ? data.data : data`），
    // 这里拿到的就是 { items, total, limit, offset }。若再读一次 r.data 会恒为 undefined，
    // 表现为「后端有记录、弹窗却永远空」——v171 首版即踩此坑，勿改回。
    const d = r || {}
    const items = d.items || []
    achvLogItems.value = append ? achvLogItems.value.concat(items) : items
    achvLogTotal.value = d.total || 0
  } catch (e) {
    toast('修改日志载入失败: ' + (e.message || ''), 'error')
  } finally {
    achvLogLoading.value = false
  }
}
function openAchvLog() {
  achvLogSource.value = 'achv'
  achvLogOpen.value = true
  achvLogKeyword.value = ''
  achvLogThisPeriod.value = false
  loadAchvLog(false)   // 打开即刷新：别人刚做的改动要当场看得见
}
// v172：「目标与返利」页（返利规则）的修改日志 —— 同一个弹窗、同一套渲染，
// 只换数据源；该页签没有「期次」概念，故不显示「只看本期」。
function openRuleLog() {
  achvLogSource.value = 'rule'
  achvLogOpen.value = true
  achvLogKeyword.value = ''
  achvLogThisPeriod.value = false
  loadAchvLog(false)
}
function reloadAchvLog() { loadAchvLog(false) }
function loadMoreAchvLog() { loadAchvLog(true) }

function downloadAchvTemplate() {
  // v160：模板增列「实际返利」—— 它是仪表盘返利柱的唯一数据来源，必须能整月批量导入，
  //   否则只能一行行手填（Hermes 回写走 API，不走这张表）。
  const header = ['月份', '维度', '作用对象', '实际达成金额', '实际达成数量', '实际返利', '备注']
  const sample = [achvMonth.value, '品牌', '蒙牛', '120000', '', '8800', '示例行，导入前请删除']
  const csv = header.join(',') + '\n' + sample.join(',') + '\n'
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = '达成与实际返利导入模板.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}

/** v160：来源标签统一映射。「AI 自动回填」= Hermes 经 API / MCP 与 ERP 对接后写入
 *  （source='api'）；此前被并入「手工」，用户分不清一条数是人填的还是机器回填的。 */
function achvSourceText(s) {
  return { manual: '手工', excel: 'Excel', api: 'AI 自动回填' }[s] || '手工'
}

function achvRateText(row) {
  const t = row.monthTarget
  if (!row.target_type || !t) return '—'
  const ach = row.target_type === 'amount' ? (row.achAmount || 0) : (row.achQty || 0)
  if (!row.achId && !ach) return '—'
  return (ach / t * 100).toFixed(1) + '%'
}
function achvRateCls(row) {
  const t = row.monthTarget
  if (!row.target_type || !t) return ''
  const ach = row.target_type === 'amount' ? (row.achAmount || 0) : (row.achQty || 0)
  const pct = ach / t
  if (pct >= 1) return 'val-ok'
  if (pct >= 0.8) return 'val-warn'
  return ''
}

/* ---- 仪表盘 Tab（A：实际返利全景 / 档位进度 / 预警，复用填报达成，不依赖预报） ----
 * v186：本 Tab 原有一份本地 ruleActiveInMonth（走本地时区 new Date(y,m-1,1)），
 *   与 hook 版、achv 填报版的另两份实现并存 —— 已删除，一律用 ruleCoversMonth。 */

/* ---- v113：返利金额一律由后端计算 ----
 * 历史债：此处曾有 computeRebateFront（后端算法的镜像实现，v112 R40 已记录必然漂移）。
 * v113 起彻底删除 —— 前端只做「结构性」计算（达成率 / 档位边界 / 时间进度），
 * 涉及钱的一律走 POST /api/rebate-rules/simulate-batch，渲染后端返回的 steps[] / tiers[]。
 * 口径契约用例：server/tests/fixtures/rebate_cases.json（前后端 + 生产 E2E 共用同一份）。
 */
const simResults = ref({})   // { '<ruleId>::cur' | '<ruleId>::next': 后端试算结果 }
const simLoading = ref(false)
const simError = ref('')
function simKey(ruleId, tag) { return `${ruleId}::${tag || 'cur'}` }

async function runDashboardSim() {
  const base = dashBase.value
  if (!base || !base.items.length) { simResults.value = {}; simError.value = ''; return }
  // v150：每条试算必须带 ref_date（所选月月末）。后端 monthly_view() 会把规则投影到
  //   「那个月那一格」（目标 / 返利率 / 阶梯）—— 缺 ref_date 就回退「年度总额 + 顶层费率」，
  //   于是出现「排行达成率按月、预计返利按年」两套口径（年度 868.4 万 → 恒不触发 → 返利 ¥0）。
  const [yy, mm] = String(dashMonth.value).split('-').map(Number)
  const refDate = monthEndISO(yy, mm)
  const items = []
  const keys = []
  for (const it of base.items) {
    items.push({ rule_id: it.rule.id, basis_value: it.reported, ref_date: refDate })
    keys.push(simKey(it.rule.id, 'cur'))
    if (it.nextTierBasis != null) {
      items.push({ rule_id: it.rule.id, basis_value: it.nextTierBasis, ref_date: refDate })
      keys.push(simKey(it.rule.id, 'next'))
    }
  }
  simLoading.value = true
  simError.value = ''
  try {
    const res = await rebateApi.simulateBatch({ items })
    // api() 已解开信封：res 即 { results, total_rebate, count }（注意不是 res.data.results）
    const rows = (res && Array.isArray(res.results)) ? res.results : []
    const map = {}
    rows.forEach((r, i) => { if (r && r.ok !== false) map[keys[i]] = r })
    simResults.value = map
  } catch (e) {
    simError.value = '返利试算失败：' + (e.message || '')
  } finally {
    simLoading.value = false
  }
}

// 依赖变化（月份 / 达成填报 / 规则集）后重算，防抖 200ms 避免逐行输入打接口
let _simTimer = null
function scheduleDashSim() {
  if (mainTab.value !== 'dashboard') return
  clearTimeout(_simTimer)
  _simTimer = setTimeout(runDashboardSim, 200)
}
watch([dashMonth, rules, achievements, mainTab], scheduleDashSim)

function fmtByType(v, tt) {
  if (v == null || v === '') return '—'
  return tt === 'amount' ? '¥' + fmt(v) : fmt(v) + ' 件'
}
function pctText(x) { return (Number(x) * 100).toFixed(1) + '%' }

// 结构层：只算达成率 / 档位边界 / 时间进度，不含任何金额计算
const dashBase = computed(() => {
  if (mainTab.value !== 'dashboard') return null
  const month = dashMonth.value
  const [yy, mm] = String(month).split('-').map(Number)
  const now = new Date()
  const monthEnd = new Date(yy, mm, 0, 23, 59, 59)
  const daysLeft = Math.max(0, Math.ceil((monthEnd - now) / 86400000))
  const elapsed = Math.max(1, now.getDate())
  // 本月时间进度：与"今天在所选月份里的位置"比对（过去月=100% / 未来月=0%）
  const totalDays = new Date(yy, mm, 0).getDate()
  const curY = now.getFullYear(), curM = now.getMonth() + 1
  let timeProgress
  if (yy < curY || (yy === curY && mm < curM)) timeProgress = 1
  else if (yy > curY || (yy === curY && mm > curM)) timeProgress = 0
  else timeProgress = Math.min(1, now.getDate() / totalDays)
  let timeLabel
  if (timeProgress >= 1) timeLabel = '本月已结束'
  else if (timeProgress <= 0) timeLabel = '本月尚未开始'
  else timeLabel = `到 ${now.getDate()} 号 / 共 ${totalDays} 天`
  const achvMap = new Map()
  for (const a of (achievements.value || [])) {
    // v112 R39：与 buildAchvRows 同口径 —— product 维度先解析 名称/条码 → 商品 ID
    const sk = a.dimension === 'product' ? resolveProductKey(a.scope_key) : String(a.scope_key ?? '')
    achvMap.set(`${a.dimension}::${sk}`, a)
  }
  const activeRules = (rules.value || []).filter(r => ruleCoversMonth(r, yy, mm))
  const items = []
  let done = 0, risk = 0
  // v132：达成率改「按目标加权」。金额类与数量类分别累计，绝不跨口径相加（件数+元没有业务含义）
  let amtTarget = 0, amtReported = 0, qtyTarget = 0, qtyReported = 0
  for (const r of activeRules) {
    const dim = r.dimension
    const scope = String(r.scope_key ?? '')
    const av = achvMap.get(`${dim}::${scope}`)
    const reported = av ? (r.target_type === 'quantity' ? (Number(av.actual_qty) || 0) : (Number(av.actual_amount) || 0)) : 0
    // v150：目标必须取「所选月份」的月度目标，绝不能用年度总额 target_value 去比月度达成。
    //   品牌目标规则 period_type=year、target_value=全年总额（如 868.4 万），真实口径在
    //   monthly_amounts[MM]（如 09=67.4 万）。口径与「全年月度达成」图表同源（monthTargetOf），
    //   避免同屏两套目标打架；也修复了"年度 868.4 万 vs 月度达成 32.4 万 = 3.7%"的失真排行。
    const target = monthTargetOf(r, yy, mm)
    if (!(target > 0)) continue   // 本月无目标分解 → 该月不适用，不进排行/KPI（不臆测均分）
    const ach = target > 0 ? reported / target : 0
    const gap = Math.max(0, target - reported)
    // 时间进度对比：达成率 vs 本月时间进度
    const vsTime = ach - timeProgress
    const timeVerdict = vsTime >= 0.01 ? 'ahead' : vsTime <= -0.01 ? 'behind' : 'even'
    // v155：单位写中文「个百分点」而非 pp；整数不带小数点（显示「70 个百分点」），非整数保留一位。
    // v156：chip 已删，本串现为 hover 文案（paceTitle）的专属来源。故意不用「%」代替「个百分点」——
    // 40% 到 110% 跨 70 格是两个百分数相减，写成「超前 70%」会被读成「超额完成 70%」（=170% 达成）
    // 或「相对超出 70%」（=68% 达成），同一句话能差出上百个百分点，对账会出错。
    const vsTimePct = (Math.abs(vsTime) * 100).toFixed(1).replace(/\.0$/, '') + ' 个百分点'
    // v151：条形着色改「时间进度语义」—— 与预报·返利冲刺看板的进度条完全同口径（≥时间进度=绿 / <时间进度=红）。
    //   原「已达标绿 / 预警红 / 推进中青」三态改由行内 tag + 行边框表达，条形只讲节奏，两处色义不再打架。
    //   所选月份尚未开始时（timeProgress<=0）不着色，保持中性青，避免"0 达成也判绿"。
    const paceCls = timeProgress > 0 ? (ach >= timeProgress ? 'pace-ahead' : 'pace-behind') : ''
    // 档位进度（纯结构性，不涉及金额）
    // v153 修缺陷：非阶梯规则（on_target，达标即返）本无「档位」概念，但原代码在 else 分支**不更新 curTierPct**
    //   （它被初始化为 0 后一直不变）→ 任何非阶梯规则都显示成「档位 0.0% → 100.0%」，0% 档是凭空捏造的。
    //   改为按模式分述：阶梯规则讲档位，非阶梯规则只讲达标门槛（模板据 hasTiers 决定渲不渲染档位段）。
    const isTiered = r.trigger_mode === 'tiered'
    const tiers = isTiered ? tierList(r).slice().sort((a, b) => (Number(a.from_pct) || 0) - (Number(b.from_pct) || 0)) : []
    // 阶梯规则但档位没配（tiers_json 空）→ 退回非阶梯口径渲染，避免出现「未达首档 → 满档」这种无意义文案
    const hasTiers = tiers.length > 0
    let curTierPct = 0, curTierText = '', nextTierPct = null
    if (hasTiers) {
      let curIdx = -1
      for (let i = 0; i < tiers.length; i++) { if (ach >= (Number(tiers[i].from_pct) || 0)) curIdx = i }
      // 未达任何档时「下一档」= 首档。原实现 idx=-1 → nxt=null → 文案落到「未达首档 → 满档」，
      // 把首档整个跳过了（满档是终点，不是下一个里程碑）。
      const nxt = curIdx >= 0
        ? (curIdx + 1 < tiers.length ? tiers[curIdx + 1] : null)
        : tiers[0]
      curTierPct = curIdx >= 0 ? (Number(tiers[curIdx].from_pct) || 0) : 0
      // 一档都没够到时别冒充「0% 档」（最低档的 from_pct 未必是 0）→ 如实说未达首档
      curTierText = curIdx >= 0 ? pctText(curTierPct) : '未达首档'
      if (nxt) { nextTierPct = Number(nxt.from_pct) || 0 }
    } else {
      const threshold = Number(r.trigger_threshold) || 1.0
      nextTierPct = threshold
    }
    // 达下一档所需的达成基数（交给后端试算「下一档能拿多少」）
    const nextTierBasis = nextTierPct != null ? target * nextTierPct : null
    // 节奏 / 预警
    const pace = elapsed > 0 ? reported / elapsed : 0
    const predicted = reported + pace * daysLeft
    const willHit = target > 0 ? predicted >= target : true
    let level = 'ontrack'
    if (ach >= 1) { level = 'done'; done++ }
    else if (!willHit) { level = 'risk'; risk++ }
    if (r.target_type === 'quantity') { qtyTarget += target; qtyReported += reported }
    else { amtTarget += target; amtReported += reported }
    items.push({
      rule: r,
      dimLabel: dimText(r.dimension),
      scope: r.scope_name || scope || '全部',
      // v154 G6：对象为空即「全部」→ 此时才需要维度标签（「品牌」隐含全部品牌），有具体对象时标签是重复信息
      scopeAll: !String(r.scope_name || scope || '').trim(),
      target, targetType: r.target_type,
      reported, ach, gap, nextTierBasis,
      monthLabel: `${mm}月`,   // v150：显性标注目标口径＝单月，避免与年度总额混淆
      targetText: fmtByType(target, r.target_type),
      reportedText: fmtByType(reported, r.target_type),
      // v185 R3：「距目标」→「距下一档 / 距达标」（详见模板内注释）。门槛基数 nextTierBasis 就在上方
      //   算好（阶梯规则＝下一档 from_pct × 目标；达标即返＝trigger_threshold × 目标），差值一律钳到 ≥0。
      //   单位随规则口径（金额 / 件数），与左侧「目标 / 已填报」两格严格同口径，不跨量纲相加。
      gapSegLabel: hasTiers ? '距下一档' : '距达标',
      gapSegText: nextTierBasis != null ? fmtByType(Math.max(0, nextTierBasis - reported), r.target_type) : '',
      overText: fmtByType(Math.max(0, reported - target), r.target_type),
      achPct: pctText(ach),
      hasTiers,
      curTierText,
      nextTierPct: nextTierPct != null ? pctText(nextTierPct) : null,
      // v155：原 toNextGapPct / item 版 curTierPct 的死字段已删 —— v154 把整行判语降级为 chip 后，
      // 唯一读它们的 .rr-vs / .rr-warn 已不存在（模板只读 curTierText）。当前档位百分比由 curTierText 承载。
      // v156：chip 删除后 timeVerdict / vsTimePct 不再需要透传进 item —— 模板只读 paceCls（条形着色）
      //   与 paceTitle（条形 hover）。两者仍是本函数内的局部变量，分别供判色与成句。
      paceCls,
      paceTitle: timeVerdict === 'even'
        ? `达成率 ${pctText(ach)}，与本月时间进度 ${pctText(timeProgress)} 基本持平`
        : `达成率 ${pctText(ach)}，本月时间进度 ${pctText(timeProgress)}，${timeVerdict === 'ahead' ? '超前' : '落后'} ${vsTimePct}`,
      level,
      levelText: level === 'done' ? '已达标' : level === 'risk' ? '预警' : '推进中',
      predictedPct: pctText(target > 0 ? predicted / target : 1),
    })
  }
  // 风险升序：最该操心的排最前（risk → ontrack → done，同级按达成率升序）
  const levelRank = l => (l === 'risk' ? 0 : l === 'done' ? 2 : 1)
  items.sort((a, b) => (levelRank(a.level) - levelRank(b.level)) || (a.ach - b.ach))
  // v185 R5：本月实际返利 —— 口径 ＝ 本月**全部填报**（用户 2026-09-18 明确选定，不限于"本月生效规则"集合）。
  //   `achievements` 即 /api/rebate-achievements?month= 的原始行，与「达成填报」页 achvRows 的合计
  //   **同源同字段**（`actual_rebate`）—— 前端只做求和，绝不算返利。条数一并给出：一条都没填时
  //   页面显示「—」而不是「¥0」（¥0 配青色渐变会被读成"有数据、且是零"）。
  let actualRebateTotal = 0
  for (const a of (achievements.value || [])) actualRebateTotal += Number(a.actual_rebate) || 0
  return {
    items,
    summary: {
      // v150：分母改「本月确有目标的规则」（原 activeRules.length 含本月无分解的年度规则，会让"生效目标"虚高）
      applicable: items.length,
      done, risk,
      // v132：整体达成率 = Σ达成 ÷ Σ目标（金额口径优先，无金额规则时退到数量口径），
      // 与图表「达成率」视图（合计达成÷合计目标）完全一致，消除同屏两个同名数字。
      weightedAchPct: (amtTarget > 0) ? pctText(amtReported / amtTarget)
        : (qtyTarget > 0 ? pctText(qtyReported / qtyTarget) : '—'),
      // v185 R5：本月实际返利（口径见上）
      actualRebateTotal,
      actualRebateCount: (achievements.value || []).length,
      timeProgressPct: pctText(timeProgress),
      timeLabel,
      tpShown: timeProgress > 0 && timeProgress < 1,
      timeProgress,
    }
  }
})

// 展示层：把后端试算结果合并进结构层（钱 = 后端算，前端只渲染）
const dashboardModel = computed(() => {
  const base = dashBase.value
  if (!base) return null
  const items = base.items.map(it => {
    const cur = simResults.value[simKey(it.rule.id, 'cur')] || null
    const nxt = simResults.value[simKey(it.rule.id, 'next')] || null
    const estRebate = cur ? (cur.rebate || 0) : 0
    const estRebateNext = nxt ? (nxt.rebate || 0) : estRebate
    // v153：负数兜底 —— 已达标时「下一档」试算值会低于当前值，原样相减会算出「多赚 ¥-2,400」，
    //   还被 val-ok 染成绿色（语义彻底反了）。差值恒钳到 ≥0，等于 0 时模板不渲染该段。
    const nextGain = Math.max(0, estRebateNext - estRebate)
    // v185 R4：原 `triggered` / `effectiveRate` 两个字段已删 —— 全仓零消费（v185 复核：
    //   `it.triggered` / `it.effectiveRate` 在模板与脚本里都没有读点）。同名的
    //   `simResult.triggered`（试算明细弹窗）与 `accrueResult[].details[].triggered`（计提明细）
    //   是**另一个对象**上的字段，不受影响、不得一并删。留着死字段的唯一后果，是让下一个人以为
    //   "界面上某处在用它们"，从而不敢动真正的算法口径。
    return {
      ...it,
      estRebate,
      estRebateNext,
      nextGain,
      simReady: !!cur,
      simData: cur,
    }
  })
  // 未拿到后端结果前不报总数（避免显示出一个"少算"的错数）
  const allReady = items.length > 0 && items.every(it => it.simReady)
  return {
    items,
    summary: {
      ...base.summary,
      simReady: allReady,
      totalEstRebate: allReady ? items.reduce((s, it) => s + (it.estRebate || 0), 0) : 0,
    },
  }
})

async function onDashMonth() { await loadAchievements(dashMonth.value) }

// v154 A1：达成列表标题行的跨页导航（原页头副标题第 3 分句）—— 用 hash 跳转，与 Forecast.vue 的 goConnect 同法。
// v185：带上品牌筛选上下文。原实现只做 `location.hash = '#/forecast'`，把用户刚选的品牌丢掉了 ——
//   到了预报页又得重新勾一遍，而那正是他一路筛过来的东西。只带品牌、**不带月份**：两页时间口径不同
//   （本页看"统计月份"，预报页看"期次窗口"），硬带过去只会造成错配。
//   接收侧（Forecast.vue）会与本期报单品牌**求交集**后再落定 —— 两页品牌词表不同源，
//   交不上就不筛（宁可什么都不筛，也不能让用户落到一张空表上）。
function goSprint() {
  const sel = (chartBrandSel.value || []).filter(Boolean)
  location.hash = '#/forecast' + (sel.length ? '?brand=' + encodeURIComponent(sel.join(',')) : '')
}

/* ---- 年度合同返利（rebate_contracts）并入目标与返利：展示 + 录入 ---- */
const contracts = ref([])
const contractLoading = ref(false)
const contractFormOpen = ref(false)
const editingContractId = ref(null)
const contractForm = ref({ contact_id: '', contact_name: '', byName: false, year: String(new Date().getFullYear()), months: {}, rebate_pct: 0, orig_target: 0, brand_id: '' })
const contractStep = ref(1)        // §1.1 向导步骤 1~4
const cfAvgTarget = ref(null)      // §1.1 创建态：平均填充用的全年目标输入
const CONTRACT_TPL_KEY = 'hergent_contract_tpl'
const contactOptions = ref([])
// v112 R13：录入/编辑合同弹窗月度网格折叠开关（默认展开；避免长表单底部按钮不可见）
const contractMoCollapsed = ref(false)
// v112 R12：合同搜索（名称 / 年度）
const contractSearch = ref('')
const filteredContracts = computed(() => {
  const q = contractSearch.value.trim().toLowerCase()
  if (!q) return contracts.value
  return contracts.value.filter(c =>
    String(contractName(c)).toLowerCase().includes(q) ||
    String(c.year || '').includes(q))
})

async function loadContracts() {
  contractLoading.value = true
  try {
    // 用 /api/rebate-summary：除合同基础信息外还带达成/进度/预计返利/挂载规则数，
    // 且同样 LEFT JOIN contact_name，按名称直录的合同不会丢。
    const list = await api('/api/rebate-summary')
    contracts.value = Array.isArray(list) ? list : (list.data || [])
  } catch (e) {
    // 兜底退回基础合同列表（老后端无 summary 字段时）
    try {
      const list = await api('/api/rebate-contracts')
      contracts.value = Array.isArray(list) ? list : (list.data || [])
    } catch (e2) {
      contracts.value = []
      toast('合同返利加载失败: ' + (e2.message || ''), 'error')
    }
  } finally {
    contractLoading.value = false
    await loadClaims().catch(() => {})
  }
}
// v114 (B2-2): 加载全部申领状态映射（合同卡片徽标 + 申领/审核按钮用）
async function loadClaims() {
  const cl = await api('/api/rebate-claims')
  const m = {}
  for (const x of (Array.isArray(cl) ? cl : [])) if (x && x.contract_id != null) m[x.contract_id] = x
  claimMap.value = m
}
async function loadContactOptions() {
  // v113：合同合作方只选厂家（供应商），不混客户——contacts 接口服务端按 type=supplier 过滤；
  // 兼容 items / data / 裸数组三种信封结构（老接口返回 {items:[...]} 分页结构）。
  try {
    const list = await api('/api/contacts?limit=300&type=supplier')
    const arr = Array.isArray(list) ? list : (list.items || list.data || [])
    contactOptions.value = arr.filter(o => o && (o.type === 'supplier' || o.type === 'both') && o.is_active !== 0)
  } catch (e) {}
}
/* ---- 录入年度合同：按月录入 + 全年自动汇总 ---- */
function buildMonthsMap(year) {
  const m = {}
  for (let i = 1; i <= 12; i++) m[`${year}-${String(i).padStart(2, '0')}`] = null
  return m
}
function monthKey(i) {
  const y = String(contractForm.value.year || new Date().getFullYear()).trim()
  return `${y}-${String(i).padStart(2, '0')}`
}
// 年度变更时把已填的月份值迁移到新年份 key（如 2026 → 2027），不丢输入
watch(() => contractForm.value.year, (ny, oy) => {
  const f = contractForm.value
  if (!f.months || !oy) return
  const sy = String(oy).trim()
  const ty = String(ny || sy).trim()
  if (!ty || sy === ty) return
  const nm = buildMonthsMap(ty)
  for (let i = 1; i <= 12; i++) {
    const ok = `${sy}-${String(i).padStart(2, '0')}`
    const nk = `${ty}-${String(i).padStart(2, '0')}`
    const v = f.months[ok]
    if (v !== null && v !== undefined && v !== '') nm[nk] = v
  }
  f.months = nm
})
// 全年目标 = 12 个月求和（空/非法按 0），驱动汇总条实时刷新
const contractYearSum = computed(() => {
  const f = contractForm.value
  let s = 0
  for (const k in (f.months || {})) {
    const v = Number(f.months[k])
    if (Number.isFinite(v) && v > 0) s += v
  }
  return s
})
/* ---- §1.1 向导：步骤导航 + 引用上年/模板 ---- */
function contactNameById(id) {
  const o = (contactOptions.value || []).find(x => String(x.id) === String(id))
  return o ? o.name : '—'
}
function brandNameById(id) {
  if (!id) return '全部品牌'
  const b = (brandList.value || []).find(x => String(x.id) === String(id))
  return b ? b.name : ('品牌 #' + id)
}
function nextContractStep() {
  const f = contractForm.value
  if (contractStep.value === 1) {
    if (!f.byName && !f.contact_id) { toast('请选择合作方（厂家）', 'error'); return }
    if (f.byName && !String(f.contact_name || '').trim()) { toast('请填写合作方名称', 'error'); return }
  }
  if (contractStep.value === 2) {
    if (!String(f.year || '').trim()) { toast('请填写年度', 'error'); return }
    if (Number(f.rebate_pct) < 0) { toast('返利比例不能为负', 'error'); return }
  }
  if (contractStep.value < 4) contractStep.value++
}
function fillCreateAvg() {
  const t = Number(cfAvgTarget.value) || 0
  if (t <= 0) { toast('请先填「全年目标」再平均填充', 'warn'); return }
  const f = contractForm.value
  const y = String(f.year || new Date().getFullYear()).trim()
  const each = Math.floor(t / 12)
  const m = buildMonthsMap(y)
  for (let i = 1; i <= 12; i++) m[`${y}-${String(i).padStart(2, '0')}`] = each
  m[`${y}-12`] = each + (t - each * 12)
  f.months = m
  toast('已按全年目标 ¥' + fmt(t) + ' 平均填充 12 个月', 'success')
}
async function quotePrevYear() {
  const f = contractForm.value
  const list = contracts.value || []
  const baseYear = Number(f.year) || new Date().getFullYear()
  const cands = list.filter(x => Number(x.year) < baseYear)
  if (!cands.length) { toast('未找到更早的年度合同可引用', 'warn'); return }
  let prev = null
  if (f.brand_id) prev = cands.find(x => x.brand_id === f.brand_id)
  if (!prev && f.contact_id) prev = cands.find(x => Number(x.contact_id) === Number(f.contact_id))
  if (!prev && f.byName && f.contact_name) prev = cands.find(x => (x.contact_name || '').trim() === String(f.contact_name).trim())
  if (!prev) prev = cands.slice().sort((a, b) => Number(b.year) - Number(a.year))[0]
  if (!prev) { toast('未找到更早的年度合同可引用', 'warn'); return }
  try {
    const d = await api('/api/rebate-contracts/' + prev.id + '/months')
    const months = buildMonthsMap(String(baseYear))
    for (const row of (d.months || [])) {
      const mm = String(baseYear) + '-' + String(row.month || '').slice(-2)
      if (mm in months) months[mm] = Number(row.target_amount) || 0
    }
    f.contact_id = prev.contact_id || ''
    f.contact_name = prev.contact_name || ''
    f.byName = !!(prev.contact_name && !prev.contact_id)
    f.brand_id = prev.brand_id != null ? String(prev.brand_id) : ''
    f.rebate_pct = Number(prev.rebate_pct) || 0
    f.year = String(baseYear)
    f.months = months
    contractStep.value = 3
    toast('已引用 ' + prev.year + ' 年度合同配置（' + (prev.contact_name || contactNameById(prev.contact_id)) + '）', 'success')
  } catch (e) {
    toast('引用失败: ' + (e.message || ''), 'error')
  }
}
function saveContractTemplate() {
  try {
    const f = contractForm.value
    const tpl = { byName: f.byName, contact_id: f.contact_id, contact_name: f.contact_name, brand_id: f.brand_id, rebate_pct: f.rebate_pct }
    localStorage.setItem(CONTRACT_TPL_KEY, JSON.stringify(tpl))
  } catch (e) {}
}
function loadContractTemplate() {
  try {
    const raw = localStorage.getItem(CONTRACT_TPL_KEY)
    if (!raw) { toast('暂无保存的合同模板', 'warn'); return }
    const t = JSON.parse(raw)
    const f = contractForm.value
    f.byName = !!t.byName
    f.contact_id = t.contact_id || ''
    f.contact_name = t.contact_name || ''
    f.brand_id = t.brand_id != null ? String(t.brand_id) : ''
    f.rebate_pct = Number(t.rebate_pct) || 0
    toast('已套用合同模板', 'success')
  } catch (e) { toast('模板读取失败', 'error') }
}
function openCreateContract() {
  const year = String(new Date().getFullYear())
  contractForm.value = { contact_id: '', contact_name: '', byName: false, year, months: buildMonthsMap(year), rebate_pct: 0, orig_target: 0, brand_id: '' }
  editingContractId.value = null
  contractMoCollapsed.value = false
  contractStep.value = 1
  contractFormOpen.value = true
}
async function openEditContract(c) {
  const year = String(c.year || new Date().getFullYear())
  contractForm.value = {
    contact_id: c.contact_id || '',
    contact_name: c.contact_name || '',
    byName: !!(c.contact_name && String(c.contact_name).trim()),
    year,
    months: buildMonthsMap(year),
    rebate_pct: Number(c.rebate_pct) || 0,
    orig_target: Number(c.target_amount) || 0,
    brand_id: c.brand_id != null && c.brand_id ? String(c.brand_id) : '',
  }
  editingContractId.value = c.id
  contractMoCollapsed.value = false
  contractStep.value = 1
  contractFormOpen.value = true
  // 预填月度分解：已设置过的月份回填数值，未设置的保持空（可编辑）
  try {
    const d = await api('/api/rebate-contracts/' + c.id + '/months')
    if (d && d.success) {
      const m = { ...contractForm.value.months }
      for (const row of d.months || []) {
        if (row.saved) m[row.month] = Number(row.target_amount) || 0
        else if (Number(row.target_amount) > 0) m[row.month] = Number(row.target_amount)
      }
      contractForm.value.months = m
    }
  } catch (e) { /* 月度预填失败不阻塞编辑 */ }
}
async function saveContract() {
  const f = contractForm.value
  if (!f.year) { toast('请填写年度', 'error'); return }
  if (f.byName) {
    if (!String(f.contact_name || '').trim()) { toast('请填写合作方名称', 'error'); return }
  } else {
    if (!f.contact_id) { toast('请选择合作方', 'error'); return }
  }
  const y = String(f.year).trim()
  const months = []
  let sum = 0
  for (let i = 1; i <= 12; i++) {
    const key = `${y}-${String(i).padStart(2, '0')}`
    const raw = f.months[key]
    // v112 R6：未填写过的月份（空串）不提交 —— 避免"1 月填 10 万、其余 11 个月未填当 0 提交"，
    // 把老合同年度目标（如 108 万）静默压成"已填月份之和"（10 万）。
    // 显式输入 0 的月份（raw 为数字 0）仍会提交，保证"清空某月目标"可生效。
    if (raw === null || raw === undefined || raw === '') continue
    let v = Number(raw)
    if (!Number.isFinite(v)) { toast(`「${i}月」目标必须是数字`, 'error'); return }
    if (v < 0) { toast(`「${i}月」目标不能为负数`, 'error'); return }
    months.push({ month: key, target_amount: v })
    sum += v
  }
  // 编辑老合同防误清零：全部月空/0 且原目标 >0 → 保留原全年目标，不写月度分解
  const hasPositive = months.some(m => m.target_amount > 0)
  const keepOldTarget = !!editingContractId.value && sum === 0 && !hasPositive && (Number(f.orig_target) || 0) > 0
  const targetAmount = keepOldTarget ? Number(f.orig_target) : sum
  const body = { year: y, target_amount: targetAmount, rebate_pct: Number(f.rebate_pct) || 0, brand_id: Number(f.brand_id) || 0 }
  if (f.byName) { body.contact_name = String(f.contact_name).trim(); body.contact_id = 0 }
  else { body.contact_id = Number(f.contact_id) }
  try {
    let cid = editingContractId.value
    if (cid) {
      await api('/api/rebate-contracts/' + cid, { method: 'PUT', body })
    } else {
      const r = await api('/api/rebate-contracts', { method: 'POST', body })
      cid = (r && r.id) || null
    }
    if (!cid) throw new Error('未拿到合同 id')
    // 第二步：写月度目标（只提交用户填写过的月份；后端首次分解保护避免年度目标被部分填写压小）
    let mr = null
    if (hasPositive) {
      mr = await api('/api/rebate-contracts/' + cid + '/months', { method: 'PUT', body: { months } })
      if (mr && mr.success && mr.contract_target != null) sum = Number(mr.contract_target)
    }
    contractFormOpen.value = false
    editingContractId.value = null
    await loadContracts()
    saveContractTemplate()   // §1.1 保存后记忆为模板，供「引用模板」复用
    if (keepOldTarget) toast('已保存，该合同无月度分解，全年目标沿用原值 ¥' + fmt(targetAmount), 'success')
    else if (mr && mr.first_partial) toast('已保存，月度分解未填满 12 个月，全年目标保留 ¥' + fmt(sum), 'success')
    else if (sum === 0) toast('已保存（未填写月度目标，全年目标为 ¥0）', 'success')
    else toast('已保存，全年目标自动汇总为 ¥' + fmt(sum), 'success')
  } catch (e) {
    // v112 R36：合同已创建但月度写入失败 → 明确告知「可补填」，避免用户重试又建一份
    if (cid && !editingContractId.value) {
      toast('合同已创建（无月度目标），可在年度合同列表展开「月度构成」补填', 'warn')
      contractFormOpen.value = false
      editingContractId.value = null
      await loadContracts()
    } else {
      toast('保存失败: ' + (e.message || ''), 'error')
    }
  }
}
async function deleteContract(c) {
  // v112 R4/R20：已结算合同后端 409 拦截（detail 给出原因）；统一确认弹窗
  openConfirm({
    title: '删除年度合同',
    message: `确定删除「${contractName(c)} ${c.year} 年度」合同返利吗？\n此操作不可恢复；被挂载的目标规则将回置为独立规则（不删除）。`,
    okText: '删除', danger: true,
    onOk: async () => {
      try {
        await api('/api/rebate-contracts/' + c.id, { method: 'DELETE' })
        toast('已删除', 'success')
        await loadContracts()
      } catch (e) {
        toast('删除失败: ' + (e.message || ''), 'error')
      }
    },
  })
}

/* ---- v111: 月度构成（12 个月目标分解）---- */
const expandedMonths = ref({})
const moData = ref({})      // cid -> overview 结构
const moLoading = ref({})
const moError = ref({})
const moSaving = ref({})
const moEdits = ref({})     // cid -> { '2026-01': number, ... }
const accrueLoading = ref({})
const accrueResult = ref({})
const moSplitMode = ref({})   // #357 分解方式：manual / avg / hist
const moSplitBusy = ref({})   // #357 按去年占比异步加载态

async function toggleMonths(c) {
  if (expandedMonths.value[c.id]) { expandedMonths.value[c.id] = false; return }
  expandedMonths.value[c.id] = true
  if (!moData.value[c.id]) await loadMonths(c)
}
async function loadMonths(c) {
  moLoading.value[c.id] = true
  moError.value[c.id] = ''
  try {
    const d = await api('/api/rebate-contracts/' + c.id + '/overview')
    if (!d || !d.success) throw new Error((d && d.error) || '加载失败')
    moData.value[c.id] = d
    const edits = {}
    for (const m of d.months || []) edits[m.month] = m.target_amount
    moEdits.value[c.id] = edits
    moSplitMode.value[c.id] = 'manual'   // #357 默认手动，避免意外覆盖已有分解
  } catch (e) {
    moError.value[c.id] = '月度明细加载失败: ' + (e.message || '')
  } finally {
    moLoading.value[c.id] = false
  }
}
async function saveMonths(c) {
  // #357：月度合计与年度目标不一致时，保存前二次确认（后端会按月度之和回写年度目标）
  if (moMismatch(c)) {
    const gap = Math.round(moEditSum(c) - moContractTarget(c))
    openConfirm({
      title: '月度合计与年度目标不一致',
      message: `月度目标合计 ¥${fmt(moEditSum(c))}，与年度目标 ¥${fmt(moContractTarget(c))} 相差 ¥${fmt(Math.abs(gap))}。\n保存后年度目标将自动变为月度合计值，确认保存？`,
      okText: '仍要保存', danger: true,
      onOk: () => doSaveMonths(c),
    })
    return
  }
  doSaveMonths(c)
}
async function doSaveMonths(c) {
  const months = []
  const edits = moEdits.value[c.id] || {}
  for (const m of (moData.value[c.id] || {}).months || []) {
    // #357：已计提月份锁定，提交时沿用原目标（不随编辑变化，避免误改资损）
    const v = monthLocked(m) ? (Number(m.target_amount) || 0) : (Number(edits[m.month]) || 0)
    months.push({ month: m.month, target_amount: v, note: m.note || '' })
  }
  moSaving.value[c.id] = true
  try {
    const r = await api('/api/rebate-contracts/' + c.id + '/months', { method: 'PUT', body: { months } })
    if (r && r.success) {
      toast('月度目标已保存，年度目标自动更新为 ¥' + fmt(r.contract_target), 'success')
      await Promise.all([loadMonths(c), loadContracts()])
    } else {
      toast('保存失败: ' + ((r && r.error) || ''), 'error')
    }
  } catch (e) {
    toast('保存失败: ' + (e.message || ''), 'error')
  } finally {
    moSaving.value[c.id] = false
  }
}
/* ---- #357 目标分解：拆分方式 + 已计提锁定 + 校验条 ---- */
function monthLocked(m) {
  // 已计提（accrued_rebate>0）或已结算（settled）的月份锁定，不可改
  return Number(m.accrued_rebate) > 0 || !!m.settled
}
function moContractTarget(c) {
  const t = Number(c.target_amount)
  if (Number.isFinite(t) && t > 0) return t
  const od = moData.value[c.id]
  return od && od.totals ? Number(od.totals.target) || 0 : 0
}
function moEditSum(c) {
  const edits = moEdits.value[c.id] || {}
  const data = moData.value[c.id]
  let s = 0
  for (const m of (data ? data.months : [])) {
    const v = Number(edits[m.month])
    if (Number.isFinite(v) && v > 0) s += v
  }
  return Math.round(s * 100) / 100
}
function moMismatch(c) {
  return Math.abs(moEditSum(c) - moContractTarget(c)) > 0.5
}
// 把 baseTarget 按 weights 分配到未锁定月（最大余数法消除浮点残差），锁定月保持原值
function distributeMonths(c, weights) {
  const data = moData.value[c.id]
  if (!data) return
  const months = data.months
  const locked = months.filter(monthLocked)
  const lockedSum = locked.reduce((a, m) => a + (Number(m.target_amount) || 0), 0)
  const baseTarget = Math.round((moContractTarget(c) - lockedSum) * 100) / 100
  const fillable = months.filter(m => !monthLocked(m))
  if (fillable.length === 0) { toast('所有月份已计提锁定，无可分配月份', 'warn'); return }
  if (baseTarget < 0) { toast('已计提月份目标之和已超过年度目标，无法再分解', 'error'); return }
  const edits = { ...(moEdits.value[c.id] || {}) }
  const wsum = weights.reduce((a, w) => a + (w > 0 ? w : 0), 0)
  if (wsum <= 0) {
    const each = Math.floor(baseTarget / fillable.length)
    fillable.forEach((m) => { edits[m.month] = each })
    edits[fillable[fillable.length - 1].month] = each + (baseTarget - each * fillable.length)
  } else {
    const raw = fillable.map((m, i) => ({ month: m.month, val: baseTarget * (weights[i] > 0 ? weights[i] : 0) / wsum }))
    const floor = raw.map(r => ({ month: r.month, f: Math.floor(r.val), frac: r.val - Math.floor(r.val) }))
    let used = floor.reduce((a, r) => a + r.f, 0)
    let residual = Math.round((baseTarget - used))
    floor.sort((a, b) => b.frac - a.frac)
    let idx = 0
    while (residual > 0 && idx < floor.length) { floor[idx].f += 1; residual -= 1; idx++ }
    for (const r of floor) edits[r.month] = r.f
  }
  moEdits.value[c.id] = edits
}
function fillableEqualWeights(c) {
  const data = moData.value[c.id]
  return (data ? data.months : []).map(() => 1)
}
async function applySplit(c) {
  const mode = moSplitMode.value[c.id] || 'manual'
  if (mode === 'manual') return
  if (mode === 'avg') { distributeMonths(c, fillableEqualWeights(c)); return }
  if (mode === 'hist') { await fillHist(c) }
}
async function fillHist(c) {
  moSplitBusy.value[c.id] = true
  try {
    const prev = findPrevYearContract(c)
    if (!prev) { toast('未找到 ' + (Number(c.year) - 1) + ' 年同品牌/同合作方合同，已按平均分解', 'warn'); distributeMonths(c, fillableEqualWeights(c)); return }
    const d = await api('/api/rebate-contracts/' + prev.id + '/overview')
    if (!d || !d.success) { toast('读取去年同期失败，已按平均分解', 'warn'); distributeMonths(c, fillableEqualWeights(c)); return }
    const months = d.months || []
    let weights = months.map(m => Number(m.achieved) || 0)
    if (weights.every(w => w <= 0)) weights = months.map(m => Number(m.target_amount) || 0)
    if (weights.every(w => w <= 0)) { toast('去年同期无数据，已按平均分解', 'warn'); distributeMonths(c, fillableEqualWeights(c)); return }
    distributeMonths(c, weights)
    toast('已按 ' + (Number(c.year) - 1) + ' 年同期占比分解', 'success')
  } catch (e) {
    toast('按去年占比分解失败: ' + (e.message || ''), 'warn')
    distributeMonths(c, fillableEqualWeights(c))
  } finally {
    moSplitBusy.value[c.id] = false
  }
}
function findPrevYearContract(c) {
  const py = Number(c.year) - 1
  const list = contracts.value || []
  const sameBrand = list.find(x => Number(x.year) === py && x.brand_id != null && x.brand_id === c.brand_id)
  if (sameBrand) return sameBrand
  const cid = Number(c.contact_id) || 0
  if (cid) {
    const sameContact = list.find(x => Number(x.year) === py && (Number(x.contact_id) || 0) === cid)
    if (sameContact) return sameContact
  }
  const nm = (c.contact_name || '').trim()
  if (nm) {
    const sameName = list.find(x => Number(x.year) === py && (x.contact_name || '').trim() === nm)
    if (sameName) return sameName
  }
  return null
}
function topUpMonths(c) {
  // 把「年度目标 - 当前月度合计」差额补到最后一个未锁定月，使两者一致
  const gap = Math.round(moContractTarget(c) - moEditSum(c))
  if (gap === 0) { toast('月度合计已与年度目标一致', 'success'); return }
  const data = moData.value[c.id]
  if (!data) return
  const fillable = data.months.filter(m => !monthLocked(m))
  if (fillable.length === 0) { toast('所有月份已锁定', 'warn'); return }
  const edits = { ...(moEdits.value[c.id] || {}) }
  const last = fillable[fillable.length - 1].month
  const cur = Number(edits[last]) || 0
  edits[last] = Math.max(0, cur + gap)
  moEdits.value[c.id] = edits
  toast('已将差额 ¥' + fmt(Math.abs(gap)) + ' 补到 ' + last, 'success')
}
async function accrueMonth(c, m) {
  if (m.settled) { toast(m.month + ' 已结算，不能重复计提', 'error'); return }
  // v112 R33：已计提月份再次计提 = 重提（覆盖旧值），需二次确认
  if (Number(m.accrued_rebate) > 0) {
    openConfirm({
      title: '重新计提',
      message: `${m.month} 已计提 ¥${fmt(m.accrued_rebate)}。\n重新计提将按当前达成覆盖旧值，确认继续？`,
      okText: '重新计提', danger: true,
      onOk: () => doAccrueMonth(c, m),
    })
    return
  }
  doAccrueMonth(c, m)
}
async function doAccrueMonth(c, m) {
  const key = c.id + '-' + m.month
  accrueLoading.value[key] = true
  try {
    const r = await api('/api/rebate-contracts/' + c.id + '/accrue', { method: 'POST', body: { month: m.month } })
    if (r && r.success) {
      accrueResult.value[c.id] = r
      toast(m.month + ' 计提完成：返利 ¥' + fmt(r.rebate), 'success')
      await Promise.all([loadMonths(c), loadContracts()])
    } else {
      toast('计提失败: ' + ((r && r.error) || ''), 'error')
    }
  } catch (e) {
    toast('计提失败: ' + (e.message || ''), 'error')
  } finally {
    accrueLoading.value[key] = false
  }
}
/* 计提本月：默认取当前月份；若合同年度与当前月不符则提示 */
function openAccrueMonth(c) {
  const now = new Date()
  const ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
  const year = String(c.year || now.getFullYear())
  if (year !== String(now.getFullYear())) {
    toast('合同年度 ' + year + ' 与当前年份不符，请展开「月度构成」按月计提', 'error')
    return
  }
  // 展开月度表并直接对该月计提
  if (!expandedMonths.value[c.id]) {
    expandedMonths.value[c.id] = true
    if (!moData.value[c.id]) {
      loadMonths(c).then(() => { accrueMonth(c, { month: ym, settled: false }) })
      return
    }
  }
  accrueMonth(c, { month: ym, settled: false })
}
async function settleContract(c) {
  // v112 R7/R20：可反结算（uns-settle）兜底；统一确认弹窗
  openConfirm({
    title: '结算年度合同',
    message: `确定结算「${contractName(c)} ${c.year} 年度」？\n将把未结算的计提汇总生成一张应收单（厂家欠你方）。\n结算后可随时「反结算」作废应收单回退。`,
    okText: '确认结算', danger: false,
    onOk: async () => {
      try {
        const r = await api('/api/rebate-contracts/' + c.id + '/settle', { method: 'POST' })
        if (r && r.success) {
          toast('结算完成：应收单 #' + r.receivable_id + ' ¥' + fmt(r.settled_amount), 'success')
          await Promise.all([loadContracts()].concat(expandedMonths.value[c.id] ? [loadMonths(c)] : []))
        } else {
          toast('结算失败: ' + ((r && r.error) || ''), 'error')
        }
      } catch (e) {
        toast('结算失败: ' + (e.message || ''), 'error')
      }
    },
  })
}

/* ---- v114 (B2-2): 申领 + 审批状态机 ---- */
const claimMap = ref({})
function claimStatus(c) { return (claimMap.value[c.id] || {}).claim_status || 'none' }
function claimStatusText(c) {
  const s = claimStatus(c)
  return { none: '未申领', submitted: '待审核', approved: '已通过', rejected: '已驳回', reversed: '已冲销' }[s] || s
}
function claimBadgeClass(c) {
  const s = claimStatus(c)
  return { none: '', submitted: 'warn', approved: 'ok', rejected: 'danger', reversed: '' }[s] || ''
}
async function claimSubmit(c) {
  try {
    const r = await api('/api/rebate-contracts/' + c.id + '/claim', { method: 'POST', body: {} })
    if (r && r.success) { toast('已提交申领，等待审核', 'success'); await Promise.all([loadContracts()].concat(expandedMonths.value[c.id] ? [loadMonths(c)] : [])) }
    else toast('申领失败: ' + ((r && r.error) || ''), 'error')
  } catch (e) { toast('申领失败: ' + (e.message || ''), 'error') }
}
async function claimReview(c, action) {
  const label = { approve: '审核通过', reject: '驳回', reverse: '冲销' }[action] || action
  openConfirm({
    title: label + '申领',
    message: `确定对「${contractName(c)}」执行「${label}」？` + (action === 'approve' ? '\n审核通过将生成应收单（结算）。' : action === 'reverse' ? '\n冲销将作废应收单回退为未结算。' : ''),
    okText: label, danger: action !== 'approve',
    onOk: async () => {
      try {
        const r = await api('/api/rebate-contracts/' + c.id + '/claim/review', { method: 'POST', body: { action } })
        if (r && r.success) { toast(label + '成功', 'success'); await Promise.all([loadContracts()].concat(expandedMonths.value[c.id] ? [loadMonths(c)] : [])) }
        else toast(label + '失败: ' + ((r && r.error) || ''), 'error')
      } catch (e) { toast(label + '失败: ' + (e.message || ''), 'error') }
    },
  })
}
/* ---- v114 (B2-3): 批量计提 ---- */
const batchAccruing = ref(false)
async function batchAccrue() {
  batchAccruing.value = true
  try {
    const r = await api('/api/rebate-contracts/batch-accrue', { method: 'POST', body: { month: new Date().toISOString().slice(0, 7) } })
    if (r && r.success) toast(`批量计提完成：${r.ok_count}/${r.count} 个合同，返利 ¥${fmt(r.total_rebate)}`, 'success')
    else toast('批量计提失败', 'error')
    await loadContracts()
  } catch (e) { toast('批量计提失败: ' + (e.message || ''), 'error') }
  finally { batchAccruing.value = false }
}

/* ---- v111: 阶梯设置 ---- */
const tierFormOpen = ref(false)
const tierFormContract = ref(null)
const tierFormTiers = ref([])
const tierSaving = ref(false)
/* ---- v114 (B2-1): 阶梯版本管理 ---- */
const versionModalOpen = ref(false)
const versionRule = ref(null)
const versionList = ref([])
const versionLoading = ref(false)
const versionSaving = ref(false)
const versionForm = ref({ effective_start: '', effective_end: '', note: '' })
function openTierForm(c) {
  tierFormContract.value = c
  tierFormTiers.value = tierList(c).length ? tierList(c).map(t => ({ min_amount: Number(t.min_amount) || 0, max_amount: Number(t.max_amount) || 0, pct: Number(t.pct) || 0 })) : []
  tierFormOpen.value = true
}
async function saveTiers() {
  const c = tierFormContract.value
  const tiers = tierFormTiers.value
    .filter(t => !(t.min_amount === 0 && t.max_amount === 0 && t.pct === 0))
    .map(t => ({ min_amount: Number(t.min_amount) || 0, max_amount: Number(t.max_amount) || 0, pct: Number(t.pct) || 0 }))
  tiers.sort((a, b) => a.min_amount - b.min_amount)
  tierSaving.value = true
  try {
    const r = await api('/api/rebate-contracts/' + c.id + '/tiers', { method: 'PUT', body: { tiers } })
    if (r && r.success) {
      toast('阶梯已保存', 'success')
      tierFormOpen.value = false
      await loadContracts()
    } else {
      toast('保存失败: ' + ((r && r.error) || ''), 'error')
    }
  } catch (e) {
    toast('保存失败: ' + (e.message || ''), 'error')
  } finally {
    tierSaving.value = false
  }
}
/* ---- v114 (B2-1): 阶梯版本管理 ---- */
function tierCountOf(tiersJson) {
  try {
    const a = typeof tiersJson === 'string' ? JSON.parse(tiersJson) : (tiersJson || [])
    return Array.isArray(a) ? a.length : 0
  } catch (e) { return 0 }
}
async function openVersionManager(r) {
  versionRule.value = r
  versionModalOpen.value = true
  versionForm.value = { effective_start: '', effective_end: '', note: '' }
  await loadVersions(r)
}
async function loadVersions(r) {
  versionLoading.value = true
  try {
    const list = await api('/api/rebate-rules/' + r.id + '/tier-versions')
    versionList.value = Array.isArray(list) ? list : (list.data || [])
  } catch (e) {
    versionList.value = []
    toast('版本加载失败: ' + (e.message || ''), 'error')
  } finally {
    versionLoading.value = false
  }
}
async function createVersion() {
  const r = versionRule.value
  if (!r) return
  versionSaving.value = true
  try {
    // 快照规则当前阶梯（前端把规则 tiers_json 原样传回，后端存为版本）
    const r0 = await api('/api/rebate-rules/' + r.id + '/tier-versions', {
      method: 'POST',
      body: {
        effective_start: versionForm.value.effective_start || '',
        effective_end: versionForm.value.effective_end || '',
        note: versionForm.value.note || '',
        tiers_json: r.tiers_json || '[]',
        scale_type: r.scale_type || 'non_graduated',
        rounding_mode: r.rounding_mode || 'half_up',
        rounding_digits: r.rounding_digits != null ? r.rounding_digits : 2,
      },
    })
    if (r0 && r0.success) {
      toast('版本已新增', 'success')
      versionForm.value = { effective_start: '', effective_end: '', note: '' }
      await loadVersions(r)
    } else toast('新增版本失败: ' + ((r0 && r0.error) || ''), 'error')
  } catch (e) { toast('新增版本失败: ' + (e.message || ''), 'error') }
  finally { versionSaving.value = false }
}
async function deleteVersion(v) {
  const r = versionRule.value
  if (!r) return
  openConfirm({
    title: '删除版本',
    message: `确定删除版本 v${v.version_no}（生效 ${v.effective_start || '—'} ~ ${v.effective_end || '—'}）？`,
    okText: '删除', danger: true,
    onOk: async () => {
      try {
        await api('/api/rebate-rules/' + r.id + '/tier-versions/' + v.id, { method: 'DELETE' })
        toast('已删除', 'success')
        await loadVersions(r)
      } catch (e) { toast('删除失败: ' + (e.message || ''), 'error') }
    },
  })
}
function contractName(c) {
  if (c.contact_name && String(c.contact_name).trim()) return c.contact_name
  if (c.contact_ref_name && String(c.contact_ref_name).trim()) return c.contact_ref_name
  if (c.customer_name && String(c.customer_name).trim()) return c.customer_name
  return '合作方 #' + (c.contact_id || '?')
}
function contractTypeText(c) {
  const t = c.contract_type
  if (t === 'purchase') return '采购口径返利'
  if (t === 'revenue') return '销售口径返利'
  return t || '—'
}
function rebatePctText(v) {
  // 年度合同口径：rebate_pct 为百分点（3 = 3%）
  const n = Number(v) || 0
  return (Math.round(n * 100) / 100) + '%'
}
function tierRangeText(t) {
  if (t.min_amount != null || t.max_amount != null) {
    return '¥' + (t.min_amount || 0) + ' ~ ' + (t.max_amount ? '¥' + t.max_amount : '以上')
  }
  return ((t.from_pct || 0) * 100).toFixed(0) + '% ~ ' + ((t.to_pct || 0) * 100).toFixed(0) + '%'
}
function tierPctText(t) {
  // 目标规则档位：rebate_rate 为小数（0.03 = 3%）
  if (t.rebate_rate != null) return (Number(t.rebate_rate) * 100).toFixed(1) + '%'
  // 年度合同档位：pct 为百分点（3 = 3%）
  if (t.pct != null) return Number(t.pct) + '%'
  return '—'
}

onMounted(() => { loadRules(); loadBrandOptions(); loadProductRefs(); loadSuppliers(); loadAchievements(dashMonth.value); loadContracts(); loadContactOptions(); loadRebateMeta(); loadConflicts(); loadYearAchv() })
</script>

<style scoped>
.toolbar{display:flex;align-items:center;justify-content:space-between;padding:var(--sp-4) var(--sp-4);margin-bottom:var(--sp-4);flex-wrap:wrap;gap:var(--sp-h10)}
.tb-left,.tb-right{display:flex;align-items:center;gap:var(--sp-2)}
.sel-filter{width:160px}
.list-card{padding:var(--sp-4)}
.td-date{font-size:var(--fs-sm);color:var(--t3);white-space:nowrap}
.btn-mini{border:1px solid var(--bd);background:none;border-radius:var(--radius-xs);padding:3px var(--sp-h10);font-size:var(--fs-sm);color:var(--t2);cursor:pointer;margin-right:var(--sp-1)}
.btn-mini:hover{background:var(--bg2)}
.btn-mini.btn-danger{color:var(--dan);border-color:rgba(var(--dan-rgb),.3)}
.btn-mini.btn-danger:hover{background:rgba(var(--dan-rgb),.08)}

/* 主 Tab：目标规则 / 达成填报
   🔴 2026-09-18 起 .main-tabs / .main-tab 已上提到 `styles/variables.css`（全局层）——
   货损核算页要照本页的样子分 tab，两页必须共用同一份，故此处不再重复定义。
   🔴 v396（2026-10-08）：**本页的页签条已退役**（Q3 A）⇒ 这里不再有 `.main-tabs` 元素。
      全站那份全局样式仍在（`Forecast.vue` 还用它），本页只是不再消费；
      文件末尾 `@media print` 里对 `.main-tabs` 的隐藏规则**保留不动**（它同时
      隐藏 toolbar 等真正还在的块，且多一条不匹配的选择器无副作用）。 */

/* 达成填报 Tab */
.achv-card{padding:var(--sp-4)}
/* v173b：达成表列较多，窄屏（≤1024）下在卡片内横向滚动而非溢出页面。
   表格按自身最小内容宽度渲染，滚动条只出现在表格区域，不推宽整页。 */
.achv-card .table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.achv-card .table-wrap .tbl{min-width:920px}
.achv-year{margin-top:var(--sp-4);padding:var(--sp-4)}
.achv-bar{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;margin-bottom:var(--sp-4)}
.achv-lb{font-size:var(--fs-sm);color:var(--t2)}
.achv-month{width:150px}
.achv-hint{font-size:var(--fs-sm);color:var(--t3)}
.achv-ops{margin-left:auto;display:flex;gap:var(--sp-2)}
.num-input{width:120px;text-align:right}
/* v173：达成填报表加了「周期」列后每列变窄，1280 视口下 .tag 里的 2 个汉字会在字间断行
   （.tag 是 inline-flex + 固定 22px 高，断行后文字挤在两行里）。chip 本就是单行标签，
   这里锁死不断行 —— 实测 1440/1280 两档下表格均零横向溢出（浏览器从右侧留白列回收宽度，
   1280 下最右列 76→71px），故不引入滚动条。 */
.achv-card .tbl .tag{white-space:nowrap}
.val-ok{color:var(--suc);font-weight:600}
.val-warn{color:var(--war);font-weight:600}
.achv-tip{font-size:var(--fs-sm);color:var(--t2);margin:0}
.achv-file{font-size:var(--fs-sm);color:var(--t3);margin:0}
/* v112 R24：数字列统一右对齐 + 等宽数字（规则列表「目标值/返利」、达成填报、月度表共用） */
.num{text-align:right;font-variant-numeric:tabular-nums}
/* v112 R27：达成填报主标题与仪表盘 .dash-hd b 统一 16px */
.panel-hd b{font-size:var(--fs-lg)}
/* v118 (L2细化)：到货排程引擎面板 */
.arrival-block{border:1px solid var(--bd2);border-radius:var(--radius-sm);padding:var(--sp-4);margin-bottom:var(--sp-h6);background:var(--bg2)}
.arrival-block .form-row{margin-bottom:var(--sp-2)}
.seg{display:inline-flex;border:1px solid var(--bd2);border-radius:var(--radius-sm);overflow:hidden}
.seg-btn{padding:var(--sp-h6) var(--sp-4);border:0;background:transparent;cursor:pointer;font-size:var(--fs-base);color:var(--t2)}
.seg-btn.on{background:var(--p-solid);color:#fff}
.wk-chips{display:flex;gap:var(--sp-h6);flex-wrap:wrap}
.wk-chip{padding:var(--sp-h6) var(--sp-3);border:1px solid var(--bd2);border-radius:var(--radius-pill);background:var(--bg1);cursor:pointer;font-size:var(--fs-base);color:var(--t2)}
/* v809：选中态实心底，边框 transparent（--p 比 --p-solid 亮一档 ⇒ 深色下露光圈） */
.wk-chip.on{background:var(--p-solid);color:#fff;border-color:transparent}
.input-affix{display:flex;align-items:center;gap:var(--sp-h6)}
.input-affix .input{flex:1}
.input-affix .affix{font-size:var(--fs-sm);color:var(--t3);white-space:nowrap}
.ro-val{font-size:var(--fs-md);color:var(--t1);padding:7px 0;font-variant-numeric:tabular-nums}
.ro-val b{color:var(--p-ink)}
/* v112 R34：导入干跑预览结果 */
.achv-preview{margin-top:var(--sp-1);padding:var(--sp-h10) var(--sp-3);background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-md)}
.achv-preview-hd{font-size:var(--fs-sm);color:var(--t2);margin:0 0 var(--sp-h6)}
.achv-preview-hd b{color:var(--t1)}
.achv-preview-errs{margin:0;padding:0;list-style:none;max-height:120px;overflow-y:auto}
.achv-preview-errs li{font-size:var(--fs-sm);color:var(--t3);padding:var(--sp-h2) 0;border-bottom:1px dashed var(--border-subtle)}
.achv-preview-ok{font-size:var(--fs-sm);color:var(--suc);margin:0}

.modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:1000}
.modal-card{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:580px;max-width:92vw;max-height:88vh;overflow-y:auto;background:var(--bg);border-radius:var(--radius-lg);box-shadow:var(--shadow-lg);z-index:1001}
.modal-hd{display:flex;align-items:center;justify-content:space-between;padding:var(--sp-4) var(--sp-5);border-bottom:1px solid var(--border-subtle)}
/* v711：标题内「图标 + 文字」flex 居中（同 .panel-hd b 的理由：inline 下图标偏高 2px） */
.modal-hd b{display:inline-flex;align-items:center;gap:var(--sp-h6)}
.modal-hd b{font-size:var(--fs-lg)}
.btn-close{border:none;background:none;font-size:var(--fs-stat);color:var(--t3);cursor:pointer}
.modal-body{padding:var(--sp-5);display:flex;flex-direction:column;gap:var(--sp-4)}
.modal-ft{display:flex;justify-content:flex-end;gap:var(--sp-h10);padding:var(--sp-4) var(--sp-5);border-top:1px solid var(--border-subtle);position:sticky;bottom:0;background:var(--bg);z-index:2}
/* v171：达成填报「修改日志」弹窗 —— 7 列（时间/人/动作/对象/字段/前后值），
   通用 .modal-card 的 580px 放不下，故加宽；表格区独立滚动 + 表头吸附，
   长日志下滚时列名不会消失（否则读到一半就分不清哪列是"修改前"）。 */
/* 7 列 × 全单行 ≈ 990px 的表格自然宽度；920px 会逼出横向滚动条（实测溢出 73px）。
   故按内容给宽，同时用 calc(100vw - 64px) 兜住窄屏，不让弹窗顶到屏幕边缘。 */
.achv-log-card{width:min(1140px,calc(100vw - 48px))}
.achv-log-body{gap:var(--sp-h10)}
.achv-log-bar{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.achv-log-bar .input{flex:1;min-width:180px}
.achv-log-chk{display:flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-sm);color:var(--t2);cursor:pointer;white-space:nowrap}
.achv-log-count{font-size:var(--fs-sm);color:var(--t3)}
.achv-log-wrap{max-height:min(56vh,520px);overflow:auto}
.achv-log-wrap .tbl th{position:sticky;top:0;z-index:1;background:var(--bg3)}
.achv-log-at{white-space:nowrap;color:var(--t2)}
.achv-log-who{white-space:nowrap}
/* 日志表每行的语义固定、且单元格文本都很短 ⇒ 一律单行，不许折行。
   折行的实测后果：动作「Excel 导入」被拆成「Excel 导 / 入」、字段「实际达成金额」被拆成
   两行，相邻行高参差不齐，一屏能看的记录数还少了一截。
   对象名可能很长 ⇒ 单独用省略号截断，全文走 title 悬停（见模板 :title）。 */
.achv-log-wrap .tbl td,.achv-log-wrap .tbl th{white-space:nowrap}
.achv-log-wrap .tag{white-space:nowrap}
.achv-log-target{max-width:210px;overflow:hidden;text-overflow:ellipsis}
/* v172：规则日志的「修改前/后」可能是长摘要（如档位版本「2026-01-01 ~ 不限 · 100%~120% 返 3%」），
   不封顶会把整张表撑出横向滚动条。超出部分省略，全文走 title（悬停可读）。 */
.achv-log-old,.achv-log-new{max-width:190px;overflow:hidden;text-overflow:ellipsis}
.achv-log-old{color:var(--t3)}
.achv-log-new{font-weight:500}
.achv-log-cleared{color:var(--dan);font-size:var(--fs-sm);font-weight:400}
.form-row{display:flex;flex-direction:column;gap:var(--sp-h6)}
.form-row label{font-size:var(--fs-sm);font-weight:500;color:var(--t2)}
.form-grid2{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3)}
/* v121 智能报单表：三个时点并排 */
.form-grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--sp-3)}
/* v121 合并：卡片内部分区标题 + 到货派生说明 */
.ap-sec{display:flex;align-items:center;gap:var(--sp-2);margin:var(--sp-3) 0 var(--sp-2);font-size:var(--fs-sm);font-weight:600;color:var(--t1)}
.ap-sec:first-child{margin-top:0}
.ap-sec-note{font-weight:400;font-size:var(--fs-sm);color:var(--t3)}
.ap-derive{margin:var(--sp-h2) 0 0;font-size:var(--fs-sm);color:var(--p-ink);background:rgba(15,118,110,.08);border-radius:var(--radius-xs);padding:var(--sp-h6) var(--sp-2)}
.ap-preview{margin-top:var(--sp-h10);border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:var(--sp-h10);background:var(--bg2)}
.ap-head{display:flex;gap:var(--sp-4);flex-wrap:wrap;font-size:var(--fs-sm);color:var(--t3);margin-bottom:var(--sp-2)}
.ap-warn{font-size:var(--fs-sm);color:var(--danger);background:rgba(192,57,43,.08);border-radius:var(--radius-xs);padding:var(--sp-h6) var(--sp-2);margin-bottom:var(--sp-h6);line-height:var(--lh-normal)}
.ap-warn-tip{color:var(--p-ink)}
.ap-adopt{margin-left:var(--sp-2);border:1px solid var(--p);background:transparent;color:var(--p-ink);border-radius:var(--radius-xs);padding:1px var(--sp-h10);font-size:var(--fs-sm);cursor:pointer}
.ap-adopt:hover{background:var(--p-solid);color:#fff}
.ap-tbl{width:100%;border-collapse:collapse;font-size:var(--fs-sm)}
.ap-tbl th{text-align:left;color:var(--t3);font-weight:500;padding:var(--sp-1) var(--sp-h6);border-bottom:1px solid var(--border-subtle)}
.ap-tbl td{padding:5px var(--sp-h6);border-bottom:1px solid var(--border-subtle);vertical-align:middle}
.ap-dim{color:var(--t3);font-size:var(--fs-xs)}
.ap-brand{display:inline-block;background:rgba(15,118,110,.12);color:var(--p-ink);border-radius:var(--radius-2xs);padding:1px var(--sp-h6);margin:1px var(--sp-1) 1px 0;font-size:var(--fs-xs)}
.ap-brand i{font-style:normal;opacity:.7;margin-left:var(--sp-h2)}
.sim-result{background:var(--bg2);border-radius:var(--radius-md);padding:var(--sp-4);margin-top:var(--sp-h6)}
.sr-row{display:flex;justify-content:space-between;align-items:center;padding:var(--sp-1) 0}
.sr-val{font-size:var(--fs-stat);color:var(--p-ink)}
.sr-note{font-size:var(--fs-sm);color:var(--t3);margin-top:var(--sp-2);padding-top:var(--sp-2);border-top:1px solid var(--border-subtle)}
.fade-enter-active,.fade-leave-active{transition:opacity var(--dur-slow)}
.fade-enter-from,.fade-leave-to{opacity:0}
.modal-enter-active,.modal-leave-active{transition:all var(--dur-slow) ease}
.modal-enter-from,.modal-leave-to{opacity:0;transform:translate(-50%,-46%)}

/* P0-1 维度入口卡片 */
.entry-row{display:flex;gap:var(--sp-4);margin-bottom:var(--sp-4);flex-wrap:wrap}
.entry-card{flex:1;min-width:260px;display:flex;flex-direction:column;gap:var(--sp-h10);padding:var(--sp-4) var(--sp-5)}
.entry-card h3{font-size:var(--fs-lg);font-weight:600;margin:0}
.entry-card p{font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal);margin:0;flex:1}
.entry-card .btn{margin-top:var(--sp-1);align-self:flex-start}
/* P0-3 状态标签（v112 R21：琥珀色统一用 --war 变量，适配暗黑主题） */

/* P0-4 详情弹层 */
.dt-head{display:flex;align-items:center;gap:var(--sp-h10);margin-bottom:var(--sp-h6)}
.dt-name{font-size:var(--fs-lg);font-weight:600;color:var(--t1)}
.dt-grid{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-h10) var(--sp-5)}
.dt-item{display:flex;flex-direction:column;gap:3px}
.dt-l{font-size:var(--fs-xs);color:var(--t3)}
.dt-v{font-size:var(--fs-md);color:var(--t1);font-weight:500}
.dt-sec{margin-top:var(--sp-4);padding-top:var(--sp-3);border-top:1px solid var(--border-subtle)}
.dt-sec h4{margin:0 0 var(--sp-2);font-size:var(--fs-base);font-weight:600;color:var(--t2)}
.dt-tier{width:100%;border-collapse:collapse;margin-top:var(--sp-2);font-size:var(--fs-sm)}
.dt-tier th,.dt-tier td{border:1px solid var(--border-subtle);padding:var(--sp-h6) var(--sp-2);text-align:left}
.dt-ok{color:var(--p-ink);font-weight:600}
.dt-note{background:rgba(var(--war-rgb),.1);border:1px solid rgba(var(--war-rgb),.3);color:var(--war);border-radius:var(--radius-md);padding:9px var(--sp-3);font-size:var(--fs-sm);margin-top:var(--sp-3);line-height:var(--lh-normal)}

/* 仪表盘 Tab（方案 A：KPI 置顶 + 条形达成列表） */
.dash-card{}
.dash-hd{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;margin-bottom:var(--sp-4)}
.dash-hd b{font-size:var(--fs-lg)}
/* v154 P2-A：页头右侧控件组（品牌筛选 + 统计月份）—— 品牌筛选原在图表卡内部，现与月份并排、统管全页 */
.dash-ctl{margin-left:auto;display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.dash-month{display:flex;align-items:center;gap:var(--sp-h6)}

/* KPI */
.dash-kpi{display:flex;gap:var(--sp-3);flex-wrap:wrap;margin-bottom:var(--sp-4)}
.kpi-hero{flex:1.4;min-width:170px;background:linear-gradient(135deg,rgba(15,118,110,.12),rgba(15,118,110,.04));border:1px solid rgba(15,118,110,.35);border-radius:var(--radius-lg);padding:var(--sp-4) var(--sp-5);display:flex;flex-direction:column;gap:var(--sp-1)}
.kpi-hero.risk{background:linear-gradient(135deg,rgba(var(--dan-rgb),.16),rgba(var(--dan-rgb),.05));border-color:rgba(var(--dan-rgb),.45)}
.kpi-sm{flex:1;min-width:130px;background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-lg);padding:var(--sp-4) var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-1);justify-content:center}
.kpi-num{font-size:var(--fs-num-lg);font-weight:700;color:var(--t1);line-height:var(--lh-title)}
.kpi-hero.money .kpi-num{color:var(--p-ink)}
.kpi-hero.risk .kpi-num{color:var(--dan)}
.kpi-unit{font-size:var(--fs-md);font-weight:500;color:var(--t3);font-style:normal;margin-left:var(--sp-h2)}
.kpi-lb{font-size:var(--fs-sm);color:var(--t3)}
/* v132：KPI 口径小字（如"按目标加权"），不占独立行 */
.kpi-sub{display:block;font-style:normal;font-size:var(--fs-xs);color:var(--t3);opacity:.85;margin-top:1px}

/* 图例 */
/* v132：状态图例内联进达成列表标题行 —— 小字弱化、靠右，明确只解释条形配色 */
.dash-legend{display:inline-flex;align-items:center;gap:var(--sp-3);flex-wrap:wrap;font-size:var(--fs-sm);color:var(--t3);margin-left:auto}
.rank-hd{display:flex;align-items:center;gap:var(--sp-3);flex-wrap:wrap;margin-bottom:var(--sp-h2)}
.rank-hd-t{font-size:var(--fs-base);font-weight:600;color:var(--t1)}
.dash-legend span{display:inline-flex;align-items:center;gap:5px}
.lg{width:10px;height:10px;border-radius:var(--radius-2xs);display:inline-block}
.lg.ahead{background:var(--suc)}
.lg.behind{background:var(--dan)}
.dash-legend-note{margin-left:auto;color:var(--t3)}
/* v154 A1：达成列表标题行的跨页导航（原页头副标题第 3 分句下沉至此） */
.rank-hd-link{font-size:var(--fs-sm);color:var(--p-ink);text-decoration:none;white-space:nowrap}
.rank-hd-link:hover{text-decoration:underline}

/* 条形达成列表 */
.dash-rank{display:flex;flex-direction:column;gap:var(--sp-3)}
.rank-row{border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:var(--sp-3) var(--sp-4);background:var(--bg)}
.rank-row.risk{border-color:rgba(var(--dan-rgb),.45);background:rgba(var(--dan-rgb),.05)}
.rank-row.done{border-color:rgba(var(--suc-rgb),.4)}
/* v132：原 .dash-nodata 长文案已删除（重复且无操作）
   v153：异常区只报「列表里看不出来的」问题，未填报不再进异常区 → 「本月尚未填报达成」的发现
   责任交由达成列表的 0% 行 + KPI「生效目标」数承担，本页不再有独立的长文案提示 */
/* v153：原 .rank-flash 闪烁定位样式已删 —— 它只服务于异常区「看预警 → 闪烁定位达成行」，
   异常区收窄为只报规则重复后该入口不存在（死 CSS 一并清理） */
.rr-top{display:flex;align-items:center;gap:var(--sp-2);margin-bottom:var(--sp-2);flex-wrap:wrap}
/* v185 R2：.rr-rank 与它的风险态变体（风险行把序号圈染红，像警示标记而非序号）已随模板里的
   序号圈一并删除 —— 不留死 CSS。 */
.rr-name{font-size:var(--fs-md);font-weight:600;color:var(--t1)}
.rr-scope{font-size:var(--fs-sm);color:var(--t3)}
.rr-ach{margin-left:auto;font-size:var(--fs-lg);font-weight:700;color:var(--p-ink)}
.rr-ach.val-warn{color:var(--dan)}
.rr-bar{height:14px;background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);overflow:hidden;position:relative;cursor:help}
.rr-bar-fill{height:100%;border-radius:var(--radius-sm);transition:width .35s ease;background:var(--p-dark)}

/* #354：rank-row 算式入口 + 进度条百分比 */
/* v132：行内「算式」按钮样式已移除（双入口收敛为「看算式」链接） */
.rr-calc-link{margin-left:var(--sp-h6);border:none;background:none;color:var(--p-ink);cursor:pointer;font-size:var(--fs-sm);text-decoration:underline;padding:0}
.rr-calc-link:hover{opacity:.8}
/* v154 G10：预计返利为 0 时「看算式」降为次级 —— 保持占位（不跳动），仅在行 hover 时显形 */
.rr-calc-link.dim{opacity:0;pointer-events:none}
.rank-row:hover .rr-calc-link.dim{opacity:.55;pointer-events:auto}
.rr-calc-loading{margin-left:var(--sp-2);font-size:var(--fs-sm);color:var(--t3)}
.rr-est{display:inline-flex;align-items:center;gap:var(--sp-h6)}
.rr-bar{height:16px}
/* v154 G1：条形内的百分比已删 —— 它与右上角达成率同指标不同值（被 min(100) 截断），
   同排两个数字且已达标行两者不等（110% vs 100%），用户必然追问"哪个对"；条形长度本身已表达比例 */

/* #356：异常预警区 */
.dash-anom{margin-bottom:var(--sp-4);border:1px solid rgba(var(--dan-rgb),.35);background:rgba(var(--dan-rgb),.06);border-radius:var(--radius-md);padding:var(--sp-3) var(--sp-4)}
.da-hd{font-size:var(--fs-base);font-weight:600;color:var(--dan);margin-bottom:var(--sp-2);display:flex;align-items:center}
.da-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:7px}
.da-item{display:flex;align-items:flex-start;gap:var(--sp-2);font-size:var(--fs-sm);color:var(--t1);line-height:var(--lh-normal)}
/* v132：异常条目可点击 —— 由只读警告升级为可闭环处理 */
.da-clickable{cursor:pointer;border-radius:var(--radius-sm);padding:5px 7px;margin:-5px -7px;transition:background var(--dur-base)}
.da-clickable:hover{background:rgba(var(--dan-rgb),.07)}
.da-clickable:focus-visible{outline:2px solid var(--p);outline-offset:1px}
.da-act{margin-left:auto;flex:0 0 auto;font-size:var(--fs-sm);color:var(--p-ink);white-space:nowrap}
.da-clickable:hover .da-act{text-decoration:underline}
.da-ic{flex:none;width:18px;text-align:center;color:var(--dan);font-weight:700}
.da-text{flex:none;font-weight:500}
.da-items{color:var(--t3);font-size:var(--fs-sm);flex:1;min-width:0}

/* #354：算式链 Modal */
.calc-card{width:620px}
.calc-sum{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-h10);margin-bottom:var(--sp-4)}
.cs-cell{background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:var(--sp-2) var(--sp-3);display:flex;flex-direction:column;gap:3px}
.cs-cell span{font-size:var(--fs-xs);color:var(--t3)}
.cs-cell b{font-size:var(--fs-md);color:var(--t1);font-weight:600}
.cs-cell .cs-ok{color:var(--suc)}
.calc-sec{margin-top:var(--sp-h6)}
.calc-sec h4{margin:0 0 var(--sp-2);font-size:var(--fs-base);font-weight:600;color:var(--t2)}
.calc-steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:var(--sp-h6)}
.cs-step{display:flex;align-items:center;gap:var(--sp-h10);background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:var(--sp-2) var(--sp-3)}
.cs-key{flex:none;min-width:84px;font-size:var(--fs-sm);font-weight:600;color:var(--p-ink);background:rgba(15,118,110,.1);border-radius:var(--radius-xs);padding:var(--sp-h2) var(--sp-2);text-align:center}
.cs-text{flex:1;font-size:var(--fs-sm);color:var(--t1);line-height:var(--lh-tight)}
.cs-val{flex:none;font-size:var(--fs-base);font-weight:700;color:var(--t1);font-variant-numeric:tabular-nums}
.calc-tiers th,.calc-tiers td{text-align:left}
.calc-tiers .tier-hit{background:rgba(var(--suc-rgb),.08)}
.calc-tiers .tier-miss{opacity:.62}

/* #355：What-if 试算器 */
.sim-slider{width:100%;margin-top:var(--sp-h6);accent-color:var(--p-dark)}
.sim-ov{margin-top:var(--sp-1)}
.sim-calc-btn{margin-top:var(--sp-h10)}
.sr-flag{font-size:var(--fs-sm);color:var(--war);margin-top:var(--sp-2);padding:var(--sp-h6) var(--sp-h10);background:rgba(var(--war-rgb),.1);border-radius:var(--radius-sm)}

/* v154 P0-C：本月时间进度参照条（44px 独占横幅）已并入 KPI 行第 5 张卡；
   其 dt-hint「虚线＝时间进度：条形超过虚线＝超前…」与达成列表图例逐字重复，一并删除 */
.lg.time{width:0;height:12px;border-radius:0;background:transparent;border-left:2px dashed var(--war)}

/* 条形上的时间进度虚线标记 */
.rr-bar-mark{position:absolute;top:-3px;bottom:-3px;width:0;border-left:2px dashed var(--war);z-index:2;pointer-events:none}
/* v156：.rr-pace 判语 chip（含 .ahead/.behind/.even 三态）随模板整块删除 ——
   条形颜色已表达超前/落后，完整句改为条形的 hover 提示（cursor:help 随之移到 .rr-bar） */
/* v151：条形改由「时间进度语义」着色（与预报·返利冲刺看板同口径） */
.rr-bar-fill.pace-ahead{background:var(--suc)}
.rr-bar-fill.pace-behind{background:var(--dan)}
.rr-meta{display:flex;gap:var(--sp-4);flex-wrap:wrap;font-size:var(--fs-sm);color:var(--t2);margin-top:var(--sp-2);align-items:baseline}
.rr-next{color:var(--t3)}
/* v154 G2/G3：risk 行的预判并入指标行尾的小 chip（原 38px 红底横幅已删，红色梯度归还标签与进度条） */
.rr-riskchip{display:inline-flex;align-items:center;font-size:var(--fs-sm);color:var(--dan)}

/* 年度合同返利（并入目标与返利） */
.contract-list{display:flex;flex-direction:column;gap:var(--sp-3)}
.contract-card{border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:var(--sp-4) var(--sp-4);background:var(--bg)}
.cc-top{display:flex;align-items:center;gap:var(--sp-2);margin-bottom:var(--sp-h10);flex-wrap:wrap}
.cc-actions{margin-left:auto;display:flex;gap:var(--sp-h6)}
.btn-xs{padding:3px var(--sp-h10);font-size:var(--fs-sm);line-height:var(--lh-normal);border-radius:var(--radius-sm)}
.btn-xs.danger{color:var(--dan);border-color:rgba(var(--dan-rgb),.4)}
.btn-xs.danger:hover{background:rgba(var(--dan-rgb),.1)}
.cb-line{display:flex;align-items:center;gap:var(--sp-2);font-size:var(--fs-base);color:var(--t2);cursor:pointer;font-weight:400}
.cb-line input{width:auto;margin:0}
.cc-name{font-size:var(--fs-md);font-weight:600;color:var(--t1)}
.cc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:var(--sp-h10) var(--sp-5)}
.cc-item{display:flex;flex-direction:column;gap:3px}
.cc-l{font-size:var(--fs-xs);color:var(--t3)}
.cc-v{font-size:var(--fs-md);color:var(--t1);font-weight:500}
.cc-tier{margin-top:var(--sp-3);padding-top:var(--sp-h10);border-top:1px solid var(--border-subtle)}
.cc-tier-h{font-size:var(--fs-sm);font-weight:600;color:var(--t2);margin-bottom:var(--sp-h6)}

/* v111: 月度构成 */
.cc-mo{margin-top:var(--sp-3);padding-top:var(--sp-h10);border-top:1px solid var(--border-subtle)}
.cc-mo-toggle{display:inline-flex;align-items:center;gap:var(--sp-h6);background:none;border:none;color:var(--p-ink);font-size:var(--fs-sm);font-weight:600;cursor:pointer;padding:var(--sp-1) 0}
.cc-mo-toggle svg{transition:transform var(--dur-base)}
.cc-months{margin-top:var(--sp-h10)}
.cc-months-save{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-h10);margin-bottom:var(--sp-2)}
.cc-ms-tip{font-size:var(--fs-sm);color:var(--t3)}
.cc-mtable-wrap{overflow-x:auto;border:1px solid var(--border-subtle);border-radius:var(--radius-md)}
.cc-mtable{margin-top:0;min-width:640px}
.cc-mtable th,.cc-mtable td{padding:5px var(--sp-2);white-space:nowrap}
.cc-m-label{font-weight:600;color:var(--t2)}
.cc-m-input{width:96px;padding:3px var(--sp-h6);font-size:var(--fs-sm);text-align:right}
.cc-mtotals{display:flex;gap:var(--sp-4);flex-wrap:wrap;margin-top:var(--sp-2);font-size:var(--fs-sm);color:var(--t2)}
.cc-mtotals .cc-mtotals-p{font-weight:600}
/* #357 目标分解：分解方式 + 校验条 + 锁定 */
.cc-mo-toolbar{display:flex;flex-direction:column;gap:var(--sp-2);margin-bottom:var(--sp-2)}
.cc-mo-split{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap}
.cc-mo-split-l{font-size:var(--fs-sm);color:var(--t2);font-weight:600}
.cc-mo-select{width:auto;padding:3px var(--sp-2);font-size:var(--fs-sm);min-height:28px}
.cc-mo-valid{display:flex;align-items:center;gap:var(--sp-4);flex-wrap:wrap;font-size:var(--fs-sm);padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);border:1px solid var(--border-subtle)}
.cc-mo-valid.ok{background:rgba(var(--suc-rgb),.12);border-color:var(--suc)}
.cc-mo-valid.warn{background:var(--danger-bg);border-color:var(--danger-txt)}
.cc-mo-valid b{font-weight:700}
.cc-mo-vs{color:var(--t3)}
.cc-mo-bad{color:var(--danger-txt);font-weight:700}
.cc-mo-good{color:var(--suc);font-weight:700}
.mo-locked{display:inline-flex;align-items:center;gap:var(--sp-1);font-weight:600;color:var(--t2);background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:var(--sp-h2) var(--sp-2);font-size:var(--fs-sm)}
.mo-lock{color:var(--t3);flex-shrink:0}
.cc-mtotals .cc-mtotals-p.ok{color:var(--suc)}
.cc-ti{width:90px;padding:3px var(--sp-h6);font-size:var(--fs-sm)}


@media(max-width:768px){
  .toolbar{flex-direction:column;align-items:stretch}
  .sel-filter{width:100%}
  .form-grid2{grid-template-columns:1fr}
  .form-grid3{grid-template-columns:1fr}
  .modal-card{width:94vw}
  .entry-row{flex-direction:column}
  .dt-grid{grid-template-columns:1fr}
  .dash-hd{flex-direction:column;align-items:flex-start}
  .dash-month{margin-left:0}
  .kpi-hero,.kpi-sm{min-width:0;flex:1 1 100%}
  .rr-top{gap:var(--sp-h6)}
  .rr-meta{gap:var(--sp-h10)}
  .dash-legend-note{margin-left:0;width:100%}
}

/* 冲突弹窗（409 规则冲突） */
.cf-tip{font-size:var(--fs-base);color:var(--t2);line-height:var(--lh-normal);margin:0 0 var(--sp-3)}
.cf-mo-hint{font-size:var(--fs-sm);color:var(--t3);font-weight:400;margin-left:var(--sp-h6)}
.cf-mo-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:var(--sp-2);margin-top:var(--sp-h6)}
/* v112 R13：月度网格折叠/展开 */
.cf-mo-label{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap}
.cf-mo-toggle{background:none;border:1px solid var(--bd);border-radius:var(--radius-xs);padding:var(--sp-h2) var(--sp-2);font-size:var(--fs-sm);color:var(--p-ink);cursor:pointer;margin-left:auto}
.cf-mo-toggle:hover{background:var(--bg2)}
.cf-mo-collapsed-tip{font-size:var(--fs-sm);color:var(--t3);background:var(--bg2);border:1px dashed var(--border-subtle);border-radius:var(--radius-xs);padding:var(--sp-2) var(--sp-h10);margin-top:var(--sp-1)}
/* v112 R14：达成填报行级保存状态 */
.achv-saving{font-size:var(--fs-sm);color:var(--t3);margin-left:var(--sp-h6)}
.achv-fail{font-size:var(--fs-sm);color:var(--dan);margin-left:var(--sp-h6);cursor:pointer;text-decoration:underline}
.cf-mo-cell label{display:block;font-size:var(--fs-sm);color:var(--t2);margin-bottom:3px}
.cf-mo-sum{display:flex;justify-content:space-between;align-items:center;margin-top:var(--sp-3);padding:var(--sp-h10) var(--sp-4);background:rgba(15,118,110,.08);border:1px solid rgba(15,118,110,.18);border-radius:var(--radius-sm)}
.cf-mo-sum span{font-size:var(--fs-base);color:var(--p-ink)}
.cf-mo-sum b{font-size:var(--fs-stat);color:var(--p-ink);font-weight:600}
.cf-tip b{color:var(--t1)}
/* v387（2026-10-06）：「档案管理 › xx」指路文案里的跳转按钮。
   原先是死文本（一句指向当时不存在的页面）⇒ 做成真入口。
   ⚠️ 因为这两句 .cf-hint 是**内联设色**（--dan / --war），按钮不能再跟着变色，
      否则出现两种红/橙互相打架 —— 固定用主交互色 + 下划线，视觉上明确"这里能点"。 */
.cf-jump{background:none;border:none;padding:0;margin:0;font:inherit;color:var(--p-ink);
  text-decoration:underline;cursor:pointer}
.cf-jump:hover{color:var(--p-ink)}
.cf-jump:focus-visible{outline:2px solid var(--p-dark);outline-offset:2px;border-radius:var(--radius-hair)}
/* §1.1 向导步骤条 + 引用按钮 + 预览 */
.cf-wizard-actions{display:flex;gap:var(--sp-h6);margin-left:auto}
.cf-steps{display:flex;gap:var(--sp-h6);padding:var(--sp-3) var(--sp-5) 0;border-bottom:1px solid var(--border-subtle)}
.cf-step{display:flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-sm);color:var(--t3);padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);flex:1;justify-content:center}
.cf-step span{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:var(--radius-circle);background:var(--bg2);color:var(--t2);font-size:var(--fs-sm);font-weight:700}
.cf-step.active{color:var(--t1);font-weight:600;background:rgba(15,118,110,.1)}
.cf-step.active span{background:var(--p-solid);color:#fff}
.cf-step.done span{background:var(--suc-solid);color:#fff}
.cf-step.done{color:var(--suc)}
.cf-mo-toolbar{display:flex;align-items:flex-end;justify-content:space-between;gap:var(--sp-h10);margin:var(--sp-1) 0 var(--sp-2);flex-wrap:wrap}
.cf-mo-label{font-size:var(--fs-base);color:var(--t2);font-weight:600}
.cf-mo-hint{font-size:var(--fs-xs);color:var(--t3);font-weight:400;margin-left:var(--sp-h6)}
.cf-mo-avg{display:flex;align-items:center;gap:var(--sp-h6)}
.cf-mo-avg .input-sm{width:170px}
.cf-review{display:flex;flex-direction:column;gap:var(--sp-h2)}
.cf-r-row{display:flex;justify-content:space-between;align-items:center;padding:var(--sp-h10) var(--sp-4);border-bottom:1px solid var(--border-subtle);font-size:var(--fs-md)}
.cf-r-row:last-child{border-bottom:none}
.cf-r-row span{color:var(--t3)}
.cf-r-row b{color:var(--t1);font-weight:600}
.cf-tbl{width:100%;margin-bottom:var(--sp-3)}
.cf-tbl td.cf-period{white-space:nowrap;color:var(--t2);font-variant-numeric:tabular-nums}
.cf-sol{font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal);background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:var(--sp-h10) var(--sp-3);margin:0}
.cf-sol b{color:var(--t1)}

@media(max-width:768px){
  .cf-tbl td.cf-period{white-space:normal}
}
/* v112 R13：320px 窄屏月度网格 4 列 → 2 列 */
@media(max-width:480px){
  .cf-mo-grid{grid-template-columns:repeat(2,1fr)}
}

/* v112 R26：打印样式 —— 财务/管理层打印仪表盘或月度构成表 */
@media print{
  .main-tabs,.toolbar,.entry-row,.achv-ops,.cc-actions,.cc-mo-toggle,
  .btn,.btn-mini,.btn-xs,.dash-month{display:none!important}
  .dash-card,.contract-card,.cc-mtable-wrap{border:none;box-shadow:none}
  .modal-overlay,.modal-card{position:static;transform:none;box-shadow:none;max-height:none;overflow:visible}
  .rr-bar-mark{display:none}
}
/* v123：全年月度达成柱状图 */
.dash-chart { margin: var(--sp-1) 0 var(--sp-h2); }
/* P2 项11：KPI 标题行（说明文案弱化为小字，与标题同行） */
.kpi-hd{display:flex;align-items:baseline;gap:var(--sp-h10);flex-wrap:wrap;margin-bottom:var(--sp-2)}
.kpi-hd-t{font-size:var(--fs-base);font-weight:600;color:var(--t1)}
/* v154 B1：原 .dash-kpi-note（KPI 说明）已删 —— 品牌筛选提到页头后不再需要解释作用域 */
/* v154 A2：原 P2 组5 的时间控件作用域标签（.scope-tag「单月视图」/ 图表侧「全年视图」）已全部删除 ——
   两处徽标本是为互相消歧而打的补丁；「实际返利仪表盘 / 统计月份」与图表「全年月度达成」自身已表达时间维度，
   且样式不一反而让两个维度的层级关系更乱 */
</style>
