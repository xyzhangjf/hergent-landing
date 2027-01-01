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
                title="进价 ＝ 厂家跟你结算的价（元/件，即商品大单位），算「本期需付款」用的就是它。这里可逐行填，也可导出清单批量补">
          <Icon name="edit"/> 补进价<span class="pa-fp-n">{{ missingFactoryCount }}</span>
        </button>
        <!-- 新增 = POST /api/products/bulk-upsert ⇒ data/create；导入 = POST /api/import/execute ⇒ data/create -->
        <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="startAdd">+ 新增</button>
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
        <!-- S4（2026-11-20）：按商品标签筛。标签字典在「档案管理 › 往来相关 › 标签维护」维护
             （tag_definitions.tag_type='product'）。服务端筛（tag 参数），与分页/总数一致。 -->
        <select v-if="tagOptions.length" v-model="tagFilter" class="input" aria-label="标签筛选" @change="onFilterChange">
          <option value="">全部标签</option>
          <option v-for="t in tagOptions" :key="t.id" :value="t.name">{{ t.name }}</option>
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
            <th v-if="isVisible('order_days')" class="col-od-th" title="该单品哪天该下单（每天 / 隔天·单号组 / 隔天·双号组 / 每周几 / 每月几号）。点格子可选；预报页的「今日下单」就按它判断">下单日</th>
            <th v-if="isVisible('factory')" title="该单品由哪个工厂发货（品牌下面更细的一层）。点格子可直接改；留空 = 未设。同一品牌由不同工厂发货时，「复制报单」会按厂分开成单">分厂</th>
            <th v-if="isVisible('brand')">品牌</th><th v-if="isVisible('tags')" title="商品标签（冰柜投放 / 赠品 / 临期重点…）。在「档案管理 › 往来相关 › 标签维护」维护，编辑商品时勾选">标签</th><th class="num">标准售价</th><th class="num" title="进价 ＝ 厂家跟你结算的价（元/件，即商品大单位），算「本期需付款」用的就是它。可留空：留空则按档案里的历史进价列取（历史进价是元/小单位，列表里已折算成元/件并标 ≈）；点格子可直接改">进价</th>
            <!-- S1.1：上次成交价（只读派生列）。与「标准售价/进价」这组档案价分开，
                 让开单核价时能就地对照「档案里写的价」和「实际最近一次卖/进的价」。
                 两列共用一个列开关 last_prices —— 拆两个开关会让「只看上次售价」时
                 采购价还杵在那里，反而割裂了这组对照关系。 -->
            <template v-if="isVisible('last_prices')"><th class="num" title="按最近一笔销售单取该单价，取自单据成交价而非档案价；没有销售记录显示 —">上次售价</th><th class="num" title="按最近一笔采购单取该单价（进货价属商业秘密，按角色隐藏）；没有采购记录显示 —">上次采购价</th></template><th v-if="isVisible('safety')" class="num">安全库存</th><th>状态</th><th></th>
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
                      :title="'未设置 ⇒ 按「每天」算（预报页「今日下单」里恒命中）' + (canEdit ? '；点这里可设成 隔天·单号组 / 隔天·双号组 / 每周几 / 每月几号' : '')"
                      @click="canEdit && openOrd(p)">未设</span>
              </td>
              <!-- v1024：分厂 —— 行内可改，与「到货周期」列同构（三态：有值 / 未设 / 编辑中）。
                   🔴 无 data/update 权限时**灰字且不绑 @click**：不能点就别装成能点（同下单日列的 v674 纪律）。
                   ⚠️ 分厂是**自由文本**（不是枚举、没有候选字典）⇒ 用普通 input 而非 SuggestInput：
                      生产 394 个商品分厂全空，候选字典必然为空，给一个「候选读取失败」的空下拉只会添乱。 -->
              <td v-if="isVisible('factory')" class="pa-fac-cell">
                <input v-if="editingFactoryId === p.id" v-model="editFactory" class="input pa-fac-input"
                       type="text" maxlength="50"
                       :title="'填发货工厂名称；留空 = 取消设置'"
                       @keyup.enter="saveFactory(p)" @blur="saveFactory(p)">
                <span v-else-if="String(p.factory || '').trim()" class="pa-fac-val" :class="{ ro: !canEdit }"
                      :title="(canEdit ? '点这里改分厂 · ' : '') + '当前：' + p.factory"
                      @click="canEdit && startEditFactory(p)">{{ p.factory }}</span>
                <span v-else class="pa-fac-none" :class="{ ro: !canEdit }"
                      :title="'未设分厂 ⇒ 「复制报单」里这个品会落在「未设分厂」那一单上' + (canEdit ? '；点这里可设' : '')"
                      @click="canEdit && startEditFactory(p)">未设</span>
              </td>
              <td v-if="isVisible('brand')" class="pa-brand-cell">
                <!-- 2026-12-12：行内改品牌原来用 `<input list="pa-brand-list">` 指向本页底部那个
                     共享 datalist。原生面板聚焦时按框内既有品牌名过滤（改「蒙牛纯甄」只能看到
                     它自己一条），且面板是浏览器私有 UI、本仓主题令牌够不到。
                     现在候选直接由 `:options="brandOptions"` 交给自绘组件，`@keyup.enter` /
                     `@blur` 两个保存时机逐字保留（组件把 $attrs 绑到内部 input 上，事件照旧派发）。 -->
                <SuggestInput v-if="editingId === p.id" v-model="editBrand" class="pa-brand-input"
                              :options="brandOptions" list-label="品牌候选"
                              empty-text="品牌档案里还没有品牌，可直接输入"
                              error-text="品牌候选读取失败，可直接输入"
                              @keyup.enter="saveBrand(p)" @blur="saveBrand(p)" />
                <span v-else class="pa-brand" @click="startEditBrand(p)">{{ p.brand || '—' }}</span>
              </td>
              <!-- S4：商品标签（只读展示，勾选在编辑弹窗「基本信息」里的标签组） -->
              <td v-if="isVisible('tags')" class="pa-tags-cell">
                <template v-if="tagList(p).length">
                  <span v-for="t in tagList(p)" :key="t" class="pa-tag">{{ t }}</span>
                </template>
                <span v-else class="pa-tag-none">—</span>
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
                      （预报页金额基准 `factoryPrice()` 只认 `factory_price`，见其定义处 v226b 注释）。
                      v888：但**展示**必须折成元/件 —— 见下面 `fpShow()`，否则同列两行量纲不一。 -->
              <td class="num pa-fp-cell">
                <input v-if="editingFpId === p.id" v-model="editFp" class="input pa-fp-input" type="number" min="0" step="0.01"
                       :placeholder="fpEditPh(p)" :title="fpEditPh(p)"
                       @keyup.enter="saveFp(p)" @blur="saveFp(p)">
                <span v-else-if="fpShow(p).from === 'factory'" class="pa-fp-val" @click="startEditFp(p)">{{ money(fpShow(p).v) }}</span>
                <!-- v165/v226：档案进价列为空、但历史进价列有值时，直接显示解析后的价
                     （不显示「未录」，否则用户会以为要重录一遍，而付款额其实已经在用那个值）。
                     🔴 v888：这一格以前直接摆 `purchase_price`（元/小单位），与同列上面那些
                     `factory_price`（元/件）**量纲不同**却长得一样 ⇒ 0.74 看着比 71.00 便宜得多。
                     现在统一走 `fpShow()` 折算成元/件，前面加 `≈` 表示是折算值、不是正式进价。 -->
                <span v-else-if="fpShow(p).from === 'purchase'" class="pa-fp-from" @click="startEditFp(p)"
                      :title="fpFromTitle(p)">≈ {{ money(fpShow(p).v) }}<template v-if="fpShow(p).ratio > 1">/{{ packUnit(p) }}</template></span>
                <span v-else class="pa-fp-miss" title="点这里填进价（档案里两个进价列都是空的）" @click="startEditFp(p)">未录</span>
              </td>
              <!-- S1.1：上次成交价两格（只读）。数据来自 lastPriceMap（批量接口，口径与单品
                   「价格轨迹」同源）。没成交记录显示「—」而不是「¥0.00」—— 后者会被误读成
                   「上次白送了」。采购价：无权限角色后端已抹空，这里按 canSeePurchase 再兜一层，
                   双保险（商业秘密不只靠前端藏）。点格子打开价格轨迹（跳单据）。 -->
              <template v-if="isVisible('last_prices')">
                <td class="num pa-last-cell" :title="lastPriceTitle(p, 'sale')" @click="openPriceTrack(p)">
                  <span v-if="lp(p).last_sale_price" class="pa-last-val">{{ money(lp(p).last_sale_price) }}</span>
                  <span v-else class="pa-last-none">—</span>
                </td>
                <td class="num pa-last-cell" :title="lastPriceTitle(p, 'purchase')" @click="openPriceTrack(p)">
                  <template v-if="lp(p).can_see_purchase">
                    <span v-if="lp(p).last_purchase_price" class="pa-last-val">{{ money(lp(p).last_purchase_price) }}</span>
                    <span v-else class="pa-last-none">—</span>
                  </template>
                  <span v-else class="pa-last-denied" title="进货价属商业秘密，你的角色无权查看">无权查看</span>
                </td>
              </template>
              <td v-if="isVisible('safety')" class="num">{{ p.safety_stock != null ? p.safety_stock : '—' }}</td>
              <td>
                <StatusBadge :active="p.is_active !== 0" :label="p.is_active === 0 ? '停用' : '启用'" />
              </td>
              <td class="pa-ops">
                <!-- v335 按钮级门禁：编辑=PUT /api/products/{id} ⇒ data/update
                     （弹窗内的「保存」/「停用此商品」不再重复判 —— 入口已藏） -->
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="startEdit(p)">编辑</button>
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
      <!-- v979：编辑/新增弹窗整体抽到 components/product/ProductEditModal.vue。
           遮罩与 Transition 留在本层（各弹窗有自己的进出动画），遮罩点击经 ref 转进组件的
           tryClose()，让「有未保存改动先确认」这套交互仍然只有一处实现。
           ⚠️ 不要在这里再包一层 div —— Transition 需要一个单一根节点。 -->
      <Transition name="fade"><div v-if="editOpen && !isFullPage" class="pa-overlay" @click="editRef?.tryClose()"></div></Transition>
      <Transition :name="isFullPage ? 'fade' : 'pop'">
        <ProductEditModal v-if="editOpen" ref="editRef" :mode="editMode" :target="editTarget"
                          :all-products="allProducts" :brand-options="brandOptions"
                          :full-page="isFullPage"
                          @close="onEditClose" @back="onEditBack" @saved="onEditSaved" />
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
              <b>进价 ＝ 厂家跟你结算的价</b>（<b>元/件</b>，即该商品的大单位；如「1件=10桶」就填<b>每件</b>的价）。<br>
              用于算「本期需付款 = 定稿量 × 进价」。下面「结算单位」列写的就是这个价对应的单位，
              填完右侧会立刻回算出「≈ 每桶多少钱」，量纲填错时一眼能看出来。<br>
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
                  </th><th>条码</th><th>名称</th><th>规格</th><th>结算单位</th>
                  <th class="num">参考：分销价<span class="pa-fp-unit">元/件</span></th>
                  <th class="num">填入进价<span class="pa-fp-unit">元/件</span></th>
                </tr></thead>
                <tbody>
                  <tr v-for="r in fpViewRows" :key="r.id" :class="{ 'pa-row-off': !r._ck }">
                    <td class="pa-fp-ck"><label class="cb-hit"><input type="checkbox" v-model="r._ck"></label></td>
                    <td class="pa-mono">{{ r.barcode || '—' }}</td>
                    <td class="pa-name">{{ r.name }}</td>
                    <td>{{ r.spec || '—' }}</td>
                    <!-- 🔴 v887：此前这一格显示的是**小单位**（桶），而右两列的数都是**元/大单位**（件）——
                         同一个商品「单位=桶、进价按件」，并排摆着必然被按小单位填（用户实测填 9.9 ⇒ 实际存成 9.9 元/件，
                         预报金额少算 10 倍）。现在这格只讲**结算单位**（大单位）并把换算写出来。 -->
                    <td class="pa-fp-pack">{{ packUnitText(r) }}</td>
                    <td class="num pa-fp-ref">{{ distPerCaseText(r) }}</td>
                    <td class="num">
                      <input v-model="r._fp" class="input pa-fp-input" type="number" min="0" step="0.01" placeholder="0.00">
                      <!-- 填完立刻回算成小单位价：填错量纲时这个数会自己露馅（9.9 元/件 ⇒ ≈0.99 元/桶） -->
                      <span v-if="fpConvText(r)" class="pa-fp-conv">{{ fpConvText(r) }}</span>
                    </td>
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

    <!-- 🔴 2026-12-12：这里原来有一个全页共享的原生候选清单节点（`datalist`，
         id=`pa-brand-list`，行内改品牌 + 编辑弹窗的品牌字段共用）。两处都已改用
         `SuggestInput`，候选各自从 `brandOptions` 直接传入 ⇒ 本页不再需要这个全局节点。 -->
  </div>
