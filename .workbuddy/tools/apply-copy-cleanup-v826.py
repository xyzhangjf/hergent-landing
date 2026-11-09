#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v826｜按已确认的 A 组范围清理 Web 端实现层文案（本地源码，不发版）。

纪律（沿用 hergent-ui-copy-guard）：
  · 只删 / 换「实现层措辞」，绝不删业务信息（口径公式、单位、单号、状态定义、因果说明）
  · 严格按 A 组 53 项命中位置；B/C/D/E/F 组一律不动
  · 3 处「内部枚举直渲染」经值域核查属守卫结构性误报 ⇒ 走 ENUM_OK 放行并留痕，不改产品源码
每条替换都做「原文唯一命中 + 替换后消失 + 新文案不带 BAD 串」三重断言。
用法： python3 apply-copy-cleanup-v826.py [--dry]
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path('/Users/zhangjunfeng/Documents/laozhangai-product')
V2 = ROOT / 'hergent-cn-v2'
AUDIT = ROOT / '.workbuddy/tools/ui-devtext-leak-audit.py'
BACKUP = ROOT / '.workbuddy/artifacts/v826-copy-backup'

# 审计器 BAD 固定串（用于「新文案不得引入新违规」自检）
BAD_LITERAL = ['后端', '接口', '数据库', '缓存', '落库', '出厂默认', '提审', '未部署',
               'SSH', '生产库', '不用改代码', '改代码', '只提交你', '一律不写',
               'rebate_contracts', 'forecast_orders', 'sale_orders', 'purchase_orders',
               '交付文档', '契约见', '小程序工程另立', 'Web 侧闭环', 'Hermes',
               '将于 P1 上线', '暂未开放', '本租户', '数据源表', '不实际建表']

