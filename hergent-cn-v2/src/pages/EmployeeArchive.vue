<template>
  <div class="page">
    <div class="page-hd split">
      <div>
        <h1>员工档案</h1>
        <span class="page-sub">维护员工底薪与登录账号权限（网页端 / 小程序通用）· 支持手动录入与 Excel 批量导入</span>
      </div>
      <div class="sync-wrap">
        <span class="sync-state" :class="connState">{{ connLabel }}</span>
        <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="syncBusy" @click="onSync">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
          {{ syncBusy ? '同步中…' : '同步' }}
        </button>
      </div>
    </div>

    <div class="card df-panel">
      <div class="panel-hd df-ph">
        <b>在职员工</b>
        <div class="df-ph-right">
          <!-- v713：已停用员工默认不展示（标题写「在职员工」，把离职的混在里面本来就不对）。
               计数在文案里，是为了让人在收起状态下也知道藏了几个人。 -->
          <InactiveToggle
            v-model="showInactiveEmp"
            :count="inactiveEmpCount"
            unit="人"
            align="inline"
          />
          <span class="tag info">工资按档案底薪算</span>
          <button v-if="canDo('hr', 'create')" class="btn btn-primary btn-sm" @click="openCreate">＋ 添加员工</button>
        </div>
      </div>

      <Skeleton v-if="loading" />
      <div v-else-if="employees.length" class="table-wrap freeze-list">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th">序号</th><th>员工</th><th>岗位</th><th class="num">底薪/月</th>
            <th>登录账号</th><th>可报门店</th><th></th>
          </tr></thead>
          <tbody>
            <tr v-for="(e, i) in employees" :key="e.id" :class="{ stopped: e.is_active === 0 }">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td>
                {{ e.name }}
                <span v-if="e.employee_no" class="df-no">{{ e.employee_no }}</span>
                <span v-if="e.is_active === 0" class="df-no stopped-tag">已停用</span>
              </td>
              <td>{{ e.position || '—' }}</td>
              <td class="num">¥{{ fmt(salaryOf(e)) }}</td>
              <td>
                <StatusBadge v-if="e.has_account" :tone="e.account_active ? 'ok' : 'off'" :label="'已开通 ' + e.account_username"
                             :title="acctTitle(e)" />
                <StatusBadge v-else tone="neutral" label="未开通" />
                <span v-if="e.account_role" class="df-role" :class="['r-' + e.account_role, { stopped: e.is_active === 0 }]">{{ roleDisplay(e.account_role) }}</span>
                <span
                  v-for="r in extraRolesOf(e)"
                  :key="'x-' + r"
                  class="df-role df-role-extra"
                  :title="'兼任角色：' + roleDisplay(r)"
                >+{{ roleDisplay(r) }}</span>
              </td>
              <!-- v381（2026-10-06）：个人仓列**已移除** —— 「设个人仓」的唯一入口搬到
                   「预报订单管理 → 报单配置」（老板拍板 Q2=B：弹窗与列表列都撤）。
                   理由与 2026-09-19「门店」那次收敛同源：它本就是报单域的属性，
                   且它的**唯一读取方**是 `report_mapping_create/update` 的本人仓分支。
                   在这里留一列只读展示，只会让用户以为"要在这儿改"。 -->
              <!-- 2026-09-19 收敛：门店配置入口已移出员工档案，本列只读展示数量。
                   数据 = 报单配置派生 ∪ 历史授权（见后端 employee_stores_get）。 -->
              <td class="num" title="在「预报订单管理 → 报单配置」里为该员工配门店，配了即授权其小程序可报">  {{ (e.store_ids || []).length }} 家</td>
              <td class="df-ops">
                <!-- v335 按钮级门禁：员工主档走 /api/employees/* ⇒ 模块 **hr**
                     编辑=PUT /api/employees/{eid} ⇒ update
                     停用·启用=**POST** /api/employees/{eid}/toggle ⇒ hr/**create**（动作由 HTTP 方法推导） -->
                <button v-if="canDo('hr', 'update')" class="btn btn-ghost btn-sm" @click="openEdit(e)">编辑</button>
                <button v-if="e.is_active !== 0 && canDo('hr', 'create')" class="btn btn-ghost btn-sm danger" @click="askDisable(e)">停用</button>
                <button v-else-if="canDo('hr', 'create')" class="btn btn-ghost btn-sm" @click="employeeToggle(e.id, 1)">启用</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- v713：空态必须分两种 —— 全员停用时说「还没有员工档案」是**谎报**（人在，只是被收起）。 -->
      <div v-else-if="!employeesAll.length" class="state-empty">还没有员工档案，先添加或从 Excel 导入</div>
      <div v-else class="state-empty">
        当前没有在职员工（{{ inactiveEmpCount }} 人已停用，已收起）——<button type="button" class="lnk-btn" @click="showInactiveEmp = true">显示已停用</button>
      </div>
    </div>

    <!-- 开账号已整合进「编辑员工」弹窗（见下方 edit-modal 的"登录账号"区） -->

    <!-- 2026-09-19：「分配门店」弹窗已移除 —— 门店配置收敛到「预报订单管理 → 报单配置」。
         在那里按「员工 × 门店」建一条报单映射，即等于授权该员工小程序可报该门店
         （后端 employee_stores_get 从报单配置派生可见范围）。
         员工档案只保留只读的「可报门店」数量列，避免两个入口配同一件事、且互不感知。 -->

    <!-- ══ v686：业务员部门 ══════════════════════════════════════════════════════
         进销存建单页选中「业务员」后会自动带出他的所属部门（老板口径 2026-10-25）。
         🔴 为什么这张卡在**员工档案**而不是进销存里：它配的是**账号**的属性
            （主库 `users.department_id`），不是某张单据的属性；而本页本来就是
            「员工 + 登录账号」的唯一落点（见 `Settings.vue` 权限页那句
            「成员/账号归位『员工档案』」）。
         🔴 为什么必须有它：`users.department_id` 此前**没有任何写入口**，
            生产 27 个账号全是 0 ⇒ 带出功能会 100% 落到「这人没设部门」的提示分支，
            等于永远不生效。没有写端的读字段就是死字段。
         🔴 门禁 `canDo('data','update')`：`PUT /api/users/*` 的模块就是 `data`，
            与「外部客户账号」那张卡同一套判据（没权限就别摆一个点了会 403 的控件）。 -->
    <!-- v706：补上 `df-panel` —— 此前本卡是**裸 .card**（全页唯一一处），
         而其余三张卡都是 `card df-panel` ⇒ 只有它拿不到 `.df-panel` 的 14px 下间距，
         与下方卡片贴死在一起，是全页「间距忽紧忽松」的直接来源。 -->
    <div v-if="canDo('data', 'update')" class="card df-panel">
      <div class="panel-hd">
        <b>业务员部门</b>
        <span class="page-sub">开单时选中业务员，会自动带出这里配的部门</span>
      </div>
      <p class="df-tip">
        配的是<b>登录账号</b>的所属部门。没配的人照样能开单、能保存，只是不会自动带出部门，
        需要手动选一次 —— 这不是错误，只是少一步省事。
      </p>
      <!-- v725：加载态不再借用空态样式（虚框居中读作「空的」）。 -->
      <div v-if="hdLoading" class="sk-block">
        <span class="skel-line sk-h12" style="width:70%"></span>
        <span class="skel-line sk-h12" style="width:56%"></span>
        <span class="skel-line sk-h12" style="width:66%"></span>
      </div>
      <div v-else-if="!hdUsers.length" class="state-empty">没有可配置的账号</div>
      <div v-else class="table-wrap freeze-list">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th">序号</th><th>业务员</th><th>登录账号</th><th>所属部门</th>
          </tr></thead>
          <tbody>
            <tr v-for="(u, i) in hdUsers" :key="u.id" :class="{ stopped: !u.is_active }">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td>{{ u.display_name || u.username }}</td>
              <td>{{ u.username }}</td>
              <td>
                <!-- 🔴 `:value` + `@change`，不用 `v-model`：保存失败时要把下拉**退回旧值**，
                     而 `v-model` 在 change 派发前就已经改掉了绑定值 ⇒ 拿不到"改前是哪个"。
                     与进销存建单页的 `<select>` 是同一条纪律。 -->
                <select class="input hd-sel" :value="String(u.department_id || 0)"
                        :disabled="hdSaving === u.id" @change="saveHandlerDept(u, $event)">
                  <option value="0">不指定</option>
                  <option v-for="d in hdDepts" :key="d.id" :value="String(d.id)">{{ d.name }}</option>
                </select>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- v308 外部客户账号（分销商）· v317（2026-09-29）版式与「在职员工」对齐：
         页头「＋ 新建外部客户」+ **常驻列表**。
         🔴 为什么撤销「默认收起」：收起时整块只剩一行标题，老板看到的现象是
         「已经开好的账号**没有展示**」—— 一个默认折叠等于把唯一入口藏起来。
         空间代价很小（空态只占一行），但少了整整一类用户「找不到自己刚建的号」的故障。 -->
    <div class="card df-panel">
      <div class="panel-hd df-ph">
        <b>外部客户账号</b>
        <div class="df-ph-right">
          <span class="tag info">不是员工 · 默认只开小程序</span>
          <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="extBusy" @click="openExtCreate">＋ 新建外部客户</button>
        </div>
      </div>
      <p class="df-tip">
        给<b>外部客户（分销商）</b>开一个只用来报单的登录账号：不建人事档案、不算工资。
        开完号还要去 <b>预报订单管理 → 报单配置</b> 把<b>他的门店</b>配给他，小程序里才有东西可选。
      </p>

      <div v-if="extLoading" class="sk-block">
        <span class="skel-line sk-h12" style="width:62%"></span>
        <span class="skel-line sk-h12" style="width:80%"></span>
        <span class="skel-line sk-h12" style="width:48%"></span>
      </div>
      <div v-else-if="extAccounts.length" class="table-wrap freeze-list">
        <table class="tbl">
          <thead><tr>
            <th class="seq-th">序号</th><th>客户</th><th>登录账号</th><th>可登录端</th>
            <th class="num" title="在「预报订单管理 → 报单配置」里为该客户配的门店数；配了小程序才报得了单">可报门店</th>
            <th>状态</th><th></th>
          </tr></thead>
          <tbody>
            <tr v-for="(u, i) in extAccounts" :key="u.id" :class="{ stopped: !u.is_active }">
              <td class="seq-cell"><span class="seq-num">{{ i + 1 }}</span></td>
              <td>{{ extNameOf(u) }}</td>
              <td>{{ u.username }}</td>
              <td>{{ loginScopeLabel(u.login_scope) }}</td>
              <td class="num">
                <!-- v317：`null` = **读数不可用**（租户库查询失败）必须与 `0`（真·没配）分开展示 ——
                     把「不知道」渲染成「未配 · 去配置」就是用未知冒充结论（静默撒谎）。 -->
                <span v-if="u.report_mapping_count > 0">{{ u.report_mapping_count }} 家</span>
                <span v-else-if="u.report_mapping_count === null || u.report_mapping_count === undefined"
                      class="df-no" title="读取报单配置失败，请刷新重试">—</span>
                <button v-else class="df-mini-lnk" @click="goReportMapping">未配 · 去配置</button>
              </td>
              <td><span :class="u.is_active ? 'on' : 'off'">{{ u.is_active ? '启用中' : '已禁用' }}</span></td>
              <td class="df-ops">
                <!-- v335 按钮级门禁：外部客户账号走 /api/users/* ⇒ 后端模块 **data**（不是本页的 hr）
                     编辑=PUT display-name · login-scope ⇒ update；禁用·启用=PUT /api/users/{uid}/status ⇒ update -->
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" :disabled="extBusy" @click="openExtEdit(u)">编辑</button>
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" :class="{ danger: u.is_active }" :disabled="extBusy" @click="toggleExtAccount(u)">{{ u.is_active ? '禁用' : '启用' }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- v767：那颗「＋ 新建外部客户」带 v-if="canDo('data','create')"（见 df-ph-right），
           只读角色看不到 ⇒ 空态不能再说「点右上角」。 -->
      <div v-else class="state-empty">
        <template v-if="canDo('data', 'create')">还没有外部客户账号 —— 点右上角「＋ 新建外部客户」开通</template>
        <template v-else>{{ noNewPermHint('＋ 新建外部客户') }}</template>
      </div>
    </div>

    <!-- Excel 批量导入 -->
    <div class="card df-panel">
      <div class="panel-hd"><b>Excel 批量导入员工</b><span class="tag info">按模板整理后上传</span></div>
      <p class="df-tip">下载模板，按 <code>姓名* | 工号 | 岗位 | 底薪/月 | 社保基数 | 银行账号</code> 填写，用 Excel 打开后<b>另存为 .xlsx</b> 再上传。</p>
      <div class="df-import-row">
        <button class="btn btn-ghost" @click="downloadEmpTemplate">下载模板</button>
        <!-- v335 按钮级门禁：整条导入链的写动作是 POST /api/import/execute ⇒ data/create；
             「下一步」是只读预览（后端 `_READ_ONLY_POST`）⇒ 不门禁，但选文件一并收起，
             免得一路填到最后才发现「确认导入」不见了。 -->
        <label v-if="canDo('data', 'create')" class="btn btn-ghost df-file-btn">
          选择文件
          <input type="file" accept=".xlsx,.xls" style="display:none" @change="onInvFile">
        </label>
        <span v-if="invFileName" class="df-fname">{{ invFileName }}</span>
        <button v-if="impStep === 'pick'" class="btn btn-primary" :disabled="!invFile || importing" @click="previewEmployees">
          {{ importing ? '识别中…' : '下一步' }}
        </button>
      </div>
      <div v-if="impStep === 'map'" class="df-map">
        <ImportMapping v-model="impMapping" :suggestions="impSuggestions" :field-options="impFieldOptions"
                       :memory="impMemory" v-model:incremental="impInc" />
        <div class="df-import-row">
          <button class="btn btn-ghost" :disabled="importing" @click="impStep = 'pick'">返回</button>
          <button v-if="canDo('data', 'create')" class="btn btn-primary" :disabled="importing" @click="doImportEmployees">
            {{ importing ? '导入中…' : '确认导入' }}
          </button>
        </div>
      </div>
      <ImportReceipt :result="invResult" @undone="loadEmployees()" />
      <p v-if="connState === 'unlinked'" class="df-tip df-warn">未连接 ERP：连接畅捷通/金蝶后，可点上方「同步」拉取外部档案。</p>
    </div>

    <!-- 编辑员工弹窗（v691：骨架走公共 Modal；Esc/焦点陷阱/滚动锁/层级由组件统一） -->
    <Modal guard-close :show="editOpen" :width="680" :full-page="isFullPage"
           :title="isCreate ? '新建员工' : ('编辑员工 · ' + (editTarget?.name || ''))"
           @close="goBackToList">
          <div class="df-body df-edit-body">

            <!-- 基本信息：这个人「是谁」 —— 只收身份标识类字段。
                 v706：身份证号**从原「薪酬与账户」移到本区** —— 它是身份标识，与姓名/工号同源，
                   放在薪资区会让人误以为「身份证参与算薪」。
                   它同时是全表最长的值（18 位）⇒ 独占整行（.df-field-wide），
                   顺带消掉两列栅格在奇数个字段时必然出现的半格留白。 -->
            <section class="df-sec">
              <div class="df-sec-title">基本信息</div>
              <div class="df-edit-grid">
                <label class="df-field"><span>姓名 <i class="req">*</i></span><input v-model="editForm.name" class="input"></label>
                <label class="df-field"><span>工号</span><input v-model="editForm.employee_no" class="input"></label>
                <label class="df-field df-field-wide"><span>身份证号</span><input v-model="editForm.id_card" class="input"></label>
              </div>
            </section>

            <!-- 岗位与任职：他在组织里的位置 × 什么时候来的（HR 读档案时最常成对读的两个值）。
                 ⚠️ 部门**不在这个表单里**：`users.department_id` 是**登录账号**的属性，
                   唯一写入口在本页上方「业务员部门」卡（v686），`editForm` 没有该字段 ——
                   不为凑满「岗位与部门」这个标题而凭空造一个输入框（那才是真冗余）。 -->
            <section class="df-sec">
              <div class="df-sec-title">岗位与任职</div>
              <div class="df-edit-grid">
                <label class="df-field"><span>岗位</span><input v-model="editForm.position" class="input"></label>
                <label class="df-field"><span>入职日期</span><input v-model="editForm.hire_date" class="input" placeholder="2026-03-01"></label>
              </div>
            </section>

            <!-- v381（2026-10-06）：原「报单身份 › 个人仓」分区**已移除**。
                 它搬到了「预报订单管理 → 报单配置」：新建/编辑一条「本人仓」映射时，
                 对象那一格现在是**仓库下拉**，选了即存（后端回写 `hr_employees.warehouse_id`）。
                 ⇒ 会计 / 主管终于能设个人仓了（旧入口归 `hr` 模块，他们进不来、403 被静默吞）。
                 后端 `PUT /api/employees/{eid}` 的 `warehouse_id` 白名单**仍然保留**
                 （兼容脚本与回滚），只是界面不再从这里发。 -->

            <!-- v706（2026-11-01）：原「薪资与社保」扩成「合同与薪资」。
                 为什么合并：合同（我们签了多久）与薪资（一个月多少钱）在 HR 读档案时是
                 **同一次决策**的两个面 —— 「他 3 月到期、现在 6000」要在一屏里看完才谈得上续签。
                 布局纪律：合同 5 项 + 薪资 4 项（社保城市 span2）= **10 格 = 5 个整行**，
                 半格留白为 0（旧版 7 个字段必然剩半格，那正是"显得杂乱"的一部分）。 -->
            <section class="df-sec">
              <div class="df-sec-title">合同与薪资</div>
              <div class="df-edit-grid">
                <label class="df-field"><span>合同编号</span><input v-model="editForm.contract_no" class="input" placeholder="如 HT-2026-018"></label>
                <label class="df-field"><span>合同类型</span>
                  <select v-model="editForm.contract_type" class="input">
                    <option v-for="o in CONTRACT_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </label>
                <label class="df-field"><span>签订日期</span><input v-model="editForm.contract_sign_date" class="input" placeholder="2026-03-01"></label>
                <label class="df-field"><span>合同起始</span><input v-model="editForm.contract_start" class="input" placeholder="2026-03-01"></label>
                <label class="df-field">
                  <span>合同到期
                    <!-- 到期状态就地提示：不加这一行，`合同到期` 只是一个静态日期，
                         想看"谁该续签"仍要人工比对今天 ⇒ 字段等于白存。 -->
                    <i v-if="contractEndState" class="cf-end-tip" :class="'is-' + contractEndState">{{ contractEndTip }}</i>
                  </span>
                  <input v-model="editForm.contract_end" class="input" placeholder="2027-02-28">
                </label>
                <label class="df-field"><span>底薪/月</span><input v-model.number="editForm.base_salary" class="input" type="number"></label>
                <label class="df-field"><span>社保基数</span><input v-model.number="editForm.social_insurance_base" class="input" type="number"></label>
                <label class="df-field"><span>公积金基数</span><input v-model.number="editForm.housing_fund_base" class="input" type="number"></label>
                <!-- 城市是长值（「湖北省襄阳市」），独占整行 ⇒ 顺带把本区凑成 10 个整格 -->
                <label class="df-field df-field-wide"><span>社保缴纳城市</span><input v-model="editForm.social_insurance_city" class="input"></label>
              </div>
            </section>

            <!-- v706（2026-11-01）：绩效与附件。
                 ⚠️ 「考核周期 / 等级 / 得分」记的是**最近一次**考核，不是考核台账
                    （历史考核表在后端还不存在，为它造一个只能装一行的界面更糟）。
                 附件走 `/api/employees/{eid}/attachments`（hr 模块 + 归属校验），
                 不是通用 `/api/attachments` —— 那套不校验归属，合同与证件会被跨员工读取。 -->
            <section class="df-sec">
              <div class="df-sec-title">绩效与附件</div>
              <div class="df-edit-grid">
                <label class="df-field"><span>考核周期</span><input v-model="editForm.perf_period" class="input" placeholder="如 2026-Q3"></label>
                <label class="df-field"><span>绩效等级</span>
                  <select v-model="editForm.perf_level" class="input">
                    <option v-for="o in PERF_LEVEL_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </label>
                <label class="df-field df-field-wide"><span>绩效得分</span><input v-model.number="editForm.perf_score" class="input" type="number" step="0.1" placeholder="未评（留空即可）"></label>
              </div>

              <!-- 附件区：新建态没有 eid，先说明"保存后可传"，不画一个点了会失败的按钮 -->
              <div class="cf-attach">
                <div class="cf-attach-hd">
                  <b>档案附件</b>
                  <span class="cf-attach-sub">劳动合同、学历、体检报告等；单个 ≤ {{ empAttachMaxMb }}MB</span>
                </div>
                <div v-if="isCreate" class="cf-attach-empty">保存员工后即可上传附件。</div>
                <template v-else>
                  <div v-if="empAttachLoading" class="cf-attach-empty">加载中…</div>
                  <div v-else-if="!empAttachments.length" class="cf-attach-empty">还没有附件。</div>
                  <ul v-else class="cf-attach-list">
                    <li v-for="a in empAttachments" :key="a.id">
                      <button type="button" class="cf-attach-name" :title="'下载 ' + a.filename" @click="downloadEmpAttachment(a)">
                        <!-- ⚠️ 图标名必须来自 `Icon.vue` 的 ICONS 映射（手写表）：
                             写错名字不会报错，会**静默兜底成齿轮**。`file` 在表内。 -->
                        <Icon name="file" :size="14" />{{ a.filename }}
                      </button>
                      <span class="cf-attach-meta">{{ fmtAttachSize(a) }}</span>
                      <button type="button" class="cf-attach-del" :disabled="empAttachBusy" @click="deleteEmpAttachment(a)">删除</button>
                    </li>
                  </ul>
                  <div class="cf-attach-actions">
                    <input ref="empAttachInput" type="file" class="cf-attach-file" @change="uploadEmpAttachment">
                    <button type="button" class="btn btn-sm" :disabled="empAttachBusy" @click="pickEmpAttachFile">
                      {{ empAttachBusy ? '处理中…' : '上传附件' }}
                    </button>
                    <span v-if="empAttachHint" class="cf-attach-hint">{{ empAttachHint }}</span>
                  </div>
                </template>
              </div>
            </section>

            <!-- 工资发放账户（从原「薪酬与账户」拆出：发放通道 ≠ 薪资口径） -->
            <section class="df-sec">
              <div class="df-sec-title">工资发放账户</div>
              <div class="df-edit-grid">
                <label class="df-field"><span>开户银行</span><input v-model="editForm.bank_name" class="input"></label>
                <label class="df-field"><span>银行账号</span><input v-model="editForm.bank_account" class="input"></label>
              </div>
            </section>

            <!-- 登录账号（整合原"开账号"入口：员工的人事档案与登录账号在同一处管理） -->
            <section class="df-sec">
              <div class="df-sec-title">登录账号</div>
              <!-- v385（2026-10-06）：**新建态与未开通态共用同一块表单** ——
                   老板要求照舟谱的做法，把「新建员工 / 选角色 / 开账号」放进一屏、一次提交。
                   原实现在 `isCreate` 时只画一行「保存员工后，可在此为其开通登录账号」，
                   账号表单要等档案落库、弹窗切到编辑态才长出来 ⇒ 用户得走两遍。
                   ⚠️ 两个状态**必须共用同一份 v-model**（`accForm2`）：拆成两套绑定就会出现
                     "在一个状态里填的值，切到另一个状态就没了"——那正是老板反复踩的坑。 -->
              <div v-if="isCreate || !editTarget || !editTarget.has_account" class="df-acc-create">
                <!-- 🔴 没有开账号权限时**整块收起**（与 v382「宁可看不见」同轴）。
                     反例：把字段画出来、只把按钮藏起来 ⇒ 用户填完发现没处存，
                     而下方的「创建员工」按钮还会把这些输入**静默丢掉**。 -->
                <template v-if="canDo('data', 'create')">
                  <!-- 新建态：说明这块和档案一起提交；未开通态：说明开通后能登录哪个端。 -->
                  <p v-if="isCreate" class="df-tip">一起开号就把下面几项填上；暂时不开号就留空 —— 右下角一次提交。</p>
                  <!-- v307：原文案写死「可登录**网页端**与**预报小程序**」，与下面新加的
                       「可登录端」下拉可能相反（选了员工 ⇒ 默认仅小程序）⇒ 改成跟随所选值。
                       这类"同屏两句互相矛盾"的措辞，正是老板得出「权限没生效」结论的来源。 -->
                  <p v-else class="df-tip">该员工暂无登录账号。开通后可登录：<b>{{ loginScopeLabel(accForm2.login_scope) }}</b> —— 默认值按所选角色给出，可随时在下方调整；能进哪些页面由角色决定。</p>
                  <!-- v706：这 4 项改用与档案字段**同一套两列栅格**（.df-edit-grid）。
                       原先它们直接躺在 .df-acc-create 的 flex column 里 ⇒ 单列纵向堆叠，
                       与上方「基本信息 / 薪资与社保」的两列对齐节奏不是一套
                       ⇒ 同一个弹窗里出现两种字段排布，是「杂乱」的直接来源之一。
                       绑定与事件一律未动，只换了承载容器。 -->
                  <div class="df-edit-grid">
                    <label class="df-field"><span>手机号 / 账号</span><input v-model="accForm2.username" class="input" placeholder="如 13800000001"></label>
                    <label class="df-field"><span>初始密码</span><input v-model="accForm2.password" class="input" type="text" :placeholder="PWD_HINT"></label>
                    <label class="df-field"><span>角色 / 权限</span>
                      <!-- v385：角色一改，「可登录端」会自动重取该角色的默认端 ——
                           已有 `watch(() => accForm2.role)` 负责（见脚本区），此处**不再重复实现**。
                           合并到一屏后角色与端同屏可见，这条同步变得更显眼：
                           不同步就会出现"我选了导购、端还停在员工那个"（同屏两句互相矛盾）。 -->
                      <select v-model="accForm2.role" class="input acc-role" :title="optLabel(ROLE_OPTIONS, accForm2.role)">
                        <option v-for="o in ROLE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                      </select>
                    </label>
                    <label class="df-field"><span>可登录端</span>
                      <select v-model="accForm2.login_scope" class="input acc-role" :title="optLabel(LOGIN_SCOPE_OPTIONS, accForm2.login_scope)" @change="accScopeTouched = true">
                        <option v-for="o in LOGIN_SCOPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                      </select>
                    </label>
                  </div>
                  <!-- v312：把「这个默认值是从哪来的」写出来 —— 它来自「档案管理 › 组织相关 › 角色权限」里给该角色配的端。
                       不写的话，老板改完权限页来这里看不到变化（或看到旧值），会以为没生效。 -->
                  <p class="df-tip df-scope-src">
                    该角色在「档案管理 › 角色权限」里配的默认端：<b>{{ loginScopeLabel(roleEndScope(accForm2.role)) }}</b>
                    <template v-if="accScopeTouched && accForm2.login_scope !== roleEndScope(accForm2.role)">
                      ；本次已手工改为 <b>{{ loginScopeLabel(accForm2.login_scope) }}</b>。
                      <button type="button" class="df-mini-lnk" @click="accScopeTouched = false; accForm2.login_scope = roleEndScope(accForm2.role)">改回角色默认</button>
                    </template>
                  </p>
                  <!-- v385：新建态的提交入口**不在这里** —— 它与档案共用右下角那一个按钮
                       （文案随账号草稿变：填了=「创建并开通账号」，没填=「创建员工」）。
                       这一屏出现两个"开通"按钮，用户会不知道点哪个。 -->
                  <!-- v335 按钮级门禁：开通账号=POST /api/forecast-submissions/staff-accounts ⇒ data/create -->
                  <button v-if="!isCreate && canDo('data', 'create')" class="btn btn-primary btn-block" :disabled="accBusy || !accForm2.username || !pwdOk(accForm2.password)" @click="createAccountInEdit">开通账号</button>
                </template>
              </div>
              <div v-else class="df-acc-manage df-acc-card">
                <!-- v382（2026-10-06）：**保存单位从「行」改回「整个弹窗」**。
                     这里原先是三套独立保存（保存角色 / 保存可登录端 / 保存基本信息），
                     v290 还给卡片画了边框表达"保存边界到哪儿为止"。但那个设计反复出问题：
                     用户改完档案顺手改角色、只点了其中一个保存 ⇒ 另一处随关窗无声消失
                     （v290 只把它从"必消失"降级成"要确认"）。老板直接要求合并。
                     ⇒ 现在**只有一个保存入口**（弹窗右下角「保存」），一次提交全部改动。
                     卡片保留边框 —— 它现在的语义是**分组**（这块属于登录账号），不再是"保存边界"。 -->
                <div class="df-acc-card-hd">
                  <span class="df-acc-card-t">账号与权限</span>
                  <span v-if="accAnyDirty" class="df-dirty-tag">有未保存的改动</span>
                </div>
                <p class="df-acc-card-tip">下面改完<b>不用单独保存</b> —— 和人事档案一起，点右下角「保存」一次提交。</p>
                <p class="df-acc-sum">登录账号：<b>{{ editTarget.account_username }}</b> · {{ roleDisplay(editTarget.account_role) }}<template v-if="extraRolesOf(editTarget).length">（兼任 {{ extraRolesOf(editTarget).map(roleDisplay).join('、') }}）</template> · <span :class="editTarget.account_active ? 'on' : 'off'">{{ editTarget.account_active ? '启用中' : '已禁用' }}</span> · 可登录：{{ loginScopeLabel(editTarget.account_login_scope || roleEndScope(editTarget.account_role)) }}</p>
                <!-- v382：主角色那一行原来右侧有个「保存角色」按钮 —— 已删（合并到底部「保存」）。
                     补一个「角色」标签：删掉按钮后这一行只剩孤零零一个下拉，与下面「可登录端」
                     那行不对称、也看不出这格是干嘛的。
                     🔴 同时把整行挂到 `canDo('data','update')` 下（与原先按钮同轴）：
                     没有该权限的角色本来也点不动那个按钮，但下拉**当时是可见可改的** ⇒
                     改完却没处存 = "看得见存不了"。宁可看不见。 -->
                <div v-if="canDo('data', 'update')" class="df-acc-row">
                  <span class="df-acc-exp-label">角色</span>
                  <select v-model="accRoleEdit" class="input acc-role" :title="optLabel(ROLE_OPTIONS, accRoleEdit)">
                    <option v-for="o in ROLE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </div>
                <!-- v307 可登录端：默认按岗位给出（如「员工」默认仅小程序），**可手动改**。
                     ⚠️ 两项说明写在界面上，因为它俩正是最容易误解的地方：
                       ① 这只管「能不能登录这个端」，**能看哪些页面仍由角色决定**；
                       ② 改了**不影响已登录的人**，只在他下次登录时生效。 -->
                <!-- v382：这一行原有的「保存」按钮同样已删（合并到底部）。
                     与上面角色行一起挂 `canDo('data','update')`。 -->
                <div v-if="canDo('data', 'update')" class="df-acc-row">
                  <span class="df-acc-exp-label">可登录端</span>
                  <select v-model="accScopeEdit" class="input acc-role" :title="optLabel(LOGIN_SCOPE_OPTIONS, accScopeEdit)" aria-label="可登录端">
                    <option v-for="o in LOGIN_SCOPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </div>
                <!-- v312：**只提示、不自动改**。
                     老板在权限页改了某角色的端之后，这个账号的端不会跟着变（刻意的，见下）。
                     但必须让他**看见**这件事 —— 否则"权限改了但这个人还能用网页端"会被当成没生效；
                     反过来自动改，会把"人为单独给某人开过网页端"的账号静默收窄回小程序，
                     那是"用户被自己锁在门外"那一族的另一种形态。 -->
                <div v-if="accScopeMismatch" class="df-mismatch">
                  <span class="df-mismatch-tag">与角色配置不一致</span>
                  <span class="df-mismatch-txt">角色「{{ roleDisplay(accRoleEdit) }}」现在的默认端是 <b>{{ loginScopeLabel(accScopeDefault) }}</b>，而这个账号是 <b>{{ loginScopeLabel(accScopeEdit) }}</b>。</span>
                  <!-- v335 按钮级门禁：PUT /api/users/{uid}/login-scope ⇒ data/update -->
                  <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" :disabled="accBusy" @click="alignAccScope">按角色对齐</button>
                </div>
                <p class="df-tip">只决定这个账号能从哪里登录；能看哪些页面由上面的角色决定。保存后，该账号<b>下次登录</b>时生效。
                  该角色当前在「档案管理 › 角色权限」里配的默认端是 <b>{{ loginScopeLabel(accScopeDefault) }}</b>。</p>
                <!-- v266 角色可叠加：兼任角色**只增加权限**，不改上面的主角色。
                     主角色决定「这个人是干嘛的」（销售只看自己的单、能不能用小程序…）；
                     兼任让一个人同时干两份活（如 业务员 + 库管、会计 + 主管）。 -->
                <div v-if="canDo('data', 'update')" class="df-acc-row df-acc-extra">
                  <span class="df-acc-extra-tip">兼任角色（可多选，只加权限）</span>
                  <div class="df-extra-chips">
                    <button
                      v-for="o in extraRoleOptions"
                      :key="'x-' + o.value"
                      type="button"
                      class="chip"
                      :class="{ on: accRolesEdit.includes(o.value) }"
                      :aria-pressed="accRolesEdit.includes(o.value)"
                      @click="toggleExtraRole(o.value)"
                    >{{ roleDisplay(o.value) }}</button>
                  </div>
                </div>
                <!-- v290（2026-09-27）操作行 + 展开区**上下相邻**。
                     原实现的展开输入框长在这一行的**上方**（中间还隔着「兼任角色」一整块），
                     点完按钮，输入框出现在屏幕另一处 ⇒ 看着像"点了没反应"，用户会连点。
                     现在：按钮行不动，输入框紧贴在它下面长出来（几何距离 ≤ 1 行）。
                     另外「取消改账号 / 取消重置」两个按钮**不再叫"取消"** ——
                     同屏三个"取消"（含底部关窗那个）语义不同，是误点源。 -->
                <div class="df-acc-row df-acc-ops">
                  <!-- v335 按钮级门禁：这三个都是 /api/users/* ⇒ 模块 **data**
                       改登录名  → 保存链路是 PUT /api/users/{uid}/username ⇒ update
                       重置密码  → 保存链路是 POST /api/users/{uid}/password ⇒ **create**
                       禁用·启用账号 → PUT /api/users/{uid}/status ⇒ update -->
                  <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" :class="{ 'is-on': showRename }" :disabled="accBusy" :aria-expanded="showRename" @click="toggleRename">{{ showRename ? '收起' : '改登录名' }}</button>
                  <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :class="{ 'is-on': showReset }" :disabled="accBusy" :aria-expanded="showReset" @click="showReset = !showReset">{{ showReset ? '收起' : '重置密码' }}</button>
                  <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm danger df-acc-right" :disabled="accBusy" @click="toggleAccStatus">{{ editTarget.account_active ? '禁用账号' : '启用账号' }}</button>
                </div>
                <div v-if="showRename || showReset" class="df-acc-expand">
                  <!-- v288（2026-09-27）：改**登录账号名**。
                       原入口只在「个人设置」里（`PUT /api/auth/profile`）且**只能改自己** ——
                       老板在这里看不到入口，账号名建错只能删账号重建。 -->
                  <div v-if="showRename" class="df-acc-row">
                    <span class="df-acc-exp-label">新登录名</span>
                    <input v-model="accNameEdit" class="input" type="text" placeholder="2-32 个字符" @keyup.enter="renameAcc">
                    <!-- v335 按钮级门禁：PUT /api/users/{uid}/username ⇒ data/update -->
                    <button v-if="canDo('data', 'update')" class="btn btn-primary btn-sm" :disabled="accBusy || !nameDirty" @click="renameAcc">保存登录名</button>
                  </div>
                  <div v-if="showReset" class="df-acc-row">
                    <span class="df-acc-exp-label">新密码</span>
                    <input v-model="accPwdEdit" class="input" type="text" :placeholder="PWD_HINT">
                    <!-- v335 按钮级门禁：POST /api/users/{uid}/password ⇒ data/**create** -->
                    <button v-if="canDo('data', 'create')" class="btn btn-primary btn-sm" :disabled="accBusy || !pwdOk(accPwdEdit)" @click="resetAccPwd">保存密码</button>
                  </div>
                </div>
                <!-- Q29（2026-09-19）生成一次性重置码：员工在小程序「忘记密码」里自己设新密码，
                     管理员全程不知道员工最终密码 —— 比上面的「重置密码」（管理员直接指定明文）
                     责任边界更清楚。业务员/分销商/导购可能只被允许登录小程序、不分配网页端
                     权限，所以这条通道必须在小程序侧闭环。 -->
                <div class="df-acc-row">
                  <!-- v335 按钮级门禁：POST /api/users/{uid}/reset-code ⇒ data/**create** -->
                  <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="accBusy || !editTarget.account_active" @click="issueResetCode">生成重置码</button>
                  <span class="rc-tip">线下发给员工 · 30 分钟内有效 · 用一次即废</span>
                </div>
                <div v-if="resetCode" class="df-acc-row rc-box">
                  <b class="rc-code">{{ resetCode }}</b>
                  <button class="btn btn-ghost btn-sm" @click="copyResetCode">复制</button>
                  <span class="rc-exp">{{ resetCodeExp }} 前有效</span>
                </div>
              </div>
            </section>

          </div>

          <template #footer>
            <button class="btn btn-ghost" @click="goBackToList">取消</button>
            <!-- v382：**全弹窗唯一保存入口** —— 人事档案 + 登录账号（角色 / 兼任 / 可登录端）
                 一次提交完。原来这三处是三个按钮、三套端点，点漏一个就有一处改动静默消失。
                 v385（2026-10-06）：新建态这一个按钮**顺带把账号也开了** ——
                 文案随账号草稿变（`footerBtnLabel`），填了就承诺"创建并开通账号"。 -->
            <button class="btn btn-primary" :disabled="accBusy || !editForm.name.trim()" @click="saveAll">{{ footerBtnLabel }}</button>
          </template>
    </Modal>

    <!-- v317 新建 / 编辑外部客户账号（分销商）—— 与「新建员工」同一套版式与控件 -->
    <Modal guard-close :show="extOpen" :width="560"
           :title="extEditId ? '编辑外部客户 · ' + (extForm.name || '') : '新建外部客户'"
           @close="closeExt">
          <div class="df-body">

            <section class="df-sec">
              <div class="df-sec-title">客户与登录账号</div>
              <!-- v706：改用与员工弹窗**同一套**两列栅格（此前是单列堆叠）。
                   「客户名称」是最主要、也最长的值 ⇒ 独占整行（.df-field-wide）。 -->
              <div class="df-edit-grid">
                <label class="df-field df-field-wide"><span>客户名称 <i class="req">*</i></span>
                  <input v-model="extForm.name" class="input" placeholder="如 永辉超市（分销）">
                </label>
                <label class="df-field"><span>登录账号（手机号） <i v-if="!extEditId" class="req">*</i></span>
                  <input v-model="extForm.username" class="input" :disabled="!!extEditId" placeholder="如 13800000001">
                </label>
                <label v-if="!extEditId" class="df-field"><span>初始密码 <i class="req">*</i></span>
                  <input v-model="extForm.password" class="input" type="text" :placeholder="PWD_HINT">
                </label>
              </div>
            </section>

            <section class="df-sec">
              <div class="df-sec-title">可登录端</div>
              <div class="df-edit-grid">
                <!-- v706：本区只有 1 个字段 ⇒ 让它独占整行，否则右侧留半格空白。 -->
                <label class="df-field df-field-wide"><span>允许登录</span>
                  <select v-model="extForm.login_scope" class="input">
                    <option v-for="o in LOGIN_SCOPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </label>
              </div>
              <p class="df-tip">
                外部客户默认<b>仅小程序</b>。除非确有需要，不要给他开网页端 ——
                网页端能看到整店的经营数据。
              </p>
              <p class="df-tip">
                开通后<GoLink @click="goReportMapping">去「报单配置 → 报单对象」</GoLink>选「报单人 = 该客户」，把<b>他的门店</b>配给他，
                他在小程序里才能报单。
              </p>
            </section>

            <section v-if="extEditId" class="df-sec">
              <div class="df-sec-title">账号操作（不填则不改动）</div>
              <div class="df-acc-row">
                <span class="df-acc-exp-label">新登录名</span>
                <input v-model="extNameEdit" class="input" type="text" placeholder="2-32 个字符">
                <!-- v335 按钮级门禁：PUT /api/users/{uid}/username ⇒ data/update -->
                <button v-if="canDo('data', 'update')" class="btn btn-ghost btn-sm" :disabled="extBusy || !extNameEdit.trim()" @click="renameExtAcc">保存登录名</button>
              </div>
              <div class="df-acc-row">
                <span class="df-acc-exp-label">新密码</span>
                <input v-model="extPwdEdit" class="input" type="text" :placeholder="PWD_HINT">
                <!-- v335 按钮级门禁：POST /api/users/{uid}/password ⇒ data/**create** -->
                <button v-if="canDo('data', 'create')" class="btn btn-ghost btn-sm" :disabled="extBusy || !pwdOk(extPwdEdit)" @click="resetExtPwd">重置密码</button>
              </div>
            </section>

          </div>
          <template #footer>
            <button class="btn btn-ghost" @click="closeExt">取消</button>
            <button class="btn btn-primary" :disabled="extBusy || !extForm.name.trim() || (!extEditId && (!extForm.username.trim() || !pwdOk(extForm.password)))" @click="saveExt">
              {{ extBusy ? '保存中…' : (extEditId ? '保存' : '开通账号') }}
            </button>
          </template>
    </Modal>

    <!-- 停用确认弹窗 -->
    <Modal guard-close :show="disableOpen" :width="420" title="停用员工" @close="disableOpen = false">
      <div class="df-body">
        <p class="df-tip warn-text">确认停用「{{ disableTarget?.name }}」？<br>停用后该员工不再计入工资核算，其登录账号也会被禁用（可随时「启用」恢复）。</p>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="disableOpen = false">取消</button>
        <button class="btn btn-danger" @click="confirmDisable">确认停用</button>
      </template>
    </Modal>

    <!-- 离职交接：报单配置转交 -->
    <Modal guard-close :show="transferOpen" :width="560" title="交接报单配置" @close="transferOpen = false">
      <div class="df-body">
        <p class="df-tip warn-text">
          「{{ transferEmp?.name }}」名下还有 <b>{{ transferCount }}</b> 个报单配置（门店）。<br>
          这些配置<b>不能随离职作废</b> —— 否则对应门店将无人报单，业务会中断。请转交给接任者。
        </p>
        <label class="df-field">
          <span>转交给 <b class="req">*</b></span>
          <select v-model="transferToId" class="input">
            <option :value="null">— 请选择在职员工 —</option>
            <option v-for="ae in activeEmployees" :key="ae.id" :value="ae.id">
              {{ ae.name }}<template v-if="ae.employee_no">（{{ ae.employee_no }}）</template>
            </option>
          </select>
        </label>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="transferOpen = false">稍后处理</button>
        <button v-if="canDo('hr', 'create')" class="btn btn-primary" :disabled="transferring || !transferToId" @click="confirmTransfer">
          {{ transferring ? '转交中…' : '确认转交' }}
        </button>
      </template>
    </Modal>

    <!-- 未连接提醒弹窗 -->
    <Modal guard-close :show="remindOpen" :width="420" title="尚未连接 ERP" @close="remindOpen = false">
      <div class="df-body">
        <p class="df-tip">「同步」需要先把你的 ERP（畅捷通 / 金蝶）接入 Hergent。</p>
        <p class="df-tip">请前往 <b>AI 引擎 › 连接器</b> 完成授权连接后，再来点「同步」。</p>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="remindOpen = false">知道了</button>
        <button class="btn btn-primary" @click="goConnect">去 AI 引擎</button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import Skeleton from '../components/Skeleton.vue'
import Modal from '../components/Modal.vue'
import Icon from '../components/Icon.vue'
import GoLink from '../components/GoLink.vue'
import StatusBadge from '../components/StatusBadge.vue'
import ImportMapping from '../components/ImportMapping.vue'
import ImportReceipt from '../components/ImportReceipt.vue'
/* v713：「已停用员工默认收起」的全站统一件（7 个页面共用同一份实现与口径）。 */
import InactiveToggle from '../components/InactiveToggle.vue'
import { useInactiveFilter } from '../composables/useInactiveFilter'
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { api, apiBlob } from '../api/client'
import { toast, store, canDo, confirm } from '../store'
import { noNewPermHint } from '../utils/permHint.js'
/* v291：页内跳转入口同判据。v768：收敛到 useGoPage（唯一实现 + 页名反查）。 */
import { useGoPage } from '../utils/useGoPage'
import { employeeApi, importApi, staffAccountApi } from '../api/modules'
// 角色中文名 —— 前端唯一来源（constants/roles.js 顶部有完整说明与权威源出处）
// v300：另取 `ROLE_END`/`ROLE_END_LABEL`（「适用端」标注的唯一来源）与 `canUseMiniProgram`
//   （降级判据）—— 下拉 label 由它们**生成**，不再手写「小程序」字样。
import { roleName, isCanonicalRole, ROLE_END, ROLE_END_LABEL, canUseMiniProgram,
         LOGIN_SCOPE_OPTIONS, defaultLoginScope, loginScopeLabel,
         ROLE_HINTS } from '../constants/roles'

