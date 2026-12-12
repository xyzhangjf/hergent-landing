<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>客户档案</h1>
        <span class="page-sub">管理客户 / 门店主档 —— 支持<b>逐笔新建</b>、<b>Excel 批量导入</b>与外部 ERP 同步</span>
      </div>
      <div class="cas-actions">
        <!-- v979（阶段三 3.4）：列表 / 地图 双视图。
             地图看的是**同一批客户** —— 筛选条件原样传给地图接口（后端复用同一套
             `_contact_where`），不做前端二次过滤，否则会出现「列表 3 行、地图 200 个点」
             这种谁也不信的对照表。 -->
        <div class="cas-viewsw" role="group" aria-label="视图切换">
          <button class="cas-vs" :class="{ on: viewMode === 'list' }" :aria-pressed="viewMode === 'list'"
                  @click="viewMode = 'list'">列表</button>
          <button class="cas-vs" :class="{ on: viewMode === 'map' }" :aria-pressed="viewMode === 'map'"
                  @click="viewMode = 'map'">地图</button>
        </div>
        <span class="cas-stat" v-if="total !== null"><b>{{ total }}</b>&nbsp;个客户</span>
        <span class="sync-state" :class="connState">{{ connLabel }}</span>
        <!-- v335 按钮级门禁：本页三个写入口的接口都归后端模块 **data**
             （`/api/datasources`、`/api/contacts`、`/api/import` —— 注意**不是**本页的 `crm`，
               `pages.js` 的 `module` 只管入口显不显示，与接口归属是两回事）：
               同步=POST /api/datasources/v2/*/sync ⇒ create
               新增客户=POST /api/contacts ⇒ create
               导入=POST /api/import/execute ⇒ create -->
        <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="syncBusy" @click="onSync">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
          {{ syncBusy ? '同步中…' : '同步 ERP' }}
        </button>
        <!-- v980：待审批入口。只有 admin/boss 看得到（`can_approve` 由后端下发）。
             没待办时也保留按钮 —— 否则老板批完之后按钮消失，想回看就找不到入口了。 -->
        <button v-if="canApprove" class="btn btn-ghost btn-sm cas-appr-btn" @click="approveOpen = true">
          待审批<span v-if="approvalCount" class="cas-appr-n">{{ approvalCount }}</span>
        </button>
        <!-- S1.3：信用管控查看入口。与「待审批」并列 —— 一个是"改了什么等我批"，
             这个是"现在每家额度账期是多少"。能进客户档案的人都能看自己权限内的信用政策。 -->
        <button class="btn btn-ghost btn-sm cas-credit-btn" @click="creditOpen = true">信用管控</button>
        <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" @click="openAdd">+ 新增客户</button>
        <!-- v977：导出当前筛选（对齐商品档案的「导出」）。不带权限判断 ——
             能看见这一页就能看见这些客户，导出只是换个格式带走。 -->
        <button class="btn btn-ghost btn-sm" :disabled="exporting" @click="exportXlsx">
          {{ exporting ? '导出中…' : '导出' }}
        </button>
        <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" @click="openImport">导入</button>
      </div>
    </div>

    <LicenseExpiryAlert type="customer" />

    <!-- 筛选 -->
    <div class="card cas-panel">
      <div class="cas-filters">
        <div class="cas-search">
          <svg class="cas-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <input v-model="keyword" class="input cas-kw" aria-label="搜索客户" placeholder="客户名称 / 编码 / 助记码 / 电话" @input="onFilterChange">
        </div>
        <!-- v316：业态下拉的选项**从库里现取**（`/api/contacts/options`）。不给固定 6 项 ——
             生产数据里用户已用开 12 种业态，把现实塞回 6 个格子会造出同义不同字的重复档案。 -->
        <select v-model="bizFilter" class="input" aria-label="业态筛选" @change="onFilterChange">
          <option value="">全部业态</option>
          <option v-for="b in bizOptions" :key="b" :value="b">{{ b }}</option>
        </select>
        <!-- v977：「显示已停用」复选框升级成三态下拉。
             复选框表达不了「只看已停用」——勾上是"在用+停用混在一起"，
             而老板真正想干的是"把停掉的挑出来复核"或"恢复一家关了的店"。 -->
        <select v-model="statusFilter" class="input" aria-label="客户状态" @change="onFilterChange">
          <option value="">在用客户</option>
          <option value="inactive">已停用</option>
          <option value="all">全部状态</option>
        </select>
        <!-- v977：创建时间快捷，对齐舟谱的「今 / 昨 / 近 30 天」。
             日期由**后端**算（`created=today` 这类预设），不在浏览器算 —— 见 contacts.py 注释。 -->
        <select v-model="createdFilter" class="input" aria-label="创建时间" @change="onFilterChange">
          <option value="">不限创建时间</option>
          <option value="today">今天新建</option>
          <option value="yesterday">昨天新建</option>
          <option value="d7">近 7 天</option>
          <option value="d30">近 30 天</option>
        </select>
        <button class="btn btn-ghost btn-sm cas-more-btn" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen">
          更多筛选 {{ moreOpen ? '收起' : '展开' }}
        </button>
        <button class="btn btn-ghost btn-sm" @click="resetFilters">重置</button>
      </div>
      <!-- 深筛折叠起来，不占版面（舟谱的「更多选项」同理） -->
      <div v-if="moreOpen" class="cas-filters cas-filters-more">
        <select v-model="salesFilter" class="input" aria-label="负责业务员" @change="onFilterChange">
          <option value="">全部业务员</option>
          <option v-for="s in salesOptions" :key="'fs' + s" :value="s">{{ s }}</option>
        </select>
        <select v-model="levelFilter" class="input" aria-label="客户等级" @change="onFilterChange">
          <option value="">全部等级</option>
          <option value="__none__">未填等级</option>
          <option v-for="l in levelOptions" :key="'fl' + l" :value="l">{{ l }}</option>
        </select>
        <!-- v978：客户标签。下拉里带条数 —— 老板能从「哪些标签在用」反推
             「哪些标签该清掉」，不然标签只会越加越多。 -->
        <select v-model="tagFilter" class="input" aria-label="客户标签" @change="onFilterChange">
          <option value="">全部标签</option>
          <option v-for="t in allTagOptions" :key="'ftg' + t.name" :value="t.name">{{ t.name }}（{{ t.count }}）</option>
        </select>
        <!-- v978：所属连锁。两档合在一个下拉里：
             「只看连锁总部」= 有下级的那些；选具体名字 = 只看它下面的门店。 -->
        <select v-model="chainFilter" class="input" aria-label="所属连锁" @change="onFilterChange">
          <option value="">全部（含独立店）</option>
          <option value="__chain__">只看连锁总部</option>
          <option v-for="c in chainOptions" :key="'fch' + c.id" :value="String(c.id)">{{ c.name }} 的门店</option>
        </select>
      </div>

      <div class="cas-body">
        <!-- v977：左侧片区树。702 个客户靠一个下拉找不动，按片区收敛成 9 格。 -->
        <aside class="cas-tree" aria-label="片区">
          <div class="cas-tree-hd">片区</div>
          <button class="cas-tree-item" :class="{ on: !regionSel }" @click="pickRegion(null)">
            <span class="cas-tree-name">全部客户</span>
            <span class="cas-tree-n">{{ regionTreeTotal }}</span>
          </button>
          <button v-for="r in regionTree" :key="r.blank ? '__blank__' : r.region"
                  class="cas-tree-item" :class="{ on: isRegionOn(r), 'is-blank': r.blank }"
                  @click="pickRegion(r)">
            <span class="cas-tree-name">{{ r.blank ? '未分配片区' : r.region }}</span>
            <span class="cas-tree-n">{{ r.count }}</span>
          </button>
        </aside>

        <div class="cas-main">
          <!-- v977：勾选后的批量操作条。只在有选择时出现，不占常驻版面。 -->
          <div v-if="selIds.length" class="cas-batch">
            <span class="cas-batch-n">已选 <b>{{ selIds.length }}</b> 个客户</span>
            <template v-if="canDo('data', 'update')">
              <button class="btn btn-ghost btn-sm" @click="openBatch('region')">改片区</button>
              <button class="btn btn-ghost btn-sm" @click="openBatch('assigned_salesperson')">改业务员</button>
              <!-- v978：一次给一批门店挂上同一个连锁总部。
                   这是「客户层级」能落地的关键 —— 259 家连锁门店挨个开弹窗设上级，
                   没人会干；勾选 → 设连锁 → 一次挂完。 -->
              <button class="btn btn-ghost btn-sm" @click="openBatch('parent_id')">设连锁</button>
              <button class="btn btn-ghost btn-sm" @click="openBatch('disable')">停用</button>
              <button class="btn btn-ghost btn-sm" @click="openBatch('enable')">启用</button>
            </template>
            <button class="btn btn-ghost btn-sm" @click="clearSel">取消选择</button>
          </div>

          <!-- 列表视图（与地图视图二选一；筛选条与片区树两边共用） -->
          <template v-if="viewMode === 'list'">
          <Skeleton v-if="loading" />
          <div v-else-if="items.length" class="table-wrap freeze-list">
            <table class="tbl">
              <thead>
                <tr>
                  <th class="seq-th col-gear-th"><button class="col-cfg gear" @click.stop="openColMenu" title="列设置"><Icon name="settings" :size="16" /></button></th>
                  <th class="cas-sel-th">
                    <input type="checkbox" :checked="pageAllSel" :indeterminate.prop="pageSomeSel && !pageAllSel"
                           aria-label="全选本页" @change="toggleSelAll($event)">
                  </th>
                  <th class="cas-name-th">客户名称</th><th v-if="isVisible('channel')">业态</th><th v-if="isVisible('region')">片区</th><th v-if="isVisible('route')">配送线路</th><th>老板 / 电话</th>
                  <th v-if="isVisible('sales')">负责业务员</th><th class="num">应收余额</th><th v-if="isVisible('last')">最近下单</th><th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(c, i) in items" :key="c.id" :class="{ 'cas-off-row': isOff(c), 'cas-sel-row': isSel(c.id) }">
                  <td class="seq-cell"><span class="seq-num">{{ (page - 1) * pageSize + i + 1 }}</span></td>
                  <td class="cas-sel-td">
                    <input type="checkbox" :checked="isSel(c.id)" :aria-label="'选择 ' + c.name" @change="toggleSel(c.id)">
                  </td>
                  <td class="cas-name">
                    {{ c.name }}
                    <span v-if="isOff(c)" class="tag off cas-off-tag">已停用</span>
                    <span v-if="c.level" class="tag cas-level">{{ c.level }}</span>
                    <!-- v978：标签与所属连锁都挂在名称下面，**不单开列**。
                         为什么：表格容器只有 976px，再加一列 72px 就会横滚，
                         而横滚会把「最近下单」挤出视口（钉右的操作列还会盖住它）。
                         这两项都是"这家长什么样"的补充说明，跟名字放一起读最顺。 -->
                    <span v-if="c.parent_name || tagsOf(c).length" class="cas-meta-line">
                      <span v-if="c.parent_name" class="cas-chain-of">↳ {{ c.parent_name }}</span>
                      <span v-for="t in tagsOf(c).slice(0, 2)" :key="'tg' + t" class="cas-tagchip">{{ t }}</span>
                      <span v-if="tagsOf(c).length > 3" class="cas-tagmore"
                            :title="tagsOf(c).join('、')">+{{ tagsOf(c).length - 2 }}</span>
                    </span>
                  </td>
                  <td v-if="isVisible('channel')">{{ c.channel || '—' }}</td>
                  <td v-if="isVisible('region')">{{ c.region || '—' }}</td>
                  <td v-if="isVisible('route')">{{ c.delivery_route || '—' }}</td>
                  <td>
                    <span v-if="c.boss_name">{{ c.boss_name }}</span><span v-else class="cas-miss">未填</span>
                    <span v-if="c.boss_phone" class="cas-phone">{{ c.boss_phone }}</span>
                  </td>
                  <td v-if="isVisible('sales')">{{ c.assigned_salesperson || '—' }}</td>
                  <td class="num" :class="{ 'cas-ar': Number(c.ar_balance) > 0 }">
                    {{ Number(c.ar_balance) > 0 ? money(c.ar_balance) : '—' }}
                  </td>
                  <td v-if="isVisible('last')" class="cas-last">{{ fmtDate(c.last_order) }}</td>
                  <td class="cas-ops">
                    <!-- v335 按钮级门禁：编辑 = PUT /api/contacts/{id} ⇒ data/update
                         （弹窗里的「保存」不再重复判 —— 入口已藏就进不去） -->
                    <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="openEdit(c)">编辑</button>
                    <!-- v976：停用/启用同属 PUT ⇒ 同一个 data/update 判据。
                         停用是**可逆**动作，不做二次确认；不可逆的删除才做。 -->
                    <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm"
                            @click="toggleActive(c)">{{ isOff(c) ? '启用' : '停用' }}</button>
                    <!-- 删除 = DELETE /api/contacts/{id} ⇒ data/delete（中间件按方法推导动作） -->
                    <button v-if="canDo('data', 'delete')" class="btn btn-ghost btn-sm cas-del-btn"
                            @click="openDelete(c)">删除</button>
                  </td>
                </tr>
              </tbody>
              <!-- B-1（v1024）：表尾合计 —— **显「—」，不造数**。
                   🔴 本页是**服务端分页**（`/api/contacts?limit=20&offset=…`），后端只回
                      `{items, total}`，`total` 是**客户数**、不是应收余额合计。
                      前端把本页 20 行的应收余额加起来 = 全公司的 1/N，而界面写着「合计」——
                      这就是 v992 在三个单据列表修过的同款缺陷，库存页是漏网的一处。
                   🔴 也**不能**用「共 N 个客户」去推金额：客户数与应收额没有函数关系。
                   ⇒ 后端没有应收余额合计 ⇒ 按纪律显「—」并注明「合计待后端」。 -->
              <tfoot>
                <tr>
                  <td class="ft-lb" :colspan="sumColBefore">合计</td>
                  <td class="num">—</td>
                  <td :colspan="sumColAfter"></td>
                </tr>
              </tfoot>
            </table>
            <p class="cas-sum-note">合计暂缺：本页每页只显示 {{ pageSize }} 个客户，系统尚未提供「全部客户的应收余额合计」，故此处不显示合计（不代表应收为零）。</p>

            <div class="cas-pager" v-if="total > pageSize">
              <button class="btn btn-ghost btn-sm" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
              <span class="cas-pageinfo">第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 个客户</span>
              <button class="btn btn-ghost btn-sm" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
              <select v-model="pageSize" class="input cas-size" aria-label="每页显示条数" @change="onPageSizeChange">
                <option :value="20">20 / 页</option>
                <option :value="50">50 / 页</option>
                <option :value="100">100 / 页</option>
              </select>
            </div>
          </div>
          <!-- v767：空态分三层 —— 筛选无结果 / 有权限说「点右上角」/ 只读角色说「你没有这颗按钮」。
               「+ 新增客户」「导入」两颗都带 v-if="canDo('data','create')"，只读角色一颗也看不到。 -->
          <div v-else class="state-empty">
            <template v-if="hasFilter">没有匹配的客户，换个条件试试</template>
            <template v-else-if="canDo('data', 'create')">还没有客户档案 —— 点右上角「+ 新增客户」，或用「导入」批量录入</template>
            <template v-else>{{ noNewPermHint('+ 新增客户') }}</template>
          </div>
          </template>

          <!-- v979 地图视图：筛选条件复用同一份 filterParams（见 mapQuery） -->
          <CustomerMap v-else :query="mapQuery" />
        </div>
      </div>
      <ColMenuPanel ref="panel" :col-list="COLS" :is-visible="isVisible" :toggle-col="toggleCol" :reset-cols="resetCols" />
    </div>

    <!-- 新增 / 编辑客户（v691：骨架走公共 Modal；Esc/焦点陷阱/滚动锁/层级统一由组件负责） -->
    <CreditOverview :show="creditOpen" @close="creditOpen = false" />
    <ContactApprovals :show="approveOpen" @close="approveOpen = false"
                      @changed="onApprovalChanged" />

    <!-- ══ v990 全屏编辑页（舟谱形态：独立页 + 5 组页签 + 连续滚动 + 底部固定栏）══
         🔴 与下方 Modal 分支共用同一套表单状态（form/baseline/FORM_TABS/FIELD_META/saveForm），
            只有外层骨架不同。两处字段模板必须同步改（改一处记得改另一处）。
            字段区刻意用 v-show 而非 v-if —— 舟谱是「顶部页签 + 单页连续滚动」，
            但保留页签的显隐语义（点组只看一组），避免一次铺 41 个字段把老板淹没。 -->
    <ArchiveEditorShell v-if="isFullPage && formOpen" ref="shellRef"
      :title="editTarget ? '编辑客户' : '新增客户'" :tabs="FORM_TABS"
      v-model:tab="formTab" :columns="3" :dirty="formDirty" :saving="formSaving"
      :finish-mode="!!createdId"
      @back="goBackToList" @save="saveForm(false)" @save-add="saveForm(true)">
      <template #footer-extra>
        <button v-if="editTarget" class="btn btn-ghost" @click="openCustLog">日志</button>
      </template>

      <!-- 默认槽：字段渲染与下方弹窗版共用 curFields / formTab，逻辑一处、零重复。
           v-show 按当前页签显隐（壳提供页签条，这里负责内容）。 -->
      <p v-if="formTab === 'basic'" class="cas-tip">
        按业务分五组，点上面的分组切换。没改动的项目会<b>保持原样</b>，不会被动到。
      </p>
      <div class="cas-form" :class="{ 'cas-form-3': isFullPage }">
        <label v-for="k in curFields" :key="k" class="cas-f" :class="{ 'cas-f-full': FM(k).full }">
          <span>{{ FM(k).label }}<i v-if="FM(k).req">*</i><em v-if="FM(k).hint">{{ FM(k).hint }}</em></span>
          <select v-if="FM(k).options" v-model="form[k]" class="input">
            <option v-for="o in FM(k).options" :key="o.v" :value="o.v">{{ o.t }}</option>
          </select>
          <div v-else-if="FM(k).ro" class="cas-ro">{{ roText(k) }}</div>
          <textarea v-else-if="FM(k).area" v-model="form[k]" class="input cas-ta" :placeholder="FM(k).ph || ''"></textarea>
          <!-- 🔴 候选来源改自绘组件（原来靠 `<input :list>` 指向 4 个全局候选清单节点）。
               原有四支（options / ro / area / 兜底 input）的**顺序与条件一个没动**，
               新这一支只是插在最后那句兜底 `<input>` 之前：`FM(k).list` 只有 4 个字段有值，
               其余字段走不到这里、仍落到原来那个 `<input>` 上。
               `SuggestInput` 恒为 `type="text"` —— 这 4 个字段（业态/片区/负责业务员/配送线路）
               在 FIELD_META 里都没有 `type`，不存在 number/date 被改坏类型的情形。 -->
          <SuggestInput v-else-if="FM(k).list" v-model="form[k]" :options="optsForList(FM(k).list)"
                        :loading="optLoading" :load-error="optError"
                        :placeholder="FM(k).ph || ''" :list-label="FM(k).label + '候选'"
                        empty-text="档案里还没有这个候选，可直接输入"
                        error-text="候选读取失败，可直接输入" />
          <input v-else v-model="form[k]" class="input" :type="FM(k).type || 'text'"
                 :inputmode="FM(k).mode || null" :placeholder="FM(k).ph || ''">
        </label>
      </div>

      <div v-show="formTab === 'tag'" class="cas-tagpane">
        <div class="cas-tagpane-hd"><b>已选标签</b>
          <button type="button" class="btn btn-ghost btn-sm" @click="openTagMgr">管理标签</button></div>
        <div class="cas-tagpick">
          <span v-if="!formTags.length" class="cas-miss">还没有标签</span>
          <button v-for="tg in formTags" :key="'sel' + tg" type="button" class="cas-tagchip is-on"
                  :title="'移除 ' + tg" @click="toggleFormTag(tg)">{{ tg }}<i>×</i></button>
        </div>
        <div class="cas-tagadd">
          <select v-model="tagToAdd" class="input cas-tagsel" aria-label="选择要添加的标签">
            <option value="">选一个已有标签…</option>
            <option v-for="tg in tagsNotPicked" :key="'add' + tg.name" :value="tg.name">{{ tg.name }}</option>
          </select>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="!tagToAdd" @click="addFormTag">添加</button>
        </div>
      </div>

      <div v-show="formTab === 'biz'" class="cas-chainpane">
        <div class="cas-chainpane-hd"><b>所属连锁</b></div>
        <div v-if="!editTarget" class="cas-chainpane-empty">先保存客户，就能挂到所属连锁下面。</div>
        <div v-else-if="chainCurrent && !chainChanging" class="cas-chainrow">
          <span class="cas-chainname">{{ chainCurrent.name }}</span>
          <button type="button" class="btn btn-ghost btn-sm" @click="startChangeChain">换一个</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="clearChain">解除</button>
        </div>
        <input v-else-if="editTarget" v-model="chainKw" class="input" placeholder="搜客户名，选一个作为上级"
               @input="searchChain">
      </div>

      <div v-show="formTab === 'oper'" class="ct-attach">
        <div class="ct-attach-hd"><b>相关附件</b></div>
        <div v-if="!editTarget" class="ct-attach-empty">先保存客户，就能在这里上传证照照片。</div>
        <template v-else>
          <ul v-if="ctAttachments.length" class="ct-attach-list">
            <li v-for="a in ctAttachments" :key="a.id">
              <button type="button" class="ct-attach-name" @click="downloadCtAttachment(a)">{{ a.filename }}</button>
              <button type="button" class="ct-attach-del" :disabled="ctAttachBusy" @click="deleteCtAttachment(a)">删除</button>
            </li>
          </ul>
          <input ref="ctAttachInput" type="file" class="ct-attach-file" @change="uploadCtAttachment">
          <button type="button" class="btn btn-sm" :disabled="ctAttachBusy" @click="pickCtAttachFile">
            {{ ctAttachBusy ? '处理中…' : '上传附件' }}
          </button>
        </template>
      </div>

      <!-- 🔴 2026-12-12（P0）：这一行原来是 `v-show`，**必然崩**，不是边缘场景。
           `v-show` 不阻止渲染 —— 元素照旧创建，`:entity-id="editTarget.id"` 在渲染期就求值，
           而新增态 `editTarget` 是 null ⇒ `null.id` 抛 TypeError，整个 ArchiveEditorShell
           子树跟着进错误边界（真机：`页面出错了 / Cannot read properties of null (reading 'id')`）。
           而「新增客户」走的就是 `openAdd() → router.push('/archive/customers/new')`，
           `isFullPage` 正则命中 `/customers/new` ⇒ 这条路 100% 崩。
           改成 `v-if`：条件同一条（切到自定义字段页签且已保存过），但**不渲染就不求值**。
           代价是切页签时才挂载、切走卸载，多一次字段读取 —— 比整页崩可接受得多。
           下方 Modal 版（第 514 行区）本来就是 `v-if="editTarget"`，改完两处一致。
           ⚠️ 这个 bug 来自 4c44cf31b（2026-11-27 全屏编辑壳迁移），本轮之前就有，
              防复发见 tests/archive-null-safe.contract.mjs。 -->
      <CustomFieldsPanel v-if="formTab === 'settle' && editTarget" module="customers"
                         :entity-id="editTarget.id" title="客户自定义字段" />
    </ArchiveEditorShell>

    <!-- 非全屏态：原弹窗（列表页里点「更多」等入口仍可能用到）。 -->
    <Modal v-if="!isFullPage" guard-close :show="formOpen" :width="880" :title="editTarget ? '编辑客户' : '新增客户'"
           @close="formOpen = false">
      <p class="cas-tip">
        按业务分五组，点上面的分组切换。字段多但一屏只看一组，不会乱。
        <template v-if="editTarget">没改动的项目会<b>保持原样</b>，不会被动到。</template>
      </p>

      <!-- v974：五组分组（对齐舟谱档案的五组页签）。表单由 FIELD_META 元数据渲染，
           不再手写每个格子 —— 加字段只改一处（见 1.0 口径表「元数据驱动」）。
           🔴 `contacts.channel` 这一列装的其实是**业态**（20店/零食系统/便利店…），
              label 必须叫「业态」—— 叫「渠道」会和「渠道与价格」模块那个渠道撞名。 -->
      <div class="cas-tabs" role="tablist">
        <button v-for="t in FORM_TABS" :key="t.key" class="cas-tab" role="tab"
                :class="{ on: formTab === t.key }" :aria-selected="formTab === t.key"
                @click="formTab = t.key">{{ t.label }}</button>
      </div>

      <div class="cas-form">
        <label v-for="k in curFields" :key="k" class="cas-f"
               :class="{ 'cas-f-full': FM(k).full }">
          <span>
            {{ FM(k).label }}<i v-if="FM(k).req">*</i>
            <em v-if="FM(k).hint">{{ FM(k).hint }}</em>
          </span>
          <select v-if="FM(k).options" v-model="form[k]" class="input">
            <option v-for="o in FM(k).options" :key="o.v" :value="o.v">{{ o.t }}</option>
          </select>
          <!-- 只读字段用一块纯展示的底色格子，不用 disabled input：
               `price_level` 库里存的是 `retail` 这种内部枚举，直接显示会漏英文；
               这里走 roText() 转中文，且**不参与提交**（见 RO_FIELDS）。 -->
          <div v-else-if="FM(k).ro" class="cas-ro">{{ roText(k) }}</div>
          <textarea v-else-if="FM(k).area" v-model="form[k]" class="input cas-ta"
                    :placeholder="FM(k).ph || ''"></textarea>
          <!-- 同上（全屏编辑页这一份字段模板）：候选走自绘组件，插在原 `<input v-else>` 之前 -->
          <SuggestInput v-else-if="FM(k).list" v-model="form[k]" :options="optsForList(FM(k).list)"
                        :loading="optLoading" :load-error="optError"
                        :placeholder="FM(k).ph || ''" :list-label="FM(k).label + '候选'"
                        empty-text="档案里还没有这个候选，可直接输入"
                        error-text="候选读取失败，可直接输入" />
          <input v-else v-model="form[k]" class="input"
                 :type="FM(k).type || 'text'" :inputmode="FM(k).mode || null"
                 :placeholder="FM(k).ph || ''">
        </label>
      </div>

      <!-- v978：客户标签。原来这里是「标签一/二/三」三个自由文本框 ——
           打得进、但**筛不出来**（手打三种写法就变成三个标签）。现在是一个多选 + 字典。 -->
      <div v-if="formTab === 'tag'" class="cas-tagpane">
        <div class="cas-tagpane-hd">
          <b>已选标签</b>
          <button type="button" class="btn btn-ghost btn-sm" @click="openTagMgr">管理标签</button>
        </div>
        <p class="cas-tip">
          标签是你自己定的维度（冰柜投放 / 账期客户 / 竞品双开…），一家店可以打多个。
          打完之后在列表「更多筛选 › 客户标签」里能一次筛出来。
        </p>
        <!-- 新建态也能打标：`contacts.tags` 是 `contact_create` 白名单里的列，
             不像附件需要先有 id 才能上传。 -->
        <div class="cas-tagpick">
          <span v-if="!formTags.length" class="cas-miss">还没有标签</span>
          <button v-for="t in formTags" :key="'sel' + t" type="button" class="cas-tagchip is-on"
                  :title="'移除 ' + t" @click="toggleFormTag(t)">{{ t }}<i>×</i></button>
        </div>
        <div class="cas-tagadd">
          <select v-model="tagToAdd" class="input cas-tagsel" aria-label="选择要添加的标签">
            <option value="">选一个已有标签…</option>
            <option v-for="t in tagsNotPicked" :key="'add' + t.name" :value="t.name">{{ t.name }}</option>
          </select>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="!tagToAdd" @click="addFormTag">添加</button>
          <span class="cas-tagadd-or">或新建</span>
          <input v-model="newTagName" class="input cas-tagnew" placeholder="标签名（如 冰柜投放）"
                 maxlength="12" @keyup.enter.prevent="createTagInline">
          <button type="button" class="btn btn-ghost btn-sm" :disabled="!newTagName.trim()" @click="createTagInline">建好并添加</button>
        </div>
        <p class="cas-tip cas-tagpane-note">标签名最多 12 个字；一家店最多打 12 个。</p>
      </div>

      <!-- v978：所属连锁。放在「业务信息」页签底部 —— 它和片区/业务员一样是分类属性，
           不该占「基本信息」的位置（那里是这家店自己是谁）。 -->
      <div v-if="formTab === 'biz'" class="cas-chainpane">
        <div class="cas-chainpane-hd">
          <b>所属连锁</b>
          <span class="cas-chainpane-sub">挂在哪个连锁总部下面；独立门店留空即可</span>
        </div>
        <!-- 新建态没有 id，挂不上：明说「先保存」，不画一个点了必然失败的按钮
             （与附件同一处理口径）。 -->
        <div v-if="!editTarget" class="cas-chainpane-empty">先保存客户，就能挂到所属连锁下面。</div>
        <template v-else>
          <div v-if="chainCurrent && !chainChanging" class="cas-chainrow">
            <span class="cas-chainname">{{ chainCurrent.name }}</span>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="chainBusy" @click="startChangeChain">换一个</button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="chainBusy" @click="clearChain">解除</button>
          </div>
          <div v-else class="cas-chainsearch">
            <div v-if="chainChanging" class="cas-chainrow">
              <span class="cas-chainpane-sub">换成哪个连锁？</span>
              <button type="button" class="btn btn-ghost btn-sm" @click="chainChanging = false">取消更换</button>
            </div>
            <input v-model="chainKw" class="input" placeholder="搜客户名，选一个作为上级（如 好想来）"
                   @input="searchChain">
            <ul v-if="chainHits.length" class="cas-chainhits">
              <li v-for="h in chainHits" :key="h.id">
                <button type="button" @click="setChain(h)">
                  {{ h.name }}<em v-if="h.region">{{ h.region }}</em>
                </button>
              </li>
            </ul>
            <p v-else-if="chainKw.trim() && !chainSearching" class="cas-miss">
              没搜到。可以先去建一个「XX 总部」的客户，再回来挂。
            </p>
          </div>
          <div v-if="chainChildren.length" class="cas-children">
            <div class="cas-children-hd">下辖 {{ chainChildren.length }} 家门店</div>
            <ul>
              <li v-for="k in chainChildren" :key="'ch' + k.id">
                <span class="cas-children-name">{{ k.name }}</span>
                <em>{{ k.region || '未分片区' }}</em>
                <span v-if="Number(k.is_active) === 0" class="tag off">已停用</span>
              </li>
            </ul>
          </div>
        </template>
      </div>

      <!-- v975：客户附件。位置照着舟谱 —— **嵌在「经营信息」页签最下面、紧挨证照字段**，
           不做成独立模块。填完「食品经营许可证号」往下一眼就是传图入口；
           做成另开一个「附件管理」页面的话，老板根本想不到去那里传。
           只在经营信息页签显示：附件跟证照是一件事，挂在「基本信息」下面会被当装饰。 -->
      <div v-if="formTab === 'oper'" class="ct-attach">
        <div class="ct-attach-hd">
          <b>相关附件</b>
          <span class="ct-attach-sub">
            营业执照、食品经营许可证、门店照片等；单个不超过 {{ ctAttachMaxMb }}MB
          </span>
        </div>
        <!-- 新建态还没有 id：明说「先保存」，不画一个点了必然失败的按钮 -->
        <div v-if="!editTarget" class="ct-attach-empty">先保存客户，就能在这里上传证照照片。</div>
        <template v-else>
          <div v-if="ctAttachLoading" class="ct-attach-empty">加载中…</div>
          <div v-else-if="!ctAttachments.length" class="ct-attach-empty">还没有附件。</div>
          <ul v-else class="ct-attach-list">
            <li v-for="a in ctAttachments" :key="a.id">
              <button type="button" class="ct-attach-name" :title="'下载 ' + a.filename"
                      @click="downloadCtAttachment(a)">{{ a.filename }}</button>
              <span class="ct-attach-meta">{{ fmtAttachDate(a) }}</span>
              <button type="button" class="ct-attach-del" :disabled="ctAttachBusy"
                      @click="deleteCtAttachment(a)">删除</button>
            </li>
          </ul>
          <div class="ct-attach-actions">
            <!-- 用模板 ref 触发的原生 file input：本页已有「导入客户」的 file input，
                 用 querySelector 会选错那个 -->
            <input ref="ctAttachInput" type="file" class="ct-attach-file" @change="uploadCtAttachment">
            <button type="button" class="btn btn-sm" :disabled="ctAttachBusy" @click="pickCtAttachFile">
              {{ ctAttachBusy ? '处理中…' : '上传附件' }}
            </button>
            <span v-if="ctAttachHint" class="ct-attach-hint">{{ ctAttachHint }}</span>
          </div>
        </template>
      </div>

      <!-- v983（S5）：客户自定义字段（定义在「档案管理 › 自定义字段」维护）。
           只在编辑已有客户时出现 —— 新增时还没有 id，值无处可挂。 -->
      <CustomFieldsPanel v-if="editTarget" module="customers"
                         :entity-id="editTarget.id" title="客户自定义字段" />

      <template #footer>
        <!-- v945：日志按钮仅在编辑已有客户时出现（新增客户还没有改动可查） -->
        <button v-if="editTarget" class="btn btn-ghost" @click="openCustLog">日志</button>
        <button class="btn btn-ghost" @click="formOpen = false">取消</button>
        <!-- 刚新建成功时主按钮变「完成」：此时客户已经存下来了，再点「保存」只会
             提示"没有改动"，改成一个明确的收尾动作。 -->
        <button v-if="createdId" class="btn btn-primary" @click="formOpen = false">完成</button>
        <template v-else>
          <!-- v977：保存并新增 —— 录 20 家客户时不必开 20 次弹窗。
               只在「新建态」出现；存成功后按钮变「完成」，不会误建重名第二家。 -->
          <button v-if="!editTarget" class="btn btn-ghost" :disabled="formSaving" @click="saveForm(true)">保存并新增</button>
          <button class="btn btn-primary" :disabled="formSaving" @click="saveForm(false)">{{ formSaving ? '保存中…' : '保存' }}</button>
        </template>
      </template>
    </Modal>

    <!-- v945：该客户的修改记录（字段级留痕，与商品档案「修改记录」同源） -->
    <ChangeLogDialog :show="custLogOpen" :rows="custLogRows" :loading="custLogLoading"
                     :empty-text="`「${custLogName}」还没有修改记录`" @close="custLogOpen = false"/>

    <!-- 导入客户（Excel） -->
    <Modal guard-close :show="impOpen" :width="560" title="导入客户（Excel）" @close="impOpen = false">
      <p v-if="impStep === 'pick'" class="cas-tip">
        下载模板 → 按列填写 → 选文件自动识别列。同名同类型的客户<b>不会重复建</b>（会被跳过并逐条点名）。
      </p>
      <div class="cas-imp-row">
        <button class="btn btn-ghost" @click="downloadTpl">下载模板</button>
        <label class="btn btn-ghost cas-file-btn">
          选择文件
          <input type="file" accept=".xlsx,.xls,.csv" style="display:none" @change="onImpFile">
        </label>
        <span v-if="impFileName" class="cas-fname">{{ impFileName }}</span>
        <button v-if="impStep === 'pick'" class="btn btn-primary" :disabled="!impFile || impSaving" @click="previewImport">{{ impSaving ? '识别中…' : '下一步' }}</button>
      </div>
      <template v-if="impStep === 'map'">
        <p class="cas-tip">核对「识别为」这一列 —— 认错了就在下拉里改；标「不导入」的列不会进来。</p>
        <ImportMapping v-model="impMapping" :suggestions="impSuggestions" :field-options="impFieldOptions"
                       :memory="impMemory" v-model:incremental="impInc" />
      </template>
      <ImportReceipt :result="impResult" @undone="loadList()" />
      <template #footer>
        <template v-if="impStep === 'map'">
          <button class="btn btn-ghost" :disabled="impSaving" @click="impStep = 'pick'">返回</button>
          <button class="btn btn-primary" :disabled="impSaving" @click="doImport">{{ impSaving ? '导入中…' : '确认导入' }}</button>
        </template>
        <button v-else class="btn btn-primary" @click="impOpen = false">关闭</button>
      </template>
    </Modal>

    <!-- 未连接提醒 -->
    <Modal guard-close :show="remindOpen" :width="560" title="尚未连接 ERP" @close="remindOpen = false">
      <p class="cas-tip">「同步」需要先把你的 ERP（畅捷通 / 金蝶）接入 Hergent。</p>
      <p class="cas-tip">请前往 <b>AI 引擎 › 连接器</b> 完成授权连接后，再来点「同步」。</p>
      <p class="cas-tip">还没接 ERP 也没关系 —— 用上面的「+ 新增客户」或「导入」先把客户录进来。</p>
      <template #footer>
        <button class="btn btn-ghost" @click="remindOpen = false">知道了</button>
        <button class="btn btn-primary" @click="goConnect">去 AI 引擎</button>
      </template>
    </Modal>

    <!-- v976：删除客户。先体检再动手 —— 有单据就拦下来并引导改停用，
         而不是"点一下就没了"或者"点了提示失败但不说为什么"。 -->
    <Modal :show="delOpen" :width="520" title="删除客户" @close="closeDelete">
      <div v-if="delLoading" class="cas-del-loading">
        <span class="cas-del-spin"></span>
        正在检查这家客户有没有业务单据…
      </div>

      <template v-else-if="delBlockers.length">
        <p class="cas-del-lead">
          「{{ delTarget && delTarget.name }}」<b>不能删除</b> —— 它还有这些业务单据：
        </p>
        <ul class="cas-del-list">
          <li v-for="b in delBlockers" :key="b.table">
            <b>{{ b.label }}</b>
            <span v-if="b.count > 0">{{ b.count }} 条</span>
            <span v-else>有引用</span>
          </li>
        </ul>
        <p class="cas-del-hint">
          客户一删，这些单据就查不出是谁的了（金额对不上、对账断链）。<br>
          建议改用<b>停用</b>：不再出现在日常列表里，历史单据与应收全部保留。
        </p>
      </template>

      <template v-else>
        <p class="cas-del-lead">
          确定删除「{{ delTarget && delTarget.name }}」？<b>删除后不可恢复。</b>
        </p>
        <div v-if="delCascade.length" class="cas-del-cascade">
          <span class="cas-del-cascade-hd">会一并清除：</span>
          <span v-for="x in delCascade" :key="x.table" class="tag warn">{{ x.label }} {{ x.count }} 条</span>
        </div>
        <p class="cas-del-hint">如果只是这家店关门了、以后还会来往，用<b>停用</b>更合适。</p>
      </template>

      <template #footer>
        <button class="btn btn-ghost" :disabled="delBusy" @click="closeDelete">取消</button>
        <button v-if="!delLoading && delBlockers.length && canDo('data', 'update')"
                class="btn btn-primary" @click="blockedToDisable">改为停用</button>
        <button v-else-if="!delLoading && !delBlockers.length"
                class="btn btn-danger" :disabled="delBusy" @click="doDelete">
          {{ delBusy ? '删除中…' : '确认删除' }}
        </button>
      </template>
    </Modal>

    <!-- v977：批量修改。勾选 → 一次改 30 家（换业务员不再点 700 次）。
         只给「分类属性」的 4 个动作，不给改客户名/电话 —— 见 contacts.py CONTACT_BATCH_FIELDS。 -->
    <Modal :show="batchOpen" :width="480" :title="batchTitle" @close="batchOpen = false">
      <p class="cas-tip">{{ batchLead }}</p>
      <!-- v978：批量设连锁要「选一个客户」，不是「填一段文字」——
           上级必须是库里真实存在的客户（后端会校验），所以这里给搜索结果。
           也不能手填 id：老板记不住 2995 是哪家。 -->
      <div v-if="batchField === 'parent_id'" class="cas-batch-field">
        <div v-if="batchChain" class="cas-chainrow">
          <span class="cas-chainname">{{ batchChain.name }}</span>
          <button type="button" class="btn btn-ghost btn-sm" @click="batchChain = null">换一个</button>
        </div>
        <template v-else>
          <input v-model="batchChainKw" class="input" placeholder="搜客户名，选中它作为这些门店的上级"
                 @input="searchBatchChain">
          <ul v-if="batchChainHits.length" class="cas-chainhits">
            <li v-for="h in batchChainHits" :key="'bh' + h.id">
              <button type="button" @click="pickBatchChain(h)">
                {{ h.name }}<em v-if="h.region">{{ h.region }}</em>
              </button>
            </li>
          </ul>
        </template>
      </div>
      <div v-else-if="batchNeedsValue" class="cas-batch-field">
        <!-- 候选跟着 `batchField` 走：切「片区」给片区档案，切「业务员」给业务员档案。
             原来靠 `:list="..."` 在两个全局 datalist 之间切换，现在直接换 `:options`。 -->
        <SuggestInput v-model="batchValue"
                      :options="batchField === 'region' ? regionOptions : salesOptions"
                      :loading="optLoading" :load-error="optError"
                      :placeholder="batchField === 'region' ? '如 樊城（可手填新片区）' : '选已有业务员，或手填姓名'"
                      :list-label="batchField === 'region' ? '片区候选' : '业务员候选'"
                      empty-text="档案里还没有这个候选，可直接输入"
                      error-text="候选读取失败，可直接输入" />
      </div>
      <p class="cas-tip">
        每个客户<b>各记一条修改记录</b>，事后能查到是谁、什么时候改的。
      </p>
      <template #footer>
        <button class="btn btn-ghost" :disabled="batchBusy" @click="batchOpen = false">取消</button>
        <button class="btn btn-primary"
                :disabled="batchBusy || (batchField === 'parent_id' ? !batchChain : (batchNeedsValue && !batchValue.trim()))"
                @click="doBatch">{{ batchBusy ? '处理中…' : '确认修改' }}</button>
      </template>
    </Modal>

    <!-- v978：标签管理。老板自己加维度的入口 —— 不该让他为了加一个「冰柜投放」
         去求开发改代码（这正是这个模块存在的理由）。 -->
    <Modal :show="tagMgrOpen" :width="560" title="管理客户标签" @close="tagMgrOpen = false">
      <p class="cas-tip">
        标签是给客户打的自由维度。<b>和「业态」不是一回事</b> ——
        业态（便利店/零食系统）只有一档、在业务信息里填；标签可以打多个。
      </p>
      <div class="cas-tagmgr-add">
        <input v-model="mgrNewName" class="input" placeholder="新标签名，如 冰柜投放" maxlength="12"
               @keyup.enter.prevent="mgrCreate">
        <button v-if="canDo('data', 'update')" class="btn btn-primary btn-sm"
                :disabled="!mgrNewName.trim() || mgrBusy" @click="mgrCreate">新建</button>
      </div>
      <div v-if="mgrLoading" class="ct-attach-empty">加载中…</div>
      <ul v-else class="cas-tagmgr-list">
        <li v-for="t in allTagOptions" :key="'mg' + t.name">
          <template v-if="mgrEditId === t.id">
            <input v-model="mgrEditName" class="input cas-tagmgr-edit" maxlength="12"
                   @keyup.enter.prevent="mgrSave(t)">
            <button class="btn btn-ghost btn-sm" @click="mgrSave(t)">保存</button>
            <button class="btn btn-ghost btn-sm" @click="mgrEditId = -1">取消</button>
          </template>
          <template v-else>
            <span class="cas-tagchip">{{ t.name }}</span>
            <em class="cas-tagmgr-n">{{ t.count }} 家</em>
            <span v-if="t.loose" class="cas-tagmgr-loose" title="库里有客户打了这个标，但字典里没有它（多半是 Excel 导入带进来的）">未登记</span>
            <button v-if="!t.loose && canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="mgrStartEdit(t)">改名</button>
            <button v-if="t.loose && canDo('data', 'update')" class="btn btn-ghost btn-sm" @click="mgrAdopt(t)">登记进字典</button>
            <button v-if="!t.loose && canDo('data', 'delete')" class="btn btn-ghost btn-sm cas-del-btn"
                    :disabled="mgrBusy" @click="mgrRemove(t)">删除</button>
          </template>
        </li>
        <li v-if="!allTagOptions.length" class="cas-miss">还没有标签，上面新建一个。</li>
      </ul>
      <template #footer>
        <button class="btn btn-primary" @click="tagMgrOpen = false">关闭</button>
      </template>
    </Modal>

    <!-- 🔴 2026-12-12：这里原有 4 个原生候选清单节点（`datalist`：业态 / 片区 / 业务员 /
         配送线路），已全部并入 `SuggestInput`（自绘候选）。删掉的原因见组件头注释：
         原生候选的过滤是浏览器固有行为（框里已有值时只剩一条），且面板是浏览器私有 UI、
         本仓主题令牌够不到 ⇒ 浅色主题下按系统深色渲染成黑底。
         候选池现在由 `optsForList(FM(k).list)` 与「批量修改」那处直接传入。 -->
  </div>
</template>

<script setup>
import Skeleton from '../components/Skeleton.vue'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import ChangeLogDialog from '../components/ChangeLogDialog.vue'
import LicenseExpiryAlert from '../components/LicenseExpiryAlert.vue'
// v979：客户分布地图（阶段三 3.4）。底图腾讯 GL JS，key 由后端下发，不进源码。
import CustomerMap from '../components/customer/CustomerMap.vue'
/* v980（阶段四）：敏感字段变更审批面板。信用额度/账期/结算方式改走审批。 */
import ContactApprovals from '../components/customer/ContactApprovals.vue'
/* S1.3（阶段四）：信用管控查看入口（只读汇总，零新建表）。 */
import CreditOverview from '../components/customer/CreditOverview.vue'
// v983（S5）：自定义字段面板（与商品/供应商三类共用同一个组件）
import CustomFieldsPanel from '../components/CustomFieldsPanel.vue'
/* 2026-12-12：业态 / 片区 / 负责业务员 / 配送线路四个字段的候选原本靠浏览器原生候选清单，
   现改用自绘候选输入框（聚焦即全量、不被框内既有值过滤；面板配色跟随本仓令牌）。
   「批量修改」那一处的候选也跟着 `batchField` 走同一个组件。 */
