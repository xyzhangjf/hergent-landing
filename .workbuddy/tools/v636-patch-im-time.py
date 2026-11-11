#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v636：IM（企微/飞书…）会话同步进 Web 历史时，把 Hermes 的 `timestamp` 一起搬过来。

🔴 病根（实测 tenant_1.db）
    `im:wecom:20260911_153316_f57750b7` 共 171 条消息，`created_at` **缺 171 条**（100%）。
    而 Hermes `state.db.messages` 每行都有 `timestamp REAL`（unix 秒，带小数）。
    旧的 `_sync_im_sessions` 只 `SELECT role, content` ⇒ 时间在同步那一步被丢掉，
    前端 `v-if="m.created_at"` 判定没有 ⇒ 气泡里一个时间都不显示。

🔴 顺带修 `updated_at`：旧代码写 `datetime.now()` ⇒ **每次打开历史面板都被刷新成"刚刚"**
   ⇒ 企微会话永远钉在列表最顶。改用该会话最后一条消息的真实时间。
"""
import sys

P = "/opt/hergent-erp/routers/ai_assist.py"
s = open(P, encoding="utf-8").read()

if "# v636:created_at" in s:
    print("ALREADY_PATCHED")
    sys.exit(0)

OLD = '''                rows = hc.execute(
                    "SELECT role, content FROM messages WHERE session_id=? "
                    "AND COALESCE(active,1)=1 ORDER BY timestamp ASC, id ASC",
                    (s["id"],),
                ).fetchall()
                msgs = []
                for m in rows:
                    if (m["role"] or "") not in ("user", "assistant"):
                        continue
                    txt = _strip_protocol_fences(m["content"])
                    if txt:
                        msgs.append({"role": m["role"], "content": txt})
                if not msgs:
                    continue
                title = (_strip_protocol_fences(s["title"]) or "").strip() or msgs[0]["content"][:20]
                c.execute(
                    "INSERT INTO chat_sessions (user_id, session_id, title, messages_json, updated_at) "
                    "VALUES (?,?,?,?,?) "
                    "ON CONFLICT(user_id, session_id) DO UPDATE SET "
                    "title=excluded.title, messages_json=excluded.messages_json, "
                    "updated_at=excluded.updated_at",
                    (owner, sid, f"[{src}] {title}"[:60],
                     json.dumps(msgs, ensure_ascii=False),
                     datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
                )'''

NEW = '''                # v636:created_at —— 必须把 `timestamp` 一起 select 出来（旧的只取 role/content，
                #   时间在同步这一步就丢了 ⇒ Web 端企微会话每条消息都没有时间，实测 171/171 全缺）。
                rows = hc.execute(
                    "SELECT role, content, timestamp FROM messages WHERE session_id=? "
                    "AND COALESCE(active,1)=1 ORDER BY timestamp ASC, id ASC",
                    (s["id"],),
                ).fetchall()
                msgs = []
                last_ms = 0
                for m in rows:
                    if (m["role"] or "") not in ("user", "assistant"):
                        continue
                    txt = _strip_protocol_fences(m["content"])
                    if txt:
                        item = {"role": m["role"], "content": txt}
                        # Hermes 存的是 unix **秒**（REAL，带小数）；前端要毫秒整数。
                        try:
                            ts = float(m["timestamp"])
                        except (TypeError, ValueError):
                            ts = 0.0
                        if ts > 1e9:                      # 只认看起来像真实时间的值（>2001 年）
                            ms = int(ts * 1000)
                            item["created_at"] = ms
                            last_ms = max(last_ms, ms)
                        msgs.append(item)
                if not msgs:
                    continue
                title = (_strip_protocol_fences(s["title"]) or "").strip() or msgs[0]["content"][:20]
                # v636:updated_at —— 旧代码写 datetime.now() ⇒ 每打开一次历史面板，
                #   这条 IM 会话就被改成"刚刚"，永远钉在列表最顶上（实测：一条 9-11 的会话
                #   显示成今天）。改用该会话最后一条真实消息的时间；拿不到才退回 now。
                if last_ms:
                    upd = datetime.fromtimestamp(last_ms / 1000.0).strftime("%Y-%m-%d %H:%M:%S")
                else:
                    upd = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                c.execute(
                    "INSERT INTO chat_sessions (user_id, session_id, title, messages_json, updated_at) "
                    "VALUES (?,?,?,?,?) "
                    "ON CONFLICT(user_id, session_id) DO UPDATE SET "
                    "title=excluded.title, messages_json=excluded.messages_json, "
                    "updated_at=excluded.updated_at",
                    (owner, sid, f"[{src}] {title}"[:60],
                     json.dumps(msgs, ensure_ascii=False),
                     upd),
                )'''

assert OLD in s, "anchor not found"
s = s.replace(OLD, NEW, 1)
open(P, "w", encoding="utf-8").write(s)
print("PATCHED")
