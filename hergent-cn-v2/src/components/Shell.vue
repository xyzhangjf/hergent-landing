<template>
  <div class="shell" :class="{resizing:resizing}">
    <!-- 顶部栏 -->
    <header class="topbar">
      <div class="tb-brand">
        <img class="tb-brand-logo" src="/favicon-v3.svg" alt="Hergent" />
        <b>Hergent</b><span class="tb-sub">AI 经营副驾</span>
        <span v-if="store.demo" class="tb-demo">演示模式 · 模拟数据</span>
      </div>
      <div class="tb-ai">
        <WeatherWidget />
        <!-- v325（2026-09-29）：AI 入口按权限收窄 —— 无 `chat` 模块就不渲染。
             判据走 `store.canUseAi()`（唯一定义处，见 `store/index.js`），
             **不要**在这里直写 `canModule('chat')`：本仓有 5 个 AI 入口，抄五份必漂移。
             🔴 三态由 `canModule` 保证：`perms === null`（未加载/抖动）⇒ **显示**，
                绝不能写成"拉不到就藏"（那会把老板的按钮也藏掉）。 -->
        <button v-if="store.canUseAi()" class="tb-copilot" @click="openCopilot">
          <span class="tb-cp-ic">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.287 1.288L3 12l5.8 1.9a2 2 0 0 1 1.288 1.287L12 21l1.9-5.8a2 2 0 0 1 1.287-1.288L21 12l-5.8-1.9a2 2 0 0 1-1.288-1.287Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>
          </span>
          <span class="tb-cp-txt">AI</span>
        </button>
      </div>
      <div class="tb-right">
        <!-- v1009（阶段 0-3）：**全局单号搜索** —— 敲单号直接跳详情，不用先回列表翻页。
             🔴 只搜**单号**，不搜客户 / 供应商名：那是列表页筛选的活。在这里放开，
                会出现「搜张三 → 单号一条没中却返回 20 张单」，比搜不到更误导。
             🔴 与右侧命令面板（`CommandPalette`）**互不干扰**：那个管"跳哪个页面"，
                这个管"找哪张单"。Esc 只清本框，不关别人的面板。 -->
        <div class="tb-doc" :class="{ 'is-open': docOpen }">
          <span class="tb-doc-ic"><Icon name="search" :size="14" /></span>
          <input v-model="docQ" class="tb-doc-in" placeholder="搜单号" aria-label="按单号搜索单据"
                 spellcheck="false" autocomplete="off"
                 @focus="docOnFocus" @keydown.enter.prevent="docRun" @keydown.esc="docReset" />
          <button v-if="docQ" class="tb-doc-x" type="button" title="清空" aria-label="清空单号搜索"
                  @click="docReset">×</button>
          <div v-if="docOpen" class="tb-doc-pop" role="listbox" aria-label="单号搜索结果">
            <div v-if="docBusy" class="tb-doc-tip">正在查…</div>
            <!-- 🔴 这里用 div 而不是 template 标签包裹：`sidebar-pop-layout.contract.mjs`
                 取模板区的方式是「首个 template 开头标签 → 首个 template 结束标签」，
                 并且**先切片再剥注释**。此处放一个 template 标签会把模板区截断在顶栏，
                 侧栏那套判据全部「看不见」而报红（v1009 实测踩过）。
                 这个包裹纯粹是「多条结果 + 一行截断提示」的容器，无需 template 语义。 -->
            <div v-else-if="docRows.length" class="tb-doc-list">
              <button v-for="r in docRows" :key="r.doc_kind + ':' + r.id" type="button"
                      class="tb-doc-row" role="option" :aria-selected="false"
                      @click="docGo(r)">
                <span class="tb-doc-no">{{ r.order_no }}</span>
                <span class="tb-doc-amt">{{ r.amount === null || r.amount === undefined ? '—' : '¥' + fmtMoney(r.amount) }}</span>
                <span class="tb-doc-meta">
                  <span class="tb-doc-kind" :class="'is-' + r.doc_kind">{{ docKindLabel(r.doc_kind) }}</span>
                  <span class="tb-doc-who">{{ r.partner_name || '—' }}</span>
                </span>
                <span class="tb-doc-st">{{ docStatusLabel(r) }}</span>
              </button>
              <div v-if="docTruncated" class="tb-doc-tip">
                单号相近的还有 {{ docTotal - docRows.length }} 张，把单号打全一些更准
              </div>
            </div>
            <div v-else class="tb-doc-tip">{{ docTip || '没找到这个单号' }}</div>
          </div>
        </div>
        <button class="tb-btn tb-bell" @click="toggleNoti" :title="notiUnread > 0 ? ('通知：' + Number(notiUnread).toLocaleString('zh-CN') + ' 条未读') : '通知'">
          <Icon name="bell" :size="16" />
          <span v-if="notiUnread > 0" class="tb-bell-n">{{ notiUnread > 99 ? '99+' : notiUnread }}</span>
        </button>
        <button class="tb-btn" @click="toggleTheme" title="切换主题">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
        </button>
        <!-- v708：名字必须包在 span 里。裸文本节点是**匿名 flex item**，空间不足时会被压到
             1 个字宽 ⇒ 逐字换行（375px 实测「张 / 俊 / 峰」竖排三行，且字被顶出 --topbar-h）。
             包成元素后才能用 `white-space:nowrap` + 省略号把它约束成一行。 -->
        <div class="tb-user" :title="store.user.name || '我'" @click.stop="toggleUserMenu"><span class="tb-user-name">{{ store.user.name || '我' }}</span><svg class="tb-user-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></div>
        <div v-if="userMenuOpen" class="tb-menu-mask" @click="userMenuOpen=false"></div>
        <div v-if="userMenuOpen" class="tb-menu" @click.stop>
          <button class="tb-menu-item" @click="openProfile">修改资料</button>
          <button class="tb-menu-item danger" @click="doLogout">退出登录</button>
        </div>
      </div>
    </header>

    <!-- 顶部栏已集成品牌 + 天气 + 问 AI 副驾，不再单独占一行 -->

    <div class="body">
      <!-- 侧栏（桌面） -->
      <aside class="sidebar" :class="{collapsed:!store.ui.sidebarOpen}">
          <!-- v291（2026-09-27）：**侧栏每一条都走同一个判据 `canSee(path)`** —— 唯一实现在
               `constants/pages.js` 的页面注册表。需求原话（老板）：
               「不同角色登录进去后只能看到自己有权限的页面」。
               两条轴（见 pages.js 文件头）：`module` = 本租户有没有买这个能力（客户可在
               「档案管理 › 组织相关 › 角色权限」自助勾选）；`roles` = 这一页天然只给哪几类人（产品内置，
               权限页勾选也放不开 —— 价格体系/定时任务这类不该因一次误勾就对全员敞开）。
               🔴 为什么必须有 `roles` 这一轴：`data` 模块覆盖 **83 个接口**（报单要走它），
                  而员工/司机/导购都持有 `data`/`stock` ⇒ 只按模块判，员工登录后能看到
                  「定时任务」「渠道与价格」「AI 引擎」等六七个管理页。这是**模块粒度**问题
                  （`/api/cron` 恰好也归 `data`），不是配置没配对。
               ⚠️ 未知角色一律放行（fail-open，「拉不到 ≠ 没权限」）：启动瞬间 `store.user.role`
                  还是空串，此刻判 false 会让老板的菜单先消失再冒出来（一闪）。
                  深链不会因此漏 —— 路由守卫那边另用 `ensureRoleLoaded()` 先把"未知"消掉。
               历史（v267，2026-09-24）：本条最初是**单独**接门禁的 —— 业务员/员工打开
                  「预报订货管理」只会得到「一张空表 + 一排永久灰按钮 + 一句误导性的
                  『交叉表加载失败』」，因为后端 `summary` 的角色白名单只有 管理员/老板/主管，
                  而 `/api/forecast` 当时归 `data`、业务员持有 ⇒ 模块级门禁拦不住他。
                  （v347 起 `/api/forecast` 已改归窄模块 `forecast`，模块级门禁此后拦得住；
                     本段保留原貌，只为说明"当年单靠模块轴不够、必须另接角色轴"这条结论。）
                  那正是**假入口**（入口在、点进去必失败）的典型。v291 起不再单独写判据，
                  统一读 `pages.js` 的 `/forecast` 行（名单仍是 `FORECAST_SUMMARY_ROLES`）。 -->

          <!-- v274（2026-09-25）：**舟谱单据导入的侧栏入口已撤掉**，迁进
               「连接与集成 › ERP 数据源 › 舟谱/导出表」（http://…/connect?tab=erp 那张卡）。
               （v311 起「能力中心」已更名「AI 引擎」；v428/v429 又把「连接器」「业务数据源」逐级拆成独立子页。）
               撤掉的理由：它是一个**一个月用一次**的动作，占一行侧栏不划算；而那一区
               本来就是「接入你的业务系统」的数据源清单（旁边是畅捷通 / 金蝶），
               舟谱导出的两张表就是一个数据来源 ⇒ 归到那里语义更正。
               ⚠️ 不是「下架」：路由 `/zhoupu-import` **保留**（卡片深链、刷新、收藏都还能用），
                  页面与后端 `_guard()`（admin/boss）一律未动。要再挂回侧栏就在 `NAV` 里加一行。
               🔴 回归判据（v311 更新）：本文件里搜「舟谱单据导入」应当**只命中这段注释**
                  （`NAV` 里没有任何指向 `/zhoupu-import` 的条目）。 -->

        <!-- v311（2026-09-28）：侧栏改为**表驱动**（见 `<script setup>` 里的 `NAV`）。
             v311 两处结构变更：①「渠道与价格」并入「档案管理」当第 6 个页签；
             ②「AI 中心」并入「能力中心」（已更名「AI 引擎」）当第 5 个页签；
             并新增三个分组标题（经营 / 核算 / 配置）—— 侧栏从 12 项平铺变 3 组 10 项。
             🔴 为什么必须表驱动：分组标题只有在「本组至少有一项可见」时才该出现。
                若标题另写一份路径清单去判（`paths.some(canSee)`），就与各条目的 `v-if`
                形成**两份判据**，一旦漂移就会出现「有标题、下面空着」或「有条目、没有标题」
                —— 正是本项目反复在修的"规则抄多份"。表驱动后标题由条目算出来，不可能不一致。
             ⚠️ 图标一律用 `<Icon>`（全站统一线性图标库），别再手写内联 `<svg>`。
                写错名字**不会报错** —— `Icon.vue` 的兜底是 `ICONS.settings`，会静默显示成齿轮。
                新增条目前先确认名字在库：`grep -o -E "^  [a-z0-9-]+:" components/Icon.vue`。
             ⚠️ 条目顺序 = 数组顺序；判据在 `NAV` 之外的 `canSee` 已无第二份，别在模板里补。 -->
        <nav class="sb-nav">
          <!-- v390（2026-10-07）：**8 项平铺**（2 直达 + 6 职能区），分组标题已去掉。
               条目形态由 `resolveNavItem` 的**返回值**决定（有 `groups` ⇒ 职能区），
               ⚠️ 这里**没有任何权限判据** —— 不可见的条目在 `navItems` 里就已经是 null 了
               （v291/v311 纪律：模板只负责排版本，判据只有 `canSee(path)` 一处）。 -->
          <template v-for="it in navItems" :key="it.key || it.path">
            <router-link v-if="!it.groups" :to="it.path" class="sb-item"><Icon :name="it.icon" :size="18" /><span>{{ it.name }}</span></router-link>
            <div v-else class="sb-area" :class="{open: openArea === it.key, pinned: pinnedArea === it.key, cur: areaCur(it)}"
                 @mouseenter="areaEnter(it.key, $event)" @mouseleave="areaLeave">
              <button type="button" class="sb-item sb-area-btn" :aria-expanded="openArea === it.key" @click="areaToggle(it.key, $event)"><Icon :name="it.icon" :size="18" /><span>{{ it.name }}</span><Icon name="chevron-right" :size="14" class="sb-caret" /></button>
              <Teleport to="body">
                <div v-if="openArea === it.key" class="sb-pop" :style="popStyle"
                     @mouseenter="areaKeep" @mouseleave="areaLeave">
                  <!-- 🔴 v395（2026-10-08）：**分组横向并排成列**（对齐舟谱弹窗形态）。
                       改之前每个 `sg`（分组）的标题与条目是**平铺**在 `.sb-pop` 里的
                       ⇒ 168px 窄条从上往下堆成两坨；现在一个 `sg` = 一列（`.sb-pop-col`），
                       列标题置顶 + 列间竖分隔线（样式见 `.sb-pop-col`）。
                       ⚠️ 只多了「列」这一层容器：**判据仍然只有 `canSee(path)` 一处**，
                       空列早已由 `resolveNavItem` 过滤（不会露出空标题）。 -->
                  <!-- v645 P2：本区「最近打开」（最多 6 个）。
                       🔴 渲染前先与本区条目求交集并过 `canSee` —— 角色变小后不得露出无权项
                          （与侧栏同一套判据，不另立名单）。数据存 localStorage，仅本区显示。 -->
                  <div v-if="recentFor(it).length" class="sb-pop-recent">
                    <span class="sb-pop-recent-lb">最近打开</span>
                    <!-- v849：最近打开按**完整身份**存取 —— 旧版只存 path，打开「历史期次」
                         后这里显示的是「本期预报」、点回去也落在主表（同 path 子页串台）。 -->
                    <router-link v-for="r in recentFor(it)" :key="r.key" :to="r.to"
                                 class="sb-pop-recent-chip" @click="onPick(r.to)">{{ r.name }}</router-link>
                  </div>
                  <!-- 🔴 v851（2026-11-11）：各组列统一包进 `.sb-pop-body`。
                       旧结构里「最近打开」与列是 `.sb-pop` 的**同级 flex 子项**；`position:fixed`
                       的弹窗按内容 max-content 定宽 ⇒ 一行 6 个 chip 会把弹窗从 282px 撑到
                       646px（11 个区实测普遍 +364px），而列宽一字不变 ⇒ 右侧一大片空白。
                       现在弹窗只按 body（= 列宽总和）定宽，chip 行自己换行：实测弹窗宽
                       = 列宽和 + 14px 内距，且与「最近打开」出现/消失无关。
                       窄屏列折行由 body 的 `flex-wrap` 承接（原本挂在 `.sb-pop` 上）。 -->
                  <div class="sb-pop-body">
                    <div v-for="sg in it.groups" :key="sg.label" class="sb-pop-col">
                      <div v-if="sg.label" class="sb-pop-hd">{{ sg.label }}</div>
                      <!-- v390 · L1「双入口」：一行 = 两个可点区域。
                           左 = 对象名 → 列表页（或页内页签）；右 = 「创建」→ 新建页。
                           ⚠️ 右边的「＋」是否出现，**已经**在 `resolveNavItem` 里按
                              `canDo(create.module,'create')` 判过了 ⇒ 模板里不补判据。 -->
                      <!-- v395：`key` 必须带上 `q` —— 「自提订单 / 自提退单 / 车销订单 …」
                           是**同一 path、不同 query** 的几条，只按 path 拼 key 会重复。 -->
                      <div v-for="x in sg.items" :key="x.path + (x.tab || '') + (x.q ? JSON.stringify(x.q) : '')" class="sb-pop-row">
                        <!-- v851：圆点按「这一行有没有常驻右侧按钮」分两处渲染。
                             · 有「创建 / 明细」⇒ 排在所有按钮之后（v850 老板要求）；
                             · 没有 ⇒ 紧跟条目名。否则 `.sb-pop-item{flex:1}` 会把行末圆点
                               甩到列右端 —— 11 个区实测名字→圆点 14~110px（数据报表最远）。
                             `rowTail()` 只看静态 create/drill，**不含动态徽标**：徽标随后端
                             待办数出现/消失，拿它定位置会让圆点来回跳。
                             v849 身份判据一字未动，两个分支互斥 ⇒ 不会一行出两个点。 -->
                        <router-link :to="navTo(x)" class="sb-pop-item" :class="{cur: isCur(x)}" @click="onPick(x)"><Icon :name="x.icon" :size="16" /><span>{{ x.name }}</span>
                          <i v-if="isTabOpen(x) && !rowTail(x)" class="sb-pop-dot" title="已打开" aria-label="已打开"></i>
                        </router-link>
                        <!-- v640（2026-10-22）：借鉴舟谱「弹窗内汇总行直接挂明细入口 + 状态标签」。
                             ① `x.drill`（明细）：与舟谱「明细」次级入口同形态 —— 点开对应明细报表，
                                一步从汇总下钻到明细，不用另去侧栏找。仅当目标页真实存在才配，
                                绝不挂空链接（未接通的行保持纯汇总，避免死链）。
                             ② `x.badge`（状态标签）：与舟谱「可催收」同形态 —— 在入口层就提示"有事要做"。
                                tone=danger 沿用舟谱红（这是逾期催收状态、非股价涨跌，红=紧急合理）；
                                其余场景默认 warn（琥珀）以防与 A 股红涨惯例混淆。 -->
                        <span v-if="badgeOf(x)" class="sb-pop-badge" :class="'tone-' + (badgeOf(x).tone || 'warn')">{{ badgeOf(x).text }}</span>
                        <router-link v-if="x.drill" :to="navTo({ path: x.drill })" class="sb-pop-drill"
                                     :title="'查看『' + x.name + '』明细'" :aria-label="'查看『' + x.name + '』明细'" @click="onPick(x.drill)">明细</router-link>
                        <router-link v-if="x.create" :to="navTo(x.create.to)" class="sb-pop-new"
                                     :title="x.create.title || ('新建' + x.name)"
                                     :aria-label="x.create.title || ('新建' + x.name)" @click="areaClose"><Icon name="plus" :size="14" /><span>创建</span></router-link>
                        <!-- v850/v851：有常驻右侧按钮时，圆点在**「创建」按钮之后**（整行最末）。 -->
                        <i v-if="isTabOpen(x) && rowTail(x)" class="sb-pop-dot" title="已打开" aria-label="已打开"></i>
                      </div>
                    </div>
                  </div>
                </div>
              </Teleport>
            </div>
          </template>
        </nav>
        <!-- v623（2026-10-19）：阿里云备案核查（2026-10-22 17:00 截止）要求 hergent.cn
             网站底部正确悬挂备案编号且编号链接指向工信部（beian.miit.gov.cn）。
             登录后的主界面此前**一份备案号都没有**（只有未登录的 Login.vue 底部有）⇒
             桌面侧栏底部补一份 11px 灰字。
             · 折叠态（sidebarOpen=false，侧栏约 60px）放不下 ⇒ v-if 隐藏；
             · 手机端侧栏整体 display:none（见文末媒体查询）⇒ 自动不显示，无额外判据；
             · 纯展示 + 外链工信部，无点击态业务逻辑，样式随主题变量走。 -->
        <div v-if="store.ui.sidebarOpen" class="sb-beian">
          <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">鄂ICP备2026027973号-1</a>
        </div>
      </aside>

      <!-- 侧栏拖拽手柄（桌面、展开时可见） -->
      <div v-show="store.ui.sidebarOpen" class="sb-resizer" :class="{active:resizing}" @mousedown.prevent="startResize" title="拖动调整侧栏宽度"></div>

      <!-- 内容区 -->
      <main class="content">
        <!-- v720：页面大纲根节点（读屏可见、视觉不可见）。放在标签栏之前 ——
             读屏用户进来先听到「这是哪一页」，再听到标签与内容。
             页面自己有可见 h1 时 `showSrH1=false`，不会出现一页两个 h1。 -->
        <h1 v-if="showSrH1 && srTitle" class="sr-only">{{ srTitle }}</h1>
        <!-- 全局标签栏：独立成行，位于顶栏正下方、滚动区 `.view-wrap` **之前**。
             🔴 v396 约束：标签栏必须在滚动区之外，否则长页面滚动时标签跟着滚走。
                放在这里（`.content` 的 flex 纵向第一项、`flex-shrink:0`）⇒ 不滚，
                同时恢复「顶栏一行 + 标签栏一行」的两行布局（对齐早期版本）。 -->
        <TabBar @refresh="onTabRefresh" @close="onTabClose" />
        <div class="view-wrap">
          <!-- 🔴 `:key="viewKey"` 只含**刷新计数**，不含 `route.fullPath` —— 这是刻意的：
               含 fullPath 会让「页内切 tab」（`?tab=` 变化）把整页组件重建，
               连数据一起重拉（`Forecast.vue` 有 6000+ 行、切个页签重载一次代价很大）。
               同 path 不同 query 的状态同步由各页**自己 watch 路由**完成
               （`Rebate.vue` / `LossAccounting.vue` 已是这么写的）。
               而跨 path 切换时组件类型本身就变了 ⇒ Vue 自然重建，无需 key 帮忙。 -->
          <router-view v-slot="{ Component }">
            <Transition name="page" mode="out-in">
              <component :is="Component" :key="viewKey" />
            </Transition>
          </router-view>
        </div>
      </main>
    </div>

    <!-- 移动端底部 Tab
         v311b（2026-09-28）：由**手写 3 条**改为读 `mnavItems`（源自 `NAV`）——
         名字/图标/路径只有一份 ⇒ 不可能再出现"同一页两个名字"。
         ⚠️ 图标一律 `<Icon>`（全站规范）；`more-horizontal` 是抽屉开关，无对应路由，故不进 NAV。 -->
    <nav class="mnav">
      <router-link v-for="it in mnavItems" :key="it.path" :to="it.path" class="mnav-item" @click="store.ui.mobileDrawer=false"><Icon :name="it.icon" :size="18" /><span>{{ it.name }}</span></router-link>
      <button class="mnav-item" @click="store.ui.mobileDrawer=!store.ui.mobileDrawer"><Icon name="more-horizontal" :size="18" /><span>更多</span></button>
    </nav>

    <!-- 移动端更多抽屉 -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="store.ui.mobileDrawer" class="md-overlay" @click="store.ui.mobileDrawer=false"></div>
      </Transition>
      <Transition name="sheet">
        <div v-if="store.ui.mobileDrawer" class="md-sheet">
          <div class="md-grab"></div>
          <!-- v311（2026-09-28）：手机抽屉与桌面侧栏**共用同一份 `NAV`**（去掉底部栏已有的三项），
               分组与显隐一起算。⚠️ 桌面清干净了、手机还留着旧入口，是这类改造最常见的漏 ——
               所以两边都从这里取，别再手写第二份。
               v390：分组标题从「经营 / 核算 / 配置」改由**职能区自己的名字**当路标
               （8 项平铺后没有组名了，而平铺出来有 15+ 条，没有路标比桌面还难找）。
               v393（2026-10-07）批次 6.1：**手机端「＋」补上了**（§七 要求抽屉条目右侧放 ＋）。
                  当初刻意留空是因为「唯一带 `create` 的条目 = 历史期次，而它的 `path`
                  `/forecast` 属底部栏 ⇒ 不会出现在抽屉里」—— 写下来就是**永不执行的死分支**。
                  现在进销存条目（`/inventory/purchase`、`/inventory/sale`，**不在底部栏**）
                  已落地 ⇒ 这一行才真的能被点到。桌面弹窗写「创建」二字（横向有余量），
                  手机横向紧 ⇒ 只放 `＋` 图形（与 `sb-pop-new` 同一个 `create` 数据源，
                  `resolveNavItem` 已按 `canDo` 收口，模板里不补判据）。 -->
          <template v-for="g in drawerGroups" :key="g.label || g.items[0].path">
            <div v-if="g.label" class="md-group-hd">{{ g.label }}</div>
            <div v-for="it in g.items" :key="it.path + (it.tab || '')" class="md-row">
              <router-link :to="navTo({ path: it.path, tab: it.tab })" class="md-item" @click="store.ui.mobileDrawer=false"><Icon :name="it.icon" :size="18" />{{ it.name }}</router-link>
              <router-link v-if="it.create" :to="navTo(it.create.to)" class="md-item-new"
                           :title="it.create.title || ('新建' + it.name)"
                           :aria-label="it.create.title || ('新建' + it.name)"
                           @click="store.ui.mobileDrawer=false"><Icon name="plus" :size="16" /></router-link>
            </div>
          </template>
        </div>
      </Transition>
    </Teleport>

    <!-- AI 副驾全局抽屉 -->
    <CopilotDrawer />

    <!-- 通知面板（P0-1a：把只写不读的 message_center 接出来） -->
    <NotificationPanel :open="notiOpen" @close="notiOpen=false" @unread="notiUnread=$event" />

    <!-- 空闲自动登出（30 分钟无操作；到期前 60 秒倒计时可续期） -->
    <IdleTimeout :idle-minutes="30" :warn-seconds="60" @timeout="onIdleTimeout" />

    <!-- 命令面板（⌘Shift+K） -->
    <CommandPalette v-model="cmdOpen" />

    <!-- 修改资料弹窗 -->
    <div v-if="profileOpen" class="pf-mask" @click.self="profileOpen=false">
      <div class="pf-modal">
        <div class="pf-hd">修改资料</div>
        <div class="pf-bd">
          <label class="pf-field">
            <span>显示昵称</span>
            <input v-model="profileForm.display_name" maxlength="20" placeholder="界面上显示的名字" />
          </label>
          <label class="pf-field">
            <span>登录账号</span>
            <input v-model="profileForm.username" maxlength="32" placeholder="登录时输入的账号" />
            <small>修改后，下次请用新账号登录</small>
          </label>
          <div v-if="profileMsg" class="pf-msg" :class="profileOk ? 'ok' : 'err'">{{ profileMsg }}</div>
        </div>
        <div class="pf-ft">
          <button class="pf-btn" @click="profileOpen=false">取消</button>
          <button class="pf-btn primary" :disabled="profileSaving" @click="saveProfile">{{ profileSaving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { store, toast, setTheme, clearChatCache, canDo } from '../store'
import { auth, api, resetTenantContext } from '../api/client'
import CopilotDrawer from './CopilotDrawer.vue'
import NotificationPanel from './NotificationPanel.vue'
import CommandPalette from './CommandPalette.vue'
import WeatherWidget from './WeatherWidget.vue'
import IdleTimeout from './IdleTimeout.vue'
import Icon from './Icon.vue'
/* v1009（阶段 0-3）：顶栏「搜单号」—— 只按单号查（`/api/psi/doc-search`）。
   状态文案复用 `constants/psiLabels.js` 的四张词表，不在这里另造一份中文。 */
import { psiApi } from '../api/psi'
import { PO_STATUS, SO_STATUS, TRANSFER_STATUS, textOf, fmtMoney } from '../constants/psiLabels'
import TabBar from './TabBar.vue'
import { messagesApi } from '../api/modules'
/* v267：侧栏「预报订单管理」（v390 前的名字是「预报订货管理」）按角色可见性 —— 判据是
   后端同一份白名单的前端镜像（`roles.js::FORECAST_SUMMARY_ROLES`，护栏 AST 校验）。
   v291 起它已收敛进 `pages.js`：本文件只调 `canSee(path)`，不自己写名单。 */
import { canSee } from '../constants/pages'
/* v449：进销存 7 个建单页的路径**唯一来源**在 `pages/inventory/new/docTypes.js`。
   🔴 侧栏这里只引用、不重抄 —— 路径字符串抄两份，改一处漏一处就是一堆静默 404
      （侧栏点「＋」没反应，而控制台干干净净）。 */
import { DOC_PATHS } from '../pages/inventory/new/docTypes.js'
/* v396（2026-10-08）：全局标签栏状态（模块级单例，见该文件头）。
   v849：`tabKey` 一并引过来 —— 弹窗「最近打开」的身份键必须用标签栏**同一份**归一实现，
   不另造第二套 query 拼接。 */
import { useTabs, tabTitle, tabKey } from '../composables/useTabs'
/* v396：`effTab` = 「有效子页」—— URL 省了 `?tab=` 时按默认子页算（见该文件头）。 */
import { effTab } from '../constants/tabTitles'

/* ---------------------------------------------------------------------------
   v311（2026-09-28）：侧栏导航表 —— 桌面侧栏 / 手机底栏 / 手机抽屉的**唯一来源**
   ---------------------------------------------------------------------------
   当时的两次结构变更：「渠道与价格」并入档案管理当页签、「AI 中心」并入 AI 引擎当页签，
   侧栏从 12 项平铺变 **3 组 10 项**（分组标题：经营 / 核算 / 配置）。
   ⚠️ **v390（2026-10-07）已把分组标题去掉**（改为 8 项平铺 + 6 个职能区弹窗）——
      结构与取舍见紧邻下方的 v390 段；本段只保留 v311 留下的那条**方法论**，它仍然成立：

   🔴 为什么把导航写成表、而不是继续手写 `<router-link>`（v311 最关键的一个决定）：
      分组标题只有在「本组至少有一项可见」时才该出现。若标题的显示条件另写一份清单
      （`paths.some(canSee)`），就与各条目的判据组成**两份实现** —— 漂移那天会出现
      「有标题、下面空着」或「有条目、没有标题」。表驱动之后，标题**由条目算出来**，
      结构上不可能不一致。**v390 的「空列 / 空区自动隐藏」是同一条纪律的延续**：
      不是模板里补 `v-if`，而是让 `resolveNavItem` 从条目算出来。

   ⚠️ 判据全部落在 `canSee(path)`（→ `constants/pages.js` 一张表）。
      **不要**在这里写角色硬编码，也**不要**在模板里再补 `v-if`：
      v291 立下的规矩是「要改'谁看得见哪一页'，只改 (pages.js)」。
   ⚠️ 图标名必须真实存在于 `Icon.vue`（自带 70+ 个）。写错**不报错** ——
      `Icon.vue` 的兜底是 `ICONS.settings`，会静默显示成齿轮，肉眼很难发现配错了。
   --------------------------------------------------------------------------- */
const NAV = [
  /* ---------------------------------------------------------------------------
     v390（2026-10-07）批次 3 · 侧栏 L1–L2：**8 项平铺**（v390 当时是 2 直达 + 6 职能区；v396 起「目标与返利」由直达项升为职能区 ⇒ **当前 1 直达 + 11 职能区**——v465 按舟谱形态补「仓配管理 / 资金管理 / 市场营销 / 数据报表」四区）
     ---------------------------------------------------------------------------
     老板拍板（依据《侧边栏归类结构重规划》v5 §10.3.4）：
       · 一级项由「3 组 11 项」改为 **8 项平铺** —— 并且**去掉分组标题**：6 个职能区
         本身就是归类，再叠一层 11px 小字既占高度，「核算」这种只剩 2 项的组
         还会显得比内容重（老板 2026-10-07 二次确认时选的就是这一版）。
       · 「订货管理」→「**预报订单管理**」（弹窗按 `Forecast.vue` **现成的 4 个子页**组织；
         其中的页内页签条已于 v405 退役，见本节 ② 的注释）；
       · 「目标与返利」**补回为直达项**（§10.3：它页内 6 页签、侧栏本就只应有一个入口 ——
         与 v303/v375 那两条「不新增侧栏」的约定一致）；
       · 「进销存」由扁平项**升级成职能区**：采购 / 销售 / 库存 / 往来 / 其他 **5 列先立住**，
         批次 5 的页面落位后自动补齐。空列由 `resolveNavItem` 收口 ⇒ **不会露出空标题**。

     条目有两种形态（判据就是结构本身 —— `it.groups` 在不在，**没有任何权限判断**）：

       ① 扁平直达项 `{ path, name, icon }`
          一级项**就是页面**（模板渲染成 `<router-link>`）。

       ② 职能区 `{ key, name, icon, path?, groups: [{ label, items }] }`
          · `groups` —— 弹窗里的分列。一级项**不是一个页面**（模板渲染成 `<button>`，
            悬停展开 / 点击固定，见下方 `areaToggle`）。
          · `path`（可选）—— 本区的**准入锚点页**，只有两个用途，且都只有一份实现：
              a) 权限闸门：`canSee(path)`（→ `pages.js`，**不在这里另立角色名单**）；
              b) 手机底部栏按它取名字/图标（`mnavItems`，见 `MNAV_PATHS`）。
          🔴 有的区写了 `path`、有的没写 —— 这是**判断**，不是遗漏；理由写在 `resolveNavItem`。

     🔴 三条不许破的约束：
       1. **可见性唯一源 = `canSee(path)` → `pages.js`**。弹窗只负责**排版**，模板里
          **不补任何 `v-if`**（v291 纪律）；空列 / 空区由 `resolveNavItem` 算出来收口
          （v311 纪律：标题与显隐都从条目算，绝不写第二份判据）。
       2. **一级项的 `path` 不是 `to`** —— 职能区的一级项永不导航（`/archive` 这类
          已存书签的路由**保留**，深链照常可达，落回第一个可见页签）。
       3. **图标名必须真实存在于 `Icon.vue`** —— 写错**不报错**：`Icon.vue` 的兜底是
          `ICONS.settings`，会静默显示成齿轮。本表用到的名字已逐个核对在库。
     -------------------------------------------------------------------------- */
  /* ① 直达（与 v303/v375「页内页签型模块不新增侧栏」同族：一页 + 页内页签 ⇒ 不做弹窗） */
  { path: '/workbench', name: '经营工作台', icon: 'grid' },

  /* ② 预报订单管理 › —— 全部子页本来就是同一页：`Forecast.vue` 用 URL 的 `?tab=` 区分子页
     （v265；🔴 v424 起 `TAB_KEYS` = `summary/history/config/config-auto/config-remind/config-template/target`
     —— 共 **7** 个，其中 4 个 `config*` 是「报单配置」按入口拆出的四页，见下方第二列）
     ⇒ 弹窗条目直接带 `tab` 就能直达，**零新页**。
     （原为 L1「双入口」试点区；🔴 **v407 起本区不再挂 `create`** ——
        各条全是**单入口**，原因见下方「历史期次」条目的注释。）
     🔴 v405（2026-10-08）：该页的**页内页签条已退役** ⇒ 本弹窗（桌面）是这些子页的
        **唯一常规入口**，手机上另由抽屉摊平 + 底部栏承担（见 `EXPLODED_PATHS` 注释）。
        少一条就会把某个子页关在门外（`summary` 那条就是这么补上的；v424 补的是
        「报单对象」那一列共 4 条 —— 它们原先是同一张长页面里的四块）。 */
  {
    key: 'forecast', name: '预报订单管理', icon: 'line-chart', path: '/forecast',
    groups: [
      { label: '预报订单', items: [
        /* 🔴 v405（2026-10-08）：本条是**页内页签退役后补的入口**，别当成冗余删掉。
           为什么必须有：`summary`（本期预报 / 主表）此前**只靠页内那条页签条**进去；
           删掉页签条后，桌面上仅剩「历史期次」行那个「＋」，而它受
           `canDo('data','create')` 收口 ⇒ **只读角色会进不去本页的主表**。
           条目不带 `tab` ⇒ 落在默认子页 `summary`（`SUB_TITLES['/forecast']._default`），
           与底部栏 `/forecast` 是同一个落点（`isCur` 靠 `effTab` 归一，见其注释）。
           🔴 **v407（2026-10-08）**：它与下面「历史期次」行的「＋」落点曾有完全相同
           （都是 `/forecast`）⇒ 老板判定「功能重复」，**那个「＋」已删除**。
           故自本条起判据收紧：**它是本页主表在桌面弹窗里的唯一入口** ——
           删掉它，只读角色就再也进不去主表（比 v405 时更硬）。 */
        { path: '/forecast', name: '本期预报', icon: 'grid' },
        /* 🔴 v407（2026-10-08）：本条**原挂 `create`**（L1 双入口试点，计划 §3.1）——
           那个右半「＋／创建」的 `to` 是 `/forecast`，与**上一行「本期预报」同一落点**
           ⇒ 老板判定「功能重复」，要求撤掉。现回归**单入口**：
           只有左半 对象名 → `/forecast?tab=history`（历史期次 = 列表页）。

           ⚠️ 撤的是**本条这一份 `create` 数据**，不是 L1 双入口机制本身 ——
             机制与 `canDo(create.module,'create')` 收口原样留在 `resolveNavItem`，
             进销存区（采购单/采购退货单/自提·车销·调拨各单）7 条仍在用；
             本区只是**不再需要**它（四个子页都是纯导航）。
           ⚠️ 「新建期次」这个**动作**没消失 —— 它落在「本期预报」页内
             （`Forecast.vue` 9 处新建/创建/推送审批按钮判 `canDo('data','create')`）；
             本条目自始至终只负责**导航**，从不负责那个动作。 */
        { path: '/forecast', tab: 'history', name: '历史期次', icon: 'history' },
        { path: '/forecast', tab: 'target',  name: '商品目标', icon: 'bars' }
      ] },

      /* 🔴 v424（2026-10-10）：**「报单配置」由一条条目升为一个分组**（第二列）。
         为什么：报单配置原是一张长页面，把「运行参数」（报单自动化 / 报单提醒设置 /
         模板参数）压在上半屏、「报单对象」列表压在下半屏 ⇒ **首屏放不下全部配置项**，
         用户必须上翻才能看全。拆成四个入口后，四条**同列纵向排列**、一屏可见。
         ⚠️ 顺序 = **使用频率**（老板口径：从上到下、常用的在前）：
             ① 报单对象 —— 日常改配置就是改它（门店/仓 ↔ 报单人的对应表）；
             ② 报单自动化 —— 看/调开表关单节奏与未来期次预览；
             ③ 报单提醒设置 —— 偶尔调催报策略；
             ④ 模板参数 —— 装好后基本不动（公司名 / 业务员 / 部门）。
         调整顺序只需改本列条目次序，**不要**动 URL 键（那是深链与标签栏的身份）。
         ⚠️ 这四条各自是一个 `?tab=` 子页（`Forecast.vue::TAB_KEYS`）——
            本条只负责导航；四个子页**没有**页内页签条（v405 起退役）⇒ 本列是它们
            在桌面上的**唯一常规入口**，手机上另由抽屉摊平（见 `EXPLODED_PATHS`）。
            🔴 删任意一条 = 把那个子页关在门外（本条与 v405「本期预报」那条同理）。 */
      { label: '报单配置', items: [
        /* 报单对象：`tab=config` 这个键**不许改** —— 它是旧深链的落点
           （`ProductTarget.vue::goReportMapping` 与 `EmployeeArchive.vue`
           的「去修配置」都写死 `?tab=config`），改名即断链。 */
        { path: '/forecast', tab: 'config',          name: '报单对象',     icon: 'link' },
        { path: '/forecast', tab: 'config-auto',     name: '报单自动化',   icon: 'refresh' },
        { path: '/forecast', tab: 'config-remind',   name: '报单提醒设置', icon: 'bell' },
        { path: '/forecast', tab: 'config-template', name: '模板参数',     icon: 'template' }
      ] }
    ]
  },

  /* ③ 进销存 › —— v380 自研新能力。🔴 `path: '/inventory'` 是本区的**闸门**，必须有：
     区内「库存效期补录」挂的是**宽模块** `stock`（BIZ_ROLES ∩ stock ⇒ 业务员/会计/主管都可能有），
     若不设闸门，一个叫「进销存」的区会出现在这些人侧栏里 —— 而按 v380 闸门它**只该给老板/管理员**。

     v393（2026-10-07）批次 6.1：批次 5 的八页**已上线但只能手敲 URL**，本次把入口挂进来。
     🔴 **不给每条 `path` 单独登记权限**：`pages.js` 里只有 `/inventory` 一行
        （`module:'inventory'` + `ADMIN_ROLES` + `lock:true`），八条子路由靠 `ruleFor`
        **逐级去尾匹配**继承它 —— 已实测 20/20（计划 §七 硬约束③：**不改 `pages.js`**）。
     ⚠️ 「往来」列**仍是空数组**：往来账页面还没做 ⇒ 被 `resolveNavItem` 过滤掉，
        界面上不出现空标题。页面做出来时往这一列加条目即可，**不要**先把标题立起来。 */
  {
    key: 'psi', name: '进销存', icon: 'package', path: '/inventory',
    groups: [
      /* 🔴 L1「双入口」（计划 §3.1）：左半（条目名）→ 列表页；右半「＋ / 创建」→ 独立新建页。
         `module: 'inventory'` 取自**本能力自己的模块名**（`server.py::_PATH_MODULE_MAP` 里
         `/api/psi` 归 `inventory`）—— 照抄同一个键，不新造（v335 纪律：键写错会 fail-closed
         把「＋」全藏掉）。收口在 `resolveNavItem`：`canDo('inventory','create')`。 */
      /* 🔴 v395（2026-10-08）：单据类型**进 URL**（`q`）—— 按舟谱「采销管理」的
         「业态 × 订单/退单」拆入口。
           · 左半（条目名）→ `/inventory/sale?type=…&kind=…`（列表页按此预筛选）；
           · 右半「＋」→ 原为 `/inventory/sale/new` 带同一份 `q`（新建页预置类型）。
         🔴 **v449（2026-10-11）左半不变、「＋」改了落点**：老板拍板「为每一种不同
            类型的单据分别建立独立的页面，而不是继续共用同一页面」⇒ 7 种单据各有
            自己的路径（`DOC_PATHS`），「＋」直接指向它们。见下方那段注释。
         ⚠️ 老板 2026-10-08 拍板两条：① **没有访销业态**（舟谱有的「访销订单/退单」
             我们不立）；② **先立入口** —— 车销与退单目前生产零数据，能力后补。 */
      /* 🔴 v449（2026-10-11）第二处变化：**「＋」不再需要 `q`**。
         拆分前所有「＋」都指向同一批新建页，靠 `q` 里的 `type` / `kind` 预置单据类型；
         现在每种单据有**自己的路径**（`DOC_PATHS`）⇒ 路径本身就把类型说清楚了。
         ⚠️ **左半（条目名 → 列表）的 `q` 保留不动**：列表页仍是同一批（销售单列表
            按 `type` / `kind` 预筛选），那条机制没变、也不该变（列表页拆成 5 个
            是另一件事，不在本轮范围）。
         ⚠️ 调拨的「＋」现在指向 `/inventory/transfer/new` —— 那是**双仓**调拨单
            （`transfer_orders` 表），与列表页看到的「舟谱导入的 `order_type=transfer`
            销售单」**不是同一批数据**。这是已知差距，见 `TransferDocForm.vue` 文件头。 */
      /* v993（P1-D1）对标舟谱「综合管理」列 —— 「单据中心」（只读混合流水）。
         🔴 不设 create：这是查流水的视图，舟谱也只有一个「导出」，无创建/批量。
         v999（P1）：综合订单已挂同一列 —— 生产 tenant_10 已有真实退货单（v995 固化），
         可按「客户 + 订单日期」聚合出净额；tenant_1 退货表仍 0 行，打开只见销售，如实显示。 */
      { label: '综合', items: [
        { path: '/inventory/documents', name: '单据中心', icon: 'audit' },
        { path: '/inventory/composite-orders', name: '综合订单', icon: 'receipt' }
      ] },
      { label: '采购', items: [
        { path: '/inventory/purchase', name: '采购单', icon: 'inbox', q: { kind: 'order' },
          create: { to: { path: DOC_PATHS.purchaseOrder }, module: 'inventory', title: '新建采购单' } },
        { path: '/inventory/purchase', name: '采购退货单', icon: 'undo', q: { kind: 'return' },
          create: { to: { path: DOC_PATHS.purchaseReturn }, module: 'inventory', title: '新建采购退货单' } }
      ] },
      { label: '销售', items: [
        { path: '/inventory/sale', name: '自提订单', icon: 'store', q: { type: 'self_pickup', kind: 'order' },
          create: { to: { path: DOC_PATHS.selfPickupOrder }, module: 'inventory', title: '新建自提订单' } },
        { path: '/inventory/sale', name: '自提退单', icon: 'undo', q: { type: 'self_pickup', kind: 'return' },
          create: { to: { path: DOC_PATHS.selfPickupReturn }, module: 'inventory', title: '新建自提退单' } },
        { path: '/inventory/sale', name: '车销订单', icon: 'smartphone', q: { type: 'vehicle_sale', kind: 'order' },
          create: { to: { path: DOC_PATHS.vehicleSaleOrder }, module: 'inventory', title: '新建车销订单' } },
        { path: '/inventory/sale', name: '车销退单', icon: 'undo', q: { type: 'vehicle_sale', kind: 'return' },
          create: { to: { path: DOC_PATHS.vehicleSaleReturn }, module: 'inventory', title: '新建车销退单' } }
      ] },
      /* 调拨在舟谱里是独立一列；v449 起我方也是独立的页面与数据表（见上）。 */
      { label: '调拨', items: [
        { path: '/inventory/transfer', name: '调拨单', icon: 'refresh',
          create: { to: { path: DOC_PATHS.transferOrder }, module: 'inventory', title: '新建调拨单' } }
      ] },
      /* 🔴 v515（2026-10-15）**整列移除「库存」**：老板拍板「库存查询 / 库存效期补录
         已在其它模块实现，无需在此重复暴露」⇒ 原列两条全部撤下：
           · 库存查询（`/inventory/stock`）→ 侧栏唯一入口移到**仓配管理区**「库存查询」列；
           · 库存效期补录（`/data-fill`）→ 侧栏唯一入口同样在仓配管理区，另由设置页 /
             货损页 / 算工资页的「去补录」按钮与命令面板承接。
         ⚠️ **只删菜单项，路由与 `pages.js` 登记一行不动** —— 两者仍被别处依赖：
             · `/inventory/stock` ← 进销存工作台 `InvWorkbench.vue`「去库存查询看是哪些」、
               仓配管理区侧栏条目；
             · `/data-fill` ← 设置页 / 货损计算工作流 / 算工资工作流的 `router.push`
               与 `canSee('/data-fill')` 守卫、命令面板、副驾下钻 `drillTo('#/data-fill')`。
             删路由 = 这些跳转全断；删 `pages.js` 的 `/data-fill` 登记 = 门禁从
             `BIZ_ROLES` **放宽**给所有人（`ruleFor` 对未登记 path 一律放行，v499 教训）。
         ⚠️ 页面文件 `InvStock.vue` / `DataFill.vue` **保留**（仍被上述模块调用）。
         ⚠️ 本列撤空后整列消失（`resolveNavItem` 收口，同「往来」空列）；此处**不留空标题** ——
            这两项是「迁走」而非「待建」，将来也不会回填空列。 */
      { label: '往来', items: [] },
      { label: '其他', items: [
        // 进销存工作台（v392 起真身 = `pages/inventory/InvWorkbench.vue`：4 个 KPI +
        // 临期六档 chips；v380 的 82 行占位页 `Inventory.vue` 已删）。
        { path: '/inventory', name: '进销存总览', icon: 'activity' },
        // v525（P1-2 多级可配审批）：待我审核（所有 inventory 用户可见，继承父级 PSI_ROLES）；
        // 审批链配置（仅管理员，靠 pages.js 窄名单 ADMIN_ROLES 隐入口，与后端 `_admin` 双保险）。
        { path: '/inventory/approvals', name: '待我审核', icon: 'audit' },
        { path: '/inventory/flow-config', name: '审批链配置', icon: 'settings' },
      ] }
    ]
  },

  /* ③b 仓配管理 › —— v465（2026-10-11）：按舟谱「仓配管理」弹窗的**四列结构**复刻
     （仓库作业 / 配送作业 / 库存作业 / 库存查询；截图见 `~/Documents/舟谱截图/侧边栏弹窗截图`）。
     条目落点（老板拍板「全复刻 + 占位页」）：
       · 有真实页面的挂现有路径：库存查询（`/inventory/stock`）、
         库存效期补录（`/data-fill`）、P0 三页（效期预警表 / 车辆库存查询 / 库存预警）；
       · 没有的挂**共享占位骨架**（`/wh/*`，`pages/Placeholder.vue`「开发中」卡）——
         对齐 v395 打印先例「先立入口、不留死链」，登记与可见性见
         `pages.js::PLACEHOLDER_PAGES`（v465 段）。
     🔴 **v472（2026-10-12）起本区写 `path` 锚点**（原为"故意不写"，见下）：
        老板要求四区（仓配/资金/市场/报表）开发期**只有 boss 可见** ⇒ 区内的
        `/inventory/stock`（ADMIN_ROLES）、`/data-fill`（BIZ_ROLES）等**跨区共享条目**
        仍对别人可见，光收窄 `/wh/*` 条目**拦不住整区**（列内有一条可见 ⇒ 区就冒出来）。
        ⇒ 按 `resolveNavItem` 的锚点机制，用 `/wh/inbound`（本区自己的页，已是 boss 硬锁）
        当准入闸门，整区随它一起消失。
        ⚠️ 代价（**已知且接受**）：锚点比"任一子条目"更严 —— 将来给某个角色单独放开
        `/data-fill` 之类的共享条目时，本区**仍不会**对他出现。那正是"整区只给老板"的含义。
     历史决策（v465 原文，留档说明为什么当时不写）：区**不写 `path`**（与 ⑦ 档案管理同类）——
        区内条目各挂各的模块（`/inventory/stock` 是 ADMIN_ROLES、`/data-fill` 是 stock+BIZ_ROLES、
        `/wh/*` 混挂真实页与占位页），拿一个锚点当闸门会错放或错藏；
        空区由 `resolveNavItem` 收口（一条都不可见时整区消失）。
        —— v472 之所以敢反过来写锚点：四区**整区同档**（全 boss 硬锁），"错放/错藏"的前提消失了。
     🔴 **v465c（2026-10-11）剔除「调拨单」**：老板明确「调拨订单已在进销存模块实现，
        须从本模块功能清单中剔除，不再开发」⇒ 本区不再挂 `/inventory/sale?type=transfer`。
        调拨单的**唯一入口 = 进销存区**（`type:'inventory'` 区内同款条目）。
        ⚠️ 舟谱原弹窗两区重复挂调拨/库存查询，我方**不照抄这处重复** ——
        「同一单据只留一个入口」优于「形态复刻」。 */
  {
    key: 'wh', name: '仓配管理', icon: 'toolbox', path: '/wh/inbound',
    groups: [
      /* 🔴 v465e（2026-10-11 仓配 P1）：原「仓库作业」一列 6 项**按方向拆成 3 列** ——
         入库 / 出库 / 盘点与策略。理由：这 6 项是三种**互不相干**的动作
         （收进来 / 发出去 / 对数与定规矩），平铺一列 6 行要逐行读完才知道谁跟谁是一对；
         拆成 3 列后「进出」的方向感一眼可见，与舟谱弹窗「同方向相邻」的排法一致。
         ⚠️ 条目本身一个没增没减（仍 6 项），只是分了列；可见性仍由 `pages.js` 的 `stock` + BIZ_ROLES 决定，
            本处不补任何判据。列数变多 → `.sb-pop-body` 的 `flex-wrap` 会在窄屏自动折行，
            不会挤没（v851 起 flex-wrap 挂在列容器上，原挂在 `.sb-pop`）。 */
      { label: '入库', items: [
        { path: '/wh/inbound',      name: '入库单',     icon: 'inbox' },
        { path: '/wh/other-in',     name: '其它入库单', icon: 'inbox' }
      ] },
      { label: '出库', items: [
        { path: '/wh/outbound',     name: '出库单',     icon: 'upload' },
        { path: '/wh/other-out',    name: '其它出库单', icon: 'upload' }
      ] },
      { label: '盘点与策略', items: [
        { path: '/wh/stocktake',    name: '盘点单',     icon: 'list' },
        { path: '/wh/strategy',     name: '出入库策略', icon: 'settings' }
      ] },
      { label: '配送作业', items: [
        { path: '/wh/delivery',     name: '配送单',       icon: 'smartphone' },
        { path: '/wh/driver-board', name: '司机任务看板', icon: 'users' },
        { path: '/wh/route-setup',  name: '线路设置',     icon: 'link' }
      ] },
      { label: '库存作业', items: [
        { path: '/wh/stocktake-diff', name: '盘点差异单',       icon: 'alert' },
        { path: '/wh/stocktake-full', name: '静态盘点单（整仓）', icon: 'list' },
        { path: '/wh/stocktake-part', name: '静态盘点单（部分）', icon: 'list' },
        { path: '/wh/pnl',            name: '损益单',           icon: 'coins' },
        { path: '/wh/combo',          name: '组合单',           icon: 'package' },
        { path: '/wh/split',          name: '拆分单',           icon: 'copy' }
      ] },
      { label: '库存查询', items: [
        { path: '/inventory/stock',  name: '库存查询',     icon: 'package' },
        { path: '/inventory/batch-trace', name: '批次追溯', icon: 'package' },
        { path: '/wh/vehicle-stock', name: '车辆库存查询', icon: 'smartphone' },
        { path: '/wh/expiry-report', name: '效期预警表',   icon: 'clock' },
        { path: '/wh/stock-alert',   name: '库存预警',     icon: 'alert' },
        { path: '/data-fill',        name: '库存效期补录', icon: 'paste' }
      ] }
    ]
  },

  /* ③c 资金管理 › —— v465：按舟谱「资金管理」弹窗四列复刻（客户 / 供应商 / 内部 / 库存成本）。
     🔴 条目**全部是占位页**（`/funds/*`）—— 往来账/收付款我们还没做（进销存区「往来」列
        仍是空数组，同一批规划）；先按老板拍板立入口，逐页落真身。
     🔴 v472（2026-10-12）：本区**已写成 boss 硬锁**（`BOSS_ROLES + lock`）⇒ 补 `path` 锚点
        `/funds/receipt`，整区只随它显隐。原文（v465）的"比其它三区窄一档
        （`[...ADMIN_ROLES,'accountant']`，业务员/主管不见）"已被 v472 取代 —— 现在
        **老板之外的任何人都不见**，包括管理员与会计。
     ⚠️ 「客户对账单」「资金余额表」在数据报表区会**再挂一次**（舟谱两区本就重复）；
        同一 path 两处入口是合法的（标签栏按 URL 去重）。 */
  {
    key: 'funds', name: '资金管理', icon: 'coins', path: '/funds/receipt',
    groups: [
      { label: '客户相关', items: [
        { path: '/funds/receipt',            name: '收款单',     icon: 'coins' },
        { path: '/funds/customer-fee',       name: '客户费用单', icon: 'receipt' },
        { path: '/funds/advance-receipt',    name: '预收款单',   icon: 'payment' },
        { path: '/funds/writeoff',           name: '核销单',     icon: 'check' },
        { path: '/funds/sales-settle',       name: '销货结算单', icon: 'receipt' },
        { path: '/funds/return-settle',      name: '退货结算单', icon: 'undo' },
        { path: '/funds/other-receivable',   name: '其他应收单', icon: 'receipt' },
        { path: '/funds/customer-statement', name: '客户对账单', icon: 'list' }
      ] },
      { label: '供应商相关', items: [
        { path: '/funds/payment',             name: '付款单',         icon: 'payment' },
        { path: '/funds/supplier-fee',        name: '供应商费用单',   icon: 'receipt' },
        { path: '/funds/advance-payment',     name: '预付款单',       icon: 'payment' },
        { path: '/funds/purchase-settle',     name: '采购结算单',     icon: 'receipt' },
        { path: '/funds/supplier-stmt-detail', name: '供应商对账明细', icon: 'list' },
        { path: '/funds/supplier-stmt',       name: '供应商对账单',   icon: 'list' }
      ] },
      { label: '内部相关', items: [
        { path: '/funds/internal-fee',   name: '内部费用单',   icon: 'receipt' },
        { path: '/funds/internal-income', name: '内部收入单',  icon: 'coins' },
        { path: '/funds/transfer',       name: '资金调拨单',   icon: 'refresh' },
        { path: '/funds/balance',        name: '资金余额表',   icon: 'bars' },
        { path: '/funds/flow',           name: '资金流水账',   icon: 'list' },
        { path: '/funds/bank-reconcile', name: '银行流水对账', icon: 'search' },
        { path: '/funds/reconcile',      name: '对账工作台',   icon: 'file-text' },
        { path: '/funds/staff-debt',     name: '员工欠款',     icon: 'users' }
      ] },
      { label: '库存成本', items: [
        { path: '/funds/cost-query',    name: '库存成本查询', icon: 'search' },
        { path: '/funds/cost-summary',  name: '库存成本汇总', icon: 'bars' },
        { path: '/funds/in-cost',       name: '入库核算单',   icon: 'audit' },
        { path: '/funds/out-cost',      name: '出库核算单',   icon: 'audit' },
        { path: '/funds/qty-cost',      name: '数量成本价',   icon: 'list' },
        { path: '/funds/cost-adjust',   name: '成本调价单',   icon: 'edit' },
        { path: '/funds/cost-abnormal', name: '成本异常调整', icon: 'alert' }
      ] },
      { label: '发票管理', items: [
        { path: '/invoice/sales',    name: '销项发票台账', icon: 'file-text' },
        { path: '/invoice/purchase', name: '进项发票台账', icon: 'file-text' },
        { path: '/invoice/config',   name: '开票配置',     icon: 'settings' }
      ] }
    ]
  },

  /* ④ 目标与返利 › —— v396（2026-10-08）：由**直达项升级为职能区**。
     🔴 这不是"顺手多做一个弹窗"，而是**退役页签的必需配套**：
        该页原有 6 个页内页签（仪表盘/目标配置/达成填报/返利结算/结算节奏/厂家承诺），
        本轮按 Q3 A 全部退役 ⇒ 若侧栏仍只有一条「目标与返利」，那 5 个子页就
        **再也到不了**（退役后侧栏弹窗是唯一入口）。
     ⚠️ `path: '/rebate'` 是本区闸门：`pages.js` 的 `/rebate` 行带 `roles`（销售相关），
        拿它当锚点与旧直达项**完全同源**，可见性一字未变。
     分两列（舟谱的"分组横排"）：目标（看数 / 配目标 / 填报）+ 返利（结算 / 节奏 / 承诺）。
     ⚠️ 条目自带 `tab` ⇒ `navTo` 会翻成 `?tab=`；URL 省略 tab 时按 `tabTitles.js`
        的 `_default` 归一（`/rebate` ≡ `/rebate?tab=dashboard`），标签不会重复。 */
  {
    key: 'rebate', name: '目标与返利', icon: 'target', path: '/rebate',
    groups: [
      { label: '目标', items: [
        { path: '/rebate', tab: 'dashboard', name: '仪表盘',   icon: 'activity' },
        { path: '/rebate', tab: 'rules',     name: '目标配置', icon: 'target' },
        { path: '/rebate', tab: 'achv',      name: '达成填报', icon: 'edit' }
      ] },
      { label: '返利', items: [
        { path: '/rebate', tab: 'contracts', name: '返利结算', icon: 'receipt' },
        { path: '/rebate', tab: 'settle',    name: '结算节奏', icon: 'calendar' },
        { path: '/rebate', tab: 'promises',  name: '厂家承诺', icon: 'shield' }
      ] }
    ]
  },

  /* ④b 市场营销 › —— v465（2026-10-11）：按舟谱「市场营销」弹窗四列复刻
     （市场管理 / 合约管理 / 物料管理 / 促销活动）。
     条目落点：全部是占位页（`/mkt/*`，见 `pages.js::PLACEHOLDER_PAGES`）。
     🔴 v498（2026-10-14）：「合约管理 › 供应商返利方案」**已删除** —— 它指向
        `/rebate?tab=rules`，与 ④ 目标与返利区的「目标配置」**是同一 path + 同一 tab**
        ⇒ 侧栏两个入口进同一个界面（老板实测发现，与 v497 删的「实时概览」同一类）。
        这是 v465 的权宜复用（当时没有独立页面，拿现成的返利规则页顶上），非设计意图。
     🔴 v499（2026-10-14）：同列「供应商返利试算」（`/mkt/supplier-rebate-calc`，占位页）
        **也已删除** —— 老板拍板：返利试算这类东西归「目标与返利」模块管（该区已有
        「返利结算」`/rebate?tab=contracts`），市场营销区不必再挂一条同名的占位入口。
        ⚠️ v498 时曾标注"名字相近但不是同一个东西、别一起删"—— 那条判断针对的是
        **误删风险**（两条都叫"供应商返利…"），不是"必须保留"；老板确认后本轮删掉。
     🔴 **`pages.js::PLACEHOLDER_PAGES` 里那条登记要保留**：本表**不生成路由**，只往
        `PAGE_RULES` 合并门禁（`BOSS_ROLES + lock: true`）；而 `ruleFor()` 对**未登记
        path 一律放行**（文件头 §四）⇒ 删登记等于把这条从"老板硬锁"**放宽成所有人
        可深链进入**。入口撤、门禁留，才是正确组合（与 v497/v498 同处理）。
        等它落真身时按 v465 的四步走：移出占位表 → 在 `PAGE_RULES` 写正式行 → 挂回入口。
     🔴 v472（2026-10-12）：可见性由 `BIZ_ROLES` **收成 boss 硬锁**（开发期只给老板）⇒
        补 `path` 锚点 `/mkt/display`（v498 删掉区内那条 `/rebate?tab=rules` 后，
        区内已全是 `/mkt/*`；锚点保留 —— 它是本区的默认落点，去掉会改变进区行为）。
     🔴 「随单返利/返利模板」等占位页落真身时，注意与 `/rebate` 的**口径分工**：
        目标与返利管「厂家给我们的返利」，市场营销管「我们给下游的返利/促销」——
        两边数据源不同，别合并。 */
  {
    key: 'mkt', name: '市场营销', icon: 'lightbulb', path: '/mkt/display',
    groups: [
      { label: '市场管理', items: [
        { path: '/mkt/display',    name: '陈列巡查', icon: 'search' },
        { path: '/mkt/lend',       name: '借货单',   icon: 'undo' },
        { path: '/mkt/return-goods', name: '还货单', icon: 'redo' },
        { path: '/mkt/writeoff',   name: '市场核销', icon: 'check' },
        { path: '/mkt/inspection', name: '市场检验', icon: 'alert' },
        /* v638（P2 市场区收口）：拜访计划落真身（复用 /api/reports/mkt-visit-plans），补侧栏锚点。 */
        { path: '/mkt/visit-plan', name: '拜访计划', icon: 'calendar' }
      ] },
      { label: '合约管理', items: [
        { path: '/mkt/presale-order',      name: '预订订货单',     icon: 'list' },
        { path: '/mkt/order-template',     name: '订货模板',       icon: 'template' },
        { path: '/mkt/rebate-template',    name: '返利模板',       icon: 'template' },
        { path: '/mkt/fee-contract',       name: '费用合同',       icon: 'book' },
        { path: '/mkt/prepay-contract',    name: '先付协议',       icon: 'receipt' }
        /* v499 已删：「供应商返利试算」/mkt/supplier-rebate-calc（见本区注释） */
      ] },
      { label: '物料管理', items: [
        { path: '/mkt/material',          name: '物料档案',   icon: 'package' },
        { path: '/mkt/material-use',      name: '物料领用单', icon: 'download' },
        { path: '/mkt/material-scrap',    name: '物料报废单', icon: 'trash' },
        { path: '/mkt/material-recycle',  name: '物料回收单', icon: 'refresh' },
        { path: '/mkt/material-sale',     name: '物料销售单', icon: 'store' },
        { path: '/mkt/material-transfer', name: '物料调拨单', icon: 'import' }
      ] },
      { label: '促销活动', items: [
        /* v537（2026-10-17 P2-1 二期）：6 个占位促销页合并为 1 个真身「买赠活动管理」。
           原 combo-gift/flash-price/gift/discount/with-order-rebate/buy-gift 占位入口已随
           PLACEHOLDER_PAGES 移除；买赠/满赠/满减等规则现在统一在 Promotions.vue 里按 promo_type 管理。 */
        { path: '/mkt/promotions', name: '买赠活动管理', icon: 'gift' }
      ] }
    ]
  },

  /* ⑤ 核算 › —— 损耗列**两条都挂**（老板 2026-10-07 拍板，与计划 §5.3 一致）：
     `/loss`（货损计算工作流）与 `/loss-accounting`（货损核算）曾是同一模块 `stock` 下的两页，
     v349 才把核算拆成窄模块 `loss` ⇒ 两条在侧栏并列才看得出是"一条链的两端"。 */
  {
    key: 'acct', name: '核算', icon: 'audit',
    groups: [
      { label: '损耗', items: [
        { path: '/loss', name: '货损计算工作流', icon: 'flame' },
        /* v396：`/loss-accounting` 拆成两条 —— 该页原有 2 个页内页签（仪表盘 / 数据填报），
           本轮按 Q3 A 退役 ⇒ 必须在这里各自成为条目，否则「数据填报」在手机上无处可去
           （手机端标签栏按 Q6 A 不出，抽屉是唯一入口）。 */
        { path: '/loss-accounting', tab: 'dashboard', name: '货损核算', icon: 'receipt' },
        { path: '/loss-accounting', tab: 'fill',      name: '货损填报', icon: 'edit' }
      ] },
      { label: '薪酬', items: [
        /* v960：算工资拆成三入口（仪表盘/设置/列表），同 `/loss-accounting` 的 tab 模式。
           三条都带 tab ⇒ 手机抽屉靠 EXPLODED_PATHS 摊平列出；URL 省略 tab 归一到 dashboard。 */
        { path: '/payroll', tab: 'dashboard', name: '工资仪表盘', icon: 'coins' },
        { path: '/payroll', tab: 'settings',  name: '工资设置',   icon: 'settings' },
        { path: '/payroll', tab: 'list',      name: '工资列表',   icon: 'receipt' },
        /* v965：提成页签（第 4 个）—— 提成单/货损系数/规则镜像。
           与上面三条同 tab 模式；URL 省略 tab 归一到 dashboard。 */
        { path: '/payroll', tab: 'commission', name: '提成', icon: 'trending-up' }
      ] }
    ]
  },

  /* ⑥ 经营分析 › —— 「经营趋势」(`/dashboard`) 此前**不在侧栏**（只在首页有卡片），
     本次按 §5.3 归位。⚠️ 计划文档 §五 还列了「利润分析 / 业财报表 / 往来报表」三列，
     但它们**页面都还没做** —— 不在这里立空列（立了也看不见，反而给人"已经做了"的错觉）；
     等页面落位时按本表结构加列即可。 */
  {
    key: 'analytics', name: '经营分析', icon: 'bar-chart',
    groups: [
      { label: '经营概览', items: [
        { path: '/dashboard', name: '经营趋势', icon: 'trending-up' }
      ] },
      { label: '市场情报', items: [
        { path: '/bid-radar', name: '招投标雷达', icon: 'search' }
      ] }
    ]
  },

  /* ⑥b 数据报表 › —— v465（2026-10-11）：按舟谱「数据报表」弹窗的**七列结构**复刻
     （业财 / 往来 / 资金 / 市场 / 考勤外部 / 经营分析 / 通用报表）。
     条目落点：全部是占位页（`/reports/*`，见 `pages.js::PLACEHOLDER_PAGES`）。
     🔴 v497（2026-10-14）：「通用报表 › 实时概览」**已删除** —— 它指向 `/dashboard`，
        与 ⑥ 经营分析区的「经营趋势」**是同一个页面** ⇒ 侧栏出现两个入口进同一界面、
        还两个名字（老板实测发现）。这是 v465 的权宜复用（当时「实时概览」没有独立
        页面，拿现成看板顶上），不是设计意图。删掉它不影响任何功能：该区其余条目
        本就是占位页（开发中、boss 硬锁），等「实时概览」真有独立页面时再挂回来。
     🔴 v472（2026-10-12）：可见性由 `BIZ_ROLES` **收成 boss 硬锁**（开发期只给老板）⇒
        补 `path` 锚点 `/reports/sales-order`（否则区内的 `/funds/*` 那两条
        会让整区对别人露出）。
     ⚠️ 「客户对账单」（→ `/funds/customer-statement`）与「资金余额表」（→ `/funds/balance`）
        **复用资金管理区的占位页**：舟谱两区本就重复挂这两张表，同一 path 两处入口合法
        （标签栏按 URL 去重），占位页也只登记一份。
     ⚠️ 与 ⑥ 经营分析的分工：经营分析 = 我们自己的经营看板（经营趋势/招投标）；
        数据报表 = 对齐舟谱的**标准报表清单**（按报表名立页）。两边并列、不互相吞并。 */
  {
    /* 🔴 v747（2026-11-03 老板实测）：「数据报表」与上方「经营分析」**用了同一个图标**
       （都 `bar-chart`）⇒ 侧栏里两个一级区在视觉上分不开，只能靠读字。
       判据不是「有没有图标」，是**同一个位置上两个并列项的形状能不能一眼区分**。
       分工据此定：经营分析 = 我们自己的经营看板（趋势/招投标）⇒ 保留 `bar-chart` 柱状；
       数据报表 = 对齐舟谱的**标准报表清单**（按报表名立页）⇒ 换成 `file-text`（报表文档）。
       ⚠️ 别换成 `bars` —— 它和 `bar-chart` 都是柱条，换了等于没换（组内「汇总报表」也在用）。
       ⚠️ 图标名写错不会报错，`paths` 兜底 `ICONS.settings` 会**静默变齿轮**（v453 教训）。 */
    key: 'reports', name: '数据报表', icon: 'file-text', path: '/reports/sales-order',
    groups: [
      /* v720（2026-10-28 阶段1/M5）：数据质量组置于数据报表区**首位**。
         理由：这一页是后续所有账务/库存改动的「报警器」——每次改完先看它，
         所以入口要比「看哪张表」更早出现，而不是埋在「通用报表」里。
         icon `shield` 已核实在 components/Icon.vue ICONS 表（写错会静默变齿轮，v453 教训）。 */
      { label: '数据质量', items: [
        { path: '/reports/data-health', name: '数据健康自检', icon: 'shield' }
      ] },
      { label: '业财报表', items: [
        /* v640b：汇总行挂「明细」drill（与舟谱同形态），指向同源明细页。
           🔴 不另设同名独立行 —— 否则同一明细页出现「徽标 + 独立行」两个入口（用户实测指出）。
           舟谱的「采购待入库明细表」这类独立行是**不同**报表，才留独立入口；本组 3 张明细
           与汇总同源同义，只保留徽标入口，明细页仍可经 drill 直达、URL 深链可达。 */
        { path: '/reports/sales-order',  name: '销售订单汇总表',   icon: 'list', drill: '/reports/sales-detail' },
        /* v1003：销售汇总表。与「销售订单汇总表」是两页两义（概览 vs 多维分析），
           但都属于「销售」这一件事 ⇒ 放在同组相邻位置，图标沿用 list（它是清单式汇总表）。
           ⚠️ 不给 drill：它的下钻是同页换维度，不是另一张明细页，挂 drill 会造成两个入口。 */
        { path: '/reports/sales-dim',    name: '销售汇总表',       icon: 'list' },
        { path: '/reports/purchase',     name: '采购汇总表',       icon: 'list', drill: '/reports/purchase-detail' },
        { path: '/reports/transfer',     name: '调拨汇总表',       icon: 'list', drill: '/reports/transfer-detail' },
        { path: '/reports/other-inout',  name: '其他出入库汇总表', icon: 'list' },
        { path: '/reports/summary',      name: '汇总报表',         icon: 'bars' }
      ] },
      { label: '往来报表', items: [
        /* v640（2026-10-22）：借鉴舟谱「汇总行挂明细 + 状态标签」（应收汇总 → 账龄汇总表
           是同组内已有真页 /reports/ageing，故不挂 drill，避免两个入口）。
           v649：「可催收」徽标改为**动态待办数** —— 由 /api/reports/badges 给真实逾期笔数，
           与账龄表同源（db.get_ar_aging）。
           🔴 不再写死静态文案：0 笔逾期时还挂着「可催收」是在骗人，所以 count=0 就不显示。 */
        { path: '/reports/ar-summary',      name: '应收账款汇总表', icon: 'list' },
        { path: '/reports/ageing',          name: '账龄汇总表',     icon: 'clock' },
        { path: '/funds/customer-statement', name: '客户对账单',    icon: 'list' },
        { path: '/reports/other-receivable', name: '其他应收汇总表', icon: 'list' },
        /* 费用使用记录已是组内独立行（/reports/fee-usage），故汇总行不再挂同名 drill，避免两个入口。 */
        { path: '/reports/fee-summary',     name: '费用单汇总表',   icon: 'list' },
        { path: '/reports/income-summary',  name: '收入汇总表',     icon: 'list' }
      ] },
      { label: '资金报表', items: [
        /* 账户收支明细已是组内独立行（/reports/account-flow），故余额表不再挂同名 drill，避免两个入口。 */
        { path: '/funds/balance',         name: '资金余额表',   icon: 'bars' },
        { path: '/reports/account-flow',  name: '账户收支明细', icon: 'list' },
        { path: '/reports/online-receipt', name: '线上收款流水', icon: 'smartphone' },
        { path: '/reports/receipt-detail', name: '收款明细表',  icon: 'list' },
        { path: '/reports/payment-detail', name: '付款明细表',  icon: 'list' }
      ] },
      { label: '市场报表', items: [
        { path: '/reports/presale-goods',  name: '预订货品汇总表', icon: 'list' },
        { path: '/reports/presale-orders', name: '预订货单明细表', icon: 'list' },
        { path: '/reports/fee-usage',      name: '费用使用记录',   icon: 'receipt' },
        { path: '/reports/material-data',  name: '物料数据汇总',   icon: 'bars' },
        { path: '/reports/material-usage', name: '物料使用汇总',   icon: 'bars' }
      ] },
      { label: '考勤外部数据', items: [
        { path: '/reports/attendance',  name: '考勤统计',     icon: 'clock' },
        { path: '/reports/visit-log',   name: '拜访记录',     icon: 'book' },
        /* 🔴 v855（W0/T16）：「库存上报分析」已下线，见 §4.5。 */
        { path: '/reports/visit-achv',  name: '拜访达成',     icon: 'check' }
      ] },
      { label: '经营分析', items: [
        /* v506（2026-10-14 数据报表 P1-3）：毛利分析**落真身**，排经营分析组首位
           —— 本组其余六条仍是占位页；三处登记缺一不可（本侧栏 + pages.js + router）。 */
        /* v507（2026-10-14 数据报表 P1-3 续）：均单分析 / 库存周转 落真身，紧随毛利分析。
           注：账龄汇总表**不在此新增** —— 它原本就在「往来报表」组（/reports/ageing），
           本轮只是把该 path 从占位表移除、换成真组件 ⇒ 避免出现两个同名入口。 */
        { path: '/reports/gross-profit',             name: '毛利分析',     icon: 'coins' },
        { path: '/reports/avg-order',                name: '均单分析',     icon: 'bars' },
        { path: '/reports/inventory-turnover',       name: '库存周转',     icon: 'refresh' },
        /* v536（2026-10-17 数据报表 P2-1）：促销ROI分析落真身，排经营分析组真身三页之后。
           数据源 GET /api/promotion-impact；老板业务现实买赠为主 ⇒ 生产活动 0 条、
           活动区为诚实空态。icon `target` 已核对存在于 components/Icon.vue ICONS 表。 */
        { path: '/reports/promo-roi',                name: '促销ROI',      icon: 'target' },
        { path: '/reports/company-profit',           name: '企业经营利润', icon: 'coins' },
        { path: '/reports/customer-profit',          name: '客户利润概览', icon: 'bars' },
        { path: '/reports/customer-profit-analysis', name: '客户利润分析', icon: 'search' },
        { path: '/reports/staff-profit',             name: '员工利润分析', icon: 'users' },
        { path: '/reports/goods-sales',              name: '商品销售分析', icon: 'bars' },
        { path: '/reports/customer-rank',            name: '客户销额排名', icon: 'sort' }
      ] },
      { label: '通用报表', items: [
        /* 🔴 v855（W0/T16）：「个性化报表」已下线，见 §4.5。 */
        /* v725：改报表口径的工具。只给老板 —— PAGE_RULES 里 roles=BOSS_ROLES，
           非老板即使直达链接也会被路由守卫挡住，后端 _require_boss 是第三道。 */
        { path: '/reports/builder',  name: '报表设计器', icon: 'settings' }
      ] }
    ]
  },

  /* ⑦ 档案管理 › —— 🔴 **故意不写 `path`**（与 ②③ 相反，理由见 `resolveNavItem`）：
     7 个页签各自挂不同模块，容器 `/archive` 反而**更窄**（`data` ∧ BIZ_ROLES）⇒
     拿它当闸门会藏掉「会计（有 crm、无 data）看得见渠道与价格」这条正确行为。
     列名对齐舟谱的「XX 相关」；`/archive/prices`（渠道与价格）挂在商品相关 —— 它是
     「商品在不同渠道的价格」，且与兄弟页签同容器。 */
  {
    key: 'archive', name: '档案管理', icon: 'book',
    groups: [
      { label: '商品相关', items: [
        { path: '/archive/products',   name: '商品档案',   icon: 'package' },
        // S1.2：单位档案 —— 只读聚合入口（从商品主档摊开三档单位），不新建单位表
        { path: '/archive/units',      name: '单位档案',   icon: 'package' },
        { path: '/archive/brands',     name: '品牌档案',   icon: 'gift' },
        /* T1（2026-11-22）：销售类目 —— 与上面几个不同，它不新建页面，复用 `/archive/dicts`
           的第 10 类（`?type=product_categories`）。放这一组的理由：它是商品档案「分类」
           下拉的唯一来源，业务归属就在商品相关。 */
        { path: '/archive/dicts', q: { type: 'product_categories' }, name: '销售类目', icon: 'grid' },
        /* T2（2026-11-22）：价格方案 = 命名价盘 + 整套套客户。放在「渠道与价格」**上面**：
           它是"批量维护价"的工具，渠道与价格是"逐个看/改价"的明细表，先粗后细。 */
        { path: '/archive/price-schemes', name: '价格方案', icon: 'coins' },
        { path: '/archive/prices',     name: '渠道与价格', icon: 'coins' }
      ] },
      { label: '往来相关', items: [
        { path: '/archive/customers',  name: '客户档案',   icon: 'building' },
        /* v989：信用方案。紧跟客户档案 —— 它管的就是客户档案里那两列（额度 / 账期），
           放在别处老板找不到。 */
        { path: '/archive/credit-schemes', name: '信用方案', icon: 'shield' },
        { path: '/archive/suppliers',  name: '供应商档案', icon: 'store' },
        { path: '/archive/warehouses', name: '仓库档案',   icon: 'toolbox' },
        /* S6（2026-11-20）：标签维护 —— 客户 / 商品 / 供应商三类标签是一套字典，
           按「适用对象」切；故一个入口 + `?type=tags`，不拆成三个重复入口。 */
        { path: '/archive/dicts', q: { type: 'tags' }, name: '标签维护', icon: 'gift' }
      ] },
      /* S6（2026-11-20 v984）：资金相关 / 财务相关 / 期初录入 —— 分组与顺序严格对齐舟谱
         「档案管理」弹窗的 7 列，并且**把原来那个笼统的「字典」入口，摊成舟谱里的
         具体业务项**（账户管理 / 费用类别 / … / 会计科目）。

         🔴 为什么必须摊开（这是本轮唯一的真理由）：
            这些条目是**开单、收付款时下拉框里的取值来源**。「字典」是给开发看的名词，
            经销商看到不知道点进去能改什么、也不知道「开单时客户结算方式不对」该去哪改；
            换成「结算期限」「账户管理」这类**他平时嘴上说的词**，才找得到。
            分组的业务归属也照舟谱：账户/费用/收入/调账/期限 → 资金相关；
            会计科目/业务类型 → 财务相关；期初单独成列（它不是日常维护，是一年一次的建账）。

         🔴 8 个入口指向**同一个页面** `/archive/dicts`，只靠 `q.type` 区分（`entryMatches`
            逐键比 `q` ⇒ 8 项各自独立高亮/独立「已打开」圆点，不会一开全亮）。
            页面本身仍是一页服务 8 类、左栏可自由切换 —— 拆的是入口，不是代码。 */
      { label: '资金相关', items: [
        { path: '/archive/dicts', q: { type: 'accounts' },           name: '账户管理', icon: 'coins' },
        { path: '/archive/dicts', q: { type: 'expense_categories' }, name: '费用类别', icon: 'receipt' },
        { path: '/archive/dicts', q: { type: 'income_categories' },  name: '收入类别', icon: 'payment' },
        { path: '/archive/dicts', q: { type: 'adjustment_types' },   name: '调账类型', icon: 'template' },
        { path: '/archive/dicts', q: { type: 'payment_terms' },      name: '结算期限', icon: 'calendar' }
      ] },
      { label: '财务相关', items: [
        { path: '/archive/dicts', q: { type: 'chart_of_accounts' },  name: '会计科目', icon: 'book' },
        { path: '/archive/dicts', q: { type: 'business_types' },     name: '业务类型', icon: 'grid' }
      ] },
      { label: '员工相关', items: [
        { path: '/archive/employees',  name: '员工档案',   icon: 'users' },
        /* v474（2026-10-12）：**角色权限**从「系统 › 系统设置」归位到本列（老板指令：
           「现在的角色权限在系统--权限管理里，把这个移到侧边栏『档案管理--组织相关』分组」）。

           🔴 **为什么对标舟谱是「并列一项」而不是嵌进员工档案页里**：舟谱原图
              （`~/Documents/舟谱截图/档案管理/档案管理弹窗.png`）里「员工相关」列下就是
              **员工与部门 · 角色权限配置** 两项并列；它的「设置」里（`设置弹窗截图.png`）
              压根没有角色权限 ⇒ 归位方向完全对，但层级是**平级**，故做成兄弟项而非子页。
              另外 v396（2026-10-08）刚退役"模块内页签"，嵌进员工档案页会逆着刚拍板的方向走。

           ⚠️ **本轮只挪侧栏入口，页面仍复用 `/settings?tab=perm`**（零重构、零风险）：
              · 深链、书签、群里的旧链接**全部不受影响**（不必加条件重定向）；
              · `isCur` 走 `effTab` 归一化 ⇒ 停在权限页时高亮落在**档案管理 › 角色权限**，
                「系统 › 设置」那一列不再亮（`areaCur` 靠 `some(isCur)`，不是路径前缀匹配）；
              · 「员工相关」列对主管等仍有「员工档案」兜底 ⇒ 不会因加了这一条而露出空列。

           🔴 **判据仍只有 `canSee(path)` 一处**：`/settings` 是 `module:null` + `ADMIN_ROLES`
              + `lock: true`（`constants/pages.js`）⇒ 只有老板/管理员看得到这一条；别的角色
              进来它被 `resolveNavItem` 过滤掉，**不会**产生"能点开但一改就 403"的假入口。
           ⚠️ 将来若要把它升级成真·独立子页 `/archive/roles`（那样连地址都对齐舟谱），
              照 `/archive/prices` 的先例做，并**必须**给 `#/settings?tab=perm` 补条件重定向
              ——`Settings.vue::normSettingsTab` 的兜底是 `'account'`，不补就是旧链接静默落到
              「账号与组织」（URL 与内容对不上、零报错）。 */
        { path: '/settings', tab: 'perm', name: '角色权限', icon: 'shield' }
      ] },
      { label: '期初录入', items: [
        { path: '/archive/opening',    name: '期初建账', icon: 'wizard' }
      ] },
      /* S5（2026-11-20）：自定义字段 —— 舟谱「自定义」那一列。 */
      { label: '自定义', items: [
        { path: '/archive/fields',     name: '自定义字段', icon: 'settings' }
      ] }
    ]
  },

  /* ⑧ 系统 › —— 三列全部是**管理岗**页面（`/connect` 走 ADMIN_ROLES；`/cron`、`/settings`
     另带 `lock: true`）⇒ 整区天然只有管理员看得到，不需要再加闸门。 */
  {
    key: 'system', name: '系统', icon: 'settings',
    groups: [
      // v427（2026-10-10）：「AI 引擎」由单入口拆成 5 个独立子页（与 v424「报单配置」同构）。
      // v428（2026-10-10）：其中「连接器」再拆成 3 个独立子页（连接手机 / 配对审批 / 业务数据源），
      //   并从本组挪出、单独成「连接与集成」组；本组只留纯 AI 的 4 项。
      // v429（2026-10-10）：「业务数据源」再拆成 ERP 数据源/数据台账/MCP 连接 三个子页（沿用 v427/v428 同构）。
      //   原页内页签条已退役（v396），改由 URL `?tab=` 驱动；tabKey 与 `constants/tabTitles.js` 一致。
      //   ⚠️ 图标只用 Icon.vue 已支持的（users/sparkle/history/bars/smartphone/approve/store/list/link）；不存在会静默变齿轮。
      { label: 'AI 能力', items: [
        { path: '/connect', tab: 'expert',    name: 'AI 团队',  icon: 'users' },
        { path: '/connect', tab: 'skill',     name: '技能库',     icon: 'sparkle' },
        { path: '/connect', tab: 'evolution', name: '进化日志',   icon: 'history' },
        { path: '/connect', tab: 'output',    name: '产出与用量', icon: 'bars' }
      ] },
      // v428：连接类独立成组（与上方同源的 ?tab= 驱动）。配对审批图标用 `approve`（审批语义更准）。
      // v429：业务数据源进一步拆成 ERP 数据源 / 数据台账 / MCP 连接（图标 store/list/link 均已核验存在）。
      { label: '连接与集成', items: [
        { path: '/connect', tab: 'im',         name: '连接手机',   icon: 'smartphone' },
        { path: '/connect', tab: 'pairing',    name: '配对审批',   icon: 'approve' },
        { path: '/connect', tab: 'erp',        name: 'ERP 数据源', icon: 'store' },
        { path: '/connect', tab: 'datasource', name: '数据台账',   icon: 'list' },
        { path: '/connect', tab: 'mcp',        name: 'MCP 连接',   icon: 'link' }
      ] },
      /* v637（P2 开放API）：租户级 API 令牌控制台 —— 与「连接与集成」同属对外打通能力。
         入口唯一源 = `canSee(path)` → `pages.js`（本组不补 v-if）；pages.js 该行
         `module:null + roles:BOSS_ROLES + lock:true` 与后端 `_auth` 守卫一致。 */
      { label: '开放接口', items: [
        { path: '/openapi/console', name: '开放API 控制台', icon: 'code' }
      ] },
      { label: '自动化', items: [
        { path: '/cron', name: '定时任务', icon: 'clock' },
        // v633（2026-10-22 P1-4）：**告警规则** —— 与「定时任务」同属系统自动化。
        //   🔴 可见性唯一源 = `canSee(path)` → `pages.js`（本组**不补任何 v-if**，v291 纪律）。
        //      本行在 `pages.js` 是 `module:'cron' + roles:ADMIN_ROLES + lock:true`
        //      ⇒ 与后端 8 个端点的 `_admin` 守卫逐项一致（不会造出「入口在、点进去 403」）。
        //   ⚠️ 图标名必须在 `Icon.vue` 真实存在（写错会静默变齿轮）—— `bell` 已核。
        { path: '/alerts', name: '告警规则', icon: 'bell' }
      ] },
      // v427：「设置」同样拆成 5 个独立子页（与上方同源）。
      // v474：「权限管理」已**移出本组** → 「档案管理 › 组织相关 › 角色权限」（见上方该条注释）。
      // ⚠️ 这里只剩 4 项，但 `tabTitles.js` 的 `SUB_TITLES['/settings']` 仍**保留 `perm` 键** ——
      //    深链 `#/settings?tab=perm` 仍然有效（不删 = 旧书签不失效），删它才会让标签栏回落成
      //    主标题「设置」，那才是真退化。
      { label: '系统设置', items: [
        { path: '/settings', tab: 'account', name: '账号与组织', icon: 'users' },
        { path: '/settings', tab: 'ai',      name: 'AI 配置',   icon: 'brain' },
        { path: '/settings', tab: 'aiops',   name: 'AI 运维',   icon: 'wrench' },
        { path: '/settings', tab: 'system',  name: '数据与系统', icon: 'package' }
      ] },
      /* v395（2026-10-08）：**打印**入口 —— 老板点名「先立，这个很重要」。
         三条指向**同一个打印页**的不同页签（`?tab=`，与 `Forecast` 同构）⇒ 零多余页面。
         ⚠️ 本轮页面是**占位骨架**（`pages/Print.vue`）：入口与 URL 先立住，
         模板/纸张/小票机等能力随后补 —— 与「先立入口」一致，不留死链（点了有页面）。 */
      { label: '打印', items: [
        { path: '/print', tab: 'templates', name: '打印模板', icon: 'template' },
        { path: '/print', tab: 'settings',  name: '打印设置', icon: 'settings' },
        { path: '/print', tab: 'logs',      name: '打印记录', icon: 'history' }
      ] }
    ]
  }
]

/**
 * 手机底部栏已有的三项 —— 抽屉里不再重复出现（保持 v311 之前的行为）。
 *
 * ⚠️ 这里是「哪几项属于底部栏」这个**设计意图**的声明（与权限无关）。
 *    v390 起 `/forecast` 是**职能区的锚点**（不再是扁平项）⇒ `mnavItems` 两种形态
 *    都按 `path` 取（职能区的 `path` 就是它的锚点页），名字/图标仍只有 `NAV` 一份。
 */
const MNAV_PATHS = ['/workbench', '/forecast', '/rebate']

/**
 * 🔴 **底部栏也要同一份名字**（v311b，2026-09-28）。
 *
 * 改之前这里手写了 3 条 `<router-link>`：名字/图标/路径**各抄一份**，结果与侧栏
 * **当场就不一致** —— 同一个目的地，侧栏叫「经营工作台」「预报订货管理」，
 * 底部栏叫「工作台」「预报」。用户会以为是两个不同的地方（而它们的 `to` 一模一样）。
 * 这正是本项目反复栽的「同一条规则抄两份」：**两份之间没有任何断言，只能靠肉眼**。
 *
 * ⇒ 现在从 `NAV` 里**按路径取**（名字、图标、路径都只有一份）。
 * `MNAV_PATHS` 保留为「哪几项属于底部栏」这个**设计意图**的声明（与权限无关），
 * 抽屉的排除项也读它 —— 不再有第三份。
 *
 * ⚠️ v390：职能区也要能在底部栏落一个点 ⇒ 先把区**投影成扁平项的形状**再取，
 *    这样下面的 `find / filter / canSee` 三段与模板**都不用分叉**（否则就是两份判据）。
 */
const mnavItems = computed(() => {
  const all = NAV.map(it => it.groups ? { path: it.path, name: it.name, icon: it.icon } : it)
  return MNAV_PATHS
    .map(p => all.find(it => it.path === p))
    .filter(it => it && it.path && canSee(it.path))
})

/**
 * NAV 里的「目标」写法 → vue-router 的 `to`。
 *
 * 两种写法（**只有这一处解释**）：
 *   · `'/forecast'`                —— 普通路径，直接当 `to`；
 *   · `{ path, tab }` / 条目自带 `tab` —— 页内页签，翻成 `{ path, query:{ tab } }`。
 *
 * 🔴 为什么不把 `?tab=` 直接写进 `path`：`path` 同时是**权限判据的键**
 *    （`canSee(path)` → `pages.js`）。虽然 `ruleFor` 也会 `split('?')[0]`，
 *    但把它留在 `path` 里就多了一层"依赖某个函数顺手剥掉查询串"的隐式契约 ——
 *    探针、护栏、文档三处都得跟着记住这件事。分开写则一眼可读。
 */
function navTo(loc) {
  const l = locOf(loc)
  if (!l) return ''
  return Object.keys(l.query).length ? l : l.path
}

/* ---------------------------------------------------------------------------
   v849（2026-11-11）：弹窗入口的**身份**统一在这里算，不能只比 path
   ---------------------------------------------------------------------------
   报障：打开「本期预报」后，「预报订单管理」下 7 个入口**全部**亮「已打开」圆点。
   根因：旧 `isTabOpen(x.path)` 只比 `path`，而本区 7 条全是 `/forecast`、靠 `?tab=`
   区分。全站同形共 8 组：`/rebate` 6 条、`/connect` 9 条、`/settings` 5 条、
   `/print` 3 条、`/loss-accounting` 2 条、`/inventory/purchase` 2 条、
   `/inventory/sale` 4 条（按 `q` 分单据类型）。

   🔴 为什么不是「给圆点单独补一份 tab/q 判断」：高亮 `isCur` 早就按 tab/q 算对了，
      圆点是后来加的、另写了一份「只比 path」的简化版 ⇒ 正是本仓反复踩的
      「同一条规则抄两份」。现在 `.cur` 高亮、圆点共用 `entryMatches` 一份实现；
      最近打开 / 动态徽标的键也改用同一个 `entryKey`，避免日后第三份漂移。
   --------------------------------------------------------------------------- */
/** 条目 / router location / 纯路径 → 统一的 `{ path, query }`。`navTo` 也走它。 */
function locOf(x) {
  if (!x) return null
  if (typeof x === 'string') return { path: x, query: {} }
  if (!x.path) return null
  /* v395：条目可再带 `q`（任意 query，与 `tab` 同一套机制）—— 销售单据的
     `type`（自提/车销/调拨）与 `kind`（订单/退单）就靠它进 URL
     ⇒ 同一列表页的多个入口能各自直达、各自可分享，不必为每个单据类型造新页。
     `query` 是「已经组装好的 router location」形态（最近打开回填用）。 */
  const query = { ...(x.tab ? { tab: x.tab } : {}), ...(x.q || {}), ...(x.query || {}) }
  return { path: x.path, query }
}
/** 稳定身份键：直接复用标签栏的 `tabKey`（同一份 query 归一规则，不另造）。 */
function entryKey(x) {
  const l = locOf(x)
  return l ? tabKey(l.path, l.query) : ''
}
/** 条目 x 是否命中给定 path/query —— `.cur` 高亮与「已打开」圆点的**唯一**判据。
 *  · tab 走 `effTab` 归一：URL 省略 `?tab=` 时与默认子页算同一个功能；
 *  · q 逐键相等：同 path 不同 `kind`/`type` 的单据入口互不串扰；
 *  · 未声明的 query 不参与比较 ⇒ 页面自己追加的过滤参数不会让圆点莫名消失。 */
function entryMatches(x, path, query) {
  if (!x || path !== x.path) return false
  if (effTab(x.path, query && query.tab) !== effTab(x.path, x.tab)) return false
  const q = x.q || {}
  for (const k of Object.keys(q)) {
    if (String((query && query[k]) || '') !== String(q[k])) return false
  }
  return true
}

/**
 * v390（2026-10-07）批次 3：把 `NAV` 里的一条条目解析成「可渲染的东西」——
 * **全站唯一的收窄实现**（桌面侧栏 / 手机底栏 / 手机抽屉三处共用它）。
 *
 * 两种形态：
 *   ① 扁平直达项 —— `canSee(path)` 不过 ⇒ `null`（隐藏）；
 *   ② 职能区 —— ⒈ 先过本区的**准入锚点**（若声明了 `path`）；⒉ 每列按 `canSee` 收窄；
 *      ⒊ 丢掉空列；⒋ 全列皆空 ⇒ 整个一级项 `null`。
 *
 * 🔴 为什么收口放在这里、而不是模板里补 `v-if`：
 *    v311 立下的规矩是「标题与显隐都从条目算出来」。若在模板里另写一份判据
 *    （例如 `v-if="it.groups.some(...)"`），就与这里的判断形成**两份实现** ——
 *    一旦漂移就会出现「有弹窗、里面空着」或「有内容、弹窗不出现」，
 *    正是本项目反复在修的「规则抄多份」。
 *
 * 🔴 职能区为什么要有一个**可选的** `path` 闸门（这是本轮唯一的真判断，不是顺手加的）：
 *    区的可见性默认 = 「任一子条目可见」。这对**档案管理**是对的、对**进销存**是错的：
 *      · 进销存区内的「库存效期补录」(`/data-fill`) 挂的是**宽模块** `stock`
 *        （BIZ_ROLES ∩ stock：业务员 / 会计 / 主管都可能有）⇒ 不设闸门时，一个叫
 *        「进销存」的区会冒到这些人侧栏里，而 v380 闸门要求它**只给老板 / 管理员**。
 *      · 档案管理**故意不设**：7 个页签各挂不同模块（`hr`/`crm`/`data`/`stock`），
 *        而容器 `/archive` 反而**更窄**（`data` ∧ BIZ_ROLES）⇒ 拿它当闸门会把
 *        「会计（有 `crm`、无 `data`）看得见『渠道与价格』」这条**正确行为**藏掉。
 *    ⇒ 判据仍是 `canSee(path)` 一处实现，只是「拿哪个 `path` 当锚点」由数据声明。
 *
 * 🔴 `create`（L1 双入口）也在这里收口 —— **只读角色不该看到「＋」**
 *    （显示一个点下去 403 的按钮，比不显示更糟）。判据是 `canDo(create.module,'create')`：
 *    与页面内按钮**同一个键、同一个函数**（v335 纪律：`module` 取**接口**所属模块，
 *    写错键会 fail-closed 把入口全藏掉）。没配 `create` 就是没有，不猜。
 */
function resolveNavItem(it) {
  if (it.groups) {
    if (it.path && !canSee(it.path)) return null
    const groups = it.groups
      .map(sg => ({
        label: sg.label,
        items: sg.items
          .filter(x => canSee(x.path))
          .map(x => (x.create && !canDo(x.create.module, 'create')) ? { ...x, create: null } : x)
      }))
      .filter(sg => sg.items.length)
    return groups.length ? { ...it, groups } : null
  }
  return canSee(it.path) ? it : null
}

/** 桌面侧栏：8 项平铺（v390 去掉分组标题 —— 6 个职能区本身就是归类）。 */
const navItems = computed(() => NAV.map(resolveNavItem).filter(Boolean))

/**
 * 手机抽屉：同一份表，再减掉底部栏那三项。
 * 手机端**不做悬停**（批次 2 · 2.5）—— 职能区直接**平铺**成它内部的所有条目，
 * 并以**区名当路标**（否则 15+ 条无标题平铺，比桌面还难找）。
 * 🔴 平铺必须走**同一份** `resolveNavItem` 结果：桌面弹窗里因权限被隐藏的列，
 *    手机端也不能露出来，否则就变成"屏幕尺寸决定权限"（这类洞本项目出过多次）。
 * ⚠️ 排除底部栏那三项按**条目自己的路径**判：`/forecast` 的三个子页条目路径也是
 *    `/forecast` ⇒ 一个都不进抽屉 —— 但**理由在 v405 变了**：
 *    以前是「那一页的页内页签本来就能切」，现在页签条已退役 ⇒ 改为走下面的
 *    `EXPLODED_PATHS` 放行（见其注释）。唯一**不放**的是 `summary`（无 `tab`）那条，
 *    它归底部栏，避免与底部栏的「预报订单管理」重复。
 */
/**
 * v396（2026-10-08）：**页内页签已退役**的 path 名单（本轮 5 处，见 Q3 A）。
 *
 * 🔴 为什么手机抽屉需要这份名单：抽屉原来靠「path 在 `MNAV_PATHS` 里」来避免
 *    与底部栏重复。但退役页签后，「目标与返利」的 6 个子页**只剩侧栏弹窗一个入口**，
 *    而手机端标签栏按 Q6 A **不出**（`≤768px` 隐藏）⇒ 若抽屉仍把它整区滤掉，
 *    手机上就**再也打不开**「目标配置 / 达成填报 / 返利结算 / 结算节奏 / 厂家承诺」。
 *    ⇒ 规则改为：底部栏那**一项本身**不重复出现，但它的**子页条目**要摊平列出来。
 *
 * 🔴 v405（2026-10-08）补 `/forecast`：它是**最后一处**退役页签条的容器
 *    （`Forecast.vue` 的 `.module-tabs` 已删，见该文件顶部注释与 `docs/UI-SPEC.md §3.5`）。
 *    漏了这一步的后果与上面完全一样：手机端标签栏不出 ⇒ 「历史期次 / 报单配置 / 商品目标」
 *    三个子页**永久失联**（只剩底部栏那个不区分 tab 的 `/forecast`）。
 *    ⇒ 现在抽屉会摊平列出这三条（都带 `tab`，`showInDrawer` 放行）；
 *      而 `summary` 那条**无 `tab`** ⇒ 被 `showInDrawer` 滤掉，仍由底部栏承担 —— 不重复。
 */
const EXPLODED_PATHS = ['/inventory', '/archive', '/print', '/rebate', '/loss-accounting', '/forecast', '/payroll']

/** 抽屉里是否显示某条目（唯一实现在此，模板与其他面不重复判）。 */
function showInDrawer(x) {
  if (!MNAV_PATHS.includes(x.path)) return true
  if (!EXPLODED_PATHS.includes(x.path)) return false
  return !!(x.tab || (x.q && Object.keys(x.q).length))
}

const drawerGroups = computed(() => NAV
  .map(resolveNavItem)
  .filter(Boolean)
  .map(it => it.groups
    ? { label: it.name, items: it.groups.flatMap(sg => sg.items).filter(showInDrawer) }
    : (showInDrawer(it) ? { label: '', items: [it] } : null))
  .filter(g => g && g.items.length))

/* ---------------------------------------------------------------------------
   v388（2026-10-07）批次 2：职能区悬停弹窗的开关
   ---------------------------------------------------------------------------
   `openArea`   = 当前展开的区（鼠标悬停或被点击固定，都会置它）
   `pinnedArea` = 被**点击固定**住的区（触屏/无鼠标设备的兜底；点第二次取消）
   🔴 为什么要 180ms **延时收起**：指针从一级项移向弹窗时，必然要划过两者之间
      那一小段（`.sb-pop` 与 `.sb-area` 之间留了 8px 对齐边距）—— 即时收起会让弹窗
      在指针抵达之前就消失，表现为"鼠标一往下移，弹窗就没了"。舟谱是即时收起，
      这是主动改良（计划 §四 · 2.2 明写 180ms）。
   --------------------------------------------------------------------------- */
const openArea = ref('')
const pinnedArea = ref('')
let _closeTimer = null

/* 🔴🔴 弹窗为什么要 **Teleport 到 body**（这是本轮第三个坑，也是最隐蔽的一个）：
   1) `.sb-nav{overflow-y:auto}` 会把 `overflow-x` 一并算成 `auto` ⇒ 向外展开的弹窗被裁掉；
   2) 改用 `position:fixed` 后**仍然点不到** —— 探针的命中测试（`elementFromPoint`）
      抓到真相：该坐标下被命中的是页面正文的 `SPAN.tag`，弹窗**根本不在命中树上**。
      也就是说：`overflow` 的裁剪对 fixed 后代**照样生效**（"包含块在裁剪祖先之上就免疫"
      这条推论在 `.sidebar` 带 `backdrop-filter` 的复合情形下不成立）。
   3) 把弹窗挪出 `.sidebar` 这棵子树（Teleport 到 body）之后，两个问题**同时消失**：
      不再被任何祖先裁剪，且包含块回到视口 ⇒ 坐标就是 `getBoundingClientRect` 的视口值，
      不需要再换算 `backdrop-filter` 造成的包含块偏移。
   ⇒ 代价：弹窗不再是 `.sb-area` 的 DOM 后代，"鼠标从一级项移进弹窗"会触发 `.sb-area`
      的 mouseleave。补偿 = 弹窗自己挂 `mouseenter`（取消收起计时器）+ `mouseleave`，
      配合本来就要做的 180ms 延时，指针跨过那段 8px 缝隙时不会闪断。 */
const popStyle = ref({ top: '0px', left: '0px' })
/* v1016（2026-11-29）：**底部三区改为「向上展开」**（对齐舟谱交互，实测截图见
   `~/Documents/舟谱截图/侧边栏弹窗截图/数据报表弹窗截图.png`：数据报表/档案/系统
   这几个最靠下的职能区，弹窗底边贴着触发行、整体向上铺开，顶边留一点视口边距）。
   🔴 为什么只这三区：它们在侧栏最下方，`top = r.top - 6` 向下展开时视口底只剩
      一二百像素，`Math.max(160, ...)` 的高度上限把七列内容挤进 160px ⇒ 弹窗内部
      出现上下滚动条、内容还被屏底挡住。其余 8 区在视口上半部，向下展开空间充足，
      一字不动（最小改动面）。
   ⚠️ 判定只用 `key`（`NAV` 里稳定定义），不靠 getBoundingClientRect 猜屏幕位置 ——
      同一区在不同屏高下位置会变，用坐标当判据会让展开方向随窗口抖动。 */
const UPWARD_POP_KEYS = new Set(['reports', 'archive', 'system'])
function _placePop(ev, key) {
  const el = ev && ev.currentTarget
  if (!el) return
  const r = el.getBoundingClientRect()
  const vh = window.innerHeight
  /* v395：弹窗从 168px 窄条变成**横向多列面板** ⇒ 宽度不再固定（列数越多越宽）。
     这里按「到视口右边缘还剩多少」给一个上限（留 24px 余量）：列数多到放不下时，
     由 `.sb-pop` 的 `flex-wrap` 折行，绝不把列挤没或溢出屏幕。 */
  const maxW = Math.max(280, window.innerWidth - r.right - 24)
  const left = (r.right + 8) + 'px'
  if (UPWARD_POP_KEYS.has(key)) {
    /* 向上展开：只给 `bottom`、不给 `top` ⇒ 弹窗**底边**锚在触发行下沿附近，
       内容向上生长（CSS fixed 定位，底边固定时高度向上撑开）。
       · 锚点 `bottom = max(8, vh - r.bottom - 8)`：底边 = 触发行底 + 8px，
         贴着菜单项；`max(8,...)` 保证触发行贴到屏底时弹窗也不越界。
       · 再夹一道 `bottom ≤ vh - 168`：上方至少留 160px（8px 顶边距 + 160px 内容），
         避免触发行万一靠近视口顶部时高度下限把弹窗顶出屏幕 —— 这正是向下模式
         原来 `Math.max(160,...)` 把内容挤在屏底的老毛病，向上模式不复现。
         这三区在侧栏最下方，正常滚动下这条不生效，只是不同屏高的兜底。
       · 高度上限 `vh - bottom - 8` ⇒ 顶边留 8px 视口边距，弹窗**完整落在视口内**，
         不产生页面级上下滚动条；内容再长也只在 `.sb-pop` 内部滚动（overflow-y:auto）。
       · 不写 `top`：若同时给 top+bottom，fixed 元素会被拉成两端对齐，向上展开失效。 */
    const bottom = Math.min(Math.max(8, vh - r.bottom - 8), Math.max(8, vh - 168))
    const maxH = Math.max(120, vh - bottom - 8)
    popStyle.value = {
      bottom: bottom + 'px', left,
      maxWidth: maxW + 'px', maxHeight: maxH + 'px',
    }
  } else {
    /* v643：其余 8 区维持原向下定位（top 贴触发行顶、高度按视口底夹取、内部滚动）。 */
    const top = Math.max(8, r.top - 6)
    const maxH = Math.max(160, vh - top - 16)
    popStyle.value = {
      top: top + 'px', left,
      maxWidth: maxW + 'px', maxHeight: maxH + 'px',
    }
  }
}

function areaKeep() {
  if (_closeTimer) { clearTimeout(_closeTimer); _closeTimer = null }
}
function areaEnter(key, ev) {
  areaKeep()
  _placePop(ev, key)
  openArea.value = key
}
function areaLeave() {
  if (pinnedArea.value) return                    // 已固定 ⇒ 不随鼠标离开而收起
  if (_closeTimer) clearTimeout(_closeTimer)
  _closeTimer = setTimeout(() => { openArea.value = ''; _closeTimer = null }, 180)
}
/** 触屏兜底：点一级项 = 固定/取消固定弹窗（一级项本身**不是页面**，所以不导航）。 */
function areaToggle(key, ev) {
  if (pinnedArea.value === key) { pinnedArea.value = ''; openArea.value = '' }
  else { _placePop(ev, key); pinnedArea.value = key; openArea.value = key }
}
/** 弹窗里点走一个页签后收起（无论固定与否）—— 否则弹窗会一直挂在屏幕上。 */
function areaClose() {
  if (_closeTimer) { clearTimeout(_closeTimer); _closeTimer = null }
  pinnedArea.value = ''
  openArea.value = ''
}

/* ---------------------------------------------------------------------------
   v645 P2：弹窗手感三件套 —— 最近打开 / 已打开标记 / 键盘可达
   --------------------------------------------------------------------------- */
const RECENT_KEY = 'hergent_recent_pages'
const recents = ref([])
try {
  const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
  /* v849：历史数据是「纯路径字符串」数组，用 `locOf` 归一成 `{path,query}`，老记录不丢。 */
  recents.value = (Array.isArray(raw) ? raw : []).map(locOf).filter(Boolean)
} catch (_) { recents.value = [] }

/** 记录一次访问（最多 12 条，按**完整身份**去重，最新的在前）。写失败（隐私模式）不影响使用。
 *  v849：旧版只存 `path` ⇒ 打开「历史期次」后「最近打开」里显示成「本期预报」，
 *  点回去也落在主表；同 path 的 7 个子页共用一条记录，状态互相串台。 */
function pushRecent(x) {
  const loc = locOf(x)
  if (!loc || !loc.path) return
  const key = entryKey(loc)
  const arr = recents.value.filter((r) => entryKey(r) !== key)
  arr.unshift(loc)
  recents.value = arr.slice(0, 12)
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recents.value)) } catch (_) { /* 忽略 */ }
}
/** 本区「最近打开」：与本区条目求交集 ⇒ 只显示属于本区的、且当前角色仍有权访问的。
 *  v849：交集改按 `entryKey`（path+tab+q）算，名字与落点都取自命中的那个条目。 */
