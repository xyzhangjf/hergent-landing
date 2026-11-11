#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""看单条消息的尾部（只读）"""
import json
import sqlite3
import sys

sid, idx = int(sys.argv[1]), int(sys.argv[2])
tail = int(sys.argv[3]) if len(sys.argv) > 3 else 1200
c = sqlite3.connect("file:/opt/hergent-erp/tenant_1.db?mode=ro", uri=True)
mj = c.execute("SELECT messages_json FROM chat_sessions WHERE id=?", (sid,)).fetchone()[0]
msgs = json.loads(mj or "[]")
m = msgs[idx]
content = str(m.get("content") or "")
print("role=%s 全文长度=%d" % (m.get("role"), len(content)))
print("=== 尾部 %d 字 ===" % tail)
print(content[-tail:])
print("\n=== 该消息所有键 ===")
for k, v in m.items():
    if k == "content":
        continue
    print("  %s = %s" % (k, json.dumps(v, ensure_ascii=False)[:300]))