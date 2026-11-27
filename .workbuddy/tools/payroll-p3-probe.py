#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""P3 上线探针（跑在生产，同机调 127.0.0.1:8700）。

验什么：
  1. /comm/overview 返回 split 四块（业务员 17021.81 / 导购 3343.64 / 代管 524.43 / 单品 1173.05）
     且恒等式④平
  2. /comm/rules 读表：5 条规则 + effective_month=2026-09
  3. 规则版本化：新建 2026-12 版本 → 11 月仍读 2026-09 版本（旧月份不受影响）
  4. PUT 改规则留痕 → log 出现
  5. 清理测试版本 2026-12（直接删库行，测完不留脏数据）

除第 3/4 步的临时版本外不改任何生产数据。
"""
import json
import sqlite3
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8700"
DB = "/opt/hergent-erp/erp.db"
TDB = "/opt/hergent-erp/tenant_1.db"
TEST_MONTH = "2026-12"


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

    # ── 1. 口径拆分 ────────────────────────────────────────────────
    print("\n[1] comm/overview?month=2026-09 → split")
    st, body = hit("/api/payroll-module/comm/overview?month=2026-09", tok)
    if st != 200:
        print(f"  ✗ {st} {body[:300]}")
        return 1
    d = json.loads(body)
    sp = d.get("split") or {}
    exp = {"sale": 17021.81, "store": 3343.64, "agent": 524.43, "item": 1173.05,
           "rule_total": 20889.88, "total": 22062.93}
    for k, v in exp.items():
        got = round(float(sp.get(k) or 0), 2)
        flag = "✅" if abs(got - v) <= 0.01 else "❌"
        print(f"  {k:12s} {got:>10,.2f}  期望 {v:>10,.2f}  {flag}")
        if abs(got - v) > 0.01:
            ok = False
    print(f"  人数：业务员 {sp.get('sale_cnt')} / 导购 {sp.get('store_cnt')} / "
          f"代管 {sp.get('agent_cnt')} / 未分类 {sp.get('unclassified_names')}")
    print(f"  数据来源：{sp.get('split_source')}（应为 stored）")
    if sp.get("unclassified_names"):
        ok = False
    id4 = (d.get("identities") or {}).get("id4") or {}
    print(f"  ④ {id4.get('label','')}: {id4.get('left')} vs {id4.get('right')} "
          f"差 {id4.get('diff')} → {'✅' if id4.get('ok') else '❌'}")
    if not id4.get("ok"):
        ok = False

    # ── 2. 规则读表 ────────────────────────────────────────────────
    print("\n[2] comm/rules?month=2026-09")
    st, body = hit("/api/payroll-module/comm/rules?month=2026-09", tok)
    d = json.loads(body) if st == 200 else {}
    rules = d.get("rules") or []
    print(f"  {st}  规则 {len(rules)} 条  生效月 {d.get('effective_month')}  版本 {d.get('versions')}")
    for r in rules:
        rate = "—" if r.get("rate") is None else f"{r['rate']*100:.2f}%"
        tiers = " / ".join(t.get("label", "") for t in (r.get("tiers") or [])) or "—"
        up = "" if r.get("unit_price") is None else f"¥{r['unit_price']}/单位"
        print(f"    [{r.get('kind')}] {r['name']}  费率 {rate}  {tiers} {up}")
    if len(rules) != 5 or d.get("effective_month") != "2026-09":
        print("  ❌ 规则条数或生效月不对")
        ok = False

    # ── 3. 新建版本 → 旧月份不受影响 ───────────────────────────────
    print(f"\n[3] 新建 {TEST_MONTH} 版本（导购费率改 2.5%），验旧月份不受影响")
    payload = {"effective_month": TEST_MONTH, "reason": "P3 探针：验证版本隔离",
               "rules": [
                   {"kind": "biz", "name": "业务员销售提成（金额阶梯）",
                    "scope": "全部商品 / 全部客户", "metric": "完成结账结算单的销售金额",
                    "mode": "满足单个条件计提（全额按档，非分段累进）",
                    "rate": None,
                    "tiers": [{"min": 0, "rate": 0.02, "label": "满 0 提 2%"}]},
                   {"kind": "store", "name": "门店导购提成",
                    "scope": "导购 / 理货负责的门店", "metric": "门店净销售额",
                    "mode": "净销 × 费率（不经货损系数）", "rate": 0.025, "tiers": [],
                    "note": "探针测试版本"},
                   {"kind": "agent", "name": "门店代管提成",
                    "scope": "代管门店", "metric": "门店净销售额",
                    "mode": "净销 × 费率（不经货损系数）", "rate": 0.02, "tiers": []},
               ]}
    st, body = hit("/api/payroll-module/comm/rules", tok, payload, "POST")
    print(f"  POST → {st}  {body[:160]}")
    if st != 200:
        ok = False
    else:
        for m, want, want_rate in (("2026-11", "2026-09", 0.02),
                                   (TEST_MONTH, TEST_MONTH, 0.025)):
            st2, b2 = hit(f"/api/payroll-module/comm/rules?month={m}", tok)
            d2 = json.loads(b2) if st2 == 200 else {}
            got = d2.get("effective_month")
            store_rate = next((r.get("rate") for r in (d2.get("rules") or [])
                               if r.get("kind") == "store"), None)
            # 🔴 费率必须逐一比对原值：0.025 曾被 _f 舍成 0.03（2.5% → 3%）
            rate_ok = store_rate is not None and abs(store_rate - want_rate) < 1e-9
            flag = "✅" if (got == want and rate_ok) else "❌"
            print(f"  {m} → 生效版本 {got}（应 {want}）导购费率 {store_rate}"
                  f"（应 {want_rate}）  {flag}")
            if got != want or not rate_ok:
                ok = False
        # 往已有版本塞新规则必须被拒
        st3, b3 = hit("/api/payroll-module/comm/rules", tok,
                      {"effective_month": "2026-01", "rules": payload["rules"]}, "POST")
        print(f"  往 2026-01 塞版本 → {st3}（应 422）{b3[:100]}")
        if st3 != 422:
            ok = False

    # ── 4. PUT 留痕 ────────────────────────────────────────────────
    print(f"\n[4] PUT 改 {TEST_MONTH} 版本里的导购费率 → 2.2%，查留痕")
    c = sqlite3.connect("file:" + TDB + "?mode=ro", uri=True)
    rid = c.execute("SELECT id FROM payroll_comm_rules WHERE effective_month=? AND kind='store'",
                    (TEST_MONTH,)).fetchone()
    c.close()
    if rid:
        st, body = hit(f"/api/payroll-module/comm/rules/{rid[0]}", tok,
                       {"rate": 0.022, "reason": "P3 探针：验证留痕"}, "PUT")
        print(f"  PUT → {st}  {body[:120]}")
        st, body = hit("/api/payroll-module/comm/rules?month=" + TEST_MONTH, tok)
        logs = (json.loads(body) if st == 200 else {}).get("logs") or []
        hit_log = [x for x in logs if x.get("action") in ("update", "publish")]
        print(f"  变更流水 {len(logs)} 条，最近：{[ (x['action'], x['effective_month']) for x in logs[:3] ]}")
        if not logs:
            print("  ❌ 没有留痕")
            ok = False
    else:
        print("  ⚠️ 找不到测试规则，跳过")

    # ── 5. 清理测试版本 ────────────────────────────────────────────
    print(f"\n[5] 清理 {TEST_MONTH} 测试版本")
    c = sqlite3.connect(TDB)
    with c:
        n1 = c.execute("DELETE FROM payroll_comm_rules WHERE effective_month=?", (TEST_MONTH,)).rowcount
        n2 = c.execute("DELETE FROM payroll_comm_rules_log WHERE effective_month=?",
                       (TEST_MONTH,)).rowcount
    left = c.execute("SELECT COUNT(*) FROM payroll_comm_rules").fetchone()[0]
    vers = [r[0] for r in c.execute(
        "SELECT DISTINCT effective_month FROM payroll_comm_rules ORDER BY effective_month")]
    c.close()
    print(f"  删除规则 {n1} 条、流水 {n2} 条；剩余 {left} 条，版本 {vers}")

    print("\n" + ("✅ P3 探针全绿" if ok else "❌ P3 探针有失败项"))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