function recentFor(it) {
  if (!it || !it.groups) return []
  const items = it.groups.flatMap((g) => g.items)
  const byKey = new Map(items.map((x) => [entryKey(x), x]))
  const out = []
  for (const loc of recents.value) {
    if (out.length >= 6) break
    if (!canSee(loc.path)) continue                      // 🔴 判据与侧栏同源，不另立名单
    const key = entryKey(loc)
    const hit = byKey.get(key)
    if (!hit) continue
    out.push({ key, name: hit.name, to: Object.keys(loc.query || {}).length ? loc : loc.path })
  }
  return out
}
/** 点击弹窗条目：记最近 + 收起（收起行为与原来一致）。 */
function onPick(x) {
  pushRecent(x)
  areaClose()
}
/** 该功能是否已在标签栏打开（读 useTabs，与 TabBar 同一份状态）。
 *  v849：按 `entryMatches` 判身份 —— 打开「本期预报」不再把同区 7 条一起点亮。 */
function isTabOpen(x) {
  return tabs.value.some((t) => entryMatches(x, t.path, t.query))
}
/** v851：这一行有没有**常驻**右侧按钮（创建 / 明细）⇒ 决定「已打开」圆点放哪儿。
 *  ⚠️ 动态徽标 `badgeOf(x)` 故意不计入：它随后端待办数出现/消失，拿它定位置会让
 *     圆点在「贴名字」与「行末」之间来回跳。徽标本身仍由 item 的 `flex:1` 顶到右端。 */
