#!/usr/bin/env python3
"""v618 复原核对：当前 tenant_1.db vs 部署前备份，逐行比 arrival_lead_days。

判据（三条同时成立才算干净）：
  ① 商品总数一致（无增删）
  ② 每个商品的 arrival_lead_days 与备份**完全相同**（差异 0 行）
  ③ 本期预报清单条数不变（探针只改档案，不该动清单）
"""
import glob
import sqlite3

CUR = "/opt/hergent-erp/tenant_1.db"
BAK = sorted(glob.glob("/opt/hergent-erp/tenant_1.pre-v618-*.db"))[-1]
print("备份:", BAK)

c = sqlite3.connect(CUR)
b = sqlite3.connect(BAK)

cur = dict(c.execute("SELECT id, COALESCE(arrival_lead_days,0) FROM products").fetchall())
bak = dict(b.execute("SELECT id, COALESCE(arrival_lead_days,0) FROM products").fetchall())

print("商品数 当前 %d / 备份 %d" % (len(cur), len(bak)))
add = sorted(set(cur) - set(bak))
rm = sorted(set(bak) - set(cur))
diff = [(k, bak[k], cur[k]) for k in sorted(set(cur) & set(bak)) if cur[k] != bak[k]]
print("新增 id:", add or "无")
print("删除 id:", rm or "无")
print("到货周期差异行数:", len(diff))
if diff:
    for k, o, n in diff[:20]:
        print("   id=%s %s -> %s" % (k, o, n))

q = "SELECT COUNT(*) FROM forecast_import_products WHERE period_id=34"
print("本期(34)清单条数 当前 %d / 备份 %d" % (c.execute(q).fetchone()[0], b.execute(q).fetchone()[0]))

ok = (len(cur) == len(bak)) and not add and not rm and not diff \
    and c.execute(q).fetchone()[0] == b.execute(q).fetchone()[0]
print("\n结论:", "CLEAN 完全复原" if ok else "DIRTY 有残留")
print("（batch 修改日志条数，仅作痕迹记录，不算脏数据）:",
      c.execute("SELECT COUNT(*) FROM product_change_logs WHERE action='batch'").fetchone()[0])
