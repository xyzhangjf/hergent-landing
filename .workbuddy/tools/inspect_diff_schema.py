#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""在线只读：列出 18 张差异表的建表语句 / 主键 / 行数，为精确增量迁移定策略。"""
import sqlite3, os
ERP = "/opt/hergent-erp"
DIFF = ["audit_logs", "cash_flow", "contacts_fts_data", "contacts_fts_idx",
        "doc_versions", "entity_change_logs", "inventory", "inventory_logs",
        "journal_entries", "party_ledger", "pick_wave_items", "pick_waves",
        "products_fts_data", "products_fts_idx", "receivables",
        "sale_order_items", "sale_orders", "today_briefing_cache"]

ca = sqlite3.connect("file:%s/tenant_10.db?mode=ro" % ERP, uri=True)
cb = sqlite3.connect("file:%s/tenant_9997.db?mode=ro" % ERP, uri=True)

def pk(c, t):
    cols = list(c.execute('PRAGMA table_info("%s")' % t))
    return [r[1] for r in cols if r[5] > 0], [r[1] for r in cols]

for t in DIFF:
    ina = ca.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone()
    inb = cb.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone()
    ca_pk, ca_cols = pk(ca, t) if ina else ([], [])
    cb_pk, cb_cols = pk(cb, t) if inb else ([], [])
    na = ca.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0] if ina else "N/A"
    nb = cb.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0] if inb else "N/A"
    print("### %s   t10=%s sbx=%s  pk10=%s pksbx=%s" % (t, na, nb, ca_pk, cb_pk))
    if inb:
        ddl = cb.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone()[0]
        print("   DDL:", (ddl or "")[:300].replace("\n", " "))

ca.close(); cb.close()