function rowTail(x) {
  return !!(x && (x.create || x.drill))
}

/* v649：徽标的**动态待办数**（后端 /api/reports/badges，与对应报表同源）。
   🔴 取不到就不显示（回落 NAV 里的静态 badge 或隐藏），绝不显示一个"永远不变"的假数。 */
const badges = ref({})
function badgeOf(x) {
  /* v849：动态徽标也按**条目身份**取，不回落裸 `path`。
     后端当前只发 `/reports/ar-summary`（该入口无 tab/q ⇒ 身份键就是 path，行为一字不变）；
     但若仍用 `badges.value[x.path]`，将来给 `/forecast` 这类同 path 多入口的页发一个徽标，
     会一次性贴到整组 7 条上 —— 与圆点同型的批量误显示，这里提前堵住。 */
  return badges.value[entryKey(x)] || x.badge || null
}
async function loadBadges() {
  try {
    const d = await api('/api/reports/badges', { silent401: true })
    const m = (d && d.badges) || {}
    // count 为 0 ⇒ 没有待办 ⇒ 不显示徽标（"可催收 0"是噪音）
    const out = {}
    for (const k of Object.keys(m)) {
      const b = m[k]
      if (b && Number(b.count) > 0) out[k] = b
    }
    badges.value = out
  } catch (_) {
    badges.value = {}
  }
}
/** 弹窗内条目（供方向键导航用）。弹窗 Teleport 到 body ⇒ 需按 class 查询。 */
function _popItems() {
  const pop = document.querySelector('.sb-pop')
  return pop ? Array.from(pop.querySelectorAll('.sb-pop-item')) : []
}
/** 方向键在当前弹窗条目间移动焦点；Enter 由浏览器默认的链接行为接管。 */
function _moveFocus(step) {
  const items = _popItems()
  if (!items.length) return
  const cur = items.indexOf(document.activeElement)
  const next = cur < 0 ? (step > 0 ? 0 : items.length - 1) : (cur + step + items.length) % items.length
  items[next].focus()
}
/* v388：弹窗的「跟随收起」两处 `watch` 见下方（必须写在 `useRoute()` **之后**）：
   `const route` 有 TDZ，提前引用会 `ReferenceError`。 */
