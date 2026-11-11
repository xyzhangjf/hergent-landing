#!/usr/bin/env python3
"""v617 运维小工具：按品牌设置/清除到货周期（服务器本地执行，避开 ssh 引号地狱）。

用法（在 /opt/hergent-erp 下）：
    python3 /tmp/v617-set.py 新希望 0
    python3 /tmp/v617-set.py 光明 3
"""
import json
import sys
import urllib.parse
import urllib.request

BASE = "http://127.0.0.1:8700"


def _post(path, body, token=None):
    data = json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=30) as r:
        return json.loads(r.read().decode())


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    brand, days = sys.argv[1], int(sys.argv[2])
    tok = _post("/api/auth/login", {"username": "mptestsp", "password": "Mpsup@1"})["token"]
    res = _post("/api/products/bulk-arrival",
                {"items": [{"brand": brand, "days": days}]}, tok)
    print(json.dumps(res, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
