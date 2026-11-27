#!/usr/bin/env python3
# 只读探针：验证「舟谱模板单内商品顺序」对齐「预报订单汇总表 sort_no 排名」。
# 不写库、不部署；仅打印 before(导入时序) / after(按 sort_no 排名) 的差异。
import sqlite3, sys

DB = sys.argv[1] if len(sys.argv) > 1 else "/opt/hergent-erp/tenant_1.db"
URI = f"file:{DB}?mode=ro"
conn = sqlite3.connect(URI)
conn.row_factory = sqlite3.Row

def fmt_bc(v):
    return "".join(ch for ch in str(v or "").strip() if ch.isdigit())

def period_scope_sql(alias=""):
    p = (alias + ".") if alias else ""
    return "(%speriod_id=? OR (%speriod_id=0 AND %sorder_date BETWEEN ? AND ?))" % (p, p, p)

# 1) 列出最近期次 + 导入登记数 + 报单提交数
print("=== 最近期次（id, name, start~end, arrival, 导入登记数, 报单提交数）===")
periods = conn.execute(
    "SELECT id, name, order_start, order_end, arrival_date FROM forecast_periods ORDER BY id DESC LIMIT 10"
).fetchall()
for p in periods:
    pid, s, e = p["id"], p["order_start"], p["order_end"]
    sc = period_scope_sql("r")
    imp = conn.execute(
        f"SELECT COUNT(*) n FROM forecast_import_products r WHERE {sc} AND r.product_id>0",
        (pid, s, e)).fetchone()["n"]
    sub = conn.execute(
        f"SELECT COUNT(*) n FROM forecast_submissions WHERE role='导入' AND order_date>=? AND order_date<=?",
        (s, e)).fetchone()["n"]
    print(f"  #{pid} {p['name']} {s}~{e} arr={p['arrival_date']} imp={imp} sub={sub}")

# 2) 选最后一期既有 imp 又有 sub 的
chosen = None
for p in periods:
    pid, s, e = p["id"], p["order_start"], p["order_end"]
    sc = period_scope_sql("r")
    imp = conn.execute(f"SELECT COUNT(*) n FROM forecast_import_products r WHERE {sc} AND r.product_id>0",
                       (pid, s, e)).fetchone()["n"]
    sub = conn.execute("SELECT COUNT(*) n FROM forecast_submissions WHERE role='导入' AND order_date>=? AND order_date<=?",
                       (s, e)).fetchone()["n"]
    if imp > 0 and sub > 0:
        chosen = (pid, s, e, imp, sub)
        break

if not chosen:
    print("没有同时含导入登记与报单提交的期次，无法对比。")
    sys.exit(0)

pid, start, end, imp, sub = chosen
print(f"\n=== 选用期次 #{pid} {start}~{end}（导入登记 {imp} 商品 / 报单提交 {sub} 单）===")

# 3) 排序锚：与 _zhoupu_import_rank 逐字同构
sc = period_scope_sql("r")
rows = conn.execute(
    "SELECT COALESCE(NULLIF(p.barcode,''), r.barcode) AS barcode,"
    " COALESCE(r.sort_no,0) AS sort_no, r.id"
    " FROM forecast_import_products r LEFT JOIN products p ON p.id=r.product_id"
    f" WHERE {sc} AND r.product_id>0"
    " ORDER BY CASE WHEN COALESCE(r.sort_no,0)>0 THEN 0 ELSE 1 END,"
    " COALESCE(r.sort_no,0), r.id",
    (pid, start, end)).fetchall()
rank = {}
for i, r in enumerate(rows, 1):
    bc = fmt_bc(r["barcode"])
    if bc and bc not in rank:
        rank[bc] = i
print(f"排序锚：{len(rank)} 个条形码有排名；其中 sort_no>0 的有 "
      f"{sum(1 for r in rows if r['sort_no']>0)} 个")

# 4) 报单明细（与 _fetch_submissions 同构）
subs = conn.execute(
    "SELECT id, store_id, store_name, order_date FROM forecast_submissions "
    "WHERE role='导入' AND order_date>=? AND order_date<=? ORDER BY order_date, id",
    (start, end)).fetchall()
merged = {}
for s in subs:
    items = conn.execute(
        "SELECT product_id, barcode, unit FROM forecast_submission_items WHERE submission_id=? ORDER BY id",
        (s["id"],)).fetchall()
    alias = s["store_name"]
    for it in items:
        bc = fmt_bc(it["barcode"])
        g = merged.setdefault((alias, ""), {"items": {}})
        g["items"].setdefault((bc, it["unit"]), True)

# 5) before / after 对比（取商品数 >= 2 的分组）
print("\n=== 单内商品顺序对比（只列商品数>=2 且顺序有变化的分组）===")
changed = 0
any_group = 0
for (alias, ent), g in merged.items():
    items = list(g["items"].keys())
    if len(items) < 2:
        continue
    any_group += 1
    before = [bc for (bc, u) in items]
    after = sorted(items, key=lambda k: 10**9 if k[0] not in rank else rank[k[0]])
    after_bc = [bc for (bc, u) in after]
    if before != after_bc:
        changed += 1
        print(f"\n[分组] {alias}")
        print(f"  改前(导入时序): {before}")
        print(f"  改后(汇总表序): {after_bc}")
print(f"\n汇总：共 {any_group} 个 >=2 商品分组，其中 {changed} 个顺序发生变化。")
conn.close()