onBeforeUnmount(() => { if (_closeTimer) clearTimeout(_closeTimer) })

// 通知偏好（本地）：徽标要扣掉「被你收起的类」，且必须与面板共用同一份规则、同一个算法
// —— 两边各算一遍 = 同屏两个数字对不上。
import { badgeFromGroups } from '../composables/useNotiPrefs'

const router = useRouter()
const route = useRoute()

/* ---------------------------------------------------------------------------
   v1009（阶段 0-3）：全局单号搜索
   ---------------------------------------------------------------------------
   老板要的是一句话：「输单号直接到那张单」。生产实测（2026-11-26）：
     · 采购单 742 张（`CD` 舟谱导入 737 / `PO` 自建 5）
     · 销售单 22,506 行（`XSJS` 18,311 / `THJS` 退货 3,943 / `DB` 舟谱调拨 251 / `SO` 1）
     · 自建调拨单 1 张（`TF`）
   🔴 为什么必须新开一个端点：三个列表接口里**只有采购**有 `keyword` 参数，
      销售 / 调拨都没有 ⇒ 纯前端做不到「输单号直达」，只能翻页找。

   交互取舍：
     · 停止输入 320ms 自动查（≥2 字符），Enter 立即查 —— 不需要背快捷键
     · 命中多条时列出来点选，**不猜**「你想看哪一张」
     · 查不到只显示一句「没找到这个单号」，不报错、不弹窗
     · Esc 只清本框（不抢命令面板的 Esc）
   --------------------------------------------------------------------------- */
