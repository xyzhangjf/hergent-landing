#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""B 组文案清理（v828）：只清 24 条判定为「清」的提示段，17 处精确编辑 / 15 文件。

铁律：只删实现层措辞（内部表名·字段名·接口路径·Python 文件名·纯自描述），
      绝不删业务信息；空态引导 / 跨屏指路 / 交互提示 / 口径公式 / 照抄值一字不动。
用法：python3 apply-copy-cleanup-v828.py --dry   # 只断言，不写
      python3 apply-copy-cleanup-v828.py          # 备份 + 写入 + 自检
回滚：.workbuddy/artifacts/v828-copy-backup/<原路径>
"""
import difflib
import shutil
import sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / 'hergent-cn-v2'
BAK = ROOT / '.workbuddy/artifacts/v828-copy-backup'

# (编号, 相对路径, 改前精确文本, 改后精确文本)
EDITS = [
 ('E01', 'src/pages/reports/ArAging.vue',
  """      口径：只统计 <code>type='ar'</code>、状态非已结清、且 <code>amount &gt; paid_amount</code> 的应收单；
      余额 = 应收金额 − 已收金额；逾期天数 = 今天 − 到期日（到期日缺失才回退取创建日），按
      1-30 / 31-60 / 60 以上 三档归类。数据源 <code>GET /api/reports/ar-aging</code>。
""",
  """      口径：只统计状态非已结清、且尚有余额的应收单；
      余额 = 应收金额 − 已收金额；逾期天数 = 今天 − 到期日（到期日缺失才回退取创建日），按
      1-30 / 31-60 / 60 以上 三档归类。
"""),

 ('E02', 'src/pages/reports/CustomerProfit.vue',
  """      口径：数据源 <code>/api/reports/customer-profitability</code>，行 = 客户全字段 + 销额。
      销额 = 已送达 / 已签收订单 <code>total_amount</code> 求和（可信）；成本 / 利润 / 毛利率因缺进货价暂不可信，本页不展示。
      前端只读、不重算。
""",
  """      口径：销额 = 已送达 / 已签收订单金额求和（可信）；成本 / 利润 / 毛利率因缺进货价暂不可信，本页不展示。
      前端只读、不重算。
"""),

 ('E03', 'src/pages/reports/DataHealth.vue',
  """      <p class="dh-note">
        判据全部在服务端计算（<code>routers/data_health.py</code>），本页只负责呈现，不做任何二次加工 ——
        界面改写判据等于让「报警器」失去意义。
      </p>
""",
  """      <p class="dh-note">
        本页按统一判据给出自检结果，异常项可直接照清单处理。
      </p>
"""),

 ('E04', 'src/pages/reports/GenericReport.vue',
  """      <p class="gr-hollow-foot">
        补齐方式：在 <code>report_definitions</code> 里加一条定义即可。
      </p>
""",
  """      <p class="gr-hollow-foot">
        补齐方式：请先完成这张报表的数据口径配置。
      </p>
"""),

 ('E05', 'src/pages/reports/GenericReport.vue',
  """      <p class="gr-foot gr-foot-dim">
        数据由报表引擎按 <code>report_definitions</code> 里的定义直接查询生成，前端<b>不做任何二次计算</b>。
      </p>
""",
  """      <p class="gr-foot gr-foot-dim">
        报表按已配置的数据口径生成。
      </p>
"""),

 ('E06', 'src/pages/reports/InventoryTurnover.vue',
  """      口径：只统计「已送达 / 已签收」；期间成本 = 销量 × 商品进货价；库存金额 = 库存量 × 成本价
      （<code>inventory.cost_price</code> 为空时回退商品进货价）；周转天数 = 库存金额 ÷ 日均销售成本；
      周转次数 = 365 ÷ 周转天数。数据源
      <code>GET /api/reports/inventory-turnover</code>。
""",
  """      口径：只统计「已送达 / 已签收」；期间成本 = 销量 × 商品进货价；库存金额 = 库存量 × 成本价
      （成本价为空时回退商品进货价）；周转天数 = 库存金额 ÷ 日均销售成本；
      周转次数 = 365 ÷ 周转天数。
"""),

 ('E07', 'src/pages/reports/InvoiceConfig.vue',
  """      <p>🔴 每一项以 <code>config_key</code> 标识（如 <code>tax_no</code> 税号 / <code>platform</code> 开票平台），<code>config_json</code> 为参数详情，<code>is_active</code> 表示是否启用。</p>
