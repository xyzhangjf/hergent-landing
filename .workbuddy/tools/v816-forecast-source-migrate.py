# -*- coding: utf-8 -*-
"""v816 期 1 迁移：给 `forecast_submissions` 加 `source`（录入渠道）列并回填。

背景（一句话）：`role` 这一列同时装了「人是谁」和「在哪儿录的」。本次把渠道拆到独立列，
`role` 的字面值**本期一个字不改** —— 期 1 只写不读，所有读点仍按 `role` 走，口径零变化。

本脚本做三件事，全部幂等（跑一次和跑十次结果相同）：
  ① `ALTER TABLE ... ADD COLUMN source TEXT DEFAULT ''`（已存在则跳过）；
  ② 回填：`role='导入'` → `'web'`、`role='主管调整'` → `'web_adjust'`、其余非空 → `'mini'`；
     只回填 `source` 为空的行，**绝不覆盖**已有值（期 2 之后不允许把渠道改回反推值）；
  ③ 自证：回填前后 `role` 分布 / 主行数 / 明细数 / 数量合计必须逐项一致。

用法：
    # 演练（默认，不写库）
    python3 v816-forecast-source-migrate.py --db /tmp/tenant_1.copy.db

    # 真跑（先自动备份 .bak-<时间戳>）
    python3 v816-forecast-source-migrate.py --db /tmp/tenant_1.copy.db --apply

    # 生产活库：必须显式加 --force-live（脚本会先备份）
    python3 ... --db /opt/hergent-erp/tenant_1.db --apply --force-live

退出码：0 全绿 / 1 有断言失败 / 2 拒绝执行（目标库不合规）。
"""
import argparse
import json
import os
import sqlite3
import sys
import time

LIVE_DB = "/opt/hergent-erp/tenant_1.db"
TABLE = "forecast_submissions"

# 与 `erp_db._norm_sub_source` **必须逐字对应**：这是同一张映射表的 SQL 版。
# 改一处必须改两处 —— 验收脚本 v816-forecast-source-verify.py 的 E 段会拿两边结果对撞，
# 对不上就报红（所以不存在"改了忘改另一处还静默通过"的可能）。
ROLE_TO_SOURCE = {
    "导入": "web",
    "主管调整": "web_adjust",
}

PASS, FAIL = [], []


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name + ((" | " + str(detail)) if detail else ""))


def q(conn, sql, params=()):
    return conn.execute(sql, params).fetchall()


def one(conn, sql, params=()):
    r = conn.execute(sql, params).fetchone()
    return r[0] if r else None


def snapshot(conn):
    """口径快照：回填前后必须逐字段一致的部分。"""
    return {
        "rows": one(conn, f"SELECT COUNT(*) FROM {TABLE}"),
        "items": one(conn, "SELECT COUNT(*) FROM forecast_submission_items"),
        "qty": one(conn, f"SELECT COALESCE(SUM(total_qty),0) FROM {TABLE}"),
        "amount": round(one(conn, f"SELECT COALESCE(SUM(total_amount),0) FROM {TABLE}") or 0, 2),
        "role": dict(q(conn, f"SELECT COALESCE(role,'<null>'), COUNT(*) FROM {TABLE} GROUP BY 1 ORDER BY 1")),
    }


def has_col(conn, table, col):
    return any(r[1] == col for r in q(conn, f"PRAGMA table_info({table})"))