</template>

<script setup>
/* 商品档案 · 列表容器（v979 从 2,715 行拆出「编辑弹窗 + 5 个子组件」后的样子）
   ==========================================================================
   本文件现在只负责**列表这一屏**：
     · 页头 / 筛选 / 表格 / 分页 / 列设置；
     · 行内改三件事：品牌、进价、到货周期（下单日是弹层）；
     · 三个页面级弹窗：下单日、导入、批量补进价；
     · 导出与路由直达（`?fp=1`）。

   已搬走的东西（别再往这里加回来）：
     · 编辑/新增弹窗（含 5 个页签、diff 保存、校验、修改记录、停用启用）
       ⇒ components/product/ProductEditModal.vue
     · 条码 / 供应商 / 单位换算 / 按仓补货点四张子表 ⇒ components/product/ProductSub*.vue
     · 价格矩阵 ⇒ components/product/ProductPriceMatrix.vue
     · `packUnit` / `_packRatio` / `packUnitText` ⇒ utils/productPack.js（列表与弹窗共用一份）

   🔴 列表状态（products / allProducts / 品牌与分类候选 / 筛选分页）留在本文件：
      弹窗只拿到 `target` 与 `allProducts` 的**同引用**，就地改名后由 `onEditSaved` 决定
      要不要刷新候选与缺价计数 —— 单向数据流不在这里打穿。
*/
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
/* v184b：到货周期文案 / 解析的**唯一实现**（与「本期预报」主表共用同一份）
   本页若自己再写一份格式化 = 第二份拷贝 = 静默漂移（同一商品两处显示不一致）。 */
