#!/usr/bin/env python3
"""只读抽取本机 ERPNext v15 基准：对应 Doctype 字段/必填/联动、workspace 页面、标准报表清单。

输出：
  .workbuddy/stage10/erpnext-baseline.json   完整结构化数据（供后续 grep 细查）
  .workbuddy/stage10/erpnext-baseline.txt    压缩摘要（供人工比对）
不修改 ERPNext 任何文件。
"""
import json, os, glob, re, sys

B = '/Users/zhangjunfeng/frappe-bench/apps/erpnext/erpnext'
OUT = '/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/stage10'
SKIP_TYPES = {'Section Break', 'Column Break', 'Tab Break', 'HTML', 'Fold', 'Heading', 'Button', 'Image'}

# 五域 → 作为基准的 ERPNext 表单（Doctype scrub 名）
TARGETS = {
    '进销存': ['purchase_order', 'purchase_receipt', 'purchase_invoice', 'sales_order',
             'delivery_note', 'sales_invoice', 'material_request', 'stock_entry',
             'quotation', 'supplier_quotation'],
    '仓配管理': ['stock_entry', 'stock_reconciliation', 'batch', 'serial_no', 'warehouse',
              'bin', 'stock_ledger_entry', 'packing_slip', 'shipment', 'stock_entry_type',
              'landed_cost_voucher', 'delivery_trip'],
    '资金管理': ['payment_entry', 'journal_entry', 'bank_account', 'bank_transaction',
              'payment_request', 'expense_claim', 'gl_entry', 'payment_ledger_entry',
              'dunning', 'account', 'cost_center', 'mode_of_payment', 'tax_rule',
              'bank_guarantee'],
    '档案管理': ['item', 'customer', 'supplier', 'item_group', 'brand', 'uom',
              'price_list', 'item_price', 'employee', 'territory', 'address', 'contact',
              'company', 'item_barcode', 'item_supplier', 'party_type'],
}
# 报表不按 Doctype 抽，单独扫 report/*.json
REPORT_MODULES = {'Buying', 'Selling', 'Stock', 'Accounts', 'Setup', 'CRM', 'HR', 'Manufacturing'}

KEY_PAT = re.compile(
    r'tax|gst|vat|cess|rate|amount|price|discount|currency|exchange|uom|conversion|'
    r'batch|expiry|shelf|serial|barcode|warehouse|qty|quantity|stock|valuation|'
    r'payment|due_date|credit|advance|outstanding|reconcile|bank|mode_of|'
    r'approval|approve|status|workflow|amended|return|cancelled|'
    r'attachment|file|terms|schedule|commission|cost_center|project|'
    r'party|contact|address|territory|price_list|supplier|customer', re.I)


def find_doctype(scrub):
    p = os.path.join(B, '**', 'doctype', scrub, scrub + '.json')
    hits = glob.glob(p, recursive=True)
    return hits[0] if hits else None


def extract(scrub):
    f = find_doctype(scrub)
    if not f:
        return {'scrub': scrub, 'missing': True}
    d = json.load(open(f, encoding='utf8'))
    fields = []
    for x in d.get('fields', []):
        if x.get('fieldtype') in SKIP_TYPES:
            continue
        fields.append({
            'fieldname': x.get('fieldname'),
            'label': x.get('label'),
            'fieldtype': x.get('fieldtype'),
            'reqd': bool(x.get('reqd')),
            'options': (x.get('options') or '')[:60],
            'depends_on': x.get('depends_on'),
            'mandatory_depends_on': x.get('mandatory_depends_on'),
            'read_only': bool(x.get('read_only')),
            'default': str(x.get('default') or '')[:40],
            'hidden': bool(x.get('hidden')),
            'in_list_view': bool(x.get('in_list_view')),
            'allow_on_submit': bool(x.get('allow_on_submit')),
        })
    # 同名子表 Doctype（child table）定义 —— 用于看明细行字段
    children = []
    for x in d.get('fields', []):
        if x.get('fieldtype') == 'Table' and x.get('options'):
            cs = ''.join(w.lower() for w in x['options'].split() if w.isalnum())
            cf = find_doctype(cs)
            if cf:
                cd = json.load(open(cf, encoding='utf8'))
                children.append({'name': x['options'], 'scrub': cs,
                                'fields': [y.get('fieldname') for y in cd.get('fields', [])
                                           if y.get('fieldtype') not in SKIP_TYPES][:40]})
    return {
        'scrub': scrub, 'name': d.get('name'), 'module': d.get('module'),
        'is_submittable': bool(d.get('is_submittable')),
        'autoname': d.get('autoname'), 'track_changes': bool(d.get('track_changes')),
        'allow_rename': bool(d.get('allow_rename')),
        'field_count': len(fields), 'fields': fields,
        'required': [x['fieldname'] for x in fields if x['reqd']],
        'conditional_required': [(x['fieldname'], x['mandatory_depends_on']) for x in fields
                                 if x['mandatory_depends_on']],
        'depends_on': [(x['fieldname'], x['depends_on']) for x in fields if x['depends_on']],
        'tables': [x['fieldname'] for x in fields if x['fieldtype'] == 'Table'],
        'key_fields': [x['fieldname'] for x in fields if KEY_PAT.search(x['fieldname'] or '')],
        'children': children,
        'file': f.replace(B, 'erpnext'),
    }


