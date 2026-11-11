#!/bin/bash
# 逐处列出残留的 role 哨兵判据，看是否刻意保留
cd /opt/hergent-erp || exit 1

echo "###### erp_db.py ######"
grep -n -e "role='导入'" erp_db.py | while IFS=: read -r ln rest; do
  echo "--- L$ln ---"
  awk -v L="$ln" 'NR>=L-3 && NR<=L+2' erp_db.py | sed 's/^/    /'
done

echo
echo "###### routers/forecast.py ######"
grep -n -e "role='导入'" routers/forecast.py | while IFS=: read -r ln rest; do
  echo "--- L$ln ---"
  awk -v L="$ln" 'NR>=L-4 && NR<=L+3' routers/forecast.py | sed 's/^/    /'
done

echo
echo "###### scheduler.py ######"
grep -n -e "role!='导入'" scheduler.py | while IFS=: read -r ln rest; do
  echo "--- L$ln ---"
  awk -v L="$ln" 'NR>=L-6 && NR<=L+4' scheduler.py | sed 's/^/    /'
done
