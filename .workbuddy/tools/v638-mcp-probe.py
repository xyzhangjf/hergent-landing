import sys, json, glob, os
sys.path.insert(0, "/opt/hergent-mcp-spreadsheet")
sys.path.insert(0, "/opt/hergent-mcp-spreadsheet/stubs")
import server

# 找一份真实上传的 file_id（chat_files 下 32 位 hex 文件名）
fid = None
for p in sorted(glob.glob("/opt/hergent-erp/data/chat_files/*/*.xlsx"), key=os.path.getmtime, reverse=True):
    b = os.path.basename(p)
    if len(b.split(".")[0]) == 32:
        fid = b.split(".")[0]; break
print("file_id =", fid)

s = server.spreadsheet_summary(fid)
print("[summary]", json.dumps(s, ensure_ascii=False)[:400])

r = server.spreadsheet_query(fid, "groupby", by="业务员,客户渠道", column="结算金额")
print("[交叉 groupby] groups =", r.get("group_count"), "truncated =", r.get("truncated"))
print("  样例:", json.dumps(r.get("groups", [])[:2], ensure_ascii=False))
assert r.get("group_count", 0) > 0 and "error" not in r, r
print("OK")