import SuggestInput from '../components/SuggestInput.vue'
import { useColSettings } from '../composables/useColSettings.js'
import ColMenuPanel from '../components/ColMenuPanel.vue'
import ImportMapping from '../components/ImportMapping.vue'
import ImportReceipt from '../components/ImportReceipt.vue'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
/* v990：全屏编辑壳（对标舟谱「编辑=独立全屏标签页」）。只替换表单外层骨架，
   字段/校验/diff/审批/附件逻辑一行不动 —— 降低这次形态改造的风险面。 */
import ArchiveEditorShell from '../components/archive/ArchiveEditorShell.vue'
/* v977：导出 xlsx。与商品档案同一套做法（前端生成，不走后端导出接口）——
   后端加一个 xlsx 依赖 + 一个接口，只为了拼同一份中文表头，不划算。 */
import * as XLSX from 'xlsx'
import { api, apiBlob } from '../api/client'
import { importApi } from '../api/modules'
import { toast, canDo, confirm } from '../store'
import { noNewPermHint } from '../utils/permHint.js'
/* v291：页内跳转入口同判据（见 goConnect）。 */

/* 🔴 列设置（齿轮）：替换「序号」表头，可选列默认全开，核心列恒显。 */
const COLS = [
  { key: 'channel', label: '业态', core: false },
  { key: 'region', label: '片区', core: false },
  // 「配送线路」在生产 702 条客户里**一条都没填**（v977 只读实测：0/702），
  // 却在表里占着 ~90px 显示整列「—」。默认收起，需要时在列设置里打开即可 ——
  // 收紧列宽不等于删数据，字段仍在库里、表单里也还能填。
  { key: 'route', label: '配送线路', core: false, def: false },
  { key: 'sales', label: '负责业务员', core: false },
  { key: 'last', label: '最近下单', core: false },
]
const { isVisible, toggleCol, resetCols } = useColSettings('CUSTOMER-ARCHIVE', COLS)
const panel = ref(null)
function openColMenu (e) { if (panel.value) panel.value.open(e) }

