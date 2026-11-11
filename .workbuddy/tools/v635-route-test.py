#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v635 验收：在「租户 10」上下文里直接调副驾处理函数，确认它打到 18810 隔离实例。

为什么不用 HTTP 打接口：demo 租户是 readonly，RBAC 中间件会在进入 handler 之前就把
POST 拦掉（READONLY_TENANT），根本到不了代理层。本脚本绕过中间件、保留真实 handler
与真实租户上下文（`db.tenant_scope`），验证的就是「路由分支」这一件事。
"""
import asyncio
import json
import os
import sys

BASE = "/opt/hergent-erp"
os.chdir(BASE)
sys.path.insert(0, BASE)

# 后端环境（ERP_SECRET 等在 .env 里）
for ln in open(os.path.join(BASE, ".env"), encoding="utf-8"):
    ln = ln.strip()
    if not ln or ln.startswith("#") or "=" not in ln:
        continue
    k, v = ln.split("=", 1)
    os.environ.setdefault(k, v.strip().strip('"').strip("'"))

import logging
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


class FakeReq:
    """只实现 copilot_chat 用到的两个接口：headers 与 json()。"""

    def __init__(self, body, token):
        self._body = body
        from starlette.datastructures import Headers
        self.headers = Headers({"authorization": "Bearer " + token})
        self.cookies = {}
        self.client = None
        self.method = "POST"
        self.state = type("S", (), {})()

    async def json(self):
        return self._body


async def run(tenant_id, token, question):
    from db.connection import tenant_scope, get_tenant_context
    from routers.copilot_proxy import copilot_chat, _upstream_for

    print("── 目标租户 %s ──" % tenant_id)
    up = _upstream_for(tenant_id)
    print("上游解析：%s (isolated=%s)" % ((up or {}).get("url"), (up or {}).get("isolated")))

    body = {"messages": [{"role": "user", "content": question}], "stream": True}
    with tenant_scope(tenant_id):
        print("上下文租户：%s" % get_tenant_context())
        try:
            resp = await copilot_chat(FakeReq(body, token))
        except Exception as e:  # HTTPException 也在这里
            print("调用失败：%s: %s" % (type(e).__name__, e))
            return
        got = []
        async for chunk in resp.body_iterator:
            if isinstance(chunk, str):
                chunk = chunk.encode()
            got.append(chunk)
            if sum(len(x) for x in got) > 900:
                break
    raw = b"".join(got).decode("utf-8", "replace")
    # 抽出正文（delta.content）
    texts = []
    for line in raw.split("\n"):
        line = line.strip()
        if not line.startswith("data:"):
            continue
        pay = line[5:].strip()
        if pay == "[DONE]":
            continue
        try:
            j = json.loads(pay)
        except Exception:
            continue
        for ch in (j.get("choices") or []):
            t = ((ch.get("delta") or {}).get("content") or "")
            if t:
                texts.append(t)
    print("收到 %d 块，正文：%r" % (len(got), ("".join(texts))[:120]))
    print("原始前 200 字节：%s" % raw[:200].replace("\n", "\\n"))


async def main():
    tid = int(sys.argv[1])
    tok_file = sys.argv[2]
    token = open(tok_file, encoding="utf-8").read().strip()
    await run(tid, token, "只回四个字：隔离已生效")


asyncio.run(main())
