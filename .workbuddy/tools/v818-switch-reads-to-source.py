#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v818（期 2）：把 11 处「渠道判据」从 role 字面量切到 source。

设计约束（每条都是踩过的坑）：
  1. **只改条件字符串，不碰任何业务逻辑** —— 期 2 是等价重构，不是新逻辑。
  2. **NULL 语义必须逐处保留原样**：scheduler 有两套写法
     （`role!='导入'` 排除 NULL / `role IS NULL OR role<>'导入'` 包含 NULL），
     它们**本来就互不一致**，本期**不做统一** —— 统一就是口径变化。
  3. 每处 assert 命中数 == 1，任何一处写错立刻中断（不做「部分成功」）。
  4. 幂等：已是新写法的文件重复跑不会二次替换。

用法：
  python3 v818-switch-reads-to-source.py --src <目录>          # 试跑，只报告
  python3 v818-switch-reads-to-source.py --src <目录> --apply  # 真改 + 写基线备份
"""
import argparse
import os
import re
import sys

# (相对路径, 旧串, 新串, 说明)
EDITS = [
    # ---------- 1. erp_db.py：清理域 + 内容指纹（最核心） ----------
    ("erp_db.py",
     'FORECAST_IMPORT_SCOPE_SQL = "role IN (\'导入\',\'主管调整\') AND " + forecast_period_scope_sql()',
     'FORECAST_IMPORT_SCOPE_SQL = "source IN (\'web\',\'web_adjust\') AND " + forecast_period_scope_sql()',
     "清理域/指纹：role IN ('导入','主管调整') -> source IN ('web','web_adjust')"),

    # ---------- 2. erp_db.py：summary detail 下发给小程序/Web ----------
    ("erp_db.py",
     '"SELECT s.id AS submission_id, s.role, s.store_name, s.store_id, "',
     '"SELECT s.id AS submission_id, s.role, s.source, s.store_name, s.store_id, "',
     "summary detail：新增下发 s.source（前端/小程序契约字段）"),

    # ---------- 3~4. datasource_adapter.py：副驾经营卡 ----------
    ("datasource_adapter.py",
     '"WHERE role!=\'导入\' AND order_date >= date(\'now\',\'localtime\',\'-6 days\') "',
     '"WHERE source=\'mini\' AND order_date >= date(\'now\',\'localtime\',\'-6 days\') "',
     "副驾·预报趋势：role!='导入' -> source='mini'（NULL 仍排除，语义不变）"),
    ("datasource_adapter.py",
     '"WHERE role!=\'导入\' AND (period_id=? OR (period_id=0 AND order_date BETWEEN ? AND ?)) "',
     '"WHERE source=\'mini\' AND (period_id=? OR (period_id=0 AND order_date BETWEEN ? AND ?)) "',
     "副驾·本期 TOP3：同上"),

    # ---------- 5~7. scheduler.py：催单（三处，NULL 排除口径） ----------
    ("scheduler.py",
     '"WHERE role!=\'导入\' AND store_name!=\'\' AND order_date >= date(\'now\',\'localtime\',\'-30 days\')"',
     '"WHERE source=\'mini\' AND store_name!=\'\' AND order_date >= date(\'now\',\'localtime\',\'-30 days\')"',
     "催单·近30天已报：role!='导入' -> source='mini'"),
    ("scheduler.py",
     'f"WHERE role!=\'导入\' AND store_name!=\'\' AND {_attr}",',
     'f"WHERE source=\'mini\' AND store_name!=\'\' AND {_attr}",',
     "催单·本期已报：同上"),
    ("scheduler.py",
     'f"FROM forecast_submissions WHERE role!=\'导入\' AND {_attr}",',
     'f"FROM forecast_submissions WHERE source=\'mini\' AND {_attr}",',
     "催单·应报汇总：同上"),

    # ---------- 8. scheduler.py：应报/已报统计（⚠️ NULL 包含口径，刻意不同） ----------
    ("scheduler.py",
     '"WHERE s.period_id = ? AND (s.role IS NULL OR s.role <> \'导入\')",',
     '"WHERE s.period_id = ? AND COALESCE(s.source,\'\') NOT IN (\'web\',\'web_adjust\')",',
     "应报/已报：NULL **仍算已报**（原写法 role IS NULL OR ... 即 NULL 通过）"),

    # ---------- 9~10. routers/forecast.py：交叉表读回 ----------
    ("routers/forecast.py",
     '"WHERE role=\'导入\' AND order_date>=? AND order_date<=? ORDER BY order_date, id",',
     '"WHERE source=\'web\' AND order_date>=? AND order_date<=? ORDER BY order_date, id",',
     "交叉表读回(主)：role='导入' -> source='web'（不含 web_adjust，与原写法一致）"),
    ("routers/forecast.py",
     '"WHERE role=\'导入\' AND order_date>=? AND order_date<=?",',
     '"WHERE source=\'web\' AND order_date>=? AND order_date<=?",',
     "交叉表读回(诊断)：同上"),

    # ---------- 11~12. routers/import_router.py：Excel 导入幂等清理 ----------
    ("routers/import_router.py",
     '"(SELECT id FROM forecast_submissions WHERE role=\'导入\' AND order_date=?)",',
     '"(SELECT id FROM forecast_submissions WHERE source=\'web\' AND order_date=?)",',
     "Excel 导入清理(明细)：role='导入' -> source='web'"),
    ("routers/import_router.py",
     'conn.execute("DELETE FROM forecast_submissions WHERE role=\'导入\' AND order_date=?", (od,))',
     'conn.execute("DELETE FROM forecast_submissions WHERE source=\'web\' AND order_date=?", (od,))',
     "Excel 导入清理(主行)：同上"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="源码根目录（应为本脚本所在的 v818-src 副本）")
    ap.add_argument("--apply", action="store_true", help="真改；不加则只报告")
    a = ap.parse_args()

    root = os.path.abspath(a.src)
    if not os.path.isdir(root):
        print("目录不存在：", root)
        return 2

    # 逐文件聚合，先全量预检再落盘（避免「改了一半就失败」）
    plan = {}
    problems = []
    for rel, old, new, note in EDITS:
        p = os.path.join(root, rel)
        if not os.path.exists(p):
            problems.append("%s 不存在" % rel)
            continue
        text = open(p, encoding="utf-8").read()
        c_old, c_new = text.count(old), text.count(new)
        if c_new >= 1 and c_old == 0:
            print("  [幂等跳过] %-28s %s" % (rel, note))
            continue
        if c_old != 1:
            problems.append("%s 命中 %d 次（期望 1）：%s" % (rel, c_old, note))
            continue
        plan.setdefault(rel, []).append((old, new, note))

    if problems:
        print("\n预检失败，未改动任何文件：")
        for x in problems:
            print("  ✗", x)
        return 1

    total = sum(len(v) for v in plan.values())
    print("预检通过：%d 个文件 / %d 处替换" % (len(plan), total))
    for rel, items in sorted(plan.items()):
        print("  %-30s %d 处" % (rel, len(items)))
        for _o, _n, note in items:
            print("      ·", note)

    if not a.apply:
        print("\n（试跑，未写盘。加 --apply 执行）")
        return 0

    # 备份基线（供 diff 生成补丁 + 回滚）
    for rel in plan:
        p = os.path.join(root, rel)
        bak = p + ".prod-baseline"
        if not os.path.exists(bak):
            open(bak, "wb").write(open(p, "rb").read())

    for rel, items in plan.items():
        p = os.path.join(root, rel)
        text = open(p, encoding="utf-8").read()
        for old, new, note in items:
            assert text.count(old) == 1, (rel, note)
            text = text.replace(old, new)
        open(p, "w", encoding="utf-8", newline="").write(text)

    print("\n已写入。逐文件校验：")
    bad = 0
    for rel in sorted(plan):
        p = os.path.join(root, rel)
        text = open(p, encoding="utf-8").read()
        # 复核：该文件不应再残留任何 role 判据（注释除外，由调用方人工确认）
        left = []
        for i, l in enumerate(text.splitlines(), 1):
            code = l.split("#")[0]
            if re.search(r"(?<![_A-Za-z])s?\.?role\s*(=|!=|<>|\bIS\b|\bIN\b)", code, re.I) and "导入" in code:
                left.append((i, l.strip()[:100]))
        flag = "✓" if not left else "✗ 仍有 %d 行" % len(left)
        if left:
            bad += 1
        print("  %-30s %s" % (rel, flag))
        for i, l in left:
            print("        %d: %s" % (i, l))
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
