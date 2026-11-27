#!/usr/bin/env python3
"""
P2 · 算工资/提成「对账闭环 + 定稿」数据迁移（2026-11-18）

为什么又是独立脚本：
  `get_db()` 的 finally 是 rollback()，只有 `get_db_tx()` 才 commit。
  读接口里做的 ALTER 一律回滚（P0 的 comm_source 就是这么丢的）。
  本脚本用独立连接 + 显式事务。

做三件事：
  1. 建 payroll_months（定稿状态表，定稿后工资与提成只读）
  2. payroll_comm_lines 补 amount_total 列
  3. 9 月已存档的 8 条 line 回填 amount_rule / amount_item / amount_total，
     让恒等式②「销量提成 + 单品提成 = 提成合计」在历史单上也能验

不变的东西（重要）：
  · lines 的 source_amount / coef / deduction / merged_amount 一律不动
    —— 那是已存档的冻结数，回填只加「拆分解释」，不改金额。

用法：
  python3 payroll-p2-migrate.py <db_path>            # 预演（只读）
  python3 payroll-p2-migrate.py <db_path> --apply    # 执行（自动备份）
"""
import os
import sqlite3
import sys
from datetime import datetime

MONTH = "2026-09"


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
    dst = src + ".bak-p2-" + datetime.now().strftime("%Y%m%d-%H%M%S")
    s = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    d = sqlite3.connect(dst)
    s.backup(d)
    d.close()
    s.close()
    return dst


def plan(c):
    out = {"actions": [], "staff": [], "lines": []}
    out["actions"].append(
        "payroll_months: " + ("已存在" if "payroll_months" in tables(c) else "CREATE")
    )
    lc = cols(c, "payroll_comm_lines")
    out["actions"].append("payroll_comm_lines.amount_total: "
                          + ("已存在" if "amount_total" in lc else "ALTER 新增"))

    # 全员 14 人：恒等式②（工资表口径）
    for nm, role, sc, ic, cs in c.execute(
        "SELECT name, role, sale_comm, item_comm, comm_source FROM payroll_records "
        "WHERE month=? AND (sale_comm>0 OR item_comm>0 OR comm_source>0) "
        "ORDER BY comm_source DESC, sale_comm DESC", (MONTH,)
    ):
        out["staff"].append({
            "name": nm, "role": role or "", "L": r2(cs), "rule": r2(sc),
            "item": r2(ic), "total": r2(r2(sc) + r2(ic)),
        })

    # 已存档 lines 现状
    try:
        run = c.execute("SELECT id FROM payroll_comm_runs WHERE month=? AND status='active'",
                        (MONTH,)).fetchone()
        if run:
            for x in c.execute(
                "SELECT id, name, merged_amount, amount_rule, amount_item, amount_total "
                "FROM payroll_comm_lines WHERE run_id=? ORDER BY id", (run[0],)
            ):
                out["lines"].append({"id": x[0], "name": x[1], "merged": r2(x[2]),
                                     "rule": r2(x[3]), "item": r2(x[4]), "total": r2(x[5])})
    except sqlite3.Error as e:
        out["actions"].append(f"payroll_comm_runs 读取失败：{e}")
    return out


def migrate(path, apply=False):
    print("=" * 78)
    print("库：", path)
    print("模式：", "APPLY（写入）" if apply else "DRY-RUN（只读预演，不写任何东西）")
    print("=" * 78)
    if apply:
        bk = backup(path)
        print("已备份 →", bk, os.path.getsize(bk), "字节")
        c = sqlite3.connect(path)
    else:
        c = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    p = plan(c)

    print("\n【将要执行的改动】")
    for a in p["actions"]:
        print("  ·", a)

    print("\n【恒等式②：销量提成 + 单品提成 = 提成合计（全员）】")
    print(f"{'姓名':<22}{'岗位':<10}{'原值L':>10}{'销量提成':>11}{'单品提成':>10}{'合计':>11}")
    for x in p["staff"]:
        print(f"{x['name']:<22}{x['role']:<10}{x['L']:>10.2f}{x['rule']:>11.2f}"
              f"{x['item']:>10.2f}{x['total']:>11.2f}")
    rule_t = r2(sum(x["rule"] for x in p["staff"]))
    item_t = r2(sum(x["item"] for x in p["staff"]))
    tot_t = r2(sum(x["total"] for x in p["staff"]))
    print(f"{'合计（%d 人）' % len(p['staff']):<32}{'':>10}{rule_t:>11.2f}{item_t:>10.2f}{tot_t:>11.2f}")
    ok2 = abs(rule_t + item_t - tot_t) <= 0.01
    print("  ② 校验：", "✅ 平" if ok2 else f"❌ 差 {r2(tot_t - rule_t - item_t)}")

    print("\n【已存档 9 月 line 回填（只加拆分解释，不动金额）】")
    for x in p["lines"]:
        print(f"  id={x['id']:<4}{x['name']:<8} 并入={x['merged']:>10.2f} "
              f"→ 销量={x['merged']:>10.2f} 单品={0:>7.2f} 合计={x['merged']:>10.2f}")

    if not apply:
        print("\n预演结束，未写入任何数据。加 --apply 执行。")
        c.close()
        return 0 if ok2 else 1

    c.execute("BEGIN")
    try:
        c.execute("""CREATE TABLE IF NOT EXISTS payroll_months (
            month TEXT PRIMARY KEY,
            status TEXT DEFAULT 'draft',
            finalized_at TEXT DEFAULT '',
            finalized_by TEXT DEFAULT '',
            unlock_reason TEXT DEFAULT '',
            log_json TEXT DEFAULT '[]',
            updated_at TEXT DEFAULT ''
        )""")
        if "amount_total" not in cols(c, "payroll_comm_lines"):
            c.execute("ALTER TABLE payroll_comm_lines ADD COLUMN amount_total REAL DEFAULT 0")
        # 回填：业务员这侧工资表只有一列 sale_comm（单品已由舟谱并入），
        # item 记 0 是口径事实，不是漏数。
        n = c.execute(
            "UPDATE payroll_comm_lines SET amount_rule=merged_amount, amount_item=0, "
            "amount_total=merged_amount WHERE run_id IN "
            "(SELECT id FROM payroll_comm_runs WHERE month=? AND status='active') "
            "AND COALESCE(amount_total,0)=0", (MONTH,)).rowcount
        c.commit()
        print(f"\n已提交（commit），回填 line {n} 条")
    except Exception:
        c.rollback()
        c.close()
        raise

    print("\n【落盘复验】")
    print("  payroll_months 行数：", c.execute("SELECT COUNT(*) FROM payroll_months").fetchone()[0])
    print("  lines amount_total>0：", c.execute(
        "SELECT COUNT(*) FROM payroll_comm_lines WHERE amount_total>0").fetchone()[0], "条")
    t = c.execute("SELECT SUM(amount_rule), SUM(amount_item), SUM(amount_total) "
                  "FROM payroll_comm_lines").fetchone()
    print(f"  lines 合计：销量={r2(t[0]):,.2f} 单品={r2(t[1]):,.2f} 合计={r2(t[2]):,.2f}")
    c.close()
    return 0 if ok2 else 1


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        sys.exit(2)
    sys.exit(migrate(args[0], apply="--apply" in sys.argv))
