#!/usr/bin/env python3
"""P4 手工录入台：建 payroll_comm_entries 表。

为什么必须独立脚本：`db.get_db()` 的 finally 是 `rollback()`，只有在
`get_db_tx()` 里才会 commit。`_ensure_tables` 在**读接口**里跑出来的
CREATE TABLE 会被回滚掉 —— `comm_source` 就是这么「接口能返回、磁盘上没有」
丢过一次的。所以任何建表/回填都走独立连接 + 显式 commit。

这张表只存「老板粘进来的提成数」，不动 payroll_records 的钱。

用法：
    python3 payroll-p4-migrate.py tenant_1.db          # 只读预演
    python3 payroll-p4-migrate.py tenant_1.db --apply   # 执行
"""
import sqlite3
import sys
from datetime import datetime

DDL = """CREATE TABLE IF NOT EXISTS payroll_comm_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT '',
    kind TEXT DEFAULT '',
    store TEXT DEFAULT '',
    base_amount REAL,
    rate REAL,
    amount REAL DEFAULT 0,
    item_amount REAL DEFAULT 0,
    calc_mode TEXT DEFAULT 'amount',
    source TEXT DEFAULT 'manual',
    note TEXT DEFAULT '',
    created_by TEXT DEFAULT '', created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '',
    UNIQUE(month, name)
)"""


def main():
    db = sys.argv[1] if len(sys.argv) > 1 else "tenant_1.db"
    apply = "--apply" in sys.argv
    print(f"库：{db}    模式：{'执行' if apply else '只读预演'}\n")

    c = sqlite3.connect(db)
    c.row_factory = sqlite3.Row
    tabs = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    for t in ("payroll_records", "payroll_comm_rules"):
        if t not in tabs:
            print(f"⛔ 缺表 {t}，先跑 payroll-p3-migrate.py")
            return 1

    exists = "payroll_comm_entries" in tabs
    print(f"[1] payroll_comm_entries {'已存在' if exists else '不存在，将新建'}")
    if exists:
        n = c.execute("SELECT COUNT(*) FROM payroll_comm_entries").fetchone()[0]
        print(f"    当前 {n} 行 —— 幂等，只补表结构不改数据")

    # 哪些月有工资表（决定录入台能录哪些月）
    months = [r[0] for r in c.execute(
        "SELECT DISTINCT month FROM payroll_records ORDER BY month DESC")]
    print(f"\n[2] 有工资表的月份：{months}")

    if not apply:
        print("\n[3] 预演结束。加 --apply 才会写库。")
        return 0

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    bak = f"{db}.bak-p4-{stamp}"
    dst = sqlite3.connect(bak)
    with dst:
        c.backup(dst)
    dst.close()
    print(f"\n[3] 备份 → {bak}")

    c.execute(DDL)
    c.execute("CREATE INDEX IF NOT EXISTS ix_comm_entries_month "
              "ON payroll_comm_entries(month)")
    c.commit()
    print("[4] 建表完成，已提交")

    print("\n[5] 复验")
    cols = [r[1] for r in c.execute("PRAGMA table_info(payroll_comm_entries)")]
    print(f"    列（{len(cols)}）：{', '.join(cols)}")
    print(f"    行数：{c.execute('SELECT COUNT(*) FROM payroll_comm_entries').fetchone()[0]}")
    idx = [r[1] for r in c.execute("PRAGMA index_list(payroll_comm_entries)")]
    print(f"    索引：{idx}")
    c.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
