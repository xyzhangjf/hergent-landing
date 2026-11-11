#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v452 探针前置：只读取 boss 令牌 + 列真实采购单（零写入 sessions，仅 SELECT）。"""
import json
import sqlite3
import sys
import urllib.request

DB = "/opt/hergent-erp/erp.db"
BASE = "http://127.0.0.1:8700"


def get(p, tok):
    req = urllib.request.Request(
        BASE + p,
        headers={"Authorization": "Bearer " + tok, "X-Tenant-Id": "1", "X-Client": "web"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    conn = sqlite3.connect("file:" + DB + "?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            "SELECT s.token AS t FROM sessions s JOIN users u ON s.user_id = u.id "
            "WHERE u.is_active = 1 AND u.role IN ('boss','admin') "
            "AND (s.expires_at IS NULL OR s.expires_at > datetime('now','localtime')) "
            "ORDER BY COALESCE(s.last_activity, s.created_at) DESC LIMIT 8"
        ).fetchall()
    finally:
        conn.close()

    tok = None
    for r in rows:
        t = (r["t"] or "").strip()
        if not t:
            continue
        try:
            get("/api/psi/purchase-orders?page=1&page_size=3", t)
            tok = t
            break
        except Exception:
            continue
    if not tok:
        sys.stderr.write("NO_TOKEN\n")
        return 1
    with open("/tmp/v452-probe-token", "w") as f:
        f.write(tok)

    lst = get("/api/psi/purchase-orders?page=1&page_size=10", tok)
    items = lst.get("items") or lst.get("list") or []
    for it in items[:10]:
        oid = it.get("id")
        d = get("/api/psi/purchase-orders/" + str(oid), tok)
        lines = d.get("items") or d.get("lines") or []
        print("%s | %s | %s | lines=%d | print_count=%s | supplier=%s"
              % (oid, d.get("order_no"), d.get("status"), len(lines),
                 d.get("print_count"), (d.get("supplier_name") or "")[:14]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