import { arrivalCycleText, parseArrivalDays, ARRIVAL_MAX } from '../utils/arrival.js'
/* v671：表头全选（三态）全站统一件，原型 = 本期预报 v615 那颗。 */
import SelectAllCheckbox from '../components/SelectAllCheckbox.vue'
/* v713：已停用记录默认收起 + 显式开关。全站同一件（7 个页面共用），
   自带几何/高亮/窄屏换行处理，不在本页另写一份 .pa-check 裸框。 */
import InactiveToggle from '../components/InactiveToggle.vue'
/* v674：下单日（`products.order_days`）—— 与「到货周期」是**两个正交维度**：
   判定 / 文案 / 规则组装**一律走 orderDays.js**（与预报主表、批量弹窗同一份实现）。 */
import { orderRuleText, orderRuleFull, orderRuleHit, parseOrderRule } from '../utils/orderDays.js'
/* v887：进价的「元/件 ↔ 元/小单位」换算 —— 唯一实现在 utils/productPack.js（编辑弹窗也用同一份） */
import { packUnit, packUnitText, _packRatio } from '../utils/productPack.js'
import ProductEditModal from '../components/product/ProductEditModal.vue'
/* 2026-12-12：行内改品牌的候选原靠本页一个全局 `datalist`（id=`pa-brand-list`），
   现改用自绘候选输入框（聚焦即全量、不被框内既有品牌过滤；面板配色跟随本仓令牌）。 */
