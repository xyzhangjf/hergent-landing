# -*- coding: utf-8 -*-
"""v844 探针：期次 44（11-07~11-08）舟谱导入模板到底出了哪些对象/品牌/量。

只读：seq_map=None（预览模式）→ 不占号、不落 forecast_template_exports。

列序（读 routers/forecast.py 行构造段得来）：
  自提 ZT 22 列： row[0] 单号 / row[2] 对象名 / row[6] 仓库 / row[13] 条码 / row[14] 单位 / row[15] 数量
  调拨 DB 13 列： row[0] 单号 / row[1] 调出仓 / row[2] 调入仓 / row[4] 单位 / row[8] 条码 / row[10] 数量
"""
import sys
import sqlite3
import collections

sys.path.insert(0, "/opt/hergent-erp")
import db.connection as dbc

dbc.set_tenant_context(1)
import routers.forecast as F

START, END = "2026-11-07", "2026-11-08"
zt, dbr, warns = F._build_zhoupu_data(START, END)

con = sqlite3.connect("/opt/hergent-erp/tenant_1.db")
con.row_factory = sqlite3.Row

# 条码 → (商品名, 品牌)
bc2 = {}
for r in con.execute("SELECT barcode, name, brand FROM products"):
    b = str(r["barcode"] or "").strip()
    if b:
        bc2[b] = (r["name"], r["brand"] or "（无品牌）")


def norm_bc(v):
    s = str(v).strip()
    return s


print("=" * 66)
print("窗口 %s ~ %s" % (START, END))
print("自提(ZT) 行数=%d   调拨(DB) 行数=%d" % (len(zt), len(dbr)))

# ── 自提 ──
zt_docs = collections.OrderedDict()
for r in zt:
    zt_docs.setdefault(r[0], {"obj": r[2], "qty": 0, "n": 0})
    zt_docs[r[0]]["qty"] += r[15] or 0
    zt_docs[r[0]]["n"] += 1
print("\n自提单：%d 张" % len(zt_docs))
for no, d in zt_docs.items():
    print("   %s  %-8s %2d 行  量=%s" % (no, d["obj"], d["n"], d["qty"]))

# ── 调拨 ──
db_docs = collections.OrderedDict()
for r in dbr:
    db_docs.setdefault(r[0], {"dst": r[2], "src": r[1], "qty": 0, "n": 0})
    db_docs[r[0]]["qty"] += r[10] or 0
    db_docs[r[0]]["n"] += 1
print("\n调拨单：%d 张" % len(db_docs))
for no, d in db_docs.items():
    print("   %s  调出=%s  调入=%-10s %2d 行  量=%s" % (no, d["src"], d["dst"], d["n"], d["qty"]))

# ── 品牌分布 ──
for label, rows, bcidx in (("自提 ZT", zt, 13), ("调拨 DB", dbr, 8)):
    brands = collections.Counter()
    unknown = []
    for r in rows:
        bc = norm_bc(r[bcidx])
        hit = bc2.get(bc)
        if hit:
            brands[hit[1]] += 1
        else:
            brands["（条码查不到商品）"] += 1
            unknown.append(bc)
    print("\n%s 品牌分布（按明细行数）: %s" % (label, dict(brands.most_common())))

print("\nwarnings(%d 条):" % len(warns))
for w in warns:
    print("   -", w)

# ── 反向核对：窗口内有量、但没进模板的对象 ──
covered = {d["obj"] for d in zt_docs.values()}
print("\n=== 窗口内有量、但没进自提/调拨模板的对象 ===")
rows = con.execute(
    "SELECT source, store_name, SUM(total_qty) q, COUNT(*) n FROM forecast_submissions "
    "WHERE order_date>=? AND order_date<=? AND status!='recalled' "
    "GROUP BY source, store_name HAVING q>0 ORDER BY q DESC", (START, END)).fetchall()
missing = 0
for r in rows:
    ok = r["store_name"] in covered
    if not ok:
        missing += r["q"] or 0
    print("   %-5s %-8s 量=%-6s %s" % (r["source"], r["store_name"], r["q"],
                                        "✅ 已进模板" if ok else "❌ 未进模板"))
print("未进模板合计 = %s" % missing)

print("\n=== 本人仓(调拨)对象在本窗口的 web 单 ===")
for r in con.execute(
        "SELECT report_alias FROM report_mapping WHERE COALESCE(is_active,1)=1 "
        "AND counterparty_type='self_warehouse' ORDER BY report_alias"):
    a = r["report_alias"]
    w = con.execute("SELECT COALESCE(SUM(total_qty),0) q, COUNT(*) n FROM forecast_submissions "
                    "WHERE source='web' AND store_name=? AND order_date>=? AND order_date<=? "
                    "AND status!='recalled'", (a, START, END)).fetchone()
    m = con.execute("SELECT COALESCE(SUM(total_qty),0) q, COUNT(*) n FROM forecast_submissions "
                    "WHERE source='mini' AND store_name=? AND order_date>=? AND order_date<=? "
                    "AND status!='recalled'", (a, START, END)).fetchone()
    print("   %-6s web: %s 单/%s 件    mini: %s 单/%s 件" % (a, w["n"], w["q"], m["n"], m["q"]))

print("\n=== 期次44 已有导出批次台账 ===")
for r in con.execute("SELECT batch_no,prefix,doc_count,item_count,scope_label,filename,created_at "
                     "FROM forecast_template_exports WHERE period_id=44 ORDER BY id"):
    print("   ", dict(r))
