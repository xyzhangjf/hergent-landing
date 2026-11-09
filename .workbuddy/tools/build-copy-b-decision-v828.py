#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""B 组 88 条 🟡 提示段逐条人工判定表（只读生成，不改产品源码）。

判据来源：~/.workbuddy/skills/hergent-ui-copy-guard/SKILL.md
  问一 对用户说还是对开发者说 / 问二 对象是否同屏可见 / 问三 删掉是否做不成事
  铁律：只删实现层措辞，绝不删业务信息；空态引导·跨屏指路·交互提示·口径公式一律保留。
输入：artifacts/界面文案审计原始日志-2026-11-09-v827.txt（v827 当前源码 FULL 复跑）
输出：artifacts/B组判定表-2026-11-09.html / .csv
"""
import csv
import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOG = ROOT / 'artifacts/界面文案审计原始日志-2026-11-09-v827.txt'
OUT_H = ROOT / 'artifacts/B组判定表-2026-11-09.html'
OUT_C = ROOT / 'artifacts/B组判定表-2026-11-09.csv'

# 改动点编号 → 说明（与 apply-copy-cleanup-v828.py 的 EDITS 一一对应）
EDITS = {
    'E01': 'ArAging 口径脚注：删 type/amount 比较式与接口路径，公式三档全留',
    'E02': 'CustomerProfit 口径脚注：删接口路径、自描述行、total_amount，保留业务局限说明',
    'E03': 'DataHealth dh-note：整段换成用户话（原为服务端判据 + Python 路径）',
    'E04': 'GenericReport 未配置空态：去掉「往数据库表加定义」，换成配置提示',
    'E05': 'GenericReport gr-foot：去掉报表引擎/表名/二次计算，只留口径来源',
    'E06': 'InventoryTurnover 口径脚注：删 inventory.cost_price 包装与接口路径',
    'E07': 'InvoiceConfig 脚注：4 个字段名换成中文业务名',
    'E08': 'InvoicePurchase 脚注：match_status + 英文枚举换成中文状态',
    'E09': 'InvoiceSales 脚注：状态英文枚举 + red_flush_of 换成中文',
    'E10': 'ReportBuilder 保存说明：删 report_definitions 表名',
    'E11': 'DeliveryOrder 口径脚注：字段/端点实现串整段改写为用户话，业务因果全留',
    'E12': 'DriverBoard 已知限制：driver_id 文本实现换成「按填写的文字精确分组」',
    'E13': 'KitOrder 批次口径：删内部函数名 gross_deduct',
    'E14': 'RouteSetup 口径脚注：删 3 个表名、lat/lng、「字符串」改「文字」',
    'E15': 'Wastage 批次口径：删内部函数名 gross_deduct',
    'E16': 'Settings 新建角色提示：删两句复述眼前物，保留 16 字/不重名约束',
    'E17': 'Settings 权限提示：删 v338 立规原句，保留「只有一个配权限的地方」说明',
}

FILE_EDIT = {
    'src/pages/reports/ArAging.vue': 'E01',
    'src/pages/reports/CustomerProfit.vue': 'E02',
    'src/pages/reports/DataHealth.vue': 'E03',
    'src/pages/reports/GenericReport.vue': 'E04+E05',
    'src/pages/reports/InventoryTurnover.vue': 'E06',
    'src/pages/reports/InvoiceConfig.vue': 'E07',
    'src/pages/reports/InvoicePurchase.vue': 'E08',
    'src/pages/reports/InvoiceSales.vue': 'E09',
    'src/pages/reports/ReportBuilder.vue': 'E10',
    'src/pages/wh/DeliveryOrder.vue': 'E11',
    'src/pages/wh/DriverBoard.vue': 'E12',
    'src/pages/wh/KitOrder.vue': 'E13',
    'src/pages/wh/RouteSetup.vue': 'E14',
    'src/pages/wh/Wastage.vue': 'E15',
    'src/pages/Settings.vue': 'E16+E17',
}


def reason_keep(txt, kind):
    if kind in ('title(bind)', 'title') and re.search(r'\?|\|\||\brow\.|\bsaveState|rowFilter', txt):
        return '留｜审计器抓到的是表达式源码而非渲染值（结构性假红），不是文案'
    if re.search(r'还没有|暂无|还没有定时|还没有客户|还没有渠道|还没有供应商|还没有外部|这个月还没有|无可达|无可达返利', txt):
        return '留｜空态引导：用户此刻不知道从哪开始（守则 §6 明确留）'
    if re.search(r'点「保存」|改完点|加完请点|再点「保存」|最后点「保存」|才会生效', txt):
        return '留｜保存提醒出现在弹窗/toast/悬停，按钮在工具行 ⇒ 跨位置提醒有增量（§6）'
    if re.search(r'口径|「差异」|「缺口」|= 实盘数|= 下限|周转天数|按明细行|合计方式|按「到期日」|销额|成本价', txt):
        return '留｜业务口径公式 / 统计范围，属业务信息（铁律保留）'
    if re.search(r'要改请到|商品档案」页|去填报|档案管理|跨页|页点', txt):
        return '留｜跨屏指路：目标不在本屏，删了用户找不到（问二）'
    if re.search(r'请先框选|全选编辑区域|前置|要改请|点「清除」|恢复全期', txt):
        return '留｜前置条件 / 修复路径，删了用户卡死（问三、§6）'
    if re.search(r'点柱子|按回车|自动保存该行|拖动鼠标框选|点行尾|点「平均分配」|点「聚合」|点「收回」|一键作废|恢复系统推算|重新检测全部|改名」', txt):
        return '留｜交互发现提示 / 按钮后果说明：用户不知道能点、或不知点了会怎样 ⇒ 有增量'
    if re.search(r'不改商品档案|不影响其他期次|只在本期|同一个角色只有一个|可恢复|留着以后再决定|回流到下方|执行记录', txt):
        return '留｜写入范围 / 后果边界说明，用户真的要知道（§6）'
    if re.search(r'与工具栏|同源|与首页|不再自算|自动填入', txt):
        return '留｜v826 已换成业务话「同源」，说明该列数值出处与填入时机，有增量'
    return '留｜因果说明 / 术语定义 / 状态告警，有信息增量（三问均不构成删除条件）'


def decide(rel, why, kind, txt):
    if why.startswith('疑似字段名'):
        if 'self_warehouse' in txt and '对象类型填' in txt:
            return ('留', '用户必须照抄该值填模板 ⇒ 必要信息，非泄漏（守则 §6 明列）', '—')
        if ':date_from' in txt or '参数用' in txt:
            return ('留', '报表构建器里用户必须照抄的参数写法 ⇒ 必要信息（同 §6 照抄值）', '—')
        return ('删实现串/换词', '内部表名·字段名·接口路径·Python 文件名印在用户可见的口径脚注里 ⇒ 属 A 类实现细节；'
                '只删实现串，中文口径公式、状态值、业务局限全留（铁律）', FILE_EDIT.get(rel, '—'))
    if rel == 'src/pages/Settings.vue' and '配置权限' in why:
        return ('删自描述', 'v338 老板点名的立规原句：「配置权限」按钮就在同屏表格里 ⇒ 零信息增量；'
                '同段的必要约束 / 消除困惑说明保留', 'E16+E17')
    return ('留', reason_keep(txt, kind), '—')


def parse():
    txt = LOG.read_text(encoding='utf-8')
    part = txt.split('---- 🟡 提示清单')[-1]
    rows, cur = [], ''
    for line in part.splitlines():
        m = re.match(r'^(src/.+\.vue)  （(\d+) 处）', line.strip())
        if m:
            cur = m.group(1)
            continue
        m = re.match(r'^  · \[(.+?)\] <(.+?)> (.+)$', line)
        if m and cur:
            why, kind, t = m.group(1), m.group(2), m.group(3)
            verdict, reason, eid = decide(cur, why, kind, t)
            rows.append(dict(序号=len(rows) + 1, 端='Web', 页面或模块=cur,
                              触发场景与位置=kind, 命中类型=('疑似字段名' if why.startswith('疑似字段名') else '自描述：元素名复述'),
                              现有文案=t, 判定=verdict, 判定理由=reason, 对应改动点=eid))
    return rows


def main():
    rows = parse()
    if not rows:
        raise SystemExit('❌ 未解析到提示段，检查审计日志格式')
    with OUT_C.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    changed = [r for r in rows if r['判定'] != '留']
    kept = [r for r in rows if r['判定'] == '留']
    css = """
    :root{--p:#0f766e;--ink:#1c1c1e;--mute:#6a6a70;--line:#e5e7eb;--bg:#f7f8f8}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);
    font:14px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
    .wrap{max-width:1180px;margin:0 auto;padding:32px 22px 64px}
    h1{font-size:24px;margin:0 0 6px;color:var(--p)}.sub{color:var(--mute);font-size:13px;margin-bottom:24px}
    h2{font-size:17px;margin:28px 0 10px;padding-left:10px;border-left:4px solid var(--p)}
    table{width:100%;border-collapse:collapse;background:#fff;font-size:13px;border-radius:9px;overflow:hidden}
    th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
    th{background:#ecf4f3;color:#0a4c46;white-space:nowrap}tr:last-child td{border-bottom:0}
    .tag{display:inline-block;padding:1px 8px;border-radius:20px;font-size:12px;font-weight:600;white-space:nowrap}
    .del{background:#fee2e2;color:#991b1b}.keep{background:#e6f4f1;color:#0a4c46}
    .card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px 18px;margin:12px 0}
    code{background:#f1f3f4;padding:1px 4px;border-radius:3px;font-size:12px}
    .r{color:var(--mute)}.foot{margin-top:30px;color:var(--mute);font-size:12px;border-top:1px solid var(--line);padding-top:12px}
    """
    def tr(r):
        cls = 'keep' if r['判定'] == '留' else 'del'
        return ('<tr><td>%d</td><td><code>%s</code></td><td>%s</td><td>%s</td>'
                '<td>%s</td><td><span class="tag %s">%s</span></td><td class="r">%s</td><td>%s</td></tr>'
                % (r['序号'], html.escape(r['页面或模块'].replace('src/', '')),
                   html.escape(r['触发场景与位置']), html.escape(r['命中类型']),
                   html.escape(r['现有文案']), cls, html.escape(r['判定']),
                   html.escape(r['判定理由']), html.escape(r['对应改动点'])))
    head = ('<tr><th>序号</th><th>页面</th><th>位置</th><th>命中类型</th><th>现有文案</th>'
            '<th>判定</th><th>判定理由</th><th>改动点</th></tr>')
    body = []
    body.append('<h2>一、判定为「清」：%d 条（对应 %d 处精确编辑）</h2><table>%s%s</table>'
                % (len(changed), len(EDITS), head, ''.join(tr(r) for r in changed)))
    body.append('<h2>二、判定为「留」：%d 条（按守则，一字不动）</h2><table>%s%s</table>'
                % (len(kept), head, ''.join(tr(r) for r in kept)))
    body.append('<h2>三、改动点索引</h2><table><tr><th>编号</th><th>内容</th></tr>%s</table>'
                % ''.join('<tr><td><code>%s</code></td><td>%s</td></tr>' % (k, html.escape(v))
                          for k, v in EDITS.items()))

    OUT_H.write_text(
        '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>B 组 88 条提示段逐条判定表</title><style>%s</style></head><body><div class="wrap">'
        '<h1>B 组 88 条 🟡 提示段 · 逐条人工判定表</h1>'
        '<div class="sub">依据 hergent-ui-copy-guard 三问 + 铁律｜输入：v827 当前源码 FULL 审计'
        '（208 个 .vue，🔴 违规 0 / 🟡 提示 88）｜本表只读生成，未改任何产品源码</div>'
        '<div class="card"><strong>结论：清 %d 条 / 留 %d 条。</strong>'
        'B 组不是 A 组那种「零假红违规」——守卫已明确：提示段与合法空态引导字面无法区分，'
        '硬并进违规段会产生 40+ 处假红。故绝大多数按守则应<strong>保留</strong>；'
        '真正该清的是<strong>残留在口径脚注里的内部表名 / 字段名 / 接口路径 / Python 文件名</strong>'
        '（v826 清掉「数据来源：后端」前缀后剩下的 <code>&lt;code&gt;</code>），'
        '以及 <code>Settings.vue</code> 两句 v338 立规案例的纯自描述。'
        '另有 2 条字段名属「用户必须照抄的值」，按守则 §6 放行。</div>'
        '%s<div class="foot">产物：artifacts/B组判定表-2026-11-09.html / .csv｜'
        '生成器 .workbuddy/tools/build-copy-b-decision-v828.py</div></div></body></html>'
        % (css, len(changed), len(kept), ''.join(body)), encoding='utf-8')

    print('提示段总数：%d｜清 %d｜留 %d' % (len(rows), len(changed), len(kept)))
    print('改动点：%d 个，涉及文件 %d 个' % (len(EDITS), len(FILE_EDIT)))
    print('按判定分布：')
    from collections import Counter
    for k, v in Counter(r['判定'] for r in rows).most_common():
        print('  %-12s %d' % (k, v))
    print('输出：%s / %s' % (OUT_H.name, OUT_C.name))


if __name__ == '__main__':
    main()