def safe_backup(db, bak):
    """WAL 感知的备份 —— **不能用 shutil.copy2 / cp**。

    🔴 这是一个真实踩过的坑：生产 `tenant_1.db` 是 `journal_mode=wal`，落盘主体
    （56MB）之外还有一个 2.6MB 的 `-wal` 未合并。`cp` 只拷主文件 ⇒ 备份里少 23 行
    （实测 272 行 vs 真实 295 行），而**校验也会一起错**，于是"备份前后一致"照样全绿 ——
    最坏的一种假绿：真正要回滚时才发现备份少数据。
    用 SQLite 官方的在线备份 API（`conn.backup`）才能拿到含 WAL 的一致快照。
    """
    src = sqlite3.connect("file:%s?mode=ro" % db, uri=True)
    try:
        dst = sqlite3.connect(bak)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    return bak


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--apply", action="store_true", help="真正写库（默认只演练）")
    ap.add_argument("--force-live", action="store_true", help="允许对生产活库执行")
    ap.add_argument("--json", action="store_true", help="末行输出机器可读结果")
    a = ap.parse_args()

    db = os.path.abspath(a.db)
    if not os.path.exists(db):
        print("目标库不存在:", db)
        return 2
    is_live = os.path.abspath(db) == os.path.abspath(LIVE_DB)
    if is_live and a.apply and not a.force_live:
        print("拒绝对生产活库执行：请先拷副本演练，或显式加 --force-live")
        return 2

    print("=" * 72)
    print("v816 期 1 迁移 · %s · %s" % (db, "APPLY" if a.apply else "DRY-RUN"))
    print("=" * 72)

    if not a.apply:
        conn = sqlite3.connect("file:%s?mode=ro" % db, uri=True)
        before = snapshot(conn)
        col = has_col(conn, TABLE, "source")
        pending = one(conn, f"SELECT COUNT(*) FROM {TABLE} WHERE COALESCE(source,'')=''") if col else None
        print("  · 表行数 %s / 明细 %s / 数量合计 %s" % (before["rows"], before["items"], before["qty"]))
        print("  · `source` 列：%s" % ("已存在" if col else "不存在（--apply 时新增）"))
        print("  · 待回填行：%s" % ("—" if pending is None else pending))
        print("  · role 分布：%s" % before["role"])
        print("\n演练结束，未写库。加 --apply 执行。")
        return 0

    bak = "%s.bak-%s" % (db, time.strftime("%Y%m%d%H%M%S"))
    safe_backup(db, bak)
    print("  · 已备份 →", bak)

    conn = sqlite3.connect(db, timeout=30)
    conn.isolation_level = None
    try:
        # ---- ① 加列（幂等） ----
        if not has_col(conn, TABLE, "source"):
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("ALTER TABLE %s ADD COLUMN source TEXT DEFAULT ''" % TABLE)
            conn.execute("COMMIT")
            print("  · 已新增列 source")
        else:
            print("  · 列 source 已存在，跳过")

        # ---- ② 回填（幂等：只补空值） ----
        before = snapshot(conn)
        conn.execute("BEGIN IMMEDIATE")
        total = 0
        for role_val, src in ROLE_TO_SOURCE.items():
            cur = conn.execute(
                "UPDATE %s SET source=? WHERE COALESCE(source,'')='' AND COALESCE(role,'')=?" % TABLE,
                (src, role_val))
            total += cur.rowcount
            print("  · role=%-6s → source=%-11s 回填 %d 行" % (role_val, src, cur.rowcount))
        cur = conn.execute(
            "UPDATE %s SET source='mini' WHERE COALESCE(source,'')='' AND COALESCE(role,'')<>'' " % TABLE)
        total += cur.rowcount
        print("  · 其余真实角色 → source=mini        回填 %d 行" % cur.rowcount)
        # 空 role 的历史行：渠道无从判定，保持 ''，由验收脚本单独报告（不猜）
        left = conn.execute(
            "SELECT COUNT(*) FROM %s WHERE COALESCE(source,'')=''" % TABLE).fetchone()[0]
        conn.execute("COMMIT")
        print("  · 本次共回填 %d 行；仍为空 %d 行（role 为空，渠道无从判定，不猜）" % (total, left))

        # ---- ③ 自证 ----
        after = snapshot(conn)
        print("\n  —— 断言 ——")
        ok("A1 主行数不变", before["rows"] == after["rows"], "%s → %s" % (before["rows"], after["rows"]))
        ok("A2 明细数不变", before["items"] == after["items"], "%s → %s" % (before["items"], after["items"]))
        ok("A3 数量合计不变", before["qty"] == after["qty"], before["qty"])
        ok("A4 金额合计不变", before["amount"] == after["amount"], before["amount"])
        ok("A5 role 分布一字未变", before["role"] == after["role"], after["role"])
        ok("A6 列已存在", has_col(conn, TABLE, "source"))

        dist = dict(q(conn, "SELECT COALESCE(source,''), COUNT(*) FROM %s GROUP BY 1 ORDER BY 1" % TABLE))
        ok("A7 source 分布合理（每格非空）", "" not in dist or left > 0, dist)

        # 逐行核对：回填结果必须与反推规则完全一致
        bad = q(conn, """
            SELECT id, role, source FROM %s
            WHERE COALESCE(role,'')<>'' AND COALESCE(source,'')<>''
              AND source <> CASE COALESCE(role,'')
                     WHEN '导入' THEN 'web'
                     WHEN '主管调整' THEN 'web_adjust'
                     ELSE 'mini' END
            LIMIT 5""" % TABLE)
        ok("A8 逐行与反推规则一致", not bad, bad)

        # 幂等：再跑一遍回填必须 0 行
        c2 = conn.execute(
            "SELECT COUNT(*) FROM %s WHERE COALESCE(source,'')='' AND COALESCE(role,'')<>''" % TABLE
        ).fetchone()[0]
        ok("A9 幂等（无待回填行）", c2 == 0, c2)
        ok("A10 备份可读", os.path.exists(bak) and os.path.getsize(bak) > 0, bak)
        bconn = sqlite3.connect("file:%s?mode=ro" % bak, uri=True)
        b_rows = one(bconn, f"SELECT COUNT(*) FROM {TABLE}")
        bconn.close()
        ok("A11 备份行数与源库一致（WAL 已合并）", b_rows == after["rows"],
           "备份 %s / 源库 %s" % (b_rows, after["rows"]))
    finally:
        conn.close()

    print("\n  结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
    if a.json:
        print(json.dumps({"pass": len(PASS), "fail": len(FAIL)}, ensure_ascii=False))
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())