# ── ① 单行内精确子串替换（rel, old, new） ────────────────────────────────────
SUBS = [
    ('src/components/forecast/ForecastRow.vue',
     '点工具栏「补货建议」按后端算法填入', '点工具栏「补货建议」填入'),
    ('src/pages/AlertRules.vue',
     'placeholder="如：数据库体积超限"', 'placeholder="如：库存低于安全线"'),
    ('src/pages/Forecast.vue',
     'title="系统补货建议（按件）：与工具栏「补货建议」弹窗同一套算法 —— 后端唯一实现，前端不再自算；点过一次「补货建议」后填入"',
     'title="系统补货建议（按件）：与工具栏「补货建议」弹窗同源，点过一次「补货建议」后自动填入"'),
    ('src/pages/Workbench.vue',
     '<span class="panel-note">每天早上自动生成 · 当日缓存</span>',
     '<span class="panel-note">每天早上自动生成</span>'),

    # 报表页「暂无数据」空态因果句：删研发口径（🔴 / 并非接口异常），保留业务因果
    ('src/pages/reports/AccountFlow.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未产生资金流水——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有资金流水。'),
    ('src/pages/reports/Attendance.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未录入考勤打卡——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有考勤打卡记录。'),
    ('src/pages/reports/FeeSummary.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未录入费用单——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有费用单。'),
    ('src/pages/reports/FeeUsage.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未提交费用申请——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有提交费用申请。'),
    ('src/pages/reports/IncomeSummary.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未录入收入单——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有收入单。'),
    ('src/pages/reports/OnlineReceipt.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未登记线上渠道收款——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有线上渠道收款记录。'),
    ('src/pages/reports/PaymentDetail.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未生成付款计划——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有付款计划。'),
    ('src/pages/reports/ReceiptDetail.vue',
     '🔴 若显示「暂无数据」，说明当前账套尚未登记收款——是真实业务状态，并非接口异常。',
     '若暂无数据，说明当前账套还没有收款记录。'),

    ('src/pages/reports/CustomerProfit.vue',
     '后端按客户算出的 <b>成本 / 利润 / 毛利率</b> 在当前生产数据下<b>不可信</b>：',
     '当前数据下，<b>成本 / 利润 / 毛利率</b>还<b>不可信</b>：'),
    ('src/pages/reports/GenericReport.vue',
     '，<b>不需要改后端代码、也不需要改这个页面</b>。', '。'),

    # 「数据来源：后端 XXX 表」前缀：只删实现前缀，括注业务名 + 单位/缩写/状态全留
    ('src/pages/reports/InvoiceConfig.vue',
     '数据来源：后端 <code>einvoice_config</code> 表（开票配置项）。', '开票配置项。'),
    ('src/pages/reports/InvoicePurchase.vue',
     '数据来源：后端 <code>ap_invoices</code> 表（进项发票）。', '进项发票。'),
    ('src/pages/reports/InvoiceSales.vue',
     '数据来源：后端 <code>einvoices</code> 表（数电票台账）。', '数电票台账。'),
    ('src/pages/reports/OrderTemplate.vue',
     '数据来源：后端 <code>order_templates</code> 表（订货模板）。', '订货模板。'),
    ('src/pages/reports/VisitPlan.vue',
     '数据来源：后端 <code>visit_plans</code> 表（拜访计划）。', '拜访计划。'),

    # 开放平台控制台：该页用户即集成方，只换掉实现词，业务信息一字不删
    ('src/pages/reports/OpenApiConsole.vue', '<b>接口基地址</b>', '<b>服务地址</b>'),
    ('src/pages/reports/OpenApiConsole.vue',
     '<span>当前可用接口（只读）</span>', '<span>当前可用清单（只读）</span>'),
    ('src/pages/reports/OpenApiConsole.vue',
     '更多写入类接口（创建订单、同步库存等）将随开放平台完善陆续开放。',
     '创建订单、同步库存等能力将陆续开放。'),

    ('src/pages/reports/OtherReceivable.vue',
     '不是接口异常，是尚未发生押金 / 借支 / 代垫等其他应收业务。',
     '当前尚未发生押金 / 借支 / 代垫等其他应收业务。'),
    ('src/pages/reports/ReportBuilder.vue',
     '不可改（它是路由与接口的键）。', '不可改。'),
    ('src/pages/reports/SalesOrderSummary.vue',
     '<li>数据由后端 <code>/api/reports/sales</code> 算好，前端只读展示、不重算，与首页经营趋势同源。</li>',
     '<li>与首页经营趋势同源。</li>'),
    ('src/pages/reports/StaffProfit.vue',
     '由后端按月聚合、各榜过滤 0 值取前 3。', '按月汇总、各榜过滤 0 值取前 3。'),
    ('src/pages/reports/VisitLog.vue',
     '🔴 本表有真实拜访数据；若某日无拜访，属正常业务节奏，并非接口异常。',
     '若某日无拜访，属正常业务节奏。'),

    ('src/pages/wh/DeliveryOrder.vue', '（后端 SQL 硬编码只取', '（只取'),
    ('src/pages/wh/DeliveryOrder.vue',
     '<b>分车没有接口</b>（<code>assign_vehicle()</code> 未挂路由）', '<b>本页不能分车</b>'),
    ('src/pages/wh/DriverBoard.vue',
     '本页只负责看板与状态推进（既有后端没有分车接口，见下方口径说明）。',
     '本页只看板展示与状态推进。'),
    ('src/pages/wh/ExpiryReport.vue',
     '，由后端按 `到期日` 现算（与出库 FEFO 扣减同源）。', '，按到期日现算，与出库扣减同源。'),
    ('src/pages/wh/InboundList.vue',
     '<div class="kpi-sub">已登记、未落库存</div>', '<div class="kpi-sub">已登记、未入库</div>'),
    ('src/pages/wh/RouteSetup.vue',
     '<span class="rts-new-sub">没有车辆就建不了线路（后端要求 vehicle_id &gt; 0）</span>',
     '<span class="rts-new-sub">没有车辆就建不了线路</span>'),
    ('src/pages/wh/RouteSetup.vue',
     '（后端只有新建与「整体重排」两个动作）⇒', ' ⇒'),
    ('src/pages/wh/StaticFreeze.vue',
     '<span class="sfz-new-sub">部分盘点**必须**至少选 1 个商品，否则后端不会建单</span>',
     '<span class="sfz-new-sub">部分盘点**必须**至少选 1 个商品</span>'),
    ('src/pages/wh/Strategy.vue',
     '没建库位/没有波次时后端会回一句业务说明（如「仓库无可用库位」），那是**正常答复**，不是故障。',
     '没建库位/没有波次时会提示「仓库无可用库位」，那是**正常答复**，不是故障。'),
    ('src/pages/wh/Wastage.vue', '明确报错、整单不落库', '明确报错、整单不保存'),
]

