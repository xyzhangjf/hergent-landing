#!/usr/bin/env python3
"""P4 手工录入台 接口探针。

验四件事：
  1. GET 空态（还没录）
  2. POST 灌 9 月 14 人（业务员填 L、导购填销量提成+单品、代管填 524.43）→ 对账全平
  3. 故意改错一个人 → 对账报差并点名
  4. 粘一个工资表里没有的人 → 422 拒绝
  5. 粘「合计」而不是拆分（导购 1447.07 一列）→ 仍能对平
  6. DELETE 清空
"""
import json
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8700"
ERP = "/opt/hergent-erp/erp.db"


def token():
    c = sqlite3.connect(f"file:{ERP}?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    for r in c.execute(
            "SELECT s.token FROM sessions s JOIN users u ON s.user_id=u.id "
            "WHERE u.is_active=1 AND u.username='boss' "
            "AND (s.expires_at IS NULL OR s.expires_at>datetime('now','localtime')) "
            "ORDER BY COALESCE(s.last_activity,s.created_at) DESC LIMIT 5"):
        if (r[0] or "").strip():
            return r[0].strip()
    raise SystemExit("⛔ 取不到 boss token")


TOK = token()


def hit(path, body=None, method=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method or ("POST" if data else "GET"))
    req.add_header("Authorization", "Bearer " + TOK)
    req.add_header("X-Tenant-Id", "1")
    req.add_header("X-Client", "web")
    if data:
        req.add_header("Content-Type", "application/json")
    try:
        r = urllib.request.urlopen(req)
        return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


ok_all = True


def check(label, cond, extra=""):
    global ok_all
    print(f"  {'✅' if cond else '❌'} {label}{('  ' + extra) if extra else ''}")
    if not cond:
        ok_all = False


M = "2026-09"

# 9 月真数：业务员填提成原值 L，导购填销量提成 + 单品提成，代管填 524.43
ROWS = [
    {"name": "刘善涛", "amount": 3871.71, "kind": "biz"},
    {"name": "刘小顶", "amount": 324.66, "kind": "biz"},
    {"name": "刘正宝", "amount": 1382.98, "kind": "biz"},
    {"name": "周运潘", "amount": 2944.60, "kind": "biz"},
    {"name": "毛辉", "amount": 1569.26, "kind": "biz"},
    {"name": "王琴", "amount": 2221.13, "kind": "biz"},
    {"name": "田顺达", "amount": 2431.57, "kind": "biz"},
    {"name": "程欢欢", "amount": 4073.24, "kind": "biz"},
    {"name": "柏万红", "amount": 906.57, "item_amount": 540.50, "kind": "store"},
    {"name": "马耀秀", "amount": 664.15, "item_amount": 317.40, "kind": "store"},
    {"name": "高海敏", "amount": 845.95, "item_amount": 200.57, "kind": "store"},
    {"name": "吴敏", "amount": 481.74, "item_amount": 56.68, "kind": "store"},
    {"name": "谢静", "amount": 445.23, "item_amount": 57.90, "kind": "store"},
    {"name": "赵艳", "amount": 524.43, "base_amount": 10488.60, "rate": 0.05,
     "calc_mode": "base", "kind": "agent"},
]

print("[1] 空态 GET /comm/entries")
st, b = hit(f"/api/payroll-module/comm/entries?month={M}")
d = json.loads(b) if st == 200 else {}
check("200", st == 200, f"→ {st}")
check("未录入时 rows 为空", not d.get("rows"), f"rows={len(d.get('rows') or [])}")
check("给出该录的人（14 人）", len(d.get("payroll_staff") or []) == 14,
      f"{len(d.get('payroll_staff') or [])} 人")
check("missing 列出全部 14 人", len(d.get("missing") or []) == 14,
      f"{len(d.get('missing') or [])} 人")

print("\n[2] POST 灌 14 人（业务员 L / 导购拆分 / 代管 524.43）")
st, b = hit("/api/payroll-module/comm/entries", {"month": M, "rows": ROWS})
d = json.loads(b) if st == 200 else {}
check("200", st == 200, f"→ {st} {b[:160]}")
check("14 人", d.get("count") == 14, f"count={d.get('count')}")

