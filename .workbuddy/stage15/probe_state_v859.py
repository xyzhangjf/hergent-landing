# -*- coding: utf-8 -*-
"""v859 / T5-a 行为探针 —— 在**生产隔离沙箱**（/tmp/v859stage 的库副本）上跑真实代码。

验的是「管道真的接通」，不是「代码里有这行」：
  A. 审批流四类单据：提交 → 待审批、终审 → 已审批；每次跃迁在 doc_versions 留一条
  B. 驳回：退回草稿，且留痕的 status_from/status_to 与事实一致
  C. 作废路径收口：采购/销售作废都留痕（原先只守卫、不留痕）
  D. 反审核：confirmed → pending_approval 留痕
  E. 待审清单补字段：amount / party_name / reason / doc_date 真的返回值（不是空壳）
  F. 幂等：同状态重写不产生新版本（避免"点两次审核留两条痕"的假时间线）
  G. 非法跃迁仍然被拦（收口没把守卫弄丢）

运行：
  cd /tmp/v859stage && ERP_DB_PATH=/tmp/v859stage/data/erp.db python3 probe_state_v859.py
"""
import os
import sys

sys.path.insert(0, os.getcwd())

from db.connection import set_tenant_context, get_db
set_tenant_context(1)

import erp_db as db                                     # noqa: E402
from db.queries import approvals as appr                # noqa: E402
from db.queries.sales import sale_order_cancel           # noqa: E402
from db.queries.doc_state import set_doc_status, IllegalTransition  # noqa: E402

TAG = '__v859probe__'
ok_n = bad_n = 0
def chk(cond, label, extra=''):
    global ok_n, bad_n
    if cond:
        ok_n += 1
        print('✅', label)
    else:
        bad_n += 1
        print('❌', label, ('← ' + str(extra)) if extra else '')

CREATED = []   # [(doc_type, table, id)]

# 预清理：上一次探针中途失败会留下同号单据（order_no 唯一），先把 TAG 行清干净再跑。
with get_db() as _c:
    for _t in ('sale_orders', 'purchase_orders', 'transfer_orders', 'return_orders'):
        _c.execute("DELETE FROM %s WHERE order_no LIKE '%s%%'" % (_t, TAG))
    _c.execute("DELETE FROM doc_versions WHERE doc_id LIKE ?", ('%' + TAG + '%',))
    _c.execute("DELETE FROM audit_logs WHERE user_name LIKE '%探针%'")
    _c.commit()

def insert_row(table, vals):
    with get_db() as c:
        cols = ', '.join(vals)
        ph = ', '.join(['?'] * len(vals))
        cur = c.execute('INSERT INTO %s (%s) VALUES (%s)' % (table, cols, ph), list(vals.values()))
        c.commit()
        return cur.lastrowid

def versions(doc_type, did):
    with get_db() as c:
        return [dict(r) for r in c.execute(
            'SELECT version,action,status_from,status_to,actor FROM doc_versions '
            'WHERE doc_type=? AND doc_id=? ORDER BY version', (doc_type, str(did))).fetchall()]

def status_of(table, did):
    with get_db() as c:
        r = c.execute('SELECT status FROM %s WHERE id=?' % table, (did,)).fetchone()
        return r['status'] if r else None

DOCS = [
    ('sale',     'sale_orders',     {'order_no': TAG + '-S', 'customer_id': 1, 'approval_node': 0,
                                     'status': 'draft', 'total_amount': 100.0}),
    ('purchase', 'purchase_orders', {'order_no': TAG + '-P', 'supplier_id': 1, 'approval_node': 0,
                                     'status': 'draft', 'total_amount': 200.0}),
    ('transfer', 'transfer_orders', {'order_no': TAG + '-T', 'approval_node': 0,
                                     'status': 'draft', 'product_id': 1, 'quantity': 1}),
    ('return',   'return_orders',   {'order_no': TAG + '-R', 'approval_node': 0, 'status': 'draft',
                                     'contact_id': 1, 'total_amount': 123.45,
                                     'reason': '瓶盖破损', 'order_date': '2026-11-12'}),
]

