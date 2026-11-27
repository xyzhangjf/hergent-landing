<template>
  <div class="page">
    <div class="page-hd pm-hd">
      <div>
        <h1>算工资</h1>
        <p class="pm-sub">按月查看工资、配置每个人怎么算、回看历史台账</p>
      </div>
      <div class="pm-hd-right">
        <select v-model="month" class="input pm-month" @change="loadAll">
          <option v-for="m in monthOptions" :key="m" :value="m">{{ m }}</option>
        </select>
      </div>
    </div>

    <!-- 页内切换条：四个子页一眼可见。
         侧栏「核算 › 薪酬」弹窗里也有同样四条，但弹窗要悬停才出，
         新加的「提成」藏在那里等于没做（v966）——两处入口指向同一份 TABS，不另立名单。 -->
    <div class="pm-tabs">
      <button v-for="t in TAB_ITEMS" :key="t.key" type="button" class="pm-tab"
              :class="{ on: mainTab === t.key }" @click="goTab(t.key)">{{ t.name }}</button>
    </div>

    <!-- ============ 仪表盘 ============ -->
    <template v-if="mainTab === 'dashboard'">
      <div v-if="loading" class="state-loading">正在加载工资数据…</div>
      <template v-else>
        <div class="sec-hd"><h2>公司维度</h2><span class="desc">{{ month }}<template v-if="caliberLabel"> · {{ caliberLabel }}</template></span></div>
        <div class="pm-basis" v-if="hasAlt">
          <span class="basis-badge">口径对照</span>
          <div class="basis-main">
            <span>发钱口径：<b>按年度基期</b>，现金收入合计 <b>{{ money(summary.cash) }}</b></span>
            <span class="basis-sep">｜</span>
            <span>若按当月实际结构：<b>{{ money(summary.alt_cash) }}</b>（{{ altDiffWord }} {{ money(altDiffAbs) }}）</span>
            <span class="basis-tip">右边只用来解释差额，不作为发放数</span>
          </div>
        </div>
        <div class="pm-kpis">
          <div class="card kpi primary">
            <div class="kpi-l">应发合计 <span class="help" title="各项收入−考勤扣除，是税前计发基数">?</span></div>
            <div class="kpi-v">{{ money(summary.gross) }}</div>
            <div class="kpi-s">{{ summary.headcount }} 人 · {{ month }}</div>
          </div>
          <div class="card kpi">
            <div class="kpi-l">现金收入（到手） <span class="help" title="收入合计−社保个人−医保个人−公司承担社保−公司承担医保">?</span></div>
            <div class="kpi-v">{{ money(summary.cash) }}</div>
            <div class="kpi-s">已扣个人社保医保 {{ money(summary.si_self + summary.mi_self) }}</div>
          </div>
          <div class="card kpi cost">
            <div class="kpi-l">收入合计 / 用工成本 <span class="help" title="应发+公司承担社保医保：对公司是用工成本，对员工是一共挣到的钱——公司代交的保险也算员工挣的，只是以保险形式交了">?</span></div>
            <div class="kpi-v">{{ money(summary.income_total) }}</div>
            <div class="kpi-s">含公司承担 {{ money(summary.co_si + summary.co_mi) }}</div>
          </div>
          <div class="card kpi">
            <div class="kpi-l">发放人数</div>
            <div class="kpi-v">{{ summary.headcount }} <span class="unit">人</span></div>
            <div class="kpi-s">参保 {{ insuredCount }} 人</div>
          </div>
          <div class="card kpi">
            <div class="kpi-l">人均现金收入</div>
            <div class="kpi-v">{{ money(summary.avg_cash) }}</div>
            <div class="kpi-s">现金收入合计 ÷ {{ summary.headcount }} 人</div>
          </div>
        </div>

        <div class="pm-charts">
          <div class="card pm-chart">
            <div class="chart-t">近 {{ trend.length }} 个月工资趋势</div>
            <div class="chart-sub">应发（深） / 现金收入（浅），单位：元</div>
            <div class="bars">
              <div v-for="t in trend" :key="t.month" class="bar-col">
                <div class="bar-pair">
                  <div class="bar a" :style="{ height: barH(t.gross) }" :title="t.month + ' 应发 ' + money(t.gross)"></div>
                  <div class="bar b" :style="{ height: barH(t.cash) }" :title="t.month + ' 现金收入 ' + money(t.cash)"></div>
                </div>
                <div class="bar-lb">{{ t.month.slice(5) }}月</div>
              </div>
            </div>
            <div class="legend"><span><i class="dot a"></i>应发</span><span><i class="dot b"></i>现金收入</span></div>
          </div>
          <div class="card pm-chart">
            <div class="chart-t">工资构成</div>
            <div class="chart-sub">钱主要花在哪一项 · 合计应发 {{ money(summary.gross) }}</div>
            <div class="stack" v-if="compParts.length">
              <div v-for="p in compParts" :key="p.k" class="stack-seg" :style="{ width: p.pct + '%', background: p.color }" :title="p.label + ' ' + money(p.v) + '（' + p.pct + '%）'">
                <span v-if="p.pct >= 12">{{ p.label }} {{ p.pct }}%</span>
              </div>
            </div>
            <div class="stack-legend">
              <span v-for="p in compParts" :key="p.k"><i class="dot" :style="{ background: p.color }"></i>{{ p.label }} {{ money(p.v) }}</span>
            </div>
          </div>
        </div>

        <div class="sec-hd"><h2>个人维度</h2><span class="desc">逐行可看每个人的工资条构成，数字来自 {{ month }} 工资表</span></div>
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr>
              <th>姓名</th><th>岗位</th>
              <th class="num">应发</th>
              <th class="num">个人扣缴</th>
              <th class="num">现金收入</th>
              <th class="num">若按当月结构</th>
              <th class="num">公司承担</th>
              <th class="num">收入合计/用工成本</th>
              <th style="width:70px"></th>
            </tr></thead>
            <tbody>
              <template v-for="e in employees" :key="e.name">
                <tr>
                  <td><b>{{ e.name }}</b></td>
                  <td>{{ roleCN(e.role) }}</td>
                  <td class="num">{{ money(e.gross) }}</td>
                  <!-- 四列连起来能对账：应发 − 个人扣缴 = 现金收入；现金收入 + 个人扣缴 + 公司承担 = 收入合计 -->
                  <td class="num">{{ money((e.si_self || 0) + (e.mi_self || 0)) }}</td>
                  <td class="num">{{ money(e.cash) }}</td>
                  <td class="num alt-col">
                    <template v-if="hasEmpAlt(e)">
                      <b>{{ money(e.cash_alt) }}</b>
                      <small>{{ empAltWord(e) }} {{ money(empAltAbs(e)) }}</small>
                    </template>
                    <span v-else class="muted">同发钱口径</span>
                  </td>
                  <td class="num">{{ money((e.co_si || 0) + (e.co_mi || 0)) }}</td>
                  <td class="num">{{ money(e.income_total) }}</td>
                  <td><span class="act" @click="toggleDetail(e.name)">{{ openDetail === e.name ? '收起' : '展开' }}</span></td>
                </tr>
                <tr v-if="openDetail === e.name" class="detail-row"><td colspan="9">
                  <div v-if="detailLoading" class="state-loading sm">加载明细…</div>
                  <div v-else class="detail-inner">
                    <div class="detail-grid">
                      <div v-for="it in detailItems" :key="it.k" class="dg-item">
                        <div class="k">{{ it.n }}<span class="src">{{ it.src }}</span></div>
                        <div class="v" :class="{ neg: it.v < 0 }">{{ money(detailRec[it.k] || 0) }}</div>
                      </div>
                    </div>
                    <div class="detail-foot">
                      <span>应发合计 <b>{{ money(detailRec.gross) }}</b></span>
                      <span>现金收入（到手） <b>{{ money(detailRec.cash) }}</b></span>
                      <span>收入合计 / 用工成本 <b class="cost">{{ money(detailRec.income_total) }}</b>（含公司承担 {{ money((detailRec.co_si || 0) + (detailRec.co_mi || 0)) }}）</span>
                      <span v-if="hasEmpAlt(detailRec)">若按当月结构 <b>{{ money(detailRec.cash_alt) }}</b>（{{ empAltWord(detailRec) }} {{ money(empAltAbs(detailRec)) }}，仅作对照）</span>
                    </div>
                  </div>
                </td></tr>
              </template>
            </tbody>
          </table>
        </div>
      </template>
    </template>

    <!-- ============ 工资设置 ============ -->
    <template v-else-if="mainTab === 'settings'">
      <div class="note-inline pm-note"><b>口径单一源（老板 11-17 定，工资表已按此改版）：</b>「收入合计 = 应发 + 公司承担社保医保」一词两用——对公司是<b>用工成本</b>，对员工是<b>一共挣到的钱</b>（公司代交的保险也算员工挣的，只是交了保险）。<b>现金收入 = 收入合计 − 社保个人 − 医保个人 − 公司承担社保 − 公司承担医保</b>（即员工真正到手）。</div>
      <div class="subtabs">
        <div class="subtab" :class="{ on: setSub === 'emp' }" @click="setSub = 'emp'">员工配置</div>
        <div class="subtab" :class="{ on: setSub === 'tpl' }" @click="setSub = 'tpl'">岗位模板</div>
        <div class="subtab" :class="{ on: setSub === 'cal' }" @click="setSub = 'cal'">口径与待确认 <span class="tag y" v-if="pendingCount">{{ pendingCount }} 项待确认</span></div>
      </div>

      <div v-if="setSub === 'emp'" class="set-panel">
        <div class="sec-hd"><h2>员工逐人配置</h2><span class="desc">共 {{ empConfigs.length }} 人 · 金额默认取 {{ month }} 工资表，改完点这一行的「保存」</span></div>
        <div class="table-wrap">
          <table class="tbl tbl-config">
            <thead><tr><th>姓名</th><th>岗位</th><th>适用模板</th><th class="num">社保基数</th><th class="num">基本工资</th><th class="num">工龄工资</th><th class="num">电话费</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-if="!empConfigs.length">
                <td colspan="8" class="muted">{{ month }} 还没有导入工资表，导入后这里会列出全部员工；也可以先到「岗位模板」建两套模板。</td>
              </tr>
              <tr v-for="c in empConfigs" :key="c.name">
                <td><b>{{ c.name }}</b></td>
                <td>{{ roleCN(c.role) }}</td>
                <td>
                  <select v-model="c.template" class="input mini">
                    <option value="">不套模板</option>
                    <option v-for="t in tplOptions" :key="t.id" :value="t.name">{{ t.name }}</option>
                  </select>
                </td>
                <!-- 社保基数只备案：本期社保医保仍按工资表的当月实缴数录入，不按基数反算 -->
                <td class="num"><input v-model.number="c.fields.si_base" class="input mini num" type="number" /></td>
                <td class="num"><input v-model.number="c.fields.base" class="input mini num" type="number" /></td>
                <td class="num"><input v-model.number="c.fields.seniority" class="input mini num" type="number" /></td>
                <td class="num"><input v-model.number="c.fields.tel" class="input mini num" type="number" /></td>
                <td><span class="act" @click="saveEmpConfig(c)">保存</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-else-if="setSub === 'tpl'" class="set-panel">
        <div class="sec-hd"><h2>岗位模板</h2><button class="btn btn-primary btn-sm" @click="openTpl = true">新建模板</button></div>
        <div class="tpl-grid">
          <div class="card tpl" v-for="t in templates" :key="t.id">
            <div class="tpl-hd"><b>{{ t.name }}</b><span class="tag">{{ t.role || '通用' }}</span></div>
            <div class="tpl-body">
              <div v-for="(v, k) in t.config" :key="k" class="tpl-row"><span>{{ fieldLabel(k) }}</span><b>{{ v }}</b></div>
              <div v-if="!Object.keys(t.config || {}).length" class="tpl-empty">按岗位套用公司统一算法</div>
            </div>
          </div>
          <div class="card tpl add" @click="openTpl = true"><span>＋ 新建模板</span><small>自定义一套岗位算法</small></div>
        </div>
      </div>

      <div v-else class="set-panel">
        <div class="sec-hd"><h2>口径与待确认（{{ month }}）</h2><span class="desc">标了待确认的项目，老板拍板后口径即固定</span></div>
        <div class="cal-list">
          <div class="cal-item" v-for="c in calibers" :key="c.item">
            <div class="cal-n">{{ c.item }}</div>
            <div class="cal-r">{{ c.rule || '—' }}</div>
            <div class="cal-p" v-if="c.pending && c.pending !== '—'"><span class="tag y">待确认</span> {{ c.pending }}</div>
          </div>
        </div>
      </div>
    </template>

    <!-- ============ 工资列表 ============ -->
    <template v-else-if="mainTab === 'list'">
      <div class="sec-hd"><h2>历史工资台账</h2><span class="desc">每月锁定当时的口径，以后改口径不回改已确认月份</span>
        <button class="btn btn-primary btn-sm" style="margin-left:auto" @click="openImport">导入月度工资表</button>
      </div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr>
            <th>月份</th><th>发放人数</th><th class="num">应发合计</th><th class="num">现金收入合计</th><th class="num">收入合计</th><th>口径确定日</th><th>状态</th><th>导入人</th><th>导入时间</th><th>操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="m in monthRows" :key="m.month">
              <td><b>{{ m.month }}</b></td>
              <td>{{ m.count }} 人</td>
              <td class="num">{{ money(m.gross) }}</td>
              <td class="num">{{ money(m.cash) }}</td>
              <td class="num">{{ money(m.income_total) }}</td>
              <td class="muted">{{ caliberCell(m.caliber_version) }}</td>
              <td>
                <span v-if="m.status === 'final'" class="tag ok">已定稿</span>
                <span v-else class="tag">未定稿</span>
                <div v-if="m.status === 'final' && m.finalized_at" class="fin-at">{{ m.finalized_at.slice(0, 10) }} · {{ whoImported(m.finalized_by) }}</div>
                <div v-if="m.status !== 'final' && m.unlock_reason" class="fin-at">上次解锁：{{ m.unlock_reason }}</div>
              </td>
              <td class="muted">{{ whoImported(m.operator) }}</td>
              <td class="muted">{{ m.imported_at || '—' }}</td>
              <td class="mon-acts">
                <span class="act" @click="goMonth(m.month)">查看</span>
                <span v-if="m.status !== 'final'" class="act" @click="doFinalize(m)">定稿</span>
                <span v-else class="act" @click="doUnlockMonth(m)">解锁</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="note-inline pm-note">
        历史月份锁定当时口径，改口径不会回改已确认月份——「上月发了多少」永远查得回、对得上。
        定稿 = 本月工资与提成只读：再导入、再存档、再作废一律拒绝；要改必须先解锁并写明原因，解锁记录留档。
      </div>
    </template>

    <!-- ============ 提成（第 4 页签） ============ -->
    <template v-else-if="mainTab === 'commission'">
      <div class="comm-subtabs">
        <div class="comm-sub" :class="{ on: commSub === 'bill' }" @click="onCommSub('bill')">提成单</div>
        <div class="comm-sub" :class="{ on: commSub === 'coef' }" @click="onCommSub('coef')">货损系数</div>
        <div class="comm-sub" :class="{ on: commSub === 'rules' }" @click="onCommSub('rules')">提成规则</div>
        <div class="comm-sub" :class="{ on: commSub === 'entry' }" @click="onCommSub('entry')">手工录入</div>
      </div>

      <!-- ① 提成单：对账条 + 业务员逐人 + 导购提成 -->
      <div v-if="commSub === 'bill'" class="comm-panel">
        <div v-if="commLoading" class="state-loading">正在加载提成数据…</div>
        <template v-else>
          <!-- 对账条：L → 扣减 → M，三个数并排，差额必须为 0 -->
          <div class="comm-recon">
            <div class="cr-title">本月提成对账 <span class="cr-month">{{ month }}</span>
              <span v-if="isFinal" class="tag ok">工资已定稿 · 只读</span>
              <span v-if="commOverview.run" class="tag ok">已存档 · 口径日 {{ commOverview.run.data_date || '—' }}</span>
              <span v-else class="tag">未存档 · 显示工资表快照</span>
              <span class="cr-acts">
                <template v-if="isFinal">
                  <span class="cr-lock">要改先解锁</span>
                  <button class="btn btn-sm" :disabled="runActing" @click="doUnlock">解锁本月</button>
                </template>
                <template v-else>
                  <button v-if="!commOverview.run" class="btn btn-primary btn-sm"
                          :disabled="runActing" @click="doSaveRun">
                    {{ runActing ? '正在存档…' : '存档本月提成' }}
                  </button>
                  <button v-else class="btn btn-sm" :disabled="runActing" @click="doVoidRun">
                    作废本月提成
                  </button>
                </template>
              </span>
            </div>
            <div class="cr-flow">
              <div class="cr-cell"><span class="cr-l">提成单原值 L</span><b class="cr-v">{{ money(commOverview.recon.source_total) }}</b><span class="cr-s">{{ commOverview.recon.headcount || 0 }} 名业务员 · 未扣货损</span></div>
              <div class="cr-arrow">−</div>
              <div class="cr-cell"><span class="cr-l">货损扣减</span><b class="cr-v warn">{{ money(commOverview.recon.deduction) }}</b><span class="cr-s">按货损系数逐人扣</span></div>
              <div class="cr-arrow">=</div>
              <div class="cr-cell primary"><span class="cr-l">并入工资 M</span><b class="cr-v">{{ money(commOverview.recon.merged_total) }}</b><span class="cr-s">销量提成 · 已扣货损</span></div>
            </div>
            <div class="cr-check" :class="{ bad: Math.abs(commOverview.recon.balance || 0) > 0.01 }">
              <template v-if="Math.abs(commOverview.recon.balance || 0) <= 0.01">✓ 对账平：原值 − 扣减 = 并入工资，差额 ¥0.00</template>
              <template v-else>⛔ 对账不平，差额 {{ money(commOverview.recon.balance) }}，请核对提成原值</template>
            </div>

            <!-- 恒等式②③：提成不只要能对上总额，还得说清每一分钱从哪来 -->
            <div v-if="commOverview.identities" class="comm-idx">
              <div class="ci-row" :class="{ bad: !commOverview.identities.id2.ok }">
                <span class="ci-dot"></span>
                <span class="ci-name">② 销量提成 + 单品提成 = 提成合计</span>
                <span class="ci-num">{{ money(commOverview.identities.id2.detail.rule) }} + {{ money(commOverview.identities.id2.detail.item) }} = <b>{{ money(commOverview.identities.id2.detail.total) }}</b></span>
                <span class="ci-res">
                  <template v-if="commOverview.identities.id2.ok">✓ 平（{{ commOverview.identities.id2.rows }} 人）</template>
                  <template v-else>⛔ 差 {{ money(commOverview.identities.id2.diff) }}</template>
                </span>
              </div>
              <div class="ci-row" :class="{ bad: !commOverview.identities.id3.ok }">
                <span class="ci-dot"></span>
                <span class="ci-name">③ 计费基数 + 口径差额 = 门店净销</span>
                <span class="ci-num">{{ money(commOverview.identities.id3.detail.base) }} + {{ money(commOverview.identities.id3.detail.gap) }} = <b>{{ money(commOverview.identities.id3.detail.net_sales) }}</b></span>
                <span class="ci-res">
                  <template v-if="!commOverview.identities.id3.rows">— 本期无门店净销数据</template>
                  <template v-else-if="commOverview.identities.id3.ok">✓ 平（{{ commOverview.identities.id3.rows }} 人）</template>
                  <template v-else>⛔ 差 {{ money(commOverview.identities.id3.diff) }}</template>
                </span>
              </div>
              <div class="ci-row" :class="{ bad: !commOverview.identities.id4.ok }">
                <span class="ci-dot"></span>
                <span class="ci-name">④ 业务员 + 导购 + 代管 = 销量提成</span>
                <span class="ci-num">{{ num2(commOverview.identities.id4.detail.sale) }} + {{ num2(commOverview.identities.id4.detail.store) }} + {{ num2(commOverview.identities.id4.detail.agent) }} = <b>{{ num2(commOverview.identities.id4.detail.rule_total) }}</b></span>
                <span class="ci-res">
                  <template v-if="commOverview.identities.id4.ok">✓ 平（未分类 0 人）</template>
                  <template v-else>⛔ 有 {{ money(commOverview.identities.id4.detail.unclassified) }} 没归类</template>
                </span>
              </div>
              <div class="ci-note">差额不是错账，是政策造成的：有的店只按打折后的金额计提（比如某店按 8 折）。有差额就要逐条说清是哪个店、什么政策。</div>
            </div>

            <!-- P3 提成构成：工资表「销量提成」一列里混着三类人，拆开摆 -->
            <div v-if="commOverview.split" class="comm-split">
              <div class="sp-hd">工资表的「销量提成」一列，其实是三类人混在一起
                <span v-if="commOverview.split.split_source === 'derived'" class="sp-src">（按岗位临时归类）</span>
              </div>
              <div class="sp-cols">
                <div class="sp-cell">
                  <span class="sp-l">业务员</span>
                  <b class="sp-v">{{ money(commOverview.split.sale) }}</b>
                  <span class="sp-s">{{ commOverview.split.sale_cnt }} 人 · 已扣货损</span>
                </div>
                <div class="sp-cell">
                  <span class="sp-l">导购 / 理货</span>
                  <b class="sp-v">{{ money(commOverview.split.store) }}</b>
                  <span class="sp-s">{{ commOverview.split.store_cnt }} 人 · 门店净销 × 费率</span>
                </div>
                <div class="sp-cell">
                  <span class="sp-l">代管</span>
                  <b class="sp-v">{{ money(commOverview.split.agent) }}</b>
                  <span class="sp-s">
                    {{ commOverview.split.agent_cnt }} 人 · 门店销量 × {{ commOverview.split.agent_rate ? pct(commOverview.split.agent_rate) : '费率' }}
                  </span>
                  <span v-if="commOverview.split.agent_base" class="sp-s">
                    {{ commOverview.split.agent_stores.join('、') }} 销量 {{ money(commOverview.split.agent_base) }}<template v-if="commOverview.split.agent_base_derived">（按费率反推）</template>
                  </span>
                </div>
                <div class="sp-cell">
                  <span class="sp-l">单品提成</span>
                  <b class="sp-v">{{ money(commOverview.split.item) }}</b>
                  <span class="sp-s">另一列，不分人群</span>
                </div>
                <div class="sp-cell primary">
                  <span class="sp-l">提成合计</span>
                  <b class="sp-v">{{ money(commOverview.split.total) }}</b>
                  <span class="sp-s">= 工资表提成两列合计</span>
                </div>
              </div>
              <div v-if="(commOverview.split.unclassified || 0) > 0.01" class="sp-warn">
                ⛔ 有 {{ money(commOverview.split.unclassified) }} 提成归不了类：{{ commOverview.split.unclassified_names.join('、') }}。先把这个人的岗位改对，否则这笔钱在页面上没有归属。
              </div>
            </div>
          </div>

          <div class="sec-hd"><h2>提成人员（全员）</h2><span class="desc">{{ staffDesc }}</span></div>
          <div class="table-wrap">
            <table class="tbl comm-tbl comm-all-tbl">
              <!-- 9 列固定宽度（px）+ 表格最小宽 900：窄屏横向滚动，不挤字。
                   用百分比会在窄窗里把「提成原值」压到 56px，表头叠成一坨（真机验过）。 -->
              <colgroup>
                <col style="width:106px"><col style="width:64px"><col style="width:178px">
                <col style="width:112px"><col style="width:96px">
                <col style="width:112px"><col style="width:96px"><col style="width:112px">
                <col style="width:56px">
              </colgroup>
              <thead><tr>
                <th>姓名</th><th>类别</th><th>岗位 / 门店</th>
                <th class="num">提成原值</th>
                <th class="num">货损扣减</th>
                <th class="num">销量提成</th>
                <th class="num">单品提成</th>
                <th class="num">提成合计</th>
                <th></th>
              </tr></thead>
              <tbody>
                <tr v-if="!commOverview.staff || !commOverview.staff.length">
                  <td colspan="9" class="comm-empty">本月工资表里没有任何人拿到提成。先导入工资表，或换一个月份。</td>
                </tr>
                <tr v-for="r in commOverview.staff" :key="r.name">
                  <td><b>{{ r.name }}</b></td>
                  <td><span class="tag" :class="kindTag(r.kind)">{{ kindCN(r.kind) }}</span></td>
                  <td class="comm-store">
                    <template v-if="r.kind_split === 'biz'">{{ roleCN(r.role) }}</template>
                    <template v-else>
                      {{ r.store || roleCN(r.role) }}<span v-if="r.comm_rate" class="comm-rate">{{ pct(r.comm_rate) }}</span>
                    </template>
                  </td>
                  <td class="num">{{ r.source_amount ? money(r.source_amount) : '—' }}</td>
                  <td class="num warn">{{ r.deduction ? '−' + money(r.deduction) : '—' }}</td>
                  <td class="num">{{ money(r.amount_rule) }}</td>
                  <td class="num">{{ r.amount_item ? money(r.amount_item) : '—' }}</td>
                  <td class="num"><b>{{ money(r.amount_total) }}</b></td>
                  <td><span class="act" @click="openCommDetail = openCommDetail === r.name ? '' : r.name">{{ openCommDetail === r.name ? '收起' : '展开' }}</span></td>
                </tr>
                <tr v-if="commOverview.staff && commOverview.staff.length" class="comm-sum">
                  <td colspan="3"><b>合计（{{ commOverview.staff.length }} 人）</b></td>
                  <td class="num"><b>{{ money(commSum.source) }}</b></td>
                  <td class="num warn"><b>−{{ money(commSum.deduction) }}</b></td>
                  <td class="num"><b>{{ money(commSum.rule) }}</b></td>
                  <td class="num"><b>{{ money(commSum.item) }}</b></td>
                  <td class="num"><b>{{ money(commSum.total) }}</b></td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="note-inline pm-note">
            业务员的「提成合计」= 并入工资的销量提成（舟谱已把单品提成并进这一笔，工资表里拆不出来）；
            导购的「提成合计」= 销量提成 + 单品提成，两列都在工资表里；
            代管按「门店销量 × 5%」，与导购的「净销售额 × 2%」是两个不同基数 —— 名字后面的百分比就是各自费率。
            {{ commOverview.source_note }}
          </div>

          <!-- 提成单明细：点展开，显示这个人的提成是怎么来的 -->
          <template v-for="r in commOverview.staff" :key="'d-' + r.name">
            <div v-if="openCommDetail === r.name" class="comm-detail">
              <div class="cd-hd"><b>{{ r.name }}</b> 的提成怎么算出来的<span class="tag" :class="kindTag(r.kind)">{{ kindCN(r.kind) }}</span></div>
              <!-- 业务员：原值 × 货损系数 = 并入工资 -->
              <template v-if="r.kind === 'biz'">
                <div class="cd-eq">
                  <span>提成原值 <b>{{ money(r.source_amount) }}</b></span><span class="cd-op">×</span>
                  <span>货损系数 <b>{{ coef6(r.coef) }}</b></span><span class="cd-op">=</span>
                  <span>并入工资 <b>{{ money(r.merged_amount) }}</b></span>
                </div>
                <div v-if="r.formula_text" class="cd-tip">存档算式：{{ r.formula_text }}</div>
                <div class="cd-tip">系数 F/J/K 由货损核算派生，只读、不能手改。要看这个人系数怎么来的，切到「货损系数」页。</div>
              </template>
              <!-- 导购：门店净销 × 费率 + 单品提成 -->
              <template v-else-if="r.kind_split === 'store'">
                <div class="cd-eq">
                  <span>门店净销 <b>{{ money(r.net_sales_amount) }}</b></span>
                  <span class="cd-op">×</span><span>{{ r.comm_rate ? pct(r.comm_rate) : '费率未设' }}</span><span class="cd-op">=</span>
                  <span>销量提成 <b>{{ money(r.amount_rule) }}</b></span>
                  <template v-if="r.amount_item">
                    <span class="cd-op">+</span>
                    <span>单品提成 <b>{{ money(r.amount_item) }}</b></span>
                  </template>
                </div>
                <div class="cd-tip">门店提成不经过货损系数，所以没有「扣减」这一步。</div>
              </template>
              <!-- 代管：门店销量 × 费率。基数是反推的，必须说清楚 -->
              <template v-else>
                <div class="cd-eq">
                  <span>{{ r.store || '代管门店' }} 销量 <b>{{ r.base_derived ? money(r.base_derived) : '—' }}</b></span>
                  <span class="cd-op">×</span><span>{{ r.comm_rate ? pct(r.comm_rate) : '费率未设' }}</span><span class="cd-op">=</span>
                  <span>提成 <b>{{ money(r.amount_rule) }}</b></span>
                </div>
                <div class="cd-tip warn">
                  这个销量是按「提成 ÷ {{ r.comm_rate ? pct(r.comm_rate) : '费率' }}」反推出来的，不是系统算出来的真实销量 ——
                  本产品还没有这家店的销量数据。等下月门店销量接进来，就能换成核定值。
                </div>
                <div class="cd-tip">代管按「销量 × {{ r.comm_rate ? pct(r.comm_rate) : '费率' }}」，导购按「净销售额 × 2%」—— 两个基数不是一回事，别互相换算。</div>
              </template>
            </div>
          </template>

          <!-- 导购提成：门店净销×2%，不经过货损。两个口径必须同时给（老板一对工资表就会问） -->
          <template v-if="commOverview.guide && commOverview.guide.length">
          <div class="sec-hd"><h2>门店导购提成</h2><span class="desc">按门店净销售额 × 2%，不经货损扣减</span></div>
          <div class="table-wrap">
            <table class="tbl tbl-config comm-guide-tbl">
              <colgroup>
                <col style="width:90px"><col style="width:200px">
                <col style="width:110px"><col style="width:110px"><col style="width:96px">
                <col style="width:100px"><col style="width:100px"><col style="width:110px">
                <col style="width:84px">
              </colgroup>
              <thead><tr>
                <th>导购</th><th>负责门店</th>
                <th class="num">门店净销</th><th class="num">计费基数</th><th class="num">口径差额</th>
                <th class="num">销量提成</th><th class="num">单品提成</th><th class="num">提成合计</th><th class="num">占净销比</th>
              </tr></thead>
              <tbody>
                <tr v-for="g in commOverview.guide" :key="g.name">
                  <td><b>{{ g.name }}</b></td>
                  <td class="guide-store">{{ g.store }}</td>
                  <td class="num">{{ money(g.net_sales) }}</td>
                  <td class="num">{{ money(g.bill_base) }}</td>
                  <td class="num" :class="{ warn: g.gap_detail && g.gap_detail.length }">
                    {{ g.gap_detail && g.gap_detail.length ? '−' + money(gapSum(g)) : '—' }}
                  </td>
                  <td class="num">{{ money(g.qty_comm) }}</td>
                  <td class="num">{{ money(g.item_comm) }}</td>
                  <td class="num"><b>{{ money(g.total) }}</b></td>
                  <td class="num">{{ pct(g.ratio) }}</td>
                </tr>
                <tr class="comm-sum">
                  <td colspan="2"><b>合计</b></td>
                  <td class="num">{{ money(guideSum.net_sales) }}</td>
                  <td class="num">{{ money(guideSum.base) }}</td>
                  <td class="num warn">{{ guideSum.gap ? '−' + money(guideSum.gap) : '—' }}</td>
                  <td class="num"><b>{{ money(commOverview.guide_split.qty_total) }}</b></td>
                  <td class="num"><b>{{ money(commOverview.guide_split.item_total) }}</b></td>
                  <td class="num"><b>{{ money(commOverview.guide_split.total) }}</b></td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
          <!-- 两个口径必须并排说清：工资表里销量提成和单品提成是两列 -->
          <div class="note-inline pm-note">
            提成合计 {{ money(commOverview.guide_split.total) }} = 销量提成 {{ money(commOverview.guide_split.qty_total) }} + 单品提成 {{ money(commOverview.guide_split.item_total) }}。
            工资表里这两笔分别记在「销量提成」和「单品提成」两列，所以只拿 {{ money(commOverview.guide_split.qty_total) }} 去对工资表会差 {{ money(commOverview.guide_split.item_total) }} —— 不是发多了，是两列分开记。
          </div>
          <!-- 口径差额的明细：谁、哪个店、什么政策 -->
          <template v-for="g in commOverview.guide" :key="'gap-' + g.name">
            <div v-if="g.gap_detail && g.gap_detail.length" class="comm-detail">
              <div class="cd-hd"><b>{{ g.name }}</b> 的门店净销为什么没全算进计提</div>
              <div v-for="(d, i) in g.gap_detail" :key="i" class="cd-gap">
                <span class="cd-gap-item">{{ d.item }}</span>
                <span class="cd-gap-amt">−{{ money(d.amount) }}</span>
                <span class="cd-gap-d">{{ d.detail }}</span>
              </div>
            </div>
          </template>
          </template>

          <!-- 存档记录：一月一份，作废的也留在这里（发钱凭据要能倒查） -->
          <div class="sec-hd"><h2>存档记录</h2><span class="desc">一月一份 · 存档后金额冻结 · 作废不删档</span></div>
          <div v-if="!commRuns.length" class="note-inline pm-note">还没有任何提成单存档。点上面「存档本月提成」就会把当前这套数冻结成一张单，以后改源头不会动它。</div>
          <div v-else class="table-wrap">
            <table class="tbl comm-runs-tbl">
              <thead><tr>
                <th>月份</th><th>单据</th>
                <th class="num">人数</th>
                <th class="num">提成原值 L</th>
                <th class="num">货损扣减</th>
                <th class="num">并入工资 M</th>
                <th>状态</th>
                <th>存档时间</th>
                <th style="width:70px"></th>
              </tr></thead>
              <tbody>
                <tr v-for="r in commRuns" :key="r.id" :class="{ voided: r.status === 'void' }">
                  <td><b>{{ r.month }}</b></td>
                  <td class="run-title">{{ r.title || '—' }}</td>
                  <td class="num">{{ r.headcount }}</td>
                  <td class="num">{{ money(r.amount_total) }}</td>
                  <td class="num warn">−{{ money(r.deduction_total) }}</td>
                  <td class="num"><b>{{ money(r.merged_total) }}</b></td>
                  <td>
                    <span v-if="r.status === 'active'" class="tag ok">在册</span>
                    <span v-else class="tag bad">已作废</span>
                    <div v-if="r.status === 'void' && r.void_reason" class="void-why">原因：{{ r.void_reason }}</div>
                  </td>
                  <td class="run-time">{{ r.created_at || '—' }}</td>
                  <td>
                    <span v-if="r.status === 'active'" class="act" @click="doVoidRunById(r)">作废</span>
                    <span v-else class="muted">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>

      <!-- ② 货损系数：全派生只读 -->
      <div v-else-if="commSub === 'coef'" class="comm-panel">
        <div class="comm-coef-hd">
          <div class="note-inline">口径：<b>{{ commCoef.basis_label || COMM_BASIS }}</b>（老板 11-18 定 A+C：发钱按年度基期）。这一屏<b>没有一个可编辑的数</b>——F 来自货损核算、J 来自基期参数、K 是算术。要改就到货损核算改源头，改完回来重算。</div>
          <button class="btn btn-sm" :disabled="coefLoading" @click="loadCoef">{{ coefLoading ? '正在重算…' : '↻ 重算系数' }}</button>
        </div>
        <div v-if="coefLoading && !commCoef.rows.length" class="state-loading">正在从货损核算取数…</div>
        <template v-else>
          <div class="table-wrap">
            <table class="tbl comm-coef-tbl">
              <colgroup><col style="width:11%"><col><col><col><col><col><col><col style="width:9%"></colgroup>
              <thead><tr>
                <th>业务员</th>
                <th class="num">提成原值 L</th>
                <th class="num">货损率 F</th>
                <th class="num">目标 J</th>
                <th class="num">系数 K</th>
                <th class="num">并入工资 M</th>
                <th class="num">L×K 复算</th>
                <th>判定</th>
              </tr></thead>
              <tbody>
                <tr v-for="r in commCoef.rows" :key="r.name">
                  <td><b>{{ r.name }}</b></td>
                  <td class="num">{{ money(r.source_amount) }}</td>
                  <td class="num">{{ pct(r.rate_net) }}</td>
                  <td class="num">{{ pct(r.target_rate) }}</td>
                  <td class="num"><b>{{ coef6(r.coef) }}</b></td>
                  <td class="num">{{ money(r.merged_amount) }}</td>
                  <td class="num">
                    <template v-if="r.merged_calc != null">{{ money(r.merged_calc) }}</template>
                    <span v-else class="muted">{{ r.reason || '—' }}</span>
                  </td>
                  <td>
                    <span v-if="r.capped === 'cap'" class="tag">封顶 100%</span>
                    <span v-else-if="r.capped === 'floor'" class="tag y">保底 50%</span>
                    <span v-else-if="r.check" class="tag ok">核对通过</span>
                    <span v-else class="tag bad">待核</span>
                  </td>
                </tr>
                <tr v-if="commCoef.rows.length" class="comm-sum">
                  <td colspan="1"><b>合计</b></td>
                  <td class="num"><b>{{ money(commCoef.totals.source_total) }}</b></td>
                  <td class="num"></td><td class="num"></td><td class="num"></td>
                  <td class="num"><b>{{ money(commCoef.totals.merged_total) }}</b></td>
                  <td class="num"><b>{{ money(commCoef.totals.merged_calc_total) }}</b></td>
                  <td>
                    <span v-if="commCoef.totals.checked" class="tag ok">全部核对</span>
                    <span v-else class="tag bad">有差异</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="(commCoef.totals.drifted || []).length" class="note-inline pm-note">
            ⚠️ 存档后被改过：{{ commCoef.totals.drifted.join('、') }}。这几位当月发钱用的是存档系数，和现在重算的不一致——要改请先去货损核算改源头，再决定是否重存档。
          </div>
          <div class="comm-formula">
            <div class="cf-t">怎么算的（写给人看）</div>
            <div class="cf-line">货损率 <b>F</b> =（调临期仓 − 临期销售）÷ 全部调入</div>
            <div class="cf-line">货损目标 <b>J</b> = 2% + 6% ×（基期 8% 档销量 ÷ 基期总销量）</div>
            <div class="cf-line">货损系数 <b>K</b> = 1 −（F − J）× 10，<b>封顶 100%、保底 50%</b></div>
            <div class="cf-line strong">并入工资 <b>M</b> = 提成原值 L × 系数 K</div>
            <div class="cf-note">这一屏只读。要改 F 得到货损核算改调拨/临期销售的原始数，改完回来点「重算系数」。</div>
          </div>
        </template>
      </div>

      <!-- ③ 提成规则：按生效月份存版本，费率可改，改一次留一条痕 -->
      <div v-else-if="commSub === 'rules'" class="comm-panel">
        <div class="sec-hd">
          <h2>提成规则</h2>
          <span class="desc">{{ commRules.note || '规则按生效月份存版本：改规则＝新增一个版本，旧月份永远读旧版本。' }}</span>
        </div>

        <div class="rule-bar">
          <div class="rb-info">
            <span class="rb-l">当前显示版本</span>
            <b class="rb-v">{{ commRules.effective_month || '—' }} 起生效</b>
            <span class="rb-s">
              <template v-if="commRules.is_fallback">（{{ month }} 早于所有版本，显示的是最早一版）</template>
              <template v-else-if="(commRules.versions || []).length > 1">历史版本：{{ (commRules.versions || []).join('、') }}</template>
              <template v-else>这是第一个版本</template>
            </span>
          </div>
          <div class="rb-acts">
            <button v-if="!ruleNew.open" class="btn btn-sm" @click="openRuleNew">新建版本</button>
          </div>
        </div>

        <!-- 新建版本：复制当前版本，从选定月份起生效。旧版本一个字都不动。 -->
        <div v-if="ruleNew.open" class="rule-new">
          <div class="rn-hd"><b>新建规则版本</b><span class="rn-tip">会把当前 {{ commRules.rules.length }} 条规则整份复制过去，之后改费率只影响新版本生效的月份</span></div>
          <div class="rn-row">
            <label class="rn-f">
              <span>从哪个月起生效</span>
              <input v-model="ruleNew.month" class="inp" placeholder="例如 2026-12" maxlength="7">
            </label>
            <label class="rn-f rn-f-wide">
              <span>为什么改</span>
              <input v-model="ruleNew.reason" class="inp" placeholder="例如 12 月起导购提成调到 2.5%" maxlength="120">
            </label>
            <div class="rn-acts">
              <button class="btn btn-primary btn-sm" :disabled="ruleActing" @click="publishRuleNew">
                {{ ruleActing ? '正在发布…' : '发布这一版' }}
              </button>
              <button class="btn btn-sm" :disabled="ruleActing" @click="ruleNew.open = false">取消</button>
            </div>
          </div>
          <div class="rn-warn">发布后 {{ ruleNew.month || '新月份' }} 之前的月份仍按旧版本算，工资和提成单已存档的不会变。</div>
        </div>

        <div class="table-wrap">
          <table class="tbl tbl-config comm-rule-tbl">
            <!-- 列序：规则名 → 费率 → 怎么算 → 适用对象。
                 费率放第 2 列：老板第一眼要看的数不能被横滚推到屏幕外。 -->
            <colgroup><col style="width:200px"><col style="width:150px"><col><col style="width:150px"></colgroup>
            <thead><tr>
              <th>规则名</th><th class="num">费率 / 单价</th><th>怎么算</th><th>适用对象</th>
            </tr></thead>
            <tbody>
              <template v-for="r in commRules.rules" :key="r.id">
                <tr>
                  <td>
                    <b>{{ r.name }}</b>
                    <span class="rule-kind">{{ ruleKindCN(r.kind) }}</span>
                    <div v-if="r.note" class="rule-mode">{{ r.note }}</div>
                  </td>
                  <td class="num">
                    <template v-if="r.rate != null">{{ pct(r.rate) }}</template>
                    <template v-else-if="r.unit_price != null">¥{{ r.unit_price }} / 单位</template>
                    <template v-else><span class="muted">阶梯</span></template>
                    <button v-if="r.rate != null && ruleEdit.id !== r.id" class="re-btn"
                            @click="openRuleEdit(r)">改</button>
                  </td>
                  <td>
                    <div class="rule-calc">{{ ruleCalcText(r) }}</div>
                    <div class="rule-mode">基数：{{ r.metric }} · {{ ruleMode(r) }}</div>
                  </td>
                  <td>{{ r.scope }}</td>
                </tr>
              </template>
              <tr v-if="!commRules.rules.length">
                <td colspan="4" class="muted">这家公司还没有可用的提成规则。</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="rule-tip">费率改一处、全员生效，不能给某一个人单独调 —— 要给某人特殊政策，请在提成单里单独说明，别动规则。已定稿月份用的那一版规则锁死不改，要调就新建版本。</div>

        <!-- 变更流水：谁在什么时候把什么从多少改到多少 -->
        <div class="sec-hd" v-if="(commRules.logs || []).length">
          <h2>变更流水</h2><span class="desc">规则改动全部留痕，改错了能倒查到人和时间</span>
        </div>
        <div class="table-wrap" v-if="(commRules.logs || []).length">
          <table class="tbl comm-log-tbl">
            <colgroup><col style="width:110px"><col style="width:100px"><col style="width:170px"><col><col style="width:130px"></colgroup>
            <thead><tr><th>时间</th><th>动作</th><th>版本</th><th>改了什么</th><th>操作人</th></tr></thead>
            <tbody>
              <tr v-for="lg in commRules.logs" :key="lg.id">
                <td class="muted">{{ (lg.created_at || '').slice(0, 16) }}</td>
                <td>{{ ruleActCN(lg.action) }}</td>
                <td>{{ lg.effective_month }} 起</td>
                <td>{{ ruleLogText(lg) }}</td>
                <td class="muted">{{ lg.operator || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ④ 手工录入：舟谱只管进销存，提成数只能人带进来。
           这一页只「带数进来 + 跟工资表对账」，绝不动工资表的钱。 -->
      <div v-else class="comm-panel">
        <div class="sec-hd">
          <h2>手工录入本月提成</h2>
          <span class="desc">
            从 Excel 复制「姓名 + 金额」两列粘进来即可 ·
            录入只用于对账，<b>不改工资表金额</b>
          </span>
        </div>

        <div class="ep-bar">
          <div class="eb-info">
            <span class="eb-l">本月该有提成的人</span>
            <b class="eb-v">{{ commEntry.payroll_staff.length }} 人</b>
            <span class="eb-s">
              <template v-if="commEntry.missing.length">
                还有 {{ commEntry.missing.length }} 人没录：{{ commEntry.missing.join('、') }}
              </template>
              <template v-else>全部已录入 ✓</template>
            </span>
          </div>
          <div class="eb-acts">
            <button class="btn btn-sm" :disabled="entryBusy || isFinal" @click="fillFromPayroll">
              带入全员（金额留空）
            </button>
            <button class="btn btn-sm" :disabled="entryBusy || isFinal || !entryRows.length" @click="clearEntries">
              清空本月录入
            </button>
          </div>
        </div>

        <!-- 粘贴区 -->
        <div class="ep-paste">
          <div class="ep-hd">
            <b>① 粘贴</b>
            <span class="ep-tip">
              一行一个人，姓名在前、金额在后，中间用 Tab（Excel 直接复制）或空格隔开。
              导购可以只填「合计」，也可以填两列（销量提成 + 单品提成）。
            </span>
          </div>
          <textarea v-model="entryPaste" class="ep-ta" rows="6"
                    :disabled="isFinal" :placeholder="pastePlaceholder"></textarea>
          <div class="ep-paste-acts">
            <div class="ep-mode">
              <span class="ep-mode-l">金额含义</span>
              <label class="ep-radio"><input v-model="entryMode" type="radio" value="amount" :disabled="isFinal"> 提成金额</label>
              <label class="ep-radio"><input v-model="entryMode" type="radio" value="base" :disabled="isFinal"> 销量 / 净销（按费率算）</label>
            </div>
            <div class="ep-btns">
              <button class="btn btn-sm" :disabled="entryBusy || isFinal || !entryPaste.trim()" @click="parseEntryPaste">
                解析成表格
              </button>
            </div>
          </div>
          <div v-if="entryParseMsg" class="ep-msg" :class="{ bad: entryParseBad }">{{ entryParseMsg }}</div>
        </div>

        <!-- 录入表 -->
        <div class="sec-hd"><h2>② 核对</h2>
          <span class="desc">基数和费率都能改；改了基数就按费率重算提成，这一行会标出来是哪一种</span>
        </div>
        <div class="table-wrap">
          <table class="tbl comm-tbl ep-tbl">
            <!-- 列宽总和 = min-width，浏览器才不会把余量摊给最后一列把「删」挤掉 -->
            <colgroup>
              <col style="width:120px"><col style="width:62px"><col style="width:150px">
              <col style="width:100px"><col style="width:72px">
              <col style="width:110px"><col style="width:92px"><col style="width:110px">
              <col style="width:78px"><col style="width:56px">
            </colgroup>
            <thead><tr>
              <th>姓名</th><th>类别</th><th>门店 / 岗位</th>
              <th class="num">基数</th><th class="num">费率</th>
              <th class="num">提成</th><th class="num">单品提成</th><th class="num">合计</th>
              <th>怎么来的</th><th></th>
            </tr></thead>
            <tbody>
              <tr v-if="!entryRows.length">
                <td colspan="10" class="comm-empty">
                  还没有录入。把提成明细粘到上面点「解析成表格」，或点「带入全员」按人填。
                </td>
              </tr>
              <tr v-for="(r, i) in entryRows" :key="r.name + i" :class="{ 'ep-bad': r._err }">
                <td><b>{{ r.name }}</b></td>
                <td><span class="tag" :class="kindTag(r.kind)">{{ kindCN(r.kind) }}</span></td>
                <td class="comm-store">
                  <template v-if="r.store">{{ r.store }}</template>
                  <span v-else-if="r.kind !== 'biz'">{{ roleCN(r.role) }}</span>
                  <span v-else class="ep-dash">—</span>
                </td>
                <td class="num">
                  <input v-model="r.base_amount" class="inp ep-num" :disabled="isFinal"
                         @change="onBaseChange(r)" placeholder="—">
                </td>
                <td class="num">
                  <input v-model="r.rate_pct" class="inp ep-num" :disabled="isFinal"
                         @change="onRateChange(r)" placeholder="—">
                </td>
                <td class="num">
                  <input v-model="r.amount" class="inp ep-num" :disabled="isFinal"
                         @change="r.calc_mode = 'amount'" placeholder="0">
                </td>
                <td class="num">
                  <input v-model="r.item_amount" class="inp ep-num" :disabled="isFinal" placeholder="0">
                </td>
                <td class="num"><b>{{ money(entryRowTotal(r)) }}</b></td>
                <td>
                  <span v-if="r._err" class="tag warn">{{ r._err }}</span>
                  <span v-else-if="r.calc_mode === 'base'" class="ep-mode-tag">按费率算</span>
                  <span v-else class="ep-mode-tag muted">手填</span>
                </td>
                <td><span class="act" @click="entryRows.splice(i, 1)">删</span></td>
              </tr>
              <tr v-if="entryRows.length" class="comm-sum">
                <td colspan="5"><b>合计（{{ entryRows.length }} 人）</b></td>
                <td class="num"><b>{{ money(entrySum.amount) }}</b></td>
                <td class="num"><b>{{ money(entrySum.item) }}</b></td>
                <td class="num"><b>{{ money(entrySum.total) }}</b></td>
                <td colspan="2"></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="ep-save">
          <button class="btn btn-primary" :disabled="entryBusy || isFinal || !entryRows.length" @click="saveEntries">
            {{ entryBusy ? '保存中…' : '③ 保存本月录入' }}
          </button>
          <span class="ep-save-tip">
            保存只写「录入」这一份，工资表里已经发出去的钱一分不动。
            金额对不上的人会在下面标红，核完再存档提成单。
          </span>
        </div>

        <!-- 对账 -->
        <div class="sec-hd"><h2>④ 与工资表对账</h2>
          <span class="desc">业务员比「提成原值」，导购/代管比「工资表提成」；差 0 才算对上</span>
        </div>
        <div v-if="commEntry.rows.length" class="ep-recon" :class="{ bad: !commEntry.recon.ok }">
          <span class="er-l">录入合计</span><b>{{ money(commEntry.recon.entry_total) }}</b>
          <span class="er-op">vs</span>
          <span class="er-l">工资表合计</span><b>{{ money(commEntry.recon.pay_total) }}</b>
          <span class="er-op">→</span>
          <template v-if="commEntry.recon.ok">
            <span class="er-ok">✓ 差额 ¥0.00，可以存档提成单</span>
          </template>
          <template v-else>
            <span class="er-bad">
              ⛔ 差 {{ money(commEntry.recon.diff) }}，{{ commEntry.recon.bad_count }} 人对不上
            </span>
          </template>
        </div>
        <div class="table-wrap">
          <table class="tbl comm-tbl ep-recon-tbl">
            <colgroup>
              <col style="width:150px"><col style="width:64px">
              <col><col><col><col>
            </colgroup>
            <thead><tr>
              <th>姓名</th><th>类别</th>
              <th class="num">录入提成</th><th class="num">工资表</th>
              <th class="num">差额</th><th>对账依据</th>
            </tr></thead>
            <tbody>
              <tr v-if="!commEntry.rows.length">
                <td colspan="6" class="comm-empty">还没有录入，先在上面粘一版。</td>
              </tr>
              <tr v-for="r in commEntry.rows" :key="'rc-' + r.name" :class="{ 'ep-bad': Math.abs(r.diff) > 0.01 }">
                <td><b>{{ r.name }}</b></td>
                <td><span class="tag" :class="kindTag(r.kind)">{{ kindCN(r.kind) }}</span></td>
                <td class="num">{{ money(r.total) }}</td>
                <td class="num">{{ money(r.pay_amount) }}</td>
                <td class="num" :class="{ warn: Math.abs(r.diff) > 0.01 }">
                  {{ Math.abs(r.diff) <= 0.01 ? '¥0.00' : (r.diff > 0 ? '+' : '−') + money(Math.abs(r.diff)) }}
                </td>
                <td class="muted">
                  {{ r.pay_label }}<template v-if="r.pay_item">（主 {{ money(r.pay_main) }} + 单品 {{ money(r.pay_item) }}）</template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="note-inline pm-note">
          业务员这行的「工资表」是<b>提成原值</b>（未扣货损的 L），不是实发的 M ——
          拿实发数去比会永远差一个货损扣减。导购和代管没有货损，直接比工资表那一列。
        </div>
      </div>
    </template>

    <!-- 导入工资表弹层 -->
    <Modal :show="openImp" :title="impStep === 'pick' ? '导入月度工资表' : '核对无误再导入'" :width="760" @close="closeImp">
      <!-- 第一步：选文件 + 定月份和口径日 -->
      <div v-if="impStep === 'pick'" class="imp-form">
        <label class="imp-field">
          <span class="imp-lb">这笔工资是哪个月</span>
          <input v-model="impMonth" class="input imp-input" type="month" />
        </label>
        <label class="imp-field">
          <span class="imp-lb">口径确定日</span>
          <input v-model="impCaliber" class="input imp-input" type="date" />
          <span class="imp-hint">你确认这版算法是哪天定的。会记进台账，隔半年回来对账时能看出这月按哪天定的规矩算。</span>
        </label>
        <div class="imp-field">
          <span class="imp-lb">工资表文件</span>
          <input ref="impFileEl" class="input" type="file" accept=".xlsx,.xls" @change="onPickFile" />
          <span class="imp-hint">读表里「工资汇总」那张表。各项按表头名字认列，不看你把列排在第几个；认不出的会在这里列出来。</span>
        </div>
        <div v-if="impError" class="imp-msg bad">{{ impError }}</div>
      </div>

      <!-- 第二步：核对解析结果 -->
      <div v-else class="imp-preview">
        <div class="imp-sum">
          <div><span>识别人数</span><b>{{ impPreview.count }} 人</b></div>
          <div><span>应发合计</span><b>{{ money(impPreview.gross) }}</b></div>
          <div><span>现金收入合计</span><b>{{ money(impPreview.cash) }}</b></div>
          <div><span>收入合计</span><b>{{ money(impPreview.income_total) }}</b></div>
        </div>

        <div class="imp-cols">
          <span class="imp-cols-lb">认出 {{ impPreview.found }} 项</span>
          <template v-if="impPreview.missingList.length">
            <span class="imp-cols-lb bad">这 {{ impPreview.missingList.length }} 项没认出来，会按 0 算：</span>
            <span v-for="f in impPreview.missingList" :key="f" class="tag miss">{{ f }}</span>
          </template>
          <span v-else class="imp-cols-lb ok">· 表里有的项全都对上了</span>
        </div>

        <div v-if="impPreview.warns.length" class="imp-msg warn">
          <b>有 {{ impPreview.warns.length }} 条要留意，导入前先看一眼：</b>
          <ul><li v-for="(w, i) in impPreview.warns" :key="i">{{ w }}</li></ul>
        </div>

        <div class="table-wrap imp-table">
          <table class="tbl">
            <thead><tr><th>姓名</th><th>岗位</th><th class="num">应发</th><th class="num">现金收入</th><th class="num">收入合计</th></tr></thead>
            <tbody>
              <tr v-for="r in impPreview.rows" :key="r.name">
                <td><b>{{ r.name }}</b></td>
                <td>{{ roleCN(r.role) }}</td>
                <td class="num">{{ money(r.gross) }}</td>
                <td class="num">{{ money(r.cash) }}</td>
                <td class="num">{{ money(r.income_total) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="imp-hint imp-foot-hint">
          <template v-if="impPreview.count > impPreview.rows.length">上面只列前 {{ impPreview.rows.length }} 人，共 {{ impPreview.count }} 人。</template>
          导入后同月同名的行会按这次的表覆盖，不会重复累加。
        </div>
      </div>

      <template #footer>
        <button class="btn" @click="closeImp">取消</button>
        <button v-if="impStep === 'preview'" class="btn" @click="backToPick">返回重选</button>
        <button v-if="impStep === 'pick'" class="btn btn-primary" :disabled="!impFile || impParsing" @click="parseImp">
          {{ impParsing ? '正在读表…' : '读取并核对' }}
        </button>
        <button v-else class="btn btn-primary" :disabled="impSaving || !impPreview.count" @click="doImport">
          {{ impSaving ? '正在导入…' : `确认导入 ${impPreview.count} 人` }}
        </button>
      </template>
    </Modal>

    <!-- 新建模板弹层 -->
    <Modal :show="openTpl" title="新建岗位模板" :width="520" @close="openTpl = false">
      <div class="tpl-form">
        <label>模板名称<input v-model="newTpl.name" class="input" placeholder="如：业务员模板" /></label>
        <label>适用岗位<input v-model="newTpl.role" class="input" placeholder="如：业务员 / 导购 / 职能" /></label>
        <div class="tpl-tip">算法项按岗位在工资设置里配置，新建后可给员工套用。</div>
      </div>
      <template #footer>
        <button class="btn" @click="openTpl = false">取消</button>
        <button class="btn btn-primary" @click="createTpl">创建</button>
      </template>
    </Modal>

    <!-- 改费率弹窗。为什么不用行内编辑：规则表最小宽 760px，行内的「保存」
         会被推到 560px 视口之外直接看不见（真机踩过）。 -->
    <Modal :show="showRuleEdit" title="修改提成费率" :width="520" @close="showRuleEdit = false">
      <div class="re-modal">
        <div class="rm-row"><span class="rm-l">规则</span><b>{{ ruleEdit.name }}</b></div>
        <div class="rm-row">
          <span class="rm-l">费率</span>
          <b class="rm-old">{{ pct(ruleEdit.oldRate) }}</b>
          <span class="rm-arrow">→</span>
          <b class="rm-new">{{ ruleEdit.rate || '?' }}%</b>
        </div>
        <label class="rm-f">
          <span>新费率（填百分数，如 2.5）</span>
          <input v-model="ruleEdit.rate" class="input" placeholder="如 2.5">
        </label>
        <label class="rm-f">
          <span>为什么改（必填，会记进变更流水）</span>
          <input v-model="ruleEdit.reason" class="input" placeholder="例如 12 月起导购提成调到 2.5%" maxlength="120">
        </label>
        <div class="rm-tip">改的是「{{ commRules.effective_month }} 起生效」这一版，改完全员按新费率算。已定稿月份的规则不会被改。</div>
      </div>
      <template #footer>
        <button class="btn" @click="showRuleEdit = false">取消</button>
        <button class="btn btn-primary" :disabled="ruleActing" @click="saveRuleEdit">
          {{ ruleActing ? '保存中…' : '保存' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Modal from '../components/Modal.vue'
import { toast } from '../store'
import { payrollModuleApi } from '../api/modules'
import { PAYROLL_SEED } from '../data/payrollSeed'

const route = useRoute()
const router = useRouter()

const TABS = ['dashboard', 'settings', 'list', 'commission']
// 页内切换条的文案与顺序：与侧栏「核算 › 薪酬」弹窗里的四条一一对应，改这里就够。
const TAB_ITEMS = [
  { key: 'dashboard', name: '工资仪表盘' },
  { key: 'settings', name: '工资设置' },
  { key: 'list', name: '工资列表' },
  { key: 'commission', name: '提成' },
]
const mainTab = ref('dashboard')
function tabFromUrl(q) { const t = String((q && q.tab) || ''); return TABS.indexOf(t) >= 0 ? t : 'dashboard' }
mainTab.value = tabFromUrl(route.query)
watch(() => (route.query || {}).tab, () => { mainTab.value = tabFromUrl(route.query) })
// 切到「提成」页签才加载（三个子页签各自懒加载，避免进页面就打 3 个接口）
watch(mainTab, (t) => { if (t === 'commission') { loadCommission(); loadRuns() } })
function goTab(t) {
  const cur = String((route.query || {}).tab || '')
  const want = t === 'dashboard' ? '' : t
  if (cur === want) return
  const q = { ...(route.query || {}) }
  if (t === 'dashboard') delete q.tab; else q.tab = t
  router.replace({ path: route.path, query: q })
}

const month = ref(PAYROLL_SEED.month)
const monthOptions = ref([PAYROLL_SEED.month])
const loading = ref(false)
const summary = ref({ ...PAYROLL_SEED.summary })
const employees = ref([])
const trend = ref([])
const comp = ref({})
const calibers = ref(PAYROLL_SEED.calibers || [])
// 口径「版本」以前存的是工资表流水号（v6）—— 只有做表的人自己知道 v1~v6 是什么，
// 放在界面上对老板、会计、员工都是零信息。改成存/显示**口径确定日**，
// 一句话说清「这份工资是按哪天拍板的口径算的」，跨月对比也自然有序。
const caliberDate = ref('')
const caliberLabel = computed(() => {
  const d = fmtCaliberDate(caliberDate.value)
  return d ? `按 ${d}定的口径` : ''
})

const openDetail = ref('')
const detailRec = ref({})
const detailLoading = ref(false)
const detailItems = [
  { k: 'base', n: '基本工资', src: '档案/折算' },
  { k: 'sale_bonus', n: '销售目标奖金', src: '按完成率' },
  { k: 'proc_bonus', n: '过程目标奖金', src: '模板/手工' },
  { k: 'tel', n: '电话费', src: '岗位定额' },
  { k: 'sale_comm', n: '销量提成', src: '提成明细' },
  { k: 'item_comm', n: '单品提成', src: '单品明细' },
  { k: 'other', n: '其它补贴', src: '手工' },
  { k: 'deduct', n: '考勤扣除', src: '手工', neg: true },
  { k: 'si_self', n: '社保个人', src: '口径字典', neg: true },
  { k: 'mi_self', n: '医保个人', src: '口径字典', neg: true },
  { k: 'co_si', n: '公司承担社保', src: '口径字典' },
  { k: 'co_mi', n: '公司承担医保', src: '口径字典' },
]

const setSub = ref('emp')
const empConfigs = ref([])
const templates = ref([])
const openTpl = ref(false)
const newTpl = ref({ name: '', role: '' })
const monthRows = ref([])

/* ═══════════════ 提成页签（第 4 个 tab）═══════════════
   三个子页签：提成单 / 货损系数 / 提成规则。
   🔴 数据口径：L=提成单原值、M=并入工资的销量提成（已扣货损）。
   F/J/K 不在这里造 —— 货损系数子页签直接读 loss_accounting 的 summary，
   与货损核算页同源一个数（恒等式⑤）；后端 comm/coef 只是同一公式的实时派生，
   两者应逐人吻合。提成单页的对账条：L → 扣减 → M，差额必须为 0。 */
const commSub = ref('bill')
const commLoading = ref(false)
/* 提成页的空态：字段必须写全。少写一个键（比如 staff）= 界面上某块整块消失，
   而 build / 文案守卫 / md5 全绿也发现不了 —— 只有真机看节点才知道。 */
const EMPTY_COMM = {
  lines: [], staff: [], guide: [], recon: {}, source_note: '', run: null,
  identities: null, guide_split: { qty_total: 0, item_total: 0, total: 0 },
  month_status: { status: 'draft' },
  // P3 口径拆分（业务员/导购/代管/单品）。少一个键会让「提成构成」整块消失，
  // 所以字段写全 —— 包括代管那组（费率、反推销量、门店名）。
  split: {
    sale: 0, store: 0, agent: 0, item: 0, rule_total: 0, total: 0,
    sale_cnt: 0, store_cnt: 0, agent_cnt: 0,
    agent_base: 0, agent_base_derived: false, agent_rate: null, agent_stores: [],
    unclassified: 0, unclassified_names: [], split_source: 'stored',
  },
}
const commOverview = ref({ ...EMPTY_COMM })
const commCoef = ref({ rows: [], totals: {}, basis_label: '', hint: '' })
const EMPTY_RULES = {
  rules: [], effective_month: '', versions: [], is_fallback: false,
  logs: [], note: '', kind_labels: {},
}
const commRules = ref({ ...EMPTY_RULES })

/* ═══ P4 手工录入（舟谱只管进销存，提成数只能人带进来）═══
   这一页的底线：只「带数进来 + 跟工资表对账」，绝不反写工资表金额。
   工资表里的钱已经发出去了，录入台没有资格动它。 */
const EMPTY_ENTRY = {
  rows: [], payroll_staff: [], missing: [], recon: {},
  rates: { store: null, agent: null }, month_status: { status: 'draft' }, note: '',
}
const commEntry = ref({ ...EMPTY_ENTRY })
const entryRows = ref([])          // 编辑中的行（保存前只在前端）
const entryPaste = ref('')         // 粘贴区原文
const entryMode = ref('amount')    // amount=粘的是提成金额；base=粘的是销量/净销
const entryBusy = ref(false)
const entryParseMsg = ref('')
const entryParseBad = ref(false)
// 粘什么样子进来：三行真格式的样例，比一句「请按格式粘贴」有用得多
const pastePlaceholder = '赵艳\t524.43\n柏万红\t906.57\t540.50\n刘善涛\t3871.71'

// 规则编辑态：一次只改一条，改完必须写原因（费率是钱的事）
const ruleEdit = ref({ id: 0, name: '', oldRate: null, rate: '', reason: '' })
const showRuleEdit = ref(false)
const ruleNew = ref({ open: false, month: '', reason: '' })
const ruleActing = ref(false)
const coefLoading = ref(false)
const openCommDetail = ref('')   // 展开的提成单行（按姓名）
const openGuideItems = ref(false) // 导购单品明细展开
// 提成单存档（一月一份：老板 2026-11-18 定 A）
const commRuns = ref([])
const runActing = ref(false)
// 货损系数页的口径说明（A+C 已定：年度基期发钱，当月结构只对照）
const COMM_BASIS = '年度基期'

async function loadCommission() {
  commLoading.value = true
  try {
    const d = await payrollModuleApi.commOverview(month.value)
    commOverview.value = d
  } catch (e) {
    commOverview.value = { ...EMPTY_COMM }
  } finally { commLoading.value = false }
}
async function loadCoef() {
  coefLoading.value = true
  try {
    const d = await payrollModuleApi.commCoef(month.value)
    commCoef.value = d
  } catch (e) {
    commCoef.value = { rows: [], totals: {}, basis_label: '', hint: '' }
  } finally { coefLoading.value = false }
}
async function loadRules() {
  try { commRules.value = await payrollModuleApi.commRules(month.value) }
  catch (e) { commRules.value = { ...EMPTY_RULES } }
}
function onCommSub(sub) {
  commSub.value = sub
  if (sub === 'coef') loadCoef()
  if (sub === 'rules') loadRules()
  if (sub === 'entry') loadEntries()
}

/* ═══ P4 手工录入 ═══ */

// 姓名归一化：工资表里代管叫「赵艳（代管·佰品优神农店）」，老板粘的只会是「赵艳」，
// 直接 === 匹配会一个人都对不上。去掉括号注释和空格再比。
function nameKey(n) {
  return String(n || '')
    .replace(/[（(][^（）()]*[）)]/g, '')
    .replace(/\s+/g, '')
}

function kRow(r) { return nameKey(r.name) }

// 该录的人（来自工资表）建索引，用来判断粘进来的名字认不认识、类别是什么
function staffMap() {
  const m = new Map()
  for (const s of (commEntry.value.payroll_staff || [])) m.set(nameKey(s.name), s)
  return m
}

async function loadEntries() {
  entryBusy.value = true
  try {
    const d = await payrollModuleApi.commEntries(month.value)
    commEntry.value = d
    entryRows.value = (d.rows || []).map(x => ({
      name: x.name, role: x.role, kind: x.kind, store: x.store || '',
      base_amount: x.base_amount == null ? '' : String(x.base_amount),
      rate_pct: x.rate == null ? '' : String(+(x.rate * 100).toFixed(6)),
      amount: String(x.amount || 0),
      item_amount: String(x.item_amount || 0),
      calc_mode: x.calc_mode || 'amount',
      _err: '',
    }))
  } catch (e) {
    commEntry.value = { ...EMPTY_ENTRY }
  } finally { entryBusy.value = false }
}

// 数字解析：容忍 ¥、千分位逗号、「元」
function numOf(cell) {
  const v = String(cell == null ? '' : cell).replace(/[¥￥,\s元]/g, '')
  if (!v || !/^-?\d+(\.\d+)?$/.test(v)) return null
  return parseFloat(v)
}

// 一行拆列：Excel 复制一定是 Tab；手打可能是空格/逗号/顿号。
// 注意不能一上来就按单空格切 —— 「赵艳  524.43」两个空格和一个空格都要吃。
function splitCells(line) {
  if (line.includes('\t')) return line.split('\t').map(t => t.trim()).filter(Boolean)
  return line.split(/[,，;；、]+|\s+/).map(t => t.trim()).filter(Boolean)
}

function parseEntryPaste() {
  entryParseMsg.value = ''
  entryParseBad.value = false
  const lines = String(entryPaste.value || '').split('\n').map(x => x.trim()).filter(Boolean)
  if (!lines.length) { entryParseMsg.value = '粘贴区是空的。'; entryParseBad.value = true; return }

  const byName = staffMap()
  const picked = new Map()
  const unknown = []
  const badNum = []

  for (const ln of lines) {
    const cells = splitCells(ln)
    if (!cells.length) continue
    // 跳过表头（「姓名 金额」这类整行没有一个数字）
    if (cells.length >= 1 && numOf(cells[0]) === null && cells.slice(1).every(c => numOf(c) === null)) {
      if (/姓名|金额|提成|销量|合计/.test(ln)) continue
    }
    const rawName = cells[0]
    const nums = cells.slice(1).map(numOf).filter(v => v !== null)
    if (numOf(rawName) !== null) { badNum.push(`「${ln}」没写姓名`); continue }
    if (!nums.length) { badNum.push(`「${rawName}」后面没有金额`); continue }

    const k = nameKey(rawName)
    const st = byName.get(k)
    if (!st) { unknown.push(rawName); continue }
    if (picked.has(k)) { badNum.push(`「${rawName}」出现两次`); continue }

    const kind = st.kind || 'biz'
    const rate = kind === 'store' ? commEntry.value.rates.store
      : kind === 'agent' ? commEntry.value.rates.agent : null
    let base = '', amount = 0, item = 0, mode = 'amount'

    if (entryMode.value === 'base') {
      base = String(nums[0])
      const r = Number(rate || 0)
      amount = r > 0 ? Math.round(nums[0] * r * 100) / 100 : 0
      if (nums.length > 1) item = nums[1]
      mode = 'base'
    } else {
      amount = nums[0]
      if (nums.length > 1) item = nums[1]
    }
    picked.set(k, {
      name: st.name, role: st.role || '', kind, store: st.store || '',
      base_amount: base,
      rate_pct: rate == null ? '' : String(+(rate * 100).toFixed(6)),
      amount: String(amount), item_amount: String(item || 0),
      calc_mode: mode, _err: '',
    })
  }

  // 按 业务员 → 导购 → 代管 排，跟提成单一页的顺序一致
  const order = { biz: 0, store: 1, agent: 2 }
  entryRows.value = [...picked.values()].sort(
    (a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.name.localeCompare(b.name, 'zh'))

  const msgs = []
  if (entryRows.value.length) msgs.push(`识别出 ${entryRows.value.length} 人`)
  if (unknown.length) {
    msgs.push(`${unknown.length} 人在工资表里找不到：${unknown.join('、')}`)
    entryParseBad.value = true
  }
  if (badNum.length) {
    msgs.push(badNum.join('；'))
    entryParseBad.value = true
  }
  entryParseMsg.value = msgs.join(' · ') || '没有识别出任何一行，检查一下格式。'
  if (!entryRows.value.length) entryParseBad.value = true
}

function rateOfRow(r) {
  const v = parseFloat(r.rate_pct)
  return isNaN(v) ? null : v / 100
}

// 改基数 → 按费率重算提成，并标成「按费率算」（不能悄悄改掉手填的数）
function onBaseChange(r) {
  const base = parseFloat(r.base_amount)
  const rate = rateOfRow(r)
  if (isNaN(base) || base === 0 || rate == null) return
  r.amount = String(Math.round(base * rate * 100) / 100)
  r.calc_mode = 'base'
}

// 改费率 → 只有本来就是「按费率算」的行才跟着变，手填金额的行不动
function onRateChange(r) {
  if (r.calc_mode !== 'base') return
  onBaseChange(r)
}

function entryRowTotal(r) {
  return (parseFloat(r.amount) || 0) + (parseFloat(r.item_amount) || 0)
}

const entrySum = computed(() => {
  let amount = 0, item = 0
  for (const r of entryRows.value) {
    amount += parseFloat(r.amount) || 0
    item += parseFloat(r.item_amount) || 0
  }
  return {
    amount: Math.round(amount * 100) / 100,
    item: Math.round(item * 100) / 100,
    total: Math.round((amount + item) * 100) / 100,
  }
})

// 把工资表里该有提成的人全带出来、金额留空 —— 老板照着一行行填，不用记有谁
function fillFromPayroll() {
  const cur = new Map(entryRows.value.map(r => [nameKey(r.name), r]))
  const rows = (commEntry.value.payroll_staff || []).map(s => {
    const hit = cur.get(nameKey(s.name))
    if (hit) return hit
    const kind = s.kind || 'biz'
    const rate = kind === 'store' ? commEntry.value.rates.store
      : kind === 'agent' ? commEntry.value.rates.agent : null
    return {
      name: s.name, role: s.role || '', kind, store: s.store || '',
      base_amount: '',
      rate_pct: rate == null ? '' : String(+(rate * 100).toFixed(6)),
      amount: '', item_amount: '', calc_mode: 'amount', _err: '',
    }
  })
  const order = { biz: 0, store: 1, agent: 2 }
  entryRows.value = rows.sort(
    (a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.name.localeCompare(b.name, 'zh'))
  entryParseMsg.value = `已带入 ${rows.length} 人，金额留空，请逐行填。`
  entryParseBad.value = false
}

async function saveEntries() {
  if (!entryRows.value.length) return
  const bad = entryRows.value.filter(r => !String(r.amount).trim() && !String(r.item_amount).trim())
  if (bad.length) {
    entryParseMsg.value = `这些人还没填金额：${bad.map(r => r.name).join('、')}`
    entryParseBad.value = true
    return
  }
  entryBusy.value = true
  entryParseMsg.value = ''
  try {
    const payload = entryRows.value.map(r => ({
      name: r.name, kind: r.kind, store: r.store || '',
      base_amount: r.base_amount === '' ? null : Number(r.base_amount),
      // 率回传原值，别在这里 round（0.025 舍成 0.03 是踩过三次的坑）
      rate: rateOfRow(r),
      amount: Number(r.amount) || 0,
      item_amount: Number(r.item_amount) || 0,
      calc_mode: r.calc_mode, source: 'paste',
    }))
    const d = await payrollModuleApi.commEntriesSave({ month: month.value, rows: payload })
    entryParseMsg.value = d.message || '已保存'
    entryParseBad.value = false
    await loadEntries()
    await loadCommission()
  } catch (e) {
    entryParseMsg.value = e?.message || '保存失败，检查一下有没有工资表里没有的人。'
    entryParseBad.value = true
  } finally { entryBusy.value = false }
}

async function clearEntries() {
  if (!confirm(`清空 ${month.value} 的提成录入？只清录入，工资表不动。`)) return
  entryBusy.value = true
  try {
    await payrollModuleApi.commEntriesClear(month.value)
    entryRows.value = []
    entryPaste.value = ''
    entryParseMsg.value = '已清空本月录入。'
    entryParseBad.value = false
    await loadEntries()
  } catch (e) {
    entryParseMsg.value = e?.message || '清空失败'
    entryParseBad.value = true
  } finally { entryBusy.value = false }
}

/* ═══ 规则编辑（P3）═══
   费率是钱的事：改之前必须说为什么，改完记一条流水。
   旧月份不受影响不是靠代码判断，是靠「改规则＝新增版本」这个结构。 */
function ruleKindCN(k) {
  return { biz: '业务员', store: '导购', agent: '代管', item: '单品' }[k] || k || '—'
}
function ruleCalcText(r) {
  // 阶梯：优先用后端给的中文档位文案，没有再按 min/rate 拼
  if (r.tiers && r.tiers.length) {
    return r.tiers.map(t => t.label || `满 ${t.min} 提 ${pct(t.rate)}`).join(' · ')
  }
  if (r.unit_price != null) {
    const th = r.unit_threshold != null ? `满 ${r.unit_threshold} 单位起，` : ''
    return `${th}每单位 ¥${r.unit_price}`
  }
  if (r.rate != null) return `净销 × ${pct(r.rate)}`
  return '未定价'
}
function ruleActCN(a) {
  return { publish: '发布新版本', update: '修改费率' }[a] || a || '—'
}
function ruleLogText(lg) {
  try {
    if (lg.action === 'publish') {
      const after = JSON.parse(lg.after_json || '[]')
      return `发布 ${lg.effective_month} 起生效的规则，共 ${(after || []).length} 条`
    }
    const b = JSON.parse(lg.before_json || '{}')
    const a = JSON.parse(lg.after_json || '{}')
    const chg = []
    if (b.rate !== a.rate) chg.push(`费率 ${pct(b.rate)} → ${pct(a.rate)}`)
    if (b.unit_price !== a.unit_price) chg.push(`单价 ${b.unit_price} → ${a.unit_price}`)
    if (b.name !== a.name) chg.push(`名称 ${b.name} → ${a.name}`)
    if (b.note !== a.note) chg.push('说明更新')
    return `${a.name || b.name || '规则'}：${chg.join('；') || '内容更新'}${lg.reason ? `（${lg.reason}）` : ''}`
  } catch (e) { return '内容更新' }
}
function openRuleEdit(r) {
  // 率转百分数并**去掉多余的零**：0.02 → "2"，0.025 → "2.5"。
  // 不能直接 toFixed(2)：2.125% 会被截成 "2.13" ——
  // 编辑框里显示的数必须就是会被保存的那个数。
  const p = Math.round(Number(r.rate) * 100 * 1e6) / 1e6
  ruleEdit.value = { id: r.id, name: r.name, oldRate: r.rate, rate: String(p), reason: '' }
  showRuleEdit.value = true
}
async function saveRuleEdit() {
  const r = commRules.value.rules.find(x => x.id === ruleEdit.value.id)
  if (!r) return
  const num = Number(ruleEdit.value.rate)
  if (!ruleEdit.value.rate || isNaN(num) || num < 0 || num > 100) {
    toast('费率要填 0 到 100 之间的百分数，比如 2.5'); return
  }
  if (!ruleEdit.value.reason.trim()) { toast('请写一句改的原因，这句话会记进变更流水'); return }
  ruleActing.value = true
  try {
    // 🔴 传原值（/100），不要在中间做任何四舍五入：0.025 舍成 0.03 就是 2.5% 变 3%
    await payrollModuleApi.commRuleUpdate(ruleEdit.value.id, {
      rate: num / 100, reason: ruleEdit.value.reason.trim(),
    })
    showRuleEdit.value = false
    ruleEdit.value = { id: 0, name: '', oldRate: null, rate: '', reason: '' }
    await loadRules()
    toast('费率已改，变更已留痕')
  } catch (e) {
    toast(e?.message || '改费率失败')
  } finally { ruleActing.value = false }
}
function openRuleNew() {
  // 默认给下个月，避免手填格式错
  const d = new Date()
  d.setMonth(d.getMonth() + 1)
  ruleNew.value = { open: true, month: d.toISOString().slice(0, 7), reason: '' }
}
async function publishRuleNew() {
  if (!/^\d{4}-\d{2}$/.test(ruleNew.value.month)) { toast('生效月份要写成 2026-12 这样'); return }
  if (!ruleNew.value.reason.trim()) { toast('请写一句为什么要新建这一版'); return }
  if (!commRules.value.rules.length) { toast('当前没有可复制的规则'); return }
  ruleActing.value = true
  try {
    const rules = commRules.value.rules.map(r => ({
      kind: r.kind, name: r.name, scope: r.scope, metric: r.metric, mode: r.mode,
      rate: r.rate, tiers: r.tiers, unit_price: r.unit_price,
      unit_threshold: r.unit_threshold, note: r.note,
    }))
    await payrollModuleApi.commRulePublish({
      effective_month: ruleNew.value.month, rules, reason: ruleNew.value.reason.trim(),
    })
    ruleNew.value = { open: false, month: '', reason: '' }
    await loadRules()
    toast('新版本已发布，历史月份不受影响')
  } catch (e) {
    toast(e?.message || '发布失败')
  } finally { ruleActing.value = false }
}

/* ═══ 提成单存档（一月一份）═══
   存档 = 冻结。存下来就按这张单发钱，之后改工资表或货损源头都不会动它。
   作废只改状态、不删档，必须写原因 —— 以后要能回答「这张单为什么废了」。 */
async function loadRuns() {
  try {
    const d = await payrollModuleApi.commRuns('', 1)
    commRuns.value = d.runs || []
  } catch (e) { commRuns.value = [] }
}
async function doSaveRun() {
  if (runActing.value) return
  const m = month.value
  if (!window.confirm(`${m} 的提成单存档后金额就冻结了，之后改工资表或货损源头都不会改它。确定存档？`)) return
  runActing.value = true
  try {
    const d = await payrollModuleApi.commRunSave({ month: m, data_date: todayStr() })
    await Promise.all([loadCommission(), loadRuns()])
    window.alert(d.message || '已存档')
  } catch (e) {
    window.alert(e && e.message ? e.message : '存档失败，请稍后重试')
  } finally { runActing.value = false }
}
async function doVoidRun() {
  const r = commOverview.value.run
  if (!r) return
  await doVoidRunById({ id: r.id, month: month.value })
}
async function doVoidRunById(r) {
  if (runActing.value) return
  const reason = window.prompt(
    `作废 ${r.month} 的提成单要写原因（会记在单据上，以后能查）。例如：口径定错、重算后金额变了`, '')
  if (reason === null) return
  if (!String(reason).trim()) { window.alert('必须写原因才能作废'); return }
  runActing.value = true
  try {
    const d = await payrollModuleApi.commRunVoid(r.id, { reason: String(reason).trim() })
    await Promise.all([loadCommission(), loadRuns()])
    window.alert(d.message || '已作废')
  } catch (e) {
    window.alert(e && e.message ? e.message : '作废失败，请稍后重试')
  } finally { runActing.value = false }
}
/* ═══ 定稿 / 解锁（P2）═══
   定稿 = 本月工资与提成只读。要改必须先解锁并写原因 ——
   解锁等于「承认这笔已经发出去的钱要动」，没有理由就不该发生。 */
async function doFinalize(m) {
  const mm = (m && m.month) ? m.month : month.value
  if (!window.confirm(
    `${mm} 定稿后本月工资与提成全部只读：不能再导入工资表、不能再存档或作废提成单。\n` +
    `定稿是这个月「钱已经这么发了」的承诺。确定定稿？`)) return
  try {
    const d = await payrollModuleApi.monthFinalize(mm, {})
    await Promise.all([loadMonths(), mm === month.value ? loadCommission() : Promise.resolve()])
    window.alert(d.message || '已定稿')
  } catch (e) {
    window.alert(e && e.message ? e.message : '定稿失败，请稍后重试')
  }
}
async function doUnlockMonth(m) {
  const mm = (m && m.month) ? m.month : month.value
  const reason = window.prompt(
    `${mm} 已定稿，解锁要写原因（会记在月份上，以后能查）。\n例如：提成原值录错、口径调整后重算`, '')
  if (reason === null) return
  if (!String(reason).trim()) { window.alert('必须写原因才能解锁'); return }
  try {
    const d = await payrollModuleApi.monthUnlock(mm, { reason: String(reason).trim() })
    await Promise.all([loadMonths(), mm === month.value ? loadCommission() : Promise.resolve()])
    window.alert(d.message || '已解锁')
  } catch (e) {
    window.alert(e && e.message ? e.message : '解锁失败，请稍后重试')
  }
}
function doUnlock() { doUnlockMonth({ month: month.value }) }

/* ═══ 全员提成的小工具（P2）═══
   kind 是后端的分类键（biz/store/agent），绝不能直接摆到界面上 —— 业务人看不懂。 */
const KIND_CN = { biz: '业务员', store: '门店', agent: '代管' }
function kindCN(k) { return KIND_CN[k] || '其他' }
function kindTag(k) { return k === 'biz' ? 'ok' : '' }
function gapSum(g) {
  const d = (g && g.gap_detail) || []
  return r2(d.reduce((a, x) => a + Number(x.amount || 0), 0))
}
const commSum = computed(() => {
  const s = commOverview.value.staff || []
  return {
    source: r2(s.reduce((a, x) => a + (x.source_amount || 0), 0)),
    deduction: r2(s.reduce((a, x) => a + (x.deduction || 0), 0)),
    rule: r2(s.reduce((a, x) => a + (x.amount_rule || 0), 0)),
    item: r2(s.reduce((a, x) => a + (x.amount_item || 0), 0)),
    total: r2(s.reduce((a, x) => a + (x.amount_total || 0), 0)),
  }
})
const guideSum = computed(() => {
  const g = commOverview.value.guide || []
  return {
    net_sales: r2(g.reduce((a, x) => a + (x.net_sales || 0), 0)),
    base: r2(g.reduce((a, x) => a + (x.bill_base || 0), 0)),
    gap: r2(g.reduce((a, x) => a + gapSum(x), 0)),
  }
})
// 定稿状态：提成页所有写操作的唯一闸门
const isFinal = computed(() => ((commOverview.value.month_status || {}).status === 'final'))
/* 全员表的人数说明必须跟着数据走。
   🔴 写死「业务员 8 人 + 导购 5 人 + 代管 1 人」= 空数据租户也会看到这行字，
      等于凭空告诉别人「这家有 14 个人拿提成」。人数只能是算出来的。 */
const staffDesc = computed(() => {
  const s = commOverview.value.staff || []
  if (!s.length) return '本月工资表里没有任何人拿到提成'
  const c = { biz: 0, store: 0, agent: 0 }
  s.forEach(x => { if (c[x.kind] != null) c[x.kind] += 1 })
  const parts = []
  if (c.biz) parts.push(`业务员 ${c.biz} 人`)
  if (c.store) parts.push(`导购理货 ${c.store} 人`)
  if (c.agent) parts.push(`代管 ${c.agent} 人`)
  return `工资表里凡是拿到提成的都在这，一个不漏：${parts.join(' + ')}`
})

/* 所属岗位名：数据库里业务员存的是英文缩写 MS（给不懂英文的业务人看等于没写），
   映射成中文";其余岗位本来就是中文，原样显示。 */
const ROLE_CN = { MS: '业务员', 'ms': '业务员' }
function roleCN(v) { return v ? (ROLE_CN[v] || v) : '—' }
function pct(v) { return v == null ? '—' : (Number(v) * 100).toFixed(2) + '%' }
// 规则算法文案：后端给的 mode 已是中文，这里显式转成给人看的口径说明，
// 避免把内部字段名直接摆到界面上。
function ruleMode(r) {
  if (!r || !r.mode) return ''
  return '算法：' + r.mode
}
function coef6(v) { return v == null ? '—' : Number(v).toFixed(5) }
function delta(v) { return (v > 0 ? '+' : '') + money(v) }

const insuredCount = computed(() => employees.value.filter(e => (e.si_self || 0) > 0).length)
const pendingCount = computed(() => calibers.value.filter(c => c.pending && c.pending !== '—').length)
const compParts = computed(() => {
  const c = comp.value || {}
  const items = [
    { k: 'base', label: '基本', v: c.base || 0, color: 'var(--brand-6)' },
    { k: 'sale_comm', label: '提成', v: c.sale_comm || 0, color: 'var(--p)' },
    { k: 'bonus', label: '奖金', v: c.bonus || 0, color: 'var(--brand-4)' },
    { k: 'other', label: '其它', v: c.other || 0, color: 'var(--warn)' },
  ]
  const total = items.reduce((a, b) => a + b.v, 0) || 1
  return items.map(x => ({ ...x, pct: Math.round(x.v / total * 100) }))
})
const maxBar = computed(() => Math.max(1, ...trend.value.flatMap(t => [t.gross || 0, t.cash || 0])))

// A+C：主口径是年度基期（发放数），*_alt 是当月结构对照。差额 > 0 表示
// 「若按当月结构会少发」，文案必须把方向说人话，不能只摆一个负号。
function r2(v) { return Math.round(Number(v || 0) * 100) / 100 }
const altDiff = computed(() => r2((summary.value.cash || 0) - ((summary.value.alt_cash ?? summary.value.cash) || 0)))
const altDiffAbs = computed(() => Math.abs(altDiff.value))
const hasAlt = computed(() => Math.abs(altDiff.value) > 0.005)
const altDiffWord = computed(() => altDiff.value >= 0 ? '少发' : '多发')
function hasEmpAlt(r) { return r && r.cash_alt != null && Math.abs(r2((r.cash || 0) - r.cash_alt)) > 0.005 }
function empAltDiff(r) { return r2((r.cash || 0) - ((r.cash_alt ?? r.cash) || 0)) }
function empAltAbs(r) { return Math.abs(empAltDiff(r)) }
function empAltWord(r) { return empAltDiff(r) >= 0 ? '少发' : '多发' }

function money(v) { return '¥' + Number(v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
// 恒等式算式里的一串数：带千分位但不带 ¥（一长串 ¥ 会在窄屏把算式挤成 4 行）
function num2(v) { return Number(v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function barH(v) { return Math.max(3, Math.round((v || 0) / maxBar.value * 92)) + 'px' }
function fieldLabel(k) { return ({ commission: '提成比例', rate: '比例', base: '基本工资', tel: '电话费', si_base: '社保基数' })[k] || k }
/* 导入人存的是登录账号名（boss / admin）。界面上不摆英文账号名 —— 给不懂英文的业务人看时
   那就是一串无意义的字母，换成岗位称呼。未登记的账号原样显示，不做猜测。 */
const OPERATOR_CN = { boss: '老板', admin: '管理员', supervisor: '主管' }
function whoImported(v) { return OPERATOR_CN[v] || v || '—' }

// 口径确定日：库里存 YYYY-MM-DD。早期月份存的是工资表流水号（v5/v6…），
// 那种值对业务没有含义 ⇒ 返回空，界面自动不显示，绝不再把流水号摆到人眼前。
function isCaliberDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) }
function fmtCaliberDate(v) {
  if (!isCaliberDate(v)) return ''
  const [, m, d] = String(v).split('-')
  return `${Number(m)} 月 ${Number(d)} 日`
}
// 台账列用：日期原样显示，旧流水号显示「—」
function caliberCell(v) { return isCaliberDate(v) ? String(v) : '—' }

function useSeed() {
  const s = PAYROLL_SEED
  // seed 是 2026-09 真数，口径由老板 2026-11-17 拍板 —— 兜底时也要带上确定日，
  // 否则「按哪天定的口径」在无后端环境下是空白。
  const seedCaliber = '2026-11-18'
  caliberDate.value = seedCaliber
  summary.value = { ...s.summary }
  // seed 里的字段名是工资表原列（co_si_in / co_mi_in），接口返回的是库里列名
  // （co_si / co_mi）—— 兜底时对齐一次，否则本地预览「公司承担」恒为 0。
  employees.value = s.employees.map(e => ({
    ...e, co_si: e.co_si_in || 0, co_mi: e.co_mi_in || 0, caliber_version: seedCaliber,
  }))
  calibers.value = s.calibers || []
  monthOptions.value = [s.month]
  trend.value = [{ month: s.month, gross: s.summary.gross, cash: s.summary.cash, count: s.summary.headcount }]
  comp.value = {
    base: s.employees.reduce((a, e) => a + (e.base || 0), 0),
    sale_comm: s.employees.reduce((a, e) => a + (e.sale_comm || 0), 0),
    bonus: s.employees.reduce((a, e) => a + (e.sale_bonus || 0) + (e.proc_bonus || 0), 0),
    other: s.employees.reduce((a, e) => a + (e.seniority || 0) + (e.perf || 0) + (e.tel || 0) + (e.item_comm || 0) + (e.other || 0), 0),
  }
  monthRows.value = [{ month: s.month, count: s.summary.headcount, gross: s.summary.gross, cash: s.summary.cash, income_total: s.summary.income_total, caliber_version: seedCaliber, imported_at: '', operator: 'boss' }]
  empConfigs.value = s.employees.map(e => ({
    name: e.name, role: e.role, template: '',
    fields: { base: e.base || 0, seniority: e.seniority || 0, tel: e.tel || 0 },
  }))
}

async function loadAll() {
  loading.value = true
  try {
    const ov = await payrollModuleApi.overview(month.value)
    monthOptions.value = ov.months && ov.months.length ? ov.months : [month.value]
    if (ov.empty) { summary.value = { headcount: 0, gross: 0, cash: 0, income_total: 0, si_self: 0, mi_self: 0, co_si: 0, co_mi: 0, avg_cash: 0, alt_cash: 0, alt_diff: 0 }; employees.value = []; trend.value = []; comp.value = {}; calibers.value = [] }
    else {
      summary.value = ov.summary
      employees.value = ov.employees
      trend.value = ov.trend || []
      comp.value = ov.composition || {}
      calibers.value = ov.calibers || []
      if (ov.months && ov.months.length && !ov.months.includes(month.value)) month.value = ov.months[0]
      // 口径确定日跟着本期数据走（同月所有行一致），没有就留空、界面不显示
      caliberDate.value = (ov.employees && ov.employees[0] && ov.employees[0].caliber_version) || ''
    }
  } catch (e) {
    useSeed() // 本地/接口不可用时用 v6 真数兜底
  } finally { loading.value = false }
  loadConfigs(); loadMonths()
  // 🔴 直接带 ?tab=commission 进页面时，mainTab 初始值就是 commission，
  // watch(mainTab) 不会因「初始值」触发 —— 必须在这里兜底加载，否则提成单页
  // 表格框架在、数据全空（对账条 ¥0.00），真机才暴露、构建护栏查不出。
  if (mainTab.value === 'commission') { loadCommission(); loadRuns() }
}

// 岗位模板库里为空时的兜底：下拉里至少有几条能选的，
// 否则「适用模板」只剩「不套模板」，看起来像这个功能没做完。
// ⚠️ 只喂下拉，不混进 templates —— 「岗位模板」页签展示的是库里真有的模板，
// 把内置的混进去，老板自建一条后内置四条会集体消失，看着像数据丢了。
const BUILTIN_TPLS = [
  { id: 'builtin-1', name: '业务员模板', role: '业务员', config: { commission: '系统提成×货损系数' } },
  { id: 'builtin-2', name: '导购模板', role: '导购', config: { commission: '门店净销售额×2%' } },
  { id: 'builtin-3', name: '代管模板', role: '代管', config: { commission: '门店销量×5%' } },
  { id: 'builtin-4', name: '职能模板', role: '职能', config: { commission: '无' } },
]
const tplOptions = computed(() => (templates.value.length ? templates.value : BUILTIN_TPLS))
async function loadConfigs() {
  try {
    // 必须带月份：后端以「本期工资表在册人员」作骨架，
    // 不带月份会退到最近一期，换月后配置就对不上人。
    const d = await payrollModuleApi.configs(month.value)
    empConfigs.value = (d.employees || []).map(e => ({ name: e.name, role: e.role, template: e.template || '', fields: e.fields || {} }))
    templates.value = d.templates || []
  } catch (e) {
    if (!empConfigs.value.length) {
      empConfigs.value = PAYROLL_SEED.employees.map(e => ({ name: e.name, role: e.role, template: '', fields: { base: e.base || 0, seniority: e.seniority || 0, tel: e.tel || 0 } }))
    }
    templates.value = []
  }
}
async function loadMonths() {
  try { const d = await payrollModuleApi.months(); if (d.months && d.months.length) monthRows.value = d.months } catch (e) { /* 保留 seed */ }
}
async function saveEmpConfig(c) {
  try { await payrollModuleApi.saveConfig(c.name, { role: c.role, template: c.template, fields: c.fields }); toast('已保存 ' + c.name + ' 的配置') }
  catch (e) { toast('保存失败，请稍后重试') }
}
async function createTpl() {
  if (!newTpl.value.name.trim()) { toast('请填模板名称'); return }
  try { await payrollModuleApi.createTemplate({ name: newTpl.value.name, role: newTpl.value.role, config: {} }); toast('模板已创建') }
  catch (e) { toast('模板已添加（本地预览，未保存）') }
  templates.value.push({ id: Date.now(), name: newTpl.value.name, role: newTpl.value.role, config: {} })
  openTpl.value = false; newTpl.value = { name: '', role: '' }
}
async function toggleDetail(name) {
  if (openDetail.value === name) { openDetail.value = ''; return }
  openDetail.value = name; detailLoading.value = true
  try { const d = await payrollModuleApi.detail(month.value, name); detailRec.value = d.record }
  catch (e) {
    const src = PAYROLL_SEED.employees.find(x => x.name === name) || PAYROLL_SEED.extras.find(x => x.name === name) || {}
    detailRec.value = { ...src, co_si: src.co_si_in || 0, co_mi: src.co_mi_in || 0 }
  } finally { detailLoading.value = false }
}

/* ═══════════════ 导入月度工资表 ═══════════════
   老板每月自己把工资表导进来，不必再找人代导。两个关键取舍：

   ① **按表头名字认列，不按列序号**。v6 改版就把列动过（21→23 列），
      按序号认列一改表就整体串位 —— 把「电话费」当「销量提成」入账，
      是最难发现、代价最大的一类错。认不出哪一项，就在弹层里明说，不静默补 0。

   ② **导入前先对账**。表里的「收入合计 / 现金收入」是老板认的权威值，直接用；
      同时用口径公式反算一遍，对不上就把差异逐条列出来 —— 表本身就错了，
      导进去只是把错误搬进系统。 */

const IMP_FIELDS = [
  ['name', '姓名'], ['role', '岗位'], ['attend', '出勤天数'], ['base', '基本工资'],
  ['seniority', '工龄工资'], ['perf', '绩效工资'], ['tel', '电话费'],
  ['sale_bonus', '销售目标奖金'], ['proc_bonus', '过程目标奖金'],
  ['sale_comm', '销量提成'], ['item_comm', '单品提成'], ['other', '其它补贴'],
  ['deduct', '考勤扣除'], ['co_si', '公司承担社保'], ['co_mi', '公司承担医保'],
  ['income_total', '收入合计'], ['si_self', '社保个人'], ['mi_self', '医保个人'],
  ['cash', '现金收入'],
]
// 同一项在不同期次/不同客户表里可能换了叫法，列在这里按顺序试
const IMP_ALIAS = {
  role: ['岗位', '职务'],
  attend: ['出勤天数', '出勤'],
  base: ['基本工资', '底薪'],
  seniority: ['工龄工资', '工龄'],
  perf: ['绩效工资', '绩效'],
  other: ['其它补贴', '其他补贴', '其它补助'],
  income_total: ['收入合计', '用工成本合计'],
  cash: ['现金收入', '实发金额', '实发'],
}
function impHeads(s) { return String(s == null ? '' : s).replace(/[\s　]/g, '') }
function impNum(v) {
  if (v === null || v === undefined || v === '') return 0
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const n = Number(String(v).replace(/[,，¥￥\s]/g, ''))
  return Number.isFinite(n) ? n : 0
}
// 精确匹配优先、包含匹配兜底。⚠️ 必须只取**第一个**命中：
// v6 表里「公司承担社保 / 公司承担医保」各出现两次（同一笔钱在两个公式里各放一份），
// 按名字找会命中两列，取错一列就等于把两个不同口径的数混用。
function impCol(heads, aliases) {
  for (const a of aliases) { const i = heads.indexOf(a); if (i >= 0) return i }
  for (const a of aliases) { const i = heads.findIndex(h => h.includes(a)); if (i >= 0) return i }
  return -1
}

const openImp = ref(false)
const impStep = ref('pick')
const impMonth = ref('')
const impCaliber = ref('')
const impFile = ref(null)
const impFileName = ref('')
const impFileEl = ref(null)
const impError = ref('')
const impParsing = ref(false)
const impSaving = ref(false)
const impRecords = ref([])
const impPreview = ref({ count: 0, gross: 0, cash: 0, income_total: 0, found: 0, foundList: [], missingList: [], warns: [], rows: [] })

function todayStr() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function openImport() {
  impStep.value = 'pick'
  impMonth.value = month.value || todayStr().slice(0, 7)
  impCaliber.value = todayStr()
  impFile.value = null; impFileName.value = ''; impError.value = ''
  impRecords.value = []
  impPreview.value = { count: 0, gross: 0, cash: 0, income_total: 0, found: 0, foundList: [], missingList: [], warns: [], rows: [] }
  openImp.value = true
}
function closeImp() { openImp.value = false; impFile.value = null; impFileName.value = ''; if (impFileEl.value) impFileEl.value.value = '' }
// 返回重选必须把文件一起清掉：原生 file 输入框的显示值没法用 JS 复原，
// 只清状态不清控件 ⇒ 界面写「未选择任何文件」、按钮却亮着能点，人不敢按。
function backToPick() {
  impStep.value = 'pick'
  impError.value = ''
  impFile.value = null
  impFileName.value = ''
  impRecords.value = []
  if (impFileEl.value) impFileEl.value.value = ''
}
function onPickFile(e) {
  const f = (e.target.files || [])[0]
  impFile.value = f || null
  impFileName.value = f ? f.name : ''
  impError.value = ''
}

// 把一张 sheet 的行解析成 records；认不出表头返回 null（外层再换下一张表试）
function parsePayrollRows(rows) {
  let hi = -1
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const hs = (rows[i] || []).map(impHeads)
    // 表头上方通常有 2 行标题（"2026年9月工资表…"/"数据来源…"），真正表头同时有「姓名」和任一金额项
    if (hs.includes('姓名') && hs.some(h => ['基本工资', '应发合计', '应发', '收入合计'].includes(h))) { hi = i; break }
  }
  if (hi < 0) return null

  const heads = (rows[hi] || []).map(impHeads)
  const idx = {}
  const foundList = []
  const missingList = []
  for (const [k, lb] of IMP_FIELDS) {
    const i = impCol(heads, IMP_ALIAS[k] || [lb])
    if (i >= 0) { idx[k] = i; foundList.push(lb) } else { missingList.push(lb) }
  }
  const gi = impCol(heads, ['应发合计', '应发'])
  if (gi >= 0) { idx.gross = gi; foundList.push('应发') }

  const records = []
  const warns = []
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || []
    const name = String(r[idx.name] === undefined ? '' : r[idx.name]).trim()
    if (!name) continue
    if (/^(合计|小计|总计|共计|备注)/.test(name)) continue

    const N = (k) => (idx[k] === undefined ? 0 : impNum(r[idx[k]]))
    const base = N('base')
    // 出勤天数缺列或填 0 时按月全勤算（表里默认 30），否则会把工资算成 0
    const attend = N('attend') || 30
    const grossCalc = base * attend / 30 + N('seniority') + N('perf') + N('sale_bonus') + N('proc_bonus')
      + N('tel') + N('sale_comm') + N('item_comm') + N('other') - N('deduct')
    const incomeCalc = grossCalc + N('co_si') + N('co_mi')
    const cashCalc = incomeCalc - N('si_self') - N('mi_self') - N('co_si') - N('co_mi')

    // 表里自带的以表为准（老板认的数），公式只用来查错
    const incomeT = idx.income_total === undefined ? incomeCalc : N('income_total')
    const cashT = idx.cash === undefined ? cashCalc : N('cash')
    if (idx.income_total !== undefined && Math.abs(incomeT - incomeCalc) > 0.02) {
      warns.push(`${name}：表里收入合计 ${incomeT.toFixed(2)}，按口径应是 ${incomeCalc.toFixed(2)}`)
    }
    if (idx.cash !== undefined && Math.abs(cashT - cashCalc) > 0.02) {
      warns.push(`${name}：表里现金收入 ${cashT.toFixed(2)}，按口径应是 ${cashCalc.toFixed(2)}`)
    }

    records.push({
      name,
      role: String(r[idx.role] === undefined ? '' : r[idx.role]).trim(),
      base, attend,
      seniority: N('seniority'), perf: N('perf'), sale_bonus: N('sale_bonus'), proc_bonus: N('proc_bonus'),
      tel: N('tel'), sale_comm: N('sale_comm'), item_comm: N('item_comm'), other: N('other'),
      deduct: N('deduct'), co_si: N('co_si'), co_mi: N('co_mi'), si_self: N('si_self'), mi_self: N('mi_self'),
      gross: idx.gross === undefined ? grossCalc : N('gross'),
      cash: cashT, income_total: incomeT,
      caliber_version: impCaliber.value,
    })
  }
  if (!records.length) return null
  return { records, foundList, missingList, warns }
}

async function parseImp() {
  if (!impFile.value) { impError.value = '先选一个工资表文件'; return }
  impError.value = ''
  impParsing.value = true
  try {
    const XLSX = await import('xlsx')
    const buf = await impFile.value.arrayBuffer()
    const wb = XLSX.read(buf, { type: 'array' })
    // 先试名字像汇总表的，再依次试其它表 —— 工资表里还有提成/口径等分表，别认错
    const order = wb.SheetNames.slice().sort((a, b) => (/汇总|工资表|主表/.test(b) ? 1 : 0) - (/汇总|工资表|主表/.test(a) ? 1 : 0))
    let parsed = null
    for (const nm of order) {
      const ws = wb.Sheets[nm]
      if (!ws) continue
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' })
      parsed = parsePayrollRows(rows)
      if (parsed) break
    }
    if (!parsed) { impError.value = '这张表里没找到工资明细：要有一行表头写着「姓名」和「基本工资」或「应发」。'; return }

    const recs = parsed.records
    impRecords.value = recs
    // 缺「公司承担」不是补 0 就完事：收入合计会直接等于应发，
    // 也就漏掉了公司替员工交的那部分保险 —— 这正是老板要看的「用工成本」。
    // 必须在导入前把后果说出来，而不是让人以为表没错。
    const warns = parsed.warns.slice()
    const missCo = parsed.missingList.filter(x => x.includes('公司承担'))
    if (missCo.length) {
      warns.unshift(`这张表没有「${missCo.join('、')}」：收入合计会等于应发，不含公司替员工交的那部分保险。表里本该有这项的话，先补上再导。`)
    }
    impPreview.value = {
      count: recs.length,
      gross: recs.reduce((a, x) => a + x.gross, 0),
      cash: recs.reduce((a, x) => a + x.cash, 0),
      income_total: recs.reduce((a, x) => a + x.income_total, 0),
      found: parsed.foundList.length,
      foundList: parsed.foundList,
      missingList: parsed.missingList,
      warns: warns.slice(0, 8),
      rows: recs.slice(0, 6),
    }
    impStep.value = 'preview'
  } catch (e) {
    impError.value = '读不了这个文件，确认是 Excel（.xlsx / .xls）且没有加密'
  } finally { impParsing.value = false }
}

async function doImport() {
  if (!impPreview.value.count) return
  impSaving.value = true
  try {
    await payrollModuleApi.importRecords({
      month: impMonth.value,
      source: impFileName.value,
      records: impRecords.value,
    })
    toast(`已导入 ${impMonth.value} 共 ${impPreview.value.count} 人`)
    closeImp()
    month.value = impMonth.value
    await loadAll()
    await loadMonths()
  } catch (e) {
    toast('导入没成功，请稍后重试')
  } finally { impSaving.value = false }
}
function goMonth(m) { month.value = m; goTab('dashboard'); loadAll() }

onMounted(loadAll)
</script>

<style scoped>
/* 🔴 页面容器**不给宽度档位**（v961 修）：本页原写 `.pm-page{max-width:1240px}`，
   而全局 `.page{margin-inline:auto}` 会把它居中 ⇒ 1920 视口下内容 1240、两侧各空约 300px，
   即老板说的「左右大量留白」。UI-SPEC §3.1 明文：表格密集页 / 单据页 / 工作台一律全宽，
   页面自己写 max-width 属禁止项；1240 也不在 900/1200 两个登记档位里，是凭空拍的数。
   同一坑 v399 已在进销存犯过（见 pages/inventory/InventoryShell.vue 顶注），别再加回来。
   宽屏取舍在「表格少一次横向滚动」，不在"看着不空"。 */
.pm-hd { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--sp-4); }
.pm-sub { color: var(--t3); font-size: var(--fs-sm); margin-top: var(--sp-1); }
.pm-hd-right { display: flex; align-items: center; gap: var(--sp-3); }
.pm-month { min-width: 130px; }
/* 页内切换条（v966）：四个子页平铺，当前页签主色下划线。
   与「货损核算」页的子页签同一形态，打开页面就能看见「提成」在哪。 */
.pm-tabs { display: flex; gap: var(--sp-5); border-bottom: 1px solid var(--bd); margin-top: var(--sp-4); }
.pm-tab { padding: var(--sp-h10) var(--sp-1); border: none; background: none; cursor: pointer;
         color: var(--t2); font: inherit; font-size: var(--fs-sm); font-weight: 500;
         border-bottom: 2px solid transparent; transition: color .15s, border-color .15s; }
.pm-tab:hover { color: var(--p-ink); }
.pm-tab.on { color: var(--p-ink); border-bottom-color: var(--p); }
.sec-hd { display: flex; align-items: center; gap: var(--sp-3); margin: var(--sp-6) 0 var(--sp-3); }
.sec-hd h2 { font-size: var(--fs-md); }
.sec-hd .desc { color: var(--t3); font-size: var(--fs-sm); }
/* 栅格一律 `minmax(0,1fr)`（不是裸 `1fr`）：全宽后格子变宽，裸 1fr 的最小尺寸是
   auto ⇒ 长数字（¥29,570.46）/ 长文案会把格子顶出去、把相邻列挤变形。 */
.pm-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--sp-3); }
/* A+C 对照条：主口径与对照口径同屏并列。对照数必须带说明，
   防止老板/会计把「若按当月结构」当成第二份工资去发。 */
.pm-basis { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2) var(--sp-3); padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-3); border: 1px solid var(--bd); border-left: 3px solid var(--p); border-radius: var(--radius-sm); background: var(--bg2); font-size: var(--fs-sm); }
.basis-badge { flex: none; padding: var(--sp-h2) var(--sp-2); border-radius: var(--radius-pill); background: var(--p-bg, var(--bg3)); color: var(--p-ink); font-weight: 600; }
.basis-main { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
.basis-main b { font-variant-numeric: tabular-nums; }
.basis-sep { color: var(--t3); }
.basis-tip { color: var(--t3); }
.alt-col b { display: block; font-weight: 500; font-variant-numeric: tabular-nums; }
.alt-col small { display: block; color: var(--t3); font-size: var(--fs-xs); margin-top: var(--sp-h2); white-space: nowrap; }
.pm-kpis .kpi { padding: var(--sp-4); }
.kpi-l { color: var(--t2); font-size: var(--fs-sm); display: flex; align-items: center; gap: var(--sp-1); }
.kpi-v { font-size: var(--fs-num); font-weight: 700; margin-top: var(--sp-2); font-variant-numeric: tabular-nums; }
.kpi.primary .kpi-v { color: var(--p-ink); }
.kpi.cost .kpi-v { color: var(--war); }
.kpi-s { color: var(--t3); font-size: var(--fs-xs); margin-top: var(--sp-1); }
.unit { font-size: var(--fs-md); color: var(--t2); font-weight: 400; }
.help { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; border-radius: var(--radius-circle); border: 1px solid var(--t3); color: var(--t3); font-size: var(--fs-xs); cursor: help; }
.pm-charts { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: var(--sp-3); margin-top: var(--sp-3); }
.pm-chart { padding: var(--sp-4); }
/* 两张图卡等高（grid 默认 stretch），但内容一高一矮 ⇒ 矮的那张底部空一截，
   全宽后卡片更宽、空得更明显。改成竖向两端对齐：标题贴顶、图例贴底、图表居中。 */
.pm-charts .pm-chart { display: flex; flex-direction: column; }
.pm-charts .pm-chart > .legend,
.pm-charts .pm-chart > .stack-legend { margin-top: auto; padding-top: var(--sp-3); }
.chart-t { font-weight: 600; }
.chart-sub { color: var(--t3); font-size: var(--fs-xs); margin-top: var(--sp-h2); margin-bottom: var(--sp-4); }
.bars { display: flex; align-items: flex-end; gap: var(--sp-3); height: 120px; }
.bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; }
.bar-pair { display: flex; align-items: flex-end; gap: var(--sp-1); height: 96px; }
.bar { width: 16px; border-radius: var(--radius-2xs) var(--radius-2xs) 0 0; }
.bar.a { background: var(--p-dark); }
.bar.b { background: var(--brand-5); }
.bar-lb { color: var(--t3); font-size: var(--fs-xs); margin-top: var(--sp-1); }
.legend { display: flex; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--t2); margin-top: var(--sp-3); }
.legend span, .stack-legend span { display: inline-flex; align-items: center; gap: var(--sp-1); }
.dot { width: 9px; height: 9px; border-radius: var(--radius-hair); display: inline-block; }
.dot.a { background: var(--p-dark); } .dot.b { background: var(--brand-5); }
.stack { display: flex; height: 34px; border-radius: var(--radius-xs); overflow: hidden; gap: var(--sp-h2); }
.stack-seg { display: flex; align-items: center; justify-content: center; color: #fff; font-size: var(--fs-xs); white-space: nowrap; }
.stack-legend { display: flex; flex-wrap: wrap; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--t2); margin-top: var(--sp-3); }
.tbl { width: 100%; border-collapse: collapse; }
.tbl th, .tbl td { padding: var(--sp-h10) var(--sp-3); border-bottom: 1px solid var(--bd); font-size: var(--fs-base); text-align: left; }
.tbl th { color: var(--t3); font-weight: 500; }
.tbl td.num, .tbl th.num { text-align: right; font-variant-numeric: tabular-nums; }
/* 全宽后 8 列表格会被浏览器「平均拉开」⇒ 姓名在左端、金额散在中段、读数要横跨整屏。
   收口：金额列与末列（口径／操作）按内容收紧 —— `width:1%` + `nowrap` 是 auto 布局下
   「该列只占内容宽度」的标准写法，省出的宽度自动让给姓名／岗位这种文字列。 */
.tbl th.num, .tbl td.num,
.tbl th:last-child, .tbl td:last-child { width: 1%; white-space: nowrap; }
.tbl tr:hover > td { background: var(--hover-bg, var(--bg2)); }
.act { color: var(--p); cursor: pointer; }
.act:hover { text-decoration: underline; }
.muted { color: var(--t3); font-size: var(--fs-sm); }
.tag { display: inline-block; padding: var(--sp-h2) var(--sp-2); border-radius: var(--radius-pill); background: var(--bg2); color: var(--t2); font-size: var(--fs-xs); }
.tag.y { background: var(--warn-bg, rgba(214,158,46,.14)); color: var(--war); }
.detail-row > td { padding: 0 !important; background: var(--bg2); }
.detail-inner { padding: var(--sp-4); }
.detail-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--sp-3); }
.dg-item .k { color: var(--t3); font-size: var(--fs-xs); }
.dg-item .src { color: var(--t3); font-size: var(--fs-xs); margin-left: var(--sp-1); opacity: .7; }
.dg-item .v { font-variant-numeric: tabular-nums; margin-top: var(--sp-h2); }
.dg-item .v.neg { color: var(--dan); }
.detail-foot { display: flex; gap: var(--sp-6); margin-top: var(--sp-4); padding-top: var(--sp-3); border-top: 1px solid var(--bd); font-size: var(--fs-sm); }
.detail-foot .cost { color: var(--war); }
.state-loading { padding: var(--sp-8); text-align: center; color: var(--t3); }
.state-loading.sm { padding: var(--sp-4); }
.pm-note { margin-top: var(--sp-3); }
.subtabs { display: flex; gap: var(--sp-2); border-bottom: 1px solid var(--bd); margin-top: var(--sp-4); }
.subtab { padding: var(--sp-h10) var(--sp-4); cursor: pointer; color: var(--t2); border-bottom: 2px solid transparent; }
.subtab.on { color: var(--p-ink); border-bottom-color: var(--p); font-weight: 600; }
.set-panel { margin-top: var(--sp-4); }
.input.mini { width: 92px; padding: var(--sp-1) var(--sp-2); }
.input.num { text-align: right; }
.tpl-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-3); }
.tpl { padding: var(--sp-4); }
.tpl-hd { display: flex; justify-content: space-between; align-items: center; }
.tpl-body { margin-top: var(--sp-3); }
.tpl-row { display: flex; justify-content: space-between; font-size: var(--fs-sm); padding: var(--sp-1) 0; color: var(--t2); }
.tpl-empty { color: var(--t3); font-size: var(--fs-sm); }
.tpl.add { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-1); cursor: pointer; color: var(--p); min-height: 110px; }
.tpl.add small { color: var(--t3); }
.cal-list { display: flex; flex-direction: column; gap: 0; }
.cal-item { display: grid; grid-template-columns: 160px 1fr 260px; gap: var(--sp-3); padding: var(--sp-h10) 0; border-bottom: 1px solid var(--bd); font-size: var(--fs-sm); }
.cal-n { font-weight: 600; }
.cal-r { color: var(--t2); }
.cal-p { color: var(--t2); }
.tpl-form label { display: block; margin-bottom: var(--sp-3); font-size: var(--fs-sm); color: var(--t2); }
.tpl-form input { display: block; width: 100%; margin-top: var(--sp-1); }
.tpl-tip { color: var(--t3); font-size: var(--fs-sm); padding: var(--sp-3); background: var(--bg2); border-radius: var(--radius-sm); }