const goNav = useGoPage()
/* v766：外部客户开通账号后，紧接着的动作是去「报单对象」把门店配给他 —— 原来只有一句
   死文案（用户得自己从侧栏摸到「预报订单管理 › 报单配置」）。这里给可点入口。
   🔴 URL 语义与 `ProductTarget.vue` 的同名函数必须一致（`?tab=config`），
      两处各拼一份 hash 必然漂移；`tab=config` 是旧深链落点，不许改名。
   🔴 v768：原先这里还有第二个副本 `goReportConfig`（同一个目标、只多一道 canSee），
      而本函数**没有**判据 ⇒ 能进员工档案但进不了预报订单管理的角色，点它会被守卫
      弹回工作台（同一族假入口）。现合并为本函数，判据由 `useGoPage` 统一给。 */
const goReportMapping = () => goNav({ path: '/forecast', query: { tab: 'config' } }, { replace: true })
/* v767：禁用账号的徽标 tooltip 也要看权限 —— 「点「编辑」可重新启用」里的「编辑」按钮
   带 v-if="canDo('data','update')"，只读角色照着找是找不到的（tooltip 是唯一说法时最坑）。 */
function acctTitle(e) {
  const base = '账号：' + e.account_username
  if (e.account_active) return base + '（启用中）'
  return base + (canDo('data', 'update')
    ? '（已禁用，点「编辑」可重新启用）'
    : '（已禁用；当前账号没有修改权限，需要启用请联系管理员）')
}
const loading = ref(false)
const importing = ref(false)
/* v713：「全量」与「渲染视图」分开 —— 已停用员工**默认收起**，靠开关展开。
   接口本来就传 `include_inactive:1`（全量常驻），故切换是纯前端过滤、零请求、即时生效。
   🔴 `employeesAll` 必须留给全量：保存后回读校验与统计都该看全量，
      跟着视图筛选走会变成「刚保存成功却查不到这个人」的假失败。 */
