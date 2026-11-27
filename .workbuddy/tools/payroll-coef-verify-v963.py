#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v963 验证：新 loss_accounting 的 payroll 派生字段（只读跑备份库，不碰生产）"""
import os
import sys
import sqlite3

sys.path.insert(0, "/opt/hergent-erp")
sys.path.insert(0, "/tmp/testmod")

from routers import loss_accounting as la  # noqa: E402

DB = sys.argv[1]
PERIOD = "2026-09"

# v3 工资表真数（未扣 L / 扣后 M）
SHEET = {
    "程欢欢": (4073.24, 3671.67),
    "刘善涛": (3871.71, 3721.55),
    "周运潘": (2944.60, 2944.60),
    "田顺达": (2431.57, 2431.57),
    "王琴":   (2221.13, 1137.85),
    "毛辉":   (1569.26, 1569.26),
    "刘正宝": (1382.98, 1382.98),
    "刘小顶": ( 324.66,  162.33),
}

c = sqlite3.connect("file:%s?mode=ro" % DB, uri=True)
c.row_factory = sqlite3.Row

data = la._compute(c, PERIOD)
print("period=%s basis 检测:" % data["period"])

ops = [r for g in data["groups"] if g["row_kind"] == "operator" for r in g["rows"]]
print("%-7s %9s %9s %9s %10s %10s %11s %9s" % (
    "姓名", "货损率", "目标J", "系数K", "封顶/保底", "调整后M", "工资表M", "差"))
tot = 0.0
tot_sheet = 0.0
bad = []
for r in sorted(ops, key=lambda x: -SHEET.get(x["subject_key"], (0, 0))[0]):
    n = r["subject_key"]
    p = r.get("payroll") or {}
    if n not in SHEET:
        print("  %-7s 不在工资表名单" % n)
        continue
    L, Mw = SHEET[n]
    M = round(L * p["coef"], 2) if p.get("coef") is not None else None
    if M is not None:
        tot += M
        tot_sheet += Mw
        d = M - Mw
        if abs(d) > 0.011:
            bad.append((n, d))
        print("%-7s %8.3f%% %8.3f%% %9.6f %10s %10.2f %11.2f %9.2f" % (
            n, r["rate_net"], (p["target_rate"] or 0) * 100, p["coef"],
            p["capped"] or "—", M, Mw, d))
    else:
        print("%-7s %8.3f%% %9s %9s %10s %10s %11.2f   算不出（%s）" % (
            n, r["rate_net"] or 0, "—", "—", "", "", Mw, p.get("reason")))

print("-" * 82)
print("8 人扣后提成合计：算出 %.2f ｜ 工资表 %.2f ｜ 差 %.2f" % (tot, tot_sheet, tot - tot_sheet))

# 公司行/门店行不受影响（回归）
print("\n回归：门店行 %d 条、公司行 rate_net=%s、foot 存在=%s" % (
    len([r for g in data["groups"] if g["row_kind"] == "store" for r in g["rows"]]),
    data["company"]["rate_net"], "foot" in data))

# 关键：新键不能进 _snapshot 的写库路径
sample = ops[0]
print("operator 行顶层键：", sorted(sample.keys()))

print("\n[结论] %s" % ("8 人全部命中" if not bad else "存在偏差：%s" % bad))
c.close()