""",
  """      <p>每一项对应一个配置名称（如税号、开票平台），并列出参数详情与是否启用。</p>
"""),

 ('E08', 'src/pages/reports/InvoicePurchase.vue',
  """      <p>🔴 <code>match_status</code> 表示这张进项票与采购单的勾兑状态（如 <code>unmatched</code> 未勾兑 / <code>matched</code> 已勾兑），用于核算进项税抵扣。</p>
""",
  """      <p>勾兑状态表示这张进项票与采购单的匹配情况（未勾兑 / 已勾兑），用于核算进项税抵扣。</p>
"""),

 ('E09', 'src/pages/reports/InvoiceSales.vue',
  """      <p>🔴 状态含 <code>scanned</code>（已扫描待开）/ <code>issued</code>（已开具）/ <code>red-flushed</code>（已红冲）；<code>red_flush_of</code> 有值表示这张是某张蓝票的红冲票。</p>
""",
  """      <p>状态含已扫描待开 / 已开具 / 已红冲；标注了红冲来源的，表示这张是某张蓝票的红冲票。</p>
"""),

 ('E10', 'src/pages/reports/ReportBuilder.vue',
  """      保存会写进 <code>report_definitions</code>、并记一条审计（含旧 SQL 原文，可据此回滚）。
      同一张报表只需配一次，之后升级不会覆盖人工改过的定义。
""",
  """      保存会记一条审计（含旧 SQL 原文，可据此回滚）。
      同一张报表只需配一次，之后升级不会覆盖人工改过的定义。
"""),

 ('E11', 'src/pages/wh/DeliveryOrder.vue',
  """      <p class="dvo-foot">
        口径：配送单的本体是<b>销售单</b>上的配送字段（<code>driver_id</code> / <code>vehicle_id</code> /
        <code>delivery_status</code>），不是独立单据表。
        <b>今日待配送</b>走 <code>/api/delivery-tasks</code>（只取
        <code>delivery_status='assigned'</code> 且下单日期 = 所选日期）；
        <b>全部配送单</b>走 <code>/api/sale-orders</code>，本地按「有配送状态」筛
        —— 两个视图<b>各用各的端点</b>，不混用，否则会以为"今天只有 3 单"其实是别人已签收。
""",
  """      <p class="dvo-foot">
        口径：配送单不是独立单据，配送信息记在<b>销售单</b>上。
        <b>今日待配送</b>只看所选日期、状态为待配送的单；
        <b>全部配送单</b>看所有有配送状态的单
        —— 两个视图口径不同，别混着读，否则会以为"今天只有 3 单"其实是别人已签收。
"""),

 ('E12', 'src/pages/wh/DriverBoard.vue',
  """        <br />⚠️ <b>已知限制</b>：分车（写车辆 + 司机）不在本页完成
        ⇒ 本页<b>只推状态、不能分车</b>，
        分车要在销售单侧完成。另一条：<code>driver_id</code> 在库里是<b>文本</b>（不是员工 ID），
        看板按文本精确分组 ⇒ 同一人写成「张三」和「张三 」会被算成两个司机。
""",
  """        <br />⚠️ <b>已知限制</b>：分车（写车辆 + 司机）不在本页完成
        ⇒ 本页<b>只推状态、不能分车</b>，
        分车要在销售单侧完成。另一条：司机姓名按填写的文字<b>精确分组</b> ⇒
        同一人写成「张三」和「张三 」会被算成两个司机。
"""),

 ('E13', 'src/pages/wh/KitOrder.vue',
  """          <br />✅ <b>批次口径</b>：确认走批次感知的 <code>gross_deduct</code> ——
""",
  """          <br />✅ <b>批次口径</b>：确认时按批次扣减库存 ——
"""),

 ('E14', 'src/pages/wh/RouteSetup.vue',
  """        口径：线路 = <code>delivery_routes</code> + <code>delivery_stops</code> 两张表，一条线路串多个客户，
        停靠点<b>逐个送达</b>；全部停靠点送达后线路自动置<b>已完成</b>。
        停靠点的「关联单号」是 <code>order_ids</code> 文本串（逗号分隔），改单不会自动同步到线路。
        <br />⚠️ <b>已知限制</b>：① <b>停靠点没有 GPS 采集入口</b>，<code>lat/lng</code> 恒为 0 ⇒
        「优化排序」走的是<b>按地址字符串排序</b>的兜底分支，不是真实路径规划（要真规划必须先补坐标）；