/* B-1（v1024）：表尾合计的列跨度。
   🔴 表头列是**动态**的（列设置可增减 4 个可选列），所以合计行不能用写死的 colspan，
      否则一旦用户在列设置里改了列，合计行就会与表体错位、把数字摆到别的列下面。 */
const sumColBefore = computed(() =>
  4 + (isVisible('channel') ? 1 : 0) + (isVisible('region') ? 1 : 0)
    + (isVisible('route') ? 1 : 0) + (isVisible('sales') ? 1 : 0))
const sumColAfter = computed(() => 1 + (isVisible('last') ? 1 : 0))

/* v291：页内跳转入口同判据。v768：收敛到 useGoPage（唯一实现 + 页名反查）。 */
import { useGoPage } from '../utils/useGoPage'

const goNav = useGoPage()

/* ---- 列表 ---- */
const items = ref([])
const total = ref(null)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
/* v979：列表 / 地图 双视图。默认列表 —— 地图是「看一眼分布」的辅助视角，
   不是日常维护入口（改片区/批量操作都在列表里）。 */
const viewMode = ref('list')
const keyword = ref('')
const bizFilter = ref('')
/* v977：停用口径从「显示已停用」复选框升级为三态下拉。
   `statusFilter`：'' = 只看在用（日常口径，后端默认）｜inactive = 只看已停用｜all = 全部。
   🔴 这不是"锦上添花"：后端 `_contact_where` 默认恒带 `c.is_active=1`，
      不给「已停用」这一档，老板停掉一家店之后**再也找不回来**（v976 的教训）。 */
