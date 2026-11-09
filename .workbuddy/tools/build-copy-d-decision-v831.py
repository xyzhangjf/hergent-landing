#!/usr/bin/env python3
"""v831｜D 组 12 条逐条判定表（Web 展示/编辑态重复文案）。

判定依据 = hergent-ui-copy-guard 三问 + §6 边界案例 + 铁律「只删实现层措辞，绝不删业务信息」。
🔴 D 组的「重复」绝大多数是**查看态/编辑态各抄一份**（用户任一时刻只看一态），
   不是同屏冗余 ⇒ 删其一 = 让那一态丢提示，属功能退化。
"""
import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'artifacts'

# 序号, 页面, 位置, 现有文案, 判定, 判定依据, 建议处理方式, 影响范围, 待确认项
R = [
    ('171', 'Forecast.vue', '品牌筛选按钮 title :548/:1014 + 面板头 :551/:1017',
     '按品牌（供货方）筛选报单',
     '留', '守则问一/问三：title 后半「复制厂家编码/下单数量也只针对它们（与到货周期、搜索等筛选叠加生效）」是筛选叠加规则，业务信息；面板头解释「供货方」有增量。两态重复用户不可同时看到。',
     '不动（若要去重应抽常量，用户可见文案零变化）', '双态模板；抽常量涉及 script 改动', '是否抽常量（本轮不动，界面零收益）'),
    ('172', 'Forecast.vue', '到货周期按钮 title :566/:1032',
     '按到货周期（下单后第几天到货）筛选',
     '留', '守则问一/问三：「表格只显示这一档，复制报单也只复制这一档」是业务规则；括注解释「到货周期」含义有增量。两态重复不可见。',
     '不动', '双态模板', '同上'),
    ('173', 'Forecast.vue', '列设置面板副标 :408/:1130',
     '拖拽调整顺序 · 勾选控制显示',
     '改写', '守则问二：面板内勾选框就在眼前，「勾选控制显示」零信息增量（B 类自描述复述）；但「拖拽调整顺序」是交互发现提示，§6「点柱子可切到该月详情 → 留」。',
     '删「· 勾选控制显示」，留「拖拽调整顺序」，两态同步改（顺带消除漂移）', '双态各 1 处，共 2 处；不改逻辑', '无'),
    ('174', 'Forecast.vue', '零报单角标 title :512/:918',
     '已隐藏零报单（点这里恢复显示）',
     '留', '清单理由站不住：角标文字是「已隐藏 N 个零报单」，title 多出「点这里恢复显示」= 交互发现提示（§6 留），不是复述。aria-label 亦为无障碍必要信息。',
     '不动', '双态模板', '无'),
    ('175', 'Forecast.vue', '回退按钮 title :204/:1084',
     '放弃自上次保存以来的改动，回到起点（…刚进入编辑时的服务端内容）',
     '改写', '守则问三：括号是「回到哪一步」的业务信息，删了用户不敢点回退 ⇒ 不能删；只把「服务端」这个对开发者说的词换成用户话。',
     '「刚进入编辑时的服务端内容」→「刚进入编辑时的内容」，两态同步', '双态各 1 处，共 2 处', '无（已保留回退基线说明）'),
    ('176', 'Forecast.vue', '保存状态条 title :217/:1094',
     '内容已提交到服务器；继续改动需再次点「保存」',
     '改写', '守则问一：「服务器」是对开发者说的；状态条 title 三分支解释圆点含义有增量 ⇒ 不删 title，只换词。另注：v208 起 saved 态已退出编辑态，此分支实际不可见。',
     '「内容已提交到服务器」→「内容已保存」，两态同步', '双态各 1 处，共 2 处', '清单建议「删 title」不采纳（会丢圆点含义）'),
    ('177', 'Forecast.vue', '口径说明浮层 :867 / :1306',
     '口径说明（合计/单价换算口径）',
     '留', '🔴 清单理由站不住：两份浮层内容不同 —— 展示态讲「报单金额/单价换算/每箱数」，编辑态讲「最终下单箱数/单价可直接录入/沿用上期价」。不是重复解释同一套口径。守则铁律：口径公式属业务信息。',
     '不动', '双态模板 + 业务口径', '无（待确认项按守则判留）'),
    ('178', 'Forecast.vue', '建议算法按钮 title :1398 + 面板首句 :1402',
     '建议量全站只有一套算法（「补货建议」弹窗顶部同一份说明）',
     '清', '守则问一 A 类：「全站唯一实现」「同一份说明」是纯实现口径（§5「与后端算法一致 → 删」），且与按钮 title 逐字重复；面板下方 5 行算法公式是业务口径，全留。',
     '删面板整句 span + 按钮 title 压成「建议量算法说明」', '1 文件 2 处；算法公式 5 行不动', '无（待确认项：公式保留已确认）'),
    ('179', 'Wastage.vue', '新建表单 :61 / 页脚口径 :214 / 确认框 :511',
     '并生成会计凭证',
     '留', '🔴 清单「只留一处」会误删确认框警告：三处分属事前提示、详细口径、提交前最后确认；§6「确认框安心话留」，删了用户会在不知情下被扣库存。会计分录括注是财务口径，且下文「凭证科目由报损类型决定」需要它作指代。',
     '不动', '3 处均保留', '无（待确认项按守则判留）'),
    ('180', 'CronJobs.vue', '页头 :6 / KPI 副标 :22 / 记录区 :45',
     '到点自动执行',
     '改写', '§6 明列「到点自动执行，结论回流到下方『执行记录』→ 留」（跨位置指路）⇒ :45 不能删；:6 是页面定性 + 「结论可推送企业微信」有增量。真正零增量的是 :22 KPI「运行中」卡下的纯复述。',
     '只删 :22 那一行；:6/:45 逐字不动。.kpi-strip 是 grid（items stretch）⇒ 三卡仍等高', '1 文件 1 行', '无（清单「只留 :6」不采纳）'),
    ('181', 'AllocPanel.vue', '选门店模式说明 :812 / :820',
     '均完还能自己改',
     '留', '两个 v-if 互斥分支（未报单无目标 / 已有报单），用户只会看到其中一支 ⇒ 不是同屏重复。「均分后仍可手改」是交互提示，删任一分支会让该场景用户以为占比锁死。',
     '不动（要去重应抽常量，属纯代码重构）', '2 个互斥分支', '无'),
    ('182', 'BrandWindowCard.vue', '开关副提示 :29',
     '关掉后本功能完全不生效（等于回到上线前的行为），已配的星期不会被删除',
     '改写', '守则问一 A 类：「等于回到上线前的行为」是上线时间/版本口径（§5「v294 起才生效 → 删」同类）；「关掉后不生效」是开关后果、「已配的星期不会被删除」是 §6 安心话，都留。清单称「解释四遍」，实测 :29 仅 1 处，其余是不同区块的不同信息。',
     '删括注「（等于回到上线前的行为）」，其余逐字不动', '1 文件 1 处', '无（安心话保留）'),
]

