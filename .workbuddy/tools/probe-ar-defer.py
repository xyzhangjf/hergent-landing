#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""侦察：副驾「应收款明细 → 报告+导入」为何只给步骤（只读，不改任何数据）"""
import json
import sqlite3

ERP = "/opt/hergent-erp/erp.db"
T1 = "/opt/hergent-erp/tenant_1.db"


def q(db, sql, args=()):
    c = sqlite3.connect("file:%s?mode=ro" % db, uri=True)
    try:
        return c.execute(sql, args).fetchall()
    finally:
        c.close()


print("=== ① ai_mode / system_config ===")
try:
    for k, v in q(ERP, "SELECT key, value FROM system_config WHERE key LIKE '%ai%' OR key LIKE '%mode%'"):
        print("  %s = %s" % (k, repr(v)[:150]))
except Exception as e:
    print("  ERR", e)

print("\n=== ② chat_sessions 最近 8 条 ===")
try:
    for r in q(T1, "SELECT id, title, updated_at FROM chat_sessions ORDER BY updated_at DESC LIMIT 8"):
        print("  ", r)
except Exception as e:
    print("  ERR", e)

print("\n=== ③ 含「应收 / 导入 / 明细」的会话原文 ===")
try:
    rows = q(T1, "SELECT id, title, updated_at, messages_json FROM chat_sessions "
                 "ORDER BY updated_at DESC LIMIT 80")
except Exception as e:
    print("  ERR", e)
    rows = []

hit = 0
for sid, title, ua, mj in rows:
    blob = (mj or "") + (title or "")
    if not any(k in blob for k in ("应收", "导入", "明细", "对账")):
        continue
    hit += 1
    print("-" * 78)
    print("会话 %s | %s | %s" % (sid, title, ua))
    try:
        msgs = json.loads(mj or "[]")
    except Exception as e:
        print("  JSON ERR", e)
        continue
    print("  消息条数 =", len(msgs))
    for m in msgs[-6:]:
        role = m.get("role")
        content = str(m.get("content") or "")
        extra = []
        for k in ("card", "clarify", "tools", "files"):
            if m.get(k):
                extra.append("%s=%s" % (k, json.dumps(m[k], ensure_ascii=False)[:200]))
        print("  [%s] %s" % (role, content[:1400]))
        if extra:
            print("        附加: %s" % " | ".join(extra))
    if hit >= 3:
        break

if not hit:
    print("  最近 80 条会话里没有命中关键词")

print("\n=== ④ ai_advice_log 最近 10 条（留痕通道现状）===")
try:
    for r in q(T1, "SELECT id, task_type, ai_source, status, created_at FROM ai_advice_log "
                   "ORDER BY id DESC LIMIT 10"):
        print("  ", r)
except Exception as e:
    print("  ERR", e)

print("\n=== ⑤ 可复用的留痕/审核表是否存在 ===")
try:
    names = [x[0] for x in q(T1, "SELECT name FROM sqlite_master WHERE type='table'")]
    for t in ("ai_advice_log", "audit_logs", "llm_call_log", "review_trust_levels",
              "recipe_proposals", "chat_sessions", "receivables"):
        print("  %-22s %s" % (t, "✅存在" if t in names else "❌不存在"))
except Exception as e:
    print("  ERR", e)