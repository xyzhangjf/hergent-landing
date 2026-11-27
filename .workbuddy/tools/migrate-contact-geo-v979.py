#!/usr/bin/env python3
"""v979 迁移：建 `contact_geo` 表（客户地图点位缓存）。

为什么单独一个迁移脚本，而不是靠接口里 `_ensure_table()` 兜：
  · 演示租户 `tenant_10` 是 `readonly=1`，接口里建表会被 403 拦掉；
  · DDL 放在读接口里本身是禁忌（`get_db()` 的 finally 是 rollback，会被静默回滚）。

用法（在生产机上执行，先备份）：
    python3 migrate-contact-geo-v979.py /opt/hergent-erp/tenant_1.db /opt/hergent-erp/tenant_10.db
"""
import os
import sqlite3
import sys

DDL = """
CREATE TABLE IF NOT EXISTS contact_geo (
  contact_id INTEGER PRIMARY KEY,
  lng REAL, lat REAL,
  addr_hash TEXT,
  reliability INTEGER,
  status TEXT,
  msg TEXT,
  updated_at TEXT
)
"""


def main(paths):
    for p in paths:
        if not os.path.exists(p):
            print(f"跳过（不存在）：{p}")
            continue
        bak = p + ".bak-v979"
        if not os.path.exists(bak):
            src = sqlite3.connect(p)
            dst = sqlite3.connect(bak)
            with dst:
                src.backup(dst)          # 🔴 不许 cp：WAL 没回写会丢尾部
            dst.close()
            src.close()
            print(f"已备份：{bak}")
        c = sqlite3.connect(p)
        c.execute(DDL)
        c.commit()
        n = c.execute("SELECT COUNT(*) FROM contact_geo").fetchone()[0]
        cols = [r[1] for r in c.execute("PRAGMA table_info(contact_geo)")]
        c.close()
        print(f"{p} → contact_geo 就绪，{len(cols)} 列，现有 {n} 行")


if __name__ == "__main__":
    args = sys.argv[1:] or ["/opt/hergent-erp/tenant_1.db", "/opt/hergent-erp/tenant_10.db"]
    main(args)
