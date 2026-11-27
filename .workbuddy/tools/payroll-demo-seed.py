#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""演示租户工资/提成种子（tenant_10 = 张记乳品（演示），只读租户）。

存在的理由：演示租户打开「提成」页全是 ¥0.00、规则表空白，谁看都看不出这是
什么功能。这里灌 4 个**虚构**员工 + 一套**通用**规则（不含任何真实姓名、
真实商品名、真实金额），让演示能自证「这套东西长什么样」。

🔴 绝不能用福宝真数做演示种子 —— 那等于把客户经营数据摆给别人看。
🔴 演示租户 readonly=1，写接口一律 403，所以只能直连库灌（这也是它唯一的写入路径）。

用法：python3 payroll-demo-seed.py /opt/hergent-erp/tenant_10.db [--apply]
"""
import json
import sqlite3
import sys
from datetime import datetime

MONTH = "2026-09"
# 虚构员工：base / sale_comm(销量提成) / item_comm(单品提成) / L(提成原值) / 归类
STAFF = [
    # name, role, base, sale_comm, item_comm, L, kind
    ("张伟", "MS", 3000, 1200.00, 0.00, 1300.00, "biz"),
    ("李娜", "导购", 2200, 460.00, 180.00, 0.00, "store"),
    ("王强（代管·张记中心店）", "代管", 0, 650.00, 0.00, 0.00, "agent"),
    ("陈静", "会计", 4000, 0.00, 0.00, 0.00, ""),
]
RULES = [
    {"kind": "biz", "name": "业务员销售提成（金额阶梯）",
     "scope": "全部商品 / 全部客户", "metric": "完成结账结算单的销售金额",
     "mode": "满足单个条件计提（全额按档，非分段累进）", "rate": None,
     "tiers": [{"min": 0, "rate": 0.02, "label": "满 0 提 2%"},
               {"min": 50000, "rate": 0.025, "label": "满 5 万提 2.5%"},
               {"min": 100000, "rate": 0.03, "label": "满 10 万提 3%"}],
     "unit_price": None, "unit_threshold": None, "note": "演示数据"},
    {"kind": "item", "name": "单品提成·指定商品",
     "scope": "指定商品 / 全部客户", "metric": "结算单销售数量（大单位）",
     "mode": "数量法", "rate": None, "tiers": [],
     "unit_price": 3.0, "unit_threshold": 150,
     "note": "满 150 大单位起提，每大单位 3 元（演示）"},
    {"kind": "store", "name": "门店导购提成",
     "scope": "导购 / 理货负责的门店", "metric": "门店净销售额",
     "mode": "净销 × 费率（不经货损系数）", "rate": 0.02, "tiers": [],
     "unit_price": None, "unit_threshold": None, "note": "演示数据"},
    {"kind": "agent", "name": "门店代管提成",
     "scope": "代管门店", "metric": "门店销量（销售金额，不扣退货）",
     "mode": "销量 × 费率（不经货损系数）", "rate": 0.05, "tiers": [],
     "unit_price": None, "unit_threshold": None,
     "note": "演示数据：代管按销量 5%，与导购的净销 2% 是两个基数"},
]


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "/opt/hergent-erp/tenant_10.db"
    apply = "--apply" in sys.argv
    c = sqlite3.connect(path)
    c.row_factory = sqlite3.Row
    try:
        n = c.execute("SELECT COUNT(*) FROM payroll_records").fetchone()[0]
        print(f"现有工资行 {n} 条" + ("，已有数据则只补规则" if n else ""))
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
            now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            if not c.execute("SELECT COUNT(*) FROM payroll_records").fetchone()[0]:
                # 老结构的演示库缺后加的列，先补齐（同 payroll_module._ensure_columns）
                have = {r[1] for r in c.execute("PRAGMA table_info(payroll_records)")}
                for col, ddl in (
                    ("caliber_version", "TEXT DEFAULT ''"), ("comm_source", "REAL DEFAULT 0"),
                    ("comm_sale", "REAL DEFAULT 0"), ("comm_store", "REAL DEFAULT 0"),
                    ("comm_agent", "REAL DEFAULT 0"), ("sale_comm_alt", "REAL DEFAULT 0"),
                    ("cash_alt", "REAL DEFAULT 0"), ("income_total_alt", "REAL DEFAULT 0"),
                    ("gross_alt", "REAL DEFAULT 0"),
                ):
                    if col not in have:
                        c.execute(f"ALTER TABLE payroll_records ADD COLUMN {col} {ddl}")
                for nm, role, base, sc, ic, L, kind in STAFF:
                    gross = round(base + sc + ic, 2)
                    cash = round(gross - 300, 2) if base else gross
                    if cash < 0:
                        cash = 0
                    c.execute(
                        "INSERT INTO payroll_records (month, name, role, base, sale_comm, "
                        "item_comm, gross, cash, income_total, caliber_version, comm_source, "
                        "comm_sale, comm_store, comm_agent, sale_comm_alt, cash_alt, "
                        "income_total_alt, gross_alt) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (MONTH, nm, role, base, sc, ic, gross, cash, gross, "2026-11-17", L,
                         sc if kind == "biz" else 0,
                         sc if kind == "store" else 0,
                         sc if kind == "agent" else 0,
                         sc, cash, gross, gross))
                print(f"✅ 写入 {len(STAFF)} 条演示工资")
            if not c.execute("SELECT COUNT(*) FROM payroll_comm_rules").fetchone()[0]:
                for r in RULES:
                    c.execute(
                        "INSERT INTO payroll_comm_rules (effective_month, kind, name, scope, "
                        "metric, mode, rate, tiers_json, unit_price, unit_threshold, note, "
                        "is_active, created_by, created_at, updated_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)",
                        (MONTH, r["kind"], r["name"], r["scope"], r["metric"], r["mode"],
                         r["rate"], json.dumps(r["tiers"], ensure_ascii=False),
                         r["unit_price"], r["unit_threshold"], r["note"], "演示种子", now, now))
                print(f"✅ 写入 {len(RULES)} 条演示规则（{MONTH} 起）")
            c.commit()
        # 校验
        rows = c.execute("SELECT name, role, sale_comm, item_comm, comm_source, "
                         "comm_sale, comm_store, comm_agent, gross, cash "
                         "FROM payroll_records WHERE month=?", (MONTH,)).fetchall()
        for r in rows:
            print(f"  {r['name']:4s} {r['role']:4s} 销量提成 {r['sale_comm']:>8.2f} "
                  f"拆分 {r['comm_sale']:.2f}/{r['comm_store']:.2f}/{r['comm_agent']:.2f} "
                  f"应发 {r['gross']:>8.2f} 实发 {r['cash']:>8.2f}")
        if rows:
            t = lambda k: round(sum(x[k] or 0 for x in rows), 2)
            print(f"  ④ {t('comm_sale')} + {t('comm_store')} + {t('comm_agent')} "
                  f"= {round(t('comm_sale') + t('comm_store') + t('comm_agent'), 2)}  "
                  f"销量提成 {t('sale_comm')}")
        print(f"  规则 {c.execute('SELECT COUNT(*) FROM payroll_comm_rules').fetchone()[0]} 条")
    finally:
        c.close()
    if not apply:
        print("\n预演完成，加 --apply 才写库")
    return 0


if __name__ == "__main__":
    sys.exit(main())
