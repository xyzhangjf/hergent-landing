#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v818 期 2 等价性回归：证明「读点从 role 切到 source」是**行为零变化**。

证明方式（不靠读代码猜，靠同库同数据跑两套条件比 id 集合）：
  对每一组 (旧条件, 新条件)，在**同一个库**上分别取 id 集合，对称差必须为 0 行。
  分别在多个作用域上跑：全表 / 每个期次 / 近7天 / 近30天 / 随机日期窗口。

  为什么必须多作用域：判据散落在不同业务里，作用域各不相同
  （副驾用日期窗口、催单用期次双口径、交叉表用 order_date 范围）。
  只验全表会漏掉「在某个窗口里恰好相等」的假绿。

另外两段是「证明断言真的能抓错」：
  D 段 NULL 语义专项 —— 造 role/source 为 NULL 的临时行，验证两套条件判定一致；
  E 段 反向自证 —— 故意把一行的 source 改错，断言必须检出差异（否则说明比较无效）。

全程只读：D/E 段在事务里 INSERT 后 ROLLBACK，不落盘。
"""
import argparse
import os
import random
import sqlite3
import sys

PASS, FAIL = [], []


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print("  %s %s%s" % ("PASS" if cond else "FAIL", name, ("  ← %s" % detail) if detail else ""))


def ids(c, sql, params=()):
    return {r[0] for r in c.execute(sql, params)}


def symdiff(c, sql_a, sql_b, params=()):
    A, B = ids(c, sql_a, params), ids(c, sql_b, params)
    return A - B, B - A


def cmp_pair(c, label, old_sql, new_sql, params=(), allow_diff_reason=""):
    a, b = symdiff(c, old_sql, new_sql, params)
    n = len(a) + len(b)
    ok(label, n == 0, ("差异 %d 行（旧独有 %d / 新独有 %d）%s" % (n, len(a), len(b), allow_diff_reason)).strip() if n else "")
    if n:
        smp = list(a)[:5] + list(b)[:5]
        print("       样本 id:", smp)
    return n


# ---- 4 组判据（与实际代码逐字对应）----
PAIRS = [
    # ① erp_db.py::FORECAST_IMPORT_SCOPE_SQL（清理域 + 内容指纹）
    ("① 清理域/指纹  role IN(导入,主管调整)  vs  source IN(web,web_adjust)",
     "SELECT id FROM forecast_submissions WHERE role IN ('导入','主管调整')",
     "SELECT id FROM forecast_submissions WHERE source IN ('web','web_adjust')"),
    # ② 催单/副驾：role!='导入'  vs  source='mini'   —— NULL 两套都排除
    ("② 催单/副驾    role!='导入'           vs  source='mini'",
     "SELECT id FROM forecast_submissions WHERE role!='导入'",
     "SELECT id FROM forecast_submissions WHERE source='mini'"),
    # ③ 交叉表读回 / Excel 导入清理：role='导入'  vs  source='web'
    ("③ 交叉表/导入  role='导入'            vs  source='web'",
     "SELECT id FROM forecast_submissions WHERE role='导入'",
     "SELECT id FROM forecast_submissions WHERE source='web'"),
    # ④ 应报/已报统计：role IS NULL OR role<>'导入'  vs  COALESCE(source,'') NOT IN (...)
    #    ⚠️ 与 ② 的 NULL 语义**刻意不同**（这里 NULL 算已报），两处本来就互不一致，本期不统一
    ("④ 应报/已报    role IS NULL OR <>导入 vs  COALESCE(source,'') NOT IN(web,web_adjust)",
     "SELECT id FROM forecast_submissions WHERE (role IS NULL OR role <> '导入')",
     "SELECT id FROM forecast_submissions WHERE COALESCE(source,'') NOT IN ('web','web_adjust')"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--sample-periods", type=int, default=5, help="抽查期次个数（0=全部）")
    a = ap.parse_args()
    if not os.path.exists(a.db):
        print("库不存在：", a.db)
        return 2

    c = sqlite3.connect("file:%s?mode=ro" % a.db, uri=True)

    # ================= A 结构前提 =================
    print("\n[A] 结构前提（source 已就绪且取值合法）")
    cols = {r[1]: r for r in c.execute("PRAGMA table_info(forecast_submissions)")}
    ok("A1 source 列存在", "source" in cols, ("source %s / 共 %d 列" % (cols["source"][1:] if "source" in cols else "-", len(cols))))
    total = c.execute("SELECT COUNT(*) FROM forecast_submissions").fetchone()[0]
    n_null = c.execute("SELECT COUNT(*) FROM forecast_submissions WHERE source IS NULL").fetchone()[0]
    ok("A2 source 无 NULL（DEFAULT '' 保证）", n_null == 0, "NULL=%d / 共 %d" % (n_null, total))
    badval = c.execute(
        "SELECT COUNT(*) FROM forecast_submissions WHERE COALESCE(source,'') NOT IN ('mini','web','web_adjust','')"
    ).fetchone()[0]
    ok("A3 source 取值在合法域内", badval == 0, "越界 %d 行" % badval)
    empty = c.execute("SELECT COUNT(*) FROM forecast_submissions WHERE COALESCE(source,'')=''").fetchone()[0]
    ok("A4 无空渠道行（回填完整）", empty == 0, "空 %d / 共 %d" % (empty, total))

    # ================= B 错位检测 =================
    print("\n[B] role 与 source 是否错位（错位=期 2 会改变口径的行）")
    mis1 = c.execute(
        "SELECT COUNT(*) FROM forecast_submissions "
        "WHERE role='导入' AND COALESCE(source,'') NOT IN ('web','web_adjust')").fetchone()[0]
    mis2 = c.execute(
        "SELECT COUNT(*) FROM forecast_submissions "
        "WHERE COALESCE(role,'')<>'导入' AND COALESCE(source,'') IN ('web','web_adjust')").fetchone()[0]
    ok("B1 role=导入 ⇒ source∈(web,web_adjust)", mis1 == 0, "错位 %d 行" % mis1)
    ok("B2 role≠导入 ⇒ source=mini", mis2 == 0, "错位 %d 行" % mis2)
    if mis1 or mis2:
        print("       ⚠️ 存在错位行 ⇒ 期 2 上线会改变这些行的归属，必须先与用户确认。")
        for r in c.execute(
            "SELECT id, role, source, store_name FROM forecast_submissions "
            "WHERE (role='导入' AND COALESCE(source,'') NOT IN ('web','web_adjust')) "
            "   OR (COALESCE(role,'')<>'导入' AND COALESCE(source,'') IN ('web','web_adjust')) LIMIT 10"):
            print("        ", r)

    # ================= C 判据等价性（多作用域） =================
    print("\n[C] 判据等价性（新旧条件 id 集合必须逐条相等）")
    print("  --- C0 全表 ---")
    for label, old_sql, new_sql in PAIRS:
        cmp_pair(c, "C0 " + label, old_sql, new_sql)

    # 期次作用域
    periods = [r[0] for r in c.execute(
        "SELECT id FROM forecast_periods ORDER BY id DESC").fetchall()]
    if a.sample_periods and len(periods) > a.sample_periods:
        periods = periods[:a.sample_periods]
    print("  --- C1 期次作用域（%d 个期次）---" % len(periods))
    for pid in periods:
        for k, (label, old_sql, new_sql) in enumerate(PAIRS, 1):
            cmp_pair(c, "C1 pid=%-3s P%d" % (pid, k),
                     old_sql + " AND period_id=?", new_sql + " AND period_id=?",
                     params=(pid,))

    # 日期窗口作用域（副驾近7天、催单近30天）
    print("  --- C2 日期窗口作用域 ---")
    win = [("近7天", "date('now','localtime','-6 days')"),
           ("近30天", "date('now','localtime','-30 days')"),
           ("全部历史", "date('1900-01-01')")]
    for wname, wexpr in win:
        for k, (label, old_sql, new_sql) in enumerate(PAIRS, 1):
            cmp_pair(c, "C2 %-6s P%d" % (wname, k),
                     old_sql + " AND order_date >= " + wexpr,
                     new_sql + " AND order_date >= " + wexpr)

    # 随机日期区间（模拟交叉表 start~end）
    print("  --- C3 随机日期区间（10 组）---")
    rnd = random.Random(20261108)
    ds = [r[0] for r in c.execute(
        "SELECT DISTINCT order_date FROM forecast_submissions WHERE COALESCE(order_date,'')<>'' ORDER BY order_date").fetchall()]
    if len(ds) >= 2:
        seen_win = set()
        while len(seen_win) < 10:
            i = rnd.randrange(len(ds) - 1)
            s0, s1 = ds[i], ds[min(i + rnd.randrange(1, 6), len(ds) - 1)]
            if (s0, s1) in seen_win:
                continue
            seen_win.add((s0, s1))
            for k, (label, old_sql, new_sql) in enumerate(PAIRS, 1):
                cmp_pair(c, "C3 %s~%s P%d" % (s0, s1, k),
                         old_sql + " AND order_date>=? AND order_date<=?",
                         new_sql + " AND order_date>=? AND order_date<=?",
                         params=(s0, s1))

    # 聚合值等价（不是只比 id：SUM 也要一致）
    print("  --- C4 聚合值等价（行数/数量/金额/门店数）---")
    for k, (label, old_sql, new_sql) in enumerate(PAIRS, 1):
        def agg(cond):
            return c.execute(
                "SELECT COUNT(*), COALESCE(SUM(total_qty),0), COALESCE(SUM(total_amount),0), "
                "COUNT(DISTINCT store_name) FROM forecast_submissions WHERE " + cond).fetchone()
        o = agg("role " + ["IN ('导入','主管调整')", "!='导入'", "='导入'",
                           "IS NULL OR role <> '导入'"][k - 1])
        n = agg(["source IN ('web','web_adjust')", "source='mini'", "source='web'",
                 "COALESCE(source,'') NOT IN ('web','web_adjust')"][k - 1])
        ok("C4 聚合同值 P%d" % k, o == n, "旧=%s 新=%s" % (o, n))

    # ================= D 语义一致性专项（写事务，ROLLBACK） =================
    # 🔴 设计要点（第一版写错过，记下来）：
    #    role 与 source **不是 1:1 映射** —— role 存身份、source 存渠道。
    #    所以只有「语义一致」的组合才会在真实库里出现；造 role='导入' + source=NULL
    #    这种矛盾行，测的是「矛盾数据会怎样」，不是「NULL 语义有没有变」。
    #    矛盾行单独放在 D2 段，断言「必须被检出」—— 它正是 B 段要为 0 的原因。
    print("\n[D] 语义一致性专项（事务内造行，ROLLBACK 不落盘）")
    c.close()
    cw = sqlite3.connect(a.db, timeout=10)
    cw.isolation_level = None
    cw.execute("BEGIN")
    try:
        base = cw.execute("SELECT COALESCE(MAX(id),0) FROM forecast_submissions").fetchone()[0]

        def _mk(sid, role_v, src_v):
            cw.execute(
                "INSERT INTO forecast_submissions (id, user_id, role, source, store_name, store_id, "
                "store_kind, order_date, status, total_qty, total_amount, note, period_id, updated_by, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (sid, 1, role_v, src_v, "__DTEST__", 0, "store", "1900-01-02",
                 "pending", 0, 0, "", 0, "", ""))

        # ---- D1a：期 2 上线时**真实存在**的形态（role 与 source 对应） ----
        # 不含「role=NULL + source=mini」这种组合 —— 期 3 只让**电脑代录**行 role 留空，
        # 小程序报的行 role 永远是真实角色。造那种行等于测一个不存在的业务态。
        print("  --- D1a 期2 主流两态：新旧判定必须逐个相同 ---")
        cur_forms = [
            (None, None, "双 NULL（历史脏数据）"),
            (None, "", "双空（老库补列未回填）"),
            ("sales", "mini", "员工小程序自报"),
            ("导入", "web", "电脑端录入"),
        ]
        for i, (r_, s_, _d) in enumerate(cur_forms):
            _mk(base + 1000 + i, r_, s_)
        for k, (label, old_sql, new_sql) in enumerate(PAIRS, 1):
            A = ids(cw, old_sql + " AND store_name='__DTEST__'")
            B = ids(cw, new_sql + " AND store_name='__DTEST__'")
            ok("D1a 判定一致 P%d" % k, A == B, "旧选中 %d / 新选中 %d %s"
               % (len(A), len(B), "" if A == B else "旧=%s 新=%s" % (sorted(A), sorted(B))))
        A2 = ids(cw, PAIRS[1][1] + " AND store_name='__DTEST__'")
        A4 = ids(cw, PAIRS[3][1] + " AND store_name='__DTEST__'")
        ok("D1a-P2 双 NULL/双空都**排除**（原意）", len(A2) == 1,
           "选中 %d / 4（期望 1：仅 sales）" % len(A2))
        ok("D1a-P4 双 NULL/双空都**算已报**（原意）", len(A4) == 3,
           "选中 %d / 4（期望 3：除「导入」行外全算）" % len(A4))

        # ---- D1c：『主管调整』（减单）行 —— 新旧**会不同**，这是期 2 堵的一个漏洞 ----
        # 旧写法 `role!='导入'`：role='主管调整' 不等于 '导入' ⇒ 被算成「员工已报」（错）。
        # 新写法 `source='mini'`：'web_adjust' 不算 ⇒ 正确（减单是电脑端产生的）。
        # 生产 `主管调整` 至今 0 条 ⇒ 上线瞬间零变化；一旦出现减单，新写法才对。
        print("  --- D1c 减单行：新旧应当不同（旧写法把减单算成员工已报 = 漏洞）---")
        _mk(base + 4000, "主管调整", "web_adjust")
        cw.execute("UPDATE forecast_submissions SET store_name='__D1C__' WHERE id=?", (base + 4000,))
        for k in (2, 4):
            label, old_sql, new_sql = PAIRS[k - 1]
            A = ids(cw, old_sql + " AND store_name='__D1C__'")
            B = ids(cw, new_sql + " AND store_name='__D1C__'")
            ok("D1c P%d 旧写法误把减单算已报、新写法正确" % k, (len(A) == 1 and len(B) == 0),
               "旧选中 %d（期望 1=误算）/ 新选中 %d（期望 0=正确）" % (len(A), len(B)))

        # ---- D1b：期 3 之后的形态（电脑代录 role 留空 + source=web） ----
        # 🔴 这一段证明的是「期 2 必须先于期 3」：
        #    期3 一旦停写 role='导入'，P2/P4 的**旧写法**都会因为 `'' != '导入'` 而为真
        #    ⇒ 把电脑代录行当成「员工已报」⇒ 催单、应报/已报统计同时错。
        #    新写法按 source 判定，不受 role 取值影响。
        print("  --- D1b 期3 形态（role 留空 + source=web）：旧写法必然翻车，新写法不受影响 ---")
        _mk(base + 2000, "", "web")
        _mk(base + 2001, None, "web")
        for k in (2, 4):
            label, old_sql, new_sql = PAIRS[k - 1]
            A = ids(cw, old_sql + " AND store_name='__DTEST__' AND id >= %d" % (base + 2000))
            B = ids(cw, new_sql + " AND store_name='__DTEST__' AND id >= %d" % (base + 2000))
            # 旧写法会把 role='' 判为已报（1 行），role=NULL 在 P4 里也算已报（2 行）；新写法 0 行
            ok("D1b P%d 旧写法期3后误判、新写法恒为 0 行" % k,
               len(B) == 0 and len(A) >= 1,
               "旧选中 %d / 新选中 %d" % (len(A), len(B)))

        # D2：矛盾行必须被检出（证明比较器有效，也证明 B 段为何必须为 0）
        print("  --- D2 矛盾行：必须被检出（这类行就是期 2 会改口径的行）---")
        _mk(base + 3000, "导入", None)
        cw.execute("UPDATE forecast_submissions SET store_name='__D2TEST__' WHERE id=?", (base + 3000,))
        a1, b1 = symdiff(cw,
                         "SELECT id FROM forecast_submissions WHERE role IN ('导入','主管调整') AND store_name='__D2TEST__'",
                         "SELECT id FROM forecast_submissions WHERE source IN ('web','web_adjust') AND store_name='__D2TEST__'")
        ok("D2 矛盾行被检出（role=导入 / source=空）", len(a1) + len(b1) >= 1,
           "差异 %d 行（旧独有 %d）" % (len(a1) + len(b1), len(a1)))
    finally:
        cw.execute("ROLLBACK")
        cw.close()

    # ================= E 反向自证 =================
    # 逐条验证「比较器真的能抓错」：注入一个错位，对应判据必须给出非零差异。
    # ⚠️ 每条注入后立即恢复为**原值**（不是「设成另一类」），否则第二条会被第一条污染。
    print("\n[E] 反向自证（注入错位 → 比较必须检出 → 立刻恢复原值）")
    cw = sqlite3.connect(a.db, timeout=10)
    cw.isolation_level = None
    cw.execute("BEGIN")
    try:
        def inject_and_check(label, from_val, to_val, old_sql, new_sql):
            row = cw.execute(
                "SELECT id FROM forecast_submissions WHERE source=? LIMIT 1", (from_val,)).fetchone()
            if not row:
                ok(label, False, "库内无 source=%s 的行，无法自证" % from_val)
                return
            tid = row[0]
            cw.execute("UPDATE forecast_submissions SET source=? WHERE id=?", (to_val, tid))
            A, B = symdiff(cw, old_sql, new_sql)
            diff = len(A) + len(B)
            ok(label, diff >= 1, "差异 %d 行（期望 ≥1，注入 id=%s 原值 %s）" % (diff, tid, from_val))
            cw.execute("UPDATE forecast_submissions SET source=? WHERE id=?", (from_val, tid))  # 复原

        inject_and_check("E1 web→mini 被 P2 检出", "web", "mini",
                         "SELECT id FROM forecast_submissions WHERE role!='导入'",
                         "SELECT id FROM forecast_submissions WHERE source='mini'")
        inject_and_check("E2 mini→web 被 P3 检出", "mini", "web",
                         "SELECT id FROM forecast_submissions WHERE role='导入'",
                         "SELECT id FROM forecast_submissions WHERE source='web'")
        inject_and_check("E3 web→mini 被 P4 检出", "web", "mini",
                         "SELECT id FROM forecast_submissions WHERE (role IS NULL OR role <> '导入')",
                         "SELECT id FROM forecast_submissions WHERE COALESCE(source,'') NOT IN ('web','web_adjust')")
        # 复原校验：三次注入后必须回到 0 差异（证明 E 段自身没污染数据）
        tot = 0
        for _l, o, n in PAIRS:
            x, y = symdiff(cw, o, n)
            tot += len(x) + len(y)
        ok("E4 三次注入后已完全复原（差异回到 0）", tot == 0, "残留差异 %d 行" % tot)
    finally:
        cw.execute("ROLLBACK")
        cw.close()

    print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
    if FAIL:
        print("失败项：")
        for f in FAIL:
            print("  ✗", f)
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())
