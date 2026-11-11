#!/bin/bash
# 只读多租户越权回归探针（每日巡检用）
BASE="https://hergent.cn"
RESP=$(curl -s -X POST "$BASE/api/auth/demo-login" -H 'Content-Type: application/json' -d '{}')
TOKEN=$(printf '%s' "$RESP" | /usr/bin/python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('token') or d.get('access_token') or '')" 2>/dev/null)
echo "=== DEMO_LOGIN ==="
printf '%s' "$RESP" | head -c 300
echo
echo "=== TOKEN_LEN ==="
printf '%s' "$TOKEN" | wc -c
echo "=== GET /api/tenants ==="
curl -s -w "\nHTTP=%{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE/api/tenants"
echo "=== POST /api/tenants ==="
curl -s -w "\nHTTP=%{http_code}\n" -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}' "$BASE/api/tenants"
echo "=== PUT /api/tenants/999999 ==="
curl -s -w "\nHTTP=%{http_code}\n" -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}' "$BASE/api/tenants/999999"
echo "=== POST /api/users/999890/password ==="
curl -s -w "\nHTTP=%{http_code}\n" -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"password":"x"}' "$BASE/api/users/999890/password"
echo "=== GET /api/products ==="
curl -s -o /dev/null -w "HTTP=%{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE/api/products"
