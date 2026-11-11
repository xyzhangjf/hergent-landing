import sqlite3

DB = '/opt/hergent-erp/tenant_1.db'
c = sqlite3.connect(DB)

print('--- products with empty brand ---')
for r in c.execute("SELECT id, product_code, name, brand, category, created_at FROM products WHERE COALESCE(brand,'')='' ORDER BY id"):
    print(r)

print('\n--- 本期 2 行空品牌对应的档案 ---')
for r in c.execute("""
SELECT f.sort_no, f.product_id, f.product_name, p.name, p.brand
FROM forecast_import_products f LEFT JOIN products p ON p.id=f.product_id
WHERE f.period_id=40 AND f.product_name LIKE '%新希望%' AND COALESCE(p.brand,'')=''
"""):
    print(r)
