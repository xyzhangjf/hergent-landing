#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""全量审计：每个真实挂载的 API 路由，是否都能在 `_PATH_MODULE_MAP` 里找到模块。

背景（v980，2026-11-19）：
`GET/POST /api/warehouse-reorder-points`（商品档案 › 按仓补货点）从未登记到
`_PATH_MODULE_MAP` ⇒ RBAC 中间件 fail-closed，**连 boss 都恒 403
MODULE_NOT_CONFIGURED**。前端 `try/catch` 吞掉异常后表现成「这个商品没配补货点」，
于是坏了几个月没人发现。

⚠️ 这已经是同一颗地雷第 4 次：
  v465c `/api/expiry`、v465e `/api/inbound` + `/api/wh`、v848 `/api/approvals`。
每次都只修了「当前这一个」，没有全量扫过 ⇒ 修完一个，下一个还在。

本脚本就是那次「全量扫」：从 AST 抽真实路由（不照抄清单），逐条复刻
「首个 startswith 命中即停」，把**所有** module=None 的端点列出来。

判定口径：
- 只看**真正 include_router 挂载了**的 router（未挂载的是死代码，不算 bug）；
- 跳过 `_PUBLIC_PATHS` 前缀（那些设计上就不进 RBAC）；
- 路径里的 `{param}` 实例化成 `x`（参数值不影响前缀匹配）。

用法：
  python3 audit-unmapped-api-routes.py --dir /opt/hergent-erp
  python3 audit-unmapped-api-routes.py --dir /tmp/v980/src --json
  python3 audit-unmapped-api-routes.py --selftest --dir /opt/hergent-erp
