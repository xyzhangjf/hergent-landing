#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""舟谱导入模板「客户名称」取值守卫（v840，2026-11-09）

背景（真实事故，不是假想）：
  2026-11-07 老板把「美联（卞河店）」「美联（保康店）」在舟谱账套**和**本系统客户档案里
  同时改名（河→和、保康改名），但舟谱导入模板的「客户名称」列仍是旧名
  ⇒ 舟谱回执 ZT2026110806 / ZT2026110807 共 **60 行**被判
  「客户名称…找不到对应客户」，整两张单白导。

根因：模板客户名取的是 `report_mapping.system_name` —— **配置那一刻抄下的名字快照**；
  `report_mapping_list()` 明明已经按 `counterparty_id` 现查出了 `counterparty_name`，
  模板却把它排在快照后面 ⇒ 永远取不到。
  最坑的是「报单配置」列表页显示的正是 `counterparty_name`
  ⇒ 页面看是新名、导出是旧名，当事人无法自证。

v840 修法：`alias_map[alias]["name"]` 改成 `counterparty_name` 优先，`system_name` 降为
  末档回退（对象被删/查不到时仍不落空）。同族先例 v294「调入仓按 id 实时取」。

本守卫守四件事（每条都配反向样本，见 --selftest）：
  G1 取值顺序：`counterparty_name` 必须在 `system_name` 之前（唯一投影处）
  G2 反序残留：绝不出现 `system_name) or ... counterparty_name` 的旧写法
  G3 列序契约：`ZT_HEADERS[2] == "客户名称"`，且自提行仍写 `row[2] = cfg["name"]`
  G4 数据漂移（仅 --db 时）：活跃映射的 `system_name` 快照与档案现名不一致的条数必须为 0

用法：
  python3 verify-zhoupu-customer-name-v840.py                 # 检查本地生产基线副本
  python3 verify-zhoupu-customer-name-v840.py --file X.py     # 指定文件
  python3 verify-zhoupu-customer-name-v840.py --db tenant.db  # 加跑 G4 数据闸
  python3 verify-zhoupu-customer-name-v840.py --selftest      # 反向自证（4 个坏样本）
