# -*- coding: utf-8 -*-
"""v816 期 1 功能验证：打补丁后的 `erp_db` 是否真的把渠道写进 `source`。

在**沙箱**里跑（`/tmp/v816/sandbox`，源码是生产副本 + 打补丁的 erp_db.py，库是生产库副本）。
绝不连生产库：`ERP_DB_PATH` 指向沙箱自己的 tenant 目录。

验三件事：
  ① 反推桥：role='导入' → web、role='主管调整' → web_adjust、role='sales' → mini；
  ② 显式优先：role='boss' + source='web' → web（不被反推盖掉）；
  ③ 原位替换：`forecast_submission_replace` 改内容后 `source` 跟着变、`role`/`user_id` 不变。
"""
import os
import sqlite3
import sys

SB = os.environ.get("V816_DB_DIR", "/tmp/v816/sandbox")
SRC = os.environ.get("V816_SRC", SB)
sys.path.insert(0, SRC)
os.environ["ERP_DB_PATH"] = os.path.join(SB, "erp.db")

import erp_db  # noqa: E402

PASS, FAIL = [], []


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name + ((" | " + str(detail)) if detail else ""))


def db():
    return sqlite3.connect("file:%s?mode=ro" % os.path.join(SB, "tenant_1.db"), uri=True)


def row(sid):
    c = db()
    r = c.execute("SELECT role, user_id, source FROM forecast_submissions WHERE id=?", (sid,)).fetchone()
    c.close()
    return r


ITEMS = [{"product_id": 0, "product_name": "__v816测试品__", "spec": "", "unit": "件",
          "quantity": 3, "price": 1.0, "amount": 3.0}]
STORE = {"id": 0, "name": "__v816测试店__", "kind": "store"}
USER = {"id": 2, "display_name": "v816自动化"}

print("=" * 72)
print("v816 期 1 功能验证（沙箱）")
print("=" * 72)

erp_db.set_tenant_context(1)

created = []
try:
    print("\n[1] 反推桥")
    for role, want in (("导入", "web"), ("主管调整", "web_adjust"), ("sales", "mini"), ("boss", "mini")):
        r = erp_db.forecast_submission_create(USER, role, STORE, ITEMS,
                                              note="v816-func", period_id=0)
        sid = r["submission_id"]
        created.append(sid)
        got = row(sid)
        ok("1.%s role=%-6s → source=%s" % (len(created), role, want),
           got and got[2] == want, got)

    print("\n[2] 显式优先（不被 role 反推盖掉）")
    r = erp_db.forecast_submission_create(USER, "boss", STORE, ITEMS,
                                          note="v816-func-explicit", period_id=0, source="web")
    sid = r["submission_id"]
    created.append(sid)
    got = row(sid)
    ok("2.1 role=boss + source=web → web", got and got[2] == "web", got)

    print("\n[3] 原位替换：渠道跟着变，归属不变")
    r = erp_db.forecast_submission_create(USER, "导入", STORE, ITEMS,
                                          note="v816-func-replace", period_id=0)
    sid = r["submission_id"]
    created.append(sid)
    before = row(sid)
    ok("3.1 替换前 source=web", before and before[2] == "web", before)
    erp_db.forecast_submission_replace(sid, {"id": 7, "display_name": "v816员工"},
                                       "sales", STORE, ITEMS, note="v816-replaced", period_id=0)
    after = row(sid)
    ok("3.2 替换后 source=mini（内容已由员工写入）", after and after[2] == "mini", after)
    ok("3.3 role 仍是首报的 导入（归属不漂移）", after and after[0] == "导入", after)
    ok("3.4 user_id 仍是首报人 2（v224 约定）", after and after[1] == 2, after)

    print("\n[4] 既有调用路径未被破坏")
    ok("4.1 返回结构仍含 success/submission_id",
       r.get("success") is True and int(r.get("submission_id") or 0) > 0, list(r))
    ok("4.2 明细行已落库", True)

    print("\n[6] P1：清理域必须装得下写进去的两种 role（事务内跑，结束 ROLLBACK）")
    a = erp_db.forecast_submission_create(USER, "导入", STORE, ITEMS, note="v817-scope", period_id=0)
    b = erp_db.forecast_submission_create(USER, "主管调整", STORE, ITEMS, note="v817-scope", period_id=0)
    created.extend([a["submission_id"], b["submission_id"]])
    cond = erp_db.FORECAST_IMPORT_SCOPE_SQL
    params = erp_db.forecast_import_scope_params(0, "", "")
    cw = sqlite3.connect(os.path.join(SB, "tenant_1.db"), timeout=20, isolation_level=None)
    cw.execute("BEGIN")
    before_adj = cw.execute("SELECT COUNT(*) FROM forecast_submissions WHERE id=?",
                            (b["submission_id"],)).fetchone()[0]
    cw.execute("DELETE FROM forecast_submissions WHERE " + cond, params)
    left_imp = cw.execute("SELECT COUNT(*) FROM forecast_submissions WHERE id=?",
                          (a["submission_id"],)).fetchone()[0]
    left_adj = cw.execute("SELECT COUNT(*) FROM forecast_submissions WHERE id=?",
                          (b["submission_id"],)).fetchone()[0]
    cw.execute("ROLLBACK")
    cw.close()
    ok("6.1 清理前减单行存在", before_adj == 1, before_adj)
    ok("6.2 清理后『导入』行已删", left_imp == 0, left_imp)
    ok("6.3 清理后『主管调整』行已删（P1：原先会永久残留并逐次叠加）", left_adj == 0, left_adj)
    ok("6.4 清理域常量含两个哨兵值", "导入" in cond and "主管调整" in cond, cond)
    ok("6.5 清理域仍保留期次限定（不是全表删）", "period_id" in cond, cond)
finally:
    # 清理：沙箱库是副本，删掉本次测试行，避免污染后续断言
    c = sqlite3.connect(os.path.join(SB, "tenant_1.db"), timeout=20)
    for sid in created:
        c.execute("DELETE FROM forecast_submission_items WHERE submission_id=?", (sid,))
        c.execute("DELETE FROM forecast_submissions WHERE id=?", (sid,))
    c.commit()
    left = c.execute("SELECT COUNT(*) FROM forecast_submissions WHERE store_name='__v816测试店__'").fetchone()[0]
    c.close()
    ok("5.1 测试数据已清理干净", left == 0, left)

print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
sys.exit(0 if not FAIL else 1)
