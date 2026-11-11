#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v848 staging 断言探针（在服务器 /tmp/v848-stage 里跑，只读）。

四组：
  A 旧版精确复现：六个审批端点在旧 PMAP 下全部解析为 None ⇒ 403 MODULE_NOT_CONFIGURED
  B 新版全部修复：六个端点首个命中均为 inventory
  C 回归：旧 311 个键逐条构造真实路径，新旧裁决**必须逐条相同**
  D 权限真值：用生产 core._check_perm + 真实 tenant_1 权限表判角色
       boss        → 六个端点全放行
       distributor → 仍被拒（证明不是"为了能通就归 data"）
       accountant/supervisor（tenant_1 里是 dict 形态且无 inventory）→ 仍被拒，
         这是既有配置事实，如实打印，不是本版引入
"""
import ast
import os
import sqlite3
import sys

STAGE = "/tmp/v848-stage"
sys.path.insert(0, STAGE)

ENDPOINTS = [
    ("/api/approvals/purchase/12/submit", "create"),
    ("/api/approvals/purchase/12/approve", "create"),
    ("/api/approvals/purchase/12/reject", "create"),
    ("/api/approvals/pending", "read"),
    ("/api/approvals/flows", "read"),
    ("/api/approvals/flows/purchase", "update"),
]

fails = []


def ok(cond, label):
    print("  %s %s" % ("✅" if cond else "❌", label))
    if not cond:
        fails.append(label)


def pmap_of(path):
    t = ast.parse(open(path, encoding="utf-8").read())
    for n in t.body:
        if isinstance(n, ast.Assign) and any(
                isinstance(x, ast.Name) and x.id == "_PATH_MODULE_MAP" for x in n.targets):
            return ast.literal_eval(n.value)
    raise SystemExit("找不到 _PATH_MODULE_MAP: " + path)


def resolve(pmap, path):
    for prefix, mod in pmap.items():
        if path.startswith(prefix):
            return mod
    return None


old = pmap_of(os.path.join(STAGE, "server.py.prod"))
new = pmap_of(os.path.join(STAGE, "server.py"))
print("映射条数：旧 %d / 新 %d" % (len(old), len(new)))
ok(len(new) == len(old) + 1, "只新增 1 条映射（没有顺手改别的）")
ok(set(old.items()) <= set(new.items()), "既有 311 条键值逐字未改")

print("\nA 组：旧版精确复现（应为 None）")
for p, _ in ENDPOINTS:
    ok(resolve(old, p) is None, "旧 %s → None" % p)

print("\nB 组：新版六个端点全部命中 inventory")
for p, _ in ENDPOINTS:
    ok(resolve(new, p) == "inventory", "新 %s → inventory" % p)

print("\nC 组：既有 311 键逐条回归（新旧裁决必须全等）")
diff = []
for k, v in old.items():
    probe = k + "/__v848_probe__"
    a, b = resolve(old, probe), resolve(new, probe)
    if a != b:
        diff.append((k, a, b))
ok(not diff, "311 条既有前缀裁决零变化（差异 %d 条）%s" % (len(diff), diff[:3]))

print("\nD 组：真实 core._check_perm + tenant_1 权限表")
import core

master = sqlite3.connect("file:/opt/hergent-erp/erp.db?mode=ro", uri=True)
master.row_factory = sqlite3.Row
urow = master.execute("SELECT * FROM users WHERE username='boss' AND role='boss' LIMIT 1").fetchone()
boss = dict(urow) if urow else {"role": "boss", "roles": ""}

table = core.perms_for(1)
print("  tenant_1 权限表角色：%s" % ", ".join(sorted(table.keys())))
print("  boss 形态：%s / inventory=%s"
      % (type(table.get("boss")).__name__, table.get("boss") if isinstance(table.get("boss"), list) else "dict"))

for p, action in ENDPOINTS:
    mod = resolve(new, p)
    got = core._check_perm(boss, mod, action, tenant_id=1)
    ok(got is True, "boss %-6s %s → 放行" % (action, p))

# 反向断言：不能因为想让接口通，就把模块归到人人都有份的 data
ok(core._check_perm({"role": "distributor", "roles": ""}, "inventory", "read", tenant_id=1) is False,
   "distributor 访问 inventory 仍被拒（反向）")
ok(core._check_perm({"role": "distributor", "roles": ""}, "data", "read", tenant_id=1) is True,
   "distributor 确有 data（证明若错误归 data 就会越权）")

for role in ("accountant", "supervisor"):
    got = core._check_perm({"role": role, "roles": ""}, "inventory", "read", tenant_id=1)
    print("  ℹ️ %-12s → inventory read = %s（tenant_1 现状，本版未改权限数据）" % (role, got))

print("\n" + "=" * 66)
if fails:
    print("❌ 探针失败 %d 项：" % len(fails))
    for f in fails:
        print("   -", f)
    sys.exit(1)
print("✅ v848 staging 探针全绿（A/B/C/D 共 %d 条断言）"
      % (2 + len(ENDPOINTS) * 2 + 1 + len(ENDPOINTS) + 2))
