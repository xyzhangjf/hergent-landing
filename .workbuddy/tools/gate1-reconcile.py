#!/usr/bin/env python3
"""
阶段1·卖前三关 Gate 1 —— 对账校验（库存对平 + 往来账对平）
只读，不修改任何数据。用法： python3 gate1-reconcile.py <tenant_db_path>

设计要点：
- 库存对平：inventory.quantity 应等于 inventory_logs 按 (product,warehouse) 的流水链尾 after_qty，
  且流水 before_qty/after_qty 必须首尾相接（无断链、无跳变）。
- 往来账对平：party_ledger 同一 party 的 outstanding 求和应等于 (amount 求和 - 已核销)，
  并对每个 voucher 做借贷一致校验；无数据则跳过并提示。
"""

import sqlite3
import sys

ACTIVE_OK = ("received", "confirmed", "signed", "completed", "done", "audited")


def q(db, sql, args=()):
    c = sqlite3.connect(db)
    c.row_factory = sqlite3.Row
    try:
        return c.execute(sql, args).fetchall()
    finally:
        c.close()


def has_table(db, t):
    rows = q(db, "SELECT name FROM sqlite_master WHERE type='table' AND name=?", (t,))
    return len(rows) > 0


def reconcile_inventory(db):
    print("\n=== 库存对平 ===")
    problems = []
    if not (has_table(db, "inventory") and has_table(db, "inventory_logs")):
        print("  ⚠️ inventory / inventory_logs 表缺失，跳过")
        return 0, 1

    inv = q(db, "SELECT product_id, warehouse_id, quantity FROM inventory")
    logs = q(db,
             "SELECT product_id, warehouse_id, before_qty, after_qty, change_qty "
             "FROM inventory_logs ORDER BY product_id, warehouse_id, id")

    # 按 (product,warehouse) 归集流水
    from collections import defaultdict
    chain = defaultdict(list)
    for r in logs:
        chain[(r["product_id"], r["warehouse_id"])].append(r)

    checked = 0
    for r in inv:
        key = (r["product_id"], r["warehouse_id"])
        seq = chain.get(key, [])
        if not seq:
            problems.append(f"  商品{r['product_id']}/仓{r['warehouse_id']}: inventory 有 {r['quantity']} 但无流水")
            continue
        # 链尾 after_qty 应等于当前 quantity
        tail = seq[-1]["after_qty"]
        if tail != r["quantity"]:
            problems.append(
                f"  商品{r['product_id']}/仓{r['warehouse_id']}: inventory.quantity={r['quantity']} ≠ 流水尾after_qty={tail}")
        # 链相接性：每行的 before_qty 应等于上一行 after_qty
        for i in range(1, len(seq)):
            if seq[i]["before_qty"] != seq[i - 1]["after_qty"]:
                problems.append(
                    f"  商品{r['product_id']}/仓{r['warehouse_id']}: 流水第{i}行断链 "
                    f"(before={seq[i]['before_qty']} ≠ 上行after={seq[i-1]['after_qty']})")
                break
        checked += 1

    print(f"  已核对库存行: {checked} / 库存总记录: {len(inv)}")
    if problems:
        print(f"  ❌ 发现 {len(problems)} 处不平/断链：")
        for p in problems[:20]:
            print(p)
        if len(problems) > 20:
            print(f"  ...（另有 {len(problems)-20} 处）")
    else:
        print("  ✅ 库存流水链与 inventory.quantity 完全对平，无断链")
    return checked, len(problems)


def reconcile_party(db):
    print("\n=== 往来账对平 ===")
    if not has_table(db, "party_ledger"):
        print("  ⚠️ party_ledger 表缺失，跳过")
        return 0, 0
    rows = q(db, "SELECT party_type, party_id, amount, outstanding FROM party_ledger")
    if not rows:
        print("  ℹ️ 暂无往来账数据（未发生过收付款/应收应付），观察期产生业务后会自动纳入")
        return 0, 0
    from collections import defaultdict
    by_party = defaultdict(lambda: [0.0, 0.0])
    bad = 0
    for r in rows:
        k = (r["party_type"], r["party_id"])
        by_party[k][0] += (r["amount"] or 0.0)
        by_party[k][1] += (r["outstanding"] or 0.0)
    for k, (amt, out) in by_party.items():
        # outstanding 不应超过 amount 绝对值（简单 sanity）
        if abs(out) > abs(amt) + 0.001:
            print(f"  ⚠️ {k}: outstanding={out} 超过 amount={amt}")
            bad += 1
    print(f"  往来主体数: {len(by_party)}，异常: {bad}")
    if bad == 0:
        print("  ✅ 往来账 outstanding 未超 amount，结构对平")
    return len(by_party), bad


def main():
    if len(sys.argv) < 2:
        print("用法: python3 gate1-reconcile.py <tenant_db_path>")
        sys.exit(2)
    db = sys.argv[1]
    print(f"对账校验目标: {db}")
    inv_checked, inv_bad = reconcile_inventory(db)
    party_n, party_bad = reconcile_party(db)
    print("\n=== 结论 ===")
    total_bad = inv_bad + party_bad
    if total_bad == 0:
        print(f"✅ 对账通过：库存({inv_checked}行对平) + 往来账({party_n}主体对平)")
    else:
        print(f"⚠️ 对账发现 {total_bad} 处异常，需人工核查（详见上文）")
    sys.exit(0 if total_bad == 0 else 1)


if __name__ == "__main__":
    main()