const statusFilter = ref('')
/* 创建时间快捷（预设交给后端算，避免浏览器时区把「今天」算成昨天） */
const createdFilter = ref('')
/* 深筛（折叠在「更多筛选」里，默认不占版面） */
const salesFilter = ref('')
const levelFilter = ref('')
const moreOpen = ref(false)
const totalPages = computed(() => Math.max(1, Math.ceil((total.value || 0) / pageSize.value)))

/* ---- v978：客户标签 ----
   数据三处：
     ① `tagDict`    = 字典（`tag_definitions` tag_type='contact'）+ 每个标签的客户数；
     ② `tagLoose`   = 库里已用但字典里没有的标签（Excel 导入带进来的历史值）——
        **必须一起进筛选下拉**：只列字典的话，按这些标签是能筛出客户的，
        但下拉里看不见 ⇒ 老板会以为筛选坏了；
     ③ `formTags`   = 正在编辑的这家店的标签（数组，提交时拼成逗号分隔）。 */
const tagDict = ref([])
const tagLoose = ref([])
const allTagOptions = computed(() => [
  ...tagDict.value.map(t => ({ ...t, count: Number(t.count) || 0 })),
  ...tagLoose.value.map(t => ({ ...t, count: Number(t.count) || 0 })),
])
const tagFilter = ref('')
const formTags = ref([])
const tagToAdd = ref('')
const newTagName = ref('')
const tagsNotPicked = computed(() =>
  allTagOptions.value.filter(t => !formTags.value.includes(t.name)))

/* 列表行里的标签：`contacts.tags` 是逗号分隔文本 → 数组（空=[]）。 */
function tagsOf(c) {
  const s = String((c && c.tags) || '').trim()
  if (!s) return []
  return s.split(',').map(x => x.trim()).filter(Boolean)
}

/* ---- v978：所属连锁 ----
   `chainFilter`：'' = 不筛｜'__chain__' = 只看连锁总部（有下级的）｜'<id>' = 看该总部的门店 */
const chainFilter = ref('')
const chainOptions = ref([])
const chainCurrent = ref(null)     // 正在编辑的客户当前的上级 {id,name}
const chainChildren = ref([])      // 正在编辑的客户的下级门店
const chainKw = ref('')
const chainHits = ref([])
const chainSearching = ref(false)
const chainBusy = ref(false)
/* 「换一个」的中间态：只改界面、不写库 —— 直接清空 chainCurrent 会让界面看起来
   "没有上级了"，而库里其实还挂着；用户中途退出就变成"以为改了、其实没改"。 */
const chainChanging = ref(false)
const batchChain = ref(null)
const batchChainKw = ref('')
const batchChainHits = ref([])

/* ---- v978：标签管理弹窗 ---- */
const tagMgrOpen = ref(false)
const mgrLoading = ref(false)
const mgrBusy = ref(false)
const mgrNewName = ref('')
const mgrEditId = ref(-1)
const mgrEditName = ref('')

/* v977：左侧片区树。数据来自 `/api/contacts/region-tree`（按 region 现分组，
   不建字典表 —— 老板在表单里手填一个新片区，树上就该立刻多一格）。 */
const regionTree = ref([])
const regionTreeTotal = ref(0)
/* null = 全部；{ region, blank } = 选中某个片区 / 未分配 */
const regionSel = ref(null)
const exporting = ref(false)

/* ---- 批量选择（v977）----
   选择**只存在内存**、翻页即清：跨页选择要处理"第 2 页里删了 1 行"这类失配，
   而真实场景是"当前这 20 家换业务员" —— 不值得为跨页付这份复杂度。 */
const selIds = ref([])
const pageAllSel = computed(() => items.value.length > 0 && selIds.value.length === items.value.length)
const pageSomeSel = computed(() => selIds.value.length > 0 && !pageAllSel.value)

/* ---- 表单的「已有值」候选 ---- */
const bizOptions = ref([])
const regionOptions = ref([])
const salesOptions = ref([])
const routeOptions = ref([])
const levelOptions = ref([])
/* 候选读取中 / 读取失败：与「档案里确实还没有这个值」分开说（处置完全不同：
   前者重试、后者去建字典）。原来挂 datalist 时说不出这个区别。 */
const optLoading = ref(false)
const optError = ref(false)

/** FIELD_META 里的 `list` 标识 → 对应候选池。
 *  🔴 只认 FIELD_META 现在真在用的这 4 个 id，**不泛化**：多写一个兼容分支就等于
 *     默许以后有人往 FIELD_META 里塞新的 datalist id（那正是本轮要清掉的东西）。
 *     认不出的 id 返回空数组 ⇒ 面板显示「暂无可选项，可直接输入」，自由输入照旧。 */
function optsForList (id) {
  if (id === 'cas-biz-list') return bizOptions.value
  if (id === 'cas-region-list') return regionOptions.value
  if (id === 'cas-emp-list') return salesOptions.value
  if (id === 'cas-route-list') return routeOptions.value
  return []
}

/* ---- ERP 同步 ---- */
const chanjetLinked = ref(false)
const kingdeeLinked = ref(false)
const syncBusy = ref(false)
const remindOpen = ref(false)
const connState = computed(() => (chanjetLinked.value || kingdeeLinked.value) ? 'linked' : 'unlinked')
const connLabel = computed(() => {
  if (chanjetLinked.value && kingdeeLinked.value) return '畅捷通 + 金蝶 已连接'
  if (chanjetLinked.value) return '畅捷通 已连接'
  if (kingdeeLinked.value) return '金蝶 已连接'
  return '未连接 ERP'
})

/* ---- 新增 / 编辑 ---- */
/* 五组分组：与舟谱档案的五组页签同名同序，老板在两边看到的是同一套说法。
   字段清单只在这里写一次 —— 校验 / diff / 新建三条路都从 FORM_TABS 派生。 */
const FORM_TABS = [
  { key: 'basic', label: '基本信息', fields: [
    'name', 'mnemonic', 'code', 'boss_name', 'boss_phone', 'phone',
    'store_status', 'address', 'note',
  ] },
  { key: 'biz', label: '业务信息', fields: [
    'channel', 'region', 'level', 'price_level', 'cooperation_depth',
    'assigned_salesperson', 'delivery_route',
  ] },
  { key: 'oper', label: '经营信息', fields: [
    'enterprise_reg_no', 'food_license_no', 'business_no', 'license_name',
    'store_area', 'business_format', 'store_equipment', 'employee_count',
    'pos_usage', 'refrigerator_count',
  ] },
  { key: 'settle', label: '结算关系', fields: [
    'settlement_method', 'credit_days', 'credit_limit', 'auto_writeoff',
    'license_type', 'license_expiry',
  ] },
  { key: 'tag', label: '客户标签', fields: [] },
]
/* 🔴 v978：原来的「自定义标签」页签是三个自由文本框（标签一/二/三），
   问题不是"不够用"，是**打了标但筛不出来** —— 老板手打「冰柜」「已投冰柜」
   「投冰柜」三种写法，按哪个筛都只出来一部分人。
   现在改成「一个多选控件 + 一张老板自己维护的字典」（`contacts.tags` 存逗号分隔）。
   那三列（`custom_label1-3`）在后端白名单里**仍然保留**（旧数据不丢），只是不再渲染。 */

/* 字段元数据：label / 必填 / 占位 / 候选列表 / 枚举 / 只读，全在这里。
   加一个字段 = 这里加一行 + FORM_TABS 里挂上去 + 确认后端白名单有它（三处，缺一不可）。 */
const FIELD_META = {
  /* 基本信息 */
  name: { label: '客户名称', req: true, ph: '必填，如「XX 超市」' },
  mnemonic: { label: '助记码', hint: '快速搜索用', ph: '如 XXCS' },
  code: { label: '客户编码', hint: '留空即可', ph: '一般不填' },
  boss_name: { label: '老板姓名', ph: '如 张老板' },
  boss_phone: { label: '老板电话', ph: '门店老板的手机号' },
  phone: { label: '备用电话', hint: '备用号', ph: '一般不填' },
  /* `store_status` 是「门店营业状态」（正常/停业/装修），与「启用停用」是两件事 ——
     停业装修的店仍然是我们的客户，不该被当成"停用客户"藏起来。 */
  store_status: { label: '门店状态', options: [
    { v: '正常', t: '正常' }, { v: '停业', t: '停业' }, { v: '装修中', t: '装修中' },
  ] },
  address: { label: '地址', full: true, ph: '门店地址' },
  note: { label: '备注', hint: '结算约定也写这里', full: true, area: true, ph: '如 月结 / 送二结一' },
  /* 业务信息 */
  channel: { label: '业态', hint: '可手填，也可选已有', list: 'cas-biz-list', ph: '如 便利店 / 零食系统' },
  region: { label: '片区', list: 'cas-region-list', ph: '如 樊城 / 襄城' },
  level: { label: '客户等级', ph: '如 A / B / C' },
  /* 🔴 `price_level` 存的是**价格级别**（库里 759 行全是 retail），不是客户等级。
     显示成「等级」会让老板以为客户等级叫 retail。只读：改错会影响取价。 */
  price_level: { label: '价格级别', ro: true, hint: '影响取价，不在此改' },
  cooperation_depth: { label: '合作深度', ph: '如 陌生客户 / 稳定合作' },
  assigned_salesperson: { label: '负责业务员', list: 'cas-emp-list', ph: '选已有或手填' },
  delivery_route: { label: '配送线路', hint: '选已有或手填', list: 'cas-route-list', ph: '如 城东线' },
  /* 经营信息 */
  enterprise_reg_no: { label: '企业注册号', ph: '营业执照注册号' },
  food_license_no: { label: '食品经营许可证号', ph: '许可证上的编号' },
  business_no: { label: '营业编号', ph: '选填' },
  license_name: { label: '营业执照名称', ph: '执照上的企业全称' },
  store_area: { label: '店铺面积', hint: '平方米', mode: 'decimal', ph: '如 150' },
  /* 「经营业态」与上面的「业态」(`channel`) 不是同一列：channel 是门店类型（20店/零食系统），
     这一列是执照上写的经营项目。label 必须区分开，否则两处打架。 */
  business_format: { label: '执照经营业态', ph: '如 预包装食品销售' },
  store_equipment: { label: '店铺设备', ph: '如 冰柜 / 收银台' },
  employee_count: { label: '员工数', mode: 'numeric', ph: '如 5' },
  pos_usage: { label: 'POS 机使用情况', ph: '如 有 / 无' },
  refrigerator_count: { label: '冰箱冰柜（台）', mode: 'numeric', ph: '如 6' },
  /* 结算关系 */
  settlement_method: { label: '结算方式', options: [
    { v: '现结', t: '现结' }, { v: '赊账', t: '赊账' },
  ] },
  credit_days: { label: '账期（天）', hint: '赊账才填 · 改动需老板审批', mode: 'numeric', ph: '0 = 现结' },
  credit_limit: { label: '信用额度（元）', hint: '0 = 不限制 · 改动需老板审批', mode: 'decimal', ph: '0 = 不限制' },
  auto_writeoff: { label: '是否自动核销', options: [
    { v: '1', t: '是' }, { v: '0', t: '否' },
  ] },
  license_type: { label: '证照类型', hint: '选填', ph: '如 食品经营许可证' },
  license_expiry: { label: '证照到期日', hint: '临期会提醒', type: 'date' },
}

const FORM_FIELDS = FORM_TABS.flatMap(t => t.fields)
/* 只读字段：只展示，不提交（提交了会把中文写回英文枚举列）。 */
const RO_FIELDS = ['price_level']
/* 内部枚举 → 中文。界面绝不直出英文枚举值（`retail` 老板看不懂）。 */
const PRICE_LEVEL_CN = { retail: '零售', wholesale: '批发', vip: '协议价' }
function roText(k) {
  const v = String(form.value[k] ?? '').trim()
  if (!v) return '未设置'
  if (k === 'price_level') return PRICE_LEVEL_CN[v] || v
  return v
}
/* 数字格：留空 = 不动（不写成 0）。`auto_writeoff` 本身是 0/1 整型，单独处理。 */
const NUM_FIELDS = ['credit_days', 'credit_limit', 'employee_count', 'refrigerator_count', 'store_area']
/* v980：审批入口。`canApprove` **不问前端角色**，直接吃后端 `/count` 的 can_approve ——
   与后端 `_admin` 同一判据；前端自己判角色会在权限调整后与后端分叉（v335 的老坑）。 */
const approveOpen = ref(false)
const creditOpen = ref(false)   // S1.3：信用管控查看弹窗
const approvalCount = ref(0)
const canApprove = ref(false)
async function loadApprovalCount() {
  try {
    const r = await api('/api/contact-approvals/count')
    approvalCount.value = Number(r && r.count) || 0
    canApprove.value = !!(r && r.can_approve)
  } catch { approvalCount.value = 0; canApprove.value = false }
}
async function onApprovalChanged() {
  // 通过了一条额度申请 ⇒ 列表那一列的值真的变了，必须重查（不重查会显示旧额度）
  await Promise.all([loadList(), loadApprovalCount()])
}
/* v990：全屏编辑路由状态。/archive/customers/new = 新增、/archive/customers/:id/edit = 编辑。
   🔴 同一组件在「列表」与「编辑」两个路由间复用实例（Vue Router 同组件不重挂），
      所以用 route.path 驱动而不是靠 onMounted —— 切标签/前进后退都能正确进出编辑态。 */
const route = useRoute()
const router = useRouter()
const isFullPage = computed(() => /\/(customers\/new|customers\/\d+\/edit)$/.test(route.path))
const shellRef = ref(null)
const formOpen = ref(false)
const formSaving = ref(false)
const formTab = ref('basic')
const editTarget = ref(null)
const form = ref({})
const baseline = ref({})
const curFields = computed(() => (FORM_TABS.find(t => t.key === formTab.value) || FORM_TABS[0]).fields)

/* ---- v975：客户附件（营业执照 / 食品经营许可证 / 门店照片）----
   🔴 端点必须是 `/api/contacts/{cid}/attachments`（四个都带归属校验），
      **不能**用通用 `/api/attachments/{ref_type}/{ref_id}` —— 那套只校验登录，
      知道 ref_id 就能读到别家客户的证照（上面有法人姓名、门店地址、许可证号）。
      员工档案 v706 已因同一个口子专门另做了一套，这里照同一口径。
   📌 位置照着舟谱：附件**不长在独立模块里，而是嵌在「经营信息」页签最下面**，
      紧挨着「食品经营许可证号」等证照字段 —— 填完号码往下一眼就是传图入口。
      做成独立页面的话，老板填完号码根本想不到去别处传图。 */
const ctAttachments = ref([])
const ctAttachLoading = ref(false)
const ctAttachBusy = ref(false)
const ctAttachHint = ref('')
const ctAttachMaxMb = ref(10)
const ctAttachInput = ref(null)
/* 刚新建出来的客户 id。>0 时底部主按钮从「保存」变成「完成」——
   新建成功后就地转成编辑态（见 saveForm），这样老板填完「食品经营许可证号」
   能立刻往下传照片，不必关掉弹窗再点一次「编辑」。 */
const createdId = ref(0)
const ctAttachEmpty = computed(() => !ctAttachLoading.value && !ctAttachments.value.length)
/* `attachments` 表没有 size 列 ⇒ 副信息退回显示上传日期（空则留白），
   与员工档案 `fmtAttachSize` 同一处理，别在这里凭空算大小。 */
function fmtAttachDate(a) {
  const t = String((a && a.created_at) || '')
  return t ? t.slice(0, 10) : ''
}

