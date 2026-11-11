#!/bin/bash
# v819 上线后：文件 mtime vs 进程启动时间 / 库完整性复查 / 多租户启动
cd /opt/hergent-erp || exit 1

echo "=== A. 文件 mtime vs 进程启动时间 ==="
echo -n "  进程启动: "; systemctl show hergent-erp -p ActiveEnterTimestamp --value
for f in erp_db.py server.py datasource_adapter.py scheduler.py routers/forecast.py routers/forecast_submissions.py routers/import_router.py; do
  printf "  %-34s %s\n" "$f" "$(stat -c '%y' "$f" | cut -d. -f1)"
done

echo "=== B. 库完整性复查（重启后）==="
python3 /tmp/v819-precheck.py /opt/hergent-erp/tenant_1.db

echo "=== C. 多租户库文件与列状态 ==="
python3 - <<'PY'
import glob, sqlite3, os
for p in sorted(glob.glob("/opt/hergent-erp/tenant_*.db")):
    try:
        c = sqlite3.connect("file:%s?mode=ro" % p, uri=True)
        cols = {r[1] for r in c.execute("PRAGMA table_info(forecast_submissions)")}
        n = c.execute("SELECT COUNT(*) FROM forecast_submissions").fetchone()[0]
        print("  %-28s 行=%-5d source列=%s" % (os.path.basename(p), n, "有" if "source" in cols else "无"))
        c.close()
    except Exception as e:
        print("  %-28s 跳过: %s" % (os.path.basename(p), str(e)[:50]))

print("  --- 测试账号是否存在（不登录，只查表）---")
c = sqlite3.connect("file:/opt/hergent-erp/tenant_1.db?mode=ro", uri=True)
try:
    for r in c.execute("SELECT id, username, role FROM users WHERE username IN ('mptest','boss','admin')"):
        print("    id=%-3s username=%-10s role=%s" % r)
except Exception as e:
    print("    查询失败:", e)
c.close()
PY

echo "=== D. 近 10 分钟日志 ERROR/Traceback/CRITICAL ==="
n=$(journalctl -u hergent-erp --since "-10 min" --no-pager 2>/dev/null | grep -c -e "ERROR" -e "Traceback" -e "CRITICAL")
echo "  命中: $n"
