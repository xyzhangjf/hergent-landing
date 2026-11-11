# -*- coding: utf-8 -*-
"""v840 现场取证：跑真身 _build_zhoupu_data，打印自提模板「客户名称」列的实际取值。

只读：seq_map=None（预览模式，不占号、不写台账、不落文件）。
用法（生产机）：runuser -u hergent -- python3 /tmp/v840-zp-customer-name-probe.py
"""
import os
import sys

sys.path.insert(0, '/opt/hergent-erp')
os.chdir('/opt/hergent-erp')

import erp_db as db                     # noqa: E402
import routers.forecast as F            # noqa: E402

db.set_tenant_context(1)

with db.get_db() as c:
    row = c.execute("SELECT MAX(order_date) d FROM forecast_submissions").fetchone()
    mx = row['d'] if row else None
    row = c.execute("SELECT MIN(order_date) d FROM forecast_submissions "
                    "WHERE order_date>=date(?, '-14 day')", (mx,)).fetchone()
    mn = row['d'] if row else mx

print('# 日期窗口 %s ~ %s（预览模式，不占号）' % (mn, mx))
zt, dbo, warns = F._build_zhoupu_data(mn, mx)
print('# 自提 %d 行 / 调拨 %d 行 / 告警 %d 条' % (len(zt), len(dbo), len(warns)))

from collections import Counter
cnt = Counter()
for r in zt:
    cnt[str(r[2])] += 1
print('== 自提模板「客户名称」列（第 3 列）实际取值 ==')
for name, n in cnt.most_common():
    mark = '  <<< 关注' if ('美联' in name) else ''
    print('  %-22s %3d 行%s' % (name, n, mark))

hit = [k for k in cnt if '美联' in k]
print('== 结论 ==')
print('  含「美联」的客户名：%s' % (hit or '无'))
print('  其中带旧字「卞河」的：%s' % ([k for k in hit if '卞河' in k] or '无'))
print('  其中带新字「卞和」的：%s' % ([k for k in hit if '卞和' in k] or '无'))
print('  其中带「保康」的：%s' % ([k for k in hit if '保康' in k] or '无'))
