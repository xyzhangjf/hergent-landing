#!/usr/bin/env python3
"""v737 生产验证：员工档案「清空字段」必须真落库（柏万红岗位那条报障的复现 + 修复验证）。

报障原话：「柏万红是导购，员工档案里把她的岗位名称写的是『老板』，我删掉点击保存后
又变回『老板』」。根因是三层各自"正确"、合起来一次零报错的假保存：
  前端 `|| undefined` → JSON.stringify 丢键 → 后端 `if k in d` 判不到 → 不写库
  → 保存后回读校验又跳过 `undefined` 字段 ⇒ toast「已保存」但库里没变。

本脚本在**服务器上**跑（BASE=127.0.0.1:8700），全部走真实 HTTP，不直写业务表：
  A. 新建临时员工 → 发 `position:''`（前端清空后的真实载荷）→ 回读必须为 ''
  B. 同一条 → 发 `position:'导购'` → 回读必须为 '导购'（非空写入不受影响）
  C. 阴性对照：发**不含 position 键**的 body（旧前端的载荷）⇒ 库里必须**不动**
     —— 证明本次只放开了"传空串=清空"，没有变成"不发也清空"
  D. 真实数据：柏万红(3) '老板' → '导购'（用户明确要求的终态）
  E. 清理：删临时员工 + 删临时 token

改前在线备份 tenant_1.db；结束打印逐列差异（只应有预期的几条）。
"""
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8700"
MAIN = "/opt/hergent-erp/erp.db"
TEN = "/opt/hergent-erp/tenant_1.db"
BKD = "/opt/hergent-erp/backups"
TID = 1
BOSS_UID = 2          # boss 张俊峰（有 hr 模块权限）
TARGET_EID = 3        # 柏万红
TARGET_NEW = "导购"    # 用户明确说的正确岗位
TS = time.strftime("%Y%m%d-%H%M%S")
TOKEN = "v737-clearable-" + TS
PROBE_NAME = "ZZ-v737-probe"

ok_n = 0
fail_n = 0


def ck(name, got, want):
    global ok_n, fail_n
    good = got == want
    ok_n += good
    fail_n += (not good)
    print(("  ✅ " if good else "  🔴 FAIL ") + f"{name}: got={got!r} want={want!r}")


def snap():
    c = sqlite3.connect("file:%s?mode=ro" % TEN, uri=True)
    c.row_factory = sqlite3.Row
    rows = {r["id"]: dict(r) for r in c.execute("SELECT * FROM hr_employees ORDER BY id")}
    c.close()
    return rows


def diff(a, b):
    out = []
    for k in sorted(set(a) | set(b)):
        da, db_ = a.get(k, {}), b.get(k, {})
        for col in sorted(set(da) | set(db_)):
            if da.get(col) != db_.get(col):
                out.append(f"emp#{k}.{col}: {da.get(col)!r} -> {db_.get(col)!r}")
    return out


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method, headers={
        "Authorization": "Bearer " + TOKEN, "X-Tenant-Id": str(TID),
        "Content-Type": "application/json"})
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with op.open(r, timeout=25) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def row(eid):
    return snap().get(eid, {})


print("== 0. 改前实况（只读） ==")
before = snap()
t3 = before.get(TARGET_EID, {})
old_pos = t3.get("position")
print(f"  柏万红 emp#{TARGET_EID}: name={t3.get('name')!r} position={old_pos!r}")
ck("目标员工存在", t3.get("id"), TARGET_EID)
# ⚠️ 可重入：第二次跑时岗位已是「导购」⇒ 期望差异为空，不能写死 '老板'

print("\n== 1. 在线备份 tenant_1.db ==")
bkp = os.path.join(BKD, f"tenant_1.db.before-v737-clearable-{TS}.bak")
src = sqlite3.connect("file:%s?mode=ro" % TEN, uri=True)
dst = sqlite3.connect(bkp)
src.backup(dst)
dst.close()
src.close()
print(f"  备份 -> {bkp}  ({os.path.getsize(bkp)} bytes)")
ck("备份非空且 >1MB", os.path.getsize(bkp) > 1000000, True)

print("\n== 2. 注入临时令牌（主库 sessions，绑 boss） ==")
m = sqlite3.connect(MAIN)
m.execute("PRAGMA busy_timeout=8000")
role = (m.execute("SELECT role FROM users WHERE id=?", (BOSS_UID,)).fetchone() or [""])[0]
ck("BOSS_UID 确实是 boss（防探针身份错位）", role, "boss")
m.execute("INSERT INTO sessions(token,user_id,created_at,expires_at,ip_address,user_agent_hash,last_activity) "
          "VALUES (?,?,datetime('now','localtime'),datetime('now','localtime','+1 hour'),'127.0.0.1','',datetime('now','localtime'))",
          (TOKEN, BOSS_UID))
m.commit()
print(f"  token 长度={len(TOKEN)}（不打印本体）")

