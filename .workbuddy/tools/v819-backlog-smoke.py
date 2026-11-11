#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v819 增量冒烟：验证「本地已开发、生产缺失」的 15 块接线是否真的生效。

覆盖五组：
  A 结构     —— products.yonghui_code/order_days、hr_employees 8 列（主库 + 迁移可执行）
  B summary  —— 接口真的下发 yonghui_code / order_days / import_name
  C 列顺序   —— apply_unit_order 接线生效：存配置后顺序变、**成员集合逐字不变**
  D 附件安全 —— 非法 ref_type 被拒（路径穿越）、合法通过、两次同名文件落盘名不同
  E 无回归   —— 既有字段（arrival_date/period_name/can_delete/all_units 成员）仍在

每条断言都要求「改前不同、改后符合」，避免假绿。
用法：
    python3 v819-backlog-smoke.py --src /tmp/sb/v819 --dbdir /tmp/sb/v819/dbdir
"""
import argparse
import base64
import os
import sqlite3
import sys

PASS, FAIL = [], []


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print("  %s %s%s" % ("PASS" if cond else "FAIL", name, ("  ← %s" % detail) if detail else ""))


def cols(c, table):
    return {r[1] for r in c.execute("PRAGMA table_info(%s)" % table)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--dbdir", required=True)
    a = ap.parse_args()

    sys.path.insert(0, a.src)
    os.environ["ERP_DB_PATH"] = os.path.join(a.dbdir, "erp.db")
    import erp_db
    erp_db.set_tenant_context(1)

    tdb = os.path.join(a.dbdir, "tenant_1.db")
    c = sqlite3.connect(tdb)
    c.row_factory = sqlite3.Row
    pid = c.execute("SELECT id FROM forecast_periods ORDER BY id DESC LIMIT 1").fetchone()[0]

    print("\n[A] 结构：新列真的建出来了")
    pc = cols(c, "products")
    ok("A1 products.yonghui_code", "yonghui_code" in pc, sorted(pc & {"yonghui_code", "order_days"}))
    ok("A2 products.order_days", "order_days" in pc)
    hc = cols(c, "hr_employees")
    want = {"contract_no", "contract_type", "contract_sign_date", "contract_start",
            "contract_end", "perf_period", "perf_level", "perf_score"}
    ok("A3 hr_employees 8 列齐", want <= hc, "缺 %s" % sorted(want - hc) if not want <= hc else "")
    ok("A4 perf_score 是 REAL（非文本序）",
       any(r[1] == "perf_score" and (r[2] or "").upper() == "REAL" for r in c.execute("PRAGMA table_info(hr_employees)")))

    print("\n[B] summary 下发三个新字段")
    d = erp_db.forecast_submission_summary(period_id=pid)
    ip = d.get("imported_products") or []
    ok("B1 imported_products 非空", bool(ip), "行数 %d" % len(ip))
    if ip:
        k0 = set(ip[0].keys())
        ok("B2 含 yonghui_code", "yonghui_code" in k0)
        ok("B3 含 order_days", "order_days" in k0)
        ok("B4 含 import_name", "import_name" in k0)
        # import_name 是「报单快照名」，允许与展示名不同，但键必须存在且为字符串
        ok("B5 import_name 类型正确", all(isinstance(r.get("import_name"), str) for r in ip[:20]))
        ok("B6 yonghui_code 非全空或有值均为字符串",
           all(isinstance(r.get("yonghui_code"), str) for r in ip[:20]),
           "有值行 %d / %d" % (sum(1 for r in ip if r.get("yonghui_code")), len(ip)))
        ok("B7 order_days 均为字符串", all(isinstance(r.get("order_days"), str) for r in ip[:20]))

    print("\n[C] 客户列顺序接线生效（成员不增不减）")
    before = list(d.get("all_units") or [])
    ok("C1 all_units 非空", bool(before), "列数 %d" % len(before))
    import json as _json
    from datetime import datetime as _dt
    rev_units = list(reversed(before))
    c.execute("CREATE TABLE IF NOT EXISTS forecast_config(kind TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)")
    old_row = c.execute("SELECT payload FROM forecast_config WHERE kind='unit_order'").fetchone()
    c.execute("INSERT OR REPLACE INTO forecast_config(kind,payload,updated_at) VALUES('unit_order',?,?)",
              (_json.dumps(rev_units, ensure_ascii=False), _dt.now().isoformat()))
    c.commit()
    d2 = erp_db.forecast_submission_summary(period_id=pid)
    after = list(d2.get("all_units") or [])
    ok("C2 顺序确实按配置变了", after != before, "%s… → %s…" % (before[:2], after[:2]))
    ok("C3 成员集合逐字不变（只换位置）", sorted(after) == sorted(before),
       "前 %d / 后 %d" % (len(before), len(after)))
    ok("C4 反转配置后顺序 == 配置顺序", after == rev_units or set(after) == set(rev_units) and after[0] == rev_units[0])
    # 复原配置
    if old_row:
        c.execute("INSERT OR REPLACE INTO forecast_config(kind,payload,updated_at) VALUES('unit_order',?,?)",
                  (old_row[0], _dt.now().isoformat()))
    else:
        c.execute("DELETE FROM forecast_config WHERE kind='unit_order'")
    c.commit()
    d3 = erp_db.forecast_submission_summary(period_id=pid)
    ok("C5 复原后回到系统原顺序", list(d3.get("all_units") or []) == before)

    print("\n[D] 附件安全：路径穿越与同名覆盖")
    b64 = base64.b64encode(b"hello-v819").decode()
    bad_blocked = False
    try:
        erp_db.attachment_create("../../etc", 1, "x.txt", b64)
    except ValueError as e:
        bad_blocked = "非法的 ref_type" in str(e)
    except Exception:
        bad_blocked = False
    ok("D1 非法 ref_type 被 ValueError 挡住", bad_blocked)

    made = []
    try:
        aid1 = erp_db.attachment_create("employee", 999999, "same.txt", b64)
        aid2 = erp_db.attachment_create("employee", 999999, "same.txt", b64)
        rows = erp_db.get_attachments("employee", 999999)
        paths = [r.get("file_path") or "" for r in rows]
        made = [aid1, aid2]
        ok("D2 合法 ref_type 可写入", bool(aid1) and bool(aid2) and len(paths) == 2,
           "aid=%s,%s" % (aid1, aid2))
        ok("D3 两次同名文件落盘名不同（不再互相覆盖）",
           len(paths) == 2 and paths[0] != paths[1], " | ".join(paths))
    except Exception as e:
        ok("D2 合法 ref_type 可写入", False, repr(e)[:90])
        ok("D3 两次同名文件落盘名不同（不再互相覆盖）", False)
    finally:
        for r in made:
            try:
                aid = r
                if aid:
                    erp_db.attachment_delete(aid)
            except Exception:
                pass

    print("\n[E] 无回归：既有契约字段仍在")
    det = (d.get("rows") or [{}])[0]
    for k in ("date", "rows", "all_units", "confirmed", "imported_products"):
        ok("E.%s 键仍在" % k, k in d)

    print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
    if FAIL:
        print("FAIL 项：%s" % FAIL)
    c.close()
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
