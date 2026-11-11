# -*- coding: utf-8 -*-
"""v816 验收：`forecast_submissions.source` 与既有 `role` 口径的**逐行等价性**。

它回答的问题只有一个，但必须答得死：
    「把读点从 `role != '导入'` 换成 `source = 'mini'`，返回的行**是否一模一样**？」

如果一样，期 2 的读点切换就是**行为零变化的重构**，可以单独上线、也可以随时回滚；
如果不一样，差异行必须被逐条列出来 —— 不允许"大致一样"。

反向自证（必做）：脚本会故意用一份**错误映射**（把所有行都算成 'mini'）重跑，
断言结果**必须不同**。否则说明这套比较逻辑本身没有判别力，全绿也不算数。

用法：
    python3 v816-forecast-source-verify.py --db /tmp/tenant_1.copy.db
退出码：0 全绿 / 1 有失败。
"""
import argparse
import os
import sqlite3
import sys

TABLE = "forecast_submissions"
PASS, FAIL = [], []

# 期 2 要切的读点：左边是**现在生产在跑的字面条件**，右边是切换后的条件。
EQUIV = [
    ("应报/已报 & 外发口径：排除电脑录入",
     "COALESCE(role,'') <> '导入'",
     "source = 'mini'"),
    ("交叉表读回 / 指纹：只看电脑录入",
     "role = '导入'",
     "source = 'web'"),
    ("幂等清理域：电脑录入 + 主管减单",
     "role IN ('导入','主管调整')",
     "source IN ('web','web_adjust')"),
]


def ok(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name + ((" | " + str(detail)) if detail else ""))


def q(c, sql, p=()):
    return c.execute(sql, p).fetchall()


def one(c, sql, p=()):
    r = c.execute(sql, p).fetchone()
    return r[0] if r else None


def _py_files(root):
    import glob
    for p in glob.glob(os.path.join(root, "**", "*.py"), recursive=True):
        if "%sbackups%s" % (os.sep, os.sep) in p or "__pycache__" in p or ".bak" in p:
            continue
        yield p


def _writer_role_literals(src):
    """源码里真正传给 `forecast_submission_create` 的 role 字面量（'导入' / '主管调整'）。"""
    import re
    lits = set()
    for p in _py_files(src):
        try:
            text = open(p, encoding="utf-8", errors="ignore").read()
        except OSError:
            continue
        # 逐行找调用点，再吞掉后续两行作为实参（调用普遍跨行，但参数位在前 3 行内）
        lines = text.splitlines()
        for i, line in enumerate(lines):
            if "forecast_submission_create(" not in line or "def " in line:
                continue
            seg = "\n".join(lines[i:i + 4])
            seg = seg.split(")", 1)[0]
            for lit in re.findall(r"[\"'](导入|主管调整)[\"']", seg):
                lits.add(lit)
    return lits


def _cleanup_scope_defs(src):
    """清理域常量 = (定义次数, 其中的 role 字面量)。

    🔴 必须按「唯一定义」口径判定，**不能把多处定义的字面量取并集** ——
    同名常量在同一模块里定义两次时，后定义覆盖先定义；取并集会让
    「只改了被覆盖的那一份」照样全绿（本次 P1 修复差点踩进这个坑）。
    """
    import re
    path = os.path.join(src, "erp_db.py")
    if not os.path.exists(path):
        return (0, set())
    text = open(path, encoding="utf-8", errors="ignore").read()
    defs = re.findall(r"^FORECAST_IMPORT_SCOPE_SQL\s*=\s*(.+)$", text, re.M)
    lits = set()
    for d in defs:
        lits |= set(re.findall(r"[\"'](导入|主管调整)[\"']", d))
    return (len(defs), lits)


