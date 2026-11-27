#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v996（P2）：在隔离沙箱 9997 走**真实业务接口**造调拨单演示数据。

为什么要造：生产 `tenant_1` 只有 **1 张 draft 调拨单**（明细 1 行、无换算、无金额），
  详情页的状态机按钮（提交/通过/驳回/过账）与混合单位列在真机上**无从验证**。
  按老板拍板「缺数据就用演示账户造完整测试数据，不砍功能」。

数据设计（覆盖调拨的 4 档状态 + 有/无换算两种明细行）：
  · 单A 草稿  ：总仓→刘小顶仓，商品2（24 盒，有换算）+ 商品6（2 箱，有换算）—— 展示"库存还没动"
  · 单B 待审批：总仓→刘小顶仓，商品2（6 盒）—— 提交后停在待审（审批链 transfer 只有 1 关）
  · 单C 已审待执行：总仓→刘小顶仓，商品2（2 盒）—— 提交 + 通过 ⇒ approved
  · 单D 已过账：总仓→刘小顶仓，商品2（2 盒）—— 直接过账，**真扣库存**

🔴 库存前提（脚本先查后造，不硬来）：
    仓3 商品2 = 22，商品6 = **-6**（负数）。
    只有单D 会真扣库存（draft/approved 都不过账），故只需商品2 ≥ 2；
    商品6 只出现在**草稿**单里，不触发扣减 —— 若将来改成过账，这里必须先补库存。
🔴 走线上 API 而不是直连写库：`transfer_order_complete` 的批次扣减 / 事务语义
    只有真调用才会被执行；直插表造出来的"已过账"单与库存流水不一致，是假数据。
