"""查生产租户库里的 UI 偏好（密度档等）—— 只读。

为什么需要：`ui-density` 存在 `ui_col_prefs(page='ui-density')`，用户切换过就存云端。
调行高/密度类样式前必须先确认用户**实际在哪一档**，否则会出现
「自测紧凑档已达标、用户舒适档仍然很高」的假修复（v577 踩过，前两轮空转）。

用法：scp 到服务器后用 python3 跑（服务器**没有 sqlite3 CLI**）：
  scp .workbuddy/tools/density-check.py root@47.113.224.140:/root/_density_check.py
  ssh root@47.113.224.140 "python3 /root/_density_check.py"
"""
import sqlite3

DB = '/opt/hergent-erp/tenant_1.db'
con = sqlite3.connect('file:%s?mode=ro' % DB, uri=True)
cur = con.cursor()

tabs = [r[0] for r in cur.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%pref%' OR name LIKE '%ui%')")]
print('tables:', tabs)

for t in tabs:
    cols = [r[1] for r in cur.execute('PRAGMA table_info(%s)' % t)]
    print('--', t, cols)
    try:
        for r in cur.execute('SELECT * FROM %s LIMIT 30' % t):
            print('   ', r)
    except Exception as e:
        print('   ERR', e)

con.close()
