#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""第二轮具名列填充率探查（只读）。"""
import sys
import sqlite3

DB = sys.argv[1] if len(sys.argv) > 1 else "tenant_1.db"
COLS = [
    "type", "name", "code", "mnemonic", "boss_name", "boss_phone", "phone", "phone2",
    "store_status", "status", "is_active", "region", "channel", "level", "price_level",
    "cooperation_depth", "assigned_salesperson", "delivery_route", "address",
    "province", "city", "district", "floor", "note", "remark1", "remark2", "note2",
    "settlement_method", "credit_days", "credit_limit", "auto_writeoff",
    "enterprise_reg_no", "food_license_no", "business_no", "license_name",
    "store_area", "business_format", "store_equipment", "employee_count",
    "pos_usage", "refrigerator_count", "license_type", "license_expiry",
    "custom_label1", "custom_label2", "custom_label3", "tags",
    "parent_id", "hierarchy_type", "images", "attachments", "wechat", "email",
    "birthday", "tax_id", "industry", "contact_person", "source", "spec",
]

c = sqlite3.connect("file:%s?mode=ro" % DB, uri=True)
c.row_factory = sqlite3.Row
total = c.execute("SELECT COUNT(*) FROM contacts").fetchone()[0]
print("总行数 %d" % total)
print("按 type: %s" % dict((r[0], r[1]) for r in c.execute("SELECT type, COUNT(*) FROM contacts GROUP BY type")))
present = {r[1] for r in c.execute("PRAGMA table_info(contacts)")}
print("-" * 70)
for col in COLS:
    if col not in present:
        print("  %-22s 列不存在" % col)
        continue
    n = 0
    for r in c.execute("SELECT [%s] v FROM contacts" % col):
        v = r["v"]
        if v is None:
            continue
        if isinstance(v, str) and v.strip() == "":
            continue
        n += 1
    print("  %-22s %4d / %d (%5.1f%%)" % (col, n, total, n * 100.0 / max(total, 1)))

print("-" * 70)
print("store_status 取值: %s" % dict((str(r[0]), r[1]) for r in c.execute("SELECT store_status, COUNT(*) FROM contacts GROUP BY store_status")))
print("settlement_method 取值: %s" % dict((str(r[0]), r[1]) for r in c.execute("SELECT settlement_method, COUNT(*) FROM contacts GROUP BY settlement_method")))
print("channel 取值 TOP8: %s" % c.execute("SELECT channel, COUNT(*) n FROM contacts WHERE channel IS NOT NULL AND TRIM(channel)<>'' GROUP BY channel ORDER BY n DESC LIMIT 8").fetchall())
print("type=customer 行数: %d" % c.execute("SELECT COUNT(*) FROM contacts WHERE type='customer'").fetchone()[0])
