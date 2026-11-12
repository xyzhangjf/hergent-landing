<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>商品档案</h1>
        <span class="page-sub">浏览与维护商品主档 · <b>点行尾「编辑」改名称/规格/价格/描述等（没改动的会保持原样）</b> · 品牌、进价、到货周期三列支持行内直接点改，下单日点格子选节奏</span>
      </div>
      <div class="pa-actions">
        <span class="pa-stat" v-if="total !== null"><b>{{ total }}</b>&nbsp;个商品</span>
        <!-- v335 按钮级门禁：本页写接口都归后端模块 data（与页面 module 一致）。
             补进价 = POST /api/products/batch-factory-price ⇒ create（该面板内还有
             「进价必填」开关，是 PUT /api/forecast/factory-price-gate ⇒ update；
             面板入口按**更低门槛**的 create 收起 —— 没有 create 就整条补价链都用不了） -->
        <button v-if="missingFactoryCount > 0 && canDo('data', 'create')" class="btn btn-ghost btn-sm pa-fp-btn" @click="openBatchFp"
                title="进价 ＝ 厂家跟你结算的价（元/箱），算「本期需付款」用的就是它。这里可逐行填，也可导出清单批量补">
          <Icon name="edit"/> 补进价<span class="pa-fp-n">{{ missingFactoryCount }}</span>
        </button>
        <!-- 新增 = POST /api/products/bulk-upsert ⇒ data/create；导入 = POST /api/import/execute ⇒ data/create -->
        <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="openAdd">+ 新增</button>
        <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" @click="openImport">导入</button>
        <button class="btn btn-ghost btn-sm" @click="exportXlsx">导出</button>
      </div>
    </div>

    <!-- 筛选 -->
    <div class="card pa-panel">
      <div class="pa-filters">
        <div class="pa-search">
          <svg class="pa-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <input v-model="keyword" class="input pa-kw" aria-label="搜索商品" placeholder="商品名称 / 条码 / 规格 / 编码" @input="onFilterChange">
        </div>
        <select v-model="brandFilter" class="input" aria-label="品牌筛选" @change="onFilterChange">
          <option value="">全部品牌</option>
          <option v-for="b in brandOptions" :key="b" :value="b">{{ b }}</option>
        </select>
        <select v-model="categoryFilter" class="input" aria-label="分类筛选" @change="onFilterChange">
          <option value="">全部分类</option>
          <option v-for="c in categoryOptions" :key="c" :value="c">{{ c }}</option>
        </select>
        <!-- v713：「含停用」裸复选框（无样式、无计数、措辞不统一）升级为全站统一件。
             ⚠️ 本页是**服务端分页**（limit/offset + total 由后端给），不能改成纯前端过滤
             —— 那样停用记录会混进某一页、total 也会对不上。故仍是接口参数驱动（切换会重新查询）。
             计数取自 `refreshProductIndex` 已缓存的**全量商品索引**（含停用），不额外发请求；
             口径按当前品牌/分类筛选收敛，免得筛完某个品牌后仍显示全表那 104 条。 -->
        <InactiveToggle
          :model-value="includeInactive"
          :count="inactiveProductCount"
          unit="个商品"
          align="inline"
          @update:model-value="onToggleInactive"
        />
        <button class="btn btn-ghost btn-sm" @click="resetFilters">重置</button>
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="products.length" class="table-wrap freeze-list" ref="listWrap">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th><th>名称</th><th v-if="isVisible('barcode')">条码</th><th v-if="isVisible('spec')">规格</th><th>单位</th>
            <!-- v233：报单单位 —— 主表「单位」列与舟谱模板「*单位」列的**共同来源**。
                 与左边的「单位」分开成列，因为它们是**两个概念**（混在一格正是 v217 的病根）：
                   · 「单位」= 档案单位（舟谱「小单位」语义，用于档案对账/价格档位）
                   · 「报单默认单位」= 实际下单用的单位（可为中单位，如「组」；永不为大单位）
                 真实数据里两者会不同：生产 285 个启用商品中 29 个不同，全是**档案没录过小单位**
                 那批（`unit` 落了默认值「件」）。 -->
            <th v-if="isVisible('order_unit')" title="报单时使用的单位 —— 主表「单位」列与舟谱模板「*单位」列都用它。留空 = 跟随左边的「单位」；在「编辑 → 包装单位」里可改">报单默认单位</th>
            <!-- v237：大单位/中单位 —— 舟谱导入自动带出（large_unit/large_ratio、medium_unit/medium_ratio）。
                 主表过去只渲染「单位」(=小单位)，导致经销商在档案里「只看到一个单位」。本列把
                 中单位、大单位也摊开，并显示换算关系（1 中单位=N 小单位、1 大单位=N 小单位），
                 方便核对箱/条/组等包装层级。无该层级时显示「—」。 -->
            <th v-if="isVisible('medium_unit')" title="中单位（如 条/组/板）：1 个中单位含多少个小单位。舟谱导入自动带出，可在此核对包装层级">中单位</th>
            <th v-if="isVisible('large_unit')" title="大包装（如 件/箱）：1 个大包装含多少个小单位。舟谱导入自动带出，可在此核对包装层级">大包装</th>
            <!-- v184b：到货周期（该单品下单后第几天到货）。位置放在「商品身份」块（名称/条码/规格/单位）
                 之后、价格块之前 —— 它是 SKU 属性，不属于价格组（标准售价/进价/分销价）。 -->
            <th v-if="isVisible('cycle')" title="该单品下单后第几天到货（如 +3天）。点格子可直接改；留空或 0 = 取消设置">到货周期</th>
            <!-- v674：下单日 —— 「哪天该下单」（到货周期答的是「下单后几天到」）。
                 它同时是预报页「今日下单」筛选的判据来源 ⇒ 在这里就能核对、补配。 -->
            <th v-if="isVisible('order_days')" class="col-od-th" title="该单品哪天该下单（每天 / 单号 / 双号 / 每周几 / 每月几号）。点格子可选；预报页的「今日下单」就按它判断">下单日</th>
            <th v-if="isVisible('brand')">品牌</th><th class="num">标准售价</th><th class="num" title="进价 ＝ 厂家跟你结算的价（元/箱），算「本期需付款」用的就是它。可留空：留空则按档案里的历史进价列取；点格子可直接改">进价</th><th v-if="isVisible('safety')" class="num">安全库存</th><th>状态</th><th></th>
          </tr></thead>
          <tbody>
            <tr v-for="(p, i) in products" :key="p.id" :class="{ stopped: p.is_active === 0 }">
              <td class="seq-cell"><span class="seq-num">{{ (page - 1) * pageSize + i + 1 }}</span></td>
              <td class="pa-name">{{ p.name }}</td>
              <td v-if="isVisible('barcode')" class="pa-mono">{{ p.barcode || '—' }}</td>
              <td v-if="isVisible('spec')">{{ p.spec || '—' }}</td>
              <td>{{ p.unit || '—' }}</td>
              <!-- v233：报单单位 —— 「有值/跟随」两态（不是「有值/空」）：
                   留空是一等状态（跟随档案单位），不是「没填」。用破折号说不清这件事。 -->
              <td v-if="isVisible('order_unit')" class="pa-ou-cell">
                <span v-if="p.order_unit" class="pa-ou-val"
                      :title="'报单默认单位（人工指定）：' + p.order_unit">{{ p.order_unit }}</span>
                <span v-else class="pa-ou-follow"
                      title="未单独指定 ⇒ 报单时跟随左边的「单位」">跟随</span>
              </td>
              <!-- v237：大单位/中单位 摊开显示（见表头注释）。无该层级显示「—」。 -->
              <td v-if="isVisible('medium_unit')" class="pa-mu-cell">
                <span v-if="p.medium_unit">{{ p.medium_unit }}<small v-if="Number(p.medium_ratio) > 0"> · 1{{ p.medium_unit }}={{ p.medium_ratio }}{{ p.unit || '小单位' }}</small></span>
                <span v-else>—</span>
              </td>
              <td v-if="isVisible('large_unit')" class="pa-lu-cell">
                <span v-if="p.large_unit">{{ p.large_unit }}<small v-if="Number(p.large_ratio) > 0"> · 1{{ p.large_unit }}={{ p.large_ratio }}{{ p.unit || '小单位' }}</small></span>
                <span v-else>—</span>
              </td>
              <!-- v184b：到货周期 —— 行内可编（沿用品牌/进价两列的改法）。
                   🔴 三态显示是**有意的**：
                     · 有值  → '+3天'（可点）
                     · 未设置 → 「未设」灰字 + 可点。这里**不用**「—」：本格是**可操作**的入口，
                       一个不表意的破折号不告诉用户「点它就能设」（进价列用「未录」同理）。
                       只在预报主表用「—」（那是纯展示、不可点）。
                     · 编辑中 → number 输入框，Enter 或失焦即存。
                   ⚠️ 「留空 = 取消设置」与**预报导入**的「留空 = 不改动」**语义相反**，这是刻意的：
                     导入是成百行的批量动作，空格子多半只是「这行没意见」；
                     而这里是用户**专门点开某一格**的定向动作，留空只能是「我要清掉它」。
                     故两边都各自显式提示（导入那边写在填写说明里，这里见 saveCycle 的 toast）。 -->
              <td v-if="isVisible('cycle')" class="pa-cyc-cell">
                <input v-if="editingCycleId === p.id" v-model="editCycle" class="input pa-cyc-input"
                       type="number" min="0" :max="ARRIVAL_MAX" step="1"
                       :title="'填 +几天到货（0~' + ARRIVAL_MAX + '）；留空或 0 = 取消设置'"
                       @keyup.enter="saveCycle(p)" @blur="saveCycle(p)">
                <span v-else-if="Number(p.arrival_lead_days) > 0" class="pa-cyc-val"
                      title="点这里改（该单品下单后第几天到货）" @click="startEditCycle(p)">{{ arrivalCycleText(p.arrival_lead_days) }}</span>
                <span v-else class="pa-cyc-none" title="点这里设置：该单品下单后第几天到货（如 3 = +3天）" @click="startEditCycle(p)">未设</span>
              </td>
              <!-- v674：下单日 —— 与左邻「到货周期」成对（哪天该下 → 下完几天到）。
                   三态与到货周期同构（有值 / 未设 / 编辑中），但**编辑不是行内输入框**：
                   下单日是一个规则串（如 w:2,4、p:odd），填串没人看得懂 ⇒ 点开弹层选。
                   🔴 无 data/update 权限时灰字且不绑 @click —— 不能点就别装成能点。 -->
              <td v-if="isVisible('order_days')" class="pa-od-cell">
                <span v-if="String(p.order_days || '').trim()" class="pa-od-val" :class="{ ro: !canEdit }"
                      :title="(canEdit ? '点这里改下单日 · ' : '') + orderRuleFull(p.order_days)"
                      @click="canEdit && openOrd(p)">{{ orderRuleText(p.order_days) }}</span>
                <span v-else class="pa-od-none" :class="{ ro: !canEdit }"
                      :title="'未设置 ⇒ 按「每天」算（预报页「今日下单」里恒命中）' + (canEdit ? '；点这里可设成 单号 / 双号 / 每周几 / 每月几号' : '')"
                      @click="canEdit && openOrd(p)">未设</span>
              </td>
              <td v-if="isVisible('brand')" class="pa-brand-cell">
                <input v-if="editingId === p.id" v-model="editBrand" class="input pa-brand-input" list="pa-brand-list"
                       @keyup.enter="saveBrand(p)" @blur="saveBrand(p)">
                <span v-else class="pa-brand" @click="startEditBrand(p)">{{ p.brand || '—' }}</span>
              </td>
              <td class="num">{{ money(p.sale_price) }}</td>
              <!-- 🔴 v226（2026-09-21）：此处原有**两列**（「进价」绑 `purchase_price`、
                   「厂价」绑 `factory_price`），用户拍板「进价跟厂价是一个意思」⇒ **合成一列**。
                   实测那 46 个两列都有值的商品上，`purchase_price` 与「分销价」「标准售价」
                   **46/46 完全相同**，且门店真实成交价也是这个数 ⇒ 它存的是**卖给门店的价**，
                   而 `factory_price` 才是厂家跟你结算的进货成本 ⇒ 留后者。
                   ⚠️ `purchase_price` 仍在库里、仍作 `factory_price` 为空时的回退（见 `fpEff()`），
                      只是不再单独成列。🔴 **该回退只在"档案里有没有价"这个语义下成立**：
                      它是元/小单位、且实测等于标准售价 ⇒ **不参与金额计算**
                      （预报页金额基准 `factoryPrice()` 只认 `factory_price`，见其定义处 v226b 注释）。 -->
              <td class="num pa-fp-cell">
                <input v-if="editingFpId === p.id" v-model="editFp" class="input pa-fp-input" type="number" min="0" step="0.01"
                       @keyup.enter="saveFp(p)" @blur="saveFp(p)">
                <span v-else-if="fpEff(p).from === 'factory'" class="pa-fp-val" @click="startEditFp(p)">{{ money(fpEff(p).v) }}</span>
                <!-- v165/v226：档案进价列为空、但历史进价列有值时，直接显示解析后的价
                     （不显示「未录」，否则用户会以为要重录一遍，而付款额其实已经在用那个值）。 -->
                <span v-else-if="fpEff(p).from === 'purchase'" class="pa-fp-from" @click="startEditFp(p)"
                      title="取自档案里的历史进价列（元/小单位，数值上等于标准售价）—— 这里只代表「档案里有价」，不代表能算金额；算「本期需付款」用的是元/箱的「进价」，点这里可直接填一个">取进价 {{ money(fpEff(p).v) }}</span>
                <span v-else class="pa-fp-miss" title="点这里填进价（档案里两个进价列都是空的）" @click="startEditFp(p)">未录</span>
              </td>
              <td v-if="isVisible('safety')" class="num">{{ p.safety_stock != null ? p.safety_stock : '—' }}</td>
              <td>
                <StatusBadge :active="p.is_active !== 0" :label="p.is_active === 0 ? '停用' : '启用'" />
              </td>
              <td class="pa-ops">
                <!-- v335 按钮级门禁：编辑=PUT /api/products/{id} ⇒ data/update
                     （弹窗内的「保存」/「停用此商品」不再重复判 —— 入口已藏） -->
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="openDetail(p)">编辑</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 分页 —— 🔴 必须在 `.table-wrap`（滚动容器）**外面**。
           放在里面时它跟表格一起滚：50 行/页时「下一页」在 3400px 处，得一路滚到底才找得到；
           而且横向滚动条正好压在最后一行上（实测 33 行时第 9 行被切）。 -->
      <div class="pa-pager" v-if="products.length && total > pageSize">
        <button class="btn btn-ghost btn-sm" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
        <span class="pa-pageinfo">第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 条</span>
        <button class="btn btn-ghost btn-sm" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
        <select v-model="pageSize" class="input pa-size" aria-label="每页显示条数" @change="onPageSizeChange">
          <option :value="20">20 / 页</option>
          <option :value="50">50 / 页</option>
          <option :value="100">100 / 页</option>
        </select>
      </div>
      <!-- 不能再写 v-else：分页块插进来后 v-if/v-else 不再相邻 ⇒ 改成显式条件 -->
      <div v-if="!loading && !products.length" class="state-empty">没有匹配的商品，调整筛选条件试试</div>
      <ColMenuPanel ref="panel" :col-list="COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />
    </div>

    <!-- v184c：商品「编辑」弹窗（由原「只读详情」升级而来 —— 入口仍是每行那个按钮，**不新增按钮**）。
         🔴 三条设计约束（改之前先读）：

         ① **保存只提交「真正改动过的字段」**（diff），而不是把整张表单 PUT 回去。理由三条：
            · **不留假痕迹** —— 进价框显示的是 `fpEff()` 解析值（可能是「取进价」的结果），
              无脑整表回传会把 `factory_price` 从 0 写成那个数，留痕里凭空多一条「进价 0→3.5」；
            · **不误清空** —— 表单没渲染到的字段永远不会被覆盖（与 bulk-upsert 那个坑同源）；
            · **并发更安全** —— 两人同时编辑各改各的字段，后保存的不吃掉先保存的。

         ② **条码可改（v804），厂家编码仍只读**。历史注释曾把条码锁成只读，理由是
            「唯一索引 + 关联键」；2026-11-07 生产只读探针实测，两条前提都不成立：
              · `PRAGMA index_list(products)` 里 `idx_products_barcode` 的 unique=0 ——
                v89 唯一索引迁移当年被跳过，生产长期有 24 组合法共码（多规格 / 赠品占位码 / 两个户头）；
              · 后端 `db/queries/products.py::product_update` 白名单里 `barcode` 一直就位，
                扫码 / 导入 / 报单搜索都是实时按主档查，改了自然跟随；FTS 有 AFTER UPDATE 触发器
                自动重建，历史单据存的是当时快照、本就不该改。
            ⇒ 真正跟着动的只有 `forecast_barcode_units`（按条码存的人工报单单位映射，
              后端改码时会把旧码映射搬迁到新码）。故这里放开编辑，并配三道护栏：
              格式校验、同名同规格「真重复建档」拦截、清空 / 共码的界面提示。

         ③ **「留空 = 清空该字段」**（数值即 0），与「新增商品」弹窗的「留空 = 不改动」**相反**：
            这里是**定向动作**（你专门点开这一个商品），留空只能是「我要清掉它」；
            新增那边是同名即更新的批量语义，空格子多半只是「这行没意见」。
            两者都各自写在界面上（见各字段的 pa-hint 与上面那句 pa-tip）。

         ⚠️ 价格字段的提交会同时触发后端既有的**调价审计**（`routers/data.py::update_product`
            的 `has_price` 分支 → `db.audit_log`），那是另一套「动作级」日志，与下面「修改记录」
            （字段级）**不是重复**：前者答「做过调价这个动作」，后者答「哪个字段从多少变成多少」。 -->
    <Teleport to="body">
      <Transition name="fade"><div v-if="detailOpen" class="pa-overlay" @click="tryCloseEdit()"></div></Transition>
      <Transition name="pop">
        <!-- v241：补 dialog 语义与键盘可达 —— 此前本弹窗既无 role=dialog（屏幕阅读器
             读不出"这是一个对话框"），也无 Esc 关闭、无初始聚焦（键盘用户打开后焦点仍在
             页面背景，要 Tab 很久才能走到表单）。tabindex="-1" 让它可被脚本聚焦。 -->
        <div v-if="detailOpen" class="pa-modal pa-edit" role="dialog" aria-modal="true"
             aria-labelledby="pa-edit-title" tabindex="-1" ref="editModal" @keydown.esc="tryCloseEdit()">
          <div class="pa-modal-hd">
            <b id="pa-edit-title">{{ isAdd ? '新增商品' : '编辑商品 · ' + (detailTarget?.name || '') }}</b>
            <button class="pa-x" @click="tryCloseEdit()"><Icon name="close"/></button>
          </div>
          <div class="pa-modal-body">
            <p class="pa-tip" v-if="isAdd">四个页签按需填，只填必填（商品名称）也能建档。留空的数值 = 用默认值，不会变成 0。</p>
            <p class="pa-tip" v-else>改哪个字段就只提交哪个 —— 没动过的字段不会被覆盖，也不会产生多余的修改记录。</p>

            <!-- v241：校验错误汇总条。字段级错误（红框 + 框下文案）覆盖名称与到货周期；
                 其余数值字段分散在 3 个 Tab，用这条统一列出并**可点击跳转** ——
                 否则用户在「价格」Tab 填错了，提示却在看不见的地方。 -->
            <div v-if="errorList.length" class="pa-errbar" role="alert">
              <span class="pa-errbar-hd">有 {{ errorList.length }} 处需要修正：</span>
              <button v-for="e in errorList" :key="e.key" type="button" class="pa-errbar-item" @click="focusField(e.key)">
                {{ e.label }}：{{ e.msg }}
              </button>
            </div>

            <!-- v241：改用**全局** .main-tabs / .main-tab（variables.css 注释明确「全站唯一一份」）。
                 此前自造的 pa-tabs/pa-tab **全仓零 CSS 定义** ⇒ 退化成浏览器默认按钮。
                 role="tablist"/"tab" + aria-selected：屏幕阅读器才能知道这是 Tab 组、当前在哪一页。 -->
            <div class="main-tabs" role="tablist" aria-label="商品资料分区">
              <button type="button" class="main-tab" role="tab" :aria-selected="tab==='base'" :class="{on: tab==='base'}" @click="tab='base'">基本信息</button>
              <button type="button" class="main-tab" role="tab" :aria-selected="tab==='pack'" :class="{on: tab==='pack'}" @click="tab='pack'">包装单位</button>
              <button type="button" class="main-tab" role="tab" :aria-selected="tab==='price'" :class="{on: tab==='price'}" @click="tab='price'">价格</button>
              <button type="button" class="main-tab" role="tab" :aria-selected="tab==='stock'" :class="{on: tab==='stock'}" @click="tab='stock'">库存效期</button>
              <!-- v855 W1：主数据子表（条码/供应商/换算/按仓补货点）。仅编辑模式可用：子表挂在 product_id 上，新增态还没 id。 -->
              <button type="button" class="main-tab" role="tab" :aria-selected="tab==='sub'" :class="{on: tab==='sub'}" :disabled="isAdd" :title="isAdd ? '先保存商品才能维护子表' : ''" @click="tab='sub'">主数据子表</button>
            </div>

            <!-- Tab 1 基本信息 -->
            <div v-show="tab==='base'" class="tab-pane">
              <div class="pa-form">
                <!-- v241：必填标识从「纯视觉星号」升级为可访问 —— aria-required + aria-invalid +
                     字段级错误文案（此前校验失败只有 toast，用户不知道错在哪个框）。 -->
                <label class="pa-f">
                  <span>商品名称 <i aria-hidden="true">*</i></span>
                  <input v-model="editForm.name" class="input" data-f="name" :class="{err: !!errors.name}"
                         aria-required="true" :aria-invalid="!!errors.name" aria-describedby="err-name" placeholder="必填">
                  <span id="err-name" class="field-err" v-if="errors.name">{{ errors.name }}</span>
                </label>
                <label class="pa-f"><span>规格</span><input v-model="editForm.spec" class="input" placeholder="如 200g×12"></label>
                <!-- v240：报单默认单位已从本 Tab 迁到「包装单位」Tab 的「默认单位」区块（与销售默认单位同排），
                     字段仍是 `products.order_unit`（v233 落地的报单单位真身），只是控件由手填文本改为下拉。 -->
                <label class="pa-f"><span>分类</span><input v-model="editForm.category" class="input" placeholder="如 液态奶"></label>
                <!-- v804：条码放开编辑 —— 文员建档时输错一位就得能改，锁死只会逼出重复档案。
                     新增 / 编辑共用同一个 v-model（不再分 isAdd 两套控件），改动走 diff 提交，
                     只有真改过才进 PUT body；字段级修改记录由后端 log_product_changes 留痕。 -->
                <label class="pa-f"><span>条码<span class="pa-hint">{{ isAdd ? '选填，扫码与导入靠它匹配' : '填错可在这里改' }}</span></span>
                  <input v-model="editForm.barcode" class="input" data-f="barcode"
                         :class="{err: !!errors.barcode}" :aria-invalid="!!errors.barcode"
                         aria-describedby="err-barcode" placeholder="选填；留空则不参与扫码匹配">
                  <span id="err-barcode" class="field-err" v-if="errors.barcode">{{ errors.barcode }}</span>
                  <span class="pa-bc-note" v-if="barcodeClearHint">{{ barcodeClearHint }}</span>
                  <span class="pa-bc-note" v-if="barcodeShareHint">{{ barcodeShareHint }}</span>
                </label>
                <label class="pa-f"><span>厂家编码<span class="pa-hint">{{ isAdd ? '选填' : '不可改' }}</span></span>
                  <input v-if="isAdd" v-model="editForm.product_code" class="input" data-f="product_code" placeholder="选填，上游厂家编码">
                  <input v-else :value="detailTarget?.product_code || '—'" class="input" readonly aria-readonly="true" title="厂家编码由上游同步，不可修改">
                </label>
                <label class="pa-f"><span>品牌<span class="pa-hint">保存时自动归一</span></span><input v-model="editForm.brand" class="input" list="pa-brand-list" placeholder="可手填或选已有"></label>
                <label class="pa-f"><span>别名<span class="pa-hint">逗号分隔的俗称，用于智能匹配</span></span><input v-model="editForm.alias" class="input" placeholder="如 纯甄,蒙牛纯甄"></label>
                <!-- v234 P1：业务范围控制 —— 该商品可用于哪些业务。三个开关独立，默认都开。 -->
                <!-- v241：role="group" + aria-labelledby —— 三个复选框是**一组**（属于同一个语义单元），
                     不加分组时屏幕阅读器只会念出三个孤立的「可销售/可退货/可采购」。
                     用 role=group 而非 <fieldset>：后者在 flex/grid 容器里各浏览器渲染不一致。 -->
                <div class="pa-f pa-f-full" role="group" aria-labelledby="lbl-scope">
                  <span id="lbl-scope">业务范围<span class="pa-hint">控制该商品可用于哪些业务</span></span>
                  <div class="check-group">
                    <label class="check-item"><input type="checkbox" v-model="canSale"> 可销售</label>
                    <label class="check-item"><input type="checkbox" v-model="canReturn"> 可退货</label>
                    <label class="check-item"><input type="checkbox" v-model="canPurchase"> 可采购</label>
                  </div>
                </div>
                <label class="pa-f"><span>顺序号<span class="pa-hint">列表/报单排序，越小越靠前；0 = 不指定</span></span><input v-model="editForm.order_seq" class="input" type="number" min="0" step="1" placeholder="0"></label>
                <label class="pa-f"><span>起订量<span class="pa-hint">一次最少订多少（件）</span></span><input v-model="editForm.min_order_qty" class="input" type="number" min="0" step="1" placeholder="0"></label>
              </div>
            </div>

            <!-- Tab 2 包装单位 -->
            <div v-show="tab==='pack'" class="tab-pane">
              <!-- 小单位（基础单位）卡片 -->
              <div class="sub-card">
                <div class="sub-card-hd">小单位（基础单位）</div>
                <div class="pa-form">
                  <label class="pa-f"><span>单位名</span><input v-model="editForm.unit" class="input" placeholder="件"></label>
                  <label class="pa-f"><span>条码</span><input :value="editForm.barcode || '—'" class="input" readonly aria-readonly="true" title="小单位条码就是这个商品的条码，在「基本信息」页签填或改"></label>
                  <label class="pa-f"><span>换算比</span><input class="input" value="1" readonly aria-readonly="true" title="小单位是基准单位，换算比恒为 1"></label>
                </div>
              </div>
              <!-- 中单位卡片 -->
              <div class="sub-card">
                <div class="sub-card-hd">中单位</div>
                <div class="pa-form">
                  <label class="pa-f"><span>中单位名<span class="pa-hint">如 条 / 组 / 板；留空 = 无中单位层级</span></span><input v-model="editForm.medium_unit" class="input" maxlength="8" placeholder="如 条"></label>
                  <label class="pa-f"><span>中单位条码<span class="pa-hint">选填，扫中包装码用</span></span>
                    <input v-model="editForm.medium_barcode" class="input" data-f="medium_barcode"
                           :class="{err: !!errors.medium_barcode}" :aria-invalid="!!errors.medium_barcode"
                           aria-describedby="err-medium_barcode" placeholder="选填">
                    <span id="err-medium_barcode" class="field-err" v-if="errors.medium_barcode">{{ errors.medium_barcode }}</span>
                  </label>
                  <label class="pa-f"><span>换算比<span class="pa-hint">1 中单位 = ? 个小单位</span></span><input v-model="editForm.medium_ratio" class="input" type="number" min="0" step="1" placeholder="如 5"></label>
                </div>
              </div>
              <!-- 大单位卡片 -->
              <div class="sub-card">
                <div class="sub-card-hd">大单位</div>
                <div class="pa-form">
                  <label class="pa-f"><span>大单位名<span class="pa-hint">如 件 / 箱；留空 = 无大单位层级</span></span><input v-model="editForm.large_unit" class="input" maxlength="8" placeholder="如 件"></label>
                  <label class="pa-f"><span>大单位条码<span class="pa-hint">选填，扫箱码用</span></span>
                    <input v-model="editForm.large_barcode" class="input" data-f="large_barcode"
                           :class="{err: !!errors.large_barcode}" :aria-invalid="!!errors.large_barcode"
                           aria-describedby="err-large_barcode" placeholder="选填">
                    <span id="err-large_barcode" class="field-err" v-if="errors.large_barcode">{{ errors.large_barcode }}</span>
                  </label>
                  <label class="pa-f"><span>换算比<span class="pa-hint">1 大单位 = ? 个小单位</span></span><input v-model="editForm.large_ratio" class="input" type="number" min="0" step="1" placeholder="如 40"></label>
                </div>
              </div>
              <!-- v683：本节由「默认单位」更名为**默认开单单位**，并说清它真正的作用。
                   🔴 为什么改名：这三个字段自 v234 起就有控件、能保存，但**没有任何建单页
                      读过它们**（生产非空值 0 条 ⇒ 等于没人用过、也没人发现不生效）。
                      v683 起它们决定"开单时单位下拉默认选中哪一档"，是本轮改造的落点。
                   空 = 跟随档案单位（再由后端按单据类型回退：采购回大包装、退货回小单位）。 -->
              <div class="sub-sec">默认开单单位<span class="pa-hint">开单时单位下拉**默认选中**哪一档；留空 = 跟随档案单位</span></div>
              <div class="pa-form">
                <label class="pa-f" title="新建采购订单 / 采购退货时，单位下拉默认选中这一档"><span>采购默认单位</span>
                  <select v-model="editForm.default_purchase_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in unitOptions" :key="'p'+o" :value="o">{{ o }}</option></select></label>
                <label class="pa-f" title="新建自提 / 车销 订单与退单时，单位下拉默认选中这一档"><span>销售默认单位</span>
                  <select v-model="editForm.default_sale_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in unitOptions" :key="'s'+o" :value="o">{{ o }}</option></select></label>
                <!-- v240：报单默认单位（原「报单单位」，在基本信息 Tab 的手填输入框）。
                     🔴 字段仍绑 `products.order_unit`（v233 落地的真身：主表「单位」列与舟谱模板「*单位」列同源），
                        只把控件改成与「销售默认单位」**同一个下拉**（同 class="input"、同尺寸、同样式、同「跟随档案单位」空项）。
                     🔴 单值语义 ⇒ 天然满足「最多一个报单默认单位」：选中新值即顶掉旧值；新增单位不会自动选中。 -->
                <label class="pa-f" title="报单时使用的单位 —— 主表「单位」列与舟谱模板「*单位」列都用它；留空 = 跟随档案单位"><span>报单默认单位</span>
                  <select v-model="editForm.order_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in orderUnitOptions" :key="'o'+o" :value="o">{{ o }}</option></select></label>
                <label class="pa-f" title="赠品出库时单位下拉默认选中这一档"><span>赠送默认单位</span>
                  <select v-model="editForm.default_gift_unit" class="input"><option value="">跟随档案单位</option><option v-for="o in unitOptions" :key="'g'+o" :value="o">{{ o }}</option></select></label>
              </div>
              <!-- v683：配了不存在的单位名 ⇒ 后端 PUT 会 400（`routers/data.py`）。这里提前
                   标出来，别等用户点保存才看到报错。历史上 `order_unit` 有 29 个商品是手填的
                   孤儿值（档案没录过小单位那批），所以只对 `order_unit` 放行、不判红。 -->
              <p v-if="staleUnitWarning" class="pa-warn">
                {{ staleUnitWarning }}
              </p>
              <!-- v234 P0：移动端开单可见单位（位掩码，勾选才在报单小程序出现） -->
              <div class="sub-sec" id="lbl-mobile">移动端开单可见单位<span class="pa-hint">勾选的单位才会在小程序报单里出现</span></div>
              <div class="check-group" role="group" aria-labelledby="lbl-mobile">
                <label class="check-item"><input type="checkbox" v-model="mobileSmall"> 小单位</label>
                <label class="check-item" v-if="editForm.medium_unit"><input type="checkbox" v-model="mobileMedium"> 中单位</label>
                <label class="check-item" v-if="editForm.large_unit"><input type="checkbox" v-model="mobileLarge"> 大单位</label>
              </div>
            </div>

            <!-- Tab 3 价格 -->
            <div v-show="tab==='price'" class="tab-pane">
              <div class="pa-form">
                <label class="pa-f"><span>标准售价<span class="pa-hint">导入模版里叫「售价」</span></span><input v-model="editForm.sale_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
                <!-- v226：只留一个「进价」输入框（绑 factory_price）。 -->
                <label class="pa-f"><span>进价<span class="pa-hint">厂家跟你结算的价（元/箱）；{{ isAdd ? '留空 = 暂不填，可后补' : '留空 = 按档案历史进价列取' }}</span></span><input v-model="editForm.factory_price" class="input" type="number" min="0" step="0.01" placeholder="留空 = 按档案历史进价列取"></label>
                <label class="pa-f"><span>分销价</span><input v-model="editForm.dist_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
                <!-- v855 W0/T1：库里早有、页面没接的 A 类字段。后端两处白名单都已放行 ⇒ 保存真实生效。 -->
                <label class="pa-f"><span>最低售价（元）</span><input v-model="editForm.min_sale_price" data-f="min_sale_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
                <label class="pa-f"><span>最高售价（元）</span><input v-model="editForm.max_sale_price" data-f="max_sale_price" class="input" type="number" min="0" step="0.01" placeholder="0"></label>
                <!-- v855 W1：税率（%），§4-C3 含税口径硬前置；库里已有列、后端白名单已放行，纯前端接通。 -->
                <label class="pa-f"><span>税率（%）</span><input v-model="editForm.tax_rate" data-f="tax_rate" class="input" type="number" min="0" step="0.01" placeholder="如 13"></label>
              </div>
              <!-- v234 P1：价格矩阵（按单位档位），本轮仅展示/录入，不切换预报/返利读价链 -->
              <div class="sub-sec">价格矩阵（按单位档位）</div>
              <div class="pm-wrap">
                <table class="tbl">
                  <thead><tr>
                    <th>单位档位</th><th class="num">批发价</th><th class="num">零售价</th><th class="num">最低售价</th><th class="num">进价</th><th>允许改价</th><th>允许看成本</th>
                  </tr></thead>
                  <tbody>
                    <tr v-for="row in priceRows" :key="row.level">
                      <td>{{ row.name || '—' }}</td>
                      <td class="num"><input v-model="row.wholesale_price" class="input pm-input" type="number" min="0" step="0.01"></td>
                      <td class="num"><input v-model="row.retail_price" class="input pm-input" type="number" min="0" step="0.01"></td>
                      <td class="num"><input v-model="row.min_price" class="input pm-input" type="number" min="0" step="0.01"></td>
                      <td class="num"><input v-model="row.purchase_price" class="input pm-input" type="number" min="0" step="0.01"></td>
                      <td class="pm-c"><label class="cb-hit"><input type="checkbox" v-model="row.allow_reprice"></label></td>
                      <td class="pm-c"><label class="cb-hit"><input type="checkbox" v-model="row.allow_view_cost"></label></td>
                    </tr>
                  </tbody>
                </table>
                <!-- v335 按钮级门禁：PUT /api/products/{pid}/unit-prices ⇒ data/update
                     （价格矩阵这一块可直接打开，不受上面「编辑」入口影响 ⇒ 单独判） -->
                <!-- v689：新增时价格矩阵随**主保存**一起落库（那时才有 pid），故不给独立按钮。 -->
                <button v-if="!isAdd && canDo('data', 'update')" type="button" class="btn btn-ghost btn-sm" :disabled="savingPrices" @click="saveUnitPrices()">{{ savingPrices ? '保存中…' : '保存价格矩阵' }}</button>
                <span v-else-if="isAdd" class="pa-hint">点底部「保存」时一起写入</span>
              </div>
            </div>

            <!-- Tab 4 库存效期 -->
            <div v-show="tab==='stock'" class="tab-pane">
              <div class="pa-form">
                <label class="pa-f"><span>安全库存</span><input v-model="editForm.safety_stock" class="input" type="number" min="0" step="1" placeholder="0"></label>
                <label class="pa-f"><span>保质期(天)</span><input v-model="editForm.expiry_days" class="input" type="number" min="0" step="1" placeholder="0"></label>
                <!-- v855 W0/T1：冷链储存条件与装车体积/重量，库里已有列，纯前端接通。 -->
                <label class="pa-f"><span>储存条件<span class="pa-hint">如 冷藏 2~6℃、常温；留空 = 未设置</span></span><input v-model="editForm.storage_condition" data-f="storage_condition" class="input" placeholder="如 冷藏 2~6℃"></label>
                <label class="pa-f"><span>重量（kg／件）</span><input v-model="editForm.weight_kg" data-f="weight_kg" class="input" type="number" min="0" step="0.001" placeholder="0"></label>
                <label class="pa-f"><span>体积（立方米／件）</span><input v-model="editForm.volume_m3" data-f="volume_m3" class="input" type="number" min="0" step="0.0001" placeholder="0"></label>
                <label class="pa-f">
                  <span>到货周期<span class="pa-hint">+几天到货；留空 = {{ isAdd ? '不设置' : '取消设置' }}</span></span>
                  <input v-model="editForm.arrival_lead_days" class="input" data-f="arrival_lead_days" type="number" min="0" :max="ARRIVAL_MAX" step="1"
                         :class="{err: !!errors.arrival_lead_days}" :aria-invalid="!!errors.arrival_lead_days"
                         aria-describedby="err-arrival" placeholder="如 3">
                  <span id="err-arrival" class="field-err" v-if="errors.arrival_lead_days">{{ errors.arrival_lead_days }}</span>
                </label>
                <!-- v855 W1：补货三件套 —— 与「主数据子表 / 按仓补货点」同源。库里已有列、后端白名单已放行。 -->
                <label class="pa-f"><span>补货提前期（天）</span><input v-model="editForm.lead_time_days" data-f="lead_time_days" class="input" type="number" min="0" step="1" placeholder="如 7"></label>
                <label class="pa-f"><span>复核周期（天）</span><input v-model="editForm.review_period_days" data-f="review_period_days" class="input" type="number" min="0" step="1" placeholder="如 30"></label>
                <label class="pa-f"><span>补货点（件）</span><input v-model="editForm.reorder_point" data-f="reorder_point" class="input" type="number" min="0" step="1" placeholder="0"></label>
              </div>
            </div>

            <!-- Tab 5 主数据子表（v855 W1）：条码 / 供应商货号进价 / 单位换算 / 按仓补货点 -->
            <div v-show="tab==='sub'" class="tab-pane">
              <div v-if="isAdd" class="pa-sub-add-hint">先保存商品，才能维护它的条码、供应商、单位换算与按仓补货点。</div>
              <template v-else>
                <!-- 5.1 条码：一个商品可挂多个条码（中/大单位码已在「包装单位」页签填，这里补扫不进的异码） -->
                <div class="sub-sec">条码<span class="pa-hint">一个商品可挂多个条码（中/大单位码已在「包装单位」页签填，这里补扫不进的异码）</span></div>
                <div class="pa-sub-add">
                  <input v-model="newBarcode" class="input" placeholder="条码（数字/字母/-/_，最多 32 位）">
                  <select v-model="newBarcodeType" class="input pa-sub-type">
                    <option value="ean13">EAN-13</option>
                    <option value="code128">Code128</option>
                    <option value="qr">二维码</option>
                    <option value="other">其它</option>
                  </select>
                  <button class="btn btn-sm btn-primary" :disabled="!newBarcode || subSaving" @click="addBarcode">添加</button>
                </div>
                <table class="tbl pa-sub-tbl">
                  <thead><tr><th>条码</th><th>类型</th><th class="pa-sub-op"></th></tr></thead>
                  <tbody>
                    <tr v-for="b in barcodes" :key="b.id">
                      <td>{{ b.barcode }}</td><td>{{ b.barcode_type }}</td>
                      <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="subSaving" @click="delBarcode(b.id)">删除</button></td>
                    </tr>
                    <tr v-if="!barcodes.length"><td colspan="3" class="pa-empty">暂无其它条码</td></tr>
                  </tbody>
                </table>

                <!-- 5.2 供应商货号 / 进价 -->
                <div class="sub-sec">供应商货号 / 进价<span class="pa-hint">记录各供应商给这个商品的货号与进价</span></div>
                <div class="pa-sub-add">
                  <select v-model="newSupplier.supplier_id" class="input"><option value="">选择供应商</option><option v-for="s in supplierOptions" :key="s.id" :value="s.id">{{ s.name }}</option></select>
                  <input v-model="newSupplier.supplier_sku" class="input" placeholder="供应商货号（选填）">
                  <input v-model="newSupplier.supplier_price" class="input pa-sub-num" type="number" min="0" step="0.01" placeholder="进价（元）">
                  <button class="btn btn-sm btn-primary" :disabled="!newSupplier.supplier_id || subSaving" @click="addSupplier">添加</button>
                </div>
                <table class="tbl pa-sub-tbl">
                  <thead><tr><th>供应商</th><th>货号</th><th class="num">进价(元)</th><th class="pa-sub-op"></th></tr></thead>
                  <tbody>
                    <tr v-for="s in productSuppliers" :key="s.id">
                      <td>{{ s.supplier_name || '—' }}</td><td>{{ s.supplier_sku || '—' }}</td><td class="num">{{ s.supplier_price }}</td>
                      <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="subSaving" @click="delSupplier(s.id)">删除</button></td>
                    </tr>
                    <tr v-if="!productSuppliers.length"><td colspan="4" class="pa-empty">暂无供应商记录</td></tr>
                  </tbody>
                </table>

                <!-- 5.3 单位换算 -->
                <div class="sub-sec">单位换算<span class="pa-hint">如 1 箱 = 12 件；已删除的不会列出</span></div>
                <div class="pa-sub-add">
                  <input v-model="newConv.from_unit" class="input" placeholder="从单位（如 箱）">
                  <span class="pa-conv-eq">=</span>
                  <input v-model="newConv.ratio" class="input pa-conv-ratio" type="number" min="0" step="0.0001" placeholder="数量">
                  <input v-model="newConv.to_unit" class="input" placeholder="到单位（如 件）">
                  <button class="btn btn-sm btn-primary" :disabled="!newConv.from_unit || !newConv.to_unit || subSaving" @click="addConv">添加</button>
                </div>
                <table class="tbl pa-sub-tbl">
                  <thead><tr><th>从单位</th><th class="num">数量</th><th>到单位</th><th class="pa-sub-op"></th></tr></thead>
                  <tbody>
                    <tr v-for="c in conversions" :key="c.id">
                      <td>{{ c.from_unit }}</td><td class="num">{{ c.ratio }}</td><td>{{ c.to_unit }}</td>
                      <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="subSaving" @click="delConv(c.id)">删除</button></td>
                    </tr>
                    <tr v-if="!conversions.length"><td colspan="4" class="pa-empty">暂无换算关系</td></tr>
                  </tbody>
                </table>

                <!-- 5.4 按仓补货点 -->
                <div class="sub-sec">按仓补货点<span class="pa-hint">不同仓库可设不同补货点与安全库存（保存即覆盖）</span></div>
                <div class="pa-sub-add">
                  <select v-model="newReorder.warehouse_id" class="input"><option value="">选择仓库</option><option v-for="w in warehouseOptions" :key="w.id" :value="w.id">{{ w.name }}</option></select>
                  <input v-model="newReorder.reorder_point" class="input pa-sub-num" type="number" min="0" step="1" placeholder="补货点(件)">
                  <input v-model="newReorder.safety_stock" class="input pa-sub-num" type="number" min="0" step="1" placeholder="安全库存(件)">
                  <button class="btn btn-sm btn-primary" :disabled="!newReorder.warehouse_id || subSaving" @click="addReorder">保存</button>
                </div>
                <table class="tbl pa-sub-tbl">
                  <thead><tr><th>仓库</th><th class="num">补货点(件)</th><th class="num">安全库存(件)</th><th class="pa-sub-op"></th></tr></thead>
                  <tbody>
                    <tr v-for="r in reorderPoints" :key="r.id">
                      <td>{{ r.warehouse_name || '—' }}</td>
                      <td class="num"><input v-model="r.reorder_point" class="input pa-sub-num" type="number" min="0" step="1"></td>
                      <td class="num"><input v-model="r.safety_stock" class="input pa-sub-num" type="number" min="0" step="1"></td>
                      <td class="pa-sub-op"><button class="btn btn-ghost btn-sm" :disabled="subSaving" @click="saveReorder(r)">更新</button></td>
                    </tr>
                    <tr v-if="!reorderPoints.length"><td colspan="4" class="pa-empty">暂无按仓补货点</td></tr>
                  </tbody>
                </table>
              </template>
            </div>

            <!-- 常驻底部：描述 / 状态 / 修改记录 -->
            <div class="pa-sec">描述</div>
            <label class="pa-f pa-f-full"><span>描述<span class="pa-hint">内部备注，不印在单据上{{ isAdd ? '' : '；留空 = 清空' }}</span></span>
              <textarea v-model="editForm.description" class="input pa-ta" rows="3" placeholder="选填"></textarea></label>

            <!-- 状态（仅编辑模式：新建商品一律启用，改状态是编辑的事） -->
            <template v-if="!isAdd">
            <div class="pa-sec">状态</div>
            <div class="pa-active">
              <StatusBadge :active="detailTarget?.is_active !== 0" :label="detailTarget?.is_active === 0 ? '已停用' : '启用中'" />
              <span class="pa-hint">停用后该商品不再出现在报单与小程序的可选列表里</span>
              <!-- 二次确认做成**内联**的（不叠第二层弹窗）：第一次点变成「确认停用」，点「取消」撤销。
                   停用是有业务后果的动作（商品从报单/小程序可选列表消失），故不给一键直通。 -->
              <button v-if="!confirmActive" class="btn btn-ghost btn-sm" @click="confirmActive = true">{{ detailTarget?.is_active === 0 ? '启用此商品' : '停用此商品' }}</button>
              <template v-else>
                <button class="btn btn-sm btn-danger" :disabled="savingActive" @click="applyActive(detailTarget?.is_active === 0 ? 1 : 0)">确认{{ detailTarget?.is_active === 0 ? '启用' : '停用' }}</button>
                <button class="btn btn-ghost btn-sm" @click="confirmActive = false">取消</button>
              </template>
            </div>
            </template>

            <!-- 修改记录（仅编辑模式：新商品还没有任何改动可查） -->

            <!-- 修改记录：后端自 v107.41 起**一直在写**（`product_update` 内部自动留痕），
                 本区块只是把**早已存在**的查询端点接出来 —— 在此之前前端零入口，
                 于是「改了但查不到谁改的」。首次展开才请求，不拖慢打开弹窗。 -->
            <template v-if="!isAdd">
            <div class="pa-sec pa-sec-click" @click="toggleChanges()">
              <span>修改记录</span>
              <span class="pa-hint">{{ changesLoaded ? ('共 ' + changesList.length + ' 条') : '点此展开' }}</span>
              <span class="pa-caret">{{ showChanges ? '收起' : '展开' }}</span>
            </div>
            <div v-if="showChanges" class="pa-log" ref="logBox">
              <div v-if="changesLoading" class="pa-log-empty">加载中…</div>
              <div v-else-if="!changesList.length" class="pa-log-empty">该商品还没有修改记录</div>
              <div v-else class="pa-log-list">
                <div v-for="(c, i) in changesList" :key="i" class="pa-log-row">
                  <span class="pa-log-t">{{ (c.created_at || '').slice(0, 16) }}</span>
                  <span class="pa-log-w">{{ c.user_name || '—' }}</span>
                  <span class="pa-log-f">{{ FIELD_CN[c.field_name] || c.field_name }}</span>
                  <span class="pa-log-v"><i>{{ logVal(c.old_value) }}</i> → <b>{{ logVal(c.new_value) }}</b></span>
                </div>
              </div>
            </div>
            </template>
          </div>
          <div class="pa-modal-ft">
            <span class="pa-ft-note" v-if="dirtyCount">{{ isAdd ? dirtyCount + ' 个字段已填，未保存' : dirtyCount + ' 个字段已改，未保存' }}</span>
            <!-- v241：有改动时「取消」先进内联确认态（放弃 / 继续编辑），
                 不直接关窗丢数据；按钮换成危险色以匹配「这是不可逆动作」。 -->
            <template v-if="confirmDiscard">
              <span class="pa-ft-ask">{{ isAdd ? '放弃这次新增？' : '放弃这 ' + dirtyCount + ' 处改动？' }}</span>
              <button class="btn btn-danger btn-sm" @click="tryCloseEdit(true)">确认放弃</button>
              <button class="btn btn-ghost btn-sm" @click="confirmDiscard = false">{{ isAdd ? '继续填写' : '继续编辑' }}</button>
            </template>
            <template v-else-if="isAdd">
              <button class="btn btn-ghost" @click="tryCloseEdit()">取消</button>
              <button class="btn btn-primary" :disabled="saving || !canSaveAdd"
                      :title="canSaveAdd ? '' : '商品名称必填'" @click="saveForm()">{{ saving ? '保存中…' : '保存' }}</button>
            </template>
            <template v-else>
              <button class="btn btn-ghost" @click="tryCloseEdit()">取消</button>
              <button class="btn btn-primary" :disabled="saving || !dirtyCount"
                      :title="dirtyCount ? '' : '还没有改动任何字段'" @click="saveForm()">{{ saving ? '保存中…' : '保存' }}</button>
            </template>
          </div>
        </div>
      </Transition>

      <!-- v674：下单日（单条）—— 点档案列表「下单日」格子打开。
           刻意做成弹层而不是行内输入框：值是一个**规则**（`w:2,4` / `p:odd` / `m:3,7,11`），
           填串没人看得懂。选项文案与预报页「批量设置下单日」逐字同一批 ——
           同一件事两个叫法，用户会以为功能不同。 -->
      <Transition name="fade"><div v-if="ordOpen" class="pa-overlay pa-ord-ov" @click="ordOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="ordOpen" class="pa-modal pa-ord" role="dialog" aria-modal="true" aria-label="设置下单日">
          <div class="pa-modal-hd">
            <b>下单日 · <span class="pa-ord-nm">{{ ordTarget ? ordTarget.name : '' }}</span></b>
            <button class="pa-x" @click="ordOpen = false"><Icon name="close"/></button>
          </div>
          <div class="pa-modal-body">
            <p class="pa-tip">配的是<b>规律</b>，不是某一个日期（配成「10月31号」这种具体日期，第二天就失效了）。预报页点<b>「今日下单」</b>就按它判断这个品今天该不该下。</p>
            <div class="pa-od-now">
              <span class="pa-od-k">当前</span>
              <span class="pa-od-v">{{ ordNowText }}</span>
              <span class="pa-od-hit" :class="{ off: !ordHitToday }">{{ ordHitToday ? '今天在列' : '今天不在列' }}</span>
            </div>
            <p v-if="ordMulti" class="pa-od-warn">当前是<b>组合规则</b>（多个条件任一命中），下面的单选只能表达一种 —— 重选会覆盖成单一规则。</p>

            <div class="pa-ord-modes">
              <label v-for="m in ORD_MODES" :key="m.v" class="ord-mode">
                <input type="radio" name="paOrdMode" :value="m.v" v-model="ordMode"> {{ m.t }}
              </label>
            </div>
            <div v-if="ordMode === 'w'" class="pa-ord-sub">
              <label v-for="w in WEEK_OPTS" :key="w.v" class="ord-wd">
                <input type="checkbox" :value="w.v" v-model="ordWeek"> {{ w.t }}
              </label>
            </div>
            <div v-if="ordMode === 'm'" class="pa-ord-sub">
              <input class="input pa-ord-month" v-model="ordMonthText" :class="{ bad: ordBad }"
                     placeholder="如 3、7、11、15、19、23、27" aria-label="每月几号下单，用顿号或逗号分隔">
              <span class="pa-ord-hint">填 1~31，用 、或 , 分隔</span>
            </div>
            <p class="pa-ord-preview">将要写入：<b>{{ ordPreview }}</b></p>
            <p class="pa-ord-hint">「每天」与「未设置」在「今日下单」里效果相同（都恒命中）—— 想恢复每天都下就选「每天」。</p>
          </div>
          <div class="pa-modal-ft">
            <!-- 颜色语义：只有「真的要改」和「填错了」才用警告橙；引导语/无变化一律灰
                 （`.pa-ft-note` 全局是橙，「与当前设置一致」用橙会让人以为哪里出错了）。 -->
            <span class="pa-ft-note" :class="{ calm: !ordBad && (!ordRule.ok || ordRule.rule === ordOrig) }">{{ ordSummary }}</span>
            <button class="btn btn-ghost" @click="ordOpen = false">取消</button>
            <button class="btn btn-primary" :disabled="ordBad || !ordRule.ok || ordSaving || ordRule.rule === ordOrig"
                    :title="ordRule.rule === ordOrig ? '与当前设置一致' : ''" @click="applyOrd">{{ ordSaving ? '保存中…' : '保存' }}</button>
          </div>
        </div>
      </Transition>

      <!-- 导入弹窗 -->
      <Transition name="fade"><div v-if="impOpen" class="pa-overlay" @click="impOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="impOpen" class="pa-modal" :class="{ 'pa-map': impStep === 'map' }">
          <div class="pa-modal-hd"><b>导入商品（Excel）</b><button class="pa-x" @click="impOpen = false"><Icon name="close"/></button></div>
          <div class="pa-modal-body">
            <p v-if="impStep === 'pick'" class="pa-tip">下载模板 → 按列填写 → 选择文件自动识别列并导入。重复名称/条码将更新而非新增。</p>
            <div class="pa-imp-row">
              <button class="btn btn-ghost" @click="downloadTpl">下载模板</button>
              <label class="btn btn-ghost pa-file-btn">
                选择文件
                <input type="file" accept=".xlsx,.xls,.csv" style="display:none" @change="onImpFile">
              </label>
              <span v-if="impFileName" class="pa-fname">{{ impFileName }}</span>
              <button v-if="impStep === 'pick'" class="btn btn-primary" :disabled="!impFile || impSaving" @click="previewImport">{{ impSaving ? '识别中…' : '下一步' }}</button>
            </div>
            <template v-if="impStep === 'map'">
              <p class="pa-tip">系统按列名猜字段，可能猜错（例如把「厂家商品编码」当成品牌）。核对「识别为」这一列，不对就在下拉里改 —— 标「不导入」的列不会进来。</p>
              <ImportMapping v-model="impMapping" :suggestions="impSuggestions" :field-options="impFieldOptions"
                             :memory="impMemory" v-model:incremental="impInc" />
            </template>
            <ImportReceipt :result="impResult" @undone="loadProducts()" />
          </div>
          <div class="pa-modal-ft">
            <template v-if="impStep === 'map'">
              <button class="btn btn-ghost" :disabled="impSaving" @click="impStep = 'pick'">返回</button>
              <button class="btn btn-primary" :disabled="impSaving" @click="doImport">{{ impSaving ? '导入中…' : '确认导入' }}</button>
            </template>
            <button v-else class="btn btn-primary" @click="impOpen = false">关闭</button>
          </div>
        </div>
      </Transition>

      <!-- v157 批量补进价弹窗：默认只列「未录进价」的启用商品 -->
      <Transition name="fade"><div v-if="fpOpen" class="pa-overlay" @click="fpOpen = false"></div></Transition>
      <Transition name="pop">
        <div v-if="fpOpen" class="pa-modal pa-wide">
          <div class="pa-modal-hd">
            <b>批量补进价 · 还有 {{ fpRows.length }} 个商品连进价都没有</b>
            <button class="pa-x" @click="fpOpen = false"><Icon name="close"/></button>
          </div>
          <div class="pa-modal-body">
            <p class="pa-tip">
              <b>进价 ＝ 厂家跟你结算的价</b>（元/箱），用于算「本期需付款 = 定稿量 × 进价」。<br>
              本表只列<b>连进价都没有</b>的商品 —— <b>档案里已有进价、或历史进价列里有值的一律不在列</b>，
              不必在这里重录（与工具栏徽标、导出清单同一个数）。<br>
              两种填法任选：① 直接在下表逐行填；② 点「导出待补清单」到 Excel 里填好，再点「导入回填」——
              回填按 <b>商品编号</b> 定位（编号缺失才退回条码），所以<b>没有条码的商品也能补</b>，前两列请勿改动。
            </p>

            <!-- v158 进价闸门：文案按开关实际状态陈述。此前 8 处文案无条件写「会被拒收」，
                 而代码里根本没有拒收逻辑 —— 开关存在就是为了让文案与行为都能说真话。 -->
            <div class="pa-fp-gate" :class="{ on: fpGate }">
              <label class="pa-fp-switch">
                <input type="checkbox" :checked="fpGate" :disabled="fpGateBusy" @change="toggleFpGate">
                <span><b>进价必填</b>（报单时拒收没录进价的商品）</span>
              </label>
              <span class="pa-fp-gate-hint">
                <template v-if="fpGate">
                  已开启：连进价都没有的商品，在<b>报单导入</b>与<b>小程序报单</b>时都会被拒收。<b v-if="fpGateMissing">当前还有 {{ fpGateMissing }} 个没补，建议先补完再保持开启。</b>
                </template>
                <template v-else>
                  未开启：价格没录也能正常报单 —— 档案里有进价的按进价算，<b>连进价都没有的才按标准售价估算（偏大）</b>。<span v-if="fpGateMissing"> 还有 {{ fpGateMissing }} 个商品价格没录。</span>
                </template>
              </span>
            </div>

            <div class="pa-fp-filters">
              <select v-model="fpBrand" class="input">
                <option value="">全部品牌</option>
                <option v-for="b in fpBrandOptions" :key="b" :value="b">{{ b }}</option>
              </select>
              <select v-model="fpCategory" class="input">
                <option value="">全部分类</option>
                <option v-for="c in fpCategoryOptions" :key="c" :value="c">{{ c }}</option>
              </select>
              <!-- v671：原「全选 / 取消全选」两个按钮并入表头那颗三态复选框 ——
                   全站统一为「一个控件 + 半选态」，不再每个面板一套按钮。 -->
            </div>

            <div v-if="fpViewRows.length" class="pa-fp-wrap">
              <table class="tbl pa-fp-tbl">
                <thead><tr>
                  <th class="pa-fp-ck">
                    <SelectAllCheckbox :checked="fpAllOn" :indeterminate="fpSomeOn"
                                       :disabled="!fpViewRows.length" :count="fpViewRows.length" unit="个商品"
                                       title="全选/取消当前筛选显示的这些商品（勾选的才会被填入进价）"
                                       @toggle="fpSelectAll" />
                  </th><th>条码</th><th>名称</th><th>规格</th><th>单位</th>
                  <th class="num">参考：分销价</th><th class="num">填入进价</th>
                </tr></thead>
                <tbody>
                  <tr v-for="r in fpViewRows" :key="r.id" :class="{ 'pa-row-off': !r._ck }">
                    <td class="pa-fp-ck"><label class="cb-hit"><input type="checkbox" v-model="r._ck"></label></td>
                    <td class="pa-mono">{{ r.barcode || '—' }}</td>
                    <td class="pa-name">{{ r.name }}</td>
                    <td>{{ r.spec || '—' }}</td>
                    <td>{{ r.unit || '—' }}</td>
                    <td class="num pa-fp-ref">{{ Number(r.dist_price) > 0 ? money(r.dist_price) : '—' }}</td>
                    <td class="num"><input v-model="r._fp" class="input pa-fp-input" type="number" min="0" step="0.01" placeholder="0.00"></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="state-empty">当前筛选下没有缺进价的商品 —— 都补好了</p>

            <p v-if="fpFiltered.length > fpShowLimit" class="pa-fp-more">
              表内只显示前 {{ fpShowLimit }} 个，另有 {{ fpFiltered.length - fpShowLimit }} 个请用「导出待补清单」批量处理
            </p>

            <div class="pa-fp-foot">
              <span class="pa-fp-count">已勾选 <b>{{ fpCheckedCount }}</b> 个 · 已填价 <b>{{ fpFilledCount }}</b> 个</span>
              <button class="btn btn-ghost btn-sm" @click="exportFpList">导出待补清单</button>
              <label class="btn btn-ghost btn-sm pa-file-btn">
                导入回填
                <input type="file" accept=".xlsx" style="display:none" @change="onFpFile">
              </label>
            </div>

            <div v-if="fpResult" class="pa-imp-result" :class="(fpResult.skipped?.length || fpResult.nokey) ? 'warn' : 'ok'">
              已更新 {{ fpResult.updated }} 个商品
              <template v-if="fpResult.unfilled">· {{ fpResult.unfilled }} 行进价留空（不算错）</template>
              <template v-if="fpResult.nokey">· {{ fpResult.nokey }} 行既没编号也没条码、认不出商品</template>
              <template v-if="fpResult.skipped?.length">· 跳过 {{ fpResult.skipped.length }} 个（{{ fpResult.skipped.slice(0, 3).map(s => (s.barcode || s.id) + '：' + s.reason).join('；') }}）</template>
            </div>
          </div>
          <div class="pa-modal-ft">
            <button class="btn btn-ghost" @click="fpOpen = false">关闭</button>
            <button class="btn btn-primary" :disabled="fpSaving || fpFilledCount === 0" @click="saveFpBatch">
              {{ fpSaving ? '保存中…' : `保存已填的 ${fpFilledCount} 行` }}
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 共享品牌候选 datalist：仅一份，避免每行重复渲染造成 DOM 爆炸（沿用 Forecast 修复范式） -->
    <datalist id="pa-brand-list">
      <option v-for="b in brandOptions" :key="b" :value="b"></option>
    </datalist>
  </div>
