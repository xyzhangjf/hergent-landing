#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""按 session id 打印会话全文（只读）"""
import json
import sqlite3
import sys

sid = int(sys.argv[1])
c = sqlite3.connect("file:/opt/hergent-erp/tenant_1.db?mode=ro", uri=True)
row = c.execute("SELECT id, title, updated_at, messages_json FROM chat_sessions WHERE id=?",
                (sid,)).fetchone()
if not row:
    print("no session", sid)
    sys.exit(1)
_id, title, ua, mj = row
print("会话 %s | %s | %s" % (_id, title, ua))
msgs = json.loads(mj or "[]")
print("消息条数 = %d\n" % len(msgs))
for i, m in enumerate(msgs):
    role = m.get("role")
    content = str(m.get("content") or "")
    print("【%d】【%s】" % (i, role))
    print(content[:2500])
    for k in ("card", "clarify", "tools", "files"):
        if m.get(k):
            print("   <%s> %s" % (k, json.dumps(m[k], ensure_ascii=False)[:400]))
    print("-" * 70)