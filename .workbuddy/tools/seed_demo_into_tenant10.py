#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把隔离沙箱 9997 的 v994 演示数据固化进正式演示账户 tenant_10.db。

设计原则：
  · 必须在停机窗口执行（systemctl stop hergent-erp），避免铁律 14 的 WAL 竞态→全站 401。
  · 只用 SQLite 事务写 tenant_10.db；任何异常整体回滚。
  · 白名单逐表迁移：只动 v994 演示数据相关表，today_briefing_cache 等运行时表不碰。
  · 字段级改动（contacts 信用、products 换算）用 UPDATE，且带「当前值为默认」的前置校验，
    防止误覆盖 tenant_10 里已有的真实值。v998 起该守卫**幂等**：允许「仍是旧值」或
    「已经是目标值」两种状态，重复执行不会因补丁已生效而中止；同时逐列对照沙箱，
    目标值与沙箱漂移即中止（沙箱才是换算口径真源）。
  · FTS 影子表不手工拷贝；走 DELETE FROM fts; INSERT INTO fts(fts) VALUES('rebuild') 重建。
  · doc_versions 表 tenant_10 不存在 → 从沙箱 DDL 建表后迁行。
  · readonly 标志在主库 erp.db，本脚本绝不碰 → 演示账户迁移后仍只读（符合定位）。