</template>

<script setup>
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useColSettings } from '../composables/useColSettings.js'
import ColMenuPanel from '../components/ColMenuPanel.vue'
import ImportMapping from '../components/ImportMapping.vue'
import ImportReceipt from '../components/ImportReceipt.vue'
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import { productsApi, importApi } from '../api/modules'
import * as XLSX from 'xlsx'
import { toast, canDo } from '../store'
/* v184b：到货周期文案 / 解析的**唯一实现**（与「本期预报」主表共用同一份，见该文件注释）。
   本页若自己再写一份格式化 = 第二份拷贝 = 静默漂移（同一商品两处显示不一致）。 */
import { arrivalCycleText, parseArrivalDays, ARRIVAL_MAX } from '../utils/arrival.js'
/* v671：表头全选（三态）全站统一件，原型 = 本期预报 v615 那颗。 */
import SelectAllCheckbox from '../components/SelectAllCheckbox.vue'
/* v713：已停用记录默认收起 + 显式开关。全站同一件（7 个页面共用），
   自带几何/高亮/窄屏换行处理，不在本页另写一份 .pa-check 裸框。 */
import InactiveToggle from '../components/InactiveToggle.vue'
/* v674：下单日（`products.order_days`）—— 与「到货周期」是**两个正交维度**：
   到货周期答「下单后几天到」，下单日答「哪天该下单」。
   判定 / 文案 / 规则组装**一律走 orderDays.js**（与预报主表、批量弹窗同一份实现），
   本页只负责展示与一个单条编辑入口 —— 自己再写一份格式化 = 第二份拷贝 = 静默漂移。 */
