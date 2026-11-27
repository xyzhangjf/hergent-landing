#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""P3 迁移：口径拆分 + 提成规则版本化。

用法：
    python3 payroll-p3-migrate.py tenant_1.db            # 只读预演（不写库）
    python3 payroll-p3-migrate.py tenant_1.db --apply    # 执行

做四件事：
  1. payroll_records 加 comm_sale / comm_store / comm_agent 三列
  2. 按岗位逐人回填（**只拆 sale_comm，不改 sale_comm 本身，不碰 gross/cash**）
  3. 建 payroll_comm_rules / payroll_comm_rules_log，灌 2026-09 起的规则版本
  4. 校验：恒等式④逐条平、25 人 cash 合计仍 110,411.07、逐人差 0

🔴 为什么必须是独立脚本而不能写在接口里：
   db.get_db() 的 finally 是 rollback()，只有 get_db_tx() 才 commit。
   在读接口里做的 ALTER/UPDATE 全部会被回滚 —— comm_source 就是这么丢过一次。
🔴 备份用 sqlite3 backup API，不能 cp（业务库是 WAL，cp 会丢 -wal）。
"""
import json
import os
import sqlite3
import sys
from datetime import datetime

GUIDE_NAMES = ()          # 岗位里已含「导购/理货」，无需名单
EXPECT_CASH = 110411.07   # 9 月 25 人现金收入合计（v3 口径，改动前的基准）


def _kind_of(role, comm_source):
    if float(comm_source or 0) > 0:
        return "biz"
    r = (role or "").strip()
    if "代管" in r:
        return "agent"
    if "导购" in r or "理货" in r:
        return "store"
    if r.upper() in ("MS", "业务员", "销售员"):
        return "biz"
    return ""


RULES = [
    {"kind": "biz", "name": "业务员销售提成（金额阶梯）",
     "scope": "全部商品 / 全部客户", "metric": "完成结账结算单的销售金额",
     "mode": "满足单个条件计提（全额按档，非分段累进）", "rate": None,
     "tiers": [{"min": 0, "rate": 0.02, "label": "满 0 提 2%"},
               {"min": 50000, "rate": 0.025, "label": "满 5 万提 2.5%"},
               {"min": 100000, "rate": 0.03, "label": "满 10 万提 3%"}],
     "unit_price": None, "unit_threshold": None,
     "note": "来源：舟谱提成设置（2026-11-18 调研快照）"},
    {"kind": "item", "name": "单品提成·蒙牛0蔗糖原味百利包",
     "scope": "指定商品 / 全部客户", "metric": "结算单销售数量（大单位）",
     "mode": "数量法", "rate": None, "tiers": [],
     "unit_price": 3.0, "unit_threshold": 150,
     "note": "满 150 大单位起提，每大单位 3 元"},
    {"kind": "item", "name": "单品提成·新希望牛角包椰椰牛",
     "scope": "指定商品 / 全部客户", "metric": "结算单销售数量（大单位）",
     "mode": "数量法", "rate": None, "tiers": [],
     "unit_price": 2.0, "unit_threshold": 100,
     "note": "满 100 大单位起提，每大单位 2 元"},
    {"kind": "store", "name": "门店导购提成",
     "scope": "导购 / 理货负责的门店", "metric": "门店净销售额",
     "mode": "净销 × 费率（不经货损系数）", "rate": 0.02, "tiers": [],
     "unit_price": None, "unit_threshold": None,
     "note": "嗨特卖（丹江路）自 9/21 起按 净销 × 8 折 × 3%"},
    {"kind": "agent", "name": "门店代管提成",
     "scope": "代管门店", "metric": "门店净销售额",
     "mode": "净销 × 费率（不经货损系数）", "rate": None, "tiers": [],
     "unit_price": None, "unit_threshold": None,
     "note": "费率待确认：9 月赵艳 524.43 元，缺对应净销基数，只能反推不能核定"},
]


def cols(c, table):
    return {r[1] for r in c.execute(f"PRAGMA table_info({table})")}


def backup(src):
    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    dst = f"{src}.bak-p3-{ts}"
    s = sqlite3.connect(src)
    d = sqlite3.connect(dst)
    with d:
        s.backup(d)
    s.close()
    d.close()
    return dst


def main():
    if len(sys.argv) < 2:
        print("用法: payroll-p3-migrate.py <db> [--apply]")
        return 2
    path = sys.argv[1]
    apply = "--apply" in sys.argv
    if not os.path.exists(path):
        print(f"找不到库文件: {path}")
        return 2

    print("=" * 72)
    print(f"P3 迁移  {'【执行】' if apply else '【只读预演】'}  {path}")
    print("=" * 72)

    if apply:
        bk = backup(path)
        print(f"✅ 已备份 → {bk}")

    c = sqlite3.connect(path)
    c.row_factory = sqlite3.Row
    try:
        # ── 0. 前置：先记下改动前的 cash 基线 ───────────────────────────
        base = c.execute(
            "SELECT COUNT(*) n, COALESCE(SUM(cash),0) s FROM payroll_records WHERE month='2026-09'"
        ).fetchone()
        print(f"\n[0] 改动前 2026-09：{base['n']} 人，现金合计 {base['s']:,.2f}")
        if abs(base["s"] - EXPECT_CASH) > 0.01:
            print(f"    ⚠️ 与预期基准 {EXPECT_CASH:,.2f} 不一致 —— 继续执行，但下面会以实际值为准")

        # ── 1/2. 加列 + 回填 ───────────────────────────────────────────
        have = cols(c, "payroll_records")
        for col in ("comm_sale", "comm_store", "comm_agent"):
            if col not in have:
                print(f"[1] ALTER TABLE payroll_records ADD COLUMN {col}")
                if apply:
                    c.execute(f"ALTER TABLE payroll_records ADD COLUMN {col} REAL DEFAULT 0")
            else:
                print(f"[1] 列已存在：{col}")

        rows = c.execute(
            "SELECT id, month, name, role, comm_source, sale_comm FROM payroll_records "
            "WHERE month='2026-09' ORDER BY id").fetchall()
        cnt = {"biz": 0, "store": 0, "agent": 0, "": 0}
        plan = []
        for r in rows:
            k = _kind_of(r["role"], r["comm_source"])
            amt = round(float(r["sale_comm"] or 0), 2)
            v = {"biz": (amt, 0, 0), "store": (0, amt, 0), "agent": (0, 0, amt),
                 "": (0, 0, 0)}[k]
            if amt:
                cnt[k] += 1
            plan.append((r["id"], r["name"], r["role"], amt, k, v))

        print(f"\n[2] 逐人拆分（只拆 sale_comm，不动 gross/cash）")
        print(f"    {'姓名':22s} {'岗位':10s} {'销量提成':>10s}  {'归属':6s}  拆成")
        for _id, nm, role, amt, k, v in plan:
            if not amt:
                continue
            lbl = {"biz": "业务员", "store": "导购", "agent": "代管", "": "⛔未分类"}[k]
            print(f"    {nm[:20]:22s} {(role or '')[:10]:10s} {amt:10.2f}  {lbl:6s}  "
                  f"{v[0]:.2f} / {v[1]:.2f} / {v[2]:.2f}")
        print(f"    归属统计：业务员 {cnt['biz']} 人 / 导购 {cnt['store']} 人 / "
              f"代管 {cnt['agent']} 人 / 未分类 {cnt['']} 人")

        if cnt[""]:
            print(f"\n⛔ 有 {cnt['']} 人的销量提成归不了类，拒绝执行。"
                  f"先补岗位或在脚本里显式指定，绝不猜着塞进某一类。")
            return 3

        if apply:
            for _id, _nm, _role, _amt, _k, v in plan:
                c.execute("UPDATE payroll_records SET comm_sale=?, comm_store=?, comm_agent=? "
                          "WHERE id=?", (v[0], v[1], v[2], _id))
            print("    ✅ 已写入")

        # ── 3. 规则表 ─────────────────────────────────────────────────
        print(f"\n[3] 提成规则版本化")
        if apply:
            c.execute("""CREATE TABLE IF NOT EXISTS payroll_comm_rules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                effective_month TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'biz',
                name TEXT NOT NULL, scope TEXT DEFAULT '', metric TEXT DEFAULT '',
                mode TEXT DEFAULT '', rate REAL, tiers_json TEXT DEFAULT '[]',
                unit_price REAL, unit_threshold REAL, note TEXT DEFAULT '',
                is_active INTEGER DEFAULT 1, created_by TEXT DEFAULT '',
                created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '',
                UNIQUE(effective_month, name))""")
            c.execute("""CREATE TABLE IF NOT EXISTS payroll_comm_rules_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
                effective_month TEXT DEFAULT '', rule_id INTEGER DEFAULT 0,
                rule_name TEXT DEFAULT '', before_json TEXT DEFAULT '{}',
                after_json TEXT DEFAULT '{}', reason TEXT DEFAULT '',
                operator TEXT DEFAULT '', created_at TEXT DEFAULT '')""")
        exist = c.execute("SELECT COUNT(*) FROM payroll_comm_rules "
                          "WHERE effective_month='2026-09'").fetchone()[0] \
            if "payroll_comm_rules" in {r[0] for r in c.execute(
                "SELECT name FROM sqlite_master WHERE type='table'")} else 0
        print(f"    2026-09 版本已有 {exist} 条")
        if apply and not exist:
            now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            for r in RULES:
                c.execute(
                    "INSERT INTO payroll_comm_rules (effective_month, kind, name, scope, metric, "
                    "mode, rate, tiers_json, unit_price, unit_threshold, note, is_active, "
                    "created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)",
                    ("2026-09", r["kind"], r["name"], r["scope"], r["metric"], r["mode"],
                     r["rate"], json.dumps(r["tiers"], ensure_ascii=False),
                     r["unit_price"], r["unit_threshold"], r["note"], "系统初始化", now, now))
            print(f"    ✅ 灌入 {len(RULES)} 条规则（2026-09 起生效）")
        elif exist:
            print("    已有数据，跳过（幂等）")

        if apply:
            c.commit()

        # ── 4. 校验 ───────────────────────────────────────────────────
        print(f"\n[4] 校验")
        if apply:
            rows2 = c.execute(
                "SELECT name, role, sale_comm, COALESCE(comm_sale,0) cs, "
                "COALESCE(comm_store,0) st, COALESCE(comm_agent,0) ag "
                "FROM payroll_records WHERE month='2026-09'").fetchall()
            triples = [(r["name"], r["sale_comm"] or 0, r["cs"], r["st"], r["ag"])
                       for r in rows2]
        else:
            # 预演：列还没加，用本次计算的 plan 值代替（同一套逻辑，结论等价）
            triples = [(nm, amt, v[0], v[1], v[2]) for _id, nm, _r, amt, _k, v in plan]
        bad = [(nm, amt, round(a + b + cc, 2))
               for nm, amt, a, b, cc in triples
               if abs(round(a + b + cc, 2) - round(amt, 2)) > 0.01]
        tot_sale = round(sum(x[2] for x in triples), 2)
        tot_store = round(sum(x[3] for x in triples), 2)
        tot_agent = round(sum(x[4] for x in triples), 2)
        tot_rule = round(sum(x[1] for x in triples), 2)
        print(f"    ④ 业务员 {tot_sale:,.2f} + 导购 {tot_store:,.2f} + 代管 {tot_agent:,.2f} "
              f"= {tot_sale + tot_store + tot_agent:,.2f}   工资表销量提成 {tot_rule:,.2f}   "
              f"差 {round(tot_sale + tot_store + tot_agent - tot_rule, 2):+,.2f}")
        if bad:
            print(f"    ⛔ 逐人对不平 {len(bad)} 条：{bad[:5]}")
        else:
            print(f"    ✅ 逐人 {len(triples)}/{len(triples)} 三列和 = 销量提成")

        after = c.execute(
            "SELECT COUNT(*) n, COALESCE(SUM(cash),0) s, COALESCE(SUM(gross),0) g "
            "FROM payroll_records WHERE month='2026-09'").fetchone()
        d_cash = round(after["s"] - base["s"], 2)
        print(f"    现金合计 {base['s']:,.2f} → {after['s']:,.2f}  差 {d_cash:+,.2f}  "
              f"{'✅' if abs(d_cash) <= 0.01 else '⛔'}")
        print(f"    应发合计 {after['g']:,.2f}   人数 {after['n']}")
        tbls = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        n_rules = (c.execute("SELECT COUNT(*) FROM payroll_comm_rules").fetchone()[0]
                   if "payroll_comm_rules" in tbls else 0)
        print(f"    规则条数 {n_rules}" + ("" if "payroll_comm_rules" in tbls
                                          else "（表未建，执行时创建）"))
    finally:
        c.close()

    print("\n" + "=" * 72)
    if not apply:
        print("这是预演，未写库。加 --apply 才真正执行。")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