async function loadCtAttachments(cid) {
  ctAttachments.value = []
  ctAttachHint.value = ''
  ctAttachLoading.value = false
  if (!cid) return                       // 新建态：还没有 id，不去打接口
  ctAttachLoading.value = true
  try {
    const r = await api(`/api/contacts/${cid}/attachments`)
    ctAttachments.value = (r && r.items) || []
    if (r && r.max_mb) ctAttachMaxMb.value = r.max_mb
  } catch (e) {
    // 不弹红框：附件区空着 + 一句说明，比一个关不掉的弹窗更诚实
    ctAttachHint.value = (e && e.message) || '附件加载失败'
  } finally {
    ctAttachLoading.value = false
  }
}

/** 由按钮触发原生 file input。用模板 ref 而不是 querySelector ——
 *  本页已有别的 file input（导入客户），querySelector 会选错那个。 */
function pickCtAttachFile() {
  if (ctAttachInput.value) ctAttachInput.value.click()
}

function readFileAsB64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => {
      const s = String(fr.result || '')
      resolve(s.slice(s.indexOf(',') + 1))   // 去掉 `data:...;base64,` 前缀
    }
    fr.onerror = () => reject(new Error('读取文件失败'))
    fr.readAsDataURL(file)
  })
}

async function uploadCtAttachment(ev) {
  const input = ev && ev.target
  const file = input && input.files && input.files[0]
  const cid = editTarget.value && editTarget.value.id
  if (!file) return
  if (!cid) { toast('请先保存客户，再上传附件', 'err'); if (input) input.value = ''; return }
  if (file.size > ctAttachMaxMb.value * 1024 * 1024) {
    toast(`文件超过 ${ctAttachMaxMb.value}MB，请压缩后再传`, 'err')
    if (input) input.value = ''
    return
  }
  ctAttachBusy.value = true
  ctAttachHint.value = ''
  try {
    const b64 = await readFileAsB64(file)
    await api(`/api/contacts/${cid}/attachments`, {
      method: 'POST',
      body: { filename: file.name, data_b64: b64 },
      timeout: 180000,                   // base64 比原文件大 1/3，大文件别用默认超时
    })
    toast('附件已上传', 'ok')
    await loadCtAttachments(cid)
  } catch (e) {
    toast((e && e.message) || '上传失败', 'err')
  } finally {
    ctAttachBusy.value = false
    // 🔴 必须清空：否则再次选**同一个文件**不触发 `change`（浏览器按 value 判重）
    if (input) input.value = ''
  }
}

async function deleteCtAttachment(a) {
  const cid = editTarget.value && editTarget.value.id
  if (!cid || !a) return
  if (!await confirm(`删除附件「${a.filename}」？删除后不可恢复。`)) return
  ctAttachBusy.value = true
  try {
    await api(`/api/contacts/${cid}/attachments/${a.id}`, { method: 'DELETE' })
    toast('已删除', 'ok')
    await loadCtAttachments(cid)
  } catch (e) {
    toast((e && e.message) || '删除失败', 'err')
  } finally {
    ctAttachBusy.value = false
  }
}

async function downloadCtAttachment(a) {
  const cid = editTarget.value && editTarget.value.id
  if (!cid || !a) return
  try {
    // 走 apiBlob（带 Bearer）：`<a href>` 直接开链接不带 Authorization ⇒ 401
    const blob = await apiBlob(`/api/contacts/${cid}/attachments/${a.id}/download`)
    const url = URL.createObjectURL(blob)
    const el = document.createElement('a')
    el.href = url
    el.download = a.filename || 'attachment'
    document.body.appendChild(el)
    el.click()
    el.remove()
    // 立刻 revoke 会让部分浏览器（Safari）下载失败 ⇒ 延后释放
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  } catch (e) {
    toast((e && e.message) || '下载失败', 'err')
  }
}

/* 元数据兜底：漏配 FIELD_META 的字段也要能渲染（否则整块表单消失，v973 踩过同类）。
   这里返回一个"至少有个标签"的兜底对象，同时把漏配暴露成字段名本身。 */
function FM(k) { return FIELD_META[k] || { label: k } }

/* ---- v945：客户修改日志（字段级留痕，后端 GET /api/contacts/{id}/changes） ---- */
const custLogOpen = ref(false)
const custLogLoading = ref(false)
const custLogItems = ref([])
const custLogName = computed(() => editTarget.value?.name || '该客户')
const CUST_LOG_FIELD = {
  name: '客户名称', channel: '业态', region: '区域', phone: '电话',
  address: '地址', settlement_method: '结算方式', credit_days: '账期',
  credit_limit: '信用额度', note: '备注', code: '编码', boss_name: '负责人'
}
const custLogRows = computed(() => (custLogItems.value || []).map((r, i) => ({
  key: (r.id != null ? r.id : 'row-' + i),
  who: r.user_name || '系统',
  whoIsAi: /^AI（/.test(r.user_name || ''),
  at: String(r.created_at || '').replace('T', ' ').slice(0, 19),
  event: ({ create: '新建客户', update: '修改客户', delete: '删除客户' })[r.action] || r.action || '修改',
  detail: (() => {
    const f = CUST_LOG_FIELD[r.field_name] || r.field_name || ''
    const before = r.old_value || '—'
    const after = r.new_value || '—'
    return (f ? f + '：' : '') + before + ' → ' + after
  })()
})))
async function openCustLog() {
  const c = editTarget.value
  if (!c) return
  custLogOpen.value = true
  custLogLoading.value = true
  try {
    const d = await api('/api/contacts/' + c.id + '/changes')
    custLogItems.value = Array.isArray(d) ? d : ((d && d.items) || [])
  } catch (e) {
    toast('修改记录加载失败：' + (e.message || ''), 'error')
    custLogItems.value = []
  } finally {
    custLogLoading.value = false
  }
}

/* ---- 导入 ---- */
const impOpen = ref(false)
const impFile = ref(null)
const impFileName = ref('')
const impSaving = ref(false)
const impStep = ref('pick')
const impSuggestions = ref([])
const impFieldOptions = ref([])
const impMapping = ref({})
const impMemory = ref(null)
const impInc = ref(true)
const impResult = ref(null)

function money(v) {
  const n = Number(v || 0)
  return '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/* 日期只显示到「天」。后端 `sale_orders.order_date` 存的是 `2026-08-08 00:00:00`
   —— 直出会多出**永远为 0 的时分秒**（v316b 真机截图上就是这么显示的）。 */
function fmtDate(v) {
  const s = String(v || '').trim()
  if (!s) return '—'
  return s.length >= 10 ? s.slice(0, 10) : s
}

/* 数值归一化：中文输入法常打出**全角数字**（１２３）与中文标点（。、，）。
   先 NFKC 折半角，再把「。」当小数点、「、」「，」当千分位去掉 —— 与站内数字格同一套规则。
   ⚠️ 本项目数字格的病根在**输入层**：用 `type=number` 时浏览器会直接吞掉这些字符，
      用户看到的是「打了没反应」，所以这里用 `type=text + inputmode=numeric`。 */
function numNorm(v) {
  let s = String(v ?? '').trim()
  if (!s) return ''
  s = s.normalize('NFKC').replace(/。/g, '.').replace(/[、，,]/g, '')
  const n = Number(s)
  return isFinite(n) ? n : ''
}
function normVal(k, v) {
  // 0/1 开关：空 = 不动；否则一定落成数字，别把 '1' 当字符串写进整型列
  if (k === 'auto_writeoff') {
    const s = String(v ?? '').trim()
    if (s === '') return ''
    return (s === '1' || s === '是' || s === 'true') ? 1 : 0
  }
  if (NUM_FIELDS.includes(k)) return numNorm(v)
  return String(v ?? '').trim()
}

/* 当前筛选 → 查询串（v977：**唯一实现**）。
   列表、计数、导出三条路都从这一份取参数 ——
   分头拼参的后果是「导出 702 行、页面显示 3 行」这种谁也不信的对照表。 */
function filterParams() {
  const q = []
  if (keyword.value.trim()) q.push('keyword=' + encodeURIComponent(keyword.value.trim()))
  if (bizFilter.value) q.push('channel=' + encodeURIComponent(bizFilter.value))
  if (statusFilter.value) q.push('status=' + encodeURIComponent(statusFilter.value))
  if (createdFilter.value) q.push('created=' + encodeURIComponent(createdFilter.value))
  if (salesFilter.value) q.push('assigned_salesperson=' + encodeURIComponent(salesFilter.value))
  if (levelFilter.value === '__none__') q.push('level_blank=1')
  else if (levelFilter.value) q.push('level=' + encodeURIComponent(levelFilter.value))
  // v978：标签（后端按整串精确包含匹配，不是模糊 LIKE）
  if (tagFilter.value) q.push('tag=' + encodeURIComponent(tagFilter.value))
  // v978：所属连锁。'__chain__' 走 chain_only，具体 id 走 parent_id。
  //   🔴 不能把两者混成一个参数：`parent_id=0` 本身有意义（只看总部/独立店），
  //      用 0 表示"没筛"就永远筛不出独立店。
  if (chainFilter.value === '__chain__') q.push('chain_only=1')
  else if (chainFilter.value) q.push('parent_id=' + encodeURIComponent(chainFilter.value))
  const r = regionSel.value
  if (r) {
    // 「未分配片区」是一个**独立参数**，不能用 region 传空串表达：
    //   空串=没选，后端分不出「没选」和「选了未分配」（见 contacts.py）。
    if (r.blank) q.push('region_blank=1')
    else q.push('region=' + encodeURIComponent(r.region))
  }
  return q
}

const hasFilter = computed(() => filterParams().length > 0)
/* v979：地图视图的查询串 —— 与列表**同一份** filterParams()（只去掉分页）。
   为什么不在前端过滤点位：地图与列表必须是同一批客户，否则会出现
   「列表筛出 3 行、地图画了 200 个点」这种两个视图互相打脸的界面。 */
const mapQuery = computed(() => ['type=customer'].concat(filterParams()).join('&'))

async function loadList() {
  loading.value = true
  try {
    const q = ['type=customer',                    // 🔴 必须显式传：不传会把 14 个员工 + 4 个部门当客户列出来
               'limit=' + pageSize.value,
               'offset=' + ((page.value - 1) * pageSize.value)].concat(filterParams())
    const d = await api('/api/contacts?' + q.join('&'))
    items.value = d.items || []
    total.value = d.total || 0
    // 翻页/重筛后清空勾选：留着会让「已选 5 个」指着一批已经不在屏幕上的客户
    selIds.value = []
  } catch (e) { toast(e.message || '加载客户失败', 'err') }
  finally { loading.value = false }
}

/** 片区树（v977）。与列表**并行**请求、独立失败：树挂了不该让整页空着。 */
async function loadRegionTree() {
  try {
    const d = await api('/api/contacts/region-tree?type=customer')
    regionTree.value = (d && d.items) || []
    regionTreeTotal.value = (d && d.total) || 0
  } catch (e) { /* 树是辅助导航，失败不影响表格 */ }
}

function pickRegion(r) {
  regionSel.value = r
  page.value = 1
  loadList()
}
function isRegionOn(r) {
  if (!regionSel.value) return false
  if (r.blank || regionSel.value.blank) return !!r.blank && !!regionSel.value.blank
  return r.region === regionSel.value.region
}

async function loadOptions() {
  optLoading.value = true
  optError.value = false
  try {
    const d = await api('/api/contacts/options?type=customer')
    const o = (d && d.options) || {}
    bizOptions.value = o.channel || []
    regionOptions.value = o.region || []
    salesOptions.value = o.assigned_salesperson || []
    routeOptions.value = o.delivery_route || []
    levelOptions.value = o.level || []
  } catch (e) {
    /* 候选是增强项，失败不影响主流程；但要留痕，让候选面板说清是「没读到」而不是「没有」 */
    optError.value = true
  } finally {
    optLoading.value = false
  }
}

/* ---- v978：标签字典 / 所属连锁 的数据加载 ---- */
async function loadTagOptions() {
  try {
    const d = await api('/api/contacts/tag-options?type=customer')
    tagDict.value = (d && d.items) || []
    tagLoose.value = (d && d.loose) || []
  } catch (e) { /* 标签是增强项，失败不影响列表 */ }
}

/* 「可作为上级」的候选 = 已经是总部的客户（有下级的那批）。
   刻意**不**把 702 个客户都塞进下拉：老板选的是"这批门店归谁管"，
   而 702 行里绝大多数是门店自己 —— 列出来等于让他从海洋里挑一滴。 */
async function loadChainOptions() {
  try {
    const d = await api('/api/contacts?type=customer&chain_only=1&limit=200')
    chainOptions.value = d.items || []
  } catch (e) { /* 增强项 */ }
}

/* 搜可挂的上级客户。用 keyword 走既有列表接口，不新开端点 ——
   搜索口径（名称/编码/助记码/电话）与列表页保持一致，老板不会遇到"列表能搜到、
   这里搜不到"的怪事。 */
let _chainT = null
function searchChain() {
  clearTimeout(_chainT)
  const kw = chainKw.value.trim()
  if (!kw) { chainHits.value = []; return }
  _chainT = setTimeout(async () => {
    chainSearching.value = true
    try {
      const d = await api('/api/contacts?type=customer&limit=20&keyword=' + encodeURIComponent(kw))
      const selfId = editTarget.value && editTarget.value.id
      // 自己不能当自己的上级（后端也会拒，但界面上先不给人点）
      chainHits.value = (d.items || []).filter(x => x.id !== selfId)
    } catch (e) { chainHits.value = [] }
    finally { chainSearching.value = false }
  }, 250)
}

async function loadChainState(cid) {
  chainChildren.value = []
  if (!cid) return
  try {
    const d = await api('/api/contacts/' + cid + '/children')
    chainChildren.value = (d && d.items) || []
  } catch (e) { /* 下级门店是增强项 */ }
}

async function setChain(h) {
  if (!editTarget.value || !h) return
  chainBusy.value = true
  try {
    await api('/api/contacts/' + editTarget.value.id + '/parent',
              { method: 'PUT', body: { parent_id: h.id } })
    chainCurrent.value = { id: h.id, name: h.name }
    chainChanging.value = false
    chainKw.value = ''; chainHits.value = []
    await Promise.all([loadChainState(editTarget.value.id), loadChainOptions()])
    toast('已挂到「' + h.name + '」下面', 'ok')
    loadList()
  } catch (e) { toast(e.message || '设置上级失败', 'err') }
  finally { chainBusy.value = false }
}

function startChangeChain() { chainChanging.value = true; chainKw.value = ''; chainHits.value = [] }

async function clearChain() {
  if (!editTarget.value) return
  chainBusy.value = true
  try {
    await api('/api/contacts/' + editTarget.value.id + '/parent',
              { method: 'PUT', body: { parent_id: 0 } })
    chainCurrent.value = null
    await Promise.all([loadChainState(editTarget.value.id), loadChainOptions()])
    toast('已解除所属连锁', 'ok')
    loadList()
  } catch (e) { toast(e.message || '解除失败', 'err') }
  finally { chainBusy.value = false }
}

/* ---- v978：表单里的标签操作 ---- */
function toggleFormTag(t) {
  const i = formTags.value.indexOf(t)
  if (i >= 0) formTags.value.splice(i, 1)
  else formTags.value.push(t)
}
function addFormTag() {
  const t = tagToAdd.value.trim()
  if (t && !formTags.value.includes(t)) formTags.value.push(t)
  tagToAdd.value = ''
}
/* 现场新建一个标签并立刻打上 —— 「录客户时才发现缺一个维度」是最高频的场景，
   要求他先关弹窗去标签管理建好再回来，等于把这个功能废掉。 */
async function createTagInline() {
  const name = newTagName.value.trim().replace(/\s+/g, '')
  if (!name) return
  try {
    await api('/api/tags', { method: 'POST', body: { name, tag_type: 'contact' } })
    await loadTagOptions()
    if (!formTags.value.includes(name)) formTags.value.push(name)
    newTagName.value = ''
    toast('已新建标签「' + name + '」', 'ok')
  } catch (e) { toast(e.message || '新建标签失败', 'err') }
}

/* ---- v978：标签管理弹窗 ---- */
async function openTagMgr() {
  tagMgrOpen.value = true
  mgrEditId.value = -1
  mgrNewName.value = ''
  mgrLoading.value = true
  await loadTagOptions()
  mgrLoading.value = false
}
async function mgrCreate() {
  const name = mgrNewName.value.trim().replace(/\s+/g, '')
  if (!name || mgrBusy.value) return
  mgrBusy.value = true
  try {
    await api('/api/tags', { method: 'POST', body: { name, tag_type: 'contact' } })
    mgrNewName.value = ''
    await loadTagOptions()
    toast('已新建标签「' + name + '」', 'ok')
  } catch (e) { toast(e.message || '新建失败', 'err') }
  finally { mgrBusy.value = false }
}
function mgrStartEdit(t) { mgrEditId.value = t.id; mgrEditName.value = t.name }
async function mgrSave(t) {
  const name = mgrEditName.value.trim().replace(/\s+/g, '')
  if (!name || mgrBusy.value) return
  mgrBusy.value = true
  try {
    await api('/api/tags/' + t.id, { method: 'PUT', body: { name } })
    // 当前表单里若正打着旧名，跟着改名 —— 否则保存后库里是旧名（后端会把已打标客户一起改，
    // 但**表单内存**里还是旧值，一保存又写回去了）。
    const i = formTags.value.indexOf(t.name)
    if (i >= 0) formTags.value.splice(i, 1, name)
    mgrEditId.value = -1
    await Promise.all([loadTagOptions(), loadList()])
    toast('标签已改名为「' + name + '」', 'ok')
  } catch (e) { toast(e.message || '改名失败', 'err') }
  finally { mgrBusy.value = false }
}
async function mgrRemove(t) {
  if (mgrBusy.value) return
  mgrBusy.value = true
  try {
    await api('/api/tags/' + t.id, { method: 'DELETE' })
    const i = formTags.value.indexOf(t.name)
    if (i >= 0) formTags.value.splice(i, 1)
    await Promise.all([loadTagOptions(), loadList()])
    toast('标签已删除（已打标的客户保留原标签，可随时重建同名）', 'ok')
  } catch (e) { toast(e.message || '删除失败', 'err') }
  finally { mgrBusy.value = false }
}
/* 「未登记」的野标签（库里在用、字典里没有）→ 一键收进字典。
   不处理的话它会永远只出现在筛选下拉、不在管理列表里，老板没法改名也没法删。 */
async function mgrAdopt(t) {
  if (mgrBusy.value) return
  mgrBusy.value = true
  try {
    await api('/api/tags', { method: 'POST', body: { name: t.name, tag_type: 'contact' } })
    await loadTagOptions()
    toast('「' + t.name + '」已登记进字典', 'ok')
  } catch (e) { toast(e.message || '登记失败', 'err') }
  finally { mgrBusy.value = false }
}

/* 批量设连锁：与单条同一套搜索，选中存对象（doBatch 里取 id）。 */
let _bchainT = null
function searchBatchChain() {
  clearTimeout(_bchainT)
  const kw = batchChainKw.value.trim()
  if (!kw) { batchChainHits.value = []; return }
  _bchainT = setTimeout(async () => {
    try {
      const d = await api('/api/contacts?type=customer&limit=20&keyword=' + encodeURIComponent(kw))
      const sel = selIds.value
      batchChainHits.value = (d.items || []).filter(x => !sel.includes(x.id))
    } catch (e) { batchChainHits.value = [] }
  }, 250)
}
function pickBatchChain(h) { batchChain.value = h; batchChainHits.value = [] }

let _t = null
function onFilterChange() {
  clearTimeout(_t)
  _t = setTimeout(() => { page.value = 1; loadList() }, 250)
}
function resetFilters() {
  keyword.value = ''; bizFilter.value = ''; statusFilter.value = ''
  createdFilter.value = ''; salesFilter.value = ''; levelFilter.value = ''
  tagFilter.value = ''; chainFilter.value = ''
  regionSel.value = null; page.value = 1
  loadList()
}

/* ---- 批量选择 + 批量修改（v977）---- */
function isSel(id) { return selIds.value.includes(id) }
function toggleSel(id) {
  const i = selIds.value.indexOf(id)
  if (i >= 0) selIds.value.splice(i, 1)
  else selIds.value.push(id)
}
function toggleSelAll(ev) {
  selIds.value = ev.target.checked ? items.value.map(c => c.id) : []
}
function clearSel() { selIds.value = [] }

const batchOpen = ref(false)
const batchBusy = ref(false)
const batchField = ref('')
const batchValue = ref('')
const batchNeedsValue = computed(() => batchField.value === 'region' || batchField.value === 'assigned_salesperson')
const batchTitle = computed(() => ({
  region: '批量改片区',
  assigned_salesperson: '批量改负责业务员',
  parent_id: '批量设所属连锁',
  disable: '批量停用',
  enable: '批量启用',
}[batchField.value] || '批量修改'))
const batchLead = computed(() => {
  const n = selIds.value.length
  if (batchField.value === 'region') return `把这 ${n} 个客户都改到同一个片区。手填一个新名字，等于顺手新建一个片区。`
  if (batchField.value === 'assigned_salesperson') return `把这 ${n} 个客户的负责业务员换成同一个人（换人、交接时用）。`
  if (batchField.value === 'parent_id') return `把这 ${n} 家门店挂到同一个连锁总部下面。挂错了随时能改，不上单据。`
  if (batchField.value === 'disable') return `停用这 ${n} 个客户：不再出现在日常列表里，历史单据与应收全部保留，随时可以再启用。`
  return `重新启用这 ${n} 个客户，它们会回到日常列表中。`
})

function openBatch(field) {
  if (!selIds.value.length) return
  batchField.value = field
  batchValue.value = ''
  // 换动作必须清掉上一次选中的连锁，否则「改片区」之后再点「设连锁」
  //   会带着上一批的对象进来（脏状态跨动作泄漏）。
  batchChain.value = null
  batchChainKw.value = ''
  batchChainHits.value = []
  batchOpen.value = true
}

async function doBatch() {
  if (batchBusy.value) return
  const patch = {}
  if (batchField.value === 'region') patch.region = batchValue.value.trim()
  else if (batchField.value === 'assigned_salesperson') patch.assigned_salesperson = batchValue.value.trim()
  else if (batchField.value === 'parent_id') {
    if (!batchChain.value) return
    patch.parent_id = batchChain.value.id
  }
  else if (batchField.value === 'disable') patch.is_active = 0
  else if (batchField.value === 'enable') patch.is_active = 1
  if (!Object.keys(patch).length) return
  batchBusy.value = true
  try {
    const r = await api('/api/contacts/batch-update', {
      method: 'POST',
      body: { ids: selIds.value.slice(), patch },
    })
    const ok = (r && r.updated) || 0
    const bad = (r && r.failed) || []
    toast(bad.length ? `已修改 ${ok} 个，${bad.length} 个没成功` : `已修改 ${ok} 个客户`,
          bad.length ? 'warn' : 'ok')
    batchOpen.value = false
    await Promise.all([loadList(), loadRegionTree(), loadOptions()])
    // 设完上级之后，被挂的那些客户里可能有人第一次变成"总部"⇒ 筛选下拉要跟着变
    if (batchField.value === 'parent_id') await loadChainOptions()
  } catch (e) { toast(e.message || '批量修改失败', 'err') }
  finally { batchBusy.value = false }
}

/* ---- 导出当前筛选（v977）----
   列头直接取 `FIELD_META[k].label` —— 表单一改字段名，导出件跟着改，
   不会出现「页面叫食品经营许可证号、导出件叫 food_license_no」。
   ⚠️ 一次最多 5000 行（与商品导出同一口径）：702 个客户远够用；
      真要导 10 万行该走报表模块，不该在这个按钮里偷偷跑十分钟。 */
const EXPORT_LIMIT = 5000
function exportVal(k, v) {
  if (v == null) return ''
  if (k === 'price_level') return PRICE_LEVEL_CN[String(v)] || String(v)
  if (k === 'auto_writeoff') return (String(v) === '1' || v === 1 || v === true) ? '是' : '否'
  return v
}
async function exportXlsx() {
  if (exporting.value) return
  exporting.value = true
  try {
    const q = ['type=customer', 'limit=' + EXPORT_LIMIT, 'offset=0'].concat(filterParams())
    const d = await api('/api/contacts?' + q.join('&'))
    const list = d.items || []
    const rows = list.map(c => {
      const row = {}
      for (const k of FORM_FIELDS) row[FIELD_META[k].label] = exportVal(k, c[k])
      // v978：这两列不在表单里 —— 交接时「这家店归哪个连锁」「打了哪些标」
      //   比「店铺面积」有用得多。
      row['客户标签'] = tagsOf(c).join('、')
      row['所属连锁'] = c.parent_name || ''
      // 这三列不在表单里，但对账/交接时最有用
      row['应收余额'] = Number(c.ar_balance || 0) > 0 ? Number(c.ar_balance) : 0
      row['最近下单'] = c.last_order || ''
      row['状态'] = isOff(c) ? '已停用' : '在用'
      return row
    })
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '客户档案')
    XLSX.writeFile(wb, `客户档案_${new Date().toISOString().slice(0, 10)}.xlsx`)
    const cut = (d.total || 0) > list.length
    toast(cut ? `已导出 ${list.length} 条（超出 ${EXPORT_LIMIT} 条上限，请先收窄筛选）`
              : `已导出 ${list.length} 条`, cut ? 'warn' : 'ok')
  } catch (e) { toast(e.message || '导出失败', 'err') }
  finally { exporting.value = false }
}
function goPage(p) { if (p < 1 || p > totalPages.value) return; page.value = p; loadList() }
function onPageSizeChange() { page.value = 1; loadList() }

