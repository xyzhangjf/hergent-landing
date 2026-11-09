#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""E/F 组清理应用脚本（v832）

判定表：artifacts/EF组判定表-2026-11-09.csv
本次只落 2 条「改写」（F 组 189 / 192），共 3 处精确子串替换：
  - Forecast.vue 口径浮层：去「历史进价列」结构指代  → 「取该商品的历史进价」
    （改这条时特意与商品档案页 ProductArchive.vue 的可见列名「历史进价列」
      对齐到「历史进价」，避免两个页面术语打架）
  - Forecast.vue 口径浮层：去「按规格串解析 + 两个解析例子」→ 「按商品规格自动换算」
  - InvoiceConfig.vue footnote：去「暂不支持」「属后续集成工作」两处排期口径

铁律：只删实现层措辞，绝不删业务信息。口径公式（报单金额 / 单价 / 每箱数 /
     合计 / 最终下单 / 不足一箱按一箱 / 加单）一字未动。

用法：
  --dry   只校验断言，不写盘
  无参    备份后写入，并自检终态
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / 'hergent-cn-v2'
BAK = ROOT / '.workbuddy/artifacts/v832-copy-backup'

# (编号, 相对路径, 改前, 改后, 清单序号)
EDITS = [
    ('F189a', 'src/pages/Forecast.vue',
     '档案进价为空时回退到档案里的历史进价列。',
     '档案进价为空时取该商品的历史进价。',
     '189'),
    ('F189b', 'src/pages/Forecast.vue',
     '档案缺则按规格串解析（如「250g*24瓶」=24、纯数字规格「12」=12）。',
     '档案里没填每箱数时，按商品规格自动换算。',
     '189'),
    ('F192', 'src/pages/reports/InvoiceConfig.vue',
     '      <p>⚠️ 本页为只读展示，暂不支持在线修改。配置开票平台属后续集成工作。</p>\n',
     '      <p>⚠️ 本页为只读展示，不能在此修改。</p>\n',
     '192'),
]

FILES = sorted({e[1] for e in EDITS})


def main():
    dry = '--dry' in sys.argv
    cur = {r: (V2 / r).read_text(encoding='utf-8') for r in FILES}

    print('=== 断言校验（%d 处编辑 / %d 个文件）===' % (len(EDITS), len(FILES)))
    problems = []
    todo = []
    for eid, rel, old, new, no in EDITS:
        n_old = cur[rel].count(old)
        n_new = cur[rel].count(new)
        if n_old == 1:
            # 未执行过：断言 new 不应已存在（new 不是 old 子串时才可判定）
            if new not in old and n_new > 0:
                problems.append('%s [%s] new 已存在但 old 也在，疑似部分重复执行' % (eid, no))
            todo.append((eid, rel, old, new, no))
            print('  ✅ %-7s #%s  old 命中 1 次' % (eid, no))
        elif n_old == 0 and n_new == 1:
            print('  ⏭  %-7s #%s  已执行（old 0 / new 1），跳过' % (eid, no))
        else:
            problems.append('%s [%s] old 命中 %d 次、new %d 次（应为 1/0 或 0/1）'
                            % (eid, no, n_old, n_new))
            print('  ❌ %-7s #%s  old=%d new=%d' % (eid, no, n_old, n_new))

    if problems:
        print('\n❌ 断言未通过，未写入任何文件：')
        for p in problems:
            print('   -', p)
        return 1
    if not todo:
        print('\n全部已执行过，无事可做（幂等）。')
        return 0

    if dry:
        print('\n（--dry）以上 %d 处全部就绪，未写盘。' % len(todo))
        return 0

    # ---- 备份（不改写已有底牌）----
    BAK.mkdir(parents=True, exist_ok=True)
    for r in FILES:
        b = BAK / r
        if b.exists():
            print('  [备份已存在，保留原底牌] %s' % r)
            continue
        b.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(V2 / r, b)
        print('  [备份] %s' % r)

    # ---- 写入 ----
    print('\n=== 写入 ===')
    after = dict(cur)
    for eid, rel, old, new, no in todo:
        after[rel] = after[rel].replace(old, new, 1)
        print('  ✏️  %-7s #%s %s' % (eid, no, rel))
    for rel in FILES:
        if after[rel] != cur[rel]:
            (V2 / rel).write_text(after[rel], encoding='utf-8')

    # ---- 终态自检 ----
    print('\n=== 终态自检 ===')
    left = 0
    for eid, rel, old, new, no in EDITS:
        t = (V2 / rel).read_text(encoding='utf-8')
        ok = (t.count(old) == 0 and t.count(new) == 1)
        left += 0 if ok else 1
        print('  %s %-7s #%s old残留=%d new=%d' % ('✅' if ok else '❌', eid, no,
                                                   t.count(old), t.count(new)))

    # ---- 业务信息保留自检（口径公式不得丢）----
    f = (V2 / 'src/pages/Forecast.vue').read_text(encoding='utf-8')
    MUST = ['报单金额 = 最终下单数量（箱）× 单价（进价/箱）',
            '单价(进价/箱) = 商品档案的进价', '元/箱', '每箱数（= 每箱有几个报单单位）',
            '取商品档案的单位换算', '合计(箱) = ', '可为小数', '不足一箱按一箱',
            '厂商不拆零发货', '加单(箱)', '最终下单(箱)']
    miss = [m for m in MUST if m not in f]
    print('  业务信息（口径公式）%d/%d 保留%s'
          % (len(MUST) - len(miss), len(MUST), '' if not miss else '  缺失：' + str(miss)))

    if left or miss:
        print('\n❌ 终态异常')
        return 1
    print('\n✅ 写入完成：%d 文件 / %d 处编辑' % (len(FILES), len(todo)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