import SuggestInput from '../components/SuggestInput.vue'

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
  // v1024（2026-12-17，用户拍板 A2）：分厂。放在「下单日」之后、「品牌」之前 ——
  //   它是**品牌下面更细的一层**（同一品牌由不同工厂发货时要分开下单），紧挨品牌最好找。
  //   🔴 起因：「复制报单」面板按 品牌 × 分厂 × 到货周期 分单，而生产 394 个启用商品分厂**全空**
  //      ⇒ 面板几乎每单都在 warn。此前分厂只有一条设置路径（编辑弹窗里的文本框），
  //      列表**看不到**分厂、只能逐个点编辑 —— 这正是「去设分厂」跳过来却无从下手的缺口。
  //   ⚠️ 老用户的列设置存在云端（useColSettings 的 `apply` 以 defaultVis() 起底、只覆盖存档里
  //      有的键）⇒ 新键不在存档里就保持默认可见，**不需要补迁移**。
  { key: 'factory', label: '分厂', core: false },
  { key: 'brand', label: '品牌', core: false },
  // S4：商品标签（tag_definitions.tag_type='product'）。默认可见 —— 标签就是给"一眼挑出来"用的。
  { key: 'tags', label: '标签', core: false },
  // S1.1：上次成交价（只读，派生自单据，不落 products 表）。与「标准售价/进价」同属价格块，
  //   放在进价之后便于「开单前核价：档案价 vs 实际最近成交价」就地对照。
  { key: 'last_prices', label: '上次售价/采购价', core: false },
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
/* S4：标签筛选。候选来自 /api/tags/product（标签字典），筛选用服务端 tag 参数。 */
const tagFilter = ref('')
const tagOptions = ref([])
const includeInactive = ref(false)
const brandOptions = ref([])
const categoryOptions = ref([])

/* ============================ 编辑弹窗的入口状态 ============================
   v979：弹窗自己拥有表单与校验；本页只持有「开不开、开哪条、哪种模式」三件事。
     · `editMode`：'edit' | 'add'（新增与编辑共用同一个弹窗，靠它切）
     · `editTarget`：编辑态 = 列表里那一行（**同引用**，弹窗就地改名后本页立刻看到）
     · `editRef`：遮罩点击要走到弹窗的 tryClose()（「有未保存改动先确认」只有一处实现） */
const editOpen = ref(false)
const editMode = ref('edit')
const editTarget = ref(null)
const editRef = ref(null)

/* v990：商品全屏编辑路由。商品编辑表单在 ProductEditModal 内（含子表/价格轨迹），
   只给它传 fullPage 换外层骨架，内部逻辑一行不动。 */
const route = useRoute()
const router = useRouter()
const isFullPage = computed(() => /\/(products\/new|products\/\d+\/edit)$/.test(route.path))

function startEdit (p) { router.push('/archive/products/' + p.id + '/edit') }
function startAdd () { router.push('/archive/products/new') }
function fillEdit (p) { editMode.value = 'edit'; editTarget.value = p; editOpen.value = true }
function fillAdd () { editMode.value = 'add'; editTarget.value = null; editOpen.value = true }

/** 弹窗保存成功后要本页跟着做的三件事（弹窗不直接调本页函数，避免单向数据流被打穿）。
 *  · 新增 → 列表与全量索引都过时了，必须重载；
 *  · 改了品牌 → 品牌下拉候选可能多一个新值；
 *  · 改了 is_active → 「缺进价」计数口径变了（该计数只算启用商品）。
 *  ⚠️ 行数据本身不用在这里回写：弹窗拿的是同一批对象引用，已就地改好。 */
/** v990：关闭编辑（含未保存确认，由 ProductEditModal.tryClose 内部负责）。
 *  全屏态下 close = 返回列表；弹窗态只关弹窗。 */