/* ---- 导入工资表弹层 ---- */
.imp-form { display: flex; flex-direction: column; gap: var(--sp-4); }
.imp-field { display: block; }
.imp-lb { display: block; font-size: var(--fs-sm); color: var(--t2); margin-bottom: var(--sp-1); }
.imp-input { max-width: 260px; }
.imp-hint { display: block; color: var(--t3); font-size: var(--fs-xs); line-height: var(--lh-normal); margin-top: var(--sp-1); }
.imp-foot-hint { margin-top: var(--sp-3); }
/* 认列结果一眼可见：认出的正常灰、没认出的标红 —— 静默补 0 是最坏的失败方式 */
.imp-cols { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); margin: var(--sp-3) 0; }
.imp-cols-lb { font-size: var(--fs-xs); color: var(--t3); }
.imp-cols-lb.bad { color: var(--dan); }
.imp-cols-lb.ok { color: var(--t3); }
.imp-cols .tag { font-size: var(--fs-xs); }
.imp-cols .tag.miss { background: rgba(var(--dan-rgb), .12); color: var(--dan-ink); }
.imp-sum { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-3); padding: var(--sp-3); background: var(--bg2); border-radius: var(--radius-sm); }
.imp-sum div { display: flex; flex-direction: column; gap: var(--sp-1); }
.imp-sum span { color: var(--t3); font-size: var(--fs-xs); }
.imp-sum b { font-size: var(--fs-md); font-variant-numeric: tabular-nums; }
.imp-msg { margin-top: var(--sp-3); padding: var(--sp-3); border-radius: var(--radius-sm); font-size: var(--fs-sm); }
.imp-msg.bad { background: rgba(var(--dan-rgb), .1); color: var(--dan-ink); }
/* 警告框用「浅底 + 同色描边」成套出现：单用 --war-bg 只有 10% 透明度，
   浅色主题下几乎看不出是个提示框，而这条恰恰是导入工资前必须看到的一关。 */
