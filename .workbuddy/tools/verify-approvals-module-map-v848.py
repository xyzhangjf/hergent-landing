#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v848 静态守卫：`/api/approvals` 必须登记到 `_PATH_MODULE_MAP` → `inventory`。

背景（2026-11-11 实报）：进销存 ›「待我审核」与「审批链配置」打开即
403 `MODULE_NOT_CONFIGURED`「权限不足：路径未配置访问模块」。`routers/approvals.py`
自 v525 上线起 prefix `/api/approvals` 就**从未登记**，中间件 fail-closed 恒拒。

为什么值得一个独立守卫：这个 bug 的形态是「入口看得见、取数 403」，而且
`server.py` 里紧挨着四条 `/api/approval-*` → `data` 的旧映射，肉眼极易误以为
"已经配过了"（`approvals` 与 `approval-` 只差一个字符，第 12 位分叉）。同类事故
在 v465c（/api/expiry）、v465e（/api/inbound、/api/wh）已经发生过三次。

守卫从**源码 AST** 抽真实常量（不照抄），逐条复刻「首个 startswith 命中即停」：
  G1 键存在且值为 inventory
  G2 六个真实端点全部首个命中 inventory
  G3 顺序敏感的代表路径裁决不变（含 /api/loss/accounting 必须先于 /api/loss）
  G4 正反两向 startswith：新增键既不吞别人、也不被别人吞
  G5 inventory 是合法模块（_ALL_MODULES / MODULE_LABEL / MODULE_IMPACT 三处齐）
  G6 routers/approvals.py 里全部端点都被覆盖（从 AST 抽，防止新增端点漏登记）
  G7 前端 pages.js 两行仍是 module: 'inventory'（后端归错模块时前后端口径会劈叉）
  G8 boss 默认持有 inventory；distributor 默认不持有（反向断言，防"为图省事归 data"）

用法：
  # 对生产真实字节（在服务器上，或把生产文件拉到本地目录后）
  python3 verify-approvals-module-map-v848.py --dir /opt/hergent-erp
  # 双向自证：四种坏样本必须全部被抓到
  python3 verify-approvals-module-map-v848.py --selftest
  # 只体检指定目录 + 指定前端文件
  python3 verify-approvals-module-map-v848.py --dir /tmp/v848-src \
      --pages /Users/.../hergent-cn-v2/src/constants/pages.js