import { orderRuleText, orderRuleFull, orderRuleHit, parseOrderRule, todayLabel } from '../utils/orderDays.js'

/* 🔴 列设置（齿轮）：替换「序号」表头，可选列默认全开，核心列恒显。 */
const COLS = [
  { key: 'barcode', label: '条码', core: false },
  { key: 'spec', label: '规格', core: false },
  { key: 'order_unit', label: '报单默认单位', core: false },
  { key: 'medium_unit', label: '中单位', core: false },
  { key: 'large_unit', label: '大包装', core: false },
  { key: 'cycle', label: '到货周期', core: false },
  // v674：下单日。放在「到货周期」之后 —— 两列说的是同一件事的两头
  //   （哪天该下 → 下完几天到），拆开放会让用户来回横跳找。
  //   ⚠️ 老用户的列设置存在云端（useColSettings 的 `apply` 以 defaultVis() 起底、
  //   只覆盖存档里有的键）⇒ 新键不在存档里就保持默认可见，**不需要补迁移**。
  { key: 'order_days', label: '下单日', core: false },
  { key: 'brand', label: '品牌', core: false },
  { key: 'safety', label: '安全库存', core: false },
]
const { isVisible, toggleCol, resetCols } = useColSettings('PRODUCT-ARCHIVE', COLS)
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }

