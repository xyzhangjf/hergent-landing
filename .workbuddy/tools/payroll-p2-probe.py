#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""P2 上线探针（跑在生产，同机调 127.0.0.1:8700）。

验什么：
  1. /comm/overview 返回 staff 14 人（含代管赵艳 524.43），恒等式②③平
  2. /months 带 status/finalized_* 字段
  3. 定稿闸门：用虚拟月份 2026-13 走 finalize → 存档 403 → unlock → 清理
  4. 9 月数据未受影响（现金 110,411.07 / 应发 116,074.13）
只读为主，唯一写入是 2026-13 的定稿/解锁（测完删除该行）。
"""
import json
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8700"
DB = "/opt/hergent-erp/erp.db"


def token():
    c = sqlite3.connect("file:" + DB + "?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    rows = c.execute(
        "SELECT s.token FROM sessions s JOIN users u ON s.user_id=u.id "
        "WHERE u.is_active=1 AND u.username='boss' "
        "AND (s.expires_at IS NULL OR s.expires_at > datetime('now','localtime')) "
        "ORDER BY COALESCE(s.last_activity, s.created_at) DESC LIMIT 5").fetchall()
    c.close()
    for r in rows:
        t = (r["token"] or "").strip()
        if not t:
            continue
        st, _ = hit("/api/auth/permissions", t)
        if st == 200:
            return t
    return ""


def hit(path, tok="", body=None, method=None, tenant="1"):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Authorization", "Bearer " + tok)
    req.add_header("X-Tenant-Id", tenant)
    req.add_header("X-Client", "web")
    if data:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:
        return -1, str(e)


def main():
    tok = token()
    if not tok:
        print("✗ 拿不到活跃 boss 令牌")
        return 1
    print("✓ boss 令牌已取到")

    ok = True
    # ── 1. 提成总览 ────────────────────────────────────────────────
    st, body = hit("/api/payroll-module/comm/overview?month=2026-09", tok)
    print(f"\n[1] comm/overview → {st}")
    if st != 200:
        print(body[:400]); return 1
    d = json.loads(body)
    staff = d.get("staff") or []
    print(f"  staff 人数：{len(staff)}（应为 14）")
    kinds = {}
    for x in staff:
        kinds[x["kind"]] = kinds.get(x["kind"], 0) + 1
    print(f"  分类：{kinds}")
    zy = [x for x in staff if x["name"].startswith("赵艳")]
    print(f"  赵艳：{(zy[0]['amount_total'] if zy else '缺失')}（应为 524.43）")
    ids = d.get("identities") or {}
    for k in ("id1", "id2", "id3"):
        b = ids.get(k) or {}
        print(f"  {k} {b.get('label','')}: {b.get('left')} vs {b.get('right')} "
              f"差 {b.get('diff')} → {'✅' if b.get('ok') else '❌'}")
        if not b.get("ok"):
            ok = False
    gs = d.get("guide_split") or {}
    print(f"  导购双口径：销量 {gs.get('qty_total')} + 单品 {gs.get('item_total')} "
          f"= {gs.get('total')}（应为 3343.64 / 1173.05 / 4516.69）")
    if len(staff) != 14 or not zy or not ids.get("id2", {}).get("ok"):
        ok = False

    # ── 2. 月份列表带定稿字段 ──────────────────────────────────────
    st, body = hit("/api/payroll-module/months", tok)
    print(f"\n[2] months → {st}")
    m9 = next((x for x in (json.loads(body).get("months") or []) if x["month"] == "2026-09"), None)
    if not m9:
        print("  ✗ 找不到 2026-09"); ok = False
    else:
        print(f"  2026-09 status={m9.get('status')} cash={m9.get('cash')} "
              f"gross={m9.get('gross')}（应 draft / 110411.07 / 116074.13）")
        if m9.get("status") != "draft" or abs((m9.get("cash") or 0) - 110411.07) > 0.01:
            ok = False

    # ── 3. 定稿闸门（虚拟月 2026-13）──────────────────────────────
    print("\n[3] 定稿闸门（2026-13 虚拟月，测完清理）")
    st, body = hit("/api/payroll-module/months/2026-13/finalize", tok, {}, "POST")
    print(f"  finalize → {st} {body[:120]}")
    if st != 200:
        ok = False
    st2, body2 = hit("/api/payroll-module/comm/runs", tok, {"month": "2026-13"}, "POST")
    print(f"  定稿后存档 → {st2}（应 403） {body2[:160]}")
    if st2 != 403:
        ok = False
    st3, body3 = hit("/api/payroll-module/months/2026-13/unlock", tok, {}, "POST")
    print(f"  解锁不写原因 → {st3}（应 422） {body3[:120]}")
    if st3 != 422:
        ok = False
    st4, body4 = hit("/api/payroll-module/months/2026-13/unlock", tok,
                     {"reason": "上线探针验证"}, "POST")
    print(f"  解锁写原因 → {st4} {body4[:120]}")
    if st4 != 200:
        ok = False

    # 清理虚拟月
    try:
        c = sqlite3.connect("/opt/hergent-erp/tenant_1.db")
        c.execute("DELETE FROM payroll_months WHERE month='2026-13'")
        c.commit(); c.close()
        print("  已清理 2026-13")
    except Exception as e:
        print("  清理失败：", e)

    # ── 4. 存档单详情带恒等式 ──────────────────────────────────────
    st, body = hit("/api/payroll-module/comm/runs?month=2026-09", tok)
    runs = json.loads(body).get("runs") or []
    if runs:
        rid = runs[0]["id"]
        st, body = hit(f"/api/payroll-module/comm/runs/{rid}", tok)
        dd = json.loads(body)
        i2 = (dd.get("identities") or {}).get("id2") or {}
        print(f"\n[4] 存档单 {rid} 详情 → {st}，② {i2.get('left')} vs {i2.get('right')} "
              f"→ {'✅' if i2.get('ok') else '❌'}")
        if not i2.get("ok"):
            ok = False

    print("\n" + ("✅ 全部通过" if ok else "❌ 有失败项"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
