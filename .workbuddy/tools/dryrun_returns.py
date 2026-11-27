#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""演练：用备份快照 + 沙箱副本在 /tmp 跑退货迁移脚本，验证 SQL 无误，不碰生产。"""
import os, shutil, sqlite3, subprocess, sys, glob
ERP = "/opt/hergent-erp"
BK = sorted(glob.glob(os.path.join(ERP, "backups", "pre-demo-seed-*")))[-1]
DRY = "/tmp/dryrun-returns-erp"
shutil.rmtree(DRY, ignore_errors=True)
os.makedirs(DRY, exist_ok=True)
shutil.copy2(os.path.join(BK, "tenant_10.db"), os.path.join(DRY, "tenant_10.db"))
# 🔴 沙箱数据在 WAL 里未被 checkpoint ⇒ 不能用 shutil.copy2（只拷主库文件 = 过期快照）。
#    必须用 SQLite backup() 做含 WAL 的一致性快照，否则演练读到 0 行、误判脚本失效。
_s = sqlite3.connect("file:%s?mode=ro" % os.path.join(ERP, "tenant_9997.db"), uri=True)
_d = sqlite3.connect(os.path.join(DRY, "tenant_9997.db"))
_s.backup(_d)
_d.close(); _s.close()
src = open("/tmp/seed_returns_into_tenant10.py", encoding="utf-8").read()
src = src.replace('ERP = "/opt/hergent-erp"', 'ERP = "/tmp/dryrun-returns-erp"')
open("/tmp/dryrun_returns_impl.py", "w", encoding="utf-8").write(src)
r = subprocess.run([sys.executable, "/tmp/dryrun_returns_impl.py"])
if r.returncode != 0:
    print("演练失败，不碰生产"); sys.exit(2)
c = sqlite3.connect(os.path.join(DRY, "tenant_10.db"))
print("\n=== 演练后校验 ===")
for t in ("return_orders", "return_order_items", "inventory", "inventory_logs"):
    print(" ", t, "=", c.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0])
r = c.execute("SELECT order_no,status,total_amount FROM return_orders ORDER BY id").fetchall()
for row in r:
    print("   ", row)
c.close()
