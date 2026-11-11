#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v452 prescan debug：看 sessions 与 purchase-orders 响应真实形状。"""
import json
import sqlite3
import urllib.request

conn = sqlite3.connect("file:/opt/hergent-erp/erp.db?mode=ro", uri=True)
conn.row_factory = sqlite3.Row
rows = conn.execute(
    "SELECT s.token AS t, u.username AS un, u.role AS r FROM sessions s "
    "JOIN users u ON s.user_id=u.id WHERE u.is_active=1 "
    "AND (s.expires_at IS NULL OR s.expires_at > datetime('now','localtime')) "
    "ORDER BY COALESCE(s.last_activity, s.created_at) DESC LIMIT 5"
).fetchall()
conn.close()
print("sessions found:", len(rows), [(x["un"], x["r"]) for x in rows])
if rows:
    tok = (rows[0]["t"] or "").strip()
    req = urllib.request.Request(
        "http://127.0.0.1:8700/api/psi/purchase-orders?page=1&page_size=3",
        headers={"Authorization": "Bearer " + tok, "X-Tenant-Id": "1", "X-Client": "web"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        body = resp.read().decode()
    print("status", resp.status)
    j = json.loads(body)
    print("keys:", list(j.keys()) if isinstance(j, dict) else str(type(j)))
    print(body[:700])