/* ---- v976（2026-11-18）停用 / 启用 / 删除 ----------------------------------
   为什么「停用」和「删除」必须分成两个动作，而不是只给一个「删除」：
     702 个客户里 **500 个有真实交易**（销售单 / 应收 / 费用单）。对这些客户，
     硬删是错误动作 —— 删掉后那些单据就查不到是谁的了。业务上正确的做法是
     「停用」：不再出现在日常列表里，历史单据与对账关系全部保留。
     真正需要硬删的只有「建错了、从没做过生意」的那 202 个（28.8%）。
     所以删除入口先体检（`/delete-check`），查出单据就**拦下来并引导改停用**。 */
const delOpen = ref(false)
const delLoading = ref(false)
const delBusy = ref(false)
const delTarget = ref(null)
const delBlockers = ref([])
const delCascade = ref([])

/** 当前是否已停用。库里存 0/1，但老数据/接口可能给 true/false 或 '0'，
 *  一律走 Number() 归一 —— 直接 `c.is_active === 0` 会把 '0' 判成"启用中"。 */
function isOff(c) { return Number(c && c.is_active) === 0 }

function closeDelete() {
  if (delBusy.value) return          // 删除进行中不许关，避免"关了但删了一半"
  delOpen.value = false
  delTarget.value = null
  delBlockers.value = []
  delCascade.value = []
}

async function toggleActive(c) {
  const toEnable = isOff(c)
  try {
    // 走既有 PUT 通道（后端 `contact_update` 已放行 is_active）⇒ 自动带修改留痕。
    await api(`/api/contacts/${c.id}`, { method: 'PUT', body: { is_active: toEnable ? 1 : 0 } })
    toast(toEnable ? `「${c.name}」已启用` : `「${c.name}」已停用，勾选「显示已停用」可查看`, 'ok')
    await Promise.all([loadList(), loadRegionTree()])
  } catch (e) { toast(e.message || '操作失败', 'err') }
}

async function openDelete(c) {
  delTarget.value = c
  delBlockers.value = []
  delCascade.value = []
  delBusy.value = false
  delOpen.value = true
  delLoading.value = true
  try {
    const d = await api(`/api/contacts/${c.id}/delete-check`)
    delCascade.value = d.cascade || []
    delBlockers.value = d.blockers || []
  } catch (e) {
    toast(e.message || '检查失败，请重试', 'err')
    delOpen.value = false
  } finally { delLoading.value = false }
}

async function doDelete() {
  if (!delTarget.value || delBusy.value) return
  delBusy.value = true
  try {
    await api(`/api/contacts/${delTarget.value.id}`, { method: 'DELETE' })
    toast('客户已删除', 'ok')
    delOpen.value = false
    delTarget.value = null
    // 删掉的是本页最后一行时回退一页，否则停在空页上（看着像整页数据都没了）
    if (items.value.length === 1 && page.value > 1) page.value -= 1
    await Promise.all([loadList(), loadRegionTree(), loadOptions()])
  } catch (e) {
    /* 409：体检通过但删除时又查出单据（并发新进了单）⇒ 把最新的阻断项摆出来，
       而不是只弹一句"删除失败"让老板不知道找谁。 */
    const b = (e && e.payload && e.payload.blockers) || null
    if (Array.isArray(b) && b.length) {
      delBlockers.value = b
      delCascade.value = []
    } else {
      toast(e.message || '删除失败', 'err')
      delOpen.value = false
    }
  } finally { delBusy.value = false }
}

/** 被单据挡住时的一键出口：关掉删除弹窗、直接停用。 */
async function blockedToDisable() {
  const c = delTarget.value
  delOpen.value = false
  delTarget.value = null
  delBlockers.value = []
  if (c) await toggleActive(c)
}

function blankForm() {
  const f = {}
  for (const k of FORM_FIELDS) f[k] = ''
  /* 新建时给「门店状态」一个默认值：下拉里没有空选项，留空会写成 NULL，
     而库里 759 行全是「正常」—— NULL 会让按状态筛的时候新客户漏掉。 */
  f.store_status = '正常'
  return f
}
/* v990：列表页按钮 → 走路由（开新标签、深链可恢复）；路由变化 → watch 调 fill*Form 填表。
   fill*Form 保留原函数体，只把「开弹窗」的 formOpen=true 交给路由统一管。 */
function openAdd() {
  router.push('/archive/customers/new')
}
function openEdit(c) {
  router.push('/archive/customers/' + c.id + '/edit')
}
function fillAddForm() {
  editTarget.value = null
  form.value = blankForm()
  baseline.value = {}
  formTab.value = 'basic'
  formSaving.value = false
  createdId.value = 0
  loadCtAttachments(0)          // 清空上一家客户残留的附件，不显示别人的证照
  // v978：标签与所属连锁也要重置，否则上一家的标签会带到这一家
  formTags.value = []
  tagToAdd.value = ''
  newTagName.value = ''
  chainCurrent.value = null
  chainChildren.value = []
  chainKw.value = ''
  chainHits.value = []
  chainChanging.value = false
  formOpen.value = true
}
function fillEditForm(c) {
  editTarget.value = c
  const f = {}
  for (const k of FORM_FIELDS) f[k] = c[k] == null ? '' : String(c[k])
  form.value = f
  /* 编辑走 diff：基线 = 打开时看到的值，**且必须过一遍 normVal**。
     直接 `{...f}` 存字符串会让「账期 0」这类数字格永远被判成"改过了"
     （基线 '0' vs 当前 0，`!==` 成立）⇒ 每次编辑都产生一条假改动记录。 */
  baseline.value = Object.fromEntries(FORM_FIELDS.map(k => [k, normVal(k, f[k])]))
  formTab.value = 'basic'
  formSaving.value = false
  createdId.value = 0
  loadCtAttachments(c.id)       // 不 await：打开弹窗不该等附件请求
  // v978：标签 / 所属连锁
  formTags.value = tagsOf(c)
  tagToAdd.value = ''
  newTagName.value = ''
  chainCurrent.value = c.parent_id ? { id: c.parent_id, name: c.parent_name || '' } : null
  chainKw.value = ''
  chainHits.value = []
  chainChanging.value = false
  loadChainState(c.id)          // 不 await：下级门店列表不该挡住弹窗打开
  formOpen.value = true
}

