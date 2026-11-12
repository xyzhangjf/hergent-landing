#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""状态写入静态守卫（v859 / T5-a）

用途：机读全仓所有对业务单据 status 的写入点，并与 `doc_state.DOC_SPECS` 的
跃迁白名单交叉校验。作为「状态跃迁收口到 set_doc_status」的施工单与验收基线。

为什么需要它：白名单只在被调用时生效。v859 之前 `set_doc_status` 在生产
**零调用**（`doc_versions` 表都不存在），所有写入都是裸 UPDATE ⇒ 白名单等于没装。

输出三份清单：
  A. 裸写债务：仍直接 `UPDATE <业务表> SET status='x'` 的点（应逐点收口）
  B. 豁免点：带 `# doc-state-exempt: <理由>` 的写入（约定内，不计债务）
  C. 非法跃迁：目标状态不在词表 / (from,to) 不被允许 —— 收口后会 500

用法：
  python3 state-write-guard.py [--root DIR] [--explicit] [--strict] [--json]

判据：
  · 只看 `.execute()/.executemany()` 调用里的 SQL 字面量（docstring 里举例不算）
  · 跳过 `_backup/`、`backups/`、`tools/`、`alembic/`、`__pycache__/`
  · 只认 DOC_SPECS 登记的表
"""
import argparse
import ast
import json
import os
import re
import sys
from collections import defaultdict

DEFAULT_ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'stage15', 'prod')
SKIP_DIRS = {'_backup', 'backups', '__pycache__', 'venv', '.git', 'node_modules', 'tools', 'alembic'}

RE_UPDATE = re.compile(r'\bUPDATE\s+([A-Za-z_][A-Za-z0-9_]*)', re.I)
RE_SET_STATUS = re.compile(r"\bstatus\s*=\s*'([A-Za-z_][A-Za-z0-9_]*)'", re.I)
RE_ANY_STATUS = re.compile(r"\bstatus\s*=\s*'([A-Za-z_][A-Za-z0-9_]*)'", re.I)
RE_GUARD = re.compile(r"guard_sql\(\s*'([a-z_]+)'\s*,\s*'([a-z_]+)'\s*\)")
EXEMPT = 'doc-state-exempt'


def _eval_literal(node):
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Dict):
        return {_eval_literal(k): _eval_literal(v) for k, v in zip(node.keys, node.values)}
    if isinstance(node, ast.List):
        return [_eval_literal(x) for x in node.elts]
    if isinstance(node, ast.Tuple):
        return tuple(_eval_literal(x) for x in node.elts)
    if isinstance(node, ast.Set):
        return {_eval_literal(x) for x in node.elts}
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'set':
        return set() if not node.args else set(_eval_literal(node.args[0]) or [])
    raise ValueError('unsupported node: %s' % type(node).__name__)


def load_specs(path):
    tree = ast.parse(open(path, encoding='utf-8').read())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
                isinstance(t, ast.Name) and t.id == 'DOC_SPECS' for t in node.targets):
            return _eval_literal(node.value)
    raise SystemExit('DOC_SPECS 未找到：%s' % path)


def iter_py(root):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for fn in filenames:
            if fn.endswith('.py'):
                yield os.path.join(dirpath, fn)


def scan_file(path, tables):
    """只看 execute/executemany 的实参字面量，避免把 docstring 里的举例算进来。"""
    out = []
    try:
        src = open(path, encoding='utf-8').read()
        tree = ast.parse(src)
    except (UnicodeDecodeError, OSError, SyntaxError):
        return out
    lines = src.splitlines()
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                and node.func.attr in ('execute', 'executemany', 'executescript')):
            continue
        parts = []
        for a in node.args:
            for sub in ast.walk(a):
                if isinstance(sub, ast.Constant) and isinstance(sub.value, str):
                    parts.append(sub.value)
        sql = ' '.join(parts)
        if 'UPDATE' not in sql.upper():
            continue
        m = RE_UPDATE.search(sql)
        if not m:
            # 动态表名（f-string 拼 `{DOC_TABLES[doc_type]}`）—— 正则看不见表名，
            # 早期版本会静默跳过 ⇒ 假绿。这里显式记为「需人工确认」。
            if re.search(r'\bUPDATE\s+\{', sql, re.I) and re.search(r"\bstatus\s*=\s*'", sql, re.I):
                out.append({'line': node.lineno, 'table': '?', 'doc_type': '?',
                            'to': '?', 'from': None, 'exempt': False, 'dynamic': True,
                            'snippet': ' '.join(sql.strip().split())[:110]})
            continue
        tbl = m.group(1).lower()
        if tbl not in tables:
            continue
        set_part = sql[m.end():]
        # 只在 SET 子句里找「status=…」，WHERE 里的 `AND status='draft'` 是条件不是赋值
        # （否则「按字段更新草稿」那条 `SET %s … WHERE status='draft'` 会被误报）。
        mw = re.search(r'\bWHERE\b', set_part, re.I)
        set_clause = set_part[:mw.start()] if mw else set_part
        sm = RE_SET_STATUS.search(set_clause)
        if not sm:
            continue
        to_status = sm.group(1)
        where_part = set_part[mw.start():] if mw else ''
        wm = RE_ANY_STATUS.search(where_part)
        from_status = wm.group(1) if wm else None
        exempt = any(EXEMPT in l for l in lines[max(0, node.lineno - 6):node.lineno - 1])
        out.append({'line': node.lineno, 'table': tbl, 'doc_type': tables[tbl],
                    'to': to_status, 'from': from_status, 'exempt': exempt,
                    'snippet': ' '.join(sql.strip().split())[:110]})
    return out


def scan_guards(path):
    out = []
    try:
        lines = open(path, encoding='utf-8').read().splitlines()
    except (UnicodeDecodeError, OSError):
        return out
    for i, line in enumerate(lines, 1):
        for m in RE_GUARD.finditer(line):
            out.append({'line': i, 'doc_type': m.group(1), 'to': m.group(2)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=DEFAULT_ROOT)
    ap.add_argument('--explicit', action='store_true')
    ap.add_argument('--strict', action='store_true', help='有非法跃迁或未豁免裸写则 exit 1')
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args()

    root = os.path.abspath(a.root)
    doc_state = os.path.join(root, 'db', 'queries', 'doc_state.py')
    if not os.path.exists(doc_state):
        raise SystemExit('找不到 doc_state.py：%s' % doc_state)
    specs = load_specs(doc_state)
    tables = {v['table']: k for k, v in specs.items()}

    writes, guards, files = [], [], list(iter_py(root))
    dynamic = []
    for f in files:
        rel = os.path.relpath(f, root)
        for w in scan_file(f, tables):
            w['file'] = rel
            (dynamic if w.get('dynamic') else writes).append(w)
        for g in scan_guards(f):
            g['file'] = rel
            guards.append(g)

    problems = []
    for w in writes:
        sp = specs[w['doc_type']]
        if w['to'] not in sp['statuses']:
            problems.append(dict(w, kind='unknown_target',
                                 msg='目标状态 %r 不在 %s 的 statuses 白名单' % (w['to'], w['doc_type'])))
            continue
        frm = w['from']
        if frm and frm in sp['statuses'] and w['to'] not in sp['transitions'].get(frm, set()) and w['to'] != frm:
            problems.append(dict(w, kind='illegal_transition',
                                 msg='%s → %s 不被允许（白名单 %s）' % (frm, w['to'], sorted(sp['transitions'].get(frm, set())))))

    debt = [w for w in writes if not w['exempt']]
    exempt = [w for w in writes if w['exempt']]

    if a.json:
        print(json.dumps({'root': root, 'files': len(files), 'debt': debt,
                          'exempt': exempt, 'guards': guards, 'problems': problems},
                         ensure_ascii=False, indent=1))
    else:
        print('根目录：%s（扫描 %d 个 .py）' % (root, len(files)))
        print('DOC_SPECS：%s' % ', '.join('%s←%s' % (k, v['table']) for k, v in specs.items()))
        by = defaultdict(list)
        for w in debt:
            by[w['doc_type']].append(w)
        print('\nA. 裸写债务（未走 set_doc_status）：%d 处' % len(debt))
        for dt in sorted(by):
            print('  %-16s %2d 处' % (dt, len(by[dt])))
            for w in by[dt]:
                print('     %s:%d  → %-16s  %s' % (w['file'], w['line'], w['to'],
                                                   w['snippet'] if a.explicit else w['snippet'][:60]))
        print('\nB. 约定内豁免（%s）：%d 处' % (EXEMPT, len(exempt)))
        for w in exempt:
            print('     %s:%d  %s → %s' % (w['file'], w['line'], w['doc_type'], w['to']))
        print('\nC. guard_sql 残留调用：%d 处' % len(guards))
        print('\nE. 动态表名写入（需人工确认，正则看不见表）：%d 处' % len(dynamic))
        for w in dynamic:
            print('     %s:%d  %s' % (w['file'], w['line'], w['snippet']))
        print('\nD. 非法/未知跃迁：%d 处' % len(problems))
        for p in problems:
            print('  ✗ %s:%d  [%s]  %s' % (p['file'], p['line'], p['kind'], p['msg']))
        if not problems:
            print('  ✓ 全部写入目标与跃迁都在白名单内')
        print('\n合计：裸写债务 %d / 豁免 %d / 动态 %d / 非法 %d'
              % (len(debt), len(exempt), len(dynamic), len(problems)))

    if a.strict and (problems or debt or dynamic):
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
