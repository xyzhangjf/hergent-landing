# -*- coding: utf-8 -*-
"""v639：/api/ai/search-chat 增补「消息级」命中（msgs），保持原 hits 字段不变。

为什么要动：原来只回会话级 hits（标题 + 最多 3 条 200 字片段），没有时间、没有角色、
也不知道命中的是第几条 ⇒ 前端做不了「搜到哪句话、什么时候、点进去定位」。
WorkBuddy 的会话搜索是消息级的（sender · time + 2 行片段 + 高亮）。

纯增量：hits 结构一字不改，老调用方零影响。
"""
import io
import re
import sys

P = "/opt/hergent-erp/routers/ai_assist.py"
src = io.open(P, encoding="utf-8").read()

# 1) import re（幂等）
if "\nimport re\n" not in src:
    src = src.replace("import json\nimport os\n", "import json\nimport os\nimport re\n", 1)
    assert "\nimport re\n" in src, "import re 插入失败"

START = '@router.get("/search-chat")'
END_MARK = 'return {"ok": True, "hits": hits}'
i = src.index(START)
j = src.index(END_MARK, i) + len(END_MARK)

NEW = '''@router.get("/search-chat")
def search_chat(request: Request, q: str = "", limit: int = 10, msg_limit: int = 60):
    """跨会话检索。

    两路结果（v639）：
      - hits：会话级（标题/片段），保持原结构，老前端零影响；
      - msgs：**消息级**命中（谁说的、什么时候、第几条、命中词左右文），供前端做
        「搜到哪句话 → 点进去定位到那条气泡」。WorkBuddy 的会话搜索就是消息级的。
    limit 管会话数，msg_limit 管消息条数（都做上限，避免一次拉回几千条把前端卡住）。
    """
    u = _auth(request)
    q = (q or "").strip()
    if not q:
        return {"ok": True, "hits": [], "msgs": []}
    pat = f"%{q}%"
    with db.get_db() as c:
        _ensure_sessions(c)
        rows = c.execute(
            "SELECT session_id, title, messages_json, updated_at, role_id FROM chat_sessions "
            "WHERE user_id=? AND (title LIKE ? OR messages_json LIKE ?) "
            "ORDER BY updated_at DESC LIMIT ?",
            (_who(u), pat, pat, min(max(limit, 1), 50)),
        ).fetchall()

    msg_cap = min(max(int(msg_limit or 60), 1), 200)
    hits = []
    msgs_out = []
    for r in rows:
        d = dict(r)
        role_id = d.pop("role_id", "") or ""
        try:
            msgs = json.loads(d.pop("messages_json") or "[]")
        except Exception:
            msgs = []

        # —— 会话级（原有口径，一字不改）——
        snippets = []
        for m in msgs:
            cc = (m or {}).get("content", "") if isinstance(m, dict) else str(m)
            if q in cc:
                snippets.append(cc[:200])
                if len(snippets) >= 3:
                    break
        d["snippets"] = snippets
        hits.append(d)

        # —— 消息级（v639 新增）——
        for idx, m in enumerate(msgs):
            if len(msgs_out) >= msg_cap:
                break
            if not isinstance(m, dict) or m.get("isSwitch"):
                continue            # 角色切换分隔线不是人说的话，搜它没意义
            txt = m.get("content") or ""
            if not txt or not isinstance(txt, str):
                continue
            sn = _search_snippet(txt, q)
            if not sn:
                continue
            msgs_out.append({
                "session_id": d.get("session_id") or "",
                "title": d.get("title") or "",
                "role_id": role_id,
                "idx": int(idx),
                "role": m.get("role") or "assistant",
                "created_at": m.get("created_at"),
                "pre": sn[0], "hit": sn[1], "post": sn[2],
            })
        if len(msgs_out) >= msg_cap:
            break

    # 有时间的按时间倒序（最近说的在前）；没有时间的（v521 前的老数据）沉到后面，
    # 保持它们原有的会话顺序，不做假时间。
    def _key(x):
        try:
            return float(x.get("created_at") or 0)
        except Exception:
            return 0.0
    timed = [x for x in msgs_out if _key(x) > 0]
    untimed = [x for x in msgs_out if _key(x) <= 0]
    timed.sort(key=_key, reverse=True)
    msgs_out = timed + untimed
    return {"ok": True, "hits": hits, "msgs": msgs_out}


def _search_snippet(text, q, ctx=36, tail=110):
    """取命中词周围的片段，切成 pre / hit / post 三段（前端直接高亮中间那段，
    不用在前端再做正则转义 —— 用户输入里带 * ( ) 之类也不会炸）。"""
    try:
        t = re.sub(r"\\s+", " ", str(text)).strip()
        m = re.search(re.escape(q), t, re.I)
        if not m:
            return None
        i, j = m.span()
        s = max(0, i - ctx)
        e = min(len(t), j + tail)
        pre = ("…" if s > 0 else "") + t[s:i]
        post = t[j:e] + ("…" if e < len(t) else "")
        return (pre, t[i:j], post)
    except Exception:
        return None
'''

src = src[:i] + NEW + src[j:]
io.open(P, "w", encoding="utf-8").write(src)

# 语法自检
import py_compile
try:
    py_compile.compile(P, doraise=True, cfile="/tmp/ai_assist_v639.pyc")
except Exception as e:
    print("SYNTAX FAIL", e)
    sys.exit(1)
print("PATCHED ok")