.imp-msg.warn { background: var(--warn-bg); color: var(--st-warn-txt); border: 1px solid var(--warn-bd); }
.imp-msg ul { margin: var(--sp-1) 0 0 var(--sp-4); }
.imp-msg li { font-variant-numeric: tabular-nums; }
.imp-table { margin-top: var(--sp-3); max-height: 48vh; overflow: auto; }
/* 预览只有 5 列，auto 布局下会把「姓名」"岗位"平均拉宽、姓名离金额老远。
   固定布局按比例分：姓名/岗位收窄，三个金额列均分剩余。
   ⚠️ 必须抵消上面的 `.tbl th.num{width:1%}` —— fixed 下 1% 会把金额列压成十几像素，
   设置页已经栽过一次。 */
.imp-table table { table-layout: fixed; }
.imp-table th.num, .imp-table td.num,
.imp-table th:last-child, .imp-table td:last-child { width: auto; }
.imp-table th:nth-child(1) { width: 18%; }
.imp-table th:nth-child(2) { width: 18%; }
/* 设置页是「逐人填数」的表单表，不是对着账的清单表：金额列不该像台账那样全挤到右边
   （实测社保基数→电话费四个输入框连成一串贴在屏右，填数时鼠标要跨半个屏）。
   用 `table-layout:fixed` 让 8 列等宽分掉整行，操作列固定窄档，行与行之间对得齐、
   输入框位置恒定；不这么做就只能靠百分比猜，改一次列数又得重猜一遍。
   ⚠️ 写在上面的 `.tbl th.num{width:1%}` 之后 —— 特异性相同，靠顺序取胜。 */
