"""v706 HTTP 端到端：员工附件四件套（带真实 boss token，含越权断言）。"""
import base64
import json
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8700"
FAIL = []


def check(label, cond, extra=""):
    print(("  ✅ " if cond else "  ❌ ") + label + (f"  {extra}" if extra else ""))
    if not cond:
        FAIL.append(label)


def call(method, path, token, body=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", "Bearer " + token)
    if data:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            ctype = r.headers.get("Content-Type", "")
            try:
                return r.status, json.loads(raw), ctype, raw
            except Exception:
                return r.status, None, ctype, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw), e.headers.get("Content-Type", ""), raw
        except Exception:
            return e.code, None, e.headers.get("Content-Type", ""), raw


conn = sqlite3.connect("/opt/hergent-erp/erp.db")
row = conn.execute(
    "SELECT s.token, u.id, u.username, u.role FROM sessions s "
    "JOIN users u ON s.user_id=u.id WHERE u.role='boss' AND u.is_active=1 "
    "AND (s.expires_at='' OR datetime(s.expires_at) > datetime('now','localtime')) "
    "ORDER BY s.created_at DESC LIMIT 1").fetchone()
if not row:
    print("❌ 主库没有可用的 boss session，无法做 HTTP 测试")
    sys.exit(1)
token, uid, uname, role = row
print(f"  使用账号: {uname} (role={role})")
conn.close()

import os
os.chdir("/opt/hergent-erp")
sys.path.insert(0, "/opt/hergent-erp")
import erp_db as db  # noqa: E402

with db.tenant_scope(1):
    ids = [r["id"] for r in db.employee_list(include_inactive=1)]
if len(ids) < 2:
    print("❌ 员工不足 2 个，无法做越权断言")
    sys.exit(1)
eid, other = ids[0], ids[1]
print(f"  测试员工: {eid}（越权对照: {other}）")

print("\n=== 1) 列表（空）===")
st, js, _, _ = call("GET", f"/api/employees/{eid}/attachments", token)
check("GET 列表 200", st == 200, f"HTTP {st}")
check("返回 items/count/max_mb", isinstance(js, dict) and "items" in js and "max_mb" in js,
      str(js)[:120])
before = js.get("count") if isinstance(js, dict) else None

print("\n=== 2) 上传（PDF）===")
pdf_b64 = base64.b64encode(b"%PDF-1.4\nv706 http smoke\n%%EOF\n").decode()
st, js, _, _ = call("POST", f"/api/employees/{eid}/attachments", token,
                    {"filename": "劳动合同_v706测试.pdf", "data_b64": pdf_b64})
aid = (js or {}).get("id")
check("POST 上传 200 且回 id", st == 200 and bool(aid), f"HTTP {st} id={aid}")

print("\n=== 3) 上传非法内容（伪装成 PDF 的二进制）应被拒 ===")
bad = base64.b64encode(b"\x7fELF\x02\x01\x01\x00binary").decode()
st2, js2, _, _ = call("POST", f"/api/employees/{eid}/attachments", token,
                      {"filename": "evil.pdf", "data_b64": bad})
check("非法内容被拒（4xx）", 400 <= st2 < 500, f"HTTP {st2} {str(js2)[:80]}")

print("\n=== 4) 列表应有 1 条 ===")
st, js, _, _ = call("GET", f"/api/employees/{eid}/attachments", token)
items = (js or {}).get("items") or []
check("列表 200 且含新附件", st == 200 and any(x.get("id") == aid for x in items),
      f"count={len(items)}")

print("\n=== 5) 下载 ===")
st, js, ctype, raw = call("GET", f"/api/employees/{eid}/attachments/{aid}/download", token)
check("下载 200", st == 200, f"HTTP {st} ctype={ctype} len={len(raw)}")
check("下载内容与上传一致（PDF 头）", raw[:5] == b"%PDF-")

print("\n=== 6) 越权：用别的员工 id 拉这份附件 ⇒ 必须 404 ===")
st, js, _, _ = call("GET", f"/api/employees/{other}/attachments/{aid}/download", token)
check("跨员工下载被拒 404", st == 404, f"HTTP {st}")
st, js, _, _ = call("DELETE", f"/api/employees/{other}/attachments/{aid}", token)
check("跨员工删除被拒 404", st == 404, f"HTTP {st}")

print("\n=== 7) 删除（本人）===")
st, js, _, _ = call("DELETE", f"/api/employees/{eid}/attachments/{aid}", token)
check("DELETE 200", st == 200, f"HTTP {st}")
st, js, _, _ = call("GET", f"/api/employees/{eid}/attachments", token)
left = (js or {}).get("items") or []
check("删除后列表里没有了", all(x.get("id") != aid for x in left), f"count={len(left)}")

print("\n=== 8) 不存在的员工 ⇒ 404 ===")
st, js, _, _ = call("GET", "/api/employees/999999/attachments", token)
check("不存在员工 404", st == 404, f"HTTP {st}")

print("\n=== 9) 无 token ⇒ 401 ===")
req = urllib.request.Request(BASE + f"/api/employees/{eid}/attachments")
try:
    urllib.request.urlopen(req, timeout=15)
    check("无 token 被拒", False, "竟然通过")
except urllib.error.HTTPError as e:
    check("无 token 401", e.code == 401, f"HTTP {e.code}")

print("\n" + ("RESULT: ALL PASS" if not FAIL else f"RESULT: FAIL {FAIL}"))
sys.exit(1 if FAIL else 0)