def symdiff(c, left, right):
    """左右两个条件返回的 id 集合对称差（行数 + 样本）。"""
    a = set(r[0] for r in q(c, "SELECT id FROM %s WHERE %s" % (TABLE, left)))
    b = set(r[0] for r in q(c, "SELECT id FROM %s WHERE %s" % (TABLE, right)))
    d = a ^ b
    return len(d), sorted(d)[:5], len(a), len(b)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--src", default="", help="源码目录：给了就多跑一段静态守卫（写点 ⊂ 清理域）")
    a = ap.parse_args()
    db = os.path.abspath(a.db)
    if not os.path.exists(db):
        print("目标库不存在:", db)
        return 1
    c = sqlite3.connect("file:%s?mode=ro" % db, uri=True)

    print("=" * 72)
    print("v816 验收 ·", db)
    print("=" * 72)

    # ---------- A 结构 ----------
    print("\n[A] 结构")
    info = {r[1]: r for r in q(c, "PRAGMA table_info(%s)" % TABLE)}
    ok("A1 列 source 存在", "source" in info, sorted(info)[:20])
    ok("A2 类型 TEXT", "source" in info and (info["source"][2] or "").upper() == "TEXT",
       info.get("source", ("", "", ""))[2])
    ok("A3 与 role 同列位（role 之后即 source）",
       "source" in info and "role" in info and info["role"][0] < info["source"][0],
       (info.get("role", [None])[0], info.get("source", [None])[0]))

    if "source" not in info:
        # 列都没有，后面的 B~F 全部无从谈起。**不要**带着异常栈往下跑 ——
        # 那会让人以为脚本本身坏了，而不是"迁移还没做"。
        print("\n  ⛔ 列 `source` 不存在：先跑 v816-forecast-source-migrate.py --apply")
        print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
        c.close()
        return 1

    # ---------- B 覆盖 ----------
    print("\n[B] 覆盖")
    total = one(c, "SELECT COUNT(*) FROM %s" % TABLE)
    empty = one(c, "SELECT COUNT(*) FROM %s WHERE COALESCE(source,'')=''" % TABLE)
    empty_role = one(c, "SELECT COUNT(*) FROM %s WHERE COALESCE(role,'')=''" % TABLE)
    ok("B1 空渠道行 = 0", empty == 0, "空 %s / 共 %s" % (empty, total))
    ok("B2 空 role 行 = 0（否则渠道无从判定）", empty_role == 0, empty_role)
    dist = dict(q(c, "SELECT source, COUNT(*) FROM %s GROUP BY 1 ORDER BY 1" % TABLE))
    ok("B3 取值合法（mini/web/web_adjust）",
       set(dist) <= {"mini", "web", "web_adjust"}, dist)
    rd = dict(q(c, "SELECT COALESCE(role,'<null>'), COUNT(*) FROM %s GROUP BY 1 ORDER BY 1" % TABLE))
    print("      role 分布：", rd)
    print("    source 分布：", dist)

    # ---------- C 等价性 ----------
    print("\n[C] 读点等价性（期 2 切换后必须逐行一致）")
    for i, (label, left, right) in enumerate(EQUIV, 1):
        n, sample, la, lb = symdiff(c, left, right)
        ok("C%d %s" % (i, label), n == 0,
           "差异 %d 行 %s｜旧集合 %d 行 / 新集合 %d 行" % (n, sample if n else "", la, lb))

    # ---------- D 聚合口径 ----------
    print("\n[D] 聚合口径（按门店分组的行数/数量，两种判据必须同值）")
    for i, (label, left, right) in enumerate(EQUIV, 1):
        sql = ("SELECT store_name, COUNT(*), COALESCE(SUM(total_qty),0) FROM %s WHERE %s "
               "GROUP BY store_name ORDER BY store_name")
        ra = q(c, sql % (TABLE, left))
        rb = q(c, sql % (TABLE, right))
        ok("D%d %s（分组聚合同值）" % (i, label), ra == rb, "%d 组" % len(ra))

    # ---------- E 自证判别力 ----------
    print("\n[E] 反向自证：把渠道全算成 mini，等价性必须转红")
    n_wrong, sample_wrong, _, _ = symdiff(c, "COALESCE(role,'') <> '导入'", "1 = 1")
    ok("E1 错误映射确实能被检出", n_wrong > 0, "差异 %d 行" % n_wrong)
    print("      → 说明 C 段的全绿不是比较逻辑失灵，而是两套判据真的等价。")

    # ---------- F 明细级 ----------
    print("\n[F] 明细级（同一渠道下 明细行数/数量合计 同值）")
    sql = ("SELECT COUNT(*), COALESCE(SUM(i.quantity),0) FROM forecast_submission_items i "
           "JOIN %s s ON s.id=i.submission_id WHERE %s")
    for i, (label, left, right) in enumerate(EQUIV, 1):
        ra = q(c, sql % (TABLE, left))
        rb = q(c, sql % (TABLE, right))
        ok("F%d %s（明细聚合同值）" % (i, label), ra == rb, "%s vs %s" % (ra, rb))

    # ---------- G 写点 ⊂ 清理域（静态守卫） ----------
    if a.src:
        print("\n[G] 写点 ⊂ 清理域（静态：源码里写进去的 role 必须能被清理域删掉）")
        literals = _writer_role_literals(a.src)
        n_defs, in_scope = _cleanup_scope_defs(a.src)
        print("      写点 role 字面量：", sorted(literals))
        print("      清理域常量包含：", sorted(in_scope), "（定义 %d 次）" % n_defs)
        ok("G2 清理域常量只定义一次（同名重复定义＝后者覆盖前者，改上面那行等于没改）",
           n_defs == 1, n_defs)
        ok("G1 每个写入的 role 都在清理域内（否则残留永不删除）",
           literals <= in_scope, "漏掉：%s" % sorted(literals - in_scope))

    c.close()
    print("\n结果：%d PASS / %d FAIL" % (len(PASS), len(FAIL)))
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())
