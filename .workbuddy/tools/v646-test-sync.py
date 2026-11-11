#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v646 单测：IM 会话同步必须同时覆盖「根实例 state.db」与「租户老 state.db」。

判定（三条都要过）：
  1. 根库里的企微会话（21:47「我现在在企微给你发信息」）能同步进来
  2. 老库里的企微历史（09-11 会话，1507 条）没丢
  3. 非平台租户（t10）调用不报错、且只扫一个库（去重生效）
"""
import os, sys, sqlite3, shutil, tempfile

sys.path.insert(0, "/opt/hergent-erp")
os.chdir("/opt/hergent-erp")

# core.py 需要 ERP_SECRET 等运行时变量（后端由 systemd 注入）
for _line in open("/opt/hergent-erp/.env", encoding="utf-8"):
    _line = _line.strip()
    if _line and not _line.startswith("#") and "=" in _line:
        _k, _v = _line.split("=", 1)
        os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))

import routers.ai_assist as ai
import hermes_tenants as ht

TMP = tempfile.mkdtemp(prefix="v646-")
FAKE = os.path.join(TMP, "tenant_1_copy.db")

src = sqlite3.connect("file:/opt/hergent-erp/tenant_1.db?mode=ro", uri=True)
ddl = src.execute(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='chat_sessions'"
).fetchone()[0]
src.close()

c = sqlite3.connect(FAKE)
c.row_factory = sqlite3.Row
c.execute(ddl)
c.commit()

print("== 路径口径 ==")
print("  _host_home(1) =", ht._host_home(1))
print("  home_for(1)   =", ht.home_for(1))
print("  _host_home(10)=", ht._host_home(10))
print("  home_for(10)  =", ht.home_for(10))
assert str(ht._host_home(1)) == "/root/.hermes", "平台租户必须指根实例"
assert ht._host_home(10) == ht.home_for(10), "非平台租户必须 identity"

print("\n== 执行 _sync_im_sessions(c, 1) ==")
n = ai._sync_im_sessions(c, 1)
print("  同步条数:", n)
assert n >= 2, "应同时同步根库 1 条 + 老库 1 条，实际 %s" % n

rows = {r["session_id"]: r for r in c.execute(
    "SELECT session_id, title, messages_json, updated_at FROM chat_sessions"
)}
print("  chat_sessions 里的 IM 会话:", list(rows.keys()))

NEW = "im:wecom:20261020_214705_472cb39e"     # 根库：合并后老板发的那条
OLD = "im:wecom:20260911_153316_f57750b7"     # 老库：合并前的企微历史

print("\n-- 判定 1：根库新会话 --")
assert NEW in rows, "🔴 根实例的企微会话没同步进来（用户报的就是这个）"
assert "我现在在企微给你发信息" in rows[NEW]["messages_json"], "新会话内容缺失"
assert "收到了，通道正常" in rows[NEW]["messages_json"], "副驾的回复缺失"
print("  ✅ 新会话已落库，含老板提问 + 副驾回复，updated_at =", rows[NEW]["updated_at"])

print("\n-- 判定 2：老库历史没丢 --")
assert OLD in rows, "🔴 老库的企微历史丢了（回归）"
import json
old_msgs = json.loads(rows[OLD]["messages_json"])
assert len(old_msgs) > 100, "老会话消息数异常：%d" % len(old_msgs)
assert all("created_at" in m for m in old_msgs[:50]), "v636 的时间字段回退了"
print("  ✅ 老会话 %d 条消息仍在，时间字段完好" % len(old_msgs))

print("\n-- 判定 3：非平台租户不炸 --")
n10 = ai._sync_im_sessions(c, 10)
print("  tenant=10 同步条数:", n10)
assert isinstance(n10, int), "必须返回 int"

print("\n-- 判定 4：幂等（连跑两次不重复）--")
n_again = ai._sync_im_sessions(c, 1)
cnt = c.execute("SELECT COUNT(*) FROM chat_sessions WHERE session_id=?", (NEW,)).fetchone()[0]
assert cnt == 1, "重复插入：%d 行" % cnt
print("  ✅ 第二次同步后仍 1 行，upsert 正常")

print("\n-- 判定 5：updated_at 不是 now（v636 回归）--")
u = rows[NEW]["updated_at"]
assert u.startswith("2026-10-20 21:47"), "updated_at 被写成 now 了：%s" % u
print("  ✅ updated_at =", u, "（= 最后一条真实消息时间）")

print("\n🎉 5/5 PASS")
shutil.rmtree(TMP, ignore_errors=True)
