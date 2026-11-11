import sqlite3

DB = '/opt/hergent-erp/tenant_1.db'
c = sqlite3.connect(DB)

# 2436/2437 是本期清单里的两个新希望(南山)商品，建档时品牌漏填为空
cur = c.execute(
    "UPDATE products SET brand='新希望' WHERE id IN (2436,2437) AND COALESCE(brand,'')=''"
)
print('fixed empty-brand rows:', cur.rowcount)
c.commit()

print('--- products brand: 新希望 ---')
print(c.execute("SELECT COUNT(*) FROM products WHERE brand='新希望'").fetchone()[0])
print('--- fts 新希望 ---')
print(c.execute("SELECT COUNT(*) FROM products_fts_content WHERE c3='新希望'").fetchone()[0])

print('--- period 40 brand distribution ---')
q = """
SELECT COALESCE(NULLIF(p.brand,''),'(空)') AS b, COUNT(*) AS n
FROM forecast_import_products f
LEFT JOIN products p ON p.id = f.product_id
WHERE f.period_id = 40
GROUP BY b ORDER BY n DESC
"""
for r in c.execute(q):
    print(r)