const loading = ref(false)
const products = ref([])
const total = ref(null)
const page = ref(1)
const pageSize = ref(50)
const keyword = ref('')
const brandFilter = ref('')
const categoryFilter = ref('')
const includeInactive = ref(false)
const brandOptions = ref([])
const categoryOptions = ref([])

// ---- v157 进价（v165 更正口径；v226b 实证再修正）----
// 🔴 进价 ≡ 厂家跟经销商结算的价（用户 2026-09-14 定调原话「厂价就是进价」；v226 起界面统一叫「进价」）。
// v132 曾把它另建成独立列 `factory_price`，与既有列 `purchase_price` 并列为两个「进价」输入框；
// v226 用户拍板「两词一个意思」⇒ 界面**合成一列**（对外叫「进价」，绑 `factory_price`）。
// 🔴 v226b 实证：**两列的"同义"仅止于界面文案，值本身既不同量纲、也不同语义** ——
//   `factory_price` 元/箱；`purchase_price` 元/小单位且实测 56/56 == `sale_price`（存的是卖给门店的价）。
//   ⇒ 本页的解析口径（`factory_price` 优先，缺则取 `purchase_price`）**只用于"有没有录过价"**：
//      列表展示 / 缺价计数 / 补价面板。**它不参与金额计算**（那是 `Forecast.vue::factoryPrice()`，只认前者）。
//   闸门开启后，两列都没有的商品会在报单导入 / 小程序报单时被拒收。
// 解析的唯一实现：前端 `fpEff()`（本页）/ 后端 `db.factory_price_sql`（同为"有没有"口径）。改口径请只改这两处。
const allProducts = ref([])           // 全量商品索引（含停用），供补进价面板与分类候选共用
/* v713：停用商品计数（工具栏「显示已停用（N）」用）。
   数据源就是上面这份全量索引 —— **不额外发请求**（本页是服务端分页，为算个数字再查一次不值得）。
   口径按当前品牌/分类筛选收敛：筛了「蒙牛」却还显示全表那 104 条，会让人以为数字坏了。
   关键词**不参与**：它走后端模糊匹配（名称/条码/规格/编码），前端复刻一份必然对不齐，
   宁可少算一项也不要给出一个和实际展开行数不符的数字。 */
const inactiveProductCount = computed(() => allProducts.value.filter(p => {
  if (p.is_active !== 0) return false
  if (brandFilter.value && p.brand !== brandFilter.value) return false
  if (categoryFilter.value && p.category !== categoryFilter.value) return false
  return true
}).length)
const missingFactoryCount = ref(0)    // 启用商品中「连进价都没有」的数量 → 为 0 时工具栏入口自动隐藏
const editingFpId = ref(null)
const editFp = ref('')
const fpOpen = ref(false)
const fpRows = ref([])                // [{...product, _ck, _fp}]
const fpBrand = ref('')
const fpCategory = ref('')
const fpSaving = ref(false)
const fpResult = ref(null)
const fpShowLimit = 200               // 面板内一次渲染上限（其余走「导出待补清单」）
// v158 进价闸门：开启后「报单导入」与「小程序报单」都会拒收**连进价都没有**的商品行；**默认关闭**。
// 关闭时价格没录也能照常报单：有进价的按进价算，只有两者皆无才按标准售价回退估算（偏大）。
// 文案必须如实说清，不能无条件写「会被拒收」（此前 8 处文案都这么写，而代码里根本没有拒收逻辑）。
const fpGate = ref(false)
const fpGateBusy = ref(false)
const fpGateMissing = ref(0)          // 后端权威的「连进价都没有」计数

const totalPages = computed(() => Math.max(1, Math.ceil((total.value || 0) / pageSize.value)))

/* ---- v157 批量补进价：派生视图 ---- */
const fpBrandOptions = computed(() => [...new Set(fpRows.value.map(r => r.brand).filter(Boolean))].sort())
const fpCategoryOptions = computed(() => [...new Set(fpRows.value.map(r => r.category).filter(Boolean))].sort())
const fpFiltered = computed(() => fpRows.value.filter(r =>
  (!fpBrand.value || r.brand === fpBrand.value) && (!fpCategory.value || r.category === fpCategory.value)))
const fpViewRows = computed(() => fpFiltered.value.slice(0, fpShowLimit))
/* v671：表头全选三态。范围 = **当前筛选可见**（fpViewRows，与表体 v-for 同一份数据），
   而不是 fpRows 全量 —— 否则用户「筛品牌 A 全选」会把别的品牌也勾上。 */
const fpAllOn = computed(() => fpViewRows.value.length > 0 && fpViewRows.value.every(r => r._ck))
const fpSomeOn = computed(() => !fpAllOn.value && fpViewRows.value.some(r => r._ck))
const fpCheckedCount = computed(() => fpViewRows.value.filter(r => r._ck).length)
const fpFilledCount = computed(() => fpViewRows.value.filter(r => r._ck && Number(r._fp) > 0).length)

const editingId = ref(null)
const editBrand = ref('')

// ---- v184b 到货周期：行内编辑（沿用品牌 / 进价两列的改法）----
// 🔴 与「本期预报」主表那列的关系 = **同一列、两个写入口**（预报导入 / 本页），
//    展示都走 utils/arrival.js::arrivalCycleText；主表网格里它仍是只读（`edit:'ro'`），
//    要改值只能来本页或走导入 —— 所以那里右键提示语指向的正是本页。
const editingCycleId = ref(null)
const editCycle = ref('')
const detailOpen = ref(false)
const detailTarget = ref(null)

/* ========================= v184c 商品编辑（原「只读详情」升级） =========================
   入口不变（仍是每行那个按钮），变的是弹窗从「只看」变成「可改」。

   🔴 保存走 **diff**：只提交真正改动过的字段，不是整表 PUT。三条理由见模板顶部注释
      （不留假痕迹 / 不误清空 / 并发更安全）。

   两份数据：
     · `editForm`     —— 与输入框双向绑定（用户改的是它）
     · `editBaseline` —— 打开弹窗那一刻的快照，**永不被写**
   两者归一化后不同 = 有未保存改动；`dirtyCount` 就是差异个数（驱动「保存」按钮的可用态）。 */
const editForm = ref({})
const editBaseline = ref({})
const saving = ref(false)
const confirmActive = ref(false)      // 停用/启用 的内联二次确认
const savingActive = ref(false)
const showChanges = ref(false)
const changesList = ref([])
const changesLoading = ref(false)
const changesLoaded = ref(false)      // 首次展开才请求，避免拖慢打开弹窗
const logBox = ref(null)              // 记录区（展开后滚进视野用）

/* v234 P0/P1：编辑弹窗 Tab 状态与新增字段的派生读写 */
const tab = ref('base')
const savingPrices = ref(false)

/* v241：字段级校验错误（此前校验失败只有 toast，用户不知道错在哪个框）。
   键 = 字段名，值 = 错误文案；空对象 = 无错误。每次保存前清空重算。 */
const errors = ref({})
/* v241：关闭时的「放弃改动」内联确认态（与 confirmActive 同一套交互语言）。 */
const confirmDiscard = ref(false)
/* v241：弹窗根元素引用 —— 打开后要把焦点移进弹窗，否则键盘用户按 Esc 无效、
   且要 Tab 很久才能走到表单。 */
const editModal = ref(null)

/* v241：字段 → 所在 Tab。用途：校验失败时**自动切到出错字段所在的 Tab** ——
   到货周期在「库存效期」、名称在「基本信息」，若用户当前在别的 Tab，
   只弹 toast 会让人完全找不到错误在哪（这是字段级错误呈现能生效的前提）。 */
const FIELD_TAB = {
  name: 'base', barcode: 'base', spec: 'base', category: 'base', brand: 'base', alias: 'base',
  order_seq: 'base', min_order_qty: 'base',
  can_sale: 'base', can_return: 'base', can_purchase: 'base',
  unit: 'pack', medium_unit: 'pack', medium_barcode: 'pack', medium_ratio: 'pack',
  large_unit: 'pack', large_barcode: 'pack', large_ratio: 'pack',
  default_purchase_unit: 'pack', default_sale_unit: 'pack',
  order_unit: 'pack', default_gift_unit: 'pack', mobile_order_units: 'pack',
  sale_price: 'price', factory_price: 'price', dist_price: 'price',
  min_sale_price: 'price', max_sale_price: 'price', tax_rate: 'price',
  safety_stock: 'stock', expiry_days: 'stock', arrival_lead_days: 'stock',
  storage_condition: 'stock', weight_kg: 'stock', volume_m3: 'stock',
  lead_time_days: 'stock', review_period_days: 'stock', reorder_point: 'stock',
}
/** 错误汇总条的数据源：把 errors 摊平成「字段名 + 文案」列表（保留插入顺序）。
    为什么还要汇总条 —— 数值字段（售价/进价/库存…）分散在 3 个 Tab，逐字段插错误
    <span> 要改 9 处模板；汇总条一处即可覆盖全部，且**可点击跳转**到出错字段。 */
const errorList = computed(() =>
  Object.entries(errors.value).map(([key, msg]) => ({ key, msg, label: (FIELD_CN[key] || key) }))
)

/** 跳到某字段所在 Tab，并把焦点移到该字段的输入框。 */
async function focusField(key) {
  const t = FIELD_TAB[key]
  if (t && tab.value !== t) tab.value = t
  await nextTick()
  const el = editModal.value?.querySelector(`[data-f="${key}"]`)
  if (el) el.focus()
}
// 价格矩阵（按单位档位）：[{level,name,wholesale_price,retail_price,min_price,purchase_price,allow_reprice,allow_view_cost}]
const priceRows = ref([])

/* 业务范围三个开关：editForm 里存 0/1 整数，这里用布尔 computed 桥接 checkbox。 */
const canSale = computed({ get: () => Number(editForm.value.can_sale) === 1, set: v => { editForm.value.can_sale = v ? 1 : 0 } })
const canReturn = computed({ get: () => Number(editForm.value.can_return) === 1, set: v => { editForm.value.can_return = v ? 1 : 0 } })
const canPurchase = computed({ get: () => Number(editForm.value.can_purchase) === 1, set: v => { editForm.value.can_purchase = v ? 1 : 0 } })

/* 移动端可见单位：editForm.mobile_order_units 是位掩码（bit0=小/1=中/2=大）。 */
function _setMobileBit(bit, on) {
  const cur = Number(editForm.value.mobile_order_units) || 0
  const mask = 1 << bit
  editForm.value.mobile_order_units = on ? (cur | mask) : (cur & ~mask)
}
const mobileSmall = computed({ get: () => (Number(editForm.value.mobile_order_units) || 0) & 1, set: v => _setMobileBit(0, v) })
const mobileMedium = computed({ get: () => (Number(editForm.value.mobile_order_units) || 0) & 2, set: v => _setMobileBit(1, v) })
const mobileLarge = computed({ get: () => (Number(editForm.value.mobile_order_units) || 0) & 4, set: v => _setMobileBit(2, v) })

/* 默认单位下拉可选项：取该商品当前各档位的单位名（小/中/大）。 */
const unitOptions = computed(() => {
  const f = editForm.value
  const arr = []
  if (f.unit) arr.push(f.unit)
  if (f.medium_unit) arr.push(f.medium_unit)
  if (f.large_unit) arr.push(f.large_unit)
  return arr
})

/* v240：报单默认单位的下拉可选项 = 三档单位（小/中/大）**+ 库里已有的历史值**。
   🔴 为什么要兜底历史值：`order_unit` 在 v240 之前是**手填文本**，生产里有 29 个商品的值
      并不等于任何一档单位名（那批商品档案没录过小单位、unit 落了默认「件」）。
      若只给三档选项，这些已生效的报单单位在下拉里**匹配不到任何 option** ⇒ 界面显示成空白
      （看着像「跟随档案单位」，实际不是）⇒ 用户以为没配、或保存时静默改掉。
      补进列表 ⇒ 看得见、可改回，不静默丢。没有历史孤儿值时行为与「销售默认单位」完全一致。 */
const orderUnitOptions = computed(() => {
  const arr = unitOptions.value
  const v = String(editForm.value.order_unit || '').trim()
  if (v && !arr.includes(v)) arr.push(v)
  return arr
})

/* v683：三个「默认开单单位」配了已不存在的单位名时的提示。
   🔴 为什么只提示、不自动纠正：那可能是用户刚把某个包装层级清空（例如删掉大单位），
      自动改成「跟随档案」会**静默丢掉一条人工决定**；提示出来让人自己定。
   🔴 `order_unit` 不在此列：它历史上有 29 个商品是手填的孤儿值（档案没录过小单位那批），
      那个通道按 v240 的设计允许孤儿值存在并显式列进下拉。 */
const staleUnitWarning = computed(() => {
  const f = editForm.value
  const opts = unitOptions.value
  const pairs = [
    ['采购默认单位', f.default_purchase_unit],
    ['销售默认单位', f.default_sale_unit],
    ['赠送默认单位', f.default_gift_unit],
  ]
  const bad = pairs.filter(([, v]) => {
    const s = String(v || '').trim()
    return s && !opts.includes(s)
  })
  if (!bad.length) return ''
  return bad.map(([lab, v]) => `${lab}「${v}」不是这个商品的单位`).join('；')
    + '。保存会被拒绝，请重选或改成「跟随档案单位」。'
})

/* v234 P1：拉取价格矩阵（按单位档位）。先按商品可售档位铺空行，再异步用已有数据覆盖。 */
async function loadUnitPrices(pid) {
  const t = detailTarget.value
  const base = [{ level: 0, name: t?.unit || '小单位' }]
  if (t?.medium_unit) base.push({ level: 1, name: t.medium_unit })
  if (t?.large_unit) base.push({ level: 2, name: t.large_unit })
  priceRows.value = base.map(l => ({ level: l.level, name: l.name, wholesale_price: 0, retail_price: 0, min_price: 0, purchase_price: 0, allow_reprice: true, allow_view_cost: true }))
  try {
    const d = await api('/api/products/' + pid + '/unit-prices')
    const items = d.items || []
    priceRows.value = priceRows.value.map(r => {
      const ex = items.find(x => x.unit_level === r.level)
      if (!ex) return r
      return { ...r, wholesale_price: Number(ex.wholesale_price) || 0, retail_price: Number(ex.retail_price) || 0, min_price: Number(ex.min_price) || 0, purchase_price: Number(ex.purchase_price) || 0, allow_reprice: !!Number(ex.allow_reprice), allow_view_cost: !!Number(ex.allow_view_cost) }
    })
  } catch (e) { /* 价格矩阵为增强项，失败不影响主流程 */ }
}