/** 保存。`andNew=true` = 保存并新增（弹窗不关、名称清空、共用属性保留）。 */
async function saveForm(andNew = false) {
  const f = form.value
  if (!String(f.name || '').trim()) { toast('请填写客户名称', 'err'); return }
  /* v980：有敏感字段被挂起时**不关窗**。关掉的话用户只看到 toast 一闪，
     再打开发现自己刚敲的额度变回原样 —— 会以为没存上、反复重填。
     留在这里能让"值退回 + 提示"同屏出现，看得懂发生了什么。 */
  let holdOpen = false
  formSaving.value = true
  try {
    if (editTarget.value) {
      // **只提交真的改动过的字段**（与商品编辑弹窗同一范式）：
      // 不整表回传 ⇒ 不误清空、不留假痕迹、并发时不吃掉别人刚改的字段。
      const body = {}
      for (const k of FORM_FIELDS) {
        if (RO_FIELDS.includes(k)) continue
        const nv = normVal(k, f[k])
        if (nv === baseline.value[k]) continue
        if (nv === '' && NUM_FIELDS.includes(k)) continue   // 数字留空 = 不动（不写成 0）
        body[k] = nv
      }
      // v978：标签不在 FORM_FIELDS 里（它是数组不是一格文本）⇒ 单独比一遍。
      //   🔴 必须比，不能无脑提交：`contact_update` 收到 tags 就会写库并进 diff，
      //      无脑提交等于"每次保存都把标签重写一遍"，日志里出现无意义的改动。
      const tagsStr = formTags.value.join(',')
      if (tagsStr !== String(editTarget.value.tags || '').trim()) body.tags = tagsStr
      if (!Object.keys(body).length) { toast('没有改动', 'warn'); formSaving.value = false; return }
      const r = await api('/api/contacts/' + editTarget.value.id, { method: 'PUT', body })
      const pend = (r && r.pending) || []
      if (pend.length) {
        /* v980：敏感字段（信用额度/账期/结算方式）非老板改 ⇒ 后端只入队、不写库。
           🔴 这里**必须把表单上的那几格退回旧值**：界面要显示「库里是什么」，
              不是「你刚敲了什么」。若不退回，用户看到 8000、再打开却变回 0，
              会以为存丢了；也有人在工位上说"我明明填了"。
           🔴 基线只挪**真正落库**的字段（跳过 pend）—— 否则敏感字段被记成"已保存"，
              下次再改同一格不会触发 diff，提交不出去。 */
        const labels = pend.map(x => x.label).join('、')
        for (const k of Object.keys(body)) {
          if (!pend.some(x => x.field === k)) baseline.value[k] = normVal(k, form.value[k])
        }
        for (const x of pend) form.value[x.field] = x.old
        toast(`其余改动已保存。${labels} 已提交老板审批，当前值未变。`, 'warn')
        await loadApprovalCount()
        holdOpen = true
      } else {
        toast('已保存 ' + Object.keys(body).length + ' 处改动', 'ok')
      }
    } else {
      const body = { name: String(f.name).trim(), type: 'customer' }
      for (const k of FORM_FIELDS) {
        if (k === 'name') continue
        if (RO_FIELDS.includes(k)) continue
        const nv = normVal(k, f[k])
        if (nv === '') continue
        body[k] = nv
      }
      // v978：新建时也能打标（`tags` 在 contact_create 白名单里）
      if (formTags.value.length) body.tags = formTags.value.join(',')
      const r = await api('/api/contacts', { method: 'POST', body })
      if (andNew) {
        /* v977 保存并新增：录 20 家客户的真实场景里，20 次「保存 → 关弹窗 → 再点新增」
           是纯粹的重复劳动。这里存完**不关弹窗**、名称清空，
           但把「同一批客户共有的属性」留着 —— 片区、负责业务员、结算方式这些
           在一批里通常是同一个值，清空等于让人重打 20 遍。
           `createdId` 刻意**不变**（保持 0）：一旦置值，底部按钮会变成「完成」，
           下一家就录不进去了。 */
        const keep = ['channel', 'region', 'assigned_salesperson', 'delivery_route', 'level',
                      'cooperation_depth', 'settlement_method', 'business_format', 'license_type']
        const next = blankForm()
        for (const k of keep) next[k] = form.value[k]
        form.value = next
        baseline.value = {}
        formTab.value = 'basic'
        editTarget.value = null
        createdId.value = 0
        loadCtAttachments(0)
        // 🔴 标签**不继承**（不像片区/业务员那样一批共用一个值）：
        //   每家店的标签是它自己的属性（有没有冰柜、要不要退换），
        //   继承上一家的会让人在不知不觉中给 20 家店都打上"有冰柜"。
        formTags.value = []
        tagToAdd.value = ''
        newTagName.value = ''
        await Promise.all([loadList(), loadRegionTree(), loadOptions()])
        toast(`已新建「${body.name}」，接着录下一家`, 'ok')
        return
      }
      if (r && r.id) {
        /* 新建成功 ⇒ 就地转成编辑态、**不关弹窗**。
           为什么：老板刚填完「食品经营许可证号」，紧接着就是要传许可证照片。
           立刻关掉的话，他得关弹窗 → 在 702 条列表里找到这家 → 再点「编辑」，
           才看得到上传框 —— 舟谱是在同一个表单里能传，我们别做成两步。
           基线用「刚提交的值」重建，后续 diff 才不会把整表当成改动。 */
        createdId.value = r.id
        editTarget.value = { ...body, id: r.id }
        baseline.value = Object.fromEntries(FORM_FIELDS.map(k => [k, normVal(k, form.value[k])]))
        await loadCtAttachments(r.id)
        await Promise.all([loadList(), loadRegionTree(), loadOptions()])
        toast('客户已新建，可直接上传证照；点「完成」关闭', 'ok')
        return
      }
      toast(r && r.id ? '客户已新建' : '已提交', 'ok')
    }
    if (!holdOpen) formOpen.value = false
    // v990：全屏态保存成功后回列表（弹窗态只关窗）。有审批挂起时留在页内看退回值。
    // ⚠️ 上面那句保持原样单行 —— 契约 contact-approval 按正则钉死它，加大括号会假红。
    if (!holdOpen && isFullPage.value) { router.push('/archive/customers'); return }
    await Promise.all([loadList(), loadRegionTree(), loadOptions()])
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { formSaving.value = false }
}

/** v990：全屏页「返回列表 / 取消 / 完成」。保存中拦一下；未保存改动由壳的离开守卫问。
    用 replace 而不是 push —— 关掉编辑标签不该在浏览器历史里留下一条返回即重开编辑的记录。 */
function goBackToList () {
  if (formSaving.value) return
  router.replace('/archive/customers')
}

/* ---- 导入客户 ---- */
function openImport() {
  impFile.value = null; impFileName.value = ''; impResult.value = null; impSaving.value = false
  impStep.value = 'pick'; impSuggestions.value = []; impFieldOptions.value = []; impMapping.value = {}
  impMemory.value = null; impInc.value = true
  impOpen.value = true
}
function onImpFile(ev) {
  const f = ev.target.files[0] || null
  if (f && !/\.(xlsx|xls|csv)$/i.test(f.name)) { toast('仅支持 Excel/CSV 文件', 'err'); ev.target.value = ''; return }
  impFile.value = f; impFileName.value = f ? f.name : ''; impResult.value = null
  impMemory.value = null
  impStep.value = 'pick'
}
async function downloadTpl() {
  try {
    const blob = await importApi.templateFile('contacts')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = '客户导入模板.xlsx'
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (e) { toast(e.message || '模板下载失败', 'err') }
}
async function previewImport() {
  if (!impFile.value) return
  impSaving.value = true
  try {
    const prev = await importApi.preview(impFile.value, 'contacts')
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
async function doImport() {
  if (!impFile.value) return
  impSaving.value = true
  try {
    const r = await importApi.execute(impFile.value, 'contacts', impMapping.value,
                                      impInc.value ? { mode: 'incremental' } : {})
    impResult.value = r
    impStep.value = 'pick'
    toast('导入完成：成功 ' + ((r.results && r.results.success) || 0) + ' 条',
          (r.results && r.results.errors && r.results.errors.length) ? 'warn' : 'ok')
    await Promise.all([loadList(), loadRegionTree(), loadOptions()])
  } catch (e) { toast(e.message || '导入失败', 'err') }
  finally { impSaving.value = false }
}

/* ---- ERP 同步 ---- */
async function probeConnectors() {
  try { const s = await api('/api/datasources/v2/chanjet/status'); chanjetLinked.value = !!s.connected } catch { chanjetLinked.value = false }
  try { const s = await api('/api/datasources/v2/kingdee/status'); kingdeeLinked.value = !!s.connected } catch { kingdeeLinked.value = false }
}
async function onSync() {
  if (!chanjetLinked.value && !kingdeeLinked.value) { remindOpen.value = true; return }
  syncBusy.value = true
  try {
    const jobs = []
    if (chanjetLinked.value) jobs.push(api('/api/datasources/v2/chanjet/sync', { method: 'POST', body: { objects: ['customers', 'products', 'suppliers'] } }))
    if (kingdeeLinked.value) jobs.push(api('/api/datasources/v2/kingdee/sync', { method: 'POST', body: { objects: ['customers', 'products', 'suppliers', 'inventory', 'sales_orders', 'purchase_orders'] } }))
    await Promise.all(jobs)
    toast('已同步客户/商品档案', 'ok')
    loadList()
  } catch (e) { toast(e.message || '同步失败', 'err') }
  finally { syncBusy.value = false }
}
/* v291（2026-09-27）：入口同判据 —— 能进档案的人**不一定**能进「AI 引擎」
   （业务员能进档案，但不能进连接器/数据源配置）⇒ 不判就会出现"点了被弹回工作台"（假入口）。
   🔴 v311：容器已由「能力中心」更名「AI 引擎」。v768 起这个页名**不再手写** ——
     由 `useGoPage` 从页面注册表反查，改名时提示自动跟着变（上一批清掉的正是这类假指路）。 */
const goConnect = () => goNav('/connect', { before: () => { remindOpen.value = false } })

onMounted(() => {
  loadList(); loadRegionTree(); loadOptions();
  loadTagOptions(); loadChainOptions();   // v978
  loadApprovalCount()                     // v980：待审批角标
  probeConnectors()
  // v990：深链/刷新直接落在编辑路由时，实例挂载后立刻按 id 填表
  if (isFullPage.value) syncFormFromRoute()
})

/* ── v990 全屏编辑路由联动 ──────────────────────────────────────────────
   路由是「表单开不开、开哪一个」的唯一真相：列表按钮只 router.push，
   这里 watch path 变化去填表/关表。这样标签切换、浏览器前进后退都对。 */
let _routeLoadSeq = 0
async function syncFormFromRoute () {
  // v990 BUG 修复：全屏编辑保存/点完成后回列表会跳过 saveForm 里的 loadList，
  // 且组件因路由派生 computed 复用不重建 ⇒ 借回列表时机补一次刷新。
  if (!isFullPage.value) {
    formOpen.value = false
    await Promise.all([loadList(), loadRegionTree(), loadOptions()])
    return
  }
  const m = route.path.match(/\/customers\/(\d+)\/edit$/)
  if (!m) { fillAddForm(); return }              // /new
  const id = Number(m[1])
  // 先从当前列表找（从列表点进来时它就在）；找不到再全量取（深链直达）。
  let c = items.value.find(x => Number(x.id) === id)
  if (!c) {
    const seq = ++_routeLoadSeq
    try {
      const d = await api('/api/contacts?type=customer&limit=5000')
      if (seq !== _routeLoadSeq) return          // 路由已切走，丢弃过期结果
      c = (d.items || []).find(x => Number(x.id) === id)
    } catch { /* 下面统一提示 */ }
  }
  if (c) fillEditForm(c)
  else toast('没找到这家客户（可能已被删除）', 'err')
}
watch(() => route.path, () => { syncFormFromRoute() })

/* 未保存改动离开拦截：dirty = 有改动且没在保存中且不是刚建完待收尾。
   🔴 必须走 shellRef.confirmLeave()（同屏二次确认），不能直接 next(false) 把人困住。 */
const formDirty = computed(() => !!formOpen.value && !createdId.value && !formSaving.value &&
  FORM_FIELDS.some(k => {
    if (RO_FIELDS.includes(k)) return false
    const nv = normVal(k, form.value[k])
    return !(nv === baseline.value[k] || (nv === '' && NUM_FIELDS.includes(k)))
  }))
onBeforeRouteLeave((_to, _from, next) => {
  if (!isFullPage.value || !formDirty.value) { next(); return }
  const p = shellRef.value?.confirmLeave()
  if (!p || typeof p.then !== 'function') { next(); return }
  p.then(ok => next(ok))
})
</script>

<style scoped>
.cas-actions{display:flex;align-items:center;gap:var(--sp-2);flex-shrink:0;flex-wrap:wrap}
.cas-stat{font-size:var(--fs-sm);color:var(--t2)}
.cas-stat b{font-size:var(--fs-lg);color:var(--t1)}
.sync-state{font-size:var(--fs-sm);padding:3px var(--sp-h10);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t3);white-space:nowrap}
.sync-state.linked{background:rgba(var(--suc-rgb),.12);color:var(--suc)}
.sync-state.unlinked{background:rgba(var(--war-rgb),.12);color:var(--war)}

.cas-panel{padding:var(--sp-5);margin-bottom:var(--sp-4)}
/* v980：待审批角标。用 warn 色而不是主色 —— 它是"有事等你"，不是"正常入口"。 */
.cas-appr-btn{position:relative}
.cas-appr-n{display:inline-block;margin-left:var(--sp-h6);padding:0 var(--sp-h6);
  border-radius:var(--radius-pill);background:var(--war-bg);color:var(--war);
  font-size:var(--fs-xs);line-height:var(--lh-none)}
.cas-viewsw{display:inline-flex;border:1px solid var(--border);border-radius:var(--radius-md);overflow:hidden}
.cas-vs{padding:var(--sp-1) var(--sp-3);background:var(--bg);border:0;color:var(--t2);cursor:pointer;
  font-size:var(--fs-sm);line-height:var(--lh-tight)}
.cas-vs+.cas-vs{border-left:1px solid var(--border)}
.cas-vs:hover{color:var(--t1);background:var(--bg2)}
.cas-vs.on{background:var(--p-bg);color:var(--p-ink);font-weight:600}
.cas-filters{display:flex;gap:var(--sp-h10);flex-wrap:wrap;align-items:center;margin-bottom:var(--sp-3)}
.cas-search{position:relative;display:flex;align-items:center;flex:0 1 280px;min-width:180px}
.cas-search-ico{position:absolute;left:10px;width:15px;height:15px;color:var(--t3);pointer-events:none}
.cas-kw{width:100%;padding-left:var(--sp-7)}
.cas-filters select{flex:0 0 150px;width:150px}
/* 深筛第二行：用虚线分隔，明确"这是同一个筛选区的第二层"，不是新的一块 */
.cas-filters-more{padding-top:var(--sp-2);border-top:1px dashed var(--border-subtle)}

/* ---- v977 片区树 + 批量操作 ---- */
/* 左树右表：树定宽、表自适应（`min-width:0` 必须给，否则表格宽内容会把左树挤变形） */
.cas-body{display:flex;gap:var(--sp-4);align-items:flex-start}
.cas-tree{flex:0 0 176px;display:flex;flex-direction:column;gap:var(--sp-h2);
  padding-right:var(--sp-3);border-right:1px solid var(--border-subtle);
  max-height:calc(100vh - 300px);overflow:auto}
.cas-tree-hd{font-size:var(--fs-xs);color:var(--t3);padding:0 var(--sp-h6) var(--sp-h6)}
.cas-tree-item{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-h6);
  width:100%;background:none;border:0;border-radius:var(--radius-xs);cursor:pointer;
  padding:var(--sp-h6) var(--sp-2);font-size:var(--fs-base);color:var(--t1);text-align:left}
.cas-tree-item:hover{background:var(--bg2)}
.cas-tree-item.on{background:var(--p-bg);color:var(--p-ink);font-weight:600}
/* 「未分配片区」独立一条分隔线：它是**待办**，不是第 10 个片区 */
.cas-tree-item.is-blank{margin-top:var(--sp-h6);border-top:1px solid var(--border-subtle);border-radius:0 0 var(--radius-xs) var(--radius-xs)}
.cas-tree-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cas-tree-n{font-size:var(--fs-xs);color:var(--t3);font-variant-numeric:tabular-nums;flex:0 0 auto}
.cas-tree-item.on .cas-tree-n{color:var(--p-ink)}
.cas-main{flex:1;min-width:0}

.cas-batch{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap;
  margin-bottom:var(--sp-3);padding:var(--sp-h6) var(--sp-3);
  background:var(--p-bg);border-radius:var(--radius-sm)}
.cas-batch-n{font-size:var(--fs-sm);color:var(--t2)}
.cas-batch-n b{font-size:var(--fs-md);color:var(--p-ink)}
.cas-batch-field{margin-bottom:var(--sp-3)}

/* ---- v978：客户标签 / 所属连锁 ---- */
/* 名称下面那行「↳ 吃货基地」：比正文小一号、弱一档，不抢客户名。
   只出现在门店行（parent_id 有值），总部自己不显示。 */
.cas-meta-line{display:flex;align-items:center;gap:var(--sp-1);flex-wrap:wrap;margin-top:var(--sp-h2);font-weight:400}
.cas-chain-of{font-size:var(--fs-xs);color:var(--t3);font-weight:400;white-space:nowrap}
.cas-tagcell{white-space:nowrap}
.cas-tagchip{display:inline-flex;align-items:center;gap:var(--sp-h2);font-size:var(--fs-xs);
  padding:0 var(--sp-1);border-radius:var(--radius-2xs);line-height:var(--lh-tight);
  background:var(--p-bg);color:var(--p-ink);white-space:nowrap}
/* 表单里已选的标签可点掉 ⇒ 给一点"可点"的暗示（边框 + 光标），列表里的只读不带 */
.cas-tagchip.is-on{cursor:pointer;border:1px solid var(--p-border);
  padding:var(--sp-h2) var(--sp-2);border-radius:var(--radius-xs)}
.cas-tagchip i{font-style:normal;color:var(--t3);margin-left:var(--sp-h2)}
.cas-tagmore{font-size:var(--fs-xs);color:var(--t3);cursor:help}

/* 标签页签 */
.cas-tagpane,.cas-chainpane{margin-top:var(--sp-3);padding-top:var(--sp-3);
  border-top:1px dashed var(--border-subtle)}
.cas-tagpane-hd,.cas-chainpane-hd{display:flex;align-items:baseline;justify-content:space-between;
  gap:var(--sp-h6);flex-wrap:wrap;margin-bottom:var(--sp-2)}
.cas-tagpane-hd b,.cas-chainpane-hd b{font-size:var(--fs-sm);color:var(--t1)}
.cas-chainpane-sub{font-size:var(--fs-xs);color:var(--t3)}
.cas-tagpick{display:flex;flex-wrap:wrap;gap:var(--sp-h6);align-items:center;
  min-height:var(--sp-6);margin-bottom:var(--sp-2)}
.cas-tagadd{display:flex;flex-wrap:wrap;gap:var(--sp-h6);align-items:center}
.cas-tagsel{width:auto;min-width:180px}
.cas-tagnew{width:auto;min-width:160px}
.cas-tagadd-or{font-size:var(--fs-xs);color:var(--t3)}
.cas-tagpane-note{margin-top:var(--sp-2)}

/* 所属连锁 */
.cas-chainpane-empty{font-size:var(--fs-sm);color:var(--t3);padding:var(--sp-2) 0}
.cas-chainrow{display:flex;align-items:center;gap:var(--sp-2);margin-bottom:var(--sp-2)}
.cas-chainname{font-size:var(--fs-sm);color:var(--t1);font-weight:600;
  background:var(--p-bg);padding:var(--sp-h2) var(--sp-2);border-radius:var(--radius-xs)}
.cas-chainsearch{position:relative}
.cas-chainhits{list-style:none;margin:var(--sp-h6) 0 0;padding:0;border:1px solid var(--border-subtle);
  border-radius:var(--radius-sm);max-height:220px;overflow:auto;background:var(--bg1)}
.cas-chainhits button{display:flex;align-items:baseline;justify-content:space-between;gap:var(--sp-2);
  width:100%;text-align:left;background:none;border:0;cursor:pointer;
  padding:var(--sp-h6) var(--sp-2);font-size:var(--fs-sm);color:var(--t1)}
.cas-chainhits button:hover{background:var(--p-bg);color:var(--p-ink)}
.cas-chainhits em{font-style:normal;font-size:var(--fs-xs);color:var(--t3)}
.cas-children{margin-top:var(--sp-2);border-top:1px solid var(--border-subtle);padding-top:var(--sp-2)}
.cas-children-hd{font-size:var(--fs-xs);color:var(--t2);margin-bottom:var(--sp-h6)}
.cas-children ul{list-style:none;margin:0;padding:0;max-height:190px;overflow:auto}
.cas-children li{display:flex;align-items:baseline;gap:var(--sp-h6);font-size:var(--fs-sm);
  color:var(--t1);padding:var(--sp-h2) 0}
.cas-children-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cas-children em{font-style:normal;font-size:var(--fs-xs);color:var(--t3);flex:0 0 auto}

/* 标签管理弹窗 */
.cas-tagmgr-add{display:flex;gap:var(--sp-2);margin-bottom:var(--sp-3)}
.cas-tagmgr-add .input{flex:1 1 auto;min-width:0}
/* 🔴 按钮必须 `flex:0 0 auto` + nowrap：否则被输入框挤成两个字竖排（「新/建」） */
.cas-tagmgr-add .btn{flex:0 0 auto;white-space:nowrap;min-width:56px;writing-mode:horizontal-tb}
.cas-tagmgr-list{list-style:none;margin:0;padding:0;max-height:320px;overflow:auto}
.cas-tagmgr-list li{display:flex;align-items:center;gap:var(--sp-h6);
  padding:var(--sp-h6) 0;border-bottom:1px solid var(--border-subtle)}
.cas-tagmgr-list li:last-child{border-bottom:0}
.cas-tagmgr-n{font-style:normal;font-size:var(--fs-xs);color:var(--t3);flex:1 1 auto}
.cas-tagmgr-loose{font-size:var(--fs-xs);color:var(--warn);flex:0 0 auto}
.cas-tagmgr-edit{flex:1 1 auto;min-width:120px}

.cas-sel-th,.cas-sel-td{width:1%;white-space:nowrap;text-align:center;padding-left:var(--sp-2);padding-right:var(--sp-2)}
.cas-sel-th input,.cas-sel-td input{width:auto;margin:0;cursor:pointer;accent-color:var(--pri);vertical-align:middle}
/* 选中行淡淡主色底：勾了 5 行往下滚动时，得一眼看出哪 5 行会被改 */
.cas-sel-row td{background:var(--p-bg)}
/* 等级小标：只在真有等级时出现（生产 702 条里只有 1 条有值，不给空标签留位置） */
.cas-level{margin-left:var(--sp-h6);vertical-align:middle}

/* 🔴 v978：名称列必须给最小宽度。加了「客户标签」列之后表格总宽被挤，
   名称列被压到 ~70px ⇒「好想来（尹集店）」竖着断成 4 行，整页读不下去。
   标签列反过来**尽量窄**（数据侧 `width:1%`+nowrap）：没打标时它只是一列短横线，
   不该为此牺牲客户名。 */
.tbl th.cas-name-th,.tbl td.cas-name{min-width:160px}
.tbl th.cas-tag-th,.tbl td.cas-tagcell{width:1%;white-space:nowrap}
/* 🔴 v978：操作列钉在右边。加了「客户标签」列后表格总宽 1505px > 视口 1500px
   ⇒「删除」按钮被切在视口外（DOM 里有、截图里没有 —— v977 已为这个形态付过代价）。
   钉住的代价是每行多一块底色，所以要跟着 hover / 选中态一起变色，否则会留一条白缝。 */
.tbl th.cas-ops-th,.tbl td.cas-ops{position:sticky;right:0;background:var(--bg1)}
.tbl th.cas-ops-th{background:var(--bg2)}
.cas-sel-row td.cas-ops{background:var(--p-bg)}
/* 🔴 目的是把「表格内容宽 - 容器宽」压到 0：只要还在横滚，钉右的操作列就会遮住
   「最近下单」（那是老板天天要看的列）。压两处最划算的：序号列（1-2 位数）与
   操作列按钮的左右内边距（文字只有 2 字，不需要 12px 的呼吸）。 */
.tbl .seq-th,.tbl .seq-cell{padding-left:var(--sp-1);padding-right:var(--sp-1)}
.tbl th.cas-last-th,.tbl td.cas-last{white-space:nowrap}
/* 「最近下单」日期必须单行：2026-08-16 断成「20/08/16」三行等于没法看。 */
.tbl tbody tr:hover td.cas-ops{background:var(--row-hover)}
.tbl td.cas-name{font-weight:600;color:var(--t1)}
.cas-miss{color:var(--t3)}
.cas-phone{display:block;font-size:var(--fs-sm);color:var(--t3);font-variant-numeric:tabular-nums}
.cas-ar{color:var(--dan);font-weight:600}
.cas-ops{text-align:right;white-space:nowrap}

.cas-pager{display:flex;align-items:center;gap:var(--sp-3);margin-top:var(--sp-4);flex-wrap:wrap}
/* B-1：合计口径说明，紧贴表尾（分页器之上，读者对照数字时一眼看得到）。 */
.cas-sum-note{margin:var(--sp-2) var(--sp-3) 0;font-size:var(--fs-xs);line-height:var(--lh-normal);color:var(--t3)}
.cas-pageinfo{font-size:var(--fs-sm);color:var(--t2)}
.cas-size{height:30px;width:auto}

/* 弹窗（v691：定位/层级/圆角/遮罩/三段结构与动画统一由 components/Modal.vue 提供，
   本页只保留弹窗内部排版 —— 这些 class 都挂在 slot 内的元素上） */
.cas-tip{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);margin:0 0 var(--sp-3);background:var(--bg2);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm)}

