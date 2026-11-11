# -*- coding: utf-8 -*-
"""v840 补导文件：只重出 2026-11-08 期次里被舟谱拒掉的两张单（ZT…06 / ZT…07）。

背景：2026-11-07 的 回执 里这两张单共 60 行被判「客户名称…找不到对应客户」
（当时模板仍输出改名前的旧名）。这两张单**整体失败、0 行成功**，所以重出不会重复。

做法：跑真身 `_build_zhoupu_data(seq_map=原号段)` 复用**原来的单号**
（seq_map 由调用方给定 ⇒ 不占号、不写台账），只保留这两个客户的行走 _render_zhoupu_xlsx。
"""
import os
import sys
from collections import Counter

sys.path.insert(0, '/opt/hergent-erp')
os.chdir('/opt/hergent-erp')

import erp_db as db                     # noqa: E402
import routers.forecast as F            # noqa: E402

TARGET = ['美联（卞和店）', '美联（保康）店']
EXPECT = {'ZT2026110806': '美联（卞和店）', 'ZT2026110807': '美联（保康）店'}

db.set_tenant_context(1)
with db.get_db() as c:
    p = c.execute("SELECT order_start_date, order_end_date, arrival_date "
                  "FROM forecast_periods WHERE id=42").fetchone()
start, end = p['order_start_date'], p['order_end_date']
print('# 期次 42：报单 %s ~ %s，到货 %s' % (start, end, p['arrival_date']))

# 复用原号段（原批 ZT 01..09）—— 不占号
zt, dbo, warns = F._build_zhoupu_data(start, end, seq_map={'ZT': (1, 9), 'DB': (1, 8)})
print('# 全量：自提 %d 行 / 调拨 %d 行 / 告警 %d 条' % (len(zt), len(dbo), len(warns)))

kept = [r for r in zt if str(r[2]) in TARGET]
got = Counter(str(r[0]) for r in kept)
print('# 保留：%d 行，单号→行数 %s' % (len(kept), dict(got)))

# 断言：单号与客户名必须与回执里那两张失败单**逐一对应**，否则不出文件
name_of = {}
for r in kept:
    name_of.setdefault(str(r[0]), set()).add(str(r[2]))
bad = []
for doc, want in EXPECT.items():
    if doc not in name_of:
        bad.append('%s 不在生成结果里' % doc)
    elif name_of[doc] != {want}:
        bad.append('%s 客户名 %s ≠ %s' % (doc, name_of[doc], want))
if set(name_of) - set(EXPECT):
    bad.append('多出单号 %s' % (set(name_of) - set(EXPECT)))
if bad:
    print('❌ 不出文件：' + '；'.join(bad))
    sys.exit(3)

out = '/tmp/自提订单导入模板_补导_20261108_卞和保康.xlsx'
with open(out, 'wb') as f:
    f.write(F._render_zhoupu_xlsx(kept, []))
print('# 已生成 %s（%d 字节）' % (out, os.path.getsize(out)))
for r in kept[:3]:
    print('  样例行：', r[0], r[2], r[3], r[4], r[6], r[14], r[15], r[16])