const employeesAll = ref([])
const {
  showInactive: showInactiveEmp,
  inactiveCount: inactiveEmpCount,
  list: employees,
} = useInactiveFilter(employeesAll)
const empStats = ref(null)

/* ---- 员工 ---- */
const isCreate = ref(false)

/* ---- 完整编辑 ---- */
const editOpen = ref(false)
const editTarget = ref(null)

/* v990（2026-11-22）：全屏编辑页路由（对标舟谱「编辑=独立全屏标签页」）。
   列表页点「添加员工/编辑」→ router.push 到 /archive/employees/new|/id/edit，
   本组件靠 route.path 识别进入全屏态：同一个编辑表单挂到 Modal 的 fullPage 壳上，
   saveAll 三步保存、账号/角色/权限逻辑**一行都不动**（见 P2 低风险策略）。
   🔴 直接深链 /new|/id/edit 也要能填表 ⇒ syncFormFromRoute 在 onMounted 与 path watch 里跑。
   🔴 权限：编辑路由靠 ruleFor 回退命中 /archive/employees，不单独登记 pages.js。 */
const route = useRoute()
const router = useRouter()
const isFullPage = computed(() => /\/(employees\/new|employees\/\d+\/edit)$/.test(route.path))
const editForm = reactive({
  name: '', employee_no: '', position: '', hire_date: '', id_card: '',
  bank_name: '', bank_account: '', social_insurance_city: '',
  social_insurance_base: null, housing_fund_base: null, base_salary: null,
  // v381：原「个人仓」字段（`warehouse_id`）已移出本表单 ——
  // 入口搬到「预报订单管理 → 报单配置」（「本人仓」映射的对象那一格）。
  // 理由：它的唯一读取方是 `report_mapping_create/update`，放在员工档案是错位。
  // v706（2026-11-01）：合同 / 绩效 8 字段 —— 与后端 `hr_employees` 新增的 8 列**同名**。
  //   ⚠️ 日期一律 'YYYY-MM-DD' 字符串：库里是 TEXT（与 hire_date 同口径），
  //      改成 `<input type="date">` 会在用户系统时区下产出偏移日（凌晨时差一天）。
  //   ⚠️ `perf_score` 用 null 表示"未评"，与库里 0 区分（见 resetEditForm）。
  contract_no: '', contract_type: '', contract_sign_date: '',
  contract_start: '', contract_end: '',
  perf_period: '', perf_level: '', perf_score: null,
})
/* v290（2026-09-27）：「人事档案有没有被改过」的基线快照。
   打开弹窗时由 resetEditForm 存一份，关窗前拿它和当前 editForm 比 —— 见 tryCloseEdit。 */
const formSnap = ref('')
function snapshotForm() { formSnap.value = JSON.stringify(editForm) }

/* v518（2026-10-16）保存后**回读校验**的字段清单。
   背景（老板实测）：员工岗位首次保存成功后，改成别的岗位再点保存，修改不生效、
   且界面无任何报错（toast 照常「已保存」）。前端全量提交、后端白名单更新、
   连接层事务提交三层均已逐一验证正确（含本地复现两连写均落地），但浏览器里
   依旧复现 ⇒ 结论：**凡是「可能静默」的路径都不值得信**，唯一可靠的判据是
   落库后读回来的值。于是每次保存后立刻回读本行，把下列字段逐项与库里比对，
   不一致即按失败处理（报错 + 不关窗 + 不报成功）。
   ⚠️ 只列**原样落库**的字符串字段：`salary_structure`（底薪 JSON）、两个基数
   （数字）刻意不列 —— 它们的库里形态与提交形态不同，混进来会误报。 */
const DRIFT_CHECK_FIELDS = ['name', 'employee_no', 'position', 'hire_date', 'id_card',
  'bank_name', 'bank_account', 'social_insurance_city',
  // v706：合同 / 绩效的 7 个文本列同样"先回读再判成功"。它们是本轮刚接的写路径，
  //   最可能因为某处白名单漏了而静默不落库 —— 正好让这道闸门替我们抓住。
  //   ⚠️ `perf_score` 刻意不列：库里 0 与界面空串语义不同（0 = 未评），
  //      按字符串比对必然误报「保存未生效」（'' vs '0'）。
  'contract_no', 'contract_type', 'contract_sign_date', 'contract_start', 'contract_end',
  'perf_period', 'perf_level']

/* v737（2026-11-03）：**界面上能删空的字段**全集 —— 与后端 `server.py` 里
   `employee_update_endpoint` 的 `_clearable` 必须同名同集合（少一边 = 静默失效）。
   用途只有两个：① `saveEmployeeCore` 发请求前的漏写兜底；② 契约测试比对两侧清单。
   ⚠️ 不含 `name`（必填，后端 400 兜着）；不含 `salary_structure`（不填就不该动，
      补成空串会把底薪清掉）。 */
const CLEARABLE_FIELDS = ['employee_no', 'position', 'hire_date', 'id_card', 'bank_name',
  'bank_account', 'social_insurance_city',
  'contract_no', 'contract_type', 'contract_sign_date', 'contract_start', 'contract_end',
  'perf_period', 'perf_level']

/* 数字列归一：清空（`''`）/ null / 脏值 一律 0 —— 与库里 `REAL DEFAULT 0` 同义。
   🔴 不能发 `''`：后端 `d[k] != ''` 会把它当"没传"⇒ 基数清空后保存又是静默失效。 */
