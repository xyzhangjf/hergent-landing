#!/usr/bin/env python3
"""v831｜D 组判定为「清/改写」的 6 条落地（10 处精确编辑 / 3 文件）。

纪律：
  · 只删实现层措辞与零增量复述，业务信息（口径公式、确认框警告、安心话、跨位置指路）一条不动；
  · 双态模板的两处**同步改**，避免清单点名的「同一面板抄两遍就一定会漂」；
  · 备份只在首次创建（幂等，绝不覆盖回滚底牌）；--dry 逐条断言；
  · new 可能是 old 的子串（压缩式改写）⇒ 终态按「出现次数增量」判，不用「new 已存在」误判。

用法：python3 apply-copy-cleanup-v831.py --dry | python3 apply-copy-cleanup-v831.py
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / 'hergent-cn-v2'
BAK = ROOT / '.workbuddy' / 'artifacts' / 'v831-copy-backup'

F_FC = 'src/pages/Forecast.vue'
F_CJ = 'src/pages/CronJobs.vue'
F_BW = 'src/components/forecast/BrandWindowCard.vue'

# (id, rel, kind, old, new, expect, 清单序号)
# kind: sub = 子串全量替换；delline = 删除包含 old 的整行（含换行）
EDITS = [
    ('E01', F_FC, 'sub',
     '<span class="col-menu-sub">拖拽调整顺序 · 勾选控制显示</span>',
     '<span class="col-menu-sub">拖拽调整顺序</span>', 2, '173'),
    ('E02', F_FC, 'sub',
     'title="放弃自上次保存以来的改动，回到起点（上次保存时的内容；本次若从未保存过，则是刚进入编辑时的服务端内容）"',
     'title="放弃自上次保存以来的改动，回到起点（上次保存时的内容；本次若从未保存过，则是刚进入编辑时的内容）"',
     2, '175'),
    ('E03', F_FC, 'sub',
     '内容已提交到服务器；继续改动需再次点「保存」',
     '内容已保存；继续改动需再次点「保存」', 2, '176'),
    ('E04', F_FC, 'sub',
     'title="建议量算法说明：全站唯一实现，弹窗与表格「建议(件)」列同一份"',
     'title="建议量算法说明"', 1, '178'),
    ('E05', F_FC, 'delline',
     '<span class="hint"><Icon name="info"/> 建议量全站只有一套算法（「补货建议」弹窗顶部同一份说明）</span>',
     '', 1, '178'),
    ('E06', F_CJ, 'delline',
     '<div class="kpi-sub">到点自动执行</div>', '', 1, '180'),
    ('E07', F_BW, 'sub',
     '关掉后本功能完全不生效（等于回到上线前的行为），已配的星期不会被删除',
     '关掉后本功能完全不生效，已配的星期不会被删除', 1, '182'),
]

FILES = sorted({e[1] for e in EDITS})


def before():
    return {r: (V2 / r).read_text(encoding='utf-8') for r in FILES}


def apply(text, e):
    eid, rel, kind, old, new, expect, no = e
    if kind == 'sub':
        return text.replace(old, new)
    # delline：按行删，保留其余行的原有缩进与换行
    lines = text.splitlines(keepends=True)
    kept = [ln for ln in lines if old not in ln]
    return ''.join(kept)


def check(src, e):
    eid, rel, kind, old, new, expect, no = e
    text = src[rel]
    if kind == 'delline':
        n = sum(1 for ln in text.splitlines() if old in ln)
        return n, expect
    return text.count(old), expect


def main():
    dry = '--dry' in sys.argv
    src = before()

    # ① 逐条断言：改前 old 恰 expect 次
    problems = []
    for e in EDITS:
        n, want = check(src, e)
        if n != want:
            problems.append('%s(%s) %s old 命中 %d 次，应为 %d'
                            % (e[0], e[6], e[1], n, want))
    if problems:
        print('❌ 干跑断言失败：')
        for p in problems:
            print('   ', p)
        return 2
    print('✅ 干跑断言：%d 条编辑规则 / %d 处落点 / %d 文件全部精确命中'
          % (len(EDITS), sum(e[5] for e in EDITS), len(FILES)))
    if dry:
        for e in EDITS:
            print('   %s [%s] #%s ×%d  %s' % (e[0], e[2], e[6], e[5], e[1]))
        return 0

    # ② 备份只在首次创建（幂等保护，绝不覆盖回滚底牌）
    first = not BAK.exists()
    BAK.mkdir(parents=True, exist_ok=True)
    for r in FILES:
        dst = BAK / r
        dst.parent.mkdir(parents=True, exist_ok=True)
        if not dst.exists():
            shutil.copy2(V2 / r, dst)
    print('备份：%s（%d 个改前原件%s）'
          % (BAK.relative_to(ROOT), len(FILES), '，首次创建' if first else '，已存在未覆盖'))

    # ③ 记录改前 new 次数（用于「增量」终态判据）
    n0 = {e[0]: (src[e[1]].count(e[4]) if e[4] else 0) for e in EDITS}

    # ④ 写入
    after = dict(src)
    for e in EDITS:
        after[e[1]] = apply(after[e[1]], e)
    for r in FILES:
        (V2 / r).write_text(after[r], encoding='utf-8')

    # ⑤ 终态自检：old 零残留 + new 次数增量正确 + 行数变化统计
    left = []
    for e in EDITS:
        eid, rel, kind, old, new, expect, no = e
        if kind == 'delline':
            if sum(1 for ln in after[rel].splitlines() if old in ln) != 0:
                left.append('%s 删除行残留' % eid)
        else:
            if old in after[rel]:
                left.append('%s old 残留' % eid)
            delta = after[rel].count(new) - n0[eid]
            if delta != expect:
                left.append('%s new 增量 %d（应为 %d）' % (eid, delta, expect))

    ch = [r for r in FILES if after[r] != src[r]]
    add = sum(after[r].count('\n') - src[r].count('\n') for r in FILES)
    print('写入完成：%d 文件改动 / %d 处编辑 / 净行数 %+d' %
          (len(ch), sum(e[5] for e in EDITS), add))
    if left:
        print('❌ 终态自检失败：')
        for x in left:
            print('   ', x)
        return 3
    print('✅ 终态自检：old 零残留、new 增量全部正确')
    return 0


if __name__ == '__main__':
    sys.exit(main())
