#!/usr/bin/env python3
"""验证 V2 = 当前生产 + 阶段1(3/4/5) 且仅此，不夹带：
  · 删除生产既有函数（预付款/预测召回/员工附件等漂移功能）
  · write_stock_movement（第1项死代码，已跳过）
  · production_date（未上生产的 dev 专属特性）
  · 误删 W2④ release_reserve
"""
import os, re

ROOT = '/Users/zhangjunfeng/Documents/laozhangai-product'
PROD = os.path.join(ROOT, '.workbuddy/stage0/prod-src-latest')
V2 = '/tmp/hg-rebase-v2'

FILES = ['db/queries/doc_state.py','db/queries/approvals.py','db/queries/purchases.py',
         'db/queries/sales.py','erp_db.py','server.py']

def read(p):
    try:
        return open(p, encoding='utf-8', errors='replace').read()
    except FileNotFoundError:
        return None

def funcs(t):
    out = set()
    if not t: return out
    for line in t.splitlines():
        m = re.match(r'\s*(def|class)\s+([A-Za-z_][\w]*)\b', line)
        if m: out.add(m.group(2))
    return out

print('### ① 泄漏检查（V2 全 6 文件）')
bad = False
for f in FILES:
    t = read(os.path.join(V2, f)) or ''
    wsm = t.count('write_stock_movement')
    pdate = t.count('production_date')
    flag = ''
    if wsm: flag += ' ❌write_stock_movement=%d' % wsm; bad = True
    # production_date 仅允许在 purchases.py 的安全列读取（purchase_order_items 列）
    if pdate and f != 'db/queries/purchases.py':
        flag += ' ❌production_date=%d' % pdate; bad = True
    print('  %-34s wsm=%d pdate=%d%s' % (f, wsm, pdate, flag))
print('  泄漏结论: %s' % ('❌ 有泄漏' if bad else '✅ 零泄漏'))

print('\n### ② 生产 vs V2 函数级（确认无生产函数被删，新增仅阶段1）')
for f in FILES[1:]:  # 跳过 doc_state（纯新增）
    pt, vt = read(os.path.join(PROD, f)), read(os.path.join(V2, f))
    pf, vf = funcs(pt), funcs(vt)
    removed = sorted(pf - vf)
    added = sorted(vf - pf)
    print('\n  --- %s ---' % f)
    print('    生产函数数=%d  V2函数数=%d' % (len(pf), len(vf)))
    if removed:
        print('    🔴 被删除的生产函数: %s' % removed)
    else:
        print('    ✅ 无生产函数被删除')
    print('    新增函数: %s' % (added if added else '(无)'))

print('\n### ③ 关键保留检查')
checks = {
    'purchases.py 预付款函数': ('db/queries/purchases.py', ['_ensure_prepaid_column','_po_overpaid','_po_received_amount','purchase_prepayment_create']),
    'erp_db.py 预测召回': ('erp_db.py', ['forecast_recall_allowed','forecast_submission_recall']),
    'server.py 员工附件': ('server.py', ['_emp_attach_guard','employee_attachment_delete','employee_attachment_download','employee_attachments_list']),
    'sales.py W2④释放预留': ('db/queries/sales.py', ['release_reserve']),
}
for label,(f,names) in checks.items():
    t = read(os.path.join(V2, f)) or ''
    miss = [n for n in names if ('def %s' % n) not in t]
    print('  %-28s %s' % (label, '✅ 全在' if not miss else '❌ 缺失 %s' % miss))

print('\n### ④ 阶段1 落点确认（V2 必须有）')
must = {
    'doc_state.py 存在': 'db/queries/doc_state.py',
    'guard_sql 在 erp_db': 'erp_db.py',
    'set_doc_status 在 doc_state': 'db/queries/doc_state.py',
}
for label,f in must.items():
    t = read(os.path.join(V2, f)) or ''
    ok = {'doc_state.py 存在': 'def set_doc_status' in t,
          'guard_sql 在 erp_db': 'guard_sql' in t,
          'set_doc_status 在 doc_state': 'def set_doc_status' in t}[label]
    print('  %-30s %s' % (label, '✅' if ok else '❌'))