function numOrZero(v) {
  if (v === null || v === undefined || v === '') return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/* ---- v706（2026-11-01）：合同 / 绩效的下拉值域 ----
   值用英文 key、label 用中文：与 `LOGIN_SCOPE_OPTIONS` / `ROLE_OPTIONS` 同口径。
   ⚠️ 顺序即业务优先级：「固定期限」最常见、放第一；「未设置」永远排最前（空值可回退）。 */
const CONTRACT_TYPE_OPTIONS = [
  { value: '', label: '未设置' },
  { value: 'fixed', label: '固定期限' },
  { value: 'open', label: '无固定期限' },
  { value: 'task', label: '以完成一定工作为期限' },
  { value: 'labor', label: '劳务合同' },
  { value: 'intern', label: '实习协议' },
]
const PERF_LEVEL_OPTIONS = [
  { value: '', label: '未评' },
  { value: 'excellent', label: '优秀' },
  { value: 'good', label: '良好' },
  { value: 'pass', label: '合格' },
  { value: 'improve', label: '待改进' },
]

/* 合同到期状态：'expired' 已过期 / 'soon' 30 天内 / 'ok' 正常 / '' 没填或格式不认识。
   🔴 只认 `YYYY-MM-DD`：库里是 TEXT，历史/导入数据可能有 `2026/3/1` 这类写法，
      直接 `new Date()` 解析会在 Safari 上得到 Invalid Date，进而整行提示错乱
      ⇒ 格式不合就当"没填"，不猜。 */
const contractEndState = computed(() => {
  const s = String(editForm.contract_end || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return ''
  const end = new Date(s + 'T00:00:00')
  if (Number.isNaN(end.getTime())) return ''
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((end - today) / 86400000)
  if (days < 0) return 'expired'
  if (days <= 30) return 'soon'
  return 'ok'
})
/** 到期提示文案 —— 只报事实（还剩几天 / 已过期几天），不替用户决定要不要续签。 */
const contractEndTip = computed(() => {
  const st = contractEndState.value
  if (!st) return ''
  const end = new Date(String(editForm.contract_end).trim() + 'T00:00:00')
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((end - today) / 86400000)
  if (st === 'expired') return `已到期 ${Math.abs(days)} 天`
  if (st === 'soon') return days === 0 ? '今天到期' : `还剩 ${days} 天`
  return ''
})

/* ---- v706：员工档案附件 ----
   🔴 端点必须是 `/api/employees/{eid}/attachments`（四个都带归属校验），
      **不能**用通用 `/api/attachments` —— 那套只校验登录，换个 ref_id 就能读别人的
      合同与证件（PII）。详见 server.py 该段的注释。 */
const empAttachments = ref([])
const empAttachLoading = ref(false)
const empAttachBusy = ref(false)
const empAttachHint = ref('')
const empAttachMaxMb = ref(10)
const empAttachInput = ref(null)

/** 附件副信息：`attachments` 表没有 size 列 ⇒ 退回显示上传日期（空则留白）。 */
function fmtAttachSize(a) {
  const t = String((a && a.created_at) || '')
  return t ? t.slice(0, 10) : ''
}

async function loadEmpAttachments(eid) {
  empAttachments.value = []
  empAttachHint.value = ''
  empAttachLoading.value = false
  if (!eid) return                      // 新建态：还没有 eid，不去打接口
  empAttachLoading.value = true
  try {
    const r = await api(`/api/employees/${eid}/attachments`)
    empAttachments.value = (r && r.items) || []
    if (r && r.max_mb) empAttachMaxMb.value = r.max_mb
  } catch (e) {
    // 不弹红框：档案可能刚被停用/无 hr 权限，附件区空着 + 一句说明比弹窗更诚实
    empAttachHint.value = (e && e.message) || '附件加载失败'
  } finally {
    empAttachLoading.value = false
  }
}

/** 由按钮触发原生 file input。用模板 ref 而不是 querySelector ——
 *  本页将来若再加一个 file input，querySelector 会选错那个。 */
function pickEmpAttachFile() {
  if (empAttachInput.value) empAttachInput.value.click()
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

async function uploadEmpAttachment(ev) {
  const input = ev && ev.target
  const file = input && input.files && input.files[0]
  const eid = editTarget.value && editTarget.value.id
  if (!file) return
  if (!eid) { toast('请先保存员工档案，再上传附件', 'err'); if (input) input.value = ''; return }
  if (file.size > empAttachMaxMb.value * 1024 * 1024) {
    toast(`文件超过 ${empAttachMaxMb.value}MB，请压缩后再传`, 'err')
    if (input) input.value = ''
    return
  }
  empAttachBusy.value = true
  empAttachHint.value = ''
  try {
    const b64 = await readFileAsB64(file)
    await api(`/api/employees/${eid}/attachments`, {
      method: 'POST',
      body: { filename: file.name, data_b64: b64 },
      timeout: 180000,                   // base64 比原文件大 1/3，大文件别用默认超时
    })
    toast('附件已上传', 'ok')
    await loadEmpAttachments(eid)
  } catch (e) {
    toast((e && e.message) || '上传失败', 'err')
  } finally {
    empAttachBusy.value = false
    // 🔴 必须清空：否则再次选**同一个文件**不触发 `change`（浏览器按 value 判重）
    if (input) input.value = ''
  }
}

async function deleteEmpAttachment(a) {
  const eid = editTarget.value && editTarget.value.id
  if (!eid || !a) return
  if (!await confirm(`删除附件「${a.filename}」？删除后不可恢复。`)) return
  empAttachBusy.value = true
  try {
    await api(`/api/employees/${eid}/attachments/${a.id}`, { method: 'DELETE' })
    toast('已删除', 'ok')
    await loadEmpAttachments(eid)
  } catch (e) {
    toast((e && e.message) || '删除失败', 'err')
  } finally {
    empAttachBusy.value = false
  }
}

async function downloadEmpAttachment(a) {
  const eid = editTarget.value && editTarget.value.id
  if (!eid || !a) return
  try {
    // 走 apiBlob（带 Bearer）：`<a href>` 直接开链接不会带 Authorization ⇒ 401
    const blob = await apiBlob(`/api/employees/${eid}/attachments/${a.id}/download`)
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

/* ---- 登录账号（整合进"编辑员工"弹窗）与门店 ---- */
/* 角色下拉的**值域**。
 *
 * 🔴 v300（2026-09-27）从「前端写死 8 项」改为「**内置 8 项 + 本租户自定义角色**」。
 *    为什么要改：后端 `core.known_roles(tid)` = 内置 ∪ 本租户自定义，且 `PUT /api/users/{uid}/role`
 *    与开账号接口**都按它放行** —— 但下拉写死 8 项 ⇒ 客户在「档案管理 › 组织相关 › 角色权限」里配出来的自定义角色
 *    （生产实测：tenant_1 的「库管」真配了 4 个模块）**在下拉里选不到** ⇒
 *    后端通、UI 断，配了没人能用的**死配置**（`users.role` 里 0 个 `库管` 即证）。
 *
 * 值域来源 = `GET /api/role-permissions`（返回 `{内置 ∪ 本租户 custom}`，每项带 `is_custom`）。
 *   ⚠️ 该端点归 `hr` 模块且要求 `role ∈ (admin,boss)`（`core._admin`），而本页可见角色是
 *      `BIZ_ROLES`（含 accountant/sales/supervisor）⇒ 他们拉不到是**预期**，此时**静默降级为
 *      内置 8 项**（与改动前完全一致：不报错、不闪错）。这不算缺陷 —— 角色指派本就是
 *      admin/boss 的活（后端两处写入口都只放行 admin/boss）。
 *
 * 「适用端」标注不再是手写文案，而是由 `ROLE_END`（唯一来源）**生成** —— 它的键集有护栏，
 * 会与后端「持有 `data`/`*`」的角色集逐项比对（`role-registry-consistency-check.py` D 段）。
 * 顺序：先小程序主力（员工 / 主管 / 业务员），再网页端专用，最后两个全权限角色。 */
const BUILTIN_ROLE_ORDER = ['staff', 'distributor', 'supervisor', 'sales', 'guide', 'driver', 'accountant', 'boss', 'admin']
// v328：这段已上提到 `constants/roles.js::ROLE_HINTS`（权限页与档案页共用同一份名字与职责，
//   不再各写一套）。改文案请去那里改，别在这里再建一份。
/** 后端实况：`{角色: {modules:[], is_custom}}`；`null` = 尚未/无权加载 ⇒ 降级为内置 8 项。 */
const roleCatalog = ref(null)
async function loadRoleCatalog() {
  try {
    const r = await api('/api/role-permissions')
    const out = {}
    for (const [name, v] of Object.entries(r.roles || {})) {
      out[name] = {
        modules: Array.isArray(v.permissions) ? v.permissions : Object.keys(v.permissions || {}),
        is_custom: !!v.is_custom,
        // v312：该角色**实际生效**的默认可登录端 —— 后端 `core.role_end_for` 已把
        //   「租户覆盖 ⊕ 出厂默认」合好，前端**不要**再自己合一遍（那会造出第二份判据）。
        scope: v.default_login_scope || '',
      }
    }
    roleCatalog.value = out
    // v312：角色表是**异步**到的 ⇒ 若此刻开账号表单正开着、且用户没手工动过「可登录端」，
    //   就把预览刷新成本租户实况。否则会出现"我在权限页刚配完端，来这里开号却还是旧值"，
    //   而用户会据此认定"权限没生效"。
    if (!accScopeTouched.value) accForm2.login_scope = roleEndScope(accForm2.role)
  } catch (_) {
    roleCatalog.value = null      // 403 / 网络异常 ⇒ 降级（不弹错；指派角色本就不该由这些角色做）
  }
}
/** 「能在小程序干活」的判据 = 有 `data` 或 `*`（与 `roles.js::ROLE_END` 同源）。 */
function miniCapable(mods) {
  return Array.isArray(mods) && (mods.includes('*') || mods.includes('data'))
}
/** v312：某角色**默认**的可登录端（= 给该角色新建账号时，「可登录端」会预填什么）。
 *
 *  🔴 三档优先级，顺序**不能倒**：
 *    ① 后端实况 —— 本租户在「档案管理 › 组织相关 › 角色权限」为该角色配的端（`r.default_login_scope`）；
 *    ② 出厂默认 —— `roles.js::ROLE_END`（唯一源，有护栏对账）；
 *    ③ 共享判据兜底 `defaultLoginScope()`。
 *    倒过来（先 ② 再 ①）就会出现"权限页刚配好、这里仍按出厂值预填"——同屏两处说法不一致。
 */
function roleEndScope(role) {
  const cat = roleCatalog.value
  const s = cat && cat[role] && cat[role].scope
  if (s) return s
  return defaultLoginScope(role)
}
/** 一个角色的「适用端」文字。篇幅优先级：**租户实况 → 出厂定义 → 后端模块实况 → 共享判据兜底**。
 *  ⚠️ v312 起把"租户实况"提到最前 —— 端已经能在「档案管理 › 组织相关 › 角色权限」里按客户改，
 *     出厂值 `ROLE_END` 从此只是**默认**，不再是这家客户实际生效的上限。 */
function endLabelOf(role) {
  const cat = roleCatalog.value
  const s = cat && cat[role] && cat[role].scope
  if (s) return ROLE_END_LABEL[s] || ''
  const e = ROLE_END[role]
  if (e) return ROLE_END_LABEL[e] || ''
  if (cat && cat[role] && Array.isArray(cat[role].modules)) {
    return miniCapable(cat[role].modules) ? ROLE_END_LABEL.both : ROLE_END_LABEL.web
  }
  // 既不在产品定义里、也查不到实况（如降级时遇到已删的自定义角色）⇒ 用共享判据兜底，
  // 且**不谎称**能用小程序。
  return canUseMiniProgram(role) ? ROLE_END_LABEL.both : ROLE_END_LABEL.web
}
/** 角色下拉的完整选项：内置 8 项（固定顺序）+ 本租户自定义角色（排在末尾并标注）。 */
const ROLE_OPTIONS = computed(() => {
  const out = BUILTIN_ROLE_ORDER.map(v => ({
    value: v,
    label: roleName(v) + '（' + endLabelOf(v) + (ROLE_HINTS[v] ? ' · ' + ROLE_HINTS[v] : '') + '）',
  }))
  const cat = roleCatalog.value
  if (cat) {
    for (const name of Object.keys(cat).sort()) {
      if (isCanonicalRole(name)) continue
      out.push({ value: name, label: name + '（自定义角色 · ' + endLabelOf(name) + '）' })
    }
  }
  return out
})
/** v708：下拉框关闭态只显示一行、长角色名会走省略号 ⇒ 全称挂到 `title`（hover / 长按可见）。
 *  做成函数而不是每处内联 `(list.find(...) || {}).label` —— 四个 select 抄四遍必漂移。 */
function optLabel(list, v) {
  const hit = (list || []).find(o => o.value === v)
  return hit ? hit.label : ''
}
/** 角色**显示名**：内置走共享表；本租户自定义角色**直接显示原名**
 *  （它不是"未知" —— 是客户在权限页真配过的角色，`roleCatalog` 里查得到）。
 *  真·未知角色仍走 `roleName()` 的 `未知角色( x )`，让配置漂移在下一次看界面时暴露。 */
function roleDisplay(r) {
  const k = String(r || '').trim()
  if (!k) return '未设置'
  if (isCanonicalRole(k)) return roleName(k)
  if (roleCatalog.value && roleCatalog.value[k]) return k
  return roleName(k)
}
const accForm2 = reactive({ username: '', password: '', role: 'staff', login_scope: defaultLoginScope('staff') })
/* v312：`accScopeTouched` = 用户有没有**手工**改过「可登录端」。
   🔴 它决定提交时**发不发**这个字段（见 `createAccountInEdit`）：没改过就不发，
      由后端按该角色的端政策决定。为什么必须这样 —— 本页的角色表可能因权限不足而
      **降级成出厂默认**（`loadRoleCatalog` 的 403 分支），此时若把前端猜出来的值发上去，
      会**静默覆盖**这家客户在「档案管理 › 组织相关 › 角色权限」里的实际配置，而界面看不出任何异常。 */
const accScopeTouched = ref(false)
/* v307：换角色 ⇒ 可登录端**重取默认值**（默认跟随角色）；用户手动改过之后
   再换角色会重设，这是刻意的 —— 换角色等于换岗位，沿用上一个岗位的端设置更危险。 */
watch(() => accForm2.role, (r) => {
  accForm2.login_scope = roleEndScope(r)
  accScopeTouched.value = false
})
const accRoleEdit = ref('staff')
/* v307 登录范围（这个账号允许从哪个端登录）。
   🔴 **默认跟随角色的适用端**（`defaultLoginScope` → `ROLE_END` 唯一源），**可手动改**
      ⇒ 满足「业务员 / 促销员默认只开小程序，需要时再开通网页端」。
   🔴 与「角色」**分开保存**：两套端点、字段零交集（同本弹窗其它项的处理一致），
      不要合并成一个"保存账号"按钮 —— 合并后一处失败会连累另一处。 */
const accScopeEdit = ref('both')
const accScopeBase = ref('both')          // 打开弹窗时的原值（判脏用）
/* v266 角色可叠加：**兼任角色**（只加权限，不改主角色承载的单值语义 ——
   主角色仍决定「这个人是干嘛的」：销售只看自己的单、小程序能不能报单…）。
   存数组便于多选；提交时拼成数组交给后端（后端 `core.user_roles` 也容错中文分隔符）。 */
const accRolesEdit = ref([])
const accPwdEdit = ref('')
const accBusy = ref(false)
const showReset = ref(false)

/* 🔴 v289（2026-09-27）：密码规则 —— **唯一权威在后端** `core._validate_password`
   （规则：≥8 个字符，且**同时包含字母和数字**）。

   为什么这一段要写在最显眼处：本页两个密码框原先硬编码的下限都是 4 位，而后端门槛
   早已是 8 位 ⇒ 老板按提示输 4 位、点保存被后端打回「密码至少需要8位」，提示与校验
   当场打架。病根是**规则被抄成多份、改一处漏一处**。
   ⇒ 前端只此一处定义，两个输入框共用；后端 `core.py` 里有一段反向索引注释点名了本文件，
     改后端规则时必须同步改这里的 PWD_MIN / PWD_HINT。
   ⚠️ 前端这一层只为"少跑一个来回"，**判据始终在后端**。 */
const PWD_MIN = 8
const PWD_HINT = '至少 8 位，且包含字母和数字'
/** 与后端 `core._validate_password` **同口径**：长度达标 ＋ 同时含数字和字母。 */
function pwdOk(p) {
  const s = String(p || '')
  return s.length >= PWD_MIN && /[0-9]/.test(s) && /[a-zA-Z]/.test(s)
}

/* v288（2026-09-27）：改**登录账号名**。
   此前只有本人能在个人设置里改自己（`PUT /api/auth/profile`），员工档案的账号区
   有「重置密码 / 禁用账号 / 生成重置码」却**没有改账号** ⇒ 账号名建错了只能删账号重建
   （而删账号会连带丢掉报单配置与工资条链路）。
   🔴 改完账号名**立即生效**：本人手上的会话不断（sessions 按 user_id），但**下次登录必须用新名**。 */
const accNameEdit = ref('')
const showRename = ref(false)
const nameDirty = computed(() => {
  const n = accNameEdit.value.trim()
  return !!n && !!editTarget.value && n !== (editTarget.value.account_username || '')
})
// Q29（2026-09-19）忘记密码自助重置：一次性重置码。明文只在生成的这一次出现，
// 后端只存哈希 —— 关了弹窗就再也看不到，需要重发。
const resetCode = ref('')
const resetCodeExp = ref('')

/* ---- 连接器状态 + 同步 ---- */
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

async function probeConnectors() {
  try { const s = await api('/api/datasources/v2/chanjet/status'); chanjetLinked.value = !!s.connected } catch { chanjetLinked.value = false }
  try { const s = await api('/api/datasources/v2/kingdee/status'); kingdeeLinked.value = !!s.connected } catch { kingdeeLinked.value = false }
}

async function onSync() {
  if (!chanjetLinked.value && !kingdeeLinked.value) { remindOpen.value = true; return }
  syncBusy.value = true
  try {
    const jobs = []
    if (chanjetLinked.value) jobs.push(api('/api/datasources/v2/chanjet/sync', { method: 'POST', body: { objects: ['products', 'customers', 'suppliers'] } }))
    if (kingdeeLinked.value) jobs.push(api('/api/datasources/v2/kingdee/sync', { method: 'POST', body: { objects: ['products', 'customers', 'suppliers', 'inventory', 'sales_orders', 'purchase_orders'] } }))
    await Promise.all(jobs)
    const who = chanjetLinked.value && kingdeeLinked.value ? '（畅捷通 + 金蝶）' : chanjetLinked.value ? '（畅捷通）' : '（金蝶）'
    toast('已同步外部档案数据' + who, 'ok')
  } catch (e) {
    toast(e.message || '同步失败', 'err')
  } finally {
    syncBusy.value = false
  }
}

/* v291（2026-09-27）：入口同判据 —— 能进档案的人**不一定**能进「AI 引擎」
   （业务员能进档案，但不能进连接器/数据源配置）⇒ 不判就会出现"点了被弹回工作台"（假入口）。
   🔴 v311：容器已由「能力中心」更名「AI 引擎」。v768 起这个页名**不再手写**。 */
const goConnect = () => goNav('/connect', { before: () => { remindOpen.value = false } })

/* ---- 员工 CRUD ---- */
function salaryOf(e) {
  try { return (JSON.parse(e.salary_structure || '{}')).base_salary || 0 } catch { return 0 }
}
function fmt(n) { return n == null ? '—' : Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) }

async function loadEmployees() {
  loading.value = true
  try {
    employeesAll.value = await employeeApi.list({ include_inactive: 1 }) || []
    const missing = employeesAll.value.filter(e => !salaryOf(e)).length
    empStats.value = { total: employeesAll.value.length, missing }
    // v518：把**全量**行数据返回给调用方 —— 保存后回读校验要用（见 saveEmployeeCore）。
    // v713：刻意不用过滤后的 `employees` —— 校验不该受「显示已停用」开关状态影响。
    return employeesAll.value
  } catch (e) { toast(e.message || '加载员工失败', 'err'); return [] }
  finally { loading.value = false }
}

/* ---- v381：原「仓库主档」整块已删除（`warehouses` / `loadWarehouses` / `warehouseName`）。
   它只服务于已搬走的「个人仓」下拉与列表列 —— 留着就是死代码（`warehouseApi` 的 import
   也一并去掉，否则会变成"看着像在用、其实没人调"的误导）。 */

/* ---- 完整编辑弹窗（新增 / 编辑共用同一弹窗） ---- */
function resetEditForm(e) {
  const src = e || {}
  editForm.name = src.name || ''
  editForm.employee_no = src.employee_no || ''
  editForm.position = src.position || ''
  editForm.hire_date = src.hire_date || ''
  editForm.id_card = src.id_card || ''
  editForm.bank_name = src.bank_name || ''
  editForm.bank_account = src.bank_account || ''
  editForm.social_insurance_city = src.social_insurance_city || ''
  // 🔴 v737：0 必须折算成 null（输入框留空），不能原样回填成「0」。
  //   库里这两列是 `REAL DEFAULT 0` = **未设置**；本次让用户能删空之后，删空存的就是 0 ——
  //   若这里用 `!= null` 判断，用户「清空 → 保存 → 重开」会看到凭空冒出一个「0」，
  //   等于把一次修复变成一个新的怪现象。与下面 `perf_score` 同一口径。
  editForm.social_insurance_base = src.social_insurance_base ? src.social_insurance_base : null
  editForm.housing_fund_base = src.housing_fund_base ? src.housing_fund_base : null
  editForm.base_salary = e ? (salaryOf(e) || null) : null
  // v381：`warehouse_id` 不再回填（字段已移出本表单）。
  // v706：合同 / 绩效 —— 逐字段 `|| ''` 与上一段同口径（列表接口是 `SELECT *`，
  //   新列本来就在行里；这里写字面量是为了**老数据/老接口**下也是空串而不是 undefined）。
  editForm.contract_no = src.contract_no || ''
  editForm.contract_type = src.contract_type || ''
  editForm.contract_sign_date = src.contract_sign_date || ''
  editForm.contract_start = src.contract_start || ''
  editForm.contract_end = src.contract_end || ''
  editForm.perf_period = src.perf_period || ''
  editForm.perf_level = src.perf_level || ''
  // 🔴 库里 `perf_score` 默认 0 = **未评**（REAL DEFAULT 0），不能原样回填成"0 分"
  //   —— 那会让每个员工的档案都显示一条"绩效 0 分"的假记录。
  //   0 一律折算成 null（输入框空白 + placeholder「未评」）。
  editForm.perf_score = src.perf_score ? src.perf_score : null
  loadEmpAttachments(src.id)
  // 账号区状态复位
  accForm2.username = ''
  accForm2.password = ''
  accForm2.role = 'staff'
  // v312：默认端跟着**角色实况**（本租户在权限页配的）而不是出厂常量；同时清"手工改过"标记。
  accForm2.login_scope = roleEndScope('staff')
  accScopeTouched.value = false
  // v307：账号区编辑态**统一走 syncRoleEdit 一处**。此前这里把那三行抄了一遍 ——
  // 抄第二遍的代价正是「新增字段时只改了一处」（v307 的登录范围就是这样漏的）。
  syncRoleEdit(src)
  accPwdEdit.value = ''
  showReset.value = false
  // v288：改账号的展开态与输入也要复位 —— 否则换一个人打开弹窗，输入框里留着**上一个人**
  // 的账号名（预填逻辑只在点「改账号」时跑，展开态却是复用的），容易顺手改错人。
  showRename.value = false
  accNameEdit.value = ''
  resetCode.value = ''      // 换人 / 重开弹窗即清 —— 码只对刚生成的那个人有效
  resetCodeExp.value = ''
  // v290：存一份「档案基线」，供关窗前的未保存检查比对。
  // 必须放在**最后一行** —— 保证此刻 editForm 已经是"刚打开弹窗时该有的值"。
  snapshotForm()
}

/* v990：入口改成路由跳转（新增一条独立全屏标签页），真正的填表逻辑移到 fill*。
   列表页之外的旧调用（如新建成功后 saveEmployeeCore 里就地切编辑态）继续调 fill*，
   不发路由跳转 —— 那处是"同一个全屏页内从新增切编辑"，不能中途换个标签页。 */
function openCreate() {
  router.push('/archive/employees/new')
}

function openEdit(e) {
  router.push('/archive/employees/' + e.id + '/edit')
}

/** 填「新建」表单（原 openCreate 的正文）。深链 /new 与列表页按钮最终都汇到这里。 */
function fillCreate() {
  isCreate.value = true
  editTarget.value = null
  resetEditForm(null)
  editOpen.value = true
}

/** 填「编辑」表单（原 openEdit 的正文）。接收完整员工行（含 has_account 等派生字段）。 */
function fillEdit(e) {
  isCreate.value = false
  editTarget.value = e
  resetEditForm(e)
  editOpen.value = true
}

/** 路由 → 表单：进入 /new、/:id/edit 时把表单填好；离开全屏态时收起编辑壳。
   🔴 从列表页找不到目标（深链 / 被筛选）时回源按 id 取 —— 与商品/客户同口径，
      不能静默空白。取全量 employeesAll（含停用），别用被 useInactiveFilter 过滤的视图。 */
function syncFormFromRoute() {
  if (!isFullPage.value) return
  const m = route.path.match(/\/employees\/(\d+)\/edit$/)
  if (/\/employees\/new$/.test(route.path)) {
    fillCreate()
    return
  }
  if (m) {
    const id = Number(m[1])
    const hit = employeesAll.value.find(x => x.id === id)
    if (hit) { fillEdit(hit); return }
    // 列表里没有 ⇒ 回源取全量再按 id 找（深链直达 / 该员工被停用过滤）。
    // 后端没有单条 GET（只有 list 与 /attachments），所以用全量 list 回源。
    loadEmployees().then(rows => {
      const row = (rows || []).find(x => x.id === id)
      if (row) fillEdit(row)
      else { toast('找不到该员工，已返回列表', 'warn'); router.replace('/archive/employees') }
    })
  }
}

/* 新建成功后 saveEmployeeCore 内部要"就地切编辑态"—— 走 fillEdit，不要 router.push
   （那会另开一个标签页，且 resetEditForm 会清掉刚恢复的账号草稿）。 */
function openEditInPlace(e) { fillEdit(e) }

/* v382（2026-10-06）：由「底部保存按钮的处理函数」降级为 **saveAll 的第一步**（人事档案，含新建）。
   返回 `{ok, created, renamed, renameError}`：
     · `created=true` = 刚新建成功（弹窗已切到编辑态）⇒ saveAll 本轮到此为止 ——
       与原行为一致：创建后**不关窗**，好让用户接着开通登录账号；
     · `renamed` = 改名连带同步了登录账号显示名（供汇总 toast 说明）；
     · `renameError` = 后端明确回了同步失败原因（已在此处单独以 err 报出，别再叠一条成功提示）。
   ⚠️ 原先末尾那段「按 `accAnyDirty` 决定关不关窗」已**上移**到 saveAll：合并后
      "还有没有别的没存"要等后面两步跑完才知道，第一步自己判会误判（那时账号区必然还是 dirty）。 */
async function saveEmployeeCore() {
  if (!editForm.name.trim()) { toast('请输入员工姓名', 'err'); return { ok: false } }
  const f = editForm
  /* 🔴 v737（2026-11-03）：界面上**能删空**的字段一律发 `''`（数字发 0），绝不发 `undefined`。
     老板实测：「柏万红是导购，员工档案里把她的岗位名称写的是『老板』，我删掉点击保存后又变回『老板』」。
     链路（三层各自"正确"，合起来是一次**无报错的假保存**）：
       ① `position: f.position || undefined` ⇒ 清空即 `undefined`；
       ② `JSON.stringify` 把值为 `undefined` 的键**整个丢掉** ⇒ 请求里根本没有 position
          ⇒ 后端 `if k in d` 判不到 ⇒ 不写库（HTTP 200）；
       ③ 保存后回读校验 `if (body[k] === undefined) continue` ⇒ 正好也跳过 position
          ⇒ 三道闸门同时放行，toast 照常「已保存」，重开弹窗又是「老板」。
     v706 只在合同/绩效 7 列上修过同一族缺陷（注释见下），当时漏了基本信息这 7 列 ——
     判据应该是「用户能不能删空它」，而不是「是不是这一轮新加的字段」。
     ⚠️ 下面的 `CLEARABLE_FIELDS` 兜底不可删：新加字段时哪怕忘了写 `|| ''`，
        也会在发请求前被补成空串，不会再退化成静默失效。 */
  const body = {
    name: f.name.trim(),
    employee_no: f.employee_no || '',
    position: f.position || '',
    hire_date: f.hire_date || '',
    id_card: f.id_card || '',
    bank_name: f.bank_name || '',
    bank_account: f.bank_account || '',
    social_insurance_city: f.social_insurance_city || '',
    // 数字列：清空输入框（type=number + .number）拿到的是 `''`，发 0 与库里
    // `REAL DEFAULT 0` 同义（= 未设置）。发 `''` 会被后端 `d[k] != ''` 跳过，同样静默失效。
    social_insurance_base: numOrZero(f.social_insurance_base),
    housing_fund_base: numOrZero(f.housing_fund_base),
    // v381：`warehouse_id` 不再随本表单提交（入口已搬到报单配置）。
    // 后端 `PUT /api/employees/{eid}` 的白名单**仍保留**它以兼容脚本与回滚。
    // v706（2026-11-01）：合同 / 绩效 —— 这 7 个**文本**列发 `''` 而不是 `undefined`。
    //   🔴 差别是致命的：`undefined` 会被 `JSON.stringify` **整个丢掉**，后端 `if k in d`
    //   判不到 ⇒ 用户把「合同编号」清空后保存，界面提示成功、库里旧值还在（静默失效）。
    //   后端 v706 已把这 7 列放进 `_clearable` 白名单，允许用空串表达"清空" ——
    //   前端必须**真的把空串发出去**才配套（这一对少改一边就退化成静默失效）。
    contract_no: f.contract_no || '',
    contract_type: f.contract_type || '',
    contract_sign_date: f.contract_sign_date || '',
    contract_start: f.contract_start || '',
    contract_end: f.contract_end || '',
    perf_period: f.perf_period || '',
    perf_level: f.perf_level || '',
    // 空 = 未评 ⇒ 发 0（与库里 REAL DEFAULT 0 同义）；不要发 null，后端会当成"没传"。
    perf_score: (f.perf_score === null || f.perf_score === '' || f.perf_score === undefined)
      ? 0 : Number(f.perf_score),
  }
  // 兜底：见上方 v737 注释末尾。只补**可清空列**，`salary_structure` 这类
  // "不填就不该动"的字段绝不能被补成空串（会清掉底薪）。
  for (const k of CLEARABLE_FIELDS) if (body[k] === undefined) body[k] = ''
  if (f.base_salary != null) body.salary_structure = JSON.stringify({ base_salary: f.base_salary })
  try {
    if (isCreate.value) {
      const created = await employeeApi.create(body)
      toast('已创建员工', 'ok')
      isCreate.value = false
      // 🔴 v383（2026-10-06）修：**不能把创建回执当员工行**。
      //    `POST /api/employees` 只回 `{success, employee_id}`（见 server.py）——早先这里
      //    直接 `openEdit(created)`，而 `resetEditForm` 是**逐字段**取 `src.x || ''`
      //    ⇒ 刚输入的姓名/编号/岗位……**每一项都被清成空**（不是抛错、是静默清空）：
      //      姓名框当场变空，用户以为"没保存上"，只能关窗重新点编辑。
      //    同一残留还让 `editTarget.id` 成为 `undefined` ⇒ `createAccountInEdit` 发出
      //    `employee_id: undefined`，后端 `int(... or 0)` 兜成 **0 = 外部客户语义**
      //    （可能静默造出不挂员工档案的孤儿账号）。
      //    ⇒ 改为**按 id 回列表取回完整档案**再进编辑态：`has_account` /
      //      `account_user_id` 这类派生字段只有列表接口会补，拿到它们才能接着开通账号。
      const newId = Number((created && (created.employee_id ?? created.id)) || 0)
      await loadEmployees()
      const fresh = newId ? employees.value.find(x => x.id === newId) : null
      // 兜底：列表里找不到（被过滤 / 接口异常）也**绝不退回残缺对象** ——
      //    至少带上 id 与本次提交的字段，保证姓名不被清空、后续开通账号能带上正确 employee_id。
      openEditInPlace(fresh || Object.assign({ id: newId }, body))
      return { ok: true, created: true }
    }
    const r = await employeeApi.update(editTarget.value.id, body)
    // 🔴 v518（2026-10-16）：保存后**立刻回读**刚写的这一行做落库校验。
    //   PUT 回 200 只证明「SQL 执行了」，不证明「值留在库里了」—— 老板实测的
    //   「岗位改了再保存不生效、且无任何报错」正是这条缝里的静默失效。
    //   判据只认落库后的值：本次提交的字段与回读值逐项比对，不一致一律按失败
    //   处理（不报成功、不关窗），让这类故障从「无声消失」变成「当场响叮当」。
    const rows = await loadEmployees()
    const fresh = (rows || []).find(x => x.id === editTarget.value.id) || null
    if (!fresh) {
      // 行没刷到 ≠ 没写成功（PUT 回执里 updated≥1）—— 不误报失败，但必须说出来，
      // 否则用户看到列表不更新又会以为没保存（v383 同族：列表未刷到要提示）。
      toast('已保存，但列表没刷到该员工，请点「刷新」核对', 'warn')
    } else {
      const drift = []
      for (const k of DRIFT_CHECK_FIELDS) {
        if (body[k] === undefined) continue        // 没传的字段不参与比对
        const sent = body[k] == null ? '' : String(body[k])
        const got = fresh[k] == null ? '' : String(fresh[k])
        if (sent !== got) drift.push(k)
      }
      if (drift.length) {
        toast(`保存未生效：${drift.join('、')} 与库里不一致。请重试；重试仍失败请把此提示反馈给技术人员`, 'err')
        return { ok: false, drift }
      }
    }
    // 🔴 v326（2026-09-29）：**改名会联动该员工的登录账号显示名**（后端已改，见
    //    `erp_db.sync_employee_account_display_name`）。这里要接住它的回执：
    //      ① 后端明确回带了失败原因 ⇒ **说出来**（否则"名字改了但账号没改"又变回
    //         一个只能靠用户自己发现的静默问题 —— 本轮修的就是这个）；
    //      ② 真的同步到了账号 ⇒ `force` 重拉一次身份：若改的正是**自己**，
    //         右上角当场跟着变（`loadPerms` 默认幂等，不 force 会直接 return 缓存）；
    //         改的是别人也无害（一次轻请求）。
    const renamed = Number((r && r.account_renamed) || 0)
    const renameError = (r && r.rename_error) || ''
    if (renameError) {
      toast('基本信息已保存，但登录账号名称没同步成功：' + renameError, 'err')
    }
    if (renamed > 0) store.loadPerms(true)
    return { ok: true, created: false, renamed, renameError, fresh }
  } catch (e2) { toast(e2.message || '保存失败', 'err'); return { ok: false } }
}

/* ---- 停用 / 启用 ---- */
const disableOpen = ref(false)
const disableTarget = ref(null)
function askDisable(e) { disableTarget.value = e; disableOpen.value = true }
async function confirmDisable() {
  const e = disableTarget.value
  disableOpen.value = false
  const r = await employeeToggle(e.id, 0)
  // 停用后：若该员工名下还有报单配置，必须引导转交 ——
  // 直接作废会导致这些门店无人报单，业务中断。权限可回收，报单要交接。
  if (r && r.report_mapping_count > 0) {
    transferEmp.value = e
    transferCount.value = r.report_mapping_count
    transferToId.value = null
    await loadActiveEmployees()
    transferOpen.value = true
  }
}
async function employeeToggle(eid, val) {
  try {
    const r = await employeeApi.toggle(eid, val)
    const n = r && r.accounts_affected ? r.accounts_affected : 0
    if (val) {
      toast(n ? `已启用员工，并恢复 ${n} 个登录账号` : '已启用员工', 'ok')
    } else {
      toast(n ? `已停用员工，并禁用 ${n} 个登录账号` : '已停用员工（该员工无关联账号）', 'ok')
    }
    loadEmployees()
    return r
  } catch (e2) { toast(e2.message || '操作失败', 'err'); return null }
}

/* ---- 离职交接：报单配置转交（不能直接停用，否则门店无人报单） ---- */
const transferOpen = ref(false)
const transferEmp = ref(null)
const transferCount = ref(0)
const transferToId = ref(null)
const activeEmployees = ref([])
const transferring = ref(false)

async function loadActiveEmployees() {
  try {
    const d = await api('/api/employees/active')
    activeEmployees.value = d.employees || []
  } catch (e) { activeEmployees.value = [] }
}

async function confirmTransfer() {
  if (!transferToId.value) { toast('请选择接任者', 'err'); return }
  transferring.value = true
  try {
    const r = await api(`/api/employees/${transferEmp.value.id}/transfer-mappings`, {
      method: 'POST',
      body: { to_employee_id: Number(transferToId.value) },
    })
    toast(`已转交 ${r.moved || 0} 个报单配置`, 'ok')
    transferOpen.value = false
    loadEmployees()
  } catch (e) {
    toast(e.message || '转交失败', 'err')
  } finally {
    transferring.value = false
  }
}

/* ---- 登录账号 / 门店 ---- */
// 角色短名已上提到 `constants/roles.js`（前端唯一来源，2026-09-19 收敛）。
// 此前这里另有一份 8 条目表 —— 与 Forecast.vue、小程序 roles.js 三份并存，正是漏条目的温床：
// 缺 key 时旧写法 `ROLE_NAMES[r] || r` 会把英文原样显示，与「正常英文值」看不出区别。
// 现在 roleName 对未知角色返回 `未知角色( xxx )`，让漂移在下一次看界面时就暴露。

/** v385（2026-10-06）：开通账号的**唯一实现** —— 只做事、只返回结果，**不弹 toast**。
 *  两个调用方措辞不同，提示交给调用方：
 *    ① 编辑态点「开通账号」 ⇒ `createAccountInEdit()`；
 *    ② 新建态一次提交「创建并开通账号」 ⇒ `saveAll()`（它要报的是"员工已创建，账号已开通"）。
 *  返回 `{ok:true, listMissed?}` / `{ok:false, detail}`。
 *  ⚠️ 入参 `emp` **显式传入**（不在这里读 `editTarget`）—— `saveAll` 的前一步刚把
 *     `editTarget` 换成新建出来的那一行，传参比读全局更不容易在后续改动里跑偏。 */
async function createAccountCore(emp) {
  const empId = Number((emp && emp.id) || 0)
  // 🔴 v383（2026-10-06）：**必须先拿得到员工 id**。
  //    后端 `staff_account_create` 把 `employee_id` 兜成 `int(d.get(...) or 0)`，
  //    而 `0` 在本接口是**外部客户（分销商）语义**（走 `external_ref` 分支、跳过员工校验）
  //    ⇒ 档案还没落库就点开通，会静默造出一个不挂员工档案的账号（页面上看不出来）。
  if (!empId) return { ok: false, detail: '员工档案尚未建立' }
  try {
    await staffAccountApi.createAccount({
      employee_id: empId,
      username: accForm2.username.trim(),
      password: accForm2.password,
      // 显示名兜底到表单里的姓名 —— 同族的"姓名被清空"不让它在这里复现
      display_name: (emp && emp.name) || editForm.name.trim(),
      role: accForm2.role,
      // v312：**没手工改过就不带这个字段**（空串 ⇒ 后端按该角色的端政策取默认值，
      //   见 `routers/forecast_submissions.py` 的 `raw_scope is None or not strip()` 分支）。
      //   理由见 `accScopeTouched` 的注释：本页角色表可能降级成出厂值，
      //   把它发上去会静默覆盖租户实际配置。
      login_scope: accScopeTouched.value ? accForm2.login_scope : '',
    })
    // v290（2026-09-27）：不关窗 —— 开通后刷新即就地切到「已有账号」态，
    //    让用户接着配角色 / 密码；关窗同样会丢掉档案区未保存的改动。
    await loadEmployees()
    const fresh = employees.value.find(x => x.id === empId)
    if (!fresh) return { ok: true, listMissed: true }
    editTarget.value = fresh
    // 🔴 v384（2026-10-06）：**必须同步账号区编辑态** —— 这是老板报的
    //    「开通账号时选了『导购』，点完却跳回『员工』」的根因。
    //
    //    开通前是「无账号」态，右侧那几行编辑态是 `resetEditForm(src)` 时由
    //    `syncRoleEdit(src)` 落下的 —— 而**开通前**那个 `src` 上根本没有账号，
    //    于是 `src.account_role` 为空 ⇒ 落到默认值 `'staff'`（**员工**）。
    //    开通成功后本函数只换了 `editTarget`（界面据此从「无账号」切到「已有账号」），
    //    **却没有再调一次 `syncRoleEdit`** ⇒ 角色下拉停在那个默认值上，
    //    而库里已是 `guide` ⇒ 用户以为"刚选的导购没存上"。
    //
    //    危害不止显示：`accRoleDirty` = (`accRoleEdit`≠库里的 `account_role`)
    //    = `'staff'≠'guide'` = **恒真** ⇒ 界面冒出「有未保存的改动」，
    //    用户顺手点一次右下角**唯一**的「保存」（v382 合并保存后极易触发）就会
    //    走 `saveAccRoleCore('staff', …)` —— **把刚开通的「导购」真的改回「员工」**。
    //    ⇒ 刷新列表后**同一处**（与 saveAll 结尾、saveAccScopeCore 后一致）补同步，
    //      `accRoleEdit` / `accRolesEdit` / `accScopeEdit` / `accScopeBase` 一次对齐到库里实况。
    syncRoleEdit(fresh)
    return { ok: true }
  } catch (e) { return { ok: false, detail: e.message || '开通失败' } }
}

// 在"编辑员工"弹窗内开通账号（仅当该员工尚无账号时显示）
async function createAccountInEdit() {
  if (accBusy.value || !editTarget.value) return
  // 🔴 v383：先拿 id —— 判据与 `createAccountCore` 的同一条（档案没落库就开通，
  //    会产生不挂员工档案的孤儿账号）。在这里提前拦，是为了给出更贴界面的提示语。
  const empId = Number((editTarget.value && editTarget.value.id) || 0)
  if (!empId) { toast('请先点击「保存」建立员工档案，再开通账号', 'err'); return }
  // v289：与上面 resetAccPwd 同一口径（同 PWD_HINT），避免"两个密码框两套说法"。
  if (!pwdOk(accForm2.password)) { toast('初始密码需' + PWD_HINT, 'err'); return }
  accBusy.value = true
  try {
    const r = await createAccountCore(editTarget.value)
    if (!r.ok) { toast(r.detail, 'err'); return }
    toast('账号已开通', 'ok')
    // 列表里找不到该员工（被搜索框过滤 / 接口异常）⇒ 界面会退回「未开通」态，
    // 而库里其实已经开好了。**不静默** —— 否则用户会重复点「开通账号」，
    // 再被后端「该员工已有关联账号」拒绝，看起来像系统坏了。
    if (r.listMissed) toast('账号已开通，但列表未刷到该员工，请点「刷新」查看', 'warn')
  } finally { accBusy.value = false }
}

/* ---- v308 外部客户账号（分销商）---------------------------------------------
   🔴 **为什么入口在这里，而不是在客户档案**：
     ① 登录账号在**主库 `users`**、客户业务数据在**租户库** —— 放客户档案要跨库写两处，
        破坏现有多租户隔离边界；
     ② 本系统现在**没有客户主数据表**（`CustomerArchive.vue` 是数据源同步页，不是客户档案），
        为放一个入口先造一整套客户主数据，成本是前者的数倍；
     ③ 放员工档案可**复用**现成的密码策略（`PWD_HINT`）、角色白名单（后端强制 distributor）、
        自助改密通道。
   🔴 外部客户**不是员工** ⇒ 不建人事档案、不进工资核算、不占员工编号
     （后端 `employee_id` 保持 0，身份留痕写 `external_ref`），避免污染人事/工资口径。 */
const extOpen = ref(false)
const extLoading = ref(true)
const extAccounts = ref([])
const extBusy = ref(false)
const extEditId = ref(0)                 // 0 = 新建；>0 = 正在编辑的 users.id
const extNameEdit = ref('')              // 编辑态：新登录名（选填）
const extPwdEdit = ref('')               // 编辑态：新密码（选填）
const extForm = reactive({ name: '', username: '', password: '', login_scope: 'mini' })

/** 客户名（唯一取法）：`name`（名册口径）→ `external_ref` → `display_name` → 「外部客户 #id」。
 *  🔴 **绝不回落空串** —— 空串在表格里看着像「这行坏了」，而实际只是名字列没读到。 */
function extNameOf(u) {
  const s = String((u && (u.name || u.external_ref || u.display_name)) || '').trim()
  return s || ('外部客户 #' + ((u && u.id) || 0))
}

/** v317：外部客户名册改从 **`/api/report-mappings/refs`**（租户库口径）取。
 *
 *  🔴 为什么不再用 `/api/users`（这是老板报的「已开通账号没有展示」的**真根因**）：
 *   A. `/api/users` 线上有**两个实现**，谁生效只看注册顺序 ——
 *      `routers/platform.py::list_users`（prefix `/api`，在 `include_router` 阶段注册）
 *      先命中，`server.py::list_users` **永不可达**（在它那儿加字段不会生效）；
 *   B. 生效的那个返回 `{success, data:[…], total}` —— 经 `api()` 解包后拿到的是**裸数组**，
 *      而这里原来读的是 `d.users` ⇒ `undefined`；
 *   C. 它的 `SELECT` 里**也没有 `external_ref`** ⇒ 即使形状对，按 `external_ref` 过滤也恒空。
 *   A+B+C ⇒ `extAccounts` 恒为空 ⇒ 界面永远看不见已开通的账号（零报错、零提示）。
 *
 *  `refs.externals` 天然覆盖本块全部需要（`name` / `username` / `login_scope` / `is_active`
 *  ＋ v317 补的 `report_mapping_count`），且「按 `user_tenants` 收口」在同一处完成。
 *  保留旧形状兜底，以免日后路由若被改回去时又静默变空。 */
async function loadExtAccounts() {
  try {
    const d = await api('/api/report-mappings/refs')
    let list = (d && Array.isArray(d.externals)) ? d.externals : null
    if (!list) {
      // 兜底：旧口径（形状可能是裸数组，也可能是 `{users:[…]}`，两种都收）
      const u = await api('/api/users')
      const arr = Array.isArray(u) ? u : ((u && u.users) || [])
      list = arr.filter((x) => String(x.external_ref || '').trim())
    }
    extAccounts.value = list
  } catch { extAccounts.value = [] }   // 无权限/接口抖动：当"没有"，不打断整页
  finally { extLoading.value = false }
}

function openExtCreate() {
  extEditId.value = 0
  extForm.name = ''; extForm.username = ''; extForm.password = ''
  // v312 同源：默认端取「档案管理 › 组织相关 › 角色权限」里给「分销商」配的端，而不是写死 'mini'。
  // 写死的后果 = 权限页改了分销商政策、这里却仍然按老规矩建号（两处口径）。
  extForm.login_scope = roleEndScope('distributor')
  extNameEdit.value = ''; extPwdEdit.value = ''
  extOpen.value = true
}

function openExtEdit(u) {
  extEditId.value = u.id
  extForm.name = extNameOf(u)
  extForm.username = u.username || ''
  extForm.password = ''
  extForm.login_scope = String(u.login_scope || '').trim() || roleEndScope('distributor')
  extNameEdit.value = ''; extPwdEdit.value = ''
  extOpen.value = true
}

function closeExt() { if (extBusy.value) return; extOpen.value = false }

/** 新建 / 编辑统一入口。编辑时先落「客户名称 + 可登录端」，再由用户按需点改名/重置密码。 */
async function saveExt() {
  if (extBusy.value) return
  if (!extForm.name.trim()) { toast('请填写客户名称', 'err'); return }
  extBusy.value = true
  try {
    if (!extEditId.value) {
      if (!pwdOk(extForm.password)) { toast('初始密码需' + PWD_HINT, 'err'); return }
      await staffAccountApi.createAccount({
        employee_id: 0,                        // 外部客户不关联员工
        username: extForm.username.trim(),
        password: extForm.password,
        display_name: extForm.name.trim(),
        role: 'distributor',                   // 后端强制；外部账号不允许其它角色
        login_scope: extForm.login_scope,
        external_ref: extForm.name.trim(),     // 身份留痕
      })
      toast('外部客户账号已开通', 'ok')
    } else {
      const uid = extEditId.value
      const cur = extAccounts.value.find(x => x.id === uid) || {}
      // 只在**真的改了**的时候才发请求 —— 无变化也发会刷出一条无意义的审计记录。
      if (extForm.name.trim() !== extNameOf(cur)) {
        await api(`/api/users/${uid}/display-name`, { method: 'PUT', body: { display_name: extForm.name.trim() } })
      }
      if (String(cur.login_scope || '') !== extForm.login_scope) {
        await api(`/api/users/${uid}/login-scope`, { method: 'PUT', body: { login_scope: extForm.login_scope } })
      }
      toast('已保存', 'ok')
    }
    extOpen.value = false
    await loadExtAccounts()
  } catch (e) { toast(e.message || '保存失败', 'err') }
  finally { extBusy.value = false }
}

async function toggleExtAccount(u) {
  try {
    await api(`/api/users/${u.id}/status`, { method: 'PUT', body: { is_active: u.is_active ? 0 : 1 } })
    await loadExtAccounts()
  } catch (e) { toast(e.message || '操作失败', 'err') }
}

/** 编辑态：改登录名（`PUT /api/users/{uid}/username`，与员工账号同一接口）。 */
async function renameExtAcc() {
  if (extBusy.value || !extEditId.value) return
  const n = extNameEdit.value.trim()
  if (!n) { toast('请填写新的登录账号', 'err'); return }
  if (n.length < 2 || n.length > 32) { toast('登录账号需 2-32 个字符', 'err'); return }
  extBusy.value = true
  try {
    const r = await api(`/api/users/${extEditId.value}/username`, { method: 'PUT', body: { new_username: n } })
    if (r && r.changed === false) { toast('登录账号没有变化', 'ok'); extNameEdit.value = ''; return }
    // 必须点名「下次登录用新账号」—— 否则客户拿旧号登录被拒，会以为密码坏了。
    toast(`登录账号已改为「${n}」— 该客户下次登录请用新账号`, 'ok')
    extNameEdit.value = ''
    await loadExtAccounts()
  } catch (e) { toast(e.message || '修改失败', 'err') }
  finally { extBusy.value = false }
}

/** 编辑态：重置密码（`POST /api/users/{uid}/password`，与员工账号同一接口）。 */
async function resetExtPwd() {
  if (extBusy.value || !extEditId.value) return
  if (!pwdOk(extPwdEdit.value)) { toast('新密码需' + PWD_HINT, 'err'); return }
  extBusy.value = true
  try {
    await api(`/api/users/${extEditId.value}/password`, { method: 'POST', body: { password: extPwdEdit.value } })
    toast('密码已重置 — 请告知该客户新密码', 'ok')
    extPwdEdit.value = ''
  } catch (e) { toast(e.message || '重置失败', 'err') }
  finally { extBusy.value = false }
}

/* v768：「去「预报订单管理 → 报单配置」给该客户配门店」= 上面的 `goReportMapping`。
   原 `goReportConfig` 与它目标完全相同（`/forecast?tab=config` + replace），
   只多一道 canSee —— 两个副本同时存在，早晚有一处改漏。已删，调用点统一。 */

/* ---- v266 兼任角色（角色可叠加）---------------------------------------------
   三个小工具，判据与后端 `core.user_roles()` 完全同源（都容错中英文分隔符），
   不在这里另写一套「什么算合法角色」—— 那正是漂移源。 */
function extraRolesOf(e) {
  return String((e && e.account_roles) || '')
    .split(/[,，、;；]/).map(s => s.trim())
    .filter(r => r && r !== (e && e.account_role))
}
/** 点选 / 取消一个兼任角色。 */
function toggleExtraRole(v) {
  const i = accRolesEdit.value.indexOf(v)
  if (i >= 0) accRolesEdit.value.splice(i, 1)
  else accRolesEdit.value.push(v)
}
/** 可选兼任项：排除当前主角色（兼任与主角色相同没有意义）。
 *  ⚠️ v300：`ROLE_OPTIONS` 已是 `computed` ⇒ 这里**必须** `.value`（模板里才自动解包）。 */
const extraRoleOptions = computed(() => ROLE_OPTIONS.value.filter(o => o.value !== accRoleEdit.value))
/** 「有未保存改动」—— 主角色或兼任任一变化即算。原实现只比主角色，加了兼任后会漏判。 */
const accRoleDirty = computed(() => {
  if (!editTarget.value) return false
  const norm = (arr) => arr.slice().sort().join(',')
  const next = norm(accRolesEdit.value.filter(r => r && r !== accRoleEdit.value))
  const cur = norm(extraRolesOf(editTarget.value))
  return accRoleEdit.value !== editTarget.value.account_role || next !== cur
})

/** v290：把角色编辑态同步到某个员工对象上（保存成功后调用，让 accRoleDirty 归零）。 */
function syncRoleEdit(e) {
  const src = e || {}
  accRoleEdit.value = src.account_role || 'staff'
  accRolesEdit.value = String(src.account_roles || '')
    .split(/[,，、;；]/).map(s => s.trim()).filter(Boolean)
  // v307 登录范围：库里有值 ⇒ 用它（**手工值优先**）；库里为空 ⇒ 按角色默认（存量账号）。
  // v312：这里的"角色默认"改走 `roleEndScope`（本租户在权限页配的端），而不是出厂常量。
  const cur = String(src.account_login_scope || '').trim()
  accScopeEdit.value = cur || roleEndScope(accRoleEdit.value)
  accScopeBase.value = accScopeEdit.value
}

/* v307 判脏：与「打开弹窗时的原值」比，而不是与后端值比 ——
   saveAll 提交成功后 `editTarget` 会被刷新（那是**库里的值**），若拿它当基准，
   刚存进去的这一项会被误判成"仍在修改"（界面上「有未保存的改动」标签不消失）。
   v382 合并保存后这条更关键：合并流程走完会统一刷新一次，基准必须是"打开弹窗时的原值"。 */
const accScopeDirty = computed(() => accScopeEdit.value !== accScopeBase.value)

/* v382（2026-10-06）：由「独立保存按钮的处理函数」降级为 **saveAll 里的一个写库步骤**。
   不再自管 `accBusy`（并发由唯一入口 saveAll 挡）、不再自报成功 toast（由 saveAll 汇总一条）、
   **也不再自己刷新 + `syncRoleEdit`**。
   🔴 最后这条是合并保存必须改的关键点（已实测推演）：
      原实现保存完会 `syncRoleEdit(fresh)`，那会把 `accScopeEdit` / `accScopeBase` 一起
      重写成**库里的值**。合并后若先存角色、再存端，这一步就会把**用户刚改的端**悄悄抹掉
      （编辑态被覆盖、`accScopeDirty` 归零 ⇒ 后面判"没改动"直接跳过，改动静默消失）。
      ⇒ 写库步骤一律**只用传入的快照值**，刷新统一由 saveAll 在最后做一次。 */
async function saveAccScopeCore(scope) {
  const t = editTarget.value
  if (!t || !t.account_user_id) return { ok: false }
  try {
    await api(`/api/users/${t.account_user_id}/login-scope`, {
      method: 'PUT',
      body: { login_scope: scope },
    })
    // 🔴 v385（2026-10-06）修：**必须返回 `{ok}`，不能返回裸布尔**。
    //    v382 把本函数降级成 saveAll 的写库步骤时，调用点写的是 `if (!r3.ok) return`
    //    —— 而这里返回的是 `true`/`false` ⇒ `r3.ok` 恒为 `undefined` ⇒ `!undefined` 恒真
    //    ⇒ **saveAll 在写完可登录端后必然提前返回**，后面的"刷新 + 成功提示 + 关窗"全被跳过。
    //    现象：只改「可登录端」再点保存 ⇒ 库里**真的改了**，但界面不刷新、不弹任何提示、
    //    窗口也不关，而且脏标签还在 ⇒ 用户以为没保存，再点、再点……
    //    教训同族：**两个兄弟函数（saveAccRoleCore 返回 `{ok}`）的返回形状必须一致**，
    //    不一致时"写错了也不会报错"，只是静默走另一条分支。
    return { ok: true }
  } catch (e) {
    // 后端对"改自己"会 400（把自己锁在门外）⇒ 如实转达，别吞掉。
    toast(e.message || '可登录端保存失败', 'err')
    return { ok: false }
  }
}

/* ---- v312：角色端政策 ↔ 账号实际端的**差异提示与一键对齐** ----------------------
   需求原话（老板）：「在设置中为角色配置权限后…该员工只有小程序权限」。
   功能权限那条**本来就是继承**（员工没有自己的模块权限）；端这条是**两层**：
     · 角色政策（`role_end`，在「档案管理 › 组织相关 › 角色权限」配）—— 决定**新建账号**的默认值；
     · 账号事实（`users.login_scope`）—— 建号后仍可单独改（v307 的"保留手动开通"）。
   ⇒ 改角色政策时**不动已有账号**。但必须让老板**看得见**这个差异，所以有下面这一对。 */
/** 当前所选角色在「档案管理 › 组织相关 › 角色权限」里配的默认端。 */
const accScopeDefault = computed(() => roleEndScope(accRoleEdit.value))
/** 这个账号的端 ≠ 它角色的默认端。
 *  🔴 **只用来提示，绝不自动改**：自动对齐会把"当初特意给某人开过网页端"的账号
 *     在下一次动角色时静默收窄回小程序 —— 那正是"用户被自己锁在门外"那一族。 */
const accScopeMismatch = computed(() => {
  const cur = String(accScopeEdit.value || '')
  return !!cur && cur !== accScopeDefault.value
})
/** 一键把账号的端对齐到角色默认（走与手动保存**同一个端点**，不另开写路径）。 */
async function alignAccScope() {
  if (accBusy.value || !editTarget.value || !editTarget.value.account_user_id) return
  const want = accScopeDefault.value
  if (!confirm('把这个账号的「可登录端」改成角色「' + roleDisplay(accRoleEdit.value) + '」的默认值：' + loginScopeLabel(want) + '？')) return
  accBusy.value = true
  try {
    await api(`/api/users/${editTarget.value.account_user_id}/login-scope`, {
      method: 'PUT',
      body: { login_scope: want },
    })
    toast('已按角色对齐', 'ok')
    await loadEmployees()
    const fresh = employees.value.find(x => x.id === (editTarget.value && editTarget.value.id))
    if (fresh) { editTarget.value = fresh; syncRoleEdit(fresh) }
  } catch (e) {
    // 后端对"改自己"会 400（把自己锁在门外 = 自杀操作）⇒ 如实转达，别吞掉。
    toast(e.message || '操作失败', 'err')
  } finally { accBusy.value = false }
}

/* ==== v290（2026-09-27）「未保存改动」的统一判据 ==============================
   为什么要有这一组：这个弹窗里的改动落在**两套端点**上（人事档案 `/api/employees/*` 与
   登录账号 `/api/users/*`，字段零交集 —— 端点这层仍然不合并，各写各的）；
   但原先**任何一处保存成功都会关掉整个弹窗**，于是"先改 A、再改 B、只点了一个保存"
   ⇒ 另一处随关窗**无声消失**（零提示、零报错，比 v289 那个"至少还报错"的缺陷更隐蔽）。
   v290 先治了这个：① 保存成功不再一律关窗 ② 关窗前统一问一句 —— 就是下面的 tryCloseEdit。
   🔴 **v382（2026-10-06）又往前走了一步**：三个保存按钮并成一个「保存」（见 saveAll），
      ⇒ "点漏一个"这个错误路径从根上没有了。但**这组判据一条都不能删**：
      `tryCloseEdit` 仍要拦住"改了却没保存就点取消/✕/遮罩"（例如只改了「改登录名」那个
      独立动作、或改了档案没点保存），而 `accAnyDirty` 还负责 saveAll 之后判断
      "账号区是不是还有没提交的独立动作"。⇒ 合并的是**按钮**，不是**判据**。
   ⚠️ 判据只在**这里**写一份，不要在各个按钮里再抄一遍（本项目三次栽在"规则抄多份"）。 */
const formDirty = computed(() => JSON.stringify(editForm) !== formSnap.value)
const accAnyDirty = computed(() =>
  accRoleDirty.value || nameDirty.value || String(accPwdEdit.value || '').length > 0
  || accScopeDirty.value
)
const anyDirty = computed(() => formDirty.value || accAnyDirty.value)

/* v385（2026-10-06）：新建态「要不要顺手把账号也开出来」的**唯一判据**。
   🔴 按钮文案（`footerBtnLabel`）与 `saveAll` 的提交动作**共用这一个** ——
      分成两份就会出现"按钮写着『创建并开通账号』、实际只建了档案"，
      文案与行为不符就是对用户撒谎（本页栽过的同族问题已经不止一次）。
   判据三项缺一不可：
     · `isCreate`  —— 只有新建态才谈得上"一次提交"；编辑态走 v382 的「保存」；
     · `canDo('data','create')` —— 开账号走的是员工数据接口，与建档案的 `hr` 是**两个权限轴**，
       没有它就没有开账号的入口（模板里那块表单也会整块收起）；
     · 登录名非空 —— 账号选填：留空即"只建档案"。 */
const accDraftWanted = computed(() =>
  isCreate.value && canDo('data', 'create') && !!accForm2.username.trim()
)
/** 右下角按钮的文案。**它叫什么是承诺**，必须与 accDraftWanted 同源。 */
const footerBtnLabel = computed(() =>
  !isCreate.value ? '保存' : (accDraftWanted.value ? '创建并开通账号' : '创建员工')
)

/** 关闭编辑弹窗的**唯一入口**（遮罩 / ✕ / 取消 三处都走它，别再直接写 editOpen=false）。 */
async function tryCloseEdit() {
  if (anyDirty.value) {
    const what = [formDirty.value ? '人事档案' : '', accAnyDirty.value ? '登录账号' : '']
      .filter(Boolean).join('和')
    const nm = (editTarget.value && editTarget.value.name) || ''
    if (!await confirm(`「${nm}」的${what}还有未保存的改动。\n\n关闭后这些改动会丢失，确定关闭吗？`)) return
  }
  editOpen.value = false
}

/* v382：同 saveAccScopeCore —— 降级为 saveAll 的写库步骤（主角色 + 兼任角色一起提交）。
   入参 `role` / `roles` 是**调用方抄好的快照值**：不能在这里读 `accRoleEdit`，
   因为 saveAll 前一步的刷新可能已经把它覆盖掉（见 saveAccScopeCore 的注释）。
   入参 `askDrift` = 角色变了、但账号的端与角色默认不一致时，要不要**当场问一句**。
   🔴 合并保存后可能出现"用户自己改了端 + 也改了角色"：这时**用户的显式选择优先**，
      saveAll 会传 `askDrift=false` 跳过询问 —— 否则"按新角色对齐"会把他刚选的端覆盖掉。
   返回 `{ok, scopeHandled}`：`scopeHandled=true` 表示这次已顺手把端写进库了，
   saveAll 的第三步就不必再写一遍。 */
async function saveAccRoleCore(role, roles, askDrift) {
  const t = editTarget.value
  if (!t || !t.account_user_id) return { ok: false, scopeHandled: false }
  const uid = t.account_user_id
  try {
    const r = await api(`/api/users/${uid}/role`, {
      method: 'PUT',
      body: { role, roles },
    })

    // v328 G1：**角色换了，登录范围不会跟着换** —— 账号的"能从哪儿登录"是既成事实，
    //   后端刻意不自动改（有人可能兼任两职、就是要两端）。但**不说就是坑**：
    //   把「导购（仅网页端）」改成「业务员（仅小程序）」后，这个人照样能登网页端，
    //   与角色政策相悖，而界面上一声不吭 ⇒ 老板根本不知道有这回事。
    //   ⇒ 后端返回 `scope_drift` ⇒ 这里当场问一句，让老板自己点头。
    if (askDrift && r && r.scope_drift && r.default_login_scope) {
      const nm = t.name || '该员工'
      const want = loginScopeLabel(r.default_login_scope)
      const now = loginScopeLabel(r.login_scope)
      const yes = await confirm(
        `「${nm}」的角色已改为「${roleDisplay(role)}」，` +
        `但他现在能登录的范围还是 ${now}（新角色的默认是 ${want}）。\n\n` +
        `要按新角色对齐成 ${want} 吗？`
      )
      if (yes) {
        try {
          await api(`/api/users/${uid}/login-scope`, {
            method: 'PUT',
            body: { login_scope: r.default_login_scope },
          })
          toast('已按新角色对齐登录范围', 'ok')
          return { ok: true, scopeHandled: true }
        } catch (e2) {
          // 后端对"改自己"会 400（把自己锁在门外）⇒ 如实转达，别吞掉。
          toast(e2.message || '登录范围未改动', 'err')
          // ⚠️ 对齐失败也返回 handled=false：交给第三步按**用户原本选的值**再试一次 ——
          //    否则"对齐失败"会连带把他本来就想选的端一起丢掉。
        }
      }
    }
    return { ok: true, scopeHandled: false }
  } catch (e) {
    toast(e.message || '角色保存失败', 'err')
    return { ok: false, scopeHandled: false }
  }
}

/* ==== v382（2026-10-06）**合并保存** ==============================================
   老板要求：把「保存角色」「保存」「保存基本信息」三个按钮合并成一个「保存」。
   背景：这三处原本是**三套端点 + 三个按钮、各自独立保存**。v290 还专门给卡片画了边框
   来表达"保存边界到哪儿为止" —— 可那设计本身反直觉：用户改完档案顺手改角色、只点了
   其中一个保存 ⇒ 那处改动随关窗**静默消失**（v290 只把它从"必丢"降级成"关窗前问一句"）。
   ⇒ 现在弹窗右下角是**全窗口唯一保存入口**，一次提交全部改动。

   🔴 三条必须守住的：
     ① **顺序固定**：基本信息 → 角色/兼任 → 可登录端。基本信息放最前，是因为新建时
        必须先有员工档案（后两步依赖 `account_user_id`，新建态根本没有账号）。
     ② **只用快照值**：两个账号步骤的编辑态会被彼此的 `syncRoleEdit(fresh)` 覆盖
        （详见 saveAccScopeCore 的注释）⇒ 进函数**前**先把要存的值抄下来，步骤内部不许读编辑态。
     ③ **刷新只做一次**：全部写完统一 `loadEmployees()` + 刷新 `editTarget` + `syncRoleEdit`；
        中间不刷新 —— 否则前一步的刷新会覆盖后一步还没用到的编辑态。

   🔴 **失败即停**：任一步失败就不再往下（后面多半也会失败），**不关窗**、报错、保留现场 ——
      宁可让用户看见"只存了一半"，也不能关窗假装全成功。

   ==== v385（2026-10-06）**新建态一次提交** =====================================
   老板要求照舟谱的做法：新建员工 / 选角色 / 开账号**一屏一次完成**，不要分两步。
   ⇒ 新建态的第 ① 步之后**就地接着开账号**（`r1.created` 分支），账号那几项留空则跳过。
   🔴 为什么不是"真原子"：员工档案在**租户库** `hr_employees`、账号在**平台主库** `users`
      —— 跨两个库，SQLite 没有分布式事务 ⇒ 第 2 步可能失败。
      所以失败路径必须**存在且可自愈**（见 r1.created 分支里的两件事）。 */
async function saveAll() {
  if (accBusy.value) return
  // 🔴 v385：新建态的"顺手开账号"要**先校验、再落库**。
  //    顺序反过来（先建档案、再发现密码不合规）就会留下"档案已建、账号没开成"的半成品 ——
  //    能提前发现的问题不该留到写库之后。判据与 `footerBtnLabel` 同源（`accDraftWanted`）。
  const wantAcc = accDraftWanted.value
  if (wantAcc && !pwdOk(accForm2.password)) { toast('初始密码需' + PWD_HINT, 'err'); return }
  accBusy.value = true
  try {
    const t = editTarget.value
    const hasAcc = !!(t && t.has_account && t.account_user_id)
    // 只有"已开通账号 + 有 data/update 权限"才谈得上后面两步
    // （没权限时那几行控件已被 v-if 收起来，这里再判一次是防止脏标记残留时误发请求）
    const canAcc = hasAcc && canDo('data', 'update')
    // ② 快照：必须在第一次写库**之前**抄，写库后编辑态就可能被刷新覆盖
    const snap = {
      role: accRoleEdit.value,
      roles: accRolesEdit.value.filter(r => r && r !== accRoleEdit.value),
      scope: accScopeEdit.value,
      roleDirty: accRoleDirty.value,
      scopeDirty: accScopeDirty.value,
    }
    // v385：**账号草稿**也要抄一份 —— `saveEmployeeCore` 新建成功后会 `openEdit(fresh)`，
    //   而 `openEdit` → `resetEditForm` 会把账号区清成"刚打开弹窗时该有的初值"
    //   （登录名/密码清空、角色落回 staff）。用户刚在这一屏填的东西必须活到第 2 步，
    //   否则等于让他在同一个弹窗里重敲一遍 —— 那正是"合并成一屏"要消灭的东西。
    const accSnap = {
      username: accForm2.username, password: accForm2.password,
      role: accForm2.role, login_scope: accForm2.login_scope,
      scopeTouched: accScopeTouched.value,
    }
    // ① 人事档案（含新建）
    const r1 = await saveEmployeeCore()
    if (!r1.ok) return
    if (r1.created) {
      // 🔴 v385：**新建成功 ⇒ 就地接着把账号开出来**（用户填了才开）。
      //    这就是老板要的"一个界面完成"—— 从前到这一句就结束了，用户得自己再点一次开通。
      // 🔴 失败路径必须可自愈（跨库无事务，详见函数头）：
      //      ① 把刚填的账号草稿**恢复**回去 —— 否则用户要重敲登录名和密码；
      //      ② **不关窗**：此刻界面已切到「未开通账号」态，同一块表单 + 「开通账号」按钮
      //         就在眼前，用户改掉原因（如登录名撞车）再点一次即可，不必重走任何流程。
      if (wantAcc) {
        Object.assign(accForm2, accSnap)
        accScopeTouched.value = accSnap.scopeTouched
        const r2 = await createAccountCore(editTarget.value)
        if (!r2.ok) {
          toast('员工档案已建好，但登录账号没开成：' + r2.detail + '。请在下方改好后点「开通账号」', 'err')
          return
        }
        toast(r2.listMissed
          ? '员工已创建、账号已开通，但列表未刷到该员工，请点「刷新」查看'
          : '员工已创建，登录账号已开通', r2.listMissed ? 'warn' : 'ok')
      }
      return              // 新建成功 ⇒ 弹窗已切编辑态，本轮到此为止
    }
    // ② 角色 / 兼任
    let scopeHandled = false
    if (canAcc && snap.roleDirty) {
      // 用户自己改了端 ⇒ 不问"要不要按新角色对齐"（那会把他显式选的端覆盖掉）
      const r2 = await saveAccRoleCore(snap.role, snap.roles, !snap.scopeDirty)
      if (!r2.ok) return
      scopeHandled = r2.scopeHandled
    }
    // ③ 可登录端（若上一步已按新角色对齐写入过，就不重复写一遍）
    if (canAcc && snap.scopeDirty && !scopeHandled) {
      const r3 = await saveAccScopeCore(snap.scope)
      if (!r3.ok) return
    }
    // 三步都过 ⇒ 刷新一次，让摘要行 / 脏标签 / 编辑态都对齐到库里的最新值
    await loadEmployees()
    const fresh = employees.value.find(x => x.id === (t && t.id))
    if (fresh) { editTarget.value = fresh; syncRoleEdit(fresh) }
    // v518：保存成功后把脏检查基线对齐到刚存下的值 —— 否则「有未保存的改动」标记
    // 在保存成功后依然亮着（editForm 不经 resetEditForm 刷新、formSnap 还是打开
    // 弹窗时的旧基线），误导用户反复保存。放在 pending 检查之前：人事档案这半段
    // 确实已落库，不该再算「未保存」。
    snapshotForm()

    // 「改登录名」「重置密码」是**独立动作**（各有自己的按钮与提交时机），不在本次合并范围内。
    // 若它们有没提交的内容，就别把窗关掉 —— 关了同样静默丢。
    const pending = nameDirty.value || String(accPwdEdit.value || '').length > 0
    if (pending) {
      toast('已保存；「改登录名 / 重置密码」里还有没提交的内容', 'warn')
      return
    }
    if (!r1.renameError) {
      const didAcc = canAcc && (snap.roleDirty || snap.scopeDirty)
      toast(r1.renamed > 0
        ? '已保存（登录账号名称已同步）'
        : (didAcc ? '已保存（含登录账号设置）' : '已保存'), 'ok')
    }
    editOpen.value = false
    // v990：全屏态保存成功后必须回列表 —— 否则 editOpen=false 但 URL 还停在
    // /employees/:id/edit，watch(route.path) 不会触发，页面变成空白编辑壳。
    if (isFullPage.value) router.push('/archive/employees')
  } finally { accBusy.value = false }
}

/* v288（2026-09-27）改登录账号名。
   打开时**预填当前账号名** —— 改名往往是"改几个字"（如 liushantao → liushantao2），
   空白输入框会让人重敲一遍，还容易打错成另一个已存在的名字。 */
function openRename() {
  accNameEdit.value = (editTarget.value && editTarget.value.account_username) || ''
  showRename.value = true
}

/** v290：点「改登录名」展开（顺带预填当前账号名）、再点即收起。
    抽成函数是因为模板里原来写死的是 `showRename = false`（只能收、不能开）。 */
function toggleRename() {
  if (showRename.value) { showRename.value = false; return }
  openRename()
}

async function renameAcc() {
  if (accBusy.value || !editTarget.value || !editTarget.value.account_user_id) return
  const n = accNameEdit.value.trim()
  if (!n) { toast('请填写新的登录账号', 'err'); return }
  // 与后端 `core.validate_username` 同一口径（2..32）。前端这一层只为"不用等一个来回"，
  // **不是**判据本身 —— 真正的门禁在后端（且 admin 一类保留名由后端拒）。
  if (n.length < 2 || n.length > 32) { toast('登录账号需 2-32 个字符', 'err'); return }
  accBusy.value = true
  try {
    const r = await api(`/api/users/${editTarget.value.account_user_id}/username`, {
      method: 'PUT',
      body: { new_username: n },
    })
    if (r && r.changed === false) { toast('登录账号没有变化', 'ok'); showRename.value = false; return }
    // 🔴 必须点名「下次登录用新账号」—— 否则员工拿旧账号登录被拒，会以为是密码坏了。
    toast(`登录账号已改为「${n}」— 该员工下次登录请用新账号`, 'ok')
    showRename.value = false
    accNameEdit.value = ''
    // v290（2026-09-27）：同 saveAccRole —— **不关窗**。
    //    关窗会连带丢掉「人事档案」那边还没保存的改动，而用户完全看不出来。
    await loadEmployees()
    const fresh = employees.value.find(x => x.id === (editTarget.value && editTarget.value.id))
    if (fresh) editTarget.value = fresh
  } catch (e) { toast(e.message || '修改失败', 'err') }
  finally { accBusy.value = false }
}

// 重置已有账号的密码
async function resetAccPwd() {
  if (accBusy.value || !editTarget.value || !editTarget.value.account_user_id) return
  const p = accPwdEdit.value
  // 🔴 v289（2026-09-27）：**先把规则说清楚，再提交**。
  //    以前这里直接 POST：输 4 位就被后端打回「密码至少需要8位」，而那个输入框当时写的下限
  //    正是 4 位 ⇒ 老板照提示填却被拒，看起来像系统坏了。现在前端按同一口径先挡一道，
  //    提示语与 placeholder 是**同一句话**（PWD_HINT）。判据仍在后端，这里只挡明显不合格的。
  if (!pwdOk(p)) { toast('密码需' + PWD_HINT, 'err'); return }
  accBusy.value = true
  try {
    await api(`/api/users/${editTarget.value.account_user_id}/password`, { method: 'POST', body: { password: p } })
    toast('密码已重置', 'ok')
    showReset.value = false
    accPwdEdit.value = ''
  } catch (e) { toast(e.message || '重置失败', 'err') }
  finally { accBusy.value = false }
}

// Q29（2026-09-19）生成「忘记密码」一次性重置码。
// 员工拿这个码在小程序「忘记密码」页自己设新密码 —— 管理员不清楚员工最终密码，
// 与上面的 resetAccPwd（管理员直接指定明文）相比责任边界更清楚。
async function issueResetCode() {
  if (accBusy.value || !editTarget.value || !editTarget.value.account_user_id) return
  accBusy.value = true
  try {
    const d = await api(`/api/users/${editTarget.value.account_user_id}/reset-code`, { method: 'POST', body: {} })
    resetCode.value = d.code || ''
    resetCodeExp.value = d.expires_at || ''
    toast('重置码已生成，请线下发给本人', 'ok')
  } catch (e) { toast(e.message || '生成重置码失败', 'err') }
  finally { accBusy.value = false }
}

async function copyResetCode() {
  if (!resetCode.value) return
  try {
    await navigator.clipboard.writeText(resetCode.value)
    toast('已复制重置码', 'ok')
  } catch (e) {
    // 非 HTTPS 或未授权剪贴板时 clipboard API 会拒绝 —— 退回让用户手抄
    toast('复制失败，请手动记录：' + resetCode.value, 'err')
  }
}

// 启用 / 禁用已有账号
async function toggleAccStatus() {
  if (accBusy.value || !editTarget.value || !editTarget.value.account_user_id) return
  const next = editTarget.value.account_active ? 0 : 1
  accBusy.value = true
  try {
    await api(`/api/users/${editTarget.value.account_user_id}/status`, { method: 'PUT', body: { is_active: next } })
    toast(next ? '账号已启用' : '账号已禁用', 'ok')
    // v290（2026-09-27）：同 saveAccRole —— 不关窗（关窗会吃掉档案区未保存的改动）。
    await loadEmployees()
    const fresh = employees.value.find(x => x.id === (editTarget.value && editTarget.value.id))
    if (fresh) editTarget.value = fresh
  } catch (e) { toast(e.message || '操作失败', 'err') }
  finally { accBusy.value = false }
}
/* ---- Excel 导入 ---- */
const invFile = ref(null)
const invFileName = ref('')
const invResult = ref(null)
/* v178 列映射确认：先识别、你看一眼再导入（此前识别结果被直接执行，改不了）。 */
const impStep = ref('pick')
const impSuggestions = ref([])
const impFieldOptions = ref([])
const impMapping = ref({})
/* v303：映射记忆提示 + 「跳过已存在的记录」开关。员工按工号/姓名去重 —— 默认打开。 */
const impMemory = ref(null)
const impInc = ref(true)

function onInvFile(ev) {
  const f = ev.target.files[0] || null
  if (f && !/\.(xlsx|xls)$/i.test(f.name)) {
    toast('仅支持 Excel 文件（.xlsx / .xls），请用 Excel 另存后再上传', 'err')
    ev.target.value = ''
    return
  }
  invFile.value = f
  invFileName.value = f?.name || ''
  invResult.value = null
  impMemory.value = null
  impStep.value = 'pick'
}
async function downloadEmpTemplate() {
  try {
    const t = await importApi.template('employees')
    const csv = '﻿' + t.columns.join(',') + '\n'
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = '员工导入模板.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  } catch (e) { toast(e.message || '模板下载失败', 'err') }
}
/* 第一步：只识别，不落库。 */
async function previewEmployees() {
  if (!invFile.value) return
  importing.value = true
  try {
    const prev = await importApi.preview(invFile.value, 'employees')
    impSuggestions.value = prev.suggestions || []
    impFieldOptions.value = prev.field_options || []
    impMemory.value = prev.remembered || null
    if (!impSuggestions.value.length) { toast('没读到任何列，请检查文件', 'err'); return }
    const m = {}
    for (const s of impSuggestions.value) if (s.suggested_field) m[s.index] = s.suggested_field
    impMapping.value = m
    impStep.value = 'map'
  } catch (e) { toast(e.message || '文件解析失败', 'err') }
  finally { importing.value = false }
}
/* 第二步：按确认过的映射执行。 */
async function doImportEmployees() {
  if (!invFile.value) return
  importing.value = true
  try {
    const r = await importApi.execute(invFile.value, 'employees', impMapping.value,
                                      impInc.value ? { mode: 'incremental' } : {})
    invResult.value = r
    impStep.value = 'pick'
    toast(`导入完成：成功 ${r.results?.success || 0} 条`, r.results?.errors?.length ? 'warn' : 'ok')
    loadEmployees()
  } catch (e) { toast(e.message || '导入失败', 'err') }
  finally { importing.value = false }
}

/* ══ v686：业务员部门（账号级配置）═════════════════════════════════════════════
   数据源与进销存建单页**同源**：`GET /api/users`（主库 `users`，含 `department_id`）
   + `GET /api/departments`（当前租户 `departments`，`is_active=1`）。
   🔴 `api()` 只解一层（`client.js` 已 `return data.data ?? data`）⇒ `/api/users`
      返回的 `{success,data,total}` 到这里**已经是数组**，再写 `r.data` 恒为空。
   🔴 保存失败必须把下拉**退回旧值**：界面显示成功而库里没改，是本仓库最贵的一类缺陷
      （用户以为配好了，开单时部门永远带不出来）。 */
const hdUsers = ref([])
const hdDepts = ref([])
const hdLoading = ref(false)
const hdSaving = ref(0)

async function loadHandlerDepts () {
  hdLoading.value = true
  try {
    const [us, ds] = await Promise.all([
      api('/api/users', { silent401: true }),
      api('/api/departments', { silent401: true }),
    ])
    hdUsers.value = Array.isArray(us) ? us : []
    hdDepts.value = Array.isArray(ds) ? ds : []
  } catch (e) {
    /* 无权限（admin/boss 才有 /api/users）⇒ 当成"没有账号"安静降级。
       ⚠️ 不能弹错：这张卡对非管理员本来就该消失（外层 `canDo` 已挡一道）。 */
    hdUsers.value = []
    hdDepts.value = []
  } finally {
    hdLoading.value = false
  }
}

async function saveHandlerDept (u, ev) {
  const did = Number((ev && ev.target && ev.target.value) || 0)
  const prev = Number(u.department_id || 0)
  if (did === prev) return
  hdSaving.value = u.id
  try {
    await api(`/api/users/${u.id}/department`, { method: 'PUT', body: { department_id: did } })
    u.department_id = did
    const d = hdDepts.value.find(x => Number(x.id) === did)
    toast(did
      ? `已把「${u.display_name || u.username}」的部门设为${d ? d.name : ''}`
      : `已清空「${u.display_name || u.username}」的部门`, 'success')
  } catch (e) {
    /* 回滚控件显示：用户的手势已经把下拉挪到新值，后端失败时界面必须退回去。 */
    if (ev && ev.target) ev.target.value = String(prev)
    toast(e.message || '部门保存失败', 'error')
  } finally {
    hdSaving.value = 0
  }
}

onMounted(() => {
  loadEmployees()
  loadRoleCatalog()  // v300：角色下拉的动态值域（403/失败静默降级为内置 8 项，见函数注释）
  probeConnectors()
  loadExtAccounts()  // v308：外部客户账号（失败静默 —— 无权限就当"没有"，不打断整页）
  loadHandlerDepts()  // v686：业务员部门（同上：无权限就当"没有"）
  // v990：深链 /archive/employees/new|/id/edit 直达时填表。
  // 列表先加载（loadEmployees 异步），syncFormFromRoute 在找不到目标时会自己回源。
  syncFormFromRoute()
})

/* v990：路由 path 变化（列表按钮 push 进来 / 标签栏切换 / 浏览器前进后退）时同步填表。
   🔴 只认编辑路由：回到 /archive/employees 列表页时收起编辑壳，避免残留。 */
watch(() => route.path, (p) => {
  if (isFullPage.value) syncFormFromRoute()
  else if (editOpen.value) editOpen.value = false
})

/** 全屏态的「返回列表」：先走原 tryCloseEdit（含未保存 confirm），确认关闭后才 push 回列表。
 *  非全屏态保持原行为（就地关弹窗）。这样把"要不要提示"的判据留在 tryCloseEdit 一处，
 *  不复制第二份（本项目三次栽在"规则抄多份"）。 */
async function goBackToList() {
  if (!isFullPage.value) { await tryCloseEdit(); return }
  await tryCloseEdit()
  if (!editOpen.value) router.push('/archive/employees')
}

/* v990：浏览器后退 / 标签栏切走 / 深链跳出编辑页时的未保存拦截。
   ⚠️ 与 Modal 右上角箭头（走 goBackToList → tryCloseEdit）是两条独立路径：
   这里必须单独问一次，否则"点标签栏/按后退"会静默丢改动。
   判据复用 anyDirty（页面唯一脏检查源），不另写一份。 */
onBeforeRouteLeave((_to, _from, next) => {
  if (!isFullPage.value || !editOpen.value || !anyDirty.value) { next(); return }
  const nm = (editTarget.value && editTarget.value.name) || ''
  confirm(`「${nm}」还有未保存的改动，确定离开吗？`).then(ok => {
    if (ok) editOpen.value = false
    next(ok)
  })
})
</script>

<style scoped>
.sync-wrap{display:flex;align-items:center;gap:var(--sp-2);flex-shrink:0}
.sync-state{font-size:var(--fs-sm);padding:3px var(--sp-h10);border-radius:var(--radius-sm);background:var(--bg2);color:var(--t3);white-space:nowrap}
.sync-state.linked{background:rgba(var(--suc-rgb),.12);color:var(--suc)}
.sync-state.unlinked{background:rgba(var(--war-rgb),.12);color:var(--war)}

.df-panel{padding:var(--sp-5);margin-bottom:var(--sp-4)}
.df-tip{font-size:var(--fs-sm);color:var(--t2);margin:var(--sp-1) 0 var(--sp-4);line-height:var(--lh-normal)}
/* v686：业务员部门表里的下拉 —— 表格行内控件必须矮。
   🔴 用全局 `.input` 的原高（40px）会把整行顶到 40+，表格瞬间变稀疏；
      这里收到 26px（与 .btn-row-ic 同档），行高由它决定，不再被文本撑。 */
.hd-sel{height:26px;line-height:24px;padding:0 var(--sp-h6);font-size:var(--fs-sm);min-width:120px}
.df-tip code{background:var(--bg2);padding:1px var(--sp-h6);border-radius:var(--radius-xs);font-size:var(--fs-sm)}
/* v312：角色默认端的出处说明 / 内联小按钮 / 「与角色配置不一致」提示条 */
.df-scope-src{margin:0 0 var(--sp-3)}
.df-mini-lnk{border:none;background:none;color:var(--p-ink);cursor:pointer;font-size:var(--fs-sm);padding:0 var(--sp-h2);text-decoration:underline}
.df-mini-lnk:hover{color:var(--p-ink)}
.df-mismatch{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap;margin:var(--sp-h2) 0 var(--sp-h10);padding:7px var(--sp-h10);border-radius:var(--radius-md);background:var(--bg3)}
.df-mismatch-tag{font-size:var(--fs-sm);font-weight:600;padding:1px var(--sp-2);border-radius:var(--radius-pill);background:rgba(234,179,8,.18);color:var(--t1);border:1px solid rgba(234,179,8,.5);flex-shrink:0}
.df-mismatch-txt{font-size:var(--fs-sm);color:var(--t2);line-height:var(--lh-normal);min-width:0;flex:1 1 240px}
.df-warn{color:var(--war);background:rgba(var(--war-rgb),.08);padding:var(--sp-2) var(--sp-3);border-radius:var(--radius-sm);font-size:var(--fs-sm)}

.df-ph{display:flex;align-items:center;justify-content:space-between;gap:var(--sp-h10);flex-wrap:wrap}
.df-ph-right{display:flex;align-items:center;gap:var(--sp-h10)}
.df-no{display:inline-block;margin-left:var(--sp-h6);font-size:var(--fs-xs);color:var(--t3)}
/* v706：`.df-edit-in` 已删 —— 全页模板**零引用**（死 CSS：改它不会产生任何效果，
   却会让后来人以为「表单输入框宽度在这里调」，是典型的误导性冗余）。 */
.df-ops{white-space:nowrap}
.df-ops .btn{margin-left:var(--sp-h6)}

.df-import-row{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
/* v178 列映射确认步：表格 + 底部「返回/确认导入」 */
.df-map{margin-top:var(--sp-3);display:flex;flex-direction:column;gap:var(--sp-h10)}
.df-file-btn{position:relative;overflow:hidden}
.df-fname{font-size:var(--fs-sm);color:var(--t2)}
/* v303：`.df-result / .df-errs / .df-err` 已随模板删除（结果展示改由共用的
   `ImportReceipt.vue` 负责，它自带样式）。本页不再有 `class="df-result"` 的元素。 */

/* 账号/门店 */
/* v294：个人仓（有仓 = 可用色标出，未设 = 弱化 —— 后者是需要老板去补的状态） */
/* v381：`.df-wh`（个人仓行内标签）已随列表列删除。 */
/* v706：`.df-muted` 已删 —— 同上，模板零引用的死 CSS。 */
/* v717：9 个角色的**前景色**全部改走 --role-txt-* 令牌（浅/深两套已按各自底实测过）。
   原先写的是 Tailwind 500 系亮色，对各自的 rgba(.14) 浅底只有 1.93~3.75:1，
   主管（靛）3.75、导购（紫）3.33 —— 评审 P0 §1.2 点名项。底色一律不动。 */
.df-role{display:inline-block;font-size:var(--fs-xs);padding:1px 7px;border-radius:var(--radius-xs);margin-left:var(--sp-h6);background:rgba(var(--teal-rgb,14,165,164),.14);color:var(--role-txt-staff);white-space:nowrap}
.df-role.r-admin{background:rgba(239,68,68,.14);color:var(--role-txt-admin)}
.df-role.r-boss{background:rgba(234,88,12,.14);color:var(--role-txt-boss)}
.df-role.r-accountant{background:rgba(59,130,246,.14);color:var(--role-txt-accountant)}
.df-role.r-sales{background:rgba(16,185,129,.14);color:var(--role-txt-sales)}
.df-role.r-guide{background:rgba(168,85,247,.14);color:var(--role-txt-guide)}
.df-role.r-driver{background:rgba(245,158,11,.14);color:var(--role-txt-driver)}
.df-role.r-staff{background:rgba(var(--teal-rgb,14,165,164),.14);color:var(--role-txt-staff)}
/* 2026-09-19 补：此前 8 个角色只定义了 7 个色板，r-supervisor 落到基础 .df-role（teal），
   与 r-staff 撞色 —— 主管和其他角色混在一起看不出来。用 indigo 与既有的
   red/orange/blue/emerald/purple/amber 都拉开距离。 */
.df-role.r-supervisor{background:rgba(99,102,241,.14);color:var(--role-txt-supervisor)}
/* v307 分销商：角色表新增的第 9 个角色，**先想好色再上线** —— 不定义就会落回基础
   .df-role（teal）与「员工」撞色，列表里分不出谁是外部客户（2026-09-19 主管踩过同一个坑）。
   用 rose（玫瑰红）与既有 8 色都拉开距离，也暗示"外部 / 需留意"。 */
.df-role.r-distributor{background:rgba(244,63,94,.14);color:var(--role-txt-distributor)}
/* v308 外部客户账号分区：表单单行自适应换行（窄屏自动折行，不横向溢出）。 */
/* v317：外部客户弹窗宽度 —— 比「停用确认」略宽（要放 2 列字段 + 两行说明），
   比「编辑员工」（680px）窄，因为它没有薪酬那一大块。 */
.df-role.stopped{background:var(--st-draft-bg) !important;color:var(--st-draft-txt) !important}
/* v266 兼任角色徽标：用**虚框**而非实底，与主角色实底徽标在视觉上分层
   —— 一眼看出「哪个是这个人的本职、哪个是兼的」。 */
.df-role-extra{background:transparent !important;border:1px dashed rgba(var(--teal-rgb,14,165,164),.55);color:var(--role-txt-staff)}
/* v290：遮罩 .3 → .45。原值太浅，弹窗右侧还能看清整个员工列表，视觉焦点不集中。
   ⚠️ 这只是**对比度**问题，不是层叠问题 —— overlay 980 / modal 990 的层级本来就是对的，
      截图里露出的那块表格是没遮严的页面内容，不是 bug，别往 z-index 上修。 */
/* v691：弹窗骨架（遮罩 / 定位 / 层级 / 圆角 / 三段结构 / 动画）统一由 components/Modal.vue
   提供，本页只保留弹窗内部排版 —— 这些 class 挂在 slot 内元素上，才拿得到本页 scope id。
   ⚠️ 遮罩深浅的历史：v290 把 .3 调到 .45，理由是「太浅时右侧还能看清整个员工列表」。
      统一后取全站值 .4 —— 仍明显深于当初被打回的 .3，v290 的诉求（要能遮住背景）不倒退。 */
/* v706：`.df-field` 与 `.req` 的完整定义**只保留一份**（收在下面「编辑弹窗布局」段）。
   此前 `.df-field` 在这两处被**逐字重复声明**（display/flex-direction/gap/font-size/color 全同），
   `.req` 的 color 也写了两遍 ⇒ 改其中一处，另一处静默接管，是「改了没反应」的温床。
   `.df-body` 的块间距 12px → --sp-5(18px)：它与 .df-edit-body 的 20px 本就是同一个语义
   （弹窗内「块与块之间」），却有两个值，现统一。 */
.df-body{display:flex;flex-direction:column;gap:var(--sp-5)}
/* .df-store-list / .df-store-item 于 2026-09-19 随「分配门店」弹窗一并移除
   （门店配置收敛到「预报订单管理 → 报单配置」）。 */

/* 停用视觉 */
.tbl tbody tr.stopped td{color:var(--t3);background:var(--bg2)}
.stopped-tag{display:inline-block;margin-left:var(--sp-h6);font-size:var(--fs-xs);padding:1px 7px;border-radius:var(--radius-sm);background:var(--st-draft-bg);color:var(--st-draft-txt)}
.btn.danger{color:var(--dan)}
.btn-danger{background:var(--dan-solid);color:#fff;border:none}
.btn-danger:hover{filter:brightness(.95)}

/* 编辑弹窗布局 */
/* v290：600 → 680 —— 两列栅格下每列约 270px 太挤（"薪酬与账户"7 个字段会挤出半行留白）。 */
/* v706：分区 / 栅格 / 字段的间距全部改用间距令牌，消掉原先 6 / 13 / 14 / 18 / 20 五个散值，
   改成**逐级递减**的四级节奏 —— 视觉层次由「间距差」建立，而不是靠多加分割线：
     弹窗块之间          --sp-5 = 18px
     分区内（标题 ↔ 字段） --sp-4 = 14px
     栅格（字段 ↔ 字段）  行 --sp-3 = 12px / 列 --sp-5 = 18px
     字段内（标签 ↔ 控件） --sp-2 = 8px
   ⚠️ 分区内(14) 必须 < 弹窗块间(18)：否则「分区」这一层在视觉上就不复存在，又回到一锅粥。 */
.df-edit-body{display:flex;flex-direction:column;gap:var(--sp-5)}
.df-sec{display:flex;flex-direction:column;gap:var(--sp-4)}
.df-sec-title{font-size:var(--fs-base);font-weight:600;color:var(--t1);padding-left:11px;border-left:3px solid var(--p);line-height:var(--lh-title)}
.df-edit-grid{display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-3) var(--sp-5)}
/* 独占整行：给「身份证号（18 位）/ 客户名称 / 允许登录」这类**明显更长**或**本区唯一**的字段。
   v706 引入 —— 它同时消掉了「奇数个字段 ⇒ 末行留半格空白」的老问题
   （原「薪酬与账户」7 项就是这样，旧注释自己都记着「会挤出半行留白」）。
   窄屏单列时 grid-column:1/-1 自然退化成整行，无需在媒体查询里再覆盖一次。 */
.df-edit-grid .df-field-wide{grid-column:1/-1}
.df-field{display:flex;flex-direction:column;gap:var(--sp-2);font-size:var(--fs-sm);color:var(--t2)}
.df-field .input, .df-field select{width:100%;box-sizing:border-box;height:36px}

/* ---- v706（2026-11-01）：合同到期提示 + 档案附件 ---- */
/* 到期徽标：贴在「合同到期」标签右侧。用**语义色对**（--danger/warn/ok-green 的 -bg 版），
   不自己调 rgba —— 深色模式下这四组是成对定义的，拍数字会在暗色里发灰。 */
.cf-end-tip{font-style:normal;font-size:var(--fs-xs);font-weight:600;margin-left:var(--sp-h6);
  padding:1px var(--sp-h6);border-radius:var(--radius-xs);line-height:var(--lh-normal);white-space:nowrap}
.cf-end-tip.is-expired{color:var(--danger-txt);background:var(--danger-bg)}
.cf-end-tip.is-soon{color:var(--warn-amber);background:var(--warn-amber-bg)}
.cf-end-tip.is-ok{color:var(--ok-green);background:var(--ok-green-bg)}

/* 附件区：与上方栅格之间用一条细分隔线切开 —— 它不是"又一个字段"，是一份清单。
   ⚠️ 不要给这里加 `position:absolute` 之类的浮层化处理：它就在弹窗文档流里，
      弹窗已经自带滚动，做成浮层会脱离栅格、还会在窄屏压住字段。 */
.cf-attach{margin-top:var(--sp-3);padding-top:var(--sp-3);
  border-top:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:var(--sp-2)}
.cf-attach-hd{display:flex;align-items:baseline;gap:var(--sp-2);flex-wrap:wrap}
.cf-attach-hd b{font-size:var(--fs-sm);color:var(--t1)}
.cf-attach-sub{font-size:var(--fs-sm);color:var(--t3)}
.cf-attach-empty{font-size:var(--fs-sm);color:var(--t3);padding:var(--sp-h6) 0}
.cf-attach-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--sp-1)}
.cf-attach-list li{display:flex;align-items:center;gap:var(--sp-h10);padding:var(--sp-h6) 9px;
  border-radius:var(--radius-sm);background:var(--bg2)}
/* 文件名可能很长：`min-width:0` + 省略号，**不能让文件名把"删除"挤出去** ——
   否则长名附件的删除键会被推到可视区外，看起来像"没有删除按钮"。 */
.cf-attach-name{display:inline-flex;align-items:center;gap:var(--sp-h6);min-width:0;
  background:none;border:0;padding:0;cursor:pointer;color:var(--p-ink);font-size:var(--fs-sm);
  text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cf-attach-name:hover{text-decoration:underline}
.cf-attach-meta{font-size:var(--fs-sm);color:var(--t3);margin-left:auto;flex:0 0 auto}
.cf-attach-del{background:none;border:0;color:var(--dan);font-size:var(--fs-sm);cursor:pointer;
  padding:var(--sp-h2) var(--sp-1);flex:0 0 auto;border-radius:var(--radius-xs)}
.cf-attach-del:hover{background:var(--dan-bg)}
.cf-attach-del:disabled{opacity:.5;cursor:not-allowed}
/* ⚠️ `position:relative` 是给下面那个绝对定位的隐藏 input 兜底的：
   不给定位祖先，0 尺寸元素会相对弹窗定位，在弹窗边缘撑出一条多余滚动条。 */
.cf-attach-actions{position:relative;display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
/* 原生 file input 隐藏，由按钮触发 —— 但**不能 display:none**：部分浏览器对
   完全不可见的 input 拒绝 open file dialog，用 0 尺寸 clip 更稳。 */
.cf-attach-file{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.cf-attach-hint{font-size:var(--fs-sm);color:var(--t3)}
.df-field span{font-size:var(--fs-sm);color:var(--t2)}
/* 必填星号：全页唯一一份（原先 `.req` 与 `.df-field .req` 把 color 写了两遍） */
.req{color:var(--dan);font-style:normal;font-weight:600}

/* 登录账号区 */
/* v385：`.df-acc-hint`（原「新建态那行提示」的容器，只有 margin-top:-2px）已随
   合并一屏而删除 —— 新建态现在复用 `df-acc-create` 那块表单，类名不再被引用。
   留着就是死 CSS：下次有人想"调一下新建态提示的间距"会改到这里，而它根本不生效。 */
.df-acc-sum{font-size:var(--fs-sm);color:var(--t2);margin:0 0 var(--sp-h2);line-height:var(--lh-normal)}
.df-acc-sum .on{color:var(--suc);font-weight:600}
.df-acc-sum .off{color:var(--t3)}
.df-acc-create{display:flex;flex-direction:column;gap:var(--sp-3)}
.df-acc-manage{display:flex;flex-direction:column;gap:var(--sp-3)}
/* v290 画的卡片边框，v382 后语义已变：**不再是「保存边界」，只是分组**。
   原先这一段是「各自独立保存」的（卡片以内自己存，卡片以外归底部「保存基本信息」），
   边框用来告诉用户"一个保存单位"到哪儿为止；v382 把三个保存按钮并成一个之后，
   **整窗只有一个保存入口**，边框只剩"这块属于登录账号"的分组含义。 */
.df-acc-card{border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:var(--sp-4) var(--sp-4) 15px;background:var(--bg2);gap:11px}
.df-acc-card-hd{display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap}
.df-acc-card-t{font-size:var(--fs-sm);font-weight:600;color:var(--t1)}
/* 文字色跟主题走（浅色=深字 / 深色=浅字），只有底色是黄调 —— 避免深色主题下看不清。 */
.df-dirty-tag{font-size:var(--fs-sm);font-weight:600;padding:1px var(--sp-2);border-radius:var(--radius-pill);background:rgba(234,179,8,.18);color:var(--t1);border:1px solid rgba(234,179,8,.5)}
.df-acc-card-tip{font-size:var(--fs-sm);color:var(--t3);margin:-4px 0 0;line-height:var(--lh-normal)}
.df-acc-card-tip b{color:var(--t2)}
/* v290：操作行 + 紧贴其下的展开区（输入框**不再**长在按钮上方、隔着别的区块）。 */
.df-acc-ops{padding-top:1px}
.df-acc-ops .btn.is-on{border-color:var(--teal);color:var(--teal)}
.df-acc-right{margin-left:auto}
.df-acc-expand{display:flex;flex-direction:column;gap:var(--sp-h10);padding:var(--sp-h10) 11px;border-radius:var(--radius-sm);background:var(--bg);border:1px dashed var(--border-subtle)}
.df-acc-exp-label{font-size:var(--fs-sm);color:var(--t2);flex-shrink:0;min-width:56px}
.df-acc-row{display:flex;align-items:center;gap:var(--sp-h10);flex-wrap:wrap}
.df-acc-row .input, .df-acc-row select{flex:1;min-width:0}
/* v266 兼任角色选择：独占一行、可点选的 chip（多选）。
   不用 `<select multiple>` —— 手机上多选下拉极难操作，而这里的语义就是「勾几个」，
   chip 更直白、也不用按住 Ctrl。 */
.df-acc-extra{align-items:flex-start;flex-direction:column;gap:7px}
.df-acc-extra-tip{font-size:var(--fs-sm);color:var(--t3)}
.df-extra-chips{display:flex;flex-wrap:wrap;gap:var(--sp-h6)}
.df-extra-chips .chip{border:1px solid var(--border-subtle);background:var(--bg2);color:var(--t2);font-size:var(--fs-sm);padding:3px var(--sp-h10);border-radius:var(--radius-pill);cursor:pointer;font-family:inherit;line-height:var(--lh-normal)}
.df-extra-chips .chip:hover{border-color:var(--teal)}
.df-extra-chips .chip.on{background:rgba(var(--teal-rgb,14,165,164),.14);border-color:var(--teal);color:var(--teal);font-weight:600}
.df-extra-chips .chip:focus-visible{outline:2px solid var(--teal);outline-offset:1px}
/* Q29（2026-09-19）忘记密码：一次性重置码的展示区 */
.rc-tip{font-size:var(--fs-sm);color:var(--t3);line-height:var(--lh-normal)}
.rc-box{gap:var(--sp-h10);background:var(--bg2);border-radius:var(--radius-sm);padding:var(--sp-2) var(--sp-3)}
.rc-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:var(--fs-xl);letter-spacing:3px;color:var(--teal)}
.rc-exp{font-size:var(--fs-sm);color:var(--t3);margin-left:auto}
.btn-block{width:100%}
.warn-text{color:var(--dan);font-weight:500}
/* v708：`appearance:none` 抹掉了原生箭头、却没补一个 ⇒ 看着像只读文本框（用户实测反馈），
   而角色 label 是「财务/文员（仅网页端 · 账务 / 报表 / 订货）」这种长句，窄屏被硬切成半截。
   补自绘 chevron（背景 svg + 右侧让位 padding）；关闭态走省略号，全称在 title 里（长按/hover 可见）。
   注意：必须写 `background-color` 而不是 `background` 简写 —— 简写会把 background-image 一起重置掉。 */
.acc-role{width:100%;box-sizing:border-box;height:36px;border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:0 var(--sp-7) 0 11px;font-size:var(--fs-base);background-color:var(--bg);background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 11px center;color:var(--t1);appearance:none;-webkit-appearance:none;cursor:pointer;text-overflow:ellipsis;white-space:nowrap}

/* ============================================================
   v706 响应式（断点 768px —— 与全站「移动端基础」一致，见 variables.css）
   ------------------------------------------------------------
   此前本页**零媒体查询**：栅格写死 `1fr 1fr`，页头 `.page-hd.split` 在窄屏把
   「同步」按钮挤到标题右侧、换行后错位。
   表格本身已有 `.table-wrap{overflow-x:auto}` ⇒ 横滚即可，不去改列宽（改了会牵动
   已在用的冻结列与列宽设置）。
   ============================================================ */
@media(max-width:768px){
  /* 两列在窄屏下每列不足 150px，输入框被压得没法填 ⇒ 改单列。
     .df-field-wide 的 grid-column:1/-1 此时自然等于整行，无需再覆盖一次。 */
  .df-edit-grid{grid-template-columns:1fr}
  /* 页头：标题 + 同步按钮改纵向，按钮不再与标题抢同一行 */
  .page-hd.split{flex-direction:column;align-items:stretch;gap:var(--sp-3)}
  /* 卡片标题行右侧（标签 + 主按钮）独占一行并左对齐，避免与标题挤在一起 */
  .df-ph-right{width:100%;justify-content:flex-start}
  /* 账号操作行：label 与控件在窄屏必然换行，label 不再死占 56px */
  .df-acc-exp-label{min-width:0}
  /* v708：角色 / 可登录端这类**长下拉**在窄屏独占整行 —— 原来被 56px 标签挤到 240px，
     「财务/文员（仅网页端 · 账务 / 报表 / 订货汇总 / 返利）」只能显示一半。
     只覆盖 select（`flex-basis:100%` 触发 wrap），含按钮的账号操作行不受影响。
     🔴 必须带 `.acc-role` 提高特异性：实测 `.df-acc-row select{flex:1}`（同文件前面的
        `.df-acc-row .input, .df-acc-row select`）与 `.df-acc-row select[data-v-x]` **同为 0,2,1**，
        而压缩后前者反而在后 ⇒ 光写 `.df-acc-row select` 会被它盖回 `flex:1`（computed 量到
        `1 1 0%`，规则 matches:true 却不生效）。别把 `.acc-role` 当装饰删掉。 */
  .df-acc-row select.acc-role{flex:1 1 100%}
}
</style>
