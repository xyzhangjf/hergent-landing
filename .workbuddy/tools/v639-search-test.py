# -*- coding: utf-8 -*-
"""v639 后端单测：search_chat 的消息级命中。
不启服务，直接调真函数：monkeypatch _auth + db.get_db 指向真租户库。"""
import sys, os, json, sqlite3, contextlib

sys.path.insert(0, "/opt/hergent-erp")
os.chdir("/opt/hergent-erp")

import routers.ai_assist as A

DB = "/opt/hergent-erp/tenant_1.db"

@contextlib.contextmanager
def fake_get_db():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    try:
        yield c
    finally:
        c.close()

A._auth = lambda r: {"username": "boss"}
A.db.get_db = fake_get_db

ok = fail = 0
def chk(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1; print("  PASS", name, extra)
    else:
        fail += 1; print("  FAIL", name, extra)

# ---------- 1) 命中「平凡」----------
r = A.search_chat(None, q="平凡", limit=10, msg_limit=60)
print("\n[1] q=平凡 → msgs=%d hits=%d" % (len(r["msgs"]), len(r["hits"])))
chk("返回 msgs/hits 两路", "msgs" in r and "hits" in r)
chk("有消息级命中", len(r["msgs"]) > 0)
if r["msgs"]:
    h = r["msgs"][0]
    chk("字段齐全", all(k in h for k in ("session_id","title","role_id","idx","role","created_at","pre","hit","post")))
    chk("hit 是命中词", "平凡" in h["hit"], repr(h["hit"]))
    chk("三段能拼回原句", (h["pre"] + h["hit"] + h["post"]).replace("…","").find("平凡") >= 0)
    # idx 必须指向真实那条消息
    c = sqlite3.connect(DB)
    mj = c.execute("select messages_json from chat_sessions where session_id=?", (h["session_id"],)).fetchone()[0]
    msgs = json.loads(mj or "[]")
    chk("idx 落在真消息上", 0 <= h["idx"] < len(msgs) and "平凡" in (msgs[h["idx"]].get("content") or ""),
        "idx=%s 内容=%r" % (h["idx"], (msgs[h["idx"]].get("content") or "")[:24]))
    c.close()

# ---------- 2) 会话级结构未变 ----------
print("\n[2] 会话级兼容")
if r["hits"]:
    chk("hits 仍有 snippets", "snippets" in r["hits"][0])

# ---------- 3) 无命中 ----------
r0 = A.search_chat(None, q="zzz这个词不可能存在qqq", limit=10)
print("\n[3] 无命中 → msgs=%d hits=%d" % (len(r0["msgs"]), len(r0["hits"])))
chk("无命中返回空数组", r0["msgs"] == [] and r0["hits"] == [])

# ---------- 4) 空 q ----------
r1 = A.search_chat(None, q="  ", limit=10)
chk("空 q 短路", r1["msgs"] == [] and r1["hits"] == [])

# ---------- 5) 时间倒序（有时间的在前） ----------
r2 = A.search_chat(None, q="工资", limit=20, msg_limit=60)
print("\n[5] q=工资 → msgs=%d" % len(r2["msgs"]))
ts = [float(x["created_at"] or 0) for x in r2["msgs"]]
timed = [t for t in ts if t > 0]
chk("有时间的结果严格倒序", all(timed[i] >= timed[i+1] for i in range(len(timed)-1)), str(timed[:5]))
chk("无时间的沉到末尾", all(t == 0 for t in ts[len(timed):]) if timed else True)

# ---------- 6) 特殊字符不炸（正则转义） ----------
r3 = A.search_chat(None, q="9月*（结算）", limit=5)
chk("含正则元字符不抛异常", isinstance(r3["msgs"], list))

# ---------- 7) 大小写不敏感 ----------
c = sqlite3.connect(DB)
row = c.execute("select messages_json from chat_sessions where messages_json like '%Excel%' or messages_json like '%excel%' limit 1").fetchone()
c.close()
if row:
    ra = A.search_chat(None, q="excel", limit=10, msg_limit=10)
    rb = A.search_chat(None, q="EXCEL", limit=10, msg_limit=10)
    chk("大小写结果一致", len(ra["msgs"]) == len(rb["msgs"]), "%d vs %d" % (len(ra["msgs"]), len(rb["msgs"])))

# ---------- 8) msg_limit 生效 ----------
r4 = A.search_chat(None, q="单", limit=20, msg_limit=3)
chk("msg_limit 上限生效", len(r4["msgs"]) <= 3, "n=%d" % len(r4["msgs"]))

print("\n==== %d passed, %d failed ====" % (ok, fail))
sys.exit(0 if fail == 0 else 1)
