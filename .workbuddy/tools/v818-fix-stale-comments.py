#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v818 期 2 配套：把「描述旧判据」的注释/文档串订正为 source。

为什么要单独一步（期 1 踩过的坑）：期 1 上线后 `erp_db.py` 里留着
「主管每次 Web 保存又会清掉 role='导入','主管调整' 的行」这类注释，
而代码已经是 `role IN (...)` —— 注释描述的是**修好后的行为**，与当时的生产代码不符。
后来人按注释判断会直接判错。故期 2 的注释必须与代码同批改。

原则：
  · **历史事故记录**（带日期、描述当时现象）保留原文，只追加 v818 尾注；
  · **描述现行判据**的句子，直接改成 source；
  · 不改任何可执行代码（本脚本只动注释与文档串）。
"""
import argparse
import os
import sys

EDITS = [
    # ============ erp_db.py ============
    # ① Z3 退化（常量处注释）
    ("erp_db.py",
     "# ⚠️ 本条件在 period_id=0 时会**退化**成 `role='导入' AND period_id=0`（不带日期限定）——",
     "# ⚠️ 本条件在 period_id=0 时会**退化**成 `source='web' AND period_id=0`（不带日期限定）——",
     "常量注释·Z3 退化"),
    # ② Z3 退化（forecast_matrix_rev docstring）
    ("erp_db.py",
     "       `role IN ('导入','主管调整') AND period_id=0`（**不带日期限定**）⇒ 指纹会把**全库所有",
     "       `source IN ('web','web_adjust') AND period_id=0`（**不带日期限定**）⇒ 指纹会把**全库所有",
     "指纹 docstring·Z3 退化"),
    # ③ 占位单 docstring：描述「现行」催单判据，必须改
    ("erp_db.py",
     "       的「已报」判据是 `role!='导入'`，而占位单全是 `role='导入'` ⇒ 天然被排除",
     "       的「已报」判据是 `source='mini'`（v818 起；原为 `role!='导入'`），\n"
     "       而占位单全是 `source='web'` ⇒ 天然被排除",
     "占位单 docstring·催单判据"),
    # ④ P1 段尾追加 v818 说明（保留 v817 历史）
    ("erp_db.py",
     "#    清理域与写入点必须同进同出 —— 静态守卫 G1（tools/v816-forecast-source-verify.py）\n"
     "#    会扫源码里的写入字面量，只要有一个不在本常量里就报红。\n"
     "FORECAST_IMPORT_SCOPE_SQL =",
     "#    清理域与写入点必须同进同出 —— 静态守卫 G1（tools/v816-forecast-source-verify.py）\n"
     "#    会扫源码里的写入字面量，只要有一个不在本常量里就报红。\n"
     "#\n"
     "# 🔴 v818（2026-11-08）期 2：本常量已从 `role` 字面量切到 `source` —— **等价重构**，\n"
     "#    生产库实测「旧判据 vs 新判据」行集合**差异 0 行**（tools/v818-source-equivalence.py）。\n"
     "#    `role` 仍在写、仍有值（期 3 才停写），但**读点已全部切到 source** ⇒ 期 3 停写时\n"
     "#    本常量无需再改。不要再把判据写回 `role`，否则期 3 会静默漏掉新数据。\n"
     "FORECAST_IMPORT_SCOPE_SQL =",
     "常量处·追加 v818 说明"),

    # ============ routers/forecast.py ============
    ("routers/forecast.py",
     "    🔴 为什么必须单独写这一段：`_fetch_submissions` 只取 `role='导入'` 的单",
     "    🔴 为什么必须单独写这一段：`_fetch_submissions` 只取 `source='web'` 的单（v818 起；原 `role='导入'`）",
     "舟谱诊断 docstring"),

    # ============ routers/import_router.py ============
    ("routers/import_router.py",
     '    """预报交叉表导入：行=商品、列=客户、格=数量 → 逐客户生成预报提交（role=\'导入\'）。\n'
     "    幂等：同 order_date 的『导入』数据先清空再写入（重新导入即覆盖，不影响小程序报单）。",
     '    """预报交叉表导入：行=商品、列=客户、格=数量 → 逐客户生成预报提交\n'
     "    （`source='web'`；`role` 期 2 仍写 '导入'，期 3 起留空）。\n"
     "    幂等：同 order_date 的『电脑录入』数据先清空再写入（重新导入即覆盖，不影响小程序报单）。",
     "Excel 导入 docstring"),

    # ============ scheduler.py ============
    ("scheduler.py",
     "    应报名单默认口径：近30天非『导入』报单过的单元（store_name 去重）——自动跟随历史习惯，无需配置。\n"
     "    注：role='导入'（Excel 导入）不参与应报/已报统计，避免把文员导入的数据当员工报单。",
     "    应报名单默认口径：近30天**小程序报单**过的单元（store_name 去重）——自动跟随历史习惯，无需配置。\n"
     "    注：`source='web'`（电脑端录入 / Excel 导入）不参与应报/已报统计，避免把文员录的数据\n"
     "        当员工报单。v818 期 2 起判据由 `role!='导入'` 切为 `source='mini'`（等价重构）。",
     "催单 docstring"),
    ("scheduler.py",
     "    统计非「导入」报单的单元数与总量。口径与 `_forecast_reminder_state` 保持同向\n"
     "    （都排除 `role='导入'`，因为那是文员导入的数据、不是销售报的单）。",
     "    统计**小程序报单**的单元数与总量。口径与 `_forecast_reminder_state` 保持同向\n"
     "    （都按 `source='mini'`，因为电脑端录入的不是销售自己报的单；v818 期 2 起）。",
     "关单统计 docstring"),

    # ============ routers/forecast_submissions.py ============
    ("routers/forecast_submissions.py",
     '    """保存交叉表编辑结果：把编辑后的矩阵重写为该窗口的『导入』报单（幂等：先清 role=\'导入\' 再建）。',
     '    """保存交叉表编辑结果：把编辑后的矩阵重写为该窗口的『电脑录入』报单\n'
     "    （幂等：先清 `source IN ('web','web_adjust')` 再建，v818 起；原按 `role='导入'`）。",
     "save_matrix docstring·首行"),
    ("routers/forecast_submissions.py",
     "      非本函数的作用域（本期 role='导入'），所以删列后刷新列必然回来（用户 2026-09-19 报障）。",
     "      非本函数的作用域（本期电脑录入，v818 起按 `source IN ('web','web_adjust')`），\n"
     "      所以删列后刷新列必然回来（用户 2026-09-19 报障）。",
     "save_matrix docstring·hidden_customers"),
    ("routers/forecast_submissions.py",
     '    不触碰 role 非『导入』的小程序报单。"""',
     '    不触碰小程序报单（v818 起判据 = `source=\'mini\'`）。"""',
     "save_matrix docstring·尾行"),
    ("routers/forecast_submissions.py",
     "#   第一次有了持久化载体 —— 旧实现只删「本期 role='导入' 的记录」，而列来自",
     "#   第一次有了持久化载体 —— 旧实现只删「本期电脑录入的记录」（现为 source IN web/web_adjust），而列来自",
     "减单段历史注释"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    root = os.path.abspath(a.src)

    plan, problems = {}, []
    for rel, old, new, note in EDITS:
        p = os.path.join(root, rel)
        if not os.path.exists(p):
            problems.append("%s 不存在" % rel)
            continue
        t = open(p, encoding="utf-8", newline="").read()
        co, cn = t.count(old), t.count(new)
        if cn >= 1 and co == 0:
            print("  [幂等跳过] %-40s %s" % (rel, note))
            continue
        if co != 1:
            problems.append("%s / %s 命中 %d 次（期望 1）" % (rel, note, co))
            continue
        plan.setdefault(rel, []).append((old, new, note))

    if problems:
        print("预检失败，未改动：")
        for x in problems:
            print("  ✗", x)
        return 1

    print("预检通过：%d 文件 / %d 处注释" % (len(plan), sum(len(v) for v in plan.values())))
    for rel in sorted(plan):
        print("  %-38s %d 处" % (rel, len(plan[rel])))
        for _o, _n, note in plan[rel]:
            print("      ·", note)

    if not a.apply:
        print("\n（试跑。加 --apply 执行）")
        return 0

    for rel, items in plan.items():
        p = os.path.join(root, rel)
        t = open(p, encoding="utf-8", newline="").read()
        for old, new, note in items:
            assert t.count(old) == 1, (rel, note)
            t = t.replace(old, new)
        open(p, "w", encoding="utf-8", newline="").write(t)
    print("\n已写入。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
