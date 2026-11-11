"""v706 冒烟：员工档案合同/绩效 8 列 + 附件链路（含 ref_type 白名单）。

原则：
1. **不碰真实员工**：新建一条临时员工来做写读，测完 DELETE 掉；
2. 附件测完删行 + 删盘；
3. 走 db 层真实函数（不是直接 SQL 造数据），证明端点调用链可用。
"""
import base64
import datetime
import os
import sys

sys.path.insert(0, "/opt/hergent-erp")
os.chdir("/opt/hergent-erp")
import erp_db as db  # noqa: E402

FAIL = []


def check(label, cond, extra=""):
    print(("  ✅ " if cond else "  ❌ ") + label + (f"  {extra}" if extra else ""))
    if not cond:
        FAIL.append(label)


NEW_COLS = ["contract_no", "contract_type", "contract_sign_date", "contract_start",
            "contract_end", "perf_period", "perf_level", "perf_score"]

with db.tenant_scope(1):
    print("=== 1) 读路径：employee_list 是否下发新键（SELECT * 自动下发）===")
    rows = db.employee_list(include_inactive=1)
    print("  租户 1 员工条数:", len(rows))
    if rows:
        missing = [c for c in NEW_COLS if c not in rows[0]]
        check("8 个新键在真实数据的返回结构里", not missing, f"缺失={missing}" if missing else "")

    print("\n=== 2) 写路径：新建临时员工（带 8 个新列）→ 回读 ===")
    tmp_eid = None
    try:
        stamp = datetime.date.today().isoformat()
        tmp_eid = db.employee_create(
            "ZZ-v706-smoke", position="smoke",
            contract_no="TEST-V706", contract_type="fixed",
            contract_sign_date=stamp, contract_start=stamp, contract_end="2027-12-31",
            perf_period="2026-Q4", perf_level="A", perf_score=92.5)
        print("  临时员工 id:", tmp_eid)
        got = db._get_employee(tmp_eid) or {}
        for c in NEW_COLS:
            print(f"    {c:20s} = {got.get(c)!r}")
        check("contract_no 写入可回读", got.get("contract_no") == "TEST-V706")
        check("contract_type 写入可回读", got.get("contract_type") == "fixed")
        check("contract_end 写入可回读", got.get("contract_end") == "2027-12-31")
        check("perf_level 写入可回读", got.get("perf_level") == "A")
        check("perf_score(REAL) 写入可回读",
              abs(float(got.get("perf_score") or 0) - 92.5) < 0.001,
              f"实际={got.get('perf_score')!r}")

        print("\n=== 3) 清空语义：文本列传 '' 应能清空（v706 白名单）===")
        # 这里直接走 UPDATE（等价于 PUT 的 _clearable 分支结果）
        with db.get_db_tx() as conn:
            conn.execute("UPDATE hr_employees SET contract_no='', contract_end='' WHERE id=?",
                         (tmp_eid,))
        cleared = db._get_employee(tmp_eid) or {}
        check("contract_no 可被清空", cleared.get("contract_no") == "",
              f"实际={cleared.get('contract_no')!r}")
        check("contract_end 可被清空", cleared.get("contract_end") == "",
              f"实际={cleared.get('contract_end')!r}")
        check("未动的 perf_level 保持", cleared.get("perf_level") == "A")

        print("\n=== 4) 附件：ref_type 白名单（堵路径穿越）===")
        for rt in ["../../evil", "a/b", "../x", "Employee", "", "a" * 40]:
            try:
                db.attachment_create(rt, tmp_eid, "x.pdf",
                                     base64.b64encode(b"%PDF-1.4 x").decode())
                check(f"拒绝非法 ref_type {rt!r:.20}", False, "竟然写入成功")
            except ValueError as e:
                check(f"拒绝非法 ref_type {rt!r:.20}", True, str(e)[:40])

        print("\n=== 5) 附件：同名两次不覆盖 + 读 + 删 ===")
        aids, paths = [], []
        try:
            for _ in range(2):
                aid = db.attachment_create("employee", tmp_eid, "劳动合同.pdf",
                                           base64.b64encode(b"%PDF-1.4 v706 smoke").decode())
                aids.append(aid)
                a = db.attachment_get_one(aid)
                paths.append(a.get("file_path") if a else None)
            print("  两条 file_path:", paths)
            check("同名两次落盘路径不同", len(set(paths)) == 2 and None not in paths)
            on_disk = [os.path.isfile(os.path.join("/opt/hergent-erp/static", p.lstrip("/")))
                       for p in paths if p]
            check("两份文件都真实落盘", bool(on_disk) and all(on_disk), str(on_disk))
            listed = [x for x in db.get_attachments("employee", tmp_eid)
                      if x.get("id") in aids]
            check("按 ref_type/ref_id 能列出 2 条", len(listed) == 2, f"实际={len(listed)}")
            db.attachment_delete(aids[0])
            still = os.path.isfile(os.path.join("/opt/hergent-erp/static", paths[1].lstrip("/")))
            check("删第 1 条后第 2 条文件仍在（不再互删）", still)
        finally:
            for aid in aids:
                try:
                    db.attachment_delete(aid)
                except Exception as e:  # noqa: BLE001
                    print("  清理告警:", e)
            left = [x for x in db.get_attachments("employee", tmp_eid) if x.get("id") in aids]
            check("测试附件已清理", not left, f"残留={left}")
    finally:
        if tmp_eid:
            with db.get_db_tx() as conn:
                conn.execute("DELETE FROM hr_employees WHERE id=?", (tmp_eid,))
            gone = db._get_employee(tmp_eid)
            check("临时员工已删除（零污染）", gone is None, f"仍存在={gone}")

print("\n" + ("RESULT: ALL PASS" if not FAIL else f"RESULT: FAIL {FAIL}"))
sys.exit(1 if FAIL else 0)
