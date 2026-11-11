#!/bin/bash
# v819 上线后生产静态核验
cd /opt/hergent-erp || exit 1

echo "=== A. summary 是否下发 yonghui_code / order_days / import_name ==="
for k in yonghui_code order_days import_name; do
  printf "  %-14s erp_db.py 命中 %s 次\n" "$k" "$(grep -c -e "$k" erp_db.py)"
done

echo "=== B. 期2 读点已切 source ==="
printf "  FORECAST_IMPORT_SCOPE_SQL 出现 %s 次\n" "$(grep -c -e "FORECAST_IMPORT_SCOPE_SQL" erp_db.py)"
grep -n "FORECAST_IMPORT_SCOPE_SQL = " erp_db.py | head -3

echo "  --- 残留旧判据计数（应为 0）---"
printf "    erp_db.py           role='导入'   : %s\n" "$(grep -c -e "role='导入'" erp_db.py)"
printf "    routers/forecast.py role='导入'   : %s\n" "$(grep -c -e "role='导入'" routers/forecast.py)"
printf "    routers/import_router.py          : %s\n" "$(grep -c -e "role='导入'" routers/import_router.py)"
printf "    scheduler.py        role!='导入'  : %s\n" "$(grep -c -e "role!='导入'" scheduler.py)"
printf "    datasource_adapter.py             : %s\n" "$(grep -c -e "role!='导入'" datasource_adapter.py)"

echo "=== C. server.py 员工白名单 / _clearable ==="
printf "  allowed 含 perf_score : %s 处\n" "$(grep -c -e "perf_score" server.py)"
printf "  _clearable = {        : %s 处\n" "$(grep -c -e "_clearable = {" server.py)"
printf "  employee_attachment   : %s 处\n" "$(grep -c -e "employee_attachment" server.py)"

echo "=== D. 端点存活（未认证应 401/403，不能 500）==="
curl -s -o /dev/null -w "  /api/health            -> %{http_code}\n" http://127.0.0.1:8700/api/health
curl -s -o /dev/null -w "  /api/forecast/summary  -> %{http_code}\n" "http://127.0.0.1:8700/api/forecast/summary?start=2026-10-01&end=2026-10-31"

echo "=== E. 启动后日志 ERROR / Traceback ==="
n=$(journalctl -u hergent-erp --since "-10 min" --no-pager 2>/dev/null | grep -c -e "ERROR" -e "Traceback")
echo "  命中行数: $n"
journalctl -u hergent-erp --since "-10 min" --no-pager 2>/dev/null | grep -e "ERROR" -e "Traceback" | head -10
