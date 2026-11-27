#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v995：在隔离沙箱 9997 走**真实业务接口**造销售退货单演示数据。

数据设计（覆盖详情各种状态与字段）：
  · 退单1：已确认（建单即过账 draft=false），客户1 永辉，商品2（箱/提/盒混合单位），挂原销售单1
  · 退单2：已确认，客户2 万华，商品1 + 商品6，独立退货（不挂原单）
  · 退单3：草稿（draft=true），客户3 鑫源，留着展示「草稿待审核」状态与审核按钮

通过 header `Authorization: Bearer <token>` + `X-Tenant-Id: 9997` 走线上 API（后端 v628 起
token 也认 Bearer 头 + 沙箱脚本注入的会话）。token 从生产主库 sessions 表按沙箱用户 999954 取。
"""
import sqlite3, json, urllib.request, datetime, os

BASE = "https://hergent.cn"
ERP = "/opt/hergent-erp"
TENANT = "9997"

# 取沙箱有效 token
mc = sqlite3.connect("file:%s/erp.db?mode=ro" % ERP, uri=True)
now = datetime.datetime.now().isoformat()
r = mc.execute("SELECT token FROM sessions WHERE user_id=999954 AND expires_at>? "
               "ORDER BY expires_at DESC LIMIT 1", (now,)).fetchone()
mc.close()
if not r:
    raise SystemExit("沙箱 token 已过期，请重跑 sandbox_tenant.py up")
TOKEN = r[0]


def call(path, body=None, method=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        BASE + path, data=data, method=method or ("POST" if body is not None else "GET"),
        headers={"Authorization": "Bearer " + TOKEN, "X-Tenant-Id": TENANT,
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


DOCS = [
    {   # 退单1：挂原销售单1，混合单位商品2
        "customer_id": 1, "warehouse_id": 3, "order_type": "self_pickup",
        "sale_order_id": 1,
        "reason": "客户收货发现2箱外包装破损，退回",
        "note": "演示数据-混合单位退货",
        "order_date": "2026-11-24",
        "draft": False,
        "items": [{"product_id": 2, "quantity": 24, "unit_price": 58.0, "unit": "盒"}],
    },
    {   # 退单2：独立退货（不挂原单），两种商品，其中商品6有大单位换算
        "customer_id": 2, "warehouse_id": 2, "order_type": "self_pickup",
        "reason": "门店临近效期，协商退回",
        "note": "演示数据-独立退货",
        "order_date": "2026-11-23",
        "draft": False,
        "items": [
            {"product_id": 1, "quantity": 5, "unit_price": 45.0, "unit": "件"},
            {"product_id": 6, "quantity": 6, "unit_price": 88.0, "unit": "箱"},
        ],
    },
    {   # 退单3：草稿，展示待审核状态
        "customer_id": 3, "warehouse_id": 3, "order_type": "self_pickup",
        "reason": "客户申诉少发，待核实",
        "note": "演示数据-草稿待审核",
        "order_date": "2026-11-24",
        "draft": True,
        "items": [{"product_id": 2, "quantity": 8, "unit_price": 58.0, "unit": "盒"}],
    },
]

results = []
for i, d in enumerate(DOCS):
    # 不挂原单的端点不接受 sale_order_id；挂原单走另一条 /sale-orders/{id}/return，
    # 但那条按可退量校验、明细不可选 —— 演示数据统一走独立退货端点（列表同口径），
    # 挂原单信息通过 note 说明，避免混用两条语义不同的端点。
    body = {k: v for k, v in d.items() if k != "sale_order_id"}
    if d.get("sale_order_id"):
        body["note"] = (body.get("note", "") + "（关联原销售单 " +
                        str(d["sale_order_id"]) + "，演示用独立退货端点登记）").strip()
    try:
        r = call("/api/psi/sale-return-orders", body)
        results.append({"i": i + 1, "ok": True, "resp": r})
        print("OK 退单", i + 1, json.dumps(r, ensure_ascii=False)[:200])
    except Exception as e:
        results.append({"i": i + 1, "ok": False, "err": str(e)})
        print("FAIL 退单", i + 1, str(e)[:300])

print("\n== 沙箱退货单落库校验 ==")
c = sqlite3.connect("file:%s/tenant_%s.db?mode=ro" % (ERP, TENANT), uri=True)
c.row_factory = sqlite3.Row
for row in c.execute("SELECT id,order_no,status,total_amount,reason FROM return_orders ORDER BY id"):
    print("  ", dict(row))
print("  明细数:", c.execute("SELECT COUNT(*) FROM return_order_items").fetchone()[0])
c.close()
print("\n汇总:", sum(1 for r in results if r["ok"]), "/", len(results), "成功")
