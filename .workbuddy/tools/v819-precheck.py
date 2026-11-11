#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""上线前置核查：forecast_submissions 的 role x source 一致性。

期 1 回填口径：
  role='导入'          -> source='web'
  role='主管调整'      -> source='web_adjust'
  role 其它身份        -> source='mini'
期 2 之后读点按 source 判定，任何错位行都会导致口径漂移，故必须为 0。
"""
import sqlite3
import sys

DB = sys.argv[1] if len(sys.argv) > 1 else "/opt/hergent-erp/tenant_1.db"

EXPECT = {
    ("导入", "web"),
    ("主管调整", "web_adjust"),
}


def main():
    c = sqlite3.connect("file:%s?mode=ro" % DB, uri=True)
    total = c.execute("SELECT COUNT(*) FROM forecast_submissions").fetchone()[0]
    print("总行数: %d" % total)

    blank = c.execute(
        "SELECT COUNT(*) FROM forecast_submissions WHERE source IS NULL OR source=''"
    ).fetchone()[0]
    print("source 为空: %d  %s" % (blank, "OK" if blank == 0 else "!! 异常"))

    print("-" * 58)
    print("%-14s %-12s %6s" % ("role", "source", "行数"))
    rows = list(
        c.execute(
            "SELECT role, source, COUNT(*) FROM forecast_submissions "
            "GROUP BY role, source ORDER BY 3 DESC, 1, 2"
        )
    )
    for role, source, n in rows:
        print("%-14s %-12s %6d" % (role, source, n))

    print("-" * 58)
    bad = []
    for role, source, n in rows:
        r = role or ""
        s = source or ""
        if (r, s) in EXPECT:
            continue
        # 其余身份行必须落到 mini
        if s != "mini":
            bad.append((r, s, n))

    if bad:
        print("!! 错位行 %d 组：" % len(bad))
        for r, s, n in bad:
            print("   role=%-12s source=%-10s %d 行" % (r, s, n))
        return 1

    print("错位行: 0  OK —— 可安全上线")
    return 0


if __name__ == "__main__":
    sys.exit(main())
