#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v963 · 建「货损基期渠道结构」表并灌入 8 名业务员真实基期数据

口径来源：福宝商贸-2026年9月工资表-v3.xlsx
          sheet「二、业务员提成与货损」G/H 两列 + A2 备注原文
          备注原文：货损率 =(调临期仓 − 临期销售)÷全部调入；
                    货损目标：20店/现代渠道/医院/零食系统/便利店/水果店 记8%档，其余 2%档；
                    系数=1−(货损率−目标)×10，封顶100%、保底50%
          A15 另注：基期渠道结构取年度基期，不随当月销量重算。

行为：
  1. 幂等建表 loss_baseline_channel（已存在不动）
  2. 仅当该表为空时灌入 8 人（不覆盖人工改过的值）
  3. 用生产库 loss_manual_inputs 的 2026-09 数据反算 F/J/K/M
  4. 与工资表 8 人 L/M 逐人比对，打印差异

不写 payroll_records，不动 loss_manual_inputs，不改任何现有表结构。
"""
import sqlite3
import sys
import datetime

DB = sys.argv[1] if len(sys.argv) > 1 else "/opt/hergent-erp/tenant_1.db"

# 姓名, 基期总销量 G, 基期8%档销量 H
BASELINE = [
    ("程欢欢", 133981.47,  36449.77),
    ("刘善涛",  95377.58,  54114.50),
    ("周运潘", 111615.51,  64260.31),
    ("田顺达",  99869.84,  43700.98),
    ("王琴",   108627.35, 104268.55),
    ("毛辉",    80039.03,  54868.74),
    ("刘正宝",  80458.12,  74914.91),
    ("刘小顶",  33170.82,  32047.93),
]

# 工资表真数，仅用于验算比对，不入库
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

DDL = """
CREATE TABLE IF NOT EXISTS loss_baseline_channel (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_kind  TEXT NOT NULL DEFAULT 'operator',
    subject_key   TEXT NOT NULL,
    baseline_label TEXT DEFAULT '',
    total_qty     REAL DEFAULT 0,
    premium_qty   REAL DEFAULT 0,
    note          TEXT DEFAULT '',
    updated_by    TEXT DEFAULT '',
    updated_at    TEXT DEFAULT '',
    UNIQUE(subject_kind, subject_key)
)
"""


def main():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # ── 1. 建表 ──
    c.execute(DDL)
    c.commit()
    print("[1] 表 loss_baseline_channel 就绪")

    # ── 2. 灌数（仅空表时）──
    exist = c.execute("SELECT COUNT(*) FROM loss_baseline_channel").fetchone()[0]
    if exist:
        print("[2] 已有 %d 行，跳过灌数（不覆盖）" % exist)
    else:
        for name, g, h in BASELINE:
            c.execute(
                """INSERT INTO loss_baseline_channel
                   (subject_kind, subject_key, baseline_label, total_qty, premium_qty,
                    note, updated_by, updated_at)
                   VALUES ('operator', ?, '年度基期', ?, ?,
                    '来源：福宝商贸-2026年9月工资表-v3 sheet「二、业务员提成与货损」G/H 列',
                    'system', ?)""",
                (name, g, h, now),
            )
        c.commit()
        print("[2] 灌入 %d 人基期数据" % len(BASELINE))

    # ── 3. 反算 F/J/K/M ──
    manual = {}
    for r in c.execute(
        """SELECT subject_key, col_key, value FROM loss_manual_inputs
           WHERE period='2026-09' AND subject_kind='operator'"""
    ):
        manual.setdefault(r["subject_key"], {})[r["col_key"]] = r["value"] or 0.0

    base = {r["subject_key"]: r for r in c.execute(
        "SELECT * FROM loss_baseline_channel WHERE subject_kind='operator'")}

    print("\n[3] 验算 货损率 F / 目标 J / 系数 K / 扣后提成 M")
    print("%-7s %9s %9s %10s %10s %10s %12s" % (
        "姓名", "F货损率", "J目标", "K算出", "K工资表", "M算出", "M工资表"))
    sum_m_calc = 0.0
    sum_m_sheet = 0.0
    bad = []
    for name, g, h in BASELINE:
        m = manual.get(name, {})
        den = m.get("op_from_good_amt", 0.0)   # 全部调入
        to_loss = m.get("op_to_loss_amt", 0.0)  # 调临期仓
        loss_sale = m.get("op_loss_sale_amt", 0.0)  # 临期销售
        if den <= 0:
            print("%-7s   缺调入金额，跳过" % name)
            bad.append((name, "缺分母"))
            continue
        F = (to_loss - loss_sale) / den
        I = (base[name]["premium_qty"] / base[name]["total_qty"]
             if base[name]["total_qty"] else 0.0)
        J = 0.02 + 0.06 * I
        K = min(1.0, max(0.5, 1 - (F - J) * 10))
        L, Mw = SHEET[name]
        M = round(L * K, 2)
        sum_m_calc += M
        sum_m_sheet += Mw
        # 工资表 K 未直接打印，用 M/L 反推作为对照
        K_sheet = Mw / L if L else 0
        flag = "" if abs(M - Mw) <= 0.011 else "   <<< 差 %.2f" % (M - Mw)
        if flag:
            bad.append((name, "M 差 %.2f" % (M - Mw)))
        print("%-7s %8.3f%% %8.3f%% %10.6f %10.6f %10.2f %12.2f%s" % (
            name, F * 100, J * 100, K, K_sheet, M, Mw, flag))

    print("-" * 78)
    print("合计：算出 %.2f ｜ 工资表 %.2f ｜ 差 %.2f" % (
        sum_m_calc, sum_m_sheet, sum_m_calc - sum_m_sheet))

    # ── 4. 与生产库当前 F 交叉核对 ──
    print("\n[4] 生产库原始三项 vs 反算用值（确认同源）")
    for name, g, h in BASELINE:
        m = manual.get(name, {})
        print("  %-7s 调入 %12.2f  调临期 %12.2f  临期销 %12.2f" % (
            name, m.get("op_from_good_amt", 0),
            m.get("op_to_loss_amt", 0), m.get("op_loss_sale_amt", 0)))

    print("\n[结论] %s" % ("全部命中，可入库" if not bad else "存在问题：%s" % bad))
    c.close()
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