.tbl-config { table-layout: fixed; }
/* 必须显式抵消上面台账表的 `width:1%`：fixed 布局下 1% 就是 16px，输入框会被压扁 */
.tbl-config th.num, .tbl-config td.num { width: auto; }
.tbl-config th:last-child, .tbl-config td:last-child { width: 6%; }
.tbl-config td.num .input { width: 92px; }
/* 模板下拉：fixed 等宽列里 select 按默认宽度会被裁掉半个箭头（「不套模板」显示不全），
   撑满单元格。数字列有上面的 `.td.num .input{92px}` 特异性更高，不受影响。 */
.tbl-config td > .input { width: 100%; min-width: 0; }

/* ══════════ 提成页签 ══════════ */
.comm-subtabs { display: flex; gap: var(--sp-2); border-bottom: 1px solid var(--bd); margin-top: var(--sp-4); }
.comm-sub { padding: var(--sp-h10) var(--sp-5); cursor: pointer; color: var(--t2); border-bottom: 2px solid transparent; }
.comm-sub.on { color: var(--p-ink); border-bottom-color: var(--p); font-weight: 600; }
.comm-panel { margin-top: var(--sp-5); }
/* 对账条：L → 扣减 → M 三步流程。三格等宽（minmax(0,1fr)），箭头单独一列。 */
.comm-recon { padding: var(--sp-4) var(--sp-5); border: 1px solid var(--bd); border-left: 3px solid var(--p); border-radius: var(--radius-sm); background: var(--bg2); }
.cr-title { font-weight: 600; margin-bottom: var(--sp-3); display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
.cr-acts { margin-left: auto; display: flex; gap: var(--sp-2); }
.cr-month { color: var(--t3); font-weight: 400; margin-left: var(--sp-2); font-size: var(--fs-sm); }
.cr-flow { display: flex; align-items: center; gap: var(--sp-3); }
.cr-cell { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
.cr-l { color: var(--t2); font-size: var(--fs-sm); }
.cr-v { font-size: var(--fs-num); font-weight: 700; font-variant-numeric: tabular-nums; }
.cr-v.warn { color: var(--war); }
.cr-cell.primary .cr-v { color: var(--p-ink); }
.cr-s { color: var(--t3); font-size: var(--fs-xs); }
.cr-arrow { flex: none; color: var(--t3); font-size: var(--fs-lg); padding: 0 var(--sp-1); }
.cr-check { margin-top: var(--sp-3); padding-top: var(--sp-3); border-top: 1px solid var(--bd); font-size: var(--fs-sm); color: var(--p-ink); }
.cr-check.bad { color: var(--dan-ink); }
/* 业务员提成对账表：沿用台账列宽规则（金额列 width:1%+nowrap 已在 .tbl 定义）。 */
.comm-tbl .warn { color: var(--war); }
/* 存档记录：作废行整体降权，但**不能藏起来** —— 作废本身就是要能查到的事 */
.comm-runs-tbl .run-title { color: var(--t2); }
.comm-runs-tbl .run-time { color: var(--t3); font-size: var(--fs-sm); white-space: nowrap; }
.comm-runs-tbl tr.voided td { color: var(--t3); }
.comm-runs-tbl tr.voided td b { color: var(--t3); }
.comm-runs-tbl .void-why { color: var(--t3); font-size: var(--fs-sm); margin-top: var(--sp-1); }
.comm-sum td { background: var(--bg2); }
.comm-sum td b { font-variant-numeric: tabular-nums; }
/* 展开明细：L×系数=M 的算式，不用输入框，纯展示。 */
.comm-detail { margin: var(--sp-2) 0 var(--sp-4); padding: var(--sp-4); background: var(--bg2); border-radius: var(--radius-sm); }
.cd-hd { font-size: var(--fs-sm); color: var(--t2); margin-bottom: var(--sp-3); }
.cd-eq { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3); font-size: var(--fs-sm); }
.cd-eq b { font-variant-numeric: tabular-nums; }
.cd-op { color: var(--t3); font-size: var(--fs-md); }
.cd-tip { margin-top: var(--sp-3); color: var(--t3); font-size: var(--fs-xs); }

/* ---- P2 全员提成 / 恒等式 / 定稿 ---- */
/* 9 列，fixed + colgroup。⚠️ 必须抵消 `.tbl th.num{width:1%}`，否则金额列被压成十几像素 */
.comm-all-tbl { table-layout: fixed; min-width: 930px; }
.comm-all-tbl th.num, .comm-all-tbl td.num,
.comm-all-tbl th:last-child, .comm-all-tbl td:last-child { width: auto; }
.comm-all-tbl th { white-space: normal; line-height: var(--lh-normal); }
.comm-all-tbl td.num { white-space: nowrap; font-variant-numeric: tabular-nums; }
.comm-store { white-space: normal; line-height: var(--lh-normal); color: var(--t2); font-size: var(--fs-sm); }
/* 费率标记：代管 5% 和导购 2% 基数不同，标在门店名后面才看得出区别 */
.comm-rate {
  display: inline-block; margin-left: var(--sp-1); padding: 0 var(--sp-1);
  border-radius: var(--radius-sm); background: var(--bg2); color: var(--p-ink);
  font-size: var(--fs-xs); font-variant-numeric: tabular-nums; white-space: nowrap;
}
.comm-empty { color: var(--t3); font-size: var(--fs-sm); text-align: center; padding: var(--sp-5) 0; }
/* 恒等式校验：三条式子竖排，扫一眼就知道哪条不平 */
.comm-idx { margin-top: var(--sp-3); padding-top: var(--sp-3); border-top: 1px dashed var(--bd);
  display: flex; flex-direction: column; gap: var(--sp-2); }
/* 恒等式一行：宽屏四列一行读完；窄屏（内容区挤）算式换到第二行独占，
   否则 ④ 的四个数会被压成 4 行竖排，一眼看不出是在做加法。 */
.ci-row { display: grid; grid-template-columns: 8px minmax(0, 220px) minmax(0, 1fr) auto;
  align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); }