def reports():
    out = []
    for f in glob.glob(os.path.join(B, '**', 'report', '*', '*.json'), recursive=True):
        try:
            d = json.load(open(f, encoding='utf8'))
        except Exception:
            continue
        if d.get('doctype') != 'Report':
            continue
        out.append({'name': d.get('report_name') or d.get('name'),
                    'module': d.get('module'), 'type': d.get('report_type'),
                    'ref_doctype': d.get('ref_doctype'), 'is_standard': d.get('is_standard'),
                    'add_total_row': d.get('add_total_row'), 'file': f.replace(B, 'erpnext')})
    return sorted(out, key=lambda x: (x['module'] or '', x['name'] or ''))


def workspaces():
    out = []
    for f in glob.glob(os.path.join(B, '**', 'workspace', '*', '*.json'), recursive=True):
        try:
            d = json.load(open(f, encoding='utf8'))
        except Exception:
            continue
        links = []
        for grp in ('links', 'shortcuts', 'cards'):
            for item in d.get(grp, []) or []:
                if isinstance(item, dict):
                    links.append(item.get('label') or item.get('name') or item.get('link_to'))
        out.append({'name': d.get('label') or d.get('name'), 'module': d.get('module'),
                    'links_count': len(links), 'links': links[:80],
                    'file': f.replace(B, 'erpnext')})
    return out


def main():
    data = {'doctypes': {}, 'reports': reports(), 'workspaces': workspaces()}
    lines = []
    for domain, scrubs in TARGETS.items():
        lines.append('\n########## ' + domain + ' ##########')
        for s in scrubs:
            if s in data['doctypes']:
                continue
            r = extract(s)
            data['doctypes'][s] = r
            if r.get('missing'):
                lines.append('%-26s MISSING' % s)
                continue
            lines.append('%-26s %-30s fields=%-3d reqd=%-2d cond=%-2d dep=%-2d tables=%d' % (
                s, r['name'], r['field_count'], len(r['required']),
                len(r['conditional_required']), len(r['depends_on']), len(r['tables'])))
            lines.append('   必填: ' + ', '.join(r['required'][:18]))
            lines.append('   条件必填: ' + '; '.join('%s←%s' % (a, str(b)[:50])
                                                 for a, b in r['conditional_required'][:8]))
            lines.append('   子表: ' + ', '.join(r['tables'][:10]))
            lines.append('   关键字段: ' + ', '.join(r['key_fields'][:34]))
    lines.append('\n########## 标准报表（按模块） ##########')
    cur = None
    for r in data['reports']:
        if r['module'] != cur:
            cur = r['module']
            lines.append('\n-- ' + str(cur) + ' --')
        lines.append('   %-48s %-16s ref=%s' % (str(r['name'])[:48], r['type'], r['ref_doctype']))
    lines.append('\n########## Workspace 页面 ##########')
    for w in data['workspaces']:
        lines.append('\n-- %s (%s) %d links --' % (w['name'], w['module'], w['links_count']))
        lines.append('   ' + ' / '.join(str(x) for x in w['links'][:45]))

    json.dump(data, open(os.path.join(OUT, 'erpnext-baseline.json'), 'w', encoding='utf8'),
              ensure_ascii=False, indent=1)
    open(os.path.join(OUT, 'erpnext-baseline.txt'), 'w', encoding='utf8').write('\n'.join(lines))
    print('doctypes=%d reports=%d workspaces=%d' %
          (len(data['doctypes']), len(data['reports']), len(data['workspaces'])))
    print('→ ' + os.path.join(OUT, 'erpnext-baseline.txt'))


if __name__ == '__main__':
    main()