print('=== A. 审批流四类：提交 / 终审 / 留痕 ===')
for dt, table, vals in DOCS:
    did = insert_row(table, vals)
    CREATED.append((dt, table, did))
    r = appr.submit_for_approval(dt, did, operator_id='9001', user_name='探针')
    chk(not (r or {}).get('error'), '%s 提交审批成功' % dt, r)
    chk(status_of(table, did) == 'pending_approval', '%s 状态=待审批' % dt, status_of(table, did))
    vs = versions(dt.replace('purchase', 'purchase_order').replace('sale', 'sale_order')
                  .replace('transfer', 'transfer_order').replace('return', 'return_order'), did)
    dt_key = {'sale': 'sale_order', 'purchase': 'purchase_order',
              'transfer': 'transfer_order', 'return': 'return_order'}[dt]
    chk(len(vs) == 1 and vs[0]['status_from'] == 'draft' and vs[0]['status_to'] == 'pending_approval',
        '%s 留痕 1 条 draft→pending_approval' % dt, vs)
    chk(vs and vs[0]['actor'] == '9001', '%s 留痕记了操作人' % dt, vs)
    r2 = appr.approve_step(dt, did, operator_id='9001', user_role='boss', user_name='探针')
    chk(not (r2 or {}).get('error') and r2.get('final'), '%s 终审通过（approved）' % dt, r2)
    chk(status_of(table, did) == 'approved', '%s 状态=已审批' % dt, status_of(table, did))
    vs = versions(dt_key, did)
    chk(len(vs) == 2 and vs[1]['status_to'] == 'approved', '%s 留痕 2 条（含 approved）' % dt, vs)
    chk([v['version'] for v in vs] == [1, 2], '%s 版本号连续 1..2' % dt, [v['version'] for v in vs])
    # 非法：已审批再提交审批
    r3 = appr.submit_for_approval(dt, did, operator_id='9001', user_name='探针')
    chk(bool((r3 or {}).get('error')), '%s 非法重复提交被拒' % dt, r3)

print('\n=== B. 驳回：退回草稿 + 留痕 ===')
did = insert_row('sale_orders', {'order_no': TAG + '-R2', 'customer_id': 1, 'approval_node': 0,
                                 'status': 'draft', 'total_amount': 50.0})
CREATED.append(('sale', 'sale_orders', did))
appr.submit_for_approval('sale', did, operator_id='9001', user_name='探针')
rb = appr.reject_step('sale', did, operator_id='9001', user_role='boss', user_name='探针', reason='价格谈错')
chk(not (rb or {}).get('error'), '销售单驳回成功', rb)
chk(status_of('sale_orders', did) == 'draft', '驳回后状态=草稿', status_of('sale_orders', did))
vs = versions('sale_order', did)
chk(len(vs) == 2 and vs[1]['status_from'] == 'pending_approval' and vs[1]['status_to'] == 'draft',
    '驳回留痕 pending_approval→draft', vs)

print('\n=== C. 作废路径收口（原先只守卫不留痕）===')
did_p = insert_row('purchase_orders', {'order_no': TAG + '-PC', 'supplier_id': 1,
                                       'approval_node': 0, 'status': 'draft'})
CREATED.append(('purchase', 'purchase_orders', did_p))
rc = db.purchase_order_cancel(did_p, operator_id='9001')
chk(isinstance(rc, dict) and rc.get('ok'), '采购单作废成功', rc)
chk(status_of('purchase_orders', did_p) == 'cancelled', '采购单状态=已作废')
vs = versions('purchase_order', did_p)
chk(len(vs) == 1 and vs[0]['status_to'] == 'cancelled', '采购作废留痕 1 条', vs)

did_s = insert_row('sale_orders', {'order_no': TAG + '-SC', 'customer_id': 1,
                                   'approval_node': 0, 'status': 'draft', 'total_amount': 1.0})
CREATED.append(('sale', 'sale_orders', did_s))
rs = sale_order_cancel(did_s, operator_id='9001')
chk(isinstance(rs, dict) and not rs.get('error'), '销售单作废成功', rs)
chk(status_of('sale_orders', did_s) == 'cancelled', '销售单状态=已作废')
vs = versions('sale_order', did_s)
chk(len(vs) == 1 and vs[0]['status_to'] == 'cancelled', '销售作废留痕 1 条', vs)

print('\n=== D. 反审核：confirmed → pending_approval ===')
did_u = insert_row('purchase_orders', {'order_no': TAG + '-PU', 'supplier_id': 1,
                                       'approval_node': 0, 'status': 'confirmed'})