COLS = ['序号', '页面或模块', '触发场景与位置', '现有文案', '判定',
        '判定依据', '建议处理方式', '影响范围', '待确认项']


def main():
    rows = [dict(zip(COLS, r)) for r in R]
    csvp = ART / 'D组判定表-2026-11-09.csv'
    with csvp.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        w.writerows(rows)

    cnt = {k: sum(1 for r in R if r[4] == k) for k in ('清', '改写', '留')}
    blocks = []
    for r in R:
        tone = {'清': '#b45309', '改写': '#0f766e', '留': '#5b6b6a'}[r[4]]
        cells = ''.join('<td>%s</td>' % (str(v).replace('<', '&lt;')) for v in r[1:])
        blocks.append('<tr><td><b>%s</b></td>%s</tr>' % (r[0], cells))
    # 判定列上色：在生成后按第 5 列替换
    for i, r in enumerate(R):
        c = {'清': '#b45309', '改写': '#0f766e', '留': '#5b6b6a'}[r[4]]
        blocks[i] = blocks[i].replace('<td>%s</td>' % r[4],
                                      '<td style="color:%s;font-weight:600">%s</td>' % (c, r[4]), 1)
    head = ''.join('<th>%s</th>' % c for c in COLS)
    html = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<title>D 组判定表（v831）</title><style>
body{margin:0;padding:28px;background:#f7faf9;color:#1c2b2a;font:14px/1.7 -apple-system,"PingFang SC",sans-serif}
h1{font-size:22px;color:#0a4c46;margin:0 0 6px}h2{font-size:15px;color:#0f766e;margin:22px 0 10px}
.sum{background:#ecf4f3;border:1px solid #dbeae9;border-radius:8px;padding:14px 18px;margin:14px 0}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #dbeae9;font-size:13px}
th,td{padding:8px 10px;border-bottom:1px solid #dbeae9;text-align:left;vertical-align:top}
th{background:#ecf4f3;color:#0a4c46;white-space:nowrap}tr:last-child td{border-bottom:none}
td:nth-child(4){max-width:250px}td:nth-child(6){max-width:340px}
</style></head><body>
<h1>D 组 12 条逐条判定表 <span style="font-size:13px;color:#5b6b6a">v831 · 2026-11-09</span></h1>
<div class="sum"><b>判定汇总：</b>清 __C__ 条 · 改写 __R__ 条 · 留 __K__ 条（合计 12）。<br>
<b>核心判断：</b>D 组的「重复」绝大多数是<b>查看态 / 编辑态各抄一份</b>，用户任一时刻只看一态 ⇒ 删其一会让那一态丢提示，属功能退化，不是界面冗余。<br>
<b>清单理由站不住的 4 条：</b>#174 title 多出「可点恢复」是交互发现；#177 两份浮层口径内容不同；#179 确认框警告删了会在不知情下扣库存；#181 是两个互斥分支。<br>
<b>守则硬边界：</b>§6 明列「到点自动执行，结论回流到下方『执行记录』→ 留」⇒ #180 只删 KPI 副标一处，不是「只留 :6」。</div>
<table><thead><tr>__HEAD__</tr></thead><tbody>__ROWS__</tbody></table>
</body></html>"""
    html = (html.replace('__C__', str(cnt['清'])).replace('__R__', str(cnt['改写']))
            .replace('__K__', str(cnt['留'])).replace('__HEAD__', head)
            .replace('__ROWS__', '\n'.join(blocks)))
    (ART / 'D组判定表-2026-11-09.html').write_text(html, encoding='utf-8')
    print('D 组判定表：清 %d / 改写 %d / 留 %d（合计 %d）' %
          (cnt['清'], cnt['改写'], cnt['留'], len(R)))
    print(' →', csvp.name, '/', (ART / 'D组判定表-2026-11-09.html').name)


if __name__ == '__main__':
    main()
