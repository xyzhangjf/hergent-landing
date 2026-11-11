#!/usr/bin/env python3
"""v618 后端端点验证：POST /api/products/batch-arrival（按 id 批量设到货周期）。

只动「光明」这 2 个商品（v617 已复原为 0），验证完设回 0。
"""
import json
import sqlite3
import urllib.request

BASE = "http://127.0.0.1:8700"
DB = "/opt/hergent-erp/tenant_1.db"


def post(path, body, token=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode())
        except Exception:
            return e.code, {}


st, d = post("/api/auth/login", {"username": "mptestsp", "password": "Mpsup@1"})
T = d.get("token")
print("login", st, "token?", bool(T))

c = sqlite3.connect(DB)
c.row_factory = sqlite3.Row
rows = [dict(r) for r in c.execute(
    "SELECT id,name,arrival_lead_days FROM products WHERE TRIM(brand)='光明' ORDER BY id")]
print("光明:", [(r["id"], r["name"], r["arrival_lead_days"]) for r in rows])
ids = [r["id"] for r in rows]

print("\n--- 设 3 ---")
st, r = post("/api/products/batch-arrival", {"product_ids": ids, "days": 3}, T)
print(st, r)
print("DB:", [tuple(x) for x in c.execute(
    "SELECT id,arrival_lead_days FROM products WHERE id IN (%s)" % ",".join("?" * len(ids)), ids)])

print("\n--- 幂等：再设 3 ---")
st, r = post("/api/products/batch-arrival", {"product_ids": ids, "days": 3}, T)
print(st, r)

print("\n--- 非法 999 ---")
st, r = post("/api/products/batch-arrival", {"product_ids": ids, "days": 999}, T)
print(st, r)

print("\n--- 空 ids ---")
st, r = post("/api/products/batch-arrival", {"product_ids": [], "days": 3}, T)
print(st, r)

print("\n--- days 留空 ---")
st, r = post("/api/products/batch-arrival", {"product_ids": ids, "days": ""}, T)
print(st, r)

print("\n--- 不存在的 id ---")
st, r = post("/api/products/batch-arrival", {"product_ids": [999999], "days": 3}, T)
print(st, r, "← found=0 changed=0 才算对（不编造改动）")

print("\n--- 复原 0 ---")
st, r = post("/api/products/batch-arrival", {"product_ids": ids, "days": 0}, T)
print(st, r)
print("DB 复原:", [tuple(x) for x in c.execute(
    "SELECT id,arrival_lead_days FROM products WHERE id IN (%s)" % ",".join("?" * len(ids)), ids)])

print("\n--- change log（应都是 action=batch）---")
for x in c.execute(
        "SELECT product_id,action,field_name,old_value,new_value,user_name FROM product_change_logs "
        "WHERE product_id IN (%s) ORDER BY id DESC LIMIT 6" % ",".join("?" * len(ids)), ids):
    print(tuple(x))