print("\n[3] 对账必须全平")
st, b = hit(f"/api/payroll-module/comm/entries?month={M}")
d = json.loads(b) if st == 200 else {}
rc = d.get("recon") or {}
check("录入合计 = 工资表合计", abs(rc.get("diff") or 0) <= 0.01,
      f"录入 {rc.get('entry_total'):,.2f} vs 工资表 {rc.get('pay_total'):,.2f} 差 {rc.get('diff')}")
check("无差异人", (rc.get("bad_count") or 0) == 0,
      f"bad={rc.get('bad_names')}")
check("missing 清空", not d.get("missing"), f"{d.get('missing')}")
for r in (d.get("rows") or []):
    if abs(r["diff"]) > 0.01:
        print(f"     ⚠️ {r['name']} 录入 {r['total']:,.2f} vs 工资表 {r['pay_amount']:,.2f}")
        ok_all = False

print("\n[4] 只填「合计」不拆单品（柏万红 1447.07 一列）也应平")
rows2 = [dict(x) for x in ROWS]
for x in rows2:
    if x["name"] == "柏万红":
        x["amount"] = round(x["amount"] + x.get("item_amount", 0), 2)
        x["item_amount"] = 0
st, b = hit("/api/payroll-module/comm/entries", {"month": M, "rows": rows2})
check("保存 200", st == 200, f"→ {st}")
st, b = hit(f"/api/payroll-module/comm/entries?month={M}")
d = json.loads(b) if st == 200 else {}
bw = next((r for r in d.get("rows") or [] if r["name"] == "柏万红"), {})
check("柏万红合计填法差 0", abs(bw.get("diff") or 0) <= 0.01,
      f"录入 {bw.get('total')} vs 工资表 {bw.get('pay_amount')} 差 {bw.get('diff')}")

print("\n[5] 改错一个人 → 必须报差并点名")
rows3 = [dict(x) for x in ROWS]
for x in rows3:
    if x["name"] == "赵艳":
        x["amount"] = 999.00
st, b = hit("/api/payroll-module/comm/entries", {"month": M, "rows": rows3})
if st == 200:
    st2, b2 = hit(f"/api/payroll-module/comm/entries?month={M}")
    d2 = json.loads(b2) if st2 == 200 else {}
    rc2 = d2.get("recon") or {}
    # 注意：返回的是工资表里的完整姓名「赵艳（代管·佰品优神农店）」，不是粘贴的「赵艳」，
    # 所以要用子串判，不能用列表成员精确匹配（这里踩过一次，是探针写错不是代码错）。
    check("对账不平并点名赵艳",
          (rc2.get("bad_count") or 0) == 1 and any("赵艳" in n for n in (rc2.get("bad_names") or [])),
          f"bad={rc2.get('bad_names')} 差 {rc2.get('diff')}")
else:
    check("保存 200", False, f"→ {st} {b[:120]}")

print("\n[6] 粘工资表没有的人 → 422 拒绝")
st, b = hit("/api/payroll-module/comm/entries",
            {"month": M, "rows": [{"name": "查无此人", "amount": 100}]})
check("422", st == 422, f"→ {st}")
check("错误文案点名", "查无此人" in b, b[:120])

print("\n[7] 重复姓名 → 422")
st, b = hit("/api/payroll-module/comm/entries",
            {"month": M, "rows": [{"name": "赵艳", "amount": 1}, {"name": "赵艳", "amount": 2}]})
check("422", st == 422, f"→ {st} {b[:90]}")

print("\n[8] 恢复正确版并复验，然后清空")
st, b = hit("/api/payroll-module/comm/entries", {"month": M, "rows": ROWS})
st, b = hit(f"/api/payroll-module/comm/entries?month={M}")
d = json.loads(b) if st == 200 else {}
check("恢复后对账全平", (d.get("recon") or {}).get("ok") is True,
      f"diff={(d.get('recon') or {}).get('diff')}")

st, b = hit(f"/api/payroll-module/comm/entries?month={M}", method="DELETE")
check("DELETE 200", st == 200, f"→ {st} {b[:80]}")
st, b = hit(f"/api/payroll-module/comm/entries?month={M}")
d = json.loads(b) if st == 200 else {}
check("清空后 rows 为空", not d.get("rows"), f"rows={len(d.get('rows') or [])}")

print("\n" + ("✅ P4 探针全绿" if ok_all else "❌ 有失败项"))
sys.exit(0 if ok_all else 1)