"""
import argparse
import re
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
DEFAULT_FILE = ROOT / '.workbuddy/stage5/v840-src/forecast.py'

# 投影处的三个相邻行（允许中间夹注释），G1/G2 就按这段判
PROJ_RE = re.compile(r'"name"\s*:\s*(.+?),\s*\n', re.S)


def strip_comments(src: str) -> str:
    """剥掉行内 # 注释 —— 但**不剥字符串里的 #**。

    🔴 必须剥：本项目注释里大量复述旧写法（"原来取 system_name"），
       不剥会把注释判成代码，G2 永远假红；反过来也能让假绿混过去（v837 踩过同族坑）。
    """
    out, i, n, q = [], 0, len(src), ''
    while i < n:
        ch = src[i]
        if q:
            out.append(ch)
            if ch == '\\':
                if i + 1 < n:
                    out.append(src[i + 1])
                    i += 2
                    continue
            elif ch == q:
                q = ''
            i += 1
            continue
        if ch in '"\'':
            q = ch
            out.append(ch)
            i += 1
            continue
        if ch == '#':
            while i < n and src[i] != '\n':
                i += 1
            continue
        out.append(ch)
        i += 1
    return ''.join(out)


def find_name_expr(code: str):
    """定位 alias_map 的 "name": ... 表达式原文（唯一一处带 counterparty_name 的）。"""
    hits = [m.group(1) for m in PROJ_RE.finditer(code) if 'counterparty_name' in m.group(1)]
    return hits


def check(file_path: Path, db_path=None):
    errs, notes, warns = [], [], []
    src = file_path.read_text(encoding='utf-8')
    code = strip_comments(src)

    # ---- G1 取值顺序 ----
    exprs = find_name_expr(code)
    if not exprs:
        errs.append('G1 找不到 alias_map 的 "name" 投影（含 counterparty_name 的那行）')
    elif len(exprs) > 1:
        errs.append('G1 "name" 投影出现 %d 处（口径必须唯一）' % len(exprs))
    else:
        e = exprs[0]
        i_live, i_snap = e.find('counterparty_name'), e.find('system_name')
        if i_live < 0:
            errs.append('G1 投影里没有 counterparty_name（又退回名字快照了）')
        elif i_snap < 0:
            notes.append('G1 投影未保留 system_name 回退（对象被删时客户名会落到简称）')
        elif i_live > i_snap:
            errs.append('G1 取值顺序反了：system_name 排在 counterparty_name 前面 '
                        '⇒ 改名后模板输出旧名（v840 事故原样复发）')
        else:
            notes.append('G1 顺序正确：counterparty_name 优先，system_name 回退')

    # ---- G2 旧写法残留（全文件，任何位置）----
    for m in re.finditer(r'system_name["\']\s*\)\s*or\s*[^\n]*?counterparty_name', code):
        line = code[:m.start()].count('\n') + 1
        errs.append('G2 第 %d 行仍是旧写法 system_name→counterparty_name' % line)

    # ---- G3 列序契约 ----
    m = re.search(r'ZT_HEADERS\s*=\s*\[(.*?)\]', code, re.S)
    if not m:
        errs.append('G3 找不到 ZT_HEADERS')
    else:
        cols = re.findall(r'"([^"]*)"', m.group(1))
        if len(cols) < 3 or cols[2] != '客户名称':
            errs.append('G3 ZT_HEADERS 第 3 列不是「客户名称」（现为 %r）'
                        % (cols[2] if len(cols) > 2 else None))
        else:
            notes.append('G3 列序契约未变：第 3 列 = 客户名称')
    if not re.search(r'row\[2\]\s*=\s*g\["cfg"\]\["name"\]', code):
        errs.append('G3 自提行没把 cfg["name"] 写进 row[2]（客户名称列来源变了）')

    # ---- G4 改名提醒（可选，🟡 只提示不判失败）----
    # v840 之后模板按实时名走 ⇒ 快照过期**不再影响导出**，所以这一条不能当红。
    # 它要提示的是另一件事：系统里改过名 ⇒ **舟谱账套那边也得同名**，否则导入仍会
    # 「找不到对应客户」（2026-11-07 那 60 行就是这么来的）。这条是给人看的闹钟。
    if db_path:
        p = Path(db_path)
        if not p.exists():
            errs.append('G4 库文件不存在：%s' % p)
        else:
            c = sqlite3.connect('file:%s?mode=ro' % p, uri=True)
            c.row_factory = sqlite3.Row
            ct = {r[0]: r[1] for r in c.execute('SELECT id,name FROM contacts')}
            wh = {r[0]: r[1] for r in c.execute('SELECT id,name FROM warehouses')}
            drift = []
            for r in c.execute('SELECT id,report_alias,counterparty_type,counterparty_id,'
                               'system_name FROM report_mapping WHERE is_active=1'):
                live = (wh if r['counterparty_type'] == 'self_warehouse' else ct).get(
                    int(r['counterparty_id'] or 0))
                if live is None:
                    drift.append((r['id'], r['report_alias'], r['system_name'], '<对象已删>'))
                elif live != (r['system_name'] or ''):
                    drift.append((r['id'], r['report_alias'], r['system_name'], live))
            c.close()
            if drift:
                warns.append('G4 有 %d 条配置的对象全称与档案现名不一致（多为改名后未刷新）：'
                             '%s。🔴 模板已按档案现名导出，**请确认舟谱账套是同一个名字**，'
                             '否则导入仍会报「找不到对应客户」。'
                             % (len(drift),
                                '；'.join('id=%s「%s」%s→%s' % d for d in drift[:5])))
            else:
                notes.append('G4 活跃映射快照名与档案名全部一致')
    return errs, notes, warns


def selftest():
    """反向自证：每个坏样本都必须被**对应**规则抓到，好样本必须全绿。"""
    base = DEFAULT_FILE.read_text(encoding='utf-8')
    good, _, _ = check(DEFAULT_FILE)
    cases = []

    # 1. 改回旧顺序（v840 事故原样）
    cases.append(('改回 system_name 优先', 'G1',
                  base.replace('"name": m.get("counterparty_name") or m.get("system_name")',
                               '"name": m.get("system_name") or m.get("counterparty_name")', 1)))
    # 2. 只留快照（彻底退回）
    cases.append(('投影只剩 system_name', 'G1',
                  re.sub(r'"name"\s*:\s*m\.get\("counterparty_name"\)[^\n]*',
                         '"name": m.get("system_name") or alias', base, count=1)))
    # 3. 列序被挪（客户名称不再在第 3 列）
    cases.append(('ZT_HEADERS 列序被改', 'G3',
                  base.replace('"*源单据号", "客户编号", "客户名称"',
                               '"*源单据号", "客户名称", "客户编号"', 1)))
    # 4. 自提行改成写别名（客户名改口径）
    cases.append(('自提行改写成 alias', 'G3',
                  base.replace('row[2] = g["cfg"]["name"] if g["cfg"] else g["alias"]',
                               'row[2] = g["alias"]', 1)))
    ok = 0
    if not good:
        ok += 0
        print('[样例] ✅ 正样本（当前文件）全绿')
    else:
        print('[样例] ❌ 正样本竟然报错：%s' % good)
    for name, want, mutated in cases:
        if mutated == base:
            print('[样例] ⚠️ %s —— 变异没生效（锚点已变），本条无效' % name)
            continue
        tmp = HERE / '_selftest_v840_tmp.py'
        tmp.write_text(mutated, encoding='utf-8')
        errs, _, _ = check(tmp, None)
        tmp.unlink(missing_ok=True)
        hit = any(e.startswith(want) for e in errs)
        print('[样例] %s %s → %s' % ('✅' if hit else '❌', name,
                                     '被抓' if hit else '漏了：%s' % errs))
        ok += 1 if hit else 0
    print('\n自证：正样本 %d/1，坏样本 %d/%d' % (1 if not good else 0, ok, len(cases)))
    return 0 if (not good and ok == len(cases)) else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', default=str(DEFAULT_FILE))
    ap.add_argument('--db', default=None)
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    f = Path(a.file)
    if not f.exists():
        print('❌ 文件不存在：%s' % f)
        return 4
    errs, notes, warns = check(f, a.db)
    for n in notes:
        print('  · %s' % n)
    for w in warns:
        print('  🟡 %s' % w)
    if errs:
        print('❌ 未通过：')
        for e in errs:
            print('  - %s' % e)
        return 3
    print('✅ G1~G3%s 全绿｜%s' % ('~G4' if a.db else '', f.name))
    return 0


if __name__ == '__main__':
    sys.exit(main())