const docQ = ref('')
const docRows = ref([])
const docTotal = ref(0)
const docOpen = ref(false)
const docBusy = ref(false)
const docTip = ref('')
const docTruncated = ref(false)
let _docTimer = null
/* 🔴 竞态守卫：先发后到的慢请求不能覆盖新结果（打字快时必现）。 */
let _docSeq = 0

const DOC_KIND_LABEL = {
  purchase: '采购单',
  sale: '销售单',
  sale_return: '销售退货',
  sale_transfer: '调拨',
  transfer: '调拨单',
}
function docKindLabel (k) { return DOC_KIND_LABEL[k] || '单据' }

/* 🔴 `sale_return`（`THJS` 负数行）用 **SO_STATUS**，不是 `SR_STATUS`：
   这些行的真身就在 `sale_orders` 里，status 枚举是销售单那套（`signed` 等）。
   拿退货单词表去查会全落「未知」（`SR_STATUS` 只有 draft / confirmed / cancelled）。 */
function docStatusLabel (r) {
  const map = r.doc_kind === 'transfer' ? TRANSFER_STATUS
    : (r.doc_kind === 'purchase' ? PO_STATUS : SO_STATUS)
  return textOf(map, r.status, r.status ? '未知' : '—')
}

/** 单据 → 详情路由。三类销售行（销售 / 退货 / 舟谱调拨）共用 `InvSaleDetail`。 */
function docRoute (r) {
  if (r.doc_kind === 'purchase') return '/inventory/purchase/' + r.id
  if (r.doc_kind === 'transfer') return '/inventory/transfer/detail/' + r.id
  return '/inventory/sale/' + r.id
}