"""
import sqlite3, os, sys

ERP = "/opt/hergent-erp"
TARGET = os.path.join(ERP, "tenant_10.db")
SANDBOX = os.path.join(ERP, "tenant_9997.db")

# 纯增量表（tenant_10 中 id 均不存在或全空；按 id 从沙箱 INSERT，冲突即跳过并报错）
INC_TABLES = [
    "audit_logs", "cash_flow", "entity_change_logs",
    "inventory", "inventory_logs", "journal_entries",
    "party_ledger", "pick_waves", "pick_wave_items",
    "receivables", "sale_order_items", "sale_orders",
]
# 沙箱有、tenant_10 无 → 建表后整表迁
NEW_TABLES = ["doc_versions"]
# 字段级改动：contacts 信用额度/账期，products 混合单位换算
# (table, id, {col: expected_old}, {col: new})
#
# ⚠️ v998（D）：products 这两条**必须同时带 `unit` / `order_unit`**。
#   历史事故（v994 → v995 补丁）：沙箱 9997 里商品 2/6 的基础单位早就是
#   「盒」「瓶」，但这一版 FIELD_UPDATES 只同步了 medium/large 的换算率，
#   漏了基础单位。后果不是显示难看，是**算错账**：
#     · `conversion_text()` 拿 products.unit 当最小单位，拼出「1箱 = 3提 · 12箱」；
#     · `ratio_to_base('箱')` 返回 1.0 ⇒ 按箱下单少算 12 倍 / 6 倍。
#   v995 用一次性补丁 `fix_demo_unit_v995.py` 修好了生产，但补丁只能救一次，
#   脚本不补就会随下一次重建复发。故此处把 unit/order_unit 一并纳入。
FIELD_UPDATES = [
    ("contacts", 1,
     {"credit_limit": 0.0, "credit_days": 0},
     {"credit_limit": 5000.0, "credit_days": 30}),
    ("products", 2,
     {"unit": "箱", "order_unit": "", "medium_unit": "", "medium_ratio": 0.0},
     {"unit": "盒", "order_unit": "盒", "medium_unit": "提", "medium_ratio": 4.0}),
    ("products", 6,
     {"unit": "箱", "order_unit": "", "large_unit": "", "large_ratio": 0.0},
     {"unit": "瓶", "order_unit": "瓶", "large_unit": "箱", "large_ratio": 6.0}),
]
# FTS 虚表（重建，不拷影子表）
FTS_TABLES = ["contacts_fts", "products_fts"]

# 哨兵：区分「newvals 里没有这一列」与「新值恰好是 None」
_ABSENT = object()


def fail(msg):
    print("FAIL: " + msg, flush=True)
    sys.exit(2)


def main():
    if not os.path.exists(SANDBOX):
        fail("沙箱库不存在，拒绝继续: " + SANDBOX)
    if not os.path.exists(TARGET):
        fail("目标库不存在: " + TARGET)

    con = sqlite3.connect(TARGET)
    con.row_factory = sqlite3.Row
    con.execute("ATTACH DATABASE ? AS sbx", (SANDBOX,))
    cur = con.cursor()
    log = []

    try:
        cur.execute("BEGIN IMMEDIATE")

        # 0. 前置校验：tenant_10 这些业务表必须是「沙箱克隆时的干净态」——
        #    销售单/收款/分录若已有行，说明有人在写，立即中止（防覆盖真实数据）。
        guard_empty = ["sale_orders", "sale_order_items", "cash_flow",
                       "journal_entries", "inventory_logs", "pick_waves"]
        for t in guard_empty:
            n = cur.execute('SELECT COUNT(*) FROM "%s"' % t).fetchone()[0]
            if n != 0:
                fail("守卫失败：tenant_10.%s 已有 %d 行，非空库，拒绝固化" % (t, n))

        # 1. 纯增量表：按主键 id 从沙箱插，带 NOT EXISTS 守卫（幂等，重复跑不重复插）
        for t in INC_TABLES:
            cols = [r[1] for r in cur.execute('PRAGMA table_info("%s")' % t)]
            collist = ",".join('"%s"' % c for c in cols)
            n = cur.execute(
                'INSERT INTO main."%s" (%s) SELECT %s FROM sbx."%s" s '
                'WHERE NOT EXISTS (SELECT 1 FROM main."%s" m WHERE m.id=s.id)'
                % (t, collist, collist, t, t)).rowcount
            log.append((t, "insert", n))

        # 2. 新表：从沙箱取 DDL 在 main 建表，再整表迁
        for t in NEW_TABLES:
            exists = cur.execute(
                "SELECT 1 FROM main.sqlite_master WHERE type='table' AND name=?", (t,)).fetchone()
            ddl = cur.execute(
                "SELECT sql FROM sbx.sqlite_master WHERE type='table' AND name=?", (t,)).fetchone()[0]
            if not exists:
                cur.execute(ddl.replace('CREATE TABLE ', 'CREATE TABLE main.', 1))
            cols = [r[1] for r in cur.execute('PRAGMA main.table_info("%s")' % t)]
            collist = ",".join('"%s"' % c for c in cols)
            n = cur.execute(
                'INSERT INTO main."%s" (%s) SELECT %s FROM sbx."%s" s '
                'WHERE NOT EXISTS (SELECT 1 FROM main."%s" m WHERE m.id=s.id)'
                % (t, collist, collist, t, t)).rowcount
            log.append((t, "create+insert", n))

        # 3. 字段级改动：带 expected_old 前置校验，不符即中止（防覆盖真实值）
        for tbl, rid, expect, newvals in FIELD_UPDATES:
            row = cur.execute('SELECT * FROM main."%s" WHERE id=?' % tbl, (rid,)).fetchone()
            if not row:
                fail("字段改动目标行不存在：%s id=%s" % (tbl, rid))
            # ⚠️ v998：守卫必须**幂等**。v995 的一次性补丁已经把 products.unit
            #   改成「盒」了，若守卫只认 expect 里写死的旧值「箱」，第二次跑本
            #   脚本就会误判「已有真实值」而整单中止。故允许两种状态：
            #   仍是旧值（首次跑）或已经是目标值（补丁已修过 / 重跑）。
            for c, v in expect.items():
                got = row[c]
                tgt = newvals.get(c, _ABSENT)
                if got != v and got != tgt:
                    fail("字段守卫失败：%s id=%s 的 %s=%r，既不是旧值 %r 也不是目标值 %r"
                         "（可能已有真实值，拒绝覆盖）" % (tbl, rid, c, got, v, tgt))
            # 沙箱对照：目标值必须与沙箱现状逐字一致。硬编码在这里的数值若与
            #   沙箱漂移（沙箱才是换算口径真源），宁可中止也不要写进租户库。
            sb = cur.execute('SELECT * FROM sbx."%s" WHERE id=?' % tbl, (rid,)).fetchone()
            if not sb:
                fail("沙箱无此行，无法对照：%s id=%s" % (tbl, rid))
            for c, tgt in newvals.items():
                if sb[c] != tgt:
                    fail("沙箱对不上：%s id=%s 的 %s 沙箱=%r，脚本目标值=%r"
                         % (tbl, rid, c, sb[c], tgt))
            sets = ",".join('"%s"=?' % c for c in newvals)
            cur.execute('UPDATE main."%s" SET %s WHERE id=?' % (tbl, sets),
                        list(newvals.values()) + [rid])
            log.append((tbl, "update id=%s" % rid, dict(newvals)))

        # 4. FTS 重建：删旧索引内容后 rebuild（影子表由 SQLite 自己填）
        for f in FTS_TABLES:
            try:
                isfts = cur.execute(
                    "SELECT 1 FROM main.sqlite_master WHERE name=? AND type='table'", (f,)).fetchone()
                if not isfts:
                    log.append((f, "skip(no table)", 0)); continue
                cur.execute('DELETE FROM main."%s"' % f)
                cur.execute("INSERT INTO main.\"%s\"(\"%s\") VALUES('rebuild')" % (f, f))
                log.append((f, "rebuild", "ok"))
            except sqlite3.Error as e:
                log.append((f, "rebuild-skip", str(e)[:80]))

        # 5. 校验关键读数
        chk = {}
        chk["sale_orders"] = cur.execute("SELECT COUNT(*) FROM main.sale_orders").fetchone()[0]
        chk["receivables"] = cur.execute("SELECT COUNT(*) FROM main.receivables").fetchone()[0]
        r = cur.execute("SELECT amount,paid_amount,ref_type,ref_id FROM main.receivables "
                        "WHERE ref_type='sale_order' AND ref_id=1").fetchone()
        chk["so1_ar"] = dict(r) if r else None
        r = cur.execute("SELECT amount,ref_type,ref_id FROM main.cash_flow ORDER BY id").fetchall()
        chk["cash_flow"] = [dict(x) for x in r]
        r = cur.execute("SELECT credit_limit,credit_days FROM main.contacts WHERE id=1").fetchone()
        chk["c1_credit"] = dict(r) if r else None

        con.execute("COMMIT")
    except Exception as e:
        try:
            con.execute("ROLLBACK")
        except Exception:
            pass
        print("FAIL: 事务已回滚，原因: %s" % e, flush=True)
        raise
    finally:
        con.execute("DETACH DATABASE sbx")
        con.close()

    print("OK 迁移完成", flush=True)
    for x in log:
        print("   ", x, flush=True)
    print("校验:", chk, flush=True)


if __name__ == "__main__":
    main()
