import sqlite3

DB = '/opt/hergent-erp/tenant_1.db'
c = sqlite3.connect(DB)

print('--- before ---')
for r in c.execute('SELECT brand, COUNT(*) FROM products GROUP BY brand ORDER BY 2 DESC'):
    print(repr(r[0]), r[1])

cur = c.execute(
    "UPDATE products SET brand='新希望' "
    "WHERE brand IN ('新希望(南山)','新希望南山')"
)
print('updated rows:', cur.rowcount)
c.commit()

print('--- after ---')
for r in c.execute('SELECT brand, COUNT(*) FROM products GROUP BY brand ORDER BY 2 DESC'):
    print(repr(r[0]), r[1])

print('--- fts content by brand col(c3) ---')
for r in c.execute('SELECT c3, COUNT(*) FROM products_fts_content GROUP BY c3'):
    print(repr(r[0]), r[1])

print('--- 新希望 total in products / fts ---')
print('products:', c.execute("SELECT COUNT(*) FROM products WHERE brand='新希望'").fetchone()[0])
print('fts:', c.execute("SELECT COUNT(*) FROM products_fts_content WHERE c3='新希望'").fetchone()[0])

print('--- brands table ---')
for r in c.execute('SELECT id,name FROM brands'):
    print(r)