"""

import argparse
import ast
import os
import sys

PREFIX = "/api/approvals"
EXPECT = "inventory"

# 六个端点（routers/approvals.py 的真实路径，含参数化路径的实例化样本）
ENDPOINTS = [
    "/api/approvals/purchase/12/submit",
    "/api/approvals/purchase/12/approve",
    "/api/approvals/purchase/12/reject",
    "/api/approvals/pending",
    "/api/approvals/flows",
    "/api/approvals/flows/purchase",
]

# G3：顺序敏感 / 相邻 / 同域的代表路径，值不得因新增一条映射而改变
REGRESSION = [
    ("/api/approval-delegates", "data"),
    ("/api/approval-steps", "data"),
    ("/api/approval-workflows", "data"),
    ("/api/archive-approvals", "data"),
    ("/api/psi/purchase-orders", "inventory"),
    ("/api/funds/receipts", "funds"),
    ("/api/forecast-submissions", "data"),
    ("/api/loss/accounting/trend", "loss"),
    ("/api/loss/workflow", "stock"),
    ("/api/inbound/orders", "stock"),
    ("/api/wh/outbound", "stock"),
    ("/api/inventory/balance", "stock"),
    ("/api/products", "data"),
]


def _const(src, name):
    tree = ast.parse(src)
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id == name:
                    return ast.literal_eval(node.value)
    raise ValueError("找不到常量 %s" % name)


def resolve(pmap, path):
    """复刻 server.py：首个 startswith 命中即停。"""
    for prefix, mod in pmap.items():
        if path.startswith(prefix):
            return mod
    return None


def router_endpoints(src):
    """从 routers/approvals.py 的 AST 抽 prefix + 全部 @router.<verb>('...') 路径。"""
    tree = ast.parse(src)
    prefix = ""
    # 第一遍单独取 prefix：ast.walk 是广度优先，模块级 FunctionDef 会先于
    # Assign 里的 APIRouter(...) Call 被访问 ⇒ 同一循环里拼路径会拿到空 prefix。
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "APIRouter":
            for kw in node.keywords:
                if kw.arg == "prefix" and isinstance(kw.value, ast.Constant):
                    prefix = str(kw.value.value)
    paths = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for dec in node.decorator_list:
                if (isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute)
                        and isinstance(dec.func.value, ast.Name) and dec.func.value.id == "router"
                        and dec.args and isinstance(dec.args[0], ast.Constant)):
                    paths.append(prefix + str(dec.args[0].value))
    return prefix, paths


def analyze(server_src, core_src, router_src, pages_src=None):
    """返回 (issues, info)。issues 为空 = 通过。"""
    issues = []
    try:
        pmap = _const(server_src, "_PATH_MODULE_MAP")
    except Exception as e:
        return ["G1 抽不到 _PATH_MODULE_MAP：%s" % e], {}

    # G1
    if pmap.get(PREFIX) != EXPECT:
        issues.append("G1 %s 映射缺失或值不是 %r（当前 %r）"
                      % (PREFIX, EXPECT, pmap.get(PREFIX)))

    # G2
    for p in ENDPOINTS:
        got = resolve(pmap, p)
        if got != EXPECT:
            issues.append("G2 %s 首个命中 = %r（应为 %r）" % (p, got, EXPECT))

    # G3
    for p, want in REGRESSION:
        got = resolve(pmap, p)
        if got != want:
            issues.append("G3 既有路径裁决被改：%s = %r（应仍为 %r）" % (p, got, want))

    # G4 正反两向 startswith
    swallowed = [k for k in pmap if k != PREFIX and k.startswith(PREFIX)]
    if swallowed:
        issues.append("G4 新增键吞掉了已有前缀：%s" % swallowed)
    swallows = [k for k in pmap if k != PREFIX and PREFIX.startswith(k)]
    if swallows:
        issues.append("G4 新增键被已有前缀吃掉：%s" % swallows)

    # G5
    try:
        mods = _const(core_src, "_ALL_MODULES")
        labels = _const(core_src, "MODULE_LABEL")
        impact = _const(core_src, "MODULE_IMPACT")
        if EXPECT not in mods:
            issues.append("G5 inventory 不在 _ALL_MODULES（权限页勾不到）")
        if labels.get(EXPECT) != "进销存":
            issues.append("G5 MODULE_LABEL['inventory'] = %r（应为「进销存」）" % labels.get(EXPECT))
        if EXPECT not in impact:
            issues.append("G5 inventory 不在 MODULE_IMPACT")
    except Exception as e:
        issues.append("G5 抽 core.py 常量失败：%s" % e)

    # G6
    try:
        prefix, eps = router_endpoints(router_src)
        if prefix != PREFIX:
            issues.append("G6 router prefix = %r（应为 %r）" % (prefix, PREFIX))
        for ep in eps:
            concrete = ep.replace("{doc_type}", "purchase").replace("{oid}", "12")
            if resolve(pmap, concrete) != EXPECT:
                issues.append("G6 端点未覆盖：%s → %r" % (ep, resolve(pmap, concrete)))
        info_eps = len(eps)
    except Exception as e:
        issues.append("G6 抽 router 端点失败：%s" % e)
        info_eps = -1

    # G7
    if pages_src is not None:
        for line in pages_src.splitlines():
            if "'/inventory/flow-config'" in line and "module: 'inventory'" not in line:
                issues.append("G7 前端 flow-config 行不再是 module: 'inventory'")
        if "'/inventory':" not in pages_src or "module: 'inventory'" not in pages_src:
            issues.append("G7 前端 /inventory 父行不再是 module: 'inventory'")

    # G8（反向断言：不能为了让接口通就归到 data）
    try:
        dp = _const(core_src, "_DEFAULT_PERMS")
        if EXPECT not in dp.get("boss", []):
            issues.append("G8 boss 默认权限不含 inventory")
        if EXPECT in dp.get("distributor", []):
            issues.append("G8 distributor 默认持有 inventory（越权面扩大）")
    except Exception as e:
        issues.append("G8 抽 _DEFAULT_PERMS 失败：%s" % e)

    return issues, {"map_count": len(pmap), "router_endpoints": info_eps}


def selftest(server_src, core_src, router_src, pages_src):
    """四种坏样本必须全部被抓到 —— 守卫自己不能被"看着像通过"骗过去。"""
    print("=" * 72)
    print("双向自证：4 个坏样本，每个都必须被守卫判失败")
    print("=" * 72)
    cases = [
        ("删掉整条映射", lambda s: s.replace('    "%s": "%s",\n' % (PREFIX, EXPECT), "", 1)),
        ("值误写成 data", lambda s: s.replace('    "%s": "%s",' % (PREFIX, EXPECT),
                                             '    "%s": "data",' % PREFIX, 1)),
        ("键少写一个 s（会吞四条旧路径）",
         lambda s: s.replace('    "%s": "%s",' % (PREFIX, EXPECT),
                             '    "/api/approval": "%s",' % EXPECT, 1)),
        ("只登记单个端点", lambda s: s.replace('    "%s": "%s",' % (PREFIX, EXPECT),
                                          '    "/api/approvals/pending": "%s",' % EXPECT, 1)),
    ]
    ok = True
    for label, mutate in cases:
        bad = mutate(server_src)
        if bad == server_src:
            print("  [自身错误] %-28s 变异没生效 ⇒ 自证不可信" % label)
            ok = False
            continue
        issues, _ = analyze(bad, core_src, router_src, pages_src)
        caught = len(issues) > 0
        print("  %-28s 抓到=%-5s  失败项=%d  首条=%s"
              % (label, caught, len(issues), issues[0][:70] if issues else "-"))
        ok = ok and caught
    good, _ = analyze(server_src, core_src, router_src, pages_src)
    print("  真身                       失败项=%d（应为 0）" % len(good))
    for x in good:
        print("     -", x)
    ok = ok and not good
    print("\n自证结果：%s" % ("PASS" if ok else "FAIL"))
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", help="后端根目录（含 server.py / core.py / routers/approvals.py）")
    ap.add_argument("--pages", help="前端 constants/pages.js 路径（可选，启用 G7）")
    ap.add_argument("--selftest", action="store_true", help="双向自证")
    a = ap.parse_args()

    root = a.dir
    if not root:
        here = os.path.dirname(os.path.abspath(__file__))
        root = os.path.abspath(os.path.join(here, "..", "stage8", "v848-src"))

    def rd(*parts):
        with open(os.path.join(root, *parts), encoding="utf-8") as f:
            return f.read()

    server_src = rd("server.py")
    core_src = rd("core.py")
    router_src = rd("routers", "approvals.py")
    pages_src = None
    if a.pages:
        with open(a.pages, encoding="utf-8") as f:
            pages_src = f.read()

    if a.selftest:
        return selftest(server_src, core_src, router_src, pages_src)

    issues, info = analyze(server_src, core_src, router_src, pages_src)
    print("目录：%s" % root)
    print("映射条目 %d 条 / router 端点 %d 个" % (info["map_count"], info["router_endpoints"]))
    for p in ENDPOINTS:
        print("  %-42s → %s" % (p, resolve(_const(server_src, "_PATH_MODULE_MAP"), p)))
    if issues:
        print("\n❌ 守卫失败（%d 项）：" % len(issues))
        for x in issues:
            print("   -", x)
        return 1
    print("\n✅ v848 守卫全绿：/api/approvals → inventory，双向无嵌套冲突，既有裁决不变")
    return 0


if __name__ == "__main__":
    sys.exit(main())
