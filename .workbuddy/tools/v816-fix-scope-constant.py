# -*- coding: utf-8 -*-
"""把生产副本里的 FORECAST_IMPORT_SCOPE_SQL 补上 '主管调整'（仅用于反向自证）。"""
import sys

p = sys.argv[1]
s = open(p, encoding="utf-8").read()
old = 'FORECAST_IMPORT_SCOPE_SQL = "role=\'导入\' AND " + FORECAST_PERIOD_SCOPE_SQL'
new = 'FORECAST_IMPORT_SCOPE_SQL = "role IN (\'导入\',\'主管调整\') AND " + FORECAST_PERIOD_SCOPE_SQL'
n = s.count(old)
print("命中 %d 处" % n)
if n != 1:
    sys.exit(2)
open(p, "w", encoding="utf-8").write(s.replace(old, new))
print("已修改")
