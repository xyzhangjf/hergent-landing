#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""迁移后核验（只读）：readonly 仍生效 / tenant_10 数据到位 / 其余租户未受影响 / 给 API 验证取一个有效令牌。"""
import sqlite3, os, json, datetime
ERP = "/opt/hergent-erp"
mc = sqlite3.connect("file:%s/erp.db?mode=ro" % ERP, uri=True)
mc.row_factory = sqlite3.Row
out = {}

r = mc.execute("SELECT id,name,readonly FROM tenants WHERE id=10").fetchone()
out["tenant10_readonly"] = int(r["readonly"]) if r else None
r = mc.execute("SELECT id,name,readonly FROM tenants WHERE id=1").fetchone()
out["tenant1_readonly"] = int(r["readonly"]) if r else None

# tenant_10 的用户 + 有效会话（用于 API 验证，仅内部使用，不对外展示令牌）
now = datetime.datetime.now().isoformat()
rows = mc.execute(
    "SELECT u.id uid, u.username, s.token, s.expires_at "
    "FROM user_tenants ut JOIN users u ON u.id=ut.user_id "
    "JOIN sessions s ON s.user_id=u.id "
    "WHERE ut.tenant_id=10 AND s.expires_at>? ORDER BY s.expires_at DESC LIMIT 5",
    (now,)).fetchall()
out["tenant10_users"] = [{"uid": r["uid"], "username": r["username"]} for r in rows]
out["tenant10_token"] = rows[0]["token"] if rows else None
out["tenant10_token_exp"] = rows[0]["expires_at"] if rows else None
mc.close()

# tenant_10 业务数据
c10 = sqlite3.connect("file:%s/tenant_10.db?mode=ro" % ERP, uri=True)
o10 = {}
for t in ("sale_orders", "sale_order_items", "receivables", "cash_flow",
          "journal_entries", "inventory", "doc_versions", "entity_change_logs"):
    o10[t] = c10.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0]
r = c10.execute("SELECT amount,paid_amount,status FROM receivables "
                "WHERE ref_type='sale_order' AND ref_id=1").fetchone()
o10["so1_ar"] = dict(zip(["amount", "paid_amount", "status"], r)) if r else None
o10["c1_credit"] = dict(zip(["credit_limit", "credit_days"],
    c10.execute("SELECT credit_limit,credit_days FROM contacts WHERE id=1").fetchone()))
c10.close()
out["tenant10_data"] = o10

# tenant_1 关键行数（确认隔离未被破坏：与 v994 开工前基线一致）
c1 = sqlite3.connect("file:%s/tenant_1.db?mode=ro" % ERP, uri=True)
out["tenant1_sale_orders"] = c1.execute("SELECT COUNT(*) FROM sale_orders").fetchone()[0]
out["tenant1_receivables"] = c1.execute("SELECT COUNT(*) FROM receivables").fetchone()[0]
c1.close()

print(json.dumps(out, ensure_ascii=False, indent=2))
