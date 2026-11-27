#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""只读探查：客户档案「可删除」的真实可达面。

问题背景
--------
1.4 要做「删除 / 停用」。直接级联删 88 张引用表不现实（风险高、租户间表结构还会漂）。
改走「零引用才允许硬删，有引用引导停用」。本脚本用来回答：
  ① 生产里到底有多少客户是零引用的（若比例极低，方案就得改）；
  ② 被引用时最主要的阻塞表是哪几张（决定提示文案要列哪几项）。

严格只读：`mode=ro`，不做任何写入。
"""
import sqlite3
import sys
from collections import Counter

DB = sys.argv[1] if len(sys.argv) > 1 else 'tenant_1.db'

# 子表：跟着客户走，不算「业务引用」（联系人、地址这类）
CHILD_TABLES = {
    'contact_persons', 'delivery_addresses', 'addresses',
    'contacts_fts', 'portal_tokens',
}
REF_COLS = ('contact_id', 'customer_id', 'supplier_id')


def main():
    c = sqlite3.connect('file:%s?mode=ro' % DB, uri=True)
    tabs = [r[0] for r in c.execute(
        "select name from sqlite_master where type='table' and name not like 'sqlite_%'"
    ).fetchall()]

    ref_map = {}   # table -> column
    for t in tabs:
        if t in CHILD_TABLES:
            continue
        try:
            cols = [r[1] for r in c.execute('PRAGMA table_info("%s")' % t).fetchall()]
        except Exception:
            continue
        for col in REF_COLS:
            if col in cols:
                ref_map[t] = col
                break

    print('=== 参与「引用判定」的表 %d 张 ===' % len(ref_map))
    total_rows = {}
    for t, col in sorted(ref_map.items()):
        try:
            n = c.execute('select count(*) from "%s"' % t).fetchone()[0]
        except Exception:
            n = -1
        total_rows[t] = n
    # 只打印有数据的表，空表不可能阻塞
    live = {t: n for t, n in total_rows.items() if n > 0}
    print('其中有数据的 %d 张：' % len(live))
    for t, n in sorted(live.items(), key=lambda x: -x[1]):
        print('  %-32s %-14s %d 行' % (t, ref_map[t], n))

    # 逐个客户统计引用数
    contacts = c.execute(
        "select id, name, type, is_active from contacts where type in ('customer','both')"
    ).fetchall()
    print('\n=== 客户总数 %d ===' % len(contacts))

    zero, blocked = [], []
    blocker_hist = Counter()
    for cid, name, _type, is_active in contacts:
        hits = {}
        for t, col in ref_map.items():
            if total_rows.get(t, 0) <= 0:
                continue          # 空表跳过，省时间
            try:
                n = c.execute(
                    'select count(*) from "%s" where %s=?' % (t, col), (cid,)
                ).fetchone()[0]
            except Exception:
                continue
            if n:
                hits[t] = n
        if hits:
            blocked.append((cid, name, hits))
            for t in hits:
                blocker_hist[t] += 1
        else:
            zero.append((cid, name, is_active))

    print('零引用（可硬删）: %d 个' % len(zero))
    print('有引用（只能停用）: %d 个' % len(blocked))
    if contacts:
        print('零引用占比: %.1f%%' % (100.0 * len(zero) / len(contacts)))

    print('\n=== 阻塞表 Top 12（按被多少客户引用）===')
    for t, n in blocker_hist.most_common(12):
        print('  %-32s %d 个客户' % (t, n))

    print('\n=== 有引用客户里，引用表只有 1 张的样本 5 条 ===')
    shown = 0
    for cid, name, hits in blocked:
        if len(hits) == 1 and shown < 5:
            print('  cid=%-5s %-22s %s' % (cid, name, hits))
            shown += 1

    print('\n=== 零引用客户样本 8 条 ===')
    for cid, name, act in zero[:8]:
        print('  cid=%-5s %-22s is_active=%s' % (cid, name, act))

    # 顺带确认 is_active 现状
    print('\n=== contacts.is_active 分布 ===')
    for r in c.execute("select is_active, count(*) from contacts group by is_active").fetchall():
        print('  is_active=%s → %d 行' % (r[0], r[1]))

    c.close()


if __name__ == '__main__':
    main()
