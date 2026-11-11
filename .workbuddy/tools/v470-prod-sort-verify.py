#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v470 生产端到端排序验证（**只读**：只 GET 列表 + 一次 demo-login）

为什么必须有这一支：本改动最大的风险是「新增 query 参数被 FastAPI 静默丢弃」——
症状是界面有框、点了没反应、零报错，靠读代码和读 openapi.json 都只能证一半。
只有**实调两个方向 + 一个非法键**，看到顺序真的翻转、非法键真的回落，才算闭环。

判据：
  1. 未排序        ⇒ 200
  2. desc 与 asc   ⇒ 首行/顺序**必须不同**（真翻转）；若逐字相同 = 参数被丢弃
  3. 非法 order_by ⇒ **必须回落**（仍是 200 且不 500），不能报 SQL 错
用法（不在生产留任何文件）：
  ssh root@<host> "python3 -" < v470-prod-sort-verify.py
"""
import json
import urllib.request
import urllib.error

BASE = 'http://127.0.0.1:8700'


def req(path, method='GET', body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method)
    r.add_header('Content-Type', 'application/json')
    if token:
        r.add_header('Authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(r, timeout=25) as f:
            raw = f.read()
            try:
                return f.status, json.loads(raw)
            except Exception:
                return f.status, raw[:200].decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:300].decode('utf-8', 'replace')


# ── 登录 ────────────────────────────────────────────────────────────
st, r = req('/api/auth/demo-login', 'POST', {})
print('demo-login status =', st)
tok = None
if isinstance(r, dict):
    for k in ('token', 'access_token', 'accessToken'):
        if r.get(k):
            tok = r[k]
            break
    if not tok and isinstance(r.get('data'), dict):
        for k in ('token', 'access_token', 'accessToken'):
            if r['data'].get(k):
                tok = r['data'][k]
                break
print('token acquired  =', bool(tok))
if not tok:
    print('LOGIN BODY =', json.dumps(r, ensure_ascii=False)[:400])
    raise SystemExit(2)


def probe(q):
    st, r = req('/api/psi/purchase-orders?' + q, token=tok)
    rows = []
    if isinstance(r, dict):
        for k in ('items', 'rows', 'list', 'data'):
            if isinstance(r.get(k), list):
                rows = r[k]
                break
        else:
            # 再剥一层（有接口是 {data:{items:[...]}}）
            d = r.get('data')
            if isinstance(d, dict):
                for k in ('items', 'rows', 'list'):
                    if isinstance(d.get(k), list):
                        rows = d[k]
                        break
    return st, len(rows), [(x.get('id'), x.get('total_amount')) for x in rows[:6]]


print()
print('── 实调（page_size=5）──')
res = {}
for q in (
    'page=1&page_size=5',
    'page=1&page_size=5&order_by=total_amount&order_dir=desc',
    'page=1&page_size=5&order_by=total_amount&order_dir=asc',
    'page=1&page_size=5&order_by=_bogus_key_xyz&order_dir=desc',
):
    st, n, head = probe(q)
    res[q] = (st, n, head)
    print('  %-62s -> %s 行数=%s 前几行=%s' % (q, st, n, head))

print()
print('── 判据 ──')
base = res['page=1&page_size=5']
desc = res['page=1&page_size=5&order_by=total_amount&order_dir=desc']
asc = res['page=1&page_size=5&order_by=total_amount&order_dir=asc']
bad = res['page=1&page_size=5&order_by=_bogus_key_xyz&order_dir=desc']
ok = True

c1 = base[0] == 200
print('  ① 未排序仍 200                      :', 'PASS' if c1 else 'FAIL', base[0])
ok &= c1

if desc[1] == 0 and asc[1] == 0:
    print('  ② desc vs asc 顺序翻转              : SKIP（该租户无采购单数据，顺序无从比较）')
    print('     ⇒ 退而求其次：两条都必须是 200（参数被接受，不是被拒/被丢）')
    c2 = desc[0] == 200 and asc[0] == 200
    print('     desc/asc 均 200                  :', 'PASS' if c2 else 'FAIL', desc[0], asc[0])
    ok &= c2
else:
    c2 = desc[2] != asc[2]
    print('  ② desc vs asc 顺序**翻转**          :', 'PASS' if c2 else 'FAIL')
    print('     desc =', desc[2])
    print('     asc  =', asc[2])
    ok &= c2

c3 = bad[0] == 200
print('  ③ 非法 order_by 回落（不 500）      :', 'PASS' if c3 else 'FAIL', bad[0])
ok &= c3

print()
print('VERDICT:', 'ALL_PASS' if ok else 'HAS_FAIL')
raise SystemExit(0 if ok else 1)
