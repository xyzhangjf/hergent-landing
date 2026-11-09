#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v829｜C 组（小程序 21 条）逐条判定表。
以 v825 清单为底稿，按 hergent-ui-copy-guard §1 三问 / §3 铁律 / §6 边界逐条判。
🔴 只判不改：本脚本不碰产品源码。
"""
import csv
import html
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'artifacts/界面冗余文案排查清单-2026-11-09.csv'
OUT_CSV = ROOT / 'artifacts/C组判定表-2026-11-09.csv'
OUT_HTML = ROOT / 'artifacts/C组判定表-2026-11-09.html'

# 序号 -> (判定, 判定理由, 本轮动作, 改动点索引)
# 判定：清=删纯复述/实现措辞；改写=换词保留业务信息；留=守则要求一字不动
DECISION = {
 '150': ('清', '卡头副标题解释排序/默认条数/折叠策略，属「描述界面自身组织方式」（B 类自描述）；问二对象同屏可见，删掉零信息损失。', '整行删；连带删 .notice-hd-s 死样式', 'E01/E19'),
 '151': ('清', '清单锚点误报：:38 是 v820 的 HTML 注释（开发者可见、用户不可见）；真正用户可见的是 :190 展开条。「功能入口与参考提示」是对折叠区做分类说明，用户只需知道还有几条。', '只改 :190，删分类词，保留「其余 N 条 / 含未提交草稿 / 展开▾」；:38 注释不动', 'E02'),
 '152': ('清', '整条 msg-bar 已 bindtap 且右侧有 › 箭头，「点此查看」复述眼前物（守则 §1 问二）。', '删「· 点此查看」，保留通知类型说明', 'E03'),
 '153': ('改写', '前半句「把本期预报单分享到群里」复述同行「分享到群」按钮；但「同事点开直接报」是跨屏结果说明（守则 §6「结论回流到下方」类），属业务信息必须留。', '删前半句，留「同事点开直接报」', 'E04'),
 '154': ('改写', '「复制成本期样单」复述同行「复制生成样单」；但「往期报过的单」是**来源信息**（按钮没说复制的是哪来的单），「改完直接提交」是必要流程后果，按问三删掉会丢业务信息。', '压缩成「往期报过的单，改完直接提交」', 'E05'),
 '155': ('留', '购物车区(:340-357)与商品列表区(:301-332)是相邻但不同的区，用户展开购物车时商品行可能已滚出视口 ⇒ 属**跨位置指路**（守则 §6 明列留），不是复述眼前物。', '一字不动', '—'),
 '156': ('清', '同空态已有「清空搜索」按钮(:323)，副句复述按钮动作（问二）。', '删整行，按钮与空态主句保留；.empty-sub 仍有 3 个使用点，非死样式', 'E06'),
 '157': ('改写', '「点商品行看来源」复述每行可见的「N 条来源 ▾ 展开」；但「长名点开看全称」是**交互发现提示**（省略号本身不表示可点，守则 §6「点柱子可切到该月详情」明列留），删了 v824 全称功能将不可发现。', '删前半句，保留长名提示；弱提示色(.hd-sub)不动', 'E07'),
 '158': ('清', '「已读状态在网页端与小程序共用」解释跨端同步机制，属 A 类实现说明；前半句「定稿后发送」是业务信息保留。', '删分号后半句，保留「定稿」高亮与句号', 'E08'),
 '159': ('清', '括号内复述下方按钮动作，按钮就在同屏（问二）。', '删括号内容，步骤 1 主句保留', 'E09'),
 '160': ('清', 'placeholder「至少 8 位，含数字和字母」与页脚「密码至少 8 位，且需同时包含数字与字母」是同一条规则的重复解释。保留**页脚常显**那处：用户输入后 placeholder 消失，规则只放输入框会让输错时看不到要求。', 'placeholder 改「请输入新密码」（与同页风格一致），页脚规则原样保留', 'E10'),
 '161': ('清', '同空态已有「清除筛选条件」按钮(:318)，「去掉其中一项就能看到更多商品」复述按钮；「当前条件：…」是业务信息保留。', '删后半句', 'E11'),
 '162': ('留', '清单理由「解释幂等替换与单号不变的内部实现」站不住：文案里没有任何内部术语，是纯中文**业务后果**。源码 v758 注释明写设计意图「用户需要知道改的是哪一单（单号要能对上「我的提交」）」⇒ 对账必需，按问三留。', '一字不动', '—'),
 '163': ('留', '确认框里的**安心话**（不会多出一条单），守则 §6「还拿不准的话，先点取消」同类；删掉用户会担心重复报单。', '一字不动', '—'),
 '164': ('改写', '「数据已存本机／自动补传」是本地存储与续传的实现口径；但「数据没丢」是断网时最关键的安心信息，不能整句删。', '换成「已填的数量不会丢，联网后继续提交」', 'E12'),
 '165': ('改写', '「按月目标和剩余可报期次推算」是实现口径；「参考值、不是必须达到的数」是业务口径＋安心话（守则 §3 口径公式留）。', '压成「均单目标仅供参考，不是必须达到的数。」', 'E13'),
 '166': ('改写', '这是筛选态无法判定 inScope 时的**兜底后果说明**（源码 1158-1175 注释），此刻逐项回执还没发生、用户看不到；删掉会误以为商品都合规（问三）。「系统会核对」略带实现味，换成直接说后果。', '换成「提交时不在本期清单的商品会自动跳过」', 'E14'),
 '167': ('留', '确认框里「改数量不用撤回」的引导句，源码 v224 注释明写「第二句是事实而非安慰话」，用于防止用户走「撤回→重填」的错误路径；守则 §6 安心话/修复路径明列留。', '一字不动', '—'),
 '168': ('改写', '「先显示最近一期的数据」告知**当前看的是哪一期**，删掉会把兜底数据误读成当前期（问三）；但「先显示…的数据」带渲染规则味。', '两处都换成「当前显示最近一期」，业务信息不丢', 'E15/E16'),
 '169': ('改写', '顶部 period-warn(:53) 已常显含日期的完整同义句，切期次再弹整句是重复解释；但 toast 是即时反馈，用户可能已滚离顶部（守则 §6 跨位置提醒有增量）⇒ 不删，压成极简状态词。', '压成「该期次还没开始报单」', 'E17'),
 '170': ('改写', '同 #169，顶部 period-warn(:52) 常显含日期的完整同义句。', '压成「该期次已截止报单」', 'E18'),
}

FIELDS = ['序号', '分组', '端', '页面或模块', '触发场景与位置', '现有文案',
          '判定', '判定理由', '本轮动作', '改动点索引', '影响范围', '待确认项']


def main():
    rows = list(csv.DictReader(SRC.open(encoding='utf-8-sig')))
    c = [r for r in rows if r['分组'].startswith('C')]
    assert len(c) == 21, 'C 组应为 21 条，实际 %d' % len(c)
    out = []
    for r in c:
        no = r['序号']
        assert no in DECISION, '缺判定：#%s' % no
        verdict, why, action, eid = DECISION[no]
        out.append({
            '序号': no, '分组': r['分组'], '端': r['端'],
            '页面或模块': r['页面或模块'],
            '触发场景与位置': r['触发场景与位置'],
            '现有文案': r['现有文案'],
            '判定': verdict, '判定理由': why, '本轮动作': action,
            '改动点索引': eid,
            '影响范围': r['影响范围'], '待确认项': r['待确认项'],
        })
    with OUT_CSV.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(out)
    from collections import Counter
    cnt = Counter(r['判定'] for r in out)

    def esc(s):
        return html.escape(str(s))

    blocks = []
    for verdict, label, tone in [('清', '判定清（删纯复述 / 实现措辞）', '#0f766e'),
                                 ('改写', '判定改写（换词，业务信息一条不丢）', '#a16207'),
                                 ('留', '判定留（守则要求一字不动）', '#6b7280')]:
        items = [r for r in out if r['判定'] == verdict]
        lines = ['<h2 style="color:%s">%s · %d 条</h2>' % (tone, label, len(items)),
                 '<table><thead><tr>' + ''.join('<th>%s</th>' % k for k in
                  ['序号', '页面/位置', '现有文案', '判定理由', '本轮动作', '改动点', '待确认项']) +
                 '</tr></thead><tbody>']
        for r in items:
            lines.append('<tr>' + ''.join('<td>%s</td>' % esc(r[k]) for k in
                ['序号', '触发场景与位置', '现有文案', '判定理由', '本轮动作', '改动点索引', '待确认项']) + '</tr>')
        lines.append('</tbody></table>')
        blocks.append('\n'.join(lines))
    doc = """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<title>C 组（小程序 21 条）逐条判定表 · v829</title>