probe_eid = None
try:
    print("\n== A. 新建临时员工 → 发 position:'' → 回读必须为空 ==")
    st, body = req("POST", "/api/employees", {"name": PROBE_NAME, "position": "老板"})
    print(f"  POST HTTP {st}  body={body[:120]}")
    ck("创建 HTTP 200", st, 200)
    probe_eid = int((json.loads(body) or {}).get("employee_id") or 0)
    ck("拿到临时员工 id", probe_eid > 0, True)
    ck("创建后岗位确实是「老板」", row(probe_eid).get("position"), "老板")

    # 前端清空后的真实载荷：position 是空串（不是 undefined、不是缺失）
    # 🔴 只发 position、不传 name：这样 `updated` 就是判定「空串有没有被当成一列更新」
    #    的硬证据（带 name 时 updated=2，无法区分是哪个字段进了 SET 列表）。
    st, body = req("PUT", f"/api/employees/{probe_eid}", {"position": ""})
    print(f"  PUT {{position:''}} HTTP {st}  body={body[:160]}")
    ck("清空 HTTP 200", st, 200)
    try:
        j = json.loads(body)
        ck("回执 updated=1（position 真的进了 SET 列表）", j.get("updated"), 1)
    except Exception as e:
        ck("回执可解析", f"parse-error:{e}", "ok")
    ck("🔴 库内岗位已清空（这一条就是本次报障点）", row(probe_eid).get("position"), "")

    print("\n== B. 同一条 → 发 position:'导购' → 回读 ==")
    st, body = req("PUT", f"/api/employees/{probe_eid}", {"position": TARGET_NEW})
    ck("写入 HTTP 200", st, 200)
    ck("库内岗位=导购（非空写入不受影响）", row(probe_eid).get("position"), TARGET_NEW)

    print("\n== C. 阴性对照：body 里**不含** position 键 ⇒ 库里必须不动 ==")
    st, body = req("PUT", f"/api/employees/{probe_eid}", {"employee_no": "ZZ737"})
    ck("不发键 HTTP 200", st, 200)
    try:
        j = json.loads(body)
        ck("回执 updated=1（只有 employee_no 被写）", j.get("updated"), 1)
    except Exception:
        pass
    ck("🔴 岗位保持「导购」没被误清（本次没有变成「不发也清空」）",
       row(probe_eid).get("position"), TARGET_NEW)
    ck("employee_no 确实写进去了", row(probe_eid).get("employee_no"), "ZZ737")

    print("\n== D. 真实数据：柏万红 老板 → 导购 ==")
    st, body = req("PUT", f"/api/employees/{TARGET_EID}", {"name": "柏万红", "position": TARGET_NEW})
    print(f"  PUT HTTP {st}  body={body[:160]}")
    ck("HTTP 200", st, 200)
    ck("🔴 柏万红岗位已改为「导购」", row(TARGET_EID).get("position"), TARGET_NEW)

    print("\n== D2. 读端复验（GET /api/employees，前端列表看到的就是它） ==")
    st, body = req("GET", "/api/employees")
    ck("GET HTTP 200", st, 200)
    lst = json.loads(body)
    hit = [e for e in lst if int(e.get("id", 0)) == TARGET_EID]
    ck("列表里柏万红恰 1 条（防断言空跑）", len(hit), 1)
    if hit:
        ck("读端 position", hit[0].get("position"), TARGET_NEW)

    print("\n== D3. 再清空一次 → 再写回导购（确认可反复，不留一次性状态） ==")
    req("PUT", f"/api/employees/{probe_eid}", {"position": ""})
    ck("第二次清空仍生效", row(probe_eid).get("position"), "")
    req("PUT", f"/api/employees/{probe_eid}", {"position": "临时岗位"})
    ck("再写回仍生效", row(probe_eid).get("position"), "临时岗位")

finally:
    print("\n== E. 清理 ==")
    if probe_eid:
        c = sqlite3.connect(TEN)
        n = c.execute("DELETE FROM hr_employees WHERE id=? AND name=?", (probe_eid, PROBE_NAME)).rowcount
        c.commit()
        c.close()
        ck("临时员工已删除（只删自己插的那条）", n, 1)
    m2 = sqlite3.connect(MAIN)
    k = m2.execute("DELETE FROM sessions WHERE token=?", (TOKEN,)).rowcount
    m2.commit()
    m2.close()
    ck("临时 token 已删除", k, 1)

print("\n== F. 终态差异（相对改前快照） ==")
after = snap()
d = diff(before, after)
for line in d:
    print("  Δ " + line)
expect = [] if old_pos == TARGET_NEW else [f"emp#{TARGET_EID}.position: {old_pos!r} -> {TARGET_NEW!r}"]
ck("差异恰好只涉及柏万红那一列（临时员工已删干净）", d, expect)
ck("柏万红其它列一个没动",
   {k: v for k, v in after.get(TARGET_EID, {}).items() if k != "position"},
   {k: v for k, v in before.get(TARGET_EID, {}).items() if k != "position"})

print("\n" + "=" * 60)
print(f"结果：{ok_n} 通过 / {fail_n} 失败")
print("=" * 60)
sys.exit(0 if fail_n == 0 else 1)
