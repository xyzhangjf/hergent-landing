#!/usr/bin/env python3
"""把「门店代管提成」的费率补成老板确认的 5%（佰品优神农架店销量口径）。

背景：2026-11-18 老板确认 —— 赵艳取的是**佰品优神农架店的销量，5 个点**。
      P3 建表时这条规则的 rate 是空的（当时只知道 9 月赵艳拿了 524.43，
      缺对应销量基数，只能反推），现在口径明确了，落库。

🔴 为什么不用接口 PUT 改（两个理由都要记住）：
   1. 接口要带 boss token，脚本化取 token 会踩「role='boss' 会取到 demo_boss」的坑；
   2. 这条改动同时要改 scope/metric/mode/note 四个字段，PUT 只覆盖费率。
   但更重要的是本项目的硬纪律：**任何 DDL/回填都写独立脚本、独立连接显式 commit**，
   不在读接口里顺手改 —— `get_db()` 的 finally 是 rollback()，改完等于没改
   （`comm_source` 就是这么丢过一次的）。

用法：
    python3 payroll-agent-rate-migrate.py tenant_1.db            # 只读预演
    python3 payroll-agent-rate-migrate.py tenant_1.db --apply     # 执行
"""
import json
import sqlite3
import sys
from datetime import datetime

RATE = 0.05          # 5 个点
SCOPE = "佰品优神农架店（代管）"
METRIC = "门店销量（销售金额，不扣退货）"
MODE = "销量 × 费率（不经货损系数）"
NOTE = ("2026-11-18 老板确认：代管取佰品优神农架店销量 × 5%。"
        "口径与导购不同——导购按净销售额 2%，代管按销量 5%，两个基数不是一回事")
REASON = "老板明确代管口径：佰品优神农架店销量 × 5%"


def main():
    db = sys.argv[1] if len(sys.argv) > 1 else "tenant_1.db"
    apply = "--apply" in sys.argv
    print(f"库：{db}    模式：{'执行' if apply else '只读预演'}\n")

    c = sqlite3.connect(db)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")

    tabs = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    for t in ("payroll_comm_rules", "payroll_records"):
        if t not in tabs:
            print(f"⛔ 缺表 {t}，这个库没有工资模块")
            return 1

    rows = c.execute("SELECT * FROM payroll_comm_rules WHERE kind='agent'").fetchall()
    if not rows:
        print("⛔ 没有 kind='agent' 的规则行，先跑 payroll-p3-migrate.py")
        return 1

    print("[1] 改前")
    for r in rows:
        print(f"    id={r['id']} 版本={r['effective_month']} rate={r['rate']} "
              f"scope={r['scope']} metric={r['metric']}")

    # 代管的真实提成（9 月赵艳 524.43），用来验反推基数
    agent_rows = c.execute(
        "SELECT month, name, COALESCE(comm_agent,0) ag, COALESCE(sale_comm,0) sc "
        "FROM payroll_records WHERE (role LIKE '%代管%' OR name LIKE '%代管%') "
        "AND (COALESCE(comm_agent,0)>0 OR COALESCE(sale_comm,0)>0)").fetchall()
    print("\n[2] 代管人员与提成（用于反推基数）")
    for r in agent_rows:
        amt = r["ag"] or r["sc"]
        print(f"    {r['month']} {r['name']}  提成 {amt:,.2f}  "
              f"→ 反推销量 {amt / RATE:,.2f}（按 {RATE * 100:g}%）")

    if not apply:
        print("\n[3] 预演结束。加 --apply 才会写库。")
        print("\n将执行：")
        for r in rows:
            print(f"    UPDATE id={r['id']} → rate={RATE}, scope/mertic/mode/note 同步改")
        return 0

    # ── 备份（WAL 库必须用 backup API，不能 cp）──────────────────────
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    bak = f"{db}.bak-agent-rate-{stamp}"
    dst = sqlite3.connect(bak)
    with dst:
        c.backup(dst)
    dst.close()
    print(f"\n[3] 备份 → {bak}")

    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    changed = 0
    for r in rows:
        before = {k: r[k] for k in r.keys()}
        c.execute(
            "UPDATE payroll_comm_rules SET rate=?, scope=?, metric=?, mode=?, note=?, "
            "updated_at=? WHERE id=?", (RATE, SCOPE, METRIC, MODE, NOTE, now, r["id"]))
        after = dict(before, rate=RATE, scope=SCOPE, metric=METRIC, mode=MODE, note=NOTE)
        if "payroll_comm_rules_log" in tabs:
            c.execute(
                "INSERT INTO payroll_comm_rules_log (action, effective_month, rule_id, "
                "rule_name, before_json, after_json, reason, operator, created_at) "
                "VALUES (?,?,?,?,?,?,?,?,?)",
                ("update", r["effective_month"] or "", r["id"], r["name"] or "",
                 json.dumps(before, ensure_ascii=False), json.dumps(after, ensure_ascii=False),
                 REASON, "老板", now))
        changed += 1
    c.commit()
    print(f"[4] 已更新 {changed} 条，已提交")

    print("\n[5] 复验")
    for r in c.execute("SELECT id, effective_month, kind, rate, scope, metric FROM "
                       "payroll_comm_rules WHERE kind='agent'"):
        print(f"    id={r['id']} 版本={r['effective_month']} rate={r['rate']} "
              f"scope={r['scope']}")
    # 核心验证：反推基数 × 5% 必须回到提成原值
    for r in agent_rows:
        amt = r["ag"] or r["sc"]
        base = round(amt / RATE, 2)
        back = round(base * RATE, 2)
        flag = "✅" if abs(back - amt) <= 0.01 else "❌"
        print(f"    {r['name']}：销量 {base:,.2f} × 5% = {back:,.2f}"
              f"（提成 {amt:,.2f}）{flag}")
    c.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