.ci-dot { width: 6px; height: 6px; border-radius: var(--radius-circle); background: var(--p); }
.ci-row.bad .ci-dot { background: var(--dan); }
.ci-name { color: var(--t2); }
.ci-num { font-variant-numeric: tabular-nums; color: var(--t2); }
.ci-num b { color: var(--t1); font-weight: 700; }
.ci-res { color: var(--p-ink); white-space: nowrap; }
@media (max-width: 1280px) {
  .ci-row { grid-template-columns: 8px minmax(0, 1fr) auto; row-gap: var(--sp-1);
    grid-template-areas: "dot name res" ". num num"; }
  .ci-dot { grid-area: dot; } .ci-name { grid-area: name; }
  .ci-num { grid-area: num; } .ci-res { grid-area: res; }
}
.ci-row.bad .ci-res { color: var(--dan-ink); font-weight: 600; }
.ci-note { color: var(--t3); font-size: var(--fs-xs); line-height: var(--lh-normal); }

/* P3 提成构成：一列拆三类人。用栅格而非表格 —— 这里没有逐行数据，只有 5 个汇总数。 */
.comm-split { margin-top: var(--sp-4); padding-top: var(--sp-4); border-top: 1px dashed var(--bd); }
.sp-hd { font-size: var(--fs-sm); color: var(--t2); margin-bottom: var(--sp-3); }
.sp-src { color: var(--t3); font-size: var(--fs-xs); }
.sp-cols { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: var(--sp-3); }
.sp-cell {
  display: flex; flex-direction: column; gap: var(--sp-1);
  padding: var(--sp-3); border: 1px solid var(--bd); border-radius: var(--radius-md);
  background: var(--bg-2);
}
.sp-cell.primary { border-color: var(--p); background: var(--p-bg); }
.sp-l { font-size: var(--fs-xs); color: var(--t3); }
.sp-v { font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--t1); }
.sp-cell.primary .sp-v { color: var(--p-ink); }
.sp-s { font-size: var(--fs-xs); color: var(--t3); }
.sp-warn {
  margin-top: var(--sp-3); font-size: var(--fs-sm); color: var(--dan-ink);
  line-height: var(--lh-normal);
}
@media (max-width: 1100px) { .sp-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
/* 口径差额逐条明细：哪个店、什么政策、差多少 */
.cd-gap { display: grid; grid-template-columns: minmax(0, 1fr) 110px minmax(0, 2fr);
  gap: var(--sp-3); align-items: baseline; padding: var(--sp-2) 0;
  border-bottom: 1px solid var(--bd); font-size: var(--fs-sm); }
.cd-gap:last-child { border-bottom: 0; }
.cd-gap-amt { color: var(--war); font-variant-numeric: tabular-nums; text-align: right; }
.cd-gap-d { color: var(--t3); font-size: var(--fs-xs); }
.cr-lock { color: var(--t3); font-size: var(--fs-sm); margin-right: var(--sp-2); }
.fin-at { color: var(--t3); font-size: var(--fs-xs); margin-top: var(--sp-1); }
.mon-acts { white-space: nowrap; }
.mon-acts .act + .act { margin-left: var(--sp-3); }
/* 导购表 / 规则表：fixed + colgroup 控制长文本换行，须抵消 .tbl 的 width:1% */
.comm-guide-tbl, .comm-rule-tbl { table-layout: fixed; }
/* 规则表列多（名/类别/对象/算法/费率），窄窗压缩会把「怎么算」挤成 3 行糊字。
   给最小宽度让 .table-wrap 横滚 —— 宁可横滑，不要竖排。 */
.comm-rule-tbl { min-width: 760px; }
/* 横滚时把「规则名」钉在左边：滚到右边只剩费率和算法，老板会不知道这行是哪条规则。
   td 必须给底色，否则粘住后下面的内容会透出来。 */
.comm-rule-tbl th:first-child, .comm-rule-tbl td:first-child {
  position: sticky; left: 0; z-index: 1;
  background: var(--bg1); box-shadow: 1px 0 0 var(--border-subtle);
}
.comm-rule-tbl thead th:first-child { background: var(--bg2); z-index: 2; }
.comm-guide-tbl { min-width: 1000px; }
.comm-guide-tbl th { white-space: normal; line-height: var(--lh-normal); }
.comm-guide-tbl td.num { white-space: nowrap; }
.comm-guide-tbl th.num, .comm-guide-tbl td.num,
.comm-guide-tbl th:last-child, .comm-guide-tbl td:last-child { width: auto; }
/* 规则表：费率列（.num，全局 rule 是 width:1%）与末列都按 colgroup 的 150px 走，
   否则 `.num{width:1%}` 会把费率列压成 16px，输入框和「改」按钮全挤没。 */
.comm-rule-tbl th.num, .comm-rule-tbl td.num,
.comm-rule-tbl th:last-child, .comm-rule-tbl td:last-child { width: 150px; }
.guide-store { white-space: normal; line-height: var(--lh-normal); }
/* 货损系数表：8 列，全只读。fixed + colgroup；金额/率列 nowrap 对账。 */
.comm-coef-tbl { table-layout: fixed; }
.comm-coef-tbl th.num, .comm-coef-tbl td.num { width: auto; }
.comm-coef-tbl th, .comm-coef-tbl td { font-variant-numeric: tabular-nums; }
.comm-coef-tbl .tag.bad { background: rgba(var(--dan-rgb), .12); color: var(--dan-ink); }
.comm-coef-hd { display: flex; align-items: flex-start; gap: var(--sp-4); }
.comm-coef-hd .note-inline { flex: 1; margin-top: 0; }
.comm-coef-hd .btn { flex: none; }
/* 公式说明块 */
.comm-formula { margin-top: var(--sp-4); padding: var(--sp-4); border: 1px solid var(--bd); border-radius: var(--radius-sm); background: var(--bg2); }
.cf-t { font-weight: 600; margin-bottom: var(--sp-2); }
.cf-line { padding: var(--sp-1) 0; color: var(--t2); font-size: var(--fs-sm); }
.cf-line b { color: var(--p-ink); }
.cf-line.strong { margin-top: var(--sp-2); padding-top: var(--sp-2); border-top: 1px dashed var(--bd); color: var(--t1); }
.cf-note { margin-top: var(--sp-3); color: var(--t3); font-size: var(--fs-xs); }
.rule-mode { color: var(--t3); font-size: var(--fs-xs); margin-top: var(--sp-1); }
.rule-tip { margin-top: var(--sp-4); color: var(--t3); font-size: var(--fs-sm); }

/* ── P3 规则版本化：版本条 / 新建版本 / 行内改费率 ─────────────────── */
.rule-bar {
  display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
  padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-4);
  border: 1px solid var(--bd); border-radius: var(--radius-md); background: var(--bg-2);
}
.rb-info { display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; }
.rb-l { font-size: var(--fs-xs); color: var(--t3); }
.rb-v { font-size: var(--fs-md); color: var(--t1); font-variant-numeric: tabular-nums; }
.rb-s { font-size: var(--fs-xs); color: var(--t3); }
.rb-acts { display: flex; gap: var(--sp-2); }

