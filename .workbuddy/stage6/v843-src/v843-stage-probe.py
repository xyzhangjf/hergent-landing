#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v843 staging 全链路探针：差额负数放行 / 小程序仍禁负 / 落库与汇总。

跑法（在 /tmp/v843-stage 下，用 staging 的代码 + staging 的 DB 副本）：
    runuser -u hergent -- python3 v843-stage-probe.py

为什么必须跑真身函数而不是「读一遍代码觉得对」：
  · 门禁（violations_for_matrix）与写库（save_matrix 的 v741 段）是**两道独立闸**，
    只改前者不验证后者，会得到「保存成功但数没进去」；
  · 汇总（forecast_submission_summary）不按 source 过滤是**推断**，必须实测 -
    否则减单可能根本不进合计（用户看到 20 而不是 15，比报错更难发现）；
  · 「下一次保存会不会把上次的 -5 再叠一次」只有连存两次才知道（幂等性是本改动的头号风险）。
"""
import os
import sys

STAGE = "/tmp/v843-stage"
os.environ["ERP_DB_PATH"] = os.path.join(STAGE, "erp.db")
sys.path.insert(0, STAGE)

import db.connection as dbc                                    # noqa: E402
dbc.set_tenant_context(1)                                      # tenant_1

import db.queries.forecast_rules as fr                         # noqa: E402
import erp_db as edb                                           # noqa: E402

PID, CUST, OD = 45, "刘小顶", "2026-11-09"
PROD = "蒙牛红枣酸牛奶1000g*10桶（福宝下单）"

OK, FAIL = [], []


def check(name, cond, detail=""):
    (OK if cond else FAIL).append(name)
    print(("  ✅ " if cond else "  ❌ ") + name + (("  " + str(detail)) if detail else ""))


def viol_matrix(qty):
    return fr.violations_for_matrix([{"product_name": "测试品", "qty_by_unit": {CUST: qty}}], [CUST])


def cust_qty(pid, cust, prod):
    """该客户该商品的**用户可见合计**（走真身 summary，不自己写 SQL 聚合）。"""
    res = edb.forecast_submission_summary(period_id=pid)
    tot = 0
    for row in res.get("rows") or []:
        if row.get("product_name") != prod:
            continue
        for s in row.get("sources") or []:
            if (s.get("store") or "") == cust:
                tot += s.get("qty") or 0
    return tot


def save_like_matrix(adj_qty, uid=1):
    """复刻 save_matrix 的写入段：按 scope 清理 → 建导入单 →（差额为负时）建主管调整单。

    ⚠️ 正负是**两条路**（与 save_matrix 的 `if qty < 0: adj_items.append` 逐字一致）：
       ≥0 进 `items`（导入行，代表「我这边填了多少」），<0 才单独成「主管调整」单。
       探针一开始把正差额也塞进主管调整单，B7 因此误报 —— 是探针错了，不是代码错了。
    """
    with dbc.get_db() as conn:
        cond = edb.FORECAST_IMPORT_SCOPE_SQL
        p = edb.forecast_import_scope_params(PID, OD, "2026-11-10")
        conn.execute(
            "DELETE FROM forecast_submission_items WHERE submission_id IN "
            "(SELECT id FROM forecast_submissions WHERE " + cond + ")", p)
        conn.execute("DELETE FROM forecast_submissions WHERE " + cond, p)
        cobj = {"id": 0, "name": CUST, "kind": "store"}
        items = [{"product_id": 0, "product_name": "__列占位__", "spec": "", "unit": "件",
                  "quantity": 0, "price": 0.0, "amount": 0.0}]
        adj_items = []
        if adj_qty > 0:
            items.append({"product_id": 0, "product_name": PROD, "spec": "", "unit": "桶",
                          "quantity": adj_qty, "price": 0.0, "amount": 0.0})
        elif adj_qty < 0:
            adj_items.append({"product_id": 0, "product_name": PROD, "spec": "", "unit": "桶",
                              "quantity": adj_qty, "price": 0.0, "amount": 0.0})
        edb.forecast_submission_create(
            {"id": uid}, "导入", cobj, items,
            note="交叉表编辑保存", order_date=OD, period_id=PID, db_conn=conn)
        if adj_items:
            edb.forecast_submission_create(
                {"id": uid}, "主管调整", cobj, adj_items,
                note="主管减单（交叉表合计下调）", order_date=OD,
                period_id=PID, db_conn=conn)
        conn.commit()


print("=" * 70)
print("A. 判据层：符号开关只对矩阵生效")
print("=" * 70)
check("A1 矩阵差额 -5 不再报错", viol_matrix(-5) == [], viol_matrix(-5))
check("A2 矩阵差额 15 照常通过", viol_matrix(15) == [])
check("A3 小程序绝对值 -5 仍判 neg",
      [v["kind"] for v in fr.violations_for_items([{"product_name": "X", "quantity": -5}])] == ["neg"])
check("A4 normalize_qty('-5') 默认仍 neg", fr.normalize_qty("-5") == (None, "neg"))
check("A5 normalize_qty('-5', allow_negative=True) = -5",
      fr.normalize_qty("-5", allow_negative=True) == (-5, None))
check("A6 U+2212「−5」也认负（旧 lstrip 写法在此静默丢数）",
      fr.normalize_qty("\u22125", allow_negative=True) == (-5, None))
check("A7 只放符号：-5.5 仍判 int", fr.normalize_qty("-5.5", allow_negative=True) == (None, "int"))
check("A8 只放符号：-5箱 仍判 num", fr.normalize_qty("-5\u7bb1", allow_negative=True) == (None, "num"))
check("A9 上限不变：999999999 仍判 over",
      [v["kind"] for v in fr.violations_for_matrix(
          [{"product_name": "X", "qty_by_unit": {CUST: 999999999}}], [CUST])] == ["over"])
check("A10 纯减单行不因缺名字报 name（负不算「该行有数量」）",
      fr.violations_for_matrix([{"product_name": "", "qty_by_unit": {CUST: -5}}], [CUST]) == [])

# 反向证明：改前的生产版本对 -5 是报错的 —— 证明「变绿的正是这一处改动」
try:
    import importlib.util as _iu
    _spec = _iu.spec_from_file_location(
        "fr_baseline", os.path.join(STAGE, "forecast_rules_baseline.py"))
    _base = _iu.module_from_spec(_spec)
    _spec.loader.exec_module(_base)
    base_v = _base.violations_for_matrix(
        [{"product_name": "X", "qty_by_unit": {CUST: -5}}], [CUST])
    check("A11 反向：改前版本对 -5 报 neg（本次改动就是这处）",
          [v["kind"] for v in base_v] == ["neg"], base_v)
except Exception as e:                                          # noqa: BLE001
    check("A11 反向基线模块可加载", False, repr(e))

print()
print("=" * 70)
print("B. 落库 + 汇总：门店报 20，主管填 15（差额 -5）")
print("=" * 70)
before = cust_qty(PID, CUST, PROD)
check("B1 改前该格合计 = 20", before == 20, before)

save_like_matrix(-5)
after1 = cust_qty(PID, CUST, PROD)
check("B2 保存后合计 = 15（= 主管填的值）", after1 == 15, after1)

with dbc.get_db() as conn:
    adj = conn.execute(
        "SELECT source, role, COUNT(*) FROM forecast_submissions WHERE period_id=? "
        "AND store_name=? AND role='主管调整' GROUP BY source, role", (PID, CUST)).fetchall()
check("B3 减单落成 role='主管调整' 且 source='web_adjust'",
      len(adj) == 1 and adj[0][0] == "web_adjust" and adj[0][1] == "主管调整", [tuple(x) for x in adj])
with dbc.get_db() as conn:
    mini = conn.execute(
        "SELECT s.id, i.quantity FROM forecast_submissions s "
        "JOIN forecast_submission_items i ON i.submission_id=s.id "
        "WHERE s.period_id=? AND s.store_name=? AND s.source='mini' AND i.product_name=?",
        (PID, CUST, PROD)).fetchall()
check("B4 门店自报原行分毫未动（仍 1 行 / 20）",
      len(mini) == 1 and mini[0][1] == 20, [tuple(x) for x in mini])

# 🔴 头号风险：再存一次会不会把 -5 叠加成 -10
save_like_matrix(-5)
after2 = cust_qty(PID, CUST, PROD)
check("B5 连存两次仍 = 15（减单不叠加，scope 清干净）", after2 == 15, after2)

# 主管改主意填 18 ⇒ 差额 -2 ⇒ 合计 18
save_like_matrix(-2)
after3 = cust_qty(PID, CUST, PROD)
check("B6 改成 18（差额 -2）后合计 = 18", after3 == 18, after3)

# 主管改回加量：门店 20，填 25 ⇒ 差额 +5 ⇒ 合计 25，且不该再有减单行
save_like_matrix(5)
after4 = cust_qty(PID, CUST, PROD)
with dbc.get_db() as conn:
    n_adj = conn.execute(
        "SELECT COUNT(*) FROM forecast_submissions WHERE period_id=? AND store_name=? "
        "AND role='主管调整'", (PID, CUST)).fetchone()[0]
check("B7 改回加量后合计 = 25 且减单行清零", after4 == 25 and n_adj == 0, (after4, n_adj))

print()
print("=" * 70)
print("结论：%d 项通过，%d 项失败" % (len(OK), len(FAIL)))
if FAIL:
    print("失败项：" + " / ".join(FAIL))
print("=" * 70)
sys.exit(1 if FAIL else 0)