""",
  """        口径：一条线路串多个客户，
        停靠点<b>逐个送达</b>；全部停靠点送达后线路自动置<b>已完成</b>。
        停靠点的「关联单号」是 <b>一串逗号分隔的单号</b>，改单不会自动同步到线路。
        <br />⚠️ <b>已知限制</b>：① <b>停靠点没有 GPS 采集入口</b>，坐标恒为 0 ⇒
        「优化排序」走的是<b>按地址文字排序</b>的兜底分支，不是真实路径规划（要真规划必须先补坐标）；
"""),

 ('E15', 'src/pages/wh/Wastage.vue',
  """          <br />✅ <b>批次口径</b>：扣库存走批次感知的 <code>gross_deduct</code> ——
""",
  """          <br />✅ <b>批次口径</b>：扣库存按批次进行 ——
"""),

 ('E16', 'src/pages/Settings.vue',
  """            <p class="pm-new-tip">创建后它立刻出现在下面的表格里，接着点「配置权限」勾它的权限即可。
              名字最多 16 个字，不能和系统自带角色重名。</p>
""",
  """            <p class="pm-new-tip">名字最多 16 个字，不能和系统自带角色重名。</p>
"""),

 ('E17', 'src/pages/Settings.vue',
  """          <p class="pr-tip">
            点「配置权限」进入这个角色的明细。<b>同一个角色只有一个配权限的地方</b> ——
            改了就是真的改了，不会出现"这里改了那里没变"。
          </p>
""",
  """          <p class="pr-tip">
            <b>同一个角色只有一个配权限的地方</b> ——
            改了就是真的改了，不会出现"这里改了那里没变"。
          </p>
"""),
]


def main():
    dry = '--dry' in sys.argv
    by_file = OrderedDict()
    for eid, rel, old, new in EDITS:
        by_file.setdefault(rel, []).append((eid, old, new))

    # ── 干跑：逐条精确断言（old 恰好 1 次、new 尚未存在） ──────────
    problems = []
    for rel, items in by_file.items():
        p = V2 / rel
        if not p.exists():
            problems.append('%s 文件不存在' % rel)
            continue
        src = p.read_text(encoding='utf-8')
        cur = src
        for eid, old, new in items:
            n = cur.count(old)
            if n != 1:
                problems.append('%s %s 改前文本命中 %d 次（应恰好 1 次）' % (rel, eid, n))
            if new in cur:
                problems.append('%s %s 改后文本已存在 ⇒ 疑似重复执行' % (rel, eid))
            cur = cur.replace(old, new, 1)
    if problems:
        print('❌ 断言未通过：')
        for x in problems:
            print('   ', x)
        return 2
    print('✅ 干跑断言全绿：%d 处编辑 / %d 文件，逐条 old 恰好命中 1 次、new 均不存在'
          % (len(EDITS), len(by_file)))
    if dry:
        return 0

    # ── 备份（幂等：已存在则不覆盖，防重跑冲掉改前原件） ────────────
    BAK.mkdir(parents=True, exist_ok=True)
    for rel in by_file:
        dst = BAK / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if not dst.exists():
            shutil.copy2(V2 / rel, dst)
    print('备份：%s（%d 个原件，已存在则跳过）' % (BAK.relative_to(ROOT), len(by_file)))

    # ── 写入 ──────────────────────────────────────────────────
    add = dele = 0
    for rel, items in by_file.items():
        p = V2 / rel
        old_src = p.read_text(encoding='utf-8')
        cur = old_src
        for _eid, old, new in items:
            cur = cur.replace(old, new, 1)
        p.write_text(cur, encoding='utf-8')
        d = list(difflib.unified_diff(old_src.splitlines(), cur.splitlines(), lineterm='', n=0))
        add += sum(1 for x in d if x.startswith('+') and not x.startswith('+++'))
        dele += sum(1 for x in d if x.startswith('-') and not x.startswith('---'))
        print('  [改] %s' % rel)
    print('写入完成：%d 文件 / %d 处编辑 / 新增行 %d / 删除行 %d'
          % (len(by_file), len(EDITS), add, dele))

    # ── 自检 ──────────────────────────────────────────────────
    left = []
    for eid, rel, old, new in EDITS:
        s = (V2 / rel).read_text(encoding='utf-8')
        if old in s:
            left.append('%s 改前文本残留' % eid)
        if new not in s:
            left.append('%s 改后文本缺失' % eid)
    if left:
        print('❌ 写入自检失败：', left)
        return 3
    print('✅ 写入自检：17 处改前文本零残留、改后文本全部就位')
    return 0


if __name__ == '__main__':
    sys.exit(main())
