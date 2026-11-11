#!/usr/bin/env python3
# v640b：修 cgroup 归属判据 —— /proc/<pid>/cgroup 是**相对挂载点**的路径
#   （形如 `0::/hergent_tenants/t10`），拿 `/sys/fs/cgroup/hergent_tenants/t10` 去比永远不等。
# 顺带：必须「整段相等」，不能用子串 —— `t1` 是 `t10` 的前缀。
import re

P = "/opt/hergent-erp/hermes_tenants.py"
s = open(P, encoding="utf-8").read()

A1 = '''def _tenant_cg(tenant_id) -> str:
    return "%s/t%d" % (TENANT_CG_ROOT, tenant_id)
'''
N1 = '''def _tenant_cg(tenant_id) -> str:
    """cgroupfs 里的绝对路径（给日志/报错看）。"""
    return "%s/t%d" % (TENANT_CG_ROOT, tenant_id)


def _tenant_cg_rel(tenant_id) -> str:
    """`/proc/<pid>/cgroup` 里那一段：**相对挂载点**，形如 `/hergent_tenants/t10`。

    🔴 踩过：拿绝对路径 `/sys/fs/cgroup/hergent_tenants/t10` 去比，永远不相等
       ⇒ `in_tenant_cgroup()` 恒 False ⇒ 每 60 秒白搬一次（还误报"新搬 3 个"）。
    """
    root = TENANT_CG_ROOT
    mnt = "/sys/fs/cgroup"
    if root.startswith(mnt):
        root = root[len(mnt):]
    return "%s/t%d" % (root, tenant_id)
'''
assert s.count(A1) == 1, "函数锚点不唯一"
s = s.replace(A1, N1)

A2 = '''    return ("::" + _tenant_cg(tenant_id)) in line
'''
N2 = '''    # 整段相等：`/hergent_tenants/t1` 是 `/hergent_tenants/t10` 的前缀，子串匹配会串号
    return line.split("::")[-1].strip() == _tenant_cg_rel(tenant_id)
'''
assert s.count(A2) == 1, "判据锚点不唯一"
s = s.replace(A2, N2)

open(P, "w", encoding="utf-8").write(s)
print("patched python OK")

# ---------- shell 侧同样的判据 ----------
Q = "/opt/hergent-erp/tools/tenant_cgroup.sh"
t = open(Q, encoding="utf-8").read()
A3 = '''  cur=$(sed -n 's/^0:://p' "$p/cgroup" 2>/dev/null)
  if [ "$cur" = "$CG" ]; then kept=$((kept + 1)); continue; fi'''
N3 = '''  # /proc/<pid>/cgroup 是**相对挂载点**的（`0::/hergent_tenants/t10`），不是 cgroupfs 绝对路径
  cur=$(sed -n 's/^0:://p' "$p/cgroup" 2>/dev/null)
  if [ "$cur" = "/hergent_tenants/t${TID}" ]; then kept=$((kept + 1)); continue; fi'''
assert t.count(A3) == 1, "shell 判据锚点不唯一"
t = t.replace(A3, N3)
open(Q, "w", encoding="utf-8").write(t)
print("patched shell OK")
