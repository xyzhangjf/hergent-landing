#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""E/F 组逐条判定表生成器（v832）
清单来源：artifacts/界面冗余文案排查清单-2026-11-09.csv 的 E/F 组（12 条）
判定口径：hergent-ui-copy-guard 三问 + 铁律「只删实现层措辞，绝不删业务信息」
产物：artifacts/EF组判定表-2026-11-09.{html,csv}
"""
import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'artifacts'

# (序号, 分组, 端, 文件, 位置, 现有文案, 判定, 依据, 改动点/处理)
ROWS = [
    # ── E 组：交付物预览板（非产品界面）────────────────────────────────
    ('183', 'E', '预览板', '汇总总表长名全称预览-v824.html', '页头副标题 :147',
     '用改动后的真实样式、按 375 / 320 屏宽分别换算 rpx 渲染的静态模拟（非真机截图）',
     '留',
     '载体非产品界面；「静态模拟（非真机截图）」是防误判标注 —— 删掉后读者会以为这是真机运行结果，属有害删除',
     '不动（载体为历史评审留档）'),
    ('184', 'E', '预览板', '汇总总表长名全称预览-v824.html', '底部「交互口径」段 :153',
     '交互口径：长名（≥12 个中文字当量）点名称看全称，用 catchtap 拦住冒泡 ⇒ 不会顺带展开/收起来源……列宽与行高稳定。',
     '留',
     '虽含 catchtap / CSS 属性名等实现细节，但这整段正是用户 v824 提出「不影响同一行其他内容与操作」的**合规证据**；删了等于删掉验收依据',
     '不动（历史留档，留存验收证据）'),
    ('185', 'E', '预览板', '汇总总表长名全称预览-v824.html', '底部「不动清单」段 :158',
     '不动清单：合计列、AI 建议列、规格单位副行、来源展开提示……',
     '留',
     '「不动清单」回答的正是评审最关心的问题「这次到底动了什么、没动什么」，属材料信息，不是产品文案',
     '不动'),
    ('186', 'E', '预览板', '填报页实施预览-v820.html', '页头副标题 :441',
     '用改动后的真实样式渲染的静态模拟（非真机截图）',
     '留', '同 183：防误判标注；且该板已用于 v820 上传前的设计确认',
     '不动'),
    ('187', 'E', '预览板', '小程序两页实施预览-v822.html', '底部不动清单 :166',
     '不动清单：品牌色与四档浅色',
     '留', '同 185：跨板重复是各板独立可读的设计，不是冗余',
     '不动'),
    ('188', 'E', '预览板', '小程序三页成套改版稿-2026-11-08.html', '总览板「四条规定」+ 三张分板 :272',
     '③ 默认只露 2 条',
     '留', '同一规定在总览与分板各出现一次属**分板独立可读**，每张分板单独发给协作者时必须自洽；删了分板会缺规则依据',
     '不动'),

    # ── F 组：边界项 ──────────────────────────────────────────────────
    ('189', 'F', 'Web', 'hergent-cn-v2/src/pages/Forecast.vue', '表尾口径说明浮层 :867',
     '……档案进价为空时回退到档案里的历史进价列。……档案缺则按规格串解析（如「250g*24瓶」=24、纯数字规格「12」=12）。',
     '改写',
     '口径公式（报单金额、单价、每箱数、合计、最终下单、不足一箱按一箱、加单）一字不动；只清两处实现痕迹：「回退到……列」是兜底机制 + 结构指代、「按规格串解析 + 两个例子」是解析算法',
     '①「档案进价为空时回退到档案里的历史进价列」→「档案进价为空时取该商品的历史进价」（与商品档案页可见列名「历史进价列」对齐到「历史进价」，避免两页术语打架）；②「档案缺则按规格串解析（如…）」→「档案里没填每箱数时，按商品规格自动换算」'),
    ('190', 'F', '小程序', 'pages/summary/summary.wxml', '汇总总表表尾 :63',
     'AI 建议 = 近 7 天销量预测（未来 7 天），仅供参考',
     '留',
     '清单待确认项的前提不成立：「近 7 天」是回看窗口、「（未来 7 天）」是预测期，指的不是同一件事 —— 删括号会丢掉预测期，属删业务信息',
     '不动'),
    ('191', 'F', 'Web', 'hergent-cn-v2/src/constants/psiLabels.js', 'PSI_NOTES 复用提示 :185',
     '选一个单位下单就行 / 登记到期日之后，临期预警和「先出最早到期」才会自动生效。',
     '留',
     '该文件注释已声明受 hergent-ui-copy-guard 约束、刻意抽出复用；expiry / stockNoExpiry 讲的是**不填会怎样**（业务后果），不是状态机制',
     '不动'),
    ('192', 'F', 'Web', 'hergent-cn-v2/src/pages/reports/InvoiceConfig.vue', '报表页 footnote :15',
     '⚠️ 本页为只读展示，暂不支持在线修改。配置开票平台属后续集成工作。',
     '改写',
     '「暂不支持」「属后续集成工作」是研发排期口径（与审计器违禁串「暂未开放」同类）；「别白找编辑入口」的告知必须留',
     '整句换为「⚠️ 本页为只读展示，不能在此修改。」'),
    ('193', 'F', '小程序', 'pages/mine/mine.wxml', '「我的提交」页备案区 :183',
     '备案号：鄂ICP备2026027973号-2X / 备案查询：beian.miit.gov.cn（点击复制网址）',
     '留',
     '工信部备案要求显著位置标注、不可删不可折叠；同屏注释已写明「小程序内无法直跳，故用点击复制」，交互提示必要',
     '不动'),
    ('194', 'F', 'Web', 'hergent-cn-v2/src/pages/reports/SalesOrderSummary.vue', '口径说明卡 :75',
     '与首页经营趋势同源。',
     '已闭环',
     '原条目的「前端只读展示、不重算」已被 v826（A 组）连带删除；现卡内只剩三条业务口径（统计范围 / 同源 / 未收金额公式），无实现措辞',
     '无需改动（v826 已完成）'),
]

TONE = {'留': '#0f766e', '改写': '#b45309', '已闭环': '#6b7c7a'}


def main():
    ART.mkdir(parents=True, exist_ok=True)
    # ---- CSV ----
    csv_p = ART / 'EF组判定表-2026-11-09.csv'
    with csv_p.open('w', encoding='utf-8-sig', newline='') as fh:
        w = csv.writer(fh)
        w.writerow(['序号', '分组', '端', '文件', '位置', '现有文案', '判定', '依据', '改动点/处理'])
        for r in ROWS:
            w.writerow(r)

    cnt = {}
    for r in ROWS:
        cnt[r[6]] = cnt.get(r[6], 0) + 1

    body = []
    for no, grp, side, f, loc, txt, verdict, why, act in ROWS:
        body.append(
            '<tr class="g%s"><td class="c"><b>%s</b><br><span class="grp">%s 组</span></td>'
            '<td><span class="side">%s</span></td>'
            '<td><code>%s</code><br><span class="loc">%s</span></td>'
            '<td class="quote">%s</td>'
            '<td class="c"><span class="vd" style="color:%s;border-color:%s">%s</span></td>'
            '<td>%s</td><td>%s</td></tr>'
            % (grp, no, grp, side, f, loc, txt, TONE[verdict], TONE[verdict], verdict, why, act))

    HTML = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>E/F 组逐条判定表 · 2026-11-09</title>
<style>
:root{--p:#0f766e;--p-ink:#0a4c46;--bg:#f5faf9;--border:#dbeae9}
*{box-sizing:border-box}
body{margin:0;padding:28px 32px;font:14px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#1d1d1f;background:var(--bg)}
h1{font-size:21px;margin:0 0 6px;color:var(--p-ink)}
.sub{color:#6b7c7a;font-size:13px;margin:0 0 18px}
.sum{background:#fff;border:1px solid var(--border);border-radius:10px;padding:14px 18px;margin-bottom:18px;font-size:13px;line-height:1.9}
.sum b{color:var(--p-ink)}
table{width:100%%;border-collapse:collapse;background:#fff;border:1px solid var(--border);font-size:13px}
th{background:var(--p);color:#fff;font-weight:600;text-align:left;padding:9px 10px;font-size:12.5px;white-space:nowrap}
td{padding:10px;border-top:1px solid var(--border);vertical-align:top}
tr.gE td{background:#fbfdfd}
td.c{text-align:center;white-space:nowrap}
.grp{font-size:11px;color:#6b7c7a}
.side{font-size:12px;padding:1px 7px;border-radius:20px;background:#ecf4f3;color:var(--p-ink);white-space:nowrap}
code{font:12px/1.5 ui-monospace,Menlo,monospace;color:#0a4c46;word-break:break-all}
.loc{font-size:11.5px;color:#6b7c7a}
.quote{color:#333;max-width:330px}
.vd{display:inline-block;padding:2px 10px;border:1px solid;border-radius:20px;font-weight:600;font-size:12px}
.foot{margin-top:16px;font-size:12px;color:#6b7c7a;line-height:1.9}
</style></head><body>
<h1>E / F 组逐条判定表</h1>
<p class="sub">清单来源：界面冗余文案排查清单-2026-11-09（E 组 6 条 + F 组 6 条，共 12 条）｜判定口径：hergent-ui-copy-guard 三问 + 铁律「只删实现层措辞，绝不删业务信息」</p>
<div class="sum">
<b>判定汇总：</b>改写 %d 条（F 组 189、192）· 留 %d 条（E 组 6 条 + F 组 190、191、193）· 已闭环 %d 条（F 组 194，v826 已完成）。<br>
<b>E 组 6 条全部保留</b>，依据三条：① 载体是 <code>artifacts/*.html</code> 评审留档，终端用户不可见，不属「面向用户展示」；② 属历史交付物，事后修改会让留档与当时评审所见不符，破坏可追溯性；③ 183／186 的「静态模拟（非真机截图）」是防误判标注，删了会让人误以为是真机结果。<br>
<b>F 组 190 的清单待确认项前提不成立：</b>「近 7 天」是回看窗口、「（未来 7 天）」是预测期 —— 不是重复，删括号会丢预测期。<br>
<b>F 组 194 已闭环：</b>原条目的「前端只读展示、不重算」在 v826（A 组）已连带删除。
</div>
<table>
<thead><tr><th>序号</th><th>端</th><th>文件 / 位置</th><th>现有文案</th><th>判定</th><th>依据</th><th>改动点 / 处理</th></tr></thead>
<tbody>
%s
</tbody></table>
<p class="foot">生成脚本：.workbuddy/tools/build-copy-ef-decision-v832.py（可复现）｜本表仅判定，不代表已改动</p>
</body></html>
""" % (cnt.get('改写', 0), cnt.get('留', 0), cnt.get('已闭环', 0), '\n'.join(body))

    html_p = ART / 'EF组判定表-2026-11-09.html'
    html_p.write_text(HTML, encoding='utf-8')
    print('判定表已生成：')
    print('  ', csv_p, csv_p.stat().st_size, 'B')
    print('  ', html_p, html_p.stat().st_size, 'B')
    print('判定分布：', cnt, '合计', len(ROWS))


if __name__ == '__main__':
    main()
