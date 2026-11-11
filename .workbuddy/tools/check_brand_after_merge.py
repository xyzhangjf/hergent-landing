import sqlite3

DB = '/opt/hergent-erp/tenant_1.db'
c = sqlite3.connect(DB)

period = 40
print('=== period', period, '===')
q = """
SELECT COALESCE(NULLIF(p.brand,''),'(空)') AS b, COUNT(*) AS n
FROM forecast_import_products f
LEFT JOIN products p ON p.id = f.product_id
WHERE f.period_id = ?
GROUP BY b ORDER BY n DESC
"""
for r in c.execute(q, (period,)):
    print(r)

print('\n--- 新希望 rows (name + brand + sort_no) ---')
for r in c.execute("""
SELECT f.sort_no, f.product_name, COALESCE(p.brand,'(无档案)')
FROM forecast_import_products f LEFT JOIN products p ON p.id=f.product_id
WHERE f.period_id=? AND f.product_name LIKE '%新希望%'
ORDER BY f.sort_no
""", (period,)):
    print(r)

print('\n--- totals ---')
print('import rows:', c.execute('SELECT COUNT(*) FROM forecast_import_products WHERE period_id=?', (period,)).fetchone()[0])
print('matched product_id rows:', c.execute('SELECT COUNT(*) FROM forecast_import_products WHERE period_id=? AND product_id>0', (period,)).fetchone()[0])
print('unmatched:', c.execute('SELECT COUNT(*) FROM forecast_import_products WHERE period_id=? AND (product_id IS NULL OR product_id=0)', (period,)).fetchone()[0])
