import sqlite3, re, collections

DB = '/opt/hergent-erp/tenant_1.db'
c = sqlite3.connect(DB)

print('=== 本期 40 期：到货周期分布 ===')
q = """
SELECT COALESCE(p.arrival_lead_days,0) AS d, COUNT(*) AS n
FROM forecast_import_products f LEFT JOIN products p ON p.id=f.product_id
WHERE f.period_id=40 GROUP BY d ORDER BY n DESC
"""
for r in c.execute(q):
    print('  +%s天' % r[0], r[1])

print('\n=== 本期 187 个品名里的「节奏线索」 ===')
rows = list(c.execute("""
SELECT f.sort_no, f.product_name, COALESCE(p.brand,'') , COALESCE(p.arrival_lead_days,0)
FROM forecast_import_products f LEFT JOIN products p ON p.id=f.product_id
WHERE f.period_id=40 ORDER BY f.sort_no
"""))
pat_parity = re.compile(r'双号|单号')
pat_week = re.compile(r'周[一二三四五六日天]')
pat_list = re.compile(r'[（(]\s*(\d{1,2}(?:[.．,，]\d{1,2}){2,})\s*[）)]')
buckets = collections.Counter()
samples = collections.defaultdict(list)
for sort_no, name, brand, lead in rows:
    n = name or ''
    tags = []
    if pat_parity.search(n): tags.append('单双号')
    if pat_week.search(n): tags.append('周几')
    m = pat_list.search(n)
    if m: tags.append('日期清单')
    key = '+'.join(tags) if tags else '无线索'
    buckets[key] += 1
    if len(samples[key]) < 5: samples[key].append('%s %s' % (brand, n[:44]))

for k, v in buckets.most_common():
    print('  %-12s %3d' % (k, v))
    for s in samples[k]:
        print('      ·', s)

print('\n=== 全库商品（494）节奏线索 ===')
allrows = list(c.execute("SELECT id,name,COALESCE(brand,''),COALESCE(arrival_lead_days,0) FROM products WHERE COALESCE(status,'active')='active'"))
b2 = collections.Counter()
for pid, name, brand, lead in allrows:
    n = name or ''
    tags = []
    if pat_parity.search(n): tags.append('单双号')
    if pat_week.search(n): tags.append('周几')
    if pat_list.search(n): tags.append('日期清单')
    b2['+'.join(tags) if tags else '无线索'] += 1
for k, v in b2.most_common():
    print('  %-12s %3d' % (k, v))
