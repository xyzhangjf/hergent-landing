#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""销售详情改造前的生产数据核验（只读）：确认哪些字段有真实数据可展示。"""
import sqlite3
import os

c = sqlite3.connect("file:/opt/hergent-erp/tenant_1.db?mode=ro", uri=True)
c.row_factory = sqlite3.Row

def q(sql, args=()):
    try:
        return [dict(r) for r in c.execute(sql, args).fetchall()]
    except Exception as e:
        return [{"ERR": str(e)}]

def cols(tbl):
    rows = q("PRAGMA table_info(%s)" % tbl)
    return [r["name"] for r in rows if "name" in r]

def fill(tbl, col, where="1=1"):
    """非空(非0)计数 / 总数"""
    try:
        total = c.execute("SELECT COUNT(*) FROM %s WHERE %s" % (tbl, where)).fetchone()[0]
        n = c.execute("SELECT COUNT(*) FROM %s WHERE %s AND %s IS NOT NULL AND %s!='' AND %s!=0" % (
            tbl, where, col, col, col)).fetchone()[0]
        return "%s/%s" % (n, total)
    except Exception as e:
        return "ERR:" + str(e)[:60]

print("=== 表存在性 ===")
for t in ["sale_orders", "sale_order_items", "contacts", "receivables", "payments",
          "payment_records", "ar_receivables", "return_orders", "warehouses",
          "products", "entity_change_logs", "attachments"]:
    n = q("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='%s'" % t)
    print("  %-22s %s" % (t, "YES" if n and n[0].get("n") else "no"))

print("\n=== sale_orders 字段与填充率 ===")
so_cols = cols("sale_orders")
print("  列:", ",".join(so_cols))
for col in ["customer_id", "warehouse_id", "operator_id", "department_id", "driver_id",
            "order_date", "delivery_date", "delivery_address", "total_amount",
            "order_type", "note", "approval_chain", "approval_node", "print_count",
            "received_amount", "audit_time", "status"]:
    if col in so_cols:
        print("  %-20s %s" % (col, fill("sale_orders", col)))
    else:
        print("  %-20s <无此列>" % col)

print("\n=== sale_order_items 字段与填充率 ===")
si_cols = cols("sale_order_items")
print("  列:", ",".join(si_cols))
for col in ["product_id", "quantity", "unit_price", "amount", "unit", "unit_label",
            "base_qty", "base_ratio", "base_unit", "base_unit_price", "barcode",
            "batch_no", "spec"]:
    if col in si_cols:
        print("  %-20s %s" % (col, fill("sale_order_items", col)))
    else:
        print("  %-20s <无此列>" % col)

print("\n=== contacts 信用字段填充率 ===")
ct_cols = cols("contacts")
for col in ["credit_limit", "credit_days", "ar_balance", "settlement_type", "payment_terms"]:
    if col in ct_cols:
        print("  %-20s %s" % (col, fill("contacts", col)))
    else:
        print("  %-20s <无此列>" % col)

print("\n=== 收款/应收表探查 ===")
for t in ["receivables", "payments", "payment_records"]:
    tc = cols(t)
    if tc:
        n = q("SELECT COUNT(*) AS n FROM %s" % t)[0].get("n")
        print("  %s: %s 行, 列=%s" % (t, n, ",".join(tc)))
        for r in q("SELECT * FROM %s LIMIT 2" % t):
            print("    样本:", {k: str(v)[:40] for k, v in r.items()})

print("\n=== 销售单状态分布 ===")
for r in q("SELECT status, COUNT(*) n FROM sale_orders GROUP BY status ORDER BY n DESC"):
    print("  ", r)

print("\n=== 首批 3 张销售单的详情形态 ===")
for r in q("SELECT id, order_no, customer_id, warehouse_id, order_date, total_amount, status, order_type, note FROM sale_orders ORDER BY id DESC LIMIT 3"):
    print("  ", {k: str(v)[:30] for k, v in r.items()})

c.close()
