#!/usr/bin/env python3
"""v452 O10 写路径可逆校验：证明 PUT .../header 真能把 note/expected_date 落库，并原样还原。

纪律：
  · 只读先用 GET 取原值；
  · 写入临时标记值；
  · 再 GET 确认已落库；
  · 最后 PUT 还原原值，再 GET 确认已还原。
全程只动 采购单头部的 note / expected_date 两列（与 O10 窄端点一致），不影响账本/库存/应付。
"""
import json
import sys
import urllib.request

BASE = "https://hergent.cn"
TOKEN = (sys.argv[1] if len(sys.argv) > 1 else "").strip()
OID = "178"
TENANT = "1"

TEST_NOTE = "【v452探针临时校验-可忽略-已自动还原】"
TEST_DATE = "2030-01-01"


def call(method, path, body=None):
    url = BASE + path
    data = None
    headers = {
        "Authorization": "Bearer " + TOKEN,
        "X-Tenant-Id": TENANT,
        "X-Client": "web",
        "Content-Type": "application/json",
    }
    if body is not None:
        data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode("utf-8"))
        except Exception:
            return e.code, {"raw": e.reason}


def get_note_date():
    st, d = call("GET", f"/api/psi/purchase-orders/{OID}")
    if st != 200 or not d:
        return None, None, st, d
    order = d.get("order") or d
    return order.get("note"), order.get("expected_date"), st, d


def main():
    print("== ① 取原值 ==")
    o_note, o_date, st, _ = get_note_date()
    print(f"   原 note={o_note!r}  原 expected_date={o_date!r}  (GET {st})")
    if st != 200:
        print("🔴 取原值失败，中止（不写）")
        sys.exit(3)

    print("== ② 写临时值 ==")
    st, d = call("PUT", f"/api/psi/purchase-orders/{OID}/header",
                 {"note": TEST_NOTE, "expected_date": TEST_DATE})
    print(f"   PUT {st} -> {json.dumps(d, ensure_ascii=False)}")
    if st != 200 or not d.get("success"):
        print("🔴 写入失败，尝试还原前中止")
        sys.exit(3)

    print("== ③ 确认已落库 ==")
    n1, d1, st1, _ = get_note_date()
    ok1 = (n1 == TEST_NOTE and d1 == TEST_DATE)
    print(f"   note={n1!r}  expected_date={d1!r}  (GET {st1})  落库={'✅' if ok1 else '❌'}")

    print("== ④ 还原原值 ==")
    st, d = call("PUT", f"/api/psi/purchase-orders/{OID}/header",
                 {"note": o_note, "expected_date": o_date})
    print(f"   PUT {st} -> {json.dumps(d, ensure_ascii=False)}")

    print("== ⑤ 确认已还原 ==")
    n2, d2, st2, _ = get_note_date()
    ok2 = (n2 == o_note and d2 == o_date)
    print(f"   note={n2!r}  expected_date={d2!r}  (GET {st2})  还原={'✅' if ok2 else '❌'}")

    if ok1 and ok2:
        print("\n✅ O10 写路径可逆校验通过：临时值已落库且已原样还原，生产数据零残留。")
        sys.exit(0)
    else:
        print("\n🔴 校验未完全通过，请人工核查订单 178 的 note/expected_date。")
        sys.exit(1)


if __name__ == "__main__":
    main()
