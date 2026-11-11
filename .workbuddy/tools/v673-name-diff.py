import sqlite3, re

DB = '/opt/hergent-erp/tenant_1.db'
c = sqlite3.connect(DB)

rows = list(c.execute("""
SELECT f.product_id, f.product_name, p.name
FROM forecast_import_products f LEFT JOIN products p ON p.id=f.product_id
WHERE f.period_id=40 ORDER BY f.sort_no
"""))

pat = re.compile(r'单号|双号|（\s*\d{1,2}([.．,，]\d{1,2}){2,}\s*）|\(\s*\d{1,2}([.．,，]\d{1,2}){2,}\s*\)|每周')
diff = 0
snap_only = 0
for pid, sname, aname in rows:
    s = bool(pat.search(sname or ''))
    a = bool(pat.search(aname or ''))
    if s and not a:
        snap_only += 1
        if snap_only <= 12:
            print('仅快照有 :', (sname or '')[:48], ' || 档案:', (aname or '')[:30])
    if (sname or '') != (aname or ''):
        diff += 1
print('---')
print('总行', len(rows), '名字不一致', diff, '仅快照名有节奏线索', snap_only)
