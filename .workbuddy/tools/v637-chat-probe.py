import sqlite3, json, datetime
DB = "/opt/hergent-erp/tenant_1.db"
c = sqlite3.connect(DB)
c.row_factory = sqlite3.Row
print("COLS", [r[1] for r in c.execute("pragma table_info(chat_sessions)")])
rows = list(c.execute("select user_id, session_id, title, updated_at, role_id, length(messages_json) as n from chat_sessions order by updated_at desc"))
print("TOTAL", len(rows))
for r in rows[:30]:
    print("%s | u=%s | role=%r | upd=%s | len=%s | %s" % (r["session_id"], r["user_id"], r["role_id"], r["updated_at"], r["n"], (r["title"] or "")[:36]))
print("--- 按 user 汇总")
for r in c.execute("select user_id, count(*) n, max(updated_at) mx from chat_sessions group by user_id"):
    print(dict(r))
print("--- role_id 分布")
for r in c.execute("select role_id, count(*) n from chat_sessions group by role_id"):
    print(dict(r))
