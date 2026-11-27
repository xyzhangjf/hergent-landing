#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v995 收尾：订正 tenant_10 演示商品的基础单位脏值（换算文案「1箱=12箱」根因）。

根因：v994 固化脚本 FIELD_UPDATES 只同步了 products 的 medium_ratio/large_ratio，
      漏了基础单位 unit 与 order_unit。沙箱 9997 已把商品2 unit 改成「盒」、
      商品6 unit 改成「瓶」，但没固化到 tenant_10 ⇒ 详情页 conversion_text()
      用 products.unit 当最小单位，拼出「1箱 = 3提 · 12箱」「1箱 = 6箱」，
      且 ratio_to_base('箱') 错成 1.0（按箱下单少算 12/6 倍）。

订正：把这两行的 unit / order_unit 对齐沙箱正确值，带 expected_old 守卫。

用法（必须在停机窗口执行，遵守铁律 14 的 WAL 竞态）：
    systemctl stop hermgent-erp
    python3 fix_demo_unit_v995.py           # 真正执行
    python3 fix_demo_unit_v995.py --dry-run  # 只校验守卫、不写
    systemctl start hermgent-erp
"""
import sqlite3, os, sys

ERP = "/opt/hergent-erp"
TARGET = os.path.join(ERP, "tenant_10.db")
SANDBOX = os.path.join(ERP, "tenant_9997.db")
DRY = "--dry-run" in sys.argv

# (id, {col: expected_old}, {col: new}) —— new 值必须与沙箱 9997 现况逐字一致
FIXES = [
    (2, {"unit": "箱", "order_unit": ""}, {"unit": "盒", "order_unit": "盒"}),
    (6, {"unit": "箱", "order_unit": ""}, {"unit": "瓶", "order_unit": "瓶"}),
]


def fail(msg):
    print("FAIL: " + msg, flush=True)
    sys.exit(2)


def main():
    for p in (TARGET, SANDBOX):
        if not os.path.exists(p):
            fail("库不存在: " + p)

    con = sqlite3.connect(TARGET)
    con.row_factory = sqlite3.Row
    con.execute("ATTACH DATABASE ? AS sbx", (SANDBOX,))
    cur = con.cursor()
    log = []

    try:
        if not DRY:
            cur.execute("BEGIN IMMEDIATE")

        for rid, expect, newvals in FIXES:
            row = cur.execute("SELECT * FROM main.products WHERE id=?", (rid,)).fetchone()
            if not row:
                fail("商品不存在: id=%s" % rid)
            for c, v in expect.items():
                if row[c] != v:
                    fail("守卫失败：products id=%s 的 %s=%r，期望 %r（可能已被改过，拒绝覆盖）"
                         % (rid, c, row[c], v))
            # 对照沙箱确认 newvals 就是正确值（双保险）
            sb = cur.execute("SELECT * FROM sbx.products WHERE id=?", (rid,)).fetchone()
            if not sb:
                fail("沙箱无此商品: id=%s" % rid)
            for c, v in newvals.items():
                if sb[c] != v:
                    fail("沙箱对不上：products id=%s 的 %s 沙箱=%r，期望新值 %r"
                         % (rid, c, sb[c], v))
            if not DRY:
                sets = ",".join('"%s"=?' % c for c in newvals)
                cur.execute("UPDATE main.products SET %s WHERE id=?" % sets,
                            list(newvals.values()) + [rid])
            log.append(("products", rid, expect, newvals))

        if not DRY:
            con.execute("COMMIT")
    except Exception as e:
        if not DRY:
            try:
                con.execute("ROLLBACK")
            except Exception:
                pass
        print("FAIL: 事务已回滚，原因: %s" % e, flush=True)
        raise
    finally:
        con.execute("DETACH DATABASE sbx")
        con.close()

    tag = "DRY-RUN 校验通过（未写库）" if DRY else "OK 订正完成"
    print(tag, flush=True)
    for x in log:
        print("   ", x, flush=True)


if __name__ == "__main__":
    main()
