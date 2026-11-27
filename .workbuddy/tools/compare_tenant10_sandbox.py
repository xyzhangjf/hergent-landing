#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""只读对比 tenant_10 与沙箱 9997 的全表行数差异，定位固化需要迁移的增量表。"""
import sqlite3, os
ERP = "/opt/hergent-erp"

def counts(p):
    c = sqlite3.connect("file:%s?mode=ro" % p, uri=True)
    out = {}
    for (t,) in c.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
        try:
            out[t] = c.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0]
        except Exception:
            out[t] = "ERR"
    c.close()
    return out

a = counts(os.path.join(ERP, "tenant_10.db"))
b = counts(os.path.join(ERP, "tenant_9997.db"))
print("== 行数有差异的表 (tenant_10 -> 沙箱9997) ==")
n = 0
for t in sorted(set(a) | set(b)):
    if a.get(t) != b.get(t):
        av, bv = a.get(t), b.get(t)
        d = (bv - av) if isinstance(av, int) and isinstance(bv, int) else "?"
        print("  %-36s %s -> %s  (Δ%s)" % (t, av, bv, d))
        n += 1
print("差异表数:", n, "/ 总表数:", len(set(a) | set(b)))
