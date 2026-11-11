#!/usr/bin/env python3
"""把【纯阶段1 第3/4/5项】精确重定位到当前生产源码（prod-src-latest）。

方法：
  对 5 个改动文件，取 diff(PROD_SNAP -> merge-sandbox) 的 hunk，但【过滤】掉任何会删除
  「生产有、merge缺」函数的 hunk（这些是原始累积补丁误删的生产漂移功能：预付款/
  预测召回/员工附件/编辑闸门）。保留的 hunk 只做：新增 guard_sql/字段锁/doc_versions、
  或在既有行上改（加守卫+行数校验）——这些上下文在生产里逐字存在，fuzz=0 安全应用。

  结果 V2 = 当前生产 + 阶段1，生产既有功能一个不少。
"""
import os, re, shutil, subprocess

ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
SNAP = os.path.join(ROOT, '.workbuddy/stage0/prod-src-20261106')
MERGE = os.path.join(ROOT, '.workbuddy/stage1/merge-sandbox/server')
PROD = os.path.join(ROOT, '.workbuddy/stage0/prod-src-latest')
V2 = '/tmp/hg-rebase-v2'

PAIRS = {
    'db/queries/purchases.py': 'db/queries/purchases.py',
    'erp_db.py': 'erp_db.py',
    'server.py': 'server.py',
    'db/queries/sales.py': 'db/queries/sales.py',
    'db/queries/approvals.py': 'db/queries/approvals.py',
}

def read(p):
    try:
        return open(p, encoding='utf-8', errors='replace').read()
    except FileNotFoundError:
        return None

def funcs(t):
    out = set()
    for line in (t or '').splitlines():
        m = re.match(r'\s*(def|class)\s+([A-Za-z_][\w]*)\b', line)
        if m: out.add(m.group(2))
    return out

def parse_hunks(diff_text):
    """把 unified diff 拆成 hunk 列表，每个 hunk 含 header + 行（带前缀）。"""
    hunks = []
    cur = None
    for line in diff_text.splitlines():
        if line.startswith('@@'):
            if cur: hunks.append(cur)
            cur = {'hdr': line, 'lines': []}
        elif cur is not None:
            if line.startswith((' ', '+', '-')):
                cur['lines'].append(line)
            elif line == '\\ No newline at end of file':
                pass
    if cur: hunks.append(cur)
    return hunks

def keep_hunk(hunk, prod_funcs, merge_funcs):
    """hunk 若要删除『生产有、merge缺』的函数 def，则丢弃。"""
    removed_defs = set()
    for ln in hunk['lines']:
        if ln.startswith('-') and not ln.startswith('---'):
            m = re.match(r'-\s*(def|class)\s+([A-Za-z_][\w]*)\b', ln)
            if m: removed_defs.add(m.group(2))
    for d in removed_defs:
        if d in prod_funcs and d not in merge_funcs:
            return False, 'drop(删生产函数 %s)' % d
    return True, 'keep'

def hunk_to_patch(hunk):
    return hunk['hdr'] + '\n' + '\n'.join(hunk['lines']) + '\n'

# 准备 V2 = 当前生产副本
if os.path.exists(V2):
    shutil.rmtree(V2)
shutil.copytree(PROD, V2, symlinks=True)

report = []
for rel, mrel in PAIRS.items():
    snap_t = read(os.path.join(SNAP, rel))
    merge_t = read(os.path.join(MERGE, mrel))
    prod_t = read(os.path.join(PROD, rel))
    prod_funcs = funcs(prod_t); merge_funcs = funcs(merge_t)
    # diff(SNAP -> MERGE)
    d = subprocess.run(['diff', '-u',
                        os.path.join(SNAP, rel), os.path.join(MERGE, mrel)],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if d.returncode not in (0, 1):
        report.append('%s: diff 失败 %s' % (rel, d.stderr)); continue
    hunks = parse_hunks(d.stdout)
    kept, dropped = [], []
    for h in hunks:
        ok, why = keep_hunk(h, prod_funcs, merge_funcs)
        (kept if ok else dropped).append((h, why))
    # 把 kept hunks 拼成 patch，应用到 V2（fuzz=0）
    patch_path = '/tmp/hg-filtered-%s.patch' % rel.replace('/', '_')
    with open(patch_path, 'w') as f:
        # 写文件头让 patch -p1 认路径
        f.write('--- a/%s\n+++ b/%s\n' % (rel, rel))
        for h, _ in kept:
            f.write(hunk_to_patch(h))
    r = subprocess.run(['patch', '-p1', '--fuzz=0', '-i', patch_path],
                       cwd=V2, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    # 校验 V2 仍含全部生产函数
    v2_funcs = funcs(read(os.path.join(V2, rel)))
    lost = sorted(prod_funcs - v2_funcs)
    report.append('%s: hunks=%d keep=%d drop=%d | patch rc=%d | 丢函数=%s'
                  % (rel, len(hunks), len(kept), len(dropped), r.returncode,
                     lost if lost else '无'))
    if lost:
        report.append('   ⚠️ 仍丢函数：%s' % lost)

# 补 doc_state.py（纯新增）
shutil.copy(os.path.join(MERGE, 'db/queries/doc_state.py'),
            os.path.join(V2, 'db/queries/doc_state.py'))
report.append('db/queries/doc_state.py: 新增 587 行')

print('\n'.join(report))
print('\nV2: %s' % V2)