async function docFetch () {
  const q = docQ.value.trim()
  docOpen.value = true
  if (q.length < 2) {
    docRows.value = []; docTotal.value = 0; docTruncated.value = false
    docTip.value = q ? '至少输入 2 个字符' : ''
    return
  }
  const seq = ++_docSeq
  docBusy.value = true
  try {
    const r = await psiApi.docSearch(q, 8)
    if (seq !== _docSeq) return
    docRows.value = Array.isArray(r.rows) ? r.rows : []
    docTotal.value = Number(r.total || 0)
    docTruncated.value = !!r.truncated
    docTip.value = ''
  } catch (e) {
    if (seq !== _docSeq) return
    docRows.value = []; docTotal.value = 0; docTruncated.value = false
    docTip.value = '查询失败：' + ((e && e.message) || '请稍后重试')
  } finally {
    if (seq === _docSeq) docBusy.value = false
  }
}
function docRun () { docFetch() }
function docOnFocus () { docOpen.value = true; if (docQ.value.trim().length >= 2) docFetch() }
function docReset () {
  if (_docTimer) { clearTimeout(_docTimer); _docTimer = null }
  docQ.value = ''; docRows.value = []; docTotal.value = 0
  docTruncated.value = false; docTip.value = ''; docOpen.value = false
}
function docGo (r) {
  const to = docRoute(r)
  docReset()
  router.push(to)
}
/* 🔴 清空**不能**再触发一次查询（v1009 真机验收踩到）：
   `docReset()` 把 `docQ` 置空 → 这个 watch 照常 320ms 后跑一次 `docFetch()` →
   `docFetch` 开头 `docOpen = true` ⇒ **按 Esc 关掉的面板自己又弹回来**，
   用户看到的是「Esc 没反应」。所以空串在这里就地收口，不发请求。
   `docFetch` 内部的「至少输入 2 个字符」提示仍然保留 —— 它管的是「敲了字但不够」。 */
watch(docQ, () => {
  if (_docTimer) clearTimeout(_docTimer)
  if (!docQ.value.trim()) {
    _docTimer = null
    docRows.value = []; docTotal.value = 0; docTruncated.value = false
    docTip.value = ''; docOpen.value = false
    return
  }
  _docTimer = setTimeout(() => { docFetch() }, 320)
})
/** 点空白处收起结果（用 `mousedown`，比 `blur` 更早，避免点不到结果行）。 */
function _docOutside (e) {
  const el = e.target && e.target.closest ? e.target.closest('.tb-doc') : null
  if (!el) docOpen.value = false
}
onMounted(() => document.addEventListener('mousedown', _docOutside))
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', _docOutside)
  if (_docTimer) clearTimeout(_docTimer)
})

/* ---------------------------------------------------------------------------
   v396（2026-10-08）批次 7：**全局标签栏**（对齐舟谱）
   ---------------------------------------------------------------------------
   背景（老板原话）：「点击弹窗中的单个字段，会把整个模块的所有标签全部展示出来，
   这个行为是错误的」⇒ 退役「模块内固定页签」（5 处），改为「点一个开一个」的
   打开历史标签栏。状态在 `composables/useTabs.js`，UI 在 `components/TabBar.vue`。

   🔴 **路由是唯一真相**：只要 `route.fullPath` 变了，就确保有对应标签并激活它；
     点标签 / 关标签要走哪条路，也全部由这里算出来 ⇒ TabBar 组件里没有导航逻辑。
     ⚠️ `immediate: true` 是必需的：首屏加载完的那一刻就要有**第一个**标签，
        否则标签栏在第一次跳转前是空的（而它本该显示"当前在哪一页"）。
   --------------------------------------------------------------------------- */
const { tabs, activeKey, openTab, closeTab, resetTabs } = useTabs()

/** ⟳ 刷新：**只重建当前标签的组件**（`viewKey` 里只含这个计数，见模板注释）。 */
const viewTick = ref(0)
const viewKey = computed(() => 'v' + viewTick.value)

watch(() => route.fullPath, () => { openTab(route) }, { immediate: true })

/* ---------------------------------------------------------------------------
   v720：页面对话大纲补齐（sr-only `<h1>`）
   ---------------------------------------------------------------------------
   由来：v501（销售/采购/调拨列表）与 v509 把 `.page-hd` 整块退役，页面身份收归顶部
   标签栏。视觉上没问题，但**语义上页面失去了标题根节点** —— 生产实测 9 页里
   「工作台 / 本期预报 / 商品档案 / 客户档案 / 销售单 / 采购单」6 页 `h1 = 0`
   （v719 只给「本来就有页头」的页面把 h2 改成了 h1，这 6 页本来就没有）。
   读屏用户进来听到的第一句是工具栏里的按钮名，而不是「这是哪一页」。

   做法：外壳补一个 `.sr-only` 的 h1，标题取 `tabTitle()`（标签栏同一个唯一源，
   不再造第二套命名）；**页面自己已经有可见 h1 时不补**（避免一页两个 h1）。

   🔴 为什么用「渲染后回查 DOM」而不是让各页注册标记：
      26 个页面各有各的装配时机（有的页头在子组件里、有的异步才出），
      让每页自己声明「我有 h1」= 26 处必须同步维护的第二真相源，漏一处就静默两个 h1。
      回查 DOM 只有一处判据，新增页面自动适配。
   🔴 为什么要重试两次：路由切换后页面是**异步 chunk**，第一次检查往往在组件挂载之前，
      那时必然「没有 h1」⇒ 会在有页头的页面上错误地补一个，结果两个 h1。
   --------------------------------------------------------------------------- */
const srTitle = computed(() => tabTitle(route.path, route.query, route.meta && route.meta.title) || '')
const showSrH1 = ref(true)
let srTimers = []
function syncSrH1() {
  srTimers.forEach(clearTimeout)
  const probe = () => {
    /* 只看 `.view-wrap`（页面内容区）里**可见的** h1 —— 两个例外都要处理：
       ① 外壳这个 sr-only h1 在 `.view-wrap` 外面，不会自己把自己数进去；
       ② 商品档案 / 客户档案的 `Archive.vue` 外壳自 v501 起把页头 `display:none`，
          它里面的 h1 **存在但不可见** —— 而 `display:none` 同时会把它移出无障碍树，
          对读屏来说等于没有。所以判据必须是「可见」而不只是「存在」，
          否则这两页会永远拿不到 sr-only h1（v720 第一版就是这么漏的）。
       `getClientRects().length` 是判断可见最省事且不过度触发重排的写法。 */
    const h = document.querySelector('.view-wrap h1')
    showSrH1.value = !(h && h.getClientRects().length > 0)
  }
  srTimers = [setTimeout(probe, 0), setTimeout(probe, 160), setTimeout(probe, 520)]
}
watch(() => route.fullPath, () => { showSrH1.value = true; syncSrH1() }, { immediate: true })
onBeforeUnmount(() => srTimers.forEach(clearTimeout))

/** 标签 → vue-router 的 `to`（无 query 时给字符串，避免 URL 上多一个空 `?`）。 */
function tabLink(t) {
  return Object.keys(t.query || {}).length ? { path: t.path, query: t.query } : t.path
}

function onTabRefresh(key) {
  const t = tabs.value.find(x => x.key === key)
  if (!t) return
  /* 非当前标签：**切过去本身就是重载**（组件按路由重建）⇒ 不再叠一次强制刷新，
     否则会"刷两次"（先重建、又 bump tick 再重建）。 */
  if (key !== activeKey.value) { router.push(tabLink(t)); return }
  viewTick.value++
}

/**
 * 关闭标签。
 * 🔴 三条分支必须分清（这是最容易写成"点一下别人的 ×，人却被踢走"的地方）：
 *   · 关的是**非当前**标签 ⇒ 只移除，**不导航**；
 *   · 关的是当前、还有邻居 ⇒ 去**右邻**（没有则左邻）—— 与浏览器标签一致；
 *   · 全关完了 ⇒ **回首页**（Q2 B；首页会立刻开出一个「经营工作台」标签，
 *     所以永远不会出现"一个标签都没有"的空白态）。
 */
function onTabClose(key) {
  const r = closeTab(key)
  if (!r.removed || !r.wasActive) return
  if (r.next) router.push(tabLink(r.next))
  else router.push('/workbench')
}

/* v388（2026-10-07）批次 2：切换路由 / 折叠侧栏时收起悬停弹窗。
   折叠后 `.sb-area` 已被 `display:none`，而弹窗是 `position:fixed` —— 它**不受**父级
   `display` 影响，留着就是"漂在空处的一块"。
   ⚠️ 这两行**必须**写在 `useRoute()` **之后**：`const route` 处于 TDZ，提前引用会
      `ReferenceError`（构建期不报、页面运行才炸 —— 本轮实测踩到过）。 */
watch(() => route.fullPath, areaClose)
watch(() => store.ui.sidebarOpen, areaClose)

/* ---------------------------------------------------------------------------
   v390（2026-10-07）批次 3：**当前页高亮**（弹窗条目 + 一级项两级）
   ---------------------------------------------------------------------------
   🔴 为什么不能直接用 `router-link-active`：弹窗里「历史期次 / 报单配置 / 商品目标」
      三条的 `to` 是**同一个 path、不同 query**（`/forecast?tab=…`）。vue-router 的
      `router-link-active` 按 **matched 路由记录**判，不看 query ⇒ **三条会同时高亮**。
      这在本轮真机验证时一眼可见（3 条一起变蓝＝分不清自己在哪个页签）。

   ⇒ 改成自己算：**path 相同 且 tab 相同**才算当前。对不带 `tab` 的条目（绝大多数）
     退化成"path 相同"，与旧行为一致；`.cur` 是**唯一**的高亮来源，
     所以不存在"两套判据各亮一半"。
   --------------------------------------------------------------------------- */
function isCur(x) {
  /* v849：判据搬到 `entryMatches`，与「已打开」圆点共用**同一份实现**。
     原来这里逐条写 effTab + q 的逐键比较，圆点却另写「只比 path」—— 两份实现
     漂移的结果就是本次报障。行为一字未变（同一段逻辑，换个调用点）。 */
  return entryMatches(x, route.path, route.query)
}

/** 一级项高亮：本区声明了锚点、且正停在锚点页 ⇒ 亮；或**任一子条目**是当前页 ⇒ 亮。
 *  §七「当前页高亮」要求一级项也亮 —— 否则站在 `/archive/products` 时侧栏毫无指示。 */
function areaCur(it) {
  if (it.path && route.path === it.path) return true
  return !!(it.groups && it.groups.some(sg => sg.items.some(isCur)))
}

/* v291（2026-09-27）：`canSee(path)` 直接引自 `constants/pages.js` 的页面注册表。
   🔴 别再在任何地方写 `v-if="store.user.role === 'boss'"` 这类硬编码角色判断 ——
      那样写出来的下一个入口注定与注册表漂移（本项目 v267 的假入口、
      v275 的假封锁都是这么来的）。要改"谁看得见哪一页"，只改 `constants/pages.js` 一张表。

   ⚠️ v390（2026-10-07）**计数订正**：本段原写「本模板 24 处菜单项（桌面侧栏 12 +
      手机底栏 3 + 手机抽屉 9）全部走它」—— 那个**字面计数已不成立**，别再拿它当基线：
        · v311 起三面已改成**表驱动**（读同一张 `NAV`），本轮的 `resolveNavItem` 再把
          收窄**抽成一份实现** ⇒ 模板里现在**一处判据都没有**（v291 那条纪律的终点）。
        · `canSee(` 在 Shell.vue 全文只剩 **3 处调用、2 个定义**：
            - `resolveNavItem`（2 处：职能区准入锚点 + 条目本身）—— **唯一收窄实现**；
            - `mnavItems`（1 处：底部栏那三项按 `path` 取）。
          ⇒ 三个渲染面（桌面侧栏 / 手机底栏 / 手机抽屉）**共用**它，「面数」不再等于暴露面。
      🔴 护栏同步：`role-registry-consistency-check.py` 的 F2 段 v390 已把判据从
         「数 `canSee('/x')` 字面出现次数」改成**按数据流判**（消费 `NAV` 的面，其定义闭包
         里必须出现 `canSee(`）—— 否则本次重构会让那条断言**永久变红**，
         而"永远红的断言"正是本项目最贵的坑（见该脚本 v325 段自述）。 */

/* ---------------------------------------------------------------------------
   v275（2026-09-25）：被路由守卫拒了以后的落地提示
   ---------------------------------------------------------------------------
   `router/index.js` 的守卫发现角色不够时，会把用户送回 `#/workbench?denied=<页面名>`。
   这里负责把这件事**说出来** —— 否则 URL 悄悄变了却没有任何解释，
   用户只会以为"点坏了/页面没了"。这正是我们反复在修的那类静默失败。
   顺手把 query 清掉：不清的话刷新 / 回退 / 把链接转给别人都会再弹一次
   （即使对方本来就有权限，也会先看到一句"没有权限"）。

   ⚠️ `immediate: true` 是必须的：深链首次进入时守卫的跳转发生在 Shell 挂载**之前**，
      这个 watch 装得太晚就漏掉那一次（表现为"被弹回来了但没有任何提示"）。
   --------------------------------------------------------------------------- */
watch(() => route.query.denied, (v) => {
  if (!v) return
  toast('没有「' + String(v) + '」这一页的访问权限，已回到经营工作台', 'warn')
  Promise.resolve(router.replace({ path: route.path, query: {} })).catch(() => {})
}, { immediate: true })

/* 通知中心（P0-1a）：铃铛拉的是**聚合简报**（briefing 按 (event_key,msg_type) 归并后的少量
   分组，tenant_1 实测只有 7 组），不是流水 —— 明细由面板按需拉，
   避免每 2 分钟把 2 万条流水拖下来。
   为什么不用 list({limit:1}) 取 unread_count：那个数扣不掉「按你的设置收起的类」，
   铃铛会一直红着而面板里空空如也。
   badgeFromGroups 是**纯函数**，与通知面板头部共用 —— 同一份规则、同一批 groups
   必然得出同一个数，不会出现「铃铛 3、面板 2」。 */
const notiOpen = ref(false)
const notiUnread = ref(0)
let notiTimer = null

async function loadNotiUnread() {
  try {
    const b = await messagesApi.briefing()
    notiUnread.value = badgeFromGroups(b.groups || [])
  } catch (_) { /* 通知拉取失败不打扰用户，等下一轮重试 */ }
}
function toggleNoti() {
  userMenuOpen.value = false          // 与用户菜单互斥，避免两个浮层叠在一起
  notiOpen.value = !notiOpen.value
  if (notiOpen.value) loadNotiUnread()
}
onMounted(() => {
  loadNotiUnread()
  notiTimer = setInterval(loadNotiUnread, 120000)   // 2 分钟一次：够及时，又不至于打后端
})
onBeforeUnmount(() => { if (notiTimer) clearInterval(notiTimer) })

/* ---------------------------------------------------------------------------
   v296（2026-09-27）权限联动兜底 —— 「人一直停在某个页面」也要能跟上权限变化
   ---------------------------------------------------------------------------
   🔴 为什么必须有这一层：设置页保存时前端会强制重拉（那是最快路径，见 `Settings.vue`），
      但**别的会话**没有任何触发点 —— 如果那个人正停在报表页、不点导航、也不刷新，
      他会一直按旧权限用下去，而系统里没有任何一处能自证这件事。
   两个触发点，覆盖两种"人回来的时刻"：
     · `visibilitychange` → 可见：切回标签页就查一次。这正是真实场景 —— 老板改完权限，
       在微信里喊一声"你重新进一下"，对方切回浏览器标签页，这一刻必须已经生效。
     · 60 秒轮询：一直盯着屏幕、没切走的情形。
   🔴 两个触发点都走 `store.refreshPermsIfChanged()`（内部 20 秒节流 + 全静默 + 并发去重），
      所以最坏情况也只是每个周期多打一个**几十字节**的请求，不会给后端添负担。
   ⚠️ 与上面的通知轮询（2 分钟）分开两个 timer：两者周期不同、失败语义也不同，
      合并会让"通知失败"和"权限失败"互相拖累，也会让任一个的改动都要重算另一个。
--------------------------------------------------------------------------- */
let permsTimer = null
let badgeTimer = null   // v649：徽标待办数刷新定时器
function onVisibilityCheck() {
  if (document.visibilityState === 'visible') store.refreshPermsIfChanged(true)
}
onMounted(() => {
  permsTimer = setInterval(() => store.refreshPermsIfChanged(true), 60000)
  document.addEventListener('visibilitychange', onVisibilityCheck)
  // v649：入口徽标的待办数。首屏拉一次 + 每 10 分钟刷新（应收状态一天内会变）。
  loadBadges()
  badgeTimer = setInterval(loadBadges, 600000)
})
onBeforeUnmount(() => {
  if (permsTimer) clearInterval(permsTimer)
  if (badgeTimer) clearInterval(badgeTimer)
  document.removeEventListener('visibilitychange', onVisibilityCheck)
})