"""
import sqlite3
import json
import urllib.request
import datetime

BASE = "https://hergent.cn"
ERP = "/opt/hergent-erp"
TENANT = "9997"

mc = sqlite3.connect("file:%s/erp.db?mode=ro" % ERP, uri=True)
now = datetime.datetime.now().isoformat()
row = mc.execute("SELECT token FROM sessions WHERE user_id=999954 AND expires_at>? "
                 "ORDER BY expires_at DESC LIMIT 1", (now,)).fetchone()
ro = mc.execute("SELECT readonly FROM tenants WHERE id=9997").fetchone()
mc.close()
if not row:
    raise SystemExit("沙箱 token 已过期，请先 `sandbox_tenant.py up`")
TOKEN = row[0]
if ro and ro[0]:
    raise SystemExit("沙箱 9997 是只读租户，无法造数（readonly=1）")


def call(path, body=None, method=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        BASE + path, data=data, method=method or ("POST" if body is not None else "GET"),
        headers={"Authorization": "Bearer " + TOKEN, "X-Tenant-Id": TENANT,
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=40) as resp:
        return json.loads(resp.read().decode("utf-8"))


def q(sql, args=()):
    c = sqlite3.connect("file:%s/tenant_9997.db?mode=ro" % ERP, uri=True)
    c.row_factory = sqlite3.Row
    try:
        return [dict(r) for r in c.execute(sql, args).fetchall()]
    finally:
        c.close()


# ── 前置核验：库存、商品换算、审批链 ─────────────────────────────
stock = {(r["product_id"], r["warehouse_id"]): r["q"]
         for r in q("SELECT product_id, warehouse_id, SUM(quantity) q FROM inventory "
                    " WHERE warehouse_id IN (3,2) GROUP BY product_id, warehouse_id")}
p2 = stock.get((2, 3), 0)
print("仓3库存：商品2=%s 商品6=%s" % (p2, stock.get((6, 3), 0)))
if p2 < 6:
    raise SystemExit("仓3 商品2 库存 %s 不足（过账单需 2 + 安全余量），先补库存再造" % p2)

prods = {r["id"]: r for r in q("SELECT id,name,unit,medium_unit,medium_ratio,large_unit,large_ratio,order_unit "
                               " FROM products WHERE id IN (1,2,6)")}
for pid in (2, 6):
    p = prods.get(pid)
    print("商品%s %s：unit=%s 中=%s/%s 大=%s/%s order=%s" % (
        pid, p["name"], p["unit"], p["medium_unit"], p["medium_ratio"],
        p["large_unit"], p["large_ratio"], p["order_unit"]))
flow = q("SELECT nodes FROM approval_flows WHERE doc_type='transfer'")
print("transfer 审批链：", flow[0]["nodes"] if flow else "（未配置）")

FW, TW = 3, 2  # 王老板仓（有库存）→ 刘小顶仓
# 🔴 沙箱的仓库 id 只有 1-4（管理员仓/刘小顶仓/王老板仓/赵仓管仓），**没有生产里的 7**。
#    第一版照生产写 3→7，结果 `to_wh_name` 是 None（LEFT JOIN 不到仓名）—— 演示单看着像数据坏了。
#    这里按 `warehouses` 实测选仓，并在建单前断言两仓都真实存在。
_whs = {r["id"]: r["name"] for r in q("SELECT id, name FROM warehouses")}
if FW not in _whs or TW not in _whs:
    raise SystemExit("仓库不存在：调出%s / 调入%s（实际有 %s）" % (FW, TW, _whs))
print("调拨路径：%s → %s" % (_whs[FW], _whs[TW]))


def item(pid, qty, unit):
    return {"product_id": pid, "product_name": prods[pid]["name"], "quantity": qty, "unit": unit}


def create(note, items):
    r = call("/api/psi/transfer-orders", {
        "from_warehouse_id": FW, "to_warehouse_id": TW, "note": note, "items": items})
    if not r.get("success", True) and not r.get("id"):
        raise SystemExit("建单失败：%s" % r)
    print("  建单 #%s %s" % (r.get("id"), r.get("order_no")))
    return r["id"], r.get("order_no")


made = []

# ── 单A 草稿：两种商品，都有换算 ──────────────────────────────
print("\n[1/4] 草稿单（混合单位，两行）")
a_id, a_no = create("演示数据-草稿：混合单位调拨",
                    [item(2, 24, "盒"), item(6, 2, "箱")])
made.append(("草稿", a_id, a_no))

# ── 单B 待审批 ────────────────────────────────────────────────
print("\n[2/4] 待审批单")
b_id, b_no = create("演示数据-待审批：等老板审", [item(2, 6, "盒")])
r = call("/api/approvals/transfer/%s/submit" % b_id, {})
print("  submit →", r)
made.append(("待审批", b_id, b_no))

# ── 单C 已审待执行 ────────────────────────────────────────────
print("\n[3/4] 已审待执行单")
c_id, c_no = create("演示数据-已审待执行：可过账", [item(2, 2, "盒")])
print("  submit →", call("/api/approvals/transfer/%s/submit" % c_id, {}))
print("  approve →", call("/api/approvals/transfer/%s/approve" % c_id, {}))
made.append(("已审待执行", c_id, c_no))

# ── 单D 已过账（真扣库存）─────────────────────────────────────
print("\n[4/4] 已过账单（会真扣仓3 库存 2）")
d_id, d_no = create("演示数据-已过账：已移库", [item(2, 2, "盒")])
print("  complete →", call("/api/psi/transfer-orders/%s/complete" % d_id, {}))
made.append(("已过账", d_id, d_no))

# ── 逐张回读校验（走详情端点，验证的就是本次上线的接口）─────────
print("\n=== 详情回读 ===")
bad = 0
for label, tid, no in made:
    try:
        d = call("/api/psi/transfer-orders/%s" % tid)
    except Exception as e:
        print("  ❌ %s #%s 读取失败：%s" % (label, tid, e))
        bad += 1
        continue
    o = d.get("order") or {}
    items = d.get("items") or []
    tot = d.get("totals") or {}
    nb = d.get("neighbors") or {}
    print("  %s #%s %s status=%s 仓=%s→%s 明细=%d 数量合计=%s 小单位合计=%s 金额合计=%s 位置=%s/%s" % (
        label, tid, o.get("order_no"), o.get("status"),
        o.get("from_wh_name"), o.get("to_wh_name"), len(items),
        tot.get("quantity"), tot.get("base_qty"), tot.get("amount"),
        nb.get("position"), nb.get("total")))
    for it in items:
        print("      %s x%s %s | 换算=%s | 条码=%s | 单价=%s" % (
            it.get("product_name"), it.get("quantity"), it.get("unit_label"),
            it.get("conv_text") or "—", it.get("barcode") or "—", it.get("unit_price")))
    if label == "已过账" and o.get("status") != "completed":
        print("      ❌ 过账后状态不是 completed")
        bad += 1
    if label == "待审批" and o.get("status") != "pending_approval":
        print("      ❌ 待审批状态不对")
        bad += 1
    if label == "已审待执行" and o.get("status") != "approved":
        print("      ❌ 已审状态不对")
        bad += 1

print("\n仓3 商品2 过账后台账 = %s（原 %s，单D 扣 2 应为 %s）" % (
    [r["q"] for r in q("SELECT SUM(quantity) q FROM inventory WHERE product_id=2 AND warehouse_id=3")],
    p2, p2 - 2))
print("仓2 商品2 入库 = %s（应为 +2）" % (
    [r["q"] for r in q("SELECT SUM(quantity) q FROM inventory WHERE product_id=2 AND warehouse_id=2")],))
print("\n结论：%s" % ("✅ 四张单全部按预期落位" if bad == 0 else "❌ 有 %d 处不符" % bad))
print("单号：", " | ".join("%s=%s" % (l, n) for l, _, n in made))