# ── ② 跨行块替换（rel, 起始行, old 行列表[strip], new 行列表[strip]） ─────────
BLOCKS = [
    ('src/pages/reports/ArAging.vue', 30,
     ['1-30 / 31-60 / 60 以上 三档归类。数据源 <code>GET /api/reports/ar-aging</code>，',
      '与「坏账计提」读的是同一个后端函数；前端不重算分档。'],
     ['1-30 / 31-60 / 60 以上 三档归类。数据源 <code>GET /api/reports/ar-aging</code>。']),
    ('src/pages/reports/AvgOrder.vue', 41,
     ['🔴 后端 BI 自带的 <code>avg_order_value</code> 字段<b>未过滤订单状态</b>（把未送达订单也算进分母），',
      '与「销售额」口径不一致，会把均单算小 —— 本页<b>不采用</b>它，已登记为后端待修项。'],
     []),
    ('src/pages/reports/GenericReport.vue', 51,
     ['这张报表的入口是预留的：等对应模块上线、录了数据，它会自动开始出数，',
      '<b>不需要改代码、也不需要重新配置</b>。'],
     ['这张报表的入口是预留的：等对应模块上线、录了数据，它会自动开始出数。']),
    ('src/pages/reports/GenericReport.vue', 164,
     ['数据由报表引擎按 <code>report_definitions</code> 里的定义直接查询生成，前端<b>不做任何二次计算</b>；',
      '所有筛选值都走数据库参数绑定。'],
     ['数据由报表引擎按 <code>report_definitions</code> 里的定义直接查询生成，前端<b>不做任何二次计算</b>。']),
    ('src/pages/reports/GrossProfit.vue', 82,
     ['（退货以负数量自然扣减）。与首页三张毛利图同源，均读 <code>/api/reports/profit-breakdown</code>，',
      '前端不重算 —— 避免出现「本页毛利 ≠ 首页毛利」的第二份实现。未送达订单不计入；排序由后端按毛利排好。'],
     ['（退货以负数量自然扣减）。与首页三张毛利图同源，均读 <code>/api/reports/profit-breakdown</code>。',
      '未送达订单不计入。']),
    ('src/pages/reports/InventoryTurnover.vue', 109,
     ['周转次数 = 365 ÷ 周转天数。前端<b>不重算</b>周转，全部读后端',
      '<code>GET /api/reports/inventory-turnover</code>。'],
     ['周转次数 = 365 ÷ 周转天数。数据源',
      '<code>GET /api/reports/inventory-turnover</code>。']),
    ('src/pages/reports/VisitAchv.vue', 14,
     ['数据源 <code>GET /api/reports/visit-achv</code>。达成率 = 实际拜访数 ÷ 计划客户数；',
      '计划客户数见 visit_plan_items。🔴 若显示「暂无数据」，说明尚未制定拜访计划——是真实业务状态，并非接口异常。'],
     ['数据源 <code>GET /api/reports/visit-achv</code>。达成率 = 实际拜访数 ÷ 计划客户数。',
      '若暂无数据，说明尚未制定拜访计划。']),
    # 🔴 清单序号 49「（后端」被短锚点误定位到 :27，真实在 :248-249；
    #    只有跑全文件审计器才暴露（行号清单不可靠），此处补漏。
    ('src/pages/wh/RouteSetup.vue', 248,
     ['停靠点<b>逐个送达</b>；全部停靠点送达后线路自动置<b>已完成</b>（后端',
      '<code>delivery_stop_update</code> 里数出来的，不是前端判断）。'],
     ['停靠点<b>逐个送达</b>；全部停靠点送达后线路自动置<b>已完成</b>。']),
    ('src/pages/wh/DriverBoard.vue', 135,
     ['<br />⚠️ <b>已知限制</b>：分车（写车辆 + 司机）在既有后端<b>没有接口</b>',
      '（<code>erp_db.assign_vehicle()</code> 存在但没挂路由）⇒ 本页<b>只推状态、不能分车</b>，'],
     ['<br />⚠️ <b>已知限制</b>：分车（写车辆 + 司机）不在本页完成',
      '⇒ 本页<b>只推状态、不能分车</b>，']),
]

# ── ③ 守卫 ENUM_OK 放行（值域全中文 / 非枚举，逐条写清「值域从哪看的」） ──────
ENUM_ANCHOR = "    ('ResultCard.vue', 'source'):"
ENUM_ADD = """    ('FundsBalance.vue', 'type'):
        '值域全中文 —— 同文件 TYPES = [\"现金\",\"银行\",\"微信\",\"支付宝\",\"其他\"]（FundsBalance.vue:117），'
        '新建/编辑表单下拉与列表同源同值，界面不会出现英文。',
    ('FundsDoc.vue', 'type'):
        '值域全中文 —— 账户下拉来自同一资金账户表（FundsDoc.vue:113 的 accounts），'
        '类型取值与 FundsBalance.vue:117 的 TYPES 一致。',
    ('CopilotDrawer.vue', 'source'):
        '**不是枚举** —— a.source 由 artifacts computed 从最近一条 user 消息 content 截取前 14 字'
        '（CopilotDrawer.vue:3167-3174），是中文对话片段，不是后端代码值；'
        '与 ResultCard.vue 的 source 同理。',
"""