<style>
body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;margin:32px auto;max-width:1500px;color:#1c1c1e;background:#fafbfb;padding:0 24px 60px}
h1{font-size:24px;margin:0 0 6px} .meta{color:#6b7280;font-size:13px;margin-bottom:22px;line-height:1.8}
h2{font-size:17px;margin:30px 0 10px;border-left:4px solid currentColor;padding-left:10px}
table{border-collapse:collapse;width:100%;background:#fff;font-size:12px;line-height:1.65;box-shadow:0 1px 3px rgba(0,0,0,.06)}
th{background:#f3f6f5;text-align:left;padding:9px 10px;border:1px solid #e5ebea;white-space:nowrap;color:#374151}
td{padding:9px 10px;border:1px solid #eef2f1;vertical-align:top;word-break:break-word}
tr:nth-child(even) td{background:#fcfdfd}
.sum{background:#fff;border:1px solid #e5ebea;border-radius:10px;padding:14px 18px;margin:16px 0;font-size:14px;line-height:1.9}
code{background:#f3f6f5;padding:1px 5px;border-radius:4px;font-size:12px}
</style></head><body>
<h1>C 组（小程序 21 条）逐条判定表</h1>
<div class="meta">v829 · 2026-11-09 · 底稿 <code>界面冗余文案排查清单-2026-11-09.csv</code>；
判据 <code>hergent-ui-copy-guard</code> §1 三问 / §3 铁律「只删实现层措辞，绝不删业务信息」/ §6 边界案例。<br>
🔴 清单是 v825 时点快照，本轮全部以<b>当前源码</b>重取锚点与同屏结构；行号仅作定位，不作终判。</div>
<div class="sum"><b>判定汇总：</b>清 __CLEAR__ 条 · 改写 __REWRITE__ 条 · 留 __KEEP__ 条（合计 __TOTAL__）。<br>
<b>清单自身 1 处误报：</b>#151 的「功能入口与参考提示」在 <code>fill.wxml:38</code> 是 v820 的 HTML 注释（用户不可见），真正用户可见文案在 <code>:190</code> 展开条。<br>
<b>清单理由站不住的 4 条：</b>#155 跨位置指路、#162 对账信息、#163 / #167 确认框安心话 —— 按守则必须留。</div>
__BLOCKS__
</body></html>"""
    for k, v in [('__CLEAR__', cnt['清']), ('__REWRITE__', cnt['改写']),
                 ('__KEEP__', cnt['留']), ('__TOTAL__', len(out)),
                 ('__BLOCKS__', '\n'.join(blocks))]:
        doc = doc.replace(k, str(v))
    OUT_HTML.write_text(doc, encoding='utf-8')
    print('C 组判定表：%d 条 → 清 %d / 改写 %d / 留 %d' % (len(out), cnt['清'], cnt['改写'], cnt['留']))
    print('  →', OUT_CSV.relative_to(ROOT))
    print('  →', OUT_HTML.relative_to(ROOT))


if __name__ == '__main__':
    main()
