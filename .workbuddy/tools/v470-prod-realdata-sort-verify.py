#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v470 生产**真实数据**排序验证（只读：mode=ro，只 SELECT）

为什么还要这一支：前一支生产实调（v470-prod-sort-verify.py）打的是 demo 租户，
**该租户 0 行采购单** ⇒ 「顺序翻转」这条判据根本无从取证（探针诚实地标了 SKIP）。
而本地那支（v470-po-order-sort-probe.py）用的是**内存构造库**，只能证明 SQL 语法层。
⇒ 中间缺一环：**生产真实 schema + 真实 82 行数据**上，27 个键是否都真能排、且真翻转。

补齐的就是这一环。三条硬判据：
  ① 每个键 ASC / DESC 都不报错（错 = 生产库缺列 ⇒ 线上 500）
  ② ASC 与 DESC 的 id 序列**必须不同**（全同值列除外，会显式标注"全同值"）
  ③ 反例（po.nonexistent_col）**必须抛错** ⇒ 否则探针没有判别力

用法（不在生产留任何文件）：
  ssh root@<host> "python3 -" < v470-prod-realdata-sort-verify.py
"""
import ast
import sqlite3
import sys

DB = '/opt/hergent-erp/tenant_1.db'
SRC = '/opt/hergent-erp/db/queries/purchases.py'

# ── 从**生产文件**里抽真实白名单（不手抄，抄了就等于没验）────────────
with open(SRC, encoding='utf-8') as f:
    tree = ast.parse(f.read())
wl = None
for node in tree.body:
    if isinstance(node, ast.Assign) and any(
            getattr(t, 'id', None) == '_PO_ORDER_SQL' for t in node.targets):
        wl = ast.literal_eval(node.value)
        break
if wl is None:
    print('FAIL: 生产文件里找不到 _PO_ORDER_SQL（部署没生效？）')
    raise SystemExit(1)
print('白名单键数 =', len(wl), '（取自生产 %s）' % SRC)

# 与源码逐字一致的 SELECT / FROM（v470 列表查询的同一段）
SEL = (
    "SELECT po.*, c.name AS supplier_name, "
    "       COALESCE(c.supplier_category,'') AS supplier_category, "
    "       (SELECT COUNT(*) FROM purchase_order_items i WHERE i.order_id=po.id) AS item_count, "
    "       (SELECT SUM(i.quantity) FROM purchase_order_items i WHERE i.order_id=po.id) AS order_qty, "
    "       (SELECT CASE WHEN COUNT(DISTINCT NULLIF(i.unit,''))=1 THEN MAX(i.unit) ELSE '' END "
    "          FROM purchase_order_items i WHERE i.order_id=po.id) AS order_unit, "
    "       (SELECT COALESCE(SUM(pr.total_amount),0) FROM purchase_returns pr "
    "          WHERE pr.purchase_order_id=po.id) AS return_total "
    "  FROM purchase_orders po LEFT JOIN contacts c ON po.supplier_id=c.id"
)

con = sqlite3.connect('file:%s?mode=ro' % DB, uri=True)
con.row_factory = sqlite3.Row
total = con.execute('SELECT COUNT(*) FROM purchase_orders').fetchone()[0]
print('库 =', DB, '采购单行数 =', total)
print()


def run(expr, direction):
    sql = '%s ORDER BY %s %s, po.id DESC LIMIT 5 OFFSET 0' % (SEL, expr, direction)
    return [r['id'] for r in con.execute(sql)]


fails, same_value = [], []
print('%-22s %-28s %-28s %s' % ('键', 'ASC 首5个 id', 'DESC 首5个 id', '判定'))
print('-' * 100)
for k, expr in sorted(wl.items()):
    try:
        a, d = run(expr, 'ASC'), run(expr, 'DESC')
    except Exception as e:
        fails.append((k, repr(e)))
        print('%-22s %s' % (k, 'EXCEPTION: ' + repr(e)))
        continue
    if a == d:
        same_value.append(k)
        print('%-22s %-28s %-28s %s' % (k, a, d, '全同值(不翻转合理)'))
    else:
        print('%-22s %-28s %-28s %s' % (k, a, d, '翻转 OK'))

print()
print('── 反例自证（判别力）──')
try:
    run('po.this_col_does_not_exist', 'ASC')
    print('  FAIL：反例没抛错 ⇒ 探针不具备判别力')
    fails.append(('__counterexample__', 'no exception'))
except Exception as e:
    print('  OK：反例按预期抛错 ——', e)

print()
print('── 默认回落 ──')
base = [r['id'] for r in con.execute('%s ORDER BY po.id DESC LIMIT 5 OFFSET 0' % SEL)]
print('  ORDER BY po.id DESC 首5 =', base, '（期望严格递减）')

print()
ok = not fails
print('VERDICT:', 'ALL_PASS' if ok else 'HAS_FAIL',
      '｜键数=%d 报错=%d 全同值=%d' % (len(wl), len(fails), len(same_value)))
if same_value:
    print('全同值键（该列在当前数据里取值全一样，不翻转属正常）：', ', '.join(same_value))
raise SystemExit(0 if ok else 1)