function onEditClose () {
  editOpen.value = false
  if (isFullPage.value) router.replace('/archive/products')
}
function onEditBack () { editRef.value?.tryClose() }
function onEditSaved (payload) {
  // 保存后组件自己 emit('close') → onEditClose 负责关窗/返回，这里只做数据刷新
  if (payload?.created) { loadProducts(); refreshProductIndex(); return }
  const body = payload?.body || {}
  if ('brand' in body) loadBrandOptions()
  if ('is_active' in body) recomputeMissingFactory()
}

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
// 文案必须如实说清，不能无条件写「会被拒收」。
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

/* ---- v1024 分厂：行内编辑（沿用到货周期 / 品牌两列的改法）----
   写的是 `products.factory`（品牌下面更细的一层：同一品牌由不同工厂发货）。
   🔴 后端白名单：`db/queries/products.py::product_update.allowed` 已放行 `factory`（v1020 加的）——
      不放行会「改了没反应」（HTTP 200、静默回旧值，v277 large_ratio 同款坑）。已实测确认在白名单里。
   ⚠️ 留空 = 取消设置（提交空串）。与到货周期列同语义：这里是用户专门点开某一格的定向动作，
      留空只能是「我要清掉它」；而**导入**的「留空 = 不改动」是另一回事（成百行批量动作）。 */
const editingFactoryId = ref(null)
const editFactory = ref('')

/* ---- v674 下单日：单条编辑（弹出规则选择） ----
   写的是 `products.order_days`（该单品**哪天该下单**），与左邻的「到货周期」是两个正交维度。

   🔴 三条纪律（改这里之前先读）：
   ① **唯一的写入口是 `POST /api/products/batch-order-days`**，不是 `PUT /api/products/{id}`。
      后者（`db/queries/products.py::product_update.allowed`）**刻意没有放行 order_days**：
      它要的是「结构校验过的紧凑串」，而 PUT 是通用字段通道，塞进去等于绕过校验。
      ⇒ 也因此「编辑」弹窗里没有下单日输入框：能填却存不上，比没有更坏（v277 的教训）。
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
  { v: 'p:odd', t: '隔天·单号组' },
  { v: 'p:even', t: '隔天·双号组' },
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
  if (rr.empty) return '先选一个下单日规则（每天 / 隔天·单号组 / 隔天·双号组 / 每周几 / 每月几号）'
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

/* ---- 列表加载 ---- */
async function loadProducts() {
  loading.value = true
  try {
    const q = []
    if (keyword.value) q.push('keyword=' + encodeURIComponent(keyword.value))
    if (brandFilter.value) q.push('brand=' + encodeURIComponent(brandFilter.value))
    if (categoryFilter.value) q.push('category=' + encodeURIComponent(categoryFilter.value))
    if (tagFilter.value) q.push('tag=' + encodeURIComponent(tagFilter.value))
    if (includeInactive.value) q.push('include_inactive=1')
    q.push('limit=' + pageSize.value)
    q.push('offset=' + ((page.value - 1) * pageSize.value))
    const d = await api('/api/products?' + q.join('&'))
    products.value = d.items || []
    total.value = d.total || 0
    loadLastPrices()   // S1.1：本页上次价与商品同批取，翻页/筛选后跟着换
  } catch (e) { toast(e.message || '加载商品失败', 'err') }
  finally { loading.value = false }
}

/* S4：商品标签候选（标签字典 tag_definitions.tag_type='product'）。
   失败不影响主流程 —— 没有标签时整条筛选栏不出现，而不是给一个空下拉。 */
async function loadTagOptions() {
  try {
    const d = await api('/api/tags/product')
    tagOptions.value = Array.isArray(d) ? d : (d.items || [])
  } catch (e) { tagOptions.value = [] }
}

