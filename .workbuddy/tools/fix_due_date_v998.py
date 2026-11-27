#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v998 配套：补齐 tenant_10 演示账户 4 条应收的到期日（due_date=''）。

为什么要补
----------
v994 造演示销售单时，`receivables` 落了 4 行 `due_date=''`（id=9/10/11/12，对应
销售单 ref_id=1/2/3/5）。空到期日有两个后果：

  1. 逾期应收卡片改前会因此**整块崩掉**（v998 已修代码：单条跳过 + 留痕）；
  2. 演示账户里挂着「不知道什么时候到期」的应收，本身就不合理 —— 演示账户是给
     客户看的，不该有脏数据。

到期日按业务规则推：
  · 永辉超市（contact 1）账期 30 天 ⇒ 交易日 2026-11-24 + 30 天 = 2026-12-24，**未到期**；
  · 万华/鑫源/顺丰（contact 2/3/5）账期 0（现结）⇒ 到期日 = 交易日 2026-11-24，刚逾期。

这样三种分支都有真实样本：8 条长期逾期（99~146 天）、3 条刚逾期（1 天）、
1 条未到期（验证「未到期不误报逾期」）。

用法（必须在停机窗口执行，遵守铁律 14 的 WAL 竞态）：
    systemctl stop hergent-erp
    python3 fix_due_date_v998.py
    python3 fix_due_date_v998.py --dry-run
    systemctl start hergent-erp
"""
import sqlite3
import os
import sys

DB = "/opt/hergent-erp/tenant_10.db"
DRY = "--dry-run" in sys.argv

# (id, ref_id, due_date, 依据)
FIXES = [
    (9, 1, "2026-12-24", "永辉超市 账期30天：2026-11-24 + 30"),
    (10, 2, "2026-11-24", "万华超市 现结：交易日当天到期"),
    (11, 3, "2026-11-24", "鑫源便利店 现结：交易日当天到期"),
    (12, 5, "2026-11-24", "顺丰优选 现结：交易日当天到期"),
]


def fail(msg):
    print("FAIL: " + msg, flush=True)
    sys.exit(2)


def main():
    if not os.path.exists(DB):
        fail("库不存在: " + DB)

    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    try:
        if not DRY:
            cur.execute("BEGIN IMMEDIATE")

        for rid, ref_id, due, why in FIXES:
            row = cur.execute("SELECT * FROM receivables WHERE id=?", (rid,)).fetchone()
            if not row:
                fail("应收不存在: id=%s" % rid)
            # 守卫一：必须是 ar + 指向预期的销售单，防止 id 空间被重建后改错行
            if row["type"] != "ar":
                fail("守卫失败：id=%s 的 type=%r，期望 'ar'" % (rid, row["type"]))
            if row["ref_type"] != "sale_order" or row["ref_id"] != ref_id:
                fail("守卫失败：id=%s 的 ref=%r/%r，期望 'sale_order'/%s"
                     % (rid, row["ref_type"], row["ref_id"], ref_id))
            # 守卫二：到期日必须仍为空（幂等：已是目标值也放行）
            if row["due_date"] not in ("", due):
                fail("守卫失败：id=%s 的 due_date=%r，既不是空串也不是目标值 %r"
                     "（可能已有真实值，拒绝覆盖）" % (rid, row["due_date"], due))
            if not DRY:
                cur.execute("UPDATE receivables SET due_date=? WHERE id=?", (due, rid))
            print("  id=%-3s -> %s   （%s）" % (rid, due, why), flush=True)

        if not DRY:
            # 落库后自检：不许再有任何空到期日
            left = cur.execute(
                "SELECT COUNT(*) FROM receivables WHERE due_date IS NULL OR due_date=''"
            ).fetchone()[0]
            if left:
                fail("自检失败：仍有 %s 条空到期日" % left)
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
        con.close()

    print(("DRY-RUN 校验通过（未写库）" if DRY else "OK 到期日补齐"), flush=True)


if __name__ == "__main__":
    main()