.rule-new {
  padding: var(--sp-4); margin-bottom: var(--sp-4);
  border: 1px solid var(--p-border); border-radius: var(--radius-md); background: var(--p-bg);
}
.rn-hd { display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; margin-bottom: var(--sp-3); }
.rn-tip { font-size: var(--fs-xs); color: var(--t3); }
.rn-row { display: flex; align-items: flex-end; gap: var(--sp-3); flex-wrap: wrap; }
.rn-f { display: flex; flex-direction: column; gap: var(--sp-1); width: 160px; }
.rn-f > span { font-size: var(--fs-xs); color: var(--t3); }
.rn-f-wide { flex: 1; min-width: 220px; width: auto; }
.rn-acts { display: flex; gap: var(--sp-2); }
.rn-warn { margin-top: var(--sp-3); font-size: var(--fs-xs); color: var(--t3); line-height: var(--lh-normal); }

.inp {
  width: 100%; height: var(--h-sm); padding: 0 var(--sp-2);
  border: 1px solid var(--bd); border-radius: var(--radius-md);
  background: var(--bg3); color: var(--t1); font-size: var(--fs-sm);
}
.inp:focus { border-color: var(--p-dark); }
.inp::placeholder { color: var(--t3); }
.inp-num { width: 80px; text-align: right; font-variant-numeric: tabular-nums; }

