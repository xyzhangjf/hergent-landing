#!/usr/bin/env python3
"""
P0 · 算工资/提成模块数据地基迁移（2026-11-18）

为什么必须有这个脚本，而不是靠接口里的 CREATE TABLE IF NOT EXISTS：
  `db/connection.py` 的 `get_db()` 在 finally 里执行 `conn.rollback()`，
  只有 `get_db_tx()` 才 commit。所有读接口都走 get_db() ⇒ 请求期内做的
  ALTER / UPDATE 全部被回滚。9 月工资数据一直正常，是因为它是用脚本直连库
  写进去的；`comm_source` 是唯一只在读路径回填的列，所以只有它丢了。
  本脚本用独立连接显式 commit，一次把地基做实。

做四件事：
  1. payroll_records 补 comm_source（L 提成单原值）
  2. 建 payroll_comm_runs / payroll_comm_lines（一月一份：partial unique index）
  3. 9 月灌 1 条 run + 8 条 line（L / K / 扣减 / M 全存档，历史可解释）
  4. loss_baseline_channel 补 target_rate（J 落库）

用法：
  python3 payroll-p0-migrate.py <db_path>            # 预演，只读不写
  python3 payroll-p0-migrate.py <db_path> --apply    # 实际执行（自动备份）
"""
import json
import os
import sqlite3
import sys
from datetime import datetime

MONTH = "2026-09"
DATA_DATE = "2026-11-18"

# 与 payroll_module.COMM_SOURCE_SNAPSHOT 逐字一致（工资表 v3「二、业务员提成与货损」L 列）
L8 = {
    "程欢欢": 4073.24, "刘善涛": 3871.71, "周运潘": 2944.60, "田顺达": 2431.57,
    "王琴": 2221.13, "毛辉": 1569.26, "刘正宝": 1382.98, "刘小顶": 324.66,
}
# 与 loss_accounting 同款常量（公式两处必须同步，勿只改一处）
PREMIUM_TARGET, OTHER_TARGET, COEF_CAP, COEF_FLOOR = 0.08, 0.02, 1.0, 0.5


def r2(v):
    return round(float(v or 0), 2)


def cols(c, table):
    try:
        return {r[1] for r in c.execute(f"PRAGMA table_info({table})")}
    except sqlite3.Error:
        return set()


