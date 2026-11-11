"""v638 真机②：表头在第 5 行（舟谱筛选栏形态）的文件，副驾能不能读出来 + 交叉统计。
文件直接放进 boss(uid=2) 的 chat_files 目录（file_id 命名规则与真实上传一致），
验证完立刻删除。
"""
import json, os, sqlite3, sys, time, urllib.request
import openpyxl

FID = "deadeef0" * 4            # 32 hex
DEST = "/opt/hergent-erp/data/chat_files/2/%s.xlsx" % FID
KEY = "hergent-gw2-310f1c790c974fec580e14aac56e6882fcb774c9d6cb2582"

# ---- 1) 造一个舟谱形态的文件：标题 + 3 行筛选条件 + 表头在第 5 行
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "销售流水"
ws.append(["销售流水明细表"])
ws.append(["筛选条件：2026-09-01 至 2026-09-30"])
ws.append(["客户渠道：全部；业务员：全部"])
ws.append(["导出时间：2026-10-20 09:00"])
ws.append(["业务员", "客户渠道", "客户名称", "结算数量", "结算金额"])
data = [
    ("程欢欢", "校园", "东风超市", 10, 1200.5),
    ("程欢欢", "社区", "佳佳便利", 6, 800),
    ("程欢欢", "校园", "一中超市", 4, 400.5),
    ("刘小顶", "校园", "一中食堂", 18, 2200),
    ("刘小顶", "校园", "二中食堂", 2, 300),
    ("刘小顶", "餐饮", "老王饭店", 5, 750),
]
for r in data:
    ws.append(list(r))
wb.save(DEST)
print("已放置测试文件:", DEST)

# ---- 2) 让副驾读它
prompt = ("这份文件 file_id=%s 是舟谱导出的销售流水（前面几行是标题和筛选条件）。"
          "请按「业务员 × 客户渠道」交叉汇总「结算金额」，只要结果。" % FID)
body = json.dumps({"model": "hermes-agent",
                   "messages": [{"role": "user", "content": prompt}],
                   "stream": False}).encode()
req = urllib.request.Request("http://127.0.0.1:18765/v1/chat/completions", data=body,
                             headers={"Authorization": "Bearer " + KEY,
                                      "Content-Type": "application/json"})
t0 = time.time()
with urllib.request.urlopen(req, timeout=240) as r:
    d = json.loads(r.read().decode())
print("耗时 %.1fs" % (time.time() - t0))
out = ((d.get("choices") or [{}])[0].get("message") or {}).get("content", "")
print("--- 回复 ---\n" + out[:700])

# ---- 3) 读这次会话的工具入参（判 by 是否两列、header_row 是否传了）
c = sqlite3.connect("/root/.hermes/state.db"); c.row_factory = sqlite3.Row
rows = list(c.execute("select * from messages where role='assistant' order by rowid desc limit 30"))
calls = []
for r in rows:
    tc = r["tool_calls"]
    if not tc or tc == "None":
        continue
    try:
        for it in json.loads(tc):
            fn = it.get("function") or {}
            if "spreadsheet" in (fn.get("name") or ""):
                calls.append((fn.get("name"), fn.get("arguments")))
    except Exception:
        pass
print("\n--- 工具调用（倒序）---")
for name, args in calls[:4]:
    print(name, "←", args)

# ---- 4) 清理
os.remove(DEST)
print("\n已删除测试文件")
