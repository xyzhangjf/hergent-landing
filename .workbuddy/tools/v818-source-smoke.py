#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v818 期 2 行为冒烟：证明「切读点后」三件要紧事没变。

1. **交叉表指纹不变** —— 这是上线零感知的关键。
   清理域常量从 `role IN ('导入','主管调整')` 换成 `source IN ('web','web_adjust')`，
   而 `forecast_matrix_rev` 用它算「内容指纹」。指纹一变，员工上线后第一次保存就会
   看到「刚被别人改过」，被迫重来。故必须逐期比 rev。

2. **summary 下发新增 source，且不破坏既有字段** ——
   前端/小程序要按 source 显示来源，契约字段必须在返回值里。

3. **save_matrix 清理域行为不变** —— 在事务里真跑一次「按常量删除 → 数残留 → ROLLBACK」，
   确认删掉的仍是同一批行。

用法：分别用旧/新源码各跑一次，比 rev；再用新源码跑 2/3 段。
"""
import argparse
import json
import os
import sqlite3
import sys

PASS, FAIL = [], []


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print("  %s %s%s" % ("PASS" if cond else "FAIL", name, ("  ← %s" % detail) if detail else ""))


def boot(src, dbdir):
    sys.path.insert(0, src)
    os.environ["ERP_DB_PATH"] = os.path.join(dbdir, "erp.db")
    import erp_db
    erp_db.set_tenant_context(1)
    return erp_db


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--dbdir", required=True)
    ap.add_argument("--mode", choices=["rev", "smoke"], required=True)
    ap.add_argument("--n", type=int, default=5)
    a = ap.parse_args()

    db = boot(a.src, a.dbdir)
    tdb = os.path.join(a.dbdir, "tenant_1.db")
    c = sqlite3.connect("file:%s?mode=ro" % tdb, uri=True)

    periods = c.execute(
        "SELECT id, order_start, order_end FROM forecast_periods ORDER BY id DESC LIMIT ?",
        (a.n,)).fetchall()

    if a.mode == "rev":
        # 只输出机器可解析的 rev 清单，供两次运行对比
        out = []
        for pid, s, e in periods:
            try:
                r = db.forecast_matrix_rev(pid, s, e)
                out.append({"pid": pid, "rev": r.get("rev", ""), "items": r.get("items", 0),
                            "extra": r.get("extra", 0), "hidden": r.get("hidden", 0)})
            except Exception as ex:
                out.append({"pid": pid, "err": str(ex)[:120]})
        print(json.dumps(out, ensure_ascii=False))
        return 0

    # ---------------- smoke ----------------
    print("\n[1] 交叉表指纹可算且非空")
    for pid, s, e in periods:
        r = db.forecast_matrix_rev(pid, s, e)
        ok("1.%s 指纹非空 pid=%s" % (pid, pid), bool(r.get("rev")), "rev=%s items=%s"
           % (str(r.get("rev"))[:12], r.get("items")))

    print("\n[2] summary 下发 source（前端/小程序契约）")
    for pid, s, e in periods[:2]:
        d = db.forecast_submission_summary(period_id=pid)
        det = d.get("rows") or []
        ok("2.%s summary 有返回 pid=%s" % (pid, pid), isinstance(d, dict) and bool(d), list(d)[:8])
        # 🔴 结构：rows[*]["sources"][*] = {role, source, store, ...}
        #    `source` 在**第二层**，只在 rows 顶层找会漏（第一版就写错了）。
        found_src = found_role = False
        n_src = 0

        def _walk(o, depth=0):
            nonlocal found_src, found_role, n_src
            if depth > 5:
                return
            if isinstance(o, dict):
                if "source" in o:
                    found_src = True
                    n_src += 1
                if "role" in o:
                    found_role = True
                for v in o.values():
                    _walk(v, depth + 1)
            elif isinstance(o, (list, tuple)):
                for v in o:
                    _walk(v, depth + 1)

        _walk(det)
        ok("2.%s sources 明细含 source 字段 pid=%s" % (pid, pid), found_src,
           "含 source 的条目 %d 个 / role 存在=%s" % (n_src, found_role))
        # 取值合法性：不能是空串或越界值（否则前端显示不出中文）
        vals = set()

        def _vals(o, depth=0):
            if depth > 5:
                return
            if isinstance(o, dict):
                if "source" in o:
                    vals.add(o["source"])
                for v in o.values():
                    _vals(v, depth + 1)
            elif isinstance(o, (list, tuple)):
                for v in o:
                    _vals(v, depth + 1)

        _vals(det)
        ok("2.%s source 取值合法 pid=%s" % (pid, pid),
           vals <= {"mini", "web", "web_adjust"} and bool(vals), sorted(vals))

    print("\n[3] save_matrix 清理域：真跑一次 DELETE 再 ROLLBACK")
    cw = sqlite3.connect(tdb, timeout=10)
    cw.isolation_level = None
    cw.execute("BEGIN")
    try:
        # 取一个本期有数据的期次，跑「按常量删除」看命中行数
        pid, s, e = periods[0]
        scope = db.FORECAST_IMPORT_SCOPE_SQL
        params = db.forecast_import_scope_params(pid, s, e)
        before = cw.execute("SELECT COUNT(*) FROM forecast_submissions").fetchone()[0]
        # 只删明细（不删主行，避免外键/孤儿干扰），数被波及的提交数
        hit = cw.execute(
            "SELECT COUNT(*) FROM forecast_submissions WHERE " + scope, params).fetchone()[0]
        expect = cw.execute(
            "SELECT COUNT(*) FROM forecast_submissions WHERE role IN ('导入','主管调整') "
            "AND " + db.forecast_period_scope_sql(), params).fetchone()[0]
        ok("3.1 清理域命中数与旧判据一致", hit == expect, "新=%d 旧=%d (pid=%s)" % (hit, expect, pid))
        # 实际删除明细，确认能删干净且不抛
        cw.execute(
            "DELETE FROM forecast_submission_items WHERE submission_id IN "
            "(SELECT id FROM forecast_submissions WHERE " + scope + ")", params)
        left = cw.execute(
            "SELECT COUNT(*) FROM forecast_submission_items WHERE submission_id IN "
            "(SELECT id FROM forecast_submissions WHERE " + scope + ")", params).fetchone()[0]
        ok("3.2 删除后作用域内明细清零", left == 0, "残留 %d 行" % left)
        after = cw.execute("SELECT COUNT(*) FROM forecast_submissions").fetchone()[0]
        ok("3.3 主行未被误删（清理只动明细）", after == before, "前 %d / 后 %d" % (before, after))
    finally:
        cw.execute("ROLLBACK")
        cw.close()

    print("\n[4] 渠道常量与判定函数自洽")
    ok("4.1 SUB_SOURCE_VALUES 定义完整",
       set(db.SUB_SOURCE_VALUES) >= {"mini", "web", "web_adjust"}, list(db.SUB_SOURCE_VALUES))
    ok("4.2 常量已切 source（不含 role）",
       "source" in db.FORECAST_IMPORT_SCOPE_SQL and "role" not in db.FORECAST_IMPORT_SCOPE_SQL,
       db.FORECAST_IMPORT_SCOPE_SQL[:80])
    ok("4.3 _norm_sub_source 反推正确",
       db._norm_sub_source("导入") == "web" and db._norm_sub_source("主管调整") == "web_adjust"
       and db._norm_sub_source("sales") == "mini" and db._norm_sub_source("") == "",
       [db._norm_sub_source(x) for x in ("导入", "主管调整", "sales", "")])

    print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
    for f in FAIL:
        print("  ✗", f)
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())