function toggleTheme() {
  setTheme(store.ui.theme === 'light' ? 'dark' : 'light')
}

async function logout() {
  // 先通知服务端销毁会话（失败不阻塞本地清理；silent401 保证 401 时不重复跳转）
  try { await api('/api/auth/logout', { method: 'POST', silent401: true }) } catch (_) {}
  resetTenantContext()   // 清本地 tenant_id + hergent_tenant cookie，避免污染下一次登录
  clearChatCache()       // 清本地会话缓存，避免下一个登录的账号看到上一个账号的对话
  store.resetPerms()     // v291：清权限缓存（同租户换账号会串味，见 store/index.js::resetPerms）
  auth.token = ''
  auth.user = null
  router.push('/login')
}

/* 空闲超时（IdleTimeout 组件）→ 走与手动登出同一路径，额外给出原因提示 */
function onIdleTimeout() {
  toast('已因长时间无操作自动退出登录')
  logout()
}

/* 用户菜单 + 修改资料 */
const userMenuOpen = ref(false)
const profileOpen = ref(false)
const profileSaving = ref(false)
const profileForm = ref({ display_name: '', username: '' })
const profileMsg = ref('')
const profileOk = ref(false)

function toggleUserMenu() { userMenuOpen.value = !userMenuOpen.value }
function openProfile() {
  userMenuOpen.value = false
  const u = auth.user || {}
  profileForm.value = { display_name: u.display_name || '', username: u.username || '' }
  profileMsg.value = ''
  profileOk.value = false
  profileOpen.value = true
}
function doLogout() { userMenuOpen.value = false; resetTabs(); logout() }
async function saveProfile() {
  profileSaving.value = true
  profileMsg.value = ''
  try {
    const body = { display_name: profileForm.value.display_name, username: profileForm.value.username }
    await api('/api/auth/profile', { method: 'PUT', body })
    const u = auth.user || {}
    u.display_name = profileForm.value.display_name || u.display_name
    u.username = (profileForm.value.username || '').trim() || u.username
    auth.user = u
    store.user.name = u.display_name || u.username || '我'
    profileOk.value = true
    profileMsg.value = '已保存'
    toast('资料已更新')
    setTimeout(() => { profileOpen.value = false }, 700)
  } catch (e) {
    profileOk.value = false
    profileMsg.value = (e && e.message) ? e.message : '保存失败'
  } finally {
    profileSaving.value = false
  }
}

function openCopilot() {
  store.ui.copilotOpen = true
}

const cmdOpen = ref(false)

/* 快捷键：⌘K / Ctrl+K 唤起 AI 副驾；⌘Shift+K / Ctrl+Shift+K 唤起命令面板（均对输入框豁免）；
   ⌘Shift+O / Ctrl+Shift+O 让副驾另起一段新对话（v663） */
function onKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
    const t = e.target
    const tag = t && t.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return
    /* v325（2026-09-29）：无 AI 权限 ⇒ **不拦这个键**。
       🔴 顺序很重要：`preventDefault()` 必须在判据**之后**。
          若先 preventDefault 再判权限，没有 AI 的角色按 ⌘K 会被"吃掉"——
          浏览器什么都没发生、命令面板（Shift+K 那条）也进不去，用户只会以为系统卡了。 */
    if (!e.shiftKey && !store.canUseAi()) return
    e.preventDefault()
    if (e.shiftKey) cmdOpen.value = true
    else store.ui.copilotOpen = !store.ui.copilotOpen
  }
  /* ⌘⇧O / Ctrl+Shift+O = 副驾「另起一段新对话」（对齐 ChatGPT 的肌肉记忆）。
     🔴 必须先 `copilotOpen = true` 再递增 tick —— 抽屉是 v-if 挂载的，关着的时候
        它没实例可监听；靠 open 监听里 `consumeNewTick()` 就能在"从关到开"的同一拍
        直接落到空白新对话（而不是先恢复历史、再被 tick 拽走，那样会闪一下旧会话）。
     🔴 与 ⌘K 相反，这里**不豁免输入框** ——「打字打到一半想换个话题」正是高频场景，
        豁免会让用户在输入框里按了毫无反应，还以为快捷键坏了。
        ⌘⇧O 不是浏览器保留组合，误触成本可忽略。
     🔴 `preventDefault()` 仍在判据**之后**（同 ① 的理由）：无 AI 权限时不吃掉这个键。 */
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'o' || e.key === 'O')) {
    if (!store.canUseAi()) return
    e.preventDefault()
    store.ui.copilotOpen = true
    store.ui.copilotNewTick++   // 抽屉 watch 到信号后执行 newSession（见 CopilotDrawer）
  }
  /* v645 P2：弹窗打开时的键盘操作 —— Esc 收起、↑↓ 在条目间移焦点。
     🔴 为什么必须补：弹窗此前**只能靠鼠标**（Tab 能进但没法遍历方向、也没有 Esc），
        键盘用户/触控板用户在弹窗里"卡住"只能移开鼠标等 180ms 延时收起。 */
  if (e.key === 'Escape' && openArea.value) {
    e.preventDefault()
    areaClose()
    return
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && openArea.value) {
    e.preventDefault()
    _moveFocus(e.key === 'ArrowDown' ? 1 : -1)
  }
}

onMounted(() => {
  if (auth.user) store.user.name = auth.user.display_name || auth.user.name || auth.user.username || '我'
  /* v206：拉本账号在**当前租户**下的模块权限（幂等，租户变了会自己重取）。
     失败时 store 保持「未知」⇒ canModule 一律 true（不隐藏），边界仍在后端。 */
  store.loadPerms()
  window.addEventListener('keydown', onKeydown)
  /* 恢复用户上次拖拽保存的侧栏宽度 */
  try {
    const saved = parseFloat(localStorage.getItem('hergent_sidebar_w'))
    if (!isNaN(saved) && saved >= SIDEBAR_MIN && saved <= SIDEBAR_MAX) {
      document.documentElement.style.setProperty('--sidebar-w', saved + 'px')
    }
  } catch (_) {}
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('mousemove', onResizeMove)
  document.removeEventListener('mouseup', stopResize)
})

/* ---- 侧栏拖拽调宽 ---- */
const SIDEBAR_MIN = 160
const SIDEBAR_MAX = 420
const resizing = ref(false)
let _startX = 0
let _startW = 0

function _sidebarW() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')
  const n = parseFloat(v)
  return isNaN(n) ? 248 : n
}
function startResize(e) {
  if (!store.ui.sidebarOpen) return
  resizing.value = true
  _startX = e.clientX
  _startW = _sidebarW()
  document.addEventListener('mousemove', onResizeMove)
  document.addEventListener('mouseup', stopResize)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}
function onResizeMove(e) {
  let w = _startW + (e.clientX - _startX)
  if (w < SIDEBAR_MIN) w = SIDEBAR_MIN
  if (w > SIDEBAR_MAX) w = SIDEBAR_MAX
  document.documentElement.style.setProperty('--sidebar-w', w + 'px')
}
function stopResize() {
  if (!resizing.value) return
  resizing.value = false
  document.removeEventListener('mousemove', onResizeMove)
  document.removeEventListener('mouseup', stopResize)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  try { localStorage.setItem('hergent_sidebar_w', getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) } catch (_) {}
}
</script>

<style scoped>
.shell{display:flex;flex-direction:column;height:100vh;background:radial-gradient(1200px 420px at 72% -8%,rgba(15,118,110,.07),transparent 60%),var(--bg2)}
.topbar{height:var(--topbar-h);display:flex;align-items:center;justify-content:space-between;gap:var(--sp-4);padding:0 var(--sp-5);background:var(--glass-bg);backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur);border-bottom:1px solid var(--glass-border);flex-shrink:0;z-index:10}

/* ── v1009（阶段 0-3）顶栏「搜单号」──────────────────────────────────
   🔴 用 `flex:0 1 210px` + `min-width:132px`：顶栏是 space-between 三段，
      给死宽度会在 1024px 下把右侧图标挤出去；用可伸缩 + 下限即可自动让位。
   🔴 `z-index:60`：必须高于侧栏弹层（40）与页面内容，否则结果面板被盖住。 */
.tb-doc{position:relative;display:flex;align-items:center;gap:var(--sp-1);height:28px;padding:0 var(--sp-2);
  flex:0 1 210px;min-width:132px;border:1px solid var(--bd);border-radius:var(--radius-sm);
  background:var(--bg3);transition:border-color .15s ease,box-shadow .15s ease,background .15s ease}
.tb-doc:focus-within{border-color:var(--p-dark);background:var(--bg);box-shadow:0 0 0 3px var(--p-bg)}
.tb-doc-ic{display:flex;flex-shrink:0;color:var(--t3)}
.tb-doc-in{flex:1;min-width:0;border:0;outline:none;background:transparent;font-family:inherit;
  font-size:var(--fs-sm);color:var(--t1)}
.tb-doc-in::placeholder{color:var(--t3)}
.tb-doc-x{border:0;background:transparent;color:var(--t3);cursor:pointer;font-size:var(--fs-lg);line-height:var(--lh-none);
  padding:0 var(--sp-h2)}
.tb-doc-x:hover{color:var(--t1)}
.tb-doc-pop{position:absolute;top:calc(100% + 6px);right:0;width:400px;max-width:min(400px,92vw);
  padding:var(--sp-1);background:var(--bg);border:1px solid var(--bd);border-radius:var(--radius-md);
  box-shadow:var(--shadow-lg);z-index:60;max-height:min(60vh,360px);overflow:auto}
.tb-doc-row{display:grid;grid-template-columns:1fr auto;grid-template-areas:"no amt" "meta st";
  gap:var(--sp-h2) var(--sp-2);align-items:center;width:100%;padding:var(--sp-h6) var(--sp-2);border:0;border-radius:var(--radius-xs);
  background:transparent;text-align:left;cursor:pointer;font-family:inherit}