.rule-calc { color: var(--t1); font-size: var(--fs-sm); line-height: var(--lh-normal); }
/* 改费率弹窗 */
.re-modal { display: flex; flex-direction: column; gap: var(--sp-3); }
.rm-row { display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; }
.rm-l { font-size: var(--fs-xs); color: var(--t3); min-width: 40px; }
.rm-old { color: var(--t2); font-variant-numeric: tabular-nums; }
.rm-arrow { color: var(--t3); }
.rm-new { color: var(--p-ink); font-size: var(--fs-lg); font-variant-numeric: tabular-nums; }
.rm-f { display: flex; flex-direction: column; gap: var(--sp-1); }
.rm-f > span { font-size: var(--fs-xs); color: var(--t3); }
.rm-tip { font-size: var(--fs-xs); color: var(--t3); line-height: var(--lh-normal); }
.rule-kind {
  display: inline-block; margin-left: var(--sp-2); padding: 0 var(--sp-1);
  border-radius: var(--radius-sm); background: var(--bg-2); color: var(--t3);
  font-size: var(--fs-xs); white-space: nowrap; vertical-align: middle;
}
.re-unit { color: var(--t3); font-size: var(--fs-xs); margin-left: var(--sp-1); }
.re-btn {
  margin-left: var(--sp-2); padding: 0 var(--sp-1); border: none; background: none;
  color: var(--p-ink); font-size: var(--fs-xs); cursor: pointer;
}
.re-btn:hover { text-decoration: underline; }
.re-row > td { background: var(--bg-2); }
/* 编辑行用 grid 而不是 flex-wrap：flex 下长说明 + flex:1 的输入框会把
   「保存/取消」推到第三行、在窄屏直接看不见 —— 按钮必须永远在视线里。 */
