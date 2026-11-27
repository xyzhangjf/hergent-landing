#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""停机前演练：在 /tmp 用备份快照 + 沙箱副本跑一遍迁移脚本的全部 SQL，验证无误。
不碰任何生产库。做法：复制脚本，把 ERP 目录改到 /tmp/dryrun-erp。"""
import os, shutil, sqlite3, subprocess, sys, glob

ERP = "/opt/hergent-erp"
BK = sorted(glob.glob(os.path.join(ERP, "backups", "pre-demo-seed-*")))[-1]
DRY = "/tmp/dryrun-erp"
shutil.rmtree(DRY, ignore_errors=True)
os.makedirs(DRY, exist_ok=True)

# 用备份快照当「干净 tenant_10」，沙箱直接从生产复制（只读源，离线拷贝在演练无所谓）
shutil.copy2(os.path.join(BK, "tenant_10.db"), os.path.join(DRY, "tenant_10.db"))
shutil.copy2(os.path.join(ERP, "tenant_9997.db"), os.path.join(DRY, "tenant_9997.db"))

# 生成演练脚本：把 ERP 常量指向 /tmp/dryrun-erp
src = open("/tmp/seed_demo_into_tenant10.py", encoding="utf-8").read()
src = src.replace('ERP = "/opt/hergent-erp"', 'ERP = "/tmp/dryrun-erp"')
open("/tmp/dryrun_seed_impl.py", "w", encoding="utf-8").write(src)

print("=== 演练：迁移脚本 ===")
r = subprocess.run([sys.executable, "/tmp/dryrun_seed_impl.py"])
if r.returncode != 0:
    print("演练失败，不碰生产"); sys.exit(2)

# 演练后校验读数
c = sqlite3.connect(os.path.join(DRY, "tenant_10.db"))
print("\n=== 演练后校验 ===")
print("sale_orders       =", c.execute("SELECT COUNT(*) FROM sale_orders").fetchone()[0])
print("sale_order_items  =", c.execute("SELECT COUNT(*) FROM sale_order_items").fetchone()[0])
print("receivables       =", c.execute("SELECT COUNT(*) FROM receivables").fetchone()[0])
print("cash_flow         =", c.execute("SELECT COUNT(*) FROM cash_flow").fetchone()[0])
print("journal_entries   =", c.execute("SELECT COUNT(*) FROM journal_entries").fetchone()[0])
print("inventory         =", c.execute("SELECT COUNT(*) FROM inventory").fetchone()[0])
print("doc_versions      =", c.execute("SELECT COUNT(*) FROM doc_versions").fetchone()[0])
print("contacts id=1     =", dict(zip(["climit","cdays"],
      c.execute("SELECT credit_limit,credit_days FROM contacts WHERE id=1").fetchone())))
print("products id=2     =", dict(zip(["mu","mr"],
      c.execute("SELECT medium_unit,medium_ratio FROM products WHERE id=2").fetchone())))
r = c.execute("SELECT amount,paid_amount FROM receivables WHERE ref_type='sale_order' AND ref_id=1").fetchone()
print("SO1 应收/已收      =", r)
c.close()
