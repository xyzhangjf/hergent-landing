"""A+C 重导：9 月工资按年度基期(v3)发钱，当月结构(v6)差额进 *_alt 对照列。

用法：
  python3 payroll-reimport-v964.py /path/to/tenant.db --v3 /tmp/v3-rows.json --v6 /tmp/v6-rows.json
  python3 payroll-reimport-v964.py /path/to/tenant.db --v3 ... --v6 ... --apply   # 真正写库

纪律：
  - 默认 dry-run，不写库。
  - 生产执行前必须用 sqlite3 backup() 备份（禁止 cp WAL 库）。
  - 只改 2026-09；其它月份一行不动。
  - v6 里的「临促工资 1,380 归进销量提成」是分类问题，不属于口径差，
    对照列沿用 v3 的分类，避免把两件事混在一起。
"""
import argparse
import json
import sqlite3
from datetime import datetime

MONTH = "2026-09"
SOURCE = "福宝商贸-2026年9月工资表-v3.xlsx（按年度基期；含当月结构对照）"
CALIBER_DATE = "2026-11-18"
# 这两人的差是 8% 档占比从年度基期切到当月结构造成的，逐人来自口径表第 19 条。
BASIS_DELTAS = {"刘善涛": 539.53, "王琴": 27.28}
MAIN_COLS = ("base", "seniority", "perf", "sale_bonus", "proc_bonus", "tel",
             "sale_comm", "item_comm", "other", "deduct", "co_si", "co_mi",
             "si_self", "mi_self", "gross", "cash", "income_total")
ALT_COLS = ("sale_comm_alt", "cash_alt", "income_total_alt", "gross_alt")


def r2(v):
    return round(float(v or 0), 2)


def build_alt(v3, v6):
    """v3 主口径 + 两名业务员的当月结构差额 → 对照数。"""
    alt = {}
    for name, row in v3.items():
        a = dict(row)
        delta = BASIS_DELTAS.get(name, 0.0)
        if delta:
            a["sale_comm"] = r2(a["sale_comm"] - delta)
            for k in ("cash", "income_total", "gross"):
                a[k] = r2(a[k] - delta)
        alt[name] = a
    return alt


def ensure_columns(c):
    cols = {r[1] for r in c.execute("PRAGMA table_info(payroll_records)")}
    for col in ALT_COLS:
        if col not in cols:
            c.execute(f"ALTER TABLE payroll_records ADD COLUMN {col} REAL DEFAULT 0")


def run(db_path, v3_rows, v6_rows, apply):
    v3 = {r["name"]: r for r in v3_rows}
    v6 = {r["name"]: r for r in v6_rows}
    alt = build_alt(v3, v6)
    c = sqlite3.connect(db_path)
    c.row_factory = sqlite3.Row
    if apply:
        ensure_columns(c)

    before = {r["name"]: dict(r) for r in c.execute(
        "SELECT * FROM payroll_records WHERE month=?", (MONTH,))}
    print("月份", MONTH, "v3", len(v3), "系统", len(before))
    assert set(v3) == set(before), "v3 与系统名单不一致，先停下查清"

    sets = ",".join([f"{k}=?" for k in MAIN_COLS] + ["caliber_version=?"] +
                    [f"{k}=?" for k in ALT_COLS])
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    n = 0
    for name, row in v3.items():
        vals = [r2(row.get(k)) for k in MAIN_COLS] + [CALIBER_DATE]
        a = alt[name]
        vals += [r2(a["sale_comm"]), r2(a["cash"]), r2(a["income_total"]), r2(a["gross"])]
        vals += [MONTH, name]
        if apply:
            c.execute(f"UPDATE payroll_records SET {sets} WHERE month=? AND name=?", vals)
        n += 1

    rule = (
        "8% 档占比由「年度基期」改为「当月实际结构」后重算：业务员提成合计 "
        "17,021.81 → 16,455.00（−566.81）。其中刘善涛 −539.53、王琴 −27.28；"
        "其余 6 人系数已达 100% 或已触保底，金额不变。"
        "老板 2026-11-18 定 A+C：发钱按年度基期，页面并列显示当月结构对照（仅解释差额，不发放）。"
    )
    pending = "已定 2026-11-18：按年度基期发钱；当月结构只作对照，不再挂待确认"
    if apply:
        cur = c.execute(
            "UPDATE payroll_calibers SET rule=?, pending=? WHERE month=? AND item='本次更新'",
            (rule, pending, MONTH),
        )
        if not cur.rowcount:
            c.execute(
                "INSERT INTO payroll_calibers (month, item, rule, pending) VALUES (?,?,?,?)",
                (MONTH, "本次更新", rule, pending),
            )
        c.execute(
            "INSERT INTO payroll_import_log (month, source, headcount, imported_at, operator) "
            "VALUES (?,?,?,?,?)", (MONTH, SOURCE, n, now, "boss"),
        )
        c.commit()

    # 验证：主口径必须与 v3 逐人一致；对照合计必须少 566.81；分类不串。
    after = {r["name"]: dict(r) for r in c.execute(
        "SELECT * FROM payroll_records WHERE month=?", (MONTH,))}
    if apply:
        bad = [nm for nm in v3 if any(abs(r2(after[nm][k]) - r2(v3[nm][k])) > 0.005 for k in MAIN_COLS)]
        print("主口径逐人不一致:", bad or "无")
    alt_present = bool(after) and "cash_alt" in next(iter(after.values()))
    sums = {k: r2(sum(r2(r[k]) for r in after.values())) for k in
            ("sale_comm", "base", "cash", "income_total", "gross")}
    if alt_present:
        sums.update({k: r2(sum(r2(r[k]) for r in after.values())) for k in ALT_COLS})
        print("主口径合计", {k: sums[k] for k in ("sale_comm", "base", "cash", "income_total", "gross")})
        print("对照口径合计", {k: sums[k] for k in ALT_COLS})
        print("口径差（现金）", r2(sums["cash"] - sums["cash_alt"]))
    else:
        sums.update({k: r2(sum(r2(alt[n][k[:-4]]) for n in v3)) for k in ALT_COLS})
        print("主口径合计", {k: sums[k] for k in ("sale_comm", "base", "cash", "income_total", "gross")})
        print("对照口径合计(试算)", {k: sums[k] for k in ALT_COLS})
        print("口径差（现金，试算）", r2(sums["cash"] - sums["cash_alt"]))
    for nm in BASIS_DELTAS:
        a0 = after[nm] if alt_present else alt[nm]
        c0 = a0.get("cash_alt", a0["cash"])
        print(" ", nm, "主", v3[nm]["cash"], "对照", c0,
              "差", r2(r2(v3[nm]["cash"]) - r2(c0)))
    print("临促工资分类 主base/sale_comm",
          v3["临促工资（待填）"]["base"], v3["临促工资（待填）"]["sale_comm"])
    c.close()
    print("APPLIED" if apply else "DRY-RUN（未写库）")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("db")
    ap.add_argument("--v3", required=True)
    ap.add_argument("--v6", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    run(a.db, json.load(open(a.v3)), json.load(open(a.v6)), a.apply)
