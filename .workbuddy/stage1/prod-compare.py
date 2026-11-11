#!/usr/bin/env python3
"""阶段 1 A · 生产文件比对（精简版：函数级漂移 + 行数 + 详细 diff 落盘）

关键判断：
  ① 生产相对本地基线漂移哪些「函数/类」？—— 漂移区若与阶段1 hunk 目标函数重叠，
     则 merge-sandbox 整文件推送会夹带「回退生产既有功能」，必须改用「对生产当前码
     打 hunk」的方式。
  ② 整文件推送净变哪些「函数」？—— 必须只含我新增/改动的阶段1 函数，绝不能删生产函数。
"""
import os
import re
import difflib

ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
PROD = os.path.join(ROOT, '.workbuddy/stage0/prod-src-latest')
LOCAL = '/Users/zhangjunfeng/Documents/hergent-erp/server'   # 真实本地基线（与 git 仓同址）
MERGE = os.path.join(ROOT, '.workbuddy/stage1/merge-sandbox/server')

DEPLOY = [
    ('db/queries/doc_state.py', 'db/queries/doc_state.py'),
    ('db/queries/approvals.py', 'db/queries/approvals.py'),
    ('db/queries/purchases.py', 'db/queries/purchases.py'),
    ('db/queries/sales.py', 'db/queries/sales.py'),
    ('erp_db.py', 'erp_db.py'),
    ('server.py', 'server.py'),
]


def read(p):
    try:
        with open(p, 'r', encoding='utf-8', errors='replace') as f:
            return f.read()
    except FileNotFoundError:
        return None


def funcsig(text):
    """返回 {lineno: 'def foo(...)' / 'class Foo'}"""
    out = {}
    if not text:
        return out
    for i, line in enumerate(text.splitlines(), 1):
        m = re.match(r'\s*(def|class)\s+([A-Za-z_][\w]*)\s*(\([^)]*\))?', line)
        if m:
            out[i] = (m.group(1), m.group(2), (m.group(3) or '')[:40])
    return out


def diff_funcs(a_text, b_text, alabel, blabel):
    """b 相对 a 新增/删除/改签名的函数名集合"""
    fa, fb = funcsig(a_text), funcsig(b_text)
    na, nb = {v[1] for v in fa.values()}, {v[1] for v in fb.values()}
    added = sorted(nb - na)
    removed = sorted(na - nb)
    changed = sorted(n for n in (na & nb)
                     if fa[[k for k,v in fa.items() if v[1]==n][0]][2]
                     != fb[[k for k,v in fb.items() if v[1]==n][0]][2])
    return added, removed, changed


def linecount(text):
    return len(text.splitlines()) if text is not None else 0


print('=' * 78)
print('阶段 1 A · 生产文件比对（函数级）')
print('=' * 78)

detail = []
for prod_rel, loc_rel in DEPLOY:
    pp = os.path.join(PROD, prod_rel)
    lp = os.path.join(LOCAL, loc_rel)
    mp = os.path.join(MERGE, loc_rel)
    ptext, ltext, mtext = read(pp), read(lp), read(mp)
    print('\n' + '-' * 78)
    print('FILE: %s' % prod_rel)
    print('  行数  生产=%d  本地基线=%d  合并产物=%d'
          % (linecount(ptext), linecount(ltext), linecount(mtext)))
    if ptext is None:
        print('  ① 生产无此文件 → 纯新增（文档状态机 doc_state.py）')
        print('  ② 推送 = 新增 %d 行文件' % linecount(mtext))
        continue
    # ① 漂移（本地基线 → 生产）
    a1, r1, c1 = diff_funcs(ltext, ptext, '本地基线', '生产')
    print('  ① 生产 vs 本地基线（漂移）:')
    print('     生产新增函数(%d): %s' % (len(a1), a1))
    print('     生产删除函数(%d): %s' % (len(r1), r1))
    print('     签名变化(%d): %s' % (len(c1), c1))
    # ② 推送净变（生产 → 合并产物）
    a2, r2, c2 = diff_funcs(ptext, mtext, '生产', '合并产物')
    print('  ② 整文件推送净变（生产→合并产物）:')
    print('     将新增函数(%d): %s' % (len(a2), a2))
    print('     将删除函数(%d): %s' % (len(r2), r2))
    print('     签名将变化(%d): %s' % (len(c2), c2))
    # 预警：② 删除的函数 = 会把生产既有功能冲掉（危险）
    if r2:
        print('     🔴 危险：整文件推送会【删除】生产这些函数，等同回退生产功能！')
    detail.append('\n##### %s' % prod_rel)
    detail.append('--- 漂移(本地基线→生产) 原始行diff ---')
    if ltext is not None:
        detail.append('\n'.join(difflib.unified_diff(ltext.splitlines(), ptext.splitlines(),
                                                     fromfile='local', tofile='prod', lineterm='', n=1)))
    detail.append('\n--- 推送净变(生产→合并产物) 原始行diff ---')
    detail.append('\n'.join(difflib.unified_diff(ptext.splitlines(), mtext.splitlines(),
                                                 fromfile='prod', tofile='merge', lineterm='', n=1)))

with open(os.path.join(ROOT, '.workbuddy/stage1/prod-drift-detail.txt'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(detail))
print('\n\n详细行级 diff 已写入 .workbuddy/stage1/prod-drift-detail.txt')