/* 一行商品的标签数组（后端存的是逗号分隔文本，与 contacts.tags 同构） */
function tagList(p) {
  return String(p.tags || '').split(',').map(x => x.trim()).filter(Boolean)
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
// 本函数是前端**唯一**的「有没有价」解析处（与后端 `factory_price_sql` 逐字同规则），一处供三用：
// 缺价计数（工具栏徽标）/ 批量补价面板的数据源 / 列表展示的取值来源。
// 🔴 v888：列表**展示**不直接用它的 `v` —— 回退值要经 `fpShow()` 折算成元/件再显示（量纲统一）。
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

/* ---- v887：进价的「件 ↔ 桶」换算（只做展示与提示，不改任何存储口径） ----
 *  🔴 生产事故（2026-11-14）：商品「蒙牛红枣酸牛奶1000g*10桶（福宝下单）」unit=桶、large_unit=件、large_ratio=10。
 *    用户在「补进价」面板里看到单位写着**桶**、就填了 9.9（他的本意 = 9.9 元/桶），
 *    而该字段存的是**元/件** ⇒ 库里 9.9、预报「单价(进价/箱)」显示 9.9/箱，整表金额少算 10 倍。
 *    同一行的「参考：分销价」11 元也是**元/小单位**，与「进价」并排 ⇒ 两列量纲不同、还互相看起来可比。
 *  ⇒ 面板与弹窗一律**显式标出结算单位（大单位）+ 把填进去的数实时回算成小单位价**。
 *  ⚠️ `packUnit` / `_packRatio` / `packUnitText` 的唯一实现在 utils/productPack.js（编辑弹窗共用）。 */
/** 填进「元/件」的数 → 「≈ 9.9 元/桶」。<=0 或没有换算比时返回空串（不显示噪音）。 */
function fpConvText(p) {
  const v = Number(p?._fp ?? p?.factory_price ?? 0) || 0
  const r = _packRatio(p), su = String(p?.unit || '').trim()
  if (!(v > 0) || r <= 1 || !su) return ''
  return `≈ ${(v / r).toFixed(2)} 元/${su}`
}
/* ---- v888：列表「进价」列的展示值 —— **统一折算成元/件** ----
 *  问题（v887 只修了面板与弹窗，列表这一列漏了）：`fpEff()` 会回退到 `purchase_price`，
 *  而那是**元/小单位**；同一个格子上面的行是元/件、下面的行是元/小单位，量纲不同却长得一样。
 *  实测生产租户 1：启用商品 398 个，走回退的 46 个（其中 32 个带换算比）。举例：
 *    id=1193「蒙餐原味风味酸牛奶 90g*96杯」历史进价 0.7396/杯 ⇒ 旧列表显示「取进价 ¥0.74」；
 *    id=1194「安慕希黄桃燕麦味 200g*10盒」4.875/盒 ⇒ 显示「¥4.88」；
 *    而同列真正录过进价的行是「¥71.00」「¥390.00」量级 ⇒ 被读成"这个商品一件只要几毛钱"。
 *    （顺带印证口径：0.7396×96=71.00、4.875×80=390.00 都是整件价，折算后才可比。）
 *  🔴 与 `fpEff()` 的分工，别混：
 *     · `fpEff()` 回答「档案里有没有录过价」，与后端 `factory_price_sql` 同规则，**不许动它的值**；
 *     · `fpShow()` 回答「按件折算是多少」，**只给列表展示**，绝不参与金额计算 ——
 *       预报算钱走 `Forecast.vue::factoryPrice()`，那个只认 `factory_price`、不回退。
 *  ⚠️ 换算比唯一真源仍是 `large_ratio`（`_packRatio`）；没有换算比时原值本身就是元/件，不做无意义乘法。
 */
function fpShow(p) {
  const e = fpEff(p)
  if (e.from !== 'purchase') return { v: e.v, from: e.from, raw: e.v, ratio: 1 }
  const r = _packRatio(p)
  return { v: r > 1 ? e.v * r : e.v, from: 'purchase', raw: e.v, ratio: r > 1 ? r : 1 }
}

/** 「≈ ¥71.00/件」那格的悬浮说明：把「哪个字段、原值多少、乘了几」摊开，用户能自己核对，
 *  不必相信一个不知怎么来的数字。 */
function fpFromTitle(p) {
  const s = fpShow(p)
  const su = String(p?.unit || '').trim() || '小单位'
  const pu = packUnit(p)
  if (s.ratio > 1) {
    return `档案的「进价」列没单独录，这里按历史进价列折算成元/${pu}：`
      + `${money(s.raw)}/${su} × ${s.ratio}（1${pu}=${s.ratio}${su}）= ${money(s.v)}/${pu}。`
      + `只代表「档案里有价」，算「本期需付款」只认正式进价；点这里可直接填一个（元/${pu}）。`
  }
  return `档案的「进价」列没单独录，按历史进价列显示：${money(s.raw)}/${su}。`
    + `该商品没有大包装换算比，「${su}」就是大单位 ⇒ 原值即元/${pu}。`
    + `只代表「档案里有价」，算「本期需付款」只认正式进价；点这里可直接填一个。`
}

/** 行内进价输入框的占位说明 —— 走回退的行要明确告诉用户「留空会用哪个数」，
 *  否则点开看到一个空框、退出后又变回一个数，会以为没存上。 */
function fpEditPh(p) {
  const s = fpShow(p)
  if (s.from === 'purchase') return `留空 = ${money(s.v)}${s.ratio > 1 ? '/' + packUnit(p) : ''}`
  return `留空 = 按历史进价列取`
}

/** 参考「分销价」——库里是**元/小单位**，折算成元/件才能和进价同量纲比较。 */
function distPerCaseText(p) {
  const d = Number(p?.dist_price) || 0
  if (!(d > 0)) return '—'
  const r = _packRatio(p), su = String(p?.unit || '').trim()
  return (r > 1 && su) ? `${money(d * r)}（${money(d)}/${su}）` : money(d)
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
  keyword.value = ''; brandFilter.value = ''; categoryFilter.value = ''; tagFilter.value = ''; includeInactive.value = false
  page.value = 1; loadProducts(); scrollListTop()
}

function money(n) {
  if (n == null || n === '') return '—'
  const v = Number(n)
  if (isNaN(v)) return '—'
  return '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/* ================= S1.1：上次售价 / 上次采购价（只读派生列）=================
   🔴 与现有「标准售价/进价」（档案里写的计划价）是两回事：这里显示的是
      「最近一笔真实单据的成交价」，经销商开单核价最高频的依据。数据不落 products 表，
      由后端从单据聚合（见 routers/data.py::products_last_prices_batch）。
   🔴 采购价（进货价）属商业秘密：后端按权限抹空，前端这里再按 can_see_purchase 兜一层。 */
const lastPriceMap = ref({})
const EMPTY_LP = { last_sale_price: 0, last_sale_date: '', last_purchase_price: 0, last_purchase_date: '', can_see_purchase: 0 }
function lp (p) { return lastPriceMap.value[String(p.id)] || EMPTY_LP }
function lastPriceTitle (p, kind) {
  const d = lp(p)
  if (kind === 'purchase' && !d.can_see_purchase) return '进货价属商业秘密，你的角色无权查看'
  const price = kind === 'sale' ? d.last_sale_price : d.last_purchase_price
  const date = kind === 'sale' ? d.last_sale_date : d.last_purchase_date
  const unit = money(price)
  if (!price) return '暂无成交记录（上次价留空）'
  return '最近一笔成交：' + unit + (date ? '（' + String(date).slice(0, 10) + '）' : '') + ' · 点开看价格轨迹'
}

/** 批量拉本页商品的上次价。与 loadProducts 同一批数据 —— 翻页/筛选后必须重取，
    否则会出现「行换了、上次价还停在上一页」的错配（memory 铁律 11 同构）。 */
async function loadLastPrices () {
  if (!isVisible('last_prices')) return
  const ids = (products.value || []).map(p => p.id).filter(x => x != null)
  if (!ids.length) { lastPriceMap.value = {}; return }
  try {
    const d = await api('/api/products/last-prices-batch', { method: 'POST', body: { ids } })
    lastPriceMap.value = (d && d.items) || {}
  } catch (e) {
    // 上次价是增强列：拉不到就显示「—」，不影响档案主体加载
    lastPriceMap.value = {}
  }
}

/** 点上次价格子 → 打开价格轨迹（复用详情弹窗的价格页签，那里有完整轨迹视图）。 */
function openPriceTrack (p) {
  editMode.value = 'edit'; editTarget.value = p; editOpen.value = true
  // 弹窗挂载后把页签切到价格（nextTick 保证 ref 已就位）
  nextTick(() => { if (editRef.value && editRef.value.openPriceTab) editRef.value.openPriceTab() })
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
   ② 校验 + 展示走 `utils/arrival.js` 同一份规则（上界与后端 `_ATD_MAX` / 路由层同值）。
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

/* ---- v1024 分厂：行内编辑 ---- */
function startEditFactory(p) {
  editingFactoryId.value = p.id
  editFactory.value = String(p.factory || '')
}
async function saveFactory(p) {
  if (editingFactoryId.value !== p.id) return  // 已保存过（Enter + blur 重复触发）
  editingFactoryId.value = null
  const raw = String(editFactory.value ?? '').trim()
  if (raw === String(p.factory || '').trim()) return  // 无变化
  try {
    await api('/api/products/' + p.id, { method: 'PUT', body: { factory: raw } })
    p.factory = raw
    const hit = allProducts.value.find(x => x.id === p.id)
    if (hit) hit.factory = raw   // 索引同步：切页前再调详情弹层也读到新值（与 saveCycle 同做法）
    toast(raw ? `分厂已设为「${raw}」` : '已取消分厂设置（「复制报单」里这个品会归到「未设分厂」那一单）', 'ok')
  } catch (e) { toast(e.message || '保存失败', 'err') }
}

/* ---- 导入商品 ---- */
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
  loadTagOptions()
  await refreshProductIndex()
  _applyRouteFp()
  if (isFullPage.value) syncEditFromRoute()
})

/* v990：路由驱动编辑页开合。商品全量索引含停用商品，按 id 找得到。 */
function syncEditFromRoute () {
  if (!isFullPage.value) { editOpen.value = false; return }
  const m = route.path.match(/\/products\/(\d+)\/edit$/)
  if (!m) { fillAdd(); return }
  const id = Number(m[1])
  const p = allProducts.value.find(x => Number(x.id) === id) || products.value.find(x => Number(x.id) === id)
  if (p) fillEdit(p)
  else toast('没找到这个商品（可能已被删除）', 'err')
}
watch(() => route.path, () => { syncEditFromRoute() })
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
/* S1.1：上次成交价两列（只读派生，点开看轨迹）。 */
.pa-last-cell{white-space:nowrap;cursor:pointer}
.pa-last-cell:hover .pa-last-val{border-bottom-color:var(--p);color:var(--p-ink)}
.pa-last-val{border-bottom:1px dashed transparent;color:var(--t1)}
.pa-last-none{color:var(--t3)}
.pa-last-denied{color:var(--t3);font-size:var(--fs-sm)}
/* v887：「进价」是元/大单位，而这一格以前摆的是小单位名（桶）⇒ 用户按桶填、系统按件存，金额差 10 倍。
   现在表头写明「元/件」、填价下方实时回算小单位价。说明性文字一律 --t2（--t3 对比度不足，见上条）。 */
.pa-fp-unit{display:block;font-size:var(--fs-xs);font-weight:400;color:var(--t2);line-height:var(--lh-tight);white-space:nowrap}
.pa-fp-pack{white-space:nowrap}
/* v887：分销价折算成「¥35.52（¥2.22/袋）」后比原来长，右对齐折行会把括号拆到下一行 ⇒ 不换行 */
.pa-fp-ref{white-space:nowrap}
.pa-fp-conv{display:block;margin-top:var(--sp-1);font-size:var(--fs-xs);color:var(--t2);line-height:var(--lh-tight);text-align:right;white-space:nowrap}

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
/* v1024：分厂列 —— 与「下单日」列同构（三态 + 固定列宽 + ro 态），全部走既有语义变量、零新色值。
   🔴 列宽写死 120 的理由与 .pa-od-cell 相同：分厂名长短差很大（「未设」2 字 vs「马鞍山工厂」5 字），
   `table-layout:auto` 下翻页时整张表会左右抖；长名由 span 的 max-width + ellipsis 兜（完整值在 title）。 */
.pa-fac-cell{white-space:nowrap;width:120px;min-width:120px}
.pa-fac-val,.pa-fac-none{display:inline-block;max-width:104px;overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap;vertical-align:bottom;font-size:var(--fs-sm);border-bottom:1px dashed transparent}
.pa-fac-val{cursor:pointer;color:var(--t1)}
/* 「未设」用灰不用警示色 —— 同 .pa-cyc-none / .pa-od-none 的道理：本租户分厂 394 个全空，
   整列标红等于没标（满屏警示色，反而让真正该看的行淹没）。 */
.pa-fac-none{cursor:pointer;color:var(--t3)}
.pa-fac-val:hover,.pa-fac-none:hover{border-bottom-color:var(--p);color:var(--p-ink)}
/* 无 data/update 权限：**不能点就别看起来能点**（不换手型、不 hover 变色） */
.pa-fac-val.ro,.pa-fac-none.ro{cursor:default}
.pa-fac-val.ro:hover,.pa-fac-none.ro:hover{border-bottom-color:transparent;color:inherit}
.pa-fac-val.ro:hover{color:var(--t1)}
.pa-fac-input{width:104px;height:32px;padding:0 var(--sp-2)}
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
/* 🔴 2026-12-12：行内改品牌改用 `SuggestInput` 后，input 套在子组件根节点那层 `.si`
   div 里；scoped 的 data-v 只落到子组件**根节点**，落不进内部 input ⇒ 上面那条
   `.pa-brand-input{height:32px}` 只量到了外层 div，高度这一档现在由组件自己给
   （`SuggestInput.vue` 里 `.si-input{height:32px;…}`，全站单点，不再逐页抄）。
   这里只留**表格特有**的那一项：最小宽度 —— 品牌名长短不一时格子不许跳。 */
.pa-brand-cell :deep(.pa-brand-input){min-width:120px}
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
/* 底部左侧未保存提示：margin-right:auto 把它顶到左边，按钮组留在原位（不跳位）。 */
.pa-ft-note{margin-right:auto;font-size:var(--fs-sm);color:var(--war)}

/* 导入 */
.pa-imp-row{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.pa-file-btn{position:relative;overflow:hidden}
.pa-fname{font-size:var(--fs-sm);color:var(--t2)}
.pa-imp-result{margin-top:var(--sp-3);padding:var(--sp-h10) var(--sp-4);border-radius:var(--radius-sm);font-size:var(--fs-base);background:rgba(var(--suc-rgb),.1);color:var(--suc)}
.pa-imp-result.warn{background:rgba(var(--war-rgb),.12);color:var(--war)}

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

/* v241：表格单元格 —— 此前 pa-brand-cell / pa-lu-cell / pa-mu-cell / pa-ou-cell 四个类
   **零定义**（差集审计实测），行为退化为默认（长内容换行撑破列宽）。 */
.pa-brand-cell,.pa-lu-cell,.pa-mu-cell,.pa-ou-cell{white-space:nowrap}
/* S4：商品标签（列表只读展示） */
.pa-tags-cell{white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis}
.pa-tag{display:inline-block;margin-right:var(--sp-1);padding:var(--sp-1) var(--sp-2);border-radius:var(--radius-sm);background:rgba(var(--p-rgb),.1);color:var(--p-ink);font-size:var(--fs-sm)}
.pa-tag-none{color:var(--t3)}

/* v241：响应式断点 —— 此前本页 @media 计数为 **0**。
   640px 以下筛选栏换行、搜索框占满整行；编辑弹窗自己的断点随组件走
   （components/product/ProductEditModal.vue）。 */
@media(max-width:640px){
  .pa-filters{flex-wrap:wrap}
  .pa-search{flex:1 1 100%;max-width:none}
}
</style>
