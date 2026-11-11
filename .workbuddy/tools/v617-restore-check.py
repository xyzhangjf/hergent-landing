#!/usr/bin/env python3
"""v617 数据复原核对：当前生产库 vs 部署前备份，逐行比 arrival_lead_days。

判据：差异必须为空。探针写了 2 轮（新希望 0→3→0），值应完全回到原状；
有差异就说明要么没复原干净，要么误伤了别的品牌。
"""
import sqlite3
import sys

CUR = "/opt/hergent-erp/tenant_1.db"
BAK = sys.argv[1] if len(sys.argv) > 1 else "/opt/hergent-erp/tenant_1.pre-v617-20261019-1148.db"


def load(path):
    c = sqlite3.connect(path)
    try:
        return {int(r[0]): (int(r[1] or 0), (r[2] or ""), (r[3] or ""))
                for r in c.execute("SELECT id, arrival_lead_days, name, brand FROM products")}
    finally:
        c.close()


cur, bak = load(CUR), load(BAK)
only_cur = set(cur) - set(bak)
only_bak = set(bak) - set(cur)
diff = [(i, bak[i][1], bak[i][2], bak[i][0], cur[i][0])
        for i in cur.keys() & bak.keys() if cur[i][0] != bak[i][0]]

print("备份商品数:", len(bak), " 当前商品数:", len(cur))
print("仅当前有:", sorted(only_cur)[:10] or "无")
print("仅备份有:", sorted(only_bak)[:10] or "无")
print("到货周期有差异的行数:", len(diff))
for d in diff[:20]:
    print("   id=%s %s/%s  备份=%s 当前=%s" % (d[0], d[1], d[2], d[3], d[4]))

# 变更日志：本轮 batch 记录条数（应等于探针/curl 实际改过的次数，是「有痕迹但不脏」的证据）
c = sqlite3.connect(CUR)
n = c.execute("SELECT COUNT(*) FROM product_change_logs WHERE action='batch' "
              "AND field_name='arrival_lead_days'").fetchone()[0]
print("arrival_lead_days 的 batch 日志条数:", n)
c.close()

sys.exit(1 if (diff or only_cur or only_bak) else 0)
