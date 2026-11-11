#!/usr/bin/env python3
"""
阶段1·卖前三关 Gate 2 —— 真实交易覆盖核验
只读，不修改任何数据。用法： python3 gate2-coverage.py <tenant_db_path>

判定逻辑：
- 每个流程统计总单数与「已真实跑通」单数（status 非 draft/null、且非纯取消）。
- 覆盖达标 = 该流程存在 ≥1 笔「非草稿」真实记录。
- 卖前三关要求：采购 / 销售 / 退货 / 盘点 四类必须全覆盖。
"""

import sqlite3
import sys

# 四类流程 → (中文名, [主表], 视为「已跑通」的 status 集合)
FLOWS = [
    ("采购", ["purchase_orders"], {"received", "confirmed", "partial", "audited", "done", "completed"}),
    ("销售", ["sale_orders"], {"signed", "delivered", "completed", "done", "audited", "partial"}),
    ("退货", ["return_orders", "purchase_returns"], {"approved", "received", "completed", "done", "audited"}),
    ("盘点", ["stock_takes", "wh_stock_takes"], {"completed", "done", "audited", "counted"}),
]


def q(db, sql, args=()):
    c = sqlite3.connect(db)
    try:
        return c.execute(sql, args).fetchall()
    finally:
        c.close()


def has_table(db, t):
    rows = q(db, "SELECT name FROM sqlite_master WHERE type='table' AND name=?", (t,))
    return len(rows) > 0


def flow_stats(db, main_tables):
    total = 0
    real = 0
    dist = {}
    for t in main_tables:
        if not has_table(db, t):
            continue
        cols = [r[1] for r in q(db, "PRAGMA table_info(" + t + ")")]
        total += q(db, "SELECT count(*) FROM " + t)[0][0]
        if "status" in cols:
            for s, n in q(db, "SELECT status, count(*) FROM " + t + " GROUP BY status"):
                dist[str(s if s is not None else "NULL")] = dist.get(str(s if s is not None else "NULL"), 0) + n
    return total, dist


def main():
    if len(sys.argv) < 2:
        print("用法: python3 gate2-coverage.py <tenant_db_path>")
        sys.exit(2)
    db = sys.argv[1]
    print(f"覆盖核验目标: {db}\n")

    passed = []
    failed = []
    for cn, tables, ok_set in FLOWS:
        total, dist = flow_stats(db, tables)
        real = sum(n for s, n in dist.items() if s in ok_set)
        draft = dist.get("draft", 0) + dist.get("NULL", 0)
        status = "✅ 已跑通" if real >= 1 else "❌ 未跑通(0 真实单)"
        print(f"【{cn}】总单={total}  真实跑通={real}  草稿/空={draft}")
        if dist:
            print("   状态分布: " + ", ".join(f"{s}={n}" for s, n in sorted(dist.items(), key=lambda x: -x[1])))
        (passed if real >= 1 else failed).append(cn)

    print("\n=== 卖前三关·Gate 2 结论 ===")
    print(f"  已覆盖: {('、'.join(passed)) if passed else '无'}")
    if failed:
        print(f"  ❌ 未覆盖: {('、'.join(failed))} —— 上线卖给客户前必须补齐真实业务")
        sys.exit(1)
    else:
        print("  ✅ 采购/销售/退货/盘点 四类均已真实跑通，覆盖达标")
        sys.exit(0)


if __name__ == "__main__":
    main()