def main():
    dry = '--dry' in sys.argv
    # 幂等保护：守卫放行已写入 ⇒ 说明本补丁已应用过，绝不重跑（重跑会用改后版覆盖回滚底牌）
    if "('FundsBalance.vue', 'type')" in AUDIT.read_text(encoding='utf-8'):
        print('v826 已应用（守卫 ENUM_OK 放行已存在）→ 跳过写入，保护回滚底牌')
        return
    files = sorted({r for r, *_ in SUBS} | {r for r, *_ in BLOCKS})
    texts = {r: (V2 / r).read_text(encoding='utf-8') for r in files}
    before = dict(texts)

    # 备份（保留相对目录结构）
    if not dry:
        for r in files:
            dst = BACKUP / r
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(V2 / r, dst)
        shutil.copy2(AUDIT, ROOT / '.workbuddy/artifacts/v826-copy-backup/ui-devtext-leak-audit.py.orig')

    # ① 子串替换
    for rel, old, new in SUBS:
        t = texts[rel]
        n = t.count(old)
        assert n == 1, '[SUB] %s 命中 %d 次（应为 1）：%s' % (rel, n, old[:60])
        for bad in BAD_LITERAL:
            assert bad not in new, '[SUB] 新文案引入 BAD 串「%s」：%s' % (bad, new[:60])
        texts[rel] = t.replace(old, new, 1)
        print('  SUB  %-52s ✓' % rel.split('/')[-1])

    # ② 跨行块：同文件按起始行降序，避免删行导致行号漂移
    for rel in sorted({b[0] for b in BLOCKS}):
        blocks = sorted([b for b in BLOCKS if b[0] == rel], key=lambda x: -x[1])
        for _rel, start, olds, news in blocks:
            lines = texts[rel].splitlines(keepends=True)
            got = [lines[start - 1 + i].strip() for i in range(len(olds))]
            assert got == olds, '[BLOCK] %s:%d 行内容不符\n  期望 %s\n  实际 %s' % (
                rel, start, olds, got)
            indent = re.match(r'\s*', lines[start - 1]).group(0)
            eol = '\r\n' if lines[start - 1].endswith('\r\n') else '\n'
            repl = [indent + s + eol for s in news]
            lines[start - 1:start - 1 + len(olds)] = repl
            texts[rel] = ''.join(lines)
            print('  BLK  %-52s :%-4d %d→%d 行 ✓' % (
                rel.split('/')[-1], start, len(olds), len(news)))

    # ③ 守卫放行
    at = AUDIT.read_text(encoding='utf-8')
    assert at.count(ENUM_ANCHOR) == 1, '守卫 ENUM_OK 锚点不唯一'
    assert 'FundsBalance.vue' not in at, '守卫里已有 FundsBalance 放行，别重复加'
    at2 = at.replace(ENUM_ANCHOR, ENUM_ADD + ENUM_ANCHOR, 1)

    if dry:
        print('\n[dry-run] 未写入。共 %d 文件、%d 条子串替换、%d 个跨行块、守卫 +3 条放行。'
              % (len(files), len(SUBS), len(BLOCKS)))
        return

    for rel, t in texts.items():
        (V2 / rel).write_text(t, encoding='utf-8')
    AUDIT.write_text(at2, encoding='utf-8')

    # 写回自检：所有 old 必须消失
    left = []
    for rel, old, _ in SUBS:
        if old in (V2 / rel).read_text(encoding='utf-8'):
            left.append((rel, old[:50]))
    for _rel, _s, olds, news in BLOCKS:
        for o in olds:
            if o in news:
                continue  # 块内被原样保留的行（如数据源地址），不算残留
            if o in (V2 / _rel).read_text(encoding='utf-8'):
                left.append((_rel, o[:50]))
    assert not left, '写回后仍有 old 残留：%s' % left

    changed = [r for r in files if before[r] != texts[r]]
    print('\n写入完成：%d 文件改动（备份 %s）' % (len(changed), BACKUP))
    for r in changed:
        b, a = before[r].splitlines(), texts[r].splitlines()
        print('  %-58s %+d 行' % (r, len(a) - len(b)))
    print('守卫 ENUM_OK +3 条（FundsBalance / FundsDoc / CopilotDrawer）')


if __name__ == '__main__':
    main()