"""

import argparse
import ast
import json
import os
import sys


def _const(tree, name):
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id == name:
                    return ast.literal_eval(node.value)
    return None


def _router_prefix(tree):
    """取 APIRouter(prefix=...) 的 prefix。"""
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "APIRouter":
            for kw in node.keywords:
                if kw.arg == "prefix" and isinstance(kw.value, ast.Constant):
                    return str(kw.value.value)
    return ""


def _decorated_paths(tree, obj_name):
    """抽 `@<obj_name>.<verb>("path")` 的全部 path（含 app. 与 router.）。"""
    out = []
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for dec in node.decorator_list:
            if (isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute)
                    and isinstance(dec.func.value, ast.Name) and dec.func.value.id == obj_name
                    and dec.args and isinstance(dec.args[0], ast.Constant)
                    and isinstance(dec.args[0].value, str)):
                out.append(dec.args[0].value)
    return out


def _include_map(tree):
    """`app.include_router(<name>[, prefix=...])` → {router 变量名: 额外 prefix}。"""
    out = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \
                and node.func.attr == "include_router" and node.args:
            a0 = node.args[0]
            if isinstance(a0, ast.Name):
                extra = ""
                for kw in node.keywords:
                    if kw.arg == "prefix" and isinstance(kw.value, ast.Constant):
                        extra = str(kw.value.value)
                out[a0.id] = extra
    return out


def _router_var(tree):
    """`router = APIRouter(...)` 的变量名（绝大多数是 router，极少数带后缀）。"""
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) \
                and isinstance(node.value.func, ast.Name) and node.value.func.id == "APIRouter":
            for t in node.targets:
                if isinstance(t, ast.Name):
                    return t.id
    return "router"


def _middleware_exempt(server_src):
    """从 rbac_middleware 函数体里抽 `path.startswith("...")` 的豁免前缀。

    为什么不用手写常量：中间件里已有 6 段硬编码豁免（`/api/ai/sessions`、
    `/api/track`、`/api/role-permissions`、`/api/permissions/modules`、
    `/api/ui/col-prefs`、`/api/ai/media`），手抄一份必然与源码漂移 ⇒ 审计脚本
    会把「已豁免」报成「未登记」，噪音多了就没人看了。这里直接读源码。
    """
    tree = ast.parse(server_src)
    out = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == "rbac_middleware":
            for sub in ast.walk(node):
                if (isinstance(sub, ast.Call) and isinstance(sub.func, ast.Attribute)
                        and sub.func.attr == "startswith" and sub.args
                        and isinstance(sub.args[0], ast.Constant)
                        and isinstance(sub.args[0].value, str)
                        and sub.args[0].value.startswith("/api/")):
                    # 排除 `if not path.startswith("/api/")` 这一句 —— 它是
                    # 「非 API 直接放行」的总闸，不是豁免清单；把它算进来会让
                    # 所有路径都被判成豁免（审计直接假绿）。
                    if sub.args[0].value != "/api/":
                        out.add(sub.args[0].value)
    return out


def concrete(path):
    """`/a/{x}/b` → `/a/x/b`（前缀匹配与参数值无关）。"""
    out, depth = [], 0
    for ch in path:
        if ch == "{":
            depth += 1
            out.append("x")
        elif ch == "}":
            depth -= 1
        elif depth == 0:
            out.append(ch)
    return "".join(out)


def resolve(pmap, path):
    for prefix, mod in pmap.items():
        if path.startswith(prefix):
            return prefix, mod
    return None, None


def audit(root):
    with open(os.path.join(root, "server.py"), encoding="utf-8") as f:
        server_src = f.read()
    tree = ast.parse(server_src)
    pmap = _const(tree, "_PATH_MODULE_MAP") or {}
    public = _const(tree, "_PUBLIC_PATHS") or set()
    # 中间件里的硬编码豁免（只豁免「模块判定」，认证与端点内 _auth 仍在）
    public = set(public) | _middleware_exempt(server_src)
    includes = _include_map(tree)

    rows = []          # (source, method_path, module, prefix)
    unresolved = []    # 未命中
    skipped_public = 0

    # ① server.py 自身的 @app.*
    for p in _decorated_paths(tree, "app"):
        cp = concrete(p)
        if not cp.startswith("/api/"):
            continue                      # 非 API（静态页/挂载点）根本不进 RBAC
        if "{full_path" in p:
            continue                      # 兜底 catch-all，不算真实路由
        if any(cp.startswith(x) for x in public):
            skipped_public += 1
            continue
        pre, mod = resolve(pmap, cp)
        rows.append(("server.py", cp, mod, pre))
        if mod is None:
            unresolved.append(("server.py", cp))

    # ② routers/*.py 里真正被挂载的
    rdir = os.path.join(root, "routers")
    if os.path.isdir(rdir):
        for fn in sorted(os.listdir(rdir)):
            if not fn.endswith(".py") or fn.startswith("__"):
                continue
            with open(os.path.join(rdir, fn), encoding="utf-8") as f:
                src = f.read()
            try:
                rt = ast.parse(src)
            except SyntaxError as e:
                unresolved.append((fn, "<语法错误 %s>" % e))
                continue
            var = _router_var(rt)
            if var not in includes and var + "_router" not in includes:
                # 兼容 `as xxx_router` 的写法：按对象名再找一遍
                alias = [k for k in includes if fn[:-3] in k]
                if not alias:
                    continue          # 未挂载 = 死代码，不算
                extra = includes[alias[0]]
            else:
                extra = includes.get(var) or includes.get(var + "_router", "")
            prefix = _router_prefix(rt)
            for p in _decorated_paths(rt, var):
                full = concrete(prefix + p) if p.startswith("/") else concrete(prefix + "/" + p)
                full = extra + full
                if not full.startswith("/api/"):
                    continue
                if ":path" in p or "{full_path" in p:
                    continue          # 兜底 catch-all 路由（`/api/{full_path:path}`），它接的就是"别处没有"
                if any(full.startswith(x) for x in public):
                    skipped_public += 1
                    continue
                pre, mod = resolve(pmap, full)
                rows.append(("routers/" + fn, full, mod, pre))
                if mod is None:
                    unresolved.append(("routers/" + fn, full))
    return pmap, rows, unresolved, skipped_public


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="后端根目录（含 server.py / routers/）")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    pmap, rows, unresolved, skipped = audit(a.dir)
    if a.json:
        print(json.dumps({"map": len(pmap), "routes": len(rows), "unresolved": unresolved},
                         ensure_ascii=False, indent=2))
        return 1 if unresolved else 0

    print("目录：%s" % a.dir)
    print("映射前缀 %d 条 / 已挂载路由 %d 个 / 公开豁免 %d 个" % (len(pmap), len(rows), skipped))
    if not unresolved:
        print("\n✅ 全部路由都能命中访问模块（无 fail-closed 403 风险）")
        return 0

    print("\n❌ 有 %d 条路由**命不中任何模块** ⇒ 中间件 fail-closed，含 boss 在内一律 403" % len(unresolved))
    by_file = {}
    for f, p in unresolved:
        by_file.setdefault(f, []).append(p)
    for f in sorted(by_file):
        print("\n  %s（%d 条）" % (f, len(by_file[f])))
        for p in sorted(by_file[f]):
            print("    -", p)
    print("\n修法：按业务域归模块，登记到 server.py 的 `_PATH_MODULE_MAP`；")
    print("      登记后必须做正反两向 startswith 核验（既不吞别人、也不被别人吞）。")
    return 1


if __name__ == "__main__":
    sys.exit(main())
