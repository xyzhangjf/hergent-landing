#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v818 期 2 静态守卫：确保**可执行代码**里不再有「用 role 判渠道」的条件。

为什么需要它（不是形式主义）：
  · 期 3 会停写 `role='导入'` / `role='主管调整'`。若哪天有人新增一处
    `WHERE role='导入'`，期 3 上线后它匹配不到任何行 ⇒ **静默返回空**，
    没有任何报错，统计悄悄归零。这类「恒空」坑本项目栽过多次。
  · 反向也危险：`role!='导入'` 在 role 留空后会**通过**（'' != '导入'），
    把电脑代录当成员工已报 —— 期 3 之后应报/已报立刻错。

⚠️ 关键设计：只查**可执行字符串**，不查 docstring / 注释。
   注释里的 `role='导入'` 是历史记录（说明「当年为什么这么改」），
   删掉它们会丢失决策依据。故用 AST 拿 docstring 节点集合来排除，
   而不是粗暴地 grep 全文（那种做法会逼着后来人删掉有价值的注释）。

用法：
  python3 v818-guard-role-reads.py --src <目录>
退出码：0 = 干净；1 = 发现违规
"""
import argparse
import ast
import os
import re
import sys

SKIP_DIRS = ("__pycache__", "backups", "tools", "tests", ".git", "node_modules", "migrations")

# 同一字符串内同时出现：① role 的比较/集合判定 ② 渠道哨兵值
RE_ROLE_COND = re.compile(r"(?<![_A-Za-z])s?\.?role\s*(?:=|!=|<>|\bIS\b|\bIN\b|\bNOT\b|\bLIKE\b)", re.I)
RE_SENTINEL = re.compile(r"导入|主管调整")


def docstring_nodes(tree):
    """收集所有 docstring 的 id（模块 / 类 / 函数）。"""
    ids = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            body = getattr(node, "body", None)
            if body and isinstance(body[0], ast.Expr):
                v = body[0].value
                if isinstance(v, ast.Constant) and isinstance(v.value, str):
                    ids.add(id(v))
    return ids


def scan_file(path):
    src = open(path, encoding="utf-8", errors="ignore").read()
    try:
        tree = ast.parse(src)
    except SyntaxError as e:
        return [("SYNTAX", getattr(e, "lineno", 0), str(e)[:80])]
    skip = docstring_nodes(tree)
    out = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Constant) or not isinstance(node.value, str):
            continue
        if id(node) in skip:
            continue
        s = node.value
        if RE_ROLE_COND.search(s) and RE_SENTINEL.search(s):
            # 逐行给出，便于定位（多行 SQL 常拼在一起）
            line = getattr(node, "lineno", 0)
            for piece in s.splitlines():
                if RE_ROLE_COND.search(piece) and RE_SENTINEL.search(piece):
                    out.append(("ROLE", line, piece.strip()[:110]))
            if not out or out[-1][1] != line:
                out.append(("ROLE", line, s.strip()[:110]))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    root = os.path.abspath(a.src)

    bad, scanned = [], 0
    for dp, dn, fn in os.walk(root):
        dn[:] = [d for d in dn if d not in SKIP_DIRS]
        if any(s in dp for s in SKIP_DIRS):
            continue
        for f in sorted(fn):
            if not f.endswith(".py"):
                continue
            p = os.path.join(dp, f)
            scanned += 1
            for kind, line, txt in scan_file(p):
                bad.append((os.path.relpath(p, root), line, kind, txt))

    print("扫描 %d 个 .py 文件" % scanned)
    if not bad:
        print("✓ 无违规：可执行代码里没有任何「用 role 判渠道」的条件")
        print("  （docstring / 注释里的历史记录**不算违规**，已用 AST 排除）")
        return 0

    print("✗ 发现 %d 处违规：" % len(bad))
    for rel, line, kind, txt in bad:
        print("  %-40s %5d  [%s] %s" % (rel, line, kind, txt))
    print("\n处置：改成按 source 判定（mini / web / web_adjust）。")
    print("  渠道口径见 erp_db.py::_norm_sub_source 与 SUB_SOURCE_VALUES。")
    return 1


if __name__ == "__main__":
    sys.exit(main())
