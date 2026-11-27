#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""只读详查 tenant_10 vs 沙箱 9997：schema 差异 / 报单日期副作用 / contacts+products 字段改动 / 日志时间线。"""
import sqlite3, os
ERP = "/opt/hergent-erp"
A = os.path.join(ERP, "tenant_10.db")
B = os.path.join(ERP, "tenant_9997.db")

def ro(p):
    c = sqlite3.connect("file:%s?mode=ro" % p, uri=True)
    c.row_factory = sqlite3.Row
    return c

ca, cb = ro(A), ro(B)

def tables(c):
    return set(r[0] for r in c.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"))

ta, tb = tables(ca), tables(cb)
print("== 只在沙箱存在的表（schema 差异）==")
for t in sorted(tb - ta):
    print("  +", t)
print("== 只在 tenant_10 存在的表 ==")
for t in sorted(ta - tb):
    print("  -", t)

print("\n== forecast_submissions order_date 副作用 ==")
for label, c in (("tenant_10", ca), ("sandbox", cb)):
    r = c.execute("SELECT COUNT(*) n, COUNT(DISTINCT order_date) d, "
                  "MIN(order_date) mn, MAX(order_date) mx FROM forecast_submissions").fetchone()
    print("  %-10s count=%s distinct_date=%s min=%s max=%s" %
          (label, r["n"], r["d"], r["mn"], r["mx"]))

print("\n== contacts 字段差异（信用额度/账期）==")
ca_cols = [r[1] for r in ca.execute("PRAGMA table_info(contacts)")]
watch_c = [x for x in ("id", "name", "credit_limit", "credit_days", "ar_balance", "settlement") if x in ca_cols]
print("  可比字段:", watch_c)
if "credit_limit" in ca_cols:
    ra = {r["id"]: r for r in ca.execute("SELECT %s FROM contacts" % ",".join(watch_c))}
    rb = {r["id"]: r for r in cb.execute("SELECT %s FROM contacts" % ",".join(watch_c))}
    for k in sorted(set(ra) | set(rb)):
        da = dict(ra[k]) if k in ra else {}
        db = dict(rb[k]) if k in rb else {}
        diff = {f: (da.get(f), db.get(f)) for f in watch_c if da.get(f) != db.get(f)}
        if diff:
            print("   id=%s %s" % (k, diff))

print("\n== products 字段差异（换算比/单位）==")
pa_cols = [r[1] for r in ca.execute("PRAGMA table_info(products)")]
watch_p = [x for x in ("id", "name", "small_unit", "medium_unit", "large_unit",
                       "medium_ratio", "large_ratio", "base_unit", "barcode") if x in pa_cols]
print("  可比字段:", watch_p)
ra = {r["id"]: r for r in ca.execute("SELECT %s FROM products" % ",".join(watch_p))}
rb = {r["id"]: r for r in cb.execute("SELECT %s FROM products" % ",".join(watch_p))}
for k in sorted(set(ra) | set(rb)):
    da = dict(ra[k]) if k in ra else {}
    db = dict(rb[k]) if k in rb else {}
    diff = {f: (da.get(f), db.get(f)) for f in watch_p if da.get(f) != db.get(f)}
    if diff:
        print("   id=%s %s" % (k, diff))

print("\n== 沙箱里新建的销售单 ==")
for r in cb.execute("SELECT id, order_no, status, customer_id, total_amount, created_at "
                    "FROM sale_orders ORDER BY id"):
    print("  ", dict(r))

print("\n== 沙箱 meta ==")
mp = "/tmp/sandbox_9997.meta.json"
if os.path.exists(mp):
    import json
    with open(mp) as f:
        m = json.load(f)
    print("  src=%s created_at=%s user=%s user_id=%s" %
          (m.get("src"), m.get("created_at"), m.get("user"), m.get("user_id")))
else:
    print("  (无 meta 文件)")

ca.close(); cb.close()