/* v234 P1：保存价格矩阵（整表替换）。独立端点，不走 diff 提交。 */
async function saveUnitPrices() {
  const pid = detailTarget.value?.id
  if (!pid) return
  savingPrices.value = true
  try {
    const rows = priceRows.value.map(r => ({
      unit_level: r.level, unit_name: r.name,
      wholesale_price: Number(r.wholesale_price) || 0, retail_price: Number(r.retail_price) || 0,
      min_price: Number(r.min_price) || 0, purchase_price: Number(r.purchase_price) || 0,
      allow_reprice: r.allow_reprice ? 1 : 0, allow_view_cost: r.allow_view_cost ? 1 : 0,
    }))
    await api('/api/products/' + pid + '/unit-prices', { method: 'PUT', body: { items: rows } })
    toast('价格矩阵已保存', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { savingPrices.value = false }
}

/* ============================ v855 W1：商品档案主数据子表（纯前端，消费后端 CRUD 端点） ============================
   ⚠️ 子表都挂在 product_id 上，故**仅编辑模式**有意义（新增态商品还没 id）；
      编辑弹窗「主数据子表」页签在 isAdd 时禁用。
   ⚠️ 端点形态（api() 已对 `data.data` / 裸数组 / {items} 三种信封归一）：
       · 条码    GET  /api/product-barcodes/{pid}        → 裸数组 [{id,barcode,barcode_type}]
                 POST /api/product-barcodes              → {success,id}   body {product_id,barcode,barcode_type}
                 DELETE /api/product-barcodes/{id}
       · 供应商  GET  /api/product-suppliers/{pid}        → 裸数组 [{id,supplier_id,supplier_sku,supplier_price,supplier_name}]
                 POST /api/product-suppliers             → {success,id}   body {product_id,supplier_id,supplier_sku,supplier_price}
                 DELETE /api/product-suppliers/{id}
       · 换算    GET  /api/unit-conversions               → {success,data:[...全量...]}（前端按 product_id 过滤；已删 is_active=0 不返回）
                 POST /api/unit-conversions               → {success,id}   body {product_id,from_unit,to_unit,ratio}
                 DELETE /api/unit-conversions/{id}        （软删 is_active=0）
       · 补货点  GET  /api/warehouse-reorder-points/{pid}  → {success,data:[...]} [{id,warehouse_id,warehouse_name,reorder_point,safety_stock}]
                 POST /api/warehouse-reorder-points        → {success}      body {product_id,warehouse_id,reorder_point,safety_stock}（upsert）
   🔴 供应商/仓库下拉是全局候选（不随商品变），加载一次后缓存，失败不阻塞主流程。 */
const barcodes = ref([])
const productSuppliers = ref([])
const conversions = ref([])
const reorderPoints = ref([])
const supplierOptions = ref([])   // [{id,name}]
const warehouseOptions = ref([])  // [{id,name}]
const subSaving = ref(false)
const subLoaded = ref(false)
const newBarcode = ref('')
const newBarcodeType = ref('ean13')
const newSupplier = ref({ supplier_id: '', supplier_sku: '', supplier_price: 0 })
const newConv = ref({ from_unit: '', to_unit: '', ratio: 1 })
const newReorder = ref({ warehouse_id: '', reorder_point: 0, safety_stock: 0 })

async function loadSubOptions() {
  if (supplierOptions.value.length && warehouseOptions.value.length) return
  try {
    const cs = await api('/api/contacts?type=supplier&limit=500')
    supplierOptions.value = (Array.isArray(cs) ? cs : (cs?.items || [])).map(x => ({ id: x.id, name: x.name }))
  } catch (e) { /* 候选是增强项 */ }
  try {
    const ws = await api('/api/warehouses')
    warehouseOptions.value = (Array.isArray(ws) ? ws : []).map(x => ({ id: x.id, name: x.name }))
  } catch (e) { /* 候选是增强项 */ }
}

async function loadSubData(pid) {
  if (!pid) return
  subLoaded.value = true
  const pidN = Number(pid)
  try { barcodes.value = await api('/api/product-barcodes/' + pidN) || [] } catch (e) { barcodes.value = [] }
  try { productSuppliers.value = await api('/api/product-suppliers/' + pidN) || [] } catch (e) { productSuppliers.value = [] }
  try {
    const all = await api('/api/unit-conversions') || []
    const list = Array.isArray(all) ? all : (all.data || [])
    conversions.value = list.filter(c => Number(c.product_id) === pidN)
  } catch (e) { conversions.value = [] }
  try {
    const rp = await api('/api/warehouse-reorder-points/' + pidN) || []
    reorderPoints.value = Array.isArray(rp) ? rp : (rp.data || [])
  } catch (e) { reorderPoints.value = [] }
}

async function addBarcode() {
  const pid = detailTarget.value?.id
  const code = String(newBarcode.value || '').trim()
  if (!pid || !code) return
  if (!isBarcodeOk(code)) { toast(BARCODE_ERR, 'err'); return }
  subSaving.value = true
  try {
    await api('/api/product-barcodes', { method: 'POST', body: { product_id: pid, barcode: code, barcode_type: newBarcodeType.value } })
    newBarcode.value = ''
    barcodes.value = await api('/api/product-barcodes/' + pid) || []
    toast('已添加条码', 'ok')
  } catch (e) { toast(e.message || '添加失败', 'err') }
  finally { subSaving.value = false }
}
async function delBarcode(id) {
  const pid = detailTarget.value?.id
  if (!pid) return
  subSaving.value = true
  try {
    await api('/api/product-barcodes/' + id, { method: 'DELETE' })
    barcodes.value = barcodes.value.filter(b => b.id !== id)
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { subSaving.value = false }
}

async function addSupplier() {
  const pid = detailTarget.value?.id
  const sid = Number(newSupplier.value.supplier_id)
  if (!pid || !sid) return
  subSaving.value = true
  try {
    await api('/api/product-suppliers', { method: 'POST', body: { product_id: pid, supplier_id: sid, supplier_sku: String(newSupplier.value.supplier_sku || '').trim(), supplier_price: Number(newSupplier.value.supplier_price) || 0 } })
    newSupplier.value = { supplier_id: '', supplier_sku: '', supplier_price: 0 }
    productSuppliers.value = await api('/api/product-suppliers/' + pid) || []
    toast('已添加供应商记录', 'ok')
  } catch (e) { toast(e.message || '添加失败', 'err') }
  finally { subSaving.value = false }
}
async function delSupplier(id) {
  const pid = detailTarget.value?.id
  if (!pid) return
  subSaving.value = true
  try {
    await api('/api/product-suppliers/' + id, { method: 'DELETE' })
    productSuppliers.value = productSuppliers.value.filter(s => s.id !== id)
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { subSaving.value = false }
}

async function addConv() {
  const pid = detailTarget.value?.id
  const f = String(newConv.value.from_unit || '').trim()
  const t = String(newConv.value.to_unit || '').trim()
  const r = Number(newConv.value.ratio)
  if (!pid || !f || !t || !(r > 0)) { toast('请填 从单位 / 数量 / 到单位（数量需大于 0）', 'err'); return }
  subSaving.value = true
  try {
    await api('/api/unit-conversions', { method: 'POST', body: { product_id: pid, from_unit: f, to_unit: t, ratio: r } })
    newConv.value = { from_unit: '', to_unit: '', ratio: 1 }
    const all = await api('/api/unit-conversions') || []
    const list = Array.isArray(all) ? all : (all.data || [])
    conversions.value = list.filter(c => Number(c.product_id) === pid)
    toast('已添加换算关系', 'ok')
  } catch (e) { toast(e.message || '添加失败', 'err') }
  finally { subSaving.value = false }
}
async function delConv(id) {
  const pid = detailTarget.value?.id
  if (!pid) return
  subSaving.value = true
  try {
    await api('/api/unit-conversions/' + id, { method: 'DELETE' })
    conversions.value = conversions.value.filter(c => c.id !== id)
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { subSaving.value = false }
}

async function saveReorder(rec) {
  const pid = detailTarget.value?.id
  const wid = Number(rec.warehouse_id)
  if (!pid || !wid) return
  subSaving.value = true
  try {
    await api('/api/warehouse-reorder-points', { method: 'POST', body: { product_id: pid, warehouse_id: wid, reorder_point: Number(rec.reorder_point) || 0, safety_stock: Number(rec.safety_stock) || 0 } })
    toast('已保存按仓补货点', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { subSaving.value = false }
}
async function addReorder() {
  const pid = detailTarget.value?.id
  const wid = Number(newReorder.value.warehouse_id)
  if (!pid || !wid) { toast('请选择仓库', 'err'); return }
  subSaving.value = true
  try {
    await api('/api/warehouse-reorder-points', { method: 'POST', body: { product_id: pid, warehouse_id: wid, reorder_point: Number(newReorder.value.reorder_point) || 0, safety_stock: Number(newReorder.value.safety_stock) || 0 } })
    newReorder.value = { warehouse_id: '', reorder_point: 0, safety_stock: 0 }
    reorderPoints.value = await api('/api/warehouse-reorder-points/' + pid) || []
    toast('已保存按仓补货点', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { subSaving.value = false }
}

/* 可编辑字段清单 —— **同时是提交白名单**（只有这里列的才可能进 PUT body）。
   v804：条码纳入本清单（编辑时能改、改动进 diff、后端落字段级修改记录）。
   🔴 v805 补漏：`medium_barcode` / `large_barcode` 两个输入框一直在「包装单位」页签里，
      后端 `product_update` / `product_create` 白名单也一直认，却**漏在本清单之外** ⇒
      改动既不算 dirtyCount（保存按钮永远灰），也不会进 POST/PUT body（新增同样静默丢弃）。
      与 v277「large_ratio 漏在后端白名单」同一类「漏一个」缺陷，不是设计取舍。
      ⇒ 加一个「模板绑定字段 ⊆ EDIT_FIELDS」的契约护栏，见 tests/product-barcode-editable.contract.mjs。
   ⚠️ 厂家编码仍不在这里：它由上游同步，不是手输纠错场景（仅新增态单独提交）。
   后端 `db/queries/products.py::product_update` 白名单里 `barcode` 一直存在，
   配套护栏在 `routers/data.py::update_product`（格式 / 真重复拦截 / 映射搬迁）。 */
const EDIT_FIELDS = [
  'name', 'barcode', 'spec', 'unit', 'order_unit', 'large_unit', 'large_ratio', 'medium_unit', 'medium_ratio',
  'medium_barcode', 'large_barcode',
  'category', 'brand', 'alias',
  'sale_price', 'purchase_price', 'factory_price', 'dist_price',
  'safety_stock', 'expiry_days', 'arrival_lead_days', 'description',
  // v234 P0/P1：业务范围开关 / 排序号 / 起订量 / 默认单位 / 移动端可见位掩码。
  'min_order_qty', 'order_seq', 'can_sale', 'can_return', 'can_purchase', 'mobile_order_units',
  'default_purchase_unit', 'default_sale_unit', 'default_gift_unit',
  // 🔴 v855 W0/T1 + W1：以下 9 列都在生产 products 表，且 `product_create` / `product_update`
  //    两处 allowed 白名单都已放行（证据见 `.workbuddy/stage11/product-allowlist.json`，
  //    W1 补丁又追加放行了 tax_rate / lead_time_days / review_period_days / reorder_point）⇒
  //    属「库里有、页面没接」的 A 类字段，纯前端即可真实生效，无 DDL、无需改后端。
  //    ⚠️ tax_rate 是 §4-C3 含税口径的硬前置；lead_time_days=补货提前期、review_period_days=复核周期、
  //       reorder_point=补货点，三列与「库存效期」页签的补货逻辑同源。W1 后端补丁已部署，本轮接上。
  'min_sale_price', 'max_sale_price', 'storage_condition', 'weight_kg', 'volume_m3',
  'tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point',
]
/* v233：`order_unit`（报单单位）是**字符串**字段、留空合法（= 跟随 `unit`）⇒
   不进 `EDIT_NUM_FIELDS`；`_norm` 对它做 trim 后比较即可。
   后端白名单在 `db/queries/products.py` 的 `product_update`（不加 = 这里填了也静默回旧值）。 */

/* 数值型字段（diff 比较、校验、提交都按数字；其余按 trim 后的字符串）。
   与「留空 = 清空」配套：数值留空归一成 0 提交，字符串留空提交空串。 */
const EDIT_NUM_FIELDS = new Set([
  'sale_price', 'purchase_price', 'factory_price', 'dist_price',
  'safety_stock', 'expiry_days', 'arrival_lead_days',
  'large_ratio', 'medium_ratio',
  // v234：整数型字段（金额相关走 0.01 步进，这里都是整数）
  'min_order_qty', 'order_seq', 'can_sale', 'can_return', 'can_purchase', 'mobile_order_units',
  // v855：售价上下限 / 重量 / 体积按数值归一（storage_condition 是文本，不在此）
  'min_sale_price', 'max_sale_price', 'weight_kg', 'volume_m3',
  // v855 W1：税率 / 补货提前期 / 复核周期 / 补货点 均按数值归一（税率留空 = 0 = 未设税率）
  'tax_rate', 'lead_time_days', 'review_period_days', 'reorder_point',
])

/* 修改记录里 `field_name`（英文键）→ 中文。
   ⚠️ 这是**展示层**叫法，与后端 `routers/import_router.py::FIELD_LABELS`（「导入列能识别成哪个
      字段」的候选清单）**受众不同**，故不强行共用一份；但**同一字段的叫法必须对齐**：
        · `sale_price` 后端导入标签写「售价」，本页列头写「标准售价」⇒ 本表跟**页面口径**
          （同屏一致优先，用户在同一个页面不该看到两种叫法）；
        · `arrival_lead_days` / `alias` / `description` 不在 FIELD_LABELS 里，用页面已有叫法。
   映射不到的键**原样显示英文**（不隐藏、不猜）—— 否则下一个人会以为记录丢了。 */
const FIELD_CN = {
  name: '商品名称', spec: '规格', unit: '单位', barcode: '条码', brand: '品牌',
  category: '分类', factory_price: '进价', purchase_price: '进价（历史字段）', dist_price: '分销价',
  sale_price: '标准售价', safety_stock: '安全库存', expiry_days: '保质期(天)',
  product_code: '厂家商品编码', arrival_lead_days: '到货周期', alias: '别名',
  order_unit: '报单默认单位',
  // v234 P0/P1 新增字段中文
  can_sale: '可销售', can_return: '可退货', can_purchase: '可采购', order_seq: '顺序号',
  default_purchase_unit: '采购默认单位', default_sale_unit: '销售默认单位',
  default_gift_unit: '赠送默认单位', mobile_order_units: '移动端可见单位',
  medium_barcode: '中单位条码', large_barcode: '大单位条码',
  description: '描述', wholesale_price: '批发价', min_order_qty: '起订量',
  is_active: '状态', status: '状态', lead_time_days: '补货提前期',
  review_period_days: '复核周期(天)', reorder_point: '补货点',
  weight_kg: '重量(kg)', volume_m3: '体积(立方米)',   large_unit: '大单位',
  // v855 W0/T1：A 类字段中文名（修改记录展示用；映射不到的键会原样显示英文，故补齐）
  min_sale_price: '最低售价', max_sale_price: '最高售价',
  storage_condition: '储存条件', tax_code_id: '税收分类编码', tax_rate: '税率(%)',
  large_ratio: '大单位换算比',
  unit_ratio: '换算比', medium_unit: '中包装单位', medium_ratio: '中包装换算比',
  created_at: '创建时间', updated_at: '更新时间',
}

/** 修改记录里「值」的展示美化。
 *  后端对数值列取 `str()` 落库，于是 `REAL` 列存 0 会写成 `'0.0'` —— 业务上就是「0」，
 *  末尾那个 `.0` 是浮点表示的噪音（对不懂技术的老板是纯干扰）。
 *  ⚠️ 只削**整数尾巴**，不碰其它任何字符：名称/规格/别名这类文本字段的值原样显示，
 *     否则「削尾巴」会把真实内容改掉（例如商品名正好叫「2026.0」）。
 *  空值统一显示「空」（比空白格更明确：它表示「改前是空的」，不是「没有这一列」）。 */
function logVal(v) {
  if (v === '' || v == null) return '空'
  const s = String(v)
  return /^-?\d+\.0$/.test(s) ? s.slice(0, -2) : s
}

/** 归一化：数值字段恒为数字（空/非法 → 0），其余为去掉首尾空白的字符串。
 *  ⚠️ 必须与后端口径一致 —— 若把 `''` 与 `0` 判成不同，就会为「其实什么都没改」多发一次 PUT，
 *  于是修改记录里凭空多出一条。 */
function _norm(k, v) {
  if (EDIT_NUM_FIELDS.has(k)) {
    const n = Number(v)
    return isFinite(n) ? n : 0
  }
  return String(v == null ? '' : v).trim()
}

/* 未保存改动数（0 → 保存按钮置灰）。 */
const dirtyCount = computed(() => {
  const a = editForm.value || {}, b = editBaseline.value || {}
  let n = 0
  for (const k of EDIT_FIELDS) if (_norm(k, a[k]) !== _norm(k, b[k])) n++
  return n
})

/* v804：条码格式 —— 与后端 `routers/data.py::_clean_barcode` 同一份口径。
   生产只读实测：最长 15 位、仅 1 条测试档案含下划线 ⇒ 放行数字 / 字母 / - / _，最多 32 位；
   空格、中文、全角符号一律拒（文员从 Excel 复制粘贴最常见的错就是带空格或多一位）。 */
const BARCODE_RE = /^[0-9A-Za-z_-]{0,32}$/
const BARCODE_ERR = '条码只能填数字、字母、- 或 _，最多 32 位，且不能带空格'
function isBarcodeOk(v) { return BARCODE_RE.test(String(v == null ? '' : v).trim()) }

/* v805：三档条码（小单位 = 主条码 / 中单位 / 大单位）共用同一份格式口径。
   文员从 Excel 往中、大单位条码框里粘贴同样会带空格或多一位，不该只防主条码。
   ⚠️ 输入框**不要 maxlength**：那会在用户看不见的情况下静默截断（v804 已定原则），
      超长一律在保存时拦下并说明，让人自己决定怎么改。 */
const UNIT_BARCODE_FIELDS = ['medium_barcode', 'large_barcode']
function barcodeErr(k) {
  return k === 'barcode' ? BARCODE_ERR
    : `${FIELD_CN[k] || '条码'}只能填数字、字母、- 或 _，最多 32 位，且不能带空格`
}

/* v804：条码纠错的两条**行内提示**（是提示不是错误 ⇒ 不拦保存、不进错误汇总条）。
   ① 清空：原本有码改成空 ⇒ 扫码、舟谱导入都匹配不到这个商品；
   ② 共码：生产存在多规格共码 / 赠品占位码，属合法业务，但扫码按建档顺序命中其中一条，
      必须让文员看见，不能静默放行。 */
const barcodeClearHint = computed(() => {
  if (isAdd.value) return ''
  const old = String(editBaseline.value?.barcode || '').trim()
  const now = String(editForm.value?.barcode || '').trim()
  return (old && !now) ? '清空后扫码、舟谱导入都匹配不到这个商品，请确认是不是真要清空' : ''
})
const barcodeShareHint = computed(() => {
  const now = String(editForm.value?.barcode || '').trim()
  if (!now || !isBarcodeOk(now)) return ''
  const others = (allProducts.value || []).filter(p =>
    String(p.barcode || '').trim() === now && p.id !== detailTarget.value?.id)
  if (!others.length) return ''
  return `已有 ${others.length} 个商品用这个条码（如「${others[0].name}」）；多规格共码属正常，保存后扫码会匹配其中一条`
})

/* v689：新增与编辑**共用同一份弹窗模板**（靠 `formMode` 切换），不再各写一套。
   🔴 为什么必须共用：此前「新增」是另一个独立弹窗（`.pa-modal` 平铺 12 个字段），
      与编辑那套（4 个页签 + 包装单位 + 价格矩阵 + 业务范围）越改越不像 ——
      用户看到的就是「同一个商品，两个页面两种样子」。共用后字段/顺序/校验/样式
      天然一致，将来加字段也只需改一处。 */
const formMode = ref('edit')              // 'edit' | 'add'
const isAdd = computed(() => formMode.value === 'add')
/** 弹窗是否「有未保存内容」（关闭时要问一句）。v804 起条码已进 `EDIT_FIELDS`、
 *  `dirtyCount` 能看见；只需额外补上仍只读、由新增单独提交的「厂家编码」。 */
const hasUnsaved = computed(() => isAdd.value
  ? (dirtyCount.value > 0 || !!String(editForm.value.product_code || '').trim())
  : dirtyCount.value > 0)
/** 新增时「保存」按钮的可用条件：只要求名称非空（其余字段都有默认值）。 */
const canSaveAdd = computed(() => !!String(editForm.value.name || '').trim())

// 导入弹窗
const impOpen = ref(false)
const impFile = ref(null)
const impFileName = ref('')
const impResult = ref(null)
const impSaving = ref(false)
/* v178 列映射确认：导入由「一步」改为「两步」——先识别、让你看清每一列被当成什么，再执行。
   此前是 preview 的结果直接当 mapping 喂给 execute，中间无人可看：实测把「厂家商品编码」
   的编码串按关键词「厂家」写进了品牌列（`products.brand`），用户全程无感。 */
const impStep = ref('pick')          // pick=选文件 | map=确认列映射
const impSuggestions = ref([])       // /preview 的 suggestions（含样例值）
const impFieldOptions = ref([])      // 候选字段（**后端给**，前端不自己写一份键→中文）
const impMapping = ref({})
/* v303：映射记忆提示（后端回的 `remembered`）+ 「跳过已存在的记录」开关。
   商品建档的重复导入没有业务价值（同条码/同名称再建一次就是脏档案）⇒ 默认打开。 */
const impMemory = ref(null)
const impInc = ref(true)

async function loadProducts() {
  loading.value = true
  try {
    const q = []
    if (keyword.value) q.push('keyword=' + encodeURIComponent(keyword.value))
    if (brandFilter.value) q.push('brand=' + encodeURIComponent(brandFilter.value))
    if (categoryFilter.value) q.push('category=' + encodeURIComponent(categoryFilter.value))
    if (includeInactive.value) q.push('include_inactive=1')
    q.push('limit=' + pageSize.value)
    q.push('offset=' + ((page.value - 1) * pageSize.value))
    const d = await api('/api/products?' + q.join('&'))
    products.value = d.items || []
    total.value = d.total || 0
  } catch (e) { toast(e.message || '加载商品失败', 'err') }
  finally { loading.value = false }
}

async function loadBrandOptions() {
  try {
    const d = await api('/api/brands?include_inactive=1')
    brandOptions.value = (Array.isArray(d) ? d : []).map(b => b.name).filter(Boolean)
  } catch (e) { /* 品牌候选为增强项，失败不影响主流程 */ }
}

// v157：一次性拉全量商品（含停用）做「商品索引」——
//   ① 分类筛选候选；② 「缺进价」计数（决定工具栏补进价入口显不显示）；③ 批量补进价面板的数据源。
// 428 行量级可接受；原先只为分类候选单独拉过一次，此处合并为一份缓存，避免重复请求。
async function refreshProductIndex() {
  try {
    const d = await api('/api/products?include_inactive=1&limit=5000')
    allProducts.value = Array.isArray(d.items) ? d.items : []
    categoryOptions.value = [...new Set(allProducts.value.map(p => p.category).filter(Boolean))].sort()
    recomputeMissingFactory()
  } catch (e) { /* 商品索引为增强项，失败不影响主流程 */ }
}

// v165 进价口径：**档案里有没有录过价格** —— 本函数回答的是这个。
// v132 曾把进价另建成独立列 factory_price，实测真实租户 `factory_price` 全空，价都在 purchase_price 里，
// 故判据放宽为「有厂价用厂价、没有才取历史进价」。
// 本函数是前端**唯一**的解析处（与后端 `factory_price_sql` 逐字同规则），一处供三用：
// 列表展示 / 缺价计数（工具栏徽标）/ 批量补价面板的数据源。
// 🔴 v226b 实证修正（原注释写「两列是**同一个量**」，**该表述是错的**，别再用）：
//   · `factory_price` = **元/箱**；`purchase_price` = **元/小单位**（实测 `factory_price = pp × perCase × 0.9`，46/46 成立）；
//   · 且 `purchase_price` 实测 **56/56 == `sale_price`**（46/46 还 == `dist_price`）⇒ 它存的是「卖给门店的价」。
//   ⇒ 回退**只在本函数这种「有没有」的语义下成立**（量纲不参与运算，值仅作展示与计数）。
//   🔴 **禁止**把本函数的返回值当作「元/箱 单价」去做乘法 —— 预报页金额基准走的是
//     `Forecast.vue::factoryPrice()`，那个**不回退**。两处口径有意分家，别互相"对齐"。
function fpEff(p) {
  const f = Number(p?.factory_price || 0)
  if (f > 0) return { v: f, from: 'factory' }
  const pp = Number(p?.purchase_price || 0)
  if (pp > 0) return { v: pp, from: 'purchase' }
  return { v: 0, from: 'none' }
}

function recomputeMissingFactory() {
  // 「待补进价」= 连进价都没有的启用商品（改前只看 factory_price ⇒ 真实租户 269 全中，
  // 会让用户重录一遍已经在「进价」里的数）。
  missingFactoryCount.value = allProducts.value
    .filter(p => p.is_active !== 0)
    .filter(p => fpEff(p).from === 'none').length
}

/* 🔴 v675：翻页 / 改每页条数 / 换筛选后必须把表格滚回顶部。
   过去分页条在滚动容器里、翻页时人本来就在底部，所以这毛病看不出来；
   现在分页条常驻卡片底部 —— 不重置的话翻页后停在上一页的位置（比如第 40 行处），
   看到的是新一页的中段，会以为「点了下一页没变」或「少了行」。 */
const listWrap = ref(null)
function scrollListTop() { const el = listWrap.value; if (el) el.scrollTop = 0 }
function onFilterChange() { page.value = 1; loadProducts(); scrollListTop() }
/* v713：切换「显示已停用」= 改查询参数并重查（本页服务端分页，做不到零请求）。
   复用 onFilterChange：它已经处理了「回到第 1 页 + 滚回顶部」——
   切开关后停留在第 3 页会看到一个和条数对不上的中段，像没生效。 */
function onToggleInactive(v) { includeInactive.value = !!v; onFilterChange() }
function onPageSizeChange() { page.value = 1; loadProducts(); scrollListTop() }
function goPage(p) { if (p < 1 || p > totalPages.value) return; page.value = p; loadProducts(); scrollListTop() }
function resetFilters() {
  keyword.value = ''; brandFilter.value = ''; categoryFilter.value = ''; includeInactive.value = false
  page.value = 1; loadProducts(); scrollListTop()
}

function money(n) {
  if (n == null || n === '') return '—'
  const v = Number(n)
  if (isNaN(v)) return '—'
  return '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function startEditBrand(p) { editingId.value = p.id; editBrand.value = p.brand || '' }
async function saveBrand(p) {
  if (editingId.value !== p.id) return  // 已保存过（如 Enter + blur 重复触发）
  editingId.value = null
  const raw = (editBrand.value || '').trim()
  if (raw === (p.brand || '')) return  // 无变化
  try {
    await api('/api/products/' + p.id, { method: 'PUT', body: { brand: raw } })
    p.brand = raw
    toast('品牌已更新（已自动归一）', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
}

/* ---- v157 进价：行内编辑（沿用品牌的行内改法）---- */
function startEditFp(p) {
  editingFpId.value = p.id
  editFp.value = Number(p.factory_price) > 0 ? String(p.factory_price) : ''
}

async function saveFp(p) {
  if (editingFpId.value !== p.id) return  // 已保存过（Enter + blur 重复触发）
  editingFpId.value = null
  // ⚠️ 必须 String() 包一层：输入框是 type="number"，Vue 的 v-model 会自动把值转成
  //    number（2.8 而不是 "2.8"），直接 .trim() 会抛 "trim is not a function" 把整页打崩
  //    （真机 E2E 抓到；纯逻辑测试抓不到）。品牌那列是 text 才没这问题。
  const raw = String(editFp.value ?? '').trim()
  const nv = Number(raw)
  // 进价必须为正数：0/空 = 「没打算补」，不作为有效输入提交（后端同样拒绝 <=0）
  if (!raw || isNaN(nv) || nv <= 0) { toast('进价请填大于 0 的数字', 'err'); return }
  if (nv === Number(p.factory_price || 0)) return  // 无变化
  try {
    const r = await productsApi.batchFactoryPrice([{ id: p.id, factory_price: nv }])
    if (!r.updated) { toast(r.skipped?.[0]?.reason || '未更新', 'warn'); return }
    p.factory_price = nv
    const hit = allProducts.value.find(x => x.id === p.id)
    if (hit) hit.factory_price = nv
    recomputeMissingFactory()
    toast('进价已更新', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
}

/* ---- v184b 到货周期：行内编辑 ----
   写的是 `products.arrival_lead_days`（该单品下单后第几天到货，整数，0 = 未设置）。
   ① 后端白名单：`db/queries/products.py::product_update.allowed` —— 不在那里放行，本页改完
      会**静默回旧值**（HTTP 200、零报错），属于「改了没反应」里最难查的一种。
   ② 校验 + 展示走 `utils/arrival.js` 同一份规则（上界 365 与后端 `_ATD_MAX` / 路由层同值）。
   ③ **留空 = 取消设置**（提交 0，本页显示「未设」、预报主表显示「—」）。这与**预报导入**的
      「留空 = 不改动」相反，是有意的：导入是成百行的批量动作（空格子多半只是「没意见」），
      这里是用户专门点开某一格的定向动作（留空只能是「清掉它」）。两边都各自显式提示。 */
function startEditCycle(p) {
  editingCycleId.value = p.id
  editCycle.value = Number(p.arrival_lead_days) > 0 ? String(p.arrival_lead_days) : ''
}
async function saveCycle(p) {
  if (editingCycleId.value !== p.id) return  // 已保存过（Enter + blur 重复触发）
  editingCycleId.value = null
  const r = parseArrivalDays(editCycle.value)
  if (!r.ok) { toast(`到货天数请填 0~${ARRIVAL_MAX} 之间的整数（留空或 0 = 取消设置）`, 'err'); return }
  if (r.value === (Number(p.arrival_lead_days) || 0)) return  // 无变化
  try {
    await api('/api/products/' + p.id, { method: 'PUT', body: { arrival_lead_days: r.value } })
    p.arrival_lead_days = r.value
    const hit = allProducts.value.find(x => x.id === p.id)
    if (hit) hit.arrival_lead_days = r.value   // 索引同步：切页前再调详情弹层也读到新值
    toast(r.value > 0
      ? `到货周期已设为 ${arrivalCycleText(r.value)}`
      : '已取消设置（该商品在预报主表显示「—」）', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
}

/* ---- v674 下单日：单条编辑（弹出规则选择） ----
   写的是 `products.order_days`（该单品**哪天该下单**），与左邻的「到货周期」是两个正交维度。

   🔴 三条纪律（改这里之前先读）：
   ① **唯一的写入口是 `POST /api/products/batch-order-days`**，不是 `PUT /api/products/{id}`。
      后者（`db/queries/products.py::product_update.allowed`）**刻意没有放行 order_days**：
      它要的是「结构校验过的紧凑串」，而 PUT 是通用字段通道，塞进去等于绕过校验。
      ⇒ 也因此**「编辑」弹窗里没有下单日输入框**：能填却存不上，比没有更坏（v277 的教训）。
   ② 展示与预览一律 `orderRuleText/orderRuleFull`（utils/orderDays.js），本页不写第二份格式化。
   ③ 不提供「清除」这个第 6 选项（与预报页批量弹窗同口径）：`每天` 与 `未设置` 在
      「今日下单」筛行上**等价**（都恒命中），多一个选项就多一种误操作。
      但**回显**仍要区分：原本是空串就显示「未设」，不假装它已经是「每天」。 */
const ordOpen = ref(false)
const ordTarget = ref(null)
const ordSaving = ref(false)
/* 写入口的门禁（= data/update，与行尾「编辑」同一个判据）。
   🔴 没权限时格子必须**看起来就不可点**（灰字 + 无 cursor），不能"点了没反应"。 */
const canEdit = computed(() => canDo('data', 'update'))
const ordMode = ref('')          // '' | 'd' | 'p:odd' | 'p:even' | 'w' | 'm'
const ordWeek = ref([])          // number[]（1=周一 … 7=周日）
const ordMonthText = ref('')
const ordOrig = ref('')          // 打开那一刻的原值（判「无变化」与「原来是组合规则」）
const ordMulti = ref(false)      // 原值是 `a|b` 这类组合规则 —— 单选表达不了，需明说

/* 文案与预报页批量弹窗逐字同一批（两处给同一件事两个叫法，用户会以为功能不同）。 */
const ORD_MODES = [
  { v: 'd', t: '每天' },
  { v: 'p:odd', t: '单号' },
  { v: 'p:even', t: '双号' },
  { v: 'w', t: '每周几' },
  { v: 'm', t: '每月几号' },
]
const WEEK_OPTS = [
  { v: 1, t: '周一' }, { v: 2, t: '周二' }, { v: 3, t: '周三' }, { v: 4, t: '周四' },
  { v: 5, t: '周五' }, { v: 6, t: '周六' }, { v: 7, t: '周日' },
]

/** 把库里的规则串反解回表单（打开弹窗时回显）。认不出/多段 → 从空白开始选。 */
function openOrd(p) {
  ordTarget.value = p
  ordOrig.value = String(p.order_days || '')
  const parts = parseOrderRule(ordOrig.value)
  ordMulti.value = parts.length > 1
  ordWeek.value = []
  ordMonthText.value = ''
  ordMode.value = ''
  if (parts.length === 1) {
    const c = parts[0]
    if (c.k === 'd') ordMode.value = 'd'
    else if (c.k === 'p') ordMode.value = c.v === 'odd' ? 'p:odd' : 'p:even'
    else if (c.k === 'w') { ordMode.value = 'w'; ordWeek.value = c.v.slice() }
    else if (c.k === 'm') { ordMode.value = 'm'; ordMonthText.value = c.v.join('、') }
  }
  ordOpen.value = true
}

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
const ordPreview = computed(() => (ordRule.value.ok ? orderRuleText(ordRule.value.rule) : '—'))
const ordNowText = computed(() => orderRuleFull(ordOrig.value))
/* 今天这一单在不在列 —— 直接复用判定函数，和预报页「今日下单」做到同口径（不另算一遍）。 */
const ordHitToday = computed(() => orderRuleHit(ordOrig.value, new Date()))
const ordSummary = computed(() => {
  const rr = ordRule.value
  if (rr.empty) return '先选一个下单日规则（每天 / 单号 / 双号 / 每周几 / 每月几号）'
  if (!rr.ok) return '每月几号请填 1~31（用 、或 , 分隔，如 3、7、11）'
  if (rr.rule === ordOrig.value) return '与当前设置一致，无需修改'
  return '将改为「' + orderRuleText(rr.rule) + '」'
})

async function applyOrd() {
  const p = ordTarget.value
  const rr = ordRule.value
  if (!p || !rr.ok || ordSaving.value) return
  if (rr.rule === ordOrig.value) { ordOpen.value = false; return }
  ordSaving.value = true
  try {
    await api('/api/products/batch-order-days', {
      method: 'POST',
      body: { product_ids: [Number(p.id)], rule: rr.rule },
    })
    p.order_days = rr.rule
    const hit = allProducts.value.find(x => x.id === p.id)
    if (hit) hit.order_days = rr.rule   // 索引同步：与 saveCycle 同做法
    toast('「' + p.name + '」下单日已设为「' + orderRuleText(rr.rule) + '」', 'ok')
    ordOpen.value = false
  } catch (e) { toast(e.message || '保存失败', 'err') } finally { ordSaving.value = false }
}

/* ---- v157 进价：批量补（存量商品）---- */
/* 🔴 v226b 修：过滤口径与 `recomputeMissingFactory()` / `fpEff()` **统一**。
   此前这里写的是 `!(Number(p.factory_price) > 0)` —— 只看 `factory_price` 一列，而
   工具栏徽标与导出清单走的是 `fpEff()`（有厂价用厂价、没有才取历史进价）⇒ **同一功能两条路径给出两个数**：
   面板标题说「还有 134 个商品连进价都没有」，而同一屏的工具栏徽标与导出清单都是 124，差的那 10 个
   正是「历史进价列里其实有值」的商品 —— 档案列表对它们显示「取进价 ¥x」，
   面板却要用户重录一遍（面板自己的提示语还写着"后两处已有值的商品不必在这里重录"，自相矛盾）。
   ⇒ 一处口径（`fpEff`）供三处共用：徽标 / 导出清单 / 本面板。
   ⚠️ 与「金额基准」的区别：`factoryPrice()`（预报页算钱）**不回退**历史进价（元/小单位，混量纲）；
   本函数服务的是「档案里有没有价格信息」，回退是对的。两件事不同，别互相"对齐"。 */
function _rebuildFpRows() {
  const miss = allProducts.value
    .filter(p => p.is_active !== 0)
    .filter(p => fpEff(p).from === 'none')
  fpRows.value = miss.map(p => ({ ...p, _ck: true, _fp: '' }))
}

function openBatchFp() {
  _rebuildFpRows()
  fpBrand.value = ''
  fpCategory.value = ''
  fpResult.value = null
  fpSaving.value = false
  fpOpen.value = true
  loadFpGate()
}

const _route = useRoute()
const _router = useRouter()
/* v766：`/archive/products?fp=1` 直达「批量补进价」面板。
   ------------------------------------------------------------
   由来：四张利润报表（企业经营利润 / 客户利润概览 / 客户利润分析 / 毛利分析）
   和预报导入面板都写着「请先在商品档案补齐进货价」—— 那是**跨页死文案**：
   用户被要求去补价，却没有可点的东西，还得自己从侧栏摸到本页、再找到工具栏那颗
   徽标按钮。更糟的是这四张报表在缺进价时毛利率恒为 100%，看起来像"生意极好"。

   🔴 入口判定必须与本页工具栏那颗按钮**同源**（`missingFactoryCount > 0`）：
      都为 0 时直接说「已全部录过」，不弹一个空面板让用户以为系统坏了。
   🔴 这是一次性指令，消费后立刻从 URL 摘掉 —— 否则关掉弹窗按 F5 又弹一次，
      用户会以为上次没保存成功（同 `Rebate.vue::_applyRouteNew` 的教训）。 */
async function _applyRouteFp() {
  if (String((_route.query || {}).fp || '') !== '1') return
  const q = { ...(_route.query || {}) }
  delete q.fp
  _router.replace({ path: _route.path, query: q }).catch(() => {})
  if (!missingFactoryCount.value) {
    toast('所有启用商品都已录过进价，无需补录', 'ok')
    return
  }
  openBatchFp()
}

/* ---- v158 进价闸门：读状态 / 开与关 ---- */
async function loadFpGate() {
  try {
    const g = await productsApi.factoryPriceGate()
    fpGate.value = !!g.enabled
    fpGateMissing.value = Number(g.missing_count || 0)
  } catch (e) { /* 读不到不影响面板正常使用，保持默认「未开启」 */ }
}

async function toggleFpGate() {
  const next = !fpGate.value
  fpGateBusy.value = true
  try {
    const g = await productsApi.setFactoryPriceGate(next)
    fpGate.value = !!g.enabled
    fpGateMissing.value = Number(g.missing_count || 0)
    toast(next
      ? `已开启进价必填：连进价都没有的商品在报单导入 / 小程序报单时会被拒收（当前还有 ${g.missing_count} 个没补）`
      : '已关闭进价必填：不再拦价格缺失的商品（有进价的按进价算，两者皆无才按标准售价估算）',
      next ? 'warn' : 'ok')
  } catch (e) { toast(e.message || '开关失败', 'err') }
  finally { fpGateBusy.value = false }
}

function fpSelectAll(v) { fpViewRows.value.forEach(r => { r._ck = v }) }

// 导出待补清单：**走后端生成**（后端那份带「商品编号」列作导回钥匙）。
// 为什么不在前端用 SheetJS 造：钥匙规则必须在唯一一处实现 —— 实测前端那版只有条码，
// 而本域存在「无条码商品」（演示租户 11 个待补商品全部无条码）与「共码商品」
// （两个下单主体共用同一商品条码），只认条码 → 前者永远补不回去、后者会把进价写到错的商品上。
async function exportFpList() {
  try {
    const blob = await importApi.factoryPriceTemplate({ brand: fpBrand.value, category: fpCategory.value })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `待补进价清单_${new Date().toISOString().slice(0, 10)}.xlsx`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast(`已导出 ${fpFiltered.value.length} 条，填好「进价」列后点「导入回填」`, 'ok')
  } catch (e) { toast(e.message || '导出失败', 'err') }
}

// 导回填价结果：走后端 /factory-price-apply（编号优先、条码兜底；逐条回报跳过原因）。
async function onFpFile(ev) {
  const f = ev.target.files && ev.target.files[0]
  ev.target.value = ''
  if (!f) return
  if (!/\.xlsx$/i.test(f.name)) { toast('请上传 .xlsx（用「导出待补清单」下载的文件填写，另存为 .xlsx）', 'err'); return }
  fpSaving.value = true
  try {
    const r = await importApi.factoryPriceApply(f)
    await refreshProductIndex()
    loadProducts()
    _rebuildFpRows()
    fpResult.value = {
      updated: r.updated || 0, skipped: r.skipped || [],
      unfilled: r.unfilled || 0, nokey: r.nokey || 0,
    }
    await loadFpGate()
    const bits = []
    if (r.unfilled) bits.push(`${r.unfilled} 行进价留空（不算错）`)
    if (r.nokey) bits.push(`${r.nokey} 行既没编号也没条码、认不出是哪个商品`)
    toast(`回填完成：更新 ${r.updated} 个`
      + `${r.skipped?.length ? '，跳过 ' + r.skipped.length + ' 个' : ''}`
      + `${bits.length ? '（' + bits.join('；') + '）' : ''}`,
      (r.skipped?.length || r.nokey) ? 'warn' : 'ok')
    if (!r.skipped?.length && !r.nokey) fpOpen.value = false
  } catch (e) { toast(e.message || '回填失败', 'err') }
  finally { fpSaving.value = false }
}

async function saveFpBatch() {
  const picked = fpViewRows.value.filter(r => r._ck && Number(r._fp) > 0)
  if (!picked.length) { toast('请至少勾选一行并填入进价', 'warn'); return }
  fpSaving.value = true
  try {
    const r = await productsApi.batchFactoryPrice(
      picked.map(x => ({ id: x.id, factory_price: Number(x._fp) })))
    await refreshProductIndex()
    loadProducts()
    _rebuildFpRows()
    fpResult.value = r
    toast(`已更新 ${r.updated} 个商品${r.skipped?.length ? '，跳过 ' + r.skipped.length + ' 个' : ''}`,
      r.skipped?.length ? 'warn' : 'ok')
    if (!r.skipped?.length) fpOpen.value = false
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { fpSaving.value = false }
}

/* ============================ v184c 商品编辑：打开 / 保存 / 关闭 ============================ */

/** 打开编辑弹窗：把该商品的值拷两份 —— `editForm`（可变）+ `editBaseline`（diff 基线，不动）。
 *
 *  ⚠️ 数值字段**为 0 时渲染成空框**（而不是「0」）：这样用户一眼能分清「没设」与「有值」，
 *  也与本弹窗的「留空 = 清空」语义一致（想清掉就把框清空）。placeholder 里写了 0/示例，
 *  所以空框不会被误读成「这个字段不存在」。
 *  ⚠️ 进价框显示的是**存储值**（`factory_price`）而不是列表列那个 `fpEff()` 解析值 —— 列表里
 *  「取进价 3.5」说的是「factory_price 没单独录，按口径用 purchase_price」，若在这里显示 3.5，
 *  用户会以为已录，保存时也会把 0 写成 3.5。 */
function openDetail(p) {
  formMode.value = 'edit'          // v689：与新增共用同一弹窗，切回编辑模式
  detailTarget.value = p
  const f = {}, b = {}
  for (const k of EDIT_FIELDS) {
    let v
    if (EDIT_NUM_FIELDS.has(k)) {
      const n = Number(p[k])
      v = (isFinite(n) && n > 0) ? String(n) : ''
    } else {
      v = p[k] == null ? '' : String(p[k])
    }
    f[k] = v
    b[k] = _norm(k, v)
  }
  editForm.value = f
  editBaseline.value = b
  saving.value = false
  confirmActive.value = false
  confirmDiscard.value = false
  errors.value = {}
  showChanges.value = false
  changesLoaded.value = false
  changesList.value = []
  tab.value = 'base'            // v234：每次打开回到第一个 Tab
  /* v241：打开后把焦点移进弹窗 —— 否则焦点仍在页面背景，
     ① Esc 键（绑在弹窗根元素上）收不到；② 键盘用户要 Tab 很久才走到表单。 */
  nextTick(() => editModal.value?.focus())
  loadUnitPrices(p.id)         // v234 P1：异步拉价格矩阵（铺空行后覆盖）
  if (!isAdd.value) { loadSubOptions(); loadSubData(p.id) }  // v855 W1：异步拉主数据子表（仅编辑态有 product_id）
  detailOpen.value = true
}

/** 关闭编辑弹窗。有未保存改动时**提示一次**再关 —— 不静默丢弃（用户会以为存上了），
 *  也不挡着不让人关（点遮罩/叉号本来就是「算了」的意思）。 */
/** 关闭编辑弹窗（force=true 表示用户已明确确认放弃）。
 *
 *  v241：此前**任何**关闭入口（点遮罩 / 点取消 / 点 X）都会直接丢弃未保存改动，
 *  只在事后 toast「已放弃 N 处」—— 提示是马后炮，改动已经没了。遮罩是全屏区域，
 *  误触概率最高。改为：有改动时第一次触发只进入**内联确认态**（不关闭），
 *  与「停用商品」同一套交互，不叠第二层弹窗。 */
function tryCloseEdit(force) {
  if (saving.value) return                    // 保存进行中不给关，避免半途状态
  if (hasUnsaved.value && !force) { confirmDiscard.value = true; return }
  if (hasUnsaved.value) toast(isAdd.value
    ? '已放弃这次新增'
    : `已放弃 ${dirtyCount.value} 处未保存的改动`, 'warn')
  detailOpen.value = false
  confirmActive.value = false
  confirmDiscard.value = false
  errors.value = {}
}

/** 保存：**只提交改动过的字段**（diff）。
 *
 *  三处在发出请求前必须拦住（拦住 = 不发请求，与后端「宁可不写、不写脏」同向）：
 *   ① **商品名称为空** —— `products.name` 是 NOT NULL，但**空串不是 NULL**，SQLite 会照收 ⇒
 *      库里会出现无名商品（而它会出现在报单/小程序里）。后端也已补同一道闸（双保险）。
 *   ② **到货周期非法** —— 走 `utils/arrival.js` 同一份规则（上界与后端 `_ATD_MAX` 同值）。
 *   ③ **数值为负 / 非数字** —— `type=number` 只在 DOM 层拦得住「字母」，拦不住负数与越界。 */
async function saveEdit() {
  const p = detailTarget.value
  if (!p) return
  const f = editForm.value, b = editBaseline.value
  const body = {}
  for (const k of EDIT_FIELDS) {
    const nv = _norm(k, f[k])
    if (nv === b[k]) continue                 // 没动过 → 不进 body（这就是 diff）
    body[k] = nv
  }
  if (!Object.keys(body).length) { toast('没有改动', 'warn'); return }

  /* v241：由「遇到第一个错误就 return + toast」改为**收集全部错误** ——
     ① 一次把所有问题都标红，用户不用改一次点一次保存；
     ② 错误挂到字段上（红框 + 框下文案）而不是只飘一条 toast；
     ③ 自动切到第一个出错字段所在的 Tab 并聚焦（跨 Tab 时 toast 完全找不到目标）。 */
  const errs = {}
  if ('name' in body && !String(body.name).trim()) errs.name = '商品名称不能为空'
  if ('barcode' in body && !isBarcodeOk(body.barcode)) errs.barcode = BARCODE_ERR
  for (const k of UNIT_BARCODE_FIELDS) {
    if (k in body && !isBarcodeOk(body[k])) errs[k] = barcodeErr(k)   // v805：三档条码同一份格式闸
  }
  if ('arrival_lead_days' in body) {
    const r = parseArrivalDays(body.arrival_lead_days)
    if (!r.ok) errs.arrival_lead_days = `请填 0~${ARRIVAL_MAX} 之间的整数（留空或 0 = 取消设置）`
    else body.arrival_lead_days = r.value
  }
  for (const k of EDIT_NUM_FIELDS) {
    if (k in body && (!isFinite(body[k]) || body[k] < 0)) errs[k] = '不能是负数或非数字'
  }
  if (Object.keys(errs).length) {
    errors.value = errs
    await focusField(Object.keys(errs)[0])
    toast('请先修正标红的字段', 'err')
    return
  }
  saving.value = true
  try {
    const res = await api('/api/products/' + p.id, { method: 'PUT', body })
    // 就地更新列表行 + 全量索引：切页回来、后续金额/补价计算都读到新值
    Object.assign(p, body)
    const hit = allProducts.value.find(x => x.id === p.id)
    if (hit) Object.assign(hit, body)
    if ('brand' in body) loadBrandOptions()   // 品牌可能是新值 → 刷新下拉候选
    // v804：合法共码（多规格 / 赠品占位码）后端放行但回执带提示 ⇒ 一定要让文员看见
    const savedMsg = `已保存 ${Object.keys(body).length} 处改动`
    toast(res?.barcode_warning ? `${savedMsg}；${res.barcode_warning}` : savedMsg,
      res?.barcode_warning ? 'warn' : 'ok')
    detailOpen.value = false
    if (changesLoaded.value) loadChanges(p.id)   // 记录已展开 → 顺手刷新，让刚改的立即可见
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { saving.value = false }
}

/** 停用 / 启用（`v` = 1 启用 / 0 停用）。
 *
 *  ⚠️ 走同一个 `PUT /api/products/{id}`（`is_active` 本就在 `product_update` 白名单里）。
 *  ⚠️ 停用是**有业务后果**的动作：该商品会从报单导入与小程序报单的可选列表里消失
 *     （既有单据不受影响）⇒ 故用内联二次确认，不做一键直通。 */
async function applyActive(v) {
  const p = detailTarget.value
  if (!p) return
  savingActive.value = true
  try {
    await api('/api/products/' + p.id, { method: 'PUT', body: { is_active: v } })
    p.is_active = v
    const hit = allProducts.value.find(x => x.id === p.id)
    if (hit) hit.is_active = v
    toast(v === 0
      ? '已停用 —— 该商品不再出现在报单与小程序的可选列表'
      : '已启用 —— 该商品重新可选', 'ok')
    confirmActive.value = false
    recomputeMissingFactory()                 // 停用会改变「缺进价」计数口径（该计数只算启用商品）
    if (changesLoaded.value) loadChanges(p.id)
  } catch (e) { toast(e.message || '操作失败', 'err') }
  finally { savingActive.value = false }
}

/** 展开/收起修改记录：**首次展开才请求**；展开后把记录区滚进视野。
 *
 *  ⚠️ 最后那步 `scrollIntoView` 不是装饰 —— 弹窗内容比视口长（14 字段 + 状态 + 记录），
 *  记录区在底部，用户点「展开」时它往往在视口外 ⇒「点了展开却什么都没出现」，
 *  看起来就像**没有记录**（v184c 首轮真机截图正是如此）。这个动作让「打开」的结果立刻可见。 */
async function toggleChanges() {
  showChanges.value = !showChanges.value
  if (!showChanges.value) return
  if (!changesLoaded.value) await loadChanges(detailTarget.value?.id)
  await nextTick()      // 记录区可能刚由 v-if 挂载出来，要等这一拍才拿得到元素
  if (logBox.value && logBox.value.scrollIntoView) {
    logBox.value.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
}

/** 拉商品修改记录（字段级留痕）。
 *  ⚠️ 后端 `GET /api/products/{pid}/changes` 直接返回 **数组**（与本仓销售订单那个返回
 *  `{changes:[...]}` 的端点**形态不同**）—— 这里两种都兼容，免得换个端点就静默空白。 */
async function loadChanges(pid) {
  if (!pid) return
  changesLoading.value = true
  try {
    const d = await productsApi.changes(pid)
    changesList.value = Array.isArray(d) ? d : (d && d.changes) || []
    changesLoaded.value = true
  } catch (e) { toast(e.message || '修改记录加载失败', 'err') }
  finally { changesLoading.value = false }
}


/* ---- 新增商品（v689：与编辑共用同一弹窗模板）---- */

/** 新增时的空表单 —— 字段清单与编辑**完全一致**（同一个 `editForm` 结构），
 *  再按 `products` 表的列默认值预填。预填值来自生产 schema 实查（不是猜）：
 *  `can_sale/can_return/can_purchase=1`、`mobile_order_units=7`、`min_order_qty=1`、`unit='件'`。
 *  ⚠️ `product_code` 不在 `EDIT_FIELDS` 里（上游同步、编辑只读），
 *     但新增必须能填 ⇒ 单独挂在这份表单对象上，提交时单独带。
 *     v804 起 `barcode` 已在 `EDIT_FIELDS` 里，循环自然会给它铺空值。 */
function emptyAddForm() {
  const f = {}
  for (const k of EDIT_FIELDS) f[k] = ''
  f.can_sale = 1
  f.can_return = 1
  f.can_purchase = 1
  f.mobile_order_units = 7
  f.min_order_qty = 1
  f.unit = '件'
  f.product_code = ''
  return f
}

function openAdd() {
  formMode.value = 'add'
  detailTarget.value = null
  const f = emptyAddForm(), b = {}
  for (const k of EDIT_FIELDS) b[k] = _norm(k, f[k])
  editForm.value = f
  editBaseline.value = b
  saving.value = false
  confirmActive.value = false
  confirmDiscard.value = false
  errors.value = {}
  showChanges.value = false
  changesLoaded.value = false
  changesList.value = []
  tab.value = 'base'
  rebuildPriceRows()                 // 价格矩阵先铺「小单位」一行，填了中/大单位会自动增行
  nextTick(() => editModal.value?.focus())
  detailOpen.value = true
}

/** 按当前三档单位名重建价格矩阵行（同 level 已填的数值保留）。
 *  新增模式下单位名是边填边变的，行名要跟着变，否则矩阵里永远是「件」。 */
function rebuildPriceRows() {
  const f = editForm.value || {}
  const prev = new Map((priceRows.value || []).map(r => [r.level, r]))
  const specs = [{ level: 0, name: String(f.unit || '').trim() || '小单位' }]
  if (String(f.medium_unit || '').trim()) specs.push({ level: 1, name: String(f.medium_unit).trim() })
  if (String(f.large_unit || '').trim()) specs.push({ level: 2, name: String(f.large_unit).trim() })
  priceRows.value = specs.map(s => {
    const p = prev.get(s.level)
    return p
      ? { ...p, name: s.name }
      : { level: s.level, name: s.name, wholesale_price: 0, retail_price: 0, min_price: 0, purchase_price: 0, allow_reprice: true, allow_view_cost: true }
  })
}

/* 新增模式下单位名变化 ⇒ 矩阵行跟着变（编辑模式由 `loadUnitPrices` 拉库，不在这里动）。 */
watch(() => [editForm.value.unit, editForm.value.medium_unit, editForm.value.large_unit], () => {
  if (isAdd.value && detailOpen.value) rebuildPriceRows()
})

/** 新增校验：**全量**判（编辑那边只判 diff 过的字段 —— 存量脏值不该挡住无关保存）。 */
function validateAdd() {
  const f = editForm.value
  const errs = {}
  if (!String(f.name || '').trim()) errs.name = '商品名称不能为空'
  if (!isBarcodeOk(f.barcode)) errs.barcode = BARCODE_ERR   // v804：新增也要过同一份格式闸
  for (const k of UNIT_BARCODE_FIELDS) {
    if (!isBarcodeOk(f[k])) errs[k] = barcodeErr(k)         // v805：中 / 大单位条码一并校验
  }
  const r = parseArrivalDays(f.arrival_lead_days)
  if (!r.ok) errs.arrival_lead_days = `请填 0~${ARRIVAL_MAX} 之间的整数（留空或 0 = 不设置）`
  for (const k of EDIT_NUM_FIELDS) {
    const raw = String(f[k] ?? '').trim()
    if (raw === '') continue
    const n = Number(raw)
    if (!isFinite(n) || n < 0) errs[k] = '不能是负数或非数字'
  }
  return errs
}

/** 新增保存：`POST /api/products` —— 走 `product_create`，**28 个字段全支持**。
 *
 *  🔴 为什么不再走 `bulk-upsert`（v689 换掉）：那个端点是「条码→名称 upsert」的批量语义，
 *     只认 17 个列，且**同名即更新别人那行**。三个后果都在生产踩过：
 *       ① 进价被清零（v226）、② 到货周期被清零（v184b）、③ 报单单位被清空（v233）——
 *       根因全是「空值也跟着覆盖」。而 `products.name` 本来就**没有唯一索引**
 *       （生产已有 130 组同名商品），所以「同名=同一条」这个前提根本不成立。
 *     ⇒ 新增就老老实实新建一条；要改已有商品走「编辑」（那里是 diff 提交，只写改过的字段）。 */
async function saveAdd() {
  const errs = validateAdd()
  if (Object.keys(errs).length) {
    errors.value = errs
    await focusField(Object.keys(errs)[0])
    toast('请先修正标红的字段', 'err')
    return
  }
  const f = editForm.value
  saving.value = true
  try {
    const body = {}
    for (const k of EDIT_FIELDS) body[k] = _norm(k, f[k])
    body.unit = body.unit || '件'
    body.barcode = String(f.barcode || '').trim()
    body.product_code = String(f.product_code || '').trim()
    const r = await api('/api/products', { method: 'POST', body })
    const pid = Number(r?.id) || 0
    // 价格矩阵：整表替换端点要 pid，故只能建完再写；失败不回滚商品（商品已建档是既成事实），
    // 但要**说清楚哪一半没成**，不能让用户以为全存上了。
    const priced = (priceRows.value || []).some(r0 =>
      Number(r0.wholesale_price) || Number(r0.retail_price) || Number(r0.min_price) || Number(r0.purchase_price))
    if (pid && priced) {
      try {
        await api('/api/products/' + pid + '/unit-prices', {
          method: 'PUT',
          body: {
            items: priceRows.value.map(r0 => ({
              unit_level: r0.level, unit_name: r0.name,
              wholesale_price: Number(r0.wholesale_price) || 0, retail_price: Number(r0.retail_price) || 0,
              min_price: Number(r0.min_price) || 0, purchase_price: Number(r0.purchase_price) || 0,
              allow_reprice: r0.allow_reprice ? 1 : 0, allow_view_cost: r0.allow_view_cost ? 1 : 0,
            })),
          },
        })
      } catch (e2) {
        toast('商品已建档，但价格矩阵没存上：' + (e2.message || '未知错误'), 'warn')
      }
    }
    toast(`已新增商品「${body.name}」`, 'ok')
    detailOpen.value = false
    formMode.value = 'edit'
    loadProducts()
    refreshProductIndex()
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { saving.value = false }
}

/** 底部「保存」的唯一入口：按模式分流（模板只绑这一个，免得两套按钮又漂移）。 */
async function saveForm() {
  return isAdd.value ? await saveAdd() : await saveEdit()
}

/* ---- 导入商品 ---- */
function openImport() {
  impFile.value = null; impFileName.value = ''; impResult.value = null; impSaving.value = false
  impStep.value = 'pick'; impSuggestions.value = []; impFieldOptions.value = []; impMapping.value = {}
  impMemory.value = null; impInc.value = true   // v303：每次重开弹窗回到默认（跳过已存在的记录）
  impOpen.value = true
}
function onImpFile(ev) {
  const f = ev.target.files[0] || null
  if (f && !/\.(xlsx|xls|csv)$/i.test(f.name)) { toast('仅支持 Excel/CSV 文件', 'err'); ev.target.value = ''; return }
  impFile.value = f; impFileName.value = f?.name || ''; impResult.value = null
  impMemory.value = null   // v303：换文件 ⇒ 上一次的映射记忆提示不再适用（新指纹可能又命中，但那要等 preview 回）
  impStep.value = 'pick'   // 换文件 → 映射作废，回到第一步重识别
}
async function downloadTpl() {
  try {
    const blob = await importApi.templateFile('products')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = '商品导入模板.xlsx'
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (e) { toast(e.message || '模板下载失败', 'err') }
}
/* 第一步：只识别、不落库。把每一列识别成什么、依据是什么、命中列里有哪几个值，
   一并摆到界面上（样例值是判断「品牌还是编码」的唯一依据）。 */
async function previewImport() {
  if (!impFile.value) return
  impSaving.value = true
  try {
    const prev = await importApi.preview(impFile.value, 'products')
    impSuggestions.value = prev.suggestions || []
    impFieldOptions.value = prev.field_options || []
    impMemory.value = prev.remembered || null
    if (!impSuggestions.value.length) { toast('没读到任何列，请检查文件是否为 Excel/CSV', 'err'); return }
    const m = {}
    for (const s of impSuggestions.value) if (s.suggested_field) m[s.index] = s.suggested_field
    impMapping.value = m
    impStep.value = 'map'
  } catch (e) { toast(e.message || '文件解析失败', 'err') }
  finally { impSaving.value = false }
}
/* 第二步：按用户**确认过/改过**的映射执行。mapping 由界面持有 —— 后端本来就照用它，
   所以"改判"是真生效的，不是只改个显示。 */
async function doImport() {
  if (!impFile.value) return
  impSaving.value = true
  try {
    const r = await importApi.execute(impFile.value, 'products', impMapping.value,
                                      impInc.value ? { mode: 'incremental' } : {})
    impResult.value = r
    impStep.value = 'pick'
    toast(`导入完成：成功 ${r.results?.success || 0} 条`, r.results?.errors?.length ? 'warn' : 'ok')
    loadProducts()
  } catch (e) { toast(e.message || '导入失败', 'err') }
  finally { impSaving.value = false }
}

/* ---- 导出商品（当前筛选） ---- */
async function exportXlsx() {
  try {
    const q = []
    if (keyword.value) q.push('keyword=' + encodeURIComponent(keyword.value))
    if (brandFilter.value) q.push('brand=' + encodeURIComponent(brandFilter.value))
    if (categoryFilter.value) q.push('category=' + encodeURIComponent(categoryFilter.value))
    if (includeInactive.value) q.push('include_inactive=1')
    q.push('limit=5000'); q.push('offset=0')
    const d = await api('/api/products?' + q.join('&'))
    const items = d.items || []
    const rows = items.map(p => ({
      '商品名称': p.name, '条码': p.barcode || '', '规格': p.spec || '', '单位': p.unit || '',
      // v184b：到货周期。导出给**人看**，故用与页面同一种写法（`+3天`）。
      //   ⚠️ 未设置导出**空串**而不是页面那个「—」：破折号在表格里是噪音，且回导时会被当成一个值。
      //   ⚠️ 本导出**不是**回写通道：商品导入对已存在的条码是「冲突跳过」而非更新（见 import_router），
      //      要改存量商品的到货周期请在**本页点该格**改。
      '到货周期': Number(p.arrival_lead_days) > 0 ? arrivalCycleText(p.arrival_lead_days) : '',
      // v674：下单日。用**完整文案**（「每月 3、7、11 号」），不用列里那个短写
      //   （`orderRuleText` 超过 4 个会把中间省略成「…」，导出件给别人看就丢了信息）。
      //   未设置导出空串，同「到货周期」——「未设置（按每天算）」这句话在表格里是噪音。
      '下单日': String(p.order_days || '').trim() ? orderRuleFull(p.order_days) : '',
      '品牌': p.brand || '', '分类': p.category || '',
      '标准售价': p.sale_price || 0,
      // v226：原有两个中文键都叫「进价」（分别取 purchase_price / factory_price），
      //   JS 对象里**后者覆盖前者** ⇒ 导出的一直是 factory_price。现只留一个键，行为不变。
      '进价': p.factory_price || 0, '分销价': p.dist_price || 0,
      '安全库存': p.safety_stock != null ? p.safety_stock : '', '保质期(天)': p.expiry_days != null ? p.expiry_days : '',
      '状态': p.is_active === 0 ? '停用' : '启用',
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '商品档案')
    XLSX.writeFile(wb, `商品档案_${new Date().toISOString().slice(0, 10)}.xlsx`)
    toast(`已导出 ${rows.length} 条`, 'ok')
  } catch (e) { toast(e.message || '导出失败', 'err') }
}

onMounted(async () => {
  loadProducts()
  loadBrandOptions()
  await refreshProductIndex()
  _applyRouteFp()
})
</script>

<style scoped>
.pa-actions{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;justify-content:flex-end}
.pa-stat{font-size:var(--fs-base);color:var(--t2);flex-shrink:0}
.pa-stat b{color:var(--p-ink);font-size:var(--fs-lg)}

/* v157 「补进价」入口：仅当有商品未录进价时出现，补完自动消失（不是常驻按钮） */
.pa-fp-btn{color:var(--war);border-color:rgba(var(--war-rgb),.35);gap:5px}
.pa-fp-btn:hover{background:rgba(var(--war-rgb),.1);color:var(--war)}
.pa-fp-n{display:inline-block;min-width:18px;padding:0 5px;border-radius:var(--radius-pill);background:rgba(var(--war-rgb),.16);font-size:var(--fs-sm);font-weight:600;line-height:var(--lh-title);text-align:center}

/* v157 进价列（行内可编） */
.pa-fp-cell{white-space:nowrap}
.pa-fp-val{cursor:pointer;border-bottom:1px dashed transparent}
.pa-fp-val:hover{border-bottom-color:var(--p);color:var(--p-ink)}
.pa-fp-from{cursor:pointer;color:var(--txt-3);font-size:var(--fs-sm);border-bottom:1px dashed transparent}
.pa-fp-from:hover{border-bottom-color:var(--p);color:var(--p-ink)}
.pa-fp-miss{display:inline-block;padding:1px var(--sp-2);border-radius:var(--radius-sm);background:rgba(var(--war-rgb),.14);color:var(--war);font-size:var(--fs-sm);cursor:pointer}
.pa-fp-miss:hover{background:rgba(var(--war-rgb),.24)}
.pa-fp-input{width:92px;height:32px;text-align:right;padding:0 var(--sp-2)}
/* v241：11px + --t3 的实测对比度只有 **2.5:1**（WCAG AA 正文要求 4.5:1，11px 不属
   「大字」无豁免）⇒ 说明性文字对弱视用户基本不可读。字号提到 --fs-sm(12px)、
   颜色换 --t2(#6e6e73 ≈ 5.0:1 达标)。--t3 今后只用于**装饰性/非说明性**文字。 */
.pa-hint{font-size:var(--fs-sm);color:var(--t2);font-weight:400;margin-left:var(--sp-1)}
/* v804：条码纠错的行内提示（清空 / 合法共码）。只换文字色不换底色，
   与字段级红框错误区分开；--warn 在深色段会自动反向，不写死色值。 */
.pa-bc-note{display:block;font-size:var(--fs-sm);color:var(--warn);line-height:var(--lh-normal);margin-top:var(--sp-1)}
/* v683：默认开单单位配错时的提示条。用告警色而不是错误红框 —— 它是"保存前先提醒"，
   还没发生提交失败；红框会让人以为已经存坏了。 */
.pa-warn{margin:var(--sp-h6) 0 0;padding:var(--sp-h6) var(--sp-h10);border-radius:var(--radius-sm);
  background:var(--warn-bg);color:var(--warn);
  font-size:var(--fs-sm);line-height:var(--lh-normal)}

/* v184b 到货周期列：行内可编，沿用进价列的视觉语言（虚线下划 + hover 变品牌色），
   但**不用**警示色 —— 见下面 .pa-cyc-none 的注释。 */
.pa-cyc-cell{white-space:nowrap;text-align:center}
.pa-cyc-val{cursor:pointer;border-bottom:1px dashed transparent;font-variant-numeric:tabular-nums}
.pa-cyc-val:hover{border-bottom-color:var(--p);color:var(--p-ink)}
/* 「未设」用**灰**（--t3）而不是进价列那种琥珀（--war）：
   缺进价是**问题**（闸门开启后该商品在报单导入/小程序报单时会被拒收），缺到货周期只是「未设置」。
   本租户 285 个在售商品里 274 个为空 —— 用警示色会变成满屏噪音，反而盖掉真正要看的缺价提示。 */
.pa-cyc-none{cursor:pointer;color:var(--t3);font-size:var(--fs-sm);border-bottom:1px dashed transparent}
.pa-cyc-none:hover{border-bottom-color:var(--p);color:var(--p-ink)}
/* v233：报单单位列 —— 「已指定」「跟随」两态。**不用破折号**：留空是一等状态（跟随档案单位），
   破折号说不清「这是有意的跟随」还是「这格没数据」（同 .pa-cyc-none 的三态道理）。 */
.pa-ou-val{font-variant-numeric:tabular-nums}
.pa-ou-follow{color:var(--t3);font-size:var(--fs-sm)}
.pa-cyc-input{width:74px;height:32px;text-align:center;padding:0 var(--sp-h6)}

/* ---- v674 下单日列 + 编辑弹层 ----
   视觉语言与左邻「到货周期」逐条同构（虚线下划 + hover 变品牌色、未设用灰不警示），
   差别只在「点了之后」：到货周期是行内数字框，下单日是一个规则 ⇒ 弹层选。
   🔴 「未设置」用灰不用警示色（同 .pa-cyc-none 的道理）：本租户 300 多个商品
   绝大多数是空的，一屏警示色反而盖掉真正的缺价提示。 */
/* 🔴 v674 实测（对照实验，同一搜索态）：
     含「下单日」列 → 名称列 75px、商品名折 6 行、行高 208px
     关掉「下单日」列 → 名称列 158px、行高 83px
   即：`table-layout:auto` 下新增一列会**先吃名称列的宽度**（它是最能压缩的列），
   而这个页面上最该看清的恰恰就是商品名。故给名称列一个保底宽度：
   空间不够时让整表横向滚动（`.freeze-list` 本来就 `overflow:auto`），不要靠压扁名称换空间。 */
.pa-panel .tbl .pa-name{min-width:180px}

/* 🔴 列宽写死 112：本列文案长短差很大（「未设」2 字 ≈ 24px vs「每月3·7·11·15…」实测 90px），
   `table-layout:auto` 下会让列宽随当前页的内容从 67 跳到 150 —— 翻页时整张表左右抖。
   固定宽度后，长文案由 span 的 max-width + ellipsis 兜（完整值在 title 与弹层里）。 */
.pa-od-cell,.col-od-th{white-space:nowrap;text-align:center;width:112px;min-width:112px}
.pa-od-val,.pa-od-none{display:inline-block;max-width:96px;overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap;vertical-align:bottom;font-size:var(--fs-sm);border-bottom:1px dashed transparent}
.pa-od-val{cursor:pointer;color:var(--t1);font-variant-numeric:tabular-nums}
.pa-od-none{cursor:pointer;color:var(--t3)}
.pa-od-val:hover,.pa-od-none:hover{border-bottom-color:var(--p);color:var(--p-ink)}
/* 无 data/update 权限：**不能点就别看起来能点**（不换手型、不 hover 变色） */
.pa-od-val.ro,.pa-od-none.ro{cursor:default}
.pa-od-val.ro:hover,.pa-od-none.ro:hover{border-bottom-color:transparent;color:inherit}
.pa-od-val.ro:hover{color:var(--t1)}
.pa-modal.pa-ord{width:min(560px,94vw)}
/* 层级：本页既有弹窗用的是老档 --z-overlay/--z-modal（980/990），低于页面级浮层档，
   会被顶栏/侧栏压住。新弹层一律取 v367 的页面模态档（1125/1130），不沿用老值。 */
.pa-overlay.pa-ord-ov{z-index:var(--z-page-modal-overlay)}
.pa-modal.pa-ord{z-index:var(--z-page-modal)}
.pa-ord-nm{color:var(--t2);font-weight:400}
.pa-od-now{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;margin:var(--sp-3) 0 var(--sp-h2);
  padding:var(--sp-h10) var(--sp-3);background:var(--bg2);border-radius:var(--radius-md)}
.pa-od-k{font-size:var(--fs-sm);color:var(--t2)}
.pa-od-v{font-size:var(--fs-base);color:var(--t1);font-weight:600}
.pa-od-hit{margin-left:auto;font-size:var(--fs-sm);color:var(--ok);white-space:nowrap}
.pa-od-hit.off{color:var(--t3)}
.pa-od-warn{margin:var(--sp-2) 0 0;font-size:var(--fs-sm);color:var(--war)}
.pa-ord-modes{display:flex;flex-wrap:wrap;gap:var(--sp-2);margin-top:var(--sp-4)}
.ord-mode,.ord-wd{display:inline-flex;align-items:center;gap:var(--sp-h6);font-size:var(--fs-base);color:var(--t1);
  padding:var(--sp-h6) var(--sp-h10);border:1px solid var(--border-subtle);border-radius:var(--radius-md);cursor:pointer}
.ord-mode:hover,.ord-wd:hover{background:var(--bg2)}
.ord-mode input,.ord-wd input{width:14px;height:14px;accent-color:var(--p);cursor:pointer}
.pa-ord-sub{display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center;margin-top:var(--sp-h10)}
.pa-ord-month{max-width:360px}
.pa-ord-month.bad{border-color:var(--danger)}
.pa-ord-preview{margin:var(--sp-4) 0 var(--sp-1);font-size:var(--fs-base);color:var(--t1)}
.pa-ord-preview b{color:var(--p-ink)}
.pa-ord-hint{font-size:var(--fs-sm);color:var(--t2)}
/* `.pa-ft-note` 全局是警告橙（既有用法是「N 个字段已改，未保存」= 真提醒）。
   本弹窗里「与当前设置一致，无需修改」是**正常态**，用橙会让人以为哪里错了 ⇒ 压成灰。 */
.pa-ord .pa-ft-note.calm{color:var(--t2);font-weight:400}

.pa-panel{padding:var(--sp-5);margin-bottom:var(--sp-4)}
.pa-filters{display:flex;gap:var(--sp-h10);flex-wrap:nowrap;align-items:center;overflow-x:auto;padding-bottom:var(--sp-h2)}
.pa-search{position:relative;display:flex;align-items:center;flex:0 1 260px;min-width:170px;max-width:300px}
.pa-search-ico{position:absolute;left:10px;width:15px;height:15px;color:var(--t3);pointer-events:none}
.pa-kw{width:100%;padding-left:var(--sp-7)}
.pa-filters select{flex:0 0 140px;width:140px}
.pa-filters .btn{flex:0 0 auto}

.tbl tbody tr.stopped td{color:var(--t3);background:var(--bg2)}
.pa-name{font-weight:600;color:var(--t1)}
.pa-mono{font-size:var(--fs-sm);color:var(--t3);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.pa-brand{display:inline-block;min-width:48px;padding:var(--sp-h2) var(--sp-2);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t1);cursor:pointer;transition:var(--dur-base)}
.pa-brand:hover{background:rgba(var(--p-rgb,111,173,168),.14);color:var(--p-ink)}
.pa-brand-input{height:32px;min-width:120px}
/* v717：前景色改用状态胶囊令牌 —— 原 --suc(#34c759) 对本浅绿底仅 2.01:1，
   商品档案单页 46 个「启用」是浅字印浅纸，老板核对时读不出来。底色不动。 */
.pa-ops{white-space:nowrap}
.pa-ops .btn{margin-left:var(--sp-h6)}

/* 🔴 v675：分页条移到滚动容器外面后，滚动区高度要**减掉它**（按钮 32 + 上下间距 ≈ 46，取 52 稳妥），
   否则卡片总高会顶出一屏、页面多出一条整页滚动条（两条滚动条 = 用户分不清该滚哪个）。 */
/* v722：**填充版**页面 —— 页面本身不出滚动条，唯一滚动区是表格
   （老板口径 2026-11-02：「能做成一个滚动区就不要做成两个滚动区」）。
   🔴 为什么不用「表头吸附页面」那套：本表**横溢**（1440 实测 可见 1082 / 内容 1391），
      必须有内滚容器承担横滚；若页面同时纵向滚 ⇒ 嵌套两层（v721 实测
      页面 817/828 + 表格 591/2709，两层滚动条互相吃滚动事件）。
   🔴 为什么不再用 `max-height:calc(100vh - 292px)` 凑：那个 292 是按页头一行高估的，
      页头副标题一换行 / 窄屏就漏 11px（实测页面 817/828）⇒ 页面又出滚动条，
      「两个滚动区」原样回来。改成结构性撑满，不依赖任何页头高度：
      `.page` 高度确定（由 `.view-wrap` 的 `flex:1` 给出）⇒ 面板 flex:1
      ⇒ 表格区 flex:1 恰好是剩余高度。
   ⚠️ `min-height:200px` 是兜底：极端矮屏若页头就吃掉一屏，宁可整页滚一点，
      也不要把表格压成 0（一行都看不见）。 */
.page { display: flex; flex-direction: column; height: 100%; min-height: 0 }
.card.pa-panel { display: flex; flex-direction: column; flex: 1 1 0; min-height: 200px; margin-bottom: 0 }
.pa-panel > .pa-filters,
.pa-panel > .pa-pager,
.pa-panel > .state-empty { flex: 0 0 auto }
.pa-panel .table-wrap.freeze-list { max-height: none; flex: 1 1 0; min-height: 0; overflow: auto }
.pa-pager{display:flex;align-items:center;gap:var(--sp-3);margin-top:var(--sp-h10);flex-wrap:wrap}
.pa-pageinfo{font-size:var(--fs-sm);color:var(--t2)}
.pa-size{height:30px;width:auto}

/* 弹窗 */
.pa-overlay{position:fixed;inset:0;background:rgba(0,0,0,.3);z-index:var(--z-overlay)}
/* v241：圆角/阴影/z-index 全部改走令牌。此前是字面量 16px 与 0 16px 48px rgba(0,0,0,.18)，
   后者比规范 --shadow-lg(0 12px 40px .10) 明显更重 —— 与站内 ReportMapping /
   TargetFormModal 的观感对不上（那两处早已用令牌）。 */
.pa-modal{position:fixed;left:50%;top:45%;transform:translate(-50%,-50%);width:min(520px,92vw);background:var(--bg);border-radius:var(--radius-lg);z-index:var(--z-modal);box-shadow:var(--shadow-lg)}
.pa-modal-hd{display:flex;align-items:center;justify-content:space-between;padding:var(--sp-4) var(--sp-5);border-bottom:1px solid var(--border-subtle)}
.pa-modal-hd b{font-size:var(--fs-lg);color:var(--t1)}
.pa-x{border:none;background:none;font-size:var(--fs-md);color:var(--t3);cursor:pointer}
.pa-modal-body{padding:var(--sp-5) var(--sp-5)}
.pa-modal-ft{display:flex;justify-content:flex-end;gap:var(--sp-h10);padding:var(--sp-4) var(--sp-5);border-top:1px solid var(--border-subtle)}
.pa-tip{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);margin:0 0 var(--sp-4);background:var(--bg2);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm)}

/* 详情网格 */
/* ---- v184c 商品编辑弹窗（原 .pa-detail-* 只读样式随弹窗改造一并删除，避免死 CSS）----
   宽度 720 而非默认 520：14 个字段 + 状态 + 修改记录，520 下两列会挤到每行只剩半句。
   body 可滚动 + max-height：本项目弹窗没有内置滚动，字段一多底部按钮会被推出视口（点不到保存）。 */
.pa-modal.pa-edit{width:min(720px,94vw);max-height:88vh;display:flex;flex-direction:column}
.pa-modal.pa-edit .pa-modal-body{overflow-y:auto}
/* 分组小标题：把 14 个字段切成「身份 / 品牌 / 价格 / 库存效期 / 描述 / 状态 / 记录」。
   没有分隔时就是一长条输入框，找「进价」和找「保质期」都得靠扫。 */
.pa-sec{font-size:var(--fs-sm);font-weight:600;color:var(--t2);margin:var(--sp-4) 0 var(--sp-2);padding-bottom:5px;
  border-bottom:1px solid var(--border-subtle);display:flex;align-items:center;gap:var(--sp-h6)}
.pa-modal-body>.pa-sec:first-of-type{margin-top:var(--sp-h2)}
.pa-sec-click{cursor:pointer;user-select:none}
.pa-sec-click:hover{color:var(--p-ink)}
.pa-caret{margin-left:auto;font-size:var(--fs-sm);color:var(--p-ink);font-weight:400}
.pa-f-full{grid-column:1 / -1}
.pa-ta{height:auto;min-height:66px;padding:var(--sp-2) var(--sp-h10);line-height:var(--lh-normal);resize:vertical;font-family:inherit}
/* 状态行：徽标 + 说明 + 按钮排一行；说明占满剩余宽度，长句不撑破弹窗。 */
.pa-active{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.pa-active .pa-hint{margin-left:0;flex:1 1 220px;min-width:0}
/* v241：.btn-danger 已**上提到全局层**（variables.css 三档按钮之一）——
   它此前只存在于本页 scoped，其他页需要「停用/删除」这类危险动作时只能再抄一份，
   违反「第二份拷贝＝静默漂移」。这里删除本地定义，改由全局提供。 */
/* 底部左侧未保存提示：margin-right:auto 把它顶到左边，按钮组留在原位（不跳位）。 */
.pa-ft-note{margin-right:auto;font-size:var(--fs-sm);color:var(--war)}
/* 修改记录：时间 / 人 / 字段 / 改前→改后，前三列不换行、末列自适应。 */
/* v241：10px 在规范圆角档位（8/12/16/22）里**不存在** ⇒ 改 --radius-md(12px)。 */
.pa-log{border:1px solid var(--border-subtle);border-radius:var(--radius-md);max-height:210px;overflow-y:auto}
.pa-log-empty{padding:var(--sp-4);text-align:center;font-size:var(--fs-sm);color:var(--t3)}
.pa-log-row{display:flex;align-items:baseline;gap:var(--sp-h10);padding:7px var(--sp-3);font-size:var(--fs-sm);
  border-bottom:1px solid var(--border-subtle)}
.pa-log-row:last-child{border-bottom:0}
.pa-log-t{color:var(--t3);font-variant-numeric:tabular-nums;white-space:nowrap}
.pa-log-w{color:var(--t2);white-space:nowrap;max-width:96px;overflow:hidden;text-overflow:ellipsis}
.pa-log-f{color:var(--t2);white-space:nowrap;min-width:76px}
.pa-log-v{color:var(--t1);word-break:break-all;min-width:0}
.pa-log-v i{font-style:normal;color:var(--t3);text-decoration:line-through}
.pa-log-v b{font-weight:600}

/* 新增表单 */
.pa-form{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3) var(--sp-4)}
.pa-f{display:flex;flex-direction:column;gap:5px;font-size:var(--fs-sm);color:var(--t2)}
.pa-f i{color:var(--dan);font-style:normal}
/* v241：34px 是全站**独有的第三档**（全局只有 .input=40px 与 .fld=32px 两档）。
   弹窗表单密集 ⇒ 取紧凑档 32px，内距对齐 .fld(0 10px)，消除第三档。 */
.pa-f .input{height:32px;padding:0 var(--sp-h10)}

/* 导入 */
.pa-imp-row{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.pa-file-btn{position:relative;overflow:hidden}
.pa-fname{font-size:var(--fs-sm);color:var(--t2)}
.pa-imp-result{margin-top:var(--sp-3);padding:var(--sp-h10) var(--sp-4);border-radius:var(--radius-sm);font-size:var(--fs-base);background:rgba(var(--suc-rgb),.1);color:var(--suc)}
.pa-imp-result.warn{background:rgba(var(--war-rgb),.12);color:var(--war)}
.pa-errs{display:flex;flex-direction:column;gap:var(--sp-h2);margin-top:var(--sp-h6)}
.pa-err{font-size:var(--fs-sm);color:var(--t2)}

/* v157 批量补进价面板 */
.pa-modal.pa-wide{width:min(880px,96vw)}
/* v178 列映射确认步：表格要横向空间，且行数可能几十行 → 加宽 + 限高内滚（不撑出视口） */
.pa-modal.pa-map{width:min(880px,96vw);max-height:88vh;display:flex;flex-direction:column}
.pa-modal.pa-map .pa-modal-body{overflow-y:auto}
.pa-fp-filters{display:flex;gap:var(--sp-2);align-items:center;flex-wrap:wrap;margin-bottom:var(--sp-h10)}
.pa-fp-filters select{flex:0 0 140px;width:140px;height:32px}
.pa-fp-wrap{max-height:46vh;overflow:auto;border:1px solid var(--bd);border-radius:var(--radius-md)}
.pa-fp-tbl{font-size:var(--fs-sm);margin:0}
.pa-fp-tbl thead th{position:sticky;top:0;z-index:1;background:var(--bg3)}
.pa-fp-tbl td,.pa-fp-tbl th{padding:5px var(--sp-2)}
.pa-fp-ck{width:34px;text-align:center}
.pa-fp-ref{color:var(--t3)}
tr.pa-row-off td{opacity:.5}
.pa-fp-more{margin:var(--sp-2) 0 0;font-size:var(--fs-sm);color:var(--t2)}
.pa-fp-foot{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;margin-top:var(--sp-3)}
.pa-fp-count{font-size:var(--fs-sm);color:var(--t2);margin-right:auto}
.pa-fp-count b{color:var(--t1)}
/* v158 进价闸门开关：默认（未开启）走中性底色，开启后转成功色 —— 开关状态一眼可辨 */
.pa-fp-gate{display:flex;align-items:flex-start;gap:var(--sp-3);flex-wrap:wrap;margin:0 0 var(--sp-3);padding:var(--sp-h10) var(--sp-3);border-radius:var(--radius-sm);background:var(--bg2);border:1px solid var(--bd);font-size:var(--fs-sm);line-height:var(--lh-normal)}
.pa-fp-gate.on{background:rgba(var(--suc-rgb),.08);border-color:rgba(var(--suc-rgb),.35)}
.pa-fp-switch{display:inline-flex;align-items:center;gap:7px;cursor:pointer;color:var(--t1);white-space:nowrap;user-select:none}
.pa-fp-switch input{width:15px;height:15px;margin:0;cursor:pointer;accent-color:var(--suc)}
.pa-fp-switch input:disabled{cursor:not-allowed;opacity:.5}
.pa-fp-gate.on .pa-fp-switch b{color:var(--suc)}
.pa-fp-gate-hint{flex:1 1 320px;min-width:0;color:var(--t2)}
.pa-fp-gate-hint b{color:var(--war)}

/* v241：校验错误汇总条（弹窗顶部）。列出全部错误，点条目跳到出错字段 ——
   数值字段分散在 3 个 Tab，没有它时「填错了但提示在看不见的地方」。 */
.pa-errbar{display:flex;flex-direction:column;align-items:flex-start;gap:3px;margin:0 0 var(--sp-3);padding:var(--sp-2) var(--sp-3);
  border:1px solid var(--dan);border-radius:var(--radius-sm);background:var(--danger-bg)}
.pa-errbar-hd{font-size:var(--fs-sm);font-weight:600;color:var(--danger-txt)}
.pa-errbar-item{border:none;background:none;padding:0;font-family:inherit;font-size:var(--fs-sm);
  color:var(--danger-txt);text-align:left;text-decoration:underline;cursor:pointer}
.pa-errbar-item:hover{text-decoration:none}
.pa-ft-ask{font-size:var(--fs-sm);color:var(--dan);font-weight:500}

/* v241：表格单元格 —— 此前 pa-brand-cell / pa-lu-cell / pa-mu-cell / pa-ou-cell /
   pa-log-list 五个类**零定义**（差集审计实测），行为退化为默认（长内容换行撑破列宽）。 */
.pa-brand-cell,.pa-lu-cell,.pa-mu-cell,.pa-ou-cell{white-space:nowrap}
.pa-log-list{display:flex;flex-direction:column}

/* v241：响应式断点 —— 此前本页 @media 计数为 **0**。
   720px 弹窗在 94vw 窄屏（375px 视口实测每列仅约 160px）会把标签与数值挤成两行，
   故 640px 以下表单降为单列、筛选栏换行、搜索框占满整行。 */
@media(max-width:640px){
  .pa-form{grid-template-columns:1fr}
  .pa-modal.pa-edit{width:96vw;max-height:92vh}
  .pa-filters{flex-wrap:wrap}
  .pa-search{flex:1 1 100%;max-width:none}
  .pa-modal-ft{flex-wrap:wrap}
}

/* v855 W1：主数据子表（条码 / 供应商 / 换算 / 按仓补货点）布局 */
.pa-sub-add-hint{margin:0 0 var(--sp-3);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm);
  background:var(--bg2);border:1px solid var(--bd);color:var(--t2);font-size:var(--fs-sm)}
.pa-sub-add{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap;margin:0 0 var(--sp-3)}
.pa-sub-add .input{flex:1 1 160px;min-width:120px}
.pa-sub-add .pa-sub-type{flex:0 0 120px}
.pa-sub-add .pa-sub-num{flex:0 0 110px}
.pa-sub-add .pa-conv-ratio{flex:0 0 90px}
.pa-conv-eq{color:var(--t2);font-weight:600;padding:0 var(--sp-1)}
.pa-sub-tbl{margin:0 0 var(--sp-4);border:1px solid var(--bd)}
.pa-sub-tbl td,.pa-sub-tbl th{padding:5px var(--sp-2);white-space:nowrap}
.pa-sub-op{width:74px;text-align:right}
.pa-sub-num{width:90px}
.pa-empty{color:var(--t3);text-align:center;padding:var(--sp-h10) 0 !important}

</style>
