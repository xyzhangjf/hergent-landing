#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v995：把沙箱 9997 的退货演示数据固化进 tenant_10.db（停机窗口执行）。

只迁 v995 退货相关增量表；与上一轮 v994 seed 同一套纪律：
  · BEGIN IMMEDIATE 事务，异常整体回滚；
  · 白名单逐表按 id INSERT（NOT EXISTS 幂等）；
  · 字段级 / FTS 表不手工拷（FTS 走 rebuild）；
  · 守卫：tenant_10.return_orders 必须为空（防覆盖真实数据）；
  · readonly 在主库 erp.db，不在 tenant_10.db ⇒ 不碰，迁后演示账户依旧只读。

注意：sandbox 的 FTS 影子表（contacts_fts_* / products_fts_*）在上一轮 v994 固化时
已在 tenant_10 重建过；这次退货没有改 contacts/products 文本字段，故无需再重建 FTS。
只迁真正有业务增量的 4 张表。
"""
import sqlite3, os, sys

ERP = "/opt/hergent-erp"
TARGET = os.path.join(ERP, "tenant_10.db")
SANDBOX = os.path.join(ERP, "tenant_9997.db")
INC_TABLES = ["return_orders", "return_order_items", "inventory", "inventory_logs"]


def fail(msg):
    print("FAIL: " + msg, flush=True)
    sys.exit(2)


def main():
    if not os.path.exists(SANDBOX):
        fail("沙箱库不存在")
    con = sqlite3.connect(TARGET)
    con.row_factory = sqlite3.Row
    con.execute("ATTACH DATABASE ? AS sbx", (SANDBOX,))
    cur = con.cursor()
    log = []
    try:
        cur.execute("BEGIN IMMEDIATE")
        # 守卫：目标退货表必须为空（干净基准态），否则中止防覆盖
        n = cur.execute("SELECT COUNT(*) FROM main.return_orders").fetchone()[0]
        if n != 0:
            fail("守卫失败：tenant_10.return_orders 已有 %d 行，拒绝固化" % n)
        for t in INC_TABLES:
            cols = [r[1] for r in cur.execute('PRAGMA main.table_info("%s")' % t)]
            collist = ",".join('"%s"' % c for c in cols)
            cnt = cur.execute(
                'INSERT INTO main."%s" (%s) SELECT %s FROM sbx."%s" s '
                'WHERE NOT EXISTS (SELECT 1 FROM main."%s" m WHERE m.id=s.id)'
                % (t, collist, collist, t, t)).rowcount
            log.append((t, cnt))
        # 校验读数
        chk = {}
        for t in ("return_orders", "return_order_items", "inventory", "inventory_logs"):
            chk[t] = cur.execute('SELECT COUNT(*) FROM main."%s"' % t).fetchone()[0]
        r = cur.execute("SELECT order_no,status,total_amount FROM main.return_orders ORDER BY id").fetchall()
        chk["returns"] = [dict(x) for x in r]
        con.execute("COMMIT")
    except Exception as e:
        try:
            con.execute("ROLLBACK")
        except Exception:
            pass
        print("FAIL 事务已回滚: %s" % e, flush=True)
        raise
    finally:
        con.execute("DETACH DATABASE sbx")
        con.close()
    print("OK 退货数据固化完成", flush=True)
    for x in log:
        print("   ", x, flush=True)
    print("校验:", chk, flush=True)


if __name__ == "__main__":
    main()