.tb-doc-row:hover,.tb-doc-row:focus-visible{background:var(--p-bg);outline:none}
.tb-doc-no{grid-area:no;font-size:var(--fs-base);font-weight:600;color:var(--t1);
  font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-doc-amt{grid-area:amt;font-size:var(--fs-sm);color:var(--t2);font-variant-numeric:tabular-nums}
.tb-doc-meta{grid-area:meta;display:flex;align-items:center;gap:var(--sp-h6);min-width:0}
.tb-doc-kind{flex-shrink:0;padding:0 5px;border-radius:var(--radius-pill);font-size:var(--fs-xs);line-height:var(--lh-none);
  background:var(--bg4);color:var(--t2)}
/* 🔴 四类单据的徽标色**全部走令牌**（v1009 首次提交时写了 3 个裸 hex，被
   `check-tokens.mjs` 拦下 —— 护栏是对的：深色模式下裸 hex 不会跟着换档）。
   配色语义：采购=品牌绿（主业务）/ 销售=客户紫 / 退货=红 / 调拨=橙。
   底色一律取对应 `--*-rgb` 的 12%~14%，深浅两套主题自动适配。 */
.tb-doc-kind.is-purchase{background:rgba(var(--p-rgb),.12);color:var(--p-ink)}
.tb-doc-kind.is-sale{background:rgba(var(--purple-rgb),.14);color:var(--purple)}
.tb-doc-kind.is-sale_return{background:rgba(var(--dan-rgb),.14);color:var(--dan)}
.tb-doc-kind.is-transfer,.tb-doc-kind.is-sale_transfer{background:rgba(var(--war-rgb),.14);color:var(--war)}
.tb-doc-who{font-size:var(--fs-sm);color:var(--t3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-doc-st{grid-area:st;font-size:var(--fs-sm);color:var(--t3);white-space:nowrap}
.tb-doc-tip{padding:var(--sp-h10) var(--sp-2);font-size:var(--fs-sm);color:var(--t3);text-align:center}
/* 窄屏（≤1100px）收起搜单号：顶栏优先保「AI / 通知 / 主题 / 用户」四个入口，
   单号搜索在列表页有自己的筛选框可替代。 */
@media (max-width:1100px){.tb-doc{display:none}}
.tb-demo{margin-left:var(--sp-h10);font-size:var(--fs-xs);background:rgba(255,149,0,.15);color:var(--war);padding:var(--sp-h2) var(--sp-h10);border-radius:var(--radius-sm)}
/* v417f：标签栏插进顶栏中间 ⇒ 左右三组**都不许收缩**，否则标签一多就把
   右侧动作区（通知 / 主题 / 用户）挤没了。收缩只由中间的 `.tabbar` 承担。 */
.tb-brand{display:flex;align-items:center;gap:var(--sp-2);flex:1;min-width:0}
.tb-brand-logo{width:22px;height:22px;border-radius:var(--radius-xs);display:block}
.tb-brand b{font-size:var(--fs-lg);font-weight:600;letter-spacing:.2px}
.tb-sub{font-size:var(--fs-sm);color:var(--t3);padding:3px var(--sp-2);border-radius:var(--radius-sm);background:var(--p-bg);color:var(--p-ink)}
.tb-right{display:flex;align-items:center;gap:var(--sp-2);flex:1;min-width:0;justify-content:flex-end}
/* v708：`.tb-btn` 与 `.tb-user` 都不许收缩 —— 顶栏空间不够时，宁可让空间从
   `.tb-brand`（有 flex:1 且 min-width:0）那里让出来，也不要挤压图标和名字。 */
.tb-btn{width:34px;height:34px;display:flex;align-items:center;justify-content:center;border:none;background:none;border-radius:var(--radius-sm);color:var(--t2);flex-shrink:0}
.tb-btn:hover{background:var(--bg2);color:var(--p-ink)}
/* 通知铃铛：未读数用中文数目直接显示，不用英文缩写 */
.tb-bell{position:relative}
/* v723：底色 `--dan` → `--dan-solid`。11px 白字在深色提亮红 #ff453a 上只有 3.41:1（需 4.5），
   徽标数字是本条最要紧的信息，不能是整页最淡的字。 */
.tb-bell-n{position:absolute;top:2px;right:2px;min-width:15px;height:15px;padding:0 var(--sp-1);border-radius:var(--radius-sm);background:var(--dan-solid);color:#fff;font-size:var(--fs-xs);line-height:var(--lh-none);display:flex;align-items:center;justify-content:center;font-weight:600;box-shadow:0 0 0 2px var(--bg)}
.tb-user{height:32px;display:flex;align-items:center;padding:0 var(--sp-3);border-radius:var(--radius-lg);background:var(--p-bg);color:var(--p-ink);font-size:var(--fs-base);font-weight:500;cursor:pointer;flex-shrink:0;max-width:180px}
/* v708：名字单行 + 过长省略（hover 有 title 看全）。`min-width:0` 是让 ellipsis 真正生效的前提
   —— flex item 默认 min-width:auto，内容多长就多长，省略号永远不出现。 */
.tb-user-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}

.tb-ai{display:flex;align-items:center;gap:var(--sp-3);flex-shrink:0}
.tb-copilot{display:flex;align-items:center;gap:var(--sp-2);height:34px;padding:0 13px 0 11px;border:1px solid transparent;border-radius:var(--radius-pill);background:var(--p-bg);color:var(--p-ink);font-size:var(--fs-base);font-weight:500;cursor:pointer;transition:all var(--dur-base)}
.tb-copilot:hover{background:var(--p-solid);color:#fff;box-shadow:0 4px 14px rgba(15,118,110,.22)}
.tb-cp-ic{display:flex;align-items:center;justify-content:center}

.body{flex:1;display:flex;overflow:hidden;position:relative}
.sidebar{width:var(--sidebar-w);flex-shrink:0;display:flex;flex-direction:column;background:var(--glass-bg);backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur);border-right:1px solid var(--glass-border);transition:width var(--dur-slow)}
/* 拖拽时关闭过渡，保证实时跟手 */
.shell.resizing .sidebar{transition:none}
.sb-resizer{position:absolute;top:0;bottom:0;left:var(--sidebar-w);width:8px;margin-left:-4px;cursor:col-resize;z-index:12}
.sb-resizer::after{content:"";position:absolute;top:0;bottom:0;left:50%;width:2px;transform:translateX(-50%);background:transparent;transition:background var(--dur-base)}
.sb-resizer:hover::after,.sb-resizer.active::after{background:var(--p)}
.sb-nav{flex:1;overflow-y:auto;padding:var(--sp-3) var(--sp-h10)}
/* v623：侧栏底部备案号（阿里云 2026-10 备案核查；说明见模板内 .sb-beian 处）。
   flex-shrink:0 ⇒ 侧栏内容再长也不把它压没；折叠/手机端不渲染 ⇒ 无需媒体查询。 */
.sb-beian{flex-shrink:0;padding:var(--sp-h10) var(--sp-2) var(--sp-3);text-align:center;font-size:var(--fs-xs);line-height:var(--lh-normal);color:var(--t2);opacity:.55}
.sb-beian a{color:inherit;text-decoration:none}
.sb-beian a:hover{opacity:1;text-decoration:underline}
/* v677：侧栏条目高度**恢复到 v676 之前**（老板看 34px 觉得太挤，要退回原样）。
   高度 = line-height + 上下 padding（**不另设 height**）。
   `padding:9px 10px` + 13px × 行高 1.6(=20.8px) ⇒ **38.8px**，与 v675 及以前一致。
   ✅ 只恢复「高度」，**保留 v676 修掉的那两个缺陷**（这才是老板要的"恢复高度"而非"回滚")：
      · `line-height:1.6` 仍**显式**写在 `.sb-item` 上 —— 不写的话平铺项走继承的 1.6、
        而 `.sb-area-btn` 这类 `<button>` 走 UA 的 `line-height:normal` ⇒ 同一列两种行高
        （v676 实测 34.8 / 32，比改之前更参差）。
      · `.sb-area-btn` 仍是 `font-family:inherit`（不是 `font:inherit`）⇒ 字号唯一源在 `.sb-item`，
        12 项不再出现"平铺 38.8 / 职能区 40.4"的混排。
   🔴 高度**不写死**：加 `height:38px` 会在字号/行高一变时把文字挤出去
      （`.psi-tbl` 就踩过"内容盒 8px < 复选框 13px"的同类坑）。
   🔴 纵向 padding 下限 5px：再小 16px 图标会贴上下边、圆角 10px 会吃到图标。 */
/* 🔴 v735：侧栏一级项由 `--t2` 改 `--t1`。
   判据：侧栏是**一级导航**，不是"次要文字"。v717 把两级灰合并成 `--t2`(AA 安全) 时，
   判的是"能被读的次要文字"，导航根本不在这个类别里 —— 它每天被点几十次，
   却借了次要文字的灰。实测（v734 线上，1440×900）：
     浅色 `#6a6a70` on `#fcfcfd` = 5.25:1，而同屏 h1 是 16.83 ⇒ 落差 3.2 倍；
     深色 `#b4b4b8` on `#202022` = 7.83，数值不低，但它**是灰不是白**，挨着近白标题就显脏。
   改后 16.83 / 15.63 —— 与正文同级（Finder / Notion / Linear 都这么做）。
   🔴 必须与下一行同批上线：原来 hover 的**唯一**可见变化就是"字从灰变黑"，
      默认字色一改黑，hover 就毫无反应 ⇒ 底色同时由 `--bg`(纯白) 换 `--bg2`。
      （原来 `--bg` 与侧栏底 `#fcfcfd` 只差 3/255，本来就看不见。） */
/* v921（2026-11-15）：一级导航**放大一号**，与舟谱对齐。
   实测依据（线上 1600×1000，注入 CSS A/B）：舟谱侧栏 14px / 项高 48px / 图标约 20px，
   Hergent 原为 13px / 38.8px / 16px —— 三项同时偏小，整列比正文小一号、也更挤。
   改后实测：项高 48.4px（舟谱 48），7 项总高 272→339px，导航视口 912px **不溢出**，
   悬停弹层位置正常（top 102 / 高 197）。
   🔴 高度仍**只靠 padding 撑**（v677 纪律：写死 height 会在字号变化时把文字挤出去）：
      14px × 1.6 = 22.4 + 上下 13px × 2 ⇒ 48.4px。
   🔴 字号**唯一源仍是这一行**：`.sb-area-btn` 只继承 font-family，别在那里补 font-size
      （v676 的老坑：同一列出现两种行高）。
   ⚠️ 移动端底部 `.mnav-item` 是另一套样式，不受本行影响。 */
.sb-item{display:flex;align-items:center;gap:var(--sp-h10);width:100%;padding:13px var(--sp-h10);border-radius:var(--radius-sm);color:var(--t1);text-decoration:none;font-size:var(--fs-md);line-height:var(--lh-normal);transition:all var(--dur-base)}
.sb-item:hover{background:var(--bg2);color:var(--t1)}
.sb-item.router-link-active{background:var(--p-bg);color:var(--p-ink);font-weight:500}
/* ⚠️ v390（2026-10-07）：原 `.sb-grp`（分组标题：经营 / 核算 / 配置）**已随分组一起删除**
   —— 它是 v311 为「3 组 10 项」加的，v390 改成 8 项平铺后模板里已无引用，
   留着就是一条**永不命中的死规则**（本项目纪律：死 CSS 与死代码同罪，会被后人当成"还在用"）。
   若将来要恢复分组标题，连同模板里的 `<div class="sb-grp">` 一起加回来即可。 */

/* ---------------------------------------------------------------------------
   v388（2026-10-07）批次 2 · 职能区（area）+ 悬停弹窗 ／ v390 批次 3 扩展
   ---------------------------------------------------------------------------
   全部复用既有变量（--bg / --p-bg / --p-dark / --t1 / --t2 / --t3 / --bd /
   --glass-bg-strong / --glass-blur），**不新造任何色值** —— 深色模式换的只是
   变量取值，这里不需要第二份暗色规则（v362/363/367 的幽灵变量教训）。
   🔴 弹窗**不能**用 `position:absolute; left:100%` —— 实测会被祖先 `.sb-nav` 的
      `overflow-y:auto` 裁掉（`overflow-y:auto` 会把 `overflow-x` 一并算成 `auto`），
      表现为"hover 了但弹窗不出现"。故坐标由 JS 实测后写进 `:style`，见 `_placePop`。
      `.sb-area` 仍需 `position:relative` 作为语义锚点（不含定位职责）。 */
.sb-area{position:relative}
/* 🔴 v676：这里原来写的是 `font:inherit` —— 简写会把 **font-size 一起重置为继承值**，
   于是带 `.sb-area-btn` 的职能区条目从 `.sb-item` 的 13px 漂到 body 的 14px
   （行高 22.4 ⇒ 整行 40.4px），而平铺项（「经营工作台」这类 router-link）仍是
   13px ⇒ **同一列里两种行高**（38.8 / 40.4），肉眼能看出轻微参差。
   只继承字体族（button 的 UA 字体必须换掉），字号/行高交回 `.sb-item` 统一定义。
   ⚠️ 别再写回 `font:` 简写，也别在这里补 `font-size` —— 那是第二个来源，改一处必漏一处。 */
.sb-area-btn{font-family:inherit;border:none;background:none;cursor:pointer;text-align:left}
.sb-area.open>.sb-area-btn{background:var(--p-bg);color:var(--p-ink);font-weight:500}
.sb-area.pinned>.sb-area-btn{box-shadow:inset 0 0 0 1px var(--bd)}
/* v390：一级项「当前页高亮」（§七 要求）—— 与扁平项的 `.router-link-active`
   **视觉完全一致**，否则同一屏上两种"当前页"长得不一样。判定见 `areaCur()`。 */
.sb-area.cur>.sb-area-btn{background:var(--p-bg);color:var(--p-ink);font-weight:500}
.sb-caret{margin-left:auto;opacity:.55;transition:transform var(--dur-base)}
.sb-area.open .sb-caret{transform:rotate(90deg)}

/* ⚠️ 弹窗是 `<Teleport to="body">` + `position:fixed`：
   · 不能在 `.sb-area` 里用 `position:absolute; left:100%` —— 会被 `.sb-nav` 的
     `overflow-y:auto` 裁掉；
   · 也不能"留在原地 + 只改成 fixed" —— 实测（探针 `elementFromPoint`）**照样被裁**：
     坐标处命中的是正文元素，弹窗不在命中树上 ⇒ 看得见、点不到。
   · Teleport 出侧栏子树后，裁剪消失、包含块回到视口，坐标即 `getBoundingClientRect` 值。 */
/* v395（2026-10-08）：**横向多列面板**（对齐舟谱）。改之前是纵向窄条堆叠。
   🔴 v851：`flex-wrap` 从 `.sb-pop` 移到 `.sb-pop-body`（列容器），`.sb-pop` 改回 block ——
     目的是让「最近打开」chip 行**不再参与弹窗的 max-content 定宽**（详见模板 v851 注释）。
     `maxWidth` / `maxHeight` 仍由 `_placePop` 夹取，滚动落在 `.sb-pop` 上，行为不变。 */
.sb-pop{position:fixed;min-width:168px;display:block;
  background:var(--glass-bg-strong);backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur);
  border:1px solid var(--bd);border-radius:var(--radius-md);padding:var(--sp-h6);z-index:var(--z-shell-pop);
  /* v643：`maxHeight` 由 `_placePop` 按视口算好 ⇒ 内容超长时在弹窗**内部滚动**，
     不再溢出屏幕底部（改之前无高度约束，长列会被截断且无法滚到）。 */
  overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;
  box-shadow:0 8px 24px rgba(0,0,0,.12)}
/* v851：列容器。弹窗宽度 = 这个容器的列宽总和（+ 14px 内距）；
   `flex-wrap:wrap` 是列数过多时的兜底（配合 `_placePop` 给的 `maxWidth`）。 */
.sb-pop-body{display:flex;align-items:flex-start;flex-wrap:wrap}
/* 一个分组 = 一列。列宽自适应：`min-width` 保底、`max-width` 防某列过长，
   条目名字长的列自然更宽（同舟谱「设置」弹窗各列宽窄不一）。
   🔴 v850：`flex:1 1 auto` → `flex:0 1 auto`（不再 grow）。旧值会把 `_placePop`
      按「视口剩余宽度」给的 `maxWidth` 全部吃满 ⇒ 弹窗一出现「最近打开」行就
      从 671px 撑到 791px，4 列各涨 30px，名字→「创建」的空白随之从 14px 跳到
      44~70px（实测），看起来就是「创建按钮离前面的字段太远」。改成不 grow 后
      列宽回到内容所需，空白稳定在 14~40px，且不再随最近打开出现/消失而抖动。
      只改 grow，不改 shrink / min / max ⇒ 窄屏折行与列宽上限行为一字未变。 */
.sb-pop-col{flex:0 1 auto;min-width:124px;max-width:240px;padding:0 var(--sp-2) var(--sp-h2)}
.sb-pop-col + .sb-pop-col{border-left:1px solid var(--bd)}
/* 列标题：粗体置顶 + 下方细分隔线（同舟谱「采销管理」弹窗）。 */
.sb-pop-hd{font-size:var(--fs-xs);font-weight:600;color:var(--t2);letter-spacing:.8px;
  padding:var(--sp-h6) var(--sp-1) 5px;margin-bottom:var(--sp-1);border-bottom:1px solid var(--bd)}
/* v390：弹窗里的一行 = **两个可点区域**（左：对象名 → 列表/页签；右：「创建」→ 新建页）。
   `.sb-pop-row` 用 flex 让左边吃掉剩余宽度、右边 `flex-shrink:0` 固定不缩 ——
   条目名字长短不一时，右边的「创建」仍然**左右对齐**（§八 风险 6：靠分离度防误触）。 */
.sb-pop-row{display:flex;align-items:center;gap:var(--sp-1)}
.sb-pop-row>.sb-pop-item{flex:1;min-width:0;width:auto}
.sb-pop-item{display:flex;align-items:center;gap:9px;width:100%;padding:var(--sp-2) var(--sp-h10);border-radius:var(--radius-sm);
  color:var(--t1);text-decoration:none;font-size:var(--fs-base);white-space:nowrap;transition:all var(--dur-base)}
.sb-pop-item:hover{background:var(--bg2);color:var(--t1)}
/* 🔴 v390：高亮判据由 `.router-link-active` 换成 `.cur`（判定见 `isCur()` 段注释）——
   「历史期次 / 报单配置 / 商品目标」三条的 `to` 是**同一 path、不同 query**，
   vue-router 按 matched 路由记录判 active ⇒ 不加改动会**三条一起亮**（真机可见）。
   `.cur` 由我们自己算（path 与 tab 都比），因此它是弹窗里**唯一**的高亮来源。 */
.sb-pop-item.cur{background:var(--p-bg);color:var(--p-ink);font-weight:500}
/* 行尾「创建」（L1 双入口的右半区）。桌面用**文字**而非纯图标：横向空间够，
   「创建」不需要学习成本（§七：手机端横向紧才改用 `＋`，那随批次 5 一起做）。 */
.sb-pop-new{display:flex;align-items:center;gap:3px;flex-shrink:0;padding:var(--sp-h6) 9px;border-radius:var(--radius-sm);
  background:var(--p-bg);color:var(--p-ink);text-decoration:none;font-size:var(--fs-sm);
  white-space:nowrap;transition:all var(--dur-base)}
.sb-pop-new:hover{background:var(--p-solid);color:#fff}
/* v640（2026-10-22）：借鉴舟谱弹窗内「明细」次级入口 + 状态标签。
   两者都 `flex-shrink:0` 右对齐（行内 `.sb-pop-item` 是 `flex:1` 吃掉剩余宽度）；
   与 `.sb-pop-new`（L1 双入口右半区）同一套版式语言。 */
.sb-pop-drill{font-size:var(--fs-xs);line-height:var(--lh-none);padding:3px 7px;border-radius:var(--radius-xs);
  background:var(--p-bg);color:var(--p-ink);text-decoration:none;flex-shrink:0;white-space:nowrap;transition:all var(--dur-base)}
.sb-pop-drill:hover{background:var(--p-solid);color:#fff}
.sb-pop-badge{font-size:var(--fs-xs);line-height:var(--lh-none);padding:var(--sp-h2) var(--sp-h6);border-radius:var(--radius-xs);white-space:nowrap;flex-shrink:0}
.sb-pop-badge.tone-warn{background:var(--war-bg);color:var(--war)}
.sb-pop-badge.tone-danger{background:var(--dan-bg);color:var(--dan)}
.sb-pop-badge.tone-info{background:var(--p-bg);color:var(--p-ink)}
/* v645 P2：最近打开（弹窗顶部一行 chip）+ 已打开小圆点。 */
.sb-pop-recent{display:flex;align-items:center;gap:var(--sp-h6);flex-wrap:wrap;
  padding:var(--sp-1) var(--sp-2) var(--sp-2);margin:var(--sp-h2) 0 var(--sp-h6);border-bottom:1px solid var(--bd);
  /* 🔴 v851：`width:100%` / `width:auto` 都会让 chip 行参与 `.sb-pop` 的 shrink-to-fit
     定宽 —— 真实构建产物实测：窄区（预报 / 目标与返利 / 核算 / 经营分析）列宽只有
     248~276px，6 个 chip 会把弹窗顶到 378px，右侧留 102~130px 空白。
     `width:0` 让它的 **intrinsic 宽度贡献为 0**（百分比 min-width 在固有尺寸计算里
     同样不计），`min-width:100%` 再把它撑回父内容宽度；`flex-wrap:wrap` 让窄区
     chip 自然换成两行。与 `contain:inline-size` A/B 等效，但这是纯 CSS 2.1 写法，
     不依赖新版浏览器。⚠️ 不要改回 `width:auto` / `width:100%`。 */
  width:0;min-width:100%}
.sb-pop-recent-lb{font-size:var(--fs-xs);color:var(--t3);letter-spacing:.5px;flex-shrink:0}
.sb-pop-recent-chip{font-size:var(--fs-sm);padding:3px var(--sp-2);border-radius:var(--radius-pill);background:var(--bg);
  color:var(--t2);text-decoration:none;white-space:nowrap;max-width:160px;overflow:hidden;
  text-overflow:ellipsis;transition:all var(--dur-base)}
.sb-pop-recent-chip:hover{background:var(--p-bg);color:var(--p-ink)}
/* 已打开小圆点，不占额外行高。两处渲染共用同一份样式：
   · v850 有「创建 / 明细」的行 ⇒ 排在按钮**之后**（整行最末，创建→点 4px）；
   · v851 没有常驻按钮的行 ⇒ 挂在条目链接内**紧跟名字**（item 的 gap 9px）。
   🔴 旧版挂在 `.sb-pop-item` 内 + `margin-left:auto` ⇒ 被顶到链接右端，恰好落在
      「创建」按钮**前面**；现在靠 DOM 顺序定位，**任何形态都不要再加 auto 推**。 */
.sb-pop-dot{width:5px;height:5px;border-radius:var(--radius-circle);background:var(--p);flex-shrink:0}

.md-group-hd{font-size:var(--fs-xs);font-weight:500;color:var(--t3);padding:var(--sp-4) var(--sp-5) var(--sp-1);letter-spacing:.8px}

/* v396（2026-10-08）：内容区从「自己滚」改为「**标签栏 + 滚动区**」两层。
   🔴 为什么必须分两层：标签栏要**钉住不滚**（长页面滚动时它得一直在），
      所以它不能待在滚动容器里面。padding 从 `.content` 移到 `.view-wrap`，
      标签栏才能通栏到边（与顶栏同宽），而页面内容呼吸感一字未变。
   ⚠️ `.content` 用 `overflow:visible`（不是 hidden）：标签栏右侧的「更多」下拉是
      绝对定位，`overflow:hidden` 会把它裁掉。溢出的兜底由 `.body{overflow:hidden}`
      负责 —— 它已是既有规则。 */
.content{flex:1;min-width:0;display:flex;flex-direction:column;overflow:visible;background:var(--bg)}
.view-wrap{flex:1;min-height:0;overflow-y:auto;padding:var(--sp-5)}

.page-enter-active,.page-leave-active{transition:opacity var(--dur-base),transform var(--dur-base)}
.page-enter-from{opacity:0;transform:translateY(6px)}
.page-leave-to{opacity:0}

.mnav{display:none}
/* v136 全局模态层基准：遮罩 1125 / 内容 1130。
   必须高于页面内浮层上限（.tb-pop 触发按钮 1101 / .tb-pop-panel 面板 1116 —— v678 起；
   此前 .tb-pop 是 1120、.wx-pop 是 1121），否则在预报页这类带工具栏
   下拉的页面里，触发按钮会浮在模态之上、可点穿（实测 3/3 按钮遮挡）。
   仍低于系统级：空闲超时 9998 / toast 9999 / ErrorBoundary 99999。 */
.md-overlay{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:var(--z-page-modal-overlay)}
/* 🔴 v393（2026-10-07）：抽屉**必须自己滚** —— 这是挂入口时实测暴露的既有缺陷。
   原样式只有 `bottom:0`、**没有 `max-height` 也没有 `overflow`** ⇒ 内容高于视口时
   （桌面侧栏清干净后抽屉涨到 20 条 ≈ 1258px）整个盒子被向上顶，`top` 变成负值；
   而 `position:fixed` 元素**不随页面滚动** ⇒ **顶部那一段永久够不到**。
   实测 390×844：切掉 414px，而「进销存」组（本次新挂的入口 + 两处「＋」）就在最顶部
   ⇒ 等于「挂上了、手机上点不到」。
   加 `max-height` + `overflow-y:auto` 后，同样的内容改成**在抽屉内滚动**，顶部可达。
   ⚠️ 为什么是 `100vh - 96px` 而不是 `100vh`：留出上方一段，让用户仍能看出这是个
      **底部弹层**、并且点得到 `.md-overlay` 关掉它。`dvh` 那行是移动端浏览器
      地址栏收放导致 `vh` 偏大的兜底（不支持 `dvh` 的旧内核自动忽略第二行）。 */
.md-sheet{position:fixed;left:0;right:0;bottom:0;max-height:calc(100vh - 96px);max-height:calc(100dvh - 96px);overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;background:var(--glass-bg-strong);backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur);border-radius:var(--radius-lg) var(--radius-lg) 0 0;padding:var(--sp-2) 0 calc(var(--sp-3) + env(safe-area-inset-bottom));z-index:var(--z-page-modal)}
.md-grab{width:36px;height:4px;border-radius:var(--radius-hair);background:var(--bd);margin:var(--sp-h6) auto var(--sp-h10)}
/* v393：抽屉一行 = 左「条目」+（可选）右「＋」。`.md-row` 让左边吃掉剩余宽度、
   右边固定不缩 —— 与桌面 `.sb-pop-row` 同一套版式（名字长短不一时「＋」仍然右对齐）。 */
.md-row{display:flex;align-items:center}
.md-row>.md-item{flex:1;min-width:0;width:auto}
.md-item{display:flex;align-items:center;gap:var(--sp-3);width:100%;padding:var(--sp-4) var(--sp-5);border:none;background:none;font-size:var(--fs-lg);color:var(--t1);text-align:left}
.md-item:active{background:var(--bg4)}
/* 手机端「＋」（L1 双入口的右半区）：横向紧 ⇒ 纯图标（桌面 `.sb-pop-new` 用「＋ 创建」文字）。
   ⚠️ 命中区靠 36×36 撑住，别缩成 16px 图标本身；`margin-right` 与条目右侧留白对齐。 */
.md-item-new{display:flex;align-items:center;justify-content:center;flex-shrink:0;width:36px;height:36px;margin-right:var(--sp-4);border-radius:var(--radius-sm);background:var(--p-bg);color:var(--p-ink);text-decoration:none}
.md-item-new:active{background:var(--p-solid);color:#fff}
.fade-enter-active,.fade-leave-active{transition:opacity var(--dur-slow)}
.fade-enter-from,.fade-leave-to{opacity:0}
.sheet-enter-active,.sheet-leave-active{transition:transform var(--dur-slow) ease}
.sheet-enter-from,.sheet-leave-to{transform:translateY(100%)}

.tb-user-caret{margin-left:5px;opacity:.7;transition:transform var(--dur-base)}
.tb-menu-mask{position:fixed;inset:0;z-index:40}
.tb-menu{position:absolute;top:44px;right:18px;background:var(--bg);border:1px solid var(--glass-border);border-radius:var(--radius-md);box-shadow:0 10px 34px rgba(0,0,0,.14);padding:var(--sp-h6);min-width:150px;z-index:50}
.tb-menu-item{display:block;width:100%;text-align:left;padding:9px var(--sp-3);border:none;background:none;border-radius:var(--radius-sm);color:var(--t1);font-size:var(--fs-base);cursor:pointer;transition:background var(--dur-base)}
.tb-menu-item:hover{background:var(--bg2)}
.tb-menu-item.danger{color:var(--dan)}

/* v136：全局模态层基准 1130（同 .md-sheet）。原 1000 低于预报页 .tb-pop（1120，v678 起 1101），
   于是「修改资料」打开时工具栏的导出/复制报单/品牌三个按钮浮在遮罩之上、可点穿。
   本元素非 Teleport（在 .shell 内），而 .shell 无 stacking context，改值即生效。 */
.pf-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:var(--z-page-modal);backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px)}
.pf-modal{width:380px;max-width:92vw;background:var(--bg);border-radius:var(--radius-lg);box-shadow:0 20px 60px rgba(0,0,0,.25);overflow:hidden}
.pf-hd{padding:var(--sp-4) var(--sp-5);font-size:var(--fs-lg);font-weight:600;color:var(--t1);border-bottom:1px solid var(--border-subtle)}
.pf-bd{padding:var(--sp-5) var(--sp-5);display:flex;flex-direction:column;gap:var(--sp-4)}
.pf-field{display:flex;flex-direction:column;gap:var(--sp-h6);font-size:var(--fs-base);color:var(--t2)}
.pf-field input{height:40px;padding:0 var(--sp-3);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t1);font-size:var(--fs-md);outline:none}
.pf-field input:focus{border-color:var(--p)}
.pf-field small{color:var(--t3);font-size:var(--fs-xs)}
.pf-msg{font-size:var(--fs-sm)}
.pf-msg.ok{color:var(--suc)}
.pf-msg.err{color:var(--dan)}
.pf-ft{padding:var(--sp-4) var(--sp-5);display:flex;justify-content:flex-end;gap:var(--sp-h10);border-top:1px solid var(--border-subtle)}
.pf-btn{height:36px;padding:0 var(--sp-5);border-radius:var(--radius-sm);border:1px solid var(--border-subtle);background:var(--bg2);color:var(--t1);font-size:var(--fs-base);cursor:pointer;transition:all var(--dur-base)}
.pf-btn:hover{background:var(--bg3)}
.pf-btn.primary{background:var(--p-solid);border-color:var(--p-solid);color:#fff}
.pf-btn.primary:hover{opacity:.92}
.pf-btn:disabled{opacity:.6;cursor:default}

@media(max-width:768px){
  .sidebar{display:none}
  .sb-resizer{display:none}
  .tb-sub{display:none}
  /* v708：375px 实测顶栏元素总宽 ≈ 450px（含内边距与间距）⇒ 必然溢出，把用户名压成竖排。
     这里收紧间距与内边距，并给用户名设上限（名字再长也只省略，不再逐字换行）。
     天气组件的隐藏放在它自己文件里 —— 在**这里**写 `.wx{display:none}` 从未生效过：
     它被编译成 `.wx[data-v-<Shell>]`，而天气元素的 scope 属性是它自己的，
     加上 `@media` 本身不提高优先级，两头都不占优。放在组件自己文件里才是唯一可靠位置。 */
  .topbar{gap:var(--sp-2);padding:0 var(--sp-3)}
  .tb-ai{gap:var(--sp-2)}
  .tb-right{gap:var(--sp-h6)}
  .tb-user{max-width:96px;padding:0 var(--sp-h10)}
  .mnav{display:flex;position:fixed;bottom:0;left:0;right:0;height:calc(56px + env(safe-area-inset-bottom));background:var(--glass-bg-strong);backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur);border-top:1px solid var(--glass-border);z-index:800;padding-bottom:env(safe-area-inset-bottom)}
  /* 🔴 v735：手机底栏与桌面侧栏是**同一层级的导航**，同一个病。
     原来写 `--t3`，而 `--t3` 与 `--t2` 是**同值**（v717 两级灰合并的结果）⇒ 改 `--t2` 等于没改。
     这里 12px 字比桌面 13px 还小、笔画更密，要压到 `--t1` 才看得清。 */
  /* 🔴 v735：必须显式 `text-decoration:none` —— `.mnav-item` 是 `<router-link>`(#201)
     ⇒ 渲染成 `<a>`，而本仓没有全局 `a{text-decoration:none}` 重置。
     原来文字是 `--t3` 的灰，下划线跟着淡到几乎看不见；本轮把字压到 `--t1` 后
     下划线同步变黑，**深色下尤其刺眼**（白底线）。这是本轮的改动"放大"出来的既有缺陷，
     不补就等于用一次修对比度换来一次视觉退步。 */
  .mnav-item{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border:none;background:none;color:var(--t1);text-decoration:none;font-size:var(--fs-xs)}
  .mnav-item.router-link-active{color:var(--p-ink)}
  /* v311b：底部栏名字改回与侧栏**同源**（「工作台」→「经营工作台」等）后变长，
     窄屏（320px / 4 格 ≈ 80px）下不许换行把图标顶歪；也防「预报订货管理」挤出格。 */
  .mnav-item span{white-space:nowrap}
  /* v396：padding 从 `.content` 移到了 `.view-wrap`（标签栏不随页面滚）；
     v417f：标签栏已并入顶栏，这里不再为它预留通栏空间。
     手机端标签栏整条隐藏（Q6 A），所以这里只补底部安全区，视觉与原来一致。 */
  .view-wrap{padding:var(--sp-4) var(--sp-3) calc(72px + env(safe-area-inset-bottom))}
}
/* v708：320px 级机型（iPhone SE 一代等）空间再紧一档 —— 让出品牌文字只留 logo（logo 本身可识别），
   用户名上限再收。375px 用不着这一档，所以单开断点而不是塞进 768。 */
@media(max-width:360px){
  .tb-brand b{display:none}
  .tb-user{max-width:80px}
}
</style>
