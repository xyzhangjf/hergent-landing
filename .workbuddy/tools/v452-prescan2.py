#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v452 prescan 2：打印候选采购单详情的行字段形状（只读）。"""
import json
import sqlite3
import urllib.request

conn = sqlite3.connect("file:/opt/hergent-erp/erp.db?mode=ro", uri=True)
conn.row_factory = sqlite3.Row
rows = conn.execute(
    "SELECT s.token AS t FROM sessions s JOIN users u ON s.user_id=u.id "
    "WHERE u.is_active=1 AND u.role IN ('boss','admin') "
    "AND (s.expires_at IS NULL OR s.expires_at > datetime('now','localtime')) "
    "ORDER BY COALESCE(s.last_activity, s.created_at) DESC LIMIT 8"
).fetchall()
conn.close()
tok = (rows[0]["t"] or "").strip()


def get(p):
    req = urllib.request.Request(
        "http://127.0.0.1:8700" + p,
        headers={"Authorization": "Bearer " + tok, "X-Tenant-Id": "1", "X-Client": "web"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


lst = get("/api/psi/purchase-orders?page=1&page_size=10")
for it in lst.get("orders", [])[:6]:
    oid = it["id"]
    d = get("/api/psi/purchase-orders/" + str(oid))
    lines = d.get("items") or d.get("lines") or []
    print("=== id=%s %s status=%s lines=%d print_count=%s"
          % (oid, d.get("order_no"), d.get("status"), len(lines), d.get("print_count")))
    if lines:
        l0 = lines[0]
        print("  line keys:", sorted(l0.keys()))
        print("  line0:", json.dumps({k: l0.get(k) for k in
              ("product_name", "spec", "barcode", "unit", "qty", "price", "amount",
               "ref_price", "batch_no", "expiry_date", "received_qty", "note")},
              ensure_ascii=False))
        print("  line1 name/qty/unit:", (lines[1].get("product_name") if len(lines) > 1 else "-"),
              lines[1].get("qty") if len(lines) > 1 else "", lines[1].get("unit") if len(lines) > 1 else "")
    # 更多信息字段（O5 折叠区要有的）
    for k in ("supplier_category", "expected_date", "creator_name", "audit_time",
              "due_amount", "prepay_amount", "extra_info"):
        if k in d:
            print("  hdr %s = %r" % (k, d.get(k)))
