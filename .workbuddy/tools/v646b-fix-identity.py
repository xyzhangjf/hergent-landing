#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v646b: 平台租户的 CLI 子调用不能切身份。

v646 把 `_run` 的 home 改成 `_host_home` 后暴露了这个坑：
`_identity_kwargs(1)` 仍返回 `sudo -n -u hergent_t1`，而她的 HERMES_HOME
是 /root/.hermes（属 hergent，0700）⇒ hermes 启动即崩，**推送全部失败**。
实测：2026-10-20 22:44:38 库存预警 `send 失败 tenant=1 tgt=wecom`。

修法：平台租户返回 []（沿用后端自身身份 hergent，它才是 /root/.hermes 的属主）。
"""
import sys, os, shutil

HT = "/opt/hergent-erp/hermes_tenants.py"
APPLY = "--apply" in sys.argv

src = open(HT, encoding="utf-8").read()

OLD = '''    账号不存在时返回 `[]` ⇒ 退化为当前身份（hergent），保证功能不中断。
    """
    acc = tenant_account(tenant_id)
    if not acc:
        return []
    return ["sudo", "-n", "-u", acc[0], "--preserve-env", "--"]'''

NEW = '''    账号不存在时返回 `[]` ⇒ 退化为当前身份（hergent），保证功能不中断。
    🔴 v646：**平台租户（1）也必须退化为当前身份**。合并后它的 home 是
       `/root/.hermes`（属主 hergent ＝ 后端自身），而 `hergent_t1` 进不去
       ⇒ 切身份会让 hermes 一启动就崩。实测 2026-10-20 22:44:38
       库存预警推送全部失败（`send 失败 tenant=1 tgt=wecom`），不是推测。
    """
    if is_platform_tenant(tenant_id):
        return []
    acc = tenant_account(tenant_id)
    if not acc:
        return []
    return ["sudo", "-n", "-u", acc[0], "--preserve-env", "--"]'''

n = src.count(OLD)
if n != 1:
    print("❌ 期望 1 处匹配，实际 %d 处，未写入" % n)
    sys.exit(1)
print("✓ _identity_kwargs 平台分支匹配")

if not APPLY:
    print("（dry-run）")
    sys.exit(0)

bak = HT + ".bak-v646b"
if not os.path.exists(bak):
    shutil.copy2(HT, bak)
    print("  备份", bak)
open(HT, "w", encoding="utf-8").write(src.replace(OLD, NEW))
print("  已写", HT)
