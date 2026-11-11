#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v635b：让「只服务网页副驾」的租户不需要平台渠道凭证也能启网关。"""
import sys

P = "/opt/hergent-erp/hermes_tenants.py"
s = open(P, encoding="utf-8").read()
if "def _has_api_server" in s:
    print("ALREADY_PATCHED")
    sys.exit(0)

HELPER = '''def _has_api_server(tenant_id) -> bool:
    """该租户是否配了副驾 HTTP 出口（config.yaml 的 platforms.api_server）。

    v635：web 副驾按租户路由到独立实例，**这类租户不需要平台渠道凭证**
    （没接企微/飞书，只服务网页端）。原「至少一个渠道」门槛会把它们挡在门外。
    """
    cfg = _read_tenant_config(tenant_id)
    node = (cfg.get("platforms") or {}).get("api_server") or {}
    extra = node.get("extra") or {}
    return bool(node.get("enabled", True)) and bool(extra.get("port")) and bool(extra.get("key"))


def enabled_channels(tenant_id) -> list:'''
assert "def enabled_channels(tenant_id) -> list:" in s
s = s.replace("def enabled_channels(tenant_id) -> list:", HELPER, 1)

OLD1 = '''    if not enabled_channels(tenant_id):
        return {"ok": False, "state": "disconnected", "msg": "请先保存至少一个渠道的凭证"}'''
NEW1 = '''    if not enabled_channels(tenant_id) and not _has_api_server(tenant_id):
        return {"ok": False, "state": "disconnected", "msg": "请先保存至少一个渠道的凭证"}'''
assert OLD1 in s
s = s.replace(OLD1, NEW1, 1)

OLD2 = '''    if not enabled_channels(tenant_id):
        return None'''
NEW2 = '''    if not enabled_channels(tenant_id) and not _has_api_server(tenant_id):
        return None'''
assert OLD2 in s
s = s.replace(OLD2, NEW2, 1)

open(P, "w", encoding="utf-8").write(s)
print("PATCHED")