def tables(c):
    return {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def backup(src):
    dst = src + ".bak-p0-" + datetime.now().strftime("%Y%m%d-%H%M%S")
    s = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    d = sqlite3.connect(dst)
    s.backup(d)
    d.close()
    s.close()
    return dst


def plan(c):
    """只读地把要做的改动和算出来的数全部打印出来，供执行前核对。"""
    out = {"actions": [], "lines": [], "coef": []}
    pc = cols(c, "payroll_records")
    out["actions"].append(
        "payroll_records.comm_source: " + ("已存在，跳过" if "comm_source" in pc else "ALTER 新增")
    )
    tb = tables(c)
    for t in ("payroll_comm_runs", "payroll_comm_lines"):
        out["actions"].append(f"{t}: " + ("已存在" if t in tb else "CREATE"))
    bc = cols(c, "loss_baseline_channel")
    out["actions"].append(
        "loss_baseline_channel.target_rate: " + ("已存在" if "target_rate" in bc else "ALTER 新增")
    )

    # 货损率分母/分子（与货损页同源）
    raw = {}
    try:
        for k, ck, v in c.execute(
            "SELECT subject_key, col_key, value FROM loss_manual_inputs "
            "WHERE period=? AND subject_kind='operator' "
            "AND col_key IN ('op_from_good_amt','op_to_loss_amt','op_loss_sale_amt')",
            (MONTH,),
        ):
            raw.setdefault(k, {})[ck] = float(v or 0)
    except sqlite3.Error as e:
        out["actions"].append(f"loss_manual_inputs 读取失败：{e}")

    # 基期 G/H
    base = {}
    try:
        for k, tq, pq in c.execute(
            "SELECT subject_key, total_qty, premium_qty FROM loss_baseline_channel "
            "WHERE subject_kind='operator'"
        ):
            base[k] = (float(tq or 0), float(pq or 0))
    except sqlite3.Error as e:
        out["actions"].append(f"loss_baseline_channel 读取失败：{e}")

    # 并入工资值 M
    merged = {}
    for nm, sc, role in c.execute(
        "SELECT name, sale_comm, role FROM payroll_records WHERE month=?", (MONTH,)
    ):
        merged[nm] = (r2(sc), role or "")

    for nm, L in L8.items():
        g = raw.get(nm, {})
        den = g.get("op_from_good_amt", 0.0)
        net = g.get("op_to_loss_amt", 0.0) - g.get("op_loss_sale_amt", 0.0)
        tq, pq = base.get(nm, (0.0, 0.0))
        j = None
        if tq:
            j = OTHER_TARGET + (PREMIUM_TARGET - OTHER_TARGET) * min(1.0, max(0.0, pq / tq))
        f = (net / den) if den else None
        k = None
        if f is not None and j is not None:
            k = round(min(COEF_CAP, max(COEF_FLOOR, 1.0 - (f - j) * 10.0)), 6)
        M, role = merged.get(nm, (0.0, ""))
        calc = r2(L * k) if k is not None else None
        out["lines"].append({
            "name": nm, "role": role, "L": L, "F": round(f, 6) if f is not None else None,
            "J": round(j, 6) if j is not None else None, "K": k,
            "deduction": r2(L - M), "M": M, "calc": calc,
            "diff": r2((calc or 0) - M),
        })
        if j is not None:
            # 🔴 J 存**全精度**，绝不 round —— 它要参与 (F−J)×10 的乘算，
            #    先舍到 6 位会让刘善涛 K 从 0.961216 变 0.961214（同一坑第二次踩）。
            #    显示时前端自己格式化。
            out["coef"].append((nm, j))
    return out


def migrate(path, apply=False):
    print("=" * 78)
    print("库：", path)
    print("模式：", "APPLY（写入）" if apply else "DRY-RUN（只读预演，不写任何东西）")
    print("=" * 78)
    if not apply:
        c = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        p = plan(c)
        c.close()
    else:
        bk = backup(path)
        print("已备份 →", bk, os.path.getsize(bk), "字节")
        c = sqlite3.connect(path)
        p = plan(c)

    print("\n【将要执行的改动】")
    for a in p["actions"]:
        print("  ·", a)

    print("\n【9 月 8 人提成明细（L → K → M）】")
    print(f"{'姓名':<6}{'L':>10}{'F':>11}{'J':>10}{'K':>10}{'扣减':>10}{'M(工资表)':>12}{'L×K':>10}{'差':>7}")
    for x in p["lines"]:
        print(f"{x['name']:<6}{x['L']:>10.2f}"
              f"{(x['F']*100 if x['F'] is not None else 0):>10.4f}%"
              f"{(x['J']*100 if x['J'] is not None else 0):>9.4f}%"
              f"{(x['K'] if x['K'] is not None else 0):>10.6f}"
              f"{x['deduction']:>10.2f}{x['M']:>12.2f}{(x['calc'] or 0):>10.2f}{x['diff']:>+7.2f}")
    print(f"{'合计':<6}{sum(x['L'] for x in p['lines']):>10.2f}{'':>11}{'':>10}{'':>10}"
          f"{sum(x['deduction'] for x in p['lines']):>10.2f}"
          f"{sum(x['M'] for x in p['lines']):>12.2f}"
          f"{sum((x['calc'] or 0) for x in p['lines']):>10.2f}"
          f"{sum(x['diff'] for x in p['lines']):>+7.2f}")

    if not apply:
        print("\n预演结束，未写入任何数据。加 --apply 执行。")
        return 0

    # ── 开始写入（显式事务，成功才 commit）──────────────────────────────
    c.execute("BEGIN")
    try:
        # 1) comm_source
        if "comm_source" not in cols(c, "payroll_records"):
            c.execute("ALTER TABLE payroll_records ADD COLUMN comm_source REAL DEFAULT 0")
        for nm, L in L8.items():
            c.execute(
                "UPDATE payroll_records SET comm_source=? "
                "WHERE month=? AND name=? AND (comm_source IS NULL OR comm_source=0)",
                (L, MONTH, nm),
            )

        # 2) 两表（列一次建全，P1/P2 不再 ALTER）
        c.execute("""CREATE TABLE IF NOT EXISTS payroll_comm_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            month TEXT NOT NULL,
            title TEXT DEFAULT '',
            source TEXT DEFAULT 'manual',
            headcount INTEGER DEFAULT 0,
            amount_total REAL DEFAULT 0,
            deduction_total REAL DEFAULT 0,
            merged_total REAL DEFAULT 0,
            status TEXT DEFAULT 'active',
            void_reason TEXT DEFAULT '',
            voided_at TEXT DEFAULT '',
            data_date TEXT DEFAULT '',
            created_by TEXT DEFAULT '',
            created_at TEXT
        )""")
        # 一月一份（老板 2026-11-18 定 A）：active 状态下 month 唯一
        c.execute("""CREATE UNIQUE INDEX IF NOT EXISTS ux_comm_runs_month_active
                     ON payroll_comm_runs(month) WHERE status='active'""")
        c.execute("""CREATE TABLE IF NOT EXISTS payroll_comm_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            run_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            role TEXT DEFAULT '',
            kind TEXT DEFAULT 'biz',
            source_amount REAL DEFAULT 0,
            coef REAL,
            deduction REAL DEFAULT 0,
            merged_amount REAL DEFAULT 0,
            amount_rule REAL DEFAULT 0,
            amount_item REAL DEFAULT 0,
            base_amount REAL DEFAULT 0,
            gap_amount REAL DEFAULT 0,
            net_sales_amount REAL DEFAULT 0,
            gap_detail_json TEXT DEFAULT '[]',
            formula_text TEXT DEFAULT '',
            note TEXT DEFAULT ''
        )""")
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_comm_lines_run_name "
                  "ON payroll_comm_lines(run_id, name)")

        # 3) 9 月 run + lines
        exist = c.execute(
            "SELECT id FROM payroll_comm_runs WHERE month=? AND status='active'", (MONTH,)
        ).fetchone()
        if exist:
            run_id = exist[0]
            c.execute("DELETE FROM payroll_comm_lines WHERE run_id=?", (run_id,))
            c.execute(
                "UPDATE payroll_comm_runs SET headcount=?, amount_total=?, deduction_total=?, "
                "merged_total=?, data_date=? WHERE id=?",
                (len(p["lines"]), r2(sum(x["L"] for x in p["lines"])),
                 r2(sum(x["deduction"] for x in p["lines"])),
                 r2(sum(x["M"] for x in p["lines"])), DATA_DATE, run_id),
            )
            print(f"\n复用已存在的 run（id={run_id}），明细整份重写")
        else:
            cur = c.execute(
                "INSERT INTO payroll_comm_runs (month, title, source, headcount, amount_total, "
                "deduction_total, merged_total, status, data_date, created_by, created_at) "
                "VALUES (?,?,?,?,?,?,?,'active',?,?,?)",
                (MONTH, f"{MONTH[:4]} 年 {int(MONTH[5:7])} 月业务员提成单", "manual",
                 len(p["lines"]), r2(sum(x["L"] for x in p["lines"])),
                 r2(sum(x["deduction"] for x in p["lines"])),
                 r2(sum(x["M"] for x in p["lines"])), DATA_DATE, "system",
                 datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
            )
            run_id = cur.lastrowid
            print(f"\n新建 run（id={run_id}）")

        for x in p["lines"]:
            formula = ""
            if x["K"] is not None:
                formula = f"{x['L']:,.2f} × {x['K']:.6f} = {x['calc']:,.2f}"
            c.execute(
                "INSERT INTO payroll_comm_lines (run_id, name, role, kind, source_amount, coef, "
                "deduction, merged_amount, formula_text) VALUES (?,?,?,?,?,?,?,?,?)",
                (run_id, x["name"], x["role"], "biz", x["L"], x["K"],
                 x["deduction"], x["M"], formula),
            )

        # 4) J 落库（全精度，无条件覆盖：J 是 G/H 的纯函数，覆盖即幂等修正）
        if "target_rate" not in cols(c, "loss_baseline_channel"):
            c.execute("ALTER TABLE loss_baseline_channel ADD COLUMN target_rate REAL")
        for nm, j in p["coef"]:
            c.execute(
                "UPDATE loss_baseline_channel SET target_rate=? "
                "WHERE subject_kind='operator' AND subject_key=?",
                (j, nm),
            )

        c.commit()
        print("已提交（commit）")
    except Exception:
        c.rollback()
        c.close()
        raise

    # ── 复验 ──────────────────────────────────────────────────────────
    print("\n【落盘复验】")
    print("  payroll_records 列数：", len(cols(c, "payroll_records")),
          "含 comm_source：", "comm_source" in cols(c, "payroll_records"))
    print("  payroll_comm_runs：", c.execute("SELECT COUNT(*) FROM payroll_comm_runs").fetchone()[0], "条")
    print("  payroll_comm_lines：", c.execute("SELECT COUNT(*) FROM payroll_comm_lines").fetchone()[0], "条")
    tot = c.execute(
        "SELECT SUM(source_amount), SUM(deduction), SUM(merged_amount) FROM payroll_comm_lines"
    ).fetchone()
    print(f"  lines 合计：L={r2(tot[0]):,.2f} 扣减={r2(tot[1]):,.2f} M={r2(tot[2]):,.2f}")
    print("  target_rate 非空：", c.execute(
        "SELECT COUNT(*) FROM loss_baseline_channel WHERE target_rate IS NOT NULL").fetchone()[0], "人")
    n = c.execute("SELECT COUNT(*) FROM payroll_records WHERE month=? AND comm_source>0",
                  (MONTH,)).fetchone()[0]
    print(f"  {MONTH} comm_source>0：", n, "人")

    # 一致性：lines 合计必须等于对账条
    L_t, D_t, M_t = r2(tot[0]), r2(tot[1]), r2(tot[2])
    ok = abs(L_t - D_t - M_t) <= 0.01
    print("  对账恒等式 L−扣减=M：", "✅ 平" if ok else f"❌ 差 {r2(L_t - D_t - M_t)}")
    c.close()
    return 0 if ok else 1


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        sys.exit(2)
    sys.exit(migrate(args[0], apply="--apply" in sys.argv))