.cas-form{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3) var(--sp-4)}
/* v990：全屏编辑页 3 列网格（对齐舟谱），窄屏回落 2/1 列。弹窗态保持原 2 列。 */
.cas-form-3{grid-template-columns:repeat(3,minmax(0,1fr))}
@media (max-width:1024px){.cas-form-3{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:720px){.cas-form-3{grid-template-columns:minmax(0,1fr)}}
/* 五组分组页签：底部一条细线 + 选中项压一条主色下划线（与站内其它页签同一观感） */
.cas-tabs{display:flex;gap:var(--sp-h6);border-bottom:1px solid var(--border-subtle);margin-bottom:var(--sp-4);flex-wrap:wrap}
.cas-tab{appearance:none;background:none;border:0;padding:var(--sp-2) var(--sp-3);cursor:pointer;
  font-size:var(--fs-md);color:var(--t2);border-bottom:2px solid transparent;margin-bottom:-1px}
.cas-tab:hover{color:var(--p-ink)}
.cas-tab.on{color:var(--p-ink);font-weight:600;border-bottom-color:var(--p)}
.cas-form-more{margin-top:var(--sp-3);padding-top:var(--sp-3);border-top:1px dashed var(--border-subtle)}
.cas-f{display:flex;flex-direction:column;gap:5px;font-size:var(--fs-sm);color:var(--t2)}
.cas-f>span{display:flex;align-items:baseline;gap:var(--sp-h6)}
.cas-f i{color:var(--dan);font-style:normal}
.cas-f em{font-size:var(--fs-xs);color:var(--t3);font-style:normal}
.cas-f .input{height:32px;padding:0 var(--sp-h10)}
/* 🔴 2026-12-12：业态 / 片区 / 负责业务员 / 配送线路改用 `SuggestInput` 后，input 套在
   子组件根节点那层 `.si` div 里；scoped 的 data-v 只落到子组件**根节点**，落不进内部
   input ⇒ 上面那条 32px 够不到它，它退回全局 `.input` 的 40px 高 + 16px 内边距，
   同一行相邻字段一高一矮（真机实测 40 vs 32）。
   用 :deep() 补同一套尺寸，只补尺寸，不动颜色 / 边框 / 圆角。 */
.cas-f :deep(.si-input){height:32px;padding:0 var(--sp-h10)}
.cas-f-full{grid-column:1 / -1}
/* 只读格：和 input 同高同宽，但底色更淡，一眼看出"这不是用来改的" */
.cas-ro{height:32px;display:flex;align-items:center;padding:0 var(--sp-h10);
  background:var(--bg2);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);
  color:var(--t2);font-size:var(--fs-md)}
.cas-ta{height:auto;min-height:60px;padding:var(--sp-2) var(--sp-h10);line-height:var(--lh-normal);resize:vertical;font-family:inherit}
.cas-more{width:100%;margin-top:var(--sp-3);padding:var(--sp-2);border:1px dashed var(--border-subtle);border-radius:var(--radius-sm);
  background:none;color:var(--t2);font-size:var(--fs-sm);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:var(--sp-h6)}
.cas-more:hover{color:var(--p-ink);border-color:var(--p)}
.cas-caret{font-size:var(--fs-xs)}
/* ---- v975：客户附件区（嵌在「经营信息」页签底部，跟着证照字段走） ---- */
.ct-attach{margin-top:var(--sp-4);padding-top:var(--sp-3);border-top:1px dashed var(--border-subtle)}
.ct-attach-hd{display:flex;align-items:baseline;gap:var(--sp-h6);flex-wrap:wrap;margin-bottom:var(--sp-2)}
.ct-attach-hd b{font-size:var(--fs-sm);color:var(--t1)}
.ct-attach-sub{font-size:var(--fs-xs);color:var(--t2)}
.ct-attach-empty{font-size:var(--fs-sm);color:var(--t2);padding:var(--sp-2) 0}
.ct-attach-list{list-style:none;margin:0 0 var(--sp-2);padding:0;display:flex;flex-direction:column;gap:var(--sp-h6)}
.ct-attach-list li{display:flex;align-items:center;gap:var(--sp-h6);min-height:28px}
/* 文件名可能很长（「食品经营许可证-2026换证扫描件.pdf」）：必须单行省略，
   否则会把同一行的「日期 / 删除」挤到下一行或挤出弹窗 */
.ct-attach-name{flex:1;min-width:0;text-align:left;background:none;border:0;padding:0;cursor:pointer;
  color:var(--p-ink);font-size:var(--fs-sm);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ct-attach-name:hover{text-decoration:underline}
.ct-attach-meta{font-size:var(--fs-xs);color:var(--t2);white-space:nowrap}
.ct-attach-del{background:none;border:0;padding:0 var(--sp-h6);cursor:pointer;color:var(--t2);font-size:var(--fs-xs)}
.ct-attach-del:hover:not(:disabled){color:var(--danger)}
.ct-attach-del:disabled{opacity:.5;cursor:not-allowed}
.ct-attach-actions{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.ct-attach-file{display:none}
.ct-attach-hint{font-size:var(--fs-xs);color:var(--danger)}

.cas-imp-row{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.cas-file-btn{position:relative;overflow:hidden}
.cas-fname{font-size:var(--fs-sm);color:var(--t2)}

/* ---- v976 停用 / 删除 ---- */
/* v977：原来的「显示已停用」复选框已被三态下拉取代（见筛选区的 statusFilter）。
   停用行整体降透明度，但仍可读 —— 不是"禁用态"，只是"不在用"。
   只降文字色、不动背景：整行铺底色在横滚表里会和 sticky 首列打架。 */
.cas-off-row .cas-name,.cas-off-row .cas-phone,.cas-off-row td{color:var(--t3)}
.cas-off-tag{margin-left:var(--sp-h6);vertical-align:middle}
.cas-del-btn:hover:not(:disabled){color:var(--danger)}

.cas-del-loading{display:flex;align-items:center;gap:var(--sp-h10);color:var(--t2);font-size:var(--fs-sm)}
.cas-del-spin{width:14px;height:14px;border:2px solid var(--border-subtle);border-top-color:var(--pri);
  border-radius:var(--radius-circle);animation:cas-del-rot .8s linear infinite;flex:0 0 auto}
@keyframes cas-del-rot{to{transform:rotate(360deg)}}
.cas-del-lead{margin:0 0 var(--sp-3);font-size:var(--fs-md);color:var(--t1);line-height:var(--lh-normal)}
.cas-del-list{margin:0 0 var(--sp-3);padding-left:var(--sp-5);font-size:var(--fs-sm);color:var(--t1)}
.cas-del-list li{margin:var(--sp-h6) 0}
/* 标签与条数之间要有空档：「销售单2 条」读起来像"单2"（实测截图确认） */
.cas-del-list li b{margin-right:var(--sp-h6)}
.cas-del-hint{margin:0;font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal)}
.cas-del-cascade{display:flex;align-items:center;gap:var(--sp-h6);flex-wrap:wrap;margin:0 0 var(--sp-3)}
.cas-del-cascade-hd{font-size:var(--fs-sm);color:var(--t2)}

/* 窄屏把左树收起来：手机上一屏只剩半张表，树的导航价值不如表格本身 */
@media (max-width:900px){
  .cas-body{display:block}
  .cas-tree{display:none}
}
@media (max-width:640px){
  .cas-form{grid-template-columns:1fr}
  .cas-search{flex:1 1 100%}
  .cas-filters select{flex:1 1 46%;width:auto}
}
</style>