CREATED.append(('purchase', 'purchase_orders', did_u))
ru = db.purchase_order_unapprove(did_u, operator_id='9001')
chk(isinstance(ru, dict) and ru.get('ok'), '反审核成功', ru)
chk(status_of('purchase_orders', did_u) == 'pending_approval', '反审核后=待审批')
vs = versions('purchase_order', did_u)
chk(len(vs) == 1 and vs[0]['status_from'] == 'confirmed' and vs[0]['status_to'] == 'pending_approval',
    '反审核留痕 confirmed→pending_approval', vs)

print('\n=== E. 待审清单补字段（不盲审）===')
did_e = insert_row('return_orders', {'order_no': TAG + '-PE', 'approval_node': 0, 'status': 'draft',
                                     'contact_id': 1, 'total_amount': 88.8,
                                     'reason': '临期退货', 'order_date': '2026-11-12'})
CREATED.append(('return', 'return_orders', did_e))
appr.submit_for_approval('return', did_e, operator_id='9001', user_name='探针')
pending = appr.pending_for_user('boss')
row = next((p for p in pending if p['doc_type'] == 'return' and p['id'] == did_e), None)
chk(row is not None, '待审清单里能找到这张退单')
chk(row and abs(float(row.get('amount', 0)) - 88.8) < 0.01, '清单返回金额 88.80', row and row.get('amount'))
chk(row and row.get('reason') == '临期退货', '清单返回事由', row and row.get('reason'))
chk(row and row.get('doc_date') == '2026-11-12', '清单返回单据日期', row and row.get('doc_date'))
chk(row and 'amount' in row and 'party_name' in row, '四个新字段都在（不缺键）', row)
# 调拨单无金额：必须给 0，且主体是「调出 → 调入」
trow = next((p for p in pending if p['doc_type'] == 'transfer'), None)
if trow:
    chk(float(trow['amount']) == 0, '调拨单金额=0（不编造）', trow['amount'])
    chk('→' in (trow.get('party_name') or ''), '调拨主体=调出 → 调入', trow.get('party_name'))

print('\n=== F. 幂等：同状态重写不加版本 ===')
did_i = insert_row('sale_orders', {'order_no': TAG + '-ID', 'customer_id': 1,
                                   'approval_node': 0, 'status': 'draft'})
CREATED.append(('sale', 'sale_orders', did_i))
with get_db() as c:
    v1 = set_doc_status(c, 'sale_order', did_i, 'draft')     # 同状态
    c.commit()
    n = c.execute("SELECT COUNT(*) FROM doc_versions WHERE doc_type='sale_order' AND doc_id=?",
                  (str(did_i),)).fetchone()[0]
chk(n == 0, '同状态重写不留痕（不制造假时间线）', 'rows=%s' % n)

print('\n=== G. 非法跃迁仍被拦（收口没把守卫弄丢）===')
did_g = insert_row('sale_orders', {'order_no': TAG + '-IL', 'customer_id': 1,
                                   'approval_node': 0, 'status': 'signed'})
CREATED.append(('sale', 'sale_orders', did_g))
try:
    with get_db() as c:
        set_doc_status(c, 'sale_order', did_g, 'delivered')
        c.commit()
    chk(False, '已签收 → 已发货 应被拒（实际放行）')
except IllegalTransition:
    chk(True, '已签收 → 已发货 被拒（IllegalTransition）')
chk(status_of('sale_orders', did_g) == 'signed', '被拒后状态没变', status_of('sale_orders', did_g))

# ── 清理 ──
print('\n=== 清理 ===')
with get_db() as c:
    for dt, table, did in CREATED:
        key = {'sale': 'sale_order', 'purchase': 'purchase_order',
               'transfer': 'transfer_order', 'return': 'return_order'}[dt]
        c.execute('DELETE FROM doc_versions WHERE doc_type=? AND doc_id=?', (key, str(did)))
        c.execute('DELETE FROM %s WHERE id=?' % table, (did,))
    c.execute("DELETE FROM audit_logs WHERE user_name LIKE '%探针%'")
    c.commit()
    left = c.execute("SELECT COUNT(*) FROM doc_versions WHERE doc_id LIKE '%s%%'" % TAG).fetchone()[0]
chk(left == 0, '沙箱清理干净（doc_versions 残留 0）', left)

print('\n结果：%d 通过 / %d 失败' % (ok_n, bad_n))
sys.exit(0 if bad_n == 0 else 1)
