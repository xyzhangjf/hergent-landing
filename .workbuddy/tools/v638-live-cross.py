"""v638 真机：模型拿到「多列 by」的工具描述后，会不会一次调完交叉统计。

走 Hermes 网关的 OpenAI 兼容端点（独立 api 会话，不碰老板的 web/企微会话）。
判据 = 会话里 spreadsheet_query 的**实际入参**（by 是否含两列、是否只调一次）。
"""
import json, sqlite3, time, urllib.request

KEY = "hergent-gw2-310f1c790c974fec580e14aac56e6882fcb774c9d6cb2582"
URL = "http://127.0.0.1:18765/v1/chat/completions"
FID = "60215249900c448e9c4c105d1174259a"

prompt = (
    "用读表工具帮我做一份交叉统计：这份文件 file_id=%s，工作表「销售结算明细表」，"
    "按「业务员 × 客户渠道」交叉汇总「结算金额」。只要结果，不要解释过程。" % FID
)

body = json.dumps({
    "model": "hermes-agent",
    "messages": [{"role": "user", "content": prompt}],
    "stream": False,
}).encode()

req = urllib.request.Request(URL, data=body, headers={
    "Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
t0 = time.time()
with urllib.request.urlopen(req, timeout=240) as r:
    d = json.loads(r.read().decode())
print("耗时 %.1fs" % (time.time() - t0))
out = (d.get("choices") or [{}])[0].get("message", {}).get("content", "")
print("--- 回复前 600 字 ---")
print(out[:600])

# 从 Hermes 状态库读这次会话的工具调用（最硬的证据）
db = "/root/.hermes/state.db"
c = sqlite3.connect(db)
c.row_factory = sqlite3.Row
cols = [r[1] for r in c.execute("pragma table_info(messages)")]
print("\nmessages 列:", cols)
rows = list(c.execute("select * from messages order by rowid desc limit 80"))
calls = []
for r in rows:
    d = dict(r)
    blob = " ".join(str(d.get(k) or "") for k in ("content", "tool_calls", "tool_name", "tool_args"))
    if "spreadsheet_query" in blob or "spreadsheet_summary" in blob:
        calls.append(d)
print("命中工具调用的消息数:", len(calls))
for d in calls[:6]:
    s = json.dumps({k: (str(v)[:300]) for k, v in d.items()}, ensure_ascii=False)
    print("  ", s[:600])