.re-form {
  display: grid; grid-template-columns: minmax(0, 1fr) auto auto;
  gap: var(--sp-2); align-items: center;
}
.re-l { grid-column: 1 / -1; grid-row: 1; font-size: var(--fs-sm); color: var(--t2); }
.re-l b { color: var(--t1); }
.re-reason { grid-column: 1; grid-row: 2; width: 100%; }
/* 每个格子都显式定位：靠自动放置时「保存」会被撑成整行（真机踩过） */
.re-form > .btn-primary { grid-column: 2; grid-row: 2; }
.re-form > .btn:not(.btn-primary) { grid-column: 3; grid-row: 2; }
.comm-log-tbl { table-layout: auto; }

@media (max-width: 900px) {
  .pm-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pm-charts { grid-template-columns: minmax(0, 1fr); }
  .detail-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .tpl-grid { grid-template-columns: minmax(0, 1fr); }
  .cal-item { grid-template-columns: minmax(0, 1fr); }
  .cr-flow { flex-wrap: wrap; }
  .cr-cell { flex: 1 1 40%; }
  .cr-arrow { display: none; }
}

/* ══════════ P4 手工录入台 ══════════ */
/* 顶部条：该录几人 / 还差谁 + 两个动作按钮 */
.ep-bar {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: var(--sp-3); padding: var(--sp-3) var(--sp-4);
  background: var(--bg1); border: 1px solid var(--bd); border-radius: var(--radius-md);
  margin-bottom: var(--sp-4);
}
.eb-info { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2); min-width: 0; }
.eb-l { color: var(--t3); font-size: var(--fs-xs); }
.eb-v { color: var(--t1); font-variant-numeric: tabular-nums; }
.eb-s { color: var(--t2); font-size: var(--fs-sm); line-height: var(--lh-normal); }
.eb-acts { display: flex; gap: var(--sp-2); flex: none; }

/* 粘贴区 */
.ep-paste {
  padding: var(--sp-4); margin-bottom: var(--sp-4);
  background: var(--bg1); border: 1px solid var(--bd); border-radius: var(--radius-md);
}
.ep-hd { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2); margin-bottom: var(--sp-3); }
.ep-hd b { color: var(--t1); }
.ep-tip { color: var(--t3); font-size: var(--fs-xs); line-height: var(--lh-normal); }
/* 粘贴框用等宽字体：粘进来的是一行行列，等宽才看得出 Tab 对齐 */
.ep-ta {
  width: 100%; padding: var(--sp-3); resize: vertical;
  font-family: var(--font-mono); font-size: var(--fs-sm); line-height: var(--lh-normal);
  background: var(--bg-2); color: var(--t1);
  border: 1px solid var(--bd); border-radius: var(--radius-sm);
}
.ep-ta:focus { outline: none; border-color: var(--p); }
.ep-paste-acts {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: var(--sp-3); margin-top: var(--sp-3);
}
.ep-mode { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3); }
.ep-mode-l { color: var(--t3); font-size: var(--fs-xs); }
.ep-radio {
  display: inline-flex; align-items: center; gap: var(--sp-1);
  font-size: var(--fs-sm); color: var(--t2); cursor: pointer;
}
.ep-btns { display: flex; gap: var(--sp-2); }
.ep-msg {
  margin-top: var(--sp-3); padding: var(--sp-2) var(--sp-3);
  border-radius: var(--radius-sm); background: var(--p-bg); color: var(--p-ink);
  font-size: var(--fs-sm); line-height: var(--lh-normal);
}
.ep-msg.bad { background: var(--dan-bg); color: var(--dan-ink); }

/* 录入表：10 列 fixed。⚠️ 必须显式覆盖 `.tbl th.num{width:1%}`，
   否则 fixed 下金额列被压成十几像素、输入框全挤没（本项目踩过两次）。 */
.ep-tbl { table-layout: fixed; min-width: 950px; }
.ep-tbl th.num, .ep-tbl td.num,
.ep-tbl th:last-child, .ep-tbl td:last-child { width: auto; }
.ep-tbl td.num { white-space: nowrap; font-variant-numeric: tabular-nums; }
.ep-tbl tr.ep-bad > td { background: var(--dan-bg); }
.ep-tbl th:last-child, .ep-tbl td:last-child { text-align: center; }
.ep-dash { color: var(--t3); }
/* 行内输入框：去掉默认宽度撑满，靠 colgroup 给列宽 */
.ep-num {
  width: 100%; height: var(--h-sm); padding: 0 var(--sp-2);
  text-align: right; font-variant-numeric: tabular-nums;
  background: transparent; border: 1px solid transparent; border-radius: var(--radius-sm);
  color: var(--t1); font-size: var(--fs-sm);
}
.ep-num:hover { border-color: var(--bd); }
.ep-num:focus { outline: none; border-color: var(--p); background: var(--bg1); }
.ep-mode-tag { color: var(--p-ink); font-size: var(--fs-xs); white-space: nowrap; }
.ep-mode-tag.muted { color: var(--t3); }

.ep-save { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3); margin: var(--sp-4) 0; }
.ep-save-tip { color: var(--t3); font-size: var(--fs-xs); line-height: var(--lh-normal); max-width: 640px; }

/* 对账条 */
.ep-recon {
  display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2);
  padding: var(--sp-3) var(--sp-4); margin-bottom: var(--sp-3);
  background: var(--bg1); border: 1px solid var(--bd); border-radius: var(--radius-md);
  font-size: var(--fs-sm);
}
.ep-recon.bad { border-color: var(--dan); }
.er-l { color: var(--t3); font-size: var(--fs-xs); }
.ep-recon b { font-variant-numeric: tabular-nums; color: var(--t1); }
.er-op { color: var(--t3); }
.er-ok { color: var(--p-ink); }
.er-bad { color: var(--dan-ink); font-weight: 600; }

/* 对账表 */
.ep-recon-tbl { table-layout: fixed; min-width: 720px; }
.ep-recon-tbl th.num, .ep-recon-tbl td.num,
.ep-recon-tbl th:last-child, .ep-recon-tbl td:last-child { width: auto; }
.ep-recon-tbl th:last-child { text-align: left; }
/* 对账依据会写「工资表提成（主 906.57 + 单品 540.50）」，不换行就被截成省略号 */
.ep-recon-tbl td:last-child {
  text-align: left; white-space: normal; line-height: var(--lh-normal);
  font-size: var(--fs-sm); color: var(--t2);
}
.ep-recon-tbl td.num { white-space: nowrap; font-variant-numeric: tabular-nums; }
.ep-recon-tbl tr.ep-bad > td { background: var(--dan-bg); }

</style>
